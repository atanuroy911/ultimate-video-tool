"""The steps that load an AI model run in a process of their own, so the server gets the memory back (docs/plans/PLAN-RUST.MD R1b).

A library such as torch stays in the process that imported it: letting go of the models left a server at about 740 MB. In the server
(`enable()`, called where it starts) a function marked `@heavy.step` runs in a worker, `python -m vt.heavy`: the first call starts it, the
next ones find their models warm, and after `idle.IDLE_SECONDS` without work it ends, which frees its memory and its share of the graphics
card completely. Everywhere else (commands, tests, inside the worker) the function simply runs. `VT_HEAVY=0` keeps the server on the old way.

What a step may take and give: things that can be pickled, plus callables, which are called in the server as the worker reports. A callable
that raises (`Cancelled` from a job's progress) ends the worker at once, also in the middle of a long call into a library. Log lines come
back to the caller's thread, so they still land in the job's own log. If the server goes away the worker ends itself.
"""
from __future__ import annotations

import atexit
import functools
import importlib
import io
import logging
import os
import pickle
import queue
import struct
import subprocess
import sys
import threading
import time
from contextlib import contextmanager
from typing import Any, Callable, Optional

from .util import CREATE_NO_WINDOW, Cancelled

log = logging.getLogger("vt.heavy")

MOST = 2                                                 # a voice sample may be asked for while a recording is being listened to
_on = False
_inside = False                                          # this process is a worker
_cond = threading.Condition()
_workers: list["_Worker"] = []
_local = threading.local()
_reaper: Optional[threading.Thread] = None


class WorkerStopped(RuntimeError):
    """The worker ended in the middle of a step (a crash in a library, or no memory left)."""


class _Mark:
    """Stands for a callable in the arguments that went to the worker."""

    def __init__(self, n: int):
        self.n = n


def enable() -> None:
    """The long-running server calls this once. Commands and tests do not: a step then runs where it is called."""
    global _on
    _on = os.environ.get("VT_HEAVY", "1") != "0"


def on() -> bool:
    """Whether heavy steps leave this process. Code that would load a model library only to ask about it checks this first."""
    return _on and not _inside


def installed(*packages: str) -> bool:
    """Whether these packages are here, without importing them."""
    import importlib.util

    try:
        return all(importlib.util.find_spec(p) is not None for p in packages)
    except (ImportError, ValueError):
        return False


def step(fn: Callable) -> Callable:
    """Marks a module-level function that loads a model."""
    @functools.wraps(fn)
    def call(*args, **kwargs):
        return _run(fn.__module__, fn.__qualname__, args, kwargs) if on() else fn(*args, **kwargs)
    return call


@contextmanager
def watching(cancel: threading.Event):
    """While a job runs on this thread, its Stop also ends a step that reports nothing (a model being loaded)."""
    before = getattr(_local, "cancel", None)
    _local.cancel = cancel
    try:
        yield
    finally:
        _local.cancel = before


# ------------------------------------------------------------------------------------------------------------------ the pipe between them
def _send(stream: Any, message: Any) -> None:
    data = pickle.dumps(message, protocol=5)
    stream.write(struct.pack("<Q", len(data)))
    stream.write(data)
    stream.flush()


def _read(stream: Any) -> Any:
    head = stream.read(8)
    if len(head) < 8:
        raise EOFError
    size = struct.unpack("<Q", head)[0]
    data = stream.read(size)
    if len(data) < size:
        raise EOFError
    return pickle.loads(data)


# ------------------------------------------------------------------------------------------------------------------------- in the server
def _fence() -> tuple:
    return tuple(os.environ.get(k) for k in ("CUDA_VISIBLE_DEVICES", "CUDA_DEVICE_ORDER"))


class _Worker:
    def __init__(self) -> None:
        from . import paths

        env = {**os.environ, "PYTHONPATH": os.pathsep.join(x for x in (str(paths.ROOT), os.environ.get("PYTHONPATH", "")) if x), "PYTHONUTF8": "1"}
        self.fence = _fence()                            # the cards this worker may see: a change of the allowed cards needs a new one
        self.proc = subprocess.Popen([sys.executable, "-m", "vt.heavy"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, env=env, creationflags=CREATE_NO_WINDOW)
        self.busy = True
        self.used = time.monotonic()
        self.inbox: "queue.Queue[Any]" = queue.Queue()
        threading.Thread(target=self._listen, daemon=True, name="vt-heavy-read").start()

    def _listen(self) -> None:
        try:
            while True:
                self.inbox.put(_read(self.proc.stdout))
        except Exception:                                # noqa: BLE001  the pipe closed: the worker is gone
            self.inbox.put(None)

    def alive(self) -> bool:
        return self.proc.poll() is None

    def stop(self) -> None:
        try:
            self.proc.kill()
            self.proc.wait(timeout=10)
        except Exception:                                # noqa: BLE001
            log.warning("the worker for AI models did not stop", exc_info=True)
        for pipe in (self.proc.stdin, self.proc.stdout):
            try:
                pipe.close()
            except OSError:
                pass


def _take(cancelled: Callable[[], bool]) -> _Worker:
    global _reaper
    with _cond:
        while True:
            for w in [w for w in _workers if not w.busy and (not w.alive() or w.fence != _fence())]:
                _workers.remove(w)
                w.stop()
            free = sorted((w for w in _workers if not w.busy), key=lambda w: w.used)
            if free:
                free[-1].busy = True                     # the last one used has its models warm
                return free[-1]
            if len(_workers) < MOST:
                w = _Worker()
                _workers.append(w)
                if _reaper is None:
                    _reaper = threading.Thread(target=_reap, daemon=True, name="vt-heavy-idle")
                    _reaper.start()
                return w
            _cond.wait(0.5)
            if cancelled():
                raise Cancelled()


def _give_back(w: _Worker, keep: bool) -> None:
    with _cond:
        w.busy, w.used = False, time.monotonic()
        if not keep and w in _workers:
            _workers.remove(w)
        _cond.notify_all()
    if not keep:
        w.stop()


def _run(module: str, name: str, args: tuple, kwargs: dict) -> Any:
    events = [v for v in (getattr(_local, "cancel", None), *args, *kwargs.values()) if isinstance(v, threading.Event)]
    cancelled = lambda: any(e.is_set() for e in events)  # noqa: E731
    calls: list[Callable] = []

    def packed(v: Any) -> Any:
        if isinstance(v, threading.Event):
            return None                                  # watched here: a stop ends the worker
        if callable(v) and not isinstance(v, type):
            calls.append(v)
            return _Mark(len(calls) - 1)
        return v

    message = (module, name, tuple(packed(a) for a in args), {k: packed(v) for k, v in kwargs.items()})
    if cancelled():
        raise Cancelled()
    w = _take(cancelled)
    keep = False
    try:
        try:
            _send(w.proc.stdin, message)
        except OSError as e:
            raise WorkerStopped(f"The part that runs the AI models could not start ({e}). Try again.") from e
        while True:
            try:
                got = w.inbox.get(timeout=0.25)
            except queue.Empty:
                if cancelled():
                    raise Cancelled() from None
                continue
            if got is None:
                raise WorkerStopped("The part that runs the AI models stopped in the middle of its work. The computer may be short of memory: close other programs and try again.")
            kind = got[0]
            if kind == "call":
                calls[got[1]](*got[2], **got[3])
            elif kind == "log":
                logging.getLogger(got[1]).log(got[2], "%s", got[3])
            elif kind == "done":
                keep = True
                return got[1]
            else:
                keep = True
                raise got[1]
    finally:
        _give_back(w, keep)


def _reap() -> None:
    while True:
        from . import idle

        time.sleep(min(5.0, max(0.05, idle.IDLE_SECONDS / 4)))
        with _cond:
            old = [w for w in _workers if not w.busy and time.monotonic() - w.used > idle.IDLE_SECONDS]
            for w in old:
                _workers.remove(w)
        for w in old:
            w.stop()
            log.info("idle: the worker for AI models ended, its memory is free")


def pids() -> list[int]:
    with _cond:
        return [w.proc.pid for w in _workers if w.alive()]


@atexit.register
def stop_all() -> None:
    with _cond:
        gone, _workers[:] = list(_workers), []
    for w in gone:
        w.stop()


# ------------------------------------------------------------------------------------------------------------------------- in the worker
def _portable(e: BaseException) -> BaseException:
    import traceback

    try:
        e.add_note("In the worker for AI models:\n" + "".join(traceback.format_exception(e)))
        pickle.loads(pickle.dumps(e))
        return e
    except Exception:                                    # noqa: BLE001  an error made by a library that cannot travel: its words can
        return RuntimeError(f"{type(e).__name__}: {e}")


def _serve() -> None:
    global _inside
    import signal

    _inside = True
    signal.signal(signal.SIGINT, signal.SIG_IGN)         # Ctrl+C in the server's window: the server decides
    out = os.fdopen(os.dup(1), "wb", buffering=io.DEFAULT_BUFFER_SIZE)
    os.dup2(2, 1)                                        # what a library prints must not land in the pipe
    source = os.fdopen(os.dup(0), "rb")
    # A library that looks at its standard input while it loads (numpy's does) would wait for ever on Windows, because the thread below is
    # reading from the same pipe: the libraries get an empty input instead.
    empty = os.open(os.devnull, os.O_RDONLY)
    os.dup2(empty, 0)
    os.close(empty)
    lock = threading.Lock()

    def say(message: Any) -> None:
        with lock:
            _send(out, message)

    class ToServer(logging.Handler):
        def emit(self, record: logging.LogRecord) -> None:
            try:
                say(("log", record.name, record.levelno, record.getMessage()))
            except Exception:                            # noqa: BLE001
                pass

    vt = logging.getLogger("vt")
    vt.setLevel(logging.INFO)
    vt.propagate = False
    vt.addHandler(ToServer())
    work: "queue.Queue[Any]" = queue.Queue()

    def listen() -> None:
        try:
            while True:
                work.put(_read(source))
        except BaseException:                            # noqa: BLE001  the server is gone: nobody waits for an answer
            os._exit(0)

    threading.Thread(target=listen, daemon=True).start()
    while True:
        module, name, args, kwargs = work.get()

        def real(v: Any) -> Any:
            return (lambda *a, **k: say(("call", v.n, a, k))) if isinstance(v, _Mark) else v

        try:
            fn: Any = importlib.import_module(module)
            for part in name.split("."):
                fn = getattr(fn, part)
            result = fn(*[real(a) for a in args], **{k: real(v) for k, v in kwargs.items()})
            say(("done", result))
        except BaseException as e:                       # noqa: BLE001  every error belongs to the caller
            say(("error", _portable(e)))
        args = kwargs = result = fn = None               # a long recording must not wait here for the next call


if __name__ == "__main__":
    from vt import heavy

    heavy._serve()

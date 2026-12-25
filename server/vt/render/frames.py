"""Single frames and measurements of a composition, from a small headless browser that the engine drives itself.

HyperFrames' own `snapshot` starts Node and a new browser for every call and inspects the whole project first: 13 s for one frame of a 17 s
video, and a director looks dozens of times. Here one browser stays ready for a minute after its last use and is spoken to over a pipe
(Chrome's DevTools protocol), so a look costs only opening the page. The pipe is also the leash: when the engine goes away, however that
happens, the browser ends by itself. Exports are still drawn by HyperFrames, and so is a page this cannot draw the same way (`can_draw`).
"""
from __future__ import annotations

import atexit
import base64
import json
import logging
import os
import re
import shutil
import subprocess
import tempfile
import threading
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Callable, Iterator, Optional

from .. import paths
from ..util import CREATE_NO_WINDOW, json_value, read_json

log = logging.getLogger(__name__)
IDLE_SECONDS = 60.0
AT_ONCE = 2                                     # browsers side by side: a long list of scene pictures must not hold up a look
# the renderer's own text settings (HyperFrames starts Chrome this way): text measures the same here as in an export, so fitting ends the same
ARGS = ["--headless", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check", "--disable-extensions",
        "--disable-background-networking", "--disable-component-update", "--disable-sync", "--allow-file-access-from-files", "--font-render-hinting=none",
        "--disable-lcd-text", "--force-device-scale-factor=1", "--force-color-profile=srgb"]


class Gone(RuntimeError):
    """The browser ended or did not answer in time."""


def _start(exe: str, profile: str) -> tuple[subprocess.Popen, Any, Any]:
    """The browser with one pipe to it and one from it."""
    to_r, to_w = os.pipe()
    from_r, from_w = os.pipe()
    cmd = [exe, *ARGS, f"--user-data-dir={profile}", "--remote-debugging-pipe"]
    quiet: dict[str, Any] = {"stdin": subprocess.DEVNULL, "stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL}
    try:
        if os.name == "nt":
            import msvcrt

            handles = [msvcrt.get_osfhandle(to_r), msvcrt.get_osfhandle(from_w)]
            for h in handles:
                os.set_handle_inheritable(h, True)
            proc = subprocess.Popen([*cmd, f"--remote-debugging-io-pipes={handles[0]},{handles[1]}", "about:blank"], creationflags=CREATE_NO_WINDOW,
                                    startupinfo=subprocess.STARTUPINFO(lpAttributeList={"handle_list": handles}), **quiet)
        else:                                                                        # there the browser reads 3 and writes 4
            proc = subprocess.Popen(["/bin/sh", "-c", f'exec "$@" 3<&{to_r} 4>&{from_w}', "sh", *cmd, "about:blank"], pass_fds=(to_r, from_w), **quiet)
    except BaseException:
        for fd in (to_r, to_w, from_r, from_w):
            os.close(fd)
        raise
    os.close(to_r)
    os.close(from_w)
    return proc, os.fdopen(to_w, "wb", 0), os.fdopen(from_r, "rb", 0)


class Browser:
    """One headless browser, used by one thread at a time."""

    def __init__(self, exe: str) -> None:
        self.profile = tempfile.mkdtemp(prefix="vt-frames-")
        self._n = 0
        self._rest = b""
        self._events: list[dict] = []
        try:
            self.proc, self._to, self._from = _start(exe, self.profile)
        except BaseException:
            shutil.rmtree(self.profile, ignore_errors=True)
            raise

    def close(self) -> None:
        for pipe in (self._to, self._from):
            try:
                pipe.close()
            except OSError:
                pass
        try:
            self.proc.wait(3)
        except subprocess.TimeoutExpired:
            self.proc.kill()
            self.proc.wait()
        shutil.rmtree(self.profile, ignore_errors=True)

    def _read(self) -> dict:
        while b"\0" not in self._rest:
            part = self._from.read(1 << 20)
            if not part:
                raise Gone("the browser ended")
            self._rest += part
        one, self._rest = self._rest.split(b"\0", 1)
        return json_value(one)

    def _send(self, method: str, params: Optional[dict], session: str) -> int:
        self._n += 1
        try:
            self._to.write(json.dumps({"id": self._n, "method": method, "params": params or {}, **({"sessionId": session} if session else {})}).encode() + b"\0")
        except OSError as e:
            raise Gone("the browser ended") from e
        return self._n

    def _within(self, seconds: float) -> threading.Timer:
        t = threading.Timer(seconds, self.proc.kill)                                 # a read cannot time out; a killed browser closes the pipe
        t.daemon = True
        t.start()
        return t

    def call(self, method: str, params: Optional[dict] = None, session: str = "", seconds: float = 60.0) -> dict:
        watch = self._within(seconds)
        try:
            n = self._send(method, params, session)
            while True:
                m = self._read()
                if m.get("id") == n:
                    if "error" in m:
                        raise RuntimeError(f"{method}: {m['error'].get('message')}")
                    return m.get("result") or {}
                if "method" in m:
                    self._events.append(m)
        finally:
            watch.cancel()

    def wait(self, event: str, session: str, seconds: float = 60.0) -> dict:
        watch = self._within(seconds)
        try:
            while True:
                for i, m in enumerate(self._events):
                    if m["method"] == event and m.get("sessionId") == session:
                        return self._events.pop(i)
                m = self._read()
                if "method" in m:
                    self._events.append(m)
        finally:
            watch.cancel()


class Page:
    def __init__(self, browser: Browser, session: str) -> None:
        self._b, self._s = browser, session

    def js(self, expression: str, seconds: float = 60.0) -> Any:
        """What an expression gives; a promise is waited for."""
        r = self._b.call("Runtime.evaluate", {"expression": expression, "awaitPromise": True, "returnByValue": True, "userGesture": True}, self._s, seconds)
        if r.get("exceptionDetails"):
            d = r["exceptionDetails"]
            raise RuntimeError(str((d.get("exception") or {}).get("description") or d.get("text"))[:600])
        return (r.get("result") or {}).get("value")

    def png(self) -> bytes:
        return base64.b64decode(self._b.call("Page.captureScreenshot", {"format": "png"}, self._s)["data"])


# ---- the browsers that are ready
_free: list[Browser] = []
_lock = threading.Lock()
_room = threading.BoundedSemaphore(AT_ONCE)
_idle: Optional[threading.Timer] = None


def _let_go() -> None:
    with _lock:
        gone, _free[:] = list(_free), []
    for b in gone:
        b.close()


atexit.register(_let_go)


@contextmanager
def _browser() -> Iterator[Browser]:
    global _idle
    from .hyperframes import _browser as where

    with _room:
        with _lock:
            if _idle:
                _idle.cancel()
            b = _free.pop() if _free else None
        if b is not None and b.proc.poll() is not None:
            b.close()
            b = None
        b = b or Browser(where())
        ok = False
        try:
            yield b
            ok = True
        finally:
            if ok:
                with _lock:
                    b._events.clear()
                    _free.append(b)
                    if _idle:
                        _idle.cancel()
                    _idle = threading.Timer(IDLE_SECONDS, _let_go)
                    _idle.daemon = True
                    _idle.start()
            else:                                                                     # whatever state it is in: the next one starts clean
                b.close()


# the page as it stands: its data is there, and the layout guard has run (it waits for the fonts)
_READY = """new Promise((done, fail) => { const from = performance.now(), look = () => {
  const s = performance.now() - from, up = window.__vt && window.__vt.duration > 0;
  if (up && (window.__guardDone === true || s > 5000)) return done(true);
  if (!up && s > 30000) return fail(new Error('The composition did not start.'));
  setTimeout(look, 15); }; look(); })"""
# at a moment: every picture on the page decoded, and two frames drawn
_SETTLED = """(async (t) => { window.__vt.seek(t); await document.fonts.ready;
  const pics = [...document.images].filter((i) => i.getClientRects().length).map((i) => i.decode().catch(() => {}));
  await Promise.race([Promise.all(pics), new Promise((r) => setTimeout(r, 3000))]);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return true; })"""


@contextmanager
def opened(comp_dir: Path) -> Iterator[Page]:
    """The composition in a page of its own, ready to be moved to a moment. The page is thrown away afterwards."""
    comp_dir = Path(comp_dir).resolve()
    fmt = read_json(comp_dir / "data.json")["format"]
    with _browser() as b:
        context = b.call("Target.createBrowserContext")["browserContextId"]
        target = b.call("Target.createTarget", {"url": "about:blank", "browserContextId": context})["targetId"]
        s = b.call("Target.attachToTarget", {"targetId": target, "flatten": True})["sessionId"]
        b.call("Page.enable", session=s)
        b.call("Emulation.setDeviceMetricsOverride", {"width": fmt["width"], "height": fmt["height"], "deviceScaleFactor": 1, "mobile": False}, s)
        went = b.call("Page.navigate", {"url": (comp_dir / "index.html").as_uri()}, s)
        if went.get("errorText"):
            raise RuntimeError(f"the composition could not be opened: {went['errorText']}")
        b.wait("Page.loadEventFired", s)
        page = Page(b, s)
        page.js(_READY)
        yield page
        b.call("Target.disposeBrowserContext", {"browserContextId": context})


def can_draw(comp_dir: Path, still: bool = False) -> bool:
    """Is this a page whose frames come out here as in an export? Not one with video clips (this browser has no H.264: HyperFrames puts the clip's own
    frames in) unless the caller knows that none is on the page (`still`), not a 3D one (it needs the graphics card or its stand-in), and
    not a drawn scene on its own, which is not our page at all."""
    from ..compose.composer import _uses_3d

    try:
        data = read_json(Path(comp_dir) / "data.json")
    except ValueError:
        return False
    if not isinstance(data, dict) or "format" not in data or not (Path(comp_dir) / "index.html").exists():
        return False
    return (still or not any(m.get("kind") == "video" for m in (data.get("media") or {}).values())) and not _uses_3d(data)


def name(i: int, t: float) -> str:
    return f"frame-{i:02d}-at-{re.sub(r'[.]?0+$', '', f'{t:.3f}')}s.png"


def draw(comp_dir: Path, out_dir: Path, times: list[float]) -> list[Path]:
    """PNG frames at these moments, in this order."""
    out: list[Path] = []
    with opened(comp_dir) as page:
        for i, t in enumerate(times):
            page.js(f"{_SETTLED}({float(t)!r})")
            f = Path(out_dir) / name(i, t)
            f.write_bytes(page.png())
            out.append(f)
    return out


def ask(comp_dir: Path, expression: str, at: float = 0.0, screenshot: Optional[Path] = None) -> Any:
    """Move to a moment and give what an expression says there."""
    with opened(comp_dir) as page:
        page.js(f"window.__vt.seek({float(at)!r})")
        said = page.js(expression)
        if screenshot:
            Path(screenshot).write_bytes(page.png())
        return said


def measure(comp_dir: Path, times: list[float], acceptance: bool = False) -> dict[float, Any]:
    """scripts/measure-frame.mjs at these moments."""
    source = (paths.RENDERER / "scripts" / "measure-frame.mjs").read_text(encoding="utf-8")
    source = re.sub(r"^export\s+(?=(async\s+)?function|const|let)", "", source, flags=re.M)
    data = read_json(Path(comp_dir) / "data.json")
    # scenes whose elements the composer found no free room for beside a person
    no_room = {s.get("src") or s["id"]: True for s in data.get("scenes") or [] if s.get("no_room_beside_person")}
    with opened(comp_dir) as page:
        return {float(t): page.js(f"(() => {{ {source}\nreturn measureFrame({float(t)!r}, {json.dumps(no_room)}, {json.dumps(acceptance)}); }})()") for t in times}


def or_else(own: Callable[[], Any], hyperframes: Callable[[], Any]) -> Any:
    """The fast way; if it fails for any reason, the way it always was."""
    try:
        return own()
    except Exception as e:                                                             # noqa: BLE001
        log.warning("the engine's own browser could not do this, HyperFrames does: %s", str(e)[:300])
        return hyperframes()

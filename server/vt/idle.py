"""Let go of the AI models when the server has been idle a while (docs/plans/PLAN-RUST.MD R1).

The pipeline runs on a thread inside the server, so a model loaded for one job (the sound listener, the picture embedder, a local
voice) used to stay in memory for as long as the server ran: an idle server measured 1.9 GB after a day of tests. The job worker
calls `release_models()` once no job has run for `IDLE_SECONDS`; back-to-back jobs still find their model warm. A model is loaded
again, from disk, the next time a job needs it.

Only modules that are already loaded are touched: releasing never imports torch or a model library.
"""
from __future__ import annotations

import gc
import logging
import sys
import threading
import time

log = logging.getLogger("vt.idle")

IDLE_SECONDS = 180.0


def _clear(module: str, attr: str) -> bool:
    m = sys.modules.get(module)
    if m is None:
        return False
    v = getattr(m, attr, None)
    if isinstance(v, dict):
        if not v:
            return False
        v.clear()
        return True
    if v is not None:
        setattr(m, attr, None)
        return True
    return False


def release_models() -> list[str]:
    """Drop the cached models; return what was let go (empty when nothing was loaded)."""
    gone: list[str] = []
    if _clear("vt.sounds", "_pipe"):
        gone.append("sound listener")
    if _clear("vt.tts", "_mms"):
        gone.append("MMS voice")
    if _clear("vt.tts", "_kokoro"):
        gone.append("Kokoro voice")
    emb = sys.modules.get("vt.visuals.embed")
    if emb is not None and getattr(emb.Embedder, "_inst", None) is not None:
        emb.Embedder._inst = None
        gone.append("picture embedder")
    if gone:
        gc.collect()
        torch = sys.modules.get("torch")
        if torch is not None:
            try:
                if torch.cuda.is_available():
                    torch.cuda.empty_cache()
            except Exception:                                         # noqa: BLE001  freeing memory must never fail a server
                pass
        log.info("idle: let go of %s", ", ".join(gone))
    return gone


# The server can run more than one job worker, so "idle" is counted for the whole process: models go only when no job is running
# anywhere and the last one ended IDLE_SECONDS ago. The lock is held while letting go, so a job that starts meanwhile waits for it.
_lock = threading.Lock()
_running = 0
_last_end = 0.0
_warm = False                                                         # a job ran since the models were last let go


def job_started() -> None:
    global _running
    with _lock:
        _running += 1


def job_ended() -> None:
    global _running, _last_end, _warm
    with _lock:
        _running = max(0, _running - 1)
        _last_end = time.monotonic()
        _warm = True


def release_if_idle() -> list[str]:
    """Let go of the models if no job runs anywhere and none ended in the last IDLE_SECONDS; else do nothing."""
    global _warm
    with _lock:
        if _running or not _warm or time.monotonic() - _last_end < IDLE_SECONDS * 0.95:
            return []
        _warm = False
        return release_models()

"""PLAN-RUST.MD R1: models loaded for a job are let go once the server has been idle a while."""
import sys
import threading
import time
import types

from vt import idle
from vt.server import jobs


def test_release_clears_only_loaded_caches(monkeypatch):
    sounds = types.ModuleType("vt.sounds"); sounds._pipe = object()
    tts = types.ModuleType("vt.tts"); tts._mms = {"m": 1}; tts._kokoro = {}
    monkeypatch.setitem(sys.modules, "vt.sounds", sounds)
    monkeypatch.setitem(sys.modules, "vt.tts", tts)
    monkeypatch.delitem(sys.modules, "vt.visuals.embed", raising=False)
    assert idle.release_models() == ["sound listener", "MMS voice"]
    assert sounds._pipe is None and tts._mms == {}
    assert idle.release_models() == []                     # nothing left: nothing to say


def test_release_never_imports_model_libraries(monkeypatch):
    for m in ("vt.sounds", "vt.tts", "vt.visuals.embed"):
        monkeypatch.delitem(sys.modules, m, raising=False)
    before = "torch" in sys.modules
    assert idle.release_models() == []
    assert ("torch" in sys.modules) == before


def test_the_worker_lets_go_after_a_job_and_an_idle_spell(monkeypatch):
    calls = []
    monkeypatch.setattr(idle, "IDLE_SECONDS", 0.2)
    monkeypatch.setattr(idle, "release_models", lambda: calls.append(time.time()) or [])
    monkeypatch.setattr(idle, "_warm", False)
    monkeypatch.setattr(idle, "_running", 0)
    m = jobs.JobManager(on_event=lambda e: None)
    time.sleep(0.5)
    assert calls == []                                     # no job yet: nothing was loaded, nothing to let go
    done = threading.Event()
    m.submit("x", None, "x", lambda progress: done.set())
    assert done.wait(5)
    time.sleep(0.8)
    assert len(calls) == 1                                 # once after the idle spell, not again and again


def test_one_worker_never_lets_go_while_another_runs_a_job(monkeypatch):
    calls = []
    monkeypatch.setattr(idle, "IDLE_SECONDS", 0.2)
    monkeypatch.setattr(idle, "release_models", lambda: calls.append(1) or [])
    monkeypatch.setattr(idle, "_warm", False)
    monkeypatch.setattr(idle, "_running", 0)
    a, b = jobs.JobManager(on_event=lambda e: None), jobs.JobManager(on_event=lambda e: None)
    a_done, b_go, b_done = threading.Event(), threading.Event(), threading.Event()
    a.submit("x", None, "short", lambda progress: a_done.set())
    b.submit("x", None, "long", lambda progress: (b_go.wait(5), b_done.set()))
    assert a_done.wait(5)
    time.sleep(0.8)                                        # a is idle well past the limit, but b's job still runs
    assert calls == []
    b_go.set()
    assert b_done.wait(5)
    time.sleep(0.8)
    assert len(calls) == 1                                 # let go once, after the last job ended


def test_release_if_idle_waits_for_the_idle_spell(monkeypatch):
    monkeypatch.setattr(idle, "IDLE_SECONDS", 10.0)
    monkeypatch.setattr(idle, "release_models", lambda: ["x"])
    monkeypatch.setattr(idle, "_running", 0)
    idle.job_started(); idle.job_ended()
    assert idle.release_if_idle() == []                    # a job just ended
    monkeypatch.setattr(idle, "_last_end", time.monotonic() - 11)
    assert idle.release_if_idle() == ["x"]
    assert idle.release_if_idle() == []                    # nothing ran since

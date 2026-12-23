"""PLAN-RUST.MD R1b: the steps that load a model run in a process of their own, which ends when nobody needs it."""
import logging
import os
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent))
import heavy_steps as S  # noqa: E402

from vt import heavy, idle  # noqa: E402
from vt.server import jobs  # noqa: E402
from vt.util import Cancelled  # noqa: E402


@pytest.fixture
def worker(monkeypatch):
    monkeypatch.setenv("PYTHONPATH", str(Path(__file__).parent))
    monkeypatch.setattr(heavy, "_on", True)
    yield
    heavy.stop_all()


def gone(pid, within=8.0):
    end = time.time() + within
    while time.time() < end:
        if pid not in heavy.pids():
            return True
        time.sleep(0.05)
    return False


def test_outside_the_server_a_step_simply_runs():
    assert S.where(5)[0] == os.getpid()


def test_the_worker_stays_warm_talks_and_reports(worker, caplog):
    pid, loads, x = S.where(7)
    assert pid != os.getpid() and loads == 1 and x == 7
    assert S.where()[:2] == (pid, 1)                     # the same worker, its model still loaded
    said = []
    with caplog.at_level(logging.INFO, logger="vt"):
        assert S.talks(lambda *a, **k: said.append((a, k)), n=2) == "said"
    assert said == [(("asr", 0.0), {"msg": "part 0"}), (("asr", 0.5), {"msg": "part 1"})]
    assert [r.getMessage() for r in caplog.records if r.name == "vt.asr"] == ["heard 0", "heard 1"]
    with pytest.raises(ValueError, match="longer"):
        S.fails("plain")
    with pytest.raises(RuntimeError, match="Refused: 1 and 2"):
        S.fails("odd")
    assert S.where()[0] == pid                           # an error in a step is not an error of the worker
    assert S.sees("CUDA_VISIBLE_DEVICES")[1] is False     # the worker does not load the server


def test_a_library_can_load_while_the_worker_listens(worker):
    """2026-12-23: the first real model hung for ever: numpy's DLL waited on the pipe the worker was reading."""
    done = []
    t = threading.Thread(target=lambda: done.append(S.adds([1, 2.5])), daemon=True)
    t.start()
    t.join(30)
    assert done == [(True, 3.5)]


def test_it_ends_after_an_idle_spell_and_when_the_cards_change(worker, monkeypatch):
    first = S.where()[0]
    monkeypatch.setenv("CUDA_VISIBLE_DEVICES", "-1")
    second = S.where()[0]
    assert second != first and S.sees("CUDA_VISIBLE_DEVICES")[0] == "-1"
    monkeypatch.setattr(idle, "IDLE_SECONDS", 0.2)
    assert gone(second)


def test_a_worker_that_dies_says_so_and_the_next_call_works(worker):
    with pytest.raises(heavy.WorkerStopped, match="short of memory"):
        S.dies()
    assert S.where()[1] == 1


def test_stop_ends_a_step_that_reports_nothing(worker):
    m = jobs.JobManager(on_event=lambda e: None)
    job = m.submit("x", None, "x", lambda progress: S.long(60))
    end = time.time() + 15
    while not heavy.pids() and time.time() < end:
        time.sleep(0.05)
    pid = heavy.pids()[0]
    time.sleep(0.5)
    m.cancel(job.id)
    assert gone(pid)
    end = time.time() + 5
    while job.status == "running" and time.time() < end:
        time.sleep(0.05)
    assert job.status == "cancelled"


def test_a_stop_from_progress_or_an_event_ends_it(worker):
    def stop(*a, **k):
        raise Cancelled()
    with pytest.raises(Cancelled):
        S.talks(stop)
    e = threading.Event()
    threading.Timer(1.0, e.set).start()
    with pytest.raises(Cancelled):
        S.long(60, cancel=e)
    assert heavy.pids() == []


def test_two_at_once(worker):
    out = []
    t = threading.Thread(target=lambda: S.long(3))
    t.start()
    time.sleep(0.3)
    out.append(S.where()[0])                             # not waiting for the long one
    assert t.is_alive() and len(heavy.pids()) == 2
    t.join()


def test_the_worker_ends_with_the_server():
    code = ("import sys, os; sys.path.insert(0, %r)\nfrom vt import heavy\nimport heavy_steps as S\nheavy.enable()\nprint(S.where()[0], flush=True)\nos._exit(1)" % str(Path(__file__).parent))
    env = {**os.environ, "PYTHONPATH": os.pathsep.join([str(Path(__file__).parent), str(Path(heavy.__file__).parents[1])])}
    pid = int(subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, env=env, timeout=60).stdout.split()[0])
    end = time.time() + 8
    while time.time() < end:
        try:
            os.kill(pid, 0) if sys.platform != "win32" else _open(pid)
        except OSError:
            return
        time.sleep(0.1)
    raise AssertionError("the worker outlived the server")


def _open(pid):
    import ctypes
    k = ctypes.windll.kernel32
    h = k.OpenProcess(0x100000, False, pid)               # SYNCHRONIZE
    if not h:
        raise OSError
    ended = k.WaitForSingleObject(h, 0) == 0
    k.CloseHandle(h)
    if ended:
        raise OSError


def test_every_step_that_loads_a_model_is_marked():
    """A model library imported by a function that is not a step would stay in the server for good."""
    import vt.cutout, vt.gpu, vt.langdetect, vt.lettering, vt.sounds, vt.tts, vt.voices  # noqa: E401
    from vt.stages import asr, script_align
    from vt.visuals import embed
    for fn in (vt.cutout.matte, vt.gpu.gpu_info, vt.gpu.onnx_providers, vt.gpu.torch_device, vt.langdetect.from_audio, vt.lettering.lines, vt.sounds.classify, vt.tts._synth_mms,
               vt.tts._synth_kokoro, vt.voices.say, asr.transcribe, asr.cuda_available, script_align.align, embed._encode):
        assert hasattr(fn, "__wrapped__"), fn


def test_asking_about_voices_loads_nothing(worker):
    code = ("from vt import heavy, tts, sounds, gpu\nheavy.enable()\ntts.list_engines(); sounds.available(); gpu.prepare()\nimport sys\n"
            "print([m for m in ('torch','transformers','kokoro_onnx','onnxruntime','ctranslate2') if m in sys.modules])")
    env = {**os.environ, "PYTHONPATH": str(Path(heavy.__file__).parents[1])}
    r = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, env=env, timeout=90)
    assert r.stdout.strip() == "[]", r.stdout + r.stderr[-800:]

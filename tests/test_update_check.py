"""Once after each update the engine looks whether everything is still in place (vt/update_check.py). No network, no real install."""
import json
import time

import pytest
from fastapi.testclient import TestClient

from vt import paths, update_check
from vt.engines import installers, registry, setup
from vt.engines.installers import Item, Plan
from vt.engines.model import Endpoint, Health


@pytest.fixture()
def updated(tmp_path, monkeypatch):
    """An app updated from 1.0 to 1.1, with setup finished and its own program parts whole."""
    monkeypatch.setattr(paths, "ROOT", tmp_path / "runtime")
    monkeypatch.setattr(paths, "DATA", tmp_path / "data")
    monkeypatch.setattr(paths, "SETTINGS", tmp_path / "data" / "settings.json")
    monkeypatch.setattr(update_check, "_running", False)
    monkeypatch.setattr(update_check, "_leaving", False)
    for d in ("runtime", "data"):
        (tmp_path / d).mkdir()
    (tmp_path / "runtime" / ".installed.json").write_text(json.dumps({"version": "1.1", "from": "1.0", "source_hash": "x", "done": True}))
    monkeypatch.setattr(update_check, "program_rows", lambda: [update_check._row("Video tools", True)])
    setup.save(done=True)
    return tmp_path


def settled():
    for _ in range(200):
        s = update_check.state()
        if s["state"] != "running":
            return s
        time.sleep(0.02)
    raise AssertionError("the check never finished")


def test_it_looks_once_per_update(updated, monkeypatch):
    looks = []
    monkeypatch.setattr(update_check, "look", lambda: looks.append(1) or [update_check._row("Video tools", True)])
    assert update_check.state()["state"] == "running"
    s = settled()
    assert s["state"] == "ok" and s["version"] == "1.1" and update_check.state()["state"] == "ok"
    update_check.put_away()
    assert update_check.state() == {"state": "none"} and len(looks) == 1
    stamp = updated / "runtime" / ".installed.json"                                           # the next update: it looks again
    stamp.write_text(json.dumps({"version": "1.2", "from": "1.1", "done": True}))
    assert settled()["version"] == "1.2" and len(looks) == 2


@pytest.mark.parametrize("stamp", [None, {"version": "1.1", "done": True}])
def test_a_first_install_and_a_checkout_are_not_checked(updated, stamp):
    f = updated / "runtime" / ".installed.json"
    f.unlink() if stamp is None else f.write_text(json.dumps(stamp))
    assert update_check.state() == {"state": "none"} and not update_check._running


def fake_models(monkeypatch, missing):
    class Inst:
        def __init__(self, e): self.e = e
        def plan(self): return Plan(self.e, [Item(f"{self.e} model", 2.5, "", self.e not in missing), Item("other", 1.0, "", True)])
    monkeypatch.setattr(installers, "installer", lambda e, **kw: Inst(e))
    monkeypatch.setattr(setup, "install_options", lambda *a, **k: {})


def test_a_missing_model_is_named_with_its_size_and_can_be_fetched(updated, monkeypatch):
    monkeypatch.setattr(registry, "endpoint", lambda e: Endpoint(mode="local" if e == "comfy" else "off", url="http://x"))
    missing = {"comfy"}
    fake_models(monkeypatch, missing)
    s = settled()
    assert s["state"] == "attention" and s["download"] == ["comfy"] and s["gb"] == 2.5 and not s["repair"]
    assert "comfy model" in next(r for r in s["rows"] if not r["ok"])["detail"]
    got = []
    monkeypatch.setattr(setup, "run_install", lambda names, *a: got.extend(names) or missing.clear())
    update_check.download(lambda *a: None)
    assert got == ["comfy"] and update_check.state()["state"] == "ok"


def test_what_the_person_left_out_is_not_missing(updated, monkeypatch):
    monkeypatch.setattr(registry, "endpoint", lambda e: Endpoint(mode="off"))
    fake_models(monkeypatch, {"comfy", "ollama", "basics"})
    assert settled()["state"] == "ok"


def test_someone_elses_program_that_is_silent_is_said_but_offers_no_download(updated, monkeypatch):
    monkeypatch.setattr(registry, "endpoint", lambda e: Endpoint(mode="remote", url="http://far:1"))
    monkeypatch.setattr(registry, "health", lambda e, fresh=False: Health(ok=e == "ollama"))
    s = settled()
    assert s["state"] == "attention" and s["download"] == [] and "http://far:1" in [r for r in s["rows"] if not r["ok"]][0]["detail"]


def test_a_check_that_breaks_does_not_run_with_every_window(updated, monkeypatch):
    def boom():
        raise RuntimeError("x")
    monkeypatch.setattr(update_check, "look", boom)
    assert settled() == {"state": "none"}


def test_the_renderer_must_be_the_version_the_update_brought(tmp_path, monkeypatch):
    monkeypatch.setattr(paths, "RENDERER", tmp_path)
    (tmp_path / "node_modules" / "gsap").mkdir(parents=True)
    (tmp_path / "package-lock.json").write_text(json.dumps({"packages": {"": {"dependencies": {"gsap": "^3"}}, "node_modules/gsap": {"version": "3.15.0"}}}))
    have = tmp_path / "node_modules" / "gsap" / "package.json"
    have.write_text('{"version": "3.15.0"}')
    assert update_check.renderer_current()
    have.write_text('{"version": "3.14.0"}')
    assert not update_check.renderer_current()


def test_repair_makes_the_installer_run_again_and_the_check_look_again(updated, monkeypatch):
    from vt.server import restart
    from vt.server.app import app

    monkeypatch.setattr(update_check, "look", lambda: [update_check._row("Video renderer", False, "old", "program")])
    assert settled()["repair"] is True
    monkeypatch.setattr(restart, "request", lambda manager, background: {"restarting": True})
    with TestClient(app, client=("127.0.0.1", 5000)) as c:
        assert c.post("/api/setup/update-check/repair").json() == {"restarting": True}
        assert c.get("/api/setup/update-check").json()["state"] == "running"                  # this engine does not look any more: it is about to stop
    s = json.loads((updated / "runtime" / ".installed.json").read_text())
    assert s["source_hash"] == "repair" and s["done"] and s["from"] == "1.0"
    assert not (updated / "data" / "update_check.json").exists()

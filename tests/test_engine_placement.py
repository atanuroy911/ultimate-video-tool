"""Engine placement: use what is already installed as it is, or our own copy on its own port (vt/engines/placement.py)."""
import pytest

from vt import paths
from vt.engines import placement, setup, store
from vt.engines.model import Endpoint
from vt.util import read_json


@pytest.fixture()
def machine(monkeypatch, tmp_path):
    """A pretend computer: `up` are the addresses that answer, `busy` the ports something else holds, `started` what we launched."""
    m = {"up": set(), "busy": set(), "started": []}
    monkeypatch.setattr(paths, "DATA", tmp_path)
    monkeypatch.setattr(placement.hub, "reachable", lambda engine, url, timeout=1.5: url in m["up"])
    monkeypatch.setattr(placement, "_free", lambda port: port not in m["busy"] and f"http://127.0.0.1:{port}" not in m["up"])
    monkeypatch.setattr(placement, "own_installed", lambda engine: engine in m.get("installed", ()))
    from vt import llm

    monkeypatch.setattr(llm, "start_server", lambda url, wait=40, **kw: m["started"].append(url) or True)
    return m


def test_comfyui_already_running_on_two_cards_is_used_as_main_and_worker(machine):
    machine["up"] |= {"http://127.0.0.1:8188", "http://127.0.0.1:8189"}
    p = placement.place({"comfy": "auto"}, say=lambda *_: None)["comfy"]
    assert (p.source, p.url, p.workers) == ("existing", "http://127.0.0.1:8188", ["http://127.0.0.1:8189"])
    ep = store.load("comfy")
    assert ep.mode == "remote" and ep.all_urls() == ["http://127.0.0.1:8188", "http://127.0.0.1:8189"]
    assert read_json(paths.SETTINGS, {})["comfy_url"] == "http://127.0.0.1:8188"   # the older code reads this key


def test_an_existing_server_is_never_started_or_restarted(machine):
    machine["up"].add("http://127.0.0.1:11434")
    p = placement.place({"ollama": "auto"}, say=lambda *_: None)["ollama"]
    assert p.source == "existing" and machine["started"] == []


def test_our_own_copy_takes_its_own_port_and_keeps_it(machine):
    machine["up"].add("http://127.0.0.1:11434")                 # someone's Ollama is on the usual port: ours must not collide
    machine["busy"].add(11444)                                   # and something else holds our first choice
    p = placement.place({"ollama": "own"}, say=lambda *_: None)["ollama"]
    assert p.source == "own" and p.url == "http://127.0.0.1:11445" and machine["started"] == ["http://127.0.0.1:11445"]
    assert store.load("ollama").mode == "local"
    machine["busy"].clear()
    assert placement.decide("ollama", "own").url == "http://127.0.0.1:11445"   # remembered, not re-picked


def test_our_running_copy_is_not_mistaken_for_an_existing_install(machine):
    own = placement.own_url("comfy")
    machine["up"].add(own)
    machine["installed"] = ("comfy",)
    assert placement.decide("comfy", "auto").source == "own"


def test_nothing_installed_means_off_with_a_way_forward(machine):
    p = placement.decide("ollama", "auto")
    assert p.source == "off" and "vt engine setup" in p.note
    assert placement.decide("comfy", "existing").source == "off"


def test_an_address_given_is_used_and_a_saved_key_survives(machine):
    store.save("ollama", Endpoint(mode="remote", url="http://old:11434", key="secret"))
    p = placement.place({"ollama": "existing"}, {"ollama": "http://192.168.1.5:11434"}, say=lambda *_: None)["ollama"]
    assert p.url == "http://192.168.1.5:11434" and "does not answer" in p.note
    ep = store.load("ollama")
    assert ep.url == "http://192.168.1.5:11434" and ep.key == "secret"


def test_an_unknown_choice_is_refused(machine):
    with pytest.raises(ValueError):
        placement.decide("ollama", "sometimes")


def test_fresh_launcher_with_explicit_engine_flags_skips_setup(machine, monkeypatch):
    from fastapi.testclient import TestClient

    from vt.server.app import app

    urls = {"ollama": "http://127.0.0.1:11434", "comfy": "http://127.0.0.1:8188"}
    machine["up"].update(urls.values())
    monkeypatch.setattr(setup.hardware, "detect", lambda: {"best_gpu": None, "gpus": [], "ram_gb": 8})
    placement.place({"ollama": "existing", "comfy": "existing"}, urls, say=lambda *_: None)

    client = TestClient(app, client=("127.0.0.1", 50000))
    try:
        response = client.get("/api/setup")
    finally:
        client.close()
    assert response.status_code == 200 and response.json()["done"] is True
    assert {row["id"]: row["mode"] for row in response.json()["engines"]} == {
        "ollama": "remote", "comfy": "remote"}
    assert machine["started"] == []


@pytest.mark.parametrize("reachable", [False, True])
def test_default_auto_launch_keeps_setup_open_until_choices_are_explicit(machine, reachable):
    if reachable:
        machine["up"].update(f"http://127.0.0.1:{port}" for port in (11434, 8188, 3900))
    choices = dict.fromkeys(placement.ENGINES, "auto")
    placement.place(choices, say=lambda *_: None)
    assert all(store.load(engine).mode == ("remote" if reachable else "off") for engine in choices)
    assert setup.state()["done"] is False

    placement.place(dict.fromkeys(placement.ENGINES, "off"), say=lambda *_: None)
    assert setup.state()["done"] is True, "turning engines off explicitly is a valid completed setup"
    placement.place(choices, say=lambda *_: None)
    assert setup.state()["done"] is True, "automatic startup retains the owner's earlier setup decisions"


def test_the_engines_page_uses_the_same_placement(machine):
    from fastapi.testclient import TestClient

    from vt.server.app import app

    machine["up"] |= {"http://127.0.0.1:8188", "http://127.0.0.1:8189"}
    c = TestClient(app, client=("127.0.0.1", 50000))
    here = c.get("/api/engines/comfy/here").json()
    assert here["existing"] == ["http://127.0.0.1:8188", "http://127.0.0.1:8189"] and here["own_url"] == "http://127.0.0.1:8288"
    r = c.post("/api/engines/comfy/place", json={"choice": "existing"}).json()
    assert r["source"] == "existing" and r["workers"] == ["http://127.0.0.1:8189"]
    r = c.post("/api/engines/ollama/place", json={"choice": "existing"})
    assert r.status_code == 409 and "usual ports" in r.json()["detail"]


# ----------------------------------------------------------------------------- our own copy starts when it is needed (owner, 2026-12-24: "ConnectError: [WinError 10061]")
@pytest.fixture()
def asleep(machine, monkeypatch):
    from vt.engines import installers, pids, registry

    machine["installed"] = ("comfy",)
    root = paths.DATA / "engines" / "comfyui"
    root.mkdir(parents=True)
    (root / "main.py").write_text("", encoding="utf-8")
    p = placement.place({"comfy": "own"}, say=lambda *_: None, run=False)["comfy"]
    alive = {}

    def begin(self):
        url = f"http://127.0.0.1:{self.port}"
        machine["started"].append(url)
        machine["up"].add(url)
        alive["comfy"] = 1

    monkeypatch.setattr(installers.ComfyInstaller, "start", begin)
    monkeypatch.setattr(pids, "running", lambda e, fresh=False: alive.get(e))
    registry.forget()
    yield machine, p
    registry.forget()


def test_our_own_picture_program_that_is_not_started_says_so_in_plain_words(asleep):
    from vt.engines import registry

    h = registry.health("comfy", fresh=True)
    assert h.asleep and not h.ok and h.why_not == "Starts by itself when a video needs it."


def test_the_first_step_that_needs_it_starts_it_once(asleep):
    machine, p = asleep
    assert placement.wake("comfy", p.url) == p.url
    assert placement.wake("comfy", p.url) == p.url
    assert machine["started"] == [p.url]


def test_a_picture_server_of_the_person_is_never_started(asleep):
    machine, _ = asleep
    assert placement.wake("comfy", "http://192.168.1.20:8188") == "" and machine["started"] == []


def test_a_port_another_program_took_is_left_to_it(asleep):
    machine, p = asleep
    port = int(p.url.rsplit(":", 1)[1])
    machine["busy"].add(port)
    at = placement.wake("comfy", p.url)
    assert at == f"http://127.0.0.1:{port + 1}" and store.load("comfy").url == at


def test_a_call_to_the_sleeping_picture_program_wakes_it_and_a_quick_look_does_not(asleep, monkeypatch):
    import httpx

    from vt.comfy import client as C

    machine, p = asleep
    c = C.ComfyClient(p.url)

    def request(self, method, path, **kw):
        if str(self.base_url).rstrip("/") not in machine["up"]:
            raise httpx.ConnectError("[WinError 10061]")
        return httpx.Response(200, json={"system": {}})

    monkeypatch.setattr(httpx.Client, "request", request)
    assert C.ComfyClient(p.url, wake=False).status()["ok"] is False and machine["started"] == []
    assert c.system_stats() == {"system": {}} and machine["started"] == [p.url]

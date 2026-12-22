"""Each account takes what the person says it takes (vt/social/routing.py): a video that does not belong there is refused with the reason."""
import pytest
from fastapi.testclient import TestClient

from vt import channels, paths
from vt.server.app import app
from vt.social import core, routing
from vt.util import write_json


@pytest.fixture()
def client(projects_dir, tmp_path, monkeypatch):
    monkeypatch.setattr(paths, "DATA", tmp_path)
    monkeypatch.setattr(core, "DB", tmp_path / "social.db")
    monkeypatch.setattr(core, "start_worker", lambda: None)
    d = projects_dir / "demo"
    write_json(d / "project.json", {"id": "demo", "title": "Demo", "language": "bn", "aspect": "9:16", "theme": "paper", "pace": "normal", "created_at": "2026-01-01T00:00:00Z", "options": {"channel": "school"}})
    (d / "exports").mkdir()
    (d / "exports" / "demo.mp4").write_bytes(b"x")
    channels.save(channels.Channel(id="school", name="School"))
    return TestClient(app)


def account(c, name):
    return c.post("/api/social/accounts/connect/mock", json={"platform": "mock", "name": name, "credentials": {}}).json()["id"]


def test_a_video_goes_only_where_it_belongs(client):
    open_, work = account(client, "Everything"), account(client, "Work")
    send = lambda ids, **k: client.post("/api/projects/demo/social/dispatch", json={"account_ids": ids, "video_filename": "demo.mp4", "title": "T", **k})
    assert client.get("/api/projects/demo/social/fit").json() == {}
    rule = {"channels": [], "shapes": ["wide", "square"], "language": "en", "longest": 0}
    assert client.put(f"/api/social/accounts/{work}/takes", json=rule).status_code == 200
    assert {a["id"]: a["takes"] for a in client.get("/api/social/accounts").json()} == {open_: None, work: rule}
    why = client.get("/api/projects/demo/social/fit?video=demo.mp4").json()[work]
    assert why["reasons"] == ["it takes horizontal and square videos, this one is vertical", "it takes English, this video is in Bangla"] and not why["home"]
    r = send([open_, work])
    assert r.status_code == 409 and "Work: it takes horizontal" in r.json()["detail"] and client.get("/api/social/tasks").json() == []       # nothing goes out half
    assert send([open_]).status_code == 200
    assert send([work], anyway=True).status_code == 200
    group = client.post("/api/social/groups", json={"name": "All", "account_ids": [open_, work]}).json()["id"]
    assert client.post("/api/projects/demo/social/dispatch", json={"group_id": group, "video_filename": "demo.mp4", "title": "T"}).status_code == 409
    client.put(f"/api/social/accounts/{work}/takes", json={})
    assert send([work]).status_code == 200
    assert client.put("/api/social/accounts/nobody/takes", json=rule).status_code == 404
    assert client.get("/api/projects/demo/social/fit?video=../../x.mp4").status_code in (400, 200) and client.get("/api/projects/none/social/fit").status_code == 404


def test_an_account_that_names_the_channel_is_its_home(client):
    a = account(client, "School page")
    client.put(f"/api/social/accounts/{a}/takes", json={"channels": ["school"], "longest": 60})
    assert client.get("/api/projects/demo/social/fit").json()[a] == {"reasons": [], "home": True}
    t = routing.Takes(channels=["other"], longest=60)
    assert routing.reasons(t, {"channel": "school", "shape": "tall", "seconds": 60.3, "language": ""}) == ["it takes videos of other channels"]
    assert routing.reasons(routing.Takes(longest=60), {"channel": "", "shape": "tall", "seconds": 200, "language": ""}) == ["it takes videos up to 60 s, this one is 3 min 20 s"]


def test_agents_cannot_post_past_the_rule(client):
    """The posting step of the agents has no way to say "anyway"."""
    from vt.modules.defs.phase2_remaining import DispatchIn

    assert "anyway" not in DispatchIn.model_fields


def test_the_file_is_measured_not_the_project(client, tmp_path):
    import subprocess

    from vt.project import Project
    from vt.util import find_tool

    f = tmp_path / "wide.mp4"
    subprocess.run([find_tool("ffmpeg"), "-v", "error", "-f", "lavfi", "-i", "color=c=red:s=320x180:d=2:r=5", str(f)], check=True)
    p = routing.piece(Project("demo"), f)
    assert p["shape"] == "wide" and 1.8 <= p["seconds"] <= 2.3 and p["language"] == "bn" and p["channel"] == "school"

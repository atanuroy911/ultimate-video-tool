"""Results of a posted video (vt/analytics.py): YouTube's numbers, the channel's own usual, the drops on the timeline, and the note they lead to."""
import io
import json

import httpx
import pytest
from fastapi.testclient import TestClient

from vt import analytics as A
from vt import channels, paths
from vt.ai import use_provider
from vt.ai.providers import FakeProvider
from vt.server.app import app
from vt.social import core
from vt.util import read_json, write_json

VID = "abcdefghijk"


def line(falls=()):
    """A curve that loses 0.3% a step, and more at the given steps."""
    y, out = 1.0, []
    for i in range(1, 101):
        y -= 0.003 + sum(f for at, f in falls if at == i)
        out.append([i / 100, round(max(0, y), 4)])
    return out


class YouTube:
    """The three YouTube services as far as the app uses them."""

    def __init__(self, curve, peers=12, fail=None):
        self.curve, self.fail, self.asked = curve, fail, []
        self.ids = [VID] + [f"peer{i:07d}" for i in range(peers)]

    def __call__(self, req: httpx.Request) -> httpx.Response:
        q, path = dict(req.url.params), req.url.path
        self.asked.append((path, q))
        assert req.headers["authorization"] == "Bearer tok"
        if self.fail:
            return httpx.Response(self.fail[0], json={"error": self.fail[1]})
        if path.endswith("/channels"):
            return httpx.Response(200, json={"items": [{"contentDetails": {"relatedPlaylists": {"uploads": "UU"}}}]})
        if path.endswith("/playlistItems"):
            return httpx.Response(200, json={"items": [{"contentDetails": {"videoId": i}} for i in self.ids]})
        if path.endswith("/videos"):
            return httpx.Response(200, json={"items": [{"id": i, "snippet": {"title": i, "publishedAt": "2026-12-01T00:00:00Z"},
                                                        "contentDetails": {"duration": "PT20S" if i != "peer0000003" else "PT10M"}} for i in q["id"].split(",") if i in self.ids]})
        vid = q["filters"].split("==")[1]
        if "elapsedVideoTimeRatio" in q.get("dimensions", ""):
            return httpx.Response(200, json={"rows": self.curve if vid == VID else line()})
        return httpx.Response(200, json={"rows": [[1200, 11, 55.0] if vid == VID else [900, 14, 70.0]]})


@pytest.fixture()
def world(projects_dir, tmp_path, monkeypatch):
    monkeypatch.setattr(paths, "DATA", tmp_path)
    monkeypatch.setattr(core, "DB", tmp_path / "social.db")
    return TestClient(app)


def project(pid="one", channel="", said="শুরু"):
    d = paths.PROJECTS / pid
    write_json(d / "project.json", {"id": pid, "title": pid, "language": "en", "aspect": "9:16", "theme": "paper", "pace": "normal", "created_at": "2026-01-01T00:00:00Z",
                                    "options": {"channel": channel}})
    write_json(d / "composition" / "9x16" / "data.json", {"duration": 20.0, "media": {}, "layers": [], "scenes": [
        {"id": "s1", "start": 0, "end": 4, "elements": [{"type": "title", "text": "Yield", "at": 0.0}]},
        {"id": "s2", "start": 4, "end": 20, "elements": [{"type": "quote", "text": "A long quote", "at": 4.5}]}],
        "captions": [{"start": 0, "end": 20, "words": [{"text": said, "start": 0.2, "end": 1}, {"text": "middle", "start": 11.5, "end": 12.4}, {"text": "later", "start": 19, "end": 19.5}]}]})
    from vt.project import Project
    return Project(pid)


def test_video_links():
    for t in (VID, f"https://www.youtube.com/watch?v={VID}&t=3", f"https://youtu.be/{VID}?si=x", f"https://youtube.com/shorts/{VID}", f"https://studio.youtube.com/video/{VID}/analytics"):
        assert A.video_id(t) == VID, t
    assert A.video_id("https://example.com/x") == "" and A.video_id("") == ""


def test_numbers_are_compared_with_the_last_ten_similar_videos(world):
    yt = YouTube(line([(60, .15)]))
    got = A.fetch({"access_token": "tok"}, VID, httpx.MockTransport(yt))
    assert got["views"] == 1200 and got["avg_percent"] == 55 and got["duration"] == 20 and len(got["curve"]) == 100
    assert len(got["peers"]) == 10 and "peer0000003" not in [p["id"] for p in got["peers"]]        # ten minutes long: not similar
    r = A.save(project(), got, source="youtube", account_id="a")
    assert r["usual"]["avg_percent"] == 70 and len(r["usual"]["band"]) == 100
    assert len(r["drops"]) == 1
    d = r["drops"][0]
    assert 11.5 <= d["start"] <= 12.1 and 14 <= d["lost"] <= 17
    assert d["scene"] == "s2" and d["shown"] == ["A long quote"] and "middle" in d["said"]
    assert d["tags"] == ["still"]                  # the quote is there for most of the video: it explains nothing
    asked = len(yt.asked)
    A.fetch({"access_token": "tok"}, VID, httpx.MockTransport(yt))
    assert len(yt.asked) - asked == 6            # the ten others are remembered: only this video and the lists are asked for again


def test_reasons_are_in_plain_words(world):
    for fail, words in (((401, {}), "Add the account again"), ((403, {"message": "x", "errors": [{"reason": "accessNotConfigured"}]}), "switched off"),
                        ((403, {"message": "insufficient"}), "yt-analytics.readonly"), ((403, {"errors": [{"reason": "quotaExceeded"}]}), "tomorrow")):
        with pytest.raises(A.ResultsError, match=words):
            A.fetch({"access_token": "tok"}, VID, httpx.MockTransport(YouTube([], fail=fail)))


def test_a_steady_curve_has_no_drops_and_moving_pictures_are_not_still():
    assert A.drops(line(), 20) == []
    assert A.drops(line([(60, .15)]), 20, [[i / 100, 0, y, 1] for i, y in enumerate([p[1] for p in line([(60, .15)])], 1)]) == []      # usual for this channel
    m = {"duration": 20, "shown": [{"at": 0, "end": 20, "scene": "s", "type": "scene", "text": ""}], "words": [], "moving": [[0, 20]]}
    d = {"start": 12.0, "end": 12.4, "lost": 9, "extra": 8}
    assert A._explain(d, m, 20)["tags"] == [] and A._explain(d, {**m, "moving": []}, 20)["tags"] == ["still"]


def test_an_edited_video_does_not_explain_drops_it_no_longer_shows(world):
    p = project()
    A.remember(p)
    f = p.comp_dir / "9x16" / "data.json"
    write_json(f, {**read_json(f), "duration": 9.0, "scenes": []})
    n = {"duration": 20.0, "curve": line([(60, .15)])}
    assert A.save(p, n, source="youtube")["drops"][0]["scene"] == "s2"                 # as it was when posted
    (p.dir / "posted.json").unlink()
    r = A.save(p, n, source="youtube")
    assert not r["matches"] and r["drops"][0]["said"] == ""


def test_what_repeats_becomes_a_note_the_person_adds(world):
    channels.save(channels.Channel(id="mine", name="Mine", notes=["Warm voice."]))
    n = {"duration": 20.0, "curve": line([(60, .15)])}
    one, two = project("one", "mine"), project("two", "mine")
    A.save(one, n, source="youtube")
    assert A.repeated(one) == []
    A.save(two, n, source="youtube")
    A.save(project("other"), n, source="youtube")                                        # another channel's video does not count
    assert A.repeated(two)[0]["tag"] == "still" and A.repeated(two)[0]["videos"] == 2
    fake = FakeProvider([{"note": "Bring in a new picture before one has stood still for five seconds."}])
    with use_provider(fake):
        v = world.post("/api/projects/two/results/note").json()
    asked = fake.calls[0]["prompt"]
    assert "Warm voice." in asked and "in 2 of its videos" in asked and "Nothing new had appeared" in asked
    note = v["results"]["note"]
    assert note["state"] == "offered" and note["videos"] == 2 and channels.get("mine").notes == ["Warm voice."]         # nothing is decided for the person
    v = world.put("/api/projects/two/results/note", json={"text": note["text"] + " Always."}).json()
    assert v["results"]["note"]["state"] == "added" and channels.get("mine").notes == ["Warm voice.", note["text"] + " Always."]
    assert channels.director_brief(two.meta())["notes"][-1].endswith("Always.")
    with use_provider(FakeProvider([])):                                                 # no AI: the plain wording
        assert "still" in A.suggest(one)["text"] and A.load(one)["note"]["by"] == "plain"
    assert world.put("/api/projects/one/results/note", json={}).json()["results"]["note"]["state"] == "dismissed"


def test_a_screenshot_is_read_and_only_kept_after_the_person_agrees(world):
    from PIL import Image

    project()
    b = io.BytesIO()
    Image.new("RGB", (900, 500), "white").save(b, "PNG")
    reply = {"found": True, "duration": 20, "views": 340, "avg_seconds": 12, "avg_percent": 60, "early": 82, "ctr": 4.1,
             "points": [{"second": 0, "percent": 100}, {"second": 10, "percent": 70}, {"second": 20, "percent": 40}]}
    with use_provider(FakeProvider([reply, {"found": False, "points": []}])):
        r = world.post("/api/projects/one/results/picture", files={"file": ("a.png", b.getvalue(), "image/png")})
        assert r.status_code == 200 and r.json()["early"] == 82 and world.get("/api/projects/one/results").json()["results"] is None
        assert world.post("/api/projects/one/results/picture", files={"file": ("a.png", b.getvalue(), "image/png")}).status_code == 400
    assert world.post("/api/projects/one/results/picture", files={"file": ("a.png", b"no", "image/png")}).status_code == 400
    body = {k: v for k, v in r.json().items()} | {"source": "picture"}
    got = world.put("/api/projects/one/results", json=body).json()["results"]
    assert got["early"] == 82 and got["source"] == "picture" and len(got["curve"]) == 3 and got["ctr"] == 4.1
    assert world.get("/api/results").json()["one"]["avg_percent"] == 60
    assert world.put("/api/projects/one/results", json={"views": 3}).status_code == 400


def test_the_posted_video_and_its_account_are_found(world, monkeypatch):
    project()
    acc = world.post("/api/social/accounts/connect/youtube", json={"platform": "youtube", "name": "Mine", "credentials": {"access_token": "tok"}}).json()["id"]
    assert world.post("/api/projects/one/results/youtube", json={}).status_code == 400
    with core.connect() as db:
        db.execute("INSERT INTO task(id,project_id,platform,account_id,account_name,status,remote_id,completed_at) VALUES('t','one','youtube',?,'Mine','published',?,'2026-12-02')", (acc, VID))
    seen = {}
    monkeypatch.setattr(A, "fetch", lambda cred, vid: seen.update(cred=cred, vid=vid) or {"id": vid, "duration": 20.0, "avg_percent": 50, "curve": line()})
    r = world.post("/api/projects/one/results/youtube", json={})
    assert r.status_code == 200 and seen == {"cred": {"access_token": "tok"}, "vid": VID} and r.json()["results"]["account_id"] == acc
    assert "tok" not in json.dumps(r.json()["accounts"]) + json.dumps(r.json()["posted"])


def test_agents_can_read_the_results(world):
    from vt.modules.executor import Executor

    p = project()
    assert Executor(p.dir).call("publish.results", {}).output["known"] is False
    A.save(p, {"duration": 20.0, "curve": line([(60, .15)])}, source="youtube")
    out = Executor(p.dir).call("publish.results", {})
    assert out.ok and out.output["known"] and out.output["drops"][0]["shown"] == ["A long quote"]

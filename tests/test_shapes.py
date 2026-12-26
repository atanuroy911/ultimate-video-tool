"""A finished video's drawn scenes, drawn again for another shape of it (vt/direction/shapes.py)."""
import json
import re
import subprocess
import sys

import pytest

from test_shots import _shot_html
from vt import directors, shots
from vt.direction import shapes


@pytest.fixture()
def film(ref):
    """The reference video (9:16) with one scene drawn by its director."""
    d = ref.dir / "shots" / "intro"
    d.mkdir(parents=True)
    (d / "index.html").write_text(_shot_html(), encoding="utf-8")
    (d / "shot.json").write_text(json.dumps({"title": "Opening", "knobs": [{"name": "--accent", "label": "Ring", "kind": "colour"}]}), encoding="utf-8")
    (d / "overrides.json").write_text(json.dumps({"elements": {"title": {"text": "Mine"}}}), encoding="utf-8")
    sf = ref.scenes()
    sf.scenes[0].shot = "intro"
    sf.scenes[0].caption.show = False
    ref.save_scenes(sf)
    return ref


@pytest.fixture()
def mcp(monkeypatch):
    from vt.mcp import server as M

    monkeypatch.setattr(shots, "facts", lambda d, theme=None: {})
    return M


def test_the_task_holds_the_new_frame_and_each_drawing(film, mcp):
    t = mcp.get_shape_task("reference", "16:9")
    assert (t["width"], t["height"], t["drawn_for"]) == (1920, 1080, "9:16")
    assert "1920x1080" in t["rules"] and "vt-stage.js" in t["rules"] and "the bottom eighth" in t["rules"]
    one = t["scenes"][0]
    assert one["write_as"] == "intro--16x9" and one["title"] == "Opening" and one["knobs"][0]["name"] == "--accent" and one["html"] == _shot_html()
    assert one["edits"]["elements"]["title"]["text"] == "Mine", "the person's own words go into the new page"
    assert one["says"] and one["captions"] is False and one["scenes"] == [film.scenes().scenes[0].id]
    with pytest.raises(ValueError, match="shape must be"):
        mcp.get_shape_task("reference", "4:3")
    assert mcp.get_shape_task("reference", "9:16")["scenes"] == [], "its own shape has nothing to draw"


def test_a_drawing_is_out_of_date_when_its_original_changed(film, mcp):
    short = mcp.write_shot("reference", "intro--16x9", re.sub(r'data-duration="[^"]*"', 'data-duration="9.5"', _shot_html(1920, 1080), count=1))
    assert short["ok"] is False and "data-duration must be" in short["errors"][0]
    assert mcp.write_shot("reference", "intro--16x9", _shot_html(1920, 1080))["ok"]
    assert shots.without_shape(film, "16:9") == []
    mcp.set_shot_edits("reference", "intro", {"elements": {"title": {"text": "Another word"}}})
    assert shots.without_shape(film, "16:9") == ["intro"], "the person retyped the original: the wide one still says the old word"
    assert mcp.write_shot("reference", "intro--16x9", _shot_html(1920, 1080))["ok"] and shots.without_shape(film, "16:9") == []


def test_what_is_drawn_stays_when_the_director_stops_early(film, mcp):
    sf = film.scenes()
    d = film.dir / "shots" / "second"
    d.mkdir()
    (d / "index.html").write_text(_shot_html(), encoding="utf-8")
    sf.scenes[1].shot = "second"
    film.save_scenes(sf)
    seen = []

    def ask(who, text, tick):
        assert "intro--16x9, second--16x9" in text
        mcp.write_shot("reference", "intro--16x9", _shot_html(1920, 1080))
        tick()
        return {"ok": False, "reason": "Claude's usage limit was reached"}
    got = shapes.draw(film, "16:9", lambda f, m: seen.append(m), ask=ask)
    assert got == {"drawn": ["intro"], "left": ["second"], "reason": "Claude's usage limit was reached"}
    assert "0 of 2" in seen[0] and "1 of 2" in seen[-1]


def test_only_claude_or_codex_is_asked(film, monkeypatch):
    who = lambda *on: monkeypatch.setattr(directors, "listing", lambda: {"directors": [{"id": i, "kind": k, "label": i, "available": i in on} for i, k in
                                                                                      (("local", "local"), ("claude-server", "claude-server"), ("codex@pc", "codex-client"))]})
    who("local")
    with pytest.raises(shapes.NoDirector, match="Claude or Codex"):
        shapes.director(film)
    who("local", "claude-server", "codex@pc")
    assert shapes.director(film)[0] == "codex@pc", "the person's order"
    film.update_meta(options=film.meta().options.model_copy(update={"director": "claude-server"}))
    assert shapes.director(film)[0] == "claude-server"


def test_a_cancelled_session_is_stopped(monkeypatch):
    from vt.util import Cancelled

    monkeypatch.setattr(shapes, "TICK", 0.2)
    started = []
    real = subprocess.Popen
    monkeypatch.setattr(subprocess, "Popen", lambda *a, **k: started.append(real(*a, **k)) or started[-1])
    k = dict(input="hello", capture_output=True, text=True, encoding="utf-8")
    assert shapes._ticking(lambda: None)([sys.executable, "-c", "import sys,time; t=sys.stdin.read(); time.sleep(.6); print(t)"], timeout=20, **k).stdout.strip() == "hello"

    def cancel():
        raise Cancelled()
    with pytest.raises(Cancelled):
        shapes._ticking(cancel)([sys.executable, "-c", "import time; time.sleep(60)"], timeout=60, **k)
    assert started[-1].poll() is not None
    with pytest.raises(subprocess.TimeoutExpired):
        shapes._ticking(lambda: None)([sys.executable, "-c", "import time; time.sleep(60)"], timeout=0.5, **k)
    assert started[-1].poll() is not None


def test_the_export_page_starts_it(film, monkeypatch):
    from fastapi.testclient import TestClient

    from vt.server.app import app

    web = TestClient(app)
    url = "/api/projects/reference/drawn-shapes"
    assert web.get(url).json()["16:9"] == 1
    assert web.post(url, json={"aspects": ["4:3"]}).status_code == 400
    monkeypatch.setattr(shapes, "director", lambda p: (_ for _ in ()).throw(shapes.NoDirector("needs Claude or Codex")))
    said = web.post(url, json={"aspects": ["16:9"]})
    assert said.status_code == 409 and "Claude or Codex" in said.text

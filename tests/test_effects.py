"""The effects library (docs/plans/PLAN-EFFECTS.MD): the list, the code that draws it, the layers that carry it and the routes the editor reads."""
import re

import pytest
from fastapi.testclient import TestClient

from vt import effects as FX
from vt import layers as L
from vt import paths


def _js(name):
    return (paths.RUNTIME / name).read_text(encoding="utf-8")


def _ids(letter, source):
    return set(re.findall(rf'\b{letter}\["([a-z0-9-]+)"\]\s*=', source))


def test_everything_listed_is_drawn_and_everything_drawn_is_listed():
    fx, g, css = _js("vt-fx.js"), _js("vt-graphics.js"), _js("vt-fx.css")
    drawn = {"looks": set(re.findall(r"\.lk-([a-z0-9-]+)", css)) - {"fill"}, "entrances": _ids("T", fx), "loop": _ids("L", fx), "exit": _ids("E", fx),
             "transitions": _ids("R", fx), "graphics": _ids("G", g) | set(re.findall(r"X\.fx\.graphic\[\"([a-z-]+)\"\] =", _js("vt-map.js"))) | set(re.findall(r'add\("([a-z0-9-]+)"', _js("vt-title3d.js"))), "effects": _ids("F", g)}
    for kind, ids in drawn.items():
        assert ids == FX.ids(kind), (kind, ids ^ FX.ids(kind))
        listed = [x["id"] for x in FX.catalogue()[kind]]
        assert len(listed) == len(set(listed)) and all(x["name"] and x["group"] for x in FX.catalogue()[kind])
    assert not FX.ids("graphics") & FX.ids("effects"), "one id, one thing: a clip names either by `preset`"
    assert sum(len(v) for v in drawn.values()) >= 220


def test_the_layers_code_knows_which_presets_cover_the_frame_and_which_looks_are_filled():
    layers, css = _js("vt-layers.js"), _js("vt-fx.css")
    full = set(re.findall(r'"([a-z-]+)"', re.search(r"const FULL = new Set\(\[(.*?)\]", layers)[1]))
    assert full == {g["id"] for g in FX.catalogue()["graphics"] if g.get("full")}
    filled = set(re.findall(r'"([a-z-]+)"', re.search(r"const FILLED = new Set\(\[(.*?)\]", layers)[1]))
    assert filled == set(re.findall(r"\.lk-([a-z-]+) \{ --fill:", css)) | {"dots"}


def test_nothing_depends_on_a_callback_a_seek_would_skip():
    for name in ("vt-fx.js", "vt-graphics.js"):
        assert not re.search(r"on(Update|Start|Complete)\s*:|Math\.random|Date\.now", _js(name)), name


def test_templates_and_looks_use_only_what_exists():
    fonts = set(FX.fonts())
    installed = set(re.findall(r"font-family:\s*'([^']+)'", (paths.FONTS / "fonts.css").read_text(encoding="utf-8")))
    assert fonts <= installed
    assert {x["font"] for x in FX.catalogue()["looks"] if "font" in x} <= fonts
    for t in FX.catalogue()["templates"]:
        for c in t["clips"]:
            if c["type"] == "graphic":
                assert c["preset"] in FX.presets(), t["id"]
            else:
                assert c["look"] in FX.ids("looks") and c["enter"] in FX.entrances() and c["exit"] in FX.ids("exit") and c.get("loop", "pulse") in FX.ids("loop"), t["id"]


def _doc(*clips):
    return {"tracks": [{"id": f"t{i}", "kind": "visual"} for i in range(len(clips))], "clips": [{"id": f"c{i}", "track": f"t{i}", "start": 1, "dur": 2, **c} for i, c in enumerate(clips)]}


def test_a_layer_keeps_its_look_and_motion_and_drops_what_does_not_exist():
    doc, errors = L.validate(_doc({"type": "text", "text": "Hi", "look": "neon", "enter": "fx-pop", "loop": "pulse", "exit": "blur", "exit_dur": 0.8, "style": {"color2": "#112233", "font": "Caveat"}},
                                  {"type": "text", "text": "Hi", "look": "nope", "enter": "nope", "loop": "nope", "exit": "nope", "style": {"font": "Comic Sans"}}), 10, {})
    assert not errors
    a, b = doc["clips"]
    assert (a["look"], a["enter"], a["loop"], a["exit"], a["exit_dur"], a["style"]["color2"], a["style"]["font"]) == ("neon", "fx-pop", "pulse", "blur", 0.8, "#112233", "Caveat")
    assert not {"look", "enter", "loop", "exit"} & set(b) and "font" not in b["style"] and "color2" not in b["style"]


def test_a_graphic_takes_its_starting_words_and_colours_from_the_library():
    doc, errors = L.validate(_doc({"type": "graphic", "preset": "subscribe"}, {"type": "graphic", "preset": "shake"}, {"type": "graphic", "preset": "quote-card", "text": "", "style": {"color": "#010203"}}), 10, {})
    assert not errors
    sub, shake, quote = doc["clips"]
    assert sub["text"].startswith("SUBSCRIBE") and sub["w"] == 0.5 and sub["style"]["color"] == "#ff0033"
    assert shake["preset"] == "shake" and quote["text"] == "" and quote["style"]["color"] == "#010203"
    assert L.validate(doc, 10, {}) == (doc, []), "a saved document is accepted again unchanged"
    assert "no motion graphic" in L.validate(_doc({"type": "graphic", "preset": "nope"}), 10, {})[1][0]


@pytest.mark.parametrize("name,ok", [("gsap.min.js", True), ("vt-fx.js", True), ("vt-fx.css", True), ("vt.js", False), ("..%2Fvt.js", False)])
def test_the_editor_gets_the_drawing_code_it_needs_and_no_other_file(name, ok):
    from vt.server.app import app

    assert (TestClient(app).get(f"/api/effects/runtime/{name}").status_code == 200) is ok


def test_the_editor_gets_the_list_and_the_typefaces():
    from vt.server.app import app

    c = TestClient(app)
    d = c.get("/api/effects").json()
    assert d["scripts"][0] == "gsap.min.js" and len(d["templates"]) >= 16 and "vt-fx.css" in d["styles"]
    font = re.search(r"/api/effects/font/([a-z0-9-]+\.woff2)", c.get("/api/effects/fonts.css").text)[1]
    assert c.get(f"/api/effects/font/{font}").status_code == 200
    assert c.get("/api/effects/font/fonts.css").status_code == 404


def test_a_director_finds_the_library_and_a_scene_may_name_its_cuts():
    from vt.visual_motion import catalogue, recipe

    assert set(FX.kit()) == {"looks", "loop", "exit", "graphics", "effects", "templates", "sounds", "yours"}
    assert recipe("fx-heart", "transitions") == "fx-heart" and recipe("fx-pop", "entrances") == "fx-pop"
    for kind, items in catalogue().items():
        assert len({r["id"] for r in items}) == len(items), kind


def test_a_persons_own_effect_is_kept_for_every_video(ref, tmp_path, monkeypatch):
    from vt.server.app import app

    monkeypatch.setattr(paths, "DATA", tmp_path)
    clips = [{"id": "a", "track": "v2", "type": "graphic", "preset": "subscribe", "start": 4.0, "dur": 2.0, "x": 0.3},
             {"id": "b", "track": "v1", "type": "text", "text": "শুরু", "look": "neon", "enter": "fx-jelly", "start": 4.5, "dur": 1.5, "style": {"size": 0.12, "color": "#ff0000", "weight": 700},
              "keyframes": [{"time": 4.5, "x": 0.2}, {"time": 5.5, "x": 0.8}]},
             {"id": "p", "track": "v3", "type": "media", "media": "of-this-video", "start": 4.0, "dur": 2.0}]
    with TestClient(app) as c:
        r = c.post("/api/effects/mine", json={"project": ref.id, "name": "  My   opener ", "clips": clips})
        assert r.status_code == 200, r.text
        made = r.json()
        assert made["name"] == "My opener" and [x["start"] for x in made["clips"]] == [0.0, 0.5]                     # the picture stays with its video
        text = made["clips"][1]
        assert text["look"] == "neon" and text["style"]["color"] == "#ff0000" and [k["time"] for k in text["keyframes"]] == [0.5, 1.5]
        assert not {"id", "track"} & set(text)
        assert [x["id"] for x in c.get("/api/effects/mine").json()] == [made["id"]] == [x["id"] for x in FX.kit()["yours"]]
        assert c.post("/api/effects/mine", json={"project": ref.id, "clips": clips[2:]}).status_code == 400
        assert c.delete(f"/api/effects/mine/{made['id']}").status_code == 200 and c.get("/api/effects/mine").json() == []
        assert c.delete(f"/api/effects/mine/{made['id']}").status_code == 404

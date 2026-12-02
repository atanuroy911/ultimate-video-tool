"""PLAN-ONE-EDITOR E3: the same handles and Design panel on every kind of scene, and the export draws what they set.

What HyperFrames' handles and panel write is our element's own fields (x, y, scale, rotation, css, ink). This checks, for a card in an explainer, a number,
a picture (a sticker) and a label over a stick-figure scene, that the real composition (opened the way the renderer opens it) puts the element where the
hand left it, at its size and turn, with the look the panel set, and that the export's frame differs from the untouched one. Skipped when HyperFrames has no browser."""
from __future__ import annotations

import pytest

AT = 3.0
STICK = {"set": {"id": "street2", "kind": "plain", "props": ["sign"], "time": "day", "weather": "none", "art": None},
         "camera": {"shot": "wide", "move": "none", "focus": None},
         "cast": [{"id": "host", "rig": "stick-basic", "role": "narrator", "name": "", "kind": "person", "emoji": None, "art": None,
                   "style": {"color": "#1f2937", "head": "round", "accessory": "none", "height": "adult", "hair": "none", "shirt": None, "skin": None}}],
         "actions": []}
CASES = {
    "card": ({"type": "value_card", "value": "5", "label": "small settings"}, None),
    "number": ({"type": "big_number", "value": "42", "unit": "%", "label": "of people"}, None),
    "picture": ({"type": "sticker", "emoji": "1f3e0", "label": "house"}, None),
    "stick label": ({"type": "title", "text": "Monday Morning"}, STICK),
}
EDIT = {"x": 0.3, "y": 0.35, "scale": 1.3, "rotation": 12.0, "css": {"border-radius": "22px", "box-shadow": "0 10px 30px rgba(0, 0, 0, 0.3)"}}
PROBE = """(() => {
  const w = document.querySelector('.el[data-el="0"]'); if (!w) return null;
  const r = w.getBoundingClientRect(), cs = getComputedStyle(w), pos = w.closest('.free-position');
  const m = pos ? new DOMMatrix(getComputedStyle(pos).transform) : null;
  return { centre: [(r.left + r.width / 2) / innerWidth, (r.top + r.height / 2) / innerHeight], size: [r.width, r.height], free: !!pos,
           radius: cs.borderTopLeftRadius, shadow: cs.boxShadow, turn: m ? Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI) : 0,
           shown: cs.display !== 'none' && cs.visibility !== 'hidden' };
})()"""


@pytest.fixture(scope="module")
def drawn(tmp_path_factory):
    """drawn(case, edited) -> (what the composition draws, the export's frame as an array)."""
    import numpy as np
    from PIL import Image

    from vt.compose.composer import resolve_composition, write_composition
    from vt.project import load_theme
    from vt.render import hyperframes as H
    from vt.schema import Beat, Beats, ScenesFile, Transcript, Word

    try:
        H._browser()
    except Exception as e:                                                      # noqa: BLE001
        pytest.skip(f"HyperFrames has no browser here: {str(e)[:120]}")
    root = tmp_path_factory.mktemp("every")
    words = [Word(id=f"w{i}", text=f"w{i}", start=0.3 + i * 0.4, end=0.6 + i * 0.4) for i in range(1, 9)]
    beats = Beats(beats=[Beat(id="b1", word_ids=[w.id for w in words], start=0.3, end=4.0, text="x")])
    theme = load_theme("paper")
    seen: dict = {}

    def look(case: str, edited: bool):
        key = (case, edited)
        if key not in seen:
            el, stick = CASES[case]
            el = {**el, "at_word": "w1", **(EDIT if edited else {})}
            scene = {"id": "s1", "beats": ["b1"], "layout": "stack", "elements": [el], **({"stick": stick} if stick else {})}
            sf = ScenesFile.model_validate({"planner": "claude", "scenes": [scene]})
            data = resolve_composition(sf, Transcript(words=words), beats, theme, "9:16", 5.0, None, media={})
            data["captions"] = []
            name = f"{case.replace(' ', '-')}-{int(edited)}"
            comp = write_composition(root / name, data, theme).parent
            facts = H.probe(comp, PROBE, AT)
            frame = np.asarray(Image.open(H.snapshot(comp, root / f"{name}-snap", [AT], gpu=False)[0]).convert("RGB")).astype("int16")
            seen[key] = (facts, frame)
        return seen[key]

    return look


@pytest.mark.parametrize("case", list(CASES))
def test_the_handles_and_the_panel_reach_the_export(drawn, case):
    import numpy as np

    plain, plain_frame = drawn(case, False)
    mine, mine_frame = drawn(case, True)
    assert plain and mine and mine["shown"], (plain, mine)
    assert mine["free"], "an element placed by hand is a free element"
    assert abs(mine["centre"][0] - EDIT["x"]) < 0.03 and abs(mine["centre"][1] - EDIT["y"]) < 0.03, f"it sits where the hand left it: {mine['centre']}"
    assert abs(mine["turn"] - EDIT["rotation"]) <= 1, f"it is turned as set: {mine['turn']}"
    assert mine["radius"] == "22px" and "30px" in mine["shadow"], f"the Design panel's look is drawn: {mine['radius']} {mine['shadow']}"
    assert float(np.abs(mine_frame - plain_frame).mean()) > 0.3, "the exported frame shows the change"


def test_a_gsap_ease_from_the_animation_section_is_kept_and_played(tmp_path):
    """E4: HyperFrames' animation section offers GSAP's eases; a point keeps one from the plan's list, refuses any other, and the export plays it."""
    from vt.compose.composer import resolve_composition, write_composition
    from vt.project import load_theme
    from vt.render import hyperframes as H
    from vt.schema import Beat, Beats, ScenesFile, Transcript, Word
    from vt.visual_motion import validate_points

    with pytest.raises(ValueError):
        validate_points([{"time": 1}, {"time": 2, "ease": "rough({points: 20})"}])
    assert validate_points([{"time": 1}, {"time": 2, "ease": "back.out"}])[1].ease == "back.out"
    try:
        H._browser()
    except Exception as e:                                                      # noqa: BLE001
        pytest.skip(f"HyperFrames has no browser here: {str(e)[:120]}")
    words = [Word(id=f"w{i}", text=f"w{i}", start=0.3 + i * 0.4, end=0.6 + i * 0.4) for i in range(1, 9)]
    beats = Beats(beats=[Beat(id="b1", word_ids=[w.id for w in words], start=0.3, end=4.0, text="x")])
    theme = load_theme("paper")

    def x_at(ease, at):
        el = {"type": "title", "text": "Hello", "at_word": "w1", "keyframes": [{"time": 1, "x": 0.2}, {"time": 3, "x": 0.8, "ease": ease}]}
        sf = ScenesFile.model_validate({"planner": "claude", "scenes": [{"id": "s1", "beats": ["b1"], "layout": "stack", "elements": [el]}]})
        data = resolve_composition(sf, Transcript(words=words), beats, theme, "9:16", 5.0, None, media={})
        data["captions"] = []
        comp = write_composition(tmp_path / ease.replace(".", "-"), data, theme).parent
        return H.probe(comp, "(() => { const r = document.querySelector('.el[data-el=\"0\"]').getBoundingClientRect(); return (r.left + r.width / 2) / innerWidth; })()", at)

    linear, back = x_at("linear", 2.6), x_at("back.out", 2.6)
    assert abs(linear - (0.2 + 0.6 * 0.8)) < 0.03, linear
    assert back > 0.8 + 0.005, f"back.out overshoots its end on the way: {back}"


def test_a_curved_way_from_arc_motion_is_kept_and_drawn_on_the_curve(tmp_path):
    """HyperFrames' arc motion on our points: a point keeps a bend (0 to 3), and the export draws the element on the curve the editor samples
    (motionMath.sampleMotion): half way along a 540 px way bent 2, it is 135 px to the left of the straight line, and on it at the ends."""
    from vt.compose.composer import resolve_composition, write_composition
    from vt.project import load_theme
    from vt.render import hyperframes as H
    from vt.schema import Beat, Beats, ScenesFile, Transcript, Word
    from vt.visual_motion import validate_points

    assert validate_points([{"time": 1}, {"time": 2, "curve": 2}])[1].curve == 2
    with pytest.raises(ValueError):
        validate_points([{"time": 1}, {"time": 2, "curve": 4}])
    try:
        H._browser()
    except Exception as e:                                                      # noqa: BLE001
        pytest.skip(f"HyperFrames has no browser here: {str(e)[:120]}")
    words = [Word(id=f"w{i}", text=f"w{i}", start=0.3 + i * 0.4, end=0.6 + i * 0.4) for i in range(1, 9)]
    beats = Beats(beats=[Beat(id="b1", word_ids=[w.id for w in words], start=0.3, end=4.0, text="x")])
    theme = load_theme("paper")
    el = {"type": "title", "text": "Hi", "at_word": "w1",
          "keyframes": [{"time": 1, "x": 0.25, "y": 0.5, "ease": "linear"}, {"time": 3, "x": 0.75, "y": 0.5, "ease": "linear", "curve": 2}]}
    sf = ScenesFile.model_validate({"planner": "claude", "scenes": [{"id": "s1", "beats": ["b1"], "layout": "stack", "elements": [el]}]})
    data = resolve_composition(sf, Transcript(words=words), beats, theme, "9:16", 5.0, None, media={})
    data["captions"] = []
    comp = write_composition(tmp_path / "c", data, theme).parent
    centre = "(() => { const r = document.querySelector('.el[data-el=\"0\"]').getBoundingClientRect(); return [(r.left + r.width / 2), (r.top + r.height / 2)]; })()"
    start, mid, end = H.probe(comp, centre, 1.0), H.probe(comp, centre, 2.0), H.probe(comp, centre, 3.2)
    assert abs(start[1] - 960) < 2 and abs(end[1] - 960) < 2, (start, end)
    assert abs(mid[0] - 540) < 2 and abs(mid[1] - (960 - 135)) < 2, f"half way it is on the curve: {mid}"

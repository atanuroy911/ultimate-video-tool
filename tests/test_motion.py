"""Motion graphics (vt/compose/motion.py + renderer/runtime/vt-motion.js): every shotcraft card is realised, choices are varied and stable."""
import json
from pathlib import Path
import re

from vt import paths
from vt.compose import motion as MO


def _registry():
    js = (paths.RUNTIME / "vt-motion.js").read_text(encoding="utf-8")
    out = {}
    for reg, letter in (("text", "T"), ("trans", "R"), ("scene", "S")):
        out[reg] = set(re.findall(rf'\b{letter}\["([a-z0-9-]+)"\]\s*=', js))
    return out


def test_every_one_of_the_124_cards_is_mapped_to_a_recipe_that_exists():
    cards = json.loads((paths.ROOT.parent / "third_party" / "video-shotcraft" / "index.json").read_text(encoding="utf-8"))["cards"]
    reg = _registry()
    names = {c["name"] for c in cards}
    assert len(names) == 124 and names <= set(MO.CARDS), sorted(names - set(MO.CARDS))
    missing = [(k, r, f) for k, (r, f) in MO.CARDS.items() if f not in reg[r]]
    assert not missing, missing
    used = set().union(*MO.POOLS.values(), MO.TRANSITIONS, MO.OPENINGS, MO.COVERING_OPENINGS, MO.OUTROS, MO.CAMERA, MO.RHYTHM)
    assert used <= reg["text"] | reg["trans"] | reg["scene"]


def _comp(n=12):
    sc = []
    for i in range(n):
        sc.append({"id": f"s{i + 1}", "start": i * 3.0, "end": i * 3.0 + 3, "elements": [{"type": "keyword", "text": "money" if i % 3 else "10 dollars"},
                                                                                         {"type": "sticker", "label": "coin"}, {"type": "tag", "text": "Why?"}]})
    return {"scenes": sc}


def test_choices_fit_the_content_vary_and_are_stable():
    d = MO.apply(_comp(), "auto", seed="p1")
    s = d["scenes"]
    assert s[0]["elements"][0]["fx"] == "countdown-arc-scatter"                       # "10 dollars": the number counts up
    assert s[1]["elements"][2]["fx"] in MO.POOLS["question"]                           # "Why?"
    fx = [e["fx"] for x in s for e in x["elements"]]
    assert all(a != b for a, b in zip(fx, fx[1:]) if a not in MO.POOLS["number"])     # never the same entrance twice in a row
    tx = [x.get("tx") for x in s[1:]]
    assert all(a != b for a, b in zip(tx, tx[1:]) if a and b) and sum(t is None for t in tx) >= 1
    assert s[0]["moves"][0] in MO.OPENINGS and s[-1]["moves"][0] in MO.OUTROS
    assert MO.apply(_comp(), "auto", seed="p1") == d                                    # deterministic
    assert "fx" not in json.dumps(MO.apply(_comp(), "off", seed="p1"))


def test_an_automatic_opening_leaves_the_first_frame_whole():
    # the owner's cartoon (2026-11-08): `fracture` hid the first 0.2 s behind bars of the ink colour
    for seed in ("a", "b", "c", "vt", "maya", "x1", "x2", "x3"):
        s = MO.apply({"scenes": [{"id": "s1", "start": 0, "end": 3, "elements": []}, {"id": "s2", "start": 3, "end": 6, "elements": []}]}, seed=seed)["scenes"]
        assert s[0]["moves"][0] in MO.OPENINGS and s[0]["moves"][0] not in MO.COVERING_OPENINGS
    asked = MO.apply({"scenes": [{"id": "s1", "start": 0, "end": 3, "camera_move": "fracture", "elements": []}]})["scenes"]
    assert asked[0]["moves"] == ["fracture"]                         # asked for by name: kept


def test_moves_seen_broken_in_the_style_films_stay_fixed():
    """Style films 2026-12-06: the mosaic cut covered the frame with flat background tiles (0.6 s of a striped ground with blank holes and
    nothing on it), and a bar chart's values ran into each other when wider than their bars."""
    js = (paths.RUNTIME / "vt-motion.js").read_text(encoding="utf-8")
    mosaic = js[js.index('R["mosaic-reframe"] ='):js.index('R["gradient-transition"] =')]
    assert "overlay(el" not in mosaic and "clipPath" in mosaic and "onUpdate:" not in mosaic, "tiles reveal the new shot; seeks render sets, not callbacks"
    css = (paths.RUNTIME / "vt.css").read_text(encoding="utf-8")
    assert re.search(r"\.bar-col \{[^}]*min-width: min-content", css)


def test_a_placed_element_gets_its_style_move_and_numbers_count_in_a_range():
    """Style films 2026-12-06: elements the director placed by hand took only a named entrance, never the style's move (fx), so chalk writing,
    slam-ins and count-ups were hardly seen in directed films; and a count-up moved only the first number of "600-1000"."""
    js = (paths.RUNTIME / "vt.js").read_text(encoding="utf-8")
    free = js[js.index("freeVisuals.forEach"):js.index("what the editor's hand needs")]
    assert "motionEnter(e.fx" in free and "!opening" in free
    motion = (paths.RUNTIME / "vt-motion.js").read_text(encoding="utf-8")
    count = motion[motion.index('T["countdown-arc-scatter"] ='):motion.index('T["countdown-arc-scatter"] =') + 700]
    assert "split(/(\d[\d,]*)/)" in count and "onComplete" in count


def test_arrival_layout_uses_the_resting_size_not_an_entrance_start():
    """flowStages runs at 0 s, where an entrance shows its start (the Slam at 2.8x). It read that as the element's size, so a title
    'settled' to 2.8x when the list arrived and ran off a landscape frame (Kino Montage check, 2026-12-06)."""
    js = (Path(__file__).resolve().parents[1] / "server/renderer/runtime/vt.js").read_text(encoding="utf-8")
    body = js[js.index("function flowStages()"):js.index("let flowed = false")]
    assert 'gsap.getProperty(w, "scale")' not in body and body.count("base = w._rest || 1") == 2
    assert 'w._rest = 1.18' in js


def test_a_wipe_takes_the_old_scene_off_and_a_cut_cuts():
    """On a see-through ground (paper, a board) the old scene stayed whole under the new one: a wipe now clips the old scene off with the
    same edge, and a cut-like recipe that leaves the old scene alone hides it at the cut, not 0.6 s later (Kino Montage check, 2026-12-06)."""
    root = Path(__file__).resolve().parents[1] / "server/renderer/runtime"
    motion = (root / "vt-motion.js").read_text(encoding="utf-8")
    wipe = motion[motion.index('R["wipe-transitions"] ='):motion.index('R["white-flash-logo-simplify-cut"]')]
    assert "tl.fromTo(prev" in wipe and "dirs[(k % 4) ^ 1]" in wipe
    vt = (root / "vt.js").read_text(encoding="utf-8")
    assert "ownTouchesPrev" in vt and "!ownTouchesPrev && own <= 0.2 ? own" in vt


def test_a_fade_between_two_card_scenes_does_not_double_expose():
    """On the style's own ground (no picture behind either scene) the old scene leaves in the first half of a fade instead of crossfading
    under the new one (Kino Montage check, 2026-12-06)."""
    vt = (Path(__file__).resolve().parents[1] / "server/renderer/runtime/vt.js").read_text(encoding="utf-8")
    assert '!prev.classList.contains("has-backdrop") && !el.classList.contains("has-backdrop")' in vt and "tdur * 0.45" in vt

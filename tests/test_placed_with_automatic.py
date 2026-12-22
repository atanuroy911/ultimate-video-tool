"""An element placed by the director and the automatic layout know about each other (renderer/runtime/vt.js clearPlaced): the automatic group moves into the
room beside what was placed; what was placed stays, and a scene without a collision keeps its layout. Opens the real page (skips without a browser)."""
from __future__ import annotations

import pytest

from test_director_authority import compose

pytestmark = [pytest.mark.browser]
BOXES = """(() => Object.fromEntries([...document.querySelectorAll('.stage .el, .vt-free-visual .el')].map((w) => { const r = w.getBoundingClientRect();
  return [w.getAttribute('data-el'), [r.left, r.top, r.right, r.bottom].map(Math.round)]; })))()"""
ICON = {"type": "icon", "name": "coin", "at_word": "w5"}
NUMBER = {"type": "big_number", "value": "73%", "label": "of the battery", "at_word": "w1"}


def boxes(tmp_path, name, aspect, *elements):
    from vt.render import hyperframes as HF

    if not HF.BIN.exists():
        pytest.skip("HyperFrames is not installed")
    comp, _ = compose(tmp_path, "claude", {"aspect": aspect, "layout": "stack", "elements": list(elements)}, name)
    try:
        return HF.probe(comp, BOXES, 4.5)
    except FileNotFoundError as e:
        pytest.skip(str(e))


def overlap(a, b):
    return max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))


@pytest.mark.parametrize("aspect", ["9:16", "16:9"])
def test_the_automatic_group_makes_room(tmp_path, aspect):
    at = {"x": 0.5, "y": 0.35} if aspect == "9:16" else {"x": 0.4, "y": 0.4}
    alone = boxes(tmp_path, "alone", aspect, {**NUMBER, **at})
    got = boxes(tmp_path, "both", aspect, {**NUMBER, **at}, ICON)
    assert got["0"] == alone["0"], "what the director placed does not move"
    assert overlap(got["0"], got["1"]) == 0, got
    w, h = (1080, 1920) if aspect == "9:16" else (1920, 1080)
    assert got["1"][0] >= 0 and got["1"][2] <= w and got["1"][1] >= 0 and got["1"][3] <= h


def test_nothing_changes_where_nothing_collides(tmp_path):
    plain = boxes(tmp_path, "plain", "9:16", ICON)
    got = boxes(tmp_path, "far", "9:16", ICON, {"type": "tag", "text": "note", "at_word": "w1", "x": 0.2, "y": 0.06})
    assert got["0"] == plain["0"]

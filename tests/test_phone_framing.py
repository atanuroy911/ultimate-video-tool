"""Found in the style films (2026-12-05, one 60 s narration made in every style with Claude directing):

1. The first frame was the bare background: an element the director placed by hand at 0 s faded in from nothing, while the automatic layout already
   kept its opening picture in place. Feeds show the first frame as the thumbnail, so a hand-placed opening is now in place at 0 s too.
2. In 9:16 a scene with one small badge in a 1920 px frame passed every check. The frame facts now say so (as a problem the director's revision acts
   on), without code resizing anything: the director decides how to make it bigger.

The page tests open the real composition in a headless browser (software drawing) and skip when HyperFrames has no browser here."""
from __future__ import annotations

import json

import pytest

ZERO = """(() => { window.__vt.seek(0); const w = document.querySelector('.vt-free-visual .el'); if (!w) return null;
  let low = 1; for (const n of [w, ...w.querySelectorAll('*')]) { const o = Number(getComputedStyle(n).opacity); if (n.getBoundingClientRect().width > 4) low = Math.min(low, o); }
  return low; })()"""


def _browser():
    from vt.render import hyperframes as H

    try:
        H._browser()
    except Exception as e:                                                      # noqa: BLE001
        pytest.skip(f"HyperFrames has no browser here: {str(e)[:120]}")
    return H


def _one_small_icon(ref, scale: float):
    from vt.compose import compose_project
    from vt.schema import Icon

    sf = ref.scenes()
    first = ref.beats().beats[0].word_ids[0]
    sc = sf.scenes[0]
    sc.elements = [Icon(name="battery", label="Not old age", at_word=first, x=0.5, y=0.3, scale=scale)]
    ref.save_scenes(sf.model_copy(update={"planner": "claude"}))
    index = compose_project(ref, "9:16")
    return index.parent, json.loads((index.parent / "data.json").read_text(encoding="utf-8"))["scenes"][0]


def test_a_hand_placed_opening_is_in_place_on_the_first_frame(ref):
    H = _browser()
    comp, scene = _one_small_icon(ref, 1.0)
    assert scene["elements"][0]["at"] <= 0.8
    assert H.probe(comp, ZERO, 0.0) >= 0.95, "every visible part of the opening element is drawn at 0 s"


def test_a_small_scene_in_a_tall_frame_is_reported_and_a_big_one_is_not(ref):
    H = _browser()
    comp, scene = _one_small_icon(ref, 1.0)
    t = round(min(scene["end"] - 0.2, scene["start"] + 1.5), 2)
    small = [f for f in H.frame_facts(comp, [t])[t] if "cover only" in f]
    assert small and "Make the main element bigger" in small[0], small
    from vt.director_review import problems
    assert problems(small) == small, "it is a problem the revision acts on, not information"
    comp, scene = _one_small_icon(ref, 2.6)
    assert not [f for f in H.frame_facts(comp, [t])[t] if "cover only" in f]

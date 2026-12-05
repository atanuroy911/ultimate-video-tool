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


def test_a_scene_that_opens_on_an_empty_frame_is_reported(tmp_path):
    """3. The review looks at each scene once everything has arrived, so a scene whose first element came 3 s late (only the caption on a bare
    board) looked fine. The frame facts now say so for any moment in that scene; a scene that opens on its element says nothing."""
    from vt.director_review import problems
    from vt.render.hyperframes import _bare_openings

    (tmp_path / "data.json").write_text(json.dumps({"scenes": [
        {"id": "s1", "start": 0.0, "end": 4.0, "elements": [{"type": "icon", "at": 0.06, "_i": 0}]},
        {"id": "s2", "start": 4.0, "end": 10.0, "elements": [{"type": "keyword", "at": 8.4, "_i": 1}, {"type": "big_number", "at": 7.0, "_i": 0}]},
        {"id": "s3", "start": 10.0, "end": 12.0, "elements": []},
    ]}), encoding="utf-8")
    got = _bare_openings(tmp_path, [1.0, 8.0, 11.0])
    assert list(got) == [8.0]
    assert "first 3.0 s" in got[8.0] and "element 0 (big_number)" in got[8.0] and "at_word" in got[8.0]
    assert problems([got[8.0]]) == [got[8.0]], "it is a problem the revision acts on"


def test_a_directors_placement_is_for_its_own_format_and_a_persons_for_every_format(ref):
    """4. The director placed elements in 9:16 (the project's format, the one it looks at); the same fractions in 16:9 put labels on each other in
    most scenes of the Infographic film. Another format now lays such an element out itself; a person's own placement still holds everywhere."""
    from vt.compose import compose_project
    from vt.schema import Icon

    sf = ref.scenes()
    first = ref.beats().beats[0].word_ids[0]
    sf.scenes[0].elements = [Icon(name="battery", label="Not old age", at_word=first, x=0.5, y=0.3, scale=2.2),
                             Icon(name="heart", label="Kept", at_word=first, x=0.2, y=0.7, scale=1.5, edited=True)]
    ref.save_scenes(sf.model_copy(update={"planner": "claude"}))

    def placed(aspect):
        index = compose_project(ref, aspect)
        return [(e.get("x"), e.get("scale")) for e in json.loads((index.parent / "data.json").read_text(encoding="utf-8"))["scenes"][0]["elements"]]

    assert ref.meta().aspect == "9:16"
    assert placed("9:16") == [(0.5, 2.2), (0.2, 1.5)]
    assert placed("16:9") == [(None, 1.0), (0.2, 1.5)]

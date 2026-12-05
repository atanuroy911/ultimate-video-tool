"""Style films 2026-12-06 (Story, Claude directing): the director asked to remove one item of a story scene, a full-frame tint the frame facts
had wrongly called an obstacle ({"element": 0, "item": 0, "remove": true}). The whole story element went, and with it the car, the fire, the desk
and the cup: 8 s of blank paper. Now only that item goes, later changes in the same answer still name the items they meant, and a tint is not
measured as covering anything."""
from vt.director_review import apply_changes
from vt.paths import RENDERER
from vt.schema import Scene


def _street() -> Scene:
    return Scene.model_validate({"id": "s8", "beats": ["b1"], "layout": "hero", "elements": [{"type": "story", "at_word": "w1", "bg": {"type": "street"}, "items": [
        {"type": "overlay", "color": "#ff7a1a", "alpha": 0.18},
        {"type": "car", "x": 270, "y": 620, "s": 1.2, "enter": "slideL"},
        {"type": "icon", "name": "fire", "x": 420, "y": 330, "s": 2, "at": 41.43, "enter": "pop"}]}]})


def test_removing_one_story_item_keeps_the_scene():
    new, skipped = apply_changes(_street(), [{"element": 0, "item": 0, "remove": True}, {"element": 0, "item": 2, "set": {"enter": "none"}}])
    items = new.elements[0].model_dump()["items"]
    assert not skipped and [x["type"] for x in items] == ["car", "icon"]
    assert items[1]["enter"] == "none", "item 2 in the same answer is still the fire icon"


def test_a_wrong_item_number_is_reported_and_nothing_goes():
    new, skipped = apply_changes(_street(), [{"element": 0, "item": 7, "remove": True}])
    assert skipped and len(new.elements[0].model_dump()["items"]) == 3


def test_a_tint_is_not_measured_as_an_obstacle():
    js = (RENDERER / "scripts" / "measure-frame.mjs").read_text(encoding="utf-8")
    assert '"particles","overlay"' in js

"""What the person did by hand survives a Director answer (human in the loop, decision 9).

The Video Script says which scenes there are and what is in them; it has no place for what the person set by hand on the timeline and the canvas:
a scene's exact start, and an element's position, size, turn, see-through, 3D and crop transform, motion points, Design-panel looks, exact times
and entrance. A Director answer is compiled from the script, so without this every one of those went back to the default. Here they are carried
from the plan before the answer onto the same scene (same id, same sentences) and the same element (same kind, appearing on the same word, or with
the same text). What the Director decided (which elements, their words, their content) is never changed: only the person's hand settings are put back.
"""
from __future__ import annotations

from ..schema import ScenesFile

HAND = ("id", "edited", "css", "start", "end", "x", "y", "scale", "rotation", "opacity", "transform", "keyframes", "entrance")


def _hand(el) -> dict:
    """The hand settings an element has that are not the defaults."""
    set_ = el.model_dump(exclude_defaults=True, exclude_none=True)
    return {k: getattr(el, k) for k in HAND if k in set_}


def _same(a, b) -> bool:
    if getattr(a, "type", None) != getattr(b, "type", None):
        return False
    aw, bw = getattr(a, "at_word", None), getattr(b, "at_word", None)
    if aw and aw == bw:
        return True
    at, bt = getattr(a, "text", None), getattr(b, "text", None)
    return bool(at) and at == bt


def keep_person_edits(new: ScenesFile, before: ScenesFile) -> ScenesFile:
    was = {s.id: s for s in before.scenes}
    scenes = []
    for sc in new.scenes:
        old = was.get(sc.id)
        if old is None or old.beats != sc.beats:
            scenes.append(sc)
            continue
        update: dict = {}
        if sc.start is None and old.start is not None:
            update["start"] = old.start
        free = [e for e in old.elements if _hand(e)]
        if free:
            elements = []
            for el in sc.elements:
                match = next((o for o in free if _same(o, el)), None)
                if match is not None:
                    free.remove(match)
                    el = el.model_copy(update=_hand(match))
                elements.append(el)
            update["elements"] = elements
        scenes.append(sc.model_copy(update=update) if update else sc)
    return new.model_copy(update={"scenes": scenes})

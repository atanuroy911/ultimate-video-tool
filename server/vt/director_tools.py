"""The director's tools for fixing its own cut (docs/plans/PLAN-SELF-FIX.MD). One action changes one scene and answers in plain words:
"done: ..." or "refused: ... (what to do instead)". The answer goes back to the director on its next look, beside the new frame, so it sees what its
action did. Nothing here judges the frame: the tools only do what they are asked, or say why they cannot.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Callable, Optional

from .schema import Scene

TOOLS = ("set", "add", "remove", "focus", "redraw", "caption", "undo", "look", "keep")

# the brief's tool list: one line and one example each (Anthropic, "Writing effective tools for agents": few clear tools, an example beats a description)
GUIDE = """Your tools. Each action is one JSON object in `actions` and names the fault it fixes with "fixes": the number of the fault in `faults`, counting from 1 (look and keep: the fault they are about).
Every action answers on your next look: "done", "refused" (why, and what to do instead), "no change" (it already was so) or "repeat" (you did it before and the fault stayed).
- set: change fields of an element, or of one item of a story element. {"tool": "set", "element": 0, "fixes": 1, "fields": {"x": 0.5, "y": 0.2, "scale": 0.7}}
  Or place it in a free cell of the grid: {"tool": "set", "element": 2, "fixes": 1, "cell": "B1"} (the measurements list where things are and the free cells).
  x and y are the element's centre as a fraction of the frame (0 to 1 from the left and from the top); scale resizes (1 is normal); rotation turns it;
  at_word ("w12") is the word it appears on; entrance "none" removes its fade; any other field it shows can be changed too, for example a shorter text.
  On a story element add "item": its number, and set that item's fields (x and y in design units, 0-540 across, 0-960 down).
  On a cartoon, move a character with its own x and y in `cast` (set `cast` to the whole list again), not by moving the set.
- add: put a new element in the scene, when something is missing (an empty start, a figure with no chart). Give all its fields, as the elements you see have them.
  {"tool": "add", "fixes": 1, "fields": {"type": "icon", "name": "lucide:car", "label": "Electric", "at_word": "w12", "x": 0.5, "y": 0.5}}
- remove: take an element away, or one item of a story element. {"tool": "remove", "element": 2, "fixes": 1} or {"tool": "remove", "element": 1, "item": 3, "fixes": 1}
- focus: where the subject of the scene's picture is, so the crop and the camera keep it in frame. {"tool": "focus", "fixes": 1, "x": 0.5, "y": 0.3}
- redraw: paint the scene's picture again from a new description, when what it shows is wrong (a second head, a TV that is not in the story,
  the wrong place). Describe the NEW picture you want, not the one you see: what to show, where, and how big, in one sentence. Costs a minute.
  {"tool": "redraw", "fixes": 1, "draw": "close-up of a cracked phone on a desk"}
  Add "element": n to redraw a picture element instead of the background.
- caption: move this scene's captions up or down: "y" is their bottom edge, 0 top to 1 bottom. {"tool": "caption", "fixes": 1, "y": 0.8}
  Over a scene you drew yourself whose own texts say every spoken word, turn them off: {"tool": "caption", "fixes": 1, "show": false}; true brings them back.
- undo: put the scene back as it was before your last look's changes, when they made it worse. {"tool": "undo", "fixes": 1}
- look: see this scene at another moment on your next look, in seconds from the scene's start. {"tool": "look", "at": 1.5}
- keep: leave a measured problem as it is on purpose, and say why. {"tool": "keep", "fact": "Element 2 (icon) covers 12% of element 1 (title).", "why": "the icon is a badge on the title"}"""


@dataclass
class Context:
    """What the tools may use beyond the scene: drawing a picture (sid, description, element or None) -> media id, and the video's redraw budget."""

    draw: Optional[Callable[[str, str, Optional[int]], str]] = None
    redraws_left: int = 2
    look_at: Optional[float] = None                                     # the moment asked for, read by the loop for the next look
    kept: list[dict] = field(default_factory=list)
    faults: Optional[list] = None                                       # this look's faults: when given, every change must name the one it fixes
    seen: str = ""                                                      # what the director said it sees: a redraw must describe a different picture
    portrait: bool = False                                              # a 9:16 video: the phone's buttons cover the bottom 16 %
    touched: set = field(default_factory=set)
    undo: Optional[Scene] = None                                        # the scene before the last look's changes                           # (element, item, field) set in this look: a second value for the same field is refused
    before: set = field(default_factory=set)                            # actions of earlier looks at this scene: the same one again is a repeat


CHANGES = ("set", "add", "remove", "focus", "redraw", "caption")
CELLS = {c + r: ((i + 0.5) / 3, (j + 0.5) / 3) for i, c in enumerate("ABC") for j, r in enumerate("123")}


def key(action: dict) -> str:
    """An action without its fault number: the same change named for another fault is still the same change."""
    import json

    return json.dumps({k: v for k, v in sorted((action or {}).items()) if k != "fixes"}, sort_keys=True, default=str)


def _words(text: str) -> set:
    import re

    return {w for w in re.findall(r"[a-z]+", text.lower()) if len(w) > 2}


def act(sc: Scene, action: dict, ctx: Context) -> tuple[Scene, str]:
    """Run one action on the scene. Returns the scene (changed or not) and the answer for the director: it starts with done, refused, no change or repeat."""
    tool = str((action or {}).get("tool") or "").strip().lower()
    if tool in CHANGES and ctx.faults is not None:
        n = action.get("fixes")
        if not isinstance(n, int) or not 1 <= n <= len(ctx.faults):        # counted from 1, as people and models count (gemma4:e4b wrote 1 for its only fault)
            return sc, ('refused: list the fault first in `faults`, then name it with "fixes": its number.' if not ctx.faults else
                        f'refused: name the fault this fixes with "fixes": {"1" if len(ctx.faults) == 1 else f"1 to {len(ctx.faults)}"}. A change that fixes no fault is not made.')
    if tool in CHANGES and key(action) in ctx.before:
        return sc, "repeat: you did exactly this on an earlier look and the fault is still there. Do something else, or keep it with the reason."
    new, said = _act(sc, action, ctx)
    if tool in CHANGES:
        ctx.before.add(key(action))
    return new, said


def _act(sc: Scene, action: dict, ctx: Context) -> tuple[Scene, str]:
    from .director_review import apply_changes




    tool = str((action or {}).get("tool") or "").strip().lower()
    if tool not in TOOLS:
        return sc, f"refused: there is no tool {tool!r}; use one of {', '.join(TOOLS)}."
    el = action.get("element")
    if tool in ("set", "remove"):
        if not isinstance(el, int):
            return sc, f'refused: {tool} needs "element": the element\'s number (0 to {len(sc.elements) - 1}).' if sc.elements else f"refused: this scene has no elements to {tool}."
        change: dict = {"element": el}
        if action.get("item") is not None:
            change["item"] = action["item"]
        if tool == "remove":
            change["remove"] = True
        else:
            fields = dict(action.get("fields") or action.get("set") or {k: v for k, v in action.items() if k not in ("tool", "element", "item", "fields", "set", "fixes", "cell")})
            if action.get("cell") is not None:
                cell = str(action["cell"]).strip().upper()
                if cell not in CELLS:
                    return sc, f"refused: there is no cell {action['cell']!r}; cells are A1 to C3 (A B C from the left, 1 2 3 from the top)."
                fields["x"], fields["y"] = (round(v, 3) for v in CELLS[cell])
            if not fields:
                return sc, f'refused: set changed nothing; give the fields to change in "fields", for example {{"tool": "set", "element": {el}, "fields": {{"y": 0.3}}}}.'
            change["set"] = fields
            twice = [k for k in fields if (el, action.get("item"), k) in ctx.touched]
            if twice:                                                   # gemma4:e4b set element 0 three times in one look, one value per fault: only the last counted
                return sc, (f"refused: you already set {', '.join(twice)} of element {el} in this look. Give each field one value per look; "
                            "one change can fix several faults.")
        new, skipped = apply_changes(sc, [change])
        if skipped:
            what = "; ".join(skipped)
            return new, (f"partly done; refused: {what}" if new != sc else f"refused: {what}. Use only the fields the element shows, with values of the same kind.")
        target = f"element {el}" + (f" item {action['item']}" if action.get("item") is not None else "")
        if tool == "set":
            ctx.touched |= {(el, action.get("item"), k) for k in change["set"]}
        if new == sc and tool == "set":
            return sc, (f"no change: {target} already has " + ", ".join(f"{k}={v!r}" for k, v in change["set"].items()) +
                        ". If it is still wrong, change something else about it, or another element.")
        return new, (f"done: removed {target} (on your next look the elements after it are numbered one lower)." if tool == "remove" else f"done: {target} now has " + ", ".join(f"{k}={v!r}" for k, v in change["set"].items()) + ".")
    if tool == "add":
        return _add(sc, action)
    if tool == "focus":
        if sc.backdrop is None:
            return sc, "refused: this scene has no background picture to focus; move a picture element with set instead."
        try:
            x, y = float(action.get("x")), float(action.get("y"))
        except (TypeError, ValueError):
            return sc, 'refused: focus needs "x" and "y", each 0 to 1 (where the subject is in the whole picture, from the left and from the top).'
        if not (0 <= x <= 1 and 0 <= y <= 1):
            return sc, f"refused: x and y must be 0 to 1; you gave {x}, {y}."
        if (sc.backdrop.fx, sc.backdrop.fy) == (x, y):
            return sc, f"no change: the picture is already framed on ({x:.2f}, {y:.2f})."
        return sc.model_copy(update={"backdrop": sc.backdrop.model_copy(update={"fx": x, "fy": y})}), f"done: the picture is framed on ({x:.2f}, {y:.2f})."
    if tool == "redraw":
        draw = " ".join(str(action.get("draw") or action.get("prompt") or "").split())
        if len(draw) < 8:
            return sc, 'refused: redraw needs "draw": one sentence saying what the picture shows, where, and how big.'
        new_words, seen_words = _words(draw), _words(ctx.seen)
        if seen_words and len(new_words & seen_words) >= 0.6 * max(1, len(new_words)):     # gemma4:e2b redrew pictures with the words it used to describe them (2026-12-06)
            return sc, "refused: that describes the picture you see. Describe the new picture you want instead: what it should show that this one does not."
        if ctx.redraws_left <= 0:
            return sc, "refused: no redraws are left for this video; fix the frame with set, focus or remove, or keep the picture."
        if isinstance(el, int):
            if not 0 <= el < len(sc.elements) or "media" not in sc.elements[el].model_dump():
                return sc, f"refused: element {el} is not a picture; leave out \"element\" to redraw the scene's background picture."
        elif sc.backdrop is None:
            return sc, "refused: this scene has no picture to redraw. " + _what_shows(sc)
        if ctx.draw is None:
            return sc, "refused: no picture server is connected; fix the frame with set, focus or remove instead."
        ctx.redraws_left -= 1
        try:
            media = ctx.draw(sc.id, draw[:300], el if isinstance(el, int) else None)
        except Exception as e:                                          # noqa: BLE001 — the director hears why and goes on with the other tools
            return sc, f"refused: the picture server failed ({str(e)[:160]}); fix the frame with the other tools."
        if isinstance(el, int):
            d = sc.model_dump(exclude_none=True)
            d["elements"][el]["media"] = media
            return Scene.model_validate(d), f"done: element {el} is a new picture of: {draw[:120]}."
        bd = sc.backdrop.model_copy(update={"media": media, "fx": None, "fy": None})   # a new picture has its own subject
        return sc.model_copy(update={"backdrop": bd}), f"done: the background is a new picture of: {draw[:120]}. {ctx.redraws_left} redraw(s) left."
    if tool == "undo":
        if ctx.undo is None or ctx.undo == sc:
            return sc, "refused: there is nothing to undo: your last look changed nothing in this scene."
        return ctx.undo, "done: the scene is back as it was before your last look's changes."
    if tool == "caption" and isinstance(action.get("show"), bool):
        if not action["show"] and not sc.shot:
            return sc, "refused: only a scene you drew yourself, whose own texts say every spoken word, may go without captions: most people watch without sound."
        if sc.caption.show == action["show"]:
            return sc, f"no change: the captions of this scene are already {'on' if action['show'] else 'off'}."
        return sc.model_copy(update={"caption": sc.caption.model_copy(update={"show": action["show"]})}), f"done: the captions of this scene are {'on' if action['show'] else 'off'}."
    if tool == "caption":
        try:
            y = float(action.get("y"))
        except (TypeError, ValueError):
            return sc, 'refused: caption needs "y": where the bottom edge of the captions sits, 0 top to 1 bottom (on a phone, 0.8 keeps them clear of the buttons).'
        low = 0.84 if ctx.portrait else 0.95                           # gemma4:e4b moved captions to 0.85-0.9, into the phone's buttons (2026-12-06)
        if not 0.3 <= y <= low:
            return sc, (f"refused: y {y} puts the captions " + ("under the phone's buttons (the bottom 16 % of a portrait frame)" if y > low else "too high to read as captions") +
                        f"; use 0.3 to {low}. To clear room below an element, move the element up instead.")
        if sc.caption.y == y:
            return sc, f"no change: the captions already sit at y={y}."
        return sc.model_copy(update={"caption": sc.caption.model_copy(update={"y": y})}), f"done: the captions' bottom edge is at y={y}."
    if tool == "look":
        try:
            at = float(action.get("at"))
        except (TypeError, ValueError):
            return sc, 'refused: look needs "at": seconds from the scene\'s start.'
        ctx.look_at = max(0.0, at)
        return sc, f"done: your next look shows {at:.1f} s into the scene."
    fact, why = str(action.get("fact") or "").strip(), str(action.get("why") or "").strip()
    if not fact or not why:
        return sc, 'refused: keep needs "fact" (the measured line, as written) and "why" (why it is right as it is).'
    ctx.kept.append({"fact": fact, "why": why})
    return sc, "done: kept as it is."


def _add(sc: Scene, action: dict) -> tuple[Scene, str]:
    """A new element at the end of the scene, exactly as the director described it; what the plan's schema does not accept is refused with the reason."""
    fields = dict(action.get("fields") or {})
    if action.get("cell") is not None:
        cell = str(action["cell"]).strip().upper()
        if cell not in CELLS:
            return sc, f"refused: there is no cell {action['cell']!r}; cells are A1 to C3 (A B C from the left, 1 2 3 from the top)."
        fields["x"], fields["y"] = (round(v, 3) for v in CELLS[cell])
    if not fields.get("type") or not fields.get("at_word"):
        return sc, 'refused: add needs "fields" with at least "type" (for example icon, bar_chart, value_card) and "at_word" (the word it appears on), and what that type shows.'
    d = sc.model_dump(exclude_none=True)
    same = [i for i, e in enumerate(d["elements"]) if all(e.get(k) == v for k, v in fields.items())]
    if same:
        return sc, f"no change: element {same[0]} is already exactly this."
    d["elements"].append(fields)
    try:
        new = Scene.model_validate(d)
    except Exception as e:                                              # noqa: BLE001 — the director hears which field is wrong
        errors = e.errors()[:4] if hasattr(e, "errors") else []
        what = "; ".join(f"{'.'.join(str(x) for x in er['loc'][2:]) or 'type'}: {er['msg']}" for er in errors) or str(e)[:200]
        return sc, f"refused: this {fields['type']} is not complete or has a field it cannot have ({what[:400]})."
    return new, f"done: element {len(d['elements']) - 1} is a new {fields['type']}, on screen from {fields['at_word']}."


def _what_shows(sc: Scene) -> str:
    """What a director can change instead when a scene has no picture to redraw: its icons, emoji and picture elements."""
    shown = []
    for i, e in enumerate(sc.elements):
        d = e.model_dump(exclude_none=True)
        fields = [k for k in ("media", "icon", "emoji", "name") if d.get(k)]
        if fields:
            shown.append(f"element {i} ({d.get('type', 'element')}: {', '.join(fields)})")
    if shown:
        return "What this scene shows comes from " + "; ".join(shown) + ": change those fields with set, or redraw a picture element with \"element\"."
    return "It shows only text and cards: change their text or place with set, or keep the scene as it is."

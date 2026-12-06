"""The director looks at its own cut: a frame of every scene goes back to the AI that planned the video, and what it decides is applied.

The AI sees what the viewer would see and can change anything about what is on screen: move, resize or remove an element, change its fields, move a
character, move a story item. Nothing here judges the frame; code only keeps a change the plan's schema accepts. A director working from the person's
computer does the same through MCP (preview_frames, update_scene). Every prompt and answer is in Details, AI conversations (vt/ai/talk.py).
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Callable, Optional

from PIL import Image

from .compose import FORMATS
from .house_rules import prompt as notes
from .project import Project
from .schema import Scene, validate_scenes
from .util import file_hash, now_iso, read_json, write_json

REPORT = "director_review.json"
ROUNDS = 1                                   # one look and one revision (owner decision 9): what is still wrong after it is listed for the person, who fixes it in the editor
MAX_SCENES = 12

SCHEMA = {
    "type": "object",
    "properties": {
        "people": {"type": "array", "items": {"type": "string"}},
        "what_i_see": {"type": "string"},
        "looks_right": {"type": "boolean"},
        "changes": {"type": "array", "items": {"type": "object", "properties": {
            "element": {"type": "integer", "minimum": 0},
            "remove": {"type": "boolean"},
            "item": {"type": "integer", "minimum": 0},
            "set": {"type": "object"},
        }, "required": ["element"]}},
    },
    "required": ["people", "what_i_see", "looks_right", "changes"],
}

SYSTEM = """You are the director of this video, looking at one frame of your own cut, exactly as the viewer will see it. Judge it the way a viewer would: is the \
frame clear, does it show what the narrator is saying, can every word be read, is anyone's face covered, is it attractive enough to keep watching?

If it is right, say so and change nothing. If not, change whatever you need. Each change names an element by its number and either removes it or sets fields on it, for example {"element": 0, "set": {"x": 0.5, "y": 0.2, "scale": 0.7}}:
- x and y place an element: the centre of the element, as a fraction of the frame, 0 to 1 from the left and from the top. scale resizes it (1 is normal), rotation turns it. On a cartoon, move a character with its own x and y (feet) in `cast`, not by moving the whole set; `arrive` says when it appears (0 is already there), and entrance "none" removes an element's fade.
- Any other field the element shows below can be changed too, for example a shorter text.
- On a cartoon, set `cast` to the whole list again with new x values to move the characters across the set.
- On a story element, add `item` (its number) and set that item's fields, or remove just that item with "remove": true; its x and y are in design units, 0-540 across and 0-960 down.
To take an element away, give it "remove": true; never set a field to "none".
The captions always sit near the bottom of the frame.

Look before you decide. In `people`, write one line for each person or character: can you see their eyes, nose and mouth, or does something sit in front of them, and what? In `what_i_see`, say what sits on top of what, and what a viewer reads first. Only then answer `looks_right` and give your changes. Return only the JSON.

""" + notes("plan")


def _frame_times(comp_dir: Path, sf) -> list[tuple[str, float]]:
    """One moment per scene, once what it shows has arrived."""
    data = read_json(comp_dir / "data.json", {}) or {}
    planned = {s.id for s in sf.scenes}
    out = []
    for s in data.get("scenes", []):
        sid = s.get("src") or s.get("id")
        if sid not in planned or s.get("end", 0) <= s.get("start", 0):
            continue
        arrived = max([float(e.get("at", s["start"])) for e in s.get("elements", [])] or [s["start"]])
        out.append((sid, round(min(s["end"] - 0.15, max(arrived + 0.8, (s["start"] + s["end"]) / 2)), 3)))
    return out[:MAX_SCENES]


def problems(facts: Optional[list[str]]) -> list[str]:
    """The measured facts that are about something wrong. 'Nothing covers any character' and 'Empty across the frame' are information for the director, not trouble."""
    return [f for f in facts or [] if f != "Nothing covers any character." and not f.startswith("Empty across the frame")]


def _left(measured: Optional[tuple[list[tuple[str, float]], dict]]) -> list[dict]:
    """What is still wrong in the cut as it now stands, scene by scene: the Quality check lists it for the person (code never fixes it behind the director's back)."""
    times, facts = measured or ([], {})
    return [{"scene": sid, "at": at, "facts": bad} for sid, at in times if (bad := problems(facts.get(at)))]


def _png(path: Path, side: int = 768) -> bytes:
    from .ai.vision import _png as png

    return png(Image.open(path), side)


def _scene_prompt(sc: Scene, words: str, facts: Optional[list[str]] = None) -> str:
    from .visuals.choices import prompt as visual_choices

    els = [{"element": i, **e.model_dump(exclude_none=True, exclude_defaults=True, exclude={"edited", "id"})} for i, e in enumerate(sc.elements)]
    measured = "Measured on this exact frame (exact numbers; your eyes can miss these):\n" + "\n".join("- " + f for f in facts) + "\nFor each problem fact, give one change to the element it names. Change only what those facts name; leave correct parts alone. This is your one revision.\n\n" if facts else ""
    choices = visual_choices([(sc.id, words)])
    return f'{measured}The narrator is saying: "{words}"\n\nWhat is on screen in this frame, by number:\n{json.dumps(els, ensure_ascii=False, indent=1)}' + ("\n\n" + choices if choices else "")


def apply_changes(sc: Scene, changes: list[dict]) -> tuple[Scene, list[str]]:
    """The director's changes, one at a time: one the schema refuses is reported and the others stay."""
    current, skipped, gone, gone_items = sc, [], set(), set()       # removals wait until the end, so the numbers in later changes still match
    for ch in changes or []:
        i = ch.get("element")
        if not isinstance(i, int) or not 0 <= i < len(sc.elements):
            skipped.append(f"there is no element {i}")
            continue
        if ch.get("remove") and ch.get("item") is not None:          # one item of a story element, not the whole scene (style films 2026-12-06:
            if not 0 <= ch["item"] < len(sc.elements[i].model_dump().get("items") or []):   # removing a tint took the car, the fire, the desk and the cup)
                skipped.append(f"element {i} has no item {ch['item']}")
            else:
                gone_items.add((i, ch["item"]))
            continue
        if ch.get("remove"):
            gone.add(i)
            continue
        # the fields go under "set"; the director also writes them beside "element" ({"element": 0, "x": 0.5, "y": 0.12, "scale": 0.6}): the same change,
        # which was dropped without a word (style films round 4: a big number left under a compare card the director had moved off it)
        fields = ch.get("set") or {k: v for k, v in ch.items() if k not in ("element", "item", "remove", "set")}
        if not fields:
            skipped.append(f"the change to element {i} set nothing")
            continue
        if ch.get("item") is not None and not 0 <= ch["item"] < len((current.model_dump(exclude_none=True)["elements"][i].get("items") or [])):
            skipped.append(f"element {i} has no item {ch['item']}")
            continue

        def attempt(part: dict):
            d = current.model_dump(exclude_none=True)
            el = d["elements"][i]
            (el["items"][ch["item"]] if ch.get("item") is not None else el).update(part)
            return Scene.model_validate(d)

        try:
            current = attempt(fields)
        except Exception as e:
            if hasattr(e, "errors"):
                details = "; ".join(f"{'.'.join(map(str, error['loc']))}: {error['msg']}" for error in e.errors()[:3])
            else:
                details = str(e)
            refused = []
            for k, v in fields.items():                                 # one field the element does not have must not cost the others (the move and the size)
                try:
                    current = attempt({k: v})
                except Exception:  # noqa: BLE001 — reported below
                    refused.append(k)
            skipped.append(f"element {i}: {', '.join(refused)} not changed ({details[:300]})" if refused and len(refused) < len(fields) else f"element {i}: {details[:400]}")
    if gone_items:
        d = current.model_dump(exclude_none=True)
        for i in {i for i, _ in gone_items}:
            d["elements"][i]["items"] = [x for k, x in enumerate(d["elements"][i]["items"]) if (i, k) not in gone_items]
        current = Scene.model_validate(d)
    if gone:
        d = current.model_dump(exclude_none=True)
        d["elements"] = [e for i, e in enumerate(d["elements"]) if i not in gone]
        current = Scene.model_validate(d)
    return current, skipped


def review(p: Project, progress: Callable[[float, str], None] = lambda f, m: None, compose: Optional[Callable[[Project], Any]] = None, provider=None) -> dict:
    """The director looks at the whole cut (ROUNDS: one look and one revision). Returns the report it also writes to director_review.json, with what is left to look at."""
    from .ai.providers import AIUnavailable, complete_json
    from .pipeline import compose_all
    from .render.hyperframes import frame_facts, snapshot

    compose = compose or compose_all
    report = read_json(p.dir / REPORT, None)
    if report and report.get("scenes_hash") == file_hash(p.scenes_path):       # this exact plan was already looked at
        return report
    tag = FORMATS[p.meta().aspect]["tag"]
    tr, beats = p.transcript(), p.beats()
    by_beat = {b.id: b.text for b in beats.beats}
    report = {"at": now_iso(), "rounds": [], "changed": 0}
    measured, stale = None, False                                               # the latest measurement of the cut, and whether the cut changed since
    for rnd in range(ROUNDS):
        sf = p.scenes()
        times = _frame_times(p.comp_dir / tag, sf)
        if not times:
            break
        files = snapshot(p.comp_dir / tag, p.dir / "snapshots" / "review", [t for _, t in times])
        if len(files) != len(times):
            raise RuntimeError(f"{len(files)} frames came back for {len(times)} scenes")
        try:
            facts = frame_facts(p.comp_dir / tag, [t for _, t in times])
        except Exception as e:                                                  # noqa: BLE001  the director still has its eyes
            facts, report["facts_error"] = {}, str(e)[:200]
        measured, stale = (times, facts), False
        round_changed, seen = 0, []
        scenes = {s.id: s for s in sf.scenes}
        for n, ((sid, at), frame) in enumerate(zip(times, files)):
            progress((rnd + n / len(times)) / ROUNDS, f"The director is looking at scene {n + 1} of {len(times)}")
            sc = scenes[sid]
            words = " ".join(by_beat.get(b, "") for b in sc.beats)
            try:
                answer = complete_json(_scene_prompt(sc, words, facts.get(at)), SCHEMA, [_png(frame)], system=SYSTEM, provider=provider, cache=False, retries=1, max_tokens=1500, timeout=240, temperature=0.2)
            except AIUnavailable as e:
                seen.append({"scene": sid, "error": str(e)[:200]})
                continue
            new, skipped = apply_changes(sc, [] if answer.get("looks_right") else answer.get("changes"))
            changed = new != sc
            if changed:
                scenes[sid] = new
                round_changed += 1
            seen.append({"scene": sid, "people": answer.get("people", []), "saw": answer.get("what_i_see", ""), "measured": facts.get(at, []), "changed": changed, "skipped": skipped})
        report["rounds"].append(seen)
        if not round_changed:
            break
        kept = sf                                                               # a change the plan refuses costs only its own scene
        round_changed = 0
        for row in seen:
            sid = row.get("scene")
            if not row.get("changed"):
                continue
            trial = kept.model_copy(update={"scenes": [scenes[s.id] if s.id == sid else s for s in kept.scenes]})
            errs = validate_scenes(trial, tr, beats)
            if errs:
                row["changed"], row["refused"] = False, "; ".join(errs[:3])
            else:
                kept, round_changed = trial, round_changed + 1
        if not round_changed:
            break
        try:                                                                    # a slide recording stays clean after the director's revision too
            from . import aroll as AR
            AR.keep_screen_clear(kept, p)
        except Exception as e:                                                  # noqa: BLE001 — the revision is valid without it
            import logging
            logging.getLogger(__name__).warning("keep_screen_clear after review: %s", e, exc_info=True)
        p.save_scenes(kept)
        report["changed"] += round_changed
        compose(p)
        stale = True
    if stale:                                                                   # the last round changed the cut: measure what it looks like now
        try:
            times = _frame_times(p.comp_dir / tag, p.scenes())
            measured = (times, frame_facts(p.comp_dir / tag, [t for _, t in times])) if times else None
        except Exception as e:                                                  # noqa: BLE001
            measured, report["facts_error"] = None, str(e)[:200]
    report["left"] = _left(measured)
    report["scenes_hash"] = file_hash(p.scenes_path)
    write_json(p.dir / REPORT, report)
    return report


LAYOUT_WORDS = (" covers ", " overlaps ", "outside the frame", "runs off the frame")


def layout_faults(p: Project) -> list[str]:
    """Parts that cover each other or leave the frame in the cut as it now stands, one line per fault ("scene s5: element 2 (keyword) covers 68%
    of element 1 (icon)."), measured on the real page. Used to see whether a revision broke the layout (W15.3 matrix, 2026-11-24: a viewer-test
    revision added keywords on top of other parts and was kept because fewer viewers would leave)."""
    from .render.hyperframes import frame_facts

    tag = FORMATS[p.meta().aspect]["tag"]
    times = _frame_times(p.comp_dir / tag, p.scenes())
    if not times:
        return []
    facts = frame_facts(p.comp_dir / tag, [t for _, t in times])
    return [f"scene {sid}: {f}" for sid, at in times for f in problems(facts.get(at)) if any(w in f for w in LAYOUT_WORDS)]


def remeasure(p: Project) -> None:
    """The cut was changed after the director looked (the viewer-test revision): measure the cut as it now stands, page facts only, so the Quality check lists what is
    really left for the person. Nobody is asked and nothing is changed; the director's own record of what it saw stays as it was."""
    from .render.hyperframes import frame_facts

    report = read_json(p.dir / REPORT, None)
    if not report or report.get("error"):
        return                                                                  # no look was made: there is nothing to bring up to date
    tag = FORMATS[p.meta().aspect]["tag"]
    times = _frame_times(p.comp_dir / tag, p.scenes())
    try:
        measured = (times, frame_facts(p.comp_dir / tag, [t for _, t in times])) if times else None
        report.pop("facts_error", None)
        report["left"] = _left(measured)
    except Exception as e:                                                      # noqa: BLE001
        report["facts_error"] = str(e)[:200]
    report["scenes_hash"] = file_hash(p.scenes_path)
    report["remeasured"] = now_iso()
    write_json(p.dir / REPORT, report)

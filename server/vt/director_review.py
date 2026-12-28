"""The director fixes its own cut (docs/plans/PLAN-SELF-FIX.MD): it looks at a frame of every scene, acts with its tools (vt/director_tools.py), sees
the new frame and what each action answered, and goes on until it says the scene is finished and the measurements agree, or its looks run out.

The same loop serves every director: Claude on this computer or the person's, Codex, the local AI. Each look is one JSON answer checked against
SCHEMA. Nothing here judges the frame; code only runs the actions the plan's schema accepts and says why it refused the others. What is still wrong
when the looks run out is listed in the Quality check for the person. Every prompt and answer is in Details, AI conversations (vt/ai/talk.py).
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Callable, Optional

from PIL import Image

from . import paths
from .compose import FORMATS
from .director_tools import GUIDE, TOOLS, Context, act
from .house_rules import prompt as notes
from .project import Project
from .schema import Scene, validate_scenes
from .util import file_hash, now_iso, read_json, write_json

REPORT = "director_review.json"
TURNS = 4                                    # looks per scene (setting director_turns): the director loops until finished, then the person has the last word
REDRAWS = 2                                  # new pictures per video (setting director_redraws): a minute each on the picture server
MAX_SCENES = 12
MAX_ACTIONS = 12                             # actions in one answer

SCHEMA = {
    "type": "object",
    "properties": {
        "people": {"type": "array", "items": {"type": "string"}},
        "what_i_see": {"type": "string"},
        "faults": {"type": "array", "items": {"type": "object", "properties": {
            "what": {"type": "string"},
            "element": {"type": "integer", "minimum": 0},
        }, "required": ["what"]}},
        "actions": {"type": "array", "items": {"type": "object", "properties": {
            "tool": {"type": "string", "enum": list(TOOLS)},
            "fixes": {"type": "integer", "minimum": 1},
            "element": {"type": "integer", "minimum": 0},
            "cell": {"type": "string"},
            "item": {"type": "integer", "minimum": 0},
            "fields": {"type": "object"},
            "x": {"type": "number"}, "y": {"type": "number"},
            "draw": {"type": "string"},
            "at": {"type": "number"},
            "fact": {"type": "string"}, "why": {"type": "string"},
        }, "required": ["tool", "fixes"]}},                                  # required, so a local model's constrained answer always names its fault (gemma4:e2b left it out)
    },
    "required": ["people", "what_i_see", "faults", "actions"],
}

SYSTEM = """You are the director of this video. You are checking your own cut scene by scene, exactly as the viewer will see it, and you fix what is \
wrong yourself with the tools below. Each look shows you the frame as it is now, exact measurements of it, and what your earlier actions did.

The goal for every scene: the frame is clear and shows what the narrator is saying; every word can be read; nothing covers a face; nothing runs off \
the frame; the picture shows the right thing; it is attractive enough to keep watching.

How to work:
1. Look. In `people`, write one line for each person or character: can you see their eyes, nose and mouth, or does something sit in front of \
them, and what? In `what_i_see`, say what sits on top of what, and what a viewer reads first.
2. Judge. In `faults`, list what is wrong in this frame, the worst first, each with the element it is about. Every measured problem is a fault \
unless you keep it with the reason. Something that is already right is not a fault. No faults means the scene is finished: then give no actions.
3. Fix. For each fault, one action that names it with "fixes" (fault 1 is the first in your list). Use the fewest actions; leave correct parts alone.
4. Read the answers to your earlier actions. "refused", "no change" and "repeat" mean that action did nothing: do something different.

""" + GUIDE + """

The captions sit near the bottom of the frame; move them with the caption tool. Return only the JSON.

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


def _parts(times: list[tuple[str, float]]) -> list[tuple[str, str, float]]:
    """(part, scene, moment) for every moment: the scene's id, or 's5#2' for the second part of a scene the cut shows in several parts."""
    seen: dict[str, int] = {}
    out = []
    for sid, at in times:
        seen[sid] = seen.get(sid, 0) + 1
        out.append((sid if seen[sid] == 1 else f"{sid}#{seen[sid]}", sid, at))
    return out


def _spans(comp_dir: Path) -> dict[str, tuple[float, float]]:
    """Each scene's start and end in the cut, for a look at another moment."""
    data = read_json(comp_dir / "data.json", {}) or {}
    out: dict[str, tuple[float, float]] = {}
    for s in data.get("scenes", []):                                           # a scene in several parts spans from its first start to its last end
        sid, start, end = s.get("src") or s.get("id"), float(s.get("start", 0)), float(s.get("end", 0))
        out[sid] = (min(start, out[sid][0]), max(end, out[sid][1])) if sid in out else (start, end)
    return out


def problems(facts: Optional[list[str]]) -> list[str]:
    """The measured facts that are about something wrong. 'Nothing covers any character' and 'Empty across the frame' are information for the director, not trouble."""
    return [f for f in facts or [] if f != "Nothing covers any character." and not f.startswith(("Empty across the frame", "Where things are"))]


def _same_fact(a: str, b: str) -> bool:
    """Whether a kept fact names this measured fact. A director quotes facts loosely ("element 1 (quote) text is…" for "element 1 (quote)'s text is…"),
    so punctuation and small wording differences do not count; a different element does."""
    import re

    def words(t: str) -> str:
        return " ".join(re.sub(r"[^a-z0-9]+", " ", t.lower().replace("'s ", " ").replace("’s ", " ")).split())
    a, b = words(a), words(b)
    if not a or not b:
        return False
    if a == b or a in b or b in a:
        return True
    el = re.compile(r"^element (\d+)")
    ea, eb = el.match(a), el.match(b)
    if ea is None or eb is None or ea.group(1) != eb.group(1):
        return False
    wa, wb = set(a.split()), set(b.split())
    return len(wa & wb) / min(len(wa), len(wb)) >= 0.8


def unkept(facts: Optional[list[str]], kept: list[dict]) -> list[str]:
    """The problems the director has not kept on purpose."""
    return [f for f in problems(facts) if not any(_same_fact(f, k.get("fact", "")) for k in kept)]


def _left(measured: Optional[tuple[list[tuple[str, float]], dict]], kept: Optional[dict[str, list[dict]]] = None) -> list[dict]:
    """What is still wrong in the cut as it now stands, scene by scene: the Quality check lists it for the person (code never fixes it behind the director's back).
    A fact the director kept on purpose is not listed: it is in the report's `kept`, with the reason."""
    times, facts = measured or ([], {})
    kept = kept or {}
    return [{"scene": sid, "at": at, "facts": bad} for sid, at in times if (bad := unkept(facts.get(at), kept.get(sid, [])))]


def drawn_faults(p: Project) -> dict[str, list[str]]:
    """What is measured wrong inside the scenes the director drew itself, by scene. The cut's own measurements see such a scene as one flat video: a film whose words lay
    over its laptop was told "No measured fault is left" (2026-12-28)."""
    from .craft import _drawn

    sf = p.scenes()
    if sf is None or not any(s.shot for s in sf.scenes):
        return {}
    out: dict[str, list[str]] = {}
    for f in _drawn(p, sf, p.transcript().by_id(), p.beats())[2]:
        out.setdefault(f["scene"], []).append(f"Drawn scene '{f['shot']}', {f['in']:.1f} s into it: {f['says']}")
    return out


def _marks(p: Project) -> dict[str, str]:
    from . import shots as SH

    ids = {s.shot for s in p.scenes().scenes if s.shot}
    return {i: SH.source_mark(SH.shot_dir(p, i)) for i in sorted(ids) if (SH.shot_dir(p, i) / "index.html").exists()}


def _start_memory(p: Project) -> None:
    """A fresh memory of repeats and a fresh redraw budget for this review, and how the drawn scenes were before it."""
    (p.dir / "director_tools.json").unlink(missing_ok=True)
    if marks := _marks(p):
        write_json(p.dir / "director_tools.json", {"shots": marks})


def _png(path: Path, side: int = 768) -> bytes:
    from .ai.vision import _png as png

    return png(Image.open(path), side)


def _history(turns: list[dict]) -> str:
    """What the director did on its earlier looks at this scene, and what each action answered."""
    lines = []
    for n, t in enumerate(turns, 1):
        lines.append(f"Look {n}: you saw: {t.get('saw', '')[:300]}" + (" You said it was finished." if t.get("finished") else ""))
        if t.get("faults"):
            lines.append("  faults: " + "; ".join(f"{k}. {x.get('what', '')}" for k, x in enumerate(t["faults"], 1))[:600])
        lines += [f"- {json.dumps(a['action'], ensure_ascii=False)} -> {a['answer']}" for a in t.get("actions", [])]
        if not t.get("actions"):
            lines.append("- (no actions)")
    return "\n".join(lines)


def _scene_prompt(sc: Scene, words: str, facts: Optional[list[str]] = None, *, history: Optional[list[dict]] = None, turn: int = 0, turns: int = TURNS,
                  kept: Optional[list[dict]] = None, told: Optional[list[str]] = None, moment: Optional[float] = None) -> str:
    from .visuals.choices import prompt as visual_choices

    els = [{"element": i, **e.model_dump(exclude_none=True, exclude_defaults=True, exclude={"edited", "id"})} for i, e in enumerate(sc.elements)]
    parts = []
    if told:
        parts.append("You said this scene was finished, but these measured problems are still there. Fix each one, or keep it with the reason:\n" + "\n".join("- " + f for f in told))
    if facts:
        parts.append("Measured on this exact frame (exact numbers; your eyes can miss these):\n" + "\n".join("- " + f for f in facts) +
                     "\nFor each problem fact, give one action on the element it names, or keep it with the reason. Change only what those facts name; leave correct parts alone.")
    if kept:
        parts.append("You kept on purpose: " + "; ".join(f"{k['fact']} ({k['why']})" for k in kept))
    if history:
        parts.append("Your earlier looks at this scene:\n" + _history(history))
    left = turns - turn
    parts.append(f"This is look {turn + 1} of {turns} at this scene" + (" (the last one: what is still wrong after it goes to the person)." if left == 1 else ".") +
                 (f" The frame is {moment:.1f} s into the scene." if moment is not None else ""))
    if sc.backdrop is not None:
        parts.append(f"The scene's background picture: {sc.backdrop.media}" + (f", framed on ({sc.backdrop.fx:.2f}, {sc.backdrop.fy:.2f})." if sc.backdrop.fx is not None and sc.backdrop.fy is not None else "."))
    choices = visual_choices([(sc.id, words)])
    return "\n\n".join(parts) + f'\n\nThe narrator is saying: "{words}"\n\nWhat is on screen in this frame, by number:\n{json.dumps(els, ensure_ascii=False, indent=1)}' + ("\n\n" + choices if choices else "")


def _setting(key: str, default: int) -> int:
    try:
        return max(1, int((read_json(paths.SETTINGS, {}) or {}).get(key) or default))
    except (TypeError, ValueError):
        return default


TRACE = "director_trace.jsonl"           # every look as one record (docs/plans/PLAN-AGENTIC.MD phase H): data a local director could learn from later


def tracing() -> bool:
    """Trajectories are kept only when asked for (the setting "director_trace" or VT_DIRECTOR_TRACE=1), so a person's projects stay small."""
    import os
    if os.environ.get("VT_DIRECTOR_TRACE", "").strip() in ("1", "true", "yes"):
        return True
    return bool((read_json(paths.SETTINGS, {}) or {}).get("director_trace"))


def trace(p: Project, record: dict, frame: Optional[Path] = None) -> None:
    """Append one look or one tool call to the project's trajectory; the frame is copied beside it, since review snapshots are overwritten."""
    if not tracing():
        return
    import shutil
    path = p.dir / TRACE
    n = sum(1 for _ in path.open(encoding="utf-8")) if path.exists() else 0
    rec = {**record, "at": now_iso(), "project": p.id}                         # the time of the record; a look's moment in the video is "moment"
    if frame is not None and Path(frame).exists():
        keep = p.dir / "trace" / f"{n:04d}.png"
        keep.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(frame, keep)
        rec["frame"] = str(keep.relative_to(p.dir)).replace("\\", "/")
    with path.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(rec, ensure_ascii=False) + "\n")


def _actions(answer: dict) -> list[dict]:
    """The answer's actions; an answer in the older form ("changes": [{"element", "set"} or {"element", "remove"}]) is read the same way."""
    if isinstance(answer.get("actions"), list):
        return [a for a in answer["actions"] if isinstance(a, dict)][:MAX_ACTIONS]
    out = []
    for ch in answer.get("changes") or []:
        if not isinstance(ch, dict):
            continue
        a = {"tool": "remove" if ch.get("remove") else "set", **{k: v for k, v in ch.items() if k != "remove"}}
        if "set" in a:
            a["fields"] = a.pop("set")
        out.append(a)
    return out[:MAX_ACTIONS]


def _faults(answer: dict) -> list[dict]:
    return [x for x in answer.get("faults") or [] if isinstance(x, dict) and str(x.get("what") or "").strip()]


def log_actions(p: Project, row: dict, who: str) -> None:
    """Every action of one look in the video's call log (Details), as agent mode's `scene.act` calls are: what, for which fault, and the answer."""
    from .modules.calls import append_call

    faults = row.get("faults") or []
    for n, x in enumerate(row.get("actions") or []):
        action, answer = x["action"], x["answer"]
        fixes = action.get("fixes")
        why = str(faults[fixes - 1].get("what")) if isinstance(fixes, int) and 1 <= fixes <= len(faults) else str(action.get("why") or "")
        done = answer.startswith(("done", "partly")) and not (row.get("refused") and action.get("tool") not in ("look", "keep"))
        append_call(p.dir, {"id": f"look{row['turn']}-{row['part']}-{n + 1}", "module": "scene.act", "module_version": 1, "caller": {"kind": "director", "who": who},
                            "why": why[:300], "inputs": {"scene": row["scene"], "action": action}, "status": "ok" if done else "refused", "cached": False,
                            "cost": {}, "wrote": ["scenes"] if done and row.get("changed") else [], "summary": answer[:300],
                            "fix": str(row.get("refused") or "")[:300], "level": "ok" if done else "warn", "plain": f"Scene {row['scene']}: {answer[:200]}"})


def _finished(answer: dict) -> bool:
    """No faults is finished (a small model forgot a separate flag: gemma4:e2b never said finished in 48 looks, 2026-12-06); an older answer says it itself."""
    if "faults" in answer:
        return not _faults(answer)
    return bool(answer.get("finished", answer.get("looks_right")))


STALL = 2                                    # looks in a row in which nothing changed and nothing was kept: the scene goes to the person


def _is_limit(e: Exception) -> bool:
    return "limit" in str(e).lower() and ("usage" in str(e).lower() or "daily" in str(e).lower())


def _drawer(p: Project) -> Callable[[str, str, Optional[int]], str]:
    """Draw a new picture for a scene on the picture server; the description is kept, so the person's own redraw starts from it."""
    def draw(sid: str, text: str, element: Optional[int]) -> str:
        from .modules.executor import Executor

        r = Executor(p.dir).call("fill.generated_still", {"draw": text, "scene": sid}, caller="director", why="The director redraws a picture it judged wrong.",
                                 force=True, skip_prerequisites=True)
        if not r.ok:
            raise RuntimeError(r.fix or r.summary)
        if element is None:
            saved = read_json(p.dir / "scene_direction.json", {}) or {}
            saved.setdefault(sid, {})["picture_prompt"] = text
            write_json(p.dir / "scene_direction.json", saved)
        return r.output["media"]["id"]
    return draw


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


def review(p: Project, progress: Callable[[float, str], None] = lambda f, m: None, compose: Optional[Callable[[Project], Any]] = None, provider=None,
           draw: Optional[Callable[[str, str, Optional[int]], str]] = None, only: Optional[set[str]] = None) -> dict:
    """The director's loop over the whole cut (`only`: just these scenes). Every turn renders the scenes still open, asks about each, runs its actions, keeps what the plan accepts
    and composes the cut again. Returns the report it also writes to director_review.json: every look (`rounds`), what was kept on purpose, what is left."""
    from .ai.providers import AIUnavailable, complete_json
    from .pipeline import compose_all
    from .render.hyperframes import frame_facts, snapshot

    compose = compose or compose_all
    report = read_json(p.dir / REPORT, None)
    if report and report.get("scenes_hash") == file_hash(p.scenes_path):       # this exact plan was already looked at
        return report
    tag = FORMATS[p.meta().aspect]["tag"]
    comp = p.comp_dir / tag
    tr, beats = p.transcript(), p.beats()
    by_beat = {b.id: b.text for b in beats.beats}
    turns = _setting("director_turns", TURNS)
    ctx = Context(draw=draw if draw is not None else _drawer(p), redraws_left=_setting("director_redraws", REDRAWS), portrait=p.meta().aspect == "9:16")
    report: dict[str, Any] = {"at": now_iso(), "rounds": [], "changed": 0, "turns": turns}
    base = _parts(_frame_times(comp, p.scenes()))                              # (part, scene, moment): a scene the cut shows in several parts is looked at part by part
    if only is not None:                                                        # the scenes an agent-mode review did not reach before its time ran out
        base = [b for b in base if b[1] in only]
    state = {part: {"sid": sid, "at": at, "turns": [], "done": False, "kept": [], "told": None, "claimed": False, "look": None, "stalls": 0, "before": set(),
                    "undo": None, "bad": None}
             for part, sid, at in base}
    measured, stale, calls = None, False, 0
    for turn in range(turns):
        open_ = [part for part, _, _ in base if not state[part]["done"]]
        if not open_ or report.get("paused"):
            break
        sf = p.scenes()
        scenes = {s.id: s for s in sf.scenes}
        spans = _spans(comp)
        moments = []
        for part in open_:
            st, span = state[part], spans.get(state[part]["sid"])
            at = st["at"]
            if st["look"] is not None and span:                                 # the director asked to see another moment
                at = round(min(span[1] - 0.05, span[0] + st["look"]), 3)
            moments.append((part, at))
        files = snapshot(comp, p.dir / "snapshots" / "review", [t for _, t in moments])
        if len(files) != len(moments):
            raise RuntimeError(f"{len(files)} frames came back for {len(moments)} scenes")
        try:
            facts = frame_facts(comp, [t for _, t in moments])
        except Exception as e:                                                  # noqa: BLE001  the director still has its eyes
            facts, report["facts_error"] = {}, str(e)[:200]
        if turn == 0:
            measured, stale = (moments, facts), False
        rows: list[dict] = []
        for n, ((part, at), frame) in enumerate(zip(moments, files)):
            st = state[part]
            sid = st["sid"]
            sc = scenes[sid]
            st["look"] = None
            bad = unkept(facts.get(at), st["kept"])
            if st["claimed"] and not bad and at == st["at"]:                     # it said finished with its last changes, and the new frame measures clean
                st["done"] = True
                rows.append({"scene": sid, "part": part, "turn": turn + 1, "closed": "finished; the new frame measures clean"})
                continue
            progress((turn + n / len(moments)) / turns, f"The director is looking at scene {list(state).index(part) + 1} of {len(state)}" + (f" (look {turn + 1})" if turn else ""))
            words = " ".join(by_beat.get(b, "") for b in sc.beats)
            span = spans.get(sid)
            prompt = _scene_prompt(sc, words, facts.get(at), history=st["turns"], turn=turn, turns=turns, kept=st["kept"], told=st["told"],
                                   moment=(at - span[0]) if span else None)
            worse = [f for f in bad if st.get("changed_last") and st["bad"] is not None and f not in st["bad"]]   # new problems since its last change
            if worse:
                prompt = ("Your last look's changes made new problems in this frame:\n" + "\n".join("- " + f for f in worse) +
                          '\nFix them, or put the scene back with {"tool": "undo"}.\n\n') + prompt
            st["told"] = None
            try:
                calls += 1
                answer = complete_json(prompt, SCHEMA, [_png(frame)], system=SYSTEM, provider=provider, cache=False, retries=1, max_tokens=2000, timeout=240, temperature=0.2)
            except AIUnavailable as e:
                if _is_limit(e):                                                # one director per video: a limit pauses the loop, no other AI finishes it
                    report["paused"] = str(e)[:240]
                    break
                rows.append({"scene": sid, "part": part, "turn": turn + 1, "error": str(e)[:200]})
                st["done"] = True
                continue
            ctx.look_at, ctx.kept, ctx.before, ctx.undo = None, st["kept"], st["before"], st["undo"]
            ctx.faults = _faults(answer) if "faults" in answer else None
            ctx.seen = str(answer.get("what_i_see") or "")
            new, done_actions = sc, []
            ctx.touched = set()
            acts = _actions(answer)                                             # removals last, so the numbers in the other actions still match
            for a in [x for x in acts if x.get("tool") != "remove"] + [x for x in acts if x.get("tool") == "remove"]:
                new, said = act(new, a, ctx)
                done_actions.append({"action": a, "answer": said})
            st["look"] = ctx.look_at
            changed = new != sc
            finished = _finished(answer)
            st["turns"].append({"saw": answer.get("what_i_see", ""), "faults": _faults(answer), "actions": done_actions, "finished": finished})
            moved = changed or any(x["answer"].startswith("done") and x["action"].get("tool") in ("keep", "look") for x in done_actions)
            st["stalls"] = 0 if moved or finished else st["stalls"] + 1
            st["bad"], st["changed_last"] = bad, changed
            if changed:
                st["undo"] = sc                                                 # what undo puts back on the next look
                scenes[sid] = new
            if finished and not changed:
                still = unkept(facts.get(at), st["kept"])
                if still and not any(t.get("told") for t in st["turns"][:-1]):  # told once which measured problems are still there
                    st["told"], st["turns"][-1]["told"] = still, True
                else:
                    st["done"] = True
            st["claimed"] = finished and changed
            if not st["done"] and st["stalls"] >= STALL:                        # two looks that did nothing: more looks will not either
                st["done"], st["stalled"] = True, True
            trace(p, {"mode": "guided", "director": getattr(provider, "name", None) or str(provider or ""), "scene": sid, "part": part, "turn": turn + 1,
                      "system": SYSTEM, "prompt": prompt, "answer": answer, "results": done_actions, "measured": facts.get(at, []), "changed": changed}, frame)
            rows.append({"scene": sid, "part": part, "turn": turn + 1, "faults": _faults(answer), "people": answer.get("people", []), "saw": answer.get("what_i_see", ""), "measured": facts.get(at, []),
                         "changed": changed, "finished": finished, "actions": done_actions,
                         "skipped": [x["answer"] for x in done_actions if x["answer"].startswith(("refused", "partly"))]})
        report["rounds"].append(rows)
        kept_plan, round_changed = sf, 0                                       # a change the plan refuses costs only its own scene
        for row in rows:
            sid = row.get("scene")
            if not row.get("changed"):
                continue
            trial = kept_plan.model_copy(update={"scenes": [scenes[s.id] if s.id == sid else s for s in kept_plan.scenes]})
            errs = validate_scenes(trial, tr, beats)
            if errs:
                row["changed"], row["refused"] = False, "; ".join(errs[:3])
                st = state[row["part"]]
                st["claimed"] = False
                if st["turns"]:                                                 # the director hears it on its next look
                    st["turns"][-1]["actions"].append({"action": {"tool": "(the whole scene)"}, "answer": f"refused: the plan check undid this look's changes: {row['refused'][:300]}"})
            else:
                kept_plan, round_changed = trial, round_changed + 1
        for row in rows:
            if row.get("actions"):
                log_actions(p, row, getattr(provider, "name", None) or str(provider or "director"))
        if round_changed:
            try:                                                                # a slide recording stays clean after the director's changes too
                from . import aroll as AR
                AR.keep_screen_clear(kept_plan, p)
            except Exception as e:                                              # noqa: BLE001 — the change is valid without it
                import logging
                logging.getLogger(__name__).warning("keep_screen_clear after review: %s", e, exc_info=True)
            p.save_scenes(kept_plan)
            report["changed"] += round_changed
            compose(p)
            stale = True
    report["calls"] = calls
    report["kept"] = {}
    for st in state.values():
        report["kept"].setdefault(st["sid"], []).extend(st["kept"])
    report["kept"] = {k: v for k, v in report["kept"].items() if v}
    report["open"] = list(dict.fromkeys(state[part]["sid"] for part, _, _ in base if not state[part]["done"]))
    report["stalled"] = list(dict.fromkeys(st["sid"] for st in state.values() if st.get("stalled")))
    if stale:                                                                   # the cut changed since it was measured: measure what it looks like now
        try:
            times = _frame_times(comp, p.scenes())
            measured = (times, frame_facts(comp, [t for _, t in times])) if times else None
        except Exception as e:                                                  # noqa: BLE001
            measured, report["facts_error"] = None, str(e)[:200]
    report["left"] = _left(measured, report["kept"])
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
        report["left"] = _left(measured, report.get("kept"))
    except Exception as e:                                                      # noqa: BLE001
        report["facts_error"] = str(e)[:200]
    report["scenes_hash"] = file_hash(p.scenes_path)
    report["remeasured"] = now_iso()
    write_json(p.dir / REPORT, report)


AGENT_ACTIONS = 60                           # actions a director on the person's computer may take over the whole cut in agent mode


def client_review_prompt(project_id: str, scenes: list[str], drawn: Optional[dict[str, str]] = None) -> str:
    """The review task for Claude Code or Codex on the person's computer (PLAN-AGENTIC phase D): it runs its own loop over our tools, the
    way VIVID's coding agents did (Claude Code 32.4 -> 55.1 with inspection, review and memory tools)."""
    from .director_tools import GUIDE

    return (
        f"Review and fix your own cut of Video Tool project {project_id}, scene by scene, exactly as the viewer will see it. Use only the Video Tool MCP tools.\n"
        f"The scenes: {', '.join(scenes)}.\n"
        "For each scene:\n"
        '1. Look: call module_call with module_id "scene.look" and inputs {"scene": "<id>"}. It gives the moment (`at`), exact measurements of '
        "the frame (what covers what, what runs off, letters too small, where everything is on a 3 by 3 grid and which cells are free) and the "
        "scene's numbered elements. To see the frame itself, call preview_frames with that moment.\n"
        '2. Fix: call module_call with module_id "scene.act" and inputs {"scene": "<id>", "action": {...}}, one action per call. Each answers '
        '"done", "refused" (why, and what to do instead), "no change" or "repeat". Read the answer; never repeat a refused action.\n'
        "3. Look again to see what your change did. Go on until the scene is right.\n"
        + ("Scenes you drew yourself are fixed in their own page, not with scene.act: " + ", ".join(f"{s} is shot {d}" for s, d in drawn.items()) + ". What is measured wrong inside one "
           "starts with \"Drawn scene\". get_shot gives its HTML; write_shot puts the whole corrected page back under the same id and answers with what is still wrong in it (to_fix); "
           "get_shot_frame shows a moment of it; look_at_media shows a recording or picture itself with a ruler, to read off where the part to lift or tap is. Change what is wrong and keep the rest, its data-duration and its timing on the words. Go on until to_fix is empty.\n" if drawn else "") +
        "The goal for every scene: the frame is clear and shows what the narrator is saying; every word can be read; nothing covers a face; "
        "nothing runs off the frame; the picture shows the right thing; it is attractive enough to keep watching. A measured problem you judge "
        'right as it is: the keep action with the fact and why. Leave correct parts alone.\n\n'
        + GUIDE.replace('names the fault it fixes with "fixes": the number of the fault in `faults`, counting from 1 (look and keep: the fault they are about).',
                        'is the "action" of one scene.act call; "fixes" is not needed here.')
        + f"\n\nUse at most {AGENT_ACTIONS} actions in all. When you think the cut is finished, call module_call with module_id \"video.verify\": "
        "it checks the cut's length, every scene and the measured faults left; fix what it names, or keep it with the reason. Do not render or publish."
    )


def client_review(p: Project, who: str, progress: Callable[[float, str], None] = lambda f, m: None) -> dict:
    """Agent mode: the director on the person's computer reviews the cut with its own loop over scene.look and scene.act (MCP). What it kept and
    what is still measured wrong afterwards go in the same report as the guided loop's. A usage limit pauses; nobody else finishes the review."""
    from . import directors

    report = read_json(p.dir / REPORT, None)
    if report and report.get("scenes_hash") == file_hash(p.scenes_path):
        return report
    assistant, _, device = who.partition("@")
    _start_memory(p)
    sf = p.scenes()
    progress(0.05, f"{'Codex' if assistant == 'codex' else 'Claude'} is checking the cut")
    result = directors.broker.request(device, p.id, client_review_prompt(p.id, [s.id for s in sf.scenes], {s.id: s.shot for s in sf.scenes if s.shot}), directors.direct_timeout(), assistant=assistant)
    return _agent_report(p, who, result)


def _agent_report(p: Project, who: str, result: dict) -> dict:
    """The report of a review an agent ran with its own loop: what it did (its tool memory), what it kept, what is still measured wrong."""
    from .render.hyperframes import frame_facts

    report = {"at": now_iso(), "mode": "agent", "director": who, "ok": bool(result.get("ok")), "rounds": [], "changed": 0}
    if not result.get("ok"):
        reason = str(result.get("reason") or result.get("error") or "the review did not finish")[:240]
        if result.get("error_kind") == "limit" or "limit" in reason.lower():
            report["paused"] = reason
        else:
            report["error"] = reason
    memory = read_json(p.dir / "director_tools.json", {}) or {}
    report["looked"] = memory.get("looked", [])
    if report["ok"] and not report["looked"]:                                   # it answered without looking: that is not a review (round 6: the tools were not allowed)
        report["ok"], report["error"] = False, "The director never looked at the cut: " + str(result.get("reason") or "")[:200]
    report["kept"] = memory.get("kept", {})
    report["done"] = memory.get("done", [])
    was, drawn_by = memory.get("shots") or {}, {s.shot: s.id for s in p.scenes().scenes if s.shot}
    report["done"] += [{"scene": drawn_by[i], "answer": "done: drew the scene again"} for i, mark in _marks(p).items() if i in was and was[i] != mark]
    report["actions"] = sum(len(v) for v in (memory.get("before") or {}).values())
    tag = FORMATS[p.meta().aspect]["tag"]
    try:
        times = _frame_times(p.comp_dir / tag, p.scenes())
        report["left"] = _left((times, frame_facts(p.comp_dir / tag, [t for _, t in times])) if times else None, report["kept"])
    except Exception as e:                                                      # noqa: BLE001
        report["left"], report["facts_error"] = [], str(e)[:200]
    report["scenes_hash"] = file_hash(p.scenes_path)
    write_json(p.dir / REPORT, report)
    return report


SERVER_TOOLS = ("module_call", "preview_frames", "frame_facts")      # what Claude Code on the server may call in a review, all limited to its project
DRAWN_TOOLS = ("get_shot", "write_shot", "get_shot_frame", "look_at_media")             # and in a film with scenes it drew itself


def server_review(p: Project, progress: Callable[[float, str], None] = lambda f, m: None, *, timeout: Optional[float] = None, run=None) -> dict:
    """Agent mode for Claude Code on the server's own computer (PLAN-AGENTIC phase E): the same review task as on the person's computer, its
    own loop over the same tools. The server starts it with one MCP connection, a stdio Video Tool limited to this project; no other tool,
    no files. A usage limit pauses; nobody else finishes the review."""
    from .direction.server_agent import run_claude

    report = read_json(p.dir / REPORT, None)
    if report and report.get("scenes_hash") == file_hash(p.scenes_path):
        return report
    _start_memory(p)
    sf = p.scenes()
    progress(0.05, "Claude is checking the cut")
    if timeout is None:                                                         # about a minute a scene in the first real run (44 scenes): two, with room to look again
        timeout = max(1800.0, 120.0 * len(sf.scenes))
    result = run_claude(p, client_review_prompt(p.id, [s.id for s in sf.scenes], {s.id: s.shot for s in sf.scenes if s.shot}),
                        SERVER_TOOLS + (DRAWN_TOOLS if any(s.shot for s in sf.scenes) else ()), timeout, run=run, doing="the review")
    return _agent_report(p, "claude-server", result)


def contact_sheet(p: Project, out: Optional[Path] = None, width: int = 1600) -> Path:
    """One picture of the whole cut: a frame of every scene part, in order, each labelled with its scene and moment (VIVID and WeVisCut give their agents
    the same, to judge pacing and whether the scenes look like one video)."""
    from PIL import ImageDraw

    from .render.hyperframes import snapshot

    tag = FORMATS[p.meta().aspect]["tag"]
    parts = _parts(_frame_times(p.comp_dir / tag, p.scenes()))
    if not parts:
        raise ValueError("the cut has no scenes to show; compose the video first")
    files = snapshot(p.comp_dir / tag, p.dir / "snapshots" / "sheet", [at for _, _, at in parts])
    frames = [Image.open(f).convert("RGB") for f in files]
    cols = 6 if frames[0].height > frames[0].width else 4
    w = width // cols
    h = round(w * frames[0].height / frames[0].width)
    rows = -(-len(frames) // cols)
    sheet = Image.new("RGB", (cols * w, rows * (h + 26)), "white")
    draw = ImageDraw.Draw(sheet)
    for n, ((part, _, at), im) in enumerate(zip(parts, frames)):
        x, y = (n % cols) * w, (n // cols) * (h + 26)
        sheet.paste(im.resize((w - 4, h)), (x + 2, y + 24))
        draw.text((x + 6, y + 5), f"{part}  {at:.1f} s", fill="black")
    out = out or p.dir / "snapshots" / "contact_sheet.png"
    out.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out)
    return out


def fixed(report: dict) -> list[dict]:
    """What the director changed, one line each, for the Quality check: the fault it named (guided mode) or what the tool answered (agent mode)."""
    out = []
    for rnd in report.get("rounds") or []:
        for row in rnd:
            if not row.get("changed"):
                continue
            faults = row.get("faults") or []
            for a in row.get("actions") or []:
                if not str(a.get("answer", "")).startswith(("done", "partly")) or a.get("action", {}).get("tool") in ("look", "keep"):
                    continue
                n = a.get("action", {}).get("fixes")
                what = faults[n - 1].get("what") if isinstance(n, int) and 0 < n <= len(faults) else a["answer"].split(":", 1)[-1].strip()
                out.append({"scene": row.get("scene"), "what": str(what)[:200]})
    for row in report.get("done") or []:
        out.append({"scene": row.get("scene"), "what": str(row.get("answer", "")).split(":", 1)[-1].strip()[:200]})
    return out


def verify(p: Project) -> dict:
    """The delivery gate (PLAN-AGENTIC decision 6): is the cut whole, as long as the narration, every scene in it, and no measured fault left
    that the director did not keep on purpose? Each check says what is wrong in plain words. Nothing is changed."""
    from .render.hyperframes import frame_facts

    checks = []
    tag = FORMATS[p.meta().aspect]["tag"]
    data = read_json(p.comp_dir / tag / "data.json", None)
    if not data:
        return {"passed": False, "checks": [{"name": "composed", "ok": False, "says": "The cut is not composed yet."}]}
    words = p.transcript().words
    said = max((w.end for w in words), default=0.0)
    length = float(data.get("duration") or 0)
    checks.append({"name": "length", "ok": length >= said - 0.05, "says": f"The cut lasts {length:.1f} s and the narration {said:.1f} s." +
                   ("" if length >= said - 0.05 else " The end of the narration is cut off.")})
    sf = p.scenes()
    shown = {s.get("src") or s.get("id") for s in data.get("scenes", []) if s.get("end", 0) > s.get("start", 0)}
    missing = [s.id for s in sf.scenes if s.id not in shown]
    checks.append({"name": "scenes", "ok": not missing, "says": "Every scene is in the cut." if not missing else f"Scenes not in the cut: {', '.join(missing)}."})
    kept: dict[str, list] = {}                                                   # while a director is still at work, what it kept is only in its tool memory
    for file in (REPORT, "director_tools.json"):
        for sid, rows in ((read_json(p.dir / file, {}) or {}).get("kept") or {}).items():
            kept.setdefault(sid, []).extend(rows)
    times = _frame_times(p.comp_dir / tag, sf)
    try:
        left = _left((times, frame_facts(p.comp_dir / tag, [t for _, t in times])) if times else None, kept)
        left += [{"scene": sid, "at": None, "facts": bad} for sid, faults in drawn_faults(p).items() if (bad := unkept(faults, kept.get(sid, [])))]
        n = sum(len(r["facts"]) for r in left)
        checks.append({"name": "faults", "ok": not left, "says": "No measured fault is left." if not left else
                       f"{n} measured fault(s) left in scene(s) {', '.join(dict.fromkeys(r['scene'] for r in left))}.", "left": left})
    except Exception as e:                                                      # noqa: BLE001 — an unmeasured cut is not called clean
        checks.append({"name": "faults", "ok": False, "says": f"The frames could not be measured ({str(e)[:120]})."})
    return {"passed": all(c["ok"] for c in checks), "checks": checks}

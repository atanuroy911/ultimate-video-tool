"""The director's scene tools as modules (docs/plans/PLAN-AGENTIC.MD phase C): Claude Code or Codex on the person's computer reach them over MCP
(`module_call`), with the same answers the guided loop gives the local AI: done, refused (why, and what to do instead), no change, repeat."""
from __future__ import annotations

from typing import Any, Optional

from pydantic import BaseModel, Field

from ..registry import Cost, Example, module
from ..workspace import Workspace

MEMORY = "director_tools.json"          # what the director already did per scene (a repeat is answered as one) and the video's redraws left


class EmptyIn(BaseModel):
    pass


class ActIn(BaseModel):
    scene: str = Field(min_length=1, max_length=40, description="The scene id, for example s3.")
    action: dict[str, Any] = Field(description='One action: {"tool": "set"|"add"|"remove"|"focus"|"redraw"|"look"|"keep", ...}, as in the director\'s tool guide '
                                               '(for example {"tool": "set", "element": 0, "cell": "B1"} or {"tool": "redraw", "draw": "a phone on a hot dashboard, close-up"}).')


class ActOut(BaseModel):
    answer: str = Field(description='What happened: starts with "done", "refused", "no change", "partly done" or "repeat".')
    changed: bool = Field(description="Whether the scene changed (it is saved and the cut composed again).")


@module(
    id="scene.act", version=1, summary="Fix one thing in a scene: move, resize, retime, add, remove, refocus or redraw its picture; answers done or why not.",
    when_to_use="You looked at a frame of the cut (preview_frames, frame_facts) and something in it is wrong.",
    when_not_to_use="To plan a whole video or to write new scenes: use the planning tools.",
    inputs=ActIn, outputs=ActOut, requires=("scenes", "transcript", "beats"), produces=("scenes",),
    cost=Cost("fast", ("cpu",), 1.5), effects="writes_timeline", determinism="pure", grounding=(),
    fallback=None, fallback_reason="Each change is checked against the plan's rules; a refusal says what to do instead.",
    examples=(Example(inputs={"scene": "s1", "action": {"tool": "set", "element": 0, "cell": "B1"}}, outputs={"answer": "done: element 0 now has x=0.5, y=0.167.", "changed": True}),),
    toolboxes=("autonomous", "studio", "full"), plain_name="Fixing a scene", native_outputs=True,
    log_line=lambda i, o: o.answer[:160],
)
def act(ws: Workspace, inputs: ActIn) -> ActOut:
    from ...director_review import REDRAWS, _drawer, _setting, trace
    from ...director_tools import CHANGES, Context, key
    from ...director_tools import act as run
    from ...pipeline import compose_all
    from ...project import Project
    from ...schema import validate_scenes
    from ...util import read_json, write_json

    project = Project(ws.root.name, ws.root.parent)
    sf = project.scenes()
    scenes = {s.id: s for s in sf.scenes}
    if inputs.scene not in scenes:
        return ActOut(answer=f"refused: there is no scene {inputs.scene!r}; the scenes are {', '.join(scenes)}.", changed=False)
    memory = read_json(project.dir / MEMORY, {}) or {}
    ctx = Context(draw=_drawer(project), redraws_left=int(memory.get("redraws_left", _setting("director_redraws", REDRAWS))),
                  before=set(memory.get("before", {}).get(inputs.scene, [])), portrait=project.meta().aspect == "9:16")
    new, answer = run(scenes[inputs.scene], inputs.action, ctx)
    if str(inputs.action.get("tool")) in CHANGES:
        memory.setdefault("before", {})[inputs.scene] = sorted(ctx.before | {key(inputs.action)})
    memory["redraws_left"] = ctx.redraws_left
    if ctx.kept:
        memory.setdefault("kept", {}).setdefault(inputs.scene, []).extend(ctx.kept)
    write_json(project.dir / MEMORY, memory)
    if new == scenes[inputs.scene]:
        trace(project, {"mode": "agent", "tool": "scene.act", "scene": inputs.scene, "action": inputs.action, "answer": answer, "changed": False})
        return ActOut(answer=answer, changed=False)
    trial = sf.model_copy(update={"scenes": [new if s.id == inputs.scene else s for s in sf.scenes]})
    errs = validate_scenes(trial, project.transcript(), project.beats())
    if errs:
        answer = "refused: the plan check undid it: " + "; ".join(errs[:3])[:400]
        trace(project, {"mode": "agent", "tool": "scene.act", "scene": inputs.scene, "action": inputs.action, "answer": answer, "changed": False})
        return ActOut(answer=answer, changed=False)
    project.save_scenes(trial)
    memory.setdefault("done", []).append({"scene": inputs.scene, "answer": answer})     # for the Quality check's "what the director fixed"
    write_json(project.dir / MEMORY, memory)
    compose_all(project)
    trace(project, {"mode": "agent", "tool": "scene.act", "scene": inputs.scene, "action": inputs.action, "answer": answer, "changed": True})
    return ActOut(answer=answer, changed=True)


class LookIn(BaseModel):
    scene: str = Field(min_length=1, max_length=40, description="The scene id, for example s3.")
    at: Optional[float] = Field(default=None, ge=0, description="Seconds from the scene's start; empty: once what it shows has arrived.")


class LookOut(BaseModel):
    frame: str = Field(description="The frame as a PNG file in the project folder (open it to see it).")
    at: float = Field(description="The moment in the video, in seconds.")
    facts: list[str] = Field(description="Exact measurements of this frame: what covers what, what runs off, the grid of where things are and the free cells.")
    elements: list[dict[str, Any]] = Field(description="The scene's elements, by number, with their fields.")


@module(
    id="scene.look", version=1, summary="See one scene of the cut: a frame, its exact measurements and its numbered elements.",
    when_to_use="Before and after fixing a scene, to see what the viewer sees and what is measured wrong.",
    when_not_to_use="To see the whole video at once: preview_frames takes several moments.",
    inputs=LookIn, outputs=LookOut, requires=("scenes",), produces=(),
    cost=Cost("fast", ("cpu",), 10.0), effects="none", determinism="pure", grounding=(),
    fallback=None, fallback_reason="It only renders and measures.",
    examples=(Example(inputs={"scene": "s1"}, outputs={"frame": "snapshots/look/frame.png", "at": 1.2, "facts": [], "elements": []}),),
    toolboxes=("autonomous", "studio", "full"), plain_name="Looking at a scene", native_outputs=True,
    log_line=lambda i, o: f"Looked at scene {i.scene} at {o.at:.1f} s: {len(o.facts)} measurement(s).",
)
def look(ws: Workspace, inputs: LookIn) -> LookOut:
    from ...compose import FORMATS
    from ...director_review import _frame_times, _spans, drawn_faults, trace
    from ...project import Project
    from ...render.hyperframes import frame_facts, snapshot

    project = Project(ws.root.name, ws.root.parent)
    comp = project.comp_dir / FORMATS[project.meta().aspect]["tag"]
    sf = project.scenes()
    sc = next((s for s in sf.scenes if s.id == inputs.scene), None)
    if sc is None:
        raise ValueError(f"there is no scene {inputs.scene!r}; the scenes are {', '.join(s.id for s in sf.scenes)}")
    span = _spans(comp).get(inputs.scene)
    if span is None:
        raise ValueError(f"scene {inputs.scene} is not in the composed cut; compose the video first")
    default = dict(_frame_times(comp, sf)).get(inputs.scene, (span[0] + span[1]) / 2)
    at = round(min(span[1] - 0.05, span[0] + inputs.at), 3) if inputs.at is not None else default
    frame = snapshot(comp, project.dir / "snapshots" / "look", [at])[0]
    facts = frame_facts(comp, [at]).get(at, []) + drawn_faults(project).get(inputs.scene, [])
    els = [{"element": i, **e.model_dump(exclude_none=True, exclude_defaults=True, exclude={"edited", "id"})} for i, e in enumerate(sc.elements)]
    trace(project, {"mode": "agent", "tool": "scene.look", "scene": inputs.scene, "moment": at, "measured": facts, "elements": els}, frame)
    from ...util import read_json, write_json
    memory = read_json(project.dir / MEMORY, {}) or {}
    memory["looked"] = sorted(set(memory.get("looked", [])) | {inputs.scene})       # the review counts only if the director looked
    write_json(project.dir / MEMORY, memory)
    return LookOut(frame=str(frame.relative_to(project.dir)).replace("\\", "/"), at=at, facts=facts, elements=els)


class SheetOut(BaseModel):
    sheet: str = Field(description="One PNG in the project folder with a frame of every scene, in order, labelled with scene and moment.")
    scenes: int = Field(description="How many frames it shows.")


@module(
    id="video.contact_sheet", version=1, summary="See the whole cut at once: one frame of every scene, in order, on one sheet.",
    when_to_use="To judge pacing, variety and whether the scenes look like one video, before and after fixing scenes.",
    when_not_to_use="To read one scene's measurements: use scene.look.",
    inputs=EmptyIn, outputs=SheetOut, requires=("scenes",), produces=(),
    cost=Cost("fast", ("cpu",), 15.0), effects="none", determinism="pure", grounding=(),
    fallback=None, fallback_reason="It only renders.",
    examples=(Example(inputs={}, outputs={"sheet": "snapshots/contact_sheet.png", "scenes": 8}),),
    toolboxes=("autonomous", "studio", "full"), plain_name="Looking at the whole cut", native_outputs=True,
    log_line=lambda i, o: f"Made a contact sheet of {o.scenes} frames.",
)
def sheet(ws: Workspace, inputs: EmptyIn) -> SheetOut:
    from ...director_review import _frame_times, contact_sheet
    from ...compose import FORMATS
    from ...project import Project

    project = Project(ws.root.name, ws.root.parent)
    out = contact_sheet(project)
    n = len(_frame_times(project.comp_dir / FORMATS[project.meta().aspect]["tag"], project.scenes()))
    return SheetOut(sheet=str(out.relative_to(project.dir)).replace("\\", "/"), scenes=n)


class VerifyOut(BaseModel):
    passed: bool = Field(description="Whether every check passed.")
    checks: list[dict[str, Any]] = Field(description="Each check: name, ok, and what it says in plain words.")


@module(
    id="video.verify", version=1, summary="Check the cut before it is done: its length, every scene in it, and no measured fault left unkept.",
    when_to_use="When you think the cut is finished, and before you stop.", when_not_to_use="To see a frame: use scene.look.",
    inputs=EmptyIn, outputs=VerifyOut, requires=("scenes", "transcript"), produces=(),
    cost=Cost("fast", ("cpu",), 15.0), effects="none", determinism="pure", grounding=(),
    fallback=None, fallback_reason="It only measures.",
    examples=(Example(inputs={}, outputs={"passed": True, "checks": []}),),
    toolboxes=("autonomous", "studio", "full"), plain_name="Checking the finished cut", native_outputs=True,
    log_line=lambda i, o: "Every check passed." if o.passed else "Not finished: " + "; ".join(c["says"] for c in o.checks if not c["ok"])[:200],
)
def verify(ws: Workspace, inputs: EmptyIn) -> VerifyOut:
    from ...director_review import verify as run
    from ...project import Project

    return VerifyOut(**run(Project(ws.root.name, ws.root.parent)))

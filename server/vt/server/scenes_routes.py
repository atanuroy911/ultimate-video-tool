"""Scenes: the plan the editor shows, editing scenes and their elements, timing, splitting and joining (Studio API)."""
from __future__ import annotations

import time
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ValidationError

from .. import scene_ops
from ..compose import FORMATS, scene_timing
from ..schema import ScenesFile
from ..util import read_json, write_json
from . import autopilot
from .voice_track_routes import TimeBody
from .core import changed, compose_all_now, edit_scenes, proj, save_and_compose

router = APIRouter()


@router.get("/api/projects/{pid}/scenes")
def get_scenes(pid: str) -> dict:
    p = proj(pid)
    sf = p.scenes()
    if not sf:
        return {"scenes": None}
    cuts = p.cuts()
    dur = cuts.output_duration if cuts else max((w.end for w in p.transcript().kept()), default=1.0) + 0.5
    timing = {"scenes": scene_timing(sf, p.beats(), dur), "duration": round(dur, 3)}
    return {"plan": sf.model_dump(exclude_none=True), "timing": timing, "elements": _element_times(p)}


def _element_times(p):
    from ..editor_timing import resolved_elements
    tag = FORMATS[p.meta().aspect]["tag"]
    return resolved_elements(read_json(p.comp_dir / tag / "data.json", {}) or {})


@router.post("/api/projects/{pid}/scenes/{sid}/edge")
def free_scene_edge(pid: str, sid: str, body: TimeBody) -> dict:
    from ..editor_timing import move_edge
    p = proj(pid)
    sf = edit_scenes(p, lambda s: move_edge(s, p.beats(), p.cuts().output_duration, sid, body.t))
    return {"plan": sf.model_dump(exclude_none=True)}


@router.post("/api/projects/{pid}/scenes/{sid}/split-at")
def free_scene_split(pid: str, sid: str, body: TimeBody) -> dict:
    from ..editor_timing import split_at
    p = proj(pid)
    sf = edit_scenes(p, lambda s: split_at(s, p.beats(), p.cuts().output_duration, sid, body.t, _element_times(p)))
    return {"plan": sf.model_dump(exclude_none=True)}


@router.patch("/api/projects/{pid}/scenes/{sid}/elements/{index}")
def edit_element(pid: str, sid: str, index: int, body: dict[str, Any]) -> dict:
    from ..editor_timing import edit_element as apply_element
    p = proj(pid)
    sf = edit_scenes(p, lambda sf: apply_element(sf, sid, index, body, _element_times(p)))
    return {"plan": sf.model_dump(exclude_none=True)}


@router.get("/api/projects/{pid}/agent-change")
def agent_change(pid: str) -> dict:
    """What an assistant changed in its last session, when the plan still differs from before it (vt/agent_undo.py); {} when nothing."""
    from .. import agent_undo

    return agent_undo.pending(proj(pid)) or {}


@router.post("/api/projects/{pid}/agent-change/undo")
def undo_agent_change(pid: str) -> dict:
    """Put the video back as it was before the assistant's session; the plan now is kept as scenes.prev.json, so it can be had back."""
    from .. import agent_undo

    p = proj(pid)
    before = agent_undo.plan_before(p)
    if before is None or agent_undo.pending(p) is None:
        raise HTTPException(409, "There is no assistant change to undo.")
    save_and_compose(p, before)                                # keeps the plan now as scenes.prev.json and tells the editor
    agent_undo.forget(p)
    return {"ok": True}


@router.post("/api/projects/{pid}/agent-change/keep")
def keep_agent_change(pid: str) -> dict:
    from .. import agent_undo

    agent_undo.forget(proj(pid))
    return {"ok": True}


@router.put("/api/projects/{pid}/scenes")
def put_scenes(pid: str, body: dict[str, Any]) -> dict:
    p = proj(pid)
    try:
        sf = ScenesFile.model_validate(body)
    except ValidationError as e:
        raise HTTPException(422, {"errors": [f"{'.'.join(map(str, x['loc']))}: {x['msg']}" for x in e.errors()][:12]})
    save_and_compose(p, sf)
    return {"ok": True}


@router.patch("/api/projects/{pid}/scenes/{sid}")
def patch_scene(pid: str, sid: str, body: dict[str, Any]) -> dict:
    p = proj(pid)
    sf = edit_scenes(p, lambda s: scene_ops.patch_scene(s, sid, body))
    return {"plan": sf.model_dump(exclude_none=True)}


class ActionPatch(BaseModel):
    patch: dict[str, Any] = {}
    delete: bool = False


@router.patch("/api/projects/{pid}/scenes/{sid}/actions/{index}")
def patch_action(pid: str, sid: str, index: int, body: ActionPatch) -> dict:
    """Re-time (drag to another word), change or delete one stick-figure action. Times are recomputed from the words."""
    p = proj(pid)
    tr, beats = p.transcript(), p.beats()
    sf = edit_scenes(p, lambda s: scene_ops.edit_action(s, tr, beats, sid, index, body.patch, body.delete))
    return {"plan": sf.model_dump(exclude_none=True)}


@router.post("/api/projects/{pid}/scenes/{sid}/actions")
def create_action(pid: str, sid: str, body: dict[str, Any]) -> dict:
    """Add a new stick-figure animation action to a scene."""
    p = proj(pid)
    tr, beats = p.transcript(), p.beats()
    sf = edit_scenes(p, lambda s: scene_ops.add_action(s, tr, beats, sid, body))
    return {"plan": sf.model_dump(exclude_none=True)}


@router.get("/api/cast-options")
def cast_options() -> dict:
    """Everything a character can be and wear, for the character editor."""
    from ..script import catalogue as C
    from ..script.animals import ANIMALS

    animals: dict[str, str] = {}
    for word, code in ANIMALS.items():
        if word.isascii():
            animals.setdefault(code, word)
    verbs = [{"verb": v, "about": desc, "seconds": secs, "required": list(req)} for v, (desc, secs, req) in C.VERBS.items()]
    return {"heads": C.HEADS, "accessories": C.ACCESSORIES, "heights": C.HEIGHTS, "hairs": C.HAIRS, "roles": C.ROLES,
            "toons": [{"id": k, "about": v} for k, v in C.TOON_CHARACTERS.items()],
            "animals": [{"code": code, "name": name} for code, name in animals.items()],
            "verbs": verbs}


@router.patch("/api/projects/{pid}/cast/{cid}")
def patch_cast(pid: str, cid: str, body: dict[str, Any]) -> dict:
    """Name, role, who plays it (stick figure, cartoon, animal) and look of a character, in every scene."""
    p = proj(pid)
    sf = edit_scenes(p, lambda s: scene_ops.edit_cast(s, cid, body))
    return {"plan": sf.model_dump(exclude_none=True)}


class SplitBody(BaseModel):
    at_beat: str


@router.post("/api/projects/{pid}/scenes/{sid}/split")
def split_scene(pid: str, sid: str, body: SplitBody) -> dict:
    p = proj(pid)
    sf = edit_scenes(p, lambda s: scene_ops.split_scene(s, p.beats(), sid, body.at_beat))
    return {"plan": sf.model_dump(exclude_none=True)}


@router.post("/api/projects/{pid}/scenes/{sid}/merge-next")
def merge_next(pid: str, sid: str) -> dict:
    p = proj(pid)
    sf = edit_scenes(p, lambda s: scene_ops.merge_with_next(s, p.beats(), sid))
    return {"plan": sf.model_dump(exclude_none=True)}


@router.delete("/api/projects/{pid}/scenes/{sid}")
def remove_scene(pid: str, sid: str) -> dict:
    p = proj(pid)
    sf = edit_scenes(p, lambda s: scene_ops.delete_scene(s, p.beats(), sid))
    return {"plan": sf.model_dump(exclude_none=True)}


@router.post("/api/projects/{pid}/scenes/{sid}/boundary")
def move_boundary(pid: str, sid: str, body: SplitBody) -> dict:
    p = proj(pid)
    sf = edit_scenes(p, lambda s: scene_ops.move_boundary(s, p.beats(), sid, body.at_beat))
    return {"plan": sf.model_dump(exclude_none=True)}


@router.get("/api/projects/{pid}/scenes/undo")
def can_undo_scenes(pid: str) -> dict:
    """Whether the plan as it was before its latest save can be brought back (every save, by the person, the director or an assistant
    over MCP, keeps that one copy). The AI panel offers it, so a change an assistant made can be undone from the app."""
    f = proj(pid).dir / "scenes.prev.json"
    if not f.exists():
        return {"available": False, "at": None}
    return {"available": True, "at": time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(f.stat().st_mtime))}


@router.post("/api/projects/{pid}/scenes/undo")
def undo_scenes(pid: str) -> dict:
    p = proj(pid)
    prev = read_json(p.dir / "scenes.prev.json")
    if not prev:
        raise HTTPException(409, "nothing to undo")
    cur = p.scenes()
    sf = ScenesFile.model_validate(prev)
    p.save_scenes(sf)
    if cur:
        write_json(p.dir / "scenes.prev.json", cur.model_dump(exclude_none=True))  # a second undo = redo
    compose_all_now(p)
    changed(pid)
    return {"plan": sf.model_dump(exclude_none=True)}


@router.post("/api/projects/{pid}/replan-rules")
def replan_rules(pid: str) -> dict:
    from ..planner import plan_rules
    p = proj(pid)
    sf = plan_rules(p.transcript(), p.beats(), p.meta().theme, language=p.meta().language)
    save_and_compose(p, sf)
    return {"plan": sf.model_dump(exclude_none=True)}


@router.post("/api/projects/{pid}/replan")
def replan_auto(pid: str) -> dict:
    """Throw the plan away and design it again with the full automatic planner (local AI, then rules). The old plan stays undoable."""
    p = proj(pid)
    cur = p.scenes()
    if cur:
        write_json(p.dir / "scenes.prev.json", cur.model_dump(exclude_none=True))
        (p.dir / "scenes.json").unlink(missing_ok=True)
    return autopilot.start_pipeline(p, "plan", True).public()

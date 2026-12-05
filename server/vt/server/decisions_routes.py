"""What the automatic editor cut and putting it back, and the director's chat about a project (Studio API)."""
from __future__ import annotations

import logging
from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ValidationError

from ..project import Project
from ..util import read_json, write_json
from . import autopilot
from .autopilot import autopilot_finish
from .core import changed, compose_all_now, jobs, proj, writing

log = logging.getLogger(__name__)
router = APIRouter()


@router.get("/api/projects/{pid}/decisions")
def edit_decisions(pid: str) -> dict:
    """What the automatic editor cut, with its reasons: retakes and false starts (vt/retakes.py), sentences dropped to reach the target length (vt/tighten.py)."""
    p = proj(pid)
    tg = read_json(p.dir / "tighten.json") or {}
    return {"retakes": (read_json(p.dir / "retakes.json") or {}).get("cuts", []),
            "tighten": {"target": tg.get("target"), "cuts": [{k: v for k, v in d.items() if k != "src"} for d in tg.get("cuts", [])]},
            "revise": read_json(p.dir / "revise.json")}


class DecisionsRestoreBody(BaseModel):
    kind: Literal["retakes", "tighten"]


@router.post("/api/projects/{pid}/decisions/restore")
def restore_decisions(pid: str, body: DecisionsRestoreBody) -> dict:
    """Put back what the automatic editor cut (all retakes, or all dropped sentences), then rebuild and render again. Undo: turn the option back on."""
    p = proj(pid)
    if jobs.active_for(pid):
        raise HTTPException(409, "already running")
    m = p.meta()
    if body.kind == "retakes":
        m.options.remove_retakes = False
    else:
        m.options.target_length = "keep"
    p.save_meta(m)
    return autopilot.start_pipeline(p, "cuts" if body.kind == "retakes" else "tighten", False, rerender=True).public()


class DirectorMessage(BaseModel):
    message: str
    refs: list[dict] = []          # what the person pointed at (W13.2), written in as <video_references>


@router.get("/api/projects/{pid}/director")
def director_view(pid: str) -> dict:
    """The director's report (how the plan was made, the critic's notes) and the conversation with the person."""
    from ..script import chat

    p = proj(pid)
    return {"report": read_json(p.dir / "director.json"), "messages": chat.history(p)}


def region_pictures(p: Project, refs, say=lambda m: None) -> list[bytes]:
    """The picture under each region reference (at most 3), in the order of the references; one that cannot be made is left out (the region
    still goes as numbers). Only when the chosen AI can look at pictures."""
    from .. import ai
    from ..assistant_refs import clean
    from .shot_routes import region_picture

    regions = [r for r in clean(refs) if r["kind"] == "region" and r.get("box") and r.get("t") is not None][:3]
    try:
        if not regions or not ai.current_provider().supports_images:
            return []
    except Exception:
        return []
    say("Looking at the part of the picture you pointed at")
    out: list[bytes] = []
    for r in regions:
        try:
            out.append(region_picture(p, r["t"], **r["box"]))
        except Exception as e:                                     # not put together yet, or no frame: the numbers are enough
            log.info("no picture for a region at %s: %s", r["t"], e)
    return out


@router.post("/api/projects/{pid}/director/chat")
def director_chat(pid: str, body: DirectorMessage) -> dict:
    """Ask the director for a change in plain words. A job: the AI rewrites the script, the critic checks it, the plan is applied
    (undo keeps the previous one) and, when the video was already rendered, it is rendered again."""
    from .. import ai
    from ..assistant_refs import with_refs
    from ..script import chat

    p = proj(pid)
    if not body.message.strip():
        raise HTTPException(400, "Say what you would like to change.")
    if not p.scenes():
        raise HTTPException(409, "The video is not planned yet.")
    if jobs.active_for(pid):
        raise HTTPException(409, "already running")

    def work(cb):
        try:
            pictures = region_pictures(p, body.refs, lambda m: cb("director", 0.02, m))
            with writing(pid, "director"):
                res = chat.talk(p, with_refs(body.message, body.refs), say=lambda f, m: cb("director", 0.6 * f, m), images=pictures)
        except ai.AIUnavailable as e:
            raise RuntimeError(f"No AI could answer ({e}). Choose one in Settings > AI.") from e
        changed(pid, by="director")
        if res["ok"] and p.exports_dir.exists() and any(p.exports_dir.glob("*.mp4")):
            autopilot_finish(p, lambda s, f, m="": cb(s, 0.6 + 0.4 * f, m), again=True)
        return res
    return jobs.submit("director", pid, "The director is working on your note", work, when_busy="refuse").public()


class DirectorStateBody(BaseModel):
    state: dict[str, Any]


@router.put("/api/projects/{pid}/director/state")
def put_director_state(pid: str, body: DirectorStateBody) -> dict:
    """Swap the whole state written by one Director turn. The returned prior state makes the same action a redo."""
    from ..script import chat

    p = proj(pid)
    with p.scenes_lock():
        before = chat.director_state(p)
        try:
            chat.restore_director_state(p, body.state)
        except (ValueError, ValidationError) as e:
            raise HTTPException(422, f"Could not restore the Director change: {e}") from e
        try:
            compose_all_now(p)
        except Exception as e:
            # The HTTP request must be all-or-nothing. Otherwise the client keeps its old history stacks while the files have already moved.
            chat.restore_director_state(p, before)
            try:
                compose_all_now(p)
            except Exception:
                pass
            raise HTTPException(500, f"Could not rebuild the restored Director change: {e}") from e
        if before.get("plan"):
            write_json(p.dir / "scenes.prev.json", before["plan"])
    changed(pid)
    return {"state": before}

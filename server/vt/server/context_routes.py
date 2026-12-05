"""Context: one shared reading of the video (what it is about, who it is for, the words that matter) that every helper uses (Studio API)."""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ..project import Project
from ..util import read_json, write_json
from .core import changed, jobs, proj

router = APIRouter()


def _context_view(p: Project) -> dict:
    from .. import context as CX
    from ..ai import providers as AIP

    ctx = CX.load(p)
    return {"context": ctx.model_dump() if ctx else None, "stale": CX.is_stale(p, ctx), "ai_available": AIP.ai_enabled(),
            "overrides": read_json(CX.overrides_path(p), {}) or {}}


@router.get("/api/projects/{pid}/context")
def get_context(pid: str) -> dict:
    """What the video is about: topic, named things with their type, one line per sentence, sections, facts (vt/context.py)."""
    return _context_view(proj(pid))


@router.post("/api/projects/{pid}/context")
def rebuild_context(pid: str, ai: bool = True) -> dict:
    """Read the video again (a job: the AI pass takes about half a minute). The owner's corrections are kept."""
    from .. import context as CX
    from ..ai import providers as AIP

    p = proj(pid)
    if not p.transcript_path.exists():
        raise HTTPException(409, "process the audio first")

    def work(cb):
        cb("context", 0.05, "Reading the video")
        ctx = CX.build(p.transcript(), p.beats(), p.meta().language, use_ai=ai and AIP.ai_enabled(), overrides=read_json(CX.overrides_path(p), None))
        ctx.hash = CX.current_hash(p)
        CX.save(p, ctx)
        changed(pid)
        return {"source": ctx.source, "entities": len(ctx.entities)}
    return jobs.submit("context", pid, "Understand the video", work, when_busy="reuse").public()


class EntityFix(BaseModel):
    name: str
    type: Optional[str] = None
    remove: bool = False


class TopicFix(BaseModel):
    topic: str


@router.put("/api/projects/{pid}/context/entity")
def fix_entity(pid: str, body: EntityFix) -> dict:
    """Correct a named thing ('Amazon here is the river'): the correction is kept across rebuilds."""
    from .. import context as CX

    p = proj(pid)
    ctx = CX.load(p)
    if not ctx:
        raise HTTPException(409, "the video has not been read yet")
    if not body.remove and body.type not in CX.ENTITY_TYPES:
        raise HTTPException(422, {"errors": [f"type must be one of {CX.ENTITY_TYPES}"]})
    if not ctx.entity(body.name):
        raise HTTPException(404, "no such named thing")
    ov = read_json(CX.overrides_path(p), {}) or {}
    ov.setdefault("entities", {})[CX._key(body.name)] = {"remove": True} if body.remove else {"type": body.type}
    write_json(CX.overrides_path(p), ov)
    ctx = CX.apply_overrides(ctx, {"entities": {body.name: ov["entities"][CX._key(body.name)]}})
    ctx.hash = CX.current_hash(p)
    CX.save(p, ctx)
    changed(pid)
    return _context_view(p)


@router.put("/api/projects/{pid}/context/topic")
def fix_topic(pid: str, body: TopicFix) -> dict:
    from .. import context as CX

    p = proj(pid)
    ctx = CX.load(p)
    if not ctx:
        raise HTTPException(409, "the video has not been read yet")
    text = body.topic.strip()[:80]
    if not text:
        raise HTTPException(422, {"errors": ["write what the video is about"]})
    ov = read_json(CX.overrides_path(p), {}) or {}
    ov["topic"] = text
    write_json(CX.overrides_path(p), ov)
    ctx.topic, ctx.hash = text, CX.current_hash(p)
    CX.save(p, ctx)
    changed(pid)
    return _context_view(p)

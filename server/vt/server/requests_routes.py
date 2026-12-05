"""Requests waiting for Claude through the MCP bridge (Studio API)."""
from __future__ import annotations

import re
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from .. import planning
from ..util import write_json
from .core import changed, proj

router = APIRouter()


class ReqBody(BaseModel):
    kind: str = "full"
    scene_id: Optional[str] = None
    hint: str = ""
    alternatives: int = 1


@router.delete("/api/projects/{pid}/notices")
def clear_notices(pid: str) -> dict:
    """The person read what was skipped (vt/notices.py)."""
    write_json(proj(pid).dir / "notices.json", [])
    changed(pid)
    return {"ok": True}


@router.delete("/api/projects/{pid}/plan-notice")
def clear_plan_notice(pid: str) -> dict:
    (proj(pid).dir / "plan_notice.json").unlink(missing_ok=True)
    changed(pid)
    return {"ok": True}


@router.get("/api/projects/{pid}/requests")
def get_requests(pid: str) -> list[dict]:
    p = proj(pid)
    out = []
    for r in p.requests():
        d = r.model_dump()
        d["alternatives_available"] = len(planning.alternatives(p, r.id)) if r.status == "done" else 0
        out.append(d)
    return out


@router.post("/api/projects/{pid}/requests")
def make_request(pid: str, body: ReqBody) -> dict:
    p = proj(pid)
    if not p.beats().beats:
        raise HTTPException(409, "process the audio first")
    try:
        r = planning.create_request(p, body.kind, body.scene_id, body.hint, body.alternatives)
    except ValueError as e:
        raise HTTPException(422, str(e))
    changed(pid)
    return r.model_dump()


@router.delete("/api/projects/{pid}/requests/{rid}")
def delete_request(pid: str, rid: str) -> dict:
    p = proj(pid)
    if not re.fullmatch(r"[a-f0-9]{8}", rid):
        raise HTTPException(400)
    for suffix in (".json", ".alternatives.json"):
        (p.requests_dir / f"{rid}{suffix}").unlink(missing_ok=True)
    if not any(r.status == "queued" for r in p.requests()) and p.meta().status == "waiting_for_claude":
        p.update_meta(status="planned")
    changed(pid)
    return {"ok": True}


@router.get("/api/projects/{pid}/requests/{rid}/alternatives")
def get_alternatives(pid: str, rid: str) -> list[dict]:
    return planning.alternatives(proj(pid), rid)


class ApplyBody(BaseModel):
    index: int


@router.post("/api/projects/{pid}/requests/{rid}/apply")
def apply_alt(pid: str, rid: str, body: ApplyBody) -> dict:
    p = proj(pid)
    try:
        sf = planning.apply_alternative(p, rid, body.index)
    except ValueError as e:
        raise HTTPException(422, str(e))
    changed(pid)
    return {"plan": sf.model_dump(exclude_none=True)}

"""Results of posted videos (vt/analytics.py): the Results tab of Share videos."""
from __future__ import annotations

import json
from typing import Optional

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from .. import analytics as A
from .. import channels, paths
from ..ai import AIUnavailable
from ..social import core as social
from ..util import read_json
from .core import proj

router = APIRouter()


class YouTubeIn(BaseModel):
    account_id: str = ""
    video: str = Field(default="", max_length=300, description="a link or a video id; empty: the one posted from here")


class NumbersIn(BaseModel):
    duration: Optional[float] = Field(default=None, gt=0, le=86400)
    views: Optional[int] = Field(default=None, ge=0)
    avg_seconds: Optional[float] = Field(default=None, ge=0)
    avg_percent: Optional[float] = Field(default=None, ge=0, le=500)
    early: Optional[float] = Field(default=None, ge=0, le=500)
    ctr: Optional[float] = Field(default=None, ge=0, le=100)
    points: list[tuple[float, float]] = Field(default_factory=list, max_length=120)
    source: str = Field(default="typed", pattern="^(typed|picture)$")


class NoteIn(BaseModel):
    text: str = Field(default="", max_length=400)
    channel: str = ""


def _guard(fn, *a, **k):
    try:
        return fn(*a, **k)
    except A.ResultsError as e:
        raise HTTPException(400, str(e))
    except AIUnavailable as e:
        raise HTTPException(503, f"No AI that can look at pictures is available. {e} You can type the numbers instead.")


def _posted(pid: str) -> list[dict]:
    return social.rows("SELECT t.account_id,t.account_name,t.remote_id,t.permalink,t.completed_at FROM task t WHERE t.project_id=? AND t.platform='youtube' "
                       "AND t.status='published' AND t.remote_id<>'' ORDER BY t.completed_at DESC", (pid,))


def _view(pid: str) -> dict:
    p = proj(pid)
    ch = channels.get(p.meta().options.channel)
    return {"results": A.load(p), "posted": _posted(pid), "repeated": A.repeated(p), "channel": {"id": ch.id, "name": ch.name} if ch else None,
            "accounts": [{"id": a["id"], "name": a["name"]} for a in social.accounts() if a["platform"] == "youtube" and a["active"]]}


@router.get("/api/results")
def known_results() -> dict:
    """The headline numbers of every video whose results are known, for the list."""
    out = {}
    for f in paths.PROJECTS.glob("*/results.json"):
        r = read_json(f, None)
        if r:
            out[f.parent.name] = {"avg_percent": r.get("avg_percent"), "usual": (r.get("usual") or {}).get("avg_percent"), "views": r.get("views")}
    return out


@router.get("/api/projects/{pid}/results")
def results(pid: str) -> dict:
    return _view(pid)


@router.post("/api/projects/{pid}/results/youtube")
def from_youtube(pid: str, body: YouTubeIn) -> dict:
    p = proj(pid)
    old, posted = A.load(p) or {}, _posted(pid)
    vid = A.video_id(body.video) if body.video.strip() else (posted[0]["remote_id"] if posted else old.get("id") or "")
    if not vid:
        raise HTTPException(400, "Paste the link of the video on YouTube." if not body.video.strip() else "This is not a link to a YouTube video.")
    accounts = {a["id"]: a for a in social.rows("SELECT id,credentials FROM account WHERE platform='youtube' AND active=1")}
    want = [body.account_id, next((t["account_id"] for t in posted if t["remote_id"] == vid), ""), old.get("account_id") or "", *accounts]
    account = next((accounts[i] for i in want if i in accounts), None)
    if not account:
        raise HTTPException(400, "Add your YouTube account in Accounts first, or use a screenshot.")
    numbers = _guard(A.fetch, json.loads(account["credentials"] or "{}"), vid)
    A.save(p, numbers, source="youtube", account_id=account["id"])
    return _view(pid)


@router.post("/api/projects/{pid}/results/picture")
async def from_picture(pid: str, file: UploadFile = File(...)) -> dict:
    """Only reads: the person checks the numbers before they are kept."""
    proj(pid)
    data = await file.read()
    if len(data) > 25 * 1024 * 1024:
        raise HTTPException(400, "The picture is larger than 25 MB.")
    return await run_in_threadpool(_guard, A.read_picture, data)


@router.put("/api/projects/{pid}/results")
def typed(pid: str, body: NumbersIn) -> dict:
    p = proj(pid)
    old = A.load(p) or {}
    duration = body.duration or A.moments(p)["duration"]
    if not duration:
        raise HTTPException(400, "Fill in the length of the video.")
    if body.avg_percent is None and body.avg_seconds is None and body.early is None and not body.points:
        raise HTTPException(400, "Fill in at least the average percentage viewed.")
    numbers = {**body.model_dump(exclude={"points", "source"}), "duration": duration, "id": old.get("id"), "title": old.get("title") or p.meta().title,
               "published": old.get("published"), "curve": A.from_points(body.points, duration)}
    A.save(p, numbers, source=body.source, account_id=old.get("account_id") or "")
    return _view(pid)


@router.post("/api/projects/{pid}/results/note")
def suggest_note(pid: str) -> dict:
    _guard(A.suggest, proj(pid))
    return _view(pid)


@router.put("/api/projects/{pid}/results/note")
def settle_note(pid: str, body: NoteIn) -> dict:
    """With a text the note joins the channel's notes; without one it is put away."""
    _guard(A.settle, proj(pid), body.text, body.channel)
    return _view(pid)

"""Scene thumbnails for the editor (Studio API)."""
from __future__ import annotations


from fastapi import APIRouter, HTTPException

from ..compose import FORMATS
from ..thumbs import make_thumbnails, thumbs_dir
from ..util import read_json
from .core import jobs, proj

router = APIRouter()


@router.post("/api/projects/{pid}/thumbnails")
def make_thumbs(pid: str, aspect: str = "9:16") -> dict:
    p = proj(pid)
    if aspect not in FORMATS:
        raise HTTPException(400)
    if not p.scenes():
        raise HTTPException(409, "no plan yet")
    j = jobs.submit("thumbs", pid, "Scene thumbnails", lambda cb: make_thumbnails(p, aspect), when_busy="reuse")
    return j.public()


@router.get("/api/projects/{pid}/thumbnails")
def get_thumbs(pid: str, aspect: str = "9:16") -> dict:
    p = proj(pid)
    m = read_json(thumbs_dir(p, aspect) / "manifest.json") or {"hash": None, "scenes": {}}
    tag = FORMATS[aspect]["tag"]
    return {"hash": m["hash"], "scenes": {k: f"/media/{pid}/thumbs/{tag}/{v}" for k, v in m["scenes"].items()}}

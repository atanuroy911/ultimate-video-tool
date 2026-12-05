"""Sounds: the sound events heard in the recording, and the sound files a person adds (Studio API)."""
from __future__ import annotations

import re
import shutil
import tempfile
from pathlib import Path

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool

from .core import changed, jobs, media_view, proj

router = APIRouter()


@router.get("/api/projects/{pid}/sound-events")
def get_sound_events(pid: str) -> dict:
    """Laughter, applause, music, animals ... found in the voice track: [{concept, label, emoji, start, end, score}] in output time."""
    from .. import sounds as SN

    p = proj(pid)
    doc = SN.load(p) or {"events": [], "analyzed": False}
    return {"events": doc.get("events", []), "analyzed": "hash" in doc, "available": SN.available(), "error": doc.get("error"), "duration": doc.get("duration", 0)}


@router.post("/api/projects/{pid}/sound-events")
def analyze_sound_events(pid: str, force: bool = False) -> dict:
    """Listen to the voice track now (a job). The plan is not changed: use Auto-design afterwards to get pictures for the sounds."""
    from .. import sounds as SN

    p = proj(pid)
    if not p.cut_audio.exists() and not p.master.exists():
        raise HTTPException(409, "process the audio first")
    if not SN.available():
        raise HTTPException(422, {"errors": ["the sound listener needs torch and transformers (pip install torch transformers)"]})

    def work(cb):
        doc = SN.analyze_project(p, lambda f: cb("sounds", f, "listening"), force=force)
        changed(pid)
        return {"events": len(doc["events"])}
    return jobs.submit("sounds", pid, "Listen for sounds", work, when_busy="reuse").public()


@router.get("/api/projects/{pid}/sounds")
def list_sounds(pid: str) -> list[dict]:
    p = proj(pid)
    return [media_view(p, m) for m in p.meta().sounds]


@router.post("/api/projects/{pid}/sounds")
async def upload_sound(pid: str, file: UploadFile = File(...), caption: str = Form("")) -> dict:
    from ..director import media as M

    p = proj(pid)
    suffix = Path(file.filename or "x.mp3").suffix.lower()
    if suffix not in M.AUDIO_EXT:
        raise HTTPException(400, f"unsupported audio type '{suffix}'. Use {', '.join(sorted(M.AUDIO_EXT))}.")
    tmp = Path(tempfile.mkdtemp()) / f"{re.sub(r'[^A-Za-z0-9._-]', '_', Path(file.filename or 'sound').stem)}{suffix}"
    with tmp.open("wb") as f:
        shutil.copyfileobj(file.file, f)
    try:
        item = await run_in_threadpool(M.add_sound, p, tmp, caption=caption.strip()[:80])
    except M.MediaError as e:
        raise HTTPException(422, str(e))
    finally:
        shutil.rmtree(tmp.parent, ignore_errors=True)
    changed(p.id)
    return media_view(p, item)


@router.delete("/api/projects/{pid}/sounds/{mid}")
def delete_sound(pid: str, mid: str) -> dict:
    from .. import layers as L
    from ..director import media as M

    p = proj(pid)
    if any(c.get("media") == mid for c in L.load(p)["clips"]):
        raise HTTPException(409, "this sound is used in the layers: remove those clips first")
    if not M.remove_sound(p, mid):
        raise HTTPException(404, "no such sound")
    changed(pid)
    return {"ok": True}

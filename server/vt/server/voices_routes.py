"""Your own voices: cloned narrator voices kept on this computer, their samples (Studio API)."""
from __future__ import annotations

import shutil
import tempfile
from pathlib import Path

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse

router = APIRouter()


@router.get("/api/my-voices")
def get_voices() -> dict:
    from .. import voices as V

    return {"voices": V.list_voices(), "available": V.available()}


@router.post("/api/my-voices")
async def add_voice(file: UploadFile = File(...), name: str = Form(""), consent: str = Form("false")) -> dict:
    """Keep a few seconds of a voice for cloning. `consent` must be true: it is the speaker's own voice, or they allowed it."""
    from .. import voices as V

    suffix = Path(file.filename or "v.wav").suffix.lower() or ".wav"
    tmp = Path(tempfile.mkdtemp(prefix="vt-tmp-")) / f"voice{suffix}"
    with tmp.open("wb") as f:
        shutil.copyfileobj(file.file, f)
    try:
        return await run_in_threadpool(V.add_voice, tmp, name, consent.strip().lower() in ("1", "true", "yes", "on"))
    except V.VoiceError as e:
        raise HTTPException(422, {"errors": [str(e)]})
    finally:
        shutil.rmtree(tmp.parent, ignore_errors=True)


@router.delete("/api/my-voices/{vid}")
def delete_voice(vid: str) -> dict:
    from .. import voices as V

    if not V.remove_voice(vid):
        raise HTTPException(404, "no such voice")
    return {"ok": True}


@router.get("/api/my-voices/{vid}/sample")
def voice_sample(vid: str):
    from .. import voices as V

    try:
        return FileResponse(V.ref_path(vid), media_type="audio/wav")
    except V.VoiceError:
        raise HTTPException(404, "no such voice")

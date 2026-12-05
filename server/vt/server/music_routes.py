"""Music and the models on this computer (Studio API)."""
from __future__ import annotations

import re
import shutil
from pathlib import Path

from fastapi import APIRouter, File, HTTPException, UploadFile

from .. import paths
from ..stages import asr as asr_mod
from ..util import read_json
from .core import jobs

router = APIRouter()


@router.get("/api/music")
def list_music() -> list[dict]:
    items = read_json(paths.MUSIC / "index.json", []) or []
    for m in items:
        m["url"] = f"/bundled/music/{m['file']}"
    user = paths.USER_MUSIC
    if user.exists():
        for f in sorted(user.iterdir()):
            if f.suffix.lower() in (".mp3", ".wav", ".m4a", ".ogg", ".flac"):
                items.append({"id": f"user/{f.name}", "title": f.stem, "mood": "yours", "bpm": None, "url": f"/bundled/music/user/{f.name}", "file": f"user/{f.name}"})
    return items


@router.post("/api/music")
async def upload_music(file: UploadFile = File(...)) -> dict:
    name = re.sub(r"[^A-Za-z0-9._ -]", "_", file.filename or "track.mp3")
    if Path(name).suffix.lower() not in (".mp3", ".wav", ".m4a", ".ogg", ".flac"):
        raise HTTPException(400, "use mp3, wav, m4a, ogg or flac")
    dest = paths.USER_MUSIC
    dest.mkdir(parents=True, exist_ok=True)
    with (dest / name).open("wb") as f:
        shutil.copyfileobj(file.file, f)
    return {"id": f"user/{name}"}


@router.get("/api/models")
def list_models() -> list[dict]:
    return asr_mod.list_models()


@router.post("/api/models/{key}/pull")
def pull_model(key: str) -> dict:
    if key not in asr_mod.MODEL_SPECS:
        raise HTTPException(404)
    return jobs.submit("model", None, f"Download model {key}", lambda cb: str(asr_mod.ensure_model(key, cb))).public()


@router.get("/api/gpu")
def get_gpu_info() -> dict:
    from .. import gpu
    return gpu.gpu_info()

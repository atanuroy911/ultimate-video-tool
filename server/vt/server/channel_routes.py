"""Channels and their brand kits (vt/channels.py, vt/brand.py): the Studio's Channels page and the New video page's channel choice."""
from __future__ import annotations

import re
import shutil
import tempfile
from pathlib import Path
from typing import Literal, Optional

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, ValidationError

from .. import brand, channels, routemap
from ..director import media as M
from .core import proj
from .media_routes import MediaPatch, edit_media

router = APIRouter()
IMAGE = {".png", ".jpg", ".jpeg", ".webp"}


def _ch(cid: str) -> channels.Channel:
    ch = channels.get(cid)
    if not ch:
        raise HTTPException(404, "There is no such channel.")
    return ch


def _files(ch: channels.Channel) -> list[dict]:
    out = []
    for sub in ("pieces", "thumbnails"):
        for f in sorted((ch.folder() / sub).glob("*"), key=lambda p: p.stat().st_mtime, reverse=True):
            if f.is_file() and f.suffix.lower() in IMAGE | {".webm", ".mp4", ".mov"}:
                out.append({"name": f"{sub}/{f.name}", "url": f"/api/channels/{ch.id}/files/{sub}/{f.name}"})
    return out


def _view(ch: channels.Channel) -> dict:
    d = ch.model_dump()
    d["themes"] = {s or "": ch.theme_name(s) for s in [""] + [x.id for x in ch.series]}
    d["files"] = _files(ch)
    for k in ("logo", "face"):
        f = next((p for p in ch.folder().glob(f"{k}.*") if p.suffix.lower() in IMAGE), None)
        d[k + "_url"] = f"/api/channels/{ch.id}/files/{f.name}" if f else None
    return d


@router.get("/api/channels")
def list_channels() -> list[dict]:
    return [_view(c) for c in channels.all_channels()]


@router.get("/api/channels/{cid}")
def get_channel(cid: str) -> dict:
    return _view(_ch(cid))


@router.put("/api/channels/{cid}")
def save_channel(cid: str, body: dict) -> dict:
    try:
        ch = channels.Channel.model_validate({**body, "id": cid})
    except ValidationError as e:
        raise HTTPException(422, {"errors": [f"{'.'.join(str(x) for x in err['loc'])}: {err['msg']}" for err in e.errors()][:6]})
    return _view(channels.save(ch))


@router.delete("/api/channels/{cid}")
def delete_channel(cid: str) -> dict:
    if not channels.delete(cid):
        raise HTTPException(404, "There is no such channel.")
    return {"ok": True}


@router.post("/api/channels/{cid}/files")
async def upload_file(cid: str, kind: Literal["logo", "face"] = Form(...), file: UploadFile = File(...)) -> dict:
    """The channel's logo, or the face photo its thumbnails cut out."""
    ch = _ch(cid)
    ext = Path(file.filename or "").suffix.lower()
    if ext not in IMAGE:
        raise HTTPException(400, "Choose a PNG, JPEG or WebP picture.")
    data = await file.read()
    if len(data) > 25 * 1024 * 1024:
        raise HTTPException(400, "The picture is larger than 25 MB.")
    ch.folder().mkdir(parents=True, exist_ok=True)
    for old in ch.folder().glob(f"{kind}.*"):
        old.unlink()
    (ch.folder() / f"{kind}{ext}").write_bytes(data)
    if kind == "logo":
        ch.brand.logo = f"logo{ext}"
        channels.save(ch)
    return _view(ch)


@router.get("/api/channels/{cid}/files/{name:path}")
def channel_file(cid: str, name: str):
    ch = _ch(cid)
    f = (ch.folder() / name).resolve()
    if not f.is_relative_to(ch.folder().resolve()) or not f.is_file() or f.name == "channel.json":
        raise HTTPException(404, "There is no such file.")
    return FileResponse(f)


# ---------------------------------------------------------------- the photos and clips of a series
def _bin(cid: str, sid: str):
    ch = _ch(cid)
    b = channels.bin_of(ch, sid)
    if not b:
        raise HTTPException(404, "There is no such series. Save the channel first.")
    return ch, b


def _bin_item(ch, b, m) -> dict:
    return {**m.model_dump(), "url": f"/api/channels/{ch.id}/files/series/{b.id}/{m.file}"}


@router.get("/api/channels/{cid}/series/{sid}/media")
def series_media(cid: str, sid: str) -> list[dict]:
    ch, b = _bin(cid, sid)
    return [_bin_item(ch, b, m) for m in b.meta().media]


@router.post("/api/channels/{cid}/series/{sid}/media")
async def add_series_media(cid: str, sid: str, file: UploadFile = File(...)) -> dict:
    """A photo or clip for a series. The day and the town are read from the file when it still carries them."""
    ch, b = _bin(cid, sid)
    name = Path(file.filename or "photo.jpg")
    tmp = Path(tempfile.mkdtemp(prefix="vt-tmp-")) / f"{re.sub(r'[^A-Za-z0-9._-]', '_', name.stem)[:60]}{name.suffix.lower()}"
    try:
        with tmp.open("wb") as f:
            shutil.copyfileobj(file.file, f)
        item = await run_in_threadpool(M.add_media, b, tmp)
    except M.MediaError as e:
        raise HTTPException(422, str(e))
    finally:
        shutil.rmtree(tmp.parent, ignore_errors=True)
    return _bin_item(ch, b, item)


@router.patch("/api/channels/{cid}/series/{sid}/media/{mid}")
def edit_series_media(cid: str, sid: str, mid: str, body: MediaPatch) -> dict:
    ch, b = _bin(cid, sid)
    return _bin_item(ch, b, edit_media(b, mid, body))


@router.delete("/api/channels/{cid}/series/{sid}/media/{mid}")
def remove_series_media(cid: str, sid: str, mid: str) -> dict:
    _, b = _bin(cid, sid)
    if not M.remove_media(b, mid):
        raise HTTPException(404, "no such media")
    return {"ok": True}


@router.get("/api/places")
def places(q: str = Query("", max_length=80)) -> dict:
    """For the route map's fields: each line of `q` as the map understands it, and towns that begin with the last one."""
    lines = [x.strip() for x in q.split("\n") if x.strip()]
    return {"stops": [{"text": x, "found": routemap.find(x)} for x in lines], "suggest": routemap.suggest(lines[-1]) if lines else []}


class PieceBody(BaseModel):
    kind: Literal["sting", "lower", "chapter", "episode", "end"]
    aspect: Literal["16:9", "9:16", "1:1"] = "16:9"
    series: str = ""
    number: str = Field(default="", max_length=20)
    title: str = Field(default="", max_length=80)
    place: str = Field(default="", max_length=60)
    year: str = Field(default="", max_length=20)
    format: Literal["webm", "mov"] = "webm"


@router.post("/api/channels/{cid}/pieces")
def make_piece(cid: str, body: PieceBody) -> dict:
    """Draw one motion piece in the channel's colours and fonts. Overlays keep their transparency; the sting is a full frame."""
    ch = _ch(cid)
    try:
        out = brand.render_piece(ch, body.kind, aspect=body.aspect, series=body.series, fmt=body.format,
                                 number=body.number, title=body.title, place=body.place, year=body.year)
    except Exception as e:
        raise HTTPException(500, f"The piece could not be drawn: {e}")
    return {"name": f"pieces/{out.name}", "url": f"/api/channels/{ch.id}/files/pieces/{out.name}",
            "note": "Place the sting after the hook (0:10 to 0:20), never at the very start." if body.kind == "sting" else ""}


class ThumbBody(BaseModel):
    words: str = Field(min_length=1, max_length=120)
    highlight: str = Field(default="", max_length=60)
    series: str = ""
    episode: str = Field(default="", max_length=30)
    project: Optional[str] = None          # the video the thumbnails are for: they are kept with it, and its pictures may be the background
    background: Optional[str] = None       # a picture of that video (its media id)
    face: bool = True                      # use the channel's face photo


@router.post("/api/channels/{cid}/thumbnails")
def make_thumbnails(cid: str, body: ThumbBody) -> dict:
    """Three thumbnail variants in the channel's look, for YouTube's Test & compare."""
    ch = _ch(cid)
    out_dir, bg = ch.folder() / "thumbnails", None
    if body.project:
        p = proj(body.project)
        out_dir = p.dir / "thumbnails"
        if body.background:
            m = next((m for m in p.meta().media if m.id == body.background), None)
            if not m:
                raise HTTPException(404, "That picture is not in this video.")
            bg = p.dir / m.file
    face = next((f for f in ch.folder().glob("face.*") if f.suffix.lower() in IMAGE), None) if body.face else None
    try:
        made = brand.thumbnails(ch, body.words, out_dir, highlight=body.highlight, series=body.series, face=face, background=bg, episode=body.episode)
    except Exception as e:
        raise HTTPException(500, f"The thumbnails could not be drawn: {e}")
    if body.project:
        urls = [f"/media/{body.project}/thumbnails/{f.name}" for f in made]
    else:
        urls = [f"/api/channels/{ch.id}/files/thumbnails/{f.name}" for f in made]
    return {"thumbnails": urls, "notes": brand.thumbnail_notes(body.words, body.highlight)}

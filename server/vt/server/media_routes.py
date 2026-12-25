"""The media bin: pictures, GIFs and clips a person adds to a project (Studio API)."""
from __future__ import annotations

import re
import shutil
import tempfile
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from ..util import now_iso, write_json
from .core import changed, edit_scenes, jobs, media_view, proj

router = APIRouter()


@router.get("/api/projects/{pid}/media")
def list_media(pid: str) -> list[dict]:
    p = proj(pid)
    return [media_view(p, m) for m in p.meta().media]


@router.post("/api/projects/{pid}/media")
async def upload_media(pid: str, file: UploadFile = File(...), caption: str = Form(""), tags: str = Form("")) -> dict:
    from ..director import media as M

    p = proj(pid)
    suffix = Path(file.filename or "x.jpg").suffix.lower()
    if suffix not in M.ALL_EXT:
        raise HTTPException(400, f"unsupported file type '{suffix}'. Use a picture, a GIF or a video clip.")
    tmp = Path(tempfile.mkdtemp(prefix="vt-tmp-")) / f"{re.sub(r'[^A-Za-z0-9._-]', '_', Path(file.filename or 'media').stem)}{suffix}"
    with tmp.open("wb") as f:
        shutil.copyfileobj(file.file, f)
    try:
        item = await run_in_threadpool(M.add_media, p, tmp, caption=caption.strip()[:80], tags=[t.strip() for t in tags.split(",") if t.strip()][:8])
    except M.MediaError as e:
        raise HTTPException(422, str(e))
    finally:
        shutil.rmtree(tmp.parent, ignore_errors=True)
    changed(p.id)
    return media_view(p, item)


@router.post("/api/projects/{pid}/slides")
async def upload_slides(pid: str, file: UploadFile = File(...)) -> dict:
    """A deck (PDF or PowerPoint): one picture per slide, shown when it is talked about (vt/deck.py)."""
    from .. import deck

    p = proj(pid)
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in deck.EXT:
        raise HTTPException(400, "Add the slides as a PDF or a PowerPoint file.")
    tmp = Path(tempfile.mkdtemp(prefix="vt-tmp-")) / f"{re.sub(r'[^A-Za-z0-9._-]', '_', Path(file.filename).stem) or 'slides'}{suffix}"
    try:
        with tmp.open("wb") as f:
            shutil.copyfileobj(file.file, f)
        items = await run_in_threadpool(deck.attach, p, tmp)
    except deck.DeckError as e:
        raise HTTPException(422, str(e))
    finally:
        shutil.rmtree(tmp.parent, ignore_errors=True)
    changed(p.id)
    return {"slides": [media_view(p, i) for i in items], "timed": bool(deck.sections(p))}


class MediaPatch(BaseModel):
    caption: Optional[str] = None
    tags: Optional[list[str]] = None
    fx: Optional[float] = None
    fy: Optional[float] = None
    taken: Optional[str] = Field(default=None, max_length=20)
    place: Optional[str] = Field(default=None, max_length=60)


@router.patch("/api/projects/{pid}/media/{mid}")
def patch_media(pid: str, mid: str, body: MediaPatch) -> dict:
    p = proj(pid)
    m = edit_media(p, mid, body)
    changed(p.id)
    return media_view(p, m)


def edit_media(p, mid: str, body: MediaPatch):
    """Change what is known about one picture: also used for the pictures of a series (channel_routes)."""
    meta = p.meta()
    m = next((x for x in meta.media if x.id == mid), None)
    if not m:
        raise HTTPException(404, "no such media")
    if body.caption is not None:
        m.caption = body.caption.strip()[:80]
    if body.tags is not None:
        m.tags = [t.strip() for t in body.tags if t.strip()][:8]
    if body.fx is not None:
        m.fx = max(0.0, min(1.0, body.fx))
    if body.fy is not None:
        m.fy = max(0.0, min(1.0, body.fy))
    if body.taken is not None:
        m.taken = body.taken.strip()
    if body.place is not None:
        m.place = body.place.strip()
    p.save_meta(meta)
    return m


@router.post("/api/projects/{pid}/media/describe")
def describe_media(pid: str, all: bool = False) -> dict:
    """The vision model writes a caption and tags for media that have none (or all of them). Runs as a job."""
    from ..ai import media_tags

    p = proj(pid)

    def work(cb):
        res = media_tags.describe_project(p, lambda s, f, m: cb("media", f, m), only_missing=not all)
        changed(pid)
        return res
    return jobs.submit("media", pid, "Describe the pictures", work, when_busy="reuse").public()


@router.post("/api/projects/{pid}/aroll/apply")
def apply_aroll(pid: str, on: bool = True) -> dict:
    """Show the speaker (A-roll) on every scene where nothing better illustrates the words (the opening always), or put the graphics back with on=false. One undo step in the editor."""
    from .. import aroll as AR

    p = proj(pid)
    item = next((m for m in p.meta().media if m.id == "aroll" and m.role == "a_roll"), None)
    if item is None:
        raise HTTPException(409, "this project has no speaker's picture: make it from a video")
    beats, aspect = p.beats(), p.meta().aspect

    def fn(sf):
        sf = sf.model_copy(deep=True)
        if on:
            AR.apply_speaker(sf, p, beats, aspect, item)
        else:
            for sc in sf.scenes:
                if sc.backdrop and sc.backdrop.media == "aroll":
                    sc.backdrop = None
                    sc.archetype = None
        return sf
    sf = edit_scenes(p, fn)
    return {"scenes": sum(1 for s in sf.scenes if s.backdrop and s.backdrop.media == "aroll")}


@router.post("/api/projects/{pid}/media/{mid}/cutout")
def cutout_media(pid: str, mid: str) -> dict:
    """Remove the background of a picture in the media bin: a new picture '<id>-cutout' with a transparent background is added (the original stays). A job: the first use downloads a 180 MB model."""
    from .. import cutout as CO
    from ..director import media as M

    p = proj(pid)
    item = next((m for m in p.meta().media if m.id == mid), None)
    if not item:
        raise HTTPException(404, "no such media")
    if item.kind != "image":
        raise HTTPException(422, {"errors": ["background removal works on pictures (a video would need a mask for every frame)"]})
    if not CO.available():
        raise HTTPException(422, {"errors": ["background removal needs onnxruntime (pip install onnxruntime)"]})

    def work(cb):
        tmp = Path(tempfile.mkdtemp(prefix="vt-tmp-"))
        try:
            CO.ensure_model(lambda f, m: cb("cutout", 0.05 + 0.5 * f, m))
            cb("cutout", 0.6, "Finding the subject")
            out = tmp / f"{mid[:30]}-cutout.png"
            info = CO.cut_out(p.dir / item.file, out)
            if info["kept"] < 0.005:
                raise RuntimeError("no clear subject was found in this picture")
            new = M.add_media(p, out, caption=(item.caption + " (cutout)").strip()[:80], tags=item.tags, source="cutout", credit=item.credit, licence=item.licence)
            changed(pid)
            return {"id": new.id, **info}
        except CO.CutoutError as e:
            raise RuntimeError(str(e))
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
    return jobs.submit("cutout", pid, "Remove the background", work, when_busy="queue").public()


@router.delete("/api/projects/{pid}/media/{mid}")
def delete_media(pid: str, mid: str) -> dict:
    from ..director import media as M

    from .. import layers as L

    p = proj(pid)
    if any(c.get("media") == mid for c in L.load(p)["clips"]):
        raise HTTPException(409, "this file is used in the layers: remove those clips first")
    if not M.remove_media(p, mid):
        raise HTTPException(404, "no such media")
    sf = p.scenes()
    if sf and any((s.backdrop and s.backdrop.media == mid) or any(getattr(e, "media", None) == mid for e in s.elements) for s in sf.scenes):
        write_json(p.dir / "plan_notice.json", {"at": now_iso(), "planner": sf.planner, "message": f"The picture '{mid}' was removed but a scene still uses it. Press Auto-design to plan again."})
    changed(p.id)
    return {"ok": True}

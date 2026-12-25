"""New projects: from a recording, a script or a link; checking a file first; the voices a script can be read in; the scene types and use cases a project can have (Studio API)."""
from __future__ import annotations

import asyncio
import json
import os
import re
import shutil
import tempfile
import time
from pathlib import Path
from typing import Any, Optional

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, ValidationError

from ..compose import FORMATS
from ..project import Project
from ..schema import ProjectMeta
from ..util import write_json
from . import autopilot
from .core import changed, jobs, project_summary

router = APIRouter()


@router.get("/api/projects")
def list_projects() -> list[dict]:
    out = [project_summary(p) for p in Project.list_all()]
    out.sort(key=lambda d: d.get("created_at", ""), reverse=True)
    return out


def _inspect(path: Path) -> dict:
    """The recording's mode (talking_head / video / audio); never fails the upload."""
    from ..source_inspect import inspect_source

    try:
        return inspect_source(path)
    except Exception:
        return {"mode": "audio" if path.suffix.lower() not in (".mp4", ".mov", ".mkv", ".webm") else "video"}


@router.post("/api/inspect")
async def inspect_upload(file: Optional[UploadFile] = File(None), file_upload: str = Form("")) -> dict:
    """Look at a recording before a project is made: is it a talking head, a video, or only audio? (for the New flow)
    The file comes in the request, or as a finished chunked upload (`file_upload`, vt/server/uploads.py), which stays for the project."""
    if file_upload:
        from .uploads import path_of

        src, name = path_of(file_upload)
        tmp = Path(tempfile.mkdtemp(prefix="vt-tmp-")) / f"inspect{Path(name).suffix.lower() or '.webm'}"
        try:
            os.link(src, tmp)                                    # same file, no copy (a 1 GB video); a copy where links are not allowed
        except OSError:
            shutil.copyfile(src, tmp)
        try:
            return await asyncio.to_thread(_inspect, tmp)
        finally:
            shutil.rmtree(tmp.parent, ignore_errors=True)
    if file is None:
        raise HTTPException(400, "No file was sent.")
    suffix = Path(file.filename or "rec.webm").suffix.lower() or ".webm"
    tmp = Path(tempfile.mkdtemp(prefix="vt-tmp-")) / f"inspect{suffix}"
    try:
        with tmp.open("wb") as out:
            shutil.copyfileobj(file.file, out)
        return await asyncio.to_thread(_inspect, tmp)
    finally:
        shutil.rmtree(tmp.parent, ignore_errors=True)


@router.post("/api/projects")
async def create_project(audio: Optional[UploadFile] = File(None), audio_upload: str = Form(""), title: str = Form(""), language: str = Form("en"),
                         aspect: str = Form("9:16"), theme: str = Form("paper"), pace: str = Form("normal"),
                         options: str = Form("{}"), start: Optional[str] = Form(None), usecase: str = Form("auto"), kind: str = Form("explainer"),
                         subtitles: Optional[UploadFile] = File(None), read_script: str = Form("")) -> dict:
    # NOTE: an omitted boolean form field arrives as False in recent FastAPI versions, so parse explicitly (default: start)
    start_now = start is None or start.strip().lower() in ("1", "true", "yes", "on")
    if aspect not in FORMATS:
        raise HTTPException(400, "aspect must be 9:16, 1:1 or 16:9")
    _check_kind(kind)
    try:
        opts = json.loads(options or "{}")
    except json.JSONDecodeError:
        raise HTTPException(400, "options must be JSON")
    allowed = {".wav", ".mp3", ".m4a", ".webm", ".ogg", ".opus", ".flac", ".aac", ".mp4", ".mov", ".mkv"}
    if audio_upload:                                             # sent before in chunks (vt/server/uploads.py)
        from .uploads import path_of, take

        filename = path_of(audio_upload)[1]
        if (Path(filename).suffix.lower() or ".webm") not in allowed:
            raise HTTPException(400, f"unsupported audio type '{Path(filename).suffix.lower()}'")
        tmp = take(audio_upload)[0]
    elif audio is not None:
        filename = audio.filename or ""
        suffix = Path(filename or "rec.webm").suffix.lower() or ".webm"
        if suffix not in allowed:
            raise HTTPException(400, f"unsupported audio type '{suffix}'")
        tmp = Path(tempfile.mkdtemp(prefix="vt-tmp-")) / f"upload{suffix}"
        with tmp.open("wb") as f:
            shutil.copyfileobj(audio.file, f)
    else:
        raise HTTPException(400, "No recording was sent.")
    try:
        sub = None
        if subtitles is not None and subtitles.filename:          # refuse bad subtitles before making a project or starting its job
            from ..ingest import read_subtitles

            sub = tmp.parent / ("subtitles" + (Path(subtitles.filename).suffix.lower() or ".srt"))
            with sub.open("wb") as f:
                shutil.copyfileobj(subtitles.file, f)
            read_subtitles(sub, language)
        name = title.strip() or (Path(filename).stem if filename and not filename.startswith("recording.") else f"Recording {time.strftime('%d %b %Y')}")
        p = Project.create(name, tmp, language=language, aspect=aspect, theme=theme, pace=pace,
                           options=ProjectMeta(id="x", options=opts).options.model_dump() if opts else None)
        info = _inspect(tmp)
        write_json(p.dir / "source.json", info)
        from ..source_inspect import default_recording_edit

        mode = default_recording_edit(info, p.meta().options.recording_edit)
        if mode != p.meta().options.recording_edit:               # a screen recording starts protected: its picture and pauses kept, captions added
            m = p.meta()
            m.options.recording_edit = mode
            p.save_meta(m)
        if sub is not None:                                     # the person's own timing replaces speech recognition
            from ..ingest import attach_subtitles

            attach_subtitles(p, sub, language)
        elif read_script.strip():                                # the script the person read: the captions use its words (vt/stages/script_align.py)
            from ..stages.script_align import attach

            attach(p, read_script)
    except ValidationError as e:
        raise HTTPException(422, str(e))
    except ValueError as e:
        raise HTTPException(400, str(e))
    finally:
        shutil.rmtree(tmp.parent, ignore_errors=True)
    if not title.strip():
        p.update_meta(auto_title=True)
    p = _set_usecase(p, usecase)
    _set_kind(p, kind)
    job = autopilot.start_pipeline(p, None, False) if start_now else None
    return {"project": project_summary(p), "job": job.public() if job else None}


class ScriptBody(BaseModel):
    title: str = "Untitled"
    script: str
    language: str = "auto"
    engine: str = "auto"
    voice: str = "en-US-AndrewNeural"
    rate: float = 1.0
    aspect: str = "9:16"
    theme: str = "paper"
    pace: str = "normal"
    options: dict[str, Any] = {}
    start: bool = True
    usecase: str = "auto"
    kind: str = "explainer"


class LinkBody(BaseModel):
    url: str
    title: str = ""
    language: str = "en"
    aspect: str = "9:16"
    theme: str = "paper"
    pace: str = "normal"
    options: dict[str, Any] = {}
    start: bool = True
    usecase: str = "auto"
    kind: str = "explainer"
    want_video: Optional[bool] = None


@router.post("/api/projects/from-link")
def create_from_link(body: LinkBody) -> dict:
    """A video from a link (YouTube or a direct audio/video file): download the audio and the subtitles, then the usual pipeline.
    Returns the download job; its result names the new project when it finishes."""
    from .. import ingest

    _check_kind(body.kind)

    if body.aspect not in FORMATS:
        raise HTTPException(400, "aspect must be 9:16, 1:1 or 16:9")
    try:
        url = ingest.check_url(body.url)
        opts = ProjectMeta(id="x", options=body.options).options.model_dump() if body.options else None
    except ingest.IngestError as e:
        raise HTTPException(400, str(e))
    except ValidationError as e:
        raise HTTPException(422, str(e))

    def work(cb):
        want_vid = body.want_video if body.want_video is not None else (body.options.get("aroll", "auto") != "off")
        p = ingest.create_project(url, language=body.language, title=body.title, use_subs=body.options.get("use_subtitles", "auto"),
                                  want_video=want_vid,
                                  progress=lambda f, m: cb("download", f, m), aspect=body.aspect, theme=body.theme, pace=body.pace, options=opts)
        _set_usecase(p, body.usecase)
        _set_kind(p, body.kind)
        if body.start:
            autopilot.start_pipeline(p, None, False)
        changed(p.id)
        return {"project": p.id}
    return jobs.submit("import", None, "Download from link", work).public()


@router.get("/api/voices")
def voices() -> list[dict]:
    from .. import tts

    return tts.voice_choices()


class TalkIn(BaseModel):
    talk: str = Field(max_length=200_000)
    length: str = "long"
    language: Optional[str] = None


@router.post("/api/script/from-talk")
def script_from_talk(body: TalkIn) -> dict:
    """A talk rewritten as a script for social media, for the person to read and change; nothing is made from it."""
    from ..ai import AIUnavailable
    from ..script.from_talk import rewrite

    try:
        return rewrite(body.talk, length=body.length, language=body.language or None)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    except AIUnavailable as e:
        raise HTTPException(503, f"The AI could not rewrite it: {e}") from e


@router.post("/api/projects/from-script")
def create_from_script(body: ScriptBody) -> dict:
    """Typed script -> spoken voice -> the usual pipeline."""
    from .. import tts
    from ..deck import spoken

    if body.aspect not in FORMATS:
        raise HTTPException(400, "aspect must be 9:16, 1:1 or 16:9")
    _check_kind(body.kind)
    if not body.script.strip():
        raise HTTPException(400, "Write or paste the script first.")
    if len(tts.clean(body.script)) > tts.MAX_CHARS:
        raise HTTPException(400, f"The script is too long. Keep it under {tts.MAX_CHARS} characters.")
    if body.engine not in {e["id"] for e in tts.ENGINES} | {'auto'}:
        raise HTTPException(400, "unknown voice engine")
    if body.language == "auto":                   # decided by the letters; the voice follows the language when it was left at the other language's default
        from .. import langdetect

        body.language = langdetect.from_text(body.script, default="en")
        eng = next(e for e in tts.voice_choices() if e["id"] == body.engine)
        if not any(v["id"] == body.voice and v["lang"].startswith(body.language) for v in eng["voices"]):
            body.voice = next((v["id"] for v in eng["voices"] if v["lang"].startswith(body.language)), body.voice)
    try:
        first = re.split(r"[.?!।\n]", spoken(body.script).strip(), maxsplit=1)[0].split()
        p = Project.create_from_script(body.title.strip() or " ".join(first[:6]) or "Untitled", body.script, voice_engine=body.engine, voice=body.voice, rate=max(0.6, min(1.5, body.rate)),
                                       language=body.language, aspect=body.aspect, theme=body.theme, pace=body.pace,
                                       options=ProjectMeta(id="x", options=body.options).options.model_dump() if body.options else None)
    except ValidationError as e:
        raise HTTPException(422, str(e))
    if not body.title.strip():
        p.update_meta(auto_title=True)
    p = _set_usecase(p, body.usecase)
    _set_kind(p, body.kind)
    job = autopilot.start_pipeline(p, None, False) if body.start else None
    return {"project": project_summary(p), "job": job.public() if job else None}


@router.post("/api/voices/preview")
def voice_preview(body: ScriptBody) -> FileResponse:
    """A short spoken sample so the user can pick a voice before making the video."""
    from .. import tts

    sample = (tts.clean(body.script) or "আমি এই ভিডিওটা বলব।")[:140]
    out = Path(tempfile.mkdtemp(prefix="vt-tmp-")) / "preview.wav"
    try:
        tts.synthesize(sample, out, engine=body.engine, voice=body.voice, rate=max(0.6, min(1.5, body.rate)))
    except tts.TTSError as e:
        raise HTTPException(502, str(e))
    return FileResponse(out, media_type="audio/wav")


KINDS = ("auto", "explainer", "infographic", "stick", "cartoon", "story", "emoji", "mixed", "reel")


def _check_kind(kind: str) -> None:
    if kind not in KINDS:
        raise HTTPException(400, f"kind must be one of {', '.join(KINDS)}")


def _set_kind(p: Project, kind: str) -> None:
    """The video kind, as the gallery names it. Story and Reel are looks (their own engines), the others a Video Script kind; the editor sends
    story and reel as options.look, and a kind of story or reel sent here means the same (style films 2026-12-06: they were silently dropped,
    and both films came out as explainers)."""
    from ..script import service

    _check_kind(kind)
    if kind in ("story", "reel"):
        meta = p.meta()
        if meta.options.look == "classic" and meta.options.recording_edit in ("auto", None, ""):
            p.update_meta(options=meta.options.model_copy(update={"look": kind}))
    elif kind not in ("auto", "explainer"):
        service.set_script_kind(p, kind)


def _set_usecase(p: Project, usecase: str) -> Project:
    from ..director.profiles import USECASES

    if usecase not in USECASES:
        raise HTTPException(400, f"use case must be one of {USECASES}")
    if usecase != "auto":
        p.update_meta(usecase=usecase)
    return p


@router.get("/api/scene-types")
def scene_types() -> list[dict]:
    from ..director.plan import ARCHETYPE_LABELS

    return [{"id": k, "label": v} for k, v in ARCHETYPE_LABELS.items()]


@router.get("/api/usecases")
def usecases() -> list[dict]:
    """The kinds of video the director knows (product, story, discussion, education...), for the picker."""
    from ..director import profiles

    return [{"id": "auto", "label": "Auto", "about": "Decided from what is said."}] + profiles.listing()

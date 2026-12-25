"""The voice track: cutting, trimming, splitting, muting and restoring parts of the recording (Studio API)."""
from __future__ import annotations

import threading
import tempfile
from pathlib import Path

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ..pipeline import Pipeline
from ..project import Project
from ..util import read_json, write_json
from .core import changed, compose_all_now, media_view, proj

router = APIRouter()


class RangeBody(BaseModel):
    start: float
    end: float
    on: bool = True
    db: float = 0.0


class TimeBody(BaseModel):
    t: float


class AudioRestoreBody(BaseModel):
    index: int
    side: str = "all"
    amount: float = 0.0


_AUDIO_LOCKS: dict[str, "threading.Lock"] = {}


def _audio_lock(pid: str):
    import threading

    return _AUDIO_LOCKS.setdefault(pid, threading.Lock())


def _audio_apply(p: Project, pid: str, rerun: bool = True) -> dict:
    from .. import audio_edit as AE

    if rerun:
        old_cuts, old_plan = p.cuts(), p.scenes()
        pl = Pipeline(p)
        pl.stage_cuts()
        if old_plan and old_cuts:
            from ..editor_timing import retime_manual
            remapped, clock = retime_manual(old_plan, old_cuts, p.cuts(), read_json(p.dir / "editor_clock.json", {}) or {})
            p.save_scenes(remapped)
            write_json(p.dir / "editor_clock.json", clock)
        pl.stage_aroll()
        pl.stage_words()
        pl.stage_plan()
        compose_all_now(p)
    changed(pid)
    return AE.view(p)


def _audio_edit(pid: str, fn, rerun: bool = True) -> dict:
    from .. import audio_edit as AE

    p = proj(pid)
    if not p.cuts_path.exists():
        raise HTTPException(409, "process the audio first")
    with _audio_lock(pid):                         # one voice edit at a time per project (each re-cuts the audio and rewrites the plan)
        try:
            new = fn(AE.load(p), p.cuts())
        except ValueError as e:
            raise HTTPException(422, {"errors": [str(e)]})
        AE.save(p, new)
        return _audio_apply(p, pid, rerun)


@router.get("/api/projects/{pid}/audio")
def get_audio(pid: str) -> dict:
    from .. import audio_edit as AE

    p = proj(pid)
    if not p.cuts_path.exists():
        raise HTTPException(409, "process the audio first")
    return AE.view(p)


@router.post("/api/projects/{pid}/audio/extract")
def extract_voice_clip(pid: str, body: RangeBody) -> dict:
    """Make the selected source audio available as an independently editable sound clip."""
    import soundfile as soundfile
    from ..director.media import add_sound
    from ..audio_edit import src_ranges
    import numpy as np
    p = proj(pid)
    if not 0 <= body.start < body.end <= p.cuts().output_duration:
        raise HTTPException(422, "Choose a range inside the video")
    # Read original audio, so a previously muted selection can still be extracted.
    with soundfile.SoundFile(p.master) as src:
        parts = []
        for start, end in src_ranges(p.cuts(), body.start, body.end):
            src.seek(round(start * src.samplerate))
            parts.append(src.read(round((end-start)*src.samplerate), dtype="float32", always_2d=True))
        rate = src.samplerate
    with tempfile.TemporaryDirectory(prefix="vt-tmp-") as temp:
        wav = Path(temp) / "selected-audio.wav"
        soundfile.write(wav, np.concatenate(parts), rate, subtype="PCM_16")
        item = add_sound(p, wav, caption=f"Audio {body.start:.3f}–{body.end:.3f}s", source="timeline")
    changed(pid)
    return media_view(p, item)


@router.post("/api/projects/{pid}/audio/cut")
def audio_cut(pid: str, body: RangeBody) -> dict:
    """Ripple delete: remove what plays between two output times (the rest closes up; words and scenes follow)."""
    from .. import audio_edit as AE

    return _audio_edit(pid, lambda e, c: AE.add_cut(e, c, body.start, body.end))


@router.post("/api/projects/{pid}/audio/mute")
def audio_mute(pid: str, body: RangeBody) -> dict:
    from .. import audio_edit as AE

    return _audio_edit(pid, lambda e, c: AE.set_mute(e, c, body.start, body.end, body.on))


@router.post("/api/projects/{pid}/audio/gain")
def audio_gain(pid: str, body: RangeBody) -> dict:
    from .. import audio_edit as AE

    return _audio_edit(pid, lambda e, c: AE.set_gain(e, c, body.start, body.end, body.db))


@router.post("/api/projects/{pid}/audio/split")
def audio_split(pid: str, body: TimeBody) -> dict:
    from .. import audio_edit as AE

    return _audio_edit(pid, lambda e, c: AE.add_split(e, c, body.t), rerun=False)


@router.post("/api/projects/{pid}/audio/restore")
def audio_restore(pid: str, body: AudioRestoreBody) -> dict:
    """Bring back a cut, or part of it (dragging a trimmed edge outward)."""
    from .. import audio_edit as AE

    return _audio_edit(pid, lambda e, c: AE.restore(e, body.index, body.side, body.amount))


@router.post("/api/projects/{pid}/audio/undo")
def audio_undo(pid: str) -> dict:
    from .. import audio_edit as AE

    p = proj(pid)
    with _audio_lock(pid):
        if not AE.undo(p):
            raise HTTPException(409, "nothing to undo")
        return _audio_apply(p, pid)


@router.post("/api/projects/{pid}/audio/redo")
def audio_redo(pid: str) -> dict:
    from .. import audio_edit as AE

    p = proj(pid)
    with _audio_lock(pid):
        if not AE.redo(p):
            raise HTTPException(409, "nothing to redo")
        return _audio_apply(p, pid)


class GlossaryBody(BaseModel):
    term: str
    replacement: str


@router.post("/api/projects/{pid}/glossary")
def add_glossary(pid: str, body: GlossaryBody) -> dict:
    p = proj(pid)
    g = read_json(p.glossary_path, {}) or {}
    g[body.term.strip()] = body.replacement.strip()
    write_json(p.glossary_path, g)
    Pipeline(p).stage_words()
    Pipeline(p).stage_plan()
    compose_all_now(p)
    changed(pid)
    return {"glossary": p.glossary()}

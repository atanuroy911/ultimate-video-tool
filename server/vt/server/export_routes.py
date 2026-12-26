"""Export and publishing: rendering the video, the publishing kit, the list of exports with their checks, opening the folder (Studio API)."""
from __future__ import annotations

import os
import sys
import time
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from ..compose import FORMATS
from ..pipeline import export
from ..util import read_json
from .core import as_director, changed, jobs, proj

router = APIRouter()


class ExportBody(BaseModel):
    aspects: list[str] = ["9:16"]
    quality: str = "looks"
    gpu: bool = True
    music: Optional[str] = "project"
    music_volume: Optional[float] = None
    duck: Optional[bool] = None
    duck_amount: Optional[float] = None
    duck_release: Optional[float] = None
    target_lufs: Optional[float] = None
    music_fade_in: Optional[float] = None
    music_fade_out: Optional[float] = None
    sfx: Optional[bool] = None
    sfx_level: Optional[str] = None
    fps: int = 30
    short_side: Optional[int] = None  # 720 -> downscale to 720p
    captions: bool = True
    clean_voice: bool = False             # noise reduction, presence and level evening on the voice


@router.get("/api/projects/{pid}/drawn-shapes")
def drawn_shapes(pid: str) -> dict:
    """{shape: how many drawn scenes have no drawing of their own for it}, for the line on the Export page."""
    from .. import shots

    p = proj(pid)
    return {a: len(shots.without_shape(p, a)) for a in FORMATS}


class ShapesBody(BaseModel):
    aspects: list[str]


@router.post("/api/projects/{pid}/drawn-shapes")
def draw_shapes(pid: str, body: ShapesBody) -> dict:
    """Have the video's director draw its drawn scenes for these shapes too. Runs as a job; the export of that shape then uses them."""
    from ..direction import shapes

    p = proj(pid)
    if not p.scenes():
        raise HTTPException(409, "no plan yet")
    todo = [a for a in dict.fromkeys(body.aspects) if a in FORMATS]
    if not todo or len(todo) != len(set(body.aspects)):
        raise HTTPException(400, "aspects must be 9:16, 1:1 or 16:9")
    if jobs.active_for(pid, ("pipeline", "export", "director")):
        raise HTTPException(409, "This video is being worked on. Try again when that is finished.")
    try:
        shapes.director(p)
    except shapes.NoDirector as e:
        raise HTTPException(409, str(e)) from e

    def work(cb):
        out = {}
        for i, a in enumerate(todo):
            out[a] = shapes.draw(p, a, lambda f, m, i=i: cb("shapes", (i + f) / len(todo), m))
        changed(pid, by="director")
        left = sum(len(x["left"]) for x in out.values())
        if left:
            why = next((x["reason"] for x in out.values() if x["left"] and x["reason"]), "")
            raise RuntimeError(f"{left} of the scenes could not be drawn for the new shape{': ' + why if why else ''}. What was finished is kept; press the button again for the rest.")
        return out
    return jobs.submit("shapes", pid, "Draw the scenes for another shape", as_director(pid, work), when_busy="reuse").public()


@router.post("/api/projects/{pid}/export")
def start_export(pid: str, body: ExportBody) -> dict:
    p = proj(pid)
    if not p.scenes():
        raise HTTPException(409, "no plan yet")
    if body.quality not in ("draft", "looks", "delivery"):
        raise HTTPException(400, "quality must be draft, looks or delivery")
    for a in body.aspects:
        if a not in FORMATS:
            raise HTTPException(400, f"bad aspect {a}")
    if body.sfx_level is not None and body.sfx_level not in ("off", "subtle", "normal", "rich"):
        raise HTTPException(400, "sfx_level must be off, subtle, normal or rich")
    if any(v is not None for v in (body.music_volume, body.duck, body.duck_amount, body.duck_release, body.target_lufs, body.music_fade_in, body.music_fade_out, body.sfx, body.sfx_level)):
        m = p.meta()
        if body.duck is not None:
            m.options.duck = body.duck
        if body.target_lufs is not None:
            m.options.target_lufs = max(-23.0, min(-9.0, body.target_lufs))
        if body.music_fade_in is not None:
            m.options.music_fade_in = max(0.0, min(6.0, body.music_fade_in))
        if body.music_fade_out is not None:
            m.options.music_fade_out = max(0.0, min(8.0, body.music_fade_out))
        if body.duck_amount is not None:
            m.options.duck_amount = max(0.0, min(1.0, body.duck_amount))
        if body.duck_release is not None:
            m.options.duck_release = max(0.05, min(2.0, body.duck_release))
        if body.music_volume is not None:
            m.options.music_volume = max(0.0, min(1.0, body.music_volume))
        if body.sfx is not None:
            m.options.sfx = body.sfx
        if body.sfx_level is not None:
            m.options.sfx_level = body.sfx_level  # type: ignore[assignment]
            m.options.sfx = body.sfx_level != "off"
        p.save_meta(m)

    def work(cb):
        results = []
        n = len(body.aspects)
        for i, a in enumerate(body.aspects):
            def sub(stage, frac, msg="", i=i):
                base = {"compose": 0.0, "render": 0.02, "mux": 0.95}.get(stage, 0.0)
                span = {"compose": 0.02, "render": 0.93, "mux": 0.05}.get(stage, 0.0)
                cb(stage, (i + base + span * frac) / n, f"{a} {msg}")
            music = None if body.music == "none" else ("__project__" if body.music in (None, "project") else body.music)
            r = export(p, a, quality=body.quality, gpu=body.gpu, music=music, fps=body.fps if body.fps in (24, 30, 60) else 30,
                       short_side=body.short_side if body.short_side in (480, 720, 1080) else None,
                       captions=body.captions, clean_voice=body.clean_voice, progress=sub)
            r["aspect"] = a
            r["url"] = f"/media/{pid}/exports/{Path(r['video']).name}"
            results.append(r)
        changed(pid)
        return results
    return jobs.submit("export", pid, f"Export {p.meta().title}", work, when_busy="refuse").public()


@router.post("/api/projects/{pid}/publish")
def make_publish_kit(pid: str, cover: bool = True) -> dict:
    """Title, description, hashtags and a cover image for social uploads. Runs as a job."""
    from ..ai import publish

    p = proj(pid)
    if not p.scenes():
        raise HTTPException(409, "Plan the video first.")

    def work(cb):
        kit = publish.build_kit(p, lambda s, f, m: cb("publish", f, m), cover=cover)
        changed(pid)
        return kit
    return jobs.submit("publish", pid, "Write the publishing text", work, when_busy="reuse").public()


@router.get("/api/projects/{pid}/publish")
def get_publish_kit(pid: str) -> dict:
    p = proj(pid)
    kit = read_json(p.dir / "publish.json", None)
    if kit and kit.get("cover") and (p.dir / "exports" / kit["cover"]).exists():
        kit["cover_url"] = f"/media/{pid}/exports/{kit['cover']}?v={int((p.dir / 'exports' / kit['cover']).stat().st_mtime)}"
    return {"kit": kit}


@router.get("/api/projects/{pid}/exports")
def list_exports(pid: str) -> list[dict]:
    p = proj(pid)
    out = []
    if p.exports_dir.exists():
        for f in sorted(p.exports_dir.glob("*.mp4"), key=lambda x: x.stat().st_mtime, reverse=True):
            if f.name.startswith('.'):continue
            out.append({"name": f.name, "size": f.stat().st_size, "url": f"/media/{pid}/exports/{f.name}",
                        "srt": f"/media/{pid}/exports/{f.stem}.srt" if f.with_suffix(".srt").exists() else None, "vtt": f"/media/{pid}/exports/{f.stem}.vtt" if f.with_suffix(".vtt").exists() else None,
                        "credits": f.with_suffix(".credits.txt").read_text("utf-8") if f.with_suffix(".credits.txt").exists() else "",
                        "modified": time.strftime("%Y-%m-%d %H:%M", time.localtime(f.stat().st_mtime)), "path": str(f),
                        "retention": _retention_summary(f), "judges": _judges_summary(f),
                        "acceleration": read_json(f.with_suffix('.acceleration.json'),None),
                        "acceleration_url": f"/media/{pid}/exports/{f.stem}.acceleration.json" if f.with_suffix('.acceleration.json').exists() else None})
    return out


def _judges_summary(f: Path):
    from .review_routes import judges_summary

    return judges_summary(f)


def _retention_summary(f: Path):
    from .. import retention as RT

    card = RT.load(f.with_suffix(".retention.json"))
    return {"risk": card["risk"], "score": card["score"], "verdict": RT.verdict(card), "worst": card["worst"], "hook_s": card["hook_s"], "longest_gap_s": card["longest_gap_s"],
            "empty_longest_s": card["empty_longest_s"], "targets": card["targets"], "note": card["note"]} if card else None


@router.post("/api/projects/{pid}/retention")
def check_retention(pid: str, name: Optional[str] = None) -> dict:
    """Score a finished export (the newest, or `name`) for retention: hook time, change gaps, empty stretches, dead air, reading speed. Takes a few seconds."""
    from .. import retention as RT

    p = proj(pid)
    files = sorted(p.exports_dir.glob("*.mp4"), key=lambda x: x.stat().st_mtime, reverse=True) if p.exports_dir.exists() else []
    f = next((x for x in files if name is None or x.name == name), None)
    if f is None:
        raise HTTPException(409, "export the video first")
    aspect = next((a for a, v in FORMATS.items() if f"-{v['tag']}-" in f.name), p.meta().aspect)
    comp = read_json(p.comp_dir / FORMATS[aspect]["tag"] / "data.json")
    card = RT.scorecard(f, aspect, comp, p.cut_audio if p.cut_audio.exists() else None)
    RT.save(f.with_suffix(".retention.json"), card)
    return {**card, "verdict": RT.verdict(card), "file": f.name}


@router.post("/api/projects/{pid}/open-folder")
def open_folder(pid: str, request: Request) -> dict:
    """Open the exports folder, but only on the computer the person is sitting at. A request from another computer would pop a window open on this
    server's screen: it is answered with the folder's path instead (`opened` False) and the app says where the files are."""
    p = proj(pid)
    p.exports_dir.mkdir(parents=True, exist_ok=True)
    here = (request.client.host if request.client else "") in ("127.0.0.1", "::1", "localhost")
    if here:
        if sys.platform == "win32":
            os.startfile(str(p.exports_dir))  # type: ignore[attr-defined]
        elif sys.platform == "darwin":
            os.system(f'open "{p.exports_dir}"')
        else:
            os.system(f'xdg-open "{p.exports_dir}"')
    return {"path": str(p.exports_dir), "opened": here}

"""One project: read it, change it, duplicate it, delete it, run its pipeline (Studio API)."""
from __future__ import annotations

import os
import shutil
import time
from pathlib import Path
from typing import Any, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, ValidationError

from .. import paths
from ..compose import FORMATS
from ..pipeline import ORDER
from ..project import Project, load_theme
from ..util import now_iso, read_json, write_json
from . import core
from . import autopilot
from .core import changed, compose_all_now, jobs, load_settings, proj, project_summary

router = APIRouter()


@router.get("/api/projects/{pid}")
def get_project(pid: str) -> dict:
    return project_summary(proj(pid))


class MetaPatch(BaseModel):
    usecase: Optional[str] = None
    title: Optional[str] = None
    aspect: Optional[str] = None
    theme: Optional[str] = None
    pace: Optional[str] = None
    options: Optional[dict[str, Any]] = None
    colours: Optional[dict[str, Any]] = None       # this video's own colours over its style ({} puts the style's back)


@router.patch("/api/projects/{pid}")
def patch_project(pid: str, body: MetaPatch) -> dict:
    p = proj(pid)
    m = p.meta()
    rerun_from = None
    if body.title is not None:
        m.title = body.title.strip() or m.title
        m.auto_title = False
    if body.aspect is not None:
        if body.aspect not in FORMATS:
            raise HTTPException(400, "bad aspect")
        m.aspect = body.aspect  # type: ignore[assignment]
    if body.theme is not None:
        if body.theme != "auto":
            try:
                load_theme(body.theme)
            except FileNotFoundError:
                raise HTTPException(404, "theme not found")
        if body.theme != m.theme:
            m.colours = {}                          # another style: its own colours, not the last one's
        m.theme = body.theme
        from .. import taste

        if taste.learn_choice("theme", body.theme):
            s = load_settings()
            if s.get("default_theme") != body.theme:
                s["default_theme"] = body.theme
                write_json(core.SETTINGS_PATH, s)
    if body.usecase is not None:
        from ..director.profiles import USECASES

        if body.usecase not in USECASES:
            raise HTTPException(400, f"use case must be one of {USECASES}")
        m.usecase = body.usecase  # type: ignore[assignment]
    if body.pace is not None and body.pace != m.pace:
        m.pace = body.pace  # type: ignore[assignment]
        rerun_from = "silence"
    if body.options:
        try:                                                 # validated: an unknown caption look or a wrong type is refused with the reason, never saved
            new_opts = type(m.options).model_validate({**m.options.model_dump(), **body.options})
        except ValidationError as e:
            raise HTTPException(422, {"errors": [f"{'.'.join(str(x) for x in err['loc'])}: {err['msg']}" for err in e.errors()][:6]})
        if (new_opts.remove_fillers != m.options.remove_fillers) and rerun_from is None:
            rerun_from = "cuts"
        if new_opts.asr_model != m.options.asr_model:
            rerun_from = "asr"
        m.options = new_opts
    if body.colours is not None:
        from ..look_colours import clean_overrides

        try:
            m.colours = clean_overrides(body.colours, load_theme(m.theme).look if m.theme != "auto" else "")
        except (ValueError, FileNotFoundError) as e:
            raise HTTPException(422, {"errors": [str(e)]})
    p.save_meta(m)
    sf = p.scenes()
    if sf and body.theme and sf.theme != body.theme:
        p.save_scenes(sf.model_copy(update={"theme": body.theme}))
    visual = any(v is not None for v in (body.theme, body.aspect, body.pace, body.options, body.usecase, body.colours))
    if visual and p.scenes():                                # a rename alone changes nothing on screen: no 0.5 s recompose, no loading layer
        compose_all_now(p)
    changed(pid)
    out = project_summary(p)
    out["needs_reprocess_from"] = rerun_from
    return out


@router.post("/api/projects/{pid}/duplicate")
def duplicate_project(pid: str) -> dict:
    """A copy to try another look on: everything except the exports and caches. Opens as '<title> (copy)'."""
    src = proj(pid)
    base = f"{src.id}-copy"
    new_id, n = base, 2
    while (paths.PROJECTS / new_id).exists():
        new_id, n = f"{base}-{n}", n + 1
    dst = paths.PROJECTS / new_id
    shutil.copytree(src.dir, dst, ignore=shutil.ignore_patterns("exports", "snapshots", "qa_frames", "cover_frames", "cover_comp", "*.tmp", "requests", "results.json", "posted.json"))
    meta = read_json(dst / "project.json", {}) or {}
    meta.update(id=new_id, title=f"{meta.get('title') or src.id} (copy)", created_at=now_iso(), status="planned" if (dst / "scenes.json").exists() else "draft")
    write_json(dst / "project.json", meta)
    out = Project(new_id)
    changed(new_id)
    return project_summary(out)


@router.delete("/api/projects/{pid}")
def delete_project(pid: str) -> dict:
    p = proj(pid)
    if jobs.active_for(pid):
        raise HTTPException(409, "a job is running for this project")
    for j in jobs.snapshot():                                   # its background chores (thumbnails) stop too, and a queued one never starts
        if j.project == pid and j.status in ("queued", "running"):
            jobs.cancel(j.id)
    if not remove_folder(p.dir):
        raise HTTPException(409, "Some of this project's files are still open (a picture being shown or drawn). Try again in a moment.")
    return {"ok": True}


def remove_folder(path: Path, tries: int = 12, pause: float = 0.5, last: str = "project.json") -> bool:
    """Delete a folder on Windows too, where a file still open for a moment (a picture the page is loading) stops a delete halfway:
    try again for a few seconds, clearing read-only marks, so a project is never left half removed."""
    def writable(func, target, _exc):
        try:
            os.chmod(target, 0o700)
            func(target)
        except OSError:
            pass
    def gone() -> bool:                                         # an empty folder Windows will not let go of yet is as good as gone: no
        return not path.exists() or not any(path.iterdir())    # project is listed without its project.json
    for attempt in range(tries):
        if path.exists():
            for child in list(path.iterdir()):                  # everything but the project's own record first: when a file stays open, the
                if child.name == last:                          # project is still there (listed, and deleting it again works), never half gone
                    continue
                try:
                    if child.is_dir() and not child.is_symlink():
                        shutil.rmtree(child, onerror=writable)
                    else:
                        writable(os.unlink, child, None)
                except OSError:
                    pass
            if all(c.name == last for c in path.iterdir()):
                try:
                    (path / last).unlink(missing_ok=True)
                    path.rmdir()
                except OSError:
                    pass
        if gone():
            return True
        time.sleep(pause)
    return gone()


class RunBody(BaseModel):
    director: Optional[str] = Field(default=None, max_length=80)
    from_stage: Optional[str] = None
    force: bool = False
    rerender: bool = False
    ai_provider: Optional[str] = None
    ai_model: Optional[str] = None
    video_kind: Optional[str] = None
    theme: Optional[str] = Field(default=None, max_length=80)          # the look the chosen style sets, or "auto": the director chooses


@router.post("/api/projects/{pid}/run")
def run_project(pid: str, body: RunBody) -> dict:
    p = proj(pid)
    if body.from_stage and body.from_stage not in ORDER:
        raise HTTPException(400, f"stage must be one of {ORDER}")
    if jobs.active_for(pid):
        raise HTTPException(409, "already running")
    if body.video_kind:
        from ..script import service

        if body.video_kind not in ("auto", "story", "reel", "stick", "emoji", "explainer", "infographic", "cartoon", "mixed"):
            raise HTTPException(400, "Choose one of the available video styles.")
        service.set_script_kind(p, body.video_kind if body.video_kind not in ("auto", "story", "reel") else "explainer")
        meta = p.meta()
        meta.options.look = body.video_kind if body.video_kind in ("story", "reel") else "classic"
        p.save_meta(meta)
    if body.theme is not None:
        if body.theme != "auto":
            try:
                load_theme(body.theme)
            except FileNotFoundError:
                raise HTTPException(404, "theme not found")
        if body.theme != p.meta().theme:
            from .. import styles

            (p.dir / styles.CHOICE_FILE).unlink(missing_ok=True)       # the person chose now: the director's earlier choice and its reason no longer hold
            p.update_meta(theme=body.theme, colours={})
    if body.director is not None:
        meta = p.meta()
        meta.options.director = body.director or "best"
        p.save_meta(meta)
    if body.ai_provider or body.ai_model:
        s = load_settings()
        if body.ai_provider:
            s["ai_provider"] = body.ai_provider
        if body.ai_model:
            prov = s.get("ai_provider", "auto")
            if prov == "auto":
                s["ollama_model"] = body.ai_model
            elif prov in ("claude_cli", "best"):
                s["claude_cli_model"] = body.ai_model
            elif prov == "anthropic":
                s["anthropic_model"] = body.ai_model
            elif prov == "openai":
                s["openai_model"] = body.ai_model
        write_json(core.SETTINGS_PATH, s)
    return autopilot.start_pipeline(p, body.from_stage, body.force, rerender=body.rerender).public()

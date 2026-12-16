"""What the Studio server's routes share: the realtime hub, the job queue, who is writing a project, and the project helpers
(open, save and compose, summarise). app.py builds the FastAPI app from these and re-exports them; the *_routes.py modules import them
from here, not from app.py (no import cycle)."""
from __future__ import annotations

import asyncio
import hashlib
import json
import re
import time
from datetime import datetime
from pathlib import Path
from typing import Optional

from fastapi import HTTPException, WebSocket

from .. import paths, scene_ops
from ..compose import FORMATS
from ..pipeline import compose_all
from ..planner.catalogue import all_icon_names
from ..project import Project
from ..schema import ScenesFile, validate_scenes
from ..thumbs import thumbs_dir
from ..util import read_json, write_json
from .jobs import JobManager

ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,80}$")
THEME_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,40}$")
SETTINGS_PATH = paths.SETTINGS


# ------------------------------------------------------------------ realtime
class Hub:
    def __init__(self) -> None:
        self.clients: set[WebSocket] = set()
        self.loop: Optional[asyncio.AbstractEventLoop] = None

    async def _send_all(self, msg: dict) -> None:
        dead = []
        for ws in list(self.clients):
            try:
                await ws.send_text(json.dumps(msg, ensure_ascii=False))
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.clients.discard(ws)

    def emit(self, msg: dict) -> None:
        """Thread-safe: callable from the job worker thread."""
        if self.loop and self.loop.is_running():
            asyncio.run_coroutine_threadsafe(self._send_all(msg), self.loop)

    def send(self, ws: WebSocket, msg: dict) -> None:
        """Thread-safe targeted send (director requests must reach one device, not every browser)."""
        if self.loop and self.loop.is_running():
            asyncio.run_coroutine_threadsafe(ws.send_text(json.dumps(msg, ensure_ascii=False)), self.loop)


hub = Hub()
jobs = JobManager(hub.emit, store=lambda: paths.PROJECTS / ".jobs")


def scene_hashes(p: Project) -> dict[str, str]:
    sf = p.scenes()
    return {s.id: hashlib.sha1(json.dumps(s.model_dump(exclude_none=True), sort_keys=True, default=str).encode()).hexdigest()[:12] for s in (sf.scenes if sf else [])}


def change_event(p: Project, state: dict[str, dict]) -> dict:
    """One 'changed' event: which scenes changed or went away, a number that grows with each change, and who did it when the MCP server just did
    (W14.1). `state` is the watcher's memory of each project's scenes."""
    now = scene_hashes(p)
    before = state.get(p.id)
    state[p.id] = now
    rev = state.setdefault("_rev", {})
    rev[p.id] = rev.get(p.id, 0) + 1
    ev: dict = {"type": "changed", "project": p.id, "rev": rev[p.id], "scenes": [], "removed": [], "by": "", "what": ""}
    if before is not None:
        ev["scenes"] = sorted(i for i, h in now.items() if before.get(i) != h)
        ev["removed"] = sorted(i for i in before if i not in now)
    seen = read_json(paths.mcp_seen_path(), {}) or {}
    try:
        age = time.time() - datetime.fromisoformat(str(seen.get("at", ""))).timestamp()
    except Exception:
        age = 999.0
    if age < 4:
        ev["by"] = f"mcp:{seen.get('client', 'assistant')}"
        ev["what"] = str(seen.get("tool", "")).replace("_", " ")
    else:
        mark = _writers.get(p.id)
        if mark and (mark[1] is None or time.time() < mark[1]):
            ev["by"] = mark[0]
    return ev


_writers: dict[str, tuple[str, float | None]] = {}       # project -> (who, until): who saved through this server, for the watcher's event (W14)
WRITER_SECONDS = 4.0


def note_writer(pid: str, by: str) -> None:
    _writers[pid] = (by, time.time() + WRITER_SECONDS)


class writing:
    """`with writing(pid, "director"):` every save the watcher sees while the work runs (and just after) is said to be the director's."""
    def __init__(self, pid: str, by: str):
        self.pid, self.by = pid, by

    def __enter__(self):
        _writers[self.pid] = (self.by, None)
        return self

    def __exit__(self, *exc):
        note_writer(self.pid, self.by)
        return False


def as_director(pid: str, work):
    """A job's work whose saves are the director's (planning, auto-fixing, rebuilding a scene)."""
    def run(cb):
        with writing(pid, "director"):
            return work(cb)
    return run


# ------------------------------------------------------------------ helpers
def proj(pid: str) -> Project:
    if not ID_RE.match(pid):
        raise HTTPException(400, "invalid project id")
    p = Project(pid)
    if not p.exists():
        raise HTTPException(404, f"project '{pid}' not found")
    return p


def changed(pid: str, by: str = "person") -> None:
    """A project changed through the API: by the person (the Studio), or by the director (W14.1). Agents' changes come from the file watcher.
    The watcher's event for the same save (the one that names the scenes) says who too."""
    mark = _writers.get(pid)
    if not (mark and mark[1] is None):                      # a running `writing` block keeps its own mark
        note_writer(pid, by)
    hub.emit({"type": "changed", "project": pid, "by": by})


def project_summary(p: Project) -> dict:
    m = p.meta()
    tr_exists = p.transcript_path.exists()
    sf = p.scenes()
    cuts = p.cuts()
    d = m.model_dump()
    if m.options.recording_edit != 'auto':
        from ..screen_recording import canvas
        d['canvas'] = canvas(m)
    d.update({
        "has_transcript": tr_exists, "scene_count": len(sf.scenes) if sf else 0, "planner": sf.planner if sf else None,
        "duration": round(cuts.output_duration, 2) if cuts else None,
        "pending_requests": len([r for r in p.requests() if r.status == "queued"]),
        "audio_url": (lambda a: f"/media/{p.id}/{a.name}" if a else None)(p.ensure_preview_audio()),
        "thumb": _first_thumb(p),
        "plan_notice": read_json(p.dir / "plan_notice.json"),
        "usecase_used": read_json(p.dir / "usecase.json"),
        "ai_notice": (lambda n: n if n and n.get("message") else None)(read_json(p.dir / "ai_notice.json")),
        "ai_brief": (read_json(p.dir / "ai_notice.json") or {}).get("brief"),
        "notices": (read_json(p.dir / "notices.json", []) or [])[-8:],          # optional extras that were skipped, and why (vt/notices.py, W4.3)
        "style_choice": read_json(p.dir / "style_choice.json"),                # the director's own choice of film style, with its reason (vt/styles.py)
        "video_kind": (read_json(p.dir / "script_kind.json", {}) or {}).get("kind") or "explainer",
        "source_mode": (read_json(p.dir / "source.json", {}) or {}).get("mode") or "audio",
        "active_job": (jobs.active_for(p.id).public() if jobs.active_for(p.id) else None),
        **_activity(p),
    })
    return d


def _activity(p: Project) -> dict:
    """When the project last changed, and what has been exported from it (for the dashboard)."""
    stamps = [f.stat().st_mtime for f in (p.meta_path, p.dir / "scenes.json", p.dir / "transcript.json") if f.exists()]
    mp4 = sorted(p.exports_dir.glob("*.mp4"), key=lambda f: f.stat().st_mtime, reverse=True) if p.exports_dir.exists() else []
    cover = p.exports_dir / "cover.jpg"
    return {
        "updated_at": time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(max(stamps))) if stamps else "",
        "export_count": len(mp4),
        "last_export": time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(mp4[0].stat().st_mtime)) if mp4 else None,
        "last_export_url": f"/media/{p.id}/exports/{mp4[0].name}" if mp4 else None,
        "cover_url": _card_url(p, cover) if cover.exists() else None,
    }


def _first_thumb(p: Project) -> Optional[str]:
    for a in FORMATS.values():
        m = read_json(thumbs_dir(p, a["aspect"]) / "manifest.json")
        if m and m.get("scenes"):
            first = thumbs_dir(p, a["aspect"]) / next(iter(m["scenes"].values()))
            return _card_url(p, first) if first.exists() else None
    return None


def _card_url(p: Project, picture: Path) -> str:
    """The home page shows a video's picture 200 px wide: a small copy when the picture is big (vt/thumbs.card)."""
    from ..thumbs import card

    f = card(p, picture)
    return f"/media/{p.id}/{f.relative_to(p.dir).as_posix()}?v={int(f.stat().st_mtime)}"


def media_view(p: Project, m) -> dict:
    """A media item (picture, clip, sound) as the editor shows it: its fields and the URL it is served at."""
    d = m.model_dump()
    d["url"] = f"/media/{p.id}/{m.file}"
    return d


def load_settings() -> dict:
    d = {"default_theme": "auto", "default_aspect": "9:16", "default_pace": "normal", "default_music": "auto", "autopilot": True, "plan_review": "when_expensive"}
    d.update(read_json(SETTINGS_PATH, {}) or {})
    return d


def save_and_compose(p: Project, sf: ScenesFile) -> None:
    errs = validate_scenes(sf, p.transcript(), p.beats(), all_icon_names(), {m.id for m in p.meta().media})
    if errs:
        raise HTTPException(422, {"errors": errs[:12]})
    with p.scenes_lock():
        cur = p.scenes()
        if cur:
            write_json(p.dir / "scenes.prev.json", cur.model_dump(exclude_none=True))
        p.save_scenes(sf)
        compose_all_now(p)
        changed(p.id)


def compose_all_now(p: Project) -> None:
    """Compose for the editor without waiting for a shot whose edits changed: it shows its last render until the new one is drawn in the background,
    then the video is composed again and the editor told (vt/shots.py without_waiting)."""
    from ..shots import without_waiting

    def after() -> None:
        compose_all(p)
        changed(p.id)

    with without_waiting(after):
        compose_all(p)


def edit_scenes(p: Project, fn) -> ScenesFile:
    with p.scenes_lock():
        sf = p.scenes()
        if not sf:
            raise HTTPException(409, "no plan yet; process the audio first")
        try:
            new = fn(sf)
        except scene_ops.OpError as e:
            raise HTTPException(422, {"errors": [str(e)]})
        new = new.model_copy(update={"planner": "manual" if new.planner == "rules" else new.planner})
        save_and_compose(p, new)
        return new

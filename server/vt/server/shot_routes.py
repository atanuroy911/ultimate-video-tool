"""Code-native shots for the Studio and for agents (docs/plans/PLAN-CODE-NATIVE-EDITOR.MD, C2): list, read, write the code, write the visual edits,
see the page the renderer will draw, and get one frame as a picture. The same functions back the MCP tools."""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Optional

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse, HTMLResponse
from pydantic import BaseModel

from .. import shots as SH
from .modules_routes import project_or_404

router = APIRouter(tags=["shots"])
MAX_HTML = 1_000_000


def _shot(pid: str, sid: str, *, must_exist: bool = True) -> Path:
    try:
        d = SH.shot_dir(project_or_404(pid), sid)
    except SH.ShotError as e:
        raise HTTPException(422, str(e))
    if must_exist and not (d / "index.html").exists():
        raise HTTPException(404, f"This video has no shot '{sid}'.")
    return d


@router.get("/api/projects/{pid}/shots")
def list_shots(pid: str) -> dict[str, Any]:
    return {"shots": SH.list_shots(project_or_404(pid))}


@router.get("/api/projects/{pid}/shots/{sid}")
def get_shot(pid: str, sid: str) -> dict[str, Any]:
    d = _shot(pid, sid)
    html = (d / "index.html").read_text(encoding="utf-8")
    try:
        return {**SH.info(d), "html": html, "ids": SH.ids_in(html), "overrides": SH.check_overrides(SH.read_json(d / "overrides.json", {}))}
    except SH.ShotError as e:
        raise HTTPException(422, str(e))


class ShotBody(BaseModel):
    html: str
    shot: Optional[dict] = None


@router.put("/api/projects/{pid}/shots/{sid}")
def put_shot(pid: str, sid: str, body: ShotBody) -> dict[str, Any]:
    """Create a shot or replace its code. The code is checked for a timed root before it replaces the old one; the visual edits are kept."""
    d = _shot(pid, sid, must_exist=False)
    if len(body.html) > MAX_HTML:
        raise HTTPException(413, f"A shot's page may be at most {MAX_HTML // 1000} kB; put pictures and clips in its assets.")
    wrong = SH.media_problems(body.html, SH._bin(d)) if SH.media_names(body.html) else []
    if wrong:
        raise HTTPException(422, " ".join(wrong))
    d.mkdir(parents=True, exist_ok=True)
    trial = d / ".check"
    trial.mkdir(exist_ok=True)
    (trial / "index.html").write_text(body.html, encoding="utf-8")
    if body.shot is not None:
        (trial / "shot.json").write_text(json.dumps(body.shot, ensure_ascii=False, indent=2), encoding="utf-8")
    try:
        SH.info(trial)
    except SH.ShotError as e:
        raise HTTPException(422, str(e))
    for name in ("index.html", "shot.json"):
        if (trial / name).exists():
            (trial / name).replace(d / name)
    trial.rmdir()
    return get_shot(pid, sid)


class OverridesBody(BaseModel):
    overrides: dict


@router.put("/api/projects/{pid}/shots/{sid}/overrides")
def put_overrides(pid: str, sid: str, body: OverridesBody) -> dict[str, Any]:
    d = _shot(pid, sid)
    try:
        saved = SH.save_overrides(d, body.overrides)
    except SH.ShotError as e:
        raise HTTPException(422, str(e))
    _catch_up(pid)
    return {"overrides": saved}


def _catch_up(pid: str) -> None:
    """The video follows the shot's edits by itself: composed again in the background, the shot drawn anew there (nobody waits for it)."""
    import threading

    def run() -> None:
        try:
            from .core import compose_all_now
            compose_all_now(project_or_404(pid))
        except Exception:                                    # noqa: BLE001  the next edit composes again
            pass

    threading.Thread(target=run, name=f"catch-up-{pid}", daemon=True).start()


SAFE_PATH = re.compile(r"^(index\.html|(runtime|fonts|assets)/[A-Za-z0-9._/-]{1,200})$")


@router.get("/api/projects/{pid}/shots/{sid}/page/{path:path}")
def page(pid: str, sid: str, path: str = "index.html", editor: bool = False):
    """The page the renderer draws (code + edits + runtime), for the viewer's sandboxed frame. index.html is built fresh each time.
    ?editor=1: the visual editor's page (no saved edits, the bridge added). The frame has no origin of its own (sandbox without same-origin),
    so its fonts, scripts and pictures are fetched cross-origin: they are sent with Access-Control-Allow-Origin."""
    d = _shot(pid, sid)
    path = path or "index.html"
    if not SAFE_PATH.match(path) or ".." in path.split("/"):
        raise HTTPException(404, "not part of the shot")
    out = d / "preview"
    if path == "index.html":
        try:
            SH.build(d, out, editor=editor, theme=SH.theme_vars(project_or_404(pid)))
        except SH.ShotError as e:
            raise HTTPException(422, str(e))
        return HTMLResponse((out / "index.html").read_text(encoding="utf-8"), headers={"Content-Security-Policy": SH.CSP, "Cache-Control": "no-store"})
    f = (out / path).resolve()
    if not f.is_file() or out.resolve() not in f.parents:
        raise HTTPException(404, "not part of the shot")
    return FileResponse(f, headers={"Access-Control-Allow-Origin": "*", "Cache-Control": "no-store"})


@router.get("/api/projects/{pid}/shots/{sid}/frame")
def frame(pid: str, sid: str, t: float = 0.0):
    """One frame at t seconds as a PNG (software drawing, the same pixels every time)."""
    d = _shot(pid, sid)
    try:
        dur = SH.info(d)["duration"]
        got = SH.frames(d, d / "frames", [min(max(0.0, t), max(0.0, dur - 0.001))], theme=SH.theme_vars(project_or_404(pid)))
    except SH.ShotError as e:
        raise HTTPException(422, str(e))
    if not got:
        raise HTTPException(500, "The renderer gave no frame.")
    return FileResponse(got[0], media_type="image/png", headers={"Cache-Control": "no-store"})


def region_picture(p, t: float, x: int = 0, y: int = 0, w: int = 0, h: int = 0) -> bytes:
    """The video at time t, cut to a box in video pixels, as PNG bytes (W13.3: the picture under a region the person pointed at, for Claude Code
    and the Director). A few seconds. Raises LookupError when the video is not put together yet, RuntimeError when the frame cannot be captured."""
    import io

    from PIL import Image

    from ..compose import FORMATS
    from ..render.hyperframes import snapshot

    fmt = FORMATS[p.meta().aspect]
    comp = p.comp_dir / fmt["tag"]
    if not (comp / "index.html").exists():
        raise LookupError("the video has not been put together yet")
    got = snapshot(comp, p.dir / "snapshots" / "crop", [max(0.0, float(t))])
    if not got:
        raise RuntimeError("could not capture the frame")
    im = Image.open(got[0]).convert("RGB")
    sx, sy = im.width / fmt["width"], im.height / fmt["height"]               # the snapshot may be drawn at another size than the video
    if w > 0 and h > 0:
        box = (max(0, int(x * sx)), max(0, int(y * sy)), min(im.width, int((x + w) * sx)), min(im.height, int((y + h) * sy)))
        if box[2] > box[0] and box[3] > box[1]:
            im = im.crop(box)
    im.thumbnail((1280, 1280))
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()


@router.get("/api/projects/{pid}/frame-crop")
def frame_crop(pid: str, t: float, x: int = 0, y: int = 0, w: int = 0, h: int = 0) -> Any:
    """The video at time t, cut to a box in video pixels (region_picture)."""
    from fastapi.responses import Response

    p = project_or_404(pid)
    try:
        return Response(region_picture(p, t, x, y, w, h), media_type="image/png")
    except LookupError as e:
        raise HTTPException(409, str(e)) from e
    except RuntimeError as e:
        raise HTTPException(500, str(e)) from e

"""Themes: the looks a video can have, editing and making them (Studio API)."""
from __future__ import annotations

import json
import os
import re
import shutil
import tempfile
import zipfile
from pathlib import Path
from typing import Any, Optional

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, ValidationError

from .. import paths
from ..compose import FORMATS
from ..compose.specimen import specimen_data, write_specimen
from ..project import Project, list_themes, load_theme
from ..schema import Theme
from ..util import write_json
from .core import THEME_RE, compose_all_now, proj

router = APIRouter()


@router.get("/api/themes")
def api_themes() -> Response:
    """Nearly every page asks for this list: it is written out again only when a theme file was added, removed or changed."""
    global _listed
    with os.scandir(paths.THEMES) as folders:
        files = [(f.name, s.st_mtime_ns, s.st_size) for f in folders if (s := _stat(os.path.join(f.path, "theme.json")))]
    now = (str(paths.THEMES), tuple(files))
    if _listed is None or _listed[0] != now:
        _listed = (now, json.dumps([t.model_dump(mode="json", exclude_none=True) for t in list_themes()], ensure_ascii=False, separators=(",", ":")).encode())
    return Response(_listed[1], media_type="application/json")


_listed: Optional[tuple[tuple, bytes]] = None


def _stat(file: str) -> Optional[os.stat_result]:
    try:
        return os.stat(file)
    except OSError:
        return None


@router.get("/api/styles")
def api_styles() -> dict:
    """The style gallery (vt/styles.py catalog, PLAN-STYLES S1): the video kinds and the film styles as tiles, and the group order.
    A tile's `kind` is the video kind it is made with and `theme` the look it sets; `ready` is false until the style can be made as it
    should look; `poster` / `loop` are its preview files when it has them."""
    from .. import styles

    return styles.catalog()


@router.get("/api/styles/{slug}")
def api_style(slug: str) -> dict:
    from .. import styles

    s = styles.get(slug)
    if s is None:
        raise HTTPException(404, "no such style")
    return s


@router.get("/api/styles/{slug}/preview/{name}")
def api_style_preview(slug: str, name: str):
    from .. import styles

    f = styles.preview_file(slug, name)
    if f is None:
        raise HTTPException(404, "this style has no such preview")
    return FileResponse(f, headers={"Cache-Control": "max-age=3600"})


@router.get("/api/projects/{pid}/craft")
def api_craft(pid: str) -> dict:
    """The craft rules this project's plan breaks, with times and fixes (vt/craft.py), for the Review page's checklist."""
    from .. import craft

    return craft.check(proj(pid))


@router.get("/api/design")
def design_catalogue() -> dict:
    from .. import designer

    return designer.catalogue()


class DesignBody(BaseModel):
    style: str
    palette: str
    name: Optional[str] = None
    overrides: Optional[dict[str, Any]] = None


@router.post("/api/design/build")
def design_build(body: DesignBody) -> dict:
    from .. import designer

    try:
        return designer.build_theme(body.style, body.palette, body.name, body.overrides).model_dump(exclude_none=True)
    except (ValueError, ValidationError) as e:
        raise HTTPException(400, str(e))


@router.get("/api/design/surprise")
def design_surprise(seed: Optional[int] = None, dark: Optional[bool] = None) -> dict:
    from .. import designer

    return designer.surprise(seed, dark).model_dump(exclude_none=True)


@router.get("/api/themes/fonts")
def theme_fonts() -> list[str]:
    css = (paths.FONTS / "fonts.css").read_text(encoding="utf-8")
    return sorted(set(re.findall(r"font-family:\s*'([^']+)'", css)))


@router.put("/api/themes/{name}")
def save_theme(name: str, body: dict[str, Any]) -> dict:
    if not THEME_RE.match(name):
        raise HTTPException(400, "theme names use lowercase letters, digits and dashes")
    body["name"] = name
    try:
        t = Theme.model_validate(body)
    except ValidationError as e:
        raise HTTPException(422, {"errors": [f"{'.'.join(map(str, x['loc']))}: {x['msg']}" for x in e.errors()][:12]})
    write_json(paths.THEMES / name / "theme.json", t.model_dump(exclude_none=True))
    for p in Project.list_all():  # re-compose projects that use this theme
        sf = p.scenes()
        if sf and sf.theme == name:
            compose_all_now(p)
    return t.model_dump(exclude_none=True)


class DupBody(BaseModel):
    new_name: str
    label: str = ""


@router.post("/api/themes/{name}/duplicate")
def duplicate_theme(name: str, body: DupBody) -> dict:
    if not THEME_RE.match(body.new_name):
        raise HTTPException(400, "theme names use lowercase letters, digits and dashes")
    if (paths.THEMES / body.new_name).exists():
        raise HTTPException(409, "a theme with that name exists")
    try:
        t = load_theme(name)
    except FileNotFoundError:
        raise HTTPException(404)
    t = t.model_copy(update={"name": body.new_name, "label": body.label or body.new_name})
    write_json(paths.THEMES / body.new_name / "theme.json", t.model_dump(exclude_none=True))
    return t.model_dump(exclude_none=True)


BUILTIN_THEMES = {"paper", "dark-neon", "minimal"}


@router.delete("/api/themes/{name}")
def delete_theme(name: str) -> dict:
    if name in BUILTIN_THEMES:
        raise HTTPException(409, "built-in themes cannot be deleted; duplicate them instead")
    if any((p.scenes() and p.scenes().theme == name) for p in Project.list_all()):
        raise HTTPException(409, "a project uses this theme")
    shutil.rmtree(paths.THEMES / name, ignore_errors=True)
    return {"ok": True}


@router.get("/api/themes/{name}/export")
def export_theme(name: str):
    if not THEME_RE.match(name):
        raise HTTPException(400)
    src = paths.THEMES / name / "theme.json"
    if not src.exists():
        raise HTTPException(404)
    out = Path(tempfile.mkdtemp(prefix="vt-tmp-")) / f"{name}.vttheme"
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.write(src, "theme.json")
    return FileResponse(out, filename=f"{name}.vttheme", media_type="application/zip")


@router.post("/api/themes/import")
async def import_theme(file: UploadFile = File(...)) -> dict:
    raw = await file.read()
    try:
        if raw[:2] == b"PK":
            import io
            with zipfile.ZipFile(io.BytesIO(raw)) as z:
                raw = z.read("theme.json")
        data = json.loads(raw.decode("utf-8"))
        t = Theme.model_validate(data)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(422, f"not a valid theme file: {str(e)[:200]}")
    name = t.name if THEME_RE.match(t.name) else "imported"
    base, n = name, 2
    while (paths.THEMES / name).exists():
        name = f"{base}-{n}"
        n += 1
    t = t.model_copy(update={"name": name})
    write_json(paths.THEMES / name / "theme.json", t.model_dump(exclude_none=True))
    return t.model_dump(exclude_none=True)


@router.get("/api/specimen")
def specimen(theme: str = "paper", aspect: str = "9:16") -> dict:
    if aspect not in FORMATS:
        raise HTTPException(400)
    try:
        t = load_theme(theme)
    except FileNotFoundError:
        raise HTTPException(404)
    write_specimen(t, aspect)
    return {"url": f"/media/.specimen/{FORMATS[aspect]['tag']}/index.html", "data": specimen_data(t, aspect)}

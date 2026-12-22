"""The effects library for the editor's Effects tab: the list, and the drawing code and typefaces its live tiles run (vt/effects.py)."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Response
from fastapi.responses import FileResponse

from pydantic import BaseModel, Field

from .. import effects, routemap
from .core import proj

router = APIRouter()
_TYPES = {".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2"}


@router.get("/api/effects")
def effects_catalogue() -> dict:
    c = effects.catalogue()
    c = {**c, "graphics": [{**g, "map": routemap.attach({"preset": g["id"], "text": g["text"]}, 16 / 9)["map"]} if g["id"] == "route-map" else g for g in c["graphics"]]}
    return {**c, "scripts": ["gsap.min.js", *(n for n in effects.RUNTIME if n.endswith(".js"))], "styles": [n for n in effects.RUNTIME if n.endswith(".css")]}


class OwnEffect(BaseModel):
    name: str = Field(default="", max_length=200)
    project: str
    clips: list[dict] = Field(max_length=200)


def _drawn(item: dict) -> dict:
    """With what a route map needs to be drawn on its tile."""
    return {**item, "clips": [routemap.attach(c, 16 / 9) for c in item["clips"]]}


@router.get("/api/effects/mine")
def my_effects() -> list[dict]:
    return [_drawn(x) for x in effects.mine()]


@router.post("/api/effects/mine")
def save_my_effect(body: OwnEffect) -> dict:
    try:
        return _drawn(effects.save_mine(body.name, body.clips, proj(body.project)))
    except ValueError as e:
        raise HTTPException(400, str(e)) from e


@router.delete("/api/effects/mine/{effect_id}")
def remove_my_effect(effect_id: str) -> dict:
    if not effects.remove_mine(effect_id):
        raise HTTPException(404, "This effect is already gone.")
    return {"ok": True}


@router.get("/api/effects/runtime/{name}")
def effects_runtime(name: str) -> FileResponse:
    f = effects.runtime_file(name)
    if not f or not f.is_file():
        raise HTTPException(404, "There is no such file.")
    return FileResponse(f, media_type=_TYPES[f.suffix], headers={"Cache-Control": "no-cache"})


@router.get("/api/effects/fonts.css")
def effects_fonts() -> Response:
    return Response(effects.fonts_css(), media_type="text/css", headers={"Cache-Control": "no-cache"})


@router.get("/api/effects/font/{name}")
def effects_font(name: str) -> FileResponse:
    f = effects.font_file(name)
    if not f:
        raise HTTPException(404, "There is no such typeface.")
    return FileResponse(f, media_type=_TYPES[".woff2"], headers={"Cache-Control": "max-age=604800"})

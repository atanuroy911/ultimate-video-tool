"""What the Studio asks the server about itself: health, house rules, the element catalogue and previews, icons, visuals, the doctor's checks (Studio API)."""
from __future__ import annotations

import json
from functools import lru_cache
from typing import Optional

from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse, Response

from .. import paths
from ..doctor import run_checks
from ..pipeline import LABELS, ORDER
from ..planner.catalogue import catalogue_summary
from ..project import load_theme
from ..schema import Scene, ScenesFile
from ..util import now_iso, read_json

router = APIRouter()


API_VERSION = 8          # Free scene/visual/caption timing and component examples


@router.get("/api/health")
def health() -> dict:
    return {"ok": True, "time": now_iso(), "api_version": API_VERSION}


@router.get("/api/house-rules")
def house_rules_list() -> list[dict]:
    """Every lesson the app follows when it plans a video (vt/house_rules.py), with the incident behind it."""
    from .. import house_rules

    return house_rules.listing()


@router.get("/api/catalogue")
def catalogue() -> Response:
    return Response(_catalogue(), media_type="application/json")


@lru_cache(maxsize=1)
def _catalogue() -> bytes:
    cat = catalogue_summary()
    cat["stages"] = [{"key": k, "label": LABELS[k]} for k in ORDER]
    return json.dumps(cat, ensure_ascii=False, separators=(",", ":")).encode()


# Cartoon 1's character looks as a video made with each one shows them (vt/script/story_kit.py: the kit's drawn set; "illustrated" keeps the
# planner's own cartoon card)
_CAST = [{"who": "woman", "pose": "wave", "expression": "happy", "x": 0.32}, {"who": "man", "pose": "point", "expression": "happy", "x": 0.68, "flip": True}]
CARTOON_LOOKS = {
    "ink": {"character_style": "ink", "framing": "scene", "world": "3d", "set": "street", "cast": _CAST, "bubble": "We did it!", "props": []},
    "classic": {"character_style": "classic", "framing": "scene", "world": "3d", "set": "street", "cast": _CAST, "bubble": "We did it!", "props": []},
    "paper": {"character_style": "paper", "framing": "scene", "world": "3d", "set": "street", "cast": _CAST, "bubble": "We did it!", "props": []},
    "illustrated": {"cast": _CAST, "bubble": "We did it!", "props": []},
}


@router.get("/api/elements/{kind}/preview")
def element_preview(kind: str, variant: str = "", look: str = "") -> dict:
    """A real, silent component example using the same runtime as exported videos. `look` shows one of an element's looks the way a video
    made with it shows it (a Cartoon 1 character look: the New video page draws its choices with this, never with a made-up picture)."""
    from ..planner.catalogue import component_catalogue
    from ..schema import Beat, Beats, Scene, Transcript, Word
    from ..compose.composer import resolve_composition, write_composition
    spec = next((s for s in component_catalogue() if s["type"] == kind), None)
    if not spec:
        raise HTTPException(404, "Unknown element")
    if variant:
        from ..planner.visual_templates import templates
        spec=next((s for s in templates(component_catalogue()) if s['type']==kind and s['variant']==variant),None)
        if spec is None: raise HTTPException(404,"Unknown template")
    looks = CARTOON_LOOKS if kind == "cartoon" else {}
    if look and look not in looks:
        raise HTTPException(404, "Unknown look")
    sample_id=variant or kind
    if look:
        sample_id = f"{kind}-{look}"
    folder = paths.PROJECTS / ".elements" / sample_id
    folder.mkdir(parents=True, exist_ok=True)
    art = folder / "example.svg"
    art.write_text('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#dbeafe"/><circle cx="590" cy="150" r="65" fill="#fbbf24"/><path d="M0 600L270 240 440 460 600 300 800 600" fill="#60a5fa"/><text x="400" y="550" text-anchor="middle" font-family="sans-serif" font-size="36" fill="#172554">Your picture</text></svg>', encoding="utf-8")
    el = {**spec["starter"], "at_word": "w1", **looks.get(look, {})}
    if kind in ("media_frame", "device"):
        el["media"] = "example"
    theme = load_theme("paper")
    tr = Transcript(language="en", words=[Word(id="w1", text="Example", start=.3, end=3.5)])
    beats = Beats(beats=[Beat(id="b1", word_ids=["w1"], start=.3, end=3.5, text="Example")])
    sf = ScenesFile(scenes=[Scene(id="sample", beats=["b1"], elements=[el], layout="hero")])
    media = {"example": {"src":"example.svg", "kind":"image", "width":800, "height":600}}
    data = resolve_composition(sf, tr, beats, theme, "16:9" if look else "1:1", 4, media=media)
    data["captions_enabled"] = False
    write_composition(folder, data, theme, spec["name"])
    return {"url":f"/media/.elements/{sample_id}/index.html"}


@router.get("/api/icons/{name}")
def icon_svg(name: str) -> JSONResponse:
    icons = read_json(paths.ICONS / "lucide.json", {})
    if name not in icons:
        raise HTTPException(404)
    return JSONResponse({"name": name, "inner": icons[name]})


@router.get("/api/icon-pack")
def icon_pack() -> dict:
    """Inner SVG for the curated icon names (one request for the icon picker)."""
    icons = read_json(paths.ICONS / "lucide.json", {})
    names = read_json(paths.ICONS / "curated.json", [])
    return {n: icons[n] for n in names if n in icons}


@router.get("/api/visuals/search")
def visuals_search(q: str, kind: Optional[str] = None, limit: int = 12) -> list[dict]:
    """Icon/sticker picker: search by meaning in English, Bangla or other languages."""
    from ..visuals.search import search

    return search(q, kind if kind in ("icon", "sticker") else None, max(1, min(limit, 40)))


@router.get("/api/visuals/get")
def visuals_get(ids: str) -> dict:
    """Markup for the visuals currently used by a scene (comma separated ids; emoji characters are accepted)."""
    from ..visuals import emoji as emo
    from ..visuals.search import _describe, svg_for

    out = {}
    for v in [i for i in ids.split(",") if i][:40]:
        key = emo.emoji_key(v)
        vid = f"emoji:{key}" if key else v
        out[v] = {**_describe(vid), **svg_for(vid)}
    return out


@router.get("/api/doctor")
def doctor() -> list[dict]:
    return run_checks()

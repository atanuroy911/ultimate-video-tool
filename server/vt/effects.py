"""The effects library: text looks, animations, transitions, motion graphics, picture effects and ready-made templates (docs/plans/PLAN-EFFECTS.MD).

`design/effects.json` names everything; the code that draws it is renderer/runtime/vt-fx.js + vt-graphics.js, the looks are vt-fx.css. The editor's
Effects tab, the layers (vt/layers.py) and the directors (module style.motion_kit) all read this one list.
"""
from __future__ import annotations

import re
import threading
import uuid
from functools import lru_cache
from pathlib import Path
from typing import Any

from . import paths
from .util import read_json, write_json

KINDS = ("looks", "entrances", "loop", "exit", "transitions", "graphics", "effects", "templates")
RUNTIME = ("vt-motion.js", "vt-fx.js", "vt-graphics.js", "vt-map.js", "vt-title3d.js", "vt-keyframes.js", "vt-layers.js", "vt-fx.css", "vt-layers.css")   # what a live tile in the editor needs, in this order


@lru_cache(maxsize=1)
def catalogue() -> dict[str, Any]:
    return read_json(paths.DESIGN / "effects.json")


@lru_cache(maxsize=None)
def ids(kind: str) -> frozenset[str]:
    return frozenset(x["id"] for x in catalogue()[kind])


@lru_cache(maxsize=1)
def presets() -> dict[str, dict]:
    """Every motion graphic and picture effect by id, with `effect` true for the ones that cover the whole picture."""
    c = catalogue()
    return {**{g["id"]: {**g, "effect": False} for g in c["graphics"]}, **{e["id"]: {**e, "effect": True, "full": True} for e in c["effects"]}}


@lru_cache(maxsize=1)
def sound_roles() -> dict[str, str]:
    """The kind of sound (vt/sfxlib.py ROLES) each named cut makes; an empty one is a silent cut."""
    return {t["id"]: t["sound"] for t in catalogue()["transitions"]}


def fonts() -> tuple[str, ...]:
    return tuple(catalogue()["fonts"])


def entrances() -> frozenset[str]:
    from .visual_motion import catalogue as motion

    return frozenset(r["id"] for r in motion()["entrances"])


def kit() -> dict[str, list[dict]]:
    """The short list a director reads: what a layer may carry, by id, with its name and group."""
    return {k: [{"id": x["id"], "name": x["name"], "group": x["group"], **({"sound": x["sound"]} if x.get("sound") else {})} for x in catalogue()[k]] for k in ("looks", "loop", "exit", "graphics", "effects", "templates")} | {"sounds": sounds(),
        "yours": [{"id": x["id"], "name": x["name"], "clips": x["clips"], "sounds": x["sounds"]} for x in mine()[:12]]}


def sounds() -> list[dict]:
    from .sfxlib import Library

    return [{"id": c.id, "name": c.name, "group": c.group, "duration": c.duration} for c in Library().seed]


def runtime_file(name: str) -> Path | None:
    if name == "gsap.min.js":
        return paths.RENDERER / "node_modules" / "gsap" / "dist" / "gsap.min.js"
    if name in ("three.module.js", "three.core.js"):                 # vt-title3d.js asks for them itself, when a 3D title is first shown
        return paths.RENDERER / "node_modules" / "three" / "build" / name
    return paths.RUNTIME / name if name in RUNTIME else None


def font_file(name: str) -> Path | None:
    p = paths.FONTS / name
    return p if re.fullmatch(r"[a-z0-9-]+\.woff2", name) and p.is_file() else None


@lru_cache(maxsize=1)
def fonts_css() -> str:
    """The library's typefaces for the live tiles; a browser fetches only the ones a tile shows."""
    keep, want = [], set(fonts())
    for block in re.findall(r"@font-face\s*\{[^}]*\}", (paths.FONTS / "fonts.css").read_text(encoding="utf-8")):
        fam = re.search(r"font-family:\s*'([^']+)'", block)
        if fam and fam.group(1) in want:
            keep.append(block.replace("url(./", "url(/api/effects/font/"))
    return "\n".join(keep)


# ------------------------------------------------------------------ the person's own: layers they put together once and saved
MINE = "effects.json"                         # {"items": [...]} in the data folder, so it is there in every video and goes when the app is uninstalled
MAX_MINE = 100
_mine_lock = threading.Lock()


def mine() -> list[dict]:
    """Newest first: {id, name, group, clips (text and graphic layers, `start` counted from the first), sounds [[library sound, when, how long]]}."""
    items = (read_json(paths.DATA / MINE, {}) or {}).get("items", [])
    return items if isinstance(items, list) else []


def save_mine(name: str, clips: list[dict], project=None) -> dict:
    """Keep layers of a video as an effect of the person's own. Pictures, videos and sounds that belong to that one video cannot come along."""
    from . import layers as L

    media = {m.id: m for m in project.meta().sounds} if project else {}
    clips = [c for c in clips if isinstance(c, dict)]
    drawn = [c for c in clips if c.get("type") in ("text", "graphic")]
    sounds = [(c, media[c["media"]].source.removeprefix("library:")) for c in clips if c.get("type") == "audio" and c.get("media") in media and media[c["media"]].source.startswith("library:")]
    if not drawn:
        raise ValueError("Only text and graphics can be saved as an effect. A picture or a video belongs to this one video.")
    if len(drawn) > 30:
        raise ValueError("An effect can have up to 30 layers.")
    # the same check as for a video's layers, one at a time because they may overlap
    first = min(L._num(c.get("start"), 0.0, 0.0, 36000.0) for c in [*drawn, *(c for c, _ in sounds)])
    track = [{"id": "t0", "kind": "visual"}]
    out: list[dict] = []
    for i, c in enumerate(drawn):
        one, errors = L.validate({"tracks": track, "clips": [{**c, "id": f"c{i}", "track": "t0", "start": L._num(c.get("start"), 0.0, 0.0, 36000.0) - first}]}, 36000.0, {})
        if errors:
            raise ValueError(errors[0])
        out.append({k: v for k, v in one["clips"][0].items() if k not in ("id", "track")})
        if "keyframes" in out[-1]:                                   # they carry times of the video
            out[-1]["keyframes"] = [{**k, "time": round(k["time"] - first, 3)} for k in out[-1]["keyframes"]]
    item = {"id": f"mine-{uuid.uuid4().hex[:10]}", "name": " ".join(str(name or "").split())[:40] or "My effect", "group": "Yours", "clips": out,
            "sounds": [[sid, round(max(0.0, float(c["start"]) - first), 3), round(float(c["dur"]), 3)] for c, sid in sounds]}
    with _mine_lock:
        items = mine()
        if len(items) >= MAX_MINE:
            raise ValueError(f"You have {MAX_MINE} effects of your own. Remove one first.")
        write_json(paths.DATA / MINE, {"items": [item, *items]})
    return item


def remove_mine(effect_id: str) -> bool:
    with _mine_lock:
        items = mine()
        keep = [x for x in items if x.get("id") != effect_id]
        if len(keep) == len(items):
            return False
        write_json(paths.DATA / MINE, {"items": keep})
    return True

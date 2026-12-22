"""The effects library: text looks, animations, transitions, motion graphics, picture effects and ready-made templates (docs/plans/PLAN-EFFECTS.MD).

`design/effects.json` names everything; the code that draws it is renderer/runtime/vt-fx.js + vt-graphics.js, the looks are vt-fx.css. The editor's
Effects tab, the layers (vt/layers.py) and the directors (module style.motion_kit) all read this one list.
"""
from __future__ import annotations

import re
from functools import lru_cache
from pathlib import Path
from typing import Any

from . import paths
from .util import read_json

KINDS = ("looks", "entrances", "loop", "exit", "transitions", "graphics", "effects", "templates")
RUNTIME = ("vt-motion.js", "vt-fx.js", "vt-graphics.js", "vt-map.js", "vt-layers.js", "vt-fx.css", "vt-layers.css")   # what a live tile in the editor needs, in this order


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


def fonts() -> tuple[str, ...]:
    return tuple(catalogue()["fonts"])


def entrances() -> frozenset[str]:
    from .visual_motion import catalogue as motion

    return frozenset(r["id"] for r in motion()["entrances"])


def kit() -> dict[str, list[dict]]:
    """The short list a director reads: what a layer may carry, by id, with its name and group."""
    return {k: [{"id": x["id"], "name": x["name"], "group": x["group"]} for x in catalogue()[k]] for k in ("looks", "loop", "exit", "graphics", "effects", "templates")}


def runtime_file(name: str) -> Path | None:
    if name == "gsap.min.js":
        return paths.RENDERER / "node_modules" / "gsap" / "dist" / "gsap.min.js"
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

"""The colours a look adds on top of a theme's named colours, so every style's colours can be changed.

extra: what vt-looks.css draws in its own colours (a frame, a planet, a second card colour), written there
       as var(--x1, #default), var(--x2, #default) ...; a theme's color.extra replaces them in order.
inks:  the inks a look prints pictures in (vt.js PIC); a theme's color.inks replaces them.

Both are read from the renderer files themselves, so the defaults shown in Themes are always what is drawn.
"""
from __future__ import annotations

import re
from functools import lru_cache

from . import paths

_LOOK = re.compile(r"\.look-([a-z0-9]+)")
_VAR = re.compile(r"var\(--x(\d+), (#[0-9A-F]{6})\)")
_PIC = re.compile(r"^\s+(\w+): \[([^\]]*)\],?\s*$")


@lru_cache(maxsize=1)
def table() -> dict[str, dict[str, list[str]]]:
    out: dict[str, dict[str, list[str]]] = {}
    look = None
    for line in (paths.RUNTIME / "vt-looks.css").read_text(encoding="utf-8").split("\n"):
        m = _LOOK.search(line)
        if m and not line.startswith((" ", "\t")):
            look = m.group(1)
        if not look:
            continue
        for n, hexv in _VAR.findall(line):
            ex = out.setdefault(look, {}).setdefault("extra", [])
            i = int(n) - 1
            ex.extend([""] * (i + 1 - len(ex)))
            ex[i] = ex[i] or hexv
    js = (paths.RUNTIME / "vt.js").read_text(encoding="utf-8")
    start = js.find("const PIC = {")
    block = js[start:js.find("\n  };", start)] if start >= 0 else ""
    for line in block.split("\n")[1:]:
        m = _PIC.match(line)
        if m:
            out.setdefault(m.group(1), {})["inks"] = re.findall(r'"(#[0-9A-Fa-f]{6})"', m.group(2))
    return out


def defaults(look: str) -> dict[str, list[str]]:
    d = table().get(look or "", {})
    return {"extra": list(d.get("extra", [])), "inks": list(d.get("inks", []))}


def fill(color: dict, look: str) -> dict:
    """A theme's colours with the look's own colours filled in where the theme has none (or a list for another look)."""
    d = defaults(look)
    for key in ("extra", "inks"):
        mine = color.get(key)
        if not d[key]:
            color.pop(key, None)
        elif not isinstance(mine, list) or len(mine) != len(d[key]):
            color[key] = d[key]
    return color


HEX = re.compile(r"^#[0-9A-Fa-f]{6}$")


def clean_overrides(colours: dict, look: str) -> dict:
    """A video's own colours, checked: a known colour name with a #RRGGBB value, or the look's lists at their own length."""
    from .schema import ThemeColors

    names = set(ThemeColors.model_fields) - {"extra", "inks"}
    d = defaults(look)
    out: dict = {}
    for k, v in (colours or {}).items():
        if k in names and isinstance(v, str) and HEX.match(v):
            out[k] = v.upper()
        elif k in ("extra", "inks") and isinstance(v, list) and d[k] and len(v) == len(d[k]) and all(isinstance(c, str) and HEX.match(c) for c in v):
            out[k] = [c.upper() for c in v]
        else:
            raise ValueError(f"colours: {k} is not a colour this style has")
    return out


def apply(theme, colours: dict):
    """The theme with a video's own colours laid over it (the theme file itself is not changed)."""
    if not colours:
        return theme
    c = theme.color.model_dump()
    c.update(colours)
    return theme.model_copy(update={"color": type(theme.color).model_validate(c)})

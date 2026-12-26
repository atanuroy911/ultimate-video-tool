"""Code-native shots (docs/plans/PLAN-CODE-NATIVE-EDITOR.MD, step C1).

A shot is a folder an agent (Claude Code, Codex, the director) or a template writes:

    <project>/shots/<id>/index.html      the shot: HTML/CSS/SVG, motion on a paused GSAP timeline in window.__timelines[<root id>]
    <project>/shots/<id>/shot.json       title, duration, size, the knobs it offers, who made it
    <project>/shots/<id>/overrides.json  every change made in the visual editor; the visual editor never rewrites index.html
    <project>/shots/<id>/assets/         its pictures, clips and sounds

`build()` turns a shot into a page the renderer can draw: the overrides are written in as CSS (order-free, so they work whatever the shot's own
script does) plus a small script for text, a Content-Security-Policy keeps the page off the network, and the runtime (GSAP, fonts) is copied in.
The overrides are checked value by value, so nothing in them can break out of the CSS or the page.
"""
from __future__ import annotations

import contextlib
import contextvars
import json
import logging
import math
import re
import threading
import shutil
import zlib
from pathlib import Path
from typing import Any, Optional

from . import paths

ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$")
KNOB = re.compile(r"^--[A-Za-z0-9][A-Za-z0-9_-]{0,63}$")
SAFE_CSS_VALUE = re.compile(r"^[A-Za-z0-9#%.,()\s'\"+/-]{1,200}$")        # no ; { } < > \ : nothing can close the rule or the tag
COLOUR = re.compile(r"^(#[0-9a-fA-F]{3,8}|(rgb|rgba|hsl|hsla)\([0-9.,%\s/-]{1,60}\)|[a-zA-Z]{3,30})$")
FONT = re.compile(r"^[A-Za-z0-9 ,'\"-]{1,120}$")
GRADIENT = re.compile(r"^(repeating-)?(linear|radial|conic)-gradient\([A-Za-z0-9#%.,()\s/-]{1,280}\)$")   # a gradient, never url()
BLUR = re.compile(r"^(none|blur\(\d{1,3}(\.\d+)?px\))$")
CSP = "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'"
MAX_TEXT = 2000

# What the visual editor may set on an element: name -> (CSS property, checker, unit)
STYLES: dict[str, tuple[str, Any, str]] = {
    "color": ("color", COLOUR, ""),
    "background": ("background", COLOUR, ""),
    "fontSize": ("font-size", "number", "px"),
    "fontWeight": ("font-weight", "weight", ""),
    "fontFamily": ("font-family", FONT, ""),
    "letterSpacing": ("letter-spacing", "number", "px"),
    "opacity": ("opacity", "unit", ""),
    # the rest of HyperFrames' Design panel (PLAN-ONE-EDITOR E1)
    "borderRadius": ("border-radius", "number", "px"),
    "borderWidth": ("border-width", "number", "px"),
    "borderStyle": ("border-style", frozenset({"none", "solid", "dashed", "dotted", "double"}), ""),
    "borderColor": ("border-color", COLOUR, ""),
    "boxShadow": ("box-shadow", "shadow", ""),
    "textShadow": ("text-shadow", "shadow", ""),
    "backgroundImage": ("background-image", GRADIENT, ""),
    "filter": ("filter", BLUR, ""),
    "backdropFilter": ("backdrop-filter", BLUR, ""),
    "mixBlendMode": ("mix-blend-mode", frozenset({"normal", "multiply", "screen", "overlay", "darken", "lighten", "soft-light", "difference",
                                                  "color-dodge", "color-burn", "hard-light", "exclusion", "hue", "saturation", "color", "luminosity"}), ""),
    "textAlign": ("text-align", frozenset({"left", "center", "right", "justify", "start", "end"}), ""),
    "textTransform": ("text-transform", frozenset({"none", "uppercase", "lowercase", "capitalize"}), ""),
    "lineHeight": ("line-height", "number", ""),
}


class ShotError(ValueError):
    """A shot or its overrides cannot be used; the message says what to fix."""


def _number(v: Any, what: str, lo: float = -100000, hi: float = 100000) -> float:
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or not lo <= v <= hi:
        raise ShotError(f"{what} must be a number from {lo:g} to {hi:g}")
    return float(v)


def check_overrides(raw: Any) -> dict:
    """The overrides as the editor may write them, or ShotError. Unknown fields are refused rather than ignored, so a mistake is seen."""
    if raw in (None, ""):
        return {"knobs": {}, "elements": {}}
    if not isinstance(raw, dict) or set(raw) - {"knobs", "elements", "version"}:
        raise ShotError("overrides hold only 'knobs' and 'elements'")
    knobs: dict[str, str] = {}
    for k, v in (raw.get("knobs") or {}).items():
        if not KNOB.match(str(k)):
            raise ShotError(f"knob '{k}' must be a CSS variable name like --accent")
        if not isinstance(v, str) or not SAFE_CSS_VALUE.match(v):
            raise ShotError(f"knob {k}: '{v}' is not a plain CSS value")
        knobs[k] = v
    elements: dict[str, dict] = {}
    for eid, e in (raw.get("elements") or {}).items():
        if not ID.match(str(eid)):
            raise ShotError(f"element id '{eid}' must be letters, digits, - or _")
        if not isinstance(e, dict) or set(e) - {"text", "x", "y", "scale", "rotate", "hidden", "style"}:
            raise ShotError(f"element {eid}: only text, x, y, scale, rotate, hidden and style can be changed")
        out: dict[str, Any] = {}
        if "text" in e:
            if not isinstance(e["text"], str) or len(e["text"]) > MAX_TEXT:
                raise ShotError(f"element {eid}: text must be text of at most {MAX_TEXT} characters")
            out["text"] = e["text"]
        for key, lo, hi in (("x", -10000, 10000), ("y", -10000, 10000), ("scale", 0.01, 50), ("rotate", -3600, 3600)):
            if key in e:
                out[key] = _number(e[key], f"element {eid}: {key}", lo, hi)
        if "hidden" in e:
            if not isinstance(e["hidden"], bool):
                raise ShotError(f"element {eid}: hidden is true or false")
            out["hidden"] = e["hidden"]
        style = e.get("style") or {}
        if not isinstance(style, dict) or set(style) - set(STYLES):
            raise ShotError(f"element {eid}: style may set {', '.join(STYLES)}")
        good: dict[str, Any] = {}
        for name, v in style.items():
            _, check, _ = STYLES[name]
            if isinstance(v, str) and re.search(r"url\s*\(|expression|image-set|element\s*\(", v, re.I):
                raise ShotError(f"element {eid}: {name} may not load anything")
            if check == "number":
                good[name] = _number(v, f"element {eid}: {name}", -1000, 2000)
            elif check == "unit":
                good[name] = _number(v, f"element {eid}: {name}", 0, 1)
            elif isinstance(check, frozenset):
                if v not in check:
                    raise ShotError(f"element {eid}: {name} is one of {', '.join(sorted(check))}")
                good[name] = v
            elif check == "shadow":
                if not isinstance(v, str) or not SAFE_CSS_VALUE.match(v) or re.search(r"url|expression|image", v, re.I):
                    raise ShotError(f"element {eid}: {name} '{v}' is not a plain shadow")
                good[name] = v
            elif check == "weight":
                w = _number(float(v) if isinstance(v, str) and v.isdigit() else v, f"element {eid}: fontWeight", 100, 900)
                good[name] = int(w)
            elif not isinstance(v, str) or not check.match(v):
                raise ShotError(f"element {eid}: {name} '{v}' is not allowed")
            else:
                good[name] = v
        if good:
            out["style"] = good
        elements[str(eid)] = out
    return {"knobs": knobs, "elements": elements}


def _fmt(n: float) -> str:
    return f"{n:.4f}".rstrip("0").rstrip(".") if n != int(n) else str(int(n))


def overrides_css(o: dict) -> str:
    """The checked overrides as one style sheet. `translate`/`scale`/`rotate` are separate CSS properties from `transform`, so they add to the
    shot's own animation instead of replacing it. !important beats the shot's own rules; the shot's script animates `transform`, never these."""
    rules = []
    if o["knobs"]:
        rules.append(":root{" + "".join(f"{k}:{v} !important;" for k, v in o["knobs"].items()) + "}")
    for eid, e in o["elements"].items():
        decl = []
        if e.get("hidden"):
            decl.append("display:none")
        if "x" in e or "y" in e:
            decl.append(f"translate:{_fmt(e.get('x', 0))}px {_fmt(e.get('y', 0))}px")
        if "scale" in e:
            decl.append(f"scale:{_fmt(e['scale'])}")
        if "rotate" in e:
            decl.append(f"rotate:{_fmt(e['rotate'])}deg")
        for name, v in (e.get("style") or {}).items():
            prop, _, unit = STYLES[name]
            decl.append(f"{prop}:{_fmt(v) + unit if isinstance(v, (int, float)) else v}")
        if decl:
            rules.append(f'[data-vt-id="{eid}"]{{' + "".join(d + " !important;" for d in decl) + "}")
    return "\n".join(rules)


def _text_script(o: dict) -> str:
    texts = {eid: e["text"] for eid, e in o["elements"].items() if "text" in e}
    if not texts:
        return ""
    payload = json.dumps(texts, ensure_ascii=False).replace("</", "<\\/").replace("<!--", "<\\!--")
    return ("<script>(function(t){for(var k in t){var e=document.querySelector('[data-vt-id=\"'+k+'\"]');if(e)e.textContent=t[k];}})(" + payload + ");</script>")


def read_json(path: Path, default: Any) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return default
    except (OSError, ValueError) as e:
        raise ShotError(f"{path.name} cannot be read: {e}") from e


def save_overrides(shot_dir: Path, raw: Any) -> dict:
    o = check_overrides(raw)
    tmp = shot_dir / "overrides.json.tmp"
    tmp.write_text(json.dumps({"version": 1, **o}, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(shot_dir / "overrides.json")
    return o


def info(shot_dir: Path) -> dict:
    """shot.json with its defaults; the size and duration fall back to what index.html's root says."""
    return info_of(shot_dir.name, (shot_dir / "index.html").read_text(encoding="utf-8"), read_json(shot_dir / "shot.json", {}))


def info_of(shot_id: str, html: str, meta: Optional[dict] = None) -> dict:
    meta = meta or {}
    # either kind of quote: a whole film of seven good scenes was refused for data-width='1920' (2026-12-25)
    root = re.search(r"""<[a-z][^>]*\bdata-composition-id=(["'])[^"']+\1[^>]*>""", html)
    if not root:
        raise ShotError("index.html needs one root element with data-composition-id, data-start, data-duration, data-width and data-height")
    attrs = {k: v for k, _, v in re.findall(r"""data-([a-z-]+)=(["'])(.*?)\2""", root.group(0))}
    try:
        duration = float(meta.get("duration") or attrs["duration"])
        width, height = int(meta.get("width") or attrs["width"]), int(meta.get("height") or attrs["height"])
    except (KeyError, ValueError) as e:
        raise ShotError("the root element needs data-duration, data-width and data-height") from e
    if not (0 < duration <= 600 and 16 <= width <= 4096 and 16 <= height <= 4096):
        raise ShotError("data-duration must be 0 to 600 seconds and data-width / data-height 16 to 4096 pixels")
    return {"id": shot_id, "title": meta.get("title") or shot_id, "duration": duration, "width": width, "height": height,
            "root": attrs.get("composition-id", "root"), "knobs": meta.get("knobs") or [], "made_by": meta.get("made_by") or "", "prompt": meta.get("prompt") or ""}


# ---- the person's own pictures and recordings inside a shot, and the 3D stage (docs/plans/PLAN-APP-FILM.MD)
STAGE_JS = "vt-stage.js"
MEDIA = re.compile(r"""(?<=["'`(])media:([A-Za-z0-9_-]{1,80})(?:@(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?))?(?=["'`)])""")
CLIP_FPS, CLIP_LONGEST, CLIP_SIDE, PICTURE_SIDE = 30, 20.0, 1280, 2400           # frames a second, seconds of one piece, the longer side of a frame and of a picture


def media_names(html: str) -> list[tuple[str, str, Optional[tuple[float, float]]]]:
    """What a shot shows of the project's media bin: (the name as written, the media id, the piece of a recording in seconds)."""
    out: dict[str, tuple[str, str, Optional[tuple[float, float]]]] = {}
    for m in MEDIA.finditer(html):
        out.setdefault(m.group(0), (m.group(0), m.group(1), (float(m.group(2)), float(m.group(3))) if m.group(2) else None))
    return list(out.values())


def _bin(shot_dir_: Path) -> dict[str, Any]:
    from .project import Project

    p = Project(shot_dir_.parent.parent.name, shot_dir_.parent.parent.parent)
    return {m.id: m for m in p.meta().media} if p.meta_path.exists() else {}


def media_problems(html: str, media: dict[str, Any]) -> list[str]:
    """Pictures a shot names that the video does not have, and pieces of a recording that are not there."""
    out = []
    for name, mid, piece in media_names(html):
        m = media.get(mid)
        if m is None or m.kind == "audio":
            out.append(f"it shows '{name}', but the video has no such picture" + (f" (it has: {', '.join(k for k, v in media.items() if v.kind != 'audio')})" if media else ""))
        elif piece and m.kind == "image":
            out.append(f"'{name}': {mid} is a picture, so it has no seconds; write 'media:{mid}'")
        elif piece and not (piece[0] < piece[1] <= m.duration + 0.05):
            out.append(f"'{name}': the recording runs from 0 to {m.duration:g} s")
        elif m.kind != "image" and (piece[1] - piece[0] if piece else m.duration) > CLIP_LONGEST:
            out.append(f"'{name}': one piece of a recording is at most {CLIP_LONGEST:g} s; name the part you need, like 'media:{mid}@2-8.5'")
    return out


def _clip_frames(src: Path, a: float, b: float, keep: Path) -> list[Path]:
    """A piece of a recording as single pictures, made once. By time, so a recording with an uneven rate keeps its pace."""
    from .util import find_tool, run

    done = keep / "done"
    if not done.exists():
        shutil.rmtree(keep, ignore_errors=True)
        keep.mkdir(parents=True)
        run([find_tool("ffmpeg"), "-y", "-v", "error", "-threads", "2", "-ss", f"{a:.3f}", "-t", f"{max(0.04, b - a):.3f}", "-i", str(src), "-an",
             "-vf", f"fps={CLIP_FPS},scale='min(iw,{CLIP_SIDE})':'min(ih,{CLIP_SIDE})':force_original_aspect_ratio=decrease", "-q:v", "3", str(keep / "%05d.jpg")])
        done.touch()
    return sorted(keep.glob("*.jpg"))


def _picture(src: Path, side: int = PICTURE_SIDE) -> tuple[str, int, int]:
    import base64
    import io

    from PIL import Image

    with Image.open(src) as im:
        w, h = im.size
        if max(w, h) <= side and src.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp"):
            return _data_uri(src), w, h
        im = im.convert("RGBA" if im.mode in ("RGBA", "LA", "P") else "RGB")
        im.thumbnail((side, side))
        buf = io.BytesIO()
        im.save(buf, **({"format": "PNG"} if im.mode == "RGBA" else {"format": "JPEG", "quality": 88}))
        return f"data:image/{'png' if im.mode == 'RGBA' else 'jpeg'};base64," + base64.b64encode(buf.getvalue()).decode("ascii"), im.width, im.height


def media_script(shot_dir_: Path, html: str, *, light: bool = False) -> str:
    """window.VT_MEDIA: every picture and piece of a recording that this shot names, inside the page itself (a page opened from a file may not read
    its neighbours into a 3D picture). light: the editor's page, with a few small frames of each recording."""
    names = media_names(html)
    if not names:
        return ""
    media, root = _bin(shot_dir_), shot_dir_.parent.parent
    bad = media_problems(html, media)
    if bad:
        raise ShotError(f"shot {shot_dir_.name}: " + "; ".join(bad))
    out = {}
    for name, mid, piece in names:
        m = media[mid]
        src = root / m.file
        if m.kind == "image":
            uri, w, h = _picture(src, 1200 if light else PICTURE_SIDE)
            out[name] = {"src": uri, "w": w, "h": h}
            continue
        a, b = piece or (0.0, m.duration)
        st = src.stat()
        frames_ = _clip_frames(src, a, b, shot_dir_.parent / ".clips" / f"{mid}-{int(a * 1000)}-{int(b * 1000)}-{st.st_size:x}-{st.st_mtime_ns:x}")
        if not frames_:
            raise ShotError(f"shot {shot_dir_.name}: '{name}' has no picture in it")
        use = [f for i, f in enumerate(frames_) if i % 10 == 0 or i == len(frames_) - 1] if light else frames_
        got = [_picture(f, 640) if light else (_data_uri(f), 0, 0) for f in use]
        k = min(1.0, CLIP_SIDE / max(m.width, m.height, 1))
        out[name] = {"frames": [g[0] for g in got], "fps": max(0.1, (len(use) - 1) / max(0.04, b - a)), "w": round(m.width * k), "h": round(m.height * k)}
    return "window.VT_MEDIA=" + json.dumps(out) + ";"


NETWORK = re.compile(r"""(?:src|href)\s*=\s*["']?\s*(?:https?:)?//|url\(\s*["']?\s*(?:https?:)?//|@import|\bfetch\s*\(|XMLHttpRequest|WebSocket\s*\(""", re.I)


FOR_SHAPE = re.compile(r"--(\d{1,2})x(\d{1,2})$")


def shape_of(shot_id: str) -> Optional[tuple[int, int]]:
    """The frame of a shot written for one shape of the video ('price--16x9'), or None for an ordinary shot."""
    from .compose.composer import FORMATS

    m = FOR_SHAPE.search(shot_id or "")
    f = FORMATS.get(f"{m.group(1)}:{m.group(2)}") if m else None
    return (f["width"], f["height"]) if f else None


def shape_id(shot_id: str, aspect: str) -> str:
    return f"{shot_id}--{aspect.replace(':', 'x')}"


def source_mark(shot_dir_: Path) -> str:
    """What a drawing for another shape was made from: the page and the person's edits. When it changes, that drawing is out of date."""
    o = check_overrides(read_json(shot_dir_ / "overrides.json", {}))
    return f"{zlib.crc32((shot_dir_ / 'index.html').read_bytes() + json.dumps(o, sort_keys=True).encode()):08x}"


def for_shape(project, shot_id: str, aspect: str) -> str:
    """The shot to draw in this shape: 'price--16x9' when somebody wrote it for the wide version, otherwise 'price' itself."""
    own = shape_id(shot_id, aspect)
    return own if ID.match(own) and (shot_dir(project, own) / "index.html").exists() else shot_id


def without_shape(project, aspect: str) -> list[str]:
    """The drawn scenes of this video that have no drawing of their own for this shape (they are shown whole, on the style's ground), or whose drawing
    was made from a page that has changed since. One written by hand, with no mark of what it was made from, counts as current."""
    p = project.scenes()
    if not p or aspect == project.meta().aspect:
        return []
    def missing(sid: str) -> bool:
        own = for_shape(project, sid, aspect)
        if own == sid:
            return True
        made_from = read_json(shot_dir(project, own) / "shot.json", {}).get("made_from")
        return bool(made_from) and (shot_dir(project, sid) / "index.html").exists() and made_from != source_mark(shot_dir(project, sid))
    return [sid for sid in dict.fromkeys(s.shot for s in p.scenes if getattr(s, "shot", None)) if missing(sid)]


def under_captions(texts: list[dict]) -> list[dict]:
    """The texts of a drawn 9:16 scene (facts) that stand where its caption line is, with what to do about each."""
    return [{"t": x["at"], "says": f'the text "{x["id"]}" stands where the captions are (72 to 78 % of the height): move it up, or if the scene '
             "says every word itself, turn its captions off (captions: false)"} for x in texts if 0.72 < x.get("low", 0) <= 0.82]


def problems(shot_id: str, html: str, *, aspect_size: Optional[tuple[int, int]] = None) -> list[str]:
    """What a director must fix before a shot can be used, in words it can act on. Empty when the shot is good."""
    out: list[str] = []
    if not ID.match(shot_id or ""):
        out.append(f"shot id '{shot_id}' must be letters, digits, - or _")
    try:
        i = info_of(shot_id, html)
    except ShotError as e:
        return out + [f"shot {shot_id}: {e}"]
    aspect_size = shape_of(shot_id) or aspect_size
    if aspect_size and (i["width"], i["height"]) != aspect_size:
        out.append(f"shot {shot_id}: data-width/data-height are {i['width']}x{i['height']}; this video is {aspect_size[0]}x{aspect_size[1]}")
    if NETWORK.search(html):
        out.append(f"shot {shot_id}: it reaches for the network (a web address, @import, fetch or a socket). A shot runs offline: use runtime/gsap.min.js, the fonts in fonts/fonts.css, and inline SVG or CSS for pictures")
    if "__timelines" not in html and not (STAGE_JS in html and re.search(r"\.start\(\s*\w+", html)):
        out.append(f"shot {shot_id}: register its paused GSAP timeline as window.__timelines['{i['root']}'] so the renderer can seek it")
    if re.search(r"\b(setTimeout|setInterval|requestAnimationFrame|Date\.now|new Date|Math\.random)\b", html):
        out.append(f"shot {shot_id}: motion must come from the paused timeline only (no setTimeout, setInterval, requestAnimationFrame, Date or Math.random), so every frame is the same each time it is drawn")
    if not ids_in(html) and STAGE_JS not in html:
        out.append(f"shot {shot_id}: give every text and every main shape a data-vt-id so the person can select and change it without code")
    return out


def ids_in(html: str) -> list[str]:
    """The element ids the visual editor can select."""
    return list(dict.fromkeys(re.findall(r"""data-vt-id=["']([A-Za-z0-9_-]+)["']""", html)))


def theme_vars(project, size: Optional[tuple[int, int]] = None, *, with_stage: bool = True) -> dict[str, str]:
    """The video's look as CSS variables every shot can use (--vt-bg, --vt-ink, --vt-accent, --vt-font-headline ...), so a theme change restyles the shots too."""
    from .compose.composer import FORMATS

    try:
        t = project.theme(project.meta().theme)
    except Exception:                                   # noqa: BLE001  a shot still draws with its own colours
        return {}
    c = t.color
    fam = lambda names: ", ".join(f"'{n}'" for n in (names or [])) + ", sans-serif"
    out = {"--vt-bg": c.bg, "--vt-bg2": c.bg2 or c.bg, "--vt-ink": c.ink, "--vt-muted": c.muted, "--vt-accent": c.accent, "--vt-accent2": c.accent2,
           "--vt-card": c.card, "--vt-card-border": c.card_border, "--vt-font-headline": fam(t.font.headline), "--vt-font-body": fam(t.font.body)}
    if with_stage:
        f = FORMATS.get(project.meta().aspect)
        out["--vt-stage"] = stage(project, t, size or (f["width"], f["height"])) if f else ""
    return {k: v for k, v in out.items() if isinstance(v, str) and SAFE_CSS_VALUE.match(v)}


STAGE = re.compile(r"url\((stage-[0-9a-f]{16}\.png)\)")
_STAGE_LOCK = threading.Lock()


def stage(project, theme, size: tuple[int, int]) -> str:
    """The ground every other scene of this video stands on (the style's grid, paper, rays, board ...), as a picture for the drawn ones: the value of
    --vt-stage. Drawn once per look and frame. Empty when it cannot be drawn: the shot then has the plain colour."""
    import hashlib

    try:
        data = theme.model_dump()
        code = b"".join((paths.RUNTIME / n).read_bytes() for n in ("vt-looks.css", "vt.css"))
        name = "stage-" + hashlib.sha1(json.dumps([data, size], sort_keys=True, default=str).encode() + code).hexdigest()[:16] + ".png"
        out = project.dir / "shots" / ".stage" / name
        with _STAGE_LOCK:
            if not out.exists():
                _draw_stage(theme, size, out)
        return f"url({name})"
    except Exception as e:                                          # noqa: BLE001
        _log.warning("the style's ground could not be drawn for the shots: %s", str(e)[:300])
        return ""


def _draw_stage(theme, size: tuple[int, int], out: Path) -> None:
    import tempfile

    from .compose.composer import FORMATS, resolve_composition, write_composition
    from .render.hyperframes import probe
    from .schema import Beat, Beats, Scene, ScenesFile, Transcript, Word

    aspect = next(a for a, f in FORMATS.items() if (f["width"], f["height"]) == size)
    tr = Transcript(language="en", words=[Word(id="w1", text="x", start=0.1, end=3.5)])
    beats = Beats(beats=[Beat(id="b1", word_ids=["w1"], start=0.1, end=3.5, text="x")])
    data = resolve_composition(ScenesFile(scenes=[Scene(id="ground", beats=["b1"], elements=[])]), tr, beats, theme, aspect, 4)
    data["captions_enabled"] = False
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="vt-stage-") as tmp:
        write_composition(Path(tmp), data, theme, "ground")
        # only the ground itself: grain, frames and other things the look lays over every scene are drawn over the shots too
        only = "(() => { const b = document.querySelector('.bg'); if (!b) return false; Array.from(b.parentElement.children).forEach((e) => { if (e !== b) e.style.visibility = 'hidden'; }); return true; })()"
        part = out.with_suffix(".part.png")
        if not probe(Path(tmp), only, 2.0, part):
            raise ShotError("the page has no ground of its own")
        part.replace(out)
    for old in sorted(out.parent.glob("stage-*.png"), key=lambda p: p.stat().st_mtime, reverse=True)[4:]:
        old.unlink(missing_ok=True)


def build(shot_dir: Path, out_dir: Path, overrides: Optional[dict] = None, *, editor: bool = False, theme: Optional[dict] = None) -> Path:
    """A render-ready copy of the shot in out_dir: index.html with the CSP, the video's theme variables, the overrides and the runtime. Returns out_dir.
    editor=True: the page for the visual editor, without the saved edits (the editor sends them live) and with the bridge it talks to."""
    html = (shot_dir / "index.html").read_text(encoding="utf-8")
    if editor:
        overrides = {}
    info(shot_dir)                                                           # refuse a shot the renderer cannot time
    o = check_overrides(overrides if overrides is not None else read_json(shot_dir / "overrides.json", {}))
    themed = "".join(f"{k}:{v};" for k, v in (theme or {}).items() if KNOB.match(k) and SAFE_CSS_VALUE.match(v))
    head = (f'<meta http-equiv="Content-Security-Policy" content="{CSP}">\n' + (f'<style id="vt-theme">:root{{{themed}}}</style>\n' if themed else "")
            + f'<style id="vt-overrides">\n{overrides_css(o)}\n</style>\n')
    if re.search(r"</head>", html, re.I):
        html = re.sub(r"</head>", lambda m: head + m.group(0), html, count=1, flags=re.I)
    else:
        html = head + html
    text = _text_script(o)
    if text:
        # Text goes in before the shot's first script in the body, so a timeline built from the text (split words, measured widths) sees the new text.
        body = re.search(r"<body[^>]*>", html, re.I)
        start = body.end() if body else 0
        first = re.search(r"<script\b", html[start:], re.I)
        at = start + first.start() if first else (re.search(r"</body>", html, re.I) or re.search(r"$", html)).start()
        html = html[:at] + text + "\n" + html[at:]
    ground = STAGE.search((theme or {}).get("--vt-stage", ""))
    ground_file = shot_dir.parent / ".stage" / ground.group(1) if ground else None
    if ground_file and ground_file.exists():
        # a shot that leaves its ground in the theme's own colour stands on the style's real ground; one with a colour of its own keeps it
        put = _script("(function(){var s=getComputedStyle,p=document.createElement('i');p.style.cssText='position:absolute;background:var(--vt-bg)';document.body.appendChild(p);"
                      "var c=s(p).backgroundColor;p.remove();var r=document.querySelector('[data-composition-id]'),b=document.body,g='rgba(0, 0, 0, 0)';"
                      "var own=[r,b,document.documentElement].filter(function(e){return e&&(s(e).backgroundImage!=='none'||s(e).backgroundColor!==g)});"
                      "if(own.some(function(e){return s(e).backgroundImage!=='none'||s(e).backgroundColor!==c}))return;"
                      "if(r)r.style.background='transparent';b.style.background='transparent';"
                      f"document.documentElement.style.background='url(runtime/{ground.group(1)}) 0 0 / '+r.dataset.width+'px '+r.dataset.height+'px no-repeat';}})();")
        end = re.search(r"</body>", html, re.I)
        html = html[:end.start()] + put + "\n" + html[end.start():] if end else html + put
    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True)
    if (shot_dir / "assets").is_dir():
        shutil.copytree(shot_dir / "assets", out_dir / "assets")
    rt = out_dir / "runtime"
    rt.mkdir()
    gsap = paths.RENDERER / "node_modules" / "gsap" / "dist" / "gsap.min.js"
    if gsap.exists():
        shutil.copy(gsap, rt / "gsap.min.js")
    if ground_file and ground_file.exists():
        shutil.copy(ground_file, rt / ground_file.name)
    if STAGE_JS in html:
        shutil.copy(paths.RUNTIME / STAGE_JS, rt / STAGE_JS)
    script = media_script(shot_dir, html, light=editor)
    if script:                                                              # before every script of the shot
        (rt / "media.js").write_text(script, encoding="utf-8")
        table = json.loads(script[len("window.VT_MEDIA="):-1])
        html = re.sub(r"""(<img\b[^>]*?\bsrc=["'])(media:[^"']+)(["'])""", lambda m: m.group(1) + (table[m.group(2)].get("src") or table[m.group(2)]["frames"][0]) + m.group(3), html, flags=re.I)
        html = re.sub(r"""url\((["']?)(media:[^"')]+)\1\)""", lambda m: "url(" + (table[m.group(2)].get("src") or table[m.group(2)]["frames"][0]) + ")", html)
        html = re.sub(r"<script\b", '<script src="runtime/media.js"></script>\n<script', html, count=1, flags=re.I)
    fonts = paths.FONTS
    if fonts.is_dir():
        shutil.copytree(fonts, out_dir / "fonts", dirs_exist_ok=True)
    if editor:
        for name in (STAGE_JS, "media.js"):
            if (rt / name).exists():
                code = _script((rt / name).read_text(encoding="utf-8"))
                html = re.sub(rf'<script\s+src="runtime/{re.escape(name)}"\s*>\s*</script>', lambda m: code, html, flags=re.I)     # noqa: B023
        html = self_contained(html, shot_dir)
    (out_dir / "index.html").write_text(html, encoding="utf-8")
    return out_dir


INLINE_MAX = 8_000_000            # a picture larger than this stays a file in the editor's page (it would make the page too big to send)


def _data_uri(p: Path) -> str:
    import base64
    import mimetypes

    kind = mimetypes.guess_type(p.name)[0] or ("font/woff2" if p.suffix == ".woff2" else "application/octet-stream")
    return f"data:{kind};base64," + base64.b64encode(p.read_bytes()).decode("ascii")


def _script(js: str) -> str:
    return "<script>" + re.sub(r"</script", r"<\/script", js, flags=re.I) + "</script>"


def self_contained(html: str, shot_dir: Path) -> str:
    """The visual editor's page asks the network for nothing: it runs in a sandboxed frame with no origin, which our local proxy would refuse.
    GSAP and the bridge go in as scripts, only the fonts the shot names go in as data, and its pictures too (up to INLINE_MAX each)."""
    gsap = paths.RENDERER / "node_modules" / "gsap" / "dist" / "gsap.min.js"
    if gsap.exists():
        html = re.sub(r'<script\s+src="runtime/gsap\.min\.js"\s*>\s*</script>', lambda m: _script(gsap.read_text(encoding="utf-8")), html, flags=re.I)
    css_path = paths.FONTS / "fonts.css"
    if css_path.exists():
        css = css_path.read_text(encoding="utf-8")
        named = {n.strip().strip("'\"").lower() for decl in re.findall(r"font-family\s*:\s*([^;}\n]+)", html, re.I) for n in decl.split(",")}
        faces = []
        for block in re.findall(r"@font-face\s*\{[^}]*\}", css):
            fam = re.search(r"font-family:\s*'([^']+)'", block)
            src = re.search(r"url\(\./([^)]+)\)", block)
            if fam and src and fam.group(1).lower() in named and (paths.FONTS / src.group(1)).is_file():
                faces.append(block.replace(src.group(0), "url(" + _data_uri(paths.FONTS / src.group(1)) + ")"))
        html = re.sub(r'<link[^>]+href="fonts/fonts\.css"[^>]*>', lambda m: "<style>" + "\n".join(faces) + "</style>", html, flags=re.I)
    def inline_stage(m):
        f = shot_dir.parent / ".stage" / m.group(1)
        return "url(" + (_data_uri(f) if f.is_file() else "") + ")"
    html = re.sub(r"url\(runtime/(stage-[0-9a-f]{16}\.png)\)", inline_stage, html)
    assets = shot_dir / "assets"

    def inline_asset(m):
        f = (assets / m.group(2)).resolve()
        if assets.is_dir() and assets.resolve() in f.parents and f.is_file() and f.stat().st_size <= INLINE_MAX:
            return m.group(1) + _data_uri(f)
        return m.group(0)
    html = re.sub(r"""((?:src|href)=["']|url\(["']?)assets/([A-Za-z0-9._/-]{1,200})""", inline_asset, html)
    bridge = _script((paths.RUNTIME / "vt-shot-bridge.js").read_text(encoding="utf-8"))
    end = re.search(r"</body>", html, re.I)
    return html[:end.start()] + bridge + "\n" + html[end.start():] if end else html + bridge


def render(shot_dir: Path, out: Path, *, fps: int = 30, gpu: bool = True, theme: Optional[dict] = None) -> Path:
    """The shot as a silent MP4, with its overrides."""
    from .render.hyperframes import render_silent

    work = out.parent / (out.stem + ".build")
    build(shot_dir, work, theme=theme)
    return render_silent(work, out, fps=fps, gpu=gpu)


def facts(shot_dir_: Path, theme: Optional[dict] = None) -> dict:
    """What the shot shows and when, measured on its real page (renderer/scripts/shot-facts.mjs): {duration, texts, shapes, changes, faults}. Kept until the
    shot changes. Empty when it cannot be measured: a check must never stop a video."""
    from .render import frames as F
    from .render.hyperframes import _browser
    from .util import find_tool, run

    script, inside = (paths.RENDERER / "scripts" / n for n in ("shot-facts.mjs", "shot-facts-page.mjs"))
    kept = shot_dir_ / "render" / f"{fingerprint(shot_dir_, 30, theme)}.facts-{zlib.crc32(inside.read_bytes()):08x}.json"
    if kept.exists():
        return read_json(kept, {})
    import tempfile

    try:
        with tempfile.TemporaryDirectory(prefix="vt-shot-") as tmp:
            page = build(shot_dir_, Path(tmp) / "shot", theme=theme)
            got = F.or_else(lambda: F.shot_facts(page), lambda: json.loads(run([find_tool("node"), str(script), _browser(), str(page)]).strip().splitlines()[-1]))
        kept.parent.mkdir(parents=True, exist_ok=True)
        kept.write_text(json.dumps(got, ensure_ascii=False), encoding="utf-8")
        return got
    except Exception as e:                                          # noqa: BLE001
        _log.warning("shot %s could not be measured: %s", shot_dir_.name, str(e)[:300])
        return {}


def facts_of(project, shot_ids: list[str]) -> dict[str, dict]:
    """facts() of several shots, two at a time."""
    from concurrent.futures import ThreadPoolExecutor

    theme = theme_vars(project)
    ids = [s for s in dict.fromkeys(shot_ids) if (shot_dir(project, s) / "index.html").exists()]
    with ThreadPoolExecutor(2) as pool:
        return dict(zip(ids, pool.map(lambda s: facts(shot_dir(project, s), theme), ids)))


def frames(shot_dir: Path, out_dir: Path, times: list[float], *, overrides: Optional[dict] = None, gpu: bool = False, theme: Optional[dict] = None) -> list[Path]:
    """PNG frames at these times (software drawing by default, so two runs give the same pixels)."""
    from .render.hyperframes import snapshot

    work = out_dir.parent / (out_dir.name + ".build")
    build(shot_dir, work, overrides, theme=theme)
    return snapshot(work, out_dir, times, gpu=gpu)


# --------------------------------------------------------------------------- shots in a project (C2)

def shot_dir(project, shot_id: str) -> Path:
    if not ID.match(shot_id or ""):
        raise ShotError(f"shot id '{shot_id}' must be letters, digits, - or _")
    return project.dir / "shots" / shot_id


def list_shots(project) -> list[dict]:
    root = project.dir / "shots"
    out = []
    for d in sorted(root.iterdir()) if root.is_dir() else []:
        if d.is_dir() and ID.match(d.name) and (d / "index.html").exists():
            try:
                out.append(info(d))
            except ShotError as e:
                out.append({"id": d.name, "error": str(e)})
    return out


def fingerprint(shot_dir_: Path, fps: int = 30, theme: Optional[dict] = None) -> str:
    """Changes whenever anything that affects the picture changes: the code, the edits, shot.json, the assets, the frame rate, the video's theme."""
    import hashlib

    h = hashlib.sha1(f"v1|{fps}|{json.dumps(theme or {}, sort_keys=True)}".encode())
    for name in ("index.html", "overrides.json", "shot.json"):
        p = shot_dir_ / name
        h.update(name.encode() + b"\0" + (p.read_bytes() if p.exists() else b"") + b"\0")
    html = (shot_dir_ / "index.html").read_text(encoding="utf-8") if (shot_dir_ / "index.html").exists() else ""
    if STAGE_JS in html:
        h.update(str(zlib.crc32((paths.RUNTIME / STAGE_JS).read_bytes())).encode())
    if media_names(html):
        have = _bin(shot_dir_)
        for _, mid, _ in media_names(html):
            f = shot_dir_.parent.parent / have[mid].file if mid in have else None
            h.update(f"{mid}|{f.stat().st_size}|{f.stat().st_mtime_ns}".encode() if f and f.exists() else mid.encode())
    assets = shot_dir_ / "assets"
    for p in sorted(assets.rglob("*")) if assets.is_dir() else []:
        if p.is_file():
            st = p.stat()
            h.update(f"{p.relative_to(assets).as_posix()}|{st.st_size}|{st.st_mtime_ns}".encode())
    return h.hexdigest()[:16]


_RENDER_LOCKS: dict[str, "threading.Lock"] = {}
_LOCKS_GUARD = threading.Lock()


def _render_lock(shot_dir_: Path) -> "threading.Lock":
    with _LOCKS_GUARD:
        return _RENDER_LOCKS.setdefault(str(shot_dir_.resolve()).lower(), threading.Lock())


def cached_render(shot_dir_: Path, *, fps: int = 30, gpu: bool = True, theme: Optional[dict] = None) -> Path:
    """The shot's MP4, drawn again only when something in it changed. Older renders of the shot are removed.
    One render of a shot at a time: a finished render clears the shot's other build folders, which another request may be drawing from
    (seen 2026-12-02: "Entry file not found ... .build/index.html" when two plan changes came close together)."""
    with _render_lock(shot_dir_):
        return _cached_render(shot_dir_, fps=fps, gpu=gpu, theme=theme)


def _smoother(shot_dir_: Path, theme: Optional[dict]) -> Optional[Path]:
    """The shot as it is now, already drawn at a higher rate for an export. It shows everything the usual one does: after a 60 fps export every scene was
    drawn a second time only to put the editor's preview back (2026-12-25)."""
    for f in (shot_dir_ / "render").glob("*fps.mp4"):
        rate = int(re.search(r"-(\d+)fps$", f.stem).group(1)) if re.search(r"-\d+fps$", f.stem) else 0
        if rate > 30 and f.stat().st_size > 0 and f.stem == f"{fingerprint(shot_dir_, rate, theme)}-{rate}fps":
            return f
    return None


def _cached_render(shot_dir_: Path, *, fps: int = 30, gpu: bool = True, theme: Optional[dict] = None) -> Path:
    out_dir = shot_dir_ / "render"
    kind = "" if fps == 30 else f"-{fps}fps"                                 # an export at another rate stays beside the editor's own render
    out = out_dir / f"{fingerprint(shot_dir_, fps, theme)}{kind}.mp4"
    if out.exists() and out.stat().st_size > 0:
        return out
    ready = _smoother(shot_dir_, theme) if fps == 30 else None
    if ready:
        return ready
    render(shot_dir_, out, fps=fps, gpu=gpu, theme=theme)
    for old in out_dir.iterdir():
        if old != out and old.suffix in (".mp4", ".json", ".log") and not old.name.startswith(out.stem) and bool(re.search(r"-\d+fps\b", old.name)) == bool(kind):
            old.unlink(missing_ok=True)
        elif old.is_dir() and old.name.endswith(".build"):
            shutil.rmtree(old, ignore_errors=True)
    return out


# An edit saved in the editor composes the video again at once. A shot whose edits changed needs a new render (tens of seconds); the editor must not
# wait for it (an undo pressed meanwhile was lost, 2026-12-02). Inside `without_waiting`, such a shot shows its last render now, the new one is
# drawn in the background, and `after()` runs when it is ready (the server composes again and tells the editor). The export always waits.
_NO_WAIT: contextvars.ContextVar = contextvars.ContextVar("shot_no_wait", default=None)
_DRAWING: set[str] = set()
_log = logging.getLogger(__name__)


@contextlib.contextmanager
def without_waiting(after):
    token = _NO_WAIT.set(after)
    try:
        yield
    finally:
        _NO_WAIT.reset(token)


def _ready_or_last(d: Path, theme: Optional[dict], after) -> Path:
    """The shot's current render if it is there; else its newest earlier render now, with the current one drawn in the background. A shot never
    drawn yet is drawn now (there is nothing to show instead)."""
    out_dir = d / "render"
    want = out_dir / f"{fingerprint(d, 30, theme)}.mp4"
    if want.exists() and want.stat().st_size > 0:
        return want
    ready = _smoother(d, theme)
    if ready:
        return ready
    older = sorted((p for p in out_dir.glob("*.mp4") if p.stat().st_size > 0 and "fps" not in p.name), key=lambda p: p.stat().st_mtime, reverse=True) if out_dir.exists() else []
    if not older:
        return cached_render(d, theme=theme)
    key = str(want).lower()
    with _LOCKS_GUARD:
        start = key not in _DRAWING
        _DRAWING.add(key)
    if start:
        def draw():
            try:
                cached_render(d, theme=theme)
                after()
            except Exception:                                              # noqa: BLE001  the next save tries again; the export draws it for itself
                _log.exception("drawing shot %s in the background failed", d.name)
            finally:
                with _LOCKS_GUARD:
                    _DRAWING.discard(key)
        threading.Thread(target=draw, name=f"shot-render-{d.name}", daemon=True).start()
    return older[0]


def place_on_scenes(project, sf, aspect: str, *, render_fn=None, fps: int = 30):
    """Each scene with a `shot` gets that shot, rendered, as a full-frame video behind it (no camera move, no scrim); returns (scenes, media items).
    A missing or broken shot fails here with the shot's name, never as a blank scene."""
    from .compose.composer import FORMATS
    from .schema import Backdrop

    after = _NO_WAIT.get()
    if render_fn is None and after is not None:
        render_fn = lambda d, theme=None: _ready_or_last(d, theme, after)      # noqa: E731
    render_fn = render_fn or ((lambda d, theme=None: cached_render(d, fps=fps, theme=theme)) if fps != 30 else cached_render)
    theme = theme_vars(project)
    media: dict[str, dict] = {}
    scenes = []
    for sc in sf.scenes:
        if sc.shot:
            sid = for_shape(project, sc.shot, aspect)
            key = f"shot:{sid}"
            if key not in media:
                d = shot_dir(project, sid)
                if not (d / "index.html").exists():
                    raise ShotError(f"scene {sc.id} uses shot '{sc.shot}', which has no index.html in shots/{sc.shot}/")
                i = info(d)
                its = theme if sid == sc.shot else theme_vars(project, (i["width"], i["height"]))
                mp4 = render_fn(d, theme=its)
                f = FORMATS[aspect]
                whole = abs(i["width"] / i["height"] / (f["width"] / f["height"]) - 1) > 0.02          # shown whole in another shape: its own colour goes on beside it
                bg = facts(d, its).get("background") if whole else None
                media[key] = {"src": f"media/shot-{sid}-{mp4.stem}.mp4", "kind": "video", "fx": 0.5, "fy": 0.5, "w": i["width"], "h": i["height"],
                              "role": "shot", "faces": [], "textBand": None, "shots": [], "trim": 0, "loop": False, "_abs": str(mp4), **({"bg": bg} if bg else {})}
            m, f = media[key], FORMATS[aspect]
            up = {"backdrop": Backdrop(media=key, motion="none")}
            if m["w"] / m["h"] < 0.98 * f["width"] / f["height"]:                          # a tall drawing shown whole in a wide frame: the captions go under it, not across it
                up["caption"] = sc.caption.model_copy(update={"y": 0.96})
            sc = sc.model_copy(update=up)
        scenes.append(sc)
    return sf.model_copy(update={"scenes": scenes}), media

"""A channel's brand pieces, drawn from its brand kit (PLAN-CREATOR-KIT C2): sting, lower third, chapter card, series episode card,
end card and thumbnails.

Each piece is a small HyperFrames page (GSAP timeline, the channel's colours and fonts) rendered by the same browser as the videos:
overlays as WebM with transparency (they play in the editor's layers) and, on request, ProRes 4444 .mov for other editors.
Ported from the owner's prototype (Manager/tools/brand.py) with the colours and fonts taken from the kit instead of written in.
Rules kept from it: the sting never sits at second 0 (after the hook, 0:10 to 0:20, or not at all); Bangla on thumbnails needs a line height
of at least 1.3, or the vowel signs of one line touch the next; three thumbnail variants per video for YouTube's Test & compare.
"""
from __future__ import annotations

import hashlib
import html
import json
import os
import re
import shutil
import tempfile
from pathlib import Path
from typing import Literal, Optional

from . import paths
from .channels import Channel, theme_dict

PIECES = ("sting", "lower", "chapter", "episode", "end")
STING_AT = (10.0, 20.0)          # where a sting may go: after the hook, never at 0


def colours(ch: Channel, series: str = "") -> dict:
    t = theme_dict(ch, series)
    c = t["color"]
    s = next((x for x in ch.series if x.id == series), None)
    hi = (s.accent if s and s.accent else "") or ch.brand.highlight or c.get("highlight_bg") or c["accent"]
    return {"bg": c["bg"], "bg2": c.get("bg2") or c["bg"], "ink": c["ink"], "muted": c["muted"], "accent": c["accent"], "accent2": c["accent2"],
            "hi": hi, "hi_ink": c["bg"], "signal": ch.brand.signal or c["accent"],
            "head": t["font"]["headline"], "body": t["font"].get("caption") or t["font"]["body"], "badge": s.badge if s else ""}


def _fam(stack: list[str]) -> str:
    return ",".join(f"'{f}'" for f in stack) + ",sans-serif"


def _fonts_css(dest: Path, families: set[str]) -> str:
    """Copy the font files the page uses next to it; returns their @font-face blocks."""
    css = (paths.FONTS / "fonts.css").read_text(encoding="utf-8")
    keep = []
    for block in re.findall(r"/\*[^*]*\*/\s*@font-face\s*\{[^}]*\}|@font-face\s*\{[^}]*\}", css):
        fam = re.search(r"font-family:\s*'([^']+)'", block)
        url = re.search(r"url\(\./([^)]+)\)", block)
        if fam and fam.group(1) in families and url and (paths.FONTS / url.group(1)).exists():
            (dest / "fonts").mkdir(parents=True, exist_ok=True)
            shutil.copyfile(paths.FONTS / url.group(1), dest / "fonts" / Path(url.group(1)).name)
            keep.append(block.replace("url(./", "url(fonts/"))
    return "\n".join(keep)


def monogram(ch: Channel, c: dict) -> str:
    """The channel's mark as SVG: its letters on the accent gradient, with the signal dot (the prototype's AR mark, any letters)."""
    if ch.brand.logo and (ch.folder() / ch.brand.logo).is_file():
        return f'<img src="logo{Path(ch.brand.logo).suffix}" style="width:100%;height:100%;object-fit:contain">'
    letters = html.escape(ch.brand.mark or ch.name[:2])
    return (f'<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:100%"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
            f'<stop offset="0" stop-color="{c["accent"]}"/><stop offset="1" stop-color="{c["accent2"]}"/></linearGradient></defs>'
            f'<rect x="8" y="8" width="184" height="184" rx="48" fill="url(#g)"/><text x="100" y="128" text-anchor="middle" font-family="{_fam(c["head"])}" '
            f'font-weight="800" font-size="92" fill="{c["bg"]}" letter-spacing="-4">{letters}</text>'
            f'<circle cx="160" cy="44" r="15" fill="{c["signal"]}" stroke="{c["bg"]}" stroke-width="6"/></svg>')


def _page(dest: Path, ch: Channel, c: dict, w: int, h: int, dur: float, body: str, css: str, tl: str, solid: bool = False) -> Path:
    """A HyperFrames composition: one root, a paused GSAP timeline registered as the root's."""
    dest.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(paths.RENDERER / "node_modules" / "gsap" / "dist" / "gsap.min.js", dest / "gsap.min.js")
    if ch.brand.logo and (ch.folder() / ch.brand.logo).is_file():
        shutil.copyfile(ch.folder() / ch.brand.logo, dest / f"logo{Path(ch.brand.logo).suffix}")
    faces = _fonts_css(dest, set(c["head"]) | set(c["body"]))
    page = f"""<!doctype html><html><head><meta charset="utf-8"><style>{faces}
*{{margin:0;box-sizing:border-box}} html,body{{width:{w}px;height:{h}px;overflow:hidden;background:{c['bg'] if solid else 'transparent'}}}
#root{{position:relative;width:{w}px;height:{h}px;overflow:hidden}} {css}</style></head><body>
<div id="root" data-composition-id="root" data-start="0" data-duration="{dur}" data-width="{w}" data-height="{h}">{body}</div>
<script src="gsap.min.js"></script><script>
const tl = gsap.timeline({{paused: true}}); {tl}
tl.set({{}}, {{}}, {dur});
window.__timelines = window.__timelines || {{}}; window.__timelines["root"] = tl;
</script></body></html>"""
    (dest / "index.html").write_text(page, encoding="utf-8")
    return dest


def _size(aspect: str) -> tuple[int, int]:
    return {"16:9": (1920, 1080), "9:16": (1080, 1920), "1:1": (1080, 1080)}[aspect]


def piece_page(dest: Path, ch: Channel, kind: str, *, aspect: str = "16:9", series: str = "", number: str = "", title: str = "",
               place: str = "", year: str = "") -> tuple[Path, float, bool]:
    """(folder, seconds, transparent) for one motion piece."""
    c = colours(ch, series)
    w, h = _size(aspect)
    k = 1.0 if aspect == "16:9" else 1.35
    head, body = _fam(c["head"]), _fam(c["body"])
    e = html.escape
    if kind == "sting":
        css = (f".bg{{position:absolute;inset:0;background:radial-gradient(circle at 50% 50%,{c['accent']}55,transparent 55%);opacity:0}}"
               f".r{{position:absolute;left:50%;top:50%;width:{260*k}px;height:{260*k}px;margin:{-130*k}px 0 0 {-130*k}px;border-radius:30%;border:6px solid {c['accent']};opacity:0}}"
               f".m{{position:absolute;left:50%;top:50%;width:{220*k}px;height:{220*k}px;margin:{-110*k}px 0 0 {-110*k}px;opacity:0}}")
        tl = ('tl.to(".bg",{opacity:1,duration:.3}).to(".bg",{opacity:0,duration:.7},.3);'
              'tl.fromTo(".r",{scale:.6,opacity:0},{scale:1,opacity:.9,duration:.3},0).to(".r",{scale:2.6,opacity:0,duration:.7,ease:"power2.out"},.3);'
              'tl.fromTo(".m",{scale:0,rotation:-40,opacity:0},{scale:1.08,rotation:4,opacity:1,duration:.35,ease:"back.out(2)"},0)'
              '.to(".m",{scale:1,rotation:0,duration:.2},.35).to(".m",{scale:1.4,opacity:0,duration:.2},.8);')
        return _page(dest, ch, c, w, h, 1.0, f'<div class="bg"></div><div class="r"></div><div class="m">{monogram(ch, c)}</div>', css, tl, solid=True), 1.0, False
    if kind == "lower":
        name, role = e(title or ch.brand.person or ch.name), e(number or ch.brand.role)
        css = (f".b{{position:absolute;left:{110 if aspect == '16:9' else 80}px;bottom:{150 if aspect == '16:9' else 520}px;display:flex}}"
               f".bar{{width:12px;background:linear-gradient({c['accent']},{c['accent2']});border-radius:6px;transform-origin:50% 100%}}"
               f".t{{padding:6px 0 6px 26px}} .n{{font:800 {64*k}px/1.1 {head};color:{c['ink']};text-shadow:0 4px 20px #000a}}"
               f".s{{font:600 {40*k}px/1.4 {body};color:{c['hi']};text-shadow:0 3px 14px #000a}}")
        tl = ('tl.fromTo(".bar",{scaleY:0},{scaleY:1,duration:.32},0).to(".bar",{scaleY:0,duration:.3},3.7);'
              'tl.fromTo(".t",{clipPath:"inset(0 100% 0 0)"},{clipPath:"inset(0 0% 0 0)",duration:.4},.16).to(".t",{clipPath:"inset(0 100% 0 0)",duration:.36},3.5);')
        return _page(dest, ch, c, w, h, 4.0, f'<div class="b"><div class="bar"></div><div class="t"><div class="n">{name}</div><div class="s">{role}</div></div></div>', css, tl), 4.0, True
    if kind == "chapter":
        css = (f".c{{position:absolute;left:50%;top:44%;display:flex;align-items:center;gap:34px;padding:26px 54px 18px 30px;background:{c['bg']}e6;"
               f"border:2px solid #ffffff22;border-radius:28px;box-shadow:0 20px 60px #0009;transform:translate(-50%,-50%);max-width:{w-160}px}}"
               f".n{{font:800 {96*k}px/1 {head};background:linear-gradient(90deg,{c['accent']},{c['accent2']});-webkit-background-clip:text;color:transparent;padding-bottom:10px}}"
               f".t{{font:700 {76*k}px/1.3 {body};color:{c['ink']}}}")
        tl = ('tl.fromTo(".c",{opacity:0,yPercent:-30,scale:.9},{opacity:1,yPercent:-50,scale:1,duration:.26,ease:"power2.out"},0)'
              '.to(".c",{opacity:0,yPercent:-60,scale:1.03,duration:.33},1.87);')
        return _page(dest, ch, c, w, h, 2.2, f'<div class="c"><div class="n">{e(number)}</div><div class="t">{e(title)}</div></div>', css, tl), 2.2, True
    if kind == "episode":
        badge = e(c["badge"] or ch.name) + (f" · পর্ব {e(number)}" if number else "")
        css = (f".j{{position:absolute;left:{110 if aspect == '16:9' else 80}px;top:{110 if aspect == '16:9' else 260}px}}"
               f".k{{display:inline-block;font:700 {40*k}px/1.3 {body};color:{c['hi_ink']};background:{c['hi']};padding:12px 26px 8px;border-radius:14px}}"
               f".p{{font:800 {120*k}px/1.1 {head};color:{c['ink']};margin-top:20px;text-shadow:0 6px 30px #000b}}"
               f".y{{font:600 {56*k}px/1.3 {body};color:{c['hi']};text-shadow:0 4px 20px #000b}}"
               f".line{{height:6px;width:420px;background:{c['hi']};margin-top:16px;transform-origin:left}}")
        tl = ('tl.fromTo(".j",{opacity:0,y:-20},{opacity:1,y:0,duration:.36},0).to(".j",{opacity:0,duration:.42},2.58);'
              'tl.fromTo(".line",{scaleX:0},{scaleX:1,duration:.66},.24);')
        return _page(dest, ch, c, w, h, 3.0, f'<div class="j"><div class="k">{badge}</div><div class="p">{e(place or title)}</div><div class="line"></div><div class="y">{e(year)}</div></div>', css, tl), 3.0, True
    if kind == "end":
        handle = e(title or next(iter(ch.handles.values()), ch.name))
        css = (f".e{{position:absolute;left:50%;bottom:{18 if aspect == '16:9' else 26}%;transform:translateX(-50%);display:flex;align-items:center;gap:28px;"
               f"padding:22px 40px 22px 22px;background:{c['bg']}ee;border-radius:999px;box-shadow:0 20px 60px #0009}}"
               f".m{{width:{110*k}px;height:{110*k}px}} .h{{font:800 {54*k}px/1.2 {head};color:{c['ink']}}}")
        tl = 'tl.fromTo(".e",{opacity:0,y:40},{opacity:1,y:0,duration:.4,ease:"back.out(1.6)"},0).to(".e",{opacity:0,duration:.4},3.6);'
        return _page(dest, ch, c, w, h, 4.0, f'<div class="e"><div class="m">{monogram(ch, c)}</div><div class="h">{handle}</div></div>', css, tl), 4.0, True
    raise ValueError(f"a piece is one of {', '.join(PIECES)}")


def _hf(*args: str) -> None:
    from .render.hyperframes import hyperframes_cmd
    from .util import run

    old = {k: os.environ.get(k) for k in ("HYPERFRAMES_NO_TELEMETRY", "DO_NOT_TRACK", "PRODUCER_BROWSER_GPU_MODE")}
    os.environ.update({"HYPERFRAMES_NO_TELEMETRY": "1", "DO_NOT_TRACK": "1", "PRODUCER_BROWSER_GPU_MODE": "software"})
    try:
        run(hyperframes_cmd(*args))
    finally:
        for k, v in old.items():
            os.environ.pop(k, None) if v is None else os.environ.__setitem__(k, v)


def render_piece(ch: Channel, kind: str, *, aspect: str = "16:9", series: str = "", fmt: Literal["webm", "mov"] = "webm", **text) -> Path:
    """Render one piece into the channel's folder (pieces/<kind>-<aspect>[-series][-n].webm). Overlays keep their transparency."""
    out_dir = ch.folder() / "pieces"
    out_dir.mkdir(parents=True, exist_ok=True)
    words = "|".join(str(v) for _, v in sorted(text.items()) if v)
    tag = "-".join(x for x in [kind, aspect.replace(":", "x"), series, hashlib.sha1(words.encode("utf-8")).hexdigest()[:6] if words else ""] if x)
    with tempfile.TemporaryDirectory(prefix="vt-tmp-", ignore_cleanup_errors=True) as t:
        comp, dur, alpha = piece_page(Path(t) / "page", ch, kind, aspect=aspect, series=series, **text)
        ext = fmt if alpha else "mp4"
        out = out_dir / f"{tag}.{ext}"
        _hf("render", str(comp), "-o", str(out), "--format", ext, "-f", "30", "-w", "1", "-q", "delivery" if ext != "mov" else "looks")
    if not out.exists():
        raise RuntimeError("the piece was not drawn")
    return out


# ---------------------------------------------------------------------------------------------------------------------------- thumbnails
def _face(src: Optional[Path], dest: Path) -> Optional[str]:
    """The face cut out of its background (vt/cutout.py) when the model is there; a picture with transparency is used as it is."""
    if not src or not src.is_file():
        return None
    from PIL import Image

    out = dest / "face.png"
    im = Image.open(src)
    if im.mode == "RGBA" and im.getextrema()[3][0] < 255:
        im.crop(im.getbbox()).save(out)
        return out.name
    from . import cutout

    if cutout.ready():
        cutout.cut_out(src, out)
        cut = Image.open(out)
        cut.crop(cut.getbbox()).save(out)
    else:
        im.convert("RGB").save(out)
    return out.name


def thumb_page(dest: Path, ch: Channel, words: str, *, highlight: str = "", series: str = "", face: Optional[Path] = None,
               background: Optional[Path] = None, episode: str = "", variant: int = 0) -> Path:
    """A 1280x720 thumbnail: the face on the right with a white sticker edge, at most 5 words with one highlighted, the channel's colours.
    Three variants: the word in a box, the word in the accent colour on two big lines, and a lighter frame with the badge."""
    c = colours(ch, series)
    dest.mkdir(parents=True, exist_ok=True)
    W, H = 1280, 720
    fname = _face(face, dest)
    bgname = None
    if background and background.is_file():
        bgname = "bg" + background.suffix.lower()
        shutil.copyfile(background, dest / bgname)
    text = " ".join(words.split())
    hi = highlight if highlight and highlight in text else ""
    e = html.escape
    marked = e(text).replace(e(hi), f"<em>{e(hi)}</em>", 1) if hi else e(text)
    head = _fam(c["head"])
    if bgname:
        bgcss = f"background:linear-gradient(90deg,{c['bg']}f2 0%,{c['bg']}b0 45%,{c['bg']}30 100%),url('{bgname}') center/cover"
    elif variant == 2:
        bgcss = f"background:linear-gradient(135deg,{c['accent']},{c['accent2']})"
    else:
        bgcss = f"background:radial-gradient(700px 500px at 80% 40%,{c['accent']}55,transparent 70%),linear-gradient(135deg,{c['bg']},{c['bg2']})"
    warm = "filter:sepia(.35) saturate(1.2);" if bgname and (series or episode) else ""
    size = 100 if len(text) < 22 else 84
    em = {0: f"color:{c['hi_ink']};background:{c['hi']};padding:0 .14em;border-radius:.12em;text-shadow:none",
          1: f"color:{c['hi']};display:block",
          2: f"color:{c['bg']};background:{c['ink']};padding:0 .14em;border-radius:.12em;text-shadow:none"}[variant % 3]
    ink = c["ink"] if variant != 2 else c["bg"]
    shadow = "0 6px 0 #000,0 10px 40px #000c" if variant != 2 else "none"
    badge = c["badge"] + (f" · {episode}" if episode else "") if (c["badge"] or episode) else ""
    css = (f".bg{{position:absolute;inset:0;{bgcss};{warm}}}"
           f".face{{position:absolute;right:-10px;bottom:0;height:{int(H*1.02)}px;filter:drop-shadow(0 0 0 #fff) drop-shadow(0 0 6px #fff) drop-shadow(0 0 2px #fff) drop-shadow(0 18px 40px #000c)}}"
           f".tx{{position:absolute;left:56px;top:50%;transform:translateY(-50%);width:{600 if fname else 1100}px;font:800 {size + (12 if variant == 1 else 0)}px/1.32 {head};"
           f"color:{ink};text-shadow:{shadow};text-wrap:balance}}"
           f"em{{font-style:normal;{em};box-decoration-break:clone;-webkit-box-decoration-break:clone}}"
           f".jb{{position:absolute;left:56px;top:44px;font:700 34px/1.3 {_fam(c['body'])};padding:12px 22px 8px;border-radius:12px;"
           + (f"color:{c['hi']};background:{c['bg']}}}" if variant == 2 and not bgname else f"color:{c['hi_ink']};background:{c['hi']}}}"))
    body = (f'<div class="bg"></div>' + (f'<img class="face" src="{fname}">' if fname else "")
            + (f'<div class="jb">{e(badge)}</div>' if badge else "") + f'<div class="tx">{marked}</div>')
    return _page(dest, ch, c, W, H, 1.0, body, css, "", solid=True)


def thumbnails(ch: Channel, words: str, out_dir: Path, *, highlight: str = "", series: str = "", face: Optional[Path] = None,
               background: Optional[Path] = None, episode: str = "") -> list[Path]:
    """Three thumbnail variants (thumb-1.jpg ... thumb-3.jpg) for YouTube's Test & compare. Every word is kept; more than five is reported
    by `thumbnail_notes` (the rule is the person's to break)."""
    from PIL import Image

    from .render.hyperframes import snapshot

    out_dir.mkdir(parents=True, exist_ok=True)
    made = []
    for v in range(3):
        with tempfile.TemporaryDirectory(prefix="vt-tmp-", ignore_cleanup_errors=True) as t:
            comp = thumb_page(Path(t) / "page", ch, words, highlight=highlight, series=series, face=face, background=background, episode=episode, variant=v)
            frames = snapshot(comp, Path(t) / "snap", [0.0], gpu=False)
            if not frames:
                raise RuntimeError("the thumbnail was not drawn")
            dst = out_dir / f"thumb-{v + 1}.jpg"
            Image.open(frames[0]).convert("RGB").resize((1280, 720)).save(dst, "JPEG", quality=92)
            made.append(dst)
    (out_dir / "thumbs.json").write_text(json.dumps({"words": words, "highlight": highlight, "series": series}, ensure_ascii=False), encoding="utf-8")
    return made


def thumbnail_notes(words: str, highlight: str) -> list[str]:
    n = len(words.split())
    out = []
    if n > 5:
        out.append(f"{n} words: a thumbnail reads best with five or fewer.")
    if highlight and highlight not in words:
        out.append("The highlighted words are not in the text.")
    if not highlight:
        out.append("No word is highlighted: one highlighted word tells the eye where to start.")
    return out

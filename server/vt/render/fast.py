"""Fast render for long recordings (docs/plans/PLAN-CODE-NATIVE-EDITOR.MD, C11).

Most of a long talk is the speaker's own recording with captions over it. Capturing every one of those frames in Chrome took 2 h 15 m for a
14-minute talk on a 6 GB laptop (2026-11-22), while the encoder (NVENC) waited. Here the timeline is split into runs:

* plain runs: a scene that shows only the A-roll (backdrop media 'aroll', no element, no shot, no layer over it). ffmpeg cuts the already-cut
  `media/aroll.mp4` and burns the captions as ASS subtitles in the theme's caption colours and font (from the composition's own fonts folder);
* designed runs: everything else, drawn by the renderer as before, one clipped page per run (`window.__VT_WINDOW`, server/renderer/runtime/vt.js).

The pieces are joined and encoded once. Voice, music and sounds are mixed afterwards over the whole, exactly as for a normal render.
"""
from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Callable, Optional

from ..util import CREATE_NO_WINDOW, find_tool

MIN_PLAIN = 6.0          # a plain stretch shorter than this is drawn with its neighbours: starting the renderer for one more stretch costs more (measured 2026-11-22)
MIN_SHARE = 0.4          # use the fast path only when at least this share of the video is plain A-roll


def _plain(sc: dict, layer_spans: list[tuple[float, float]]) -> bool:
    bd = sc.get("backdrop") or {}
    if bd.get("media") != "aroll" or sc.get("elements") or sc.get("shot"):
        return False
    if (bd.get("scrim") or {}).get("kind") == "panel" and float((bd.get("scrim") or {}).get("strength") or 0) > 0:
        return False                                                     # a panel blurs the picture behind it: the renderer draws that
    s, e = float(sc["start"]), float(sc["end"])
    return not any(a < e and b > s for a, b in layer_spans)


def style_frames_it(comp_dir: Path, data: dict) -> bool:
    """Whether the video's style draws the recording its own way (a window, a sheet with torn edges, a print): then the renderer has to draw it."""
    import re

    look = (data.get("theme") or {}).get("look")
    sheet = comp_dir / "runtime" / "vt-looks.css"
    return bool(look and sheet.exists() and re.search(rf"\.look-{re.escape(look)}(?![\w-])[^{{}}]*\.bd(-media)?(?![\w-])[^{{}}]*{{", sheet.read_text(encoding="utf-8")))


def runs(data: dict) -> list[tuple[str, float, float]]:
    """[(kind, start, end)] covering 0..duration; kind is 'plain' or 'designed'."""
    dur = float(data["duration"])
    spans = []
    for layer in data.get("layers") or []:
        for c in layer.get("clips", []) if isinstance(layer, dict) else []:
            try:
                spans.append((float(c["start"]), float(c["start"]) + float(c.get("dur") or c.get("duration") or 0)))
            except (KeyError, TypeError, ValueError):
                continue
    out: list[list] = []
    for sc in sorted(data.get("scenes", []), key=lambda s: float(s["start"])):
        kind = "plain" if _plain(sc, spans) else "designed"
        s, e = float(sc["start"]), float(sc["end"])
        if out and out[-1][0] == kind and abs(out[-1][2] - s) < 0.05:
            out[-1][2] = e
        else:
            out.append([kind, s, e])
    if not out:
        return [("designed", 0.0, dur)]
    out[0][1], out[-1][2] = 0.0, dur                                     # no gap at the ends
    for a, b in zip(out, out[1:]):                                       # no gap between runs: the earlier run ends where the next starts
        a[2] = b[1]
    for r in out:                                                         # a short plain stretch is drawn with its neighbours
        if r[0] == "plain" and r[2] - r[1] < MIN_PLAIN:
            r[0] = "designed"
    merged: list[list] = []
    for r in out:
        if merged and merged[-1][0] == r[0]:
            merged[-1][2] = r[2]
        else:
            merged.append(list(r))
    return [(k, round(s, 3), round(e, 3)) for k, s, e in merged]


def plain_share(rs: list[tuple[str, float, float]]) -> float:
    total = sum(e - s for _, s, e in rs) or 1.0
    return sum(e - s for k, s, e in rs if k == "plain") / total


def _ass_colour(hex_colour: str, alpha: int = 0) -> str:
    h = (hex_colour or "#ffffff").lstrip("#")
    if len(h) != 6:
        h = "ffffff"
    r, g, b = h[0:2], h[2:4], h[4:6]
    return f"&H{alpha:02X}{b}{g}{r}".upper()


def _ass_time(t: float) -> str:
    t = max(0.0, t)
    cs = int(round(t * 100))
    h, cs = divmod(cs, 360000)
    m, cs = divmod(cs, 6000)
    s, cs = divmod(cs, 100)
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def ass(captions: list[dict], theme: dict, fmt: dict, t0: float, t1: float) -> str:
    """The captions between t0 and t1 as ASS, times from t0, in the theme's caption colours (a box behind the words, highlighted words in the
    highlight colour). Close to the runtime's caption, not identical: no rounded corners or reveal animation."""
    W, H = int(fmt["width"]), int(fmt["height"])
    col = theme.get("color") or {}
    cap = theme.get("caption") or {}
    font = ((theme.get("font") or {}).get("caption") or ["Inter"])[0]
    landscape = W > H
    size = int(round(float(cap.get("size", 58)) * (0.8 if landscape else 1.0)))
    bottom = int((cap.get("safe_bottom") or {}).get("landscape" if landscape else "portrait", 64 if landscape else 300))
    ink, bg, hl = col.get("caption_ink", "#1a1a1a"), col.get("caption_bg", "#ffffff"), col.get("highlight_bg", "#f26a1f")
    bold = -1 if int(cap.get("weight", 700)) >= 600 else 0
    head = [
        "[Script Info]", "ScriptType: v4.00+", f"PlayResX: {W}", f"PlayResY: {H}", "WrapStyle: 0", "ScaledBorderAndShadow: yes", "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, "
        "Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        f"Style: Cap,{font},{size},{_ass_colour(ink)},{_ass_colour(ink)},{_ass_colour(bg)},{_ass_colour(bg)},{bold},0,0,0,100,100,0,0,3,{max(8, size // 3)},0,2,"
        f"{W // 10},{W // 10},{bottom + size // 2},1",
        "", "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]
    lines = []
    for c in captions:
        s, e = float(c["start"]), float(c["end"])
        if e <= t0 or s >= t1:
            continue
        words = []
        for w in c.get("words", []):
            text = str(w.get("text", "")).replace("{", "(").replace("}", ")").replace("\\", "/")
            words.append(f"{{\\c{_ass_colour(hl)}}}{text}{{\\c{_ass_colour(ink)}}}" if w.get("hl") else text)
        lines.append(f"Dialogue: 0,{_ass_time(max(s, t0) - t0)},{_ass_time(min(e, t1) - t0)},Cap,,0,0,0,,{' '.join(words)}")
    return "\n".join(head + lines) + "\n"


def scrim_png(scrim: dict, W: int, H: int, out: Path) -> Optional[Path]:
    """The soft band a scene puts under its captions over the A-roll (vt-media.css .bd-gradient), as a transparent picture; None when there is
    none. The same stops as the CSS: full strength at the edge, 0.85 of it at 38 %, nothing from 78 %."""
    from PIL import Image

    kind, edge = scrim.get("kind") or "none", scrim.get("edge") or "bottom"
    a = max(0.0, min(1.0, float(scrim.get("strength") or 0)))
    if kind not in ("gradient", "panel") or a <= 0:
        return None
    rgb = (255, 255, 255) if scrim.get("ink") == "dark" else (0, 0, 0)
    if kind == "panel" or edge == "full":
        Image.new("RGBA", (W, H), (*rgb, round(255 * a))).save(out)
        return out

    def alpha(f: float) -> float:                                        # f: share of the height from the edge
        if f <= 0.38:
            return a * (1 - 0.15 * f / 0.38)
        if f <= 0.78:
            return a * 0.85 * (0.78 - f) / 0.40
        return 0.0
    col = Image.new("RGBA", (1, H))
    for y in range(H):
        f = ((H - 1 - y) if edge == "bottom" else y) / max(1, H - 1)
        col.putpixel((0, y), (*rgb, round(255 * alpha(f))))
    col.resize((W, H), Image.NEAREST).save(out)
    return out


def _scrims(data: dict, t0: float, t1: float, work: Path, prefix: str = "") -> list[tuple[float, float, Path]]:
    """The bands of the scenes in t0..t1: (start, end, picture), times from t0."""
    fmt = data["format"]
    out = []
    for i, sc in enumerate(data.get("scenes") or []):
        s, e = float(sc["start"]), float(sc["end"])
        if e <= t0 or s >= t1:
            continue
        p = scrim_png((sc.get("backdrop") or {}).get("scrim") or {}, int(fmt["width"]), int(fmt["height"]), work / f"{prefix}-scrim-{i:04d}.png")
        if p:
            out.append((s - t0, min(e, t1) - t0, p))
    return out


def _encoder(gpu: bool) -> list[str]:
    from .. import gpu as G

    if gpu and G.has_nvenc():
        return ["-c:v", "h264_nvenc", *G.nvenc_device(), "-preset", "p4", "-cq", "21", "-pix_fmt", "yuv420p"]
    return ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p"]


def _smooth(at: float, dur: float) -> str:
    """0 before `at`, 1 after `at + dur`, GSAP's power2.inOut between them, as an ffmpeg expression."""
    p = f"clip((t-({at:.3f}))/{max(0.01, dur):.3f},0,1)"
    return f"if(lt({p},0.5),4*pow({p},3),1-pow(2-2*{p},3)/2)"


def _views(data: dict, W: int, H: int, t0: float) -> list[tuple[float, float, float, float]]:
    """A protected screen recording: [(glide start, glide length, size, shift)], times from t0. Size 1 is the whole screen in the frame, shift is
    in frame widths. The same moves as followAction in vt-media.js."""
    m = data["media"]["aroll"]
    sw, sh = float(m.get("w") or 16), float(m.get("h") or 9)
    zoom = min(2.0, H / (W * sh / sw))
    follow = (m.get("follow") or []) if (data.get("screen_recording") or {}).get("follow") else []
    if not follow or zoom < 1.25:
        return [(0.0, 0.0, 1.0, 0.0)]
    half = 0.5 / zoom
    out = []
    for a, b, c in follow:
        glide = min(0.7, b - a)
        out.append((a - 0.35 - t0, glide, 1.0, 0.0) if c < 0 else (a - 0.35 - t0, glide, zoom, (0.5 - min(1 - half, max(half, c))) * zoom))
    return out


def _aims(data: dict, W: int, H: int, t0: float, t1: float) -> list[tuple[float, float, float, float, float]]:
    """The speaker's picture filled to the frame: [(from, to, x, x at the end, y)] as shares of what is cut off (CSS object-position), times from
    t0. Each scene has its own framing, and the crop follows the face from shot to shot: the same choice as X.backdrop in vt-media.js."""
    m = (data.get("media") or {}).get("aroll") or {}
    share = min(1.0, (W / H) / (float(m.get("w") or 16) / float(m.get("h") or 9)))
    aim = lambda hx: 0.5 if share >= 0.999 else min(1.0, max(0.0, (hx - share / 2) / (1 - share)))     # noqa: E731
    out = []
    for sc in sorted(data.get("scenes") or [], key=lambda s: float(s["start"])):
        s, e, bd = float(sc["start"]), float(sc["end"]), sc.get("backdrop") or {}
        if e <= t0 or s >= t1 or bd.get("media") != "aroll":
            continue
        pick = lambda k: float(bd[k] if bd.get(k) is not None else m[k] if m.get(k) is not None else 0.5)       # noqa: E731
        x, y, off = pick("fx"), pick("fy"), bd.get("offset")
        parts = [[s, e, x, x, y]]
        for shot in (m.get("shots") or []) if off is not None else []:
            if shot[2] < 0 or shot[1] <= off or shot[0] >= off + e - s:
                continue
            at, until = s + max(0.0, shot[0] - off), s + min(e - s, shot[1] - off)
            end = shot[4] if len(shot) > 4 and shot[4] >= 0 else shot[2]
            parts[-1][1] = at
            parts += [[at, until, aim(shot[2]), aim(end), y], [until, e, aim(end), aim(end), y]]
        out += [(a - t0, b - t0, x0, x1, yy) for a, b, x0, x1, yy in parts if b - a > 0.001 and b > t0 and a < t1]
    return out


def framing(data: dict, t0: float, t1: float) -> str:
    """The ffmpeg filters that place the recording in the frame as the editor shows it; the picture's own time already starts at 0."""
    fmt = data["format"]
    W, H, fps = int(fmt["width"]), int(fmt["height"]), int(fmt.get("fps", 30))
    m = (data.get("media") or {}).get("aroll") or {}
    if data.get("screen_recording"):                                     # the whole screen, or closer where something happens
        views = _views({**data, "media": {"aroll": m}}, W, H, t0)
        follow = lambda i: "+".join([f"{views[0][i]:.5f}"] + [f"({b[i] - a[i]:.5f})*({_smooth(b[0], b[1])})" for a, b in zip(views, views[1:]) if b[i] != a[i]])     # noqa: E731
        sw, sh = float(m.get("w") or 16), float(m.get("h") or 9)
        fit = min(W / sw, H / sh)
        w, h = sw * fit, sh * fit
        if len(views) == 1:
            return f"scale={round(w / 2) * 2}:{round(h / 2) * 2},pad={W}:{H}:(ow-iw)/2:(oh-ih)/2:0x111111,setsar=1"
        size = follow(2)
        return (f"scale=w='2*round({w / 2:.3f}*({size}))':h='2*round({h / 2:.3f}*({size}))':eval=frame,setsar=1[pic];"
                f"color=0x111111:s={W}x{H}:r={fps}:d={t1 - t0:.3f}[sheet];[sheet][pic]overlay=x='(W-w)/2+W*({follow(3)})':y='(H-h)/2':eval=frame:shortest=1")
    aims = _aims(data, W, H, t0, t1)
    where = lambda i: "+".join([f"gte(t,{a[0]:.3f})*lt(t,{a[1]:.3f})*" + (f"({a[2]:.4f}+({a[3] - a[2]:.4f})*(t-({a[0]:.3f}))/{a[1] - a[0]:.3f})" if i == 2 else f"{a[4]:.4f}")     # noqa: E731
                                for a in aims]) or "0.5"
    chain = f"scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H}:x='(iw-ow)*({where(2)})':y='(ih-oh)*({where(4)})',setsar=1"
    if m.get("textBand"):                                                # subtitles burned into the picture are pushed out below the frame
        k = min(1.4, 1 / max(0.5, float(m["textBand"])))
        chain += f",scale={round(W * k / 2) * 2}:{round(H * k / 2) * 2},crop={W}:{H}:(iw-ow)/2:0"
    return chain


def plain_piece(aroll: Path, comp_dir: Path, data: dict, t0: float, t1: float, out: Path, *, gpu: bool = True, track: Optional[Path] = None) -> Path:
    """The A-roll from t0 to t1 (it is already cut to the edited voice: video time = media time), placed in the frame as the editor shows it, with each scene's soft band
    under the captions (fading in at the scene's start, as the full render draws it) and the captions burned in."""
    fmt = data["format"]
    W, H, fps = int(fmt["width"]), int(fmt["height"]), int(fmt.get("fps", 30))
    dur = t1 - t0
    esc = lambda p: str(p).replace("\\", "/").replace(":", "\\:")         # noqa: E731 — ffmpeg filter paths
    base = f"fps={fps},tpad=stop_mode=clone:stop_duration={dur:.3f},trim=duration={dur:.3f},setpts=PTS-STARTPTS,{framing(data, t0, t1)}"
    inputs = ["-ss", f"{t0:.3f}", "-t", f"{dur + 0.5:.3f}", "-i", str(aroll)]
    chain, cur, n = [f"[0:v]{base}[v0]"], "v0", 1
    for k, (a, b, p) in enumerate(_scrims(data, t0, t1, out.parent, out.stem)):
        inputs += ["-loop", "1", "-t", f"{dur:.3f}", "-i", str(p)]
        fade = f",fade=t=in:st={a:.3f}:d=0.5:alpha=1" if a > 0 else ""          # a scene that began before this stretch is already faded in
        chain.append(f"[{n}:v]format=rgba,fps={fps}{fade}[s{k}]")
        chain.append(f"[{cur}][s{k}]overlay=0:0:enable='between(t,{max(0.0, a):.3f},{b:.3f})'[v{k + 1}]")
        cur, n = f"v{k + 1}", n + 1
    if track is not None:                                                # the runtime's own captions, keyed out of green
        inputs += ["-ss", f"{t0:.3f}", "-t", f"{dur + 0.5:.3f}", "-i", str(track)]
        chain.append(f"[{n}:v]fps={fps},trim=duration={dur:.3f},setpts=PTS-STARTPTS,colorkey=0x00ff00:0.32:0.06,format=yuva420p[c]")
        chain.append(f"[{cur}][c]overlay=0:0:format=auto,format=yuv420p[o]")
    else:
        sub = out.with_suffix(".ass")
        sub.write_text(ass(data.get("captions") or [], data.get("theme") or {}, fmt, t0, t1), encoding="utf-8")
        chain.append(f"[{cur}]ass='{esc(sub)}':fontsdir='{esc(comp_dir / 'fonts')}',format=yuv420p[o]")
    cmd = [find_tool("ffmpeg"), "-y", "-v", "error", *inputs, "-an", "-filter_complex", ";".join(chain), "-map", "[o]",
           *_encoder(gpu), "-r", str(fps), "-t", f"{dur:.3f}", str(out)]
    r = subprocess.run(cmd, capture_output=True, text=True, creationflags=CREATE_NO_WINDOW)
    if r.returncode != 0:
        raise RuntimeError("the speaker's stretch could not be cut: " + r.stderr[-300:])
    return out


def _prune(html: str, t0: float, t1: float, margin: float = 1.0, windows: Optional[list[tuple[float, float]]] = None) -> str:
    """The page's data (window.__VT__) with only the scenes, captions and layer clips near the window. Times stay as they are (the runtime
    shifts the whole timeline), so nothing inside a kept scene changes."""
    import json

    key = "window.__VT__ = "
    a = html.find(key)
    if a < 0:
        return html
    b = html.find("</script>", a)
    body = html[a + len(key):b].rstrip().rstrip(";")
    try:
        d = json.loads(body)
    except ValueError:
        return html
    spans = windows or [(t0, t1)]
    near = lambda s, e: any(float(e) > a - margin and float(s) < b + margin for a, b in spans)              # noqa: E731
    d["scenes"] = [sc for sc in d.get("scenes", []) if near(sc["start"], sc["end"])]
    d["captions"] = [c for c in d.get("captions", []) if near(c["start"], c["end"])]
    d["cues"] = []                                                       # sounds are mixed later, not drawn
    for layer in d.get("layers") or []:
        if isinstance(layer, dict) and isinstance(layer.get("clips"), list):
            layer["clips"] = [c for c in layer["clips"] if near(c.get("start", 0), float(c.get("start", 0)) + float(c.get("dur") or c.get("duration") or 0))]
    return html[:a] + key + json.dumps(d, ensure_ascii=False) + ";" + html[b:]


def designed_piece(comp_dir: Path, t0: float, t1: float, out: Path, *, fps: int, quality: str, gpu: bool,
                   on_progress: Optional[Callable[[float, str], None]] = None) -> Path:
    """The composition from t0 to t1, drawn by the renderer from a clipped copy of the page."""
    from .hyperframes import render_silent

    page = comp_dir / f"window-{int(t0 * 1000)}.html"
    html = (comp_dir / "index.html").read_text(encoding="utf-8")
    tag = f"<script>window.__VT_WINDOW={{start:{t0},end:{t1}}};</script>"
    import re

    html = _prune(html, t0, t1)                                          # a frame costs more the bigger the page: keep only what this window shows
    html = re.sub(r'(<div[^>]*id="root"[^>]*?data-duration=")[^"]*(")', lambda m: f"{m.group(1)}{t1 - t0:.3f}{m.group(2)}", html, count=1)   # the renderer reads the length from the page itself
    at = html.find("<script")
    page.write_text(html[:at] + tag + html[at:] if at >= 0 else tag + html, encoding="utf-8")
    try:
        render_silent(comp_dir, out, fps=fps, quality=quality, gpu=gpu, on_progress=on_progress, page=page.name)
    finally:
        page.unlink(missing_ok=True)
    return out


def join(pieces: list[Path], out: Path, *, fps: int, gpu: bool = True) -> Path:
    """One silent video from the pieces, encoded once (the pieces come from two encoders)."""
    lst = out.with_suffix(".txt")
    lst.write_text("".join(f"file '{p.as_posix()}'\n" for p in pieces), encoding="utf-8")
    cmd = [find_tool("ffmpeg"), "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", str(lst), "-an", "-r", str(fps), *_encoder(gpu), str(out)]
    r = subprocess.run(cmd, capture_output=True, text=True, creationflags=CREATE_NO_WINDOW)
    lst.unlink(missing_ok=True)
    if r.returncode != 0:
        raise RuntimeError("the pieces could not be joined: " + r.stderr[-300:])
    return out


def designed_all(comp_dir: Path, windows: list[tuple[float, float]], out: Path, *, fps: int, quality: str, gpu: bool,
                 on_progress: Optional[Callable[[float, str], None]] = None) -> Path:
    """Every designed stretch on one page, back to back (window.__VT_WINDOWS), drawn by the renderer in one go: it starts its browsers once."""
    import json
    import re

    from .hyperframes import render_silent

    total = sum(b - a for a, b in windows)
    page = comp_dir / "windows.html"
    html = _prune((comp_dir / "index.html").read_text(encoding="utf-8"), 0, 0, windows=windows)
    html = re.sub(r'(<div[^>]*id="root"[^>]*?data-duration=")[^"]*(")', lambda m: f"{m.group(1)}{total:.3f}{m.group(2)}", html, count=1)
    tag = "<script>window.__VT_WINDOWS=" + json.dumps([{"start": a, "end": b} for a, b in windows]) + ";</script>"
    at = html.find("<script")
    page.write_text(html[:at] + tag + html[at:] if at >= 0 else tag + html, encoding="utf-8")
    try:
        import os
        workers = max(2, min(8, (os.cpu_count() or 4) // 2))          # the drawn stretches are short: more browsers help (4 by default, 6 on 12 cores)
        render_silent(comp_dir, out, fps=fps, quality=quality, gpu=gpu, on_progress=on_progress, page=page.name, workers=workers)
    finally:
        page.unlink(missing_ok=True)
    return out


def cut_piece(src: Path, start: float, dur: float, out: Path, *, fps: int, gpu: bool) -> Path:
    """A stretch of the drawn video, frame-exact (re-encoded: a cut that must land between key frames)."""
    cmd = [find_tool("ffmpeg"), "-y", "-v", "error", "-i", str(src), "-ss", f"{start:.3f}", "-t", f"{dur:.3f}", "-an", *_encoder(gpu), "-r", str(fps), str(out)]
    r = subprocess.run(cmd, capture_output=True, text=True, creationflags=CREATE_NO_WINDOW)
    if r.returncode != 0:
        raise RuntimeError("a drawn stretch could not be cut: " + r.stderr[-300:])
    return out


def render_silent_fast(project, comp_dir: Path, data: dict, out: Path, *, fps: int, quality: str, gpu: bool,
                       on_progress: Callable[[float, str], None] = lambda f, m: None) -> Optional[Path]:
    """The whole silent video by runs, or None when this video is not mostly plain A-roll (the caller then renders it the usual way)."""
    aroll = project.dir / "media" / "aroll.mp4"
    if not aroll.exists():
        return None
    if style_frames_it(comp_dir, data):
        return None
    rs = runs(data)
    if plain_share(rs) < MIN_SHARE:
        return None
    work = out.parent / (out.stem + ".pieces")
    work.mkdir(parents=True, exist_ok=True)
    total = sum(e - s for _, s, e in rs) or 1.0
    track = None
    try:                                                                 # captions of the plain stretches, drawn once each by the runtime
        plain = [(s, e) for k, s, e in rs if k == "plain"]
        caps = [c for c in data.get("captions") or [] if any(float(c["end"]) > s and float(c["start"]) < e for s, e in plain)]
        on_progress(0.01, f"Drawing {len(caps)} caption lines")
        track = caption_track(caption_stills(comp_dir, data, caps, work), float(data["duration"]), data["format"], work)
    except Exception as e:                                               # noqa: BLE001 — the ASS captions below are close enough
        import logging
        logging.getLogger(__name__).warning("caption stills failed, using ASS captions: %s", e, exc_info=True)
    designed = [(s, e) for k, s, e in rs if k == "designed"]
    drawn = None
    if designed:                                                         # all designed stretches in one render: the browsers start once
        drawn = designed_all(comp_dir, designed, work / "designed.mp4", fps=fps, quality=quality, gpu=gpu,
                             on_progress=lambda f, m: on_progress(0.05 + 0.6 * f, f"Drawing the designed scenes: {m}"))
    offset = {}
    o = 0.0
    for s, e in designed:
        offset[(s, e)] = o
        o += e - s
    from concurrent.futures import ThreadPoolExecutor

    pieces = [work / f"{i:03d}-{kind}.mp4" for i, (kind, s, e) in enumerate(rs)]

    def make(i: int) -> None:
        kind, s, e = rs[i]
        if kind == "plain":
            plain_piece(aroll, comp_dir, data, s, e, pieces[i], gpu=gpu, track=track)
        else:
            cut_piece(drawn, offset[(s, e)], e - s, pieces[i], fps=fps, gpu=gpu)
    on_progress(0.7, f"Cutting {len(rs)} stretches")
    with ThreadPoolExecutor(max_workers=3) as pool:                    # ffmpeg jobs side by side (NVENC takes several sessions at once)
        for _ in pool.map(make, range(len(rs))):
            pass
    on_progress(0.98, "Joining the pieces")
    join(pieces, out, fps=fps, gpu=gpu)
    import shutil
    shutil.rmtree(work, ignore_errors=True)
    return out

GREEN = "#00ff00"


def caption_moments(captions: list[dict], theme: dict) -> list[tuple[float, float, float]]:
    """When the caption picture changes within each line, as the runtime draws it (vt.js buildCaptions): [(from, to, moment to picture)].
    A line whose words appear one by one (reveal "words"), or whose spoken word lights up (styles pop, word, keyword), or that has highlight
    pills, changes at each word (and a lit word settles back at its end): one picture per change, taken just after it, when the change has
    played (0.2 s: the 0.12 to 0.2 s animations are done). Any other line is one picture, the whole line."""
    cap = (theme or {}).get("caption") or {}
    style, reveal = cap.get("style") or "box", cap.get("reveal") or "line"
    pop = style in ("pop", "word", "keyword")
    out: list[tuple[float, float, float]] = []
    for c in captions:
        a, b = float(c["start"]), float(c["end"])
        words = c.get("words") or []
        changes = {a}
        if reveal == "words" or pop or any(w.get("hl") for w in words):
            for w in words:
                changes.add(max(a, float(w.get("start", a))))
                if pop:
                    changes.add(max(a, float(w.get("end", a)) + 0.09))
        cuts = sorted(t for t in changes if a <= t < b - 0.05)
        for i, t in enumerate(cuts):
            e = cuts[i + 1] if i + 1 < len(cuts) else b
            out.append((t, e, round(min(e - 0.02, t + (0.6 if len(cuts) == 1 else 0.2)), 3)))
    return out


def caption_stills(comp_dir: Path, data: dict, captions: list[dict], work: Path) -> list[tuple[float, float, Path]]:
    """One picture of each caption line, drawn by the runtime itself (same font, box, border and highlight as the full render) over pure green,
    so ffmpeg can key the green out. One picture per change within a line (caption_moments: words appearing, the spoken word lit). Returns [(start, end, png)]."""
    import re

    from .hyperframes import snapshot

    if not captions:
        return []
    index = comp_dir / "index.html"
    full = index.read_text(encoding="utf-8")
    html = _prune(full, 0.0, float(data["duration"]))
    key = "window.__VT__ = "
    a = html.find(key)
    if a >= 0:
        import json

        b = html.find("</script>", a)
        d = json.loads(html[a + len(key):b].rstrip().rstrip(";"))
        d["scenes"], d["layers"], d["cues"] = [], [], []
        html = html[:a] + key + json.dumps(d, ensure_ascii=False) + ";" + html[b:]
    style = (f"<style>html,body,#root{{background:{GREEN} !important}} #root > :not(.cap-layer){{display:none !important}}"
             f" #root .cap-layer{{display:block !important}}</style>")
    html = html.replace("</head>", style + "</head>", 1) if "</head>" in html else style + html
    moments = caption_moments(captions, data.get("theme") or {})
    times = [m[2] for m in moments]
    shots: list[Path] = []
    backup = comp_dir / "index.full.html"
    backup.write_text(full, encoding="utf-8")
    try:
        index.write_text(html, encoding="utf-8")
        for i in range(0, len(times), 300):                               # 300 moments per call: fewer browser starts, a command line still well under the limit
            got = snapshot(comp_dir, work / f"caps-{i:05d}", times[i:i + 300])
            got = sorted(got, key=lambda p: int(re.search(r"frame-(\d+)", p.name).group(1)))      # frame-10 comes before frame-100 by number, not by text
            shots.extend(got[: len(times[i:i + 300])])
    finally:
        index.write_text(full, encoding="utf-8")
        backup.unlink(missing_ok=True)
    return [(a, b, p) for (a, b, _), p in zip(moments, shots)]


def caption_track(stills: list[tuple[float, float, Path]], duration: float, fmt: dict, work: Path) -> Path:
    """A lossless green-screen video of the captions over the whole video: each still from its line's start to the next line's start."""
    from PIL import Image

    W, H = int(fmt["width"]), int(fmt["height"])
    blank = work / "green.png"
    Image.new("RGB", (W, H), GREEN).save(blank)
    seq: list[tuple[Path, float]] = []
    t = 0.0
    for s, e, p in sorted(stills, key=lambda x: x[0]):
        if s > t + 0.01:
            seq.append((blank, s - t))
            t = s
        seq.append((p, max(0.04, e - t)))
        t = e
    if duration > t:
        seq.append((blank, duration - t))
    lst = work / "captions.txt"
    nl = chr(10)
    lst.write_text("".join(f"file '{p.as_posix()}'{nl}duration {d:.3f}{nl}" for p, d in seq) + f"file '{seq[-1][0].as_posix()}'{nl}", encoding="utf-8")
    out = work / "captions.mkv"
    cmd = [find_tool("ffmpeg"), "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", str(lst), "-vf", f"scale={W}:{H},fps=30",
           "-c:v", "ffv1", "-pix_fmt", "rgb24", str(out)]
    r = subprocess.run(cmd, capture_output=True, text=True, creationflags=CREATE_NO_WINDOW)
    if r.returncode != 0:
        raise RuntimeError("the caption track could not be made: " + r.stderr[-300:])
    return out

"""Words behind a person: the person of a scene's picture, cut out of it, is drawn once more in front of a layer that is marked `behind`.

A picture gets one cut-out. A video gets one for every frame of the seconds where such a layer is shown (IS-Net, vt/cutout.py), kept as a video with a
transparent background in the project's `media/front/` folder, so moving or restyling the words costs nothing and only new seconds are cut out again.
Until the cut-out is ready the words are simply on top of the picture, under the scene's other elements; an export waits for it.
"""
from __future__ import annotations

import logging
import subprocess
import threading
from pathlib import Path
from typing import Any, Callable, Iterator, Optional

from .util import CREATE_NO_WINDOW, find_tool, read_json, write_json

log = logging.getLogger(__name__)

FOLDER = "media/front"
PAD = 0.5                         # cut out a little more than asked: a small move of the layer needs no new work
MIN_SUBJECT = 0.004               # share of the picture that must belong to somebody
CPU_STEP = 3                      # without a graphics card every third frame is looked at and the outline in between is blended (one look takes about a second)
_LOCKS: dict[str, threading.Lock] = {}


def _key(path: Path) -> str:
    st = path.stat()
    return f"{st.st_size}-{st.st_mtime_ns}"


def _index(project) -> dict[str, list[dict]]:
    got = read_json(project.dir / FOLDER / "index.json", {})
    return got if isinstance(got, dict) else {}


def needs(data: dict) -> list[dict[str, Any]]:
    """The stretches of the composition where a layer goes behind somebody: [{scene (index), media, start, end (video seconds), at (media seconds of start)}]."""
    behind = [(float(c["start"]), float(c["end"])) for c in data.get("layers") or [] if c.get("behind")]
    if not behind or data.get("screen_recording"):
        return []
    out = []
    for i, sc in enumerate(data.get("scenes") or []):
        bd = sc.get("backdrop") or {}
        m = (data.get("media") or {}).get(bd.get("media"))
        if not m or m.get("role") == "shot" or m.get("loop"):
            continue
        s, e = float(sc["start"]), float(sc["end"])
        hits = [(max(s, a), min(e, b)) for a, b in behind if a < e and b > s]
        if not hits:
            continue
        a, b = min(h[0] for h in hits), max(h[1] for h in hits)
        first = float(bd["offset"] if bd.get("offset") is not None else m.get("trim") or 0)
        out.append({"scene": i, "media": bd["media"], "start": round(a, 3), "end": round(b, 3), "at": round(first + a - s, 3)})
    return out


def _find(project, data: dict, need: dict) -> tuple[Path, Optional[dict]]:
    """(the source, the finished cut-out that covers this stretch or None)."""
    src = Path(data["media"][need["media"]]["_abs"])
    if not src.exists():
        return src, None
    key, video = _key(src), data["media"][need["media"]]["kind"] == "video"
    for have in _index(project).get(need["media"], []):
        if have["key"] == key and (not video or (have["t0"] <= need["at"] + 0.002 and (have["t1"] >= need["at"] + need["end"] - need["start"] - 0.05 or have.get("last")))):
            if (project.dir / FOLDER / have["file"]).exists() or have.get("nobody"):
                return src, have
    return src, None


def attach(project, data: dict) -> list[dict]:
    """Tell the page about the finished cut-outs (scene.backdrop.front). Returns the stretches that still have to be made."""
    missing = []
    for need in needs(data):
        src, have = _find(project, data, need)
        if have is None:
            if src.exists():
                missing.append(need)
            continue
        if have.get("nobody"):
            continue
        m = data["media"][need["media"]]
        mid = f"front-{Path(have['file']).stem}"
        data["media"][mid] = {**m, "src": f"media/{have['file']}", "role": "front", "faces": [], "trim": 0, "loop": False, "_abs": str(project.dir / FOLDER / have["file"])}
        data["scenes"][need["scene"]]["backdrop"]["front"] = {"media": mid, "start": need["start"], "end": need["end"],
                                                              "in": round(max(0.0, need["at"] - have["t0"]), 3) if m["kind"] == "video" else 0}
    return missing


def composed(project) -> Optional[dict]:
    """The composition as it was last written, with the place of every media file, for a look at it outside the composer."""
    from .compose.composer import FORMATS
    from .director.media import composition_media

    data = read_json(project.comp_dir / FORMATS[project.meta().aspect]["tag"] / "data.json")
    if not isinstance(data, dict):
        return None
    where = composition_media(project)
    data["media"] = {k: {**m, **({"_abs": where[k]["_abs"]} if k in where else {})} for k, m in (data.get("media") or {}).items() if k in where}
    return data


def missing(project) -> tuple[Optional[dict], list[dict]]:
    data = composed(project)
    return data, [n for n in needs(data) if _find(project, data, n)[1] is None] if data else []


def states(project, data: dict) -> dict[str, str]:
    """For the editor, for every layer that goes behind: 'ready', 'waiting', or 'nobody' (no picture with somebody under it)."""
    found = needs(data)
    out = {}
    for c in data.get("layers") or []:
        if not c.get("behind"):
            continue
        mine = [_find(project, data, n)[1] for n in found if n["start"] < c["end"] and n["end"] > c["start"]]
        out[c["id"]] = "waiting" if any(h is None for h in mine) else "ready" if any(not h.get("nobody") for h in mine) else "nobody"
    return out


# --------------------------------------------------------------------------------------------------------------------------- making a cut-out
def _tidy(a):
    """The outline of who is in front: a soft edge, and nothing of the specks the model finds elsewhere in the room."""
    import numpy as np
    import scipy.ndimage as ndi

    small = a[::8, ::8] > 0.4
    lab, n = ndi.label(small)
    if n > 1:
        sizes = ndi.sum(small, lab, index=range(1, n + 1))
        keep = np.isin(lab, [i + 1 for i, s in enumerate(sizes) if s >= 0.08 * max(sizes)])
        keep = ndi.binary_dilation(keep, iterations=3)
        a = a * np.kron(keep, np.ones((8, 8), dtype=bool))[: a.shape[0], : a.shape[1]]
    return np.clip((a - 0.2) / 0.6, 0.0, 1.0)


def _frames(src: Path, t0: float, dur: float, w: int, h: int, fps: float) -> Iterator[Any]:
    import numpy as np

    p = subprocess.Popen([find_tool("ffmpeg"), "-v", "error", "-ss", f"{t0:.3f}", "-t", f"{dur:.3f}", "-i", str(src), "-vf", f"fps={fps:g},scale={w}:{h}",
                          "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], stdout=subprocess.PIPE, creationflags=CREATE_NO_WINDOW)
    try:
        while True:
            raw = p.stdout.read(w * h * 3)
            if len(raw) < w * h * 3:
                return
            yield np.frombuffer(raw, dtype=np.uint8).reshape(h, w, 3)
    finally:
        p.stdout.close()
        p.kill()
        p.wait()


def _with_outline(frames, matte: Callable[[Any], Any], step: int) -> Iterator[tuple[Any, Any]]:
    """(frame, outline) in order. Every `step`-th frame is looked at; the ones in between blend their neighbours. With a look at every frame the outline is
    evened out over three of them, because a model that sees one frame at a time flickers at the edge."""
    if step > 1:
        held, last = [], None
        for i, f in enumerate(frames):
            if i % step:
                held.append(f)
                continue
            now = matte(f)
            for k, g in enumerate(held, 1):
                yield g, last + (now - last) * (k / step)
            held, last = [], now
            yield f, now
        for g in held:
            yield g, last
        return
    before, cur, a_cur = None, None, None
    for f in frames:
        a = matte(f)
        if cur is not None:
            yield cur, (a_cur if before is None else before) * 0.25 + a_cur * 0.5 + a * 0.25
            before = a_cur
        cur, a_cur = f, a
    if cur is not None:
        yield cur, (a_cur if before is None else before) * 0.25 + a_cur * 0.75


def cut_video(src: Path, dst: Path, t0: float, dur: float, *, w: int, h: int, fps: float, matte=None, step: Optional[int] = None,
              progress: Callable[[float], None] = lambda f: None) -> float:
    """The person of `src` from t0 on, on a transparent background (WebM). Returns the average share of the picture they fill."""
    import numpy as np
    from PIL import Image

    if matte is None:
        from . import cutout, gpu

        step = step or (1 if any("CUDA" in str(p) for p in gpu.onnx_providers()) else CPU_STEP)
        matte = lambda f: _tidy(cutout.matte(Image.fromarray(f)))        # noqa: E731
    total = max(1, round(dur * fps))
    enc = subprocess.Popen([find_tool("ffmpeg"), "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", f"{w}x{h}", "-r", f"{fps:g}", "-i", "-",
                            "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-deadline", "realtime", "-cpu-used", "8", "-row-mt", "1", "-threads", "2", "-crf", "22", "-b:v", "0",
                            "-g", f"{max(1, round(fps))}", "-auto-alt-ref", "0", str(dst)], stdin=subprocess.PIPE, creationflags=CREATE_NO_WINDOW)
    filled, n = 0.0, 0
    try:
        for f, a in _with_outline(_frames(src, t0, dur, w, h, fps), matte, step or 1):
            enc.stdin.write(np.dstack([f, (a * 255).astype("uint8")]).tobytes())
            filled, n = filled + float(a.mean()), n + 1
            if n % 5 == 0:
                progress(min(1.0, n / total))
        enc.stdin.close()
        if enc.wait() != 0 or not n:
            raise RuntimeError("The person could not be cut out of this video.")
    except BaseException:
        enc.kill()
        enc.wait()
        dst.unlink(missing_ok=True)
        raise
    return filled / n


def _rate(src: Path) -> float:
    r = subprocess.run([find_tool("ffprobe"), "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=avg_frame_rate", "-of", "csv=p=0", str(src)],
                       capture_output=True, text=True, creationflags=CREATE_NO_WINDOW).stdout.strip().split("\n")[0].strip(",")
    try:
        a, _, b = r.partition("/")
        return min(60.0, max(10.0, float(a) / float(b or 1)))
    except (ValueError, ZeroDivisionError):
        return 30.0


def make(project, data: dict, missing: list[dict], progress: Callable[[float, str], None] = lambda f, m: None) -> int:
    """Cut out everybody the page is still missing. One at a time for a project; what another run finished meanwhile is not made again."""
    from . import cutout as CO

    folder = project.dir / FOLDER
    folder.mkdir(parents=True, exist_ok=True)
    made = 0
    with _LOCKS.setdefault(project.id, threading.Lock()):
        CO.ensure_model(lambda f, m: progress(0.3 * f, m))
        for i, need in enumerate(missing):
            src, have = _find(project, data, need)
            if have is not None or not src.exists():
                continue
            m = data["media"][need["media"]]
            say = lambda f: progress(0.3 + 0.7 * (i + f) / len(missing), "Finding the person in the picture")      # noqa: E731, B023
            say(0.0)
            entry: dict[str, Any] = {"key": _key(src), "t0": 0.0, "t1": 0.0}
            if m["kind"] == "video":
                from .aroll import video_info

                info = video_info(src) or {}
                length, fps = float(info.get("duration") or 0), _rate(src)
                k = min(1.0, 1920 / max(info["width"], info["height"]))
                w, h = (max(2, int(info[d] * k) // 2 * 2) for d in ("width", "height"))
                t0 = round(int(max(0.0, need["at"] - PAD) * fps) / fps, 4)             # on a frame of the source, so the person and the picture are the same frame
                t1 = min(length, need["at"] + need["end"] - need["start"] + PAD)
                entry.update(t0=t0, t1=round(t1, 3), last=t1 >= length - 0.05)
                name = f"{need['media'][:30]}-{int(t0 * 1000)}-{int(t1 * 1000)}.webm"
                share = cut_video(src, folder / name, t0, t1 - t0, w=w, h=h, fps=fps, progress=say)
            else:
                name = f"{need['media'][:30]}.png"
                share = CO.cut_out(src, folder / name)["kept"]
            entry["file"] = name
            if share < MIN_SUBJECT:
                (folder / name).unlink(missing_ok=True)
                entry["nobody"] = True
            index = _index(project)
            old = index.get(need["media"], [])
            keep = [e for e in old if e["key"] == entry["key"] and not (entry["t0"] <= e["t0"] and entry["t1"] >= e["t1"]) and e["file"] != name]
            index[need["media"]] = keep + [entry]
            write_json(folder / "index.json", index)
            for e in old:                                                              # an older version of the picture, or a stretch the new one covers
                if e not in keep and e["file"] != name:
                    try:
                        (folder / e["file"]).unlink(missing_ok=True)
                    except OSError:                                                    # still open in the preview: the next run takes it away
                        log.info("could not remove %s yet", e["file"])
            made += 1
    return made

"""The gallery's moving previews (PLAN-STYLES S5): one tiny silent film per style, made by the same renderer as a real video.

    python scripts/style_previews.py [slug ...] [--still] [--out DIR]

Each style that can be made has `server/design/styles/<slug>/demo.json`: two short sentences and the scenes a director would give them, in the
Video Script format. Words are named "1.3" (line 1, word 3). The result goes to `<style>/preview/`: poster.webp (640 px) and loop.mp4 (640 px, silent).
It is slow on a processor, so the workflow "Style previews" runs it on GitHub; `--still` makes only the poster."""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "server"), str(ROOT / "scripts")]
STYLES = ROOT / "server" / "design" / "styles"
ASPECT = "16:9"
_WORD = re.compile(r"^\d+\.\d+$")


def demos() -> list[str]:
    return sorted(f.parent.name for f in STYLES.glob("*/demo.json"))


def _timed(lines: list[str]):
    """The sentences as words with made-up times, at the pace of a calm voice."""
    from vt.schema import Beat, Beats, Transcript, Word

    words, beats, ids, t = [], [], {}, 0.25
    for li, line in enumerate(lines, 1):
        mine, start = [], t
        for wi, tok in enumerate(line.split(), 1):
            w = Word(id=f"w{len(words) + 1}", text=tok, start=round(t, 3), end=round(t + 0.14 + 0.028 * len(tok), 3), lang="en")
            words.append(w)
            mine.append(w.id)
            ids[f"{li}.{wi}"] = w.id
            t = w.end + 0.04
        beats.append(Beat(id=f"b{li}", word_ids=mine, start=round(start, 3), end=round(t, 3), text=line))
        t += 0.35
    return Transcript(language="en", words=words), Beats(beats=beats), ids, round(t + 0.5, 3)


def _named(value, ids: dict[str, str], key: str = ""):
    """The same data with "1.3" turned into the word's id, only where a word is named."""
    if isinstance(value, dict):
        return {k: _named(v, ids, k) for k, v in value.items()}
    if isinstance(value, list):
        return [_named(v, ids, key) for v in value]
    if key in ("at_word", "highlight_words") and isinstance(value, str) and _WORD.match(value):
        return ids[value]
    return value


def build(slug: str):
    """(scenes, transcript, beats, theme name, seconds, pictures by id) of a style's demo. Everything is checked by the same models a video uses."""
    from vt.script.compile import compile_script
    from vt.script.models import VideoScript

    demo = json.loads((STYLES / slug / "demo.json").read_text(encoding="utf-8"))
    style = json.loads((STYLES / slug / "style.json").read_text(encoding="utf-8"))
    theme = style.get("theme") or demo["theme"]
    tr, beats, ids, seconds = _timed(demo["lines"])
    scenes = [{"id": f"s{i}", "beats": [f"b{i}"], **sc} for i, sc in enumerate(_named(demo["scenes"], ids), 1)]
    script = VideoScript.model_validate({"kind": demo.get("kind", "explainer"), "meta": {"language": "en", "aspect": ASPECT}, "planner": "manual",
                                         "cast": demo.get("cast", []), "sets": demo.get("sets", []), "scenes": scenes})
    return compile_script(script, tr, beats, theme), tr, beats, theme, seconds, demo.get("pictures", {})


def compose(slug: str, work: Path) -> tuple[Path, float]:
    import style_pictures
    from vt import paths
    from vt.compose.composer import resolve_composition, write_composition
    from vt.project import load_theme
    from vt.util import read_json

    sf, tr, beats, theme_name, seconds, pictures = build(slug)
    theme = load_theme(theme_name)
    media = {}
    for pid, what in pictures.items():
        f = work / f"{slug}-{pid}.jpg"
        style_pictures.draw(what, f)
        w, h = style_pictures.SIZES.get(what, (style_pictures.W, style_pictures.H))
        media[pid] = {"src": f"media/{f.name}", "kind": "image", "fx": 0.5, "fy": 0.5, "w": w, "h": h, "trim": 0,
                      "loop": False, "_abs": str(f)}
    if any(sc.shot for sc in sf.scenes):                                   # drawn scenes: in a video of their own, as in the app
        import shutil

        from vt import shots as SH
        from vt.project import Project
        from vt.schema import MediaItem, ProjectMeta

        p = Project(slug, work / "videos")
        (p.dir / "media").mkdir(parents=True)
        for pid, m in media.items():
            shutil.copyfile(m["_abs"], p.dir / m["src"])
        p.save_meta(ProjectMeta(id=slug, title=slug, language="en", aspect=ASPECT, theme=theme_name, created_at="",
                                media=[MediaItem(id=pid, file=m["src"], kind="image", width=m["w"], height=m["h"]) for pid, m in media.items()]))
        for name in {sc.shot for sc in sf.scenes if sc.shot}:
            (p.dir / "shots" / name).mkdir(parents=True)
            shutil.copyfile(STYLES / slug / "shots" / f"{name}.html", p.dir / "shots" / name / "index.html")
        sf, drawn = SH.place_on_scenes(p, sf, ASPECT)
        media.update(drawn)
    data = resolve_composition(sf, tr, beats, theme, ASPECT, seconds, read_json(paths.ICONS / "lucide.json", {}), media=media, language="en")
    return write_composition(work / slug, data, theme, slug).parent, seconds


def make(slug: str, out: Path, still: bool = False) -> None:
    from PIL import Image

    from vt.render.hyperframes import render_silent, snapshot
    from vt.util import find_tool

    demo = json.loads((STYLES / slug / "demo.json").read_text(encoding="utf-8"))
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        comp, seconds = compose(slug, Path(tmp))
        at = min(float(demo.get("poster", seconds - 1.0)), seconds - 0.1)
        frame = snapshot(comp, Path(tmp) / "snap", [at], gpu=False)[0]
        Image.open(frame).convert("RGB").resize((640, 360), Image.LANCZOS).save(out / "poster.webp", quality=82, method=6)
        if still:
            return
        film = render_silent(comp, Path(tmp) / f"{slug}.mp4", fps=24, gpu=False)
        subprocess.run([find_tool("ffmpeg"), "-y", "-v", "error", "-i", str(film), "-an", "-vf", "scale=640:360:flags=lanczos", "-c:v", "libx264",
                        "-preset", "slow", "-crf", "27", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(out / "loop.mp4")], check=True)


def main() -> int:
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("slugs", nargs="*")
    a.add_argument("--still", action="store_true", help="only the posters")
    a.add_argument("--out", type=Path, help="write to DIR/<slug>/ instead of the style's own preview folder")
    args = a.parse_args()
    failed = []
    for slug in args.slugs or demos():
        try:
            make(slug, args.out / slug if args.out else STYLES / slug / "preview", args.still)
            print(f"{slug}: made", flush=True)
        except Exception as e:  # noqa: BLE001 — one style that fails must not hide the others
            failed.append(slug)
            print(f"{slug}: FAILED {type(e).__name__}: {e}", flush=True)
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())

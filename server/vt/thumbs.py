"""Scene thumbnails for the Studio scene list (one HyperFrames snapshot call for all scenes)."""
from __future__ import annotations

import hashlib
import shutil
from pathlib import Path

from .compose import FORMATS, compose_project
from .project import Project
from .render.hyperframes import snapshot
from .util import json_text, read_json, write_json

# Shown at most a few hundred pixels tall (the scene list, the timeline's scene clips, a video's cover on the home page). Full 1080x1920
# frames cost ~8 MB each once decoded in the editor (PLAN-RUST.MD R5: 40 MB for five scenes); 640 px on the long side is enough for 2x screens.
MAX_SIDE = 640
FORMAT_VERSION = "2"                      # part of the cache key: older full-size PNG thumbnails are made again once


def _shrink(src: Path, dst: Path) -> None:
    from PIL import Image

    with Image.open(src) as im:
        im = im.convert("RGB")
        im.thumbnail((MAX_SIDE, MAX_SIDE), Image.LANCZOS)
        im.save(dst, "JPEG", quality=85, optimize=True)


def thumbs_dir(project: Project, aspect: str) -> Path:
    return project.dir / "thumbs" / FORMATS[aspect]["tag"]


def make_thumbnails(project: Project, aspect: str) -> dict:
    """Return {"hash": str, "scenes": {scene_id: filename}}. Skips work when scenes/theme/transcript are unchanged."""
    index = compose_project(project, aspect)
    data = read_json(index.parent / "data.json")
    sig = hashlib.sha1(FORMAT_VERSION.encode() + json_text(data, indent=2)).hexdigest()[:12]            # with the spaces the file had until 0.6.33: the pictures made then stay valid
    out = thumbs_dir(project, aspect)
    manifest = read_json(out / "manifest.json")
    if manifest and manifest.get("hash") == sig:
        return manifest
    times = []
    for sc in data["scenes"]:
        span = sc["end"] - sc["start"]
        last = max((e["at"] for e in sc["elements"]), default=sc["start"])
        times.append(round(min(sc["end"] - 0.05, max(sc["start"] + 0.9, last + 0.9, sc["start"] + span * 0.5)), 3))
    tmp = out / "_tmp"
    files = snapshot(index.parent, tmp, times)
    if not project.meta_path.exists():                 # the project was deleted while its frames were drawn: leave no folder behind
        shutil.rmtree(project.dir / "thumbs", ignore_errors=True)
        try:
            project.dir.rmdir()                         # only when nothing else is in it
        except OSError:
            pass
        return {"hash": "", "scenes": {}}
    out.mkdir(parents=True, exist_ok=True)
    mapping: dict[str, str] = {}
    for sc, f in zip(data["scenes"], files):
        name = f"{sc['id']}-{sig}.jpg"
        _shrink(Path(f), out / name)
        mapping[sc["id"]] = name
    shutil.rmtree(tmp, ignore_errors=True)
    before = set((manifest or {}).get("scenes", {}).values())      # an open editor still shows these until it asks for the new list
    manifest = {"hash": sig, "scenes": mapping}
    write_json(out / "manifest.json", manifest)
    for old in [*out.glob("*.png"), *out.glob("*.jpg")]:
        if old.name not in mapping.values() and old.name not in before:
            old.unlink(missing_ok=True)
    return manifest


def card(project: Project, src: Path) -> Path:
    """A small copy of a picture for the home page's video cards (a cover, an older full-size thumbnail); the picture itself when it is
    small already. Shown 200 px wide, a 1080x1920 picture held ~8 MB of graphics memory per card (PLAN-RUST.MD R5)."""
    dst = project.dir / "thumbs" / "cards" / f"{src.parent.name}-{src.stem}.jpg"
    try:
        if dst.exists() and dst.stat().st_mtime >= src.stat().st_mtime:
            return dst
        from PIL import Image

        with Image.open(src) as im:
            if max(im.size) <= MAX_SIDE:
                return src
        dst.parent.mkdir(parents=True, exist_ok=True)
        _shrink(src, dst)
        return dst
    except (OSError, ValueError) as e:                     # an unreadable picture: the card shows it as it is
        import logging

        logging.getLogger(__name__).warning("a card picture could not be made from %s: %s", src, e)
        return src

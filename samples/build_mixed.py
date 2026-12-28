"""Builds projects/mixed: the reference video (build_reference.py) with what some browser suites need beside it: a scene drawn in code (shot "steps" in scene s3),
a bar chart in scene s2, a picture in the media bin, and a finished file (a plain colour) to post. Suites work on copies of it (e2e/common.mjs, ownCopy). Usage: python samples/build_mixed.py [project-id]"""
from __future__ import annotations

import json
import subprocess
import sys

import build_reference

from vt.project import Project
from vt.schema import MediaItem

SHOT = """<!doctype html>
<html><head><meta charset="utf-8"><style>
:root{--ground:#16324f;--accent:#ffb703}
html,body{margin:0;width:1080px;height:1920px;overflow:hidden;background:var(--ground)}
#root{position:relative;width:1080px;height:1920px;font-family:sans-serif;color:#fff}
[data-vt-id]{position:absolute}
.head{left:140px;top:420px;width:800px;font-size:110px;font-weight:800;line-height:1.1}
.bar{left:140px;top:760px;width:800px;height:40px;background:var(--accent)}
.note{left:140px;top:880px;width:800px;font-size:64px}
</style></head><body>
<div id="root" data-composition-id="root" data-start="0" data-duration="4" data-width="1080" data-height="1920">
<div class="head" data-vt-id="head">Three steps</div>
<div class="bar" data-vt-id="bar"></div>
<div class="note" data-vt-id="note">What is left is yours</div>
</div>
<script src="runtime/gsap.min.js"></script><script>
window.__timelines = window.__timelines || {};
const tl = gsap.timeline({ paused: true });
tl.from('[data-vt-id="bar"]', { scaleX: 0, transformOrigin: '0 50%', duration: 0.6 }, 0.1);
tl.set({}, {}, 4);
window.__timelines['root'] = tl;
</script></body></html>
"""


def main(pid: str = "mixed") -> None:
    build_reference.main(pid)
    proj = Project(pid)
    shot = proj.dir / "shots" / "steps"
    shot.mkdir(parents=True)
    (shot / "index.html").write_text(SHOT, encoding="utf-8")
    (shot / "shot.json").write_text(json.dumps({"title": "Three steps", "knobs": [{"name": "--accent", "label": "Accent", "kind": "color"}]}), encoding="utf-8")
    plan = proj.scenes().model_dump()
    s2, s3 = plan["scenes"][1], plan["scenes"][2]
    s3["shot"], s3["elements"] = "steps", []
    s2["elements"][1] = {"type": "bar_chart", "bars": [{"label": "গ্রস", "value": 4}, {"label": "নেট", "value": 3}], "at_word": s2["elements"][1]["at_word"]}
    proj.save_scenes(type(proj.scenes()).model_validate(plan))
    (proj.dir / "media").mkdir(exist_ok=True)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", "color=0xffb703:s=400x400:d=1", "-frames:v", "1", str(proj.dir / "media" / "sun.png")], check=True)
    meta = proj.meta()
    meta.title = "Mixed sample"
    meta.media = [MediaItem(id="sun", file="media/sun.png", kind="image", width=400, height=400, caption="A sun")]
    proj.save_meta(meta)
    proj.exports_dir.mkdir(exist_ok=True)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", "color=0x16324f:s=270x480:r=10:d=17.6", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono", "-shortest", "-pix_fmt", "yuv420p",
                    str(proj.exports_dir / "mixed.9x16.mp4")], check=True)
    print("built", proj.dir)


if __name__ == "__main__":
    main(*(sys.argv[1:2] or []))

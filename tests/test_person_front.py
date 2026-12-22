"""Words behind a person (vt/person_front.py): the person of the picture is cut out and drawn once more in front of them. The 'person' here is a red block
that walks across a blue room, found by its colour, so no model is needed; what the page really draws is measured in its pixels."""
import subprocess

import numpy as np
import pytest
from PIL import Image

from vt import layers as L
from vt import paths
from vt import person_front as PF
from vt.project import Project
from vt.util import find_tool, write_json

W, H, FPS, DUR = 360, 640, 25, 4


def _red(f):
    return ((f[..., 0] > 150) & (f[..., 2] < 110)).astype("float32")


def _project(tmp_path, monkeypatch, *, picture=False):
    monkeypatch.setattr(paths, "PROJECTS", tmp_path / "projects")
    src = tmp_path / "talk.mp4"
    subprocess.run([find_tool("ffmpeg"), "-y", "-v", "error", "-f", "lavfi", "-i", f"color=c=0x2040c0:s={W}x{H}:r={FPS}:d={DUR}", "-f", "lavfi", "-i", f"color=c=0xd02020:s=120x440:r={FPS}:d={DUR}",
                    "-f", "lavfi", "-i", f"sine=300:duration={DUR}", "-filter_complex", "[0][1]overlay=x='40+40*t':y=200[v]", "-map", "[v]", "-map", "2:a", "-pix_fmt", "yuv420p", "-c:a", "aac", str(src)], check=True)
    p = Project.create("Talk", src, language="en")
    words = [{"id": f"w{i + 1}", "text": f"word{i}", "start": round(i * 0.5 + 0.05, 3), "end": round(i * 0.5 + 0.45, 3), "lang": "en"} for i in range(8)]
    write_json(p.transcript_path, {"language": "en", "words": words})
    write_json(p.cuts_path, {"source_duration": DUR, "keep": [[0, DUR]]})
    write_json(p.dir / "beats.json", {"beats": [{"id": "b1", "word_ids": [w["id"] for w in words], "start": 0.05, "end": 3.95, "text": "x"}]})
    (p.dir / "media").mkdir(exist_ok=True)
    item = {"id": "aroll", "file": "media/aroll.mp4", "kind": "video", "role": "a_roll", "width": W, "height": H, "duration": DUR}
    if picture:
        im = Image.new("RGB", (W, H), "#2040c0")
        im.paste("#d02020", (120, 200, 240, 640))
        im.save(p.dir / "media" / "photo.png")
        item = {"id": "photo", "file": "media/photo.png", "kind": "image", "width": W, "height": H}
    else:
        (p.dir / "media" / "aroll.mp4").write_bytes(src.read_bytes())
    meta = p.meta()
    p.save_meta(meta.model_validate({**meta.model_dump(), "aspect": "9:16", "media": [item]}))
    write_json(p.dir / "scenes.json", {"theme": "paper", "scenes": [{"id": "s1", "beats": ["b1"], "layout": "lower", "elements": [], "backdrop": {
        "media": item["id"], "motion": "none", "scrim": {"kind": "none", "strength": 0, "ink": "light"}, **({} if picture else {"offset": 0})}}]})
    return p


def _words_behind(p, start=1.0, dur=2.0, **more):
    doc = {"tracks": [{"id": "t1", "kind": "visual"}], "clips": [{"id": "c1", "track": "t1", "type": "text", "text": "MMMMMMMM", "start": start, "dur": dur, "x": 0.5, "y": 0.55, "w": 1.0,
                                                                  "style": {"size": 0.12, "color": "#ffffff", "weight": 900}, "behind": True, **more}]}
    clean, errors = L.validate(doc, DUR, L.media_kinds(p))
    assert not errors
    L.save(p, clean)


def _data(p):
    from vt.compose.composer import compose_project

    compose_project(p, "9:16", captions=False)
    return PF.composed(p)


def test_which_stretch_is_cut_out_and_when_again(tmp_path, monkeypatch):
    p = _project(tmp_path, monkeypatch)
    _words_behind(p)
    data = _data(p)
    need, = PF.needs(data)
    assert (need["media"], need["start"], need["end"], need["at"]) == ("aroll", 1.0, 3.0, 1.0)
    assert PF.states(p, data) == {"c1": "waiting"} and "front" not in data["scenes"][0]["backdrop"]
    real = PF.cut_video
    monkeypatch.setattr(PF, "cut_video", lambda *a, **k: real(*a, **{**k, "matte": _red, "step": 1}))
    monkeypatch.setattr("vt.cutout.ensure_model", lambda *_: None)
    assert PF.make(p, *PF.missing(p)) == 1
    data = _data(p)
    front = data["scenes"][0]["backdrop"]["front"]
    assert PF.states(p, data) == {"c1": "ready"} and front["start"] == 1.0 and abs(front["in"] - 0.5) < 0.05
    _words_behind(p, start=1.3)                                                # moved a little: nothing new to cut out
    _data(p)
    assert PF.missing(p)[1] == []
    _words_behind(p, start=0.0, dur=3.9)                                       # longer: cut out again, and the short one is thrown away
    _data(p)
    assert PF.make(p, *PF.missing(p)) == 1 and len(list((p.dir / PF.FOLDER).glob("*.webm"))) == 1
    # who is there is kept, the room is transparent, and the outline is of the same moment
    cut = next((p.dir / PF.FOLDER).glob("*.webm"))
    raw = subprocess.run([find_tool("ffmpeg"), "-v", "error", "-c:v", "libvpx-vp9", "-i", str(cut), "-ss", "2", "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgba", "-"], capture_output=True).stdout
    a = np.frombuffer(raw, np.uint8).reshape(H, W, 4)[..., 3]
    assert a[400, 180] > 240 and a[400, 60] < 10 and a[100, 180] < 10
    xs = np.flatnonzero(a[400] > 128)
    assert abs(xs[0] - 120) <= 3 and abs(xs[-1] - 239) <= 3


def test_nobody_there(tmp_path, monkeypatch):
    p = _project(tmp_path, monkeypatch)
    _words_behind(p)
    _data(p)
    real = PF.cut_video
    monkeypatch.setattr(PF, "cut_video", lambda *a, **k: real(*a, **{**k, "matte": lambda f: np.zeros(f.shape[:2], "float32"), "step": 1}))
    monkeypatch.setattr("vt.cutout.ensure_model", lambda *_: None)
    PF.make(p, *PF.missing(p))
    data = _data(p)
    assert PF.states(p, data) == {"c1": "nobody"} and PF.missing(p)[1] == [] and "front" not in data["scenes"][0]["backdrop"]


def test_the_outline_between_two_looks_is_blended():
    frames = [np.full((2, 2, 3), i, "uint8") for i in range(6)]
    got = list(PF._with_outline(iter(frames), lambda f: np.full((2, 2), float(f[0, 0, 0])), 3))
    assert [int(f[0, 0, 0]) for f, _ in got] == [0, 1, 2, 3, 4, 5] and [round(float(a[0, 0]), 2) for _, a in got] == [0, 1, 2, 3, 3, 3]
    got = list(PF._with_outline(iter(frames), lambda f: np.full((2, 2), float(f[0, 0, 0])), 1))
    assert [int(f[0, 0, 0]) for f, _ in got] == [0, 1, 2, 3, 4, 5] and [round(float(a[0, 0]), 2) for _, a in got][1:5] == [1, 2, 3, 4]


@pytest.mark.slow
@pytest.mark.browser
@pytest.mark.parametrize("picture", [False, True])
def test_the_page_draws_room_words_person(tmp_path, monkeypatch, picture):
    from vt.render.hyperframes import BIN, snapshot

    if not BIN.exists():
        pytest.skip("HyperFrames is not installed")
    p = _project(tmp_path, monkeypatch, picture=picture)
    _words_behind(p)
    _data(p)
    real = PF.cut_video
    monkeypatch.setattr(PF, "cut_video", lambda *a, **k: real(*a, **{**k, "matte": _red, "step": 1}))
    monkeypatch.setattr("vt.cutout.ensure_model", lambda *_: None)
    monkeypatch.setattr("vt.cutout.matte", lambda im: _red(np.asarray(im.convert("RGB"))))
    PF.make(p, *PF.missing(p))
    _data(p)
    shots = snapshot(p.comp_dir / "9x16", tmp_path / "shots", [0.5, 2.0, 3.5])

    def white(path):
        im = np.asarray(Image.open(path).convert("RGB").resize((W, H))).astype(int)
        band = im[325:380]                                                     # where the words are
        x0 = 120 if picture or path is shots[1] else 0
        person = band[:, x0 + 10:x0 + 110]
        room = np.concatenate([band[:, 5:x0 - 10], band[:, x0 + 130:W - 5]], axis=1) if x0 else band
        return (person.min(axis=2) > 200).mean(), (room.min(axis=2) > 200).mean()
    before, during, after = (white(s) for s in shots)
    assert during[0] == 0 and during[1] > 0.15, during                         # letters on the room, none on the person
    assert before[1] == 0 and after[1] == 0

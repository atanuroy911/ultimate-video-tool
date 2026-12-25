"""The 3D stage of drawn scenes (docs/plans/PLAN-APP-FILM.MD): the person's own pictures and recordings inside a shot, what the layout check sees of 3D things,
the rate of an export, and what the director is told."""
import shutil
import subprocess
import tempfile
from pathlib import Path

import pytest

from vt import paths, shots
from vt.project import Project
from vt.schema import Beat, Beats, MediaItem, ProjectMeta, Transcript, Word
from vt.util import find_tool

PAGE = """<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;width:1920px;height:1080px;overflow:hidden;background:#0647d6}#root{position:relative;width:1920px;height:1080px}
[data-vt-id]{position:absolute}.t{z-index:3;font:800 150px sans-serif;color:#fff;white-space:nowrap}</style></head><body>
<div id="root" data-composition-id="root" data-start="0" data-duration="2" data-width="1920" data-height="1080"><div class="t" data-vt-id="line" style="left:%dpx;top:300px">Two words</div></div>
<script src="runtime/gsap.min.js"></script><script src="runtime/vt-stage.js"></script><script>
const tl = gsap.timeline({ paused: true }), st = VTStage(), ph = st.phone({ id: 'phone', x: 1400, y: 560, w: 400, drift: 0, screen: '%s' });
tl.to(ph, { x: 1300, duration: 1 }, 0.5); st.words(tl, 'line', [0.2, 0.9]); st.start(tl);
</script></body></html>"""


@pytest.fixture()
def video(tmp_path):
    p = Project("film", tmp_path)
    (p.dir / "media").mkdir(parents=True)
    # red for one second, then green: what a scene shows says which second of the recording it is
    subprocess.run([find_tool("ffmpeg"), "-v", "error", "-y", "-f", "lavfi", "-i", "color=red:s=360x780:r=30:d=1", "-f", "lavfi", "-i", "color=green:s=360x780:r=30:d=1",
                    "-filter_complex", "concat=n=2", "-pix_fmt", "yuv420p", str(p.dir / "media" / "rec.mp4")], check=True)
    p.save_meta(ProjectMeta(id="film", title="film", language="en", aspect="16:9", theme="paper", created_at="",
                            media=[MediaItem(id="rec", file="media/rec.mp4", kind="video", width=360, height=780, duration=2.0)]))
    return p


def _write(p, html, name="s"):
    d = shots.shot_dir(p, name)
    d.mkdir(parents=True, exist_ok=True)
    (d / "index.html").write_text(html, encoding="utf-8")
    return d


def test_a_scene_on_the_stage_is_a_good_shot():
    assert shots.problems("s", PAGE % (100, "")) == []
    assert any("__timelines" in x for x in shots.problems("s", (PAGE % (100, "")).replace("st.start(tl);", "")))


def test_a_picture_that_is_not_there_is_said_in_words(video):
    have = {m.id: m for m in video.meta().media}
    say = lambda name: shots.media_problems(PAGE % (100, name), have)                      # noqa: E731
    assert say("media:rec@0.2-1.8") == [] and say("media:rec") == []
    assert "no such picture" in say("media:home")[0] and "rec" in say("media:home")[0]
    assert "runs from 0 to 2 s" in say("media:rec@1-9")[0]
    d = _write(video, PAGE % (100, "media:home"))
    with pytest.raises(shots.ShotError, match="no such picture"):
        shots.build(d, d / "b")


def test_a_piece_of_a_recording_goes_into_the_page(video):
    d = _write(video, PAGE % (100, "media:rec@0.5-1.5"))
    out = shots.build(d, d / "b")
    js = (out / "runtime" / "media.js").read_text(encoding="utf-8")
    assert 28 <= js.count("data:image/jpeg") <= 32 and (out / "runtime" / "vt-stage.js").exists()
    html = (out / "index.html").read_text(encoding="utf-8")
    assert html.index("runtime/media.js") < html.index("runtime/gsap.min.js")
    light = (shots.build(d, d / "e", editor=True) / "index.html").read_text(encoding="utf-8")
    assert light.count("data:image/jpeg") < 8 and "vt-stage.js\"" not in light, "the editor's page asks for no file"
    before = shots.fingerprint(d)
    (video.dir / "media" / "rec.mp4").write_bytes((video.dir / "media" / "rec.mp4").read_bytes() + b"0")
    assert shots.fingerprint(d) != before, "a new recording is a new picture"


def test_the_layout_check_sees_the_phone_and_words_that_run_over_it(video):
    good = shots.facts(_write(video, PAGE % (60, "media:rec@0-1"), "good"))
    assert good["shapes"] == ["phone"] and not [f for f in good["faults"] if "runs over" in f["says"]]
    bad = shots.facts(_write(video, PAGE % (700, "media:rec@0-1"), "bad"))
    assert any('"line" runs over "phone"' in f["says"] for f in bad["faults"])


def test_the_phone_plays_the_right_second_and_moves_with_the_persons_edit(video, tmp_path):
    from PIL import Image

    html = (PAGE % (60, "")).replace("tl.to(ph, { x: 1300, duration: 1 }, 0.5);", "st.show(ph, 'media:rec', 0, 2);")
    d = _write(video, html)
    a, b = (Image.open(f).convert("RGB") for f in shots.frames(d, tmp_path / "f", [0.4, 1.6]))
    assert a.getpixel((1400, 700))[0] > 180 > a.getpixel((1400, 700))[1] and b.getpixel((1400, 700))[1] > 90 > b.getpixel((1400, 700))[0]
    moved = Image.open(shots.frames(d, tmp_path / "g", [0.4], overrides={"elements": {"phone": {"x": -500}}})[0]).convert("RGB")
    assert moved.getpixel((900, 700))[0] > 180 and moved.getpixel((1400, 700))[2] > 150


def test_an_export_at_60_draws_the_scenes_at_60(video, monkeypatch):
    drawn = []

    def render(d, out, *, fps=30, gpu=True, theme=None):
        drawn.append(fps)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(b"x")
        return out

    monkeypatch.setattr(shots, "render", render)
    d = _write(video, PAGE % (60, "media:rec@0-1"))
    normal, fast = shots.cached_render(d), shots.cached_render(d, fps=60)
    assert drawn == [30, 60] and normal.exists() and fast.exists(), "the editor's own render stays"
    assert shots._ready_or_last(d, None, lambda: None) == normal
    normal.unlink()
    assert shots.cached_render(d) == fast and shots._ready_or_last(d, None, lambda: None) == fast and len(drawn) == 2, "the smoother one serves the editor too"
    (d / "index.html").write_text(PAGE % (90, "media:rec@0-1"), encoding="utf-8")
    assert shots.cached_render(d) != fast and drawn == [30, 60, 30], "but not once the scene has changed"


def test_the_phone_is_in_the_finished_film_too(video, tmp_path):
    """The exporter gives a page a stand-in for its timeline: stills were right while the film had no 3D in it (2026-12-25). So this one looks at a film."""
    from PIL import Image

    d = _write(video, (PAGE % (60, "")).replace("tl.to(ph, { x: 1300, duration: 1 }, 0.5);", "st.show(ph, 'media:rec', 0, 2);").replace('data-duration="2"', 'data-duration="1.7"'))
    kept = Path(tempfile.gettempdir()).glob("hyperframes-extract-cache-*/hfcache*")
    before = {p.name for p in kept}
    film = shots.render(d, tmp_path / "s.mp4", fps=5, gpu=False)
    assert {p.name for p in Path(tempfile.gettempdir()).glob("hyperframes-extract-cache-*/hfcache*")} == before
    said = []
    for t in (0.4, 1.4):
        subprocess.run([find_tool("ffmpeg"), "-v", "error", "-y", "-ss", str(t), "-i", str(film), "-frames:v", "1", str(tmp_path / "f.png")], check=True)
        said.append(Image.open(tmp_path / "f.png").convert("RGB").getpixel((1400, 700)))
    assert said[0][0] > 150 > said[0][1] and said[1][1] > 80 > said[1][0], said


def test_the_old_scene_stays_until_the_cut_is_over(tmp_path):
    """Its clip ended with the scene, so bare ground stood there during a whip or a glitch."""
    from vt.render import frames as F

    page = tmp_path / "p"
    (page / "runtime").mkdir(parents=True)
    shutil.copy(paths.RUNTIME / "vt-media.js", page / "runtime")
    (page / "index.html").write_text("""<!doctype html><html><body><div id="root" data-composition-id="root" data-start="0" data-duration="4" data-width="640" data-height="360"><div id="a"><i id="v"></i></div><div id="b"></div></div>
<script>window.VTX = { C: {} };</script><script src="runtime/vt-media.js"></script><script>
const v = document.getElementById('v'), a = document.getElementById('a'); v.dataset.start = '1';
VTX.registerVideo(v, 1, 2, 0, false); VTX.holdVideos(a, 2, 0); const cut = VTX.videos[0].end;
VTX.holdVideos(document.getElementById('b'), 2, 0.5); VTX.holdVideos(a, 3, 0.5); const other = VTX.videos[0].end;
VTX.holdVideos(a, 2, 0.5); const still = () => still; Object.assign(still, { pause: still, time: still, totalTime: still, seek: still, render: still, duration: () => 4 }); window.__timelines = { root: still }; window.__said = [cut, other, VTX.videos[0].end, v.dataset.duration];
</script></body></html>""", encoding="utf-8")
    assert F.ask(page, "window.__said") == [2, 2, 2.5, "1.5"]


QUEUE = """<script>(() => { const make = gsap.timeline.bind(gsap), later = new Set(["to", "from", "fromTo", "set", "add"]);
gsap.timeline = (o) => { const real = make(o), q = [], flush = () => { while (q.length) { const [m, a] = q.shift(); real[m](...a); } };
  tl = new Proxy(real, { get(t, k) { const f = t[k]; if (typeof f !== "function") { flush(); return t[k]; }
    return (...a) => { if (later.has(k)) { q.push([k, a]); return tl; } flush(); const r = f.apply(t, a); return r === t ? tl : r; }; } }); return tl; }; let tl; })();</script>"""


def test_a_cut_moves_the_old_scene_in_the_export_too(video, tmp_path):
    """The exporter keeps tweens in a queue, so the runtime thought no cut moved the old scene and faded it away; the preview did not."""
    from vt.compose.composer import resolve_composition, write_composition
    from vt.project import load_theme
    from vt.render import frames as F
    from vt.schema import ScenesFile

    words = [Word(id=f"w{i}", text=f"w{i}", start=i * 0.5, end=i * 0.5 + 0.4) for i in range(8)]
    beats = Beats(beats=[Beat(id="b1", word_ids=[w.id for w in words[:4]], start=0, end=1.9, text="x"), Beat(id="b2", word_ids=[w.id for w in words[4:]], start=2, end=3.9, text="y")])
    sf = ScenesFile.model_validate({"scenes": [{"id": f"s{i}", "beats": [f"b{i}"], "layout": "hero", "elements": [], "backdrop": {"media": "shot:a", "motion": "none"}} for i in (1, 2)]})
    media = {"shot:a": {"src": "media/a.mp4", "kind": "video", "role": "shot", "w": 1920, "h": 1080, "fx": 0.5, "fy": 0.5, "trim": 0, "loop": False, "shots": [], "faces": [],
                        "_abs": str(video.dir / "media" / "rec.mp4")}}
    theme = load_theme("paper")
    data = resolve_composition(sf, Transcript(words=words), beats, theme, "16:9", 4.0, None, media=media)
    data["scenes"][1]["tx"] = "fx-whip-left"
    said = []
    for name, queue in (("preview", ""), ("export", QUEUE)):
        page = write_composition(tmp_path / name, data, theme)
        tag = '<script src="runtime/gsap.min.js"></script>'
        html = page.read_text(encoding="utf-8")
        assert tag in html
        page.unlink()                                                  # a new file, never the linked one
        page.write_text(html.replace(tag, tag + queue), encoding="utf-8")
        said.append(F.ask(page.parent, """(() => { const old = document.querySelectorAll('.scene')[0], v = old.querySelector('video');
          return [getComputedStyle(old).opacity, +v.dataset.start + +v.dataset.duration > AT + 0.5, new DOMMatrix(getComputedStyle(old).transform).e < -50]; })()""".replace("AT", str(data["scenes"][1]["start"])), data["scenes"][1]["start"] + 0.2))
    assert said == [["1", True, True]] * 2


def test_a_clip_shows_its_last_frame_past_its_end(video):
    import io

    from PIL import Image

    from vt.render import frames as F

    for at in (1.99, 2.2, 2.9):
        r, g, _ = Image.open(io.BytesIO(F.clip_frame(video.dir / "media" / "rec.mp4", at, 780))).convert("RGB").getpixel((180, 400))
        assert g > 90 > r, at


def test_the_director_knows_the_stage_and_when_each_word_is_said():
    from vt.script.prompt import build_prompt

    tr = Transcript(language="en", words=[Word(id="w1", text="Hello", start=0.31, end=0.6), Word(id="w2", text="there", start=0.72, end=1)])
    beats = Beats(beats=[Beat(id="b1", word_ids=["w1", "w2"], start=0.31, end=1, text="Hello there")])
    strong, small = (build_prompt(tr, beats, kind="explainer", local=x)[1] for x in (False, True))
    assert "w2@0.72:there" in strong and "VTStage()" in strong and "st.each" in strong
    assert "w2:there" in small and "VTStage()" not in small, "the model on this computer gets the short brief"


def test_a_cut_can_be_named_in_the_script():
    from vt.script.models import ScriptScene

    assert ScriptScene(id="a", beats=["b1"], transition_effect="fx-whip-left").transition_effect == "fx-whip-left"
    with pytest.raises(ValueError):
        ScriptScene(id="a", beats=["b1"], transition_effect="fx-nothing")


def test_the_bundle_is_built_from_the_source():
    if not shutil.which("node") or not (paths.RENDERER / "node_modules" / "esbuild").exists():
        pytest.skip("the bundler is not installed here")
    out = paths.RUNTIME / "vt-stage.js"
    before = out.read_bytes()
    subprocess.run([shutil.which("node"), str(paths.RENDERER / "stage" / "build.mjs")], check=True, capture_output=True)
    after = out.read_bytes()
    out.write_bytes(before)
    assert before.replace(b"\r\n", b"\n") == after.replace(b"\r\n", b"\n"), "run node server/renderer/stage/build.mjs"

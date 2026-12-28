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


def test_either_kind_of_quote_is_good_html(video):
    single = (PAGE % (100, "")).replace("screen: '' }", "}")
    body, js = single.split("<script>", 1)
    single = body.replace('"', "'") + "<script>" + js
    assert "data-width='1920'" in single and shots.problems("s", single, aspect_size=(1920, 1080)) == [] and shots.ids_in(single) == ["line"]
    got = shots.facts(_write(video, single, "single"))
    assert got["duration"] == 2 and got["shapes"] == ["phone"]


def test_the_notes_on_a_script_name_what_is_wrong_in_its_drawn_scenes(video, monkeypatch):
    """The director handed in a tall film with two lines cut off at the edge and was only told, wrongly, that nothing moved (2026-12-25)."""
    from vt.mcp import server as M
    from vt.schema import ScenesFile
    from vt.script import service

    transcript = Transcript(language="en", words=[Word(id=f"w{i}", text=f"w{i}", start=i * 0.8, end=i * 0.8 + 0.5) for i in range(5)])
    beats = Beats(beats=[Beat(id="b1", word_ids=[f"w{i}" for i in range(5)], start=0, end=3.7, text="x")])
    monkeypatch.setattr(video, "transcript", lambda: transcript)
    monkeypatch.setattr(video, "beats", lambda: beats)
    video.save_scenes(ScenesFile.model_validate({"scenes": [{"id": "s1", "beats": ["b1"], "layout": "hero", "elements": [], "shot": "wide"}]}))
    monkeypatch.setattr(M, "_proj", lambda _: video)
    monkeypatch.setattr(service, "current_script", lambda _: {"kind": "explainer", "meta": {"language": "en", "aspect": "16:9"}, "scenes": [{"id": "s1", "beats": ["b1"], "shot": "wide"}]})
    moving = (PAGE % (1500, "")).replace('data-duration="2"', 'data-duration="3.7"').replace("tl.to(ph, { x: 1300, duration: 1 }, 0.5)", "tl.to(ph, { x: 1300, duration: 3 }, 0.5)")
    _write(video, moving, "wide")
    said = [i["problem"] for i in M.get_director_notes("film")["issues"]]
    assert any("runs out of the frame" in x for x in said) and not any("nothing new" in x for x in said), said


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


def test_the_coloured_box_of_a_word_is_measured_too(video):
    """The letters stand clear of the phone, the box behind them does not."""
    wide = (PAGE % (60, "")).replace("</style>", "[data-word]:last-child{padding-right:4em !important}</style>")
    boxed = wide.replace("[0.2, 0.9])", "[0.2, 0.9], { box: [1], boxColor: '#e33' })")
    assert boxed != wide
    says = [[f["says"] for f in shots.facts(_write(video, page, name))["faults"] if "runs over" in f["says"]] for name, page in (("plain", wide), ("boxed", boxed))]
    assert says[0] == [] and len(says[1]) == 1 and 'the coloured box behind the text "line" runs over "phone"' in says[1][0]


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


@pytest.mark.parametrize("cut", ["fx-ripple", "fx-burn"])
def test_a_cut_that_bends_or_burns_both_scenes_is_in_the_exported_picture(tmp_path, cut):
    """Drawn with the browser's own picture filters, frame by frame as an export draws them: the old scene, both at once, then the new one with nothing left over."""
    from PIL import Image

    from vt.compose.composer import resolve_composition, write_composition
    from vt.project import load_theme
    from vt.render.hyperframes import snapshot
    from vt.schema import ScenesFile

    words = [Word(id=f"w{i}", text=f"w{i}", start=i * 0.5, end=i * 0.5 + 0.4) for i in range(8)]
    beats = Beats(beats=[Beat(id="b1", word_ids=[w.id for w in words[:4]], start=0, end=1.9, text="x"), Beat(id="b2", word_ids=[w.id for w in words[4:]], start=2, end=3.9, text="y")])
    sf = ScenesFile.model_validate({"scenes": [{"id": f"s{i}", "beats": [f"b{i}"], "layout": "hero", "elements": [], "caption": {"show": False}, "backdrop": {"media": f"shot:{i}", "motion": "none"}} for i in (1, 2)]})
    media = {}
    for i, colour in ((1, "#0000ff"), (2, "#00a000")):
        Image.new("RGB", (1920, 1080), colour).save(tmp_path / f"{i}.png")
        media[f"shot:{i}"] = {"src": f"media/{i}.png", "kind": "image", "role": "shot", "w": 1920, "h": 1080, "fx": 0.5, "fy": 0.5, "trim": 0, "loop": False, "shots": [], "faces": [], "_abs": str(tmp_path / f"{i}.png")}
    theme = load_theme("paper")
    data = resolve_composition(sf, Transcript(words=words), beats, theme, "16:9", 4.0, None, media=media)
    data["scenes"][1]["tx"] = cut
    start = data["scenes"][1]["start"]
    page = write_composition(tmp_path / "c", data, theme)
    shares = []
    for f in snapshot(page.parent, tmp_path / "f", [start - 0.1, start + 0.6, start + 1.3], gpu=False):
        px = list(Image.open(f).convert("RGB").resize((192, 108)).getdata())
        shares.append([sum(abs(p[0] - c[0]) + abs(p[1] - c[1]) + abs(p[2] - c[2]) < 60 for p in px) / len(px) for c in ((0, 0, 255), (0, 160, 0))])
    before, during, after = shares
    assert before[0] > 0.97 and after[1] > 0.97, shares
    assert during[0] > 0.05 and during[1] > 0.05, shares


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
    assert "A WHOLE SCENE ON THE STAGE" in strong and 'data-width="1080" data-height="1920"' in strong, "one worked scene, in the shape of this video"
    assert "w2:there" in small and "VTStage()" not in small, "the model on this computer gets the short brief"


@pytest.mark.parametrize("aspect,size", [("16:9", (1920, 1080)), ("9:16", (1080, 1920)), ("1:1", (1080, 1080))])
def test_the_example_scene_the_director_learns_from_is_a_good_one(video, aspect, size):
    from vt.script.prompt import stage_example

    html = stage_example(aspect).replace("media:rec@3-4.2", "media:rec@0-0.9").replace("media:rec@7.5-8.5", "media:rec@1-1.9")
    assert "[[" not in html and all(x in html for x in ("st.show(", "st.tap(", "st.lift(", "st.words(")), "it shows every part at work"
    assert shots.problems("s", html, aspect_size=size) == []
    got = shots.facts(_write(video, html))
    said = [f["says"] for f in got["faults"] if "almost nothing" not in f["says"]]           # the recording of this test is one plain colour: there is nothing on it to lift
    assert got["shapes"] == ["disc", "phone", "total"] and said == []


def test_a_lifted_part_whose_edge_cuts_through_words_is_told_where_to_cut(video):
    """"Today" stood cut in half above the lifted total in two films (2026-12-26)."""
    from PIL import Image, ImageDraw, ImageFont

    im = Image.new("RGB", (720, 1560), "#0c1322")
    d, font = ImageDraw.Draw(im), ImageFont.load_default(60)
    d.text((40, 300), "Spent by us today", font=font, fill="#fff")                    # letters from about 0.20 to 0.23 of the height
    d.rounded_rectangle((40, 500, 680, 800), 30, fill="#0fc98b")
    d.text((80, 600), "1,250 in all", font=font, fill="#fff")                               # and from 80 to about 400 of the width
    im.save(video.dir / "media" / "home.png")
    meta = video.meta()
    meta.media.append(MediaItem(id="home", file="media/home.png", kind="image", width=720, height=1560))
    video.save_meta(meta)

    def said(name, area):
        page = (PAGE % (60, "media:home")).replace("st.start(tl);", f"st.lift(tl, ph, {{ id: 'total', area: {area}, at: 0.4, x: 1400, y: 560, w: 700 }}); st.start(tl);")
        return [f["says"] for f in shots.facts(_write(video, page, name))["faults"] if "lifted part" in f["says"]]

    assert said("clear", [0.03, 0.27, 0.97, 0.55]) == [], "through empty space"
    assert said("border", [0.056, 0.3205, 0.944, 0.5128]) == [], "along the card's own border"
    top = said("top", [0.03, 0.213, 0.97, 0.55])
    assert len(top) == 1 and 'top edge of the lifted part "total"' in top[0] and "nearest clear place is 0." in top[0]
    assert len(said("tight", [0.03, 0.201, 0.97, 0.55])) == 1, "letters pressed against the edge"
    better = float(top[0].rsplit(" ", 1)[1])
    assert said("better", [0.03, better, 0.97, 0.55]) == [], "the place it names is a clear one"
    assert any("right edge" in x for x in said("side", [0.03, 0.27, 0.3, 0.55]))


LAPTOP = """<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;width:1920px;height:1080px;overflow:hidden;background:#0647d6}#root{position:relative;width:1920px;height:1080px}[data-vt-id]{position:absolute}</style></head><body>
<div id="root" data-composition-id="root" data-start="0" data-duration="2" data-width="1920" data-height="1080"></div>
<script src="runtime/gsap.min.js"></script><script src="runtime/vt-stage.js"></script><script>
const tl = gsap.timeline({ paused: true }), st = VTStage(), pc = st.laptop({ id: 'pc', x: %s, y: 640, w: %s, open: 1, drift: 0, screen: 'media:app' });
%s st.start(tl);
</script></body></html>"""


def _computer_app(video):
    from PIL import Image, ImageDraw

    im = Image.new("RGB", (1600, 1000), "#ffffff")
    ImageDraw.Draw(im).rectangle((800, 200, 1199, 499), fill="#ff0000")                     # the part a sentence is about: 0.5 to 0.75 of the width, 0.2 to 0.5 of the height
    im.save(video.dir / "media" / "app.png")
    meta = video.meta()
    meta.media.append(MediaItem(id="app", file="media/app.png", kind="image", width=1600, height=1000))
    video.save_meta(meta)


def test_a_part_of_a_computer_app_is_lifted_off_a_laptop(video):
    """A whole computer app on a laptop is letters 7 px high, and only a phone's screen could be lifted (2026-12-29)."""
    from PIL import Image

    _computer_app(video)

    def red(name, lift, at):
        d = _write(video, LAPTOP % (900, 900, lift), name)
        with Image.open(shots.frames(d, d / "stills", [at])[0]) as im:
            im = im.convert("RGB").resize((960, 540))
            px = im.load()
            hit = [(x * 2, y * 2) for x in range(960) for y in range(540) if px[x, y][0] > 150 and px[x, y][1] < 90 and px[x, y][2] < 90]
        xs, ys = [x for x, _ in hit], [y for _, y in hit]
        return min(xs), min(ys), max(xs), max(ys)

    lift = "st.lift(tl, pc, { id: 'part', area: [0.5, 0.2, 0.75, 0.5], at: 1, x: 700, y: 400, w: 900 });"
    on_screen, leaves, there = red("whole", "", 1.0), red("leaves", lift, 1.0), red("there", lift, 1.9)
    assert all(abs(a - b) <= 14 for a, b in zip(on_screen, leaves)), f"it leaves from its own place on the screen: {on_screen} {leaves}"
    assert there[2] - there[0] > 3 * (on_screen[2] - on_screen[0]), f"and grows until it can be read: {on_screen} {there}"


def test_a_computer_app_too_small_to_read_is_said(video):
    _computer_app(video)

    def said(name, x, w, more=""):
        return [f["says"] for f in shots.facts(_write(video, LAPTOP % (x, w, more), name))["faults"] if '"pc"' in f["says"]]

    small = said("small", 960, 1000)
    assert len(small) == 1 and "nobody can read it" in small[0] and "st.lift" in small[0]
    assert said("lifted", 960, 1000, "st.lift(tl, pc, { id: 'part', area: [0.5, 0.2, 0.75, 0.5], at: 0.4, x: 960, y: 400, w: 900 });") == [], "the part that matters is lifted off"
    assert said("close", 960, 2300) == [], "so close that it fills the frame"
    cut = said("sliver", 1400, 1000)
    assert any("narrow strip" in s and "right edge" in s for s in cut), f"a little of it cut off by the edge looks like a mistake: {cut}"


def test_the_director_can_look_at_a_recording_and_read_places_off_it(video, monkeypatch):
    """It was asked for the `area` of a part it had never seen: captions say what and when, not where (2026-12-29)."""
    from PIL import Image

    from vt.direction.server_agent import PLAN_TOOLS
    from vt.director_review import DRAWN_TOOLS
    from vt.mcp import scope
    from vt.mcp import server as M

    _computer_app(video)
    monkeypatch.setattr(M, "_proj", lambda _: video)
    red, green = (Image.open(i.path).convert("RGB").getpixel((60, 60)) for i in M.look_at_media("film", "rec", [0.3, 1.7]))
    assert red[0] > 200 and red[1] < 60 and green[1] > 90 and green[0] < 60, "the seconds that were asked for"
    assert len(M.look_at_media("film", "rec")) == 6, "spread over it when no seconds are named"
    page = Image.open(M.look_at_media("film", "app")[0].path).convert("RGB")
    w, h = page.width - 34, page.height - 34
    inside, beside = page.getpixel((34 + int(w * 0.52), 34 + int(h * 0.25))), page.getpixel((34 + int(w * 0.48), 34 + int(h * 0.25)))
    assert inside[1] < 60 and beside[1] > 200, "0.5 on the ruler is where the red part begins"
    with pytest.raises(ValueError):
        M.look_at_media("film", "nothing")
    assert "look_at_media" in PLAN_TOOLS and "look_at_media" in DRAWN_TOOLS and "look_at_media" in scope._PROJECT_TOOLS


def test_a_lifted_part_that_shows_nothing_or_runs_off_the_frame_is_said(video):
    """A box went blank when the recording moved on, and a strip with only the word "Text" was lifted as the headline (2026-12-29)."""
    _computer_app(video)

    def said(name, area, x):
        lift = f"st.lift(tl, pc, {{ id: 'part', area: {area}, at: 0.4, x: {x}, y: 400, w: 800 }});"
        return [f["says"] for f in shots.facts(_write(video, LAPTOP % (1300, 900, lift), name))["faults"] if '"part"' in f["says"]]

    assert said("good", [0.45, 0.15, 0.8, 0.55], 700) == []
    empty = said("empty", [0.05, 0.6, 0.45, 0.9], 700)
    assert len(empty) == 1 and "almost nothing" in empty[0]
    assert any("off the left edge" in x for x in said("off", [0.45, 0.15, 0.8, 0.55], 300))


def test_lines_of_a_tall_face_are_measured_by_their_letters(video):
    page = PAGE.replace("<style>", '<link rel="stylesheet" href="fonts/fonts.css"><style>').replace("800 150px sans-serif", "800 150px/1.1 'Anek Bangla'") % (60, "")
    two = lambda top: shots.facts(_write(video, page.replace("Two words</div>", f'Two words</div><div class="t" data-vt-id="next" style="left:60px;top:{top}px">Next line</div>'), f"t{top}"))  # noqa: E731
    over = lambda got: [f for f in got["faults"] if "over each other" in f["says"]]                                                                       # noqa: E731
    assert two(465)["texts"] and over(two(465)) == [] and over(two(360))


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


def _said(video, monkeypatch, show, html):
    from vt import craft
    from vt.schema import ScenesFile

    words = [Word(id=f"w{i}", text=t, start=0.2 + i * 0.5, end=0.6 + i * 0.5) for i, t in enumerate(("Two", "words", "more", "now."))]
    beats = Beats(beats=[Beat(id="b1", word_ids=[w.id for w in words], start=0.2, end=2.1, text="Two words more now.")])
    _write(video, html, "s")
    sf = ScenesFile.model_validate({"scenes": [{"id": "s1", "beats": ["b1"], "layout": "hero", "elements": [], "shot": "s", "caption": {"show": show}}]})
    return [f["says"] for f in craft._drawn(video, sf, {w.id: w for w in words}, beats)[2]]


def test_captions_may_be_off_only_where_the_scene_says_the_words(video, monkeypatch):
    few, all_ = PAGE % (60, ""), (PAGE % (60, "")).replace("Two words</div>", "Two words more now</div>").replace("800 150px", "800 60px")
    assert any("captions are off" in x and "more now" in x for x in _said(video, monkeypatch, False, few))
    assert any("only say it again" in x for x in _said(video, monkeypatch, True, all_)) and not any("only say it again" in x for x in _said(video, monkeypatch, True, few) + _said(video, monkeypatch, False, all_))
    assert not any("captions are off" in x for x in _said(video, monkeypatch, False, all_)) and not any("captions are off" in x for x in _said(video, monkeypatch, True, few))


def test_a_tall_scene_hears_when_its_text_stands_where_the_captions_are(video, monkeypatch):
    video.save_meta(video.meta().model_copy(update={"aspect": "9:16"}))
    tall = (PAGE % (60, "")).replace('data-width="1920" data-height="1080"', 'data-width="1080" data-height="1920"').replace("width:1920px;height:1080px", "width:1080px;height:1920px")
    low = tall.replace("top:300px", "top:1300px")
    assert any("where the captions are" in x for x in _said(video, monkeypatch, True, low))
    assert not any("where the captions are" in x for x in _said(video, monkeypatch, True, tall)) and not any("where the captions are" in x for x in _said(video, monkeypatch, False, low))


def test_a_scene_without_captions_keeps_them_in_the_subtitle_file(video):
    from vt.compose.composer import resolve_composition, to_srt
    from vt.project import load_theme
    from vt.script.compile import compile_script, script_from_scenes
    from vt.script.models import VideoScript

    words = [Word(id=f"w{i}", text=t, start=i * 0.8, end=i * 0.8 + 0.5) for i, t in enumerate(("First", "words.", "Second", "ones."))]
    tr = Transcript(language="en", words=words)
    beats = Beats(beats=[Beat(id="b1", word_ids=["w0", "w1"], start=0, end=1.3, text="First words."), Beat(id="b2", word_ids=["w2", "w3"], start=1.6, end=2.9, text="Second ones.")])
    script = VideoScript.model_validate({"kind": "explainer", "scenes": [{"id": "a", "beats": ["b1"]}, {"id": "b", "beats": ["b2"], "captions": False}]})
    sf = compile_script(script, tr, beats)
    assert [s.captions for s in script_from_scenes(sf).scenes] == [True, False]
    data = resolve_composition(sf, tr, beats, load_theme("paper"), "9:16", 3.2, None)
    seen = [w["text"] for c in data["captions"] if not c.get("hidden") for w in c["words"]]
    assert seen == ["First", "words."] and "Second" in to_srt(data["captions"])

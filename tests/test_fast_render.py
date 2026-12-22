"""C11: a long recording is split into plain stretches (cut from the A-roll) and designed stretches (drawn); a drawn stretch gets a page with only
what it shows."""
import json

import pytest

from vt.render import fast as F


def _scene(i, s, e, aroll=True, elements=()):
    return {"id": f"s{i}", "start": s, "end": e, "backdrop": {"media": "aroll"} if aroll else None, "elements": list(elements)}


def test_runs_join_plain_scenes_and_draw_short_plain_gaps_with_their_neighbours():
    data = {"duration": 30.0, "layers": [], "scenes": [
        _scene(1, 0.2, 5, True), _scene(2, 5, 10, True),                 # plain 0-10
        _scene(3, 10, 12, False),                                         # designed
        _scene(4, 12, 13.5, True),                                        # plain but only 1.5 s: drawn with its neighbours
        _scene(5, 13.5, 16, True, [{"type": "keyword"}]),                 # an element: designed
        _scene(6, 16, 30, True)]}                                         # plain
    assert F.runs(data) == [("plain", 0.0, 10.0), ("designed", 10.0, 16.0), ("plain", 16.0, 30.0)]
    assert round(F.plain_share(F.runs(data)), 2) == 0.8


def test_a_layer_over_a_plain_scene_makes_it_designed():
    data = {"duration": 10.0, "scenes": [_scene(1, 0, 10)], "layers": [{"id": "c1", "type": "text", "start": 2.0, "dur": 3.0, "end": 5.0}]}
    assert F.runs(data) == [("designed", 0.0, 10.0)]


def test_a_drawn_stretch_keeps_only_what_is_near_it():
    d = {"scenes": [_scene(1, 0, 5), _scene(2, 5, 10), _scene(3, 50, 60)], "captions": [{"start": 1, "end": 2}, {"start": 5, "end": 6}, {"start": 55, "end": 56}],
         "cues": [{"at": 1}], "layers": [{"start": 6, "dur": 1, "end": 7}, {"start": 40, "dur": 1, "end": 41}]}
    html = "<html><script>window.__VT__ = " + json.dumps(d) + ";</script></html>"
    out = F._prune(html, 4.0, 9.0)
    got = json.loads(out.split("window.__VT__ = ")[1].split(";</script>")[0])
    assert got["captions"] == [{"start": 5, "end": 6}]
    assert [s["id"] for s in got["scenes"]] == ["s1", "s2"]
    assert got["cues"] == [] and got["layers"] == [{"start": 6, "dur": 1, "end": 7}]


def test_the_layers_the_composer_writes_are_seen(tmp_path, monkeypatch):
    """Until 2026-12-22 the fast render looked for layers in a shape the composer never wrote, so words put over a plain talking head were not in the exported film."""
    from vt import layers as L
    from vt.compose.composer import layers_for_composition

    monkeypatch.setattr(L, "load", lambda p: {"tracks": [{"id": "t", "kind": "visual"}], "clips": [{"id": "c", "track": "t", "type": "text", "text": "Hi", "start": 2, "dur": 3}]})
    monkeypatch.setattr(L, "media_kinds", lambda p: {})
    data = {"duration": 20.0, "scenes": [_scene(1, 0, 10), _scene(2, 10, 20)], "layers": layers_for_composition(None, 20.0)}
    assert F.runs(data) == [("designed", 0.0, 10.0), ("plain", 10.0, 20.0)]


def test_ass_captions_are_shifted_to_the_stretch_and_coloured_by_the_theme():
    theme = {"color": {"caption_ink": "#1a1a1a", "caption_bg": "#ffffff", "highlight_bg": "#f26a1f"}, "caption": {"size": 58}, "font": {"caption": ["Inter"]}}
    caps = [{"start": 10.0, "end": 11.5, "words": [{"text": "an"}, {"text": "interesting", "hl": True}]}, {"start": 30.0, "end": 31.0, "words": [{"text": "later"}]}]
    text = F.ass(caps, theme, {"width": 1920, "height": 1080}, 9.0, 20.0)
    assert "Dialogue: 0,0:00:01.00,0:00:02.50,Cap,,0,0,0,,an {\\c&H001F6AF2}interesting{\\c&H001A1A1A}" in text
    assert "later" not in text and "Style: Cap,Inter," in text


def test_a_plain_stretch_has_the_scenes_soft_band_under_its_captions(tmp_path):
    """The full render puts a soft dark band at the bottom of an A-roll scene (vt-media.css .bd-gradient); the cut stretches had none.
    Now each scene's band is laid over its part of the stretch, fading in at the scene's start; a panel band (it blurs) is left to the renderer."""
    import subprocess

    from PIL import Image

    from vt.render import fast as F
    from vt.util import find_tool

    try:
        ff = find_tool("ffmpeg")
    except Exception as e:                                                  # noqa: BLE001
        pytest.skip(f"no ffmpeg: {e}")
    W, H = 320, 180
    aroll = tmp_path / "aroll.mp4"
    subprocess.run([ff, "-y", "-v", "error", "-f", "lavfi", "-i", f"color=c=0x808080:s={W}x{H}:r=30:d=6", "-pix_fmt", "yuv420p", str(aroll)], check=True)
    scrim = {"kind": "gradient", "edge": "bottom", "strength": 0.8, "ink": "light"}
    data = {"format": {"width": W, "height": H, "fps": 30}, "theme": {}, "captions": [],
            "scenes": [{"start": 0, "end": 2, "backdrop": {"media": "aroll", "scrim": {"kind": "none"}}},
                       {"start": 2, "end": 6, "backdrop": {"media": "aroll", "scrim": scrim}}]}
    (tmp_path / "fonts").mkdir()
    out = F.plain_piece(aroll, tmp_path, data, 0, 6, tmp_path / "p.mp4", gpu=False)

    def px(t, y):
        f = tmp_path / f"f{t}-{y}.png"
        subprocess.run([ff, "-y", "-v", "error", "-ss", str(t), "-i", str(out), "-frames:v", "1", str(f)], check=True)
        return Image.open(f).convert("L").getpixel((W // 2, y))
    assert abs(px(1.0, H - 3) - 128) < 8, "no band before the scene that has one"
    assert px(4.0, H - 3) < 50, "the band is dark at the bottom edge"
    assert abs(px(4.0, 5) - 128) < 8, "and gone at the top"
    assert 50 < px(2.2, H - 3) < 120, "it fades in at the scene's start"
    assert F.scrim_png({"kind": "shadow", "strength": 0.5}, W, H, tmp_path / "x.png") is None
    assert not F._plain({"start": 0, "end": 1, "backdrop": {"media": "aroll", "scrim": {"kind": "panel", "strength": 0.5}}}, []), "a panel blurs: drawn by the renderer"


def test_caption_moments_follow_what_changes_within_a_line():
    """One picture per change: a plain line is one picture; words appearing one by one, or the spoken word lit, change at each word."""
    line = {"start": 1.0, "end": 3.0, "words": [{"text": "a", "start": 1.0, "end": 1.4}, {"text": "b", "start": 1.5, "end": 2.0}, {"text": "c", "start": 2.2, "end": 2.9}]}
    assert F.caption_moments([line], {"caption": {"style": "box", "reveal": "line"}}) == [(1.0, 3.0, 1.6)]
    words = F.caption_moments([line], {"caption": {"style": "box", "reveal": "words"}})
    assert [m[0] for m in words] == [1.0, 1.5, 2.2] and [m[1] for m in words] == [1.5, 2.2, 3.0]
    assert all(a < t < b for a, b, t in words), "each picture is taken inside its own stretch"
    pop = F.caption_moments([line], {"caption": {"style": "pop"}})
    assert 1.49 in [round(m[0], 2) for m in pop] and 2.09 in [round(m[0], 2) for m in pop], "a lit word settles back after its end"
    pill = {**line, "words": [line["words"][0], {**line["words"][1], "hl": True}, line["words"][2]]}
    assert len(F.caption_moments([pill], {"caption": {"style": "box"}})) == 3, "a highlight pill pops at its word"


def test_words_appearing_one_by_one_are_drawn_on_the_cut_stretches_too(tmp_path):
    """The runtime's own caption pictures, one per word for a line revealed word by word: the first shows less of the line than the last."""
    import numpy as np
    from PIL import Image

    from vt.compose.composer import resolve_composition, write_composition
    from vt.project import load_theme
    from vt.render import hyperframes as H
    from vt.schema import Beat, Beats, ScenesFile, Transcript, Word

    try:
        H._browser()
    except Exception as e:                                                      # noqa: BLE001
        pytest.skip(f"HyperFrames has no browser here: {str(e)[:120]}")
    words = [Word(id=f"w{i}", text=t, start=0.5 + i * 0.5, end=0.9 + i * 0.5) for i, t in enumerate(["Every", "word", "comes", "in", "turn"], 1)]
    beats = Beats(beats=[Beat(id="b1", word_ids=[w.id for w in words], start=0.5, end=3.6, text="x")])
    theme = load_theme("paper").model_copy(deep=True)
    theme.caption.reveal = "words"
    theme.caption.style = "box"
    sf = ScenesFile.model_validate({"planner": "claude", "scenes": [{"id": "s1", "beats": ["b1"], "layout": "stack", "elements": []}]})
    data = resolve_composition(sf, Transcript(words=words), beats, theme, "16:9", 4.0, None, media={})
    comp = write_composition(tmp_path / "c", data, theme).parent
    caps = data["captions"]
    assert caps, "the composition has captions"
    got = F.caption_stills(comp, data, caps, tmp_path)
    assert len(got) >= 3, f"one picture per word, not per line: {len(got)}"
    ink = lambda p: int((np.abs(np.asarray(Image.open(p).convert("RGB")).astype(int) - [0, 255, 0]).sum(axis=2) > 60).sum())     # pixels that are not the green
    assert ink(got[0][2]) < ink(got[-1][2]), "the first picture shows fewer words than the last"


def _stripes(ff, path, seconds=4):
    """A wide picture of four upright bands, left to right: red, green, blue, white."""
    import subprocess

    subprocess.run([ff, "-y", "-v", "error", *sum((["-f", "lavfi", "-i", f"color=c={c}:s=160x360:r=30:d={seconds}"] for c in ("red", "0x00ff00", "blue", "white")), []),
                    "-filter_complex", "[0][1][2][3]hstack=4", "-pix_fmt", "yuv444p", str(path)], check=True)


def _colour(ff, video, t, x, y, tmp_path):
    import subprocess

    from PIL import Image

    f = tmp_path / "px.png"
    subprocess.run([ff, "-y", "-v", "error", "-ss", str(t), "-i", str(video), "-frames:v", "1", str(f)], check=True)
    r, g, b = Image.open(f).convert("RGB").getpixel((x, y))
    names = {(1, 0, 0): "red", (0, 1, 0): "green", (0, 0, 1): "blue", (1, 1, 1): "white", (0, 0, 0): "dark"}
    return names.get((int(r > 128), int(g > 128), int(b > 128)), (r, g, b))


def test_the_cut_stretches_are_framed_like_the_editor(tmp_path):
    """A wide recording in a tall video: a talk is cropped on the face, shot by shot (it used to take the middle); a screen recording is shown
    whole, or closer where something happens (it used to be cropped to its middle too)."""
    from vt.render import fast as F
    from vt.util import find_tool

    try:
        ff = find_tool("ffmpeg")
    except Exception as e:                                                  # noqa: BLE001
        pytest.skip(f"no ffmpeg: {e}")
    aroll = tmp_path / "aroll.mp4"
    _stripes(ff, aroll)
    (tmp_path / "fonts").mkdir()
    W, H = 180, 320
    base = {"format": {"width": W, "height": H, "fps": 30}, "theme": {}, "captions": [], "scenes": [{"start": 0, "end": 4, "backdrop": {"media": "aroll", "offset": 0}}]}
    see = lambda out, t, x, y: _colour(ff, out, t, x, y, tmp_path)         # noqa: E731

    talk = {**base, "media": {"aroll": {"w": 640, "h": 360, "fx": 0.5, "fy": 0.4, "shots": [[0, 2, 0.1, 0.4, 0.1], [2, 4, 0.9, 0.4, 0.9]]}}}
    out = F.plain_piece(aroll, tmp_path, talk, 0, 4, tmp_path / "talk.mp4", gpu=False)
    assert see(out, 1, 40, 160) == "red" and see(out, 3, 140, 160) == "white"

    media = {"aroll": {"w": 640, "h": 360, "follow": [[0, 1.5, -1], [1.5, 4, 0.75]]}}
    whole = F.plain_piece(aroll, tmp_path, {**base, "media": media, "screen_recording": {"follow": False}}, 0, 4, tmp_path / "whole.mp4", gpu=False)
    assert [see(whole, 3, x, 160) for x in (20, 70, 110, 160)] == ["red", "green", "blue", "white"] and see(whole, 3, 90, 60) == "dark"
    near = F.plain_piece(aroll, tmp_path, {**base, "media": media, "screen_recording": {"follow": True}}, 0, 4, tmp_path / "near.mp4", gpu=False)
    assert see(near, 0.5, 20, 160) == "red" and see(near, 0.5, 90, 80) == "dark"
    assert see(near, 3, 45, 80) == "blue" and see(near, 3, 135, 80) == "white"
    later = F.plain_piece(aroll, tmp_path, {**base, "media": media, "screen_recording": {"follow": True}}, 2.5, 4, tmp_path / "later.mp4", gpu=False)
    assert see(later, 0.1, 45, 80) == "blue", "a stretch that starts after a move is already there"


def test_a_style_that_frames_the_recording_is_drawn_by_the_renderer(tmp_path):
    from vt import paths
    from vt.render import fast as F

    (tmp_path / "runtime").mkdir()
    (tmp_path / "runtime" / "vt-looks.css").write_bytes((paths.RENDERER / "runtime" / "vt-looks.css").read_bytes())
    assert F.style_frames_it(tmp_path, {"theme": {"look": "screen"}}) and F.style_frames_it(tmp_path, {"theme": {"look": "silent"}})
    assert not F.style_frames_it(tmp_path, {"theme": {"look": ""}}) and not F.style_frames_it(tmp_path, {"theme": {}})

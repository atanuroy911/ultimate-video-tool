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
    data = {"duration": 10.0, "scenes": [_scene(1, 0, 10)], "layers": [{"clips": [{"start": 2.0, "dur": 3.0}]}]}
    assert F.runs(data) == [("designed", 0.0, 10.0)]


def test_a_drawn_stretch_keeps_only_what_is_near_it():
    d = {"scenes": [_scene(1, 0, 5), _scene(2, 5, 10), _scene(3, 50, 60)], "captions": [{"start": 1, "end": 2}, {"start": 5, "end": 6}, {"start": 55, "end": 56}],
         "cues": [{"at": 1}], "layers": [{"clips": [{"start": 6, "dur": 1}, {"start": 40, "dur": 1}]}]}
    html = "<html><script>window.__VT__ = " + json.dumps(d) + ";</script></html>"
    out = F._prune(html, 4.0, 9.0)
    got = json.loads(out.split("window.__VT__ = ")[1].split(";</script>")[0])
    assert got["captions"] == [{"start": 5, "end": 6}]
    assert [s["id"] for s in got["scenes"]] == ["s1", "s2"]
    assert got["cues"] == [] and len(got["layers"][0]["clips"]) == 1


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

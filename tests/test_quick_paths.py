"""What makes an edit and a look at a frame quick (docs/plans/PLAN-RUST.MD, "Quick edits and looks"): files are linked, not copied; a sound is read
once; JSON is written by pydantic's Rust code; frames come from one browser that stays ready."""
from __future__ import annotations

import json
import os
import time
import wave
from pathlib import Path

import pytest

from vt import util
from vt.compose import composer
from vt.render import frames as F
from vt.render import hyperframes as H


def test_json_is_the_same_text_and_the_same_values(tmp_path):
    data = {"বাংলা": "হ্যাঁ \"q\" \\ \n\t\x00 </script> 😀", "n": [1, -0.5, 1.0, 1e22, 0.1 + 0.2, True, None], "empty": [{}, []], "deep": {"1": {"a": [[1], [2]]}}}
    assert util.json_text(data, indent=2).decode("utf-8") == json.dumps(data, ensure_ascii=False, indent=2)
    assert util.json_value(util.json_text(data)) == data
    util.write_json(tmp_path / "a.json", data)
    assert util.read_json(tmp_path / "a.json") == data and (tmp_path / "a.json").read_text(encoding="utf-8") == json.dumps(data, ensure_ascii=False, indent=2)
    with pytest.raises(json.JSONDecodeError):
        util.json_value(b'{"a": [1,}')


def test_a_file_is_linked_and_never_written_into(tmp_path):
    src, dst = tmp_path / "program" / "font.woff2", tmp_path / "video" / "fonts" / "font.woff2"
    src.parent.mkdir()
    src.write_bytes(b"one")
    composer._sync(src, dst)
    assert dst.read_bytes() == b"one" and os.path.samefile(src, dst)
    composer._put(dst, b"mine")                                    # a new file takes the name: the program's own stays as it was
    assert src.read_bytes() == b"one" and dst.read_bytes() == b"mine"
    composer._sync(src, dst)
    assert os.path.samefile(src, dst) and not list(dst.parent.glob("*.tmp"))
    dst.unlink()
    assert src.read_bytes() == b"one"


def test_a_file_that_cannot_be_linked_is_copied(tmp_path, monkeypatch):
    src, dst = tmp_path / "a", tmp_path / "out" / "a"
    src.write_bytes(b"one")
    monkeypatch.setattr(os, "link", lambda *a: (_ for _ in ()).throw(OSError("another drive")))
    composer._sync(src, dst)
    assert dst.read_bytes() == b"one" and not os.path.samefile(src, dst)
    was = dst.stat().st_mtime_ns
    composer._sync(src, dst)
    assert dst.stat().st_mtime_ns == was, "an unchanged copy is left alone"
    src.write_bytes(b"two!")
    composer._sync(src, dst)
    assert dst.read_bytes() == b"two!"


def test_a_locked_linked_file_is_refused_not_overwritten(tmp_path, monkeypatch):
    src, dst = tmp_path / "a", tmp_path / "b"
    src.write_bytes(b"one")
    os.link(src, dst)
    monkeypatch.setattr(os, "replace", lambda *a: (_ for _ in ()).throw(PermissionError("in use")))
    monkeypatch.setattr(time, "sleep", lambda s: None)
    with pytest.raises(PermissionError):
        composer._put(dst, b"mine")
    assert src.read_bytes() == b"one"


def _tone(path: Path, loud: int, n: int = 16000) -> None:
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1), w.setsampwidth(2), w.setframerate(16000)
        w.writeframes(b"".join(int(loud if (i // 4000) % 2 else 100).to_bytes(2, "little", signed=True) for i in range(n)))


def test_a_sound_is_read_again_only_when_it_changed(tmp_path, monkeypatch):
    import soundfile

    from vt.director.media import speech_envelope

    reads = []
    real = soundfile.read
    monkeypatch.setattr(soundfile, "read", lambda *a, **k: reads.append(1) or real(*a, **k))
    _tone(tmp_path / "v.wav", 9000)
    first = speech_envelope(tmp_path / "v.wav")
    assert speech_envelope(tmp_path / "v.wav") == first and len(reads) == 1
    _tone(tmp_path / "v.wav", 9000, 32000)
    assert len(speech_envelope(tmp_path / "v.wav")["v"]) == 2 * len(first["v"]) and len(reads) == 2
    assert speech_envelope(tmp_path / "none.wav") is None


def _page(folder: Path, **data) -> Path:
    """A page with the few things frames.py relies on: green before 2 s, red from then on."""
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "data.json").write_text(json.dumps({"format": {"width": 320, "height": 200}, "scenes": [], "media": {}, **data}), encoding="utf-8")
    (folder / "index.html").write_text("""<body style="margin:0"><script>window.__vt = {duration: 5, time: 0,
      seek(t) { this.time = t; document.body.style.background = t < 2 ? 'rgb(0,200,0)' : 'rgb(200,0,0)'; }}; window.__guardDone = true;</script>""", encoding="utf-8")
    return folder


def test_which_pages_it_draws(tmp_path):
    assert F.can_draw(_page(tmp_path / "plain"))
    clip = _page(tmp_path / "clip", media={"m": {"kind": "video"}})
    assert not F.can_draw(clip) and F.can_draw(clip, still=True)
    assert not F.can_draw(_page(tmp_path / "three", scenes=[{"elements": [{"world": "3d"}]}]))
    assert not F.can_draw(tmp_path), "no composition there"
    assert [F.name(0, 1.0), F.name(12, 10.0), F.name(1, 4.25)] == ["frame-00-at-1s.png", "frame-12-at-10s.png", "frame-01-at-4.25s.png"]


def test_hyperframes_takes_over_when_it_fails(tmp_path, monkeypatch):
    asked = []
    monkeypatch.setattr(F, "opened", lambda comp: (_ for _ in ()).throw(F.Gone("no browser")))
    monkeypatch.setattr(H, "_snapshot", lambda comp, out, times, gpu=True: asked.append(times) or ["theirs"])
    assert H.snapshot(_page(tmp_path / "c"), tmp_path / "out", [1.0]) == ["theirs"] and asked == [[1.0]]


@pytest.fixture
def browser():
    try:
        H._browser()
    except Exception as e:                                                      # noqa: BLE001
        pytest.skip(f"no browser here: {str(e)[:120]}")
    yield
    F._let_go()


def test_frames_come_in_order_from_one_browser_that_is_let_go(tmp_path, browser, monkeypatch):
    from PIL import Image

    monkeypatch.setattr(H, "_snapshot", lambda *a, **k: pytest.fail("the engine's own browser should draw this"))
    monkeypatch.setattr(F, "IDLE_SECONDS", 1.5)
    comp = _page(tmp_path / "c")
    got = H.snapshot(comp, tmp_path / "out", [3.0, 1.0])
    colours = []
    for f in got:
        with Image.open(f) as im:
            assert im.size == (320, 200)
            colours.append(im.convert("RGB").getpixel((9, 9)))
    assert colours == [(200, 0, 0), (0, 200, 0)]
    one = F._free[0]
    assert H.probe(comp, "window.__vt.time * 2", 1.5) == 3 and F._free == [one], "the same browser again"
    assert [f.name for f in H.snapshot(comp, tmp_path / "out", [0.0])] == ["frame-00-at-0s.png"] and len(list((tmp_path / "out").iterdir())) == 1
    for _ in range(100):
        if one.proc.poll() is not None and not Path(one.profile).exists():
            break
        time.sleep(0.1)
    assert one.proc.poll() is not None and not F._free and not Path(one.profile).exists(), "after its last use it ends and leaves nothing behind"


def test_a_page_that_throws_does_not_spoil_the_next(tmp_path, browser):
    comp = _page(tmp_path / "c")
    with pytest.raises(RuntimeError, match="nonsense"):
        F.ask(comp, "nonsense.there()")
    assert F.ask(comp, "1 + 1") == 2


def test_the_browser_ends_when_the_engine_is_gone(tmp_path, browser):
    b = F.Browser(H._browser())
    b.call("Browser.getVersion")
    b._to.close(), b._from.close()                                              # what the system does when the engine is killed
    assert b.proc.wait(10) is not None
    b.close()

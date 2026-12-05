"""W4.3: an optional extra that was skipped is said in plain words in the project (notices.json), not swallowed."""
from types import SimpleNamespace

from vt import notices, talk_outline


def test_a_notice_is_kept_once_newest_last_and_capped(tmp_path):
    p = SimpleNamespace(dir=tmp_path)
    notices.record(p, "plan", "A was skipped.", ValueError("x"))
    notices.record(p, "plan", "B was skipped.")
    notices.record(p, "plan", "A was skipped.")                       # the same message again moves to the end, once
    got = notices.load(p)
    assert [n["message"] for n in got] == ["B was skipped.", "A was skipped."]
    for i in range(60):
        notices.record(p, "x", f"m{i}")
    assert len(notices.load(p)) == notices.MAX
    notices.clear(p, "x")
    assert all(n["stage"] != "x" for n in notices.load(p))


def test_a_talk_that_cannot_be_read_ahead_says_so(tmp_path, monkeypatch):
    p = SimpleNamespace(dir=tmp_path)
    monkeypatch.setattr(talk_outline, "is_long_talk", lambda project: True)
    monkeypatch.setattr(talk_outline, "words_key", lambda project: "k")
    monkeypatch.setattr(talk_outline, "build", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("the AI is off")))
    assert talk_outline.ensure(p) is None
    got = notices.load(p)
    assert got and "could not be read ahead" in got[-1]["message"] and "RuntimeError" in got[-1]["error"]


def test_a_copied_project_folder_is_known_by_its_folder_name(tmp_path, monkeypatch):
    """A folder copied by hand keeps the old id inside project.json; the folder name wins (the dashboard showed stale cards otherwise)."""
    import json

    from vt import paths
    from vt.project import Project

    monkeypatch.setattr(paths, "PROJECTS", tmp_path)
    (tmp_path / "copy-of-a").mkdir()
    (tmp_path / "copy-of-a" / "project.json").write_text(json.dumps({"id": "a", "title": "A", "audio": "x.wav"}), encoding="utf-8")
    assert Project("copy-of-a").meta().id == "copy-of-a"


def test_a_screen_recording_keeps_graphics_off_the_slides(tmp_path, monkeypatch):
    """On a recording with no face (slides), a real graphic gets the theme background, a stray word is removed; the slide is never drawn over."""
    from types import SimpleNamespace as N

    from vt import aroll
    from vt.schema import Backdrop

    item = N(id="aroll", role="a_roll", faces=[])
    project = N(meta=lambda: N(media=[item]))
    card = N(type="definition")
    word = N(type="keyword")
    graphic = N(backdrop=Backdrop(media="aroll"), elements=[card])
    stray = N(backdrop=Backdrop(media="aroll"), elements=[word])
    plain = N(backdrop=Backdrop(media="aroll"), elements=[])
    assert aroll.keep_screen_clear(N(scenes=[graphic, stray, plain]), project) == 2
    assert graphic.backdrop is None and graphic.elements == [card]
    assert stray.backdrop.media == "aroll" and stray.elements == []
    item.faces = [[0.4, 0.2, 0.2, 0.3]]                                       # a person on screen: nothing to do
    assert aroll.keep_screen_clear(N(scenes=[N(backdrop=Backdrop(media="aroll"), elements=[word])]), project) == 0


def test_auto_themes_keep_every_text_readable():
    """e2e contrast found an old saved auto theme with 1.14:1 text (2026-10-31); themes made today must never go below 4.5:1 on their text pairs."""
    from vt import designer as D

    pairs = [("ink", "bg"), ("caption_ink", "caption_bg"), ("highlight_ink", "highlight_bg"), ("tag_ink", "tag_bg")]
    for i in range(40):
        for mood in ("story", "tech", "calm", "energetic", "finance"):
            c = D.auto_theme(f"seed{i}", mood).color.model_dump()
            for a, b in pairs:
                assert D.contrast(c[a], c[b]) >= 4.5, (mood, i, a, b, c[a], c[b])


# W4.3: forced failures in the pipeline's optional stages: the video goes on, and the person is told in plain words.
def _stage_self(tmp_path, **options):
    from types import SimpleNamespace as N

    audio = tmp_path / "cut.wav"
    audio.write_bytes(b"x")
    (tmp_path / "cuts.json").write_text("{}", encoding="utf-8")
    opts = N(sound_events="on", aroll="auto", **options)
    p = N(dir=tmp_path, cut_audio=audio, cuts_path=tmp_path / "cuts.json", script_path=tmp_path / "no-script.json", meta=lambda: N(options=opts))
    return N(p=p, _say=lambda *a, **k: None)


def test_a_failed_sound_listener_is_a_notice_not_a_stopped_video(tmp_path, monkeypatch):
    import json

    from vt import sounds
    from vt.pipeline import Pipeline

    me = _stage_self(tmp_path)
    monkeypatch.setattr(sounds, "available", lambda: True)
    monkeypatch.setattr(sounds, "analyze_project", lambda *a, **k: (_ for _ in ()).throw(OSError("no model")))
    Pipeline.stage_sounds(me)                                                  # does not raise
    got = notices.load(me.p)
    assert got[-1]["stage"] == "sounds" and "skipped" in got[-1]["message"] and "OSError" in got[-1]["error"]
    assert json.loads((tmp_path / "sounds_events.json").read_text(encoding="utf-8"))["events"] == []


def test_a_failed_speaker_picture_is_a_notice_and_an_error_file(tmp_path, monkeypatch):
    from vt import aroll
    from vt.pipeline import Pipeline

    me = _stage_self(tmp_path)
    monkeypatch.setattr(aroll, "build", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("ffmpeg died")))
    Pipeline.stage_aroll(me)
    got = notices.load(me.p)
    assert got[-1]["stage"] == "aroll" and "does not show the recording" in got[-1]["message"]
    assert "RuntimeError" in (tmp_path / "aroll.error.json").read_text(encoding="utf-8")


def test_an_online_voice_that_cannot_be_reached_says_so_in_plain_words(tmp_path, monkeypatch):
    import sys
    import types

    import pytest

    from vt import tts

    calls = []

    class Down:
        def __init__(self, *a, **k):
            calls.append(1)

        async def save(self, path):
            raise ConnectionError("no network")

    monkeypatch.setitem(sys.modules, "edge_tts", types.SimpleNamespace(Communicate=Down))
    with pytest.raises(tts.TTSError) as e:
        tts._synth_edge("hello", "en-US-AriaNeural", 1.0, tmp_path / "o.wav")
    assert len(calls) == 3                                                     # tried three times first
    assert "could not be reached (ConnectionError)" in str(e.value) and "offline voice" in str(e.value)


def test_stock_suggestions_still_come_when_the_script_and_word_list_cannot_be_read(tmp_path, monkeypatch):
    import sys
    from types import SimpleNamespace as N

    from vt.director import stock

    (tmp_path / "scenes.json").write_text('{"not": "a scenes file"}', encoding="utf-8")           # the script part fails to read
    words = [N(text=w) for w in ("harvest", "harvest", "tractor", "a")]
    project = N(dir=tmp_path, transcript=lambda: N(words=words))
    monkeypatch.setitem(sys.modules, "wordfreq", None)                                              # the word list is missing: import fails
    got = stock.suggest(project)
    assert set(got) == {"harvest", "tractor"}                                                       # no word list: the transcript's words, any query allowed


def test_a_director_request_to_a_computer_that_went_away_is_dropped_with_a_reason():
    from vt import directors

    broker = directors.DirectorBroker()

    def gone(message):
        raise ConnectionResetError("socket closed")

    broker.connect("laptop", "Laptop", logged_in=True, send=gone)
    got = broker.request("laptop", "p1", "plan this", timeout=5)
    assert got == {"ok": False, "reason": "The director request could not be sent (ConnectionResetError)."}
    assert broker._runs == {}                                                  # nothing left waiting for an answer that cannot come


def test_a_broken_picture_dictionary_turns_stickers_into_words_and_says_so_once(monkeypatch, caplog):
    from vt.compose import composer
    from vt.visuals import lexicon

    class Broken:
        @staticmethod
        def get():
            raise OSError("dictionary file missing")

    monkeypatch.setattr(lexicon, "Lexicon", Broken)
    monkeypatch.setattr(composer, "_AS_LINE_WARNED", [])
    a, b = {"type": "sticker", "label": "Battery", "at": 1.0}, {"type": "sticker", "label": "Phone", "at": 2.0}
    with caplog.at_level("WARNING"):
        composer._as_line(a)
        composer._as_line(b)
    assert a == {"type": "keyword", "text": "Battery", "style": "underline", "at": 1.0}
    assert b["type"] == "keyword"
    assert sum("picture dictionary could not be read" in r.message for r in caplog.records) == 1

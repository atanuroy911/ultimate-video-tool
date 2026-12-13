"""A dead online voice is replaced for the whole script by one of the same language and gender (2026-12-13: both Bangladeshi Bangla
voices returned no audio; the video stopped at its first sentence)."""
from types import SimpleNamespace

import pytest

from vt import tts


def _lines(*vids):
    return [{"vid": v, "rendered": SimpleNamespace(spoken=f"line {i}")} for i, v in enumerate(vids)]


def test_a_dead_voice_is_replaced_for_every_sentence_by_the_same_gender(monkeypatch, tmp_path):
    tried = []

    def synth(engine, voice, text, rate, out, **k):
        tried.append(voice)
        if voice.startswith("bn-BD"):
            raise tts.TTSError("The online voice could not be reached (NoAudioReceived).")

    monkeypatch.setattr(tts, "synth_sentence", synth)
    lines, said = _lines("bn-BD-PradeepNeural", "bn-BD-PradeepNeural", "bn-BD-PradeepNeural"), {}
    assert tts._replace_dead_voice("edge", lines, 0, tmp_path, said)
    assert said == {"bn-BD-PradeepNeural": "bn-IN-BashkarNeural"}, "the male Bangla voice that works, not a female one"
    assert {ln["vid"] for ln in lines} == {"bn-IN-BashkarNeural"}, "one narrator: every sentence in the same voice"
    assert tried == ["bn-IN-BashkarNeural"]


def test_no_voice_of_the_language_works_and_the_error_stands(monkeypatch, tmp_path):
    def synth(*a, **k):
        raise tts.TTSError("no audio")

    monkeypatch.setattr(tts, "synth_sentence", synth)
    lines = _lines("bn-BD-PradeepNeural")
    assert not tts._replace_dead_voice("edge", lines, 0, tmp_path, {}) and lines[0]["vid"] == "bn-BD-PradeepNeural"

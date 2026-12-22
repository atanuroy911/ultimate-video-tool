"""The script the person read, placed on their cut recording (PLAN-CREATOR-KIT C4), and cuts decided by the audio (C5).
The real MMS model (1.2 GB) is not used here: a hand-made emission stands in for it, so the alignment itself is tested end to end."""
import io

import numpy as np
import pytest
import soundfile as sf
import torch
from fastapi.testclient import TestClient

from vt.stages import script_align as SA


def test_script_words_keep_punctuation_and_drop_lone_marks():
    assert SA.script_words("আমি CSE পড়েছি — ৩ বছর, চীনে।\n• ভালো") == ["আমি", "CSE", "পড়েছি", "৩", "বছর,", "চীনে।", "ভালো"]


def test_bangla_is_romanised_into_the_aligners_letters():
    r = SA._roman(["আমি", "CSE", "চীনে।", "—"])
    assert r[0] and r[1] == "cse" and all(set(x) <= set("abcdefghijklmnopqrstuvwxyz'") for x in r) and r[3] == ""


def test_a_cut_time_maps_back_to_the_recording():
    keep = [(1.0, 2.0), (5.0, 7.0)]
    assert SA.to_source(0.5, keep) == pytest.approx(1.5)
    assert SA.to_source(1.5, keep) == pytest.approx(5.5)
    assert SA.to_source(9.0, keep) == pytest.approx(7.0)


def test_words_without_letters_take_the_gap_between_neighbours():
    out = [{"text": "a", "start": 0.0, "end": 1.0}, None, None, {"text": "d", "start": 2.0, "end": 2.5}]
    SA._fill_unspoken(out, ["a", "১", "২", "d"])
    assert out[1]["start"] == pytest.approx(1.0) and out[2]["end"] == pytest.approx(2.0) and out[1]["text"] == "১"


def _emission_for(chars_at: list[tuple[str, int, int]], frames: int):
    import torchaudio

    vocab = torchaudio.pipelines.MMS_FA.get_dict(star=None)
    em = torch.full((frames, len(vocab)), -20.0)
    em[:, 0] = 0.0                                             # blank everywhere...
    for c, a, b in chars_at:                                   # ...except where each letter is said
        em[a:b, :] = -20.0
        em[a:b, vocab[c]] = 0.0
    return torch.log_softmax(em, dim=-1)


def test_align_places_each_word_where_it_was_said(tmp_path, monkeypatch):
    import torchaudio

    wav = tmp_path / "cut.wav"
    sf.write(wav, np.zeros(16000 * 3, dtype="float32"), 16000)
    words = ["hi", "৩", "yo"]
    em = _emission_for([("h", 10, 15), ("i", 15, 20), ("y", 100, 105), ("o", 105, 110)], 150)
    monkeypatch.setattr(SA, "_model", lambda device: (torchaudio.pipelines.MMS_FA, None))
    monkeypatch.setattr(SA, "_emission", lambda wave, model, device: em)
    out = SA.align(wav, words, device="cpu")
    assert [w["text"] for w in out] == words
    assert out[0]["start"] == pytest.approx(10 * SA.FRAME, abs=0.03) and out[0]["end"] == pytest.approx(20 * SA.FRAME, abs=0.03)
    assert out[2]["start"] == pytest.approx(100 * SA.FRAME, abs=0.03)
    assert out[0]["end"] <= out[1]["start"] < out[1]["end"] <= out[2]["start"] and out[1]["conf"] == 0.0


def test_a_script_longer_than_the_recording_is_refused(tmp_path, monkeypatch):
    import torchaudio

    wav = tmp_path / "cut.wav"
    sf.write(wav, np.zeros(1600, dtype="float32"), 16000)
    monkeypatch.setattr(SA, "_model", lambda device: (torchaudio.pipelines.MMS_FA, None))
    monkeypatch.setattr(SA, "_emission", lambda wave, model, device: torch.zeros(3, 28))
    with pytest.raises(ValueError, match="longer than the recording"):
        SA.align(wav, ["abcdef"], device="cpu")


def test_the_emission_is_computed_in_windows(monkeypatch):
    calls = []

    class Fake:
        def __call__(self, x):
            calls.append(x.shape[-1])
            return torch.zeros(1, x.shape[-1] // 320, 28), None

    wave = torch.zeros(1, 16000 * 45)
    em = SA._emission(wave, Fake(), "cpu")
    assert len(calls) == 3 and max(calls) <= int((SA.WINDOW + 2 * SA.CONTEXT) * 16000)
    assert abs(em.shape[0] - 45 / SA.FRAME) <= 3


def test_the_transcript_takes_the_scripts_words_in_source_time(projects_dir, tmp_path, monkeypatch):
    from vt.project import Project
    from vt.schema import Cuts

    wav = tmp_path / "in.wav"
    sf.write(wav, np.zeros(16000 * 8, dtype="float32"), 16000)
    p = Project.create("Script", wav, language="bn")
    assert SA.attach(p, "আমি চীনে গেলাম") == 3
    sf.write(p.cut_audio, np.zeros(16000 * 3, dtype="float32"), 16000)
    cuts = Cuts(source_duration=8.0, keep=[(1.0, 2.0), (5.0, 7.0)])
    got = [{"text": w, "start": s, "end": s + 0.4, "conf": 0.9} for w, s in (("আমি", 0.1), ("চীনে", 1.2), ("গেলাম", 2.0))]
    monkeypatch.setattr(SA, "align", lambda wav, words, device=None: got)
    raw = SA.aligned_raw(p, {"words": [{"text": "আমী", "start": 1.1, "end": 1.4}], "language": "bn"}, cuts)
    assert [w["text"] for w in raw["words"]] == ["আমি", "চীনে", "গেলাম"] and raw["exact"]
    assert raw["words"][1]["start"] == pytest.approx(5.2) and raw["words"][0]["start"] == pytest.approx(1.1)
    monkeypatch.setattr(SA, "align", lambda *a, **k: pytest.fail("the cache is used"))
    assert SA.aligned_raw(p, {"words": []}, cuts)["words"][2]["text"] == "গেলাম"


def test_a_failed_alignment_keeps_the_heard_words_and_says_why(projects_dir, tmp_path, monkeypatch):
    from vt.project import Project
    from vt.schema import Cuts

    wav = tmp_path / "in.wav"
    sf.write(wav, np.zeros(16000, dtype="float32"), 16000)
    p = Project.create("Script", wav, language="bn")
    SA.attach(p, "কিছু কথা")
    sf.write(p.cut_audio, np.zeros(16000, dtype="float32"), 16000)

    def boom(*a, **k):
        raise ValueError("no model")

    monkeypatch.setattr(SA, "align", boom)
    assert SA.aligned_raw(p, {"words": []}, Cuts(source_duration=1.0, keep=[(0.0, 1.0)])) is None
    from vt.util import read_json

    assert any("script could not be matched" in n.get("message", "") for n in read_json(p.dir / "notices.json", []))
    assert SA.attach(p, "") == 0 and not (p.dir / SA.FILE).exists()


def test_a_script_comes_with_an_uploaded_recording(projects_dir):
    from vt.project import Project
    from vt.server.app import app

    buf = io.BytesIO()
    sf.write(buf, np.zeros(16000, dtype="float32"), 16000, format="WAV")
    r = TestClient(app).post("/api/projects", data={"title": "Read", "language": "bn", "start": "false", "read_script": "আমি পড়লাম"},
                             files={"audio": ("talk.wav", buf.getvalue(), "audio/wav")})
    assert r.status_code == 200, r.text
    pid = r.json()["project"]["id"] if "project" in r.json() else r.json()["id"]
    assert SA.script_of(Project(pid)) == "আমি পড়লাম"


def test_speech_the_recogniser_missed_at_the_start_is_not_cut(projects_dir, tmp_path):
    """C5: the audio decides what is speech. A first word heard late (the recogniser skipped the opening) no longer cuts the opening."""
    from vt.pipeline import Pipeline
    from vt.project import Project
    from vt.util import write_json

    sr = 16000
    x = np.zeros(sr * 12, dtype="float32")
    t = np.arange(sr * 10) / sr
    x[sr // 2: sr // 2 + len(t)] = 0.3 * np.sin(2 * np.pi * 220 * t) * np.sin(np.pi * 3 * t) ** 2       # "syllables" from 0.5 s to 10.5 s
    wav = tmp_path / "in.wav"
    sf.write(wav, x, sr)
    p = Project.create("Lead", wav, language="bn", options={"remove_fillers": False, "remove_retakes": False})
    pl = Pipeline(p)
    pl.stage_preprocess()
    pl.stage_silence()
    write_json(p.raw_transcript_path, {"words": [{"text": "late", "start": 7.0, "end": 7.5, "conf": 0.9}], "language": "bn"})
    pl.stage_cuts(force=True)
    assert p.cuts().keep[0][0] < 1.0

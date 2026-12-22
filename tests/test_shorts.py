"""Tests for AI YouTube Shorts & Virality Highlight Detection."""
import pytest
import wave
from vt import paths
from vt.project import Project
from vt.shorts.splitter import slice_short_project
from vt.util import read_json, write_json
from vt.shorts.detector import (
    SentenceUnit,
    dedupe_highlights,
    detect_highlights,
    group_words_into_sentences,
    rule_fallback_highlights,
    snap_to_sentence_boundaries,
)


def test_group_words_into_sentences():
    words = [
        {"text": "Most", "start": 0.0, "end": 0.3},
        {"text": "people", "start": 0.35, "end": 0.7},
        {"text": "fail", "start": 0.75, "end": 1.1},
        {"text": "at", "start": 1.15, "end": 1.3},
        {"text": "this.", "start": 1.35, "end": 1.8},
        {"text": "Why?", "start": 2.2, "end": 2.6},
        {"text": "Because", "start": 2.7, "end": 3.0},
        {"text": "they", "start": 3.05, "end": 3.3},
        {"text": "lack", "start": 3.35, "end": 3.7},
        {"text": "consistency.", "start": 3.75, "end": 4.5},
    ]

    sentences = group_words_into_sentences(words)
    assert len(sentences) == 3
    assert sentences[0].text == "Most people fail at this."
    assert sentences[0].start == 0.0
    assert sentences[0].end == 1.8
    assert sentences[1].text == "Why?"
    assert sentences[1].start == 2.2
    assert sentences[1].end == 2.6
    assert sentences[2].text == "Because they lack consistency."


def test_dedupe_highlights_overlap():
    highlights = [
        {"title": "High Score Clip", "start_time": 10.0, "end_time": 50.0, "score": 95},
        {"title": "Overlapping Clip", "start_time": 15.0, "end_time": 45.0, "score": 80},
        {"title": "Non-overlapping Clip", "start_time": 60.0, "end_time": 100.0, "score": 88},
    ]

    deduped = dedupe_highlights(highlights, max_overlap_ratio=0.5)
    assert len(deduped) == 2
    titles = [h["title"] for h in deduped]
    assert "High Score Clip" in titles
    assert "Non-overlapping Clip" in titles
    assert "Overlapping Clip" not in titles


def test_snap_to_sentence_boundaries():
    sentences = [
        SentenceUnit(text="Sentence one.", start=10.2, end=14.8, words=[]),
        SentenceUnit(text="Sentence two.", start=15.1, end=20.5, words=[]),
        SentenceUnit(text="Sentence three.", start=21.0, end=42.0, words=[]),
    ]

    # LLM returned fuzzy times around 10.0 and 41.5
    raw_highlights = [
        {"title": "Clip", "start_time": 10.0, "end_time": 41.5, "score": 90}
    ]

    snapped = snap_to_sentence_boundaries(raw_highlights, sentences, duration=60.0)
    assert len(snapped) == 1
    assert snapped[0]["start_time"] == 10.2
    assert snapped[0]["end_time"] == 42.0


def test_rule_fallback_highlights():
    # Construct 120 seconds of dummy sentences
    sentences = []
    t = 0.0
    for i in range(20):
        t_end = t + 5.0
        txt = f"Sentence {i} with a secret reveal and high curiosity!"
        sentences.append(SentenceUnit(text=txt, start=t, end=t_end, words=[]))
        t = t_end + 0.5

    candidates = rule_fallback_highlights(sentences, duration=110.0, num_clips=3)
    assert len(candidates) >= 1
    for c in candidates:
        assert "start_time" in c
        assert "end_time" in c
        assert c["score"] >= 40
        assert c["duration"] >= 20.0


def test_detect_highlights_end_to_end():
    words = []
    t = 0.0
    for i in range(30):
        words.append({"text": f"word{i}", "start": t, "end": t + 0.4})
        t += 0.5
    words[-1]["text"] = "final."

    res = detect_highlights({"words": words, "duration": 15.0}, num_clips=2)
    assert "highlights" in res
    assert "content_info" in res
    assert res["total_duration"] == 15.0


def test_shorts_api_endpoints(ref):
    from fastapi.testclient import TestClient
    from vt.server.app import app

    with TestClient(app) as client:
        # GET shorts for reference project
        res = client.get("/api/projects/reference/shorts")
        assert res.status_code == 200
        data = res.json()
        assert "highlights" in data


def test_short_slicer_rebases_words_and_preserves_origin(tmp_path, monkeypatch):
    monkeypatch.setattr(paths, "PROJECTS", tmp_path / "projects")
    audio = tmp_path / "speech.wav"
    with wave.open(str(audio), "wb") as output:
        output.setnchannels(1)
        output.setsampwidth(2)
        output.setframerate(16000)
        output.writeframes(b"\0\0" * 16000 * 3)
    parent = Project.create("Long recording", audio, language="en")
    words = [{"text":"first", "start":0.1,"end":0.3}, {"text":"middle", "start":1.2,"end":1.5}, {"text":"last", "start":2.2,"end":2.5}]
    write_json(parent.raw_transcript_path, {"language":"en","words":words})
    child = slice_short_project(parent.id, {"title":"Middle clip","start_time":1.0,"end_time":2.0,"score":90}, run_pipeline=False, caption_style="box", aroll="off")
    rebased = read_json(child.raw_transcript_path)["words"]
    assert len(rebased) == 1
    assert rebased[0]["start"] == .2
    assert child.meta().origin["short"]["parent_id"] == parent.id
    assert child.meta().aspect == "9:16"
    assert child.meta().options.caption_style == "box"
    assert child.meta().options.aroll == "off"
    assert child.input_audio.exists()



# ---------------------------------------------------------------------------------------------------- the lines marked [R] in the script
SCRIPT = "Hello and welcome here\n[R] The model learned without any labels\nThis part is only for the long one\n[R]\nIt was trained on one laptop\nThanks for watching"


def test_marked_lines_of_a_script():
    from vt.shorts.marked import script_lines

    assert [t for t, m in script_lines(SCRIPT) if m] == ["The model learned without any labels", "It was trained on one laptop"]
    assert script_lines("Long part. [R] Short part.") == [("Long part.", False), ("Short part.", True)]
    assert not any(m for _, m in script_lines("[Slide 3] No mark here\nRead (R) this"))


def _long_take(tmp_path, monkeypatch, video=False):
    """A recording of SCRIPT, one word every half second, with a second cut out at 4 s of the original. A tone tells the pieces apart."""
    import subprocess

    from vt.stages.script_align import attach
    from vt.util import find_tool

    monkeypatch.setattr(paths, "PROJECTS", tmp_path / "projects")
    said = [w for w in SCRIPT.split() if w != "[R]"]
    said[said.index("labels")] = "lebels"                                      # a misheard word changes nothing
    length = len(said) * 0.5
    src = tmp_path / ("take.mp4" if video else "take.wav")
    cmd = [find_tool("ffmpeg"), "-y", "-v", "error"]
    if video:
        cmd += ["-f", "lavfi", "-i", f"testsrc=size=320x180:rate=25:duration={length + 1}"]
    subprocess.run([*cmd, "-f", "lavfi", "-i", f"sine=440:sample_rate=48000:duration={length + 1}", "-shortest", str(src)], check=True)
    p = Project.create("Long take", src, language="en")
    attach(p, SCRIPT)
    words = [{"id": f"w{i + 1}", "text": t, "start": round(i * 0.5 + 0.05, 3), "end": round(i * 0.5 + 0.45, 3), "lang": "en"} for i, t in enumerate(said)]
    write_json(p.transcript_path, {"language": "en", "words": words})
    write_json(p.cuts_path, {"source_duration": length + 1, "keep": [[0, 4], [5, length + 1]]})
    subprocess.run([find_tool("ffmpeg"), "-y", "-v", "error", "-f", "lavfi", "-i", f"sine=440:sample_rate=48000:duration={length}", str(p.cut_audio)], check=True)
    return p


def test_the_marked_lines_become_one_clip(tmp_path, monkeypatch):
    from vt.shorts.marked import candidates

    p = _long_take(tmp_path, monkeypatch)
    write_json(p.dir / "shorts_candidates.json", {"highlights": [{"title": "Found by the AI", "start_time": 0, "end_time": 3, "score": 80}], "content_info": {}, "total_duration": 14})
    first, second = candidates(p)["highlights"]
    assert first["marked"] and second["title"] == "Found by the AI"
    assert len(first["parts"]) == 2 and first["play"] == first["parts"]        # sound only: the player plays the edited recording
    child = slice_short_project(p.id, first, run_pipeline=False, aroll="off")
    assert read_json(child.raw_transcript_path)["exact"]                       # captions the person already has are not spelled again
    words = read_json(child.raw_transcript_path)["words"]
    assert " ".join(w["text"] for w in words) == "The model learned without any lebels It was trained on one laptop"
    assert all(a["end"] <= b["start"] + 1e-6 for a, b in zip(words, words[1:]))
    with wave.open(str(child.input_audio)) as f:
        assert abs(f.getnframes() / f.getframerate() - sum(b - a for a, b in first["parts"])) < 0.02 and f.getframerate() == 48000
    assert child.meta().title == "Long take (short)" and child.meta().aspect == "9:16"


def test_the_picture_of_a_marked_line_is_cut_like_its_sound(tmp_path, monkeypatch):
    from vt.aroll import video_info
    from vt.shorts.marked import pick

    p = _long_take(tmp_path, monkeypatch, video=True)
    mine = pick(p)
    assert len(mine["parts"]) == 2 and len(mine["play"]) == 3                  # the cut at 4 s falls inside the first line
    assert abs(sum(b - a for a, b in mine["play"]) - sum(b - a for a, b in mine["parts"])) < 0.01
    child = slice_short_project(p.id, mine, run_pipeline=False, aroll="auto")
    assert abs(video_info(child.dir / "input.mp4")["duration"] - sum(b - a for a, b in mine["parts"])) < 0.09


def test_nothing_marked_or_not_said(tmp_path, monkeypatch):
    from vt.shorts.marked import pick
    from vt.stages.script_align import attach

    p = _long_take(tmp_path, monkeypatch)
    attach(p, SCRIPT.replace("[R]", ""))
    assert pick(p) is None
    attach(p, SCRIPT + "\n[R] Nobody ever read these particular words aloud")
    assert len(pick(p)["parts"]) == 2


def test_numbered_marks_choose_the_order(tmp_path, monkeypatch):
    """[R1] opens the clip although it was said last; sound, words and picture follow the same order."""
    import subprocess

    from vt.aroll import video_info
    from vt.deck import spoken
    from vt.shorts.marked import pick
    from vt.stages.script_align import attach
    from vt.util import find_tool

    p = _long_take(tmp_path, monkeypatch, video=True)
    attach(p, SCRIPT.replace("[R] The", "[R2] The").replace("[R]\n", "[R1]\n"))
    assert "[R" not in spoken("[R2] Hello") and spoken("[R2] Hello") == "Hello"
    mine = pick(p)
    assert mine["parts"][0][0] > mine["parts"][1][0] and "numbered" in mine["virality_reason"]
    child = slice_short_project(p.id, mine, run_pipeline=False, aroll="auto")
    words = read_json(child.raw_transcript_path)["words"]
    assert " ".join(w["text"] for w in words) == "It was trained on one laptop The model learned without any lebels"
    assert all(a["end"] <= b["start"] + 1e-6 for a, b in zip(words, words[1:]))
    total = sum(b - a for a, b in mine["parts"])
    assert abs(video_info(child.dir / "input.mp4")["duration"] - total) < 0.09

    def frame(path, t):
        return subprocess.run([find_tool("ffmpeg"), "-v", "error", "-ss", f"{t:.3f}", "-i", str(path), "-frames:v", "1", "-vf", "scale=160:90", "-f", "rawvideo", "-pix_fmt", "gray", "-"], capture_output=True).stdout

    import numpy as np

    def far(a, b):
        return float(np.abs(np.frombuffer(a, np.uint8).astype(int) - np.frombuffer(b, np.uint8).astype(int)).mean())

    pos = 0.0
    for a, b in mine["play"]:                                                  # the middle of every piece shows the picture that was there when it was said
        now = frame(child.dir / "input.mp4", pos + (b - a) / 2)
        assert far(now, frame(p.input_audio, (a + b) / 2)) < 6 < far(now, frame(p.input_audio, (a + b) / 2 - 1.5))
        pos += b - a

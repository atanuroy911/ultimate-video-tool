"""A talk rewritten as a script for social media (vt/script/from_talk.py)."""
import pytest

from vt.script import from_talk as T
from vt.shorts.marked import script_lines

TALK = ("Good morning everyone, thank you for coming. Today I will present our work on underwater pictures. First the background, then the method. "
        "We trained the model on 1,200 pictures with no labels, on one laptop, in ৪৮ hours. It beat the larger model by 3.5 percent. It fails in very muddy water. Thank you.")


def answer(monkeypatch, script, left=(), clip=()):
    seen = {}

    def fake(prompt, schema, **kw):
        seen.update(prompt=prompt, **kw)
        return {"title": " One laptop ", "script": script, "left_out": list(left), "clip": list(clip)}

    monkeypatch.setattr("vt.ai.complete_json", fake)
    return seen


def test_numbers_are_the_same_in_both_scripts_and_with_separators():
    assert T.numbers("১,২০০ and 1200 and 3.5 and 48.") == {"1200", "3.5", "48"}


def test_what_comes_back_is_checked_against_the_talk(monkeypatch):
    seen = answer(monkeypatch, "One laptop, 1200 pictures, 48 hours.\n\n\n\nHere is why. It won by ৩.৫ percent. That is a lot.\r\n\n97 percent of people are surprised.", ["the method", " "],
           ["One laptop, 1200 pictures, 48 hours.", "It won by ৩.৫  percent."])
    out = T.rewrite("[Slide 1] " + TALK)
    assert out["check"] == ["97"] and out["left_out"] == ["the method"] and out["title"] == "One laptop"
    assert out["script"] == "[R] One laptop, 1200 pictures, 48 hours.\n\nHere is why.\n[R] It won by ৩.৫ percent.\nThat is a lot.\n\n97 percent of people are surprised."
    assert [t for t, m in script_lines(out["script"]) if m] == ["One laptop, 1200 pictures, 48 hours.", "It won by ৩.৫ percent."]
    assert "[Slide 1]" not in seen["prompt"] and TALK in seen["prompt"]
    assert seen["check"]({"script": "word " * 50, "clip": ["Not there."]}) and not seen["check"]({"script": "word " * 50, "clip": ["word  word"]})
    short = T.rewrite(TALK, length="short", language="bn")
    assert "[R]" not in short["script"] and "Bangla" in seen["prompt"] and "`clip`" not in seen["prompt"]


def test_the_route_says_what_is_wrong(monkeypatch):
    from fastapi.testclient import TestClient

    from vt.server.app import app

    with TestClient(app) as c:
        assert "whole talk" in c.post("/api/script/from-talk", json={"talk": "Too short."}).json()["detail"]
        assert c.post("/api/script/from-talk", json={"talk": TALK, "length": "epic"}).status_code == 400
        assert c.post("/api/script/from-talk", json={"talk": TALK}).status_code == 503            # no AI here: said, not guessed
        answer(monkeypatch, "Fine.")
        assert c.post("/api/script/from-talk", json={"talk": TALK}).json()["script"] == "Fine."
    with pytest.raises(ValueError, match="longer than"):
        T.rewrite("word " * 9000)

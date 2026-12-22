"""PLAN-STYLES S3 and S4: the director reads a style whole, chooses one itself when the look was left to it, and hears when the plan leaves the style."""
from types import SimpleNamespace as NS

import pytest

from vt import craft, styles


class FakeProject:
    def __init__(self, d, theme):
        self.dir, self._m = d, NS(theme=theme)

    def meta(self):
        return self._m

    def update_meta(self, **kw):
        self._m.__dict__.update(kw)
        return self._m


def test_the_guide_is_the_whole_bible_with_the_moves_and_the_rules():
    g = styles.guide("chalkboard")
    assert "## Avoid" in g and "Wrong, wipe, right" in g and "eraser-wipe" in g and "## What is checked" in g
    assert "lemo" not in g.lower()
    assert "## Avoid" in styles.guide("brick-toy") and styles.guide("no-such-style") == ""          # every film style has its whole bible now
    from vt.script.prompt import build_prompt
    from vt.schema import Beats, Transcript

    _, user = build_prompt(Transcript(language="en", words=[]), Beats(beats=[]), style=g)
    assert "THE STYLE OF THIS VIDEO" in user and "Wrong, wipe, right" in user


def test_the_director_chooses_only_where_the_look_was_left_to_it(tmp_path):
    p = FakeProject(tmp_path, "auto-123")
    got = styles.choose(p, "chalkboard", "A lesson reads best on a board.")
    assert p.meta().theme == "style-chalkboard" and got["why"].startswith("A lesson") and styles.chosen(p)["slug"] == "chalkboard"
    assert styles.choose(p, "dataviz", "It is all numbers.")["slug"] == "dataviz"       # it may change its own mind
    with pytest.raises(ValueError, match="person chose"):
        styles.choose(FakeProject(tmp_path / "x", "paper"), "dataviz", "It is all numbers.")
    with pytest.raises(ValueError, match="no finished style"):
        styles.choose(p, "no-such-style", "It does not exist.")


def test_an_ai_without_tools_is_asked_once_and_may_say_none(tmp_path, monkeypatch):
    from vt import ai

    asked = []
    monkeypatch.setattr(ai, "complete_json", lambda prompt, schema, **kw: asked.append((prompt, schema)) or {"style": "", "why": "None fits a lullaby."})
    p = FakeProject(tmp_path, "auto")
    assert styles.ask_director(p, "sleep little one", "explainer")["slug"] == "" and p.meta().theme == "auto"
    assert "chalkboard" in asked[0][1]["properties"]["style"]["enum"] and "dataviz" not in asked[0][1]["properties"]["style"]["enum"]      # made as an infographic


def _plan(theme, scenes):
    return NS(theme=theme, scenes=scenes)


def _scene(i, elements, tx="auto"):
    return NS(id=f"s{i}", beats=[f"b{i}"], elements=elements, transition_effect=tx)


def test_leaving_the_style_is_reported_with_a_fix():
    el = NS(type="keyword", text="one two", at_word=None, start=0.0, entrance="slam-entrance-moves")
    crowd = NS(type="title", text=" ".join(["word"] * 20), at_word=None, start=1.0, entrance="auto")
    sf = _plan("style-chalkboard", [_scene(1, [el]), _scene(2, [crowd], "card-flock-tumble")])
    got = craft.style_problems(sf, {}, {"b1": 2.0, "b2": 4.0}, {"b1": 0.0, "b2": 2.0})
    assert [x["rule"] for x in got] == ["style.moves", "style.moves", "style.words"] and all(x["fix"] for x in got)
    number = NS(type="big_number", value="42", unit="", label="", at_word=None, start=0.0, entrance="auto")
    assert [x["rule"] for x in craft.style_problems(_plan("style-dataviz", [_scene(1, [number])]), {}, {"b1": 2.0}, {"b1": 0.0})] == ["style.unit"]
    assert craft.style_problems(_plan("paper", [_scene(1, [el])]), {}, {}, {}) == []

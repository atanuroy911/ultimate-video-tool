"""What the film tests with a real director showed (2026-12-24): signals that sent it the wrong way, and what it could not do."""
import json

from vt import craft
from vt.director_tools import Context, act
from vt.render.hyperframes import _bare_openings
from vt.script.validate import _cut_fields


def _comp(tmp_path, elements, **scene):
    data = {"scenes": [{"id": "s1", "start": 3.0, "end": 9.0, "elements": [{"_i": i, "type": t, "at": at} for i, (t, at) in enumerate(elements)], **scene}],
            "captions": [{"words": [{"id": "w9", "text": "Buying", "start": 3.0}]}]}
    (tmp_path / "data.json").write_text(json.dumps(data), encoding="utf-8")
    return _bare_openings(tmp_path, [7.0])


def test_a_heading_alone_on_an_empty_frame_is_told_to_the_director(tmp_path):
    says = _comp(tmp_path, [("title", 3.06), ("big_number", 5.8)])[7.0]
    assert "2.8 s" in says and "only its heading" in says and "element 1 (big_number)" in says


def test_a_scene_with_something_to_look_at_is_not_reported(tmp_path):
    assert not _comp(tmp_path, [("title", 3.06), ("icon", 3.4), ("big_number", 5.8)])
    assert not _comp(tmp_path, [("title", 3.06)])                                               # a scene that is its title
    assert not _comp(tmp_path, [("title", 3.06), ("big_number", 5.8)], backdrop={"media": "m1"})
    assert "nothing but the caption" in _comp(tmp_path, [("title", 5.0), ("icon", 8.0)])[7.0]


def test_a_director_can_add_what_is_missing(ref):
    sc = ref.scenes().scenes[0]
    word = sc.elements[0].at_word
    new, said = act(sc, {"tool": "add", "cell": "B2", "fields": {"type": "icon", "name": "lucide:car", "label": "Electric", "at_word": word}}, Context())
    assert said.startswith("done") and len(new.elements) == len(sc.elements) + 1 and new.elements[-1].x == 0.5
    same, said = act(new, {"tool": "add", "cell": "B2", "fields": {"type": "icon", "name": "lucide:car", "label": "Electric", "at_word": word}}, Context())
    assert same == new and said.startswith("no change")
    for fields in ({"type": "icon"}, {"type": "no_such", "at_word": word}, {"type": "icon", "at_word": word, "wings": 2}):
        kept, said = act(sc, {"tool": "add", "fields": fields}, Context())
        assert kept == sc and said.startswith("refused"), said


def test_a_part_said_in_words_may_be_shown_as_a_figure():
    assert {1.0, 3.0, 33.0, 0.33} <= craft._spoken_parts("costs about a third of petrol")
    assert {3.0, 4.0, 75.0} <= craft._spoken_parts("three quarters of them")
    assert 50.0 in craft._spoken_parts("দামের অর্ধেক") and not craft._spoken_parts("about ten thousand dollars")


def test_a_text_that_is_too_long_names_its_field_and_its_limit():
    says = _cut_fields({"type": "big_number", "unit": "thousand dollars", "items": ["a", "b", "c"]}, {"type": "big_number", "unit": "thousan…", "items": ["a", "b"]})
    assert 'unit may have 8 letters (you gave 16: "thousand dollars")' in says and "items may have 2 entries (you gave 3)" in says


def _writing(monkeypatch, answers, chosen="gemma4:e2b"):
    from vt import llm
    from vt.ai import providers
    from vt.engines import setup

    asked = []

    def post(url, json=None, timeout=None, **_):
        asked.append(json)
        text = answers[json["model"]]
        # a thinking model, as Ollama answers for one: with thinking on, a short budget is gone before the first word
        if json.get("think", True) and json["options"]["num_predict"] < 100:
            text = ""
        return type("R", (), {"raise_for_status": lambda self: None, "json": lambda self: {"message": {"content": text}, "done_reason": "stop"}})()

    monkeypatch.setattr(providers.httpx, "post", post)
    monkeypatch.setattr(llm, "settings", lambda: {"llm_mode": "auto", "ollama_url": "http://x", "ollama_model": chosen})
    monkeypatch.setattr(llm, "model_name", lambda: chosen)
    monkeypatch.setattr(llm, "make_room", lambda *a: None)
    monkeypatch.setattr(llm, "note_if_spilled", lambda *a: None)
    return setup._try_writing(list(answers)), asked


def test_a_writing_ai_that_thinks_first_passes_the_check(monkeypatch):
    got, asked = _writing(monkeypatch, {"gemma4:e2b": '{"title": "The Last Light"}'})
    assert got == {"ok": True, "says": "gemma4:e2b works."} and asked[0]["think"] is False


def test_the_check_says_which_other_model_works(monkeypatch):
    got, asked = _writing(monkeypatch, {"gemma4:e2b": "", "nomic-embed-text:latest": "", "qwen3:8b": '{"title": "Light"}'})
    assert not got["ok"] and "gemma4:e2b gave" in got["says"] and "qwen3:8b works" in got["says"]
    assert [a["model"] for a in asked] == ["gemma4:e2b", "qwen3:8b"]
    got, _ = _writing(monkeypatch, {"qwen3:8b": '{"title": "Light"}'}, chosen="gemma4:e4b")
    assert "gemma4:e4b is not installed" in got["says"] and "qwen3:8b works" in got["says"]

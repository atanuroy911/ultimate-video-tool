"""What the film tests with a real director showed (2026-12-24): signals that sent it the wrong way, and what it could not do."""
import json
from pathlib import Path

from vt import craft
from vt.director_tools import Context, act
from vt.render.hyperframes import _bare_openings
from vt.script.validate import _cut_fields

ROOT = Path(__file__).resolve().parents[1]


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


def test_things_that_touch_are_reported_and_things_with_space_are_not(tmp_path):
    """The proof film ended with words pressed against the frame round the answer; nothing large was covered, so the check was silent."""
    import pytest

    from vt.render import hyperframes as H

    try:
        H._browser()
    except Exception as e:                                                      # noqa: BLE001
        pytest.skip(f"HyperFrames has no browser here: {str(e)[:120]}")
    box = '<div class="el el-{k}" data-el="{n}" style="position:absolute;left:300px;width:600px;top:{y}px;height:200px;{s}">{t}</div>'
    line = "border:4px solid #000;box-sizing:border-box"
    (tmp_path / "index.html").write_text(
        '<!doctype html><body style="margin:0;background:#fff;color:#000;font:60px sans-serif"><div class="scene" data-scene="s1" style="position:absolute;inset:0">'
        + box.format(k="formula", n=0, y=100, s=line, t="S = 5050") + box.format(k="icon", n=1, y=304, s=line, t="any") + box.format(k="tag", n=2, y=700, s=line, t="far away")
        + '</div><script>window.__vt={seek(){},duration:5};window.__guardDone=true;</script></body>', encoding="utf-8")
    (tmp_path / "data.json").write_text('{"format": {"width": 1920, "height": 1080}, "scenes": []}', encoding="utf-8")
    facts = H.frame_facts(tmp_path, [1.0])[1.0]
    close = [f for f in facts if "touches" in f or "runs into" in f]
    assert close == ["element 0 (formula) touches element 1 (icon): leave some space between them."], facts


def test_an_icon_code_is_never_shown_as_words():
    from vt.schema import Keyword

    k = Keyword(text="lucide:truck-electric", at_word="w1")
    assert (k.text, k.icon) == ("truck electric", "lucide:truck-electric")
    assert Keyword(text="Ratio 3:1", at_word="w1").text == "Ratio 3:1"


def test_a_placed_element_takes_part_in_the_change_of_scene():
    """It lives on its own layer, so nothing of the change reached it: it was gone in one frame, and the new one stood on the old from the first."""
    js = (ROOT / "server/renderer/runtime/vt.js").read_text(encoding="utf-8")
    assert "end + leaveWithScene(" in js and "at + arriveWithScene(" in js
    assert "e.at-sc.start<=.1 ? sc.start" in js                 # no blank frames at a plain cut


def test_a_scene_that_waits_half_built_is_told_to_the_director(tmp_path):
    """A look is taken once everything has arrived: nobody told the director that a small car stood alone at the left for four seconds."""
    import json

    from vt.render.hyperframes import _waits

    def told(els, **scene):
        (tmp_path / "data.json").write_text(json.dumps({"scenes": [{"id": "s1", "start": 10.0, "end": 18.0, "elements": els, **scene}]}), encoding="utf-8")
        return _waits(tmp_path, [17.0]).get(17.0, [])

    title, car = {"type": "title", "at": 10.0, "_i": 0}, {"type": "sticker", "at": 10.1, "_i": 1}
    desk = {"type": "sticker", "at": 14.4, "_i": 2}
    (said,) = told([title, car, desk])
    assert "For 4.3 s" in said and "only element 0 (title) and element 1 (sticker) are" in said and "place of element 2 (sticker)" in said and "2.2 s in" in said
    assert not told([title, car, {**desk, "at": 12.0}])                                     # soon enough
    assert not told([title, desk])                                                          # a heading alone is told by the bare opening
    assert not told([title, car, desk], backdrop={"src": "a.png"})                          # a picture fills the frame behind it
    move = [{"time": 10.1, "x": 0.5}, {"time": 12.4, "x": 0.5}, {"time": 12.8, "x": 0.3}]
    assert not told([title, {**car, "keyframes": move}, desk])                              # it moves in between


def test_a_small_picture_under_a_wide_heading_is_told_to_the_director(tmp_path):
    """The tall battery film: a title as wide as the frame hid that the picture under it was a third of the width, scene after scene."""
    import pytest

    from vt.render import hyperframes as H

    try:
        H._browser()
    except Exception as e:                                                      # noqa: BLE001
        pytest.skip(f"HyperFrames has no browser here: {str(e)[:120]}")
    box = '<div class="el el-{k}" data-el="{n}" style="position:absolute;left:{x}px;width:{w}px;top:{y}px;height:{h}px;background:#246">x</div>'
    (tmp_path / "data.json").write_text('{"format": {"width": 1080, "height": 1920}, "scenes": []}', encoding="utf-8")
    for width, told in ((330, True), (680, False)):
        (tmp_path / "index.html").write_text(
            '<!doctype html><body style="margin:0;background:#fff;color:#fff;font:60px sans-serif"><div class="scene" data-scene="s1" style="position:absolute;inset:0">'
            + box.format(k="title", n=0, x=100, w=880, y=250, h=140) + box.format(k="sticker", n=1, x=540 - width // 2, w=width, y=600, h=400)
            + '</div><script>window.__vt={seek(){},duration:5};window.__guardDone=true;</script></body>', encoding="utf-8")
        facts = H.frame_facts(tmp_path, [1.0])[1.0]
        assert any("The picture of this scene, element 1 (sticker), is only" in f for f in facts) is told, facts


def test_an_entrance_never_hides_its_own_effect_while_the_frame_waits():
    """The glowing line and the corner brackets are drawn inside the element: while it was still hidden, the frame was empty for 0.3 s."""
    js = (ROOT / "server/renderer/runtime/vt-motion.js").read_text(encoding="utf-8")
    for name in ("glow-flyline-moves", "scan-bracket-sweep"):
        line = next(ln for ln in js.splitlines() if f'T["{name}"]' in ln)
        reveal = line.split("tl.fromTo(w, { opacity: 0 }")[1].split(";")[0]
        assert reveal.rstrip().endswith("}, at)"), (name, reveal)


def test_the_brief_asks_for_pictures_before_elements():
    """Fifteen films had no drawn scene: the brief called shots a last resort, said "overlays only" and forbade code in another rule."""
    from vt.craft import RULES
    from vt.schema import Beats, Transcript
    from vt.script.prompt import build_prompt

    tr = Transcript.model_validate({"language": "en", "duration": 1.0, "words": [{"id": "w1", "text": "Battery", "start": 0.0, "end": 0.5}]})
    beats = Beats.model_validate({"beats": [{"id": "b1", "text": "Battery", "start": 0.0, "end": 0.5, "word_ids": ["w1"]}]})
    _, full = build_prompt(tr, beats, kind="infographic", aspect="16:9", with_examples=False)
    assert full.index("PICTURES BEFORE ELEMENTS") < full.index("OVERLAYS (") and "overlays and shots." in full and "SHOTS (optional)" not in full
    _, agent = build_prompt(tr, beats, kind="infographic", aspect="16:9", with_examples=False, compact=True)       # what Claude gets through the tools
    assert "PICTURES BEFORE ELEMENTS" in agent and "SHOTS (optional)" not in agent
    _, small = build_prompt(tr, beats, kind="infographic", aspect="16:9", with_examples=False, local=True)
    assert "SHOTS (optional)" in small                                                       # the model on this computer draws poor pages
    _, emoji = build_prompt(tr, beats, kind="emoji", with_examples=False)
    assert "SHOTS:" not in emoji
    assert not any("new application code" in r["rule"] for r in RULES)

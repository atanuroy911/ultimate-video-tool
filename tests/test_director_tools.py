"""The director's tools (PLAN-SELF-FIX F2): every action answers "done: ..." or "refused: ..." and says what to do instead."""
from vt.director_tools import Context, act
from vt.schema import Backdrop, Scene


def _scene(ref, backdrop=True):
    sc = ref.scenes().scenes[0]
    return sc.model_copy(update={"backdrop": Backdrop(media="m1") if backdrop else None})


def test_set_moves_an_element_and_says_so(ref):
    sc = _scene(ref)
    new, said = act(sc, {"tool": "set", "element": 0, "fields": {"x": 0.5, "y": 0.3}}, Context())
    assert new.elements[0].x == 0.5 and said.startswith("done") and "y=0.3" in said


def test_a_refusal_says_why_and_what_to_do(ref):
    sc = _scene(ref)
    for action, words in [({"tool": "zoom"}, "no tool"), ({"tool": "set", "fields": {"x": 1}}, "needs \"element\""),
                          ({"tool": "set", "element": 0}, "changed nothing"), ({"tool": "set", "element": 0, "fields": {"opacity": 9}}, "opacity"),
                          ({"tool": "focus", "x": 2, "y": 0}, "0 to 1"), ({"tool": "redraw", "draw": "x"}, "one sentence"),
                          ({"tool": "keep", "fact": "f"}, "why"), ({"tool": "look"}, "seconds")]:
        same, said = act(sc, action, Context())
        assert same == sc and said.startswith("refused") and words in said, (action, said)


def test_a_flat_set_and_one_bad_field_keep_the_good_ones(ref):
    sc = _scene(ref)
    new, said = act(sc, {"tool": "set", "element": 0, "x": 0.4, "colour_of_dreams": 1}, Context())
    assert new.elements[0].x == 0.4 and said.startswith("partly done") and "colour_of_dreams" in said


def test_remove_and_focus(ref):
    sc = _scene(ref)
    new, said = act(sc, {"tool": "remove", "element": 0}, Context())
    assert len(new.elements) == len(sc.elements) - 1 and said.startswith("done")
    new, said = act(sc, {"tool": "focus", "x": 0.3, "y": 0.2}, Context())
    assert (new.backdrop.fx, new.backdrop.fy) == (0.3, 0.2)
    same, said = act(_scene(ref, backdrop=False), {"tool": "focus", "x": 0.3, "y": 0.2}, Context())
    assert said.startswith("refused") and "no background picture" in said


def test_redraw_paints_a_new_picture_within_the_budget(ref):
    sc = _scene(ref)
    drawn = []
    ctx = Context(draw=lambda sid, text, el: drawn.append((sid, text, el)) or "m9", redraws_left=1)
    new, said = act(sc.model_copy(update={"backdrop": Backdrop(media="m1", fx=0.2, fy=0.2)}), {"tool": "redraw", "draw": "a cracked phone on a desk, close-up"}, ctx)
    assert new.backdrop.media == "m9" and new.backdrop.fx is None and drawn == [(sc.id, "a cracked phone on a desk, close-up", None)]
    assert said.startswith("done") and "0 redraw(s) left" in said
    same, said = act(new, {"tool": "redraw", "draw": "a cracked phone on a desk, close-up"}, ctx)
    assert same == new and said.startswith("repeat"), "the same redraw again is a repeat"
    same, said = act(new, {"tool": "redraw", "draw": "a phone charging beside a pillow, wide shot"}, ctx)
    assert same == new and "no redraws are left" in said


def test_a_failed_picture_server_is_told_not_raised(ref):
    def broken(sid, text, el):
        raise RuntimeError("ComfyUI is not running")

    same, said = act(_scene(ref), {"tool": "redraw", "draw": "a cracked phone on a desk"}, Context(draw=broken))
    assert said.startswith("refused") and "ComfyUI is not running" in said


def test_look_and_keep_are_remembered_for_the_loop(ref):
    ctx = Context()
    act(_scene(ref), {"tool": "look", "at": 1.5}, ctx)
    act(_scene(ref), {"tool": "keep", "fact": "element 1 covers 3% of element 0.", "why": "a badge"}, ctx)
    assert ctx.look_at == 1.5 and ctx.kept == [{"fact": "element 1 covers 3% of element 0.", "why": "a badge"}]


def test_the_brief_lists_every_tool_with_an_example():
    from vt.director_review import SCHEMA, SYSTEM
    from vt.director_tools import TOOLS

    for tool in TOOLS:
        assert f'"tool": "{tool}"' in SYSTEM, tool
    assert SCHEMA["properties"]["actions"]["items"]["properties"]["tool"]["enum"] == list(TOOLS)


def test_guided_mode_refuses_what_a_small_model_did(ref):
    """The real answers of gemma4:e2b on the Caption News film (2026-12-06): each is refused or answered no change, never applied blindly."""
    sc = _scene(ref)
    seen = "Two boxes with numbers: '600 lasts' and '1000 hundred'. Below them is the text 'CELL LASTS'."
    ctx = Context(draw=lambda *a: "m2", faults=[{"what": "the picture is unclear"}], seen=seen)
    same, said = act(sc, {"tool": "redraw", "fixes": 1, "draw": "The screen shows two boxes with numbers: '600 lasts' and '1000 hundred'. Below them is the text 'CELL LASTS'."}, ctx)
    assert said.startswith("refused") and "picture you see" in said
    scale = sc.elements[0].scale
    same, said = act(sc, {"tool": "set", "element": 0, "fixes": 1, "fields": {"scale": scale}}, ctx)
    assert same == sc and said.startswith("no change")
    same, said = act(sc, {"tool": "set", "element": 0, "fields": {"x": 0.5}}, ctx)
    assert said.startswith("refused") and "fixes" in said
    new, said = act(sc, {"tool": "set", "element": 0, "fixes": 1, "cell": "B1"}, ctx)
    assert (new.elements[0].x, round(new.elements[0].y, 3)) == (0.5, 0.167) and said.startswith("done")
    same, said = act(new, {"tool": "set", "element": 0, "fixes": 1, "cell": "B1"}, ctx)
    assert said.startswith("repeat")
    same, said = act(sc, {"tool": "set", "element": 0, "fixes": 1, "cell": "Z9"}, ctx)
    assert said.startswith("refused") and "A1 to C3" in said


def test_the_scene_tools_are_modules_for_directors_on_mcp(ref):
    """PLAN-AGENTIC phase C: Claude Code or Codex reach the same tools through module_call, with the same answers and the same repeat memory."""
    from vt.modules.executor import Executor
    from vt.pipeline import compose_all

    compose_all(ref)
    sid = ref.scenes().scenes[0].id
    ex = Executor(ref.dir)
    first = ex.call("scene.act", {"scene": sid, "action": {"tool": "set", "element": 0, "cell": "B1"}}, caller="claude", why="the title covers the face", force=True)
    assert first.ok and first.output["changed"] and first.output["answer"].startswith("done")
    assert ref.scenes().scenes[0].elements[0].x == 0.5
    again = ex.call("scene.act", {"scene": sid, "action": {"tool": "set", "element": 0, "cell": "B1"}}, caller="claude", why="again", force=True)
    assert again.output["answer"].startswith("repeat") and not again.output["changed"]
    none = ex.call("scene.act", {"scene": "nope", "action": {"tool": "remove", "element": 0}}, caller="claude", why="x", force=True)
    assert none.output["answer"].startswith("refused") and sid in none.output["answer"]


def test_the_captions_can_be_moved_and_a_small_model_must_name_its_fault(ref):
    from vt.director_review import SCHEMA

    sc = _scene(ref)
    new, said = act(sc, {"tool": "caption", "y": 0.8}, Context())
    assert new.caption.y == 0.8 and said.startswith("done")
    same, said = act(new, {"tool": "caption", "y": 0.8}, Context())
    assert said.startswith("no change")
    same, said = act(sc, {"tool": "caption", "y": 0.1}, Context())
    assert said.startswith("refused")
    assert SCHEMA["properties"]["actions"]["items"]["required"] == ["tool", "fixes"], "constrained decoding then always writes the fault's number"

"""The director's tools (PLAN-SELF-FIX F2): every action answers "done: ..." or "refused: ..." and says what to do instead."""
from pathlib import Path

import pytest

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


def test_a_director_on_the_persons_computer_reviews_with_its_own_loop(ref, monkeypatch):
    """PLAN-AGENTIC phase D: the helper gets a review task; the director acts through scene.act; the report keeps what it kept and measures the rest."""
    from vt import director_review as R, directors
    from vt.modules.executor import Executor
    from vt.pipeline import compose_all
    import vt.render.hyperframes as H

    compose_all(ref)
    sid = ref.scenes().scenes[0].id
    asked = {}

    def request(device, project, prompt, timeout, assistant="claude"):
        asked.update(device=device, prompt=prompt, assistant=assistant)
        ex = Executor(ref.dir)
        assert ex.call("scene.look", {"scene": sid}, caller="claude", why="look first", force=True).ok
        ex.call("scene.act", {"scene": sid, "action": {"tool": "set", "element": 0, "cell": "B1"}}, caller="claude", why="covers the face", force=True)
        ex.call("scene.act", {"scene": sid, "action": {"tool": "keep", "fact": "element 0 (title) has letters too small to read on a phone.", "why": "a quiet subtitle"}}, caller="claude", why="intended", force=True)
        return {"ok": True}

    monkeypatch.setattr(directors.broker, "request", request)
    monkeypatch.setattr(H, "frame_facts", lambda comp, times: {t: ["element 0 (title) has letters too small to read on a phone."] for t in times})
    monkeypatch.setattr(H, "snapshot", lambda comp, out, times, **k: [Path(out).mkdir(parents=True, exist_ok=True) or (Path(out) / "f.png") for _ in times])
    report = R.client_review(ref, "claude@pc1")
    assert asked["device"] == "pc1" and "scene.look" in asked["prompt"] and "scene.act" in asked["prompt"] and sid in asked["prompt"]
    assert '"fixes" is not needed here' in asked["prompt"]
    assert report["mode"] == "agent" and report["ok"] and report["actions"] == 1
    assert sid not in [row["scene"] for row in report["left"]] and report["left"], "the kept fact is not left for the person; the other scenes still are"
    assert ref.scenes().scenes[0].elements[0].x == 0.5


def test_a_usage_limit_in_agent_mode_pauses_the_review(ref, monkeypatch):
    from vt import director_review as R, directors
    import vt.render.hyperframes as H

    monkeypatch.setattr(directors.broker, "request", lambda *a, **k: {"ok": False, "error_kind": "limit", "reason": "Claude's usage limit was reached"})
    monkeypatch.setattr(H, "frame_facts", lambda comp, times: {})
    report = R.client_review(ref, "claude@pc1")
    assert "limit" in report["paused"] and not report["ok"]


def test_what_gemma4_e4b_got_wrong_is_answered_by_the_tools(ref):
    """Its second run (2026-12-06): captions moved under the phone's buttons, one field set three times in a look, a redraw on a scene of cards."""
    sc = _scene(ref, backdrop=False)
    same, said = act(sc, {"tool": "caption", "y": 0.9}, Context(portrait=True))
    assert said.startswith("refused") and "buttons" in said
    ctx = Context()
    once, said = act(sc, {"tool": "set", "element": 0, "fields": {"y": 0.25}}, ctx)
    assert said.startswith("done")
    same, said = act(once, {"tool": "set", "element": 0, "fields": {"y": 0.45}}, ctx)
    assert same == once and said.startswith("refused") and "already set y" in said
    same, said = act(sc, {"tool": "redraw", "draw": "a battery on a hot dashboard, close-up"}, Context(draw=lambda *a: "m1"))
    assert said.startswith("refused") and "no picture to redraw" in said


def test_the_contact_sheet_shows_every_scene(ref, monkeypatch, tmp_path):
    from PIL import Image

    import vt.render.hyperframes as H
    from vt.modules.executor import Executor
    from vt.pipeline import compose_all

    compose_all(ref)
    shot = tmp_path / "f.png"
    Image.new("RGB", (90, 160), "red").save(shot)
    monkeypatch.setattr(H, "snapshot", lambda comp, out, times, **k: [shot for _ in times])
    r = Executor(ref.dir).call("video.contact_sheet", {}, caller="claude", why="see the pacing", force=True)
    assert r.ok and r.output["scenes"] >= 1 and (ref.dir / r.output["sheet"]).exists()


def test_the_quality_check_lists_what_the_director_fixed_and_a_pause(ref):
    from fastapi.testclient import TestClient

    from vt.server.app import app
    from vt.util import file_hash, write_json

    sid = ref.scenes().scenes[0].id
    write_json(ref.dir / "director_review.json", {"left": [], "scenes_hash": file_hash(ref.scenes_path), "paused": "Claude's usage limit was reached.",
        "rounds": [[{"scene": sid, "changed": True, "faults": [{"what": "the card covers Maya's eyes"}],
                     "actions": [{"action": {"tool": "set", "fixes": 1}, "answer": "done: element 0 now has y=0.2."},
                                 {"action": {"tool": "keep", "fixes": 1}, "answer": "done: kept as it is."}]}]],
        "done": [{"scene": sid, "answer": "done: the captions' bottom edge is at y=0.8."}]})
    with TestClient(app) as client:
        said = client.get(f"/api/projects/{ref.id}/look-at").json()
    assert [r["what"] for r in said["fixed"]] == ["the card covers Maya's eyes", "the captions' bottom edge is at y=0.8."]
    assert said["fixed"][0]["number"] == 1 and "limit" in said["paused"]


def test_the_delivery_gate_says_what_is_not_finished(ref, monkeypatch):
    import vt.render.hyperframes as H
    from vt.director_review import client_review_prompt, verify
    from vt.pipeline import compose_all

    compose_all(ref)
    monkeypatch.setattr(H, "frame_facts", lambda comp, times: {t: [] for t in times})
    ok = verify(ref)
    assert ok["passed"] and {c["name"] for c in ok["checks"]} == {"length", "scenes", "faults"}
    monkeypatch.setattr(H, "frame_facts", lambda comp, times: {t: ["element 0 (title) runs off the frame."] for t in times})
    bad = verify(ref)
    assert not bad["passed"] and "measured fault" in next(c for c in bad["checks"] if c["name"] == "faults")["says"]
    assert "video.verify" in client_review_prompt(ref.id, ["s1"])


def test_a_fault_inside_a_drawn_scene_is_seen_by_the_look_and_the_last_check(ref, monkeypatch):
    """A wide app film kept words lying over its laptop: the last check said "No measured fault is left", and the review could not redraw a scene (2026-12-28)."""
    import json
    from types import SimpleNamespace

    import vt.render.hyperframes as H
    from vt import director_review as R
    from vt import shots as SH
    from vt.ai import providers as AIP
    from vt.pipeline import compose_all

    compose_all(ref)
    sf = ref.scenes()
    first = sf.scenes[0]
    d = SH.shot_dir(ref, "sh1")
    d.mkdir(parents=True)
    (d / "index.html").write_text("<html></html>", encoding="utf-8")
    ref.save_scenes(sf.model_copy(update={"scenes": [first.model_copy(update={"shot": "sh1"}), *sf.scenes[1:]]}))
    monkeypatch.setattr(H, "frame_facts", lambda comp, times: {t: [] for t in times})
    says = 'the text "line-1" runs over "laptop": move one of them, or make the text narrower'
    monkeypatch.setattr(SH, "facts_of", lambda project, ids: {"sh1": {"duration": 2, "texts": [], "shapes": [], "changes": [], "faults": [{"t": 1.8, "says": says}]}})
    assert R.drawn_faults(ref) == {first.id: [f"Drawn scene 'sh1', 1.8 s into it: {says}"]}
    gate = next(c for c in R.verify(ref)["checks"] if c["name"] == "faults")
    assert not gate["ok"] and gate["left"][0]["scene"] == first.id
    (ref.dir / "director_tools.json").write_text(json.dumps({"kept": {first.id: [{"fact": says, "why": "it is a label on it"}]}}), encoding="utf-8")
    assert R.verify(ref)["passed"], "kept on purpose, while the review is still going on"

    monkeypatch.setattr(AIP, "find_claude", lambda: "claude.exe")
    monkeypatch.setattr(AIP, "login_status", lambda force=False: {"found": True, "logged_in": True, "reason": ""})
    seen = {}

    def run(args, **k):
        seen.update(tools=args[args.index("--allowedTools") + 1], prompt=k["input"])
        memory = json.loads((ref.dir / "director_tools.json").read_text(encoding="utf-8"))
        (d / "index.html").write_text("<html>better</html>", encoding="utf-8")
        (ref.dir / "director_tools.json").write_text(json.dumps({**memory, "looked": [first.id]}), encoding="utf-8")
        return SimpleNamespace(stdout=json.dumps({"result": "done", "is_error": False}), stderr="", returncode=0)

    report = R.server_review(ref, run=run)
    assert "mcp__vt__write_shot" in seen["tools"] and f"{first.id} is shot sh1" in seen["prompt"]
    assert report["done"] == [{"scene": first.id, "answer": "done: drew the scene again"}]


def test_only_a_drawn_scene_may_lose_its_captions(ref):
    from vt.director_tools import Context, act

    sc = ref.scenes().scenes[0]
    off = {"tool": "caption", "show": False}
    same, answer = act(sc, off, Context())
    assert same == sc and answer.startswith("refused")
    drawn = sc.model_copy(update={"shot": "sh1"})
    quiet, answer = act(drawn, off, Context())
    assert not quiet.caption.show and answer.startswith("done")
    assert act(quiet, off, Context())[1].startswith("no change")
    assert act(quiet, {"tool": "caption", "show": True}, Context())[0].caption.show


def test_a_director_in_its_own_project_session_may_use_the_scene_tools():
    """Round 5 (Claude, 2026-12-06): scene.look was refused in the director's session, the review task gave up after 5 turns with nothing fixed."""
    from vt.mcp import scope

    for module in ("scene.act", "scene.look", "video.contact_sheet", "video.verify"):
        assert module in scope._PROJECT_MODULES, module


def test_a_kept_fact_quoted_loosely_still_names_the_measured_fact():
    # round 5: Claude kept "element 1 (quote) text is the same colour as the box behind it" and the fact stayed in the person's list
    from vt.director_review import _same_fact
    fact = "element 1 (quote)'s text \"“\" is the same colour as the box behind it: it cannot be seen."
    assert _same_fact(fact, "element 1 (quote) text is the same colour as the box behind it")
    assert _same_fact("element 0 (icon) has text in the platform button or bottom-caption zone (right 12% or bottom 16% of a portrait frame).",
                      "element 0 (icon) has text in the platform button or bottom-caption zone")
    assert not _same_fact(fact, "element 2 (quote) text is the same colour as the box behind it"), "another element is another fact"
    assert not _same_fact(fact, "element 1 (quote) is cut off at the right edge")


def test_claude_on_the_server_reviews_with_its_own_loop_limited_to_the_project(ref, monkeypatch):
    """PLAN-AGENTIC phase E: Claude Code on the server's computer gets the same review task, with one MCP connection (a stdio Video Tool held to
    this project) and no other tool."""
    import json
    from types import SimpleNamespace

    from vt import director_review as R
    from vt.ai import providers as AIP
    import vt.render.hyperframes as H

    monkeypatch.setattr(AIP, "find_claude", lambda: "claude.exe")
    monkeypatch.setattr(AIP, "login_status", lambda force=False: {"found": True, "logged_in": True, "reason": ""})
    monkeypatch.setattr(H, "frame_facts", lambda comp, times: {})
    seen = {}

    def run(args, **k):
        cfg = json.loads(Path(args[args.index("--mcp-config") + 1]).read_text(encoding="utf-8"))
        seen.update(args=args, cfg=cfg, prompt=k["input"])
        (ref.dir / "director_tools.json").write_text(json.dumps({"looked": ["s1"]}), encoding="utf-8")    # what scene.look records
        return SimpleNamespace(stdout=json.dumps({"result": "verified", "is_error": False}), stderr="", returncode=0)

    report = R.server_review(ref, run=run)
    vt = seen["cfg"]["mcpServers"]["vt"]
    assert vt["env"]["VT_MCP_PROJECT"] == ref.id and vt["args"][-1] == "vt.mcp.server"
    assert seen["args"][seen["args"].index("--tools") + 1] == "", "no built-in tool: no files, no shell"
    assert set(seen["args"][seen["args"].index("--allowedTools") + 1].split(",")) == {"mcp__vt__module_call", "mcp__vt__preview_frames", "mcp__vt__frame_facts"}
    assert "scene.look" in seen["prompt"] and "video.verify" in seen["prompt"]
    assert report["mode"] == "agent" and report["ok"] and report["director"] == "claude-server"
    (ref.dir / R.REPORT).unlink()
    report = R.server_review(ref, run=lambda a, **k: SimpleNamespace(stdout=json.dumps({"result": "The permission for module_call was not granted.", "is_error": False}), stderr="", returncode=0))
    assert not report["ok"] and "never looked" in report["error"], "round 6: an answer without one look is not a review"
    (ref.dir / R.REPORT).unlink()
    report = R.server_review(ref, run=lambda a, **k: SimpleNamespace(stdout=json.dumps({"result": "Claude AI usage limit reached", "is_error": True}), stderr="", returncode=1))
    assert report["paused"] and not report["ok"]


def test_a_stdio_session_started_for_one_project_keeps_its_limits():
    import asyncio
    from types import SimpleNamespace

    from mcp.shared.exceptions import MCPError
    from vt.mcp import scope

    try:
        scope.enter("p-one")
        seen = []

        async def call_next(ctx):
            seen.append(scope.current_project())
            with pytest.raises(MCPError):
                scope.check_tool("module_call_tool", {"project_id": "p-two", "module_id": "scene.look"})
            scope.check_tool("module_call_tool", {"project_id": "p-one", "module_id": "scene.look"})
            with pytest.raises(MCPError):
                scope.check_tool("module_call_tool", {"project_id": "p-one", "module_id": "render.publish_everywhere"})

        asyncio.run(scope.middleware(SimpleNamespace(request=None), call_next))
        assert seen == ["p-one"]
    finally:
        scope._held = None
        scope._current.set(None)


def test_the_time_for_claude_on_the_server_grows_with_the_scenes(ref, monkeypatch):
    import json
    from types import SimpleNamespace

    from vt import director_review as R
    from vt.ai import providers as AIP
    import vt.render.hyperframes as H

    monkeypatch.setattr(AIP, "find_claude", lambda: "claude.exe")
    monkeypatch.setattr(AIP, "login_status", lambda force=False: {"found": True, "logged_in": True, "reason": ""})
    monkeypatch.setattr(H, "frame_facts", lambda comp, times: {})
    seen = {}

    def run(args, **k):
        seen["timeout"] = k["timeout"]
        return SimpleNamespace(stdout=json.dumps({"result": "ok", "is_error": False}), stderr="", returncode=0)

    R.server_review(ref, run=run)
    assert seen["timeout"] == max(1800.0, 120.0 * len(ref.scenes().scenes))


def test_the_guided_loops_fixes_are_in_the_call_log(ref):
    """PLAN-AGENTIC C: what the director did on a look, for which fault, and whether it held, as agent mode's scene.act calls are."""
    from vt.director_review import log_actions
    from vt.modules.calls import read_calls

    row = {"scene": "s1", "part": "s1", "turn": 1, "changed": True, "faults": [{"what": "the title is cut off"}], "actions": [
        {"action": {"tool": "set", "element": 0, "fields": {"y": 0.3}, "fixes": 1}, "answer": "done: element 0 now has y=0.3."},
        {"action": {"tool": "remove", "element": 9, "fixes": 1}, "answer": "refused: there is no element 9."}]}
    log_actions(ref, row, "stand-in")
    log_actions(ref, {**row, "turn": 2, "changed": False, "refused": "the plan needs a title", "actions": row["actions"][:1]}, "stand-in")
    a, b, c = [x for x in read_calls(ref.dir) if x["module"] == "scene.act"][-3:]
    assert a["status"] == "ok" and a["why"] == "the title is cut off" and a["caller"] == {"kind": "director", "who": "stand-in"} and a["wrote"] == ["scenes"]
    assert b["status"] == "refused" and c["status"] == "refused" and "needs a title" in c["fix"]

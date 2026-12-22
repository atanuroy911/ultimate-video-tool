"""PLAN-AGENTIC phase E: Claude Code on the server's computer plans a video with its own loop over our tools, held to that one video;
when it does not finish, the same Claude answers once, as before."""
import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from vt.direction import server_agent as SA


@pytest.fixture()
def claude(monkeypatch):
    from vt.ai import providers as AIP

    monkeypatch.setattr(AIP, "find_claude", lambda: "claude.exe")
    monkeypatch.setattr(AIP, "login_status", lambda force=False: {"found": True, "logged_in": True, "reason": ""})


def _answer(text="done", error=False):
    return SimpleNamespace(stdout=json.dumps({"result": text, "is_error": error, "num_turns": 6}), stderr="", returncode=int(error))


def test_the_session_has_only_this_videos_tools_and_starts_no_other_session(ref, claude):
    seen = {}

    def run(args, **k):
        seen.update(args=args, prompt=k["input"], env=json.loads(Path(args[args.index("--mcp-config") + 1]).read_text(encoding="utf-8"))["mcpServers"]["vt"]["env"])
        sf = ref.scenes()
        sf.planner = "claude"                                   # what submit_script leaves
        sf.scenes[0].elements[0].text = "Written by Claude"
        ref.save_scenes(sf)
        return _answer()

    got, result = SA.plan(ref, ref.scenes(), run=run)
    assert got.scenes[0].elements[0].text == "Written by Claude" and result["ok"] and result["turns"] == 6
    assert seen["env"]["VT_MCP_PROJECT"] == ref.id and seen["env"][SA.OFF] == "0"
    assert seen["args"][seen["args"].index("--tools") + 1] == ""
    allowed = seen["args"][seen["args"].index("--allowedTools") + 1]
    assert "mcp__vt__submit_script" in allowed and "render" not in allowed and "run_pipeline" not in allowed
    assert "get_script_task" in seen["prompt"] and "submit_script" in seen["prompt"] and ref.id in seen["prompt"]


def test_every_tool_it_may_use_is_a_real_one_and_approved_for_one_project():
    from vt.mcp import scope, server

    names = {t.name for t in __import__("asyncio").run(server.server.list_tools())}
    for t in SA.PLAN_TOOLS:
        assert t in names, t
        assert t in scope._PROJECT_TOOLS | scope._READ_SHARED, t


def test_a_session_without_a_plan_gives_the_draft_back(ref, claude):
    draft = ref.scenes()

    def half(args, **k):
        sf = ref.scenes()
        sf.scenes[0].elements[0].text = "half made"
        ref.save_scenes(sf)
        return _answer("I could not find the tool.")

    got, result = SA.plan(ref, draft, run=half)
    assert got is None and not result["ok"] and "did not submit" in result["reason"]
    assert ref.scenes() == draft
    got, result = SA.plan(ref, draft, run=lambda a, **k: _answer("Claude AI usage limit reached", True))
    assert got is None and result["error_kind"] == "limit"


def test_the_pipeline_uses_the_session_and_falls_back_to_one_answer(ref, monkeypatch):
    from vt import directors
    from vt.pipeline import Pipeline
    from vt.script import service

    monkeypatch.setattr(directors, "listing", lambda: {"directors": [{"id": "claude-server", "kind": "claude-server", "label": "Claude", "available": True}]})
    monkeypatch.setattr(directors, "candidates", lambda choice: ["claude-server"])
    recorded, once = {}, []
    monkeypatch.setattr(directors, "record", lambda p, who, **k: recorded.update(who=who, why=k.get("fallback_reason")))
    monkeypatch.setattr(service, "direct", lambda p, sf, say=None, want_ai=False: once.append(1) or (sf, "ai (claude)"))

    def written(p, draft, say, **k):
        draft = draft.model_copy(deep=True)
        draft.planner = "claude"
        return draft, {"ok": True}

    (ref.dir / "scenes.json").unlink(missing_ok=True)
    monkeypatch.setattr(SA, "plan", written)
    Pipeline(ref).stage_plan(force=True)
    assert not once and recorded["who"] == "claude-server" and ref.scenes().planner == "claude"
    (ref.dir / "scenes.json").unlink()
    monkeypatch.setattr(SA, "plan", lambda p, draft, say, **k: (None, {"ok": False, "reason": "stuck"}))
    Pipeline(ref).stage_plan(force=True)
    assert once == [1] and recorded["who"] == "claude-server"

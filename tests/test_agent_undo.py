"""Undo what an assistant changed while the editor was closed (vt/agent_undo.py, /api/projects/{pid}/agent-change)."""

from fastapi.testclient import TestClient

from vt import agent_undo


def _client():
    from vt.server.app import app
    return TestClient(app)


def _retone(p, sid_index=0, tone=4):
    sf = p.scenes()
    scenes = list(sf.scenes)
    scenes[sid_index] = scenes[sid_index].model_copy(update={"tone": tone})
    p.save_scenes(sf.model_copy(update={"scenes": scenes}))


def test_an_assistant_session_can_be_undone_from_the_editor(ref, monkeypatch):
    from vt.mcp import server as M

    monkeypatch.setenv("VT_MCP_CLIENT", "claude")
    monkeypatch.setattr("vt.server.app.compose_all_now", lambda p: None)
    c = _client()
    before = ref.scenes().model_dump(exclude_none=True)
    assert c.get(f"/api/projects/{ref.id}/agent-change").json() == {}
    sid = ref.scenes().scenes[0].id
    M.update_scene(ref.id, sid, {"tone": (ref.scenes().scenes[0].tone + 1) % 6})          # Claude changes a scene through its tool
    M.update_scene(ref.id, sid, {"tone": (ref.scenes().scenes[0].tone + 1) % 6})          # and again, in the same session
    got = c.get(f"/api/projects/{ref.id}/agent-change").json()
    assert got["by"] == "claude" and got["changed"] == [sid] and "update_scene" in got["tools"]
    assert c.post(f"/api/projects/{ref.id}/agent-change/undo").json() == {"ok": True}
    assert ref.scenes().model_dump(exclude_none=True) == before                              # as it was before the whole session
    assert c.get(f"/api/projects/{ref.id}/agent-change").json() == {}
    assert c.post(f"/api/projects/{ref.id}/agent-change/undo").status_code == 409


def test_keep_forgets_it_and_a_later_session_starts_from_the_plan_then(ref):
    agent_undo.note_before(ref, "claude", "update_scene", now=1000.0)
    _retone(ref, tone=3)
    assert agent_undo.pending(ref)["changed"]
    c = _client()
    assert c.post(f"/api/projects/{ref.id}/agent-change/keep").json() == {"ok": True}
    assert agent_undo.pending(ref) is None
    agent_undo.note_before(ref, "claude", "update_scene", now=1000.0 + agent_undo.SESSION + 1)      # a new session: the plan with tone 3 is the start
    assert agent_undo.plan_before(ref).scenes[0].tone == 3


def test_nothing_is_offered_when_the_plan_is_back_as_it_was(ref):
    agent_undo.note_before(ref, "codex", "get_scene")                                       # a tool that only reads
    assert agent_undo.pending(ref) is None

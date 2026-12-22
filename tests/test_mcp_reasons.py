"""An assistant is told why a tool refused: without the reason it cannot correct itself (found 2026-12-22 with Codex)."""
import asyncio

import pytest
from mcp.server.mcpserver.exceptions import ToolError

from vt import scene_ops
from vt.mcp import server as tools


def _call(name, **arguments):
    return asyncio.run(tools.server.call_tool(name, arguments))


def test_a_wrong_project_is_named():
    with pytest.raises(ToolError, match="no-such-video.*list_projects"):
        _call("get_scenes", project="no-such-video")


def test_a_refused_edit_says_what_is_missing(monkeypatch):
    class P:
        dir = tools.paths.PROJECTS

        def scenes(self):
            return object()

    def refuse(*_):
        raise scene_ops.OpError("elements.0.title.at_word: Field required")

    monkeypatch.setattr(tools, "_proj", lambda pid: P())
    monkeypatch.setattr(scene_ops, "patch_scene", refuse)
    monkeypatch.setattr("vt.ai.talk.record", lambda *a, **k: None)
    with pytest.raises(ToolError, match="at_word: Field required"):
        _call("update_scene", project="x", scene_id="s1", patch={})
    with pytest.raises(scene_ops.OpError):                                   # Python callers keep the real exception
        tools.update_scene("x", "s1", {})

"""Change a scene through the MCP server's own tool, as Claude would: the suite agent-toast.mjs runs it for its default change.
   python e2e/mcp-change.py <project> [scene, the first when not given]   (VT_PROJECTS must name the server's project folder)"""
import os
import sys

os.environ.setdefault("VT_MCP_CLIENT", "claude")
from vt.mcp import server as S  # noqa: E402
from vt.project import Project  # noqa: E402

pid = sys.argv[1]
scenes = Project(pid).scenes().scenes
scene = next(s for s in scenes if s.id == sys.argv[2]) if len(sys.argv) > 2 else scenes[0]
S.update_scene(pid, scene.id, {"tone": (scene.tone + 1) % 6})

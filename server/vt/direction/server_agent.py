"""Claude Code on the server's own computer, working as an agent on one video (docs/plans/PLAN-AGENTIC.MD phase E).

Claude runs its own loop over our tools: one MCP connection, a stdio Video Tool held to this one project (vt/mcp/scope.py), no built-in tool, no files.
Two tasks use it: planning (`plan`, here) and checking the finished cut (vt/director_review.py `server_review`). A director on the person's computer
gets the same tasks through the helper. When the planning task does not finish, the same Claude is asked for the whole script in one answer, as before;
only then does the next director, or the rules, take the video (vt/pipeline.py stage_plan).
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any, Callable, Optional

OFF = "VT_DIRECTOR_AGENT"          # "0": no agent session is started (tests, and everything an agent session itself starts: a session never starts another)
PLAN_SECONDS = 1800.0              # a session that is working reads, writes, corrects and submits again; it is stopped only when it is stuck
PLAN_TOOLS = ("get_script_task", "submit_script", "get_current_script", "get_director_notes", "get_transcript", "list_media", "look_at_media", "search_icons", "module_call")


def enabled() -> bool:
    return os.environ.get(OFF, "1") != "0"


def is_limit(text: str) -> bool:
    from ..director_review import _is_limit

    return _is_limit(Exception(text))


def run_claude(project, prompt: str, tools: tuple[str, ...], timeout: float, *, run: Optional[Callable] = None, doing: str = "the task") -> dict[str, Any]:
    """One agent session on this project. {ok, reason, error_kind?, timeout?}; it never raises."""
    from ..ai.providers import CREATE_NO_WINDOW, ClaudeCLIProvider, _cli_env, find_claude, login_status

    exe, st = find_claude(), login_status()
    if not exe or not st["logged_in"]:
        return {"ok": False, "error_kind": "login", "reason": st.get("reason") or "Claude Code is not available."}
    env = {"VT_MCP_PROJECT": project.id, "PYTHONIOENCODING": "utf-8", OFF: "0"}
    for k in ("VT_DATA", "VT_PROJECTS"):
        if os.environ.get(k):
            env[k] = os.environ[k]
    env.setdefault("VT_PROJECTS", str(project.dir.parent))
    tmp = Path(tempfile.mkdtemp(prefix="vt_agent_"))
    try:
        cfg = tmp / "mcp.json"
        cfg.write_text(json.dumps({"mcpServers": {"vt": {"type": "stdio", "command": sys.executable, "args": ["-m", "vt.mcp.server"], "env": env}}}), encoding="utf-8")
        args = [exe, "-p", "--output-format", "json", "--no-session-persistence", "--tools", "", "--disable-slash-commands", "--strict-mcp-config",
                "--mcp-config", str(cfg), "--allowedTools", ",".join(f"mcp__vt__{t}" for t in tools), "--model", ClaudeCLIProvider().model()]
        try:
            r = (run or subprocess.run)(args, input=prompt, capture_output=True, text=True, encoding="utf-8", timeout=timeout, cwd=str(tmp), env=_cli_env(),
                                        creationflags=CREATE_NO_WINDOW)
            d = json.loads(r.stdout or "{}")
            text = str(d.get("result") or d.get("subtype") or "")
            result: dict[str, Any] = {"ok": not d.get("is_error") and bool(d), "reason": text[:240] or (r.stderr or "")[:240], "turns": d.get("num_turns")}
            if d.get("is_error") and is_limit(text):
                result["error_kind"] = "limit"
            return result
        except subprocess.TimeoutExpired:
            return {"ok": False, "timeout": True, "reason": f"Claude did not finish {doing} within {int(timeout)} s."}
        except (OSError, ValueError) as e:
            return {"ok": False, "reason": f"Claude Code could not run {doing} ({type(e).__name__}: {str(e)[:120]})."}
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def plan_prompt(project_id: str) -> str:
    return (
        f"Direct Video Tool project {project_id} using only the Video Tool MCP tools. First call get_script_task once for this project. "
        "It includes the timed words, schema and visual choices. First settle for each scene what the viewer sees happen. Then write the complete Video Script yourself and call submit_script. "
        "Cover every beat using facts from the source. Fix any errors returned by submit_script and submit again. The answer to an accepted script holds an "
        "editor's notes: decide which are right, and submit a better script if some are. Then call module_call with module_id craft.check and inputs {} and "
        "fix what you agree with, once. Do not call another module to plan the script for you, and do not render, compose or publish: "
        "you will see and correct the finished cut afterwards. Finish with one sentence saying what this video does to hold the viewer."
    )


def plan(project, draft, progress: Callable[[float, str], None] = lambda f, m: None, *, timeout: Optional[float] = None, run: Optional[Callable] = None):
    """(the plan Claude submitted, result). The plan is None when it did not submit a valid one; the project then holds the draft again."""
    if not enabled():
        return None, {"ok": False, "reason": "off"}
    project.save_scenes(draft)                                  # the tools read and write the project: it needs a plan while Claude works on it
    progress(0.1, "Claude is writing the video")
    result = run_claude(project, plan_prompt(project.id), PLAN_TOOLS, timeout or PLAN_SECONDS, run=run, doing="the plan")
    returned = project.scenes()
    if returned is not None and returned.planner == "claude":   # submitted and accepted: a session that ended badly after that still left a whole plan
        return returned, {**result, "ok": True}
    project.save_scenes(draft)
    if result.get("ok"):
        result = {**result, "ok": False, "reason": "it did not submit a valid plan"}
    return None, result

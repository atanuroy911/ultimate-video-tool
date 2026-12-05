"""The local AI model and the MCP server: are they set up, does a test answer come back, set them up (Studio API)."""
from __future__ import annotations

import sys
from pathlib import Path

from fastapi import APIRouter

from .. import paths, planning
from ..util import read_json
from .core import jobs

router = APIRouter()


@router.get("/api/llm/status")
def llm_status() -> dict:
    from .. import llm

    return llm.status()


@router.post("/api/llm/test")
def llm_test() -> dict:
    """One tiny structured question, to show the user the model really answers (and how fast)."""
    import time as _t

    from .. import llm

    t0 = _t.time()
    try:
        r = llm.chat_json([{"role": "user", "content": "Which emoji fits the word 'lazy'? Answer as JSON."}],
                          {"type": "object", "properties": {"emoji": {"type": "string", "maxLength": 8}}, "required": ["emoji"]}, max_tokens=40, timeout=180)
    except llm.LLMUnavailable as e:
        return {"ok": False, "message": str(e)}
    return {"ok": True, "message": f"Answered in {_t.time() - t0:.1f} s", "sample": r.get("emoji", "")}


@router.post("/api/llm/setup")
def llm_setup() -> dict:
    """Install the portable local AI engine (when the address is this computer) and download the model. Runs as a background job."""
    from .. import llm

    def work(cb):
        model = llm.ensure_ready(lambda s, f, m: cb("llm", f, m), allow_download=True)
        return {"model": model}
    return jobs.submit("llm", None, "Set up the local AI", work).public()


@router.get("/api/mcp/status")
def mcp_status() -> dict:
    seen = read_json(paths.mcp_seen_path(), {}) or {}
    clients = read_json(paths.PROJECTS / ".mcp_clients.json", {}) or {}
    age = None
    if seen.get("at"):
        try:
            from datetime import datetime
            age = int((datetime.now().astimezone() - datetime.fromisoformat(seen["at"])).total_seconds())
        except Exception:
            age = None
    pend = planning.pending()
    py = str(Path(sys.executable))
    codex_seen = clients.get("codex", {})
    codex_age = None
    if codex_seen.get("at"):
        try:
            from datetime import datetime
            codex_age = int((datetime.now().astimezone() - datetime.fromisoformat(codex_seen["at"])).total_seconds())
        except Exception:
            pass
    return {"last_seen": seen.get("at"), "last_tool": seen.get("tool"), "seconds_ago": age,
            "connected": age is not None and age < 600, "pending": len(pend),
            "add_command": f'claude mcp add video-tool -- "{py}" -m vt.mcp.server',
            "codex_connected": codex_age is not None and codex_age < 600,
            "codex_seconds_ago": codex_age,
            "codex_add_command": f'codex mcp add video-tool --env VT_MCP_CLIENT=codex -- "{py}" -m vt.mcp.server',
            "say": "plan my pending videos"}

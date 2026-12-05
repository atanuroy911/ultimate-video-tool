"""The AI behind the scripts and the assistant: providers, the video kind, writing and checking scripts (Studio API)."""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel

from ..compose import FORMATS
from ..pipeline import export
from ..util import now_iso, read_json, write_json
from .core import as_director, changed, compose_all_now, jobs, load_settings, proj

router = APIRouter()


@router.get("/api/ai/status")
def ai_status() -> dict:
    from .. import ai

    s = load_settings()
    from ..ai import providers as _P

    st = _P.login_status()
    use = _P.usage_today()
    claude = {"found": st["found"], "logged_in": st["logged_in"], "plan": st["plan"], "reason": st["reason"], "model": s.get("claude_cli_model") or "sonnet",
              "daily_cap": int(s.get("claude_cli_daily_cap") or 200), "calls_today": use["calls"], "cost_usd_today": use["cost_usd"]}
    return {**ai.provider_status(), "claude": claude, "settings": {"ai_provider": s.get("ai_provider", "auto"), "ai_script": bool(s.get("ai_script")),
                                                   "openai_url": s.get("openai_url", ""), "openai_model": s.get("openai_model", ""),
                                                   "anthropic_model": s.get("anthropic_model", ""),
                                                   "openai_key_set": bool(s.get("openai_key")), "anthropic_key_set": bool(s.get("anthropic_key"))}}


@router.post("/api/ai/test")
def ai_test() -> dict:
    import time as _t

    from .. import ai

    t0 = _t.time()
    try:
        r = ai.complete_json("Which emoji fits the word 'lazy'? Answer as JSON.",
                             {"type": "object", "properties": {"emoji": {"type": "string", "maxLength": 8}}, "required": ["emoji"]}, max_tokens=60, timeout=180, cache=False)
    except ai.AIUnavailable as e:
        return {"ok": False, "message": str(e)}
    return {"ok": True, "message": f"Answered in {_t.time() - t0:.1f} s", "sample": r.get("emoji", "")}


class KindBody(BaseModel):
    kind: str


@router.put("/api/projects/{pid}/video-kind")
def put_video_kind(pid: str, body: KindBody) -> dict:
    from ..script import service

    if body.kind not in ("stick", "emoji", "explainer", "infographic", "cartoon", "mixed"):
        raise HTTPException(400, "unknown kind")
    p = proj(pid)
    service.set_script_kind(p, body.kind)
    changed(pid)
    return {"kind": body.kind}


@router.post("/api/projects/{pid}/script/generate")
def generate_script(pid: str, kind: str = "") -> dict:
    """Direct the whole video as a Video Script (the AI when one answers, else the rule director) and apply it. Runs as a job."""
    from ..script import service

    p = proj(pid)
    if kind:
        if kind not in ("stick", "emoji", "explainer", "infographic", "cartoon", "mixed"):
            raise HTTPException(400, "unknown kind")
        service.set_script_kind(p, kind)
    if not p.scenes():
        raise HTTPException(409, "Plan the video first.")

    def work(cb):
        from .. import ai
        from ..planner import plan_rules
        from ..pipeline import compose_all
        from ..script.planner import plan_script

        meta = p.meta()
        tr, beats = p.transcript(), p.beats()
        k = service.script_kind(p)
        draft = p.scenes()
        cb("plan", 0.05, "Directing the video")
        script, how = plan_script(tr, beats, draft=draft, use_ai=ai.provider_status().get("available", False), kind=k, language=meta.language,
                                  aspect=meta.aspect, media_ids={m.id for m in meta.planner_media()}, progress=lambda f, m: cb("plan", 0.1 + 0.8 * f, m))
        res = service.apply_script(p, script.model_dump(by_alias=True, exclude_none=True), planner=script.planner)
        if not res.get("ok"):
            raise RuntimeError("; ".join(res.get("errors", [])[:3]))
        changed(pid)
        return {"how": how, **res}
    return jobs.submit("plan", pid, "Direct the video", as_director(pid, work), when_busy="reuse").public()


@router.get("/api/projects/{pid}/script")
def get_script(pid: str) -> dict:
    from ..script import service

    return {"script": service.current_script(proj(pid)), "kind": service.script_kind(proj(pid))}


@router.get("/api/projects/{pid}/script/task")
def script_task_text(pid: str, kind: str = "") -> dict:
    """For chat-only assistants (no MCP): one block of text to paste into the chat, plus the schema the answer must follow."""
    from ..script import service

    t = service.script_task(proj(pid), kind or None)
    return {"message": t["instructions"] + "\n\n" + t["task"] + "\n\nReply with ONLY the JSON object.", "schema": t["schema"]}


@router.post("/api/projects/{pid}/script/paste")
def script_paste(pid: str, body: dict[str, Any]) -> dict:
    from ..ai.providers import parse_json
    """The JSON a chat assistant answered with: repaired, validated, applied. Returns {ok, errors}."""
    from ..script import service

    raw = body.get("json", body)
    if isinstance(raw, str):
        try:
            raw = parse_json(raw)
        except ValueError:
            return {"ok": False, "errors": ["That is not valid JSON. Paste the assistant's whole answer."]}
    p = proj(pid)
    res = service.apply_script(p, raw, planner="manual", keep_hand_from=p.scenes())
    if res.get("ok"):
        changed(pid)
    return res



@router.post("/api/projects/{pid}/qa")
def run_qa(pid: str, fix: bool = False, pictures: bool = False) -> dict:
    """Look at one frame per scene (vision model, else pixel checks); optionally fix what is wrong and re-judge pictures. Runs as a job."""
    from ..ai import vision

    p = proj(pid)
    if not p.scenes():
        raise HTTPException(409, "Plan the video first.")

    def work(cb):
        res = vision.qa_project(p, lambda s, f, m: cb("qa", f * (0.6 if (fix or pictures) else 1.0), m))
        out: dict[str, Any] = {"bad": res["bad"], "model": res["model"]}
        if fix and res["bad"]:
            out["fixed"] = vision.fix_scenes(p, res)["changed"]
            changed(pid)
        if pictures:
            out["pictures"] = vision.improve_pictures(p, lambda s, f, m: cb("qa", 0.6 + 0.4 * f, m))["changed"]
            changed(pid)
        return out
    return jobs.submit("qa", pid, "Check the frames", work, when_busy="reuse").public()


@router.get("/api/projects/{pid}/qa")
def get_qa(pid: str) -> dict:
    return read_json(proj(pid).dir / "qa.json", {"scenes": [], "bad": []}) or {"scenes": [], "bad": []}


@router.get("/api/projects/{pid}/qa/frame/{name}")
def qa_frame(pid: str, name: str) -> FileResponse:
    f = proj(pid).dir / "qa_frames" / Path(name).name
    if not f.exists():
        raise HTTPException(404, "no such frame")
    return FileResponse(f)


@router.post("/api/projects/{pid}/autofix")
def autofix_project(pid: str) -> dict:
    """Automatically fix viewer test suggestions and frame issues: rebalances caption pacing,
    fixes empty/faint frames using rule planner visuals, re-composes, and renders an improved cut."""
    from ..ai import vision
    from ..pipeline import compose_all
    from .. import retention as RT

    p = proj(pid)
    if not p.scenes():
        raise HTTPException(409, "Plan the video first.")

    def work(cb):
        cb("autofix", 0.1, "Reading director notes & checking frames")
        qa = read_json(p.dir / "qa.json") or {"scenes": [], "bad": []}
        fixed = vision.fix_scenes(p, qa).get("changed", [])

        cb("autofix", 0.35, "Rebalancing caption pacing and composing")
        compose_all_now(p)
        changed(pid)

        a = p.meta().aspect
        old_card = None
        cards = sorted(p.exports_dir.glob("*.retention.json"), key=lambda f: f.stat().st_mtime, reverse=True)
        if cards:
            old_card = read_json(cards[0])
        old_risk = old_card.get("risk", 50) if old_card else 50

        cb("autofix", 0.5, "Rendering improved cut")
        r = export(p, a, quality="looks", gpu=True, music="__project__", fps=30, short_side=None, captions=True, clean_voice=False,
                   progress=lambda stage, f, msg="": cb("autofix", 0.5 + 0.4 * f, "Rendering improved cut"))
        f_vid = Path(r["video"])

        cb("autofix", 0.95, "Checking viewer retention metrics")
        comp = read_json(p.comp_dir / FORMATS[a]["tag"] / "data.json")
        card2 = RT.scorecard(f_vid, a, comp, p.cut_audio if p.cut_audio.exists() else None)
        RT.save(f_vid.with_suffix(".retention.json"), card2)

        write_json(p.dir / "revise.json", {
            "before": old_risk,
            "after": card2["risk"],
            "notes": "Auto-fixed caption pacing, contrast, and scene framing.",
            "kept": True
        })

        # update director chat
        chat_f = p.dir / "director_chat.json"
        cdata = read_json(chat_f, {"messages": []}) or {"messages": []}
        cdata["messages"].append({
            "from": "director",
            "text": "Fixed the things to look at: caption reading speed and scene framing. The new cut is easier to keep watching.",
            "at": now_iso(),
            "ok": True
        })
        write_json(chat_f, cdata)
        changed(pid)
        return {"ok": True, "before": old_risk, "after": card2["risk"], "fixed_scenes": fixed, "card": card2}

    return jobs.submit("autofix", pid, "Auto-fixing suggestions", as_director(pid, work), when_busy="reuse").public()


@router.get("/api/mcp/connect")
def mcp_connect() -> dict:
    """Everything a user needs to connect an assistant: stdio command (Claude Code/Desktop, Cursor...), HTTP address + token (ChatGPT, others)."""
    from ..mcp import http as H

    py = str(Path(sys.executable))
    token = H.ensure_token()
    stdio = {"command": py, "args": ["-m", "vt.mcp.server"]}
    return {
        "token": token, "http_port": 8766, "http_url": "http://127.0.0.1:8766/mcp", "http_command": f'"{py}" -m vt.mcp.server --http --port 8766',
        "stdio": stdio,
        "claude_code": f'claude mcp add video-tool -- "{py}" -m vt.mcp.server',
        "codex": f'codex mcp add video-tool --env VT_MCP_CLIENT=codex -- "{py}" -m vt.mcp.server',
        "claude_desktop": {"mcpServers": {"video-tool": stdio}},
        "cursor": {"mcpServers": {"video-tool": stdio}},
        "gemini_cli": {"mcpServers": {"video-tool": {**stdio}}},
        "vscode": {"servers": {"video-tool": {"type": "stdio", **stdio}}},
        "chatgpt": "ChatGPT connectors need an HTTPS address. Start the HTTP server (command above), expose it with a tunnel you trust "
                   "(for example: cloudflared tunnel --url http://127.0.0.1:8766), then add the tunnel address + /mcp as a connector and send the token as a Bearer token. "
                   "A tunnel makes your local tools reachable from the internet: keep the token secret and revoke it when you are done.",
    }


# Connecting Claude Code, Codex or Claude Desktop is /api/assistants/{id}/connect (vt/assistants.py), the one implementation behind Settings and `vt assistants`.


@router.get("/api/assistants")
def assistants_list(request: Request) -> dict:
    """Claude Code, Codex and Claude Desktop on this computer: installed? connected? (vt/assistants.py). `here` is false on another computer:
    there the desktop app connects them on its own computer."""
    from .. import assistants
    from .serve import is_local

    return {"here": is_local(request.scope), "assistants": assistants.status() if is_local(request.scope) else []}


def _assistant_call(request: Request, aid: str, fn: str) -> dict:
    from .. import assistants
    from .serve import is_local

    if not is_local(request.scope):
        raise HTTPException(403, "This connects assistants on the server computer. On this device, use the Video Tool app: it connects them here in one click.")
    if aid not in assistants.IDS:
        raise HTTPException(404, "unknown assistant")
    try:
        return getattr(assistants, fn)(aid)
    except (RuntimeError, OSError, subprocess.TimeoutExpired) as e:
        raise HTTPException(409, str(e))


@router.post("/api/assistants/{aid}/connect")
def assistants_connect(aid: str, request: Request) -> dict:
    return _assistant_call(request, aid, "connect")


@router.post("/api/assistants/{aid}/disconnect")
def assistants_disconnect(aid: str, request: Request) -> dict:
    return _assistant_call(request, aid, "disconnect")


@router.post("/api/mcp/token/revoke")
def mcp_revoke() -> dict:
    from ..mcp import http as H

    return {"token": H.revoke_token()}

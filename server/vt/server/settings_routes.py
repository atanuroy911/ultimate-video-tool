"""Settings (keys are never echoed back) and the directors that are connected (Studio API)."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from ..util import write_json
from . import core
from .core import load_settings

router = APIRouter()


@router.get("/api/settings")
def get_settings() -> dict:
    return _public_settings(load_settings())


@router.get("/api/directors")
def get_directors() -> dict:
    from ..directors import listing

    return listing()


def _public_settings(s: dict) -> dict:
    """Settings for the browser: API keys never leave this computer's disk through the API (only whether they are set)."""
    from ..modules.calls import is_secret_key, redact

    def visible(value):
        if isinstance(value, dict):
            return {key: visible(item) for key, item in value.items() if not is_secret_key(key)}
        if isinstance(value, list):
            return [visible(item) for item in value]
        return redact(value)

    engines = {i: {"mode": e.get("mode"), "url": redact(e.get("url")), "has_key": bool(e.get("key"))} for i, e in (s.get("engines") or {}).items()}
    return visible({k: v for k, v in s.items() if k != "engines"}) | {"stock_keys": {k[:-4]: bool(v) for k, v in s.items() if k.endswith("_key")}, "engines": engines}


@router.put("/api/settings")
def put_settings(body: dict[str, Any]) -> dict:
    s = load_settings()
    for k in ("default_theme", "default_aspect", "default_pace", "default_music", "llm_mode", "ollama_url", "ollama_model", "llm_auto_download", "pexels_key", "pixabay_key",
              "ai_provider", "ai_script", "openai_url", "openai_model", "openai_key", "anthropic_model", "anthropic_key", "elevenlabs_key", "elevenlabs_model", "claude_cli_path", "claude_cli_model", "claude_cli_daily_cap", "autopilot", "comfy_url", "plan_review", "director_order", "director_wait_seconds", "director_turns", "director_redraws"):
        if k in body:
            s[k] = body[k]
    if "director_model" in body:                                          # which Claude directs (Sonnet, Opus, ...): one name the helper accepts, never free text
        from ..directors import model_name

        s["director_model"] = model_name(body["director_model"])
    write_json(core.SETTINGS_PATH, s)
    return _public_settings(s)

"""What each account takes (PLAN-CREATOR-KIT section 6): a rule the person sets per account, and whether a finished video fits it.

An account without a rule takes everything. A rule only names what can be measured: which of the person's channels, the shape, the language and
the longest length. Posting a video to an account it does not fit is refused with the reason; only the person can say "post it anyway".
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from .. import channels
from . import core

Shape = Literal["tall", "wide", "square"]
SHAPE = {"tall": "vertical", "wide": "horizontal", "square": "square"}
LANGUAGE = {"en": "English", "bn": "Bangla"}


class Takes(BaseModel):
    channels: list[str] = Field(default_factory=list, max_length=60, description="ids of the channels whose videos go here; empty: any")
    shapes: list[Shape] = Field(default_factory=list, description="empty: any")
    language: Literal["", "en", "bn"] = ""
    longest: int = Field(default=0, ge=0, le=86400, description="seconds; 0: any length")

    def empty(self) -> bool:
        return self == Takes()


def rules() -> dict[str, Takes]:
    out = {}
    for r in core.rows("SELECT account_id,rule FROM takes"):
        try:
            out[r["account_id"]] = Takes.model_validate(json.loads(r["rule"]))
        except ValueError:
            continue
    return out


def save(account_id: str, takes: Takes) -> None:
    with core.connect() as db:
        if takes.empty():
            db.execute("DELETE FROM takes WHERE account_id=?", (account_id,))
        else:
            db.execute("INSERT INTO takes(account_id,rule) VALUES(?,?) ON CONFLICT(account_id) DO UPDATE SET rule=excluded.rule", (account_id, takes.model_dump_json()))


def shape_of(ratio: float) -> str:
    return "tall" if ratio < 0.9 else "wide" if ratio > 1.1 else "square"


def piece(project, video: Path | None = None) -> dict:
    """What is measured of the finished file; the project's own values when the file cannot be read."""
    from ..director.catalog import ffprobe

    m = project.meta()
    a, b = (float(x) for x in m.aspect.split(":"))
    out = {"shape": shape_of(a / b), "seconds": 0.0, "language": m.language if m.language in LANGUAGE else "", "channel": m.options.channel}
    if video and video.is_file():
        try:
            info = ffprobe(video)
            v = info["video"] or {}
            if v.get("width") and v.get("height"):
                out["shape"] = shape_of(v["width"] / v["height"])
            out["seconds"] = float(info.get("duration") or 0)
        except Exception:                 # an unreadable file is refused by the upload itself, with its own reason
            pass
    return out


def _length(s: float) -> str:
    return f"{round(s)} s" if s < 90 else f"{s / 60:.0f} min" if s % 60 < 1 else f"{int(s // 60)} min {round(s % 60)} s"


def reasons(t: Takes, p: dict) -> list[str]:
    """Why this video does not belong there, in plain words; empty when it does."""
    out = []
    if t.channels and p["channel"] not in t.channels:
        names = [c.name for i in t.channels if (c := channels.get(i))]
        out.append(f"it takes videos of {' and '.join(names) or 'other channels'}")
    if t.shapes and p["shape"] not in t.shapes:
        out.append(f"it takes {' and '.join(SHAPE[s] for s in t.shapes)} videos, this one is {SHAPE[p['shape']]}")
    if t.language and p["language"] and p["language"] != t.language:
        out.append(f"it takes {LANGUAGE[t.language]}, this video is in {LANGUAGE[p['language']]}")
    if t.longest and p["seconds"] > t.longest + 0.5:
        out.append(f"it takes videos up to {_length(t.longest)}, this one is {_length(p['seconds'])}")
    return out


def fit(project, video: Path | None = None) -> dict[str, dict]:
    """For every account with a rule: why the video does not fit, and whether the rule names the video's channel (its home)."""
    known = rules()
    if not known:
        return {}
    p = piece(project, video)
    return {i: {"reasons": reasons(t, p), "home": bool(p["channel"]) and p["channel"] in t.channels} for i, t in known.items()}

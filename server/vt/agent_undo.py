"""Undo what an assistant changed while the editor was closed (W14.3's other half).

The editor's own undo history holds an assistant's change only when the editor was open to see it. So every project tool call through the MCP
server (Claude Code, Codex) first notes the plan as it was when that assistant's session began: one note per project, kept while the same
assistant keeps working (calls less than SESSION apart), replaced when a new session starts. When the editor opens and the plan differs from
the note, it offers to put the video back as it was before that session, or to keep the changes.
"""
from __future__ import annotations

import time
from typing import Optional

from .project import Project
from .schema import ScenesFile
from .util import read_json, write_json

NOTE = "agent_change.json"
SESSION = 30 * 60


def note_before(p: Project, who: str, tool: str, now: Optional[float] = None) -> None:
    now = time.time() if now is None else now
    note = read_json(p.dir / NOTE, None)
    if note and note.get("by") == who and now - float(note.get("last", 0)) < SESSION:
        note["last"] = now
        if tool not in note["tools"]:
            note["tools"] = (note["tools"] + [tool])[-12:]
        write_json(p.dir / NOTE, note)
        return
    sf = p.scenes()
    if sf is None:
        return
    write_json(p.dir / NOTE, {"by": who, "at": now, "last": now, "tools": [tool], "plan": sf.model_dump(exclude_none=True)})


def pending(p: Project) -> Optional[dict]:
    """What the assistant's session changed, when the plan is no longer what it was before it; None otherwise."""
    from .script.chat import changed_plan_scenes

    note = read_json(p.dir / NOTE, None)
    cur = p.scenes()
    if not note or cur is None or cur.model_dump(exclude_none=True) == note.get("plan"):
        return None
    try:
        before = ScenesFile.model_validate(note["plan"])
    except Exception:                                          # noqa: BLE001  a note from an older plan format: nothing to offer
        return None
    changed, removed = changed_plan_scenes(before, cur)
    if not changed and not removed:
        return None
    return {"by": note["by"], "at": note["at"], "last": note["last"], "tools": note["tools"], "changed": changed, "removed": removed}


def plan_before(p: Project) -> Optional[ScenesFile]:
    note = read_json(p.dir / NOTE, None)
    return ScenesFile.model_validate(note["plan"]) if note and note.get("plan") else None


def forget(p: Project) -> None:
    (p.dir / NOTE).unlink(missing_ok=True)

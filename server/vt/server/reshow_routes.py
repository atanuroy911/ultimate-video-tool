"""Show as: the other ways a scene can be shown, and re-showing it one of those ways (Studio API)."""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from .. import planning, scene_ops
from ..schema import ScenesFile
from .core import edit_scenes, proj

router = APIRouter()


_director_args = planning.director_args


@router.get("/api/projects/{pid}/scenes/{sid}/shows")
def scene_options(pid: str, sid: str) -> list[dict]:
    from ..director.plan import options_for_scene

    p = proj(pid)
    sf = p.scenes()
    sc = next((s for s in (sf.scenes if sf else []) if s.id == sid), None)
    if not sc:
        raise HTTPException(404, "no such scene")
    return options_for_scene(p.transcript(), p.beats(), sc, **_director_args(p))


class ReshowBody(BaseModel):
    archetype: str
    media: Optional[str] = None       # a media-bin item to use in this scene (for the picture types)


@router.post("/api/projects/{pid}/scenes/{sid}/reshow")
def scene_reshow(pid: str, sid: str, body: ReshowBody) -> dict:
    """Show the same sentences as another kind of scene (chart, steps, cartoon...). Undoable like every edit."""
    from ..director.contrast import decide_for_media
    from ..director.plan import reshow

    p = proj(pid)
    meta = p.meta()

    def fn(sf: ScenesFile) -> ScenesFile:
        sc = next((s for s in sf.scenes if s.id == sid), None)
        if not sc:
            raise scene_ops.OpError(f"scene '{sid}' not found")
        try:
            new = reshow(p.transcript(), p.beats(), sc, body.archetype, aspect=meta.aspect, scrim_fn=lambda m, a, l, t0, t1: decide_for_media(p, m, a, l, t0, t1), media_id=body.media, **_director_args(p))
        except ValueError as e:
            raise scene_ops.OpError(str(e))
        return sf.model_copy(update={"scenes": [new if s.id == sid else s for s in sf.scenes]})

    sf = edit_scenes(p, fn)
    return {"plan": sf.model_dump(exclude_none=True)}

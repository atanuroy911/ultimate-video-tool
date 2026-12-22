"""Layers (extra tracks) and sounds on the timeline (Studio API)."""
from __future__ import annotations

import threading
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ..project import Project
from .core import changed, compose_all_now, jobs, proj

router = APIRouter()


def _layers_view(p: Project) -> dict:
    from .. import layers as L

    cuts = p.cuts()
    duration = cuts.output_duration if cuts else 0.0
    doc = L.load(p)
    behind: dict[str, str] = {}
    if any(c.get("behind") for c in doc["clips"]):
        from .. import person_front as PF

        data = PF.composed(p)
        behind = PF.states(p, data) if data else {}
    return {"doc": doc, "duration": duration, "behind": behind, **L.history(p)}


_TRIED: dict[str, list] = {}                     # what the last run was asked for: reading the layers never starts the same work twice (it may have failed)


def _cut_out_people(pid: str, again: bool = True) -> None:
    """A layer was put behind the person in a picture: cut that person out in the background, then show it."""
    from .. import person_front as PF

    p = proj(pid)
    asked = PF.missing(p)[1]
    if not asked or (not again and _TRIED.get(pid) == asked):
        return
    _TRIED[pid] = asked

    def work(cb):
        q = proj(pid)
        made = 0
        for _ in range(4):                                             # the layer may be moved while this runs: go on until nothing is missing
            data, todo = PF.missing(q)
            if not todo:
                break
            made += PF.make(q, data, todo, lambda f, m: cb("cutout", f, m))
            compose_all_now(q)
            changed(pid)
        return {"made": made}
    jobs.submit("person_front", pid, "Put it behind the person", work, when_busy="reuse")


class LayersBody(BaseModel):
    doc: dict[str, Any]


_LAYER_LOCKS: dict[str, "threading.Lock"] = {}


@router.get("/api/projects/{pid}/layers")
def get_layers(pid: str) -> dict:
    view = _layers_view(proj(pid))
    if "waiting" in view["behind"].values():                             # an assistant can have put it there without the editor
        _cut_out_people(pid, again=False)
    return view


@router.put("/api/projects/{pid}/layers")
def put_layers(pid: str, body: LayersBody) -> dict:
    """Save the whole layers document (tracks and clips). Refused with every problem listed when it is not valid; one step of history is kept."""
    from .. import layers as L

    p = proj(pid)
    view = _layers_view(p)
    if not view["duration"]:
        raise HTTPException(409, "process the audio first")
    clean, errors = L.validate(L.bring_sounds(p, body.doc), view["duration"], L.media_kinds(p))
    if errors:
        raise HTTPException(422, {"errors": errors[:12]})
    with _LAYER_LOCKS.setdefault(pid, threading.Lock()):
        L.save(p, clean)
    compose_all_now(p)
    changed(pid)
    _cut_out_people(pid)
    return _layers_view(p)


@router.post("/api/projects/{pid}/layers/{what}")
def layers_history(pid: str, what: str) -> dict:
    from .. import layers as L

    if what not in ("undo", "redo"):
        raise HTTPException(404)
    p = proj(pid)
    with _LAYER_LOCKS.setdefault(pid, threading.Lock()):
        doc = L.step(p, what)
    if doc is None:
        raise HTTPException(409, f"nothing to {what}")
    compose_all_now(p)
    changed(pid)
    _cut_out_people(pid)
    return _layers_view(p)

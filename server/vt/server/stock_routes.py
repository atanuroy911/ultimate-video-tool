"""Stock pictures and clips from the person's own Pexels / Pixabay keys (Studio API, optional)."""
from __future__ import annotations

from typing import Any, Optional

from fastapi import APIRouter, HTTPException
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel

from .core import changed, media_view, proj

router = APIRouter()


@router.get("/api/stock/status")
def stock_status() -> dict:
    from ..director import stock

    return stock.status()                                   # which providers have a key; the keys themselves are never sent to the browser


@router.get("/api/projects/{pid}/stock/search")
async def stock_search(pid: str, q: str, kind: str = "image", provider: Optional[str] = None) -> list[dict]:
    from ..director import stock

    p = proj(pid)
    if kind not in ("image", "video", "clipart"):
        raise HTTPException(400, "kind must be image, video or clipart")
    try:
        return await run_in_threadpool(stock.search, q, kind=kind, aspect=p.meta().aspect, provider=provider)
    except stock.StockError as e:
        raise HTTPException(502, str(e))


@router.get("/api/projects/{pid}/stock/suggest")
def stock_suggest(pid: str) -> list[str]:
    from ..director import stock

    return stock.suggest(proj(pid))


class StockAdd(BaseModel):
    item: dict[str, Any]
    caption: str = ""


@router.post("/api/projects/{pid}/stock/add")
async def stock_add(pid: str, body: StockAdd) -> dict:
    from ..director import stock

    p = proj(pid)
    try:
        item = await run_in_threadpool(stock.add_to_project, p, body.item, body.caption)
    except stock.StockError as e:
        raise HTTPException(502, str(e))
    changed(p.id)
    return media_view(p, item)

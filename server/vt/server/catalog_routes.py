"""The free media catalogue (assets/media_catalog.json): searching it and making a video from it (Studio API)."""
from __future__ import annotations

import subprocess
import tempfile
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException

from ..project import Project
from . import autopilot
from .new_project_routes import _set_kind
from .core import changed, jobs, proj

router = APIRouter()


@router.get("/api/catalog")
def get_catalog(kind: str = "", role: str = "") -> dict:
    from ..director import catalog as CT

    es = CT.load()
    return {"entries": [CT.public(e) for e in es if (not kind or e["kind"] == kind) and (not role or e.get("role") == role)], "summary": CT.summary(es)}


@router.post("/api/catalog/refresh")
def refresh_catalog(discover: bool = True) -> dict:
    """Look for new free media and re-check every entry (downloads and decodes each one). Runs as a job."""
    from ..director import catalog as CT

    def work(cb):
        es = CT.refresh(lambda m: cb("catalog", 0.5, m), discover=discover)
        return CT.summary(es)
    return jobs.submit("catalog", None, "Update the free media catalogue", work, when_busy="reuse").public()


@router.post("/api/catalog/{eid}/check")
def check_catalog_entry(eid: str) -> dict:
    from ..director import catalog as CT

    try:
        e = CT.find(eid)
    except CT.CatalogError as ex:
        raise HTTPException(404, {"errors": [str(ex)]})
    new = CT.validate(e)
    CT.save([new if x["id"] == eid else x for x in CT.load()])
    return CT.public(new)


@router.post("/api/projects/{pid}/catalog/{eid}/add")
def add_catalog_media(pid: str, eid: str) -> dict:
    """Put a free clip or picture into the project's media bin (source, licence and credit are kept)."""
    from ..director import catalog as CT

    p = proj(pid)
    try:
        item = CT.install_media(p, eid)
    except CT.CatalogError as ex:
        raise HTTPException(502 if "download" in str(ex) else 422, {"errors": [str(ex)]})
    except Exception as ex:                                          # a file the media code cannot use
        raise HTTPException(422, {"errors": [f"The file could not be used: {str(ex)[:160]}"]})
    changed(pid)
    return {"id": item.id, "kind": item.kind}


@router.post("/api/catalog/{eid}/music")
def install_catalog_music(eid: str) -> dict:
    """Download a free track into your music folder: it then appears in the Export music list (with its credit)."""
    from ..director import catalog as CT

    try:
        return {"music": CT.install_music(eid)}
    except CT.CatalogError as ex:
        raise HTTPException(502 if "download" in str(ex) else 422, {"errors": [str(ex)]})


@router.post("/api/catalog/{eid}/project")
def project_from_catalog(eid: str, body: dict[str, Any] = {}) -> dict:
    """Make a video from a free speech recording (a quick way to try the app). Returns the download job."""
    from .. import ingest
    from ..director import catalog as CT

    try:
        e = CT.find(eid)
    except CT.CatalogError as ex:
        raise HTTPException(404, {"errors": [str(ex)]})
    if e["kind"] != "audio" or e.get("status") != "ok":
        raise HTTPException(422, {"errors": ["Choose a working audio entry."]})

    seconds = max(15, min(180, int(body.get("seconds", 75))))

    def work(cb):
        import subprocess
        import tempfile

        from ..director import catalog as CT2
        from ..util import find_tool

        with tempfile.TemporaryDirectory(prefix="vt-tmp-") as d:
            raw, cut = Path(d) / "full.mp3", Path(d) / "sample.wav"
            cb("download", 0.05, "Downloading the sample")
            try:
                CT2.download(e["url"], raw, CT2.MAX_MB["audio"])
            except CT2.CatalogError as ex:
                raise RuntimeError(f"Could not download the sample: {ex}")
            info = CT2.ffprobe(raw)
            start = 25 if info["duration"] > seconds + 60 else 0            # skip a spoken intro ("This is a LibriVox recording...")
            cb("download", 0.6, f"Cutting {seconds} seconds")
            subprocess.run([find_tool("ffmpeg"), "-y", "-v", "error", "-ss", str(start), "-t", str(seconds), "-i", str(raw), "-ac", "1", "-ar", "16000", str(cut)], check=True)
            p = Project.create(body.get("title") or e["title"][:60], cut, language=body.get("language", "en"), aspect=body.get("aspect", "9:16"))
        _set_kind(p, body.get("kind", "explainer"))
        p.update_meta(origin={"url": e["page_url"], "title": e["title"], "uploader": e["creator"], "license": e["licence"], "subtitles": "none"})
        autopilot.start_pipeline(p, None, False)
        changed(p.id)
        return {"project": p.id}
    return jobs.submit("import", None, "Download the sample", work).public()

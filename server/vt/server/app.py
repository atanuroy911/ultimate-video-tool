"""Studio backend: REST + WebSocket on localhost. Run with `vt studio`.

This file makes the app: middleware, error handlers, start-up, the WebSocket, project files under /media, and the routers in their order.
The routes live in the *_routes.py modules beside it; what they share (hub, jobs, project helpers) is in core.py; the pipeline job and the
autopilot are in autopilot.py. The first matching route wins, so the routers are included in the order their routes were registered when
they all lived in this file, and the catch-all /api 404 comes after all of them."""
from __future__ import annotations

import asyncio
import json
import logging
import mimetypes
import time
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from .. import footprint, paths
from ..project import Project
from . import (ai_routes, catalog_routes, channel_routes, comfy_routes, context_routes, decisions_routes, direction_routes, effects_routes, engines_routes, export_routes,
               gen_routes, hub_routes, insight_routes, jobs_routes, layers_routes, llm_routes, log_routes, media_routes, meta_routes,
               modules_routes, music_routes, new_project_routes, overdub_routes, plan_routes, projects_routes, reel_routes, requests_routes, results_routes,
               reshow_routes, review_routes, scenes_routes, script_review_routes, settings_routes, setup_routes, shorts_routes, shot_routes,
               social_routes, sounds_routes, stock_routes, story_routes, system_routes, theme_routes, thumbs_routes, transcript_routes, uploads,
               voice_track_routes, voices_routes)
from . import serve
from .autopilot import autopilot_finish, start_pipeline, watch_and_revise  # noqa: F401  (re-exported for older callers)
from .core import (ID_RE, change_event, changed, compose_all_now, hub, jobs, proj, project_summary,  # noqa: F401  (re-exported)
                   scene_hashes)
from .jobs import JobBusy, ServerRestarting

log = logging.getLogger(__name__)
app = FastAPI(title="Video Tool Studio", docs_url="/api/docs", openapi_url="/api/openapi.json")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
                   allow_methods=["*"], allow_headers=["*"])
app.add_middleware(serve.Guard)            # a token on every /api, /ws and /media request from another computer (serve.py)
paths.PROJECTS.mkdir(parents=True, exist_ok=True)


app.state.jobs = jobs
app.state.hub = hub


@app.exception_handler(ServerRestarting)
async def server_restarting(request: Request, error: ServerRestarting):
    return JSONResponse(status_code=503,content={"detail":{"errors":[str(error)]}})


@app.on_event("startup")
async def _startup() -> None:
    hub.loop = asyncio.get_running_loop()
    jobs.recover()
    app.state.jobs = jobs
    app.state.hub = hub
    from ..social.core import start_worker
    start_worker()
    asyncio.create_task(_watch_files())
    asyncio.create_task(_get_ready())


async def _get_ready() -> None:
    """The two long lists nearly every page asks for are made once, in a quiet moment after the start: the first person to open Look does not wait for them."""
    await asyncio.sleep(1.5)
    await asyncio.to_thread(footprint.clear_old_temp)
    for make in (theme_routes.api_themes, meta_routes.catalogue):
        try:
            await asyncio.to_thread(make)
        except Exception:                                            # whoever asks for it gets the reason
            pass


async def _watch_files() -> None:
    """Tell the browser when something outside it (Claude via MCP, the CLI) changed a project."""
    seen: dict[str, tuple] = {}
    scene_state: dict[str, dict] = {}
    while True:
        try:
            for p in Project.list_all():
                sig = (
                    (p.scenes_path.stat().st_mtime if p.scenes_path.exists() else 0),
                    (p.meta_path.stat().st_mtime if p.meta_path.exists() else 0),
                    ((p.dir / "plan_doc.json").stat().st_mtime if (p.dir / "plan_doc.json").exists() else 0),
                    tuple(sorted((f.name, f.stat().st_mtime) for f in p.requests_dir.glob("*.json"))) if p.requests_dir.exists() else (),
                )
                if p.id not in seen:
                    scene_state[p.id] = scene_hashes(p)
                if p.id in seen and seen[p.id] != sig:
                    hub.emit(change_event(p, scene_state))
                seen[p.id] = sig
        except Exception:
            pass
        await asyncio.sleep(1.0)


@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket) -> None:
    from .. import directors
    from .serve import is_local, named_device

    await ws.accept()
    hub.clients.add(ws)
    device_id = named_device(ws.scope) or ("local-app" if is_local(ws.scope) else "")      # a browser tab names no device: it watches, and cannot become a director
    device_name = "This computer"
    send_to_device = lambda m, sock=ws: hub.send(sock, m)
    try:
        await ws.send_text(json.dumps({"type": "hello", "boot": directors.BOOT, "jobs": [j.public() for j in jobs.snapshot()]}))
        while True:
            try:
                msg = json.loads(await ws.receive_text())
            except (ValueError, TypeError):
                continue
            if not isinstance(msg, dict) or not device_id:
                continue
            if msg.get("type") in ("director", "director_announce") and msg.get("director") in ('claude','codex'):
                directors.broker.connect(device_id, str(msg.get('device_name') or device_name)[:100], version=str(msg.get("version", ""))[:80],
                                         logged_in=bool(msg.get("logged_in")), send=send_to_device, assistant=msg['director'])
                hub.emit({"type": "directors_changed"})
            elif msg.get("type") == "director_done":
                directors.broker.finish(str(msg.get("request", "")), ok=bool(msg.get("ok")), error=str(msg.get("error", "")), device_id=device_id,
                                        detail={"result": msg.get("result"), "error_kind": str(msg.get("error_kind", ""))[:20], "model": str(msg.get("model", ""))[:80]})
            elif msg.get("type") == "ask_done":
                directors.broker.finish(str(msg.get("request", "")), ok=bool(msg.get("ok")), error=str(msg.get("error", "")), device_id=device_id,
                                        detail={"text": str(msg.get("text", ""))[:directors.MAX_ANSWER], "error_kind": str(msg.get("error_kind", ""))[:20],
                                                "models": [str(x)[:80] for x in (msg.get("models") or [])[:6]]})
            elif msg.get("type") == "director_log":
                hub.emit({"type": "director_log", "project": str(msg.get("project", "")), "message": str(msg.get("message", ""))[:500]})
    except WebSocketDisconnect:
        pass
    finally:
        hub.clients.discard(ws)
        if device_id:
            directors.broker.disconnect(device_id, send_to_device)
            hub.emit({"type": "directors_changed"})


@app.exception_handler(JobBusy)
async def job_busy(_, e: JobBusy):
    return JSONResponse(status_code=409, content={"detail": {"errors": [f"{e.job.label} is already running. Wait for it to finish (or cancel it) before starting another."]}})


# ------------------------------------------------------------------ the routes, in order
# 1. the Studio's own routes
for module in (meta_routes, settings_routes, reshow_routes, media_routes, stock_routes, llm_routes, ai_routes, new_project_routes,
               decisions_routes, projects_routes, jobs_routes, transcript_routes, catalog_routes, voice_track_routes, scenes_routes,
               requests_routes, thumbs_routes, layers_routes, overdub_routes, context_routes, voices_routes, sounds_routes, export_routes,
               theme_routes, music_routes, channel_routes, effects_routes, results_routes):
    app.include_router(module.router)


# 2. project files and the bundled assets
@app.get("/media/{path:path}")
def media(path: str, request: Request):
    """Project files for the Studio (preview iframes, audio, thumbnails, exports). Resolved per request, traversal-safe."""
    root = paths.PROJECTS.resolve()
    f = (root / path).resolve()
    if root not in f.parents:
        raise HTTPException(404)
    parts = path.split("/")
    if not f.exists() and len(parts) == 4 and parts[1] == "composition" and parts[3] == "index.html":
        p = Project(parts[0]) if ID_RE.match(parts[0]) and (root / parts[0]).is_dir() else None
        if p and p.scenes() and p.transcript_path.exists():          # planned but never composed (e.g. a project built by script): make the preview now
            try:
                compose_all_now(p)
            except Exception:                                        # the preview then just is not there; the error is shown by the page, not raised here
                pass
    for attempt in range(6):                       # a plan edit rewrites the preview files; for an instant the name can be missing or locked (Windows replace)
        try:
            size = f.stat().st_size                    # raises when the file is missing (a streamed response would only fail later)
            streamed = f.suffix.lower() in (".mp3", ".m4a", ".wav", ".ogg", ".mp4", ".webm", ".mov") or "range" in request.headers   # audio and video need Range requests (seeking)
            if not streamed and size < 4_000_000:       # small files are sent from memory, so a rewrite in between cannot make the length wrong
                data = f.read_bytes()
                return Response(data, media_type=mimetypes.guess_type(f.name)[0] or "application/octet-stream", headers={"Cache-Control": "no-cache"})
            return FileResponse(f, headers={"Cache-Control": "no-cache"})
        except FileNotFoundError:
            if attempt:                            # missing twice in a row: it really is not there (optional files are asked for often, so do not make the page wait)
                break
            time.sleep(0.04)
        except PermissionError:
            time.sleep(0.05 * (attempt + 1))
    raise HTTPException(404)


paths.USER_MUSIC.mkdir(parents=True, exist_ok=True)
app.mount("/bundled/music/user", StaticFiles(directory=str(paths.USER_MUSIC)), name="user-music")
app.mount("/bundled", StaticFiles(directory=str(paths.ASSETS)), name="bundled")

# 3. the feature routers added since (shorts, social, ComfyUI, modules, engines, review, set-up, hub, plan, script review, story, code-native
#    shots C2, scene pictures G1, insight O7, reels and hooks, direction), the server's address and engine contract, uploads that survive a
#    dropped connection, live system numbers
for router in (shorts_routes.router, social_routes.router, comfy_routes.router, modules_routes.router, log_routes.router, engines_routes.router,
               review_routes.router, setup_routes.router, hub_routes.router, plan_routes.router, script_review_routes.router, story_routes.router,
               shot_routes.router, gen_routes.router, insight_routes.router, reel_routes.router, direction_routes.router, reel_routes.hook_router,
               serve.router):
    app.include_router(router)
serve.install_mcp(app)                     # the MCP tools at /mcp for assistants on other computers
for router in (uploads.router, system_routes.router):
    app.include_router(router)


def all_routes(routes=None):
    """Every route in the order a request is matched, including those inside included routers (FastAPI lists an included router as one
    entry in app.routes). For the route table test, the facts counter and the capability audit."""
    for r in app.routes if routes is None else routes:
        if hasattr(r, "original_router"):
            yield from all_routes(r.original_router.routes)
        else:
            yield r


@app.api_route("/api/{rest:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"], include_in_schema=False)
def unknown_api(rest: str):
    """Registered after every real route: an endpoint this server does not have is a 404 with a clear message, for every method
    (it used to fall into the page's GET-only catch-all and answer 405 Method Not Allowed)."""
    raise HTTPException(404, {"errors": [f"This Studio server has no '/api/{rest}'. If you just updated the app, restart the Studio (close it and run `vt studio` again)."]})


@app.get("/")
def server_home():
    """Server management only. The editor is independently installed on the client."""
    return FileResponse(Path(__file__).with_name('management.html'))


@app.get('/management.js')
def server_management_script():
    return FileResponse(Path(__file__).with_name('management.js'), media_type='text/javascript')


@app.get('/page-theme.js')
def server_page_theme_script():
    return FileResponse(Path(__file__).with_name('page-theme.js'), media_type='text/javascript')


@app.get('/gpu-choice.js')
def server_gpu_choice_script():
    return FileResponse(Path(__file__).with_name('gpu-choice.js'), media_type='text/javascript')


@app.get('/manage')
def server_engine_management():
    return FileResponse(Path(__file__).with_name('engine-management.html'), headers={'Content-Security-Policy': "frame-ancestors 'self' file: http://127.0.0.1:* http://localhost:*"})


@app.get('/manage.js')
def server_engine_management_script():
    return FileResponse(Path(__file__).with_name('engine-management.js'), media_type='text/javascript')

"""Style films: one narration, every ready style, portrait and landscape, made on this PC through the real pipeline with the full local models
(Kokoro voice, speech recognition, FLUX.2 Klein pictures and Wan clips in ComfyUI, Claude on this PC as the director through the real helper).

    python scripts/lab/style_films.py helper                       # start the helper against the local server; prints the director id
    python scripts/lab/style_films.py make [style ...]             # make + export 9:16 and 16:9 for each style (default: every ready style)
    python scripts/lab/style_films.py set [row ...]                # a mixed set: other scripts, shapes and languages (SET below)
    python scripts/lab/style_films.py sheets <name>                # contact sheets again for one made film
    python scripts/lab/style_films.py finish <style> <project>     # render the missing format and write the sheets for a made project

Server: http://127.0.0.1:8791 (VT_LAB_URL), a dev server with its own data (VT_DATA, VT_PROJECTS; VT_LOCAL_MCP=1).
Out: %LOCALAPPDATA%/UltimateVideoToolDev/films/<round>/ (VT_LAB_OUT): <style>-<9x16|16x9>.mp4, .sheet.png (16 frames), .hook.png (first 3 s),
.json (plan, timings, retention card). The judging is done by watching those, like an editor; the numbers only point at where to look.
Nothing is mocked; nothing runs on the GPU server.
"""
from __future__ import annotations

import json
import os
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path

import httpx

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts"))
from video_lab import duration, loudness, strip, wait_idle, wait_job  # noqa: E402

API = os.environ.get("VT_LAB_URL", "http://127.0.0.1:8791")
FILMS = Path(os.environ.get("LOCALAPPDATA") or Path.home()) / "UltimateVideoToolDev" / "films"
OUT = Path(os.environ.get("VT_LAB_OUT", FILMS / "round-01"))
HELPER = Path(os.environ.get("VT_LAB_HELPER", FILMS / "helper"))

# About 60 seconds spoken. One script every style can carry: a hook, a myth to wipe away, numbers with a named source, a turn, three habits.
NARRATION = (
    "Your phone battery is not dying of old age. It is dying of your habits. "
    "Here is the myth most people still believe: let the battery drain to zero before you charge it. "
    "That rule came from old nickel batteries. Your phone runs on lithium ion, and for lithium ion, a deep drain is stress, not care. "
    "What really wears it out is two things: heat, and sitting at a full charge. "
    "Battery University's tests show how much it matters. A cell charged all the way to the top lasts about three hundred to five hundred full cycles. "
    "Stop a little short of full, and the same cell lasts six hundred to a thousand. Roughly double. "
    "Heat makes everything worse. A battery charging in a hot car wears out far faster than one charging on a cool desk. "
    "So, three habits. Keep it between twenty and eighty percent when you can. Turn on the charging limit in your settings; most new phones have one. "
    "And never charge it under a pillow. "
    "Same phone. Twice the life."
)

# style id -> (video kind, theme). The eight kinds let the director pick the look; the film styles set theirs.
STYLES = {
    "explainer": ("explainer", "auto"), "infographic": ("infographic", "auto"), "mixed": ("mixed", "auto"), "stick": ("stick", "auto"),
    "cartoon": ("cartoon", "auto"), "story": ("story", "auto"), "reel": ("reel", "auto"), "emoji": ("emoji", "auto"),
    "chalkboard": ("explainer", "style-chalkboard"), "caption-news": ("mixed", "style-caption-news"), "dataviz": ("infographic", "style-dataviz"), "glass-product": ("explainer", "style-glass-product"), "kino-montage": ("mixed", "style-kino-montage"), "ink-wash": ("reel", "style-ink-wash"), "cel-anime-80s": ("reel", "style-cel-anime-80s"),
}
ASPECTS = ("9:16", "16:9")
# row -> (script in scripts/lab/matrix, kind, theme, use case, shape, language, voice engine, voice)
SET = {
    "story-lighthouse": ("lighthouse-cat-en", "story", "auto", "story", "9:16", "en", "kokoro", "bf_emma"),
    "infographic-ev": ("ev-vs-petrol-en", "infographic", "auto", "education", "16:9", "en", "kokoro", "am_michael"),
    "explainer-bn": ("digital-payment-bn", "explainer", "auto", "education", "9:16", "bn", "edge", "bn-BD-NabanitaNeural"),
    "proof-sum": ("sum-proof-en", "explainer", "style-worked-proof", "education", "16:9", "en", "kokoro", "am_michael"),
    "map-tea": ("tea-route-map-en", "mixed", "style-map-story", "education", "9:16", "en", "kokoro", "bm_george"),
}


def api() -> httpx.Client:
    return httpx.Client(base_url=API, timeout=120)


def helper_ask(method: str, route: str, body: dict | None = None) -> dict | None:
    try:
        run = json.loads((HELPER / "helper-run.json").read_text(encoding="utf-8"))
        return httpx.request(method, f"http://127.0.0.1:{run['port']}{route}", headers={"Authorization": f"Bearer {run['key']}"}, json=body, timeout=5).json()
    except (OSError, ValueError, KeyError, httpx.HTTPError):
        return None


def director_id() -> str:
    try:
        device = json.loads((HELPER / "device.json").read_text(encoding="utf-8"))["id"]
    except (OSError, ValueError, KeyError):
        return ""
    ready = [d["id"] for d in api().get("/api/directors").json()["directors"] if d.get("device") == device and d["available"] and d["id"].startswith("claude")]
    return ready[0] if ready else ""


def helper() -> str:
    """The real helper program (client/desktop/helper.js) under plain Node, in its own folder, connected to the local server."""
    HELPER.mkdir(parents=True, exist_ok=True)
    if helper_ask("GET", "/status") is None:
        env = {**os.environ, "VT_HELPER_HOME": str(HELPER), "VT_HELPER_NAME": f"{socket.gethostname()} (style films)"}
        flags = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP if os.name == "nt" else 0
        subprocess.Popen([shutil.which("node"), str(REPO / "client/desktop/helper.js")], env=env, cwd=str(HELPER), stdin=subprocess.DEVNULL,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=flags)
        for _ in range(60):
            if helper_ask("GET", "/status") is not None:
                break
            time.sleep(0.25)
        else:
            raise SystemExit(f"the helper did not start; see {HELPER / 'helper.log'}")
    helper_ask("POST", "/servers", {"server": API})
    for _ in range(60):
        if director_id():
            break
        time.sleep(1)
    d = director_id()
    print(d or f"no ready Claude director; see {HELPER / 'helper.log'}")
    return d


def sheets(video: Path) -> None:
    d = duration(video)
    strip(video, video.with_suffix(".sheet.png"), [d * (i + 0.5) / 16 for i in range(16)], 480)
    strip(video, video.with_suffix(".hook.png"), [0.0, 0.4, 0.8, 1.2, 1.6, 2.0, 2.5, 3.0], 640)


def make(style: str, director: str) -> None:
    script, usecase, aspects, language, engine, voice = NARRATION, "education", ASPECTS, "en", "kokoro", "am_michael"
    if style in SET:
        file, kind, theme, usecase, aspect, language, engine, voice = SET[style]
        script, aspects = (Path(__file__).parent / "matrix" / f"{file}.txt").read_text(encoding="utf-8").strip(), (aspect,)
    else:
        kind, theme = STYLES[style]
    c = api()
    t0 = time.time()
    r = c.post("/api/projects/from-script", json={"title": style if style in SET else f"Battery habits ({style})", "script": script, "language": language, "engine": engine,
                                                  "voice": voice, "aspect": aspects[0], "theme": theme, "kind": kind, "usecase": usecase,
                                                  "options": {"director": director, "plan_review": "never"}})
    r.raise_for_status()
    body = r.json()
    pid = body["project"]["id"]
    print(f"{style}: project {pid}", flush=True)
    if body.get("job"):
        wait_job(c, body["job"]["id"], f"{style}: make", 5400)
    wait_idle(c, pid, 5400)
    made = time.time() - t0
    finish(c, style, pid, kind, theme, director, made, t0, aspects)


def newest(files: list[dict], tag: str) -> Path | None:
    got = sorted((x for x in files if f"-{tag}-" in x["name"]), key=lambda x: x["name"])
    return Path(got[-1]["path"]) if got else None


def finish(c: httpx.Client, style: str, pid: str, kind: str, theme: str, director: str, made: float = 0, t0: float = 0, aspects: tuple = ASPECTS) -> None:
    """Render what the autopilot did not (it exports the project's own format), then copy, sheet and describe both formats."""
    t0 = t0 or time.time()
    missing = [a for a in aspects if not newest(c.get(f"/api/projects/{pid}/exports").json(), a.replace(":", "x"))]
    if missing:
        j = c.post(f"/api/projects/{pid}/export", json={"aspects": missing, "quality": "delivery", "gpu": True, "music": "project", "captions": True})
        if j.status_code >= 400:
            raise RuntimeError(f"export: {j.status_code} {j.text[:300]}")
        wait_job(c, j.json()["id"], f"{style}: render", 5400)
    files = c.get(f"/api/projects/{pid}/exports").json()
    row = {"style": style, "kind": kind, "theme": theme, "project": pid, "director": director, "make_s": round(made), "render_s": round(time.time() - t0 - made), "files": {}}
    for aspect in aspects:
        tag = aspect.replace(":", "x")
        f = newest(files, tag)
        if not f:
            row["files"][aspect] = "missing"
            continue
        note = f.parent.parent / "ai_notice.json"                        # another AI took over (a usage limit): the film says nothing about this director
        if note.exists():
            row["took_over"] = json.loads(note.read_text(encoding="utf-8")).get("message", "")
        dest = OUT / f"{style}-{tag}.mp4"
        shutil.copyfile(f, dest)
        sheets(dest)
        card = f.with_suffix(".retention.json")
        row["files"][aspect] = {"duration": round(duration(dest), 1), **loudness(dest),
                                "retention": json.loads(card.read_text(encoding="utf-8")) if card.exists() else None}
    row["plan"] = [{k: s.get(k) for k in ("id", "start", "end", "say", "archetype", "theme")} for s in c.get(f"/api/projects/{pid}/scenes").json().get("scenes", [])]
    (OUT / f"{style}.json").write_text(json.dumps(row, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"{style}: done in {row['make_s']} s + {row['render_s']} s render{'  NOT THIS DIRECTOR: ' + row['took_over'] if row.get('took_over') else ''}", flush=True)


def main() -> int:
    cmd, args = (sys.argv[1] if len(sys.argv) > 1 else "make"), sys.argv[2:]
    OUT.mkdir(parents=True, exist_ok=True)
    if cmd == "helper":
        return 0 if helper() else 1
    if cmd == "finish":                       # finish <style> <project>: a film whose making finished but whose rest did not
        kind, theme = SET[args[0]][1:3] if args[0] in SET else STYLES[args[0]]
        finish(api(), args[0], args[1], kind, theme, director_id(), aspects=(SET[args[0]][4],) if args[0] in SET else ASPECTS)
        return 0
    if cmd == "sheets":
        for a in ASPECTS:
            v = OUT / f"{args[0]}-{a.replace(':', 'x')}.mp4"
            if v.exists():
                sheets(v)
        return 0
    director = helper()
    if not director:
        return 1
    for style in args or list(SET if cmd == "set" else STYLES):
        try:
            make(style, director)
        except Exception as e:                                                          # noqa: BLE001  (one style failing must not stop the rest)
            print(f"{style}: FAILED {e}", flush=True)
            (OUT / f"{style}.error.txt").write_text(str(e), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

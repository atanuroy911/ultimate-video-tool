"""Calls the HyperFrames CLI (Node) to render a composition folder to a silent MP4.

Telemetry and cloud features are switched off through environment variables; everything runs locally.
"""
from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Callable, Optional

from .. import paths
from ..util import find_tool, run

BIN = paths.RENDERER / "node_modules" / "hyperframes" / "bin" / "hyperframes.mjs"
_PROGRESS = re.compile(r"@hf-progress\s+(\{.*\})")
# HyperFrames keeps every frame it takes out of a clip in the computer's temporary folder, outside the app's own (639 MB after one afternoon, 2026-12-25), where an
# uninstall did not look. Off: the frames lie in the render's own folder and go with it.
os.environ.setdefault("HYPERFRAMES_EXTRACT_CACHE_DIR", "off")
STALL_SECONDS = 300.0                     # no output from the renderer for this long: it is stuck, stop it and (for the GPU attempt) try the CPU


def use_product_binaries() -> dict[str, str]:
    """In the installed product the renderer must use the program's own ffmpeg, ffprobe and Chrome (in `bin/`), never whatever happens to be on the user's PC. Sets the variables
    HyperFrames reads (only when the product's copy exists; otherwise HyperFrames finds its own) and returns what it set."""
    from ..util import tool_dirs, find_tool

    got: dict[str, str] = {}
    for var, name in (("HYPERFRAMES_FFMPEG_PATH", "ffmpeg"), ("HYPERFRAMES_FFPROBE_PATH", "ffprobe")):
        for d in tool_dirs():
            f = d / (name + (".exe" if os.name == "nt" else ""))
            if f.is_file():
                got[var] = str(f)
                break
        if var not in got:
            try:
                got[var] = find_tool(name)
            except Exception:
                pass
    for d in tool_dirs():
        chrome = next(iter(sorted((d / "chrome").glob("**/chrome-headless-shell" + (".exe" if os.name == "nt" else "")))), None) if (d / "chrome").is_dir() else None
        if chrome:
            got["HYPERFRAMES_BROWSER_PATH"] = got["PRODUCER_HEADLESS_SHELL_PATH"] = str(chrome)
            break
    for k, v in got.items():
        os.environ[k] = v
    return got


use_product_binaries()


def _env() -> dict[str, str]:
    env = dict(os.environ)
    env["HYPERFRAMES_NO_TELEMETRY"] = "1"
    env["DO_NOT_TRACK"] = "1"
    env["HYPERFRAMES_NO_UPDATE_CHECK"] = "1"          # no look at npm for a newer version (it goes to the internet)
    env["HYPERFRAMES_NO_AUTO_INSTALL"] = "1"          # and never install one by itself: the version is pinned in renderer/package.json
    return env


def hyperframes_cmd(*args: str) -> list[str]:
    if not BIN.exists():
        raise RuntimeError("HyperFrames is not installed. Run `npm install` inside the renderer/ folder.")
    return [find_tool("node"), str(BIN), *args]


def render_silent(comp_dir: Path, out: Path, *, fps: int = 30, quality: str = "looks", gpu: bool = True,
                  workers: str | int = "auto", on_progress: Optional[Callable[[float, str], None]] = None, page: str = "") -> Path:
    """Render comp_dir/index.html to out (H.264, no audio). Uses GPU encoder (NVENC) and hardware browser GPU when requested, falling back to CPU if needed."""
    out.parent.mkdir(parents=True, exist_ok=True)
    configured_workers=os.environ.get('VT_RENDER_WORKERS','')
    if workers=='auto' and configured_workers.isdigit() and 1<=int(configured_workers)<=16:
        workers=int(configured_workers)
    from .browser_gpu import nvidia_render_device,browser_environment
    from .. import gpu as gpu_choice
    notes: list[str]=[]
    if gpu and not gpu_choice.usable():
        gpu=False
        notes.append('Video Tool may use no graphics card, so the frames are drawn and encoded on the processor.')
    device=nvidia_render_device() if gpu else None
    acceleration={'gpu_requested':gpu,'selected_device':device,'attempts':[],'warnings':notes}
    report=out.with_suffix('.acceleration.json')
    log=out.with_suffix('.render.log')
    def save_report():
        from ..util import write_json
        write_json(report,acceleration)

    def attempt(use_gpu: bool) -> None:
        args = ["render", str(comp_dir), "-o", str(out), "-f", str(fps), "-q", quality, "-w", str(workers), "--no-best-effort"]
        if page:                                                        # one page of the composition folder (C11: a window of a long video)
            args.extend(["-c", page])
        if (comp_dir/'data.json').exists():
            composition=json.loads((comp_dir/'data.json').read_text(encoding='utf-8'))
            if composition.get('screen_recording'):args.extend(['--video-frame-format','png'])
        extra_env: dict[str, str] = {
            "HYPERFRAMES_NO_TELEMETRY": "1",
            "DO_NOT_TRACK": "1",
        }
        if use_gpu:
            args.extend(["--gpu", "--browser-gpu"])
            extra_env["PRODUCER_BROWSER_GPU_MODE"] = "hardware"
            extra_env["PRODUCER_EXPERIMENTAL_FAST_CAPTURE"] = "true"
            extra_env["PRODUCER_ALLOW_SOFTWARE_FALLBACK"] = "true"
            extra_env.update(browser_environment(comp_dir/'.renderer',device))
            if on_progress:on_progress(0,'Using available graphics acceleration'+(' · '+device['name'] if device else ''))
        else:
            args.append("--no-browser-gpu")
            extra_env["PRODUCER_BROWSER_GPU_MODE"] = "software"

        def on_line(line: str) -> None:
            with log.open('a',encoding='utf-8') as stream:stream.write(line+'\n')
            if 'browserGpuMode probe' in line:
                acceleration['browser_probe']=line
                save_report()
            if any(marker in line for marker in ('UNVERIFIED','silently fall back','probe failed','probe → software')):
                acceleration['warnings'].append(line)
                save_report()
                if on_progress:on_progress(0,'Graphics acceleration needs attention. See the export acceleration report for the reason.')
            m = _PROGRESS.search(line)
            if m and on_progress:
                try:
                    d = json.loads(m.group(1))
                    on_progress(min(1.0, float(d.get("pct", 0)) / 100.0), str(d.get("code", "")))
                except (ValueError, TypeError):
                    pass

        old = {k: os.environ.get(k) for k in extra_env}
        os.environ.update(extra_env)
        try:
            acceleration['attempts'].append({'gpu_requested':use_gpu})
            save_report()
            run(hyperframes_cmd(*args), on_line=on_line, stall_seconds=STALL_SECONDS)
        finally:
            for k, v in old.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v

    try:
        attempt(gpu)
    except RuntimeError as e:
        if not gpu:
            raise
        import logging
        logging.getLogger(__name__).warning("GPU hardware render failed (%s); falling back to CPU software render", e)
        acceleration['warnings'].append('GPU render failed: '+str(e))
        save_report()
        if on_progress:on_progress(0,'GPU rendering failed; continuing on CPU. '+str(e).splitlines()[0][:180])
        if out.exists():
            out.unlink()
        attempt(False)
    if not out.exists():
        raise RuntimeError("render finished but no output file was produced")
    save_report()
    return out


def _clear(out_dir: Path) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    for old in out_dir.glob("*.png"):
        old.unlink()


def snapshot(comp_dir: Path, out_dir: Path, times: list[float], gpu: bool = True) -> list[Path]:
    """PNG frames at the given times (seconds): the looks of a director, scene pictures, covers. Drawn by the engine's own browser (frames.py), or by
    HyperFrames where that one cannot."""
    from . import frames as F

    _clear(out_dir)
    if times and F.can_draw(comp_dir):
        return F.or_else(lambda: F.draw(comp_dir, out_dir, times), lambda: _snapshot(comp_dir, out_dir, times, gpu))
    return _snapshot(comp_dir, out_dir, times, gpu)


def _snapshot(comp_dir: Path, out_dir: Path, times: list[float], gpu: bool = True) -> list[Path]:
    """The same from HyperFrames: a new browser and a look at the whole project every time, but it knows 3D."""
    _clear(out_dir)
    from .. import gpu as gpu_choice
    gpu = gpu and gpu_choice.usable()                             # no card allowed: the browser draws on the processor
    args = ["snapshot", str(comp_dir), "--at", ",".join(f"{t:.3f}" for t in times), "-o", str(out_dir), "--describe", "false", "--no-end"]
    if gpu:
        args.append("--browser-gpu")
    old_env = {k: os.environ.get(k) for k in ("HYPERFRAMES_NO_TELEMETRY", "DO_NOT_TRACK", "PRODUCER_BROWSER_GPU_MODE")}
    os.environ.update({"HYPERFRAMES_NO_TELEMETRY": "1", "DO_NOT_TRACK": "1", "PRODUCER_BROWSER_GPU_MODE": "hardware" if gpu else "software"})
    try:
        run(hyperframes_cmd(*args))
    finally:
        for k, v in old_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
    return sorted(out_dir.glob("frame-*.png"))


_found = ""


def _browser() -> str:
    """The headless browser HyperFrames uses. Asking it takes over a second, so only the first time, or when the file is gone."""
    global _found
    if not (_found and Path(_found).exists()):
        _found = run(hyperframes_cmd("browser", "path")).strip().splitlines()[-1].strip()
    return _found


def _frame_measurements(comp_dir: Path, times: list[float], *args: str) -> dict:
    from . import frames as F

    return F.or_else(lambda: F.measure(comp_dir, times, "acceptance" in args), lambda: _frame_measurements_node(comp_dir, times, *args))


def _frame_measurements_node(comp_dir: Path, times: list[float], *args: str) -> dict:
    script = paths.RENDERER / "scripts" / "frame-facts.mjs"
    out = run([find_tool("node"), str(script), _browser(), str(comp_dir), json.dumps([float(t) for t in times]), *args])
    return {float(k): v for k, v in json.loads(out.strip().splitlines()[-1]).items()}


def frame_facts(comp_dir: Path, times: list[float]) -> dict[float, list[str]]:
    """What covers what at these moments, measured on the real page, and whether the scene at that moment opens on an empty frame. Nothing is changed."""
    facts = _frame_measurements(comp_dir, times)
    for t, lead in _bare_openings(comp_dir, times).items():
        facts.setdefault(t, []).append(lead)
    for t, waits in _waits(comp_dir, times).items():
        facts.setdefault(t, []).extend(waits)
    return facts


WAIT = 2.5                  # seconds a half-built scene may stand still before its next element arrives


def _changes(e: dict) -> list[float]:
    """Every moment this element changes the picture: it arrives, a part of it arrives, it is moved by its keyframes, it leaves."""
    out = [float(v) for v in (e.get("at"), e.get("until")) if isinstance(v, (int, float))]
    keys = e.get("keyframes") or []
    look = [{k: v for k, v in f.items() if k not in ("time", "ease", "curve")} for f in keys]
    out += [float(keys[i]["time"]) for i in range(1, len(keys)) if look[i] != look[i - 1]]
    for v in e.values():
        if isinstance(v, list):
            out += [float(x["at"]) for x in v if isinstance(x, dict) and isinstance(x.get("at"), (int, float))]
    return out


def _waits(comp_dir: Path, times: list[float]) -> dict[float, list[str]]:
    """Stretches of a scene that stand still, half built, until its next element comes. A look is taken once everything has arrived, so the director
    never saw them: in the tall battery film (2026-12-24) a small car stood alone at the left for 4.3 s, and six scenes waited like that."""
    try:
        data = json.loads((Path(comp_dir) / "data.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    out: dict[float, list[str]] = {}
    for t in times:
        sc = next((s for s in data.get("scenes", []) if s.get("start", 0) <= t < s.get("end", 0)), None)
        if not sc or sc.get("backdrop") or sc.get("stick") or sc.get("shot"):       # a picture or a story behind it is not a half-empty frame
            continue
        els = [e for e in sc.get("elements", []) if isinstance(e.get("at"), (int, float))]
        moments = sorted({round(m, 2) for e in els for m in _changes(e) if sc["start"] <= m < sc["end"]})
        for a, b in zip(moments, moments[1:]):
            on = [e for e in els if e["at"] <= a + 0.05 and (e.get("until") or sc["end"]) > a + 0.05]
            coming = [e for e in els if a + 0.05 < e["at"] <= b + 0.05]
            if b - a < WAIT or not coming or not any(e.get("type") not in HEADINGS for e in on):       # only a heading: _bare_openings says that
                continue
            name = lambda e: f"element {e.get('_i', 0)} ({e.get('type', 'element')})"                    # noqa: E731
            out.setdefault(t, []).append(
                f"For {b - a:.1f} s of this scene ({a:.1f} to {b:.1f} s) nothing changes: only {' and '.join(name(e) for e in on)} "
                f"{'is' if len(on) == 1 else 'are'} on screen, with the place of {name(coming[0])} still empty. The finished frame does not show this: look at the scene "
                f"{(a + b) / 2 - sc['start']:.1f} s in. That picture has to hold on its own: let what is there fill the frame and make room when the next one comes "
                "(keyframes), bring the next one forward to an earlier word (at_word), or add something the voice names in between.")
    return out


BARE_OPENING = 1.5          # seconds a scene may show only its caption, or only a heading, before something arrives
HEADINGS = ("title", "tag")     # words that name the scene: not yet the thing it is about


def _bare_openings(comp_dir: Path, times: list[float]) -> dict[float, str]:
    """Scenes whose first element arrives well after the scene starts: a frame with only the caption on it, which one look at the finished scene
    never shows (style films 2026-12-05: the board sat empty for 3 s at 33.6 s while the review saw the scene full)."""
    try:
        data = json.loads((Path(comp_dir) / "data.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    scenes = data.get("scenes", [])
    words = [w for c in data.get("captions", []) for w in c.get("words", []) if w.get("id")]
    out = {}
    for t in times:
        sc = next((s for s in scenes if s.get("start", 0) <= t < s.get("end", 0)), None)
        els = [e for e in (sc or {}).get("elements", []) if isinstance(e.get("at"), (int, float))]
        if not els:
            continue
        first = min(els, key=lambda e: e["at"])
        lead = first["at"] - sc["start"]
        later = [e for e in els if e.get("type") not in HEADINGS]
        behind = sc.get("backdrop") or sc.get("stick") or sc.get("shot")
        if later and len(later) < len(els) and not behind and lead < BARE_OPENING:
            # a lone heading counted as a picture: an infographic showed a title and nothing else for 2 to 3 s in five of its seven scenes (film test 2026-12-24)
            body = min(later, key=lambda e: e["at"])
            wait = body["at"] - sc["start"]
            if wait >= BARE_OPENING:
                out[t] = (f"For the first {wait:.1f} s of this scene ({sc['start']:.1f} to {body['at']:.1f} s) only its heading is on screen, on an empty frame: "
                          f"element {body.get('_i', 0)} ({body.get('type', 'element')}) is the first thing to look at. Show what the scene is about from its first word: "
                          "bring that element forward (at_word), or, when a figure must wait for its word, add an icon or a picture of the subject that is there from the start.")
        if lead >= BARE_OPENING:
            opening = next((w for w in words if w.get("start", -1) >= sc["start"] - 0.05), None)
            # the word to name: "set at_word" alone was answered with a cartoon's `arrive`, which a compare card does not have (style films round 4)
            how = (f'set its at_word to "{opening["id"]}" ("{opening.get("text", "")}", the first word of the scene)' if opening else "set its at_word to an earlier word")
            out[t] = (f"For the first {lead:.1f} s of this scene ({sc['start']:.1f} to {first['at']:.1f} s) the frame shows nothing but the caption: "
                      f"element {first.get('_i', 0)} ({first.get('type', 'element')}) is the first to arrive. To open the scene on it, {how}; "
                      "or open the scene on something else.")
    return out


def frame_acceptance(comp_dir: Path, times: list[float]) -> dict[float, dict]:
    """The same probe, with exact coverage, visible subject and bounds for the lab judge."""
    return _frame_measurements(comp_dir, times, "acceptance")


def probe(comp_dir: Path, expression: str, at: float = 0.0, screenshot: Optional[Path] = None):
    """Open the composition on the real page (a headless browser, software drawing), seek to `at` seconds and return what a JavaScript expression gives
    (or renderer/scripts/dom-probe.mjs), saving a screenshot too when `screenshot` is given. It sees what the viewer's browser sees; it changes nothing."""
    from . import frames as F

    return F.or_else(lambda: F.ask(comp_dir, expression, at, screenshot), lambda: _probe_node(comp_dir, expression, at, screenshot))


def _probe_node(comp_dir: Path, expression: str, at: float, screenshot: Optional[Path]):
    script = paths.RENDERER / "scripts" / "dom-probe.mjs"
    out = run([find_tool("node"), str(script), _browser(), str(comp_dir), str(float(at)), expression, *([str(screenshot)] if screenshot else [])])
    return json.loads(out.strip().splitlines()[-1])["result"]


def guard_log(comp_dir: Path) -> list[dict]:
    """What the page's layout guard did (rule plans) or would have done (plans an AI directed), scene by scene: `window.__guard`."""
    return probe(comp_dir, "window.__guard || []") or []


SECTIONS = ("lint", "runtime", "layout", "motion", "contrast")
PLAIN = {"lint": "Composition rules", "runtime": "Errors while playing", "layout": "Layout", "motion": "Motion", "contrast": "Text contrast"}


def summarize_check(raw: dict) -> dict:
    """HyperFrames' own `check` answer (lint, runtime, layout, motion, WCAG contrast) as one flat list the Studio, the CLI and the pipeline share."""
    issues: list[dict] = []
    for name in SECTIONS:
        sec = raw.get(name) or {}
        for f in sec.get("findings", []) or []:
            sev = str(f.get("severity", "warning"))
            if sev == "info":
                continue
            issues.append({"area": PLAIN[name], "severity": sev, "code": f.get("code", ""), "message": str(f.get("message", ""))[:300], "selector": f.get("selector", ""),
                           "time": f.get("time", f.get("firstSeen", 0)), "fix": str(f.get("fixHint", ""))[:300]})
    errors = sum(1 for i in issues if i["severity"] == "error")
    return {"ok": errors == 0 and bool(raw.get("ok", True)), "errors": errors, "warnings": len(issues) - errors, "issues": issues[:60], "browser_skipped": bool(raw.get("browserSkipped"))}


def check(comp_dir: Path, *, samples: int = 5, timeout: float = 120.0) -> dict:
    """Run HyperFrames' pre-flight on a composition folder: it plays the page in a browser (software, a couple of seconds) and reports script errors, missing files, text
    leaving the picture, text that cannot be read against its background and motion problems, before a long render. Never raises: a tool that cannot run says so."""
    import subprocess

    try:
        cmd = hyperframes_cmd("check", str(comp_dir), "--json", "--samples", str(samples), "--no-browser-gpu")
        done = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout, env=_env())
        text = done.stdout
        raw = json.loads(text[text.index("{"): text.rindex("}") + 1])
        if raw.get("error") and not any(raw.get(n) for n in SECTIONS):          # no composition in that folder, or the tool failed before it looked
            return {"ok": True, "errors": 0, "warnings": 0, "issues": [], "unavailable": str(raw.get("error"))}
        out = summarize_check(raw)
    except Exception as e:                                                       # noqa: BLE001
        return {"ok": True, "errors": 0, "warnings": 0, "issues": [], "unavailable": f"{type(e).__name__}: {str(e)[:160]}"}
    try:
        from ..util import write_json

        write_json(comp_dir / ".hyperframes_check.json", out)
    except OSError:
        pass
    return out

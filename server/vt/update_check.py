"""After an update of the program, look once whether everything it needs is still in place: its own tools, the AI programs the person chose, and the models.

Once per version. The desktop app writes which version it installed, and which one was there before, into `runtime/.installed.json` (server/desktop/bootstrap.js); a first
install has no version before it, and a development checkout has no such file, so neither is checked. The editor asks (GET /api/setup/update-check), which starts the look in
the background; what it found is kept in `update_check.json` in the data folder until the person puts it away. Nothing is downloaded without being asked for.
"""
from __future__ import annotations

import json
import logging
import threading
from pathlib import Path
from typing import Any, Callable

from . import paths
from .util import find_tool, now_iso, read_json, run, write_json

_lock = threading.Lock()
_running = False
_leaving = False                    # a repair was asked for: this engine is about to stop, the next one looks again


def _stamp_file() -> Path:
    return paths.ROOT / ".installed.json"


def _file() -> Path:
    return paths.DATA / "update_check.json"


def _ok(fn: Callable[[], Any]) -> bool:
    try:
        return bool(fn())
    except Exception:                                                                       # noqa: BLE001 - "not there" and "does not start" are the same answer here
        return False


def renderer_current() -> bool:
    """The packages that draw the video are the versions this program was made with."""
    lock = json.loads((paths.RENDERER / "package-lock.json").read_text(encoding="utf-8"))["packages"]
    for name in lock[""].get("dependencies", {}):
        have = json.loads((paths.RENDERER / "node_modules" / name / "package.json").read_text(encoding="utf-8"))["version"]
        if have != lock[f"node_modules/{name}"]["version"]:
            return False
    return True


def _torch_fits() -> bool:
    """The speech and voice packages are the build for this computer's graphics card. Read from the package's own record: loading it would cost a gigabyte."""
    from importlib.metadata import version

    from . import gpu_detect

    have = version("torch").partition("+")[2] or "cpu"
    want = gpu_detect.decide().flavour
    return have == want or (want == "cpu")


def _row(name: str, ok: bool, detail: str = "", fix: str = "", gb: float = 0.0) -> dict[str, Any]:
    return {"name": name, "ok": ok, "detail": "" if ok else detail, "fix": "" if ok else fix, "gb": 0.0 if ok else round(gb, 1)}


def program_rows() -> list[dict[str, Any]]:
    """What the installer put there. All of it is put right the same way: the installer runs again and gets only what is missing."""
    broken = "Missing or does not start."
    return [
        _row("Video tools", _ok(lambda: run([find_tool("ffmpeg"), "-version"]) and run([find_tool("ffprobe"), "-version"])), broken, "program"),
        _row("Video renderer", _ok(lambda: run([find_tool("node"), "-v"]) and renderer_current()), "Not the version this update needs.", "program"),
        _row("Voice and listening tools", _ok(_torch_fits), "Not the build for this computer's graphics card.", "program"),
        _row("Fonts, icons and sounds", all(p.exists() for p in (paths.FONTS / "fonts.css", paths.ICONS / "lucide.json", paths.MUSIC / "index.json", paths.SFX / "pop.wav")), "Some files are missing.", "program"),
    ]


def model_rows() -> list[dict[str, Any]]:
    """The AI programs the person chose, and the models of what was set up here. What they left out, or never set up, is not missing."""
    from .engines import installers, placement, registry, setup

    st = setup.state()
    if not st["done"]:
        return []
    rows, own = [], False
    for e in setup.ASKED:
        at = registry.endpoint(e)
        label = {"ollama": "Writing AI (Ollama)", "comfy": "Picture AI (ComfyUI)"}[e]
        if at.mode == "off":
            continue
        if at.mode == "remote":                                                            # someone's own program: we can only say whether it answers
            rows.append(_row(label, registry.health(e, fresh=True).ok, f"Does not answer at {at.url}. Start it, or choose another on the Server page."))
            continue
        own = True
        if e == "ollama" and placement.own_installed(e):                                   # it can only say which models it has while it runs
            placement.start(placement.Placement(engine=e, choice="own", source="own", url=at.url), lambda *_: None)
        plan = installers.installer(e, **setup.install_options(e, st["bundles"], st)).plan()
        rows.append(_missing(label, plan, e))
    if own:
        rows.append(_missing("Voices, listening and cut-outs", installers.installer("basics").plan(), "basics"))
    return rows


def _missing(label: str, plan, fix: str) -> dict[str, Any]:
    left = [i for i in plan.items if not i.done]
    return _row(label, not left, "To download: " + ", ".join(i.name for i in left) + ".", fix, sum(i.size_gb for i in left))


def look() -> list[dict[str, Any]]:
    rows = program_rows()
    try:
        rows += model_rows()
    except Exception:                                                                       # noqa: BLE001 - the check itself failing must not look like a missing model
        logging.getLogger(__name__).warning("the AI programs could not be checked after the update", exc_info=True)
        rows.append(_row("AI programs and models", False, "Could not be checked. The Server page shows how they are."))
    return rows


def check(version: str, before: str) -> dict[str, Any]:
    out = {"version": version, "from": before, "at": now_iso(), "rows": look(), "seen": False}
    write_json(_file(), out)
    return out


def _versions() -> tuple[str, str]:
    s = read_json(_stamp_file(), {}) or {}
    return str(s.get("version") or ""), str(s.get("from") or "")


def state() -> dict[str, Any]:
    """What to show: `none` (nothing to say), `running`, `ok` or `attention`. The first question after an update starts the look."""
    global _running
    version, before = _versions()
    if not version or not before:
        return {"state": "none"}
    if _leaving:
        return {"state": "running", "version": version}
    done = read_json(_file(), {}) or {}
    if done.get("version") == version:
        if done.get("seen"):
            return {"state": "none"}
        bad = [r for r in done["rows"] if not r["ok"]]
        return {"state": "attention" if bad else "ok", "version": version, "from": before, "rows": done["rows"], "gb": round(sum(r["gb"] for r in bad), 1),
                "download": [r["fix"] for r in bad if r["fix"] not in ("", "program")], "repair": any(r["fix"] == "program" for r in bad)}
    with _lock:
        if not _running:
            _running = True
            threading.Thread(target=_work, args=(version, before), daemon=True, name="vt-update-check").start()
    return {"state": "running", "version": version}


def _work(version: str, before: str) -> None:
    global _running
    try:
        check(version, before)
    except Exception:                                                                       # noqa: BLE001
        logging.getLogger(__name__).warning("the check after the update could not finish", exc_info=True)
        write_json(_file(), {"version": version, "from": before, "at": now_iso(), "rows": [], "seen": True})      # once per update: it does not start again with every window
    finally:
        _running = False


def put_away() -> None:
    done = read_json(_file(), {}) or {}
    if done:
        write_json(_file(), {**done, "seen": True})


def download(progress) -> dict[str, Any]:
    """Get what the check found missing, then look again."""
    from .engines import setup

    st = setup.state()
    names = state().get("download") or []
    if names:
        setup.run_install(names, st["bundles"], progress, st)
    version, before = _versions()
    return check(version, before)


def problems() -> str:
    """Why the download cannot start (a full drive), in plain words."""
    from .engines import setup

    st = setup.state()
    return " ".join(p for plan in setup.plans(state().get("download") or [], st["bundles"], st) for p in plan["problems"])


def installed_by_app() -> bool:
    return _stamp_file().is_file()


def ask_repair() -> None:
    """The installer runs again at the next start: it sees that what is installed is not what it recorded. The check then looks again too."""
    global _leaving
    _leaving = True
    write_json(_stamp_file(), {**(read_json(_stamp_file(), {}) or {}), "source_hash": "repair"})
    _file().unlink(missing_ok=True)

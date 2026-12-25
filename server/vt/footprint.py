"""Everything Video Tool puts outside its own data folder, and the uninstall that removes it (docs/plans/PLAN-UNINSTALL.MD).

Each creation site records what it made (`record`): a folder or file it created, an MCP entry in an assistant's settings, a task that
starts it at login. Fixed places (the renderer's browser cache, update caches, temporary folders, the old data folder) are known by name.
`plan()` lists what an uninstall removes; `run()` removes it. Only what is recorded or known is touched, and never a drive, the home
folder, a git checkout or anything above them.
"""
from __future__ import annotations

import json
import os
import shutil
import stat
import subprocess
import tempfile
import threading
import time
from pathlib import Path
from typing import Any, Optional

FILE = "footprint.json"
TEMP_PREFIXES = ("vt-tmp-", "vt_claude_", "vt_review_", "vt_agent_", "vt-engine-", "vt-cutout-", "vt-shot-", "vt-stage-", "vt-frames-",
                 "hyperframes-extract-cache-")      # frames of clips, kept there by exports up to 0.6.35 (render/hyperframes.py)
UPDATERS = ("video-tool-updater", "video-tool-desktop-updater", "ultimate-video-tool-server-updater")     # electron-updater names them after each package.json
_lock = threading.Lock()


def _ledger() -> Path:
    from . import paths
    return paths.DATA / FILE


def _in_checkout() -> bool:
    """Run from a code checkout with no data folder of its own (tests, `vt` in the repo): nothing is recorded into the source tree.
    A development install has its own data folder (VT_DATA), so it is recorded like an installed one."""
    from . import paths
    d = paths.DATA.resolve()
    return any((q / ".git").exists() for q in (d, *d.parents))


def _read() -> list[dict]:
    try:
        data = json.loads(_ledger().read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except (OSError, ValueError):
        return []


def _write(entries: list[dict]) -> None:
    p = _ledger()
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(entries, indent=1, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, p)


def record(kind: str, where: str, *, created: bool = True, what: str = "", remove: Optional[list[list[str]]] = None) -> None:
    """Note one thing Video Tool made outside its data folder. kind: "dir", "file", "mcp" (where = the assistant's id) or "task"
    (`remove`: the commands that take it away). `created=False`: the folder was there before; only what is recorded inside it goes."""
    where = str(Path(where).resolve()) if kind in ("dir", "file") else str(where)
    if _in_checkout():
        return
    with _lock:
        entries = [e for e in _read() if not (e["kind"] == kind and e["where"] == where)]
        old = next((e for e in _read() if e["kind"] == kind and e["where"] == where), None)
        entry = {"kind": kind, "where": where, "created": bool(created) or bool(old and old.get("created")), "what": what or (old or {}).get("what", "")}
        if remove:
            entry["remove"] = remove
        entries.append(entry)
        _write(entries)


def record_dir(path: Path | str, what: str = "") -> None:
    """Record a folder about to be made: created only if it does not exist yet (a folder the person already had keeps their files)."""
    p = Path(path).resolve()
    if p.exists():
        record("dir", str(p), created=False, what=what)
        return
    top = p
    while not top.parent.exists() and top.parent != top:                   # the highest folder this will create: no empty parent stays behind
        top = top.parent
    record("dir", str(top), created=True, what=what)


def forget(kind: str, where: str) -> None:
    where = str(Path(where).resolve()) if kind in ("dir", "file") else str(where)
    with _lock:
        _write([e for e in _read() if not (e["kind"] == kind and e["where"] == where)])


def entries() -> list[dict]:
    return _read()


def _home() -> Path:
    return Path(os.environ.get("USERPROFILE") or os.environ.get("HOME") or Path.home())


def safe(p: Path) -> bool:
    """Whether a folder may be removed: never a drive or a top folder, never the home folder or above it, never a git checkout."""
    try:
        p = p.resolve()
    except OSError:
        return False
    if len(p.parts) < 3 or p == p.anchor:
        return False
    home = _home().resolve()
    if p == home or p in home.parents:
        return False
    for q in (p, *p.parents):
        if (q / ".git").exists():
            return False
    return True


def _fixed() -> list[dict]:
    """Places known by name: the old data folder, update caches, the renderer's browser cache, leftover temporary folders."""
    out = []
    local = os.environ.get("LOCALAPPDATA")
    if local:
        out.append({"kind": "dir", "where": str(Path(local) / "VideoTool"), "created": True, "what": "the old data folder"})
        out += [{"kind": "dir", "where": str(Path(local) / u), "created": True, "what": "update downloads"} for u in UPDATERS]
    from . import paths
    if not (paths.DATA.parent / "cache" / "renderer").is_dir():                  # an install that keeps its downloads in its own folder never wrote there
        out.append({"kind": "dir", "where": str(_home() / ".cache" / "hyperframes"), "created": True, "what": "the renderer's browser, fonts and OpenCV",
                    "shared": True})
    tmp = Path(tempfile.gettempdir())
    try:
        out += [{"kind": "dir", "where": str(d), "created": True, "what": "a temporary folder"}
                for d in tmp.iterdir() if d.is_dir() and d.name.startswith(TEMP_PREFIXES)]
    except OSError:
        pass
    return out


def clear_old_temp(days: float = 2.0) -> int:
    """Temporary folders of an upload that was cut off, or of an engine that was ended in the middle of one: gone at the next start, not only at an uninstall."""
    gone = 0
    for d in Path(tempfile.gettempdir()).glob("vt-tmp-*"):
        try:
            if d.is_dir() and not d.is_symlink() and time.time() - d.stat().st_mtime > days * 86400:
                shutil.rmtree(d)
                gone += 1
        except OSError:                                                         # still open somewhere: the next start tries again
            pass
    return gone


def _assistants() -> list[dict]:
    from . import assistants
    out = []
    for aid in assistants.IDS:
        try:
            if assistants.connected(aid):
                out.append({"kind": "mcp", "where": aid, "created": True, "what": f"the Video Tool tools in {assistants.LABELS[aid]}"})
        except Exception:                                                       # noqa: BLE001  an unreadable settings file is not ours to fix
            pass
    return out


def plan(keep_videos: bool = True, *, other_edition: bool = False) -> list[dict]:
    """What an uninstall removes, in order: tasks and assistant entries first, then folders and files. With `keep_videos` the projects
    folder stays and is listed as kept. `other_edition`: the client or server is still installed here, so shared caches stay."""
    from . import paths

    projects = paths.PROJECTS.resolve()
    items: list[dict] = []
    seen: set[tuple[str, str]] = set()
    for e in [*_read(), *_assistants(), *_fixed()]:
        k = (e["kind"], e["where"])
        if k in seen:
            continue
        seen.add(k)
        item = dict(e)
        if e["kind"] in ("dir", "file"):
            p = Path(e["where"])
            if not p.exists():
                continue
            if e.get("shared") and other_edition:
                item["action"] = "keep"
                item["why"] = "the other Video Tool edition on this computer still uses it"
            elif not e.get("created"):
                item["action"] = "keep"
                item["why"] = "the folder was yours before; what Video Tool put in it is listed separately"
            elif e["kind"] == "dir" and not safe(p):                             # first: nothing below may empty a drive or the home folder either
                item["action"] = "keep"
                item["why"] = "not a folder Video Tool may remove (a drive, the home folder or a code checkout)"
            elif keep_videos and (p == projects or p in projects.parents):
                item["action"] = "empty"                                         # everything but the projects
            else:
                item["action"] = "remove"
        else:
            item["action"] = "remove"
        items.append(item)
    data = paths.DATA.resolve()
    if data.exists() and ("dir", str(data)) not in seen:
        if not safe(data):
            items.append({"kind": "dir", "where": str(data), "action": "keep", "what": "the data folder", "why": "a code checkout: remove by hand"})
        else:
            items.append({"kind": "dir", "where": str(data), "action": "empty" if keep_videos and (projects == data or data in projects.parents) else "remove",
                          "what": "settings, models, engines and caches"})
    if keep_videos and projects.exists():
        items.append({"kind": "dir", "where": str(projects), "action": "keep", "what": "your videos", "why": "you chose to keep your videos"})
    order = {"task": 0, "mcp": 1, "file": 2, "dir": 3}
    return sorted(items, key=lambda i: order.get(i["kind"], 9))


def _empty(folder: Path, keep: Path) -> None:
    """Remove everything in `folder` except `keep` (and the folders leading to it)."""
    for child in folder.iterdir():
        c = child.resolve()
        if c == keep:
            continue
        if keep.is_relative_to(c):
            _empty(c, keep)
        elif child.is_dir() and not child.is_symlink():
            try:
                _remove_tree(child)
            except OSError:                                                     # the Python that runs this is in here when it is the installed one: the uninstaller takes it
                pass
        else:
            child.unlink(missing_ok=True)


def _stop_programs(items: list[dict]) -> None:
    """The writing AI and the picture AI outlive the app and hold their files: stop our own copies, wherever the person put them. On Windows also
    whatever else still runs from a folder that goes. Never this process, and nothing outside those folders."""
    from .engines import pids

    for engine in pids.MARKERS:
        try:
            pids.stop(engine)
        except Exception:                                                       # noqa: BLE001  the folder's own check below still gets it
            pass
    folders = [str(Path(i["where"]).resolve()).rstrip("\\") + "\\" for i in items if i["kind"] == "dir" and i["action"] in ("remove", "empty") and safe(Path(i["where"]))]
    if os.name != "nt" or not folders:
        return
    script = ("$in = $env:VT_STOP_IN -split '\\|'; Get-Process | Where-Object { $p = $_.Path; $p -and $_.Id -ne $env:VT_NOT_PID -and "
              "($in | Where-Object { $p.StartsWith($_, 'OrdinalIgnoreCase') }) } | Stop-Process -Force -Confirm:$false")
    try:
        subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", script], capture_output=True, timeout=60, stdin=subprocess.DEVNULL,
                       env={**os.environ, "VT_STOP_IN": "|".join(folders), "VT_NOT_PID": str(os.getpid())}, creationflags=0x08000000)
    except (OSError, subprocess.SubprocessError):
        pass


def _remove_tree(p: Path) -> None:
    """The whole folder, with paths longer than Windows usually allows (a picture engine has them) and write-protected files. One file that
    stays does not keep the rest: what could be removed is, and the first that could not is named."""
    root = "\\\\?\\" + str(p.resolve()) if os.name == "nt" and not str(p).startswith("\\\\") else str(p)
    stuck: list[str] = []

    def again(func, path, _info) -> None:
        for wait in (0, 0.5, 2):                                                # a program that was just stopped lets go of its files a moment later
            time.sleep(wait if not stuck else 0)
            try:
                os.chmod(path, stat.S_IWRITE | stat.S_IREAD | (stat.S_IEXEC if os.name != "nt" else 0))
                func(path)
                return
            except FileNotFoundError:
                return
            except OSError:
                continue
        stuck.append(str(path).removeprefix("\\\\?\\"))

    shutil.rmtree(root, onerror=again)
    if stuck:
        raise PermissionError(f"{stuck[0]} is in use" + (f", and {len(stuck) - 1} more" if len(stuck) > 1 else ""))


def run(items: list[dict]) -> list[dict]:
    """Remove what `plan()` listed; each item gets `done` (True, or the reason it could not be removed)."""
    from . import assistants, paths

    projects = paths.PROJECTS.resolve()
    _stop_programs(items)
    for it in items:
        try:
            if it["action"] == "keep":
                continue
            if it["kind"] == "task":
                for cmd in it.get("remove") or []:
                    subprocess.run(cmd, capture_output=True, text=True, check=False, stdin=subprocess.DEVNULL)
            elif it["kind"] == "mcp":
                assistants.disconnect(it["where"])
            elif it["kind"] == "file":
                Path(it["where"]).unlink(missing_ok=True)
            elif it["action"] == "empty":
                _empty(Path(it["where"]).resolve(), projects)
            else:
                p = Path(it["where"])
                if not safe(p):
                    raise PermissionError("not a folder Video Tool may remove")
                if p.exists():                                                  # it went with the folder it was in
                    _remove_tree(p)
            it["done"] = True
        except Exception as e:                                                  # noqa: BLE001  one stuck file does not stop the rest
            it["done"] = f"{type(e).__name__}: {str(e)[:160]}"
    return items

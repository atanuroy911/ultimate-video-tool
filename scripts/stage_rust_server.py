"""Stage what the Rust server manager's installer carries (docs/plans/PLAN-RUST.MD R2.4), the same as the Electron one's:

  server/desktop-rs/stage/app-src   the program (vt, design, assets, renderer, pyproject.toml, uv.lock, README.md), without caches,
                                    node_modules, the person's own music or generated themes (server/desktop/package.json extraResources)
  server/desktop-rs/stage/bin       ffmpeg and ffprobe for this platform (from server/desktop's ffmpeg-static / ffprobe-static)

Run before `cargo tauri build` in server/desktop-rs:  python scripts/stage_rust_server.py
"""
from __future__ import annotations

import fnmatch
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SERVER = ROOT / "server"
STAGE = SERVER / "desktop-rs" / "stage"
INCLUDE = ["vt", "design", "assets", "renderer", "pyproject.toml", "uv.lock", "README.md"]
SKIP_NAMES = {"__pycache__", "node_modules"}
SKIP_PATHS = ["assets/music/user/*", "design/themes/auto-*"]


def skipped(rel: str, name: str) -> bool:
    return name in SKIP_NAMES or name.endswith(".pyc") or any(fnmatch.fnmatch(rel, p) or fnmatch.fnmatch(rel, p + "/*") for p in SKIP_PATHS)


def copy_program(dst: Path) -> int:
    n = 0
    for top in INCLUDE:
        src = SERVER / top
        if src.is_file():
            shutil.copy2(src, dst / top)
            n += 1
            continue
        for p in sorted(src.rglob("*")):
            rel = p.relative_to(SERVER).as_posix()
            if any(skipped("/".join(rel.split("/")[: i + 1]), part) for i, part in enumerate(rel.split("/"))):
                continue
            if p.is_file():
                (dst / rel).parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(p, dst / rel)
                n += 1
    return n


def copy_tools(dst: Path) -> list[str]:
    exe = ".exe" if sys.platform == "win32" else ""
    mods = SERVER / "desktop" / "node_modules"
    found = []
    for name, cands in (("ffmpeg", [mods / "ffmpeg-static" / f"ffmpeg{exe}"]),
                        ("ffprobe", list((mods / "ffprobe-static" / "bin").rglob(f"ffprobe{exe}")))):
        plat = {"win32": "win32", "linux": "linux", "darwin": "darwin"}.get(sys.platform, sys.platform)
        pick = [c for c in cands if c.is_file() and (name == "ffmpeg" or plat in c.parts)]
        if pick:
            shutil.copy2(pick[0], dst / f"{name}{exe}")
            found.append(name)
    return found


def main() -> int:
    shutil.rmtree(STAGE, ignore_errors=True)
    (STAGE / "app-src").mkdir(parents=True)
    (STAGE / "bin").mkdir(parents=True)
    n = copy_program(STAGE / "app-src")
    tools = copy_tools(STAGE / "bin")
    print(f"staged {n} program files and {', '.join(tools) or 'no tools'} in {STAGE}")
    if len(tools) < 2:
        print("ffmpeg / ffprobe were not found: run `npm ci` in server/desktop first", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

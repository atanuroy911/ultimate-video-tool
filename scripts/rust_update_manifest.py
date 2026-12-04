"""Write the update file the Rust server manager reads from a release (PLAN-RUST R2.3, server/desktop-rs/src/updates.rs):

    python scripts/rust_update_manifest.py <installer> <version> <platform> <out-dir>

gives <out-dir>/server-rs-<platform>.json = {"version", "file", "sha512", "size"}. <platform> is windows or linux.
"""
from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path


def manifest(installer: Path, version: str) -> dict:
    h = hashlib.sha512()
    with installer.open("rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return {"version": version.lstrip("v"), "file": installer.name, "sha512": h.hexdigest(), "size": installer.stat().st_size}


def main(argv: list[str]) -> int:
    if len(argv) != 4 or argv[2] not in ("windows", "linux"):
        print(__doc__)
        return 2
    installer, version, platform, out = Path(argv[0]), argv[1], argv[2], Path(argv[3])
    if " " in installer.name:
        raise SystemExit("the installer's name has a space: GitHub would rename it and the update would not find it")
    out.mkdir(parents=True, exist_ok=True)
    m = manifest(installer, version)
    (out / f"server-rs-{platform}.json").write_text(json.dumps(m, indent=2) + "\n", encoding="utf-8")
    print(f"server-rs-{platform}.json: {m['file']} {m['version']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))

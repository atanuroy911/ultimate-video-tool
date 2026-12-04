"""PLAN-RUST R2.3: the update file the Rust server manager reads (server/desktop-rs/src/updates.rs) names the installer and its SHA-512."""
import hashlib
import importlib.util
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("rum", ROOT / "scripts" / "rust_update_manifest.py")
rum = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rum)


def test_the_manifest_names_the_file_and_its_checksum(tmp_path):
    inst = tmp_path / "Ultimate-Video-Tool-Server-Rust-preview_0.7.0_x64-setup.exe"
    inst.write_bytes(b"installer bytes")
    assert rum.main([str(inst), "v0.7.0", "windows", str(tmp_path / "out")]) == 0
    m = json.loads((tmp_path / "out" / "server-rs-windows.json").read_text())
    assert m == {"version": "0.7.0", "file": inst.name, "sha512": hashlib.sha512(b"installer bytes").hexdigest(), "size": 15}


def test_a_name_with_a_space_is_refused(tmp_path):
    inst = tmp_path / "Ultimate Video Tool Server_0.7.0_x64-setup.exe"
    inst.write_bytes(b"x")
    with pytest.raises(SystemExit):
        rum.main([str(inst), "0.7.0", "windows", str(tmp_path)])

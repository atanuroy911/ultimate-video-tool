"""The uninstall leaves nothing behind (docs/plans/PLAN-UNINSTALL.MD): everything Video Tool made goes, the videos stay if asked,
and nothing the person had before is touched."""
from __future__ import annotations

import os
import re
import sys
import tempfile
from pathlib import Path

import pytest


@pytest.fixture()
def home(tmp_path, monkeypatch):
    from vt import assistants, paths

    h = tmp_path / "home"
    local = h / "AppData" / "Local"
    temp = local / "Temp"
    data = h / "AppData" / "Roaming" / "Ultimate Video Tool Server"
    for d in (local, temp, data / "projects" / "my-video", data / "models"):
        d.mkdir(parents=True)
    (data / "settings.json").write_text("{}", encoding="utf-8")
    (data / "projects" / "my-video" / "project.json").write_text("{}", encoding="utf-8")
    monkeypatch.setenv("USERPROFILE", str(h))
    monkeypatch.setenv("HOME", str(h))
    monkeypatch.setenv("LOCALAPPDATA", str(local))
    monkeypatch.setattr(tempfile, "tempdir", str(temp))
    monkeypatch.setattr(paths, "DATA", data)
    monkeypatch.setattr(paths, "PROJECTS", data / "projects")
    monkeypatch.setattr(paths, "SETTINGS", data / "settings.json")
    connected = {"claude-code": "stdio"}
    monkeypatch.setattr(assistants, "connected", lambda aid: connected.get(aid))
    monkeypatch.setattr(assistants, "disconnect", lambda aid: connected.pop(aid, None) and {"ok": True})
    return {"home": h, "local": local, "temp": temp, "data": data, "connected": connected}


def _leftovers(h: Path) -> list[str]:
    # PowerShell keeps a start-up file of its own in the pretend home
    return sorted(s for p in h.rglob("*") if p.is_file() and "/Windows/PowerShell/" not in (s := str(p.relative_to(h)).replace("\\", "/")))


def _everything(home):
    """What a person's computer looks like after a while with Video Tool: every kind of footprint."""
    from vt import footprint

    h = home["home"]
    models = h / "VT models"                                             # chosen in setup, made by Video Tool
    footprint.record_dir(models / "ollama", "the local AI models")
    (models / "ollama").mkdir(parents=True)
    (models / "ollama" / "blob").write_bytes(b"x")
    mine = h / "Videos"                                                  # the person's own folder, picked for the picture engine
    mine.mkdir()
    (mine / "holiday.mp4").write_bytes(b"x")
    footprint.record_dir(mine, "picked in setup")
    footprint.record_dir(mine / "comfyui", "the picture engine")
    (mine / "comfyui").mkdir()
    (mine / "comfyui" / "main.py").write_text("", encoding="utf-8")
    keys = h / ".ollama"
    footprint.record_dir(keys, "keys")
    keys.mkdir()
    (keys / "id_ed25519").write_text("k", encoding="utf-8")
    cache = h / ".cache" / "hyperframes" / "chrome"
    cache.mkdir(parents=True)
    (cache / "chrome.exe").write_bytes(b"x")
    for d in (home["temp"] / "vt-shot-abc", home["temp"] / "vt-tmp-abc", home["temp"] / "hyperframes-extract-cache-u", home["temp"] / "vt_agent_abc", home["local"] / "VideoTool", home["local"] / "ultimate-video-tool-server-updater", home["temp"] / "vt_claude_abc"):
        d.mkdir(parents=True)
        (d / "f").write_text("", encoding="utf-8")
    (home["temp"] / "someone-elses").mkdir()
    (home["temp"] / "someone-elses" / "f").write_text("", encoding="utf-8")
    marker = h / "task-removed"
    footprint.record("task", "VideoToolServer", what="starts at login",
                     remove=[[sys.executable, "-c", f"open(r'{marker}', 'w').close()"]])
    return marker


def test_an_uninstall_that_keeps_the_videos_leaves_only_them_and_what_was_yours(home):
    from vt import footprint

    marker = _everything(home)
    items = footprint.plan(keep_videos=True)
    kinds = {(i["kind"], i["action"]) for i in items}
    assert ("mcp", "remove") in kinds and ("task", "remove") in kinds
    footprint.run(items)
    assert marker.exists(), "the login task's own remove command ran"
    assert home["connected"] == {}, "the Video Tool tools are gone from Claude Code"
    left = [p for p in _leftovers(home["home"]) if p != "task-removed"]
    assert left == ["AppData/Local/Temp/someone-elses/f",
                    "AppData/Roaming/Ultimate Video Tool Server/projects/my-video/project.json",
                    "Videos/holiday.mp4"], left


def test_removing_everything_takes_the_videos_too(home):
    from vt import footprint

    _everything(home)
    footprint.run(footprint.plan(keep_videos=False))
    left = [p for p in _leftovers(home["home"]) if p != "task-removed"]
    assert left == ["AppData/Local/Temp/someone-elses/f", "Videos/holiday.mp4"], left
    assert not (home["home"] / "VT models").exists(), "no empty folder Video Tool made stays behind"
    assert not home["data"].exists()


def test_the_shared_browser_cache_stays_while_the_other_edition_is_installed(home):
    from vt import footprint

    _everything(home)
    items = footprint.plan(other_edition=True)
    cache = next(i for i in items if i["where"].endswith("hyperframes"))
    assert cache["action"] == "keep" and "other" in cache["why"]


def test_it_never_removes_a_drive_the_home_folder_or_a_code_checkout(home, tmp_path):
    from vt import footprint

    assert not footprint.safe(Path(home["home"].anchor))
    assert not footprint.safe(home["home"])
    assert not footprint.safe(home["home"].parent)
    repo = tmp_path / "repo" / "server"
    (tmp_path / "repo" / ".git").mkdir(parents=True)
    repo.mkdir()
    assert not footprint.safe(repo)
    footprint.record("dir", str(home["home"]), what="a mistake")
    items = footprint.plan()
    assert next(i for i in items if i["where"] == str(home["home"].resolve()))["action"] == "keep"


def test_the_list_is_shown_before_anything_is_removed(home):
    from typer.testing import CliRunner

    from vt.cli import app

    _everything(home)
    r = CliRunner().invoke(app, ["uninstall"])
    assert r.exit_code == 0 and "nothing was removed" in r.output
    assert (home["home"] / ".ollama" / "id_ed25519").exists()


def test_nothing_is_recorded_into_a_code_checkout(tmp_path, monkeypatch):
    # 2026-12-13: a login-task test wrote footprint.json into the repository, whose folder is the data folder when no VT_DATA is set
    from vt import footprint, paths

    (tmp_path / ".git").mkdir()
    monkeypatch.setattr(paths, "DATA", tmp_path / "server")
    footprint.record("file", str(tmp_path / "x.cmd"))
    assert not (tmp_path / "server" / footprint.FILE).exists()


def test_engines_on_another_drive_go_even_while_they_run_and_with_files_that_resist(home):
    # The person chose a folder of their own in setup. The picture AI there still runs, has paths longer than Windows usually allows and a write-protected file.
    import os
    import shutil
    import stat
    import subprocess
    import time

    from vt import footprint

    engines = home["home"] / "AI on another drive" / "comfyui"
    footprint.record_dir(engines, "the picture engine (ComfyUI)")
    deep = engines / ".venv" / ("a" * 80) / ("b" * 80) / ("c" * 80)
    prefix = "\\\\?\\" if os.name == "nt" else ""
    os.makedirs(prefix + str(deep))
    with open(prefix + str(deep / "weights.bin"), "wb") as f:
        f.write(b"x")
    locked = engines / "locked.idx"
    locked.write_bytes(b"x")
    locked.chmod(stat.S_IREAD)
    proc = None
    if os.name == "nt":
        shutil.copy(Path(os.environ["SystemRoot"]) / "System32" / "PING.EXE", engines / "engine.exe")
        proc = subprocess.Popen([str(engines / "engine.exe"), "-n", "120", "127.0.0.1"], stdout=subprocess.DEVNULL, stdin=subprocess.DEVNULL)
        time.sleep(0.5)
    try:
        items = footprint.run(footprint.plan(keep_videos=True))
    finally:
        if proc:
            proc.kill()
            proc.wait()
    assert [i for i in items if i["action"] != "keep" and i.get("done") is not True] == []
    assert not (home["home"] / "AI on another drive").exists()


def test_every_temporary_folder_carries_our_name():
    """One without a name cannot be told from another program's, so nothing could ever clear it (uploads that were cut off, 2026-12-25)."""
    from vt import footprint

    unnamed = re.compile(r"(?:mkdtemp|TemporaryDirectory)\((?![^)]*(?:prefix|dir)=)")
    code = Path(footprint.__file__).parent
    assert [f"{f.relative_to(code)}: {m.group(0)}" for f in code.rglob("*.py") for m in unnamed.finditer(f.read_text(encoding="utf-8"))] == []


def test_a_start_clears_what_an_upload_left_days_ago(tmp_path, monkeypatch):
    from vt import footprint

    monkeypatch.setattr(footprint.tempfile, "gettempdir", lambda: str(tmp_path))
    for name in ("vt-tmp-old", "vt-tmp-new", "other-old"):
        (tmp_path / name).mkdir()
        (tmp_path / name / "upload.mp4").write_bytes(b"x")
        if name.endswith("old"):
            os.utime(tmp_path / name, (1, 1))
    assert footprint.clear_old_temp() == 1
    assert sorted(d.name for d in tmp_path.iterdir() if d.is_dir()) == ["other-old", "vt-tmp-new"]


def test_the_installer_can_call_it_the_way_it_does(tmp_path):
    # 2026-12-24: `python -m vt.cli uninstall` said "No such command": the program was started above the line that defines it
    import json
    import os
    import subprocess

    from vt import paths

    env = {**os.environ, "USERPROFILE": str(tmp_path), "HOME": str(tmp_path), "LOCALAPPDATA": str(tmp_path / "local"), "APPDATA": str(tmp_path / "roaming"), "TEMP": str(tmp_path),
           "TMP": str(tmp_path), "VT_DATA": str(tmp_path / "data"), "VT_PROJECTS": str(tmp_path / "data" / "projects")}
    r = subprocess.run([sys.executable, "-X", "utf8", "-m", "vt.cli", "uninstall", "--json"], cwd=paths.ROOT, env=env, capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=90)
    assert r.returncode == 0, r.stderr[-400:]
    assert any(i["where"].endswith("data") and i["action"] == "empty" for i in json.loads(r.stdout))

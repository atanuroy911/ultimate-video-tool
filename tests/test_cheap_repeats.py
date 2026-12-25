"""Work that is repeated all day must stay cheap (PLAN-RUST R4): the card's numbers without starting programs, and an edit that does not read every font again."""
import os
import subprocess

import pytest

from vt import nvml, sysstats
from vt.compose import composer

CARD = {"index": 0, "name": "Pretend 4050", "uuid": "GPU-1", "percent": 7, "memory_percent": 3, "used_mb": 1024.0, "total_mb": 6144.0, "free_mb": 5120.0,
        "temperature": 50, "clock": 1500, "power": 12.5, "power_limit": None}
HEAD = "# gpu pid type sm mem enc dec jpg ofa fb ccpm command\n"


def _pmon_says(monkeypatch, row):
    asked = []

    def run(cmd, **_):
        asked.append(cmd[1])
        return subprocess.CompletedProcess(cmd, 0, HEAD + row, "")

    monkeypatch.setattr(sysstats.subprocess, "run", run)
    monkeypatch.setattr(sysstats.shutil, "which", lambda _: "nvidia-smi")
    monkeypatch.setattr(nvml, "cards", lambda: [dict(CARD)])
    monkeypatch.setattr(sysstats, "_silent", {"until": 0.0, "cards": []})
    return asked


def _read(monkeypatch):
    monkeypatch.setattr(sysstats, "_gpu_cache", {"at": 0.0, "value": None})
    return sysstats._gpus()[0]


def test_a_display_card_is_asked_for_programs_once(monkeypatch):
    asked = _pmon_says(monkeypatch, "0 1488 C+G - - - - - - 0 0 explorer.exe\n")
    for _ in range(5):
        g = _read(monkeypatch)
    assert asked == ["pmon"]
    assert (g["percent"], g["memory_used_gb"], g["memory_total_gb"], g["power_limit_w"], g["programs"]) == (7.0, 1.0, 6.0, None, [])


def test_a_card_that_gives_numbers_or_is_idle_is_always_asked(monkeypatch):
    asked = _pmon_says(monkeypatch, "0 77 C 91 20 - - - - 2048 0 python\n")
    assert [_read(monkeypatch)["programs"][0]["gb"] for _ in range(2)] == [2.0, 2.0] and len(asked) == 2
    asked = _pmon_says(monkeypatch, "")                       # nothing on it now: something may come any moment
    _read(monkeypatch), _read(monkeypatch)
    assert len(asked) == 2


@pytest.mark.parametrize("linked", [True, False])
def test_unchanged_files_are_not_read_again_and_changed_ones_are(tmp_path, monkeypatch, linked):
    if not linked:                                             # another drive: the files are copied
        monkeypatch.setattr(composer, "_link", lambda *_: False)
    src, dst = tmp_path / "a.woff2", tmp_path / "out" / "a.woff2"
    src.write_bytes(b"one")
    composer._sync(src, dst)
    composer._sync(src, dst)
    reads = []
    real = type(src).read_bytes
    monkeypatch.setattr(type(src), "read_bytes", lambda self: reads.append(self) or real(self))
    composer._sync(src, dst)
    assert reads == []
    src.write_bytes(b"two")
    os.utime(src, ns=(1, 1))
    composer._sync(src, dst)
    assert dst.read_bytes() == b"two"
    if linked:
        dst.unlink()                                           # a file of its own under that name (written into, it would be the program's own file)
    dst.write_bytes(b"bad")                                    # damaged by something else: put right
    os.utime(dst, ns=(2, 2))
    composer._sync(src, dst)
    assert dst.read_bytes() == b"two"
    dst.unlink()
    composer._sync(src, dst)
    assert dst.read_bytes() == b"two"

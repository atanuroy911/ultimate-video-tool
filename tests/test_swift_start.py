"""The app is there at once (PLAN-RUST, "Swift"): a start copies and reads nothing it has already, and an answer that did not change is not made again."""
import os
import socket
import time

import pytest

from vt import paths
from vt.project import list_themes, load_theme


@pytest.fixture
def folders(tmp_path, monkeypatch):
    built, own = tmp_path / "built", tmp_path / "own"
    (built / "ink" / "art").mkdir(parents=True)
    (built / "ink" / "theme.json").write_text("one")
    (built / "ink" / "art" / "a.png").write_bytes(b"picture")
    for name, at in {"BUILTIN_THEMES_DIR": built, "THEMES": own, "PROJECTS": tmp_path / "p", "MODELS": tmp_path / "m", "USER_MUSIC": tmp_path / "u"}.items():
        monkeypatch.setattr(paths, name, at)
    return built, own


def test_a_start_copies_only_themes_that_differ(folders, monkeypatch):
    import shutil

    built, own = folders
    (own / "mine").mkdir(parents=True)
    (own / "mine" / "theme.json").write_text("the person's")
    paths.ensure_data()
    assert (own / "ink" / "art" / "a.png").read_bytes() == b"picture"
    copied = []
    real = shutil.copy2
    monkeypatch.setattr(shutil, "copy2", lambda a, b: copied.append(os.path.basename(a)) or real(a, b))
    paths.ensure_data()
    assert copied == []
    (built / "ink" / "theme.json").write_text("two")                       # an update of the app: the same size, another time
    os.utime(built / "ink" / "theme.json", (1, 1))
    (own / "ink" / "art" / "a.png").unlink()                                # and a file that went missing
    paths.ensure_data()
    assert sorted(copied) == ["a.png", "theme.json"] and (own / "ink" / "theme.json").read_text() == "two"
    assert (own / "mine" / "theme.json").read_text() == "the person's"


def test_a_free_port_is_known_at_once():
    from vt.engines.placement import _free

    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        s.listen()
        port = s.getsockname()[1]
        assert not _free(port)
    began = time.monotonic()
    assert _free(port) and time.monotonic() - began < 1                      # Windows alone would take two seconds


def test_a_changed_theme_is_read_again_and_a_copy_is_the_callers_own(tmp_path, monkeypatch):
    first = list_themes()[0]
    folder = tmp_path / first.name
    folder.mkdir()
    file = folder / "theme.json"
    file.write_text(first.model_dump_json(exclude_none=True), encoding="utf-8")
    monkeypatch.setattr(paths, "THEMES", tmp_path)
    load_theme(first.name).label = "changed by one caller"
    assert load_theme(first.name).label == first.label
    file.write_text(first.model_copy(update={"label": "A new name for it"}).model_dump_json(exclude_none=True), encoding="utf-8")
    assert load_theme(first.name).label == "A new name for it"


def test_the_lists_the_pages_ask_for_follow_the_files(tmp_path, monkeypatch):
    import json

    from vt.server.meta_routes import catalogue
    from vt.server.theme_routes import api_themes

    first = list_themes()[0]
    monkeypatch.setattr(paths, "THEMES", tmp_path)
    assert json.loads(api_themes().body) == []
    (tmp_path / first.name).mkdir()
    (tmp_path / first.name / "theme.json").write_text(first.model_dump_json(exclude_none=True), encoding="utf-8")
    assert [t["name"] for t in json.loads(api_themes().body)] == [first.name]
    assert {"elements", "templates", "stages", "icons"} <= set(json.loads(catalogue().body))
    from vt.planner.catalogue import component_catalogue

    component_catalogue()[0]["type"] = "spoiled"
    assert component_catalogue()[0]["type"] != "spoiled"

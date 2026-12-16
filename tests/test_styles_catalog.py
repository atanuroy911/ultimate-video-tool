"""PLAN-STYLES S1: one style format and one list. The eight video kinds are style folders (design/styles/<slug>/style.json), the 66 film
styles are still read from their adapted files, and /api/styles gives the gallery every one of them as a tile."""
import json
import re
from pathlib import Path

from fastapi.testclient import TestClient

from vt import styles

ROOT = Path(__file__).resolve().parents[1]


def test_the_catalog_lists_the_kinds_first_then_every_film_style():
    c = styles.catalog()
    tiles = c["styles"]
    ids = [s["id"] for s in tiles]
    assert ids[:8] == styles.KIND_ORDER
    assert len(ids) == len(set(ids)) == 8 + len(styles.index())
    assert all(s["group"] in c["groups"] for s in tiles)
    for s in tiles[:8]:                                  # the kinds can be made today, with the look the person or the director picks
        assert s["ready"] and s["kind"] == s["id"] and s["theme"] is None
    for s in tiles[8:]:                                  # the film styles set a look; ready once rebuilt with their own moves (S2)
        assert s["theme"].startswith("style-") and len(s["colours"]) == 4
        assert s["ready"] == (styles.moves(s["id"]) is not None) and (s["kind"] is not None) == s["ready"]
    groups = [s["group"] for s in tiles[8:]]
    assert groups == sorted(groups, key=c["groups"].index)


def test_the_kind_packs_are_the_kinds_the_editor_offers():
    types = (ROOT / "client/studio/src/types.ts").read_text(encoding="utf-8")
    offered = set(re.search(r"export type VideoStyle = ([^;]+);", types).group(1).replace('"', "").replace(" ", "").split("|")) - {"auto"}
    assert offered == set(styles.KIND_ORDER)
    for slug in styles.KIND_ORDER:
        d = json.loads((styles._dir() / slug / "style.json").read_text(encoding="utf-8"))
        assert d["id"] == d["kind"] == slug and d["name"] and d["summary"] and d["uses"]


def test_get_reads_both_formats_and_refuses_paths():
    assert styles.get("stick")["name"] == "Stick figures"
    assert styles.get("style-ink-wash")["slug"] == "ink-wash"
    for bad in ("../stick", "a/b", "..", ""):
        assert styles.get(bad) is None
    assert styles.brief("stick").startswith("STYLE: Stick figures (Stories).") and "ink" in styles.brief("ink-wash").lower()
    for d in (f.parent for f in styles._dir().glob("*/style.json")):            # every style the gallery offers ships a picture of itself
        assert styles.preview_file(d.name, "poster.webp"), d.name
    assert styles.preview_file("stick", "../style.json") is None


def test_a_preview_is_listed_and_served(tmp_path, monkeypatch):
    (tmp_path / "stick" / "preview").mkdir(parents=True)
    (tmp_path / "stick" / "style.json").write_text(json.dumps({"id": "stick", "name": "Stick figures", "group": "Stories", "kind": "stick"}), encoding="utf-8")
    (tmp_path / "stick" / "preview" / "poster.webp").write_bytes(b"RIFF....WEBP")
    (tmp_path / "index.json").write_text("[]", encoding="utf-8")
    monkeypatch.setattr(styles, "_dir", lambda: tmp_path)
    styles.index.cache_clear()
    try:
        tile = styles.catalog()["styles"][0]
        assert tile["poster"] == "/api/styles/stick/preview/poster.webp" and tile["loop"] is None
        from vt.server.app import app
        with TestClient(app) as client:
            r = client.get(tile["poster"])
            assert r.status_code == 200 and r.content == b"RIFF....WEBP"
            assert client.get("/api/styles/stick/preview/loop.mp4").status_code == 404
            assert client.get("/api/styles/stick/preview/style.json").status_code == 404
            gallery = client.get("/api/styles").json()
            assert gallery["styles"][0]["id"] == "stick" and gallery["groups"] == styles.GROUPS
    finally:
        styles.index.cache_clear()


def test_every_kind_the_gallery_offers_can_be_asked_for_by_name(tmp_path, monkeypatch):
    """Style films 2026-12-06: kind "story" and "reel" sent to /api/projects/from-script were silently dropped (the editor sends them as
    options.look), so both films came out as explainers. All eight kinds are accepted now; story and reel set the look; a wrong kind is refused."""
    from vt.project import Project
    from vt.server import new_project_routes as R

    monkeypatch.setenv("VT_PROJECTS", str(tmp_path))
    for kind in styles.KIND_ORDER:
        R._check_kind(kind)
    p = Project.create_from_script("Look test", "Hello there.", voice_engine="kokoro", voice="am_michael", rate=1.0, language="en", aspect="9:16")
    R._set_kind(p, "reel")
    assert p.meta().options.look == "reel"
    import pytest
    from fastapi import HTTPException
    with pytest.raises(HTTPException):
        R._check_kind("documentary")

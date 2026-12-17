"""Channels and their brand kits (PLAN-CREATOR-KIT CK1): a video made for a channel takes its look and language, the director reads its
notes and what it never touches, and the brand pieces are drawn in its colours."""
import numpy as np
import pytest
import soundfile as sf
from fastapi.testclient import TestClient


@pytest.fixture()
def store(projects_dir, tmp_path, monkeypatch):
    from vt import paths

    data = tmp_path / "data"
    data.mkdir()
    monkeypatch.setattr(paths, "DATA", data)
    from vt import channels

    return channels


@pytest.fixture()
def wav(tmp_path):
    f = tmp_path / "in.wav"
    sf.write(f, np.zeros(16000, dtype="float32"), 16000)
    return f


def test_the_starter_channels_are_written_once_and_not_brought_back(store):
    ids = [c.id for c in store.all_channels()]
    assert {"atanu", "applied-cs", "wealth-psychology", "shamprotik"} <= set(ids)
    assert store.delete("shamprotik")
    assert "shamprotik" not in [c.id for c in store.all_channels()]


def test_each_series_with_its_own_accent_gets_its_own_look(store):
    from vt.project import load_theme

    ch = store.get("atanu")
    names = store.build_themes(ch)
    assert "channel-atanu" in names and "channel-atanu-cse-er-pothe" in names
    series = next(s for s in ch.series if s.id == "cse-er-pothe")
    t = load_theme("channel-atanu-cse-er-pothe")
    assert t.color.accent == series.accent and t.color.highlight_bg == series.accent
    assert load_theme("channel-atanu").color.bg == ch.brand.colours["bg"]
    assert t.font.headline[0] == ch.brand.fonts["headline"][0]


def test_a_video_for_a_channel_takes_its_look_and_language(store, wav):
    from vt.project import Project

    p = Project.create("For a channel", wav, language="auto", theme="paper", options={"channel": "wealth-psychology"})
    m = p.meta()
    assert m.theme == "channel-wealth-psychology" and m.language == "en"
    p = Project.create("Series", wav, language="auto", theme="paper", options={"channel": "atanu", "series": "cse-er-pothe"})
    assert p.meta().theme == "channel-atanu-cse-er-pothe" and p.meta().language == "bn"


def test_a_film_style_and_a_chosen_language_stay(store, wav):
    from vt.project import Project

    p = Project.create("Styled", wav, language="bn", theme="style-woodcut", options={"channel": "wealth-psychology", "series": "nope"})
    m = p.meta()
    assert m.theme == "style-woodcut" and m.language == "bn" and m.options.series == ""


def test_an_unknown_channel_is_dropped(store, wav):
    from vt.project import Project

    m = Project.create("Gone", wav, theme="paper", options={"channel": "nobody"}).meta()
    assert m.options.channel == "" and m.theme == "paper"


def test_the_director_reads_the_channel(store, wav):
    from vt import planning
    from vt.direction import agent as AG
    from vt.project import Project

    p = Project.create("Brief", wav, options={"channel": "atanu", "series": "cse-er-pothe"})
    b = store.director_brief(p.meta())
    assert b["series"] and "party politics" in b["avoid"]
    card = AG.state_card(p, [], AG.Limits(), 0.0)
    assert card.splitlines()[1].startswith("channel: ") and "never: party politics" in card
    from vt.schema import PlanRequest

    p.save_request(PlanRequest(id="r1", project=p.id))
    assert planning.planning_task(p, "r1")["channel"]["name"] == store.get("atanu").name


def test_saving_a_channel_checks_it_and_rebuilds_its_look(store):
    from vt.server.app import app

    c = TestClient(app)
    assert c.put("/api/channels/test-one", json={"name": "Test", "brand": {"colours": {"bg": "red"}}}).status_code == 422
    assert c.put("/api/channels/test-one", json={"name": "Test", "brand": {"colours": {"nope": "#112233"}}}).status_code == 422
    r = c.put("/api/channels/test-one", json={"name": "Test", "brand": {"base": "paper", "colours": {"bg": "#112233"}}})
    assert r.status_code == 200 and r.json()["themes"][""] == "channel-test-one"
    from vt.project import load_theme

    assert load_theme("channel-test-one").color.bg == "#112233"
    assert c.get("/api/channels/test-one").json()["name"] == "Test"
    assert c.delete("/api/channels/test-one").json()["ok"]
    assert c.get("/api/channels/test-one").status_code == 404
    with pytest.raises(FileNotFoundError):
        load_theme("channel-test-one")


def test_channel_files_stay_inside_the_channel(store):
    from vt.server.app import app

    c = TestClient(app)
    store.all_channels()
    (store.root() / "secret.txt").write_text("x")
    assert c.get("/api/channels/atanu/files/..%2Fsecret.txt").status_code == 404
    assert c.get("/api/channels/atanu/files/channel.json").status_code == 404
    r = c.post("/api/channels/atanu/files", data={"kind": "logo"}, files={"file": ("a.exe", b"MZ", "application/octet-stream")})
    assert r.status_code == 400
    png = b"\x89PNG\r\n\x1a\n" + b"0" * 32
    r = c.post("/api/channels/atanu/files", data={"kind": "logo"}, files={"file": ("logo.png", png, "image/png")})
    assert r.status_code == 200 and r.json()["logo_url"].endswith("/logo.png") and store.get("atanu").brand.logo == "logo.png"


def test_pieces_and_thumbnails_routes(store, monkeypatch):
    from vt import brand
    from vt.server.app import app

    store.all_channels()
    calls = {}

    def piece(ch, kind, **kw):
        calls["piece"] = (ch.id, kind, kw)
        out = ch.folder() / "pieces" / f"{kind}.webm"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(b"x")
        return out

    def thumbs(ch, words, out_dir, **kw):
        out_dir.mkdir(parents=True, exist_ok=True)
        made = [out_dir / f"thumb-{i}.jpg" for i in (1, 2, 3)]
        for f in made:
            f.write_bytes(b"x")
        return made

    monkeypatch.setattr(brand, "render_piece", piece)
    monkeypatch.setattr(brand, "thumbnails", thumbs)
    c = TestClient(app)
    r = c.post("/api/channels/atanu/pieces", json={"kind": "sting", "aspect": "9:16"})
    assert r.status_code == 200 and "after the hook" in r.json()["note"] and calls["piece"][1] == "sting"
    assert c.post("/api/channels/atanu/pieces", json={"kind": "nope"}).status_code == 422
    r = c.post("/api/channels/atanu/thumbnails", json={"words": "one two three four five six", "highlight": ""})
    j = r.json()
    assert len(j["thumbnails"]) == 3 and any("six" in n or "6 words" in n for n in j["notes"])
    assert len(c.get("/api/channels/atanu").json()["files"]) == 4


def test_piece_pages_use_the_channel_colours_and_keep_bangla(store, tmp_path):
    from vt import brand

    ch = store.get("atanu")
    folder, seconds, clear = brand.piece_page(tmp_path / "p", ch, "chapter", series="cse-er-pothe", number="পর্ব ৩", title="অ্যালগরিদম")
    page = (folder / "index.html").read_text(encoding="utf-8")
    accent = next(s for s in ch.series if s.id == "cse-er-pothe").accent
    assert "অ্যালগরিদম" in page and accent.lower() in page.lower() and seconds > 0 and clear
    assert 'data-composition-id="root"' in page
    assert brand.thumbnail_notes("এক দুই তিন", "দুই") == []
    assert brand.thumbnail_notes("a b c", "") and brand.thumbnail_notes("a b c", "z")

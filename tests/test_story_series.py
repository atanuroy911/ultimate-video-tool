"""Story series and route maps (PLAN-CREATOR-KIT CK4): places by name in English and Bangla, a route that travels between them, a series' own photos
with their day and place, and the notes that keep a true story true."""
import json

import numpy as np
import pytest
import soundfile as sf
from fastapi.testclient import TestClient
from PIL import Image

from vt import routemap as R


@pytest.fixture()
def store(projects_dir, tmp_path, monkeypatch):
    from vt import channels, paths

    (tmp_path / "data").mkdir()
    monkeypatch.setattr(paths, "DATA", tmp_path / "data")
    return channels


@pytest.fixture()
def wav(tmp_path):
    f = tmp_path / "in.wav"
    sf.write(f, np.zeros(16000, dtype="float32"), 16000)
    return f


def photo(path, *, day="2019:09:03 10:20:30", at=(25.05, 102.70), size=(400, 300), turn=None):
    im, ex = Image.new("RGB", size, "#88aacc"), Image.Exif()
    if day:
        ex.get_ifd(0x8769)[36867] = day
    if at:
        g = ex.get_ifd(0x8825)
        dms = lambda v: (float(int(v)), float(int(v % 1 * 60)), round(v * 3600 % 60, 2))
        g[1], g[2], g[3], g[4] = "N", dms(at[0]), "E", dms(at[1])
    if turn:
        ex[274] = turn
    im.save(path, exif=ex)
    return path


# ---------------------------------------------------------------- places
@pytest.mark.parametrize("typed,name,country", [
    ("ঢাকা", "Dhaka", "Bangladesh"), ("কুনমিং", "Kunming", "China"), ("গানঝৌ", "Ganzhou", "China"), ("চীন", "China", "China"), ("Chittagong", "Chattogram", "Bangladesh"),
    ("cox's bazar", "Cox's Bazar", "Bangladesh"), ("Hyderabad, Pakistan", "Hyderabad", "Pakistan"), ("Hyderabad", "Hyderabad", "India"), ("আমার ক্যাম্পাস | Kunming", "Kunming", "China")])
def test_a_place_is_found_as_it_is_said(typed, name, country):
    p = R.find(typed)
    assert (p["name"], p["country"]) == (name, country)
    assert p["label"] == typed.split("|")[0].split(",")[0].strip()          # the map writes what was typed


def test_a_position_works_and_an_unknown_place_is_named_not_guessed():
    p = R.find("Our first flat | 25.07, 102.68")
    assert p["label"] == "Our first flat" and p["lat"] == 25.07
    assert R.find("Nowhereville") is None and R.find("X | 95, 10") is None
    assert R.draw(["ঢাকা", "Nowhereville"], 1)["missing"] == ["Nowhereville"]


@pytest.mark.parametrize("ratio", [9 / 16, 1, 16 / 9])
@pytest.mark.parametrize("stops", [["সিলেট"], ["Dhaka", "Kunming", "Ganzhou"], ["Dhaka", "Chattogram", "Cox's Bazar"], ["Tokyo", "Los Angeles"], ["Dhaka", "Dubai", "London", "New York", "Los Angeles"]])
def test_every_pin_and_name_is_in_the_picture(ratio, stops):
    m = R.draw(stops, ratio, .8)
    assert len(m["stops"]) == len(stops) and len(m["legs"]) == len(stops) - 1 and m["land"] + m["hot"]
    for s in m["stops"]:
        assert 0 <= s["x"] <= m["w"] and 0 <= s["y"] <= m["h"] * .85
        assert m["fs"] * .4 <= s["lx"] <= m["w"] - m["fs"] * .4 and 0 < s["ly"] < m["h"]
    assert len(json.dumps(m)) < 260_000


def test_the_route_goes_the_short_way_round():
    a, b = R.draw(["Tokyo", "Los Angeles"], 1)["stops"]
    assert b["x"] > a["x"]                                                    # east across the Pacific
    a, _, _, _, e = R.draw(["Dhaka", "Dubai", "London", "New York", "Los Angeles"], 1)["stops"]
    assert e["x"] < a["x"]                                                    # west across the Atlantic


def test_a_director_is_told_which_place_is_not_on_the_map():
    from vt.schema import RouteMap

    assert RouteMap(stops=["ঢাকা", "কুনমিং"], at_word="w1").stops
    with pytest.raises(ValueError, match="Nowhereville.*latitude"):
        RouteMap(stops=["ঢাকা", "Nowhereville"], at_word="w1")


def test_the_map_reaches_the_page_both_ways(tmp_path):
    from vt.compose import showcase

    page, _ = showcase.build(tmp_path, "9:16", "paper", ["route_map"])
    data = json.loads((page.parent / "data.json").read_text(encoding="utf-8"))
    assert len(data["scenes"][0]["elements"][0]["map"]["stops"]) == 3
    assert "vt-map.js" in page.read_text(encoding="utf-8") and (page.parent / "runtime" / "vt-map.js").exists()
    g = R.attach({"type": "graphic", "preset": "route-map", "text": "Dhaka\nKunming"}, 16 / 9)
    assert [s["label"] for s in g["map"]["stops"]] == ["Dhaka", "Kunming"]
    assert "map" not in R.attach({"type": "graphic", "preset": "confetti", "text": ""}, 1)


# ---------------------------------------------------------------- a series' photos
def test_a_photo_brings_its_day_and_town_and_stands_upright(store, tmp_path):
    from vt.director.media import add_media, shot_facts

    b = store.bin_of(store.get("atanu"), "cse-er-pothe")
    m = add_media(b, photo(tmp_path / "a.jpg", turn=6))
    assert m.taken == "2019-09-03" and m.place == "Kunming, China" and (m.width, m.height) == (300, 400)
    assert shot_facts(photo(tmp_path / "b.jpg", day="", at=None)) == {"taken": ""}
    (tmp_path / "c.jpg").write_bytes(b"not a picture")
    assert shot_facts(tmp_path / "c.jpg") == {"taken": ""}


def test_a_new_episode_starts_with_the_photos_of_its_series(store, wav, tmp_path):
    from vt.director.media import add_media, remove_media
    from vt.project import Project

    b = store.bin_of(store.get("atanu"), "cse-er-pothe")
    m = add_media(b, photo(tmp_path / "gate.jpg"), caption="the campus gate")
    p = Project.create("Episode 1", wav, options={"channel": "atanu", "series": "cse-er-pothe"})
    got = p.meta().media
    assert [x.id for x in got] == [m.id] and got[0].place == "Kunming, China" and got[0].source == "series" and (p.dir / got[0].file).is_file()
    remove_media(p, m.id)
    assert (b.dir / m.file).is_file()                                         # taking it out of one video leaves the series alone
    assert not Project.create("Other", wav, options={"channel": "atanu", "series": "core"}).meta().media
    assert not Project.create("No series", wav, options={"channel": "atanu"}).meta().media


def test_series_photos_are_not_scattered_where_the_words_do_not_name_them():
    from vt.director import archetypes as A
    from vt.director import plan
    from vt.schema import MediaItem, Word

    groups = [A.Group(facts=[]) for _ in range(3)]
    for g, t in zip(groups, ("we landed in kunming", "money was short", "exams began")):
        object.__setattr__(g, "facts", [type("F", (), {"words": [Word(id="w", text=x, start=0, end=1) for x in t.split()], "role": "", "roles": set(), "beat": None})()])
    named = MediaItem(id="p1", file="a.jpg", place="Kunming, China", source="series", width=4, height=3)
    other = MediaItem(id="p2", file="b.jpg", source="series", width=4, height=3)
    fn = plan.assign_media
    fn(groups, [named, other])
    assert [g.media_id for g in groups] == ["p1", None, None]


def test_the_series_routes(store, tmp_path):
    from vt.server.app import app

    c = TestClient(app)
    u = "/api/channels/atanu/series/cse-er-pothe/media"
    with open(photo(tmp_path / "x.jpg"), "rb") as f:
        m = c.post(u, files={"file": ("x.jpg", f, "image/jpeg")}).json()
    assert m["place"] == "Kunming, China" and c.get(m["url"]).status_code == 200
    assert c.patch(f"{u}/{m['id']}", json={"place": "কুনমিং", "taken": "2019", "caption": "gate"}).json()["place"] == "কুনমিং"
    assert c.get(u).json()[0]["taken"] == "2019"
    assert c.post(u, files={"file": ("x.txt", b"hi", "text/plain")}).status_code == 422
    assert c.delete(f"{u}/{m['id']}").json() == {"ok": True} and c.get(u).json() == []
    assert c.get("/api/channels/atanu/series/none/media").status_code == 404
    r = c.get("/api/places", params={"q": "ঢাকা\nKunm"}).json()
    assert r["stops"][0]["found"]["name"] == "Dhaka" and r["suggest"][0]["name"] == "Kunming"


# ---------------------------------------------------------------- honesty
def test_every_director_reads_how_to_keep_a_true_story_true():
    from vt.house_rules import prompt

    for scope in ("plan", "story", "cartoon"):
        assert "Reconstruction" in prompt(scope) and "আমার সময়ে" in prompt(scope)


def test_what_may_have_changed_is_listed_before_posting(monkeypatch):
    from vt.ai import publish

    word = type("W", (), {"text": "The visa fee was 5000 taka"})()
    proj = type("P", (), {"transcript": lambda s: type("T", (), {"kept": lambda s: [word]})(), "meta": lambda s: type("M", (), {"language": "en"})()})()
    kit = {"title": "T", "description": "D", "hashtags": ["a", "b", "c"], "hook": "H"}
    monkeypatch.setattr(publish, "complete_json", lambda *a, **k: {**kit, "check": ["the visa fee", " "]})
    assert publish.metadata(proj)["check"] == ["the visa fee"]
    monkeypatch.setattr(publish, "complete_json", lambda *a, **k: dict(kit))
    assert publish.metadata(proj)["check"] == []

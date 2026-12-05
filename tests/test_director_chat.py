"""Talking to the director (vt/script/chat.py and /api/projects/{pid}/director/chat)."""
import copy
import threading

from vt import ai
from vt.script import chat
from vt.script.models import VideoScript
from vt.util import read_json


def _stick(p):
    from vt.script.rules_stick import rules_script
    from vt.script.service import apply_script, set_script_kind

    set_script_kind(p, "stick")
    s = rules_script(p.transcript(), p.beats(), p.scenes(), kind="stick", language=p.meta().language, aspect=p.meta().aspect)
    assert apply_script(p, s.model_dump(by_alias=True, exclude_none=True), planner="rules", compose=False)["ok"]
    return s


def test_a_request_changes_the_plan_and_says_what_changed(ref, monkeypatch):
    from vt.project import Project

    p = Project("reference")
    cur = _stick(p)
    want = cur.model_dump(by_alias=True, exclude_none=True)
    want["cast"][0]["style"]["height"] = "elder"                       # "the narrator should be an old man"
    seen = {}

    def fake(user, schema, **k):
        seen["user"] = user
        return want

    monkeypatch.setattr(ai, "complete_json", fake)
    monkeypatch.setattr("vt.pipeline.compose_all", lambda p: None)
    res = chat.talk(p, "make the narrator an old man", provider=ai.FakeProvider({}))
    assert res["ok"] and "New look for" in res["reply"]
    assert res["previous_plan"] and res["previous_state"]
    assert res["changed_scenes"] == [s.id for s in p.scenes().scenes] and res["removed_scenes"] == []
    assert res["previous_plan"] == read_json(p.dir / "scenes.prev.json")
    assert "REQUEST FROM THE PERSON: make the narrator an old man" in seen["user"] and "CURRENT SCRIPT" in seen["user"]
    assert VideoScript.model_validate(read_json(p.dir / "video_script.json")).cast[0].style.height == "elder"
    h = chat.history(p)
    assert [m["from"] for m in h] == ["person", "director"] and (p.dir / "scenes.prev.json").exists()     # undo keeps the previous plan


def test_no_ai_is_a_plain_error_not_a_crash(ref, monkeypatch):
    from fastapi.testclient import TestClient

    import vt.server.app as A

    with TestClient(A.app) as c:
        assert c.post("/api/projects/reference/director/chat", json={"message": "  "}).status_code == 400
        assert c.get("/api/projects/reference/director").json()["messages"] == []


def test_a_timeline_edit_made_while_the_director_works_is_never_overwritten(ref, monkeypatch):
    from vt.project import Project

    p = Project("reference")
    cur = _stick(p)
    want = cur.model_dump(by_alias=True, exclude_none=True)
    want["cast"][0]["style"]["height"] = "elder"

    def fake(user, schema, **kwargs):
        latest = p.scenes()
        assert latest
        p.save_scenes(latest.model_copy(update={"planner": "manual"}))
        return want

    monkeypatch.setattr(ai, "complete_json", fake)
    monkeypatch.setattr("vt.pipeline.compose_all", lambda p: None)
    res = chat.talk(p, "make the narrator an old man", provider=ai.FakeProvider({}))
    assert not res["ok"] and "edited while I was working" in res["reply"]
    assert p.scenes().planner == "manual" and res["previous_plan"] is None and res["changed_scenes"] == []


def test_director_state_round_trip_restores_the_script_and_plan_together(ref, monkeypatch):
    from vt.project import Project

    p = Project("reference")
    cur = _stick(p)
    p.update_meta(status="review")
    before = chat.director_state(p)
    want = cur.model_dump(by_alias=True, exclude_none=True)
    want["cast"][0]["style"]["height"] = "elder"
    monkeypatch.setattr(ai, "complete_json", lambda *args, **kwargs: want)
    monkeypatch.setattr("vt.pipeline.compose_all", lambda p: None)
    result = chat.talk(p, "make the narrator an old man", provider=ai.FakeProvider({}))
    after = chat.director_state(p)
    assert result["ok"] and after != before

    chat.restore_director_state(p, result["previous_state"])
    assert chat.director_state(p) == before
    chat.restore_director_state(p, after)
    assert chat.director_state(p) == after


def test_undo_puts_back_an_older_script_exactly_as_it_was(ref):
    """A script saved before 'shots' existed came back from Undo with "shots": [] added (e2e/occ_director_chat.mjs saw the two differ)."""
    from vt.project import Project
    from vt.util import read_json, write_json

    p = Project("reference")
    old = _stick(p).model_dump(by_alias=True, exclude_none=True)
    old.pop("shots", None)
    write_json(p.dir / "video_script.json", old)
    kept = chat.director_state(p)
    write_json(p.dir / "video_script.json", {**old, "planner": "someone else"})
    chat.restore_director_state(p, kept)
    assert read_json(p.dir / "video_script.json") == old


def test_compiled_plan_change_markers_include_reorders_globals_and_removals(ref):
    from vt.project import Project

    p = Project("reference")
    _stick(p)
    old = p.scenes()
    assert old and len(old.scenes) > 1
    reordered = old.model_copy(update={"scenes": list(reversed(old.scenes))})
    touched, removed = chat.changed_plan_scenes(old, reordered)
    assert touched == [s.id for i, s in enumerate(reordered.scenes) if s.id != old.scenes[i].id] and removed == []

    themed = old.model_copy(update={"theme": old.theme + "-changed"})
    touched, removed = chat.changed_plan_scenes(old, themed)
    assert touched == [s.id for s in themed.scenes] and removed == []

    shorter = old.model_copy(update={"scenes": old.scenes[:-1]})
    touched, removed = chat.changed_plan_scenes(old, shorter)
    assert touched == [] and removed == [old.scenes[-1].id]


def test_apply_script_compare_and_commit_is_locked(ref, monkeypatch):
    from vt.project import Project
    from vt.script import service

    p = Project("reference")
    script = _stick(p)
    expected = p.scenes().model_dump(exclude_none=True)
    wanted = script.model_dump(by_alias=True, exclude_none=True)
    wanted["cast"][0]["style"]["height"] = "elder"
    inside_commit = threading.Event()
    release_commit = threading.Event()
    original_write = service.write_json

    def paused_write(path, value):
        if path.name == "video_script.json" and not inside_commit.is_set():
            inside_commit.set()
            assert release_commit.wait(3)
        return original_write(path, value)

    monkeypatch.setattr(service, "write_json", paused_write)
    director_result = {}
    user_finished = threading.Event()

    def director():
        director_result.update(service.apply_script(p, wanted, planner="claude", compose=False, expected_plan=expected))

    def user_edit():
        with p.scenes_lock():
            latest = p.scenes()
            p.save_scenes(latest.model_copy(update={"planner": "manual"}))
        user_finished.set()

    director_thread = threading.Thread(target=director)
    director_thread.start()
    assert inside_commit.wait(3)
    user_thread = threading.Thread(target=user_edit)
    user_thread.start()
    assert not user_finished.wait(0.1), "a plan writer entered halfway through the Director's compare-and-commit"
    release_commit.set()
    director_thread.join(3)
    user_thread.join(3)
    assert director_result["ok"] and user_finished.is_set() and p.scenes().planner == "manual"


def test_director_state_route_rolls_back_when_compose_fails(ref, monkeypatch):
    from fastapi.testclient import TestClient

    import vt.server.app as A
    from vt.project import Project
    from vt.util import write_json

    p = Project("reference")
    _stick(p)
    p.update_meta(status="review")
    before = chat.director_state(p)
    target = copy.deepcopy(before)
    target["plan"]["planner"] = "manual"
    target["status"] = "planned"
    backup = copy.deepcopy(before["plan"])
    write_json(p.dir / "scenes.prev.json", backup)

    def fail_compose(project):
        raise RuntimeError("compose failed for the test")

    monkeypatch.setattr("vt.server.core.compose_all", fail_compose)
    with TestClient(A.app) as client:
        response = client.put("/api/projects/reference/director/state", json={"state": target})
    assert response.status_code == 500
    assert chat.director_state(p) == before
    assert read_json(p.dir / "scenes.prev.json") == backup


def test_the_director_sees_the_pictures_under_the_regions_pointed_at(ref, monkeypatch):
    """W13.3: a region the person pointed at goes to the director with its picture, when the AI can look at pictures."""
    from vt.project import Project
    from vt.server import decisions_routes, shot_routes

    p = Project("reference")
    cur = _stick(p)
    seen = {}

    def fake(user, schema, images=None, **k):
        seen["user"], seen["images"] = user, images
        return cur.model_dump(by_alias=True, exclude_none=True)

    monkeypatch.setattr(ai, "complete_json", fake)
    monkeypatch.setattr("vt.pipeline.compose_all", lambda p: None)
    cuts = []
    monkeypatch.setattr(shot_routes, "region_picture", lambda p, t, x, y, w, h: cuts.append((t, x, y, w, h)) or b"PNG%d" % len(cuts))
    refs = [{"kind": "scene", "scene": "s1"}, {"kind": "region", "t": 2.5, "box": {"x": 10, "y": 20, "w": 300, "h": 200}, "label": "Region at 0:02.5"},
            {"kind": "region", "t": 3.0}]                                     # a region without a box has no picture
    monkeypatch.setattr(ai, "current_provider", lambda: ai.FakeProvider({}))
    pictures = decisions_routes.region_pictures(p, refs)
    assert pictures == [b"PNG1"] and cuts == [(2.5, 10, 20, 300, 200)]
    chat.talk(p, "make [2] calmer", provider=ai.FakeProvider({}), images=pictures)
    assert seen["images"] == [b"PNG1"] and "attached picture shows what the person pointed at" in seen["user"]

    class Blind(ai.FakeProvider):
        supports_images = False
    monkeypatch.setattr(ai, "current_provider", lambda: Blind({}))
    assert decisions_routes.region_pictures(p, refs) == []                                   # an AI that cannot look gets the numbers only
    chat.talk(p, "make [2] calmer", provider=Blind({}), images=[b"PNG1"])
    assert not seen["images"] and "attached picture" not in seen["user"]


def test_the_director_is_told_what_the_person_changed_since_its_script(ref, monkeypatch):
    """A scene edited or removed on the timeline after the script was directed is shown to the director as it is now, so its answer keeps it
    (before, the stale script came back and undid the person's edits)."""
    from vt.project import Project

    p = Project("reference")
    cur = _stick(p)
    seen = {}

    def fake(user, schema, images=None, **k):
        seen["user"] = user
        return cur.model_dump(by_alias=True, exclude_none=True)

    monkeypatch.setattr(ai, "complete_json", fake)
    monkeypatch.setattr("vt.pipeline.compose_all", lambda p: None)
    chat.talk(p, "nothing", provider=ai.FakeProvider({}))
    assert "CHANGED ON THE TIMELINE" not in seen["user"] and "it is on screen now" in seen["user"]
    sf = p.scenes()
    first, last = sf.scenes[0], sf.scenes[-1]
    first.tone = (first.tone + 1) % 6
    p.save_scenes(sf.model_copy(update={"scenes": [first] + sf.scenes[1:-1]}))             # one scene edited, the last one removed
    chat.talk(p, "make it calmer", provider=ai.FakeProvider({}))
    since = seen["user"].split("CHANGED ON THE TIMELINE SINCE THIS SCRIPT", 1)[1].split("REQUEST FROM THE PERSON", 1)[0]
    assert f'"scene": "{first.id}", "change": "edited"' in since and f'"tone": {first.tone}' in since
    assert f'"scene": "{last.id}", "change": "removed by the person' in since
    assert "the person has changed some scenes since" in seen["user"]


def test_a_scene_keeps_a_shot_the_video_already_has(ref, monkeypatch):
    """The director's answer may name a shot the video already has (shots/<id>/) without writing it again; before, the repair left it out."""
    from vt import shots as SH
    from vt.project import Project

    p = Project("reference")
    cur = _stick(p)
    want = cur.model_dump(by_alias=True, exclude_none=True)
    want["scenes"][0]["shot"] = "steps"
    monkeypatch.setattr(SH, "list_shots", lambda p: [{"id": "steps"}])
    got = {}

    def fake(user, schema, images=None, repair=None, check=None, **k):
        data = repair(copy.deepcopy(want))
        got["errors"] = check(data)
        got["shot"] = data["scenes"][0].get("shot")
        return data

    monkeypatch.setattr(ai, "complete_json", fake)
    monkeypatch.setattr("vt.pipeline.compose_all", lambda p: None)
    monkeypatch.setattr("vt.script.service.apply_script", lambda *a, **k: {"ok": True})
    try:
        chat.talk(p, "keep it", provider=ai.FakeProvider({}))
    except Exception:
        pass                                                                    # what happens after the answer is not this test's
    assert got["shot"] == "steps" and not [e for e in got["errors"] if "shot" in e]


def test_a_scene_start_the_person_dragged_survives_a_director_answer(ref, monkeypatch):
    """The script has no place for a scene's exact start; a scene the director kept on the same sentences keeps the start the person set."""
    from vt.project import Project

    p = Project("reference")
    cur = _stick(p)
    sf = p.scenes()
    second = sf.scenes[1]
    first_beat = next(b for b in p.beats().beats if b.id == second.beats[0])
    moved = round(first_beat.start + 0.05, 3)
    p.save_scenes(sf.model_copy(update={"scenes": [sf.scenes[0], second.model_copy(update={"start": moved})] + sf.scenes[2:]}))
    monkeypatch.setattr(ai, "complete_json", lambda user, schema, **k: cur.model_dump(by_alias=True, exclude_none=True))
    monkeypatch.setattr("vt.pipeline.compose_all", lambda p: None)
    res = chat.talk(p, "keep it as it is", provider=ai.FakeProvider({}))
    assert res["ok"] and p.scenes().scenes[1].start == moved


def test_an_element_placed_by_hand_keeps_its_place_and_look_after_a_director_answer(ref, monkeypatch):
    """Decision 9: the person moves, sizes, turns and styles an element on the canvas; a Director answer that keeps the element keeps all of it
    (the script has no place for these, so before they went back to the defaults)."""
    from vt.project import Project

    p = Project("reference")
    cur = _stick(p)
    sf = p.scenes()
    i, sc = next((i, s) for i, s in enumerate(sf.scenes) if s.elements)
    hand = {"edited": True, "x": 0.31, "y": 0.62, "scale": 1.4, "rotation": -8.0, "opacity": 0.8, "css": {"color": "#ff0000"}}
    moved = sc.elements[0].model_copy(update=hand)
    scenes = list(sf.scenes)
    scenes[i] = sc.model_copy(update={"elements": [moved] + list(sc.elements[1:])})
    p.save_scenes(sf.model_copy(update={"scenes": scenes}))
    monkeypatch.setattr(ai, "complete_json", lambda user, schema, **k: cur.model_dump(by_alias=True, exclude_none=True))
    monkeypatch.setattr("vt.pipeline.compose_all", lambda p: None)
    assert chat.talk(p, "keep it as it is", provider=ai.FakeProvider({}))["ok"]
    el = p.scenes().scenes[i].elements[0]
    assert {k: getattr(el, k) for k in hand} == hand
    assert all(not e.edited for e in p.scenes().scenes[i].elements[1:])        # only the element the person touched

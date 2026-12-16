"""G1/G4 (docs/plans/PLAN-SCENE-TOOLS.MD): pictures for one scene. The picture engine is a stand-in here (it writes a small PNG into the media bin)."""
from __future__ import annotations

import pytest
from PIL import Image


@pytest.fixture()
def engine(monkeypatch, tmp_path):
    from vt import comfy

    made = []

    class Client:
        def __init__(self, url):
            self.url = url

        def object_info(self):
            return {}

        def close(self):
            pass

    class WF:
        label = "Stand-in picture model"

    def still(project, client, workflow, prompt, *, aspect, seed, caption, scene, checked, cancelled, progress):
        from vt.director.media import add_media

        if "fail" in prompt and seed % 2:
            raise comfy.ComfyError("the stand-in failed this one", kind="failed")
        f = tmp_path / f"still-{seed}.png"
        Image.new("RGB", (32, 48), (seed % 255, 80, 120)).save(f)
        item = add_media(project, f, caption=caption, tags=["generated", "still"], source="comfyui", licence="generated locally")
        made.append(seed)
        progress(1.0, "done")
        return item, {"seed": seed, "seconds_taken": 0.1}

    monkeypatch.setattr(comfy, "ComfyClient", Client)
    monkeypatch.setattr(comfy, "picture_workflow", lambda recipe="", object_info=None: WF())
    monkeypatch.setattr(comfy, "generate_still", still)
    return made


def test_a_run_of_pictures_for_a_scene_is_kept_and_a_picture_can_be_forgotten(ref, engine):
    from vt import scene_gen as G

    sid = ref.scenes().scenes[0].id
    assert G.scene_words(ref, sid)
    assert "illustration" in G.suggest_prompt(ref, sid)
    run = G.generate(ref, sid, "a lighthouse at dusk", count=3, seed=100)
    assert [i["seed"] for i in run["items"]] == [100, 101, 102] and all(i.get("media") for i in run["items"])
    h = G.history(ref, sid)
    assert h["runs"][0]["prompt"] == "a lighthouse at dusk" and h["runs"][0]["model"] == "Stand-in picture model"
    gone = run["items"][1]["media"]
    h = G.forget(ref, sid, gone)
    assert [i["media"] for i in h["runs"][0]["items"]] == [run["items"][0]["media"], run["items"][2]["media"]]
    assert any(m.id == gone for m in ref.meta().media), "forgetting a candidate keeps the picture in the media bin"


def test_a_failed_picture_is_named_and_the_rest_still_come(ref, engine):
    from vt import scene_gen as G

    sid = ref.scenes().scenes[0].id
    run = G.generate(ref, sid, "fail sometimes", count=4, seed=10)
    assert [bool(i.get("media")) for i in run["items"]] == [True, False, True, False]
    assert "stand-in failed" in run["items"][1]["error"]
    with pytest.raises(G.GenError, match="Write what"):
        G.generate(ref, sid, "  ", count=1)
    with pytest.raises(G.GenError, match="no scene"):
        G.generate(ref, "nope", "a cat", count=1)


def test_the_api_lists_makes_and_uses_pictures(ref, engine):
    import time

    from fastapi.testclient import TestClient

    from vt.server.app import app

    sid = ref.scenes().scenes[0].id
    with TestClient(app) as c:
        got = c.get(f"/api/projects/{ref.id}/scenes/{sid}/pictures").json()
        assert got["runs"] == [] and got["prompt"] and got["models"]
        job = c.post(f"/api/projects/{ref.id}/scenes/{sid}/pictures", json={"prompt": "a lighthouse at dusk", "count": 2, "seed": 7}).json()
        for _ in range(100):
            j = c.get(f"/api/jobs/{job['id']}").json()
            if j["status"] in ("done", "error"):
                break
            time.sleep(0.05)
        assert j["status"] == "done", j
        runs = c.get(f"/api/projects/{ref.id}/scenes/{sid}/pictures").json()["runs"]
        media = runs[0]["items"][0]["media"]
        used = c.post(f"/api/projects/{ref.id}/scenes/{sid}/pictures/use", json={"media": media})
        assert used.status_code == 200, used.text
        sc = next(s for s in ref.scenes().scenes if s.id == sid)
        assert media in sc.model_dump_json(), "the scene now shows the chosen picture"
        assert c.post(f"/api/projects/{ref.id}/scenes/{sid}/pictures/use", json={"media": "nope"}).status_code == 404


def test_a_picture_made_to_move_is_kept_as_a_clip_next_to_it(ref, engine, monkeypatch, tmp_path):
    """G2: "Make it move" turns one of the scene's pictures into a clip (the stand-in engine leaves a file in the media bin)."""
    from vt import comfy
    from vt import scene_gen as G

    class Video:
        id, label, sizes = "stand_in_i2v", "Stand-in clip model", {"9:16": [480, 832], "16:9": [832, 480], "1:1": [512, 512]}

        def problems(self, info):
            return []

    asked = {}

    def clip(project, client, workflow, image, prompt, *, aspect, seconds, seed, caption, scene, source_media, focus, progress, cancelled):
        from vt.director.media import add_media

        asked.update(image=str(image), prompt=prompt, seconds=seconds, source=source_media)
        f = tmp_path / "clip.png"
        Image.new("RGB", (32, 48), (1, 2, 3)).save(f)                  # stands for the clip file
        return add_media(project, f, caption=caption, tags=["generated"], source="comfyui", licence="generated locally"), {"seed": 5, "seconds_taken": 2.0}

    monkeypatch.setattr(comfy, "list_workflows", lambda kind="video": [Video()])
    monkeypatch.setattr(comfy, "generate_clip", clip)
    sid = ref.scenes().scenes[0].id
    pic = G.generate(ref, sid, "a lighthouse at dusk", count=1, seed=1)["items"][0]["media"]
    run = G.animate(ref, sid, pic, seconds=12)
    assert run["kind"] == "clip" and run["from"] == pic and run["model"] == "Stand-in clip model"
    assert asked["prompt"] == "a lighthouse at dusk", "the clip keeps the picture's prompt when none is given"
    assert asked["seconds"] == 8.0 and asked["source"] == pic
    h = G.history(ref, sid)
    assert h["runs"][0]["items"][0]["kind"] == "clip" and h["runs"][0]["items"][0]["from"] == pic
    with pytest.raises(G.GenError):
        G.animate(ref, sid, "nope")


def test_prompts_are_written_for_the_scene_from_what_is_said(ref):
    """G3: the AI chosen in Settings writes different prompts from the scene's words; repeats are dropped; with no AI it says so plainly."""
    from vt import scene_gen as G
    from vt.ai.providers import AIUnavailable, FakeProvider

    sid = ref.scenes().scenes[1].id
    words = G.scene_words(ref, sid)
    fake = FakeProvider([{"prompts": [{"idea": "Close-up", "prompt": "A close-up of a hand holding a phone, soft light, plain grey wall behind."},
                                      {"idea": "Same again", "prompt": "a close-up of a hand holding a phone, soft light, plain grey wall behind."},
                                      {"idea": "Wide view", "prompt": "A wide view of a small kitchen in the morning, a woman of thirty in a blue shirt."}]}])
    got = G.write_prompts(ref, sid, 3, note="warm colours", provider=fake)
    assert [g["idea"] for g in got] == ["Close-up", "Wide view"], "a repeated prompt is dropped"
    asked = fake.calls[0]["prompt"]
    assert words[:40] in asked and "warm colours" in asked and "Write 3 picture prompts" in asked
    assert "self-contained" in asked and "No writing" in asked
    with pytest.raises(G.GenError, match="No AI could write prompts"):
        G.write_prompts(ref, sid, 2, provider=FakeProvider([AIUnavailable("the local AI is off")]))


def test_one_picture_from_each_written_prompt(ref, engine):
    """G3: "Draw all" makes one picture from each prompt in one run; each picture keeps its own prompt (Redraw uses it)."""
    from vt import scene_gen as G

    sid = ref.scenes().scenes[0].id
    run = G.generate(ref, sid, "", prompts=["a red kite over a field", "  ", "a boy reading under a tree"], seed=10)
    assert run["count"] == 2 and [i["prompt"] for i in run["items"]] == ["a red kite over a field", "a boy reading under a tree"]
    assert [m.caption for m in ref.meta().media if m.id in {i["media"] for i in run["items"]}] == ["a red kite over a field", "a boy reading under a tree"]


def test_the_outline_beside_the_studio_says_which_examples_have_b_roll(ref):
    """O7: the talk's examples with their scenes, and whether any of those scenes shows B-roll (else the example stays on the speaker)."""
    from vt.server.insight_routes import outline_view, retention_view
    from vt.util import write_json

    assert outline_view(ref) is None, "no outline: nothing to show"
    sf = ref.scenes()
    beats = {b.id: b for b in ref.beats().beats}
    first = sf.scenes[0]
    t0, t1 = beats[first.beats[0]].start, beats[first.beats[-1]].end
    write_json(ref.dir / "talk_outline.json", {"sections": [{"first": 1, "last": 3, "point": "The opening", "start": t0, "end": t1}],
                                               "examples": [{"kind": "case", "about": "A watch", "show": "a watch on a wrist", "start": t0, "end": t1}],
                                               "keep_on_speaker": [], "summary": "s"})
    o = outline_view(ref)
    assert o["sections"][0]["point"] == "The opening"
    assert o["examples"][0]["scenes"][0] == first.id and isinstance(o["examples"][0]["broll"], bool)
    assert o["covered"] == sum(1 for e in o["examples"] if e["broll"])
    assert retention_view(ref) is None or "checked" in retention_view(ref)


def test_failed_attempts_can_be_cleared(ref, engine):
    from vt import scene_gen as G

    sid = ref.scenes().scenes[0].id
    G.generate(ref, sid, "fail some of these", count=2, seed=1)                     # the stand-in fails odd seeds
    assert any(i.get("error") for r in G.history(ref, sid)["runs"] for i in r["items"])
    h = G.forget(ref, sid, "failed")
    assert not any(i.get("error") for r in h["runs"] for i in r["items"]) and any(i.get("media") for r in h["runs"] for i in r["items"])


def test_a_change_between_the_clip_model_and_the_picture_model_is_said(ref, engine):
    """On a small card the engine unloads one model kind and loads the other, which takes minutes: the job says so, once, when the kind changes."""
    from vt import scene_gen as G

    G._LAST["kind"] = None
    assert G.switching_note("still") == "", "nothing drawn before: no switch"
    assert G.switching_note("still") == "", "the same kind again: no switch"
    assert "picture model after a clip" in G.switching_note("clip").replace("clip model after pictures", "picture model after a clip")
    said = []
    sid = ref.scenes().scenes[0].id
    G.generate(ref, sid, "a lighthouse at dusk", count=2, seed=7, progress=lambda f, m: said.append(m))
    assert said[0].startswith("Loading the picture model after a clip"), said[:2]
    said.clear()
    G.generate(ref, sid, "a lighthouse at dusk", count=1, seed=9, progress=lambda f, m: said.append(m))
    assert not any(m.startswith("Loading") for m in said), "pictures after pictures: nothing to wait for"
    G._LAST["kind"] = None


def test_a_new_picture_can_follow_pictures_of_the_media_bin(ref, engine, monkeypatch, tmp_path):
    """The reference is sent to the engine at a size the model works in and joined to the prompt on both sides; a model that cannot follow one says so."""
    from vt import comfy
    from vt import scene_gen as G
    from vt.comfy.workflows import load_workflow
    from vt.director.media import add_media

    sid = ref.scenes().scenes[0].id
    ids = []
    for n in (1, 2):
        Image.new("RGB", (3000, 2000), (200, 40 * n, 30)).save(tmp_path / f"ref{n}.png")
        ids.append(add_media(ref, tmp_path / f"ref{n}.png", caption=f"reference {n}", tags=[], source="own", licence="own").id)
    sent, used = [], []

    def upload(self, path, name, overwrite=True):
        with Image.open(path) as im:
            sent.append((name, im.size))
        return name
    monkeypatch.setattr(comfy.ComfyClient, "upload_image", upload, raising=False)
    plain = comfy.generate_still
    monkeypatch.setattr(comfy, "generate_still", lambda project, client, workflow, prompt, **k: used.append(workflow) or plain(project, client, workflow, prompt, **k))
    monkeypatch.setattr(comfy, "picture_workflow", lambda recipe="", object_info=None: load_workflow("klein_t2i"))
    run = G.generate(ref, sid, "the same lamp, at night", count=1, seed=5, references=ids)
    assert run["references"] == ids and len({n for n, _ in sent}) == 2 and all(w % 16 == 0 and h % 16 == 0 and w * h <= 1024 * 1024 for _, (w, h) in sent)
    g = used[0].graph
    for side in ("positive", "negative"):                                   # guider <- second reference <- first reference <- the prompt
        last = g["6"]["inputs"][side]
        assert last == [f"ref2_{side}", 0] and g[f"ref2_{side}"]["inputs"]["conditioning"] == [f"ref1_{side}", 0]
        assert g[f"ref1_{side}"]["inputs"]["conditioning"] == (["4", 0] if side == "positive" else ["5", 0])
    assert load_workflow("klein_t2i").graph["6"]["inputs"]["positive"] == ["4", 0], "the graph on disk is untouched"

    monkeypatch.setattr(comfy, "picture_workflow", lambda recipe="", object_info=None: load_workflow("zimage_t2i"))
    with pytest.raises(G.GenError, match="cannot follow a reference"):
        G.generate(ref, sid, "the same lamp", count=1, recipe="zimage", references=ids)
    with pytest.raises(G.GenError, match="media bin"):
        G.generate(ref, sid, "the same lamp", count=1, references=["nope"])

"""Artifact history and invalidation must survive a changed source file."""
from vt.modules.workspace import Workspace


def test_artifact_ref_versions_and_staleness(tmp_path):
    ws = Workspace(tmp_path)
    source = ws.put_json("transcript.raw", {"words": [{"text": "first"}]}, call_id="c1")
    first = ws.put_json("audio.retakes", {"cuts": []}, call_id="c2",
                        inputs={"transcript.raw": source["hash"]})
    assert not ws.stale("audio.retakes")
    ws.put_json("transcript.raw", {"words": [{"text": "second"}]}, call_id="c3")
    assert ws.stale("audio.retakes")
    assert (tmp_path / ".artifact_versions" / "transcript.raw" / f"{source['hash']}.json").exists()
    assert ws.ref("audio.retakes")["hash"] == first["hash"]


def test_audio_input_does_not_count_as_source_video(tmp_path):
    ws = Workspace(tmp_path)
    (tmp_path / "input.wav").write_bytes(b"audio")
    assert ws.exists("source.audio")
    assert not ws.exists("source.video")
    (tmp_path / "input.mp4").write_bytes(b"video")
    assert ws.path_for("source.video").name == "input.mp4"


def test_old_versions_are_limited_by_size_and_the_last_one_stays(tmp_path, monkeypatch):
    import os

    from vt.modules import workspace

    box = tmp_path / "versions"
    box.mkdir()
    monkeypatch.setattr(workspace, "KEEP_VERSION_BYTES", 250)
    for i in range(5):
        file = box / f"v{i}.json"
        file.write_text("x" * 100, encoding="utf-8")
        os.utime(file, (1000 + i, 1000 + i))
    workspace._limit_versions(box, box / "v4.json")
    assert sorted(f.name for f in box.iterdir()) == ["v3.json", "v4.json"]
    monkeypatch.setattr(workspace, "KEEP_VERSION_BYTES", 10)
    workspace._limit_versions(box, box / "v3.json")                 # just saved, though its date is older (it came back through undo)
    assert [f.name for f in box.iterdir()] == ["v3.json"]

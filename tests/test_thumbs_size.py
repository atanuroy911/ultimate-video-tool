"""PLAN-RUST.MD R5: scene thumbnails are small JPEGs, not full 1080x1920 frames (each cost ~8 MB decoded in the editor)."""
from PIL import Image


def test_thumbnails_are_shrunk_to_640_on_the_long_side(projects_dir, tmp_path, monkeypatch):
    from vt import thumbs
    from vt.project import Project

    source = tmp_path / "talk.wav"
    source.write_bytes(b"RIFF")
    p = Project.create("small", source, language="en", theme="paper")
    comp = tmp_path / "comp"
    comp.mkdir()
    (comp / "index.html").write_text("<html></html>", encoding="utf-8")
    (comp / "data.json").write_text('{"scenes": [{"id": "s1", "start": 0, "end": 2, "elements": []}, {"id": "s2", "start": 2, "end": 4, "elements": []}]}', encoding="utf-8")
    monkeypatch.setattr(thumbs, "compose_project", lambda project, aspect: comp / "index.html")

    def drawing(folder, tmp, times):
        tmp.mkdir(parents=True, exist_ok=True)
        out = []
        for i, _ in enumerate(times):
            f = tmp / f"f{i}.png"
            Image.new("RGB", (1080, 1920), (200, 40, 40)).save(f)
            out.append(f)
        return out

    monkeypatch.setattr(thumbs, "snapshot", drawing)
    (thumbs.thumbs_dir(p, "9:16")).mkdir(parents=True)
    (thumbs.thumbs_dir(p, "9:16") / "s1-oldfullsize.png").write_bytes(b"old")      # a thumbnail from before: removed
    m = thumbs.make_thumbnails(p, "9:16")
    assert set(m["scenes"]) == {"s1", "s2"}
    files = sorted(thumbs.thumbs_dir(p, "9:16").glob("*.*"))
    assert [f.suffix for f in files if f.name != "manifest.json"] == [".jpg", ".jpg"]
    for name in m["scenes"].values():
        with Image.open(thumbs.thumbs_dir(p, "9:16") / name) as im:
            assert im.format == "JPEG" and im.size == (360, 640)
    assert thumbs.make_thumbnails(p, "9:16") == m                                    # unchanged scenes: the cached ones

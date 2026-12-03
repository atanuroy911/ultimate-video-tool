"""Deleting a project waits out a file Windows still holds open, instead of stopping halfway (seen when a test's copy left thumbs behind)."""
import threading

from vt.server.app import remove_folder


def test_a_file_open_for_a_moment_does_not_leave_the_folder_half_removed(tmp_path):
    folder = tmp_path / "proj"
    (folder / "thumbs").mkdir(parents=True)
    (folder / "project.json").write_text("{}", encoding="utf-8")
    held = (folder / "thumbs" / "s2.png").open("wb")        # on Windows an open file cannot be deleted
    held.write(b"png")
    threading.Timer(0.8, held.close).start()
    assert remove_folder(folder, pause=0.2)
    assert not folder.exists()


def test_gives_up_with_false_while_the_file_stays_open(tmp_path):
    import sys
    folder = tmp_path / "proj"
    folder.mkdir()
    with (folder / "a.png").open("wb"):
        gone = remove_folder(folder, tries=2, pause=0.05)
    assert gone is (sys.platform != "win32")


def test_thumbnails_finishing_after_a_delete_leave_no_folder(projects_dir, tmp_path, monkeypatch):
    """A thumbnail job still drawing when its project is deleted used to make the folder again (an empty project folder holding thumbs/)."""
    import shutil

    from vt import thumbs
    from vt.project import Project

    source = tmp_path / "talk.wav"
    source.write_bytes(b"RIFF")
    p = Project.create("gone", source, language="en", theme="paper")
    comp = tmp_path / "comp"
    comp.mkdir()
    (comp / "index.html").write_text("<html></html>", encoding="utf-8")
    (comp / "data.json").write_text('{"scenes": [{"id": "s1", "start": 0, "end": 2, "elements": []}]}', encoding="utf-8")
    monkeypatch.setattr(thumbs, "compose_project", lambda project, aspect: comp / "index.html")

    def drawing(folder, tmp, times):                        # the person deletes the project while the frames are drawn
        tmp.mkdir(parents=True, exist_ok=True)
        (tmp / "f0.png").write_bytes(b"png")
        p.meta_path.unlink()
        for x in list(p.dir.iterdir()):
            if x.name != "thumbs":
                shutil.rmtree(x) if x.is_dir() else x.unlink()
        return [tmp / "f0.png"]

    monkeypatch.setattr(thumbs, "snapshot", drawing)
    assert thumbs.make_thumbnails(p, "9:16") == {"hash": "", "scenes": {}}
    assert not p.dir.exists()


def test_a_delete_that_cannot_finish_leaves_the_project_listed_so_it_can_be_deleted_again(tmp_path):
    """The project's record goes last: a file that stays open leaves the project whole enough to be listed and deleted again (before, the record
    went early, the project vanished from the app and deleting it again said 'not found' while its folder stayed)."""
    import sys
    folder = tmp_path / "proj"
    (folder / "thumbs").mkdir(parents=True)
    (folder / "project.json").write_text("{}", encoding="utf-8")
    (folder / "scenes.json").write_text("{}", encoding="utf-8")
    with (folder / "thumbs" / "s2.png").open("wb"):
        gone = remove_folder(folder, tries=2, pause=0.05)
    if sys.platform == "win32":
        assert gone is False and (folder / "project.json").exists() and not (folder / "scenes.json").exists()
    assert remove_folder(folder, tries=2, pause=0.05) and not folder.exists()

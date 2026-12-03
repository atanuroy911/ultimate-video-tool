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

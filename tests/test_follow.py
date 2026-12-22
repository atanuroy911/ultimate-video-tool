"""The view that follows the action in a wide screen recording (vt/follow.py)."""
import subprocess

import numpy as np
import pytest

from vt import follow as F
from vt.util import find_tool


def acts(*parts):
    """[(seconds, first column, last column)] to an activity table; None as the first column: nothing happens."""
    rows = []
    for seconds, a, b in parts:
        row = np.zeros(F.COLS)
        if a is not None:
            row[a:b] = 1 / (b - a)
        rows += [row] * int(seconds * F.FPS)
    return np.array(rows)


def at(found, t):
    return next(m[2] for m in found if m[0] <= t < m[1])


def test_the_whole_screen_first_then_the_place_where_things_happen():
    found = F.moves(acts((20, 4, 10)), 20)
    assert at(found, 0) == F.WHOLE and at(found, 1.4) == F.WHOLE
    assert at(found, 10) < 0.4 and len(found) == 2
    assert found[0][0] == 0 and found[-1][1] == 20 and all(a[1] == b[0] for a, b in zip(found, found[1:]))


def test_the_view_moves_across_when_the_action_does():
    found = F.moves(acts((12, 2, 8), (12, 40, 46)), 24)
    assert at(found, 8) < 0.4 and at(found, 20) > 0.6


def test_action_all_over_the_screen_is_shown_whole():
    assert all(m[2] == F.WHOLE for m in F.moves(acts((20, 0, F.COLS)), 20))


def test_a_short_flash_elsewhere_and_a_pause_move_nothing():
    found = F.moves(acts((10, 4, 10), (0.5, 40, 46), (10, 4, 10), (8, None, None)), 28.5)
    assert len(found) == 2


def test_a_picture_that_always_moves_does_not_hold_the_view():
    changed = np.zeros((40, F.ROWS, F.COLS), bool)
    changed[:, 20:27, 40:48] = True                      # a webcam in the corner, always moving
    changed[::2, 10, 5] = True                           # typing far away from it
    assert F.weigh(changed)[0].argmax() == 5


@pytest.fixture(scope="module")
def recording(tmp_path_factory):
    """A made-up screen recording: something small moves at the left for 8 s, then at the right for 8 s."""
    out = tmp_path_factory.mktemp("follow") / "screen.mp4"
    x = "if(lt(t,8),150+20*mod(floor(t*2),5),1600+20*mod(floor(t*2),5))"
    subprocess.run([find_tool("ffmpeg"), "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=white:s=1920x1080:r=10:d=16", "-f", "lavfi", "-i", "color=c=black:s=40x40:r=10:d=16",
                    "-filter_complex", f"[0][1]overlay=x='{x}':y=500:eval=frame", "-c:v", "libx264", "-preset", "ultrafast", str(out)], check=True)
    return out


def test_a_real_file(recording):
    found = F.of(recording, 1920, 1080, 16.0)
    assert at(found, 5) < 0.4 and at(found, 14) > 0.6
    assert F.of(recording, 1080, 1920, 16.0) == []       # a tall recording fills a tall video already

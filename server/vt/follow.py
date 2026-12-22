"""Where to look in a screen recording: the camera moves an editor would make when a wide screen has to fit a tall video.

Shown whole, a 16:9 screen is a strip across a 9:16 video and its text cannot be read. So the view goes to twice the size and follows what
happens (typing, the pointer, a menu opening), and goes back to the whole screen when things change all over it.

`activity` reads the video a few times a second and measures how much each column of the picture changes. `moves` then picks the view for
every moment at once (the cheapest path through all of them, a Viterbi search): leaving action out of the picture costs, showing the whole
screen small costs a little, and every move costs, so the view rests and moves only for a reason. When nothing happens it stays where it is.
"""
from __future__ import annotations

import subprocess
from pathlib import Path

import numpy as np

from .util import CREATE_NO_WINDOW, find_tool

FPS = 2
COLS, ROWS = 48, 27
CELL = 10                       # pixels per cell of the small picture that is compared
WIDTH = 0.5                     # the close view shows this share of the screen's width (twice the size)
WHOLE = -1.0                    # "the whole screen" in a list of moves
OPENING_S = 2.0                 # the viewer sees the whole screen first
CHANGED = 2.5                   # mean change of a cell (0-255) that counts; below it is the noise of the video file
WHOLE_COST, MOVE_COST = 0.3, 1.6
WIDE_SOURCE = 1.3               # width / height from which a recording is too wide for a tall video


def activity(video: Path) -> np.ndarray:
    """How much each column of the picture changed since the moment before: one row per moment (FPS a second), 0 to 1 over the columns, each
    row adding up to at most 1. Read as a stream: an hour of video never sits in memory."""
    w, h = COLS * CELL, ROWS * CELL
    cmd = [find_tool("ffmpeg"), "-v", "error", "-threads", "2", "-i", str(video), "-vf", f"fps={FPS},scale={w}:{h}", "-f", "rawvideo", "-pix_fmt", "gray", "-"]
    changed, before = [], None
    with subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=CREATE_NO_WINDOW) as run:
        while len(raw := run.stdout.read(w * h)) == w * h:
            now = np.frombuffer(raw, np.uint8).reshape(h, w).astype(np.int16)
            diff = np.zeros_like(now) if before is None else np.abs(now - before)
            cells = diff.reshape(ROWS, CELL, COLS, CELL).mean(axis=(1, 3))
            changed.append(cells > CHANGED)
            before = now
    return weigh(np.array(changed, dtype=bool)) if changed else np.zeros((0, COLS))


def weigh(changed: np.ndarray) -> np.ndarray:
    """(moments, rows, columns) of changed cells to the share of the action in each column. A cell that changes nearly all the time (a webcam
    in the corner, a playing video) says little about where the person is working."""
    if len(changed) == 0:
        return np.zeros((0, changed.shape[-1] if changed.ndim == 3 else COLS))
    always = changed.mean(axis=0) > 0.7
    cells = changed * np.where(always, 0.3 / max(1, always.sum()), 1.0)      # all of them together weigh less than one ordinary cell
    columns = cells.sum(axis=1)
    return columns / np.maximum(columns.sum(axis=1, keepdims=True), 1.0)


def moves(act: np.ndarray, duration: float, width: float = WIDTH) -> list[list[float]]:
    """[[from, to, centre], ...] in seconds; centre is where the close view points (0 to 1 across), or WHOLE for the whole screen."""
    n = len(act)
    if n == 0 or duration <= 0:
        return []
    span = int(round(width * act.shape[1]))
    lefts = list(range(0, act.shape[1] - span + 1, 2))
    total = act.sum(axis=1)
    cost = np.stack([np.where(total > 0, WHOLE_COST, WHOLE_COST * 0.5)]                                   # view 0: the whole screen
                    + [total - act[:, a:a + span].sum(axis=1) for a in lefts], axis=1)
    opening = min(n, int(OPENING_S * FPS))
    cost[:opening, 1:] += 100.0
    k = cost.shape[1]
    step = np.full((k, k), MOVE_COST)
    np.fill_diagonal(step, 0.0)
    best, back = cost[0].copy(), np.zeros((n, k), dtype=int)
    for i in range(1, n):
        via = best[:, None] + step                                      # from view (row) to view (column)
        back[i] = via.argmin(axis=0)
        best = via.min(axis=0) + cost[i]
    path = [int(best.argmin())]
    for i in range(n - 1, 0, -1):
        path.append(int(back[i][path[-1]]))
    path.reverse()
    centre = lambda v: WHOLE if v == 0 else round((lefts[v - 1] + span / 2) / act.shape[1], 3)
    out: list[list[float]] = []
    for i, v in enumerate(path):
        if not out or out[-1][2] != centre(v):
            out.append([round(i / FPS, 2), 0.0, centre(v)])
        out[-1][1] = round(min(duration, (i + 1) / FPS), 2)
    out[-1][1] = round(duration, 2)
    return out


def of(video: Path, width: int, height: int, duration: float) -> list[list[float]]:
    """The moves for a recording, or [] when it is not wide or nothing in it calls for a closer look."""
    if not height or width / height < WIDE_SOURCE:
        return []
    found = moves(activity(video), duration)
    return found if any(m[2] != WHOLE for m in found) else []

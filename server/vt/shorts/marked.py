"""The short clip a person already chose while writing: the lines marked [R] in their script (PLAN-CREATOR-KIT C11).

One recording gives the long video and the short one. A line that starts with [R] (or the line after an [R] of its own) belongs in the short clip. The marked
lines are found in what was said, and joined in the order they were spoken. A number gives another order: [R1] opens the clip wherever it was said, then [R2],
and lines without a number follow. No AI is asked: the person decided.

Times are in the edited recording (retakes and pauses already gone), so a line that was read twice is taken once, from the good take.
"""
from __future__ import annotations

import math
import re
from difflib import SequenceMatcher
from typing import Any, Optional

from ..util import read_json

MARK = re.compile(r"\[\s*R\s*(\d*)\s*\]")
BEFORE, AFTER = 0.12, 0.22                    # a breath of room around a line, never into the word next to it
MATCHED = 0.4                                 # share of a line's words that must have been heard


def script_lines(text: str) -> list[tuple[str, bool]]:
    """[(what is said, is it marked)] for every line of a script."""
    return [(line, place is not None) for line, place in _lines(text)]


def _lines(text: str) -> list[tuple[str, Optional[float]]]:
    """[(what is said, its place in the clip)]: None when it is not marked, infinity when the mark has no number."""
    from ..deck import spoken

    out: list[tuple[str, Optional[float]]] = []
    waiting = None
    for line in (text or "").splitlines():
        m = MARK.search(line)
        head, tail = (spoken(s).strip() for s in ((line[:m.start()], line[m.end():]) if m else (line, "")))
        if head:
            out.append((head, None if m else waiting))
            waiting = None
        if m:
            place = float(m.group(1)) if m.group(1) else math.inf
            waiting = None if tail else place
            if tail:
                out.append((tail, place))
    return out


def parts(project) -> list[tuple[float, float]]:
    """Where the marked lines are in the edited recording, in seconds, in the order of the clip. A line that was not said is left out."""
    from ..deck import _norm, _script

    lines = _lines(_script(project))
    if all(place is None for _, place in lines) or not project.transcript_path.exists():
        return []
    words = project.transcript().kept()
    want, owner = [], []
    for k, (text, _) in enumerate(lines):
        for w in text.split():
            if n := _norm(w):
                want.append(n)
                owner.append(k)
    first = {k: owner.index(k) for k in set(owner)}
    seen: dict[int, tuple[int, int, int]] = {}                      # line -> (first word, last word, how many matched)
    for a, b, n in SequenceMatcher(None, want, [_norm(w.text) for w in words], autojunk=False).get_matching_blocks():
        for j in range(n):
            k = owner[a + j]
            size = owner.count(k)
            lo = b + j - (a + j - first[k])                          # a misheard first or last word is counted from the ones that were heard
            hi = lo + size - 1
            old = seen.get(k)
            seen[k] = (old[0], hi, old[2] + 1) if old else (lo, hi, 1)
    heard = sorted(k for k in seen if seen[k][2] >= MATCHED * owner.count(k))
    found: list[tuple[float, float, float]] = []                     # (place in the clip, start, end)
    for at, k in enumerate(heard):
        if lines[k][1] is None:
            continue
        lo = max(0, seen[k][0], seen[heard[at - 1]][1] + 1 if at else 0)
        hi = min(len(words) - 1, seen[k][1], seen[heard[at + 1]][0] - 1 if at + 1 < len(heard) else len(words) - 1)
        if hi < lo:
            continue
        a = max(words[lo].start - BEFORE, (words[lo - 1].end + words[lo].start) / 2 if lo else 0.0, 0.0)
        b = words[hi].end + AFTER
        if hi + 1 < len(words):
            b = min(b, max(words[hi].end, (words[hi].end + words[hi + 1].start) / 2))
        found.append((lines[k][1], a, b))
    out: list[tuple[float, float]] = []
    for _, a, b in sorted(found, key=lambda f: f[0]):                # the same place, or none: the order they were spoken
        if out and -0.01 <= a - out[-1][1] < 0.35:                   # lines spoken one after the other stay one piece
            out[-1] = (out[-1][0], round(b, 3))
        else:
            out.append((round(a, 3), round(b, 3)))
    return out


def in_source(ranges: list[tuple[float, float]], keep: list[tuple[float, float]]) -> list[tuple[float, float]]:
    """Ranges of the edited recording as ranges of the original file: one range can be several, where something was cut out."""
    out = []
    for a, b in ranges:
        pos = 0.0
        for s, e in keep:
            lo, hi = max(a, pos), min(b, pos + e - s)
            if hi - lo > 1e-3:
                out.append((round(s + lo - pos, 3), round(s + hi - pos, 3)))
            pos += e - s
    return out


def is_video(project) -> bool:
    return project.input_audio.suffix.lower() in (".mp4", ".mov", ".mkv", ".webm")


def pick(project) -> Optional[dict[str, Any]]:
    """The marked lines as one of the moments on the Make short clips page; None when nothing is marked or was said."""
    ranges = parts(project)
    if not ranges:
        return None
    cuts = project.cuts()
    play = in_source(ranges, [tuple(k) for k in cuts.keep]) if is_video(project) and cuts and cuts.keep else ranges       # on the clock of the page's player
    words = [w for w in project.transcript().kept() if ranges[0][0] <= w.start < ranges[0][1]]
    return {"title": "The lines you marked [R]", "marked": True, "parts": [list(r) for r in ranges], "play": [list(r) for r in play],
            "start_time": play[0][0], "end_time": play[-1][1], "duration": round(sum(b - a for a, b in ranges), 1), "score": 100,
            "hook_sentence": " ".join(w.text for w in words[:16]), "virality_reason": "Chosen by you in the script, joined in the order " + ("you said them." if ranges == sorted(ranges) else "you numbered them.")}


def candidates(project) -> dict[str, Any]:
    """What the page lists: the marked lines first, then the moments the AI found. Every number the page sends back counts in this list."""
    data = read_json(project.dir / "shorts_candidates.json") or {"highlights": [], "content_info": {}, "total_duration": 0.0}
    mine = pick(project)
    return {**data, "highlights": ([mine] if mine else []) + data.get("highlights", [])}

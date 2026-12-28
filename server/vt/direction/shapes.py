"""The drawn scenes of a finished video, drawn again for another shape of it (a wide film that must also fill a phone).

A drawn scene is a page made for one frame. In another shape it is shown whole, so small. Here the video's own director (Claude or Codex) gets each drawing
with the rules of the new frame and writes it again for that frame, under the same id with the shape at its end ('price--9x16'); an export in that shape uses
it by itself (vt/shots.py for_shape). The words, their seconds, the colours and what happens stay; where things stand and how large they are is new.
"""
from __future__ import annotations

import subprocess
import threading
from typing import Any, Callable, Optional

from .. import directors, shots as SH

SHAPE_TOOLS = ("get_shape_task", "write_shot", "get_shot", "get_shot_frame", "look_at_media")
SECONDS_A_SCENE = 300.0            # a scene takes about a minute to write and look at; the rest is room to correct it
TICK = 2.0


class NoDirector(RuntimeError):
    """Nobody who can draw is connected."""


def _words_of(project) -> dict[str, dict]:
    """{shot: the scene it stands behind, what is said there and whether captions are shown}"""
    tr, beats = project.transcript(), project.beats()
    text = {w.id: w.text for w in tr.words}
    by_beat = {b.id: b.word_ids for b in beats.beats}
    out: dict[str, dict] = {}
    for s in project.scenes().scenes:
        if s.shot:
            got = out.setdefault(s.shot, {"scenes": [], "says": "", "captions": False})
            got["scenes"].append(s.id)
            got["says"] = " ".join([got["says"], *(text[w] for b in s.beats for w in by_beat.get(b, []) if w in text)]).strip()
            got["captions"] = got["captions"] or s.caption.show
    return out


def task(project, aspect: str) -> dict[str, Any]:
    """Everything needed to draw the missing scenes for this shape: the rules of its frame and each drawing as it is now, with the person's edits."""
    from ..compose.composer import FORMATS
    from ..script.prompt import shot_brief

    if aspect not in FORMATS:
        raise ValueError(f"shape must be one of {', '.join(FORMATS)}")
    f, was = FORMATS[aspect], project.meta().aspect
    said = _words_of(project)
    todo = []
    for sid in SH.without_shape(project, aspect):
        d = SH.shot_dir(project, sid)
        if not (d / "index.html").exists():
            continue
        todo.append({"write_as": SH.shape_id(sid, aspect), "title": SH.info(d)["title"], "duration": SH.info(d)["duration"], **said[sid],
                     "knobs": SH.read_json(d / "shot.json", {}).get("knobs", []), "edits": SH.check_overrides(SH.read_json(d / "overrides.json", {})),
                     "html": (d / "index.html").read_text(encoding="utf-8")})
    return {"shape": aspect, "width": f["width"], "height": f["height"], "drawn_for": was, "rules": shot_brief(aspect),
            "media": [{"id": m.id, "kind": m.kind, "width": m.width, "height": m.height, "shows": m.caption} for m in project.meta().media], "scenes": todo}


def prompt(project_id: str, aspect: str, scenes: list[str]) -> str:
    return (
        f"Video Tool project {project_id} is finished. {len(scenes)} of its scenes are drawings made for one shape of frame, and the video is now also needed in {aspect}. Draw them for that frame, "
        f"using only the Video Tool MCP tools. First call get_shape_task once with this project and shape {aspect}: it holds the rules of the new frame and every drawing with its HTML. "
        "Then, scene by scene, compose the picture again for the new frame and save it with write_shot under the id in write_as, with the same knobs and title. "
        "It is the same film: keep its words, what happens in it, the seconds at which it happens, the total duration, its colours and its data-vt-id names, and put the person's `edits` into your page "
        "(their texts, colours and hidden parts; a moved or resized part only as a wish, because places are new). What is new is where things stand and how large they are: do not scale "
        "or crop the old page, think about where the eye goes in this frame. A tall frame stacks: the words above, the thing below, both nearly as wide as the frame. A wide one sets them side by side. "
        "Look at each scene with get_shot_frame when everything in it has arrived, and fix what write_shot lists in to_fix. "
        f"Do not change any other scene, the script or the original drawings, and do not render. The scenes to write: {', '.join(scenes)}. Finish with one sentence."
    )


def director(project) -> tuple[str, str]:
    """(id, name) of who draws: the video's own director, or the first in the person's order who can. The local AI is not asked: it cannot look at a page and correct it."""
    known = {d["id"]: d for d in directors.listing()["directors"]}
    for who in directors.candidates(project.meta().options.director or "best"):
        d = known.get(who, {})
        if d.get("available") and (who == "claude-server" or who.startswith(("claude@", "codex@"))):
            return who, d.get("label") or who
    raise NoDirector("Drawing scenes for another shape needs Claude or Codex. Connect one in Settings > AI.")


def _ticking(tick: Callable[[], None]) -> Callable:
    """subprocess.run for one agent session that calls `tick` while it waits; when tick raises (the person cancelled), the session is stopped."""
    def run(args, *, input, timeout, capture_output=True, **k):     # noqa: A002  the name subprocess.run uses
        import time

        p = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, **k)
        end = time.monotonic() + timeout
        try:
            while True:
                try:
                    out, err = p.communicate(input=input, timeout=TICK)
                    return subprocess.CompletedProcess(args, p.returncode, out, err)
                except subprocess.TimeoutExpired:
                    if time.monotonic() > end:
                        raise
                    input = None                                    # sent once: communicate goes on where it was
                    tick()
        except BaseException:
            p.kill()
            p.communicate()
            raise
    return run


def _ask_client(project, who: str, text: str, tick: Callable[[], None]) -> dict:
    """The same for a director on the person's computer."""
    assistant, _, device = who.partition("@")
    answer: dict = {}

    def ask():
        answer.update(directors.broker.request(device, project.id, text, directors.direct_timeout(), assistant=assistant))
    t = threading.Thread(target=ask, name="shapes-director", daemon=True)
    t.start()
    try:
        while t.is_alive():
            t.join(TICK)
            tick()
    except BaseException:
        directors.broker.stop(project.id)
        raise
    return answer or {"ok": False, "reason": "it gave no answer"}


def draw(project, aspect: str, progress: Callable[[float, str], None] = lambda f, m: None, *, ask: Optional[Callable[[str, str, Callable], dict]] = None) -> dict:
    """Have the missing drawings of this shape made. {drawn, left, reason}: what was saved stays saved when the session ends early."""
    before = SH.without_shape(project, aspect)
    if not before:
        return {"drawn": [], "left": [], "reason": ""}
    who, name = director(project) if ask is None else ("test", "The director")

    def tick():
        done = len(before) - len(SH.without_shape(project, aspect))
        progress(0.03 + 0.94 * done / len(before), f"{name} is drawing the scenes for {aspect}: {done} of {len(before)} done")

    tick()
    text = prompt(project.id, aspect, [SH.shape_id(s, aspect) for s in before])
    if ask is not None:
        result = ask(who, text, tick)
    elif who == "claude-server":
        from .server_agent import run_claude

        result = run_claude(project, text, SHAPE_TOOLS, max(1200.0, SECONDS_A_SCENE * len(before)), run=_ticking(tick), doing="the drawings")
    else:
        result = _ask_client(project, who, text, tick)
    left = SH.without_shape(project, aspect)
    reason = "" if not left else str(result.get("reason") or result.get("error") or "") if not result.get("ok") else "it stopped before the last one"
    return {"drawn": [s for s in before if s not in left], "left": left, "reason": reason[:240]}

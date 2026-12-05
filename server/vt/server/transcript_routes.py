"""The transcript: reading it, correcting words, speakers and the glossary (Studio API)."""
from __future__ import annotations

import re
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ..pipeline import Pipeline
from ..project import Project
from ..util import read_json, write_json
from .core import changed, compose_all_now, jobs, proj

router = APIRouter()


@router.get("/api/projects/{pid}/transcript")
def get_transcript(pid: str) -> dict:
    p = proj(pid)
    return {"transcript": p.transcript().model_dump(), "beats": p.beats().model_dump(),
            "glossary": p.glossary()}


class WordEdit(BaseModel):
    text: Optional[str] = None
    cut: Optional[bool] = None
    restore: bool = False
    start: Optional[float] = None
    end: Optional[float] = None
    reset_timing: bool = False


class SnippetBody(BaseModel):
    text: str
    beat: Optional[str] = None            # a sentence id; without it the text replaces the whole transcript
    dry: bool = False                     # only show what would change


@router.put("/api/projects/{pid}/transcript")
def correct_transcript(pid: str, body: SnippetBody) -> dict:
    """Paste the correct text of one sentence (or of everything): matching words keep their time, the rest is lined up around them."""
    from .. import transcript_edit as TE

    p = proj(pid)
    if not p.raw_transcript_path.exists():
        raise HTTPException(409, "this project has no transcript to edit yet; process the audio first")
    if not body.text.strip():
        raise HTTPException(422, "paste the text of the sentence")
    if len(body.text) > 200_000:
        raise HTTPException(400, "that text is too long")
    tr, beats = p.transcript(), p.beats()
    if body.beat:
        b = next((x for x in beats.beats if x.id == body.beat), None)
        if not b:
            raise HTTPException(404, f"no sentence {body.beat}")
        ids = set(b.word_ids)
        words = [w for w in tr.words if w.id in ids]
    else:
        words = list(tr.words)
    old = [(w.id, w.text) for w in words]
    changes = TE.align(old, body.text)
    names = dict(old)
    preview = [{"id": i, "from": names[i], "to": None if c.get("drop") else c["text"]} for i, c in changes.items()]
    if body.dry or not changes:
        return {"changed": len(changes), "changes": preview, "applied": False}
    path = p.dir / "edits.json"
    cur = read_json(path, {"words": {}}) or {"words": {}}
    write_json(p.dir / "edits.prev.json", cur)                       # one step back for "Undo the text change"
    write_json(path, TE.merge(cur, changes))
    _rebuild_words(p, pid)
    return {"changed": len(changes), "changes": preview, "applied": True}


@router.post("/api/projects/{pid}/transcript/undo")
def undo_transcript(pid: str) -> dict:
    p = proj(pid)
    prev = read_json(p.dir / "edits.prev.json")
    if prev is None:
        raise HTTPException(409, "there is no text change to undo")
    cur = read_json(p.dir / "edits.json", {"words": {}}) or {"words": {}}
    write_json(p.dir / "edits.json", prev)
    write_json(p.dir / "edits.prev.json", cur)                       # so a second press redoes it
    _rebuild_words(p, pid)
    return {"ok": True}


def _rebuild_words(p: Project, pid: str) -> None:
    pl = Pipeline(p)
    pl.stage_words()
    pl.stage_plan()
    compose_all_now(p)
    changed(pid)


@router.put("/api/projects/{pid}/words/{wid}")
def edit_word(pid: str, wid: str, body: WordEdit) -> dict:
    p = proj(pid)
    if not re.fullmatch(r"w\d+", wid):
        raise HTTPException(400, "bad word id")
    if not p.raw_transcript_path.exists():
        raise HTTPException(409, "this project has no transcript to edit yet; process the audio first")
    path = p.dir / "edits.json"
    edits = read_json(path, {"words": {}}) or {"words": {}}
    import copy
    before = copy.deepcopy(edits)
    cur = edits["words"].get(wid, {})
    if body.reset_timing:
        cur.pop("caption_start_src", None)
        cur.pop("caption_end_src", None)
    if body.start is not None or body.end is not None:
        from ..audio_edit import out_to_src
        from math import isfinite
        word = p.transcript().by_id().get(wid)
        if not word:
            raise HTTPException(404, "Word not found")
        a = body.start if body.start is not None else word.caption_start if word.caption_start is not None else word.start
        b = body.end if body.end is not None else word.caption_end if word.caption_end is not None else word.end
        if not isfinite(a) or not isfinite(b) or not 0 <= a < b <= p.cuts().output_duration:
            raise HTTPException(422, "Keep caption start and end inside the video, with end after start")
        cur.update(caption_start_src=out_to_src(p.cuts(), a), caption_end_src=out_to_src(p.cuts(), b))
    if body.text is not None and body.text.strip() and not body.restore:
        from .. import taste

        raw_words = (read_json(p.raw_transcript_path, {}) or {}).get("words", [])
        i = int(wid[1:]) - 1                                   # word ids are positions in the raw transcript (vt/stages/words.py)
        heard = raw_words[i].get("text", "") if 0 <= i < len(raw_words) else ""
        taste.learn_fix(heard, body.text, p.id)
    if body.restore:
        cur = {}
    else:
        if body.text is not None:
            if not body.text.strip():
                raise HTTPException(422, "word text cannot be empty; use cut to remove a word")
            cur["text"] = body.text.strip()
        if body.cut is not None:
            cur["cut"] = body.cut
    if cur:
        edits["words"][wid] = cur
    else:
        edits["words"].pop(wid, None)
    write_json(path, edits)
    if edits != before:
        history = read_json(p.dir / "word_history.json", {"past": [], "future": []})
        history["past"] = (history["past"] + [before])[-50:]
        history["future"] = []
        write_json(p.dir / "word_history.json", history)
    pl = Pipeline(p)
    pl.stage_words()
    pl.stage_plan()
    compose_all_now(p)
    changed(pid)
    return {"ok": True}



@router.post("/api/projects/{pid}/words/history/{direction}")
def word_history(pid: str, direction: str) -> dict:
    if direction not in ("undo", "redo"):
        raise HTTPException(404, "Unknown history action")
    p = proj(pid)
    path = p.dir / "word_history.json"
    history = read_json(path, {"past": [], "future": []})
    take, give = ("past", "future") if direction == "undo" else ("future", "past")
    if not history[take]:
        raise HTTPException(409, "No caption change to restore")
    history[give].append(read_json(p.dir / "edits.json", {"words": {}}))
    write_json(p.dir / "edits.json", history[take].pop())
    write_json(path, history)
    _rebuild_words(p, pid)
    return {"ok": True}


@router.post("/api/projects/{pid}/polish")
def run_polish(pid: str) -> dict:
    """The language model suggests fixes for recognition mistakes (never applied without the user's say-so). Runs as a job."""
    from .. import ai
    from ..ai import polish

    p = proj(pid)
    if not p.raw_transcript_path.exists():
        raise HTTPException(409, "process the audio first")

    def work(cb):
        res = polish.suggest(p, lambda s, f, m: cb("polish", f, m))
        changed(pid)
        return {"suggestions": len(res)}
    return jobs.submit("polish", pid, "Check the transcript", work, when_busy="reuse").public()


@router.get("/api/projects/{pid}/polish")
def get_polish(pid: str) -> dict:
    from ..ai import polish

    return {"suggestions": polish.load(proj(pid))}


class PolishDecision(BaseModel):
    accept: list[str] = []
    reject: list[str] = []


@router.post("/api/projects/{pid}/polish/decide")
def decide_polish(pid: str, body: PolishDecision) -> dict:
    from ..ai import polish

    p = proj(pid)
    res = polish.decide(p, body.accept, body.reject)
    if res["applied"]:
        pl = Pipeline(p)
        pl.stage_words()
        pl.stage_plan()
        compose_all_now(p)
    changed(pid)
    return res

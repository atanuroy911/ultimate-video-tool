"""The pipeline as a job, and the autopilot that follows a first run: render, watch the cut back (retention scorecard, layout and picture
checks), send the worst moments to the director once and keep the better cut, then write the publishing kit, all with no click.

    start_pipeline(p, from_stage, force, rerender)   the job the Studio, the plan and the script review start
    autopilot_finish(p, cb, again)                    what runs after the pipeline when autopilot is on
    watch_and_revise(p, card, first, cb, qa)          one look-and-revise pass (also the MCP module judge.watch_and_revise)

Callers use `autopilot.start_pipeline(...)` (the module, not a copied name) so a test can replace it in one place."""
from __future__ import annotations

import logging
import time
from pathlib import Path
from typing import Optional

from ..compose import FORMATS
from ..pipeline import Pipeline, export
from ..project import Project
from ..util import read_json, write_json
from .core import changed, compose_all_now, jobs, load_settings

log = logging.getLogger(__name__)


def start_pipeline(p: Project, from_stage: Optional[str], force: bool, rerender: bool = False):
    def work(cb):
        pl = Pipeline(p, cb)
        pl.run(from_stage, None, force)
        changed(p.id)
        if pl.pause_reason:                                          # the plan is waiting for the person: nothing more is made until they press Start
            return {"project": p.id, "waiting": pl.pause_reason}
        if rerender or (from_stage is None and load_settings().get("autopilot", True)):
            autopilot_finish(p, cb, again=rerender)
        return {"project": p.id}
    return jobs.submit("pipeline", p.id, p.meta().title, work, when_busy="reuse")


REVISE_OVER = 35          # retention risk above which the autopilot sends the worst moments back to the director (RT.verdict calls it "Risky")


def _remove(f: Path, tries: int = 20) -> bool:
    """Delete a file that Windows may still hold for a moment (an antivirus scan of a fresh video, a preview): retry for a few seconds, then leave it."""
    for _ in range(tries):
        try:
            f.unlink(missing_ok=True)
            return True
        except PermissionError:
            time.sleep(0.3)
    log.warning("could not delete %s (in use); left in place", f)
    return False


QA_WORDS = {"cut_off": "something is cut off at the screen edge", "overlap": "text and pictures cover each other", "unreadable": "text is too small or faint to read",
            "empty": "the screen is nearly empty", "unrelated": "the picture does not match what is said", "tiny_text": "text is too small"}


def watch_and_revise(p: Project, card: dict, first: Path, cb, qa: Optional[dict] = None) -> bool:
    """An editor watches the cut and fixes the moments where viewers would leave: the scorecard's worst moments go to the director as
    a note, the video is rendered and scored again, and the new cut is kept only when its risk is lower; otherwise the first plan
    and video come back. Needs an AI and a Video Script (the director's plan); one round. Returns True when the new cut was kept."""
    from .. import ai
    from .. import retention as RT
    from ..ai import providers as AIP
    from ..script import chat
    from ..script.service import current_script

    seen = [s for s in (qa or {}).get("scenes", []) if not s["ok"] and s.get("source") == "vlm"]
    if (card["risk"] <= REVISE_OVER and len(seen) < 2) or not AIP.ai_enabled() or not current_script(p) or not (card.get("worst") or seen):
        return False
    a = p.meta().aspect
    saved = {n: read_json(p.dir / n) for n in ("scenes.json", "video_script.json", "director.json")}
    notes = "; ".join([f"at {w['t0']:.1f}-{w['t1']:.1f} s: {w['message']}" for w in card["worst"][:4]]
                      + [f"scene {s['id']} (at {s['t']:.1f} s): " + ", ".join(QA_WORDS.get(x, x) for x in s["problems"]) + (f" ({s['fix_hint']})" if s.get("fix_hint") else "") for s in seen[:5]])
    from ..director_review import layout_faults

    def faults() -> Optional[list[str]]:
        try:
            return layout_faults(p)
        except Exception as e:                                   # noqa: BLE001  no measurement: decided on the viewer score alone, as before
            log.warning("could not measure the layout of %s: %s", p.id, e)
            return None

    before = faults()                                            # the first cut's overlaps: a revision must not add to them
    cb("check", 0.3, "Fixing the slow moments")
    try:
        res = chat.talk(p, author="viewer test", message="A viewer test found moments where people would scroll away. Fix only these, keep everything else: " + notes)
    except ai.AIUnavailable:
        return False
    if not res["ok"]:
        return False

    def cut(label: str):
        r = export(p, a, quality="looks", gpu=True, music="__project__", fps=30, short_side=None, captions=True, clean_voice=False,
                   progress=lambda stage, f, msg="": cb("render", f, label))
        fv = Path(r["video"])
        return fv, RT.scorecard(fv, a, read_json(p.comp_dir / FORMATS[a]["tag"] / "data.json"), p.cut_audio if p.cut_audio.exists() else None)

    f2, card2 = cut("Rendering the improved cut")
    after = faults() if before is not None else None
    added = [f for f in (after or []) if f not in (before or [])]
    layout_worse = False
    if before is not None and after is not None and len(after) > len(before):
        # The revision put parts on top of each other (or off the frame). The director is shown exactly what and gets one try to fix it; the AI
        # decides how. If the cut still has more such faults than the first one, the first cut stays.
        cb("check", 0.6, "Fixing parts the change put on top of each other")
        try:
            fix = chat.talk(p, author="viewer test", message="Your last change made parts cover each other or leave the frame: " + "; ".join(added[:8])
                            + ". Move or resize only these so nothing covers anything; keep everything else.")
        except ai.AIUnavailable:
            fix = {"ok": False}
        if fix.get("ok"):
            _remove(f2)
            f2, card2 = cut("Rendering the fixed cut")
            after = faults()
        if after is None or len(after) > len(before):
            log.info("viewer-test revision of %s dropped: %d layout faults before, %s after", p.id, len(before), "?" if after is None else len(after))
            layout_worse = True                                  # never kept: the first cut comes back below
    layout = {"before": len(before), "after": None if after is None else len(after)} if before is not None else None
    if not layout_worse and (card2["risk"] < card["risk"] or (seen and card2["risk"] <= card["risk"] + 2)):      # better, or the flagged frames fixed without losing viewers
        RT.save(f2.with_suffix(".retention.json"), card2)
        for f in (first, first.with_suffix(".retention.json"), first.with_suffix(".srt"), first.with_suffix(".vtt")):
            _remove(f)
        write_json(p.dir / "revise.json", {"before": card["risk"], "after": card2["risk"], "notes": notes, "kept": True, "layout_faults": layout})
        try:
            from ..director_review import remeasure

            remeasure(p)                                         # the cut changed after the director looked: list what is really left for the person
        except Exception as e:                                   # noqa: BLE001  a report, never a reason to lose the cut
            log.warning("could not re-measure %s: %s", p.id, e)
        return True
    for n, d in saved.items():                                   # worse or no better: the first cut stays
        if d is not None:
            write_json(p.dir / n, d)
    compose_all_now(p)
    for f in (f2, f2.with_suffix(".srt"), f2.with_suffix(".vtt")):
        _remove(f)
    write_json(p.dir / "revise.json", {"before": card["risk"], "after": card2["risk"], "notes": notes, "kept": False, "layout_faults": layout,
                                        **({"why": "the change put parts on top of each other"} if layout_worse else {})})
    return False


def autopilot_finish(p: Project, cb, again: bool = False) -> None:
    """Checking and revising the cut is the video's own director's work, and its prompts stay on the video's record."""
    from ..pipeline import directing

    with directing(p):
        _autopilot_finish(p, cb, again)


def _autopilot_finish(p: Project, cb, again: bool = False) -> None:
    """Autopilot: the person only spoke, so the job does what an editor would do next: render the video, watch it back (retention
    scorecard) and write the title, description, hashtags and cover. Only for a project that was never exported, so re-running a
    stage from the editor does not render again. A failure here never fails the pipeline: the editable timeline is already made."""
    from .. import retention as RT

    if not again and p.exports_dir.exists() and any(p.exports_dir.glob("*.mp4")):
        return
    a = p.meta().aspect
    try:
        r = export(p, a, quality="looks", gpu=True, music="__project__", fps=30, short_side=None, captions=True, clean_voice=False,
                   progress=lambda stage, f, msg="": cb("render", f, "Rendering your video"))
        changed(p.id)
    except Exception as e:                                  # rendering can fail on a machine without Chrome/ffmpeg; the editor still works
        log.warning("autopilot render failed for %s: %s", p.id, e)
        cb("render", 1.0, f"Could not render: {e}")
        return
    card = None
    try:
        cb("check", 0.0, "Watching it back")
        comp = read_json(p.comp_dir / FORMATS[a]["tag"] / "data.json")
        f = Path(r["video"])
        card = RT.scorecard(f, a, comp, p.cut_audio if p.cut_audio.exists() else None)
        RT.save(f.with_suffix(".retention.json"), card)
    except Exception as e:
        log.warning("autopilot retention check failed for %s: %s", p.id, e)
    try:
        from .review_routes import judge_export

        cb("check", 0.3, "Running the quality checks")
        judge_export(p, Path(r["video"]))
    except Exception as e:                                  # a judge that cannot run never fails the video
        log.warning("autopilot judges failed for %s: %s", p.id, e)
    qa = None
    try:
        from ..ai import vision

        cb("check", 0.5, "Looking at every scene like an editor")
        qa = vision.qa_project(p, lambda s, f, m: cb("check", 0.5 + 0.3 * f, m), video=Path(r["video"]), max_scenes=20)
    except Exception as e:
        log.warning("autopilot frame check failed for %s: %s", p.id, e)
    if card and not again:
        try:
            watch_and_revise(p, card, Path(r["video"]), cb, qa)
        except Exception as e:                                   # the first cut is already good enough to keep
            log.warning("autopilot revise failed for %s: %s", p.id, e)
    try:
        from ..ai import publish

        publish.build_kit(p, lambda s, f, m: cb("publish", f, m or "Writing the title and hashtags"), cover=True)
        kit = read_json(p.dir / "publish.json") or {}
        if p.meta().auto_title and (kit.get("title") or "").strip():
            p.update_meta(title=kit["title"].strip()[:80], auto_title=False)
    except Exception as e:
        log.warning("autopilot publish kit failed for %s: %s", p.id, e)
    changed(p.id)

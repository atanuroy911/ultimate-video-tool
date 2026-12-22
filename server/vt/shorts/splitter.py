"""Project Splitter & Slicer for AI Shorts Highlights.

Takes a parent project (or long-form recording) and materializes a highlight into
a standalone 9:16 child project, with sliced audio, A-roll video cuts, word-timed
transcription re-based to 0-offset, and pipeline-ready scene plan.
"""
from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path
from typing import Any, Optional

from .. import gpu, paths
from ..pipeline import Pipeline
from ..project import Project
from ..schema import Cuts, ProjectMeta
from ..util import ProgressFn, find_tool, noop_progress, now_iso, read_json, run, slugify, write_json


def _find_source_video(proj: Project) -> Optional[Path]:
    """Check if the project has a video source."""
    for cand in ("input.mp4", "input.mkv", "input.mov", "input.webm", "src.mp4"):
        p = proj.dir / cand
        if p.exists() and p.stat().st_size > 1024:
            return p
    # Check media folder
    aroll = proj.dir / "media" / "aroll.mp4"
    if aroll.exists() and aroll.stat().st_size > 1024:
        return aroll
    return None


def _find_source_audio(proj: Project) -> Path:
    """Find the best quality source audio."""
    if proj.input_audio.suffix.lower() in (".mp4", ".mov", ".mkv", ".webm") and proj.raw_transcript_path.exists():
        return proj.input_audio
    if proj.cut_audio.exists() and proj.cut_audio.stat().st_size > 1024:
        return proj.cut_audio
    if proj.master.exists() and proj.master.stat().st_size > 1024:
        return proj.master
    if proj.input_audio.exists() and proj.input_audio.stat().st_size > 1024:
        return proj.input_audio
    raise FileNotFoundError(f"No audio file found in project {proj.id}")


def _join(ffmpeg: str, parent: Project, child: Project, parts: list[tuple[float, float]], want_video: bool) -> bool:
    """Several pieces of the edited recording as one sound, and their picture when there is one. Returns whether there is a picture."""
    from .marked import in_source, is_video

    pieces = "".join(f"[0:a]atrim={a:.3f}:{b:.3f},asetpts=PTS-STARTPTS,afade=t=in:d=0.01,afade=t=out:st={max(0.0, b - a - 0.01):.3f}:d=0.01[p{i}];" for i, (a, b) in enumerate(parts))
    run([ffmpeg, "-y", "-hide_banner", "-loglevel", "error", "-i", str(parent.cut_audio), "-filter_complex",
         pieces + "".join(f"[p{i}]" for i in range(len(parts))) + f"concat=n={len(parts)}:v=0:a=1[out]", "-map", "[out]", "-ar", "48000", "-ac", "1", str(child.dir / "input.wav")])
    from ..aroll import video_info

    if not want_video or not is_video(parent) or not video_info(parent.input_audio):
        return False
    src = in_source(parts, [tuple(k) for k in parent.cuts().keep])
    long_side = "scale='if(gt(iw,ih),min(1920,iw),-2)':'if(gt(iw,ih),-2,min(1920,ih))'"
    files = ["-i", str(parent.input_audio)]
    if src != sorted(src):
        # another order than it was said: each piece is opened by itself, and gets the number of frames that keeps the end of every piece on the sound
        files, chain, at, frame = [], "", 0.0, 0
        for i, (a, b) in enumerate(src):
            files += ["-ss", f"{a:.3f}", "-t", f"{b - a + 0.1:.3f}", "-i", str(parent.input_audio)]
            at += b - a
            n, frame = round(at * 30) - frame, round(at * 30)
            chain += f"[{i}:v]setpts=PTS-STARTPTS,fps=30,{long_side},setsar=1,tpad=stop_mode=clone:stop_duration=1,trim=end_frame={max(1, n)},setpts=PTS-STARTPTS[s{i}];"
        chain += "".join(f"[s{i}]" for i in range(len(src))) + f"concat=n={len(src)}:v=1:a=0[v]"
    else:
        chain = ""
    # one clock for the whole picture: each frame moves back by what was left out before it, so rounding to frames never adds up against the sound
    gone = [f"{src[0][0]:.3f}"] + [f"{b[0] - a[1]:.3f}*gte(T,{b[0]:.3f})" for a, b in zip(src, src[1:])]
    chain = chain or (f"[0:v]select='{'+'.join(f'gte(t,{a:.3f})*lt(t,{b:.3f})' for a, b in src)}',setpts='PTS-({'+'.join(gone)})/TB',{long_side}[v]")
    codecs = [["h264_nvenc", *gpu.nvenc_device(), "-preset", "p4", "-cq", "22"]] if gpu.has_nvenc() else []
    for codec in [*codecs, ["libx264", "-preset", "fast", "-crf", "22"]]:
        try:
            run([ffmpeg, "-y", "-hide_banner", "-loglevel", "error", *files, "-i", str(child.dir / "input.wav"),
                 "-filter_complex", chain, "-map", "[v]", "-map", f"{files.count('-i')}:a", "-fps_mode", "cfr", "-c:v", *codec, "-pix_fmt", "yuv420p",
                 "-c:a", "aac", "-b:a", "192k", "-t", f"{sum(b - a for a, b in parts):.3f}", str(child.dir / "input.mp4")])
            return True
        except Exception:                                 # noqa: BLE001 - the graphics card's encoder can be busy or missing; the processor always works
            (child.dir / "input.mp4").unlink(missing_ok=True)
    return False


def _joined_words(parent: Project, parts: list[tuple[float, float]]) -> list[dict]:
    """The words said in these pieces, on the clock of the joined clip."""
    out, pos = [], 0.0
    words = parent.transcript().kept()
    for a, b in parts:
        for w in words:
            if a <= (w.start + w.end) / 2 < b:
                s = max(0.0, w.start - a)
                out.append({"id": f"w{len(out) + 1}", "text": w.text, "start": round(pos + s, 3), "end": round(pos + max(s + 0.05, min(w.end, b) - a), 3),
                            "conf": w.conf, "lang": w.lang, "speaker": w.speaker})
        pos += b - a
    return out


def slice_short_project(
    parent_pid: str,
    highlight: dict[str, Any],
    index: int = 1,
    run_pipeline: bool = True,
    aroll: str = "auto",
    caption_style: str = "pop",
    progress: ProgressFn = noop_progress,
) -> Project:
    """Slice a highlight segment out of a parent project into a new 9:16 project."""
    parent = Project(parent_pid)
    if not parent.exists():
        raise FileNotFoundError(f"Parent project '{parent_pid}' does not exist")

    parent_meta = parent.meta()
    start_time = max(0.0, float(highlight.get("start_time", 0.0)))
    end_time = float(highlight.get("end_time", start_time + 30.0))
    duration = max(1.0, end_time - start_time)
    parts = [(float(a), float(b)) for a, b in highlight.get("parts") or [] if float(b) > float(a) >= 0]        # several pieces joined: the lines marked [R]
    if parts:
        duration = sum(b - a for a, b in parts)
        start_time, end_time = min(start_time, end_time), max(start_time, end_time)        # the first piece can be a later one in the recording

    title = f"{parent_meta.title[:60]} (short)" if parts else str(highlight.get("title") or f"Short {index}: {parent_meta.title[:30]}")
    title_slug = slugify(title)[:25] or f"short-{index}"
    prefix = f"{parent_pid[:45]}-s{index}-"
    child_pid = (prefix + title_slug)[:72]

    # Ensure unique project id
    suffix_n = 2
    orig_pid = child_pid
    while (paths.PROJECTS / child_pid).exists():
        child_pid = f"{orig_pid[:72]}-{suffix_n}"
        suffix_n += 1

    child = Project(child_pid)
    child.dir.mkdir(parents=True, exist_ok=True)

    ffmpeg = find_tool("ffmpeg")
    child_audio = child.dir / "input.wav"
    if parts:
        has_video = _join(ffmpeg, parent, child, parts, aroll != "off")
        child_words = _joined_words(parent, parts)
    else:
        src_audio = _find_source_audio(parent)

        # 1. Slice audio (this is also the sound of the export, so full quality: speech recognition brings it down itself)
        audio_cmd = [
            ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
            "-ss", f"{start_time:.3f}",
            "-t", f"{duration:.3f}",
            "-i", str(src_audio),
            "-ar", "48000", "-ac", "1",
            str(child_audio),
        ]
        run(audio_cmd)

        # 2. Slice source video if present
        src_video = _find_source_video(parent)
        has_video = False
        if src_video:
            child_video = child.dir / "input.mp4"
            use_nvenc = gpu.has_nvenc()
            vcodec = "h264_nvenc" if use_nvenc else "libx264"
            vopts = [*gpu.nvenc_device(), "-preset", "p4", "-cq", "22"] if use_nvenc else ["-preset", "fast", "-crf", "22"]

            video_cmd = [
                ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
                "-ss", f"{start_time:.3f}",
                "-t", f"{duration:.3f}",
                "-i", str(src_video),
                "-c:v", vcodec, *vopts,
                "-c:a", "aac", "-b:a", "192k",
                str(child_video),
            ]
            try:
                run(video_cmd)
                has_video = True
            except Exception:
                # Fallback to pure CPU libx264 copy
                fallback_cmd = [
                    ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
                    "-ss", f"{start_time:.3f}",
                    "-t", f"{duration:.3f}",
                    "-i", str(src_video),
                    "-c:v", "libx264", "-preset", "fast", "-crf", "23",
                    "-c:a", "aac", "-b:a", "128k",
                    str(child_video),
                ]
                try:
                    run(fallback_cmd)
                    has_video = True
                except Exception:
                    has_video = False

        # 3. Use the same transcript clock as the audio chosen above.
        parent_raw_path = parent.transcript_path if src_audio == parent.cut_audio and parent.transcript_path.exists() else parent.raw_transcript_path
        if not parent_raw_path.exists():
            parent_raw_path = parent.transcript_path
        child_words: list[dict] = []
        if parent_raw_path.exists():
            raw_data = read_json(parent_raw_path) or {}
            raw_words = raw_data.get("words", [])
            w_idx = 1
            for w in raw_words:
                w_start = float(w.get("start", 0.0))
                w_end = float(w.get("end", 0.0))
                # Keep words that fall inside [start_time, end_time]
                if w_end > start_time and w_start < end_time:
                    s_shifted = max(0.0, round(w_start - start_time, 3))
                    e_shifted = max(s_shifted + 0.05, round(w_end - start_time, 3))
                    if s_shifted < duration:
                        child_words.append({
                            "id": f"w{w_idx}",
                            "text": w.get("text", ""),
                            "start": s_shifted,
                            "end": min(round(duration, 3), e_shifted),
                            "conf": w.get("conf", 1.0),
                            "lang": w.get("lang", parent_meta.language),
                            "speaker": w.get("speaker"),
                        })
                        w_idx += 1

    # the joined words come from the finished captions, so their spelling is final
    write_json(child.raw_transcript_path, {"language": parent_meta.language, "words": child_words, **({"exact": True} if parts else {})})
    write_json(child.transcript_path, {"language": parent_meta.language, "words": child_words})

    # 4. Write initial cuts (full duration kept)
    write_json(child.cuts_path, {"keep": [[0.0, round(duration, 3)]], "source_duration": round(duration, 3)})

    # Copy sliced audio as audio.cut.wav and audio.master.wav so pipeline can skip to words/plan
    shutil.copyfile(child_audio, child.cut_audio)
    shutil.copyfile(child_audio, child.master)

    # 5. Create ProjectMeta
    child_options = dict(parent_meta.options.__dict__ if hasattr(parent_meta.options, "__dict__") else {})
    child_options["aroll"] = aroll if has_video else "off"
    child_options["caption_style"] = caption_style
    child_options["target_length"] = "keep"
    short_origin = {
        "parent_id": parent_pid,
        "parent_title": parent_meta.title,
        "start_time": start_time,
        "end_time": end_time,
        "score": highlight.get("score", 85),
        "hook_sentence": highlight.get("hook_sentence", ""),
        "virality_reason": highlight.get("virality_reason", ""),
    }

    meta = ProjectMeta(
        id=child_pid,
        title=title,
        language=parent_meta.language,
        aspect="9:16",
        theme=parent_meta.theme or "paper",
        pace=parent_meta.pace or "normal",
        created_at=now_iso(),
        options=child_options,
        origin={"short": short_origin},
    )
    child.save_meta(meta)

    # 6. Prepare the child before the job reports success.
    if run_pipeline and child_words:
        # planning can take minutes (the AI may even have to be set up first): the page says what is happening
        share = {"words": (0.2, 0.05), "context": (0.25, 0.25), "aroll": (0.5, 0.1), "plan": (0.6, 0.35), "compose": (0.95, 0.05)}
        step = [0.2]

        def tell(stage: str, frac: float, msg: str = "") -> None:
            at, size = share.get(stage, (step[0], 0.0))
            step[0] = max(step[0], at + size * min(1.0, max(0.0, frac)))
            progress("slice", step[0], msg)

        pl = Pipeline(child, tell)
        pl.stage_words(force=True)
        pl.stage_context(force=True)
        if has_video and aroll != "off":
            pl.stage_aroll(force=True)
        pl.stage_plan(force=True)
        if has_video and aroll != "off":
            from .. import aroll as AR

            speaker = next((m for m in child.meta().media if m.id == "aroll"), None)
            if speaker is None:
                raise RuntimeError("Could not prepare A-roll video for this Short. Check aroll.error.json in the child project.")
            scenes = child.scenes()
            for scene in scenes.scenes:
                scene.backdrop = None
            AR.apply_speaker(scenes, child, child.beats(), "9:16", speaker, force={scene.id for scene in scenes.scenes})
            if any(scene.backdrop is None or scene.backdrop.media != "aroll" for scene in scenes.scenes):
                raise RuntimeError("The source video could not be placed in every Short scene.")
            child.save_scenes(scenes)
        pl.stage_compose(force=True)

    return child

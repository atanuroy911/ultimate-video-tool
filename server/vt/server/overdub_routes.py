"""Overdub: new words in the narrator's own (cloned) voice laid over a range of the voice track (Studio API)."""
from __future__ import annotations

import threading
import shutil
import tempfile
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ..util import now_iso, read_json, write_json
from .scenes_routes import get_scenes
from .layers_routes import _LAYER_LOCKS
from .voice_track_routes import _audio_lock
from .core import changed, jobs, proj

router = APIRouter()


class OverdubBody(BaseModel):
    text: str
    voice: str
    start: float
    end: float
    mute: bool = True                     # silence the original words in that range
    engine: str = "clone"
    scene: Optional[str] = None
    delivery: str = ""                    # how to say it, in words ("whispering"); (laugh), (sigh)... may stand in the text


def own_voice(p, text: str = "") -> Optional[dict]:
    """The voice this video is spoken with, for saying one line of it again: {"engine", "voice", "script", "directs", "sounds"}; None for a recording."""
    from .. import tts, voice_direction as VD

    spec = read_json(p.script_path) if p.script_path.exists() else None
    if not spec or not spec.get("text"):
        return None
    engine, voice = spec.get("engine", "edge"), spec.get("voice", "")
    if engine == "auto":
        engine, voice = tts.recommended_voice(p.meta().language)
    speakers = list(dict.fromkeys(s["speaker"] for s in spec.get("sentences", []) if s.get("speaker")))
    if speakers:                                                          # a dialogue: the person who says this line
        words = VD.strip(text).split()
        line = max(spec["sentences"], key=lambda s: len(set(s["text"].split()) & set(words)))
        voice = tts.assign_voices(engine, voice, speakers).get(line.get("speaker"), voice)
    dialect = VD.DIALECTS[tts.dialect_for(engine, voice, p.meta().language if p.meta().language in ("en", "bn", "zh", "hi") else "en", True)]
    return {"engine": engine, "voice": voice, "script": spec["text"], "directs": dialect["instruction"] == "free", "sounds": list(dialect["events"])}


@router.get("/api/projects/{pid}/voice/own")
def get_own_voice(pid: str) -> dict:
    """Whether one line can be said again in the video's own voice, and what that voice can follow."""
    v = own_voice(proj(pid))
    return {"available": v is not None, "directs": bool(v and v["directs"]), "sounds": v["sounds"] if v else []}


@router.post("/api/projects/{pid}/voice/overdub")
def overdub(pid: str, body: OverdubBody) -> dict:
    """Say `text` again in one of your saved voices and put it on a sound track at `start` (output time); the original range is muted. Undo with the layers' and the voice's undo."""
    from .. import audio_edit as AE
    from .. import layers as L
    from .. import voices as V
    from ..director import media as M
    from .. import tts, voice_direction as VD

    p = proj(pid)
    text = body.text.strip()
    if body.engine == 'auto':
        body.engine, body.voice = tts.recommended_voice(p.meta().language)
    script = ""
    if body.engine == "own":
        mine = own_voice(p, text)
        if mine is None:
            raise HTTPException(422, {"errors": ["this video was not made from a script; say the line in a voice of your own (Settings, Voices)"]})
        body.engine, body.voice, script = mine["engine"], mine["voice"], mine["script"]
    delivery = " ".join(body.delivery.replace("{", " ").replace("}", " ").split())[:200]
    said, text = text, VD.strip(text)                                      # what is spoken may hold a note and sounds; the captions hold the words only
    if not text or len(text) > 600:
        raise HTTPException(422, {"errors": ["write the words to say (up to 600 characters)"]})
    if not p.cuts_path.exists():
        raise HTTPException(409, "process the audio first")
    if body.engine not in {e["id"] for e in tts.ENGINES}:
        raise HTTPException(422, "Choose a supported voice engine")
    if body.engine == "clone" and not V.available():
        raise HTTPException(422, {"errors": ["voice cloning cannot run here (ONNX Runtime is missing)"]})
    try:
        if body.engine == "clone":
            V.ref_path(body.voice)
    except V.VoiceError as e:
        raise HTTPException(404, str(e))
    duration = p.cuts().output_duration
    if not (0 <= body.start < body.end <= duration + 0.01):
        raise HTTPException(422, {"errors": ["the range is outside the video"]})
    if body.scene:
        timing = next((s for s in get_scenes(pid)["timing"]["scenes"] if s["id"] == body.scene), None)
        if timing is None:
            raise HTTPException(404, "Scene not found")
        if abs(body.start-timing["start"]) > .001 or abs(body.end-timing["end"]) > .001:
            raise HTTPException(409, "The scene timing changed. Reload it before replacing its voice.")

    def work(cb):
        tmp = Path(tempfile.mkdtemp(prefix="vt-tmp-"))
        try:
            cb("overdub", 0.05, "Speaking in your voice")
            from .. import voice_edit
            baseline = voice_edit.snapshot(p)
            scene_baseline = p.scenes().model_dump() if body.scene else None
            wav = tmp / "say.wav"
            try:
                if body.engine == "clone":
                    V.say(text, body.voice, wav)
                else:
                    tts.synthesize(f"{{{delivery}}} {said}" if delivery else said, wav, engine=body.engine, voice=body.voice, language=p.meta().language, script=script)
            except V.VoiceError as e:
                raise RuntimeError(str(e))
            # Keep every spoken word inside the requested scene instead of truncating
            # the new recording or silently sliding it into the following scene.
            import soundfile as sf_audio
            from ..util import find_tool, run
            seconds = sf_audio.info(str(wav)).duration
            slot = body.end-body.start
            if seconds > slot:
                speed = seconds/slot
                if speed > 1.5:
                    raise RuntimeError("This line is too long for the selected scene. Shorten it or extend the scene before regenerating.")
                fitted = tmp / "fitted.wav"
                run([find_tool("ffmpeg"), "-y", "-i", str(wav), "-af", f"atempo={speed:.8f}", str(fitted)])
                wav = fitted
            item = M.add_sound(p, wav, caption=f"Voice: {text[:40]}", source=f"tts:{body.engine}")
            cb("overdub", 0.8, "Placing it")
            with _audio_lock(pid), _LAYER_LOCKS.setdefault(pid, threading.Lock()):
                if voice_edit.snapshot(p) != baseline:
                    raise RuntimeError("The voice, captions or tracks changed during generation. Your edits were kept; regenerate again when ready.")
                if body.scene and p.scenes().model_dump() != scene_baseline:
                    raise RuntimeError("Scene timing or contents changed during generation. Your edits were kept; regenerate again when ready.")
                doc = L.load(p)
                track_name = f"Voice · {body.scene}" if body.scene else "My voice"
                track = next((t for t in doc["tracks"] if t["kind"] == "audio" and t["name"] == track_name and not t.get("locked")), None)
                if track is None:
                    import uuid
                    track = {"id": "voice"+uuid.uuid4().hex[:8], "name": track_name, "kind": "audio", "hidden": False, "muted": False, "locked": False}
                    doc["tracks"].append(track)
                at = body.start
                overlaps = [c for c in doc["clips"] if c["track"] == track["id"] and at < c["start"]+c["dur"]-.001 and at+item.duration > c["start"]+.001]
                if overlaps:
                    if body.scene:
                        doc["clips"] = [c for c in doc["clips"] if c not in overlaps]
                    else:
                        import uuid
                        track = {**track, "id":"voice"+uuid.uuid4().hex[:8]}
                        doc["tracks"].append(track)
                import uuid

                doc["clips"].append({"id": "c" + uuid.uuid4().hex[:8], "track": track["id"], "type": "audio", "start": round(at, 3), "dur": round(min(item.duration, slot, duration - at), 3),
                                     "media": item.id, "in": 0.0, "volume": 1.0, "fade_in": 0.03, "fade_out": 0.05})
                clean, errors = L.validate(doc, duration, L.media_kinds(p))
                if errors:
                    raise RuntimeError("; ".join(errors[:3]))
                voice_edit.apply(p, clean, body.start, body.end, text, body.scene, body.mute)
            changed(pid)
            log = read_json(p.dir / "voice_regenerations.json", {"items": []})
            log["items"].append({"scene":body.scene,"media":item.id,"engine":body.engine,"voice":body.voice,"prompt":said,"delivery":delivery,"made_at":now_iso()})
            write_json(p.dir / "voice_regenerations.json", log)
            return {"sound": item.id, "seconds": item.duration, "start": at}
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
    return jobs.submit("overdub", pid, "Say again in my voice", work, when_busy="refuse").public()

"""The script the person read, placed word by word on their cut recording (PLAN-CREATOR-KIT C4).

When a person records themselves reading a script, the captions must be the script's words, not the recogniser's guesses (the Bangla
recogniser misspells, and once wrote U+09B5, which is not a letter, for ব). Speech recognition still runs: it marks fillers and retakes for
the cutter. After cutting (the retakes are gone, so the script and the audio say the same thing) the script is forced-aligned to the cut audio
with Meta's MMS aligner (`torchaudio.pipelines.MMS_FA`, words romanised with `uroman`), and each script word gets the time it was spoken.

torchaudio's `forced_align` is removed in torchaudio 2.9; the project pins torchaudio below 2.8 (pyproject.toml), so it is used as is.
The model (~1.2 GB) is kept in the models folder, never in a profile cache.
"""
from __future__ import annotations

import re
import unicodedata
from functools import lru_cache
from pathlib import Path
from typing import Optional

from .. import heavy
from ..util import file_hash, read_json, write_json

FILE = "read_script.txt"          # the script, as the person gave it
CACHE = "read_script.aligned.json"
MAX_CHARS = 60_000
WINDOW, CONTEXT = 20.0, 1.0       # seconds of audio per pass of the model, and the context on each side that is computed but not kept
FRAME = 320 / 16000               # the model gives one frame per 20 ms


def attach(p, text: str) -> int:
    """Keep the script the person read with their recording. One function behind the New video page, the CLI and MCP. Returns its word count."""
    text = (text or "").strip()
    if len(text) > MAX_CHARS:
        raise ValueError(f"The script is longer than {MAX_CHARS:,} characters.")
    f = p.dir / FILE
    if not text:
        f.unlink(missing_ok=True)
        return 0
    f.write_text(text, encoding="utf-8")
    return len(script_words(text))


def script_of(p) -> str:
    f = p.dir / FILE
    return f.read_text(encoding="utf-8").strip() if f.exists() else ""


def script_words(text: str) -> list[str]:
    """The words as they will be shown: split on spaces, punctuation stays with its word. A dash or a bullet alone is not a word."""
    from ..deck import spoken

    return [w for w in spoken(text).split() if any(unicodedata.category(c)[0] in "LN" for c in w)]


def _roman(words: list[str]) -> list[str]:
    """Each word in the 27 letters the aligner knows (a-z and the apostrophe). A word with none (a symbol) is ''."""
    u = _uroman()
    return [re.sub(r"[^a-z']", "", unicodedata.normalize("NFKD", u.romanize_string(w)).lower()) for w in words]


@lru_cache(maxsize=1)
def _uroman():
    import uroman as ur

    return ur.Uroman()


@lru_cache(maxsize=1)
def _model(device: str):
    import torchaudio

    from .. import models

    d = models.ensure("mms-fa")                     # pinned and resumable (vt/models.py); torch finds model.pt there and downloads nothing
    model = torchaudio.pipelines.MMS_FA.get_model(with_star=False, dl_kwargs={"model_dir": str(d), "progress": False}).to(device).eval()
    return torchaudio.pipelines.MMS_FA, model


def _emission(wave, model, device: str):
    """Frame-by-frame letter likelihoods for the whole recording, computed in windows (the model's attention grows with the square of the
    length, so a long recording in one pass does not fit in memory)."""
    import torch

    sr = 16000
    n = wave.shape[-1]
    step, ctx = int(WINDOW * sr), int(CONTEXT * sr)
    parts = []
    with torch.inference_mode():
        for a in range(0, n, step):
            b = min(n, a + step)
            lo, hi = max(0, a - ctx), min(n, b + ctx)
            em, _ = model(wave[:, lo:hi].to(device))
            em = em[0].cpu()
            f0 = round((a - lo) / 320)
            f1 = f0 + max(1, round((b - a) / 320))
            parts.append(em[f0:min(f1, em.shape[0])])
    return torch.cat(parts) if parts else torch.zeros(0)


@heavy.step
def align(cut_wav: Path, words: list[str], device: Optional[str] = None) -> list[dict]:
    """[{text, start, end, conf}] in the cut audio's time, one per script word, in order. Raises ValueError in words when it cannot be done."""
    import soundfile as sf
    import torch
    import torchaudio.functional as F

    if not words:
        return []
    if device is None:
        from ..gpu import torch_device

        device = torch_device("speech")
    x, sr = sf.read(str(cut_wav), dtype="float32", always_2d=True)
    wave = torch.from_numpy(x.mean(axis=1)).unsqueeze(0)
    if sr != 16000:
        wave = F.resample(wave, sr, 16000)
    bundle, model = _model(device)
    emission = _emission(wave, model, device)
    roman = _roman(words)
    vocab = bundle.get_dict(star=None)
    spoken = [i for i, r in enumerate(roman) if r]
    if not spoken:
        raise ValueError("The script has no words the aligner can read.")
    tokens = [[vocab[c] for c in roman[i]] for i in spoken]
    flat = [t for ws in tokens for t in ws]
    if len(flat) > emission.shape[0]:
        raise ValueError("The script is longer than the recording: it does not match what was said.")
    ali, scores = F.forced_align(emission.unsqueeze(0), torch.tensor([flat], dtype=torch.int32), blank=0)
    ali, scores = ali[0], scores[0].exp()
    spans = F.merge_tokens(ali, scores)          # one span per letter, in order
    out: list[Optional[dict]] = [None] * len(words)
    k = 0
    for wi, toks in zip(spoken, tokens):
        mine = spans[k:k + len(toks)]
        k += len(toks)
        s, e = mine[0].start * FRAME, mine[-1].end * FRAME
        conf = float(sum(sp.score * (sp.end - sp.start) for sp in mine) / max(1, sum(sp.end - sp.start for sp in mine)))
        out[wi] = {"text": words[wi], "start": round(s, 3), "end": round(max(e, s + 0.06), 3), "conf": round(conf, 3)}
    _fill_unspoken(out, words)
    return out  # type: ignore[return-value]


def _fill_unspoken(out: list[Optional[dict]], words: list[str]) -> None:
    """A word with no letters the aligner knows (digits, a symbol) takes the gap between its neighbours."""
    i = 0
    while i < len(out):
        if out[i] is not None:
            i += 1
            continue
        j = i
        while j < len(out) and out[j] is None:
            j += 1
        a = out[i - 1]["end"] if i > 0 else (out[j]["start"] - 0.3 * (j - i) if j < len(out) else 0.0)
        b = out[j]["start"] if j < len(out) else a + 0.3 * (j - i)
        a = max(0.0, a)
        step = max(0.06, (b - a) / (j - i))
        for n in range(i, j):
            s = a + (n - i) * step
            out[n] = {"text": words[n], "start": round(s, 3), "end": round(s + step, 3), "conf": 0.0}
        i = j


def to_source(t: float, keep: list[tuple[float, float]]) -> float:
    """A time in the cut audio, back in the original recording (the inverse of Cuts.map_time)."""
    pos = 0.0
    for a, b in keep:
        if t <= pos + (b - a) + 1e-6:
            return a + max(0.0, t - pos)
        pos += b - a
    return keep[-1][1] if keep else t


def aligned_raw(p, raw: dict, cuts) -> Optional[dict]:
    """The raw transcript with the script's words in place of the recogniser's, in source time; None when there is no script.
    Cached by the script and the cut audio. On failure the recogniser's words stay and a notice says why."""
    text = script_of(p)
    if not text or not p.cut_audio.exists():
        return None
    h = file_hash(p.dir / FILE, p.cut_audio, extra="mms-fa-v1")
    cache = read_json(p.dir / CACHE)
    if not (cache and cache.get("hash") == h):
        try:
            words = align(p.cut_audio, script_words(text))
        except Exception as e:                                # noqa: BLE001 — captions from speech recognition are still captions
            from ..notices import record as record_notice

            record_notice(p, "words", "The script could not be matched to the recording, so the captions are what speech recognition heard.", e)
            return None
        cache = {"hash": h, "words": words}
        write_json(p.dir / CACHE, cache)
    keep = [tuple(k) for k in cuts.keep]
    words = [{**w, "start": round(to_source(w["start"], keep), 3), "end": round(to_source(w["end"], keep), 3)} for w in cache["words"]]
    return {**raw, "words": words, "model": "script", "exact": True}

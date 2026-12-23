"""Does a drawn picture have lettering in it? Picture models draw fake words ("RRRUSTIER", map labels) even when the prompt says "no text".

The finder is PaddleOCR's PP-OCRv4 text detector (Apache 2.0, 4.7 MB), run with ONNX Runtime on the processor so it never takes the card from the
picture engine, in about a tenth of a second. It marks where characters are; a line of lettering is a found area at least four times wider than
tall. Dots, stars and icons are found too but are about as tall as they are wide, so they do not count: on 17 pictures from a real talk this told
the three with words (a map, labelled brains, "RRRUSTIER") from the 13 without, grids of symbols included; small axis numbers are missed.
The model is downloaded on first use (models.py "text-finder"); without it, or without the internet, nothing is checked and drawing goes on.
"""
from __future__ import annotations

import logging
import re
import threading
from pathlib import Path

from . import heavy

log = logging.getLogger(__name__)

SIDE = 960                  # the picture is looked at with its long side at most this many pixels (sizes below are at this scale)
WIDE = 4.0                  # a line of letters is at least this many times wider than tall
MIN_WIDTH = 40
_lock = threading.Lock()
_session = None
_failed_at = 0.0            # when the model could not be had (offline): tried again after RETRY seconds
RETRY = 600


def wants_words(prompt: str) -> bool:
    """A prompt that asks for words (a quoted text, a sign that says, a label) must not be redrawn for having them."""
    p = prompt.lower()
    if re.search(r"\bno (text|words|letters|lettering|labels?|writing)\b|\bwithout (text|words|letters|labels?)\b|\btextless\b|\bunlabell?ed\b", p):
        return False
    return bool(re.search(r"[\"\u201c][^\"\u201d]{2,}[\"\u201d]|\b(says|saying|reads|reading|written|lettering|labell?ed|caption|headline|title|logo|sign)\b", p))   # an apostrophe is not a quotation


def _load():
    global _session, _failed_at
    import time

    with _lock:
        if _session is None and (not _failed_at or time.monotonic() - _failed_at > RETRY):
            try:
                import onnxruntime as ort

                from . import models

                path = models.ensure("text-finder") / "ch_PP-OCRv4_det_infer.onnx"
                options = ort.SessionOptions()
                options.intra_op_num_threads = 2
                _session = ort.InferenceSession(str(path), options, providers=["CPUExecutionProvider"])
            except Exception as e:                       # offline, or no ONNX Runtime: the check is a help, never a reason to stop drawing
                _failed_at = time.monotonic()
                log.warning("lettering check is off: %s", str(e).split("\n")[0][:200])
    return _session


@heavy.step
def lines(picture: Path | str) -> list[tuple[int, int, int, int]] | None:
    """The lines of lettering found, as (x, y, width, height) at the SIDE scale; None when the check cannot run."""
    import cv2
    import numpy as np

    sess = _load()
    if sess is None:
        return None
    im = cv2.imread(str(picture), cv2.IMREAD_COLOR)
    if im is None:
        return None
    h, w = im.shape[:2]
    scale = min(1.0, SIDE / max(h, w))
    nh, nw = max(32, int(round(h * scale / 32)) * 32), max(32, int(round(w * scale / 32)) * 32)
    x = cv2.resize(im, (nw, nh)).astype("float32") / 255.0              # blue, green, red order, as the detector was trained
    x = (x - np.array([0.485, 0.456, 0.406], "float32")) / np.array([0.229, 0.224, 0.225], "float32")
    prob = sess.run(None, {sess.get_inputs()[0].name: x.transpose(2, 0, 1)[None].astype("float32")})[0][0, 0]
    count, labels, stats, _ = cv2.connectedComponentsWithStats((prob > 0.3).astype("uint8"), 8)
    found = []
    for i in range(1, count):
        bx, by, bw, bh, _area = (int(v) for v in stats[i])
        if bh < 4 or bw < MIN_WIDTH or bw < WIDE * bh:
            continue
        if float(prob[labels == i].mean()) < 0.6:
            continue
        found.append((bx, by, bw, bh))
    return found

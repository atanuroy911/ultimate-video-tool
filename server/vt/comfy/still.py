"""One generated picture, start to finish: a prompt in, a PNG in the project's media bin, with provenance and a cache.

The same prompt, size, seed and workflow version is the same picture, so asking twice never renders twice. Everything the
person should be told (a missing model, a server that is down) comes back as a ComfyError in words.
"""
from __future__ import annotations

import hashlib
import json
import os
import tempfile
import time
from pathlib import Path
from typing import Callable, Optional

from .. import lettering
from ..util import now_iso, read_json, write_json
from .client import ComfyClient, ComfyError, output_files
from .workflows import Workflow

PROVENANCE = "comfy_stills.json"


def still_key(workflow: Workflow, prompt: str, aspect: str, seed: int) -> str:
    graph = json.dumps(workflow.graph, sort_keys=True, separators=(",", ":"))
    raw = "|".join([workflow.id, str(workflow.version), graph, prompt.strip(), aspect, str(seed)])
    return hashlib.sha1(raw.encode("utf-8")).hexdigest()[:16]


def generate_still(project, client: ComfyClient, workflow: Workflow, prompt: str, *, aspect: str = "9:16", seed: int = 1, caption: str = "",
                   scene: Optional[str] = None, progress: Callable[[float, str], None] = lambda fraction, message: None,
                   cancelled: Callable[[], bool] = lambda: False, timeout: float = 600.0, checked: bool = False, redraw_lettering: bool = True):
    """Returns (MediaItem, provenance record). `checked=True` skips the server check when the caller has just made it for a whole batch.
    A picture with lettering in it that its prompt did not ask for (lettering.py) is drawn once more with another seed, and the one with fewer
    lines of lettering is kept; the record says how many it has and what was redrawn."""
    from ..director.media import add_media

    if workflow.kind != "image":
        raise ComfyError(f"{workflow.label} makes clips, not pictures.", kind="rejected")
    started = time.time()
    key = still_key(workflow, prompt, aspect, seed)
    log = read_json(project.dir / PROVENANCE, {"stills": []}) or {"stills": []}
    for earlier in log["stills"]:
        if earlier.get("key") == key and any(m.id == earlier["media"] for m in project.meta().media):
            return next(m for m in project.meta().media if m.id == earlier["media"]), earlier
    if not checked:
        problems = workflow.problems(client.object_info())
        if problems:
            raise ComfyError(f"{workflow.label} cannot run on this server: " + "; ".join(problems[:4]), kind="rejected", detail=problems)
    def draw(seed_: int, work: Path, start: float, span: float):
        graph_, used_ = workflow.patched(image="", prompt=prompt, aspect=aspect, seconds=0, seed=seed_, prefix=f"video_tool/{project.id}")
        prompt_id_ = client.submit(graph_)
        entry = client.wait(prompt_id_, lambda fraction, message: progress(start + span * fraction, message), cancelled, timeout)
        files = output_files(entry, workflow.output) or output_files(entry)
        if not files:
            raise ComfyError("ComfyUI finished but produced no picture.", kind="failed", detail=entry.get("outputs"))
        raw_ = client.download(files[0]["filename"], files[0]["subfolder"], files[0]["type"], work / f"still_{key}_{used_['seed']}.png")
        return graph_, used_, prompt_id_, raw_

    progress(0.05, "Queued")
    check = redraw_lettering and os.environ.get("VT_LETTERING_CHECK", "1") != "0" and not lettering.wants_words(prompt)
    with tempfile.TemporaryDirectory(prefix="vt-tmp-") as work_dir:
        graph, used, prompt_id, raw = draw(seed, Path(work_dir), 0.1, 0.8 if not check else 0.6)
        found = lettering.lines(raw) if check else None
        redrawn = None
        if found:                                          # a word the picture model made up: one more try, keep the cleaner one
            progress(0.7, f"The picture had lettering in it ({len(found)} line{'s' if len(found) > 1 else ''}); drawing it again")
            again = draw(int(used["seed"]) + 7919, Path(work_dir), 0.7, 0.25)
            found_again = lettering.lines(again[3])
            redrawn = {"seed": used["seed"], "lettering": len(found)}
            if found_again is not None and len(found_again) < len(found):
                (graph, used, prompt_id, raw), found = again, found_again
            else:
                redrawn["kept_first"] = True
        raw = Path(raw).replace(Path(work_dir) / f"still_{key}.png")          # the media id comes from this name: the same as before the check
        item = add_media(project, raw, caption=caption or prompt[:80], tags=["generated", "still"], source="comfyui", licence="generated locally")
    record = {"key": key, "media": item.id, "workflow": workflow.id, "workflow_version": workflow.version, "prompt": prompt, "seed": used["seed"],
              "model_label": workflow.label, "models": sorted({v for node in graph.values() for k,v in node.get("inputs",{}).items() if isinstance(v,str) and v.endswith((".safetensors", ".gguf", ".ckpt", ".pt"))}),
              "aspect": aspect, "size": [used["width"], used["height"]], "prompt_id": prompt_id, "scene": scene,
              "seconds_taken": round(time.time() - started, 1), "made_at": now_iso(), "server": client.url,
              **({"lettering": len(found)} if found is not None else {}), **({"redrawn": redrawn} if redrawn else {})}
    log["stills"].append(record)
    write_json(project.dir / PROVENANCE, log)
    progress(1.0, "Done")
    return item, record

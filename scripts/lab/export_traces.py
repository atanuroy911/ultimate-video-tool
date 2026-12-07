"""Export the director's trajectories as training data (docs/plans/PLAN-AGENTIC.MD phase H).

    python scripts/lab/export_traces.py <projects root> <out.jsonl> [--director claude] [--all]

Each guided look becomes one chat example: the brief, the prompt with its frame, and the director's answer. By default only looks whose
actions were all accepted are kept (a refused action is not something to learn from). Agent-mode tool calls are exported per project as one
sequence of looks and actions. Nothing is trained here: that waits for the owner, on the V100.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path


def _clean(rec: dict) -> bool:
    return not any(str(r.get("answer", "")).startswith(("refused", "repeat", "no change")) for r in rec.get("results") or [])


def export(root: Path, out: Path, director: str = "", keep_all: bool = False) -> dict:
    looks = sequences = 0
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("w", encoding="utf-8") as fh:
        for path in sorted(root.glob("*/director_trace.jsonl")):
            recs = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
            steps = []
            for rec in recs:
                if rec.get("mode") == "guided":
                    if director and not str(rec.get("director", "")).startswith(director):
                        continue
                    if not keep_all and not _clean(rec):
                        continue
                    frame = str((path.parent / rec["frame"]).resolve()) if rec.get("frame") else None
                    user = ([{"type": "image", "path": frame}] if frame else []) + [{"type": "text", "text": rec["prompt"]}]
                    fh.write(json.dumps({"kind": "look", "project": rec.get("project"), "director": rec.get("director"), "messages": [
                        {"role": "system", "content": rec.get("system", "")},
                        {"role": "user", "content": user},
                        {"role": "assistant", "content": json.dumps(rec.get("answer"), ensure_ascii=False)}],
                        "results": rec.get("results"), "changed": rec.get("changed")}, ensure_ascii=False) + "\n")
                    looks += 1
                elif rec.get("mode") == "agent":
                    step = {k: rec.get(k) for k in ("tool", "scene", "action", "answer", "changed", "at", "measured") if rec.get(k) is not None}
                    if rec.get("frame"):
                        step["frame"] = str((path.parent / rec["frame"]).resolve())
                    steps.append(step)
            if steps:
                fh.write(json.dumps({"kind": "agent", "project": path.parent.name, "steps": steps}, ensure_ascii=False) + "\n")
                sequences += 1
    return {"looks": looks, "sequences": sequences, "out": str(out)}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("root", type=Path)
    ap.add_argument("out", type=Path)
    ap.add_argument("--director", default="", help="only looks by this director, for example claude")
    ap.add_argument("--all", action="store_true", help="keep looks with refused actions too")
    a = ap.parse_args()
    print(json.dumps(export(a.root, a.out, a.director, a.all)))

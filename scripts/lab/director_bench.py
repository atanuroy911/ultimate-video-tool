"""The director bench (docs/plans/PLAN-AGENTIC.MD phase G): the same cut, each director's review loop, the same measures.

    python scripts/lab/director_bench.py <project dir> <out root> [--scenes scenes.json] [--directors claude-cli local:gemma4:e4b ...]

Each director gets its own copy of the project (one director per video), starting from the same scenes. Measured per director: faults
measured before and after, looks (calls), changes kept, tool answers by kind (done, refused, no change, repeat, partly), scenes handed to
the person after two looks without progress, facts kept on purpose, wall-clock time, and contact sheets before and after for an editor's
judgement. Trajectories are kept (VT_DIRECTOR_TRACE). Writes bench.json and bench.md in the out root.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
import time
from pathlib import Path

KINDS = ("done", "refused", "no change", "repeat", "partly")


def _measure(p) -> list[dict]:
    from vt.compose import FORMATS
    from vt.director_review import _frame_times, _left
    from vt.render.hyperframes import frame_facts

    times = _frame_times(p.comp_dir / FORMATS[p.meta().aspect]["tag"], p.scenes())
    return _left((times, frame_facts(p.comp_dir / FORMATS[p.meta().aspect]["tag"], [t for _, t in times])) if times else None, {})


def _provider(who: str):
    from vt.ai import providers as AIP
    if who.startswith("local"):
        return AIP.OllamaProvider(who.split(":", 1)[1] if ":" in who else None)
    if who.startswith("claude-cli"):
        return AIP.ClaudeCLIProvider(who.split(":", 1)[1] if ":" in who else "")
    raise SystemExit(f"unknown director {who!r}: local:<model> or claude-cli[:<model>]")


def run_one(src: Path, root: Path, who: str, scenes: Path | None) -> dict:
    from vt import director_review as R
    from vt.ai import providers as AIP
    from vt.ai import talk
    from vt.pipeline import compose_all
    from vt.project import Project

    name = f"{src.name}--{who.replace(':', '-')}"
    dst = root / name
    if dst.exists():
        shutil.rmtree(dst)
    shutil.copytree(src, dst, ignore=shutil.ignore_patterns("exports", "snapshots", "qa_frames", "thumbs", "cover_frames", "trace"))
    for f in (R.REPORT, "director_tools.json", R.TRACE):
        (dst / f).unlink(missing_ok=True)
    if scenes:
        shutil.copyfile(scenes, dst / "scenes.json")
    p = Project(dst.name, dst.parent)
    compose_all(p)
    before = _measure(p)
    R.contact_sheet(p, root / f"{name}-before.png")
    prov = _provider(who)
    t = time.time()
    with talk.for_project(p.dir), AIP.use_provider(prov):
        rep = R.review(p, lambda f, m: print(f"  {who} {f:.2f} {m}", flush=True), provider=prov)
    seconds = round(time.time() - t)
    R.contact_sheet(p, root / f"{name}-after.png")
    answers = {k: 0 for k in KINDS}
    plan_refused = 0
    for rnd in rep.get("rounds", []):
        for row in rnd:
            plan_refused += bool(row.get("refused"))
            for a in row.get("actions", []):
                kind = next((k for k in KINDS if a["answer"].startswith(k)), None)
                if kind:
                    answers[kind] += 1
    return {"director": who, "model": prov.model(), "project": name, "seconds": seconds, "calls": rep.get("calls"), "changed": rep.get("changed"),
            "faults_before": sum(len(x["facts"]) for x in before), "faults_after": sum(len(x["facts"]) for x in rep.get("left", [])),
            "kept": sum(len(v) for v in (rep.get("kept") or {}).values()), "stalled": len(rep.get("stalled") or []), "open": len(rep.get("open") or []),
            "answers": answers, "plan_refused": plan_refused, "paused": rep.get("paused"), "left": rep.get("left")}


def table(rows: list[dict]) -> str:
    head = "| Director | Faults before → after | Kept | Looks | Changes | Done / refused / no change / repeat | Handed over | Time |\n|---|---|---|---|---|---|---|---|\n"
    return head + "".join(
        f"| {r['director']} ({r['model']}) | {r['faults_before']} → {r['faults_after']} | {r['kept']} | {r['calls']} | {r['changed']} | "
        f"{r['answers']['done']} / {r['answers']['refused']} / {r['answers']['no change']} / {r['answers']['repeat']} | {r['stalled']} | {r['seconds']} s"
        + (" (paused)" if r.get("paused") else "") + " |\n" for r in rows)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("project", type=Path)
    ap.add_argument("root", type=Path)
    ap.add_argument("--scenes", type=Path, default=None, help="start every director from these scenes")
    ap.add_argument("--directors", nargs="+", default=["claude-cli", "local:gemma4:e4b", "local:gemma4:e2b"])
    a = ap.parse_args()
    os.environ.setdefault("VT_DIRECTOR_TRACE", "1")
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
    a.root.mkdir(parents=True, exist_ok=True)
    rows = []
    for who in a.directors:
        try:
            rows.append(run_one(a.project, a.root, who, a.scenes))
        except Exception as e:                                          # noqa: BLE001  one director failing does not stop the bench
            rows.append({"director": who, "error": str(e)[:400]})
            print(f"{who}: {e}", flush=True)
        (a.root / "bench.json").write_text(json.dumps(rows, indent=1, ensure_ascii=False), encoding="utf-8")
    ok = [r for r in rows if "error" not in r]
    (a.root / "bench.md").write_text(table(ok) + "".join(f"\n{r['director']}: {r['error']}\n" for r in rows if "error" in r), encoding="utf-8")
    print(table(ok))

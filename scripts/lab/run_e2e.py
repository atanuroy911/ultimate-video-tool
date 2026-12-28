"""Run every browser suite in client/studio/e2e against a running Studio (scratch server) and write one row per suite.

    python scripts/lab/run_e2e.py <studio url> <out.md> [--only a,b] [--timeout 300] [--skip crawl,...]

The Studio must already proxy to a scratch server (see `vt_lab.py scratch start`). A suite is passing when it exits 0; the row says the counts it printed, or the first failing line.
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
E2E = ROOT / "client" / "studio" / "e2e"


def put_back(keep: Path, ref: Path) -> None:
    """The sample video as it was. The server may still be writing into it for the suite that just ended, so a folder that comes back is removed again."""
    for _ in range(20):
        shutil.rmtree(ref, ignore_errors=True)
        try:
            shutil.copytree(keep, ref)
            return
        except FileExistsError:
            time.sleep(0.5)
    raise SystemExit(f"{ref} is still being written to after 10 seconds")


def quiet_server(url: str, seconds: int = 60) -> None:
    """Stop what the suite before left running (a voice, a video): the next one would wait behind it, or find its own video "already being made"."""
    def ask(path: str, method: str = "GET"):
        with urllib.request.urlopen(urllib.request.Request(url.rstrip("/") + path, method=method, data=b"{}" if method == "POST" else None, headers={"content-type": "application/json"}), timeout=15) as r:
            return json.loads(r.read())

    end, told = time.time() + seconds, set()
    while time.time() < end:
        try:
            left = [j for j in ask("/api/jobs") if j.get("status") in ("queued", "running")]
            for j in left:
                if j["id"] not in told:
                    told.add(j["id"])
                    ask(f"/api/jobs/{j['id']}/cancel", "POST")
            if not left:
                return
        except (OSError, ValueError):                                 # the server is starting again (a suite restarts it)
            pass
        time.sleep(1)
    print(f"    (something is still running after {seconds} s: " + ", ".join(sorted(told)) + ")", flush=True)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("url")
    ap.add_argument("out")
    ap.add_argument("--only", default="")
    ap.add_argument("--skip", default="")
    ap.add_argument("--again", action="store_true", help="run a failed suite once more from a fresh copy; the row says so when it needed that")
    ap.add_argument("--part", default="", help="2/4: the second of four equal parts, for running on several machines at once")
    ap.add_argument("--timeout", type=int, default=300)
    a = ap.parse_args()
    suites = sorted(p.stem for p in E2E.glob("*.mjs") if not p.stem.startswith("_") and p.stem != "common")
    if a.only:
        suites = [s for s in suites if s in a.only.split(",")]
    suites = [s for s in suites if s not in a.skip.split(",")]
    if a.part:
        i, n = (int(x) for x in a.part.split("/"))
        suites = suites[i - 1::n]
    rows = []
    # Suites change the project and settings they run on. With VT_DATA (the scratch server's data folder) each suite starts from the same
    # `reference` project and settings: they are copied before it runs and put back after, so a result never depends on the order.
    data = Path(__import__("os").environ["VT_DATA"]) if __import__("os").environ.get("VT_DATA") else None
    ref = data / "projects" / "reference" if data else None
    keep = data / ".e2e-runner-reference" if data else None          # outside projects/: the server would list a copy there as a second video
    settings = data / "settings.json" if data else None
    if ref and ref.is_dir():
        shutil.rmtree(keep, ignore_errors=True)
        shutil.copytree(ref, keep)
    settings_text = settings.read_bytes() if settings and settings.exists() else None
    first: dict[str, str] = {}                                    # what a suite said on its first, failed try
    queue = list(suites)
    while queue:
        name = queue.pop(0)
        quiet_server(a.url)
        if keep and keep.is_dir():
            put_back(keep, ref)
        if settings_text is not None:
            settings.write_bytes(settings_text)
        t0 = time.time()
        env = {**__import__("os").environ, "VT_URL": a.url, "VT_PROJECT": "reference"}
        try:
            r = subprocess.run(["node", f"e2e/{name}.mjs"], cwd=E2E.parent, env=env, capture_output=True, text=True, timeout=a.timeout, encoding="utf-8", errors="replace")
            out, code = (r.stdout + r.stderr), r.returncode
        except subprocess.TimeoutExpired as e:
            out, code = ((e.stdout or b"").decode("utf-8", "replace") if isinstance(e.stdout, bytes) else (e.stdout or "")) + "\nTIMED OUT", 124
        took = round(time.time() - t0)
        counts = re.findall(r"(\d+) passed, (\d+) failed", out)
        fails = [ln.strip() for ln in out.splitlines() if ln.strip().startswith("FAIL")]
        wait = re.findall(r"waiting for (.*)", out)
        note = f"{counts[-1][0]} passed, {counts[-1][1]} failed" if counts else ("no counts printed")
        why = (fails[0] if fails else (("waiting for " + wait[0].strip()[:90]) if wait else ("timed out" if code == 124 else (next((ln.strip()[:110] for ln in reversed(out.strip().splitlines()) if ln.strip() and not ln.strip().startswith(("Node.js v", "}", "at "))), "no output")))))
        if code != 0 and a.again and name not in first:
            first[name] = why
            queue.insert(0, name)
            print(f"{name:28} again: {why}", flush=True)
            continue
        if code == 0 and name in first:
            note += f" (second try; first: {first[name][:80]})"
        rows.append((name, "PASS" if code == 0 else "FAIL", note, why if code != 0 else "", took))
        print(f"{name:28} {'PASS' if code == 0 else 'FAIL':5} {note:24} {took:4}s  {why if code != 0 else ''}", flush=True)
        if code != 0:                                                         # what it said, so a failure on GitHub can be understood from here
            print("\n".join("    | " + ln[:1500] for ln in out.splitlines()[-60:]), flush=True)
        Path(a.out).write_text("| suite | result | counts | first problem | seconds |\n|---|---|---|---|---|\n" + "\n".join(f"| {n} | {s} | {c} | {w.replace('|', '/')} | {t} |" for n, s, c, w, t in rows) + "\n", encoding="utf-8")
    if keep and keep.is_dir():
        put_back(keep, ref)
        shutil.rmtree(keep, ignore_errors=True)
    if settings_text is not None:
        settings.write_bytes(settings_text)
    bad = [r for r in rows if r[1] != "PASS"]
    print(f"\n{len(rows) - len(bad)} of {len(rows)} suites pass")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())

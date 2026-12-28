// Once after each update: is everything the new version needs still in place (vt/update_check.py)? One line when all is well; otherwise what is
// missing, how large it is, and one button that gets it. It never downloads by itself.
import { useCallback, useEffect, useState } from "react";
import { get, post } from "../api";
import { toast } from "../store";
import type { JobInfo as Job } from "../types";
import { Spinner } from "../ui";

interface Row { name: string; ok: boolean; detail: string; fix: string; gb: number }
interface Check { state: "none" | "running" | "ok" | "attention"; version: string; rows: Row[]; gb: number; download: string[]; repair: boolean }

export default function UpdateCheck() {
  const [c, setC] = useState<Check | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [repairing, setRepairing] = useState(false);
  const load = useCallback(() => get<Check>("/api/setup/update-check").then((x) => { setC(x); return x; }), []);
  useEffect(() => { load().catch(() => {}); }, [load]);                    // an older engine does not know the question: nothing is shown
  const working = job?.status === "queued" || job?.status === "running";
  useEffect(() => {
    if (c?.state !== "running" && !repairing) return;
    const timer = setInterval(() => load().then((x) => { if (x.state !== "running") setRepairing(false); }).catch(() => {}), 3000);      // during a repair the engine is away for a while
    return () => clearInterval(timer);
  }, [c?.state, repairing, load]);
  useEffect(() => {
    if (!job || !working) return;
    const timer = setInterval(() => get<Job>(`/api/jobs/${job.id}`).then((j) => {
      setJob(j);
      if (j.status === "done") load().catch(() => {});
      else if (j.status !== "queued" && j.status !== "running") toast(j.error || "The download stopped. Try again.", "err");
    }).catch(() => {}), 1500);
    return () => clearInterval(timer);
  }, [job?.id, working, load]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!c || !(c.state === "ok" || c.state === "attention" || (c.state === "running" && repairing))) return null;       // also for an answer it does not know: this stands on every page
  const away = () => { setC(null); post("/api/setup/update-check/seen").catch(() => {}); };
  const fetchMissing = () => post<Job>("/api/setup/update-check/download").then(setJob).catch((e) => toast(e.message, "err"));
  const repair = () => post("/api/setup/update-check/repair").then(() => setRepairing(true)).catch((e) => toast(e.message, "err"));
  const bad = (c.rows || []).filter((r) => !r.ok);
  if (c.state === "ok") return (
    <div className="banner ok update-check" role="status" data-testid="update-check">
      <div className="grow"><strong>Updated to {c.version}.</strong> Setup and models checked: everything is in place.</div>
      <button className="btn sm ghost" onClick={away}>Done</button>
    </div>
  );
  return (
    <div className="banner warn update-check" role="status" data-testid="update-check">
      <div className="grow">
        <strong>{repairing ? "Repairing…" : `Updated to ${c.version}. ${bad.length === 1 ? "One thing needs" : `${bad.length} things need`} attention.`}</strong>
        {repairing ? <div className="small muted">The app gets what is missing. This can take a few minutes.</div>
          : <ul className="small">{bad.map((r) => <li key={r.name}><strong>{r.name}.</strong> {r.detail}</li>)}</ul>}
      </div>
      {repairing || working ? <span className="small update-check-busy"><Spinner /> {working ? `${Math.round((job?.frac ?? 0) * 100)} %` : ""}</span> : <>
        <button className="btn sm ghost" onClick={away}>Not now</button>
        {c.repair ? <button className="btn sm primary" onClick={repair}>Repair</button>
          : c.download?.length > 0 && <button className="btn sm primary" onClick={fetchMissing}>Download {c.gb} GB</button>}
      </>}
    </div>
  );
}

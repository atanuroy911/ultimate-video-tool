// The notices under the editor's top bar (W8.6): the plan was replaced, the built-in rules directed the video, extras were skipped, and an
// assistant changed the video while the editor was closed (W14.3: Undo or Keep). Each says what happened and offers one way to act on it.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { del, get, post } from "../api";
import { changer, onChangeDetail, toast } from "../store";
import type { Review } from "../review/useReview";

export default function EditorNotices({ r, sceneIndexById }: { r: Review; sceneIndexById: Record<string, number> }) {
  const p = r.project.data;
  const id = p?.id ?? "";
  /* W14.3: what an assistant changed while this editor was closed (vt/agent_undo.py): offered once, Undo or Keep */
  const [awayChange, setAwayChange] = useState<{ by: string; last: number; changed: string[]; removed: string[] } | null>(null);
  useEffect(() => {
    const key = `vt-open-${id}`;
    let seen = 0;
    try { seen = Number(localStorage.getItem(key) || 0); } catch { /* private window */ }
    get<{ by?: string; last?: number; changed?: string[]; removed?: string[] }>(`/api/projects/${id}/agent-change`)
      .then((c) => { if (c?.by && (c.last ?? 0) * 1000 > seen) setAwayChange({ by: c.by, last: c.last!, changed: c.changed ?? [], removed: c.removed ?? [] }); })
      .catch(() => {});
    const mark = () => { try { localStorage.setItem(key, String(Date.now())); } catch { /* private window */ } };
    mark();
    const t = window.setInterval(mark, 15000);
    const off = onChangeDetail((d) => { if (d.project === id) mark(); });          // a change seen here is in the editor's own undo
    window.addEventListener("beforeunload", mark);
    return () => { mark(); off(); window.clearInterval(t); window.removeEventListener("beforeunload", mark); };
  }, [id]);
  if (!p) return null;
  return (
    <>
      {p.plan_notice && (
        <div className="banner warn" style={{ margin: "8px 12px 0" }}>
          <div className="grow"><strong>Your scene plan was replaced</strong><div className="small muted">{p.plan_notice.message}</div></div>
          <button className="btn sm" onClick={() => del(`/api/projects/${id}/plan-notice`).then(r.reloadAll)}>Got it</button>
        </div>
      )}
      {p.ai_notice && (
        <div className="banner warn" style={{ margin: "8px 12px 0" }}>
          <div className="grow"><strong>The built-in rules directed this video</strong><div className="small muted">{p.ai_notice.message} Try ⋯ → Direct this video again, or check the AI in Settings. Video settings → Details shows what it answered.</div></div>
          <Link className="btn sm" to="/settings">Settings</Link>
        </div>
      )}
      {!!p.notices?.length && (
        <div className="banner" role="status" style={{ margin: "8px 12px 0" }}>
          <div className="grow"><strong>{p.notices.length === 1 ? "One extra was skipped" : `${p.notices.length} extras were skipped`}</strong>
            <ul className="small muted" style={{ margin: "4px 0 0", paddingLeft: 18 }}>{p.notices.map((n, i) => <li key={i} title={n.error}>{n.message}</li>)}</ul></div>
          <button className="btn sm" onClick={() => del(`/api/projects/${id}/notices`).then(r.reloadAll)}>Got it</button>
        </div>
      )}
      {awayChange && (() => {
        const who = changer(`mcp:${awayChange.by}`) ?? "An assistant";
        const n = awayChange.changed.length + awayChange.removed.length;
        const what = n === 1 ? `scene ${(sceneIndexById[awayChange.changed[0]] ?? -1) + 1 || awayChange.changed[0] || awayChange.removed[0]}` : `${n} scenes`;
        const when = new Date(awayChange.last * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        return (
          <div className="banner" role="status" style={{ margin: "8px 12px 0" }} data-testid="away-change">
            <div className="grow"><strong>{who} changed {what} while the editor was closed</strong><div className="small muted">Last change at {when}. Undo puts the video back as it was before {who === "An assistant" ? "it" : who} started.</div></div>
            <button className="btn sm" onClick={() => post(`/api/projects/${id}/agent-change/undo`).then(() => { setAwayChange(null); toast(`Undid ${who}'s change`, "ok"); r.reloadAll(); }).catch((e) => toast(e.message, "err"))}>Undo {who}'s change</button>
            <button className="btn sm ghost" onClick={() => post(`/api/projects/${id}/agent-change/keep`).then(() => setAwayChange(null)).catch(() => setAwayChange(null))}>Keep</button>
          </div>
        );
      })()}
    </>
  );
}

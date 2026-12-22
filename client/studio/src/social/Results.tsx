import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Check, ImageUp, RefreshCw } from "lucide-react";
import { fmtTime, post, put, upload } from "../api";
import { useFetch } from "../hooks";
import { Spinner } from "../ui";
import type { Channel } from "../types";
import RetentionChart, { type Band, type Curve, type Drop } from "./RetentionChart";
import "./results.css";

export type Known = { avg_percent: number | null; usual: number | null; views: number | null };
type Numbers = { duration: number | null; views: number | null; avg_seconds: number | null; avg_percent: number | null; early: number | null; ctr: number | null };
type Note = { text: string; by: string; videos: number; state: "offered" | "added" | "dismissed"; channel?: string };
type R = Numbers & { id: string | null; duration: number; curve: Curve; source: "youtube" | "picture" | "typed"; fetched_at: string; early_at: number; matches: boolean; drops: Drop[]; note: Note | null;
  usual: { videos: number; avg_percent?: number; early?: number; band?: Band } };
type View = { results: R | null; posted: { account_name: string; remote_id: string; permalink: string }[]; repeated: { tag: string; videos: number; of: number; text: string }[];
  channel: { id: string; name: string } | null; accounts: { id: string; name: string }[] };

const OLD = 12 * 3600 * 1000;
const FIELDS: [keyof Numbers, string, string][] = [["duration", "Length", "seconds"], ["avg_percent", "Average viewed", "%"], ["avg_seconds", "Average time watched", "seconds"], ["early", "Still watching after the opening", "%"], ["views", "Views", ""], ["ctr", "Clicked after seeing it", "%"]];

/** How a posted video held its viewers: the numbers, the curve over the channel's usual, the moments people left, and a note for the next videos. */
export default function Results({ projectId, length, onAccounts, onChange }: { projectId: string; length: number; onAccounts: () => void; onChange: () => void }) {
  const url = `/api/projects/${projectId}/results`;
  const first = useFetch<View>(url), [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState(""), [error, setError] = useState(""), [picked, setPicked] = useState<number | null>(null);
  const [link, setLink] = useState(""), [form, setForm] = useState<{ v: Record<string, string>; points: [number, number][]; source: "typed" | "picture" } | null>(null);
  const file = useRef<HTMLInputElement>(null), asked = useRef(false);
  const v = view ?? first.data, r = v?.results ?? null;
  async function run(what: string, fn: () => Promise<View | void>) {
    setBusy(what); setError("");
    try { const got = await fn(); if (got) { setView(got); onChange(); } } catch (e: any) { setError(e.message || "That did not work. Try again."); } finally { setBusy(""); }
  }
  const youtube = (video = "") => run("Asking YouTube…", async () => { const got = await post<View>(`${url}/youtube?quiet=1`, { video }); setLink(""); setPicked(null); return got; });
  useEffect(() => {                                    // a video posted from here looks after itself: its numbers are asked for when they are missing or old
    if (!first.data || asked.current) return;
    asked.current = true;
    const { results, posted, accounts } = first.data;
    if (posted.length && accounts.length && (!results || (results.source === "youtube" && Date.now() - new Date(results.fetched_at).getTime() > OLD))) youtube();
  }, [first.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const picture = (f?: File) => f && run("Reading your screenshot…", async () => {
    const d = new FormData(); d.append("file", f);
    const got = await upload<Numbers & { points: [number, number][] }>(`${url}/picture?quiet=1`, d);
    setForm({ source: "picture", points: got.points, v: Object.fromEntries(FIELDS.map(([k]) => [k, got[k] == null ? (k === "duration" && length ? String(Math.round(length)) : "") : String(got[k])])) });
  });
  const type = () => setForm({ source: "typed", points: [], v: Object.fromEntries(FIELDS.map(([k]) => [k, k === "duration" ? String(Math.round(r?.duration || length || 0) || "") : r?.[k] == null ? "" : String(r[k])])) });
  const save = () => run("Saving…", async () => {
    const got = await put<View>(`${url}?quiet=1`, { ...Object.fromEntries(FIELDS.map(([k]) => [k, form!.v[k]?.trim() ? Number(form!.v[k]) : null])), points: form!.points, source: form!.source });
    setForm(null); setPicked(null); return got;
  });

  if (first.error) return <div className="banner err" role="alert">{first.error}</div>;
  if (!v) return <p role="status">Loading…</p>;
  const shot = <button className="btn" disabled={!!busy} onClick={() => file.current?.click()}><ImageUp size={15} /> Use a screenshot</button>;
  const byHand = <button className="btn ghost" disabled={!!busy} onClick={type}>Type the numbers</button>;
  return (
    <div className="results col">
      <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { picture(e.target.files?.[0]); e.target.value = ""; }} />
      {error && <div className="banner err" role="alert">{error}</div>}
      {busy && <p className="row small" role="status"><Spinner size={14} /> {busy}</p>}

      {form ? (
        <form className="col" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <div><h3>{form.source === "picture" ? "Is this right?" : "The numbers"}</h3><p className="small muted">{form.source === "picture" ? `Read from your screenshot${form.points.length ? ", with the curve" : "; there was no curve in it"}. Correct anything that is wrong.` : "From this video's Analytics page in YouTube Studio. Leave out what you do not have."}</p></div>
          <div className="results-form">{FIELDS.map(([k, label, unit]) => <label className="field" key={k}>{label}{unit && <span className="small muted"> {unit}</span>}<input type="number" min={0} step="any" value={form.v[k]} onChange={(e) => setForm({ ...form, v: { ...form.v, [k]: e.target.value } })} /></label>)}</div>
          <div className="row"><button type="button" className="btn" disabled={!!busy} onClick={() => setForm(null)}>Cancel</button><button className="btn primary" disabled={!!busy}>Save results</button></div>
        </form>
      ) : !r ? (
        <div className="col results-start">
          <p>{v.posted.length ? "See where viewers stayed and where they left, next to your usual videos." : "When this video is on YouTube, see here where viewers stayed and where they left."}</p>
          {v.accounts.length ? (v.posted.length ? <button className="btn primary self-start" disabled={!!busy} onClick={() => youtube()}>Get the results from YouTube</button> :
            <form className="row wrap" onSubmit={(e) => { e.preventDefault(); youtube(link); }}><input className="grow" aria-label="Link of the video on YouTube" placeholder="Paste the YouTube link" value={link} onChange={(e) => setLink(e.target.value)} /><button className="btn primary" disabled={!!busy || !link.trim()}>Get the results</button></form>) :
            <button className="btn primary self-start" onClick={onAccounts}>Connect YouTube</button>}
          <div className="row wrap"><span className="small muted">Or:</span>{shot}{byHand}</div>
        </div>
      ) : <Shown r={r} v={v} projectId={projectId} picked={picked} setPicked={setPicked} busy={!!busy} run={run} url={url} tools={<>
          {v.accounts.length > 0 && r.id && <button className="btn sm" disabled={!!busy} onClick={() => youtube(r.id!)}><RefreshCw size={14} /> Update</button>}
          <button className="btn sm ghost" disabled={!!busy} onClick={() => file.current?.click()}>Use a screenshot</button><button className="btn sm ghost" disabled={!!busy} onClick={type}>Type the numbers</button></>} />}
    </div>
  );
}

function Shown({ r, v, projectId, picked, setPicked, busy, run, url, tools }: { r: R; v: View; projectId: string; picked: number | null; setPicked: (i: number | null) => void; busy: boolean; run: (what: string, fn: () => Promise<View | void>) => void; url: string; tools: React.ReactNode }) {
  const pct = (n: number | null | undefined) => (n == null ? null : `${Math.round(n)}%`);
  const early = `Still watching at ${Math.round(r.early_at)} s`;
  const tiles: [string, string | null, string | null][] = [
    ["Average viewed", pct(r.avg_percent), pct(r.usual.avg_percent)], [early, pct(r.early), pct(r.usual.early)], ["Average time watched", r.avg_seconds == null ? null : fmtTime(r.avg_seconds), null],
    ["Views", r.views == null ? null : r.views.toLocaleString("en"), null], ["Clicked after seeing it", r.ctr == null ? null : `${r.ctr}%`, null]];
  return <>
    <dl className="results-tiles">{tiles.filter(([, n]) => n !== null).map(([label, n, usual]) => <div key={label}><dt>{label}</dt><dd>{n}</dd>{usual && <span className="small muted">usually {usual}</span>}</div>)}</dl>
    {r.curve.length > 1 && <RetentionChart curve={r.curve} band={r.usual.band} duration={r.duration} drops={r.drops} picked={picked} onPick={setPicked} />}
    <p className="small muted">{r.usual.videos >= 3 ? `Usual: your last ${r.usual.videos} videos of about this length.` : "Your usual appears here once three videos of about this length have results."}{r.source === "picture" && r.curve.length > 1 ? " The curve was read from a picture, so it is approximate." : ""}</p>

    {r.curve.length > 1 && <section className="col"><h3>{r.drops.length ? "Where people left" : "No sudden drops"}</h3>
      {!r.drops.length && <p className="small muted">People left at an even pace. Nothing in this video drove them away at once.</p>}
      {!!r.drops.length && !r.matches && <p className="small muted">The video here has a different length from the one on YouTube, so what was on screen cannot be shown.</p>}
      <ol className="results-drops">{r.drops.map((d, i) => <li key={i} className={picked === i ? "on" : ""}>
        <button type="button" className="results-drop" aria-pressed={picked === i} onClick={() => setPicked(picked === i ? null : i)}><span className="ret-num">{i + 1}</span>
          <span className="grow"><strong>{fmtTime(d.start)} · {Math.round(d.lost)}% left</strong>{d.said && <span className="bn">“{d.said}”</span>}
            {(d.shown.length > 0 || d.still >= 5) && <span className="small muted bn">{[d.shown.length ? `On screen: ${d.shown.join(", ")}` : "", d.still >= 5 ? `nothing new for ${Math.round(d.still)} s` : ""].filter(Boolean).join(" · ")}</span>}</span></button>
        {r.matches && <Link className="btn sm ghost" to={`/p/${projectId}?t=${d.start}`} aria-label={`Open ${fmtTime(d.start)} in the editor`}>Open <ArrowRight size={14} /></Link>}</li>)}</ol>
    </section>}
    {!!r.drops.length && <Learn r={r} v={v} busy={busy} run={run} url={url} />}
    <div className="row wrap results-tools">{tools}</div>
  </>;
}

/** The note for the channel's director: suggested from what was measured, worded by the AI, added only by the person. */
function Learn({ r, v, busy, run, url }: { r: R; v: View; busy: boolean; run: (what: string, fn: () => Promise<View | void>) => void; url: string }) {
  const note = r.note?.state === "offered" || r.note?.state === "added" ? r.note : null;
  const channels = useFetch<Channel[]>(v.channel ? null : "/api/channels");
  const [text, setText] = useState(note?.text ?? ""), [to, setTo] = useState(v.channel?.id ?? "");
  useEffect(() => setText(note?.text ?? ""), [note?.text]);
  const suggest = () => run("Writing a note…", () => post<View>(`${url}/note?quiet=1`));
  const again = v.repeated[0];
  if (note?.state === "added") return <div className="banner ok"><Check size={16} /><span>Your next videos for {v.channel?.name ?? channels.data?.find((c) => c.id === note.channel)?.name ?? "this channel"} will follow: “{note.text}” <Link to="/channels">Channel notes</Link></span></div>;
  return <section className="results-learn col">
    <div><h3>For the next video</h3><p className="small muted">{again ? `In ${again.videos} of your last ${again.of} videos, ${again.text}.` : "Turn what happened here into a note the director reads before planning this channel's next videos."}</p></div>
    {note ? <>
      <textarea rows={3} aria-label="Note for the director" value={text} onChange={(e) => setText(e.target.value)} />
      {!v.channel && <label className="field">Channel<select value={to} onChange={(e) => setTo(e.target.value)}><option value="">Choose a channel…</option>{(channels.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
      <div className="row wrap"><button className="btn primary" disabled={busy || !text.trim() || !(v.channel || to)} onClick={() => run("Saving…", () => put<View>(`${url}/note?quiet=1`, { text, channel: v.channel?.id ?? to }))}>{v.channel ? `Add to ${v.channel.name}` : "Add to the channel"}</button>
        <button className="btn ghost" disabled={busy} onClick={() => run("Saving…", () => put<View>(`${url}/note?quiet=1`, {}))}>No, thanks</button></div>
    </> : <button className="btn self-start" disabled={busy} onClick={suggest}>Suggest a note</button>}
  </section>;
}

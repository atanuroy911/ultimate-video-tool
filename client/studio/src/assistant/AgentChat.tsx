// Claude Code or Codex in the Assistant pane (docs/plans/PLAN-WORKBENCH.MD W12.4). The real program runs in the desktop app (client/desktop/acp-agents.js); this page only
// sends what the person types and shows what comes back: the reply, the steps, and a permission card whenever the agent wants to do something that is not a Video Tool action.
import { sceneDrop } from "./dragRef";
import { addTo, useMention } from "./mention";
import { AttachButton, useGrow } from "./attach";
import { MoreHorizontal, Square, Send } from "lucide-react";
import { MenuItem, MenuLabel, MenuSep, Popover } from "../ds";
import { useEffect, useRef, useState } from "react";
import { pieces, type VtLink } from "./links";
import { blocks, type Inline } from "./markdown";
import { applyEvent, workedLabel, type Turn as TurnOf } from "./turns";
import "./assistant.css";
import type { VideoRef } from "./refs";
import { listen } from "./pending";

export interface AgentBridge {
  status(kind: string): Promise<{ found: boolean; logged_in: boolean; version: string; reason: string; adapter: boolean; models?: { id: string; name: string }[] }>;
  open(kind: string, projectId: string, o?: { resume?: string; model?: string; title?: string }): Promise<{ conversationId: string; resumed: boolean; note: string }>;
  send(id: string, text: string, refs: unknown[], images: unknown[]): Promise<{ ok: boolean }>;
  stop(id: string): Promise<unknown>;
  permission(id: string, requestId: string, choice: "once" | "chat" | "deny"): Promise<unknown>;
  list(projectId: string): Promise<{ sessionId: string; title: string; at: string; agent?: AgentKind }[]>;
  signIn(kind: string): Promise<unknown>;
  openInCode?(projectId: string): Promise<unknown>;
  onEvent(cb: (m: { conversationId: string; event: AgentEvent }) => void): () => void;
}
export type AgentKind = "claude" | "codex";
export type AgentEvent =
  | { type: "text"; text: string }
  | { type: "step"; id: string; title: string; tool?: string; status: string }
  | { type: "permission"; requestId: string; tool: string; what: string; title: string; detail: string }
  | { type: "done"; stopReason: string }
  | { type: "error"; kind: "limit" | "login" | "other"; message: string };

export type AgentRef = VideoRef;                                    // the one list of kinds: ./refs.ts (W13.1)
type Turn = TurnOf<AgentRef>;
interface Card { requestId: string; what: string; title: string; detail: string }

export const agentBridge = (): AgentBridge | undefined => (window as any).vtDesktop?.agents;

export const AGENTS: Record<AgentKind, { name: string; promise: string; models: [string, string][] }> = {
  claude: { name: "Claude Code", promise: "It works on this video through Video Tool's own tools, and asks you before it does anything else.",
    models: [["", "Claude's own default"], ["sonnet", "Sonnet: faster, lighter on your limit"], ["opus", "Opus: best, uses more of your limit"], ["haiku", "Haiku: fastest, for simple changes"]] },
  codex: { name: "Codex", promise: "It works on this video through Video Tool's own tools. It can look things up on the web, cannot run commands, and asks you before it changes a file.",
    models: [["", "Codex's own default"]] },                         // the rest of the list comes from the account (status().models)
};
/** W13.3: the picture under each region the person pointed at (cut on the server), so the agent sees exactly what they mean. At most 3; a picture
 *  that cannot be made is left out and the region still goes as numbers. */
async function regionPictures(projectId: string, refs: AgentRef[]): Promise<{ mime: string; data: string }[]> {
  const out: { mime: string; data: string }[] = [];
  for (const r of refs.filter((x) => x.kind === "region" && x.box && x.t != null).slice(0, 3)) {
    try {
      const b = r.box!;
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/frame-crop?t=${r.t}&x=${b.x}&y=${b.y}&w=${b.w}&h=${b.h}`);
      if (!res.ok) continue;
      const bytes = new Uint8Array(await res.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      out.push({ mime: "image/png", data: btoa(bin) });
    } catch { /* the region still goes as numbers */ }
  }
  return out;
}
const STARTERS = ["Tighten the opening", "Make the captions bigger", "Draw scene 2 as a shot"];          // W10.1: an empty conversation suggests where to start

/** A reply with its vt:// links as buttons (never as addresses: the window does not navigate). */
function Reply({ text, onLink }: { text: string; onLink?: (l: VtLink) => void }) {
  const run = (t: string, key: string) => pieces(t).map((x, i) => "link" in x
    ? <button key={`${key}.${i}`} type="button" className="agent-link" title="Show it in the video" onClick={() => onLink?.(x.link)}>{x.label}</button>
    : <span key={`${key}.${i}`}>{x.text}</span>);
  const line = (parts: Inline[], key: string) => parts.map((p, i) => p.kind === "bold" ? <strong key={`${key}-${i}`}>{run(p.text, `${key}-${i}`)}</strong>
    : p.kind === "code" ? <code key={`${key}-${i}`}>{p.text}</code> : <span key={`${key}-${i}`}>{run(p.text, `${key}-${i}`)}</span>);
  return <div className="agent-reply">{blocks(text).map((b, k) => b.kind === "p"
    ? <p key={k}>{b.lines.map((l, j) => <span key={j}>{j > 0 && <br />}{line(l, `${k}.${j}`)}</span>)}</p>
    : b.kind === "ul" ? <ul key={k}>{b.items.map((l, j) => <li key={j}>{line(l, `${k}.${j}`)}</li>)}</ul>
    : <ol key={k}>{b.items.map((l, j) => <li key={j}>{line(l, `${k}.${j}`)}</li>)}</ol>)}</div>;
}

/** `active`: this chat is the one on screen. A chat that is hidden keeps its conversation and lets the visible one take what the person points at. */
export default function AgentChat({ kind, active, projectId, title, onChanged, onLink }: { kind: AgentKind; active: boolean; projectId: string; title: string; onChanged: () => void; onLink?: (l: VtLink) => void }) {
  const bridge = agentBridge();
  const WHO = AGENTS[kind].name;
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [running, setRunning] = useState(false);
  const [card, setCard] = useState<Card | null>(null);
  const [problem, setProblem] = useState<{ kind: string; message: string } | null>(null);
  const [status, setStatus] = useState<{ found: boolean; logged_in: boolean; reason: string; models?: { id: string; name: string }[] } | null>(null);
  const [earlier, setEarlier] = useState<{ sessionId: string; title: string }[]>([]);          // W10.1: this video's earlier conversations, newest first
  const [note, setNote] = useState("");
  const [model, setModel] = useState("");
  const [refs, setRefs] = useState<AgentRef[]>([]);                  // what the person pointed at (Ctrl+L), sent as numbered references
  const box = useRef<HTMLTextAreaElement>(null);
  const mention = useMention(draft, setDraft, (r) => addTo(refs, setRefs, r as unknown as AgentRef));
  useGrow(box, draft);
  useEffect(() => !active ? undefined : listen("vt-ask-about", (x) => {                   // what was pointed at, also while this chat was still loading
    const r = x as AgentRef;
    if (!r || !r.kind) return;
    setRefs((all) => (all.some((y) => JSON.stringify(y) === JSON.stringify(r)) ? all : [...all, r].slice(-8)));
    setTimeout(() => box.current?.focus(), 30);
  }), [active]);
  useEffect(() => {                                                      // O6: the Studio's "Ask agent about this element" starts a message here
    if (!active) return;
    const on = (e: Event) => {
      const text = String((e as CustomEvent).detail?.text || "");
      delete (window as any).__vtAgentDraft;
      setDraft((d) => (d.trim() ? d : text));
      setTimeout(() => { const b = box.current; if (b) { b.focus(); b.setSelectionRange(b.value.length, b.value.length); } }, 30);
    };
    const waiting = (window as any).__vtAgentDraft;
    if (waiting) { delete (window as any).__vtAgentDraft; on(new CustomEvent("vt-agent-draft", { detail: { text: waiting } })); }
    window.addEventListener("vt-agent-draft", on);
    return () => window.removeEventListener("vt-agent-draft", on);
  }, [active]);
  const conv = useRef<string>("");
  const end = useRef<HTMLDivElement>(null);
  const denyRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!bridge) return;
    bridge.status(kind).then(setStatus).catch(() => setStatus({ found: false, logged_in: false, reason: `${WHO} could not be checked.` }));
    bridge.list(projectId).then((l) => setEarlier(l.filter((c) => (c.agent ?? "claude") === kind).slice(0, 8))).catch(() => {});
  }, [bridge, projectId, kind, WHO]);

  useEffect(() => {
    if (!bridge) return;
    return bridge.onEvent(({ conversationId, event }) => {
      if (conversationId !== conv.current) return;
      if (event.type === "text" || event.type === "step") setTurns((all) => applyEvent(all, event));
      else if (event.type === "permission") setCard({ requestId: event.requestId, what: event.what, title: event.title, detail: event.detail });
      else if (event.type === "done") { setRunning(false); setCard(null); setTurns((all) => applyEvent(all, { type: "done" })); onChanged(); }
      else if (event.type === "error") { setRunning(false); setCard(null); setProblem({ kind: event.kind, message: event.message }); onChanged(); }
    });
  }, [bridge, onChanged]);

  useEffect(() => { if (active) end.current?.scrollIntoView({ block: "end" }); }, [turns, card, problem, active]);
  useEffect(() => { if (card && active) denyRef.current?.focus(); }, [card, active]);

  if (!bridge) return <div className="agent-empty"><strong>{WHO}</strong><p>Available in the desktop app. Open the Video Tool app on this computer to use it here.</p></div>;
  if (status && !status.found) return <div className="agent-empty"><strong>{WHO} is not installed</strong><p>{status.reason || `Install ${WHO} on this computer, then come back.`}</p></div>;

  const begin = async (resume?: string) => {
    const o = await bridge.open(kind, projectId, { resume, title, model: model || undefined });
    conv.current = o.conversationId;
    setNote(o.note || (o.resumed ? "Continuing the earlier conversation." : ""));
    return o.conversationId;
  };
  const send = async (again?: string) => {
    const text = (again ?? draft).trim();
    if (!text || running) return;
    const sent = refs;
    setProblem(null); setDraft(""); setRunning(true); setRefs([]);
    setTurns((all) => [...all, { role: "me", text, steps: [], refs: sent }]);
    try {
      const id = conv.current || await begin();
      await bridge.send(id, text, sent, await regionPictures(projectId, sent));
    } catch (e: any) {
      setRunning(false);
      setProblem({ kind: "other", message: String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "") });
    }
  };
  const fresh = () => { conv.current = ""; setTurns([]); setRefs([]); setProblem(null); setNote(""); };
  const resume = async (sessionId: string) => {
    fresh();
    try { await begin(sessionId); } catch (e: any) { setProblem({ kind: "other", message: String(e?.message || e) }); }
  };
  const MODELS: [string, string][] = [...AGENTS[kind].models, ...(status?.models ?? []).map((m): [string, string] => [m.id, m.name])];
  const answer = async (choice: "once" | "chat" | "deny") => {
    const c = card; setCard(null);
    if (c) await bridge.permission(conv.current, c.requestId, choice).catch(() => {});
  };

  return (
    <div className="agent-chat">
      {!running && (                                                     /* W10.1, uncluttered: the rare controls fold into one menu */
        <div className="agent-bar">
          <Popover label="Conversation" buttonLabel="Conversation options" buttonClass="btn ghost icon sm" align="right" trigger={<MoreHorizontal size={16} />}>
            {turns.length > 0 && <MenuItem onClick={fresh}>New conversation</MenuItem>}
            {earlier.length > 0 && <><MenuLabel>Earlier conversations</MenuLabel>
              {earlier.map((c) => <MenuItem key={c.sessionId} onClick={() => resume(c.sessionId)}>{c.title.length > 40 ? c.title.slice(0, 40) + "…" : c.title || "Untitled"}</MenuItem>)}</>}
            {!conv.current && MODELS.length > 1 && <><MenuSep /><MenuLabel>Model for the next conversation</MenuLabel>
              {MODELS.map(([v, l]) => <MenuItem key={v || "default"} checked={model === v} onClick={() => setModel(v)}>{l}</MenuItem>)}</>}
            {bridge.openInCode && <><MenuSep /><MenuItem onClick={() => bridge.openInCode?.(projectId).catch((e: any) => setProblem({ kind: "other", message: String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "") }))}>Open in VS Code</MenuItem></>}
          </Popover>
        </div>)}
      <div className="agent-log" role="log" aria-live="polite">
        {!turns.length && <div className="agent-empty"><strong>{WHO}</strong>
          <p>Ask for a change in your own words. {AGENTS[kind].promise}</p>
          <div className="agent-starters">{STARTERS.map((s) => <button key={s} type="button" className="btn sm ghost" onClick={() => { setDraft(s); box.current?.focus(); }}>{s}</button>)}</div>
          {earlier[0] && <button className="btn sm" onClick={() => resume(earlier[0].sessionId)}>Continue “{earlier[0].title.slice(0, 40)}”</button>}</div>}
        {note && <p className="small muted agent-note">{note}</p>}
        {turns.map((t, i) => (
          <div key={i} className={`agent-turn ${t.role}`}>
            {t.steps.length > 0 && (t.took != null
              ? <details className="agent-worked"><summary>{workedLabel(t)}</summary>   {/* W10.2: finished steps fold into one row */}
                  <ul className="agent-steps">{t.steps.map((s) => <li key={s.id} className={s.status}><span className="dot" aria-hidden />{s.title}</li>)}</ul></details>
              : <ul className="agent-steps">{t.steps.map((s) => <li key={s.id} className={s.status}><span className="dot" aria-hidden />{s.title}</li>)}</ul>)}
            {t.refs && t.refs.length > 0 && <div className="agent-pills">{t.refs.map((r, j) => <span key={j} className="agent-pill">[{j + 1}] {r.label || r.kind}</span>)}</div>}
            {t.text && (t.role === "agent" ? <Reply text={t.text} onLink={onLink} /> : <p>{t.text}</p>)}
          </div>
        ))}
        {card && (
          <div className="agent-card" role="alertdialog" aria-label="Permission needed">
            <strong>{WHO} wants to {card.what}</strong>
            {card.detail && <code>{card.detail.length > 300 ? card.detail.slice(0, 300) + "…" : card.detail}</code>}
            <div className="row">
              <button className="btn sm" onClick={() => answer("once")}>Allow once</button>
              <button className="btn sm" onClick={() => answer("chat")}>Allow for this chat</button>
              <button className="btn sm primary" ref={denyRef} onClick={() => answer("deny")}>Deny</button>
            </div>
          </div>
        )}
        {problem && (
          <div className="agent-problem" role="alert">{problem.message}
            {problem.kind === "login" && <button className="btn sm" onClick={() => bridge.signIn(kind).catch(() => {})}>Sign in</button>}
            {problem.kind === "other" && turns.some((t) => t.role === "me") && <button className="btn sm" onClick={() => send([...turns].reverse().find((t) => t.role === "me")!.text)}>Try again</button>}</div>
        )}
        <div ref={end} />
      </div>
      {refs.length > 0 && <div className="agent-pills agent-pills-draft" aria-label="What you are pointing at">{refs.map((r, j) => (
        <span key={j} className="agent-pill">[{j + 1}] {r.label || r.kind}<button type="button" aria-label={`Remove ${r.label || r.kind}`} onClick={() => setRefs((all) => all.filter((_, k) => k !== j))}>×</button></span>))}</div>}
      <form className="agent-composer" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <div className="mention-anchor">
          {mention.menu(box.current)}
          <textarea ref={box} {...sceneDrop()} value={draft} rows={2} placeholder={`Tell ${WHO} what to change · @ points at a scene or picture`} aria-label={`Message to ${WHO}`} disabled={running && !!card}
            onChange={(e) => { setDraft(e.target.value); mention.read(e.target); }} onBlur={() => mention.close()}
            onKeyDown={(e) => { if (mention.onKeyDown(e)) return; if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }} />
        </div>
        <AttachButton projectId={projectId} disabled={running} onAdded={(r) => { addTo(refs, setRefs, r as AgentRef); box.current?.focus(); }} />
        {running
          ? <button type="button" className="btn sm" onClick={() => bridge.stop(conv.current)} aria-label="Stop"><Square size={14} /> Stop</button>
          : <button type="submit" className="btn sm primary" disabled={!draft.trim()} aria-label="Send"><Send size={14} /> Send</button>}
      </form>
    </div>
  );
}

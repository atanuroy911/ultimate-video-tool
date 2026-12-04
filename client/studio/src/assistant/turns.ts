// The Claude Code chat's conversation as data (docs/plans/PLAN-WORKBENCH.MD W10.2): the person's messages and the agent's replies, each reply
// holding the steps it took. Steps that come between two of the person's messages belong to one reply, and when it is finished they fold into
// one row, "Worked 3m 06s · 11 steps". Pure functions, so they are tested on their own (tests/agent-turns.test.mjs).
export interface Step { id: string; title: string; status: string }
export interface Turn<R = unknown> { role: "me" | "agent"; text: string; steps: Step[]; refs?: R[]; began?: number; took?: number }
export type TurnEvent = { type: "text"; text: string } | { type: "step"; id: string; title: string; status: string } | { type: "done"; at?: number };

/** Change the agent's reply that is being written, or start one after the person's message. */
export function patchReply<R>(all: Turn<R>[], fn: (t: Turn<R>) => Turn<R>, now = Date.now()): Turn<R>[] {
  const last = all[all.length - 1];
  return last && last.role === "agent" ? [...all.slice(0, -1), fn(last)] : [...all, fn({ role: "agent", text: "", steps: [], began: now })];
}

/** One event from the agent, applied: text is added to the reply; a step is added once and then updated by its id; done stamps how long it took. */
export function applyEvent<R>(all: Turn<R>[], e: TurnEvent, now = Date.now()): Turn<R>[] {
  if (e.type === "text") return patchReply(all, (t) => ({ ...t, text: t.text + e.text }), now);
  if (e.type === "step") return patchReply(all, (t) => ({ ...t, steps: t.steps.some((s) => s.id === e.id)
    ? t.steps.map((s) => (s.id === e.id ? { ...s, status: e.status, title: e.title || s.title } : s))
    : [...t.steps, { id: e.id, title: e.title, status: e.status }] }), now);
  return patchReply(all, (t) => ({ ...t, took: (e.at ?? now) - (t.began ?? now) }), now);
}

/** "12s", or "3m 06s". */
export const fmtTook = (ms: number) => { const s = Math.max(1, Math.round(ms / 1000)); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`; };

/** The folded row's words: "Worked 12s · 1 step". */
export const workedLabel = (t: Turn) => `Worked ${fmtTook(t.took ?? 0)} · ${t.steps.length} step${t.steps.length === 1 ? "" : "s"}`;

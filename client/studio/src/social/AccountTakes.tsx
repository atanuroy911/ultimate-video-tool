import { useState } from "react";
import { put } from "../api";
import { Check2, Field, Modal, Seg } from "../ui";
import type { Channel } from "../types";
import type { Account, Takes } from "./types";

const SHAPES: [Takes["shapes"][number], string][] = [["tall", "Vertical"], ["wide", "Horizontal"], ["square", "Square"]];
const LENGTHS: [number, string][] = [[0, "Any length"], [60, "Up to 1 minute"], [90, "Up to 90 seconds"], [180, "Up to 3 minutes"], [600, "Up to 10 minutes"], [900, "Up to 15 minutes"]];
const ANY: Takes = { channels: [], shapes: [], language: "", longest: 0 };

/** An account's rule in one line. */
export function takesWords(t: Takes | null | undefined, channels: Channel[]): string {
  if (!t) return "Takes every video";
  const bits = [t.channels.map((id) => channels.find((c) => c.id === id)?.name).filter(Boolean).join(", "), t.shapes.map((s) => SHAPES.find(([v]) => v === s)![1].toLowerCase()).join(" or "),
    { en: "English", bn: "Bangla", "": "" }[t.language], t.longest ? (LENGTHS.find(([v]) => v === t.longest)?.[1] ?? `up to ${t.longest} s`).toLowerCase() : ""].filter(Boolean);
  return `Takes ${bits.join(" · ")}`;
}

/** What goes on one account. Nothing chosen means everything. */
export default function AccountTakes({ account, channels, onClose, onSaved }: { account: Account; channels: Channel[]; onClose: () => void; onSaved: () => void }) {
  const [t, setT] = useState<Takes>(account.takes ?? ANY), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const flip = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const save = async () => {
    setBusy(true); setError("");
    try { await put(`/api/social/accounts/${account.id}/takes?quiet=1`, t); onSaved(); } catch (e: any) { setError(e.message || "Could not save. Try again."); setBusy(false); }
  };
  return (
    <Modal title={`What goes on ${account.name}?`} onClose={() => !busy && onClose()} footer={<><button className="btn" disabled={busy} onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>Save</button></>}>
      <div className="col takes">
        <p className="small muted">Leave a part empty to take everything. When you post, a video that does not belong here is pointed out first.</p>
        {!!channels.length && <fieldset><legend>Videos of</legend>{channels.map((c) => <Check2 key={c.id} checked={t.channels.includes(c.id)} onChange={() => setT({ ...t, channels: flip(t.channels, c.id) })}>{c.name}</Check2>)}</fieldset>}
        <fieldset><legend>Shape</legend>{SHAPES.map(([v, label]) => <Check2 key={v} checked={t.shapes.includes(v)} onChange={() => setT({ ...t, shapes: flip(t.shapes, v) })}>{label}</Check2>)}</fieldset>
        <Field label="Language"><Seg label="Language" value={t.language || "any"} options={[{ value: "any", label: "Any" }, { value: "en", label: "English" }, { value: "bn", label: "Bangla" }]} onChange={(v) => setT({ ...t, language: v === "any" ? "" : (v as "en" | "bn") })} /></Field>
        <label className="field">Length<select value={t.longest} onChange={(e) => setT({ ...t, longest: Number(e.target.value) })}>{LENGTHS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></label>
        {error && <div className="banner err" role="alert">{error}</div>}
      </div>
    </Modal>
  );
}

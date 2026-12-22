// A talk becomes a script for social media (vt/script/from_talk.py): paste what was said to a room, read what comes back, change it, use it.
import { useState } from "react";
import { post } from "../api";
import { Modal, Seg, Spinner } from "../ui";

interface Rewritten { title: string; script: string; left_out: string[]; check: string[] }
type Length = "short" | "long";
type Language = "" | "bn" | "en";

export default function TalkToScript({ talk: first, onUse, onClose }: { talk: string; onUse: (script: string, title: string) => void; onClose: () => void }) {
  const [talk, setTalk] = useState(first), [length, setLength] = useState<Length>("long"), [language, setLanguage] = useState<Language>("");
  const [out, setOut] = useState<Rewritten | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const go = async () => {
    setBusy(true); setError("");
    try { setOut(await post<Rewritten>("/api/script/from-talk?quiet=1", { talk, length, language: language || null })); }
    catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  };
  const words = out ? out.script.split(/\s+/).filter((w) => w && w !== "[R]").length : 0;
  return (
    <Modal wide title={out ? "Your script" : "Turn a talk into a script"} onClose={onClose} footer={out
      ? <><button type="button" className="btn" onClick={() => setOut(null)}>Back</button><button type="button" className="btn primary" disabled={!out.script.trim()} onClick={() => onUse(out.script.trim(), out.title)}>Use this script</button></>
      : <><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn primary" disabled={busy || !talk.trim()} onClick={go}>{busy ? <><Spinner size={14} /> Rewriting…</> : "Rewrite"}</button></>}>
      {out ? (
        <div className="col">
          <p className="small muted" style={{ margin: 0 }}>About {Math.max(1, Math.round(words / 145))} {Math.round(words / 145) > 1 ? "minutes" : "minute"} when read aloud. Change anything, then use it.</p>
          <textarea className="bn" rows={14} value={out.script} aria-label="The new script" onChange={(e) => setOut({ ...out, script: e.target.value })} />
          {out.check.length > 0 && <p className="banner warn" role="status">Check {out.check.length === 1 ? "this number" : "these numbers"}: {out.check.join(", ")}. {out.check.length === 1 ? "It is" : "They are"} not written that way in your talk.</p>}
          {length === "long" && /\[R\]/.test(out.script) && <p className="small muted" style={{ margin: 0 }}>Lines with <code>[R]</code> also become a short clip, under Make short clips. The mark is never read out.</p>}
          {out.left_out.length > 0 && <p className="small muted" style={{ margin: 0 }}>Left out: {out.left_out.join("; ")}.</p>}
        </div>
      ) : (
        <div className="col">
          <p className="small muted" style={{ margin: 0 }}>A talk is made for a room. This puts the surprise first, drops the greeting and the outline, and keeps your facts.</p>
          <textarea className="bn" rows={11} autoFocus value={talk} maxLength={40000} disabled={busy} aria-label="Your talk" placeholder="Paste what you said, or the notes you spoke from." onChange={(e) => setTalk(e.target.value)} />
          <div className="row wrap" style={{ gap: 16 }}>
            <Seg<Length> label="Length" value={length} onChange={setLength} options={[{ value: "long", label: "3 to 5 minutes" }, { value: "short", label: "About a minute" }]} />
            <Seg<Language> label="Language" value={language} onChange={setLanguage} options={[{ value: "", label: "Same language" }, { value: "bn", label: "Bangla" }, { value: "en", label: "English" }]} />
          </div>
          {error && <p className="banner err" role="alert">{error}</p>}
        </div>
      )}
    </Modal>
  );
}

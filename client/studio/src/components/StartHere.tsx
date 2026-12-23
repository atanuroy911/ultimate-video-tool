import { ArrowRight, Mic, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { startWith } from "../startWith";
import { toast } from "../store";
import type { StyleTile } from "./StyleChoices";
import { useStyleTiles } from "./StyleChoices";

/* The home page's start: the words, a link, a file or the microphone, right where the app opens. New video goes on from there. */
export default function StartHere({ first }: { first: boolean }) {
  const nav = useNavigate();
  const [text, setText] = useState("");
  const [over, setOver] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null), pick = useRef<HTMLInputElement>(null);
  useEffect(() => {                                                 // grows with the script, up to a point
    const el = box.current;
    if (el) { el.style.height = "auto"; el.style.height = `${Math.min(el.scrollHeight, 220)}px`; }
  }, [text]);
  const go = (what: Parameters<typeof startWith>[0]) => { startWith(what); nav("/new"); };
  const file = (f?: File | null) => {
    if (!f) return;
    if (!/^(audio|video)\//.test(f.type) && !/\.(mp3|wav|m4a|ogg|opus|flac|aac|mp4|mov|mkv|webm)$/i.test(f.name)) return toast("Choose a recording or a video.", "err");
    go({ file: f });
  };
  return (
    <section className="start" aria-label="Start a video">
      {first && <h1>What do you want to make?</h1>}
      <div className={`start-box ${over ? "over" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); file(e.dataTransfer.files?.[0]); }}>
        <textarea ref={box} className="bn" rows={first ? 3 : 1} value={text} maxLength={6000} onChange={(e) => setText(e.target.value)} aria-label="Script or link"
          placeholder={over ? "Drop your recording or video" : "Write a script or paste a link…"}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && text.trim()) go({ text }); }} />
        <div className="start-bar">
          <button type="button" className="btn ghost" onClick={() => go({ record: true })}><Mic size={16} /> Record</button>
          <button type="button" className="btn ghost" onClick={() => pick.current?.click()}><Upload size={16} /> Upload</button>
          <input ref={pick} type="file" hidden accept="audio/*,video/*,.mkv,.m4a,.opus" aria-label="Choose a recording or a video" onChange={(e) => { file(e.target.files?.[0]); e.target.value = ""; }} />
          <button type="button" className="start-go" disabled={!text.trim()} onClick={() => go({ text })} aria-label="Continue"><ArrowRight size={18} /></button>
        </div>
      </div>
    </section>
  );
}

const FIRST = 8;                                                     // two rows; the rest after "Show all"
const calm = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Real films of the styles, playing under the pointer. One press starts a video in that style. */
export function StyleShelf() {
  const nav = useNavigate();
  const { tiles } = useStyleTiles();
  const [over, setOver] = useState(""), [all, setAll] = useState(false);
  const films = tiles.filter((s) => s.poster);
  if (!films.length) return null;
  const start = (s: StyleTile) => { startWith({ style: { kind: s.kind ?? "auto", theme: s.theme ?? "auto" } }); nav("/new"); };
  return (
    <section className="shelf" aria-labelledby="shelf-title">
      <div className="shelf-head">
        <h2 id="shelf-title">Start from a style</h2>
        {films.length > FIRST && <button type="button" className="btn ghost sm" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${films.length}`}</button>}
      </div>
      <div className="shelf-grid">
        {(all ? films : films.slice(0, FIRST)).map((s) => (
          <button key={s.id} type="button" className="shelf-card" title={s.summary} onClick={() => start(s)}
            onMouseEnter={() => setOver(s.id)} onMouseLeave={() => setOver("")} onFocus={() => setOver(s.id)} onBlur={() => setOver("")}>
            <span className="shelf-film">
              <img src={s.poster!} alt="" loading="lazy" draggable={false} />
              {over === s.id && s.loop && !calm() && <video src={s.loop} poster={s.poster!} autoPlay muted loop playsInline aria-hidden />}
            </span>
            {s.name}
          </button>
        ))}
      </div>
    </section>
  );
}

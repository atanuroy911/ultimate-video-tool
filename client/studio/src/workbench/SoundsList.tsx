// The Sounds tab of the Library: every sound the app has, in its groups. The name plays it, ＋ puts it on the timeline at the playhead.
import { useEffect, useMemo, useRef, useState } from "react";
import { Play, Plus, Square } from "lucide-react";
import { useFetch } from "../hooks";
import type { Layers } from "../review/useLayers";
import { toast } from "../store";
import type { MediaItem } from "../types";
import { Spinner } from "../ui";
import { bringSounds, soundsAt, type LibrarySound } from "./effects";

const secs = (s: number) => `${s < 10 ? s.toFixed(1) : Math.round(s)} s`;

export default function SoundsList({ pid, layers, query, total, playhead, selectLayer, onSounds }: {
  pid: string; layers: Layers; query: string; total: number; playhead: () => number; selectLayer: (id: string | null) => void; onSounds: (m: MediaItem[]) => void }) {
  const { data, error } = useFetch<LibrarySound[]>("/api/sounds");
  const [playing, setPlaying] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const now = useRef(layers); now.current = layers;
  useEffect(() => () => { audio.current?.pause(); }, []);
  const q = query.trim().toLowerCase();
  const groups = useMemo(() => {
    const m = new Map<string, LibrarySound[]>();
    (data ?? []).filter((s) => !q || `${s.name} ${s.group}`.toLowerCase().includes(q)).forEach((s) => m.set(s.group, [...(m.get(s.group) ?? []), s]));
    return [...m];
  }, [data, q]);
  if (error) return <p className="banner err">{error}</p>;
  if (!data) return <Spinner />;

  const hear = (s: LibrarySound) => {
    audio.current?.pause();
    if (playing === s.id) return setPlaying(null);
    const a = new Audio(`/api/sounds/${encodeURIComponent(s.id)}`);
    a.volume = 0.6; audio.current = a;
    a.onended = () => setPlaying((p) => (p === s.id ? null : p));
    setPlaying(s.id);
    a.play().catch(() => { setPlaying((p) => (p === s.id ? null : p)); });
  };
  const add = async (s: LibrarySound) => {
    const at = playhead();
    setBusy(s.id);
    try {
      const items = await bringSounds(pid, [s.id]);
      onSounds(items);
      const made = soundsAt(now.current.doc, [{ id: s.id, at }], items, total);
      if (!made.ids.length) { toast(total ? "There is no room for it here. Move the playhead back a little." : "The video has no length yet. Add a voice or a script first.", "err"); return; }
      now.current.commit(made.doc);
      selectLayer(made.ids[0]);
    } catch (e: any) { toast(e.message, "err"); } finally { setBusy(null); }
  };

  return (
    <section className="snd-list" aria-label="Sound effects">
      {!groups.length && <p className="small muted" role="status">Nothing matches “{query}”.</p>}
      {groups.map(([g, list]) => (
        <section key={g} className="fx-group"><h3>{g}</h3>
          <ul>{list.map((s) => (
            <li key={s.id} className="snd-row">
              <button type="button" className="snd-hear" aria-pressed={playing === s.id} title={playing === s.id ? "Stop" : "Listen"} onClick={() => hear(s)}>
                {playing === s.id ? <Square size={12} aria-hidden /> : <Play size={12} aria-hidden />}<span className="snd-name">{s.name}</span><span className="snd-len">{secs(s.duration)}</span>
              </button>
              <button type="button" className="btn ghost icon sm" disabled={busy === s.id} aria-label={`Add ${s.name} at the playhead`} title="Add at the playhead" onClick={() => add(s)}><Plus size={14} /></button>
            </li>
          ))}</ul>
        </section>
      ))}
    </section>
  );
}

// The effects library in the editor (docs/plans/PLAN-EFFECTS.MD): the list the server keeps (vt/effects.py), and the video's own drawing code,
// loaded once so a tile shows exactly what the video will show. Placing and applying are pure edits of the layers document.
import { useEffect, useState, useSyncExternalStore } from "react";
import { del, get, post } from "../api";
import * as Ops from "../review/layerOps";
import type { LClip, LDoc, MediaItem } from "../types";

export interface FxItem {
  id: string; name: string; group: string; color?: string; color2?: string; ink?: string; font?: string; text?: string; dur?: number; w?: number; x?: number; y?: number; full?: boolean; peak?: number;
  /** the library sound that belongs to it (for a cut: the kind of sound, played by the video itself) */ sound?: string;
}
export interface FxClip { type: "text" | "graphic"; at: number; dur: number; text?: string; preset?: string; y?: number; x?: number; w?: number; size?: number; look?: string; color?: string; color2?: string; enter?: string; loop?: string; exit?: string }
export interface FxTemplate { id: string; name: string; group: string; clips: FxClip[]; /** sound, when, and for how long when not all of it */ sounds?: [string, number, number?][] }
export interface Effects {
  looks: FxItem[]; entrances: FxItem[]; loop: FxItem[]; exit: FxItem[]; transitions: FxItem[]; graphics: FxItem[]; effects: FxItem[]; templates: FxTemplate[];
  fonts: string[]; scripts: string[]; styles: string[];
}
export type FxKind = "looks" | "entrances" | "loop" | "exit" | "transitions" | "cameras" | "graphics" | "effects";
export interface Demo { tl: { play: (t?: number) => void; pause: (t?: number) => void; kill: () => void; time: (t: number) => void; eventCallback: (n: string, f: (() => void) | null) => void }; dur: number; poster: number }
interface Runtime { fxDemo: (kind: FxKind | "templates", item: unknown, host: HTMLElement, w: number, h: number) => Demo }

let loading: Promise<Effects> | null = null;
export function loadEffects(): Promise<Effects> {
  loading ??= get<Effects>("/api/effects").catch((e) => { loading = null; throw e; });
  return loading;
}
export function useEffects(): { data: Effects | null; error: string | null } {
  const [s, set] = useState<{ data: Effects | null; error: string | null }>({ data: null, error: null });
  useEffect(() => { let on = true; loadEffects().then((data) => on && set({ data, error: null }), (e) => on && set({ data: null, error: e.message })); return () => { on = false; }; }, []);
  return s;
}

/* ---------------------------------------------------------------- favourites: starred on this computer, first in their part of the tab */
const STARS = "vt.effects.favourites";
const readStars = (): string[] => { try { const v = JSON.parse(localStorage.getItem(STARS) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; } };
let stars = readStars();
const starListeners = new Set<() => void>();
export const useStars = () => useSyncExternalStore((l) => { starListeners.add(l); return () => { starListeners.delete(l); }; }, () => stars);
export function toggleStar(key: string) {
  stars = stars.includes(key) ? stars.filter((x) => x !== key) : [...stars, key];
  try { localStorage.setItem(STARS, JSON.stringify(stars)); } catch { /* kept until the page closes */ }
  starListeners.forEach((l) => l());
}

/* ---------------------------------------------------------------- the person's own */
/** Layers saved as one effect: kept on the server, there in every video. Their times count from the first of them. */
export interface OwnEffect { id: string; name: string; group: string; clips: Omit<LClip, "id" | "track">[]; sounds: [string, number, number][] }
let own: OwnEffect[] | null = null;
const ownListeners = new Set<() => void>();
const setOwn = (next: OwnEffect[]) => { own = next; ownListeners.forEach((l) => l()); };
export function useOwnEffects(): OwnEffect[] {
  const now = useSyncExternalStore((l) => { ownListeners.add(l); return () => { ownListeners.delete(l); }; }, () => own);
  useEffect(() => { get<OwnEffect[]>("/api/effects/mine").then(setOwn, () => { /* the library's own effects still work */ }); }, []);
  return now ?? NONE;
}
const NONE: OwnEffect[] = [];
export async function saveOwn(project: string, name: string, clips: LClip[]): Promise<OwnEffect> {
  const made = await post<OwnEffect>("/api/effects/mine", { project, name, clips });
  setOwn([made, ...(own ?? [])]);
  return made;
}
export async function removeOwn(id: string) { await del(`/api/effects/mine/${id}`); setOwn((own ?? []).filter((x) => x.id !== id)); }
/** What is saved when a layer is: the layer, and what else is written or drawn on the picture (and heard from the library) while it shows, from the bottom up. */
export function together(d: LDoc, clip: LClip): LClip[] {
  const row = new Map(d.tracks.map((t, i) => [t.id, i])), hidden = new Set(d.tracks.filter((t) => t.hidden || (t.kind === "audio" && t.muted)).map((t) => t.id));
  return d.clips.filter((c) => c.id === clip.id || (c.type !== "media" && !hidden.has(c.track) && c.start < Ops.endOf(clip) - 0.01 && Ops.endOf(c) > clip.start + 0.01))
    .sort((a, b) => row.get(b.track)! - row.get(a.track)! || a.start - b.start);
}
export const ownClips = (o: OwnEffect, at: number): Fresh[] => o.clips.map((c) => ({ ...c, id: Ops.uid("c"), start: at + c.start, ...(c.keyframes ? { keyframes: c.keyframes.map((k) => ({ ...k, time: k.time + at })) } : {}) }));

let runtime: Promise<Runtime> | null = null;
/** The video's drawing code, once per page. */
export function loadRuntime(): Promise<Runtime> {
  runtime ??= (async () => {
    const cat = await loadEffects(), w = window as any;
    w.VTX ??= {};
    for (const href of ["/api/effects/fonts.css", ...cat.styles.map((n) => `/api/effects/runtime/${n}`)]) {
      const l = document.createElement("link"); l.rel = "stylesheet"; l.href = href; document.head.appendChild(l);
    }
    for (const n of cat.scripts) await new Promise<void>((ok, bad) => {
      const s = document.createElement("script"); s.src = `/api/effects/runtime/${n}`; s.onload = () => ok(); s.onerror = () => bad(new Error("The effects could not be loaded.")); document.head.appendChild(s);
    });
    return w.VTX as Runtime;
  })().catch((e) => { runtime = null; throw e; });
  return runtime;
}

/* ---------------------------------------------------------------- new clips */
const base = (start: number, dur: number) => ({ id: Ops.uid("c"), start, dur, fade_in: 0, fade_out: 0, x: 0.5, y: 0.5, h: null, opacity: 1, fit: "cover" as const });
type Fresh = Omit<LClip, "track">;

export function textWith(start: number, p: Partial<FxClip> & { dur?: number }, looks: FxItem[]): Fresh {
  const look = looks.find((l) => l.id === p.look);
  return { ...base(start, p.dur ?? 3), type: "text", text: p.text ?? "Your text", x: p.x ?? 0.5, y: p.y ?? 0.5, w: p.w ?? 0.9,
    ...(p.look ? { look: p.look } : {}), ...(p.enter ? { enter: p.enter } : {}), ...(p.loop ? { loop: p.loop } : {}), ...(p.exit ? { exit: p.exit } : {}),
    style: { size: p.size ?? 0.1, color: p.color ?? look?.color ?? "#ffffff", ...(p.color2 ?? look?.color2 ? { color2: p.color2 ?? look?.color2 } : {}), bg: null, weight: 800, align: "center" } };
}
export function graphicWith(start: number, item: FxItem, p: Partial<FxClip> = {}): Fresh {
  return { ...base(start, p.dur ?? item.dur ?? 3), type: "graphic", preset: item.id, text: p.text ?? item.text ?? "", x: p.x ?? item.x ?? 0.5, y: p.y ?? item.y ?? 0.5, w: item.full ? 1 : p.w ?? item.w ?? 0.5,
    style: { size: 0.06, color: item.color ?? "#ff5a36", color2: item.color2 ?? "#ffd400", ink: item.ink ?? "#ffffff", bg: null, weight: 800, align: "center" } };
}
/** A template's clips from the bottom up: what changes the picture lies under what is written on it. */
export function templateClips(t: FxTemplate, at: number, fx: Effects): Fresh[] {
  const under = (c: FxClip) => (c.type === "text" ? 2 : fx.effects.some((e) => e.id === c.preset) ? 0 : 1);
  return [...t.clips].sort((a, b) => under(a) - under(b)).flatMap((c) => {
    if (c.type === "text") return [textWith(at + c.at, c, fx.looks)];
    const item = [...fx.graphics, ...fx.effects].find((g) => g.id === c.preset);
    return item ? [graphicWith(at + c.at, item, c)] : [];
  });
}

/** Put clips exactly where asked, each one above the one before; a track is made when none above has room. Near the end of the video they all start a little earlier. */
export function stack(d: LDoc, fresh: Fresh[], total: number): { doc: LDoc; ids: string[] } {
  if (!fresh.length || total < Ops.MIN) return { doc: d, ids: [] };
  const first = Math.min(...fresh.map((c) => c.start)), late = Math.max(0, Math.min(first, first + 1 - total));
  let doc = d, above = Infinity;
  const ids: string[] = [];
  for (const c of fresh) {
    const start = Ops.round(Math.max(0, c.start - late)), dur = Ops.round(Math.min(c.dur, total - start));
    if (dur < Ops.MIN) continue;
    const room = (t: string) => Ops.clipsOn(doc, t).every((o) => start >= Ops.endOf(o) - 1e-6 || start + dur <= o.start + 1e-6);
    const upTo = Math.min(above, doc.tracks.length);
    let k = fresh.length > 1 ? upTo - 1 : 0;                                       // one clip goes on the top track with room; a group is built upwards from the lowest
    const ok = (i: number) => { const t = doc.tracks[i]; return t.kind === "visual" && !t.locked && !t.hidden && room(t.id); };
    if (fresh.length > 1) while (k >= 0 && !ok(k)) k--;
    else { while (k < doc.tracks.length && !ok(k)) k++; if (k >= doc.tracks.length) k = -1; }
    if (k < 0) { doc = Ops.addTrack(doc, "visual").doc; k = 0; }
    doc = { ...doc, clips: [...doc.clips, { ...c, start, dur, track: doc.tracks[k].id, ...(c.keyframes ? { keyframes: c.keyframes.map((p) => ({ ...p, time: Ops.round(p.time + start - c.start) })) } : {}) } as LClip] };
    above = k; ids.push(c.id);
  }
  return { doc, ids };
}

/* ---------------------------------------------------------------- sounds */
export interface LibrarySound { id: string; name: string; group: string; duration: number }
/** A sound to put on the timeline: which, at what second, and for how long when not all of it. */
export interface SoundAt { id: string; at: number; dur?: number }
const LOUD = 0.45;                                                                    // the library's sounds are recorded near full scale: under a voice they start here

/** Bring library sounds into the video, once each. */
export const bringSounds = (pid: string, ids: string[]) => post<MediaItem[]>(`/api/projects/${pid}/sounds/library`, { ids: [...new Set(ids)] });

/** Put sounds exactly where asked, on the first sound track with room; a track is made when none has. */
export function soundsAt(d: LDoc, list: SoundAt[], items: MediaItem[], total: number): { doc: LDoc; ids: string[] } {
  let doc = d;
  const ids: string[] = [], byId = new Map(items.map((m) => [m.source.replace(/^library:/, ""), m]));
  for (const s of list) {
    const m = byId.get(s.id), start = Ops.round(Math.max(0, s.at));
    const dur = m ? Ops.round(Math.min(s.dur ?? m.duration, m.duration, total - start)) : 0;
    if (!m || dur < Ops.MIN) continue;
    const room = (t: string) => Ops.clipsOn(doc, t).every((o) => start >= Ops.endOf(o) - 1e-6 || start + dur <= o.start + 1e-6);
    let track = doc.tracks.find((t) => t.kind === "audio" && !t.locked && !t.muted && room(t.id));
    if (!track) { const made = Ops.addTrack(doc, "audio"); doc = made.doc; track = made.track; }
    const clip = { ...Ops.newFromMedia(m, start).clip, dur, volume: LOUD, ...(dur < m.duration - 0.05 ? { fade_out: 0.15 } : {}), track: track.id } as LClip;
    doc = { ...doc, clips: [...doc.clips, clip] }; ids.push(clip.id);
  }
  return { doc, ids };
}

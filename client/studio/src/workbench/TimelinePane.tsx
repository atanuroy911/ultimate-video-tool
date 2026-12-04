// The editor's timeline pane (docs/plans/PLAN-WORKBENCH.MD W8.6): the new timeline (OpenChatCut's, ported) or the Classic one, the "Listen for
// sounds" button, and the shield while the director changes the video. Edits made on the new timeline are saved as our own edit calls.
import { lazy, Suspense, useEffect, useMemo, useState, type RefObject } from "react";
import { Sparkles } from "lucide-react";
import { get, post } from "../api";
import { useFetch } from "../hooks";
import { toast, useChanged } from "../store";
import { Spinner } from "../ui";
import Timeline, { type Sel, type Tool } from "../review/Timeline";
import type { PlayerHandle } from "../review/Preview";
import type { Layers } from "../review/useLayers";
import type { Review } from "../review/useReview";
import type { MediaItem, SoundEvents } from "../types";
import type { SaveOp } from "../occ/bridge/toProject";
import { ELEMENT_NAME } from "./pointing";
import { useSelection } from "./selection";
// OpenChatCut's timeline, ported into ours (docs/plans/PLAN-OPENCHATCUT.MD); loaded only when shown
const OccTimeline = lazy(() => import("../occ/bridge/OccTimeline"));
export const CANVAS: Record<string, { width: number; height: number }> = { "9:16": { width: 1080, height: 1920 }, "16:9": { width: 1920, height: 1080 }, "1:1": { width: 1080, height: 1080 } };

/** W11.2: the new timeline is the default; Classic stays one menu item away until it is removed. */
export function useTimelineChoice() {
  const [isNew, setNew] = useState(() => { try { return localStorage.getItem("vt-timeline") !== "classic"; } catch { return true; } });
  const choose = (next: boolean) => { setNew(next); try { localStorage.setItem("vt-timeline", next ? "new" : "classic"); } catch { /* not kept */ } };
  return [isNew, choose] as const;
}

export default function TimelinePane({ r, layers, mediaMap, dur, player, playing, seek, pickScene, selectLayer, selectVoice, tool, setTool, snap, setSnap,
  isNew, directorRunning, changedScenes, onAddMedia, onShowInspector }: {
  r: Review; layers: Layers; mediaMap: Map<string, MediaItem>; dur: number; player: RefObject<PlayerHandle | null>; playing: boolean; seek: (t: number) => void;
  pickScene: (id: string) => void; selectLayer: (clip: string | null) => void; selectVoice: (range: Sel | null) => void;
  tool: Tool; setTool: (t: Tool) => void; snap: boolean; setSnap: (on: boolean) => void;
  isNew: boolean; directorRunning: boolean; changedScenes: string[]; onAddMedia: () => void; onShowInspector: () => void;
}) {
  const p = r.project.data!;
  const id = p.id;
  const { selected, setSelected, selEl, setSelEl, setSelAction, sel, setSel, selLayer, setSelLayer, setSelectedWord, setVideoSel } = useSelection();
  const soundEvents = useFetch<SoundEvents>(`/api/projects/${id}/sound-events`);
  useChanged(id, () => soundEvents.refetch());
  const [listening, setListening] = useState(false);
  const listen = async () => {
    setListening(true);
    try {
      const j = await post<{ id: string }>(`/api/projects/${id}/sound-events`);
      for (let i = 0; i < 300; i++) {
        await new Promise((res) => setTimeout(res, 1500));
        const st = await get<{ status: string; error?: string }>(`/api/jobs/${j.id}`);
        if (st.status === "error") throw new Error(st.error);
        if (st.status === "done") break;
      }
      await soundEvents.refetch();
      toast("Listened. Press Auto-design to put pictures on the sounds.", "ok", 5000);
    } catch (e: any) {
      toast(e.errors?.[0] || e.message, "err", 6000);
    } finally {
      setListening(false);
    }
  };
  // edits made on the new timeline, as our own edit calls (src/occ/bridge/toProject.ts); one after the other, then the page reloads
  const save = async (ops: SaveOp[]) => {
    for (const op of ops) {
      const ok = op.kind === "layers" ? await layers.saveNow(op.doc)
        : op.kind === "element" ? await r.patchElement(op.scene, op.index, op.body)
        : op.kind === "scene-edge" ? await r.moveEdge(op.scene, op.t)
        : op.kind === "scene-split" ? await r.splitAt(op.scene, op.t)
        : op.kind === "scene-remove" ? await r.removeScene(op.scene)
        : op.kind === "action" ? await r.patchAction(op.scene, op.index, op.body)
        : op.kind === "voice-gain" ? await r.audioEdit("gain", { start: op.start, end: op.end, db: op.db })
        : op.kind === "voice-mute" ? await r.audioEdit("mute", { start: op.start, end: op.end, on: true })
        : await r.audioEdit("cut", { start: op.start, end: op.end });
      if (ok === null || ok === false) { await r.reloadAll(); throw new Error("the server did not accept the change; the timeline shows what is saved"); }
    }
    await r.reloadAll();
  };
  useEffect(() => {                                    // the Classic timeline and the scene list glow too (the new timeline does it itself)
    if (!changedScenes.length) return;
    const els = changedScenes.flatMap((s) => [...document.querySelectorAll<HTMLElement>(`[data-scene-clip="${CSS.escape(s)}"], [data-scene="${CSS.escape(s)}"]`)]);
    els.forEach((e) => e.classList.add("vt-changed"));
    const t = window.setTimeout(() => els.forEach((e) => e.classList.remove("vt-changed")), 7000);
    return () => { window.clearTimeout(t); els.forEach((e) => e.classList.remove("vt-changed")); };
  }, [changedScenes, r.rev]);   // W14.2: an agent's change glows like the Director's
  const audioUrl = p.audio_url ? `${p.audio_url}${p.audio_url.includes("?") ? "&" : "?"}v=${r.audioRev}` : null;
  const onWord = (wid: string) => {
    setSelectedWord(wid); setSel(null); setSelLayer(null); setSelEl(null); setSelAction(null); setVideoSel(false); onShowInspector();
    const w = r.words.find((x) => x.id === wid);
    if (w) { const start = w.caption_start ?? w.start, end = w.caption_end ?? w.end; seek(Math.min(dur, start + Math.min(0.1, (end - start) / 2))); }
  };

  // the Classic timeline is the heaviest part of the page: it is rebuilt when what it shows changes, not on every tick of the clock while
  // playing (its playhead follows timeStore by itself; measured with e2e/perf_timeline.mjs)
  const classic = useMemo(() => isNew ? null : (
    <Timeline r={r} duration={dur} seek={seek} selected={selected} onSelect={pickScene} selectedEl={selEl}
      onSelectEl={(sc, i) => { setSelectedWord(null); setSel(null); setSelLayer(null); setSelected(sc); setVideoSel(false); onShowInspector(); setSelEl({ scene: sc, index: i }); }}
      tool={tool} setTool={setTool} snap={snap} setSnap={setSnap} sel={sel} setSel={selectVoice}
      layers={layers} media={mediaMap} selLayer={selLayer} onSelectLayer={selectLayer} onAddMedia={onAddMedia} sounds={soundEvents.data} onListen={listen} listening={listening} onEditWord={onWord} />
  ), [isNew, r.rev, r.plan, r.timing, r.words, r.wordById, r.audio, r.audioRev, r.audioSaving, r.canUndo, r.canRedo, dur, seek, pickScene, selected, selEl, tool, snap, sel, layers, mediaMap, selLayer, soundEvents.data, listening]);   // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className="ed-timeline occ-switchable" aria-label="Timeline panel" aria-busy={directorRunning}>
      {isNew && soundEvents.data?.available && !soundEvents.data.analyzed && (            /* W11.1: the classic Sounds lane's button */
        <button type="button" className="btn sm ghost occ-listen" onClick={listen} disabled={listening} title="Find laughter, applause, music and other sounds in the voice">
          {listening ? "Listening…" : "Listen for sounds"}</button>)}
      {isNew ? (
        <Suspense fallback={<div className="row muted" style={{ padding: 12 }}><Spinner /> Opening the new timeline…</div>}>
          <OccTimeline player={player} playing={playing} revision={`${r.rev}-${r.audioRev}-${JSON.stringify(layers.doc).length}-${soundEvents.data?.events.length ?? 0}`}
            onSave={save} onUndo={() => void r.undo()} onRedo={() => void r.redo()}
            disabled={directorRunning}
            highlightScenes={changedScenes}
            onRestoreCut={(index) => void r.audioEdit("restore", { index, side: "all" })}
            onWordAt={(t) => { const w = r.words.find((x) => !x.cut && x.start <= t + 0.05 && t <= x.end + 0.15); if (w) { setSelectedWord(w.id); setSel(null); setSelLayer(null); onShowInspector(); } }}
            view={{ projectId: id, fps: 30, ...(p.canvas ?? CANVAS[p.aspect] ?? CANVAS["9:16"]), duration: dur, plan: r.plan!, timing: r.timing.scenes,
              elementTimes: r.sc.data?.elements, words: r.words, keep: r.audio?.keep ?? [], audioUrl,
              layers: layers.doc, media: Object.fromEntries(mediaMap), sounds: soundEvents.data?.events ?? [], cuts: r.audio?.cuts ?? [], elementName: (t) => ELEMENT_NAME[t] ?? t.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) }} />
        </Suspense>
      ) : <div className="occ-classic">{classic}</div>}
      {directorRunning && <div className="occ-director-timeline-block" role="status" aria-live="polite" data-testid="director-timeline-block">
        <div className="occ-director-timeline-block-card"><Sparkles size={19} aria-hidden="true" />
          <div><strong>Director is updating the video</strong><span>Timeline editing unlocks as soon as it finishes.</span></div>
        </div>
      </div>}
    </section>
  );
}

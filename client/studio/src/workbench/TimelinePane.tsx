// The editor's timeline pane (docs/plans/PLAN-WORKBENCH.MD W8.6, W11.2): the timeline (OpenChatCut's, ported; the Classic one is gone), the
// "Listen for sounds" button, and the shield while the director changes the video. Edits made on it are saved as our own edit calls, and what
// is selected on it opens in the Inspector: a scene, an element, a stick-figure action, an added clip, or a piece of the narration.
import { lazy, Suspense, useEffect, useState, type RefObject } from "react";
import { Sparkles } from "lucide-react";
import { get, post } from "../api";
import { useFetch } from "../hooks";
import { toast, useChanged } from "../store";
import { Spinner } from "../ui";
import type { PlayerHandle } from "../review/Preview";
import type { Layers } from "../review/useLayers";
import { useEffects } from "./effects";
import type { Review } from "../review/useReview";
import type { MediaItem, SoundEvents } from "../types";
import type { SaveOp } from "../occ/bridge/toProject";
import type { SelectedItem } from "../occ/bridge/OccTimeline";
import { fitNew } from "../review/layerOps";
import { ELEMENT_NAME } from "./pointing";
import { selection } from "./selection";
// OpenChatCut's timeline, ported into ours (docs/plans/PLAN-OPENCHATCUT.MD)
const OccTimeline = lazy(() => import("../occ/bridge/OccTimeline"));
export const CANVAS: Record<string, { width: number; height: number }> = { "9:16": { width: 1080, height: 1920 }, "16:9": { width: 1920, height: 1080 }, "1:1": { width: 1080, height: 1080 } };

export default function TimelinePane({ r, layers, mediaMap, dur, player, playing, pickScene, selectLayer, directorRunning, changedScenes, onShowInspector }: {
  r: Review; layers: Layers; mediaMap: Map<string, MediaItem>; dur: number; player: RefObject<PlayerHandle | null>; playing: boolean;
  pickScene: (id: string) => void; selectLayer: (clip: string | null) => void; directorRunning: boolean; changedScenes: string[]; onShowInspector: () => void;
}) {
  const p = r.project.data!;
  const id = p.id;
  const { data: fx } = useEffects();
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
      const found = (await soundEvents.refetch())?.events.length ?? 0;
      toast(found ? `Found ${found} sound${found === 1 ? "" : "s"}; they are on the Sounds track. Press Auto-design to put pictures on them.`
        : "No sounds other than speech were found.", "ok", 6000);
    } catch (e: any) {
      toast(e.errors?.[0] || e.message, "err", 6000);
    } finally {
      setListening(false);
    }
  };
  // edits made on the timeline, as our own edit calls (src/occ/bridge/toProject.ts); one after the other, then the page reloads
  const save = async (ops: SaveOp[]) => {
    for (const op of ops) {
      const ok = op.kind === "layers" ? await layers.saveNow(fitNew(layers.doc, op.doc, dur))           // a pasted clip never lands on another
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
  /** What is selected on the timeline opens in the Inspector (the scene list and the canvas follow the same selection store). */
  const onSelectItem = (it: SelectedItem | null) => {
    if (!it) { if (selection.get().sel) selection.setSel(null); return; }
    let m: RegExpExecArray | null;
    if ((m = /^scene:(.+)$/.exec(it.id))) { pickScene(m[1]); return; }
    if ((m = /^el:(.+):(\d+)$/.exec(it.id))) {
      pickScene(m[1]); selection.setSelEl({ scene: m[1], index: Number(m[2]) }); onShowInspector(); return;
    }
    if ((m = /^act:(.+):(\d+)$/.exec(it.id))) {
      window.dispatchEvent(new CustomEvent("vt-action-select", { detail: { scene: m[1], index: Number(m[2]) } })); return;
    }
    if ((m = /^layer:(.+)$/.exec(it.id))) { selectLayer(m[1]); return; }
    if (it.voice && !it.whole) {                                          // a piece of the narration (split off on the timeline): its exact times, remove it, or lift it out
      selection.setSelectedWord(null); selection.setSelLayer(null); selection.setSelEl(null); selection.setVideoSel(false);
      selection.setSel({ o0: +it.from.toFixed(3), o1: +it.to.toFixed(3) });
      onShowInspector();
    }
  };
  useEffect(() => {                                    // the scene list glows too (the timeline does it itself)
    if (!changedScenes.length) return;
    const els = changedScenes.flatMap((s) => [...document.querySelectorAll<HTMLElement>(`[data-scene="${CSS.escape(s)}"]`)]);
    els.forEach((e) => e.classList.add("vt-changed"));
    const t = window.setTimeout(() => els.forEach((e) => e.classList.remove("vt-changed")), 7000);
    return () => { window.clearTimeout(t); els.forEach((e) => e.classList.remove("vt-changed")); };
  }, [changedScenes, r.rev]);   // W14.2: an agent's change glows like the Director's
  const audioUrl = p.audio_url ? `${p.audio_url}${p.audio_url.includes("?") ? "&" : "?"}v=${r.audioRev}` : null;

  return (
    <section className="ed-timeline occ-switchable" aria-label="Timeline panel" aria-busy={directorRunning}>
      {soundEvents.data?.available && !soundEvents.data.analyzed && (
        <button type="button" className="btn sm ghost occ-listen" onClick={listen} disabled={listening} title="Find laughter, applause, music and other sounds in the voice">
          {listening ? "Listening…" : "Listen for sounds"}</button>)}
      <Suspense fallback={<div className="row muted" style={{ padding: 12 }}><Spinner /> Opening the timeline…</div>}>
        <OccTimeline player={player} playing={playing} revision={`${r.rev}-${r.audioRev}-${JSON.stringify(layers.doc).length}-${soundEvents.data?.events.length ?? 0}-${fx ? 1 : 0}`}
          onSave={save} onUndo={() => void r.undo()} onRedo={() => void r.redo()}
          disabled={directorRunning}
          highlightScenes={changedScenes}
          onRestoreCut={(index) => void r.audioEdit("restore", { index, side: "all" })}
          onSelectItem={onSelectItem}
          onWordAt={(t) => { const w = r.words.find((x) => !x.cut && x.start <= t + 0.05 && t <= x.end + 0.15); if (w) { selection.setSelectedWord(w.id); selection.setSel(null); selection.setSelLayer(null); onShowInspector(); } }}
          view={{ projectId: id, fps: 30, ...(p.canvas ?? CANVAS[p.aspect] ?? CANVAS["9:16"]), duration: dur, plan: r.plan!, timing: r.timing.scenes,
            elementTimes: r.sc.data?.elements, words: r.words, keep: r.audio?.keep ?? [], audioUrl,
            layers: layers.doc, media: Object.fromEntries(mediaMap), sounds: soundEvents.data?.events ?? [], cuts: r.audio?.cuts ?? [], effectName: (x) => [...(fx?.graphics ?? []), ...(fx?.effects ?? [])].find((g) => g.id === x)?.name, elementName: (t) => ELEMENT_NAME[t] ?? t.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) }} />
      </Suspense>
      {directorRunning && <div className="occ-director-timeline-block" role="status" aria-live="polite" data-testid="director-timeline-block">
        <div className="occ-director-timeline-block-card"><Sparkles size={19} aria-hidden="true" />
          <div><strong>Director is updating the video</strong><span>Timeline editing unlocks as soon as it finishes.</span></div>
        </div>
      </div>}
    </section>
  );
}

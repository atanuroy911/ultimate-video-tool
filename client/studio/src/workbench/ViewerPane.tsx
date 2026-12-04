// The picture (docs/plans/PLAN-WORKBENCH.MD W8.6): the preview with the layers' sounds and pictures on it, clicking picks a scene or an
// element, and a scene made of HTML opens its shot in our shot editor (from the canvas's "Edit shot" or the scene's menu).
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import Preview, { type PlayerHandle } from "../review/Preview";
import { timeStore } from "../review/timeStore";
import type { Layers } from "../review/useLayers";
import type { Review } from "../review/useReview";
import type { MediaItem, Scene } from "../types";
import { Spinner } from "../ui";
import { useSelection } from "./selection";
const ShotEditor = lazy(() => import("../review/ShotEditor"));

export default function ViewerPane({ r, scene, player, dur, layers, mediaMap, safe, pickScene, onTime, onPlaying, onShowInspector }: {
  r: Review; scene: Scene | null; player: RefObject<PlayerHandle | null>; dur: number; layers: Layers; mediaMap: Map<string, MediaItem>; safe: boolean;
  pickScene: (id: string) => void; onTime: (t: number) => void; onPlaying: (playing: boolean) => void; onShowInspector: () => void;
}) {
  const p = r.project.data!;
  const id = p.id;
  const { selected, setSelected, selEl, setSelEl, setSel, setSelLayer, setSelectedWord, setVideoSel } = useSelection();
  const [shot, setShot] = useState<string | null>(null);
  useEffect(() => {                                                      // S2: from a scene's menu
    const on = (e: Event) => { const s = r.plan?.scenes.find((x) => x.id === (e as CustomEvent).detail)?.shot; if (s) setShot(s); };
    window.addEventListener("vt-scene-shot", on);
    return () => window.removeEventListener("vt-scene-shot", on);
  }, [r.plan]);
  const [stamp] = useState(() => String(Date.now()));
  const lastT = useRef(0);
  const layerAudio = useMemo(() => {
    const off = new Set(layers.doc.tracks.filter((t) => t.muted || (t.hidden && t.kind === "visual")).map((t) => t.id));
    return layers.doc.clips.flatMap((c) => {
      const m = c.media ? mediaMap.get(c.media) : undefined;
      const url = m ? (m.kind === "audio" ? m.url : m.audio_file ? `/media/${id}/${m.audio_file}` : null) : null;
      return url && !off.has(c.track) && (c.volume ?? (c.type === "audio" ? 1 : 0)) > 0 && c.type !== "text"
        ? [{ id: c.id, url, start: c.start, dur: c.dur, in: c.in ?? 0, volume: c.volume ?? 1, fadeIn: c.fade_in, fadeOut: c.fade_out }] : [];
    });
  }, [layers.doc, mediaMap, id]);
  const visualLayers = useMemo(() => layers.doc.clips.filter((c) => c.type !== "audio" && !layers.doc.tracks.find((t) => t.id === c.track)?.hidden)
    .sort((a, b) => layers.doc.tracks.findIndex((t) => t.id === b.track) - layers.doc.tracks.findIndex((t) => t.id === a.track) || a.start - b.start)
    .map((c) => ({ ...c, end: c.start + c.dur })), [layers.doc]);

  return (
    <section className="ed-canvas" aria-label="Canvas">
      {shot ? (
        <Suspense fallback={<Spinner />}>
          <ShotEditor projectId={id} shotId={shot} onClose={() => { setShot(null); r.reloadAll(); }} />
        </Suspense>
      ) : <>
        {scene?.shot && <button className="btn sm shot-open" onClick={() => setShot(scene.shot!)} title="Change this shot's text, colours, sizes and positions without touching its code">Edit shot</button>}
        <Preview ref={player} projectId={id} aspect={p.aspect} canvas={p.canvas}
          audioUrl={p.audio_url ? `${p.audio_url}${p.audio_url.includes("?") ? "&" : "?"}v=${r.audioRev}` : null}
          duration={dur} scenes={r.timing.scenes} selected={selected} onSelectScene={pickScene}
          onTime={(t) => {
            timeStore.set(t);                                    // the timeline's playhead follows at full speed, without re-rendering the page
            if (Math.abs(t - lastT.current) >= 0.07 || t === 0) { lastT.current = t; onTime(t); }
          }}
          onPlaying={(pl) => { timeStore.playing = pl; onPlaying(pl); }}
          rev={r.rev} reloadKey={`${stamp}-${p.theme}`} safeArea={safe} showTimeline={false}
          layerAudio={layerAudio} visualLayers={visualLayers} selectedEl={selEl}
          onPick={(sc, index) => {
            if (!sc) return;
            setSelectedWord(null); setSel(null); setSelLayer(null); onShowInspector();
            setSelected(sc); setVideoSel(false);
            setSelEl(index != null ? { scene: sc, index } : null);
          }} />
      </>}
    </section>
  );
}

// What the Library pane shows on each tab (docs/plans/PLAN-WORKBENCH.MD W8.3, W8.6): scenes, the script (lines or captions), media,
// elements to add to the selected scene, the effects library, and sounds.
import { useState, type RefObject } from "react";
import { Seg } from "../ui";
import ComponentLibrary from "../review/ComponentLibrary";
import ScenesPanel from "../review/ScenesPanel";
import ScriptPanel from "../review/ScriptPanel";
import TranscriptPanel from "../review/TranscriptPanel";
import type { InspectorHandle } from "../review/Inspector";
import type { Review } from "../review/useReview";
import HookCard from "../editor/HookCard";
import SoundPanel from "../editor/SoundPanel";
import type { Catalogue, MediaItem, Scene } from "../types";
import { MediaGrid, type LibTab } from "./LibraryPane";
import type { Layers } from "../review/useLayers";
import EffectsPanel from "./EffectsPanel";
import SoundsList from "./SoundsList";
import { useSelection } from "./selection";

export type ScriptView = "lines" | "captions";

export default function LibraryContent({ r, tab, scriptView, setScriptView, query, time, playing, seek, pickScene, editingId, setEditingId, cat, scene, idx, inspector,
  media, onAddToTimeline, onOpenBin, onApplied, onShowInspector, layers, selectLayer, show, playhead, onSounds }: {
  /** library sounds were brought into the video */ onSounds: (m: MediaItem[]) => void;
  show: (from: number, to: number) => void; playhead: () => number; layers: Layers; selectLayer: (id: string | null) => void;
  r: Review; tab: LibTab; scriptView: ScriptView; setScriptView: (v: ScriptView) => void; query: string; time: number; playing: boolean; seek: (t: number) => void;
  pickScene: (id: string) => void; editingId: string | null; setEditingId: (id: string | null) => void; cat: Catalogue | null; scene: Scene | null; idx: number;
  inspector: RefObject<InspectorHandle | null>; media: MediaItem[]; onAddToTimeline: (m: MediaItem) => void; onOpenBin: () => void; onApplied: () => void; onShowInspector: () => void;
}) {
  const { selected, setSelEl, setSelectedWord } = useSelection();
  const id = r.project.data!.id;
  const [soundView, setSoundView] = useState<"effects" | "music">("effects");
  switch (tab) {
    case "elements":
      return <ComponentLibrary catalogue={cat} disabled={!scene} query={query} reason={!scene ? "Select a scene in the timeline first." : `Adding to scene ${idx + 1}`}
        onAdd={(spec) => {
          const added = inspector.current?.add(spec);
          if (added != null && scene) { setSelectedWord(null); setSelEl({ scene: scene.id, index: added }); onShowInspector(); }
        }} />;
    case "effects":
      return <EffectsPanel r={r} layers={layers} query={query} scene={scene} idx={idx} selectLayer={selectLayer} show={show} playhead={playhead} onSounds={onSounds} />;
    case "scenes":
      return <ScenesPanel r={r} selected={selected} onSelect={pickScene} seek={seek} query={query} />;
    case "script":
      return <>
        <div className="wb-library-sub"><Seg<ScriptView> label="Script view" value={scriptView} onChange={setScriptView} options={[{ value: "lines", label: "Lines" }, { value: "captions", label: "Captions" }]} /></div>
        {scriptView === "lines"
          ? <><HookCard pid={id} onApplied={onApplied} /><ScriptPanel r={r} time={time} playing={playing} seek={seek} /></>
          : <TranscriptPanel r={r} time={time} playing={playing} seek={seek} selected={selected} onSelectScene={pickScene} editingId={editingId} setEditingId={setEditingId} />}
      </>;
    case "sounds":
      return <div className="fx-panel">
        <Seg<"effects" | "music"> label="Kind of sound" value={soundView} onChange={setSoundView} options={[{ value: "effects", label: "Sound effects" }, { value: "music", label: "Music" }]} />
        {soundView === "music" ? <SoundPanel r={r} /> : <SoundsList pid={id} layers={layers} query={query} total={r.timing.duration || 0} playhead={playhead} selectLayer={selectLayer} onSounds={onSounds} />}
      </div>;
    case "media":
      return <div className="col" style={{ padding: 12, gap: 12 }}><MediaGrid items={media} query={query} onOpenBin={onOpenBin} onAdd={onAddToTimeline} /></div>;
  }
}

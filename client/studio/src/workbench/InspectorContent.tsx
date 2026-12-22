// The Inspector pane with what it shows for the current selection (docs/plans/PLAN-WORKBENCH.MD W8.4, W8.6): a stretch of the voice, a layer
// clip, a caption word, the whole video's settings, or a scene (with a note when an agent just changed it).
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { fmtTime } from "../api";
import { useFetch, useIconPack } from "../hooks";
import { changer, onChangeDetail } from "../store";
import { StatusChip } from "../ui";
import { DirectorLogButton } from "../log/DirectorLog";
import CaptionInspector from "../review/CaptionInspector";
import CaptionLook from "../review/CaptionLook";
import DirectionPanel from "../review/DirectionPanel";
import Inspector, { type InspectorHandle } from "../review/Inspector";
import LayerInspector from "../review/LayerInspector";
import ModeSwitch from "../review/ModeSwitch";
import VideoInspector from "../review/VideoInspector";
import type { Layers } from "../review/useLayers";
import type { Review } from "../review/useReview";
import PictureTools from "../editor/PictureTools";
import SoundPanel from "../editor/SoundPanel";
import type { Catalogue, LClip, MediaItem, Scene, SceneTime, UseCase, Word } from "../types";
import InspectorPane, { type InspectorKind } from "./InspectorPane";
import Section from "./Section";
import VoiceSelection from "./VoiceSelection";
import { useSelection } from "./selection";

export default function InspectorContent({ r, layers, layerClip, mediaMap, media, dur, seek, time, scene, idx, timeOf, curWord, cat, inspector,
  onSoundsChanged, selectLayer, onShowInspector, onRepace, onRedirect, onAsk, onClose }: {
  r: Review; layers: Layers; layerClip: LClip | null; mediaMap: Map<string, MediaItem>; media: MediaItem[]; dur: number; seek: (t: number) => void; time: number;
  scene: Scene | null; idx: number; timeOf: Map<string, SceneTime>; curWord: Word | null; cat: Catalogue | null; inspector: RefObject<InspectorHandle | null>;
  onSoundsChanged: () => void; selectLayer: (clip: string | null) => void; onShowInspector: () => void;
  onRepace: (pace: string, from: string) => void; onRedirect: () => void; onAsk: () => void; onClose: () => void;
}) {
  const p = r.project.data!;
  const { sel, selEl, setSelEl, selAction, setSel, setSelLayer, selectedWord, setSelectedWord, videoSel, setVideoSel, selected } = useSelection();
  const icons = useIconPack();
  const { data: useCases } = useFetch<UseCase[]>("/api/usecases");
  const captionWord = r.words.find((w) => w.id === selectedWord);
  const kind: InspectorKind = videoSel ? "video" : sel ? "voice" : layerClip ? "layer" : captionWord ? "caption" : scene ? "scene" : "video";
  const sceneWords = useMemo(() => {
    if (!scene) return [];
    const ids = new Set(scene.beats.flatMap((b) => r.beats.find((x) => x.id === b)?.word_ids ?? []));
    return r.words.filter((w) => ids.has(w.id));
  }, [scene, r.beats, r.words]);

  const [agentTouched, setAgentTouched] = useState<{ scene: string; who: string } | null>(null);     // W14.4: an agent changed what the person has open
  const selectedRef = useRef<string | null>(null);
  useEffect(() => { selectedRef.current = selected; setAgentTouched((a) => (a && a.scene !== selected ? null : a)); }, [selected]);
  useEffect(() => onChangeDetail((d) => {
    const s = selectedRef.current, who = changer(d.by);
    if (d.project === p.id && who && s && d.scenes.includes(s)) setAgentTouched({ scene: s, who });
  }), [p.id]);

  const when = kind === "scene" && scene ? timeOf.get(scene.id) : undefined;
  return (
    <InspectorPane kind={kind} title={kind === "scene" && scene ? `Scene ${idx + 1}` : undefined}
      detail={when ? `${fmtTime(when.start)}–${fmtTime(when.end)} · ${(when.end - when.start).toFixed(1)} s` : undefined}
      onClose={onClose} onAsk={kind === "video" || kind === "voice" ? undefined : onAsk}>
      {kind === "voice" && sel ? <VoiceSelection r={r} layers={layers} dur={dur} seek={seek} onSoundsChanged={onSoundsChanged} onLayer={selectLayer} />
      : kind === "layer" && layerClip ? <LayerInspector key={layerClip.id} project={r.project.data!.id} layers={layers} clip={layerClip} media={mediaMap} total={dur} onSelect={setSelLayer} seek={seek} time={time} />
      : kind === "caption" && captionWord ? <CaptionInspector key={captionWord.id} word={captionWord} r={r} total={dur} seek={seek} />
      : kind === "video" || !scene ? <>
        <div className="ed-project-info"><StatusChip status={p.status} /><ModeSwitch r={r} /><DirectorLogButton pid={p.id} /></div>
        <VideoInspector r={r} p={p} useCases={useCases ?? []} onRedirect={onRedirect} onRepace={onRepace} />
        <Section id="video-captions" title="Captions"><CaptionLook r={r} /></Section>
        <Section id="video-sound" title="Music and sounds" defaultOpen={false}><SoundPanel r={r} /></Section>
      </> : <>
        {agentTouched && agentTouched.scene === scene.id && <div className="banner vt-agent-touched" role="status">{agentTouched.who} just changed this.
          <button className="btn sm" onClick={async () => { setAgentTouched(null); await r.undo(); }}>Undo</button>
          <button className="btn sm ghost" aria-label="Dismiss" onClick={() => setAgentTouched(null)}>OK</button></div>}
        <Inspector bare seek={seek} focusAction={selAction?.scene === scene.id ? selAction.index : null} ref={inspector} key={scene.id} r={r} scene={scene} index={idx}
          time={timeOf.get(scene.id)} words={sceneWords.length ? sceneWords : r.words.filter((w) => !w.cut)} playheadWord={curWord?.id ?? null} cat={cat} icons={icons}
          focusEl={selEl && selEl.scene === scene.id ? selEl.index : null}
          direction={<DirectionPanel key={scene.id} r={r} sid={scene.id} onElement={(index) => { setSelectedWord(null); setSel(null); setSelLayer(null); setVideoSel(false); setSelEl({ scene: scene.id, index }); onShowInspector(); }} />} />
        <Section id="pictures" title="Pictures" defaultOpen={false}><PictureTools key={scene.id} pid={p.id} sid={scene.id} media={media} onChanged={r.reloadAll} /></Section>
      </>}
    </InspectorPane>
  );
}

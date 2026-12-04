import VideoTools from "../review/VideoTools";
import CaptionInspector from "../review/CaptionInspector";
import { Sparkles } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { get, post } from "../api";
import { fmtTime } from "../api";
import { DirectorLogButton } from "../log/DirectorLog";
import { MenuItem, MenuSep, Sheet, useSize } from "../ds";
import Workbench from "../workbench/Workbench";
import TopBar from "../workbench/TopBar";
import EditorNotices from "../workbench/EditorNotices";
import AssistantPane from "../workbench/AssistantPane";
import { ELEMENT_NAME, usePointing } from "../workbench/pointing";
import { editorCommands, useEditorKeys } from "../workbench/editorKeys";
import VoiceSelection from "../workbench/VoiceSelection";
import LibraryPane, { MediaGrid, useLibraryTab } from "../workbench/LibraryPane";
import InspectorPane, { type InspectorKind } from "../workbench/InspectorPane";
import Section from "../workbench/Section";
import { selection, useSelection } from "../workbench/selection";
import { paneAction } from "../workbench/shortcuts";
import { useCatalogue, useFetch, useIconPack } from "../hooks";
import { changer, onChangeDetail, toast, useChanged } from "../store";
import { setMentionItems } from "../assistant/mention";
import AIPanel from "../review/AIPanel";
import ChatAssistant from "../review/ChatAssistant";
import CommandPalette, { SHORTCUTS } from "../review/CommandPalette";
import Inspector, { type InspectorHandle } from "../review/Inspector";
import ComponentLibrary from "../review/ComponentLibrary";
import ModeSwitch from "../review/ModeSwitch";
import MediaBin from "../review/MediaBin";
import Preview, { PlayerHandle } from "../review/Preview";
import RedoModal from "../components/RedoModal";
import Requests from "../review/Requests";
import ScenesPanel from "../review/ScenesPanel";
import ScriptPanel from "../review/ScriptPanel";
import DirectionPanel from "../review/DirectionPanel";
import Timeline, { type Sel, type Tool } from "../review/Timeline";
import { timeStore } from "../review/timeStore";
// OpenChatCut's timeline, ported into ours (docs/plans/PLAN-OPENCHATCUT.MD); loaded only when switched on
const OccTimeline = lazy(() => import("../occ/bridge/OccTimeline"));
const CANVAS: Record<string, { width: number; height: number }> = { "9:16": { width: 1080, height: 1920 }, "16:9": { width: 1920, height: 1080 }, "1:1": { width: 1080, height: 1080 } };
import CaptionLook from "../review/CaptionLook";
import TranscriptPanel from "../review/TranscriptPanel";
import ScenePictures from "../review/ScenePictures";
import VideoInspector from "../review/VideoInspector";
import { useReview } from "../review/useReview";
import type { LClip, MediaItem, SoundEvents, UseCase } from "../types";
import LayerInspector from "../review/LayerInspector";
import * as LOps from "../review/layerOps";
import { useLayers } from "../review/useLayers";
import { Modal, Seg, Spinner, StatusChip } from "../ui";
import PictureTools from "../editor/PictureTools";
import SoundPanel from "../editor/SoundPanel";
import HookCard from "../editor/HookCard";
const ShotEditor = lazy(() => import("../review/ShotEditor"));


/** The editing window: title bar with menus, browser (scenes, words, media), canvas, context-aware inspector, and a timeline. */
export default function ReviewPage() {
  const { id = "" } = useParams();
  return <ReviewEditor key={id} />;
}

function ReviewEditor() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const r = useReview(id);
  const cat = useCatalogue();
  const icons = useIconPack();
  const player = useRef<PlayerHandle>(null);
  const [time, setTime] = useState(0);
  const [assistantTab, setAssistantTab] = useState<"director" | "claude">("director");
  const assistantTabRef = useRef(assistantTab);
  /** W13.3: open the assistant and give it what the person pointed at, as a pill: Claude Code in the desktop app, else the Director */
  const pointAssistant = (ref: Record<string, unknown> | null) => {
    if (!ref) return;
    setShowAssistant(true);
    const claude = !!(window as any).vtDesktop?.agents && assistantTabRef.current !== "director";
    if (claude) setAssistantTab("claude");
    setTimeout(() => window.dispatchEvent(new CustomEvent(claude ? "vt-ask-about" : "vt-ask-director", { detail: ref })), 250);
  };
  assistantTabRef.current = assistantTab;
  const [shotEdit, setShotEdit] = useState<string | null>(null);
  const lastT = useRef(0);
  const [tool, setTool] = useState<Tool>("select");
  const [snap, setSnap] = useState(true);
  const [showBrowser, showBrowserState] = useState(() => window.innerWidth >= 1400);      // below 1400 px the preview needs the room; the library opens with Ctrl+Shift+B
  const [showInspector, showInspectorState] = useState(() => window.innerWidth >= 1250);
  const [compact, setCompact] = useState(() => window.innerWidth < 1250);
  const inspector = useRef<InspectorHandle>(null);
  const setShowBrowser = useCallback((show: boolean) => {
    showBrowserState(show);
    if (show && window.innerWidth < 1250) showInspectorState(false);
  }, []);
  const setShowInspector = useCallback((show: boolean) => {
    showInspectorState(show);
    if (show && window.innerWidth < 1250) showBrowserState(false);
  }, []);
  useEffect(() => {
    const resize = () => {
      setCompact(window.innerWidth < 1250);
      if (window.innerWidth < 800) { showBrowserState(false); showInspectorState(false); }
      else if (window.innerWidth < 1250) showInspectorState(false);
    };
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const { sel, setSel, selected, setSelected, selEl, setSelEl, selAction, setSelAction, selectedWord, setSelectedWord, videoSel, setVideoSel, selLayer, setSelLayer } = useSelection();   // W8.6: shared by the panes
  const captionWord=r.words.find(w=>w.id===selectedWord);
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
  const layers = useLayers(id, r.noteLayers);
  useEffect(() => { r.setLayerHistory({ undo: layers.undo, redo: layers.redo }); return () => r.setLayerHistory(null); }, [layers.undo, layers.redo]); // eslint-disable-line react-hooks/exhaustive-deps
  const mediaList = useFetch<MediaItem[]>(`/api/projects/${id}/media`);
  const soundList = useFetch<MediaItem[]>(`/api/projects/${id}/sounds`);
  useChanged(id, () => { mediaList.refetch(); soundList.refetch(); });
  const mediaMap = useMemo(() => new Map([...(mediaList.data ?? []), ...(soundList.data ?? [])].map((m) => [m.id, m])), [mediaList.data, soundList.data]);
  const clipboard = useRef<LClip | null>(null);                                  // a copied layer clip (Ctrl+C), pasted at the playhead (Ctrl+V)
  const layerClip: LClip | null = selLayer ? layers.doc.clips.find((c) => c.id === selLayer) ?? null : null;
  useEffect(() => { if (selLayer && !layers.doc.clips.some((c) => c.id === selLayer)) setSelLayer(null); }, [layers.doc, selLayer]);
  const layerAudio = useMemo(() => {
    const off = new Set(layers.doc.tracks.filter((t) => t.muted || (t.hidden && t.kind === "visual")).map((t) => t.id));
    return layers.doc.clips.flatMap((c) => {
      const m = c.media ? mediaMap.get(c.media) : undefined;
      const url = m ? (m.kind === "audio" ? m.url : m.audio_file ? `/media/${id}/${m.audio_file}` : null) : null;
      return url && !off.has(c.track) && (c.volume ?? (c.type === "audio" ? 1 : 0)) > 0 && c.type !== "text"
        ? [{ id: c.id, url, start: c.start, dur: c.dur, in: c.in ?? 0, volume: c.volume ?? 1, fadeIn: c.fade_in, fadeOut: c.fade_out }] : [];
    });
  }, [layers.doc, mediaMap, id]);
  const visualLayers = useMemo(() => layers.doc.clips.filter(c => c.type !== "audio" && !layers.doc.tracks.find(t => t.id === c.track)?.hidden)
    .sort((a,b) => layers.doc.tracks.findIndex(t => t.id === b.track) - layers.doc.tracks.findIndex(t => t.id === a.track) || a.start - b.start)
    .map(c => ({...c, end:c.start+c.dur})), [layers.doc]);
  /** Put a picture, clip or sound from the bin on the timeline at the playhead. */
  const addToTimeline = (m: MediaItem) => {
    const total = r.timing.duration || 0;
    const { clip, kind } = LOps.newFromMedia(m, timeStore.t);
    const made = LOps.place(layers.doc, clip as any, kind, total);
    layers.commit(made.doc);
    setSelectedWord(null); setSel(null); setVideoSel(false);
    setSelLayer(made.clip.id);
    setShowInspector(true);
    setBin(false);
  };
  const [editingId, setEditingId] = useState<string | null>(null);
  const [safe, setSafe] = useState(false);
  const [bin, setBin] = useState(false);
  const [chat, setChat] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [redoOpen, setRedoOpen] = useState(false);
  const [palette, setPalette] = useState(false);
  const [keys, setKeys] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const tabAsked = new URLSearchParams(location.search).get("tab");              // ?tab=words|script|media opens the Library there
  const [tab, setTab] = useLibraryTab(id, tabAsked === "words" || tabAsked === "script" ? "script" : tabAsked === "media" ? "media" : null);
  const [scriptView, setScriptView] = useState<"lines" | "captions">(tabAsked === "words" ? "captions" : "lines");
  const [libQuery, setLibQuery] = useState("");
  const [showAssistant, setShowAssistant] = useState(() => {               // the picture comes first: on a laptop the assistant opens when asked (top bar, Ctrl+Alt+B, Ctrl+L), and then stays as the person left it
    try { const v = localStorage.getItem("vt.editor.assistant"); if (v != null) return v === "1" && window.innerWidth >= 1180; } catch { /* private window */ }
    return window.innerWidth >= 1680;
  });
  const assistantFirst = useRef(showAssistant), assistantChosen = useRef(false);   // only the person's own choice is kept, not the first default
  useEffect(() => {
    if (!assistantChosen.current && showAssistant === assistantFirst.current) return;
    assistantChosen.current = true;
    try { localStorage.setItem("vt.editor.assistant", showAssistant ? "1" : "0"); } catch { /* not kept */ }
  }, [showAssistant]);
  const showBrowserRef = useRef(showBrowser), showInspectorRef = useRef(showInspector), showAssistantRef = useRef(showAssistant);
  showBrowserRef.current = showBrowser; showInspectorRef.current = showInspector; showAssistantRef.current = showAssistant;
  const [genScene, setGenScene] = useState<string | null>(null);            // G1: the scene whose pictures panel is open
  useEffect(() => {                                                      // S2 / G1: from a scene's menu
    const pics = (e: Event) => setGenScene(String((e as CustomEvent).detail || ""));
    const shotOf = (e: Event) => {                                      // a scene made of HTML: its shot opens in our shot editor (HyperFrames' parts inside it)
      const shot = r.plan?.scenes.find((x) => x.id === (e as CustomEvent).detail)?.shot;
      if (shot) setShotEdit(shot);
    };
    window.addEventListener("vt-scene-pictures", pics);
    window.addEventListener("vt-scene-shot", shotOf);
    return () => { window.removeEventListener("vt-scene-pictures", pics); window.removeEventListener("vt-scene-shot", shotOf); };
  }, [r.timing.scenes, r.plan]);
  const [showTimeline, setShowTimeline] = useState(true);
  /** Focus (Ctrl+Alt+F): hide the library, the inspector and the assistant; the second press brings back the ones that were open */
  const focusKept = useRef<{ library: boolean; inspector: boolean; assistant: boolean } | null>(null);
  const toggleFocus = useCallback(() => {
    if (focusKept.current) {
      const k = focusKept.current; focusKept.current = null;
      showBrowserState(k.library); showInspectorState(k.inspector); setShowAssistant(k.assistant);
      return;
    }
    focusKept.current = { library: showBrowserRef.current, inspector: showInspectorRef.current, assistant: showAssistantRef.current };
    showBrowserState(false); showInspectorState(false); setShowAssistant(false);
  }, []);
  const { data: useCases } = useFetch<UseCase[]>("/api/usecases");
  const [playing, setPlaying] = useState(false);
  const [directorRunning, setDirectorRunning] = useState(false);
  const [directorChangedScenes, setDirectorChangedScenes] = useState<string[]>([]);
  useEffect(() => onChangeDetail((d) => { if (d.project === id && changer(d.by) && d.scenes.length) setDirectorChangedScenes(d.scenes); }), [id]);
  const [agentTouched, setAgentTouched] = useState<{ scene: string; who: string } | null>(null);     // W14.4: the agent changed what the person has open
  const selectedRef = useRef<string | null>(null);
  useEffect(() => { selectedRef.current = selected; setAgentTouched((a) => (a && a.scene !== selected ? null : a)); }, [selected]);
  useEffect(() => onChangeDetail((d) => {
    const s = selectedRef.current;
    const who = changer(d.by);
    if (d.project === id && who && s && d.scenes.includes(s)) setAgentTouched({ scene: s, who });
  }), [id]);
  useEffect(() => {                                    // the Classic timeline and the scene list glow too (the new timeline does it itself)
    if (!directorChangedScenes.length) return;
    const els = directorChangedScenes.flatMap((s) => [...document.querySelectorAll<HTMLElement>(`[data-scene-clip="${CSS.escape(s)}"], [data-scene="${CSS.escape(s)}"]`)]);
    els.forEach((e) => e.classList.add("vt-changed"));
    const t = window.setTimeout(() => els.forEach((e) => e.classList.remove("vt-changed")), 7000);
    return () => { window.clearTimeout(t); els.forEach((e) => e.classList.remove("vt-changed")); };
  }, [directorChangedScenes, r.rev]);   // W14.2: an agent's change glows like the Director's
  const [newTimeline, setNewTimeline] = useState(() => { try { return localStorage.getItem("vt-timeline") !== "classic"; } catch { return true; } });   // W11.2: the New timeline is the default; Classic stays one click away until it is removed
  // edits made on the new timeline, as our own edit calls (src/occ/bridge/toProject.ts); one after the other, then the page reloads
  const saveTimeline = async (ops: import("../occ/bridge/toProject").SaveOp[]) => {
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
  const chooseTimeline = (next: boolean) => { setNewTimeline(next); try { localStorage.setItem("vt-timeline", next ? "new" : "classic"); } catch { /* not kept */ } };
  const [stamp] = useState(() => String(Date.now()));
  const [repaceAsk, setRepaceAsk] = useState<{ pace: string; from: string } | null>(null);
  const [left, setLeft] = useSize("left", 290, 200, 460);
  const [right, setRight] = useSize("right", 350, 280, 560);
  const [tlH, setTlH] = useSize("timeline", 260, 180, 520);
  useEffect(() => { timeStore.set(0); timeStore.playing = false; }, []);
  useEffect(() => { selection.reset(); return () => selection.reset(); }, []);           // a fresh selection for each video opened

  const p = r.project.data;
  const plan = r.plan;
  const scenes = plan?.scenes ?? [];

  // leave for the progress screen if the pipeline is running
  useEffect(() => {
    if (p && (p.status === "processing" || (p.active_job && p.active_job.kind !== "export"))) nav(`/p/${id}/progress`, { replace: true });   // a download rendering in the background does not take the editor away
  }, [p?.status, p?.active_job, id, nav]); // eslint-disable-line react-hooks/exhaustive-deps

  // keep the selection valid and follow the playhead
  useEffect(() => {
    if (!scenes.length) return;
    if (!selected || !scenes.some((s) => s.id === selected)) setSelected(scenes[0].id);
  }, [scenes, selected]);
  const timeOf = useMemo(() => new Map(r.timing.scenes.map((s) => [s.id, s])), [r.timing.scenes]);
  const askRef = usePointing({ r, media: mediaList.data, time, canvas: p?.canvas ?? CANVAS[p?.aspect ?? "9:16"] ?? CANVAS["9:16"], timeOf, point: pointAssistant });
  useEffect(() => {
    const cur = r.timing.scenes.find((s) => time >= s.start && time < s.end);
    if (playing && !selEl && !selLayer && !selAction && !videoSel && cur && cur.id !== selected) {
      setSelected(cur.id);
      setSelEl(null);
    }
  }, [Math.floor(time * 4)]); // eslint-disable-line react-hooks/exhaustive-deps

  const seek = useCallback((t: number) => player.current?.seek(t), []);
  const pickScene = useCallback((sid: string) => {
    setSelectedWord(null);
    setSel(null);
    setSelLayer(null);
    setSelected(sid);
    setSelEl(null);
    setSelAction(null);
    setVideoSel(false);
  }, []);
  useEffect(() => {
    const on = (e: Event) => pickScene((e as CustomEvent).detail);
    window.addEventListener("vt-select-scene", on);
    return () => window.removeEventListener("vt-select-scene", on);
  }, [pickScene]);

  useEffect(()=>{
    const on=(event:Event)=>{const a=(event as CustomEvent).detail;pickScene(a.scene);setSelAction(a);setShowInspector(true);};
    window.addEventListener("vt-action-select",on);return()=>window.removeEventListener("vt-action-select",on);
  },[pickScene,setShowInspector]);
  const idx = scenes.findIndex((s) => s.id === selected);
  const scene = idx >= 0 ? scenes[idx] : null;
  const sceneWords = useMemo(() => {
    if (!scene) return [];
    const ids = new Set(scene.beats.flatMap((b) => r.beats.find((x) => x.id === b)?.word_ids ?? []));
    return r.words.filter((w) => ids.has(w.id));
  }, [scene, r.beats, r.words]);
  const curWord = useMemo(() => {
    let best = null as (typeof r.words)[number] | null;
    for (const w of r.words) {
      if (w.cut) continue;
      if (w.start <= time + 0.01) best = w;
      else break;
    }
    return best;
  }, [r.words, time]);

  const goScene = (d: number) => {
    const n = scenes[Math.max(0, Math.min(scenes.length - 1, idx + d))];
    if (n) {
      pickScene(n.id);
      const t = timeOf.get(n.id);
      if (t) seek(t.start);
    }
  };
  const exportNow = () => nav(`/p/${id}/export`);
  const progress = () => nav(`/p/${id}/progress`);
  const kind = p?.video_kind ?? "explainer";
  const dur = r.timing.duration || p?.duration || 0;
  const inspectorKind: InspectorKind = videoSel ? "video" : sel ? "voice" : layerClip ? "layer" : captionWord ? "caption" : scene ? "scene" : "video";
  useEffect(() => { setSel(null); }, [JSON.stringify(r.audio?.keep)]);
  useEffect(() => {
    if (r.audioSaving && player.current?.isPlaying()) player.current.toggle();
  }, [r.audioSaving]);
  const selectLayer = (clipId: string | null) => {
    setSelectedWord(null);
    setSelLayer(clipId); setSel(null); setSelEl(null); setVideoSel(false);
    if (clipId) setShowInspector(true);
  };
  const selectVoice = (range: Sel | null) => {
    setSelectedWord(null);
    setSel(range); setSelLayer(null); setSelEl(null); setVideoSel(false); if(range) setShowInspector(true);
  };

  // keyboard shortcuts
  useEffect(() => {
    // the panes' own keys work everywhere in the editor, also while the director works or the new timeline has the keyboard
    const onPaneKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.defaultPrevented || el?.closest('[role="dialog"], [role="menu"]')) return;
      const typing = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
      const act = paneAction(e, typing);
      if (!act) return;
      e.preventDefault();
      if (act === "library") setShowBrowser(!showBrowser);
      else if (act === "inspector") setShowInspector(!showInspector);
      else if (act === "timeline") setShowTimeline(!showTimeline);
      else if (act === "assistant") setShowAssistant(!showAssistant);
      else if (act === "palette") setPalette(true);
      else if (act === "focus") toggleFocus();
      else if (act === "focus-assistant") {
        setShowAssistant(true);
        pointAssistant(askRef.current());                               // W13.3: Ctrl+L with something selected points the assistant at it
        setTimeout(() => document.querySelector<HTMLTextAreaElement>(".wb-assistant textarea")?.focus(), 60);
      }
    };
    window.addEventListener("keydown", onPaneKey);
    return () => window.removeEventListener("keydown", onPaneKey);
  }, [showBrowser, showInspector, showTimeline, showAssistant, toggleFocus]);

  useEditorKeys({ r, layers, directorRunning, newTimeline, layerClip, clipboard, player, curWord, scene, idx, seek, goScene, exportNow, selectLayer,
    setPalette, setTool, setSnap, setShowBrowser, setTab, setScriptView, setEditingId });

  const sceneIndexById = useMemo(() => Object.fromEntries(scenes.map((s, i) => [s.id, i])), [scenes]);

  const commands = useMemo(() => editorCommands({ r, id, kind, nav, player, playing, safe, snap, scene, scenes, idx, timeOf, seek, goScene, pickScene, exportNow, progress,
    setTool, setSnap, setSafe, setBin, setChat, setConfirmDel, setKeys, setRedoOpen, setToolsOpen, resetSizes: () => { setLeft(-1); setRight(-1); setTlH(-1); } }),
  [r.canUndo, r.canRedo, safe, playing, scene, scenes, idx, kind, id, snap, sel]); // eslint-disable-line react-hooks/exhaustive-deps

  // the timeline is the heaviest part of the page: it is rebuilt when what it shows changes, not on every tick of the clock while playing
  // (its playhead follows timeStore by itself; measured with e2e/perf_timeline.mjs)
  const timeline = useMemo(() => (
    <Timeline r={r} duration={dur} seek={seek} selected={selected} onSelect={pickScene} selectedEl={selEl} onSelectEl={(sc, i) => { setSelectedWord(null); setSel(null); setSelLayer(null); setSelected(sc); setVideoSel(false); setShowInspector(true); setSelEl({ scene: sc, index: i }); }}
      tool={tool} setTool={setTool} snap={snap} setSnap={setSnap} sel={sel} setSel={selectVoice}
      layers={layers} media={mediaMap} selLayer={selLayer} onSelectLayer={selectLayer} onAddMedia={() => setBin(true)} sounds={soundEvents.data} onListen={listen} listening={listening} onEditWord={wid => { setSelectedWord(wid); setSel(null); setSelLayer(null); setSelEl(null); setSelAction(null); setVideoSel(false); setShowInspector(true); const w=r.words.find(w=>w.id===wid); if(w) {const start=w.caption_start??w.start,end=w.caption_end??w.end;seek(Math.min(dur,start+Math.min(.1,(end-start)/2)));} }} />
  ), [r.rev, r.plan, r.timing, r.words, r.wordById, r.audio, r.audioRev, r.audioSaving, r.canUndo, r.canRedo, dur, seek, pickScene, selected, selEl, tool, snap, sel, layers, mediaMap, selLayer, soundEvents.data, listening]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (r.project.error) return <div className="page-inner"><div className="banner err">Could not open this video: {r.project.error}. <Link to="/">Back to projects</Link></div></div>;
  if (!p || r.sc.loading) return <div className="page-inner"><div className="row muted"><Spinner /> Opening your video…</div></div>;
  if (!plan)
    return (
      <div className="page-inner">
        <div className="banner warn">This video has no plan yet. <button className="btn sm" onClick={() => post(`/api/projects/${id}/run`, {}).then(progress)}>Process the audio</button></div>
      </div>
    );

  return (
    <div className="ed">
      <h1 className="sr-only">{p.title}</h1>
      <TopBar title={p.title} onRename={(t) => r.patchProject({ title: t })} saving={!!(r.audioSaving || layers.saving)}
        canUndo={r.canUndo} canRedo={r.canRedo} onUndo={r.undo} onRedo={r.redo}
        shown={{ library: showBrowser, timeline: showTimeline, inspector: showInspector, assistant: showAssistant }}
        onToggle={(pane) => pane === "library" ? setShowBrowser(!showBrowser) : pane === "timeline" ? setShowTimeline(!showTimeline)
          : pane === "assistant" ? setShowAssistant(!showAssistant) : (videoSel ? (setVideoSel(false), setShowInspector(true)) : setShowInspector(!showInspector))}
        onExport={exportNow}
        editMenu={<>
          <MenuItem onClick={r.undo} disabled={!r.canUndo} keys="Ctrl+Z">Undo</MenuItem>
          <MenuItem onClick={r.redo} disabled={!r.canRedo} keys="Ctrl+Shift+Z">Redo</MenuItem>
          <MenuItem onClick={() => setBin(true)}>Add pictures, video or sound…</MenuItem>
          <MenuItem onClick={() => goScene(-1)} keys="J" disabled={idx <= 0}>Previous scene</MenuItem>
          <MenuItem onClick={() => goScene(1)} keys="K" disabled={idx >= scenes.length - 1}>Next scene</MenuItem>
          <MenuItem onClick={() => scene && r.mergeNext(scene.id)} disabled={!scene || idx >= scenes.length - 1}>Merge with next scene</MenuItem>
          <MenuItem onClick={() => setConfirmDel(true)} disabled={!scene || scenes.length < 2}>Delete this scene…</MenuItem>
          <MenuItem onClick={() => setSafe(!safe)} checked={safe}>Phone safe area</MenuItem>
          <MenuItem onClick={toggleFocus} keys="Ctrl+Alt+F">Focus on the picture</MenuItem>
          <MenuItem onClick={() => { setLeft(-1); setRight(-1); setTlH(-1); }}>Reset panel sizes</MenuItem>
          <MenuItem onClick={() => nav(`/p/${id}/shorts`)}>Make short clips from this video…</MenuItem>
          <MenuItem onClick={() => chooseTimeline(!newTimeline)} checked={!newTimeline}>Classic timeline</MenuItem>
          <MenuItem onClick={() => setPalette(true)} keys="Ctrl+K">Find any command…</MenuItem>
        </>}
        moreMenu={<>
          <MenuItem onClick={() => { setVideoSel(true); setShowInspector(true); }} checked={videoSel && showInspector}>Video settings</MenuItem>
          <MenuItem onClick={() => nav(`/p/${id}/script`)}>Director's script</MenuItem>
          <MenuItem onClick={() => setAiOpen(true)}>AI tools and checks…</MenuItem>
          <MenuItem onClick={() => setToolsOpen(true)}>All video tools…</MenuItem>
          <MenuItem onClick={() => setRedoOpen(true)}>Direct this video again…</MenuItem>
          <MenuSep />
          <MenuItem onClick={() => setKeys(true)}>Keyboard shortcuts</MenuItem>
        </>} />
      {genScene && <ScenePictures projectId={id} sceneId={genScene} sceneLabel={String(r.timing.scenes.findIndex((s) => s.id === genScene) + 1 || genScene)}
        onClose={() => setGenScene(null)} onUsed={r.reloadAll} />}

      <EditorNotices r={r} sceneIndexById={sceneIndexById} />
      <Requests r={r} sceneIndexById={sceneIndexById} />

      <div className="ed-body">
        <Workbench layoutKey="editor" shown={{ library: showBrowser, inspector: showInspector, timeline: showTimeline, assistant: showAssistant }} panes={{
          library: (<LibraryPane tab={tab} onTab={(t) => { setTab(t); if (t === "elements") { setSelectedWord(null); setSel(null); setSelLayer(null); setVideoSel(false); } }}
            query={libQuery} onQuery={setLibQuery} onAddMedia={() => setBin(true)} onAddElement={() => setTab("elements")} onClose={() => setShowBrowser(false)}>
              {tab === "elements" && <ComponentLibrary catalogue={cat} disabled={!scene} query={libQuery}
                reason={!scene ? "Select a scene in the timeline first." : `Adding to scene ${idx + 1}`}
                onAdd={spec => {
                  const added = inspector.current?.add(spec);
                  if(added != null && scene) { setSelectedWord(null); setSelEl({scene:scene.id,index:added}); setShowInspector(true); }
                }}/>}
              {tab === "scenes" && <ScenesPanel r={r} selected={selected} onSelect={pickScene} seek={seek} query={libQuery} />}
              {tab === "script" && <div className="wb-library-sub"><Seg<"lines" | "captions"> label="Script view" value={scriptView} onChange={setScriptView} options={[{ value: "lines", label: "Lines" }, { value: "captions", label: "Captions" }]} /></div>}
              {tab === "script" && scriptView === "lines" && <><HookCard pid={id} onApplied={progress} /><ScriptPanel r={r} time={time} playing={playing} seek={seek} /></>}
              {tab === "script" && scriptView === "captions" && <><TranscriptPanel r={r} time={time} playing={playing} seek={seek} selected={selected} onSelectScene={pickScene} editingId={editingId} setEditingId={setEditingId} /></>}
              {tab === "sounds" && <div style={{padding:16}}><SoundPanel r={r} /></div>}
              {tab === "media" && (
                <div className="col" style={{ padding: 12, gap: 12 }}>
                  <MediaGrid items={mediaList.data ?? []} query={libQuery} onOpenBin={() => setBin(true)} onAdd={addToTimeline} />
                </div>
              )}
          </LibraryPane>),

          viewer: (<section className="ed-canvas" aria-label="Canvas">
            {shotEdit ? (
              <Suspense fallback={<Spinner />}>
                <ShotEditor projectId={id} shotId={shotEdit} onClose={() => { setShotEdit(null); r.reloadAll(); }} />
              </Suspense>
            ) : <>
            {scene?.shot && <button className="btn sm shot-open" onClick={() => setShotEdit(scene.shot!)} title="Change this shot's text, colours, sizes and positions without touching its code">Edit shot</button>}
            <Preview
              ref={player}
              projectId={id}
              aspect={p.aspect}
              canvas={p.canvas}
              audioUrl={p.audio_url ? `${p.audio_url}${p.audio_url.includes("?") ? "&" : "?"}v=${r.audioRev}` : null}
              duration={dur}
              scenes={r.timing.scenes}
              selected={selected}
              onSelectScene={pickScene}
              onTime={(t) => {
                timeStore.set(t);                                    // the timeline's playhead follows at full speed, without re-rendering this page
                if (Math.abs(t - lastT.current) >= 0.07 || t === 0) { lastT.current = t; setTime(t); }
              }}
              onPlaying={(pl) => { timeStore.playing = pl; setPlaying(pl); }}
              rev={r.rev}
              reloadKey={`${stamp}-${p.theme}`}
              safeArea={safe}
              showTimeline={false}
              layerAudio={layerAudio}
              visualLayers={visualLayers}
              selectedEl={selEl}
              onPick={(sc, index) => {
                if (sc) {
                  setSelectedWord(null);
                  setSel(null); setSelLayer(null); setShowInspector(true);
                  setSelected(sc);
                  setVideoSel(false);
                  setSelEl(index != null ? { scene: sc, index } : null);
                }
              }}
            />
            </>}
          </section>),

          inspector: (<InspectorPane kind={inspectorKind} title={inspectorKind === "scene" && scene ? `Scene ${idx + 1}` : undefined}
            detail={inspectorKind === "scene" && scene && timeOf.get(scene.id) ? (({ start, end }) => `${fmtTime(start)}–${fmtTime(end)} · ${(end - start).toFixed(1)} s`)(timeOf.get(scene.id)!) : undefined} onClose={() => setShowInspector(false)} onAsk={inspectorKind === "video" || inspectorKind === "voice" ? undefined : () => pointAssistant(askRef.current())}>
            {inspectorKind === "voice" && sel ? <VoiceSelection r={r} layers={layers} dur={dur} seek={seek} onSoundsChanged={() => soundList.refetch()} onLayer={selectLayer} /> : inspectorKind === "layer" && layerClip ? (
              <LayerInspector key={layerClip.id} layers={layers} clip={layerClip} media={mediaMap} total={dur} onSelect={setSelLayer} seek={seek} time={time} />
            ) : inspectorKind === "caption" && captionWord ? (
              <CaptionInspector key={captionWord.id} word={captionWord} r={r} total={dur} seek={seek}/>
            ) : inspectorKind === "video" || !scene ? (
              <><div className="ed-project-info"><StatusChip status={p.status}/><ModeSwitch r={r}/><DirectorLogButton pid={p.id}/></div><VideoInspector r={r} p={p} useCases={useCases ?? []} onRedirect={progress} onRepace={(pace, from) => setRepaceAsk({ pace, from })} />
                <Section id="video-captions" title="Captions"><CaptionLook r={r} /></Section>
                <Section id="video-sound" title="Music and sounds" defaultOpen={false}><SoundPanel r={r} /></Section></>
            ) : (
              <>{agentTouched && agentTouched.scene === scene.id && <div className="banner vt-agent-touched" role="status">{agentTouched.who} just changed this.
                <button className="btn sm" onClick={async () => { setAgentTouched(null); await r.undo(); }}>Undo</button>
                <button className="btn sm ghost" aria-label="Dismiss" onClick={() => setAgentTouched(null)}>OK</button></div>}
              <Inspector bare seek={seek} focusAction={selAction?.scene===scene.id?selAction.index:null} ref={inspector} key={scene.id} r={r} scene={scene} index={idx} time={timeOf.get(scene.id)} words={sceneWords.length ? sceneWords : r.words.filter(w=>!w.cut)} playheadWord={curWord?.id ?? null} cat={cat} icons={icons} focusEl={selEl && selEl.scene === scene.id ? selEl.index : null}
                direction={<DirectionPanel key={scene.id} r={r} sid={scene.id} onElement={index=>{setSelectedWord(null);setSel(null);setSelLayer(null);setVideoSel(false);setSelEl({scene:scene.id,index});setShowInspector(true);}}/>} />
              {scene && <Section id="pictures" title="Pictures" defaultOpen={false}><PictureTools key={scene.id} pid={id} sid={scene.id} media={mediaList.data ?? []} onChanged={r.reloadAll} /></Section>}</>
            )}
          </InspectorPane>),

          timeline: (<section className="ed-timeline occ-switchable" aria-label="Timeline panel" aria-busy={directorRunning}>
          {newTimeline && soundEvents.data?.available && !soundEvents.data.analyzed && (            /* W11.1: the classic Sounds lane's button */
            <button type="button" className="btn sm ghost occ-listen" onClick={listen} disabled={listening} title="Find laughter, applause, music and other sounds in the voice">
              {listening ? "Listening…" : "Listen for sounds"}</button>)}
          {newTimeline ? (
            <Suspense fallback={<div className="row muted" style={{ padding: 12 }}><Spinner /> Opening the new timeline…</div>}>
              <OccTimeline player={player} playing={playing} revision={`${r.rev}-${r.audioRev}-${JSON.stringify(layers.doc).length}-${soundEvents.data?.events.length ?? 0}`}
                onSave={saveTimeline} onUndo={() => void r.undo()} onRedo={() => void r.redo()}
                disabled={directorRunning}
                highlightScenes={directorChangedScenes}
                onRestoreCut={(index) => void r.audioEdit("restore", { index, side: "all" })}
                onWordAt={(t) => { const w = r.words.find((x) => !x.cut && x.start <= t + 0.05 && t <= x.end + 0.15); if (w) { setSelectedWord(w.id); setSel(null); setSelLayer(null); setShowInspector(true); } }}
                view={{ projectId: id, fps: 30, ...(p.canvas ?? CANVAS[p.aspect] ?? CANVAS["9:16"]), duration: dur, plan, timing: r.timing.scenes,
                  elementTimes: r.sc.data?.elements, words: r.words, keep: r.audio?.keep ?? [],
                  audioUrl: p.audio_url ? `${p.audio_url}${p.audio_url.includes("?") ? "&" : "?"}v=${r.audioRev}` : null,
                  layers: layers.doc, media: Object.fromEntries(mediaMap), sounds: soundEvents.data?.events ?? [], cuts: r.audio?.cuts ?? [], elementName: (t) => ELEMENT_NAME[t] ?? t.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) }} />
            </Suspense>
          ) : <div className="occ-classic">{timeline}</div>}
          {directorRunning && <div className="occ-director-timeline-block" role="status" aria-live="polite" data-testid="director-timeline-block">
            <div className="occ-director-timeline-block-card"><Sparkles size={19} aria-hidden="true" />
              <div><strong>Director is updating the video</strong><span>Timeline editing unlocks as soon as it finishes.</span></div>
            </div>
          </div>}
        </section>),

          assistant: (<AssistantPane r={r} tab={assistantTab} onTab={setAssistantTab} onClose={() => setShowAssistant(false)} seek={seek} pickScene={pickScene}
            onShowInspector={() => setShowInspector(true)} onDirectorRunning={setDirectorRunning} changedScenes={directorChangedScenes} onDirectorChanged={setDirectorChangedScenes} />),
        }} />
      </div>

      {chat && <ChatAssistant id={id} kind={kind} onClose={() => setChat(false)} onApplied={r.reloadAll} />}
      {bin && <MediaBin id={id} onClose={() => setBin(false)} onChange={() => { r.reloadAll(); mediaList.refetch(); soundList.refetch(); }} onAddToTimeline={addToTimeline} onAsk={pointAssistant} />}
      {toolsOpen && <VideoTools id={id} onClose={()=>setToolsOpen(false)} onChanged={()=>r.reloadAll()}/> }
      {aiOpen && <AIPanel r={r} id={id} scene={scene} kind={kind} onClose={() => setAiOpen(false)} onChat={() => setChat(true)} onTools={() => {setAiOpen(false);setToolsOpen(true);}} goProgress={progress} />}
      {palette && <CommandPalette commands={commands} onClose={() => setPalette(false)} />}
      {redoOpen && p && <RedoModal id={id} title={p.title} open={redoOpen} onClose={() => setRedoOpen(false)} />}
      {keys && (
        <Sheet title="Keyboard shortcuts" onClose={() => setKeys(false)}>
          <table className="table"><tbody>{SHORTCUTS.map(([k, d]) => <tr key={k}><td style={{ width: 170 }}><span className="kbd">{k}</span></td><td>{d}</td></tr>)}</tbody></table>
        </Sheet>
      )}
      {confirmDel && scene && (
        <Modal title="Delete this scene?" onClose={() => setConfirmDel(false)} footer={<><button className="btn" onClick={() => setConfirmDel(false)}>Cancel</button><button className="btn danger" onClick={() => { r.removeScene(scene.id); setConfirmDel(false); }}>Delete</button></>}>
          <p style={{ margin: 0 }}>Its sentences are given to the neighbouring scene. You can undo this.</p>
        </Modal>
      )}
      {repaceAsk && (
        <Modal
          title="Re-cut with the new pace?"
          onClose={() => setRepaceAsk(null)}
          footer={
            <>
              <button className="btn" onClick={() => setRepaceAsk(null)}>Not now</button>
              <button className="btn primary" onClick={async () => { await post(`/api/projects/${id}/run`, { from_stage: repaceAsk.from }); nav(`/p/${id}/progress`); }}>Re-cut now</button>
            </>
          }
        >
          <p style={{ margin: 0 }}>Changing the pace changes where silences are cut, so timings move. Your word fixes and scene edits are kept where they still fit.</p>
        </Modal>
      )}
    </div>
  );
}

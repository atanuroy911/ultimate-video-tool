// The editing window (docs/plans/PLAN-WORKBENCH.MD W8): top bar, then the Library, the picture, the Inspector, the timeline and the
// assistant as panes. This page holds what the panes share (the video, its layers and media, the playhead, the timeline tool); each pane is
// its own file under src/workbench, and the selection is a shared store (workbench/selection.ts).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { post } from "../api";
import { MenuItem, MenuSep } from "../ds";
import { useCatalogue, useFetch } from "../hooks";
import { changer, onChangeDetail, useChanged } from "../store";
import { Spinner } from "../ui";
import Workbench from "../workbench/Workbench";
import TopBar from "../workbench/TopBar";
import EditorNotices from "../workbench/EditorNotices";
import EditorDialogs, { useDialogs } from "../workbench/EditorDialogs";
import AssistantPane from "../workbench/AssistantPane";
import TimelinePane, { CANVAS } from "../workbench/TimelinePane";
import ViewerPane from "../workbench/ViewerPane";
import LibraryPane, { useLibraryTab } from "../workbench/LibraryPane";
import LibraryContent, { type ScriptView } from "../workbench/LibraryContent";
import InspectorContent from "../workbench/InspectorContent";
import { useEditorPanes } from "../workbench/panes";
import { usePointing } from "../workbench/pointing";
import { editorCommands, useEditorKeys } from "../workbench/editorKeys";
import { selection, useSelection } from "../workbench/selection";
import type { InspectorHandle } from "../review/Inspector";
import type { PlayerHandle } from "../review/Preview";
import Requests from "../review/Requests";
import { timeStore } from "../review/timeStore";
import { useReview } from "../review/useReview";
import { useLayers } from "../review/useLayers";
import * as LOps from "../review/layerOps";
import type { LClip, MediaItem } from "../types";
import { point } from "../assistant/pending";

export default function ReviewPage() {
  const { id = "" } = useParams();
  return <ReviewEditor key={id} />;
}

function ReviewEditor() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const r = useReview(id);
  const cat = useCatalogue();
  const player = useRef<PlayerHandle>(null);
  const inspector = useRef<InspectorHandle>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [safe, setSafe] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const dialogs = useDialogs();
  const [assistantTab, setAssistantTab] = useState<"director" | "claude">("director");
  const assistantTabRef = useRef(assistantTab);
  assistantTabRef.current = assistantTab;
  const panes = useEditorPanes({ onPalette: () => dialogs.set.palette(true), onFocusAssistant: () => pointAssistant(askRef.current()) });
  const { setLibrary, setInspector, setTimeline, setAssistant, toggleFocus } = panes;
  const showInspector = useCallback(() => setInspector(true), [setInspector]);
  /** W13.3: open the assistant and give it what the person pointed at, as a pill: Claude Code in the desktop app, else the Director */
  const pointAssistant = (ref: Record<string, unknown> | null) => {
    if (!ref) return;
    setAssistant(true);
    const claude = !!(window as any).vtDesktop?.agents && assistantTabRef.current !== "director";
    if (claude) setAssistantTab("claude");
    point(claude ? "vt-ask-about" : "vt-ask-director", ref);        // kept until that chat is on screen (src/assistant/pending.ts)
  };
  const { sel, setSel, selected, setSelected, selEl, setSelEl, selAction, setSelAction, setSelectedWord, videoSel, setVideoSel, selLayer, setSelLayer } = useSelection();
  const layers = useLayers(id, r.noteLayers);
  useEffect(() => { r.setLayerHistory({ undo: layers.undo, redo: layers.redo }); return () => r.setLayerHistory(null); }, [layers.undo, layers.redo]); // eslint-disable-line react-hooks/exhaustive-deps
  const mediaList = useFetch<MediaItem[]>(`/api/projects/${id}/media`);
  const soundList = useFetch<MediaItem[]>(`/api/projects/${id}/sounds`);
  useChanged(id, () => { mediaList.refetch(); soundList.refetch(); });
  const mediaMap = useMemo(() => new Map([...(mediaList.data ?? []), ...(soundList.data ?? [])].map((m) => [m.id, m])), [mediaList.data, soundList.data]);
  const layerClip: LClip | null = selLayer ? layers.doc.clips.find((c) => c.id === selLayer) ?? null : null;
  useEffect(() => { if (selLayer && !layers.doc.clips.some((c) => c.id === selLayer)) setSelLayer(null); }, [layers.doc, selLayer]);
  /** Put a picture, clip or sound from the bin on the timeline at the playhead. */
  const addToTimeline = (m: MediaItem) => {
    const { clip, kind } = LOps.newFromMedia(m, timeStore.t);
    const made = LOps.place(layers.doc, clip as any, kind, r.timing.duration || 0);
    layers.commit(made.doc);
    setSelectedWord(null); setSel(null); setVideoSel(false);
    setSelLayer(made.clip.id);
    setInspector(true);
    dialogs.set.bin(false);
  };
  /** A text layer at the playhead, on a track of its own; it opens in the Inspector (Classic's "Text" button, kept when Classic went, W11.2). */
  const addText = () => {
    const made = LOps.place(layers.doc, LOps.newText(timeStore.t) as any, "visual", r.timing.duration || 0);
    layers.commit(made.doc);
    selectLayer(made.clip.id);
  };
  const tabAsked = new URLSearchParams(location.search).get("tab");              // ?tab=words|script|media|effects|sounds opens the Library there
  const [tab, setTab] = useLibraryTab(id, tabAsked === "words" || tabAsked === "script" ? "script" : tabAsked === "media" || tabAsked === "effects" || tabAsked === "sounds" ? tabAsked : null);
  const [scriptView, setScriptView] = useState<ScriptView>(tabAsked === "words" ? "captions" : "lines");
  const [libQuery, setLibQuery] = useState("");
  const [directorRunning, setDirectorRunning] = useState(false);
  const [changedScenes, setChangedScenes] = useState<string[]>([]);
  useEffect(() => onChangeDetail((d) => { if (d.project === id && changer(d.by) && d.scenes.length) setChangedScenes(d.scenes); }), [id]);
  const resetSizes = () => window.dispatchEvent(new Event("vt-workbench-reset"));   // the panes go back to their first sizes
  useEffect(() => { timeStore.set(0); timeStore.playing = false; }, []);
  useEffect(() => { selection.reset(); return () => selection.reset(); }, []);           // a fresh selection for each video opened

  const p = r.project.data;
  const plan = r.plan;
  const scenes = plan?.scenes ?? [];
  useEffect(() => {                                                      // leave for the progress screen while the pipeline runs (a download rendering in the background does not)
    if (p && (p.status === "processing" || (p.active_job && p.active_job.kind !== "export"))) nav(`/p/${id}/progress`, { replace: true });
  }, [p?.status, p?.active_job, id, nav]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {                                                      // keep the selection valid
    if (scenes.length && (!selected || !scenes.some((s) => s.id === selected))) setSelected(scenes[0].id);
  }, [scenes, selected]);
  const timeOf = useMemo(() => new Map(r.timing.scenes.map((s) => [s.id, s])), [r.timing.scenes]);
  const askRef = usePointing({ r, media: mediaList.data, time, canvas: p?.canvas ?? CANVAS[p?.aspect ?? "9:16"] ?? CANVAS["9:16"], timeOf, point: pointAssistant });
  useEffect(() => {                                                      // while playing, the inspector follows the playhead's scene
    const cur = r.timing.scenes.find((s) => time >= s.start && time < s.end);
    if (playing && !selEl && !selLayer && !selAction && !videoSel && cur && cur.id !== selected) { setSelected(cur.id); setSelEl(null); }
  }, [Math.floor(time * 4)]); // eslint-disable-line react-hooks/exhaustive-deps

  const seek = useCallback((t: number) => player.current?.seek(t), []);
  const startAt = useRef(Number(new URLSearchParams(location.search).get("t")) || 0);      // ?t=12.5 opens the video there (a moment on the Results page)
  useEffect(() => {
    if (!startAt.current || !r.timing.duration || !player.current) return;
    const t = Math.min(startAt.current, r.timing.duration - 0.05), there = r.timing.scenes.find((s) => t >= s.start && t < s.end);
    seek(t);
    if (there) setSelected(there.id);
    startAt.current = 0;
  });
  const pickScene = useCallback((sid: string) => {
    setSelectedWord(null); setSel(null); setSelLayer(null); setSelected(sid); setSelEl(null); setSelAction(null); setVideoSel(false);
  }, []);
  useEffect(() => {
    const onScene = (e: Event) => pickScene((e as CustomEvent).detail);
    const onAction = (e: Event) => { const a = (e as CustomEvent).detail; pickScene(a.scene); setSelAction(a); setInspector(true); };
    window.addEventListener("vt-select-scene", onScene);
    window.addEventListener("vt-action-select", onAction);
    return () => { window.removeEventListener("vt-select-scene", onScene); window.removeEventListener("vt-action-select", onAction); };
  }, [pickScene, setInspector]);
  const idx = scenes.findIndex((s) => s.id === selected);
  const scene = idx >= 0 ? scenes[idx] : null;
  const curWord = useMemo(() => {
    let best = null as (typeof r.words)[number] | null;
    for (const w of r.words) { if (w.cut) continue; if (w.start <= time + 0.01) best = w; else break; }
    return best;
  }, [r.words, time]);
  const goScene = (d: number) => {
    const n = scenes[Math.max(0, Math.min(scenes.length - 1, idx + d))];
    if (n) { pickScene(n.id); const t = timeOf.get(n.id); if (t) seek(t.start); }
  };
  const exportNow = () => nav(`/p/${id}/export`);
  const progress = () => nav(`/p/${id}/progress`);
  const kind = p?.video_kind ?? "explainer";
  const dur = r.timing.duration || p?.duration || 0;
  useEffect(() => { setSel(null); }, [JSON.stringify(r.audio?.keep)]);
  useEffect(() => { if (r.audioSaving && player.current?.isPlaying()) player.current.toggle(); }, [r.audioSaving]);
  const selectLayer = useCallback((clipId: string | null) => {
    setSelectedWord(null); setSelLayer(clipId); setSel(null); setSelEl(null); setVideoSel(false);
    if (clipId) setInspector(true);
  }, [setInspector]);

  /** Play a stretch once and put the playhead back (an effect just added is seen moving). A touch of the transport or the timeline ends it. */
  const showing = useRef<{ back: number; timer: number } | null>(null);
  const show = useCallback((from: number, to: number) => {
    const was = showing.current, pl = player.current;
    if (!pl || (!was && pl.isPlaying())) return;                      // the person is watching: leave it running
    if (was) { window.clearInterval(was.timer); window.clearTimeout(was.timer); if (pl.isPlaying()) pl.toggle(); }
    const me = { back: was?.back ?? timeStore.t, timer: 0 }, end = Math.min(to, from + 5);
    showing.current = me;
    me.timer = window.setTimeout(() => {                               // after the picture has taken the change
      player.current?.seek(from); player.current?.toggle();                // always the player of this moment: its handle is renewed whenever it starts or stops
      let begun = 0;
      me.timer = window.setInterval(() => {
        const now = player.current, t = timeStore.t, on = !!now?.isPlaying(), inside = on && t >= from - 0.3 && t < end;
        if (!inside && begun < 80) { begun++; return; }                 // the sound needs a moment to start and to reach the place (up to 5 s on a busy computer)
        begun = 80;
        if (inside) return;
        window.clearInterval(me.timer); showing.current = null;
        if (now && on && t >= end && t < end + 1) { now.toggle(); now.seek(me.back); }
      }, 60);
    }, 700);
  }, []);
  useEffect(() => () => { window.clearInterval(showing.current?.timer); window.clearTimeout(showing.current?.timer); }, []);

  useEditorKeys({ directorRunning, exportNow });
  const sceneIndexById = useMemo(() => Object.fromEntries(scenes.map((s, i) => [s.id, i])), [scenes]);
  const { set } = dialogs;
  const commands = useMemo(() => editorCommands({ r, id, kind, nav, player, playing, safe, scene, scenes, idx, timeOf, seek, goScene, pickScene, exportNow, progress,
    setSafe, setBin: set.bin, setChat: set.chat, setConfirmDel: set.del, setKeys: set.keys, setRedoOpen: set.redo, setToolsOpen: set.tools, resetSizes, pane: panes.runPane }),
  [r.canUndo, r.canRedo, safe, playing, scene, scenes, idx, kind, id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (r.project.error) return <div className="page-inner"><div className="banner err">Could not open this video: {r.project.error}. <Link to="/">Back to projects</Link></div></div>;
  if (!p || r.sc.loading) return <div className="page-inner"><div className="row muted"><Spinner /> Opening your video…</div></div>;
  if (!plan)
    return (
      <div className="page-inner">
        <div className="banner warn">This video has no plan yet. <button className="btn sm" onClick={() => post(`/api/projects/${id}/run`, {}).then(progress)}>Process the audio</button></div>
      </div>
    );
  const shown = panes.shown;

  return (
    <div className="ed">
      <h1 className="sr-only">{p.title}</h1>
      <TopBar title={p.title} onRename={(t) => r.patchProject({ title: t })} saving={!!(r.audioSaving || layers.saving)}
        canUndo={r.canUndo} canRedo={r.canRedo} onUndo={r.undo} onRedo={r.redo} shown={shown} onExport={exportNow}
        onToggle={(pane) => pane === "library" ? setLibrary(!shown.library) : pane === "timeline" ? setTimeline(!shown.timeline)
          : pane === "assistant" ? setAssistant(!shown.assistant) : (videoSel ? (setVideoSel(false), setInspector(true)) : setInspector(!shown.inspector))}
        editMenu={<>
          <MenuItem onClick={r.undo} disabled={!r.canUndo} keys="Ctrl+Z">Undo</MenuItem>
          <MenuItem onClick={r.redo} disabled={!r.canRedo} keys="Ctrl+Shift+Z">Redo</MenuItem>
          <MenuItem onClick={() => set.bin(true)}>Add pictures, video or sound…</MenuItem>
          <MenuItem onClick={addText}>Add text at the playhead</MenuItem>
          <MenuItem onClick={() => goScene(-1)} disabled={idx <= 0}>Previous scene</MenuItem>
          <MenuItem onClick={() => goScene(1)} disabled={idx >= scenes.length - 1}>Next scene</MenuItem>
          <MenuItem onClick={() => scene && r.mergeNext(scene.id)} disabled={!scene || idx >= scenes.length - 1}>Merge with next scene</MenuItem>
          <MenuItem onClick={() => set.del(true)} disabled={!scene || scenes.length < 2}>Delete this scene…</MenuItem>
          <MenuItem onClick={() => setSafe(!safe)} checked={safe}>Phone safe area</MenuItem>
          <MenuItem onClick={toggleFocus} keys="Ctrl+Alt+F">Focus on the picture</MenuItem>
          <MenuItem onClick={resetSizes}>Reset panel sizes</MenuItem>
          <MenuItem onClick={() => nav(`/p/${id}/shorts`)}>Make short clips from this video…</MenuItem>
          <MenuItem onClick={() => set.palette(true)} keys="Ctrl+K">Find any command…</MenuItem>
        </>}
        moreMenu={<>
          <MenuItem onClick={() => { setVideoSel(true); setInspector(true); }} checked={videoSel && shown.inspector}>Video settings</MenuItem>
          <MenuItem onClick={() => nav(`/p/${id}/script`)}>Director's script</MenuItem>
          <MenuItem onClick={() => set.ai(true)}>AI tools and checks…</MenuItem>
          <MenuItem onClick={() => set.tools(true)}>All video tools…</MenuItem>
          <MenuItem onClick={() => set.redo(true)}>Direct this video again…</MenuItem>
          <MenuSep />
          <MenuItem onClick={() => set.keys(true)}>Keyboard shortcuts</MenuItem>
        </>} />
      <EditorNotices r={r} sceneIndexById={sceneIndexById} />
      <Requests r={r} sceneIndexById={sceneIndexById} />

      <div className="ed-body">
        <Workbench layoutKey="editor" shown={shown} panes={{
          library: (<LibraryPane tab={tab} onTab={(t) => { setTab(t); if (t === "elements") { setSelectedWord(null); setSel(null); setSelLayer(null); setVideoSel(false); } }}
            query={libQuery} onQuery={setLibQuery} onAddMedia={() => set.bin(true)} onAddText={addText} onAddElement={() => setTab("elements")} onClose={() => setLibrary(false)}>
            <LibraryContent r={r} tab={tab} scriptView={scriptView} setScriptView={setScriptView} query={libQuery} time={time} playing={playing} seek={seek} pickScene={pickScene}
              editingId={editingId} setEditingId={setEditingId} cat={cat} scene={scene} idx={idx} inspector={inspector} media={mediaList.data ?? []}
              onAddToTimeline={addToTimeline} onOpenBin={() => set.bin(true)} onApplied={progress} onShowInspector={showInspector} layers={layers} selectLayer={selectLayer} show={show} playhead={() => showing.current?.back ?? timeStore.t}
              onSounds={(m) => soundList.setData((had) => [...(had ?? []).filter((x) => !m.some((y) => y.id === x.id)), ...m])} />
          </LibraryPane>),
          viewer: (<ViewerPane r={r} scene={scene} player={player} dur={dur} layers={layers} mediaMap={mediaMap} safe={safe} pickScene={pickScene}
            onTime={setTime} onPlaying={setPlaying} onShowInspector={showInspector} />),
          inspector: (<InspectorContent r={r} layers={layers} layerClip={layerClip} mediaMap={mediaMap} media={mediaList.data ?? []} dur={dur} seek={seek} time={time}
            scene={scene} idx={idx} timeOf={timeOf} curWord={curWord} cat={cat} inspector={inspector} onSoundsChanged={() => soundList.refetch()} selectLayer={selectLayer}
            onShowInspector={showInspector} onRepace={(pace, from) => set.repace({ pace, from })} onRedirect={progress}
            onAsk={() => pointAssistant(askRef.current())} onClose={() => setInspector(false)} />),
          timeline: (<TimelinePane r={r} layers={layers} mediaMap={mediaMap} dur={dur} player={player} playing={playing} pickScene={pickScene}
            selectLayer={selectLayer} directorRunning={directorRunning} changedScenes={changedScenes} onShowInspector={showInspector} />),
          assistant: (<AssistantPane r={r} tab={assistantTab} onTab={setAssistantTab} onClose={() => setAssistant(false)} seek={seek} pickScene={pickScene}
            onShowInspector={showInspector} onDirectorRunning={setDirectorRunning} changedScenes={changedScenes} onDirectorChanged={setChangedScenes} />),
        }} />
      </div>

      <EditorDialogs r={r} id={id} kind={kind} title={p.title} scene={scene} dialogs={dialogs} commands={commands}
        onMediaChanged={() => { mediaList.refetch(); soundList.refetch(); }} onAddToTimeline={addToTimeline} onAsk={pointAssistant} />
    </div>
  );
}

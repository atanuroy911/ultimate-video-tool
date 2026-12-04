// The editor's own keys and its command palette's list (W8.6), moved out of the editor page unchanged. The panes' keys (show and hide, Ctrl+L,
// focus) are in shortcuts.ts; the New timeline has its own keys (src/occ/src/shortcuts), so these stand back while it is shown.
import { useEffect, useRef, type Dispatch, type MutableRefObject, type RefObject, type SetStateAction } from "react";
import type { NavigateFunction } from "react-router-dom";
import { post } from "../api";
import { toast } from "../store";
import * as LOps from "../review/layerOps";
import { timeStore } from "../review/timeStore";
import type { Command } from "../review/CommandPalette";
import type { PlayerHandle } from "../review/Preview";
import type { Tool } from "../review/Timeline";
import type { useLayers } from "../review/useLayers";
import type { Review } from "../review/useReview";
import type { LClip, Scene, SceneTime, Word } from "../types";
import type { LibTab } from "./LibraryPane";
import { selection } from "./selection";

export interface EditorKeys {
  r: Review;
  layers: ReturnType<typeof useLayers>;
  directorRunning: boolean;
  newTimeline: boolean;
  layerClip: LClip | null;
  clipboard: MutableRefObject<LClip | null>;
  player: RefObject<PlayerHandle | null>;
  curWord: Word | null;
  scene: Scene | null;
  idx: number;
  seek: (t: number) => void;
  goScene: (d: number) => void;
  exportNow: () => void;
  selectLayer: (clip: string | null) => void;
  setPalette: (open: boolean) => void;
  setTool: Dispatch<SetStateAction<Tool>>;
  setSnap: Dispatch<SetStateAction<boolean>>;
  setShowBrowser: (show: boolean) => void;
  setTab: (t: LibTab) => void;
  setScriptView: (v: "lines" | "captions") => void;
  setEditingId: (id: string | null) => void;
}

/** The editor's keys (the Classic timeline's tools, playback, scenes, words). They read the page through a ref, so they are bound once. */
export function useEditorKeys(now: EditorKeys) {
  const ctx = useRef(now);
  ctx.current = now;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const { r, layers, directorRunning, newTimeline, layerClip, clipboard, player, curWord, scene, idx, seek, goScene, exportNow, selectLayer,
        setPalette, setTool, setSnap, setShowBrowser, setTab, setScriptView, setEditingId } = ctx.current;
      const { sel, selEl } = selection.get();
      const { setSel, setSelEl, setSelLayer, setVideoSel } = selection;
      if (directorRunning) return;                              // the gradient shield owns the timeline until the Director commits or fails
      if (newTimeline) return;                                // the new timeline has its own shortcuts (src/occ/src/shortcuts); one owner per key
      const el = e.target as HTMLElement;
      if (e.defaultPrevented || el?.closest('[role="dialog"], [role="menu"]')) return;
      const mod = e.ctrlKey || e.metaKey;
      const typing = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
      if (mod && e.key.toLowerCase() === "c" && layerClip && !typing) { clipboard.current = layerClip; toast("Copied", "ok", 1200); return; }
      if (mod && e.key.toLowerCase() === "v" && clipboard.current && !typing) {
        e.preventDefault();
        const src = clipboard.current;
        const kind = layers.doc.tracks.find((t) => t.id === src.track)?.kind ?? (src.type === "audio" ? "audio" : "visual");
        const made = LOps.place(layers.doc, { ...src, id: LOps.uid("c"), start: timeStore.t } as any, kind, r.timing.duration || 0, src.track);
        layers.commit(made.doc);
        setSelLayer(made.clip.id);
        return;
      }
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette(true);
        return;
      }
      if (typing) return;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        e.shiftKey ? r.redo() : r.undo();
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        r.redo();
      } else if (mod && e.key === "Enter") {
        e.preventDefault();
        exportNow();
      } else if (mod && e.key.toLowerCase() === "b") {
        e.preventDefault();
        if(selEl) {r.patchElement(selEl.scene,selEl.index,{split:timeStore.t});return;}
        const sp = layerClip ? LOps.split(layers.doc, layerClip.id, timeStore.t) : null;
        if (layerClip) { if (sp) { layers.commit(sp.doc); selectLayer(sp.ids[1]); } }
        else r.audioEdit("split", { t: timeStore.t });
      } else if (mod || e.altKey) return;
      else if (e.key === "Escape") {
        if (layerClip) { setSelLayer(null); return; }
        if (sel) { setSel(null); return; }
        setSelEl(null);
        setVideoSel(true);
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if(selEl) {e.preventDefault();r.patchElement(selEl.scene,selEl.index,{delete:true});setSelEl(null);return;}
        if (layerClip) { e.preventDefault(); layers.commit(LOps.remove(layers.doc, layerClip.id)); setSelLayer(null); return; }
        if (sel && sel.o1 - sel.o0 > 0.03) { e.preventDefault(); r.audioEdit("cut", { start: sel.o0, end: sel.o1 }); setSel(null); }
      } else if (e.key.toLowerCase() === "m" && sel) {
        const muted = !!r.audio?.mutes.some((q) => q.o0 <= sel.o0 + 0.01 && q.o1 >= sel.o1 - 0.01);
        r.audioEdit("mute", { start: sel.o0, end: sel.o1, on: !muted });
      } else if (e.key.toLowerCase() === "v") setTool("select");
      else if (e.key.toLowerCase() === "b" || e.key.toLowerCase() === "c") setTool("blade");
      else if (e.key.toLowerCase() === "n") setSnap((x) => !x);
      else if (e.key === "\\") window.dispatchEvent(new Event("vt-tl-fit"));
      else if (e.key === " ") {
        e.preventDefault();
        player.current?.toggle();
      } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        const kept = r.words.filter((w) => !w.cut);
        const i = kept.findIndex((w) => w.id === curWord?.id);
        const n = kept[Math.max(0, Math.min(kept.length - 1, i + (e.key === "ArrowRight" ? 1 : -1)))];
        if (n) seek(n.start);
      } else if (e.key.toLowerCase() === "j") goScene(-1);
      else if (e.key.toLowerCase() === "k") goScene(1);
      else if (e.key.toLowerCase() === "e" && curWord) {
        e.preventDefault();
        setShowBrowser(true);
        setTab("script"); setScriptView("captions");
        setEditingId(curWord.id);
      } else if (e.key.toLowerCase() === "h" && curWord && scene) {
        const list = scene.caption.highlight_words;
        r.patchScene(scene.id, { caption: { highlight_words: list.includes(curWord.id) ? list.filter((x) => x !== curWord.id) : [...list, curWord.id].slice(-3) } });
      } else if (e.key.toLowerCase() === "r" && scene) {
        r.askClaude("scene", scene.id, "", 1).then(() => toast(`Asked the AI to redo scene ${idx + 1}`, "ok"));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

export interface EditorCommands {
  r: Review;
  id: string;
  kind: string;
  nav: NavigateFunction;
  player: RefObject<PlayerHandle | null>;
  playing: boolean;
  safe: boolean;
  snap: boolean;
  scene: Scene | null;
  scenes: Scene[];
  idx: number;
  timeOf: Map<string, SceneTime>;
  seek: (t: number) => void;
  goScene: (d: number) => void;
  pickScene: (id: string) => void;
  exportNow: () => void;
  progress: () => void;
  setTool: Dispatch<SetStateAction<Tool>>;
  setSnap: Dispatch<SetStateAction<boolean>>;
  setSafe: Dispatch<SetStateAction<boolean>>;
  setBin: (open: boolean) => void;
  setChat: (open: boolean) => void;
  setConfirmDel: (open: boolean) => void;
  setKeys: (open: boolean) => void;
  setRedoOpen: (open: boolean) => void;
  setToolsOpen: (open: boolean) => void;
  resetSizes: () => void;
}

/** Everything the command palette (Ctrl+K) offers in the editor. */
export function editorCommands(x: EditorCommands): Command[] {
  const { r, id, kind, nav, player, playing, safe, snap, scene, scenes, idx, timeOf, seek, goScene, pickScene, exportNow, progress,
    setTool, setSnap, setSafe, setBin, setChat, setConfirmDel, setKeys, setRedoOpen, setToolsOpen, resetSizes } = x;
  const { sel } = selection.get();
  const { setSel } = selection;
    const c: Command[] = [
      { id: "video-tools", title: "Browse all video tools", group: "Tools", run: () => setToolsOpen(true) },
      { id: "export", title: "Export the video", group: "File", keys: "Ctrl+Enter", run: exportNow },
      { id: "projects", title: "Go to all projects", group: "File", run: () => nav("/") },
      { id: "media", title: "Open the media bin", group: "File", run: () => setBin(true) },
      { id: "undo", title: "Undo", group: "Edit", keys: "Ctrl+Z", run: r.undo, enabled: r.canUndo },
      { id: "redo", title: "Redo", group: "Edit", keys: "Ctrl+Shift+Z", run: r.redo, enabled: r.canRedo },
      { id: "safe", title: safe ? "Hide the phone safe area" : "Show the phone safe area", group: "View", run: () => setSafe((s) => !s) },
      { id: "reset", title: "Reset the panel sizes", group: "View", run: () => resetSizes() },
      { id: "blade", title: "Timeline: blade tool", group: "Timeline", keys: "B", run: () => setTool("blade") },
      { id: "selecttool", title: "Timeline: select tool", group: "Timeline", keys: "V", run: () => setTool("select") },
      { id: "snap", title: snap ? "Timeline: turn snapping off" : "Timeline: turn snapping on", group: "Timeline", keys: "N", run: () => setSnap((x) => !x) },
      { id: "splitv", title: "Voice: split at the playhead", group: "Timeline", run: () => r.audioEdit("split", { t: timeStore.t }), enabled: !r.audioSaving },
      { id: "cutv", title: "Voice: cut out the selection", group: "Timeline", keys: "Delete", run: () => sel && r.audioEdit("cut", { start: sel.o0, end: sel.o1 }).then(() => setSel(null)), enabled: !!sel },
      { id: "fit", title: "Timeline: fit the whole video", group: "Timeline", keys: "\\", run: () => window.dispatchEvent(new Event("vt-tl-fit")) },
      { id: "play", title: playing ? "Pause" : "Play", group: "Playback", keys: "Space", run: () => player.current?.toggle() },
      { id: "next", title: "Next scene", group: "Playback", keys: "K", run: () => goScene(1) },
      { id: "prev", title: "Previous scene", group: "Playback", keys: "J", run: () => goScene(-1) },
      { id: "redo_ai", title: "Director: direct this video again…", group: "AI", run: () => setRedoOpen(true) },
      { id: "again", title: "AI: direct the whole video again", group: "AI", run: () => post(`/api/projects/${id}/script/generate?kind=${kind}`).then(progress).catch((e: any) => toast(e.message, "err")) },
        { id: "assistant", title: "AI: plan with Codex or Claude (MCP)", group: "AI", run: () => r.askClaude("full", null, "", 1).then((x) => x && toast("Request queued for your assistant", "ok")) },
      { id: "chat", title: "AI: ask a chat assistant", group: "AI", run: () => setChat(true) },
      { id: "qa", title: "AI: check the frames", group: "AI", run: () => post(`/api/projects/${id}/qa`).then(progress).catch((e: any) => toast(e.message, "err")) },
      { id: "auto", title: "AI: auto-design every scene", group: "AI", run: () => r.replanAuto().then(progress).catch((e: any) => toast(e.message, "err")) },
      { id: "stick", title: "Make it a stick-figure video", group: "Style", run: () => post(`/api/projects/${id}/script/generate?kind=stick`).then(progress).catch((e: any) => toast(e.message, "err")), enabled: kind !== "stick" },
      { id: "pics", title: "Make it a pictures and graphics video", group: "Style", run: () => post(`/api/projects/${id}/script/generate?kind=explainer`).then(progress).catch((e: any) => toast(e.message, "err")), enabled: kind !== "explainer" },
      { id: "emoji", title: "Make it an emoji video", group: "Style", run: () => post(`/api/projects/${id}/script/generate?kind=emoji`).then(progress).catch((e: any) => toast(e.message, "err")), enabled: kind !== "emoji" },
      { id: "keys", title: "Show keyboard shortcuts", group: "Help", run: () => setKeys(true) },
    ];
    if (scene) {
      c.push({ id: "merge", title: "Merge this scene with the next", group: "Scene", run: () => r.mergeNext(scene.id), enabled: idx < scenes.length - 1 });
      c.push({ id: "delete", title: "Delete this scene", group: "Scene", run: () => setConfirmDel(true), enabled: scenes.length > 1 });
    }
    scenes.forEach((s, i) => c.push({ id: `go-${s.id}`, title: `Go to scene ${i + 1}`, group: "Go to", run: () => { pickScene(s.id); const t = timeOf.get(s.id); if (t) seek(t.start); } }));
    return c;
}

// The editor's own keys and its command palette's list (W8.6). The panes' keys (show and hide, Ctrl+K, Ctrl+L, focus) are in shortcuts.ts; the
// timeline has its own (src/occ/src/shortcuts: play, undo, split, delete, nudge…). What is left here is what belongs to the whole editor.
import { useEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from "react";
import type { NavigateFunction } from "react-router-dom";
import { post } from "../api";
import { toast } from "../store";
import { timeStore } from "../review/timeStore";
import type { Command } from "../review/CommandPalette";
import type { PlayerHandle } from "../review/Preview";
import type { Review } from "../review/useReview";
import type { Scene, SceneTime } from "../types";
import { selection } from "./selection";
import type { PaneAction } from "./shortcuts";

/** Escape: let go of a clip or a stretch of the voice, else show the whole video's settings. Ctrl+Enter: export. Keys the timeline or a field
 *  already used (defaultPrevented), and keys typed in a field, a dialog or a menu, are left alone. */
export function useEditorKeys(now: { directorRunning: boolean; exportNow: () => void }) {
  const ctx = useRef(now);
  ctx.current = now;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.defaultPrevented || ctx.current.directorRunning || el?.closest('[role="dialog"], [role="menu"], [role="listbox"]')) return;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) return;
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); ctx.current.exportNow(); return; }
      if (e.key !== "Escape" || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const s = selection.get();
      if (s.selLayer) { selection.setSelLayer(null); return; }
      if (s.sel) { selection.setSel(null); return; }
      selection.setSelEl(null);
      selection.setSelectedWord(null);
      selection.setVideoSel(true);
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
  scene: Scene | null;
  scenes: Scene[];
  idx: number;
  timeOf: Map<string, SceneTime>;
  seek: (t: number) => void;
  goScene: (d: number) => void;
  pickScene: (id: string) => void;
  exportNow: () => void;
  progress: () => void;
  setSafe: Dispatch<SetStateAction<boolean>>;
  setBin: (open: boolean) => void;
  setChat: (open: boolean) => void;
  setConfirmDel: (open: boolean) => void;
  setKeys: (open: boolean) => void;
  setRedoOpen: (open: boolean) => void;
  setToolsOpen: (open: boolean) => void;
  resetSizes: () => void;
  pane?: (a: PaneAction) => void;
  shown?: { library: boolean; inspector: boolean; timeline: boolean; assistant: boolean };
}

/** Everything the command palette (Ctrl+K) offers in the editor. */
export function editorCommands(x: EditorCommands): Command[] {
  const { r, id, kind, nav, player, playing, safe, scene, scenes, idx, timeOf, seek, goScene, pickScene, exportNow, progress,
    setSafe, setBin, setChat, setConfirmDel, setKeys, setRedoOpen, setToolsOpen, resetSizes, pane, shown } = x;
    const c: Command[] = [
      { id: "video-tools", title: "Browse all video tools", group: "Tools", run: () => setToolsOpen(true) },
      { id: "export", title: "Export the video", group: "File", keys: "Ctrl+Enter", run: exportNow },
      { id: "projects", title: "Go to all projects", group: "File", run: () => nav("/") },
      { id: "media", title: "Open the media bin", group: "File", run: () => setBin(true) },
      { id: "undo", title: "Undo", group: "Edit", keys: "Ctrl+Z", run: r.undo, enabled: r.canUndo },
      { id: "redo", title: "Redo", group: "Edit", keys: "Ctrl+Shift+Z", run: r.redo, enabled: r.canRedo },
      { id: "safe", title: safe ? "Hide the phone safe area" : "Show the phone safe area", group: "View", run: () => setSafe((s) => !s) },
      { id: "reset", title: "Reset the panel sizes", group: "View", run: () => resetSizes() },
      ...(pane && shown ? [
        { id: "pane-library", title: shown.library ? "Hide the library" : "Show the library", group: "View", keys: "Ctrl+Shift+B", run: () => pane("library") },
        { id: "pane-inspector", title: shown.inspector ? "Hide the inspector" : "Show the inspector", group: "View", keys: "Ctrl+Alt+I", run: () => pane("inspector") },
        { id: "pane-timeline", title: shown.timeline ? "Hide the timeline" : "Show the timeline", group: "View", keys: "Ctrl+J", run: () => pane("timeline") },
        { id: "pane-assistant", title: shown.assistant ? "Hide the assistant" : "Show the assistant", group: "View", keys: "Ctrl+Alt+B", run: () => pane("assistant") },
        { id: "pane-focus", title: "Focus on the picture (hide the side panes)", group: "View", keys: "Ctrl+Alt+F", run: () => pane("focus") },
        { id: "pane-ask", title: "Type to the assistant", group: "AI", keys: "Ctrl+L", run: () => pane("focus-assistant") },
      ] : []),
      { id: "splitv", title: "Voice: split at the playhead", group: "Timeline", run: () => r.audioEdit("split", { t: timeStore.t }), enabled: !r.audioSaving },
      { id: "play", title: playing ? "Pause" : "Play", group: "Playback", keys: "Space", run: () => player.current?.toggle() },
      { id: "next", title: "Next scene", group: "Playback", run: () => goScene(1) },
      { id: "prev", title: "Previous scene", group: "Playback", run: () => goScene(-1) },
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

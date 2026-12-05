// Which of the editor's panes show (docs/plans/PLAN-WORKBENCH.MD W8.6): library, inspector, timeline and assistant; the picture is always there.
// Small windows give the picture the room (below 1250 px the library and the inspector take turns), the assistant's open or closed is the
// person's own choice and is kept, Focus (Ctrl+Alt+F) hides the side panes and brings back the ones that were open, and the pane keys work
// everywhere in the editor (also while the director works or the new timeline has the keyboard).
import { useCallback, useEffect, useRef, useState } from "react";
import { paneAction, type PaneAction } from "./shortcuts";

export function useEditorPanes({ onPalette, onFocusAssistant }: { onPalette: () => void; onFocusAssistant: () => void }) {
  const [library, libraryState] = useState(() => window.innerWidth >= 1400);      // below 1400 px the preview needs the room; the library opens with Ctrl+Shift+B
  const [inspector, inspectorState] = useState(() => window.innerWidth >= 1250);
  const [timeline, setTimeline] = useState(true);
  const [assistant, setAssistant] = useState(() => {                  // on a laptop the assistant opens when asked (top bar, Ctrl+Alt+B, Ctrl+L), then stays as the person left it
    try { const v = localStorage.getItem("vt.editor.assistant"); if (v != null) return v === "1" && window.innerWidth >= 1180; } catch { /* private window */ }
    return window.innerWidth >= 1680;
  });
  const assistantFirst = useRef(assistant), assistantChosen = useRef(false);   // only the person's own choice is kept, not the first default
  useEffect(() => {
    if (!assistantChosen.current && assistant === assistantFirst.current) return;
    assistantChosen.current = true;
    try { localStorage.setItem("vt.editor.assistant", assistant ? "1" : "0"); } catch { /* not kept */ }
  }, [assistant]);

  const setLibrary = useCallback((show: boolean) => { libraryState(show); if (show && window.innerWidth < 1250) inspectorState(false); }, []);
  const setInspector = useCallback((show: boolean) => { inspectorState(show); if (show && window.innerWidth < 1250) libraryState(false); }, []);
  useEffect(() => {
    const resize = () => {
      if (window.innerWidth < 800) { libraryState(false); inspectorState(false); }
      else if (window.innerWidth < 1250) inspectorState(false);
    };
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  const now = useRef({ library, inspector, assistant });
  now.current = { library, inspector, assistant };
  const kept = useRef<{ library: boolean; inspector: boolean; assistant: boolean } | null>(null);
  const toggleFocus = useCallback(() => {
    if (kept.current) {
      const k = kept.current; kept.current = null;
      libraryState(k.library); inspectorState(k.inspector); setAssistant(k.assistant);
      return;
    }
    kept.current = { ...now.current };
    libraryState(false); inspectorState(false); setAssistant(false);
  }, []);

  const on = useRef({ onPalette, onFocusAssistant });
  on.current = { onPalette, onFocusAssistant };
  // One way to act on a pane, for the keys and for the command palette alike.
  const runPane = useCallback((act: PaneAction) => {
    if (act === "library") setLibrary(!now.current.library);
    else if (act === "inspector") setInspector(!now.current.inspector);
    else if (act === "timeline") setTimeline((t) => !t);
    else if (act === "assistant") setAssistant((a) => !a);
    else if (act === "palette") on.current.onPalette();
    else if (act === "focus") toggleFocus();
    else if (act === "focus-assistant") {
      setAssistant(true);
      on.current.onFocusAssistant();
      setTimeout(() => document.querySelector<HTMLTextAreaElement>(".wb-assistant textarea")?.focus(), 60);
    }
  }, [setLibrary, setInspector, toggleFocus]);
  useEffect(() => {
    const onPaneKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.defaultPrevented || el?.closest('[role="dialog"], [role="menu"]')) return;
      const typing = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
      const act = paneAction(e, typing);
      if (!act) return;
      e.preventDefault();
      runPane(act);
    };
    window.addEventListener("keydown", onPaneKey);
    return () => window.removeEventListener("keydown", onPaneKey);
  }, [runPane]);

  return { shown: { library, inspector, timeline, assistant }, setLibrary, setInspector, setTimeline, setAssistant, toggleFocus, runPane };
}

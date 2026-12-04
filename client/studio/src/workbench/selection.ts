// What is selected in the editor, shared by its panes (docs/plans/PLAN-WORKBENCH.MD W8.6), so a pane reads the selection itself instead of
// being handed ten props. One editor is open at a time: the page resets it when it opens a video.
import { useSyncExternalStore } from "react";

/** A stretch of the voice, in seconds of the finished video. */
export interface Sel { o0: number; o1: number }

export interface Selection {
  /** the scene the inspector shows */
  selected: string | null;
  /** an element of a scene (on the canvas or the timeline) */
  selEl: { scene: string; index: number } | null;
  /** a stick-figure action */
  selAction: { scene: string; index: number } | null;
  /** a clip on a layer track */
  selLayer: string | null;
  /** a caption word */
  selectedWord: string | null;
  /** a stretch of the voice */
  sel: Sel | null;
  /** the whole video's settings */
  videoSel: boolean;
}

const EMPTY: Selection = { selected: null, selEl: null, selAction: null, selLayer: null, selectedWord: null, sel: null, videoSel: false };
let now: Selection = EMPTY;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

type Update<T> = T | ((prev: T) => T);
function setter<K extends keyof Selection>(key: K) {
  return (next: Update<Selection[K]>) => {
    const v = typeof next === "function" ? (next as (p: Selection[K]) => Selection[K])(now[key]) : next;
    if (Object.is(v, now[key])) return;
    now = { ...now, [key]: v };
    emit();
  };
}

export const selection = {
  get: () => now,
  reset: () => { now = EMPTY; emit(); },
  subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
  setSelected: setter("selected"),
  setSelEl: setter("selEl"),
  setSelAction: setter("selAction"),
  setSelLayer: setter("selLayer"),
  setSelectedWord: setter("selectedWord"),
  setSel: setter("sel"),
  setVideoSel: setter("videoSel"),
};

/** The selection and its setters (the setters take a value or an updater, like useState's). */
export function useSelection() {
  const s = useSyncExternalStore(selection.subscribe, selection.get);
  return { ...s, setSelected: selection.setSelected, setSelEl: selection.setSelEl, setSelAction: selection.setSelAction, setSelLayer: selection.setSelLayer,
    setSelectedWord: selection.setSelectedWord, setSel: selection.setSel, setVideoSel: selection.setVideoSel };
}

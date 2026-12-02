// The element HyperFrames' canvas layer has selected, shared with the Design panel in the Inspector (both are HyperFrames parts in our one editor).
// No HyperFrames code here: the canvas layer registers how a change is saved, the panel uses it.
import type { DomEditSelection } from "@hyperframes/studio";
import type { Gesture } from "./gestures.ts";

interface Current { scene: string; index: number; selection: DomEditSelection; commit: (s: DomEditSelection, g: Gesture) => void }
let current: Current | null = null;
const listeners = new Set<() => void>();

export function setCurrent(next: Current | null) {
  current = next;
  listeners.forEach((f) => f());
}
export function currentSelection(scene: string, index: number): DomEditSelection | null {
  return current && current.scene === scene && current.index === index ? current.selection : null;
}
export function onSelection(f: () => void): () => void {
  listeners.add(f);
  return () => { listeners.delete(f); };
}
/** A change made in the panel (position, size, turn), saved the way a hand on the canvas saves it. */
export function sendGesture(s: DomEditSelection, g: Gesture) {
  if (current && current.selection === s) current.commit(s, g);
}

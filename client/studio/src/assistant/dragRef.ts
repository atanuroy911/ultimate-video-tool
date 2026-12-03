/* W13.3: drag a scene row into the Director's or Claude Code's message box to point at it. The row carries its scene id; the box asks Review
   for the full reference (the same as the scene menu's "Ask the assistant about this"), so every way of pointing makes the same pill. */
import type { DragEvent } from "react";

export const SCENE_DRAG = "application/x-vt-scene";

export function dragScene(e: DragEvent, scene: string): void {
  e.dataTransfer.setData(SCENE_DRAG, scene);
  e.dataTransfer.setData("text/plain", `scene ${scene}`);
  e.dataTransfer.effectAllowed = "copy";
}

/** Props for a message box: it shows it takes the drop, and a dropped scene becomes a pill there. */
export function sceneDrop(onOver?: (over: boolean) => void) {
  const has = (e: DragEvent) => Array.from(e.dataTransfer.types).includes(SCENE_DRAG);
  return {
    onDragOver: (e: DragEvent) => { if (!has(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; onOver?.(true); },
    onDragLeave: () => onOver?.(false),
    onDrop: (e: DragEvent) => {
      onOver?.(false);
      const scene = e.dataTransfer.getData(SCENE_DRAG);
      if (!scene) return;
      e.preventDefault();
      window.dispatchEvent(new CustomEvent("vt-ask-scene", { detail: scene }));
    },
  };
}

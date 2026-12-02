// PLAN-ONE-EDITOR E1: HyperFrames' Design panel in our Inspector, for the element of one of our own scenes selected on the picture. It reads the element
// as HyperFrames sees it (the selection HfCanvas holds); what it changes is turned into our element's own fields, saved with the plan like any other
// edit (undo included). A style our element cannot keep is refused with a toast.
import type { DomEditSelection } from "@hyperframes/studio";
import { useEffect, useRef, useState } from "react";
import type { El } from "../types";
import { toast } from "../store";
import { styleToFields } from "./hfStyle.ts";
import { cropSides } from "./HfCanvas";
import HfPanel from "./HfPanel";
import { currentSelection, onSelection, sendGesture } from "./hfShared.ts";

/** Our runtime puts opacity, blur and blend on the box that places the element (vt-keyframes.js X.look), not on the element: the panel shows them from there. */
function shown(sel: DomEditSelection): DomEditSelection {
  const pos = (sel.element as HTMLElement).closest?.(".free-position") as HTMLElement | null;
  if (!pos) return sel;
  const cs = getComputedStyle(pos);
  return { ...sel, computedStyles: { ...sel.computedStyles, opacity: cs.opacity, filter: cs.filter, "mix-blend-mode": cs.mixBlendMode } };
}

/** The panel's X and Y are an offset in the element's own units; where our layout drew it smaller or turned, the picture moves by something else.
 *  Try the offset on the element for a moment and measure how far its centre goes on the picture: that is the move we save. */
function onPicture(el: HTMLElement, dx: number, dy: number): { dx: number; dy: number } {
  const centre = () => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const was = el.style.translate;
  el.style.translate = "none";
  const [x0, y0] = centre();
  el.style.translate = `${dx}px ${dy}px`;
  const [x1, y1] = centre();
  el.style.translate = was;
  return { dx: x1 - x0, dy: y1 - y0 };
}

export default function HfDesign({ scene, index, el, fields, onChange, onAsk }: {
  scene: string; index: number; el: El; fields: Record<string, unknown>; onChange: (next: El) => void;
  /** its "Ask agent about this element": our own Ask AI */
  onAsk: () => void;
}) {
  const [sel, setSel] = useState<DomEditSelection | null>(() => currentSelection(scene, index));
  useEffect(() => onSelection(() => setSel(currentSelection(scene, index))), [scene, index]);
  const live = useRef({ el, onChange, fields });
  live.current = { el, onChange, fields };
  const gesture = (g: Parameters<typeof sendGesture>[1]) => { if (sel) sendGesture(sel, g); };

  const onStyle = (prop: string, value: string) => {
    const { el, onChange, fields } = live.current;
    const box = sel?.element as HTMLElement | undefined;
    if (prop === "clip-path") {                                           // its mask inset is our crop, as on the canvas
      const sides = box ? cropSides(value, box.offsetWidth, box.offsetHeight) : null;
      if (sides) gesture({ kind: "crop", sides }); else toast("Only a straight-edged crop can be kept for this part", "err");
      return;
    }
    const patch = styleToFields(prop, value, el, fields, { fontSize: box ? parseFloat(getComputedStyle(box).fontSize) || 16 : 16 });
    if (!patch) { toast(`This part has no ${prop.replace(/-/g, " ")} setting`, "err"); return; }
    onChange({ ...el, ...patch });
  };

  return (
    <HfPanel selection={sel && shown(sel)} empty="Click this part on the picture to design it." onStyle={onStyle} onAsk={onAsk}
      onMove={(dx, dy) => gesture({ kind: "move", ...(sel?.element.isConnected ? onPicture(sel.element as HTMLElement, dx, dy) : { dx, dy }) })}
      onSize={(next, before) => gesture({ kind: "scale", factor: Math.max(next.width / before.width, next.height / before.height) })}
      onTurn={(degrees) => gesture({ kind: "rotate", degrees })} />
  );
}

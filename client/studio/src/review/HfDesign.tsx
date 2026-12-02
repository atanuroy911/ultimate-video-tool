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
import { MOTION_ID, addAt, removeAt, retime, setAllEases, setArc, setAt, setCurve, setEase, toGsap } from "./hfMotion.ts";
import { sampleMotion, saveMotionPoint } from "./motionMath";
import { timeStore } from "./timeStore";
import type { MotionPoint } from "../types";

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

/** In its animation section: our points always carry all five values and an element has one motion, so adding or removing a property, or a
 *  second effect while there is one, would do nothing. */
const tip = (names: string[]) => names.flatMap((n) => [`[aria-label${n}]`, `[title${n}]`]).join(",");    // its buttons are named by aria-label or tooltip
const MOTION_HIDE = tip(['^="Remove Move"', '="Remove Scale"', '="Remove Rotate"', '="Remove Opacity"', '="Add another animated property to this effect"'])
  + "{display:none!important}"
  + 'div:has(> [aria-label="Auto-rotate along path"]){display:none!important}';                // our elements keep their own turn along a curve
const ADD_HIDE = tip(['="Add a new animation effect to this element"']) + "{display:none!important}";

export default function HfDesign({ scene, index, el, fields, onChange, onAsk, seek }: {
  scene: string; index: number; el: El; fields: Record<string, unknown>; onChange: (next: El) => void;
  /** its "Ask agent about this element": our own Ask AI */
  onAsk: () => void;
  seek?: (t: number) => void;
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

  // its animation section: our motion points as one keyframed tween (hfMotion.ts); every edit is a new list of points, saved like any other edit
  const box = sel?.element as HTMLElement | undefined;
  const view = box?.ownerDocument?.defaultView;
  const frame: [number, number] = [view?.innerWidth || 1080, view?.innerHeight || 1920];
  const points = (el.keyframes ?? []) as MotionPoint[];
  const pose = (t: number) => saveMotionPoint({ ...el, keyframes: [] }, t, t, t)[0];
  // edits can come one after another before the save comes back (its Start, then its Duration): each builds on the last one sent
  const pending = useRef<{ from: MotionPoint[]; now: MotionPoint[] } | null>(null);
  if (pending.current && pending.current.from !== points) pending.current = null;
  const cur = () => pending.current?.now ?? points;
  const motionTo = (next: MotionPoint[]) => { pending.current = { from: points, now: next }; const { el, onChange } = live.current; onChange({ ...el, keyframes: next }); };
  const ours = (id: string) => id === MOTION_ID;
  const atPlayhead = (now: MotionPoint[], prop: string, v: number): MotionPoint[] => {
    if (!Number.isFinite(v)) return now;
    const t = timeStore.t, here = sampleMotion(now, t, pose(t));
    const put = (k: string, value: number) => setAt(now, t, k, value, frame, pose(t));
    if ((prop === "x" || prop === "y") && box) {                          // a move from where it is drawn now, measured on the picture
      const d = onPicture(box, prop === "x" ? v : 0, prop === "y" ? v : 0);
      return prop === "x" ? put("x", (here.x + d.dx / frame[0]) * frame[0]) : put("y", (here.y + d.dy / frame[1]) * frame[1]);
    }
    if ((prop === "width" || prop === "height") && box) {                // a new box size: the size grows by as much
      const own = prop === "width" ? box.offsetWidth : box.offsetHeight;
      return own > 0 && v > 0 ? put("scale", here.scale * (v / own)) : now;
    }
    if (prop === "rotation") return put("rotation", here.rotation + v);  // the field shows 0: the turn is added
    return put(prop, v);
  };
  const motion = {
    gsapAnimations: toGsap(cur(), frame, `[data-hf-id="vt-${scene}-${index}"]`) as any,
    onUpdateKeyframeEase: (id: string, pct: number, ease: string) => { if (ours(id)) motionTo(setEase(cur(), pct, ease)); },
    onSetAllKeyframeEases: (id: string, ease: string) => { if (ours(id)) motionTo(setAllEases(cur(), ease)); },
    onUpdateSegmentEase: (targets: { animationId: string; tweenPercentage: number }[], ease: string) => {
      let next = cur();
      for (const t of targets) if (ours(t.animationId)) next = setEase(next, t.tweenPercentage, ease);
      motionTo(next);
    },
    onRemoveKeyframe: (id: string, pct: number) => { if (ours(id)) motionTo(removeAt(cur(), pct)); },
    onAddKeyframe: (id: string, pct: number, prop: string, value: number | string) => { if (ours(id)) motionTo(addAt(cur(), pct, prop, value, frame, pose(timeStore.t))); },
    onRemoveAllKeyframes: () => motionTo([]),
    onDeleteGsapAnimation: (id: string) => { if (ours(id)) motionTo([]); },
    // its Arc motion: our points' bends (vt-keyframes.js draws them)
    onSetArcPath: (id: string, config: { enabled: boolean; autoRotate?: boolean | number }) => { if (ours(id) && config.autoRotate === undefined) motionTo(setArc(cur(), config.enabled)); },
    onUpdateArcSegment: (id: string, i: number, update: { curviness?: number }) => { if (ours(id)) motionTo(setCurve(cur(), i, update.curviness)); },
    onUpdateGsapMeta: (id: string, meta: { duration?: number; position?: number }) => { if (ours(id)) motionTo(retime(cur(), meta)); },
    // the tween's own values are where it ends: our last point
    onUpdateGsapProperty: (id: string, prop: string, value: number | string) => {
      const now = cur(), last = now[now.length - 1];
      if (ours(id) && last) motionTo(setAt(cur(), last.time, prop, value, frame, pose(last.time)));
    },
    onAddGsapProperty: () => {},                                          // every point carries all five already
    onRemoveGsapProperty: () => {},
    // a new animation at the playhead, by the kind chosen: Animate and From → To a still start and end a second apart (for the person to change),
    // Animate In from invisible to the element as it is, Set Instantly one point
    onAddGsapAnimation: (method: "to" | "from" | "set" | "fromTo") => {
      if (cur().length) return;
      const t = Math.round(timeStore.t * 1000) / 1000, t1 = Math.round((t + 1) * 1000) / 1000;
      if (method === "set") motionTo([{ ...pose(t), time: t }]);
      else if (method === "from") motionTo([{ ...pose(t), time: t, opacity: 0 }, { ...pose(t1), time: t1 }]);
      else motionTo([{ ...pose(t), time: t }, { ...pose(t1), time: t1 }]);
    },
    // its Start, End and Duration: the motion's own span (our element's time on screen stays in the Timing tab)
    onSetAttribute: (name: string, value: string) => {
      const v = Number.parseFloat(value);
      if (name === "start" && Number.isFinite(v)) motionTo(retime(cur(), { position: v }));
      else if (name === "duration" && v > 0) motionTo(retime(cur(), { duration: v }));
    },
    // its Layout fields and their keyframe buttons, once the element moves: what they mean without motion (a move from where it is drawn, a new box size,
    // a turn from the 0 they show), saved as a point at the playhead
    onCommitAnimatedProperty: async (_s: DomEditSelection, prop: string, value: number | string) => motionTo(atPlayhead(cur(), prop, Number(value))),
    onCommitAnimatedProperties: async (_s: DomEditSelection, props: Record<string, number | string>) => {
      let next = cur();
      for (const [k, v] of Object.entries(props)) next = atPlayhead(next, k, Number(v));
      motionTo(next);
    },
    onSeekToTime: (t: number) => seek?.(t),
  };

  return (
    <HfPanel motion={motion} hide={MOTION_HIDE + (points.length ? ADD_HIDE : "")} selection={sel && shown(sel)} empty="Click this part on the picture to design it." onStyle={onStyle} onAsk={onAsk}
      onMove={(dx, dy) => gesture({ kind: "move", ...(sel?.element.isConnected ? onPicture(sel.element as HTMLElement, dx, dy) : { dx, dy }) })}
      onSize={(next, before) => gesture({ kind: "scale", factor: Math.max(next.width / before.width, next.height / before.height) })}
      onTurn={(degrees) => gesture({ kind: "rotate", degrees })} />
  );
}

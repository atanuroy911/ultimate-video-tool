// PLAN-ONE-EDITOR E1: HyperFrames' canvas editing layer (DomEditOverlay from @hyperframes/studio, Apache-2.0) over Video Tool's own preview.
// One editor: the person sees our preview with HyperFrames' handles on it (select, move, resize, rotate, snap guides), nothing else of HyperFrames.
// Its stylesheet carries a global reset, so the layer lives in a shadow root of its own with that stylesheet inside: no style crosses either way.
// What a hand does is handed to our Inspector as an ordinary gesture (sendGesture), which saves it to the element and keeps undo; the layer's own
// temporary styles on the element are put back afterwards, so our runtime alone places it.
import { DomEditOverlay, resolveDomEditSelection, usePlayerStore, type DomEditSelection } from "@hyperframes/studio";
import hfStyles from "@hyperframes/studio/styles.css?inline";
import { useEffect, useRef, useState, type RefObject } from "react";
import { createRoot, type Root } from "react-dom/client";
import { sendGesture } from "./TransformHandles";
import { setCurrent } from "./hfShared.ts";
import type { Gesture } from "./gestures.ts";

export interface Picked { scene: string; index: number }
export interface StartInfo { center: [number, number]; frame: [number, number]; size: [number, number]; fit?: number }

const OPTIONS = { activeCompositionPath: null, isMasterView: true, skipSourceProbe: true, exactTarget: true } as const;

/** The element of our page under a point of the preview (client coordinates), and which scene and element it is. */
function hit(frame: HTMLIFrameElement | null, clientX: number, clientY: number): { el: HTMLElement; pick: Picked } | null {
  const doc = frame?.contentDocument, r = frame?.getBoundingClientRect();
  if (!doc || !r || !frame) return null;
  const k = r.width / (frame.offsetWidth || r.width);                       // the preview is drawn scaled
  const node = doc.elementFromPoint((clientX - r.left) / k, (clientY - r.top) / k) as HTMLElement | null;
  const el = node?.closest?.(".el[data-el]") as HTMLElement | null;
  const scene = el?.closest?.(".scene[data-scene]")?.getAttribute("data-scene");
  return el && scene ? { el, pick: { scene, index: Number(el.getAttribute("data-el")) } } : null;
}

/** HyperFrames finds a selected element again by its id, data-hf-id or a selector; our runtime's elements have none of these, so each one it is
 *  given gets a stable data-hf-id (vt-<scene>-<index>) on the live page. Our runtime never reads it. */
function named(el: HTMLElement, p: Picked): HTMLElement {
  const id = `vt-${p.scene}-${p.index}`;
  if (el.getAttribute("data-hf-id") !== id) el.setAttribute("data-hf-id", id);
  return el;
}

/** What our elements allow: move, resize, turn and crop (each becomes our own gesture, saved to the element's fields). */
function ours(s: DomEditSelection | null): DomEditSelection | null {
  return s && { ...s, capabilities: { ...s.capabilities, canCrop: true, canApplyManualOffset: true, canApplyManualSize: true, canApplyManualRotation: true } };
}

/** HyperFrames' crop, `inset(top right bottom left [round r])` in pixels of the element's own box, as our crop: fractions of that box. "" or none: no crop. */
export function cropSides(value: string, width: number, height: number): [number, number, number, number] | null {
  const v = value.trim();
  if (!v || v === "none") return [0, 0, 0, 0];
  const m = /^inset\(([^)]*?)(?:\s+round\s+[^)]*)?\)$/.exec(v);
  if (!m || !width || !height) return null;
  const px = m[1].trim().split(/\s+/).map((t) => (t.endsWith("%") ? NaN : parseFloat(t)));
  if (px.some((n) => !Number.isFinite(n)) || px.length < 1 || px.length > 4) return null;
  const [t, r = t, b = t, l = r] = px;                                    // CSS shorthand: 1 to 4 values
  return [t / height, r / width, b / height, l / width];
}

/** Our runtime cuts an element's crop on the shape around it, in % (vt-keyframes.js X.look); HyperFrames reads the crop from the element itself, in px.
 *  The shape and the element are the same box, so the same cut moved onto the element looks the same, and HyperFrames' crop handles start from it.
 *  The page is built again from the plan after any save, which puts it back where our runtime keeps it. */
function liftCrop(el: HTMLElement) {
  const shape = el.parentElement;
  if (!shape?.classList.contains("free-shape") || !shape.style.clipPath || el.style.clipPath) return;
  const m = /^inset\(([^)]*?)(?:\s+round\s+([\d.]+)%)?\)$/.exec(shape.style.clipPath.trim());
  const w = el.offsetWidth, h = el.offsetHeight;
  if (!m || !w || !h) return;
  const given = m[1].trim().split(/\s+/).map(parseFloat);               // the browser may shorten it (CSS shorthand: 1 to 4 values)
  if (given.length < 1 || given.length > 4 || given.some((n) => !Number.isFinite(n))) return;
  const [t, r = t, b = t, l = r] = given, pct = [t, r, b, l];
  const px = pct.map((n, i) => ((n / 100) * (i % 2 ? w : h)).toFixed(2) + "px").join(" ");
  const round = m[2] ? ` round ${((parseFloat(m[2]) / 100) * Math.min(w, h)).toFixed(2)}px` : "";
  el.style.clipPath = `inset(${px}${round})`;
  shape.style.clipPath = "";
  shape.dataset.lifted = el.style.clipPath;
}

/** The lifted crop lives only in the element's own style, which an entrance ("clearProps") or a cancelled gesture may put back as it was: then the
 *  crop is on neither, so put it back. A crop taken off with the handles is "none", not empty, and stays off. */
function keepCrop(el: HTMLElement) {
  const lifted = el.parentElement?.dataset.lifted;
  if (lifted && !el.style.clipPath) el.style.clipPath = lifted;
}

/** The centre of an element on our page, in the page's own pixels (the picture's), as drawn: every transform around it counted. */
function centreOf(el: Element): [number, number] {
  const r = el.getBoundingClientRect();
  return [r.left + r.width / 2, r.top + r.height / 2];
}

function elementOf(frame: HTMLIFrameElement | null, p: Picked | null): HTMLElement | null {
  if (!p) return null;
  const doc = frame?.contentDocument;
  return (doc?.querySelector(`.scene[data-scene="${CSS.escape(p.scene)}"] .el[data-el="${p.index}"]`) as HTMLElement | null) ?? null;
}

export default function HfCanvas({ frame, selected, onPick, onMiss, start, revision }: {
  frame: RefObject<HTMLIFrameElement | null>; selected: Picked | null; onPick: (p: Picked | null) => void;
  /** a click on something that is not a plain element (a story item, a layer): our runtime's own pick decides */
  onMiss: (clientX: number, clientY: number) => void;
  start: () => StartInfo | null; revision: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const root = useRef<Root | null>(null);
  const [selection, setSelection] = useState<DomEditSelection | null>(null);
  const [hover, setHover] = useState<DomEditSelection | null>(null);
  const [rebuilt, setRebuilt] = useState(0);
  const base = useRef<[number, number] | null>(null);
  const saved = useRef<{ el: HTMLElement; style: string | null; centre: [number, number] } | null>(null);

  useEffect(() => {                                                       // the shadow root with HyperFrames' own stylesheet
    const h = host.current;
    if (!h) return;
    const shadow = h.shadowRoot ?? h.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    // its off-canvas markers point at our runtime's own transition layers (a wipe parked outside the picture), never at something to edit
    style.textContent = hfStyles + '\n:host{all:initial}\n[aria-label^="Select off-canvas"]{display:none!important}';
    const mount = document.createElement("div");
    mount.style.cssText = "position:absolute;inset:0";
    shadow.replaceChildren(style, mount);
    root.current = createRoot(mount);
    // HyperFrames measures its boxes only once its player says the preview has started; here our preview is the player, and it has
    usePlayerStore.getState().markPreviewBooted();
    // HyperFrames labels its canvas layer without a role, which screen readers ignore (axe: aria-prohibited-attr); it is a group
    const roles = new MutationObserver(() => mount.querySelectorAll("[aria-label]:not([role])").forEach((e) => { if (e.tagName === "DIV") e.setAttribute("role", "group"); }));
    roles.observe(mount, { childList: true, subtree: true });
    return () => { roles.disconnect(); const r = root.current; root.current = null; setTimeout(() => r?.unmount(), 0); };
  }, []);

  useEffect(() => {                                                       // the selected element as HyperFrames sees it
    let live = true;
    const el = elementOf(frame.current, selected);
    if (!el) { setSelection(null); return; }
    liftCrop(el);
    base.current = el.offsetWidth && el.offsetHeight ? [el.offsetWidth, el.offsetHeight] : null;   // its own box before a resize
    resolveDomEditSelection(named(el, selected!), OPTIONS).then((s) => { if (live) setSelection(ours(s)); });
    return () => { live = false; };
  }, [selected?.scene, selected?.index, revision, rebuilt]); // eslint-disable-line react-hooks/exhaustive-deps

  const commitRef = useRef<(s: DomEditSelection, g: Gesture) => void>(() => {});
  useEffect(() => {                                                       // the Design panel in the Inspector works on the same selection
    setCurrent(selection && selected ? { scene: selected.scene, index: selected.index, selection, commit: (s, g) => commitRef.current(s, g) } : null);
  }, [selection]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => setCurrent(null), []);

  useEffect(() => {                                                       // the page was built again after a save: the same element, new node
    if (!selection) return;
    const t = window.setInterval(() => { if (!selection.element.isConnected) setRebuilt((n) => n + 1); }, 250);
    const el = selection.element as HTMLElement, crop = new MutationObserver(() => keepCrop(el));      // at once, before the next picture is painted
    crop.observe(el, { attributes: true, attributeFilter: ["style"] });
    keepCrop(el);
    return () => { window.clearInterval(t); crop.disconnect(); };
  }, [selection]);

  const keep = (el: HTMLElement) => { if (!saved.current || saved.current.el !== el) saved.current = { el, style: el.getAttribute("style"), centre: centreOf(el) }; };
  /** How far a drag moved the element on the picture. HyperFrames gives its offset in the element's own units: where our layout drew the element
   *  smaller (fitted beside others), or turned, those are not the picture's pixels; what the eye saw move is. */
  const moved = (el: Element, offset: { x: number; y: number }) => {
    const s = saved.current;
    if (!s || s.el !== el || !el.isConnected) return { dx: offset.x, dy: offset.y };
    const [x1, y1] = centreOf(el);
    return { dx: x1 - s.centre[0], dy: y1 - s.centre[1] };
  };
  const restore = () => {                                                 // the layer's temporary styles go; our runtime places the element again
    const s = saved.current;
    saved.current = null;
    if (!s) return;
    if (s.style == null) s.el.removeAttribute("style"); else s.el.setAttribute("style", s.style);
  };
  const commit = (sel: DomEditSelection, g: Gesture) => {
    const el = (sel.element.closest?.(".el[data-el]") as HTMLElement | null) ?? sel.element;
    const scene = el.closest?.(".scene[data-scene]")?.getAttribute("data-scene");
    const s = start();
    restore();
    if (!scene || !s) return;
    const at = { scene, index: Number(el.getAttribute("data-el")), center: s.center, frame: s.frame, size: s.size, fit: s.fit };
    sendGesture({ ...at, phase: "start" });
    sendGesture({ ...at, phase: "end", gesture: g });
  };
  commitRef.current = commit;

  useEffect(() => {
    root.current?.render(
      <DomEditOverlay
        iframeRef={frame}
        activeCompositionPath={null}
        selection={selection}
        hoverSelection={hover}
        allowCanvasMovement
        onCanvasMouseDown={(e) => { const h = hit(frame.current, e.clientX, e.clientY); if (h) onPick(h.pick); else onMiss(e.clientX, e.clientY); }}
        onCanvasPointerMove={async (e) => {
          const h = hit(frame.current, e.clientX, e.clientY);
          const s = h && !(selected && h.pick.scene === selected.scene && h.pick.index === selected.index) ? ours(await resolveDomEditSelection(named(h.el, h.pick), OPTIONS)) : null;
          setHover(s);
          return s;
        }}
        onCanvasPointerLeave={() => setHover(null)}
        onSelectionChange={(s) => {
          const el = s.element.closest?.(".el[data-el]") as HTMLElement | null;
          const scene = el?.closest?.(".scene[data-scene]")?.getAttribute("data-scene");
          if (el && scene) onPick({ scene, index: Number(el.getAttribute("data-el")) });
        }}
        onBlockedMove={() => {}}
        onManualDragStart={() => { if (selection) keep(selection.element); }}
        onPathOffsetCommit={(s, next) => commit(s, { kind: "move", ...moved(s.element, next) })}
        onGroupPathOffsetCommit={() => {}}
        onBoxSizeCommit={(s, next) => {                                      // its size is the element's own box (no transform), as offsetWidth/Height
          const [w0, h0] = base.current ?? [s.boundingBox.width || 1, s.boundingBox.height || 1];
          commit(s, { kind: "scale", factor: Math.max(next.width / w0, next.height / h0) });
        }}
        onRotationCommit={(s, next) => commit(s, { kind: "rotate", degrees: next.angle })}
        onStyleCommit={(prop, value) => {                                    // the crop handles and their presets; other styles come from the Design panel
          if (prop !== "clip-path" || !selection) return;
          const el = selection.element as HTMLElement;
          const sides = cropSides(value, el.offsetWidth, el.offsetHeight);
          if (sides) commit(selection, { kind: "crop", sides });
        }}
      />,
    );
  });

  return <div ref={host} className="hf-canvas" style={{ position: "absolute", inset: 0 }} />;
}

// PLAN-ONE-EDITOR E1: HyperFrames' canvas handles on a scene made of HTML (a code-native shot), in our own shot editor.
// The shot itself runs sandboxed with no access to us; while it is paused the editor shows a still copy of it (vt-shot-bridge.js "shot-snapshot") in a
// frame where nothing can run, and HyperFrames' layer measures and moves that copy. A hand's move, resize or turn becomes a shot override (shotEdit.ts),
// saved next to the shot's code like the editor's own handles did; the copy is then taken again from the live shot.
import { DomEditOverlay, resolveDomEditSelection, usePlayerStore, type DomEditSelection } from "@hyperframes/studio";
import hfStyles from "@hyperframes/studio/styles.css?inline";
import { useEffect, useRef, useState, type RefObject } from "react";
import { createRoot, type Root } from "react-dom/client";

/** A shot keeps no crop (its overrides: position, scale, turn, styles, text), so HyperFrames' crop edges are not offered here. */
export type ShotChange = { kind: "move"; dx: number; dy: number } | { kind: "scale"; factor: number } | { kind: "rotate"; degrees: number };

const OPTIONS = { activeCompositionPath: null, isMasterView: true, skipSourceProbe: true, exactTarget: true } as const;
const ours = (s: DomEditSelection | null): DomEditSelection | null =>
  s && { ...s, selector: `[data-hf-id="${s.element.getAttribute("data-hf-id")}"]`, selectorIndex: 0,        // its id is its whole name (HfCanvas.tsx)
    capabilities: { ...s.capabilities, canCrop: false, canApplyManualOffset: true, canApplyManualSize: true, canApplyManualRotation: true } };

/** The shot element under a point (client coordinates) of the still copy. */
function hit(frame: HTMLIFrameElement | null, x: number, y: number): HTMLElement | null {
  const doc = frame?.contentDocument, r = frame?.getBoundingClientRect();
  if (!doc || !r || !frame) return null;
  const k = r.width / (frame.offsetWidth || r.width);
  const node = doc.elementFromPoint((x - r.left) / k, (y - r.top) / k) as HTMLElement | null;
  return (node?.closest?.("[data-vt-id]") as HTMLElement | null) ?? null;
}
const idOf = (el: Element | null | undefined) => el?.closest?.("[data-vt-id]")?.getAttribute("data-vt-id") ?? null;
/** The element's own turn as drawn: its `rotate` plus its transform's rotation (degrees). */
function angleOf(el: HTMLElement): number {
  const cs = el.ownerDocument.defaultView?.getComputedStyle(el);
  if (!cs) return 0;
  const own = cs.rotate && cs.rotate !== "none" ? parseFloat(cs.rotate.split(/\s+/).pop() ?? "0") || 0 : 0;
  const m = /matrix(?:3d)?\(([^)]*)\)/.exec(cs.transform);
  const v = m ? m[1].split(",").map(Number) : null;
  return own + (v ? (Math.atan2(v[1], v[0]) * 180) / Math.PI : 0);
}
function named(el: HTMLElement): HTMLElement { const id = el.getAttribute("data-vt-id"); if (id && el.getAttribute("data-hf-id") !== id) el.setAttribute("data-hf-id", id); return el; }

export default function HfShotCanvas({ frame, selected, onPick, onChange, revision, onSelection }: {
  frame: RefObject<HTMLIFrameElement | null>; selected: string | null; onPick: (id: string | null) => void;
  onChange: (id: string, change: ShotChange) => void; revision: string;
  /** the selection as HyperFrames sees it, for its Design panel in the shot's settings */
  onSelection?: (s: DomEditSelection | null) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const root = useRef<Root | null>(null);
  const [selection, setSelection] = useState<DomEditSelection | null>(null);
  const [hover, setHover] = useState<DomEditSelection | null>(null);
  const [rebuilt, setRebuilt] = useState(0);
  const base = useRef<[number, number] | null>(null);
  const turn0 = useRef(0);                                                // the element's own angle before a turn

  useEffect(() => {
    const h = host.current;
    if (!h) return;
    const shadow = h.shadowRoot ?? h.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = hfStyles + '\n:host{all:initial}\n[aria-label^="Select off-canvas"]{display:none!important}';
    const mount = document.createElement("div");
    mount.style.cssText = "position:absolute;inset:0";
    shadow.replaceChildren(style, mount);
    root.current = createRoot(mount);
    usePlayerStore.getState().markPreviewBooted();
    return () => { const r = root.current; root.current = null; setTimeout(() => r?.unmount(), 0); };
  }, []);

  const find = () => (selected ? frame.current?.contentDocument?.querySelector(`[data-vt-id="${CSS.escape(selected)}"]`) as HTMLElement | null | undefined : null) ?? null;
  const looked = useRef<HTMLElement | null>(null);                        // the node the selection was last made from (null: it was not in the copy)
  useEffect(() => {                                                       // the selected element in the current copy
    let live = true;
    const el = find();
    looked.current = el;
    if (!el) { setSelection(null); return; }
    base.current = el.offsetWidth && el.offsetHeight ? [el.offsetWidth, el.offsetHeight] : null;
    turn0.current = angleOf(el);
    resolveDomEditSelection(named(el), OPTIONS).then((s) => { if (live) setSelection(ours(s)); });
    return () => { live = false; };
  }, [selected, revision, rebuilt]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {                                                       // a new copy was loaded: the same element, a new node
    if (!selected) return;                                                // on a slow computer it takes seconds to come: look until it is there
    const t = window.setInterval(() => { const el = find(); if (el && el !== looked.current) setRebuilt((n) => n + 1); }, 200);
    return () => window.clearInterval(t);
  }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { onSelection?.(selection); }, [selection]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onSelection?.(null), []); // eslint-disable-line react-hooks/exhaustive-deps

  const send = (s: DomEditSelection, c: ShotChange) => { const id = idOf(s.element); if (id) onChange(id, c); };

  useEffect(() => {
    root.current?.render(
      <DomEditOverlay
        iframeRef={frame}
        activeCompositionPath={null}
        selection={selection}
        hoverSelection={hover}
        allowCanvasMovement
        onCanvasMouseDown={(e) => onPick(idOf(hit(frame.current, e.clientX, e.clientY)))}
        onCanvasPointerMove={async (e) => {
          const el = hit(frame.current, e.clientX, e.clientY);
          const s = el && idOf(el) !== selected ? ours(await resolveDomEditSelection(named(el), OPTIONS)) : null;
          setHover(s);
          return s;
        }}
        onCanvasPointerLeave={() => setHover(null)}
        onSelectionChange={(s) => onPick(idOf(s.element))}
        onBlockedMove={() => {}}
        onManualDragStart={() => {}}
        onPathOffsetCommit={(s, next) => send(s, { kind: "move", dx: next.x, dy: next.y })}
        onGroupPathOffsetCommit={() => {}}
        onBoxSizeCommit={(s, next) => {
          const [w0, h0] = base.current ?? [s.boundingBox.width || 1, s.boundingBox.height || 1];
          send(s, { kind: "scale", factor: Math.max(next.width / w0, next.height / h0) });
        }}
        onRotationCommit={(s) => send(s, { kind: "rotate", degrees: angleOf(s.element as HTMLElement) - turn0.current })}   // it has drawn the new turn by now
      />,
    );
  });

  return <div ref={host} className="hf-canvas" style={{ position: "absolute", inset: 0 }} />;
}

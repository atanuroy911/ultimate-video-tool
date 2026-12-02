// PLAN-ONE-EDITOR E1: HyperFrames' Design panel (PropertyPanel from @hyperframes/studio, Apache-2.0) in our Inspector, for the element selected on the
// picture. It reads the element as HyperFrames sees it (the selection HfCanvas holds); what it changes is turned into our element's own fields, saved
// with the plan like any other edit (undo included). A style our element has no field for is shown back as it was, and the panel says so in a toast.
import { PropertyPanel, type DomEditSelection } from "@hyperframes/studio";
import hfStyles from "@hyperframes/studio/styles.css?inline";
import { useEffect, useRef, useState, type Context } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { El } from "../types";
import { toast } from "../store";
import { styleToFields } from "./hfStyle.ts";
import { cropSides } from "./HfCanvas";
import { currentSelection, onSelection, sendGesture } from "./hfShared.ts";

/** HyperFrames keeps its React contexts in one registry on the page (so they survive hot reloads); the Design panel needs its studio shell context,
 *  which the package does not export a provider for. We are that shell: our toast, no project files, nothing to render or wait for. */
function studioContext(name: string): Context<any> {
  const ctx = (globalThis as any).__hfStudioContexts?.get(name) as Context<any> | undefined;
  if (!ctx) throw new Error(`HyperFrames context ${name} is missing`);
  return ctx;
}
function hostShell() {
  const noop = () => {};
  return {
    projectId: "video-tool", activeCompPath: null, setActiveCompPath: noop,
    showToast: (message: string, tone?: string) => toast(message, tone === "error" ? "err" : undefined),
    previewIframeRef: { current: null }, editHistory: null, writeBlockedReason: null, handleUndo: noop, handleRedo: noop,
    renderQueue: null, compositionDimensions: null, waitForPendingDomEditSaves: async () => {}, handlePreviewIframeRef: noop,
  };
}

/** Our font and our page around it; its own header (element tag, copy, clear) says nothing a person here needs. */
const HOST_CSS = ":host{all:initial;display:block;font-family:var(--font, system-ui, sans-serif);color:var(--text)}"
  + "div:has(> [data-flat-header-icon]){display:none!important}";

/** Our runtime puts opacity, blur and blend on the box that places the element (vt-keyframes.js X.look), not on the element: the panel shows them from there. */
function shown(sel: DomEditSelection): DomEditSelection {
  const pos = (sel.element as HTMLElement).closest?.(".free-position") as HTMLElement | null;
  if (!pos) return sel;
  const cs = getComputedStyle(pos);
  return { ...sel, computedStyles: { ...sel.computedStyles, opacity: cs.opacity, filter: cs.filter, "mix-blend-mode": cs.mixBlendMode } };
}

export default function HfDesign({ scene, index, el, fields, onChange, onAsk }: {
  scene: string; index: number; el: El; fields: Record<string, unknown>; onChange: (next: El) => void;
  /** its "Ask agent about this element": our own Ask AI */
  onAsk: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const root = useRef<Root | null>(null);
  const [sel, setSel] = useState<DomEditSelection | null>(() => currentSelection(scene, index));
  useEffect(() => onSelection(() => setSel(currentSelection(scene, index))), [scene, index]);

  useEffect(() => {
    const h = host.current;
    if (!h) return;
    const shadow = h.shadowRoot ?? h.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = hfStyles + "\n" + HOST_CSS;
    const mount = document.createElement("div");
    shadow.replaceChildren(style, mount);
    root.current = createRoot(mount);
    return () => { const r = root.current; root.current = null; setTimeout(() => r?.unmount(), 0); };
  }, []);

  const live = useRef({ el, onChange, fields });
  live.current = { el, onChange, fields };
  const setStyle = (prop: string, value: string) => {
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
  const gesture = (g: Parameters<typeof sendGesture>[1]) => { if (sel) sendGesture(sel, g); };
  const noop = () => {};
  const shell = useRef(hostShell());

  useEffect(() => {
    const Shell = studioContext("StudioShellContext");
    root.current?.render(
      sel ? (<Shell value={shell.current}>
        <PropertyPanel
          projectId="video-tool" projectDir={null} assets={[]} element={shown(sel)} copiedAgentPrompt={false}
          onClearSelection={noop}
          onSetStyle={setStyle}
          onSetAttribute={noop} onSetAttributeLive={noop} onSetAttributeQuiet={noop} onSetHtmlAttribute={noop}
          onSetAttributeBatch={async () => false}
          onSetManualOffset={(_s, next) => gesture({ kind: "move", dx: next.x, dy: next.y })}
          onSetManualSize={(s, next) => { const w0 = (s.element as HTMLElement).offsetWidth || 1, h0 = (s.element as HTMLElement).offsetHeight || 1; gesture({ kind: "scale", factor: Math.max(next.width / w0, next.height / h0) }); }}
          onSetManualRotation={(_s, next) => gesture({ kind: "rotate", degrees: next.angle - (live.current.el.rotation ?? 0) })}
          onSetText={noop} onSetTextFieldStyle={noop} onAddTextField={() => null} onRemoveTextField={noop}
          onAskAgent={onAsk}
          previewIframeRef={undefined}
        /></Shell>
      ) :<div style={{ padding: 12, font: "13px system-ui", color: "#667" }}>Click this part on the picture to design it.</div>,
    );
  });

  return <div ref={host} className="hf-design" />;
}

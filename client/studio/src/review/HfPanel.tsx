// PLAN-ONE-EDITOR E1: HyperFrames' Design panel (PropertyPanel from @hyperframes/studio, Apache-2.0) as a part of our editor, for one selected element.
// Used for the elements of our own scenes (HfDesign) and for the parts of a scene made of HTML (the shot editor). The caller says what a style,
// a move, a size or a turn means for its element; the panel itself only shows and asks.
import { PropertyPanel, type DomEditSelection } from "@hyperframes/studio";
import hfStyles from "@hyperframes/studio/styles.css?inline";
import { useEffect, useRef, useState, type ComponentProps, type Context } from "react";
import { createRoot, type Root } from "react-dom/client";
import { toast } from "../store";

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
  + "div:has(> [data-flat-header-icon]){display:none!important}"
  // where the caller keeps text elsewhere (our own elements: the Content tab), its text box and "Add text field" would do nothing
  + ":host(.no-text) div:has(> textarea),:host(.no-text) div:has(> div > textarea) > button{display:none!important}";

export interface PanelActions {
  onStyle: (prop: string, value: string) => void;
  onMove?: (dx: number, dy: number) => void;
  /** the new size of the element's own box (no transform), with that box before */
  onSize?: (next: { width: number; height: number }, before: { width: number; height: number }) => void;
  onTurn?: (degrees: number) => void;
  /** its text box: the element's new text */
  onText?: (text: string) => void;
  onAsk?: () => void;
  /** HyperFrames' animation section: the element's motion as tweens, and what its edits mean (hfMotion.ts for our elements) */
  motion?: Partial<ComponentProps<typeof PropertyPanel>>;
  /** more of the panel to leave out for this caller (CSS inside its shadow root) */
  hide?: string;
}

export default function HfPanel({ selection, empty, ...act }: PanelActions & { selection: DomEditSelection | null; empty: string }) {
  const host = useRef<HTMLDivElement>(null);
  const root = useRef<Root | null>(null);
  const shell = useRef(hostShell());
  const live = useRef(act);
  live.current = act;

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

  // Some changes draw the picture anew, and for a moment there is no element to show. The panel waits that moment out: taken away and put back, it
  // came back with another section open than the one the person was working in.
  const shown = useRef(false);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (selection) { setGone(false); return; }
    const timer = setTimeout(() => setGone(true), 4000);
    return () => clearTimeout(timer);
  }, [!selection]);

  useEffect(() => {
    if (!selection && !gone && shown.current) return;
    shown.current = !!selection;
    const Shell = studioContext("StudioShellContext");
    const noop = () => {};
    root.current?.render(
      selection ? (<Shell value={shell.current}>{act.hide && <style>{act.hide}</style>}
        <PropertyPanel
          projectId="video-tool" projectDir={null} assets={[]} element={selection} copiedAgentPrompt={false}
          onClearSelection={noop}
          onSetStyle={(p, v) => live.current.onStyle(p, v)}
          onSetAttribute={noop} onSetAttributeLive={noop} onSetAttributeQuiet={noop} onSetHtmlAttribute={noop}
          onSetAttributeBatch={async () => false}
          onSetManualOffset={(_s, next) => live.current.onMove?.(next.x, next.y)}
          onSetManualSize={(s, next) => live.current.onSize?.(next, { width: (s.element as HTMLElement).offsetWidth || 1, height: (s.element as HTMLElement).offsetHeight || 1 })}
          onSetManualRotation={(_s, next) => live.current.onTurn?.(next.angle)}
          onSetText={(v) => live.current.onText?.(v)} onSetTextFieldStyle={noop} onAddTextField={() => null} onRemoveTextField={noop}
          onAskAgent={() => live.current.onAsk?.()}
          previewIframeRef={undefined}
          {...(act.motion ?? {})}
        /></Shell>
      ) : <div style={{ padding: 12, font: "13px system-ui", color: "var(--text-muted)" }}>{empty}</div>,
    );
  });

  return <div ref={host} className={act.onText ? "hf-design" : "hf-design no-text"} />;
}

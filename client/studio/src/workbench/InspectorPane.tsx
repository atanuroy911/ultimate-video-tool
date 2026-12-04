// The Inspector pane (docs/plans/PLAN-WORKBENCH.MD W8.4): a header that names what is selected, with "Ask the assistant about this" and close,
// and under it what the page gives for that selection: Video settings when nothing is selected, a scene, an element or layer, a caption, a voice range.
import type { ReactNode } from "react";
import { MessageSquare, X } from "lucide-react";

export type InspectorKind = "video" | "scene" | "layer" | "caption" | "voice";
const NAME: Record<InspectorKind, string> = { video: "Video settings", scene: "Scene", layer: "Clip", caption: "Caption", voice: "Voice" };

export default function InspectorPane({ kind, title, detail, onAsk, onClose, children }: { kind: InspectorKind; title?: string; detail?: string; onAsk?: () => void; onClose: () => void; children: ReactNode }) {
  return (
    <aside className="ed-right wb-inspector" aria-label="Inspector" data-kind={kind}>
      <div className="wb-pane-heading">
        <h2 className="grow wb-inspector-title">{title ?? NAME[kind]}{detail && <span className="wb-inspector-detail"> · {detail}</span>}</h2>
        {onAsk && <button type="button" className="btn ghost icon sm" aria-label="Ask the assistant about this" title="Ask the assistant about this (Ctrl+L)" onClick={onAsk}><MessageSquare size={15} /></button>}
        <button type="button" className="btn ghost icon sm" aria-label="Close the inspector" onClick={onClose}><X size={16} /></button>
      </div>
      <div className="wb-inspector-body">
        {kind === "video" && <p className="wb-inspector-hint">Click anything in the picture or on the timeline to change it.</p>}
        {children}
      </div>
    </aside>
  );
}

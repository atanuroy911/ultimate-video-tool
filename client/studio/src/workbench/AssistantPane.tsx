// The Assistant pane (W8.6): the Director (always here; it keeps its conversation and its job alive while Claude Code is shown) and Claude Code
// (in the desktop app). Links in their answers select scenes, elements and times in the editor.
import { lazy, Suspense, useState } from "react";
import { X } from "lucide-react";
import { Spinner } from "../ui";
import type { DirectorState, Review } from "../review/useReview";
import { useSelection } from "./selection";

const DirectorChat = lazy(() => import("../occ/bridge/DirectorChat"));
const AgentChat = lazy(() => import("../assistant/AgentChat"));

export type AssistantTab = "director" | "claude";

export default function AssistantPane({ r, tab, onTab, onClose, seek, pickScene, onShowInspector, onDirectorRunning, changedScenes, onDirectorChanged }: {
  r: Review; tab: AssistantTab; onTab: (t: AssistantTab) => void; onClose: () => void; seek: (t: number) => void; pickScene: (id: string) => void;
  onShowInspector: () => void; onDirectorRunning: (running: boolean) => void; changedScenes: string[]; onDirectorChanged: (scenes: string[]) => void;
}) {
  const p = r.project.data!;
  const id = p.id;
  const { setSelEl } = useSelection();
  const [removedScenes, setRemovedScenes] = useState<string[]>([]);
  const desktop = !!(window as any).vtDesktop?.agents;
  if (!desktop && tab === "claude") tab = "director";
  const opening = (what: string) => <div className="row muted" style={{ padding: 12 }}><Spinner /> {what}</div>;
  return (
    <div className="wb-assistant-body" role="region" aria-label="Assistant">
      <div className="wb-pane-heading">
        {desktop ? (                                                  /* W10.1: who you talk to; Claude Code runs only in the desktop app, so a browser shows the Director alone */
          <div className="wb-assistant-tabs" role="tablist" aria-label="Who to talk to">
            <button role="tab" aria-selected={tab === "director"} className={tab === "director" ? "on" : ""} onClick={() => onTab("director")}>Director</button>
            <button role="tab" aria-selected={tab === "claude"} className={tab === "claude" ? "on" : ""} onClick={() => onTab("claude")}>Claude Code</button>
          </div>) : <h2 className="wb-assistant-title">Director</h2>}
        <span className="grow" />
        <button className="btn ghost icon sm" aria-label="Close the assistant" onClick={onClose}><X size={16} /></button>
      </div>
      <div className="wb-assistant-scroll">
        {tab === "claude" && <Suspense fallback={opening("Opening…")}>
          <AgentChat projectId={id} title={p.title || id} onChanged={r.reloadAll} onLink={(l) => {
            if (l.kind === "time") seek(l.t);
            else if (l.kind === "range") seek(l.from);
            else if (l.kind === "scene") { pickScene(l.scene); const s = r.timing.scenes.find((x) => x.id === l.scene); if (s) seek(s.start); }
            else { pickScene(l.scene); setSelEl({ scene: l.scene, index: l.index }); onShowInspector(); }
          }} />
        </Suspense>}
        <div style={{ height: "100%", display: tab === "director" ? undefined : "none" }}>
          <Suspense fallback={opening("Opening the chat…")}>
            <DirectorChat projectId={id}
              onStarted={r.beginDirectorChange}
              onRunningChange={onDirectorRunning}
              onChanged={async (result, token) => {
                r.finishDirectorChange(token, result?.ok ? result.previous_state as unknown as DirectorState | null | undefined : null);
                onDirectorChanged(result?.ok ? result.changed_scenes ?? [] : []);
                setRemovedScenes(result?.ok ? result.removed_scenes ?? [] : []);
                await r.reloadAll();
              }}
              director={p.director?.who} historyAction={r.directorHistory} onHistoryAction={r.toggleDirectorChange}
              changedScenes={changedScenes} removedScenes={removedScenes} />
          </Suspense>
        </div>
      </div>
    </div>
  );
}

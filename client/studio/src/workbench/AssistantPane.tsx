// The Assistant pane (W8.6): the Director (always here; it keeps its conversation and its job alive while another is shown), and Claude Code
// and Codex (in the desktop app; each keeps its conversation once opened). Links in their answers select scenes, elements and times in the editor.
import { lazy, Suspense, useEffect, useState } from "react";
import { X } from "lucide-react";
import { Spinner } from "../ui";
import type { DirectorState, Review } from "../review/useReview";
import { useSelection } from "./selection";
import type { AgentKind } from "../assistant/AgentChat";

const DirectorChat = lazy(() => import("../occ/bridge/DirectorChat"));
const AgentChat = lazy(() => import("../assistant/AgentChat"));

export type AssistantTab = "director" | AgentKind;
const TABS: [AssistantTab, string][] = [["director", "Director"], ["claude", "Claude Code"], ["codex", "Codex"]];

export default function AssistantPane({ r, tab, onTab, onClose, seek, pickScene, onShowInspector, onDirectorRunning, changedScenes, onDirectorChanged }: {
  r: Review; tab: AssistantTab; onTab: (t: AssistantTab) => void; onClose: () => void; seek: (t: number) => void; pickScene: (id: string) => void;
  onShowInspector: () => void; onDirectorRunning: (running: boolean) => void; changedScenes: string[]; onDirectorChanged: (scenes: string[]) => void;
}) {
  const p = r.project.data!;
  const id = p.id;
  const { setSelEl } = useSelection();
  const [removedScenes, setRemovedScenes] = useState<string[]>([]);
  const desktop = !!(window as any).vtDesktop?.agents;
  if (!desktop) tab = "director";
  const [codex, setCodex] = useState(false);                          // the Codex tab shows only where Codex is on the computer
  const [opened, setOpened] = useState<AgentKind[]>([]);
  useEffect(() => { if (desktop) (window as any).vtDesktop.agents.status("codex").then((s: { found: boolean; adapter: boolean }) => setCodex(s.found && s.adapter), () => {}); }, [desktop]);
  useEffect(() => { if (tab !== "director") setOpened((all) => (all.includes(tab as AgentKind) ? all : [...all, tab as AgentKind])); }, [tab]);
  const opening = (what: string) => <div className="row muted" style={{ padding: 12 }}><Spinner /> {what}</div>;
  return (
    <div className="wb-assistant-body" role="region" aria-label="Assistant">
      <div className="wb-pane-heading">
        {desktop ? (                                                  /* W10.1: who you talk to; the agents run only in the desktop app, so a browser shows the Director alone */
          <div className="wb-assistant-tabs" role="tablist" aria-label="Who to talk to">
            {TABS.filter(([k]) => k !== "codex" || codex || tab === "codex").map(([k, name]) =>
              <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => onTab(k)}>{name}</button>)}
          </div>) : <h2 className="wb-assistant-title">Director</h2>}
        <span className="grow" />
        <button className="btn ghost icon sm" aria-label="Close the assistant" onClick={onClose}><X size={16} /></button>
      </div>
      <div className="wb-assistant-scroll">
        {opened.map((k) => <div key={k} style={{ height: "100%", display: tab === k ? undefined : "none" }}><Suspense fallback={opening("Opening…")}>
          <AgentChat kind={k} active={tab === k} projectId={id} title={p.title || id} onChanged={r.reloadAll} onLink={(l) => {
            if (l.kind === "time") seek(l.t);
            else if (l.kind === "range") seek(l.from);
            else if (l.kind === "scene") { pickScene(l.scene); const s = r.timing.scenes.find((x) => x.id === l.scene); if (s) seek(s.start); }
            else { pickScene(l.scene); setSelEl({ scene: l.scene, index: l.index }); onShowInspector(); }
          }} />
        </Suspense></div>)}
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

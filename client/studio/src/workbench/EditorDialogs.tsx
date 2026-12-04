// The editor's dialogs and sheets (docs/plans/PLAN-WORKBENCH.MD W8.6): media bin, chat, AI tools, all video tools, command palette, direct
// again, keyboard shortcuts, delete a scene, re-cut with a new pace, and a scene's pictures (opened from the scene's menu).
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { post } from "../api";
import { Sheet } from "../ds";
import { Modal } from "../ui";
import AIPanel from "../review/AIPanel";
import ChatAssistant from "../review/ChatAssistant";
import CommandPalette, { SHORTCUTS, type Command } from "../review/CommandPalette";
import MediaBin from "../review/MediaBin";
import RedoModal from "../components/RedoModal";
import ScenePictures from "../review/ScenePictures";
import VideoTools from "../review/VideoTools";
import type { Review } from "../review/useReview";
import type { MediaItem, Scene } from "../types";
import { SHORTCUT_CATALOG, SHORTCUT_GROUPS } from "../occ/src/shortcuts/catalog";

/** The timeline keys that do something in this editor (markers are not saved here; version saving, its own full screen and AI chat are ours elsewhere). */
const TIMELINE_KEYS = SHORTCUT_GROUPS.filter((g) => g.id !== "markers" && g.id !== "ai").map((g) => ({ label: g.label,
  rows: SHORTCUT_CATALOG.filter((a) => a.group === g.id && !["save-version", "fullscreen", "keyboard-shortcuts", "ask-ai"].includes(a.id)).map((a) => [a.keys.replace(/Mod/g, "Ctrl"), a.label] as [string, string]) }))
  .filter((g) => g.rows.length);

export interface Dialogs { bin: boolean; chat: boolean; ai: boolean; tools: boolean; redo: boolean; palette: boolean; keys: boolean; del: boolean; repace: { pace: string; from: string } | null }
const CLOSED: Dialogs = { bin: false, chat: false, ai: false, tools: false, redo: false, palette: false, keys: false, del: false, repace: null };

/** Which dialogs are open, and one setter per dialog (`open.bin`, `set.bin(true)`). */
export function useDialogs() {
  const [open, setOpen] = useState<Dialogs>(CLOSED);
  const set = useMemo(() => Object.fromEntries((Object.keys(CLOSED) as (keyof Dialogs)[]).map((k) => [k, (v: unknown) => setOpen((o) => ({ ...o, [k]: v }))])) as
    { [K in keyof Dialogs]: (v: Dialogs[K]) => void }, []);
  return { open, set };
}

export default function EditorDialogs({ r, id, kind, title, scene, dialogs: { open, set }, commands, onMediaChanged, onAddToTimeline, onAsk }: {
  r: Review; id: string; kind: string; title: string; scene: Scene | null; dialogs: ReturnType<typeof useDialogs>; commands: Command[];
  onMediaChanged: () => void; onAddToTimeline: (m: MediaItem) => void; onAsk: (ref: Record<string, unknown> | null) => void;
}) {
  const nav = useNavigate();
  const progress = () => nav(`/p/${id}/progress`);
  const [pictures, setPictures] = useState<string | null>(null);            // G1: the scene whose pictures panel is open
  useEffect(() => {
    const on = (e: Event) => setPictures(String((e as CustomEvent).detail || ""));
    window.addEventListener("vt-scene-pictures", on);
    return () => window.removeEventListener("vt-scene-pictures", on);
  }, []);
  return (<>
    {pictures && <ScenePictures projectId={id} sceneId={pictures} sceneLabel={String(r.timing.scenes.findIndex((s) => s.id === pictures) + 1 || pictures)}
      onClose={() => setPictures(null)} onUsed={r.reloadAll} />}
    {open.chat && <ChatAssistant id={id} kind={kind} onClose={() => set.chat(false)} onApplied={r.reloadAll} />}
    {open.bin && <MediaBin id={id} onClose={() => set.bin(false)} onChange={() => { r.reloadAll(); onMediaChanged(); }} onAddToTimeline={onAddToTimeline} onAsk={onAsk} />}
    {open.tools && <VideoTools id={id} onClose={() => set.tools(false)} onChanged={() => r.reloadAll()} />}
    {open.ai && <AIPanel r={r} id={id} scene={scene} kind={kind} onClose={() => set.ai(false)} onChat={() => set.chat(true)} onTools={() => { set.ai(false); set.tools(true); }} goProgress={progress} />}
    {open.palette && <CommandPalette commands={commands} onClose={() => set.palette(false)} />}
    {open.redo && <RedoModal id={id} title={title} open onClose={() => set.redo(false)} />}
    {open.keys && (
      <Sheet title="Keyboard shortcuts" onClose={() => set.keys(false)}>
        {[{ label: "Editor", rows: SHORTCUTS }, ...TIMELINE_KEYS.map((g) => ({ ...g, label: `Timeline: ${g.label.toLowerCase()}` }))].map((g) => (
          <section key={g.label} className="keys-group"><h3 className="ds-menu-label">{g.label}</h3>
            <table className="table"><tbody>{g.rows.map(([k, d]) => <tr key={k + d}><td style={{ width: 190 }}><span className="kbd">{k}</span></td><td>{d}</td></tr>)}</tbody></table>
          </section>))}
      </Sheet>
    )}
    {open.del && scene && (
      <Modal title="Delete this scene?" onClose={() => set.del(false)} footer={<><button className="btn" onClick={() => set.del(false)}>Cancel</button><button className="btn danger" onClick={() => { r.removeScene(scene.id); set.del(false); }}>Delete</button></>}>
        <p style={{ margin: 0 }}>Its sentences are given to the neighbouring scene. You can undo this.</p>
      </Modal>
    )}
    {open.repace && (
      <Modal title="Re-cut with the new pace?" onClose={() => set.repace(null)}
        footer={<>
          <button className="btn" onClick={() => set.repace(null)}>Not now</button>
          <button className="btn primary" onClick={async () => { await post(`/api/projects/${id}/run`, { from_stage: open.repace!.from }); progress(); }}>Re-cut now</button>
        </>}>
        <p style={{ margin: 0 }}>Changing the pace changes where silences are cut, so timings move. Your word fixes and scene edits are kept where they still fit.</p>
      </Modal>
    )}
  </>);
}

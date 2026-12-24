// The editor's one quiet top bar (docs/plans/PLAN-WORKBENCH.MD W8.2; what moved here: docs/dev/editor-map.md).
// Left: the app menu (☰), back to the videos, the title (click to rename) and the "Saved" note. Right: undo and redo, the pane toggles,
// a ⋯ menu, and Export: the only filled button in the bar.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronLeft, Menu, MessageSquare, MoreHorizontal, PanelBottom, PanelLeft, PanelRight, Redo2, Undo2, Download } from "lucide-react";
import { Mark } from "../components/TitleBar";
import { nativeWindow } from "../native";
import { Button, MenuItem, MenuLabel, MenuSep, Popover, Tooltip } from "../ds";

export type TogglePane = "library" | "timeline" | "inspector" | "assistant";

const TOGGLES: { pane: TogglePane; label: string; keys: string; Icon: typeof PanelLeft }[] = [
  { pane: "library", label: "Library", keys: "Ctrl+Shift+B", Icon: PanelLeft },
  { pane: "timeline", label: "Timeline", keys: "Ctrl+J", Icon: PanelBottom },
  { pane: "inspector", label: "Inspector", keys: "Ctrl+Alt+I", Icon: PanelRight },
  { pane: "assistant", label: "Assistant", keys: "Ctrl+Alt+B", Icon: MessageSquare },
];

export interface TopBarProps {
  title: string;
  onRename: (title: string) => void;
  /** a save is under way; when it ends, "Saved" shows for two seconds */
  saving: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  shown: Record<TogglePane, boolean>;
  onToggle: (pane: TogglePane) => void;
  /** the Edit group of the ☰ menu (MenuItems) */
  editMenu: ReactNode;
  /** the ⋯ menu (MenuItems) */
  moreMenu: ReactNode;
  onExport: () => void;
}

export default function TopBar(p: TopBarProps) {
  const nav = useNavigate();
  return (
    <header className="wb-topbar" data-testid="topbar">
      <div className="wb-topbar-left">
        <Popover label="App menu" buttonLabel="App menu" buttonClass={`btn ghost icon sm ${nativeWindow ? "app-mark" : ""}`} trigger={nativeWindow ? <Mark /> : <Menu size={16} />}>
          <MenuItem onClick={() => nav("/")}>Your videos</MenuItem>
          <MenuItem onClick={() => nav("/new")}>New video</MenuItem>
          <MenuItem onClick={() => nav("/themes")}>Look</MenuItem>
          <MenuItem onClick={() => nav("/shorts")}>Make short clips</MenuItem>
          <MenuItem onClick={() => nav("/social")}>Share videos</MenuItem>
          <MenuItem onClick={() => nav("/server")}>Server</MenuItem>
          <MenuItem onClick={() => nav("/settings")}>Settings</MenuItem>
          <MenuSep />
          <MenuLabel>Edit</MenuLabel>
          {p.editMenu}
          <MenuSep />
          <MenuItem onClick={() => window.dispatchEvent(new Event("vt-theme-toggle"))}>Light or dark</MenuItem>
          <MenuItem onClick={() => window.dispatchEvent(new Event("vt-app-menu"))}>Server and AI status…</MenuItem>
          {nativeWindow && <MenuItem onClick={() => nativeWindow!.menu(10, 40)}>App and updates…</MenuItem>}
        </Popover>
        <Tooltip text="Your videos"><Button icon variant="ghost" size="sm" aria-label="Your videos" onClick={() => nav("/")}><ChevronLeft size={18} /></Button></Tooltip>
        <Title title={p.title} onRename={p.onRename} />
        <SavedNote saving={p.saving} />
      </div>
      <div className="wb-topbar-right">
        <Tooltip text="Undo" keys="Ctrl+Z"><Button icon variant="ghost" size="sm" onClick={p.onUndo} disabled={!p.canUndo} aria-label="Undo"><Undo2 size={16} /></Button></Tooltip>
        <Tooltip text="Redo" keys="Ctrl+Shift+Z"><Button icon variant="ghost" size="sm" onClick={p.onRedo} disabled={!p.canRedo} aria-label="Redo"><Redo2 size={16} /></Button></Tooltip>
        <span className="wb-topbar-sep" aria-hidden />
        {TOGGLES.map(({ pane, label, keys, Icon }) => (
          <Tooltip key={pane} text={p.shown[pane] ? `Hide the ${label.toLowerCase()}` : `Show the ${label.toLowerCase()}`} keys={keys}>
            <Button icon variant="ghost" size="sm" aria-label={label} aria-pressed={p.shown[pane]} onClick={() => p.onToggle(pane)}><Icon size={16} /></Button>
          </Tooltip>
        ))}
        <span className="wb-topbar-sep" aria-hidden />
        <Popover label="More" buttonLabel="More actions" buttonClass="btn ghost icon sm" align="right" trigger={<MoreHorizontal size={16} />}>{p.moreMenu}</Popover>
        <Button size="sm" variant="primary" onClick={p.onExport}><Download size={15} /> Export</Button>
      </div>
    </header>
  );
}

/** The project's name: a click turns it into a field. Enter or leaving the field saves; Escape cancels. */
function Title({ title, onRename }: { title: string; onRename: (t: string) => void }) {
  const [editing, setEditing] = useState(false);
  const done = useRef(false);
  if (!editing)
    return <button type="button" className="wb-topbar-title bn" title="Rename" aria-label={`Title: ${title}. Click to rename`} onClick={() => { done.current = false; setEditing(true); }}>{title || "Untitled"}</button>;
  const finish = (el: HTMLInputElement, save: boolean) => {
    if (done.current) return;
    done.current = true;
    const v = el.value.trim();
    if (save && v && v !== title) onRename(v);
    setEditing(false);
  };
  return <input className="wb-topbar-title-input bn" aria-label="Title" defaultValue={title} autoFocus onFocus={(e) => e.currentTarget.select()}
    onKeyDown={(e) => { if (e.key === "Enter") finish(e.currentTarget, true); else if (e.key === "Escape") { e.stopPropagation(); finish(e.currentTarget, false); } }}
    onBlur={(e) => finish(e.currentTarget, true)} />;
}

/** "Saving…" while a save runs, then "Saved", which fades after two seconds. */
function SavedNote({ saving }: { saving: boolean }) {
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const was = useRef(saving);
  useEffect(() => {
    if (saving) setState("saving");
    else if (was.current) {
      setState("saved");
      const t = window.setTimeout(() => setState("idle"), 2000);
      was.current = saving;
      return () => window.clearTimeout(t);
    }
    was.current = saving;
  }, [saving]);
  return <span className={`wb-topbar-saved ${state === "idle" ? "gone" : ""}`} role="status">{state === "saving" ? "Saving…" : state === "saved" ? "Saved" : ""}</span>;
}

import { useEffect, useMemo, useRef, useState } from "react";

export interface Command {
  id: string;
  title: string;
  group: string;
  keys?: string;
  run: () => void;
  enabled?: boolean;
}

/** Ctrl/Cmd+K: every action in the editor, searchable. */
export default function CommandPalette({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return commands.filter((c) => c.enabled !== false && words.every((w) => (c.title + " " + c.group).toLowerCase().includes(w)));
  }, [q, commands]);
  useEffect(() => setI(0), [q]);
  const go = (c?: Command) => {
    if (!c) return;
    onClose();
    setTimeout(c.run, 0);
  };
  let lastGroup = "";
  return (
    <div className="cmdk-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="cmdk" role="dialog" aria-modal="true" aria-label="Command palette">
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Type a command…"
          aria-label="Search commands"
          role="combobox"
          aria-expanded
          aria-controls="cmdk-list"
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            else if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(list.length - 1, x + 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
            else if (e.key === "Enter") go(list[i]);
          }}
        />
        <ul id="cmdk-list" role="listbox">
          {list.length === 0 && <li className="grp">No matching command</li>}
          {list.map((c, k) => {
            const head = c.group !== lastGroup ? c.group : "";
            lastGroup = c.group;
            return (
              <li key={c.id} role="presentation">
                {head && <div className="grp">{head}</div>}
                <button role="option" aria-selected={k === i} onMouseEnter={() => setI(k)} onClick={() => go(c)}>
                  {c.title}
                  {c.keys && <small>{c.keys}</small>}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

/** The editor's own keys (the timeline's are its catalogue, src/occ/src/shortcuts/catalog.ts; the Keyboard shortcuts sheet shows both). */
export const SHORTCUTS: [string, string][] = [
  ["Ctrl+K", "Find any command"], ["Ctrl+Z / Ctrl+Shift+Z", "Undo / redo"], ["Ctrl+Enter", "Export"], ["Esc", "Let go of the selection; again: the video's settings"],
  ["Ctrl+Shift+B", "Show or hide the library"], ["Ctrl+Alt+I", "Show or hide the inspector"], ["Ctrl+J", "Show or hide the timeline"], ["Ctrl+Alt+B", "Show or hide the assistant"],
  ["Ctrl+Alt+F", "Focus on the picture"], ["Ctrl+L", "Type to the assistant about what is selected"],
  ["Click the picture", "Select what is under the pointer"], ["Alt-drag on the picture", "Point the assistant at a region"],
  ["Shift-drag on the timeline ruler", "Point the assistant at a stretch of time"], ["Double-click the narration", "Edit that word's caption"],
];

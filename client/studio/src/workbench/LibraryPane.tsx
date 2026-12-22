// The Library pane (docs/plans/PLAN-WORKBENCH.MD W8.3; what moved here: docs/dev/editor-map.md): a search field and a ＋ menu, one row of
// tabs (Scenes · Script · Media · Elements · Effects · Sounds), and under it the existing panel of the tab chosen. The page gives the panels; this only frames them.
import { useEffect, useState, type ReactNode } from "react";
import { Plus, Search, X } from "lucide-react";
import { MenuItem, Popover } from "../ds";
import { Seg } from "../ui";
import type { MediaItem } from "../types";
import { fmtTime } from "../api";

export type LibTab = "scenes" | "script" | "media" | "elements" | "effects" | "sounds";
const TABS: { value: LibTab; label: string }[] = [
  { value: "scenes", label: "Scenes" }, { value: "script", label: "Script" }, { value: "media", label: "Media" },
  { value: "elements", label: "Elements" }, { value: "effects", label: "Effects" }, { value: "sounds", label: "Sounds" },
];
/** the tabs whose list the search field filters */
const SEARCHABLE: Record<LibTab, string | null> = { scenes: "Search scenes", script: null, media: "Search media", elements: "Search elements", effects: "Search effects", sounds: "Search sounds" };

/** The tab last used in this project (kept in the browser; a private window just starts on Scenes). */
export function useLibraryTab(projectId: string, first?: LibTab | null): [LibTab, (t: LibTab) => void] {
  const key = `vt.library.tab.${projectId}`;
  const [tab, setTabState] = useState<LibTab>(() => {
    if (first) return first;
    try { const v = localStorage.getItem(key) as LibTab | null; if (v && TABS.some((t) => t.value === v)) return v; } catch { /* private window */ }
    return "scenes";
  });
  const setTab = (t: LibTab) => { setTabState(t); try { localStorage.setItem(key, t); } catch { /* not kept */ } };
  return [tab, setTab];
}

export interface LibraryPaneProps {
  tab: LibTab;
  onTab: (t: LibTab) => void;
  query: string;
  onQuery: (q: string) => void;
  onAddMedia: () => void;
  onAddElement: () => void;
  /** a text layer at the playhead (on a track of its own) */
  onAddText: () => void;
  onClose: () => void;
  children: ReactNode;
}

export default function LibraryPane(p: LibraryPaneProps) {
  const searchLabel = SEARCHABLE[p.tab];
  useEffect(() => { p.onQuery(""); }, [p.tab]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <aside className="ed-left wb-library" aria-label="Library">
      <div className="wb-library-head">
        {searchLabel ? (
          <label className="wb-library-search"><Search size={14} aria-hidden />
            <input type="search" aria-label={searchLabel} placeholder="Search" value={p.query} onChange={(e) => p.onQuery(e.target.value)} />
          </label>
        ) : <strong className="wb-library-title">Library</strong>}
        <Popover label="Add" buttonLabel="Add to the video" buttonClass="btn ghost icon sm" align="right" trigger={<Plus size={16} />}>
          <MenuItem onClick={p.onAddMedia}>Add media…</MenuItem>
          <MenuItem onClick={p.onAddText}>Add text</MenuItem>
          <MenuItem onClick={p.onAddElement}>Add element</MenuItem>
        </Popover>
        <button type="button" className="btn ghost icon sm" aria-label="Close the library" onClick={p.onClose}><X size={16} /></button>
      </div>
      <div className="wb-library-tabs"><Seg<LibTab> label="Library" value={p.tab} onChange={p.onTab} options={TABS} /></div>
      <div className={`scroll ${p.tab === "script" ? "fill" : ""}`}>{p.children}</div>
    </aside>
  );
}

/** The Media tab: the video's pictures and clips as tiles, two to a row, with the length of a clip bottom-right and the name under it. */
export function MediaGrid({ items, query, onOpenBin, onAdd }: { items: MediaItem[]; query: string; onOpenBin: () => void; onAdd: (m: MediaItem) => void }) {
  const q = query.trim().toLowerCase();
  const shown = items.filter((m) => m.kind !== "audio" && (!q || `${m.caption} ${m.id} ${m.tags.join(" ")}`.toLowerCase().includes(q)));
  return (
    <div className="wb-media">
      <button type="button" className="btn sm" onClick={onOpenBin}>Open the media bin (upload, stock, sounds)</button>
      {!items.length ? <p className="small muted">No pictures or clips yet. Add some with ＋ or the media bin.</p>
        : !shown.length ? <p className="small muted" role="status">Nothing matches “{query}”.</p>
        : (
          <ul className="wb-media-grid" aria-label="Pictures and clips">
            {shown.map((m) => {
              const name = m.caption || m.id;
              return (
                <li key={m.id}>
                  <button type="button" className="wb-media-tile" title={`${name}. Click to put it on the timeline at the playhead`} aria-label={`Add ${name} at the playhead`} onClick={() => onAdd(m)}>
                    <span className="wb-media-thumb">
                      {m.kind === "image" ? <img src={m.url} alt="" loading="lazy" /> : <video src={m.url} muted preload="metadata" />}
                      {m.kind !== "image" && m.duration > 0 && <span className="wb-media-dur">{fmtTime(m.duration)}</span>}
                    </span>
                    <span className="wb-media-name bn">{name}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
    </div>
  );
}

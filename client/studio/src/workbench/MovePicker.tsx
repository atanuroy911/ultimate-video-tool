// A choice of moves (coming in, going out, a cut, a camera move) in an inspector: the field shows the name of the one in use, a click opens all of them
// as small moving pictures (docs/plans/PLAN-STYLES.MD, S7). Drawn at the top of the page, so the pane it belongs to cannot cut it off.
import { ChevronDown } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { FxKind } from "./effects";
import FxTile from "./FxTile";
import "./workbench.css";

const WIDE = 284, GAP = 8;
export default function MovePicker({ label, kind, value, items, plain, onPick }: {
  label: string; kind: FxKind; value: string; items: { id: string; name: string; group: string }[];
  /** the choices that are no move: automatic, none */ plain: { id: string; name: string }[]; onPick: (id: string) => void }) {
  const [open, setOpen] = useState(false), [q, setQ] = useState(""), [box, setBox] = useState<{ left: number; top: number; height: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null), name = useId();
  const now = [...plain, ...items].find((i) => i.id === value)?.name ?? value;
  const groups = useMemo(() => {
    const want = q.trim().toLowerCase(), m = new Map<string, typeof items>();
    items.filter((i) => !want || `${i.name} ${i.group}`.toLowerCase().includes(want)).forEach((i) => m.set(i.group, [...(m.get(i.group) ?? []), i]));
    return [...m];
  }, [items, q]);
  const close = (back: boolean) => { setOpen(false); setQ(""); if (back) button.current?.focus(); };
  const pick = (id: string) => { close(true); if (id !== value) onPick(id); };

  useLayoutEffect(() => {
    if (!open) return;
    const b = button.current!.getBoundingClientRect(), height = Math.min(440, window.innerHeight - 2 * GAP);
    const under = window.innerHeight - b.bottom - 4 - GAP;                          // under the field when it fits there, else as far down as the window allows
    setBox({ left: Math.max(GAP, Math.min(b.right - WIDE, window.innerWidth - WIDE - GAP)), top: under >= height ? b.bottom + 4 : window.innerHeight - GAP - height, height });
  }, [open]);
  useEffect(() => {
    if (!open || !box) return;
    panel.current?.querySelector<HTMLElement>("input")?.focus();
    panel.current?.querySelector(".fx-tile.on")?.scrollIntoView({ block: "center" });
  }, [open, !!box]);
  useEffect(() => {
    if (!open) return;
    const inside = (t: EventTarget | null) => panel.current?.contains(t as Node) || button.current?.contains(t as Node);
    const down = (e: MouseEvent) => { if (!inside(e.target)) close(false); };
    const away = () => close(false);
    window.addEventListener("mousedown", down); window.addEventListener("resize", away);
    return () => { window.removeEventListener("mousedown", down); window.removeEventListener("resize", away); };
  }, [open]);

  return (
    <div className="field mv-field"><span id={name}>{label}</span>
      <button ref={button} type="button" className="mv-button" aria-labelledby={`${name} ${name}-now`} aria-haspopup="dialog" aria-expanded={open} onClick={() => (open ? close(false) : setOpen(true))}>
        <span id={`${name}-now`}>{now}</span><ChevronDown size={14} aria-hidden />
      </button>
      {open && createPortal(
        <div ref={panel} className="mv-panel" role="dialog" aria-label={label} style={box ? { left: box.left, top: box.top, height: box.height, width: WIDE } : { visibility: "hidden" }}
          onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); close(true); } e.stopPropagation(); }}
          onBlur={(e) => { if (e.relatedTarget && !panel.current?.contains(e.relatedTarget as Node) && e.relatedTarget !== button.current) close(false); }}>
          <input type="search" value={q} placeholder="Search" aria-label={`Search: ${label}`} onChange={(e) => setQ(e.target.value)} />
          {!q && <div className="row wrap" style={{ gap: 6 }}>{plain.map((p) => <button key={p.id} type="button" className={`btn sm ${p.id === value ? "primary" : ""}`} aria-pressed={p.id === value} onClick={() => pick(p.id)}>{p.name}</button>)}</div>}
          <div className="mv-list">
            {groups.map(([g, list]) => <section key={g} className="fx-group"><h3>{g}</h3><ul className="fx-grid">{list.map((i) => <FxTile key={i.id} kind={kind} item={i} on={i.id === value} onPick={() => pick(i.id)} />)}</ul></section>)}
            {!groups.length && <p className="small muted" role="status">Nothing matches “{q}”.</p>}
          </div>
        </div>, document.body)}
    </div>
  );
}

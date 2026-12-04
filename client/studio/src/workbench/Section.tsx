// A collapsible part of the Inspector (docs/plans/PLAN-WORKBENCH.MD W8.4): a 32px header with a chevron; open or closed is remembered per section
// (localStorage "vt.inspector.section.<id>"). `reveal` opens it from outside: change the number and it opens (an element picked on the canvas
// opens "On screen").
import { useEffect, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";

export default function Section({ id, title, children, defaultOpen = true, reveal, actions }: {
  id: string; title: ReactNode; children: ReactNode; defaultOpen?: boolean; reveal?: number; actions?: ReactNode;
}) {
  const key = `vt.inspector.section.${id}`;
  const [open, setOpenState] = useState(() => { try { const v = localStorage.getItem(key); return v == null ? defaultOpen : v === "1"; } catch { return defaultOpen; } });
  const setOpen = (v: boolean) => { setOpenState(v); try { localStorage.setItem(key, v ? "1" : "0"); } catch { /* not kept */ } };
  useEffect(() => { if (reveal) setOpenState(true); }, [reveal]);
  const bodyId = `insp-sec-${id}`;
  return (
    <section className={`wb-sec ${open ? "open" : ""}`} data-section={id}>
      <div className="wb-sec-head">
        <button type="button" className="wb-sec-toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(!open)}>
          <ChevronRight size={14} aria-hidden className="wb-sec-chev" /><span>{title}</span>
        </button>
        {actions && <div className="wb-sec-actions">{actions}</div>}
      </div>
      {open && <div className="wb-sec-body" id={bodyId}>{children}</div>}
    </section>
  );
}

// One effect or move as a small moving picture, drawn by the video's own code: in the Effects tab and in the inspector's move pickers.
import { Star, X as Cross } from "lucide-react";
import { useEffect, useRef } from "react";
import { loadRuntime, type Demo, type FxKind } from "./effects";

const W = 124, H = 72;
/** One preset, still until the pointer or the keyboard is on it. Drawn only while it is on screen. */
export default function FxTile({ kind, item, on, disabled, onPick, onRemove, starred, onStar }: { onRemove?: () => void; starred?: boolean; onStar?: () => void; kind: FxKind | "templates"; item: { id: string; name: string }; on?: boolean; disabled?: boolean; onPick: () => void }) {
  const host = useRef<HTMLSpanElement>(null), demo = useRef<Demo | null>(null), hot = useRef(false);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let seen = false, gone = false;
    const drop = () => { demo.current?.tl.kill(); demo.current = null; el.textContent = ""; };
    const io = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting;
      if (!seen) return drop();
      loadRuntime().then((X) => {
        if (gone || !seen || demo.current) return;
        const d = X.fxDemo(kind, item, el, W, H);
        demo.current = d;
        if (hot.current) play(); else d.tl.time(d.poster);
      }).catch(() => { el.textContent = "No preview"; });
    }, { rootMargin: "120px" });
    io.observe(el);
    return () => { gone = true; io.disconnect(); drop(); };
  }, [kind, item]);
  const play = () => { hot.current = true; const d = demo.current; if (!d || matchMedia("(prefers-reduced-motion: reduce)").matches) return; d.tl.eventCallback("onComplete", () => { if (hot.current) d.tl.play(0); }); d.tl.play(0); };
  const rest = () => { hot.current = false; const d = demo.current; if (d) { d.tl.pause(); d.tl.time(d.poster); } };
  return (
    <li>
      <button type="button" className={`fx-tile ${on ? "on" : ""}`} aria-pressed={on} disabled={disabled} onClick={onPick} onPointerEnter={play} onPointerLeave={rest} onFocus={play} onBlur={rest}>
        <span className="fx-tile-pic" ref={host} aria-hidden />
        <span className="fx-tile-name">{item.name}</span>
      </button>
      {onStar && <button type="button" className={`fx-tile-x fx-tile-star ${starred ? "on" : ""}`} aria-pressed={starred} aria-label={`${item.name}: favourite`} title={starred ? "Remove from favourites" : "Add to favourites"} onClick={onStar}><Star size={12} fill={starred ? "currentColor" : "none"} /></button>}
      {onRemove && <button type="button" className="fx-tile-x" aria-label={`Remove ${item.name} from your effects`} title="Remove from your effects" onClick={onRemove}><Cross size={12} /></button>}
    </li>
  );
}

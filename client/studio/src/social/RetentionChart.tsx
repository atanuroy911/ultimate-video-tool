import { useEffect, useId, useMemo, useRef, useState } from "react";
import { fmtTime } from "../api";

export type Curve = [number, number][];
export type Band = [number, number, number, number][];       // share of the video, lower quarter, middle, upper quarter of the channel's usual videos
export type Drop = { start: number; end: number; lost: number; extra: number; said: string; shown: string[]; scene: string; still: number; tags: string[] };

/** The share still watching at x (0 to 1), read between the points. */
export function at(points: number[][], x: number, k = 1): number {
  if (x <= points[0][0]) return points[0][k];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (x <= b[0]) return a[k] + ((b[k] - a[k]) * (x - a[0])) / (b[0] - a[0] || 1);
  }
  return points[points.length - 1][k];
}

const H = 240, L = 42, R = 14, T = 12, B = 26;

/** How many are still watching at each moment, over the channel's usual, with a numbered mark at each drop. */
export default function RetentionChart({ curve, band, duration, drops, picked, onPick }: { curve: Curve; band?: Band; duration: number; drops: Drop[]; picked: number | null; onPick: (i: number | null) => void }) {
  const host = useRef<HTMLDivElement>(null), [w, setW] = useState(640), [hover, setHover] = useState<number | null>(null), id = useId();
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(260, el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const top = useMemo(() => Math.max(1, Math.ceil(Math.max(...curve.map((p) => p[1]), ...(band ?? []).map((p) => p[3])) * 4) / 4), [curve, band]);
  const x = (v: number) => L + v * (w - L - R), y = (v: number) => T + (1 - v / top) * (H - T - B);
  const path = (pts: number[][], k = 1) => pts.map((p, i) => `${i ? "L" : "M"}${x(p[0]).toFixed(1)},${y(p[k]).toFixed(1)}`).join("");
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const move = (clientX: number) => {
    const r = host.current!.getBoundingClientRect();
    setHover(Math.min(1, Math.max(0, (clientX - r.left - L) / (w - L - R))));
  };
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <figure className="ret">
      <figcaption className="ret-legend small">
        <span><i className="ret-key" /> This video</span>
        {band && <span><i className="ret-key usual" /> Your usual videos</span>}
        {!!drops.length && <span><i className="ret-key drop">1</i> More people left than usual</span>}
      </figcaption>
      <div ref={host} className="ret-plot" onPointerMove={(e) => move(e.clientX)} onPointerLeave={() => setHover(null)}>
        <svg width={w} height={H} role="img" aria-labelledby={id}>
          <title id={id}>{`Share of viewers still watching, from ${pct(curve[0][1])} at the start to ${pct(curve[curve.length - 1][1])} at the end`}</title>
          {ticks.map((t) => <g key={t}><line x1={L} x2={w - R} y1={y(t * top)} y2={y(t * top)} className="ret-grid" /><text x={L - 8} y={y(t * top) + 4} textAnchor="end">{pct(t * top)}</text></g>)}
          {ticks.map((t) => <text key={t} x={x(t)} y={H - 6} textAnchor={t === 0 ? "start" : t === 1 ? "end" : "middle"}>{fmtTime(t * duration)}</text>)}
          {band && <><path className="ret-band" d={`${path(band, 3)}${[...band].reverse().map((p) => `L${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join("")}Z`} /><path className="ret-usual" d={path(band, 2)} /></>}
          {picked !== null && drops[picked] && <rect className="ret-picked" x={x(drops[picked].start / duration)} width={Math.max(3, x(drops[picked].end / duration) - x(drops[picked].start / duration))} y={T} height={H - T - B} />}
          <path className="ret-line" d={path(curve)} />
          {hover !== null && <><line className="ret-cross" x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} /><circle className="ret-dot" cx={x(hover)} cy={y(at(curve, hover))} r={4} /></>}
        </svg>
        {drops.map((d, i) => (
          <button key={i} type="button" className={`ret-mark ${picked === i ? "on" : ""}`} style={{ left: x(d.start / duration), top: y(at(curve, d.start / duration)) }} aria-pressed={picked === i}
            aria-label={`Moment ${i + 1}, ${fmtTime(d.start)}: ${Math.round(d.lost)}% left`} onClick={() => onPick(picked === i ? null : i)}>{i + 1}</button>
        ))}
        {hover !== null && <div className="ret-tip small" style={x(hover) > w / 2 ? { right: w - x(hover) + 12 } : { left: x(hover) + 12 }}>
          <strong>{pct(at(curve, hover))} watching</strong><span>{fmtTime(hover * duration)}{band ? ` · usually ${pct(at(band, hover, 2))}` : ""}</span></div>}
      </div>
      <details className="small"><summary>As a table</summary>
        <table className="ret-table"><thead><tr><th>Time</th><th>Watching</th>{band && <th>Usually</th>}</tr></thead>
          <tbody>{Array.from({ length: 11 }, (_, i) => i / 10).map((t) => <tr key={t}><td>{fmtTime(t * duration)}</td><td>{pct(at(curve, t))}</td>{band && <td>{pct(at(band, t, 2))}</td>}</tr>)}</tbody></table>
      </details>
    </figure>
  );
}

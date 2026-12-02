// PLAN-ONE-EDITOR E4: our element's motion points (MotionPoint, on the video clock) in the shape HyperFrames' animation section reads (one GSAP tween
// with percentage keyframes), and its edits back onto our points. Pure functions: no React, no page.
// What the section shows: X and Y as the element's centre in picture pixels, size, turn and visibility; the five eases we keep, as GSAP eases.
import type { MotionPoint } from "../types";
import { sampleMotion } from "./motionMath.ts";

export const MOTION_ID = "vt-motion";
type Ease = MotionPoint["ease"];
// the same curves: smooth is a sine, in and out are cubic (motionMath.sampleMotion)
const TO_GSAP: Partial<Record<Ease, string>> = { linear: "none", smooth: "sine.inOut", in: "power2.in", out: "power2.out", hold: "steps(1)" };
export const SHOWN = ["x", "y", "scale", "rotation", "opacity"] as const;
export type Shown = (typeof SHOWN)[number];

const FROM_GSAP: Record<string, Ease> = Object.fromEntries(Object.entries(TO_GSAP).map(([ours, g]) => [g, ours as Ease]));
const GSAP_EASE = /^(none|(power[1-4]|sine|expo|circ|back|elastic|bounce)\.(in|out|inOut))$/;
/** A GSAP ease name as a point keeps it: one of our five where it is the same curve, else GSAP's own name (the runtime plays it with GSAP);
 *  a name the plan would refuse falls back to smooth. */
export function easeOf(gsap: string): Ease {
  const e = gsap.trim();
  if (FROM_GSAP[e]) return FROM_GSAP[e];
  if (e === "linear") return "linear";
  return GSAP_EASE.test(e) ? (e as Ease) : "smooth";
}

const r = (n: number, p = 3) => Math.round(n * 10 ** p) / 10 ** p;
const span = (points: MotionPoint[]) => {
  const start = points[0]?.time ?? 0, end = points[points.length - 1]?.time ?? start;
  return { start, duration: Math.max(0, end - start) };
};
const pctOf = (points: MotionPoint[], t: number) => { const { start, duration } = span(points); return duration ? r(((t - start) / duration) * 100, 4) : 0; };
const timeAt = (points: MotionPoint[], pct: number) => { const { start, duration } = span(points); return r(start + (pct / 100) * duration, 3); };
const near = (points: MotionPoint[], pct: number) => {
  let best = -1, d = Infinity;
  points.forEach((p, i) => { const k = Math.abs(pctOf(points, p.time) - pct); if (k < d) { d = k; best = i; } });
  return d <= 0.5 ? best : -1;
};

/** Value of one shown property of a point, in what the section shows (pixels for X and Y). */
function shownValue(p: MotionPoint, k: Shown, frame: [number, number]): number {
  if (k === "x") return Math.round((p.x ?? 0.5) * frame[0]);
  if (k === "y") return Math.round((p.y ?? 0.5) * frame[1]);
  return r((p as any)[k] ?? (k === "rotation" ? 0 : 1));
}
function fromShown(k: Shown, v: number, frame: [number, number]): Partial<MotionPoint> {
  if (k === "x") return { x: r(Math.min(1.5, Math.max(-0.5, v / frame[0])), 4) };
  if (k === "y") return { y: r(Math.min(1.5, Math.max(-0.5, v / frame[1])), 4) };
  if (k === "scale") return { scale: Math.min(5, Math.max(0.05, v)) };
  if (k === "rotation") return { rotation: Math.min(360, Math.max(-360, v)) };
  return { opacity: Math.min(1, Math.max(0, v)) };
}

/** Our points as the one tween HyperFrames' section edits (none when the element has no points). */
export function toGsap(points: MotionPoint[], frame: [number, number], selector: string) {
  if (!points.length) return [];
  const { start, duration } = span(points);
  const keyframes = points.map((p) => ({
    percentage: pctOf(points, p.time),
    properties: Object.fromEntries(SHOWN.map((k) => [k, shownValue(p, k, frame)])),
    ease: TO_GSAP[p.ease] ?? p.ease,
  }));
  const last = points[points.length - 1];
  const bends = points.slice(1).map((p) => p.curve ?? 0);
  return [{
    arcPath: { enabled: bends.some((c) => c > 0), autoRotate: false, segments: bends.map((c) => ({ curviness: c })) },
    id: MOTION_ID, targetSelector: selector, method: "to" as const, position: start, resolvedStart: start, duration: Math.max(duration, 0.001),
    properties: Object.fromEntries(SHOWN.map((k) => [k, shownValue(last, k, frame)])),
    keyframes: { format: "percentage" as const, keyframes },
  }];
}

/** The ease a keyframe arrives with (GSAP puts a keyframe's ease on the stretch that ends at it, as we do). */
export function setEase(points: MotionPoint[], pct: number, ease: string): MotionPoint[] {
  const i = near(points, pct);
  return i < 0 ? points : points.map((p, j) => (j === i ? { ...p, ease: easeOf(ease) } : p));
}
export function setAllEases(points: MotionPoint[], ease: string): MotionPoint[] {
  const e = easeOf(ease);
  return points.map((p) => ({ ...p, ease: e }));
}
export function removeAt(points: MotionPoint[], pct: number): MotionPoint[] {
  const i = near(points, pct);
  return i < 0 ? points : points.filter((_, j) => j !== i);
}
/** A keyframe added at a place in the tween: the pose there, with the one property set. */
export function addAt(points: MotionPoint[], pct: number, prop: string, value: number | string, frame: [number, number], pose: MotionPoint): MotionPoint[] {
  const at = timeAt(points, pct);
  return setAt(points, at, prop, value, frame, pose);
}
/** One property at a moment of the video: the point there changes, or a new one is made from the pose at that moment. */
export function setAt(points: MotionPoint[], time: number, prop: string, value: number | string, frame: [number, number], pose: MotionPoint): MotionPoint[] {
  const v = Number(value);
  if (!(SHOWN as readonly string[]).includes(prop) || !Number.isFinite(v)) return points;
  const t = r(time, 3);
  const i = points.findIndex((p) => Math.abs(p.time - t) < 0.001);
  const patch = fromShown(prop as Shown, v, frame);
  if (i >= 0) return points.map((p, j) => (j === i ? { ...p, ...patch } : p));
  const sampled = sampleMotion(points, t, pose, frame);
  const nextIdx = points.findIndex((p) => p.time > t);
  const bend = nextIdx > 0 ? points[nextIdx].curve ?? 0 : 0;               // inside a curved way: each half keeps half its bend (the same curve, near enough)
  const here = { ...sampled, curve: bend / 2, ...patch, time: t };
  const rest = bend > 0 ? points.map((p, j) => (j === nextIdx ? { ...p, curve: bend / 2 } : p)) : points;
  return [...rest, here].sort((a, b) => a.time - b.time).slice(0, 100);
}
/** HyperFrames' arc motion: on, every straight way gets a gentle bend (1); off, all are straight. */
export function setArc(points: MotionPoint[], enabled: boolean): MotionPoint[] {
  return points.map((p, i) => (i === 0 ? p : { ...p, curve: enabled ? ((p.curve ?? 0) > 0 ? p.curve : 1) : 0 }));
}
/** One way's bend (its segment number counts from 0: the way to the second point). */
export function setCurve(points: MotionPoint[], segment: number, curviness: number | undefined): MotionPoint[] {
  const i = segment + 1;
  if (i < 1 || i >= points.length) return points;
  const c = curviness == null || !Number.isFinite(curviness) ? 1 : Math.min(3, Math.max(0, Math.round(curviness * 10) / 10));   // its Reset: the gentle default
  return points.map((p, j) => (j === i ? { ...p, curve: c } : p));
}

/** The tween moved or made longer: every point keeps its place in it. */
export function retime(points: MotionPoint[], meta: { duration?: number; position?: number }): MotionPoint[] {
  if (points.length < 2 && meta.position == null) return points;
  const { start, duration } = span(points);
  const s = meta.position != null && Number.isFinite(meta.position) ? meta.position : start;
  const d = meta.duration != null && Number.isFinite(meta.duration) && meta.duration > 0 ? meta.duration : duration;
  return points.map((p) => ({ ...p, time: r(s + (duration ? (p.time - start) / duration : 0) * d, 3) }));
}

import type { MotionPoint } from "../types";
import { POINT_KEYS, repositionTransform } from "./transformMath.ts";

/** Save a value at the playhead without changing any other animation points. */
export function saveMotionPoint(value: Record<string, any>, time: number, start: number, end: number, key?: keyof typeof POINT_KEYS): MotionPoint[] {
  const at = Math.round(Math.max(start, Math.min(end, time)) * 1000) / 1000;
  const pose: any = {time: at, ease: "smooth"};
  for (const name of Object.keys(POINT_KEYS) as (keyof typeof POINT_KEYS)[])
    pose[name] = value[name] ?? value.transform?.[name] ?? POINT_KEYS[name][2];
  let points: MotionPoint[] = value.keyframes ?? [];
  const current = sampleMotion(points, at, pose);
  if (key) (current as any)[key] = pose[key];
  const existing = points.findIndex(p => Math.abs(p.time - at) < .001);
  if (existing >= 0) return points.map((p, i) => i === existing ? current : p);
  if (points.length >= 100) return points;
  if (!points.length && at > start) points = [{...pose, time: start}];
  return [...points, current].sort((a,b) => a.time-b.time);
}

/** Reposition an entire animated path when the ordinary Position controls change. */
export function repositionMotion(value: Record<string,any>, patch: Record<string,any>, defaultY=.5): Record<string,any> {
  if (!value.keyframes?.length || 'keyframes' in patch) return patch;
  const limits={x:[-.5,1.5,.5],y:[-.5,1.5,defaultY],scale:[.05,5,1],rotation:[-360,360,0],opacity:[0,1,1]};
  const keys=Object.keys(limits).filter(k=>typeof patch[k]==='number');
  if(!keys.length && !('transform' in patch)) return patch;
  let points:Record<string,any>[]=value.keyframes.map((p:MotionPoint)=>{
    const next:Record<string,any>={...p};
    for(const key of keys as (keyof typeof limits)[]) {
      const [min,max,fallback]=limits[key];
      const previous=value[key]??fallback;
      next[key]=Math.max(min,Math.min(max,key==='scale'?p[key]*patch[key]/previous:p[key]+patch[key]-previous));
    }
    return next;
  });
  if('transform' in patch) points=repositionTransform(points,value.transform,patch.transform);        // stretch, slant, tilt and blur move the whole path too
  return {...patch,keyframes:points};
}

/** GSAP's ease curves (the runtime plays them with GSAP itself): each family's "in", and out and inOut made from it. */
const BACK = 1.70158;
const bounceOut = (t: number) => t < 1 / 2.75 ? 7.5625 * t * t : t < 2 / 2.75 ? 7.5625 * (t -= 1.5 / 2.75) * t + .75 : t < 2.5 / 2.75 ? 7.5625 * (t -= 2.25 / 2.75) * t + .9375 : 7.5625 * (t -= 2.625 / 2.75) * t + .984375;
const elasticOut = (t: number) => t === 0 || t === 1 ? t : 1 + 2 ** (-10 * t) * Math.sin((t - .3 / 4) * (2 * Math.PI) / .3);
const IN: Record<string, (t: number) => number> = {
  power1: t => t ** 2, power2: t => t ** 3, power3: t => t ** 4, power4: t => t ** 5, sine: t => 1 - Math.cos(t * Math.PI / 2),
  expo: t => t === 0 ? 0 : 2 ** (10 * (t - 1)), circ: t => 1 - Math.sqrt(1 - t * t), back: t => t * t * ((BACK + 1) * t - BACK),
  elastic: t => 1 - elasticOut(1 - t), bounce: t => 1 - bounceOut(1 - t),
};
/** How far along a stretch is at t (0..1) for a point's ease: ours or a GSAP name. */
export function easeAt(ease: string | undefined, t: number): number {
  if (ease === "hold") return t < 1 ? 0 : 1;
  if (ease === "smooth") return (1 - Math.cos(Math.PI * t)) / 2;
  if (ease === "in") return t * t * t;
  if (ease === "out") return 1 - (1 - t) ** 3;
  const m = /^([a-z0-9]+)\.(in|out|inOut)$/.exec(ease ?? "");
  const f = m && IN[m[1]];
  if (!f) return t;                                                          // linear, none, anything unknown
  return m![2] === "in" ? f(t) : m![2] === "out" ? 1 - f(1 - t) : t < .5 ? f(2 * t) / 2 : 1 - f(2 * (1 - t)) / 2;
}

/** Same easing and absolute clock as the exported GSAP animation. */
export function sampleMotion(points: MotionPoint[], time: number, fallback: MotionPoint, frame: [number, number] = [1080, 1920]): MotionPoint {
  if (!points.length) return {...fallback,time};
  if (time <= points[0].time) return {...points[0],time};
  const i = points.findIndex(p => p.time >= time);
  if (i < 0) return {...points[points.length-1],time};
  const a=points[i-1], b=points[i], t=(time-a.time)/(b.time-a.time);
  const u=easeAt(b.ease,t);
  const result={...b,time};
  for (const key of Object.keys(POINT_KEYS) as (keyof typeof POINT_KEYS)[]) {
    const from=(a as any)[key]??POINT_KEYS[key][2], to=(b as any)[key]??POINT_KEYS[key][2];
    (result as any)[key]=from+(to-from)*u;
  }
  const bend=b.curve??0;                                       // a curved way: off the straight one by 2u(1-u)·(control - middle), as vt-keyframes.js draws it
  if(bend>0) {
    const [W,H]=frame, dx=(b.x-a.x)*W, dy=(b.y-a.y)*H, len=Math.hypot(dx,dy);
    if(len>0.5) { const k=2*u*(1-u)*bend/4*len; result.x+=(dy/len*k)/W; result.y+=(-dx/len*k)/H; }
  }
  return result;
}

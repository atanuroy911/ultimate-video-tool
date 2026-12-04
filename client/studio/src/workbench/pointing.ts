// Pointing the assistant at something (W13.3; moved out of the editor page in W8.6): Alt-drag a region of the picture, Shift-drag a stretch of
// the ruler, "Add to AI chat" on a clip, "Ask the assistant about this" on a scene, and Ctrl+L (askRef: the selected element, else the scene).
// Also what @ offers in the message boxes (W10.3).
import { useEffect, useRef } from "react";
import { setMentionItems } from "../assistant/mention";
import type { Review } from "../review/useReview";
import type { MediaItem, SceneTime } from "../types";
import { selection } from "./selection";

export const ELEMENT_NAME: Record<string, string> = { value_card: "Value card", big_number: "Number", icon_row: "Icons", bar_chart: "Bar chart", media_frame: "Picture or video", speaker_card: "Speaker", cartoon: "Cartoon", story: "Story cartoon" };

type Ref = Record<string, unknown>;

export function usePointing({ r, media, time, canvas, timeOf, point: pointNow }: {
  r: Review; media: MediaItem[] | null | undefined; time: number; canvas: { width: number; height: number }; timeOf: Map<string, SceneTime>; point: (ref: Ref | null) => void;
}) {
  const point = useRef(pointNow);
  point.current = pointNow;
  const askRef = useRef<(sid?: string) => Record<string, unknown> | null>(() => null);
  const regionNow = useRef({ t: 0, scene: "" as string, w: 1080, h: 1920 });
  useEffect(() => {                                                      // W13.3: hold Alt and drag on the picture to point the assistant at a region
    const down = (e: PointerEvent) => {
      if (!e.altKey || e.button !== 0) return;
      const phone = (e.target as HTMLElement | null)?.closest?.(".ed-canvas .phone") as HTMLElement | null;
      if (!phone) return;
      e.preventDefault(); e.stopPropagation();
      const r0 = phone.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY;
      const box = document.createElement("div");
      box.className = "vt-region-box";
      document.body.appendChild(box);
      const place = (x1: number, y1: number) => Object.assign(box.style, { left: `${Math.min(x0, x1)}px`, top: `${Math.min(y0, y1)}px`, width: `${Math.abs(x1 - x0)}px`, height: `${Math.abs(y1 - y0)}px` });
      place(x0, y0);
      const move = (ev: PointerEvent) => place(ev.clientX, ev.clientY);
      const up = (ev: PointerEvent) => {
        window.removeEventListener("pointermove", move, true); window.removeEventListener("pointerup", up, true); box.remove();
        const { t, scene, w, h } = regionNow.current;
        const fx = (x: number) => Math.max(0, Math.min(1, (x - r0.left) / Math.max(1, r0.width))), fy = (y: number) => Math.max(0, Math.min(1, (y - r0.top) / Math.max(1, r0.height)));
        const bx = Math.round(Math.min(fx(x0), fx(ev.clientX)) * w), by = Math.round(Math.min(fy(y0), fy(ev.clientY)) * h);
        const bw = Math.round(Math.abs(fx(ev.clientX) - fx(x0)) * w), bh = Math.round(Math.abs(fy(ev.clientY) - fy(y0)) * h);
        if (bw < 8 || bh < 8) return;
        const clock = `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;
        point.current({ kind: "region", scene, t: +t.toFixed(2), box: { x: bx, y: by, w: bw, h: bh }, label: `Region at ${clock}` });
      };
      window.addEventListener("pointermove", move, true); window.addEventListener("pointerup", up, true);
    };
    window.addEventListener("pointerdown", down, true);
    return () => window.removeEventListener("pointerdown", down, true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {                                                      // Shift-drag on the timeline's ruler: a stretch of time
    const on = (e: Event) => {
      const { from, to } = (e as CustomEvent<{ from: number; to: number }>).detail;
      const c = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;
      point.current({ kind: "range", from: +from.toFixed(2), to: +to.toFixed(2), label: `${c(from)}–${c(to)}` });
    };
    window.addEventListener("vt-ask-range", on);
    return () => window.removeEventListener("vt-ask-range", on);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {                                                      // the New timeline's "Add to AI chat" on a clip: the same pill as Ctrl+L
    const on = (e: Event) => {
      const ref = (e as CustomEvent<{ kind: string; name?: string; metadata?: { itemId?: string; fps?: number; timelineFrameStart?: number; timelineFrameEnd?: number } }>).detail;
      const m = ref?.metadata;
      if (!m) return;
      const id = m.itemId ?? "";
      const scene = /^scene:(.+)$/.exec(id), el = /^el:(.+):(\d+)$/.exec(id);
      if (scene) { point.current(askRef.current(scene[1])); return; }
      const fps = m.fps || 30, from = (m.timelineFrameStart ?? 0) / fps, to = (m.timelineFrameEnd ?? m.timelineFrameStart ?? 0) / fps;
      if (el) {
        const sc = askRef.current(el[1]);
        const n = (r.plan?.scenes ?? []).findIndex((s) => s.id === el[1]) + 1;
        if (sc) point.current({ kind: "element", scene: el[1], index: +el[2], from: +from.toFixed(2), to: +to.toFixed(2), label: `${ref.name || "element"} in scene ${n}`.slice(0, 120) });
        return;
      }
      if (to - from < 0.05) return;
      const c = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;
      point.current({ kind: "range", from: +from.toFixed(2), to: +to.toFixed(2), label: `${ref.name ? `${ref.name}, ` : ""}${c(from)}–${c(to)}`.slice(0, 120) });
    };
    window.addEventListener("cc:selection-ref", on);
    return () => window.removeEventListener("cc:selection-ref", on);
  }, [r.plan]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {                                                      // "Ask the assistant about this" from a scene's menu
    const on = (e: Event) => point.current(askRef.current((e as CustomEvent<string>).detail));
    window.addEventListener("vt-ask-scene", on);
    return () => window.removeEventListener("vt-ask-scene", on);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  { const c = canvas; regionNow.current = { t: time, scene: r.timing.scenes.find((s) => time >= s.start && time < s.end)?.id ?? "", w: c.width, h: c.height }; }
  askRef.current = (only?: string) => {                      // what Ctrl+L points at: the selected element, else the selected scene (or the scene a menu named)
    const { selEl, selected } = selection.get();
    const sid = only ?? selEl?.scene ?? selected;
    if (!sid) return null;
    const t = timeOf.get(sid) as { start?: number; end?: number } | undefined;
    const span = t && t.start != null && t.end != null ? { from: +t.start.toFixed(2), to: +t.end.toFixed(2) } : {};
    const n = (r.plan?.scenes ?? []).findIndex((s) => s.id === sid) + 1;
    if (selEl && !only) {
      const el = (r.plan?.scenes ?? []).find((s) => s.id === sid)?.elements?.[selEl.index] as { type?: string; text?: string } | undefined;
      return { kind: "element", scene: sid, index: selEl.index, ...span, label: `${el?.text || ELEMENT_NAME[el?.type ?? ""] || el?.type || "element"} in scene ${n}`.slice(0, 120) };
    }
    return { kind: "scene", scene: sid, ...span, label: `Scene ${n}` };
  };
  useEffect(() => {                                                      // W10.3: what @ offers in the message boxes: the scenes, the media, then each scene's elements
    const c = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
    const scenes = (r.plan?.scenes ?? []).flatMap((s) => {
      const ref = askRef.current(s.id);
      const t = r.timing.scenes.find((x) => x.id === s.id);
      return ref ? [{ key: `scene:${s.id}`, group: "Scene", label: String(ref.label), hint: t ? `${c(t.start)}–${c(t.end)}` : undefined, ref }] : [];
    });
    const pics = (media ?? []).map((m) => ({ key: `media:${m.id}`, group: m.kind === "image" ? "Picture" : "Clip", label: (m.caption || m.id).slice(0, 80),
      ref: { kind: "media", media: m.id, label: (m.caption || m.id).slice(0, 120) } }));
    const elements = (r.plan?.scenes ?? []).flatMap((s, n) => {           // then what is on screen in each scene, found by its words or its scene
      const t = r.timing.scenes.find((x) => x.id === s.id);
      return (s.elements ?? []).map((el, index) => {
        const e = el as { type?: string; text?: string };
        const name = String(e.text || ELEMENT_NAME[e.type ?? ""] || (e.type ?? "element").replace(/_/g, " ").replace(/^./, (ch) => ch.toUpperCase())).slice(0, 80);
        return { key: `el:${s.id}:${index}`, group: "On screen", label: name, hint: `Scene ${n + 1}`,
          ref: { kind: "element", scene: s.id, index, ...(t ? { from: +t.start.toFixed(2), to: +t.end.toFixed(2) } : {}), label: `${name} in scene ${n + 1}`.slice(0, 120) } };
      });
    });
    setMentionItems([...scenes, ...pics, ...elements]);
    return () => setMentionItems([]);
  }, [r.plan, r.timing.scenes, media]); // eslint-disable-line react-hooks/exhaustive-deps
  return askRef;
}

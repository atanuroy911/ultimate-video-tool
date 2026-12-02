// What a style set in HyperFrames' Design panel means for one of our elements (PLAN-ONE-EDITOR E1): the element's own field where it has one
// (lettering colour, letter spacing, opacity, blur, blend), else its `css` looks (fill, border, corners, shadow, font...); null for anything else.
import type { El } from "../types";
import { BLENDS, tidy } from "./transformMath.ts";

/** The looks any element can take as CSS on its box (server/vt/schema.py DESIGN_CSS; the server checks them again). */
export const DESIGN_CSS = new Set([
  "color", "background-color", "background-image", "border-width", "border-style", "border-color", "border-radius", "box-shadow", "text-shadow",
  "backdrop-filter", "overflow", "padding", "font-family", "font-size", "font-weight", "font-style", "line-height", "text-align", "text-transform",
  "text-decoration-line", "-webkit-text-stroke-width", "-webkit-text-stroke-color",
]);
const BAD = /url\s*\(|expression\s*\(|javascript:|image-set|element\s*\(|[;{}<>\\@]|\/\*/i;

/** The element's css map with one property set (or removed when the value is empty or a reset). */
function withCss(el: El, prop: string, value: string): Partial<El> | null {
  if (!DESIGN_CSS.has(prop) || value.length > 300 || BAD.test(value)) return null;
  const css = { ...((el as any).css ?? {}) } as Record<string, string>;
  if (!value || value === "initial" || value === "unset" || value === "inherit") delete css[prop]; else css[prop] = value;
  return { css: Object.keys(css).length ? css : null } as Partial<El>;
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const round = (n: number, digits = 4) => Math.round(n * 10 ** digits) / 10 ** digits;

/** #rrggbb from #rgb, #rrggbb, #rrggbbaa or rgb()/rgba(); null for anything else (gradients, var(), named colours). */
export function hexOf(value: string): string | null {
  const v = value.trim().toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(v);
  if (m) return "#" + m[1].split("").map((c) => c + c).join("");
  m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(v);
  if (m) return "#" + m[1];
  m = /^rgba?\(\s*(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)/.exec(v);
  if (m) return "#" + m.slice(1, 4).map((n) => clamp(Math.round(Number(n)), 0, 255).toString(16).padStart(2, "0")).join("");
  return null;
}

export function styleToFields(prop: string, value: string, el: El, fields: Record<string, unknown>, ctx: { fontSize: number }): Partial<El> | null {
  const v = value.trim();
  const has = (f: string) => f in fields;
  const look = (patch: Record<string, unknown>) => ({ transform: tidy({ ...((el as any).transform ?? {}), ...patch }) }) as Partial<El>;
  switch (prop) {
    case "color": {
      if (!has("ink")) return withCss(el, prop, v);
      if (!v || v === "inherit" || v === "initial") return { ink: null } as Partial<El>;     // follows the theme again
      const hex = hexOf(v);
      return hex ? ({ ink: hex } as Partial<El>) : withCss(el, prop, v);
    }
    case "letter-spacing": {
      if (!has("letter_spacing")) return null;
      if (v === "normal" || !v) return { letter_spacing: 0 } as Partial<El>;
      const n = parseFloat(v);
      if (!Number.isFinite(n)) return null;
      const em = v.endsWith("em") ? n : n / (ctx.fontSize || 16);
      return { letter_spacing: round(clamp(em, -0.08, 0.3), 3) } as Partial<El>;
    }
    case "opacity": {
      const n = v.endsWith("%") ? parseFloat(v) / 100 : parseFloat(v);
      return Number.isFinite(n) ? ({ opacity: round(clamp(n, 0, 1), 3) } as Partial<El>) : null;
    }
    case "filter": {
      if (!v || v === "none") return look({ blur: 0 });
      const m = /^blur\(\s*(\d+(?:\.\d+)?)px\s*\)$/.exec(v);
      return m ? look({ blur: round(clamp(Number(m[1]), 0, 60), 2) }) : null;
    }
    case "mix-blend-mode":
      return BLENDS.some(([id]) => id === v) ? look({ blend: v }) : null;
    default:
      return withCss(el, prop, v);
  }
}

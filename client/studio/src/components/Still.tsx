import { useEffect, useRef, useState } from "react";

/** A small still of a picture or a clip, for a tile. The browser keeps a decoded picture at its full size and a player for every <video>, however small they are
 *  shown: a library of 20 clips and 10 photos held 430 MB of graphics memory that way (PLAN-RUST R5). Here the file is opened once, when its tile comes into view,
 *  drawn small, and let go; the same file is not opened again while the app is open. What cannot be drawn small is shown as it is, as before. */
const SIDE = 640, SOFT = 64, AT_ONCE = 2, KEEP = 500, PATIENCE = 12000;
type Made = string | null | undefined;                                     // a small picture; null: it could not be made; undefined: nobody was waiting any more
const made = new Map<string, Promise<Made>>();
let busy = 0;
const waiting: { go: () => void; wanted: () => boolean }[] = [];

/** One at a time, almost: a library that opens thirty files together would hold them all for that moment. A tile that is gone before its turn is passed over. */
function turn(wanted: () => boolean): Promise<boolean> {
  return new Promise((ok) => { waiting.push({ go: () => ok(true), wanted: () => wanted() || (ok(false), false) }); next(); });
}
function next() {
  while (busy < AT_ONCE && waiting.length) { const w = waiting.shift()!; if (w.wanted()) { busy++; w.go(); } }
}

function draw(from: CanvasImageSource, w: number, h: number, soft = 0): Promise<string | null> {
  const k = soft ? SOFT / w : Math.min(1, SIDE / Math.max(w, h)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  const g = c.getContext("2d")!;
  if (soft) g.filter = `blur(${SOFT * soft}px) saturate(1.7)`;                  // a blur of the page's own is worked out on a full-size picture, again and again: 40 MB for the light on the home page
  g.drawImage(from, 0, 0, c.width, c.height);
  return new Promise((ok) => c.toBlob((b) => { c.width = c.height = 0; ok(b ? URL.createObjectURL(b) : null); }, soft ? "image/png" : "image/webp", 0.82));      // webp keeps a cut-out's see-through parts
}

async function ofPicture(url: string, soft: number): Promise<string | null> {
  const r = await fetch(url, { signal: AbortSignal.timeout(PATIENCE) });
  if (!r.ok) return null;
  const whole = await createImageBitmap(await r.blob());
  try { return await draw(whole, whole.width, whole.height, soft); } finally { whole.close(); }
}

async function ofClip(url: string, at: number): Promise<string | null> {
  const v = document.createElement("video");
  v.muted = true; v.preload = "auto"; v.playsInline = true;
  let late = 0;
  try {
    await new Promise<void>((ok, bad) => { v.onloadeddata = () => ok(); v.onerror = () => bad(new Error("not a clip this browser plays")); late = window.setTimeout(() => bad(new Error("too slow")), PATIENCE); v.src = url; });
    const t = Math.min(at, (v.duration || 0) / 2);
    if (t > 0.05 && Number.isFinite(t)) await new Promise<void>((ok) => { v.onseeked = () => ok(); window.setTimeout(ok, 3000); v.currentTime = t; });
    return v.videoWidth ? await draw(v, v.videoWidth, v.videoHeight) : null;
  } finally { clearTimeout(late); v.onloadeddata = v.onerror = v.onseeked = null; v.removeAttribute("src"); v.load(); }                                            // lets go of the player at once
}

function still(url: string, clip: boolean, at: number, soft: number, wanted: () => boolean): Promise<Made> {
  const key = `${url}|${at}|${soft}`, had = made.get(key);
  if (had) return had;
  const p = (async () => {
    if (!(await turn(wanted))) { made.delete(key); return undefined; }
    try { return clip ? await ofClip(url, at) : await ofPicture(url, soft); } catch { return null; } finally { busy--; next(); }
  })();
  made.set(key, p);
  if (made.size > KEEP) { const [old, gone] = made.entries().next().value!; made.delete(old); gone.then((u) => u && URL.revokeObjectURL(u)); }
  return p;
}

/** `at`: the second of a clip that is shown. `soft`: a picture out of focus, by this part of its width, to lie behind something; never shown sharp instead. */
export function Still({ src, clip = false, at = 0, soft = 0, alt = "", className }: { src: string; clip?: boolean; at?: number; soft?: number; alt?: string; className?: string }) {
  const place = useRef<HTMLSpanElement>(null);
  const [got, setGot] = useState<{ src: string; url: string | null } | null>(null);
  const done = got?.src === src;
  useEffect(() => {
    if (done || !place.current) return;
    let here = true;
    const eye = new IntersectionObserver((seen) => {
      if (!seen.some((e) => e.isIntersecting)) return;
      eye.disconnect();
      (async () => {
        let url: Made;
        while (here && url === undefined) url = await still(src, clip, at, soft, () => here);               // undefined: the tile that asked first is gone; ask again
        if (here) setGot({ src, url: url ?? null });
      })();
    }, { rootMargin: "300px" });
    eye.observe(place.current);
    return () => { here = false; eye.disconnect(); };
  }, [src, clip, at, soft, done]);
  if (!done) return <span ref={place} className={className ?? "u-display-block u-w-full u-h-full"} role={alt ? "img" : undefined} aria-label={alt || undefined} data-still="waiting" />;
  if (got.url) return <img className={className} src={got.url} alt={alt} aria-hidden={!alt || undefined} data-still="small" />;
  if (soft) return null;
  return clip ? <video src={at ? `${src}#t=${at}` : src} muted playsInline preload="metadata" aria-hidden={!alt || undefined} aria-label={alt || undefined} /> : <img src={src} alt={alt} loading="lazy" />;
}

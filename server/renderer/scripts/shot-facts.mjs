// What a drawn scene (a shot) shows and when: node shot-facts.mjs <chrome> <built shot folder>. Plays the shot's paused timeline in a headless browser and prints one JSON line:
// {duration, texts: [{id, text, at, until}], shapes: [ids], changes: [seconds at which something starts to move, arrive or leave], faults: [{t, says}]}.
// The quality check and the director's look read it: a shot is one flat video to them otherwise. It changes nothing.
import path from "node:path";
import { pathToFileURL } from "node:url";
import puppeteer from "puppeteer-core";

const [, , chrome, dir] = process.argv;
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox", "--disable-gpu", "--allow-file-access-from-files",
  "--font-render-hinting=none", "--disable-lcd-text", "--force-device-scale-factor=1", "--force-color-profile=srgb"] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1920, height: 1920 });
  await page.goto(pathToFileURL(path.join(dir, "index.html")).href, { waitUntil: "load" });
  await page.waitForFunction(() => window.__timelines && Object.keys(window.__timelines).length > 0, { timeout: 10000 });
  await page.evaluate(() => document.fonts.ready);
  const out = await page.evaluate(() => {
    const root = document.querySelector("[data-composition-id]");
    const W = Number(root.dataset.width), H = Number(root.dataset.height), D = Number(root.dataset.duration);
    const tl = window.__timelines[root.dataset.compositionId] || Object.values(window.__timelines)[0];
    const STEP = 0.1, CAPTIONS = 0.82, SMALL = 34;
    const all = Array.from(root.querySelectorAll("*")).filter((e) => !["SCRIPT", "STYLE", "DEFS"].includes(e.tagName));
    const named = Array.from(root.querySelectorAll("[data-vt-id]"));
    const textOf = (e) => (e.textContent || "").trim().replace(/\s+/g, " ");
    const texts = named.filter((e) => textOf(e) && !e.querySelector("[data-vt-id]") && !(e.tagName === "svg" || e.tagName === "SVG"));
    const boxes = named.filter((e) => !texts.includes(e) && !(e instanceof SVGElement));
    const id = (e) => e.getAttribute("data-vt-id");
    const strength = (e) => { let o = 1; for (let n = e; n && n !== document; n = n.parentElement) { const s = getComputedStyle(n); if (s.display === "none" || s.visibility === "hidden") return 0; o *= Number(s.opacity); } return o; };
    // where the letters are, not the box around them: a title is often as wide as the frame
    const letters = (e) => { const r = document.createRange(); r.selectNodeContents(e); return Array.from(r.getClientRects()).filter((b) => b.width > 1 && b.height > 1)
      .map((b) => ({ x0: b.left, x1: b.right, y0: b.top + b.height * 0.14, y1: b.bottom - b.height * 0.14 })); };
    const area = (b) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);
    const meet = (a, b) => area({ x0: Math.max(a.x0, b.x0), x1: Math.min(a.x1, b.x1), y0: Math.max(a.y0, b.y0), y1: Math.min(a.y1, b.y1) });
    const shared = (A, B) => A.reduce((n, a) => n + B.reduce((m, b) => m + meet(a, b), 0), 0);
    const total = (A) => A.reduce((n, a) => n + area(a), 0);
    // how much of an element a clip (a text written on from the left) or a closed mask around it lets through, 0 to 1
    const open = (e) => {
      const me = e.getBoundingClientRect(); let b = { x0: me.left, x1: me.right, y0: me.top, y1: me.bottom }; const whole = area(b);
      const cut = (r) => { b = { x0: Math.max(b.x0, r.x0), x1: Math.min(b.x1, r.x1), y0: Math.max(b.y0, r.y0), y1: Math.min(b.y1, r.y1) }; };
      for (let n = e; n && n !== root.parentElement; n = n.parentElement) {
        const s = getComputedStyle(n), r = n.getBoundingClientRect(), m = /^inset\(([^)]*)\)/.exec(s.clipPath);
        if (m) {
          const v = m[1].split(" round ")[0].trim().split(/\s+/), side = [v[0], v[1] ?? v[0], v[2] ?? v[0], v[3] ?? v[1] ?? v[0]].map((x, i) => x.endsWith("%") ? parseFloat(x) / 100 * (i % 2 ? r.width : r.height) : parseFloat(x));
          cut({ x0: r.left + side[3], x1: r.right - side[1], y0: r.top + side[0], y1: r.bottom - side[2] });
        }
        if (n !== e && s.overflowX !== "visible") cut({ x0: r.left, x1: r.right, y0: r.top, y1: r.bottom });
      }
      return whole > 0 ? area(b) / whole : 1;
    };
    const seen = (e) => strength(e) > 0.5 && open(e) > 0.6 && letters(e).some((b) => area(b) > 20 && meet(b, { x0: 0, x1: W, y0: 0, y1: H }) > area(b) * 0.5);
    const rgb = (c) => { const k = /color\(srgb ([^)]+)\)/.exec(c); if (k) { const p = k[1].split(/[ /]+/).map(Number); return { c: p.slice(0, 3).map((v) => v * 255), a: p[3] === undefined ? 1 : p[3] }; }
      const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return null; const p = m[1].split(/[ ,/]+/).map(Number); return { c: p.slice(0, 3), a: p[3] === undefined ? 1 : p[3] }; };
    const light = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const contrast = (a, b) => { const x = light(a), y = light(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const state = () => all.map((e) => { const b = e.getBoundingClientRect(), s = getComputedStyle(e);
      return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height), Math.round(s.opacity * 50), s.strokeDashoffset, s.fill, s.backgroundColor, s.clipPath, s.transform.slice(0, 40), e.children.length ? "" : e.textContent].join(); }).join("|");

    const spans = new Map(texts.map((e) => [e, { id: id(e), text: textOf(e).slice(0, 200), at: null, until: null }]));
    const changes = [], still = [], bare = [];
    const leaves = named.filter((e) => !named.some((o) => o !== e && e.contains(o)));
    // a line that is drawn stroke by stroke is not there yet while its dash is pushed off its whole length
    const inked = (e) => { const g = (e instanceof SVGGeometryElement ? [e] : []).concat(Array.from(e.querySelectorAll("path,line,polyline,polygon,rect,circle,ellipse")));
      return !g.length || g.some((x) => { const s = getComputedStyle(x), dash = parseFloat(s.strokeDasharray); return strength(x) >= 0.25 && !(dash > 0 && (s.fill === "none" || Number(s.fillOpacity) === 0) && Math.abs(parseFloat(s.strokeDashoffset)) >= dash * 0.93); }); };
    const shows = (e) => { if (strength(e) < 0.25 || !inked(e)) return false; if (texts.includes(e)) return seen(e); const r = e.getBoundingClientRect();
      return Math.max(r.width, r.height) > 8 && r.right > 0 && r.bottom > 0 && r.left < W && r.top < H && !(r.width >= W * 0.98 && r.height >= H * 0.98) && open(e) > 0.05; };
    let before = null, moving = false, since = 0;
    const steps = Math.min(1200, Math.floor((D - 0.02) / STEP));
    for (let i = 0; i <= steps; i++) {
      const t = i * STEP; tl.time(t);
      const now = state();
      for (const [e, s] of spans) { const on = seen(e); if (on && s.at === null) { s.at = t; s.text = textOf(e).slice(0, 200); } if (on) { s.until = t; if (/\d/.test(textOf(e))) s.text = textOf(e).slice(0, 200); } }
      if (!leaves.some(shows)) { const last = bare[bare.length - 1]; if (last && t - last[1] < STEP * 1.5) last[1] = t; else bare.push([t, t]); }
      const change = before !== null && now !== before;
      if (change && !moving) { changes.push(t - STEP); if (i > 1) still.push(t - STEP); since = t - STEP; }
      else if (change && t - since >= 1) { changes.push(t); since = t; }          // a long move is something to look at all the way
      moving = change; before = now;
    }
    still.push(steps * STEP);

    const faults = [], told = new Set();
    const say = (t, key, says) => { if (!told.has(key)) { told.add(key); faults.push({ t: Math.round(t * 100) / 100, says }); } };
    for (const [a, b] of bare) if (b - a >= 0.3) say(a, "bare" + a, `the frame is empty for ${(b - a + STEP).toFixed(1)} s (${a.toFixed(1)} to ${(b + STEP).toFixed(1)} s): let the next thing arrive while the last one leaves`);
    for (const t of still) {
      tl.time(t);
      const on = texts.filter(seen).map((e) => ({ e, id: id(e), b: letters(e) }));
      on.forEach((a, i) => {
        const x0 = Math.min(...a.b.map((b) => b.x0)), x1 = Math.max(...a.b.map((b) => b.x1)), y0 = Math.min(...a.b.map((b) => b.y0)), y1 = Math.max(...a.b.map((b) => b.y1));
        if (x0 < -4 || y0 < -4 || x1 > W + 4 || y1 > H + 4) say(t, "out" + a.id, `the text "${a.id}" runs out of the frame`);
        else if (y1 > H * CAPTIONS) say(t, "cap" + a.id, `the text "${a.id}" reaches into the bottom fifth, where the captions are`);
        const box = a.e.getBoundingClientRect(), size = parseFloat(getComputedStyle(a.e).fontSize) * (a.e.offsetHeight ? box.height / a.e.offsetHeight : 1);
        if (!(a.e instanceof SVGElement) && size < SMALL) say(t, "small" + a.id, `the text "${a.id}" is ${Math.round(size)} px, too small for a phone (${SMALL} px at least, 44 is better)`);
        on.slice(i + 1).forEach((b) => { if (shared(a.b, b.b) > 0.06 * Math.min(total(a.b), total(b.b))) say(t, "tt" + a.id + b.id, `the texts "${a.id}" and "${b.id}" are drawn over each other`); });
        const ink = rgb(getComputedStyle(a.e).color);
        for (const s of boxes) {
          if (s.contains(a.e) || strength(s) < 0.5) continue;
          const bg = rgb(getComputedStyle(s).backgroundColor), r = s.getBoundingClientRect();
          if (!bg || bg.a < 0.5 || r.width < 6 || r.height < 6 || (r.width >= W * 0.98 && r.height >= H * 0.98)) continue;
          const part = shared(a.b, [{ x0: r.left, x1: r.right, y0: r.top, y1: r.bottom }]) / Math.max(1, total(a.b));
          if (part > 0.1 && part < 0.9) say(t, "edge" + a.id, `the text "${a.id}" sits across the edge of "${id(s)}": put it wholly beside or wholly inside`);
          else if (part >= 0.9 && ink && contrast(ink.c, bg.c) < 3 && (s.compareDocumentPosition(a.e) & Node.DOCUMENT_POSITION_FOLLOWING)) say(t, "faint" + a.id, `the text "${a.id}" is hard to read on "${id(s)}" (their colours are too close)`);
        }
      });
    }
    // how much of the frame the finished picture uses, down to where the captions begin
    tl.time(steps * STEP);
    const parts = named.filter((e) => strength(e) > 0.3 && !named.some((o) => o !== e && e.contains(o))).flatMap((e) => texts.includes(e) ? letters(e) : [e.getBoundingClientRect()].map((b) => ({ x0: b.left, x1: b.right, y0: b.top, y1: b.bottom })))
      .filter((b) => area(b) > 20 && !(b.x1 - b.x0 >= W * 0.98 && b.y1 - b.y0 >= H * 0.6));
    if (parts.length) {
      const w = (Math.min(W, Math.max(...parts.map((b) => b.x1))) - Math.max(0, Math.min(...parts.map((b) => b.x0)))) / W, h = (Math.min(H, Math.max(...parts.map((b) => b.y1))) - Math.max(0, Math.min(...parts.map((b) => b.y0)))) / (H * CAPTIONS);
      if (w * h < 0.42) say(steps * STEP, "tiny", `the whole drawing uses only ${Math.round(w * 100)}% of the width and ${Math.round(Math.min(1, h) * 100)}% of the height above the captions: draw it larger`);
    }
    // the colour the drawing stands on, when it is its own and not the style's ground
    const ground = [root, document.body, document.documentElement].map((e) => getComputedStyle(e)).find((s) => s.backgroundImage !== "none" || (rgb(s.backgroundColor) || { a: 0 }).a > 0);
    const background = ground && !ground.backgroundImage.includes("stage-") ? ground.backgroundColor : null;
    const r2 = (n) => n === null ? null : Math.round(n * 100) / 100;
    return { duration: D, background, texts: Array.from(spans.values()).filter((s) => s.at !== null).map((s) => ({ ...s, at: r2(s.at), until: r2(s.until) })), shapes: named.filter((e) => !texts.includes(e)).map(id),
      changes: Array.from(new Set(changes.map(r2))), faults };
  });
  console.log(JSON.stringify(out));
} finally {
  await browser.close();
}

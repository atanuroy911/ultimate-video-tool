// What a drawn scene shows and when, measured inside its page (shot-facts.mjs says what comes out). It runs in the page: nothing from outside is in reach.
// Called by shot-facts.mjs and by the engine's own browser (server/vt/render/frames.py).
export function shotFacts() {
  if (window.VTStage) window.VTStage.quiet = true;                      // where the 3D things are is asked, not what they look like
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
  // of a text whose words arrive one by one (st.words of the 3D stage), only the words that are there
  // and the letters themselves: some faces (Anek Bangla) keep so much room above and below that two lines well apart were called "drawn over each other"
  const pen = document.createElement("canvas").getContext("2d"), inks = new Map();
  const ink = (n) => { const s = getComputedStyle(n), font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`, key = font + "|" + n.textContent;
    if (!inks.has(key)) { pen.font = font; const m = pen.measureText(n.textContent.trim()), h = m.fontBoundingBoxAscent + m.fontBoundingBoxDescent;
      const cut = [(m.fontBoundingBoxAscent - m.actualBoundingBoxAscent) / h, (m.fontBoundingBoxDescent - m.actualBoundingBoxDescent) / h];
      inks.set(key, cut.every((v) => v > -0.5 && v < 0.9) && cut[0] + cut[1] < 0.95 ? cut : [0.14, 0.14]); }
    return inks.get(key); };
  const letters = (e) => { const parts = e.querySelectorAll("[data-word]"), r = document.createRange(), of = (n) => { r.selectNodeContents(n); const [up, down] = ink(n); return Array.from(r.getClientRects()).map((b) => ({ left: b.left, right: b.right, width: b.width, height: b.height, top: b.top + b.height * up, bottom: b.bottom - b.height * down })); };
    return (parts.length ? Array.from(parts).filter((w) => Number(getComputedStyle(w).opacity) > 0.5).flatMap(of) : of(e)).filter((b) => b.width > 1 && b.height > 1)
    .map((b) => ({ x0: b.left, x1: b.right, y0: b.top, y1: b.bottom })); };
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
  // the coloured boxes a text stands on: its own ground, and those behind single words (st.words fills them from the left)
  const plates = (e) => [e, ...e.querySelectorAll("*")].flatMap((n) => { const s = getComputedStyle(n), b = n.getBoundingClientRect(), bg = rgb(s.backgroundColor), wide = parseFloat(s.backgroundSize);
    const part = bg && bg.a >= 0.5 ? 1 : s.backgroundImage.includes("gradient") ? (s.backgroundSize.trim().split(" ")[0].endsWith("%") ? Math.min(1, wide / 100) : 1) : 0;
    return part > 0 && strength(n) > 0.5 && b.width > 1 && b.height > 1 ? [{ x0: b.left, x1: b.left + b.width * part, y0: b.top, y1: b.bottom }] : []; });
  const state = () => all.map((e) => { const b = e.getBoundingClientRect(), s = getComputedStyle(e);
    return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height), Math.round(s.opacity * 50), s.strokeDashoffset, s.fill, s.backgroundColor, s.clipPath, s.transform.slice(0, 40), e.children.length ? "" : e.textContent].join(); }).join("|");

  const spans = new Map(texts.map((e) => [e, { id: id(e), text: textOf(e).slice(0, 200), at: null, until: null, low: 0 }]));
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
      const span = spans.get(a.e); span.low = Math.max(span.low, Math.round((y1 / H) * 100) / 100);          // how far down it stands: who knows where this video has its captions compares
      const box = a.e.getBoundingClientRect(), size = parseFloat(getComputedStyle(a.e).fontSize) * (a.e.offsetHeight ? box.height / a.e.offsetHeight : 1);
      if (!(a.e instanceof SVGElement) && size < SMALL) say(t, "small" + a.id, `the text "${a.id}" is ${Math.round(size)} px, too small for a phone (${SMALL} px at least, 44 is better)`);
      on.slice(i + 1).forEach((b) => { if (shared(a.b, b.b) > 0.06 * Math.min(total(a.b), total(b.b))) say(t, "tt" + a.id + b.id, `the texts "${a.id}" and "${b.id}" are drawn over each other`); });
      for (const s of boxes) {                                             // a phone, a laptop or a sheet of the 3D stage has no colour of its own to measure: words over it are words over a picture
        if (!["phone", "laptop", "card"].includes(s.dataset.stage) || strength(s) < 0.5) continue;
        const r = s.getBoundingClientRect(), over = [{ x0: r.left, x1: r.right, y0: r.top, y1: r.bottom }], part = shared(a.b, over) / Math.max(1, total(a.b));
        if (r.width > 6 && part <= 0.04 && plates(a.e).some((p) => shared([p], over) > 0.04 * area(p))) say(t, "plate" + a.id + id(s), `the coloured box behind the text "${a.id}" runs over "${id(s)}": move one of them a little further away`);
        if (r.width > 6 && part > 0.04) say(t, "over" + a.id + id(s), `the text "${a.id}" runs over "${id(s)}": move one of them, or make the text narrower`);
      }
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
  // A part lifted off a screen (st.lift) whose edge runs through a line of text: "Today" stood cut in half in two films (2026-12-26). Letters are strokes: thin
  // things that differ from both their sides. An edge along a card's border or through an icon meets none or a few, through a line of text many.
  const WIDE = 720, cutsOf = (im, area) => {
    const c = document.createElement("canvas"); c.width = WIDE; c.height = Math.max(1, Math.round(WIDE * im.naturalHeight / im.naturalWidth));
    const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(im, 0, 0, c.width, c.height);
    const px = g.getImageData(0, 0, c.width, c.height).data, h = c.height, thin = WIDE * 0.022, STRONG = 38;
    const light = (x, y) => { const i = (y * WIDE + x) * 4; return px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11; };
    const strokes = (y, x0, x1) => {                                      // the middles of the thin strokes a row meets
      const turns = []; let low = light(x0, y), high = low, way = 0;
      for (let x = x0 + 1; x <= x1; x++) {
        const v = light(x, y);
        if (way >= 0 && v > high) high = v; if (way <= 0 && v < low) low = v;
        if (way >= 0 && high - v > STRONG) { turns.push(x); way = -1; low = v; } else if (way <= 0 && v - low > STRONG) { turns.push(x); way = 1; high = v; }
      }
      const out = []; for (let i = 1; i < turns.length; i++) if (turns[i] - turns[i - 1] <= thin) { out.push((turns[i] + turns[i - 1]) / 2); i++; }
      return out;
    };
    const [l, t, r, b] = area, X = (v) => Math.min(WIDE - 1, Math.max(0, Math.round(v * WIDE))), Y = (v) => Math.min(h - 1, Math.max(0, Math.round(v * h)));
    const level = (y) => strokes(y, X(l), X(r)).length >= 4;
    const upright = (x) => { let run = 0; for (let y = Y(t); y <= Y(b); y++) { const s = strokes(y, Math.max(0, x - 32), Math.min(WIDE - 1, x + 32)); run = s.some((v) => v < x && v > x - 14) && s.some((v) => v >= x && v < x + 14) ? run + 1 : 0; if (run >= 5) return true; } return false; };
    const tight = (at, way, cut) => [0, 4, 8, 12, 16, 20].some((k) => cut(at + k * way));   // letters pressed against the edge look as wrong as cut ones; a capital alone is only a stroke or two, so as deep as the small letters
    // the nearest place, a little further out or in, where a few lines in a row are clear
    const near = (at, size, cut, reach, way) => { for (let d = 1; d <= reach; d++) for (const s of [-1, 1]) { const v = at + d * s; if (v < 2 || v > size - 3) continue; if (![-4, -2].some((k) => cut(v + k * way)) && !tight(v, way, cut)) return Math.round((v / size) * 1000) / 1000; } return null; };
    const out = [];
    for (const [side, v] of [["top", t], ["bottom", b]]) if (v > 0.004 && v < 0.996 && tight(Y(v), side === "top" ? 1 : -1, level)) out.push([side, v, near(Y(v), h, level, Math.round(h * 0.12), side === "top" ? 1 : -1)]);
    for (const [side, v] of [["left", l], ["right", r]]) if (v > 0.004 && v < 0.996 && tight(X(v), side === "left" ? 1 : -1, upright)) out.push([side, v, near(X(v), WIDE, upright, Math.round(WIDE * 0.12), side === "left" ? 1 : -1)]);
    return out;
  };
  // A lifted box went blank when the recording under it moved on to the next page, and a strip with nothing but the word "Text" was lifted as "the headline" (2026-12-29).
  const nearlyEmpty = (im, part) => { const w = 320, h = Math.max(8, Math.min(640, Math.round((w * (part[3] - part[1]) * im.naturalHeight) / ((part[2] - part[0]) * im.naturalWidth)))), c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(im, part[0] * im.naturalWidth, part[1] * im.naturalHeight, (part[2] - part[0]) * im.naturalWidth, (part[3] - part[1]) * im.naturalHeight, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h).data, seen = new Map(); let ground = 0, most = 0;
    for (let i = 0; i < px.length; i += 4) { const k = ((px[i] >> 4) << 8) | ((px[i + 1] >> 4) << 4) | (px[i + 2] >> 4), n = (seen.get(k) || 0) + 1; seen.set(k, n); if (n > most) { most = n; ground = i; } }
    const [r, gr, b] = [px[ground], px[ground + 1], px[ground + 2]]; let ink = 0, x0 = w, x1 = 0; const mx = w * 0.03, my = h * 0.08;
    for (let y = Math.ceil(my); y < h - my; y++) for (let x = Math.ceil(mx); x < w - mx; x++) { const i = (y * w + x) * 4; if (Math.abs(px[i] - r) + Math.abs(px[i + 1] - gr) + Math.abs(px[i + 2] - b) > 90) { ink++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); } }
    return ink < w * h * 0.002 || x1 - x0 < w * 0.2; };
  for (const p of (window.VTStage && window.VTStage.lifts) || []) {
    try {
      const settled = Math.min(p.at + 0.6, p.end), look = [0, 0.33, 0.66, 1].map((k) => settled + (p.end - settled) * k);
      const blank = look.find((t) => { const im = p.picture(t); return im && im.naturalWidth && nearlyEmpty(im, p.area); });
      if (blank !== undefined) say(blank, "bare" + p.id, `the lifted part "${p.id}" shows almost nothing at ${blank.toFixed(1)} s: its area misses what the sentence is about, or the recording has moved on to another page by then. Look at the recording at that second and take the area of the words or picture themselves, and hold the recording on that moment (st.show with a piece that ends before the page changes)`);
      tl.time(p.end); const b = named.find((e) => id(e) === p.id)?.getBoundingClientRect();
      if (b && b.width > 1) for (const [side, by] of [["left", -b.left], ["right", b.right - W], ["top", -b.top], ["bottom", b.bottom - H]]) if (by > 24) say(p.end, "out" + p.id, `the lifted part "${p.id}" runs ${Math.round(by)} px off the ${side} edge of the frame: what is lifted to be read stays wholly inside`);
    } catch { /* a picture that may not be read is not measured */ }
    try {
      const from = Math.min(p.at + 0.6, p.end), all = [0, 0.5, 1].map((k) => { const t = from + (p.end - from) * k, im = p.picture(t); return im && im.naturalWidth ? cutsOf(im, p.area) : []; });
      for (const side of ["top", "bottom", "left", "right"]) {             // a recording may scroll past an edge for a moment: only what stays is said
        const met = all.map((c) => c.find((x) => x[0] === side)).filter(Boolean); if (met.length < 2) continue;
        say(from, "lift" + p.id + side, `the ${side} edge of the lifted part "${p.id}" (${side} ${met[0][1]} in its area) cuts through a line of text on the screen, or touches it` + (met[0][2] === null ? ": choose a part with clear space around it" : `: the nearest clear place is ${met[0][2]}`));
      }
    } catch { /* a picture that may not be read is not measured */ }
  }
  // An app made for a computer, shown whole on a laptop: 13 px letters came out 7 px high in the first film from a real app's recording (2026-12-29), and nobody could read what it was about.
  for (const s of (window.VTStage && window.VTStage.screens) || []) {
    try {
      let widest = 0, at = null, wide = false; const over = [];
      for (const k of [0.25, 0.4, 0.55, 0.7, 0.85, 1]) {
        const t = k === 1 ? steps * STEP : D * k; tl.time(t);
        const w = s.width(), im = s.picture(t), b = s.box.getBoundingClientRect(); if (w <= 0 || b.right <= 0 || b.left >= W) continue;
        if (im && im.naturalWidth > im.naturalHeight * 1.2) { wide = true; if (at === null) at = t; widest = Math.max(widest, w); }
        if (k >= 0.7) over.push([["left", -b.left], ["right", b.right - W]].map(([side, by]) => [side, by / Math.max(1, b.width)]));
      }
      if (wide && !s.lifted() && widest < W * 0.72 && D >= 1.2) say(at, "far" + s.id, `the app on "${s.id}" is ${Math.round(widest)} px wide, so what is written in it is a few pixels high and nobody can read it: lift off the part the sentence is about, st.lift(tl, ${s.id}, { id, area, at, x, y, w: ${Math.round(W * 0.45)} }), with its area read off the recording itself. A somewhat larger ${s.kind} does not help. Only a scene that just introduces the app may stay like this`);
      for (const side of [0, 1]) if (over.length && over.every((o) => o[side][1] > 0.015 && o[side][1] < 0.2)) say(D * 0.7, "sliver" + s.id, `a narrow strip of "${s.id}" is cut off by the ${over[0][side][0]} edge of the frame, which looks like a mistake: bring it wholly inside, or go clearly closer`);
    } catch { /* a scene that is not on the stage yet at that moment */ }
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
}

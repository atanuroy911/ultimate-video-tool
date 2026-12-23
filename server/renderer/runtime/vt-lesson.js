/* Lessons: a formula worked out line by line, and the graph of a function. Both read one plain notation, checked by vt/mathtext.py:
     x = (-b +- sqrt(b^2 - 4ac)) / (2a)     a_1     sum_(i=1)^n i     sin(x)     "words in quotes"
   A piece that is already on the line above travels down to its new place, so the eye keeps hold of it (the idea is Manim's; the code is ours).
   Set in the theme's own type, so a formula on the chalkboard is written in chalk. Only tweens on the video's timeline. */
(function () {
  "use strict";
  const X = typeof window !== "undefined" ? window.VTX : null;
  const GREEK = { alpha: "α", beta: "β", gamma: "γ", delta: "δ", theta: "θ", lambda: "λ", mu: "μ", pi: "π", rho: "ρ", sigma: "σ", phi: "φ", omega: "ω", Delta: "Δ", Sigma: "Σ", Omega: "Ω", infinity: "∞" };
  const FN = ["sin", "cos", "tan", "log", "ln", "exp", "abs", "lim", "max", "min"], BIG = ["sum", "int"];
  const OPS = { "+-": "±", "<=": "≤", ">=": "≥", "!=": "≠", "~=": "≈", "->": "→", "-": "−", "*": "×" };
  const BN = "০১২৩৪৫৬৭৮৯";

  function tokens(src) {
    const out = [], s = String(src).replace(/−/g, "-").replace(/×/g, "*").replace(/÷/g, "/");
    let i = 0;
    while (i < s.length) {
      const rest = s.slice(i);
      let m;
      if ((m = /^\s+/.exec(rest))) { i += m[0].length; continue; }
      if ((m = /^"([^"]*)"/.exec(rest))) out.push({ t: "txt", v: m[1] });
      else if ((m = /^[0-9০-৯]+(?:[.,][0-9০-৯]+)*/.exec(rest))) out.push({ t: "num", v: m[0] });
      else if ((m = /^(\+-|<=|>=|!=|~=|->)/.exec(rest))) out.push({ t: "op", v: m[0] });
      else if ((m = /^[A-Za-z]+/.exec(rest))) {
        const w = m[0];
        if (FN.includes(w)) out.push({ t: "fn", v: w });
        else if (BIG.includes(w)) out.push({ t: "big", v: w });
        else if (w === "sqrt") out.push({ t: "sqrt" });
        else if (GREEK[w]) out.push({ t: "var", v: w });
        else for (const c of w) out.push({ t: "var", v: c });                 // 4ac is 4 times a times c
      } else if ((m = /^[\p{L}\p{M}]+/u.exec(rest))) out.push({ t: "txt", v: m[0] });           // words in Bangla need no quotes
      else { m = [rest[0]]; out.push({ t: "+-*/^_()=<>,!|:%°".includes(rest[0]) ? "op" : "txt", v: rest[0] }); }
      i += m[0].length;
    }
    return out;
  }

  /** The notation as a tree: {t:"row", c:[...]} of num, var, txt, op, fn, big, par, frac, sup, sqrt. It never throws: what it cannot read stays as text. */
  function parse(src) {
    const T = tokens(src);
    let i = 0;
    const isOp = (v) => T[i] && T[i].t === "op" && T[i].v === v;
    function row(close) {
      const c = [];
      while (i < T.length && !(close && isOp(close))) {
        if (isOp("/") && c.length) { i++; c.push({ t: "frac", a: bare(c.pop()), b: bare(atom()) }); continue; }
        c.push(atom());
      }
      return { t: "row", c };
    }
    const bare = (n) => (n && n.t === "par" ? n.a : n);
    function single() {
      const k = T[i++];
      if (!k) return { t: "txt", v: "" };
      if (k.t === "op" && k.v === "(") { const a = row(")"); i++; return { t: "par", a }; }
      if (k.t === "op" && k.v === "|") { const a = row("|"); i++; return { t: "par", a, bar: true }; }
      if (k.t === "sqrt") return { t: "sqrt", a: bare(single()) };
      if (k.t === "op" && k.v === "-" && T[i] && c0(T[i])) return { t: "row", c: [k, single()] };           // x^-1
      return k;
    }
    const c0 = (k) => k.t === "num" || k.t === "var";
    function power() {                                      // 2^x^2 is 2 to the (x^2)
      const v = bare(single());
      if (!isOp("^")) return v;
      i++;
      return { t: "sup", a: v, sup: power(), sub: null };
    }
    function atom() {
      const op = T[i] && T[i].t === "op" && !"(|".includes(T[i].v);
      if (op) return T[i++];
      const n = single();
      let sup = null, sub = null;
      while (isOp("^") || isOp("_")) { const up = T[i++].v === "^", v = power(); if (up) sup = v; else sub = v; }
      return sup || sub ? { t: "sup", a: n, sup, sub } : n;
    }
    return row(null);
  }

  /** The value of a tree at x (graphs), NaN where it has none. */
  function value(n, x) {
    if (!n) return NaN;
    if (n.t === "num") return parseFloat(n.v.replace(/[০-৯]/g, (d) => BN.indexOf(d)).replace(/,/g, ""));
    if (n.t === "var") return n.v === "x" ? x : n.v === "pi" ? Math.PI : n.v === "e" ? Math.E : NaN;
    if (n.t === "par") return n.bar ? Math.abs(value(n.a, x)) : value(n.a, x);
    if (n.t === "frac") return value(n.a, x) / value(n.b, x);
    if (n.t === "sqrt") return Math.sqrt(value(n.a, x));
    if (n.t === "sup") return n.sub ? NaN : Math.pow(value(n.a, x), value(n.sup, x));
    if (n.t !== "row") return NaN;
    let sum = 0, prod = null, sign = 1;
    const fn = { sin: Math.sin, cos: Math.cos, tan: Math.tan, ln: Math.log, log: Math.log10, exp: Math.exp, abs: Math.abs };
    const c = n.c;
    const next = (k) => {                                  // [value, how many pieces it took]; sin x^2 and sin^2(x) both work
      const q = c[k];
      const f = q && (q.t === "fn" ? q : q.t === "sup" && q.a.t === "fn" ? q.a : null);
      if (!f) return [value(q, x), 1];
      const arg = c[k + 1], out = q === f && arg && arg.t === "sup" && !arg.sub && arg.a.t === "par";         // sin(x)^2 is the square of sin(x)
      const [v, m] = out ? [value(arg.a, x), 1] : next(k + 1);
      const y = fn[f.v] ? fn[f.v](v) : NaN;
      if (out) return [Math.pow(y, value(arg.sup, x)), 2];
      return [q.t === "sup" ? Math.pow(y, value(q.sup, x)) : y, m + 1];
    };
    for (let k = 0; k < c.length;) {
      const q = c[k];
      if (q.t === "op") {
        if (q.v === "+" || q.v === "-") { if (prod !== null) { sum += sign * prod; prod = null; sign = 1; } if (q.v === "-") sign = -sign; }
        else if (q.v !== "*") return NaN;
        k++;
        continue;
      }
      const [v, m] = next(k);
      prod = prod === null ? v : prod * v;
      k += m;
    }
    return prod === null ? NaN : sum + sign * prod;
  }

  const api = { parse, value };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }
  if (!X || !X.C) return;
  X.math = api;
  const { C, h, rt } = X, NS = "http://www.w3.org/2000/svg";
  const sv = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs || {}) if (attrs[k] != null) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };
  const bnOut = (s, bn) => (bn ? String(s).replace(/\d/g, (d) => BN[d]) : String(s));

  const tall = (n) => !!n && (["frac", "big"].includes(n.t) || [n.a, n.b, ...(n.c || [])].some(tall));
  /** Roughly how wide a piece is, in its own letter heights: the size is chosen from it before anything is measured. */
  function wide(n) {
    if (!n) return 0;
    if (n.t === "row") return n.c.reduce((s, q) => s + wide(q), 0);
    if (n.t === "frac") return Math.max(wide(n.a), wide(n.b)) * 0.86 + 0.3;
    if (n.t === "sup") return wide(n.a) + Math.max(wide(n.sup), wide(n.sub)) * 0.6;
    if (n.t === "sqrt") return wide(n.a) + 0.75;
    if (n.t === "par") return wide(n.a) + 0.8;
    if (n.t === "big") return 1.2;
    if (n.t === "op") return n.v === "," || n.v === "!" ? 0.4 : 1.15;
    return String(GREEK[n.v] || n.v || "").length * 0.6 + (n.t === "txt" || n.t === "fn" ? 0.3 : 0);
  }

  /** A tree as elements. `leaves` gets every written piece in reading order: {el, k}, k says what it is. */
  function draw(n, leaves, bn) {
    const leaf = (cls, text, k) => { const e = h("span", "mx-l " + cls, text); leaves.push({ el: e, k }); return e; };
    const stretch = (d, cls) => { const s = sv("svg", { viewBox: "0 0 40 100", preserveAspectRatio: "none", class: cls }); sv("path", { d, "vector-effect": "non-scaling-stroke" }, s); leaves.push({ el: s, k: cls }); return s; };
    if (n.t === "row") { const e = h("span", "mx-row"); n.c.forEach((q) => e.appendChild(draw(q, leaves, bn))); return e; }
    if (n.t === "frac") {
      const e = h("span", "mx-frac"), a = h("span", "mx-num"), b = h("span", "mx-den");
      a.appendChild(draw(n.a, leaves, bn));
      const bar = h("span", "mx-bar mx-l"); leaves.push({ el: bar, k: "bar" });
      b.appendChild(draw(n.b, leaves, bn));
      e.append(a, bar, b);
      return e;
    }
    if (n.t === "sup") {
      const big = n.a.t === "big", e = h("span", big ? "mx-lim" : "mx-pow" + (tall(n.a) ? " mx-high" : ""));
      const s = h("span", "mx-ups"), up = h("span", "mx-up"), dn = h("span", "mx-dn"), base = draw(n.a, leaves, bn);
      if (n.sup) up.appendChild(draw(n.sup, leaves, bn));
      if (n.sub) dn.appendChild(draw(n.sub, leaves, bn));
      if (big) { e.append(up, base, dn); return e; }
      if (n.sup) s.appendChild(up);
      if (n.sub) s.appendChild(dn);
      s.classList.add(n.sup && n.sub ? "both" : n.sup ? "up" : "dn");
      e.append(base, s);
      return e;
    }
    if (n.t === "sqrt") {
      const e = h("span", "mx-root");
      e.appendChild(stretch("M2 62 L10 54 L20 94 L38 3 H40", "mx-tick"));
      const a = h("span", "mx-under");
      const roof = h("span", "mx-roof mx-l"); leaves.push({ el: roof, k: "roof" });
      a.append(roof, draw(n.a, leaves, bn));
      e.appendChild(a);
      return e;
    }
    if (n.t === "par") {
      const e = h("span", "mx-row"), big = tall(n.a);
      const side = (left) => (n.bar ? stretch("M20 3 V97", "mx-br") : big ? stretch(left ? "M32 3 Q4 50 32 97" : "M8 3 Q36 50 8 97", "mx-br") : leaf("mx-p", left ? "(" : ")", left ? "(" : ")"));
      e.appendChild(side(true));
      e.appendChild(draw(n.a, leaves, bn));
      e.appendChild(side(false));
      return e;
    }
    if (n.t === "big") {
      const s = sv("svg", { viewBox: "0 0 60 80", class: "mx-big" });
      sv("path", { d: n.v === "sum" ? "M52 14 V6 H8 L32 40 L8 74 H52 V66" : "M46 12 Q40 2 34 14 L26 66 Q20 78 14 68" }, s);
      leaves.push({ el: s, k: n.v });
      return s;
    }
    if (n.t === "op") return leaf(["%", "!", "°", ",", "(", ")"].includes(n.v) ? "mx-o tight" + (n.v === "," ? " comma" : "") : "mx-o", OPS[n.v] || n.v, "o" + n.v);
    if (n.t === "var") return leaf(GREEK[n.v] ? "mx-g" : "mx-v", GREEK[n.v] || n.v, "v" + n.v);
    return leaf(n.t === "fn" ? "mx-f" : n.t === "num" ? "mx-n" : "mx-t", n.t === "num" ? bnOut(n.v, bn) : n.v, n.t + n.v);
  }
  X.mathNode = (src, bn, leaves) => draw(parse(src), leaves || [], bn);

  /** Which pieces of a line stand for `want` (a list of keys): every place where they follow each other. */
  function find(leaves, want) {
    const hit = new Set();
    if (want.length) for (let i = 0; i + want.length <= leaves.length; i++) if (want.every((k, j) => leaves[i + j].k === k)) want.forEach((_, j) => hit.add(i + j));
    return hit;
  }

  C.formula = (d, ctx) => {
    const bn = ctx.D.language === "bn" && !/\d/.test(d.lines.join(""));
    const wrap = h("div", "mx"), trees = d.lines.map(parse);
    const want = [];
    if (d.mark) draw(parse(d.mark), want, bn);
    const size = Math.min(d.lines.length > 3 ? 92 : d.lines.length > 2 ? 116 : 140, (ctx.maxW || 900) * 0.94 / Math.max(3, ...trees.map(wide)));
    wrap.style.setProperty("--mx", size.toFixed(1));
    const lines = trees.map((tree, i) => {
      const row = h("div", "mx-line" + (d.boxed && i === trees.length - 1 ? " mx-last" : "")), leaves = [];
      row.appendChild(draw(tree, leaves, bn));
      find(leaves, want.map((q) => q.k)).forEach((j) => leaves[j].el.classList.add("mx-mark"));
      wrap.appendChild(row);
      return { row, leaves };
    });
    let box = null, note = null;
    if (d.boxed) { box = h("span", "mx-box"); lines[lines.length - 1].row.appendChild(box); }
    if (d.note) { note = rt("div", "mx-note", d.note); wrap.appendChild(note); }
    const place = (el) => { let x = 0, y = 0, e = el; while (e && e !== wrap) { if (e.offsetLeft === undefined) { const p = e.parentElement, a = e.getBoundingClientRect(), b = p.getBoundingClientRect(), k = b.width / (p.offsetWidth || 1) || 1; x += (a.left - b.left) / k; y += (a.top - b.top) / k; e = p; continue; } x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent; } return [x, y]; };
    return {
      el: wrap,
      enter(tl, t, M, c, sc) {
        const end = d.until ?? (sc ? sc.end : t + 5), n = lines.length;
        const step = n > 1 ? Math.max(0.7, Math.min(2.4, (end - t - 1.2) / n)) : 0;
        const said = d.line_at || [], at = (i) => said[i] != null ? Math.max(t, said[i]) : said.length ? at(i - 1) + 1.2 : t + step * i;
        const show = (els, when, dur) => els.length && tl.fromTo(els, { opacity: 0 }, { opacity: 1, duration: 0.28, stagger: Math.min(0.06, dur / els.length), ease: "none" }, when);
        show(lines[0].leaves.map((l) => l.el), t, 0.8);
        const pairs = [];
        for (let i = 1; i < n; i++) {
          const free = lines[i - 1].leaves.slice(), fresh = [], kept = [];
          lines[i].leaves.forEach((l) => { const j = /^(bar|roof|mx-|o)/.test(l.k) ? -1 : free.findIndex((q) => q.k === l.k); if (j < 0) fresh.push(l.el); else kept.push([l.el, free.splice(j, 1)[0].el]); });
          kept.forEach(([el]) => tl.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.12, ease: "none" }, at(i)));
          show(fresh, at(i) + (kept.length ? 0.4 : 0), 0.5);
          pairs.push([i, kept]);
        }
        (X.lateLooks = X.lateLooks || []).push(() => pairs.forEach(([i, kept]) => kept.forEach(([el, from]) => {      // where a piece comes from is known once the letters are set
          const a = place(from), b = place(el);
          tl.fromTo(el, { x: a[0] - b[0], y: a[1] - b[1] }, { x: 0, y: 0, duration: 0.6, ease: "power2.inOut" }, at(i));
        })));
        if (box) tl.fromTo(box, { opacity: 0, scale: 1.12 }, { opacity: 1, scale: 1, duration: 0.4, ease: M.ease }, at(n - 1) + 1.0);
        if (note) tl.fromTo(note, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: M.dur, ease: M.ease }, t + 0.5);
      },
    };
  };

  /* ---------------- the graph of a function ---------------- */
  let clips = 0;
  const nice = (span) => { const p = Math.pow(10, Math.floor(Math.log10(span / 5))), q = span / 5 / p; return p * (q < 1.5 ? 1 : q < 3.5 ? 2 : q < 7.5 ? 5 : 10); };
  C.graph = (d, ctx) => {
    const bn = ctx.D.language === "bn", W = 940, H = ctx.a169 ? 560 : 700, L = 70, R = 24, T = 24, B = 64;
    const x0 = d.x_min, x1 = d.x_max, fs = d.curves.map((c) => { const tree = parse(c.f.replace(/^\s*(y|f\s*\(\s*x\s*\))\s*=/, "")); return (x) => value(tree, x); });
    const N = 240, xs = Array.from({ length: N + 1 }, (_, i) => x0 + ((x1 - x0) * i) / N), ys = fs.map((f) => xs.map(f));
    const all = ys.flat().filter(Number.isFinite).sort((a, b) => a - b), q = (p) => all[Math.round((all.length - 1) * p)] ?? 0;
    let lo = d.y_min ?? Math.min(0, q(0.03)), hi = d.y_max ?? Math.max(0, q(0.97));
    if (!(hi > lo)) { lo -= 1; hi += 1; }
    if (d.y_min == null && lo < 0) lo -= (hi - lo) * 0.06;
    if (d.y_max == null) hi += (hi - lo) * 0.08;
    const px = (x) => L + ((x - x0) / (x1 - x0)) * (W - L - R), py = (y) => T + (1 - (y - lo) / (hi - lo)) * (H - T - B);
    const ax = Math.min(Math.max(0, x0), x1), ay = Math.min(Math.max(0, lo), hi);              // the axes cross at 0 when 0 is in view
    const wrap = h("div", "gr"), key = h("div", "gr-key");
    d.curves.forEach((c, i) => { const e = h("div", "gr-name"); e.appendChild(h("i", "gr-mark gr-c" + i)); e.appendChild(c.label ? X.mathNode(/[=^/]/.test(c.label) ? c.label : '"' + c.label + '"', bn) : X.mathNode("y = " + c.f.replace(/^\s*(y|f\s*\(\s*x\s*\))\s*=/, ""), bn)); key.appendChild(e); });
    wrap.appendChild(key);
    const svg = sv("svg", { viewBox: `0 0 ${W} ${H}`, class: "gr-svg" }), id = "gr-" + ++clips;
    const defs = sv("defs", {}, svg), rect = sv("rect", { x: L - 8, y: T - 8, width: 0, height: H - T - B + 16 }, sv("clipPath", { id }, defs));
    const grid = sv("g", { class: "gr-grid" }, svg), txt = sv("g", { class: "gr-ticks" }, svg);
    const label = (v) => bnOut(String(+v.toFixed(6)).replace("-", "−"), bn);
    const every = (a, b, st, fn) => { for (let v = Math.ceil(a / st - 1e-9) * st; v <= b + 1e-9; v += st) fn(Math.abs(v) < 1e-9 ? 0 : v); };
    const sx = nice(x1 - x0), sy = nice(hi - lo);
    every(x0, x1, sx, (v) => { sv("line", { x1: px(v), x2: px(v), y1: T, y2: H - B }, grid); sv("text", { x: px(v), y: H - B + 44, "text-anchor": "middle" }, txt).textContent = label(v); });
    every(lo, hi, sy, (v) => { sv("line", { x1: L, x2: W - R, y1: py(v), y2: py(v) }, grid); sv("text", { x: L - 14, y: py(v), "text-anchor": "end", "dominant-baseline": "central" }, txt).textContent = label(v); });
    const axes = sv("g", { class: "gr-axes" }, svg);
    sv("line", { x1: L, x2: W - R, y1: py(ay), y2: py(ay) }, axes);
    sv("line", { x1: px(ax), x2: px(ax), y1: T, y2: H - B }, axes);
    const inside = sv("g", { "clip-path": `url(#${id})` }, svg);
    const v = d.at_x, f0 = fs[0], has = v != null && Number.isFinite(f0(v)) && f0(v) >= lo && f0(v) <= hi;
    let area = null;
    if (has && d.show === "area") {
      const a = Math.min(ax, v), b = Math.max(ax, v), pts = [];
      for (let i = 0; i <= 80; i++) { const x = a + ((b - a) * i) / 80, y = f0(x); if (Number.isFinite(y)) pts.push(px(x).toFixed(1) + "," + py(Math.min(hi, Math.max(lo, y))).toFixed(1)); }
      area = sv("path", { d: `M${px(a)},${py(ay)} L${pts.join(" L")} L${px(b)},${py(ay)} Z`, class: "gr-area" }, inside);
    }
    ys.forEach((row, i) => {
      let path = "", pen = false;
      row.forEach((y, k) => {
        const ok = Number.isFinite(y) && y >= lo - (hi - lo) * 0.02 && y <= hi + (hi - lo) * 0.02 && !(pen && Math.abs(y - row[k - 1]) > (hi - lo) * 0.6);      // a jump (1/x at 0) is not a line
        if (ok) path += (pen ? "L" : "M") + px(xs[k]).toFixed(1) + "," + py(y).toFixed(1);
        pen = ok;
      });
      sv("path", { d: path, class: "gr-line gr-c" + i }, inside);
    });
    const extra = sv("g", { style: "opacity:0" }, svg);
    let dot = null;
    if (has) {
      const X1 = px(v), Y1 = py(f0(v)), e = (x1 - x0) * 1e-4, m = (f0(v + e) - f0(v - e)) / (2 * e);
      if (d.show === "slope" && Number.isFinite(m)) {
        const k = (m * (H - T - B) * (x1 - x0)) / ((hi - lo) * (W - L - R)), len = 210 / Math.hypot(1, k);
        sv("line", { x1: X1 - len, x2: X1 + len, y1: Y1 + len * k, y2: Y1 - len * k, class: "gr-slope" }, extra);
      } else if (d.show !== "area" && Math.abs(Y1 - py(ay)) > 24) { sv("line", { x1: X1, x2: X1, y1: Y1, y2: py(ay), class: "gr-drop" }, extra); sv("line", { x1: X1, x2: px(ax), y1: Y1, y2: Y1, class: "gr-drop" }, extra); }
      const say = d.show === "slope" ? (Number.isFinite(m) ? (bn ? "ঢাল " : "slope ") + label(+m.toFixed(2)) : "") : d.show === "area" ? "" : `(${label(+v.toFixed(2))}, ${label(+f0(v).toFixed(2))})`;
      if (say) { const right = X1 > W * 0.6; sv("text", { x: X1 + (right ? -26 : 26), y: Math.max(T + 40, Y1 - 30), "text-anchor": right ? "end" : "start", class: "gr-say" }, extra).textContent = say; }
      dot = sv("circle", { r: 14, cx: X1, cy: Y1, class: "gr-dot" }, svg);
    }
    wrap.appendChild(svg);
    let note = null;
    if (d.label) { note = rt("div", "gr-note", d.label); wrap.appendChild(note); }
    return {
      el: wrap,
      enter(tl, t, M, c, sc) {
        const end = d.until ?? (sc ? sc.end : t + 5), room = Math.max(1.2, end - t - 0.6), run = Math.min(1.6, room * 0.5);
        tl.fromTo(wrap, { opacity: 0 }, { opacity: 1, duration: 0.3, ease: "none" }, t);
        tl.fromTo(key.children, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: M.dur, stagger: 0.12, ease: M.ease }, t + 0.1);
        tl.fromTo(rect, { attr: { width: 0 } }, { attr: { width: W - L - R + 16 }, duration: run, ease: "power1.inOut" }, t + 0.25);
        if (area) tl.fromTo(area, { opacity: 0 }, { opacity: 1, duration: 0.6 }, t + 0.25 + run);
        if (dot) {                                             // the point travels along the curve to its place, then says where it is
          const from = d.show === "slope" ? x0 + (x1 - x0) * 0.12 : ax, K = 20, a = t + 0.3 + run, dur = Math.min(1.1, room * 0.3);
          tl.fromTo(dot, { opacity: 0 }, { opacity: 1, duration: 0.15, ease: "none" }, a);
          for (let i = 0; i < K; i++) {
            const e1 = (i) => { const u = i / K; return from + (v - from) * (u * u * (3 - 2 * u)); }, y = (x) => { const w = f0(x); return py(Number.isFinite(w) ? Math.min(hi, Math.max(lo, w)) : f0(v)); };
            tl.fromTo(dot, { attr: { cx: px(e1(i)), cy: y(e1(i)) } }, { attr: { cx: px(e1(i + 1)), cy: y(e1(i + 1)) }, duration: dur / K, ease: "none", immediateRender: i === 0 }, a + (dur * i) / K);
          }
          tl.fromTo(extra, { opacity: 0 }, { opacity: 1, duration: 0.3, ease: "none" }, a + dur);
        }
        if (note) tl.fromTo(note, { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: M.dur }, t + 0.5);
      },
    };
  };
})();

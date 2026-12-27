/* The effects library (docs/plans/PLAN-EFFECTS.MD): what the editor's Effects tab applies with one click, and what a director may ask for by name.
     T  entrances       added to X.motion.text      (tl, w, at, ctx)            text layers, pictures and scene elements
     L  loops           X.fx.loop[id]               (tl, w, a, b)               a motion for as long as the clip stays
     E  exits           X.fx.exit[id]               (tl, w, end, dur)
     R  transitions     added to X.motion.trans     (tl, el, prev, t, W, H, k, seed) -> seconds
     G  motion graphics X.fx.graphic[id]            (el, tl, a, b, c, ctx)      el is a box 20em wide, so everything scales with the clip's width
     F  picture effects X.fx.effect[id]             (el, tl, a, b, c, ctx)      el covers the frame; ctx.stage is what lies under the layers
   Text looks are CSS (vt-fx.css, .lk-<id>). Names, groups and starters live in design/effects.json; tests/test_effects.py keeps the two in step.
   Everything is a tween or a set on the paused timeline (never an update callback: a seek skips those), and every random choice comes from a seed,
   so any frame drawn alone is the frame the export draws. The Effects tab loads this same file for its live tiles (X.fxDemo). */
(function () {
  "use strict";
  const X = window.VTX;
  if (!X || !X.motion) return;
  const { words, chars } = X.motionKit;
  /** 0..1 from a seed and a number, with neighbours unrelated (particles must not line up) */
  const rnd = (seed, i) => { let h = 2166136261 ^ Math.imul(i + 1, 0x9e3779b1); const s = String(seed); for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 16777619); h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const T = X.motion.text, R = X.motion.trans, L = {}, E = {}, G = {}, F = {};
  const NS = "http://www.w3.org/2000/svg";
  const settle = { x: 0, y: 0, xPercent: 0, yPercent: 0, rotation: 0, rotationX: 0, rotationY: 0, scale: 1, scaleX: 1, scaleY: 1, skewX: 0, skewY: 0, opacity: 1 };
  const rest = (o) => Object.assign({}, settle, { clearProps: "transform,filter,clipPath" }, o);
  const mk = (parent, css, text, cls) => { const d = document.createElement("div"); if (cls) d.className = cls; Object.assign(d.style, css || {}); if (text != null) d.textContent = text; parent.appendChild(d); return d; };
  const abs = (parent, css, text, cls) => mk(parent, Object.assign({ position: "absolute", pointerEvents: "none" }, css), text, cls);
  const svg = (parent, box, inner, css) => { const s = document.createElementNS(NS, "svg"); s.setAttribute("viewBox", box); s.innerHTML = inner; Object.assign(s.style, { display: "block", width: "100%", overflow: "visible" }, css || {}); parent.appendChild(s); return s; };
  const draw = (tl, ps, a, d, gap, ease) => Array.from(ps).forEach((p, i) => { p.setAttribute("pathLength", "1"); p.style.strokeDasharray = "1 1"; const at = a + i * (gap || 0); tl.set(p, { opacity: 0 }, 0); tl.set(p, { opacity: 1 }, at); tl.fromTo(p, { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: d, ease: ease || "power2.inOut", immediateRender: false }, at); });
  const rep = (tl, w, from, to, d, a, b, o) => { const n = Math.max(1, Math.floor((b - a) / d)); tl.fromTo(w, from, Object.assign({ duration: d, repeat: n - 1, ease: "sine.inOut", immediateRender: false }, to, o), a); };
  const yo = (tl, w, from, to, d, a, b, o) => { const n = Math.max(2, 2 * Math.floor((b - a) / (2 * d))); tl.fromTo(w, from, Object.assign({ duration: d, repeat: n - 1, yoyo: true, ease: "sine.inOut", immediateRender: false }, to, o), a); };
  const pop = (tl, w, at, d, ease) => tl.fromTo(w, { scale: 0, opacity: 0 }, { scale: 1, opacity: 1, duration: d || 0.45, ease: ease || "back.out(2)" }, at);
  /** a number that counts, drawn from an attribute (.fx-n::after), so a seek lands on the right figure */
  const count = (tl, el, from, to, at, d, fmt) => { const n = Math.max(1, Math.min(60, Math.round(d * 30))); fmt = fmt || ((v) => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ",")); el.classList.add("fx-n"); el.setAttribute("data-n", fmt(from)); for (let i = 0; i <= n; i++) { const p = 1 - Math.pow(1 - i / n, 3); tl.set(el, { attr: { "data-n": fmt(from + (to - from) * p) } }, at + (d * i) / n); } };
  const num = (s, dflt) => { const m = String(s || "").replace(/,/g, "").match(/-?\d+(\.\d+)?/); return m ? +m[0] : dflt; };
  X.fx = { loop: L, exit: E, graphic: G, effect: F };

  /* ------------------------------------------------------------------ entrances (text layers, pictures, scene elements) */
  T["fx-rise"] = (tl, w, at) => tl.fromTo(words(w), { yPercent: 110, opacity: 0, clipPath: "inset(0 -20% 100% -20%)" }, rest({ clipPath: "inset(-20% -20% -20% -20%)", duration: 0.55, ease: "expo.out", stagger: 0.07 }), at);
  T["fx-drop"] = (tl, w, at) => tl.fromTo(chars(w), { y: -160, opacity: 0 }, rest({ duration: 0.7, ease: "bounce.out", stagger: { amount: 0.4 } }), at);
  T["fx-wave"] = (tl, w, at) => tl.fromTo(chars(w), { y: 70, rotation: 18, opacity: 0 }, rest({ duration: 0.6, ease: "back.out(2.4)", stagger: { amount: 0.45 } }), at);
  T["fx-pop"] = (tl, w, at) => tl.fromTo(chars(w), { scale: 0, opacity: 0 }, rest({ duration: 0.4, ease: "back.out(3)", stagger: { amount: 0.4 } }), at);
  T["fx-jelly"] = (tl, w, at) => { tl.fromTo(w, { scaleX: 0.2, scaleY: 1.7, opacity: 0 }, rest({ duration: 0.9, ease: "elastic.out(1.1, 0.35)" }), at); };
  T["fx-spin"] = (tl, w, at) => tl.fromTo(w, { rotation: -360, scale: 0, opacity: 0 }, rest({ duration: 0.7, ease: "power3.out" }), at);
  T["fx-swing"] = (tl, w, at) => tl.fromTo(w, { rotationX: -100, transformPerspective: 900, transformOrigin: "50% 0%", opacity: 0 }, rest({ duration: 1, ease: "elastic.out(1, 0.4)" }), at);
  T["fx-stretch"] = (tl, w, at) => tl.fromTo(w, { scaleX: 4, scaleY: 0.1, opacity: 0, filter: "blur(10px)" }, rest({ filter: "blur(0px)", duration: 0.45, ease: "expo.out" }), at);
  T["fx-zoom-blur"] = (tl, w, at) => tl.fromTo(w, { scale: 5, opacity: 0, filter: "blur(24px)" }, rest({ filter: "blur(0px)", duration: 0.5, ease: "expo.out" }), at);
  T["fx-focus"] = (tl, w, at) => tl.fromTo(w, { scale: 1.15, opacity: 0, filter: "blur(28px)" }, rest({ filter: "blur(0px)", duration: 0.8, ease: "power2.out" }), at);
  T["fx-letter-flip"] = (tl, w, at) => tl.fromTo(chars(w), { rotationY: -110, transformPerspective: 700, opacity: 0 }, rest({ duration: 0.6, ease: "back.out(1.6)", stagger: { amount: 0.45 } }), at);
  T["fx-roll"] = (tl, w, at) => tl.fromTo(w, { xPercent: -140, rotation: -240, opacity: 0 }, rest({ duration: 0.75, ease: "power3.out" }), at);
  T["fx-magnet"] = (tl, w, at) => chars(w).forEach((c, i, all) => tl.fromTo(c, { y: i % 2 ? 190 : -190, opacity: 0 }, rest({ duration: 0.5, ease: "expo.out" }), at + (0.3 * i) / all.length));
  T["fx-scatter"] = (tl, w, at, c) => chars(w).forEach((s, i) => tl.fromTo(s, { x: (rnd(c.seed, i) - 0.5) * 700, y: (rnd(c.seed, i + 40) - 0.5) * 500, rotation: (rnd(c.seed, i + 80) - 0.5) * 500, scale: 0.2, opacity: 0 }, rest({ duration: 0.75, ease: "expo.out" }), at + rnd(c.seed, i + 7) * 0.2));
  T["fx-neon-on"] = (tl, w, at) => { [0, 1, 0.1, 0.9, 0.2, 1, 0.5, 1].forEach((o, i) => tl.set(w, { opacity: o }, at + [0, 0.05, 0.1, 0.2, 0.26, 0.4, 0.46, 0.55][i])); tl.set(w, { opacity: 0 }, 0); };
  T["fx-decode"] = (tl, w, at, c) => {                                // every letter runs through the others before it settles; the running letter is drawn from an attribute
    const cs = chars(w), pool = cs.map((s) => s.textContent).filter((s) => s.trim());
    cs.forEach((s, i) => { s.classList.add("fx-dec"); const n = 4 + Math.round((9 * i) / cs.length); tl.set(s, { attr: { "data-g": " " } }, 0);
      for (let k = 0; k < n; k++) tl.set(s, { attr: { "data-g": pool[Math.floor(rnd(c.seed, i * 31 + k) * pool.length)] || "#" } }, at + k * 0.05);
      tl.set(s, { attr: { "data-g": "" } }, at + n * 0.05); }); };
  T["fx-stomp"] = (tl, w, at) => words(w).forEach((s, i) => { tl.fromTo(s, { scale: 3.4, opacity: 0 }, rest({ duration: 0.18, ease: "power4.in" }), at + i * 0.16); });
  T["fx-doors"] = (tl, w, at) => tl.fromTo(w, { clipPath: "inset(-20% 50% -20% 50%)", scale: 1.25 }, rest({ clipPath: "inset(-20% -10% -20% -10%)", duration: 0.55, ease: "expo.inOut" }), at);
  T["fx-from-left"] = (tl, w, at) => tl.fromTo(w, { x: -900, skewX: 24, opacity: 0 }, rest({ duration: 0.55, ease: "expo.out" }), at);
  T["fx-from-right"] = (tl, w, at) => tl.fromTo(w, { x: 900, skewX: -24, opacity: 0 }, rest({ duration: 0.55, ease: "expo.out" }), at);
  T["fx-from-below"] = (tl, w, at) => tl.fromTo(w, { y: 500, opacity: 0 }, rest({ duration: 0.6, ease: "back.out(1.3)" }), at);
  T["fx-tumble"] = (tl, w, at) => tl.fromTo(w, { y: -420, rotation: 42, opacity: 0 }, rest({ duration: 1, ease: "bounce.out" }), at);
  T["fx-shutter"] = (tl, w, at) => tl.fromTo(chars(w), { scaleY: 0, opacity: 0, transformOrigin: "50% 50%" }, rest({ duration: 0.4, ease: "expo.out", stagger: { amount: 0.4, from: "center" } }), at);
  T["fx-tilt-3d"] = (tl, w, at) => tl.fromTo(w, { rotationX: 70, rotationY: -40, z: -600, transformPerspective: 1000, opacity: 0 }, rest({ z: 0, duration: 0.8, ease: "expo.out" }), at);
  T["fx-fade"] = (tl, w, at) => tl.fromTo(w, { opacity: 0 }, { opacity: 1, duration: 0.5, ease: "power1.out" }, at);

  /* ------------------------------------------------------------------ loops */
  L["pulse"] = (tl, w, a, b) => yo(tl, w, { scale: 1 }, { scale: 1.09 }, 0.45, a, b);
  L["heartbeat"] = (tl, w, a, b) => { for (let t = a; t + 1 <= b; t += 1) { tl.to(w, { scale: 1.16, duration: 0.1, ease: "power2.out" }, t); tl.to(w, { scale: 1, duration: 0.12 }, t + 0.1); tl.to(w, { scale: 1.1, duration: 0.1, ease: "power2.out" }, t + 0.26); tl.to(w, { scale: 1, duration: 0.3 }, t + 0.36); } };
  L["float"] = (tl, w, a, b) => yo(tl, w, { y: 0 }, { y: -22 }, 1.1, a, b);
  L["bounce"] = (tl, w, a, b) => yo(tl, w, { y: 0 }, { y: -40 }, 0.32, a, b, { ease: "power2.out" });
  L["swing"] = (tl, w, a, b) => { tl.set(w, { transformOrigin: "50% 0%" }, a); yo(tl, w, { rotation: -5 }, { rotation: 5 }, 0.6, a, b); tl.fromTo(w, { rotation: 0 }, { rotation: -5, duration: 0.001 }, a); };
  L["wobble"] = (tl, w, a, b) => yo(tl, w, { rotation: -3, scale: 1 }, { rotation: 3, scale: 1.04 }, 0.28, a, b);
  L["shake"] = (tl, w, a, b) => { let i = 0; for (let t = a; t < b - 0.04; t += 0.05, i++) tl.set(w, { x: ((i * 37) % 13) - 6, y: ((i * 53) % 11) - 5, rotation: ((i * 29) % 5) - 2 }, t); tl.set(w, { x: 0, y: 0, rotation: 0 }, b); };
  L["tremble"] = (tl, w, a, b) => { let i = 0; for (let t = a; t < b - 0.04; t += 0.04, i++) tl.set(w, { x: (i % 2 ? 2.5 : -2.5), y: ((i * 7) % 5) - 2 }, t); tl.set(w, { x: 0, y: 0 }, b); };
  L["spin"] = (tl, w, a, b) => rep(tl, w, { rotation: 0 }, { rotation: 360 }, 2.4, a, b, { ease: "none" });
  L["flip"] = (tl, w, a, b) => rep(tl, w, { rotationY: 0, transformPerspective: 900 }, { rotationY: 360 }, 2, a, b, { ease: "power2.inOut" });
  L["wave"] = (tl, w, a, b) => chars(w).forEach((c, i, all) => { const s = a + (0.6 * i) / all.length; yo(tl, c, { y: 0 }, { y: -20 }, 0.4, s, b); });
  L["blink"] = (tl, w, a, b) => { for (let t = a; t + 0.8 <= b; t += 0.8) { tl.set(w, { opacity: 0.15 }, t + 0.5); tl.set(w, { opacity: 1 }, t + 0.8); } };
  L["glow"] = (tl, w, a, b) => yo(tl, w, { filter: "drop-shadow(0 0 2px var(--c2, #ffd400)) brightness(1)" }, { filter: "drop-shadow(0 0 26px var(--c2, #ffd400)) brightness(1.15)" }, 0.7, a, b);
  L["flicker"] = (tl, w, a, b) => { let i = 0; for (let t = a; t < b - 0.1; t += 0.09, i++) tl.set(w, { opacity: rnd("fl", i) < 0.18 ? 0.45 : 1 }, t); tl.set(w, { opacity: 1 }, b); };
  L["glitch"] = (tl, w, a, b) => { for (let t = a; t + 0.9 <= b; t += 1.1) { [[12, 8], [-14, -10], [6, 0], [0, 0]].forEach(([x, k], i) => tl.set(w, { x, skewX: k, filter: i < 3 ? `drop-shadow(${x / 2}px 0 0 #ff2a6d) drop-shadow(${-x / 2}px 0 0 #05d9e8)` : "none" }, t + 0.7 + i * 0.045)); } };
  L["rainbow"] = (tl, w, a, b) => rep(tl, w, { filter: "hue-rotate(0deg)" }, { filter: "hue-rotate(360deg)" }, 2.2, a, b, { ease: "none" });
  L["zoom-slow"] = (tl, w, a, b) => tl.fromTo(w, { scale: 1 }, { scale: 1.2, duration: Math.max(0.1, b - a), ease: "none", immediateRender: false }, a);
  L["drift"] = (tl, w, a, b) => tl.fromTo(w, { x: -40 }, { x: 40, duration: Math.max(0.1, b - a), ease: "none", immediateRender: false }, a);
  L["jelly"] = (tl, w, a, b) => yo(tl, w, { scaleX: 1, scaleY: 1 }, { scaleX: 1.08, scaleY: 0.92 }, 0.25, a, b);

  /* ------------------------------------------------------------------ exits: over exactly at `end` */
  const out = (vars, ease) => (tl, w, end, d) => tl.to(w, Object.assign({ duration: d, ease: ease || "power3.in" }, vars), end - d);
  E["fade"] = out({ opacity: 0 }, "none");
  E["shrink"] = out({ scale: 0, opacity: 0 }, "back.in(2)");
  E["zoom-through"] = out({ scale: 6, opacity: 0, filter: "blur(18px)" });
  E["blur"] = out({ scale: 1.1, opacity: 0, filter: "blur(26px)" });
  E["to-left"] = out({ x: -1100, skewX: 20, opacity: 0 }, "expo.in");
  E["to-right"] = out({ x: 1100, skewX: -20, opacity: 0 }, "expo.in");
  E["to-top"] = out({ y: -700, opacity: 0 }, "back.in(1.4)");
  E["drop"] = (tl, w, end, d) => { tl.set(w, { transformOrigin: "10% 0%" }, end - d); tl.to(w, { rotation: 24, duration: d * 0.45, ease: "power2.inOut" }, end - d); tl.to(w, { y: 1100, opacity: 0, duration: d * 0.55, ease: "power2.in" }, end - d * 0.55); };
  E["spin"] = out({ rotation: 360, scale: 0, opacity: 0 });
  E["flip"] = out({ rotationX: 95, transformPerspective: 900, opacity: 0 });
  E["squash"] = out({ scaleY: 0, scaleX: 1.6, opacity: 0 }, "expo.in");
  E["wipe"] = (tl, w, end, d) => tl.fromTo(w, { clipPath: "inset(-20% -10% -20% -10%)" }, { clipPath: "inset(-20% -10% -20% 110%)", duration: d, ease: "power2.inOut", immediateRender: false }, end - d);
  E["explode"] = (tl, w, end, d) => chars(w).forEach((c, i) => tl.to(c, { x: (rnd("ex", i) - 0.5) * 1300, y: (rnd("ex", i + 50) - 0.5) * 1000, rotation: (rnd("ex", i + 90) - 0.5) * 700, opacity: 0, duration: d, ease: "power2.in" }, end - d));
  E["type-delete"] = (tl, w, end, d) => { const cs = chars(w); cs.forEach((c, i) => tl.set(c, { opacity: 0 }, end - d + (d * (cs.length - 1 - i)) / Math.max(1, cs.length))); };
  E["fly-letters"] = (tl, w, end, d) => { const cs = chars(w); cs.forEach((c, i) => tl.to(c, { y: -260, opacity: 0, duration: d * 0.6, ease: "power2.in" }, end - d + (d * 0.4 * i) / cs.length)); };
  E["glitch"] = (tl, w, end, d) => { for (let i = 0; i < 7; i++) tl.set(w, { x: [16, -22, 9, -30, 24, -12, 0][i], skewX: [14, -18, 8, 20, -9, 4, 0][i], opacity: i === 6 ? 0 : i % 2 ? 0.5 : 1, filter: "drop-shadow(6px 0 0 #ff2a6d) drop-shadow(-6px 0 0 #05d9e8)" }, end - d + (d * i) / 7); };

  /* ------------------------------------------------------------------ transitions between scenes */
  const on = (tl, el, t) => tl.set(el, { opacity: 1 }, t);
  const leave = (tl, prev, from, to, d, t, ease) => prev && tl.fromTo(prev, from, Object.assign({ duration: d, ease: ease || "power3.inOut", immediateRender: false }, to), t);
  const enter = (tl, el, from, to, d, t, ease, clear) => { on(tl, el, t); tl.fromTo(el, from, Object.assign({ duration: d, ease: ease || "power3.inOut", clearProps: clear || "transform,filter" }, to), t); return d; };
  const clip = (tl, el, a, b, d, t, ease) => enter(tl, el, { clipPath: a }, { clipPath: b }, d, t, ease, "clipPath");
  const cover = (el, css) => abs(el, Object.assign({ inset: "0", zIndex: "50" }, css));
  /** a sheet over both scenes: beside the scenes' own layer, never inside it (vt.js finds a scene's neighbour by its place there) */
  const veil = (el, css) => abs(el.parentNode.parentNode, Object.assign({ inset: "0", zIndex: "15" }, css));
  /** a mask whose stop is a CSS number GSAP moves from 0 to 1 */
  const mask = (tl, el, m, d, t, ease) => { on(tl, el, t); tl.set(el, { maskImage: m, webkitMaskImage: m, "--fxp": 0 }, t); tl.fromTo(el, { "--fxp": 0 }, { "--fxp": 1, duration: d, ease: ease || "power2.inOut", immediateRender: false }, t); tl.set(el, { maskImage: "none", webkitMaskImage: "none" }, t + d + 0.001); return d; };
  const push = (px, py) => (tl, el, prev, t) => { leave(tl, prev, { xPercent: 0, yPercent: 0 }, { xPercent: -px, yPercent: -py }, 0.5, t, "expo.inOut"); return enter(tl, el, { xPercent: px, yPercent: py }, { xPercent: 0, yPercent: 0 }, 0.5, t, "expo.inOut"); };
  R["fx-push-left"] = push(100, 0); R["fx-push-right"] = push(-100, 0); R["fx-push-up"] = push(0, 100); R["fx-push-down"] = push(0, -100);
  /** an SVG filter of its own for one cut: what CSS filters cannot do (blur along one direction only, colours pulled apart) */
  let filters = 0;
  const lens = (el, inside) => {
    const id = "fx-lens-" + ++filters, s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("width", 0); s.setAttribute("height", 0); s.style.position = "absolute";
    s.innerHTML = `<filter id="${id}" x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB">${inside}</filter>`; el.parentNode.parentNode.appendChild(s);
    return { url: `url(#${id})`, all: (q) => s.querySelectorAll(q) };
  };
  /** the camera whipped to the next scene: both pictures run the same way at the same speed, smeared along that way only */
  const whip = (px, py) => (tl, el, prev, t, W, H) => {
    const most = (px ? W : H) * 0.075, smear = (v) => (px ? `${v} 0` : `0 ${v}`), D1 = 0.24, D2 = 0.36, cut = t + D1;
    if (prev) { const a = lens(el, '<feGaussianBlur stdDeviation="0 0" edgeMode="duplicate"/>'); tl.set(prev, { filter: a.url }, t); tl.fromTo(a.all("feGaussianBlur"), { attr: { stdDeviation: smear(0) } }, { attr: { stdDeviation: smear(most) }, duration: D1, ease: "power3.in", immediateRender: false }, t);
      leave(tl, prev, { xPercent: 0, yPercent: 0 }, { xPercent: -px * 0.55, yPercent: -py * 0.55 }, D1, t, "power3.in"); }
    const b = lens(el, '<feGaussianBlur stdDeviation="0 0" edgeMode="duplicate"/>');
    tl.set(el, { opacity: 1, filter: b.url }, t);                  // it rides in right behind the old one, a little over its smeared edge
    tl.fromTo(b.all("feGaussianBlur"), { attr: { stdDeviation: smear(0) } }, { attr: { stdDeviation: smear(most) }, duration: D1, ease: "power3.in", immediateRender: false }, t);
    tl.fromTo(el, { xPercent: px, yPercent: py }, { xPercent: px * 0.36, yPercent: py * 0.36, duration: D1, ease: "power3.in", immediateRender: false }, t);
    tl.fromTo(b.all("feGaussianBlur"), { attr: { stdDeviation: smear(most) } }, { attr: { stdDeviation: smear(0) }, duration: D2, ease: "power3.out", immediateRender: false }, cut);
    tl.fromTo(el, { xPercent: px * 0.36, yPercent: py * 0.36 }, { xPercent: 0, yPercent: 0, duration: D2, ease: "power3.out", clearProps: "transform", immediateRender: false }, cut);
    if (prev) {                                                     // the old picture stays the new one's neighbour until it has left the frame
      tl.fromTo(prev, { xPercent: -px * 0.55, yPercent: -py * 0.55 }, { xPercent: -px, yPercent: -py, duration: D2, ease: "power3.out", immediateRender: false }, cut);
      tl.set(prev, { filter: "none" }, cut + D2 + 0.001); }
    tl.set(el, { filter: "none" }, cut + D2 + 0.001);
    return D1 + D2;
  };
  R["fx-whip-up"] = whip(0, 100); R["fx-whip-left"] = whip(100, 0);
  R["fx-cross-zoom"] = (tl, el, prev, t) => { leave(tl, prev, { scale: 1, filter: "blur(0px)" }, { scale: 4, filter: "blur(20px)" }, 0.3, t, "power3.in"); tl.set(el, { opacity: 0 }, t); tl.fromTo(el, { scale: 0.3, filter: "blur(20px)", opacity: 0 }, { scale: 1, filter: "blur(0px)", opacity: 1, duration: 0.4, ease: "expo.out", clearProps: "transform,filter", immediateRender: false }, t + 0.24); return 0.64; };
  R["fx-pull-out"] = (tl, el, prev, t) => { leave(tl, prev, { scale: 1, opacity: 1 }, { scale: 0.2, opacity: 0 }, 0.45, t, "power3.in"); return enter(tl, el, { scale: 2.4, opacity: 0 }, { scale: 1, opacity: 1 }, 0.55, t, "expo.out"); };
  R["fx-spin"] = (tl, el, prev, t) => { leave(tl, prev, { rotation: 0, scale: 1, filter: "blur(0px)" }, { rotation: 120, scale: 1.9, filter: "blur(14px)" }, 0.3, t, "power3.in"); tl.set(el, { opacity: 0 }, t); tl.fromTo(el, { rotation: -120, scale: 1.9, filter: "blur(14px)", opacity: 1 }, { rotation: 0, scale: 1, filter: "blur(0px)", opacity: 1, duration: 0.45, ease: "expo.out", clearProps: "transform,filter", immediateRender: false }, t + 0.28); return 0.73; };
  R["fx-swirl"] = (tl, el, prev, t) => { leave(tl, prev, { rotation: 0, scale: 1 }, { rotation: 540, scale: 0 }, 0.5, t, "power2.in"); tl.set(el, { opacity: 0 }, t); tl.fromTo(el, { rotation: -360, scale: 0, opacity: 1 }, { rotation: 0, scale: 1, opacity: 1, duration: 0.55, ease: "back.out(1.2)", clearProps: "transform", immediateRender: false }, t + 0.42); return 0.97; };
  R["fx-cube"] = (tl, el, prev, t, W) => { leave(tl, prev, { rotationY: 0, xPercent: 0, transformPerspective: W * 1.6, transformOrigin: "100% 50%" }, { rotationY: -90, xPercent: -100 }, 0.7, t); return enter(tl, el, { rotationY: 90, xPercent: 100, transformPerspective: W * 1.6, transformOrigin: "0% 50%" }, { rotationY: 0, xPercent: 0 }, 0.7, t); };
  R["fx-flip-up"] = (tl, el, prev, t, W, H) => { leave(tl, prev, { rotationX: 0, transformPerspective: H * 2 }, { rotationX: 90 }, 0.3, t, "power2.in"); tl.set(el, { opacity: 0 }, t); tl.fromTo(el, { rotationX: -90, transformPerspective: H * 2, opacity: 1 }, { rotationX: 0, opacity: 1, duration: 0.45, ease: "back.out(1.4)", clearProps: "transform", immediateRender: false }, t + 0.3); return 0.75; };
  R["fx-fall"] = (tl, el, prev, t, W, H) => { on(tl, el, t); if (prev) { tl.set(prev, { zIndex: 3, transformOrigin: "0% 0%" }, t); leave(tl, prev, { rotation: 0, y: 0 }, { rotation: 38, y: H * 1.5 }, 0.75, t, "power2.in"); } tl.fromTo(el, { scale: 1.15 }, { scale: 1, duration: 0.75, ease: "power2.out", clearProps: "transform" }, t); return 0.75; };
  R["fx-drop-in"] = (tl, el, prev, t) => enter(tl, el, { yPercent: -100 }, { yPercent: 0 }, 0.85, t, "bounce.out");
  R["fx-squeeze"] = (tl, el, prev, t) => { leave(tl, prev, { scaleX: 1, transformOrigin: "0% 50%" }, { scaleX: 0 }, 0.5, t); return enter(tl, el, { scaleX: 0, transformOrigin: "100% 50%" }, { scaleX: 1 }, 0.5, t); };
  R["fx-card-swap"] = (tl, el, prev, t) => { leave(tl, prev, { xPercent: 0, scale: 1, rotation: 0 }, { xPercent: -115, scale: 0.75, rotation: -14 }, 0.6, t); return enter(tl, el, { xPercent: 115, scale: 0.75, rotation: 14 }, { xPercent: 0, scale: 1, rotation: 0 }, 0.6, t, "back.out(1.2)"); };
  R["fx-dissolve"] = (tl, el, prev, t) => enter(tl, el, { opacity: 0, filter: "blur(18px)" }, { opacity: 1, filter: "blur(0px)" }, 0.6, t, "power1.inOut");
  R["fx-doors-open"] = (tl, el, prev, t) => clip(tl, el, "inset(0 50% 0 50%)", "inset(0 0% 0 0%)", 0.55, t, "expo.inOut");
  R["fx-curtain"] = (tl, el, prev, t) => clip(tl, el, "inset(50% 0 50% 0)", "inset(0% 0 0% 0)", 0.55, t, "expo.inOut");
  R["fx-diagonal"] = (tl, el, prev, t) => clip(tl, el, "polygon(0% 0%, 0% 0%, 0% 0%, 0% 0%)", "polygon(0% 0%, 220% 0%, 0% 220%, 0% 0%)", 0.6, t, "power2.inOut");
  R["fx-diamond"] = (tl, el, prev, t) => clip(tl, el, "polygon(50% 50%, 50% 50%, 50% 50%, 50% 50%)", "polygon(50% -60%, 160% 50%, 50% 160%, -60% 50%)", 0.55, t, "power2.inOut");
  /** a cut-out that grows from the middle: its corners [x, y] (in % of the frame at full size) are multiplied by a number GSAP moves */
  const grow = (pts) => (tl, el, prev, t) => { const d = 0.7; on(tl, el, t); tl.set(el, { clipPath: `polygon(${pts.map(([x, y]) => `calc(50% + var(--fxp) * ${x.toFixed(1)}%) calc(50% + var(--fxp) * ${y.toFixed(1)}%)`).join(", ")})`, "--fxp": 0 }, t); tl.fromTo(el, { "--fxp": 0 }, { "--fxp": 1, duration: d, ease: "power2.in", immediateRender: false }, t); tl.set(el, { clipPath: "none" }, t + d + 0.001); return d; };
  R["fx-star"] = grow(Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? 117 : 260; return [Math.cos(a) * q, Math.sin(a) * q]; }));
  R["fx-heart"] = grow(Array.from({ length: 40 }, (_, i) => { const a = (i / 40) * 2 * Math.PI; return [16 * 16 * Math.sin(a) ** 3, -16 * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a))]; }));
  R["fx-clock"] = (tl, el, prev, t) => mask(tl, el, "conic-gradient(#000 calc(var(--fxp) * 360deg), transparent calc(var(--fxp) * 360deg + 0.5deg))", 0.65, t, "power1.inOut");
  R["fx-soft-wipe"] = (tl, el, prev, t) => mask(tl, el, "linear-gradient(100deg, #000 calc(var(--fxp) * 140% - 40%), transparent calc(var(--fxp) * 140%))", 0.6, t);
  R["fx-blinds"] = (tl, el, prev, t) => mask(tl, el, "repeating-linear-gradient(90deg, #000 0 calc(var(--fxp) * 10%), transparent calc(var(--fxp) * 10%) 10%)", 0.5, t);
  R["fx-blinds-flat"] = (tl, el, prev, t) => mask(tl, el, "repeating-linear-gradient(180deg, #000 0 calc(var(--fxp) * 10%), transparent calc(var(--fxp) * 10%) 10%)", 0.5, t);
  R["fx-dots"] = (tl, el, prev, t) => { tl.set(el, { maskSize: "8% 8%", webkitMaskSize: "8% 8%" }, t); const d = mask(tl, el, "radial-gradient(circle, #000 calc(var(--fxp) * 75%), transparent calc(var(--fxp) * 75% + 2%))", 0.55, t); tl.set(el, { maskSize: "auto", webkitMaskSize: "auto" }, t + d + 0.001); return d; };
  R["fx-stairs"] = (tl, el, prev, t, W, H, k, seed) => { const n = 7, flat = (p) => { const pts = ["0% 0%"]; for (let i = 0; i < n; i++) { const y = Math.max(0, Math.min(100, p * 200 - (i * 100) / n)); pts.push(`${(i * 100) / n}% ${y}%`, `${((i + 1) * 100) / n}% ${y}%`); } pts.push("100% 0%"); return `polygon(${pts.join(",")})`; }; on(tl, el, t); tl.set(el, { clipPath: flat(0) }, t); for (let i = 1; i <= 18; i++) tl.set(el, { clipPath: flat(i / 18) }, t + (0.55 * i) / 18); tl.set(el, { clipPath: "none" }, t + 0.56); return 0.55; };
  R["fx-liquid"] = (tl, el, prev, t) => { const wave = (p) => { const pts = ["0% 0%"]; for (let i = 0; i <= 24; i++) { const y = p * 130 - 15 + Math.sin(i * 0.8 + p * 7) * 9 * Math.sin(Math.PI * Math.min(1, p)); pts.push(`${(i * 100) / 24}% ${y.toFixed(2)}%`); } pts.push("100% 0%"); return `polygon(${pts.join(",")})`; }; on(tl, el, t); for (let i = 0; i <= 21; i++) tl.set(el, { clipPath: wave(i / 21) }, t + (0.7 * i) / 21); tl.set(el, { clipPath: "none" }, t + 0.71); return 0.7; };
  R["fx-dip-black"] = (tl, el, prev, t) => { if (prev) leave(tl, prev, { filter: "brightness(1)" }, { filter: "brightness(0)" }, 0.25, t, "none"); tl.set(el, { opacity: 0 }, t); on(tl, el, t + 0.25); tl.fromTo(el, { filter: "brightness(0)" }, { filter: "brightness(1)", duration: 0.35, ease: "none", clearProps: "filter", immediateRender: false }, t + 0.25); return 0.6; };
  R["fx-flash"] = (tl, el, prev, t) => { on(tl, el, t); const f = cover(el, { background: "#fff" }); tl.fromTo(f, { opacity: 1 }, { opacity: 0, duration: 0.45, ease: "power2.out" }, t); tl.fromTo(el, { scale: 1.12 }, { scale: 1, duration: 0.45, ease: "expo.out", clearProps: "transform" }, t); return 0.1; };
  R["fx-film-burn"] = (tl, el, prev, t) => { on(tl, el, t); tl.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.25, ease: "none" }, t + 0.1); const f = veil(el, { background: "radial-gradient(circle at 20% 60%, #fff6c9 0%, #ffb21a 22%, #ff5a00 45%, rgba(160,20,0,.75) 65%, transparent 85%)" }); tl.set(f, { opacity: 0 }, 0); tl.fromTo(f, { xPercent: -90, opacity: 1 }, { xPercent: 90, opacity: 1, duration: 0.6, ease: "power1.inOut", immediateRender: false }, t); tl.set(f, { opacity: 0 }, t + 0.61); return 0.6; };
  R["fx-light-leak"] = (tl, el, prev, t) => { on(tl, el, t); tl.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.5, ease: "none" }, t); const f = veil(el, { background: "linear-gradient(105deg, transparent 10%, rgba(255,120,60,.75) 35%, rgba(255,240,190,.95) 50%, rgba(255,60,140,.7) 65%, transparent 90%)", filter: "blur(20px)" }); tl.set(f, { opacity: 0 }, 0); tl.fromTo(f, { xPercent: -110, opacity: 1 }, { xPercent: 110, opacity: 1, duration: 0.8, ease: "none", immediateRender: false }, t - 0.15); tl.set(f, { opacity: 0 }, t + 0.66); return 0.6; };
  /** a signal that breaks: bands slide sideways and the colours come apart, first in the picture that goes, then in the one that comes */
  R["fx-glitch"] = (tl, el, prev, t, W, H, k, seed) => {
    const only = (r, g, b) => `${r} 0 0 0 0 0 ${g} 0 0 0 0 0 ${b} 0 0 0 0 0 1 0`, N = 9, STEP = 0.05, half = 5;
    const broken = (n) => lens(n, `<feTurbulence type="fractalNoise" baseFrequency="0.00001 ${(9 / H).toFixed(5)}" numOctaves="2" seed="1" result="n"/><feComponentTransfer in="n" result="bands"><feFuncR type="discrete" tableValues="0 .15 .5 .3 .5 .7 .5 .85 1"/><feFuncG type="discrete" tableValues=".5"/></feComponentTransfer>
      <feDisplacementMap in="SourceGraphic" in2="bands" xChannelSelector="R" yChannelSelector="G" scale="0" result="moved"/><feMerge result="torn"><feMergeNode in="SourceGraphic"/><feMergeNode in="moved"/></feMerge>
      <feColorMatrix in="torn" values="${only(1, 0, 0)}" result="r0"/><feOffset in="r0" dx="0" result="r"/><feColorMatrix in="torn" values="${only(0, 1, 0)}" result="g"/><feColorMatrix in="torn" values="${only(0, 0, 1)}" result="b0"/><feOffset in="b0" dx="0" result="b"/>
      <feBlend in="r" in2="g" mode="screen" result="rg"/><feBlend in="rg" in2="b" mode="screen"/>`);
    const hit = (n, from, to) => { if (!n) return; const f = broken(n); tl.set(n, { filter: f.url, scale: 1.05 }, t + from * STEP);
      for (let i = from; i < to; i++) { const at = t + i * STEP, w = 1 - Math.abs(i - half + 0.5) / half, o = f.all("feOffset"); tl.set(f.all("feTurbulence"), { attr: { seed: 1 + Math.round(rnd(seed, i) * 90) } }, at); tl.set(f.all("feDisplacementMap"), { attr: { scale: Math.round(W * (0.08 + 0.42 * w)) } }, at);
        tl.set(o[0], { attr: { dx: Math.round(W * 0.012 * (1 + w)) } }, at); tl.set(o[1], { attr: { dx: -Math.round(W * 0.012 * (1 + w)) } }, at); }
      tl.set(n, { filter: "none", scale: 1 }, t + to * STEP); };
    tl.set(el, { opacity: 0 }, t); hit(prev, 0, half); tl.set(el, { opacity: 1 }, t + half * STEP); hit(el, half, N); return N * STEP;
  };
  /** which way, and how far, the light bends in one ring of water: red is sideways, green is up and down, the middle grey is not at all */
  let water = null;
  const ringMap = () => {
    if (water) return water;
    const n = 384, c = document.createElement("canvas"); c.width = c.height = n; const g = c.getContext("2d"), im = g.createImageData(n, n), px = im.data;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const dx = (x + 0.5) / n * 2 - 1, dy = (y + 0.5) / n * 2 - 1, r = Math.hypot(dx, dy) || 1e-6, u = (r - 0.5) / 0.48, i = (y * n + x) * 4;
      const v = u > 0 && u < 1 ? Math.sin(u * Math.PI * 5) * Math.sin(u * Math.PI) ** 2 : 0;           // two and a half waves, none at either side
      px[i] = Math.round(128 + 127 * v * dx / r); px[i + 1] = Math.round(128 + 127 * v * dy / r); px[i + 2] = 128; px[i + 3] = 255;
    }
    g.putImageData(im, 0, 0); return (water = c.toDataURL("image/png"));
  };
  /** a drop falls on the picture: rings of water run outwards and the next scene is what stands behind them */
  R["fx-ripple"] = (tl, el, prev, t, W, H) => {
    const d = 0.95, far = Math.hypot(W, H) / 2 * 1.04, side = (2 * far) / 0.72, ease = "power1.inOut";    // the new picture opens at the strongest ring, 0.72 of the way out
    const bend = (n) => { const f = lens(n, `<feFlood flood-color="rgb(128,128,128)" result="still"/><feImage href="${ringMap()}" preserveAspectRatio="none" x="${W / 2 - 1}" y="${H / 2 - 1}" width="2" height="2" result="ring"/><feMerge result="map"><feMergeNode in="still"/><feMergeNode in="ring"/></feMerge>
      <feDisplacementMap in="SourceGraphic" in2="map" xChannelSelector="R" yChannelSelector="G" scale="0" result="bent"/><feColorMatrix in="map" values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 .8 .8 0 0 -.88" result="glint"/>
      <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="bent"/><feMergeNode in="glint"/></feMerge>`);                                  // the picture itself lies under it, so a ring at the frame's edge shows no gap
      f.all("filter")[0].setAttribute("primitiveUnits", "userSpaceOnUse"); tl.set(n, { filter: f.url }, t);
      tl.fromTo(f.all("feImage"), { attr: { x: W / 2 - 1, y: H / 2 - 1, width: 2, height: 2 } }, { attr: { x: (W - side) / 2, y: (H - side) / 2, width: side, height: side }, duration: d, ease, immediateRender: false }, t);
      tl.fromTo(f.all("feDisplacementMap"), { attr: { scale: Math.max(W, H) * 0.012 } }, { attr: { scale: Math.max(W, H) * 0.06 }, duration: d, ease: "none", immediateRender: false }, t);
      tl.fromTo(n, { scale: n === el ? 1.07 : 1 }, { scale: n === el ? 1 : 1.07, duration: n === el ? d : d * 0.3, ease: "sine.inOut", immediateRender: false }, t);      // a little larger, so no ring pulls the frame's edge in
      tl.set(n, { filter: "none", scale: 1 }, t + d + 0.001); };
    if (prev) bend(prev);
    on(tl, el, t); bend(el);
    tl.fromTo(el, { clipPath: "circle(0px at 50% 50%)" }, { clipPath: `circle(${far.toFixed(0)}px at 50% 50%)`, duration: d, ease, immediateRender: false }, t); tl.set(el, { clipPath: "none" }, t + d + 0.001);
    return d;
  };
  /** the picture burns away like paper: holes with a glowing edge and a charred rim open where the noise is highest, and the next scene is behind them */
  R["fx-burn"] = (tl, el, prev, t, W, H, k, seed) => {
    const d = 1.05; on(tl, el, t); if (!prev) return d;
    const HARD = 26, keep = (hole, soft) => { const s = HARD / (soft || 1); return `0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${s} 0 0 0 ${(-s * hole).toFixed(3)}`; };
    // from the hole outwards: white-hot, orange, char, then the picture itself, which darkens towards the char
    const rims = [["#fff3b0", 0, 1], ["#ff8a00", 0.016, 1], ["#c22a00", 0.036, 1.4], ["#140a06", 0.052, 1.6]], from = 0.08, to = 0.8;
    const f = lens(prev, `<feTurbulence type="fractalNoise" baseFrequency="${(5.5 / Math.max(W, H)).toFixed(5)}" numOctaves="5" seed="${1 + Math.round(rnd(seed, 1) * 90)}" result="n"/>`
      + rims.map(([c, o, s], i) => `<feColorMatrix in="n" values="${keep(from + o, s)}" result="k${i}"/><feFlood flood-color="${c}"/><feComposite in2="k${i}" operator="in" result="c${i}"/>`).join("")
      + `<feColorMatrix in="n" values="${keep(from + 0.075, 4)}" result="kp"/><feComposite in="SourceGraphic" in2="kp" operator="in" result="p"/><feMerge>${rims.map((_, i) => `<feMergeNode in="c${i}"/>`).join("")}<feMergeNode in="p"/></feMerge>`);
    tl.set(prev, { filter: f.url, zIndex: 3 }, t);
    [...rims.map(([, o, s]) => [o, s]), [0.075, 4]].forEach(([o, s], i) => tl.fromTo(f.all("feColorMatrix")[i], { attr: { values: keep(from + o, s) } }, { attr: { values: keep(to + o, s) }, duration: d, ease: "sine.in", immediateRender: false }, t));
    tl.set(prev, { filter: "none", zIndex: "auto", opacity: 0 }, t + d + 0.001);
    return d;
  };
  R["fx-tv-off"] = (tl, el, prev, t) => { if (prev) { tl.set(prev, { zIndex: 3 }, t); leave(tl, prev, { scaleY: 1, scaleX: 1, filter: "brightness(1)" }, { scaleY: 0.006, filter: "brightness(4)" }, 0.22, t, "power3.in"); tl.to(prev, { scaleX: 0, duration: 0.14, ease: "power2.in" }, t + 0.22); } tl.set(el, { opacity: 0 }, t); tl.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.2, immediateRender: false }, t + 0.38); return 0.58; };
  R["fx-strips"] = (tl, el, prev, t, W, H) => { on(tl, el, t); tl.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.01 }, t + 0.32); const cs = ["var(--accent)", "var(--accent2)", "var(--ink)"]; cs.forEach((c, i) => { const s = veil(el, { background: c, zIndex: String(15 + i) }); tl.set(s, { opacity: 0 }, 0); tl.fromTo(s, { xPercent: -101, opacity: 1 }, { xPercent: 0, opacity: 1, duration: 0.3, ease: "power3.inOut", immediateRender: false }, t + i * 0.06); tl.to(s, { xPercent: 101, duration: 0.3, ease: "power3.inOut" }, t + 0.36 + (2 - i) * 0.06); tl.set(s, { opacity: 0 }, t + 0.8); }); return 0.8; };
  R["fx-paint"] = (tl, el, prev, t, W, H, k, seed) => { on(tl, el, t); const n = 6; tl.set(el, { opacity: 0 }, t); tl.set(el, { opacity: 1 }, t + 0.42); for (let i = 0; i < n; i++) { const s = veil(el, { inset: "auto", left: "-10%", width: "120%", top: (i * 100) / n - 1 + "%", height: 100 / n + 3 + "%", background: i % 2 ? "var(--accent)" : "var(--accent2)", borderRadius: "40% 8% 30% 12%", transformOrigin: "0% 50%" }); tl.set(s, { opacity: 0 }, 0); tl.set(s, { opacity: 1, transformOrigin: "0% 50%" }, t); tl.fromTo(s, { scaleX: 0 }, { scaleX: 1, duration: 0.3, ease: "power2.inOut", immediateRender: false }, t + i * 0.025); tl.set(s, { transformOrigin: "100% 50%" }, t + 0.44); tl.to(s, { scaleX: 0, duration: 0.3, ease: "power2.inOut" }, t + 0.45 + i * 0.025); tl.set(s, { opacity: 0 }, t + 0.92); } return 0.92; };

  X.fxParts = { mk, abs, svg, draw, rep, yo, pop, count, num, rnd };
})();

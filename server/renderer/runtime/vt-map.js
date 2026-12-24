/* Route maps: a map with pins whose route travels from stop to stop. vt/routemap.py works out the picture (outlines in view, pins, where each name
   sits without covering another); this file draws and moves it, for the scene element `route_map` and the full-screen graphic `route-map`.
   Only tweens on the video's own timeline: a jump to any second shows the right map. The traveller is a plain dot: a plane would claim a flight. */
(function () {
  "use strict";
  const X = window.VTX;
  if (!X) return;
  const NS = "http://www.w3.org/2000/svg";
  const sv = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs || {}) if (attrs[k] != null) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };
  const at = (g, t) => [0, 1].map((i) => (1 - t) * (1 - t) * g[i] + 2 * t * (1 - t) * g[2 + i] + t * t * g[4 + i]);

  /** Draw a map into `host`; returns run(tl, start, seconds, when) that plays it within that time; `when` = the second each stop is reached. `k` = colours. */
  X.drawMap = (host, map, k) => {
    const svg = sv("svg", { viewBox: `0 0 ${map.w} ${map.h}`, preserveAspectRatio: "xMidYMid slice", style: "position:absolute;inset:0;width:100%;height:100%;overflow:hidden" }, host);
    const cam = sv("g", {}, svg), fs = map.fs || 50, u = fs / 50;
    sv("path", { d: map.land || "", style: `fill:${k.land};stroke:${k.border};stroke-width:${1.2 * u};stroke-linejoin:round` }, cam);
    sv("path", { d: map.hot || "", style: `fill:${k.hot};stroke:${k.hotBorder};stroke-width:${2 * u};stroke-linejoin:round` }, cam);
    const legs = (map.legs || []).map((g) => {
      const d = `M${g[0]},${g[1]} Q${g[2]},${g[3]} ${g[4]},${g[5]}`;
      sv("path", { d, style: `fill:none;stroke:${k.name};stroke-width:${2.2 * u};stroke-linecap:round;stroke-dasharray:${0.1 * u} ${9 * u};opacity:.38` }, cam);      // the way ahead, dotted
      const under = sv("path", { d, style: `fill:none;stroke:${k.halo};stroke-width:${15 * u};stroke-linecap:round` }, cam), p = sv("path", { d, style: `fill:none;stroke:${k.route};stroke-width:${7 * u};stroke-linecap:round` }, cam);
      let len = 0, a = at(g, 0);
      for (let i = 1; i <= 40; i++) { const b = at(g, i / 40); len += Math.hypot(b[0] - a[0], b[1] - a[1]); a = b; }
      [under, p].forEach((x) => { x.setAttribute("stroke-dasharray", `${len + 1} ${len + 40 * u}`); x.setAttribute("stroke-dashoffset", len + 1 + 20 * u); });
      return { g, len, off: len + 1 + 20 * u, paths: [under, p] };
    });
    const dot = legs.length ? sv("circle", { r: 10 * u, cx: 0, cy: 0, style: `fill:#fff;stroke:${k.route};stroke-width:${5 * u};opacity:0` }, cam) : null;
    const pins = map.stops.map((s) => {
      const g = sv("g", { style: "opacity:0" }, cam), origin = `${s.x} ${s.y}`;
      const ring = sv("circle", { cx: s.x, cy: s.y, r: 13 * u, style: `fill:none;stroke:${k.pin};stroke-width:${3 * u}` }, g);
      sv("circle", { cx: s.x, cy: s.y, r: 12 * u, style: `fill:${k.pin};stroke:#fff;stroke-width:${4 * u}` }, g);
      const t = sv("text", { x: s.lx, y: s.ly, "text-anchor": "middle", "dominant-baseline": "central", style: `font-family:var(--font-head, sans-serif);font-weight:800;font-size:${fs}px;fill:${k.name};stroke:${k.halo};stroke-width:${9 * u}px;stroke-linejoin:round;paint-order:stroke` }, g);
      t.textContent = s.label;
      return { g, ring, origin };
    });
    return (tl, t0, secs, when) => {
      const n = legs.length, first = map.stops[0];
      if (!first) return;
      const lead = Math.min(0.5, secs * 0.12), per = n ? Math.max(0.35, Math.min(1.5, (secs * 0.82 - lead) / n)) : 0, said = when || [];
      const come = [Math.max(t0 + lead, said[0] ?? 0)];                         // when each stop is reached: on its word, or at an even pace
      legs.forEach((_, i) => come.push(said[i + 1] != null ? Math.max(come[i] + 0.4, said[i + 1]) : come[i] + per));
      const end = come[n] - t0;
      const pin = (i, t) => {
        tl.fromTo(pins[i].g, { opacity: 0, scale: 0.2, svgOrigin: pins[i].origin }, { svgOrigin: pins[i].origin, opacity: 1, scale: 1, duration: 0.42, ease: "back.out(2.2)" }, t);
        tl.fromTo(pins[i].ring, { scale: 1, opacity: 0.9, svgOrigin: pins[i].origin }, { svgOrigin: pins[i].origin, scale: 4.2, opacity: 0, duration: 0.9, ease: "power2.out" }, t + 0.12);
      };
      // starts close on the first place and pulls back to the whole route
      const z = n ? 1.7 : 1.28, x0 = map.w / 2 - first.x * z, y0 = map.h * 0.45 - first.y * z, lim = (v, size) => Math.min(0, Math.max(size - size * z, v));
      const view = (x, y, q) => ({ transform: `translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${q})` });       // the plain attribute: GSAP moves the origin of an SVG group on its own
      tl.fromTo(cam, { attr: view(lim(x0, map.w), lim(y0, map.h), z) }, { attr: view(0, 0, 1), duration: n ? Math.max(0.6, end * (said.length ? 0.55 : 0.9)) : Math.max(1, secs * 0.9), ease: n ? "power2.inOut" : "sine.out" }, t0);
      pin(0, said[0] != null ? Math.max(t0 + lead * 0.4, said[0]) : t0 + lead * 0.4);
      legs.forEach((l, i) => {
        const gap = come[i + 1] - come[i], d = Math.min(3.2, gap * 0.88), a = said.length ? come[i + 1] - d : come[i];      // on a word: the line arrives with it
        l.paths.forEach((p) => tl.fromTo(p, { attr: { "stroke-dashoffset": l.off } }, { attr: { "stroke-dashoffset": 0 }, duration: d, ease: "none" }, a));
        const steps = 16;
        for (let s = 0; s < steps; s++) { const p = at(l.g, s / steps), q = at(l.g, (s + 1) / steps); tl.fromTo(dot, { attr: { cx: p[0], cy: p[1] } }, { attr: { cx: q[0], cy: q[1] }, duration: d / steps, ease: "none", immediateRender: false }, a + (d * s) / steps); }
        pin(i + 1, a + d * 0.94);
      });
      if (dot) { tl.set(dot, { opacity: 1 }, come[0]); tl.to(dot, { opacity: 0, duration: 0.25 }, t0 + end); }
    };
  };

  /* the element: a card in the theme's own colours */
  if (X.C && X.h) X.C.route_map = (d, ctx) => {
    const box = X.h("div", "rm-card"), map = d.map || { w: 1000, h: 1000, stops: [] };
    box.style.setProperty("--ar", map.w + " / " + map.h);
    const run = X.drawMap(box, map, { land: "color-mix(in srgb, var(--ink) 13%, var(--card))", border: "color-mix(in srgb, var(--ink) 24%, var(--card))", hot: "color-mix(in srgb, var(--accent) 30%, var(--card))",
      hotBorder: "color-mix(in srgb, var(--accent) 62%, var(--card))", route: "var(--accent)", pin: "var(--accent)", name: "var(--ink)", halo: "var(--card)" });
    return { el: box, enter(tl, t, M) {
      tl.fromTo(box, { opacity: 0, scale: 0.94 }, { opacity: 1, scale: 1, duration: M.dur, ease: "power3.out" }, t);
      run(tl, t + 0.1, Math.max(1.6, Math.min(1.1 + 1.25 * (map.legs || []).length, (d.until || (ctx && ctx.end) || t + 6) - t - 0.3)), d.line_at);
    } };
  };

  /* the graphic: the whole frame; colours are the route (--c1), the land it crosses (--c2) and the names (--c3) */
  if (X.fx && X.fx.graphic) X.fx.graphic["route-map"] = (el, tl, a, b, c) => {
    const map = c.map || { w: 1000, h: 1000 * (c.H / c.W), stops: [] };
    const sea = document.createElement("div");
    sea.style.cssText = "position:absolute;inset:0;background:color-mix(in srgb, var(--c2) 13%, #05070d)";
    el.appendChild(sea);
    X.drawMap(sea, map, { land: "color-mix(in srgb, var(--c2) 26%, #0a0e18)", border: "color-mix(in srgb, var(--c2) 40%, #0a0e18)", hot: "color-mix(in srgb, var(--c2) 58%, #0a0e18)", hotBorder: "color-mix(in srgb, var(--c2) 85%, #fff)",
      route: "var(--c1)", pin: "var(--c1)", name: "var(--c3)", halo: "color-mix(in srgb, var(--c2) 13%, #05070d)" })(tl, a, b - a);
    tl.fromTo(sea, { opacity: 0 }, { opacity: 1, duration: 0.3, ease: "none" }, a);
    tl.to(sea, { opacity: 0, duration: 0.3, ease: "none" }, Math.max(a + 0.4, b - 0.3));
  };
})();

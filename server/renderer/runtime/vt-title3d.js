/* 3D titles: solid letters with a real camera, for the graphics `title-3d-*` (design/effects.json). Drawn with three.js, which the page loads only
   when a video has one (compose/composer.py `_uses_3d`) or when one is put on while the editor is open.
   The browser writes the words and their outline is traced from that picture, so Bangla conjuncts, vowel signs and any typeface come out exactly
   as they do in the captions: no font file is read and nothing is shaped by hand. Every frame is worked out from the time alone. */
(function () {
  "use strict";
  const X = window.VTX;
  if (!X || !X.fxParts) return;
  const { mk, rnd } = X.fxParts, G = X.fx.graphic;
  const HERE = document.currentScript && document.currentScript.src;
  const JOINED = /[\u0600-\u06ff\u0900-\u0dff]/;                                             // scripts whose letters hang together: moved word by word
  const EM = 200;                                                                            // pixels per em while tracing

  /* ---------------------------------------------------------------- outlines */
  const font = (px, fam) => `${fam.weight} ${px}px ${fam.name}`;
  /** The outline of written words as closed loops [[x, y], ...] in em, y up, the baseline at 0; solid on the left of the way round. */
  function trace(text, fam) {
    const cv = document.createElement("canvas"), pad = Math.round(EM * 0.35);
    let g = cv.getContext("2d", { willReadFrequently: true });
    g.font = font(EM, fam);
    const w = cv.width = Math.ceil(g.measureText(text).width) + 2 * pad, h = cv.height = Math.round(EM * 2.1), base = Math.round(EM * 1.35);
    g = cv.getContext("2d", { willReadFrequently: true });
    g.font = font(EM, fam); g.fillStyle = "#fff"; g.fillText(text, pad, base);
    const px = g.getImageData(0, 0, w, h).data, A = (x, y) => px[4 * (y * w + x) + 3] / 255 - 0.5;
    const next = new Map(), pt = new Map();
    const cross = (x0, y0, x1, y1) => { const a = A(x0, y0), b = A(x1, y1), k = a / (a - b); return [x0 + (x1 - x0) * k, y0 + (y1 - y0) * k]; };
    for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
      const a = A(x, y) >= 0, b = A(x + 1, y) >= 0, c = A(x + 1, y + 1) >= 0, d = A(x, y + 1) >= 0, code = (a ? 8 : 0) | (b ? 4 : 0) | (c ? 2 : 0) | (d ? 1 : 0);
      if (code === 0 || code === 15) continue;
      const T = 2 * (y * w + x), L = T + 1, B = 2 * ((y + 1) * w + x), Rt = 2 * (y * w + x + 1) + 1;
      if (a !== b && !pt.has(T)) pt.set(T, cross(x, y, x + 1, y));
      if (a !== d && !pt.has(L)) pt.set(L, cross(x, y, x, y + 1));
      if (d !== c && !pt.has(B)) pt.set(B, cross(x, y + 1, x + 1, y + 1));
      if (b !== c && !pt.has(Rt)) pt.set(Rt, cross(x + 1, y, x + 1, y + 1));
      const mid = A(x, y) + A(x + 1, y) + A(x + 1, y + 1) + A(x, y + 1) >= 0;
      const S = { 1: [[L, B]], 2: [[B, Rt]], 3: [[L, Rt]], 4: [[Rt, T]], 5: mid ? [[L, T], [Rt, B]] : [[L, B], [Rt, T]], 6: [[B, T]], 7: [[L, T]], 8: [[T, L]], 9: [[T, B]], 10: mid ? [[T, Rt], [B, L]] : [[T, L], [B, Rt]], 11: [[T, Rt]], 12: [[Rt, L]], 13: [[Rt, B]], 14: [[B, L]] }[code];
      for (const [s, e] of S) next.set(s, e);
    }
    const loops = [];
    while (next.size) {
      const loop = [], first = next.keys().next().value;
      for (let k = first; next.has(k);) { const n = next.get(k); next.delete(k); loop.push(pt.get(k)); k = n; }
      if (loop.length > 8) loops.push(tidy(loop).map(([x, y]) => [(x - pad) / EM, (base - y) / EM]).reverse());
    }
    return loops.filter((l) => l.length > 2 && Math.abs(area(l)) > 2e-5);
  }
  const area = (l) => { let s = 0; for (let i = 0, j = l.length - 1; i < l.length; j = i++) s += l[j][0] * l[i][1] - l[i][0] * l[j][1]; return s / 2; };
  /** Smooth the pixel steps away but keep real corners, then keep only the points that matter. */
  function tidy(p) {
    const n = p.length, k = 4;
    const turn = p.map((q, i) => { const a = p[(i - k + n) % n], b = p[(i + k) % n]; let d = Math.atan2(b[1] - q[1], b[0] - q[0]) - Math.atan2(q[1] - a[1], q[0] - a[0]); d = Math.abs(d); return d > Math.PI ? 2 * Math.PI - d : d; });
    const corner = turn.map((v, i) => v > 0.6 && v >= turn[(i + 1) % n] && v >= turn[(i - 1 + n) % n]);
    let q = p;
    for (let r = 0; r < 2; r++) q = q.map((c, i) => (corner[i] ? c : [0, 1].map((a) => (q[(i - 1 + n) % n][a] + 2 * c[a] + q[(i + 1) % n][a]) / 4)));
    const keep = new Uint8Array(n), far = (i) => { let m = 0, at = i; for (let j = 0; j < n; j++) { const d = Math.hypot(q[j][0] - q[i][0], q[j][1] - q[i][1]); if (d > m) { m = d; at = j; } } return at; };
    const s = Math.max(0, corner.indexOf(true)), e = far(s), jobs = [[s, e], [e, s + n]];
    keep[s] = keep[e] = 1;
    while (jobs.length) {
      const [i, j0] = jobs.pop(), j = j0 < i ? j0 + n : j0, a = q[i % n], b = q[j % n], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
      let m = 0, at = -1;
      for (let t = i + 1; t < j; t++) { const c = q[t % n], d = Math.abs((c[0] - a[0]) * dy - (c[1] - a[1]) * dx) / L; if (d > m) { m = d; at = t; } }
      if (m > 0.22) { keep[at % n] = 1; jobs.push([i, at], [at, j]); }
    }
    return q.filter((_, i) => keep[i]);
  }

  /* ---------------------------------------------------------------- solid letters */
  const inside = (p, l) => { let r = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) if ((l[i][1] > p[1]) !== (l[j][1] > p[1]) && p[0] < ((l[j][0] - l[i][0]) * (p[1] - l[i][1])) / (l[j][1] - l[i][1]) + l[i][0]) r = !r; return r; };
  /** Loops -> { face, side }: flat fronts with a rounded edge, and the depth behind them. */
  function solid(T, loops, depth, bevel, box) {
    const outer = loops.filter((l) => area(l) > 0).map((l) => ({ l, a: area(l), holes: [] })).sort((a, b) => a.a - b.a);
    loops.filter((l) => area(l) < 0).forEach((h) => { const o = outer.find((x) => x.a > -area(h) && inside(h[0], x.l)); if (o) o.holes.push(h); });
    const parts = { face: { p: [], n: [], c: [], i: [] }, side: { p: [], n: [], c: [], i: [] } }, half = depth / 2, STEP = 3;
    const put = (P, x, y, z, nx, ny, nz) => { P.p.push(x, y, z); P.n.push(nx, ny, nz); const k = Math.max(0, Math.min(1, (y - box.y0) / (box.y1 - box.y0))); P.c.push(k, k, k); return P.p.length / 3 - 1; };
    for (const o of outer) {
      const rings = [o.l, ...o.holes], v = (l) => l.map(([x, y]) => new T.Vector2(x, y)), tris = T.ShapeUtils.triangulateShape(v(o.l), o.holes.map(v)), all = rings.flat();
      for (const s of [1, -1]) { const F = s > 0 ? parts.face : parts.side, at = F.p.length / 3; all.forEach(([x, y]) => put(F, x, y, s * half, 0, 0, s)); tris.forEach(([a, b, c]) => (s > 0 ? F.i.push(at + a, at + b, at + c) : F.i.push(at + a, at + c, at + b))); }
      for (const l of rings) {
        const n = l.length, en = l.map((p, i) => { const q = l[(i + 1) % n], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[1] - p[1]) / L, -(q[0] - p[0]) / L]; });
        const joint = l.map((p, i) => { const a = en[(i - 1 + n) % n], b = en[i], m = [a[0] + b[0], a[1] + b[1]], L = Math.hypot(m[0], m[1]) || 1, u = [m[0] / L, m[1] / L], cos = a[0] * b[0] + a[1] * b[1]; return { u, out: Math.min(1.8, 1 / Math.max(0.3, Math.sqrt((1 + cos) / 2))), soft: cos > 0.8 }; });
        const strip = (P, i, prof) => {
          const j = (i + 1) % n, at = P.p.length / 3;
          for (const [off, z, k, nz] of prof) for (const [q, J] of [[i, joint[i]], [j, joint[j]]]) { const N = J.soft ? J.u : en[i]; put(P, l[q][0] + J.u[0] * off * J.out, l[q][1] + J.u[1] * off * J.out, z, N[0] * k, N[1] * k, nz); }
          for (let r = 0; r + 1 < prof.length; r++) { const a = at + 2 * r; P.i.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
        };
        const arc = Array.from({ length: STEP + 1 }, (_, s) => { const f = (s / STEP) * Math.PI / 2; return [bevel * Math.sin(f), half - bevel * (1 - Math.cos(f)), Math.sin(f), Math.cos(f)]; });
        for (let i = 0; i < n; i++) { strip(parts.face, i, arc); strip(parts.side, i, [[bevel, half - bevel, 1, 0], [bevel, bevel - half, 1, 0]]); strip(parts.side, i, arc.map(([o1, z, k, nz]) => [o1, -z, k, -nz]).reverse()); }
      }
    }
    const geo = (P) => { const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(P.p, 3)); g.setAttribute("normal", new T.Float32BufferAttribute(P.n, 3)); g.setAttribute("color", new T.Float32BufferAttribute(P.c, 3)); g.setIndex(P.i); return g; };
    return { face: geo(parts.face), side: geo(parts.side) };
  }

  /* ---------------------------------------------------------------- the studio: one drawing context for every title on the page, and the light it reflects */
  function studio(T) {
    if (X.title3dStudio) return X.title3dStudio;
    const gl = new T.WebGLRenderer({ antialias: true, alpha: true });
    gl.outputColorSpace = T.SRGBColorSpace; gl.toneMapping = T.NeutralToneMapping; gl.setClearColor(0, 0); gl.setPixelRatio(1);
    const w = 128, h = 64, d = new Float32Array(w * h * 4);
    const lamp = (u, v, cu, cv, ru, rv) => Math.max(0, Math.min(1, 6 * (1 - Math.max(Math.abs(((u - cu + 1.5) % 1) - 0.5) / ru, Math.abs(v - cv) / rv))));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {            // a light room with a bright ceiling, two tall windows, one behind the camera, and a floor that glows a little
      const u = x / w, v = y / h, l = (0.5 + 1.0 * Math.pow(v, 1.4)) * (1 - 0.55 * Math.exp(-Math.pow((v - 0.47) / 0.035, 2))) + 5 * lamp(u, v, 0.25, 0.86, 0.2, 0.07) + 4 * lamp(u, v, 0.06, 0.58, 0.035, 0.24) + 3 * lamp(u, v, 0.46, 0.56, 0.03, 0.26) + 2.2 * lamp(u, v, 0.27, 0.62, 0.09, 0.03) + 1.6 * lamp(u, v, 0.75, 0.6, 0.12, 0.12) + 0.22 * lamp(u, v, 0.25, 0.2, 0.4, 0.1), i = 4 * (y * w + x);
      d[i] = d[i + 1] = d[i + 2] = l; d[i + 3] = 1;
    }
    const map = new T.DataTexture(d, w, h, T.RGBAFormat, T.FloatType); map.mapping = T.EquirectangularReflectionMapping; map.magFilter = map.minFilter = T.LinearFilter; map.needsUpdate = true;
    const pm = new T.PMREMGenerator(gl), env = pm.fromEquirectangular(map).texture;
    pm.dispose(); map.dispose();
    return (X.title3dStudio = { gl, env });
  }
  /* the painted horizon of chrome lettering: bright sky, a hard dark line, a light floor */
  const BAND = "\ndiffuseColor.rgb *= vColor.r > 0.46 ? mix(0.72, 1.35, smoothstep(0.46, 0.9, vColor.r)) : mix(1.15, 0.34, smoothstep(0.02, 0.46, vColor.r));";
  /** A colour that runs from `low` at the foot of the letters to `high` at their head. The geometry carries the height as a grey vertex colour. */
  function paint(T, low, high, o) {
    const { glow, chrome, ...rest } = o, m = new T.MeshStandardMaterial(Object.assign({ color: 0xffffff, vertexColors: true }, rest)), a = { value: new T.Color(low) }, b = { value: new T.Color(high) };
    m.onBeforeCompile = (s) => { s.uniforms.cLow = a; s.uniforms.cHigh = b; s.fragmentShader = "uniform vec3 cLow, cHigh;\n" + s.fragmentShader.replace("#include <color_fragment>", "diffuseColor.rgb *= mix(cLow, cHigh, smoothstep(0.0, 1.0, vColor.r));" + (chrome ? BAND : "")).replace("#include <emissivemap_fragment>", glow ? "totalEmissiveRadiance *= mix(cLow, cHigh, vColor.r);" : ""); };
    m.customProgramCacheKey = () => "t3d" + (glow ? 1 : 0) + (chrome ? 1 : 0);
    if (glow) { m.emissive = new T.Color(1, 1, 1); m.emissiveIntensity = glow; }
    return m;
  }
  const mix = (T, c, to, k) => "#" + new T.Color(c).lerp(new T.Color(to), k).getHexString();

  /* ---------------------------------------------------------------- finishes: (three, main colour, second colour) -> what faces and sides are made of */
  const FINISH = {
    gold: (T, a, b) => ({ face: paint(T, mix(T, a, "#000000", 0.18), mix(T, a, "#fff08a", 0.55), { metalness: 1, roughness: 0.16 }), side: paint(T, mix(T, b, "#000000", 0.35), b, { metalness: 1, roughness: 0.32 }) }),
    chrome: (T, a, b) => ({ face: paint(T, a, a, { metalness: 1, roughness: 0.07, chrome: true }), side: paint(T, mix(T, b, "#000000", 0.4), b, { metalness: 1, roughness: 0.18 }) }),
    candy: (T, a, b) => ({ face: paint(T, a, mix(T, a, "#ffffff", 0.22), { metalness: 0, roughness: 0.12 }), side: paint(T, mix(T, b, "#000000", 0.15), b, { metalness: 0, roughness: 0.2 }) }),
    clay: (T, a, b) => ({ face: paint(T, mix(T, a, "#000000", 0.05), mix(T, a, "#ffffff", 0.08), { metalness: 0, roughness: 0.95 }), side: paint(T, mix(T, b, "#000000", 0.1), b, { metalness: 0, roughness: 1 }) }),
    neon: (T, a, b) => ({ face: paint(T, a, mix(T, a, "#ffffff", 0.45), { metalness: 0, roughness: 0.5, glow: 0.9 }), side: paint(T, mix(T, b, "#000000", 0.3), b, { metalness: 0.4, roughness: 0.4 }), glow: a }),
    ice: (T, a, b) => ({ face: paint(T, a, "#ffffff", { metalness: 0.15, roughness: 0.04, transparent: true, opacity: 0.86 }), side: paint(T, b, mix(T, b, "#ffffff", 0.5), { metalness: 0.2, roughness: 0.08, transparent: true, opacity: 0.8 }) }),
    block: (T, a, b) => ({ face: new T.MeshBasicMaterial({ color: a, toneMapped: false }), side: new T.MeshBasicMaterial({ color: b, toneMapped: false }) }),
    stone: (T, a, b) => ({ face: paint(T, mix(T, a, "#000000", 0.3), a, { metalness: 0, roughness: 1, bumpMap: grain(T), bumpScale: 3 }), side: paint(T, mix(T, b, "#000000", 0.45), b, { metalness: 0, roughness: 1 }) }),
  };
  function grain(T) {
    const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d"), d = g.createImageData(256, 256);
    for (let i = 0; i < 65536; i++) { const x = i % 256, y = i >> 8, v = 90 + 90 * rnd("stone", (x >> 3) + 64 * (y >> 3)) + 70 * rnd("grit", i); d.data[4 * i] = d.data[4 * i + 1] = d.data[4 * i + 2] = v; d.data[4 * i + 3] = 255; }
    g.putImageData(d, 0, 0); const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; return t;
  }

  /* ---------------------------------------------------------------- moves: (seconds in, seconds left, unit number, units) -> where a letter or word is; and the camera */
  const clamp = (v) => Math.max(0, Math.min(1, v)), out = (v) => 1 - Math.pow(1 - clamp(v), 4), back = (v, s) => { v = clamp(v) - 1; s = s || 1.9; return v * v * ((s + 1) * v + s) + 1; };
  const bounce = (v) => { v = clamp(v); const n = 7.5625, d = 2.75; return v < 1 / d ? n * v * v : v < 2 / d ? n * (v -= 1.5 / d) * v + 0.75 : v < 2.5 / d ? n * (v -= 2.25 / d) * v + 0.9375 : n * (v -= 2.625 / d) * v + 0.984375; };
  const sway = (t, a) => ({ ry: a * Math.sin(t * 1.1), rx: 0.35 * a * Math.sin(t * 0.8 + 1) });
  const lag = (i, n, all) => (n > 1 ? (i / (n - 1)) * all : 0);
  const MOVE = {
    turn: { all: (t) => { const k = out(t / 1.3), s = sway(t, 0.3); return { ry: -Math.PI * 1.9 * (1 - k) + s.ry * k, rx: s.rx, s: 0.25 + 0.75 * k, o: clamp(t * 5) }; } },
    fly: { all: (t) => { const k = out(t / 1.5), s = sway(t, 0.26); return { z: -26 * (1 - k), ry: 0.95 * (1 - k) + s.ry * k, rx: -0.5 * (1 - k) + s.rx, y: 1.4 * (1 - k), o: clamp(t * 3) }; } },
    drop: { unit: (t, i, n) => { const u = t - lag(i, n, 0.55), k = bounce(u / 0.8); return { y: 3.2 * (1 - k), rz: (rnd("drop", i) - 0.5) * 1.4 * (1 - out(u / 0.8)), o: clamp(u * 12) }; }, all: (t) => sway(t, 0.24) },
    pop: { unit: (t, i, n) => { const u = t - lag(i, n, 0.5), k = back(u / 0.5, 2.6); return { s: Math.max(0.001, k), ry: -1.2 * (1 - clamp(u / 0.5)), o: u > 0 ? 1 : 0 }; }, all: (t) => sway(t, 0.28) },
    flicker: { all: (t) => { const s = sway(t, 0.32), on = [0, 0.05, 0.1, 0.2, 0.26, 0.4, 0.46, 0.55].filter((x) => t >= x).length; return { ...s, o: [0, 0.9, 0.15, 0.8, 0.25, 1, 0.5, 1, 1][on] }; } },
    stand: { all: (t) => { const k = back(t / 0.8, 1.5), s = sway(t, 0.2); return { rx: -1.5 * (1 - k) + 0.12 + s.rx, ry: -0.42 + s.ry, y: -0.6 * (1 - k), o: clamp(t * 8) }; } },
    flip: { unit: (t, i, n) => { const u = t - lag(i, n, 0.6), k = out(u / 0.8); return { ry: -Math.PI * (1 - k), z: -3 * (1 - k), o: clamp(u * 6) }; }, all: (t) => sway(t, 0.3) },
    slam: { all: (t) => { const k = clamp(t / 0.22), hit = t > 0.22 ? Math.exp(-(t - 0.22) * 9) : 0, s = sway(t - 0.22, 0.16); return { z: 9 * (1 - k * k), rx: 0.28 * (1 - k) + s.rx + 0.1 * hit * Math.sin(t * 60), ry: t > 0.22 ? s.ry : 0, y: 0.12 * hit * Math.sin(t * 75), o: clamp(t * 9) }; } },
  };

  let loading = null;
  const three = () => (window.THREE ? Promise.resolve(window.THREE) : (loading = loading || import(new URL("three.module.js", HERE || location.href).href).then((T) => (window.THREE = window.THREE || T))));

  function title(el, tl, a, b, c, finish, move, o) {
    o = o || {};
    const cs = getComputedStyle(el), col = (v, d) => (cs.getPropertyValue(v) || d).trim() || d, c1 = col("--c1", "#ffc83d"), c2 = col("--c2", "#8a5a00");
    const lines = (c.lines.some((l) => l.trim()) ? c.lines : ["3D"]).map((l) => l.trim()).filter(Boolean).slice(0, 4);
    const fam = { weight: o.weight || 800, name: `"${o.font || "Baloo Da 2"}", "Anek Bangla", "Baloo Da 2", sans-serif` };
    const m = document.createElement("canvas").getContext("2d"); m.font = font(100, fam);
    const wide = Math.max(...lines.map((l) => m.measureText(l).width / 100), 0.5), fs = Math.min(5.4, 18.4 / wide), gap = lines.some((l) => JOINED.test(l)) ? 1.24 : 1.06, high = lines.length * gap * fs;       // everything in the graphic's own em (it is 20em wide)
    const box = mk(el, { position: "relative", height: high.toFixed(2) + "em" }), CW = 27, CH = high + 9;                                        // room around the words for the turn and the drop
    const cv = document.createElement("canvas"), px = Math.min(1.6, Math.max(1, window.devicePixelRatio || 1)) * c.em;
    cv.width = Math.round(CW * px); cv.height = Math.round(CH * px);
    Object.assign(cv.style, { position: "absolute", left: "50%", top: "50%", width: CW + "em", height: CH.toFixed(2) + "em", transform: "translate(-50%,-50%)" });
    box.appendChild(cv);
    const page = cv.getContext("2d");
    let scene = null, last = 0, waiting = false;
    const make = (T) => {
      const st = studio(T), sc = new T.Scene(), cam = new T.PerspectiveCamera(28, CW / CH, 0.5, 200), root = new T.Group(), units = [], F = FINISH[finish](T, c1, c2);
      cam.position.z = CH / 2 / Math.tan((14 * Math.PI) / 180);
      sc.environment = st.env; sc.environmentIntensity = o.env || 1;
      const sun = new T.DirectionalLight(0xffffff, o.sun == null ? 1.6 : o.sun); sun.position.set(-6, 9, 12); sc.add(sun, root);
      lines.forEach((l, li) => {
        const total = m.measureText(l).width / 100, pieces = [];
        const cut = JOINED.test(l) || !window.Intl || !Intl.Segmenter ? l.split(/(\s+)/) : Array.from(new Intl.Segmenter("en", { granularity: "grapheme" }).segment(l), (s) => s.segment);
        let before = "";
        for (const s of cut) { if (s.trim()) pieces.push([s, m.measureText(before + s).width / 100 - m.measureText(s).width / 100]); before += s; }
        const y = (lines.length - 1) / 2 - li;
        for (const [s, x] of pieces) {
          const loops = trace(s, fam); if (!loops.length) continue;
          const xs = loops.flat().map((p) => p[0]), mid = (Math.min(...xs) + Math.max(...xs)) / 2;
          const g = solid(T, loops.map((q) => q.map(([u, v]) => [u - mid, v - 0.33])), o.depth || 0.3, o.bevel || 0.022, { y0: -0.35, y1: 0.45 }), u = new T.Group();
          const uv = g.face.getAttribute("position"), t = new Float32Array(uv.count * 2); for (let i = 0; i < uv.count; i++) { t[2 * i] = uv.getX(i) * 1.5; t[2 * i + 1] = uv.getY(i) * 1.5; } g.face.setAttribute("uv", new T.BufferAttribute(t, 2));
          u.add(new T.Mesh(g.side, F.side), new T.Mesh(g.face, F.face));
          const holder = new T.Group(); holder.position.set((x + mid - total / 2) * fs, y * gap * fs, 0); holder.scale.setScalar(fs); holder.add(u); root.add(holder); units.push(u);
        }
      });
      (X.worldDisposers || (X.worldDisposers = [])).push(() => { scene = null; sc.traverse((n) => { if (n.geometry) n.geometry.dispose(); }); F.face.dispose(); F.side.dispose(); });
      return { T, st, sc, cam, root, units, F };
    };
    const set = (g, p) => { g.position.set(p.x || 0, p.y || 0, p.z || 0); g.rotation.set(p.rx || 0, p.ry || 0, p.rz || 0); g.scale.setScalar(p.s == null ? 1 : p.s); };
    const drawAt = (k) => {
      last = k;
      if (!window.THREE) { if (!waiting) { waiting = true; three().then(() => document.fonts.load(font(40, fam), lines.join(" "))).then(() => drawAt(last)).catch((e) => console.warn("3D titles are unavailable", e)); } return; }
      try { scene = scene || make(window.THREE); } catch (e) { console.warn("3D titles are unavailable; the words are drawn flat", e); flat(); return; }
      const t = k * (b - a), M = MOVE[move], { st, sc, cam, root, units } = scene, p = M.all(t);
      set(root, { ...p, z: (p.z || 0) * 1.6, y: (p.y || 0) * fs });
      units.forEach((u, i) => { const q = M.unit ? M.unit(t, i, units.length) : {}; set(u, q); u.visible = q.o == null || q.o > 0.01; });
      if (st.gl.domElement.width !== cv.width || st.gl.domElement.height !== cv.height) st.gl.setSize(cv.width, cv.height, false);
      st.gl.render(sc, cam);
      page.clearRect(0, 0, cv.width, cv.height); page.globalAlpha = p.o == null ? 1 : p.o; page.drawImage(st.gl.domElement, 0, 0); page.globalAlpha = 1;
    };
    const flat = () => { page.clearRect(0, 0, cv.width, cv.height); page.font = font(fs * px, fam); page.textAlign = "center"; page.textBaseline = "middle"; page.fillStyle = c1; lines.forEach((l, i) => page.fillText(l, cv.width / 2, cv.height / 2 + (i - (lines.length - 1) / 2) * gap * fs * px)); };
    cv.style.filter = finish === "neon" ? `drop-shadow(0 0 .35em ${c1}) drop-shadow(0 0 1.1em ${c1})` : "drop-shadow(0 .28em .3em rgba(0,0,0,.38))";
    const clock = {}; Object.defineProperty(clock, "k", { get: () => last, set: drawAt, enumerable: true });
    tl.fromTo(clock, { k: 0 }, { k: 1, duration: Math.max(0.05, b - a), ease: "none", immediateRender: false }, a);
  }
  const add = (id, ...how) => { G[id] = (el, tl, a, b, c) => title(el, tl, a, b, c, ...how); };
  add("title-3d-gold", "gold", "turn", { font: "Baloo Da 2" });
  add("title-3d-chrome", "chrome", "fly", { font: "Anek Bangla" });
  add("title-3d-candy", "candy", "drop", { font: "Baloo Da 2", bevel: 0.035 });
  add("title-3d-clay", "clay", "pop", { font: "Baloo Da 2", bevel: 0.04, env: 1.15 });
  add("title-3d-neon", "neon", "flicker", { font: "Baloo Da 2", weight: 700, env: 0.6, sun: 0.5 });
  add("title-3d-ice", "ice", "flip", { font: "Anek Bangla", bevel: 0.03 });
  add("title-3d-block", "block", "stand", { font: "Anek Bangla", depth: 0.7, bevel: 0.002 });
  add("title-3d-stone", "stone", "slam", { font: "Hind Siliguri", weight: 700, depth: 0.5, env: 0.8, sun: 2.6 });
})();

/* The 3D stage for drawn scenes (docs/plans/PLAN-APP-FILM.MD): a phone, a laptop, sheets and blocks with real depth and light, showing the person's own
   pictures and screen recordings, moved by the scene's one paused GSAP timeline.

   Every object is a plain set of numbers (x, y, z, w, rx, ry, rz ...) in the frame's own pixels, so `tl.to(phone, { ry: 20 }, 1.2)` moves it. The picture
   at a moment depends on that moment only: no clock, no chance. Each object also has an empty <div data-vt-id> where it is seen: that is what the layout
   check measures and what a person selects, moves, sizes, turns or hides in the editor (those edits are CSS on the div, read back here).

   Nothing limits a scene to these objects: `object()` takes anything three.js can build (all of it is there as THREE), and `each()` runs any code of the
   scene's own for every frame: canvas, shaders, particles, SVG, numbers. */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const { AdditiveBlending, BoxGeometry, BufferGeometry, CanvasTexture, CircleGeometry, CylinderGeometry, DirectionalLight, DoubleSide, Euler, ExtrudeGeometry, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, PerspectiveCamera, PlaneGeometry, PMREMGenerator, RingGeometry, Scene, Shape, ShapeGeometry, SRGBColorSpace, Texture, Vector3, WebGLRenderer, Box3 } = THREE;
const rad = (d) => (d * Math.PI) / 180, clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, k) => a + (b - a) * k;
const easeOut = (k) => 1 - Math.pow(1 - clamp(k), 4), easeIn = (k) => Math.pow(clamp(k), 3), back = (k, c = 1.5) => { k = clamp(k); return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); };

/* ------------------------------------------------------------------ shapes, each made once */
const kept = new Map(), once = (key, make) => { if (!kept.has(key)) kept.set(key, make()); return kept.get(key); };
function rounded(w, h, r) {
  const s = new Shape(), x = -w / 2, y = -h / 2; r = Math.min(r, w / 2, h / 2);
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0); s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2);
  s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI); s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
  return s;
}
/** a flat rounded sheet whose picture fills it from corner to corner */
const sheet = (w, h, r) => once(`sheet ${w.toFixed(1)} ${h.toFixed(1)} ${r.toFixed(1)}`, () => {
  const g = new ShapeGeometry(rounded(w, h, r), 14), p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5);
  return g;
});
/** a rounded slab with softened edges; its front is at z = 0 */
const slab = (w, h, r, d, b = 1.2) => once(`slab ${w.toFixed(1)} ${h.toFixed(1)} ${r.toFixed(1)} ${d} ${b}`, () => {
  const g = new ExtrudeGeometry(rounded(w - 2 * b, h - 2 * b, Math.max(0.5, r - b)), { depth: Math.max(0.1, d - 2 * b), bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 4, curveSegments: 14 });
  g.translate(0, 0, -(d - b)); return g;
});
const painted = (key, w, h, paint) => once('painted ' + key, () => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; paint(c.getContext('2d'), w, h);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 8; return t;
});
const metal = (color, roughness = 0.28) => new MeshPhysicalMaterial({ color, metalness: 1, roughness, envMapIntensity: 1.25, clearcoat: 0.4, clearcoatRoughness: 0.2 });
const plain = (o) => new MeshBasicMaterial({ toneMapped: false, ...o });
const place = (mesh, x, y, z, rx = 0, ry = 0) => { mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, 0); return mesh; };

/* ------------------------------------------------------------------ the pictures an object can show */
const NONE = { key: '', w: 9, h: 19, url: () => null };
/** "media:<id>", "media:<id>@2.5-9" (a piece of a recording), "assets/a.jpg", or a colour */
function source(name) {
  if (!name) return NONE;
  const m = (window.VT_MEDIA || {})[name];
  if (m && m.frames) return { key: name, w: m.w, h: m.h, clip: m, url: (k) => m.frames[clamp(Math.round(k * (m.frames.length - 1)), 0, m.frames.length - 1)] };
  if (m) return { key: name, w: m.w, h: m.h, url: () => m.src };
  if (/^media:/.test(name)) throw new Error(`the stage has no picture "${name}"`);
  return { key: name, w: 0, h: 0, url: () => name };
}

function VTStage(options = {}) {
  const root = typeof options.root === 'string' ? document.querySelector(options.root) : options.root || document.querySelector('[data-composition-id]');
  const W = Number(root.dataset.width), H = Number(root.dataset.height), D = Number(root.dataset.duration);
  const canvas = document.createElement('canvas');
  Object.assign(canvas.style, { position: 'absolute', left: 0, top: 0, width: W + 'px', height: H + 'px', zIndex: String(options.z ?? 2), pointerEvents: 'none' });
  let gl = null, sun = null;
  const scene = new Scene(), FOV = 30, far = H / 2 / Math.tan(rad(FOV / 2)), eye = new PerspectiveCamera(FOV, W / H, far * 0.03, far * 6);
  function light() {                                              // only a scene that has something in 3D pays for it
  if (gl) return;
  root.appendChild(canvas);
  gl = new WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  gl.setPixelRatio(options.sharp || 1.5); gl.setSize(W, H, false); gl.setClearColor(0, 0); gl.outputColorSpace = SRGBColorSpace;
  const room = new PMREMGenerator(gl); scene.environment = room.fromScene(new RoomEnvironment(), 0.03).texture; scene.environmentIntensity = 0.85; room.dispose();
  sun = new DirectionalLight(0xffffff, 1.2); sun.position.set(-600, 900, 1400); scene.add(sun);
  }
  const camera = { x: 0, y: 0, z: 0, zoom: 1, rz: 0 };           // the view itself can be moved by the timeline too
  const things = [], every = [], images = new Map(), textures = new Map();
  let now = 0;

  /* pictures: loaded before the first frame; decoded when they are first drawn, so a long recording does not fill the memory */
  const load = (url) => { if (!url || images.has(url)) return; const im = new Image(); images.set(url, { im, ready: new Promise((ok, no) => { im.onload = ok; im.onerror = () => no(new Error('a picture of this scene could not be read: ' + url.slice(0, 80))); }) }); im.src = url; };
  const need = (name) => { const s = source(name); if (s.clip) s.clip.frames.forEach(load); else load(s.url(0)); return s; };
  let turn = 0;
  const texture = (url) => {
    if (!url) return null;
    let t = textures.get(url);
    if (!t) {
      t = { map: new Texture(images.get(url).im) }; Object.assign(t.map, { colorSpace: SRGBColorSpace, anisotropy: 8, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, needsUpdate: true });
      textures.set(url, t);
      if (textures.size > 40) { const old = [...textures.entries()].sort((a, b) => a[1].used - b[1].used)[0]; if (old[1].used < turn - 2) { old[1].map.dispose(); textures.delete(old[0]); } }
    }
    t.used = turn; return t.map;
  };

  const shadowMap = () => painted('shadow', 512, 512, (g) => { g.filter = 'blur(38px)'; g.fillStyle = '#000'; g.beginPath(); g.roundRect(96, 96, 320, 320, 40); g.fill(); });
  const shadowMesh = () => { const m = new Mesh(once('unit plane', () => new PlaneGeometry(1, 1)), plain({ map: shadowMap(), transparent: true, depthWrite: false })); m.renderOrder = -1; scene.add(m); return m; };

  /** one object: `state` is what the timeline moves, `body(state)` builds the meshes and says how to refresh them */
  function thing(kind, id, state, make) {
    light();
    const o = { kind, id: id || `${kind}-${things.length + 1}`, state, shows: [], taps: [], ...make(state) };
    o.shadowMesh = shadowMesh(); scene.add(o.group);
    const box = document.createElement('div'); box.dataset.vtId = o.id; box.dataset.stage = kind;
    Object.assign(box.style, { position: 'absolute', left: 0, top: 0, zIndex: String((options.z ?? 2) + 0), background: 'transparent' }); root.appendChild(box); o.box = box;
    if (state.screen) o.shows.push({ at: -1, until: 0, src: need(state.screen) });
    Object.defineProperty(state, '__thing', { value: o, enumerable: false }); things.push(o);
    // for the layout check: how wide a screen is shown, and what is on it
    if (kind === 'phone' || kind === 'laptop') VTStage.screens.push({ id: o.id, kind, box, lifted: () => !!o.lifted, width: () => (state.opacity > 0.5 ? (state.w * o.face.w * camera.zoom * far) / (o.unit * Math.max(1, far - state.z - camera.z)) : 0),
      picture: (t) => { const got = screenAt(o, t); return got && images.get(got.url).im; } });
    return state;
  }
  const defaults = (p, more) => ({ x: W / 2, y: H / 2, z: 0, rx: 0, ry: 0, rz: 0, dim: 0, shadow: 1, opacity: 1, drift: 1, ...more, ...p });
  const own = (p) => { const { id, ...rest } = p; return rest; };

  /* what is on a screen at this moment, cut to fill it like a photo in a frame (or the part `area` of it) */
  function screenAt(o, t) {
    let s = null; for (const x of o.shows) if (x.at <= t + 1e-6) s = x;
    if (!s) return null;
    const k = s.src.clip ? (s.until > s.at ? clamp((t - s.at) / (s.until - s.at)) : 0) : 0;
    return { src: s.src, url: s.src.url(k) };
  }
  function dress(mat, got, w, h, area) {
    const map = got ? texture(got.url) : null;
    if (!map) { if (mat.map) { mat.map = null; mat.needsUpdate = true; } return; }
    const im = images.get(got.url).im, pw = im.naturalWidth || got.src.w, ph = im.naturalHeight || got.src.h;
    let [a, b, c, d] = area || [0, 0, 1, 1];
    if (!area) { const want = w / h, has = pw / ph; if (has > want) { const cut = (1 - want / has) / 2; a = cut; c = 1 - cut; } else { d = has / want; } }        // too tall: the top of a page is the part that is read
    if (mat.userData.url !== got.url || !mat.map) { if (mat.userData.own) mat.userData.own.dispose(); const mine = map.clone(); mine.needsUpdate = true; mat.userData.own = mine; mat.userData.url = got.url; const had = !!mat.map; mat.map = mine; if (!had) mat.needsUpdate = true; }
    mat.map.repeat.set(c - a, d - b); mat.map.offset.set(a, 1 - d);
  }
  const lightOf = (mat, dim) => mat.color.setScalar(1 - clamp(dim));

  /* ---------- the phone: w is the width of its glass */
  const PH = 2.16;
  const phone = (p = {}) => thing('phone', p.id, defaults(own(p), { w: Math.min(W, H) * 0.4, body: p.body || '#c3ccd8', back: p.back || '#1b2436', ...own(p) }), (s) => {
    const g = new Group(), h = 100 * PH, body = new Mesh(slab(107, h + 7, 18, 10, 2.2), metal(s.body));
    const glass = new Mesh(sheet(104, h + 4, 16.5), plain({ color: '#03060c' })), screen = new Mesh(sheet(100, h, 14.5), plain({ color: '#fff' }));
    const shine = new Mesh(sheet(100, h, 14.5), plain({ transparent: true, opacity: 0.08, blending: AdditiveBlending, depthWrite: false, map: painted('shine', 512, 1024, (c, w, hh) => {
      const l = c.createLinearGradient(0, 0, w, hh * 0.55); [[0, 0], [0.3, 0], [0.42, 1], [0.6, 0.4], [0.61, 0], [1, 0]].forEach(([k, a]) => l.addColorStop(k, `rgba(255,255,255,${a})`)); c.fillStyle = l; c.fillRect(0, 0, w, hh); }) }));
    const backside = new Mesh(sheet(103, h + 3, 16.5), new MeshPhysicalMaterial({ color: s.back, roughness: 0.35, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.15 }));
    g.add(body, place(glass, 0, 0, 2.3), place(screen, 0, 0, 2.6), place(shine, 0, 0, 3.0), place(new Mesh(new CircleGeometry(2.1, 28), plain({ color: '#000' })), 0, h / 2 - 6, 3.1), place(backside, 0, 0, -8.1, 0, Math.PI));
    g.add(place(new Mesh(slab(84, 25, 12, 6, 1.6), metal(s.body, 0.2)), 0, h / 2 - 27, -8, 0, Math.PI));
    for (const [x, r] of [[-26, 8], [-2, 8], [25, 3]]) g.add(place(new Mesh(new CylinderGeometry(r, r, 3, 36), new MeshPhysicalMaterial({ color: r > 5 ? '#05070c' : '#fff6d8', roughness: 0.05, metalness: 0.3, clearcoat: 1 })), x, h / 2 - 27, -14, Math.PI / 2));
    for (const [y, l] of [[45, 17], [18, 30]]) g.add(place(new Mesh(slab(4, l, 1.8, 5, 0.8), metal(s.body)), 53.4, y, -2));
    return { group: g, unit: 100, size: () => [s.w * 1.07, s.w * PH * 1.03], depth: 0.1, face: { w: 100, h, z: 3.3 }, taps: [],
      dress: (o, t) => { const got = screenAt(o, t); dress(screen.material, got, 100, h); if (got) lightOf(screen.material, s.dim); else screen.material.color.set('#0a0f1c');
        shine.material.opacity = 0.04 + 0.07 * clamp(Math.abs(s.ry) / 30); body.material.color.set(s.body); backside.material.color.set(s.back); } };
  });

  /* ---------- the laptop: w is its width; open goes from 0 (shut) to 1 */
  const LID = (open) => mix(Math.PI / 2 - 0.02, -0.2, clamp(open));
  const laptop = (p = {}) => thing('laptop', p.id, defaults(own(p), { w: W * 0.42, open: 1, rx: 12, body: p.body || '#cbd3de', ...own(p) }), (s) => {
    const g = new Group(), base = new Mesh(slab(320, 215, 12, 9, 2), metal(s.body, 0.35)); base.rotation.x = -Math.PI / 2; g.add(base);
    const keys = new Mesh(sheet(312, 206, 9), plain({ map: painted('keys', 1248, 824, (c, w, h) => { c.fillStyle = '#c5cedb'; c.fillRect(0, 0, w, h); c.fillStyle = '#111827';
      for (let r = 0; r < 5; r++) for (let i = 0; i < 13; i++) { c.beginPath(); c.roundRect(94 + i * 82, 60 + r * 78, 72, 68, 12); c.fill(); } c.fillStyle = '#b4bfce'; c.beginPath(); c.roundRect(390, 500, 470, 270, 22); c.fill(); }) }));
    keys.rotation.x = -Math.PI / 2; keys.position.y = 2.3; g.add(keys);
    const lid = new Group(); lid.position.set(0, 2, -107); g.add(lid);
    const shell = new Mesh(slab(320, 212, 12, 6, 1.6), metal(s.body, 0.3)), rim = new Mesh(sheet(314, 205, 9), plain({ color: '#05080f' })), screen = new Mesh(sheet(304, 190, 5), plain({ color: '#fff' }));
    lid.add(place(shell, 0, 106, 0), place(rim, 0, 106, 1.75), place(screen, 0, 107, 2.1));
    return { group: g, unit: 320, size: () => [s.w, s.w * 0.78], depth: 0.6, lift: 0.3, face: { w: 304, h: 190, z: 2.6, y: 107, on: lid }, taps: [],
      dress: (o, t) => { lid.rotation.x = LID(s.open); const got = screenAt(o, t); dress(screen.material, got, 304, 190); if (got) lightOf(screen.material, 1 - (1 - s.dim) * clamp(s.open * 2.5)); else screen.material.color.set('#0a0f1c'); } };
  });

  /* ---------- a sheet with a picture, or a part of one: area = [left, top, right, bottom], 0 to 1 */
  const card = (p = {}) => thing('card', p.id, defaults(own(p), { w: W * 0.3, h: 0, r: 22, thick: 10, edge: p.edge || '#dbe4f0', ...own(p) }), (s) => {
    const g = new Group(), body = new Mesh(new BufferGeometry(), new MeshPhysicalMaterial({ roughness: 0.45, metalness: 0.1, clearcoat: 0.5 })), face = new Mesh(new BufferGeometry(), plain({ color: '#fff' })); g.add(body, face);
    const tall = (o, t) => { if (s.h > 0) return s.h / s.w; const got = o && screenAt(o, t), im = got && images.get(got.url).im; if (!im || !im.naturalWidth) return 0.62; const a = s.area || [0, 0, 1, 1]; return ((a[3] - a[1]) * im.naturalHeight) / ((a[2] - a[0]) * im.naturalWidth); };
    let ratio = 0.62;
    return { group: g, unit: 100, size: () => [s.w, s.w * ratio], depth: 0.05, face: { w: 100, h: 62, z: 1.2 }, taps: [],
      dress(o, t) { ratio = tall(o, t); const h = 100 * ratio, r = clamp((s.r / Math.max(1, s.w)) * 100, 0.5, Math.min(50, h / 2)), d = Math.max(2.6, (s.thick / Math.max(1, s.w)) * 100); o.face.h = h;
        body.geometry = slab(101.2, h + 1.2, r + 0.6, Math.round(d * 10) / 10, 0.6); face.geometry = sheet(100, h, r); face.position.z = 0.75; body.material.color.set(s.edge);
        const got = screenAt(o, t); dress(face.material, got, 100, h, s.area); if (got) lightOf(face.material, s.dim); else face.material.color.set(s.color || '#ffffff'); } };
  });

  /* ---------- a block: a bar of a chart, a step, a plinth. y is its foot */
  const block = (p = {}) => thing('block', p.id, defaults(own(p), { w: 160, h: 240, d: 160, color: p.color || '#0a84ff', drift: 0, ...own(p) }), (s) => {
    const g = new Group(), m = new Mesh(once('unit box', () => new BoxGeometry(1, 1, 1)), new MeshPhysicalMaterial({ roughness: 0.7, envMapIntensity: 0.42 })); g.add(m);
    return { group: g, unit: 1, flat: true, foot: true, size: () => [s.w, s.h], depth: 0.4, dress: () => { m.scale.set(Math.max(0.1, s.w), Math.max(0.1, s.h), Math.max(0.1, s.d)); m.position.y = s.h / 2; m.material.color.set(s.color); } };
  });

  /* ---------- anything else: build(group, state, THREE) puts meshes in the group, in pixels around 0, and may give back a function (state, t) for every frame */
  const object = (p = {}, build) => thing('object', p.id, defaults(own(p), { w: 300, h: 300, ...own(p) }), (s) => {
    const g = new Group(), more = build(g, s, THREE), b = new Box3().setFromObject(g), v = b.isEmpty() ? new Vector3(s.w, s.h, 1) : b.getSize(new Vector3());
    if (p.w === undefined) s.w = v.x; if (p.h === undefined) s.h = v.y; s.scale = s.scale ?? 1;
    return { group: g, unit: 1, flat: true, size: () => [s.w * s.scale, s.h * s.scale], depth: v.z / Math.max(1, v.x), dress: (o, t) => { if (typeof more === 'function') more(s, t); } };
  });

  /* what the person changed in the editor: CSS on the object's own div (translate, scale, rotate, display) */
  const pair = (v) => (v && v !== 'none' ? v.split(' ').map(parseFloat) : [0, 0]);
  function edits(o) { const c = getComputedStyle(o.box); if (c.display === 'none') return null; const [x, y = 0] = pair(c.translate), k = c.scale === 'none' ? 1 : parseFloat(c.scale); return { x, y, k, rz: c.rotate === 'none' ? 0 : parseFloat(c.rotate), o: Number(c.opacity) }; }

  const corner = new Vector3();
  function draw(t) {
    now = t; turn++;
    eye.position.set(camera.x, -camera.y, far - camera.z); eye.rotation.set(0, 0, rad(camera.rz)); eye.zoom = camera.zoom; eye.updateProjectionMatrix(); eye.updateMatrixWorld();
    things.forEach((o, i) => {
      const s = o.state, e = edits(o), on = !!e && s.opacity > 0.01 && s.w > 1; o.group.visible = on; o.shadowMesh.visible = false;
      if (!on) { if (e) Object.assign(o.box.style, { width: 0, height: 0 }); return; }
      const k = ((o.flat ? s.scale ?? 1 : s.w) / o.unit) * e.k, sway = s.drift, w = t * 0.9 + i * 1.7;
      const x = s.x + e.x, y = s.y + e.y + Math.sin(w) * 5 * sway, ry = s.ry + Math.sin(w * 0.7 + 1) * 1.6 * sway, rx = s.rx + Math.cos(w * 0.8) * 0.8 * sway;
      o.group.position.set(x - W / 2, H / 2 - y, s.z); o.group.rotation.set(rad(rx), rad(ry), rad(-(s.rz + e.rz)), 'YXZ'); o.group.scale.setScalar(k);
      o.dress(o, t);
      const see = s.opacity * e.o; o.group.traverse((m) => { if (!m.isMesh) return; const a = m.material; if (!a || !a.userData || Array.isArray(a) || o.kind === 'object') return; if (a.userData.full === undefined) a.userData.full = { o: a.opacity, t: a.transparent }; if (a.blending === AdditiveBlending || m.userData.tap) return; const tr = a.userData.full.t || see < 0.999; if (a.transparent !== tr) { a.transparent = tr; a.needsUpdate = true; } a.opacity = a.userData.full.o * see; });
      tapsAt(o, t);
      // the shadow falls on the ground behind, down and to the right
      const [pw, ph] = o.size(), turned = Math.max(0.25, Math.abs(Math.cos(rad(ry)))), sh = o.shadowMesh, foot = o.foot ? s.h / 2 : 0;
      sh.visible = s.shadow > 0; sh.material.opacity = 0.4 * s.shadow * see; sh.rotation.z = rad(-(s.rz + e.rz));
      sh.position.set(x - W / 2 + pw * e.k * 0.08, H / 2 - y + foot - pw * e.k * 0.14, s.z - Math.max(60, pw * (o.lift ? 0.62 : 0.25))); sh.scale.set(pw * e.k * (1.6 * turned + 0.1), ph * e.k * 1.6, 1);
      // where it is seen
      o.group.updateMatrixWorld(true);
      let l = Infinity, r = -Infinity, u = Infinity, d = -Infinity; const uw = o.flat ? s.w : o.unit, uh = (uw * ph) / pw, dz = uw * o.depth;
      for (const cx of [-0.5, 0.5]) for (const cy of [-0.5, 0.5]) for (const cz of [0, -1]) { corner.set(cx * uw, cy * uh + (o.foot ? uh / 2 : o.lift ? uh * o.lift : 0), cz * dz + (o.lift ? dz / 2 : 0)).applyMatrix4(o.group.matrixWorld).project(eye); const X = ((corner.x + 1) / 2) * W, Y = ((1 - corner.y) / 2) * H; l = Math.min(l, X); r = Math.max(r, X); u = Math.min(u, Y); d = Math.max(d, Y); }
      // the div carries the person's own move itself, so its place is given without it
      const bw = (r - l) / e.k, bh = (d - u) / e.k, mx = (l + r) / 2 - e.x, my = (u + d) / 2 - e.y;
      Object.assign(o.box.style, { left: (mx - bw / 2).toFixed(1) + 'px', top: (my - bh / 2).toFixed(1) + 'px', width: bw.toFixed(1) + 'px', height: bh.toFixed(1) + 'px' });
    });
    for (const f of every) f(t);
    if (gl && !VTStage.quiet) gl.render(scene, eye);
  }

  function tapsAt(o, t) {
    for (const p of o.taps) {
      const k = (t - p.at) / 0.6, on = k > 0 && k < 1; p.dot.visible = p.ring.visible = on; if (!on) continue;
      const s = p.size * (o.face.w / 100); p.dot.scale.setScalar(s * 5 * (1 - k * 0.4)); p.ring.scale.setScalar(s * (5 + 13 * easeOut(k))); p.dot.material.opacity = 0.6 * (1 - k); p.ring.material.opacity = 1 - k;
    }
  }

  /* ------------------------------------------------------------------ what a scene asks for */
  const st = {
    width: W, height: H, duration: D, camera, phone, laptop, card, block, object,
    /** 3D things that need no box of their own: st.scene is a three.js scene in pixels, its middle at 0,0 and y upwards */
    get scene() { light(); return scene; }, get sun() { light(); return sun; }, get renderer() { light(); return gl; }, eye,
    /** code of the scene's own, run for every frame with the moment in seconds: the same moment must always give the same picture */
    each(f) { every.push(f); return st; },
    /** a picture or a piece of a recording as a loaded image, for a canvas or a texture of the scene's own: picture(name)(k), k from 0 to 1 through the recording */
    picture(name) { const s = need(name); return (k = 0) => images.get(s.url(k)).im; },
    /** chance that is the same every time: random(7) is always the same number from 0 to 1 */
    random(i) { const v = Math.sin(i * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); },
    /** another picture, or a piece of a recording, on an object from `at`; a recording runs from its beginning to its end between `at` and `until` */
    show(o, name, at = 0, until) {
      const s = need(name), t = o.__thing; t.shows.push({ at, src: s, until: until ?? at + (s.clip ? (s.clip.frames.length - 1) / s.clip.fps : 0) }); t.shows.sort((a, b) => a.at - b.at); return st;
    },
    /** a finger on the screen: x and y from 0 to 1 */
    tap(o, x, y, at, { color = '#ffffff', size = 1 } = {}) {
      const t = o.__thing, f = t.face, put = (g) => { const m = new Mesh(g, plain({ color, transparent: true, depthWrite: false, side: DoubleSide })); m.userData.tap = true; m.position.set((x - 0.5) * f.w, (0.5 - y) * f.h + (f.y || 0), f.z + 0.4); m.renderOrder = 5; (f.on || t.group).add(m); return m; };
      t.taps.push({ at, size, dot: put(once('dot', () => new CircleGeometry(1, 40))), ring: put(once('ring', () => new RingGeometry(0.86, 1, 56))) }); return st;
    },
    /** a part of a screen comes off it, grows until it can be read, and goes back: area = [left, top, right, bottom], 0 to 1 */
    lift(tl, o, { area, at, until, x, y, w, ry = 0, rz = 0, z = 220, id, r = 22, edge = '#1c2c44' }) {
      const t = o.__thing, f = t.face, s = o; if (!f || !['phone', 'laptop', 'card'].includes(t.kind)) throw new Error('lift works on a phone, a laptop or a card');
      const c = card({ id, w: 2, shadow: 0, area: [...area], r, edge, opacity: 0, drift: 0 }), me = c.__thing;
      me.shows = t.shows;
      // a laptop's screen stands on its tilted lid, above the thing's own middle: where the part is follows from the numbers of the moment, never from the last picture drawn
      const onLid = () => { const p = new Vector3(((area[0] + area[2]) / 2 - 0.5) * f.w, (0.5 - (area[1] + area[3]) / 2) * f.h + f.y, f.z), tilt = LID(s.open), k = s.w / t.unit;
        p.applyEuler(new Euler(tilt, 0, 0)).add(new Vector3(0, 2, -107)).multiplyScalar(k).applyEuler(new Euler(rad(s.rx), rad(s.ry), rad(-s.rz), 'YXZ'));
        return { x: s.x + p.x, y: s.y - p.y, z: s.z + p.z, w: (area[2] - area[0]) * f.w * k, ry: s.ry, rx: s.rx + (tilt * 180) / Math.PI, rz: s.rz }; };
      const from = f.on ? onLid : () => { const H0 = s.w * (f.h / f.w), cx = ((area[0] + area[2]) / 2 - 0.5) * s.w, cy = ((area[1] + area[3]) / 2 - 0.5) * H0, a = rad(s.ry), b = rad(s.rz);
        return { x: s.x + (cx * Math.cos(b) - cy * Math.sin(b)) * Math.cos(a), y: s.y + cx * Math.sin(b) + cy * Math.cos(b), z: s.z + s.w * 0.05 - cx * Math.sin(a), w: (area[2] - area[0]) * s.w, ry: s.ry, rx: s.rx, rz: s.rz }; };
      const width = w || W * 0.4, end = until ?? D + 9, to = { x: x ?? W / 2, y: y ?? H / 2, z, w: width, ry, rx: 0, rz };
      me.before = (now) => { const v = Math.min(back((now - at) / 0.55, 1.1), 1 - (now > end ? clamp((now - end) / 0.4) ** 2 * (3 - 2 * clamp((now - end) / 0.4)) : 0)); const on = now >= at && now <= end + 0.4, a = from();
        for (const p in to) c[p] = mix(a[p], to[p], v); c.r = (r * c.w) / width; c.shadow = clamp(v); c.opacity = on ? 1 : 0; c.drift = clamp(v) * 0.6; };
      // for the layout check: what the edges of this part run through on the picture itself
      t.lifted = true; VTStage.lifts.push({ id: me.id, at, end: Math.min(end, D), area: [...area], picture: (now) => { const got = screenAt(me, now); return got && images.get(got.url).im; } });
      return c;
    },
    /** the words of a text arrive one by one, each at its own second: move = "up", "pop" or "slam"; box = the numbers of the words that get a coloured box */
    words(tl, target, at, { move = 'up', box = [], boxColor = 'var(--vt-accent)', boxInk = '#fff', lead = 0.07, until } = {}) {
      const el = typeof target === 'string' ? document.querySelector(target.startsWith('#') || target.startsWith('.') || target.startsWith('[') ? target : `[data-vt-id="${target}"]`) : target;
      const parts = el.textContent.trim().split(/\s+/), spans = parts.map((p) => { const s = document.createElement('span'); s.textContent = p; s.dataset.word = ''; Object.assign(s.style, { display: 'inline-block', whiteSpace: 'nowrap' }); return s; });
      el.textContent = ''; spans.forEach((s, i) => { if (i) el.append(' '); el.append(s); });
      spans.forEach((s, i) => {
        const t = Math.max(0, (Array.isArray(at) ? at[Math.min(i, at.length - 1)] + Math.max(0, i - at.length + 1) * 0.12 : at + i * 0.12) - lead);
        const from = { up: { y: '.55em', rotation: 5, opacity: 0 }, pop: { scale: 0.4, rotation: -8, opacity: 0 }, slam: { scale: 2.3, opacity: 0 } }[move], ease = { up: 'power4.out', pop: 'back.out(2.2)', slam: 'power4.out' }[move];
        tl.fromTo(s, from, { y: 0, rotation: 0, scale: 1, duration: 0.36, ease }, t); tl.fromTo(s, { opacity: 0 }, { opacity: 1, duration: 0.09, ease: 'none' }, t);
        if (box.includes(i)) { Object.assign(s.style, { color: boxInk, padding: '0 .16em', borderRadius: '.12em', background: `linear-gradient(${boxColor},${boxColor}) no-repeat 0 0 / 0% 100%` }); tl.fromTo(s, { backgroundSize: '0% 100%' }, { backgroundSize: '100% 100%', duration: 0.3, ease: 'power4.out' }, t); }
      });
      if (until != null) tl.to(el, { x: -60, opacity: 0, duration: 0.2, ease: 'power3.in' }, until - 0.2);
      return st;
    },
    /** the last line of a scene: hands its paused timeline to the renderer once every picture is there */
    async start(tl) {
      if (tl.duration() < D) tl.set({}, {}, D);
      // The exporter gives a scene a stand-in for its timeline: a change to that one is never seen (the 3D was right in stills and missing in films,
      // 2026-12-25). A tween knows the timeline it
      // really lies on, once the stand-in has handed it over (which it does when it is asked for its length).
      const mark = gsap.to({}, { duration: 0.001 }); tl.add(mark, 0); tl.duration(); const real = mark.parent || tl;
      const render = real.render;                                  // draw after everything on the timeline has its value for this moment, whichever way it was moved
      real.render = function (...a) { const out = render.apply(this, a), t = this.time(); for (const o of things) if (o.before) o.before(t); draw(t); return out; };
      await Promise.all([...images.values()].map((i) => i.ready).concat(document.fonts.ready));
      tl.pause(); tl.time(0.0001); tl.time(0);
      (window.__timelines = window.__timelines || {})[root.dataset.compositionId] = tl;
      return tl;
    },
  };
  return st;
}
VTStage.lifts = [];
VTStage.screens = [];
VTStage.quiet = false;                 // the layout check asks where things are 50 times and needs no picture of them
window.VTStage = VTStage;
window.THREE = THREE;

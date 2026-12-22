/* Layers: text, pictures and video clips the owner put on extra tracks (layers.json). Drawn above the scenes, below the captions.
   Each clip shows for its own time range with optional fades; video clips follow the timeline like backdrop videos do. */
(function () {
  "use strict";
  const X = window.VTX;
  if (!X) return;

  const div = (cls, css) => { const d = document.createElement("div"); d.className = cls; if (css) d.style.cssText = css; return d; };

  /* An animation of the effects library (vt-fx.js) moves a wrapper of its own, so coming in, looping and going out never fight over one box:
     exit > loop > enter > what is shown. A clip without one keeps the plain structure. */
  function animated(tl, inner, c, cls) {
    const fx = X.fx, enter = c.enter && X.motion && X.motion.text[c.enter], loop = c.loop && fx && fx.loop[c.loop], exit = c.exit && fx && fx.exit[c.exit];
    let out = inner, wEnter = null, wLoop = null, wExit = null;
    const wrap = () => { const w = div(cls); w.appendChild(out); out = w; return w; };
    if (enter) wEnter = wrap();
    if (loop) wLoop = wrap();
    if (exit) wExit = wrap();
    const outDur = exit ? Math.min(c.exit_dur || 0.5, c.dur / 2) : 0;
    return { node: out, run() {                                       // after the clip is on the page: an animation may measure or split the text
      if (enter) X.motionEnter(c.enter, tl, wEnter, c.start, c.id);
      if (loop) { const a = c.start + (enter ? Math.min(0.7, c.dur / 3) : 0), b = c.end - outDur; if (b - a > 0.2) loop(tl, wLoop, a, b); }
      if (exit) exit(tl, wExit, c.end, outDur);
    } };
  }

  /* A motion graphic (drawn 20em wide, so it scales with the clip) or an effect on the whole picture. */
  function graphic(tl, layer, stage, c, W, H) {
    const fx = X.fx, G = fx && fx.graphic[c.preset], F = fx && fx.effect[c.preset];
    if (!G && !F) return;
    const st = c.style || {}, full = F || FULL.has(c.preset), em = full ? Math.min(W, H) / 20 : ((c.w || 0.5) * W) / 20;
    const box = div("lyr-graphic", "position:absolute;visibility:hidden;font-size:" + em.toFixed(3) + "px;" + (full ? "inset:0;" : "left:" + c.x * W + "px;top:" + c.y * H + "px;width:20em;transform:translate(-50%,-50%);"));
    box.setAttribute("data-layer", c.id);
    box.style.setProperty("--c1", st.color || "#ff5a36"); box.style.setProperty("--c2", st.color2 || "#ffd400"); box.style.setProperty("--c3", st.ink || "#ffffff");
    layer.appendChild(box);
    const g = div("gfx" + (full ? " full" : ""));
    const text = c.text || "", ctx = { lines: text.split("\n"), text, id: c.id, seed: c.id, W, H, em, stage, map: c.map };
    tl.set(box, { visibility: "visible" }, c.start);
    if (F) {
      box.appendChild(g);
      F(g, tl, c.start, c.end, ctx);
      if (c.opacity != null && c.opacity < 1) Array.from(g.children).forEach((x) => { if (!x.style.opacity) x.style.opacity = String(c.opacity); });   // on each sheet: an ancestor's opacity would switch a backdrop filter off
    } else {
      const a = animated(tl, g, c, "lyr-fx");
      let host = box;
      if (c.keyframes && c.keyframes.length) { host = div("", "position:absolute;left:50%;top:50%;width:100%"); box.style.cssText += "left:0;top:0;width:" + W + "px;height:" + H + "px;transform:none;"; box.appendChild(host); }
      host.appendChild(a.node);
      if (host !== box) { host.style.width = "20em"; X.keyframes(tl, host, c.keyframes, W, H, { x: !!c.transform?.flip_x, y: !!c.transform?.flip_y }); }
      else if (!full && (c.transform || c.scale != null || c.rotation != null) && X.look) X.look(box, g, c, W, H);
      else if (c.opacity != null && c.opacity < 1) box.style.opacity = String(c.opacity);
      if (c.fade_in > 0.01) tl.fromTo(g, { opacity: 0 }, { opacity: 1, duration: Math.min(c.fade_in, c.dur / 2), ease: "none" }, c.start);
      G(g, tl, c.start, c.end, ctx);
      a.run();
      if (c.fade_out > 0.01) { const fo = Math.min(c.fade_out, c.dur / 2); tl.to(g, { opacity: 0, duration: fo, ease: "none" }, c.end - fo); }
    }
    tl.set(box, { visibility: "hidden" }, c.end);
  }
  const FULL = new Set(["confetti", "fireworks", "hearts", "sparkles", "shape-pop", "emoji-rain", "money", "bubbles", "snow", "cinema-bars", "viewfinder", "polaroid", "neon-frame", "browser", "route-map"]);

  const FILLED = new Set(["gradient", "sunset", "rainbow", "gold", "chrome", "fire", "ice", "candy", "split", "dots"]);      // looks whose letters are filled with a picture

  X.layers = (root, tl, D, W, H) => {
    const stage = Array.from(root.children).filter((n) => n.nodeType === 1 && n.tagName !== "STYLE" && n.tagName !== "SCRIPT");      // what lies under the layers: a shake or a zoom moves it
    const layer = document.createElement("div");
    layer.className = "layers-layer";
    root.appendChild(layer);
    (D.layers || []).forEach((c) => {
      if (!c.behind) return draw(layer, c);
      // behind the person: drawn in every scene it is shown over, so it also comes and goes with the scene's picture. The editor's hand takes the one it is seen in longest.
      const over = (s) => Math.min(c.end, s.sc.end) - Math.max(c.start, s.sc.start);
      const on = (X.sceneEls || []).filter((s) => over(s) > 0.001).sort((a, b) => over(b) - over(a));
      if (!on.length || !X.behindSheet) return draw(layer, c);
      on.forEach((s, i) => {
        const sheet = X.behindSheet(s.el), had = sheet.children.length;
        draw(sheet, i ? { ...c, id: c.id + "~" + i } : c);
        if (i) Array.from(sheet.children).slice(had).forEach((n) => [n, ...n.querySelectorAll("[data-layer]")].forEach((x) => x.removeAttribute("data-layer")));
      });
    });
    function draw(layer, c) {
      if (c.type === "graphic") return graphic(tl, layer, stage, c, W, H);
      const box = document.createElement("div");
      box.className = "lyr lyr-" + c.type;
      box.setAttribute("data-layer", c.id);
      let w = c.w * W, hgt = c.h != null ? c.h * H : null;
      let inner = null;
      if (c.type === "text") {
        inner = document.createElement("span");
        inner.className = "lyr-text" + (c.style.bg ? " plate" : "");
        inner.textContent = c.text;
        inner.style.fontSize = Math.round(c.style.size * W) + "px";
        inner.style.color = c.style.color;
        inner.style.fontWeight = String(c.style.weight);
        inner.style.textAlign = c.style.align;
        if (c.style.font) inner.style.fontFamily = `"${c.style.font}", var(--font-head)`;
        if (c.look) { inner.classList.add("lk", "lk-" + c.look); if (FILLED.has(c.look)) inner.classList.add("lk-fill"); inner.style.setProperty("--c1", c.style.color); inner.style.setProperty("--c2", c.style.color2 || "#111111"); }
        if (c.style.bg) inner.style.background = c.style.bg;
        box.style.display = "flex";                                  // the text (and its plate) sits where its alignment says, inside the box
        box.style.alignItems = "center";
        box.style.justifyContent = c.style.align === "left" ? "flex-start" : c.style.align === "right" ? "flex-end" : "center";
      } else if (X.mediaNode) {
        const mn = X.mediaNode(D, c.media, "lyr-media");
        if (mn) {
          inner = mn.node;
          inner.style.objectFit = c.fit;
          if (hgt == null) hgt = w / ((mn.m.w && mn.m.h) ? mn.m.w / mn.m.h : 1);        // keep the picture's own shape unless a height was set
          if (mn.m.kind === "video") {
            inner.setAttribute("data-start", String(c.start));
            inner.setAttribute("data-duration", String(c.dur));
            inner.setAttribute("data-media-start", String(c.in || 0));
            X.registerVideo(inner, c.start, c.end, c.in || 0, false);
          }
        }
      }
      if (!inner) return;
      const anim = animated(tl, inner, c, c.type === "text" ? "lyr-text-fx" : "lyr-fx");
      box.appendChild(anim.node);
      box.style.left = c.x * W + "px";
      box.style.top = c.y * H + "px";
      box.style.width = w + "px";
      if (hgt != null) box.style.height = hgt + "px";
      layer.appendChild(box);
      if(c.transform || c.scale != null || c.rotation != null) X.look(box,inner,c,W,H);
      if(c.keyframes?.length) {
        const motion=document.createElement("div");
        motion.style.cssText="position:absolute;inset:0;visibility:hidden";
        layer.appendChild(motion);motion.appendChild(box);
        tl.set(motion,{visibility:"visible"},c.start);tl.set(motion,{visibility:"hidden"},c.end);
        X.keyframes(tl,box,c.keyframes,W,H,{x:!!c.transform?.flip_x,y:!!c.transform?.flip_y});
      }
      const fi = Math.min(c.fade_in || 0, c.dur / 2), fo = Math.min(c.fade_out || 0, c.dur / 2);
      const fadeTarget=c.keyframes?.length?inner:box, opacity=c.keyframes?.length?1:c.opacity;
      tl.set(fadeTarget, { opacity: 0 }, 0);
      if (fi > 0.01) tl.fromTo(fadeTarget, { opacity: 0 }, { opacity, duration: fi, ease: "none" }, c.start);
      else tl.set(fadeTarget, { opacity }, c.start);
      if (fo > 0.01) tl.to(fadeTarget, { opacity: 0, duration: fo, ease: "none" }, c.end - fo);
      tl.set(fadeTarget, { opacity: 0 }, c.end);
      anim.run();
      // a motion over the clip's whole time (a start and an end value, so it is a pair of keyframes)
      const span = Math.max(0.1, c.end - c.start), dx = 0.12 * W, dy = 0.12 * H;
      const A = { zoom_in: [{ scale: 1 }, { scale: 1.18 }], zoom_out: [{ scale: 1.18 }, { scale: 1 }], slide_left: [{ x: dx }, { x: 0 }], slide_right: [{ x: -dx }, { x: 0 }],
        slide_up: [{ y: dy }, { y: 0 }], slide_down: [{ y: -dy }, { y: 0 }] }[c.anim];
      if (A) tl.fromTo(inner, A[0], Object.assign({ duration: span, ease: "none" }, A[1]), c.start);
      else if (c.anim === "pulse") tl.fromTo(inner, { scale: 1 }, { scale: 1.08, duration: Math.min(0.6, span / 2), yoyo: true, repeat: Math.max(1, Math.floor(span / 1.2)) * 2 - 1, ease: "sine.inOut" }, c.start);
    }
  };
})();

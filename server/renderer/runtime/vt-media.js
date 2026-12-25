/* Media (phase 2): scene backdrops, framed media, device mockups. Images, GIFs (pre-converted to video) and video clips.
   Text over media stays readable because the contrast engine (vt/director/contrast.py) already chose ink colour and scrim
   for every scene; this file only draws what it decided. */
(function () {
  "use strict";
  const X = window.VTX;
  if (!X) return;
  const { C, h, rt, svgIcon } = X;
  X.videos = [];

  function mediaNode(D, id, cls) {
    const m = (D.media && D.media[id]) || null;
    if (!m) return null;
    let node;
    if (m.kind === "video") {
      node = document.createElement("video");
      // HyperFrames extracts/injects frames by DOM id; anonymous videos are skipped.
      node.id = 'vt-video-' + (X.nextVideoId = (X.nextVideoId || 0) + 1);
      node.muted = true;
      node.setAttribute("muted", "");
      node.playsInline = true;
      node.preload = "auto";
      node.src = m.src;
    } else {
      node = document.createElement("img");
      node.src = m.src;
      node.alt = "";
    }
    node.className = cls || "";
    if (m.faces?.length) {
      node.dataset.faces = JSON.stringify(m.faces);
      node.dataset.personName = m.caption || id;
      node.dataset.sourceWidth = m.w || 0;
      node.dataset.sourceHeight = m.h || 0;
    }
    node.style.objectPosition = Math.round((m.fx != null ? m.fx : 0.5) * 100) + "% " + Math.round((m.fy != null ? m.fy : 0.5) * 100) + "%";
    return { node, m };
  }

  X.mediaNode = mediaNode;

  /* keep video clips on the timeline when previewing in the Studio (the renderer drives video frames itself) */
  X.registerVideo = (node, start, end, trim, loop) => X.videos.push({ node, start, end, trim: trim || 0, loop: !!loop, dur: 0 });
  /* A clip ended with its scene, so bare ground stood in the old scene's place during the change to the next one (App Film trial 2026-12-25).
     It plays on, or holds its last frame, until the change is over. */
  X.holdVideos = (sceneEl, end, extra) => {
    if (!(extra > 0)) return;
    X.videos.forEach((v) => {
      if (Math.abs(v.end - end) > 0.06 || !sceneEl.contains(v.node)) return;
      v.end = end + extra;
      v.node.setAttribute("data-duration", String(Math.max(0.1, v.end - v.start)));
    });
  };
  /* In the Studio a video far from the playhead lets go of its picture: every decoded video holds a hardware decoder and its frames
     (~200 MB of graphics memory for one 1080x1920 clip, PLAN-RUST.MD R5). It is loaded again a few seconds before it is needed. */
  const NEAR = 3;
  const park = (v, near) => {
    const n = v.node;
    if (!near && n.getAttribute("src")) { v.src = n.getAttribute("src"); n.removeAttribute("src"); try { n.load(); } catch (e) { /* gone */ } }
    else if (near && !n.getAttribute("src") && v.src) { n.src = v.src; }
  };
  X.syncVideos = (t) => {
    if (window.parent === window) return;
    for (const v of X.videos) {
      if (!v.node.isConnected) continue;
      park(v, t >= v.start - NEAR && t <= v.end + NEAR);
      if (!v.node.getAttribute("src")) continue;
      const local = Math.max(0, Math.min(t, v.end) - v.start) + v.trim;
      const d = v.node.duration;
      const at = v.loop && isFinite(d) && d > 0 ? local % d : local;
      if (Math.abs(v.node.currentTime - at) > 0.05) {
        try { v.node.currentTime = at; } catch (e) { /* not ready yet */ }
      }
    }
  };

  /* slow camera move: zoom towards the subject, kept inside the frame by the zoom amount */
  function cameraMove(tl, el, t0, t1, motion, fx, fy) {
    if (motion === "none") return;
    const span = Math.max(0.5, t1 - t0);
    const dx = (0.5 - fx) * 6, dy = (0.5 - fy) * 6;
    const toward = Math.round(fx * 100) + "% " + Math.round(fy * 100) + "%";   // the zoom grows from the subject (the same point object-position aligns), so it never pushes a head out of the top
    if (motion === "drift-in" || motion === "drift-out") {          // calm looks (watercolour, ink): a slow eased drift, alternating in and out, never a fast zoom that shimmers on a painting
      const a = motion === "drift-in" ? 1.0 : 1.06, b = motion === "drift-in" ? 1.06 : 1.0;
      tl.fromTo(el, { scale: a, xPercent: 0, yPercent: 0, transformOrigin: toward }, { scale: b, xPercent: 0, yPercent: 0, duration: span, ease: "sine.inOut" }, t0);
      return;
    }
    if (motion === "pan") tl.fromTo(el, { scale: 1.16, xPercent: -4, yPercent: dy / 2 }, { scale: 1.16, xPercent: 4, yPercent: dy / 2, duration: span, ease: "none" }, t0);
    else tl.fromTo(el, { scale: 1.02, xPercent: 0, yPercent: 0, transformOrigin: toward }, { scale: 1.14, xPercent: 0, yPercent: 0, duration: span, ease: "none" }, t0);
  }

  /* a wide screen recording in a tall video: the whole screen, or twice its size where something happens (vt/follow.py chose the moments) */
  const GLIDE = 0.7;
  function followAction(tl, sceneEl, bd, view, m, sc, offset, D, follow) {
    bd.classList.add("bd-follow");
    const w = bd.clientWidth || D.format.width, src = (m.h || 9) / (m.w || 16);
    // the Living Screencast look draws the recording as a window with a title bar: in a tall video that window grows with the closer view
    const BAR = 38, grows = D.theme && D.theme.look === "screen" && D.format.height > D.format.width * 1.5;
    const ht = grows ? Math.min(w * src * 2, D.format.height * 0.64) : bd.clientHeight || D.format.height;
    const zoom = Math.min(2, ht / (w * src));      // twice the size, never past the top and bottom of its frame
    if (zoom < 1.25) return;                                             // the recording already fills this frame
    const half = 0.5 / zoom;
    const pose = (c) => c < 0 ? { scale: 1, xPercent: 0 } : { scale: zoom, xPercent: (0.5 - Math.min(1 - half, Math.max(half, c))) * 100 * zoom };
    const seen = follow.filter((f) => f[1] > offset && f[0] < offset + sc.end - sc.start);
    const box = (c) => { const tall = w * src * (c < 0 ? 1 : zoom) + BAR; return { height: tall, top: (D.format.height * 0.86 - tall) / 2, aspectRatio: "auto" }; };
    const glide = (el, from, to, f) => tl.fromTo(el, from, { ...to, duration: Math.min(GLIDE, f[1] - f[0]), ease: "power2.inOut", immediateRender: false },
      Math.max(sc.start, sc.start + f[0] - offset - GLIDE / 2));
    let last = null;
    seen.forEach((f) => {
      if (last === null) { tl.set(view, pose(f[2]), sc.start); if (grows) tl.set(bd, box(f[2]), sc.start); }
      else { glide(view, pose(last), pose(f[2]), f); if (grows) glide(bd, box(last), box(f[2]), f); }
      last = f[2];
    });
  }

  /* where a scene keeps the layers that go behind its person: over the picture, under the person and the scene's own elements */
  X.behindSheet = (sceneEl) => {
    let s = Array.from(sceneEl.children).find((n) => n.classList.contains("behind-layer"));
    if (!s) {
      s = h("div", "behind-layer");
      const bd = Array.from(sceneEl.children).find((n) => n.classList.contains("bd"));
      if (bd) bd.after(s); else sceneEl.insertBefore(s, sceneEl.firstChild);
    }
    return s;
  };

  /* ---------- scene backdrop ---------- */
  X.backdrop = (sceneEl, sc, tl, D) => {
    const b = sc.backdrop;
    const mn = mediaNode(D, b.media, "bd-media");
    if (!mn) return;
    const fx = b.fx != null ? b.fx : mn.m.fx != null ? mn.m.fx : 0.5, fy = b.fy != null ? b.fy : mn.m.fy != null ? mn.m.fy : 0.5;
    mn.node.style.objectPosition = Math.round(fx * 100) + "% " + Math.round(fy * 100) + "%";      // this scene's own framing (the head of the person in it)
    const bd = h("div", "bd");
    const protectedSource=!!D.screen_recording && mn.m.role==='a_roll';
    if(protectedSource){mn.node.style.objectFit='contain';}
    const drawn = mn.m.role === "shot";         // the director's own drawing, already on the style's ground and in its colours: not a photograph to frame, filter or put white words on
    if (drawn) {
      ["filter", "mask", "-webkit-mask"].forEach((p) => mn.node.style.setProperty(p, "none", "important"));
      bd.style.background = mn.m.bg || "transparent";
    }
    if (drawn && mn.m.w && mn.m.h && Math.abs(mn.m.w / mn.m.h / (D.format.width / D.format.height) - 1) > 0.02)
      mn.node.style.objectFit = "contain";       // a drawn scene is a layout: in another shape it is shown whole, never cropped
    if (D.theme && D.theme.caption && D.theme.caption.style === "paper" && mn.m.kind !== "video")
      bd.classList.add("bd-paperfit");                   // a painting sits on the sheet: it fades into the paper below, where the caption lives (never over the subject)
    const follow = protectedSource && D.screen_recording.follow && mn.m.follow && mn.m.follow.length ? mn.m.follow : null;
    let view = null;
    if (follow) { view = h("div", "bd-view"); view.appendChild(mn.node); bd.appendChild(view); }
    else bd.appendChild(mn.node);
    if (mn.m.textBand && !protectedSource) {     // tutorials must retain even text near an edge
      bd.style.transformOrigin = "50% 0%";        // the crop already centres the head: zoom about the middle, from the top
      bd.style.transform = "scale(" + Math.min(1.4, 1 / Math.max(0.5, mn.m.textBand)).toFixed(3) + ")";
    }
    // these looks repaint the picture as pale paper: the light or dark words chosen for the original photograph would be wrong, the look keeps its own ink
    const s = /^(ink|riso|watercolour|dossier|silkscreen|engraving|ukiyoe|oneline|crayon|sketch|midcentury|puppet|lantern|memphis|scratch|tilt|satellite|tape|lighttable|board|city|count|physical|desk|lidar|lowpoly|party|brick|hd2d|micro|popup|pixel|teardown|tele|evidence|model)$/.test((D.theme && D.theme.look) || "") ? { own: true } : b.scrim || {};
    const scrim = h("div", "bd-scrim bd-" + (s.kind || "none") + " bd-edge-" + (s.edge || "bottom"));
    scrim.style.setProperty("--a", String(s.strength || 0));
    scrim.style.setProperty("--sc", s.ink === "dark" ? "255,255,255" : "0,0,0");   // a dark scrim sits under light text and vice versa
    bd.appendChild(scrim);
    sceneEl.insertBefore(bd, sceneEl.firstChild);
    /* The person of this picture once more, in front of the layers that go behind them (vt/person_front.py). Same crop, same moves as the picture itself.
       The shade of the picture then lies over both, or the person would be brighter than the room. */
    const front = b.front && mediaNode(D, b.front.media, "bd-media");
    const nodes = [mn.node], sheets = [bd];
    if (front) {
      const behind = X.behindSheet(sceneEl), fd = h("div", "bd bd-front"), over = h("div", "bd bd-front");
      front.node.style.objectPosition = mn.node.style.objectPosition;
      fd.style.transform = bd.style.transform; fd.style.transformOrigin = bd.style.transformOrigin;
      const shown = h("div", "bd-view"); shown.appendChild(front.node); fd.appendChild(shown);
      over.appendChild(scrim);
      behind.after(fd, over);
      nodes.push(front.node); sheets.push(fd, over);
      tl.set(shown, { visibility: "hidden" }, 0);
      tl.set(shown, { visibility: "visible" }, b.front.start);
      tl.set(shown, { visibility: "hidden" }, b.front.end);
      if (front.m.kind === "video") {
        front.node.setAttribute("data-start", String(b.front.start));
        front.node.setAttribute("data-duration", String(Math.max(0.1, b.front.end - b.front.start)));
        front.node.setAttribute("data-media-start", String(b.front.in));
        X.registerVideo(front.node, b.front.start, b.front.end, b.front.in, false);
      }
    }
    const later = typeof b.from === "number" && b.from > sc.start;
    sceneEl.classList.add(drawn ? "has-shot" : "has-backdrop");
    if (!later && !s.own && !drawn) sceneEl.classList.add("ink-" + (s.ink || "light"));   // a card that leaves before its picture arrives keeps its own ink (white on paper is unreadable)
    if (later) {                                                    // a card said its line: the picture comes back under it (composer _hand_cards_back)
      tl.set(sheets, { opacity: 0 }, sc.start);
      tl.to(sheets, { opacity: 1, duration: 0.45, ease: "power1.out" }, b.from);
    }
    if (mn.m.kind === "video") {
      mn.node.setAttribute("data-start", String(sc.start));
      mn.node.setAttribute("data-duration", String(Math.max(0.1, sc.end - sc.start)));
      const t0 = b.offset != null ? b.offset : mn.m.trim || 0;                  // the A-roll is already cut to the edited voice: scene time is media time
      mn.node.setAttribute("data-media-start", String(t0));
      X.registerVideo(mn.node, sc.start, sc.end, t0, mn.m.loop);
    }
    let move = protectedSource || mn.m.kind === "video" && b.motion === "kenburns" ? "none" : b.motion;
    if (move === "kenburns" && D.theme && D.theme.motion && D.theme.motion.preset === "smooth")
      move = (D.scenes || []).indexOf(sc) % 2 ? "drift-out" : "drift-in";
    nodes.forEach((n) => cameraMove(tl, n, sc.start, sc.end, move, fx, fy));
    if (follow) followAction(tl, sceneEl, bd, view, mn.m, sc, b.offset || 0, D, follow);
    if (!protectedSource && mn.m.kind === "video" && mn.m.shots && mn.m.shots.length && b.offset != null) {
      const fw = D.format.width, fh = D.format.height, vw = Math.min(1, (fw / fh) / ((mn.m.w || 16) / (mn.m.h || 9)));
      const aim = (hx) => (vw >= 0.999 ? 0.5 : Math.min(1, Math.max(0, (hx - vw / 2) / (1 - vw))));
      const dur = sc.end - sc.start;
      mn.m.shots.forEach((s) => {
        if (s[2] < 0 || s[1] <= b.offset || s[0] >= b.offset + dur) return;
        const at = sc.start + Math.max(0, s[0] - b.offset);
        const pos = (hx) => Math.round(aim(hx) * 100) + "% " + Math.round(fy * 100) + "%";
        tl.set(nodes, { objectPosition: pos(s[2]) }, at);
        const hxEnd = s.length > 4 && s[4] >= 0 ? s[4] : s[2];
        if (Math.abs(hxEnd - s[2]) > 0.005) {                                           // a steady pan inside the shot (L1-optimal path, vt/camerapath.py)
          const until = sc.start + Math.min(dur, s[1] - b.offset);
          if (until - at > 0.2) tl.to(nodes, { objectPosition: pos(hxEnd), duration: until - at, ease: "none" }, at);
        }
      });
    }
    tl.fromTo(scrim, { opacity: 0 }, { opacity: 1, duration: 0.5 }, sc.start);
    if (s.ink) (X.inkRanges = X.inkRanges || []).push({ t0: sc.start, t1: sc.end, ink: s.ink });
  };

  /* ---------- framed media ---------- */
  C.media_frame = (d, ctx) => {
    const wrap = h("div", "mf mf-" + d.frame);
    const inner = h("div", "mf-inner");
    const mn = mediaNode(ctx.D, d.media, "mf-media");
    if (mn) inner.appendChild(mn.node);
    else inner.classList.add("mf-missing");
    if (mn && mn.m.whole && mn.m.w && mn.m.h) {                    // a slide is read to its edges: the frame takes its shape, nothing is cut off
      inner.classList.add("mf-whole");
      inner.style.aspectRatio = mn.m.w + " / " + mn.m.h;
    }
    wrap.appendChild(inner);
    let cap = null;
    if (d.caption) {
      cap = rt("div", "mf-cap", d.caption);
      wrap.appendChild(cap);
    }
    return {
      el: wrap,
      enter(tl, t, M, c, sc) {
        const end = d.until ?? (sc ? sc.end : t + 4);
        tl.fromTo(wrap, { opacity: 0, scale: 0.85, rotation: d.frame === "polaroid" ? -6 : 0, y: 40 }, { opacity: 1, scale: 1, rotation: d.frame === "polaroid" ? -2.5 : 0, y: 0, duration: M.dur + 0.2, ease: "back.out(1.5)" }, t);
        if (mn) {
          if (mn.m.kind === "video") {
            mn.node.setAttribute("data-start", String(t));
            mn.node.setAttribute("data-duration", String(Math.max(0.1, end - t)));
            mn.node.setAttribute("data-media-start", String((mn.m.trim || 0) + (d.offset || 0)));
            X.registerVideo(mn.node, t, end, (mn.m.trim || 0) + (d.offset || 0), mn.m.loop);
          } else cameraMove(tl, mn.node, t, end, d.motion === "none" ? "none" : "kenburns", mn.m.fx != null ? mn.m.fx : 0.5, mn.m.fy != null ? mn.m.fy : 0.5);
        }
        if (cap) tl.fromTo(cap, { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: M.dur }, t + 0.4);
      },
    };
  };

  /* ---------- device mockups ---------- */
  C.device = (d, ctx) => {
    const wrap = h("div", "dv dv-" + d.kind);
    const frame = h("div", "dv-frame");
    if (d.kind === "browser") {
      const bar = h("div", "dv-bar");
      for (let i = 0; i < 3; i++) bar.appendChild(h("i", "dv-dot"));
      bar.appendChild(h("span", "dv-url"));
      frame.appendChild(bar);
    }
    if (d.kind === "phone") frame.appendChild(h("i", "dv-notch"));
    const screen = h("div", "dv-screen");
    const mn = d.media ? mediaNode(ctx.D, d.media, "dv-media") : null;
    const taps = d.clicks || [], view = taps.length ? h("div", "dv-view") : screen;      // clicks: the view moves over the screen and the pointer goes with it
    if (view !== screen) screen.appendChild(view);
    if (mn) view.appendChild(mn.node);
    else view.appendChild(h("div", "dv-ph"));
    const opened = taps.map((c) => { const n = c.media ? mediaNode(ctx.D, c.media, "dv-media") : null; if (n) view.appendChild(n.node); return n; });
    let hand = null, wave = null;
    if (taps.length) {
      wave = h("i", "dv-wave");
      hand = h("i", "dv-hand");
      hand.innerHTML = '<svg viewBox="0 0 24 24" width="100%" height="100%"><path d="M4 2 L4 19 L8.6 15.2 L11.4 21.6 L14.4 20.3 L11.6 14 L17.6 13.6 Z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
      view.append(wave, hand);
    }
    frame.appendChild(screen);
    wrap.appendChild(frame);
    if (d.kind === "laptop") wrap.appendChild(h("div", "dv-base"));
    const calls = (d.callouts || []).map((c, i) => {
      const e = h("div", "dv-call");
      e.style.left = c.x * 100 + "%";
      e.style.top = c.y * 100 + "%";
      e.appendChild(h("i", "dv-pin"));
      const lab = rt("span", "dv-calltext", c.text);
      e.appendChild(lab);
      screen.appendChild(e);
      return e;
    });
    let cap = null;
    if (d.caption) {
      cap = rt("div", "dv-cap", d.caption);
      wrap.appendChild(cap);
    }
    return {
      el: wrap,
      enter(tl, t, M, c, sc) {
        const end = d.until ?? (sc ? sc.end : t + 4);
        tl.fromTo(frame, { opacity: 0, y: 90, scale: 0.9, rotation: d.kind === "phone" ? 4 : 0 }, { opacity: 1, y: 0, scale: 1, rotation: 0, duration: M.dur + 0.25, ease: "back.out(1.4)" }, t);
        if (mn) {
          if (mn.m.kind === "video") {
            mn.node.setAttribute("data-start", String(t));
            mn.node.setAttribute("data-duration", String(Math.max(0.1, end - t)));
            X.registerVideo(mn.node, t, end, (mn.m.trim || 0) + (d.offset || 0), mn.m.loop);
          } else if (!taps.length) cameraMove(tl, mn.node, t + 0.3, end, "kenburns", mn.m.fx != null ? mn.m.fx : 0.5, mn.m.fy != null ? mn.m.fy : 0.5);
        }
        if (taps.length) {
          const lead = t + 0.6, step = Math.max(0.9, Math.min(3, (end - lead - 0.4) / taps.length)), go = Math.min(0.8, step * 0.5);
          const seen = (c) => { const z = c.zoom || 1.6, l = Math.min(1 - 1 / z, Math.max(0, c.x - 0.5 / z)), u = Math.min(1 - 1 / z, Math.max(0, c.y - 0.5 / z)); return { scale: z, xPercent: -l * z * 100, yPercent: -u * z * 100 }; };
          let cam = { scale: 1, xPercent: 0, yPercent: 0 }, pos = { left: "62%", top: "88%" };
          taps.forEach((c, i) => {
            const a = lead + step * i, next = seen(c), to = { left: c.x * 100 + "%", top: c.y * 100 + "%" }, hit = a + go, first = i === 0;
            tl.fromTo(view, { ...cam, transformOrigin: "0 0" }, { ...next, duration: go, ease: "power2.inOut", immediateRender: first }, a);
            tl.fromTo(hand, { ...pos, scale: 1 / cam.scale }, { ...to, scale: 1 / next.scale, duration: go * 0.92, ease: "power2.inOut", immediateRender: first }, a);
            tl.fromTo(hand.firstChild, { scale: 1 }, { scale: 0.78, duration: 0.09, yoyo: true, repeat: 1, ease: "power1.inOut", immediateRender: first }, hit);
            tl.set(wave, { ...to }, hit);
            tl.fromTo(wave, { scale: 0.2 / next.scale, opacity: 0.8 }, { scale: 1.6 / next.scale, opacity: 0, duration: 0.5, ease: "power2.out", immediateRender: false }, hit + 0.06);
            if (opened[i] && opened[i].m.kind === "video") { opened[i].node.setAttribute("data-start", String(hit)); opened[i].node.setAttribute("data-duration", String(Math.max(0.1, end - hit))); X.registerVideo(opened[i].node, hit, end, opened[i].m.trim || 0, opened[i].m.loop); }
            if (opened[i]) tl.fromTo(opened[i].node, { opacity: 0 }, { opacity: 1, duration: 0.16, ease: "none" }, hit + 0.14);
            cam = next; pos = to;
          });
          const last = lead + step * taps.length;
          if (end - last > 0.7) { tl.to(view, { scale: 1, xPercent: 0, yPercent: 0, duration: 0.7, ease: "power2.inOut" }, last); tl.to(hand, { scale: 1, duration: 0.7, ease: "power2.inOut" }, last); }
        }
        calls.forEach((e, i) => tl.fromTo(e, { opacity: 0, scale: 0.4 }, { opacity: 1, scale: 1, duration: 0.35, ease: "back.out(2.4)" }, t + 0.7 + i * 0.5));
        if (cap) tl.fromTo(cap, { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: M.dur }, t + 0.5);
      },
    };
  };
})();

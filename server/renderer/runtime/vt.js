/* Video Tool runtime.
   Reads window.__VT__ (resolved composition data produced by vt/compose/composer.py),
   builds the DOM and ONE paused GSAP timeline, and registers it for HyperFrames
   (window.__timelines[compId]). The same page is used by the Studio preview (message API below). */
(function () {
  /* Looks set in the Design panel (element.css): CSS on the element's box. The server lets through only listed properties and plain values. */
  function designCss(w, e) { if (e && e.css) for (const k in e.css) w.style.setProperty(k, e.css[k]); }
  "use strict";

  const MOTION = {
    snappy: { ease: "power3.out", dur: 0.38, stagger: 0.09, from: { y: 46, scale: 0.9 } },
    smooth: { ease: "power2.inOut", dur: 0.65, stagger: 0.14, from: { y: 30, scale: 0.97 } },
    bouncy: { ease: "back.out(1.9)", dur: 0.55, stagger: 0.12, from: { y: 70, scale: 0.7 } },
  };

  const BN_DIGITS = "০১২৩৪৫৬৭৮৯";
  const toBn = (s) => String(s).replace(/\d/g, (d) => BN_DIGITS[d]);

  function h(tag, cls, content, attrs) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (content != null) {
      if (typeof content === "string") el.textContent = content;
      else if (content instanceof Node) el.appendChild(content);
    }
    if (attrs) for (const k in attrs) el.setAttribute(k, attrs[k]);
    return el;
  }

  // Wrap runs of Latin text in <span lang="en"> so mixed Bangla/English lines can be styled.
  function rich(text) {
    const frag = document.createDocumentFragment();
    const parts = String(text).split(/([A-Za-z][A-Za-z0-9 .,'%&/+-]*[A-Za-z0-9%])/g);
    for (const p of parts) {
      if (!p) continue;
      if (/^[A-Za-z]/.test(p)) frag.appendChild(h("span", null, p, { lang: "en" }));
      else frag.appendChild(document.createTextNode(p));
    }
    return frag;
  }
  function rt(tag, cls, text) {
    const el = h(tag, cls);
    el.appendChild(rich(text));
    return el;
  }

  function svgIcon(D, name, extraCls) {
    const inner = (D.icons && D.icons[name]) || (D.icons && D.icons["circle-help"]) || "";
    const wrap = h("span");
    wrap.style.display = "contents";
    wrap.innerHTML =
      '<svg class="' + (extraCls || "") + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + inner + "</svg>";
    return wrap.firstChild;
  }

  /* ---------- text fitting (shrinks single-line text that overflows) ---------- */
  const fitQueue = [];
  function fit(el, maxW, minScale) {
    fitQueue.push({ el, maxW, minScale: minScale || 0.45 });
  }
  /* A scene with several pictures must stay inside the frame: shrink a stage's content only when it really overflows. offsetHeight ignores
     the entrance transforms, so the measurement is the same at any time. */
  function shrinkStages() {
    document.querySelectorAll("#root .stage").forEach((stage) => {
      stage.style.removeProperty("--s");
      let s = parseFloat(getComputedStyle(stage).getPropertyValue("--s")) || 1;
      for (let i = 0; i < 4; i++) {
        let worst = 1, stacked = 0, groups = 0;
        const column = getComputedStyle(stage).flexDirection === "column";                  // groups one above the other (a tall frame) share the stage's height; side by side each has all of it
        stage.querySelectorAll(":scope > .grp").forEach((g) => {
          const kids = Array.from(g.children).filter((k) => k.offsetHeight);
          const gap = parseFloat(getComputedStyle(g).rowGap) || 0;
          const need = kids.reduce((t, k) => t + k.offsetHeight, 0) + gap * Math.max(0, kids.length - 1);
          if (need > stage.clientHeight) worst = Math.min(worst, stage.clientHeight / need);
          if (need) { stacked += need; groups++; }
        });
        if (column && groups > 1) {
          const between = (parseFloat(getComputedStyle(stage).rowGap) || 0) * (groups - 1);
          if (stacked + between > stage.clientHeight) worst = Math.min(worst, stage.clientHeight / (stacked + between));
        }
        if (worst >= 0.995) break;
        s *= worst * 0.97;
        stage.style.setProperty("--s", String(s));
      }
      growStage(stage, s);
    });
  }

  /* Infographic scenes (one chart, one card...) grow to fill the stage instead of sitting small in the middle of it. */
  const SAFE_PORTRAIT = 420;
  const GROW = new Set(["ring", "line_chart", "steps", "timeline", "definition", "checklist", "pros_cons", "stat_row", "question", "feature_grid", "cta", "price_tag", "device",
    "speaker_card", "cartoon", "media_frame", "sticker", "keyword", "tag", "title", "flow", "cycle", "hierarchy", "venn", "funnel", "pyramid", "matrix", "pictogram", "gauge", "route_map", "formula", "graph"]);
  const GROW_PLANNED = new Set(["value_card", "big_number", "compare", "list", "equation", "quote", "bar_chart", "icon_row", "icon"]);
  function growStage(stage, s0) {
    const els = Array.from(stage.querySelectorAll(".el"));
    const planned = stage.hasAttribute("data-arch");        // scenes drawn by the director may grow every card-like element; hand-made scenes only the new ones
    if (!els.length || !els.every((w) => { const k = (/el-(\w+)/.exec(w.className) || [])[1]; return GROW.has(k) || (planned && GROW_PLANNED.has(k)); })) return;
    let s = s0;
    for (let i = 0; i < 3; i++) {
      let needH = 0, needW = 0;
      stage.querySelectorAll(":scope > .grp").forEach((g) => {
        const kids = Array.from(g.children);
        const gap = parseFloat(getComputedStyle(g).rowGap) || 0;
        needH = Math.max(needH, kids.reduce((t, k) => t + k.offsetHeight, 0) + gap * Math.max(0, kids.length - 1));
        kids.forEach((k) => { needW = Math.max(needW, k.firstElementChild ? k.firstElementChild.scrollWidth : k.offsetWidth); });
      });
      if (!needH || !needW) return;
      const cap = els.length === 1 ? 2.6 : 1.7;                       // an element alone on screen may fill it
      const f = Math.min((0.9 * stage.clientHeight) / needH, (0.92 * stage.clientWidth) / needW, cap / (s / s0));
      if (f < 1.1 && i === 0) return;
      if (Math.abs(f - 1) < 0.04) return;
      s *= Math.max(0.5, f > 1 ? Math.min(f, 1.5) : f);
      stage.style.setProperty("--s", String(s));
    }
  }

  function runFit() {
    for (const f of fitQueue) {
      const el = f.el;
      el.style.fontSize = "";
      const base = parseFloat(getComputedStyle(el).fontSize);
      let size = base;
      let guard = 0;
      while (el.scrollWidth > f.maxW && size > base * f.minScale && guard++ < 40) {
        size *= 0.95;
        el.style.fontSize = size + "px";
      }
    }
  }

  /* ---------- components ---------- */
  // Each builder returns { el, enter(tl, t, M, ctx) }.
  const C = {};
  // shared with the phase-2 modules (vt-info.js, vt-cartoon.js, vt-media.js), which load after this file and add components to C
  window.VTX = { C, h, rt, fit, svgIcon, MOTION, popIn: (...a) => popIn(...a), idle: (...a) => idle(...a) };

  function popIn(tl, el, t, M, extra) {
    tl.fromTo(
      el,
      Object.assign({ opacity: 0 }, M.from, extra && extra.from),
      Object.assign({ opacity: 1, y: 0, scale: 1, duration: M.dur, ease: M.ease }, extra && extra.to),
      t
    );
  }

  C.title = (d, ctx) => {
    const el = rt("div", "title", d.text);
    fit(el, ctx.maxW);
    return { el, enter: (tl, t, M) => popIn(tl, el, t, M) };
  };

  C.shape = (d, ctx) => {
    const wrap = h("div", "geometric-visual");
    const size = Math.min(ctx.maxW, 720) * (d.width || 0.65);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 240 160");
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size * 2 / 3));
    const kind = d.shape || "rectangle";
    const mark = document.createElementNS(svg.namespaceURI, kind === "circle" ? "circle" : kind === "triangle" ? "polygon" : "rect");
    const attrs = kind === "circle" ? {cx:120,cy:80,r:72} : kind === "triangle" ? {points:"120,8 232,152 8,152"}
      : kind === "line" ? {x:8,y:74,width:224,height:12,rx:6} : {x:8,y:8,width:224,height:144,rx:d.rounded === false ? 0 : 20};
    Object.entries(attrs).forEach(([k,v]) => mark.setAttribute(k,String(v)));
    mark.setAttribute("fill", /^#[0-9a-f]{6}$/i.test(d.color) ? d.color : "#6366f1");
    svg.appendChild(mark); wrap.appendChild(svg);
    if(d.label) wrap.appendChild(rt("div", "geometric-label", d.label));
    return {el:wrap, enter:(tl,t,M)=>popIn(tl,wrap,t,M)};
  };

  C.value_card = (d, ctx) => {
    const wrap = h("div", "vcard");
    const box = h("div", "vcard-box");
    const val = rt("span", "vcard-val", d.value);
    box.appendChild(val);
    wrap.appendChild(box);
    let lab = null;
    if (d.label) {
      lab = rt("div", "vcard-label", d.label);
      wrap.appendChild(lab);
    }
    fit(val, ctx.maxW - 160);
    const tilt = ctx.tilt;
    return {
      el: wrap,
      enter(tl, t, M) {
        tl.fromTo(box, { opacity: 0, y: -60, scale: 0.85, rotation: tilt - 9 }, { opacity: 1, y: 0, scale: 1, rotation: tilt, duration: M.dur + 0.1, ease: M.ease }, t);
        if (lab) tl.fromTo(lab, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: M.dur, ease: "power2.out" }, t + 0.22);
      },
    };
  };

  C.big_number = (d, ctx) => {
    const wrap = h("div", "bignum");
    const row = h("div", "bignum-row");
    const val = rt("span", "bignum-val", d.value);
    row.appendChild(val);
    if (d.unit) row.appendChild(rt("span", "bignum-unit", d.unit));
    const bar = h("div", "bignum-bar");
    wrap.appendChild(row);
    wrap.appendChild(bar);
    let lab = null;
    if (d.label) {
      lab = rt("div", "bignum-label", d.label);
      wrap.appendChild(lab);
    }
    fit(val, ctx.maxW - 100);
    return {
      el: wrap,
      enter(tl, t, M) {
        tl.fromTo(row, { opacity: 0, scale: 0.7 }, { opacity: 1, scale: 1, duration: M.dur + 0.1, ease: "back.out(1.6)" }, t);
        tl.fromTo(bar, { scaleX: 0 }, { scaleX: 1, duration: 0.4, ease: "power3.out" }, t + 0.25);
        if (lab) tl.fromTo(lab, { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: M.dur, ease: "power2.out" }, t + 0.3);
      },
      hideInit: [bar, lab],
    };
  };

  C.arrow = (d) => {
    const wrap = h("div", "arrow");
    const dir = d.direction || "down";
    const rot = { down: 0, right: -90, up: 180, left: 90 }[dir] || 0;
    const holder = h("div");
    holder.innerHTML =
      '<svg viewBox="0 0 120 150"><path class="shaft" d="M60 8 L60 128"/><path class="head" d="M20 92 L60 134 L100 92"/></svg>';
    holder.style.transform = "rotate(" + rot + "deg)";
    wrap.appendChild(holder);
    let lab = null;
    if (d.label) {
      lab = rt("div", "arrow-label", d.label);
      wrap.appendChild(lab);
    }
    const shaft = holder.querySelector(".shaft");
    const head = holder.querySelector(".head");
    return {
      el: wrap,
      enter(tl, t, M) {
        tl.fromTo(wrap, { opacity: 0 }, { opacity: 1, duration: 0.08 }, t);
        tl.fromTo(shaft, { strokeDasharray: 130, strokeDashoffset: 130 }, { strokeDashoffset: 0, duration: 0.32, ease: "power2.out" }, t);
        tl.fromTo(head, { strokeDasharray: 120, strokeDashoffset: 120 }, { strokeDashoffset: 0, duration: 0.22, ease: "power2.out" }, t + 0.26);
        if (lab) tl.fromTo(lab, { opacity: 0 }, { opacity: 1, duration: 0.25 }, t + 0.3);
      },
    };
  };

  C.icon_row = (d, ctx) => {
    const wrap = h("div", "iconrow");
    const items = h("div", "iconrow-items");
    const n = Math.max(1, Math.min(8, d.count || 1));
    const kids = [];
    for (let i = 0; i < n; i++) {
      let k;
      if (!d.icon || d.icon === "coin") k = h("div", "coin", d.symbol || ctx.currency);
      else {
        k = h("div", "ico");
        k.appendChild(svgIcon(ctx.D, d.icon));
      }
      items.appendChild(k);
      kids.push(k);
    }
    wrap.appendChild(items);
    let lab = null;
    if (d.label) {
      lab = rt("div", "iconrow-label", d.label);
      wrap.appendChild(lab);
    }
    return {
      el: wrap,
      enter(tl, t, M) {
        kids.forEach((k, i) => tl.fromTo(k, { opacity: 0, scale: 0.2, y: 30 }, { opacity: 1, scale: 1, y: 0, duration: M.dur, ease: "back.out(2)" }, t + i * M.stagger));
        if (lab) tl.fromTo(lab, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: M.dur, ease: "power2.out" }, t + kids.length * M.stagger * 0.7 + 0.1);
      },
    };
  };

  C.tag = (d, ctx) => {
    const el = rt("div", "tag", d.text);
    fit(el, ctx.maxW - 40);
    return {
      el,
      enter(tl, t, M) {
        tl.fromTo(el, { opacity: 0, scale: 0.4, rotation: -10 }, { opacity: 1, scale: 1, rotation: 2, duration: M.dur + 0.05, ease: "back.out(2.2)" }, t);
      },
    };
  };

  C.compare = (d, ctx) => {
    const wrap = h("div", "cmp-wrap");
    const cmp = h("div", "cmp");
    const side = (s, cls) => {
      const e = h("div", "cmp-side " + cls);
      if (s.title) e.appendChild(rt("div", "cmp-title", s.title));
      const v = rt("div", "cmp-val", s.value || "");
      e.appendChild(v);
      fit(v, ctx.a169 ? 360 : 380);
      return e;
    };
    const a = side(d.left || {}, "a");
    const b = side(d.right || {}, "b");
    const vs = h("div", "cmp-vs", "VS");
    cmp.appendChild(a);
    cmp.appendChild(vs);
    cmp.appendChild(b);
    wrap.appendChild(cmp);
    let verdict = null;
    if (d.verdict) {
      verdict = rt("div", "tag", d.verdict);
      fit(verdict, ctx.maxW - 40);
      wrap.appendChild(verdict);
    }
    return {
      el: wrap,
      enter(tl, t, M) {
        const dx = ctx.a169 ? 200 : 0;
        const dy = ctx.a169 ? 0 : 140;
        tl.fromTo(a, { opacity: 0, x: -dx, y: -dy }, { opacity: 1, x: 0, y: 0, duration: M.dur + 0.1, ease: M.ease }, t);
        tl.fromTo(b, { opacity: 0, x: dx, y: dy }, { opacity: 1, x: 0, y: 0, duration: M.dur + 0.1, ease: M.ease }, t + M.stagger);
        tl.fromTo(vs, { opacity: 0, scale: 0 }, { opacity: 1, scale: 1, duration: M.dur, ease: "back.out(2.5)" }, t + M.stagger * 2);
        if (verdict) tl.fromTo(verdict, { opacity: 0, scale: 0.5 }, { opacity: 1, scale: 1, duration: M.dur, ease: "back.out(2)" }, t + M.stagger * 4);
      },
    };
  };

  C.list = (d) => {
    const wrap = h("div", "list");
    const rows = (d.items || []).slice(0, 4).map((txt, i) => {
      const r = h("div", "list-item");
      r.appendChild(h("div", "list-num", toBn(i + 1)));
      r.appendChild(rt("div", "list-text", txt));
      wrap.appendChild(r);
      return r;
    });
    return {
      el: wrap,
      enter(tl, t, M) {
        rows.forEach((r, i) => tl.fromTo(r, { opacity: 0, x: -120 }, { opacity: 1, x: 0, duration: M.dur, ease: M.ease }, t + i * (M.stagger + 0.12)));
      },
    };
  };

  C.equation = (d) => {
    const wrap = h("div", "eq");
    const parts = (d.parts || []).map((p) => {
      const kind = p.kind || (/^[+\-−×÷=]$/.test(p.text) ? "op" : "val");
      const e = rt("div", "eq-part " + kind, p.text);
      wrap.appendChild(e);
      return e;
    });
    return {
      el: wrap,
      enter(tl, t, M) {
        parts.forEach((e, i) => tl.fromTo(e, { opacity: 0, scale: 0.5, y: 30 }, { opacity: 1, scale: 1, y: 0, duration: M.dur, ease: "back.out(2)" }, t + i * (M.stagger + 0.1)));
      },
    };
  };

  C.quote = (d) => {
    const wrap = h("div", "quote");
    wrap.appendChild(h("div", "quote-mark", "“"));
    wrap.appendChild(rt("div", "quote-text", d.text));
    if (d.by) wrap.appendChild(rt("div", "quote-by", "— " + d.by));
    return { el: wrap, enter: (tl, t, M) => popIn(tl, wrap, t, M) };
  };

  C.bar_chart = (d) => {
    const wrap = h("div", "bars");
    const bars = (d.bars || []).slice(0, 5);
    const max = Math.max(1, ...bars.map((b) => Number(b.value) || 0));
    const cols = bars.map((b) => {
      const col = h("div", "bar-col");
      const val = rt("div", "bar-val", b.display != null ? b.display : String(b.value));
      const track = h("div", "bar-track");
      const bar = h("div", "bar");
      bar.style.height = Math.max(4, ((Number(b.value) || 0) / max) * 100) + "%";
      track.appendChild(bar);
      col.appendChild(val);
      col.appendChild(track);
      const label = rt("div", "bar-label", b.label || "");
      col.appendChild(label);
      wrap.appendChild(col);
      return { col, bar, val, label };
    });
    return {
      el: wrap,
      enter(tl, t, M) {
        cols.forEach((c, i) => {
          const at = t + i * M.stagger * 1.3;
          tl.fromTo(c.label, { opacity: 0 }, { opacity: 1, duration: M.dur }, at);              // the label comes with its bar, not before the chart
          tl.fromTo(c.bar, { scaleY: 0 }, { scaleY: 1, duration: M.dur + 0.15, ease: "power3.out" }, at);
          tl.fromTo(c.val, { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: M.dur, ease: "power2.out" }, at + 0.25);
        });
      },
    };
  };

  C.icon = (d, ctx) => {
    const wrap = h("div", "iconbig");
    const badge = h("div", "iconbig-badge");
    badge.appendChild(svgIcon(ctx.D, d.name));
    wrap.appendChild(badge);
    let lab = null;
    if (d.label) {
      lab = rt("div", "iconbig-label", d.label);
      wrap.appendChild(lab);
    }
    return {
      el: wrap,
      enter(tl, t, M, c, sc) {
        tl.fromTo(badge, { opacity: 0, scale: 0.3, rotation: -25 }, { opacity: 1, scale: 1, rotation: 0, duration: M.dur + 0.1, ease: "back.out(2)" }, t);
        idle(tl, badge, t + M.dur + 0.4, sc ? sc.end : t + 3, 10, 1.3);
        if (lab) tl.fromTo(lab, { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: M.dur, ease: "power2.out" }, t + 0.2);
      },
    };
  };


  /* Gentle continuous motion so a held scene never looks frozen. Finite repeats: the timeline stays seekable. */
  function idle(tl, el, t0, t1, amp, dur) {
    const span = t1 - t0 - 0.25;
    if (!isFinite(span) || span < dur * 2) return;
    let n = Math.max(2, Math.floor(span / dur));
    if (n % 2 === 1) n -= 1;
    tl.to(el, { y: -amp, rotation: amp * 0.2, duration: dur, ease: "sine.inOut", yoyo: true, repeat: n - 1 }, t0);
  }

  C.sticker = (d, ctx) => {
    const wrap = h("div", "sticker");
    const art = h("div", "sticker-art");
    art.innerHTML = (ctx.D.stickers && ctx.D.stickers[d.emoji]) || "";
    wrap.appendChild(art);
    let lab = null;
    if (d.label) {
      lab = rt("div", "sticker-label", d.label);
      fit(lab, ctx.maxW - 80);
      wrap.appendChild(lab);
    }
    return {
      el: wrap,
      enter(tl, t, M, c, sc) {
        tl.fromTo(art, { opacity: 0, scale: 0.2, rotation: -18 }, { opacity: 1, scale: 1, rotation: 0, duration: M.dur + 0.25, ease: "back.out(2.4)" }, t);
        if (lab) tl.fromTo(lab, { opacity: 0, y: 24, scale: 0.8 }, { opacity: 1, y: 0, scale: 1, duration: M.dur, ease: "back.out(2)" }, t + 0.25);
        idle(tl, art, t + M.dur + 0.35, sc ? sc.end : t + 3, 14, 1.1);
      },
    };
  };

  C.keyword = (d, ctx) => {
    const wrap = h("div", "kw kw-" + (d.style || "underline"));
    let vis = null;
    if (d.emoji && ctx.D.stickers && ctx.D.stickers[d.emoji]) {
      vis = h("div", "kw-art");
      vis.innerHTML = ctx.D.stickers[d.emoji];
    } else if (d.icon) {
      vis = h("div", "kw-icon");
      vis.appendChild(svgIcon(ctx.D, d.icon));
    }
    if (vis) wrap.appendChild(vis);
    const word = h("div", "kw-word");
    const txt = rt("span", "kw-text", d.text);
    const bar = h("i", "kw-bar");
    word.appendChild(bar);
    word.appendChild(txt);
    wrap.appendChild(word);
    fit(txt, ctx.maxW - 40);
    return {
      el: wrap,
      enter(tl, t, M, c, sc) {
        const lead = vis ? 0.18 : 0;
        if (vis) {
          tl.fromTo(vis, { opacity: 0, scale: 0.3, y: -30, rotation: -14 }, { opacity: 1, scale: 1, y: 0, rotation: 0, duration: M.dur + 0.2, ease: "back.out(2.2)" }, t);
          idle(tl, vis, t + M.dur + 0.4, sc ? sc.end : t + 3, 12, 1.2);
        }
        tl.fromTo(txt, { opacity: 0, scale: 0.6, y: 40 }, { opacity: 1, scale: 1, y: 0, duration: M.dur + 0.1, ease: "back.out(1.8)" }, t + lead);
        tl.fromTo(bar, { scaleX: 0 }, { scaleX: 1, duration: 0.45, ease: "power3.out" }, t + lead + 0.22);
      },
    };
  };

  /* ---------- scene tone: rotates the accent colours so neighbouring scenes feel different ---------- */
  function hueShift(hex, deg) {
    const m = /^#([0-9a-f]{6})$/i.exec(String(hex || "").trim());
    if (!m || !deg) return hex;
    const n = parseInt(m[1], 16);
    let r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    let hh = 0, s = 0;
    if (mx !== mn) {
      const dd = mx - mn;
      s = l > 0.5 ? dd / (2 - mx - mn) : dd / (mx + mn);
      hh = mx === r ? (g - b) / dd + (g < b ? 6 : 0) : mx === g ? (b - r) / dd + 2 : (r - g) / dd + 4;
      hh /= 6;
    }
    hh = (hh + deg / 360 + 1) % 1;
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const f = (t) => {
      t = (t + 1) % 1;
      return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
    };
    const to = (v) => Math.round(v * 255).toString(16).padStart(2, "0");
    return "#" + to(f(hh + 1 / 3)) + to(f(hh)) + to(f(hh - 1 / 3));
  }
  /* ---------- readable text colours: an accent used as TEXT is darkened (or lightened) until it reaches the contrast the size needs ---------- */
  function rgbOf(hex) {
    const m = /^#([0-9a-f]{6})$/i.exec(String(hex || "").trim());
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function lumOf(rgb) {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
  }
  function ratioOf(a, b) { const la = lumOf(a), lb = lumOf(b), hi = Math.max(la, lb), lo = Math.min(la, lb); return (hi + 0.05) / (lo + 0.05); }
  function readable(color, grounds, min) {
    const c = rgbOf(color);
    const gs = grounds.map(rgbOf).filter(Boolean);
    if (!c || !gs.length) return color;
    const worst = (x) => Math.min.apply(null, gs.map((g) => ratioOf(x, g)));
    if (worst(c) >= min) return color;
    const avgL = gs.reduce((t, g) => t + lumOf(g), 0) / gs.length;
    const target = avgL > 0.4 ? [0, 0, 0] : [255, 255, 255];                    // light ground: darken the accent; dark ground: lighten it
    for (let i = 1; i <= 20; i++) {
      const k = i / 20, x = c.map((v, j) => Math.round(v + (target[j] - v) * k));
      if (worst(x) >= min) return "#" + x.map((v) => v.toString(16).padStart(2, "0")).join("");
    }
    return "#" + target.map((v) => v.toString(16).padStart(2, "0")).join("");
  }
  function textAccent(theme, acc) { return readable(acc, [theme.color.bg, theme.color.card], 4.5); }
  function onAccent(acc) { const c = rgbOf(acc); return !c ? "#fff" : ratioOf(c, [0, 0, 0]) >= ratioOf(c, [255, 255, 255]) ? "#111111" : "#ffffff"; }     // the ink that reads best on a filled accent shape

  function applyTone(el, theme, tone) {
    const c = theme.color;
    let acc, acc2;
    if (c.palette && c.palette.length > 1) {
      acc = c.palette[tone % c.palette.length];
      acc2 = c.palette[(tone + 1) % c.palette.length];
    } else {
      const swap = tone % 2 === 1, shift = tone >= 2 ? 38 * Math.floor(tone / 2) : 0;
      acc = hueShift(swap ? c.accent2 : c.accent, shift);
      acc2 = hueShift(swap ? c.accent : c.accent2, shift);
    }
    el.style.setProperty("--accent", acc);
    el.style.setProperty("--accent2", acc2);
    el.style.setProperty("--accent-text", textAccent(theme, acc));
    el.style.setProperty("--accent2-text", textAccent(theme, acc2));
    el.style.setProperty("--accent-on", onAccent(acc));
  }

  /* ---------- scene transitions ---------- */
  const TRANS = { cut: 0, fade: 0.3, slide_up: 0.4, slide_left: 0.4, zoom: 0.35, wipe: 0.45, whip: 0.35 };

  function sceneIn(tl, el, kind, t, W, H, wipeEl) {
    const d = TRANS[kind] != null ? TRANS[kind] : 0.3;
    switch (kind) {
      case "cut":
        tl.set(el, { opacity: 1 }, t);
        break;
      case "slide_up":
        tl.fromTo(el, { opacity: 0, y: H * 0.1 }, { opacity: 1, y: 0, duration: d, ease: "power3.out" }, t);
        break;
      case "slide_left":
        tl.fromTo(el, { opacity: 0, x: W * 0.14 }, { opacity: 1, x: 0, duration: d, ease: "power3.out" }, t);
        break;
      case "zoom":
        tl.fromTo(el, { opacity: 0, scale: 0.86 }, { opacity: 1, scale: 1, duration: d, ease: "power3.out" }, t);
        break;
      case "whip":
        tl.fromTo(el, { opacity: 0, x: W * 0.7 }, { opacity: 1, x: 0, duration: d, ease: "power4.out" }, t);
        break;
      case "wipe":
        tl.fromTo(wipeEl, { x: -W * 1.02 }, { x: 0, duration: d * 0.5, ease: "power2.in" }, t);
        tl.set(el, { opacity: 1 }, t + d * 0.5);
        tl.to(wipeEl, { x: W * 1.02, duration: d * 0.5, ease: "power2.out" }, t + d * 0.5);
        break;
      default:
        tl.fromTo(el, { opacity: 0 }, { opacity: 1, duration: d, ease: "power1.out" }, t);
    }
    return d;
  }

  /* ---------- build ---------- */
  let tl = null;
  let D = null;
  const state = { playing: false, t0: 0, from: 0, raf: 0 };

  function cssFamily(list) {
    return (list || []).map((f) => "'" + f + "'").join(",") + ",sans-serif";
  }

  function applyTheme(root, theme, format) {
    const c = theme.color,
      f = theme.font,
      s = theme.shape,
      st = root.style;
    const a169 = format.aspect === "16:9";
    const vars = {
      "--bg": c.bg, "--bg2": c.bg2 || c.bg, "--ink": c.ink, "--muted": c.muted, "--accent": c.accent, "--accent2": c.accent2, "--accent-text": textAccent(theme, c.accent), "--accent2-text": textAccent(theme, c.accent2), "--accent-on": onAccent(c.accent),
      "--card": c.card, "--card-border": c.card_border, "--cap-bg": c.caption_bg, "--cap-ink": c.caption_ink,
      "--hl-bg": c.highlight_bg, "--hl-ink": c.highlight_ink, "--tag-bg": c.tag_bg || c.accent2, "--tag-ink": c.tag_ink || c.ink,
      "--arc": c.arc || "rgba(0,0,0,0.07)",
      "--font-head": cssFamily(f.headline), "--font-body": cssFamily(f.body), "--font-num": cssFamily(f.numeral || f.headline),
      "--font-caption": cssFamily(f.caption || f.body),
      "--radius": s.radius + "px", "--stroke": s.stroke + "px",
      "--sh-x": s.shadow.x + "px", "--sh-y": s.shadow.y + "px", "--sh-color": s.shadow.color, "--sh-blur": (s.shadow.blur || 0) + "px",
      "--head-weight": f.headline_weight || 800,
      "--cap-weight": (theme.caption && theme.caption.weight) || 800,
      "--cap-size": ((theme.caption && theme.caption.size) || 60) + "px",
      "--grain": (theme.background && theme.background.grain != null ? theme.background.grain : 0.35),
      "--s": a169 ? 1.0 : format.aspect === "1:1" ? 0.84 : 1,
    };
    const cb = theme.caption && theme.caption.safe_bottom;
    // 9:16 captions never sit lower than 420 px from the bottom: TikTok, Reels and Shorts put their own text and buttons there
    if (cb) vars["--cap-bottom"] = (a169 ? cb.landscape : format.aspect === "1:1" ? Math.min(cb.portrait, 130) : Math.max(cb.portrait, SAFE_PORTRAIT)) + "px";
    // a look's own colours (vt-looks.css var(--x1, ...)): the theme's color.extra, in order; absent ones keep the look's default
    for (let i = 1; i <= 24; i++) st.removeProperty("--x" + i);
    (Array.isArray(c.extra) ? c.extra : []).forEach((v, i) => { if (typeof v === "string" && v.trim()) vars["--x" + (i + 1)] = v; });
    for (const k in vars) st.setProperty(k, String(vars[k]));
  }

  function svgEl(tag, attrs) {
    const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }

  /* The SVG filters a look uses (vt-looks.css refers to them by id). Fixed seeds: every render of a frame is the same.
     chalk: the edges wobble a little and the strokes break up where the chalk skipped over the board's grain. */
  /* The inks a look prints pictures in, darkest first (vt/look_colours.py reads this table).
     A theme's color.inks, with the same count, replaces them: every style's colours can be changed, pictures included. */
  const PIC = {
    kino: ["#141210", "#171412", "#33302B", "#9E998C", "#E0D9C7", "#EDE4D0"],
    ink: ["#1E1B17", "#4D4943", "#847F77", "#B7B1A6", "#DDD7CA", "#F2ECDE"],
    riso: ["#233E8B", "#9E4787", "#FF4F81", "#FAB8B8", "#F6EFE0"],
    watercolour: ["#FFF9EE"],
    chalk: ["#EDF0E6"],
    oneline: ["#1C1A17", "#F8F4EA"],
    sketch: ["#3B291F", "#807A73", "#FFF7EB"],
    midcentury: ["#1F1A17", "#2A7F8A", "#E0644A", "#E9B44C", "#F4E9D2"],
    crayon: ["#2E3B6B"],
    puppet: ["#2B0F08", "#3B120C", "#8E2C17", "#D8893A", "#F2C27A"],
    lantern: ["#2A140C", "#E88A2E", "#FFD98A"],
    rubberhose: ["#120F0F", "#8C8780", "#EDE8DB"],
    memphis: ["#1C1C2E", "#5B3B8C", "#2BB3A6", "#FF5E9C", "#FFD23F", "#FFF6E6"],
    scifi: ["#0D081F"],
    scratch: ["#0E0D0C", "#EDE6D6"],
    woodcut: ["#171310", "#EFE5CC"],
    engraving: ["#2B211A", "#3D3026", "#6B5C4C", "#9E8F78", "#F3ECDB"],
    ukiyoe: ["#1E232E", "#1D4E89", "#607871", "#CFB285", "#EFE3C6"],
    silkscreen: ["#1F3A4D", "#2F7F79", "#DB5A2B", "#E9C68D", "#F3E7CB"],
    dossier: ["#17130F", "#332E29", "#8C8573", "#DBD1BA", "#F0E6D1"],
  };
  function picInks(theme, look) {               // [[r,g,b] 0..1] for the look, the theme's own picture colours where it has them
    const d = PIC[look] || [], o = (theme && theme.color && theme.color.inks) || [];
    const use = Array.isArray(o) && o.length === d.length ? o : d;
    return d.map((hex, i) => (rgbOf(use[i]) || rgbOf(hex)).map((v) => v / 255));
  }
  // per-channel tableValues for a list of ink positions: tables(P, [0, 0, 1]) -> ["r0 r0 r1", "g0 g0 g1", "b0 b0 b1"]
  const rgb = (t) => [["feFuncR", t[0]], ["feFuncG", t[1]], ["feFuncB", t[2]]];
  const tables = (P, pat) => [0, 1, 2].map((ch) => pat.map((i) => +P[i][ch].toFixed(3)).join(" "));

  function addLookFilters(root, look, theme) {
    const P = picInks(theme, look);
    if (look === "kino") {                       // a photograph printed in ink on paper: grey, an S-curve, then ink for the darks and paper for the lights
      const svg = svgEl("svg", { width: 0, height: 0, "aria-hidden": "true", style: "position:absolute;width:0;height:0" });
      const f = svgEl("filter", { id: "vt-print", "color-interpolation-filters": "sRGB" });
      f.appendChild(svgEl("feColorMatrix", { type: "saturate", values: "0" }));
      const ct = svgEl("feComponentTransfer", {});
      const [kr, kg, kb] = tables(P, [0, 1, 2, 3, 4, 5]);
      [["feFuncR", kr], ["feFuncG", kg], ["feFuncB", kb]]
        .forEach(([fn, v]) => ct.appendChild(svgEl(fn, { type: "table", tableValues: v })));
      f.appendChild(ct);
      svg.appendChild(f);
      root.appendChild(svg);
      return;
    }
    if (look === "vhs") {
      // a painted cel played from videotape: the red fringe sits a little right of the green and blue, colours run a touch hot
      const svg = svgEl("svg", { width: 0, height: 0, "aria-hidden": "true", style: "position:absolute;width:0;height:0" });
      const f = svgEl("filter", { id: "vt-vhs", x: "-2%", y: "0", width: "104%", height: "100%", "color-interpolation-filters": "sRGB" });
      f.appendChild(svgEl("feColorMatrix", { in: "SourceGraphic", type: "matrix", values: "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0", result: "r" }));
      f.appendChild(svgEl("feOffset", { in: "r", dx: "3", dy: "0", result: "r2" }));
      f.appendChild(svgEl("feColorMatrix", { in: "SourceGraphic", type: "matrix", values: "0 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 1 0", result: "gb" }));
      f.appendChild(svgEl("feBlend", { in: "r2", in2: "gb", mode: "screen", result: "split" }));
      f.appendChild(svgEl("feColorMatrix", { in: "split", type: "saturate", values: "1.25" }));
      svg.appendChild(f);
      root.appendChild(svg);
      return;
    }
    if (look === "ink") {
      // a picture becomes an ink wash on rice paper: no hue, the mid tones lifted pale like diluted ink, the darks warm black, the whites the paper,
      // and the edges a little ragged where the ink bled into the fibres
      const svg = svgEl("svg", { width: 0, height: 0, "aria-hidden": "true", style: "position:absolute;width:0;height:0" });
      const f = svgEl("filter", { id: "vt-ink", "color-interpolation-filters": "sRGB" });
      f.appendChild(svgEl("feTurbulence", { type: "fractalNoise", baseFrequency: "0.035", numOctaves: "2", seed: "3", result: "fibre" }));
      f.appendChild(svgEl("feDisplacementMap", { in: "SourceGraphic", in2: "fibre", scale: "5", xChannelSelector: "R", yChannelSelector: "G", result: "bled" }));
      f.appendChild(svgEl("feColorMatrix", { in: "bled", type: "saturate", values: "0" }));
      const ct = svgEl("feComponentTransfer", {});
      const [ir, ig, ib] = tables(P, [0, 1, 2, 3, 4, 5]);
      [["feFuncR", ir], ["feFuncG", ig], ["feFuncB", ib]]
        .forEach(([fn, v]) => ct.appendChild(svgEl(fn, { type: "table", tableValues: v })));
      f.appendChild(ct);
      svg.appendChild(f);
      root.appendChild(svg);
      return;
    }
    if (look === "riso" || look === "watercolour") {
      const svg = svgEl("svg", { width: 0, height: 0, "aria-hidden": "true", style: "position:absolute;width:0;height:0" });
      const f = svgEl("filter", { id: "vt-" + look, "color-interpolation-filters": "sRGB" });
      if (look === "riso") {                     // a picture printed in two inks: blue for the darks, pink for the middle, paper for the lights, with the grain of the drum
        f.appendChild(svgEl("feTurbulence", { type: "fractalNoise", baseFrequency: "0.8", numOctaves: "2", seed: "5", result: "n" }));
        f.appendChild(svgEl("feColorMatrix", { in: "SourceGraphic", type: "matrix", values: ".3 .59 .11 0 0  .3 .59 .11 0 0  .3 .59 .11 0 0  0 0 0 1 0", result: "grey" }));
        f.appendChild(svgEl("feComposite", { in: "grey", in2: "n", operator: "arithmetic", k1: "0", k2: "1", k3: ".34", k4: "-.17", result: "dots" }));
        const ct = svgEl("feComponentTransfer", { in: "dots", result: "inks" });
        const [rr, rg, rb] = tables(P, [0, 0, 1, 2, 3, 4]);
        [["feFuncR", rr], ["feFuncG", rg], ["feFuncB", rb]]
          .forEach(([fn, v]) => ct.appendChild(svgEl(fn, { type: "table", tableValues: v })));
        f.appendChild(ct);
        f.appendChild(svgEl("feComposite", { in: "inks", in2: "SourceGraphic", operator: "in" }));
      } else {                                   // a picture painted in washes: edges wander, colours pool unevenly and stay pale
        f.appendChild(svgEl("feTurbulence", { type: "fractalNoise", baseFrequency: "0.012", numOctaves: "3", seed: "9", result: "wet" }));
        f.appendChild(svgEl("feDisplacementMap", { in: "SourceGraphic", in2: "wet", scale: "16", xChannelSelector: "R", yChannelSelector: "G", result: "run" }));
        f.appendChild(svgEl("feGaussianBlur", { in: "run", stdDeviation: "1.6", result: "soft" }));
        f.appendChild(svgEl("feColorMatrix", { in: "wet", type: "matrix", values: "1 0 0 0 0  1 0 0 0 0  1 0 0 0 0  0 0 0 0 1", result: "pool" }));
        f.appendChild(svgEl("feComposite", { in: "soft", in2: "pool", operator: "arithmetic", k1: "0", k2: "1", k3: ".3", k4: "-.15", result: "washed" }));
        const pw = P[0].map((v) => +(v * 0.22).toFixed(3));   // pale, as if the paper shows through every wash
        f.appendChild(svgEl("feColorMatrix", { in: "washed", type: "matrix", values: `.78 0 0 0 ${pw[0]}  0 .78 0 0 ${pw[1]}  0 0 .78 0 ${pw[2]}  0 0 0 1 0` }));
      }
      svg.appendChild(f);
      root.appendChild(svg);
      return;
    }
    if (/^(brick|hd2d|pixel)$/.test(look)) {       // the picture in squares: one sample per square, spread over it (6, 14 or 9 pixels wide)
      const n = look === "brick" ? 14 : look === "hd2d" ? 6 : 9, svg = svgEl("svg", { width: 0, height: 0, "aria-hidden": "true", style: "position:absolute;width:0;height:0" });
      const f = svgEl("filter", { id: "vt-" + look, "color-interpolation-filters": "sRGB", x: "0", y: "0", width: "1", height: "1" });
      const add = (tag, attrs, kids) => { const e = svgEl(tag, attrs); (kids || []).forEach((k) => e.appendChild(k)); f.appendChild(e); };
      const m = Math.floor(n / 2);
      add("feGaussianBlur", { in: "SourceGraphic", stdDeviation: (n / 3.2).toFixed(1), result: "soft" });
      add("feColorMatrix", { in: "soft", type: "saturate", values: look === "hd2d" ? "1.2" : "1.5", result: "src" });
      add("feFlood", { x: m, y: m, width: 1, height: 1, "flood-color": "#000" });
      add("feComposite", { width: n, height: n });
      add("feTile", { result: "grid" });
      add("feComposite", { in: "src", in2: "grid", operator: "in" });
      add("feMorphology", { operator: "dilate", radius: m, result: "sq" });
      const steps = look === "hd2d" ? "0 .12 .24 .36 .48 .6 .72 .84 1" : "0 .2 .4 .6 .8 1";
      add("feComponentTransfer", { in: "sq", result: "px" }, ["R", "G", "B"].map((c) => svgEl("feFunc" + c, { type: "discrete", tableValues: steps })));
      if (look === "brick") {                    // a round stud on every square: light on its upper left, shade on its lower right
        const stud = "data:image/svg+xml;utf8," + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='14' height='14'><path d='M0 13.5H14M13.5 0V14' stroke='#000' stroke-opacity='.2'/><circle cx='7.6' cy='7.9' r='4.4' fill='#000' fill-opacity='.2'/><circle cx='6.8' cy='6.8' r='4.2' fill='#fff' fill-opacity='.17'/></svg>");
        add("feImage", { href: stud, x: 0, y: 0, width: 14, height: 14, preserveAspectRatio: "none", result: "one" });
        add("feTile", { in: "one", result: "studs" });
        add("feMerge", {}, [svgEl("feMergeNode", { in: "px" }), svgEl("feMergeNode", { in: "studs" })]);
      }
      if (look === "hd2d") { add("feGaussianBlur", { in: "px", stdDeviation: "9", result: "gl" }); add("feBlend", { in: "gl", in2: "px", mode: "screen", result: "b" }); add("feComposite", { in: "b", in2: "px", operator: "arithmetic", k1: "0", k2: ".55", k3: ".45", k4: "0" }); }
      svg.appendChild(f);
      root.appendChild(svg);
      return;
    }
    if (look === "tilt") {                       // a miniature: toy-bright colour, sharp across the middle, blurred towards the top and the foot
      const svg = svgEl("svg", { width: 0, height: 0, "aria-hidden": "true", style: "position:absolute;width:0;height:0" });
      const f = svgEl("filter", { id: "vt-tilt", "color-interpolation-filters": "sRGB", x: "0", y: "0", width: "1", height: "1", primitiveUnits: "objectBoundingBox" });
      const band = "data:image/svg+xml;utf8," + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='10' height='100' preserveAspectRatio='none'><defs><linearGradient id='g' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-opacity='1'/><stop offset='.36' stop-opacity='0'/><stop offset='.62' stop-opacity='0'/><stop offset='1' stop-opacity='1'/></linearGradient></defs><rect width='10' height='100' fill='url(#g)'/></svg>");
      [["feColorMatrix", { in: "SourceGraphic", type: "saturate", values: "1.7", result: "s" }], ["feGaussianBlur", { in: "s", stdDeviation: "0.0045 0.008", result: "b" }],
       ["feImage", { href: band, x: "0", y: "0", width: "1", height: "1", preserveAspectRatio: "none", result: "m" }], ["feComposite", { in: "b", in2: "m", operator: "in", result: "bm" }],
       ["feComposite", { in: "bm", in2: "s", operator: "over" }]].forEach(([t, a]) => f.appendChild(svgEl(t, a)));
      svg.appendChild(f);
      root.appendChild(svg);
      return;
    }
    if (/^(oneline|crayon|puppet|rubberhose|midcentury|sketch|lantern|impasto|memphis|scifi|scratch)$/.test(look)) {
      const svg = svgEl("svg", { width: 0, height: 0, "aria-hidden": "true", style: "position:absolute;width:0;height:0" });
      const f = svgEl("filter", { id: "vt-" + look, "color-interpolation-filters": "sRGB", x: "0", y: "0", width: "1", height: "1" });
      const add = (tag, attrs, kids) => { const e = svgEl(tag, attrs); (kids || []).forEach((k) => e.appendChild(k)); f.appendChild(e); return e; };
      const fn = (ch, v, type) => svgEl("feFunc" + ch, { type: type || "discrete", tableValues: v });
      const tone = (inp, res, r, g, b, type) => add("feComponentTransfer", { in: inp, result: res }, [fn("R", r, type), fn("G", g, type), fn("B", b, type)]);
      const GREY = ".3 .59 .11 0 0  .3 .59 .11 0 0  .3 .59 .11 0 0  0 0 0 1 0";
      const grey = (inp, res) => add("feColorMatrix", { in: inp, type: "matrix", values: GREY, result: res });
      const flat = (res, blur, [r, g, b]) => {    // the picture in a few flat inks, chosen by how light each part is
        add("feGaussianBlur", { in: "SourceGraphic", stdDeviation: String(blur), result: res + "b" }); grey(res + "b", res + "g"); tone(res + "g", res, r, g, b);
      };
      const lines = (res, k, ink, blur) => {             // a pen line wherever the picture changes: its edges, in one ink on white
        grey("SourceGraphic", res + "g"); add("feGaussianBlur", { in: res + "g", stdDeviation: String(blur || 1.2), result: res + "b" });
        add("feConvolveMatrix", { in: res + "b", order: "3", kernelMatrix: [-k, -k, -k, -k, 8 * k, -k, -k, -k, -k].join(" "), divisor: "1", preserveAlpha: "true", result: res + "e" });
        const t = (c) => "1 " + Array(7).fill(c).join(" ");
        tone(res + "e", res, t(ink[0]), t(ink[1]), t(ink[2]));
      };
      const mul = (a, b, res) => add("feBlend", { in: a, in2: b, mode: "multiply", result: res });
      if (look === "oneline") {                  // only the outlines, in black on the paper
        lines("l", 9, P[0], 1.4);
        tone("l", "out", ...tables(P, [0, 1]), "table");
      } else if (look === "sketch") {            // a sepia pen drawing over a pale wash that spreads past the lines
        add("feGaussianBlur", { in: "SourceGraphic", stdDeviation: "6", result: "wb" });
        add("feColorMatrix", { in: "wb", type: "saturate", values: "1.3", result: "ws" });
        tone("ws", "w", ...tables(P, [1, 2]), "table");
        lines("l", 4, P[0]); mul("l", "w", "out");
      } else if (look === "midcentury") {        // flat teal, coral, mustard and cream, with the black line printed a little off the colour
        flat("c", 2.5, tables(P, [1, 2, 3, 4]));
        lines("l", 4, P[0]); add("feOffset", { in: "l", dx: "7", dy: "5", result: "lo" }); mul("lo", "c", "out");
      } else if (look === "crayon") {            // posterised colour, waxy grain from the paper's tooth, and a dark crayon outline
        add("feGaussianBlur", { in: "SourceGraphic", stdDeviation: "2", result: "cb" });
        add("feColorMatrix", { in: "cb", type: "saturate", values: "2.2", result: "cs" });
        tone("cs", "c", "0.2 0.55 0.85 1", "0.2 0.55 0.85 1", "0.25 0.55 0.85 1");
        add("feTurbulence", { type: "fractalNoise", baseFrequency: "0.9", numOctaves: "2", seed: "4", result: "n" });
        add("feColorMatrix", { in: "n", type: "matrix", values: ".7 0 0 0 .5  .7 0 0 0 .5  .7 0 0 0 .5  0 0 0 0 1", result: "ng" });
        mul("c", "ng", "cg"); lines("l", 4, P[0]); mul("l", "cg", "out");
      } else if (look === "puppet") {            // dyed leather against the lit screen: black-brown, red, orange and the screen itself
        flat("c", 1.2, tables(P, [1, 2, 3, 4]));
        lines("l", 4, P[0]); mul("l", "c", "out");
      } else if (look === "lantern") {           // cut card in front of a warm light: dark paper or glow, nothing between
        flat("out", 2, tables(P, [0, 0, 1, 2]));
      } else if (look === "rubberhose") {        // a cel print: black, one grey and white, with a thick ink line
        flat("c", 3, tables(P, [0, 0, 1, 2, 2]));
        lines("l", 4, P[0], 3); add("feMorphology", { in: "l", operator: "erode", radius: "1", result: "lt" }); mul("lt", "c", "out");
      } else if (look === "memphis") {           // flat purple, teal, pink, yellow and cream with a black ink outline
        flat("c", 2.5, tables(P, [1, 2, 3, 4, 5]));
        lines("l", 4, P[0], 1.6); mul("l", "c", "out");
      } else if (look === "scifi") {             // cartoon colour in three steps per channel, with a thick outline
        add("feGaussianBlur", { in: "SourceGraphic", stdDeviation: "2", result: "sb" });
        add("feColorMatrix", { in: "sb", type: "saturate", values: "1.6", result: "ss" });
        tone("ss", "c", "0 0.4 0.75 1", "0 0.4 0.75 1", "0.1 0.45 0.8 1");
        lines("l", 5, P[0], 1.8); add("feMorphology", { in: "l", operator: "erode", radius: "1.2", result: "lt" }); mul("lt", "c", "out");
      } else if (look === "scratch") {          // a scratchboard: the picture's tone pushed through a screen of fine horizontal lines, black or paper
        grey("SourceGraphic", "g");
        add("feTurbulence", { type: "fractalNoise", baseFrequency: "0.004 0.34", numOctaves: "1", seed: "9", result: "st" });
        add("feColorMatrix", { in: "st", type: "matrix", values: "1 0 0 0 0  1 0 0 0 0  1 0 0 0 0  0 0 0 0 1", result: "sg" });
        add("feComposite", { in: "g", in2: "sg", operator: "arithmetic", k1: "0", k2: "1.0", k3: "0.9", k4: "-0.72", result: "m" });
        tone("m", "out", ...tables(P, [0, 1]));
      } else {                                   // impasto: a few planes of colour, and light raking across the thick paint
        add("feGaussianBlur", { in: "SourceGraphic", stdDeviation: "3", result: "pb" });
        add("feColorMatrix", { in: "pb", type: "saturate", values: "1.25", result: "ps" });
        tone("ps", "p", "0 0.3 0.55 0.8 1", "0 0.3 0.55 0.8 1", "0 0.3 0.55 0.8 1");
        add("feColorMatrix", { in: "pb", type: "matrix", values: "0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  .3 .59 .11 0 0", result: "h" });
        const lt = add("feDiffuseLighting", { in: "h", surfaceScale: "9", diffuseConstant: "1.25", "lighting-color": "#ffffff", result: "lt" });
        lt.appendChild(svgEl("feDistantLight", { azimuth: "225", elevation: "48" }));
        mul("p", "lt", "out");
      }
      svg.appendChild(f);
      root.appendChild(svg);
      return;
    }
    if (look === "woodcut" || look === "engraving" || look === "ukiyoe" || look === "stainedglass") {
      const svg = svgEl("svg", { width: 0, height: 0, "aria-hidden": "true", style: "position:absolute;width:0;height:0" });
      const f = svgEl("filter", { id: "vt-" + look, "color-interpolation-filters": "sRGB" });
      const steps = (pairs, type) => { const ct = svgEl("feComponentTransfer", {}); pairs.forEach(([fn, v]) => ct.appendChild(svgEl(fn, { type, tableValues: v }))); f.appendChild(ct); };
      const grey = () => f.appendChild(svgEl("feColorMatrix", { type: "matrix", values: ".3 .59 .11 0 0  .3 .59 .11 0 0  .3 .59 .11 0 0  0 0 0 1 0" }));
      if (look === "woodcut") {                  // a block prints black or nothing: two inks, the cut lines are laid over it in vt-looks.css
        f.appendChild(svgEl("feGaussianBlur", { in: "SourceGraphic", stdDeviation: "1.4" })); grey();
        steps(rgb(tables(P, [0, 0, 0, 0, 0, 1])), "discrete");
      } else if (look === "engraving") {         // brown-black ink on cream in a few tones; the hatching is laid over it in vt-looks.css
        grey();
        steps(rgb(tables(P, [0, 1, 2, 3, 4])), "discrete");
      } else if (look === "ukiyoe") {            // flat printed inks: sumi, Prussian blue, grey-green, sand and paper
        f.appendChild(svgEl("feGaussianBlur", { in: "SourceGraphic", stdDeviation: "1.6" })); grey();
        steps(rgb(tables(P, [0, 1, 2, 3, 4])), "discrete");
      } else {                                   // jewel glass: full colour pushed hard into a few flat panes; the lead is laid over it in vt-looks.css
        f.appendChild(svgEl("feGaussianBlur", { in: "SourceGraphic", stdDeviation: "3" }));
        f.appendChild(svgEl("feColorMatrix", { type: "saturate", values: "2.4" }));
        steps([["feFuncR", "0.08 0.45 0.7 0.95"], ["feFuncG", "0.07 0.3 0.62 0.85"], ["feFuncB", "0.1 0.42 0.55 0.6"]], "discrete");
      }
      svg.appendChild(f);
      root.appendChild(svg);
      return;
    }
    if (look === "silkscreen" || look === "dossier") {
      const svg = svgEl("svg", { width: 0, height: 0, "aria-hidden": "true", style: "position:absolute;width:0;height:0" });
      const f = svgEl("filter", { id: "vt-" + look, "color-interpolation-filters": "sRGB" });
      const steps = (pairs, type) => { const ct = svgEl("feComponentTransfer", {}); pairs.forEach(([fn, v]) => ct.appendChild(svgEl(fn, { type, tableValues: v }))); f.appendChild(ct); };
      if (look === "silkscreen") {               // a picture pulled through a screen in five flat inks (navy, teal, orange, sand, paper): hard steps, no detail finer than the stencil
        f.appendChild(svgEl("feGaussianBlur", { in: "SourceGraphic", stdDeviation: "2.2" }));
        f.appendChild(svgEl("feColorMatrix", { type: "matrix", values: ".3 .59 .11 0 0  .3 .59 .11 0 0  .3 .59 .11 0 0  0 0 0 1 0" }));
        steps(rgb(tables(P, [0, 0, 1, 1, 2, 3, 4])), "discrete");
      } else {                                   // an old photograph: grey, with strong contrast; the dots are laid over it in vt-looks.css
        f.appendChild(svgEl("feColorMatrix", { type: "saturate", values: "0" }));
        steps(rgb(tables(P, [0, 1, 2, 3, 4])), "table");
      }
      svg.appendChild(f);
      root.appendChild(svg);
      return;
    }
    if (look !== "chalk") return;
    const svg = svgEl("svg", { width: 0, height: 0, "aria-hidden": "true", style: "position:absolute;width:0;height:0" });
    const f = svgEl("filter", { id: "vt-chalk", x: "-4%", y: "-4%", width: "108%", height: "108%", "color-interpolation-filters": "sRGB" });
    f.appendChild(svgEl("feTurbulence", { type: "fractalNoise", baseFrequency: "0.9", numOctaves: "2", seed: "7", result: "wobble" }));
    f.appendChild(svgEl("feDisplacementMap", { in: "SourceGraphic", in2: "wobble", scale: "2.6", xChannelSelector: "R", yChannelSelector: "G", result: "rough" }));
    f.appendChild(svgEl("feTurbulence", { type: "fractalNoise", baseFrequency: "1.7", numOctaves: "1", seed: "3", result: "grain" }));
    f.appendChild(svgEl("feColorMatrix", { in: "grain", type: "matrix", values: "0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  -2.6 0 0 0 2.05", result: "skips" }));
    f.appendChild(svgEl("feComposite", { in: "rough", in2: "skips", operator: "in" }));
    svg.appendChild(f);
    // a picture becomes a chalk drawing: its light parts are chalk (in the ink colour), its dark parts let the board through
    const pf = svgEl("filter", { id: "vt-chalk-picture", "color-interpolation-filters": "sRGB" });
    pf.appendChild(svgEl("feColorMatrix", { type: "matrix", values: `0 0 0 0 ${P[0][0].toFixed(3)}  0 0 0 0 ${P[0][1].toFixed(3)}  0 0 0 0 ${P[0][2].toFixed(3)}  .5 1 .17 0 -.3` }));
    svg.appendChild(pf);
    root.appendChild(svg);
  }

  /* Scenes drawn from numbers for the looks whose world stands behind the words; the same numbers every time, so every render of a frame is the same. */
  const seeded = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;
  const poly = (pts, fill, more) => "<polygon points='" + pts.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ") + "' style='fill:" + fill + (more || "") + "'/>";
  const SCENE_ART = {
    points() {                                   // a hillside of measured points: rows that get finer and paler with distance
      let out = "";
      for (let r = 0; r < 24; r++) {
        const z = r / 23, step = 10 + 16 * z;
        let d = "";
        for (let x = -10; x < 1930; x += step) {
          const u = (x - 960) / (0.35 + z), hill = 70 * Math.sin(u / 310 + 1.2) + 38 * Math.sin(u / 121 + z * 5) + 46 * Math.exp(-Math.pow((u - 330) / 120, 2) - Math.pow((z - 0.45) / 0.2, 2) * 2);
          d += "M" + x.toFixed(1) + " " + (130 + 230 * z * z - hill * (0.35 + 0.65 * z)).toFixed(1) + "h.01";
        }
        out += "<path d='" + d + "' fill='none' stroke-linecap='round' stroke-width='" + (2 + 2.6 * z).toFixed(1) + "' opacity='" + (0.25 + 0.55 * z).toFixed(2) + "' style='stroke:" + (r % 5 === 2 ? "var(--ink)" : "var(--accent2)") + "'/>";
      }
      return out;
    },
    island() {                                   // a faceted sea with one island: every triangle is one flat colour
      const rnd = seeded(41), sea = ["var(--x6, #8CCBD3)", "var(--x7, #79BFC9)", "var(--x8, #9DD6DB)"], W = 1920, cols = 16, rows = 4, y0 = 220, dy = 56;
      const p = []; let out = "";
      for (let r = 0; r <= rows; r++) { p.push([]); for (let c = 0; c <= cols; c++) p[r].push([c * W / cols + (r % 2 ? 40 : -20) + rnd() * 40 - 20, y0 + r * dy + (r ? rnd() * 26 - 13 : 0)]); p[r][0][0] = -30; p[r][cols][0] = W + 30; }
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const [a, b, d, e] = [p[r][c], p[r][c + 1], p[r + 1][c], p[r + 1][c + 1]]; out += poly([a, b, d], sea[Math.floor(rnd() * 3)]) + poly([b, e, d], sea[Math.floor(rnd() * 3)]); }
      const S = "var(--x9, #F2DCAE)", S2 = "var(--x10, #DFC28B)", G1 = "var(--x11, #9CC57E)", G2 = "var(--x12, #7DAE66)", G3 = "var(--x13, #64965A)";
      const sea0 = out; out = "";
      out += poly([[610, 310], [760, 262], [1180, 256], [1330, 306], [1190, 352], [760, 360]], S) + poly([[610, 310], [760, 360], [1190, 352], [1330, 306], [1200, 384], [750, 392]], S2);
      out += poly([[700, 300], [860, 206], [930, 304]], G1) + poly([[860, 206], [1010, 176], [930, 304]], G2) + poly([[1010, 176], [1130, 236], [930, 304]], G1) + poly([[1130, 236], [1230, 300], [930, 304]], G3);
      [[790, 268, 1], [1080, 232, 1.25], [1150, 268, .9], [900, 232, .8]].forEach(([x, y, k]) => { out += poly([[x - 5 * k, y], [x + 5 * k, y], [x + 4 * k, y - 30 * k], [x - 4 * k, y - 30 * k]], "var(--x14, #8A6A4E)") + poly([[x - 32 * k, y - 22 * k], [x, y - 112 * k], [x + 3 * k, y - 16 * k]], G2) + poly([[x + 32 * k, y - 22 * k], [x, y - 112 * k], [x + 3 * k, y - 16 * k]], G3); });
      out += poly([[960, 262], [1010, 274], [1010, 224], [960, 212]], "var(--x15, #FFF8EC)") + poly([[1010, 274], [1046, 258], [1046, 210], [1010, 224]], "var(--x16, #E7D9C4)") + poly([[952, 214], [1010, 228], [990, 176]], "var(--x5, #DC7F60)") + poly([[1010, 228], [1054, 210], [990, 176]], "var(--x4, #F0A184)");
      return sea0 + "<g transform='translate(330 0)'>" + out + "</g>";
    },
    film() {                                     // a strip of negatives lying across the corner of the table
      let s = "<g transform='rotate(-14 240 90)'><rect x='-60' y='34' width='540' height='128' rx='3' style='fill:var(--x3, #2B2F33)'/>";
      for (let i = 0; i < 27; i++) s += "<rect x='" + (-54 + i * 20) + "' y='41' width='10' height='10' rx='2' style='fill:var(--bg)'/><rect x='" + (-54 + i * 20) + "' y='145' width='10' height='10' rx='2' style='fill:var(--bg)'/>";
      for (let i = 0; i < 5; i++) { const x = -46 + i * 104; s += "<rect x='" + x + "' y='59' width='96' height='78' style='fill:var(--x4, #93A4AC)'/><path d='M" + x + " 137 V" + (112 - i % 3 * 9) + " L" + (x + 34) + " " + (92 + i % 2 * 14) + " L" + (x + 62) + " 116 L" + (x + 96) + " " + (100 - i % 2 * 12) + " V137Z' style='fill:var(--x5, #DCE4E8)'/><circle cx='" + (x + 68) + "' cy='80' r='8' style='fill:var(--x3, #2B2F33)'/>"; }
      return s + "</g>";
    },
    town() {                                     // rooftops at night: three rows in fog, small lit windows in the nearest
      const rnd = seeded(77); let out = "";
      const row = (base, h0, h1, fill, lit) => { let x = -20; while (x < 1920) { const w = 8 * Math.round(9 + rnd() * 11), h = 8 * Math.round((h0 + rnd() * (h1 - h0)) / 8), y = base - h; out += "<rect x='" + x + "' y='" + y + "' width='" + w + "' height='" + (h + 200) + "' style='fill:" + fill + "'/>";
        for (let k = 0; k * 16 < w; k++) out += "<rect x='" + (x + k * 8) + "' y='" + (y - 8 * (k + 1)) + "' width='" + Math.max(0, w - k * 16) + "' height='8' style='fill:" + fill + "'/>";
        if (lit) for (let wy = y + 24; wy < base - 8; wy += 40) for (let wx = x + 16; wx < x + w - 20; wx += 32) if (rnd() < 0.42) out += "<rect x='" + (wx - 8) + "' y='" + (wy - 8) + "' width='32' height='32' opacity='.22' style='fill:var(--accent)'/><rect x='" + wx + "' y='" + wy + "' width='16' height='16' style='fill:" + (rnd() < 0.3 ? "var(--x6, #FFE9B0)" : "var(--accent)") + "'/>";
        x += w + (rnd() < 0.25 ? 24 : 0); } };
      row(260, 60, 150, "var(--x3, #37457C)"); row(320, 60, 150, "var(--x4, #26325F)", false); row(400, 80, 190, "var(--x5, #121A38)", true);
      return "<g shape-rendering='crispEdges'>" + out + "</g>";
    },
    pixels() {                                   // hills, trees and grass out of squares of 16
      const rnd = seeded(23), B = 16; let out = ""; const R = (x, y, w, h, f) => { out += "<rect x='" + x + "' y='" + y + "' width='" + w + "' height='" + h + "' style='fill:" + f + "'/>"; };
      const hill = (amp, base, k, ph, f) => { for (let x = 0; x < 1920; x += B) { const y = B * Math.round((base - amp * Math.abs(Math.sin(x / k + ph))) / B); R(x, y, B, 400 - y, f); } };
      hill(120, 200, 260, 0.6, "var(--x4, #58B08A)"); hill(80, 250, 170, 2, "var(--x5, #3C9A5F)");
      [[200, 1], [420, 0], [1370, 1], [1580, 0], [1770, 1], [960, 0]].forEach(([x, big]) => { x = B * Math.round(x / B); const t = big ? 7 : 5, y = 272 - t * B; R(x + 2 * B, y + (t - 2) * B, B * 2, 3 * B, "var(--x6, #8A5A34)"); R(x, y, 6 * B, (t - 2) * B, "var(--x7, #1F7A48)"); R(x + B, y - B, 4 * B, B, "var(--x7, #1F7A48)"); R(x + B, y, 2 * B, B, "var(--x8, #57C274)"); });
      R(0, 272, 1920, 16, "var(--x8, #57C274)"); R(0, 288, 1920, 120, "var(--x9, #A8693A)");
      for (let i = 0; i < 70; i++) R(B * Math.floor(rnd() * 120), B * (19 + Math.floor(rnd() * 4)), B * (1 + Math.floor(rnd() * 2)), B, "var(--x10, #8A5230)");
      for (let i = 0; i < 40; i++) R(B * Math.floor(rnd() * 120), 288, B, B, "var(--x8, #57C274)");
      return "<g shape-rendering='crispEdges'>" + out + "</g>";
    },
    hills() {                                    // four sheets of cut paper, each with a white edge and a shadow on the one behind
      const paths = [["M0 150 C220 60 420 70 640 140 S1060 40 1300 110 S1720 60 1920 130 V360 H0Z", "var(--x2, #F2B84B)"], ["M0 220 C260 130 460 190 700 200 S1180 120 1420 190 S1760 210 1920 170 V360 H0Z", "var(--x3, #E9824F)"], ["M0 270 C300 210 520 260 820 250 S1300 230 1560 262 S1800 250 1920 232 V360 H0Z", "var(--x4, #4FA08B)"], ["M0 322 C340 280 640 318 960 306 S1580 300 1920 316 V360 H0Z", "var(--x5, #2C6F63)"]];
      const tree = (x, y, k) => "<g transform='translate(" + x + " " + y + ") scale(" + k + ")'><path d='M4 60 L-44 60 L-10 6 L-32 6 L4 -58 L40 6 L18 6 L52 60Z' transform='translate(4 7)' fill='rgba(74,44,23,.22)'/><path d='M4 60 L-44 60 L-10 6 L-32 6 L4 -58 L40 6 L18 6 L52 60Z' style='fill:var(--x5, #2C6F63);stroke:#FFFFFF' stroke-width='6' stroke-linejoin='round'/></g>";
      return paths.map(([d, f], i) => (i === 2 ? tree(300, 206, .9) + tree(1640, 204, 1.1) + tree(1310, 216, .75) + tree(560, 222, .7) : "") + "<path d='" + d + "' transform='translate(0 -9)' fill='rgba(74,44,23,.2)'/><path d='" + d + "' style='fill:" + f + ";stroke:#FFFFFF' stroke-width='7'/>").join("");
    },
    bricks() {                                   // a loose wall of bricks along the edge of the table
      const rnd = seeded(12), col = ["var(--accent)", "var(--accent2)", "var(--x1, #F5C400)", "var(--x3, #2F8F3E)", "var(--x2, #E9E4DA)"]; let out = "", last = -1;
      const brick = (x, y, n, f) => { const w = n * 44; let s = ""; for (let i = 0; i < n; i++) s += "<rect x='" + (x + 8 + i * 44) + "' y='" + (y - 12) + "' width='28' height='14' rx='3' style='fill:" + f + "'/><rect x='" + (x + 8 + i * 44) + "' y='" + (y - 12) + "' width='28' height='5' rx='2.5' fill='rgba(255,255,255,.35)'/>"; return s + "<rect x='" + x + "' y='" + y + "' width='" + (w - 2) + "' height='50' rx='4' style='fill:" + f + "'/><rect x='" + x + "' y='" + y + "' width='" + (w - 2) + "' height='7' rx='3' fill='rgba(255,255,255,.3)'/><rect x='" + x + "' y='" + (y + 41) + "' width='" + (w - 2) + "' height='9' rx='3' fill='rgba(0,0,0,.22)'/>"; };
      const pick = () => { let i; do { i = Math.floor(rnd() * col.length); } while (i === last); last = i; return col[i]; };
      for (let x = -44; x < 1920;) { const n = 2 + 2 * Math.floor(rnd() * 2); if (rnd() < 0.42) out += brick(x, 48, n, pick()); x += n * 44; }
      for (let x = 0; x < 1920;) { const n = 2 + 2 * Math.floor(rnd() * 2); out += brick(x, 100, n, pick()); x += n * 44; }
      return out;
    },
    cells() { return cellArt(31, 420, 400, 1, 0); },
    cells2() { return cellArt(58, 400, 380, 0, 1); },
    layers() {                                   // a product taken apart: five plates over one another, each with a line to its mark
      const plate = (y, a, b, c, h, extra) => poly([[40, y], [180, y - 62], [320, y], [180, y + 62]], a) + poly([[40, y], [180, y + 62], [180, y + 62 + h], [40, y + h]], b) + poly([[320, y], [180, y + 62], [180, y + 62 + h], [320, y + h]], c) + (extra || "");
      const lead = (y) => "<path d='M326 " + y + " H400' style='stroke:var(--muted)' stroke-width='1.5'/><circle cx='404' cy='" + y + "' r='4' style='fill:var(--accent)'/>";
      const A = "var(--x4, #5E636B)", B = "var(--x5, #3B3F45)", C = "var(--x6, #2C2F34)";
      return "<path d='M180 60 V470' style='stroke:var(--muted)' stroke-width='1.5' stroke-dasharray='5 7'/>" +
        plate(440, A, B, C, 26) + lead(446) + plate(352, "var(--x7, #4E7F6D)", "var(--x8, #335548)", "var(--x9, #274338)", 8, poly([[130, 350], [180, 328], [230, 350], [180, 372]], C)) + lead(352) + plate(270, "var(--accent)", "color-mix(in srgb, var(--accent) 70%, #000)", "color-mix(in srgb, var(--accent) 52%, #000)", 18) + lead(274) +
        plate(186, A, B, C, 8, "<ellipse cx='180' cy='186' rx='56' ry='25' style='fill:var(--x6, #2C2F34)'/><ellipse cx='180' cy='182' rx='40' ry='18' style='fill:var(--x2, #8C9097)'/>") + lead(186) + "<g opacity='.8'>" + plate(100, "var(--x2, #8C9097)", A, B, 10) + "</g>" + lead(102);
    },
    ruler() {                                    // a clock along the foot of the frame, with one mark for now
      let d = "", big = "";
      for (let i = 0; i <= 96; i++) { const x = i * 20; if (i % 8) d += "M" + x + " 78V" + (i % 4 ? 90 : 96); else big += "M" + x + " 70V104"; }
      return "<path d='M0 78H1920" + d + "' fill='none' style='stroke:var(--x1, #3A3F46)' stroke-width='1.5'/><path d='" + big + "' fill='none' style='stroke:var(--muted)' stroke-width='1.5'/><path d='M1120 40V110' style='stroke:var(--accent)' stroke-width='3'/><path d='M1108 40H1132L1120 56Z' style='fill:var(--accent)'/>";
    },
    blocks() {                                   // a white model of a city, seen from a corner; the light falls on some of the blocks
      const rnd = seeded(9); let out = "";
      const top = ["var(--x2, #EEF1F4)", "var(--accent)", "var(--accent2)"];
      for (let r = 0; r < 7; r++) for (let c = 0; c < 21; c++) {
        const x = c * 100 + (r % 2 ? 50 : 0) - 50, y = 150 + r * 38, h = 18 + Math.pow(rnd(), 2.4) * 120 * (0.6 + Math.exp(-Math.pow((x - 960) / 480, 2))), t = rnd(), k = t < 0.13 ? 1 : t < 0.34 ? 2 : 0, a = 38, b = 17, f = (p) => (k ? "color-mix(in srgb, " + top[k] + " " + p + "%, #0A0D12)" : "color-mix(in srgb, var(--x3, #B4BCC6) " + p + "%, #0A0D12)"), fade = 34 + r * 8;
        out += poly([[x - a, y], [x, y + b], [x, y + b - h], [x - a, y - h]], f(fade * 0.72)) + poly([[x + a, y], [x, y + b], [x, y + b - h], [x + a, y - h]], f(fade * 0.42)) + poly([[x - a, y - h], [x, y - b - h], [x + a, y - h], [x, y + b - h]], k ? f(fade * 1.15) : "color-mix(in srgb, var(--x2, #EEF1F4) " + (fade * 1.05).toFixed(0) + "%, #0A0D12)");
      }
      return out;
    },
  };
  function cellArt(seed, w, h, right, foot) {    // stained cells, thinning out towards the middle of the page
    const rnd = seeded(seed); let out = "";
    for (let i = 0; i < 26; i++) {
      const u = Math.pow(rnd(), 1.6), v = Math.pow(rnd(), 1.6), x = right ? w - u * w : u * w, y = foot ? h - v * h : v * h, r = 26 + rnd() * 20, o = 0.75 * Math.max(0, 1 - Math.hypot(u, v) / 1.05), a = Math.round(rnd() * 180);
      out += "<g opacity='" + o.toFixed(2) + "' transform='translate(" + x.toFixed(0) + " " + y.toFixed(0) + ") rotate(" + a + ")'><ellipse rx='" + r.toFixed(0) + "' ry='" + (r * 0.8).toFixed(0) + "' style='fill:var(--x2, #F0C6D8);stroke:var(--x3, #D58FB0)' stroke-width='2.5'/><ellipse cx='" + (r * 0.12).toFixed(0) + "' rx='" + (r * 0.36).toFixed(0) + "' ry='" + (r * 0.32).toFixed(0) + "' style='fill:var(--x4, #7A4FA3)'/></g>";
    }
    return out;
  }

  /* Drawn decorations that belong to a look; their strokes and fills are theme colours, so recolouring the theme recolours them. */
  const LOOK_ART = {
    oneline: { fit: "foot", box: "0 0 1600 260", keep: "none",
      svg: "<path d='M-20 200 C 140 200 160 90 260 110 S 330 230 420 190 S 470 60 560 80 S 640 210 700 200 C 760 190 780 120 840 130 C 920 145 880 240 960 230 S 1060 70 1150 100 S 1180 220 1270 205 S 1380 120 1450 150 S 1540 210 1620 190' fill='none' style='stroke:var(--ink)' stroke-width='3.2' stroke-linecap='round' vector-effect='non-scaling-stroke'/><ellipse cx='1150' cy='100' rx='9' ry='9' style='fill:var(--accent)'/>" },
    memphis: { fit: "full", box: "0 0 1600 900", keep: "xMidYMid slice",
      svg: "<path d='M90 140 q30 -40 60 0 t60 0 t60 0 t60 0' fill='none' style='stroke:var(--accent2)' stroke-width='12' stroke-linecap='round'/><path d='M1380 700 q30 -40 60 0 t60 0 t60 0' fill='none' style='stroke:var(--accent)' stroke-width='12' stroke-linecap='round'/>" +
        "<polygon points='1400,120 1470,230 1330,230' style='fill:var(--x2, #FFD23F);stroke:var(--ink)' stroke-width='6'/><circle cx='190' cy='760' r='58' fill='none' style='stroke:var(--x1, #5B3B8C)' stroke-width='12'/>" +
        "<g style='fill:var(--ink)'><circle cx='1180' cy='90' r='7'/><circle cx='1215' cy='90' r='7'/><circle cx='1250' cy='90' r='7'/><circle cx='1180' cy='125' r='7'/><circle cx='1215' cy='125' r='7'/><circle cx='1250' cy='125' r='7'/></g>" +
        "<rect x='330' y='790' width='120' height='34' style='fill:var(--accent);stroke:var(--ink)' stroke-width='6' transform='rotate(-14 390 807)'/>" },
    // the last eighteen
    lighttable: [{ at: "tl", w: 560, h: 250, svg: SCENE_ART.film },
      { at: "br", w: 380, h: 340, svg: "<g transform='rotate(38 200 170)'><rect x='300' y='150' width='190' height='40' rx='14' style='fill:var(--x3, #2B2F33)'/><circle cx='200' cy='170' r='112' fill='rgba(255,255,255,.55)' style='stroke:var(--x3, #2B2F33)' stroke-width='20'/><circle cx='200' cy='170' r='99' fill='none' style='stroke:var(--x2, #8C959C)' stroke-width='4'/><path d='M130 130 A82 82 0 0 1 200 88' fill='none' stroke='#FFFFFF' stroke-width='10' stroke-linecap='round'/></g>" }],
    board: [{ at: "bl", w: 520, h: 190, svg: "<g style='stroke:var(--accent2);fill:none' stroke-width='4.5' stroke-linecap='round' stroke-linejoin='round'><path d='M84 58 V128 M452 58 V128 M92 94 C200 90 340 97 444 93 M112 82 L90 94 L112 106 M424 81 L446 93 L424 105'/></g>" },
      { at: "tr", w: 300, h: 170, svg: "<g><circle cx='170' cy='86' r='19' style='fill:var(--x3, #2A2D30)'/><circle cx='165' cy='80' r='9' style='fill:var(--x2, #6E7479)'/><circle cx='232' cy='86' r='19' style='fill:var(--accent)'/><circle cx='227' cy='80' r='8' fill='rgba(255,255,255,.4)'/></g>" }],
    physical: [{ at: "floor", w: 1920, h: 150, svg: "<rect x='0' y='40' width='1920' height='110' style='fill:var(--x7, #B98A56)'/><rect x='0' y='40' width='1920' height='20' style='fill:var(--x8, #D9B07C)'/><g style='stroke:var(--x9, #9A6F40)' stroke-width='2' fill='none' opacity='.55'><path d='M0 82 C400 70 700 96 1100 82 S1700 74 1920 88'/><path d='M0 108 C300 118 800 98 1200 112 S1700 116 1920 104'/><path d='M0 132 C500 126 900 142 1920 130'/></g>" }],
    desk: [{ at: "tl", w: 560, h: 300, svg: "<path d='M-10 250 C 120 250 130 90 260 96 S 420 190 540 60' fill='none' style='stroke:var(--accent)' stroke-width='7' stroke-dasharray='20 14' stroke-linecap='round'/><circle cx='260' cy='96' r='15' style='fill:var(--card);stroke:var(--accent)' stroke-width='7'/>" },
      { at: "br", w: 360, h: 330, svg: "<g transform='rotate(-38 200 200)'><rect x='70' y='178' width='230' height='30' rx='3' style='fill:var(--x3, #F2B632)'/><rect x='70' y='188' width='230' height='10' style='fill:var(--x4, #D99A1C)'/><polygon points='300,178 346,193 300,208' style='fill:var(--x5, #F3DFC0)'/><polygon points='333,189 346,193 333,197' style='fill:var(--ink)'/><rect x='48' y='178' width='24' height='30' style='fill:var(--x6, #C9CED3)'/><rect x='26' y='178' width='24' height='30' rx='8' style='fill:var(--x7, #E58B8B)'/></g>" }],
    lidar: [{ at: "floor", w: 1920, h: 360, svg: SCENE_ART.points }],
    lowpoly: [{ at: "floor", w: 1920, h: 420, svg: SCENE_ART.island }],
    brick: [{ at: "floor", w: 1920, h: 150, svg: SCENE_ART.bricks }],
    hd2d: [{ at: "floor", w: 1920, h: 380, svg: SCENE_ART.town }],
    micro: [{ at: "tr", w: 420, h: 400, svg: SCENE_ART.cells },
      { at: "bl", w: 400, h: 380, svg: SCENE_ART.cells2 }],
    popup: [{ at: "floor", w: 1920, h: 360, svg: SCENE_ART.hills }],
    pixel: [{ at: "floor", w: 1920, h: 360, svg: SCENE_ART.pixels }],
    teardown: [{ at: "br", w: 430, h: 520, svg: SCENE_ART.layers }],
    tele: [{ at: "full", w: 1600, h: 900, svg: "<g fill='none' style='stroke:var(--ink)' stroke-width='4' opacity='.2'><rect x='70' y='60' width='1460' height='780'/><path d='M800 60 V840'/><circle cx='800' cy='450' r='120'/><rect x='70' y='240' width='220' height='420'/><rect x='1310' y='240' width='220' height='420'/><path d='M290 370 a100 100 0 0 1 0 160 M1310 370 a100 100 0 0 0 0 160'/></g><g opacity='.75'><path d='M250 730 C 380 640 420 760 540 690' fill='none' style='stroke:var(--accent)' stroke-width='9' stroke-linecap='round'/><path d='M508 676 L544 688 L526 722' fill='none' style='stroke:var(--accent)' stroke-width='9' stroke-linecap='round' stroke-linejoin='round'/><circle cx='226' cy='744' r='20' style='fill:var(--accent)'/><g fill='none' style='stroke:var(--accent2)' stroke-width='7'><circle cx='1240' cy='190' r='22'/><circle cx='1370' cy='160' r='22'/></g></g>" }],
    evidence: [{ at: "floor", w: 1920, h: 110, svg: SCENE_ART.ruler }],
    model: [{ at: "floor", w: 1920, h: 380, svg: SCENE_ART.blocks }],
  };
  function addLookArt(bg, look) {
    const list = LOOK_ART[look];
    if (!list) return;
    (Array.isArray(list) ? list : [list]).forEach((a) => {
      const full = a.at === "full", floor = a.at === "floor";
      const svg = svgEl("svg", a.at ? { viewBox: "0 0 " + a.w + " " + a.h, preserveAspectRatio: floor ? "xMidYMax slice" : full ? "xMidYMid slice" : "none", class: "look-art " + (full ? "full" : "at " + a.at), "aria-hidden": "true" }
        : { viewBox: a.box, preserveAspectRatio: a.keep, class: "look-art " + a.fit, "aria-hidden": "true" });
      if (a.at && !full) { svg.style.height = "calc(" + a.h + "px * var(--s))"; if (!floor) svg.style.width = "calc(" + a.w + "px * var(--s))"; }
      svg.innerHTML = typeof a.svg === "function" ? a.svg() : a.svg;
      bg.appendChild(svg);
    });
  }

  /* Returns the animatable layers: [{el, kind}] (see animateBackground). */
  function buildBackground(root, theme, W, H) {
    const bg = h("div", "bg");
    const B = theme.background || {};
    const kind = B.kind || "flat";
    const c = theme.color;
    const k = B.pattern != null ? B.pattern : 0.5;
    const line = c.arc || "rgba(0,0,0,0.08)";
    const layers = [];
    const add = (el, how) => {
      bg.appendChild(el);
      layers.push({ el: el, kind: how });
      return el;
    };
    if (kind === "gradient") bg.style.background = "linear-gradient(160deg," + c.bg + "," + (c.bg2 || c.accent) + ")";
    if (kind === "grid") add(h("div", "bg-grid"), "pan");
    if (kind === "paper") bg.appendChild(h("div", "bg-grain"));
    if (kind === "chalkboard") {                       // slate, the cloudy marks of earlier lessons wiped away, chalk dust, darker edges (vt-looks.css)
      bg.style.background = c.bg;
      ["bg-smudge", "bg-dust", "bg-vignette"].forEach((cls) => bg.appendChild(h("div", cls)));
    }
    if (kind === "dots") {
      const d = add(h("div", "bg-pat"), "pan");
      d.style.opacity = String(0.25 + k * 0.75);
      d.style.backgroundImage = "radial-gradient(" + line + " 22%, transparent 24%)";
      d.style.backgroundSize = "64px 64px";
    }
    if (kind === "stripes") {
      const d = add(h("div", "bg-pat"), "pan");
      d.style.opacity = String(0.25 + k * 0.75);
      d.style.backgroundImage = "repeating-linear-gradient(135deg," + line + " 0 14px, transparent 14px 56px)";
    }
    if (kind === "checks") {
      const d = add(h("div", "bg-pat"), "pan");
      d.style.opacity = String(0.25 + k * 0.75);
      d.style.backgroundImage = "conic-gradient(" + line + " 25%, transparent 0 50%, " + line + " 0 75%, transparent 0)";
      d.style.backgroundSize = "140px 140px";
    }
    if (kind === "waves") {
      const svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H, width: W, height: H, class: "bg-pat" });
      const g = svgEl("g", {});
      for (let i = 0; i < 9; i++) {
        const y = (H / 8) * i, a = 34 + (i % 3) * 14, wl = 360 + (i % 4) * 90;
        let dd = "M -" + wl + " " + y;
        for (let x = -wl; x <= W + wl * 2; x += wl) dd += " q " + wl / 4 + " -" + a + " " + wl / 2 + " 0 t " + wl / 2 + " 0";
        g.appendChild(svgEl("path", { d: dd, fill: "none", stroke: line, "stroke-width": 3 + k * 4, opacity: 0.35 + k * 0.65 }));
      }
      svg.appendChild(g);
      add(svg, "sway");
    }
    if (kind === "rings") {
      const svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H, width: W, height: H, class: "bg-pat" });
      const g = svgEl("g", { "transform-origin": W * 0.5 + "px " + H * 0.42 + "px" });
      for (let i = 1; i <= 9; i++) g.appendChild(svgEl("circle", { cx: W * 0.5, cy: H * 0.42, r: i * Math.max(W, H) * 0.075, fill: "none", stroke: line, "stroke-width": 3 + k * 3, opacity: 0.3 + k * 0.7 }));
      svg.appendChild(g);
      add(svg, "breathe");
    }
    if (kind === "mesh" || kind === "aurora") {
      const blobs = [[c.accent, 0.2, 0.15, 0.55], [c.accent2, 0.85, 0.5, 0.5], [c.bg2 || c.accent, 0.3, 0.9, 0.6]];
      if (kind === "mesh") bg.style.background = "radial-gradient(60% 45% at 20% 12%," + c.accent + "55, transparent 70%), radial-gradient(55% 40% at 88% 48%," + c.accent2 + "55, transparent 70%), radial-gradient(70% 50% at 30% 92%," + (c.bg2 || c.accent) + "55, transparent 70%)";
      else
        blobs.forEach((b) => {
          const d = add(h("div", "bg-blob"), "drift");
          const r = Math.max(W, H) * b[3];
          d.style.cssText = "width:" + r + "px;height:" + r + "px;left:" + (W * b[1] - r / 2) + "px;top:" + (H * b[2] - r / 2) + "px;background:" + b[0] + ";opacity:" + (0.25 + k * 0.45);
        });
    }
    if (B.arcs) {
      const mk = (size, x, y) => {
        const a = h("div", "bg-arc");
        a.style.cssText = "width:" + size + "px;height:" + size + "px;left:" + x + "px;top:" + y + "px";
        add(a, "spin");
      };
      mk(W * 0.9, W * 0.45, -H * 0.12);
      mk(W * 0.75, -W * 0.4, H * 0.62);
    }
    addLookArt(bg, theme.look);
    root.appendChild(bg);
    return layers;
  }

  /* An element that is simply there: every fade-in it just added to the timeline is replaced by its finished state. Long moves (camera, lips, idling)
     keep running, unmoved in time, and a moment the director chose (data "chosen") stays. Later than the scene's start it pops in at its time. */
  function settleEntrance(tl, known, at, sceneStart, holder) {
    tl.getChildren(false, true, false).forEach((tw) => {
      const from = tw.vars && tw.vars.startAt;
      if (known.has(tw) || !from || from.opacity !== 0 || tw.vars.data === "chosen" || tw.startTime() > at + 1.2) return;
      const done = {};
      Object.keys(from).forEach((k) => { if (k in tw.vars) done[k] = tw.vars[k]; });
      const targets = tw.targets();
      tw.kill();
      gsap.set(targets, done);
    });
    if (holder && at > sceneStart + 0.06) { gsap.set(holder, { visibility: "hidden" }); tl.set(holder, { visibility: "visible" }, at); }
  }

  /* Slow, loop-free motion placed on the paused timeline, so previews and renders show the same frame at the same time. */
  function animateBackground(tl, layers, theme, duration) {
    if (!theme.background || !theme.background.animated) return;
    layers.forEach((L, i) => {
      const dir = i % 2 ? -1 : 1;
      if (L.kind === "pan") tl.fromTo(L.el, { backgroundPosition: "0px 0px" }, { backgroundPosition: 180 * dir + "px 180px", duration: duration, ease: "none" }, 0);
      else if (L.kind === "sway") tl.fromTo(L.el, { x: -60 }, { x: 60, duration: duration, ease: "sine.inOut" }, 0);
      else if (L.kind === "breathe") tl.fromTo(L.el, { scale: 0.94 }, { scale: 1.1, duration: duration, ease: "sine.inOut" }, 0);
      else if (L.kind === "spin") tl.fromTo(L.el, { rotation: 0 }, { rotation: 40 * dir, duration: duration, ease: "none" }, 0);
      else if (L.kind === "drift") tl.fromTo(L.el, { x: -120 * dir, y: -80 }, { x: 140 * dir, y: 100, duration: duration, ease: "sine.inOut" }, 0);
    });
  }

  function arrange(stage, wrappers, layout, a169) {
    const n = wrappers.length;
    const mk = (items) => {
      const g = h("div", "grp");
      items.forEach((w) => g.appendChild(w));
      return g;
    };
    if (n === 0) return;
    if (layout === "grid" || layout === "side" || layout === "lower" || layout === "upper") {      // phase-2 layouts: one group, arranged by CSS
      stage.appendChild(mk(wrappers));
      return;
    }
    if (a169) {
      if (n === 1) {
        stage.classList.add("single");
        stage.appendChild(mk(wrappers));
      } else if (layout === "split") {
        const k = Math.ceil(n / 2);
        stage.appendChild(mk(wrappers.slice(0, k)));
        stage.appendChild(mk(wrappers.slice(k)));
      } else {
        stage.appendChild(mk(wrappers.slice(0, 1)));
        stage.appendChild(mk(wrappers.slice(1)));
      }
    } else if (layout === "split" && n > 1) {
      const k = Math.ceil(n / 2);
      stage.appendChild(mk(wrappers.slice(0, k)));
      stage.appendChild(mk(wrappers.slice(k)));
    } else {
      stage.appendChild(mk(wrappers));
    }
  }

  function build(data) {
    (window.VTX.worldDisposers||[]).forEach(dispose=>dispose());window.VTX.worldDisposers=[];
    D = data;
    window.VTX.lateLooks = [];                                 // corner-pin warps wait for the fonts (their corners are in pixels of the box)
    window.__guard = [];                                       // what the layout guard did or would do, scene by scene (the stick scenes add their cut props while they draw)
    window.__guardDone = false;
    const fmt = D.format;
    const W = fmt.width,
      H = fmt.height;
    const a169 = fmt.aspect === "16:9";
    const root = document.getElementById("root");
    root.innerHTML = "";
    fitQueue.length = 0;
    if (window.VTX) { window.VTX.videos = []; window.VTX.nextVideoId = 0; window.VTX.inkRanges = []; window.VTX.stickState = {}; }
    root.className = a169 ? "a169" : fmt.aspect === "1:1" ? "a916 a11" : "a916";           // a square is a short portrait: same arrangement, smaller stage
    root.style.width = W + "px";
    root.style.height = H + "px";
    root.setAttribute("data-width", W);
    root.setAttribute("data-height", H);
    root.setAttribute("data-duration", D.duration);
    applyTheme(root, D.theme, fmt);
    if (D.theme.look) { root.classList.add("look-" + D.theme.look); addLookFilters(root, D.theme.look, D.theme); }   // a style's surface (vt-looks.css)
    const bgLayers = buildBackground(root, D.theme, W, H);

    const M = MOTION[(D.theme.motion && D.theme.motion.preset) || "snappy"] || MOTION.snappy;
    if (tl) tl.kill();
    tl = gsap.timeline({ paused: true });
    animateBackground(tl, bgLayers, D.theme, D.duration);

    const scenesLayer = h("div", "layer");
    root.appendChild(scenesLayer);
    const wipe = h("div", "wipe");

    const ctxBase = {
      D,
      a169,
      currency: (D.theme.currency || "৳"),
      tilt: (D.theme.shape && D.theme.shape.card_tilt) || 0,
    };

    const flowInfo = [];
    const freeVisuals = [];
    const arrivals = new Map();                                // how each scene comes in: what stood in the scene before it leaves the same way
    const freeActors = [];
    const sceneEls = window.VTX.sceneEls = [];                 // [{sc, el, stage}], for layers that go behind the person in a scene (vt-layers.js)
    D.scenes.forEach((sc, si) => {
      const el = h("div", "scene");
      el.setAttribute("data-scene", sc.src || sc.id);          // a page of a scene answers to the scene the editor knows
      if (sc.tone) applyTone(el, D.theme, sc.tone);
      const stage = h("div", "stage " + (sc.layout || "stack"));
      if (sc.archetype) stage.setAttribute("data-arch", sc.archetype);
      if (sc.stage) {                                // a free rectangle chosen so that nothing sits on a person (vt/people.py): x, y, w, h as fractions of the frame
        const st = stage.style;
        st.left = Math.round(sc.stage[0] * W) + "px";
        st.top = Math.round(sc.stage[1] * H) + "px";
        st.width = Math.round(sc.stage[2] * W) + "px";
        st.height = Math.round(sc.stage[3] * H) + "px";
        st.right = "auto";
        st.bottom = "auto";
      }
      el.appendChild(stage);
      scenesLayer.appendChild(el);
      sceneEls.push({ sc, el, stage });
      if (sc.archetype === "reel") el.classList.add("arch-reel");          // the reel look: one design for every scene (labels match the captions)
      if (sc.backdrop && window.VTX.backdrop) window.VTX.backdrop(el, sc, tl, D);
      if (sc.story && window.VTX.story) window.VTX.story(el, sc, tl, D);          // Cartoon 2: the story engine draws the whole frame (vt-story.js)
      if (sc.story_overlay && window.VTX.story)                                      // Cartoon 1 with story-engine extras drawn on top at their words
        window.VTX.story(el, { ...sc, story: { bg: { type: "plain", color: "transparent" }, items: sc.story_overlay, push: 0, tag: "" } }, tl, D, true);
      if (sc.stick && window.VTX.stick) {
        if(sc.stick.actions.some(a=>a._timed)) freeActors.push(sc);
        else window.VTX.stick(el, sc, tl, D);
      }

      const nEl = sc.elements.length;
      const wrappers = [];
      const jobs = [];
      flowInfo.push({ stage, jobs, sc });
      sc.elements.forEach((e, i) => {
        if(e.free) { freeVisuals.push({e, sc, i}); return; }
        const b = C[e.type];
        if (!b) return;
        const ctx = Object.assign({}, ctxBase, { maxW: a169 ? (nEl > 1 ? 740 : 1500) : 940 });
        const inst = b(e, ctx);
        const w = h("div", "el el-" + e.type);
        if(e.text_style) w.classList.add("text-look-"+e.text_style);
        if(e.ink) w.style.setProperty("--letter-ink",e.ink);
        if(e.letter_spacing) w.style.letterSpacing=e.letter_spacing+"em";
        w.setAttribute("data-el", String(e._i != null ? e._i : i));
        w.appendChild(inst.el);
        if(inst.backdrop) {
          w.style.cssText="position:absolute;inset:0;max-width:none";
          el.insertBefore(w,stage);
        } else {
          if (sc.layout === "hero" && i === 0) { w.style.transform = "scale(1.18)"; w._rest = 1.18; }
          wrappers.push(w);
        }
        designCss(w, e);
        jobs.push({ inst, e, w });
      });
      arrange(stage, wrappers, sc.layout || "stack", a169);

      // scene visibility + transition
      const kind = sc.transition_in || "cut";
      const first = si === 0;
      let tdur = 0, own = null, ownTouchesPrev = false;
      if (first) tl.set(el, { opacity: 1 }, 0);
      else {
        const wipeEl = kind === "wipe" ? wipe : null;
        // The exporter's stand-in timeline keeps new tweens in a queue; asking its length puts them on the real one. Without that no cut ever seemed to move
        // the old scene, and every export faded it away under the new one, unlike the preview (App Film trial 2026-12-25).
        const moves = () => { tl.duration(); return scenesLayer.children[si - 1] ? gsap.getTweensOf(scenesLayer.children[si - 1]).length : 0; };
        const before = moves();
        own = sc.tx && window.VTX.motionTrans ? window.VTX.motionTrans(sc.tx, tl, el, scenesLayer.children[si - 1], sc.start, W, H, si, sc.id) : null;   // a shot recipe (vt-motion.js)
        ownTouchesPrev = moves() > before;
        tdur = own != null ? own : sceneIn(tl, el, kind, sc.start, W, H, wipeEl);
        arrivals.set(si, { own, tdur, kind, moves: ownTouchesPrev, seed: sc.id });
      }
      if (si > 0 && window.VTX && window.VTX.holdVideos)        // the clips of the old scene stay on screen for as long as the old scene does
        window.VTX.holdVideos(scenesLayer.children[si - 1], sc.start, own == null ? tdur : !ownTouchesPrev && own <= 0.2 ? own : Math.max(own, 0.6) + 0.02);
      // previous scene fades out while the new one comes in
      if (si > 0 && own != null) {                // the recipe animates the old scene itself: hide it only once the recipe is over (else its end state wins)
        const prev = scenesLayer.children[si - 1];
        // a cut-like recipe that leaves the old scene alone (Beat cut, Streak slide, a flash) cuts it at once: on a see-through ground (paper, a board)
        // the old scene's cards stayed under the new ones for 0.6 s (Kino Montage check 2026-12-06)
        // and one that brings the new scene in slowly over cards on the same see-through ground (a dissolve, a soft wipe): the old cards leave in the first
        // half, or a big "99" stood on the old map for half a second (tea race film 2026-12-24)
        if (!ownTouchesPrev && own > 0.2 && !prev.classList.contains("has-backdrop") && !el.classList.contains("has-backdrop"))
          tl.fromTo(prev, { opacity: 1 }, { opacity: 0, duration: own * 0.45, ease: "power1.out", immediateRender: false }, sc.start);
        tl.set(prev, { opacity: 0 }, sc.start + (!ownTouchesPrev && own <= 0.2 ? own : Math.max(own, 0.6) + 0.02));
      } else if (si > 0) {
        const prev = scenesLayer.children[si - 1];
        const od = Math.max(0.01, tdur * 0.8);
        if (kind === "wipe") tl.set(prev, { opacity: 0 }, sc.start + tdur * 0.5);
        else if (tdur === 0) tl.set(prev, { opacity: 0 }, sc.start);
        else if (!prev.classList.contains("has-backdrop") && !el.classList.contains("has-backdrop"))
          // two scenes of cards on the style's own ground (paper, a board): a crossfade showed both sets of cards on top of each other; the old
          // one leaves in the first half while the new one comes in (Kino Montage check 2026-12-06: HEAT under the comparison)
          tl.to(prev, { opacity: 0, duration: Math.max(0.01, tdur * 0.45), ease: "power1.out" }, sc.start);
        else tl.to(prev, { opacity: 0, duration: od, ease: "power1.in" }, sc.start);
      }

      jobs.forEach(({ inst, e, w }, ji) => {
        const at = Math.min(Math.max(e.at, sc.start + (first ? 0 : 0.05)), Math.max(sc.start, sc.end - 0.25));
        w._at = at;
        const customEntrance=e.entrance && e.entrance!=="auto";
        const opening = si === 0 && ji === 0 && at <= sc.start + 0.8;
        if (e.entrance === "none" || (opening && !customEntrance && e.type === "cartoon")) {
          // already in place. A cartoon opens this way too: skipping ahead in its timeline (below) would put its lips and pose cues ahead of the voice
          const known = new Set(tl.getChildren(false, true, false));
          inst.enter(tl, at, M, ctxBase, sc);
          settleEntrance(tl, known, at, sc.start, w);
        } else if (opening && !customEntrance) {
          // the very first frame is the thumbnail feeds show and the first thing a scroller sees: the opening picture is already in place at 0 s
          const sub = gsap.timeline({ paused: true });
          inst.enter(sub, 0, M, ctxBase, sc);
          const d = sub.duration();
          const lead = Math.min(0.7, d * 0.9);
          if (d > lead) tl.add(sub.tweenFromTo(lead, d, { ease: "none" }), 0);
          else { sub.progress(1); }
        } else inst.enter(tl, at, M, ctxBase, sc);
        const fx=customEntrance?(e.entrance==="none"?null:e.entrance):e.fx;
        if (fx && window.VTX.motionEnter && (customEntrance || !(si === 0 && ji === 0 && at <= sc.start + 0.8))) window.VTX.motionEnter(fx, tl, w, at, sc.id + ":" + ji);
        if (inst.hideInit) inst.hideInit.forEach((x) => x && gsap.set(x, { opacity: 0 }));
        if (typeof e.until === "number" && e.until < sc.end - 0.3) {
          // its line is over: it leaves and the picture behind gets the frame back (pacing.dwell; it used to stay until the scene ended)
          const out = Math.max(at + 0.6, e.until);
          // autoAlpha: hidden at the end of the fade, shown again when the playhead goes back. A separate set(visibility: hidden) after it was not
          // undone when HyperFrames seeks back from a later frame, so the card stayed hidden before its exit too (test_handback, 2026-11-24)
          tl.to(w, { autoAlpha: 0, scale: 0.96, duration: 0.28, ease: "power2.in" }, out);
        }
      });
      if (sc.moves && window.VTX.motionScene) window.VTX.motionScene(sc.moves, tl, el, sc, W, H);         // opening, outro, camera and rhythm moves
    });
    scenesLayer.appendChild(wipe);

    freeActors.forEach(sc=>{
      const host=h("div","scene");host.setAttribute("data-scene",sc.src||sc.id);host.style.pointerEvents="none";
      const start=Math.min(sc.start,...sc.stick.actions.filter(a=>a._timed).map(a=>a.start));
      const end=Math.min(D.duration,Math.max(sc.end,...sc.stick.actions.filter(a=>a._timed).map(a=>a.end)));
      root.appendChild(host);
      window.VTX.stick(host,{...sc,start,end,stick:{...sc.stick,t0:start,t1:end}},tl,D);
      tl.set(host,{opacity:1},start);tl.set(host,{opacity:0},end);
    });
    freeVisuals.forEach((free) => {
      const {e, sc, i} = free;
      const build = C[e.type]; if(!build) return;
      const host = h("div", "scene vt-free-visual");
      host.setAttribute("data-scene", sc.src || sc.id);
      host.style.cssText = "opacity:1;pointer-events:none";
      if(sc.tone) applyTone(host, D.theme, sc.tone);
      const position = h("div", "free-position");
      position.style.cssText = "position:absolute;left:" + ((e.x ?? .5)*100) + "%;top:" + ((e.y ?? .45)*100) + "%;width:max-content;max-width:90%";
      const shape = h("div", "free-shape");                      // what the crop and the corner-pin warp act on; invisible (no box) when neither is used
      shape.style.display = "contents";
      window.VTX.look(position, shape, e, W, H);               // size, stretch, rotation, slant, flip, tilt, pivot, opacity, blur, blend, crop, warp (vt-keyframes.js)
      const wrap = h("div", "el el-"+e.type);
      if(e.text_style) wrap.classList.add("text-look-"+e.text_style);
      if(e.ink) wrap.style.setProperty("--letter-ink",e.ink);
      if(e.letter_spacing) wrap.style.letterSpacing=e.letter_spacing+"em";
      wrap.setAttribute("data-el", String(e._i ?? i));
      designCss(wrap, e);
      wrap.style.pointerEvents = "auto";
      const inst = build(e, {...ctxBase, maxW:a169 ? 1500 : 940});
      if(inst.backdrop) {
        position.style.maxWidth="none";
        position.style.width=W+"px";
        position.style.height=H+"px";
        position.style.top=((e.y ?? .5)*100)+"%";
      }
      wrap.appendChild(inst.el); shape.appendChild(wrap); position.appendChild(shape); host.appendChild(position); root.appendChild(host);
      if(!inst.backdrop) Object.assign(free,{host,wrap});
      // one that is simply there from its scene's first word starts with the scene: the word comes 0.06 s after the cut, and the frame was blank for
      // two frames at every cut (electric or petrol film 2026-12-24)
      const at=e.entrance==="none" && e.at>sc.start && e.at-sc.start<=.1 ? sc.start : Math.max(0,e.at), end=Math.min(D.duration,e.until ?? D.duration);
      gsap.set(host,{visibility:"hidden"});
      tl.set(host,{visibility:"visible"},at + arriveWithScene(host, free, at, !!inst.backdrop));
      const known=new Set(tl.getChildren(false,true,false));
      inst.enter(tl,at,M,ctxBase,{...sc,start:at,end});
      // the very first frame is the thumbnail feeds show: a picture placed by hand (or by the director) that comes in during the first 0.8 s is already
      // in place at 0 s, as the automatic layout does it (found 2026-12-05: a free-placed icon faded in from nothing, so frame 0 was the bare background)
      const opening=(!e.entrance || e.entrance==="auto") && at<=.8 && !e.keyframes?.length;
      if(e.entrance==="none" || opening) settleEntrance(tl,known,at,at,null);
      if(e.entrance && !["auto","none"].includes(e.entrance)) window.VTX.motionEnter(e.entrance,tl,wrap,at,sc.id+":"+i);
      // the style's own move (motion.apply's fx: chalk writing, slam in, count up) as the automatic layout does it; it was never applied to a placed
      // element, so in films the director placed the style's moves were hardly seen (style films 2026-12-06)
      else if(e.fx && e.entrance!=="none" && !opening && window.VTX.motionEnter) window.VTX.motionEnter(e.fx,tl,wrap,at,sc.id+":"+i);
      if(e.keyframes?.length) window.VTX.keyframes(tl,position,e.keyframes,W,H,{x:!!(e.transform&&e.transform.flip_x),y:!!(e.transform&&e.transform.flip_y)});
      if(inst.hideInit) inst.hideInit.forEach(x=>x && gsap.set(x,{opacity:0}));
      tl.set(host,{visibility:"hidden"},end + leaveWithScene(host, free, end, !!inst.backdrop));
    });
    /** The same thing in the same place on both sides of a change of scene (a title that stays, a card kept up): it holds still, no blink. */
    function sameThing(a, b) {
      const key = (e) => JSON.stringify(e, (k, v) => ["at", "until", "_i", "at_word", "until_word", "entrance", "fx", "edited", "id"].includes(k) ? undefined : v);
      return key(a) === key(b);
    }
    function staysOver(free, next, at) {
      return freeVisuals.some((o) => o.sc === next && Math.abs(Math.max(0, o.e.at) - at) <= 0.1 && sameThing(o.e, free.e));
    }
    /** ... and one that is there from the scene's first moment without a move of its own waits until the old scene is on its way out: it stood on top of it,
        solid, from the first frame. Returns how long it waits. */
    function arriveWithScene(host, free, at, whole) {
      const {e, sc} = free, si = D.scenes.indexOf(sc), way = arrivals.get(si), prev = D.scenes[si - 1];
      if (e.entrance !== "none" || !way || !prev || Math.abs(at - sc.start) > 0.1 || !(way.tdur > 0.2)) return 0;
      if (freeVisuals.some((o) => o.sc === prev && Math.abs(Math.min(D.duration, o.e.until ?? D.duration) - sc.start) <= 0.1 && sameThing(o.e, e))) return 0;
      const wait = whole ? 0 : way.tdur * 0.25;
      tl.fromTo(host, { opacity: 0 }, { opacity: 1, duration: way.tdur * 0.4, ease: "power1.out", immediateRender: false }, at + wait);
      return wait;
    }
    /** A placed element lives on its own layer, so the change of scene did not touch it: it stood there and was gone in one frame, in every film a director
        placed (tea race film 2026-12-24). It now leaves the way its scene does. Returns how long it stays into the next scene. */
    function leaveWithScene(host, free, end, whole) {
      const sc = free.sc, si = D.scenes.indexOf(sc), way = arrivals.get(si + 1), next = D.scenes[si + 1];
      if (!way || !next || Math.abs(end - next.start) > 0.06 || !(way.tdur > 0.2)) return 0;      // it left earlier, or the change is a cut
      if (staysOver(free, next, end)) return 0;
      if (way.own != null && way.moves) {                      // the recipe moves the old scene away: the same move for this layer, with a stand-in for the new scene
        const over = h("div"), layer = h("div"), stand = h("div");
        over.appendChild(layer); layer.appendChild(host.cloneNode(false)); layer.appendChild(stand);
        window.VTX.motionTrans(next.tx, tl, stand, host, next.start, W, H, si + 1, way.seed);
        return Math.max(way.own, 0.6);
      }
      const out = way.tdur * (whole ? 1 : 0.45);               // a picture that fills the frame stays under the new one until that one is in
      tl.fromTo(host, { opacity: 1 }, { opacity: 0, duration: out, ease: "power1.out", immediateRender: false }, next.start);
      return out + 0.02;
    }
    /* what the editor's hand needs while it drags (Studio: Preview.tsx):
       natural(scene, index): how big an element that automatic layout placed would be once it is hand-placed at size 1, so taking it over keeps its size;
       look(scene, index, e): move a hand-placed element to the new position, size and turn at once, without building the whole video again. */
    window.__vtFree = {
      natural: (sceneKey, index) => {
        // A source scene can be split across pages. The selected visual may be on a later page.
        const sc = D.scenes.find((s) => (s.src || s.id) === sceneKey && (s.elements || []).some((x, k) => (x._i ?? k) === index));
        const e = sc && (sc.elements || []).find((x, k) => (x._i ?? k) === index);
        const build = e && C[e.type];
        if (!build) return null;
        const host = h("div", "scene vt-free-visual");
        host.style.cssText = "opacity:1;pointer-events:none;visibility:hidden";
        if (sc.tone) applyTone(host, D.theme, sc.tone);
        const position = h("div", "free-position");
        position.style.cssText = "position:absolute;left:50%;top:50%;width:max-content;max-width:90%";
        const wrap = h("div", "el el-" + e.type);
        const inst = build(e, { ...ctxBase, maxW: a169 ? 1500 : 940 });
        wrap.appendChild(inst.el); position.appendChild(wrap); host.appendChild(position); root.appendChild(host);
        const b = wrap.getBoundingClientRect();
        host.remove();
        return b.width ? [b.width, b.height] : null;
      },
      look: (sceneKey, index, e) => {
        const el = document.querySelector('.scene[data-scene="' + sceneKey + '"] .el[data-el="' + index + '"]');
        const shape = el && el.closest(".free-shape");
        if (!shape || (e.keyframes && e.keyframes.length)) return false;          // not hand-placed yet, or animated: the caller builds the video again
        const position = shape.parentElement;
        position.style.left = ((e.x ?? .5) * 100) + "%";
        position.style.top = ((e.y ?? .45) * 100) + "%";
        window.VTX.look(position, shape, e, W, H);
        return true;
      },
    };
    if (D.layers && D.layers.length && window.VTX.layers) window.VTX.layers(root, tl, D, W, H);
    if (D.captions_enabled !== false) buildCaptions(root, tl, D, M, a169);

    // make the timeline exactly as long as the video
    tl.set(root, { opacity: 1 }, Math.max(0, D.duration - 0.001));

    window.__timelines = window.__timelines || {};
    window.__timelines[D.comp_id || "root"] = tl;
    tl.time(0);
    clipToWindow(root, D);



  /* C11: one stretch of the video (window.__VT_WINDOW = {start, end}), so the renderer draws only the designed scenes of a long talk and the rest
     is cut straight from the recording. The page lasts end - start; the whole timeline is played through a tween from start to end, and every
     timed media element is moved by -start (trimmed at the edges), so frame t of this page is frame start + t of the whole video. */
  function clipToWindow(root, D) {
    // C11: one or more stretches of the video played back to back (window.__VT_WINDOWS = [{start, end}, ...], or window.__VT_WINDOW = {start, end}),
    // so the renderer starts once for every designed stretch of a long talk. Timed media get one copy per stretch they show in.
    const ws = (window.__VT_WINDOWS || (window.__VT_WINDOW ? [window.__VT_WINDOW] : [])).filter((w) => w && w.end > w.start);
    window.__vtClipped = null;
    if (!ws.length) return;
    const offs = []; let total = 0;
    for (const w of ws) { offs.push(total); total += w.end - w.start; }
    root.setAttribute("data-duration", String(total));
    root.querySelectorAll("[data-start]").forEach((el) => {
      if (el === root) return;
      const s0 = +el.getAttribute("data-start"), d0 = +(el.getAttribute("data-duration") || 0), m0 = +(el.getAttribute("data-media-start") || 0);
      const parts = [];
      ws.forEach((w, k) => {
        const a = Math.max(s0, w.start), b = Math.min(s0 + d0, w.end);
        if (b - a > 0.001) parts.push({ s: offs[k] + (a - w.start), d: b - a, ms: m0 + (a - s0) });
      });
      if (!parts.length) { el.remove(); return; }
      parts.forEach((part, i) => {
        const node = i === 0 ? el : el.cloneNode(true);
        node.setAttribute("data-start", String(part.s));
        node.setAttribute("data-duration", String(part.d));
        if (el.hasAttribute("data-media-start")) node.setAttribute("data-media-start", String(part.ms));
        if (i > 0) el.parentNode.insertBefore(node, el.nextSibling);
      });
    });
    try {
      const outer = gsap.timeline({ paused: true });
      ws.forEach((w, k) => outer.add(tl.tweenFromTo(w.start, w.end, { duration: w.end - w.start, ease: "none", immediateRender: false }), offs[k]));
      outer.set(root, { opacity: 1 }, Math.max(0, total - 0.001));
      window.__timelines[D.comp_id || "root"] = outer;
      window.__vtClipped = outer;                                   // the page registers window.__vt.timeline() again after the build
      outer.time(0);
    } catch (e) { console.error("clipToWindow", e && e.stack || e); }
  }

    /* ---------- no empty frame: an element that has not entered yet takes no room ----------
       Layouts reserve a slot for every element of a scene, so the first element sat in the left half for seconds while the right half stayed empty until its word was spoken.
       Here the slots are worked out for the elements that are on screen at each moment: the first one starts centred and larger, and when the next one enters the ones already
       there glide to their new places (a pair of tweens on the same seekable timeline, so frame-exact rendering still works). */
    function flowStages() {
      flowInfo.forEach(({ stage, jobs }) => {
        const items = jobs.filter(j=>!j.inst.backdrop).map((j) => ({ w: j.w, at: j.w._at })).filter((x) => x.w && x.w.isConnected && typeof x.at === "number");
        const times = Array.from(new Set(items.map((x) => Math.round(x.at * 1000) / 1000))).sort((a, b) => a - b);
        if (items.length === 1) {                                                // one element in the whole scene: let it fill its stage instead of sitting small in a big frame
          const w = items[0].w, base = w._rest || 1;          // its resting size: at 0 s an entrance may be showing its start (the Slam begins at 2.8x)
          const wide = stage.clientWidth > stage.clientHeight;
          const k = Math.min(1.6, (stage.clientHeight * 0.7) / Math.max(1, w.offsetHeight), (stage.clientWidth * (wide ? 0.5 : 0.8)) / Math.max(1, w.offsetWidth));
          if (k > 1.15) tl.set(w, { scale: base * k }, 0);
          return;
        }
        if (items.length < 2 || times.length < 2) return;                        // everything enters together: nothing to re-flow
        const groups = Array.from(stage.querySelectorAll(":scope > .grp"));
        const disp = new Map(items.map((x) => [x.w, getComputedStyle(x.w).display]));
        const gdisp = new Map(groups.map((g) => [g, getComputedStyle(g).display]));
        const here = (x, T) => x.at <= T + 1e-6;
        const setPhase = (T) => {
          items.forEach((x) => { x.w.style.display = here(x, T) ? disp.get(x.w) : "none"; });
          groups.forEach((g) => { g.style.display = Array.from(g.children).some((c) => c.style.display !== "none") ? gdisp.get(g) : "none"; });
        };
        const pos = (w) => ({ x: w.offsetLeft, y: w.offsetTop, w: w.offsetWidth, h: w.offsetHeight });
        const P = times.map((T) => {
          setPhase(T);
          const m = new Map();
          items.forEach((x) => here(x, T) && m.set(x.w, pos(x.w)));
          return m;
        });
        items.forEach((x) => { x.w.style.display = ""; });
        groups.forEach((g) => { g.style.display = ""; });
        // the starting state: only what enters first is there
        groups.forEach((g) => {
          const kids = Array.from(g.children);
          const first = kids.map((c) => items.find((x) => x.w === c)).filter(Boolean).map((x) => x.at);
          if (first.length && Math.min.apply(null, first) > times[0] + 1e-6) tl.set(g, { display: "none" }, 0);
        });
        items.forEach((x) => { if (x.at > times[0] + 1e-6) tl.set(x.w, { display: "none" }, 0); });
        times.forEach((T, j) => {
          if (j === 0) return;
          groups.forEach((g) => {
            const kids = Array.from(g.children).map((c) => items.find((x) => x.w === c)).filter(Boolean);
            if (kids.length && Math.abs(Math.min.apply(null, kids.map((x) => x.at)) - T) < 1e-3) tl.set(g, { display: gdisp.get(g) }, T);
          });
          items.forEach((x) => {
            if (Math.abs(x.at - T) < 1e-3) { tl.set(x.w, { display: disp.get(x.w) }, T); return; }
            if (x.at > T) return;
            const a = P[j - 1].get(x.w), b = P[j].get(x.w);
            if (!a || !b) return;
            const dx = a.x - b.x, dy = a.y - b.y;
            if (Math.abs(dx) + Math.abs(dy) > 2) tl.fromTo(x.w, { x: dx, y: dy }, { x: 0, y: 0, duration: 0.4, ease: "power2.out", immediateRender: false }, T);
          });
        });
        // alone on screen: larger (up to 1.7x), settling to its normal size when the next one arrives
        const alone = items.filter((x) => here(x, times[0]));
        if (alone.length === 1) {
          const w = alone[0].w, base = w._rest || 1, r = P[0].get(w);   // not gsap.getProperty at 0 s: that read the Slam's start, so the title "settled" to 2.8x
                                                                    // when the list arrived and ran off a landscape frame (Kino Montage check, 2026-12-06)
          const k = Math.min(1.7, (stage.clientHeight * 0.78) / Math.max(1, r.h), (stage.clientWidth * 0.5) / Math.max(1, r.w));
          if (k > 1.15) {
            tl.set(w, { scale: base * k }, 0);
            tl.to(w, { scale: base, duration: 0.4, ease: "power2.out" }, times[1]);
          }
        }
      });
    }

    /* ---------- placed and automatic together ----------
       An element placed by the director stands on its own layer, so the automatic layout did not know about it and centred the others right under it. When a placed element
       covers one of them, the automatic group moves to the largest room beside it: above, below, left or right. What is placed never moves, a scene without such a collision
       keeps its layout, and a scene the person edited is left alone. */
    function clearPlaced() {
      const keep = tl.time();
      let moved = false;
      flowInfo.forEach(({ stage, jobs, sc }) => {
        const own = jobs.filter((j) => !j.inst.backdrop && j.w.isConnected);
        const placed = freeVisuals.filter((f) => f.sc === sc && f.host && f.e._placed);
        if (sc.edited || !own.length || !placed.length) return;
        const scene = stage.closest(".scene");
        tl.time(Math.max(sc.start, sc.end - 0.05));
        const boxes = own.map((j) => ({ ...boxOf(j.w, scene), at: j.e.at, until: j.e.until ?? sc.end }));
        const hits = placed.map((f) => {
          const end = Math.min(sc.end, f.e.until ?? sc.end);
          tl.time(Math.max(f.e.at, end - 0.05));                                  // where it stands once it has arrived
          return { ...boxOf(f.wrap, scene), at: f.e.at, until: end };
        }).filter((p) => p.w && p.h && boxes.some((b) => {
          const over = Math.max(0, Math.min(b.x + b.w, p.x + p.w) - Math.max(b.x, p.x)) * Math.max(0, Math.min(b.y + b.h, p.y + p.h) - Math.max(b.y, p.y));
          return p.at < b.until && p.until > b.at && over > 0.05 * Math.max(1, Math.min(b.w * b.h, p.w * p.h));
        }));
        if (!hits.length) return;
        const r = boxOf(stage, scene), gap = 0.02 * H;
        const x0 = Math.min(...hits.map((p) => p.x)) - gap, x1 = Math.max(...hits.map((p) => p.x + p.w)) + gap, y0 = Math.min(...hits.map((p) => p.y)) - gap, y1 = Math.max(...hits.map((p) => p.y + p.h)) + gap;
        const rooms = [{ x: r.x, y: r.y, w: r.w, h: y0 - r.y }, { x: r.x, y: y1, w: r.w, h: r.y + r.h - y1 }, { x: r.x, y: r.y, w: x0 - r.x, h: r.h }, { x: x1, y: r.y, w: r.x + r.w - x1, h: r.h }]
          .map((q) => ({ x: q.x, y: q.y, w: Math.min(q.w, r.w), h: Math.min(q.h, r.h) })).filter((q) => q.w > 0.3 * W && q.h > 0.12 * H);
        if (!rooms.length) return;                                                // no room worth using: the facts tell the director
        const best = rooms.reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a));
        Object.assign(stage.style, { left: Math.round(best.x) + "px", top: Math.round(best.y) + "px", width: Math.round(best.w) + "px", height: Math.round(best.h) + "px", right: "auto", bottom: "auto" });
        moved = true;
      });
      tl.time(keep);
      if (moved) { runFit(); shrinkStages(); }
    }

    let flowed = false;
    const finish = () => { runFit(); shrinkStages(); if (!flowed) clearPlaced(); if (!flowed) { flowed = true; const cur = tl.time(); tl.time(0); flowStages(); tl.time(cur); } guardLayout(scenesLayer, W, H, tl, D); (window.VTX.lateLooks || []).forEach((f) => f()); };
    runFit();
    shrinkStages();
    if (document.fonts && document.fonts.status === "loaded") finish();
    else if (document.fonts && document.fonts.ready) document.fonts.ready.then(finish);
    else finish();
    return tl;
  }

  /* ---------- layout guard: what a careful editor checks on every frame before it ships ----------
     Measured on the laid-out page (offset geometry, so the entrance animations do not disturb it), per scene:
     1. cut off: an element more than 12 % outside the frame is shrunk to fit; an optional one (tag, sticker, icon) that would still
        be cut is dropped rather than shown half;
     2. overlap: two elements whose boxes overlap by more than 18 % of the smaller one (intersection over the smaller area): the one
        of lower rank goes (title > number card > keyword > quote > picture > tag);
     3. too small to read: a text element whose letters are under 26 px on the 1080-wide frame is dropped.
     Every decision is kept in window.__guard for the QA scripts and the call log (Details, Problems).
     A dropped element gets the class vt-gone (display none !important) and a shrunk one the CSS scale property: the timeline writes display when an element arrives and transform on every frame,
     which used to undo an inline display:none and a scale appended to transform.
     A scene an AI directed (scene.directed, set by the composer) is only measured: nothing is shrunk, hidden or dropped. The same findings are kept in
     window.__guard as "would-shrink", "would-drop" or "left", and frame-facts.mjs tells the director, who fixes its own plan (plan decision 1). */
  const RANK = { title: 9, value_card: 8, big_number: 8, stat_row: 8, price_tag: 8, bar_chart: 8, keyword: 7, question: 7, quote: 6, list: 6, sticker: 4, icon: 4, tag: 2 };
  const OPTIONAL = new Set(["tag", "sticker", "icon"]);
  function boxOf(node, upTo) {                     // the box as it is on screen (after re-flowing and entrances), in frame pixels
    const r = node.getBoundingClientRect(), f = upTo.getBoundingClientRect(), k = f.width ? upTo.offsetWidth / f.width : 1;
    const sc = parseFloat(getComputedStyle(node).getPropertyValue("--s")) || 1;
    return { x: (r.left - f.left) * k, y: (r.top - f.top) * k, w: r.width * k, h: r.height * k, s: sc };
  }
  /* Layout's job, before anything is judged, across the frame: what a group holds can be wider than the stage (a long word cannot wrap; a grid column grows to hold its widest
     item). The group is scaled down together, about the middle of what it holds, and moved back inside the stage. Nothing is hidden or dropped. The CSS scale and translate properties
     are used because the timeline rewrites transform and display on every frame, but not these. Measured on the scene's last frame, when everything has arrived. (Up and down is
     shrinkStages' job: it scales the whole stage.) */
  function fitGroups(stage) {
    const room = stage.getBoundingClientRect();
    if (!room.width) return;
    const alone = stage.querySelectorAll(":scope > .grp").length === 1;
    stage.querySelectorAll(":scope > .grp").forEach((g) => {
      ["scale", "translate", "transform-origin"].forEach((p) => g.style.removeProperty(p));
      const rs = Array.from(g.children).filter((c) => getComputedStyle(c).display !== "none").map((c) => {
        const r = c.getBoundingClientRect(), inner = c.firstElementChild, ir = inner ? inner.getBoundingClientRect() : r;     // what an element holds can reach past its own box
        return { left: Math.min(r.left, ir.left), top: Math.min(r.top, ir.top), right: Math.max(r.right, ir.left + (inner ? inner.scrollWidth : 0)), bottom: Math.max(r.bottom, ir.bottom) };
      }).filter((r) => r.right > r.left && r.bottom > r.top);
      if (!rs.length) return;
      const L = Math.min(...rs.map((r) => r.left)), R = Math.max(...rs.map((r) => r.right)), T = Math.min(...rs.map((r) => r.top)), B = Math.max(...rs.map((r) => r.bottom));
      const gr = g.getBoundingClientRect();
      if (L >= room.left - 2 && R <= room.right + 2) return;                                                               // it fits the stage (a group may reach into its neighbour's empty room)
      const k = Math.max(0.45, Math.min(1, room.width / (R - L)));                                                         // not below 45 %: smaller is not a fit, it is unreadable (the facts tell the director)
      const cx = (L + R) / 2, cy = (T + B) / 2;
      const dx = alone ? Math.max(0, room.left - (cx - (cx - L) * k)) - Math.max(0, cx + (R - cx) * k - room.right) : 0;          // a group with neighbours only shrinks: moving it could put it on one
      g.style.transformOrigin = (cx - gr.left).toFixed(1) + "px " + (cy - gr.top).toFixed(1) + "px";
      g.style.scale = k.toFixed(4);
      g.style.translate = dx.toFixed(1) + "px 0px";
    });
  }
  function guardLayout(layer, W, H, tl, D) {
    const log = (window.__guard = window.__guard || []);
    const keep = tl ? tl.time() : 0;
    Array.from(layer.querySelectorAll(":scope > .scene")).forEach((scene, si) => {
      const sd = D && D.scenes[si];
      if(sd && sd.edited) return;
      /* A scene an AI directed (sd.directed) keeps everything the director put on it: nothing is shrunk, hidden or dropped. What the guard WOULD have done is recorded
         ("would-shrink", "would-drop", "left") so the facts can tell the director, which fixes it itself (plan decision 1). Plans made by the rules keep the guard. */
      const directed = !!(sd && sd.directed), id = scene.dataset.scene;
      const said = (it, rule, fix, more) => { if (log.filter((g) => g.scene === id).length < 24) log.push({ scene: id, el: it.w.getAttribute("data-el"), type: it.type, rule, fix, ...(directed ? { directed: true } : {}), ...(more || {}) }); };
      if (tl && sd) tl.time(Math.max(sd.start, sd.end - 0.05));          // the scene's last frame: everything has entered and moved to its place
      scene.querySelectorAll(".stage").forEach(fitGroups);                // layout's job first (directed or not): fit by scaling together
      const els = Array.from(scene.querySelectorAll(".stage .el")).filter((w) => w.style.display !== "none" && !w.classList.contains("vt-gone"));
      const items = els.map((w) => ({ w, type: (/el-(\w+)/.exec(w.className) || [])[1] || "", b: boxOf(w, scene) }));
      items.forEach((it) => {
        const { x, y, w, h } = it.b;
        if (!w || !h) return;
        const outside = (Math.max(0, -x) + Math.max(0, x + w - W)) / w + (Math.max(0, -y) + Math.max(0, y + h - H)) / h;
        if (outside > 0.12) {
          const k = Math.min(W / w, H / h) * 0.92;
          if (k < 1 && k > 0.55) {
            if (directed) said(it, "cut-off", "would-shrink");
            else { it.w.style.scale = k.toFixed(3); said(it, "cut-off", "shrunk"); }       // the CSS scale property: the timeline rewrites `transform` on every frame and would undo a scale put there
          } else if (OPTIONAL.has(it.type)) {
            if (directed) said(it, "cut-off", "would-drop");
            else { it.w.classList.add("vt-gone"); it.gone = true; said(it, "cut-off", "dropped"); }
          } else if (directed) said(it, "cut-off", "left");
        }
        const fs = Array.from(it.w.querySelectorAll("*")).filter((n) => n.childNodes.length && Array.from(n.childNodes).some((c) => c.nodeType === 3 && c.nodeValue.trim())).map((n) => parseFloat(getComputedStyle(n).fontSize) || 99);
        if (it.type === "tag" && fs.length && Math.max(...fs) * (it.b.s || 1) < 26) {          // only text-only labels: a sticker is its picture, a diagram keeps its small print
          if (directed) said(it, "too-small", "would-drop");
          else { it.w.classList.add("vt-gone"); it.gone = true; said(it, "too-small", "dropped"); }
        }
      });
      for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
        const a = items[i], b = items[j];
        if (a.gone || b.gone) continue;
        const ix = Math.max(0, Math.min(a.b.x + a.b.w, b.b.x + b.b.w) - Math.max(a.b.x, b.b.x));
        const iy = Math.max(0, Math.min(a.b.y + a.b.h, b.b.y + b.b.h) - Math.max(a.b.y, b.b.y));
        const small = Math.max(1, Math.min(a.b.w * a.b.h, b.b.w * b.b.h));
        if ((ix * iy) / small > 0.18) {
          const lose = (RANK[a.type] || 5) >= (RANK[b.type] || 5) ? b : a, win = lose === a ? b : a;
          if (directed) said(lose, "overlap", "would-drop", { with: win.w.getAttribute("data-el") });
          else { lose.w.classList.add("vt-gone"); lose.gone = true; said(lose, "overlap", "dropped", { with: win.w.getAttribute("data-el") }); }
        }
      }
    });
    if (tl) tl.time(keep);
    window.__guardDone = true;
  }

  function buildCaptions(root, tl, data, M, a169) {
    const theme = data.theme;
    const style = (theme.caption && theme.caption.style) || "box";
    const reveal = (theme.caption && theme.caption.reveal) || "line";
    const onDark = (c) => { const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c || ""); if (!m) return false; const [r, g, b] = m.slice(1).map((v) => { const x = parseInt(v, 16) / 255; return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.13; };
    // the word being said, on the dark plate of these captions: the first of the theme's colours that can be read there (a film style has no highlight box: "transparent" made the word vanish)
    const popInk = theme.color ? [theme.color.highlight_bg, theme.color.highlight_ink, theme.color.accent, "#ffd400"].find(onDark) : "#ffd400";
    const layer = h("div", "cap-layer");
    const wrap = h("div", "cap-wrap");
    layer.appendChild(wrap);
    root.appendChild(layer);
    if ((style === "underline" || style === "none") && window.VTX && window.VTX.inkRanges) {
      const base = (theme.color && theme.color.caption_ink) || "#111";
      window.VTX.inkRanges.forEach((r) => {
        tl.set(layer, { "--cap-ink": r.ink === "light" ? "#ffffff" : "#111111" }, r.t0);
        tl.set(layer, { "--cap-ink": base }, r.t1);
      });
    }
    data.captions.forEach((c) => {
      if (c.hidden) return;                                  // the scene says these words itself
      const box = h("div", "cap cap-" + style);
      if (c.y != null) box.style.bottom = Math.round(data.format.height * (1 - c.y) - parseFloat(getComputedStyle(layer).bottom)) + "px";   // this scene's director chose the height
      const inner = h("div", "cap-inner");
      box.appendChild(inner);
      const spans = c.words.map((w) => {
        const s = h("span", "w" + (w.hl ? " hl" : ""));
        let pill = null;
        if (w.hl) {
          pill = h("span", "pill");
          s.appendChild(pill);
        }
        s.appendChild(rich(w.text));
        inner.appendChild(s);
        inner.appendChild(document.createTextNode(" "));
        return { s, pill, w };
      });
      wrap.appendChild(box);
      tl.fromTo(box, { opacity: 0, y: 24, scale: 0.94 }, { opacity: 1, y: 0, scale: 1, duration: 0.18, ease: "power2.out" }, c.start);
      tl.set(box, { opacity: 0 }, Math.max(c.start + 0.2, c.end));
      spans.forEach(({ s, pill, w }) => {
        if (reveal === "words" && (style === "box" || style === "pill")) {      // the box fits the words said so far, never an empty box waiting for the rest of the line
          const shown = getComputedStyle(s).display;
          gsap.set(s, { display: "none" });
          tl.set(s, { display: shown }, Math.max(c.start, w.start));
        }
        if (reveal === "words") tl.fromTo(s, { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.12, ease: "power2.out" }, Math.max(c.start, w.start));
        if (style === "pop" || style === "word" || style === "keyword") {      // the word being said lights up and bounces, then settles back (keyword: only the key word grows)
          const t0 = Math.max(c.start, w.start - 0.02);
          tl.fromTo(s, { color: "#ffffff", scale: 1 }, { color: popInk, scale: style === "word" ? 1.22 : 1.14, duration: 0.08, ease: "power2.out" }, t0);
          tl.to(s, { color: w.hl ? popInk : "#ffffff", scale: 1, duration: 0.1, ease: "power1.out" }, Math.max(t0 + 0.09, w.end));
        }
        if (pill && style !== "pop" && style !== "word" && style !== "keyword") {
          tl.fromTo(pill, { opacity: 0, scale: 0.2 }, { opacity: 1, scale: 1, duration: 0.2, ease: "back.out(2.4)" }, Math.max(c.start, w.start - 0.06));
          tl.fromTo(s, { scale: 1 }, { scale: 1.06, duration: 0.12, yoyo: true, repeat: 1, ease: "power1.inOut" }, Math.max(c.start, w.start));
        }
      });
    });
  }

  /* ---------- preview API (Studio) ---------- */
  /* In the editor only (the page is a frame there; an export never comes through here): scenes and captions that are not on screen are left out of the
     browser's drawing work. They are at opacity 0, but the browser still sorted every one of them into drawing layers for every step of the playhead:
     33 ms a frame in a 4-minute film (2026-12-23). What the timeline wrote on the element decides, so a transition keeps both its scenes. */
  let timed = { of: null, nodes: [] };
  function leaveOut() {
    if (window.parent === window) return;
    if (timed.of !== tl) timed = { of: tl, nodes: Array.from(document.querySelectorAll("#root > .scene, #root > .layer > .scene, #root .cap")).map((n) => ({ n, placed: n.classList.contains("vt-free-visual"), away: false })) };
    for (const x of timed.nodes) {
      const s = x.n.style, away = x.placed ? s.visibility === "hidden" : !(+s.opacity > 0);         // the timeline shows a placed element by visibility, a scene and a caption by opacity
      if (away === x.away) continue;
      x.away = away;
      x.n.classList.toggle("vt-away", away);
      x.n.toggleAttribute("data-hf-clip-hidden", away);                                              // with visibility: the mark HyperFrames' canvas skips; it searched the whole film ten times a second
      if (!x.placed) s.visibility = away ? "hidden" : "";
    }
  }
  function seek(t) {
    if (!tl) return;
    tl.time(Math.max(0, Math.min(D.duration, t)));
    leaveOut();
    if (window.VTX.syncVideos) window.VTX.syncVideos(tl.time());
  }
  function tick() {
    if (!state.playing) return;
    const t = state.from + (performance.now() - state.t0) / 1000;
    if (t >= D.duration) {
      seek(D.duration);
      state.playing = false;
      window.parent.postMessage({ vt: "ended" }, "*");
      return;
    }
    seek(t);
    window.parent.postMessage({ vt: "time", t }, "*");
    state.raf = requestAnimationFrame(tick);
  }
  function play(from) {
    state.from = from != null ? from : tl ? tl.time() : 0;
    state.t0 = performance.now();
    state.playing = true;
    cancelAnimationFrame(state.raf);
    state.raf = requestAnimationFrame(tick);
  }
  function pause() {
    state.playing = false;
    cancelAnimationFrame(state.raf);
  }
  window.addEventListener("message", (ev) => {
    const m = ev.data;
    if (!m || !m.vt) return;
    if (m.vt === "seek") {
      pause();
      seek(m.t);
    } else if (m.vt === "play") play(m.t);
    else if (m.vt === "pause") pause();
    else if (m.vt === "pick") {
      // the Studio asks "what is at this point?" (frame coordinates): the visible element and scene under it
      const hit = (document.elementsFromPoint(m.x, m.y) || []).find((n) => {
        const sc = n.closest && n.closest(".scene");
        return sc && parseFloat(getComputedStyle(sc).opacity) > 0.4;
      });
      const sc = hit && hit.closest(".scene");
      const el = hit && hit.closest(".el");
      window.parent.postMessage({ vt: "picked", scene: sc ? sc.getAttribute("data-scene") : null, index: el ? parseInt(el.getAttribute("data-el"), 10) : null }, "*");
    } else if (m.vt === "look") {                                                    // a hand is dragging a hand-placed element: only that element is updated
      const ok = !!(window.__vtFree && window.__vtFree.look(m.scene, m.index, m.el || {}));
      window.parent.postMessage({ vt: "looked", ok, scene: m.scene, index: m.index }, "*");
    } else if (m.vt === "rect") {
      const el = document.querySelector('.scene[data-scene="' + m.scene + '"] .el[data-el="' + m.index + '"]');     // any page of the scene
      const b = el && el.getBoundingClientRect();
      let size = null, quad = null, free = false;
      if (el && b && b.width) {
        size = [el.offsetWidth, el.offsetHeight];                                   // its own size before any transform (what the corner pins are fractions of)
        const shape = el.closest(".free-shape");
        free = !!shape;
        if (shape) {                                                                // a hand-placed element: where its four corners really are, with rotation, tilt, slant and corner pin in
          const host = shape.style.display === "contents" ? shape.parentElement : shape;
          quad = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => {
            const k = document.createElement("i");
            k.style.cssText = "position:absolute;width:0;height:0;pointer-events:none;left:" + x * 100 + "%;top:" + y * 100 + "%";
            host.appendChild(k);
            const r = k.getBoundingClientRect();
            k.remove();
            return [r.left, r.top];
          });
        }
      }
      const natural = el && !free && window.__vtFree ? window.__vtFree.natural(m.scene, m.index) : null;      // for an element layout placed: its size once hand-placed at size 1
      window.parent.postMessage({ vt: "rect", scene: m.scene, index: m.index, box: b && b.width ? [b.left, b.top, b.width, b.height] : null, size, quad, free, natural, frame: [innerWidth, innerHeight] }, "*");
    } else if (m.vt === "data") {
      const t = tl ? tl.time() : 0;
      build(m.data);
      seek(t);
    }
  });

  window.__vt = { build, seek, play, pause, timeline: () => window.__vtClipped || tl, get duration() { return D ? D.duration : 0; }, get time() { return tl ? tl.time() : 0; } };

  function boot() {
    if (window.__VT__) {
      build(window.__VT__);
      const q = new URLSearchParams(location.search);
      if (q.has("t")) seek(parseFloat(q.get("t")));
      window.parent !== window && window.parent.postMessage({ vt: "ready", duration: D.duration }, "*");
    }
  }
  // The page starts the build explicitly (window.VTX.start()) after every runtime script has loaded: a renderer may run scripts when the
  // document is already "ready", and building earlier would skip the components the extension scripts add.
  // Every font face is loaded before the build: text is fitted once, with the real fonts. Building first and fitting again when the fonts arrive
  // ended differently depending on how fast they loaded (a different text size in one render than in another).
  const fontsThenBoot = () => {
    const faces = document.fonts ? [...document.fonts] : [];
    if (!faces.length || document.fonts.status === "loaded" && faces.every((f) => f.status === "loaded")) return boot();
    Promise.all(faces.map((f) => f.load().catch(() => null))).then(boot, boot);
  };
  window.VTX.start = () => {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fontsThenBoot);
    else fontsThenBoot();
  };
})();

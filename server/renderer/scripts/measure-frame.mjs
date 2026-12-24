// Pure DOM measurements, shared by the production probe and software-browser fixtures.
// This function must remain self-contained: Puppeteer serializes it into the page.
export function measureFrame(at, noRoom = {}, acceptance = false) {
window.__vt.seek(at);
const shown = (n) => {
  for (let e = n; e && e.nodeType === 1; e = e.parentElement) {
    const s = getComputedStyle(e);
    if (s.display === "none" || s.visibility === "hidden" || parseFloat(s.opacity) < 0.3) return false;
  }
  const r = n.getBoundingClientRect();
  return r.width > 1 && r.height > 1;
};
const area = (r) => Math.max(0, r.right - r.left) * Math.max(0, r.bottom - r.top);
const both = (a, b) => ({ left: Math.max(a.left, b.left), right: Math.min(a.right, b.right), top: Math.max(a.top, b.top), bottom: Math.min(a.bottom, b.bottom) });
const part = (a, b) => (area(a) && a.right > b.left && b.right > a.left && a.bottom > b.top && b.bottom > a.top ? area(both(a, b)) / area(a) : 0);
const W = innerWidth, H = innerHeight, facts = [];
const coveredFaces = [];
const unionArea = boxes => {
  // Slice the clipped rectangles at their left and right edges. Merge
  // vertical intervals in each slice so shared coverage is counted once.
  const edges = [...new Set(boxes.flatMap(box => [box.left, box.right]))].sort((a, b) => a - b);
  let total = 0;
  for (let i = 1; i < edges.length; i++) {
    const left = edges[i - 1], right = edges[i];
    const column = boxes.filter(box => box.left < right && box.right > left).sort((a, b) => a.top - b.top);
    let bottom = -Infinity;
    for (const box of column) {
      total += (right - left) * Math.max(0, box.bottom - Math.max(bottom, box.top));
      bottom = Math.max(bottom, box.bottom);
    }
  }
  return total;
};
const faces = [...document.querySelectorAll(".cn-actor")].filter(shown).map((b) => {   // the drawing is 300 by 520: the head is the middle of its top third
  const r = (b.querySelector("svg") || b).getBoundingClientRect();
  return { name: b.getAttribute("data-name") || "a character", body: { left: r.left + r.width * 0.2, right: r.right - r.width * 0.2, top: r.top + r.height * 0.33, bottom: r.bottom }, box: { left: r.left + r.width * 0.25, right: r.right - r.width * 0.25, top: r.top + r.height * 0.05, bottom: r.top + r.height * 0.33 } };
});
for (const face of document.querySelectorAll("[data-face]")) {
  if (!shown(face)) continue;
  const person = face.closest("[data-person], .stk-ch");
  if (!person) continue;
  faces.push({name:person.dataset.name || "a character",box:face.getBoundingClientRect(),body:person.getBoundingClientRect(),owner:person});
}
// Face rectangles measured in source pixels must follow the image's actual
// object-fit crop and focal position, rather than stretching with its box.
for (const image of document.querySelectorAll("img[data-faces], video[data-faces]")) {
  if (!shown(image)) continue;
  let detected;
  try { detected = JSON.parse(image.dataset.faces); } catch { continue; }
  const r=image.getBoundingClientRect(),s=getComputedStyle(image);
  const sw=image.naturalWidth || image.videoWidth || Number(image.dataset.sourceWidth),sh=image.naturalHeight || image.videoHeight || Number(image.dataset.sourceHeight);
  if (!sw || !sh) continue;
  const k=s.objectFit === "contain" ? Math.min(r.width/sw,r.height/sh) : s.objectFit === "cover" ? Math.max(r.width/sw,r.height/sh) : null;
  const dw=k ? sw*k : r.width,dh=k ? sh*k : r.height;
  const pos=s.objectPosition.split(/\s+/).map(n=>parseFloat(n)/100);
  const left=r.left+(r.width-dw)*(pos[0]??.5),top=r.top+(r.height-dh)*(pos[1]??.5);
  for (const [x,y,w,h] of detected) {
    const box=both({left:left+x*dw,top:top+y*dh,right:left+(x+w)*dw,bottom:top+(y+h)*dh},r);
    if(area(box)>1) faces.push({name:image.dataset.personName || "a person",box,body:box,owner:image});
  }
}
const els = [...document.querySelectorAll(".el[data-el]")].filter((e) => shown(e) && !e.classList.contains("el-cartoon") && !e.classList.contains("el-story"))
  .map((e) => ({ node:e,label: `element ${e.getAttribute("data-el")} (${(/el-(\w+)/.exec(e.className) || [])[1] || "visual"})`, box: e.getBoundingClientRect() }));
for(const item of document.querySelectorAll("[data-story-type]")) {
  if(!shown(item) || ["person","group","particles","overlay"].includes(item.dataset.storyType)) continue;   // overlay: a tint over the whole scene, on purpose over everything
  els.push({node:item,label:`story item (${item.dataset.storyType})`,box:item.getBoundingClientRect()});
}
const caps = [...document.querySelectorAll(".cap")].filter(shown).map((e) => ({node:e,label: "the caption", box: (e.querySelector(".cap-inner") || e).getBoundingClientRect() }));
for (const f of faces) {
  const overlaps = [], labels = [];
  for (const e of [...els, ...caps]) {
    if(f.owner && e.node?.contains(f.owner)) continue; // the person's own container is not an overlay
    if(f.owner && e.node?.dataset.storyType && (f.owner.compareDocumentPosition(e.node)&Node.DOCUMENT_POSITION_PRECEDING)) continue; // scenery painted before the character
    const covered = part(f.box, e.box);
    if (acceptance && covered > 0) {
      overlaps.push(both(f.box, e.box));
      labels.push(e.label);
    }
    if (covered > 0.1) facts.push(`${e.label} covers ${Math.round(covered * 100)}% of ${f.name}'s face.`);
    const hidden = part(f.body, e.box);
    if (hidden > 0.08) facts.push(`${e.label} covers ${Math.round(hidden * 100)}% of ${f.name}'s body.`);
  }
  if (overlaps.length) {
    const percent = 100 * unionArea(overlaps) / area(f.box);
    if (percent > 10) coveredFaces.push({ face: f.name, by: labels.join(" + "), percent });
  }
}
if (faces.length && !facts.length) facts.push("Nothing covers any character.");
for (const e of els) {
  const r = e.box, kept = area(both(r, { left: 0, top: 0, right: W, bottom: H })) / (area(r) || 1);
  if (kept < 0.9) facts.push(`${e.label} is ${Math.round((1 - kept) * 100)}% outside the frame.`);
  for (const c of caps) if (part(c.box, r) > 0.1) facts.push(`${e.label} overlaps the caption.`);
}
for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
  const small = area(els[i].box) < area(els[j].box) ? [els[i], els[j]] : [els[j], els[i]];
  const o = part(small[0].box, small[1].box);
  if (o > 0.2) facts.push(`${small[1].label} covers ${Math.round(o * 100)}% of ${small[0].label}.`);
}
// Things that touch or run into each other by a little: no large part is covered, but it looks like a mistake (words pressed against the frame round an
// answer, film test 2026-12-24). Measured on what is drawn: letters without the air above and below them, pictures, and boxes with a fill or a line.
const inkBox = (el) => {
  let box = null;
  const take = (r, trim = 0) => { if (r.width > 1 && r.height > 1) { const q = { left: r.left, right: r.right, top: r.top + r.height * trim, bottom: r.bottom - r.height * trim }; box = box ? { left: Math.min(box.left, q.left), right: Math.max(box.right, q.right), top: Math.min(box.top, q.top), bottom: Math.max(box.bottom, q.bottom) } : q; } };
  const visit = (n) => {
    if (n.nodeType === 3) { if (n.textContent.trim()) { const g = document.createRange(); g.selectNodeContents(n); for (const r of g.getClientRects()) take(r, 0.18); } return; }
    if (n.nodeType !== 1) return;
    const s = getComputedStyle(n);
    if (s.display === "none" || s.visibility === "hidden" || parseFloat(s.opacity) < 0.3) return;
    const fill = rgbaOf(s.backgroundColor), line = parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== "none";
    if (/^(svg|img|video|canvas)$/i.test(n.tagName) || line || (fill && (fill.length < 4 || fill[3] > 0.3)) || s.backgroundImage.startsWith("url")) take(n.getBoundingClientRect());
    if (!/^(svg|img|video|canvas)$/i.test(n.tagName)) n.childNodes.forEach(visit);
  };
  visit(el);
  return box;
};
function rgbaOf(value) { const m = value.match(/^rgba?\(([^)]+)\)/); return m ? m[1].split(/[,\s/]+/).map(Number) : null; }
const loose = els.filter((e) => !e.node.dataset.storyType && !/\((media|arrow)/.test(e.label)).map((e) => ({ ...e, ink: inkBox(e.node) })).filter((e) => e.ink);     // a label on a picture and an arrow to a thing belong there
for (let i = 0; i < loose.length; i++) for (let j = i + 1; j < loose.length; j++) {
  const a = loose[i], b = loose[j];
  if (facts.some((f) => f.includes(a.label) && f.includes(b.label))) continue;
  const across = Math.max(a.ink.left, b.ink.left) - Math.min(a.ink.right, b.ink.right), down = Math.max(a.ink.top, b.ink.top) - Math.min(a.ink.bottom, b.ink.bottom), near = Math.min(W, H) * 0.01;
  if (Math.max(across, down) < near && Math.min(across, down) < -near) facts.push(Math.max(across, down) < -near / 2 ? `${a.label} runs into ${b.label}: move one of them or make it smaller.` : `${a.label} touches ${b.label}: leave some space between them.`);
}
// What the layout guard would have done to a scene an AI directed. It did nothing: the director is told instead. Measured on the scene's last frame, when everything has arrived.
// A finding the measurements above already say (an element outside the frame, one covering another) is not said twice.
const here = [...document.querySelectorAll(".scene")].find(shown), sceneId = here ? here.dataset.scene : "";
const add = (text) => { if (!facts.includes(text)) facts.push(text); };
// Report readable text size after transforms, simple solid-background contrast,
// platform controls and partial opacity. Unknown image backgrounds are not
// assigned an invented contrast ratio.
const rgba = value => { const m=value.match(/^rgba?\(([^)]+)\)/);return m ? m[1].split(/[,\s/]+/).map(Number) : null; };
const lum = rgb => rgb.slice(0,3).map(n=>{n/=255;return n<=.04045?n/12.92:((n+.055)/1.055)**2.4;}).reduce((sum,n,i)=>sum+n*[.2126,.7152,.0722][i],0);
for(const e of [...els,...caps]) {
  let opacity=1;
  for(let node=e.node;node&&node.nodeType===1;node=node.parentElement) opacity*=Number(getComputedStyle(node).opacity);
  if(opacity>=.3 && opacity<.95 && !caps.includes(e)) add(`${e.label} is partly transparent (${Math.round(opacity*100)}% opacity) at this moment.`);
  const textNodes=[];
  const walker=document.createTreeWalker(e.node,NodeFilter.SHOW_TEXT);
  while(walker.nextNode()) if(walker.currentNode.textContent.trim()) textNodes.push(walker.currentNode);
  let small=false,low=false,platform=false,unseen="";
  for(const text of textNodes) {
    const node=text.parentElement;if(!shown(node))continue;
    const s=getComputedStyle(node),rect=node.getBoundingClientRect();
    const own=node.offsetHeight||rect.height,scale=own?rect.height/own:1;
    // the short side is what a phone shows full width: measured on the long side, a 16:9 video needed 60 px letters, every label was "too small"
    // and a director threw its chart away for two cards (film test 2026-12-24)
    if(parseFloat(s.fontSize)*scale < 34*Math.min(W,H)/1080)small=true;
    if(H>W && (rect.right>W*.88 || rect.bottom>H*.84))platform=true;
    let bg=null;
    // a box drawn behind the text inside the same element (a look's highlight block is a sibling, not a parent: yellow words on a yellow
    // block read as an empty card and were never reported, Caption News 2026-12-06)
    const cx=rect.left+rect.width/2,cy=rect.top+rect.height/2;
    for(const p of e.node.querySelectorAll("*")){
      if(p===node||p.contains(node)||node.contains(p)||!shown(p))continue;
      const pr=p.getBoundingClientRect();if(cx<pr.left||cx>pr.right||cy<pr.top||cy>pr.bottom)continue;
      const ps=getComputedStyle(p);if(ps.backgroundImage!=="none")continue;
      const c=rgba(ps.backgroundColor);if(c&&(c.length<4||c[3]===1)){bg=c;break;}
    }
    if(!bg)for(let p=node;p&&p.nodeType===1;p=p.parentElement){
      const ps=getComputedStyle(p);if(ps.backgroundImage!=="none")break;
      const c=rgba(ps.backgroundColor);if(c&&(c.length<4||c[3]===1)){bg=c;break;}
    }
    const fg=rgba(s.color);
    if(bg&&fg&&(fg.length<4||fg[3]===1)){const a=lum(fg),b=lum(bg),ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);if(ratio<4.5)low=true;if(ratio<1.6&&!unseen)unseen=text.textContent.trim().slice(0,40);}
  }
  if(small)add(`${e.label} has letters smaller than the phone reading target (${Math.round(34*Math.min(W,H)/1080)} px in this frame).`);
  if(unseen)add(`${e.label}'s text "${unseen}" is the same colour as the box behind it: it cannot be seen.`);
  else if(low)add(`${e.label} has low text contrast on a solid background (below 4.5:1).`);
  if(platform)add(`${e.label} has text in the platform button or bottom-caption zone (right 12% or bottom 16% of a portrait frame).`);
}
const said = (...needles) => facts.some((f) => needles.every((n) => f.includes(n)));
// On a phone a scene whose elements are small and scattered looks unfinished (style films, 2026-12-05: a 260 px badge alone in a 1920 px frame).
// Measured, not fixed: the director decides how to make the main element bigger. Pictures that fill the frame, cartoons and story scenes are not counted,
// nor frames with a character on them: the character is the subject, and "bigger" fought "covers the body" (style films 2026-12-06: the stick
// film's facts were pushed to the top edge and cut off).
const drawn = document.querySelector(".el-cartoon, .el-story, [data-story-type]");
const filled = [...document.querySelectorAll("img.bd-media, video.bd-media, .bd")].some((n) => shown(n) && area(both(n.getBoundingClientRect(), { left: 0, top: 0, right: W, bottom: H })) > W * H * 0.4);
if (H > W && els.length && !drawn && !filled && !faces.length) {
  const inside = els.map((e) => both(e.box, { left: 0, top: 0, right: W, bottom: H * 0.84 })).filter((r) => area(r) > 0);
  const group = inside.reduce((g, r) => ({ left: Math.min(g.left, r.left), top: Math.min(g.top, r.top), right: Math.max(g.right, r.right), bottom: Math.max(g.bottom, r.bottom) }), { left: W, top: H, right: 0, bottom: 0 });
  const covered = inside.reduce((n, r) => n + area(r), 0) / (W * H * 0.84);
  const widest = Math.max(0, ...inside.map((r) => r.right - r.left)) / W;
  const spread = (group.bottom - group.top) / H;
  if (inside.length && covered < 0.16 && widest < 0.6)
    add(`The elements cover only ${Math.round(covered * 100)}% of the frame and the widest is ${Math.round(widest * 100)}% of its width: on a phone this looks small and empty. Make the main element bigger (scale) so it fills at least half the width${spread > 0.45 ? ", and bring the elements together near the middle (they spread over " + Math.round(spread * 100) + "% of the height)" : ""}.`);
  else {
    // a wide heading hid a small picture under it: the battery film's tall version was a title over a sticker a third of the width, scene after scene, and
    // each new one changed so little that it read as the same picture (60 of 100 against 95 for the wide one, 2026-12-24)
    const pics = loose.filter((e) => !/\((title|tag|keyword|quote|question|list|checklist|steps|definition)\)/.test(e.label)).map((e) => ({ label: e.label, ink: both(e.ink, { left: 0, top: 0, right: W, bottom: H * 0.84 }) })).filter((e) => area(e.ink) > 0);
    if (pics.length) {
      const wide = (Math.max(...pics.map((e) => e.ink.right)) - Math.min(...pics.map((e) => e.ink.left))) / W;
      const main = pics.reduce((a, b) => (area(b.ink) > area(a.ink) ? b : a));
      const times = Math.min(0.62 / wide, 0.42 * H / (main.ink.bottom - main.ink.top));
      if (wide < 0.48 && times > 1.15) add(`The picture of this scene, ${main.label}, is only ${Math.round(wide * 100)}% of the frame's width: small under the words on a phone. Make it about ${times.toFixed(1)} times bigger (its scale now times ${times.toFixed(1)}) and move the words to make room.`);
    }
  }
}
for (const g of window.__guard || []) {
  if (!g.directed) continue;
  if (/^prop:/.test(g.type)) { if (g.scene === sceneId) add(`The prop ${g.type.slice(5)} is cut by the shot: more than a quarter of it is outside the frame.`); continue; }
  if (g.scene !== sceneId) continue;                                                  // another scene's element 0 is not this one's (it was said in every scene, 2026-11-08)
  if (!els.some((e) => e.label.startsWith(`element ${g.el} (`))) continue;           // on another page of the scene, or not on screen at this moment
  const what = `element ${g.el} (${g.type})`;
  if (g.rule === "cut-off" && !said(what, "outside the frame")) add(`${what} runs off the frame.`);
  else if (g.rule === "too-small") add(`${what} has letters too small to read on a phone.`);
  else if (g.rule === "overlap" && !said(what, `element ${g.with} (`)) add(`${what} overlaps element ${g.with} by more than a fifth of the smaller one.`);
}
if (noRoom[sceneId]) add("There is no free room beside the person in the picture for this scene's elements: they sit on the picture.");
if (facts.some((f) => f !== "Nothing covers any character.")) {             // where a moved element could go
  const taken = [...faces.flatMap((f) => [f.box, f.body]), ...els.map((e) => e.box), ...caps.map((c) => c.box)];
  const free = [];
  for (let y = 0.04; y < 0.82; y += 0.04) {
    const band = { left: W * 0.08, right: W * 0.92, top: H * y, bottom: H * (y + 0.04) };
    if (!taken.some((r) => part(band, r) > 0)) { const last = free[free.length - 1]; if (last && Math.abs(last[1] - y) < 0.001) last[1] = y + 0.04; else free.push([y, y + 0.04]); }
  }
  const room = free.filter(([a, b]) => b - a >= 0.08).map(([a, b]) => `y ${a.toFixed(2)} to ${b.toFixed(2)}`);
  if (room.length) facts.push(`Empty across the frame: ${room.join(", ")}.`);
}
if (els.length) {                                                          // where everything is, as named cells (Code2Video's anchor grid): "move it to B1" instead of guessed numbers
  const cols = "ABC", cells = [];
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) cells.push({ name: cols[i] + (j + 1), box: { left: W * i / 3, right: W * (i + 1) / 3, top: H * j / 3, bottom: H * (j + 1) / 3 } });
  const on = (b) => cells.filter((c) => { const a = area(both(b, c.box)); return a > 0.12 * area(c.box) || a > 0.5 * area(b); }).map((c) => c.name);
  const things = [...els.map((e) => [e.label, e.box]), ...caps.map((c) => ["the caption", c.box]), ...faces.map((f) => [`${f.name}'s face`, f.box])];
  const used = new Set(things.flatMap(([, b]) => on(b)));
  const free = cells.map((c) => c.name).filter((n) => !used.has(n));
  facts.push(`Where things are (3 by 3 cells: A B C from the left, 1 2 3 from the top): ${things.map(([l, b]) => `${l} ${on(b).join(" ") || "none"}`).join("; ")}. Free cells: ${free.join(" ") || "none"}.`);
}
if (!acceptance) return facts;

// Acceptance needs exact thresholds, rather than the rounded, filtered text
// given to the director. Deliberately oversized backgrounds are not subjects
// that can run off the frame. Real backdrop media can still open the video.
const figures = [...document.querySelectorAll(".cn-actor, .stk-ch, [data-person], .cn-prop")].filter(shown)
  .map(node => ({ label: node.dataset.name || (node.matches(".cn-prop") ? "a prop" : "a character"), box: node.getBoundingClientRect() }));
const subjects = [...els, ...figures];
const viewport = { left: 0, top: 0, right: W, bottom: H };
const subject = subjects.some(e => area(both(e.box, viewport)) > 1)
  || [...document.querySelectorAll("img.bd-media, video.bd-media")].some(node => shown(node) && (node.naturalWidth || node.videoWidth));
const outside = [...subjects, ...caps].filter(({ box }) =>
  box.left < -1 || box.top < -1 || box.right > W + 1 || box.bottom > H + 1).map(e => e.label);
return { facts, coveredFaces, outside, subject: Boolean(subject) };
}

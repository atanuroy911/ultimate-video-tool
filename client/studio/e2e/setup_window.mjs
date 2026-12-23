// The first-launch window (server/desktop/setup.html), every state, light and dark, wide and narrow, drawn from pretend data: nothing is installed.
// Checks what a person would trip over (text that cannot be read, things pushed out of the window, the keyboard, more than one main button) and
// leaves a picture of each state in e2e/out/setup-window. Needs only a Chromium: node client/studio/e2e/setup_window.mjs [only-this-state]
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { chromePath } from "./common.mjs";

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, "../../..");
const desktop = path.join(root, "server/desktop"), out = path.join(here, "out", "setup-window");
fs.mkdirSync(out, { recursive: true });
const { createTracker } = createRequire(import.meta.url)(path.join(desktop, "setup-progress.js"));
let films = [];
try { films = createRequire(import.meta.url)(path.join(desktop, "setup-films.js")).films(path.join(root, "server")); } catch { /* a window without films */ }

const GB = 1024 ** 3;
function tracked(fill) { let s; const t = createTracker((v) => { s = v; }); fill(t); s = t.snapshot(); return { ...s, started: Date.now() - 222000 }; }
const checks = (t) => { t.check("card", true, "Graphics card: NVIDIA GeForce RTX 3050 Laptop GPU"); t.check("space", true, "214 GB free, about 12 GB needed"); t.check("network", true, "Internet reachable. About 4 GB downloads"); };
const downloading = tracked((t) => { checks(t); t.phase("packages"); t.line("Downloading torch (2.4GiB)"); t.line("Downloading scipy (36.5MiB)"); t.line("Downloading numpy (12.1MiB)"); t.line("Downloading ctranslate2 (1.1GiB)"); t.line(" Downloaded ctranslate2"); t.line(" Downloaded numpy"); });
const tools = tracked((t) => { checks(t); t.phase("renderer"); t.bytes(30e6, 90e6, "Downloading Chrome"); });
const packing = tracked((t) => { checks(t); t.phase("python"); t.line("Installing Python 3.11 into the app's own folder"); });
const failed = tracked((t) => { checks(t); t.phase("packages"); t.line("Downloading torch (2.4GiB)"); t.fail(new Error("ECONNRESET: download failed")); });
const cancelled = tracked((t) => { checks(t); t.phase("packages"); t.line("Downloading torch (2.4GiB)"); t.cancel(); });
const facts = { card: "NVIDIA GeForce RTX 3050 Laptop GPU", free: 214, need: 12, download: 4, installed: false, folder: "C:\\Users\\me\\Ultimate Video Tool", films };
const setup = {
  engines: [{ id: "ollama", label: "Ollama", installable: true }, { id: "comfy", label: "ComfyUI", installable: true }], existing: { ollama: [], comfy: [] },
  recommended: { ollama: "local", comfy: "local" }, choices: {}, bundles: [], picture_model: "", language_model: "",
  models: { pictures: [{ id: "z", label: "Z-Image Turbo", fits: true, speed: "fast" }], picture_default: "z", language: [{ id: "g", label: "Gemma 4 E4B" }], language_default: "g" },
};
const plan = [{ engine: "ollama", total_gb: 9.6, problems: [] }, { engine: "comfy", total_gb: 12.4, problems: [] }, { engine: "basics", total_gb: 2.1, problems: [] }];
const job = (status) => ({ id: "j1", kind: "setup", status, frac: 0.38, stage: "comfy", msg: "Downloading Z-Image Turbo, 4.1 of 12.4 GB" });

const STATES = {
  choose: { facts },
  "choose-little-space": { facts: { ...facts, card: "", free: 3, need: 5, download: 1.5 } },
  "choose-editor": { facts, press: "[data-role=editor]" },
  "choose-installed": { facts: { ...facts, installed: true } },
  starting: { facts, starting: true },
  downloading: { facts, starting: true, setup: downloading },
  renderer: { facts, starting: true, setup: tools },
  packing: { facts, starting: true, setup: packing },
  details: { facts, starting: true, setup: downloading, press: "#setup-more" },
  failed: { facts, starting: true, setup: failed },
  stopped: { facts, starting: true, setup: cancelled },
  "ai-offer": { facts, ai: true, jobs: [] },
  "ai-installing": { facts, ai: true, jobs: [job("running")] },
  "ai-ready": { facts, ai: true, jobs: [job("done")], press: "#ai-go", settle: 2600 },
  "ai-error": { facts, ai: true, broken: true },
};
const measure = () => {
  const px = (c) => { const m = c.match(/rgba?\(([^)]+)\)/), srgb = c.match(/color\(srgb ([^)]+)\)/); if (srgb) { const p = srgb[1].split(/[ /]+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p[3] ?? 1]; } if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] ?? 1]; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const over = (t, u) => [0, 1, 2].map((i) => t[i] * t[3] + u[i] * (1 - t[3])).concat(1);
  const low = [], outside = [];
  for (const el of document.querySelectorAll("body *")) {
    const r = el.getBoundingClientRect(), st = getComputedStyle(el);
    if (!r.width || !r.height || st.visibility === "hidden" || el.closest("[data-decor],script,style")) continue;
    if (r.right > innerWidth + 1 || r.left < -1) outside.push(el.id || el.className || el.tagName);
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || el.closest(":disabled") || el.closest("[data-on-film]")) continue;
    let bg = [255, 255, 255, 1]; const stack = [];
    for (let e = el; e; e = e.parentElement) { const c = px(getComputedStyle(e).backgroundColor); if (c && c[3] > 0) { stack.push(c); if (c[3] >= 1) break; } }
    for (const c of stack.reverse()) bg = over(c, bg);
    let a = 1; for (let e = el; e && e !== document.body; e = e.parentElement) a *= Number(getComputedStyle(e).opacity);
    const c = px(st.color), f = over([c[0], c[1], c[2], c[3] * a], bg), x = lum(f), y = lum(bg), ratio = (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
    if (ratio < 4.5) low.push(`${el.textContent.trim().slice(0, 40)} ${ratio.toFixed(2)}`);
  }
  const shown = (e) => e.getClientRects().length > 0;
  const foot = document.querySelector("#next"), main = document.querySelector("main");
  return { low, outside: [...new Set(outside)], mains: [...document.querySelectorAll("button.primary")].filter(shown).length, headings: [...document.querySelectorAll("h1,h2")].filter(shown).length,
    scroll: main.scrollHeight - main.clientHeight, wide: document.documentElement.scrollWidth - innerWidth, foot: shown(foot) ? foot.getBoundingClientRect().bottom - innerHeight : 0 };
};

let bad = 0, count = 0;
const only = process.argv[2], browser = await chromium.launch({ executablePath: chromePath(), args: ["--allow-file-access-from-files"] });
async function one(name, state, mode, size) {
  const context = await browser.newContext({ viewport: size, colorScheme: mode, reducedMotion: state.moving ? "no-preference" : "reduce" }), page = await context.newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.addInitScript(({ state, setup, plan }) => {
    window.vtSetup = {
      state: async () => ({ facts: state.facts, setup: state.setup || null, starting: !!state.starting, ai: !!state.ai }), choose: () => new Promise(() => {}), act: async () => {}, onProgress: () => {}, continue: async () => {},
      fetch: async (method, url) => {
        if (state.broken) throw new Error("The engine did not answer.");
        if (url.startsWith("/api/setup/plan")) return plan;
        if (url === "/api/setup" && method === "GET") return JSON.parse(JSON.stringify(setup));
        if (url === "/api/jobs") return (state.jobs || []).filter((j) => j.status !== "done");
        if (url === "/api/setup/install") return { id: "j1", kind: "setup", status: "running", frac: 0.99, stage: "comfy", msg: "" };
        if (url.startsWith("/api/jobs/")) return state.jobs[0];
        return { ok: true };
      },
    };
  }, { state, setup, plan });
  await page.goto(pathToFileURL(path.join(desktop, "setup.html")).href);
  await page.waitForTimeout(350);
  if (state.press) { await page.click(state.press); await page.waitForTimeout(state.settle || 250); }
  await page.waitForTimeout(250);
  const m = await page.evaluate(measure), label = `${name} ${mode} ${size.width}`;
  await page.screenshot({ path: path.join(out, `${name}-${mode}-${size.width}.png`) });
  const say = (ok, text) => { count++; if (!ok) { bad++; console.log(`  FAIL ${label}: ${text}`); } };
  say(!errors.length, errors.join(" | ")); say(!m.low.length, "hard to read: " + m.low.join("; ")); say(!m.outside.length && m.wide <= 0, "outside the window: " + m.outside.join(", "));
  say(m.mains <= 1, `${m.mains} main buttons`); say(m.headings === 1, `${m.headings} headings`); say(m.foot <= 0, "the main button is outside the window");
  if (name === "choose" && size.width > 700) {
    say(m.scroll <= 0, `the choices scroll by ${m.scroll}px`);
    await page.focus("[data-role=all]"); await page.keyboard.press("ArrowDown");
    say(await page.evaluate(() => document.activeElement.dataset.role === "editor" && document.activeElement.getAttribute("aria-checked") === "true"), "the arrow keys do not choose");
  }
  await context.close();
}
const runs = [];
for (const [name, state] of Object.entries(STATES)) {
  if (only && name !== only) continue;
  for (const mode of ["light", "dark"]) runs.push([name, state, mode, { width: 964, height: 652 }]);
  runs.push([name, state, "light", { width: 560, height: 560 }]);
}
await Promise.all([0, 1].map(async () => { for (let r; (r = runs.shift());) await one(...r); }));   // two at a time: light on the computer
await browser.close();
console.log(`${count - bad} of ${count} checks pass; pictures in ${out}`);
process.exit(bad ? 1 : 0);

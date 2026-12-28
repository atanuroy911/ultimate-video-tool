// Shared helpers for the browser tests. Needs a running Studio (`vt studio`) and Chrome:
// by default the headless Chrome that HyperFrames downloaded, or set VT_CHROME to any Chromium-based browser.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const repo = path.resolve(here, "..", "..");
export const base = process.env.VT_URL || "http://127.0.0.1:8765";
/** The server's own Python, for a suite that changes a video the way an assistant does. */
export const python = process.env.VT_PYTHON || path.join(repo, "..", "server", ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");

export function chromePath() {
  if (process.env.VT_CHROME) return process.env.VT_CHROME;
  const bin = path.join(repo, "..", "server", "renderer", "node_modules", "hyperframes", "bin", "hyperframes.mjs");
  const out = execFileSync(process.execPath, [bin, "browser", "path"], {
    encoding: "utf8",
    timeout: 30000,
    env: { ...process.env, HYPERFRAMES_NO_TELEMETRY: "1", DO_NOT_TRACK: "1" },
  });
  const lines = out.split("\n").map((l) => l.trim()).filter(Boolean);
  return lines[lines.length - 1];
}

/** The New page asks one question per screen. Type a script on the first one and press OK until the last screen ("Make my video") is showing. Returns the Make button. */
export async function walkToReady(page, text, { max = 12 } = {}) {
  await page.locator("textarea[aria-label='Link or script']").fill(text);
  const make = page.getByRole("button", { name: /Make my video|Downloading|Contacting/i }).first();
  for (let i = 0; i < max; i++) {
    if (await make.isVisible().catch(() => false)) return make;
    const ok = page.locator(".tf-nav .btn.primary").first();
    if (!(await ok.count()) || !(await ok.isEnabled())) break;
    await ok.click();
    await page.waitForTimeout(250);
  }
  return make;
}

// Close a desktop app started by a test, and stop the helper it started: each test has its own home, so its helper would otherwise stay running
// (by design the helper outlives the app). app.close() can hang after the window is gone, so it gets a time limit.
export async function closeDesktop(app, home) {
  const proc = app.process();
  await Promise.race([app.close().catch(() => {}), new Promise((r) => setTimeout(r, 15000))]);
  try { proc.kill(); } catch {}
  try {
    const { createRequire } = await import("node:module");
    const { call, readJson } = createRequire(import.meta.url)(path.join(repo, "desktop", "helper.js"));
    for (const at of [home, path.join(home, "client")]) { const run = readJson(path.join(at, "helper-run.json"), null); if (run) await call(run, "POST", "/stop", {}); }   // UVT_DEV_HOME keeps the client in a folder of its own
  } catch {}
}

// Put the preview at a moment where element `ei` (its index in the plan) of scene `sid` is in place: its entrance done, inside its scene (or the
// part of it that shows the element). Returns the time, or null when the composition does not show it.
export async function showElement(page, pid, sid, ei, tag = "9x16") {
  const d = await page.evaluate(async (u) => (await fetch(u, { cache: "no-store" })).json(), `/media/${pid}/composition/${tag}/data.json`);
  for (const s of d.scenes) {
    if ((s.src || s.id) !== sid) continue;
    const e = s.elements.find((x, i) => (x._i ?? i) === ei);
    if (!e) continue;
    const t = Math.round(Math.min(s.end - 0.05, e.at + 1.4) * 100) / 100;
    await page.goto(`${base}/p/${pid}?t=${t}`, { waitUntil: "load" });               // the editor opens at that moment
    await page.waitForSelector(".wb .wb-viewer", { timeout: 45000 });
    await page.waitForTimeout(3000);
    return t;
  }
  return null;
}

/** The suite's own copy of a sample project, so suites run at the same time never edit the same one. Deleted when the suite ends (it keeps
 *  the original's scenes, shots and pictures; exports and caches are left out). VT_SHARED=1 works on the project itself, as before. */
export async function ownCopy(pid, server = base) {
  if (process.env.VT_SHARED === "1") return pid;
  let made = null;
  for (let tries = 0; tries < 3 && !made; tries++) {            // two suites copying the same sample at once can pick the same name: try again
    const r = await fetch(`${server}/api/projects/${encodeURIComponent(pid)}/duplicate`, { method: "POST" });
    if (r.ok) made = (await r.json()).id;
    else if (tries === 2) throw new Error(`could not copy ${pid}: ${r.status} ${(await r.text()).slice(0, 200)}`);
  }
  const url = `${server}/api/projects/${encodeURIComponent(made)}`;
  // 'exit' cannot wait for a request, so a short child process deletes it, and tries again while a draw or an open picture holds it (409)
  const drop = `(async()=>{for(let i=0;i<20;i++){const r=await fetch(${JSON.stringify(url)},{method:"DELETE"}).catch(()=>null);if(r&&(r.ok||r.status===404))return;await new Promise(f=>setTimeout(f,1500));}})()`;
  process.once("exit", () => { try { execFileSync(process.execPath, ["-e", drop], { timeout: 180000, stdio: "ignore" }); } catch {} });
  for (const sig of ["SIGINT", "SIGTERM"]) process.once(sig, () => process.exit(130));
  console.log(`(working on ${made}, a copy of ${pid})`);
  return made;
}

/** The editor's Assistant pane starts closed on a laptop-sized window (2026-12-04, the picture first): open it from the top bar when it is not shown. */
export async function openAssistant(page) {
  await page.getByTestId("topbar").waitFor({ timeout: 45000 });
  const toggle = page.getByTestId("topbar").getByRole("button", { name: "Assistant", exact: true });
  if ((await toggle.getAttribute("aria-pressed")) !== "true") await toggle.click();
  await page.locator(".wb-assistant-body").waitFor({ timeout: 10000 });
}

/** Show the Director in the Assistant pane. Its Director / Claude Code tabs exist only in the desktop app (Claude Code cannot run in a plain browser). */
export async function showDirector(page) {
  const tab = page.getByRole("tab", { name: "Director" });
  if (await tab.count()) await tab.click();
}

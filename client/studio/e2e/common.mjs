// Shared helpers for the browser tests. Needs a running Studio (`vt studio`) and Chrome:
// by default the headless Chrome that HyperFrames downloaded, or set VT_CHROME to any Chromium-based browser.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const repo = path.resolve(here, "..", "..");
export const base = process.env.VT_URL || "http://127.0.0.1:8765";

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
    await call(readJson(path.join(home, "helper-run.json"), null), "POST", "/stop", {});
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
    const t = Math.round(Math.min(s.end - 0.05, e.at + 1.4) * 100) / 100;          // the slider steps in hundredths
    await page.locator('input[aria-label="Seek"]').fill(String(t));
    await page.waitForTimeout(900);
    return t;
  }
  return null;
}

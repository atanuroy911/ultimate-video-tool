// How swift the desktop app feels, measured in the real window with an engine of its own: launch to a window, to the first page, to the videos on it,
// then every page and the editor. Prints milliseconds; fails only above the limits at the end of each line (generous: a build machine is slower than a desk).
//   VT_DATA=<folder with projects> [VT_PYTHON=...] [VT_RUNS=3] node e2e/swift.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { _electron as electron } from "playwright-core";
import { closeDesktop, repo } from "./common.mjs";

const desktop = path.join(repo, "desktop"), exe = createRequire(path.join(desktop, "package.json"))("electron");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "vt-swift-")), runs = Number(process.env.VT_RUNS || 3), slack = Number(process.env.VT_SLACK || 1);
fs.mkdirSync(path.join(home, "client"), { recursive: true });
fs.writeFileSync(path.join(home, "client", "role.json"), JSON.stringify({ role: "all", ai: true }));
const env = { ...process.env, UVT_DEV_HOME: home, VT_USE_REPO: "1", VT_SERVER_PORT: process.env.VT_SERVER_PORT || "8798" };
delete env.ELECTRON_RUN_AS_NODE;
const got = {};
const note = (name, ms) => (got[name] ||= []).push(Math.round(ms));
const isApp = (p) => /^http:/.test(p.url());

for (let run = 0; run < runs; run++) {
  const t0 = performance.now(), since = () => performance.now() - t0;
  const app = await electron.launch({ executablePath: exe, args: [desktop], env, timeout: 20000 });
  try {
    const first = await app.firstWindow({ timeout: 15000 });
    await first.waitForLoadState("domcontentloaded").catch(() => {});
    note("a window", since());
    let page = app.windows().find(isApp);
    while (!page) page = await app.waitForEvent("window", { predicate: isApp, timeout: 60000 }).catch(() => app.windows().find(isApp));
    await page.waitForSelector(".side-find", { timeout: 60000 });
    note("the app's page", since());
    await page.waitForSelector(".dash2-card", { timeout: 60000 });
    note("the videos", since());
    await page.evaluate(() => localStorage.setItem("vt-setup-later", "1"));
    await page.waitForTimeout(2500);
    // pressed and seen, in the page's own clock: from the click to the first frame with the new page's own content
    const go = (href, sel) => page.evaluate(([href, sel]) => new Promise((done) => {
      const old = new Set(document.querySelectorAll(sel)), from = performance.now(); document.querySelector(`.topbar a[href="${href}"]`).click();
      const look = () => { if (location.pathname === href && [...document.querySelectorAll(sel)].some((e) => !old.has(e)) && !document.querySelector(".page-wait")) return requestAnimationFrame(() => done(performance.now() - from)); requestAnimationFrame(look); };
      look();
    }), [href, sel]);
    for (const [name, href, sel] of [["Look", "/themes", "#main h1"], ["Channels", "/channels", "#main h1"], ["Shorts", "/shorts", "#main h1"], ["Share", "/social", "#main h1"], ["Settings", "/settings", "#main h1"], ["Your videos again", "/", ".dash2-card"]]) {
      note("page " + name, await go(href, sel)); await page.waitForTimeout(300);
    }
    const ms = await go("/p/reference", ".wb-topbar");
    note("open a video", ms);
    const f = performance.now();
    await page.waitForSelector(".occ-board", { timeout: 30000 }).then(() => note("its timeline", ms + performance.now() - f)).catch(() => console.log("     no timeline selector"));
  } finally { await closeDesktop(app, home); }
}
const LIMIT = { "a window": 6000, "the app's page": 8000, "the videos": 15000 };
let bad = 0;
for (const [name, list] of Object.entries(got)) {
  const mid = [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)], limit = (LIMIT[name] || 3000) * slack, ok = mid <= limit;
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name.padEnd(24)} ${String(mid).padStart(6)} ms   (${list.join(", ")})  at most ${limit}`);
}
fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
process.exit(bad ? 1 : 0);

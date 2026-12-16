// Pictures to follow (PLAN-SCENE-TOOLS, reference pictures): the actual pictures panel with a fake API; nothing is drawn.
//   node e2e/scene_refs.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright-core";
import { chromePath } from "./common.mjs";
const out = path.resolve("e2e/out/scene-refs"); fs.mkdirSync(out, { recursive: true });
const server = await createServer({ server: { host: "127.0.0.1", port: 0 }, logLevel: "error", plugins: [{ name: "refs-fixture", configureServer(s) { s.middlewares.use("/__refs", fixture); } }] });
async function fixture(req, res) { res.setHeader("Content-Type", "text/html"); res.end(await server.transformIndexHtml("/__refs", `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module">
 import React from 'react';import {createRoot} from 'react-dom/client';import Panel from '/src/review/ScenePictures.tsx';import '/src/styles.css';import '/src/workbench/workbench.css';
 createRoot(document.getElementById('root')).render(React.createElement(Panel,{projectId:'v',sceneId:'s1',sceneLabel:'1',onClose(){}}));
 </script>`)); }
const pic = (c) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="90" height="160"><rect width="90" height="160" fill="${c}"/><circle cx="45" cy="70" r="24" fill="white"/></svg>`)}`;
const media = ["#2d66f2", "#c4583a", "#2f7d4f", "#7a4fc4"].map((c, i) => ({ id: `m${i + 1}`, url: pic(c), kind: "image", caption: `Picture ${i + 1}` }));
const info = { runs: [], prompt: "a lamp on a desk", words: "The lamp stays on.", clip_models: [],
  models: [{ id: "klein", label: "FLUX.2 Klein", references: true }, { id: "zimage", label: "Z-Image", references: false }] };
let browser;
try {
  await server.listen(); browser = await chromium.launch({ executablePath: chromePath(), args: ["--disable-gpu"] });
  for (const [width, theme] of [[1280, "light"], [1280, "dark"], [400, "light"]]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: theme }); const sent = [], errors = [];
    await ctx.route("**/api/**", (route) => {
      const q = route.request(), p = new URL(q.url()).pathname;
      if (q.method() === "POST") { sent.push(q.postDataJSON()); return route.fulfill({ json: { id: "job" } }); }
      if (p.startsWith("/api/jobs")) return route.fulfill({ json: { status: "done", frac: 1 } });
      return route.fulfill({ json: p.endsWith("/media") ? media : info });
    });
    const page = await ctx.newPage(); page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/__refs`);
    const add = page.getByRole("button", { name: "Add", exact: true });
    for (const n of [1, 2]) { await add.click(); await page.getByRole("button", { name: `Follow Picture ${n}` }).click(); }
    await add.click();
    await page.getByRole("button", { name: "Follow Picture 3" }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(out, `${width}-${theme}.png`) });
    await page.getByRole("button", { name: "Stop following Picture 1" }).click();
    await page.getByRole("button", { name: /Generate 4/ }).click();
    await page.waitForTimeout(1500);
    assert.deepEqual(sent[0].references, ["m2"]);
    await page.locator("select").first().selectOption("zimage");                       // a model that cannot follow a picture: the choice goes away and nothing is sent
    assert.equal(await page.getByText("Pictures to follow").count(), 0);
    await page.getByRole("button", { name: /Generate 4/ }).click();
    await page.waitForTimeout(300);
    assert.equal(sent[1].references, undefined);
    assert.deepEqual(errors, []);
    await ctx.close(); console.log(`ok ${width} ${theme}`);
  }
} finally { await browser?.close(); await server.close(); }

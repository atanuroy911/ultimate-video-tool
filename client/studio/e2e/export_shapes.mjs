// The Export page: scenes drawn for one shape, drawn again for another. The server's answers and the job are faked; no AI is started.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
import { createServer } from 'vite'; import { chromium } from 'playwright-core'; import { chromePath } from './common.mjs';
const out = path.resolve('e2e/out/export-shapes'); fs.mkdirSync(out, { recursive: true });
const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error', plugins: [{ name: 'export-fixture', configureServer(s) { s.middlewares.use('/__export', fixture); } }] });
async function fixture(req, res) {
  res.setHeader('Content-Type', 'text/html');
  res.end(await server.transformIndexHtml('/__export', `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';import {MemoryRouter,Routes,Route} from 'react-router-dom';import Export from '/src/pages/Export.tsx';import {jobsStore} from '/src/store.ts';import '/src/tokens.css';import '/src/styles.css';import '/src/shell.css';
window.job=(j)=>jobsStore.set((s)=>({...s,[j.id]:j}));const e=React.createElement;
createRoot(document.getElementById('root')).render(e(MemoryRouter,{initialEntries:['/p/film/export']},e(Routes,null,e(Route,{path:'/p/:id/export',element:e(Export)}))));
</script>`));
}
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ executablePath: chromePath(), args: ['--disable-gpu'] });
  for (const [width, theme] of [[1280, 'light'], [420, 'dark']]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: theme });
    let left = 7; const asked = []; const cancelled = [];
    await ctx.route((u) => u.pathname.startsWith('/api/'), (r) => {
      const url = new URL(r.request().url()).pathname, post = r.request().method() === 'POST';
      if (url.endsWith('/drawn-shapes')) { if (post) { asked.push(r.request().postDataJSON()); return r.fulfill({ json: { id: 'j1' } }); } return r.fulfill({ json: { '9:16': 0, '1:1': left, '16:9': left } }); }
      if (url.endsWith('/cancel')) { cancelled.push(url); return r.fulfill({ json: { cancelled: true } }); }
      if (url === '/api/projects/film') return r.fulfill({ json: { id: 'film', title: 'Film', aspect: '9:16', options: { music: null, sfx: true, sfx_level: 'normal' }, scenes: [], media: [] } });
      if (url.endsWith('/publish')) return r.fulfill({ json: { kit: null } });
      if (url === '/api/gpu') return r.fulfill({ json: { available: false } });
      return r.fulfill({ json: [] });
    });
    const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/__export`, { waitUntil: 'commit' });
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    const line = page.getByTestId('drawn-shapes'), go = page.getByRole('button', { name: 'Export video' });
    await go.waitFor({ timeout: 120000 });        // the first load prepares the packages
     assert.equal(await line.count(), 0, 'nothing is said about the shape the scenes were drawn for');
    await page.getByText('YouTube', { exact: true }).click();
    await line.getByRole('button', { name: 'Draw them for 16:9' }).click();
    assert.deepEqual(asked, [{ aspects: ['16:9'] }]);
    const job = (x) => page.evaluate((j) => window.job(j), { id: 'j1', kind: 'shapes', project: 'film', label: '', stage: 'shapes', status: 'running', frac: 0.4, msg: '', error: '', result: null, ...x });
    await job({ msg: 'Claude is drawing the scenes for 16:9: 3 of 7 done' });
    await line.getByText('3 of 7 done').waitFor(); assert(await go.isDisabled(), 'no export while its scenes are being drawn');
    await page.screenshot({ path: path.join(out, `${width}-${theme}-drawing.png`), animations: 'disabled' });
    await line.getByRole('button', { name: 'Stop' }).click(); await page.waitForTimeout(100); assert.equal(cancelled.length, 1);
    left = 2; await job({ status: 'error', error: '2 of the scenes could not be drawn for the new shape. What was finished is kept; press the button again for the rest.' });
    await line.getByText('What was finished is kept').waitFor(); assert(await go.isEnabled());
    await page.screenshot({ path: path.join(out, `${width}-${theme}-left.png`), animations: 'disabled' });
    left = 0; await job({ status: 'running' }); await job({ status: 'done' });
    await line.waitFor({ state: 'detached' });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); assert.deepEqual(errors, []);
    await ctx.close(); console.log(`${width} ${theme} PASS`);
  }
} finally { await browser?.close(); await server.close(); }

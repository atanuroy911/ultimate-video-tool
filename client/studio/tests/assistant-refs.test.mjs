// W13.1: one list of reference kinds. The Studio (src/assistant/refs.ts), the desktop app's check (client/desktop/acp-validate.js) and the
// server's prompt writer (server/vt/assistant_refs.py) must name the same kinds, or a pointed-at thing would be refused or dropped.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const R = await import('../src/assistant/refs.ts');
const require = createRequire(import.meta.url);

test('the Studio, the desktop app and the server name the same reference kinds', () => {
  const desktop = fs.readFileSync(new URL('../../desktop/acp-validate.js', import.meta.url), 'utf8').match(/REF_KINDS = (\[[^\]]*\])/)[1];
  const server = fs.readFileSync(new URL('../../../server/vt/assistant_refs.py', import.meta.url), 'utf8').match(/^KINDS = \(([^)]*)\)/m)[1];
  const list = (s) => [...s.matchAll(/"([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(list(desktop), [...R.REF_KINDS]);
  assert.deepEqual(list(server), [...R.REF_KINDS]);
});

test('a reference is recognised by its kind', () => {
  assert.equal(R.isRef({ kind: 'region', t: 5.2, box: { x: 0, y: 0, w: 10, h: 10 } }), true);
  assert.equal(R.isRef({ kind: 'nonsense' }), false);
  assert.equal(R.isRef(null), false);
});

test('every kind passes the desktop app check unchanged in kind', () => {
  const v = require('../../desktop/acp-validate.js');
  for (const kind of R.REF_KINDS) assert.equal(v.refs([{ kind, label: 'x' }])[0].kind, kind);
});

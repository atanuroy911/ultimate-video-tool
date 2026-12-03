import test from 'node:test';
import assert from 'node:assert/strict';
const M = await import('../src/assistant/mentionMatch.ts');

const items = [
  { key: 'scene:s2', group: 'Scene', label: 'Scene 1', hint: '0:00–0:09', ref: { kind: 'scene', scene: 's2' } },
  { key: 'scene:s3', group: 'Scene', label: 'Scene 2', hint: '0:09–0:13', ref: { kind: 'scene', scene: 's3' } },
  { key: 'media:m1', group: 'Picture', label: 'Harbour at dawn', ref: { kind: 'media', media: 'm1' } },
];

test('@ with nothing after it lists everything, scenes first', () => {
  assert.deepEqual(M.mentionMatches(items, '').map((i) => i.key), ['scene:s2', 'scene:s3', 'media:m1']);
});

test('the words after @ narrow it, in any case, by name or by time', () => {
  assert.deepEqual(M.mentionMatches(items, 'harb').map((i) => i.key), ['media:m1']);
  assert.deepEqual(M.mentionMatches(items, 'SCENE 2').map((i) => i.key), ['scene:s3']);
  assert.deepEqual(M.mentionMatches(items, '0:09').map((i) => i.key), ['scene:s2', 'scene:s3']);
  assert.deepEqual(M.mentionMatches(items, '2').map((i) => i.key), ['scene:s3']);
});

test('a pill is added once and its number given back', () => {
  let refs = [{ kind: 'scene', scene: 's2' }];
  const set = (f) => { refs = f(refs); };
  assert.equal(M.addTo(refs, set, { kind: 'media', media: 'm1' }), 2);
  assert.equal(refs.length, 2);
  assert.equal(M.addTo(refs, set, { kind: 'scene', scene: 's2' }), 1);
  assert.equal(refs.length, 2);
});

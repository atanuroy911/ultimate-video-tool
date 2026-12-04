import test from 'node:test';
import assert from 'node:assert/strict';
const { applyEvent, fmtTook, workedLabel } = await import('../src/assistant/turns.ts');

test('steps between two of the person\'s messages belong to one reply, and fold into one row when it is done', () => {
  let t = [{ role: 'me', text: 'Make the captions bigger', steps: [] }];
  t = applyEvent(t, { type: 'step', id: 'a', title: 'Read the plan', status: 'in_progress' }, 1000);
  t = applyEvent(t, { type: 'text', text: 'Making ' }, 1100);
  t = applyEvent(t, { type: 'step', id: 'a', title: '', status: 'completed' }, 1200);
  t = applyEvent(t, { type: 'step', id: 'b', title: 'Set caption style', status: 'completed' }, 1300);
  t = applyEvent(t, { type: 'text', text: 'them bigger.' }, 1400);
  t = applyEvent(t, { type: 'done' }, 4000);
  assert.equal(t.length, 2, 'one reply after the message');
  assert.deepEqual(t[1].steps.map((s) => [s.id, s.title, s.status]), [['a', 'Read the plan', 'completed'], ['b', 'Set caption style', 'completed']], 'a step is added once and updated by its id; an empty title keeps the old one');
  assert.equal(t[1].text, 'Making them bigger.');
  assert.equal(workedLabel(t[1]), 'Worked 3s · 2 steps');
  t = [...t, { role: 'me', text: 'And calmer music', steps: [] }];
  t = applyEvent(t, { type: 'step', id: 'c', title: 'Change music', status: 'in_progress' }, 5000);
  assert.equal(t.length, 4, 'the next message starts a new reply');
  assert.deepEqual(t[3].steps.map((s) => s.id), ['c']);
  assert.equal(t[3].took, undefined, 'still working: not folded');
});

test('how long it worked reads plainly', () => {
  assert.equal(fmtTook(200), '1s');
  assert.equal(fmtTook(12_000), '12s');
  assert.equal(fmtTook(186_000), '3m 06s');
  assert.equal(workedLabel({ role: 'agent', text: '', steps: [{ id: 'x', title: 'x', status: 'completed' }], took: 1000 }), 'Worked 1s · 1 step');
});

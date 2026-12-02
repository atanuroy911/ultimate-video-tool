// PLAN-ONE-EDITOR E4: our motion points in HyperFrames' animation section and back (src/review/hfMotion.ts), and GSAP's ease curves (motionMath.easeAt).
import test from 'node:test';
import assert from 'node:assert/strict';
const M = await import('../src/review/hfMotion.ts');
const { easeAt, sampleMotion } = await import('../src/review/motionMath.ts');

const frame = [1080, 1920];
const pt = (time, more = {}) => ({ time, x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, ease: 'smooth', ...more });
const two = [pt(1, { x: 0.25, opacity: 0 }), pt(3, { x: 0.75, ease: 'out' })];

test('points become one keyframed tween: its span, percentages, picture pixels and GSAP eases', () => {
  assert.deepEqual(M.toGsap([], frame, '#a'), []);
  const [a] = M.toGsap([...two.slice(0, 1), pt(2, { x: 0.5 }), two[1]], frame, '#a');
  assert.equal(a.id, M.MOTION_ID);
  assert.equal(a.position, 1);
  assert.equal(a.duration, 2);
  assert.deepEqual(a.keyframes.keyframes.map((k) => k.percentage), [0, 50, 100]);
  assert.deepEqual(a.keyframes.keyframes.map((k) => k.properties.x), [270, 540, 810]);
  assert.equal(a.keyframes.keyframes[0].properties.opacity, 0);
  assert.deepEqual(a.keyframes.keyframes.map((k) => k.ease), ['sine.inOut', 'sine.inOut', 'power2.out']);
  assert.equal(a.properties.x, 810, 'the tween ends where the last point is');
});

test('an ease set in the section: ours where it is the same curve, else GSAP\'s own name; a name the plan refuses is smooth', () => {
  assert.equal(M.easeOf('power2.out'), 'out');
  assert.equal(M.easeOf('sine.inOut'), 'smooth');
  assert.equal(M.easeOf('none'), 'linear');
  assert.equal(M.easeOf('back.out'), 'back.out');
  assert.equal(M.easeOf('elastic.inOut'), 'elastic.inOut');
  assert.equal(M.easeOf('rough({points: 20})'), 'smooth');
  const next = M.setEase(two, 100, 'bounce.out');
  assert.equal(next[1].ease, 'bounce.out');
  assert.equal(next[0].ease, 'smooth', 'the other point keeps its own');
  assert.equal(M.toGsap(next, frame, '#a')[0].keyframes.keyframes[1].ease, 'bounce.out', 'and it shows as set');
  assert.deepEqual(M.setAllEases(two, 'expo.in').map((p) => p.ease), ['expo.in', 'expo.in']);
});

test('a keyframe added in the tween sits at its time with the pose there; one removed is gone', () => {
  const pose = pt(0);
  const added = M.addAt(two, 50, 'opacity', 0.4, frame, pose);
  assert.deepEqual(added.map((p) => p.time), [1, 2, 3]);
  assert.equal(added[1].opacity, 0.4);
  assert.ok(added[1].x > 0.25 && added[1].x < 0.75, 'between the two places');
  assert.deepEqual(M.removeAt(added, 50).map((p) => p.time), [1, 3]);
  assert.deepEqual(M.removeAt(added, 33), added, 'nothing there: nothing removed');
});

test('a value at a moment: the point there changes, or a new point is made; X and Y are picture pixels', () => {
  const pose = pt(0);
  assert.equal(M.setAt(two, 3, 'x', 108, frame, pose)[1].x, 0.1);
  assert.equal(M.setAt(two, 3, 'y', 960, frame, pose)[1].y, 0.5);
  assert.equal(M.setAt(two, 2, 'rotation', 30, frame, pose).length, 3);
  assert.equal(M.setAt(two, 3, 'scale', 99, frame, pose)[1].scale, 5, 'kept inside what the plan accepts');
  assert.deepEqual(M.setAt(two, 3, 'width', 10, frame, pose), two, 'a property our points do not have changes nothing');
});

test('the tween moved or made longer: every point keeps its place in it', () => {
  assert.deepEqual(M.retime(two, { position: 4 }).map((p) => p.time), [4, 6]);
  assert.deepEqual(M.retime(two, { duration: 1 }).map((p) => p.time), [1, 2]);
  assert.deepEqual(M.retime(two, { position: 0, duration: 4 }).map((p) => p.time), [0, 4]);
});

test('GSAP\'s ease curves: ours stay the same, and every family starts at 0 and ends at 1', () => {
  assert.ok(Math.abs(easeAt('smooth', 0.5) - 0.5) < 1e-12);
  assert.equal(easeAt('in', 0.5), 0.125);
  assert.equal(easeAt('hold', 0.99), 0);
  assert.equal(easeAt('power2.in', 0.5), easeAt('in', 0.5), 'power2.in is our "in"');
  assert.ok(Math.abs(easeAt('sine.inOut', 0.3) - easeAt('smooth', 0.3)) < 1e-9, 'sine.inOut is our "smooth"');
  for (const f of ['power1', 'power2', 'power3', 'power4', 'sine', 'expo', 'circ', 'back', 'elastic', 'bounce'])
    for (const k of ['in', 'out', 'inOut']) {
      const e = `${f}.${k}`;
      assert.ok(Math.abs(easeAt(e, 0)) < 1e-6 && Math.abs(easeAt(e, 1) - 1) < 1e-6, e);
    }
  assert.ok(easeAt('back.out', 0.6) > 1, 'back overshoots');
  const between = sampleMotion([pt(0, { x: 0 }), pt(1, { x: 1, ease: 'expo.out' })], 0.5, pt(0));
  assert.ok(between.x > 0.9, 'sampling uses the curve');
});

test('arc motion: on gives every way a gentle bend, off makes them straight; one way\'s bend is kept in range', () => {
  const three = [pt(0, { x: 0.2 }), pt(1, { x: 0.5 }), pt(2, { x: 0.8, curve: 2 })];
  assert.deepEqual(M.setArc(three, true).map((p) => p.curve ?? 0), [0, 1, 2], 'a bend already set stays');
  assert.deepEqual(M.setArc(three, false).map((p) => p.curve ?? 0), [0, 0, 0]);
  assert.equal(M.setCurve(three, 0, 2.54)[1].curve, 2.5);
  assert.equal(M.setCurve(three, 1, 9)[2].curve, 3);
  assert.equal(M.setCurve(three, 1, undefined)[2].curve, 1, 'its Reset: the gentle default');
  assert.deepEqual(M.setCurve(three, 5, 1), three, 'no such way: nothing changes');
  const [a] = M.toGsap(three, frame, '#a');
  assert.equal(a.arcPath.enabled, true);
  assert.deepEqual(a.arcPath.segments.map((s) => s.curviness), [0, 2]);
});

test('a curved way is sampled where the runtime draws it, and a point added in it splits the bend', () => {
  const way = [pt(0, { x: 0.25, y: 0.5, ease: 'linear' }), pt(2, { x: 0.75, y: 0.5, curve: 2, ease: 'linear' })];
  const mid = sampleMotion(way, 1, pt(0), frame);
  // straight way 540 px along x; control 2/4 of that to its left (up on screen, -y); at half way 2·0.25 of it: 135 px
  assert.ok(Math.abs(mid.x - 0.5) < 1e-9);
  assert.ok(Math.abs(mid.y * 1920 - (960 - 135)) < 0.01, `${mid.y * 1920}`);
  const added = M.setAt(way, 1, 'opacity', 0.5, frame, pt(0));
  assert.deepEqual(added.map((p) => p.curve ?? 0), [0, 1, 1]);
  assert.ok(Math.abs(added[1].y * 1920 - 825) < 0.01, 'the new point sits on the curve');
});

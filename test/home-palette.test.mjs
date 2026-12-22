import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { paletteAt, MORNING, EVENING } = createRequire(import.meta.url)('../home/palette.js');

test('deep night and high noon are the end keyframes on both tracks', () => {
  assert.deepEqual(paletteAt(-40, true), MORNING[0].ramp, 'morning night');
  assert.deepEqual(paletteAt(-40, false), EVENING[0].ramp, 'evening night');
  assert.deepEqual(paletteAt(89, false), EVENING.at(-1).ramp, 'noon cap');
});

test('a keyframe altitude returns that keyframe exactly', () => {
  const sunset = EVENING.find((k) => k.altitude === 0);
  assert.deepEqual(paletteAt(0, false), sunset.ramp, 'sunset at 0 degrees');
});

test('between keyframes every channel sits between its neighbours', () => {
  const a = EVENING.find((k) => k.altitude === 0).ramp, b = EVENING.find((k) => k.altitude === 20).ramp;
  const mid = paletteAt(10, false);
  mid.forEach((tone, i) => tone.forEach((v, c) => {
    assert.ok(v >= Math.min(a[i][c], b[i][c]) && v <= Math.max(a[i][c], b[i][c]), `tone ${i} channel ${c} in range`);
  }));
});

test('morning and evening differ at the horizon', () => {
  assert.notDeepEqual(paletteAt(0, true), paletteAt(0, false), 'dawn is not sunset');
});

test('night and noon are shared by both tracks so the day loops without a jump', () => {
  assert.deepEqual(MORNING[0].ramp, EVENING[0].ramp, 'same night');
  assert.deepEqual(MORNING.at(-1).ramp, EVENING.at(-1).ramp, 'same noon');
});

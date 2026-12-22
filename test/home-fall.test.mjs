import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { offset, DURATION } = createRequire(import.meta.url)('../home/fall.js');

test('nothing moves at the start and everything is gone at the end', () => {
  for (const col of [0, 40, 159]) {
    assert.equal(offset(0, col, 160), 0, `column ${col} starts still`);
    assert.ok(offset(DURATION, col, 160) >= 1080, `column ${col} is off screen at ${DURATION} ms`);
  }
  assert.equal(DURATION, 600, 'spec: 600 ms');
});

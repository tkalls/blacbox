import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const koi = createRequire(import.meta.url)('../home/koi-core.js');

test('the trio layout gives three koi of keycap tiles inside the stage grid', () => {
  for (const t of [0, 7.3, 61]) {
    const f = koi.field({ W: 1920, H: 1080, cellW: 18, t, layout: 'trio' });
    assert.equal(f.fish, 3, 'three koi');
    assert.ok(f.cells.length > 200, `enough tiles to read as fish at t=${t}`);
    assert.ok(f.cells.every((c) => c.gx >= 0 && c.gx < f.cols && c.gy >= 0 && c.gy < f.rows), 'tiles on the grid');
    assert.ok(f.cells.every((c) => koi.RAMP.includes(c.ch)), 'characters from the ramp');
  }
});

test('the third koi swims a different loop from the first two', () => {
  const f = koi.field({ W: 1920, H: 1080, cellW: 18, t: 5, layout: 'trio' });
  const centre = (i) => { const cs = f.cells.filter((c) => c.fish === i); return cs.reduce((s, c) => s + c.gx, 0) / cs.length; };
  assert.ok([0, 1, 2].every((i) => f.cells.some((c) => c.fish === i)), 'all three are drawn');
  assert.notEqual(Math.round(centre(2)), Math.round(centre(0)), 'not stacked on the first koi');
});

test('the school layout: six koi stay inside the screen, spread out, and still reach near every edge', () => {
  const near = { left: false, right: false, top: false, bottom: false };
  const centres = new Set();
  for (let t = 0; t < 900; t += 5) {
    const f = koi.field({ W: 1920, H: 1080, cellW: 16, t, layout: 'school', speed: 0.1, count: 6 });
    assert.equal(f.fish, 6, 'six koi');
    for (const c of f.cells) {
      assert.ok(c.gx >= 1 && c.gx <= f.cols - 2 && c.gy >= 1 && c.gy <= f.rows - 2, `cell ${c.gx},${c.gy} touches the edge at t=${t}`);
      if (c.gx < 14) near.left = true;
      if (c.gx > f.cols - 15) near.right = true;
      if (c.gy < 12) near.top = true;
      if (c.gy > f.rows - 13) near.bottom = true;
    }
    if (t === 20) for (let i = 0; i < 6; i++) {
      const cs = f.cells.filter((c) => c.fish === i);
      centres.add(`${Math.round(cs.reduce((s, c) => s + c.gx, 0) / cs.length / 10)},${Math.round(cs.reduce((s, c) => s + c.gy, 0) / cs.length / 10)}`);
    }
  }
  assert.deepEqual(near, { left: true, right: true, top: true, bottom: true }, 'the school uses the whole screen');
  assert.ok(centres.size >= 5, 'the koi are spread out, not stacked');
});

test('a packed koi frame unpacks to the same tiles, drawn the same way', () => {
  const { cells } = koi.field({ W: 1920, H: 1080, cellW: 18, t: 40, layout: 'school', speed: 0.1, count: 6 });
  const back = koi.unpack(koi.pack(cells));
  const look = (k) => [k.gx, k.gy, k.ch, Boolean(k.patch), koi.kind(k.level), k.level > 0.45];
  assert.ok(cells.length > 300, 'a full frame');
  assert.equal(new Set(koi.RAMP).size, koi.RAMP.length, 'every ramp character is distinct, so its number is enough');
  assert.deepEqual(back.map(look), cells.map(look), 'position, character, patch and key style survive');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { cropTo169 } from '../home/build-lib.mjs';
const require = createRequire(import.meta.url);
const { horizonRows } = require('../home/horizon.js');
const { describe, weatherUrl } = require('../home/weather.js');

function picture(w, h, ridge) {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, land = y >= ridge(x);
    const c = land ? [90, 50, 30] : [120 + y, 170 + y / 2, 220];
    px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255;
  }
  return px;
}

test('the horizon follows a mountain line, not the sky gradient', () => {
  const w = 60, h = 40, ridge = (x) => 20 - Math.round(8 * Math.exp(-((x - 30) ** 2) / 60));
  const rows = horizonRows(picture(w, h, ridge), w, h);
  for (const x of [5, 30, 55]) assert.ok(Math.abs(rows[x] - ridge(x)) <= 1, `column ${x}: ${rows[x]} near ${ridge(x)}`);
});

test('a column that is sky to the bottom has no horizon', () => {
  const rows = horizonRows(picture(10, 20, () => 99), 10, 20);
  assert.ok(rows.every((r) => r === 20), 'horizon at the bottom edge');
});

test('weather codes say what to show and whether it rains', () => {
  assert.deepEqual(describe(0), { text: 'Clear', rain: false }, 'clear');
  assert.deepEqual(describe(2), { text: 'Partly cloudy', rain: false }, 'partly cloudy');
  assert.deepEqual(describe(61), { text: 'Cloudy', rain: true }, 'rain reads as cloudy, never rain');
  assert.deepEqual(describe(53), { text: 'Cloudy', rain: true }, 'drizzle reads as cloudy');
  assert.equal(describe(81).rain, true, 'showers');
  assert.equal(describe(95).rain, true, 'thunderstorm');
  assert.equal(describe(1234).text, '', 'unknown code shows nothing');
  assert.match(weatherUrl(51.48, 0), /^https:\/\/api\.open-meteo\.com\/v1\/forecast\?latitude=51\.48&longitude=0&current=temperature_2m,weather_code/, 'Open-Meteo URL');
});

test('wallpapers crop to 16:9 keeping the top, or the middle when too wide', () => {
  assert.deepEqual(cropTo169(4896, 3264), { width: 4896, height: 2754, x: 0, y: 0 }, 'tall: keep the top');
  assert.deepEqual(cropTo169(8000, 2000), { width: 3556, height: 2000, x: 2222, y: 0 }, 'wide: keep the middle');
});

test('a soft sky-to-mountain edge (Mars) is still found', () => {
  const w = 20, h = 60, px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = Math.max(0, Math.min(1, (y - 20) / 4)); // the colour changes over four rows from row 20
    const c = [130 + 20 * t, 122 - 16 * t, 83 - 22 * t];
    px.set([...c, 255], (y * w + x) * 4);
  }
  const rows = horizonRows(px, w, h);
  assert.ok(rows[10] >= 18 && rows[10] <= 26, `horizon ${rows[10]} near row 20`);
});

test('a photo can be cropped tighter and anchored low, so a low subject clears the app row', () => {
  assert.deepEqual(cropTo169(11324, 5016, { zoom: 0.6, anchor: 'bottom' }), { width: 5351, height: 3010, x: 2987, y: 2006 }, 'wide panorama, zoomed in from the bottom');
  assert.deepEqual(cropTo169(9996, 6628, { anchor: 'bottom' }), { width: 9996, height: 5623, x: 0, y: 1005 }, 'tall photo, bottom instead of top');
  assert.deepEqual(cropTo169(4896, 3264), { width: 4896, height: 2754, x: 0, y: 0 }, 'default unchanged');
});

test('a flat ridge across the digits may hide only a sliver of them', () => {
  const { fitClock } = require('../home/horizon.js');
  const rows = new Float32Array(480).fill(100); // land from screen y 400 all the way across
  const { top, depth } = fitClock(rows, 480, 270);
  const hidden = (top + 46 + 276 - 400) / 276;
  assert.ok(hidden <= 0.1, `at most a tenth of the digits hidden, got ${hidden.toFixed(2)}`);
  assert.ok(depth, 'still tucked behind the land');
});

test('a single peak may bite deeper into one digit but not past a third', () => {
  const { fitClock } = require('../home/horizon.js');
  const rows = new Float32Array(480).fill(250);
  for (let x = 230; x < 250; x++) rows[x] = 90; // a narrow peak in the middle
  const { top } = fitClock(rows, 480, 270);
  const hiddenAtPeak = (top + 46 + 276 - 360) / 276;
  assert.ok(hiddenAtPeak > 0.1 && hiddenAtPeak <= 0.3, `peak hides ${hiddenAtPeak.toFixed(2)} of the digits`);
});

test('land filling the whole frame (from orbit) leaves the clock clear', () => {
  const { fitClock } = require('../home/horizon.js');
  assert.deepEqual(fitClock(new Float32Array(480).fill(5), 480, 270), { top: 48, depth: false }, 'top, no depth');
});

test('smoothing removes the steps from the horizon', () => {
  const { smooth } = require('../home/horizon.js');
  const stairs = Int16Array.from({ length: 40 }, (_, x) => Math.floor(x / 8) * 8);
  const s = smooth(stairs);
  const jumps = [...s].slice(5, 35).map((v, i, a) => (i ? Math.abs(v - a[i - 1]) : 0));
  assert.ok(Math.max(...jumps) < 2, `largest jump ${Math.max(...jumps).toFixed(2)} px instead of 8`);
});

test('the clock tint follows the photo hue and stays pastel', async () => {
  const { tintOf } = (await import('../home/horizon.js')).default ?? (await import('../home/horizon.js'));
  const px = (r, g, b) => new Uint8ClampedArray([r, g, b, 255, r, g, b, 255]);
  assert.equal(tintOf(px(120, 120, 120)), '0 0%', 'a grey sky gives plain white');
  const [h, s] = tintOf(px(40, 90, 200)).split(' ');
  assert.ok(Number(h) > 200 && Number(h) < 240, `a blue sky gives a blue hue (got ${h})`);
  assert.ok(parseInt(s) <= 30, `saturation is held pastel (got ${s})`);
});

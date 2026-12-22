import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { sunTimes, altitude } = createRequire(import.meta.url)('../home/sun.js');
const AT = { lat: 51.48, lon: 0 }; // Greenwich
const utc = (d) => d.getUTCHours() * 60 + d.getUTCMinutes();

test('Greenwich at midwinter matches published times within 3 minutes', () => {
  const { sunrise, sunset } = sunTimes(new Date(Date.UTC(2026, 11, 21, 12)), AT.lat, AT.lon);
  assert.ok(Math.abs(utc(sunrise) - (8 * 60 + 4)) <= 3, `sunrise ${utc(sunrise)} near 08:04`);
  assert.ok(Math.abs(utc(sunset) - (15 * 60 + 53)) <= 3, `sunset ${utc(sunset)} near 15:53`);
});

test('June days are longer than December days in the north, shorter in the south', () => {
  const len = (month, lat) => { const s = sunTimes(new Date(Date.UTC(2026, month, 21, 12)), lat, AT.lon); return s.sunset - s.sunrise; };
  assert.ok(len(5, AT.lat) > len(11, AT.lat), 'northern hemisphere');
  assert.ok(len(5, -AT.lat) < len(11, -AT.lat), 'southern hemisphere');
});

test('sun altitude: about 15 degrees at midwinter noon and 62 at midsummer, near 0 at sunset, below at midnight', () => {
  const at = (month, hour) => altitude(new Date(Date.UTC(2026, month, 21, hour)), AT.lat, AT.lon);
  assert.ok(Math.abs(at(11, 12) - 15.1) < 1.5, `midwinter noon ${at(11, 12).toFixed(1)} near 15.1`);
  assert.ok(Math.abs(at(5, 12) - 62) < 1.5, `midsummer noon ${at(5, 12).toFixed(1)} near 62`);
  const { sunset } = sunTimes(new Date(Date.UTC(2026, 11, 21, 12)), AT.lat, AT.lon);
  assert.ok(Math.abs(altitude(sunset, AT.lat, AT.lon) + 0.833) < 0.7, 'sunset is where the centre sits 0.833 below the horizon');
  assert.ok(at(11, 0) < -50, 'midnight is deep night');
});

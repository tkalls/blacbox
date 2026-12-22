import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { setFor, pick } = createRequire(import.meta.url)('../home/sets.js');
import { shouldOpenHome } from '../src/power-lib.mjs';

const walls = [
  { file: 'a.jpg', set: 'day' }, { file: 'b.jpg', set: 'day' },
  { file: 'c.jpg', set: 'golden' }, { file: 'd.jpg', set: 'golden' }, { file: 'e.jpg', set: 'golden' },
];

test('the sun picks the set: day high, golden near the horizon, night below', () => {
  assert.equal(setFor(40), 'day', 'high sun');
  assert.equal(setFor(12.1), 'day', 'just above 12');
  assert.equal(setFor(5), 'golden', 'low sun');
  assert.equal(setFor(-7.9), 'golden', 'just after sunset');
  assert.equal(setFor(-8.1), 'night', 'dark');
});

test('an empty night set falls back to golden, then day', () => {
  const d = new Date(2026, 11, 20);
  assert.equal(pick(walls, 'night', d).set, 'golden', 'no night photos yet');
  assert.equal(pick(walls.filter((w) => w.set === 'day'), 'night', d).set, 'day', 'only day photos');
  assert.equal(pick([], 'day', d), null, 'nothing at all');
});

test('the photo changes every five minutes and holds in between', () => {
  const at = (h, m, s = 0) => pick(walls, 'golden', new Date(2026, 11, 20, h, m, s)).file;
  assert.equal(at(18, 0), at(18, 4, 59), 'same photo inside one five-minute slot');
  assert.notEqual(at(18, 4, 59), at(18, 5), 'the next slot shows another photo');
  assert.equal(pick(walls, 'golden', new Date(2026, 11, 20, 18, 0), 0, 10).file, pick(walls, 'golden', new Date(2026, 11, 20, 18, 9), 0, 10).file, 'the slot length can be set');
});

const many = Array.from({ length: 60 }, (_, i) => ({ file: `n${i}.jpg`, set: 'night' }));
const evening = (day) => Array.from({ length: 60 }, (_, i) => pick(many, 'night', new Date(2026, 11, day, 18, i * 5)).file);

test('every photo of a set is shown once before any comes back, across a whole evening', () => {
  assert.equal(new Set(evening(20)).size, 60, '60 slots, 60 different photos');
});

test('each day has its own order, and the order never changes within the day', () => {
  assert.notDeepEqual(evening(20), evening(21), 'a new order the next day');
  assert.deepEqual(evening(20), evening(20), 'a restart in the evening carries on with the same order');
  const next = (day) => { const e = evening(day); return e[(e.indexOf('n7.jpg') + 1) % 60]; };
  assert.ok(new Set([20, 21, 22, 23, 24].map(next)).size >= 4, 'what follows a given photo differs from day to day');
});

test('open Family Home only when the TV has just come on and something else is in front', () => {
  assert.equal(shouldOpenHome({ prev: 'off', now: 'Active', appId: 'com.webos.app.home' }), true, 'power-on into LG home');
  assert.equal(shouldOpenHome({ prev: 'off', now: 'Active', appId: 'netflix' }), true, 'power-on resumed Netflix');
  assert.equal(shouldOpenHome({ prev: 'off', now: 'Active', appId: 'com.blacbox.familyhome' }), false, 'already there');
  assert.equal(shouldOpenHome({ prev: 'Active Standby', now: 'Active', appId: 'com.webos.app.home' }), true, 'from quick-start standby');
  assert.equal(shouldOpenHome({ prev: 'Screen Off', now: 'Active', appId: 'spotify-beehive' }), false, 'waking from screen-off keeps the music app');
  assert.equal(shouldOpenHome({ prev: 'ScreenOff', now: 'Active', appId: 'spotify-beehive' }), false, 'same, other spelling');
  assert.equal(shouldOpenHome({ prev: 'Active', now: 'Active', appId: 'com.webos.app.home' }), false, 'pressing Home later is left alone');
  assert.equal(shouldOpenHome({ prev: 'off', now: 'Screen Saver', appId: 'com.webos.app.home' }), false, 'not on yet');
});

test('each wake moves to the next photo in the set, wrapping round', () => {
  const d = new Date(2026, 11, 20);
  const seen = [0, 1, 2, 3].map((shift) => pick(walls, 'golden', d, shift).file);
  assert.equal(new Set(seen.slice(0, 3)).size, 3, 'three wakes, three different golden photos');
  assert.equal(seen[3], seen[0], 'the fourth wake wraps back to the first');
});

test('after the Mac has slept, the watcher forgets what it saw, so a TV already on is not taken for a power-on', async () => {
  const { stateAfterGap } = await import('../src/power-lib.mjs');
  assert.equal(stateAfterGap('off', 4000), 'off', 'normal loop keeps the last state');
  assert.equal(stateAfterGap('off', 45000), 'unknown', 'a long gap means the Mac slept: start fresh');
  assert.equal(shouldOpenHome({ prev: stateAfterGap('off', 45000), now: 'Active', appId: 'netflix' }), false, 'Mac wakes during Netflix: leave it');
});

test('Home from another app goes to Family Home; Home from Family Home is left on LG home', async () => {
  const { shouldRedirectHome } = await import('../src/power-lib.mjs');
  const LG = 'com.webos.app.home';
  assert.equal(shouldRedirectHome('netflix', LG), true, 'Home pressed in Netflix');
  assert.equal(shouldRedirectHome('youtube.leanback.v4', LG), true, 'Home pressed in YouTube');
  assert.equal(shouldRedirectHome('com.blacbox.familyhome', LG), false, 'Home pressed in Family Home: LG home on purpose');
  assert.equal(shouldRedirectHome(LG, LG), false, 'already on LG home');
  assert.equal(shouldRedirectHome('com.palmdts.devmode', LG), false, 'the Developer Mode renewal returning home');
  assert.equal(shouldRedirectHome(undefined, LG), false, 'nothing known before: leave it');
  assert.equal(shouldRedirectHome('netflix', 'youtube.leanback.v4'), false, 'switching apps is not Home');
});

test("LG's screensaver starting is the moment to show the koi instead, once per screensaver", async () => {
  const { shouldShowKoi, isOn } = await import('../src/power-lib.mjs');
  assert.equal(shouldShowKoi({ prev: 'Active', now: 'Screen Saver' }), true, 'screensaver just started');
  assert.equal(shouldShowKoi({ prev: 'Screen Saver', now: 'Screen Saver' }), false, 'already handled');
  assert.equal(shouldShowKoi({ prev: 'unknown', now: 'Screen Saver' }), true, 'watcher started during a screensaver');
  assert.equal(shouldShowKoi({ prev: 'Active', now: 'Active' }), false, 'nothing idle');
  assert.equal(isOn('Screen Saver'), true, 'a screensaver means the TV is on (keep the Mac awake)');
  assert.equal(isOn('off'), false, 'off is off');
});

test('LG home left alone for 5 minutes gives way to the koi', async () => {
  const { shouldRestFromLgHome } = await import('../src/power-lib.mjs');
  assert.equal(shouldRestFromLgHome('com.webos.app.home', 'Active', 5 * 60000), true, 'five quiet minutes on LG home');
  assert.equal(shouldRestFromLgHome('com.webos.app.home', 'Active', 4 * 60000), false, 'not yet');
  assert.equal(shouldRestFromLgHome('netflix', 'Active', 60 * 60000), false, 'apps are left to LG\'s own screensaver');
  assert.equal(shouldRestFromLgHome('com.webos.app.home', 'Screen Off', 10 * 60000), false, 'screen off for music stays off');
});

test('the screensaver starts the koi once, whether the subscription or the poll sees it first', async () => {
  const { koiTrigger } = await import('../src/power-lib.mjs');
  const fire = koiTrigger();
  assert.equal(fire('Active'), false, 'nothing idle');
  assert.equal(fire('Screen Saver'), true, 'the subscription sees the screensaver start');
  assert.equal(fire('Screen Saver'), false, 'the poll a moment later does not open it again');
  assert.equal(fire(undefined), false, 'a payload without a state is ignored');
  assert.equal(fire('Active'), false, 'woken up');
  assert.equal(fire('Screen Saver'), true, 'the next screensaver starts the koi again');
});

test('a quiet room gets a new photo each minute, and none just before the koi', () => {
  const { quietTurns } = createRequire(import.meta.url)('../home/sets.js'), koi = 180000;
  assert.deepEqual([0, 59000, 60000, 119000, 120000, 179000].map((q) => quietTurns(q, koi)), [0, 0, 1, 1, 2, 2], 'at one minute and at two');
  assert.equal(quietTurns(400000, koi), 2, 'the third would land on the koi');
  assert.equal(quietTurns(4000, 5000), 0, 'a short test setting shows the koi, not photos');
});

test('a photo changes only when nobody is pressing, well after the last one and well before the koi', () => {
  const { mayChange } = createRequire(import.meta.url)('../home/sets.js'), koi = 180000;
  assert.equal(mayChange(60000, koi, 60000), true, 'a quiet minute');
  assert.equal(mayChange(5000, koi, 60000), false, 'someone just pressed a button');
  assert.equal(mayChange(154000, koi, 30000), false, 'the last change was half a minute ago');
  assert.equal(mayChange(178000, koi, 60000), false, 'the koi are due');
});

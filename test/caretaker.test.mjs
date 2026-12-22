import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { renewDue } from '../src/power-lib.mjs';
import { start, ownAddress } from '../src/caretaker.mjs';

const H = 3600000, sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('Developer Mode is renewed daily under the koi, and after a week whenever the screen is free', () => {
  const now = 100 * 24 * H;
  assert.equal(renewDue({ last: now - 21 * H, now, resting: true, free: true }), true, 'a day old, koi on');
  assert.equal(renewDue({ last: now - 21 * H, now, resting: false, free: true }), false, 'a day old, someone at the home screen');
  assert.equal(renewDue({ last: now - 170 * H, now, resting: false, free: true }), true, 'a week old, home screen free');
  assert.equal(renewDue({ last: now - 800 * H, now, resting: false, free: false }), false, 'never over a film');
});

test('finds the TV on its own network', () => {
  const lo = { address: '127.0.0.1', family: 'IPv4', internal: true };
  assert.equal(ownAddress({ lo: [lo], wlan0: [{ address: 'fe80::1', family: 'IPv6', internal: false }, { address: '192.168.1.9', family: 'IPv4', internal: false }] }), '192.168.1.9', 'the Wi-Fi address');
  assert.throws(() => ownAddress({ lo: [lo] }), /not on the network yet/, 'Wi-Fi still starting: try again later');
});

// A stand-in for the TV: records launches and lets the test press buttons.
function fakeTv(status) {
  const subs = {}, launched = [];
  const launch = async (id, params) => { launched.push(params ? `${id} ${JSON.stringify(params)}` : id); if (status.obeys) status.appId = id; };
  return { launched, launch, press: (what, p) => subs[what](p), open: async () => {
    if (status.refuses) throw new Error('TV refused register: connection closed');
    return {
    closed: () => false, close: () => {}, status: async () => ({ ...status }), launch,
    subscribe: (uri, _, fn) => { subs[uri.includes('Foreground') ? 'front' : 'power'] = fn; },
  }; } };
}

test('power-on, Home, the screensaver and a slow TV each get the right answer', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'caretaker-')), status = { power: 'Active', appId: 'netflix' }, tv = fakeTv(status);
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ renewed: Date.now() }));
  const caretaker = start({ dir, open: tv.open, launch: tv.launch, tickMs: 100 });
  await sleep(50);
  assert.deepEqual(tv.launched, [], 'starting up during Netflix leaves Netflix alone');
  tv.press('power', { state: 'Active' });
  assert.deepEqual(tv.launched, [], 'a repeated "Active" is not a power-on');
  tv.press('front', { appId: 'com.webos.app.home' }); await sleep(20);
  assert.deepEqual(tv.launched, ['com.blacbox.familyhome'], 'Home pressed in Netflix');
  tv.press('front', { appId: 'com.blacbox.familyhome' }); tv.press('front', { appId: 'com.webos.app.home' }); await sleep(20);
  assert.equal(tv.launched.length, 1, 'Home pressed in Family Home shows LG home');
  tv.press('power', { state: 'Screen Saver' }); await sleep(20);
  assert.equal(tv.launched[1], 'com.blacbox.familyhome {"rest":1}', 'LG screensaver becomes the koi');
  tv.press('power', { state: 'Active Standby' }); tv.press('front', { appId: 'com.webos.app.hdmi1' }); status.appId = 'com.webos.app.hdmi1';
  tv.press('power', { state: 'Active' }); await sleep(50);
  assert.equal(tv.launched[2], 'com.blacbox.familyhome', 'switched on into an HDMI box');
  caretaker.stop();
});

test('a TV switched off while Family Home was showing gets it back at power-on', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'caretaker-')), status = { power: 'Active', appId: 'com.blacbox.familyhome' }, tv = fakeTv(status);
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ renewed: Date.now() }));
  const caretaker = start({ dir, open: tv.open, launch: tv.launch, tickMs: 200 });
  t.after(() => caretaker.stop());
  await sleep(50);
  tv.press('front', { appId: '' }); tv.press('power', { state: 'Active Standby' }); status.appId = '';
  tv.press('power', { state: 'Active' }); await sleep(50);
  assert.deepEqual(tv.launched, ['com.blacbox.familyhome'], 'nothing is in front of a TV that was off, whatever was there before');
});

test('a TV hung on its screensaver question is freed once, and only from the home screen', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'caretaker-')), status = { power: 'Active', appId: 'netflix' }, tv = fakeTv(status);
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ renewed: Date.now() }));
  const caretaker = start({ dir, open: tv.open, launch: tv.launch, tickMs: 20, stuckMs: 60 });
  t.after(() => caretaker.stop());
  await sleep(30);
  tv.press('power', { state: 'Active', processing: 'Screen Saver Ready' }); await sleep(150);
  assert.deepEqual(tv.launched, [], 'Netflix is left alone');
  status.appId = 'com.blacbox.familyhome'; await sleep(200);
  assert.deepEqual(tv.launched, ['com.webos.app.screensaver'], 'freed from the home screen, once');
});

test('a caretaker started while the TV is off opens Family Home at switch-on', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'caretaker-')), status = { power: 'Active', appId: 'com.webos.app.hdmi1', refuses: true, obeys: true }, tv = fakeTv(status);
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ renewed: Date.now() }));
  const caretaker = start({ dir, open: tv.open, launch: tv.launch, tickMs: 20 });
  t.after(() => caretaker.stop());
  await sleep(120);
  assert.deepEqual(tv.launched, [], 'the TV is still off and turns every connection away');
  status.refuses = false; await sleep(120);
  assert.deepEqual(tv.launched, ['com.blacbox.familyhome'], 'switched on hours later, into an HDMI box');
});

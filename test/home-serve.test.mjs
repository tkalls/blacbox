import fs from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeSettings, staticPath, canLaunch, wifiPayload, parseQrAscii, liquidSvg } from '../home/serve-lib.mjs';

test('qrencode ASCII parses into a square grid of modules', () => {
  const grid = parseQrAscii('##  ##\n  ##  \n##  ##\n');
  assert.deepEqual(grid, [[true, false, true], [false, true, false], [true, false, true]], 'two characters per module');
});

test('liquid QR rounds a lone module and fills the inside corner of an L', () => {
  const lone = liquidSvg([[true]], { quiet: 0 });
  assert.match(lone, /A0\.5,0\.5/, 'a lone module has rounded corners');
  const ell = liquidSvg([[true, false], [true, true]], { quiet: 0 });
  assert.match(ell, /M1,1L1,0\.5A0\.5,0\.5 0 0 0 1\.5,1Z/, 'the empty cell gets a fillet in its bottom-left corner');
  assert.match(ell, /^<svg [^>]*viewBox="0 0 2 2"/, 'viewBox matches the grid');
});

test('local settings override defaults, objects merge, lists replace', () => {
  const m = mergeSettings({ koi: { count: 20, cell: 12 }, buttons: [1, 2] }, { koi: { count: 30 }, buttons: [3] });
  assert.deepEqual(m, { koi: { count: 30, cell: 12 }, buttons: [3] }, 'merged');
});

test('static paths cannot leave the home folder', () => {
  assert.equal(staticPath('/srv/home', '/app.js'), '/srv/home/app.js', 'plain file');
  assert.equal(staticPath('/srv/home', '/../serve-lib.mjs'), null, 'parent refused');
  assert.equal(staticPath('/srv/home', '/settings.local.json'), null, 'secrets refused');
  assert.equal(staticPath('/srv/home', '/x.exe'), null, 'unknown types refused');
});

test('only buttons in the settings can be launched', () => {
  const s = { buttons: [{ title: 'Netflix', appId: 'netflix' }] };
  assert.equal(canLaunch(s, 'netflix'), true, 'listed');
  assert.equal(canLaunch(s, 'com.webos.app.settings'), false, 'not listed');
});

test('Wi-Fi payload escapes the characters the format reserves', () => {
  assert.equal(wifiPayload('Home;Net', 'p:a\\ss'), 'WIFI:T:WPA;S:Home\\;Net;P:p\\:a\\\\ss;;', 'escaped');
});

test('control-centre apps can be launched too, nothing else', async () => {
  const { canLaunch } = await import('../home/serve-lib.mjs');
  const s = { buttons: [{ appId: 'netflix' }], controls: { apps: [{ appId: 'com.webos.app.hdmi1' }] } };
  assert.equal(canLaunch(s, 'com.webos.app.hdmi1'), true, 'HDMI 1 from the control centre');
  assert.equal(canLaunch(s, 'com.webos.app.hdmi3'), false, 'not listed');
});

test('picture changes accept only backlight 0-100 and known picture modes', async () => {
  const { pictureChange } = await import('../home/serve-lib.mjs');
  assert.deepEqual(pictureChange({ backlight: '80' }), { ok: true, settings: { backlight: '80' } }, 'backlight');
  assert.deepEqual(pictureChange({ pictureMode: 'cinema' }), { ok: true, settings: { pictureMode: 'cinema' } }, 'film mode');
  assert.equal(pictureChange({ backlight: '120' }).ok, false, 'too bright');
  const { everydayMode } = JSON.parse(fs.readFileSync(new URL('../home/settings.json', import.meta.url), 'utf8')).controls;
  assert.equal(pictureChange({ pictureMode: everydayMode }).ok, true, 'the mode Film switches back to is allowed');
  assert.equal(pictureChange({ pictureMode: 'standard' }).ok, false, 'LG calls Standard "normal" and silently ignores "standard"');
  assert.equal(pictureChange({ pictureMode: 'rm -rf' }).ok, false, 'unknown mode');
  assert.equal(pictureChange({ contrast: '50' }).ok, false, 'other settings refused');
  assert.equal(pictureChange({}).ok, false, 'empty');
});

test('sound changes accept only volume 0-100 and mute true/false', async () => {
  const { soundChange } = await import('../home/serve-lib.mjs');
  assert.deepEqual(soundChange({ volume: 20 }), { ok: true, volume: 20 }, 'volume');
  assert.deepEqual(soundChange({ mute: true }), { ok: true, mute: true }, 'mute');
  assert.equal(soundChange({ volume: 101 }).ok, false, 'too loud');
  assert.equal(soundChange({ volume: '20' }).ok, false, 'volume must be a number');
  assert.equal(soundChange({ mute: 'yes' }).ok, false, 'mute must be true or false');
  assert.equal(soundChange({ bass: 3 }).ok, false, 'nothing else');
  assert.equal(soundChange({}).ok, false, 'empty');
});

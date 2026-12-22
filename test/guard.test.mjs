import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkScreenChange, checkKeys } from '../src/guard.mjs';

test('blocks while a video app is in front', () => {
  const r = checkScreenChange({ power: 'Active', appId: 'netflix' });
  assert.equal(r.ok, false, 'netflix in front must block');
  assert.match(r.reason, /netflix/, 'reason names the app');
});

test('blocks every video app installed on the TV', () => {
  for (const appId of ['youtube.leanback.v4', 'amazon', 'com.apple.appletv', 'org.jellyfin.webos', 'cdp-30', 'spotify-beehive']) {
    assert.equal(checkScreenChange({ power: 'Active', appId }).ok, false, `${appId} must block`);
  }
});

test('blocks any HDMI input by prefix', () => {
  assert.equal(checkScreenChange({ power: 'Active', appId: 'com.webos.app.hdmi2' }).ok, false, 'HDMI 2 must block');
});

test('allows the home screen', () => {
  assert.equal(checkScreenChange({ power: 'Active', appId: 'com.webos.app.home' }).ok, true, 'home is safe');
});

test('fails closed when the app is unknown', () => {
  assert.equal(checkScreenChange({ power: 'Active', appId: undefined }).ok, false, 'unknown app must block');
});

test('blocks when the screen is not on', () => {
  assert.equal(checkScreenChange({ power: 'Screen Off', appId: 'com.webos.app.home' }).ok, false, 'screen off must block');
});

test('force overrides every block', () => {
  assert.equal(checkScreenChange({ power: 'Active', appId: 'netflix', force: true }).ok, true, 'force passes');
});

test('a configured list replaces the default list', () => {
  const watching = ['com.webos.app.home'];
  assert.equal(checkScreenChange({ power: 'Active', appId: 'com.webos.app.home', watching }).ok, false, 'configured app blocks');
  assert.equal(checkScreenChange({ power: 'Active', appId: 'netflix', watching }).ok, true, 'default list no longer applies');
});

test('button names: known pass, unknown and empty fail', () => {
  assert.equal(checkKeys(['HOME', 'UP', 'ENTER']).ok, true, 'known buttons pass');
  const bad = checkKeys(['HOME', 'JUMP']);
  assert.equal(bad.ok, false, 'unknown button fails');
  assert.match(bad.reason, /JUMP/, 'reason names the bad button');
  assert.equal(checkKeys([]).ok, false, 'no buttons fails');
});

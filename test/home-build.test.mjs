import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appInfo, APP_FILES, SERVICE_FILES, SERVICE_SRC, settingsScript } from '../home/build-lib.mjs';

const HOME = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'home');

test('the package carries every script and stylesheet the page loads', () => {
  const html = fs.readFileSync(path.join(HOME, 'index.html'), 'utf8');
  const loaded = [...html.matchAll(/(?:src|href)="([^":]+\.(?:js|css))"/g)].map((m) => m[1]);
  assert.ok(loaded.length >= 9, 'found the page assets');
  for (const f of loaded) assert.ok(APP_FILES.includes(f) || f === 'settings.js', `${f} is packaged or generated`);
  for (const f of APP_FILES) assert.ok(fs.existsSync(path.join(HOME, f)), `${f} exists`);
  assert.ok(!APP_FILES.some((f) => /serve|local|\.mjs$/.test(f)), 'no server code or local secrets in the list');
});

test('the app manifest names the app and lets Back reach the page', () => {
  const info = appInfo('0.1.0');
  assert.equal(info.id, 'com.blacbox.familyhome', 'app id');
  assert.equal(info.type, 'web', 'web app');
  assert.equal(info.main, 'index.html', 'entry page');
  assert.equal(info.disableBackHistoryAPI, true, 'Back goes to the page');
  assert.equal(info.handlesRelaunch, true, 'a running Family Home is resumed, not reloaded');
  assert.equal(info.noSplashOnLaunch, false, 'our own black covers the last app at once, instead of LG home showing for 5 s while the page loads');
  assert.ok(APP_FILES.includes(info.splashBackground), 'the black is packaged, or the TV shows its grey default');
  assert.equal(info.spinnerOnLaunch, false, 'no spinner');
  assert.match(info.version, /^\d+\.\d+\.\d+$/, 'version format');
});

test('settings travel as a script the page can load from local files', () => {
  const s = settingsScript({ koi: { cell: 18 } });
  assert.equal(s, 'window.BLACBOX_SETTINGS = {"koi":{"cell":18}};\n', 'assigns a global');
});

test('every script the page loads parses', async () => {
  const vm = await import('node:vm');
  for (const f of APP_FILES.filter((n) => n.endsWith('.js'))) {
    assert.doesNotThrow(() => new vm.Script(fs.readFileSync(path.join(HOME, f), 'utf8'), { filename: f }), `${f} parses`);
  }
});

test('the caretaker carries every file it imports, and its names match the app', () => {
  const SRC = path.join(HOME, '..', 'src');
  for (const f of SERVICE_SRC) for (const [, dep] of fs.readFileSync(path.join(SRC, f), 'utf8').matchAll(/from '\.\/([^']+)'/g)) assert.ok(SERVICE_SRC.includes(dep), `${f} needs ${dep}`);
  for (const f of SERVICE_FILES) assert.ok(fs.existsSync(path.join(HOME, 'service', f)), `${f} exists`);
  const id = JSON.parse(fs.readFileSync(path.join(HOME, 'service', 'services.json'), 'utf8')).id;
  assert.ok(id.startsWith(`${appInfo('0.1.0').id}.`), 'webOS only accepts a service named after its app');
  assert.equal(JSON.parse(fs.readFileSync(path.join(HOME, 'service', 'package.json'), 'utf8')).name, id, 'same name in both files');
});

test('Family Home needs no computer: nothing in the app points at one', () => {
  const app = fs.readFileSync(path.join(HOME, 'app.js'), 'utf8');
  assert.doesNotMatch(app, /launchServer|:8800/, 'no address of the Mac');
});

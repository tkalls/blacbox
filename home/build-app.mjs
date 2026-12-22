// Builds dist/familyhome/, the folder ares-package turns into the TV app. It can hold the Wi-Fi password, so dist/ is git-ignored.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mergeSettings, parseQrAscii, liquidSvg, wifiPayload } from './serve-lib.mjs';
import { appInfo, APP_FILES, SERVICE_FILES, SERVICE_SRC, settingsScript } from './build-lib.mjs';
import { readKey } from '../src/config.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(ROOT, '..', 'dist', 'familyhome');
const ICON = path.join(ROOT, 'app-icon.png');
const VERSION = JSON.parse(fs.readFileSync(path.resolve(ROOT, '..', 'package.json'), 'utf8')).version;

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
for (const f of APP_FILES) fs.copyFileSync(path.join(ROOT, f), path.join(OUT, f));

const settings = [readJson(path.join(ROOT, 'assets.json')), readJson(path.join(ROOT, 'settings.local.json'))]
  .reduce(mergeSettings, readJson(path.join(ROOT, 'settings.json')));
for (const dir of ['icons', 'wallpapers', 'thumbs']) {
  if (fs.existsSync(path.join(ROOT, dir))) fs.cpSync(path.join(ROOT, dir), path.join(OUT, dir), { recursive: true });
}
fs.writeFileSync(path.join(OUT, 'settings.js'), settingsScript(settings));

if (settings.wifi?.name && settings.wifi?.password) {
  const ascii = execFileSync('qrencode', ['-t', 'ASCII', '-l', 'H', '-m', '0', wifiPayload(settings.wifi.name, settings.wifi.password)], { encoding: 'utf8' });
  fs.writeFileSync(path.join(OUT, 'wifi.svg'), liquidSvg(parseQrAscii(ascii)));
}

execFileSync('sips', ['-z', '80', '80', ICON, '--out', path.join(OUT, 'icon.png')], { stdio: 'ignore' });
execFileSync('sips', ['-z', '130', '130', ICON, '--out', path.join(OUT, 'largeIcon.png')], { stdio: 'ignore' });
fs.writeFileSync(path.join(OUT, 'appinfo.json'), JSON.stringify(appInfo(VERSION), null, 2) + '\n');

// The caretaker. It talks to the TV with the same pairing key as this Mac, so its folder is private like the rest of dist/.
const SERVICE = path.resolve(OUT, '..', 'familyhome-service');
const key = readKey();
if (!key) throw new Error('Not paired with the TV yet, so the caretaker could not work. Run: node bin/tv.mjs pair');
fs.rmSync(SERVICE, { recursive: true, force: true });
fs.mkdirSync(path.join(SERVICE, 'src'), { recursive: true });
fs.mkdirSync(path.join(SERVICE, 'config'), { recursive: true });
for (const f of SERVICE_FILES) fs.copyFileSync(path.join(ROOT, 'service', f), path.join(SERVICE, f));
for (const f of SERVICE_SRC) fs.copyFileSync(path.resolve(ROOT, '..', 'src', f), path.join(SERVICE, 'src', f));
fs.writeFileSync(path.join(SERVICE, 'config', 'client-key'), key);

console.log(`Built ${OUT} (version ${VERSION}${settings.wifi?.name ? ', with Wi-Fi' : ', no Wi-Fi set'}, with the caretaker)`);

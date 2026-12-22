import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mergeSettings, staticPath, canLaunch, wifiPayload, typeOf, parseQrAscii, liquidSvg, pictureChange, soundChange } from './serve-lib.mjs';
import { settingsScript } from './build-lib.mjs';
import { runTool, Refusal } from '../src/tools.mjs';
import { connect } from '../src/tv.mjs';
import { picture as setPicture, screenOff as setScreenOff } from '../src/controls.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 8800);

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
}
const settings = () => [readJson(path.join(ROOT, 'assets.json')), readJson(path.join(ROOT, 'settings.local.json'))]
  .reduce(mergeSettings, readJson(path.join(ROOT, 'settings.json')));

function makeQr() {
  const wifi = settings().wifi ?? {};
  const out = path.join(ROOT, 'wifi.svg');
  fs.rmSync(out, { force: true }); // never leave a code for an old network behind
  if (!wifi.name || !wifi.password) return;
  execFile('qrencode', ['-t', 'ASCII', '-l', 'H', '-m', '0', wifiPayload(wifi.name, wifi.password)], (e, stdout) => {
    if (e) return console.error(`qrencode failed: ${e.message}`);
    fs.writeFileSync(out, liquidSvg(parseQrAscii(stdout)));
  });
}

// The TV app runs from local files (origin "null"), so its fallback POST to /launch is cross-origin.
const CORS = { 'access-control-allow-origin': 'null', 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type' };

function send(res, code, body, type = 'application/json', extra = {}) {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', ...extra });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function readBody(req) {
  let text = '';
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 4096) throw new Error('Request too large.');
  }
  return text;
}

// The control centre's fallback for brightness and film mode when the TV app can't change them itself.
async function picture(req, res) {
  let tv;
  try {
    let change = null;
    if (req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return send(res, 400, { error: 'Send JSON.' }, undefined, CORS); }
      change = pictureChange(body);
      if (!change.ok) return send(res, 400, { error: change.reason }, undefined, CORS);
    }
    tv = await connect();
    const settings = await setPicture(tv, change?.settings);
    return send(res, 200, { settings }, undefined, CORS);
  } catch (e) {
    return send(res, 502, { error: e.message }, undefined, CORS);
  } finally { tv?.close(); }
}

// Volume and mute for the control centre, and turning the picture off while sound keeps playing.
async function sound(req, res) {
  let tv;
  try {
    let change = null;
    if (req.method === 'POST') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return send(res, 400, { error: 'Send JSON.' }, undefined, CORS); }
      change = soundChange(body);
      if (!change.ok) return send(res, 400, { error: change.reason }, undefined, CORS);
    }
    tv = await connect();
    if (change?.volume !== undefined) await tv.setVolume(change.volume);
    if (change?.mute !== undefined) await tv.request('ssap://audio/setMute', { mute: change.mute });
    const s = await tv.status();
    return send(res, 200, { volume: s.volume, muted: s.muted }, undefined, CORS);
  } catch (e) {
    return send(res, 502, { error: e.message }, undefined, CORS);
  } finally { tv?.close(); }
}

async function screenOff(req, res) {
  let tv;
  try {
    tv = await connect();
    await setScreenOff(tv);
    return send(res, 200, { ok: true }, undefined, CORS);
  } catch (e) {
    return send(res, 502, { error: e.message }, undefined, CORS);
  } finally { tv?.close(); }
}

async function launch(req, res) {
  let appId;
  try { appId = JSON.parse(await readBody(req)).appId; } catch { return send(res, 400, { error: 'Send JSON with an appId.' }, undefined, CORS); }
  if (!canLaunch(settings(), appId)) return send(res, 400, { error: `${appId} is not one of the home buttons.` }, undefined, CORS);
  try {
    const r = await runTool('tv_launch', { appId });
    return send(res, 200, { ok: true, text: r.text }, undefined, CORS);
  } catch (e) {
    return send(res, e instanceof Refusal ? 409 : 502, { error: e.message }, undefined, CORS);
  }
}

http.createServer(async (req, res) => {
  try {
    const url = req.url ?? '/';
    if (req.method === 'OPTIONS' && url === '/launch') return send(res, 204, '', 'text/plain', CORS);
    if (req.method === 'POST' && url === '/launch') return launch(req, res);
    if (req.method === 'OPTIONS' && url === '/picture') return send(res, 204, '', 'text/plain', CORS);
    if (url === '/picture' && (req.method === 'GET' || req.method === 'POST')) return picture(req, res);
    if (req.method === 'OPTIONS' && (url === '/sound' || url === '/screen-off')) return send(res, 204, '', 'text/plain', CORS);
    if (url === '/sound' && (req.method === 'GET' || req.method === 'POST')) return sound(req, res);
    if (url === '/screen-off' && req.method === 'POST') return screenOff(req, res);
    if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed.' });
    if (url.split('?')[0] === '/settings.js') return send(res, 200, settingsScript(settings()), 'text/javascript; charset=utf-8');
    const file = staticPath(ROOT, url);
    if (!file || !fs.existsSync(file)) return send(res, 404, { error: 'Not found.' });
    send(res, 200, fs.readFileSync(file), typeOf(file));
  } catch (e) {
    send(res, 500, { error: e.message });
  }
}).listen(PORT, '0.0.0.0', () => {
  makeQr();
  console.log(`Family Home on http://localhost:${PORT}/`);
});

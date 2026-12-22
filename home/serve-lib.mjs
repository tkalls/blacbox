import path from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mp4': 'video/mp4',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2',
};
const PRIVATE = new Set(['settings.local.json']);
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export const typeOf = (file) => TYPES[path.extname(file)];

export function mergeSettings(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over ?? {})) out[k] = isObject(v) && isObject(base?.[k]) ? mergeSettings(base[k], v) : v;
  return out;
}

export function staticPath(rootDir, urlPath) {
  let decoded;
  try { decoded = decodeURIComponent(urlPath.split('?')[0]); } catch { return null; }
  const file = path.resolve(rootDir, '.' + (decoded === '/' ? '/index.html' : decoded));
  if (!file.startsWith(rootDir + path.sep)) return null;
  if (PRIVATE.has(path.basename(file)) || !TYPES[path.extname(file)]) return null;
  return file;
}

export const canLaunch = (settings, appId) =>
  [...(settings.buttons ?? []), ...(settings.controls?.apps ?? [])].some((b) => b.appId === appId);

export { pictureChange } from '../src/controls.mjs';

// qrencode -t ASCII draws each module as two characters: "##" dark, "  " light.
export const parseQrAscii = (text) => text.split('\n').filter(Boolean)
  .map((line) => [...line.matchAll(/../g)].map((m) => m[0] === '##'));

// Joined, rounded modules: outer corners round where both neighbours are light; inside corners get a fillet.
export function liquidSvg(grid, { dark = '#2E1F4A', light = '#F3EEF5', quiet = 4 } = {}) {
  const n = grid.length;
  const on = (x, y) => x >= 0 && y >= 0 && x < n && y < n && grid[y][x];
  const r = 0.5;
  let d = '';
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (on(x, y)) {
        const tl = !on(x - 1, y) && !on(x, y - 1) ? r : 0, tr = !on(x + 1, y) && !on(x, y - 1) ? r : 0;
        const br = !on(x + 1, y) && !on(x, y + 1) ? r : 0, bl = !on(x - 1, y) && !on(x, y + 1) ? r : 0;
        d += `M${x + tl},${y}H${x + 1 - tr}A${tr},${tr} 0 0 1 ${x + 1},${y + tr}V${y + 1 - br}A${br},${br} 0 0 1 ${x + 1 - br},${y + 1}`
          + `H${x + bl}A${bl},${bl} 0 0 1 ${x},${y + 1 - bl}V${y + tl}A${tl},${tl} 0 0 1 ${x + tl},${y}Z`;
      } else {
        if (on(x - 1, y) && on(x, y - 1)) d += `M${x},${y}L${x + r},${y}A${r},${r} 0 0 0 ${x},${y + r}Z`;
        if (on(x + 1, y) && on(x, y - 1)) d += `M${x + 1},${y}L${x + 1},${y + r}A${r},${r} 0 0 0 ${x + 1 - r},${y}Z`;
        if (on(x + 1, y) && on(x, y + 1)) d += `M${x + 1},${y + 1}L${x + 1 - r},${y + 1}A${r},${r} 0 0 0 ${x + 1},${y + 1 - r}Z`;
        if (on(x - 1, y) && on(x, y + 1)) d += `M${x},${y + 1}L${x},${y + 1 - r}A${r},${r} 0 0 0 ${x + r},${y + 1}Z`;
      }
    }
  }
  const s = n + 2 * quiet;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-quiet} ${-quiet} ${s} ${s}">`
    + `<rect x="${-quiet}" y="${-quiet}" width="${s}" height="${s}" fill="${light}"/><path d="${d}" fill="${dark}"/></svg>`;
}

const escapeWifi = (s) => s.replace(/([\\;,:"])/g, '\\$1');
export const wifiPayload = (name, password) => `WIFI:T:WPA;S:${escapeWifi(name)};P:${escapeWifi(password)};;`;

// What the control centre may change about sound: the volume and mute, nothing else.
export function soundChange(body) {
  const keys = Object.keys(body ?? {});
  if (!keys.length) return { ok: false, reason: 'Nothing to change.' };
  const out = { ok: true };
  for (const k of keys) {
    if (k === 'volume' && Number.isInteger(body.volume) && body.volume >= 0 && body.volume <= 100) out.volume = body.volume;
    else if (k === 'mute' && typeof body.mute === 'boolean') out.mute = body.mute;
    else return { ok: false, reason: `Can't set ${k}.` };
  }
  return out;
}

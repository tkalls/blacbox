// Prepares what the page needs from outside the repo: wallpapers cropped to 1920x1080 (from ../wallpapers)
// and each button's real icon and brand colour fetched from the TV. Writes home/assets.json; all of it is git-ignored.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cropTo169 } from './build-lib.mjs';
import { connect } from '../src/tv.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SOURCE = path.resolve(ROOT, '..', 'wallpapers');
const settings = JSON.parse(fs.readFileSync(path.join(ROOT, 'settings.json'), 'utf8'));
const sips = (...args) => execFileSync('sips', args, { encoding: 'utf8' });

const sets = fs.existsSync(path.join(SOURCE, 'sets.json')) ? JSON.parse(fs.readFileSync(path.join(SOURCE, 'sets.json'), 'utf8')) : {};
const wallpapers = [];
const MADE = path.join(ROOT, 'wallpapers', '.made.json');
const made = fs.existsSync(MADE) ? JSON.parse(fs.readFileSync(MADE, 'utf8')) : {};
fs.mkdirSync(path.join(ROOT, 'wallpapers'), { recursive: true });
fs.mkdirSync(path.join(ROOT, 'thumbs'), { recursive: true });
for (const name of fs.existsSync(SOURCE) ? fs.readdirSync(SOURCE).filter((f) => /\.(jpe?g|png|heic)$/i.test(f)).sort() : []) {
  const src = path.join(SOURCE, name), out = path.join(ROOT, 'wallpapers', name.replace(/\.\w+$/, '.jpg'));
  const [w, h] = ['pixelWidth', 'pixelHeight'].map((k) => Number(sips('-g', k, src).match(new RegExp(`${k}: (\\d+)`))[1]));
  // sets.json gives a set name, or { set, zoom, anchor, credit }: a different crop, or the photographer's credit.
  const entry = typeof sets[name] === 'object' ? { ...sets[name] } : { set: sets[name] };
  if (entry.set && !['day', 'golden', 'night'].includes(entry.set)) { console.error(`${name}: unknown set "${entry.set}", using day`); entry.set = 'day'; }
  entry.zoom = Math.max(0.3, Math.min(1, Number(entry.zoom ?? 1) || 1));
  const c = cropTo169(w, h, entry);
  const thumb = path.join(ROOT, 'thumbs', path.basename(out));
  // Cropping every photo again took most of a three-minute install; one is redone only when it or its crop changes.
  const key = JSON.stringify([fs.statSync(src).mtimeMs, c]);
  if (made[name] !== key || !fs.existsSync(out) || !fs.existsSync(thumb)) {
    sips('-s', 'format', 'jpeg', '-c', String(c.height), String(c.width), '--cropOffset', String(c.y), String(c.x), src, '--out', out);
    sips('-z', '1080', '1920', '-s', 'formatOptions', '85', out, '--out', out);
    sips('-z', '180', '320', out, '--out', thumb);
    made[name] = key;
    fs.writeFileSync(MADE, JSON.stringify(made));
  }
  wallpapers.push({ file: `wallpapers/${path.basename(out)}`, thumb: `thumbs/${path.basename(out)}`, name: name.replace(/\.\w+$/, '').replace(/-/g, ' '), set: entry.set ?? 'day', ...(entry.credit ? { credit: entry.credit } : {}) });
}

const icons = {};
const wanted = new Set([...(settings.buttons ?? []), ...(settings.controls?.apps ?? [])].map((b) => b.appId));
try {
  const tv = await connect();
  try {
    const { launchPoints } = await tv.request('ssap://com.webos.applicationManager/listLaunchPoints');
    fs.mkdirSync(path.join(ROOT, 'icons'), { recursive: true });
    for (const a of launchPoints.filter((p) => wanted.has(p.id))) {
      const res = await fetch(a.largeIcon || a.icon, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) continue;
      const file = `icons/${a.id}.png`;
      fs.writeFileSync(path.join(ROOT, file), Buffer.from(await res.arrayBuffer()));
      icons[a.id] = { file, color: a.bgColor || a.iconColor || '#1d1220' };
    }
  } finally { tv.close(); }
} catch (e) {
  console.error(`Icons skipped (${e.message}); tiles will show titles.`);
}

fs.writeFileSync(path.join(ROOT, 'assets.json'), JSON.stringify({ wallpapers, icons }, null, 2) + '\n');
console.log(`Prepared ${wallpapers.length} wallpapers and ${Object.keys(icons).length} icons.`);

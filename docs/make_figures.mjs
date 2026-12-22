// Draws the figures in docs/img/ from the numbers measured on the TV. Each is an SVG, turned into a 2x PNG with headless Chrome
// so the fonts in docs/fonts/ are baked in. Needs Google Chrome.   node docs/make_figures.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const C = { bg: '#08090c', dot: '#171920', panel: '#12141a', edge: '#262a34', ink: '#f4f1ea', soft: '#a3a6b1', dim: '#6a6e7a', koi: '#ff6a3d', amber: '#ffc774', sky: '#8fd0dc' };
const b64 = (f) => fs.readFileSync(path.join(HERE, f)).toString('base64');
const text = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-size="${o.size ?? 17}" fill="${o.fill ?? C.ink}" font-weight="${o.weight ?? 400}" text-anchor="${o.anchor ?? 'start'}"${o.mono ? ` font-family="JetBrains Mono" letter-spacing="0.4"` : ''}>${s}</text>`;
const mono = (x, y, s, o = {}) => text(x, y, s, { size: 13, fill: C.soft, weight: 500, mono: true, ...o });
const rect = (x, y, w, h, fill, r = 4, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${extra}/>`;
const line = (x1, y1, x2, y2, stroke = C.edge, w = 1.5, extra = '') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${w}" ${extra}/>`;

function draw(name, label, w, h, body) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="Space Grotesk"><defs>
<pattern id="dots" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="12" cy="12" r="1" fill="${C.dot}"/></pattern>
<filter id="lift" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="14" stdDeviation="14" flood-color="#000" flood-opacity="0.55"/></filter></defs>
${rect(1, 1, w - 2, h - 2, C.bg, 22, `stroke="${C.edge}" stroke-width="1.5"`)}${rect(1, 1, w - 2, h - 2, 'url(#dots)', 22)}${mono(36, 46, label, { fill: C.dim })}${body}</svg>`;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fig-')), page = path.join(tmp, 'f.html');
  const face = (family, file) => `@font-face{font-family:"${family}";src:url(data:font/ttf;base64,${b64(`fonts/${file}`)});font-weight:300 700}`;
  fs.writeFileSync(page, `<!doctype html><meta charset="utf-8"><style>${face('Space Grotesk', 'SpaceGrotesk.ttf')}${face('JetBrains Mono', 'JetBrainsMono.ttf')}html,body{margin:0;background:transparent}svg{display:block}</style>${svg}`);
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--default-background-color=00000000', '--force-device-scale-factor=2', `--user-data-dir=${tmp}/c`, `--window-size=${w},${h}`, `--screenshot=${path.join(HERE, 'img', name)}`, `file://${page}`], { stdio: 'ignore' });
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(name);
}

// ---- 01: the clock stands between two copies of the photo
{
  const w = 400, h = 225, k = `0.86,-0.16,0,1`, sheet = (x, y, inner, edge) => `<g transform="matrix(${k},${x},${y})" filter="url(#lift)">${inner}${rect(0, 0, w, h, 'none', 0, `stroke="${edge}" stroke-width="1.5"`)}</g>`;
  const img = (f, type) => `<image href="data:image/${type};base64,${b64(`figures/${f}`)}" width="${w}" height="${h}"/>`;
  const clock = `<text x="${w / 2}" y="108" font-size="78" font-weight="600" letter-spacing="-3.5" text-anchor="middle" fill="#fff" font-family="system-ui">10:09</text>`;
  const at = (n) => [52 + n * 212, 178 + n * 26];
  const cap = (n, title, sub) => { const [x, y] = at(n); return `<circle cx="${x + 12}" cy="${y + 274}" r="13" fill="${n === 1 ? C.koi : C.panel}" stroke="${n === 1 ? C.koi : C.dim}"/>${mono(x + 12, y + 279, n + 1, { anchor: 'middle', fill: n === 1 ? '#000' : C.ink, weight: 700 })}${text(x + 36, y + 280, title, { size: 17, weight: 600 })}${mono(x + 36, y + 302, sub, { size: 12 })}`; };
  draw('01-layers.png', 'fig. 01 / one photo, two sheets', 1200, 600,
    sheet(...at(0), img('photo.jpg', 'jpeg'), '#3b4350') + sheet(...at(1), rect(0, 0, w, h, 'rgba(255,255,255,0.05)', 0) + clock, C.koi) + sheet(...at(2), rect(0, 0, w, h, 'rgba(255,255,255,0.02)', 0) + img('land.png', 'png'), '#3b4350')
    + cap(0, 'the photo', 'painted once') + cap(1, 'the clock', 'real text') + cap(2, 'the land', 'cut out along the skyline')
    + text(870, 262, '=', { size: 40, fill: C.dim, weight: 500, anchor: 'middle' })
    + `<g filter="url(#lift)"><image href="data:image/jpeg;base64,${b64('figures/result.jpg')}" x="900" y="170" width="264" height="148.5"/></g>${rect(900, 170, 264, 148.5, 'none', 0, `stroke="#3b4350" stroke-width="1.5"`)}`
    + text(900, 352, 'the clock stands', { size: 17, fill: C.soft }) + text(900, 376, 'behind the mountain', { size: 17, fill: C.soft }));
}

// ---- 02: opening, three cold starts before and three after. Milliseconds: page shown, picture there.
{
  const X = (ms) => 236 + ms * 0.1, bars = (y, rows, colour, wait) => rows.map(([shown, done], n) => { const yy = y + n * 34; return rect(X(0), yy, X(shown) - X(0), 22, '#1c1f28', 5) + rect(X(shown), yy, X(done) - X(shown), 22, wait, 5) + `<circle cx="${X(done)}" cy="${yy + 11}" r="8" fill="${colour}"/>` + mono(X(done) + 18, yy + 16, `${(done / 1000).toFixed(1)} s`, { fill: colour, weight: 700, size: 14 }); }).join('');
  let grid = ''; for (let s = 0; s <= 9; s++) grid += line(X(s * 1000), 92, X(s * 1000), 398, '#1a1d25', 1) + mono(X(s * 1000), 424, s, { anchor: 'middle', fill: C.dim });
  draw('02-opening.png', 'fig. 02 / opening the app, three times each', 1200, 500, grid
    + text(200, 146, 'before', { anchor: 'end', size: 20, weight: 600, fill: C.soft }) + mono(200, 170, 'opacity: 0', { anchor: 'end' })
    + bars(112, [[4383, 7674], [5294, 8307], [5130, 8232]], C.koi, 'rgba(255,106,61,0.34)')
    + text(200, 296, 'after', { anchor: 'end', size: 20, weight: 600 }) + mono(200, 320, 'opacity: 0.003', { anchor: 'end' })
    + bars(262, [[664, 1806], [676, 2131], [2637, 4687]], C.sky, 'rgba(143,208,220,0.34)')
    + rect(236, 452, 16, 12, '#1c1f28', 3) + mono(262, 463, 'the TV hides the page') + rect(470, 452, 16, 12, '#7d5646', 3) + mono(496, 463, 'shown, but still black') + `<circle cx="706" cy="458" r="6" fill="${C.ink}"/>` + mono(722, 463, 'picture on screen') + mono(1164, 463, 'seconds', { anchor: 'end', fill: C.dim }));
}

// ---- 03: 60 drawings a second on a 50-a-second screen
{
  const n = 18, X = (i) => 220 + i * 51, sq = (i, y, on) => on ? rect(X(i), y, 38, 38, '#232733', 8) + mono(X(i) + 19, y + 24, i + 1, { anchor: 'middle', fill: C.ink }) : rect(X(i), y, 38, 38, 'none', 8, `stroke="${C.koi}" stroke-width="2" stroke-dasharray="4 4"`) + mono(X(i) + 19, y + 24, '×', { anchor: 'middle', fill: C.koi, size: 18, weight: 700 });
  const row = (y, f) => Array.from({ length: n }, (_, i) => sq(i, y, f(i))).join('');
  draw('03-every-sixth.png', 'fig. 03 / every sixth frame', 1200, 420,
    text(186, 124, 'the app draws', { anchor: 'end', size: 18, weight: 600 }) + mono(186, 146, '60 a second', { anchor: 'end' }) + row(104, () => true)
    + text(186, 212, 'the TV shows', { anchor: 'end', size: 18, weight: 600 }) + mono(186, 234, '50 a second', { anchor: 'end', fill: C.koi }) + row(192, (i) => i % 6 !== 5)
    + rect(220, 278, 905, 96, C.panel, 14, `stroke="${C.edge}"`) + mono(246, 312, 'the fix', { fill: C.koi, weight: 700 })
    + text(246, 342, 'Play a tiny 60-a-second clip behind the page for 2.5 seconds. The TV switches itself to 60.', { size: 17, fill: C.soft }));
}

// ---- 04: late frames in one photo change
{
  const grid = (x, y, total, late, colour) => Array.from({ length: total }, (_, i) => rect(x + (i % 22) * 21, y + Math.floor(i / 22) * 21, 16, 16, i < late ? colour : '#20242e', 4)).join('');
  const side = (x, title, how, total, late, worst, colour) => text(x, 104, title, { size: 22, weight: 600, fill: colour === C.sky ? C.ink : C.soft }) + mono(x, 128, how) + grid(x, 150, total, late, colour)
    + text(x, 378, `${late} late`, { size: 34, weight: 600, fill: colour }) + mono(x + 150, 376, `of ${total} frames`) + mono(x, 408, `longest freeze ${worst} s`);
  draw('04-dissolve.png', 'fig. 04 / one photo becoming the next, measured on the TV', 1200, 450,
    side(80, 'before', 'filters and masks redone every frame', 156, 46, '0.43', C.koi) + side(650, 'after', 'painted once, then only opacity moves', 174, 2, '0.07', C.sky) + line(600, 92, 600, 408));
}

// ---- 05: the caretaker
{
  const rows = [['the TV switches on', 'opens the home screen'], ['Home is pressed in another app', 'comes back to the home screen'], ['LG’s screensaver wants to start', 'lets the koi swim instead'], ['once a day, while nobody is looking', 'renews Developer Mode for the app']];
  const y = (n) => 106 + n * 82, box = (x, yy, w, s, hot) => rect(x, yy, w, 54, C.panel, 14, `stroke="${hot ? '#5a3527' : C.edge}" stroke-width="1.5"`) + text(x + 24, yy + 33, s, { size: 18, fill: hot ? C.ink : C.soft });
  draw('05-caretaker.png', 'fig. 05 / the caretaker', 1200, 470,
    rows.map(([a, b], n) => `<path d="M 404 ${y(n) + 27} C 450 ${y(n) + 27}, 450 256, 496 256" fill="none" stroke="#343946" stroke-width="2"/><path d="M 684 256 C 726 256, 726 ${y(n) + 27}, 768 ${y(n) + 27}" fill="none" stroke="${C.koi}" stroke-width="2"/><circle cx="768" cy="${y(n) + 27}" r="4" fill="${C.koi}"/>` + box(44, y(n), 360, a) + box(772, y(n), 388, b, true)).join('')
    + rect(496, 196, 188, 120, C.koi, 22) + text(590, 246, 'caretaker', { anchor: 'middle', size: 23, weight: 700, fill: '#160a05' }) + mono(590, 272, 'runs on the TV', { anchor: 'middle', fill: '#4a1d0d', size: 12.5 }) + mono(590, 291, 'no computer needed', { anchor: 'middle', fill: '#4a1d0d', size: 12.5 }));
}

// Lab harness: launch a TV app, attach Chrome's inspector, trace what the TV really showed, stop if a person shows up.
import { spawn, execFileSync } from 'node:child_process';
import { connect } from '../../src/tv.mjs';

// The TV has 1.2 GB in all. If free memory runs low, close the lab app and stop, before the TV starts to thrash.
export const memory = [];
let mon = null;
export function watchMemory(floorMb = 80) {
  if (mon) return;
  mon = spawn('ares-device', ['-d', 'tv', '-r', '-t', '2'], { stdio: ['ignore', 'pipe', 'ignore'] });
  process.on('exit', () => mon.kill());
  mon.stdout.on('data', (d) => { for (const m of String(d).matchAll(/^memory\s+\d+\s+\d+\s+\d+\s+\d+\s+\d+\s+(\d+)/gm)) {
    const mb = Math.round(m[1] / 1024); memory.push(mb);
    if (mb < floorMb) { console.error(`STOP: only ${mb} MB free on the TV, closing the lab`); try { execFileSync('ares-launch', ['-d', 'tv', '--close', 'com.blacbox.lab'], { stdio: 'pipe', timeout: 8000 }); } catch { /* gone */ } process.exit(3); }
  } });
}
export const LAB = 'com.blacbox.lab', HOME = 'com.blacbox.familyhome';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let base = null;
// A person is there if the volume, mute or app in front changed without us.
export async function personCheck(apps = [LAB, HOME, 'com.webos.app.home', '', undefined]) {
  const tv = await connect(); let s; try { s = await tv.status(); } finally { tv.close(); }
  base ??= { volume: s.volume, muted: s.muted };
  const why = [];
  if (s.power !== 'Active') why.push(`power ${s.power}`);
  if (s.volume !== base.volume) why.push(`volume ${base.volume}→${s.volume}`);
  if (s.muted !== base.muted) why.push(`muted ${s.muted}`);
  if (!apps.includes(s.appId)) why.push(`app ${s.appId}`);
  if (why.length) { console.error('STOP, someone may be using the TV:', why.join(', ')); process.exit(2); }
  return s;
}
export async function launch(app, params, close = [LAB, HOME]) {
  await personCheck();
  // Straight to the new app first, then close the others: closing first lands on LG home and wakes the Mac's watcher.
  if (close.includes(app)) try { execFileSync('ares-launch', ['-d', 'tv', '--close', app], { stdio: 'pipe' }); await sleep(2500); /* LG home comes up now; launching sooner leaves it on top */ } catch { /* not running */ }
  execFileSync('ares-launch', ['-d', 'tv', app, ...(params ? ['-p', JSON.stringify(params)] : [])], { stdio: 'pipe' });
  await sleep(1500);
  for (const other of close.filter((a) => a !== app)) try { execFileSync('ares-launch', ['-d', 'tv', '--close', other], { stdio: 'pipe' }); } catch { /* not running */ }
}
export async function inspector(app) {
  const child = spawn('ares-inspect', ['-d', 'tv', app], { stdio: ['ignore', 'pipe', 'pipe'] });
  const url = await new Promise((res, rej) => {
    let b = ''; const t = setTimeout(() => rej(new Error('no inspector')), 20000);
    child.stdout.on('data', (d) => { b += d; const m = b.match(/ws=(localhost:\d+\/devtools\/page\/[A-F0-9]+)/); if (m) { clearTimeout(t); res('ws://' + m[1]); } });
  });
  const ws = new WebSocket(url); await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('ws')); });
  let id = 0, ev = [], done; const wait = new Map();
  ws.onmessage = (m) => { const r = JSON.parse(m.data); if (r.id) { wait.get(r.id)?.(r); wait.delete(r.id); } else if (r.method === 'Tracing.dataCollected') ev.push(...r.params.value); else if (r.method === 'Tracing.tracingComplete') done?.(); };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  return {
    send,
    async eval(expression, ms = 12000) { const r = await Promise.race([send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }), sleep(ms).then(() => null)]); if (!r) throw new Error('no answer from the page: ' + expression.slice(0, 60)); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result?.result?.value; },
    async traceStart(cats = ['cc', 'benchmark', 'viz', 'gpu', 'blink.user_timing']) { ev = []; const r = await send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { recordMode: 'recordUntilFull', includedCategories: cats, excludedCategories: ['*'] } }); if (r.error) throw new Error(JSON.stringify(r.error)); },
    async traceEnd() { const c = new Promise((r) => { done = r; }); await send('Tracing.end'); await Promise.race([c, sleep(25000)]); return ev; },
    close() { ws.close(); child.kill(); },
  };
}
// Opens a lab page. When the lab is already in front it only changes page, so nothing closes and the Mac's watcher stays quiet.
export async function open(page = 'bench', q = '', fresh = false) {
  const s = await personCheck();
  if (fresh || s.appId !== LAB) await launch(LAB, { page, q });
  watchMemory();
  const i = await inspector(LAB);
  const at = await i.eval('location.pathname.split("/").pop() + location.search').catch(() => '');
  if (at === `${page}.html${q ? '?' + q : ''}`) return i; // already there: reloading a page with a live pond froze the TV (2026-12-22)
  await i.eval('window.bye?.()'); await sleep(600);
  if (!at.startsWith(page)) await i.eval(`location.replace('${page}.html${q ? '?' + q : ''}')`).catch(() => {});
  for (let k = 0; k < 40; k++) { await sleep(200); if (await i.eval(`document.readyState === 'complete' && location.pathname.endsWith('/${page}.html')`).catch(() => false)) return i; }
  throw new Error(`${page} did not load`);
}
// Moves the TV's output to 60 Hz: a tiny 60 fps clip, full screen behind the page, for 2.5 s. It holds until a 50 Hz source plays.
export const to60 = async (i, src = 'v60.mp4') => { const r = await i.eval(`(async()=>{const v=document.createElement('video');v.muted=true;v.loop=true;v.src='${src}';v.style.cssText='position:absolute;left:0;top:0;width:1920px;height:1080px;z-index:-1';document.body.insertBefore(v,document.body.firstChild);try{await v.play()}catch(e){v.remove();return String(e)}await new Promise(r=>setTimeout(r,2500));v.remove();return 'ok'})()`); await sleep(500); return r; };
export const stats = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), p = (q) => +s[Math.min(s.length - 1, Math.floor(q * s.length))].toFixed(1); return { n: a.length, fps: +(1000 / (a.reduce((x, y) => x + y, 0) / a.length)).toFixed(1), p50: p(0.5), p95: p(0.95), max: +s.at(-1).toFixed(1), late: a.filter((x) => x > 25).length }; };

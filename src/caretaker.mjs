// The caretaker: a small program that lives on the TV and looks after Family Home, so no computer has to be at home.
// It opens Family Home at power-on and when Home is pressed in another app, puts the koi over LG's screensaver, keeps
// Developer Mode from running out, and does the picture mode and screen-off for the control centre.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SmallWebSocket } from './ws.mjs';
import { connect } from './tv.mjs';
import { checkScreenChange } from './guard.mjs';
import { shouldOpenHome, shouldRedirectHome, shouldRestFromLgHome, koiTrigger, renewDue, ASLEEP } from './power-lib.mjs';
import { pictureChange, picture, screenOff } from './controls.mjs';
import { airplay } from './airplay.mjs';

globalThis.WebSocket ??= SmallWebSocket;
const HOME_APP = 'com.blacbox.familyhome', DEVMODE = 'com.palmdts.devmode', SAVER = 'com.webos.app.screensaver', LOG_MAX = 200000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The TV turns its own internal address (127.0.0.1) away as an "invalid origin", so go in by its address on the home network,
// looked up each time because the router may hand out a new one.
export function ownAddress(nets = os.networkInterfaces()) {
  const a = Object.values(nets).flat().find((n) => n && !n.internal && n.family === 'IPv4');
  if (!a) throw new Error('the TV is not on the network yet');
  return a.address;
}

// `launch` opens an app over the TV's internal line. The network route went unanswered for 18 s after a night's sleep.
export function start({ dir, launch, open = connect, tickMs = 5000, stuckMs = 20000 }) {
  let stopped = false;
  const LOG = path.join(dir, 'caretaker.log'), STATE = path.join(dir, 'state.json');
  const log = (line) => { try { if (fs.existsSync(LOG) && fs.statSync(LOG).size > LOG_MAX) fs.renameSync(LOG, `${LOG}.old`); fs.appendFileSync(LOG, `${new Date().toISOString()} ${line}\n`); } catch { /* a full disk must not stop the caretaker */ } };
  const state = (() => { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return {}; } })();
  const save = () => { try { fs.writeFileSync(STATE, JSON.stringify(state)); } catch (e) { log(`couldn't save state: ${e.message}`); } };

  let tv = null, connecting = null, power, front, frontSince = Date.now(), restingSince = null, openedAt = 0, askedAt = 0, waitingSince = null, busy = false, refused = false;
  const koiFor = koiTrigger();

  // One connection, shared by everything here and made again when the TV drops it.
  function link() {
    if (tv && !tv.closed()) return Promise.resolve(tv);
    if (refused) return Promise.reject(new Error('the TV no longer accepts the saved pairing'));
    connecting ??= Promise.resolve().then(() => open({ ip: ownAddress(), timeoutMs: 5000 })).then((t) => {
      tv = t;
      t.subscribe('ssap://com.webos.applicationManager/getForegroundAppInfo', {}, (p) => onFront(p.appId));
      t.subscribe('ssap://com.webos.service.tvpower/power/getPowerState', { subscribe: true }, (p) => { waitingSince = p.processing === 'Screen Saver Ready' ? waitingSince ?? Date.now() : null; onPower(p.state); });
      return t;
    }).catch((e) => {
      if (/no longer accepts/.test(e.message)) { refused = true; log(`${e.message}; not asking again, so no prompt keeps popping up`); } // asking again would show the family a prompt each time
      throw e;
    }).finally(() => { connecting = null; });
    return connecting;
  }

  async function openHome(why, params) {
    const began = askedAt = Date.now();
    try { await launch(HOME_APP, params); log(`${why}: asked for Family Home, the TV agreed after ${Date.now() - began} ms`); }
    catch (e) { log(`${why}: ${e.message}`); }
  }
  // Just after power-on the TV puts its last input back in front for a few seconds, and it ignores
  // launches meanwhile (two of three on 2026-12-22), so keep asking for about 11 seconds.
  async function switchedOn(why) {
    if (Date.now() - openedAt < 15000) return;
    openedAt = Date.now();
    for (const wait of [0, 1500, 1500, 1500, 1500, 2000, 3000]) {
      await sleep(wait);
      if (front === HOME_APP) return log(`${why}: Family Home in front after ${Date.now() - openedAt} ms`);
      await openHome(why);
    }
  }
  function onPower(now) {
    if (!now) return;
    const prev = power;
    power = now;
    if (now !== prev) log(`power ${prev ?? '?'} → ${now}`);
    if (ASLEEP.has(now)) front = undefined; // nothing is in front of a TV that is off, so what was there must not look like it still is at power-on
    if (shouldOpenHome({ prev, now, appId: front })) switchedOn(`switched on from ${prev}`);
    if (koiFor(now)) openHome('LG screensaver, koi instead', { rest: 1 });
  }
  function onFront(appId) {
    if (!appId || busy) return;
    if (shouldRedirectHome(front, appId) && Date.now() - openedAt > 15000) openHome(`Home from ${front}`);
    if (appId === HOME_APP && front !== HOME_APP && askedAt) { log(`Family Home in front ${Date.now() - askedAt} ms after it was asked for`); askedAt = 0; }
    if (appId !== front) { frontSince = Date.now(); if (appId !== HOME_APP) restingSince = null; }
    front = appId;
  }

  async function renew() {
    busy = true; // our own app changes are not someone pressing Home
    const resting = restingSince !== null;
    try {
      const t = await link();
      await t.launch(DEVMODE, { extend: true });
      await sleep(6000);
      state.renewed = Date.now(); save();
      log('Developer Mode extended');
      await launch(HOME_APP, resting ? { rest: 1 } : undefined);
    } catch (e) { log(`renewing failed: ${e.message}`); state.renewed = Math.max(state.renewed ?? 0, Date.now() - 19 * 3600000); } // try again in an hour, not every tick
    finally { await sleep(3000); busy = false; }
  }

  let trouble = '';
  async function tick() {
    try {
      const t = await link(), s = await t.status();
      onPower(s.power);
      onFront(s.appId);
      // Asked whether the screensaver may start and given no answer, the TV waits for good and then ignores "turn off"
      // (seen 2026-12-22). Starting the screensaver ends the wait, and it becomes the koi like any other.
      if (waitingSince && Date.now() - waitingSince > stuckMs && front === HOME_APP && !busy) { waitingSince = null; log('the TV hung waiting for its screensaver: starting it'); await t.launch(SAVER); }
      if (shouldRestFromLgHome(front, power, Date.now() - frontSince) && !busy) { frontSince = Date.now(); await openHome('LG home untouched for 5 minutes, koi instead', { rest: 1 }); }
      const resting = front === HOME_APP && restingSince !== null && Date.now() - restingSince > 5 * 60000;
      if (!busy && renewDue({ last: state.renewed, now: Date.now(), resting, free: front === HOME_APP && checkScreenChange({ power, appId: front }).ok })) await renew();
      trouble = '';
    } catch (e) {
      // The TV restarts us, or itself, while it is off, and an off TV turns the pairing away. Knowing nothing yet, that means "off".
      if (power === undefined && /connection closed/.test(e.message)) power = 'off';
      if (!refused && e.message !== trouble) log(`tick: ${trouble = e.message}`);
    }
  }
  (async () => {
    log(`caretaker started, TV up ${Math.round(os.uptime())} s, node ${process.version}`);
    while (!stopped) { await tick(); await sleep(tv && !tv.closed() ? tickMs : Math.min(tickMs, 2000)); }
  })();

  return {
    picture: async (body) => {
      const change = body && Object.keys(body).length ? pictureChange(body) : null;
      if (change && !change.ok) throw new Error(change.reason);
      return { settings: await picture(await link(), change?.settings) };
    },
    airplay: () => airplay(ownAddress()),
    screenOff: async () => { await screenOff(await link()); return {}; },
    resting: async ({ on }) => { restingSince = on ? restingSince ?? Date.now() : null; return {}; },
    renew: async () => { await renew(); return { renewed: state.renewed }; },
    health: async () => ({ up: Math.round(process.uptime()), tvUp: Math.round(os.uptime()), pid: process.pid, rssMb: Math.round(process.memoryUsage().rss / 1048576), power, front, renewed: state.renewed, log: fs.readFileSync(LOG, 'utf8').split('\n').slice(-25) }),
    stop: () => { stopped = true; tv?.close(); },
    log,
  };
}

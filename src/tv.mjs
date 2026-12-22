import { readConfig, readKey, writeKey } from './config.mjs';

// shortcut: the TV's certificate is self-signed and Node's WebSocket can't pin it, so TLS checks are off in this process, which only talks to the TV; upgrade by pinning the fingerprint.
process.env.NODE_TLS_REJECT_UNAUTHORIZED ??= '0';

export const PERMISSIONS = [
  'LAUNCH', 'LAUNCH_WEBAPP', 'APP_TO_APP', 'CLOSE', 'TEST_OPEN', 'TEST_PROTECTED',
  'CONTROL_AUDIO', 'CONTROL_DISPLAY', 'CONTROL_INPUT_JOYSTICK', 'CONTROL_INPUT_MEDIA_RECORDING',
  'CONTROL_INPUT_MEDIA_PLAYBACK', 'CONTROL_INPUT_TV', 'CONTROL_POWER', 'CONTROL_TV_SCREEN',
  'CONTROL_INPUT_TEXT', 'CONTROL_MOUSE_AND_KEYBOARD', 'READ_APP_STATUS', 'READ_CURRENT_CHANNEL',
  'READ_INPUT_DEVICE_LIST', 'READ_NETWORK_STATE', 'READ_RUNNING_APPS', 'READ_TV_CHANNEL_LIST',
  'READ_INSTALLED_APPS', 'READ_POWER_STATE', 'READ_COUNTRY_INFO', 'READ_SETTINGS', 'READ_UPDATE_INFO',
  'READ_LGE_SDX', 'READ_NOTIFICATIONS', 'WRITE_NOTIFICATION_TOAST', 'WRITE_NOTIFICATION_ALERT',
  'WRITE_SETTINGS', 'CAPTURE_SCREEN',
];
const MANIFEST = { manifestVersion: 1, appVersion: '1.0', permissions: PERMISSIONS };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function openSocket(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const timer = setTimeout(() => { ws.close(); reject(new Error('timeout')); }, timeoutMs);
    ws.onopen = () => { clearTimeout(timer); resolve(ws); };
    ws.onerror = () => { clearTimeout(timer); reject(new Error('socket error')); };
  });
}

function session(ws, timeoutMs) {
  const pending = new Map();
  let n = 0;
  ws.onmessage = (m) => {
    let msg;
    try { msg = JSON.parse(m.data); } catch { return; }
    pending.get(msg.id)?.(msg);
  };
  ws.onclose = () => {
    for (const p of pending.values()) p({ type: 'error', error: 'connection closed' });
    pending.clear();
  };
  const send = (msg, { wait = timeoutMs, until = () => true } = {}) => {
    const id = `q${n++}`;
    const what = msg.uri ?? msg.type;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`The TV didn't answer ${what} in time.`)); }, wait);
      pending.set(id, (reply) => {
        if (reply.type === 'error') { clearTimeout(timer); pending.delete(id); return reject(new Error(`TV refused ${what}: ${reply.error}`)); }
        if (!until(reply)) return;
        clearTimeout(timer); pending.delete(id); resolve(reply);
      });
      ws.send(JSON.stringify({ ...msg, id }));
    });
  };
  const request = async (uri, payload = {}) => {
    const reply = await send({ type: 'request', uri, payload });
    if (reply.payload?.returnValue === false) throw new Error(`TV refused ${uri}: ${reply.payload.errorText ?? 'no reason given'}`);
    return reply.payload ?? {};
  };
  // A subscription keeps its handler for every message the TV sends on it, until the connection closes.
  const subscribe = (uri, payload, onMessage) => {
    const id = `s${n++}`;
    pending.set(id, (msg) => { if (msg.type !== 'error') onMessage(msg.payload ?? {}); });
    ws.send(JSON.stringify({ type: 'subscribe', uri, payload, id }));
  };
  return { send, request, subscribe };
}

async function reach(ip, timeoutMs) {
  if (!ip) throw new Error('No TV address saved. Run: tv discover');
  try { return await openSocket(`wss://${ip}:3001`, timeoutMs); } catch {
    throw new Error(`Can't reach the TV at ${ip}. It may be off, or its address changed: run tv discover`);
  }
}

export async function connect({ ip = readConfig().ip, timeoutMs = 8000 } = {}) {
  const key = readKey();
  if (!key) throw new Error('Not paired yet. Run: tv pair (someone presses OK on the TV)');
  const ws = await reach(ip, timeoutMs);
  const { send, request, subscribe } = session(ws, timeoutMs);
  try {
    const reply = await send({ type: 'register', payload: { pairingType: 'PROMPT', 'client-key': key, manifest: MANIFEST } },
      { until: (r) => r.type === 'registered' || r.payload?.pairingType !== undefined });
    // A pairingType reply means the TV is showing an Allow prompt: the key is stale, and connect must never prompt on its own.
    if (reply.type !== 'registered') throw new Error('The TV no longer accepts the saved pairing. Run: tv pair (someone presses OK on the TV)');
  } catch (e) { ws.close(); throw e; }

  async function withPointer(frames, gapMs) {
    const { socketPath } = await request('ssap://com.webos.service.networkinput/getPointerInputSocket');
    const pointer = await openSocket(socketPath, timeoutMs);
    let dropped = false;
    pointer.onclose = pointer.onerror = () => { dropped = true; };
    try {
      for (const [i, frame] of frames.entries()) {
        if (i) await sleep(gapMs);
        if (dropped) throw new Error(`The TV closed the input connection after ${i} of ${frames.length} events.`);
        pointer.send(frame);
      }
      await sleep(150);
      if (dropped) throw new Error('The TV closed the input connection before the last event was confirmed sent.');
    } finally { pointer.onclose = pointer.onerror = null; pointer.close(); }
  }

  return {
    request,
    subscribe,
    closed: () => ws.readyState !== WebSocket.OPEN,
    async status() {
      const [power, front, vol] = await Promise.allSettled([
        request('ssap://com.webos.service.tvpower/power/getPowerState'),
        request('ssap://com.webos.applicationManager/getForegroundAppInfo'),
        request('ssap://audio/getVolume'),
      ]);
      const v = vol.value?.volumeStatus ?? vol.value;
      return { power: power.value?.state, appId: front.value?.appId || undefined, volume: v?.volume, muted: v?.muteStatus ?? v?.muted };
    },
    async apps() {
      const r = await request('ssap://com.webos.applicationManager/listLaunchPoints');
      return (r.launchPoints ?? []).map((a) => ({ id: a.id, title: a.title }));
    },
    // Newer firmware refuses some calls over this connection (401). The TV runs them for itself when they ride on a
    // notification that closes at once; the same route bscpylgtv uses. Nothing comes back, so callers read the result after.
    async luna(uri, params) {
      const p = { message: ' ', buttons: [{ label: '', onClick: uri, params }], onclose: { uri, params }, onfail: { uri, params } };
      const { alertId } = await request('ssap://system.notifications/createAlert', p);
      await sleep(500); // closing at once drops the call; measured on this TV, 2026-12-20
      await request('ssap://system.notifications/closeAlert', { alertId });
    },
    launch: (appId, params) => request('ssap://system.launcher/launch', params ? { id: appId, params } : { id: appId }),
    openUrl: (url) => request('ssap://system.launcher/open', { target: url }),
    toast: (message) => request('ssap://system.notifications/createToast', { message }),
    setVolume: (level) => request('ssap://audio/setVolume', { volume: level }),
    async screenshot() {
      const r = await request('ssap://tv/executeOneShot', { path: '/tmp/blacbox-shot.jpg', method: 'DISPLAY', format: 'JPG' });
      const res = await fetch(r.imageUri, { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) throw new Error(`The TV took the screenshot but serving it failed (${res.status}).`);
      return Buffer.from(await res.arrayBuffer());
    },
    keys: (names, gapMs = 300) => withPointer(names.map((name) => `type:button\nname:${name}\n\n`), gapMs),
    pointer: (frames) => withPointer(frames, 15),
    close: () => ws.close(),
  };
}

export async function pair({ ip = readConfig().ip } = {}) {
  const ws = await reach(ip, 8000);
  const { send } = session(ws, 8000);
  try {
    const reply = await send({ type: 'register', payload: { forcePairing: true, pairingType: 'PROMPT', manifest: MANIFEST } },
      { wait: 60000, until: (r) => r.type === 'registered' });
    const key = reply.payload?.['client-key'];
    if (typeof key !== 'string' || !key) throw new Error('The TV paired but sent no key. Try tv pair again.');
    writeKey(key);
  } finally { ws.close(); }
}

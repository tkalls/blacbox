import fs from 'node:fs';
import path from 'node:path';
import { connect } from './tv.mjs';
import { checkScreenChange, checkKeys } from './guard.mjs';
import { readConfig, writeConfig, shotsDir } from './config.mjs';
import { discover } from './discover.mjs';

export class Refusal extends Error {}

const FORCE = { type: 'boolean', description: "Interrupt even if someone is watching. Only when the owner has said it's fine." };
const text = (t) => ({ text: t });
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');
const KEEP_SHOTS = 50;
const STEP = 50;
const POINTER_NEEDS = { to: ['x', 'y'], move: ['dx', 'dy'], scroll: ['dy'], click: [] };

function checkPointer(a) {
  const need = POINTER_NEEDS[a.action];
  if (!need) return { ok: false, reason: 'action must be to, move, click or scroll.' };
  const missing = need.filter((k) => a[k] === undefined);
  if (missing.length) return { ok: false, reason: `${a.action} needs ${missing.join(' and ')}.` };
  if (a.action === 'to' && (a.x < 0 || a.x >= 960 || a.y < 0 || a.y >= 540)) return { ok: false, reason: 'x must be 0 to 959 and y 0 to 539 (screenshot pixels).' };
  if ([a.dx, a.dy].some((d) => d !== undefined && Math.abs(d) > 2000)) return { ok: false, reason: 'Moves are limited to 2000 per call.' };
  return { ok: true };
}

function moveFrames(dx, dy) {
  const frames = [];
  for (let x = dx, y = dy; x || y;) {
    const sx = Math.max(-STEP, Math.min(STEP, x));
    const sy = Math.max(-STEP, Math.min(STEP, y));
    frames.push(`type:move\ndx:${sx}\ndy:${sy}\ndown:0\n\n`);
    x -= sx; y -= sy;
  }
  return frames;
}

export function pointerFrames(a, scale = 2) {
  if (a.action === 'click') return ['type:click\n\n'];
  if (a.action === 'scroll') return [`type:scroll\ndx:0\ndy:${a.dy}\n\n`];
  if (a.action === 'move') return moveFrames(a.dx, a.dy);
  // The socket only takes relative moves, so park the cursor in the top-left corner (it clamps there) before moving to the target.
  return [...moveFrames(-2400, -1400), ...moveFrames(Math.round(a.x * scale), Math.round(a.y * scale))];
}

export function pruneShots(dir = shotsDir(), keep = KEEP_SHOTS) {
  const shots = fs.readdirSync(dir).filter((f) => /^shot-.*\.jpg$/.test(f)).sort();
  for (const f of shots.slice(0, Math.max(0, shots.length - keep))) fs.unlinkSync(path.join(dir, f));
}

export const TOOLS = [
  { name: 'tv_status', description: 'Read the TV: power state, the app in front, volume and mute. Never changes the screen.',
    schema: {}, run: async (tv) => text(JSON.stringify(await tv.status(), null, 2)) },
  { name: 'tv_screenshot', description: 'Screenshot the TV as a 960x540 JPEG. Protected video comes back black. Never changes the screen.',
    schema: {}, run: async (tv) => {
      const buf = await tv.screenshot();
      const file = path.join(shotsDir(), `shot-${stamp()}.jpg`);
      fs.writeFileSync(file, buf);
      pruneShots();
      return { text: `Saved ${file}`, file, image: { data: buf.toString('base64'), mimeType: 'image/jpeg' } };
    } },
  { name: 'tv_apps', description: 'List installed apps (id and title). Never changes the screen.',
    schema: {}, run: async (tv) => text((await tv.apps()).map((a) => `${a.id}  ${a.title}`).join('\n')) },
  { name: 'tv_launch', description: 'Open an app by id (see tv_apps). Refused while someone is watching.', screen: true,
    schema: { appId: { type: 'string' }, params: { type: 'object' } }, required: ['appId'],
    run: async (tv, a) => { await tv.launch(a.appId, a.params); return text(`Opened ${a.appId}.`); } },
  { name: 'tv_open_url', description: "Open an http(s) page in the TV's browser. Refused while someone is watching.", screen: true,
    schema: { url: { type: 'string' } }, required: ['url'],
    check: (a) => /^https?:\/\//.test(a.url) ? { ok: true } : { ok: false, reason: 'Only http and https addresses.' },
    run: async (tv, a) => { await tv.openUrl(a.url); return text(`Opened ${a.url}.`); } },
  { name: 'tv_keys', description: 'Press remote buttons in order (HOME, BACK, UP, DOWN, LEFT, RIGHT, ENTER, ...). Take a screenshot after to check. Refused while someone is watching.', screen: true,
    schema: { keys: { type: 'array', items: { type: 'string' } }, gapMs: { type: 'integer' } }, required: ['keys'],
    check: (a) => (a.gapMs !== undefined && (a.gapMs < 100 || a.gapMs > 3000)) ? { ok: false, reason: 'gapMs must be 100 to 3000.' } : checkKeys(a.keys),
    run: async (tv, a) => { await tv.keys(a.keys, a.gapMs); return text(`Pressed ${a.keys.join(' ')}.`); } },
  { name: 'tv_toast', description: 'Show a short message on the TV. Refused while someone is watching.', screen: true,
    schema: { message: { type: 'string' } }, required: ['message'],
    check: (a) => a.message.length <= 200 ? { ok: true } : { ok: false, reason: 'Keep the message under 200 characters.' },
    run: async (tv, a) => { await tv.toast(a.message); return text('Message shown.'); } },
  { name: 'tv_volume', description: 'Set the volume, 0 to 100. Refused while someone is watching.', screen: true,
    schema: { level: { type: 'integer' } }, required: ['level'],
    check: (a) => a.level >= 0 && a.level <= 100 ? { ok: true } : { ok: false, reason: 'Volume must be 0 to 100.' },
    run: async (tv, a) => { await tv.setVolume(a.level); return text(`Volume set to ${a.level}.`); } },
  { name: 'tv_pointer', description: "Drive the TV's own pointer, the one the Magic Remote moves: to (x, y in screenshot pixels, 960x540), move (dx, dy), click, scroll (dy). Take a screenshot after to see where it landed. Refused while someone is watching.", screen: true,
    schema: { action: { type: 'string' }, x: { type: 'integer' }, y: { type: 'integer' }, dx: { type: 'integer' }, dy: { type: 'integer' } }, required: ['action'],
    check: checkPointer,
    run: async (tv, a) => { await tv.pointer(pointerFrames(a, readConfig().pointerScale ?? 2)); return text(`Pointer ${a.action} done.`); } },
  { name: 'tv_discover', description: "Find the TV on the Wi-Fi and save its address. Use when the TV can't be reached.", noTv: true,
    schema: {}, run: async () => { const ip = await discover(); writeConfig({ ip }); return text(`Found the TV at ${ip} and saved it.`); } },
];

const TYPE = {
  string: (v) => typeof v === 'string' && v.length > 0,
  integer: Number.isInteger,
  boolean: (v) => typeof v === 'boolean',
  object: (v) => v !== null && typeof v === 'object' && !Array.isArray(v),
  array: (v) => Array.isArray(v) && v.every((x) => typeof x === 'string'),
};
const TYPE_NAME = { string: 'non-empty text', integer: 'a whole number', boolean: 'true or false', object: 'an object', array: 'a list of text' };
const propsOf = (tool) => (tool.screen ? { ...tool.schema, force: FORCE } : tool.schema);

export function validate(tool, args) {
  if (!TYPE.object(args)) return { ok: false, reason: 'Arguments must be an object.' };
  const props = propsOf(tool);
  for (const [k, v] of Object.entries(args)) {
    if (!(k in props)) return { ok: false, reason: `${tool.name} has no argument ${k}.` };
    if (v !== undefined && !TYPE[props[k].type](v)) return { ok: false, reason: `${k} must be ${TYPE_NAME[props[k].type]}.` };
  }
  for (const k of tool.required ?? []) if (args[k] === undefined) return { ok: false, reason: `${tool.name} needs ${k}.` };
  return { ok: true };
}

export function listTools() {
  return TOOLS.map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: { type: 'object', properties: propsOf(t), required: t.required ?? [], additionalProperties: false },
  }));
}

export async function runTool(name, args = {}) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw new Refusal(`No tool named ${name}.`);
  const valid = validate(tool, args);
  if (!valid.ok) throw new Refusal(valid.reason);
  const checked = tool.check?.(args) ?? { ok: true };
  if (!checked.ok) throw new Refusal(checked.reason);
  if (tool.noTv) return tool.run(null, args);
  const tv = await connect();
  try {
    if (tool.screen) {
      const s = await tv.status();
      const g = checkScreenChange({ power: s.power, appId: s.appId, force: args.force === true, watching: readConfig().watching });
      if (!g.ok) throw new Refusal(g.reason);
    }
    return await tool.run(tv, args);
  } finally { tv.close(); }
}

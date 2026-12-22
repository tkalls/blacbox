#!/usr/bin/env node
import fs from 'node:fs';
import { runTool, Refusal } from '../src/tools.mjs';
import { pair } from '../src/tv.mjs';

const argv = process.argv.slice(2);
const force = argv.includes('--force');
const [cmd, ...rest] = argv.filter((a) => a !== '--force');
const USAGE = 'usage: tv status | shot [file.jpg] | apps | launch <appId> | open <url> | keys <BUTTON...> | toast <message> | volume <0-100> | pointer to <x> <y> | pointer click | pointer move <dx> <dy> | pointer scroll <dy> | discover | pair   (--force interrupts someone watching)';

const calls = {
  status: () => ['tv_status', {}],
  shot: () => ['tv_screenshot', {}],
  apps: () => ['tv_apps', {}],
  launch: () => ['tv_launch', { appId: rest[0], force }],
  open: () => ['tv_open_url', { url: rest[0], force }],
  keys: () => ['tv_keys', { keys: rest.map((k) => k.toUpperCase()), force }],
  toast: () => ['tv_toast', { message: rest.join(' '), force }],
  volume: () => ['tv_volume', { level: Number(rest[0]), force }],
  discover: () => ['tv_discover', {}],
  pointer: () => {
    const [action, a, b] = rest;
    const n = (v) => (v === undefined ? undefined : Number(v));
    const fields = { to: { x: n(a), y: n(b) }, move: { dx: n(a), dy: n(b) }, scroll: { dy: n(a) }, click: {} }[action] ?? {};
    return ['tv_pointer', { action, ...fields, force }];
  },
};

try {
  if (cmd === 'pair') {
    console.log('Press OK on the TV when it asks...');
    await pair();
    console.log('Paired.');
  } else if (calls[cmd]) {
    const [name, args] = calls[cmd]();
    const r = await runTool(name, args);
    if (cmd === 'shot' && rest[0]) { fs.copyFileSync(r.file, rest[0]); console.log(`Saved ${rest[0]}`); } else console.log(r.text);
  } else {
    console.error(USAGE);
    process.exitCode = 2;
  }
} catch (e) {
  console.error(`${e instanceof Refusal ? 'Refused' : 'Failed'}: ${e.message}`);
  process.exitCode = 1;
}

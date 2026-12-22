#!/usr/bin/env node
// Asks for the home Wi-Fi name and password (typed by the owner, the password hidden) and saves them for the QR card
// in home/settings.local.json, which git ignores. Nothing is printed back. Then run: npm run tv:install
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'home', 'settings.local.json');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: Boolean(process.stdin.isTTY) });
const lines = rl[Symbol.asyncIterator]();
let hidden = false;
const echo = rl._writeToOutput?.bind(rl);
// While the password is typed nothing is echoed, so it never shows on screen.
rl._writeToOutput = (s) => { if (!hidden) echo?.(s); };
async function ask(question, hide = false) {
  process.stdout.write(question);
  hidden = hide;
  const { value = '' } = await lines.next();
  if (hide) process.stdout.write('\n');
  hidden = false;
  return value;
}

const name = (await ask('Wi-Fi name: ')).trim();
const password = await ask('Wi-Fi password (hidden): ', true);
rl.close();
if (!name || !password) { console.error('Both are needed; nothing was saved.'); process.exit(1); }
const current = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {};
fs.writeFileSync(FILE, JSON.stringify({ ...current, wifi: { ...(current.wifi ?? {}), name, password } }, null, 2) + '\n', { mode: 0o600 });
fs.chmodSync(FILE, 0o600);
console.log(`Saved for "${name}". Next: npm run tv:install`);

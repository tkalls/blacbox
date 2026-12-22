import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = () => process.env.BLACBOX_HOME ?? path.join(os.homedir(), '.config', 'blacbox');
const ensureDir = (d = dir()) => fs.mkdirSync(d, { recursive: true, mode: 0o700 });

function readOrUndefined(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return undefined; throw e; }
}

export function readConfig() {
  const text = readOrUndefined(path.join(dir(), 'config.json'));
  return text === undefined ? {} : JSON.parse(text);
}

export function writeConfig(patch) {
  ensureDir();
  const next = { ...readConfig(), ...patch };
  fs.writeFileSync(path.join(dir(), 'config.json'), JSON.stringify(next, null, 2) + '\n');
  return next;
}

export function readKey() {
  return readOrUndefined(path.join(dir(), 'client-key'))?.trim() || undefined;
}

export function writeKey(key) {
  ensureDir();
  const file = path.join(dir(), 'client-key');
  fs.writeFileSync(file, key + '\n', { mode: 0o600 });
  fs.chmodSync(file, 0o600);
}

export function shotsDir() {
  const d = path.join(dir(), 'shots');
  ensureDir(d);
  return d;
}

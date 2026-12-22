import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.BLACBOX_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'blacbox-'));
const { readConfig, writeConfig, readKey, writeKey } = await import('../src/config.mjs');

test('missing files read as empty', () => {
  assert.deepEqual(readConfig(), {}, 'no config yet');
  assert.equal(readKey(), undefined, 'no key yet');
});

test('the pairing key is private to this user', () => {
  writeKey('abc123');
  const mode = fs.statSync(path.join(process.env.BLACBOX_HOME, 'client-key')).mode & 0o777;
  assert.equal(mode, 0o600, 'key file must be 0600');
  assert.equal(readKey(), 'abc123', 'key reads back');
});

test('config writes merge', () => {
  writeConfig({ ip: '192.0.2.10' });
  writeConfig({ watching: ['netflix'] });
  assert.deepEqual(readConfig(), { ip: '192.0.2.10', watching: ['netflix'] }, 'both fields kept');
});

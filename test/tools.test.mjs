import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TOOLS, validate, listTools, pruneShots, pointerFrames } from '../src/tools.mjs';

test('pointer "to" parks in the corner, then moves in steps of at most 50', () => {
  const frames = pointerFrames({ action: 'to', x: 30, y: 10 }, 2);
  const moves = frames.map((f) => f.match(/dx:(-?\d+)\ndy:(-?\d+)/).slice(1).map(Number));
  assert.ok(moves.every(([dx, dy]) => Math.abs(dx) <= 50 && Math.abs(dy) <= 50), 'no step over 50');
  const total = moves.reduce(([sx, sy], [dx, dy]) => [sx + dx, sy + dy], [0, 0]);
  assert.deepEqual(total, [-2400 + 60, -1400 + 20], 'corner push plus the scaled target');
  assert.deepEqual(pointerFrames({ action: 'click' }), ['type:click\n\n'], 'click is one frame');
});

test('pruning keeps the newest screenshots and nothing else is touched', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blacbox-shots-'));
  for (const n of [1, 2, 3, 4]) fs.writeFileSync(path.join(dir, `shot-2026-12-19T0${n}.jpg`), '');
  fs.writeFileSync(path.join(dir, 'notes.txt'), '');
  pruneShots(dir, 2);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['notes.txt', 'shot-2026-12-19T03.jpg', 'shot-2026-12-19T04.jpg'], 'two newest shots and the unrelated file remain');
});

test('an empty string gets a clear message', () => {
  assert.match(validate(TOOLS.find((t) => t.name === 'tv_toast'), { message: '' }).reason, /non-empty/, 'says non-empty');
});

const tool = (name) => TOOLS.find((t) => t.name === name);

test('required arguments are enforced', () => {
  assert.equal(validate(tool('tv_launch'), {}).ok, false, 'launch without appId fails');
  assert.equal(validate(tool('tv_launch'), { appId: 'netflix' }).ok, true, 'launch with appId passes');
});

test('types are enforced', () => {
  assert.equal(validate(tool('tv_volume'), { level: '5' }).ok, false, 'string volume fails');
  assert.equal(validate(tool('tv_keys'), { keys: ['HOME', 3] }).ok, false, 'non-string key fails');
});

test('unknown arguments are rejected', () => {
  assert.equal(validate(tool('tv_status'), { appId: 'x' }).ok, false, 'status takes no appId');
});

test('force exists only on screen-changing tools', () => {
  assert.equal(validate(tool('tv_launch'), { appId: 'a', force: true }).ok, true, 'launch accepts force');
  assert.equal(validate(tool('tv_status'), { force: true }).ok, false, 'status has no force');
  const listed = Object.fromEntries(listTools().map((t) => [t.name, t]));
  assert.ok(listed.tv_keys.inputSchema.properties.force, 'keys schema lists force');
  assert.equal(listed.tv_screenshot.inputSchema.properties.force, undefined, 'screenshot schema has no force');
});

test('ten tools are listed', () => {
  assert.equal(listTools().length, 10, 'spec section 3 lists ten tools');
});

test('pointer actions need their own fields', () => {
  const t = tool('tv_pointer');
  const check = (a) => validate(t, a).ok && t.check(a).ok;
  assert.equal(check({ action: 'click' }), true, 'click needs nothing else');
  assert.equal(check({ action: 'to', x: 480, y: 270 }), true, 'to with x and y');
  assert.equal(check({ action: 'to', x: 480 }), false, 'to without y fails');
  assert.equal(check({ action: 'to', x: 2000, y: 10 }), false, 'to outside the screenshot fails');
  assert.equal(check({ action: 'move', dx: 10, dy: -5 }), true, 'move with dx and dy');
  assert.equal(check({ action: 'scroll', dy: 3 }), true, 'scroll with dy');
  assert.equal(check({ action: 'fly' }), false, 'unknown action fails');
});

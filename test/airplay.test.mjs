import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { airplay, plistText } from '../src/airplay.mjs';

// { name: <text>, count: 5 }, laid out the way Apple writes it.
function plist(name) {
  const plain = /^[\x20-\x7e]*$/.test(name), body = plain ? Buffer.from(name, 'latin1') : Buffer.from(name, 'utf16le').swap16();
  const long = name.length > 14, mark = (plain ? 0x50 : 0x60) | (long ? 15 : name.length);
  const objects = [Buffer.from([0xd2, 1, 2, 3, 4]), Buffer.from('\x55count', 'latin1'), Buffer.from('\x54name', 'latin1'), Buffer.from([0x10, 5]),
    Buffer.concat([Buffer.from(long ? [mark, 0x10, name.length] : [mark]), body])];
  const offsets = [];
  let at = 8;
  for (const o of objects) { offsets.push(at); at += o.length; }
  const tail = Buffer.alloc(32);
  tail[6] = 1; tail[7] = 1; tail[15] = objects.length; tail[31] = at;
  return Buffer.concat([Buffer.from('bplist00'), ...objects, Buffer.from(offsets), tail]);
}

test('reads the name AirPlay goes by, short, long and with accents', () => {
  for (const name of ['TV', '[LG] webOS TV 65NU85', 'Télé du salon’s']) assert.equal(plistText(plist(name), 'name'), name);
  assert.equal(plistText(plist('TV'), 'count'), null, 'a number is not a name');
  assert.equal(plistText(plist('TV'), 'other'), null, 'not there');
  assert.equal(plistText(Buffer.from('<html>not a plist, but long enough to look at</html>'), 'name'), null, 'something else answered');
  assert.equal(plistText(plist('[LG] webOS TV 65NU85').subarray(20), 'name'), null, 'cut short');
});

test('AirPlay is on only when it answers', async (t) => {
  let code = 200;
  const server = http.createServer((req, res) => { if (code) { res.writeHead(code); res.end(plist('Living room')); } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const { port } = server.address(), ask = () => airplay('127.0.0.1', { port, timeoutMs: 200 });
  assert.deepEqual(await ask(), { on: true, name: 'Living room' });
  code = 404;
  assert.deepEqual(await ask(), { on: false, name: null }, 'something else on that port');
  code = 0;
  assert.deepEqual(await ask(), { on: false, name: null }, 'no answer');
  assert.deepEqual(await airplay('127.0.0.1', { port: 1 }), { on: false, name: null }, 'nothing there');
});

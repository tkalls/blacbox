import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { createHash } from 'node:crypto';
import { encode, decode, SmallWebSocket } from '../src/ws.mjs';

test('messages of every length class survive the round trip, even split anywhere', () => {
  for (const n of [0, 5, 125, 126, 65535, 65536]) {
    const text = 'é'.repeat(n >> 1) + 'x'.repeat(n & 1), whole = encode(text);
    assert.equal(decode(whole).frames[0].body.toString(), text, `${n} bytes`);
    const cut = Math.floor(whole.length / 2), first = decode(whole.subarray(0, cut));
    assert.equal(first.frames.length, 0, `${n} bytes, half arrived: nothing yet`);
    assert.equal(decode(Buffer.concat([first.rest, whole.subarray(cut)])).frames.length, 1, `${n} bytes, the rest arrived`);
  }
});

test('two messages in one packet both arrive', () => {
  assert.deepEqual(decode(Buffer.concat([encode('a'), encode('b')])).frames.map((f) => f.body.toString()), ['a', 'b'], 'both');
});

test('talks to a real server: opens, answers pings, joins split messages, reports the close', async () => {
  let pong = '';
  const server = net.createServer((s) => {
    s.once('data', (d) => {
      const key = /Sec-WebSocket-Key: (.+)\r\n/.exec(d.toString())[1];
      s.write(`HTTP/1.1 101 Switching Protocols\r\nSec-WebSocket-Accept: ${createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')}\r\n\r\n`);
      s.on('data', (m) => { for (const f of decode(m).frames) if (f.opcode === 10) { pong = f.body.toString(); s.write(Buffer.from([0x01, 2, 104, 101])); s.write(Buffer.from([0x80, 1, 121])); } });
      s.write(Buffer.from([0x89, 2, 104, 105])); // ping "hi"
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ws = new SmallWebSocket(`ws://127.0.0.1:${server.address().port}/`);
  const text = await new Promise((r) => { ws.onmessage = (m) => r(m.data); });
  assert.equal(pong, 'hi', 'the ping was answered with its own text');
  assert.equal(text, 'hey', 'a message in two parts is joined');
  const closed = new Promise((r) => { ws.onclose = r; });
  ws.close(); await closed;
  assert.equal(ws.readyState, 3, 'closed');
  server.close();
});

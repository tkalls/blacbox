// A small WebSocket client for text messages. The TV runs Node 20, which has none built in; `src/tv.mjs` uses this there
// through `globalThis.WebSocket`. It only ever talks to the TV itself, whose certificate is self-signed.
import net from 'node:net';
import tls from 'node:tls';
import { createHash, randomBytes } from 'node:crypto';

const MAX = 8 * 1024 * 1024;

export function encode(text, opcode = 1, mask = randomBytes(4)) {
  const body = Buffer.from(text), n = body.length;
  const head = n < 126 ? Buffer.from([0x80 | opcode, 0x80 | n]) : n < 65536 ? Buffer.from([0x80 | opcode, 0xfe, n >> 8, n & 255]) : Buffer.alloc(10);
  if (n >= 65536) { head[0] = 0x80 | opcode; head[1] = 0xff; head.writeBigUInt64BE(BigInt(n), 2); }
  for (let i = 0; i < n; i++) body[i] ^= mask[i & 3];
  return Buffer.concat([head, mask, body]);
}

// Splits what has arrived into whole frames; the unfinished tail comes back as `rest`.
export function decode(buf) {
  const frames = [];
  let at = 0;
  while (buf.length - at >= 2) {
    let n = buf[at + 1] & 127, p = at + 2;
    const masked = buf[at + 1] & 128;
    if (n === 126) { if (buf.length < p + 2) break; n = buf.readUInt16BE(p); p += 2; }
    else if (n === 127) { if (buf.length < p + 8) break; n = Number(buf.readBigUInt64BE(p)); p += 8; }
    if (n > MAX) throw new Error('message too large');
    const mask = masked ? buf.subarray(p, p + 4) : null;
    if (masked) p += 4;
    if (buf.length < p + n) break;
    const body = Buffer.from(buf.subarray(p, p + n));
    if (mask) for (let i = 0; i < n; i++) body[i] ^= mask[i & 3];
    frames.push({ fin: Boolean(buf[at] & 128), opcode: buf[at] & 15, body });
    at = p + n;
  }
  return { frames, rest: buf.subarray(at) };
}

export class SmallWebSocket {
  static OPEN = 1;
  readyState = 0;
  reason = '';
  #sock; #buf = Buffer.alloc(0); #parts = [];
  constructor(url) {
    const u = new URL(url), secure = u.protocol === 'wss:', key = randomBytes(16).toString('base64');
    const opts = { host: u.hostname, port: Number(u.port || (secure ? 443 : 80)) };
    const hello = () => this.#sock.write(`GET ${u.pathname}${u.search} HTTP/1.1\r\nHost: ${u.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
    this.#sock = secure ? tls.connect({ ...opts, rejectUnauthorized: false }, hello) : net.connect(opts, hello);
    this.#sock.setKeepAlive(true, 15000);
    this.#sock.on('data', (d) => { try { this.#take(d, key); } catch (e) { this.#sock.destroy(e); } });
    this.#sock.on('error', (e) => this.onerror?.(e));
    this.#sock.on('close', () => { this.readyState = 3; this.onclose?.({ reason: this.reason }); });
  }
  #take(d, key) {
    this.#buf = Buffer.concat([this.#buf, d]);
    if (this.readyState === 0) {
      const end = this.#buf.indexOf('\r\n\r\n');
      if (end < 0) return;
      const head = this.#buf.subarray(0, end).toString();
      const want = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
      if (!/^HTTP\/1\.1 101/.test(head) || !head.includes(want)) throw new Error('not a WebSocket answer');
      this.#buf = this.#buf.subarray(end + 4);
      this.readyState = 1;
      this.onopen?.({});
    }
    const { frames, rest } = decode(this.#buf);
    this.#buf = rest;
    for (const f of frames) {
      if (f.opcode === 8) { this.reason = f.body.length > 1 ? `${f.body.readUInt16BE(0)} ${f.body.subarray(2)}`.trim() : 'no reason given'; this.close(); return; }
      if (f.opcode === 9) { this.#sock.write(encode(f.body, 10)); continue; }
      if (f.opcode === 10) continue;
      this.#parts.push(f.body);
      if (f.fin) { const data = Buffer.concat(this.#parts).toString(); this.#parts = []; this.onmessage?.({ data }); }
    }
  }
  send(text) { if (this.readyState === 1) this.#sock.write(encode(text)); }
  close() { if (this.readyState < 2) { this.readyState = 2; this.#sock.end(encode('', 8)); setTimeout(() => this.#sock.destroy(), 1000).unref(); } }
}

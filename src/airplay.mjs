// Asks the TV's own AirPlay whether it is on, and under which name phones and Macs list it.
import http from 'node:http';

// The answer is one of Apple's binary property lists. This reads a single text value from its outer dictionary.
export function plistText(buf, key) {
  if (buf.length < 40 || buf.toString('latin1', 0, 6) !== 'bplist') return null;
  const end = buf.length - 32, offSize = buf[end + 6], refSize = buf[end + 7], table = buf.readUInt32BE(end + 28);
  const at = (ref) => buf.readUIntBE(table + ref * offSize, offSize);
  const head = (pos) => {
    const n = buf[pos] & 15;
    if (n < 15) return { kind: buf[pos] >> 4, n, body: pos + 1 };
    const size = 1 << (buf[pos + 1] & 15); // 15 or more: the length follows as a number of its own
    return { kind: buf[pos] >> 4, n: buf.readUIntBE(pos + 2, size), body: pos + 2 + size };
  };
  const text = (ref) => {
    const { kind, n, body } = head(at(ref));
    if (kind === 5) return buf.toString('latin1', body, body + n);
    if (kind === 6) return Buffer.from(buf.subarray(body, body + n * 2)).swap16().toString('utf16le');
    return null;
  };
  try {
    const { kind, n, body } = head(at(buf.readUInt32BE(end + 20)));
    if (kind !== 13) return null;
    for (let i = 0; i < n; i++) {
      if (text(buf.readUIntBE(body + i * refSize, refSize)) === key) return text(buf.readUIntBE(body + (n + i) * refSize, refSize));
    }
  } catch (e) { if (!(e instanceof RangeError)) throw e; } // cut short or damaged
  return null;
}

export function airplay(host, { port = 7000, timeoutMs = 3000 } = {}) {
  return new Promise((resolve) => {
    const off = () => resolve({ on: false, name: null });
    const req = http.get({ host, port, path: '/info', timeout: timeoutMs }, (res) => {
      const parts = [];
      res.on('data', (d) => parts.push(d));
      res.on('error', off);
      res.on('end', () => resolve(res.statusCode === 200 ? { on: true, name: plistText(Buffer.concat(parts), 'name') } : { on: false, name: null }));
    });
    req.on('timeout', () => req.destroy(new Error('no answer')));
    req.on('error', off);
  });
}

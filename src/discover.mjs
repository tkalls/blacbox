import dgram from 'node:dgram';

const SEARCH = Buffer.from('M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: ssdp:all\r\n\r\n');

export function discover({ timeoutMs = 3000 } = {}) {
  return new Promise((resolve, reject) => {
    const sock = dgram.createSocket('udp4');
    const found = new Set();
    let timer;
    sock.on('message', (buf, rinfo) => { if (/^server:.*webos/im.test(buf.toString())) found.add(rinfo.address); });
    sock.on('error', (e) => { clearTimeout(timer); sock.close(); reject(e); });
    sock.bind(() => sock.send(SEARCH, 1900, '239.255.255.250'));
    timer = setTimeout(() => {
      sock.close();
      const ips = [...found];
      if (ips.length === 1) return resolve(ips[0]);
      if (!ips.length) return reject(new Error('No LG TV answered on this network. Is it on, and is the Mac on the same Wi-Fi?'));
      reject(new Error(`More than one LG TV answered: ${ips.join(', ')}. Put the right one in ~/.config/blacbox/config.json as "ip".`));
    }, timeoutMs);
  });
}

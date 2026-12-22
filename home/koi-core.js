// Koi maths: where the tiles go, never how they're drawn.
// Inspired by "Keycap ASCII Fish" by Kailash (recent.design); new code. No DOM, so Node can test it.
(function (root) {
  "use strict";
  const RAMP = ".:'!itoxXS%$@#";
  const N = 26;

  function hash(a, b, c) {
    let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function vnoise(x, y, seed) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const s = (t) => t * t * (3 - 2 * t);
    const v = (i, j) => hash(xi + i, yi + j, seed);
    const top = v(0, 0) + (v(1, 0) - v(0, 0)) * s(xf);
    const bot = v(0, 1) + (v(1, 1) - v(0, 1)) * s(xf);
    return top + (bot - top) * s(yf);
  }

  function halfWidth(s, B) {
    if (s < 0.14) return B * (0.35 + 0.55 * Math.sqrt(s / 0.14));
    if (s < 0.42) return B * (0.9 + 0.1 * Math.sin(((s - 0.14) / 0.28) * Math.PI / 2));
    if (s < 0.88) return B * (1 - ((s - 0.42) / 0.46) * 0.66);
    return B * 0.34;
  }

  // The pond's path: an ellipse with three soft lobes, turned by o.rot.
  function orbit(o, th) {
    const r = 1 + 0.13 * Math.sin(3 * th + o.lobe);
    const x0 = Math.cos(th) * o.rx * r, y0 = Math.sin(th) * o.ry * r;
    const c = Math.cos(o.rot), s = Math.sin(o.rot);
    return [o.cx + x0 * c - y0 * s * (o.ry / o.rx), o.cy + x0 * s * (o.ry / o.rx) + y0 * c];
  }

  // Spine points from head to tail, evenly spaced along the path behind the head, with a swimming wave.
  function spine(path, headTh, L, t, beat = 1, sway = 1) {
    const pts = [path(headTh)];
    const step = L / (N - 1);
    let th = headTh, prev = pts[0], acc = 0;
    while (pts.length < N) {
      th -= 0.004;
      const p = path(th);
      acc += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
      prev = p;
      if (acc >= step) { pts.push(p); acc = 0; }
      if (headTh - th > 6.3) break;
    }
    while (pts.length < N) pts.push(pts[pts.length - 1]);
    return pts.map((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(N - 1, i + 1)];
      const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
      const w = Math.sin(i * 0.42 - t * 3.1 * beat) * L * 0.035 * sway * Math.pow(i / (N - 1), 1.4);
      return [p[0] - (dy / len) * w, p[1] + (dx / len) * w];
    });
  }

  // Body capsules, two tail lobes and two pectoral fins. bodyL sets the proportions when the spine is longer.
  function shapes(sp, t, bodyL) {
    const out = [];
    const L = bodyL, B = L * 0.2;
    for (let i = 0; i < N - 1; i++) {
      const s0 = i / (N - 1), s1 = (i + 1) / (N - 1);
      out.push({ a: sp[i], b: sp[i + 1], r0: halfWidth(s0, B), r1: halfWidth(s1, B), s0, s1, fin: false });
    }
    const tail = sp[N - 1], pre = sp[N - 3];
    const dir = Math.atan2(tail[1] - pre[1], tail[0] - pre[0]);
    const sway = Math.sin(t * 3.1 - N * 0.42) * 0.35;
    for (const spread of [-0.5, 0.5]) {
      const ang = dir + spread + sway;
      out.push({ a: tail, b: [tail[0] + Math.cos(ang) * L * 0.2, tail[1] + Math.sin(ang) * L * 0.2],
        r0: B * 0.42, r1: B * 0.3, s0: 1, s1: 1, fin: true });
    }
    const at = Math.round((N - 1) * 0.24), p = sp[at], q = sp[at + 1];
    const bd = Math.atan2(q[1] - p[1], q[0] - p[0]);
    for (const side of [-1, 1]) {
      const ang = bd + side * (1.05 + 0.22 * Math.sin(t * 2.4 + side));
      out.push({ a: p, b: [p[0] + Math.cos(ang) * L * 0.17, p[1] + Math.sin(ang) * L * 0.17],
        r0: B * 0.42, r1: B * 0.1, s0: 0.24, s1: 0.24, fin: true });
    }
    return out;
  }

  // Depth (0 at the edge, 1 on the centre line), position along the body, side, and whether it's a fin.
  function sample(shp, x, y) {
    let best = 0, bs = 0, bu = 0, fin = false;
    for (const g of shp) {
      // blacbox: a point outside a capsule's padded box can't be inside it; skipping these cut the TV's frame cost.
      if (x < g.x0 || x > g.x1 || y < g.y0 || y > g.y1) continue;
      const dx = g.b[0] - g.a[0], dy = g.b[1] - g.a[1];
      const l2 = dx * dx + dy * dy || 1;
      let h = ((x - g.a[0]) * dx + (y - g.a[1]) * dy) / l2;
      h = h < 0 ? 0 : h > 1 ? 1 : h;
      const px = g.a[0] + dx * h, py = g.a[1] + dy * h;
      const d = Math.hypot(x - px, y - py);
      const r = g.r0 + (g.r1 - g.r0) * h;
      if (d < r) {
        const v = (1 - d / r) * (g.fin ? 0.55 : 1);
        if (v > best) {
          best = v; bs = g.s0 + (g.s1 - g.s0) * h;
          bu = ((x - px) * -dy + (y - py) * dx) / Math.sqrt(l2) / r;
          fin = g.fin;
        }
      }
    }
    return [best, bs, bu, fin];
  }

  const circle = (o, R) => (th) => [o.cx + Math.cos(th) * R, o.cy + Math.sin(th) * R];
  const R0 = (o) => Math.min(o.rx, o.ry);

  // Each layout returns its fish: a path, where the head is on it, the spine length, and optionally bodyL.
  const LAYOUTS = {
    pond: (o, t, speed) => [0, Math.PI].map((ph) =>
      ({ path: (th) => orbit(o, th), head: ph + t * speed, L: o.ry * 1.55 })),
    L3: (o) => [0, Math.PI].map((ph) => ({ path: (th) => orbit(o, th), head: ph, L: Math.PI * o.ry * 0.85 })),
    S1: (o) => {
      const R = R0(o) * 1.02;
      const sq = (th) => {
        const c = Math.cos(th), s = Math.sin(th);
        return [o.cx + R * Math.sign(c) * Math.sqrt(Math.abs(c)), o.cy + R * Math.sign(s) * Math.sqrt(Math.abs(s))];
      };
      return [0.4, 0.4 + Math.PI].map((h) => ({ path: sq, head: h, L: Math.PI * R * 0.66 }));
    },
    S2: (o) => {
      const R = R0(o) * 0.95;
      return [{ path: circle(o, R), head: -0.8, L: R * 4.6, bodyL: Math.PI * R * 0.8 }];
    },
    S3: (o) => {
      const R = R0(o) * 1.12;
      const line = (a) => (th) => [o.cx + th * R * Math.cos(a), o.cy + th * R * Math.sin(a)];
      return [-Math.PI / 4, -3 * Math.PI / 4].map((a) => ({ path: line(a), head: 0.92, L: R * 1.84 }));
    },
    S4: (o) => {
      const R = R0(o) * 1.2;
      const lem = (th) => {
        const d = 1 + Math.sin(th) ** 2;
        return [o.cx + R * 1.15 * Math.cos(th) / d, o.cy + R * 1.15 * Math.sin(th) * Math.cos(th) / d];
      };
      return [1.0, 1.0 + Math.PI].map((h) => ({ path: lem, head: h, L: R * 1.75 }));
    },
    S5: (o) => {
      const R = R0(o) * 1.1;
      const lane = (off, ph) => (th) => [o.cx + off * R + Math.sin(th * 2.4 + ph) * R * 0.1, o.cy - th * R];
      return [[-0.5, 0], [0.5, Math.PI]].map(([off, ph]) => ({ path: lane(off, ph), head: 0.75, L: R * 1.5 }));
    },
    S6: (o) => {
      const R = R0(o) * 1.05;
      const sp = (th) => {
        const r = R * (1 - 0.62 * th / (2 * Math.PI));
        return [o.cx + r * Math.cos(th - 1.2), o.cy + r * Math.sin(th - 1.2)];
      };
      return [{ path: sp, head: 2 * Math.PI * 0.92, L: R * 3.3, bodyL: Math.PI * R * 0.62 }];
    },
    // blacbox Family Home: a school of koi, each on its own wandering loop (two sine waves per axis at unrelated
    // rates) that reaches the screen's edges, with a quicker, wider tail beat than the first pond layout.
    school: (o, t, speed, opts = {}) => {
      const W = o.cx * 2, H = o.cy * 2, mx = H * 0.04, my = H * 0.04; // heads reach within ~40 px of every edge and corner
      const squash = (v, lo, hi) => { const mid = (lo + hi) / 2, half = (hi - lo) / 2; return mid + half * Math.tanh((v - mid) / half); };
      return Array.from({ length: opts.count || 6 }, (_, i) => {
        const r = (k) => hash(i, k, 13);
        // Each koi has a home area on a 3x2 grid and roams well past it, so the school stays spread out.
        const hx = W * (0.2 + 0.3 * (i % 3)), hy = H * (i % 6 < 3 ? 0.34 : 0.66);
        const ax = W * (0.3 + 0.08 * r(1)), ay = H * (0.3 + 0.08 * r(2)); // wide enough that the soft edge is reached often, not rarely
        const fa = 1 + 0.6 * r(3), fb = 1.3 + 0.9 * r(4), dir = r(9) < 0.5 ? 1 : -1;
        const p = [r(5), r(6), r(7), r(8)].map((v) => v * 6.283);
        const path = (th) => {
          const q = th * dir;
          // A soft squash (tanh) keeps every head inside the margins: near an edge the path bends back instead of leaving.
          return [squash(hx + ax * Math.sin(fa * q + p[0]) + W * 0.05 * Math.sin(2.3 * q + p[2]), mx, W - mx),
            squash(hy + ay * Math.sin(fb * q + p[1]) + H * 0.04 * Math.sin(1.7 * q + p[3]), my, H - my)];
        };
        return { path, head: r(10) * 6.283 + t * speed * (0.8 + 0.4 * r(11)), L: H * (0.32 + 0.08 * r(12)), beat: 1.4, sway: 1.3 };
      });
    },
    // blacbox Family Home: two koi on the pond loop, a third on a turned, smaller loop swimming the other way, so paths cross.
    trio: (o, t, speed) => {
      const o2 = { ...o, rx: o.rx * 0.72, ry: o.ry * 0.78, rot: o.rot + 1.2, lobe: 2.1 };
      return [
        ...[0, Math.PI].map((ph) => ({ path: (th) => orbit(o, th), head: ph + t * speed, L: o.ry * 1.4 })),
        { path: (th) => orbit(o2, -th), head: 1 + t * speed * 1.25, L: o2.ry * 1.45 },
      ];
    },
    // Search (page skies spec §4): count small koi, each on its own tilted loop inside the window, seeded.
    shoal: (o, t, speed, opts = {}) => {
      const W = o.cx * 2, H = o.cy * 2, r = (i, k) => hash(i, k, 7);
      return Array.from({ length: opts.count || 5 }, (_, i) => {
        const rx = H * (0.1 + 0.14 * r(i, 3)), ry = H * (0.05 + 0.08 * r(i, 4)), reach = Math.max(rx, ry);
        const cx = reach + (W - 2 * reach) * r(i, 1), cy = reach + (H - 2 * reach) * r(i, 2);
        const rot = (r(i, 5) - 0.5) * 1.6, dir = r(i, 6) < 0.5 ? 1 : -1, c = Math.cos(rot), s = Math.sin(rot);
        const path = (th) => { const x0 = Math.cos(dir * th) * rx, y0 = Math.sin(dir * th) * ry; return [cx + x0 * c - y0 * s, cy + x0 * s + y0 * c]; };
        return { path, head: r(i, 9) * 6.28 + t * (0.07 + 0.07 * r(i, 8)), L: H * (0.13 + 0.08 * r(i, 10)) };
      });
    },
  };

  // The tiles for one frame. opts: W, H (pixels), cellW, cellH, t (seconds), layout (a LAYOUTS key),
  // still (no turning, no flicker), orbit (size), speed (laps per second, pond only).
  // Returns cells { gx, gy, fish, level, ch, patch, fin }, each at most once, sorted by row then column.
  function field(opts) {
    const cw = opts.cellW, chh = opts.cellH || opts.cellW;
    const t = opts.t || 0;
    const scale = opts.orbit || 1;
    const o = {
      cx: opts.W / 2, cy: opts.H / 2,
      rx: Math.min(opts.W * 0.34, opts.H * 0.72) * scale, ry: opts.H * 0.33 * scale,
      rot: opts.still ? 0 : t * 0.012, lobe: 0.6,
    };
    const layout = LAYOUTS[opts.layout || "pond"];
    if (!layout) throw new Error(`unknown koi layout: ${opts.layout}`);
    const defs = layout(o, t, opts.speed || 0, opts);
    const cols = Math.ceil(opts.W / cw), rows = Math.ceil(opts.H / chh);
    const seen = new Map();
    defs.forEach((fd, idx) => {
      const tw = t + idx * 1.7;
      const shp = shapes(spine(fd.path, fd.head, fd.L, tw, fd.beat, fd.sway), t + idx, fd.bodyL || fd.L);
      const seed = 11 + idx * 7;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const g of shp) {
        const m = Math.max(g.r0, g.r1);
        g.x0 = Math.min(g.a[0], g.b[0]) - m; g.x1 = Math.max(g.a[0], g.b[0]) + m;
        g.y0 = Math.min(g.a[1], g.b[1]) - m; g.y1 = Math.max(g.a[1], g.b[1]) + m;
        minX = Math.min(minX, g.x0); maxX = Math.max(maxX, g.x1);
        minY = Math.min(minY, g.y0); maxY = Math.max(maxY, g.y1);
      }
      const c0 = Math.max(0, Math.floor(minX / cw)), c1 = Math.min(cols - 1, Math.ceil(maxX / cw));
      const r0 = Math.max(0, Math.floor(minY / chh)), r1 = Math.min(rows - 1, Math.ceil(maxY / chh));
      for (let gy = r0; gy <= r1; gy++) {
        for (let gx = c0; gx <= c1; gx++) {
          const [d, s, u, fin] = sample(shp, gx * cw + cw / 2, gy * chh + chh / 2);
          if (d <= 0.02) continue;
          const tick = opts.still ? 0 : Math.floor(t * 5 + hash(gx, gy, 3) * 5);
          const level = Math.max(0, Math.min(1, Math.pow(d, 0.6) * 1.1 + (hash(gx, gy, tick) - 0.5) * 0.3));
          const ci = Math.floor(level * (RAMP.length - 1) + (hash(gx, gy, tick + 99) - 0.5) * 3);
          const ch = RAMP[Math.max(0, Math.min(RAMP.length - 1, ci))];
          const patch = !fin && vnoise(s * 5.5, u * 1.6 + 3, seed) > 0.56;
          const key = gy * cols + gx;
          const prev = seen.get(key);
          if (!prev || level > prev.level) seen.set(key, { gx, gy, fish: idx, level, ch, patch, fin });
        }
      }
    });
    return { cols, rows, fish: defs.length, cells: [...seen.values()].sort((a, b) => a.gy - b.gy || a.gx - b.gx) };
  }

  // How a tile is drawn: a filled keycap, an outlined keycap, or a loose character.
  function kind(level) {
    return level > 0.46 ? "filled" : level > 0.18 ? "outline" : "char";
  }

  // A frame as one block of numbers, handed from the worker to the page without copying: about a thousand tile objects
  // took the TV 25 ms a frame to unpack, plus garbage collection.
  const PACK = 4; // gx, gy, level, character number * 2 + patch
  function pack(cells) {
    const a = new Float32Array(cells.length * PACK);
    cells.forEach((k, i) => a.set([k.gx, k.gy, k.level, RAMP.indexOf(k.ch) * 2 + (k.patch ? 1 : 0)], i * PACK));
    return a;
  }
  function unpack(a) {
    const cells = new Array(a.length / PACK);
    for (let i = 0, j = 0; i < cells.length; i++, j += PACK) cells[i] = { gx: a[j], gy: a[j + 1], level: a[j + 2], ch: RAMP[a[j + 3] >> 1], patch: (a[j + 3] & 1) === 1 };
    return cells;
  }

  const api = { RAMP, LAYOUTS, field, kind, hash, pack, unpack };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.BlacboxKoi = api;
})(typeof window !== "undefined" ? window : globalThis);

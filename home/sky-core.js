// The living sky's maths: dithered clouds in four tones. No DOM, so Node can test it.
(function (root) {
  "use strict";

  // Every number worth tuning. tools/sky/playground.html has one slider per key (a test checks it).
  const PARAMS = {
    cloudScaleX: 70,   // cloud width in pixels: bigger is wider, smoother clouds
    cloudScaleY: 26,   // cloud height: smaller than X stretches clouds into horizon bands
    evolve: 0.02,      // how fast clouds form and dissolve in place, in noise cells per second along time
    wander: 4,         // how far the wind's random path strays, in noise cells
    wanderSpeed: 0.006, // how fast the wind turns; the slow base drift is 3 × this, in cells per second
    sweep: 0.35,       // how much a front thickens the clouds on one side of the sky
    sweepSpeed: 0.01,  // how fast the front's side turns
    threshold: 0.34,   // noise below this is clear sky
    contrast: 3.0,     // how fast clouds go from the deep band to the bright tone to white
    whiteCap: 0.8,     // the brightest level: at 0.8, white is at most 6 of every 16 pixels, speckle in the bright tone
    waveStrength: 0.2, // the slow wave of the deep band under the clouds
    waveSpeed: 0.12,   // radians per second
    waveTilt: 1.3,     // how diagonal the wave runs
    fadeBottom: 1.4,   // darkens toward the bottom, where the page's text sits (squared, so the top stays bright)
    fadeLeft: 1.5,     // darkens the left third, behind the poster and title
  };

  // The home page's sky (home sky spec §2), on top of PARAMS: never white, fewer clouds, even across the window.
  const HOME = { whiteCap: 0.6, threshold: 0.42, fadeBottom: 0.6, fadeLeft: 0 };

  const BLACK = [0, 0, 0], WHITE = [0xe9, 0xe9, 0xef];
  // For posters with no strong colour (black-and-white films): step 1's plum and grey.
  const DEFAULT_RAMP = [BLACK, [0x2e, 0x1f, 0x4a], [0x8c, 0x84, 0x9b], WHITE];
  // The home page's fixed palette, "Dusk" (home sky v2 spec §1): the brand plum under amber dots, the same for every hero.
  const HOME_RAMP = [BLACK, [0x2e, 0x1f, 0x4a], [0xe0, 0x90, 0x4a], WHITE];
  // Halftone (home sky v2 spec §3): in a 6 x 6 cell the next tone grows as a round dot from the centre; angle breaks ties.
  const HALFTONE = (() => {
    const cells = [];
    for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) cells.push([x, y, Math.hypot(x - 2.5, y - 2.5) + Math.atan2(y - 2.5, x - 2.5) * 1e-3]);
    cells.sort((a, b) => a[2] - b[2]);
    const data = new Array(36);
    cells.forEach(([x, y], rank) => { data[y * 6 + x] = (rank + 0.5) / 36; });
    return { size: 6, data };
  })();
  // 4x4 Bayer matrix: the order in which pixels flip to the next tone, so edges dither instead of banding.
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
  const BAYER4 = { size: 4, data: BAYER };
  // Film grain: interleaved gradient noise, no repeating grid (page skies spec §2).
  const GRAIN = { size: 64, data: Array.from({ length: 64 * 64 }, (_, i) => {
    const f = (v) => v - Math.floor(v);
    return f(52.9829189 * f(0.06711056 * (i % 64) + 0.00583715 * Math.floor(i / 64)));
  }) };

  // The shared sky's four looks (page skies spec §2): one Dusk palette, each page its own texture and weather.
  const LOOKS = {
    home: { table: "HALFTONE", dim: 0.45, params: HOME },
    movies: { table: "GRAIN", dim: 0.4, params: Object.assign({}, HOME,
      { cloudScaleX: 120, cloudScaleY: 16, evolve: 0.015, wanderSpeed: 0.004, waveStrength: 0.3, waveTilt: 0.4, threshold: 0.4 }) },
    tv: { table: "BAYER4", dim: 0.4, params: Object.assign({}, HOME,
      { cloudScaleX: 50, cloudScaleY: 40, evolve: 0.04, wanderSpeed: 0.01, waveSpeed: 0.25, threshold: 0.44 }) },
    search: { table: "HALFTONE", dim: 0.3, params: Object.assign({}, HOME, { threshold: 0.5, evolve: 0.01, wanderSpeed: 0.003 }) },
  };

  // Which look an address gets: Home, a film or show library, Search; anything else (a film, Favourites) none.
  function lookFor(hash) {
    const route = String(hash || "").replace(/^#/, "").split("?")[0];
    if (["", "/", "/home", "/home.html"].includes(route)) return "home";
    return { "/movies": "movies", "/tv": "tv", "/search": "search" }[route] || null;
  }

  const blendParams = (a, b, p) => Object.fromEntries(Object.keys(b).map((k) => [k, a[k] + (b[k] - a[k]) * p]));

  // FNV-1a over the item ID: the same film always gets the same sky.
  function seedOf(id) {
    let h = 2166136261;
    for (const ch of String(id)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return (h >>> 0) % 1000003;
  }

  function hash(a, b, c) {
    let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function vnoise(x, y, seed) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi, seed), b = hash(xi + 1, yi, seed), c = hash(xi, yi + 1, seed), d = hash(xi + 1, yi + 1, seed);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }

  // Time as a third axis: two 2D layers seeded apart, blended smoothly, so clouds form and dissolve in place.
  function vnoise3(x, y, z, seed) {
    const zi = Math.floor(z), zf = z - zi, k = zf * zf * (3 - 2 * zf);
    const a = vnoise(x, y, seed + zi * 7919), b = vnoise(x, y, seed + (zi + 1) * 7919);
    return a + (b - a) * k;
  }

  // Four octaves, each twice as fine and half as strong: soft shapes with detail at the edges.
  function fbm(x, y, z, seed) {
    let sum = 0, amp = 0.5, f = 1;
    for (let o = 0; o < 4; o++) { sum += amp * vnoise3(x * f, y * f, z * f, seed + o * 101); amp *= 0.5; f *= 2; }
    return sum / 0.9375;
  }

  // Where the wind has carried the clouds (ox, oy) and which way the front faces (dx, dy).
  // Smooth random paths of t, not state, so a frame depends only on its time.
  function wind(t, seed, p) {
    const a = t * p.wanderSpeed, angle = vnoise(t * p.sweepSpeed, 3.5, seed + 17) * Math.PI * 4;
    return {
      ox: p.wander * 2 * (vnoise(a, 0.5, seed + 11) - 0.5) + a * 3,
      oy: p.wander * 0.8 * (vnoise(a, 7.5, seed + 13) - 0.5),
      dx: Math.cos(angle), dy: Math.sin(angle),
    };
  }

  // Brightness 0..whiteCap at one pixel.
  function level(x, y, t, w, h, seed, p, wd = wind(t, seed, p)) {
    const cloud = fbm(x / p.cloudScaleX + wd.ox, y / p.cloudScaleY + wd.oy, t * p.evolve, seed);
    const front = ((x / w - 0.5) * wd.dx + (y / h - 0.5) * wd.dy) * p.sweep;
    const phase = (seed % 6283) / 1000;
    const wave = 0.5 + 0.5 * Math.sin((x / w) * 2.4 + (y / h) * p.waveTilt - t * p.waveSpeed + phase);
    const fade = Math.max(0, 1 - Math.pow(y / h, 1.5) * p.fadeBottom - Math.max(0, 0.32 - x / w) * p.fadeLeft);
    const lit = (Math.max(0, (cloud - p.threshold + front) * p.contrast) + wave * p.waveStrength) * fade * fade;
    return Math.min(p.whiteCap, lit);
  }

  // [h 0..360, s 0..1, l 0..1] from [r, g, b] 0..255.
  function rgbToHsl([r, g, b]) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
    if (!d) return [0, 0, l];
    const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, d / (1 - Math.abs(2 * l - 1)), l];
  }

  function hslToRgb([h, s, l]) {
    const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
    const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return [r, g, b].map((v) => Math.round((v + m) * 255));
  }

  const hueGap = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

  // The poster's two strongest hues as {deep, bright}, or null when under 3% of it is vivid (sky colour spec §1).
  function posterPalette(data) {
    const bins = Array.from({ length: 12 }, () => ({ w: 0, n: 0, r: 0, g: 0, b: 0 }));
    const total = data.length / 4;
    let vivid = 0;
    for (let i = 0; i < data.length; i += 4) {
      const [h, s, l] = rgbToHsl([data[i], data[i + 1], data[i + 2]]);
      if (s < 0.45 || l < 0.2 || l > 0.85) continue;
      const bin = bins[Math.floor(h / 30) % 12];
      bin.w += s; bin.n++; bin.r += data[i] * s; bin.g += data[i + 1] * s; bin.b += data[i + 2] * s;
      vivid++;
    }
    if (vivid < total * 0.03) return null;
    const hued = bins.filter((b) => b.n).map((b) => ({ ...b, hsl: rgbToHsl([b.r / b.w, b.g / b.w, b.b / b.w]) }))
      .sort((a, b) => b.w - a.w);
    const main = hued[0].hsl;
    const second = hued.slice(1).find((b) => b.n >= total * 0.015 && hueGap(b.hsl[0], main[0]) >= 30);
    return {
      deep: hslToRgb([main[0], Math.min(main[1], 0.65), 0.2]),
      bright: second
        ? hslToRgb([second.hsl[0], second.hsl[1], Math.min(0.65, Math.max(0.45, second.hsl[2]))])
        : hslToRgb([main[0], main[1], 0.62]),
    };
  }

  const rampFor = (palette) => (palette ? [BLACK, palette.deep, palette.bright, WHITE] : DEFAULT_RAMP);

  // Fills an RGBA buffer: each level picks black, the deep band, the bright tone or white, the Bayer cell deciding edges.
  function render(buf, w, h, t, seed, ramp, p) {
    const wd = wind(t, seed, p);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const l = Math.min(0.999, Math.max(0, level(x, y, t, w, h, seed, p, wd))) * 3;
        const band = Math.floor(l);
        const c = l - band > BAYER[(y & 3) * 4 + (x & 3)] ? ramp[band + 1] : ramp[band];
        const i = (y * w + x) * 4;
        buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; buf[i + 3] = 255;
      }
    }
  }

  // A running average of draw time in ms: one slow frame barely moves it, a sustained slowdown does (home sky spec §5).
  const frameCost = (prev, ms) => prev * 0.9 + ms * 0.1;

  const api = { PARAMS, HOME, DEFAULT_RAMP, HOME_RAMP, HALFTONE, GRAIN, BAYER4, LOOKS, lookFor, blendParams, frameCost, seedOf, wind, level, render, rgbToHsl, hslToRgb, posterPalette, rampFor };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.BlacboxSkyCore = api;
})(typeof window !== "undefined" ? window : globalThis);

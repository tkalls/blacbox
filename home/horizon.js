// Where each column of a landscape photo stops being sky: the row the clock may hide behind.
(function (root) {
  'use strict';
  // A row ends the sky when its colour jumps away from the sky's running colour for two rows in a row.
  function horizonRows(rgba, w, h, { jump = 30, settle = 0.08 } = {}) {
    const rows = new Int16Array(w);
    for (let x = 0; x < w; x++) {
      let i = x * 4, r = rgba[i], g = rgba[i + 1], b = rgba[i + 2], misses = 0, found = h;
      for (let y = 1; y < h; y++) {
        i = (y * w + x) * 4;
        const d = Math.abs(rgba[i] - r) + Math.abs(rgba[i + 1] - g) + Math.abs(rgba[i + 2] - b);
        if (d > jump) {
          if (++misses === 2) { found = y - 1; break; }
        } else {
          misses = 0;
          r += (rgba[i] - r) * settle; g += (rgba[i + 1] - g) * settle; b += (rgba[i + 2] - b) * settle;
        }
      }
      rows[x] = found;
    }
    // A median of five neighbours removes single-column spikes (a bird, a pole).
    const out = new Int16Array(w);
    for (let x = 0; x < w; x++) {
      const n = [];
      for (let k = -2; k <= 2; k++) n.push(rows[Math.max(0, Math.min(w - 1, x + k))]);
      out[x] = n.sort((a, b) => a - b)[2];
    }
    return out;
  }
  // A moving average over k columns, so the land's edge is a smooth line instead of steps.
  function smooth(rows, k = 9) {
    const out = new Float32Array(rows.length), half = k >> 1;
    for (let x = 0; x < rows.length; x++) {
      let sum = 0, n = 0;
      for (let j = x - half; j <= x + half; j++) if (j >= 0 && j < rows.length) { sum += rows[j]; n++; }
      out[x] = sum / n;
    }
    return out;
  }

  // Where the clock sits: as low as it can go into the land while the land hides at most maxArea of the digits
  // overall and maxPeak of them at any column, so a peak can bite into one digit but every digit stays readable.
  // rows are in photo rows (0..mh); the digits span screen x0..x1 and are digitH tall, starting pad below top.
  function fitClock(rows, mw, mh, { W = 1920, H = 1080, x0 = 560, x1 = 1360, pad = 46, digitH = 276,
    maxArea = 0.1, maxPeak = 0.3, minTop = 48, maxTop = 220 } = {}) {
    const c0 = Math.floor((x0 / W) * mw), c1 = Math.ceil((x1 / W) * mw);
    for (let top = maxTop; top >= minTop; top -= 2) {
      const bottom = top + pad + digitH;
      let sum = 0, peak = 0;
      for (let c = c0; c < c1; c++) {
        const hidden = Math.max(0, Math.min(digitH, bottom - (rows[c] / mh) * H));
        sum += hidden; peak = Math.max(peak, hidden);
      }
      const area = sum / ((c1 - c0) * digitH);
      if (area <= maxArea && peak / digitH <= maxPeak) return { top, depth: peak > 8 };
    }
    return { top: minTop, depth: false };
  }

  // A clock tint from the photo behind it (RGBA bytes): the average hue as "H S%" for CSS hsl(), saturation held to 30%
  // so the clock stays a pale pastel; a grey photo gives "0 0%" (plain white).
  function tintOf(px) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < px.length; i += 4) { r += px[i]; g += px[i + 1]; b += px[i + 2]; n++; }
    if (!n) return '0 0%';
    r /= n * 255; g /= n * 255; b /= n * 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
    if (d < 0.02) return '0 0%';
    const s = d / (1 - Math.abs(2 * l - 1));
    let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = Math.round((h * 60 + 360) % 360);
    return `${h} ${Math.round(Math.min(30, s * 60))}%`;
  }

  const api = { horizonRows, smooth, fitClock, tintOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BlacboxHorizon = api;
})(typeof window !== 'undefined' ? window : globalThis);

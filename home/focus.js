// Which item in the single button row gets focus after an arrow key.
(function (root) {
  'use strict';
  function next(index, key, count) {
    if (key === 'ArrowRight') return Math.min(count - 1, index + 1);
    if (key === 'ArrowLeft') return Math.max(0, index - 1);
    return index;
  }
  // A grid of cols columns: returns the new index, or -1 when Up leaves the top row (back to the app row).
  function grid(index, key, cols, count) {
    const col = index % cols, row = Math.floor(index / cols), lastRow = Math.floor((count - 1) / cols);
    if (key === 'ArrowRight') return col < cols - 1 && index + 1 < count ? index + 1 : index;
    if (key === 'ArrowLeft') return col > 0 ? index - 1 : index;
    if (key === 'ArrowUp') return row > 0 ? index - cols : -1;
    if (key === 'ArrowDown') return row < lastRow ? Math.min(count - 1, index + cols) : index;
    return index;
  }
  const colourful = (r, g, b) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx > 80 && (mx - mn) / mx > 0.45; };
  // The focus glow's colour: the average of a logo's colourful pixels (RGBA bytes), else a colourful tile background (#rrggbb), else null.
  function accent(pixels, background) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let k = 0; pixels && k < pixels.length; k += 4) {
      if (pixels[k + 3] > 200 && colourful(pixels[k], pixels[k + 1], pixels[k + 2])) { r += pixels[k]; g += pixels[k + 1]; b += pixels[k + 2]; n++; }
    }
    if (n) return `${Math.round(r / n)},${Math.round(g / n)},${Math.round(b / n)}`;
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(background ?? '');
    if (!m) return null;
    const [x, y, z] = m.slice(1).map((h) => parseInt(h, 16));
    return colourful(x, y, z) ? `${x},${y},${z}` : null;
  }
  const api = { next, grid, accent };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BlacboxFocus = api;
})(typeof window !== 'undefined' ? window : globalThis);

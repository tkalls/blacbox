// The wake-up pixel fall: each column of tiles waits its turn, then drops with gravity.
(function (root) {
  'use strict';
  const DURATION = 600;
  const STAGGER = 250;
  const HEIGHT = 1080;
  // Chosen so the last column, which starts STAGGER ms late, still clears HEIGHT by DURATION.
  const G = (2 * HEIGHT) / Math.pow(DURATION - STAGGER, 2);

  function offset(ms, column, columns) {
    const start = (STAGGER * column) / Math.max(1, columns - 1);
    const t = Math.max(0, ms - start);
    return 0.5 * G * t * t;
  }

  const api = { offset, DURATION };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BlacboxFall = api;
})(typeof window !== 'undefined' ? window : globalThis);

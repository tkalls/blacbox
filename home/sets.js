// Which wallpaper set the sun calls for, and which photo of a set to show today.
(function (root) {
  'use strict';
  const FALLBACK = { night: ['night', 'golden', 'day'], golden: ['golden', 'day'], day: ['day', 'golden'] };

  const setFor = (altitude) => (altitude > 12 ? 'day' : altitude >= -8 ? 'golden' : 'night');

  // The day's own order: a shuffle seeded by the day number, so it survives a restart but tomorrow's can't be guessed.
  function shuffled(list, seed) {
    const out = list.slice();
    let x = (seed * 2654435761) >>> 0;
    for (let i = out.length - 1; i > 0; i--) {
      x = (x + 0x6d2b79f5) >>> 0;
      let r = Math.imul(x ^ (x >>> 15), x | 1);
      r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
      const j = ((r ^ (r >>> 14)) >>> 0) % (i + 1);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  // The photo for this moment: a new one every `minutes`, in the day's order, so each is seen once before any repeats.
  // `shift` counts wakes from the koi, which also move it on.
  function pick(walls, set, date, shift = 0, minutes = 5) {
    const day = Math.floor((date.getTime() - date.getTimezoneOffset() * 60000) / 86400000);
    const slot = Math.floor((date.getHours() * 60 + date.getMinutes()) / minutes);
    for (const s of FALLBACK[set] ?? [set]) {
      const list = walls.filter((w) => (w.set ?? 'day') === s);
      if (list.length) return shuffled(list, day)[(slot + shift) % list.length];
    }
    return null;
  }

  // In a quiet room the photos move on by themselves: how many should have changed by now. One a minute, long enough to look at
  // each, and none in the last moments before the koi come.
  const quietTurns = (quietMs, koiAtMs, every = 60000) => Math.min(Math.floor(quietMs / every), Math.ceil(koiAtMs / every) - 1);

  // Never under someone's thumb, never on top of the last change, and never so late that it runs into the koi.
  const mayChange = (quietMs, koiAtMs, sinceMs) => quietMs >= 20000 && koiAtMs - quietMs >= 20000 && sinceMs >= 45000;

  const api = { setFor, pick, quietTurns, mayChange };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BlacboxSets = api;
})(typeof window !== 'undefined' ? window : globalThis);

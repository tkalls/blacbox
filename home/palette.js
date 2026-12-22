// The sky's four tones by the sun's height: a morning track and an evening track that share night and noon.
// Each ramp is [ground, deep band, bright tone, near-white], all kept mid to deep purple so light text always reads.
(function (root) {
  'use strict';
  const NIGHT = [[0, 0, 0], [46, 31, 74], [140, 132, 155], [233, 233, 239]];
  const NOON = [[86, 62, 128], [124, 96, 170], [196, 176, 224], [246, 240, 250]];
  const MORNING = [
    { altitude: -18, name: 'night', ramp: NIGHT },
    { altitude: -6, name: 'blue hour', ramp: [[20, 18, 48], [62, 50, 110], [150, 132, 186], [222, 214, 236]] },
    { altitude: 0, name: 'dawn', ramp: [[44, 30, 64], [120, 80, 130], [226, 158, 160], [246, 222, 226]] },
    { altitude: 35, name: 'morning', ramp: [[78, 58, 118], [118, 92, 164], [190, 170, 222], [240, 234, 250]] },
    { altitude: 73, name: 'noon', ramp: NOON },
  ];
  const EVENING = [
    { altitude: -18, name: 'night', ramp: NIGHT },
    { altitude: -6, name: 'dusk', ramp: [[24, 14, 44], [70, 40, 100], [160, 110, 170], [226, 200, 230]] },
    { altitude: 0, name: 'sunset', ramp: [[70, 26, 60], [160, 60, 90], [240, 140, 80], [252, 214, 170]] },
    { altitude: 20, name: 'late afternoon', ramp: [[108, 56, 98], [168, 88, 128], [236, 160, 150], [252, 228, 214]] },
    { altitude: 48, name: 'afternoon', ramp: [[96, 62, 120], [140, 92, 160], [214, 170, 210], [250, 236, 244]] },
    { altitude: 73, name: 'noon', ramp: NOON },
  ];

  function paletteAt(alt, morning) {
    const track = morning ? MORNING : EVENING;
    if (alt <= track[0].altitude) return track[0].ramp;
    for (let i = 1; i < track.length; i++) {
      const a = track[i - 1], b = track[i];
      if (alt <= b.altitude) {
        const t = (alt - a.altitude) / (b.altitude - a.altitude);
        return a.ramp.map((tone, j) => tone.map((v, c) => Math.round(v + (b.ramp[j][c] - v) * t)));
      }
    }
    return track[track.length - 1].ramp;
  }

  const api = { paletteAt, MORNING, EVENING };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BlacboxPalette = api;
})(typeof window !== 'undefined' ? window : globalThis);

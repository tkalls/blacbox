// The koi pond: a worker works out where the keys go, the page draws them in one GPU call (about 0.5 ms a frame on the TV).
// Drawing from the worker itself was tried first: the TV hung twice within a minute of it (2026-12-22), so don't.
// The fish gather out of the dark, starting around the clock; on waking the keys fall. Chosen 2026-12-22.
(function (root) {
  'use strict';
  const W = 1920, H = 1080, C = 16, COLS = W / C, ROWS = Math.ceil(H / C), N = COLS * ROWS;
  const LIGHT = '#e9e9ef', MID = '#9a9aa6', INK = '#0b0c12', FIELD_MS = 1000 / 24; // how often the fish move to new keys; keys fade between, so it reads as one glide
  const smooth = (x) => { x = x < 0 ? 0 : x > 1 ? 1 : x; return x * x * (3 - 2 * x); };

  // Every key there can ever be: 3 looks x 3 colours x the characters. Drawn once, so nothing is left to draw while the fish swim.
  function keys(ramp, patch) {
    const S = 32, c = Object.assign(document.createElement('canvas'), { width: S * ramp.length, height: S * 9 }), g = c.getContext('2d');
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `500 ${S * 0.74}px ui-monospace, Menlo, monospace`;
    for (let look = 0; look < 3; look++) [LIGHT, MID, patch].forEach((col, cI) => [...ramp].forEach((ch, i) => {
      const p = S * 0.08;
      g.save(); g.translate(i * S, (look * 3 + cI) * S); g.beginPath();
      if (look === 2) { g.globalAlpha = 0.85; g.fillStyle = col; g.roundRect(p, p, S - 2 * p, S - 2 * p, S * 0.18); g.fill(); g.globalAlpha = 1; g.fillStyle = INK; }
      else if (look === 1) { g.globalAlpha = 0.5; g.strokeStyle = col; g.lineWidth = 2; g.roundRect(p + 1, p + 1, S - 2 * p - 2, S - 2 * p - 2, S * 0.18); g.stroke(); g.globalAlpha = 0.8; g.fillStyle = col; }
      else { g.globalAlpha = 0.6; g.fillStyle = col; }
      g.fillText(ch, S / 2, S / 2 + 1); g.restore();
    }));
    return c;
  }

  const VS = `#version 300 es
    layout(location=0) in vec2 q; layout(location=1) in vec3 a; layout(location=2) in vec3 b; uniform vec2 sheet; out vec2 u; out float al;
    void main(){ u=(b.xy+q)/sheet; al=b.z; vec2 p=(a.xy+(q-.5)*a.z)/vec2(960.,540.)-1.; gl_Position=vec4(p.x,-p.y,0.,1.); }`;
  const FS = `#version 300 es
    precision mediump float; uniform sampler2D t; in vec2 u; in float al; out vec4 o; void main(){ o=texture(t,u)*al; }`;

  // Returns null without WebGL 2 or workers; the rest screen is then the clock on black.
  function mount(canvas, { Koi, Fall, koi = {}, still = false }) {
    let gl, maths;
    try { gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true }); maths = gl && new Worker('koi-worker.js'); } catch { gl = null; }
    if (!gl || !maths) return null;
    const data = new Float32Array(N * 6); // x, y, size, sheet column, sheet row, alpha per key
    const target = new Float32Array(N), alpha = new Float32Array(N), look = new Uint8Array(N * 3), jitter = new Float32Array(N), away = new Float32Array(N);
    for (let i = 0; i < N; i++) { jitter[i] = Koi.hash(i, 7, 3); away[i] = Math.hypot(((i % COLS) * C + 8 - 960) * 0.62, ((i / COLS) | 0) * C + 8 - 540); }

    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s); }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { maths.terminate(); return null; }
    gl.useProgram(prog);
    gl.uniform2f(gl.getUniformLocation(prog, 'sheet'), Koi.RAMP.length, 9);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    for (const [at, offset] of [[1, 0], [2, 12]]) { gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 3, gl.FLOAT, false, 24, offset); gl.vertexAttribDivisor(at, 1); }
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, keys(Koi.RAMP, koi.colour ? '#e8573a' : '#8c849b'));
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_NEAREST);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.viewport(0, 0, W, H);
    const draw = (n) => { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); if (n) { gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, n * 6); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); } };
    draw(0);

    let run = null, gen = 0, pending = false, lastFrame = 0, lastField = 0, cost = 0;
    maths.onmessage = (e) => {
      pending = false;
      if (!run || e.data.gen !== gen) return;
      const a = e.data.packed;
      target.fill(0);
      for (let j = 0; j < a.length; j += 4) {
        const x = a[j], y = a[j + 1], level = a[j + 2];
        if (x < 0 || y < 0 || x >= COLS || y >= ROWS) continue;
        const i = y * COLS + x;
        target[i] = 1;
        look[i * 3] = ['char', 'outline', 'filled'].indexOf(Koi.kind(level)); look[i * 3 + 1] = a[j + 3] & 1 ? 2 : level > 0.45 ? 0 : 1; look[i * 3 + 2] = a[j + 3] >> 1;
      }
    };
    const ask = (g, t) => { pending = true; maths.postMessage({ gen: g, p: { W, H, cellW: C, t, layout: koi.layout ?? 'school', count: koi.count ?? 6, speed: koi.speed ?? 0.1, still } }); };
    ask(-1, 20); // the worker's first answer is slow, so it is asked long before anyone waits for it

    function frame(now) {
      if (!run) return;
      const t0 = performance.now(), t = now - run.at, falling = run.fallAt ? now - run.fallAt : -1, dt = Math.min(50, now - lastFrame || 16);
      lastFrame = now;
      if (falling >= Fall.DURATION) { const { landed } = run; run = null; draw(0); landed(); return; }
      if (falling < 0 && !pending && now - lastField >= FIELD_MS - 4) { lastField = now; ask(gen, run.swim + (t + 40) / 1000); }
      const k = 1 - Math.exp(-dt / 70);
      let n = 0;
      for (let i = 0; i < N; i++) {
        let a = alpha[i] += (target[i] - alpha[i]) * k;
        if (a < 0.02) { if (!target[i]) alpha[i] = 0; continue; }
        let y = ((i / COLS) | 0) * C + 8, kind = look[i * 3];
        const age = still ? 1e6 : t - away[i] * 3.1 - jitter[i] * 900; // leaves the clock and reaches the corners in about 2.5 s
        if (age <= 0) continue;
        if (age < 1500) { a *= smooth(age / 900); kind = Math.min(kind, age < 480 ? 0 : age < 980 ? 1 : 2); y += 14 * (1 - smooth(age / 1300)); }
        if (falling >= 0) y += Fall.offset(falling, i % COLS, COLS);
        if (y > H + C) continue;
        const o = n++ * 6;
        data[o] = (i % COLS) * C + 8; data[o + 1] = y; data[o + 2] = C; data[o + 3] = look[i * 3 + 2]; data[o + 4] = kind * 3 + look[i * 3 + 1]; data[o + 5] = a;
      }
      draw(n);
      cost += (performance.now() - t0 - cost) * 0.1;
      requestAnimationFrame(frame);
    }
    return {
      // The fish start gathering `inMs` from now, at a different moment of the swim each time.
      play(inMs = 0) { const idle = !run; gen++; pending = false; target.fill(0); alpha.fill(0); lastFrame = 0; run = { at: performance.now() + inMs, swim: 40 + Math.random() * 3600 }; if (idle) requestAnimationFrame(frame); },
      fall(landed) { if (!run) return landed(); run.fallAt = performance.now(); run.landed = landed; },
      stop() { if (run) { run = null; draw(0); } },
      cost: () => cost,
    };
  }
  root.BlacboxPond = { mount };
})(window);

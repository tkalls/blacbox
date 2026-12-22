// The light around the focused tile: one thin rim that hugs the tile's own shape and flows like liquid, mixing the tile's
// colour with warm amber and white. The same light for every tile (2026-12-22: constant, light, nothing massive).
// A small half-size canvas drawn on the GPU, so it costs the TV almost nothing.
(function (root) {
  'use strict';
  const CW = 640, CH = 270; // on-screen size: room for the rim to stretch from one tile to the next
  const VS = 'attribute vec2 p; varying vec2 v; void main() { v = p; gl_Position = vec4(p, 0.0, 1.0); }';
  const FS = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif
    varying vec2 v; uniform vec2 half_; uniform float radius, t; uniform vec3 tile;
    float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
    void main() {
      vec2 p = v * vec2(${CW / 2}.0, ${CH / 2}.0);
      float d = box(p, half_, radius);
      if (d < -5.0 || d > 46.0) { gl_FragColor = vec4(0.0); return; }
      vec2 q = p / 95.0;
      q += 0.55 * sin(q.yx * 1.7 + vec2(t * 0.61, -t * 0.47));
      q += 0.30 * sin(q.yx * 2.9 + vec2(-t * 0.83, t * 0.71));
      float a = 0.5 + 0.5 * sin(q.x * 1.9 + q.y * 1.2 + t * 0.55), b = 0.5 + 0.5 * sin(q.y * 2.3 - q.x * 1.3 - t * 0.43);
      vec3 col = mix(tile, vec3(1.0, 0.66, 0.34), 0.75 * smoothstep(0.35, 0.95, a));
      col = mix(col, vec3(1.0, 0.97, 0.93), 0.8 * smoothstep(0.45, 1.0, b));
      float o = max(d, 0.0), light = 0.92 * exp(-o / (4.5 + 6.5 * a * (0.4 + b))) + 0.20 * exp(-o / 17.0);
      light *= smoothstep(-5.0, -1.0, d) * smoothstep(46.0, 26.0, d);
      light += (fract(sin(dot(gl_FragCoord.xy, vec2(12.99, 78.23))) * 43758.5) - 0.5) / 200.0 * step(0.004, light); // hides banding on the panel
      gl_FragColor = vec4(col * light, light);
    }`;

  // Returns null without WebGL; the tile's own lift and glass edge then show the focus.
  function mount(canvas) {
    canvas.width = CW / 2; canvas.height = CH / 2;
    const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false });
    if (!gl) return null;
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s); }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.bindAttribLocation(prog, 0, 'p'); gl.vertexAttribPointer(gl.getAttribLocation(prog, 'p'), 2, gl.FLOAT, false, 0, 0);
    const at = Object.fromEntries(['half_', 'radius', 't', 'tile'].map((n) => [n, gl.getUniformLocation(prog, n)]));
    return {
      draw({ w, h, radius, color, t }) {
        gl.uniform2f(at.half_, w / 2, h / 2); gl.uniform1f(at.radius, Math.min(radius, w / 2, h / 2)); gl.uniform1f(at.t, t % 1000); gl.uniform3f(at.tile, ...color);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      },
    };
  }
  root.BlacboxAura = { mount };
})(window);

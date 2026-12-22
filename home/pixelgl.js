// Draws a wallpaper photo through the four sun-palette tones with a Bayer dither, on the GPU (WebGL 1),
// with soft clouds drifting where the photo is sky. Falls back to a still CPU render without WebGL.
(function (root) {
  'use strict';
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const VERT = 'attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }';
  const FRAG = `precision mediump float;
uniform sampler2D photo; uniform sampler2D mask; uniform sampler2D bayer;
uniform vec3 r0; uniform vec3 r1; uniform vec3 r2; uniform vec3 r3;
uniform vec2 size; uniform float cell; uniform float t; uniform vec2 levels; uniform float clouds;
float h(vec2 q){ return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 q){ vec2 i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), f.x), f.y); }
float fbm(vec2 q){ return 0.5 * n(q) + 0.25 * n(q * 2.0) + 0.125 * n(q * 4.0); }
void main(){
  vec2 c = floor(vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) / cell);
  vec2 uv = (c + 0.5) * cell / size;
  vec3 col = texture2D(photo, uv).rgb;
  float l = clamp((dot(col, vec3(0.299, 0.587, 0.114)) - levels.x) / (levels.y - levels.x), 0.0, 1.0);
  float sky = texture2D(mask, uv).r;
  l += sky * clouds * (fbm(vec2(uv.x * 4.0 + t * 0.008, uv.y * 11.0)) - 0.45) * (1.0 - uv.y);
  l = clamp(l, 0.0, 0.999) * 3.0;
  float band = floor(l), f = l - band;
  float th = texture2D(bayer, (mod(c, 4.0) + 0.5) / 4.0).r;
  float k = band + (f > th ? 1.0 : 0.0);
  vec3 o = k < 0.5 ? r0 : k < 1.5 ? r1 : k < 2.5 ? r2 : r3;
  gl_FragColor = vec4(o / 255.0, 1.0);
}`;

  // The 5th and 95th percentile of brightness, so every photo uses all four tones.
  function levelsOf(rgba) {
    const hist = new Uint32Array(256);
    let n = 0;
    for (let i = 0; i < rgba.length; i += 16) { hist[Math.round(rgba[i] * 0.299 + rgba[i + 1] * 0.587 + rgba[i + 2] * 0.114)]++; n++; }
    let acc = 0, lo = 0, hi = 255;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc < n * 0.05) lo = v; if (acc < n * 0.95) hi = v; }
    return [lo / 255, Math.max(lo + 10, hi) / 255];
  }

  function texture(gl, unit, source, w, h, format) {
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    if (w) gl.texImage2D(gl.TEXTURE_2D, 0, format, w, h, 0, format, gl.UNSIGNED_BYTE, source);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    return tex;
  }

  // image: a loaded <img>; maskRgba/mw/mh: sky mask (red 255 = sky). Returns { draw(t), setRamp(ramp), cpu }.
  function mount(canvas, image, maskRgba, mw, mh, { cell = 3, clouds = 0.25 } = {}) {
    const probe = document.createElement('canvas');
    probe.width = 480; probe.height = 270;
    const pc = probe.getContext('2d');
    pc.drawImage(image, 0, 0, 480, 270);
    const small = pc.getImageData(0, 0, 480, 270).data;
    const levels = levelsOf(small);
    let ramp = [[0, 0, 0], [46, 31, 74], [140, 132, 155], [233, 233, 239]];

    const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: false });
    if (!gl) return cpuMount(canvas, small, levels, () => ramp, (r) => { ramp = r; });
    canvas.width = 1920; canvas.height = 1080;
    // The canvas keeps one context across remounts; free the last mount's program and textures first.
    const old = canvas.blacboxGl;
    if (old) { old.textures.forEach((t) => gl.deleteTexture(t)); gl.deleteBuffer(old.buf); gl.deleteProgram(old.prog); }
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const textures = [
      texture(gl, 0, image),
      texture(gl, 1, maskRgba, mw, mh, gl.RGBA),
      texture(gl, 2, new Uint8Array(BAYER.map((v) => Math.round(((v + 0.5) / 16) * 255))), 4, 4, gl.LUMINANCE),
    ];
    canvas.blacboxGl = { prog, buf, textures };
    const u = (name) => gl.getUniformLocation(prog, name);
    gl.uniform1i(u('photo'), 0); gl.uniform1i(u('mask'), 1); gl.uniform1i(u('bayer'), 2);
    gl.uniform2f(u('size'), 1920, 1080);
    gl.uniform1f(u('cell'), cell);
    gl.uniform1f(u('clouds'), clouds);
    gl.uniform2f(u('levels'), levels[0], levels[1]);
    gl.viewport(0, 0, 1920, 1080);
    return {
      gpu: true,
      setRamp(r) { ramp = r; ['r0', 'r1', 'r2', 'r3'].forEach((k, i) => gl.uniform3f(u(k), r[i][0], r[i][1], r[i][2])); },
      draw(t) { gl.uniform1f(u('t'), t); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); },
    };
  }

  // Without WebGL: a still 480x270 dither, redrawn only when the palette changes.
  function cpuMount(canvas, small, levels, getRamp, putRamp) {
    canvas.width = 480; canvas.height = 270;
    const ctx = canvas.getContext('2d'), img = ctx.createImageData(480, 270);
    function render() {
      const r = getRamp();
      for (let y = 0; y < 270; y++) for (let x = 0; x < 480; x++) {
        const i = (y * 480 + x) * 4;
        let l = (small[i] * 0.299 + small[i + 1] * 0.587 + small[i + 2] * 0.114) / 255;
        l = Math.min(0.999, Math.max(0, (l - levels[0]) / (levels[1] - levels[0]))) * 3;
        const band = Math.floor(l), c = r[band + ((l - band) > (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16 ? 1 : 0)];
        img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
    }
    return { gpu: false, setRamp(r) { putRamp(r); render(); }, draw() {} };
  }

  const api = { mount, levelsOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BlacboxPixelGL = api;
})(typeof window !== 'undefined' ? window : globalThis);

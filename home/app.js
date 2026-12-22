// Family Home: the only file that touches the page. The maths lives in the pure modules loaded before it.
(function () {
  'use strict';
  performance.mark('app.js');
  const $ = (id) => document.getElementById(id);
  const query = new URLSearchParams(location.search);
  // The TV app gets test options from `ares-launch -p '{"debug":1}'` instead of the address bar.
  try { for (const [k, v] of Object.entries(JSON.parse(window.PalmSystem?.launchParams || '{}'))) query.set(k, String(v)); } catch { /* no launch params */ }
  const W = 1920, H = 1080;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const Sky = window.BlacboxSkyCore, Sun = window.BlacboxSun, Focus = window.BlacboxFocus, Palette = window.BlacboxPalette;
  const Koi = window.BlacboxKoi, Fall = window.BlacboxFall, Horizon = window.BlacboxHorizon, Weather = window.BlacboxWeather;
  const PixelGL = window.BlacboxPixelGL;
  const BACK_KEYS = new Set([461, 27, 8]); // webOS Back, Escape, Backspace
  const rgb = (c) => `rgb(${c.map(Math.round).join(',')})`;

  // ?time=HH:MM previews a time of day and ?speed=N runs the clock N minutes a second, for tuning the sky.
  const realStart = Date.now();
  const speed = Number(query.get('speed') ?? 0);
  const startAt = (() => {
    if (!query.has('time')) return realStart;
    const [h, m] = query.get('time').split(':').map(Number);
    const d = new Date(realStart);
    d.setHours(h || 0, m || 0, 0, 0);
    return d.getTime();
  })();
  const clock = () => new Date(startAt + (Date.now() - realStart) * (speed ? speed * 60 : 1));

  const store = {
    get(k, fallback) { try { const v = localStorage.getItem(`familyhome.${k}`); return v === null ? fallback : JSON.parse(v); } catch { return fallback; } },
    set(k, v) { try { localStorage.setItem(`familyhome.${k}`, JSON.stringify(v)); } catch { /* storage off: choice lasts until reload */ } },
  };

  let settings = {};
  let buttons = [], focus = 0, area = 'row', ccItems = [], ccFocus = 0;
  let aura = null, auraEl = null, movedAt = -1e9;
  let lastInput = Date.now(), resting = false, falling = null, swallowClick = false;
  let cardTimer = null, toastTimer = null;
  let ramp = Palette.MORNING[0].ramp, sunAltitude = 0;
  let weather = null, picture = {};

  function fit() {
    const s = Math.min(innerWidth / W, innerHeight / H);
    $('stage').style.transform = `translate(${(innerWidth - W * s) / 2}px, ${(innerHeight - H * s) / 2}px) scale(${s})`;
  }

  function toast(message) {
    $('toast').textContent = message;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2500);
  }

  // ---- The TV's own services, and the caretaker for what LG refuses the app itself ----
  const onTv = typeof window.PalmServiceBridge === 'function' && location.protocol === 'file:';
  const bridges = new Set();
  function luna(uri, params, onMessage, waitMs = 4000) {
    return new Promise((resolve, reject) => {
      const bridge = new window.PalmServiceBridge();
      bridges.add(bridge); // a subscription's bridge must stay referenced or its callbacks stop
      bridge.onservicecallback = (msg) => {
        const r = JSON.parse(msg);
        if (onMessage) return onMessage(r);
        bridges.delete(bridge);
        if (r.returnValue === false) reject(new Error(r.errorText || 'the TV refused'));
        else resolve(r);
      };
      bridge.call(uri, JSON.stringify(params));
      if (onMessage) return resolve(bridge);
      // Some services never answer an app they don't trust.
      setTimeout(() => { bridges.delete(bridge); reject(new Error('the TV did not answer')); }, waitMs);
    });
  }

  // What LG refuses the app itself goes to the caretaker, a small program of ours on the same TV. In the browser preview the
  // Mac's dev server stands in for it.
  const DEV = { picture: 'picture', screenOff: 'screen-off', launch: 'launch' };
  async function caretaker(method, body) {
    if (onTv) return luna(`luna://com.blacbox.familyhome.service/${method}`, body ?? {}, undefined, 9000);
    if (query.get('launch') !== 'tv' || !DEV[method]) throw new Error('dry run');
    const res = await fetch(DEV[method], body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.error ?? `the dev server answered ${res.status}`);
    return out;
  }
  const tellCaretaker = (on) => { if (onTv) caretaker('resting', { on }).catch((e) => note(`caretaker: ${e.message}`)); };

  // Resolves true when the app was asked to open, false when it couldn't be (the user has been told why).
  async function launch(item) {
    try { await (onTv ? luna('luna://com.webos.applicationManager/launch', { id: item.appId }) : caretaker('launch', { appId: item.appId })); return true; }
    catch (e) { toast(e.message === 'dry run' ? `Dry run: would open ${item.title}` : `Couldn't open ${item.title}: ${e.message}`); return false; }
  }

  async function readPicture() {
    try { picture = (await caretaker('picture')).settings; }
    catch (e) { note(`picture: ${e.message}`); picture = {}; }
  }
  const note = (m) => { if (query.has('debug')) $('debug').dataset.err = m.slice(0, 80); };

  async function changePicture(change) {
    const before = picture;
    picture = { ...before, ...change };
    buildCc(); // the button answers the press at once; the TV takes about a second
    try {
      const now = (await caretaker('picture', change)).settings;
      if (Object.keys(change).some((k) => now[k] !== change[k])) throw new Error('the TV ignored it');
      picture = now;
    } catch (e) {
      picture = before;
      toast(e.message === 'dry run' ? `Dry run: would set ${JSON.stringify(change)}` : `Couldn't change the picture: ${e.message}`);
    }
    buildCc();
  }

  // LG shows its own screensaver over any app after a few idle minutes; Family Home's koi are the screensaver here.
  function holdScreenSaver() {
    if (!onTv) return;
    const clientName = `com.blacbox.familyhome.${Date.now()}`; // new for every page: the TV keeps a closed page's name, refuses it to the next one, and then waits for an answer nobody gives
    let count = 0;
    const show = (m) => { if (query.has('debug')) $('debug').dataset.saver = m.slice(0, 110); };
    luna('luna://com.webos.service.tvpower/power/registerScreenSaverRequest', { subscribe: true, clientName }, (r) => {
      count++;
      show(`#${count} ${new Date().toLocaleTimeString()} ${JSON.stringify(r)}`);
      if (r.timestamp !== undefined) {
        luna('luna://com.webos.service.tvpower/power/responseScreenSaverRequest', { clientName, ack: false, timestamp: r.timestamp })
          .then((x) => show(`#${count} answered ${JSON.stringify(x)}`))
          .catch((e) => show(`#${count} answer failed: ${e.message}`));
      }
    }).catch((e) => show(`register failed: ${e.message}`));
  }

  // An HDMI box can leave the TV at 50 pictures a second, which drops every sixth frame of everything that moves here.
  // Two seconds of a tiny 60 fps clip, full screen behind the home, moves it to 60, and it stays there (measured 2026-12-22).
  // While it plays, half the frames are late, so it runs only when nobody is pressing anything, and the first press drops it.
  let smoothed = false, clip = null;
  const dropClip = () => { clip?.remove(); clip = null; };
  async function to60() {
    if (!onTv || smoothed || clip || document.hidden) return;
    const v = clip = Object.assign(document.createElement('video'), { muted: true, loop: true, src: 'v60.mp4' });
    v.style.cssText = 'position:absolute;left:0;top:0;width:1920px;height:1080px;z-index:-1';
    document.body.prepend(v);
    try { await v.play(); await new Promise((r) => setTimeout(r, 2500)); } catch (e) { if (clip === v) note(`60 Hz: ${e.message}`); }
    if (clip === v) { smoothed = true; dropClip(); }
  }

  // ---- Look: the sun palette, backgrounds, depth ----
  function applyLook() {
    const mode = query.get('mode') ?? settings.look?.mode ?? 'auto';
    const now = clock();
    const lat = settings.look?.lat ?? 51.48, lon = settings.look?.lon ?? 0;
    sunAltitude = mode === 'night' ? -90 : mode === 'day' ? 90 : Sun.altitude(now, lat, lon);
    const { sunrise, sunset } = Sun.sunTimes(now, lat, lon);
    ramp = Palette.paletteAt(sunAltitude, now.getTime() < (sunrise.getTime() + sunset.getTime()) / 2);
    if (pixel) { pixel.setRamp(ramp); snapshotFront(); }
    followSun();
  }
  // This hour's light, painted into each photo as it is made. Night photos are dark already: a light dim, not the full evening one.
  function hourLight(wall) {
    const day = wall.set === 'night' ? 0.8 : Math.max(0, Math.min(1, (sunAltitude + 6) / 30));
    return { dim: 0.55 + 0.45 * day, tint: [ramp[2], ramp[1], ramp[0]].map(rgb), strength: 0.65 - 0.25 * day };
  }

  // "Follow the sun": the wallpaper set follows the sun's height; a new photo is only swapped in while nobody is using the TV.
  const Sets = window.BlacboxSets;
  const FADE_MS = 2600; // long enough to feel calm, short enough not to linger half-way
  let follow = true, wakes = 0, changedAt = 0, quietDone = 0;
  function sunView() {
    const w = Sets.pick(wallpapers(), Sets.setFor(sunAltitude), clock(), wakes, settings.look?.minutes ?? 5);
    return w ? wallpapers().indexOf(w) + 1 : 0;
  }
  function followSun() {
    if (!follow || typeof view === 'undefined') return;
    const want = sunView(), since = Date.now() - changedAt, quiet = Date.now() - lastInput;
    if (want === view) return;
    // Behind the koi nobody sees it, and loading one costs the fish a hitch, so only now and then.
    if (resting) { if (since > 30 * 60000) { view = want; showView(); } return; }
    if (document.hidden || sinking || photos.busy || !Sets.mayChange(quiet, idleMs(), since) || area !== 'row' || !$('island').hidden) return;
    view = want;
    showView(reduce ? 0 : FADE_MS);
  }
  function quietRoom() {
    const quiet = Date.now() - lastInput, turns = Sets.quietTurns(quiet, idleMs());
    if (quiet > 4000 && !photos.busy && !rehearsal && area === 'row') to60();
    if (turns < quietDone) quietDone = 0;
    if (turns > quietDone) { quietDone = turns; wakes++; followSun(); }
    if (!photos.busy && quiet >= idleMs()) sinkToKoi();
  }

  const wallpapers = () => settings.wallpapers ?? [];
  let view = 0, style = 'pixel', pixel = null, front = null;
  // view 0 is the living sky; view n is wallpaper n-1.
  function views() { return 1 + wallpapers().length; }

  // The screen fades in once, when the first view is drawn, so a half-built Family Home is never seen.
  function ready() { if (!$('stage').classList.contains('ready')) performance.mark('ready'); $('stage').classList.add('ready'); }

  const photos = window.BlacboxPhotos.mount({ behind: $('photo'), front: $('front'), time: $('home').querySelector('.time'),
    // Like the lock screen, the glass clock takes a pale tint of the sky behind it; from dusk to dawn it turns warmer and softer.
    dress: (time, { tint, bright }) => {
      time.style.setProperty('--glass', sunAltitude < -6 ? 'hsl(32 70% 88% / 0.6)' : `hsl(${tint} 95% / 0.84)`);
      time.classList.toggle('bright', bright);
    } });
  async function showPhoto(wall, ms) {
    const wanted = () => wallpapers()[view - 1] === wall;
    try {
      if (wanted() && await photos.show(wall, hourLight(wall), { ms })) { if (!changedAt) performance.mark('photo'); changedAt = Date.now(); }
    } catch (e) { note(`photo ${wall.file}: ${e.message}`); } // one that won't load must not keep the screen black
    ready();
  }

  // ms: how long the old photo takes to become the new one; 0 is at once, for when nobody can see it.
  function showView(ms = 0) {
    const wall = view > 0 ? wallpapers()[view - 1] : null;
    if (wall && style === 'photo') { $('sky').hidden = true; $('photo').hidden = $('front').hidden = false; showPhoto(wall, ms); return; }
    $('sky').hidden = Boolean(wall);
    for (const id of ['photo', 'pixel', 'front']) $(id).hidden = true;
    pixel = null;
    $('home').querySelector('.time').style.top = '64px';
    $('home').querySelector('.time').classList.remove('bright');
    if (!wall) { ready(); return; }
    const img = new Image();
    img.onload = () => {
      if (wallpapers()[view - 1] !== wall) return;
      const mw = 480, mh = 270, mc = document.createElement('canvas');
      mc.width = mw; mc.height = mh;
      // On the CPU: reading a GPU canvas back made the page wait for the busy graphics thread, up to 0.7 s on the TV.
      const g = mc.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0, mw, mh);
      const rows = Horizon.horizonRows(g.getImageData(0, 0, mw, mh).data, mw, mh);
      const skyMap = () => {
        const sky = new Uint8Array(mw * mh * 4);
        for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {
          const i = (y * mw + x) * 4;
          sky[i] = y < rows[x] ? 255 : 0; sky[i + 3] = 255;
        }
        return sky;
      };
      // The land mask is one filled outline of the smoothed horizon, so its edge is antialiased instead of stepped.
      const edge = Horizon.smooth(rows);
      g.clearRect(0, 0, mw, mh);
      g.beginPath(); g.moveTo(0, mh);
      for (let x = 0; x < mw; x++) g.lineTo(x + 0.5, edge[x]);
      g.lineTo(mw, mh); g.closePath();
      g.fillStyle = '#000'; g.fill();
      const maskUrl = `url(${mc.toDataURL()})`;
      let peak = null;
      for (let x = Math.round(mw * 0.3); x < mw * 0.7; x++) if (rows[x] < mh) peak = Math.min(peak ?? mh, rows[x]);
      const fit = peak === null ? { top: 64, depth: false } : Horizon.fitClock(edge, mw, mh, { W, H });
      // How bright the photo is behind the clock, after stretching to the full range: bright skies get the stronger clock.
      g.drawImage(img, 0, 0, mw, mh); // the canvas held the land mask; read the photo again
      const photoPx = g.getImageData(Math.round(mw * 0.3), Math.round(mh * 0.08), Math.round(mw * 0.4), Math.round(mh * 0.25)).data;
      const lv = PixelGL.levelsOf(g.getImageData(0, 0, mw, mh).data);
      let sum = 0;
      for (let i = 0; i < photoPx.length; i += 4) sum += (photoPx[i] * 0.299 + photoPx[i + 1] * 0.587 + photoPx[i + 2] * 0.114) / 255;
      const behind = (sum / (photoPx.length / 4) - lv[0]) / (lv[1] - lv[0]);
      // Like the lock screen, the clock takes a light tint of the sky behind it: the photo's hue, held to a pale pastel.
      $('home').querySelector('.time').style.setProperty('--glass', `hsl(${Horizon.tintOf(photoPx)} 95% / 0.84)`);
      $('home').querySelector('.time').classList.toggle('bright', behind > 0.62);
      $('home').querySelector('.time').style.top = `${fit.top}px`;
      const depth = wall.depth !== false && fit.depth;
      front = $('front');
      front.style.webkitMaskImage = front.style.maskImage = maskUrl;
      try { pixel = PixelGL.mount($('pixel'), img, skyMap(), mw, mh, { cell: settings.look?.pixel ?? 3 }); }
      catch (e) { toast(`Pixel view failed: ${e.message}`); return; }
      $('pixel').hidden = false;
      front.hidden = !depth;
      applyLook();
      ready();
    };
    img.src = wall.file;
  }

  // The land layer over the clock, for the pixel view: a still copy of the land, refreshed when the palette changes.
  // drawImage copies on the GPU; toDataURL would PNG-encode 1920x1080 on the TV's CPU every palette change.
  let frontCanvas = null;
  function snapshotFront() {
    if (!pixel || style !== 'pixel' || !front) return;
    pixel.draw((performance.now() - started) / 1000);
    const src = $('pixel');
    if (!frontCanvas) { frontCanvas = document.createElement('canvas'); front.appendChild(frontCanvas); }
    frontCanvas.width = src.width; frontCanvas.height = src.height;
    frontCanvas.getContext('2d').drawImage(src, 0, 0);
  }

  // ---- Clock, date and weather ----
  function tick() {
    const d = clock();
    let h = d.getHours();
    if ((settings.clock?.hours ?? 12) === 12) h = h % 12 || 12;
    // Every clock on screen (one is fading out during a photo change), and only when the minute turns: writing it repaints the big digits.
    const now = `${h}:${String(d.getMinutes()).padStart(2, '0')}`;
    for (const el of document.querySelectorAll('.clock')) if (el.textContent !== now) el.textContent = now;
    const date = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
    const line = weather ? `${date}  ·  ${Math.round(weather.temp)}°  ${weather.text}` : date;
    if ($('meta').textContent !== line) $('meta').textContent = line;
  }

  async function updateWeather() {
    try {
      const res = await fetch(Weather.weatherUrl(settings.look?.lat ?? 51.48, settings.look?.lon ?? 0), { signal: AbortSignal.timeout(8000) });
      const c = (await res.json()).current;
      weather = { temp: c.temperature_2m, ...Weather.describe(c.weather_code) };
    } catch { /* offline: the line shows the date only */ }
    tick();
  }

  // ---- App row ----
  function setFocus(i) {
    const moved = i !== focus;
    focus = i;
    buttons.forEach((b, j) => b.el.classList.toggle('focus', area === 'row' && j === i));
    moveAura(moved);
  }

  // The light around the focused tile pulls from tile to tile like liquid. Its two edges are separate springs: the leading
  // edge is quick and the trailing edge lags, so the rim stretches towards the next tile and then draws its tail in.
  const spring = (x, v, target, k, zeta, dt) => { const a = k * (target - x) - 2 * zeta * Math.sqrt(k) * v; v += a * dt; return [x + v * dt, v]; };
  const LIFT = 10, GROW = 1.1; // what .tile.focus does to the tile, so the rim sits on its edge
  const rim = { l: 0, r: 0, vl: 0, vr: 0, tl: 0, tr: 0, y: 0, h: 0, th: 0, rad: 0, trad: 0, color: [1, 1, 1], to: [1, 1, 1], moving: false, last: 0, placed: false };
  function drawAura(now) {
    const R = rim;
    if (!aura || area !== 'row' || (!R.moving && now - R.last < 30)) return; // at rest the light drifts slowly, so 30 frames a second are plenty
    const dt = Math.min(1 / 30, (now - R.last) / 1000 || 1 / 60), ease = Math.min(1, dt * 14);
    R.last = now;
    if (R.moving) {
      const right = R.tr > R.r; // moving right: the right edge leads
      [R.l, R.vl] = spring(R.l, R.vl, R.tl, right ? 210 : 560, 0.86, dt);
      [R.r, R.vr] = spring(R.r, R.vr, R.tr, right ? 560 : 210, 0.86, dt);
      R.h += (R.th - R.h) * ease; R.rad += (R.trad - R.rad) * ease;
      movedAt = now;
      if (Math.abs(R.tl - R.l) + Math.abs(R.tr - R.r) < 0.6 && Math.abs(R.vl) + Math.abs(R.vr) < 6) { R.moving = false; R.l = R.tl; R.r = R.tr; }
      auraEl.style.transform = `translate(${(R.l + R.r) / 2}px, ${R.y}px)`;
    }
    R.color = R.color.map((c, i) => c + (R.to[i] - c) * ease);
    const w = R.r - R.l, thin = Math.sqrt(Math.max(1, w / (R.tr - R.tl))); // it thins as it stretches, keeping its volume
    aura.draw({ w, h: R.h / thin, radius: R.rad / thin, color: R.color, t: now / 1000 });
  }
  function moveAura(moved) {
    const b = buttons[focus], R = rim;
    if (!auraEl || !b) return;
    auraEl.style.opacity = area === 'row' ? '1' : '0';
    const w = b.el.offsetWidth * GROW, cx = b.el.offsetLeft + b.el.offsetWidth / 2;
    R.to = (b.accent ?? '255,255,255').split(',').map((c) => c / 255);
    R.tl = cx - w / 2; R.tr = cx + w / 2; R.y = b.el.offsetTop + b.el.offsetHeight / 2 - LIFT;
    R.th = b.el.offsetHeight * GROW; R.trad = parseFloat(getComputedStyle(b.el).borderTopLeftRadius) * (b.el.classList.contains('more') ? b.el.offsetWidth / 100 : 1) * GROW;
    if (moved && R.placed && !reduce) { R.moving = true; return; }
    Object.assign(R, { l: R.tl, r: R.tr, vl: 0, vr: 0, h: R.th, rad: R.trad, color: R.to, moving: false, placed: true });
    auraEl.style.transform = `translate(${cx}px, ${R.y}px)`;
  }

  function buildRow() {
    const row = $('row');
    row.textContent = '';
    auraEl = document.createElement('canvas');
    auraEl.className = 'aura';
    auraEl.setAttribute('aria-hidden', 'true');
    row.appendChild(auraEl);
    aura = window.BlacboxAura?.mount(auraEl) ?? null;
    rim.placed = false;
    const icons = settings.icons ?? {};
    const items = [...(settings.buttons ?? []).map((b) => ({ ...b, kind: 'app' })), { title: 'More', kind: 'more' }];
    // Tiles shrink to fit as apps are added: the row keeps 72 px margins and room for the ••• button.
    const apps = items.length - 1;
    row.style.setProperty('--tile-w', `${Math.min(232, Math.floor((W - 144 - 124 - 28 * apps) / apps))}px`);
    buttons = items.map((item, i) => {
      const el = document.createElement('button');
      el.className = item.kind === 'more' ? 'tile more' : item.text ? 'tile word' : item.logo ? 'tile logo' : 'tile';
      el.setAttribute('aria-label', item.title);
      const icon = item.logo ? { file: item.logo, color: item.color ?? '#ffffff' } : icons[item.appId];
      if (item.kind === 'more') el.textContent = '•••';
      else if (icon && !item.text) {
        el.style.background = icon.color;
        item.accent = Focus.accent(null, icon.color);
        const img = document.createElement('img');
        img.src = icon.file; img.alt = '';
        img.onerror = () => { img.remove(); el.textContent = item.title; };
        // Some icons (Spotify) carry their own square background; paint the tile in that colour so it reads edge to edge.
        img.onload = () => {
          try {
            const c = document.createElement('canvas');
            c.width = c.height = 4;
            const g = c.getContext('2d', { willReadFrequently: true }); // on the CPU: reading back from the graphics chip stalls the TV
            g.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight, 0, 0, 4, 4);
            const [r, gr, b, a] = g.getImageData(0, 0, 1, 1).data;
            if (a > 200) el.style.background = `rgb(${r},${gr},${b})`;
            c.width = c.height = 12;
            g.drawImage(img, 0, 0, 12, 12);
            const accent = Focus.accent(g.getImageData(0, 0, 12, 12).data, icon.color);
            if (accent) { buttons[i].accent = accent; if (focus === i) moveAura(false); }
          } catch { /* keep the brand colour */ }
        };
        el.appendChild(img);
      } else el.textContent = item.title;
      el.addEventListener('mouseenter', () => { if (area === 'corner') leaveCorner(); if (area === 'row') setFocus(i); });
      el.addEventListener('click', () => { closeCc(); setFocus(i); activate(); });
      row.appendChild(el);
      return Object.assign(item, { el });
    });
    setFocus(0);
  }

  function activate() {
    const b = buttons[focus];
    if (b.kind === 'more') openCc();
    else openApp(b);
  }

  // Opening an app: the tile grows to fill the screen in its own colour with its icon in the middle, then the app
  // starts. Coming back to Family Home fades the cover away. Without motion, the app just starts.
  function openApp(b) {
    if (document.querySelector('.opener')) return; // already opening: a second OK must not launch twice
    if (reduce) return launch(b);
    const stage = $('stage').getBoundingClientRect(), k = stage.width / W, r = b.el.getBoundingClientRect();
    const cover = document.createElement('div');
    cover.className = 'opener';
    cover.style.cssText = `left:${(r.left - stage.left) / k}px;top:${(r.top - stage.top) / k}px;width:${r.width / k}px;height:${r.height / k}px;background:${b.el.style.background || '#1d1220'}`;
    const icon = b.el.querySelector('img');
    if (icon) cover.appendChild(icon.cloneNode());
    $('stage').appendChild(cover);
    requestAnimationFrame(() => requestAnimationFrame(() => cover.classList.add('full')));
    setTimeout(async () => {
      if (!(await launch(b))) { cover.classList.add('gone'); setTimeout(() => cover.remove(), 700); return; }
      // On the TV the cover stays until the app is in front (the page is hidden) and fades on return; the timer is
      // only a fallback for an app that never opened. In the browser preview there is no app, so it fades soon.
      const fallback = onTv ? 8000 : 1500;
      setTimeout(() => cover.classList.add('gone'), fallback);
      setTimeout(() => cover.remove(), fallback + 700);
    }, 420);
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) smoothed = false; // what was on in between may have changed the TV's rate
    if (!document.hidden) document.querySelectorAll('.opener').forEach((c) => { c.classList.add('gone'); setTimeout(() => c.remove(), 700); });
  });

  // ---- Control centre: one bar that grows out of the ••• button. Left and Right choose, OK presses, Down or Back closes. ----
  async function screenOff() {
    toast('Turning the screen off. Press any button to bring it back.');
    await new Promise((r) => setTimeout(r, 1800));
    try { await caretaker('screenOff', {}); }
    catch (e) { toast(e.message === 'dry run' ? 'Dry run: would turn the screen off' : `Couldn't turn the screen off: ${e.message}`); }
  }

  // Three big buttons, the things the family reaches for: film picture, screen off with the music on, and the TV's settings.
  // Hick's law: three choices read at a glance from the sofa; everything else lives in the TV's own settings.
  const ICONS = {
    film: '<svg viewBox="0 0 24 24"><rect x="3" y="10" width="18" height="10.5" rx="2.4"/><g class="clap"><path d="M3.2 9.8 L4 6.6 a1.6 1.6 0 0 1 1.6-1.2 H19.4 a1.6 1.6 0 0 1 1.6 1.6 V9.8 Z"/><path d="M8.2 5.6 6.8 9.6M13.4 5.6 12 9.6M18.4 5.6 17 9.6"/></g></svg>',
    moon: '<svg viewBox="0 0 24 24"><path class="moon" d="M19.5 14.6A8 8 0 1 1 10 4.3a6.4 6.4 0 0 0 9.5 10.3z"/><path class="star" d="M18 3.6v3.6M16.2 5.4h3.6"/><path class="star" d="M21 9.2v1.6M20.2 10h1.6"/></svg>',
    gear: '<svg viewBox="0 0 24 24"><g class="gear"><circle cx="12" cy="12" r="6.3"/><circle cx="12" cy="12" r="2.3"/><path d="M12 2.6v3M12 18.4v3M2.6 12h3M18.4 12h3M5.35 5.35l2.15 2.15M16.5 16.5l2.15 2.15M5.35 18.65l2.15-2.15M16.5 7.5l2.15-2.15"/></g></svg>',
  };
  function ccButtons() {
    const apps = Object.fromEntries((settings.controls?.apps ?? []).map((a) => [a.appId, a]));
    const film = settings.controls?.filmMode ?? 'cinema', everyday = settings.controls?.everydayMode ?? 'normal';
    const filmOn = picture.pictureMode === film;
    return [
      { id: 'film', label: filmOn ? 'Film is on' : 'Film', says: filmOn ? 'Press to go back to the everyday picture' : 'Warmer and calmer, for films', icon: ICONS.film, on: filmOn, run: () => changePicture({ pictureMode: filmOn ? everyday : film }) },
      { id: 'moon', label: 'Screen off', says: 'The picture sleeps, the sound stays', icon: ICONS.moon, run: screenOff },
      { id: 'gear', label: 'Settings', says: 'The TV\u2019s own settings', icon: ICONS.gear, run: () => apps['com.palm.app.settings'] && launch(apps['com.palm.app.settings']) },
    ];
  }

  // One bar in the middle, and the whole room shows what the chosen button will do before it is pressed (chosen 2026-12-22).
  function buildCc() {
    const cc = $('cc');
    if (cc.hidden) return;
    ccItems = ccButtons();
    if (!cc.firstChild) {
      cc.innerHTML = '<div class="room r-film"></div><div class="room r-moon"></div><div class="room r-gear"></div><div class="lbx top"></div><div class="lbx bottom"></div><div class="cc-bar"><div class="cc-thumb"></div></div><div class="cc-say" role="status"></div><div class="cc-credit"></div>';
      ccItems.forEach((b, i) => {
        const el = document.createElement('button');
        el.className = 'cc-btn';
        el.innerHTML = b.icon;
        el.addEventListener('mouseenter', () => { if (area === 'cc') { ccFocus = i; paintCc(); } });
        el.addEventListener('click', () => { ccFocus = i; paintCc(); pressCc(); });
        cc.querySelector('.cc-bar').appendChild(el);
      });
    }
    const els = cc.querySelectorAll('.cc-btn');
    ccItems.forEach((b, i) => { b.el = els[i]; b.el.setAttribute('aria-label', `${b.label}. ${b.says}`); });
    // Most photos are CC BY or BY-SA, which ask for the photographer's credit: shown here for the photo on screen.
    const credit = view > 0 ? wallpapers()[view - 1]?.credit : null;
    cc.querySelector('.cc-credit').textContent = credit ? `Photo: ${credit}` : '';
    paintCc();
  }

  function paintCc() {
    const cc = $('cc'), open = area === 'cc';
    if (!cc.firstChild) return;
    ccItems.forEach((b, i) => b.el?.classList.toggle('focus', i === ccFocus));
    cc.querySelectorAll('.room').forEach((r, i) => r.classList.toggle('show', open && i === ccFocus));
    cc.classList.toggle('film-hint', open && ccFocus === 0);
    cc.classList.toggle('film-on', open && ccFocus === 0 && Boolean(ccItems[0]?.on));
    const b = ccItems[ccFocus];
    if (b) cc.querySelector('.cc-say').textContent = `${b.label} · ${b.says}`;
    moveThumb(!open || cc.classList.contains('opening') && !thumb.placed);
  }

  // The bar's light thumb pulls like liquid: the leading edge goes first and the tail catches up.
  const THUMB_W = 230, thumb = { l: 0, r: THUMB_W, vl: 0, vr: 0, to: 0, running: false, last: 0, placed: false };
  function moveThumb(snap) {
    const el = $('cc').querySelector('.cc-thumb'), T = thumb;
    T.to = ccFocus * THUMB_W;
    if (snap || reduce) { Object.assign(T, { l: T.to, r: T.to + THUMB_W, vl: 0, vr: 0, placed: true }); el.style.transform = `translateX(${T.l}px)`; return; }
    if (T.running || T.l === T.to) return;
    T.running = true; T.last = performance.now();
    requestAnimationFrame(function step(now) {
      const dt = Math.min(1 / 30, (now - T.last) / 1000 || 1 / 60), right = T.to > T.l;
      T.last = now;
      [T.l, T.vl] = spring(T.l, T.vl, T.to, right ? 190 : 520, 0.8, dt);
      [T.r, T.vr] = spring(T.r, T.vr, T.to + THUMB_W, right ? 520 : 190, 0.8, dt);
      const w = T.r - T.l;
      const still = Math.abs(T.l - T.to) + Math.abs(T.r - T.to - THUMB_W) < 0.6 && Math.abs(T.vl) + Math.abs(T.vr) < 8;
      if (still) { T.l = T.to; T.r = T.to + THUMB_W; T.running = false; }
      el.style.transform = still ? `translateX(${T.l}px)` : `translateX(${(T.l + T.r) / 2 - THUMB_W / 2}px) scale(${w / THUMB_W}, ${Math.sqrt(THUMB_W / Math.max(THUMB_W, w))})`;
      if (!still) requestAnimationFrame(step);
    });
  }

  function pressCc() {
    const b = ccItems[ccFocus];
    if (!b) return;
    b.el.classList.add('press');
    setTimeout(() => b.el.classList.remove('press'), 130);
    b.run();
  }

  // Left and right walk the three buttons; Down or Back closes, the way it opened.
  function moveCc(key) {
    if (key === 'ArrowDown') return closeCc();
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      ccFocus = Math.max(0, Math.min(ccItems.length - 1, ccFocus + (key === 'ArrowRight' ? 1 : -1)));
      paintCc();
    }
  }

  function openCc() {
    endRehearsal(); // one still running would hide the panel when it ends
    const cc = $('cc');
    cc.hidden = cc.inert = false;
    area = 'cc'; ccFocus = 0; thumb.placed = false;
    setFocus(focus);
    $('home').classList.add('cc-open');
    buildCc();
    cc.classList.remove('closing');
    cc.classList.add('opening');
    paintCc();
    // Asking for the picture mode waits until the panel has landed: before the first frame it added about 30 ms to the key press.
    setTimeout(async () => { await readPicture(); if (area === 'cc') buildCc(); }, reduce ? 0 : 450);
  }

  function closeCc() {
    const cc = $('cc');
    if (cc.hidden || cc.classList.contains('closing')) return;
    area = 'row';
    setFocus(buttons.length - 1);
    $('home').classList.remove('cc-open');
    cc.classList.remove('opening');
    cc.classList.add('closing');
    cc.inert = true;
    paintCc();
    setTimeout(() => {
      if (area === 'cc') return; // opened again while it was closing
      cc.hidden = true;
      cc.classList.remove('closing');
      ccFocus = 0;
      paintCc();
    }, reduce ? 0 : 240);
  }

  // The TV compiles GPU shaders the first time an effect is drawn, and drops them again between launches: the first
  // opening of the control centre froze for about 300 ms (traced 2026-12-22). So it is played once at 1% opacity
  // while the home is still, where a freeze can't be seen, and any input ends it.
  let rehearsal = null, rehearsalTimer = null;
  function rehearseSoon() {
    clearTimeout(rehearsalTimer);
    rehearsalTimer = setTimeout(rehearseCc, 1500);
  }
  function rehearseCc() {
    if (resting || falling || sinking) return; // waking up asks for it again
    if (photos.busy || area !== 'row' || !$('cc').hidden || !$('island').hidden || Date.now() - lastInput < 1200) return rehearseSoon();
    const cc = $('cc'), timing = { duration: 500 };
    cc.hidden = false;
    buildCc();
    rehearsal = [
      cc.animate([{ opacity: 0.005 }, { opacity: 0.012 }], timing),
      cc.querySelector('.cc-bar').animate([{ transform: 'translate(780px, 300px) scale(0.16, 0.5)' }, { transform: 'none' }], timing),
      ...[$('row'), $('home').querySelector('.time')].map((el) => el.animate([{ opacity: 0.999 }, { opacity: 0.99 }], timing)),
    ];
    rehearsal[0].onfinish = endRehearsal;
  }
  function endRehearsal() {
    if (!rehearsal) return;
    $('cc').hidden = true;
    rehearsal.forEach((a) => a.cancel());
    rehearsal = null;
  }

  // ---- The corner: Wi-Fi and AirPlay, buttons that open into an island in the middle ----
  let chip = 'wifi'; // the corner button in use, and the card it opens
  function focusCorner(which = 'wifi') {
    area = 'corner';
    chip = which;
    setFocus(focus);
    for (const c of ['wifi', 'airplay']) $(`${c}-chip`).classList.toggle('focus', c === chip);
  }
  function leaveCorner() {
    area = 'row';
    $(`${chip}-chip`).classList.remove('focus');
    setFocus(focus);
  }
  for (const c of ['wifi', 'airplay']) {
    $(`${c}-chip`).addEventListener('mouseenter', () => { if (area !== 'cc' && $('island').hidden) focusCorner(c); });
    $(`${c}-chip`).addEventListener('click', () => { closeCc(); focusCorner(c); openCard(); });
  }

  // The AirPlay button is there only while the TV's own AirPlay answers. A TV that has just started gets asked again soon.
  let airplayTimer = 0;
  async function checkAirplay() {
    clearTimeout(airplayTimer);
    airplayTimer = setTimeout(checkAirplay, 30000);
    let r;
    try { r = query.has('airplay') ? { on: query.get('airplay') !== 'off', name: query.get('airplay') } : await caretaker('airplay'); }
    catch (e) { return note(`airplay: ${e.message}`); } // no answer is not an "off": keep what was known and ask again
    $('airplay-name').textContent = r.name || 'this TV';
    if (!r.on && area === 'corner' && chip === 'airplay') { closeCard(); leaveCorner(); toast('AirPlay is off on this TV'); }
    $('airplay-chip').hidden = !r.on;
    clearTimeout(airplayTimer);
    airplayTimer = setTimeout(checkAirplay, r.on ? 300000 : 30000);
  }

  // The island grows out of the chip (FLIP: measure both boxes, animate transform and opacity only) and shrinks back into it.
  const ISLAND_MS = 460, ISLAND_EASE = 'cubic-bezier(0.2, 0.9, 0.22, 1.04)';
  function chipToIsland() {
    const stage = $('stage').getBoundingClientRect(), k = stage.width / W;
    const a = $(`${chip}-chip`).getBoundingClientRect(), b = $(`${chip}-card`).getBoundingClientRect();
    const sx = a.width / b.width, sy = a.height / b.height;
    const dx = (a.left + a.width / 2 - (b.left + b.width / 2)) / k, dy = (a.top + a.height / 2 - (b.top + b.height / 2)) / k;
    return `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`;
  }
  let islandAnim = [], islandOpen = false;
  function animateIsland(open) {
    islandAnim.forEach((x) => x.cancel());
    const card = $('island'), inner = $(`${chip}-card`), from = chipToIsland();
    const dir = open ? 'normal' : 'reverse', fill = 'both';
    islandAnim = [
      card.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ISLAND_MS * 0.7, easing: 'ease', direction: dir, fill }),
      inner.animate([{ transform: from, opacity: 0.4 }, { transform: 'none', opacity: 1 }], { duration: ISLAND_MS, easing: open ? ISLAND_EASE : 'cubic-bezier(0.4, 0, 0.6, 1)', direction: dir, fill }),
      ...[...inner.children].map((c) => c.animate([{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1 }], { duration: ISLAND_MS, easing: 'ease', direction: dir, fill })),
    ];
    return islandAnim[1].finished.catch(() => {});
  }

  function openCard() {
    for (const c of ['wifi', 'airplay']) $(`${c}-card`).hidden = c !== chip;
    $('island').setAttribute('aria-label', chip === 'wifi' ? 'Wi-Fi' : 'AirPlay');
    if (chip === 'airplay') checkAirplay();
    const wifi = settings.wifi ?? {};
    const ready = Boolean(wifi.name && wifi.password);
    $('wifi-qr').hidden = !ready;
    $('wifi-pass-label').hidden = !ready;
    $('wifi-scan-label').hidden = !ready;
    $('wifi-name').textContent = ready ? wifi.name : 'Wi-Fi not set up yet';
    $('wifi-pass').textContent = ready ? wifi.password : '';
    if (ready) {
      $('wifi-qr').onerror = () => { $('wifi-qr').hidden = true; };
      $('wifi-qr').src = `wifi.svg?${Date.now()}`;
    }
    $('island').hidden = false;
    islandOpen = true;
    if (!reduce) animateIsland(true);
    clearTimeout(cardTimer);
    cardTimer = setTimeout(closeCard, (wifi.cardSeconds ?? 60) * 1000);
  }

  async function closeCard() {
    clearTimeout(cardTimer);
    if ($('island').hidden || !islandOpen) return;
    islandOpen = false;
    if (!reduce) await animateIsland(false);
    if (islandOpen) return; // opened again while it was closing
    $('island').hidden = true;
    islandAnim.forEach((x) => x.cancel());
    islandAnim = [];
  }

  // ---- Living sky ----
  const sky = $('sky');
  const skyCtx = sky.getContext('2d');
  let skyImage, skyParams, skyCost = 0, lastSky = 0, lastPixel = 0;
  const started = performance.now();

  function setupSky() {
    const [gw, gh] = settings.sky?.grid ?? [192, 108];
    sky.width = gw;
    sky.height = gh;
    skyImage = skyCtx.createImageData(gw, gh);
    skyParams = Object.assign({}, Sky.PARAMS, Sky.HOME, settings.sky?.params);
  }

  function drawSky(now) {
    const t0 = performance.now();
    Sky.render(skyImage.data, sky.width, sky.height, (now - started) / 1000 + 20, settings.sky?.seed ?? 19, ramp, skyParams);
    skyCtx.putImageData(skyImage, 0, 0);
    skyCost = Sky.frameCost(skyCost, performance.now() - t0);
  }

  // ---- Koi ----
  const koi = $('koi');
  koi.width = W;
  koi.height = H;
  let pond;
  // The pond's GPU context and worker start at the first quiet moment, not with the page: webOS is short of memory just
  // after a launch, and moving it around froze the page for up to 280 ms (measured 2026-12-22).
  function readyKoi() {
    if (pond === undefined) pond = window.BlacboxPond?.mount(koi, { Koi, Fall, koi: settings.koi, still: reduce }) ?? null;
  }
  function warmKoi() {
    // Wait for a quiet spell well before the koi are due, and step aside whenever someone picks up the remote.
    const quietFor = Date.now() - lastInput, need = Math.min(45000, idleMs() / 3);
    if (quietFor < need || area !== 'row' || !$('island').hidden) setTimeout(warmKoi, Math.max(1000, need - quietFor));
    else readyKoi();
  }

  const KOI_CLOCK_PX = 240, LEAVE_MS = 450, SINK_MS = 2400, FISH_AT = 1500;
  let sinking = null, traveller = null, anims = [];
  const anim = (el, frames, o) => { const a = el.animate(frames, { fill: 'both', ...o }); anims.push(a); return a; };

  function clockBox() {
    const stage = $('stage').getBoundingClientRect(), k = stage.width / W, r = $('clock').getBoundingClientRect();
    return { left: (r.left - stage.left) / k, top: (r.top - stage.top) / k, width: r.width / k, height: r.height / k };
  }
  // The clock that travels: it lifts off exactly over the home's clock, stays on screen for the whole rest, and flies back
  // on waking. There is never a second clock to switch to.
  function liftClock() {
    const src = $('clock'), cs = getComputedStyle(src), box = clockBox();
    const el = document.createElement('div');
    el.className = 'clock traveller';
    el.textContent = src.textContent;
    el.style.cssText = `left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px;line-height:${box.height}px;color:${cs.color};text-shadow:${cs.textShadow}`;
    $('stage').insertBefore(el, koi); // over the dark, under the fish
    src.style.opacity = '0.003'; // out of sight but still drawn: drawing the big digits again on waking cost the TV a visible hitch
    // It dims by opacity alone, to 16% white: a colour change would repaint the digits every frame on the TV.
    const rest = { transform: `translate(${W / 2 - box.left - box.width / 2}px, ${H / 2 - box.top - box.height / 2}px) scale(${KOI_CLOCK_PX / parseFloat(cs.fontSize)})`, opacity: Math.min(1, 0.16 / (parseFloat(cs.color.split(',')[3]) || 1)) };
    traveller = { el, rest, box };
    return traveller;
  }
  function returnClock(ms) {
    if (!traveller) return;
    const { el, box } = traveller, { transform, opacity } = getComputedStyle(el), now = clockBox(); // another wallpaper may have moved the clock meanwhile
    traveller = null;
    el.getAnimations().forEach((a) => a.cancel());
    const done = () => { el.remove(); if (!traveller) $('clock').style.opacity = ''; };
    if (reduce || !ms) return done();
    el.animate([{ transform, opacity }, { transform: `translate(${now.left + now.width / 2 - box.left - box.width / 2}px, ${now.top + now.height / 2 - box.top - box.height / 2}px)`, opacity: 1 }], { duration: ms, easing: 'cubic-bezier(0.3, 0, 0.15, 1)', fill: 'forwards' }).onfinish = done;
  }
  function liftDark(ms) {
    const dark = $('dark'), { opacity } = getComputedStyle(dark);
    anims.forEach((a) => a.cancel());
    anims = [];
    if (!ms) { dark.hidden = true; return; }
    dark.animate([{ opacity }, { opacity: 0 }], { duration: ms, easing: 'ease-out' }).onfinish = () => { if (!sinking && !resting) dark.hidden = true; };
    dark.style.opacity = '0';
  }

  // Idle: the tiles leave, the land lets go of the clock, the clock settles in the middle as the light goes, and the fish
  // gather out of the dark around it. Transform and opacity only.
  function sinkToKoi() {
    if (reduce) return startResting(true);
    closeCc();
    readyKoi();
    const tiles = [...$('row').querySelectorAll('.tile')], leave = { duration: LEAVE_MS, easing: 'ease-out' };
    sinking = { timers: [] };
    tiles.forEach((t, i) => { const now = getComputedStyle(t).transform; anim(t, [{ transform: now, opacity: 1 }, { transform: `translateY(46px) ${now === 'none' ? '' : now}`, opacity: 0 }], { duration: 620, delay: i * 38, easing: 'cubic-bezier(0.4, 0, 0.8, 0.5)' }); });
    for (const el of [$('meta'), $('front'), document.querySelector('.corner'), auraEl]) if (el) anim(el, [{ opacity: getComputedStyle(el).opacity }, { opacity: 0 }], leave);
    sinking.timers.push(setTimeout(() => {
      const { el, rest } = liftClock();
      $('dark').style.opacity = '1';
      $('dark').hidden = false;
      koi.hidden = false;
      anim($('dark'), [{ opacity: 0 }, { opacity: 1 }], { duration: 2100, easing: 'ease-in-out' });
      anim(el, [{ transform: 'none', opacity: 1 }, rest], { duration: SINK_MS, easing: 'cubic-bezier(0.5, 0, 0.25, 1)' });
      pond?.play(FISH_AT);
      sinking.timers.push(setTimeout(() => { sinking = null; startResting(); }, SINK_MS + 50));
    }, LEAVE_MS));
  }

  function endSink() {
    if (!sinking) return;
    sinking.timers.forEach(clearTimeout);
    sinking = null;
    pond?.stop();
    koi.hidden = true;
    liftDark(300);
    returnClock(300);
  }

  function idleMs() {
    return query.has('idle') ? Number(query.get('idle')) * 1000 : (settings.koi?.idleMinutes ?? 3) * 60000;
  }

  // fromBlack: LG's screensaver was on screen, so start on black, never painting the home, and let the fish gather there.
  function startResting(fromBlack = false) {
    closeCc();
    readyKoi();
    resting = true;
    tellCaretaker(true);
    if (fromBlack) {
      const { el, rest } = liftClock();
      $('dark').style.opacity = '1';
      $('dark').hidden = false;
      anim(el, [{ ...rest, opacity: 0 }, rest], { duration: reduce ? 0 : 1200, easing: 'ease-out' });
      koi.hidden = false;
      pond?.play(reduce ? 0 : 500);
    }
    $('home').classList.add('away');
    // Everything that moved is let go now, under the black, and the home stays drawn there: doing it on waking dropped frames.
    traveller.el.style.transform = traveller.rest.transform;
    traveller.el.style.opacity = traveller.rest.opacity;
    if (!fromBlack) { anims.forEach((a) => a.cancel()); anims = []; }
    // The next photo goes in once the fish are swimming, so every wake opens onto a fresh view; loading it can stall the TV a moment.
    clearTimeout(freshPhoto);
    freshPhoto = setTimeout(() => { if (resting && follow) { wakes++; view = sunView(); showView(); } }, 9000);
    ready();
  }
  let freshPhoto = 0;

  function startFall() {
    if (reduce || !pond) return endFall();
    falling = true;
    $('home').classList.remove('away');
    liftDark(Fall.DURATION);
    returnClock(520);
    pond.fall(endFall);
  }

  function endFall() {
    falling = null;
    resting = false;
    tellCaretaker(false);
    clearTimeout(freshPhoto);
    pond?.stop();
    koi.hidden = true;
    $('home').classList.remove('away');
    if (!$('dark').hidden) liftDark(0);
    if (traveller) returnClock(0);
    lastInput = Date.now();
    rehearseSoon();
  }

  // Any input counts as activity; while the koi swim it only wakes the screen and does nothing else.
  function noteInput() {
    lastInput = Date.now();
    dropClip();
    endRehearsal();
    if (sinking && !resting) { endSink(); return true; }
    endSink();
    if (falling) { endFall(); return true; }
    if (resting) { startFall(); return true; }
    return false;
  }

  // ---- Input ----
  let lastKey = 'none';
  document.addEventListener('keydown', (e) => { lastKey = `${e.key}/${e.keyCode}`; }, { capture: true });
  // The debug readout also shows what the Magic Remote's wheel and pointer send, to design around them.
  document.addEventListener('wheel', (e) => { lastKey = `wheel ${Math.round(e.deltaY)}`; }, { capture: true, passive: true });
  document.addEventListener('cursorStateChange', (e) => { lastKey = `pointer ${e.detail?.visibility ? 'shown' : 'hidden'}`; });
  document.addEventListener('keydown', (e) => {
    if (noteInput()) { e.preventDefault(); return; }
    const arrow = e.key.startsWith('Arrow');
    if (!$('island').hidden) {
      if (BACK_KEYS.has(e.keyCode) || e.key === 'Enter') { closeCard(); e.preventDefault(); }
      return;
    }
    if (area === 'corner') {
      e.preventDefault();
      if (e.key === 'Enter') return openCard();
      if (e.key === 'ArrowLeft' && !$('airplay-chip').hidden) return focusCorner('airplay');
      if (e.key === 'ArrowRight') return focusCorner('wifi');
      if (BACK_KEYS.has(e.keyCode) || e.key === 'ArrowDown') return leaveCorner();
      return;
    }
    if (area === 'cc') {
      e.preventDefault();
      if (BACK_KEYS.has(e.keyCode)) return closeCc();
      if (e.key === 'Enter') return pressCc();
      if (arrow) moveCc(e.key);
      return;
    }
    // Back on the home screen stays here; left alone, the TV would leave the app.
    if (BACK_KEYS.has(e.keyCode)) { e.preventDefault(); return; }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { setFocus(Focus.next(focus, e.key, buttons.length)); e.preventDefault(); }
    else if (e.key === 'ArrowUp' && buttons[focus].kind === 'more') { openCc(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { focusCorner(); e.preventDefault(); }
    else if (e.key === 'Enter') { activate(); e.preventDefault(); }
  });
  // The Magic Remote's gyro pointer jitters; only a deliberate move counts as someone being there.
  let lastPointer = null;
  document.addEventListener('mousemove', (e) => {
    if (lastPointer && Math.hypot(e.screenX - lastPointer.x, e.screenY - lastPointer.y) < 12) return;
    lastPointer = { x: e.screenX, y: e.screenY };
    noteInput();
  }, { capture: true, passive: true });
  document.addEventListener('wheel', () => { noteInput(); }, { capture: true, passive: true });
  document.addEventListener('pointerdown', (e) => {
    if (noteInput()) {
      swallowClick = true;
      setTimeout(() => { swallowClick = false; }, 400);
      e.preventDefault();
    }
  }, { capture: true });
  document.addEventListener('click', (e) => {
    if (swallowClick) { swallowClick = false; e.stopPropagation(); e.preventDefault(); return; }
    if (e.target === $('island')) closeCard();
    else if (!$('cc').hidden && !e.target.closest('#cc') && !e.target.closest('.more')) closeCc();
  }, { capture: true });

  // ---- Frame loop ----
  let fps = 0, frames = 0, fpsAt = 0;
  function frame(now) {
    frames++;
    if (now - fpsAt >= 1000) { fps = frames; frames = 0; fpsAt = now; }
    if (!resting && !falling) {
      drawAura(now);
      if (!sky.hidden && now - movedAt > 600 && now - lastSky >= 1000 / (reduce ? 1 / 60 : (settings.sky?.fps ?? 6))) { lastSky = now; drawSky(now); }
      if (pixel && pixel.gpu && !reduce && now - movedAt > 600 && now - lastPixel >= 1000 / (settings.look?.fps ?? 10)) { lastPixel = now; pixel.draw((now - started) / 1000); }
    }
    if (query.has('debug')) $('debug').textContent = `${fps} fps · sky ${skyCost.toFixed(1)} ms · koi ${(pond?.cost() ?? 0).toFixed(1)} ms · sun ${sunAltitude.toFixed(0)}° · ${pixel ? (pixel.gpu ? 'gpu' : 'cpu') : 'no pixel'} · ${falling ? 'fall' : resting ? 'koi' : area} · key ${lastKey}${$('debug').dataset.err ? ' · ' + $('debug').dataset.err : ''}${$('debug').dataset.saver ? ' · saver ' + $('debug').dataset.saver : ''}`;
    requestAnimationFrame(frame);
  }

  function init() {
    performance.mark('init');
    fit();
    addEventListener('resize', fit);
    settings = window.BLACBOX_SETTINGS ?? {};
    tick(); // the clock is right on the first frame, never "--:--"
    setTimeout(ready, 2500); // if the first wallpaper is slow, show the screen anyway
    $('debug').hidden = !query.has('debug');
    // Photos that follow the sun are built in for now. Test options can still pick a view or style.
    style = query.get('style') ?? 'photo';
    const wanted = query.has('view') ? Number(query.get('view')) : 1;
    follow = !query.has('view');
    applyLook(); // works out the sun's height, which the first photo choice needs
    performance.mark('applyLook');
    view = follow ? sunView() : Math.max(0, Math.min(views() - 1, wanted || 0));
    setupSky();
    performance.mark('setupSky');
    buildRow();
    performance.mark('buildRow');
    showView();
    performance.mark('showView');
    tick();
    updateWeather();
    performance.mark('updateWeather');
    holdScreenSaver();
    tellCaretaker(false); // this first word also starts the caretaker if it isn't running
    performance.mark('holdScreenSaver');
    checkAirplay();
    warmKoi();
    rehearseSoon();
    setInterval(tick, 1000);
    // It costs about 85 ms on the TV, so it skips a turn while someone is pressing keys or the clock is sinking.
    setInterval(() => { if (speed || (!sinking && Date.now() - lastInput > 2000)) applyLook(); }, speed ? 500 : 30000);
    setInterval(updateWeather, (settings.weather?.minutes ?? 15) * 60000);
    setInterval(() => {
      if (!resting && !falling && !sinking && $('island').hidden) quietRoom();
    }, 1000);
    requestAnimationFrame(frame);
    // The caretaker opens Family Home with { rest: 1 } when LG's screensaver starts: go straight to the koi.
    if (query.has('rest')) startResting(true);
  }
  // With handlesRelaunch the TV resumes this page instead of reloading it, and the page must bring itself forward.
  document.addEventListener('webOSRelaunch', (e) => {
    const sys = window.webOSSystem ?? window.PalmSystem;
    const p = e.detail || {};
    // Go to black and the koi before coming forward, so the home screen left from last time never flashes.
    const rest = p.rest && !resting;
    if (rest) { endSink(); lastInput = 0; startResting(true); }
    // Test option: `ares-launch … -p '{"view":N}'` shows one wallpaper without restarting; a cold start follows the sun again.
    if (p.view !== undefined) { follow = false; view = Math.max(0, Math.min(views() - 1, Number(p.view) || 0)); showView(); }
    const activate = () => { try { sys?.activate?.(); } catch { /* older firmware: the TV brings it forward itself */ } };
    if (!rest) return activate();
    // Two frames lets the black land first; a page in the background may get no frames, so a timer backs it up.
    let done = false;
    const once = () => { if (!done) { done = true; activate(); } };
    requestAnimationFrame(() => requestAnimationFrame(once));
    setTimeout(once, 120);
  });

  init();
})();

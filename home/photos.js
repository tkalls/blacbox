// One photo to the next. Each photo is made ready out of sight: decoded, dimmed and tinted once, and its land cut out to stand
// in front of the clock. The change itself then only moves opacity and position, which the TV does at full speed; tinting and
// masking live on every frame, as before, it could not.
(function (root) {
  'use strict';
  const W = 1920, H = 1080, MW = 480, MH = 270, HIDDEN = '0.003'; // not 0: the TV skips what it can't see, and would then load it mid-change
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const frame = () => new Promise((r) => requestAnimationFrame(r));
  const decoded = (src) => { const img = new Image(); img.src = src; return img.decode().then(() => img); };
  const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

  // Where the clock sits on this photo, its colour, and the land that hides part of it, from a small copy of the photo.
  function read(img) {
    const mask = canvas(MW, MH), g = mask.getContext('2d', { willReadFrequently: true }); // on the CPU: reading back from the graphics chip stalls the TV
    g.drawImage(img, 0, 0, MW, MH);
    const px = g.getImageData(0, 0, MW, MH).data, Horizon = root.BlacboxHorizon;
    const rows = Horizon.horizonRows(px, MW, MH), edge = Horizon.smooth(rows);
    const land = rows.slice(Math.round(MW * 0.3), Math.round(MW * 0.7)).some((y) => y < MH);
    const { top, depth } = land ? Horizon.fitClock(edge, MW, MH, { W, H }) : { top: 64, depth: false };
    // Behind the clock: a bright sky gets the stronger clock, and the glass takes a pale tint of the sky's own colour.
    const sky = g.getImageData(Math.round(MW * 0.3), Math.round(MH * 0.08), Math.round(MW * 0.4), Math.round(MH * 0.25)).data;
    const [low, high] = root.BlacboxPixelGL.levelsOf(px);
    let sum = 0;
    for (let i = 0; i < sky.length; i += 4) sum += (sky[i] * 0.299 + sky[i + 1] * 0.587 + sky[i + 2] * 0.114) / 255;
    const bright = (sum / (sky.length / 4) - low) / (high - low) > 0.62;
    g.clearRect(0, 0, MW, MH);
    g.beginPath(); g.moveTo(0, MH);
    for (let x = 0; x < MW; x++) g.lineTo(x + 0.5, edge[x]);
    g.lineTo(MW, MH); g.closePath(); g.fill();
    return { top, depth, bright, tint: Horizon.tintOf(sky), mask };
  }

  // look: { dim, tint: [top, middle, bottom], strength }, the light of this hour, painted into the photo once.
  // step: a breath between the heavy parts, so whatever is moving keeps moving.
  async function make(wall, look, step) {
    const [full, small] = await Promise.all([decoded(wall.file), decoded(wall.thumb ?? wall.file)]);
    const facts = read(small);
    await step();
    const photo = canvas(W, H), g = photo.getContext('2d', { alpha: false });
    g.drawImage(full, 0, 0, W, H);
    await step();
    g.fillStyle = `rgba(0, 0, 0, ${1 - look.dim})`;
    g.fillRect(0, 0, W, H);
    const light = g.createLinearGradient(0, 0, 0, H);
    [0, 0.55, 1].forEach((at, i) => light.addColorStop(at, look.tint[i]));
    g.globalCompositeOperation = 'soft-light'; g.globalAlpha = look.strength; g.fillStyle = light;
    g.fillRect(0, 0, W, H);
    await step();
    let land = null;
    if (facts.depth && wall.depth !== false) {
      land = canvas(W, H);
      const l = land.getContext('2d');
      l.drawImage(facts.mask, 0, 0, W, H);
      l.globalCompositeOperation = 'source-in';
      l.drawImage(photo, 0, 0);
      await step();
    }
    return { photo, land, facts };
  }
  const drop = (scene) => { for (const c of [scene?.photo, scene?.land]) if (c) { c.remove(); c.width = c.height = 0; } }; // give the memory back now, not when the TV gets round to it

  // behind: holds the photo. front: holds the land, over the clock. time: the clock's block. dress(time, facts) colours it.
  function mount({ behind, front, time, dress }) {
    let scene = null, turn = 0, moving = [], last = Promise.resolve(), waiting = 0;
    // The first photo is made while the TV still hides the page, and a hidden page gets no frames: waiting for them held the first picture back 3 s.
    const step = () => (scene && !document.hidden ? frame() : undefined);
    async function show(wall, look, { ms = 0 } = {}) {
      waiting++;
      try {
        const mine = ++turn, next = await make(wall, look, step);
        moving.forEach((a) => a.finish());
        await last;
        if (mine !== turn) { drop(next); return false; }
        await (last = change(next, ms));
        return true;
      } finally { waiting--; }
    }
    async function change(next, ms) {
      const old = scene, was = parseFloat(time.style.top) || 64, shift = next.facts.top - was;
      scene = next;
      for (const [c, box] of [[next.photo, behind], [next.land, front]]) if (c) { c.className = 'layer'; box.appendChild(c); }
      const settle = () => { time.style.top = `${next.facts.top}px`; dress(time, next.facts); };
      if (!old || !ms) { settle(); drop(old); return; }
      // The clock as it was fades over the clock as it will be, and both make the same small move, so it reads as one clock.
      const ghost = time.cloneNode(true);
      ghost.removeAttribute('id');
      ghost.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
      ghost.setAttribute('aria-hidden', 'true');
      time.after(ghost);
      time.style.transition = 'none'; // the control centre's own fade would show a second clock for the first 0.3 s
      settle();
      const incoming = [next.photo, next.land, time].filter(Boolean);
      for (const el of incoming) el.style.opacity = HIDDEN;
      await frame(); await frame(); await wait(300); // the pictures reach the graphics chip while nothing moves
      const o = { duration: ms, easing: 'cubic-bezier(0.45, 0, 0.55, 1)', fill: 'both' }, move = (y) => `translateY(${y}px)`;
      moving = [
        ...[next.photo, next.land].filter(Boolean).map((el) => el.animate([{ opacity: HIDDEN }, { opacity: 1 }], o)),
        ...(old.land ? [old.land.animate([{ opacity: 1 }, { opacity: 0 }], o)] : []),
        time.animate([{ opacity: HIDDEN, transform: move(-shift) }, { opacity: 1, transform: move(0) }], o),
        ghost.animate([{ opacity: 1, transform: move(0) }, { opacity: 0, transform: move(shift) }], o),
      ];
      await Promise.allSettled(moving.map((a) => a.finished));
      for (const el of incoming) el.style.opacity = '';
      moving.forEach((a) => a.cancel());
      moving = [];
      getComputedStyle(time).opacity; // settle at full before the fade is allowed again
      time.style.transition = '';
      ghost.remove();
      drop(old);
    }
    return { show, get busy() { return waiting > 0; }, get changing() { return moving.length > 0; }, get facts() { return scene?.facts; } };
  }

  root.BlacboxPhotos = { mount };
})(window);

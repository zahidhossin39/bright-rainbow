// Bright Rainbow: "Grit", an angry ember fired from a wooden slingshot at effort towers.
// Canvas 2D, no deps. Aim preview and flight use the SAME fixed-step integrator, so the dotted
// guide always tells the truth. rAF runs only while something moves; idle is 0 fps (a blink is
// one redraw on a timer).
const EmberGame = (() => {
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a, b) => a + Math.random() * (b - a);
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const BASE_G = 1100;   // gravity, px/s²
  const STEP = 1 / 240;  // physics step
  const MAX_PULL = 62;   // px of band stretch at full power
  const C = 14;          // crate size
  const PED = 6;         // pedestal height
  const R = 10;          // ember radius

  // Effort heat ramp: amber -> orange -> red -> hot pink.
  const RAMP = [[255, 209, 102], [255, 159, 67], [255, 84, 54], [255, 40, 104]];
  function heat(frac, a = 1) {
    const f = clamp(frac, 0, 1) * (RAMP.length - 1);
    const i = Math.min(RAMP.length - 2, Math.floor(f)), t = f - i;
    const c = RAMP[i].map((v, k) => Math.round(lerp(v, RAMP[i + 1][k], t)));
    return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  }
  const mixRGB = (a, b, t, al = 1) => `rgba(${a.map((v, k) => Math.round(lerp(v, b[k], t))).join(',')},${al})`;

  // ---------------------------------------------------------------- sound (synthesized, no files)
  class Sfx {
    constructor(settings) { this.s = settings; this.ctx = null; this.last = {}; }
    ac() {
      if (!this.s.sound || this.s.calm) return null;
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        this.ctx = new AC();
        this.out = this.ctx.createGain();
        this.out.gain.value = 0.6;
        const comp = this.ctx.createDynamicsCompressor();
        this.out.connect(comp); comp.connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return this.ctx;
    }
    unlock() { this.ac(); }
    limit(k, ms) { const n = performance.now(); if (n - (this.last[k] || 0) < ms) return false; this.last[k] = n; return true; }
    noiseBuf() {
      if (!this.buf) {
        const c = this.ctx, b = c.createBuffer(1, c.sampleRate, c.sampleRate), d = b.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        this.buf = b;
      }
      return this.buf;
    }
    env(gain, t0, dur, attack = 0.004) {
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      g.connect(this.out);
      return g;
    }
    tone(type, f0, f1, dur, gain, delay = 0) {
      const c = this.ac(); if (!c) return;
      const t0 = c.currentTime + delay, o = c.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f0, t0);
      o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + dur);
      o.connect(this.env(gain, t0, dur)); o.start(t0); o.stop(t0 + dur + 0.03);
    }
    noise(type, f0, f1, dur, gain, q = 1, delay = 0) {
      const c = this.ac(); if (!c) return;
      const t0 = c.currentTime + delay, s = c.createBufferSource(), f = c.createBiquadFilter();
      s.buffer = this.noiseBuf(); s.loop = true;
      f.type = type; f.Q.value = q;
      f.frequency.setValueAtTime(f0, t0);
      f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
      s.connect(f); f.connect(this.env(gain, t0, dur)); s.start(t0, Math.random() * 0.5); s.stop(t0 + dur + 0.03);
    }
    creak(t) { if (!this.limit('creak', 60)) return; const f = 150 + t * 380; this.tone('sawtooth', f, f * 1.1, 0.07, 0.012 + t * 0.018); this.noise('bandpass', 1200 + t * 1800, 900, 0.05, 0.015, 6); }
    twang(p) { this.tone('triangle', 240 + p * 90, 62, 0.34, 0.15 + p * 0.1); this.tone('sine', 560, 150, 0.16, 0.05); this.noise('highpass', 3200, 1600, 0.07, 0.06); }
    whoosh(p) { this.noise('bandpass', 280, 1700, 0.5, 0.04 + p * 0.06, 0.9, 0.04); }
    impact(p, f) {
      this.tone('sine', 150, 34, 0.42, 0.28 + 0.25 * p);
      this.noise('lowpass', 2800, 220, 0.45 + f * 0.3, 0.2 + 0.25 * p, 0.7);
      if (f > 0.6) this.noise('bandpass', 900, 260, 0.7, 0.09, 2, 0.05);
    }
    clack() { if (!this.limit('clack', 45)) return; this.noise('bandpass', 700 + Math.random() * 900, 450, 0.06, 0.05, 5); }
    thud() { if (!this.limit('thud', 60)) return; this.tone('sine', 110, 48, 0.14, 0.11); this.noise('lowpass', 700, 150, 0.1, 0.05); }
    pop() { this.tone('sine', 460, 900, 0.09, 0.045); }
    chime() { [660, 880, 1175, 1568].forEach((f, i) => this.tone('sine', f, f * 1.01, 0.5, 0.05, i * 0.07)); }
    purr() {
      const c = this.ac(); if (!c) return;
      const t0 = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), lfo = c.createOscillator(), depth = c.createGain();
      s.buffer = this.noiseBuf(); s.loop = true; f.type = 'lowpass'; f.frequency.value = 320;
      g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(0.05, t0 + 0.15); g.gain.linearRampToValueAtTime(0.0001, t0 + 1.1);
      lfo.frequency.value = 24; depth.gain.value = 0.04; lfo.connect(depth); depth.connect(g.gain);
      s.connect(f); f.connect(g); g.connect(this.out); s.start(t0); lfo.start(t0); s.stop(t0 + 1.15); lfo.stop(t0 + 1.15);
    }
    locked() { this.tone('square', 150, 130, 0.07, 0.035); this.tone('square', 115, 100, 0.08, 0.035, 0.09); }
  }

  // ---------------------------------------------------------------- the game
  class SlingshotGame {
    constructor(root, opts) {
      this.root = root;
      this.opts = opts;
      this.s = opts.settings;
      this.canvas = root.querySelector('canvas');
      this.g = this.canvas.getContext('2d');
      this.labelsEl = root.querySelector('.br-labels');
      this.sfx = new Sfx(this.s);
      this.stops = []; this.index = 0; this.fixed = false;
      this.state = 'idle';          // idle | aiming | auto | flying | cooldown | respawn
      this.towers = []; this.parts = []; this.debris = []; this.texts = []; this.events = [];
      this.proj = { x: 0, y: 0, vx: 0, vy: 0, a: 0, va: 0 };
      this.pouch = { x: 0, y: 0, vx: 0, vy: 0, free: false };
      this.pull = null; this.plan = null; this.auto = null; this.flight = null; this.flash = null;
      this.anger = 0.2; this.blink = 0; this.look = { x: 1, y: 0 }; this.hideProj = false;
      this.shakeT = 0; this.shakeDur = 1; this.shakeAmp = 0; this.hitStop = 0; this.wiggle = 0; this.acc = 0;
      this.streak = 0; this.golden = false; this.raf = 0; this.last = 0;
      this.W = 0; this.H = 0; this.dpr = 1;
      this.lumps = Array.from({ length: 11 }, () => rand(-1, 1));
      this.bind();
      this.ro = new ResizeObserver(() => { this.layout(); this.draw(); });
      this.ro.observe(this.canvas);
      this.scheduleBlink();
    }

    destroy() {
      this.dead = true;
      cancelAnimationFrame(this.raf); this.raf = 0;
      clearTimeout(this.blinkTimer);
      this.ro.disconnect();
      if (this.sfx.ctx) this.sfx.ctx.close().catch(() => {});
    }
    get G() { return BASE_G * (this.s.gravity || 1); }
    curFrac() { const t = this.towers[this.index]; return t ? t.frac : 0; }
    after(sec, fn) { this.events.push({ t: sec, fn }); this.kick(); }

    // ------------------------------------------------ public API
    setStops(stops, index, fixed) {
      const changed = !!fixed !== this.fixed || stops.length !== this.stops.length || stops.some((s, i) => s.short !== (this.stops[i] || {}).short);
      this.stops = stops; this.fixed = !!fixed;
      this.index = clamp(index, 0, Math.max(0, stops.length - 1));
      if (changed) {
        this.towers = [];
        this.debris = [];
        this.layout();
        this.towers.forEach((t, i) => this.dropTower(t, 0.05 + i * 0.08));
        this.renderLabels();
      }
      this.syncLabels(); this.emitAim(); this.kick();
    }
    setIndex(i) { this.index = clamp(i, 0, this.stops.length - 1); this.syncLabels(); this.emitAim(); this.kick(); }
    refresh() { this.layout(); this.draw(); }

    // ------------------------------------------------ layout
    layout() {
      // Layout size, not getBoundingClientRect: a scaled host (menu open animation) must not resize the game.
      const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
      if (!w) return;
      this.dpr = Math.max(1, window.devicePixelRatio || 1) * (this.s.renderScale || 1);
      this.W = w; this.H = h;
      this.canvas.width = Math.round(w * this.dpr);
      this.canvas.height = Math.round(h * this.dpr);
      const gy = this.gy = this.H - 16;
      this.rest = { x: 76, y: gy - 60 };
      this.crotch = { x: 75, y: gy - 36 };
      this.tipBack = { x: 86, y: gy - 66 };
      this.tipFront = { x: 65, y: gy - 63 };
      const n = this.stops.length, x0 = 146, x1 = this.W - 30, old = this.towers;
      this.towers = this.fixed ? [] : this.stops.map((s, i) => {
        const frac = n > 1 ? i / (n - 1) : 1;
        const count = 1 + Math.round(frac * 3);
        const prev = old[i];
        return {
          x: n > 1 ? lerp(x0, x1, frac) : (x0 + x1) / 2,
          frac, count, mat: Math.round(frac * 3), top: gy - PED - count * C,
          crates: prev && prev.crates.length === count ? prev.crates : Array.from({ length: count }, () => ({ off: 0, v: 0, delay: 0 })),
          broken: prev ? prev.broken : false, wob: 0,
        };
      });
      // A full pull anywhere from ~30° to ~60° must carry past the last tower (range there is
      // sin(2θ) ≥ 0.85 of the 45° range). The ember launches from the pulled-back pouch, so measure
      // from there. Overshooting is safe: a shot off the right edge counts as the top tier.
      this.vmax = Math.sqrt(this.G * (x1 + 34 - (this.rest.x - MAX_PULL * 0.71)) / 0.8);
      this.K = this.vmax / MAX_PULL;
      if (!this.pouch.free) { this.pouch.x = this.rest.x; this.pouch.y = this.rest.y; }
      if (this.state === 'idle') { this.proj.x = this.pouch.x; this.proj.y = this.pouch.y; }
      this.placeLabels();
    }

    renderLabels() {
      this.labelsEl.replaceChildren();
      this.labelBtns = [];
      if (this.fixed) {
        const s = document.createElement('span');
        s.textContent = 'Fixed: this model has no effort levels';
        this.labelsEl.append(s);
        return;
      }
      this.stops.forEach((st, i) => {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = st.short; b.disabled = !!st.disabled; b.tabIndex = -1;
        b.addEventListener('click', (e) => { e.stopPropagation(); this.sfx.unlock(); this.autoShot(i); });
        this.labelsEl.append(b);
        this.labelBtns.push(b);
      });
      this.placeLabels();
    }
    // Center each label under its tower, then nudge neighbours apart so names never touch.
    placeLabels() {
      const btns = this.labelBtns || [];
      if (!btns.length || !this.W) return;
      const GAP = 8;
      const w = btns.map((b) => b.offsetWidth || b.textContent.length * 8 + 12);
      const x = btns.map((b, i) => (this.towers[i] ? this.towers[i].x : 0));
      for (let i = 1; i < x.length; i++) x[i] = Math.max(x[i], x[i - 1] + (w[i - 1] + w[i]) / 2 + GAP);
      const last = x.length - 1;
      x[last] = Math.min(x[last], this.W - w[last] / 2);
      for (let i = last - 1; i >= 0; i--) x[i] = Math.min(x[i], x[i + 1] - (w[i] + w[i + 1]) / 2 - GAP);
      btns.forEach((b, i) => { b.style.left = Math.round(x[i]) + 'px'; });
    }
    syncLabels() {
      const aimI = this.plan && (this.state === 'aiming' || this.state === 'auto') ? this.plan.i : -1;
      (this.labelBtns || []).forEach((b, i) => { b.classList.toggle('on', i === this.index); b.classList.toggle('aim', i === aimI && i !== this.index); });
      this.root.setAttribute('aria-valuenow', String(this.index));
      this.root.setAttribute('aria-valuetext', this.stops[this.index] ? this.stops[this.index].long : 'Fixed');
      this.root.style.setProperty('--br-accent', heat(aimI >= 0 ? this.towers[aimI].frac : this.curFrac()));
    }
    emitAim() {
      if (!this.opts.onAim) return;
      const aiming = this.state === 'aiming' || this.state === 'auto';
      this.opts.onAim({ aiming, predicted: aiming && this.plan ? this.plan.i : -1, power: this.pull ? Math.min(1, this.pull.len / MAX_PULL) : 0 });
    }

    // ------------------------------------------------ input
    bind() {
      const c = this.canvas;
      c.addEventListener('pointerdown', (e) => this.down(e));
      c.addEventListener('pointermove', (e) => this.move(e));
      c.addEventListener('pointerup', () => this.release());
      c.addEventListener('pointercancel', () => this.cancelAim());
      c.addEventListener('pointerleave', () => { if (this.state === 'idle') { this.hover = null; c.style.cursor = ''; this.draw(); } });
      this.root.addEventListener('keydown', (e) => this.key(e));
    }
    pt(e) {
      const r = this.canvas.getBoundingClientRect(), k = this.W / (r.width || this.W);
      return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k };
    }
    towerAt(p) {
      for (let i = 0; i < this.towers.length; i++) {
        const t = this.towers[i];
        if (Math.abs(p.x - t.x) < 18 && p.y > t.top - 22 && p.y < this.gy + 6) return i;
      }
      return -1;
    }
    down(e) {
      e.preventDefault(); e.stopPropagation();
      this.sfx.unlock();
      this.root.focus({ preventScroll: true });
      const p = this.pt(e);
      if (this.fixed) { this.wiggle = 1; this.sfx.locked(); this.kick(); return; }
      const ti = this.towerAt(p);
      if (ti >= 0) { this.autoShot(ti); return; }
      if (this.state !== 'idle') return;
      if (Math.hypot(p.x - this.proj.x, p.y - this.proj.y) < 36 || p.x < this.rest.x + 40) {
        this.state = 'aiming';
        this.emit('aim');
        this.grab = Math.hypot(p.x - this.proj.x, p.y - this.proj.y) < 36 ? { x: this.proj.x - p.x, y: this.proj.y - p.y } : { x: 0, y: 0 };
        this.canvas.setPointerCapture(e.pointerId);
        this.canvas.style.cursor = 'grabbing';
        this.aimTo(p);
        this.kick();
      }
    }
    move(e) {
      const p = this.pt(e);
      if (this.state === 'aiming') { this.aimTo(p); return; }
      if (this.state !== 'idle' || this.fixed) return;
      const overSling = Math.hypot(p.x - this.proj.x, p.y - this.proj.y) < 36 || p.x < this.rest.x + 40;
      this.canvas.style.cursor = this.towerAt(p) >= 0 ? 'pointer' : overSling ? 'grab' : '';
      const dx = p.x - this.proj.x, dy = p.y - this.proj.y, d = Math.hypot(dx, dy) || 1;
      this.look = { x: dx / d, y: dy / d };
      this.draw();
    }
    key(e) {
      if (this.fixed || !this.stops.length) return;
      const n = this.stops.length;
      let to = -1;
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') to = Math.min(n - 1, this.index + 1);
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') to = Math.max(0, this.index - 1);
      else if (e.key === 'Home') to = 0;
      else if (e.key === 'End') to = n - 1;
      else return;
      e.preventDefault(); e.stopPropagation();
      this.sfx.unlock();
      if (to !== this.index) this.autoShot(to);
    }

    aimTo(p) {
      let dx = p.x + this.grab.x - this.rest.x, dy = p.y + this.grab.y - this.rest.y;
      const len = Math.hypot(dx, dy);
      // The rubber stiffens near full stretch: a little give past MAX_PULL, then a hard stop.
      const eff = len > MAX_PULL ? MAX_PULL + Math.min(6, (len - MAX_PULL) * 0.1) : len;
      if (len > 0) { dx *= eff / len; dy *= eff / len; }
      dy = Math.min(this.rest.y + dy, this.gy - R - 1) - this.rest.y;
      this.pull = { x: dx, y: dy, len: Math.hypot(dx, dy) };
      this.proj.x = this.pouch.x = this.rest.x + dx;
      this.proj.y = this.pouch.y = this.rest.y + dy;
      const v = { x: -dx * this.K, y: -dy * this.K };
      this.plan = this.pull.len > 10 && v.x > 60 ? this.simulate(this.proj.x, this.proj.y, v.x, v.y) : null;
      if (this.plan) {
        this.plan.v = v;
        const t = this.towers[this.plan.i], d = Math.hypot(t.x - this.proj.x, t.top - this.proj.y) || 1;
        this.look = { x: (t.x - this.proj.x) / d, y: (t.top - this.proj.y) / d };
      }
      if (Math.abs(this.pull.len - (this.lastCreak || 0)) > 5) { this.sfx.creak(this.pull.len / MAX_PULL); this.lastCreak = this.pull.len; }
      this.syncLabels(); this.emitAim();
    }
    release() {
      if (this.state !== 'aiming') return;
      this.canvas.style.cursor = '';
      if (!this.plan) { this.cancelAim(); return; }
      this.fire(this.plan.v, Math.min(1, this.pull.len / MAX_PULL), this.plan, true);
    }
    cancelAim() {
      if (this.state !== 'aiming') return;
      this.state = 'idle';
      this.pouch.free = true; this.pouch.vx = this.pouch.vy = 0;
      this.pull = null; this.plan = null;
      this.syncLabels(); this.emitAim(); this.kick();
    }

    // Shot fired for you (label click, tower click, arrow keys): solve the launch speed that lands
    // on the tower top at a fixed angle, animate the pull, then fire through the normal path.
    autoShot(i) {
      if (this.fixed || this.state !== 'idle' || !this.towers[i] || (this.stops[i] && this.stops[i].disabled)) return;
      const t = this.towers[i], th = (i === this.towers.length - 1 ? 46 : 41) * Math.PI / 180;
      let len = 40, v = 0;
      for (let k = 0; k < 4; k++) {
        const x0 = this.rest.x - Math.cos(th) * len, y0 = this.rest.y + Math.sin(th) * len;
        const dx = t.x - x0, up = y0 - (t.top - 2);
        v = Math.sqrt(this.G * dx * dx / (2 * Math.cos(th) ** 2 * (dx * Math.tan(th) - up)));
        len = clamp(v / this.K, 14, MAX_PULL);
      }
      this.state = 'auto';
      this.emit('aim');
      this.auto = { t: 0, dur: 0.26, hold: 0.07, to: { x: -Math.cos(th) * len, y: Math.sin(th) * len }, v: { x: Math.cos(th) * v, y: -Math.sin(th) * v } };
      this.plan = { i, type: 'tower' };
      const d = Math.hypot(t.x - this.rest.x, t.top - this.rest.y) || 1;
      this.look = { x: (t.x - this.rest.x) / d, y: (t.top - this.rest.y) / d };
      this.syncLabels(); this.emitAim(); this.kick();
    }

    fire(v, power, plan, manual) {
      this.state = 'flying';
      Object.assign(this.proj, { vx: v.x, vy: v.y, a: 0, va: clamp(v.x * 0.03, 4, 18) });
      this.flight = { power, target: plan.i, direct: plan.type === 'tower', anger: this.anger, manual: !!manual };
      this.emit('fire', { manual: !!manual });
      this.pouch.free = true; this.pouch.vx = 0; this.pouch.vy = 0;
      this.pull = null; this.plan = null; this.acc = 0;
      this.sfx.twang(power); this.sfx.whoosh(power);
      this.syncLabels(); this.emitAim(); this.kick();
    }

    // ------------------------------------------------ physics
    step(b, dt) {
      const G = this.G;
      b.vy += G * dt; b.x += b.vx * dt; b.y += b.vy * dt;
      for (let i = 0; i < this.towers.length; i++) {
        const t = this.towers[i];
        if (hitRect(b, t.x - C / 2 - 1, t.top, t.x + C / 2 + 1, this.gy) || hitRect(b, t.x - 11, this.gy - PED, t.x + 11, this.gy)) return { type: 'tower', i };
      }
      if (b.y + R >= this.gy) {
        b.y = this.gy - R;
        if (b.vy > 90) { b.vy = -b.vy * 0.36; b.vx *= 0.7; return { type: 'bounce' }; }
        b.vy = 0;
        b.vx *= Math.max(0, 1 - 5 * dt);
        if (Math.abs(b.vx) < 14) return { type: 'rest', i: this.nearest(b.x) };
      }
      if (b.x > this.W + 40) return { type: 'out', i: this.towers.length - 1 };
      if (b.x < -40) return { type: 'out', i: 0 };
      return null;
    }
    simulate(x, y, vx, vy) {
      const b = { x, y, vx, vy }, pts = [];
      let land = null;
      for (let k = 1; k < 240 * 5; k++) {
        const ev = this.step(b, STEP);
        if (!land && k % 6 === 0) pts.push({ x: b.x, y: b.y });
        if (ev && !land) land = { x: b.x, y: b.y };
        if (ev && ev.type !== 'bounce') return { ...ev, pts, land };
      }
      return { type: 'rest', i: this.nearest(b.x), pts, land };
    }
    nearest(x) {
      let best = 0, d = Infinity;
      this.towers.forEach((t, i) => { const e = Math.abs(t.x - x); if (e < d) { d = e; best = i; } });
      return best;
    }

    // ------------------------------------------------ loop
    kick() {
      if (this.raf || this.dead) return;
      this.last = performance.now();
      this.raf = requestAnimationFrame((t) => this.frame(t));
    }
    frame(now) {
      this.raf = 0;
      if (!this.canvas.isConnected) return;
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      if (this.hitStop > 0) { this.hitStop -= dt; this.draw(true); this.raf = requestAnimationFrame((t) => this.frame(t)); return; }
      this.update(dt * this.timeScale());
      this.draw();
      if (this.busy()) this.raf = requestAnimationFrame((t) => this.frame(t));
    }
    timeScale() {
      if (RM || this.s.calm || !this.s.slowmo || this.state !== 'flying' || !this.flight.direct) return 1;
      if (this.flight.target !== this.towers.length - 1 || this.towers.length < 2) return 1;
      const t = this.towers[this.flight.target];
      return Math.hypot(this.proj.x - t.x, this.proj.y - t.top) < 70 ? 0.28 : 1;
    }
    busy() {
      return this.state !== 'idle' || this.pouch.free || this.parts.length || this.debris.length || this.texts.length || this.events.length
        || this.shakeT > 0 || this.wiggle > 0 || this.flash
        || this.towers.some((t) => t.wob > 0 || t.crates.some((c) => c.off !== 0 || c.v !== 0 || c.delay > 0))
        || Math.abs(this.anger - this.targetAnger()) > 0.01;
    }
    targetAnger() {
      if (this.state === 'aiming' || this.state === 'auto') {
        const p = this.pull ? Math.min(1, this.pull.len / MAX_PULL) : 0;
        const tf = this.plan && this.towers[this.plan.i] ? this.towers[this.plan.i].frac : 0;
        return clamp(0.08 + p * (0.45 + 0.55 * tf), 0, 1);
      }
      if (this.state === 'flying') return this.flight.anger;
      return 0.12 + 0.45 * this.curFrac();
    }

    update(dt) {
      for (const ev of this.events.slice()) {
        ev.t -= dt;
        if (ev.t <= 0) { this.events.splice(this.events.indexOf(ev), 1); ev.fn(); }
      }
      this.anger += (this.targetAnger() - this.anger) * Math.min(1, dt * 9);

      if (this.state === 'auto') {
        const a = this.auto;
        a.t += dt;
        const k = easeOut(Math.min(1, a.t / a.dur));
        this.pull = { x: a.to.x * k, y: a.to.y * k, len: Math.hypot(a.to.x, a.to.y) * k };
        this.proj.x = this.pouch.x = this.rest.x + this.pull.x;
        this.proj.y = this.pouch.y = this.rest.y + this.pull.y;
        if (Math.abs(this.pull.len - (this.lastCreak || 0)) > 6) { this.sfx.creak(this.pull.len / MAX_PULL); this.lastCreak = this.pull.len; }
        if (a.t >= a.dur + a.hold) {
          const plan = this.simulate(this.proj.x, this.proj.y, a.v.x, a.v.y);
          this.fire(a.v, Math.min(1, this.pull.len / MAX_PULL), plan, false);
        }
      }

      // Pouch spring (sub-stepped so a slow frame can't blow it up): the twang after release.
      if (this.pouch.free) {
        const p = this.pouch;
        for (let t = 0; t < dt; t += STEP) {
          const h = Math.min(STEP, dt - t);
          p.vx += (-1400 * (p.x - this.rest.x) - 15 * p.vx) * h;
          p.vy += (-1400 * (p.y - this.rest.y) - 15 * p.vy) * h;
          p.x += p.vx * h; p.y += p.vy * h;
        }
        if (Math.hypot(p.x - this.rest.x, p.y - this.rest.y) < 0.3 && Math.hypot(p.vx, p.vy) < 6) { p.free = false; p.x = this.rest.x; p.y = this.rest.y; }
      }
      if (this.state === 'idle') { this.proj.x = this.pouch.x; this.proj.y = this.pouch.y; this.proj.a *= 0.8; }

      if (this.state === 'flying') {
        this.acc += dt;
        while (this.acc >= STEP && this.state === 'flying') {
          this.acc -= STEP;
          const ev = this.step(this.proj, STEP);
          this.proj.a += this.proj.va * STEP;
          if (ev) this.onEvent(ev);
        }
        if (this.state === 'flying') {
          const n = Math.round(dt * 60 * (0.6 + this.anger * 1.6) * (this.s.calm ? 0.35 : 1) + Math.random());
          for (let k = 0; k < n; k++) this.parts.push({ kind: 'ember', x: this.proj.x + rand(-3, 3), y: this.proj.y + rand(-3, 3), vx: -this.proj.vx * 0.08 + rand(-20, 20), vy: -this.proj.vy * 0.08 + rand(-20, 10), g: 60, drag: 3, life: rand(0.25, 0.45), max: 0.45, size: rand(1.2, 2.4), f: this.anger, gold: this.golden });
        }
      }

      if (this.state === 'respawn') {
        const p = this.proj;
        p.vy += this.G * 1.3 * dt; p.y += p.vy * dt;
        if (p.y >= this.rest.y) {
          p.y = this.rest.y;
          if (p.vy > 70) { p.vy = -p.vy * 0.32; this.pouch.vy += 40; this.pouch.free = true; }
          else { p.vy = 0; this.state = 'idle'; }
        }
      }

      if ((this.state === 'aiming' || this.state === 'auto') && this.anger > 0.7 && Math.random() < dt * 40 * (this.anger - 0.6)) {
        this.parts.push({ kind: 'steam', x: this.proj.x + rand(-4, 4), y: this.proj.y - R, vx: rand(-10, 10), vy: rand(-45, -25), g: -20, drag: 1.5, life: 0.7, max: 0.7, size: 2 });
      }

      for (const t of this.towers) {
        for (const c of t.crates) {
          if (c.delay > 0) { c.delay -= dt; continue; }
          if (c.off < 0 || c.v !== 0) {
            c.v += this.G * 2 * dt; c.off += c.v * dt;
            if (c.off >= 0) { c.off = 0; if (c.v > 80) { c.v = -c.v * 0.3; this.sfx.clack(); } else c.v = 0; }
          }
        }
        if (t.wob > 0) t.wob = Math.max(0, t.wob - dt * 2.4);
      }

      for (const d of this.debris) {
        d.vy += this.G * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.a += d.va * dt;
        const half = d.size / 2;
        if (d.y + half >= this.gy) {
          d.y = this.gy - half;
          if (d.vy > 120) this.sfx.clack();
          d.vy = d.vy > 40 ? -d.vy * 0.3 : 0;
          d.vx *= 0.75; d.va *= 0.6;
        }
        if (d.x > this.W - half) { d.x = this.W - half; d.vx = -Math.abs(d.vx) * 0.4; d.va *= -0.6; this.sfx.clack(); }
        if (d.vy === 0) d.vx *= Math.max(0, 1 - 6 * dt);
        d.life -= dt;
      }
      this.debris = this.debris.filter((d) => d.life > 0);

      for (const p of this.parts) {
        p.life -= dt;
        const k = Math.max(0, 1 - p.drag * dt);
        p.vx *= k; p.vy = p.vy * k + p.g * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.kind === 'chip') { p.a += p.va * dt; if (p.y > this.gy - 1) { p.y = this.gy - 1; p.vy *= -0.3; p.vx *= 0.6; p.va *= 0.5; } }
        if (p.kind === 'dust' || p.kind === 'steam') p.size += dt * (p.kind === 'dust' ? 14 : 9);
      }
      this.parts = this.parts.filter((p) => p.life > 0);
      for (const t of this.texts) t.life -= dt;
      this.texts = this.texts.filter((t) => t.life > 0);
      if (this.flash) { this.flash.t -= dt; if (this.flash.t <= 0) this.flash = null; }
      if (this.shakeT > 0) this.shakeT = Math.max(0, this.shakeT - dt);
      if (this.wiggle > 0) this.wiggle = Math.max(0, this.wiggle - dt * 2.5);
    }

    onEvent(ev) {
      const p = this.proj;
      if (ev.type === 'bounce') { this.dust(p.x, this.gy, 5); this.sfx.thud(); p.va *= 0.6; return; }
      this.state = 'cooldown';
      const t = this.towers[ev.i];
      const power = clamp(Math.hypot(p.vx, p.vy) / this.vmax, 0.25, 1);
      const manual = this.flight.manual;
      if (ev.type === 'tower') {
        if (manual) this.streak++;
        this.smash(t, power);
      } else {
        if (manual) { this.streak = 0; if (this.golden) this.setGolden(false); }
        this.dust(p.x, p.y + R * 0.5, 9);
        for (let k = 0; k < 8; k++) this.parts.push({ kind: 'ember', x: p.x, y: p.y, vx: rand(-60, 60), vy: rand(-90, -20), g: 300, drag: 2, life: rand(0.3, 0.5), max: 0.5, size: rand(1, 2), f: 0.2 });
        t.wob = 1;
        this.sfx.thud();
        this.hideProj = true;
      }
      this.commit(ev.i, ev.type === 'tower');
      this.emit(ev.type === 'tower' ? 'smash' : 'miss', { frac: t.frac, manual });
      if (ev.type === 'tower' && manual && this.streak >= 5 && !this.golden) this.setGolden(true);
      this.after(0.6, () => this.respawn());
    }

    smash(t, power) {
      const p = this.proj, f = t.frac;
      const calm = !!this.s.calm, gold = this.golden;
      if (this.s.hitStop && !calm) this.hitStop = 0.04 + 0.05 * f;
      if (this.s.shake && !RM && !calm) { this.shakeAmp = (1.2 + 5.5 * f) * (0.5 + power * 0.5); this.shakeT = this.shakeDur = 0.3 + 0.18 * f; }
      this.flash = { x: p.x, y: p.y, t: 0.28, max: 0.28, r: 16 + 30 * f, f, gold };
      t.crates.forEach((c, j) => {
        this.debris.push({
          x: t.x + rand(-1, 1), y: this.gy - PED - C * j - C / 2,
          vx: p.vx * 0.32 * power + rand(-70, 150), vy: -rand(120, 330) * power * (0.6 + 0.5 * f) - j * 45,
          a: 0, va: rand(-14, 14), mat: t.mat, f, size: C, life: 1.6, max: 1.6,
        });
      });
      t.broken = true;
      const embers = Math.round((14 + 26 * f) * (calm ? 0.4 : 1));
      for (let k = 0; k < embers; k++) {
        const a = rand(0, TAU), sp = rand(60, 220) * (0.6 + f);
        this.parts.push({ kind: 'ember', x: p.x, y: p.y, vx: Math.cos(a) * sp + p.vx * 0.1, vy: Math.sin(a) * sp - 80, g: 420, drag: 1.6, life: rand(0.4, 0.9), max: 0.9, size: rand(1.2, 2.8), f: 0.5 + f / 2, gold });
      }
      const chips = Math.round((6 + 10 * f) * (calm ? 0.4 : 1)), chipColor = MATS[t.mat].base;
      for (let k = 0; k < chips; k++) {
        this.parts.push({ kind: 'chip', x: t.x + rand(-6, 6), y: t.top + rand(0, t.count * C), vx: rand(-80, 200) * power, vy: rand(-260, -60), g: 900, drag: 0.5, life: rand(0.7, 1.2), max: 1.2, w: rand(2.5, 5), h: rand(1.2, 2), a: rand(0, TAU), va: rand(-20, 20), color: chipColor });
      }
      this.dust(t.x, this.gy, 8 + Math.round(8 * f));
      this.hideProj = true;
      this.sfx.impact(power * (0.55 + 0.45 * f), f);
      this.after(1.05, () => this.dropTower(t, 0));
    }

    dropTower(t, delay) {
      t.broken = false;
      t.crates.forEach((c, j) => { c.off = -(this.H + 30); c.v = 0; c.delay = delay + j * 0.07; });
      this.kick();
    }
    dust(x, y, n) {
      for (let k = 0; k < n; k++) this.parts.push({ kind: 'dust', x: x + rand(-4, 4), y: y - rand(0, 3), vx: rand(-70, 70), vy: rand(-40, -8), g: 0, drag: 3, life: rand(0.4, 0.7), max: 0.7, size: rand(2, 4) });
    }
    respawn() {
      this.hideProj = false;
      this.state = 'respawn';
      Object.assign(this.proj, { x: this.rest.x, y: this.rest.y - 70, vx: 0, vy: 0, a: 0, va: 0 });
      this.sfx.pop();
    }
    emit(type, data) { if (this.opts.onEvent) this.opts.onEvent(type, data || {}); }
    // Easter egg: 5 aimed direct hits in a row turn the ember gold until you miss.
    setGolden(on) {
      if (on === this.golden) return;
      this.golden = on;
      if (on) {
        this.texts.push({ x: this.W / 2, y: 30, text: 'GOLDEN EMBER!', sub: '5 direct hits in a row', gold: true, big: true, life: 1.9, max: 1.9 });
        const n = this.s.calm ? 10 : 28, cx = this.state === 'idle' ? this.rest.x : this.proj.x, cy = this.state === 'idle' ? this.rest.y : this.proj.y;
        for (let k = 0; k < n; k++) { const a = rand(0, TAU), sp = rand(40, 160); this.parts.push({ kind: 'ember', x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40, g: 120, drag: 2, life: rand(0.6, 1.1), max: 1.1, size: rand(1, 2.2), f: 0.3, gold: true }); }
        this.sfx.chime();
      } else {
        this.texts.push({ x: this.W / 2, y: 30, text: 'golden lost', sub: 'miss broke the streak', gold: true, life: 1.2, max: 1.2 });
      }
      this.emit(on ? 'golden' : 'goldenLost');
      this.kick();
    }
    commit(i, direct) {
      this.index = i;
      const t = this.towers[i];
      this.texts.push({
        x: clamp(t.x, 34, this.W - 38), y: t.top - 16,
        text: this.stops[i].short.toUpperCase() + '!',
        sub: direct ? (this.flight && this.flight.manual && this.streak > 1 ? `direct hit ×${this.streak}` : 'direct hit') : 'close enough',
        f: t.frac, life: 1.15, max: 1.15,
      });
      this.syncLabels(); this.emitAim();
      if (this.opts.onCommit) this.opts.onCommit(i, { direct, streak: this.streak });
    }

    scheduleBlink() {
      clearTimeout(this.blinkTimer);
      this.blinkTimer = setTimeout(() => {
        if (!this.canvas.isConnected || this.dead) return;
        if (this.state === 'idle' && !this.raf && document.visibilityState === 'visible' && this.W) {
          this.blink = 1; this.draw();
          setTimeout(() => { this.blink = 0; if (!this.raf) this.draw(); }, 110);
        }
        this.scheduleBlink();
      }, rand(2600, 5600));
    }

    // ------------------------------------------------ drawing
    draw(frozen) {
      const g = this.g;
      if (!this.W) return;
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      g.clearRect(0, 0, this.W, this.H);
      if (this.shakeT > 0 && !frozen) {
        const k = this.shakeT / this.shakeDur;
        g.translate(rand(-1, 1) * this.shakeAmp * k, rand(-1, 1) * this.shakeAmp * k);
      }
      this.drawBackdrop(g);
      this.drawGround(g);
      this.towers.forEach((t, i) => this.drawTower(g, t, i));
      for (const d of this.debris) {
        g.save(); g.globalAlpha = Math.min(1, d.life / 0.45); g.translate(d.x, d.y); g.rotate(d.a);
        this.drawCrate(g, -d.size / 2, -d.size / 2, d.size, d.mat, d.f);
        g.restore();
      }
      const wig = this.wiggle > 0 ? Math.sin(this.wiggle * 40) * this.wiggle * 3 : 0;
      g.save(); g.translate(wig, 0);
      this.drawForkBack(g);
      this.drawBand(g, this.tipBack, 1);
      // Front band also goes behind the ember so its face stays readable mid-pull.
      this.drawBand(g, this.tipFront, -1);
      if (this.state === 'aiming' && this.plan) this.drawGuide(g);
      const onPouch = this.state === 'idle' || this.state === 'aiming' || this.state === 'auto';
      if (!this.hideProj && (onPouch || this.state === 'respawn')) this.drawGrit(g, this.proj.x, this.proj.y, this.proj.a);
      this.drawPouch(g, onPouch && !this.hideProj);
      this.drawForkFront(g);
      if (this.fixed) this.drawLock(g);
      g.restore();
      if (!this.hideProj && (this.state === 'flying' || this.state === 'cooldown')) this.drawGrit(g, this.proj.x, this.proj.y, this.proj.a);
      if ((this.state === 'aiming' || this.state === 'auto') && this.pull) this.drawPower(g);
      this.drawParts(g);
      this.drawFlash(g);
      this.drawTexts(g);
      this.drawOffscreen(g);
    }

    drawBackdrop(g) {
      const glow = (t, a) => {
        const gr = g.createRadialGradient(t.x, t.top, 0, t.x, t.top, 90);
        gr.addColorStop(0, heat(t.frac, a)); gr.addColorStop(1, heat(t.frac, 0));
        g.fillStyle = gr; g.fillRect(t.x - 90, t.top - 90, 180, 180);
      };
      const cur = this.towers[this.index];
      if (cur) glow(cur, 0.07 + 0.13 * cur.frac);
      if (this.plan && (this.state === 'aiming' || this.state === 'auto') && this.plan.i !== this.index) glow(this.towers[this.plan.i], 0.12);
    }

    drawGround(g) {
      const gy = this.gy;
      const soil = g.createLinearGradient(0, gy, 0, this.H);
      soil.addColorStop(0, 'rgba(255,255,255,0.05)'); soil.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = soil; g.fillRect(0, gy, this.W, this.H - gy);
      g.fillStyle = 'rgba(255,255,255,0.1)'; g.fillRect(0, gy, this.W, 1);
      const cur = this.towers[this.index];
      if (cur) {
        // The "filled track": glowing ground line from the slingshot to the chosen tower.
        const tr = g.createLinearGradient(this.rest.x, 0, cur.x, 0);
        tr.addColorStop(0, heat(0, 0.15)); tr.addColorStop(1, heat(cur.frac, 0.95));
        g.save(); g.shadowColor = heat(cur.frac, 0.9); g.shadowBlur = 6 + 10 * cur.frac;
        g.fillStyle = tr; g.fillRect(this.rest.x, gy - 0.5, cur.x - this.rest.x, 2);
        g.restore();
      }
      // dirt mound under the fork
      g.fillStyle = '#1f1a17';
      g.beginPath(); g.ellipse(this.crotch.x, gy + 1, 15, 4, 0, Math.PI, 0); g.fill();
    }

    drawTower(g, t, i) {
      const gy = this.gy, sel = i === this.index;
      const aim = this.plan && (this.state === 'aiming' || this.state === 'auto') && this.plan.i === i;
      g.fillStyle = '#2c2d34'; roundRect(g, t.x - 11, gy - PED, 22, PED + 1, 2); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(t.x - 10, gy - PED, 20, 1);
      if (!t.broken) {
        t.crates.forEach((c, j) => {
          if (c.delay > 0) return;
          const wob = t.wob > 0 ? Math.sin(t.wob * 22) * t.wob * 1.6 * (j + 1) / t.count : 0;
          this.drawCrate(g, t.x - C / 2 + wob + (j % 2 ? 0.5 : -0.5), gy - PED - C * (j + 1) + c.off, C, t.mat, t.frac);
        });
        const settled = t.crates.every((c) => c.off === 0 && c.delay <= 0);
        if (sel && settled) {
          const top = t.top;
          g.strokeStyle = '#d8d8dc'; g.lineWidth = 1.2;
          g.beginPath(); g.moveTo(t.x, top); g.lineTo(t.x, top - 15); g.stroke();
          g.save(); g.shadowColor = heat(t.frac, 0.9); g.shadowBlur = 8;
          g.fillStyle = heat(t.frac);
          g.beginPath(); g.moveTo(t.x, top - 15); g.lineTo(t.x + 10, top - 12); g.lineTo(t.x, top - 9); g.closePath(); g.fill();
          g.restore();
        }
      }
      if (aim) {
        const cy = t.top - 4, rot = performance.now() * 0.004;
        g.save(); g.strokeStyle = heat(t.frac, 0.95); g.lineWidth = 1.4; g.setLineDash([3, 3]); g.lineDashOffset = -rot * 6;
        g.beginPath(); g.arc(t.x, cy, 13, 0, TAU); g.stroke(); g.restore();
      }
    }

    drawCrate(g, x, y, s, mat, f) {
      const m = MATS[mat];
      const gr = g.createLinearGradient(x, y, x, y + s);
      gr.addColorStop(0, m.base); gr.addColorStop(1, m.dark);
      g.fillStyle = gr; roundRect(g, x, y, s, s, 1.5); g.fill();
      g.strokeStyle = m.line; g.lineWidth = 1; roundRect(g, x + 0.5, y + 0.5, s - 1, s - 1, 1.5); g.stroke();
      if (mat <= 1) {
        g.beginPath(); g.moveTo(x + 2, y + 2); g.lineTo(x + s - 2, y + s - 2); g.moveTo(x + 2, y + s / 2); g.lineTo(x + s - 2, y + s / 2); g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x + 1.5, y + 1.5, s - 3, 1);
      } else if (mat === 2) {
        g.beginPath(); g.moveTo(x + 1, y + s / 2); g.lineTo(x + s - 1, y + s / 2); g.moveTo(x + s / 2, y + 1); g.lineTo(x + s / 2, y + s / 2); g.moveTo(x + s / 3, y + s / 2); g.lineTo(x + s / 3, y + s - 1); g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.2)'; g.fillRect(x + 1.5, y + 1.5, s - 3, 1);
      } else {
        g.save(); g.shadowColor = heat(f, 1); g.shadowBlur = 6;
        g.strokeStyle = heat(f, 0.9); g.lineWidth = 1;
        g.beginPath(); g.moveTo(x + 3, y + 3); g.lineTo(x + s / 2, y + s / 2 + 1); g.lineTo(x + s - 3, y + 4); g.moveTo(x + s / 2, y + s / 2 + 1); g.lineTo(x + s / 2 - 1, y + s - 3); g.stroke();
        g.restore();
      }
    }

    // ------- slingshot
    wood(g, pts, w, dark) {
      g.lineCap = 'round'; g.lineJoin = 'round';
      const path = () => { g.beginPath(); g.moveTo(pts[0].x, pts[0].y); for (let k = 1; k < pts.length; k++) g.lineTo(pts[k].x, pts[k].y); };
      path(); g.strokeStyle = '#2a170b'; g.lineWidth = w + 2; g.stroke();
      path(); g.strokeStyle = dark ? '#5e3920' : '#85522c'; g.lineWidth = w; g.stroke();
      g.save(); g.translate(-w * 0.2, 0); path(); g.strokeStyle = dark ? 'rgba(255,214,170,0.12)' : 'rgba(255,214,170,0.3)'; g.lineWidth = w * 0.28; g.stroke(); g.restore();
    }
    twine(g, tip, toward) {
      const dx = toward.x - tip.x, dy = toward.y - tip.y, d = Math.hypot(dx, dy), ux = dx / d, uy = dy / d;
      g.strokeStyle = '#cdb38a'; g.lineWidth = 1.2;
      for (let k = 1; k <= 3; k++) {
        const cx = tip.x + ux * (2 + k * 2.2), cy = tip.y + uy * (2 + k * 2.2);
        g.beginPath(); g.moveTo(cx - uy * 3.6, cy + ux * 3.6); g.lineTo(cx + uy * 3.6, cy - ux * 3.6); g.stroke();
      }
    }
    drawForkBack(g) { this.wood(g, [this.crotch, this.tipBack], 5.5, true); this.twine(g, this.tipBack, this.crotch); }
    drawForkFront(g) {
      this.wood(g, [{ x: this.crotch.x, y: this.gy + 2 }, this.crotch, this.tipFront], 6.5, false);
      this.twine(g, this.tipFront, this.crotch);
    }
    pullDir() {
      const dx = this.pouch.x - this.rest.x, dy = this.pouch.y - this.rest.y, d = Math.hypot(dx, dy);
      return d > 3 ? { x: dx / d, y: dy / d } : { x: -0.96, y: 0.28 };
    }
    pouchPoint(side) {
      const u = this.pullDir(), back = R + 1.5;
      return { x: this.pouch.x + u.x * back - u.y * 2.5 * side, y: this.pouch.y + u.y * back + u.x * 2.5 * side };
    }
    drawBand(g, tip, side) {
      const e = this.pouchPoint(side);
      const len = Math.hypot(e.x - tip.x, e.y - tip.y), st = clamp((len - 16) / 62, 0, 1);
      const sag = (1 - st) * 3;
      g.lineCap = 'round';
      g.strokeStyle = mixRGB([96, 36, 20], [176, 82, 50], st); g.lineWidth = lerp(4.4, 1.6, st);
      g.beginPath(); g.moveTo(tip.x, tip.y); g.quadraticCurveTo((tip.x + e.x) / 2, (tip.y + e.y) / 2 + sag, e.x, e.y); g.stroke();
      g.strokeStyle = 'rgba(255,190,150,0.22)'; g.lineWidth = lerp(1.4, 0.6, st);
      g.beginPath(); g.moveTo(tip.x, tip.y - 0.8); g.quadraticCurveTo((tip.x + e.x) / 2, (tip.y + e.y) / 2 + sag - 0.8, e.x, e.y - 0.8); g.stroke();
    }
    drawPouch(g, loaded) {
      const u = this.pullDir(), a = Math.atan2(u.y, u.x), r = loaded ? R + 1.6 : 5;
      g.lineCap = 'round';
      g.strokeStyle = '#3d2414'; g.lineWidth = 4.5;
      g.beginPath(); g.arc(this.pouch.x, this.pouch.y, r, a - 1.05, a + 1.05); g.stroke();
      g.strokeStyle = 'rgba(255,220,180,0.18)'; g.lineWidth = 1.2;
      g.beginPath(); g.arc(this.pouch.x, this.pouch.y, r - 0.8, a - 0.8, a + 0.8); g.stroke();
    }
    drawLock(g) {
      const x = this.rest.x, y = this.rest.y + 2;
      g.strokeStyle = '#9a9aa2'; g.lineWidth = 2.2;
      g.beginPath(); g.arc(x, y - 4, 4.5, Math.PI, 0); g.stroke();
      g.fillStyle = '#6e6e76'; roundRect(g, x - 7, y - 4, 14, 11, 2.5); g.fill();
      g.fillStyle = '#1b1b1e'; g.fillRect(x - 1, y, 2, 4);
    }

    // ------- Grit, the ember
    drawGrit(g, x, y, angle) {
      const a = this.anger, hot = heat(0.25 + a * 0.75);
      let jx = 0, jy = 0;
      if ((this.state === 'aiming' || this.state === 'auto') && a > 0.45) { const j = (a - 0.45) * 2.6; jx = rand(-j, j); jy = rand(-j, j); }
      g.save();
      g.translate(x + jx, y + jy); g.rotate(angle);
      g.save();
      const gold = this.golden;
      g.shadowColor = gold ? 'rgba(255,214,90,0.9)' : heat(a, 0.85); g.shadowBlur = gold ? 12 + a * 8 : 4 + a * 14;
      g.beginPath();
      for (let k = 0; k <= 11; k++) {
        const t = (k % 11) / 11 * TAU, rr = R * (1 + this.lumps[k % 11] * 0.06);
        k ? g.lineTo(Math.cos(t) * rr, Math.sin(t) * rr) : g.moveTo(Math.cos(t) * rr, Math.sin(t) * rr);
      }
      g.closePath();
      const body = g.createRadialGradient(-R * 0.35, -R * 0.4, 1, 0, 0, R * 1.1);
      if (gold) { body.addColorStop(0, '#fff3c2'); body.addColorStop(0.55, '#e3a93c'); body.addColorStop(1, '#7a520f'); }
      else { body.addColorStop(0, '#5a4c52'); body.addColorStop(0.6, '#2c2327'); body.addColorStop(1, '#151012'); }
      g.fillStyle = body; g.fill();
      g.restore();
      // glowing cracks: brighter the angrier
      g.save();
      g.shadowColor = hot; g.shadowBlur = 3 + a * 6;
      g.strokeStyle = gold ? '#fffbe8' : mixRGB([140, 50, 18], [255, 236, 170], a); g.lineWidth = 0.9 + a * 0.6; g.lineCap = 'round';
      g.beginPath();
      g.moveTo(-R * 0.9, R * 0.15); g.lineTo(-R * 0.5, R * 0.3); g.lineTo(-R * 0.35, R * 0.65);
      g.moveTo(R * 0.85, R * 0.3); g.lineTo(R * 0.45, R * 0.42); g.lineTo(R * 0.5, R * 0.8);
      g.moveTo(-R * 0.1, -R * 0.95); g.lineTo(R * 0.05, -R * 0.7);
      g.stroke();
      g.restore();
      // eyes look at the target (or your pointer)
      const lx = this.look.x * R * 0.1, ly = this.look.y * R * 0.08;
      const eyeH = this.blink ? 0.12 : 1;
      for (const s of [-1, 1]) {
        const ex = s * R * 0.36, ey = -R * 0.1;
        g.fillStyle = '#fff6ea';
        g.beginPath(); g.ellipse(ex, ey, R * 0.25, R * 0.27 * eyeH, 0, 0, TAU); g.fill();
        if (!this.blink) {
          g.fillStyle = a > 0.7 ? mixRGB([40, 10, 6], [190, 20, 10], (a - 0.7) / 0.3) : '#1b0d08';
          g.beginPath(); g.arc(ex + lx, ey + ly + R * 0.03, R * (0.13 - a * 0.03), 0, TAU); g.fill();
        }
      }
      // eyebrows tilt harder with anger
      const tilt = lerp(0.18, 0.62, a);
      g.strokeStyle = '#0d0809'; g.lineWidth = R * 0.2; g.lineCap = 'round';
      for (const s of [-1, 1]) {
        const ix = s * R * 0.14, ox = s * R * 0.66, by = -R * 0.42;
        g.beginPath(); g.moveTo(ox, by - Math.sin(tilt) * R * 0.32); g.lineTo(ix, by + Math.sin(tilt) * R * 0.2); g.stroke();
      }
      // mouth: frown, then gritted teeth
      if (a < 0.55) {
        g.strokeStyle = '#0d0809'; g.lineWidth = R * 0.12;
        g.beginPath(); g.arc(0, R * 0.62, R * (0.24 + a * 0.2), Math.PI * 1.15, Math.PI * 1.85); g.stroke();
      } else {
        const w = R * (0.5 + (a - 0.55) * 0.6), h = R * 0.22;
        g.fillStyle = '#fff2e2'; roundRect(g, -w / 2, R * 0.3, w, h, 1.5); g.fill();
        g.strokeStyle = '#0d0809'; g.lineWidth = 0.7; roundRect(g, -w / 2, R * 0.3, w, h, 1.5); g.stroke();
        g.beginPath();
        for (let k = 1; k < 4; k++) { const tx = -w / 2 + (w * k) / 4; g.moveTo(tx, R * 0.3); g.lineTo(tx, R * 0.3 + h); }
        g.moveTo(-w / 2, R * 0.3 + h / 2); g.lineTo(w / 2, R * 0.3 + h / 2); g.stroke();
      }
      g.restore();
    }

    drawGuide(g) {
      const mode = this.s.guide || 'short';
      if (mode === 'off') return;
      const pts = this.plan.pts, lim = mode === 'full' ? pts.length : Math.min(pts.length, 8);
      for (let k = 1; k < lim; k++) {
        const p = pts[k], f = k / Math.max(lim, 2);
        g.fillStyle = `rgba(255,255,255,${(1 - f * 0.75) * 0.8})`;
        g.beginPath(); g.arc(p.x, p.y, lerp(2.1, 1.1, f), 0, TAU); g.fill();
      }
      if (mode === 'full' && this.plan.land) {
        const { x, y } = this.plan.land, col = heat(this.towers[this.plan.i].frac);
        g.strokeStyle = col; g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(x - 3.5, y - 3.5); g.lineTo(x + 3.5, y + 3.5); g.moveTo(x + 3.5, y - 3.5); g.lineTo(x - 3.5, y + 3.5); g.stroke();
      }
    }
    drawPower(g) {
      const p = Math.min(1, this.pull.len / MAX_PULL), f = this.plan && this.towers[this.plan.i] ? this.towers[this.plan.i].frac : 0;
      g.save(); g.lineCap = 'round';
      g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 1.5;
      g.beginPath(); g.arc(this.proj.x, this.proj.y, R + 7, 0, TAU); g.stroke();
      g.strokeStyle = heat(f, 0.75); g.shadowColor = heat(f, 0.6); g.shadowBlur = 4;
      g.beginPath(); g.arc(this.proj.x, this.proj.y, R + 7, -Math.PI / 2, -Math.PI / 2 + p * TAU); g.stroke();
      g.restore();
    }
    drawParts(g) {
      for (const p of this.parts) {
        const k = clamp(p.life / p.max, 0, 1);
        if (p.kind === 'ember') {
          g.save(); g.globalCompositeOperation = 'lighter';
          g.fillStyle = p.gold ? `rgba(255,210,90,${0.3 * k})` : heat(p.f, 0.25 * k); g.beginPath(); g.arc(p.x, p.y, p.size * 2.4, 0, TAU); g.fill();
          g.fillStyle = mixRGB([255, 244, 200], [255, 120, 60], 1 - k, k); g.beginPath(); g.arc(p.x, p.y, p.size * (0.5 + k * 0.5), 0, TAU); g.fill();
          g.restore();
        } else if (p.kind === 'dust') {
          g.fillStyle = `rgba(150,140,135,${0.28 * k})`; g.beginPath(); g.arc(p.x, p.y, p.size, 0, TAU); g.fill();
        } else if (p.kind === 'steam') {
          g.fillStyle = `rgba(230,230,240,${0.3 * k})`; g.beginPath(); g.arc(p.x, p.y, p.size, 0, TAU); g.fill();
        } else if (p.kind === 'chip') {
          g.save(); g.globalAlpha = Math.min(1, k * 2); g.translate(p.x, p.y); g.rotate(p.a); g.fillStyle = p.color; g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); g.restore();
        }
      }
    }
    drawFlash(g) {
      if (!this.flash) return;
      const f = this.flash, k = 1 - f.t / f.max;
      g.save(); g.globalCompositeOperation = 'lighter';
      g.strokeStyle = f.gold ? `rgba(255,214,90,${0.9 * (1 - k)})` : heat(f.f, 0.9 * (1 - k)); g.lineWidth = 3 * (1 - k) + 0.5;
      g.beginPath(); g.arc(f.x, f.y, f.r * easeOut(k), 0, TAU); g.stroke();
      if (k < 0.35) { g.fillStyle = `rgba(255,240,210,${0.5 * (1 - k / 0.35)})`; g.beginPath(); g.arc(f.x, f.y, f.r * 0.45, 0, TAU); g.fill(); }
      g.restore();
    }
    drawTexts(g) {
      g.textAlign = 'center';
      for (const t of this.texts) {
        const k = 1 - t.life / t.max, y = t.y - easeOut(k) * 14;
        const sc = k < 0.12 ? lerp(0.5, 1.15, k / 0.12) : Math.max(1, 1.15 - (k - 0.12) * 1.5);
        g.save(); g.globalAlpha = t.life < 0.35 ? t.life / 0.35 : 1;
        g.translate(t.x, y); g.scale(sc, sc);
        g.font = (t.big ? '800 16px' : '800 13px') + ' "Segoe UI", system-ui, sans-serif';
        g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.7)'; g.strokeText(t.text, 0, 0);
        g.fillStyle = t.gold ? '#ffd76a' : heat(t.f); g.fillText(t.text, 0, 0);
        g.font = '600 9px "Segoe UI", system-ui, sans-serif';
        g.fillStyle = 'rgba(255,255,255,0.7)'; g.fillText(t.sub, 0, t.big ? 13 : 11);
        g.restore();
      }
    }
    drawOffscreen(g) {
      if (this.state !== 'flying' || this.proj.y > -R) return;
      const x = clamp(this.proj.x, 8, this.W - 8), f = clamp(-this.proj.y / 120, 0, 1);
      g.fillStyle = heat(this.anger, 0.9 - f * 0.4);
      g.beginPath(); g.moveTo(x, 2); g.lineTo(x + 5, 9); g.lineTo(x - 5, 9); g.closePath(); g.fill();
    }
  }

  const MATS = [
    { base: '#c48d55', dark: '#80522b', line: '#5a391c' },   // light wood
    { base: '#9c653a', dark: '#5b381c', line: '#3e2510' },   // dark wood
    { base: '#858a94', dark: '#4d515a', line: '#33363d' },   // stone
    { base: '#2e2533', dark: '#120e15', line: '#07050a' },   // obsidian
  ];
  function hitRect(b, l, t, r, btm) {
    const cx = clamp(b.x, l, r), cy = clamp(b.y, t, btm);
    return (b.x - cx) ** 2 + (b.y - cy) ** 2 <= R * R;
  }
  function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  return { SlingshotGame, heat };
})();

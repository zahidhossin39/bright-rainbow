// Soot: a small cat with ember eyes that sits on the composer and reacts to the plugin.
// Coats: black ("Soot") or white ("Snow"); colours are CSS variables so a coat swap is one class.
// Weight rules: no rAF loop. A 1 s timer schedules idle acts (stroll, stretch, groom, yawn, look
// around, tail swish); every act is a finite CSS animation or transition, so idle = 0 fps between acts.
const SootKit = (() => {
  const NS = 'http://www.w3.org/2000/svg';
  const sv = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); e.append(...kids); return e; };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const rand = (a, b) => a + Math.random() * (b - a);
  const SLEEP_AFTER = 30000;
  const EYES = [27.5, 36.5];

  function buildSvg() {
    const defs = sv('defs', {}, sv('linearGradient', { id: 'sootFur', x1: 0, y1: 0, x2: 0, y2: 1 },
      sv('stop', { offset: 0, class: 'fur-a' }), sv('stop', { offset: 1, class: 'fur-b' })));
    const tail = sv('path', { class: 'tail', d: 'M44 49 C58 49 60 36 54 30', fill: 'none', 'stroke-width': 5, 'stroke-linecap': 'round' });
    const pawL = sv('ellipse', { class: 'paw paw-l', cx: 27, cy: 49.4, rx: 3.6, ry: 2 });
    const pawR = sv('ellipse', { class: 'paw paw-r', cx: 37, cy: 49.4, rx: 3.6, ry: 2 });
    const body = sv('g', { class: 'body-g' },
      sv('path', { class: 'fur', d: 'M19 50 C15 38 19 26 32 26 C45 26 49 38 45 50 Z' }),
      sv('path', { class: 'belly', d: 'M28.5 33 Q32 38 35.5 33 Q34.5 42 32 45 Q29.5 42 28.5 33 Z' }),
      pawL, pawR);
    const ear = (cls, outer, inner) => sv('g', { class: cls }, sv('path', { class: 'fur', d: outer }), sv('path', { class: 'ear-in', d: inner }));
    const open = sv('g', { class: 'eye-open' }), pupils = sv('g', { class: 'pupils' });
    const closed = sv('g', { class: 'eye-closed' }), happy = sv('g', { class: 'eye-happy' });
    for (const x of EYES) {
      open.append(sv('ellipse', { class: 'iris', cx: x, cy: 19, rx: 2.7, ry: 3.1 }));
      pupils.append(sv('ellipse', { class: 'pupil', cx: x, cy: 19.3, rx: 0.95, ry: 2.4 }), sv('circle', { cx: x + 0.8, cy: 17.8, r: 0.55, fill: '#fff', opacity: 0.85 }));
      closed.append(sv('path', { class: 'lid', d: `M${x - 2.6} 19.2 q2.6 1.8 5.2 0` }));
      happy.append(sv('path', { class: 'lid', d: `M${x - 2.6} 20.2 q2.6 -2.8 5.2 0` }));
    }
    open.append(pupils);
    const whiskers = sv('g', { class: 'whiskers' },
      sv('line', { x1: 24, y1: 23.5, x2: 15, y2: 22 }), sv('line', { x1: 24, y1: 25, x2: 15, y2: 26.5 }),
      sv('line', { x1: 40, y1: 23.5, x2: 49, y2: 22 }), sv('line', { x1: 40, y1: 25, x2: 49, y2: 26.5 }));
    const head = sv('g', { class: 'head' },
      ear('ear-l', 'M22 16 L23.5 4 L30 11 Z', 'M23.6 13.5 L24.6 7 L28 11 Z'),
      ear('ear-r', 'M42 16 L40.5 4 L34 11 Z', 'M40.4 13.5 L39.4 7 L36 11 Z'),
      sv('ellipse', { class: 'fur', cx: 32, cy: 19, rx: 11.5, ry: 10 }),
      open, closed, happy,
      sv('path', { class: 'nose', d: 'M30.8 23 h2.4 l-1.2 1.3 z' }),
      sv('path', { class: 'mouth', d: 'M30 25.4 q1 .8 2 0 q1 .8 2 0' }),
      sv('ellipse', { class: 'yawn-mouth', cx: 32, cy: 26.2, rx: 1.8, ry: 2.2 }),
      whiskers);
    const svg = sv('svg', { viewBox: '0 0 64 52', 'aria-hidden': 'true' }, defs, tail, body, head);
    return { svg, tail, pupils };
  }

  // Idle acts and their weights. Each returns how long it keeps the cat busy (ms).
  const ACTS = [['stroll', 30], ['stretch', 14], ['groom', 14], ['look', 16], ['swish', 16], ['yawn', 10]];

  class SootCat {
    constructor(parent, opts) {
      this.s = opts.settings; this.sfx = opts.sfx; this.opts = opts;
      this.host = el('div', 'cat');
      this.flip = el('div', 'flip');
      const { svg, tail, pupils } = buildSvg();
      this.tail = tail; this.pupils = pupils;
      this.flip.append(svg);
      this.host.append(this.flip);
      parent.append(this.host);
      this.parent = parent;
      this.state = 'awake'; this.last = Date.now(); this.low = false; this.timers = {};
      this.busyUntil = 0; this.nextAct = Date.now() + rand(5000, 9000);
      this.pets = []; this.typingSince = 0; this.lastTypeAt = 0; this.lastDots = 0;
      this.host.classList.add('awake');
      this.setCoat(this.s.catColor);
      this.bindDrag();
      this.host.addEventListener('pointerenter', () => this.curious());
      this.onMoveBound = (e) => this.onMove(e);
      document.addEventListener('pointermove', this.onMoveBound, { passive: true });
      this.timer = setInterval(() => this.tick(), 1000);
    }
    destroy() {
      clearInterval(this.timer);
      Object.values(this.timers).forEach(clearTimeout);
      document.removeEventListener('pointermove', this.onMoveBound);
      cancelAnimationFrame(this.lookRaf);
      this.host.remove();
    }
    get enabled() { return this.s.cat !== false; }
    get name() { return this.s.catColor === 'white' ? 'Snow' : 'Soot'; }
    setCoat(color) {
      this.host.classList.toggle('white', color === 'white');
      this.host.title = `${this.name}: click to pet, drag to move`;
    }

    // ------------------------------------------------ states
    flash(cls, ms) {
      clearTimeout(this.timers[cls]);
      this.host.classList.remove(cls); void this.host.offsetWidth; this.host.classList.add(cls);
      this.timers[cls] = setTimeout(() => this.host.classList.remove(cls), ms);
    }
    later(key, ms, fn) { clearTimeout(this.timers[key]); this.timers[key] = setTimeout(fn, ms); }
    activity() { this.last = Date.now(); if (this.state === 'sleep') this.wake(); }
    wake() { this.state = 'awake'; this.host.classList.remove('sleep'); this.flash('alert', 700); this.nextAct = Date.now() + rand(4000, 8000); }
    sleep() { this.stopWalk(); this.state = 'sleep'; this.host.classList.add('sleep'); this.look(0, 0); }
    get busy() { return Date.now() < this.busyUntil || this.dragging; }

    tick() {
      if (!this.enabled || document.visibilityState !== 'visible') return;
      const now = Date.now(), idle = now - this.last;
      if (this.state === 'sleep') { if (idle % 6000 < 1000) this.bubble('z', idle % 12000 < 6000 ? 'z' : 'Z'); return; }
      if (idle > SLEEP_AFTER && !this.busy) { this.sleep(); return; }
      if (idle > SLEEP_AFTER - 3500 && !this.yawnedBeforeSleep && !this.busy) { this.yawnedBeforeSleep = true; this.act('yawn'); return; }
      if (idle < SLEEP_AFTER - 3500) this.yawnedBeforeSleep = false;
      if (!this.busy && now >= this.nextAct) {
        const calm = !!this.s.calm;
        // Don't wander off while someone is pointing at or petting the cat.
        const pool = ACTS.filter(([a]) => !(a === 'stroll' && (now - this.lastNear < 4000 || calm)));
        let r = Math.random() * pool.reduce((s, [, w]) => s + w, 0);
        const pick = pool.find(([, w]) => (r -= w) < 0) || pool[0];
        this.act(pick[0]);
        this.nextAct = now + (calm ? rand(14000, 24000) : rand(7000, 14000));
        return;
      }
      if (!this.busy && Math.random() < 0.2) this.flash('blink', 140);
    }

    act(name) {
      switch (name) {
        case 'stroll': this.stroll(); break;
        case 'stretch': this.busyFor(1700); this.flash('stretch', 1700); break;
        case 'groom': this.busyFor(2200); this.flash('groom', 2200); break;
        case 'look': this.busyFor(2400); this.flash('lookaround', 2400); this.look(0, 0); break;
        case 'swish': this.busyFor(1800); this.flash('swish', 1800); break;
        case 'yawn': this.busyFor(1500); this.flash('yawn', 1500); break;
      }
    }
    busyFor(ms) { this.busyUntil = Date.now() + ms; }

    // Walk a little way along the composer edge. The host moves (hud-bar owns the position);
    // the cat faces the way it walks, bobs and steps, then sits back down.
    stroll() {
      if (!this.opts.onWalk) return;
      const dist = (Math.random() < 0.5 ? -1 : 1) * rand(50, 150);
      let res = this.opts.onWalk(dist);
      if (!res || Math.abs(res.dx) < 16) res = this.opts.onWalk(-dist);
      if (!res || Math.abs(res.dx) < 16) return;
      this.walking = true;
      this.busyFor(res.ms + 400);
      this.host.classList.toggle('face-left', res.dx < 0);
      this.host.classList.add('walk');
      this.later('walk', res.ms, () => this.stopWalk(true));
    }
    stopWalk(arrived) {
      if (!this.walking) return;
      this.walking = false;
      clearTimeout(this.timers.walk);
      this.host.classList.remove('walk');
      if (this.opts.onWalkEnd) this.opts.onWalkEnd();
      if (arrived) this.later('face', 900, () => this.host.classList.remove('face-left'));
    }

    bubble(cls, text) {
      const b = el('span', 'bub ' + cls, text);
      b.addEventListener('animationend', () => b.remove());
      this.host.append(b);
    }
    setLow(on) {
      if (on && !this.low) this.later('lowbub', 400, () => this.bubble('say', '!'));
      this.low = on; this.host.classList.toggle('worried', on);
    }

    // ------------------------------------------------ eyes
    onMove(e) {
      if (!this.enabled || this.dragging) return;
      const r = this.host.getBoundingClientRect();
      const near = Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)) < 110;
      if (near) this.lastNear = Date.now();
      if (this.state === 'sleep') { if (near) this.activity(); return; }
      this.last = Date.now();
      if (this.walking || this.host.classList.contains('lookaround')) return;
      this.target = { x: e.clientX, y: e.clientY };
      if (!this.lookRaf) this.lookRaf = requestAnimationFrame(() => { this.lookRaf = 0; this.lookAtPoint(this.target.x, this.target.y); });
    }
    lookAtPoint(x, y) {
      const r = this.host.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height * 0.37;
      const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, d / 120);
      const flip = this.host.classList.contains('face-left') ? -1 : 1;
      this.look(flip * (dx / d) * k, (dy / d) * k);
    }
    lookAtEl(node) { if (!node) return; const r = node.getBoundingClientRect(); this.lookAtPoint(r.left + r.width / 2, r.top + r.height / 2); }
    look(nx, ny) { this.pupils.setAttribute('transform', `translate(${(nx * 1.15).toFixed(2)} ${(ny * 0.8).toFixed(2)})`); }

    // ------------------------------------------------ reactions
    curious() {
      if (!this.enabled || this.state === 'sleep' || this.dragging) return;
      this.lastNear = Date.now();
      this.flash('alert', 900);
      if (Date.now() - (this.lastQ || 0) > 12000 && Math.random() < 0.5) { this.lastQ = Date.now(); this.bubble('say', '?'); }
    }
    react(type, data = {}) {
      if (!this.enabled) return;
      this.activity();
      const calm = !!this.s.calm;
      switch (type) {
        case 'aim':
          this.stopWalk();
          this.flash('alert', 900); this.flash('hunt', 1600);
          this.lookAtEl(document.querySelector('[data-bright-rainbow="effort"]'));
          break;
        case 'smash':
          if (data.frac >= 0.66 && !calm) { this.flash('startle', 600); this.bubble('bang', '!'); }
          else this.flash('alert', 600);
          break;
        case 'miss': this.flash('sad', 900); break;
        case 'golden':
          this.flash('happy', 1800); this.bubble('spark', '✦');
          for (let i = 0; i < 3; i++) this.later('gh' + i, 200 + i * 220, () => this.bubble('heart', '♥'));
          break;
        case 'goldenLost': this.flash('sad', 1400); break;
        case 'typing': {
          const now = Date.now();
          if (now - this.lastTypeAt > 3000) this.typingSince = now;
          this.lastTypeAt = now;
          if (!this.walking) { this.flash('alert', 500); this.lookAtEl(this.inputEl || null); }
          if (now - this.typingSince > 7000 && now - this.lastDots > 9000) { this.lastDots = now; this.bubble('say', '…'); }
          break;
        }
        case 'send': this.stopWalk(); this.flash('startle', 600); this.flash('happy', 1100); this.bubble('note', '♪'); break;
        case 'reset': this.flash('happy', 1200); this.bubble('heart', '♥'); break;
      }
    }
    pet() {
      this.activity();
      this.stopWalk();
      const now = Date.now();
      this.pets = this.pets.filter((t) => now - t < 4000).concat(now);
      const n = this.pets.length;
      if (n >= 7) {
        // Too much petting: ears back, tail lash, a grumpy mark. Then it forgives you.
        this.pets = [];
        this.host.classList.remove('happy');
        this.flash('annoyed', 1600); this.flash('swish', 1600);
        this.bubble('grr', '#!');
        this.busyFor(1600);
        return;
      }
      this.flash('happy', 1300);
      this.bubble('heart', '♥');
      if (n >= 3) { this.later('note', 250, () => this.bubble('note', '♪')); this.flash('purr', 1300); }
      if (this.s.sound && !this.s.calm && n <= 4) this.sfx.purr();
    }

    // ------------------------------------------------ drag along the composer edge / click to pet
    bindDrag() {
      let startX = 0, moved = false;
      this.host.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation();
        this.stopWalk();
        startX = e.clientX; moved = false;
        if (this.opts.onDragStart) this.opts.onDragStart();
        this.host.setPointerCapture(e.pointerId);
        this.dragging = true;
      });
      this.host.addEventListener('pointermove', (e) => {
        if (!this.dragging) return;
        const dx = e.clientX - startX;
        if (Math.abs(dx) > 4) moved = true;
        if (!moved) return;
        this.host.classList.add('held');
        if (this.opts.onDrag) this.opts.onDrag(dx);
      });
      const end = () => {
        if (!this.dragging) return;
        this.dragging = false;
        this.host.classList.remove('held');
        if (moved) { if (this.opts.onDrop) this.opts.onDrop(); this.activity(); }
        else this.pet();
      };
      this.host.addEventListener('pointerup', end);
      this.host.addEventListener('pointercancel', end);
    }
  }

  return { SootCat };
})();

// Soot: a small cat with ember eyes that sits on the composer and reacts to the plugin.
// Coats: black ("Soot") or white ("Snow"); colours are CSS variables so a coat swap is one class.
// Two poses share the 64x52 box: a front-facing sitting cat and a side-view walker with four legs.
// Walking = stand up, diagonal-pair gait (speed matched to stride so paws don't skate), maybe a
// pause to look around, then sit down facing the way it went.
// Click opens an emote picker: pet, butterfly, yarn ball, laser dot, fish snack.
// Weight rules: no idle rAF loop. A 1 s timer schedules idle acts; acts are finite CSS animations;
// emotes use the Web Animations API plus a short rAF eye-tracking loop that ends with the emote.
const SootKit = (() => {
  const NS = 'http://www.w3.org/2000/svg';
  const sv = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); e.append(...kids); return e; };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const rand = (a, b) => a + Math.random() * (b - a);
  const SLEEP_AFTER = 30000;
  const EYES = [27.5, 36.5];
  const WALK_SPEED = 22; // px/s: leg swing ±21° on a 13px leg covers ~9px per stance, so paws don't skate

  // ---------- sitting pose (front view) ----------
  function buildSit() {
    const tail = sv('path', { class: 'tail', d: 'M44 49 C58 49 60 36 54 30', fill: 'none', 'stroke-width': 5, 'stroke-linecap': 'round' });
    const body = sv('g', { class: 'body-g' },
      sv('path', { class: 'fur', d: 'M19 50 C15 38 19 26 32 26 C45 26 49 38 45 50 Z' }),
      sv('path', { class: 'belly', d: 'M28.5 33 Q32 38 35.5 33 Q34.5 42 32 45 Q29.5 42 28.5 33 Z' }),
      sv('ellipse', { class: 'paw paw-l', cx: 27, cy: 49.4, rx: 3.6, ry: 2 }),
      sv('ellipse', { class: 'paw paw-r', cx: 37, cy: 49.4, rx: 3.6, ry: 2 }));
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
      sv('ellipse', { class: 'tongue', cx: 32, cy: 26.6, rx: 1.3, ry: 1.1 }),
      whiskers);
    return { g: sv('g', { class: 'sit' }, tail, body, head), tail, pupils };
  }

  // ---------- walking pose (side view, facing right; .flip mirrors it) ----------
  function buildWalker() {
    const leg = (hx, hy, cls) => sv('g', { class: 'w-leg ' + cls, style: `transform-origin:${hx}px ${hy}px` },
      sv('rect', { x: hx - 2.4, y: hy - 2, width: 4.8, height: 52 - hy, rx: 2.4 }),
      sv('ellipse', { cx: hx + 0.7, cy: 50.3, rx: 3, ry: 1.5 }));
    const farLegs = sv('g', { class: 'w-far' }, leg(23, 38, 'gait-a'), leg(41, 38, 'gait-b'));
    const nearLegs = sv('g', { class: 'w-near' }, leg(19, 39, 'gait-b'), leg(45, 39, 'gait-a'));
    const tail = sv('path', { class: 'w-tail', d: 'M17 34 C8 32 7 21 12 15', fill: 'none', 'stroke-width': 4.5, 'stroke-linecap': 'round' });
    const head = sv('g', { class: 'w-head' },
      sv('path', { class: 'fur', d: 'M44.5 19 L45.8 10.5 L50 16.5 Z' }),
      sv('path', { class: 'fur', d: 'M50 16.5 L54.2 9.8 L56 18 Z' }),
      sv('path', { class: 'ear-in', d: 'M51.6 15.8 L53.9 12 L54.9 16.8 Z' }),
      sv('ellipse', { class: 'fur', cx: 50, cy: 24, rx: 8.6, ry: 7.8 }),
      sv('ellipse', { class: 'iris w-eye', cx: 53, cy: 22.4, rx: 2, ry: 2.4 }),
      sv('ellipse', { class: 'pupil', cx: 53.7, cy: 22.6, rx: 0.8, ry: 1.9 }),
      sv('path', { class: 'nose', d: 'M57.4 25 l1.5 .2 l-.9 1 z' }),
      sv('path', { class: 'mouth', d: 'M56.4 27.4 q.8 .6 1.7 0' }),
      sv('g', { class: 'whiskers' }, sv('line', { x1: 55.5, y1: 26, x2: 63, y2: 24.6 }), sv('line', { x1: 55.5, y1: 27, x2: 63, y2: 28 })));
    const torso = sv('g', { class: 'w-torso' }, tail,
      sv('ellipse', { class: 'fur', cx: 31, cy: 35.5, rx: 16, ry: 8.8 }),
      sv('ellipse', { class: 'belly', cx: 42.5, cy: 38.5, rx: 4.2, ry: 3.8 }),
      sv('g', { transform: 'translate(0 3.5)' }, head));
    return sv('g', { class: 'walker' }, farLegs, torso, nearLegs);
  }

  function buildSvg() {
    const defs = sv('defs', {}, sv('linearGradient', { id: 'sootFur', x1: 0, y1: 0, x2: 0, y2: 1 },
      sv('stop', { offset: 0, class: 'fur-a' }), sv('stop', { offset: 1, class: 'fur-b' })));
    const sit = buildSit();
    const svg = sv('svg', { viewBox: '0 0 64 52', 'aria-hidden': 'true' }, defs, buildWalker(), sit.g);
    return { svg, tail: sit.tail, pupils: sit.pupils };
  }

  // ---------- emote props (small SVGs) ----------
  const propSvg = {
    butterfly: () => sv('svg', { viewBox: '0 0 20 16', width: 20, height: 16 },
      sv('g', { class: 'wing wing-l' },
        sv('path', { d: 'M10 8 C6 1 1 1 1.5 5 C2 8 6 8.5 10 8 Z', fill: '#ffb347' }),
        sv('path', { d: 'M10 8.6 C6.5 9 3 11 4.5 14 C6 15.5 9 12 10 8.6 Z', fill: '#ff7a8a' })),
      sv('g', { class: 'wing wing-r' },
        sv('path', { d: 'M10 8 C14 1 19 1 18.5 5 C18 8 14 8.5 10 8 Z', fill: '#ffb347' }),
        sv('path', { d: 'M10 8.6 C13.5 9 17 11 15.5 14 C14 15.5 11 12 10 8.6 Z', fill: '#ff7a8a' })),
      sv('path', { d: 'M10 4.5 L10 12.5', stroke: '#3a2a22', 'stroke-width': 1.3, 'stroke-linecap': 'round' }),
      sv('path', { d: 'M10 4.6 Q8.6 2 7.6 1.6 M10 4.6 Q11.4 2 12.4 1.6', fill: 'none', stroke: '#3a2a22', 'stroke-width': 0.6 })),
    yarn: () => sv('svg', { viewBox: '0 0 16 16', width: 16, height: 16 },
      sv('circle', { cx: 8, cy: 8, r: 6.5, fill: '#ff6b8b' }),
      sv('path', { d: 'M3 5.5 Q8 8 13 4.8 M2 9 Q8 12 14 7.8 M4.5 13 Q9 10 13.5 11', fill: 'none', stroke: '#ffb3c2', 'stroke-width': 0.9, 'stroke-linecap': 'round' }),
      sv('path', { d: 'M5 3 Q7 8 5.5 14', fill: 'none', stroke: '#d94a6a', 'stroke-width': 0.8 })),
    fish: () => sv('svg', { viewBox: '0 0 18 11', width: 18, height: 11 },
      sv('path', { d: 'M1 5.5 C4 0.5 11 0.5 13.5 5.5 C11 10.5 4 10.5 1 5.5 Z', fill: '#7cc8ff' }),
      sv('path', { d: 'M12.8 5.5 L17.5 1.5 L16.5 5.5 L17.5 9.5 Z', fill: '#5aa6e0' }),
      sv('path', { d: 'M6 2.4 Q7.5 5.5 6 8.6', fill: 'none', stroke: '#5aa6e0', 'stroke-width': 0.7 }),
      sv('circle', { cx: 3.6, cy: 4.6, r: 0.8, fill: '#13202c' })),
    laser: () => sv('svg', { viewBox: '0 0 16 16', width: 16, height: 16 },
      sv('circle', { cx: 8, cy: 8, r: 3, fill: '#ff3b3b' }),
      sv('path', { d: 'M8 1.5v2.5M8 12v2.5M1.5 8h2.5M12 8h2.5', stroke: '#ff7a7a', 'stroke-width': 1.2, 'stroke-linecap': 'round' })),
    heart: () => sv('svg', { viewBox: '0 0 16 16', width: 16, height: 16 },
      sv('path', { d: 'M8 13.5 C3 10 1.5 7.6 1.5 5.4 C1.5 3.4 3 2 4.8 2 C6.2 2 7.3 2.8 8 4 C8.7 2.8 9.8 2 11.2 2 C13 2 14.5 3.4 14.5 5.4 C14.5 7.6 13 10 8 13.5 Z', fill: '#ff6b8b' })),
  };
  const EMOTES = [
    ['pet', 'Pet', 'heart'],
    ['butterfly', 'Butterfly', 'butterfly'],
    ['yarn', 'Yarn ball', 'yarn'],
    ['laser', 'Laser dot', 'laser'],
    ['snack', 'Fish snack', 'fish'],
  ];

  // Idle acts and their weights.
  const ACTS = [['stroll', 28], ['stretch', 12], ['groom', 14], ['look', 14], ['swish', 14], ['twitch', 12], ['yawn', 8]];

  class SootCat {
    constructor(parent, opts) {
      this.s = opts.settings; this.sfx = opts.sfx; this.opts = opts;
      this.host = el('div', 'cat');
      this.flip = el('div', 'flip');
      const { svg, tail, pupils } = buildSvg();
      this.svg = svg; this.tail = tail; this.pupils = pupils;
      this.flip.append(svg);
      this.host.append(this.flip);
      parent.append(this.host);
      this.parent = parent;
      this.state = 'awake'; this.last = Date.now(); this.low = false; this.timers = {};
      this.busyUntil = 0; this.nextAct = Date.now() + rand(5000, 9000); this.facing = 1;
      this.pets = []; this.typingSince = 0; this.lastTypeAt = 0; this.lastDots = 0;
      this.host.classList.add('awake');
      this.setCoat(this.s.catColor);
      this.bindDrag();
      this.host.addEventListener('pointerenter', () => this.curious());
      this.onMoveBound = (e) => this.onMove(e);
      this.onDocDown = (e) => { if (this.picker && !e.composedPath().some((n) => n === this.picker || n === this.host)) this.closePicker(); };
      this.onDocKey = (e) => { if (e.key === 'Escape') this.closePicker(); };
      document.addEventListener('pointermove', this.onMoveBound, { passive: true });
      document.addEventListener('pointerdown', this.onDocDown, true);
      document.addEventListener('keydown', this.onDocKey);
      this.timer = setInterval(() => this.tick(), 1000);
    }
    destroy() {
      clearInterval(this.timer);
      this.endEmote(true);
      Object.values(this.timers).forEach(clearTimeout);
      document.removeEventListener('pointermove', this.onMoveBound);
      document.removeEventListener('pointerdown', this.onDocDown, true);
      document.removeEventListener('keydown', this.onDocKey);
      cancelAnimationFrame(this.lookRaf);
      this.closePicker();
      this.host.remove();
    }
    get enabled() { return this.s.cat !== false; }
    get name() { return this.s.catColor === 'white' ? 'Snow' : 'Soot'; }
    setCoat(color) {
      this.host.classList.toggle('white', color === 'white');
      this.host.title = `${this.name}: click for emotes, drag to move`;
    }
    face(dir) { this.facing = dir < 0 ? -1 : 1; this.host.classList.toggle('face-left', dir < 0); }
    pose(cls, on) { this.host.classList.toggle(cls, on); }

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
    get busy() { return Date.now() < this.busyUntil || this.dragging || this.walking || !!this.emoting || !!this.picker; }

    tick() {
      if (!this.enabled || document.visibilityState !== 'visible') return;
      const now = Date.now(), idle = now - this.last;
      if (this.state === 'sleep') { if (idle % 6000 < 1000) this.bubble('z', idle % 12000 < 6000 ? 'z' : 'Z'); return; }
      if (idle > SLEEP_AFTER && !this.busy) { this.sleep(); return; }
      if (idle > SLEEP_AFTER - 3500 && !this.yawnedBeforeSleep && !this.busy) { this.yawnedBeforeSleep = true; this.act('yawn'); return; }
      if (idle < SLEEP_AFTER - 3500) this.yawnedBeforeSleep = false;
      // Someone hovering close for a while gets a slow blink (a cat's "I trust you").
      if (!this.busy && now - (this.lastNear || 0) < 1100 && now - (this.nearSince || now) > 2500 && now - (this.lastSlowBlink || 0) > 15000) {
        this.lastSlowBlink = now; this.flash('slowblink', 1600); return;
      }
      if (!this.busy && now >= this.nextAct) {
        const calm = !!this.s.calm;
        // Don't wander off while someone is pointing at the cat.
        const pool = ACTS.filter(([a]) => !(a === 'stroll' && (now - (this.lastNear || 0) < 4000 || calm)));
        let r = Math.random() * pool.reduce((s, [, w]) => s + w, 0);
        const pick = pool.find(([, w]) => (r -= w) < 0) || pool[0];
        this.act(pick[0]);
        this.nextAct = now + (calm ? rand(14000, 24000) : rand(7000, 14000));
        return;
      }
      if (!this.busy && Math.random() < 0.18) this.flash('blink', 140);
    }

    act(name) {
      switch (name) {
        case 'stroll': this.stroll(); break;
        case 'stretch': this.busyFor(1700); this.flash('stretch', 1700); break;
        case 'groom': this.busyFor(2200); this.flash('groom', 2200); break;
        case 'look': this.busyFor(2400); this.flash('lookaround', 2400); this.look(0, 0); break;
        case 'swish': this.busyFor(1800); this.flash('swish', 1800); break;
        case 'twitch': this.flash(Math.random() < 0.5 ? 'twitch-l' : 'twitch-r', 500); break;
        case 'yawn': this.busyFor(1500); this.flash('yawn', 1500); break;
      }
    }
    busyFor(ms) { this.busyUntil = Date.now() + ms; }

    // ------------------------------------------------ walking
    // Stand up and turn, walk one or two legs of a trip (pausing between to look around),
    // then sit down facing the way it walked. hud-bar owns the host position (onWalk/onWalkEnd).
    stroll() {
      if (!this.opts.onWalk || this.walking) return;
      let dir = Math.random() < 0.5 ? -1 : 1;
      const total = rand(60, 170);
      const legs = total > 110 && Math.random() < 0.55 ? [total * 0.55, total * 0.45] : [total];
      this.walking = true;
      this.look(0, 0);
      this.face(dir);
      this.pose('standing', true);
      const run = (i) => {
        if (!this.walking) return;
        if (i >= legs.length) { this.sitDown(); return; }
        let res = this.opts.onWalk(dir * legs[i], WALK_SPEED);
        if (!res && i === 0) { dir = -dir; this.face(dir); res = this.opts.onWalk(dir * legs[i], WALK_SPEED); }
        if (!res) { this.sitDown(); return; }
        this.pose('walk', true);
        this.later('walk', res.ms, () => {
          this.pose('walk', false);
          if (this.opts.onWalkEnd) this.opts.onWalkEnd();
          if (i < legs.length - 1) { this.flash('lookaround', 1300); this.later('walk', 1400, () => run(i + 1)); }
          else this.later('walk', 250, () => run(i + 1));
        });
      };
      this.later('walk', 380, () => run(0)); // stand up + turn first
    }
    sitDown() {
      this.walking = false;
      this.pose('walk', false); this.pose('standing', false);
      this.busyFor(900);
      this.later('settle', 260, () => this.flash('swish', 1000));
    }
    stopWalk() {
      if (!this.walking) return;
      clearTimeout(this.timers.walk);
      if (this.host.classList.contains('walk') && this.opts.onWalkEnd) this.opts.onWalkEnd();
      this.walking = false;
      this.pose('walk', false); this.pose('standing', false);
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
      if (near) { if (Date.now() - (this.lastNear || 0) > 1500) this.nearSince = Date.now(); this.lastNear = Date.now(); }
      if (this.state === 'sleep') { if (near) this.activity(); return; }
      this.last = Date.now();
      if (this.walking || this.emoting || this.host.classList.contains('lookaround')) return;
      this.target = { x: e.clientX, y: e.clientY };
      if (!this.lookRaf) this.lookRaf = requestAnimationFrame(() => { this.lookRaf = 0; this.lookAtPoint(this.target.x, this.target.y); });
    }
    lookAtPoint(x, y) {
      const r = this.host.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height * 0.37;
      const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, d / 120);
      this.look(this.facing * (dx / d) * k, (dy / d) * k);
    }
    lookAtEl(node) { if (!node) return; const r = node.getBoundingClientRect(); this.lookAtPoint(r.left + r.width / 2, r.top + r.height / 2); }
    look(nx, ny) { this.pupils.setAttribute('transform', `translate(${(nx * 1.15).toFixed(2)} ${(ny * 0.8).toFixed(2)})`); }

    // ------------------------------------------------ reactions
    curious() {
      if (!this.enabled || this.state === 'sleep' || this.dragging || this.emoting) return;
      this.lastNear = Date.now();
      this.flash('alert', 900);
      if (Date.now() - (this.lastQ || 0) > 12000 && Math.random() < 0.5) { this.lastQ = Date.now(); this.bubble('say', '?'); }
    }
    react(type, data = {}) {
      if (!this.enabled || this.emoting) return;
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

    // ------------------------------------------------ emote picker
    togglePicker() { if (this.picker) this.closePicker(); else this.openPicker(); }
    openPicker() {
      this.activity();
      this.stopWalk();
      const p = el('div', 'emote-pick');
      p.setAttribute('role', 'menu');
      p.setAttribute('aria-label', `${this.name} emotes`);
      for (const [id, label, icon] of EMOTES) {
        const b = el('button', 'emote-btn');
        b.type = 'button'; b.title = label; b.dataset.emote = id;
        b.setAttribute('role', 'menuitem'); b.setAttribute('aria-label', label);
        b.append(propSvg[icon]());
        b.addEventListener('pointerdown', (e) => e.stopPropagation());
        b.addEventListener('click', (e) => { e.stopPropagation(); this.emote(id); });
        p.append(b);
      }
      p.addEventListener('pointerdown', (e) => e.stopPropagation());
      this.parent.append(p);
      this.picker = p;
      // Keep it on screen: centre over the cat, then nudge inside the window.
      const hr = this.host.getBoundingClientRect(), w = p.offsetWidth;
      let left = hr.width / 2 - w / 2;
      const absL = hr.left + left;
      if (absL + w > innerWidth - 8) left -= absL + w - (innerWidth - 8);
      if (hr.left + left < 8) left += 8 - (hr.left + left);
      p.style.left = Math.round(left) + 'px';
      this.flash('alert', 700);
      const first = p.querySelector('button'); if (first) first.focus({ preventScroll: true });
    }
    closePicker() { if (this.picker) { this.picker.remove(); this.picker = null; } }

    // ------------------------------------------------ emotes
    emote(id) {
      this.closePicker();
      if (id === 'pet') { this.pet(); return; }
      const fn = this['emote_' + id];
      if (!fn) return;
      this.stopWalk();
      this.endEmote(true);
      this.activity();
      if (this.state === 'sleep') this.wake();
      this.emoting = { id, els: [], anims: [], timers: [], raf: 0 };
      fn.call(this);
    }
    at(ms, f) { const em = this.emoting; if (em) em.timers.push(setTimeout(() => { if (this.emoting === em) f(); }, ms)); }
    endEmote(silent) {
      const em = this.emoting;
      if (!em) return;
      this.emoting = null;
      em.timers.forEach(clearTimeout);
      cancelAnimationFrame(em.raf);
      em.anims.forEach((a) => { try { a.cancel(); } catch {} });
      em.els.forEach((n) => n.remove());
      for (const c of ['crouch', 'hunt-on', 'eat', 'reach', 'swipe']) this.host.classList.remove(c);
      this.look(0, 0);
      if (!silent) { this.busyFor(600); this.last = Date.now(); }
    }
    // A prop lives beside the cat (not inside .flip), positioned in the cat's own 64x52 frame.
    prop(kind, w, h) {
      const outer = el('span', 'prop ' + kind), bob = el('span', 'bob');
      bob.append(propSvg[kind === 'bfly' ? 'butterfly' : kind]());
      outer.append(bob);
      outer.style.width = w + 'px'; outer.style.height = h + 'px';
      outer.dataset.w = w; outer.dataset.h = h;
      this.parent.append(outer);
      this.emoting.els.push(outer);
      return outer;
    }
    move(node, pts, duration, easing) {
      const w = +node.dataset.w, h = +node.dataset.h;
      const frames = pts.map((p, i) => ({
        transform: `translate(${(p.x - w / 2).toFixed(1)}px, ${(p.y - h / 2).toFixed(1)}px) rotate(${p.r || 0}deg) scale(${p.s == null ? 1 : p.s})`,
        opacity: p.a == null ? 1 : p.a,
        offset: p.o == null ? i / (pts.length - 1) : p.o,
      }));
      const a = node.animate(frames, { duration, easing: easing || 'ease-in-out', fill: 'forwards' });
      this.emoting.anims.push(a);
      return a;
    }
    // Eyes (and, if asked, the whole body) follow a prop until the emote ends or follow() is called again.
    follow(node, turn) {
      const em = this.emoting;
      cancelAnimationFrame(em.raf);
      if (!node) return;
      const loop = () => {
        if (this.emoting !== em || !node.isConnected) return;
        const r = node.getBoundingClientRect(), hr = this.host.getBoundingClientRect();
        const x = r.left + r.width / 2, y = r.top + r.height / 2, cx = hr.left + hr.width / 2;
        if (turn) { if (x < cx - 12 && this.facing > 0) this.face(-1); else if (x > cx + 12 && this.facing < 0) this.face(1); }
        this.lookAtPoint(x, y);
        em.raf = requestAnimationFrame(loop);
      };
      em.raf = requestAnimationFrame(loop);
    }
    // Crouch, spring (dx forward in the cat's facing frame), land.
    pounce(dx, h) {
      this.pose('crouch', false);
      this.pose('reach', true);
      this.at(620, () => this.pose('reach', false));
      const a = this.svg.animate([
        { transform: 'none' },
        { transform: 'translate(-2px, 2px) scale(1.08, .86)', offset: 0.22 },
        { transform: `translate(${(dx * 0.7).toFixed(1)}px, ${-h}px) rotate(-10deg) scale(.96, 1.06)`, offset: 0.5 },
        { transform: `translate(${dx}px, 0) scale(1.08, .9)`, offset: 0.76 },
        { transform: 'none' },
      ], { duration: 950, easing: 'cubic-bezier(.3,.7,.4,1)' });
      this.emoting.anims.push(a);
    }

    // Butterfly: flutters in, the cat watches and wiggles, pounces. It either escapes or lands on the cat's head.
    emote_butterfly() {
      const side = Math.random() < 0.5 ? -1 : 1, X = (d) => 32 + side * d;
      const b = this.prop('bfly', 20, 16);
      this.face(side);
      this.follow(b, true);
      this.move(b, [{ x: X(190), y: -70 }, { x: X(115), y: -40 }, { x: X(70), y: -72 }, { x: X(40), y: -28 }, { x: X(58), y: -50 }, { x: X(26), y: -26 }], 3000);
      this.at(500, () => this.bubble('say', '!'));
      this.at(1000, () => { this.face(side); this.pose('crouch', true); });
      this.at(3000, () => {
        const lands = Math.random() < 0.45;
        this.face(side);
        this.pounce(lands ? 5 : 10, lands ? 12 : 22);
        if (lands) {
          this.at(250, () => { b.classList.add('slow'); this.move(b, [{ x: X(26), y: -26 }, { x: 32, y: -3 }], 800, 'ease-out'); });
          this.at(1150, () => { this.follow(null); this.look(0, -1); this.flash('happy', 2000); this.bubble('heart', '♥'); });
          this.at(2900, () => { b.classList.remove('slow'); this.follow(b, false); this.move(b, [{ x: 32, y: -3 }, { x: X(-50), y: -60, o: 0.45 }, { x: X(-150), y: -130, a: 0 }], 1700, 'ease-in'); });
          this.at(4700, () => this.endEmote());
        } else {
          this.move(b, [{ x: X(26), y: -26 }, { x: X(64), y: -74, o: 0.35 }, { x: X(-30), y: -110, o: 0.7 }, { x: X(-120), y: -160, a: 0 }], 1600, 'ease-out');
          this.at(1000, () => { this.bubble('say', '?'); this.tail.classList.remove('flick'); void this.tail.getBBox(); this.tail.classList.add('flick'); });
          this.at(2100, () => this.endEmote());
        }
      });
    }

    // Yarn ball: rolls in along the composer edge, the cat bats it away, then hops after it.
    emote_yarn() {
      const side = Math.random() < 0.5 ? -1 : 1, X = (d) => 32 + side * d;
      const y = this.prop('yarn', 16, 16), floor = 43;
      this.face(side);
      this.follow(y, false);
      this.move(y, [{ x: X(200), y: floor, r: 0 }, { x: X(34), y: floor, r: -side * 640 }], 1700, 'cubic-bezier(.2,.7,.3,1)');
      this.at(700, () => this.pose('crouch', true));
      this.at(1750, () => { this.pose('crouch', false); this.flash('swipe', 420); });
      this.at(1900, () => {
        this.move(y, [{ x: X(34), y: floor, r: -side * 640 }, { x: X(72), y: floor - 14, r: -side * 400, o: 0.25 }, { x: X(110), y: floor, r: -side * 200, o: 0.5 }, { x: X(240), y: floor, r: side * 260, a: 0 }], 1800, 'ease-out');
        this.bubble('note', '♪');
      });
      this.at(2300, () => this.pounce(9, 9));
      this.at(3500, () => { this.follow(null); this.flash('happy', 1100); this.flash('swish', 1100); });
      this.at(4100, () => this.endEmote());
    }

    // Laser dot: zips around, the cat's pupils go wide and it turns to follow, then it pounces on it.
    emote_laser() {
      const side = Math.random() < 0.5 ? -1 : 1, X = (d) => 32 + side * d;
      const dot = this.prop('laser', 16, 16);
      this.pose('hunt-on', true);
      this.follow(dot, true);
      const spots = [[X(120), 40], [X(70), -18], [X(-60), 44], [X(-28), -34], [X(95), 12], [X(150), 46], [X(16), 48]];
      const pts = [{ x: X(170), y: -40, a: 0 }];
      let t = 0; const times = [0];
      for (const [x, y] of spots) {
        t += 140; pts.push({ x, y }); times.push(t);
        t += rand(330, 560); pts.push({ x, y }); times.push(t);
      }
      pts.forEach((p, i) => { p.o = times[i] / t; });
      this.move(dot, pts, t, 'linear');
      this.at(700, () => this.pose('crouch', true));
      this.at(t - 300, () => { this.follow(dot, false); this.face(side); });
      this.at(t, () => {
        this.pounce(14, 8);
        this.at(560, () => this.move(dot, [{ x: X(16), y: 48 }, { x: X(16), y: 48, a: 0, s: 0.3 }], 160, 'ease-out'));
        this.at(1050, () => { this.follow(null); this.look(this.facing * 0.6, 0.9); this.bubble('say', '?'); });
        this.at(2200, () => this.endEmote());
      });
    }

    // Fish snack: drops in with a bounce, the cat leans down and munches it in three bites, licks its lips.
    emote_snack() {
      const side = Math.random() < 0.5 ? -1 : 1, X = (d) => 32 + side * d;
      const fish = this.prop('fish', 18, 11);
      this.face(side);
      this.follow(fish, false);
      this.move(fish, [{ x: X(21), y: -70, r: -side * 40 }, { x: X(21), y: 46, r: side * 10, o: 0.72 }, { x: X(21), y: 40, r: 0, o: 0.85 }, { x: X(21), y: 46, r: 0, o: 1 }], 900, 'ease-in');
      this.at(450, () => this.bubble('say', '!'));
      this.at(1150, () => { this.follow(null); this.look(this.facing * 0.7, 1); this.pose('eat', true); });
      const bite = (i, s) => this.at(1500 + i * 480, () => { this.move(fish, [{ x: X(21), y: 46, s: s + 0.2 }, { x: X(21), y: 46, s }], 160, 'ease-out'); this.bubble('crumb', '·'); });
      bite(0, 0.72); bite(1, 0.45); bite(2, 0.15);
      this.at(2950, () => { fish.remove(); this.pose('eat', false); this.flash('lick', 1000); this.flash('happy', 1500); });
      this.at(3500, () => this.bubble('heart', '♥'));
      this.at(4300, () => this.endEmote());
    }

    // ------------------------------------------------ drag along the composer edge / click for emotes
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
        if (Math.abs(dx) > 4 && !moved) { moved = true; this.closePicker(); this.endEmote(); }
        if (!moved) return;
        this.host.classList.add('held');
        if (this.opts.onDrag) this.opts.onDrag(dx);
      });
      const end = () => {
        if (!this.dragging) return;
        this.dragging = false;
        this.host.classList.remove('held');
        if (moved) { if (this.opts.onDrop) this.opts.onDrop(); this.activity(); }
        else this.togglePicker();
      };
      this.host.addEventListener('pointerup', end);
      this.host.addEventListener('pointercancel', end);
    }
  }

  return { SootCat };
})();

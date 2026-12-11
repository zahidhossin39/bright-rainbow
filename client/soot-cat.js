// Soot: a small cat with ember eyes that lives on the composer and reacts to the plugin.
// Coats: black ("Soot") or white ("Snow"); colours are CSS variables so a coat swap is one class.
//
// Two drawings share the 64x52 box: a front-facing sitting cat (CSS-posed) and a side-view rig
// (JS-posed: body, head, tail and four legs, each a <g> whose transform is written per frame).
//
// Motion engine
// - The cat owns its position: x (left of the box) and floor (the line its paws stand on), both in
//   viewport px. hud-bar supplies a `world` that says where the floor is and how far it may roam.
// - Actions are async steps run by do(): stand, turn, chase/walkTo, hop, wiggle, swat, rearUp...
//   Each awaits animation frames and is cancelled cleanly (a drag or a new action stops it).
// - Legs follow a gait cycle driven by distance travelled (phase += step / stride), so a planted
//   paw moves backwards exactly as fast as the body moves forwards: no skating. Walk, trot and
//   gallop are picked by speed, with smoothing so a gait change never snaps a leg.
// - No idle rAF loop: frames run only while an action runs. A 1 s timer schedules idle acts.
// - Emote props (butterfly, yarn, laser dot, fish) live on a separate full-screen stage with their
//   own physics; the cat chases where they really are.
const SootKit = (() => {
  const NS = 'http://www.w3.org/2000/svg';
  const sv = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); e.append(...kids); return e; };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, k) => a + (b - a) * k;
  const easeIO = (k) => k * k * (3 - 2 * k);
  const easeOut = (k) => 1 - (1 - k) * (1 - k) * (1 - k);
  const SLEEP_AFTER = 30000;
  const EYES = [27.5, 36.5];
  const F = 51.5;          // floor line inside the 64x52 box
  const REACH = 18;        // front paws sit this far ahead of the body centre
  const SCRUFF = [46, 21]; // where you pick a cat up (facing right)
  const CANCEL = Symbol('cancel');

  // Gaits. Legs: 0 near-back, 1 near-front, 2 far-back, 3 far-front. `off` is each leg's phase
  // offset, `duty` the share of the cycle a paw is on the ground, `A` the swing angle (deg).
  // stride = ground covered per cycle = 2 * legLength * sin(A) / duty, so paws never slide.
  const GAITS = {
    walk: { off: [0, 0.25, 0.5, 0.75], duty: 0.62, A: 20, bob: 0.7, bf: 2, nod: 2, pitch: 0, flex: 0, tail: 6, tailBase: 0 },
    trot: { off: [0, 0.5, 0.5, 0], duty: 0.45, A: 26, bob: 1.3, bf: 2, nod: 2.5, pitch: 1.5, flex: 0.02, tail: 9, tailBase: -14 },
    gallop: { off: [0, 0.55, 0.08, 0.63], duty: 0.32, A: 34, bob: 3.2, bf: 1, nod: 4, pitch: 5, flex: 0.07, tail: 14, tailBase: -38 },
  };
  for (const g of Object.values(GAITS)) g.stride = (2 * 12.8 * Math.sin(g.A * Math.PI / 180)) / g.duty;
  const legAt = (p, g) => {
    if (p < g.duty) return { a: g.A * (1 - 2 * (p / g.duty)), lift: 0 };
    const s = (p - g.duty) / (1 - g.duty);
    return { a: -g.A + 2 * g.A * easeIO(s), lift: Math.sin(Math.PI * s) };
  };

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

  // ---------- side-view rig (facing right; the .flip wrapper mirrors it) ----------
  function buildRig() {
    const leg = (hx, hy, far) => {
      const g = sv('g', { class: 'w-leg' + (far ? ' w-far' : '') },
        sv('rect', { x: hx - 2.3, y: hy - 2, width: 4.6, height: F - hy + 1.4, rx: 2.3 }),
        sv('ellipse', { cx: hx + 0.8, cy: F - 1.1, rx: 3, ry: 1.5 }));
      return { g, hx, hy, L: F - hy, paw: g.lastChild };
    };
    const legs = [leg(19, 39), leg(45, 39), leg(23, 38, true), leg(41, 38, true)];
    const tail = sv('g', { class: 'w-tail-g' }, sv('path', { class: 'w-tail', d: 'M17 34 C8 32 7 21 12 15', fill: 'none', 'stroke-width': 4.5, 'stroke-linecap': 'round' }));
    const pupil = sv('g', { class: 'w-pupil' }, sv('ellipse', { class: 'pupil', cx: 53.7, cy: 22.6, rx: 0.8, ry: 1.9 }));
    const head = sv('g', { class: 'w-head' }, sv('g', { transform: 'translate(0 3.5)' },
      sv('path', { class: 'fur', d: 'M44.5 19 L45.8 10.5 L50 16.5 Z' }),
      sv('path', { class: 'fur', d: 'M50 16.5 L54.2 9.8 L56 18 Z' }),
      sv('path', { class: 'ear-in', d: 'M51.6 15.8 L53.9 12 L54.9 16.8 Z' }),
      sv('ellipse', { class: 'fur', cx: 50, cy: 24, rx: 8.6, ry: 7.8 }),
      sv('ellipse', { class: 'iris w-eye', cx: 53, cy: 22.4, rx: 2, ry: 2.4 }),
      pupil,
      sv('path', { class: 'nose', d: 'M57.4 25 l1.5 .2 l-.9 1 z' }),
      sv('path', { class: 'mouth', d: 'M56.4 27.4 q.8 .6 1.7 0' }),
      sv('g', { class: 'whiskers' }, sv('line', { x1: 55.5, y1: 26, x2: 63, y2: 24.6 }), sv('line', { x1: 55.5, y1: 27, x2: 63, y2: 28 }))));
    const torso = sv('g', { class: 'w-torso' },
      sv('ellipse', { class: 'fur', cx: 31, cy: 35.5, rx: 16, ry: 8.8 }),
      sv('ellipse', { class: 'belly', cx: 42.5, cy: 38.5, rx: 4.2, ry: 3.8 }));
    const body = sv('g', { class: 'w-body' }, legs[2].g, legs[3].g, tail, torso, head, legs[0].g, legs[1].g);
    return { g: sv('g', { class: 'walker' }, body), body, torso, head, tail, pupil, legs };
  }

  const restRig = () => ({ by: 0, pitch: 0, px: 31, py: 40, flex: 1, ha: 0, hx: 0, hy: 0, ta: 0, flip: 1, flipY: 1, air: false, lx: 0, ly: 0,
    legs: [0, 1, 2, 3].map(() => ({ a: 0, lift: 0, s: null })) });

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
    // opts: { settings, sfx, box (the fixed element to move), stage (prop layer), world }
    constructor(parent, opts) {
      this.s = opts.settings; this.sfx = opts.sfx; this.opts = opts;
      this.box = opts.box; this.stage = opts.stage; this.world = opts.world;
      this.host = el('div', 'cat');
      this.flipEl = el('div', 'flip');
      const defs = sv('defs', {}, sv('linearGradient', { id: 'sootFur', x1: 0, y1: 0, x2: 0, y2: 1 },
        sv('stop', { offset: 0, class: 'fur-a' }), sv('stop', { offset: 1, class: 'fur-b' })));
      const sit = buildSit();
      this.rigEls = buildRig();
      this.svg = sv('svg', { viewBox: '0 0 64 52', 'aria-hidden': 'true' }, defs, this.rigEls.g, sit.g);
      this.tail = sit.tail; this.pupils = sit.pupils;
      this.flipEl.append(this.svg);
      this.host.append(this.flipEl);
      parent.append(this.host);
      this.parent = parent;
      this.rig = restRig();
      this.facing = 1; this.standing = false; this.phase = 0; this.v = 0; this.gait = GAITS.walk;
      this.job = null; this.ticker = null; this.track = null; this.props = [];
      this.stats = { walks: 0, chases: 0, leaps: 0, bats: 0, pounces: 0, rears: 0, swats: 0 };
      const start = this.world.start();
      this.x = start.x; this.floor = start.floor; this.air = 0; this.refPrev = start.ref;
      this.state = 'awake'; this.last = Date.now(); this.low = false; this.timers = {};
      this.busyUntil = 0; this.nextAct = Date.now() + rand(5000, 9000);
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
      this.render();
    }
    destroy() {
      clearInterval(this.timer);
      this.cancel();
      this.clearProps();
      Object.values(this.timers).forEach(clearTimeout);
      cancelAnimationFrame(this.holdRaf);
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
    pose(cls, on) { this.host.classList.toggle(cls, on); }
    get walking() { return !!(this.job && this.job.kind === 'stroll'); }
    get emoting() { return !!(this.job && this.job.kind === 'emote'); }
    get busy() { return Date.now() < this.busyUntil || this.dragging || !!this.job || !!this.picker; }

    // ================================================== world + drawing
    // Keep riding the surface: the composer moves when the window resizes or the input grows.
    sync() {
      const s = this.world.surface(this.x);
      if (s.ref != null && this.refPrev != null && !this.dragging) this.x += s.ref - this.refPrev;
      this.refPrev = s.ref;
      if (!this.dragging) this.floor = s.floor;
      this.surf = s;
      return s;
    }
    // Called by hud-bar on resize / layout change. Idle cats are clamped back onto their surface.
    // An idle cat that finds itself off its patch (a chip appeared under it) walks off it; a big jump
    // (the window was resized) just moves it.
    place() {
      if (this.dragging) return;
      const s = this.sync();
      this.render();
      if (this.job || s.hi < s.lo) return;
      const to = clamp(this.x, s.lo, s.hi), off = Math.abs(to - this.x);
      if (off < 1) return;
      if (off > 220 || !this.enabled) { this.x = to; this.render(); this.world.save(this.x, this.floor); }
      else this.stroll(to);
    }
    get pawX() { return this.x + 32 + this.facing * REACH; }
    render() {
      const r = this.rig, R = this.rigEls;
      this.box.style.transform = `translate3d(${this.x.toFixed(1)}px, ${(this.floor - F - this.air).toFixed(1)}px, 0)`;
      const fx = Math.sign(r.flip || 1) * Math.max(0.5, Math.abs(r.flip));
      this.flipEl.style.transform = fx === 1 && r.flipY === 1 ? '' : `scale(${fx.toFixed(3)}, ${r.flipY.toFixed(3)})`;
      if (!this.standing) return;
      R.body.setAttribute('transform', `translate(0 ${r.by.toFixed(2)}) rotate(${r.pitch.toFixed(2)} ${r.px} ${r.py})`);
      R.torso.setAttribute('transform', r.flex === 1 ? '' : `translate(31 36) scale(${r.flex.toFixed(3)} ${(1 / Math.sqrt(r.flex)).toFixed(3)}) translate(-31 -36)`);
      R.head.setAttribute('transform', `translate(${r.hx.toFixed(2)} ${r.hy.toFixed(2)}) rotate(${r.ha.toFixed(2)} 44 30)`);
      R.tail.setAttribute('transform', `rotate(${r.ta.toFixed(2)} 17 34)`);
      R.pupil.setAttribute('transform', `translate(${r.lx.toFixed(2)} ${r.ly.toFixed(2)})`);
      R.legs.forEach((L, i) => {
        const st = r.legs[i];
        let s;
        if (st.s != null) s = st.s;
        else if (r.air) s = 1.02;
        else s = clamp((F - (L.hy + r.by)) / Math.cos(st.a * Math.PI / 180) / L.L, 0.42, 1.18); // planted: reach the floor exactly
        s *= 1 - 0.32 * st.lift;
        L.g.setAttribute('transform', `rotate(${(-st.a).toFixed(2)} ${L.hx} ${L.hy}) translate(${L.hx} ${L.hy}) scale(1 ${s.toFixed(3)}) translate(${-L.hx} ${-L.hy})`);
      });
    }
    // Ease the rig toward a target pose (k = share of the gap closed this frame).
    blend(t, k) {
      const r = this.rig;
      for (const key of ['by', 'pitch', 'flex', 'ha', 'hx', 'hy', 'ta', 'lx', 'ly']) if (t[key] != null) r[key] = lerp(r[key], t[key], k);
      if (t.legs) t.legs.forEach((l, i) => { if (!l) return; r.legs[i].a = lerp(r.legs[i].a, l.a, k); r.legs[i].lift = lerp(r.legs[i].lift, l.lift || 0, k); });
    }
    // Eyes and head follow `this.track` (a prop) while an action runs.
    aim() {
      const p = this.track && this.track();
      if (!p) { this.rig.lx = lerp(this.rig.lx, 0, 0.2); this.rig.ly = lerp(this.rig.ly, 0, 0.2); return; }
      const hx = this.x + 32 + this.facing * 20, hy = this.floor - F - this.air + 26;
      const dx = (p.x - hx) * this.facing, dy = p.y - hy, d = Math.hypot(dx, dy) || 1;
      if (this.standing) {
        this.rig.lx = lerp(this.rig.lx, clamp(dx / d, -0.4, 1) * 0.9, 0.35);
        this.rig.ly = lerp(this.rig.ly, (dy / d) * 0.9, 0.35);
      } else this.lookAtPoint(p.x, p.y);
    }

    // ================================================== action runner
    do(kind, fn) {
      this.cancel();
      const j = { kind, dead: false };
      this.job = j;
      return (async () => {
        try { await fn(j); }
        catch (e) { if (e !== CANCEL && typeof BR !== 'undefined') BR.debug.errors.push('cat: ' + String((e && e.stack) || e).slice(0, 300)); }
        finally {
          if (this.job === j) {
            this.job = null;
            if (j.cleanup) j.cleanup();
            this.toRest();
          } else if (j.cleanup) j.cleanup();
        }
      })();
    }
    cancel() { if (this.job) { this.job.dead = true; this.job = null; } }
    // After an action (or a cancel) the cat is on its floor, sitting, eyes front.
    toRest() {
      this.air = 0; this.v = 0;
      this.rig = { ...restRig(), flip: this.facing, flipY: 1 };
      this.standing = false; this.host.classList.remove('standing', 'hunt-on');
      this.track = null; this.ticker = null;
      this.look(0, 0);
      this.place();
      this.world.save(this.x, this.floor);
    }
    raf(j) { return new Promise((res, rej) => requestAnimationFrame((t) => (j.dead ? rej(CANCEL) : res(t)))); }
    // The frame loop every step uses: props tick, the cat rides its surface, the step updates, draw.
    async frames(j, step) {
      let last = performance.now();
      const t0 = last;
      for (;;) {
        const now = await this.raf(j);
        const dt = Math.min(0.05, (now - last) / 1000); last = now;
        if (this.ticker) this.ticker(dt, (now - t0) / 1000);
        this.sync();
        const go = step(dt, (now - t0) / 1000);
        this.aim();
        this.render();
        if (go === false) return;
      }
    }
    wait(j, ms) { return this.frames(j, (dt, t) => t * 1000 < ms); }
    tween(j, ms, fn) { return this.frames(j, (dt, t) => { const k = Math.min(1, (t * 1000) / ms); fn(k, dt); return k < 1; }); }

    // ================================================== locomotion
    async stand(j) {
      if (this.standing) return;
      this.rig = { ...restRig(), flip: this.facing, flipY: 1 };
      this.standing = true;
      this.host.classList.add('standing');
      this.render();
      await this.wait(j, 230);
    }
    async sit(j) {
      if (!this.standing) return;
      await this.settle(j, 160);
      this.standing = false;
      this.host.classList.remove('standing');
      await this.wait(j, 260);
    }
    // Legs and body back to a square stance.
    settle(j, ms) {
      const rest = restRig();
      return this.frames(j, (dt, t) => { this.blend({ ...rest, legs: rest.legs }, 1 - Math.exp(-dt * 22)); return t * 1000 < ms; });
    }
    async turn(j, dir) {
      if (dir === this.facing) return;
      const from = this.rig.flip;
      await this.tween(j, 180, (k) => { this.rig.flip = lerp(from, dir, easeIO(k)); this.rig.flipY = 1 - 0.05 * Math.sin(Math.PI * k); });
      this.setFacing(dir);
    }
    // Turn to keep something in view when it slips behind (cats don't stare away from prey).
    async faceToward(j, x) { if ((x - (this.x + 32)) * this.facing < -14) await this.turn(j, -this.facing); }
    setFacing(dir) { this.facing = dir; this.rig.flip = dir; this.rig.flipY = 1; this.host.classList.toggle('face-left', dir < 0); }
    // Gait pose for the current phase/speed (targets, blended in so gait changes never snap).
    gaitPose(dt, crouch) {
      const v = this.v, cur = this.gait;
      let g = cur;
      if (cur === GAITS.walk && v > 52) g = GAITS.trot;
      else if (cur === GAITS.trot && (v > 124 || v < 42)) g = v > 124 ? GAITS.gallop : GAITS.walk;
      else if (cur === GAITS.gallop && v < 112) g = GAITS.trot;
      this.gait = g;
      const ph = this.phase, w = Math.PI * 2;
      const amp = clamp(v / 18, 0, 1); // tiny speeds: small steps, not full strides in place
      const legs = g.off.map((o) => { const l = legAt((ph + o) % 1, g); return { a: l.a * amp, lift: l.lift * amp }; });
      const pitch = g.pitch * Math.sin(w * ph) * amp;
      this.blend({
        legs,
        by: crouch * 4.6 - g.bob * amp * (0.5 + 0.5 * Math.sin(w * ph * g.bf)),
        pitch, flex: 1 + g.flex * Math.cos(w * ph) * amp,
        ha: g.nod * Math.sin(w * ph * 2) * amp - pitch * 0.8 + crouch * 9,
        hx: crouch * 1.6, hy: crouch * 2.6,
        ta: crouch ? -50 + 5 * Math.sin(w * ph * 1.5) : g.tailBase * amp + g.tail * Math.sin(w * ph) * amp,
      }, 1 - Math.exp(-dt * 28));
      this.rig.px = 31; this.rig.py = 40;
    }
    // Move so the front paws (reach) or the body centre (reach 0) arrive at aim(t). aim() is read
    // every frame, so the cat steers after moving targets; it brakes before turning around and
    // decelerates to stop exactly on the target.
    async chase(j, aim, o = {}) {
      await this.stand(j);
      const max = o.max || 160, acc = o.acc || max / 0.32, brake = o.brake || Math.max(acc * 1.5, 260);
      const reach = o.reach == null ? REACH : o.reach, hyst = o.hyst == null ? 10 : o.hyst, crouch = o.crouch || 0;
      let turning = null;
      this.stats.chases++;
      await this.frames(j, (dt, t) => {
        const P = aim(t);
        if (P == null) return false;
        const s = this.surf, lo = Math.min(s.lo, s.hi), hi = Math.max(s.lo, s.hi);
        const cx = this.x + 32;
        let want = this.facing;
        if (P < cx - hyst) want = -1; else if (P > cx + hyst) want = 1;
        const hostT = clamp(P - 32 - want * reach, lo, hi);
        if (turning) {
          turning.t += dt / 0.18;
          const k = Math.min(1, turning.t);
          this.rig.flip = lerp(turning.from, turning.to, easeIO(k)); this.rig.flipY = 1 - 0.07 * Math.sin(Math.PI * k);
          this.phase = (this.phase + dt * 1.6) % 1; this.v = 6; this.gaitPose(dt, crouch);
          if (k >= 1) { this.setFacing(turning.to); turning = null; }
          return true;
        }
        if (want !== this.facing) {
          if (this.v > 34) { this.v = Math.max(0, this.v - brake * dt); this.x = clamp(this.x + this.facing * this.v * dt, lo, hi); }
          else turning = { from: this.rig.flip, to: want, t: 0 };
          this.phase = (this.phase + (this.v * dt) / this.gait.stride) % 1;
          this.gaitPose(dt, crouch);
          return true;
        }
        const dx = hostT - this.x, dist = Math.abs(dx);
        if (o.until && o.until({ dist, v: this.v, t, P })) return false;
        if (o.timeout && t > o.timeout) return false;
        const ahead = Math.sign(dx) === this.facing || dist < 0.01;
        const desired = ahead ? Math.min(max, Math.sqrt(2 * brake * Math.max(0, dist - 0.4))) : 0;
        this.v = this.v < desired ? Math.min(desired, this.v + acc * dt) : Math.max(desired, this.v - brake * dt);
        const step = ahead ? Math.min(dist, this.v * dt) : 0;
        this.x += this.facing * step;
        this.phase = (this.phase + step / this.gait.stride) % 1;
        this.gaitPose(dt, crouch);
        if (o.arrive && dist - step < 0.5 && this.v < 12) { this.x = hostT; return false; }
        return true;
      });
    }
    async walkTo(j, x, o = {}) {
      this.stats.walks++;
      await this.chase(j, () => x + 32, { max: 28, reach: 0, hyst: 0.5, arrive: true, ...o });
      this.v = 0;
      await this.settle(j, 150);
    }
    async crouch(j, ms) {
      await this.stand(j);
      const rest = restRig();
      await this.frames(j, (dt, t) => {
        this.blend({ by: 4.6, ha: 9, hx: 1.6, hy: 2.6, ta: -50, pitch: 0, legs: rest.legs }, 1 - Math.exp(-dt * 16));
        return t * 1000 < ms;
      });
    }
    // Butt wiggle before a pounce: hips sway, back paws tread, tail tip flicks.
    wiggle(j, ms) {
      return this.frames(j, (dt, t) => {
        const w = Math.sin(t * 21);
        this.rig.px = 44; this.rig.py = 42;
        this.blend({ by: 5, pitch: 2.4 * w, ha: 10, hx: 1.6, hy: 2.8, ta: -48 + 7 * Math.sin(t * 13),
          legs: [{ a: 3, lift: Math.max(0, w) * 0.45 }, { a: 4, lift: 0 }, { a: 3, lift: Math.max(0, -w) * 0.45 }, { a: 4, lift: 0 }] }, 1 - Math.exp(-dt * 26));
        return t * 1000 < ms;
      });
    }
    // A leap: crouch, spring along a parabola (nose up, then down), land with a squash.
    async hop(j, toX, h, dur, o = {}) {
      await this.stand(j);
      const rest = restRig();
      await this.frames(j, (dt, t) => { this.rig.px = 31; this.rig.py = 40; this.blend({ by: 5, pitch: 3, ha: 6, legs: [{ a: 10 }, { a: -6 }, { a: 10 }, { a: -6 }] }, 1 - Math.exp(-dt * 30)); return t < 0.14; });
      const dir = Math.sign(toX - this.x) || this.facing;
      if (dir !== this.facing && Math.abs(toX - this.x) > 4) await this.turn(j, dir);
      const x0 = this.x, s = this.surf, x1 = clamp(toX, Math.min(s.lo, s.hi), Math.max(s.lo, s.hi));
      this.rig.air = true;
      if (o.onTakeoff) o.onTakeoff();
      await this.tween(j, dur * 1000, (k) => {
        this.x = lerp(x0, x1, k);
        this.air = 4 * h * k * (1 - k);
        const reachUp = o.reach ? Math.max(0, 1 - Math.abs(k - 0.5) * 2.4) : 0;
        this.rig.by = 0;
        this.rig.pitch = lerp(-16, 13, k) - reachUp * 10;
        this.rig.ha = lerp(10, -6, k) + reachUp * 12;
        this.rig.ta = lerp(-30, -12, k);
        const front = lerp(42, 18, k) + reachUp * 30, back = lerp(-42, 8, easeIO(k));
        this.rig.legs = [{ a: back, lift: 0, s: 1.02 }, { a: front, lift: 0, s: 1.02 }, { a: back + 6, lift: 0, s: 1.02 }, { a: front - 6, lift: 0, s: 1.02 }];
      });
      this.air = 0; this.rig.air = false;
      this.rig.legs.forEach((l) => { l.s = null; });
      if (o.onLand) o.onLand();
      await this.frames(j, (dt, t) => { const k = Math.min(1, t / 0.16); this.rig.by = 3.4 * Math.sin(Math.PI * k); this.blend({ pitch: 0, ha: 0, ta: 0, legs: rest.legs }, 1 - Math.exp(-dt * 20)); return k < 1; });
    }
    // A quick paw strike with the near front leg; onHit fires at the moment of contact.
    async swat(j, onHit) {
      await this.stand(j);
      this.stats.swats++;
      let hit = false;
      await this.tween(j, 300, (k) => {
        const a = k < 0.45 ? lerp(0, 58, easeOut(k / 0.45)) : lerp(58, -8, easeIO((k - 0.45) / 0.55));
        this.rig.legs[1] = { a, lift: k < 0.45 ? 0.8 : 0.8 * (1 - (k - 0.45) / 0.55), s: null };
        this.rig.pitch = 3 * Math.sin(Math.PI * k); this.rig.px = 31; this.rig.py = 40;
        this.rig.ha = 4 * Math.sin(Math.PI * k);
        if (!hit && k >= 0.55) { hit = true; if (onHit) onHit(); }
      });
      await this.settle(j, 120);
    }
    // Stand on the hind legs and bat at something above (front paws paddle).
    async rearUp(j, ms, onBat) {
      await this.stand(j);
      this.stats.rears++;
      this.rig.px = 22; this.rig.py = 46;
      const rise = 0.22, hold = ms / 1000, all = rise * 2 + hold;
      let batted = false;
      await this.frames(j, (dt, t) => {
        const k = t < rise ? easeIO(t / rise) : t < rise + hold ? 1 : easeIO(Math.max(0, 1 - (t - rise - hold) / rise));
        const pitch = -56 * k;
        const pad = Math.sin(t * 19);
        this.rig.pitch = pitch;
        this.rig.ha = 38 * k;
        this.rig.ta = 22 * k;
        this.rig.by = -1.5 * k;
        this.rig.legs = [
          { a: pitch * 0.92, lift: 0, s: lerp(1, 1.02, k) }, { a: lerp(0, 62 + 26 * pad, k), lift: 0.3 * k, s: null },
          { a: pitch * 0.92, lift: 0, s: lerp(1, 1.02, k) }, { a: lerp(0, 62 - 26 * pad, k), lift: 0.3 * k, s: null }];
        if (!batted && t > rise + hold * 0.5) { batted = true; if (onBat) onBat(); }
        return t < all;
      });
      this.rig.legs.forEach((l) => { l.s = null; });
      this.rig.px = 31; this.rig.py = 40;
    }

    // ================================================== idle life
    flash(cls, ms) {
      clearTimeout(this.timers[cls]);
      this.host.classList.remove(cls); void this.host.offsetWidth; this.host.classList.add(cls);
      this.timers[cls] = setTimeout(() => this.host.classList.remove(cls), ms);
    }
    later(key, ms, fn) { clearTimeout(this.timers[key]); this.timers[key] = setTimeout(fn, ms); }
    activity() { this.last = Date.now(); if (this.state === 'sleep') this.wake(); }
    wake() { this.state = 'awake'; this.host.classList.remove('sleep'); this.flash('alert', 700); this.nextAct = Date.now() + rand(4000, 8000); }
    sleep() { this.stopWalk(); this.state = 'sleep'; this.host.classList.add('sleep'); this.look(0, 0); }

    tick() {
      if (!this.enabled || document.visibilityState !== 'visible') return;
      if (!this.job && !this.dragging) this.place();
      const now = Date.now(), idle = now - this.last;
      if (this.state === 'sleep') { if (idle % 6000 < 1000) this.bubble('z', idle % 12000 < 6000 ? 'z' : 'Z'); return; }
      if (idle > SLEEP_AFTER && !this.busy) { this.sleep(); return; }
      if (idle > SLEEP_AFTER - 3500 && !this.yawnedBeforeSleep && !this.busy) { this.yawnedBeforeSleep = true; this.act('yawn'); return; }
      if (idle < SLEEP_AFTER - 3500) this.yawnedBeforeSleep = false;
      if (!this.busy && now - (this.lastNear || 0) < 1100 && now - (this.nearSince || now) > 2500 && now - (this.lastSlowBlink || 0) > 15000) {
        this.lastSlowBlink = now; this.flash('slowblink', 1600); return;
      }
      if (!this.busy && now >= this.nextAct) {
        const calm = !!this.s.calm;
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

    // Stand, walk to a spot on its surface (sometimes in two legs with a look around), sit facing
    // the way it went, swish the tail.
    stroll(target) {
      return this.do('stroll', async (j) => {
        const s = this.sync(), lo = Math.min(s.lo, s.hi), hi = Math.max(s.lo, s.hi);
        if (hi - lo < 20 && target == null) return;
        let to = target;
        if (to == null) {
          let dir = Math.random() < 0.5 ? -1 : 1;
          const dist = rand(50, 170);
          if ((dir < 0 && this.x - lo < 40) || (dir > 0 && hi - this.x < 40)) dir = -dir;
          to = clamp(this.x + dir * dist, lo, hi);
        }
        const legs = Math.abs(to - this.x) > 110 && Math.random() < 0.55 ? [lerp(this.x, to, rand(0.45, 0.6)), to] : [to];
        const speed = rand(24, 32);
        this.look(0, 0);
        for (let i = 0; i < legs.length; i++) {
          await this.walkTo(j, legs[i], { max: speed });
          if (i < legs.length - 1) await this.lookAround(j);
        }
        await this.wait(j, 120);
        await this.sit(j);
        this.later('settle', 60, () => this.flash('swish', 1000));
      });
    }
    lookAround(j) {
      return this.frames(j, (dt, t) => {
        const k = t / 1.3;
        this.blend({ ha: k < 0.5 ? -10 * Math.sin(Math.PI * k * 2) : 6 * Math.sin(Math.PI * (k - 0.5) * 2), hy: -0.6 }, 1 - Math.exp(-dt * 10));
        return k < 1;
      });
    }
    stopWalk() { if (this.walking) this.cancel(); if (!this.job) this.toRestIfStanding(); }
    toRestIfStanding() { if (this.standing && !this.dragging) this.toRest(); }

    bubble(cls, text) {
      const b = el('span', 'bub ' + cls, text);
      b.addEventListener('animationend', () => b.remove());
      this.host.append(b);
    }
    setLow(on) {
      if (on && !this.low) this.later('lowbub', 400, () => this.bubble('say', '!'));
      this.low = on; this.host.classList.toggle('worried', on);
    }

    // ================================================== eyes (sitting pose)
    onMove(e) {
      if (!this.enabled || this.dragging) return;
      const r = this.host.getBoundingClientRect();
      const near = Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)) < 110;
      if (near) { if (Date.now() - (this.lastNear || 0) > 1500) this.nearSince = Date.now(); this.lastNear = Date.now(); }
      if (this.state === 'sleep') { if (near) this.activity(); return; }
      this.last = Date.now();
      if (this.job || this.host.classList.contains('lookaround')) return;
      this.target = { x: e.clientX, y: e.clientY };
      if (!this.lookRaf) this.lookRaf = requestAnimationFrame(() => { this.lookRaf = 0; this.lookAtPoint(this.target.x, this.target.y); });
    }
    lookAtPoint(x, y) {
      const r = this.host.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height * 0.37;
      const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, d / 120);
      this.look((dx / d) * k * this.facing, (dy / d) * k);
    }
    lookAtEl(node) { if (!node) return; const r = node.getBoundingClientRect(); this.lookAtPoint(r.left + r.width / 2, r.top + r.height / 2); }
    look(nx, ny) { this.pupils.setAttribute('transform', `translate(${(nx * 1.15).toFixed(2)} ${(ny * 0.8).toFixed(2)})`); }

    // ================================================== reactions
    curious() {
      if (!this.enabled || this.state === 'sleep' || this.dragging || this.emoting) return;
      this.lastNear = Date.now();
      this.flash('alert', 900);
      if (Date.now() - (this.lastQ || 0) > 12000 && Math.random() < 0.5) { this.lastQ = Date.now(); this.bubble('say', '?'); }
    }
    react(type, data = {}) {
      if (!this.enabled || this.emoting || this.dragging) return;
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
          if (!this.job) { this.flash('alert', 500); this.lookAtEl(this.inputEl || null); }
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

    // ================================================== emote picker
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
      const hr = this.host.getBoundingClientRect(), w = p.offsetWidth;
      let left = hr.width / 2 - w / 2;
      const absL = hr.left + left;
      if (absL + w > innerWidth - 8) left -= absL + w - (innerWidth - 8);
      if (hr.left + left < 8) left += 8 - (hr.left + left);
      p.style.left = Math.round(left) + 'px';
      if (hr.top < 80) { p.style.bottom = 'auto'; p.style.top = '56px'; }
      this.flash('alert', 700);
      const first = p.querySelector('button'); if (first) first.focus({ preventScroll: true });
    }
    closePicker() { if (this.picker) { this.picker.remove(); this.picker = null; } }

    // ================================================== emotes
    emote(id) {
      this.closePicker();
      if (id === 'pet') { this.pet(); return null; }
      const fn = this['emote_' + id];
      if (!fn) return null;
      this.activity();
      if (this.state === 'sleep') this.wake();
      return this.do('emote', async (j) => {
        j.id = id;
        j.cleanup = () => this.clearProps();
        await fn.call(this, j);
      });
    }
    endEmote() { if (this.emoting) this.cancel(); this.clearProps(); this.toRestIfStanding(); }
    clearProps() { this.props.forEach((p) => p.el.remove()); this.props = []; this.ticker = null; this.track = null; }
    prop(kind, w, h) {
      const outer = el('span', 'prop ' + kind), bob = el('span', 'bob');
      bob.append(propSvg[kind === 'bfly' ? 'butterfly' : kind]());
      outer.append(bob);
      outer.style.width = w + 'px'; outer.style.height = h + 'px';
      this.stage.append(outer);
      const p = {
        el: outer, w, h, x: -999, y: -999, r: 0, s: 1, a: 1,
        draw() { outer.style.transform = `translate3d(${(this.x - w / 2).toFixed(1)}px, ${(this.y - h / 2).toFixed(1)}px, 0) rotate(${this.r.toFixed(1)}deg) scale(${this.s.toFixed(3)})`; outer.style.opacity = String(clamp(this.a, 0, 1)); },
      };
      this.props.push(p);
      return p;
    }
    get headTop() { return { x: this.x + 32, y: this.floor - F - this.air + 7 }; }
    span() { const s = this.sync(); return { lo: Math.min(s.lo, s.hi) + 32 - REACH, hi: Math.max(s.lo, s.hi) + 32 + REACH, floor: s.floor }; }

    // Laser dot: darts around the cat's surface (now and then up on the wall). The cat tracks it
    // with wide pupils, sprints after it, brakes and turns when it doubles back, rears up to bat
    // at it when it's high, and finally wiggles and pounces on it, then looks under its paws.
    async emote_laser(j) {
      const span = this.span(), dot = this.prop('laser', 14, 14);
      const side = Math.random() < 0.5 ? -1 : 1;
      dot.x = clamp(this.x + 32 + side * 130, span.lo, span.hi); dot.y = span.floor - 2; dot.a = 0; dot.draw();
      let dart = null;
      const moveDot = (x, y, dur, arc) => { dart = { x0: dot.x, y0: dot.y, x1: x, y1: y, t: 0, dur, arc: arc || 0 }; };
      this.ticker = (dt) => {
        if (dot.a < 1 && dot.s >= 1) dot.a = Math.min(1, dot.a + dt * 5);
        if (dart) {
          dart.t += dt;
          const k = Math.min(1, dart.t / dart.dur), e = easeOut(k);
          dot.x = lerp(dart.x0, dart.x1, e); dot.y = lerp(dart.y0, dart.y1, e) - Math.sin(Math.PI * k) * dart.arc;
          if (k >= 1) dart = null;
        } else { dot.x += (Math.random() - 0.5) * 0.7; dot.y += (Math.random() - 0.5) * 0.7; } // a hand holding a pointer trembles
        dot.draw();
      };
      this.track = () => dot;
      this.pose('hunt-on', true);
      await this.wait(j, 450);
      this.bubble('say', '!');
      const rounds = 5 + Math.floor(Math.random() * 3);
      for (let i = 0; i < rounds; i++) {
        const last = i === rounds - 1, high = !last && i > 0 && Math.random() < 0.3;
        const sp = this.span();
        let dir = Math.random() < 0.6 ? -this.facing : this.facing;
        let tx = this.pawX + dir * rand(70, 170);
        if (tx < sp.lo + 8 || tx > sp.hi - 8) { dir = -dir; tx = this.pawX + dir * rand(70, 150); }
        tx = clamp(tx, sp.lo + 8, sp.hi - 8);
        moveDot(tx, high ? sp.floor - rand(34, 56) : sp.floor - 2, rand(0.16, 0.3), high ? 0 : rand(0, 8));
        await this.wait(j, rand(110, 210)); // reaction time
        const flee = !last && Math.random() < 0.4;
        let fled = false;
        await this.chase(j, () => dot.x, {
          max: rand(180, 250), timeout: 4,
          until: ({ dist }) => { if (flee && !dart && dist < 36) { fled = true; return true; } return dist < 2 && !dart; },
        });
        if (fled) continue; // it zipped off just as the cat closed in: next dart starts at once
        if (high) {
          await this.rearUp(j, 650, () => moveDot(dot.x + this.facing * rand(30, 70), sp.floor - 2, 0.22, 14));
        } else if (last) {
          await this.crouch(j, 200);
          await this.wiggle(j, rand(550, 900));
          this.stats.pounces++;
          await this.hop(j, this.x + this.facing * 8, 10, 0.3, {
            onLand: () => { dart = null; this.ticker = (dt) => { dot.s = Math.max(0.3, dot.s - dt * 5); dot.a = Math.max(0, dot.a - dt * 6); dot.draw(); }; },
          });
          this.track = null;
          await this.frames(j, (dt, t) => { this.blend({ ha: 22, hy: 3, lx: 0.3, ly: 1 }, 1 - Math.exp(-dt * 10)); return t < 0.7; });
          this.bubble('say', '?');
          await this.wait(j, 700);
        } else {
          await this.swat(j, () => moveDot(clamp(dot.x + this.facing * rand(50, 110), sp.lo, sp.hi), sp.floor - 2, 0.2, 10));
        }
      }
      await this.sit(j);
      this.flash('swish', 1000);
      await this.wait(j, 500);
    }

    // Yarn ball: rolls in with real physics (gravity, bounce, rolling friction, spin from distance).
    // The cat runs it down, bats it (it bounces off), chases again, and finally pounces and pins it.
    async emote_yarn(j) {
      const span = this.span(), ball = this.prop('yarn', 14, 14), R = 7;
      const side = Math.random() < 0.5 ? -1 : 1;
      const b = { x: clamp(this.x + 32 + side * 180, span.lo - 20, span.hi + 20), y: span.floor - R, vx: -side * rand(150, 190), vy: 0, pinned: false };
      this.ticker = (dt) => {
        const sp = this.surf ? { lo: Math.min(this.surf.lo, this.surf.hi) + 32 - REACH, hi: Math.max(this.surf.lo, this.surf.hi) + 32 + REACH, floor: this.surf.floor } : span;
        const floorY = sp.floor - R;
        if (b.pinned) { b.x = lerp(b.x, this.pawX, 0.3); b.y = floorY; }
        else {
          b.vy += 1500 * dt; b.x += b.vx * dt; b.y += b.vy * dt;
          if (b.y >= floorY) { b.y = floorY; if (b.vy > 70) b.vy = -b.vy * 0.42; else b.vy = 0; b.vx *= Math.exp(-1.5 * dt); }
          else b.vx *= Math.exp(-0.15 * dt);
          if (b.x < sp.lo - 24 && b.vx < 0) { b.x = sp.lo - 24; b.vx = -b.vx * 0.5; }
          if (b.x > sp.hi + 24 && b.vx > 0) { b.x = sp.hi + 24; b.vx = -b.vx * 0.5; }
          ball.r += (b.vx * dt / R) * 57.3;
        }
        ball.x = b.x; ball.y = b.y; ball.draw();
      };
      this.track = () => ball;
      await this.wait(j, 350);
      this.bubble('say', '!');
      const bats = 3 + Math.floor(Math.random() * 2);
      for (let i = 0; i < bats; i++) {
        await this.chase(j, () => b.x, { max: 210, timeout: 5, until: ({ dist }) => dist < 5 && b.y > span.floor - R - 5 && Math.abs(b.vx) < 160 });
        this.stats.bats++;
        // Near a wall it hooks the ball back past itself instead of batting it into the wall.
        const sp = this.span(), room = this.facing > 0 ? sp.hi - b.x : b.x - sp.lo;
        const dir = room < 90 ? -this.facing : this.facing;
        await this.swat(j, () => { b.vx = dir * rand(130, 230); b.vy = -rand(100, 260); });
        await this.wait(j, rand(180, 320)); // watch it bounce
      }
      // Finale: run it down, wiggle, pounce and pin it.
      await this.chase(j, () => b.x, { max: 200, timeout: 5, until: ({ dist }) => dist < 26 && Math.abs(b.vx) < 60 && b.y > span.floor - R - 3 });
      await this.crouch(j, 150);
      await this.wiggle(j, rand(400, 650));
      this.stats.pounces++;
      await this.hop(j, b.x - 32 - this.facing * REACH, 10, 0.32, { onLand: () => { b.pinned = true; b.vx = 0; b.vy = 0; } });
      this.bubble('note', '♪');
      await this.wait(j, 700);
      await this.sit(j);
      this.flash('happy', 1100); this.flash('swish', 1100);
      const fade = this.ticker;
      this.ticker = (dt, t) => { fade(dt, t); ball.a -= dt * 2.5; ball.draw(); };
      await this.wait(j, 450);
    }

    // Butterfly: a wandering flight (steers toward drifting waypoints, wings bob). The cat watches,
    // stalks low toward it, wiggles, then leaps at where it WILL be (leads the target). It usually
    // dodges; sometimes it lands on the cat's head before flying off.
    async emote_butterfly(j) {
      const span = this.span(), bf = this.prop('bfly', 20, 16);
      const side = Math.random() < 0.5 ? -1 : 1;
      const p = { x: this.x + 32 + side * 220, y: span.floor - 95 }, v = { x: -side * 40, y: 0 };
      let wp = { x: this.x + 32 + side * rand(50, 110), y: span.floor - rand(30, 80) }, wpAt = 0, mode = 'wander', modeT = 0, land = null;
      bf.el.classList.toggle('slow', false);
      this.ticker = (dt, t) => {
        modeT += dt;
        const sp = this.span();
        if (mode === 'wander') {
          if (t > wpAt) { wpAt = t + rand(0.8, 1.6); wp = { x: clamp(this.x + 32 + rand(-120, 120), sp.lo - 30, sp.hi + 30), y: sp.floor - rand(28, 100) }; }
          const dx = wp.x - p.x, dy = wp.y - p.y, d = Math.hypot(dx, dy) || 1, spd = 62;
          const k = 1 - Math.exp(-dt * 2.4);
          v.x = lerp(v.x, (dx / d) * spd, k); v.y = lerp(v.y, (dy / d) * spd, k);
        } else if (mode === 'flee') {
          const away = Math.sign(p.x - (this.x + 32)) || side;
          const k = 1 - Math.exp(-dt * 6);
          v.x = lerp(v.x, away * 95, k); v.y = lerp(v.y, -150, k);
          if (modeT > 0.7) { mode = 'wander'; wpAt = 0; }
        } else if (mode === 'land') {
          land = this.headTop;
          const dx = land.x - p.x, dy = land.y - 6 - p.y, d = Math.hypot(dx, dy);
          const spd = Math.min(70, d * 3), k = 1 - Math.exp(-dt * 5);
          v.x = lerp(v.x, d ? (dx / d) * spd : 0, k); v.y = lerp(v.y, d ? (dy / d) * spd : 0, k);
          if (d < 1.5) { v.x = 0; v.y = 0; p.x = land.x; p.y = land.y - 6; }
        } else if (mode === 'leave') {
          const k = 1 - Math.exp(-dt * 3);
          v.x = lerp(v.x, -side * 90, k); v.y = lerp(v.y, -110, k);
        }
        p.x += v.x * dt; p.y += v.y * dt;
        const bobY = mode === 'land' && Math.abs(v.x) + Math.abs(v.y) < 2 ? 0 : Math.sin(t * 11) * 1.6;
        bf.x = p.x; bf.y = p.y + bobY; bf.r = clamp(v.x * 0.18, -16, 16);
        bf.a = mode === 'leave' ? Math.max(0, bf.a - dt * 0.6) : 1;
        bf.draw();
      };
      this.track = () => bf;
      await this.wait(j, 1200); // watch it first
      this.bubble('say', '!');
      const tries = 2;
      for (let a = 0; a < tries; a++) {
        // Stalk: low and slow until it's close and low enough to reach.
        await this.chase(j, () => p.x, { max: 17, acc: 40, crouch: 1, timeout: 5, until: ({ dist }) => dist < 55 && p.y > span.floor - 85 });
        await this.faceToward(j, p.x);
        await this.wiggle(j, rand(600, 900));
        await this.faceToward(j, p.x + v.x * 0.42);
        const T = 0.42, pred = { x: p.x + v.x * T, y: p.y + v.y * T };
        const h = clamp(span.floor - pred.y - 24, 12, 44);
        const dodge = Math.random() < (a === tries - 1 ? 0.55 : 0.85);
        this.stats.leaps++;
        await this.hop(j, pred.x - 32 - this.facing * REACH, h, T, {
          reach: true,
          onTakeoff: () => { if (dodge) setTimeout(() => { if (mode === 'wander') { mode = 'flee'; modeT = 0; } }, 140); },
        });
        await this.faceToward(j, p.x);
        await this.frames(j, (dt, t) => { this.blend({ ha: -16, hy: -1 }, 1 - Math.exp(-dt * 10)); return t < 0.5; });
        this.bubble('say', '?');
        await this.wait(j, 500);
      }
      await this.sit(j);
      if (Math.random() < 0.45) {
        // It settles on the cat's head; the cat goes cross-eyed looking up at it, delighted.
        mode = 'land'; bf.el.classList.add('slow');
        await this.frames(j, (dt, t) => t < 3 && Math.hypot(p.x - this.headTop.x, p.y - (this.headTop.y - 6)) >= 2);
        await this.wait(j, 200);
        this.track = null; this.look(0, -1); this.flash('happy', 1800); this.bubble('heart', '♥');
        await this.wait(j, 1900);
        bf.el.classList.remove('slow'); mode = 'leave'; this.track = () => bf;
        await this.wait(j, 1500);
      } else {
        mode = 'leave';
        await this.wait(j, 900);
        this.tail.classList.remove('flick'); void this.tail.getBBox(); this.tail.classList.add('flick');
        await this.wait(j, 700);
      }
    }

    // Fish snack: drops in (gravity, a small bounce, it settles flat). The cat trots over, lowers
    // its head and eats it in three bites, then sits and licks its lips.
    async emote_snack(j) {
      const span = this.span(), fish = this.prop('fish', 18, 11);
      const side = Math.random() < 0.5 ? -1 : 1;
      const f = { x: clamp(this.x + 32 + side * rand(60, 95), span.lo + 6, span.hi - 6), y: span.floor - 170, vy: 0, spin: side * 380, eaten: 0 };
      this.ticker = (dt) => {
        const floorY = (this.surf ? this.surf.floor : span.floor) - 4;
        f.vy += 1600 * dt; f.y += f.vy * dt;
        if (f.y >= floorY) { f.y = floorY; f.vy = f.vy > 120 ? -f.vy * 0.3 : 0; f.spin *= 0.4; fish.r = lerp(fish.r, 0, 0.3); }
        else fish.r += f.spin * dt;
        fish.x = f.x; fish.y = f.y; fish.draw();
      };
      this.track = () => fish;
      await this.wait(j, 250);
      this.bubble('say', '!');
      await this.wait(j, 450);
      await this.chase(j, () => f.x, { max: 70, timeout: 5, until: ({ dist }) => dist < 1.5 });
      this.v = 0;
      await this.settle(j, 120);
      this.track = null;
      await this.frames(j, (dt, t) => { this.blend({ ha: 30, hx: 1, hy: 5, by: 1.5, lx: 0.4, ly: 1 }, 1 - Math.exp(-dt * 12)); return t < 0.3; });
      for (let i = 0; i < 3; i++) {
        await this.tween(j, 300, (k) => { this.rig.ha = 30 - 7 * Math.sin(Math.PI * k); });
        fish.s = [0.72, 0.42, 0][i]; fish.draw();
        this.bubble('crumb', '·');
        await this.wait(j, 160);
      }
      fish.a = 0; fish.draw();
      await this.sit(j);
      this.flash('lick', 1000); this.flash('happy', 1500);
      await this.wait(j, 600);
      this.bubble('heart', '♥');
      await this.wait(j, 700);
    }

    // ================================================== pick up and move anywhere
    // Grab the cat and it hangs by the scruff, swinging with how you move it. Let go near the
    // composer's top edge and it jumps/drops back home; anywhere else and it lands right there.
    bindDrag() {
      let sx = 0, sy = 0, moved = false;
      this.host.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault(); e.stopPropagation();
        sx = e.clientX; sy = e.clientY; moved = false;
        this.host.setPointerCapture(e.pointerId);
        this.pressing = true;
      });
      this.host.addEventListener('pointermove', (e) => {
        if (!this.pressing) return;
        if (!moved && Math.hypot(e.clientX - sx, e.clientY - sy) > 5) { moved = true; this.beginHold(e.clientX, e.clientY); }
        if (moved) { this.hold.px = e.clientX; this.hold.py = e.clientY; }
      });
      const end = (e) => {
        if (!this.pressing) return;
        this.pressing = false;
        if (moved) this.release(e.clientX, e.clientY);
        else this.togglePicker();
      };
      this.host.addEventListener('pointerup', end);
      this.host.addEventListener('pointercancel', end);
    }
    beginHold(px, py) {
      this.cancel(); this.clearProps(); this.closePicker();
      this.activity();
      if (this.state === 'sleep') this.wake();
      this.dragging = true;
      this.host.classList.add('held');
      if (!this.standing) { this.standing = true; this.host.classList.add('standing'); }
      this.rig = { ...restRig(), flip: this.facing, flipY: 1 };
      this.hold = { px, py, lx: px, vx: 0, swing: 0, sv: 0, t: performance.now(), k: 0 };
      const loop = (now) => {
        if (!this.dragging) return;
        const h = this.hold, dt = Math.min(0.05, (now - h.t) / 1000) || 0.016; h.t = now;
        const vx = (h.px - h.lx) / dt; h.lx = h.px;
        const ax = (vx - h.vx) / dt; h.vx = lerp(h.vx, vx, 0.5);
        // Pendulum: moving the hand sideways swings the body the other way, then it settles.
        h.sv += (-60 * h.swing - 7 * h.sv - clamp(ax, -6000, 6000) * 0.012 * this.facing) * dt;
        h.swing = clamp(h.swing + h.sv * dt, -48, 48);
        h.k = Math.min(1, h.k + dt / 0.18);
        this.applyHold(h.k);
        const sxL = this.facing > 0 ? SCRUFF[0] : 64 - SCRUFF[0];
        this.x = h.px - sxL; this.air = 0; this.floor = h.py - SCRUFF[1] + F;
        this.render();
        this.holdRaf = requestAnimationFrame(loop);
      };
      this.holdRaf = requestAnimationFrame(loop);
    }
    applyHold(k) {
      const r = this.rig, h = this.hold, pitch = (-74 + h.swing) * easeIO(k);
      r.px = SCRUFF[0]; r.py = SCRUFF[1]; r.by = 0; r.pitch = pitch; r.air = true;
      const dangle = -h.swing * 0.5 + Math.sin(performance.now() / 170) * 3; // limp legs sway a little
      r.legs = [0, 1, 2, 3].map((i) => ({ a: (pitch - dangle) * (i % 2 ? 0.92 : 1), lift: 0, s: 1 }));
      r.ha = 36 * k; r.ta = (-100 + h.swing * 0.6) * k; r.flex = 1 + 0.05 * k;
    }
    release(px, py) {
      cancelAnimationFrame(this.holdRaf);
      const land = this.world.drop(px, py);
      this.dragging = false;
      this.host.classList.remove('held');
      this.refPrev = null;
      this.do('drop', async (j) => {
        const x0 = this.x, x1 = land.x != null ? land.x : this.x;
        const paw0 = this.floor;           // paw line while hanging
        this.floor = land.floor;
        this.refPrev = this.world.surface(x1).ref;
        const air0 = land.floor - paw0;   // >0: above the floor (falls); <0: below it (jumps up)
        const pitch0 = this.rig.pitch, swing0 = this.hold.swing;
        // Righting reflex while airborne: body levels out, legs reach down.
        const dur = air0 > 0 ? Math.max(0.18, Math.sqrt((2 * air0) / 1800)) : 0.34;
        const apex = air0 > 0 ? 0 : Math.max(18, -air0 * 0.25);
        this.rig.air = true;
        await this.tween(j, dur * 1000, (k) => {
          this.x = lerp(x0, x1, easeIO(k));
          this.air = air0 > 0 ? air0 * (1 - k * k) : lerp(air0, 0, k) + 4 * apex * k * (1 - k);
          const lv = easeOut(Math.min(1, k * 1.8));
          this.rig.pitch = lerp(pitch0, 6, lv); this.rig.px = lerp(SCRUFF[0], 31, lv); this.rig.py = lerp(SCRUFF[1], 40, lv);
          this.rig.ha = lerp(36, -4, lv); this.rig.ta = lerp(-100 + swing0 * 0.6, -20, lv);
          this.rig.legs = [0, 1, 2, 3].map((i) => ({ a: lerp(this.rig.legs[i].a, i % 2 ? 8 : -4, lv), lift: 0, s: 1.02 }));
        });
        this.air = 0; this.rig.air = false; this.rig.legs.forEach((l) => { l.s = null; }); this.rig.flex = 1;
        await this.frames(j, (dt, t) => { const k = Math.min(1, t / 0.18); this.rig.by = 4 * Math.sin(Math.PI * k); this.blend({ pitch: 0, ha: 0, ta: 0, legs: restRig().legs }, 1 - Math.exp(-dt * 18)); return k < 1; });
        this.bubble('say', air0 > 60 ? '!' : '♪');
        await this.wait(j, 200);
        await this.sit(j);
      });
    }
  }

  return { SootCat };
})();

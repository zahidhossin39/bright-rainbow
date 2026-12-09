// Bright Rainbow: two ink-brush koi (one solid, one outlined: yin and yang) swimming behind the
// main panel. Drawn procedurally on one canvas, so they can bend and swim: each fish is a chain of
// joints that follows its head, with a travelling wave on top that grows toward the tail.
// Weight rules: 30 fps cap, only the area around each fish is cleared and redrawn, and the loop
// stops completely while the window is hidden, unfocused, or the setting is off.
const KoiPond = (() => {
  const TAU = Math.PI * 2;
  const BODY = 16;            // body segments: joints 0 (nose) .. 16 (tail root)
  const TAIL = 7;             // extra joints that carry the tail fin
  const JOINTS = BODY + TAIL + 1;
  const FRAME_MS = 1000 / 30;
  const INK = { dark: '#ece8df', light: '#17171b' };
  const OPACITY = { dark: [0.5, 0.3], light: [0.6, 0.38] }; // [home, conversation]

  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = BR.clamp;
  const angDiff = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
  const rng = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

  // Half-width of the body from nose (0) to tail root (1), as a fraction of the widest point.
  const PROFILE = [[0, 0.5], [0.08, 0.8], [0.22, 1], [0.45, 0.9], [0.7, 0.56], [0.88, 0.3], [1, 0.17]];
  function widthAt(t) {
    for (let i = 1; i < PROFILE.length; i++) {
      const [t1, w1] = PROFILE[i];
      if (t <= t1) { const [t0, w0] = PROFILE[i - 1]; const k = (1 - Math.cos(((t - t0) / (t1 - t0)) * Math.PI)) / 2; return lerp(w0, w1, k); }
    }
    return PROFILE[PROFILE.length - 1][1];
  }

  class Koi {
    constructor(kind, seed) {
      this.kind = kind;                       // 'ink' = solid fish, 'paper' = outlined fish
      const r = rng(seed);
      this.jit = Array.from({ length: 64 }, r); // fixed per-fish brush variation, so strokes don't flicker
      this.h = r() * TAU; this.turn = 0; this.v = 0; this.burst = 0; this.phase = r() * TAU;
      this.pts = null; this.target = null; this.until = 0; this.box = null;
    }
    place(x, y, L) {
      const seg = L / BODY;
      this.x = x; this.y = y;
      this.pts = Array.from({ length: JOINTS }, (_, i) => ({ x: x - Math.cos(this.h) * seg * i, y: y - Math.sin(this.h) * seg * i }));
    }

    step(dt, pond, other) {
      const L = pond.L, seg = L / BODY;
      let desired, maxTurn = 0.9, cruise = pond.speed * (0.78 + 0.3 * Math.sin(pond.t * 0.33 + this.jit[0] * TAU));
      const c = pond.circle;
      if (c) {
        // Yin-yang: both fish orbit one point, half a turn apart.
        const a = Math.atan2(this.y - c.y, this.x - c.x), d = Math.hypot(this.x - c.x, this.y - c.y);
        desired = a + c.dir * (Math.PI / 2 + clamp((d - c.r) / c.r, -1, 1) * 0.85);
        maxTurn = 2.4;
        const ao = Math.atan2(other.y - c.y, other.x - c.x);
        cruise = pond.speed * (1 + 0.35 * clamp(angDiff(ao + Math.PI, a) * c.dir, -1, 1));
      } else {
        if (!this.target || pond.t > this.until || Math.hypot(this.target.x - this.x, this.target.y - this.y) < L * 0.6) {
          // Mostly wander inside the view; sometimes head off an edge and come back.
          const out = this.jit[(pond.t * 7 | 0) % 64] < 0.25 ? 0.22 : -0.08;
          this.target = { x: lerp(-out, 1 + out, Math.random()) * pond.w, y: lerp(-out, 1 + out, Math.random()) * pond.h };
          this.until = pond.t + 14 + Math.random() * 14;
        }
        desired = Math.atan2(this.target.y - this.y, this.target.x - this.x) + Math.sin(pond.t * 0.6 + this.jit[1] * TAU) * 0.35;
      }
      // Shy of a moving pointer: turn away and dart.
      const p = pond.ptr;
      if (p && Math.hypot(p.x - this.x, p.y - this.y) < L * 0.75) {
        desired = Math.atan2(this.y - p.y, this.x - p.x);
        this.burst = Math.max(this.burst, 1);
        this.target = null;
      }
      maxTurn *= 1 + this.burst * 1.6;
      this.turn = lerp(this.turn, clamp(angDiff(desired, this.h) * 1.6, -maxTurn, maxTurn), Math.min(1, dt * 2.6));
      this.h += this.turn * dt;
      this.burst = Math.max(0, this.burst - dt * 0.8);
      this.v = lerp(this.v, cruise * (1 + 2.4 * this.burst), Math.min(1, dt * 2.2));
      this.x += Math.cos(this.h) * this.v * dt;
      this.y += Math.sin(this.h) * this.v * dt;
      this.phase += dt * (2.1 + (this.v / L) * 10);
      this.swim = clamp(0.55 + this.v / (pond.speed * 2), 0.6, 1.5);
      // Follow-the-leader chain: every joint is dragged behind the one in front.
      const pts = this.pts;
      pts[0].x = this.x; pts[0].y = this.y;
      for (let i = 1; i < JOINTS; i++) {
        const a = pts[i - 1], b = pts[i], d = Math.hypot(b.x - a.x, b.y - a.y) || 1, s = (i > BODY ? seg * 0.82 : seg) / d;
        b.x = a.x + (b.x - a.x) * s; b.y = a.y + (b.y - a.y) * s;
      }
    }

    // Centre line with the swimming wave applied, plus forward vectors and left normals.
    frame(L) {
      const pts = this.pts, C = [], F = [], N = [];
      for (let i = 0; i < JOINTS; i++) {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(JOINTS - 1, i + 1)];
        const d = Math.hypot(a.x - b.x, a.y - b.y) || 1, nx = -(a.y - b.y) / d, ny = (a.x - b.x) / d;
        const t = i / (JOINTS - 1);
        const amp = L * (0.01 + 0.085 * Math.pow(t, 1.7)) * this.swim;
        const off = amp * Math.sin(this.phase - i * 0.42);
        C.push({ x: pts[i].x + nx * off, y: pts[i].y + ny * off });
      }
      for (let i = 0; i < JOINTS; i++) {
        const a = C[Math.max(0, i - 1)], b = C[Math.min(JOINTS - 1, i + 1)];
        const d = Math.hypot(a.x - b.x, a.y - b.y) || 1, fx = (a.x - b.x) / d, fy = (a.y - b.y) / d;
        F.push({ x: fx, y: fy }); N.push({ x: -fy, y: fx });
      }
      return { C, F, N };
    }

    draw(g, L, ink, paper) {
      const { C, F, N } = this.frame(L);
      const solid = this.kind === 'ink', jit = this.jit, W = L * 0.125, u = L / 130;
      const at = (i, side, k) => ({ x: C[i].x + N[i].x * side * k, y: C[i].y + N[i].y * side * k });
      const poly = (pts) => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); };
      const fin = (pts, rays, root) => {
        g.globalAlpha = solid ? 0.82 : 0.13; g.fillStyle = ink; poly(pts); g.fill();
        if (solid) return;
        g.globalAlpha = 0.9; g.lineWidth = 1.05 * u; g.strokeStyle = ink; g.lineJoin = 'miter'; g.stroke();
        g.globalAlpha = 0.45; g.lineWidth = 0.6 * u; g.beginPath();
        for (const r of rays) { g.moveTo(root.x, root.y); g.lineTo(r.x, r.y); }
        g.stroke();
      };
      // A fan of brush spikes: tips with valleys between them, like a dry brush dragged outward.
      const fan = (root, i, side, lean, spread, len, n, j0) => {
        const back = { x: -F[i].x, y: -F[i].y }, out = { x: N[i].x * side, y: N[i].y * side };
        const dir = (th) => ({ x: back.x * Math.cos(th) + out.x * Math.sin(th), y: back.y * Math.cos(th) + out.y * Math.sin(th) });
        const pts = [{ x: root.x + F[i].x * len * 0.16, y: root.y + F[i].y * len * 0.16 }], tips = [];
        for (let k = 0; k < n; k++) {
          const th = lean + spread * (k / (n - 1) - 0.5), d = dir(th), l = len * (0.55 + 0.45 * jit[j0 + k]) * (0.72 + 0.28 * Math.sin((k / (n - 1)) * Math.PI));
          const tip = { x: root.x + d.x * l, y: root.y + d.y * l };
          tips.push(tip); pts.push(tip);
          if (k < n - 1) { const dv = dir(th + spread / (n - 1) / 2), lv = l * (0.5 + 0.2 * jit[j0 + k + 8]); pts.push({ x: root.x + dv.x * lv, y: root.y + dv.y * lv }); }
        }
        pts.push({ x: root.x + back.x * len * 0.2, y: root.y + back.y * len * 0.2 });
        if (!solid) { fin(pts, tips, root); return; }
        // Solid fish: each ray is its own tapered streak; they overlap at the root and split into flames.
        g.globalAlpha = 0.88; g.fillStyle = ink; g.beginPath();
        const a0 = { x: root.x + F[i].x * len * 0.2, y: root.y + F[i].y * len * 0.2 }, a1 = { x: root.x + back.x * len * 0.24, y: root.y + back.y * len * 0.24 };
        tips.forEach((tip, k) => {
          const f0 = k / n, f1 = (k + 1) / n;
          g.moveTo(lerp(a0.x, a1.x, f0), lerp(a0.y, a1.y, f0)); g.lineTo(tip.x, tip.y); g.lineTo(lerp(a0.x, a1.x, f1), lerp(a0.y, a1.y, f1));
        });
        g.fill();
      };
      // A long flyaway stroke that tapers to a point.
      const flick = (i, side, lean, len, j) => {
        const back = { x: -F[i].x, y: -F[i].y }, out = { x: N[i].x * side, y: N[i].y * side };
        const th = lean + (jit[j] - 0.5) * 0.3, dx = back.x * Math.cos(th) + out.x * Math.sin(th), dy = back.y * Math.cos(th) + out.y * Math.sin(th);
        const r = at(i, side, W * widthAt(Math.min(1, i / BODY)) * 0.9), w = 0.9 * u;
        g.globalAlpha = 0.85; g.fillStyle = ink;
        poly([{ x: r.x - dy * w, y: r.y + dx * w }, { x: r.x + dx * len, y: r.y + dy * len }, { x: r.x + dy * w, y: r.y - dx * w }]);
        g.fill();
      };

      // ---- tail fin: rays fan out along the trailing joints, outer rays longest (forked tail)
      {
        const K = 4, M = TAIL, spread = L * 0.25;
        const ray = (k, m) => {
          const i0 = Math.min(JOINTS - 2, BODY + Math.floor(m)), f = m - Math.floor(m), i1 = Math.min(JOINTS - 1, i0 + 1);
          const s = (k / K) * spread * Math.pow(m / M, 0.85);
          return { x: lerp(C[i0].x + N[i0].x * s, C[i1].x + N[i1].x * s, f), y: lerp(C[i0].y + N[i0].y * s, C[i1].y + N[i1].y * s, f) };
        };
        const reach = (k) => M * (0.58 + 0.42 * Math.abs(k) / K) * (0.86 + 0.14 * jit[20 + k + K]);
        const pts = [at(BODY, 1, W * 0.2)], tips = [];
        for (let m = 1; m < reach(K); m++) pts.push(ray(K, m));
        for (let k = K; k >= -K; k--) {
          const tip = ray(k, reach(k)); tips.push(tip); pts.push(tip);
          if (k > -K) pts.push(ray(k - 0.5, Math.min(reach(k), reach(k - 1)) * (0.56 + 0.18 * jit[30 + k + K])));
        }
        for (let m = Math.floor(reach(-K)); m >= 1; m--) pts.push(ray(-K, m));
        pts.push(at(BODY, -1, W * 0.2));
        if (!solid) fin(pts, tips, C[BODY]);
        else {
          // Solid fish: every ray is a ribbon as wide as the tail root that tapers to a point.
          const KS = 5, span = (k, m, e) => {
            const i0 = Math.min(JOINTS - 2, BODY + Math.floor(m)), f = m - Math.floor(m), i1 = i0 + 1;
            const sv = (k / KS) * spread * Math.pow(m / M, 0.85) + e;
            return { x: lerp(C[i0].x + N[i0].x * sv, C[i1].x + N[i1].x * sv, f), y: lerp(C[i0].y + N[i0].y * sv, C[i1].y + N[i1].y * sv, f) };
          };
          g.globalAlpha = 0.9; g.fillStyle = ink; g.beginPath();
          for (let k = -KS; k <= KS; k++) {
            const r = M * (0.5 + 0.5 * Math.abs(k) / KS) * (0.8 + 0.2 * jit[20 + k + KS]) - 0.01, bw = W * 0.2, steps = Math.ceil(r);
            for (let q = 0; q <= steps; q++) { const m = Math.min(r, q), pt = span(k, m, bw * (1 - m / r)); if (q) g.lineTo(pt.x, pt.y); else g.moveTo(pt.x, pt.y); }
            for (let q = steps - 1; q >= 0; q--) { const m = Math.min(r, q), pt = span(k, m, -bw * (1 - m / r)); g.lineTo(pt.x, pt.y); }
            g.closePath();
          }
          g.fill();
        }
      }
      // ---- paired fins (drawn under the body) and flyaway strokes
      const flap = Math.sin(this.phase * 0.5) * 0.16;
      for (const side of [1, -1]) {
        const j = side > 0 ? 0 : 8;
        fan(at(9, side, W * widthAt(9 / BODY) * 0.7), 9, side, 0.5, 0.75, L * (solid ? 0.2 : 0.17), 5, 36 + j);
        fan(at(4, side, W * widthAt(4 / BODY) * 0.78), 4, side, 0.9 + flap * side, 1.0, L * (solid ? 0.36 : 0.31), 7, 2 + j);
        flick(5, side, 0.55, L * (0.2 + 0.14 * jit[52 + j]), 50 + j);
        flick(11, side, 0.35, L * (0.13 + 0.1 * jit[54 + j]), 53 + j);
      }
      flick(13, jit[60] > 0.5 ? 1 : -1, 0.2, L * 0.2, 61);

      // ---- body
      const body = new Path2D();
      const side = (s) => { const o = []; for (let i = 0; i <= BODY; i++) o.push(at(i, s, W * widthAt(i / BODY))); return o; };
      const Lp = side(1), Rp = side(-1), nose = L * 0.085;
      body.moveTo(Rp[0].x, Rp[0].y);
      body.bezierCurveTo(Rp[0].x + F[0].x * nose, Rp[0].y + F[0].y * nose, Lp[0].x + F[0].x * nose, Lp[0].y + F[0].y * nose, Lp[0].x, Lp[0].y);
      for (let i = 1; i < BODY; i++) body.quadraticCurveTo(Lp[i].x, Lp[i].y, (Lp[i].x + Lp[i + 1].x) / 2, (Lp[i].y + Lp[i + 1].y) / 2);
      body.lineTo(Lp[BODY].x, Lp[BODY].y); body.lineTo(Rp[BODY].x, Rp[BODY].y);
      for (let i = BODY - 1; i > 0; i--) body.quadraticCurveTo(Rp[i].x, Rp[i].y, (Rp[i].x + Rp[i - 1].x) / 2, (Rp[i].y + Rp[i - 1].y) / 2);
      body.closePath();
      // Paper underlay so one fish passing over the other hides it, instead of showing through.
      g.globalAlpha = 1; g.fillStyle = paper; g.fill(body);
      g.fillStyle = ink; g.strokeStyle = ink;
      if (solid) { g.globalAlpha = 0.94; g.fill(body); g.lineWidth = 0.9 * u; g.lineJoin = 'round'; g.stroke(body); }
      else { g.globalAlpha = 0.07; g.fill(body); g.globalAlpha = 0.95; g.lineWidth = 1.5 * u; g.lineJoin = 'round'; g.stroke(body); }

      g.save(); g.clip(body);
      const line = (i0, i1, sd, k, width, alpha, color) => {
        g.globalAlpha = alpha; g.strokeStyle = color; g.lineWidth = width; g.lineCap = 'round'; g.beginPath();
        for (let i = i0; i <= i1; i++) { const p = at(i, sd, W * widthAt(i / BODY) * k); if (i === i0) g.moveTo(p.x, p.y); else g.lineTo(p.x, p.y); }
        g.stroke();
      };
      if (solid) line(4, 12, 1, 0.42, W * 0.3, 0.16, paper);         // sheen down one flank
      else line(2, 14, -1, 0.62, W * 0.55, 0.2, ink);                // ink wash down the other
      line(3, 14, 1, 0, 1.1 * u, solid ? 0.3 : 0.5, solid ? paper : ink);   // dorsal ridge down the spine
      // scales: a diamond net across the back half
      g.globalAlpha = solid ? 0.32 : 0.55; g.strokeStyle = solid ? paper : ink; g.lineWidth = 0.7 * u; g.beginPath();
      for (let i = 6; i <= 12; i++) {
        const a = at(i, 1, W * widthAt(i / BODY) * 0.86), b = at(i + 2, -1, W * widthAt((i + 2) / BODY) * 0.86);
        const c = at(i, -1, W * widthAt(i / BODY) * 0.86), d = at(i + 2, 1, W * widthAt((i + 2) / BODY) * 0.86);
        g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.moveTo(c.x, c.y); g.lineTo(d.x, d.y);
      }
      g.stroke();
      // the yin-yang dot: paper on the ink fish, ink on the paper fish
      {
        const p = at(2, jit[62] > 0.5 ? 1 : -1, W * 0.12), ang = Math.atan2(F[2].y, F[2].x);
        g.globalAlpha = solid ? 0.95 : 0.9; g.fillStyle = solid ? paper : ink;
        g.beginPath(); g.ellipse(p.x, p.y, W * 0.5, W * 0.36, ang, 0, TAU); g.fill();
        const q = at(3, jit[62] > 0.5 ? -1 : 1, W * 0.16);
        g.beginPath(); g.ellipse(q.x, q.y, W * 0.3, W * 0.2, ang + 0.5, 0, TAU); g.fill();
      }
      g.restore();

      // ---- barbels and ink flecks
      g.globalAlpha = 0.8; g.strokeStyle = ink; g.lineWidth = 0.9 * u; g.lineCap = 'round'; g.beginPath();
      for (const s of [1, -1]) {
        const a = { x: C[0].x + F[0].x * nose * 0.55 + N[0].x * s * W * 0.32, y: C[0].y + F[0].y * nose * 0.55 + N[0].y * s * W * 0.32 };
        g.moveTo(a.x, a.y);
        g.quadraticCurveTo(a.x + F[0].x * L * 0.03 + N[0].x * s * L * 0.035, a.y + F[0].y * L * 0.03 + N[0].y * s * L * 0.035, a.x - F[0].x * L * 0.02 + N[0].x * s * L * 0.075, a.y - F[0].y * L * 0.02 + N[0].y * s * L * 0.075);
      }
      g.stroke();
      g.globalAlpha = 0.85; g.fillStyle = ink;
      for (let k = 0; k < 4; k++) {
        const i = 1 + Math.floor(jit[44 + k] * 13), p = at(i, k % 2 ? 1 : -1, W * (1.25 + jit[48 + k] * 0.7));
        g.beginPath(); g.arc(p.x, p.y, (0.7 + jit[40 + k] * 1.3) * u, 0, TAU); g.fill();
      }
      g.globalAlpha = 1;
    }

    bounds(L) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of this.pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
      const m = L * 0.5;
      return { x: x0 - m, y: y0 - m, w: x1 - x0 + 2 * m, h: y1 - y0 + 2 * m };
    }
  }

  // ---------- pond: canvas, sizing, the loop ----------
  let pond = null;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // The main panel is the first big ancestor of the composer that paints a background.
  function findPanel() {
    const footer = [...document.querySelectorAll('.agy-composer-footer')].find((f) => f.offsetParent !== null);
    for (let n = footer && footer.parentElement; n && n !== document.body; n = n.parentElement) {
      const r = n.getBoundingClientRect();
      if (r.height < innerHeight * 0.6 || r.width < innerWidth * 0.4) continue;
      const bg = getComputedStyle(n).backgroundColor;
      if (bg && bg !== 'transparent' && !/,\s*0\)$/.test(bg)) return n;
    }
    return null;
  }

  function create(panel) {
    const canvas = BR.el('canvas', { 'data-bright-rainbow': 'koi', 'aria-hidden': 'true' });
    Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', zIndex: '-1', pointerEvents: 'none', transition: 'opacity .8s ease' });
    // z-index -1 inside an isolated panel = above the panel's own background, below everything in it.
    const prevIso = panel.style.isolation;
    panel.style.isolation = 'isolate';
    panel.append(canvas);
    const g = canvas.getContext('2d');
    const p = { panel, canvas, g, w: 0, h: 0, L: 120, speed: 34, t: 0, dpr: 1, fish: [new Koi('ink', 7), new Koi('paper', 23)], circle: null, nextCircle: 16 + Math.random() * 12, ptr: null, raf: 0, last: 0, frames: 0, ink: '#fff', paper: '#000', rect: null };

    const paint = () => {
      const { g: c, dpr } = p;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      for (const f of p.fish) if (f.box) c.clearRect(f.box.x, f.box.y, f.box.w, f.box.h);
      for (const f of p.fish) { f.draw(c, p.L, p.ink, p.paper); f.box = f.bounds(p.L); }
      p.frames++;
    };
    const tick = (dt) => {
      p.t += dt;
      const [a, b] = p.fish, inView = (f) => f.x > 0 && f.x < p.w && f.y > 0 && f.y < p.h;
      if (p.circle && p.t > p.circle.until) { p.circle = null; p.nextCircle = p.t + 40 + Math.random() * 35; a.target = b.target = null; }
      if (!p.circle && p.t > p.nextCircle) {
        if (inView(a) && inView(b)) p.circle = { x: clamp((a.x + b.x) / 2, p.L, p.w - p.L), y: clamp((a.y + b.y) / 2, p.L, p.h - p.L), r: p.L * 0.38, dir: Math.random() < 0.5 ? 1 : -1, until: p.t + 11 };
        else p.nextCircle = p.t + 6;
      }
      const k = BR.settings.calm ? 0.6 : 1;
      a.step(dt * k, p, b); b.step(dt * k, p, a);
    };
    const size = () => {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      p.rect = canvas.getBoundingClientRect();
      p.dpr = Math.min(devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(w * p.dpr); canvas.height = Math.round(h * p.dpr);
      const first = !p.w;
      p.w = w; p.h = h; p.L = clamp(Math.min(w, h) * 0.25, 90, 190); p.speed = p.L * 0.27;
      if (first) { p.fish[0].place(w * 0.68, h * 0.3, p.L); p.fish[1].place(w * 0.3, h * 0.66, p.L); }
      else for (const f of p.fish) { f.x = clamp(f.x, -p.L, w + p.L); f.y = clamp(f.y, -p.L, h + p.L); f.target = null; }
      for (const f of p.fish) f.box = null;
      look();
      if (reduced() && first) tick(0.016);
      paint();
    };
    const look = () => {
      const theme = BR.theme();
      p.ink = INK[theme];
      p.paper = getComputedStyle(panel).backgroundColor;
      const home = !!panel.querySelector('[data-testid="home-greeting"]');
      canvas.style.opacity = String(OPACITY[theme][home ? 0 : 1]);
    };
    const awake = () => BR.alive && BR.settings.koi && !document.hidden && document.hasFocus() && canvas.isConnected && !reduced();
    const frame = (now) => {
      p.raf = 0;
      if (!awake()) return;
      p.raf = requestAnimationFrame(frame);
      if (now - p.last < FRAME_MS - 3) return;
      const dt = Math.min(0.05, (now - p.last) / 1000);
      p.last = now;
      if (p.ptr && now - p.ptr.at > 1200) p.ptr = null;
      tick(dt); paint();
    };
    p.sync = () => { if (awake() && !p.raf) { p.last = performance.now(); p.raf = requestAnimationFrame(frame); } };
    p.look = () => { look(); for (const f of p.fish) f.box = null; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); paint(); };
    p.tick = (dt) => { tick(dt); paint(); };
    p.onMove = (e) => { if (!p.rect) return; p.ptr = { x: e.clientX - p.rect.left, y: e.clientY - p.rect.top, at: performance.now() }; };
    const ro = new ResizeObserver(size);
    ro.observe(canvas);
    p.destroy = () => { cancelAnimationFrame(p.raf); p.raf = 0; ro.disconnect(); canvas.remove(); panel.style.isolation = prevIso; };
    size();
    p.sync();
    return p;
  }

  function ensure() {
    if (!BR.settings.koi) { teardown(); return; }
    const panel = findPanel();
    if (pond && (!pond.canvas.isConnected || (panel && panel !== pond.panel))) teardown();
    if (!pond && panel) { pond = create(panel); BR.debug.koi = pond; }
    if (pond) { pondLook(); pond.sync(); }
  }
  // Cheap restyle only when theme, background or screen changed.
  let lookKey = '';
  function pondLook() {
    const key = BR.theme() + getComputedStyle(pond.panel).backgroundColor + !!pond.panel.querySelector('[data-testid="home-greeting"]');
    if (key !== lookKey) { lookKey = key; pond.look(); }
  }
  function teardown() { if (pond) { pond.destroy(); pond = null; BR.debug.koi = undefined; lookKey = ''; } }

  BR.listen(document, 'visibilitychange', () => pond && pond.sync());
  BR.listen(window, 'focus', () => pond && pond.sync());
  BR.listen(document, 'pointermove', (e) => pond && pond.raf && pond.onMove(e), { passive: true });
  BR.onSetting((k) => { if (k === 'koi') ensure(); });
  BR.onCleanup(teardown);

  return {
    ensure,
    state: () => (pond ? { mounted: pond.canvas.isConnected, running: !!pond.raf, frames: pond.frames, size: [pond.w, pond.h], length: Math.round(pond.L), circling: !!pond.circle, fish: pond.fish.map((f) => [Math.round(f.x), Math.round(f.y)]) } : { mounted: false }),
  };
})();

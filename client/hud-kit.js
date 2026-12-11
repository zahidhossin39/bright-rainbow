// Bright Rainbow HUD: context-window gauge + usage-limit cells/tanks.
// DOM + SVG + CSS transitions. Nothing animates at idle; the liquid waves and the live countdown
// only run while their card is open.
const HudKit = (() => {
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const sv = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  // 1,000,000 -> "1M", 512,000 -> "512K", 1,048,576 -> "1M", 2,500,000 -> "2.5M"
  const fmtTok = (n) => n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(Math.round(n));
  const fmtFull = (n) => Math.round(n).toLocaleString('en-US');
  const fmtAgo = (ms) => { const m = Math.round(ms / 60e3); return m < 1 ? 'just now' : m < 60 ? m + 'm ago' : m < 1440 ? Math.round(m / 60) + 'h ago' : Math.round(m / 1440) + 'd ago'; };

  function ramp(stops, f) {
    f = clamp(f, 0, 1);
    for (let i = 1; i < stops.length; i++) {
      if (f <= stops[i][0]) {
        const [f0, c0] = stops[i - 1], [f1, c1] = stops[i], t = (f - f0) / (f1 - f0 || 1);
        return `rgb(${c0.map((v, k) => Math.round(lerp(v, c1[k], t))).join(',')})`;
      }
    }
    return `rgb(${stops[stops.length - 1][1].join(',')})`;
  }
  // context: calm teal while there's room, heats up as it fills
  const ctxColor = (f) => ramp([[0, [95, 212, 196]], [0.55, [140, 210, 150]], [0.75, [255, 195, 90]], [0.9, [255, 120, 70]], [1, [255, 70, 80]]], f);
  // quota (fraction LEFT): red when nearly empty, green when plenty
  const quotaColor = (f) => ramp([[0, [255, 92, 92]], [0.2, [255, 150, 90]], [0.45, [240, 198, 116]], [0.7, [122, 209, 160]], [1, [110, 214, 170]]], f);

  function tween(obj, key, to, ms, onStep) {
    cancelAnimationFrame(obj['_t' + key]);
    const from = obj[key], t0 = performance.now();
    const tick = (now) => {
      const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3);
      obj[key] = from + (to - from) * e; onStep(obj[key]);
      if (k < 1) obj['_t' + key] = requestAnimationFrame(tick);
    };
    obj['_t' + key] = requestAnimationFrame(tick);
  }
  const restartClass = (node, cls) => { node.classList.remove(cls); void node.offsetWidth; node.classList.add(cls); };

  // =========================================================== context window
  class ContextGauge {
    constructor(chipHost, card) {
      this.card = card;
      this.used = 0; this.limit = 0; this.model = ''; this.shown = 0; this.parts = null;
      const L = this.L = 2 * Math.PI * 7.5;
      this.btn = el('button', 'ctx-gauge');
      this.btn.title = 'Context window';
      const svg = sv('svg', { viewBox: '0 0 20 20' });
      svg.append(sv('circle', { cx: 10, cy: 10, r: 7.5, fill: 'none', stroke: '#2b2b30', 'stroke-width': 2.6 }));
      this.arc = sv('circle', { class: 'arc', cx: 10, cy: 10, r: 7.5, fill: 'none', 'stroke-width': 2.6, 'stroke-linecap': 'round', 'stroke-dasharray': `${L} ${L}`, 'stroke-dashoffset': L, transform: 'rotate(-90 10 10)' });
      svg.append(this.arc);
      this.num = el('span', 'num', '0');
      this.of = el('span', 'of', '/ —');
      this.btn.append(svg, this.num, this.of);
      chipHost.replaceWith(this.btn);
      this.btn.addEventListener('click', (e) => { e.stopPropagation(); this.toggle(); });
    }
    // `limit` is Antigravity's working limit for this conversation (contextWindowUsage.maxContextTokens);
    // `parts` is the optional breakdown; `info.compacted` mirrors Antigravity's own indicator.
    set(used, limit, model, parts, info) {
      this.info = info || {};
      const limitChanged = this.limit && limit !== this.limit;
      const wasHot = this.used / (this.limit || 1) >= 0.8;
      this.used = used; this.limit = limit; this.model = model; this.parts = parts || null;
      const f = clamp(used / limit, 0, 1), col = ctxColor(f);
      this.arc.style.stroke = col;
      this.arc.style.strokeDashoffset = this.L * (1 - f);
      tween(this, 'shown', used, 600, (v) => { this.num.textContent = fmtTok(v); });
      this.of.textContent = '/ ' + fmtTok(limit);
      if (limitChanged) restartClass(this.of, 'bump');
      if (f >= 0.8 && !wasHot) restartClass(this.btn, 'hot');
      this.btn.title = `Context: ${fmtFull(used)} of ${fmtFull(limit)} tokens (${Math.round(f * 100)}%), compacts at ${fmtTok(limit)}`
        + (this.info.modelMax ? `, model max ${fmtTok(this.info.modelMax)}` : '') + (this.info.compacted ? ', compacted since the last response' : '');
      if (!this.card.hidden) this.render(false);
    }
    toggle(force) {
      const open = force ?? this.card.hidden;
      this.card.hidden = !open;
      if (open) this.render(true);
    }
    render(fresh) {
      const f = clamp(this.used / this.limit, 0, 1);
      if (fresh || !this.big) {
        this.card.replaceChildren();
        const hdr = el('div', 'card-hdr');
        hdr.append(el('b', null, 'Context window'), el('span', null, this.model));
        // semicircle gauge
        const svg = sv('svg', { class: 'big', viewBox: '0 0 220 128' });
        const defs = sv('defs'), grad = sv('linearGradient', { id: 'ctxg', x1: 0, y1: 0, x2: 1, y2: 0 });
        [[0, '#5fd4c4'], [0.55, '#8cd296'], [0.75, '#ffc35a'], [0.9, '#ff7846'], [1, '#ff4650']].forEach(([o, c]) => grad.append(sv('stop', { offset: o, 'stop-color': c })));
        defs.append(grad); svg.append(defs);
        const d = 'M20 112 A90 90 0 0 1 200 112';
        this.arcLen = Math.PI * 90;
        svg.append(sv('path', { d, fill: 'none', stroke: '#232327', 'stroke-width': 12, 'stroke-linecap': 'round' }));
        this.bigVal = sv('path', { class: 'val', d, fill: 'none', stroke: 'url(#ctxg)', 'stroke-width': 12, 'stroke-linecap': 'round', 'stroke-dasharray': `${this.arcLen} ${this.arcLen}`, 'stroke-dashoffset': this.arcLen });
        svg.append(this.bigVal);
        for (const t of [0.25, 0.5, 0.75]) {
          const a = Math.PI - Math.PI * t, c = Math.cos(a), s = Math.sin(a);
          svg.append(sv('line', { x1: 110 + 100 * c, y1: 112 - 100 * s, x2: 110 + 106 * c, y2: 112 - 106 * s, stroke: '#3a3a40', 'stroke-width': 1.5 }));
        }
        this.knob = sv('circle', { r: 5.5, fill: '#fff', stroke: '#5fd4c4', 'stroke-width': 3, cx: 20, cy: 112 });
        svg.append(this.knob);
        this.center = sv('text', { class: 'center', x: 110, y: 96, 'text-anchor': 'middle' });
        this.sub = sv('text', { class: 'sub', x: 110, y: 116, 'text-anchor': 'middle' });
        svg.append(this.center, this.sub);
        this.big = svg;
        this.stack = el('div', 'stack');
        this.legend = el('div', 'legend');
        this.facts = el('div', 'facts');
        this.foot = el('div', 'card-foot');
        this.card.append(hdr, svg, this.facts, this.stack, this.legend, this.foot);
        this.knobF = 0; this.shownPct = 0;
      } else {
        this.card.querySelector('.card-hdr span').textContent = this.model;
      }
      requestAnimationFrame(() => { this.bigVal.style.strokeDashoffset = this.arcLen * (1 - f); });
      tween(this, 'knobF', f, 900, (v) => {
        const a = Math.PI - Math.PI * v;
        this.knob.setAttribute('cx', 110 + 90 * Math.cos(a)); this.knob.setAttribute('cy', 112 - 90 * Math.sin(a));
        this.knob.setAttribute('stroke', ctxColor(v));
      });
      tween(this, 'shownPct', f * 100, 900, (v) => { this.center.textContent = (v < 10 ? v.toFixed(1) : Math.round(v)) + '%'; });
      this.sub.textContent = `${fmtTok(this.used)} of ${fmtTok(this.limit)} tokens`;
      // breakdown bar: widths are shares of the WHOLE window, so free space stays visible
      const parts = this.parts || [];
      const colors = ['#8b8bf5', '#5fb3f5', '#5fd4c4', '#f0c674', '#c792ea', '#ff9e7a', '#9fd7ff'];
      this.stack.replaceChildren(); this.legend.replaceChildren();
      parts.forEach((p, i) => {
        const seg = el('i'); seg.style.background = colors[i % colors.length];
        this.stack.append(seg);
        requestAnimationFrame(() => requestAnimationFrame(() => { seg.style.width = (p.tokens / this.limit) * 100 + '%'; seg.style.transitionDelay = i * 80 + 'ms'; }));
        const row = el('div'), dot = el('span', 'dot'); dot.style.background = colors[i % colors.length];
        row.append(dot, el('span', null, p.label), el('em', null, fmtTok(p.tokens)));
        this.legend.append(row);
      });
      const free = Math.max(0, this.limit - this.used), i = this.info;
      const fact = (k, v, note) => { const row = el('div'); row.append(el('span', null, k), el('b', null, v)); if (note) row.append(el('em', null, note)); return row; };
      const last = i.lastCompaction;
      const lastTxt = last ? `${fmtAgo(Date.now() - last.at)}, ${fmtTok(last.from)} \u2192 ${fmtTok(last.to)}`
        : (i.compacted || i.afterCompaction) ? 'Earlier in this conversation' : 'Not yet';
      this.facts.replaceChildren(
        fact('In use', `${fmtTok(this.used)}`, `${Math.round(f * 100)}%`),
        fact('Compacts at', fmtTok(this.limit), `${fmtTok(free)} to go`),
        ...(i.modelMax ? [fact('Model max', fmtTok(i.modelMax), i.maxOutput ? `replies up to ${fmtTok(i.maxOutput)}` : '')] : []),
        fact('Last compacted', lastTxt),
      );
      this.foot.className = 'card-foot' + (f >= 0.8 ? ' warn' : '');
      this.foot.textContent = (i.compacted ? 'Compacted since the last response. ' : f >= 0.8 ? 'Close to compaction. ' : '')
        + `At ${fmtTok(this.limit)} Antigravity summarises older steps to make room, so usage drops and the chat carries on.`
        + (i.modelMax > this.limit ? ` The model could hold ${fmtTok(i.modelMax)}; Antigravity compacts earlier to keep replies fast.` : '');
    }
  }

  // =========================================================== usage limits
  const WINDOWS = [
    { key: 'five', label: '5h', name: '5-hour', ms: 5 * 3600e3 },
    { key: 'week', label: 'Wk', name: 'Weekly', ms: 7 * 86400e3 },
  ];
  const fmtLeft = (ms, long) => {
    ms = Math.max(0, ms);
    const s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    if (d) return `${d}d ${h}h ${m}m`;
    if (long) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
    return h ? `${h}h ${m}m` : `${m}m`;
  };
  function pace(b, w) {
    const left = b.resetAt - Date.now(), elapsed = Math.max(1, w.ms - left);
    const ideal = clamp(left / w.ms, 0, 1);       // what you'd have left using it evenly
    const rate = (1 - b.frac) / elapsed;            // fraction per ms so far
    const toEmpty = rate > 0 ? b.frac / rate : Infinity;
    return { left, ideal, fast: b.frac < ideal - 0.03, runsOutIn: toEmpty < left ? toEmpty : null };
  }

  class LimitMeter {
    constructor(host, card) {
      this.host = host; this.card = card; this.groups = []; this.active = 0; this.tab = 0;
      this.pills = WINDOWS.map((w) => {
        const b = el('button', 'cell-pill');
        const cells = el('span', 'cells');
        const is = Array.from({ length: 5 }, (_, k) => { const i = el('i'); i.style.setProperty('--k', k); i.style.setProperty('--f', 0); cells.append(i); return i; });
        const more = el('span', 'more');
        b.append(el('span', 'lbl', w.label), cells, more);
        b.addEventListener('click', (e) => { e.stopPropagation(); this.toggle(); });
        host.append(b);
        return { b, is, more, fills: [0, 0, 0, 0, 0] };
      });
    }
    set(groups, active) {
      const first = !this.groups.length;
      this.groups = groups; this.active = active;
      if (this.card.hidden) this.tab = active;
      const g = groups[active];
      const apply = () => WINDOWS.forEach((w, n) => {
        const bucket = g[w.key], p = this.pills[n];
        p.b.hidden = !bucket || bucket.frac == null;
        if (p.b.hidden) return;
        const col = quotaColor(bucket.frac);
        p.is.forEach((cell, k) => {
          const f = clamp(bucket.frac * 5 - k, 0, 1);
          if (!first && f < p.fills[k] - 0.02) { cell.style.setProperty('--k', 0); restartClass(cell, 'burn'); }
          else cell.style.setProperty('--k', k);
          p.fills[k] = f;
          cell.style.setProperty('--f', f);
          cell.style.setProperty('--c', col);
          cell.classList.toggle('lit', f > 0);
        });
        p.b.classList.toggle('low', bucket.frac < 0.15);
        p.more.textContent = `${Math.round(bucket.frac * 100)}% · ${fmtLeft(bucket.resetAt - Date.now())}`;
        p.b.title = `${g.label}: ${w.name} limit, ${Math.round(bucket.frac * 100)}% left, resets in ${fmtLeft(bucket.resetAt - Date.now())}`;
      });
      // First paint: cells fill up one after another.
      if (first) requestAnimationFrame(() => requestAnimationFrame(apply)); else apply();
      if (!this.card.hidden) this.render(false);
    }
    toggle(force) {
      const open = force ?? this.card.hidden;
      this.card.hidden = !open;
      clearInterval(this.timer);
      if (open) {
        this.tab = this.active;
        this.render(true);
        this.timer = setInterval(() => this.tick(), 1000);
      }
    }
    destroy() { clearInterval(this.timer); }
    splash(n) { const t = this.tanks && this.tanks[n]; if (t) restartClass(t.liquid, 'splash'); }
    render(fresh) {
      const g = this.groups[this.tab];
      if (fresh || !this.tanks) {
        this.card.replaceChildren();
        const hdr = el('div', 'card-hdr');
        hdr.append(el('b', null, 'Usage limits'), el('span', null, 'quota resets on a timer'));
        const tabs = el('div', 'tabs');
        this.tabBtns = this.groups.map((gr, i) => {
          const b = el('button', null, gr.label);
          b.addEventListener('click', (e) => { e.stopPropagation(); this.tab = i; this.render(false); });
          tabs.append(b); return b;
        });
        const row = el('div', 'tanks');
        this.tanks = WINDOWS.map(() => {
          const t = el('div', 'tank'), glass = el('div', 'glass'), liquid = el('div', 'liquid');
          const wave = (cls) => { const s = sv('svg', { class: 'wave' + cls, viewBox: '0 0 200 8', preserveAspectRatio: 'none' }); s.append(sv('path', { d: 'M0 4 Q12.5 0 25 4 T50 4 T75 4 T100 4 T125 4 T150 4 T175 4 T200 4 V8 H0 Z' })); return s; };
          liquid.append(wave(' back'), wave(''));
          const paceLine = el('div', 'pace');
          const pct = el('div', 'pct');
          glass.append(liquid, paceLine, pct);
          const wrap = el('div', 'glass-wrap'), tag = el('span', 'pace-tag', '◂ pace');
          wrap.append(glass, tag);
          const name = el('div', 'name'), count = el('div', 'count'), status = el('div', 'status');
          t.append(wrap, name, count, status);
          row.append(t);
          return { wrapTank: t, liquid, paceLine, tag, pct, name, count, status, shown: 0 };
        });
        this.forecast = el('div', 'card-foot');
        this.card.append(hdr, tabs, row, this.forecast);
      }
      this.tabBtns.forEach((b, i) => b.classList.toggle('on', i === this.tab));
      const notes = [];
      WINDOWS.forEach((w, n) => {
        const b = g[w.key], t = this.tanks[n];
        t.wrapTank.hidden = !b || b.frac == null;
        if (t.wrapTank.hidden) return;
        const p = pace(b, w), col = quotaColor(b.frac);
        t.liquid.style.setProperty('--c', col);
        requestAnimationFrame(() => { t.liquid.style.height = `calc(${b.frac * 100}% - 6px)`; t.paceLine.style.bottom = p.ideal * 100 + '%'; t.tag.style.bottom = `calc(${p.ideal * 100}% - 7px)`; });
        tween(t, 'shown', b.frac * 100, 900, (v) => { t.pct.textContent = Math.round(v) + '%'; });
        t.name.textContent = w.name;
        t.count.textContent = 'resets in ' + fmtLeft(p.left, true);
        t.status.className = 'status ' + (p.fast ? 'fast' : 'ok');
        t.status.textContent = p.fast ? 'Burning fast' : 'On pace';
        if (p.runsOutIn != null) notes.push(`${w.name}: at this pace it runs out in ~${fmtLeft(p.runsOutIn)}, before it resets.`);
      });
      this.forecast.className = 'card-foot' + (notes.length ? ' warn' : '');
      this.forecast.textContent = notes.length ? notes.join(' ') : 'At this pace both limits last until they reset.';
    }
    tick() {
      if (this.card.hidden) { clearInterval(this.timer); return; }
      const g = this.groups[this.tab];
      WINDOWS.forEach((w, n) => { if (g[w.key] && g[w.key].resetAt) this.tanks[n].count.textContent = 'resets in ' + fmtLeft(g[w.key].resetAt - Date.now(), true); });
    }
  }

  return { ContextGauge, LimitMeter, fmtTok };
})();

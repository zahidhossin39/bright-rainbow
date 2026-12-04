// Bright Rainbow — live 5-hour and weekly quota chips in the composer footer.
// Data comes from the in-renderer Language Server client (retrieveUserQuotaSummary).

const QuotaChips = (() => {
  const FOOTER = '.agy-composer-footer, [data-testid="input-box-bottom-toolbar"]';
  const TRIGGER = '[data-testid="model-selector-trigger"]';
  const POLL_MS = 30000;
  const STALE_MS = 15000;
  const WINDOW_MS = { '5h': 5 * 3600e3, weekly: 7 * 86400e3 };

  // ---------- Language Server client (BFS once, cached) ----------
  let lsRef = null;
  let lsMissAt = 0;

  function findClient() {
    const cached = lsRef && lsRef.deref();
    if (cached) return cached;
    if (Date.now() - lsMissAt < STALE_MS) return null;
    const rootEl = document.getElementById('root') || document.body.firstElementChild;
    let start = null;
    for (const node of [rootEl, document.body.firstElementChild]) {
      if (!node) continue;
      const k = Object.keys(node).find((x) => x.startsWith('__reactContainer$') || x.startsWith('__reactFiber$'));
      if (k) { start = node[k]; break; }
    }
    if (start && start.stateNode && start.stateNode.current) start = start.stateNode.current;
    const queue = start ? [start] : [];
    for (let seen = 0; queue.length && seen < 4000; seen++) {
      const f = queue.shift();
      const v = f.memoizedProps && f.memoizedProps.value;
      if (v && typeof v === 'object' && typeof v.retrieveUserQuotaSummary === 'function' && typeof v.getUserStatus === 'function') {
        lsRef = new WeakRef(v);
        return v;
      }
      if (f.child) queue.push(f.child);
      if (f.sibling) queue.push(f.sibling);
    }
    lsMissAt = Date.now();
    return null;
  }

  // ---------- Parsing ----------
  function windowKind(b) {
    const s = [b.window, b.bucketId, b.id, b.displayName].filter(Boolean).join(' ').toLowerCase();
    if (/(^|[^0-9])5h|five.?hour|fivehour/.test(s)) return '5h';
    if (/weekly|\b7d\b|\b1w\b|week/.test(s)) return 'weekly';
    return null;
  }

  function fraction(b) {
    if (b.expired === true) return 1;
    if (b.disabled === true || b.available === false) return null;
    const r = b.remaining;
    let v = null;
    if (r && typeof r === 'object' && 'value' in r) v = Number(r.value);
    else if (typeof r === 'number') v = r > 1 ? r / 100 : r;
    else if (typeof b.remainingFraction === 'number') v = b.remainingFraction;
    return v == null || Number.isNaN(v) ? null : BR.clamp(v, 0, 1);
  }

  function resetMs(t) {
    if (t == null) return null;
    if (typeof t === 'string') { const d = Date.parse(t); if (!Number.isNaN(d)) return d; t = Number(t); }
    if (typeof t === 'bigint') t = Number(t);
    if (typeof t === 'number') return t < 1e12 ? t * 1000 : t;
    if (typeof t === 'object' && t.seconds != null) return Number(t.seconds) * 1000 + Math.floor(Number(t.nanos || 0) / 1e6);
    return null;
  }

  function normalize(resp) {
    const body = resp && (resp.response || resp);
    const groups = (body && body.groups) || [];
    return groups.map((g) => {
      const out = { name: g.displayName || g.id || 'Models', description: g.description || '', id: g.id || '' };
      for (const b of g.buckets || []) {
        const kind = windowKind(b);
        if (kind && !out[kind]) out[kind] = { frac: fraction(b), reset: resetMs(b.resetTime), label: b.displayName || '' };
      }
      return out;
    }).filter((g) => g['5h'] || g.weekly);
  }

  // Pick the group that lists the active composer model.
  function activeGroup(groups) {
    if (!groups.length) return null;
    const trig = document.querySelector(TRIGGER);
    const label = ((trig && (trig.getAttribute('data-model-label') || trig.textContent)) || '').trim();
    const base = label.replace(/\(.*?\)/g, '').replace(/\b(minimal|low|medium|high|xhigh|extra high|max)\s*$/i, '').trim().toLowerCase();
    if (base) {
      const hit = groups.find((g) => (g.description + ' ' + g.name).toLowerCase().includes(base));
      if (hit) return hit;
      const family = base.split(/\s+/)[0];
      const fam = groups.find((g) => (g.description + ' ' + g.name).toLowerCase().includes(family));
      if (fam) return fam;
    }
    return groups[0];
  }

  // ---------- Formatting ----------
  const pct = (f) => (f == null ? '--' : Math.round(f * 100) + '%');
  function countdown(ms) {
    if (ms == null) return '';
    const left = Math.max(0, ms - Date.now());
    const m = Math.floor(left / 60000), h = Math.floor(m / 60), d = Math.floor(h / 24);
    if (d > 0) return d + 'd' + (h % 24) + 'h';
    if (h > 0) return h + 'h' + String(m % 60).padStart(2, '0') + 'm';
    return m + 'm';
  }
  const level = (f) => (f == null ? 'off' : f <= 0.15 ? 'crit' : f <= 0.35 ? 'warn' : 'ok');

  function pace(kind, q) {
    if (!q || q.frac == null || q.reset == null) return '';
    const span = WINDOW_MS[kind];
    const elapsed = BR.clamp(1 - (q.reset - Date.now()) / span, 0, 1);
    const used = 1 - q.frac;
    if (elapsed > 0.05 && used / elapsed > 1) return 'Depleting early';
    if (used > elapsed + 0.1) return 'Burning fast';
    return 'On track';
  }

  // ---------- View ----------
  let view = null;
  let data = { groups: [], at: 0 };
  let inflight = false;

  function chip(kind, short) {
    const b = BR.el('button', { class: 'chip', type: 'button', 'data-kind': kind });
    const k = BR.el('span', { class: 'k', text: short });
    const v = BR.el('span', { class: 'v', text: '--' });
    b.append(k, v);
    return { b, v };
  }

  function createView() {
    const { host, root } = BR.shadowHost('quota', CSS.quota);
    const five = chip('5h', '5h');
    const week = chip('weekly', 'Wk');
    const row = BR.el('div', { class: 'row' }, five.b, week.b);
    const card = BR.el('div', { class: 'card', role: 'dialog', 'aria-label': 'Quota limits' });
    BR.show(card, false);
    root.append(row, card);

    const toggle = (e) => {
      e.stopPropagation();
      const open = card.style.display === 'none';
      if (open) { renderCard(card); placeCard(host, card); }
      BR.show(card, open);
    };
    five.b.addEventListener('click', toggle);
    week.b.addEventListener('click', toggle);
    for (const c of [five, week]) c.b.addEventListener('mouseenter', () => { c.b.title = tooltip(c.b.dataset.kind); });

    const outside = (e) => { if (card.style.display !== 'none' && !e.composedPath().includes(host)) BR.show(card, false); };
    const esc = (e) => { if (e.key === 'Escape') BR.show(card, false); };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', esc, true);

    let ro = null;
    return {
      host, five, week, card,
      observe(footer) {
        if (ro) ro.disconnect();
        ro = new ResizeObserver(() => {
          const wpx = footer.getBoundingClientRect().width;
          host.setAttribute('data-size', wpx < 300 ? 'hidden' : wpx < 440 ? 'compact' : 'full');
        });
        ro.observe(footer);
      },
      destroy() {
        if (ro) ro.disconnect();
        document.removeEventListener('pointerdown', outside, true);
        document.removeEventListener('keydown', esc, true);
        BR.dropHost(host);
      },
    };
  }

  function tooltip(kind) {
    const g = activeGroup(data.groups);
    const q = g && g[kind];
    const name = kind === '5h' ? '5-hour limit' : 'Weekly limit';
    if (!q) return name + ': unavailable';
    const at = q.reset ? new Date(q.reset).toLocaleString([], { weekday: kind === 'weekly' ? 'short' : undefined, hour: 'numeric', minute: '2-digit' }) : '';
    return `${g.name} · ${name}\n${pct(q.frac)} left · resets in ${countdown(q.reset)}${at ? ' (' + at + ')' : ''}\n${pace(kind, q)}`;
  }

  function renderCard(card) {
    card.replaceChildren();
    card.append(BR.el('div', { class: 'title', text: 'Quota limits' }));
    if (!data.groups.length) { card.append(BR.el('div', { class: 'empty', text: 'No quota data yet.' })); return; }
    for (const g of data.groups) {
      const sec = BR.el('div', { class: 'grp' }, BR.el('div', { class: 'gname', text: g.name }));
      for (const [kind, name] of [['5h', '5-hour'], ['weekly', 'Weekly']]) {
        const q = g[kind];
        if (!q) continue;
        const bar = BR.el('div', { class: 'bar' });
        const fillEl = BR.el('div', { class: 'bfill', 'data-level': level(q.frac) });
        fillEl.style.width = (q.frac == null ? 0 : q.frac * 100) + '%';
        bar.append(fillEl);
        sec.append(BR.el('div', { class: 'line' },
          BR.el('span', { class: 'lk', text: name }),
          bar,
          BR.el('span', { class: 'lv', text: pct(q.frac) }),
          BR.el('span', { class: 'lr', text: q.reset ? 'resets ' + countdown(q.reset) : '' })));
        const p = pace(kind, q);
        if (p) sec.append(BR.el('div', { class: 'pace', 'data-pace': p.split(' ')[0].toLowerCase(), text: p }));
      }
      card.append(sec);
    }
  }

  // position: fixed so composer overflow can't clip the card.
  function placeCard(host, card) {
    const r = host.getBoundingClientRect();
    card.style.left = BR.clamp(r.right - 260, 8, Math.max(8, innerWidth - 268)) + 'px';
    card.style.bottom = (innerHeight - r.top + 8) + 'px';
  }

  function paint() {
    if (!view) return;
    const g = activeGroup(data.groups);
    for (const [c, kind] of [[view.five, '5h'], [view.week, 'weekly']]) {
      const q = g && g[kind];
      const f = q ? q.frac : null;
      c.v.textContent = pct(f);
      c.b.setAttribute('data-level', level(f));
      c.b.setAttribute('aria-label', (kind === '5h' ? '5-hour' : 'Weekly') + ' quota ' + pct(f) + ' remaining');
    }
    BR.show(view.host, data.groups.length > 0);
    if (view.card.style.display !== 'none') renderCard(view.card);
  }

  async function refresh(force) {
    if (inflight || document.hidden) return;
    if (!force && Date.now() - data.at < STALE_MS) return;
    const ls = findClient();
    if (!ls) return;
    inflight = true;
    try {
      BR.debug.quotaFetches++;
      const resp = await ls.retrieveUserQuotaSummary({});
      if (!BR.alive) return;
      data = { groups: normalize(resp), at: Date.now() };
      paint();
    } catch (err) {
      lsRef = null; // client may have been swapped; rediscover next time
      BR.debug.errors.push('quota: ' + String(err).slice(0, 200));
    } finally {
      inflight = false;
    }
  }

  // ---------- Mount lifecycle ----------
  let mountedFooter = null;

  function anchorIn(footer) {
    const trig = footer.querySelector(TRIGGER);
    if (!trig) return null;
    let n = trig;
    while (n.parentElement && n.parentElement !== footer) n = n.parentElement;
    return n.parentElement === footer ? n : null;
  }

  function ensure() {
    const footer = [...document.querySelectorAll(FOOTER)].find((f) => !f.closest('.agy-home, [data-testid="home-greeting"]') && f.offsetParent !== null);
    if (!footer) { if (view) { view.destroy(); view = null; mountedFooter = null; } return; }
    if (view && mountedFooter === footer && footer.contains(view.host)) return;
    if (!view) view = createView();
    const before = anchorIn(footer);
    if (before) footer.insertBefore(view.host, before); else footer.append(view.host);
    mountedFooter = footer;
    view.observe(footer);
    paint();
    refresh(false);
  }

  BR.every(() => { if (document.hasFocus()) refresh(true); }, POLL_MS); // pause while blurred
  BR.listen(document, 'visibilitychange', () => { if (!document.hidden) refresh(false); });
  BR.listen(window, 'focus', () => refresh(false));
  BR.onCleanup(() => { if (view) view.destroy(); view = null; });

  return {
    ensure,
    refresh,
    state: () => ({ groups: data.groups, mounted: !!(view && view.host.isConnected) }),
  };
})();

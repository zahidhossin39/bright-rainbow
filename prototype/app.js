// Replica wiring: model selector, native effort flyout, quota chips, prototype lab.
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const svgNS = 'http://www.w3.org/2000/svg';

  const settings = { sound: true, shake: true, slowmo: true, hitStop: true, keepOpen: true, guide: 'short', gravity: 1 };
  const FOUR = ['Low', 'Medium', 'High', 'Extra High'];
  const THREE = ['Low', 'Medium', 'High'];
  const SHORT = { Low: 'Low', Medium: 'Med', High: 'High', 'Extra High': 'XHigh' };
  const MODELS = [
    { name: 'Gemini 4 Neon', icon: 'spark', tiers: FOUR, tier: 1 },
    { name: 'Gemini 4 Carbon', icon: 'spark', tiers: FOUR, tier: 1 },
    { name: 'Gemini 4 Hydrogen', icon: 'spark', tiers: FOUR, tier: 0 },
    { name: 'Orchestrator', icon: null, tiers: [], detail: 'Gemini 4 Neon High' },
    { name: 'Claude Opus 5.5', icon: 'burst', tiers: THREE, tier: 1 },
    { name: 'Claude Sonnet 5.5', icon: 'burst', tiers: THREE, tier: 1 },
  ];
  let current = MODELS[2];

  function icon(kind) {
    if (!kind) return el('span', 'noicon');
    const s = document.createElementNS(svgNS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'mi');
    const p = document.createElementNS(svgNS, 'path');
    if (kind === 'spark') {
      p.setAttribute('d', 'M12 2c.6 5.4 4.6 9.4 10 10-5.4.6-9.4 4.6-10 10-.6-5.4-4.6-9.4-10-10 5.4-.6 9.4-4.6 10-10Z');
      p.setAttribute('fill', '#7aa7ff');
    } else {
      p.setAttribute('d', 'M12 2v20M2 12h20M5 5l14 14M19 5 5 19M8 2.8l8 18.4M16 2.8 8 21.2M2.8 8l18.4 8M2.8 16l18.4-8');
      p.setAttribute('stroke', '#e07a52'); p.setAttribute('stroke-width', '2.2'); p.setAttribute('stroke-linecap', 'round');
    }
    s.append(p);
    return s;
  }
  const tierLabel = (m) => (m.tiers.length ? m.tiers[m.tier] : m.detail || '');

  // ---------- trigger + model list
  function renderTrigger() {
    const t = $('#trigger');
    t.replaceChildren(icon(current.icon), el('span', null, current.name), el('span', 'tier', tierLabel(current)), el('span', 'chev', '⌄'));
  }
  function renderModels() {
    const box = $('#models');
    box.replaceChildren();
    for (const m of MODELS) {
      const row = el('div', 'model' + (m === current ? ' sel' : ''));
      const badge = el('span', 'badge', 'New ');
      badge.append(el('span', null, 'ⓘ'));
      row.append(icon(m.icon), el('span', 'name', m.name), el('span', 'tier', tierLabel(m)), badge, el('span', 'end', m === current ? '✓' : '›'));
      row.addEventListener('click', () => selectModel(m));
      row.addEventListener('mouseenter', () => showFlyout(m, row));
      box.append(row);
    }
  }
  function selectModel(m, tier) {
    const same = m === current;
    if (tier != null && same && game.state === 'idle' && m.tiers.length) { game.autoShot(tier); hideFlyout(); return; }
    current = m;
    if (tier != null) m.tier = tier;
    renderTrigger(); renderModels(); syncGame();
  }
  function syncGame() {
    const stops = current.tiers.map((t) => ({ short: SHORT[t] || t, long: t }));
    game.setStops(stops, current.tier || 0, !stops.length);
    setHeader();
  }

  // ---------- native effort flyout (the menu the slider sits beside)
  let flyTimer = 0;
  function showFlyout(m, row) {
    clearTimeout(flyTimer);
    const fly = $('#flyout');
    if (!m.tiers.length) { fly.hidden = true; return; }
    flyTimer = setTimeout(() => {
      fly.replaceChildren();
      m.tiers.forEach((t, i) => {
        const o = el('div', 'opt');
        o.append(el('span', null, t), el('span', null, m === current && i === m.tier ? '✓' : ''));
        o.addEventListener('click', (e) => { e.stopPropagation(); selectModel(m, i); renderModels(); });
        fly.append(o);
      });
      const panel = $('#panel').getBoundingClientRect(), r = row.getBoundingClientRect(), wrap = $('.trigger-wrap').getBoundingClientRect();
      fly.style.bottom = 'auto';
      fly.style.top = (r.top - wrap.top - 6) + 'px';
      fly.style.left = (panel.right - wrap.left + 6) + 'px';
      fly.hidden = false;
    }, 140);
  }
  function hideFlyout() { clearTimeout(flyTimer); $('#flyout').hidden = true; }
  $('#panel').addEventListener('mouseleave', (e) => { if (!$('#flyout').contains(e.relatedTarget)) hideFlyout(); });
  $('#flyout').addEventListener('mouseleave', hideFlyout);
  $('#effort').addEventListener('mouseenter', hideFlyout);

  // ---------- open / close
  function setOpen(open) {
    $('#panel').hidden = !open;
    $('#trigger').classList.toggle('open', open);
    if (!open) hideFlyout();
    else requestAnimationFrame(() => game.refresh());
  }
  $('#trigger').addEventListener('click', (e) => { e.stopPropagation(); setOpen($('#panel').hidden); });
  document.addEventListener('pointerdown', (e) => {
    if (settings.keepOpen) return;
    if (!$('#panel').contains(e.target) && !$('#flyout').contains(e.target) && !$('#trigger').contains(e.target)) setOpen(false);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { setOpen(false); $('#quotaCard').hidden = true; } });

  // ---------- header readout
  let aimState = { aiming: false, predicted: -1 };
  function setHeader() {
    const v = $('#effortVal');
    if (!current.tiers.length) { v.textContent = 'Fixed'; v.classList.remove('aim'); return; }
    if (aimState.aiming && aimState.predicted >= 0) {
      v.textContent = '→ ' + current.tiers[aimState.predicted];
      v.classList.add('aim');
    } else {
      v.textContent = current.tiers[current.tier];
      v.classList.remove('aim');
    }
  }

  // ---------- quota chips + card (static demo numbers)
  const QUOTA = [
    { label: 'Gemini models', five: 0.49, fiveReset: '2h 14m', week: 0.53, weekReset: '3d 6h' },
    { label: 'Claude models', five: 0.82, fiveReset: '1h 48m', week: 0.71, weekReset: '3d 6h' },
  ];
  function ring(frac) {
    const s = document.createElementNS(svgNS, 'svg'); s.setAttribute('viewBox', '0 0 16 16');
    const mk = (stroke, dash) => { const c = document.createElementNS(svgNS, 'circle'); c.setAttribute('cx', 8); c.setAttribute('cy', 8); c.setAttribute('r', 6); c.setAttribute('fill', 'none'); c.setAttribute('stroke', stroke); c.setAttribute('stroke-width', 2.2); if (dash) { c.setAttribute('stroke-dasharray', dash); c.setAttribute('transform', 'rotate(-90 8 8)'); c.setAttribute('stroke-linecap', 'round'); } return c; };
    const L = 2 * Math.PI * 6;
    s.append(mk('#2b2b30'), mk(frac > 0.3 ? '#7ad1a0' : frac > 0.12 ? '#f0c674' : '#ff6b6b', `${L * frac} ${L}`));
    return s;
  }
  function renderQuota() {
    const q = QUOTA[0], box = $('#quota');
    box.replaceChildren();
    for (const [lab, frac, reset, name] of [['5h', q.five, q.fiveReset, '5-hour limit'], ['Wk', q.week, q.weekReset, 'Weekly limit']]) {
      const c = el('button', 'chip');
      c.append(ring(frac), el('span', null, `${lab} ${Math.round(frac * 100)}%`), el('span', 'tip', `${name}: resets in ${reset}`));
      c.addEventListener('click', (e) => { e.stopPropagation(); toggleCard(); });
      box.append(c);
    }
  }
  function toggleCard() {
    const card = $('#quotaCard');
    if (!card.hidden) { card.hidden = true; return; }
    card.replaceChildren(el('h4', null, 'Usage limits'));
    for (const g of QUOTA) {
      for (const [lab, frac, reset] of [['5-hour', g.five, g.fiveReset], ['Weekly', g.week, g.weekReset]]) {
        const r = el('div', 'qrow'), top = el('div', 'top'), bar = el('div', 'bar'), i = el('i');
        top.append(el('span', null, `${g.label} · ${lab}`), el('span', null, `${Math.round(frac * 100)}% · ${reset}`));
        i.style.width = frac * 100 + '%'; i.style.background = frac > 0.3 ? '#7ad1a0' : '#f0c674';
        bar.append(i); r.append(top, bar); card.append(r);
      }
    }
    card.append(el('div', 'pace', 'On pace: 49% left with 45% of the 5-hour window to go.'));
    card.hidden = false;
  }
  $('#viewUsage').addEventListener('click', toggleCard);
  document.addEventListener('pointerdown', (e) => { const c = $('#quotaCard'); if (!c.hidden && !c.contains(e.target) && !e.target.closest('.chip')) c.hidden = true; });

  // ---------- lab
  document.querySelectorAll('.lab [data-k]').forEach((inp) => {
    const k = inp.dataset.k;
    if (inp.type === 'checkbox') inp.checked = !!settings[k]; else inp.value = settings[k];
    inp.addEventListener('input', () => {
      settings[k] = inp.type === 'checkbox' ? inp.checked : inp.type === 'range' ? +inp.value : inp.value;
      if (k === 'gravity') game.refresh();
    });
  });
  $('#labHead').addEventListener('click', () => $('#lab').classList.toggle('closed'));

  // ---------- boot
  const game = new window.BrightRainbowProto.SlingshotGame($('#game'), {
    settings,
    onCommit(i) { current.tier = i; renderTrigger(); renderModels(); setHeader(); },
    onAim(a) { aimState = a; setHeader(); },
  });
  window.__proto = { game, settings, MODELS, get current() { return current; } };
  renderTrigger(); renderModels(); renderQuota();
  setOpen(true);
  requestAnimationFrame(() => syncGame());
})();

// Replica wiring: model selector (models on top, effort game at the bottom), native effort flyout,
// main-agent picker in the composer, context gauge + usage limits HUD, prototype lab.
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const svgNS = 'http://www.w3.org/2000/svg';
  const { ContextGauge, LimitMeter } = window.BrightRainbowHud;

  const settings = { sound: true, shake: true, slowmo: true, hitStop: true, keepOpen: true, guide: 'short', gravity: 1, calm: false, cat: true };
  const FOUR = ['Low', 'Medium', 'High', 'Extra High'];
  const THREE = ['Low', 'Medium', 'High'];
  const SHORT = { Low: 'Low', Medium: 'Med', High: 'High', 'Extra High': 'XHigh' };
  // contextLimit: DEMO values. The real plugin reads each model's own limit from Antigravity's model
  // config (maxInputTokens / maxContextTokens), never from a table like this.
  const MODELS = [
    { name: 'Gemini 4 Neon', icon: 'spark', group: 0, tiers: FOUR, tier: 1, contextLimit: 1_000_000 },
    { name: 'Gemini 4 Carbon', icon: 'spark', group: 0, tiers: FOUR, tier: 1, contextLimit: 1_000_000 },
    { name: 'Gemini 4 Hydrogen', icon: 'spark', group: 0, tiers: FOUR, tier: 0, contextLimit: 512_000 },
    { name: 'Orchestrator', icon: null, group: 0, tiers: [], detail: 'Gemini 4 Neon High', contextLimit: 1_000_000 },
    { name: 'Claude Opus 5.5', icon: 'burst', group: 1, tiers: THREE, tier: 1, contextLimit: 1_000_000 },
    { name: 'Claude Sonnet 5.5', icon: 'burst', group: 1, tiers: THREE, tier: 1, contextLimit: 500_000 },
  ];
  let current = MODELS[2];
  let ctxUsed = 184_000;
  const now = Date.now();
  const QUOTA = [
    { label: 'Gemini models', five: { frac: 0.49, resetAt: now + (2 * 60 + 14) * 60e3 }, week: { frac: 0.53, resetAt: now + (3 * 24 + 6) * 3600e3 } },
    { label: 'Claude models', five: { frac: 0.82, resetAt: now + (1 * 60 + 48) * 60e3 }, week: { frac: 0.71, resetAt: now + (3 * 24 + 6) * 3600e3 } },
  ];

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
    $('#trigger').replaceChildren(icon(current.icon), el('span', null, current.name), el('span', 'tier', tierLabel(current)), el('span', 'chev', '⌄'));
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
    if (tier != null && m === current && game.state === 'idle' && m.tiers.length) { game.autoShot(tier); hideFlyout(); return; }
    current = m;
    if (tier != null) m.tier = tier;
    renderTrigger(); renderModels(); syncGame(); syncHud();
  }
  function syncGame() {
    const stops = current.tiers.map((t) => ({ short: SHORT[t] || t, long: t }));
    game.setStops(stops, current.tier || 0, !stops.length);
    setHeader();
  }

  // ---------- native effort flyout (kept: the game sits beside it, not instead of it)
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
  const closeAll = () => { ctx.toggle(false); limits.toggle(false); $('#agentPop').hidden = true; $('#agentChip').classList.remove('open'); };
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.pop, .ctx-gauge, .cell-pill, .agent-chip')) closeAll();
    if (settings.keepOpen) return;
    if (!$('#panel').contains(e.target) && !$('#flyout').contains(e.target) && !$('#trigger').contains(e.target)) setOpen(false);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { setOpen(false); closeAll(); setGear(false); } });

  // ---------- effort header readout
  let aimState = { aiming: false, predicted: -1 };
  function setHeader() {
    const v = $('#effortVal');
    if (!current.tiers.length) { v.textContent = 'Fixed'; v.classList.remove('aim'); return; }
    if (aimState.aiming && aimState.predicted >= 0) { v.textContent = '→ ' + current.tiers[aimState.predicted]; v.classList.add('aim'); }
    else { v.textContent = current.tiers[current.tier]; v.classList.remove('aim'); }
  }

  // ---------- effort settings (gear): the only user-facing options; saved between sessions
  const SAVED = ['sound', 'calm', 'cat', 'guide'];
  try { const st = JSON.parse(localStorage.getItem('br-settings') || '{}'); SAVED.forEach((k) => { if (k in st) settings[k] = st[k]; }); } catch {}
  const saveSettings = () => localStorage.setItem('br-settings', JSON.stringify(Object.fromEntries(SAVED.map((k) => [k, settings[k]]))));
  function applySetting(k) {
    if (k === 'cat') cat.setEnabled(settings.cat);
    const inp = document.querySelector(`.lab [data-k="${k}"]`);
    if (inp) { if (inp.type === 'checkbox') inp.checked = !!settings[k]; else inp.value = settings[k]; }
  }
  function renderGear() {
    const pop = $('#gearPop');
    pop.replaceChildren();
    const toggle = (k, title, sub, dim) => {
      const row = el('div', 'gset' + (dim ? ' dim' : ''));
      row.setAttribute('role', 'switch'); row.setAttribute('aria-checked', String(!!settings[k])); row.tabIndex = 0;
      const txt = el('div', 'txt'); txt.append(el('b', null, title), el('small', null, sub));
      row.append(txt, el('span', 'sw'));
      const flip = () => { settings[k] = !settings[k]; saveSettings(); applySetting(k); renderGear(); };
      row.addEventListener('click', flip);
      row.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip(); } });
      pop.append(row);
    };
    toggle('sound', 'Sound', settings.calm ? 'Muted by calm mode' : 'Twang, crash and purr', settings.calm);
    toggle('calm', 'Calm mode', 'No shake or sound, fewer effects');
    toggle('cat', 'Soot the cat', 'Companion on the composer');
    pop.append(el('div', 'gsep'), el('div', 'glabel', 'Aim guide'));
    const seg = el('div', 'seg');
    for (const [v, label] of [['short', 'Short'], ['full', 'Full arc'], ['off', 'Off']]) {
      const b = el('button', settings.guide === v ? 'on' : '', label);
      b.addEventListener('click', () => { settings.guide = v; saveSettings(); applySetting('guide'); renderGear(); });
      seg.append(b);
    }
    pop.append(seg);
  }
  function setGear(open) { $('#gearPop').hidden = !open; $('#gear').setAttribute('aria-expanded', String(open)); if (open) renderGear(); }
  $('#gear').addEventListener('click', (e) => { e.stopPropagation(); setGear($('#gearPop').hidden); });
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#gearPop, #gear')) setGear(false); });

  // ---------- main agent picker (moved here from the model menu)
  const AGENTS = [{ name: 'Main Agent', desc: 'Plans and edits in this workspace' }];
  let agent = AGENTS[0];
  function renderAgentPop() {
    const pop = $('#agentPop');
    pop.replaceChildren();
    for (const a of AGENTS) {
      const o = el('div', 'opt'), txt = el('div');
      txt.append(el('b', null, a.name), el('small', null, a.desc));
      o.append(txt, el('span', 'ck', a === agent ? '✓' : ''));
      o.addEventListener('click', () => { agent = a; $('#agentName').textContent = a.name; closeAll(); });
      pop.append(o);
    }
    pop.append(el('div', 'link', 'Manage agents in Settings ›'));
  }
  $('#agentChip').addEventListener('click', (e) => {
    e.stopPropagation();
    const pop = $('#agentPop'), open = pop.hidden;
    closeAll();
    if (open) { renderAgentPop(); pop.hidden = false; $('#agentChip').classList.add('open'); }
  });

  // ---------- HUD
  const ctx = new ContextGauge($('#ctxChip'), $('#ctxCard'));
  const limits = new LimitMeter($('#limitPills'), $('#limitsCard'));
  const parts = (used) => [
    { label: 'System', tokens: used * 0.07 }, { label: 'Files', tokens: used * 0.21 },
    { label: 'Conversation', tokens: used * 0.56 }, { label: 'Tools', tokens: used * 0.16 },
  ];
  function syncHud() {
    ctx.set(ctxUsed, current.contextLimit, current.name, parts(ctxUsed));
    limits.set(QUOTA, current.group);
    const q = QUOTA[current.group];
    if (cat) cat.setLow(q.five.frac < 0.15 || q.week.frac < 0.15 || ctxUsed / current.contextLimit > 0.9);
  }
  // opening one card closes the other
  document.querySelector('.ctx-gauge').addEventListener('click', () => { limits.toggle(false); $('#agentPop').hidden = true; }, true);
  document.querySelectorAll('.cell-pill').forEach((p) => p.addEventListener('click', () => { ctx.toggle(false); $('#agentPop').hidden = true; }, true));

  // ---------- lab
  document.querySelectorAll('.lab [data-k]').forEach((inp) => {
    const k = inp.dataset.k;
    if (inp.type === 'checkbox') inp.checked = !!settings[k]; else inp.value = settings[k];
    inp.addEventListener('input', () => {
      settings[k] = inp.type === 'checkbox' ? inp.checked : inp.type === 'range' ? +inp.value : inp.value;
      if (k === 'gravity') game.refresh();
      if (k === 'cat') cat.setEnabled(settings.cat);
    });
  });
  $('#labCtx').addEventListener('input', (e) => { ctxUsed = +e.target.value * 1000; syncHud(); });
  $('#lab5h').addEventListener('input', (e) => { QUOTA[current.group].five.frac = +e.target.value / 100; syncHud(); });
  $('#labWk').addEventListener('input', (e) => { QUOTA[current.group].week.frac = +e.target.value / 100; syncHud(); });
  $('#labReset').addEventListener('click', () => {
    const b = QUOTA[current.group].five;
    b.frac = 1; b.resetAt = Date.now() + 5 * 3600e3;
    $('#lab5h').value = 100;
    syncHud(); limits.splash(0); cat.react('reset');
  });
  $('#labGolden').addEventListener('click', () => game.setGolden(!game.golden));
  $('#labHead').addEventListener('click', () => $('#lab').classList.toggle('closed'));

  // ---------- boot
  const game = new window.BrightRainbowProto.SlingshotGame($('#game'), {
    settings,
    onCommit(i) { current.tier = i; renderTrigger(); renderModels(); setHeader(); },
    onAim(a) { aimState = a; setHeader(); },
    onEvent(type, data) { if (cat) cat.react(type, data); },
  });
  const cat = new window.BrightRainbowCat.SootCat($('.composer-wrap'), { settings, sfx: game.sfx });
  $('.input').addEventListener('keydown', () => cat.react('typing'));
  $('.send').addEventListener('click', () => cat.react('send'));
  SAVED.forEach(applySetting);
  window.__proto = { game, settings, MODELS, QUOTA, ctx, limits, cat, get current() { return current; } };
  renderTrigger(); renderModels(); syncHud();
  setOpen(true);
  requestAnimationFrame(() => syncGame());
})();

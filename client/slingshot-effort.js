// Bright Rainbow: the ember-slingshot thinking-effort game inside the Model Selector panel.
// Canvas game (ember-game.js); rAF only while something moves, 0 fps idle.

const EffortSlider = (() => {
  const PANEL = '[data-testid="model-selector-panel"]';
  const TRIGGER = '[data-testid="model-selector-trigger"]';
  const ORDER = ['minimal', 'low', 'medium', 'high', 'xhigh', 'extra_high', 'extra-high', 'max'];
  const SHORT = { minimal: 'Min', low: 'Low', medium: 'Med', high: 'High', xhigh: 'XHigh', extra_high: 'XHigh', 'extra-high': 'XHigh', max: 'Max' };
  const LONG = { minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra High', extra_high: 'Extra High', 'extra-high': 'Extra High', max: 'Max' };
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  // ---------- React bridge (walked once per panel open, cached until close/commit) ----------
  let handles = null;

  function readHandles() {
    if (handles) return handles;
    const trig = document.querySelector(TRIGGER);
    let f = BR.fiberOf(trig);
    let props = null, steps = 0, sinceProps = 0;
    const writers = [];
    const extra = {};
    while (f && steps++ < 500) {
      const p = f.memoizedProps;
      for (const o of [p, p && p.value]) {
        if (!o || typeof o !== 'object') continue;
        if (!props && o.effortIndex instanceof Map) props = o;
        if (typeof o.setSelectedModel === 'function' && !writers.includes(o.setSelectedModel)) writers.push(o.setSelectedModel);
        for (const k of ['setModelConfigByLabelForConversation', 'setCurrentModelConfigByLabel', 'setIsOpen']) {
          if (!extra[k] && typeof o[k] === 'function') extra[k] = o[k].bind(o);
        }
        if (!extra.conversationId && typeof o.conversationId === 'string' && 'placement' in o) extra.conversationId = o.conversationId;
      }
      if (props && ++sinceProps > 40) break;
      f = f.return;
    }
    if (!props) return null;
    // The innermost setSelectedModel closes the menu; the outermost is the raw state setter.
    handles = { props, writer: writers[writers.length - 1], ...extra };
    return handles;
  }

  function readTiers() {
    const h = readHandles();
    if (!h || h.props.hideThinkingEffort) return null;
    const sel = h.props.selectedModel;
    if (!sel) return null;
    for (const [base, inner] of h.props.effortIndex) {
      if (!(inner instanceof Map)) continue;
      const entries = [...inner.entries()];
      if (!entries.some(([, opt]) => opt && opt.value === sel.value)) continue;
      entries.sort((a, b) => {
        const ia = ORDER.indexOf(a[0].toLowerCase()), ib = ORDER.indexOf(b[0].toLowerCase());
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      });
      const stops = entries.map(([key, option]) => {
        const k = key.toLowerCase();
        return { key, option, short: SHORT[k] || cap(key), long: LONG[k] || cap(key), disabled: !!option.disabled };
      });
      return { base, stops, index: Math.max(0, stops.findIndex((s) => s.option.value === sel.value)) };
    }
    return { base: sel.label || 'Model', stops: [], index: 0, fixed: true };
  }

  function commit(stop) {
    const h = readHandles();
    if (!h) return false;
    const before = document.activeElement;
    let ok = false;
    BR.safe(() => {
      if (h.setModelConfigByLabelForConversation && h.conversationId) {
        h.setModelConfigByLabelForConversation(stop.option.label, h.conversationId, true); ok = true;
      } else if (h.writer) {
        h.writer(stop.option); ok = true;
      } else if (h.setCurrentModelConfigByLabel) {
        h.setCurrentModelConfigByLabel(stop.option.label); ok = true;
      }
    });
    if (ok && h.setIsOpen) queueMicrotask(() => BR.safe(h.setIsOpen, true));
    // Don't let the host yank focus into the prompt box while the user is on the slider.
    requestAnimationFrame(() => {
      const a = document.activeElement;
      if (before && a !== before && a && a.isContentEditable && mounted && mounted.host.contains(before)) mounted.focus();
    });
    BR.debug.commits.push({ label: stop.option.label, value: stop.option.value, ok });
    handles = null; // props change after commit — re-read lazily next time
    return ok;
  }

  // ---------- View: the ember slingshot game (EmberGame) + settings gear ----------
  function gearIcon() {
    const svg = BR.svg('svg', { viewBox: '0 0 24 24' });
    svg.append(BR.svg('circle', { cx: 12, cy: 12, r: 3, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8 }));
    svg.append(BR.svg('path', { d: 'M12 3v2.5m0 13V21M3 12h2.5m13 0H21M5.6 5.6l1.8 1.8m9.2 9.2 1.8 1.8M5.6 18.4l1.8-1.8m9.2-9.2 1.8-1.8', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round' }));
    return svg;
  }

  function createView(tiers) {
    const { host, root } = BR.shadowHost('effort', CSS.effort);
    const val = BR.el('b', { class: 'effort-val' });
    const gear = BR.el('button', { class: 'gear', type: 'button', title: 'Effort settings', 'aria-label': 'Effort settings', 'aria-expanded': 'false' }, gearIcon());
    const header = BR.el('div', { class: 'effort-hdr' }, BR.el('span', { text: 'Thinking effort' }), BR.el('span', { class: 'hdr-r' }, val, gear));
    const pop = BR.el('div', { class: 'gear-pop', hidden: true });
    const canvas = BR.el('canvas');
    const labels = BR.el('div', { class: 'br-labels' });
    const stage = BR.el('div', { class: 'br-game', tabindex: '0', role: 'slider', 'aria-label': 'Thinking effort' }, canvas, labels);
    const card = BR.el('section', { class: 'effort' }, header, pop, stage);
    root.append(card);

    let aim = { aiming: false, predicted: -1 };
    const stops = tiers.stops;
    const setHeader = () => {
      if (tiers.fixed) { val.textContent = 'Fixed'; val.classList.remove('aim'); return; }
      const aiming = aim.aiming && aim.predicted >= 0;
      val.textContent = aiming ? '\u2192 ' + stops[aim.predicted].long : (stops[game.index] ? stops[game.index].long : '');
      val.classList.toggle('aim', aiming);
      host.style.setProperty('--br-accent', stage.style.getPropertyValue('--br-accent'));
    };

    const game = new EmberGame.SlingshotGame(stage, {
      settings: BR.settings,
      onCommit(i) { commit(stops[i]); setHeader(); },
      onAim(a) { aim = a; setHeader(); },
      onEvent(type, data) { BR.emit(type, data); },
    });
    game.setStops(stops.map((st) => ({ short: st.short, long: st.long, disabled: st.disabled })), tiers.index, !!tiers.fixed);
    setHeader();
    BR.debug.game = game;

    // ---- gear popover (Sound / Calm / Koi, Cat, Aim guide)
    function renderPop() {
      pop.replaceChildren();
      const toggle = (k, title, tip, dim) => {
        const row = BR.el('div', { class: 'gset' + (dim ? ' dim' : ''), role: 'switch', tabindex: '0', title: tip, 'aria-checked': String(!!BR.settings[k]) });
        row.append(BR.el('span', { text: title }), BR.el('span', { class: 'sw' }));
        const flip = () => { BR.setSetting(k, !BR.settings[k]); renderPop(); };
        row.addEventListener('click', flip);
        row.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip(); } });
        toggles.append(row);
      };
      const toggles = BR.el('div', { class: 'gsets' });
      pop.append(toggles);
      toggle('sound', 'Sound', BR.settings.calm ? 'Muted by calm mode' : 'Twang, crash and purr', BR.settings.calm);
      toggle('calm', 'Calm', 'Calm mode: no shake or sound, fewer effects, slower koi');
      toggle('koi', 'Koi', 'Ink koi swimming in the background');
      const segRow = (label, tip, options, current, pick) => {
        const seg = BR.el('div', { class: 'seg', role: 'radiogroup', 'aria-label': label });
        for (const [v, text] of options) {
          const on = current === v;
          const b = BR.el('button', { type: 'button', role: 'radio', 'aria-checked': String(on), class: on ? 'on' : '', 'data-v': v, text });
          b.addEventListener('click', () => { pick(v); renderPop(); });
          seg.append(b);
        }
        pop.append(BR.el('div', { class: 'aimrow', title: tip }, BR.el('span', { text: label }), seg));
      };
      const catNow = BR.settings.cat ? (BR.settings.catColor === 'white' ? 'white' : 'black') : 'off';
      segRow('Cat', 'Companion on the composer: Soot (black) or Snow (white)', [['off', 'Off'], ['black', 'Black'], ['white', 'White']], catNow, (v) => {
        if (v === 'off') { BR.setSetting('cat', false); return; }
        BR.setSetting('catColor', v);
        if (!BR.settings.cat) BR.setSetting('cat', true);
      });
      segRow('Aim', 'Dotted aim guide', [['short', 'Short'], ['full', 'Full'], ['off', 'Off']], BR.settings.guide, (v) => BR.setSetting('guide', v));
    }
    const setPop = (open) => { pop.hidden = !open; gear.setAttribute('aria-expanded', String(open)); if (open) renderPop(); };
    gear.addEventListener('click', (e) => { e.stopPropagation(); setPop(pop.hidden); });
    card.addEventListener('pointerdown', (e) => { e.stopPropagation(); if (!e.composedPath().some((n) => n === pop || n === gear)) setPop(false); });
    card.addEventListener('pointermove', (e) => e.stopPropagation());
    // Keep the host menu from treating our keys as menu navigation / typeahead.
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !pop.hidden) { e.stopPropagation(); setPop(false); return; }
      if (e.key !== 'Escape' && e.key !== 'Tab') e.stopPropagation();
    });

    return {
      host,
      focus: () => stage.focus({ preventScroll: true }),
      state: () => ({ index: game.index, phase: game.state, stops: stops.map((x) => x.short), golden: game.golden, streak: game.streak, width: game.W }),
      destroy() { game.destroy(); BR.dropHost(host); if (BR.debug.game === game) BR.debug.game = null; },
    };
  }

  // Rows we take out of the menu: usage moves to the composer HUD, Main Agent moves to a composer
  // chip, and the plan upsell goes away. Restored on unmount.
  const HIDE = ['[data-testid="model-selector-view-usage"]', '[data-testid="agent-selector-submenu"]', '[data-testid="model-selector-plan-footer"]'];
  function hideNative(panel) {
    for (const sel of HIDE) {
      const row = panel.querySelector(sel);
      if (row && row.style.display !== 'none') { row.style.display = 'none'; row.setAttribute('data-br-hidden', ''); }
    }
    // A separator is pointless once everything after it (up to the next separator) is hidden.
    const visible = (n) => n.style.display !== 'none' && n.getAttribute('role') !== 'separator';
    const hasVisible = (n) => visible(n) && (n.getAttribute('role') === 'menuitem' || n.children.length === 0 || [...n.children].some(hasVisible));
    for (const sep of panel.querySelectorAll('[role="separator"]')) {
      let any = false;
      for (let n = sep.nextElementSibling; n && n.getAttribute('role') !== 'separator' && !n.hasAttribute('data-bright-rainbow'); n = n.nextElementSibling) if (hasVisible(n)) { any = true; break; }
      if (!any && sep.style.display !== 'none') { sep.style.display = 'none'; sep.setAttribute('data-br-hidden', ''); }
    }
  }
  function restoreNative() {
    for (const n of document.querySelectorAll('[data-br-hidden]')) { n.style.display = ''; n.removeAttribute('data-br-hidden'); }
  }

  // ---------- Mount lifecycle ----------
  let mounted = null;
  let mountedPanel = null;
  let watchedTrigger = null;
  let trigObs = null;

  function unmount() {
    restoreNative();
    if (mounted) mounted.destroy();
    mounted = null; mountedPanel = null; handles = null;
  }

  function tryMount() {
    const panel = document.querySelector(PANEL);
    if (!panel) { if (mounted) unmount(); return false; }
    if (mounted && mountedPanel === panel && panel.contains(mounted.host)) { hideNative(panel); return true; }
    unmount();
    const tiers = readTiers();
    if (!tiers) return false;
    mounted = createView(tiers);
    mountedPanel = panel;
    panel.append(mounted.host); // effort sits at the bottom, under the model list
    hideNative(panel);
    return true;
  }

  // After the trigger flips open, the popup portal mounts a frame or two later.
  function onTriggerChange() {
    handles = null;
    let frames = 0;
    const seek = () => { if (!BR.alive) return; if (!tryMount() && ++frames < 20) requestAnimationFrame(seek); };
    requestAnimationFrame(seek);
  }

  function watchTrigger() {
    const trig = document.querySelector(TRIGGER);
    if (trig === watchedTrigger) return;
    if (trigObs) trigObs.disconnect();
    watchedTrigger = trig;
    if (!trig) return;
    trigObs = new MutationObserver(onTriggerChange);
    trigObs.observe(trig, { attributes: true, attributeFilter: ['aria-expanded', 'data-popup-open', 'data-state'] });
  }

  BR.onCleanup(() => { if (trigObs) trigObs.disconnect(); unmount(); });

  return {
    ensure() { watchTrigger(); tryMount(); },
    state: () => (mounted ? mounted.state() : null),
  };
})();

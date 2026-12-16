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

  // ---------- View: SlingshotGame or Pill / Notch / Wave + 8 dark-tuned palettes ----------
  const gearIcon = () => BR.icon('settings');
  const EFFORT_STYLES = [['slingshot', 'Slingshot'], ['pill', 'Pill'], ['notch', 'Notch'], ['wave', 'Wave']];
  const EFFORT_PALETTES = {
    periwinkle: { label: 'Periwinkle', dark: ['#818cf8', 'rgba(129,140,248,0.26)', 'rgba(129,140,248,0.36)'], light: ['#4f46e5', 'rgba(79,70,229,0.22)', 'rgba(79,70,229,0.25)'] },
    frost:      { label: 'Frost Silver', dark: ['#f4f4f6', 'rgba(244,244,246,0.22)', 'rgba(244,244,246,0.26)'], light: ['#1f2024', 'rgba(31,32,36,0.16)', 'rgba(31,32,36,0.18)'] },
    coral:      { label: 'Soft Coral', dark: ['#ff7a59', 'rgba(255,122,89,0.28)', 'rgba(255,122,89,0.36)'], light: ['#d94e14', 'rgba(217,78,20,0.26)', 'rgba(217,78,20,0.25)'] },
    cyan:       { label: 'Cyan Mist', dark: ['#38bdf8', 'rgba(56,189,248,0.26)', 'rgba(56,189,248,0.34)'], light: ['#0284c7', 'rgba(2,132,199,0.22)', 'rgba(2,132,199,0.22)'] },
    mint:       { label: 'Mint Sage', dark: ['#34d399', 'rgba(52,211,153,0.24)', 'rgba(52,211,153,0.32)'], light: ['#059669', 'rgba(5,150,105,0.22)', 'rgba(5,150,105,0.22)'] },
    gold:       { label: 'Warm Gold', dark: ['#fbbf24', 'rgba(251,191,36,0.26)', 'rgba(251,191,36,0.34)'], light: ['#d97706', 'rgba(217,119,6,0.22)', 'rgba(217,119,6,0.24)'] },
    orchid:     { label: 'Orchid', dark: ['#c084fc', 'rgba(192,132,252,0.26)', 'rgba(192,132,252,0.35)'], light: ['#9333ea', 'rgba(147,51,234,0.22)', 'rgba(147,51,234,0.24)'] },
    heat: {
      label: 'Heat Ramp', ramp: true,
      stopsDark:  [['#94a3b8','rgba(148,163,184,0.24)','rgba(148,163,184,0.28)'], ['#38bdf8','rgba(56,189,248,0.25)','rgba(56,189,248,0.34)'], ['#fbbf24','rgba(251,191,36,0.26)','rgba(251,191,36,0.34)'], ['#fb7185','rgba(251,113,133,0.28)','rgba(251,113,133,0.38)']],
      stopsLight: [['#64748b','rgba(100,116,139,0.20)','rgba(100,116,139,0.20)'], ['#0284c7','rgba(2,132,199,0.22)','rgba(2,132,199,0.22)'], ['#d97706','rgba(217,119,6,0.24)','rgba(217,119,6,0.24)'], ['#e11d48','rgba(225,29,72,0.24)','rgba(225,29,72,0.24)']],
    },
  };

  function resolvePalette(colorKey, tierIdx, totalStops, isLight) {
    const pal = EFFORT_PALETTES[colorKey] || EFFORT_PALETTES.periwinkle;
    if (pal.ramp) {
      const list = isLight ? pal.stopsLight : pal.stopsDark;
      const frac = totalStops > 1 ? BR.clamp(tierIdx, 0, totalStops - 1) / (totalStops - 1) : 0.5;
      return list[BR.clamp(Math.round(frac * (list.length - 1)), 0, list.length - 1)];
    }
    return isLight ? pal.light : pal.dark;
  }

  function makeSublabels(stops, onPick) {
    const row = BR.el('div', { class: 'ef-sublabels' });
    const btns = stops.map((s, i) => {
      const b = BR.el('button', { type: 'button', text: s.short, disabled: s.disabled || false });
      b.addEventListener('click', () => { if (!s.disabled) onPick(i); });
      row.append(b);
      return b;
    });
    return {
      row,
      sync(idx) { btns.forEach((b, i) => b.classList.toggle('on', i === idx)); },
    };
  }

  function bindLinearInput(targetEl, padPx, stops, fixed, getCur, onVisual, onPreview, onCommit) {
    const n = stops.length;
    targetEl.setAttribute('tabindex', fixed ? '-1' : '0');
    targetEl.setAttribute('role', 'slider');
    targetEl.setAttribute('aria-label', 'Thinking effort');
    targetEl.setAttribute('aria-valuemin', '0');
    targetEl.setAttribute('aria-valuemax', String(Math.max(0, n - 1)));

    const syncAria = (idx) => {
      targetEl.setAttribute('aria-valuenow', String(idx));
      if (!fixed && stops[idx]) targetEl.setAttribute('aria-valuetext', stops[idx].long);
    };
    syncAria(getCur());

    if (fixed || n <= 0) return syncAria;

    const nearestEnabled = (frac) => {
      if (n <= 1) return 0;
      let best = getCur(), bestD = Infinity;
      for (let i = 0; i < n; i++) {
        if (stops[i].disabled) continue;
        const d = Math.abs(frac - i / (n - 1));
        if (d < bestD) { bestD = d; best = i; }
      }
      return best;
    };

    const step = (dir) => {
      for (let i = getCur() + dir; i >= 0 && i < n; i += dir) {
        if (!stops[i].disabled) return i;
      }
      return getCur();
    };

    let dragging = false, pointerId = null, startX = 0, moved = false, previewIdx = getCur();
    const fracAt = (cx) => {
      const r = targetEl.getBoundingClientRect();
      return BR.clamp((cx - r.left - padPx) / Math.max(1, r.width - padPx * 2), 0, 1);
    };

    targetEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      targetEl.focus({ preventScroll: true });
      dragging = true; pointerId = e.pointerId; startX = e.clientX; moved = false;
      targetEl.classList.add('is-dragging');
      try { targetEl.setPointerCapture(pointerId); } catch {}
      const f = fracAt(e.clientX);
      previewIdx = nearestEnabled(f);
      onVisual(f, previewIdx, true);
      onPreview(true, previewIdx);
    });

    targetEl.addEventListener('pointermove', (e) => {
      if (!dragging || e.pointerId !== pointerId) return;
      if (Math.abs(e.clientX - startX) > 3) moved = true;
      const f = fracAt(e.clientX);
      previewIdx = nearestEnabled(f);
      onVisual(moved ? f : (n > 1 ? previewIdx / (n - 1) : 0.5), previewIdx, true);
      onPreview(true, previewIdx);
    });

    const finishDrag = (e, canceled) => {
      if (!dragging || e.pointerId !== pointerId) return;
      dragging = false;
      targetEl.classList.remove('is-dragging');
      try { if (targetEl.hasPointerCapture(pointerId)) targetEl.releasePointerCapture(pointerId); } catch {}
      pointerId = null;
      if (canceled) {
        const cur = getCur();
        onVisual(n > 1 ? cur / (n - 1) : 0.5, cur, false);
        onPreview(false, -1);
        return;
      }
      const target = previewIdx;
      syncAria(target);
      onVisual(n > 1 ? target / (n - 1) : 0.5, target, false);
      onPreview(false, -1);
      if (!stops[target].disabled) onCommit(target);
    };

    targetEl.addEventListener('pointerup', (e) => finishDrag(e, false));
    targetEl.addEventListener('pointercancel', (e) => finishDrag(e, true));

    targetEl.addEventListener('keydown', (e) => {
      const cur = getCur();
      let next = cur;
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = step(1);
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = step(-1);
      else if (e.key === 'Home') next = nearestEnabled(0);
      else if (e.key === 'End') next = nearestEnabled(1);
      else return;
      e.preventDefault();
      if (next !== cur) {
        syncAria(next);
        onVisual(n > 1 ? next / (n - 1) : 0.5, next, false);
        onCommit(next);
      }
    });

    return syncAria;
  }

  function createLinearWidget(wrap, { kind, stops, index, fixed, onPreview, onCommit }) {
    const n = stops.length;
    let curIdx = BR.clamp(index || 0, 0, Math.max(0, n - 1));
    let targetEl, updateVisual;

    if (kind === 'pill') {
      const fill = BR.el('div', { class: 'pill-fill' });
      const ticks = BR.el('div', { class: 'pill-ticks' });
      const thumb = BR.el('div', { class: 'pill-thumb' });
      targetEl = BR.el('div', { class: 'pill-track' + (fixed ? ' is-fixed' : '') }, fill, ticks, thumb);
      if (!fixed) {
        for (let i = 0; i < n; i++) {
          const f = n > 1 ? i / (n - 1) : 0.5;
          const tk = BR.el('span', { class: 'pill-tick' });
          tk.style.left = `calc(13px + (100% - 26px) * ${f})`;
          ticks.append(tk);
        }
      }
      updateVisual = (frac) => {
        const f = fixed ? 0.5 : BR.clamp(frac, 0, 1);
        thumb.style.left = `calc(13px + (100% - 26px) * ${f})`;
        fill.style.width = fixed ? '0px' : `calc(26px + (100% - 26px) * ${f})`;
      };
    } else if (kind === 'notch') {
      const fill = BR.el('div', { class: 'notch-fill' });
      const rail = BR.el('div', { class: 'notch-rail' }, fill);
      const dots = [];
      if (!fixed) {
        for (let i = 0; i < n; i++) {
          const d = BR.el('span', { class: 'notch-dot' });
          d.style.left = `${(n > 1 ? i / (n - 1) : 0.5) * 100}%`;
          rail.append(d);
          dots.push(d);
        }
      }
      const thumb = BR.el('div', { class: 'notch-thumb' });
      targetEl = BR.el('div', { class: 'notch-stage' + (fixed ? ' is-fixed' : '') }, rail, thumb);
      updateVisual = (frac, snapIdx) => {
        const f = fixed ? 0.5 : BR.clamp(frac, 0, 1);
        fill.style.width = fixed ? '0%' : `${f * 100}%`;
        thumb.style.left = `calc(6px + (100% - 12px) * ${f})`;
        dots.forEach((d, i) => d.classList.toggle('lit', !fixed && i <= snapIdx));
      };
    } else {
      // 'wave' — 08 · Magnetic Wave Ticks (19 equalizer bars)
      const BARS = 19;
      targetEl = BR.el('div', { class: 'wave-stage' + (fixed ? ' is-fixed' : '') });
      const bars = Array.from({ length: BARS }, () => {
        const b = BR.el('span', { class: 'wave-bar' });
        targetEl.append(b);
        return b;
      });
      updateVisual = (frac) => {
        const f = fixed ? 0.5 : BR.clamp(frac, 0, 1);
        const pos = f * (BARS - 1);
        bars.forEach((b, i) => {
          const dist = Math.abs(i - pos);
          const wave = Math.exp(-(dist * dist) / 4.2);
          const h = 7 + wave * 17 + (i % 6 === 0 ? 2 : 0);
          b.style.height = h.toFixed(1) + 'px';
          if (fixed) {
            b.style.background = 'var(--pill-tick-faint)';
            b.style.boxShadow = 'none';
          } else if (dist < 0.75) {
            b.style.background = 'var(--pill-accent)';
            b.style.boxShadow = '0 0 8px var(--pill-glow)';
          } else if (i <= Math.round(pos)) {
            b.style.background = 'color-mix(in srgb, var(--pill-accent) 55%, var(--pill-tick))';
            b.style.boxShadow = 'none';
          } else {
            b.style.background = 'var(--pill-tick-faint)';
            b.style.boxShadow = 'none';
          }
        });
      };
      if (!fixed) {
        targetEl.addEventListener('pointermove', (e) => {
          if (targetEl.classList.contains('is-dragging')) return;
          const r = targetEl.getBoundingClientRect();
          const hf = BR.clamp((e.clientX - r.left - 8) / Math.max(1, r.width - 16), 0, 1);
          updateVisual(hf, curIdx);
        });
        targetEl.addEventListener('pointerleave', () => {
          if (!targetEl.classList.contains('is-dragging')) {
            updateVisual(n > 1 ? curIdx / (n - 1) : 0.5, curIdx);
          }
        });
      }
    }

    const pad = kind === 'pill' ? 13 : kind === 'notch' ? 6 : 8;
    const sub = fixed ? null : makeSublabels(stops, (i) => {
      setIndex(i);
      onCommit(i);
    });
    const syncAria = bindLinearInput(
      targetEl, pad, stops, fixed, () => curIdx,
      (f, s) => updateVisual(f, s),
      onPreview,
      (next) => { curIdx = next; sub?.sync(next); onCommit(next); }
    );

    function setIndex(idx) {
      curIdx = BR.clamp(idx, 0, Math.max(0, n - 1));
      syncAria(curIdx);
      updateVisual(n > 1 ? curIdx / (n - 1) : 0.5, curIdx);
      sub?.sync(curIdx);
    }

    wrap.append(targetEl);
    if (fixed) wrap.append(BR.el('div', { class: 'pill-fixed', text: 'Fixed: this model has no effort levels' }));
    else wrap.append(sub.row);
    setIndex(curIdx);

    return {
      focus: () => targetEl.focus({ preventScroll: true }),
      setIndex,
      get index() { return curIdx; },
    };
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
    const pillWrap = BR.el('div', { class: 'ef-wrap', 'data-style': 'pill' });
    const notchWrap = BR.el('div', { class: 'ef-wrap', 'data-style': 'notch' });
    const waveWrap = BR.el('div', { class: 'ef-wrap', 'data-style': 'wave' });
    const card = BR.el('section', { class: 'effort' }, header, pop, stage, pillWrap, notchWrap, waveWrap);
    root.append(card);

    let alive = true;
    let aim = { aiming: false, predicted: -1 };
    let activeIdx = tiers.index;
    const stops = tiers.stops;
    const curStyle = () => {
      const s = BR.settings.effortStyle;
      return (s === 'pill' || s === 'notch' || s === 'wave') ? s : 'slingshot';
    };
    const isSlingshot = () => curStyle() === 'slingshot';

    const applyPalette = (previewTier = -1) => {
      const key = EFFORT_PALETTES[BR.settings.effortColor] ? BR.settings.effortColor : 'periwinkle';
      const isLight = host.getAttribute('data-theme') === 'light';
      const idxForColor = previewTier >= 0 ? previewTier : activeIdx;
      const [accent, fill, glow] = resolvePalette(key, idxForColor, stops.length, isLight);
      host.style.setProperty('--pill-accent', accent);
      host.style.setProperty('--pill-fill', fill);
      host.style.setProperty('--pill-glow', glow);
    };

    const setHeader = () => {
      if (tiers.fixed) { val.textContent = 'Fixed'; val.classList.remove('aim'); return; }
      const aiming = aim.aiming && aim.predicted >= 0;
      const curName = stops[activeIdx] ? stops[activeIdx].long : '';
      val.textContent = aiming ? (isSlingshot() ? '\u2192 ' + stops[aim.predicted].long : stops[aim.predicted].long) : curName;
      val.classList.toggle('aim', aiming);
      if (isSlingshot()) host.style.setProperty('--br-accent', stage.style.getPropertyValue('--br-accent'));
      else applyPalette(aiming ? aim.predicted : -1);
    };

    const syncAllIndices = (i) => {
      activeIdx = i;
      if (game.index !== i) game.setIndex(i);
      widgets.pill.setIndex(i);
      widgets.notch.setIndex(i);
      widgets.wave.setIndex(i);
    };

    const game = new EmberGame.SlingshotGame(stage, {
      settings: BR.settings,
      onCommit(i) {
        syncAllIndices(i);
        commit(stops[i]);
        setHeader();
      },
      onAim(a) { aim = a; setHeader(); },
      onEvent(type, data) { BR.emit(type, data); },
    });
    game.setStops(stops.map((st) => ({ short: st.short, long: st.long, disabled: st.disabled })), tiers.index, !!tiers.fixed);

    const makeLinearOpts = () => ({
      stops,
      index: tiers.index,
      fixed: !!tiers.fixed,
      onPreview(aiming, pred) { aim = { aiming, predicted: pred }; setHeader(); },
      onCommit(i) {
        syncAllIndices(i);
        commit(stops[i]);
        setHeader();
      },
    });
    const widgets = {
      pill: createLinearWidget(pillWrap, { kind: 'pill', ...makeLinearOpts() }),
      notch: createLinearWidget(notchWrap, { kind: 'notch', ...makeLinearOpts() }),
      wave: createLinearWidget(waveWrap, { kind: 'wave', ...makeLinearOpts() }),
    };

    const syncMode = () => {
      const s = curStyle();
      const simple = s !== 'slingshot';
      card.classList.toggle('is-pill', simple);
      stage.hidden = simple;
      pillWrap.hidden = s !== 'pill';
      notchWrap.hidden = s !== 'notch';
      waveWrap.hidden = s !== 'wave';
      aim = { aiming: false, predicted: -1 };
      applyPalette();
      setHeader();
      if (!simple) game.refresh();
    };
    syncMode();
    BR.debug.game = game;

    const themeSync = new MutationObserver(() => { if (alive) applyPalette(); });
    themeSync.observe(host, { attributes: true, attributeFilter: ['data-theme'] });
    BR.onSetting((k) => {
      if (!alive) return;
      if (k === 'effortStyle') syncMode();
      else if (k === 'effortColor') applyPalette();
    });

    // ---- gear popover (Sound / Calm / Koi, Cat, Aim guide, Style, Color)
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
      segRow('Style', 'Switch between Slingshot game and everyday sliders', EFFORT_STYLES, curStyle(), (v) => BR.setSetting('effortStyle', v));

      const colorNow = EFFORT_PALETTES[BR.settings.effortColor] ? BR.settings.effortColor : 'periwinkle';
      const swatches = BR.el('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Color' });
      for (const [k, pal] of Object.entries(EFFORT_PALETTES)) {
        const on = colorNow === k;
        const sw = BR.el('button', {
          type: 'button',
          role: 'radio',
          'aria-checked': String(on),
          'aria-label': pal.label,
          title: pal.label,
          'data-v': k,
          class: 'swatch' + (on ? ' on' : ''),
        });
        sw.style.background = pal.ramp
          ? 'linear-gradient(135deg, #38bdf8, #fbbf24, #fb7185)'
          : pal.dark[0];
        sw.addEventListener('click', () => { BR.setSetting('effortColor', k); renderPop(); });
        swatches.append(sw);
      }
      pop.append(BR.el('div', { class: 'aimrow', title: 'Accent palette for everyday sliders' }, BR.el('span', { text: 'Color' }), swatches));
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
      focus: () => {
        const s = curStyle();
        return s === 'slingshot' ? stage.focus({ preventScroll: true }) : widgets[s].focus();
      },
      state: () => {
        const s = curStyle();
        return {
          index: s === 'slingshot' ? game.index : widgets[s].index,
          phase: s === 'slingshot' ? game.state : 'idle',
          style: s,
          color: BR.settings.effortColor,
          stops: stops.map((x) => x.short),
          golden: game.golden,
          streak: game.streak,
          width: game.W,
        };
      },
      destroy() {
        alive = false;
        themeSync.disconnect();
        game.destroy();
        BR.dropHost(host);
        if (BR.debug.game === game) BR.debug.game = null;
      },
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

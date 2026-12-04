// Bright Rainbow — slingshot thinking-effort slider inside the Model Selector panel.
// Pure DOM + SVG. Event-driven while aiming, rAF only during flight/impact/hops, 0 fps idle.

const EffortSlider = (() => {
  const PANEL = '[data-testid="model-selector-panel"]';
  const TRIGGER = '[data-testid="model-selector-trigger"]';
  const TRACK_Y = 56;            // headroom above the rail (arc apex <= 50)
  const BELOW = 24;              // room under the rail
  const STAGE_H = TRACK_Y + BELOW;
  const DRAG_PX = 6;
  const MAX_PULL = 74;
  const SOFTNESS = 56;
  const SPARKS = [[0.15, 14], [0.92, 11.5], [1.72, 15], [2.48, 12], [3.25, 14.5], [4.02, 11], [4.82, 15.5], [5.58, 12.5]];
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

  // ---------- View ----------
  function createView(tiers) {
    const { host, root } = BR.shadowHost('effort', CSS.effort);
    const stops = tiers.stops;
    let index = tiers.index;
    let w = 300;
    let anim = null, raf = 0, drag = null, hover = false;
    const n = stops.length;

    const lbl = BR.el('span', { class: 'lbl', text: 'Thinking effort' });
    const val = BR.el('span', { class: 'val' });
    const header = BR.el('div', { class: 'hdr' }, lbl, val);

    const fill = BR.el('div', { class: 'fill' });
    const rail = BR.el('div', { class: 'rail' }, fill);
    const dots = stops.map(() => { const d = BR.el('span', { class: 'dot' }); rail.append(d); return d; });
    const hit = BR.el('div', { class: 'hit' }, rail);
    const thumb = BR.el('button', { class: 'thumb', type: 'button', tabindex: '-1', 'aria-hidden': 'true' });

    const svg = BR.svg('svg', { class: 'ov', 'aria-hidden': 'true' });
    const arc = Array.from({ length: 22 }, () => svg.appendChild(BR.svg('circle', { class: 'arc' })));
    const tick = svg.appendChild(BR.svg('rect', { class: 'tick', width: 2, height: 12, rx: 1 }));
    const tickLbl = svg.appendChild(BR.svg('text', { class: 'ticklbl' }));
    const tethers = [0, 1].map(() => svg.appendChild(BR.svg('line', { class: 'tether' })));
    const orbHalo = svg.appendChild(BR.svg('circle', { class: 'orbhalo', r: 8.5 }));
    const orb = svg.appendChild(BR.svg('circle', { class: 'orb', r: 5.5 }));
    const proj = [['p1', 10.5], ['p2', 6], ['p3', 3.5]].map(([c, r]) => svg.appendChild(BR.svg('circle', { class: c, r })));
    const ring = svg.appendChild(BR.svg('circle', { class: 'ring' }));
    const sparks = SPARKS.map(() => svg.appendChild(BR.svg('circle', { class: 'spark' })));
    const iCore = svg.appendChild(BR.svg('circle', { class: 'icore' }));
    const iKnob = svg.appendChild(BR.svg('circle', { class: 'knob' }));
    const kHalo = svg.appendChild(BR.svg('circle', { class: 'khalo', r: 9 }));
    const knob = svg.appendChild(BR.svg('circle', { class: 'knob' }));

    const stage = BR.el('div', { class: 'stage', role: 'slider', tabindex: tiers.fixed ? '-1' : '0', 'aria-label': 'Thinking effort' }, hit, svg, thumb);
    stage.style.height = STAGE_H + 'px';
    hit.style.top = (TRACK_Y - 10) + 'px';
    const labels = BR.el('div', { class: 'labels' });
    const stopBtns = stops.map((s, i) => {
      const b = BR.el('button', { class: 'stop', type: 'button', text: s.short, disabled: s.disabled });
      b.addEventListener('click', (e) => { e.stopPropagation(); hopTo(i); });
      labels.append(b);
      return b;
    });

    const card = BR.el('div', { class: 'card' + (tiers.fixed ? ' is-fixed' : '') }, header, stage, labels);
    root.append(card);

    const xOf = (i) => (n > 1 ? (i / (n - 1)) * w : w / 2);
    const nearest = (x) => {
      let best = index, bd = Infinity;
      stops.forEach((s, i) => { if (s.disabled) return; const d = Math.abs(BR.clamp(x, 0, w) - xOf(i)); if (d < bd) { bd = d; best = i; } });
      return best;
    };
    const apexFor = (dist, scale = 1) => (dist < 3 ? 0 : Math.min(50, Math.min(34, Math.max(14, dist * 0.14)) * scale));
    const bez = (x0, cx, cy, x2, t) => {
      const m = 1 - t;
      return { x: m * m * x0 + 2 * m * t * cx + t * t * x2, y: m * m * TRACK_Y + 2 * m * t * cy + t * t * TRACK_Y };
    };

    function draw() {
      const a = anim;
      const phase = a ? a.phase : 'idle';
      const restX = xOf(index);
      const traj = a && a.traj;
      const aimFly = phase === 'aiming' || (phase === 'flying' && traj);
      const active = aimFly || phase === 'impact';
      const fillX = phase === 'aiming' || phase === 'flying' ? a.originX : phase === 'impact' ? a.targetX : restX;

      val.textContent = tiers.fixed ? 'Fixed' : (active && traj ? stops[a.targetIdx].long : stops[index] ? stops[index].long : '');
      val.classList.toggle('is-active', !!(active && traj));
      fill.style.width = BR.clamp(fillX, 0, w) + 'px';
      fill.classList.toggle('is-dim', !!aimFly);
      dots.forEach((d, i) => {
        const x = xOf(i);
        d.style.left = x + 'px';
        const reached = x <= fillX + 0.5;
        d.classList.toggle('is-reached', reached);
        d.classList.toggle('is-dim', reached && !!aimFly);
      });
      stopBtns.forEach((b, i) => {
        b.classList.toggle('is-selected', i === index);
        b.classList.toggle('is-target', !!(a && traj && (phase === 'aiming' || phase === 'flying') && a.targetIdx === i));
      });
      stage.setAttribute('aria-valuemin', '0');
      stage.setAttribute('aria-valuemax', String(Math.max(0, n - 1)));
      stage.setAttribute('aria-valuenow', String(index));
      stage.setAttribute('aria-valuetext', stops[index] ? stops[index].long : 'Fixed');
      thumb.style.left = restX + 'px';
      thumb.classList.toggle('is-grabbing', phase === 'aiming');

      // Arc preview while aiming.
      let used = 0;
      if (phase === 'aiming' && traj) {
        const dist = Math.abs(a.targetX - a.originX);
        const count = Math.round(BR.clamp(dist / 11.5, 9, 22));
        const midX = (a.originX + a.targetX) / 2, cy = TRACK_Y - 2 * a.apex;
        for (let i = 1; i < count && used < arc.length; i++, used++) {
          const t = i / count, pt = bez(a.originX, midX, cy, a.targetX, t), e = Math.sin(Math.PI * t);
          BR.attrs(arc[used], { cx: pt.x, cy: pt.y, r: (1.08 + 0.25 * e).toFixed(2), opacity: (0.2 + 0.36 * e).toFixed(3) });
          BR.show(arc[used], true);
        }
      }
      for (let i = used; i < arc.length; i++) BR.show(arc[i], false);

      const showTick = !!(a && traj && (phase === 'aiming' || phase === 'flying'));
      BR.show(tick, showTick); BR.show(tickLbl, showTick);
      if (showTick) {
        BR.attrs(tick, { x: a.targetX - 1, y: TRACK_Y - 6 });
        const anchor = a.targetX < 14 ? 'start' : a.targetX > w - 14 ? 'end' : 'middle';
        BR.attrs(tickLbl, { x: BR.clamp(a.targetX, 0, w), y: TRACK_Y - 12, 'text-anchor': anchor });
        tickLbl.textContent = stops[a.targetIdx].short;
      }

      const showTether = !!(a && a.tetherVisible);
      tethers.forEach((t, i) => {
        BR.show(t, showTether);
        if (showTether) BR.attrs(t, { x1: BR.clamp(a.originX + (i ? 11 : -11), 0, w), y1: TRACK_Y, x2: a.tx, y2: a.ty });
      });

      const showOrb = phase === 'aiming' || (phase === 'flying' && !traj);
      BR.show(orbHalo, phase === 'aiming'); BR.show(orb, showOrb);
      if (showOrb) {
        const ox = phase === 'aiming' ? a.orbX : a.tx, oy = phase === 'aiming' ? a.orbY : a.ty;
        BR.attrs(orbHalo, { cx: ox, cy: oy }); BR.attrs(orb, { cx: ox, cy: oy });
      }

      const showProj = phase === 'flying' && traj;
      proj.forEach((c) => { BR.show(c, showProj); if (showProj) BR.attrs(c, { cx: a.px, cy: a.py }); });

      const showImpact = phase === 'impact';
      BR.show(ring, showImpact); BR.show(iCore, showImpact); BR.show(iKnob, showImpact);
      sparks.forEach((s) => BR.show(s, showImpact));
      if (showImpact) {
        const p = a.p, ease = 1 - Math.pow(1 - p, 2.2);
        BR.attrs(ring, { cx: a.targetX, cy: TRACK_Y, r: 5.5 + 11.5 * ease, 'stroke-width': Math.max(0.5, 1.8 - 1.2 * p), opacity: ((1 - p) * 0.8).toFixed(3) });
        SPARKS.forEach(([ang, dist], i) => {
          const d = dist * ease;
          BR.attrs(sparks[i], { cx: a.targetX + Math.cos(ang) * d, cy: TRACK_Y + Math.sin(ang) * d + 3.2 * p * p, r: Math.max(0.45, 1.65 * (1 - 0.65 * p)), opacity: (1 - p).toFixed(3) });
        });
        BR.attrs(iCore, { cx: a.targetX, cy: TRACK_Y, r: 5.8 - 0.8 * ease, opacity: ((1 - p) * 0.85).toFixed(3) });
        BR.attrs(iKnob, { cx: a.targetX, cy: TRACK_Y, r: 3.5 + 1.5 * ease });
      }

      const idle = phase === 'idle';
      BR.show(knob, idle); BR.show(kHalo, idle && hover && !tiers.fixed);
      if (idle) {
        BR.attrs(knob, { cx: restX, cy: TRACK_Y, r: hover && !tiers.fixed ? 5.4 : 5 });
        BR.attrs(kHalo, { cx: restX, cy: TRACK_Y });
      }
    }

    function stopLoop() {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      BR.debug.rafActive = false;
    }

    function loop(tick) {
      stopLoop();
      BR.debug.rafActive = true;
      const step = (now) => {
        if (!BR.alive) return stopLoop();
        const more = tick(now);
        draw();
        if (more) raf = requestAnimationFrame(step); else { raf = 0; BR.debug.rafActive = false; }
      };
      raf = requestAnimationFrame(step);
    }

    function launch({ originX, targetIdx, orbX, orbY, withTether, apexScale = 1 }) {
      const targetX = xOf(targetIdx);
      const dist = Math.abs(targetX - originX);
      const traj = dist >= 3;
      const apex = apexFor(dist, apexScale);
      const snapMs = withTether ? 165 : 0;
      const flightMs = traj ? BR.clamp(245 + dist * 0.52, 255, 410) : 0;
      const impactMs = traj ? 330 : 0;
      const t0 = performance.now();
      let committed = false;

      loop((now) => {
        const el = now - t0;
        let tetherVisible = false, tx = originX, ty = TRACK_Y;
        if (withTether && el < snapMs) {
          const p = el / snapMs, spring = Math.exp(-5.4 * p) * Math.cos(p * Math.PI * 2.5);
          tetherVisible = true;
          tx = originX + (orbX - originX) * spring;
          ty = TRACK_Y + (orbY - TRACK_Y) * spring;
        }
        if (!traj) {
          if (el < snapMs) { anim = { phase: 'flying', originX, targetX: originX, targetIdx: index, traj: false, tetherVisible: true, tx, ty }; return true; }
          anim = null; return false;
        }
        if (el < flightMs) {
          const u = BR.clamp(el / flightMs, 0, 1), e = 1 - Math.pow(1 - u, 1.15);
          const pt = bez(originX, (originX + targetX) / 2, TRACK_Y - 2 * apex, targetX, e);
          anim = { phase: 'flying', originX, targetX, targetIdx, traj, apex, tetherVisible, tx, ty, px: pt.x, py: pt.y };
          return true;
        }
        if (!committed) { // touchdown: commit immediately
          committed = true;
          index = targetIdx;
          commit(stops[targetIdx]);
        }
        const ie = el - flightMs;
        if (ie < impactMs) { anim = { phase: 'impact', originX: targetX, targetX, targetIdx, traj, p: BR.clamp(ie / impactMs, 0, 1) }; return true; }
        anim = null;
        return false;
      });
    }

    function hopTo(i) {
      if (tiers.fixed || !stops[i] || stops[i].disabled || drag) return;
      if (i === index && !anim) return;
      const originX = xOf(index);
      launch({ originX, targetIdx: i, orbX: originX, orbY: TRACK_Y, withTether: false, apexScale: 0.78 });
    }

    function pull(e) {
      const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      const raw = Math.hypot(dx, dy);
      const damped = MAX_PULL * (raw / (raw + SOFTNESS));
      const odx = raw > 0 ? (dx / raw) * damped : 0;
      const ody = raw > 0 ? (dy / raw) * damped : 0;
      const gain = w / (MAX_PULL * 0.62);
      const targetIdx = nearest(drag.originX - odx * gain);
      return {
        raw, targetIdx,
        orbX: BR.clamp(drag.originX + odx, -6, w + 6),
        orbY: BR.clamp(TRACK_Y + ody, TRACK_Y - 50, TRACK_Y + BELOW - 2), // stay inside reserved headroom
      };
    }

    thumb.addEventListener('pointerdown', (e) => {
      if (tiers.fixed) return;
      e.preventDefault(); e.stopPropagation();
      stopLoop(); anim = null;
      thumb.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, originX: xOf(index), aiming: false };
      stage.focus({ preventScroll: true });
    });
    thumb.addEventListener('pointermove', (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const p = pull(e);
      if (!drag.aiming) { if (p.raw <= DRAG_PX) return; drag.aiming = true; }
      const targetX = xOf(p.targetIdx), dist = Math.abs(targetX - drag.originX);
      anim = { phase: 'aiming', originX: drag.originX, targetX, targetIdx: p.targetIdx, traj: dist >= 3, apex: apexFor(dist), orbX: p.orbX, orbY: p.orbY, tetherVisible: true, tx: p.orbX, ty: p.orbY };
      draw();
    });
    const release = (e, cancelled) => {
      if (!drag || drag.id !== e.pointerId) return;
      const d = drag;
      if (thumb.hasPointerCapture(e.pointerId)) thumb.releasePointerCapture(e.pointerId);
      if (!d.aiming || cancelled) { drag = null; anim = null; draw(); return; }
      const p = pull(e);
      drag = null;
      launch({ originX: d.originX, targetIdx: p.targetIdx, orbX: p.orbX, orbY: p.orbY, withTether: true });
    };
    thumb.addEventListener('pointerup', (e) => release(e, false));
    thumb.addEventListener('pointercancel', (e) => release(e, true));
    thumb.addEventListener('pointerenter', () => { hover = true; if (!anim) draw(); });
    thumb.addEventListener('pointerleave', () => { hover = false; if (!anim) draw(); });

    hit.addEventListener('click', (e) => {
      if (anim && anim.phase === 'aiming') return;
      const x = e.clientX - rail.getBoundingClientRect().left;
      if (Math.abs(x - xOf(index)) < 10) return;
      hopTo(nearest(x));
    });

    // Keep the host menu from treating our keys/pointer as menu navigation or typeahead.
    stage.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' || e.key === 'Tab') return;
      e.stopPropagation();
      const keys = { ArrowLeft: -1, ArrowRight: 1, Home: -99, End: 99 };
      if (!(e.key in keys) || tiers.fixed) return;
      e.preventDefault();
      let i = index;
      const dir = keys[e.key];
      if (Math.abs(dir) === 99) {
        const order = dir < 0 ? stops.map((_, k) => k) : stops.map((_, k) => n - 1 - k);
        i = order.find((k) => !stops[k].disabled) ?? index;
      } else {
        for (let k = index + dir; k >= 0 && k < n; k += dir) if (!stops[k].disabled) { i = k; break; }
      }
      hopTo(i);
    });
    card.addEventListener('pointerdown', (e) => e.stopPropagation());
    card.addEventListener('pointermove', (e) => e.stopPropagation());

    // Centre labels under their stop, but nudge edge labels so they never leave the card padding.
    function layoutLabels() {
      stopBtns.forEach((b, i) => {
        const bw = b.offsetWidth, x = xOf(i);
        b.style.left = BR.clamp(x - bw / 2, -14, w + 14 - bw) + 'px';
      });
    }

    const ro = new ResizeObserver(() => {
      const nw = rail.getBoundingClientRect().width;
      if (nw > 20 && Math.abs(nw - w) > 0.5) { w = nw; layoutLabels(); if (!anim) draw(); }
    });
    ro.observe(rail);

    draw();
    return {
      host,
      focus: () => stage.focus({ preventScroll: true }),
      state: () => ({ index, phase: anim ? anim.phase : 'idle', width: w, stops: stops.map((s) => s.short) }),
      destroy() { stopLoop(); ro.disconnect(); BR.dropHost(host); },
    };
  }

  // ---------- Mount lifecycle ----------
  let mounted = null;
  let mountedPanel = null;
  let watchedTrigger = null;
  let trigObs = null;

  function unmount() {
    if (mounted) mounted.destroy();
    mounted = null; mountedPanel = null; handles = null;
  }

  function tryMount() {
    const panel = document.querySelector(PANEL);
    if (!panel) { if (mounted) unmount(); return false; }
    if (mounted && mountedPanel === panel && panel.contains(mounted.host)) return true;
    unmount();
    const tiers = readTiers();
    if (!tiers) return false;
    mounted = createView(tiers);
    mountedPanel = panel;
    panel.insertBefore(mounted.host, panel.firstChild);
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

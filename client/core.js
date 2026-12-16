// Bright Rainbow — shared runtime for the injected payload.
// Runs inside the daemon-built IIFE; `VERSION` and `CSS` are provided by the wrapper.
// Rules: no innerHTML/eval, no global document observers, every listener/timer is
// registered through BR so destroy() can tear everything down.

const BR = {
  version: VERSION,
  alive: true,
  cleanups: [],
  hosts: new Set(),
  debug: { rafActive: false, commits: [], quotaFetches: 0, errors: [] },
};

BR.onCleanup = (fn) => BR.cleanups.push(fn);

BR.listen = (target, type, fn, opts) => {
  target.addEventListener(type, fn, opts);
  BR.onCleanup(() => target.removeEventListener(type, fn, opts));
};

BR.every = (fn, ms) => {
  const id = setInterval(() => { if (!document.hidden) BR.safe(fn); }, ms);
  BR.onCleanup(() => clearInterval(id));
};

BR.safe = (fn, ...args) => {
  try { return fn(...args); } catch (err) {
    BR.debug.errors.push(String(err && err.stack || err).slice(0, 400));
    if (BR.debug.errors.length > 20) BR.debug.errors.shift();
    return undefined;
  }
};

BR.clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

// Element builders (never innerHTML).
BR.el = (tag, attrs, ...kids) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids) if (kid) node.append(kid);
  return node;
};

const SVG_NS = 'http://www.w3.org/2000/svg';
BR.svg = (tag, attrs) => {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') node.setAttribute('class', v);
    else node.setAttribute(k, String(v));
  }
  return node;
};

// Antigravity's own Material Symbols (copied from its bundle: SettingsRoundedIcon,
// SmartToyIcon), so our buttons wear the exact icons the app itself uses.
const ICONS = {
  settings: 'M435.69-100q-20.46,0-35.35-13.58T382.23-147l-9.77-74.85q-16.08-5.38-32.96-15.08t-30.19-20.77L240-228.23q-18.85,8.31-37.88,1.62t-29.58-24.31l-45.08-78.15q-10.54-17.61-6.08-37.27t20.46-32.42l59.92-45q-1.38-8.92-1.96-17.92t-0.58-17.92q0-8.54 0.58-17.35t1.96-19.27l-59.92-45q-16-12.77-20.27-32.61t6.27-37.46l44.69-77q10.54-17.23 29.58-24.11T240-731l68.92,29.08q14.46-11.46 30.89-20.96t32.27-15.27L382.23-813q3.23-19.85 18.11-33.42T435.69-860h88.61q20.46,0 35.35,13.58T577.77-813l9.77,75.23q18,6.54 32.58,15.27t29.42,20.58L720.39-731q18.85-8.31 37.88-1.42t29.58,24.11l44.69,77.38q10.54,17.61 6.08,37.27t-20.46,32.42l-61.46,46.15q2.15,9.69 2.35,18.12T759.23-480q0,8.15-0.38,16.58t-2.77,19.27l60.31,45.39q16,12.77 20.65,32.42t-5.88,37.27l-45.31,77.77Q775.31-233.69 756.08-227T718-228.62l-68.46-29.46q-14.85,11.85-30.31,20.96t-31.69,14.88L577.77-147q-3.23,19.85-18.11,33.42T524.31-100H435.69ZM440-160h78.62L533-267.15q30.62-8 55.96-22.73t48.88-37.88L737.23-286l39.38-68l-86.77-65.38q5-15.54 6.81-30.46T698.46-480q0-15.62-1.81-30.15t-6.81-29.69L777.38-606L738-674L637.46-631.62q-20.08-21.46-48.12-37.92t-56.73-23.31L520-800H440.62L427.38-693.23q-30.62,7.23-56.54,22.15t-49.46,38.46L222-674l-39.38,68L269-541.62q-5,14.23-7,29.62t-2,32.38Q260-464 262-449t6.62,29.62l-86,65.38L222-286l99-42q22.77,23.38 48.69,38.31T427-266.77L440-160Zm40.46-200q49.92,0 84.96-35.04T600.46-480t-35.04-84.96T480.46-600q-50.54,0-85.27,35.04T360.46-480t34.73,84.96T480.46-360ZM480-480Z',
  smart_toy: 'M180-380q-41.92,0-70.96-29.04T80-480t29.04-70.96T180-580v-87.69q0-29.83 21.24-51.07T252.31-740H380q0-41.92 29.04-70.96T480-840t70.96,29.04T580-740H707.69q29.83,0 51.07,21.24T780-667.69V-580q41.92,0 70.96,29.04T880-480t-29.04,70.96T780-380v167.69q0,29.83-21.24,51.07T707.69-140H252.31q-29.83,0-51.07-21.24T180-212.31V-380Zm215.38-84.57Q410-479.14 410-499.95t-14.57-35.43T360.05-550t-35.43,14.57T310-500.05t14.57,35.43T359.95-450t35.43-14.57Zm240,0Q650-479.14 650-499.95t-14.57-35.43T600.05-550t-35.43,14.57T550-500.05t14.57,35.43T599.95-450t35.43-14.57ZM330-290H630v-60H330v60Zm-77.69,90H707.69q5.39,0 8.85-3.46t3.46-8.85V-667.69q0-5.39-3.46-8.85T707.69-680H252.31q-5.39,0-8.85,3.46T240-667.69v455.38q0,5.39 3.46,8.85t8.85,3.46ZM480-440Z',
};
BR.icon = (name, cls) => {
  const s = BR.svg('svg', { viewBox: '0 -960 960 960', fill: 'currentColor', 'aria-hidden': 'true', class: cls || 'ic' });
  s.append(BR.svg('path', { d: ICONS[name] }));
  return s;
};

BR.attrs = (node, map) => { for (const k in map) node.setAttribute(k, map[k]); };
BR.show = (node, on) => { node.style.display = on ? '' : 'none'; };

// Theme detection: Antigravity puts theme classes on <body> ("theme-dark dark").
BR.theme = () => {
  const c = (document.body.className + ' ' + document.documentElement.className).toLowerCase();
  if (/\b(theme-light|light-theme|light)\b/.test(c)) return 'light';
  if (/\b(theme-dark|dark-theme|dark)\b/.test(c)) return 'dark';
  return matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
};

// Shadow DOM host with a constructable stylesheet: host page styles can't leak in, ours can't leak out.
BR.shadowHost = (name, css) => {
  const host = document.createElement('bright-rainbow-' + name);
  host.setAttribute('data-bright-rainbow', name);
  host.setAttribute('data-theme', BR.theme());
  const root = host.attachShadow({ mode: 'open' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  root.adoptedStyleSheets = [sheet];
  BR.hosts.add(host);
  return { host, root };
};

BR.dropHost = (host) => { if (host) { host.remove(); BR.hosts.delete(host); } };

// Keep host themes in sync — observe only class attributes on <html>/<body>.
{
  const themeObs = new MutationObserver(() => {
    const t = BR.theme();
    for (const h of BR.hosts) if (h.getAttribute('data-theme') !== t) h.setAttribute('data-theme', t);
  });
  themeObs.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] });
  BR.onCleanup(() => themeObs.disconnect());
}

// React internals: read the fiber attached to a DOM node.
BR.fiberOf = (node) => {
  if (!node) return null;
  for (const k of Object.keys(node)) if (k.startsWith('__reactFiber$')) return node[k];
  return null;
};

// Breadth-first walk of the current React tree. visit(fiber) returns a truthy value to stop with it.
BR.walkFibers = (visit, limit = 12000) => {
  const rootEl = document.getElementById('root') || document.body.firstElementChild;
  let start = null;
  for (const node of [rootEl, document.body.firstElementChild]) {
    if (!node) continue;
    const k = Object.keys(node).find((x) => x.startsWith('__reactContainer$') || x.startsWith('__reactFiber$'));
    if (k) { start = node[k]; break; }
  }
  if (start && start.stateNode && start.stateNode.current) start = start.stateNode.current;
  const queue = start ? [start] : [];
  for (let seen = 0; queue.length && seen < limit; seen++) {
    const f = queue.shift();
    const hit = BR.safe(visit, f);
    if (hit) return hit;
    if (f.child) queue.push(f.child);
    if (f.sibling) queue.push(f.sibling);
  }
  return null;
};

// First fiber props object that matches.
BR.findProps = (match, limit = 6000) => BR.walkFibers((f) => { const p = f.memoizedProps; return p && typeof p === 'object' && match(p) ? p : null; }, limit);

// The values a function component's hooks hold (useState, useReducer, useMemo, ...).
BR.hookStates = (fiber) => {
  const out = [];
  let s = fiber.memoizedState;
  for (let i = 0; s && typeof s === 'object' && 'memoizedState' in s && i < 16; i++, s = s.next) out.push(s.memoizedState);
  return out;
};

// The app's Redux store (cached weakly; re-found if the app remounts).
{
  let ref = null, missAt = 0;
  BR.store = () => {
    const s = ref && ref.deref();
    if (s) return s;
    if (Date.now() - missAt < 10000) return null;
    const p = BR.findProps((x) => x.store && typeof x.store.getState === 'function');
    if (p) { ref = new WeakRef(p.store); return p.store; }
    missAt = Date.now();
    return null;
  };
}

// Persistent state. localStorage alone can't hold it: Antigravity's page origin includes a port
// that changes every launch, so storage starts empty each time. The daemon passes the saved file in
// as window.__brightRainbowSaved and writes it back when we call window.__brightRainbowSave.
// localStorage stays as a same-launch fallback (and for running without the daemon).
{
  const LS = 'bright-rainbow:state';
  let saved = window.__brightRainbowSaved;
  if (!saved || typeof saved !== 'object' || !Object.keys(saved).length) {
    try { saved = JSON.parse(localStorage.getItem(LS) || 'null'); } catch { saved = null; }
  }
  if (!saved || typeof saved !== 'object') {
    // One-time migration from the old per-key storage.
    saved = {};
    try {
      const s = JSON.parse(localStorage.getItem('bright-rainbow:settings') || 'null');
      if (s && typeof s === 'object') saved.settings = s;
      const c = localStorage.getItem('bright-rainbow:cat-right');
      if (c !== null && Number.isFinite(Number(c))) saved.cat = { mode: 'composer', off: Number(c) };
    } catch {}
  }
  BR.saved = saved;
  let timer = 0;
  const flush = () => {
    clearTimeout(timer); timer = 0;
    const json = JSON.stringify(BR.saved);
    try { localStorage.setItem(LS, json); } catch {}
    try { if (typeof window.__brightRainbowSave === 'function') window.__brightRainbowSave(json); } catch {}
    BR.debug.saves = (BR.debug.saves || 0) + 1;
  };
  BR.persist = (key, value) => { BR.saved[key] = value; clearTimeout(timer); timer = setTimeout(flush, 250); };
  BR.onCleanup(() => { if (timer) flush(); });
}

// User-facing settings (the gear in the effort card).
{
  const SAVED_KEYS = ['sound', 'calm', 'cat', 'catColor', 'koi', 'guide', 'effortStyle', 'effortColor'];
  const defaults = { sound: true, calm: false, cat: true, catColor: 'black', koi: true, guide: 'short', effortStyle: 'slingshot', effortColor: 'periwinkle', shake: true, slowmo: true, hitStop: true, gravity: 1 };
  const fromDisk = BR.saved.settings && typeof BR.saved.settings === 'object' ? BR.saved.settings : {};
  BR.settings = Object.assign({}, defaults);
  for (const k of SAVED_KEYS) if (k in fromDisk && typeof fromDisk[k] === typeof defaults[k]) BR.settings[k] = fromDisk[k];
  const listeners = new Set();
  BR.setSetting = (k, v) => {
    BR.settings[k] = v;
    BR.persist('settings', Object.fromEntries(SAVED_KEYS.map((x) => [x, BR.settings[x]])));
    for (const fn of listeners) BR.safe(fn, k, v);
  };
  BR.onSetting = (fn) => { listeners.add(fn); BR.onCleanup(() => listeners.delete(fn)); };
}

// Small cross-feature event bus (effort game -> cat, etc.).
{
  const subs = new Set();
  BR.emit = (type, data) => { for (const fn of subs) BR.safe(fn, type, data || {}); };
  BR.on = (fn) => { subs.add(fn); BR.onCleanup(() => subs.delete(fn)); };
}

BR.destroy = () => {
  if (!BR.alive) return;
  BR.alive = false;
  for (const fn of BR.cleanups.splice(0).reverse()) BR.safe(fn);
  for (const h of BR.hosts) h.remove();
  BR.hosts.clear();
  for (const n of document.querySelectorAll('[data-bright-rainbow]')) n.remove();
  if (window.__brightRainbow === BR) delete window.__brightRainbow;
};

window.__brightRainbow = BR;

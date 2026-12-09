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

// User-facing settings (the gear in the effort card). Saved per machine in localStorage.
{
  const KEY = 'bright-rainbow:settings';
  const defaults = { sound: true, calm: false, cat: true, catColor: 'black', koi: true, guide: 'short', shake: true, slowmo: true, hitStop: true, gravity: 1 };
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch {}
  BR.settings = Object.assign({}, defaults, saved);
  const listeners = new Set();
  BR.setSetting = (k, v) => {
    BR.settings[k] = v;
    try { localStorage.setItem(KEY, JSON.stringify({ sound: BR.settings.sound, calm: BR.settings.calm, cat: BR.settings.cat, catColor: BR.settings.catColor, koi: BR.settings.koi, guide: BR.settings.guide })); } catch {}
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

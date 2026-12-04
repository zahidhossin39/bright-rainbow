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

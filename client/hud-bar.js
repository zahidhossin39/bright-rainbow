// Bright Rainbow: composer HUD. Context-window gauge (real per-model window from the conversation's
// contextWindowUsage), 5h/weekly limit cells + tanks (retrieveUserQuotaSummary), the Main Agent chip
// (moved out of the model menu) and Soot the cat. Polls pause while hidden or blurred.

const HudBar = (() => {
  const FOOTER = '.agy-composer-footer, [data-testid="input-box-bottom-toolbar"]';
  const TRIGGER = '[data-testid="model-selector-trigger"]';
  const POLL_MS = 30000;
  const CTX_MS = 4000;
  const STALE_MS = 15000;
  const WIN = { '5h': 5 * 3600e3, weekly: 7 * 86400e3 };

  // ---------- Language Server client (BFS once, cached) ----------
  let lsRef = null;
  let lsMissAt = 0;

  // 2.38 kept the client on a context provider (props.value); 2.39 moved it to
  // props.services.core.cloudCodeService, with copies held in hooks.
  const isLs = (o) => !!o && typeof o === 'object' && typeof o.retrieveUserQuotaSummary === 'function';
  function findClient() {
    const cached = lsRef && lsRef.deref();
    if (cached) return cached;
    if (Date.now() - lsMissAt < STALE_MS) return null;
    const hit = BR.walkFibers((f) => {
      const p = f.memoizedProps;
      if (p && typeof p === 'object') {
        if (isLs(p.value)) return p.value;
        const svc = p.services && p.services.core && p.services.core.cloudCodeService;
        if (isLs(svc)) return svc;
      }
      for (const s of BR.hookStates(f)) { if (isLs(s)) return s; if (Array.isArray(s) && isLs(s[0])) return s[0]; }
      return null;
    }, 6000);
    if (hit) { lsRef = new WeakRef(hit); return hit; }
    lsMissAt = Date.now();
    return null;
  }
  // 2.39's service takes (forceRefresh) and rejects a request object; 2.38's client takes the object.
  async function quotaCall(ls) {
    try { return await ls.retrieveUserQuotaSummary(); } catch { return ls.retrieveUserQuotaSummary({}); }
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

  // ---------- Context window (Antigravity's own numbers, never guessed) ----------
  // Conversation objects carry contextWindowUsage = { estimatedTokensUsed, maxContextTokens, tokenGroups[] }.
  // TokenType: 1 system prompt, 2 tools, 3 rules, 4 MCP tools, 5 skills, 6 subagents, 7 chat, 8 workflows, 9 plugins, 10 flows.
  // Antigravity sends every token group with its own name ("System Prompt", "Mcp Tools", ...).
  // Known types fold into four readable buckets; any type Antigravity adds later is shown under
  // its own name, so nothing here needs updating when the app grows new kinds of context.
  const BUCKETS = { 1: 'System', 3: 'System', 2: 'Tools', 4: 'Tools', 9: 'Tools', 5: 'Skills & agents', 6: 'Skills & agents', 8: 'Skills & agents', 10: 'Skills & agents', 7: 'Conversation' };
  const ORDER = ['System', 'Tools', 'Skills & agents', 'Conversation'];
  const titleCase = (x) => String(x || '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  // "gemini-4-neon-high" -> "Gemini 4 Neon High"
  const prettyModel = (id) => titleCase(id).replace(/\bGpt\b/g, 'GPT').replace(/\bXhigh\b/g, 'XHigh');

  // The agent state of a conversation: { conversationId, contextWindowUsage, executorMetadata, ... }.
  const agentStateIn = (o) => {
    if (!o || typeof o !== 'object') return null;
    const st = (o.trueState && o.trueState.state) || o.state || o;
    if (st.agentState && st.agentState.contextWindowUsage) return st.agentState;
    if (st.contextWindowUsage) return st;
    return null;
  };
  const usageOk = (u) => !!u && Number(u.maxContextTokens) > 0;
  let usageVia = '', deepAt = 0;
  function findAgentState() {
    // 2.39: the agent state of each open conversation sits in a hook. Prefer the one shown in the URL.
    const want = (location.pathname.match(/\/c\/([0-9a-f-]{8,})/i) || [])[1];
    let first = null;
    const hit = BR.walkFibers((f) => {
      for (const s of BR.hookStates(f)) {
        const a = agentStateIn(s);
        if (!a || !usageOk(a.contextWindowUsage)) continue;
        if (!want || a.conversationId === want) return a;
        if (!first) first = a;
      }
      return null;
    }, 12000);
    if (hit || first) { usageVia = 'hook'; return hit || first; }
    // 2.38 and unknown shapes: look two levels into every props object. Throttled unless it is what
    // worked last time, because it touches far more objects.
    if (usageVia !== 'props' && Date.now() - deepAt < 12000) return null;
    deepAt = Date.now();
    const seen = new WeakSet();
    const probe = (o, depth) => {
      if (!o || typeof o !== 'object' || seen.has(o) || depth > 2 || o.$$typeof) return null;
      seen.add(o);
      if (usageOk(o.contextWindowUsage)) return o;
      for (const k in o) { if (k === 'children' || k.startsWith('_')) continue; const v = o[k]; if (v && typeof v === 'object') { const h = probe(v, depth + 1); if (h) return h; } }
      return null;
    };
    const found = BR.walkFibers((f) => probe(f.memoizedProps, 0), 9000);
    usageVia = found ? 'props' : '';
    return found;
  }
  function readContext() {
    const a = findAgentState();
    const u = a && a.contextWindowUsage;
    if (!usageOk(u)) return null;
    const used = Number(u.estimatedTokensUsed) || 0, max = Number(u.maxContextTokens) || 0;
    if (used <= 0 || max <= 0) return null;
    const sums = new Map();
    for (const t of u.tokenGroups || []) {
      const n = Number(t.numTokens) || 0;
      if (n <= 0) continue;
      const label = BUCKETS[Number(t.type)] || titleCase(t.name) || 'Other';
      sums.set(label, (sums.get(label) || 0) + n);
    }
    const parts = [...sums].map(([label, tokens]) => ({ label, tokens }))
      .sort((x, y) => ((ORDER.indexOf(x.label) + 1) || 99) - ((ORDER.indexOf(y.label) + 1) || 99));
    // Which model actually produced this usage, read from the conversation's own agent config
    // (the composer may already be set to a different model for the next message).
    const cfg = a.executorMetadata && a.executorMetadata.cascadeConfig;
    const plan = cfg && cfg.plannerConfig;
    const label = modelName();
    const info = modelInfo(plan && plan.modelName, label) || modelInfo(selectedModelId(), null);
    const model = (info && info.name) || (plan && plan.modelName ? prettyModel(plan.modelName) : label);
    // Antigravity's own indicator says when the conversation was compacted since the last answer.
    const native = document.querySelector('[data-testid="context-usage-indicator"]');
    const compacted = !!(native && /compacted/i.test(native.getAttribute('aria-label') || ''));
    const id = a.conversationId || null;
    noteUsage(id, used, max);
    const log = (id && compactLog[id]) || [];
    return {
      used, max, parts, model, compacted, conversationId: id,
      modelMax: info ? info.modelMax : 0, maxOutput: info ? info.maxOutput : 0,
      // usage carries estimatedAfterCompaction once Antigravity has summarised this conversation
      afterCompaction: !!u.estimatedAfterCompaction, lastCompaction: log[log.length - 1] || null,
    };
  }
  // ---------- Model catalog: Antigravity's own per-model limits ----------
  // cloudCodeService.getAvailableModels() lists every model with its real maxTokens / maxOutputTokens
  // and the checkpointer experiment (max_token_limit = where Antigravity compacts). Nothing is
  // hardcoded, so a model released tomorrow shows its own numbers.
  let catalog = null, catalogAt = 0, catalogBusy = false;
  const norm = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  function parseCatalog(resp) {
    const byId = new Map(), byName = new Map();
    for (const [id, m] of Object.entries((resp && resp.models) || {})) {
      if (!m || typeof m !== 'object') continue;
      let ck = null;
      const ex = m.modelExperiments && m.modelExperiments.experiments;
      const raw = ex && ex.CASCADE_USE_EXPERIMENT_CHECKPOINTER && ex.CASCADE_USE_EXPERIMENT_CHECKPOINTER.value;
      try { ck = raw && JSON.parse(raw.value != null ? raw.value : raw); } catch { ck = null; }
      const info = {
        id, name: m.displayName || '', modelMax: Number(m.maxTokens) || 0, maxOutput: Number(m.maxOutputTokens) || 0,
        compactAt: ck && ck.enabled !== false ? Number(ck.max_token_limit) || 0 : 0,
      };
      byId.set(id, info);
      if (info.name && !byName.has(norm(info.name))) byName.set(norm(info.name), info);
    }
    return byId.size ? { byId, byName } : null;
  }
  function loadCatalog() {
    if (catalogBusy || Date.now() - catalogAt < (catalog ? 30 * 60e3 : 60e3)) return;
    const ls = findClient();
    if (!ls || typeof ls.getAvailableModels !== 'function') return;
    catalogBusy = true; catalogAt = Date.now();
    Promise.resolve().then(() => ls.getAvailableModels())
      .then((r) => { const c = parseCatalog(r); if (c) { catalog = c; BR.debug.models = c.byId.size; ctx = null; refreshContext(); } })
      .catch((err) => BR.debug.errors.push('models: ' + String(err).slice(0, 200)))
      .finally(() => { catalogBusy = false; });
  }
  const modelInfo = (id, label) => {
    if (!catalog) return null;
    return (id && catalog.byId.get(id)) || (label && catalog.byName.get(norm(label))) || null;
  };

  // ---------- Compaction history (seen by us: usage falls sharply between two reads) ----------
  const compactLog = (BR.saved.compactions && typeof BR.saved.compactions === 'object') ? { ...BR.saved.compactions } : {};
  const lastUsed = new Map();
  function noteUsage(id, used, max) {
    if (!id) return;
    const prev = lastUsed.get(id);
    lastUsed.set(id, used);
    if (prev == null || prev - used < Math.max(20000, max * 0.1)) return;
    const list = (compactLog[id] || []).concat({ at: Date.now(), from: prev, to: used }).slice(-5);
    compactLog[id] = list;
    const ids = Object.keys(compactLog).sort((a, b) => compactLog[b].at - compactLog[a].at);
    for (const old of ids.slice(30)) delete compactLog[old];
    BR.persist('compactions', compactLog);
  }

  // The composer's model id ("gemini-4-neon-xhigh"), from the model selector's own props. Used when
  // the conversation doesn't say which model it ran on (its label, "Extra High", isn't the catalog's).
  const selectedModelId = () => {
    const t = document.querySelector(TRIGGER);
    let f = t && BR.fiberOf(t);
    for (let i = 0; f && i < 30; i++, f = f.return) {
      const m = f.memoizedProps && f.memoizedProps.selectedModel;
      if (m && m.modelId) return m.modelId;
    }
    return null;
  };
  const modelName = () => {
    const t = document.querySelector(TRIGGER);
    return t ? (t.textContent || '').replace(/\s+/g, ' ').replace(/\u2304|\u25BE/g, '').trim() : '';
  };

  // ---------- Main Agent chip (uses the app's own agent selector state) ----------
  // 2.38: one props object has the agent list, the selection and the setter.
  // 2.39: props.agentScripts has the selection and the setter; the list comes from agentService.getAgentScripts().
  let agentSvcRef = null;
  const hasScripts = (o) => !!o && typeof o === 'object' && typeof o.getAgentScripts === 'function';
  function agentService() {
    const cached = agentSvcRef && agentSvcRef.deref();
    if (cached) return cached;
    const hit = BR.walkFibers((f) => { const p = f.memoizedProps; if (!p || typeof p !== 'object') return null; return hasScripts(p.agentService) ? p.agentService : hasScripts(p.value) ? p.value : null; }, 6000);
    if (hit) agentSvcRef = new WeakRef(hit);
    return hit;
  }
  function agentApi() {
    const has = (o) => !!o && typeof o.setSelectedAgentScriptItem === 'function';
    const p = BR.findProps((x) => has(x) || has(x.agentScripts), 9000);
    if (!p) return null;
    const a = has(p) ? p : p.agentScripts;
    return {
      selected: a.selectedAgentScriptItem || null,
      set: (agent, path) => a.setSelectedAgentScriptItem(agent, path),
      list: async () => {
        if (Array.isArray(a.agentCustomizations)) return a.agentCustomizations;
        const svc = agentService();
        if (!svc) return [];
        const dir = String(a.workspaceScriptsDir || ''), tail = /\/\.agents\/agents\/?$/;
        const r = await svc.getAgentScripts(tail.test(dir) ? [dir.replace(tail, '')] : []);
        const body = (r && r.response) || r || {};
        return body.agentCustomizations || [];
      },
    };
  }
  const robot = () => BR.icon('smart_toy');
  function createAgentChip() {
    const { host, root } = BR.shadowHost('agent', CSS.hud);
    const name = BR.el('span', { text: 'Main Agent' });
    const chip = BR.el('button', { class: 'agent-chip', type: 'button', title: 'Agent' }, robot(), name, BR.el('span', { class: 'chev', text: '\u2304' }));
    const pop = BR.el('div', { class: 'pop agent-pop', hidden: true });
    const wrap = BR.el('div', { class: 'agent-wrap' }, chip, pop);
    root.append(wrap);
    const sync = () => { const api = agentApi(); name.textContent = (api && api.selected && api.selected.name) || 'Main Agent'; return api; };
    const close = () => { pop.hidden = true; chip.classList.remove('open'); };
    let loadId = 0;
    chip.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!pop.hidden) return close();
      const api = sync();
      pop.replaceChildren();
      const sel = api && api.selected ? api.selected.name : null;
      const opt = (title, sub, on, pick) => {
        const o = BR.el('div', { class: 'opt', role: 'menuitemradio', 'aria-checked': String(on), tabindex: '0' });
        o.append(BR.el('div', null, BR.el('b', { text: title }), sub ? BR.el('small', { text: sub }) : null), BR.el('span', { class: 'ck', text: on ? '\u2713' : '' }));
        o.addEventListener('click', () => { BR.safe(pick); close(); setTimeout(sync, 150); });
        pop.append(o);
      };
      opt('Main Agent', 'The default agent', !sel, () => api && api.set(undefined));
      pop.hidden = false; chip.classList.add('open');
      if (!api) { pop.append(BR.el('div', { class: 'link', text: 'Agents are not available here' })); return; }
      const ticket = ++loadId;
      api.list().then((list) => {
        if (ticket !== loadId || pop.hidden) return;
        for (const c of list.filter((c) => c.agent && !c.agent.disabled && !c.agent.hidden)) {
          const kind = c.isBuiltin ? 'Built-in agent' : c.isGlobal ? 'Global agent' : 'Workspace agent';
          opt(c.agent.name, c.agent.description ? String(c.agent.description).slice(0, 70) : kind, sel === c.agent.name, () => api.set(c.agent, c.path));
        }
      }).catch((err) => BR.debug.errors.push('agents: ' + String(err).slice(0, 200)));
    });
    BR.listen(document, 'pointerdown', (e) => { if (!e.composedPath().includes(host)) close(); });
    sync();
    return { host, sync, isOpen: () => !pop.hidden, destroy() { BR.dropHost(host); } };
  }

  // ---------- HUD view ----------
  let view = null, agent = null, cat = null;
  let data = { groups: [], at: 0 };
  let ctx = null;
  let inflight = false;

  function createView() {
    const { host, root } = BR.shadowHost('hud', CSS.hud);
    const ctxSlot = BR.el('div'), ctxCard = BR.el('div', { class: 'pop ctx-card', hidden: true });
    const pills = BR.el('div', { class: 'limit-pills' }), limCard = BR.el('div', { class: 'pop limits-card', hidden: true });
    const ctxItem = BR.el('div', { class: 'hud-item' }, ctxSlot, ctxCard);
    const limItem = BR.el('div', { class: 'hud-item' }, pills, limCard);
    root.append(BR.el('div', { class: 'hud' }, ctxItem, limItem));
    const gauge = new HudKit.ContextGauge(ctxSlot, ctxCard);
    const meter = new HudKit.LimitMeter(pills, limCard);
    BR.show(ctxItem, false); BR.show(limItem, false);
    const closeAll = () => { gauge.toggle(false); meter.toggle(false); };
    root.addEventListener('click', (e) => {
      const path = e.composedPath();
      if (path.includes(ctxItem)) meter.toggle(false);
      if (path.includes(limItem)) gauge.toggle(false);
    }, true);
    BR.listen(document, 'pointerdown', (e) => { if (!e.composedPath().includes(host)) closeAll(); });
    BR.listen(document, 'keydown', (e) => { if (e.key === 'Escape') closeAll(); });
    return { host, gauge, meter, ctxItem, limItem, isOpen: () => !ctxCard.hidden || !limCard.hidden, destroy() { meter.destroy(); BR.dropHost(host); } };
  }

  function quotaGroups() {
    const now = Date.now();
    const conv = (q, kind) => (q ? { frac: q.frac, resetAt: q.reset != null ? q.reset : now + WIN[kind] } : null);
    return data.groups.map((g) => ({ label: g.name, five: conv(g['5h'], '5h'), week: conv(g.weekly, 'weekly') }));
  }

  function paint() {
    if (!view) return;
    if (data.groups.length) {
      const act = activeGroup(data.groups);
      BR.show(view.limItem, true);
      view.meter.set(quotaGroups(), Math.max(0, data.groups.indexOf(act)));
      if (cat) { const g = act; cat.setLow(!!((g['5h'] && g['5h'].frac != null && g['5h'].frac < 0.15) || (g.weekly && g.weekly.frac != null && g.weekly.frac < 0.15) || (ctx && ctx.used / ctx.max > 0.9))); }
    }
    BR.show(view.ctxItem, !!ctx);
    if (ctx) view.gauge.set(ctx.used, ctx.max, ctx.model, ctx.parts, ctx);
    requestAnimationFrame(fit); // new numbers can change the HUD's width
  }

  async function refresh(force) {
    if (inflight || document.hidden) return;
    if (!force && Date.now() - data.at < STALE_MS) return;
    const ls = findClient();
    if (!ls) return;
    inflight = true;
    try {
      BR.debug.quotaFetches++;
      const resp = await quotaCall(ls);
      if (!BR.alive) return;
      data = { groups: normalize(resp), at: Date.now() };
      paint();
    } catch (err) {
      lsRef = null;
      BR.debug.errors.push('quota: ' + String(err).slice(0, 200));
    } finally {
      inflight = false;
    }
  }
  function refreshContext() {
    if (document.hidden || !view) return;
    loadCatalog();
    const next = readContext();
    const same = next && ctx && next.used === ctx.used && next.max === ctx.max && next.model === ctx.model && next.compacted === ctx.compacted
      && next.parts.length === ctx.parts.length && next.modelMax === ctx.modelMax && next.afterCompaction === ctx.afterCompaction && next.lastCompaction === ctx.lastCompaction;
    if (same || (!next && !ctx)) return;
    ctx = next;
    paint();
  }

  // ---------- Soot: where it lives ----------
  // Default home is the composer's top edge (kept as an offset from its right end, so it rides the
  // composer through resizes and as the input grows). Drop it anywhere else and it lives there
  // (kept as a share of the window, so it stays on screen). Both survive restarts.
  const savedCat = BR.saved.cat || {};
  const catPlace = {
    mode: savedCat.mode === 'free' && Number(savedCat.fx) >= 0 && Number(savedCat.fy) >= 0 ? 'free' : 'composer',
    off: Number.isFinite(Number(savedCat.off)) ? Number(savedCat.off) : 96, fx: Number(savedCat.fx), fy: Number(savedCat.fy),
  };
  const composerBox = (footer) => (footer.parentElement && footer.parentElement.closest('form')) || footer.parentElement || footer;
  // Things standing on the composer's top edge (workspace chips, our strip): the cat walks around them.
  let obsCache = { at: 0, list: [] };
  function catObstacles(r) {
    if (Date.now() - obsCache.at < 300) return obsCache.list;
    const list = [];
    const consider = (n) => {
      const b = n.getBoundingClientRect();
      if (!b.width || b.bottom < r.top - 16 || b.bottom > r.top + 16 || b.top > r.top || b.right < r.left || b.left > r.right) return;
      list.push({ l: b.left, r: b.right });
    };
    for (const t of document.querySelectorAll('[data-testid="input-box-bottom-toolbar"]')) if (t.offsetParent) for (const n of t.querySelectorAll('button, [role="button"]')) consider(n);
    if (strip && strip.isConnected) for (const n of strip.children) consider(n);
    obsCache = { at: Date.now(), list };
    return list;
  }
  const catWorld = {
    surface(x) {
      const W = innerWidth, H = innerHeight;
      if (catPlace.mode === 'free' || !mountedFooter) {
        const ax = BR.clamp((catPlace.fx || 0.5) * W, 0, W - 64), floor = BR.clamp((catPlace.fy || 0.5) * H, 60, H - 2);
        return { mode: 'free', floor, ref: null, lo: Math.max(0, ax - 150), hi: Math.min(W - 64, ax + 150) };
      }
      const r = composerBox(mountedFooter).getBoundingClientRect();
      let lo = r.left + 4, hi = r.right - 68;
      const cx = (x == null ? r.right - 64 - catPlace.off : x) + 32;
      for (const o of catObstacles(r)) {
        if (o.r <= cx) lo = Math.max(lo, o.r + 6);
        else if (o.l >= cx) hi = Math.min(hi, o.l - 70);
        else if (cx - o.l < o.r - cx) hi = Math.min(hi, o.l - 70);
        else lo = Math.max(lo, o.r + 6);
      }
      return { mode: 'composer', floor: r.top + 4, ref: r.right, lo, hi };
    },
    start() {
      const s = this.surface(null);
      if (s.mode === 'free') return { x: BR.clamp(catPlace.fx * innerWidth, 0, innerWidth - 64), floor: s.floor, ref: null };
      const r = composerBox(mountedFooter).getBoundingClientRect();
      return { x: BR.clamp(r.right - 64 - catPlace.off, r.left, r.right - 64), floor: s.floor, ref: s.ref };
    },
    // Where a dropped cat lands: near the composer's top edge -> home; anywhere else -> right there.
    drop(px, py) {
      const r = mountedFooter && composerBox(mountedFooter).getBoundingClientRect();
      if (r && px > r.left - 30 && px < r.right + 30 && py > r.top - 110 && py < r.top + 60) {
        catPlace.mode = 'composer';
        return { floor: r.top + 4, x: BR.clamp(px - 32, r.left + 4, r.right - 68) };
      }
      catPlace.mode = 'free';
      const floor = BR.clamp(py + 30, 60, innerHeight - 2), x = BR.clamp(px - 32, 0, innerWidth - 64);
      catPlace.fx = x / innerWidth; catPlace.fy = floor / innerHeight;
      return { floor, x };
    },
    save(x, floor) {
      if (catPlace.mode === 'composer' && mountedFooter) {
        const r = composerBox(mountedFooter).getBoundingClientRect();
        catPlace.off = Math.round(r.right - 64 - x);
        BR.persist('cat', { mode: 'composer', off: catPlace.off });
      } else {
        catPlace.fx = x / innerWidth; catPlace.fy = floor / innerHeight;
        BR.persist('cat', { mode: 'free', fx: +catPlace.fx.toFixed(4), fy: +catPlace.fy.toFixed(4) });
      }
    },
  };
  function placeCat() { if (cat) cat.soot.place(); }
  function ensureCat(footer) {
    if (!BR.settings.cat) { if (cat) { cat.destroy(); cat = null; } return; }
    if (!cat) {
      const { host, root } = BR.shadowHost('cat', CSS.cat);
      document.body.append(host);
      const st = BR.shadowHost('catstage', CSS.cat);
      document.body.append(st.host);
      const stage = BR.el('div', { class: 'stage' });
      st.root.append(stage);
      const holder = BR.el('div');
      root.append(holder);
      const soot = new SootKit.SootCat(holder, {
        settings: BR.settings, box: host, stage, world: catWorld,
        sfx: { purr: () => BR.debug.game && BR.debug.game.sfx.purr() },
      });
      const input = composerBox(footer).querySelector('[contenteditable="true"], textarea');
      soot.inputEl = input;
      const onKey = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) soot.react('send'); else soot.react('typing'); };
      if (input) input.addEventListener('keydown', onKey);
      // The composer grows as you type more lines: the cat rides its top edge.
      const ro = new ResizeObserver(() => soot.place());
      ro.observe(composerBox(footer));
      BR.debug.soot = soot;
      BR.debug.catGeo = () => { const s = catWorld.surface(soot.x); return { mode: catPlace.mode, x: Math.round(soot.x), floor: Math.round(soot.floor), lo: Math.round(s.lo), hi: Math.round(s.hi), left: Math.round(host.getBoundingClientRect().left) }; };
      cat = {
        host, soot, setLow: (on) => soot.setLow(on), react: (t, d) => soot.react(t, d),
        destroy() { ro.disconnect(); if (input) input.removeEventListener('keydown', onKey); soot.destroy(); BR.dropHost(host); BR.dropHost(st.host); },
      };
    }
    placeCat();
  }

  // ---------- Mount lifecycle ----------
  let mountedFooter = null;
  // The footer is the toolbar that holds the model trigger. (The home screen has a second
  // "bottom toolbar" with the workspace chips above the input; mounting there squeezed those chips.)
  function findFooter() {
    for (const trig of document.querySelectorAll(TRIGGER)) {
      if (trig.offsetParent === null) continue;
      const f = trig.closest(FOOTER);
      if (f) return f;
    }
    return null;
  }
  function anchorIn(footer) {
    const trig = footer.querySelector(TRIGGER);
    if (!trig) return null;
    let n = trig;
    while (n.parentElement && n.parentElement !== footer) n = n.parentElement;
    return n.parentElement === footer ? n : null;
  }

  // ---------- Fit: the model selector must never be squeezed out ----------
  // Antigravity's selector group is flex:1 / min-width:0, so anything rigid beside it eats its
  // width. As the composer narrows we step through levels, each freeing more room:
  //   0 everything in the footer, 1 agent chip moves to a strip above the composer,
  //   2 the HUD goes compact, 3 the HUD moves up to the strip too.
  // Going back down waits until the footer has the room the step took (measured on the way up).
  let strip = null, level = 0, fitting = false;
  const cost = [0, 0, 0, 0];
  const owned = (n) => !!n && (mountedFooter && mountedFooter.contains(n) || (strip && strip.contains(n)));
  function stripHost(footer) {
    if (strip && strip.isConnected) return strip;
    const comp = footer.closest('.surface-composer') || composerBox(footer);
    strip = BR.el('div', { 'data-bright-rainbow': 'strip' });
    strip.style.cssText = 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:0 4px 6px;min-height:0;';
    comp.parentElement.insertBefore(strip, comp);
    return strip;
  }
  const widthOf = (n) => (n && n.isConnected ? n.getBoundingClientRect().width : 0);
  function applyLevel(next) {
    const footer = mountedFooter, after = anchorIn(footer);
    const ref = after ? after.nextSibling : null;
    if (next >= 1) stripHost(footer).append(agent.host); else footer.insertBefore(agent.host, ref);
    if (next >= 3) stripHost(footer).append(view.host);
    else if (!footer.contains(view.host)) footer.insertBefore(view.host, agent.host.parentNode === footer ? agent.host.nextSibling : ref);
    view.host.toggleAttribute('data-compact', next >= 2);
    if (next === 0 && strip) { strip.remove(); strip = null; }
    level = next;
    footer.dataset.brFit = String(level);
  }
  // Width the selector group needs vs. has. Children may shrink, so trust their scroll widths.
  function squeeze(footer) {
    const wrap = anchorIn(footer), trig = footer.querySelector(TRIGGER);
    if (!wrap || !trig) return { over: false, slack: 0 };
    const cs = getComputedStyle(wrap), gap = parseFloat(cs.columnGap) || 0;
    let need = 0;
    for (const k of wrap.children) need += Math.max(k.getBoundingClientRect().width, k.scrollWidth);
    need += gap * Math.max(0, wrap.children.length - 1);
    const have = wrap.getBoundingClientRect().width;
    // Antigravity truncates the model name with an ellipsis span long before anything overflows.
    let clipped = trig.scrollWidth > trig.clientWidth + 1;
    if (!clipped) for (const n of trig.querySelectorAll('*')) { if (n instanceof HTMLElement && n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).overflowX !== 'visible') { clipped = true; break; } }
    return { over: clipped || need > have + 1 || trig.getBoundingClientRect().width < 24, slack: have - need };
  }
  function fit() {
    if (fitting || !view || !agent || !mountedFooter) return;
    fitting = true;
    try {
      for (let i = 0; i < 4; i++) {
        const sq = squeeze(mountedFooter);
        if (sq.over && level < 3) {
          const before = widthOf(mountedFooter.contains(agent.host) ? agent.host : null) + widthOf(mountedFooter.contains(view.host) ? view.host : null);
          applyLevel(level + 1);
          const after = widthOf(mountedFooter.contains(agent.host) ? agent.host : null) + widthOf(mountedFooter.contains(view.host) ? view.host : null);
          cost[level] = Math.max(cost[level], before - after);
          continue;
        }
        if (!sq.over && level > 0 && sq.slack > cost[level] + 12) { applyLevel(level - 1); if (squeeze(mountedFooter).over) { applyLevel(level + 1); break; } continue; }
        break;
      }
    } finally { fitting = false; }
    if (cat) placeCat();
  }
  let fitObs = null;
  BR.debug.fit = () => ({ level, cost: cost.slice(), strip: !!(strip && strip.isConnected), trig: Math.round(widthOf(mountedFooter && mountedFooter.querySelector(TRIGGER))) });

  function ensure() {
    const footer = findFooter();
    if (!footer) { teardown(); return; }
    const trigWrap = anchorIn(footer);
    if (!view || mountedFooter !== footer || !owned(view.host) || !owned(agent.host)) {
      teardown();
      view = createView();
      agent = createAgentChip();
      mountedFooter = footer;
      const after = trigWrap ? trigWrap.nextSibling : null;
      footer.insertBefore(agent.host, after);
      footer.insertBefore(view.host, after);
      level = 0;
      if (fitObs) fitObs.disconnect();
      fitObs = new ResizeObserver(() => fit());
      fitObs.observe(footer);
      ctx = null;
      paint();
      refresh(false);
      refreshContext();
    }
    fit();
    ensureCat(footer);
  }
  function teardown() {
    if (view) view.destroy(); if (agent) agent.destroy(); if (cat) cat.destroy();
    view = agent = cat = null; mountedFooter = null;
    if (fitObs) { fitObs.disconnect(); fitObs = null; }
    if (strip) { strip.remove(); strip = null; }
    level = 0;
  }

  BR.every(() => { if (document.hasFocus()) refresh(true); }, POLL_MS);
  BR.every(refreshContext, CTX_MS);
  BR.listen(document, 'visibilitychange', () => { if (!document.hidden) { refresh(false); refreshContext(); } });
  BR.listen(window, 'focus', () => refresh(false));
  BR.listen(window, 'resize', placeCat);
  BR.on((type, d) => { if (cat) cat.react(type, d); });
  // The cat floats above the composer, so it would cover our own menus (and swallow clicks on them).
  // While the agent menu or a HUD card is open, fade it and let clicks pass through.
  const dimCat = () => setTimeout(() => {
    if (!cat) return;
    const open = !!((agent && agent.isOpen()) || (view && view.isOpen()));
    if (open) cat.host.setAttribute('data-dim', ''); else cat.host.removeAttribute('data-dim');
  }, 0);
  BR.listen(document, 'click', dimCat, true);
  BR.listen(document, 'pointerdown', dimCat, true);
  BR.listen(document, 'keydown', (e) => { if (e.key === 'Escape') dimCat(); }, true);
  BR.onSetting((k, v) => { if (k === 'cat' && mountedFooter) ensureCat(mountedFooter); if (k === 'catColor' && cat) cat.soot.setCoat(v); });
  BR.onCleanup(teardown);

  return {
    ensure,
    refresh,
    state: () => ({ groups: data.groups, context: ctx, mounted: !!(view && view.host.isConnected), agent: !!(agent && agent.host.isConnected), cat: !!cat }),
  };
})();

// End-to-end check: headless Edge/Chrome + mock workbench + the real daemon.
//   node tests/e2e.mjs
// Screenshots land in tests/out/.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Cdp, readDevToolsPort } from '../daemon/cdp.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'out');
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

const BROWSERS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

// 1. Serve the mock on loopback.
const html = fs.readFileSync(path.join(HERE, 'mock-workbench.html'));
const server = http.createServer((_, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(html); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/workbench`;

// 2. Headless browser with an ephemeral DevTools port (writes DevToolsActivePort into the profile dir).
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'br-e2e-'));
const exe = BROWSERS.find((p) => fs.existsSync(p));
if (!exe) throw new Error('No Chromium browser found');
const browser = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--disable-background-networking', '--window-size=900,700', url], { stdio: 'ignore' });
const portFile = path.join(profile, 'DevToolsActivePort');
for (let i = 0; i < 100 && !readDevToolsPort(portFile); i++) await sleep(100);
const devtools = readDevToolsPort(portFile);
if (!devtools) throw new Error('browser did not open a DevTools port');

// 3. Start the real daemon pointed at that port file.
const stateFile = path.join(profile, 'ui-state.json');
const daemon = spawn(process.execPath, [path.join(HERE, '..', 'daemon', 'main.mjs')], { env: { ...process.env, BR_STATE_FILE: stateFile, BR_DEVTOOLS_FILE: portFile, BR_NO_RELAUNCH_PROMPT: "1", BR_NO_SHORTCUT_FIX: "1" }, stdio: ['ignore', 'ignore', 'pipe'] });
let daemonLog = '';
daemon.stderr.on('data', (d) => { daemonLog += d; });

let page;
try {
  // 4. Our own CDP session to drive the page.
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    const list = await (await fetch(`http://127.0.0.1:${devtools.port}/json/list`)).json();
    target = list.find((t) => t.type === 'page' && t.url.startsWith(url));
    if (!target) await sleep(100);
  }
  page = new Cdp(target.webSocketDebuggerUrl);
  await page.open();
  const errors = [];
  page.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text));
  page.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'error') errors.push(p.args.map((a) => a.value ?? a.description).join(' ')); });
  await page.send('Runtime.enable');
  await page.send('Page.enable');

  const ev = async (expr) => {
    const r = await page.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const waitFor = async (expr, ms = 8000) => {
    const until = Date.now() + ms;
    while (Date.now() < until) { if (await ev(expr).catch(() => false)) return true; await sleep(100); }
    return false;
  };
  const shot = async (name) => {
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(data, 'base64'));
  };
  const viewport = (width, height) => page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  const mouse = (type, x, y) => page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, pointerType: 'mouse' });
  const click = async (x, y) => { await mouse('mouseMoved', x, y); await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); };
  const rectOf = (expr) => ev(`(() => { const r = (${expr}).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2 }; })()`);
  const EFFORT = `document.querySelector('[data-bright-rainbow="effort"]').shadowRoot`;
  const HUD = `document.querySelector('[data-bright-rainbow="hud"]').shadowRoot`;
  const AGENT = `document.querySelector('[data-bright-rainbow="agent"]').shadowRoot`;
  const lastCommit = () => ev('__mock.commits[__mock.commits.length - 1]');
  const press = async (key, code, vk) => { await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk }); await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk }); };

  await viewport(900, 700);

  // ---- Injection ----
  check('daemon injects payload', await waitFor('!!window.__brightRainbow'));

  // ---- Composer HUD: limits ----
  check('HUD + agent chip mount in composer footer', await waitFor(`!!document.querySelector('.agy-composer-footer [data-bright-rainbow="hud"]') && !!document.querySelector('.agy-composer-footer [data-bright-rainbow="agent"]')`));
  await waitFor(`[...${HUD}.querySelectorAll('.cell-pill')].every(p => /%/.test(p.title))`);
  const pills = await ev(`[...${HUD}.querySelectorAll('.cell-pill')].map(p => p.title)`);
  check('5h and weekly cells show live remaining %', /5-hour limit, 49% left/.test(pills[0]) && /Weekly limit, 53% left/.test(pills[1]), JSON.stringify(pills));
  const lit = await ev(`[...${HUD}.querySelectorAll('.cell-pill')[0].querySelectorAll('i')].map(i => +i.style.getPropertyValue('--f')).join()`);
  check('5h cells fill to 49% (2 full + partial)', lit.startsWith('1,1,0.4'), lit);
  await ev(`__mock.remaining5h = 0.12; __brightRainbow.refreshQuota()`);
  await sleep(200);
  check('5h pill goes low at <15% and burns cells', await ev(`${HUD}.querySelector('.cell-pill').classList.contains('low') && ${HUD}.querySelectorAll('.cells i.burn').length > 0`));
  const pill = await rectOf(`${HUD}.querySelector('.cell-pill')`);
  await click(pill.cx, pill.cy);
  await sleep(150);
  const cardText = await ev(`${HUD}.querySelector('.limits-card').textContent`);
  check('limits card: both groups, tanks, countdown, pace', /Gemini Models/.test(cardText) && /Claude \/ GPT/.test(cardText) && /resets in \d/.test(cardText) && /(On pace|Burning fast)/.test(cardText), cardText.slice(0, 140));
  await shot('limits-card');
  await mouse('mousePressed', 20, 20); await mouse('mouseReleased', 20, 20);
  check('limits card closes on outside click', await ev(`${HUD}.querySelector('.limits-card').hidden`));
  const calls = await ev('__mock.quotaCalls');
  check('quota polling is calm (no fetch storm)', calls <= 6, `${calls} calls`);

  // ---- Composer HUD: context window ----
  check('context gauge reads the real window (184K / 1M)', await waitFor(`/184K.*\\/ 1M/.test(${HUD}.querySelector('.ctx-gauge').textContent)`, 6000), await ev(`${HUD}.querySelector('.ctx-gauge')?.textContent`));
  const g = await rectOf(`${HUD}.querySelector('.ctx-gauge')`);
  await click(g.cx, g.cy);
  await sleep(200);
  const ctxText = await ev(`${HUD}.querySelector('.ctx-card').textContent`);
  check('context card shows real breakdown', /System/.test(ctxText) && /Tools/.test(ctxText) && /Conversation/.test(ctxText) && /At 1M Antigravity summarises older steps/.test(ctxText) && /Compacts at1M/.test(ctxText), ctxText.slice(0, 160));
  await shot('context-card');
  await ev(`__mock.usage.maxContextTokens = 512000`);
  check('gauge follows a different model window (512K)', await waitFor(`/\\/ 512K/.test(${HUD}.querySelector('.ctx-gauge').textContent)`, 6000));
  await mouse('mousePressed', 20, 20); await mouse('mouseReleased', 20, 20);

  // ---- Main Agent chip ----
  const ac = await rectOf(`${AGENT}.querySelector('.agent-chip')`);
  await click(ac.cx, ac.cy);
  await sleep(100);
  const agentOpts = await ev(`[...${AGENT}.querySelectorAll('.opt b')].map(b => b.textContent)`);
  check('agent menu lists Main Agent + enabled agents only', JSON.stringify(agentOpts) === '["Main Agent","reviewer","planner"]', JSON.stringify(agentOpts));
  const plan = await rectOf(`${AGENT}.querySelectorAll('.opt')[2]`);
  await click(plan.cx, plan.cy);
  await sleep(250);
  check('picking an agent calls the app setter (agent, path)', (await ev('__mock.agentPicks.join()')) === 'planner@file:///a/planner.md' && (await ev(`${AGENT}.querySelector('.agent-chip').textContent`)).includes('planner'));

  // ---- Layout: HUD lives in the model footer, never in the workspace-chip row ----
  check('workspace chips untouched and on one line', await ev(`(() => { const t = document.querySelector('[data-testid="input-box-bottom-toolbar"]'); const tops = [...t.querySelectorAll('.chip')].map(c => Math.round(c.getBoundingClientRect().top)); return !t.querySelector('[data-bright-rainbow]') && new Set(tops).size === 1; })()`));
  check('agent chip + HUD sit in the model footer, before Turbo', await ev(`(() => { const f = document.querySelector('.agy-composer-footer'); const k = [...f.children]; const a = k.findIndex(n => n.dataset.brightRainbow === 'agent'), h = k.findIndex(n => n.dataset.brightRainbow === 'hud'), r = k.findIndex(n => n.classList.contains('right')); return a > 0 && h === a + 1 && r === h + 1; })()`));
  // Hovering a limit pill must not change layout (the old expand-on-hover made it flicker).
  {
    const pill = await rectOf(`document.querySelector('[data-bright-rainbow="hud"]').shadowRoot.querySelector('.cell-pill')`);
    await mouse('mouseMoved', pill.x + 4, pill.cy);
    await sleep(500);
    const after = await rectOf(`document.querySelector('[data-bright-rainbow="hud"]').shadowRoot.querySelector('.cell-pill')`);
    const tip = await ev(`getComputedStyle(document.querySelector('[data-bright-rainbow="hud"]').shadowRoot.querySelector('.cell-pill .more')).opacity`);
    check('limit pill hover is stable (no resize) and shows a tooltip', after.x === pill.x && after.w === pill.w && Number(tip) > 0.9, JSON.stringify({ pill, after, tip }));
    await mouse('mouseMoved', 5, 5);
  }

  // ---- Resize: the model selector never vanishes; the agent chip moves up first ----
  {
    const trigOk = `(() => { const t = document.querySelector('[data-testid="model-selector-trigger"]'); const r = t.getBoundingClientRect(); const w = t.closest('.left').getBoundingClientRect(); const l = t.querySelector('.mlabel'); return r.width > 60 && l.scrollWidth <= l.clientWidth + 1 && r.right <= w.right + 1; })()`;
    const where = `(() => { const s = document.querySelector('[data-bright-rainbow="strip"]'); return { level: __brightRainbow.debug.fit().level, agentUp: !!(s && s.contains(document.querySelector('[data-bright-rainbow="agent"]'))), hudUp: !!(s && s.contains(document.querySelector('[data-bright-rainbow="hud"]'))), stripAbove: !!s && s.getBoundingClientRect().bottom <= document.querySelector('.card').getBoundingClientRect().top + 1 }; })()`;
    const results = [];
    for (const w of [1100, 700, 560, 440, 1100]) {
      await viewport(w, 700); await sleep(350);
      results.push({ w, ok: await ev(trigOk), ...(await ev(where)) });
    }
    check('model selector stays fully visible at every width', results.every((r) => r.ok), JSON.stringify(results));
    check('narrow: agent chip moves to a strip above the composer, HUD follows only when needed', results[2].agentUp && results[2].stripAbove && results[3].level >= results[2].level && results[1].level <= results[2].level, JSON.stringify(results));
    check('wide again: everything returns to the footer', results[4].level === 0 && !results[4].agentUp && !results[4].hudUp && !(await ev(`!!document.querySelector('[data-bright-rainbow="strip"]')`)), JSON.stringify(results[4]));
    await viewport(900, 700);
  }

  // ---- Koi background ----
  await page.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await waitFor(`!!document.querySelector('canvas[data-bright-rainbow="koi"]')`, 4000);
  const koi = await ev(`(() => { const c = document.querySelector('canvas[data-bright-rainbow="koi"]'), cs = getComputedStyle(c), p = c.parentElement;
    return { parent: p.id, z: cs.zIndex, pe: cs.pointerEvents, iso: getComputedStyle(p).isolation, fills: c.clientWidth === p.clientWidth && c.clientHeight === p.clientHeight }; })()`);
  check('koi canvas sits behind the main panel content', koi.parent === 'panel' && koi.z === '-1' && koi.pe === 'none' && koi.iso === 'isolate' && koi.fills, JSON.stringify(koi));
  const swim = await ev(`(async () => { const k = __brightRainbow.debug.koi, a = k.fish.map(f => [f.x, f.y]); const f0 = k.frames;
    await new Promise(r => setTimeout(r, 1200)); const self = k.frames - f0;
    for (let i = 0; i < 90; i++) k.tick(1 / 30);
    const moved = k.fish.map((f, i) => Math.round(Math.hypot(f.x - a[i][0], f.y - a[i][1])));
    const px = k.g.getImageData(0, 0, k.canvas.width, k.canvas.height).data; let inked = 0; for (let i = 3; i < px.length; i += 4) if (px[i] > 40) inked++;
    return { self, moved, inked, running: __brightRainbow.state().koi.running }; })()`);
  check('koi swim on their own at about 30 fps and draw ink', swim.running && swim.self >= 20 && swim.self <= 45 && swim.moved.every((m) => m > 30) && swim.inked > 1500, JSON.stringify(swim));
  await shot('koi');
  const shy = await ev(`(() => { const k = __brightRainbow.debug.koi, f = k.fish[0]; k.ptr = { x: f.x + 20, y: f.y, at: performance.now() }; const v0 = f.v; for (let i = 0; i < 20; i++) k.tick(1 / 30); k.ptr = null; return { v0: Math.round(v0), v1: Math.round(f.v) }; })()`);
  check('koi dart away from the pointer', shy.v1 > shy.v0 * 1.5, JSON.stringify(shy));
  const circ = await ev(`(() => { const k = __brightRainbow.debug.koi; k.fish[0].x = k.w * .45; k.fish[0].y = k.h * .4; k.fish[1].x = k.w * .55; k.fish[1].y = k.h * .5; k.nextCircle = 0; for (let i = 0; i < 240; i++) k.tick(1 / 30);
    const c = k.circle; if (!c) return null; const d = k.fish.map(f => Math.hypot(f.x - c.x, f.y - c.y) / c.r); const a = k.fish.map(f => Math.atan2(f.y - c.y, f.x - c.x)); let gap = Math.abs(a[0] - a[1]); if (gap > Math.PI) gap = 2 * Math.PI - gap;
    return { d: d.map(x => +x.toFixed(2)), gap: +gap.toFixed(2) }; })()`);
  check('koi circle each other into a yin-yang', circ && circ.d.every((d) => d > 0.6 && d < 1.5) && circ.gap > 2.2, JSON.stringify(circ));
  await shot('koi-yinyang');
  await ev(`__brightRainbow.setSetting('koi', false)`);
  check('turning Koi off removes the canvas and restores the panel', await ev(`!document.querySelector('[data-bright-rainbow="koi"]') && document.querySelector('#panel').style.isolation === ''`));
  await ev(`__brightRainbow.setSetting('koi', true)`);
  check('turning Koi on brings it back', await waitFor(`!!document.querySelector('canvas[data-bright-rainbow="koi"]') && __brightRainbow.state().koi.running`, 2000));

  // ---- Soot ----
  check('Soot sits on the composer edge', await ev(`(() => { const c = document.querySelector('[data-bright-rainbow="cat"]'); const f = document.querySelector('.agy-composer-footer').parentElement.getBoundingClientRect(); const r = c.getBoundingClientRect(); return r.bottom > f.top - 6 && r.bottom < f.top + 12 && r.right <= f.right; })()`));

  // ---- Effort game ----
  const trig = await rectOf(`document.querySelector('[data-testid="model-selector-trigger"]')`);
  await click(trig.cx, trig.cy);
  check('game mounts at the bottom of the model menu', await waitFor(`(() => { const p = document.querySelector('[data-testid="model-selector-panel"]'); return !!p && p.lastElementChild?.dataset.brightRainbow === 'effort'; })()`, 2000));
  check('View Usage, Main Agent and upsell rows are hidden', await ev(`['model-selector-view-usage','agent-selector-submenu','model-selector-plan-footer'].every(t => document.querySelector('[data-testid="' + t + '"]').style.display === 'none') && [...document.querySelectorAll('[data-testid="model-selector-panel"] [role="separator"]')].every(s => s.style.display === 'none')`));
  let st = (await ev('__brightRainbow.state()')).effort;
  check('discovers 4 effort tiers, Medium selected', JSON.stringify(st.stops) === '["Low","Med","High","XHigh"]' && st.index === 1, JSON.stringify(st));
  await sleep(1200); // towers drop in
  check('idle = no rAF loop', (await ev('__brightRainbow.debug.game.raf')) === 0);
  await shot('effort-idle');

  // Every tier must be reachable by hand: a full pull at 45 degrees reaches XHigh (the last tower).
  const reach = await ev(`(() => { const g = __brightRainbow.debug.game, r = g.rest, out = {};
    for (const deg of [30, 45, 60]) { const a = deg * Math.PI / 180; g.state = 'aiming'; g.grab = { x: 0, y: 0 };
      g.aimTo({ x: r.x - 62 * Math.cos(a), y: r.y + 62 * Math.sin(a) }); out[deg] = g.plan && g.plan.i; g.cancelAim(); }
    return out; })()`);
  check('full pull reaches XHigh (30/45/60 deg)', reach[45] === 3 && reach[30] === 3 && reach[60] === 3, JSON.stringify(reach));
  const gaps = await ev(`(() => { const b = [...${EFFORT}.querySelectorAll('.br-labels button')].map(x => x.getBoundingClientRect()); return b.slice(1).map((r, i) => Math.round(r.left - b[i].right)); })()`);
  check('effort labels have clear space between them', gaps.every((g) => g >= 6), JSON.stringify(gaps));
  await sleep(600);

  // Drag the ember back and release: the aim prediction must be what gets committed.
  const cv = await rectOf(`${EFFORT}.querySelector('canvas')`);
  const ex = cv.x + 76, ey = cv.y + (cv.h - 16 - 60);
  await mouse('mouseMoved', ex, ey); await mouse('mousePressed', ex, ey);
  for (let i = 1; i <= 8; i++) { await mouse('mouseMoved', ex - i * 5.5, ey + i * 4.5); await sleep(16); }
  const aim = await ev(`(() => { const g = __brightRainbow.debug.game; return { state: g.state, pred: g.plan && g.plan.i, hdr: ${EFFORT}.querySelector('.effort-val').textContent }; })()`);
  check('aiming predicts a tier and the header shows it', aim.state === 'aiming' && aim.pred >= 0 && aim.hdr.startsWith('\u2192'), JSON.stringify(aim));
  await shot('effort-aiming');
  await mouse('mouseReleased', ex - 44, ey + 36);
  await sleep(2500);
  const want = ['Low', 'Medium', 'High', 'XHigh'][aim.pred];
  check('release commits exactly the predicted tier', (await lastCommit()) === `Gemini 4 Hydrogen (${want})`, `${await lastCommit()} vs ${want}`);
  check('uses raw setter: panel stays open', (await ev('__mock.closes')) === 0 && (await ev(`!!document.querySelector('[data-testid="model-selector-panel"]')`)));
  await sleep(1500);
  check('rAF stops after the shot (0 fps idle)', (await ev('__brightRainbow.debug.game.raf')) === 0 && (await ev('__brightRainbow.debug.game.state')) === 'idle');

  // Keyboard: arrow fires an auto-shot one tier down.
  const before = (await ev('__brightRainbow.state()')).effort.index;
  await ev(`${EFFORT}.querySelector('.br-game').focus()`);
  await press('ArrowLeft', 'ArrowLeft', 37);
  await sleep(2600);
  const tiersAll = ['Low', 'Medium', 'High', 'XHigh'];
  check('ArrowLeft auto-shoots one tier down and commits', (await lastCommit()) === `Gemini 4 Hydrogen (${tiersAll[Math.max(0, before - 1)]})`, await lastCommit());

  // Label click.
  const low = await rectOf(`${EFFORT}.querySelectorAll('.br-labels button')[0]`);
  await click(low.cx, low.cy);
  await sleep(2600);
  check('clicking the "Low" label shoots and commits', (await lastCommit()) === 'Gemini 4 Hydrogen (Low)', await lastCommit());

  // Gear settings.
  const gear = await rectOf(`${EFFORT}.querySelector('.gear')`);
  await click(gear.cx, gear.cy);
  await sleep(100);
  check('gear opens settings (Sound, Calm, Cat, Aim)', /Sound.*Calm.*Koi.*Cat.*Off.*Black.*White.*Aim/.test(await ev(`${EFFORT}.querySelector('.gear-pop').textContent`)));
  const calmRow = await rectOf(`${EFFORT}.querySelectorAll('.gset')[1]`);
  await click(calmRow.cx, calmRow.cy);
  check('calm mode toggles and is saved', (await ev('__brightRainbow.settings.calm')) === true && (await ev(`__brightRainbow.saved.settings.calm`)) === true);
  const catBtn = (v) => rectOf(`${EFFORT}.querySelector('.gear-pop .seg[aria-label="Cat"] [data-v="${v}"]')`);
  let b = await catBtn('white'); await click(b.cx, b.cy); await sleep(100);
  check('White coat applies to the cat and is saved', (await ev(`document.querySelector('[data-bright-rainbow="cat"]').shadowRoot.querySelector('.cat').classList.contains('white')`)) && (await ev(`__brightRainbow.saved.settings.catColor`)) === 'white');
  await shot('cat-white');
  b = await catBtn('off'); await click(b.cx, b.cy); await sleep(100);
  check('turning the cat off removes it', (await ev(`document.querySelectorAll('[data-bright-rainbow="cat"]').length`)) === 0);
  await shot('effort-gear');
  b = await catBtn('black'); await click(b.cx, b.cy);
  await click(calmRow.cx, calmRow.cy); // restore defaults
  await sleep(1700);
  check('cat comes back black when picked', (await ev(`(() => { const c = document.querySelectorAll('[data-bright-rainbow="cat"]'); return c.length === 1 && !c[0].shadowRoot.querySelector('.cat').classList.contains('white'); })()`)));

  // 3 everyday/animated effort styles (Pill, Notch, Wave) + 8-color dark-tuned palette.
  {
    const styleBtn = (v) => rectOf(`${EFFORT}.querySelector('.gear-pop .seg[aria-label="Style"] [data-v="${v}"]')`);
    const swBtn = (v) => rectOf(`${EFFORT}.querySelector('.gear-pop .swatches [data-v="${v}"]')`);
    const toggleGear = async () => {
      const g = await rectOf(`${EFFORT}.querySelector('.gear')`);
      await click(g.cx, g.cy);
      await sleep(100);
    };

    // 01 · Pill
    const sb = await styleBtn('pill'); await click(sb.cx, sb.cy); await sleep(120);
    check('Style switches to Pill and hides slingshot canvas',
      (await ev(`__brightRainbow.settings.effortStyle`)) === 'pill' &&
      (await ev(`!${EFFORT}.querySelector('[data-style="pill"]').hidden && ${EFFORT}.querySelector('.br-game').hidden`)));
    const cyanSw = await swBtn('cyan'); await click(cyanSw.cx, cyanSw.cy); await sleep(80);
    check('Cyan Mist swatch updates accent and persists',
      (await ev(`__brightRainbow.settings.effortColor`)) === 'cyan' &&
      (await ev(`document.querySelector('[data-bright-rainbow="effort"]').style.getPropertyValue('--pill-accent').trim()`)) === '#38bdf8');
    const periSw = await swBtn('periwinkle'); await click(periSw.cx, periSw.cy); await sleep(80);
    await toggleGear();
    const trk = await rectOf(`${EFFORT}.querySelector('.pill-track')`);
    await mouse('mouseMoved', trk.cx, trk.cy);
    await mouse('mousePressed', trk.cx, trk.cy);
    await mouse('mouseMoved', trk.x + trk.w - 10, trk.cy);
    await sleep(60);
    const previewVal = await ev(`${EFFORT}.querySelector('.effort-val').textContent`);
    await mouse('mouseReleased', trk.x + trk.w - 10, trk.cy);
    await sleep(120);
    check('Pill slider previews while dragging and commits XHigh on release',
      previewVal === 'Extra High' && (await lastCommit()) === 'Gemini 4 Hydrogen (XHigh)',
      `${previewVal} | ${await lastCommit()}`);
    await ev(`${EFFORT}.querySelector('.pill-track').focus()`);
    await press('ArrowLeft', 'ArrowLeft', 37);
    await sleep(100);
    check('Pill ArrowLeft steps down to High and commits', (await lastCommit()) === 'Gemini 4 Hydrogen (High)', await lastCommit());
    await shot('effort-pill-dark');

    // 02 · Notch
    await toggleGear();
    const nb = await styleBtn('notch'); await click(nb.cx, nb.cy); await sleep(120);
    await toggleGear();
    check('Style switches to Notch rail',
      (await ev(`__brightRainbow.settings.effortStyle`)) === 'notch' &&
      (await ev(`!${EFFORT}.querySelector('[data-style="notch"]').hidden`)));
    await ev(`${EFFORT}.querySelector('.notch-stage').focus()`);
    await press('ArrowLeft', 'ArrowLeft', 37);
    await sleep(100);
    check('Notch ArrowLeft steps to Medium and commits', (await lastCommit()) === 'Gemini 4 Hydrogen (Medium)', await lastCommit());
    await shot('effort-notch-dark');

    // 08 · Wave + Heat Ramp dynamic palette
    await toggleGear();
    const wb = await styleBtn('wave'); await click(wb.cx, wb.cy); await sleep(120);
    const heatSw = await swBtn('heat'); await click(heatSw.cx, heatSw.cy); await sleep(100);
    await toggleGear();
    check('Style switches to Wave with 19 equalizer bars',
      (await ev(`__brightRainbow.settings.effortStyle`)) === 'wave' &&
      (await ev(`${EFFORT}.querySelectorAll('.wave-bar').length`)) === 19);
    const medColor = await ev(`document.querySelector('[data-bright-rainbow="effort"]').style.getPropertyValue('--pill-accent').trim()`);
    await ev(`${EFFORT}.querySelector('.wave-stage').focus()`);
    await press('End', 'End', 35);
    await sleep(120);
    const xhighColor = await ev(`document.querySelector('[data-bright-rainbow="effort"]').style.getPropertyValue('--pill-accent').trim()`);
    check('Wave End commits XHigh and Heat Ramp shifts accent per tier',
      (await lastCommit()) === 'Gemini 4 Hydrogen (XHigh)' && medColor === '#38bdf8' && xhighColor === '#fb7185',
      `${medColor} -> ${xhighColor} | ${await lastCommit()}`);
    await shot('effort-wave-dark');

    // Narrow 344px containment + restore defaults
    await viewport(360, 700);
    await ev(`document.documentElement.style.setProperty('--pw', '344px')`);
    await sleep(150);
    const pPanel = await rectOf(`document.querySelector('[data-testid="model-selector-panel"]')`);
    const pCard = await rectOf(`${EFFORT}.querySelector('.effort')`);
    check('Wave/simple card fits a 344px narrow panel', pCard.x >= pPanel.x && pCard.x + pCard.w <= pPanel.x + pPanel.w + 0.5, JSON.stringify({ panel: pPanel.w, card: pCard.w }));
    await viewport(900, 700);
    await ev(`document.documentElement.style.removeProperty('--pw')`);
    await toggleGear();
    const backPeri = await swBtn('periwinkle'); await click(backPeri.cx, backPeri.cy); await sleep(80);
    const backSl = await styleBtn('slingshot'); await click(backSl.cx, backSl.cy); await sleep(120);
    await toggleGear();
    check('Style switches back to Slingshot cleanly', (await ev(`__brightRainbow.settings.effortStyle`)) === 'slingshot' && (await ev(`!${EFFORT}.querySelector('.br-game').hidden`)));
  }

  // ---- Soot's motion engine ----
  const SOOT = `__brightRainbow.debug.soot`;
  const STAGE = `document.querySelector('[data-bright-rainbow="catstage"]').shadowRoot`;
  await ev(`${SOOT}.nextAct = Date.now() + 1e9; 1`); // no idle acts during the tests
  const untilIdle = async (ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (!(await ev(`!!${SOOT}.job`))) return true; await sleep(80); } return false; };
  // Walk: stands up, real leg motion, arrives exactly where it was sent, sits. Planted paws must not
  // slide along the floor (the stride matches the body's travel).
  await ev(`(() => { const s = ${SOOT}, g = __brightRainbow.debug.catGeo(); window.__walkT = Math.round(Math.max(g.lo, Math.min(g.hi, s.x + (s.x - g.lo > 130 ? -120 : 120)))); window.__walk = { standing: false, legMoved: false, samples: [] };
    s.stroll(window.__walkT);
    const paw = s.rigEls.legs[0].paw; let prevA = null;
    const loop = () => { if (!s.job) return; const w = window.__walk, l = s.rig.legs[0];
      if (s.host.classList.contains('standing')) w.standing = true;
      if (prevA != null && Math.abs(l.a - prevA) > 0.5) w.legMoved = true; prevA = l.a;
      if (s.v > 12) { const r = paw.getBoundingClientRect(); w.samples.push({ x: r.left + r.width / 2, lift: l.lift }); }
      requestAnimationFrame(loop); };
    requestAnimationFrame(loop); return 1; })()`);
  await untilIdle(15000); await sleep(150);
  const walk = await ev(`(() => { const s = ${SOOT}, w = window.__walk; let drift = 0, run = [];
    for (const p of w.samples.concat({ lift: 1 })) { if (p.lift < 0.03) run.push(p.x); else { if (run.length > 2) drift = Math.max(drift, Math.max(...run) - Math.min(...run)); run = []; } }
    return { standing: w.standing, legMoved: w.legMoved, end: Math.round(s.x), target: window.__walkT, sat: !s.host.classList.contains('standing'), drift: +drift.toFixed(2), n: w.samples.length }; })()`);
  check('cat stands, walks with leg motion, arrives exactly where sent, sits', walk.standing && walk.legMoved && Math.abs(walk.end - walk.target) <= 1 && walk.sat, JSON.stringify(walk));
  check('planted paws do not skate while it walks', walk.n > 10 && walk.drift < 2.5, JSON.stringify(walk));
  {
    const chips = await ev(`Math.max(...[...document.querySelectorAll('[data-testid="input-box-bottom-toolbar"] button')].map(b => b.getBoundingClientRect().right))`);
    let worst = Infinity;
    for (let k = 0; k < 2; k++) { await ev(`${SOOT}.stroll(-5000); 1`); await untilIdle(15000); worst = Math.min(worst, await ev(`${SOOT}.x`)); }
    check('strolls never wander over the workspace chips', worst >= chips, JSON.stringify({ chips: Math.round(chips), worst: Math.round(worst), geo: await ev('__brightRainbow.debug.catGeo()') }));
    await ev(`${SOOT}.stroll(1e5); 1`); await untilIdle(15000);
  }
  // Pick it up and put it anywhere; it hangs by the scruff while held and lands where dropped.
  {
    const cr = await rectOf(`document.querySelector('[data-bright-rainbow="cat"]')`);
    await mouse('mouseMoved', cr.cx, cr.cy); await mouse('mousePressed', cr.cx, cr.cy);
    for (let i = 1; i <= 12; i++) { await mouse('mouseMoved', cr.cx + (260 - cr.cx) * i / 12, cr.cy + (200 - cr.cy) * i / 12); await sleep(16); }
    const held = await ev(`(() => { const s = ${SOOT}; return s.host.classList.contains('held') && s.rig.pitch < -40; })()`);
    await mouse('mouseReleased', 260, 200); await untilIdle(5000); await sleep(200);
    const g = await ev('__brightRainbow.debug.catGeo()');
    const r = await rectOf(`document.querySelector('[data-bright-rainbow="cat"]')`);
    check('drag: it hangs by the scruff while held', held);
    check('drag: drop it anywhere and it stays there (saved)', g.mode === 'free' && Math.abs(r.cx - 260) < 8 && Math.abs(r.y + r.h - 230) < 8 && (await ev(`__brightRainbow.saved.cat.mode`)) === 'free', JSON.stringify({ g, r }));
    const card = await rectOf(`document.querySelector('.card')`);
    await mouse('mouseMoved', r.cx, r.cy); await mouse('mousePressed', r.cx, r.cy);
    for (let i = 1; i <= 12; i++) { await mouse('mouseMoved', r.cx + (card.x + card.w - 140 - r.cx) * i / 12, r.cy + (card.y - 30 - r.cy) * i / 12); await sleep(16); }
    await mouse('mouseReleased', card.x + card.w - 140, card.y - 30); await untilIdle(5000); await sleep(200);
    const home = await ev(`(() => { const c = document.querySelector('[data-bright-rainbow="cat"]').getBoundingClientRect(), f = document.querySelector('.card').getBoundingClientRect(); return { mode: __brightRainbow.debug.catGeo().mode, bottom: Math.round(c.bottom), top: Math.round(f.top), saved: __brightRainbow.saved.cat.mode }; })()`);
    check('drag: drop it near the composer and it goes back home on the edge', home.mode === 'composer' && home.saved === 'composer' && home.bottom > home.top - 6 && home.bottom < home.top + 12, JSON.stringify(home));
  }
  // Click opens the emote picker.
  const catR = await rectOf(`document.querySelector('[data-bright-rainbow="cat"]')`);
  await click(catR.cx, catR.cy); await sleep(150);
  const picks = await ev(`[...document.querySelector('[data-bright-rainbow="cat"]').shadowRoot.querySelectorAll('.emote-pick [data-emote]')].map(b => b.dataset.emote).join(',')`);
  check('clicking the cat opens the emote picker', picks === 'pet,butterfly,yarn,laser,snack', picks);
  await shot('cat-picker');
  const bf = await rectOf(`document.querySelector('[data-bright-rainbow="cat"]').shadowRoot.querySelector('[data-emote="butterfly"]')`);
  await click(bf.cx, bf.cy); await sleep(1500);
  check('butterfly emote: picker closes, butterfly flies on the stage', await ev(`!document.querySelector('[data-bright-rainbow="cat"]').shadowRoot.querySelector('.emote-pick') && !!${STAGE}.querySelector('.prop.bfly')`));
  await shot('cat-butterfly');
  await untilIdle(25000);
  // Each emote: its prop appears, the cat really chases/acts, everything cleans up, the cat sits.
  const emoteRun = {};
  for (const id of ['butterfly', 'yarn', 'laser', 'snack']) {
    await ev(`window.__e = { x0: ${SOOT}.x, s0: { ...${SOOT}.stats }, moved: 0 }; ${SOOT}.emote('${id}'); (function m() { const s = ${SOOT}; if (!s.job) return; window.__e.moved = Math.max(window.__e.moved, Math.abs(s.x - window.__e.x0)); requestAnimationFrame(m); })(); 1`);
    await sleep(700);
    const hadProp = await ev(`!!${STAGE}.querySelector('.prop')`);
    const done = await untilIdle(25000);
    emoteRun[id] = { hadProp, done, ...(await ev(`(() => { const s = ${SOOT}, e = window.__e; return { clean: !${STAGE}.querySelector('.prop'), sat: !s.host.classList.contains('standing'), moved: Math.round(e.moved), d: Object.fromEntries(Object.keys(e.s0).map(k => [k, s.stats[k] - e.s0[k]])) }; })()`)) };
  }
  const ok = (r) => r.hadProp && r.done && r.clean && r.sat;
  check('every emote plays and cleans up (butterfly, yarn, laser, snack)', Object.values(emoteRun).every(ok), JSON.stringify(emoteRun));
  check('laser: the cat sprints after the dot (several chases, real distance)', emoteRun.laser.d.chases >= 3 && emoteRun.laser.moved > 40, JSON.stringify(emoteRun.laser));
  check('yarn: the cat bats the ball several times, then pounces on it', emoteRun.yarn.d.bats >= 3 && emoteRun.yarn.d.pounces === 1, JSON.stringify(emoteRun.yarn));
  check('butterfly: the cat stalks and leaps at it', emoteRun.butterfly.d.leaps >= 1, JSON.stringify(emoteRun.butterfly));
  check('snack: the cat walks over to the fish', emoteRun.snack.moved > 10, JSON.stringify(emoteRun.snack));
  const emote = await ev(`(async () => { const soot = ${SOOT}; for (let i = 0; i < 3; i++) soot.pet(); await new Promise(r => setTimeout(r, 400)); return [...soot.host.querySelectorAll('.bub')].map(b => b.textContent).join(''); })()`);
  check('petting shows emotes (heart, note)', emote.includes('♥') && emote.includes('♪'), emote);

  // Narrow panel: game fits.
  await viewport(360, 700);
  await ev(`document.documentElement.style.setProperty('--pw', '344px')`);
  await sleep(300);
  const panel = await rectOf(`document.querySelector('[data-testid="model-selector-panel"]')`);
  const card = await rectOf(`${EFFORT}.querySelector('.effort')`);
  check('effort card fits a 344px panel', card.x >= panel.x && card.x + card.w <= panel.x + panel.w + 0.5, JSON.stringify({ panel: panel.w, card: card.w }));
  const reachN = await ev(`(() => { const g = __brightRainbow.debug.game; if (!g) return null; const r = g.rest, out = { W: g.W };
    for (const deg of [30, 45, 60]) { const a = deg * Math.PI / 180; g.state = 'aiming'; g.grab = { x: 0, y: 0 };
      g.aimTo({ x: r.x - 62 * Math.cos(a), y: r.y + 62 * Math.sin(a) }); out[deg] = g.plan && g.plan.i; g.cancelAim(); }
    return out; })()`);
  check('narrow panel: full pull still reaches XHigh', reachN && reachN[30] === 3 && reachN[45] === 3 && reachN[60] === 3, JSON.stringify(reachN));
  await shot('effort-344');
  await viewport(900, 700);

  // Close: game unmounts and the hidden rows come back.
  await press('Escape', 'Escape', 27);
  await click(trig.cx, trig.cy);
  await sleep(150);
  check('game unmounts when panel closes', (await ev(`document.querySelectorAll('[data-bright-rainbow="effort"]').length`)) === 0 && (await ev(`document.querySelectorAll('[data-br-hidden]').length`)) === 0,
    await ev(`JSON.stringify({ effort: document.querySelectorAll('[data-bright-rainbow="effort"]').length, hidden: document.querySelectorAll('[data-br-hidden]').length, panel: !!document.querySelector('[data-testid="model-selector-panel"]'), trig: document.querySelector('[data-testid="model-selector-trigger"]').getBoundingClientRect().toJSON(), at: (() => { const e = document.elementFromPoint(${trig.cx}, ${trig.cy}); return e && (e.tagName + '.' + (e.dataset.brightRainbow || e.className)); })(), fit: __brightRainbow.debug.fit() })`));

  // Security: zero innerHTML/eval/new Function in the injected client.
  const clientDir = path.join(HERE, '..', 'client');
  const client = fs.readdirSync(clientDir).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(clientDir, f), 'utf8')).join('\n');
  check('client has no innerHTML/eval/new Function', !/\.(innerHTML|outerHTML)\s*=|\beval\(|new Function\(|insertAdjacentHTML\(/.test(client));

  // Reload: daemon re-injects on the new execution context.
  await ev('window.__brightRainbowBeforeReload = 1');
  await page.send('Page.reload');
  await sleep(300);
  check('daemon re-injects after reload', await waitFor('!!window.__brightRainbow && !window.__brightRainbowBeforeReload'));
  check('no duplicate hosts after reload', await waitFor(`document.querySelectorAll('[data-bright-rainbow="hud"]').length === 1 && document.querySelectorAll('[data-bright-rainbow="cat"]').length === 1`, 4000));

  check('zero page errors', errors.length === 0 && (await ev('__brightRainbow.debug.errors.length')) === 0, errors.concat(await ev('__brightRainbow.debug.errors')).join(' | '));

  // ---- Settings survive a restart ----
  // A real restart gives the page a new origin (new port) with empty localStorage, so the only thing that
  // can carry settings over is the daemon's state file. Simulate exactly that: wipe storage, reload.
  await ev(`__brightRainbow.setSetting('koi', false); __brightRainbow.setSetting('sound', false); __brightRainbow.setSetting('catColor', 'white'); 1`);
  await sleep(800);
  const onDisk = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  check('settings are written to the state file', onDisk.settings && onDisk.settings.koi === false && onDisk.settings.sound === false && onDisk.settings.catColor === 'white', JSON.stringify(onDisk));
  await ev(`localStorage.clear(); window.__brBeforeRestart = true`);
  await page.send('Page.reload');
  await waitFor('!!window.__brightRainbow && !window.__brBeforeRestart');
  const back = await ev(`({ koi: __brightRainbow.settings.koi, sound: __brightRainbow.settings.sound, coat: __brightRainbow.settings.catColor, canvas: !!document.querySelector('[data-bright-rainbow="koi"]') })`);
  check('settings come back after a restart (storage wiped)', back.koi === false && back.sound === false && back.coat === 'white' && back.canvas === false, JSON.stringify(back));
  await ev(`__brightRainbow.setSetting('koi', true); __brightRainbow.setSetting('sound', true); __brightRainbow.setSetting('catColor', 'black'); 1`);
  await sleep(600);

  // ---- Antigravity 2.39 shapes: same features, data found in the new places ----
  await ev(`sessionStorage.setItem('shape', '239'); window.__brBefore239 = true`);
  await page.send('Page.reload');
  await waitFor('!!window.__brightRainbow && !window.__brBefore239');
  check('2.39: limits load from the cloud-code service', await waitFor(`(() => { const h = document.querySelector('[data-bright-rainbow="hud"]'); return !!h && h.shadowRoot.querySelectorAll('.cell-pill').length === 2 && __mock.quotaCalls > 0; })()`, 6000));
  check('2.39: gauge reads the conversation in the URL, not another open one', await waitFor(`(() => { const h = document.querySelector('[data-bright-rainbow="hud"]'); const g = h && h.shadowRoot.querySelector('.ctx-gauge'); return !!g && /190K/.test(g.textContent) && /512K/.test(g.textContent); })()`, 8000), await ev(`JSON.stringify(__brightRainbow.state().hud.context)`));
  {
    const c = await ev(`__brightRainbow.state().hud.context`);
    check('2.39: names the model the conversation ran on, and new token types by their own name', c.model === 'Gemini 4 Neon (High)' && c.parts.map((p) => p.label).join(',') === 'System,Tools,Skills & agents,Conversation,Browser Snapshots', JSON.stringify(c));
    const g = await rectOf(`${HUD}.querySelector('.ctx-gauge')`);
    await click(g.cx, g.cy); await sleep(400);
    const card = await ev(`${HUD}.querySelector('.ctx-card').textContent`);
    check('2.39: card shows the model max and where Antigravity compacts (from its model list)', /Gemini 4 Neon \(High\)/.test(card) && /Compacts at512K/.test(card) && /Model max1M/.test(card) && /replies up to 262K/.test(card) && /Last compactedNot yet/.test(card) && /model could hold 1M/.test(card) && c.modelMax === 1048576, card.slice(0, 400));
    const prevUsed = await ev(`__mock.usage239.estimatedTokensUsed`);
    await ev(`__mock.usage239.estimatedTokensUsed = 40000; 1`);
    const after = await waitFor(`/Last compactedjust now, \\d+K \u2192 40K/.test(${HUD}.querySelector('.ctx-card').textContent)`, 6000);
    check('2.39: a compaction (usage falls sharply) is noted and saved', after && (await ev(`JSON.stringify(Object.values(__brightRainbow.saved.compactions || {})[0] || [])`)).includes('"to":40000'), await ev(`${HUD}.querySelector('.ctx-card').textContent.slice(0, 300)`));
    await ev(`__mock.usage239.estimatedTokensUsed = ${prevUsed}; 1`);
    // A conversation that doesn't say which model it ran on: the model id comes from the selector.
    await ev(`delete __mock.mine.executorMetadata; 1`);
    check('2.39: model max still found when the conversation has no model info (selector modelId)', await waitFor(`/Model max1M/.test(${HUD}.querySelector('.ctx-card').textContent) && /replies up to 66K/.test(${HUD}.querySelector('.ctx-card').textContent)`, 6000), await ev(`${HUD}.querySelector('.ctx-card').textContent.slice(0, 300)`));
    await ev(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await mouse('mousePressed', 5, 5); await mouse('mouseReleased', 5, 5); await sleep(200);
  }
  {
    const chip = await rectOf(`${AGENT}.querySelector('.agent-chip')`);
    await click(chip.cx, chip.cy); await sleep(300);
    const names = await ev(`[...${AGENT}.querySelectorAll('.agent-pop .opt b')].map(b => b.textContent).join(',')`);
    check('2.39: agent list comes from the agent service (hidden and disabled skipped)', names === 'Main Agent,reviewer,planner' && (await ev('JSON.stringify(__mock.agentUris)')) === '["file:///d%3A/proj"]', names + ' ' + (await ev('JSON.stringify(__mock.agentUris)')));
    const row = await rectOf(`${AGENT}.querySelectorAll('.agent-pop .opt')[1]`);
    const under = await ev(`(() => { const e = document.elementFromPoint(${row.cx}, ${row.cy}); return e ? document.elementsFromPoint(${row.cx}, ${row.cy}).slice(0, 4).map(n => n.tagName + '.' + (n.getAttribute('data-bright-rainbow') || n.id || n.className)).join(' > ') + ' vw=' + innerWidth + ' comp=' + JSON.stringify(document.querySelector('#composer').getBoundingClientRect().toJSON()) + ' open=' + !${AGENT}.querySelector('.agent-pop').hidden : 'none'; })()`);
    await click(row.cx, row.cy); await sleep(300);
    check('2.39: picking an agent calls the setter and updates the chip', (await ev('__mock.agentPicks.join()')) === 'reviewer@file:///a/reviewer.md' && (await ev(`${AGENT}.querySelector('.agent-chip').textContent`)).includes('reviewer'), (await ev('__mock.agentPicks.join()')) + ' | ' + (await ev(`${AGENT}.querySelector('.agent-chip').textContent`)) + ' | ' + JSON.stringify(row) + ' | under: ' + under);
  }
  check('2.39: zero errors', (await ev('__brightRainbow.debug.errors.length')) === 0, (await ev('__brightRainbow.debug.errors')).join(' | '));
  await ev(`sessionStorage.removeItem('shape')`);

  // Teardown through the daemon CLI.
  const rm = spawn(process.execPath, [path.join(HERE, '..', 'daemon', 'main.mjs'), '--remove'], { env: { ...process.env, BR_DEVTOOLS_FILE: portFile } });
  await new Promise((r) => rm.on('exit', r));
  check('--remove tears down every node and the global', (await ev(`!window.__brightRainbow && document.querySelectorAll('[data-bright-rainbow]').length === 0`)));
} catch (err) {
  check('harness ran without exceptions', false, err.stack);
} finally {
  page?.close();
  daemon.kill();
  browser.kill();
  server.close();
  await sleep(300);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) { console.log('\n--- daemon log ---\n' + daemonLog); process.exitCode = 1; }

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
const daemon = spawn(process.execPath, [path.join(HERE, '..', 'daemon', 'main.mjs')], { env: { ...process.env, BR_DEVTOOLS_FILE: portFile, BR_NO_RELAUNCH_PROMPT: "1", BR_NO_SHORTCUT_FIX: "1" }, stdio: ['ignore', 'ignore', 'pipe'] });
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
  const QUOTA = `document.querySelector('[data-bright-rainbow="quota"]').shadowRoot`;
  const lastCommit = () => ev('__mock.commits[__mock.commits.length - 1]');

  await viewport(900, 700);

  // ---- Injection ----
  check('daemon injects payload', await waitFor('!!window.__brightRainbow'));

  // ---- Quota chips ----
  check('quota chips mount in composer footer', await waitFor(`!!document.querySelector('.agy-composer-footer [data-bright-rainbow="quota"]')`));
  await waitFor(`${QUOTA}.querySelector('.chip .v').textContent !== '--'`);
  const chipText = await ev(`[...${QUOTA}.querySelectorAll('.chip')].map(c => c.textContent)`);
  check('5h and Wk chips show live remaining %', JSON.stringify(chipText) === JSON.stringify(['5h49%', 'Wk53%']), JSON.stringify(chipText));
  check('chips sit before the model button', await ev(`document.querySelector('[data-bright-rainbow="quota"]').nextElementSibling.classList.contains('wrap')`));
  await ev(`__mock.remaining5h = 0.12; __brightRainbow.refreshQuota()`);
  await sleep(150);
  check('5h chip goes critical at <=15%', (await ev(`${QUOTA}.querySelector('[data-kind="5h"]').dataset.level`)) === 'crit');
  await ev(`__mock.remaining5h = 0.3; __brightRainbow.refreshQuota()`);
  await sleep(150);
  check('5h chip warns at <=35%', (await ev(`${QUOTA}.querySelector('[data-kind="5h"]').dataset.level`)) === 'warn');
  const chip = await rectOf(`${QUOTA}.querySelector('[data-kind="5h"]')`);
  await click(chip.cx, chip.cy);
  await sleep(100);
  const cardText = await ev(`${QUOTA}.querySelector('.card').textContent`);
  check('mini-card lists both groups with pace', /Gemini Models/.test(cardText) && /Claude \/ GPT/.test(cardText) && /(On track|Burning fast|Depleting early)/.test(cardText), cardText.slice(0, 120));
  await shot('quota-card');
  await mouse('mousePressed', 20, 20); await mouse('mouseReleased', 20, 20);
  check('mini-card closes on outside click', await ev(`${QUOTA}.querySelector('.card').style.display === 'none'`));
  const calls = await ev('__mock.quotaCalls');
  check('quota polling is calm (no fetch storm)', calls <= 6, `${calls} calls`);

  // ---- Effort slider ----
  const trig = await rectOf(`document.querySelector('[data-testid="model-selector-trigger"]')`);
  await click(trig.cx, trig.cy);
  check('slider mounts inside model selector panel', await waitFor(`!!document.querySelector('[data-testid="model-selector-panel"] [data-bright-rainbow="effort"]')`, 2000));
  let st = (await ev('__brightRainbow.state()')).effort;
  check('discovers 4 effort tiers, Medium selected', JSON.stringify(st.stops) === '["Low","Med","High","XHigh"]' && st.index === 1, JSON.stringify(st));
  check('idle = no rAF loop', (await ev('__brightRainbow.debug.rafActive')) === false);
  await shot('slider-idle-900');

  // Slingshot: pull the knob LEFT, launches RIGHT to XHigh.
  const thumb = await rectOf(`${EFFORT}.querySelector('.thumb')`);
  await mouse('mouseMoved', thumb.cx, thumb.cy);
  await mouse('mousePressed', thumb.cx, thumb.cy);
  for (let i = 1; i <= 8; i++) { await mouse('mouseMoved', thumb.cx - i * 9, thumb.cy + i * 2); await sleep(16); }
  st = (await ev('__brightRainbow.state()')).effort;
  const dotsShown = await ev(`[...${EFFORT}.querySelectorAll('.arc')].filter(c => c.style.display !== 'none').length`);
  check('aiming phase draws tether + dotted arc', st.phase === 'aiming' && dotsShown >= 8, `phase=${st.phase} dots=${dotsShown}`);
  check('aiming is event-driven (no rAF)', (await ev('__brightRainbow.debug.rafActive')) === false);
  const orb = await rectOf(`${EFFORT}.querySelector('.orb')`);
  const card = await rectOf(`${EFFORT}.querySelector('.card')`);
  const hdr = await rectOf(`${EFFORT}.querySelector('.hdr')`);
  check('pulled orb stays inside card, below header', orb.x >= card.x - 1 && orb.x + orb.w <= card.x + card.w + 1 && orb.y >= hdr.y + hdr.h - 1, JSON.stringify({ orb, card: [card.x, card.y, card.w, card.h] }));
  check('header readout switches to target', (await ev(`${EFFORT}.querySelector('.val').textContent`)) === 'Extra High');
  await shot('slider-aiming');
  await mouse('mouseReleased', thumb.cx - 72, thumb.cy + 16);
  await sleep(120);
  check('flying phase runs rAF', (await ev('__brightRainbow.debug.rafActive')) === true && (await ev('__brightRainbow.state().effort.phase')) === 'flying');
  await sleep(1000);
  check('commits XHigh on touchdown', (await lastCommit()) === 'Gemini 4 Hydrogen (XHigh)');
  check('uses raw setter: panel stays open', (await ev('__mock.closes')) === 0 && (await ev(`!!document.querySelector('[data-testid="model-selector-panel"]')`)));
  check('rAF stops after impact (0 fps idle)', (await ev('__brightRainbow.debug.rafActive')) === false && (await ev('__brightRainbow.state().effort.phase')) === 'idle');

  // Keyboard hop.
  await ev(`${EFFORT}.querySelector('.stage').focus()`);
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
  await sleep(900);
  check('ArrowLeft hops to High and commits', (await lastCommit()) === 'Gemini 4 Hydrogen (High)');

  // Stop label click.
  const low = await rectOf(`${EFFORT}.querySelectorAll('.stop')[0]`);
  await click(low.cx, low.cy);
  await sleep(900);
  check('clicking "Low" label hops and commits', (await lastCommit()) === 'Gemini 4 Hydrogen (Low)');
  check('quota chip follows active model group', (await ev(`[...${QUOTA}.querySelectorAll('.chip')].map(c => c.textContent).join()`)) === '5h30%,Wk53%');

  // Narrow (360) and wide (520+) panels.
  for (const [w, pw] of [[360, 360], [900, 560]]) {
    await viewport(w, 700);
    await ev(`document.documentElement.style.setProperty('--pw', '${pw}px')`);
    await sleep(200);
    const panel = await rectOf(`document.querySelector('[data-testid="model-selector-panel"]')`);
    const c = await rectOf(`${EFFORT}.querySelector('.card')`);
    const labels = await ev(`[...${EFFORT}.querySelectorAll('.stop')].map(b => { const r = b.getBoundingClientRect(); return [r.left, r.right]; })`);
    const inside = c.x >= panel.x && c.x + c.w <= panel.x + panel.w + 0.5 && labels.every(([l, r]) => l >= c.x && r <= c.x + c.w);
    check(`slider fits ${pw}px panel (card + labels inside)`, inside, JSON.stringify({ panel: panel.w, card: c.w }));
    await shot(`slider-${pw}`);
  }
  const size = await ev(`document.querySelector('[data-bright-rainbow="quota"]').dataset.size`);
  check('quota chips switch size with footer width', size === 'full', size);
  await viewport(360, 700); await sleep(150);
  check('quota chips go compact on narrow footer', (await ev(`document.querySelector('[data-bright-rainbow="quota"]').dataset.size`)) === 'compact');
  await viewport(900, 700);

  // Light theme.
  await ev(`document.body.className = 'theme-standalone theme-light light light-theme'`);
  await sleep(100);
  check('hosts follow light theme', (await ev(`[...document.querySelectorAll('[data-bright-rainbow]')].every(h => h.dataset.theme === 'light')`)));
  await shot('slider-light');
  await ev(`document.body.className = 'theme-standalone theme-dark dark dark-theme'`);

  // Close + reopen remounts cleanly.
  await click(trig.cx, trig.cy);
  await sleep(100);
  check('slider unmounts when panel closes', (await ev(`document.querySelectorAll('[data-bright-rainbow="effort"]').length`)) === 0);

  // Security: zero innerHTML/eval/new Function in the injected client.
  const client = ['core.js', 'slingshot-effort.js', 'quota-limits.js', 'boot.js'].map((f) => fs.readFileSync(path.join(HERE, '..', 'client', f), 'utf8')).join('\n');
  check('client has no innerHTML/eval/new Function', !/\.(innerHTML|outerHTML)\s*=|\beval\(|new Function\(|insertAdjacentHTML\(/.test(client));

  // Reload: daemon re-injects on the new execution context.
  await ev('window.__brightRainbowBeforeReload = 1');
  await page.send('Page.reload');
  await sleep(300);
  check('daemon re-injects after reload', await waitFor('!!window.__brightRainbow && !window.__brightRainbowBeforeReload'));
  check('no duplicate hosts after reload', await waitFor(`document.querySelectorAll('[data-bright-rainbow="quota"]').length === 1`, 4000));

  check('zero page errors', errors.length === 0 && (await ev('__brightRainbow.debug.errors.length')) === 0, errors.concat(await ev('__brightRainbow.debug.errors')).join(' | '));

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

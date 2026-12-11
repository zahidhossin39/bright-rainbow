#!/usr/bin/env node
// Bright Rainbow daemon — supervised by Antigravity as a sidecar.
//
//   node daemon/main.mjs              run forever: discover workbench windows, inject, re-inject on reload
//   node daemon/main.mjs --dev        same, plus hot-reload when client/ files change
//   node daemon/main.mjs --once       inject into open windows and exit
//   node daemon/main.mjs --state      print injected state as JSON and exit
//   node daemon/main.mjs --remove     tear down the injected UI and exit
//   node daemon/main.mjs --install    install plugin + add --remote-debugging-port=0 to shortcuts
//   node daemon/main.mjs --uninstall  remove UI, restore shortcuts, uninstall plugin

import fs from 'node:fs';
import { Cdp, readDevToolsPort, devToolsPortFile, isWorkbenchTarget } from './cdp.mjs';
import { buildPayload, CLIENT_DIR, REMOVE_SCRIPT, STATE_SCRIPT } from './payload.mjs';
import { readState, writeState } from './state.mjs';

const SAVE_BINDING = '__brightRainbowSave';

const args = new Set(process.argv.slice(2));
const log = (...m) => console.error(new Date().toISOString().slice(11, 19), '[bright-rainbow]', ...m);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Injector {
  constructor(cdp, payload, autoInject = true) {
    this.cdp = cdp;
    this.payload = payload;
    this.autoInject = autoInject;
    this.sessions = new Map(); // sessionId -> targetId
    this.targets = new Map();  // targetId -> sessionId | 'pending'
  }

  async start() {
    const { cdp } = this;
    cdp.on('Target.targetCreated', ({ targetInfo }) => this.consider(targetInfo));
    cdp.on('Target.targetInfoChanged', ({ targetInfo }) => this.consider(targetInfo));
    cdp.on('Target.targetDestroyed', ({ targetId }) => this.forget(targetId));
    cdp.on('Target.detachedFromTarget', ({ targetId, sessionId }) => this.forget(targetId || this.sessions.get(sessionId)));
    // The page saves its settings through a binding; we write them to disk (see state.mjs).
    cdp.on('Runtime.bindingCalled', ({ name, payload }, sessionId) => {
      if (name !== SAVE_BINDING || !this.sessions.has(sessionId)) return;
      try { if (!writeState(payload)) log('state save rejected'); } catch (err) { log('state save failed:', err.message); }
    });
    // A fresh default context in the main frame = first load or reload: inject.
    cdp.on('Runtime.executionContextCreated', ({ context }, sessionId) => {
      const targetId = this.sessions.get(sessionId);
      if (!this.autoInject || !targetId || !context.auxData || !context.auxData.isDefault || context.auxData.frameId !== targetId) return;
      this.inject(sessionId, context.id);
    });
    await cdp.send('Target.setDiscoverTargets', { discover: true });
    // Safety net: a window whose title arrives late is picked up within 5s even if no event fires.
    const rescan = setInterval(async () => {
      try { for (const t of (await cdp.send('Target.getTargets')).targetInfos) this.consider(t); } catch {}
    }, 5000);
    cdp.closed.then(() => clearInterval(rescan));
  }

  async consider(info) {
    if (!isWorkbenchTarget(info) || this.targets.has(info.targetId)) return;
    this.targets.set(info.targetId, 'pending');
    try {
      const { sessionId } = await this.cdp.send('Target.attachToTarget', { targetId: info.targetId, flatten: true });
      this.targets.set(info.targetId, sessionId);
      this.sessions.set(sessionId, info.targetId);
      if (this.autoInject) await this.cdp.send('Runtime.addBinding', { name: SAVE_BINDING }, sessionId);
      await this.cdp.send('Runtime.enable', {}, sessionId); // replays existing contexts -> inject
      log('attached', info.title);
    } catch (err) {
      this.targets.delete(info.targetId);
      log('attach failed:', err.message);
    }
  }

  forget(targetId) {
    const sid = this.targets.get(targetId);
    this.targets.delete(targetId);
    if (sid) this.sessions.delete(sid);
  }

  async evaluate(sessionId, expression, contextId) {
    const params = { expression, returnByValue: true, awaitPromise: false };
    if (contextId) params.contextId = contextId;
    const res = await this.cdp.send('Runtime.evaluate', params, sessionId);
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
    return res.result && res.result.value;
  }

  async inject(sessionId, contextId) {
    for (let attempt = 0; attempt < 20; attempt++) {
      try {
        // Saved settings ride along with every injection, read fresh so a reload sees the latest.
        const code = `(window.__brightRainbowSaved = ${JSON.stringify(readState())}), ${this.payload.code}`;
        const out = await this.evaluate(sessionId, code, contextId);
        if (out !== 'no-body') { log(out); return out; }
      } catch (err) {
        if (/context|Cannot find/i.test(err.message)) return null; // context replaced; a new event will follow
        log('inject error:', err.message);
        return null;
      }
      await sleep(250);
    }
    return null;
  }

  async evalAll(expression) {
    const out = [];
    for (const sid of this.sessions.keys()) {
      try { out.push(await this.evaluate(sid, expression)); } catch (err) { out.push('error: ' + err.message); }
    }
    return out;
  }
}

async function connect(payload, autoInject = true) {
  const info = readDevToolsPort();
  if (!info) throw new Error('no DevToolsActivePort at ' + devToolsPortFile() + ' (launch Antigravity with --remote-debugging-port=0)');
  const cdp = new Cdp(info.browserUrl);
  await cdp.open();
  const inj = new Injector(cdp, payload, autoInject);
  await inj.start();
  return inj;
}

// Wait until discovery has attached to every open workbench and Runtime.enable has replayed.
async function settle(inj, ms = 1500) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    await sleep(100);
    if (inj.targets.size && [...inj.targets.values()].every((v) => v !== 'pending')) { await sleep(300); return; }
  }
}

async function oneShot(expression) {
  const inj = await connect(buildPayload(), false); // inspect/remove only — never inject here
  await settle(inj);
  const out = await inj.evalAll(expression);
  inj.cdp.close();
  return out;
}

async function runForever() {
  let payload = buildPayload();
  let current = null;
  let backoff = 2000;

  if (args.has('--dev')) {
    let timer = null;
    fs.watch(CLIENT_DIR, () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        try { payload = buildPayload(); } catch (err) { return log('build failed:', err.message); }
        if (!current) return;
        current.payload = payload;
        for (const sid of current.sessions.keys()) current.inject(sid);
        log('hot-reloaded', payload.version);
      }, 150);
    });
  }

  // Antigravity updates can rewrite shortcuts and drop the flag: re-add it each time we start.
  if (process.env.BR_NO_SHORTCUT_FIX !== '1') try {
    const { shortcuts } = await import('./install.mjs');
    for (const line of shortcuts('add')) if (!line.startsWith('already')) log(line);
  } catch (err) { log('shortcut check skipped:', err.message); }

  const { maybeOfferRelaunch } = await import('./relaunch.mjs');
  for (;;) {
    try {
      current = await connect(payload);
      log('connected; payload', payload.version);
      backoff = 2000;
      await current.cdp.closed;
      log('Antigravity disconnected');
    } catch (err) {
      log(err.message);
      // No debug port: if Antigravity is running without the flag, offer a one-click relaunch.
      const r = await maybeOfferRelaunch(log);
      if (/declined|relaunching|helper|error/.test(r)) log('bare-launch check:', r);
      if (r === 'too-early') backoff = 2000; // re-check soon so the prompt shows ~8s after launch
    }
    current = null;
    await sleep(backoff);
    backoff = Math.min(15000, backoff * 1.5);
  }
}

async function main() {
  if (args.has('--install') || args.has('--uninstall')) {
    const { install, uninstall } = await import('./install.mjs');
    if (args.has('--uninstall')) {
      try { log('remove UI:', (await oneShot(REMOVE_SCRIPT)).join(', ') || 'no windows'); } catch (err) { log('remove UI skipped:', err.message); }
      return uninstall();
    }
    return install();
  }
  if (args.has('--once')) {
    const inj = await connect(buildPayload());
    await settle(inj, 3000);
    const out = await inj.evalAll(`window.__brightRainbow ? 'ok:' + window.__brightRainbow.version : 'missing'`);
    console.log(JSON.stringify(out));
    inj.cdp.close();
    return;
  }
  if (args.has('--state')) return console.log((await oneShot(STATE_SCRIPT)).join('\n'));
  if (args.has('--remove')) return console.log(JSON.stringify(await oneShot(REMOVE_SCRIPT)));
  return runForever();
}

main().catch((err) => { log('fatal:', err.message); process.exitCode = 1; });

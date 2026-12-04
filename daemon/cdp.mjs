// Minimal Chrome DevTools Protocol client over Node's built-in WebSocket (Node >= 22).
// Loopback only. Supports flattened sessions (Target.attachToTarget { flatten: true }).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function devToolsPortFile() {
  if (process.env.BR_DEVTOOLS_FILE) return process.env.BR_DEVTOOLS_FILE;
  if (process.platform === 'win32') return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Antigravity', 'DevToolsActivePort');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'Antigravity', 'DevToolsActivePort');
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'Antigravity', 'DevToolsActivePort');
}

// Returns { port, browserUrl } or null when the file is missing/malformed.
export function readDevToolsPort(file = devToolsPortFile()) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
  const [portLine, wsPath] = text.split(/\r?\n/);
  const port = Number(portLine);
  if (!Number.isInteger(port) || port <= 0 || port > 65535 || !wsPath || !wsPath.startsWith('/devtools/')) return null;
  return { port, browserUrl: `ws://127.0.0.1:${port}${wsPath}` };
}

export class Cdp {
  constructor(url) {
    const u = new URL(url);
    if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') throw new Error('CDP must be loopback: ' + url);
    this.url = url;
    this.nextId = 1;
    this.pending = new Map();
    this.handlers = new Map();
    this.closed = new Promise((resolve) => { this._resolveClosed = resolve; });
  }

  open(timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      this.ws = ws;
      const timer = setTimeout(() => { reject(new Error('CDP connect timeout')); try { ws.close(); } catch {} }, timeoutMs);
      ws.onopen = () => { clearTimeout(timer); resolve(this); };
      ws.onerror = (e) => { clearTimeout(timer); reject(new Error('CDP socket error: ' + (e.message || 'connect failed'))); };
      ws.onclose = () => {
        clearTimeout(timer);
        for (const { reject: rj } of this.pending.values()) rj(new Error('CDP closed'));
        this.pending.clear();
        this._resolveClosed();
      };
      ws.onmessage = (ev) => this._onMessage(ev.data);
    });
  }

  _onMessage(raw) {
    let msg;
    try { msg = JSON.parse(typeof raw === 'string' ? raw : Buffer.from(raw).toString('utf8')); } catch { return; }
    if (msg.id != null) {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.error) p.reject(new Error(`${p.method}: ${msg.error.message}`));
      else p.resolve(msg.result || {});
      return;
    }
    for (const fn of this.handlers.get(msg.method) || []) {
      try { fn(msg.params || {}, msg.sessionId); } catch (err) { console.error('[bright-rainbow] handler error', err); }
    }
  }

  on(method, fn) {
    if (!this.handlers.has(method)) this.handlers.set(method, []);
    this.handlers.get(method).push(fn);
  }

  send(method, params = {}, sessionId, timeoutMs = 10000) {
    if (!this.ws || this.ws.readyState !== 1) return Promise.reject(new Error('CDP not open'));
    const id = this.nextId++;
    const msg = { id, method, params };
    if (sessionId) msg.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(method + ' timeout')); }, timeoutMs);
      this.pending.set(id, {
        method,
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      this.ws.send(JSON.stringify(msg));
    });
  }

  close() { try { this.ws.close(); } catch {} }
}

// Main Antigravity workbench windows only — never DevTools, plugin iframes, or splash pages.
export function isWorkbenchTarget(t) {
  if (!t || t.type !== 'page') return false;
  const url = t.url || '';
  const title = t.title || '';
  if (/^(devtools|plugin|about|chrome-extension|chrome|data|blob):/i.test(url)) return false;
  if (/launchpad/i.test(url)) return false;
  if (/^(vscode-file|app):\/\//i.test(url)) return true;
  return /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(url) && /antigravity/i.test(title);
}

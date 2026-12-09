// Builds the single self-contained, idempotent injection script from client/.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CLIENT_DIR = path.join(ROOT, 'client');
const SCRIPTS = ['core.js', 'ember-game.js', 'hud-kit.js', 'soot-cat.js', 'slingshot-effort.js', 'hud-bar.js', 'koi-pond.js', 'boot.js'];
const STYLES = { effort: 'effort.css', hud: 'hud.css', cat: 'cat.css' };

export function buildPayload() {
  const read = (f) => fs.readFileSync(path.join(CLIENT_DIR, f), 'utf8');
  const scripts = SCRIPTS.map(read);
  const css = Object.fromEntries(Object.entries(STYLES).map(([k, f]) => [k, read(f)]));
  const version = crypto.createHash('sha1').update(scripts.join('\n')).update(JSON.stringify(css)).digest('hex').slice(0, 12);
  const code = `(() => {
  'use strict';
  const VERSION = ${JSON.stringify(version)};
  const CSS = ${JSON.stringify(css)};
  const prev = window.__brightRainbow;
  if (prev && prev.version === VERSION && prev.alive) return 'present:' + VERSION;
  if (prev) { try { prev.destroy(); } catch (e) {} }
  if (!document.body) return 'no-body';
${scripts.join('\n')}
  return 'injected:' + VERSION;
})()`;
  return { version, code };
}

export const REMOVE_SCRIPT = `(() => { const b = window.__brightRainbow; if (b) { b.destroy(); return 'removed'; } return 'absent'; })()`;
export const STATE_SCRIPT = `(() => { const b = window.__brightRainbow; return b ? JSON.stringify(b.state()) : 'null'; })()`;

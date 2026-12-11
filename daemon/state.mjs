// Persistent UI state (settings, cat position) for the injected client.
// The page can't keep it in localStorage: Antigravity serves the workbench from
// https://127.0.0.1:<port> and the port changes every launch, so each launch is a new origin with
// empty storage. The daemon keeps it in a small JSON file instead, hands it to every injection,
// and saves it when the page calls the window.__brightRainbowSave binding.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MAX_BYTES = 64 * 1024;

export function statePath() {
  if (process.env.BR_STATE_FILE) return process.env.BR_STATE_FILE;
  const base = process.platform === 'win32'
    ? (process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'))
    : process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support') : (process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state'));
  return path.join(base, 'bright-rainbow', 'ui-state.json');
}

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

export function readState(file = statePath()) {
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8'));
    return isPlainObject(v) ? v : {};
  } catch { return {}; }
}

// Accepts the raw JSON string from the page. Returns true when it was saved.
export function writeState(raw, file = statePath()) {
  if (typeof raw !== 'string' || raw.length > MAX_BYTES) return false;
  let v;
  try { v = JSON.parse(raw); } catch { return false; }
  if (!isPlainObject(v)) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(v, null, 2));
  fs.renameSync(tmp, file); // atomic replace: a crash mid-write never leaves a half file
  return true;
}

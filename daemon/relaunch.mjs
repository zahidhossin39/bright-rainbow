// Bare-launch recovery (Windows): when Antigravity was opened without --remote-debugging-port=0
// (taskbar, Start search, jump list, auto-update relaunch...), offer ONE Yes/No box per app launch.
// On Yes, a helper started outside Antigravity's process tree closes the app politely and reopens it
// with the flag. The sidecar itself can't do it: it dies with the app.
//
// Opt out: %LOCALAPPDATA%\bright-rainbow\settings.json  {"relaunchPrompt": false}
//          or env BR_NO_RELAUNCH_PROMPT=1

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FLAG = '--remote-debugging-port=0';
const MIN_UPTIME_MS = 8000; // give a flagged launch time to write its port file
const HERE = path.dirname(fileURLToPath(import.meta.url));
const HELPER = path.join(HERE, 'relaunch-helper.ps1');
const STATE_DIR = path.join(process.env.LOCALAPPDATA || HERE, 'bright-rainbow');
const PROMPTED = path.join(STATE_DIR, 'prompted.json');
const SETTINGS = path.join(STATE_DIR, 'settings.json');

function ps(script, env = {}) {
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
      { encoding: 'utf8', windowsHide: true, env: { ...process.env, ...env }, timeout: 10 * 60 * 1000 },
      (err, out) => (err ? reject(err) : resolve(out.trim())));
  });
}

const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };

export function promptEnabled() {
  if (process.env.BR_NO_RELAUNCH_PROMPT === '1') return false;
  return readJson(SETTINGS, {}).relaunchPrompt !== false;
}

// The Antigravity browser (main) process: Antigravity.exe without --type= (renderers/GPU)
// and without --import= (sidecars run as Antigravity.exe in node mode).
const PS_FIND = String.raw`
$p = Get-CimInstance Win32_Process -Filter "Name='Antigravity.exe'" |
  Where-Object { $_.ExecutablePath -match '\\antigravity\\Antigravity\.exe$' -and $_.CommandLine -notmatch '--type=|--import=' } |
  Sort-Object CreationDate | Select-Object -First 1
if ($p) { @{ pid = $p.ProcessId; exe = $p.ExecutablePath; cmd = $p.CommandLine;
  uptimeMs = [int64]((Get-Date) - $p.CreationDate).TotalMilliseconds;
  started = $p.CreationDate.ToString('o') } | ConvertTo-Json -Compress }`;

export async function findMainProcess() {
  const out = await ps(PS_FIND);
  return out ? JSON.parse(out) : null;
}

const PS_ASK = String.raw`
$t = "Bright Rainbow needs Antigravity to be started with its local debugging port, but this launch didn't include it.` + '`n`n' + String.raw`Reopen Antigravity now with the plugin turned on? Your open windows close normally first, like clicking X."
(New-Object -ComObject WScript.Shell).Popup($t, 0, 'Bright Rainbow', 4 + 32 + 4096)`; // Yes/No + ? + always on top

async function ask() {
  const mock = process.env.BR_MOCK_PROMPT;
  if (mock) return /^(yes|1)$/i.test(mock);
  return (await ps(PS_ASK)) === '6'; // 6 = Yes
}

// Start the helper via WMI so it is NOT a child of Antigravity (Electron may kill its job on exit).
function spawnHelper(pid, exe) {
  const cmd = `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "${HELPER}" -TargetPid ${pid} -Exe "${exe}"`;
  return ps(`(Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $env:BR_CMD }).ReturnValue`, { BR_CMD: cmd });
}

let busy = false;

// Called by the daemon whenever it can't reach a debug port. Returns what happened, for logs/tests.
export async function maybeOfferRelaunch(log = () => {}) {
  if (process.platform !== 'win32' || busy || !promptEnabled()) return 'skip';
  busy = true;
  try {
    const main = await findMainProcess();
    if (!main) return 'not-running';
    if (main.cmd.includes('--remote-debugging-port')) return 'flagged';
    if (main.uptimeMs < MIN_UPTIME_MS) return 'too-early';
    const key = `${main.pid}@${main.started}`;
    const seen = readJson(PROMPTED, {});
    if (seen[key]) return 'already-asked';
    seen[key] = 'asked';
    for (const k of Object.keys(seen).slice(0, -20)) delete seen[k]; // keep the file tiny
    fs.mkdirSync(STATE_DIR, { recursive: true });
    fs.writeFileSync(PROMPTED, JSON.stringify(seen));
    log('Antigravity started without the debug port; asking to relaunch');
    const yes = await ask();
    seen[key] = yes ? 'yes' : 'no';
    fs.writeFileSync(PROMPTED, JSON.stringify(seen));
    if (!yes) return 'declined';
    const rv = await spawnHelper(main.pid, main.exe);
    log('relaunch helper started, WMI rv', rv);
    return rv === '0' ? 'relaunching' : 'helper-failed:' + rv;
  } catch (err) {
    log('relaunch check failed:', err.message);
    return 'error';
  } finally {
    busy = false;
  }
}

export { FLAG, HELPER };

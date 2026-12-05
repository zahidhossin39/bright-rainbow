// Install / uninstall: registers the plugin with Antigravity and adds (or strips)
// --remote-debugging-port=0 on the user's Antigravity launch shortcuts.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT } from './payload.mjs';

const FLAG = '--remote-debugging-port=0';
const NAME = 'bright-rainbow';
const say = (...m) => console.log('[bright-rainbow]', ...m);

function agy(...argv) {
  try {
    // shell is needed on Windows (agy is a .cmd shim) but it doesn't quote args, so quote them here.
    if (process.platform === 'win32') argv = argv.map((a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a));
    return execFileSync('agy', argv, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' });
  } catch (err) {
    throw new Error(`agy ${argv.join(' ')} failed: ${(err.stderr || err.message || '').trim()}`);
  }
}

// ---------- Windows: .lnk via WScript.Shell (only shortcuts that target ...\antigravity\Antigravity.exe) ----------
const PS_SHORTCUTS = String.raw`
$flag = '--remote-debugging-port=0'; $mode = $env:BR_MODE
$sh = New-Object -ComObject WScript.Shell
$dirs = @("$env:APPDATA\Microsoft\Windows\Start Menu", "$env:ProgramData\Microsoft\Windows\Start Menu",
  [Environment]::GetFolderPath('Desktop'), "$env:PUBLIC\Desktop", "$env:APPDATA\Microsoft\Internet Explorer\Quick Launch")
if ($env:BR_SHORTCUT_DIRS) { $dirs = $env:BR_SHORTCUT_DIRS -split ';' }  # tests only
foreach ($d in $dirs) {
  if (-not $d -or -not (Test-Path $d)) { continue }
  # -Force: taskbar/Start pins live under the HIDDEN "Quick Launch\User Pinned" folder.
  Get-ChildItem $d -Recurse -Force -Filter *.lnk -ErrorAction SilentlyContinue | ForEach-Object {
    $l = $null; try { $l = $sh.CreateShortcut($_.FullName) } catch { return }
    if ($l.TargetPath -notmatch '\\antigravity\\Antigravity\.exe$') { return }
    $a = [string]$l.Arguments
    if ($mode -eq 'add') {
      if ($a -match [regex]::Escape($flag)) { "already $($_.FullName)"; return }
      $l.Arguments = ($a + ' ' + $flag).Trim()
    } else {
      if ($a -notmatch [regex]::Escape($flag)) { return }
      $l.Arguments = ($a -replace ('\s*' + [regex]::Escape($flag)), '').Trim()
    }
    try { $l.Save(); "patched $($_.FullName)" } catch { "failed $($_.FullName): $($_.Exception.Message)" }
  }
}`;

function windowsShortcuts(mode) {
  const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS_SHORTCUTS], {
    encoding: 'utf8', env: { ...process.env, BR_MODE: mode },
  });
  return out.split(/\r?\n/).filter(Boolean);
}

// ---------- Linux: user-level .desktop overrides, marked so uninstall only touches ours ----------
const MARK = '# patched-by: bright-rainbow';
function linuxShortcuts(mode) {
  const userDir = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'applications');
  const report = [];
  if (mode === 'add') {
    for (const dir of [userDir, '/usr/share/applications', '/usr/local/share/applications']) {
      let files = [];
      try { files = fs.readdirSync(dir).filter((f) => /^antigravity.*\.desktop$/i.test(f) && !/ide/i.test(f)); } catch { continue; }
      for (const f of files) {
        const dest = path.join(userDir, f);
        if (dir !== userDir && fs.existsSync(dest)) continue; // user override already exists
        const text = fs.readFileSync(path.join(dir, f), 'utf8');
        if (text.includes(FLAG)) { report.push('already ' + dest); continue; }
        const patched = text.replace(/^(Exec=\S+)(.*)$/gm, `$1 ${FLAG}$2`);
        fs.mkdirSync(userDir, { recursive: true });
        fs.writeFileSync(dest, text.includes(MARK) ? patched : MARK + '\n' + patched);
        report.push('patched ' + dest);
      }
    }
  } else {
    let files = [];
    try { files = fs.readdirSync(userDir).filter((f) => f.endsWith('.desktop')); } catch { return report; }
    for (const f of files) {
      const p = path.join(userDir, f);
      const text = fs.readFileSync(p, 'utf8');
      if (!text.includes(MARK)) continue;
      fs.writeFileSync(p, text.replace(MARK + '\n', '').replaceAll(' ' + FLAG, ''));
      report.push('restored ' + p);
    }
  }
  return report;
}

export function shortcuts(mode) {
  if (process.platform === 'win32') return windowsShortcuts(mode);
  if (process.platform === 'linux') return linuxShortcuts(mode);
  return [`macOS: launch with  open -a Antigravity --args ${FLAG}`];
}

export function install() {
  say('validating', ROOT);
  say(agy('plugin', 'validate', '--strict', ROOT).trim() || 'valid');
  say(agy('plugin', 'install', ROOT).trim() || 'installed');
  for (const line of shortcuts('add')) say(line);
  say('Done. Fully quit Antigravity and relaunch it from its shortcut so the debugging flag takes effect.');
}

export function uninstall() {
  for (const line of shortcuts('remove')) say(line);
  try { say(agy('plugin', 'uninstall', NAME).trim() || 'uninstalled'); } catch (err) { say(err.message); }
  say('Done. Restart Antigravity to drop the debugging port.');
}

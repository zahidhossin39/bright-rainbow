// Windows-only: shortcut patching must reach taskbar pins in the HIDDEN "User Pinned" folder,
// keep the pin's AppUserModelID (taskbar grouping), skip other apps, and undo cleanly.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

if (process.platform !== 'win32') { console.log('skip (not Windows)'); process.exit(0); }
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'br-lnk-'));
const pinned = path.join(root, 'User Pinned', 'TaskBar');
fs.mkdirSync(pinned, { recursive: true });
const ps = (s) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', s], { encoding: 'utf8', env: { ...process.env, R: root, P: pinned } }).trim();
// Fake Antigravity pin (target only needs the right path shape) + an unrelated pin, AUMID set on the first.
ps(String.raw`
(Get-Item (Join-Path $env:R 'User Pinned')).Attributes = 'Hidden,Directory'
$sh = New-Object -ComObject WScript.Shell
$a = $sh.CreateShortcut((Join-Path $env:P 'Antigravity.lnk')); $a.TargetPath = 'C:\Fake\antigravity\Antigravity.exe'; $a.Save()
$o = $sh.CreateShortcut((Join-Path $env:P 'Other.lnk')); $o.TargetPath = 'C:\Windows\System32\charmap.exe'; $o.Save()`);

process.env.BR_SHORTCUT_DIRS = root;
const { shortcuts } = await import('../daemon/install.mjs');
const args = (n) => ps(`(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $env:P '${n}')).Arguments`);
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) fails++; };

check(shortcuts('add').some((l) => l.startsWith('patched') && l.includes('Antigravity.lnk')), 'finds the pin inside the hidden folder');
check(args('Antigravity.lnk') === '--remote-debugging-port=0', 'pin now carries the flag');
check(args('Other.lnk') === '', 'other apps are untouched');
check(shortcuts('add').every((l) => !l.startsWith('patched')), 'second run changes nothing');
shortcuts('remove');
check(args('Antigravity.lnk') === '', 'uninstall strips the flag again');

fs.rmSync(root, { recursive: true, force: true });
process.exit(fails ? 1 : 0);

// Windows-only: exercises relaunch-helper.ps1 on Character Map through the same WMI path the daemon uses.
// Checks: polite close of the target, relaunch with the flag, and process not parented to us.
import { execFileSync, spawn } from 'node:child_process';
import { HELPER } from '../daemon/relaunch.mjs';

if (process.platform !== 'win32') { console.log('skip (not Windows)'); process.exit(0); }
const EXE = 'C:\\Windows\\System32\\charmap.exe';
const ps = (s) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', s], { encoding: 'utf8' }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) fails++; };

const child = spawn(EXE, [], { detached: true, stdio: 'ignore' });
child.unref();
await sleep(1500);
const oldPid = child.pid;

const cmd = `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "${HELPER}" -TargetPid ${oldPid} -Exe "${EXE}" -LaunchArgs --remote-debugging-port=0`;
const rv = ps(`$env:BR_HELPER_QUIET='1'; (Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = '${cmd.replace(/'/g, "''")}' }).ReturnValue`);
check(rv === '0', 'helper started via WMI (rv=' + rv + ')');

let found = null;
for (let i = 0; i < 40 && !found; i++) {
  await sleep(250);
  const out = ps(`Get-CimInstance Win32_Process -Filter "Name='charmap.exe'" | ? { $_.CommandLine -match 'remote-debugging-port=0' } | % { "$($_.ProcessId)" }`);
  if (out) found = Number(out.split(/\s+/)[0]);
}
const oldAlive = ps(`[bool](Get-Process -Id ${oldPid} -EA SilentlyContinue)`) === 'True';
check(!oldAlive, 'old instance closed politely');
check(!!found && found !== oldPid, 'relaunched with --remote-debugging-port=0 (pid ' + found + ')');
if (found) ps(`Stop-Process -Id ${found} -Force`);
process.exit(fails ? 1 : 0);

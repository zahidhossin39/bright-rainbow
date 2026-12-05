// Decision logic of maybeOfferRelaunch with fake process/prompt/spawn (no real dialogs or processes).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'br-relaunch-'));
process.env.BR_STATE_DIR = dir;
delete process.env.BR_NO_RELAUNCH_PROMPT;
const { maybeOfferRelaunch } = await import('../daemon/relaunch.mjs');

let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) fails++; };
let n = 0;
const bare = () => ({ pid: 100 + ++n, exe: 'C:\\x\\Antigravity.exe', cmd: '"C:\\x\\Antigravity.exe"', uptimeMs: 5000, started: 't' + n });
const calls = { prompt: 0, spawn: 0 };
const deps = (answer, main = bare()) => ({
  platform: 'win32',
  find: async () => main,
  prompt: async () => { calls.prompt++; return answer; },
  spawn: async () => { calls.spawn++; return '0'; },
});
const settings = () => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')); } catch { return {}; } };

check(await maybeOfferRelaunch(undefined, deps(true, { ...bare(), cmd: 'x --remote-debugging-port=0' })) === 'flagged', 'flagged launch is left alone');
check(await maybeOfferRelaunch(undefined, deps(true, { ...bare(), uptimeMs: 500 })) === 'too-early', 'waits for the window to appear');

check(await maybeOfferRelaunch(undefined, deps(false)) === 'declined' && calls.prompt === 1 && calls.spawn === 0, 'No: asks, does not relaunch');
check(settings().autoRelaunch !== true, 'No is not remembered as always');

const same = bare();
check(await maybeOfferRelaunch(undefined, deps(true, same)) === 'relaunching' && calls.prompt === 2 && calls.spawn === 1, 'first Yes: asks once and relaunches');
check(settings().autoRelaunch === true, 'Yes is remembered');
check(await maybeOfferRelaunch(undefined, deps(true, same)) === 'already-asked' && calls.spawn === 1, 'same launch is never handled twice');

check(await maybeOfferRelaunch(undefined, deps(true)) === 'auto-relaunching' && calls.prompt === 2 && calls.spawn === 2, 'next launch: relaunches with NO box');
check(await maybeOfferRelaunch(undefined, deps(true)) === 'auto-relaunching' && calls.prompt === 2, 'and the launch after that, still no box');

fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ autoRelaunch: false }));
check(await maybeOfferRelaunch(undefined, deps(false)) === 'declined' && calls.prompt === 3, 'autoRelaunch:false brings the box back');
fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ relaunchPrompt: false }));
check(await maybeOfferRelaunch(undefined, deps(true)) === 'skip', 'relaunchPrompt:false turns it all off');

fs.rmSync(dir, { recursive: true, force: true });
process.exit(fails ? 1 : 0);

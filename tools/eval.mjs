// Dev helper: evaluate a JS expression (file path or inline) in every open Antigravity window and print JSON.
//   node tools/eval.mjs <file.js | "expression">
import { readFileSync, existsSync } from 'node:fs';
import { Cdp, readDevToolsPort, isWorkbenchTarget } from '../daemon/cdp.mjs';
const arg = process.argv[2] || '1';
const expr = existsSync(arg) ? readFileSync(arg, 'utf8') : arg;
const info = readDevToolsPort();
if (!info) { console.error('No DevToolsActivePort'); process.exit(1); }
const cdp = await new Cdp(info.browserUrl).open();
const { targetInfos } = await cdp.send('Target.getTargets');
for (const t of targetInfos.filter(isWorkbenchTarget)) {
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
  const r = await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, sessionId, 30000);
  console.log('== ' + t.title);
  console.log(JSON.stringify(r.result.value ?? r.exceptionDetails, null, 2));
}
cdp.close();
process.exit(0);

// Read-only probe: find where the running Antigravity keeps each model's context-window size and
// the conversation's context usage, so the plugin can read the REAL values.
// Run with Antigravity open (started with --remote-debugging-port=0):  node tools/probe-context.mjs
//
// From the language server binary we know these protobuf fields exist (camelCase in the renderer):
//   model config:   maxInputTokens, maxContextTokens
//   conversation:   contextWindowUsage
// This script walks the React tree from the model selector and the root container and prints every
// object path whose keys match, with sample values.
import { Cdp, readDevToolsPort, isWorkbenchTarget } from '../daemon/cdp.mjs';

const PROBE = String.raw`(() => {
  const RX = /maxInputTokens|maxContextTokens|contextWindow|inputTokenLimit|tokenLimit/i;
  const hits = [], seen = new WeakSet();
  const brief = (v) => v && typeof v === 'object' ? (Array.isArray(v) ? 'Array(' + v.length + ')' : '{' + Object.keys(v).slice(0, 12).join(',') + '}') : (typeof v === 'bigint' ? v.toString() + 'n' : v);
  function scan(o, path, depth) {
    if (!o || typeof o !== 'object' || seen.has(o) || depth > 6 || hits.length > 60) return;
    if (o instanceof Node || o === window) return;
    seen.add(o);
    let keys; try { keys = Object.keys(o); } catch { return; }
    for (const k of keys.slice(0, 200)) {
      let v; try { v = o[k]; } catch { continue; }
      if (RX.test(k)) hits.push({ path: path + '.' + k, value: brief(v) });
      if (v && typeof v === 'object' && !k.startsWith('_') && k !== 'children') scan(v, path + '.' + k, depth + 1);
    }
  }
  const trig = document.querySelector('[data-testid="model-selector-trigger"]');
  if (trig) {
    const key = Object.keys(trig).find((k) => k.startsWith('__reactFiber$'));
    let f = trig[key], n = 0;
    while (f && n++ < 300) { scan(f.memoizedProps, 'fiber[' + n + '].props', 0); f = f.return; }
  }
  const root = document.querySelector('#root, [id^=root], body > div');
  const ck = root && Object.keys(root).find((k) => k.startsWith('__reactContainer$'));
  if (ck) {
    const queue = [root[ck]]; let n = 0;
    while (queue.length && n++ < 4000 && hits.length < 60) {
      const f = queue.shift();
      scan(f.memoizedProps, 'tree[' + n + '].props', 0);
      if (f.child) queue.push(f.child);
      if (f.sibling) queue.push(f.sibling);
    }
  }
  return hits;
})()`;

const info = readDevToolsPort();
if (!info) { console.error('No DevToolsActivePort: start Antigravity with --remote-debugging-port=0'); process.exit(1); }
const cdp = await new Cdp(info.browserUrl).open().catch(() => null);
if (!cdp) { console.error('Port file is stale: Antigravity is not running with the debug flag.'); process.exit(1); }
const { targetInfos } = await cdp.send('Target.getTargets');
for (const t of targetInfos.filter(isWorkbenchTarget)) {
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
  const r = await cdp.send('Runtime.evaluate', { expression: PROBE, returnByValue: true }, sessionId, 30000);
  console.log('== ' + t.title);
  console.log(JSON.stringify(r.result.value ?? r.exceptionDetails, null, 2));
}
cdp.close();
process.exit(0);

// Dev helper: run an action in the live window, then grab N zoomed frames around the cat.
//   node tools/frames.mjs <outPrefix> "<js action>" [frames=6] [everyMs=500] [pad=150]
import { writeFileSync } from 'node:fs';
import { Cdp, readDevToolsPort, isWorkbenchTarget } from '../daemon/cdp.mjs';
const [out = 'frame', action = '0', n = '6', every = '500', pad = '150'] = process.argv.slice(2);
const cdp = await new Cdp(readDevToolsPort().browserUrl).open();
const t = (await cdp.send('Target.getTargets')).targetInfos.filter(isWorkbenchTarget)[0];
const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
const ev = async (e) => (await cdp.send('Runtime.evaluate', { expression: e, returnByValue: true }, sessionId)).result.value;
const r = await ev(`(() => { const r = document.querySelector('[data-bright-rainbow="cat"]').getBoundingClientRect(); return { x: r.left, y: r.top }; })()`);
await ev(action);
const P = +pad;
for (let i = 0; i < +n; i++) {
  await new Promise((q) => setTimeout(q, +every));
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png', clip: { x: r.x - P, y: r.y - P * 0.8, width: 64 + 2 * P, height: 52 + P * 0.8 + 20, scale: 2 } }, sessionId);
  writeFileSync(`${out}-${i}.png`, Buffer.from(shot.data, 'base64'));
}
console.log('ok'); cdp.close(); process.exit(0);

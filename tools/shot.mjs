// Dev helper: screenshot the open Antigravity window(s) to PNG.  node tools/shot.mjs <out.png> [x,y,w,h]
import { writeFileSync } from 'node:fs';
import { Cdp, readDevToolsPort, isWorkbenchTarget } from '../daemon/cdp.mjs';
const out = process.argv[2] || 'shot.png';
const clip = process.argv[3] ? (([x, y, width, height]) => ({ x, y, width, height, scale: 1 }))(process.argv[3].split(',').map(Number)) : undefined;
const cdp = await new Cdp(readDevToolsPort().browserUrl).open();
const { targetInfos } = await cdp.send('Target.getTargets');
const t = targetInfos.filter(isWorkbenchTarget)[0];
const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
const r = await cdp.send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip } : {}) }, sessionId, 30000);
writeFileSync(out, Buffer.from(r.data, 'base64'));
console.log('saved ' + out);
cdp.close(); process.exit(0);

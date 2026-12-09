// Dev helper: real mouse click in the live window at CSS x,y.  node tools/click.mjs <x> <y>
import { Cdp, readDevToolsPort, isWorkbenchTarget } from '../daemon/cdp.mjs';
const [x, y] = process.argv.slice(2).map(Number);
const cdp = await new Cdp(readDevToolsPort().browserUrl).open();
const t = (await cdp.send('Target.getTargets')).targetInfos.filter(isWorkbenchTarget)[0];
const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 }, sessionId);
console.log('clicked', x, y); cdp.close(); process.exit(0);

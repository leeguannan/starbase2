import { launch } from './cdp.mjs';
import { BASE, sleep, dismissGates, shot } from './lib.mjs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots/_probe';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
try {
  await b.goto(BASE, 7000);
  await dismissGates(b);
  await sleep(1200);
  console.log('ids count:', await b.eval(`document.querySelectorAll('[id]').length`));
  console.log('dev ids:', await b.eval(`[...document.querySelectorAll('[id^=dev]')].map(e=>e.id).join(',')`));
  console.log('app class:', await b.eval(`document.getElementById('app')?.className`));
  console.log('rig clickable:', await b.eval(`document.getElementById('hudRig')?.getBoundingClientRect().toJSON()`));
  const rig = await b.eval(`(() => { const r = document.getElementById('hudRig').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rig.x, y: rig.y });
  await b.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rig.x, y: rig.y, button: 'left', clickCount: 1 });
  await sleep(1100);
  await b.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rig.x, y: rig.y, button: 'left', clickCount: 1 });
  await sleep(1000);
  console.log('app class after:', await b.eval(`document.getElementById('app').className`), '| ls devchip:', await b.eval(`localStorage.getItem('launchpad.devchip')`));
  console.log('chip:', await b.eval(`document.getElementById('devChip') ? document.getElementById('devChip').textContent : 'NULL'`));
  await shot(b, 'dev-after-longpress', OUT);
} finally { await b.close(); }

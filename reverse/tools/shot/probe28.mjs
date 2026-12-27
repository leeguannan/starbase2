import { launch } from './cdp.mjs';
import { BASE, sleep, shot, boot, buildAll, clickC, clickSel, clickText, dev, dumpText, modalInfo, nav } from './lib.mjs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots/_probe';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
try {
  await boot(b, { cashX: 5, gems: 3 });
  await buildAll(b);
  await dev(b, '#devFlight'); await sleep(700);
  await b.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 215, y: 420, button: 'left', buttons: 1, clickCount: 1 });
  await sleep(900); await shot(b, 'p28-flight-hold-1', OUT);
  await sleep(1200); await shot(b, 'p28-flight-hold-2', OUT);
  await sleep(1500); await shot(b, 'p28-flight-hold-3', OUT);
  await b.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 215, y: 420, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(1800); await shot(b, 'p28-flight-after-1', OUT);
  await sleep(2500); await shot(b, 'p28-flight-after-2', OUT);
  console.log('text:', (await dumpText(b, 1200)).slice(-420));
  console.log('errors:', b.logs.filter(l => /exception|UNHANDLED|console\.error/.test(l)).slice(-4).join('\n').slice(0,600));
} finally { await b.close(); }

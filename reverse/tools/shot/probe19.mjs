import { launch } from './cdp.mjs';
import { BASE, sleep, shot, boot, buildAll, clickC, clickSel, clickText, dev, dumpText, modalInfo, nav } from './lib.mjs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots/_probe';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
try {
  await boot(b, { cashX: 5, gems: 3 });
  await buildAll(b);
  await clickSel(b, '#avatarBtn'); await sleep(1600); await shot(b, 'p19-1-avatar', OUT);
  console.log('### AVATAR tail text:', (await dumpText(b, 1500)).slice(-700));
  console.log('modals:', (await modalInfo(b)).slice(0, 1200));
  console.log('nav return:', await nav(b, 'LAUNCH'));
  console.log('after nav tail:', (await dumpText(b, 1500)).slice(-200));
} finally { await b.close(); }

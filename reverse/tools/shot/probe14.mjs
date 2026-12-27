import { launch } from './cdp.mjs';
import { BASE, sleep, shot, boot, clickC, clickSel, dev, skipTut, navInfo } from './lib.mjs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots/_probe';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
const tutCls = async (tag) => console.log('  tut[' + tag + ']:', await b.eval(`document.querySelector('.tut')?.className + ' | ' + (document.querySelector('.tut')?.innerText||'').replace(/\\s+/g,' ').slice(0,80)`));
try {
  await boot(b, { cashX: 4, gems: 2 });
  await clickC(b, '#tabs button, #tabs > *', 'CARGO'); await sleep(800); await skipTut(b); await tutCls('after cargo tab');
  await clickSel(b, '#cards button'); await sleep(1200); await skipTut(b);
  await dev(b, 'FINISH BUILD'); await sleep(3500); await skipTut(b); await tutCls('after finish cargo');
  console.log('nav:', await navInfo(b));
  await clickC(b, '#tabs button, #tabs > *', 'LANDING PAD'); await sleep(900); await skipTut(b);
  console.log('cards:', await b.eval(`[...document.querySelectorAll('#cards button')].map(e=>e.id+':'+(e.innerText||'').trim().replace(/\\s+/g,' ').slice(0,100)).join(' || ')`));
  await shot(b, 'p14-landing-tab', OUT);
} finally { await b.close(); }

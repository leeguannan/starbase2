import { launch } from './cdp.mjs';
import { BASE, sleep, shot, boot, clickC, clickSel, dev, skipTut, navInfo } from './lib.mjs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots/_probe';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
const cards = async (tag) => console.log('  cards[' + tag + ']:', await b.eval(`[...document.querySelectorAll('#cards button')].map(e=>e.id+':'+(e.innerText||'').trim().replace(/\\s+/g,' ').slice(0,110)).join(' || ')`));
try {
  await boot(b, { cashX: 4, gems: 2 });
  console.log('tut active?', await b.eval(`OC.tutorial.active()`), 'class:', await b.eval(`document.querySelector('.tut')?.className`));
  await clickC(b, '#tabs button, #tabs > *', 'CARGO'); await sleep(700);
  await clickSel(b, '#cards button'); await sleep(1400);
  await dev(b, 'FINISH BUILD'); await sleep(2500);
  console.log('nav:', await navInfo(b));
  await clickC(b, '#tabs button, #tabs > *', 'LANDING PAD'); await sleep(900);
  await cards('landing');
  await shot(b, 'p15-1-landing-tab', OUT);
  await clickSel(b, '#cards button'); await sleep(1400);
  await dev(b, 'FINISH BUILD'); await sleep(2800);
  console.log('nav after landing:', await navInfo(b));
  await cards('after landing');
  await shot(b, 'p15-2-landing-done', OUT);
  await clickC(b, '#tabs button, #tabs > *', 'TOWER'); await sleep(900);
  await cards('tower'); await shot(b, 'p15-3-tower', OUT);
  console.log('errors:', b.logs.filter(l => /exception|UNHANDLED|console\.error/.test(l)).slice(-6).join('\n').slice(0,1200));
} finally { await b.close(); }

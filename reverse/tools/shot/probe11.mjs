import { launch } from './cdp.mjs';
import { BASE, sleep, shot, boot, clickC, clickSel, dev, devOpen, skipTut, navInfo, toast } from './lib.mjs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots/_probe';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
const info = async (tag) => console.log('[' + tag + '] nav:', await navInfo(b), '\n  cards:', await b.eval(`document.getElementById('cards').innerText.replace(/\\n+/g,' | ').slice(0,320)`), '\n  tip:', await b.eval(`(document.getElementById('goalText')?.innerText||'')+' || toast='+((document.getElementById('toast')||{}).innerText||'')`));
try {
  await boot(b, { cashX: 4, gems: 2 });
  // CARGO
  await clickC(b, '#tabs button, #tabs > *', 'CARGO'); await sleep(700); await skipTut(b);
  await clickSel(b, '#cards button'); await sleep(1200); await skipTut(b);
  console.log('finish CARGO:', await dev(b, 'FINISH BUILD')); await sleep(1800); await skipTut(b);
  await info('cargo built');
  await shot(b, 'p11-1-cargo-done', OUT);
  // LANDING PAD
  await clickC(b, '#tabs button, #tabs > *', 'LANDING PAD'); await sleep(700); await skipTut(b);
  console.log('cards after landing tab:', await b.eval(`document.getElementById('cards').innerText.replace(/\\n+/g,' | ').slice(0,300)`));
  await shot(b, 'p11-2-landing-tab', OUT);
  await clickSel(b, '#cards button'); await sleep(1200); await skipTut(b);
  console.log('finish LANDING:', await dev(b, 'FINISH BUILD')); await sleep(1800); await skipTut(b);
  await info('landing built');
  await shot(b, 'p11-3-landing-done', OUT);
  // TOWER
  await clickC(b, '#tabs button, #tabs > *', 'TOWER'); await sleep(700); await skipTut(b);
  console.log('TOWER cards:', await b.eval(`document.getElementById('cards').innerText.replace(/\\n+/g,' | ').slice(0,300)`));
  await shot(b, 'p11-4-tower-tab', OUT);
  console.log('errors:', b.logs.filter(l => /exception|UNHANDLED|console\.error/.test(l)).slice(-6).join('\n').slice(0,1200));
} finally { await b.close(); }

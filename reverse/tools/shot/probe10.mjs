import { launch } from './cdp.mjs';
import { BASE, sleep, shot, boot, clickC, clickSel, dev, devOpen, skipTut, navInfo } from './lib.mjs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots/_probe';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
try {
  await boot(b, { cashX: 4, gems: 2 });
  await clickC(b, '#tabs button, #tabs > *', 'CARGO');
  await sleep(900); await skipTut(b);
  await shot(b, 'p10-1-cargo-tab', OUT);
  await clickSel(b, '#cards button');
  await sleep(1800); await skipTut(b);
  await shot(b, 'p10-2-after-build', OUT);
  console.log('cards:', await b.eval(`document.getElementById('cards').innerText.replace(/\\n+/g,' | ').slice(0,500)`));
  console.log('nav:', await navInfo(b));
  console.log('tip/tail:', await b.eval(`document.body.innerText.replace(/\\n+/g,' | ').slice(-300)`));
  console.log('devPanel finish btn:', await b.eval(`[...document.querySelectorAll('#devPanel button')].slice(0,14).map(e=>e.id+':'+e.innerText.trim()).join(' || ')`));
} finally { await b.close(); }

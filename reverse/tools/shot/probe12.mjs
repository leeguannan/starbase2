import { launch } from './cdp.mjs';
import { BASE, sleep, shot, boot, clickC, clickSel, dev, devOpen, skipTut, navInfo } from './lib.mjs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots/_probe';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
const tabs = async () => console.log('  tabs:', await b.eval(`[...document.querySelectorAll('#tabs > *')].map(e=>{const r=e.getBoundingClientRect();return e.id+':'+(e.innerText||'').trim().replace(/\\s+/g,' ')+'@'+Math.round(r.x+r.width/2)+','+Math.round(r.y+r.height/2)}).join(' || ')`));
const cards = async () => console.log('  cards:', await b.eval(`[...document.querySelectorAll('#cards button')].map(e=>e.id+':'+(e.innerText||'').trim().replace(/\\s+/g,' ').slice(0,90)).join(' || ')`));
try {
  await boot(b, { cashX: 4, gems: 2 });
  await clickC(b, '#tabs button, #tabs > *', 'CARGO'); await sleep(800); await skipTut(b);
  await clickSel(b, '#cards button'); await sleep(1500); await skipTut(b);
  await dev(b, 'FINISH BUILD'); await sleep(2500); await skipTut(b); await skipTut(b);
  console.log('nav after cargo:', await navInfo(b)); await tabs();
  await clickC(b, '#tabs button, #tabs > *', 'LANDING PAD'); await sleep(1200); await skipTut(b);
  await cards(); await shot(b, 'p12-landing-tab', OUT);
  console.log('tut class:', await b.eval(`document.querySelector('.tut')?.className`));
} finally { await b.close(); }

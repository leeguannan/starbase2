import { launch } from './cdp.mjs';
import { BASE, sleep, dismissGates, shot, clickText, clickC, clickSel, dev, devOpen } from './lib.mjs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots/_probe';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
try {
  await b.goto(BASE, 7000);
  await dismissGates(b);
  await sleep(800);
  console.log('buttons:', await b.eval(`[...document.querySelectorAll('#tabs > *')].map(e=>e.tagName+'.'+e.className+':'+e.innerText.trim().replace(/\\n+/g,'/')).join(' || ')`));
  console.log('card buttons:', await b.eval(`[...document.querySelectorAll('#cards button, #cards [role=button], #cards .card-up')].slice(0,10).map(e=>e.tagName+'#'+e.id+'.'+e.className+':'+(e.innerText||'').trim().replace(/\\n+/g,'/').slice(0,40)).join(' || ')`));
  // money & gems via DEV
  for (let i = 0; i < 4; i++) await dev(b, '#devCashX');
  await dev(b, '#devGems'); await dev(b, '#devGems');
  await devOpen(b, false);
  await sleep(800);
  console.log('hud:', await b.eval(`document.getElementById('hud').innerText.replace(/\\n+/g,' | ')`));
  await shot(b, 'rich-main', OUT);
  // click CARGO tab
  await clickC(b, '#tabs button, #tabs > *', 'CARGO');
  await sleep(1000);
  await shot(b, 'tab-cargo', OUT);
  console.log('CARGO tab text:', await b.eval(`document.getElementById('cards').innerText.replace(/\\n+/g,' | ').slice(0,600)`));
  // click LANDING PAD tab
  await clickC(b, '#tabs button, #tabs > *', 'LANDING PAD');
  await sleep(1000);
  await shot(b, 'tab-landing', OUT);
  console.log('LANDING tab text:', await b.eval(`document.getElementById('cards').innerText.replace(/\\n+/g,' | ').slice(0,600)`));
  console.log('errors:', b.logs.filter(l => /exception|UNHANDLED|console\.error/.test(l)).slice(-6).join('\n').slice(0,1200));
} finally { await b.close(); }

import { launch } from './cdp.mjs';
import { BASE, sleep, dismissGates, shot, clickText, clickC, clickSel, dev, devOpen } from './lib.mjs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots/_probe';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
const info = async (tag) => console.log('[' + tag + ']', await b.eval(`JSON.stringify({hud:document.getElementById('hud').innerText.replace(/\\n+/g,' '), nav:[...document.querySelectorAll('.nav-item')].map(e=>e.innerText.trim()+':'+e.className).join(' || '), tabs:[...document.querySelectorAll('#tabs [id]')].map(e=>e.id+':'+(e.innerText||'').trim().replace(/\\n+/g,' ')).join(' || '), tip:(document.querySelector('.tut-tip,.tip,.coach,[class*=tut]:not([hidden])')||{}).innerText||''})`));
try {
  await b.goto(BASE, 7000);
  await dismissGates(b);
  await sleep(500);
  for (let i = 0; i < 4; i++) await dev(b, '#devCashX');
  await dev(b, '#devGems'); await dev(b, '#devGems');
  await devOpen(b, false);
  await sleep(300);
  await info('start');
  await clickC(b, '#tabs button, #tabs > *', 'CARGO');
  await sleep(1500);
  await shot(b, 'p8-1-cargo-tab', OUT);
  console.log('cards text:', await b.eval(`document.getElementById('cards').innerText.replace(/\\n+/g,' | ')`));
  console.log('cards buttons:', await b.eval(`[...document.querySelectorAll('#cards button')].map(e=>e.id+':'+e.className+':'+e.innerText.trim().replace(/\\n+/g,' ')).join(' || ')`));
  await clickC(b, '#cards button', '^BUILD');
  await sleep(2500);
  await shot(b, 'p8-2-after-build-click', OUT);
  console.log('after BUILD click, cards:', await b.eval(`document.getElementById('cards').innerText.replace(/\\n+/g,' | ').slice(0,400)`));
  console.log('body tail:', await b.eval(`document.body.innerText.replace(/\\n+/g,' | ').slice(-500)`));
  await info('after-build-click');
  console.log('errors:', b.logs.filter(l => /exception|UNHANDLED|console\.error/.test(l)).slice(-6).join('\n').slice(0,1200));
} finally { await b.close(); }

import { launch } from './cdp.mjs';
import { BASE, sleep, dismissGates, visibleLeaves, shot, clickText, clickSel } from './lib.mjs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots/_probe';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
try {
  await b.goto(BASE, 7000);
  await dismissGates(b);
  await sleep(1200);
  console.log('initial app class:', await b.eval(`document.getElementById('app').className`), 'chip hidden:', await b.eval(`document.getElementById('devChip').offsetParent===null`));
  console.log('dev class:', await b.eval(`document.getElementById('app').className + ' | chip:' + document.getElementById('devChip').textContent + ' hidden:' + document.getElementById('devPanel').hidden`));
  await clickSel(b, '#devChip');
  await sleep(1000);
  await shot(b, 'dev-panel', OUT);
  console.log('=== devPanel text ===');
  console.log(await b.eval(`document.getElementById('devPanel').innerText.replace(/\\n+/g,' | ').slice(0,3000)`));
  console.log('=== devPanel buttons/inputs ===');
  console.log(await b.eval(`[...document.querySelectorAll('#devPanel button, #devPanel [id], #devPanel select, #devPanel input')].map(e => e.id + ':' + e.tagName + ':' + (e.innerText||e.value||'').trim().slice(0,30)).join('\\n')`));
  console.log('=== full text ===');
  console.log(await b.eval(`document.body.innerText.replace(/\\n+/g,' | ').slice(0,3500)`));
} finally { await b.close(); }

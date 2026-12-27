import { launch } from './cdp.mjs';
import { BASE, sleep, shot, boot, buildAll, clickC, clickSel, clickText, dev, dumpText, modalInfo, nav } from './lib.mjs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots/_probe';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
try {
  await boot(b, { cashX: 5, gems: 3 });
  await buildAll(b);
  console.log('devFlight:', await dev(b, '#devFlight'));
  for (const [i, ms] of [[1, 700], [2, 1200], [3, 1800], [4, 3000]]) { await sleep(ms); await shot(b, 'p27-flight-' + i, OUT); console.log('t+' + i, await b.eval(`JSON.stringify({scr:[...document.querySelectorAll('.scr')].filter(e=>e.offsetParent).map(e=>e.id+'.'+e.className), canvas:(()=>{const c=document.querySelector('#app canvas'); if(!c) return null; const r=c.getBoundingClientRect(); return [Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)];})()})`)); }
  console.log('tail:', (await dumpText(b, 1200)).slice(-500));
  console.log('modals:', (await modalInfo(b)).slice(0,600));
  console.log('errors:', b.logs.filter(l => /exception|UNHANDLED|console\.error/.test(l)).slice(-4).join('\n').slice(0,600));
} finally { await b.close(); }

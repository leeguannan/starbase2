import { launch } from './cdp.mjs';
import { BASE, sleep, boot, clickC, clickSel, dev, skipTut } from './lib.mjs';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
try {
  await boot(b, { cashX: 4, gems: 2 });
  await clickC(b, '#tabs button, #tabs > *', 'CARGO'); await sleep(800); await skipTut(b);
  await clickSel(b, '#cards button'); await sleep(1500); await skipTut(b);
  await dev(b, 'FINISH BUILD'); await sleep(4500);
  console.log('tut:', await b.eval(`(() => { const t=document.querySelector('.tut'); if(!t) return 'no tut'; const s=t.querySelector('.tu-skip'); return JSON.stringify({cls:t.className, text:(t.innerText||'').replace(/\\s+/g,' ').slice(0,300), skipRect:s?s.getBoundingClientRect().toJSON():null, html:t.innerHTML.slice(0,600)}); })()`));
  console.log('storage:', await b.eval(`JSON.stringify(Object.keys(localStorage).filter(k=>/ftue|lab|tut|tip|once/i.test(k)).map(k=>[k, String(localStorage.getItem(k)).slice(0,160)]))`));
  console.log('OCG tut-ish:', await b.eval(`Object.keys(OCG).filter(k=>/tut|ftue|tip|guide/i.test(k)).join(',')`));
  console.log('logs:', b.logs.filter(l => /exception|UNHANDLED|console\.error/.test(l)).slice(-6).join('\n').slice(0,800));
} finally { await b.close(); }

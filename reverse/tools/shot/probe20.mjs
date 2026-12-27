import { launch } from './cdp.mjs';
import { BASE, sleep, shot, boot, buildAll, clickC, clickSel, clickText, dev, dumpText, modalInfo, nav } from './lib.mjs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots/_probe';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
const clickExact = async (txt) => {
  const r = await b.eval(`(() => { const els=[...document.querySelectorAll('body *')].filter(e=>e.children.length===0 && (e.innerText||'').trim()=== ${JSON.stringify(txt)} && e.getBoundingClientRect().width>0); const e=els[els.length-1]; if(!e) return null; const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2,tag:e.tagName,cls:String(e.className).slice(0,30)}; })()`);
  if (!r) { console.log('clickExact not found', txt); return null; }
  console.log('clickExact', txt, JSON.stringify(r));
  await b.mouseClick(r.x, r.y); return r;
};
try {
  await boot(b, { cashX: 5, gems: 3 });
  await buildAll(b);
  await nav(b, 'SHOP');
  for (const t of ['CARDS','GEMS','CASH']) {
    await clickExact(t); await sleep(1800);
    await shot(b, 'p20-shop-' + t.toLowerCase(), OUT);
    console.log('### SHOP ' + t + ' text:', (await dumpText(b, 1400)).slice(0, 900));
  }
  await nav(b, 'R&D'); await sleep(600);
  await clickExact('INFRASTRUCTURE'); await sleep(1800);
  await shot(b, 'p20-rd-infra', OUT);
  console.log('### RD infra text:', await dumpText(b, 1400));
  console.log('errors:', b.logs.filter(l => /exception|UNHANDLED|console\.error/.test(l)).slice(-4).join('\n').slice(0,800));
} finally { await b.close(); }

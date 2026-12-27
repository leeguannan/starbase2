import { launch } from './cdp.mjs';
import { BASE, sleep, shot, boot, buildAll, clickC, clickSel, clickText, dev, dumpText, modalInfo, nav } from './lib.mjs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots/_probe';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
const clickVis = async (txt) => {
  const r = await b.eval(`(() => { const els=[...document.querySelectorAll('body *')].filter(e=>{const t=(e.innerText||'').trim(); if(t !== ${JSON.stringify(txt)}) return false; if(!e.checkVisibility || !e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) return false; const r=e.getBoundingClientRect(); return r.width>8 && r.height>8;}); els.sort((a,b)=>{const ra=a.getBoundingClientRect(), rb=b.getBoundingClientRect(); return (ra.width*ra.height)-(rb.width*rb.height);}); const e=els[0]; if(!e) return null; const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2,tag:e.tagName,cls:String(e.className).slice(0,30),w:Math.round(r.width),h:Math.round(r.height),top:Math.round(r.top)}; })()`);
  if (!r) { console.log('clickVis not found', txt); return null; }
  console.log('clickVis', txt, JSON.stringify(r));
  await b.mouseClick(r.x, r.y); return r;
};
try {
  await boot(b, { cashX: 5, gems: 3 });
  await buildAll(b);
  await nav(b, 'SHOP'); await sleep(500);
  await clickVis('CARDS'); await sleep(2000);
  await shot(b, 'p21-shop-cards', OUT);
  await clickVis('GEMS'); await sleep(2000);
  await shot(b, 'p21-shop-gems', OUT);
  await clickVis('CASH'); await sleep(2000);
  await shot(b, 'p21-shop-cash', OUT);
  await nav(b, 'R&D'); await sleep(800);
  await clickVis('INFRASTRUCTURE'); await sleep(2000);
  await shot(b, 'p21-rd-infra', OUT);
  console.log('### RD infra text:', await dumpText(b, 1400));
  console.log('errors:', b.logs.filter(l => /exception|UNHANDLED|console\.error/.test(l)).slice(-4).join('\n').slice(0,800));
} finally { await b.close(); }

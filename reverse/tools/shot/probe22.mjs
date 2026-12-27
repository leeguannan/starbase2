import { launch } from './cdp.mjs';
import { BASE, sleep, shot, boot, buildAll, nav } from './lib.mjs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots/_probe';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
try {
  await boot(b, { cashX: 5, gems: 3 });
  await buildAll(b);
  await nav(b, 'SHOP'); await sleep(900);
  for (const txt of ['CARDS','GEMS','CASH']) {
    const cands = await b.eval(`JSON.stringify([...document.querySelectorAll('body *')].filter(e=>{const t=(e.innerText||'').trim(); if(t !== ${JSON.stringify(txt)}) return false; return true;}).map(e=>{const r=e.getBoundingClientRect(); return {tag:e.tagName,id:e.id,cls:String(e.className).slice(0,26),par:e.parentElement?e.parentElement.tagName+'#'+e.parentElement.id+'.'+String(e.parentElement.className).slice(0,24):'',x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),vis:!!(e.checkVisibility&&e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))};}))`);
    console.log(txt, cands);
  }
  console.log('top point el:', await b.eval(`(() => { const e=document.elementFromPoint(65,60); return e.tagName+'#'+e.id+'.'+String(e.className).slice(0,30)+' :: '+((e.innerText||'').trim().slice(0,30)); })()`));
  // click by screenshot coordinates
  for (const [name, x, y] of [['cards', 65, 60], ['gems', 112, 60], ['cash', 160, 60]]) {
    await b.mouseClick(x, y); await sleep(1800);
    await shot(b, 'p22-shop-' + name, OUT);
    console.log('after click ' + name + ' scroll:', await b.eval(`(() => { const out=[]; for (const e of document.querySelectorAll('body *')) { if (e.scrollTop > 0) out.push(e.tagName+'#'+e.id+'.'+String(e.className).slice(0,20)+' top='+e.scrollTop+' sh='+e.scrollHeight); } return out.join(' || ') || 'none'; })()`));
  }
} finally { await b.close(); }

import { launch } from './cdp.mjs';
import { BASE, sleep, shot, boot, buildAll, clickC, clickSel, clickText, dev, dumpText, modalInfo, nav } from './lib.mjs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots/_probe';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
try {
  await boot(b, { cashX: 5, gems: 3 });
  await buildAll(b);
  await sleep(800);
  console.log('main buttons:', await b.eval(`[...document.querySelectorAll('button,[role=button]')].filter(e=>{const r=e.getBoundingClientRect(); return r.width>5&&r.height>5&&r.top<930&&r.top>0&&(e.checkVisibility&&e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}));}).map(e=>e.tagName+'#'+e.id+'.'+String(e.className).slice(0,26)+':['+(e.innerText||'').replace(/\\s+/g,' ').trim().slice(0,36)+']@'+Math.round(e.getBoundingClientRect().x+e.getBoundingClientRect().width/2)+','+Math.round(e.getBoundingClientRect().y+e.getBoundingClientRect().height/2)).join(' || ')`));
  await nav(b, 'CONTROL CENTER'); await nav(b, 'LAUNCH'); await sleep(600);
  console.log('after roundtrip buttons:', await b.eval(`[...document.querySelectorAll('button,[role=button]')].filter(e=>{const r=e.getBoundingClientRect(); return r.width>5&&r.height>5&&r.top<930&&r.top>0&&(e.checkVisibility&&e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}));}).map(e=>e.tagName+'#'+e.id+'.'+String(e.className).slice(0,26)+':['+(e.innerText||'').replace(/\\s+/g,' ').trim().slice(0,36)+']@'+Math.round(e.getBoundingClientRect().x+e.getBoundingClientRect().width/2)+','+Math.round(e.getBoundingClientRect().y+e.getBoundingClientRect().height/2)).join(' || ')`));
} finally { await b.close(); }

import { launch } from './cdp.mjs';
import { BASE, sleep, shot, boot, buildAll, clickC, clickSel, clickText, dev, dumpText, modalInfo, nav } from './lib.mjs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots/_probe';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
try {
  await boot(b, { cashX: 5, gems: 3 });
  await buildAll(b);
  await clickSel(b, '#raceKey'); await sleep(1600); await shot(b, 'p26-1-race', OUT);
  console.log('after race tail:', (await dumpText(b, 1800)).slice(-700));
  console.log('modals:', (await modalInfo(b)).slice(0,1100));
  console.log('vis btns:', await b.eval(`[...document.querySelectorAll('button,[role=button]')].filter(e=>{const r=e.getBoundingClientRect(); return r.width>5&&r.height>5&&r.top<930&&r.top>0&&(e.checkVisibility&&e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}));}).map(e=>e.tagName+'#'+e.id+'.'+String(e.className).slice(0,22)+':['+(e.innerText||'').replace(/\\s+/g,' ').trim().slice(0,40)+']@'+Math.round(e.getBoundingClientRect().x+e.getBoundingClientRect().width/2)+','+Math.round(e.getBoundingClientRect().y+e.getBoundingClientRect().height/2)).slice(-16).join(' || ')`));
} finally { await b.close(); }

import { launch } from './cdp.mjs';
import { BASE, sleep, shot, boot, buildAll, clickC, clickSel, clickText, dev, dumpText, modalInfo, nav } from './lib.mjs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots/_probe';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
try {
  await boot(b, { cashX: 5, gems: 3 });
  await buildAll(b);
  await clickSel(b, '#hudRig'); await sleep(1500); await shot(b, 'p18-1-sites', OUT);
  console.log('### SITES text:', await dumpText(b, 1500));
  console.log('close cands:', await b.eval(`[...document.querySelectorAll('button,[role=button],[id*=close],[id*=Close],[class*=x]:not(svg)')].filter(e=>{const r=e.getBoundingClientRect();return r.width>10&&r.height>10&&r.top<110&&r.left>330}).map(e=>e.tagName+'#'+e.id+'.'+String(e.className).slice(0,30)+' '+(e.innerText||'').trim().slice(0,12)+'@'+Math.round(e.getBoundingClientRect().x+r.width/2)+','+Math.round(e.getBoundingClientRect().y+r.height/2)).join(' || ')`));
  await clickSel(b, '#avatarBtn'); await sleep(1500); await shot(b, 'p18-2-avatar', OUT);
  console.log('### AVATAR text:', await dumpText(b, 1800));
  console.log('modals:', (await modalInfo(b)).slice(0, 1500));
  console.log('errors:', b.logs.filter(l => /exception|UNHANDLED|console\.error/.test(l)).slice(-6).join('\n').slice(0,1200));
} finally { await b.close(); }

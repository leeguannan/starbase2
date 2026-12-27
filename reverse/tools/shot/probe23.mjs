import { launch } from './cdp.mjs';
import { BASE, sleep, shot, boot, buildAll, clickC, clickSel, clickText, dev, dumpText, modalInfo, nav } from './lib.mjs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots/_probe';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
const btns = async () => console.log('  buttons:', await b.eval(`[...document.querySelectorAll('button,[role=button]')].filter(e=>{const r=e.getBoundingClientRect(); return r.width>5&&r.height>5&&r.top<930&&r.top>0&&(e.checkVisibility&&e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}));}).map(e=>e.tagName+'#'+e.id+'.'+String(e.className).slice(0,22)+':['+(e.innerText||'').replace(/\\s+/g,' ').trim().slice(0,40)+']@'+Math.round(e.getBoundingClientRect().x+e.getBoundingClientRect().width/2)+','+Math.round(e.getBoundingClientRect().y+e.getBoundingClientRect().height/2)).slice(-14).join(' || ')`));
try {
  await boot(b, { cashX: 5, gems: 3 });
  await buildAll(b);
  await nav(b, 'CONTROL CENTER'); await sleep(700);
  await btns();
  console.log('open click:', await clickText(b, '^OPEN$'));
  await sleep(1500); await shot(b, 'p23-1-pack-open', OUT);
  console.log('after OPEN tail:', (await dumpText(b, 1600)).slice(-500)); await btns();
  console.log('modals:', (await modalInfo(b)).slice(0,900));
  console.log('errors:', b.logs.filter(l => /exception|UNHANDLED|console\.error/.test(l)).slice(-4).join('\n').slice(0,800));
} finally { await b.close(); }

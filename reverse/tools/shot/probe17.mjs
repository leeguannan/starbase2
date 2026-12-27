import { launch } from './cdp.mjs';
import { BASE, sleep, shot, boot, buildAll, clickC, clickSel, clickText, dev, dumpText, modalInfo } from './lib.mjs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots/_probe';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
try {
  await boot(b, { cashX: 5, gems: 3 });
  await buildAll(b);
  // 1. MILESTONES
  console.log('milestones click:', await clickText(b, 'MILESTONES'));
  await sleep(1800); await shot(b, 'p17-1-milestones', OUT);
  console.log('### MILESTONES text:', (await dumpText(b, 1400)));
  console.log('modals:', await modalInfo(b));
  // close via Escape key maybe? try button X / BACK
  console.log('close buttons:', await b.eval(`[...document.querySelectorAll('button, [role=button]')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&/^(×|✕|✖|X|CLOSE|BACK|←|‹|DONE)$/i.test((e.innerText||'').trim())}).map(e=>e.id+':'+(e.innerText||'').trim()+'@'+Math.round(e.getBoundingClientRect().x)+','+Math.round(e.getBoundingClientRect().y)).join(' || ')`));
} finally { await b.close(); }

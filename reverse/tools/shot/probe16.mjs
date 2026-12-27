import { launch } from './cdp.mjs';
import { BASE, sleep, shot, boot, clickC, clickSel, dev, navInfo } from './lib.mjs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots/_probe';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
async function buildAll() {
  await clickC(b, '#tabs button', 'CARGO'); await sleep(600); await clickSel(b, '#cards button'); await sleep(1100); await dev(b, 'FINISH BUILD'); await sleep(1800);
  await clickC(b, '#tabs button', 'LANDING PAD'); await sleep(600); await clickSel(b, '#cards button'); await sleep(1100); await dev(b, 'FINISH BUILD'); await sleep(1800);
}
try {
  await boot(b, { cashX: 5, gems: 3 });
  await buildAll();
  console.log('nav:', await navInfo(b));
  await sleep(1500); await shot(b, 'p16-main-allbuilt', OUT);
  for (const [label, name] of [['SHOP','shop'], ['BOOKINGS','bookings'], ['MAP','map'], ['R&D','rd'], ['CONTROL CENTER','control'], ['LAUNCH','launch']]) {
    const ok = await clickC(b, '.nav-item', '^' + label.replace('&','\\&') + '$');
    if (!ok) { console.log('## cannot click', label); continue; }
    await sleep(2500);
    await shot(b, 'p16-nav-' + name, OUT);
    console.log(`\n########## ${label} ##########`);
    console.log((await b.eval(`document.body.innerText.replace(/\\n+/g,' | ').slice(0,1600)`)));
  }
  console.log('\nerrors:', b.logs.filter(l => /exception|UNHANDLED|console\.error/.test(l)).slice(-8).join('\n').slice(0,1500));
} finally { await b.close(); }

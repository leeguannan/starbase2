import { launch } from './cdp.mjs';
import { BASE, sleep, dismissGates, visibleLeaves, shot, clickText, clickSel } from './lib.mjs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots/_probe';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
try {
  await b.goto(BASE, 7000);
  await dismissGates(b);
  await sleep(1500);
  for (const [label, name] of [['SHOP', 'nav-shop'], ['MAP', 'nav-map'], ['LAUNCH', 'nav-launch'], ['R&D', 'nav-rd'], ['CONTROL CENTER', 'nav-control']]) {
    const ok = await clickText(b, label, { exact: true });
    if (!ok) { console.log('### could not click', label); continue; }
    await sleep(2200);
    await shot(b, name, OUT);
    console.log(`\n########## ${label} ##########`);
    console.log((await b.eval(`document.body.innerText.replace(/\\n+/g,' | ').slice(0,1800)`)));
  }
  console.log('\n### errors:', b.logs.filter(l => /exception|UNHANDLED|console\.error/.test(l)).slice(-8).join('\n').slice(0, 1500));
} finally { await b.close(); }

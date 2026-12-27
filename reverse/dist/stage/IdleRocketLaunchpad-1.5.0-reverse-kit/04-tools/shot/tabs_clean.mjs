// Re-capture the main Launch view and the four upgrade tabs after transient onboarding bubbles expire.
import { launch } from './cdp.mjs';
import { BASE, sleep, shot, boot, buildAll, clickC, dev, nav } from './lib.mjs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
try {
  await boot(b, { cashX: 0, gems: 0 });
  for (let i = 0; i < 5; i++) await dev(b, '#devCashX');
  for (let i = 0; i < 3; i++) await dev(b, '#devGems');
  await buildAll(b);
  await nav(b, 'SHOP'); await sleep(1200); await nav(b, 'LAUNCH'); await sleep(2000);
  for (const [label, name] of [['^FACTORY','06-tab-factory'],['^TOWER','07-tab-tower'],['^CARGO','08-tab-cargo'],['^LANDING PAD','09-tab-landing-pad']]) {
    await clickC(b, '#tabs button', label); await sleep(1500); await shot(b, name, OUT);
  }
  await clickC(b, '#tabs button', '^FACTORY'); await sleep(2000); await shot(b, '05-main-all-built', OUT);
  console.log('errors:', b.logs.filter(l => /exception|UNHANDLED|console\.error/.test(l)).length ? 'see logs' : 'none');
} finally { await b.close(); }

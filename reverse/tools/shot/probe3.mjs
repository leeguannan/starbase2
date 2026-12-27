import { launch } from './cdp.mjs';
import { BASE, sleep, dismissGates, visibleLeaves, shot, state, clickSel, clickText } from './lib.mjs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots/_probe';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
try {
  await b.goto(BASE, 7000);
  await dismissGates(b);
  await sleep(2500);
  await shot(b, '03-fresh-main', OUT);
  console.log('=== visible leaves after gates ===');
  console.log((await visibleLeaves(b)).join('\n'));
  console.log('=== state ===');
  console.log(JSON.stringify(await state(b)));
  console.log('=== full text ===');
  console.log((await b.eval(`document.body.innerText.replace(/\\n+/g,' | ').slice(0,2500)`)));
  console.log('=== logs tail ===');
  console.log(b.logs.filter(l => !/WebGL/.test(l)).slice(-15).join('\n').slice(0, 3000));
} finally { await b.close(); }

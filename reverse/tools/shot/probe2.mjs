import { launch } from './cdp.mjs';
import fs from 'node:fs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots/_probe';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
const ev = (s) => b.eval(s);
const dumpVisible = `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 2 && r.height > 2 && s.display !== 'none' && s.visibility !== 'hidden' && parseFloat(s.opacity || 1) > 0.01 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; };
  const all = [...document.querySelectorAll('body *')].filter(e => vis(e) && e.children.length === 0 && (e.innerText || '').trim());
  return all.slice(0, 120).map(e => { const r = e.getBoundingClientRect(); const id = e.closest('[id]')?.id || ''; return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height), id, e.tagName, (e.innerText || '').trim().slice(0, 50)].join(' | '); });
})()`;
try {
  await b.goto('http://127.0.0.1:18765/index.html', 7000);
  console.log('=== BEFORE: leaf visible text nodes ===');
  console.log((await ev(dumpVisible)).join('\n'));
  // click the ATT decline button
  const clicked = await ev(`(() => { const els=[...document.querySelectorAll('*')].filter(e=>e.children.length===0 && /Ask App Not to Track/i.test(e.textContent)); if(!els.length) return 'not found'; const r=els[0].getBoundingClientRect(); return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2,parent:els[0].parentElement.id,cls:els[0].parentElement.className}); })()`);
  console.log('ATT button:', clicked);
  if (clicked !== 'not found') { const c = JSON.parse(clicked); await b.tap(c.x, c.y); await b.sleep(2500); }
  await b.shot(OUT + '/02-after-att.png');
  console.log('=== AFTER: leaf visible text nodes ===');
  console.log((await ev(dumpVisible)).join('\n'));
  const st = await ev(`JSON.stringify({ls:Object.keys(localStorage), ladder: OCG.ladder, keys:Object.keys(OCG).length, goal: document.body.innerText.slice(0,300)})`);
  console.log('state:', st);
} finally { await b.close(); }

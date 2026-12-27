import { launch } from './cdp.mjs';
import { BASE, sleep, dismissGates, shot, clickText, clickC, clickSel, dev, devOpen, visibleLeaves } from './lib.mjs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots/_probe';
const b = await launch({ log: false, width: 430, height: 932, dpr: 2 });
try {
  await b.goto(BASE, 7000);
  await dismissGates(b);
  await sleep(1200);
  console.log('tut DOM:', await b.eval(`(() => { const all=[...document.querySelectorAll('body *')].filter(e=>/SKIP/i.test(e.textContent||'') && (e.children.length===0)); return all.map(e=>e.tagName+'.'+e.className+'#'+e.id+' clickable='+getComputedStyle(e).pointerEvents+' rect='+JSON.stringify(e.getBoundingClientRect().toJSON())).join('\\n'); })()`));
  for (let i = 0; i < 5; i++) {
    const r = await b.eval(`(() => { const c=[...document.querySelectorAll('button, [role=button], .btn, [class*=skip]')].filter(e=>/^SKIP$/i.test((e.innerText||'').trim()) && e.getBoundingClientRect().width>0); const el=c[0]; if(!el) return null; const r=el.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2,cls:el.className,id:el.id}; })()`);
    console.log('skip cand:', JSON.stringify(r));
    if (!r) break;
    await b.mouseClick(r.x, r.y);
    await sleep(1200);
  }
  await shot(b, 'p9-after-skip', OUT);
  console.log('body tail:', await b.eval(`document.body.innerText.replace(/\\n+/g,' | ').slice(-350)`));
  console.log('nav:', await b.eval(`[...document.querySelectorAll('.nav-item')].map(e=>e.innerText.trim()+':'+e.className).join(' || ')`));
  console.log('caps:', await b.eval(`JSON.stringify({dpr:devicePixelRatio,w:innerWidth,h:innerHeight})`));
} finally { await b.close(); }

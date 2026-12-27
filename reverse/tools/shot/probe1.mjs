import { launch } from './cdp.mjs';
import fs from 'node:fs';
const OUT = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots/_probe';
fs.mkdirSync(OUT, { recursive: true });
const b = await launch({ log: true, width: 430, height: 932, dpr: 2 });
try {
  await b.goto('http://127.0.0.1:18765/index.html', 6000);
  const info = await b.eval(`(() => {
    const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden' && parseFloat(s.opacity || 1) > 0.01; };
    window.__vis = window.__vis; // noop
    const ids = [...document.querySelectorAll('[id]')].filter(vis).map(e => e.id);
    const bodyText = (document.body.innerText || '').trim().slice(0, 1500);
    return {
      title: document.title, url: location.href,
      viewport: [innerWidth, innerHeight, devicePixelRatio],
      visIds: ids, bodyText,
      ls: Object.keys(localStorage),
      OCG: typeof OCG !== 'undefined' ? Object.keys(OCG).slice(0, 80) : null,
      canvas: [...document.querySelectorAll('canvas')].map(c => ({ id: c.id, w: c.width, h: c.height, r: (() => { const q = c.getBoundingClientRect(); return [q.x, q.y, q.width, q.height]; })() })),
      crashed: typeof OCG !== 'undefined' && OCG.state ? JSON.stringify(OCG.state).slice(0, 500) : null,
    };
  })()`);
  console.log(JSON.stringify(info, null, 1));
  await b.shot(OUT + '/01-initial.png');
  console.log('blocked hosts:', [...new Set(b.blocked.map(u => { try { return new URL(u).host; } catch { return u; } }))]);
  console.log('logs:', b.logs.slice(0, 40).join('\n').slice(0, 4000));
} finally { await b.close(); }

// Shared helpers for the screenshot tour.
import fs from 'node:fs';
export const BASE = 'http://127.0.0.1:18765/index.html';
export const SHOTS = process.env.IRL_SHOTS || '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/screenshots';
export const sleep = (ms) => new Promise(r => setTimeout(r, ms));

export const VIS_FN = `window.__vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 2 && r.height > 2 && s.display !== 'none' && s.visibility !== 'hidden' && parseFloat(s.opacity || 1) > 0.01; }; window.__on = (el) => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; }; true`;

export async function visibleLeaves(b) {
  await b.eval(VIS_FN);
  return await b.eval(`(() => {
    return [...document.querySelectorAll('body *')].filter(e => window.__vis(e) && window.__on(e) && e.children.length === 0 && (e.innerText || '').trim()).map(e => {
      const r = e.getBoundingClientRect();
      return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height), e.tagName, (e.innerText || '').trim().replace(/\\s+/g, ' ').slice(0, 70)].join(' | ');
    });
  })()`);
}

// Click the visible element (leaf or interactive ancestor) whose trimmed text matches.
export async function clickText(b, re, { nth = 0, exact = false, quiet = false } = {}) {
  await b.eval(VIS_FN);
  const info = await b.eval(`(() => {
    const re = new RegExp(${JSON.stringify(re)}); const exact = ${exact};
    const cands = [...document.querySelectorAll('button, [role=button], a, [data-act], [data-screen], .tab, .card, .btn, span, div, b, label, p')].filter(e => window.__vis(e) && window.__on(e) && (() => { const t = (e.innerText || '').trim().replace(/\\s+/g,' '); return t && (exact ? t === ${JSON.stringify(re)} : re.test(t)); })());
    // prefer the smallest matching element
    cands.sort((a, b) => (a.innerText || '').length - (b.innerText || '').length);
    const el = cands[${nth}];
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, text: (el.innerText || '').trim().slice(0, 60), tag: el.tagName, cls: (el.className || '').toString().slice(0, 60), id: el.id };
  })()`);
  if (!info) { if (!quiet) console.error('clickText: not found', re); return false; }
  if (!quiet) console.error('click', JSON.stringify(info));
  await b.mouseClick(info.x, info.y);
  return true;
}

export async function clickSel(b, selector, { nth = 0, quiet = false } = {}) {
  await b.eval(VIS_FN);
  const info = await b.eval(`(() => {
    const c = [...document.querySelectorAll(${JSON.stringify(selector)})].filter(e => window.__vis(e) && window.__on(e));
    const el = c[${nth}]; if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, text: (el.innerText || '').trim().slice(0, 60), id: el.id, cls: (el.className || '').toString().slice(0, 60) };
  })()`);
  if (!info) { if (!quiet) console.error('clickSel: not found', selector); return false; }
  if (!quiet) console.error('clickSel', selector, JSON.stringify(info));
  await b.mouseClick(info.x, info.y);
  return true;
}

// Dismiss simulated native prompts (ATT / privacy) that show up on a fresh profile.
export async function dismissGates(b) {
  for (let i = 0; i < 8; i++) {
    const r = await b.eval(`(() => {
      window.__vis = window.__vis || ((el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 2 && r.height > 2 && s.display !== 'none' && s.visibility !== 'hidden'; });
      const btns = [...document.querySelectorAll('button')].filter(window.__vis);
      const pick = btns.find(x => /^Ask App Not to Track$/i.test(x.innerText.trim())) || btns.find(x => /^(OK|Accept|Agree|Continue|Got it|Close|Skip|Later|Not now|No thanks)$/i.test(x.innerText.trim()));
      if (!pick) return null;
      const r = pick.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, t: pick.innerText.trim() };
    })()`);
    if (!r) break;
    console.error('gate:', r.t);
    await b.mouseClick(r.x, r.y);
    await sleep(1200);
  }
}

export async function shot(b, name, dir = SHOTS) {
  fs.mkdirSync(dir, { recursive: true });
  const file = dir + '/' + name + '.png';
  await b.shot(file);
  console.error('shot ->', file);
  return file;
}

export async function state(b) {
  return await b.eval(`(() => { try { const s = JSON.parse(localStorage.getItem('launchpad.save.v4') || 'null'); return { ladder: OCG.ladder, ls: Object.keys(localStorage), saveKeys: s ? Object.keys(s) : null }; } catch (e) { return String(e); } })()`);
}

// Click the smallest visible element inside `containerSel` whose text matches regex `re`.
export async function clickC(b, containerSel, re, { quiet = false, nth = 0 } = {}) {
  await b.eval(VIS_FN);
  const info = await b.eval(`(() => {
    const re = new RegExp(${JSON.stringify(re)});
    const c = [...document.querySelectorAll(${JSON.stringify(containerSel)})].filter(e => window.__vis(e) && window.__on(e) && re.test((e.innerText || '').trim().replace(/\\s+/g, ' ')));
    c.sort((a, b2) => (a.innerText || '').length - (b2.innerText || '').length);
    const el = c[${nth}]; if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, text: (el.innerText || '').trim().replace(/\\s+/g, ' ').slice(0, 50), id: el.id };
  })()`);
  if (!info) { if (!quiet) console.error('clickC: not found', containerSel, re); return false; }
  if (!quiet) console.error('clickC', containerSel, JSON.stringify(info));
  await b.mouseClick(info.x, info.y);
  return true;
}

// Invoke a dev-panel control by DOM id or by exact visible label (DOM .click(), no pointer needed).
export async function dev(b, selOrText) {
  const r = await b.eval(`(() => {
    let el = null;
    const s = ${JSON.stringify(selOrText)};
    if (s.startsWith('#')) el = document.querySelector(s);
    else el = [...document.querySelectorAll('#devPanel button, #devPanel [role=button]')].find(x => (x.innerText || '').trim().replace(/\\s+/g, ' ').toUpperCase() === s.toUpperCase());
    if (!el) return 'NOT FOUND ' + s;
    if (el.disabled) return 'DISABLED ' + s;
    el.click(); return 'ok ' + s;
  })()`);
  console.error('dev:', r);
  return r;
}

export async function devOpen(b, open) {
  await b.eval(`(() => { const p = document.getElementById('devPanel'); if (!p) return; if (p.hidden === ${open}) document.getElementById('devChip').click(); })()`);
  await sleep(300);
}

export async function toast(b) {
  return await b.eval(`(() => { const t = document.getElementById('toast'); return t ? (t.innerText || t.textContent || '').trim() : ''; })()`);
}

// Force-click the tutorial's SKIP control while the guided overlay is active.
export async function skipTut(b) {
  for (let i = 0; i < 6; i++) {
    const r = await b.eval(`(() => { const t = document.querySelector('.tut'); if (!t || t.classList.contains('off')) return 'inactive'; const s = t.querySelector('.tu-skip'); if (!s) return 'noskip'; const tip = (t.innerText || '').replace(/\\s+/g, ' ').slice(0, 60); s.click(); return 'clicked:' + tip; })()`);
    if (!r.startsWith('clicked')) break;
    console.error('skipTut', r);
    await sleep(900);
  }
}

// Fresh boot + dismiss ATT/privacy gates + grant money/gems via the DEV panel + close panel.
export async function boot(b, { cashX = 4, gems = 2 } = {}) {
  await b.goto(BASE, 7000);
  await dismissGates(b);
  await sleep(700);
  await b.eval(`(() => { try { OC.services.ftue.skipCoaches(); } catch (e) {} return true; })()`);
  for (let i = 0; i < cashX; i++) await dev(b, '#devCashX');
  for (let i = 0; i < gems; i++) await dev(b, '#devGems');
  await devOpen(b, false);
  await sleep(300);
  await b.eval(`(() => { const c = document.getElementById('devChip'); if (c) c.style.visibility = 'hidden'; })()`);
}

export async function navInfo(b) {
  return await b.eval(`[...document.querySelectorAll('.nav-item')].map(e=>e.innerText.trim()+':'+e.className.replace('nav-item','').trim()).join(' || ')`);
}

// Build CARGO then LANDING PAD via the real UI, completing timers with the DEV "FINISH BUILD" control.
export async function buildAll(b) {
  await clickC(b, '#tabs button', '^CARGO');
  await sleep(700);
  await clickSel(b, '#cards button');
  await sleep(1300);
  await dev(b, 'FINISH BUILD');
  await sleep(2000);
  await clickC(b, '#tabs button', '^LANDING PAD');
  await sleep(700);
  await clickSel(b, '#cards button');
  await sleep(1300);
  await dev(b, 'FINISH BUILD');
  await sleep(2500);
}

export async function nav(b, label) {
  const ok = await clickC(b, '.nav-item', '^' + label.replace('&', '\\&') + '$');
  await sleep(1800);
  return ok;
}

export async function dumpText(b, n = 1800) {
  return await b.eval(`document.body.innerText.replace(/\\n+/g,' | ').slice(0, ${n})`);
}

export async function modalInfo(b) {
  return await b.eval(`(() => {
    const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 2 && r.height > 2 && s.display !== 'none' && s.visibility !== 'hidden' && parseFloat(s.opacity||1) > 0.01; };
    const cands = [...document.querySelectorAll('[id*=pop], [id*=Pop], [id*=modal], [id*=Modal], [class*=pop], [class*=modal], [class*=sheet], [class*=overlay]')].filter(vis);
    return cands.map(e => e.tagName + '#' + e.id + '.' + String(e.className).slice(0, 40) + ' :: ' + (e.innerText || '').replace(/\\s+/g, ' ').slice(0, 300)).join('\\n');
  })()`);
}

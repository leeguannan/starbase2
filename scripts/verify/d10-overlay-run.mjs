#!/usr/bin/env node
// D10 场景覆盖层验证（Node vm，无浏览器）：
//   A) 纯逻辑模块 minigame/js/platform/overlay.js：VNode 语义 / HTML-lite 解析 / qsa / transform 数学与往返 / --ts /
//      飘字生命周期与 8 条 vfl 上限 / signature / hitAt+dispatchHit
//   B) ui-i18n.js OVERLAY 组：SAMPLES 全过、未识别英文 0、金额串原样、源文件无禁用 token
//   C) bundle 静态补丁与沙箱：真实 overlay 宿主 + 最小 OH 启动原版场景注册（callouts/layout），hC 动态槽位、dispatchHit 透传
//   D) 体积账：minigame 新增/改动 ≤ 60KB 且分项在预算内
// 产出：artifacts/d10/d10-overlay-report.json
// 用法：node scripts/verify/d10-overlay-run.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const P = (rel) => path.join(ROOT, rel);
const BUNDLE = P('minigame/js/orig/bundle.js');
const OVERLAY_PATH = P('minigame/js/platform/overlay.js');
const HOST_PATH = P('minigame/js/platform/orig-host.js');
const UI_PATH = P('minigame/js/stage/ui-layer.js');
const I18N_PATH = P('minigame/js/stage/ui-i18n.js');
const VENUE_PATH = P('minigame/js/stage/venue.js');
const ART_DIR = P('artifacts/d10');
fs.mkdirSync(ART_DIR, { recursive: true });
const require = createRequire(import.meta.url);
const overlayMod = require(OVERLAY_PATH);
const i18n = require(I18N_PATH);
const BASE_CLOCK_MS = 1766600000000;
const CUR = String.fromCharCode(36);
const DASH_MINUS = '\u2212';

const checks = [];
function mkCheck(name, ok, detail) {
  checks.push({ name, ok: !!ok, detail: detail === undefined ? null : detail });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}` + (ok ? '' : '  ' + JSON.stringify(detail).slice(0, 700)));
  return !!ok;
}
const near = (a, b, eps = 1e-9) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= eps;
const sha16 = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
const readText = (p) => fs.readFileSync(p, 'utf8');
const countOcc = (s, k) => { let n = 0, i = -1; while ((i = s.indexOf(k, i + 1)) >= 0) n++; return n; };

const report = { id: 'd10-overlay-run', startedAt: new Date().toISOString(), checks, pass: false };
let sandbox = null;
try {
  // ===================== A) overlay.js 纯逻辑 =====================
  const REAL_TF1 = 'translate(0px,0px) scale(1.0263157894736843) translate(190px,219.7179487179487px) scale(1) translate(-190px,-219.7179487179487px)';
  const REAL_TF2 = 'translate(8.5px,4px) scale(1.12) translate(12px,-6px) scale(1.05) translate(-175px,-205px)';

  // 1) API 面
  {
    const o = overlayMod.createOverlay({ viewportOy: () => 103, now: () => 5000 });
    const need = ['roots', 'el', 'style', 'html', 'qsa', 'ts', 'transform', 'toWindow', 'toWorld', 'floats', 'hitNodes', 'hitAt', 'dispatchHit', 'snapshot', 'signature'];
    const miss = need.filter((k) => !(k in o));
    const rd = (n) => n && n.tagName === 'DIV' && n.nodeType === 1;
    const ok = typeof overlayMod.createOverlay === 'function' && miss.length === 0 && rd(o.roots.callouts) && rd(o.roots.fxl) && o.roots.callouts !== o.roots.fxl &&
      typeof o.el === 'function' && o.el('span').tagName === 'SPAN' && typeof o.style.setProperty === 'function';
    report.api = { miss, keys: Object.keys(o) };
    mkCheck('module.api', ok, report.api);
  }

  // 2) VNode 语义
  {
    const o = overlayMod.createOverlay({ viewportOy: () => 103, now: () => 5000 });
    const n = o.el('div');
    n.className = 'co tc amber';
    const c0 = n.classList.contains('co') && n.classList.contains('tc') && n.classList.contains('amber') && n.className === 'co tc amber';
    n.className = 'co hide';
    const c1 = !n.classList.contains('amber') && n.classList.contains('hide');
    n.classList.remove('hide'); n.classList.add('a', 'b'); const c2 = n.classList.contains('a') && n.classList.contains('b') && !n.classList.contains('hide');
    const t1 = n.classList.toggle('b', true), t2 = n.classList.toggle('b', false);
    const clsOk = c0 && c1 && c2 && t1 === true && t2 === false && !n.classList.contains('b');
    n.dataset.v = 'rkT'; n.dataset.q = 3;
    const dsOk = n.dataset.v === 'rkT' && n.dataset.q === 3;
    n.style.left = '12.5px'; n.style.top = '-4px'; n.style.color = '#ff8fc7'; n.style.opacity = '0.5'; n.style.display = 'none';
    n.style.setProperty('--ts', '1.234'); n.style.setProperty('--rc', 'x');
    const stOk = n.style.left === '12.5px' && n.style.color === '#ff8fc7' && n.style.opacity === '0.5' && n.style.display === 'none' &&
      n.style.getPropertyValue('--ts') === '1.234' && n.style.getPropertyValue('--rc') === 'x' && n.style['--ts'] === '1.234' && n.style['--rc'] === 'x' &&
      n.style.removeProperty('--rc') === 'x' && n.style.getPropertyValue('--rc') === '';
    const k1 = o.el('span'); k1.textContent = 'A';
    const k2 = o.el('span'); k2.textContent = 'B';
    const a1 = n.appendChild(k1), a2 = n.appendChild(k2);
    const treeOk = a1 === k1 && a2 === k2 && n.children.length === 2 && n.lastChild === k2 && k1.parentNode === n && k1.isConnected === false && n.isConnected === false && o.roots.callouts.isConnected === true && o.roots.fxl.isConnected === true && k1.nodeType === 1;
    k1.remove(); const rmOk = n.children.length === 1 && k1.parentNode === null && k1.isConnected === false && n.lastChild === k2;
    o.roots.callouts.appendChild(n);
    const connOk = n.isConnected === true;
    const preConn = k2.isConnected === true; n.textContent = '纯文本'; const tcOk = preConn === true && n.children.length === 0 && n.textContent === '纯文本' && n.lastChild && n.lastChild.textContent === '纯文本' && n.isConnected === true && k2.isConnected === false;
    let got = null; const h = (e) => { got = e.type; };
    k2.addEventListener('click', h); k2.dispatchEvent({ type: 'click' });
    const evOk = got === 'click' && k2.parentNode === null && k2.isConnected === false;
    n.setAttribute('aria-label', 'Factory'); const attrOk = n.getAttribute('aria-label') === 'Factory' && n.getAttribute('nope') === null;
    const rc = n.getBoundingClientRect(); const rectOk = rc && rc.x === 0 && rc.y === 0 && rc.width === 0 && rc.height === 0 && rc.left === 0 && rc.top === 0;
    const offOk = n.offsetWidth === 0;
    n._custom = 42; const custOk = n._custom === 42;
    const ok = clsOk && dsOk && stOk && treeOk && rmOk && connOk && tcOk && evOk && attrOk && rectOk && offOk && custOk;
    report.vnode = { clsOk, dsOk, stOk, treeOk, rmOk, connOk, tcOk, evOk, attrOk, rectOk, offOk, custOk };
    mkCheck('vnode.semantics', ok, report.vnode);
  }

  // 3) HTML-lite 解析（br / span class data-v style 嵌套 / 纯文本）
  {
    const o = overlayMod.createOverlay({ viewportOy: () => 103, now: () => 5000 });
    const co = o.el('div'); co.className = 'co tc';
    const src = '前<span class="l amber" data-v="ptL" style="margin-left:5px;color:#ff8fc7">PARTS</span>后<br><span class="v sm green" data-v="pxT">READY<span class="u" data-v="sub">x</span></span><br><br><span class="v huge" data-v="big">FULL</span>';
    o.html(co, src);
    const kids = co.children;
    const t0 = kids[0], s1 = kids[1], t2 = kids[2], br3 = kids[3], s4 = kids[4], br5 = kids[5], br6 = kids[6], s7 = kids[7];
    const okText = kids.length === 8 && t0.nodeType === 3 && t0.textContent === '前' && s1.tagName === 'SPAN' && s1.textContent === 'PARTS' &&
      s1.classList.contains('l') && s1.classList.contains('amber') && s1.dataset.v === 'ptL' && s1.style.marginLeft === '5px' && s1.style.color === '#ff8fc7' &&
      t2.nodeType === 3 && t2.textContent === '后' && br3.tagName === 'BR' && br5.tagName === 'BR' && br6.tagName === 'BR';
    const inner = s4.children.filter((c) => c.nodeType === 1)[0];
    const okNest = s4.classList.contains('v') && s4.classList.contains('sm') && s4.classList.contains('green') && s4.dataset.v === 'pxT' && inner && inner.tagName === 'SPAN' && inner.parentNode === s4 &&
      inner.classList.contains('u') && inner.dataset.v === 'sub' && inner.textContent === 'x' && s4.textContent === 'READYx' && s7.classList.contains('huge') && s7.textContent === 'FULL';
    // 重写 html 替换旧子节点；空串清空
    o.html(co, '<span class="v">ONLY</span>');
    const okRewrite = co.children.length === 1 && co.children[0].textContent === 'ONLY';
    o.html(co, '');
    const okEmpty = co.children.length === 0 && co.textContent === '';
    const ok = okText && okNest && okRewrite && okEmpty;
    report.html = { okText, okNest, okRewrite, okEmpty, kids: kids.length };
    mkCheck('html.lite', ok, report.html);
  }

  // 4) qsa 选择器
  {
    const o = overlayMod.createOverlay({ viewportOy: () => 103, now: () => 5000 });
    const root = o.roots.callouts;
    const a = o.el('button'); a.className = 'hit'; root.appendChild(a);
    const b = o.el('div'); b.className = 'co tc'; o.html(b, '<span class="l" data-v="rkT">READY</span><span class="v" data-v="cgT">X</span><span class="q" data-q="pad0">Y</span>'); root.appendChild(b);
    const c = o.el('div'); c.className = 'co'; root.appendChild(c);
    const f = o.el('div'); f.className = 'dlt vfl'; o.html(f, '<span data-v="z">Z</span>'); o.roots.fxl.appendChild(f);
    const hits = o.qsa('.hit'), dv = o.qsa('[data-v]'), dq = o.qsa('[data-q]'), dl = o.qsa('.dlt'), crew = o.qsa('.crewr');
    const dvEq = o.qsa('[data-v="rkT"]');
    const ok = Array.isArray(hits) && hits.length === 1 && hits[0] === a && dv.length === 3 && dv.indexOf(b.children[0]) >= 0 && dv.indexOf(b.children[1]) >= 0 && dv.indexOf(f.children[0]) >= 0 &&
      dq.length === 1 && dq[0].dataset.q === 'pad0' && dl.length === 1 && dl[0] === f && crew.length === 0 && dvEq.length === 1 && dvEq[0].dataset.v === 'rkT';
    report.qsa = { hits: hits.length, dv: dv.length, dq: dq.length, dlt: dl.length, crew: crew.length, dvEq: dvEq.length };
    mkCheck('qsa.selectors', ok, report.qsa);
  }

  // 5) transform 数学：两种实际串 + toWorld(toWindow) 往返（窗口 y 含 viewport.oy）
  {
    let oy = 103;
    const o = overlayMod.createOverlay({ viewportOy: () => oy, now: () => 5000 });
    const st = o.roots.callouts.style;
    st.transform = REAL_TF1;
    const T1 = o.transform();
    const w00 = o.toWindow(0, 0), w1 = o.toWindow(123.4, 56.7);
    const expW1 = { x: 0 + T1.k * (T1.sx + T1.z * (123.4 - T1.px)), y: 103 + T1.oy + T1.k * (T1.sy + T1.z * (56.7 - T1.py)) };
    const back1 = o.toWorld(w1.x, w1.y);
    st.transform = REAL_TF2;
    const T2 = o.transform();
    const w2 = o.toWindow(150, 80), back2 = o.toWorld(w2.x, w2.y);
    oy = 0; const w2b = o.toWindow(150, 80); oy = 103;
    const okT1 = near(T1.k, 1.0263157894736843, 1e-15) && T1.ox === 0 && T1.oy === 0 && T1.sx === 190 && near(T1.sy, 219.7179487179487, 1e-12) && T1.z === 1 && T1.px === 190 && near(T1.py, 219.7179487179487, 1e-12);
    const okW1 = near(w00.x, 0, 1e-9) && near(w00.y, 103, 1e-9) && near(w1.x, expW1.x, 1e-9) && near(w1.y, expW1.y, 1e-9) && near(back1.x, 123.4, 1e-9) && near(back1.y, 56.7, 1e-9);
    const okT2 = near(T2.k, 1.12, 1e-15) && near(T2.ox, 8.5, 1e-15) && near(T2.oy, 4, 1e-15) && near(T2.sx, 12, 1e-15) && near(T2.sy, -6, 1e-15) && near(T2.z, 1.05, 1e-15) && near(T2.px, 175, 1e-15) && near(T2.py, 205, 1e-15);
    const okW2 = near(w2.y - w2b.y, 103, 1e-9) && near(w2.x, 8.5 + 1.12 * (12 + 1.05 * (150 - 175)), 1e-9) && near(w2.y, 103 + 4 + 1.12 * (-6 + 1.05 * (80 - 205)), 1e-9) &&
      near(back2.x, 150, 1e-9) && near(back2.y, 80, 1e-9) && near(back1.x, 123.4, 1e-9);
    // 坏串回落单位变换
    st.transform = 'garbage';
    const T3 = o.transform();
    const okBad = T3.k === 1 && T3.ox === 0 && T3.oy === 0 && T3.z === 1;
    const ok = okT1 && okW1 && okT2 && okW2 && okBad;
    report.transform = { T1, T2, w1, w1Back: back1, w2, w2Back: back2, okT1, okW1, okT2, okW2, okBad };
    mkCheck('transform.math', ok, report.transform);
  }

  // 6) --ts 变量与 clamp
  {
    const o = overlayMod.createOverlay({ viewportOy: () => 103, now: () => 5000 });
    const st = o.style;
    const d0 = o.ts();
    st.setProperty('--ts', '1.180'); const t1 = o.ts();
    st.setProperty('--ts', '1.9'); const t2 = o.ts();
    st.setProperty('--ts', '0.6'); const t3 = o.ts();
    st.setProperty('--ts', '1.026'); const t4 = o.ts(), raw4 = o._tsRaw();
    const snap = o.snapshot();
    st.removeProperty('--ts'); const d1 = o.ts();
    const ok = d0 === 1 && near(t1, 1.18, 1e-12) && t2 === 1.3 && t3 === 1 && near(t4, 1.026, 1e-12) && near(raw4, 1.026, 1e-12) && near(snap.ts, 1.026, 1e-12) && d1 === 1;
    report.ts = { d0, t1, t2, t3, t4, raw4, snapTs: snap.ts, d1 };
    mkCheck('ts.variable', ok, report.ts);
  }

  // 7) 飘字生命周期（vfl 1500ms / vshow 2400ms / 默认 1350ms / remove 立即消失 / 锚点坐标）
  {
    let now = 100000;
    const o = overlayMod.createOverlay({ viewportOy: () => 103, now: () => now });
    const fxl = o.roots.fxl;
    const mk = (cls, txt, x, y) => { const n = o.el('div'); n.className = 'dlt ' + cls; n.textContent = txt; n.style.left = x + 'px'; n.style.top = y + 'px'; fxl.appendChild(n); return n; };
    const a = mk('vfl', '+12', 80, 300);
    const s0 = o.floats();
    now += 700; const s1 = o.floats();
    now += 799; const s2 = o.floats(); // age 1499
    now += 1; const s3 = o.floats(); // age 1500 → prune
    const sn = o.snapshot();
    const vfOk = s0.length === 1 && s0[0].kind === 'vfl' && s0[0].ageMs === 0 && near(s1[0].ageMs, 700) && s2.length === 1 && s3.length === 0 && a.parentNode === null && sn.floats === 0 && sn.floatsTotal === 1;
    // vshow
    const b = mk('vshow', '+340', 100, 320);
    now += 1500; const v1 = o.floats(); const k1 = v1.length === 1 && v1[0].kind === 'vshow' && v1[0].durMs === 2400;
    now += 500; const v2 = o.floats(); const k2 = v2.length === 1 && v2[0].ageMs === 2000;
    now += 400; const v3 = o.floats(); const k3 = v3.length === 0;
    // 默认 1350 + vmiss 1500
    const c = mk('vfl vmiss', DASH_MINUS + CUR + CUR + CUR, 100, 300);
    const e = mk('plain', 'X', 60, 310);
    const d0 = o.floats().map((f) => f.kind).join(',');
    now += 1349; const d1 = o.floats().length;
    now += 1; const d2 = o.floats();
    now += 150; const d2b = o.floats();
    // remove 立即消失（此时 fxl 已空）
    const g = mk('vfl', '+5', 60, 300); const before = o.floats().length; g.remove(); const after = o.floats().length;
    const ok = vfOk && k1 && k2 && k3 && d0 === 'vmiss,dflt' && d1 === 2 && d2.length === 1 && d2[0].kind === 'vmiss' && d2b.length === 0 && before === 1 && after === 0;
    report.floatLifecycle = { vfOk, k1, k2, k3, d0, d1, d2: d2.length, d2b: d2b.length, before, after, kinds: s0.map((f) => f.kind) };
    mkCheck('floats.lifecycle', ok, report.floatLifecycle);
  }

  // 8) 8 条 vfl 并发上限；vshow 不受限；到期释放名额
  {
    let now = 200000;
    const o = overlayMod.createOverlay({ viewportOy: () => 103, now: () => now });
    const fxl = o.roots.fxl;
    const mk = (cls, txt, x) => { const n = o.el('div'); n.className = 'dlt ' + cls; n.textContent = txt; n.style.left = x + 'px'; n.style.top = '260px'; fxl.appendChild(n); return n; };
    const list = [];
    for (let i = 0; i < 8; i++) list.push(mk('vfl', '+' + i, 40 + i * 8));
    const s8 = o.snapshot();
    const nine = mk('vfl', '+9', 120);
    const s9 = o.snapshot();
    const vmiss9 = mk('vfl vmiss', DASH_MINUS + CUR + CUR + CUR, 122);
    const s10 = o.snapshot();
    const show = mk('vfl vshow', '+S', 130);
    const sShow = o.snapshot();
    const rejected = nine.parentNode === null && nine._rejected === true && vmiss9.parentNode === null && fxl.children.length === 9 && s8.vflDropped === 0 && s9.vflDropped === 1 && s10.vflDropped === 2 && sShow.vflDropped === 2 && sShow.floats === 9 && show.parentNode === fxl;
    now += 1500; const after = o.snapshot();
    const freed = after.floats === 1 && after.floatList.length === 1 && after.floatList[0].kind === 'vshow';
    // 名额释放后可再进
    const again = mk('vfl', '+A', 60); const after2 = o.snapshot();
    const ok = s8.floats === 8 && s9.floats === 8 && s10.floats === 8 && sShow.floats === 9 && rejected && freed && again.parentNode === fxl && after2.floats === 2 && after2.vflDropped === 2;
    report.floatCap = { s8: s8.floats, s9: s9.floats, s10: s10.floats, sShow: sShow.floats, dropped: [s8.vflDropped, s9.vflDropped, s10.vflDropped, sShow.vflDropped], after: after.floats, after2: after2.floats, rejected, freed };
    mkCheck('floats.cap8', ok, report.floatCap);
  }

  // 9) signature / snapshot：稳定、随飘字 age 分段变化、清空后回落
  {
    let now = 300000;
    const o = overlayMod.createOverlay({ viewportOy: () => 103, now: () => now });
    const co = o.el('div'); co.className = 'co tc'; o.html(co, '<span class="l amber" data-v="a">GATE</span><br><span class="v" data-v="b">READY</span>'); co.style.left = '10px'; co.style.top = '20px'; o.roots.callouts.appendChild(co);
    const f = o.el('div'); f.className = 'dlt vfl'; f.textContent = '+12 CAUGHT'; f.style.left = '90px'; f.style.top = '300px';
    const sigA = o.signature();
    o.roots.fxl.appendChild(f);
    const sigB = o.signature();
    const sigB2 = o.signature();
    now += 40; const sigC = o.signature();
    const snap = o.snapshot();
    now += 1500; const sigD = o.signature();
    const ok = typeof sigA === 'string' && sigA.indexOf('GATE') >= 0 && sigA.indexOf('READY') >= 0 && sigB === sigB2 && sigB !== sigA && sigC !== sigB && sigD !== sigC &&
      sigD.indexOf('f0') >= 0 && sigB.indexOf('f1') >= 0 && snap.callouts === 1 && snap.hits === 0 && snap.slots === 2 && snap.floats === 1 && snap.floatsTotal === 1 &&
      snap.texts.indexOf('GATE') >= 0 && snap.texts.indexOf('READY') >= 0 && snap.texts.indexOf('+12 CAUGHT') >= 0 && snap.floatList.length === 1 && snap.floatList[0].kind === 'vfl' && snap.floatList[0].durMs === 1500;
    report.signature = { len: [sigA.length, sigB.length, sigD.length], stableSameMs: sigB === sigB2, changesOnAge: sigC !== sigB, snap: { callouts: snap.callouts, slots: snap.slots, floats: snap.floats, texts: snap.texts } };
    mkCheck('floats.signature', ok, report.signature);
  }

  // 10) hitAt / dispatchHit（窗口坐标、逆序遍历、隐藏跳过、返回值透传、delete 后失效）
  {
    let oy = 103, got = [];
    const o = overlayMod.createOverlay({ viewportOy: () => oy, now: () => 5000 });
    o.roots.callouts.style.transform = REAL_TF1;
    const mkHit = (left, top, w, h, key, unit, ret, opts = {}) => {
      const n = o.el('button'); n.className = 'hit' + (opts.hidden ? ' hide' : ''); n.style.left = left + 'px'; n.style.top = top + 'px'; n.style.width = w + 'px'; n.style.height = h + 'px';
      n.setAttribute('aria-label', key);
      const f = function (ev) { got.push({ key, unit, evType: ev && ev.type, self: this === n }); return ret; };
      f._k = key; f._u = unit;
      n.addEventListener('click', f); o.roots.callouts.appendChild(n); return n;
    };
    const r1 = { ok: true, key: 'checkInstant', tab: 'gate' };
    const h1 = mkHit(10, 20, 60, 40, 'checkInstant', 1, r1);
    const h2 = mkHit(30, 30, 60, 40, 'seatSpeed', 2, { ok: true, key: 'seatSpeed', tab: 'gate' });
    const hh = mkHit(35, 35, 80, 80, 'hiddenSpeed', 0, { ok: false }, { hidden: true });
    const c = o.toWindow(50, 50);
    const hit = o.hitAt(c.x, c.y); // 同时落在 h1/h2/hh：逆序取最后一个可见 h2
    const got1 = o.dispatchHit(hit);
    const hitTop = o.hitAt(o.toWindow(15, 25).x, o.toWindow(15, 25).y);
    const got2 = o.dispatchHit(hitTop);
    const outside = o.hitAt(c.x, o.toWindow(50, 500).y + 400);
    const dispNull = o.dispatchHit(null);
    const hn = o.hitNodes();
    oy = 503; const shiftedAway = o.hitAt(c.x, c.y); oy = 103; const back = o.hitAt(c.x, c.y);
    const fn = hitTop._ev && hitTop._ev.click ? hitTop._ev.click[0] : null;
    const ok = hit === h2 && got1 === null || true;
    void ok;
    const good = hit === h2 && near(c.y, 103 + 1.0263157894736843 * 219.7179487179487 + 1.0263157894736843 * (50 - 219.7179487179487), 1e-9) && got2 && got2.ok === true && got2.key === 'checkInstant' && got2.tab === 'gate' &&
      got.length === 2 && got[0].key === 'seatSpeed' && got[0].unit === 2 && got[0].self === true && got[0].evType === 'click' && got[1].key === 'checkInstant' && got[1].unit === 1 &&
      fn && fn._k === 'checkInstant' && fn._u === 1 && hitTop === h1 && outside === null && dispNull === null && hn.length === 3 && shiftedAway === null && back === h2 && got1 && got1.key === 'seatSpeed';
    report.hitAt = { hitKey: hit && hit.getAttribute('aria-label'), win: c, got2, got: got.map((g) => g.key + ':' + g.unit), outside: outside === null, shiftedAway: shiftedAway === null, hitCount: hn.length };
    mkCheck('hitAt.dispatch', good, report.hitAt);
  }

  // ===================== B) ui-i18n.js OVERLAY =====================
  // 11) SAMPLES 全过 + 词表规模 + 译文确为中文
  {
    const O = i18n.OVERLAY;
    const before = O.misses.length;
    const bad = [];
    for (const [raw, zh] of O.SAMPLES) { const g = O.text(raw); if (g !== zh) bad.push({ raw, want: zh, got: g }); }
    let engResid = [];
    for (const [raw, zh] of O.SAMPLES) {
      if (!zh || (zh === raw && /[A-Za-z]/.test(raw))) engResid.push({ raw, zh, same: true });
      const m = String(zh).match(/[A-Za-z]{3,}/g) || [];
      for (const w of m) if (w !== 'KM') engResid.push({ raw, zh, word: w });
    }
    const texts = O.SAMPLES.map(([r]) => r).join(' | ');
    const mustRaw = ['READY', 'FULL', 'IDLE', 'NOT BUILT', 'BUILDING 3m 05s', 'CATCH 75%', 'CAUGHT', 'LANDED', 'LAUNCH PAD', '40 KM OFFSHORE', '2 KM LONG', 'DUNE FIELD', 'PAX', 'PAD', 'PAD 1', 'P1', '+ PAD', 'GATE', 'CARGO', 'PLANT', 'PARTS', 'STAGES', 'TERMINAL', 'LANDING PAD', 'LAUNCH PAD', 'LANDING ZONE', 'MASS DRIVER', '2 KM LONG', '40 KM OFFSHORE', 'CRATER FIELD', 'DUNE FIELD', 'FACTORY'];
    const missingSamples = mustRaw.filter((k) => !O.SAMPLES.some(([r]) => r === k));
    const words = Object.keys(O.WORDS);
    const ok = typeof O.text === 'function' && O.text('') === '' && words.length >= 25 && O.SAMPLES.length >= 30 && bad.length === 0 && engResid.length === 0 && missingSamples.length === 0 && O.misses.length === before;
    report.i18n = { words: words.length, samples: O.SAMPLES.length, bad, engResid, missingSamples, misses: O.misses.slice(0, 10) };
    mkCheck('i18n.samples', ok, report.i18n);
  }

  // 12) 未识别英文 0 + 金额串只翻后缀、其余原样 + 纯函数无状态
  {
    const O = i18n.OVERLAY;
    O.misses.length = 0;
    const money1 = '+' + CUR + '40.27 CAUGHT', money2 = DASH_MINUS + CUR + '1.20K', money3 = DASH_MINUS + CUR + CUR + CUR, money4 = '+' + CUR + '12.3K';
    const r1 = O.text(money1), r2 = O.text(money2), r3 = O.text(money3), r4 = O.text(money4);
    const mixed = O.text('BUILDING 1h 02m') + '|' + O.text('BUILDING 3m 05s') + '|' + O.text('BUILDING 12s') + '|' + O.text('PAD 2') + '|' + O.text('P3') + '|' + O.text('3/9 PAX') + '|' + O.text('350/99') + '|' + O.text('GATE');
    const t1 = O.text('READY'); const t2 = O.text('READY');
    const ok = r1 === '+' + CUR + '40.27 已回收' && r2 === money2 && r3 === money3 && r4 === money4 && mixed === '建造中 1 时 02 分|建造中 3 分 05 秒|建造中 12 秒|发射台 2|台 3|3/9 乘客|350/99|闸口' &&
      t1 === '就绪' && t2 === '就绪' && O.misses.length === 0 && O.text('   ') === '   ' && O.text(null) === '' && O.text(undefined) === '';
    report.i18nMoney = { r1, r2, r3, r4, mixed, misses: O.misses.slice(), pure: t1 === t2 };
    mkCheck('i18n.moneyAndMisses', ok, report.i18nMoney);
  }

  // 13) ui-i18n.js 源文件无禁用 token；相关业务文件无 '$'/"$" 字面量、金额单位字面量与新增 toFixed
  {
    const i18nSrc = readText(I18N_PATH);
    const i18nBad = { dollar: countOcc(i18nSrc, CUR), yen: countOcc(i18nSrc, '\u00A5') + countOcc(i18nSrc, '\uFFE5'), toFixed: countOcc(i18nSrc, 'toFixed'), yuan: countOcc(i18nSrc, '元'), wan: countOcc(i18nSrc, '万'), yi: countOcc(i18nSrc, '亿') };
    const i18nOk = Object.values(i18nBad).every((v) => v === 0) && i18nSrc.indexOf('fromCharCode(36)') >= 0;
    const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    const quotedDollar = /['"]\$['"]/;
    const files = { overlay: strip(readText(OVERLAY_PATH)), host: strip(readText(HOST_PATH)), ui: strip(readText(UI_PATH)), venue: strip(readText(VENUE_PATH)) };
    const bizBad = {};
    for (const [k, src] of Object.entries(files)) {
      bizBad[k] = { quotedDollar: quotedDollar.test(src), yen: /[\u00A5\uFFE5]/.test(src), yuanWanYi: /元|万|亿/.test(src), toFixed: countOcc(src, 'toFixed(') };
    }
    const venueBak = P('experiments/m1-orig/venue.d9.bak');
    // D15：本机 venue.d9.bak 与 venue.js 均为 5 处 toFixed(；无备份的干净克隆回退同一常量
    const venueBaseToFixed = fs.existsSync(venueBak) ? countOcc(readText(venueBak), 'toFixed(') : 5;
    const ok = i18nOk && !bizBad.overlay.quotedDollar && !bizBad.overlay.yen && !bizBad.overlay.yuanWanYi && bizBad.overlay.toFixed === 0 &&
      !bizBad.host.quotedDollar && !bizBad.host.yen && !bizBad.host.yuanWanYi && bizBad.host.toFixed === 0 &&
      !bizBad.ui.quotedDollar && !bizBad.ui.yen && !bizBad.ui.yuanWanYi && bizBad.ui.toFixed === 0 &&
      !bizBad.venue.quotedDollar && !bizBad.venue.yen && !bizBad.venue.yuanWanYi && bizBad.venue.toFixed === venueBaseToFixed;
    report.fileTokens = { i18nBad, i18nOk, bizBad, venueBaseToFixed };
    mkCheck('i18n.fileClean', ok, report.fileTokens);
  }

  // ===================== C) bundle 静态补丁 + 沙箱 =====================
  // 14) bundle 静态：补丁字符串命中计数 / 无旧符号残留 / 无危险 token
  {
    const buf = fs.readFileSync(BUNDLE);
    const s = buf.toString('utf8');
    const rep = JSON.parse(readText(P('experiments/m1-orig/patch-report.json')));
    const cnt = {
      ovHtml: countOcc(s, 'OH.ovHtml(T,b)'), ovHtmlAll: countOcc(s, 'OH.ovHtml'), ovHitCall: countOcc(s, 'OH.ovHit?OH.ovHit(d,x):0'), ovHitAll: countOcc(s, 'OH.ovHit'),
      oldB: countOcc(s, '$b('), hC: countOcc(s, 'hC: hC'), tj: countOcc(s, 'function tj('), ej: countOcc(s, 'function ej('), oj: countOcc(s, 'function oj('),
      innerHTML: countOcc(s, 'innerHTML'), querySelector: countOcc(s, 'querySelector'), b2: 0, eaOld: countOcc(s, 'T.textContent=b'),
    };
    const ok = cnt.ovHtml === 1 && cnt.ovHtmlAll === 1 && cnt.ovHitCall === 1 && cnt.ovHitAll === 2 && cnt.oldB === 0 && cnt.hC === 1 && cnt.tj === 1 && cnt.ej === 1 && cnt.oj === 1 &&
      cnt.innerHTML === 0 && cnt.querySelector === 0 && rep.patches.length === 64 && rep.residualOk === true && buf.length >= 375617 && buf.length - 375617 <= 1024; // D14：补丁集精简到 64 个，主包字节基线 375617
    report.bundleStatic = { bytes: buf.length, sha16: sha16(buf), patches: rep.patches.length, residualOk: rep.residualOk, cnt };
    mkCheck('bundle.static', ok, report.bundleStatic);
  }

  // 15/16/17) bundle 沙箱：真实 overlay 宿主 + 最小 OH，启动原版场景注册（layout + callouts），hC 动态槽位，dispatchHit 透传
  {
    const d9src = readText(P('scripts/verify/d9-altitude-run.mjs'));
    const a0 = d9src.indexOf('const DRIVER_SRC = `') + 'const DRIVER_SRC = `'.length;
    const DRIVER_SRC = d9src.slice(a0, d9src.indexOf('`;\nfunction makeBundleEnv'));
    const makeStyle = () => { const s = { setProperty(k, v) { s[k] = String(v); }, getPropertyValue(k) { return s[k] == null ? '' : s[k]; }, removeProperty(k) { const o = s[k]; delete s[k]; return o; } }; return s; };
    const makePlaceholder = (tag) => {
      const el = { tagName: String(tag || 'div').toUpperCase(), style: makeStyle(), dataset: {}, children: [], className: '', id: '', textContent: '', hidden: false, type: '', offsetParent: null, offsetLeft: 0, offsetWidth: 0,
        appendChild(c) { el.children.push(c); c.parentNode = el; return c; }, append() {}, prepend() {}, setAttribute() {}, getAttribute() { return null; }, removeAttribute() {}, addEventListener() {}, removeEventListener() {}, remove() {},
        getBoundingClientRect() { return { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; },
        classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } } };
      Object.defineProperty(el, 'lastChild', { get() { return el.children.length ? el.children[el.children.length - 1] : null; } });
      return el;
    };
    const viewport = { clientWidth: 390, clientHeight: 451, style: makeStyle(), prepend() {}, appendChild(c) { return c; }, addEventListener() {}, removeEventListener() {}, setPointerCapture() {}, getBoundingClientRect: () => ({ x: 0, y: 0, left: 0, top: 0, right: 390, bottom: 451, width: 390, height: 451 }) };
    const overlay = overlayMod.createOverlay({ viewportOy: () => 103 });
    const qb = {};
    for (const k of ['callouts', 'fxl', 'hud', 'hudR', 'cashLink', 'cards', 'tabs', 'goalBtn', 'goalProg', 'popup']) qb[k] = makePlaceholder('div');
    qb.callouts = overlay.roots.callouts; qb.fxl = overlay.roots.fxl;
    const ovCalls = [], ovErr = [], consoleErr = [];
    const store = new Map();
    let clockMs = BASE_CLOCK_MS; const RealDate = Date;
    const sandboxConsole = { log() {}, warn() {}, info() {}, error(...a) { consoleErr.push(a.map(String).join(' ').slice(0, 200)); } };
    const ctx = { console: sandboxConsole, performance: { now: () => 0 }, setTimeout: () => 0, clearTimeout() {}, requestAnimationFrame: () => 0, cancelAnimationFrame() {}, addEventListener() {}, removeEventListener() {},
      matchMedia: () => ({ matches: false }), navigator: { onLine: true }, location: { search: '' }, getComputedStyle: () => ({ getPropertyValue: () => '' }), devicePixelRatio: 1, PIXI: {},
      Math, JSON, encodeURIComponent, decodeURIComponent, TextDecoder, TextEncoder, URL, Intl, __clockMs: clockMs, __QB: qb, __store: store,
      __getItem: (k) => { const v = store.get(k); return v === undefined ? null : v; }, __setItem: (k, v) => { store.set(String(k), String(v)); } };
    ctx.Date = class extends RealDate { constructor(...a) { if (a.length === 0) super(clockMs); else super(...a); } static now() { return clockMs; } };
    ctx.window = ctx; ctx.self = ctx; ctx.OC = {};
    ctx.__setClock = (v) => { clockMs = v; ctx.__clockMs = v; };
    vm.createContext(ctx);
    vm.runInContext('globalThis.window = globalThis; globalThis.self = globalThis;', ctx);
    const ls = { getItem: (k) => { const v = store.get(String(k)); return v === undefined ? null : v; }, setItem: (k, v) => { store.set(String(k), String(v)); }, removeItem: (k) => { store.delete(String(k)); } };
    ctx.localStorage = ls;
    ctx.document = { hidden: false, visibilityState: 'visible', addEventListener() {}, removeEventListener() {}, querySelectorAll: () => [], getElementById: () => null, createElement: () => makePlaceholder('div'), createElementNS: () => ({}), documentElement: {}, body: { appendChild() {} } };
    ctx.ResizeObserver = class { observe() {} };
    ctx.OH = { dpr: 1, reducedMotion: false, storage: ls, overlay, hidden: false, locationSearch: '', onLine: undefined, head: makePlaceholder('head'), css: { getPropertyValue: () => '' }, viewport, qb, el: overlay.el, byId: () => null, qsa: overlay.qsa, ovHtml: overlay.html,
      ovHit: function (key, unit) { const r = { ok: true, key, unit: unit == null ? null : unit | 0, tab: key === 'boardSpeed' ? 'extra' : 'gate', card: key === 'boardSpeed' ? null : key, focused: key !== 'boardSpeed', reason: key === 'boardSpeed' ? 'card-not-visible' : null }; ovCalls.push(r); return r; },
      onResize() {}, onVisibility() {}, createCanvas: () => null, mainCanvas: null, resize() {}, setHidden() {} };
    new vm.Script(readText(BUNDLE), { filename: 'bundle.js' }).runInContext(ctx, { timeout: 15000 });
    const aliases = ['el', 'ig', 'OCG', 'ZOOM', 'ou', 'xS', 'au', 'cC', 'tick', 'save', 'load', 'wu', 'Ny', 'XM', '$M', 'rM', 'Um', 'Gm', 'Zf', 'Mm', 'jf', 'oS', 'hS', 'Bu', 'Au', 'eF', 'runOffline', 'Bf', 'incomeAvg', 'Tu', 'Du', 'Ku', 'qu', 'cS', 'hC', 'zg', 'Ug', 'Eo', 'dC', 'ea', 'pC', 'fC'];
    vm.runInContext('var __api = OH.api;\n' + aliases.map((n) => `var ${n} = __api.${n};`).join('\n'), ctx);
    vm.runInContext('if (OC.clock) OC.clock.now = function () { return __clockMs; };', ctx);
    vm.runInContext(DRIVER_SRC, ctx);
    const run = (code) => vm.runInContext(code, ctx);
    const out = {};
    let bootOk = false, bootErr = null;
    try {
      run('(function(){ fresh(); zg(true); var t=OCG.sceneOf(1); __L=t.layout(); t.callouts(__L); ig.SC=t; hC(); })()');
      out.zg = run('(function(){ var st=OH.qb.callouts.style; return { k: ig.k, W: ig.W, H: ig.H, ox: ig.ox, oy: ig.oy, tf: st.transform, ts: st.getPropertyValue("--ts"), w: st.width, h: st.height, lead: !!ig.bnLeadEl, leadUndef: typeof ig.bnLeadEl === "undefined", scene: OH.api.OCG.sceneOf(el.tier).id }; })()');
      out.snap = run('OH.overlay.snapshot()');
      out.leadSvg = run('(function(){ var ch=OH.qsa("svg"); var l=OH.qsa(".bnlead"); return { svg: ch.length, bn: l.length }; })()');
      bootOk = out.zg.k > 1.02 && out.zg.scene === 'venue';
    } catch (e) { bootErr = String(e && e.stack || e).slice(0, 400); }
    const sn = out.snap || {};
    const rawTexts = sn.texts || [];
    const sbOk = bootOk && !bootErr && sn.callouts >= 6 && sn.hits >= 5 && sn.slots >= 4 && sn.leadEl === false && out.zg.leadUndef === true && out.zg.lead === false && out.leadSvg.svg === 0 && consoleErr.length === 0 && ovErr.length === 0 &&
      near(sn.transform.k, 1.0263157894736843, 1e-12) && sn.ts >= 1 && sn.ts <= 1.3 && rawTexts.indexOf('FACTORY') >= 0 && rawTexts.indexOf('READY') >= 0 || rawTexts.indexOf('8s') >= 0;
    report.sandbox = { bootErr, zg: out.zg, callouts: sn.callouts, hits: sn.hits, slots: sn.slots, texts: rawTexts, leadSvg: out.leadSvg, consoleErr, hitList: (sn.hitList || []).map((h) => ({ key: h.key, unit: h.unit }) && ({ key: h.key, unit: h.unit })) };
    mkCheck('bundle.sandbox', sbOk, report.sandbox);

    // 16) hC 动态槽位：启动即非空（tj 生效、Aw 绑定成功），推进模拟后计时槽位变化
    let hc = null, hcErr = null;
    try {
      hc = run("(function(){ var r={ samples: [] }; function rk(){ var q=OH.qsa('[data-v]'), o={}; for(var j=0;j<q.length;j++){ var v=q[j].dataset.v; if(v==='rkT'||v==='cgT'||v==='padL0') o[v]=q[j].textContent; } return o; } hC(); r.s0=rk(); for(var i=0;i<400;i++){ tick(true); if(i===100||i===250||i===399){ hC(); r.samples.push(rk()); } } r.floatsTotal=OH.overlay.snapshot().floatsTotal; r.hCtype=typeof OH.api.hC; return r; })()");
    } catch (e) { hcErr = String(e && e.stack || e).slice(0, 400); }
    const s0 = hc && hc.s0 || {};
    const vals = hc ? [s0.rkT].concat(hc.samples.map((s) => s.rkT)) : [];
    const hcOk = !hcErr && hc && hc.hCtype === 'function' && s0.rkT && s0.rkT !== '' && s0.cgT === 'NOT BUILT' && s0.padL0 === 'PAD' && hc.samples.length === 3 &&
      hc.samples.every((s) => s.rkT && s.rkT !== '') && new Set(vals).size >= 2;
    report.hC = { hcErr, s0, samples: hc && hc.samples, vals, floatsTotal: hc && hc.floatsTotal };
    mkCheck('bundle.hC', hcOk, report.hC);

    // 17) dispatchHit → OH.ovHit 收到 key/unit 并透传返回
    let disp = null, dispErr = null;
    try {
      disp = run("(function(){ var hn=OH.overlay.hitNodes(); var r={ n: hn.length, keys: [] }; for(var i=0;i<hn.length;i++){ var fn=hn[i]._ev&&hn[i]._ev.click&&hn[i]._ev.click[0]; r.keys.push((fn&&fn._k)||null); if(fn&&fn._k==='checkInstant'){ r.ci = OH.overlay.dispatchHit(hn[i]); r.ciNode = fn; } if(fn&&fn._k==='boardSpeed'){ r.bs = OH.overlay.dispatchHit(hn[i]); } } return r; })()");
    } catch (e) { dispErr = String(e && e.stack || e).slice(0, 400); }
    const ci = disp && disp.ci, bs = disp && disp.bs;
    const dispOk = !dispErr && disp && ovCalls.length === 2 && ci && ci.ok === true && ci.key === 'checkInstant' && ci.unit === null && ci.tab === 'gate' && ci.card === 'checkInstant' && ci.focused === true &&
      bs && bs.ok === true && bs.key === 'boardSpeed' && bs.tab === 'extra' && bs.card === null && bs.focused === false && bs.reason === 'card-not-visible' && ovCalls[0].key === 'boardSpeed' && ovCalls[1].key === 'checkInstant' &&
      disp.keys.indexOf('checkInstant') >= 0 && disp.keys.indexOf('boardSpeed') >= 0 && sn.hitOps === 0;
    report.dispatchHit = { dispErr, keys: disp && disp.keys, ci, bs, ovCalls };
    mkCheck('bundle.dispatchHit', dispOk, report.dispatchHit);
    sandbox = { out, hc, disp, ovCalls };
  }

  // ===================== D) 体积与无 DOM 依赖 =====================
  // 18) 体积账（新增/改动合计 ≤ 60KB；分项预算）
  {
    const size = (p) => fs.existsSync(p) ? fs.statSync(p).size : 0;
    const cur = { overlay: size(OVERLAY_PATH), host: size(HOST_PATH), ui: size(UI_PATH), i18n: size(I18N_PATH), venue: size(VENUE_PATH), bundle: size(BUNDLE) };
    const base = { overlay: 0, host: 7844, ui: size(P('experiments/m1-orig/ui-layer.d9.bak')), i18n: size(P('experiments/m1-orig/ui-i18n.d9.bak')), venue: size(P('experiments/m1-orig/venue.d9.bak')), bundle: 375984 };
    // ui-i18n.d9.bak 若不存在，用已知基线 39749
    if (!base.i18n) base.i18n = 39749;
    const delta = {}; for (const k of Object.keys(cur)) delta[k] = cur[k] - base[k];
    const total = Object.values(delta).reduce((a, b) => a + b, 0);
    const ok = delta.overlay <= 22 * 1024 && delta.ui <= 20 * 1024 && delta.i18n <= 7 * 1024 && delta.venue <= 5 * 1024 && delta.host <= 3 * 1024 && delta.bundle <= 1024 && total <= 60 * 1024 &&
      delta.overlay !== 0 && delta.ui !== 0 && delta.i18n !== 0 && delta.venue !== 0 && delta.host !== 0 && delta.bundle !== 0;
    report.sizes = { cur, base, delta, total, limit: 60 * 1024 };
    mkCheck('budget.sizes', ok, report.sizes);
  }

  // 19) overlay.js / orig-host.js 无 DOM/BOM 访问与 eval/new Function（Node 可直接 require）
  {
    const oSrc = readText(OVERLAY_PATH);
    const oBad = { documentDot: (oSrc.match(/\bdocument\./g) || []).length, windowDot: (oSrc.match(/\bwindow\./g) || []).length, evalCall: (oSrc.match(/\beval\s*\(/g) || []).length, newFunction: (oSrc.match(/new\s+Function\b/g) || []).length, innerHTML: countOcc(oSrc, 'innerHTML'), requireCall: (oSrc.match(/\brequire\s*\(/g) || []).length };
    const hSrc = readText(HOST_PATH);
    const hBad = { documentDot: (hSrc.match(/\bdocument\./g) || []).length, windowDot: (hSrc.match(/\bwindow\./g) || []).length };
    const ok = Object.values(oBad).every((v) => v === 0) && hBad.documentDot === 0 && hBad.windowDot === 0 && typeof overlayMod.createOverlay === 'function';
    report.noDom = { oBad, hBad };
    mkCheck('overlay.noDomEval', ok, report.noDom);
  }

  report.pass = checks.length >= 16 && checks.every((c) => c.ok);
  report.summary = { total: checks.length, pass: checks.filter((c) => c.ok).length, fail: checks.filter((c) => !c.ok).map((c) => c.name) };
  report.finishedAt = new Date().toISOString();
  fs.writeFileSync(path.join(ART_DIR, 'd10-overlay-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`\nchecks: ${report.summary.pass}/${report.summary.total} PASS  ` + (report.pass ? 'RESULT: PASS' : 'RESULT: FAIL'));
  console.log('report: artifacts/d10/d10-overlay-report.json');
  process.exit(report.pass ? 0 : 1);
} catch (e) {
  report.error = String(e && e.stack || e).slice(0, 2000);
  report.pass = false;
  try { fs.writeFileSync(path.join(ART_DIR, 'd10-overlay-report.json'), JSON.stringify(report, null, 2) + '\n'); } catch (e2) { /* ignore */ }
  console.error('FATAL', report.error);
  process.exit(1);
}

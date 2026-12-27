#!/usr/bin/env node
// D9 星图与航程里程碑验证（Node vm，无浏览器）：
//   A) 纯逻辑模块 minigame/js/gameplay/altitude.js（配置取真实 bundle 运行时 cO：45 项太阳系 + proxima 30 / alpha 29）：
//      目录/新档/readyKm 阶梯/逐次提交/发宝石/emit/onChange/全达成/幂等/坏档归一化/旧档迁移/收入倍率/格式化/API 审计
//   B) bundle 补丁集成（bundle.js + 模块 + 原版 OC.rocketTech / sim / wu / Nu / Tu）：
//      cO.techMult/techPart 与 rocketTech 同口径、NU 未达成严格 ×1、达成后 ×incomeX、wu 保留并归一化 meta.alt、
//      sim 落地提交钩子、火箭解锁链（submit(420) → 红隼；submit(18e9) → 8 艘全解锁）、高站 tier2–5 现状只读探测
// 产出：artifacts/d9/d9-altitude-report.json
// 用法：node scripts/verify/d9-altitude-run.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BUNDLE = path.join(ROOT, 'minigame', 'js', 'orig', 'bundle.js');
const ALT_PATH = path.join(ROOT, 'minigame', 'js', 'gameplay', 'altitude.js');
const I18N_PATH = path.join(ROOT, 'minigame', 'js', 'stage', 'ui-i18n.js');
const ART_DIR = path.join(ROOT, 'artifacts', 'd9');
fs.mkdirSync(ART_DIR, { recursive: true });
const require = createRequire(import.meta.url);
const altMod = require(ALT_PATH);
const i18n = require(I18N_PATH);
const BASE_CLOCK_MS = 1766600000000;

const checks = [];
function mkCheck(name, ok, detail) {
  checks.push({ name, ok: !!ok, detail });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}` + (ok ? '' : '  ' + JSON.stringify(detail).slice(0, 900)));
  return !!ok;
}
const clone = (v) => JSON.parse(JSON.stringify(v));
const near = (a, b, eps = 1e-9) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= eps;
const r6 = (v) => Math.round(v * 1e6) / 1e6;

// ===================== bundle 沙箱（无 DOM/BOM 注入的类小游戏宿主） =====================
function makeStyle() { return { setProperty() {}, getPropertyValue() { return ''; }, removeProperty() { return ''; } }; }
function makePlaceholder(tag) {
  const el = {
    tagName: String(tag || 'div').toUpperCase(), style: makeStyle(), dataset: {}, children: [], lastChild: { textContent: '' },
    className: '', id: '', textContent: '', hidden: false, type: '', offsetParent: null, offsetLeft: 0, offsetWidth: 0, isConnected: false,
    appendChild(c) { el.children.push(c); return c; }, append() {}, prepend() {}, setAttribute() {}, getAttribute() { return null; },
    removeAttribute() {}, addEventListener() {}, removeEventListener() {}, remove() {},
    getBoundingClientRect() { return { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; },
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
  };
  return el;
}
function makeQb() {
  const qb = {};
  for (const k of ['callouts', 'fxl', 'hud', 'hudR', 'cashLink', 'cards', 'tabs', 'goalBtn', 'goalProg', 'popup']) qb[k] = makePlaceholder('div');
  return qb;
}
const DRIVER_SRC = `
function fresh() {
  el.meta = wu(null);
  au(1, null);
  const c0 = el.sim.cost(el.sim.venue ? 'checkSpeed' : 'cores', 0);
  el.sim.setCash(Math.ceil(c0 * 100) / 100);
  el.U = XM(oS);
  el.N = $M(null, 1);
  el.isNew = new Set();
  el.job = Bu();
  el.servedTotal = 0;
  el.lifeBase = 0;
  el.sel = 0;
  el.tab = 'gate';
  el.lastStep = 'start';
  el.unitGhost = -1;
  el.reach = false;
  el.reachAt = null;
  el.claim = null;
  el.ladder = Mm(0);
  el.prevRig = null;
  const sk = (ZOOM.stepKeys && ZOOM.stepKeys.start) || [];
  el.moments = [{ id: 'start', keys: sk.slice(), cards: hS.slice(), tip: jf(oS.steps[0]) }];
  ig.keyState = {};
  for (let i = 0; i < sk.length; i++) ig.keyState[sk[i]] = { p: 0 };
  return true;
}
`;
function makeBundleEnv(opts = {}) {
  const store = new Map(opts.store || []);
  let clockMs = BASE_CLOCK_MS;
  const RealDate = Date;
  const ctx = {
    console, performance: { now: () => 0 }, setTimeout: () => 0, clearTimeout() {},
    requestAnimationFrame: () => 0, cancelAnimationFrame() {}, addEventListener() {}, removeEventListener() {},
    matchMedia: () => ({ matches: false }), navigator: { onLine: true }, location: { search: '' },
    getComputedStyle: () => ({ getPropertyValue: () => '' }), devicePixelRatio: 1, PIXI: {},
    Math, JSON, encodeURIComponent, decodeURIComponent, TextDecoder, TextEncoder, URL, Intl,
    __clockMs: clockMs, __QB: makeQb(), __store: store,
    __getItem: (k) => { const v = store.get(k); return v === undefined ? null : v; },
    __setItem: (k, v) => { store.set(String(k), String(v)); },
  };
  ctx.Date = class extends RealDate {
    constructor(...a) { if (a.length === 0) super(clockMs); else super(...a); }
    static now() { return clockMs; }
  };
  ctx.window = ctx; ctx.self = ctx; ctx.OC = {};
  ctx.__setClock = (v) => { clockMs = v; ctx.__clockMs = v; };
  vm.createContext(ctx);
  vm.runInContext('globalThis.window = globalThis; globalThis.self = globalThis;', ctx);
  const ls = {
    getItem: (k) => { const v = store.get(String(k)); return v === undefined ? null : v; },
    setItem: (k, v) => { store.set(String(k), String(v)); },
    removeItem: (k) => { store.delete(String(k)); },
  };
  ctx.localStorage = ls;
  ctx.document = {
    hidden: false, visibilityState: 'visible', addEventListener() {}, removeEventListener() {},
    querySelectorAll: () => [], getElementById: () => null, createElement: () => makePlaceholder('div'),
    createElementNS: () => ({}), documentElement: {}, body: { appendChild() {} },
  };
  ctx.ResizeObserver = class { observe() {} };
  const viewport = {
    clientWidth: 390, clientHeight: 844, style: makeStyle(), prepend() {}, appendChild: (c) => c,
    addEventListener() {}, removeEventListener() {}, setPointerCapture() {},
    getBoundingClientRect: () => ({ x: 0, y: 0, left: 0, top: 0, right: 390, bottom: 844, width: 390, height: 844 }),
  };
  ctx.OH = {
    dpr: 1, reducedMotion: false, storage: ls, overlay: null, hidden: false,
    locationSearch: '', onLine: undefined, head: makePlaceholder('head'), css: { getPropertyValue: () => '' },
    viewport, qb: ctx.__QB, el: makePlaceholder, byId: () => null, qsa: () => [],
    onResize() {}, onVisibility() {}, createCanvas: () => null, mainCanvas: null, resize() {}, setHidden() {},
  };
  new vm.Script(fs.readFileSync(BUNDLE, 'utf8'), { filename: 'bundle.js' }).runInContext(ctx, { timeout: 15000 });
  if (!ctx.OH.api) throw new Error('bundle 未导出 OH.api');
  const aliases = ['el', 'ig', 'OCG', 'ZOOM', 'ou', 'xS', 'au', 'cC', 'tick', 'save', 'load', 'wu', 'Ny', 'XM', '$M', 'rM', 'Um', 'Gm', 'Zf', 'Mm', 'jf', 'oS', 'hS', 'Bu', 'Au', 'eF', 'runOffline', 'Bf', 'incomeAvg', 'Tu', 'Du', 'Ku', 'qu', 'cS'];
  vm.runInContext('var __api = OH.api;\n' + aliases.map((n) => `var ${n} = __api.${n};`).join('\n'), ctx);
  vm.runInContext('if (OC.clock) OC.clock.now = function () { return __clockMs; };', ctx);
  vm.runInContext(DRIVER_SRC, ctx);
  return { ctx, store, run(code) { return vm.runInContext(code, ctx); } };
}

const report = { id: 'd9-altitude-run', startedAt: new Date().toISOString(), checks: [] };
let env = null;
let CFG_RT = null;
try {
  env = makeBundleEnv();
  // 运行时配置：单一事实来源 = bundle 内 cO（config.js 静态 37 + systems.js push 8 = 45；sys.proxima 30 / alpha 29）
  const CFG = clone(env.run('({ milestones: OH.api.cO.milestones, sys: OH.api.cO.sys, incomePer: OH.api.cO.incomePer, start: OH.api.cO.start, jitter: OH.api.cO.jitter })'));
  CFG_RT = CFG;
  const SYS = CFG.sys || {};
  report.runtime = {
    milestones: CFG.milestones.length, sysKeys: Object.keys(SYS), proxima: SYS.proxima && SYS.proxima.milestones.length, alpha: SYS.alpha && SYS.alpha.milestones.length,
    first: CFG.milestones[0].id, last: CFG.milestones[CFG.milestones.length - 1].id, incomePer: CFG.incomePer, start: CFG.start,
  };

  function mkAlt(opt = {}) {
    const meta = opt.meta || { gems: 0 };
    const events = [], changes = [], gemCalls = [];
    const addGems = opt.addGems === undefined ? function (g, why) { meta.gems = Math.max(0, Math.floor(+meta.gems || 0)) + Math.floor(+g || 0); gemCalls.push([g, why]); return g; } : opt.addGems;
    const svc = altMod.create({
      getMeta: () => meta, getConfig: () => (opt.cfg !== undefined ? opt.cfg : CFG),
      now: () => (opt.now != null ? opt.now : BASE_CLOCK_MS), getNow: () => (opt.nowKm != null ? opt.nowKm : 0),
      addGems, emit: (ev, data) => events.push({ ev, data: data ? clone(data) : null }), onChange: (k, d) => changes.push({ k, d: d ? clone(d) : null }),
    });
    return { svc, meta, events, changes, gemCalls };
  }

  // ============ A) 纯模块 ============
  // 1) bundle 运行时配置与接线
  {
    const rt = env.run('(function () { var a = OH.api; var co = a.cO; var rt = OC.rocketTech; return { ms: co.milestones.length, sys: Object.keys(co.sys || {}).join(","), prox: co.sys.proxima.milestones.length, alpha: co.sys.alpha.milestones.length, first: co.milestones[0].id, last: co.milestones[co.milestones.length - 1].id, helioKm: co.milestones[co.milestones.length - 1].km, helioOpens: co.milestones[co.milestones.length - 1].opens, belt: co.milestones[37].id, jupiter: co.milestones[38].id, saturn: co.milestones[39].id, uranus: co.milestones[40].id, neptune: co.milestones[41].id, kuiper: co.milestones[42].id, shock: co.milestones[43].id, helio: co.milestones[44].id, tm: co.techMult(), tp: co.techPart(), rh: rt.height(), rhK: rt.height("kestrel"), moveUp: typeof a.moveUp, altType: typeof a.OCG.alt, coExported: !!co }; })()');
    report.runtime1 = rt;
    mkCheck('bundle.runtimeConfig', rt.ms === 45 && rt.sys === 'proxima,alpha' && rt.prox === 30 && rt.alpha === 29 && rt.first === 'strato' && rt.last === 'helio' && rt.helioKm === 18000000000 && !!rt.helioOpens &&
      rt.belt === 'belt' && rt.jupiter === 'jupiter' && rt.saturn === 'saturn' && rt.uranus === 'uranus' && rt.neptune === 'neptune' && rt.kuiper === 'kuiper' && rt.shock === 'shock' && rt.helio === 'helio' && rt.moveUp === 'function' && rt.coExported === true,
      rt);
    mkCheck('bundle.techWiring', rt.tm === 1 && rt.tp === 1 && rt.rh === 1 && rt.rhK === 13.75 && rt.altType === 'undefined', rt);
  }

  // 2) 目录与 find/nOf/listOf/reachedIn
  {
    const t = mkAlt();
    const svc = t.svc;
    const l = svc.list();
    const ids = l.map((m) => m.id).join(',');
    const fp = svc.find(l[0].id);
    const fm = svc.find('moon');
    const fmars = svc.find('mars');
    const fh = svc.find('helio');
    const prox = svc.listOf('proxima');
    const ff = svc.find(prox[0].id);
    const ok = l.length === 45 && svc.milestones.length === 45 && ids === CFG.milestones.map((m) => m.id).join(',') && svc.listOf('sol').length === 45 && prox.length === 30 && svc.listOf('alpha').length === 29 &&
      svc.sysNames().join(',') === 'proxima,alpha' && svc.sys() === 'sol' && fp && fp.sys === 'sol' && fp.i === 0 && fp.m.id === 'strato' &&
      fm && fm.sys === 'sol' && fm.i === 28 && fm.m.planet === 'moon' && fmars && fmars.i === 36 && fmars.m.km === 55000000 && fh && fh.i === 44 && fh.m.km === 18000000000 &&
      ff && ff.sys === 'proxima' && ff.i === 0 && svc.find('nope') == null && svc.nOf('sol') === 0 && svc.nOf('proxima') === 0 && svc.nOf('alpha') === 0 && svc.reachedIn('sol', 0) === false && svc.reachedIn('proxima', 0) === false &&
      Object.keys(svc.status().next).sort().join(',') === 'gems,id,inc,km,name,opens,planet';
    mkCheck('module.catalog', ok, { n: l.length, idsOk: ids === CFG.milestones.map((m) => m.id).join(','), sysNames: svc.sysNames(), nOfSol: svc.nOf('sol'), riSol: svc.reachedIn('sol'), sys: svc.sys(), fp: fp && fp.sys + ':' + fp.i, fmI: fm && fm.i, fmarsI: fmars && fmars.i, fmarsKm: fmars && fmars.m.km, fhI: fh && fh.i, ff: ff && ff.sys + ':' + ff.i, nope: svc.find('nope') == null, listSol: svc.listOf('sol').length, prox: prox.length, alpha: svc.listOf('alpha').length, nextKeys: Object.keys(svc.status().next).sort().join(','), msLen: svc.milestones.length });
  }

  // 3) 新档与状态口径：v3 {rec,n,at[45],sx:{proxima,alpha}}；incomeX 严格 1；readyKm 45
  {
    const t = mkAlt();
    const svc = t.svc;
    const st = svc.state();
    const norm = svc.normalizeRaw(null);
    const s0 = svc.status();
    const ok = st.v === 3 && st.rec === 0 && st.n === 0 && Array.isArray(st.at) && st.at.length === 45 && st.at.every((v) => v === 0) &&
      st.sx && Object.keys(st.sx).join(',') === 'proxima,alpha' && st.sx.proxima.n === 0 && st.sx.proxima.rec === 0 && st.sx.proxima.at.length === 30 && st.sx.alpha.n === 0 && st.sx.alpha.at.length === 29 &&
      norm.v === 3 && norm.rec === 0 && norm.n === 0 && norm.at.length === 45 &&
      s0.rec === 0 && s0.n === 0 && s0.total === 45 && s0.incomeX === 1 && s0.readyKm === 45 && s0.remainKm === 45 && s0.ready === false && s0.sys === 'sol' && s0.next.id === 'strato' &&
      svc.incomeX() === 1 && svc.rec() === 0 && svc.next().id === 'strato' && svc.now() === 0 && svc.planet('moon') === false && svc.reachedId('station') === false && svc.reachedId(null) === false && svc.reachedId('strato') === false &&
      svc.ready() === false && svc.tick() === false;
    mkCheck('module.newState', ok, { st: { v: st.v, rec: st.rec, n: st.n, atLen: st.at && st.at.length, sx: Object.keys(st.sx || {}) }, s0 });
  }

  // 4) readyKm 阶梯公式（prev*(km/prev)^0.9；首项 km*0.9；无下一项 Infinity）与 remainKm 取整
  {
    const mkWith = (n, rec) => { const meta = { gems: 0, alt: { v: 3, n, rec, at: [], sx: {} } }; return mkAlt({ meta }); };
    const t0 = mkAlt();
    const t9 = mkWith(9, 420);
    const t45 = mkWith(45, 18000000000);
    const t44 = mkWith(44, 13000000000);
    const r0 = t0.svc.readyKm();
    const r9 = t9.svc.readyKm();
    const exp9 = 420 * Math.pow(600 / 420, 0.9);
    const s9 = t9.svc.status();
    const s45 = t45.svc.status();
    const r44 = t44.svc.readyKm();
    const exp44 = 13000000000 * Math.pow(18000000000 / 13000000000, 0.9);
    const ok = r0 === 45 && near(r9, exp9, 1e-9) && exp9 > 578 && exp9 < 579 && s9.remainKm === Math.ceil(exp9 - 420) && s9.remainKm === 159 && s9.ready === false &&
      s9.readyKm === r9 && s45.readyKm === Infinity && s45.next === null && s45.remainKm === 0 && s45.ready === false && s45.incomeX > 1 &&
      near(r44, exp44, 1e-3) && t44.svc.remainKm() === Math.ceil(exp44 - 13000000000) && t44.svc.next().id === 'helio';
    mkCheck('module.readyKmLadder', ok, { r0, r9, exp9, remain9: s9.remainKm, r44, exp44, remain44: t44.svc.remainKm(), s45 });
  }

  // 5) 逐次提交：45 不够触发（达成看里程碑 km=50；readyKm 只表示可抵达阈值）；50 → 首项
  {
    const t = mkAlt();
    const r44 = t.svc.submit(44);
    const sA = t.svc.status();
    const r45 = t.svc.submit(45);
    const sB = t.svc.status();
    const r50 = clone(t.svc.submit(50));
    const sC = t.svc.status();
    const st = t.svc.state();
    let ok = Array.isArray(r44) && r44.length === 0 && sA.rec === 44 && sA.n === 0 && sA.incomeX === 1 && Math.abs(sA.readyKm - 45) < 1e-9 && sA.ready === false && sB.ready === false &&
      r45.length === 0 && sB.rec === 45 && sB.n === 0 && sB.incomeX === 1 && r50.join(',') === '0' && sC.rec === 50 && sC.n === 1 && near(sC.incomeX, 1.03, 1e-12) &&
      st.at[0] > 0 && st.at[1] === 0 && t.meta.gems === 3 && t.gemCalls.length === 1 && t.gemCalls[0][0] === 3 && t.events.length === 1 && t.events[0].ev === 'altitude' && t.events[0].data.milestone === 'strato' &&
      t.changes.length === 3 && t.changes[2].k === 'submit' && t.changes[2].d.gems === 3 && t.svc.lastSubmit().gems === 3;
    // ready()/tick() 读的是当前飞行高度 now（getNowKm）：44 不 ready，45 达阈值翻转一次并通知 'ready'
    const tr = mkAlt({ nowKm: 44 }); let rdyA = tr.svc.tick(); const tr2 = mkAlt({ nowKm: 45 }); let rdyB = tr2.svc.tick(); const rdyB2 = tr2.svc.tick(); const tr3 = mkAlt({ nowKm: 45, meta: { gems: 0, alt: { v: 3, n: 1, rec: 50, at: [], sx: {} } } }); const rdyC = tr3.svc.tick();
    const readyOk = rdyA === false && rdyB === true && rdyB2 === true && tr2.changes.filter((c) => c.k === 'ready').length === 1 && rdyC === false;
    ok = ok && readyOk;
    const p1 = { a: Array.isArray(r44) && r44.length === 0 && r45.length === 0 && r50.join(',') === '0', b: sA.rec === 44 && sA.n === 0 && sA.incomeX === 1 && Math.abs(sA.readyKm - 45) < 1e-9 && sA.ready === false && sB.ready === false && sB.n === 0, c: sC.rec === 50 && sC.n === 1 && near(sC.incomeX, 1.03, 1e-12), d: st.at[0] > 0 && st.at[1] === 0 && t.meta.gems === 3 && t.gemCalls.length === 1 && t.gemCalls[0][0] === 3, e: t.events.length === 1 && t.events[0].ev === 'altitude' && t.events[0].data.milestone === 'strato', f: t.changes.length === 3 && t.changes[2].k === 'submit' && t.changes[2].d.gems === 3 && t.svc.lastSubmit().gems === 3, readyOk, rdy: [rdyA, rdyB, rdyB2, rdyC, tr2.changes.filter((c) => c.k === 'ready').length] };
    mkCheck('module.submitFirst', ok, { p1, r44, r45, r50, sC, sA, sB, gems: t.meta.gems, ev: t.events.length, ch: t.changes, last: t.svc.lastSubmit() });
  }

  // 6) submit(420)：前 9 项、宝石 79、incomeX≈1.48、下一目标 POLAR ORBIT、readyKm≈578.98、还差 159
  {
    const t = mkAlt();
    const gained = clone(t.svc.submit(420));
    const s = t.svc.status();
    const st = t.svc.state();
    let ok = gained.join(',') === '0,1,2,3,4,5,6,7,8' && s.rec === 420 && s.n === 9 && s.total === 45 && near(s.incomeX, 1.48, 1e-9) && s.next && s.next.id === 'polar' && s.next.km === 600 &&
      near(s.readyKm, 420 * Math.pow(600 / 420, 0.9), 1e-9) && s.remainKm === 159 && s.ready === false && t.meta.gems === 79 &&
      t.gemCalls.map((g) => g[0]).join(',') === '3,4,5,10,7,8,14,10,18' && t.events.length === 9 && t.events[8].data.milestone === 'station' && t.events[8].data.km === 420 &&
      st.n === 9 && st.at.slice(0, 9).every((v) => v > 0) && st.at.slice(9).every((v) => v === 0) && t.svc.reachedIn('sol', 8) === true && t.svc.reachedIn('sol', 9) === false && t.svc.reachedId('station') === true && t.svc.reachedId('polar') === false &&
      t.changes.length === 1 && t.changes[0].d.n === 9 && t.changes[0].d.rec === 420 && near(t.changes[0].d.incomeX, 1.48, 1e-9) &&
      near(t.svc.incomeAdd(), 0.48, 1e-9) && near(t.svc.incomeAdd(3), CFG.milestones.slice(0, 3).reduce((a, m) => a + (+m.inc || 0), 0), 1e-9) && near(t.svc.incomeAdd(9), 0.48, 1e-9) && near(t.svc.incomeAdd(3, 'proxima'), CFG.sys.proxima.milestones.slice(0, 3).reduce((a, m) => a + (+m.inc || 0), 0), 1e-9);
    const p420 = { g: gained.join(',') === '0,1,2,3,4,5,6,7,8', rec: s.rec === 420, n: s.n === 9, ix: near(s.incomeX, 1.48, 1e-9), nx: !!(s.next && s.next.id === 'polar' && s.next.km === 600), rk: near(s.readyKm, 420 * Math.pow(600 / 420, 0.9), 1e-9), rem: s.remainKm === 159, gems: t.meta.gems === 79, gc: t.gemCalls.map((x) => x[0]).join(',') === '3,4,5,10,7,8,14,10,18', ev: t.events.length === 9 && t.events[8].data.milestone === 'station' && t.events[8].data.km === 420, ch: t.changes.length === 1 && t.changes[0].k === 'submit' && t.changes[0].d.n === 9 && t.changes[0].d.rec === 420 && near(t.changes[0].d.incomeX, 1.48, 1e-9), mix: near(t.svc.incomeAdd(), 0.48, 1e-9) && near(t.svc.incomeAdd(3), 0.09, 1e-9) && near(t.svc.incomeAdd(9), 0.48, 1e-9), reached: t.svc.reachedIn('sol', 8) === true && t.svc.reachedIn('sol', 9) === false && t.svc.reachedId('station') === true && t.svc.reachedId('polar') === false && t.svc.reachedIn('sol') === true && t.svc.planet('moon') === false };
    ok = ok && s.ready === false && s.total === 45 && s.sys === 'sol';
    mkCheck('module.submit420', ok, { p420, gained, s, gems: t.meta.gems, gemCalls: t.gemCalls.map((g) => g[0]), ev: t.events.length, inc3: t.svc.incomeAdd(3), sum3: CFG.milestones.slice(0, 3).reduce((a, m) => a + (+m.inc || 0), 0), ch: t.changes });
  }

  // 7) 无 addGems 通道时回落 el.meta.gems += gems；emit/onChange 抛错不阻断引擎；非法入参忽略
  {
    const t = mkAlt({ addGems: null });
    const g1 = clone(t.svc.submit(420));
    const gemsFb = t.meta.gems;
    const meta2 = { gems: 0 };
    const svc2 = altMod.create({ getMeta: () => meta2, getConfig: () => CFG, emit: () => { throw new Error('emit boom'); }, onChange: () => { throw new Error('cb boom'); } });
    let threw = false; let g2 = null;
    try { g2 = svc2.submit(50); } catch (e) { threw = true; }
    const sBad = t.svc.status();
    const rNeg = t.svc.submit(-5); const rNaN = t.svc.submit('abc'); const rZero = t.svc.submit(0);
    const ok = g1.length === 9 && gemsFb === 79 && !threw && g2 && g2.join(',') === '0' && meta2.gems === 3 && rNeg.length === 0 && rNaN.length === 0 && rZero.length === 0 && t.svc.rec() === 420 && sBad.n === 9;
    mkCheck('module.gemsFallback', ok, { g1Len: g1.length, gemsFb, threw, g2, gems2: meta2.gems });
  }

  // 8) 全达成 submit(18e9)：45 项全收、宝石=各项之和、incomeX=1+Σinc、下一项 null、readyKm Infinity、幂等
  {
    const t = mkAlt();
    const sumGems = CFG.milestones.reduce((a, m) => a + Math.floor(+m.gems || 0), 0);
    const sumInc = CFG.milestones.reduce((a, m) => a + (+m.inc || 0), 0);
    const gained = clone(t.svc.submit(18000000000));
    const s = t.svc.status();
    const st1 = clone(t.svc.state());
    const again = clone(t.svc.submit(18000000000));
    const lower = clone(t.svc.submit(420));
    const st2 = t.svc.state();
    const ok = gained.length === 45 && gained[0] === 0 && gained[44] === 44 && s.n === 45 && s.rec === 18000000000 && s.total === 45 && s.next === null && s.readyKm === Infinity && s.remainKm === 0 && s.incomeX === r6(1 + sumInc) &&
      t.meta.gems === sumGems && t.meta.gems > 79 && t.events.length === 45 && t.changes.length === 1 && again.length === 0 && lower.length === 0 && t.meta.gems === sumGems && t.events.length === 45 &&
      t.svc.rec() === 18000000000 && st2.n === 45 && st2.at.join(',') === st1.at.join(',') && st1.at.every((v) => v > 0) && again.length === 0 &&
      t.svc.planet('moon') === true && t.svc.planet('mars') === true && t.svc.reachedId('mars') === true && t.svc.reachedId('helio') === true && t.svc.reached(0) === true && t.svc.reached(44) === true && t.svc.reached(45) === false &&
      t.svc.tick() === false;
    mkCheck('module.submitAll', ok, { gainedLen: gained.length, s, sumGems, sumInc, gems: t.meta.gems, again, lower });
  }

  // 9) 星系子档：sx.proxima / sx.alpha 可独立推进（原版 cO.sys 结构承载），不影响太阳系 rec/n 与收入倍率口径
  {
    const t = mkAlt();
    const pms = CFG.sys.proxima.milestones;
    const meta = { gems: 0, alt: { v: 3, rec: 0, n: 0, at: [], sx: { proxima: { rec: pms[2].km, n: 3, at: [1, 1, 1] }, alpha: { rec: 0, n: 0, at: [] } } } };
    const t2 = mkAlt({ meta });
    const st = t2.svc.state();
    const s = t2.svc.status();
    const ok = st.sx.proxima.n === 3 && st.sx.proxima.rec === pms[2].km && st.sx.proxima.at.length === 30 && st.sx.alpha.at.length === 29 && t2.svc.nOf('proxima') === 3 && t2.svc.reachedIn('proxima', 2) === true && t2.svc.reachedIn('proxima', 3) === false && t2.svc.reachedIn('sol', 0) === false &&
      t2.svc.reachedId(pms[0].id) === true && t2.svc.reachedId(pms[2].id) === true && t2.svc.reachedId(pms[3] && pms[3].id) === false &&
      s.rec === 0 && s.n === 0 && s.sys === 'sol' && s.incomeX > 1 && s.next.id === 'strato' && t2.svc.planet(pms[0].planet || '__none__') === (pms[0].planet ? true : false);
    mkCheck('module.subSystems', ok, { sub: { stN: st.sx.proxima.n, stAtLen: st.sx.proxima.at.length, stRec: st.sx.proxima.rec, p2km: pms[2].km, alphaAt: st.sx.alpha.at.length, nOf: t2.svc.nOf('proxima'), ri3: t2.svc.reachedIn('proxima', 3), ri2: t2.svc.reachedIn('proxima', 2), r0: t2.svc.reachedId(pms[0].id), r2: t2.svc.reachedId(pms[2].id), r3: t2.svc.reachedId(pms[3] && pms[3].id), planet0: pms[0].planet, pl: t2.svc.planet(pms[0].planet || '__none__') }, s });
  }

  // 10) 坏档归一化：null/字符串/数组/负数/越界 n/at 长度错/非法时间戳/未知字段/sx 损坏 → 合法 v3；不别名
  {
    const t = mkAlt();
    const norm = (raw) => t.svc.normalizeRaw(raw);
    const cases = [null, undefined, 'x', 123, [], {}, { v: 3, n: -5, rec: -9, at: 'bad', sx: 5 }, { v: 3, n: 999, rec: 'NaN', at: [1, -2, 'x', null], sx: { proxima: { n: -1, rec: 'z', at: {} }, alpha: 7 } },
      { v: 3, n: 9, rec: 0, at: [] }, { v: 3, n: 2, rec: 1000, at: [BASE_CLOCK_MS, 'x', 5], extra: 'drop', sx: { proxima: { v: 9, n: 999, rec: -1, at: [] }, alpha: { n: 1, rec: 0, at: [5] } } }];
    const outs = cases.map(norm);
    const shapeOk = (a, len) => a && a.v === 3 && Number.isFinite(a.rec) && a.rec >= 0 && Number.isInteger(a.n) && a.n >= 0 && a.n <= len && Array.isArray(a.at) && a.at.length === len && a.at.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0);
    const baseOk = outs[0].n === 0 && outs[0].rec === 0 && outs[1].n === 0 && outs[2].n === 0 && outs[3].rec === 0 && outs[3].n === 0 && outs[4].n === 0 && outs[5].n === 0 && outs[6].n === 0 && outs[6].rec === 0 && outs[6].at.length === 45 &&
      outs[7].n === 45 && outs[7].rec === 18000000000 && outs[7].at.length === 45 && outs[7].at[0] === 1 && outs[7].at.slice(1).every((v) => v === 0) && outs[7].sx.proxima.n === 0 && outs[7].sx.alpha.n === 0 && outs[7].sx.alpha.at.length === 29 &&
      outs[8].n === 9 && outs[8].rec === 420 && outs[8].at[0] === 0 && outs[8].sx && Object.keys(outs[8].sx).join(',') === 'proxima,alpha' &&
      outs[9].n === 2 && outs[9].rec === 1000 && outs[9].at[0] === BASE_CLOCK_MS && outs[9].at[1] === 0 && outs[9].extra === undefined && Object.keys(outs[9].sx).join(',') === 'proxima,alpha' &&
      outs[9].sx.proxima.n === 30 && outs[9].sx.proxima.rec === 120000000000 && outs[9].sx.proxima.at.length === 30 && outs[9].sx.proxima.at.every((v) => v === 0) && outs[9].sx.alpha.n === 1 && outs[9].sx.alpha.at.length === 29 && outs[9].sx.alpha.at[0] === 5 && outs[9].sx.alpha.at[1] === 0;
    const zoneOk = (z, len) => z && typeof z === 'object' && Number.isFinite(z.rec) && z.rec >= 0 && Number.isInteger(z.n) && z.n >= 0 && z.n <= len && Array.isArray(z.at) && z.at.length === len && z.at.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0) && !('v' in z) && !('sx' in z);
    const allShape = outs.every((a) => shapeOk(a, 45) && zoneOk(a.sx.proxima, 30) && zoneOk(a.sx.alpha, 29));
    const src = { v: 3, n: 9, rec: 420, at: [1, 2, 3, 4, 5, 6, 7, 8, 9], sx: {} };
    const a1 = norm(src); a1.at[0] = 777; a1.sx.proxima.at[0] = 888;
    const noAlias = src.at[0] === 1 && !Array.isArray(src.sx.proxima) && a1 !== src;
    const bp = { o0: outs[0].n === 0 && outs[0].rec === 0, o7n: outs[7].n === 45, o7rec: outs[7].rec === 18000000000, o7at: outs[7].at[0] === 1 && outs[7].at.slice(1).every((v) => v === 0), o7px: outs[7].sx.proxima.n === 0, o7al: outs[7].sx.alpha.n === 0, o7alat: outs[7].sx.alpha.at.length === 29, o8: outs[8].n === 9 && outs[8].rec === 420 && outs[8].at[0] === 0, o8sx: !!outs[8].sx && Object.keys(outs[8].sx).join(',') === 'proxima,alpha', o9: outs[9].n === 2 && outs[9].rec === 1000 && outs[9].at[0] === BASE_CLOCK_MS && outs[9].at[1] === 0 && outs[9].extra === undefined, o9sx: Object.keys(outs[9].sx).join(',') === 'proxima,alpha', o9px: outs[9].sx.proxima.n === 30 && outs[9].sx.proxima.rec === 120000000000 && outs[9].sx.proxima.at.length === 30 && outs[9].sx.proxima.at.every((v) => v === 0), o9al: outs[9].sx.alpha.n === 1 && outs[9].sx.alpha.at[0] === 5 && outs[9].sx.alpha.at[1] === 0, allShape, noAlias };
    mkCheck('module.normalizeBad', allShape && baseOk && noAlias, { bp, n: outs.map((a) => a.n), rec: outs.map((a) => a.rec), p7: outs[7].sx, p9: outs[9].sx });
  }

  // 11) 旧档迁移：v<3 的 n（旧里程碑序号）按 LEGACY_IDS 映射到真实 km → 新 v3 的 n/rec/at；v3 不迁移
  {
    const t = mkAlt();
    const l = CFG.milestones;
    const m9 = t.svc.normalizeRaw({ v: 2, n: 9, at: [11, 12, 13, 14, 15, 16, 17, 18, 19] });
    const m31 = t.svc.normalizeRaw({ v: 1, n: 31, at: [] });
    const kmOf = (id) => l.filter((m) => m.id === id)[0].km;
    const nAt = (km) => l.filter((m) => m.km <= km).length;
    const exp9 = nAt(kmOf('station'));
    const exp31 = nAt(kmOf('mars'));
    const v3NoMig = t.svc.normalizeRaw({ v: 3, n: 9, at: [] });
    const ok = m9.v === 3 && m9.n === exp9 && m9.n === 9 && m9.rec === kmOf('station') && m9.at.slice(0, 9).join(',') === '11,12,13,14,15,16,17,18,19' && m9.at[9] === 0 &&
      m31.v === 3 && m31.n === exp31 && m31.n === 37 && m31.rec === kmOf('mars') && m31.rec === 55000000 && v3NoMig.n === 9 && v3NoMig.rec === 420;
    mkCheck('module.legacyMigration', ok, { m9: { n: m9.n, rec: m9.rec, at: m9.at.slice(0, 12) }, m31: { n: m31.n, rec: m31.rec }, v3NoMig: { n: v3NoMig.n, rec: v3NoMig.rec } });
  }

  // 12) 空/坏配置鲁棒性：无 cO（null）→ 目录空、默认档、incomeX 1、readyKm Infinity、submit 不抛
  {
    let bad = false; let s = null; let g = null;
    try {
      const t = mkAlt({ cfg: null });
      s = t.svc.status(); g = t.svc.submit(1000);
      s = { s, len: t.svc.list().length, ix: t.svc.incomeX(), rk: t.svc.readyKm(), st: t.svc.state() };
    } catch (e) { bad = true; }
    const t2 = mkAlt({ cfg: { milestones: [], incomePer: 0.1 } });
    const s2 = t2.svc.status();
    const ok = !bad && s && s.len === 0 && s.ix === 1 && s.rk === Infinity && s.st.v === 3 && Array.isArray(g) && g.length === 0 && s2.total === 0 && s2.incomeX === 1 && s2.next === null && s2.readyKm === Infinity && s2.remainKm === 0;
    mkCheck('module.configRobust', ok, { bad, s });
  }

  // 13) API 审计与源码约束：必有方法全部为函数、id/version、无 toFixed / 金额符号
  {
    const t = mkAlt();
    const svc = t.svc;
    const fns = ['submit', 'reachedId', 'planet', 'readyKm', 'ready', 'incomeX', 'incomeAdd', 'next', 'rec', 'now', 'state', 'find', 'sys', 'list', 'listOf', 'nOf', 'reachedIn', 'fmtKm', 'fmtKmFull', 'normalizeRaw', 'tick', 'status', 'reached', 'remainKm', 'lastSubmit', '_zones'];
    const src = fs.readFileSync(ALT_PATH, 'utf8');
    const codeOnly = src.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
    const ok = svc.id === 'altitude' && svc.version === 3 && fns.every((k) => typeof svc[k] === 'function') && Array.isArray(svc.milestones) && svc.milestones.length === 45 &&
      !/toFixed/i.test(src) && !/[$¥￥]/.test(codeOnly) && !/\b(document|window|localStorage|innerHTML|querySelector|eval|new Function)\b/.test(codeOnly) && !/Math\.random/.test(codeOnly.replace(/\/\/[^\n]*/g, ''));
    mkCheck('module.apiAudit', ok, { fns: fns.filter((k) => typeof svc[k] !== 'function'), hasToFixed: /toFixed/i.test(src), dollar: /[$¥￥]/.test(codeOnly), badId: (codeOnly.match(/\b(document|window|localStorage|innerHTML|querySelector|eval|new Function)\b/) || [])[0], rnd: /Math\.random/.test(codeOnly), id: svc.id, ver: svc.version, ms: svc.milestones && svc.milestones.length });
  }

  // 14) 里程格式化（原版 f(t) 口径：<1K 整数 / <10K 一位小数 K / <1M 整数 K / <10M 一位小数 M / <1G 整数 M / ≥1G 一位小数 B；与金额无关，不用 $/toFixed）
  {
    const t = mkAlt();
    const f = t.svc.fmtKm;
    const cases = [[0, '0 KM'], [-5, '0 KM'], [45, '45 KM'], [50, '50 KM'], [420, '420 KM'], [600, '600 KM'], [999, '999 KM'], [1000, '1.0K KM'], [5500, '5.5K KM'], [10000, '10K KM'],
      [384400, '384K KM'], [1e6, '1.0M KM'], [5.5e6, '5.5M KM'], [55e6, '55M KM'], [1e9, '1.0B KM'], [13e9, '13.0B KM'], [18e9, '18.0B KM'], [1.28e9, '1.2B KM'], [1e12, '1000.0B KM'], [Infinity, '-- KM']];
    const bad = cases.filter((c) => f(c[0]) !== c[1]).map((c) => c[0] + '→' + f(c[0]) + '≠' + c[1]);
    const full = t.svc.fmtKmFull(384400);
    mkCheck('module.formatKm', bad.length === 0 && full === '384,400 KM' && !/[$¥￥]/.test(f.toString()), { bad, full, samples: cases.map((c) => f(c[0])) });
  }

  // ============ B) bundle 补丁集成 ============
  // 15) wu() 保留并归一化 meta.alt；OCG.alt 不存在时原样透传；坏 alt 不阻断
  {
    env.run('(function () { OH.altitude = null; OCG.alt = undefined; fresh(); })()');
    const t = mkAlt();
    t.svc.submit(420);
    env.ctx.__alt9 = t.svc;
    env.run('OCG.alt = __alt9; OH.altitude = __alt9;');
    // el.meta.alt 写入合法 v3 原始档（缺内部标记，须经 normalizeRaw 归一化副本）
    env.run('(function () { var st = __alt9.state(); el.meta.alt = st; window.__rawBefore = st; })()');
    const r1 = env.run('(function () { var m = wu(el.meta); return { v: m.alt && m.alt.v, rec: m.alt && m.alt.rec, n: m.alt && m.alt.n, atLen: m.alt && m.alt.at && m.alt.at.length, at8: m.alt && m.alt.at && m.alt.at[8], same: m.alt === window.__rawBefore, sxProx: m.alt && m.alt.sx && m.alt.sx.proxima && m.alt.sx.proxima.at && m.alt.sx.proxima.at.length }; })()');
    env.run('(function () { el.meta.alt = { v: 3, n: 999, rec: -1, at: [], sx: 5 }; })()');
    const r2 = env.run('(function () { var m = wu(el.meta); return { v: m.alt && m.alt.v, n: m.alt && m.alt.n, rec: m.alt && m.alt.rec, atLen: m.alt && m.alt.at && m.alt.at.length, sxProx: m.alt && m.alt.sx && m.alt.sx.proxima && m.alt.sx.proxima.at && m.alt.sx.proxima.at.length }; })()');
    env.run('(function () { OCG.alt = undefined; OH.altitude = null; var raw = { v: 9, n: 3, keep: 1 }; el.meta.alt = raw; var m = wu(el.meta); window.__rawAltSame = m.alt === raw; })()');
    const r3 = env.run('({ same: window.__rawAltSame })');
    const ok = r1.v === 3 && r1.rec === 420 && r1.n === 9 && r1.atLen === 45 && r1.at8 > 0 && r1.same === false && r1.sxProx === 30 &&
      r2.v === 3 && r2.n === 45 && r2.rec === 18000000000 && r2.atLen === 45 && r2.sxProx === 30 && r3.same === true;
    mkCheck('patch.wuKeepsAlt', ok, { r1, r2, r3 });
  }

  // 16) Nu() 收入倍率：未达成严格 ×1（无 alt / 有 alt n=0 两基线逐位一致）；达成后 ×incomeX（1.48）；Tu() 同步经济
  {
    // Nu() 的唯一落点是 Tu() → el.C.economy.pricePerToken *= s（s 含 incomeX）；对同一干净起点比较该字段的倍率
    env.run('(function () { OCG.alt = undefined; OH.altitude = null; fresh(); el.meta.ent = el.meta.ent || {}; window.__noAltPP = el.C.economy.pricePerToken; window.__noAltPP0 = el.C0.economy.pricePerToken; })()');
    const t = mkAlt();
    env.ctx.__alt9 = t.svc;
    // 注意：t.meta 与 el.meta 分离用于纯模块；这里只测 Nu 读 OCG.alt.incomeX，故用 el.meta 作为宿主 meta
    env.run('(function () { var svc = __alt9; OCG.alt = svc; OH.altitude = svc; Tu(); window.__freshPP = el.C.economy.pricePerToken; window.__incX0 = svc.incomeX(); })()');
    env.run('(function () { var svc = OCG.alt; svc.submit(50); Tu(); window.__pp50 = el.C.economy.pricePerToken; window.__incX50 = svc.incomeX(); })()');
    env.run('(function () { var svc = OCG.alt; svc.submit(420); Tu(); window.__pp420 = el.C.economy.pricePerToken; window.__incX420 = svc.incomeX(); })()');
    const r = env.run('({ base: window.__noAltPP, fresh: window.__freshPP, p50: window.__pp50, p420: window.__pp420, x0: window.__incX0, x50: window.__incX50, x420: window.__incX420 })');
    const ok = r.base > 0 && r.fresh === r.base && r.x0 === 1 && near(r.p50 / r.base, 1.03, 1e-9) && near(r.p420 / r.base, 1.48, 1e-9) && r.x420 === 1.48 && near(r.x50, 1.03, 1e-12);
    mkCheck('patch.incomeMultiplier', ok, r);
  }

  // 17) cO.techMult/techPart 与 rocketTech 同口径（HUD KM 修复）：未解锁 kestrel 时执飞回落麻雀(40)；submit(420) 解锁红隼 → 550 KM；部件修正器同函数
  {
    // 新档 svc（避免沿用 16 已达成状态）：scr 火箭偏好写 kestrel
    const t17 = mkAlt(); env.ctx.__alt17 = t17.svc; env.run('(function () { OCG.alt = __alt17; OH.altitude = __alt17; if (OC.rocketTech.invalidate) OC.rocketTech.invalidate(); })()');
    const lab = JSON.stringify({ v: 2, rocket: { id: 'kestrel', seen: 3 }, levels: {}, slots: [{ open: true, run: null }] });
    env.store.set('starharbor.save.scr.lab', lab);
    env.run('(function () { if (OC.rocketTech && OC.rocketTech.invalidate) OC.rocketTech.invalidate(); Tu(); })()');
    const a = env.run('(function () { var rt = OC.rocketTech, co = OH.api.cO; var cur = rt.current(); return { cur: cur && cur.id, h: rt.height(), tm: co.techMult(), simH: el.sim.height(), start: co.start, hK: rt.height("kestrel") }; })()');
    // 用真实 submit(420) 解锁红隼 → 执飞偏好生效
    env.run('(function () { OCG.alt.submit(420); var rt = OC.rocketTech; if (rt && rt.invalidate) rt.invalidate(); if (OH.api.Tu) OH.api.Tu(); })()');
    const b = env.run('(function () { var rt = OC.rocketTech, co = OH.api.cO; var cur = rt.current(); var lab = rt.mks ? rt.mks() : null; var pN = rt.heightMult("nose", "kestrel", 0); return { cur: cur && cur.id, h: rt.height(), hK: rt.height("kestrel"), tm: co.techMult(), tp: co.techPart(), tpN0: co.techPart("nose", "kestrel", 0), pN: pN, simH: el.sim.height(), kUnlocked: rt.unlocked(rt.rocketOf("kestrel")) }; })()');
    const ok = a.cur === 'sparrow' && a.h === 1 && a.tm === 1 && a.simH === 40 && a.hK === 13.75 && b.cur === 'kestrel' && b.h === 13.75 && b.tm === 13.75 && b.tp === 1 && b.tpN0 === b.pN && b.simH === 550 && b.kUnlocked === true;
    mkCheck('patch.techHeight', ok, { a, b });
  }

  // 18) 火箭解锁链（真实 reachedId）：新档仅麻雀；submit(420) → 红隼；submit(18e9) → 8 艘全解锁（无恒锁）
  {
    const probe = () => env.run('(function () { var rt = OC.rocketTech; var out = {}; rt.ALL_ROCKETS.forEach(function (r) { out[r.id] = rt.unlocked(r); }); return out; })()');
    env.run('(function () { OCG.alt = undefined; OH.altitude = null; OCG.alt = __alt9; OH.altitude = __alt9; if (OC.rocketTech.invalidate) OC.rocketTech.invalidate(); })()');
    const t2 = mkAlt();
    env.ctx.__alt10 = t2.svc;
    env.run('(function () { OCG.alt = __alt10; OH.altitude = __alt10; if (OC.rocketTech.invalidate) OC.rocketTech.invalidate(); })()');
    const u0 = probe();
    env.run('OCG.alt.submit(420); if (OC.rocketTech.invalidate) OC.rocketTech.invalidate();');
    const u9 = probe();
    env.run('OCG.alt.submit(18000000000); if (OC.rocketTech.invalidate) OC.rocketTech.invalidate();');
    const u45 = probe();
    const ids = ['sparrow', 'kestrel', 'heron', 'condor', 'albatross', 'phoenix', 'orion', 'voyager'];
    const only = (u, list) => ids.every((id) => u[id] === (list.indexOf(id) >= 0));
    const ok = only(u0, ['sparrow']) && only(u9, ['sparrow', 'kestrel']) && ids.every((id) => u45[id] === true);
    mkCheck('patch.rocketUnlockChain', ok, { u0, u9, u45 });
  }

  // 19) sim 落地钩子：起飞快进到一次落地 → OCG.alt.submit(h) 收到当次飞行高度 h；落地后 rec/n/宝石相应变化
  {
    const simKeys = env.run('Object.keys(el.sim).join(",")');
    env.run('(function () { OCG.alt = undefined; OH.altitude = null; fresh(); el.sim.setCash(1e15); })()');
    const t3 = mkAlt();
    env.ctx.__alt11 = t3.svc;
    const r = env.run('(function () { var calls = []; var svc = __alt11; var orig = svc.submit; svc.submit = function (h) { calls.push(h); return orig.call(svc, h); }; OCG.alt = svc; OH.altitude = svc; var flights0 = el.sim.state.flights.length; var km0 = el.sim.state.kmFlown; var res = { err: null, flights: 0, h: 0 }; try { for (var i = 0; i < 60000 && calls.length === 0; i++) { tick(true); if (el.sim.state.flights.length > flights0) { res.flights = el.sim.state.flights.length - flights0; var f0 = el.sim.state.flights[el.sim.state.flights.length - 1]; res.h = f0 && f0.alt != null ? f0.alt : f0; } } res.iters = i; } catch (e) { res.err = String(e && e.stack || e).slice(0, 300); } res.calls = calls.slice(0, 5); res.kmDelta = (el.sim.state.kmFlown - km0); res.rec = svc.rec(); res.n = svc.nOf("sol"); res.gems = el.meta.gems; res.errs = (OH.api && OH.api.el && OH.api.el.errors) ? 1 : 0; return res; })()');
    report.simProbe = { simKeys, r };
    // 首飞高度 = 40 × 麻雀基础倍率 1.0144 ≈ 40.576 KM（未研发）：<50 首项门槛，故 rec=h、n=0、无宝石；钩子确实由 tie 落地路径调用
    const landed = r && !r.err && Array.isArray(r.calls) && r.calls.length === 1 && r.flights === 1 && r.h === r.calls[0] && r.calls[0] > 40 && r.calls[0] < 41 && r.kmDelta === r.calls[0] && r.rec === r.calls[0] && r.n === 0 && r.gems === 0 && r.iters > 10;
    mkCheck('patch.simLandingSubmit', landed, { simKeys: simKeys.slice(0, 300), r });
  }

  // 20) 高站可行性（只读探测）：ZOOM.tiers 1..3 配置、仅 tier1 注册、OCG.sceneOf(2) 为 null、moveUp 函数存在但未调用
  {
    const hi = env.run('(function () { var a = OH.api, Z = a.ZOOM, O = a.OCG; var sc = null, err = null; try { sc = O.sceneOf(2); } catch (e) { err = String(e && e.message || e); } return { tierKeys: Object.keys(Z.tiers || {}).join(","), t1: Z.tiers[1] && (Z.tiers[1].name + "/" + Z.tiers[1].rig), t2: Z.tiers[2] && (Z.tiers[2].name + "/" + Z.tiers[2].rig), t3: Z.tiers[3] && (Z.tiers[3].name + "/" + Z.tiers[3].rig), sc2: sc, sc2Err: err, moveUpType: typeof a.moveUp, moveUpLen: String(a.moveUp).length, registered: Object.keys(O.scenes || O._scenes || {}).length }; })()');
    report.highStation = hi;
    mkCheck('tier2FeasibilityProbe', hi.tierKeys === '1,2,3' && /^.+\/.+$/.test(hi.t1 || '') && hi.t2 === 'BOARD/BOARD-01' && hi.t3 === 'RACK/RACK-01' && hi.sc2 == null && hi.moveUpType === 'function' && hi.registered === 1,
      hi);
  }
} catch (e) {
  report.fatal = String(e && e.stack || e);
  mkCheck('fatal', false, { fatal: report.fatal });
}

// ===================== Node 侧 i18n 校验（不依赖 bundle） =====================
try {
  const SM = i18n.STARMAP || {};
  const ML = i18n.MILESTONES || {};
  const ids = Object.keys(ML);
  const bad = [];
  const strip = (t) => String(t).replace(/MOVE UP IS FREE/g, '').replace(/KM/g, '');
  const chk = (tag, t) => {
    const v = String(t);
    if (!v || !v.trim()) bad.push(tag + ':empty');
    if (/[A-Za-z]/.test(strip(v))) bad.push(tag + ':latin:' + v);
    if (/[¥￥$]|元|万|亿|toFixed|undefined|null|NaN|\[object/.test(v)) bad.push(tag + ':forbidden:' + v);
  };
  for (const id of ids) { chk('name.' + id, (ML[id] || {}).name); chk('desc.' + id, (ML[id] || {}).desc); }
  const args = { SUB: ['红隼', '550 KM'], REACHED_OF: [9, 45], BONUS: [48], NEXT_HEAD: ['极地轨道', '极地轨道'], NEXT_KM: [159], ROW_REACHED: [18], ROW_LOCK_GEMS: [50], ROW_LOCK_INC: [10], ROW_INC: [10], PAGE: [2, 5] };
  for (const k of Object.keys(SM)) {
    const v = SM[k];
    if (typeof v === 'function') chk('sm.' + k, v.apply(null, args[k] || [])); else chk('sm.' + k, v);
  }
  const srcs = [fs.readFileSync(I18N_PATH, 'utf8'), fs.readFileSync(path.join(ROOT, 'minigame', 'js', 'stage', 'ui-layer.js'), 'utf8')];
  const altSrc = fs.readFileSync(ALT_PATH, 'utf8');
  const ok = ids.length === 45 && Object.keys(ML).join(',') === ((CFG_RT && CFG_RT.milestones) || []).map((m) => m.id).join(',') && bad.length === 0 &&
    SM.TITLE === '星图' && SM.TAG_MOON === '月球' && SM.TAG_MARS === '火星' && SM.STATION_READY === '可迁站 · MOVE UP IS FREE' && SM.NEXT_KM(159) === '还差 159 KM' && SM.REACHED_OF(9, 45) === '9/45' && SM.BONUS(48) === '+48%' &&
    SM.SUB('红隼', '550 KM') === '执飞 红隼 · 射程 550 KM' && SM.PAGE(2, 5) === '第 2/5 页' && SM.ROW_REACHED(18) === '已获 +18 宝石' && SM.TAG_PROXIMA === '通往比邻星' &&
    !/\uFFE5|\uFFE5|\u00A5|\$|元宝|万元|亿元/.test(Object.keys(ML).map((k) => ML[k].name + ML[k].desc).join('|')) && !/[¥￥$]/.test(Object.keys(SM).map((k) => typeof SM[k] === 'function' ? '' : String(SM[k])).join('|'));
  mkCheck('i18n.milestoneZh', ok, { n: ids.length, bad: bad.slice(0, 20), sample: ids.slice(0, 3).map((k) => k + ':' + ML[k].name + ':' + ML[k].desc) });
} catch (e) {
  mkCheck('i18n.milestoneZh', false, { err: String(e && e.stack || e) });
}

report.finishedAt = new Date().toISOString();
report.passed = checks.filter((c) => c.ok).length;
report.total = checks.length;
report.allPass = checks.every((c) => c.ok);
report.checks = checks;
fs.writeFileSync(path.join(ART_DIR, 'd9-altitude-report.json'), JSON.stringify(report, null, 2));
console.log(`\nD9 altitude: ${report.passed}/${report.total} PASS`);
process.exit(report.allPass ? 0 : 1);

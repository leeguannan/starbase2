#!/usr/bin/env node
// D3 发射失效率 + 可靠性工程 验证（Node vm，无浏览器）：
//   A) 模块级：10 级失效率曲线（8% → 2%，每级 -0.6pp）/ 维修费 3% 与下限 / 新手保护 3 次 /
//      10 万次蒙特卡洛失效率误差 ≤ ±0.5pp / 独立 RNG（不触碰 Math.random、可复现）/ 研发购买与满级 / 旧档归一化
//   B) bundle 集成（minigame/js/orig/bundle.js + gameplay/launch-reliability.js）：
//      成功分支与关闭 D3 逐字段一致 / 失败分支（不 launches++、不发 flight、不发 orbit 收益、扣 3% 现金、
//      不消耗原版 rnd、pad 复位且下次可再次发射）/ 新手保护 / 离线与追赶不判定不扣费 /
//      wu() 透传与存档往返 / 1h·6h·24h 开启 vs 关闭 D3 的经济实测
//
// 用法：node scripts/verify/d3-reliability-run.mjs [--fast]
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BUNDLE = path.join(ROOT, 'minigame', 'js', 'orig', 'bundle.js');
const REL_PATH = path.join(ROOT, 'minigame', 'js', 'gameplay', 'launch-reliability.js');
const ART_DIR = path.join(ROOT, 'artifacts', 'd3');
const FAST = process.argv.includes('--fast');
const BASE_CLOCK_MS = 1766000000000;
const NS = 20;
const ticks = (sec) => Math.round(sec * NS);
const require = createRequire(import.meta.url);
const relMod = require(REL_PATH);

const checks = [];
let econRowsRef = null;
let econByRef = null;
function mkCheck(name, ok, detail) {
  checks.push({ name, ok: !!ok, detail });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}` + (ok ? '' : '  ' + JSON.stringify(detail).slice(0, 500)));
  return !!ok;
}
const near = (a, b, eps) => Math.abs(a - b) <= eps;

function deepDiff(a, b, out = [], p = 'st') {
  if (out.length >= 30) return out;
  if (typeof a === 'number' && typeof b === 'number') {
    if (a === b) return out;
    out.push({ p, a, b, diff: Math.abs(a - b) });
    return out;
  }
  if (a === b) return out;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    out.push({ p, a, b, diff: null });
    return out;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) { out.push({ p, a: 'array?', b: 'array?' }); return out; }
    if (a.length !== b.length) out.push({ p: p + '.length', a: a.length, b: b.length, diff: Math.abs(a.length - b.length) });
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) deepDiff(a[i], b[i], out, p + '[' + i + ']');
    return out;
  }
  const ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
  const sa = new Set(ka), sb = new Set(kb);
  for (const k of ka) if (!sb.has(k)) out.push({ p: p + '.' + k, a: a[k], b: undefined, diff: null });
  for (const k of kb) if (!sa.has(k)) out.push({ p: p + '.' + k, a: undefined, b: b[k], diff: null });
  for (const k of ka) if (sb.has(k)) deepDiff(a[k], b[k], out, p + '.' + k);
  return out;
}

// ===================== A) 模块级检查 =====================
function runModuleChecks() {
  console.log('== A) 模块级：失效率曲线 / 维修费 / 新手保护 / 蒙特卡洛 10 万次 / 独立 RNG / 研发购买 / 旧档 ==');
  const T = relMod.TRACK;

  // 1) 失效率曲线
  const expectRates = [0.08, 0.074, 0.068, 0.062, 0.056, 0.05, 0.044, 0.038, 0.032, 0.026, 0.02];
  const rates = [];
  for (let l = 0; l <= T.maxLevel; l++) rates.push(relMod.rateAt(l));
  const rateOk = rates.length === expectRates.length && rates.every((r, i) => near(r, expectRates[i], 1e-9)) &&
    rates.slice(0, 10).every((r, i) => near(r - rates[i + 1], 0.006, 1e-9)) &&
    near(relMod.rateAt(-5), 0.08, 1e-12) && near(relMod.rateAt(11), 0.02, 1e-12) && near(relMod.rateAt(99), 0.02, 1e-12) &&
    relMod.nextRate(0) === 0.074 && relMod.nextRate(9) === 0.02 && relMod.nextRate(10) === null && relMod.nextRate(12) === null &&
    relMod.costFor(0) === 15000 && relMod.costFor(9) === 22000000 && relMod.costFor(10) === null &&
    T.costs.length === T.maxLevel && T.costs.every((c, i) => c > 0 && (i === 0 || c > T.costs[i - 1])) &&
    relMod.percentText(0.08) === '8%' && relMod.percentText(0.074) === '7.4%' && relMod.percentText(0.02) === '2%' && relMod.percentText(0.026) === '2.6%';
  mkCheck('module.rateCurve', rateOk, { rates, costs: T.costs, pct: [relMod.percentText(0.08), relMod.percentText(0.074), relMod.percentText(0.026)] });

  // 2) 维修费
  const feeOk = relMod.feeFor(100) === 3 && relMod.feeFor(1000) === 30 && relMod.feeFor(0) === 0 &&
    relMod.feeFor(-5) === 0 && relMod.feeFor(NaN) === 0 && relMod.feeFor(0.01) === 0.0003 &&
    relMod.feeFor(1e9) === 3e7 && near(relMod.feeFor(1234.56), 37.0368, 1e-9);
  mkCheck('module.fee3pct', feeOk, { f100: relMod.feeFor(100), f0: relMod.feeFor(0), fNeg: relMod.feeFor(-5), fSmall: relMod.feeFor(0.01) });

  // 3) 归一化 / 旧档
  const n0 = relMod.normalize(null, { launches: 0, seed: 42 });
  const n2 = relMod.normalize(null, { launches: 2, seed: 42 });
  const n9 = relMod.normalize(null, { launches: 9, seed: 42 });
  const nRaw = relMod.normalize({ level: 4, attempts: 7, wins: 5, fails: 2, fees: 123.456789, rng: 99, evil: 1 }, { seed: 1 });
  const nBad = relMod.normalize({ level: 99, attempts: -3, wins: 'x', fails: null, fees: -1, rng: -1 }, { seed: 1 });
  const normOk = n0.attempts === 0 && n2.attempts === 2 && n9.attempts === 3 &&
    n0.level === 0 && n0.wins === 0 && n0.fails === 0 && n0.fees === 0 &&
    typeof n0.rng === 'number' && n0.rng >= 0 && n0.rng <= 0xFFFFFFFF &&
    nRaw.level === 4 && nRaw.attempts === 7 && nRaw.wins === 5 && nRaw.fails === 2 &&
    nRaw.fees === 123.456789 && nRaw.rng === 99 && !('evil' in nRaw) &&
    nBad.level === 10 && nBad.attempts === 0 && nBad.wins === 0 && nBad.fails === 0 && nBad.fees === 0 && nBad.rng === 0xFFFFFFFF;
  mkCheck('module.normalizeLegacy', normOk, { n0, n2, n9, nRaw, nBad });

  // 4) 新手保护 + RNG 独立 + 失败扣费 + 边界
  const meta = {};
  const state = { cash: 100000 };
  const events = [];
  const inst = relMod.create({
    getMeta: () => meta, getState: () => state, seed: 12345, now: () => 5555,
    onChange: (kind, payload) => events.push({ kind, payload })
  });
  const attachedOk = meta.reliability && meta.reliability === inst.state();
  const rng0 = meta.reliability.rng;
  const p1 = inst.onLaunch(state, {}, {}, 0);
  const p2 = inst.onLaunch(state, {}, {}, 0);
  const p3 = inst.onLaunch(state, {}, {}, 0);
  const afterProt = inst.snapshot();
  const protOk = p1 === false && p2 === false && p3 === false && afterProt.protectLeft === 0 &&
    meta.reliability.attempts === 3 && meta.reliability.wins === 3 && meta.reliability.fails === 0 &&
    meta.reliability.rng === rng0 && state.cash === 100000 && afterProt.rateText === '8%' && afterProt.rate === 0.08 && !!attachedOk;
  mkCheck('module.protect3', protOk, { afterProt, rng0, cash: state.cash });

  // 4b) 注入 0.0799 → 失败（边界内）；0.08 整 → 成功（严格小于）
  inst.setRandom(() => 0.0799);
  const f1 = inst.onLaunch(state, {}, {}, 0);
  const s1 = inst.snapshot();
  const failOk = f1 === true && s1.fails === 1 && s1.wins === 3 && s1.attempts === 4 &&
    s1.fees === 3000 && near(state.cash, 97000, 1e-9) &&
    s1.lastFail && s1.lastFail.seq === 1 && s1.lastFail.fee === 3000 && s1.lastFail.reason === T.reasons[0] &&
    s1.lastFail.attempt === 4 && s1.lastFail.at === 5555 && s1.lastFailSeq === 1 && s1.toastActive === true &&
    events.length === 1 && events[0].kind === 'fail' && events[0].payload.seq === 1;
  mkCheck('module.failBoundaryAndFee', failOk, { f1, state, s1, events });

  inst.setRandom(() => 0.08);
  state.cash = 100000;
  const f2 = inst.onLaunch(state, {}, {}, 0);
  const s2 = inst.snapshot();
  mkCheck('module.rollEqualsRateSucceeds', f2 === false && s2.wins === 4 && s2.fails === 1 && state.cash === 100000, { f2, s2 });

  // 4c) 10 级下限 2% 与现金下限（扣费不为负、现金为 0 / 负数不再变化）
  meta.reliability.level = 10; // 2%
  const feesBeforeLow = inst.snapshot().fees;
  inst.setRandom(() => 0.0199);
  state.cash = 10;
  const f3 = inst.onLaunch(state, {}, {}, 0);
  const s3 = inst.snapshot();
  const cash10 = state.cash;
  state.cash = 0;
  inst.setRandom(() => 0);
  const f4 = inst.onLaunch(state, {}, {}, 0);
  const s4 = inst.snapshot();
  const cashZero = state.cash;
  state.cash = 0.01;
  const f5 = inst.onLaunch(state, {}, {}, 0);
  const cashSmall = state.cash;
  const floorOk = f3 === true && s3.rate === 0.02 && s3.rateText === '2%' && s3.nextRate === null && s3.nextRateText === null &&
    s3.cost === null && s3.can === false && near(cash10, 9.7, 1e-9) && near(s3.fees - feesBeforeLow, 0.3, 1e-6) &&
    f4 === true && cashZero === 0 && s4.fees === s3.fees && s4.fails === s3.fails + 1 &&
    f5 === true && near(cashSmall, 0.0097, 1e-9);
  mkCheck('module.rateFloorL10AndCashFloor', floorOk, { s3, s4, cash10, cashZero, cashSmall, f3, f4, f5 });

  // 5) 买入接口已并入研究引擎（D14）：旧直购恒合并、不扣款、不升级；等级由研究引擎写入
  const bm = {}, bs = { cash: 15000 };
  const bEvents = [];
  const bInst = relMod.create({ getMeta: () => bm, getState: () => bs, seed: 7, onChange: (k, p) => bEvents.push({ k, p }) });
  const r1 = bInst.buy();
  const r2 = bInst.buy();
  const midSnap = bInst.snapshot();
  bs.cash = 1e12;
  const buys = [];
  for (let i = 0; i < 12; i++) buys.push(bInst.buy());
  const endSnap = bInst.snapshot();
  const merged = (r) => r.ok === false && r.reason === 'merged' && r.cost === null && r.level === 0;
  const buyOk = merged(r1) && merged(r2) && buys.every(merged) &&
    midSnap.level === 0 && midSnap.rateText === '8%' && midSnap.nextRateText === '7.4%' && near(midSnap.rate, 0.08, 1e-9) &&
    endSnap.level === 0 && endSnap.rateText === '8%' && endSnap.nextRateText === '7.4%' && endSnap.cost === 15000 && endSnap.can === true &&
    bs.cash === 1e12 && bEvents.length === 0;
  // 满级由研究引擎写入 meta.reliability.level=10（此处直接注入验证快照 2% 封顶）
  if (bm.reliability) bm.reliability.level = 10; else bm.reliability = { level: 10, attempts: 0, wins: 0, fails: 0, fees: 0, rng: 1 };
  const endTop = bInst.snapshot();
  const topOk = endTop.level === 10 && endTop.rateText === '2%' && endTop.nextRateText === null && endTop.cost === null && endTop.can === false;
  mkCheck('module.buyAndMax', buyOk && topOk, { r1, r2, buys: buys.map((b) => ({ ok: b.ok, reason: b.reason || null, level: b.level, cost: b.cost })), endSnap, endTop, cash: bs.cash, bEvents: bEvents.length });

  // 6) 蒙特卡洛 10 万次（L0/L5/L10）+ 不触碰 Math.random
  const mc = {};
  for (const lvl of [0, 5, 10]) {
    const m = {}, s = { cash: 100000 };
    const it = relMod.create({ getMeta: () => m, getState: () => s, seed: 0xC0FFEE + lvl * 977, now: () => 1 });
    m.reliability.attempts = 3; // 跳过新手保护
    m.reliability.level = lvl;
    const N = 100000;
    let fails = 0;
    const origRandom = Math.random;
    let mathCalls = 0;
    Math.random = function () { mathCalls++; return origRandom(); };
    const t0 = process.hrtime.bigint();
    try {
      for (let i = 0; i < N; i++) {
        s.cash = 100000;
        if (it.onLaunch(s, null, null, 0)) fails++;
      }
    } finally { Math.random = origRandom; }
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    const snap = it.snapshot();
    const exp = relMod.rateAt(lvl);
    const rate = fails / N;
    mc['L' + lvl] = {
      n: N, fails, rate, expected: exp, deltaPP: (rate - exp) * 100, mathCalls, ms,
      wins: snap.wins, fees: snap.fees, feesExpected: fails * 3000, attempts: snap.attempts
    };
  }
  const mcOk = Object.keys(mc).every((k) => {
    const r = mc[k];
    return Math.abs(r.deltaPP) <= 0.5 && r.mathCalls === 0 && r.wins === r.n - r.fails &&
      r.attempts === 3 + r.n && near(r.fees, r.feesExpected, 1e-3) && r.feesExpected > 0;
  });
  mkCheck('module.montecarlo100k', mcOk, mc);

  // 7) 独立 RNG 确定性（同种子同序列；不消耗 Math.random）
  const seqOf = (seed) => {
    const m = {}, s = { cash: 1e9 };
    const it = relMod.create({ getMeta: () => m, getState: () => s, seed });
    m.reliability.attempts = 3;
    const out = [];
    for (let i = 0; i < 1000; i++) out.push(it.onLaunch(s, null, null, 0) ? 1 : 0);
    return { seq: out.join(''), rng: m.reliability.rng };
  };
  const a1 = seqOf(777), a2 = seqOf(777), a3 = seqOf(778);
  const rngOk = a1.seq === a2.seq && a1.rng === a2.rng && a1.seq !== a3.seq &&
    a1.seq.indexOf('1') >= 0 && a1.seq.indexOf('0') >= 0 && a1.rng >= 0 && a1.rng <= 0xFFFFFFFF;
  mkCheck('module.rngDeterministic', rngOk, { same: a1.seq === a2.seq, rngA: a1.rng, rngB: a2.rng, rngDiffSeed: a1.rng !== a3.rng, failsA: (a1.seq.match(/1/g) || []).length });

  // 8) 关闭判定（setEnabled(false) 恒成功且不改状态）
  const em = {}, es = { cash: 1000 };
  const eInst = relMod.create({ getMeta: () => em, getState: () => es, seed: 1, enabled: false });
  eInst.setRandom(() => 0);
  const e1 = eInst.onLaunch(es, null, null, 0);
  const eSnap = eInst.snapshot();
  mkCheck('module.disabledNoJudge', e1 === false && eSnap.attempts === 0 && eSnap.fails === 0 && es.cash === 1000 && eInst.rate() === 0.08 && eSnap.enabled === false,
    { e1, eSnap, cash: es.cash });
}

// ===================== B) bundle 集成 =====================
function makeStyle() { return { setProperty() {}, getPropertyValue() { return ''; }, removeProperty() { return ''; } }; }
function makePlaceholder(tag) {
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    style: makeStyle(), dataset: {}, children: [], lastChild: { textContent: '' },
    className: '', id: '', textContent: '', hidden: false, type: '',
    offsetParent: null, offsetLeft: 0, offsetWidth: 0, isConnected: false,
    appendChild(c) { el.children.push(c); return c; }, append() {}, prepend() {},
    setAttribute() {}, getAttribute() { return null; }, removeAttribute() {},
    addEventListener() {}, removeEventListener() {}, remove() {},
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
var __rel = null, __relOpts = null;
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
  return brief();
}
function setCash(v) { el.sim.setCash(v); return el.sim.state.cash; }
function stepTicks(n) { for (var i = 0; i < n; i++) tick(true); return brief(); }
function tickOne() { tick(true); return brief(); }
function setAttempts(n) { if (!el.meta.reliability) return false; el.meta.reliability.attempts = n | 0; return true; }
function setRelLevel(l) { if (!__rel) return null; __rel.state().level = l | 0; return __rel.snapshot().level; }
function fillRel(level, attempts, wins, fails, fees, rng) {
  if (!el.meta.reliability) return false;
  var r = el.meta.reliability;
  r.level = level; r.attempts = attempts; r.wins = wins; r.fails = fails; r.fees = fees; r.rng = rng;
  return true;
}
function relSnap() { return __rel ? __rel.snapshot() : null; }
function metaHasRel() { return !!(el.meta && Object.prototype.hasOwnProperty.call(el.meta, 'reliability')); }
function metaRel() { return el.meta && el.meta.reliability ? JSON.parse(JSON.stringify(el.meta.reliability)) : null; }
function stSnap() { return JSON.parse(JSON.stringify(el.sim.state)); }
function runBf(sec) { Bf(sec); return brief(); }
function runOff(sec) { runOffline(sec); return brief(); }
function brief() {
  var st = el.sim.state;
  var u0 = st.units && st.units[0] ? st.units[0] : null;
  var rs = null;
  if (__rel) {
    var s = __rel.snapshot();
    rs = { level: s.level, attempts: s.attempts, wins: s.wins, fails: s.fails, fees: s.fees, protectLeft: s.protectLeft,
      rate: s.rate, lastFail: s.lastFail, lastFailSeq: s.lastFailSeq, rng: s.rng, can: s.can, cost: s.cost };
  }
  return {
    t: st.t, tick: st.tick, cash: st.cash, revenue: st.revenue, spent: st.spent, launches: st.launches | 0,
    flights: st.flights ? st.flights.length : 0, altBest: st.altBest, kmFlown: st.kmFlown, rnd: st.rnd,
    pad: u0 ? { pad: u0.pad, padT: u0.padT, launchT: u0.launchT, load: u0.load, crew: u0.crew | 0 } : null,
    rel: rs
  };
}
function wuApply(metaObj) {
  var t = wu(metaObj);
  return { has: !!t && Object.prototype.hasOwnProperty.call(t, 'reliability'), rel: t && t.reliability ? JSON.parse(JSON.stringify(t.reliability)) : null };
}
function saveRelRaw() {
  save();
  var raw = __getItem(ZOOM.saveKey);
  if (!raw) return null;
  try { var o = JSON.parse(raw); return o && o.meta && o.meta.reliability ? JSON.parse(JSON.stringify(o.meta.reliability)) : null; } catch (e) { return 'ERR:' + e; }
}
function loadRelRaw() {
  var t = load();
  if (!t) return { ok: false, rel: null };
  el.meta = wu(t.meta);
  return { ok: true, rel: el.meta && el.meta.reliability ? JSON.parse(JSON.stringify(el.meta.reliability)) : null };
}
function randSrc(kind) {
  if (kind === 'zero') __rel.setRandom(function () { return 0; });
  else if (kind === 'high') __rel.setRandom(function () { return 0.9999; });
  else if (kind === 'seq') { __relSeq = [0.9999, 0]; __relIdx = 0; __rel.setRandom(function () { return __relSeq[__relIdx++ % __relSeq.length]; }); }
  else __rel.clearRandom();
  return true;
}
`;

function makeBundleEnv(opts = {}) {
  const store = new Map(opts.store || []);
  let clockMs = opts.clockMs || BASE_CLOCK_MS;
  const RealDate = Date;
  const ctx = {
    console, performance: { now: () => 0 }, setTimeout: () => 0, clearTimeout() {},
    requestAnimationFrame: () => 0, cancelAnimationFrame() {},
    addEventListener() {}, removeEventListener() {},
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
    querySelectorAll: () => [], getElementById: () => null,
    createElement: () => makePlaceholder('div'), createElementNS: () => ({}),
    documentElement: {}, body: { appendChild() {} },
  };
  ctx.ResizeObserver = class { observe() {} };
  const viewport = {
    clientWidth: 390, clientHeight: 844, style: makeStyle(), prepend() {}, appendChild: (c) => c,
    addEventListener() {}, removeEventListener() {}, setPointerCapture() {},
    getBoundingClientRect: () => ({ x: 0, y: 0, left: 0, top: 0, right: 390, bottom: 844, width: 390, height: 844 }),
  };
  ctx.OH = {
    dpr: 1, reducedMotion: false, storage: ls, overlay: null, hidden: false,
    locationSearch: '', onLine: undefined, head: makePlaceholder('head'),
    css: { getPropertyValue: () => '' }, viewport, qb: ctx.__QB,
    el: makePlaceholder, byId: () => null, qsa: () => [],
    onResize() {}, onVisibility() {}, createCanvas: () => null, mainCanvas: null,
    resize() {}, setHidden() {},
  };
  const bundle = fs.readFileSync(BUNDLE, 'utf8');
  new vm.Script(bundle, { filename: 'bundle.js' }).runInContext(ctx, { timeout: 15000 });
  if (!ctx.OH.api) throw new Error('bundle 未导出 OH.api');
  const aliases = [
    'el', 'ig', 'OCG', 'ZOOM', 'ou', 'xS', 'au', 'cC', 'tick', 'save', 'load', 'wu', 'Ny',
    'XM', '$M', 'rM', 'Um', 'Gm', 'Zf', 'Mm', 'jf', 'oS', 'hS', 'Bu', 'Au', 'eF',
    'runOffline', 'Bf', 'incomeAvg',
  ];
  vm.runInContext('var __api = OH.api;\n' + aliases.map((n) => `var ${n} = __api.${n};`).join('\n'), ctx);
  vm.runInContext('if (OC.clock) OC.clock.now = function () { return __clockMs; };', ctx);
  // 载入与 venue.js 相同的可靠性模块源码（同一份 minigame/js/gameplay/launch-reliability.js）
  const relSrc = fs.readFileSync(REL_PATH, 'utf8');
  vm.runInContext('(function () { var module = { exports: {} }; var exports = module.exports;\n' + relSrc + '\n; globalThis.__relMod = module.exports; })();', ctx);
  vm.runInContext(DRIVER_SRC, ctx);
  const env = {
    ctx, store,
    run(code) { return vm.runInContext(code, ctx); },
    setClock(ms) { clockMs = ms; ctx.__clockMs = ms; },
    getClock() { return clockMs; },
  };
  env.fresh = () => env.run('fresh()');
  env.brief = () => env.run('brief()');
  env.st = () => env.run('stSnap()');
  env.attachRel = (rop) => {
    rop = rop || {};
    ctx.__rop = rop;
    env.run(`__rel = __relMod.create({
      getMeta: function () { return el.meta; },
      getState: function () { return el.sim.state; },
      now: function () { return Date.now(); },
      launches: (el.sim && el.sim.state && el.sim.state.launches) | 0,
      seed: __rop.seed,
      enabled: __rop.enabled !== false
    });
    OH.relFail = function (n, e, a, t, c) { return __rel.onLaunch(e, a, t, c); };
    ${rop.random ? `randSrc(${JSON.stringify(rop.random)});` : ''}
    true`);
  };
  return env;
}

function runBundleChecks() {
  console.log('== B) bundle 集成：成功分支等价 / 保护 / 失败分支 / 离线不判定 / wu 透传与存档 / 经济实测 ==');
  const T = relMod.TRACK;

  // 1) 成功分支与关闭 D3 逐字段一致（D3 开启 + 随机源恒成功）
  {
    const off = makeBundleEnv(); off.fresh();
    const on = makeBundleEnv(); on.fresh(); on.attachRel({ seed: 0x5EED01, random: 'high' });
    off.run(`stepTicks(${ticks(120)})`); on.run(`stepTicks(${ticks(120)})`);
    const a = off.st(), b = on.st();
    const diff = deepDiff(a, b);
    const bo = on.brief(), ao = off.brief();
    const offHasRel = off.run('metaHasRel()');
    const onRel = on.run('metaRel()');
    const ok = diff.length === 0 && !offHasRel && !!onRel &&
      bo.launches > 0 && bo.rel.wins === bo.launches && bo.rel.attempts === bo.launches && bo.rel.fails === 0 && bo.rel.fees === 0 &&
      bo.launches === ao.launches;
    mkCheck('bundle.successBranchEqualsOff', ok, { mismatches: diff.length, first: diff.slice(0, 4), off: { launches: ao.launches, cash: ao.cash }, on: { launches: bo.launches, cash: bo.cash, rel: bo.rel, rng: onRel && onRel.rng }, offHasRel });
  }

  // 2) 新手保护：前 3 次发射 0%（随机源恒 0），第 4 次失败
  let failCtxProbe = null;
  {
    const env = makeBundleEnv(); env.fresh(); env.run('setCash(200000)'); env.attachRel({ seed: 42, random: 'zero' });
    let prev = env.brief();
    const trace = [];
    let hit = null;
    for (let i = 0; i < ticks(80); i++) {
      const cur = env.run('tickOne()');
      const lf = cur.launches > prev.launches;
      const ff = cur.rel.fails > prev.rel.fails;
      if (lf || ff) trace.push({ tick: cur.tick, launches: cur.launches, flights: cur.flights, attempts: cur.rel.attempts, wins: cur.rel.wins, fails: cur.rel.fails, fees: cur.rel.fees, protectLeft: cur.rel.protectLeft, launchDelta: cur.launches - prev.launches, failDelta: cur.rel.fails - prev.rel.fails });
      if (ff && !hit) { hit = { prev, cur }; break; }
      prev = cur;
    }
    failCtxProbe = hit;
    const first3Ok = trace.length >= 4 && trace[0].launches === 1 && trace[0].fails === 0 && trace[0].attempts === 1 &&
      trace[1].launches === 2 && trace[1].fails === 0 && trace[1].attempts === 2 && trace[2].launches === 3 && trace[2].fails === 0 &&
      trace[2].attempts === 3 && trace[2].protectLeft === 0 && trace[3].launchDelta === 0 && trace[3].failDelta === 1 &&
      trace[3].launches === 3 && trace[3].flights <= trace[2].flights && trace[3].attempts === 4 && trace[3].fails === 1;
    mkCheck('bundle.protect3ThenFail', first3Ok, { trace });
  }

  // 3) 失败分支单 tick 对照（控制组恒成功 vs 失败组恒失败；均跳过保护 attempts=3）
  {
    const ctl = makeBundleEnv(); ctl.fresh(); ctl.run('setCash(200000)'); ctl.attachRel({ seed: 1, random: 'high' }); ctl.run('setAttempts(3)');
    const fail = makeBundleEnv(); fail.fresh(); fail.run('setCash(200000)'); fail.attachRel({ seed: 2, random: 'zero' }); fail.run('setAttempts(3)');
    let cPrev = ctl.brief(), fPrev = fail.brief();
    let before = null, cAfter = null, fAfter = null;
    let preMismatch = 0;
    for (let i = 0; i < ticks(60); i++) {
      before = { c: cPrev, f: fPrev };
      const c = ctl.run('tickOne()');
      const f = fail.run('tickOne()');
      if (c.launches > cPrev.launches) { cAfter = c; fAfter = f; break; }
      if (deepDiff(ctl.st(), fail.st()).length !== 0) { preMismatch++; break; }
      cPrev = c; fPrev = f;
    }
    const fee = fAfter ? fAfter.rel.lastFail.fee : 0;
    const pre = before ? before.f : null;
    const cRevDelta = cAfter && before ? cAfter.revenue - before.c.revenue : 0;
    const fRevDelta = fAfter && before ? fAfter.revenue - before.f.revenue : 0;
    const feeAtFail = pre ? relMod.feeFor(pre.cash) : 0;
    const cashDelta = fAfter && pre ? pre.cash - fAfter.cash : 0;
    const failOk = !!fAfter && preMismatch === 0 &&
      fAfter.rel.fails === 1 && fAfter.launches === pre.launches && fAfter.flights === pre.flights &&
      fAfter.altBest === pre.altBest && fAfter.kmFlown === pre.kmFlown && fAfter.rel.wins === 0 &&
      cAfter.launches === fAfter.launches + 1 && cAfter.flights === fAfter.flights + 1 &&
      fAfter.rnd === cAfter.rnd &&
      fAfter.pad && fAfter.pad.pad === 0 && fAfter.pad.padT === 0 && fAfter.pad.load === 0 && fAfter.pad.crew === 0 &&
      near(fAfter.pad.launchT, fAfter.t, 0.051) &&
      fee > 0 && fee === feeAtFail && cashDelta === fee &&
      near(cAfter.cash, pre.cash + 2000, 1e-6) && near(fAfter.cash, pre.cash - fee, 1e-6) &&
      // 试验场 tier 1 默认发射收益 $2.00K：控制组该 tick 收益 +2000、现金 +2000；失败组收益 0、现金 -fee（orbit 收益未发放）
      cRevDelta === 2000 && fRevDelta === 0 && cAfter.revenue === 2000 && fAfter.revenue === 0 &&
      fAfter.rel.lastFail.reason === T.reasons[0] && fAfter.rel.lastFailSeq === 1 &&
      ctl.st().launches === 1;
    failCtxProbe = failCtxProbe || {};
    mkCheck('bundle.failBranchSingleTick', failOk, {
      preMismatch, fee, feeAtFail, cashDelta, cRevDelta, fRevDelta, cRevDeltaMinusFailDelta: cRevDelta - fRevDelta,
      pre: pre && { t: pre.t, cash: pre.cash, launches: pre.launches, flights: pre.flights, rnd: pre.rnd },
      ctlAfter: cAfter && { t: cAfter.t, cash: cAfter.cash, launches: cAfter.launches, flights: cAfter.flights, rnd: cAfter.rnd },
      failAfter: fAfter
    });

    // 3b) 失败后下一次发射可成功：随机序列 [0, 0.9999]
    fail.run('randSrc("seq")');
    let cur = fAfter;
    let recovered = null;
    for (let i = 0; i < ticks(80); i++) {
      cur = fail.run('tickOne()');
      if (cur.launches >= 1) { recovered = cur; break; }
    }
    const recOk = !!recovered && recovered.launches === 1 && recovered.flights === 1 &&
      recovered.rel.fails === 1 && recovered.rel.wins === 1 && recovered.rel.attempts === 5 && recovered.rel.lastFailSeq === 1;
    mkCheck('bundle.failThenNextLaunchSucceeds', recOk, { recovered, last: cur && { launches: cur.launches, rel: cur.rel } });
  }

  // 4) 离线 / 追赶不判定不扣费：与关闭 D3 逐字段一致
  {
    const off = makeBundleEnv(); off.fresh();
    const on = makeBundleEnv(); on.fresh(); on.attachRel({ seed: 9, random: 'zero' }); on.run('setAttempts(3)');
    off.run('stepTicks(2)'); on.run('stepTicks(2)');
    const preB = on.st();
    off.setClock(BASE_CLOCK_MS + 300 * 1000); on.setClock(BASE_CLOCK_MS + 300 * 1000);
    const ob = off.run('runBf(240)'); const nb = on.run('runBf(240)');
    off.setClock(BASE_CLOCK_MS + 4000 * 1000); on.setClock(BASE_CLOCK_MS + 4000 * 1000);
    const oo = off.run('runOff(3600)'); const no = on.run('runOff(3600)');
    const diff = deepDiff(off.st(), on.st());
    const noRel = on.brief().rel;
    const ok = diff.length === 0 && no.launches > ob.launches && no.rel.fails === 0 && no.rel.fees === 0 &&
      no.rel.attempts === 3 && no.rel.wins === 0 && no.cash > 0 && no.cash === oo.cash &&
      near(no.rel.attempts, 3, 0);
    mkCheck('bundle.offlineAndCatchupNoJudge', ok, {
      mismatches: diff.length, first: diff.slice(0, 4),
      off: { launches: ob.launches, cash: ob.cash }, on: { launches: nb.launches, cash: nb.cash, rel: noRel },
      offAfterOffline: { launches: oo.launches, cash: oo.cash }, onAfterOffline: { launches: no.launches, cash: no.cash, rel: noRel },
      pre: { launches: preB.launches, cash: preB.cash }
    });
  }

  // 5) wu() 透传 + 白名单 + 存档往返
  {
    const env = makeBundleEnv();
    const w1 = env.run(`wuApply({ gems: 9, reliability: { v: 1, level: 4, attempts: 7, wins: 5, fails: 2, fees: 123.456789, rng: 99, evil: 'x' } })`);
    const w2 = env.run(`wuApply({ gems: 9 })`);
    const w3 = env.run(`wuApply(null)`);
    const w1Keys = w1.rel ? Object.keys(w1.rel).sort().join(',') : '';
    const wuOk = w1.has === true && w1.rel.level === 4 && w1.rel.attempts === 7 && w1.rel.wins === 5 &&
      w1.rel.fails === 2 && w1.rel.fees === 123.456789 && w1.rel.rng === 99 && !('evil' in w1.rel) &&
      w1Keys === 'attempts,fails,fees,level,rng,v,wins' && w2.has === false && w3.has === false;

    env.fresh();
    env.attachRel({ seed: 123, random: 'high' });
    env.run('setCash(100000)');
    env.run('fillRel(3, 9, 6, 3, 456.789, 123456)');
    const rawRel = env.run('saveRelRaw()');
    const dumped = env.run('loadRelRaw()');
    const rtOk = !!rawRel && rawRel.level === 3 && rawRel.attempts === 9 && rawRel.wins === 6 && rawRel.fails === 3 &&
      rawRel.fees === 456.789 && rawRel.rng === 123456 &&
      dumped.ok && dumped.rel && dumped.rel.level === 3 && dumped.rel.attempts === 9 && dumped.rel.wins === 6 &&
      dumped.rel.fails === 3 && dumped.rel.fees === 456.789 && dumped.rel.rng === 123456;

    // 关闭 D3 的旧档存档（无 reliability 字段）→ 读档后无该字段
    const oldEnv = makeBundleEnv(); oldEnv.fresh(); oldEnv.run('save()');
    const oldRaw = oldEnv.run('__getItem(ZOOM.saveKey)');
    const newEnv = makeBundleEnv({ store: [['starharbor.save.v4', oldRaw]] });
    const oldLoaded = newEnv.run('loadRelRaw()');
    const oldOk = !!oldRaw && oldLoaded.ok === true && oldLoaded.rel === null;
    mkCheck('bundle.savePassthrough', wuOk && rtOk && oldOk, { w1, w2has: w2.has, w3has: w3.has, rawRel, dumped, oldOk, oldRawLen: oldRaw ? oldRaw.length : 0 });
  }

  // 6) 经济实测（开/关 D3，1h / 6h / 24h；新档初始现金 750 与场地一致）
  {
    const plan = FAST ? [3600] : [3600, 6 * 3600, 24 * 3600];
    const runEcon = (level) => {
      const env = makeBundleEnv();
      env.fresh();
      env.run('setCash(750)');
      if (level != null) {
        env.attachRel({ seed: 20251218 });
        env.run(`setRelLevel(${level})`);
      }
      const out = [];
      let prev = 0;
      for (const sec of plan) {
        env.setClock(BASE_CLOCK_MS + sec * 1000);
        env.run(`stepTicks(${ticks(sec - prev)})`);
        prev = sec;
        const b = env.brief();
        out.push({
          sec, cash: +(+b.cash).toFixed(2), revenue: +(+b.revenue).toFixed(2), spent: +(+b.spent).toFixed(2),
          launches: b.launches, flights: b.flights,
          level: b.rel ? b.rel.level : null, wins: b.rel ? b.rel.wins : null, fails: b.rel ? b.rel.fails : null,
          fees: b.rel ? +(+b.rel.fees).toFixed(2) : null, attempts: b.rel ? b.rel.attempts : null
        });
      }
      return out;
    };
    const levels = FAST ? [0] : [0, 5, 10];
    const off = runEcon(null);
    const econBy = {};
    const rows = [];
    for (const lvl of levels) {
      const on = runEcon(lvl);
      const levelRows = plan.map((sec, i) => {
        const a = off[i], b = on[i];
        const hours = sec / 3600;
        const launchRate = b.launches / hours;
        const incomePerH = b.revenue / hours;
        const feesPerH = (b.fees || 0) / hours;
        const attemptsPerH = b.attempts / hours;
        const eqCash = attemptsPerH > 0 ? (incomePerH / (relMod.rateAt(lvl) * T.feeFraction * attemptsPerH)) : null;
        return {
          sec, level: lvl, off: a, on: b,
          delta: {
            cash: +(b.cash - a.cash).toFixed(2),
            revenue: +(b.revenue - a.revenue).toFixed(2),
            launches: b.launches - a.launches,
            fails: b.fails, fees: b.fees,
            failRatePct: b.attempts - 3 > 0 ? +(((b.fails / (b.attempts - 3)) * 100).toFixed(2)) : 0,
            deltaRevenuePct: a.revenue > 0 ? +(((b.revenue - a.revenue) / a.revenue) * 100).toFixed(2) : 0,
            feesPerHour: +(feesPerH).toFixed(2),
            incomePerHour: +(incomePerH).toFixed(2),
            launchesPerHour: +(launchRate).toFixed(2),
            equilibriumCash: eqCash == null ? null : Math.round(eqCash)
          }
        };
      });
      econBy['L' + lvl] = levelRows;
      for (const r of levelRows) rows.push(r);
    }
    const lastOf = (lr) => lr[lr.length - 1];
    const monOk = Object.keys(econBy).every((k) => {
      const lr = econBy[k];
      const last = lastOf(lr);
      return lr.every((r) => r.on.attempts === r.on.wins + r.on.fails) &&
        last.on.cash <= last.off.cash && last.on.revenue <= last.off.revenue && last.on.cash > 0;
    }) &&
      lastOf(econBy.L0).on.fails > 0 && lastOf(econBy.L0).on.fees > 0 &&
      (!econBy.L5 || lastOf(econBy.L5).on.cash >= lastOf(econBy.L0).on.cash) &&
      (!econBy.L10 || lastOf(econBy.L10).on.cash >= lastOf(econBy.L5).on.cash);
    mkCheck('bundle.economyMeasure', monOk, {
      note: '开/关 D3 实测（新档现金 750、20Hz tick(true)、默认 8%/级 -0.6pp/3% 维修费/固定种子；L0/L5/L10 各 1h/6h/24h）；equilibriumCash 为按实测收入/发射频率/该等级失效率反推的现金均衡点，仅供 D0 数值评审',
      rows
    });
    econRowsRef = rows;
    econByRef = econBy;
  }
}

async function main() {
  if (!fs.existsSync(BUNDLE)) throw new Error('缺少 bundle: ' + BUNDLE);
  fs.mkdirSync(ART_DIR, { recursive: true });
  const t0 = Date.now();
  runModuleChecks();
  runBundleChecks();
  const elapsedMs = Date.now() - t0;
  const pass = checks.every((c) => c.ok);
  const report = {
    generatedAt: new Date().toISOString(),
    note: 'D3 发射失效率 + 可靠性工程验证：模块级（失效率曲线/维修费/新手保护/10 万次蒙特卡洛/独立 RNG/研发购买/旧档）+ bundle 集成（成功分支等价/失败分支/离线不判定/存档透传/经济实测）。',
    fast: FAST,
    bundle: { path: BUNDLE, bytes: fs.statSync(BUNDLE).size },
    track: relMod.TRACK,
    clockBaseMs: BASE_CLOCK_MS,
    stepHz: NS,
    durationMs: elapsedMs,
    checkCount: checks.length,
    passCount: checks.filter((c) => c.ok).length,
    pass,
    checks,
    economy: econRowsRef,
    economyByLevel: econByRef,
  };
  fs.writeFileSync(path.join(ART_DIR, 'd3-reliability-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`\nchecks: ${report.passCount}/${report.checkCount} PASS  elapsed ${elapsedMs} ms`);
  console.log('report: artifacts/d3/d3-reliability-report.json');
  if (econRowsRef) {
    console.log('\n经济实测（开/关 D3）：');
    for (const r of econRowsRef) {
      console.log(`  L${r.level} ${r.sec}s  off: cash=${r.off.cash} rev=${r.off.revenue} launches=${r.off.launches} | on: cash=${r.on.cash} rev=${r.on.revenue} launches=${r.on.launches} fails=${r.on.fails} fees=${r.on.fees} | delta cash=${r.delta.cash} rev%=${r.delta.deltaRevenuePct}% fees/h=${r.delta.feesPerHour} eqCash=${r.delta.equilibriumCash}`);
    }
  }
  if (!pass) {
    console.error('D3 RELIABILITY CHECKS FAILED');
    process.exit(1);
  }
  console.log('RESULT: PASS');
}

main().catch((e) => { console.error(e && e.stack ? e.stack : e); process.exit(2); });

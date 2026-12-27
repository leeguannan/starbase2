#!/usr/bin/env node
// M1-5 数值回归基线：在 Node vm 中用同一套宿主垫片分别运行
//   A) 原版 25 个脚本（PUB 源码，含 preamble 等价占位：UI 函数空操作 / hud 记账钩子 / Qb 占位元素）
//   B) 包内 bundle（minigame/js/orig/bundle.js，即 25 脚本补丁拼接后的成品）
// 两者在同存档/固定步长（20Hz，tick(true)）下推进并逐字段比对数值状态（容差 abs 1e-6 / rel 1e-9）。
//
// 场景：
//   fresh-24h-7d   新档：1h / 6h / 24h / 72h / 7d 检查点（并在 24h 导出存档 JSON 比对）
//   saved-24h      同存档续进：用 fresh 场景 24h 存档恢复到全新上下文，再推进 1h / 24h
//   buys-path      购买/建造路径：checkInstant/checkSpeed → 建造 CARGO → checkSpeed/walkSpeed/checkPay
//                  → extraSpeed/extraPay → 建造着陆场 → foodSpeed/foodPay → seatSpeed，逐阶段推进比对
//   offline        追赶/离线结算：60s 后 Bf(240)（追赶窗口上限），再 runOffline(3600) 比对
//
// 用法：node scripts/verify/numeric-baseline.mjs [--fast] [--pub <public 目录>]
//   --fast 仅跑缩短时长（1h 上限）的冒烟模式（不写 golden），默认跑完整 24h/7d 基线。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DEFAULT_PUB = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/main/assets/public';
const argOf = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const PUB = path.resolve(argOf('--pub', process.env.IRL_PUB || DEFAULT_PUB));
const FAST = process.argv.includes('--fast');
const BUNDLE = path.join(ROOT, 'minigame', 'js', 'orig', 'bundle.js');
const ART_DIR = path.join(ROOT, 'artifacts', 'm1');

// 与原版 index.html 加载顺序一致（与 scripts/m1/build-orig.mjs 的 FILES 相同，25 个）
const FILES = [
  'src/build-info.js', 'src/release-guard.js', 'src/save-ns.js', 'src/clock.js', 'src/pixi-perf.js',
  'src/meta.js', 'src/quests.js', 'src/config.js', 'src/rocket/config.js', 'src/rocket/systems.js',
  'src/util.js', 'src/registry.js', 'src/sim.js', 'src/rocket/sim.js', 'src/game.js',
  'src/rocket/tech.js', 'src/ladder.js', 'src/save.js', 'src/tiers/chip.js',
  'src/scene/core.js', 'src/scene/draw.js', 'src/scene/launch.js', 'src/scene/agents.js',
  'src/scene/frame.js', 'src/scene/fx.js',
];

const BASE_CLOCK_MS = 1766000000000; // 固定假时钟（2025-12-18 附近；仅用于让 Date.now 确定）
const TOL = { abs: 1e-6, rel: 1e-9 };
const NS = 20; // 原版固定步长 20Hz（xS = 1/20）
const ticks = (sec) => Math.round(sec * NS);

function loadSources() {
  const map = new Map();
  for (const f of FILES) {
    const abs = path.join(PUB, f);
    if (!fs.existsSync(abs)) throw new Error('缺少原版脚本: ' + abs);
    map.set(f, fs.readFileSync(abs, 'utf8'));
  }
  return map;
}

// ---------- 浏览器/宿主垫片（orig 与 bundle 共用同一套最小实现） ----------
function makeStyle() {
  return { setProperty() {}, getPropertyValue() { return ''; }, removeProperty() { return ''; } };
}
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
  qb.callouts.style.getPropertyValue = (n) => (n === '--ts' ? String(qb.callouts._ts || 1) : '');
  qb.fxl.style.getPropertyValue = (n) => (n === '--ts' ? String(qb.fxl._ts || 1) : '');
  return qb;
}

// 原版未随包的 UI 函数（ui/hud.js 等）在最小逻辑运行里等价于空操作 / 无金币记账钩子：
// 与 scripts/m1/build-orig.mjs 的 preamble 完全一致（LG 恒 false → 金额留在 sim.state.cash）。
const PREAMBLE_STUBS = `
OC = globalThis.OC = globalThis.OC || {};
var Aw = {}, _w = [];
var Qm = { on: true, pin: -1, forceCalm: false, saver: false, osLow: false, batLow: false, thermal: 0, level: 0, calm: false, motion: 1, target: 60, res: 0 };
var Qb = globalThis.__QB;
var $ = function () { return null; };
function Yw() {}
function OG() {}
function xG() { const a = ig.coins || []; let t = el.cashHeld || 0; for (let i = 0; i < a.length; i++) t += a[i].amt || 0; return t; }
function TG() { const t = el.sim && el.sim.state; if (!t) return; t.cash += xG(); el.cashHeld = 0; const a = ig.coins || []; for (let i = 0; i < a.length; i++) a[i].amt = 0; }
function LG() { return false; }
function yG(t) { const e = t.tickNet || 0; if (!LG()) { TG(); return; } if (e > 0) { el.cashHeld += e; t.cash -= e; } }
function showPopup() {} function HO() {} function Eb() {} function updateJobs() {} function Id() {}
function FG() {} function jO() {} function VC() {} function wT() {}
function jobFx() {} function GG() {} function emit() {}
`;

// 驱动代码：在 orig 与 bundle 两个上下文里逐字相同地执行（都以全局标识符访问原版函数/状态）。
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
  return snapshot();
}
function stepTicks(n) { for (let i = 0; i < n; i++) tick(true); }
function setCash(v) { el.sim.setCash(v); }
function actBuy(id, unit) {
  const st = el.sim.state;
  const before = st.cash;
  let r = false, err = null;
  try { r = el.sim.buy(id, unit || 0); } catch (e) { err = String(e && e.message || e); }
  return { id: id, unit: unit || 0, ok: !!r, err: err, cost: +(before - st.cash).toFixed(6), cash: +st.cash.toFixed(6) };
}
function actBuild(id, stage) {
  const st = el.sim.state;
  const before = st.cash;
  const cost = el.sim.buildCost(stage);
  let r = false, ro = false, err = null;
  try { r = el.sim.buy(id, 0); } catch (e) { err = 'buy:' + (e && e.message || e); }
  if (r) { try { ro = !!OCG.standOpened(id, cost); } catch (e2) { err = 'standOpened:' + (e2 && e2.message || e2); } }
  return { id: id, stage: stage, ok: !!r, opened: ro, err: err, cost: cost, diff: +(before - st.cash).toFixed(6), cash: +st.cash.toFixed(6) };
}
function saveRaw() { save(); return __getItem(ZOOM.saveKey); }
function restoreFrom(raw) {
  const sv = JSON.parse(raw);
  el.meta = wu(sv.meta);
  au(sv.tier, sv.S);
  el.job = Ny(sv.job);
  el.servedTotal = Math.max(0, +sv.served || 0);
  if (sv.srv) {
    el.srvBuf.set(sv.srv.buf);
    el.srvN = eF(sv.srv.n | 0, 0, el.srvBuf.length);
    el.srvHead = eF(sv.srv.head | 0, 0, el.srvBuf.length - 1);
  }
  el.U = XM(oS, sv.fired || {});
  el.N = $M(sv.need || null, rM(el.tier));
  el.reach = !!sv.reach;
  el.reachAt = typeof sv.reachAt === 'number' ? sv.reachAt : null;
  if (sv.inc) {
    el.incBuf.set(sv.inc.buf);
    el.incN = eF(sv.inc.n | 0, 0, el.incBuf.length);
    el.incHead = eF(sv.inc.head | 0, 0, el.incBuf.length - 1);
  }
  if (sv.incB) {
    el.incBufB.set(sv.incB.buf);
    el.boostExtra = isFinite(+sv.incB.extra) ? +sv.incB.extra : 0;
  } else {
    el.incBufB.set(el.incBuf);
  }
  el.isNew = new Set(Array.isArray(sv.isNew) ? sv.isNew : []);
  el.sel = eF(sv.sel | 0, 0, el.sim.state.units.length - 1);
  el.lifeBase = +sv.lifeBase || 0;
  el.tab = typeof sv.tab === 'string' ? sv.tab : 'gate';
  el.lastStep = typeof sv.lastStep === 'string' ? sv.lastStep : 'start';
  el.unitGhost = typeof sv.unitGhost === 'number' ? sv.unitGhost : -1;
  if (!sv.isNewNoStart) {
    const h = hS || [];
    for (let i = 0; i < h.length; i++) el.isNew.delete(h[i]);
  }
  el.claim = Zf(sv.claim);
  el.carry = sv.carry || 0;
  el.prevRig = sv.prevRig && sv.prevRig.tier < el.tier ? sv.prevRig : null;
  el.ladder = Um(sv.ladder);
  Gm(sv.q90);
  if (!(el.sim.state.shutdownLeft > 0)) { el.sim.state.shutdown = false; el.sim.state.shutdownLeft = 0; }
  ig.keyState = {};
  return { tier: el.tier, t: el.sim.state.t };
}
function runBf(sec) { Bf(sec); return snapshot(); }
function runOff(sec) { runOffline(sec); return snapshot(); }
function snapshot() {
  const st = el.sim.state;
  const out = {
    st: JSON.parse(JSON.stringify(st)),
    tier: el.tier, sel: el.sel, tab: el.tab, lastStep: el.lastStep,
    servedTotal: el.servedTotal, lifeBase: el.lifeBase, carry: +(+el.carry || 0).toFixed(6),
    job: el.job ? { index: el.job.index, served: el.job.served, n: el.job.best } : null,
    gems: (el.meta && el.meta.gems) | 0,
    metaFlags: el.meta && el.meta.flags ? JSON.parse(JSON.stringify(el.meta.flags)) : null,
    isNew: Array.from(el.isNew || []).sort(),
    tips: (el.tips || []).slice(0, 12),
    momentLogLen: (el.momentLog || []).length,
    momentLogTail: (el.momentLog || []).slice(-3),
    keyState: JSON.parse(JSON.stringify(ig.keyState || {})),
    incN: el.incN | 0, incHead: el.incHead | 0,
    incBuf: Array.from(el.incBuf || []).map((v) => +(+v).toFixed(6)),
    incBufB: Array.from(el.incBufB || []).map((v) => +(+v).toFixed(6)),
    boostExtra: +(+el.boostExtra || 0).toFixed(6),
    earn60: +(+incomeAvg(60, true)).toFixed(6),
    earn60B: +(+incomeAvg(60, false)).toFixed(6),
    servedAvg: (function () { try { return +(+incomeAvg(60, true)).toFixed(6); } catch (e) { return null; } })(),
    stageBuilt: {
      extra: !!el.sim.stageBuilt('extra'),
      food: !!el.sim.stageBuilt('food'),
      stage: !!el.sim.stageBuilt('stage'),
    },
    claim: el.claim ? JSON.parse(JSON.stringify(el.claim)) : null,
    saveWrites: __saveWrites(),
    saveChars: (__getItem(ZOOM.saveKey) || '').length,
  };
  return out;
}
`;

function makeEnv(kind, opts) {
  opts = opts || {};
  const store = new Map(opts.store || []);
  let clockMs = opts.clockMs || BASE_CLOCK_MS;
  const RealDate = Date;
  const ctx = {
    console,
    performance: { now: () => 0 },
    setTimeout: () => 0,
    clearTimeout() {},
    requestAnimationFrame: () => 0,
    cancelAnimationFrame() {},
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false }),
    navigator: { onLine: true },
    location: { search: '' },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    devicePixelRatio: 1,
    PIXI: {},
    Math, JSON, encodeURIComponent, decodeURIComponent, TextDecoder, TextEncoder, URL, Intl,
    __clockMs: clockMs,
    __QB: makeQb(),
    __store: store,
    __getItem: (k) => { const v = store.get(k); return v === undefined ? null : v; },
    __setItem: (k, v) => { store.set(String(k), String(v)); },
    __saveWrites: () => 0,
  };
  ctx.Date = class extends RealDate {
    constructor(...a) { if (a.length === 0) super(clockMs); else super(...a); }
    static now() { return clockMs; }
  };
  ctx.window = ctx; ctx.self = ctx;
  // vm 的 globalThis 自动指向 context 对象；显式设置以便 orig 脚本以 window/globalThis 访问同一对象
  ctx.OC = {};
  ctx.__setClock = (v) => { clockMs = v; ctx.__clockMs = v; };
  vm.createContext(ctx);
  vm.runInContext('globalThis.window = globalThis; globalThis.self = globalThis;', ctx);

  const ls = {
    getItem: (k) => { const v = store.get(String(k)); return v === undefined ? null : v; },
    setItem: (k, v) => { store.set(String(k), String(v)); },
    removeItem: (k) => { store.delete(String(k)); },
  };
  let saveWrites = 0;
  ctx.__saveWrites = () => saveWrites;
  if (kind === 'orig') {
    ctx.localStorage = {
      getItem: ls.getItem,
      setItem: (k, v) => { if (String(k).indexOf('save.v4') >= 0) saveWrites++; ls.setItem(k, v); },
      removeItem: ls.removeItem,
    }; // 原版时钟/存档/tech 直接走裸 localStorage
    ctx.document = {
      hidden: false, visibilityState: 'visible', addEventListener() {}, removeEventListener() {},
      querySelectorAll: () => [], getElementById: () => null,
      createElement: () => makePlaceholder('div'), createElementNS: () => ({}),
      documentElement: {}, body: { appendChild() {} },
    };
    ctx.ResizeObserver = class { observe() {} };
    // 原版 25 脚本前先注入与 bundle preamble 等价的未随包 UI 占位（见 PREAMBLE_STUBS）
    ctx.__QB = ctx.__QB;
    vm.runInContext(PREAMBLE_STUBS, ctx);
    const src = loadSources();
    for (const f of FILES) new vm.Script(src.get(f), { filename: f }).runInContext(ctx, { timeout: 8000 });
  } else {
    const ohStorage = {
      getItem: ls.getItem,
      setItem: (k, v) => { if (String(k).indexOf('save.v4') >= 0) saveWrites++; ls.setItem(k, v); },
      removeItem: ls.removeItem,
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
      dpr: 1, reducedMotion: false, storage: ohStorage, overlay: null, hidden: false,
      locationSearch: '', onLine: undefined, head: makePlaceholder('head'),
      css: { getPropertyValue: () => '' }, viewport: viewport, qb: ctx.__QB,
      el: makePlaceholder, byId: () => null, qsa: () => [],
      onResize() {}, onVisibility() {}, createCanvas: () => null, mainCanvas: null,
      resize() {}, setHidden() {},
    };
    const bundle = fs.readFileSync(BUNDLE, 'utf8');
    new vm.Script(bundle, { filename: 'bundle.js' }).runInContext(ctx, { timeout: 15000 });
    if (!ctx.OH.api) throw new Error('bundle 未导出 OH.api');
    // 给 bundle 上下文建立与 orig 同名的全局别名，使 DRIVER_SRC 逐字共用
    const aliases = [
      'el', 'ig', 'OCG', 'ZOOM', 'ou', 'xS', 'au', 'cC', 'tick', 'save', 'load', 'wu', 'Ny',
      'XM', '$M', 'rM', 'Um', 'Gm', 'Zf', 'Mm', 'jf', 'oS', 'hS', 'Bu', 'Au', 'eF',
      'runOffline', 'Bf', 'incomeAvg',
    ];
    vm.runInContext('var __api = OH.api;\n' + aliases.map((n) => `var ${n} = __api.${n};`).join('\n'), ctx);
  }
  // 原版时钟 OC.clock.now 固定到假时钟（两上下文一致，保证离线/存档时间确定）
  vm.runInContext('if (OC.clock) OC.clock.now = function () { return __clockMs; };', ctx);
  vm.runInContext(DRIVER_SRC, ctx);
  return {
    kind,
    ctx,
    store,
    run(code) { return vm.runInContext(code, ctx); },
    call(fn, ...args) {
      const payload = JSON.stringify(args);
      return vm.runInContext(`${fn}.apply(null, JSON.parse(${JSON.stringify(payload)}))`, ctx);
    },
    setClock(ms) { clockMs = ms; ctx.__clockMs = ms; },
    getClock() { return clockMs; },
  };
}

// ---------- 深度比对（数值容差 abs 1e-6 / rel 1e-9，其余严格相等） ----------
function deepDiff(a, b, out, p, tol) {
  if (out.length >= 40) return out;
  if (typeof a === 'number' && typeof b === 'number') {
    if (Number.isNaN(a) && Number.isNaN(b)) return out;
    if (a === b) return out;
    const diff = Math.abs(a - b);
    const rel = diff / Math.max(1, Math.abs(a), Math.abs(b));
    out.push({ p, a, b, diff });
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
    for (let i = 0; i < n; i++) deepDiff(a[i], b[i], out, p + '[' + i + ']', tol);
    return out;
  }
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  const sa = new Set(ka), sb = new Set(kb);
  for (const k of ka) if (!sb.has(k)) out.push({ p: p + '.' + k, a: a[k], b: undefined });
  for (const k of kb) if (!sa.has(k)) out.push({ p: p + '.' + k, a: undefined, b: b[k] });
  for (const k of ka) if (sb.has(k)) deepDiff(a[k], b[k], out, p + '.' + k, tol);
  return out;
}
function summarize(snap) {
  if (!snap || !snap.st) return null;
  return {
    t: +(snap.st.t || 0).toFixed(2), tick: snap.st.tick | 0,
    cash: +(+snap.st.cash || 0).toFixed(2), revenue: +(+snap.st.revenue || 0).toFixed(2),
    servedTotal: +(+snap.servedTotal || 0).toFixed(2), jobIndex: snap.job ? snap.job.index : null,
    gems: snap.gems, tier: snap.tier,
    shared: snap.st.shared, units: snap.st.units ? snap.st.units.length : 0,
    earn60: snap.earn60, saveWrites: snap.saveWrites, saveChars: snap.saveChars,
  };
}

const checks = [];
function compare(name, a, b, extra) {
  const mism = deepDiff(a, b, [], 'snap', TOL);
  let maxAbs = 0, maxRel = 0;
  for (const m of mism) {
    if (typeof m.diff === 'number') {
      maxAbs = Math.max(maxAbs, m.diff);
      const rel = m.diff / Math.max(1, Math.abs(m.a || 0), Math.abs(m.b || 0));
      maxRel = Math.max(maxRel, rel);
    }
  }
  const ok = mism.length === 0;
  checks.push({
    name, ok,
    detail: {
      mismatches: mism.length, maxAbsDiff: maxAbs, maxRelDiff: maxRel,
      first: mism.slice(0, 6),
      summaryA: summarize(a), summaryB: summarize(b),
      ...(extra ? { extra } : {}),
    },
  });
  const tag = ok ? 'PASS' : 'FAIL';
  const s = summarize(a);
  console.log(`[${tag}] ${name}` + (s ? `  t=${s.t} cash=${s.cash} served=${s.servedTotal}` : '') + (ok ? '' : `  diff=${mism.length}`));
  if (!ok) console.log('       first:', JSON.stringify(mism.slice(0, 3)));
  return ok;
}

function runScenarioFresh() {
  console.log('== 场景 A：新档固定步长（20Hz）1h / 6h / 24h / 72h / 7d ==');
  const orig = makeEnv('orig');
  const bund = makeEnv('bundle');
  orig.call('fresh'); bund.call('fresh');
  compare('fresh.init', orig.call('snapshot'), bund.call('snapshot'));
  const plan = FAST ? [3600] : [3600, 6 * 3600, 24 * 3600, 72 * 3600, 7 * 24 * 3600];
  let prev = 0;
  let saved24 = null;
  for (const sec of plan) {
    const n = ticks(sec - prev);
    orig.setClock(BASE_CLOCK_MS + sec * 1000);
    bund.setClock(BASE_CLOCK_MS + sec * 1000);
    const t0 = Date.now();
    orig.call('stepTicks', n);
    const msOrig = Date.now() - t0;
    const t1 = Date.now();
    bund.call('stepTicks', n);
    const msBund = Date.now() - t1;
    const a = orig.call('snapshot');
    const b = bund.call('snapshot');
    compare(`fresh.${sec}s`, a, b, { ticks: n, msOrig, msBund, stepSec: sec });
    if (sec === 24 * 3600) {
      const sa = orig.call('saveRaw');
      const sb = bund.call('saveRaw');
      let pa = null, pb = null;
      try { pa = JSON.parse(sa); } catch (e) { pa = null; }
      try { pb = JSON.parse(sb); } catch (e) { pb = null; }
      // meta.userId 是加载时用 Math.random 生成的 28 位随机 ID（每次新上下文都不同），不参与数值比对
      if (pa && pa.meta) pa.meta.userId = '<uid>';
      if (pb && pb.meta) pb.meta.userId = '<uid>';
      compare('fresh.24h.saveJson', pa, pb, { charsOrig: sa ? sa.length : 0, charsBundle: sb ? sb.length : 0 });
      saved24 = sa;
    }
    prev = sec;
  }
  return saved24;
}

function runScenarioSaved(saved) {
  console.log('== 场景 C：同存档续进（24h 存档恢复到全新上下文，再推进 1h / 24h） ==');
  // 用 orig 在 24h 生成的存档同时喂给两个新上下文（同存档；原版存档键 launchpad.save.v4，包内补丁后为 starharbor.save.v4）
  const savedObj = JSON.parse(saved);
  const orig = makeEnv('orig', { clockMs: savedObj.savedAt + 1000 });
  const bund = makeEnv('bundle', { clockMs: savedObj.savedAt + 1000 });
  const keyO = orig.run('ZOOM.saveKey');
  const keyB = bund.run('ZOOM.saveKey');
  orig.store.set(keyO, saved);
  bund.store.set(keyB, saved);
  // 读档（load() 校验 + 恢复），对应 venue.js bootOrig 的 restore 分支
  const loadAndRestore = (env) => env.run(`(function(){
    try {
      const t = load();
      if (!t) return { ok: false, why: 'load-null', key: ZOOM.saveKey, rawLen: (__getItem(ZOOM.saveKey) || '').length, keys: Object.keys((JSON.parse(__getItem(ZOOM.saveKey) || '{}'))).slice(0, 20) };
      el.meta = wu(t.meta);
      const r = restoreFrom(JSON.stringify(t));
      return { ok: true, r: r };
    } catch (e) { return { ok: false, why: String(e && e.stack || e) }; }
  })()`);
  const la = loadAndRestore(orig);
  const lb = loadAndRestore(bund);
  if (!la.ok || !lb.ok) {
    console.log('  load/restore probe:', JSON.stringify({ orig: la, bundle: lb }).slice(0, 800));
    compare('saved.restore', { ok: !!la.ok }, { ok: !!lb.ok }, { orig: la, bundle: lb });
    return;
  }
  compare('saved.restore', orig.call('snapshot'), bund.call('snapshot'), { loadedOrig: !!la.ok, loadedBundle: !!lb.ok });
  let prev = savedObj.S && savedObj.S.t ? savedObj.S.t : 0;
  const baseT = savedObj.savedAt;
  for (const delta of FAST ? [3600] : [3600, 24 * 3600]) {
    orig.setClock(baseT + delta * 1000);
    bund.setClock(baseT + delta * 1000);
    orig.call('stepTicks', ticks(delta));
    bund.call('stepTicks', ticks(delta));
    compare(`saved.+${delta}s`, orig.call('snapshot'), bund.call('snapshot'), { deltaSec: delta });
    prev += delta;
  }
}

function runScenarioBuys() {
  console.log('== 场景 B：购买/建造路径（checkInstant/checkSpeed → CARGO → 分项卡 → 发射塔卡 → 着陆场 → seatSpeed） ==');
  const orig = makeEnv('orig');
  const bund = makeEnv('bundle');
  orig.call('fresh'); bund.call('fresh');
  let sec = 0;
  const advance = (len) => {
    sec += len;
    orig.setClock(BASE_CLOCK_MS + sec * 1000);
    bund.setClock(BASE_CLOCK_MS + sec * 1000);
    orig.call('stepTicks', ticks(len));
    bund.call('stepTicks', ticks(len));
  };
  const both = (code, ...args) => {
    const a = orig.call(code, ...args);
    const b = bund.call(code, ...args);
    return [a, b];
  };

  // 阶段 1：工厂卡两张
  both('setCash', 6000);
  const [b1a, b1b] = both('actBuy', 'checkInstant', 0);
  const [b2a, b2b] = both('actBuy', 'checkSpeed', 0);
  advance(600);
  let sa = orig.call('snapshot'), sb = bund.call('snapshot');
  compare('buys.phase1.factory', sa, sb, { actions: [b1a, b2a, b1b, b2b] });

  // 阶段 2：建造 CARGO（extraBuild）+ 货舱分项卡
  both('setCash', 30000);
  const [b3a, b3b] = both('actBuild', 'extraBuild', 'extra');
  const [b4a, b4b] = both('actBuy', 'checkSpeed', 0);
  const [b5a, b5b] = both('actBuy', 'walkSpeed', 0);
  const [b6a, b6b] = both('actBuy', 'checkPay', 0);
  advance(600);
  compare('buys.phase2.cargo', orig.call('snapshot'), bund.call('snapshot'), { actions: [b3a, b4a, b5a, b6a, b3b, b4b, b5b, b6b] });

  // 阶段 3：发射塔卡（extraSpeed / extraPay）
  both('setCash', 60000);
  const [b7a, b7b] = both('actBuy', 'extraSpeed', 0);
  const [b8a, b8b] = both('actBuy', 'extraPay', 0);
  const [b9a, b9b] = both('actBuy', 'extraPay', 0);
  advance(600);
  compare('buys.phase3.tower', orig.call('snapshot'), bund.call('snapshot'), { actions: [b7a, b8a, b9a, b7b, b8b, b9b] });

  // 阶段 4：建造着陆场（foodBuild）+ foodSpeed / foodPay
  both('setCash', 300000);
  const [b10a, b10b] = both('actBuild', 'foodBuild', 'food');
  const [b11a, b11b] = both('actBuy', 'foodSpeed', 0);
  const [b12a, b12b] = both('actBuy', 'foodPay', 0);
  advance(1200);
  compare('buys.phase4.landing', orig.call('snapshot'), bund.call('snapshot'), { actions: [b10a, b11a, b12a, b10b, b11b, b12b] });

  // 阶段 5：seatSpeed 与继续加发射塔卡
  both('setCash', 1000000);
  const [b13a, b13b] = both('actBuy', 'seatSpeed', 0);
  const [b14a, b14b] = both('actBuy', 'extraSpeed', 0);
  const [b15a, b15b] = both('actBuy', 'extraPay', 1);
  advance(2400);
  compare('buys.phase5.seat', orig.call('snapshot'), bund.call('snapshot'), { actions: [b13a, b14a, b15a, b13b, b14b, b15b] });
}

function runScenarioOffline() {
  console.log('== 场景 D：追赶 Bf(240) 与离线 runOffline(3600) ==');
  const orig = makeEnv('orig');
  const bund = makeEnv('bundle');
  // 从同一份 60s 新档状态出发
  orig.call('fresh'); bund.call('fresh');
  orig.call('stepTicks', ticks(60)); bund.call('stepTicks', ticks(60));
  compare('offline.after60s', orig.call('snapshot'), bund.call('snapshot'));
  orig.setClock(BASE_CLOCK_MS + 300 * 1000);
  bund.setClock(BASE_CLOCK_MS + 300 * 1000);
  const a1 = { snap: orig.call('runBf', 240) };
  const b1 = { snap: bund.call('runBf', 240) };
  compare('offline.Bf240', a1.snap, b1.snap);
  orig.setClock(BASE_CLOCK_MS + 4000 * 1000);
  bund.setClock(BASE_CLOCK_MS + 4000 * 1000);
  const a2 = orig.call('runOff', 3600);
  const b2 = bund.call('runOff', 3600);
  compare('offline.runOffline3600', a2, b2);
}

async function main() {
  if (!fs.existsSync(BUNDLE)) throw new Error('缺少 bundle: ' + BUNDLE);
  fs.mkdirSync(ART_DIR, { recursive: true });
  const t0 = Date.now();
  const saved24 = runScenarioFresh();
  if (saved24) runScenarioSaved(saved24);
  runScenarioBuys();
  runScenarioOffline();
  const elapsedMs = Date.now() - t0;
  const pass = checks.every((c) => c.ok);
  const report = {
    generatedAt: new Date().toISOString(),
    note: 'M1-5 数值回归基线：Node vm 固定步长（20Hz，tick(true)）对比原版 25 脚本（PUB 源码 + 等价 preamble 占位）与包内 bundle（minigame/js/orig/bundle.js）；容差 abs<=1e-6 / rel<=1e-9；无 DOM/PIXI 渲染调用，仅逻辑数值。',
    fast: FAST,
    pub: PUB,
    bundle: {
      path: BUNDLE,
      bytes: fs.statSync(BUNDLE).size,
    },
    tolerance: TOL,
    clockBaseMs: BASE_CLOCK_MS,
    stepHz: NS,
    scenarios: ['fresh-24h-7d', 'saved-24h', 'buys-path', 'offline'],
    durationMs: elapsedMs,
    checkCount: checks.length,
    passCount: checks.filter((c) => c.ok).length,
    pass,
    checks,
  };
  fs.writeFileSync(path.join(ART_DIR, 'numeric-baseline-report.json'), JSON.stringify(report, null, 2) + '\n');
  if (!FAST) {
    // 固化金标准：通过时把原版检查点值存为 golden（供后续快速回归比对）
    const golden = {};
    for (const c of checks) if (c.detail && c.detail.summaryA) golden[c.name] = c.detail.summaryA;
    fs.writeFileSync(path.join(ART_DIR, 'numeric-golden.json'), JSON.stringify({ generatedAt: report.generatedAt, tolerance: TOL, checkpoints: golden }, null, 2) + '\n');
  }
  console.log(`\nchecks: ${report.passCount}/${report.checkCount} PASS  elapsed ${elapsedMs} ms`);
  console.log('report: artifacts/m1/numeric-baseline-report.json');
  if (!pass) {
    console.error('NUMERIC BASELINE FAILED');
    process.exit(1);
  }
  console.log('RESULT: PASS');
}

main().catch((e) => { console.error(e && e.stack ? e.stack : e); process.exit(2); });

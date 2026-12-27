'use strict';
// D3 发射失效率与可靠性科技（独立 gameplay 模块，不改原版经济公式）。
//
// 接入方式：bundle 在发射结算分支（src/rocket/sim.js 的 V() 内 a.pad===2 倒计时完成处）之前调用
//   OH.relFail(n, e, a, t, c)，返回 true 时由 bundle 走失败分支（不结算本次发射收益），返回 false 走原成功分支。
//   只有实时 tick（tick(true) 传入统计对象 o）才判定；离线/追赶（tick(false) / advance() / Bf）不判定、不扣费。
//
// 默认数值（D0 数值评审可调，集中在 TRACK）：
//   - 基础失效率 8%，可靠性工程 10 级，每级 -0.6 个百分点，下限 2%；
//   - 维修费 = min(当前现金, 当前现金 × 3%)，现金不为负，不扣其他资产；
//   - 新手保护：新档前 3 次正式发射失效率按 0% 处理（旧档无 reliability 字段时按已发射次数补足保护消耗）；
//   - 独立 RNG 流（mulberry32，uint32 状态保存在 meta.reliability.rng），不触碰原版 sim 的 rnd/deck 与 Math.random。
//
// 存档：字段挂在 el.meta.reliability（随原版主存档 JSON 保存/恢复；旧档无字段默认 0 级）。
// 约束：无 DOM/BOM、无 eval/new Function、金额不在本模块格式化（UI 一律走 core/money.js）。

const SAVE_VERSION = 1;

// 默认参数（集中配置，调参只改这里；修改 costs 长度时需保持 maxLevel 一致）
const TRACK = {
  baseRate: 0.08,
  step: 0.006,
  minRate: 0.02,
  maxLevel: 10,
  feeFraction: 0.03,
  protectLaunches: 3,
  // 可靠性工程每级成本（现金；level 1..10，独立费用曲线）
  costs: [15000, 40000, 95000, 220000, 500000, 1100000, 2400000, 5200000, 11000000, 22000000],
  toastMs: 3000,
  shakeMs: 600,
  // 失败原因（按失败次数轮换，不额外消耗随机数）
  reasons: ['引擎熄火', '燃料管路泄漏', '航电故障', '姿态控制异常']
};

function isNum(v) { return typeof v === 'number' && isFinite(v); }
function round6(v) { return Math.round((+v || 0) * 1e6) / 1e6; }

function clampLevel(level) {
  let n = Math.floor(+level || 0);
  if (!isFinite(n)) n = 0;
  if (n < 0) n = 0;
  if (n > TRACK.maxLevel) n = TRACK.maxLevel;
  return n;
}

// 当前失效率（0–1 比例；clamp 到 [minRate, baseRate]；-0.6pp/级）
function rateAt(level) {
  const lvl = clampLevel(level);
  let r = TRACK.baseRate - TRACK.step * lvl;
  if (r < TRACK.minRate) r = TRACK.minRate;
  if (r > TRACK.baseRate) r = TRACK.baseRate;
  return round6(r);
}

// 下一级失效率（满级返回 null）
function nextRate(level) {
  const lvl = clampLevel(level);
  if (lvl >= TRACK.maxLevel) return null;
  return rateAt(lvl + 1);
}

// 下一级研发成本（满级返回 null）
function costFor(level) {
  const lvl = clampLevel(level);
  if (lvl >= TRACK.maxLevel) return null;
  const c = TRACK.costs[lvl];
  return isNum(c) && c > 0 ? c : null;
}

// 维修费 = min(当前现金, 当前现金 × 3%)；现金 <= 0 或非数时为 0
function feeFor(cash) {
  const c = +cash;
  if (!(c > 0) || !isFinite(c)) return 0;
  const f = c * TRACK.feeFraction;
  return f < c ? f : c;
}

// 失效率百分比文本：8% / 7.4% / 2%（避免 toFixed；一位小数，整数不带小数）
function percentText(rate) {
  const p = Math.round((+rate || 0) * 1000) / 10;
  return String(p) + '%';
}

function seedFrom(opts) {
  if (opts && isNum(opts.seed)) {
    const s = opts.seed >>> 0;
    return s || 0x9E3779B9;
  }
  let s = 0;
  try { s = (Math.random() * 4294967296) >>> 0; } catch (e) { s = 0; }
  if (!s) {
    let t = 0;
    try { t = (typeof opts.now === 'function' ? Math.floor(opts.now()) : Date.now()) >>> 0; } catch (e2) { t = 0; }
    s = t || 0x9E3779B9;
  }
  return s >>> 0;
}

// 归一化存档字段（白名单 + 上下界；raw 缺失时按已发射次数补足新手保护消耗）
function normalize(raw, opts) {
  opts = opts || {};
  const r = raw && typeof raw === 'object' ? raw : null;
  const seed = seedFrom(opts);
  const out = {
    v: SAVE_VERSION,
    level: r ? clampLevel(r.level) : 0,
    attempts: r ? Math.max(0, Math.floor(+r.attempts || 0)) : 0,
    wins: r ? Math.max(0, Math.floor(+r.wins || 0)) : 0,
    fails: r ? Math.max(0, Math.floor(+r.fails || 0)) : 0,
    fees: r ? Math.max(0, isNum(+r.fees) ? +r.fees : 0) : 0,
    rng: r && isNum(+r.rng) ? (+r.rng >>> 0) : seed
  };
  if (!r) {
    const launches = Math.max(0, Math.floor(+opts.launches || 0));
    out.attempts = Math.min(TRACK.protectLaunches, launches);
  }
  return out;
}

function create(opts) {
  opts = opts || {};
  const getMeta = typeof opts.getMeta === 'function' ? opts.getMeta : function () { return null; };
  const getState = typeof opts.getState === 'function' ? opts.getState : function () { return null; };
  const nowFn = typeof opts.now === 'function' ? opts.now : function () { return Date.now(); };
  const onChange = typeof opts.onChange === 'function' ? opts.onChange : null;

  let enabled = opts.enabled !== false;
  let randomFn = typeof opts.random === 'function' ? opts.random : null;
  let lastFail = null;
  let lastFailSeq = 0;

  function readRaw() {
    try {
      const meta = getMeta();
      if (meta && meta.reliability && typeof meta.reliability === 'object') return meta.reliability;
    } catch (e) { /* ignore */ }
    return null;
  }

  let st = normalize(readRaw(), { seed: opts.seed, now: nowFn, launches: opts.launches });

  // 保证 meta.reliability 指向当前状态对象（外部替换 el.meta 时重新挂接）
  function attach() {
    try {
      const meta = getMeta();
      if (meta && meta.reliability !== st) meta.reliability = st;
    } catch (e) { /* ignore */ }
    return st;
  }
  attach();

  // D14：当前失效率等级读取注入的 research.levelOf('reliability')；
  // 未注入时回退旧档 meta.reliability.level（旧档迁移在 venue 装配阶段完成）。
  const getRelLevel = typeof opts.getReliabilityLevel === 'function' ? opts.getReliabilityLevel : null;
  function currentLevel() {
    if (getRelLevel) {
      try {
        const v = +getRelLevel();
        if (isNum(v)) return clampLevel(v);
      } catch (e) { /* 注入回调失败回退旧字段 */ }
    }
    const s = attach();
    return clampLevel(s.level);
  }

  function notify(kind, payload) {
    if (!onChange) return;
    try { onChange(kind, payload); } catch (e) { /* ignore */ }
  }

  // 独立 RNG：mulberry32（使用 st.rng 作为 32 位状态）
  function draw() {
    if (randomFn) return +randomFn();
    const s = attach();
    s.rng = (s.rng + 0x6D2B79F5) >>> 0;
    let t = s.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function protectLeft() {
    const s = attach();
    return Math.max(0, TRACK.protectLaunches - (s.attempts | 0));
  }

  // 发射判定入口（bundle 在发射结算分支之前调用）：
  //   返回 true = 本次发射失败（bundle 走失败分支：不 launches++/不发 flight/不发 orbit 收益）；
  //   返回 false = 成功（bundle 走原成功分支，公式与数值不变）。
  function onLaunch(simState, unit, model, index) {
    if (!enabled) return false;
    const s = attach();
    const stt = simState || getState();
    if (protectLeft() > 0) {
      // 新手保护：前 3 次正式发射 0% 失效率（不消耗独立随机流）
      s.attempts = (s.attempts | 0) + 1;
      s.wins = (s.wins | 0) + 1;
      return false;
    }
    const roll = draw();
    s.attempts = (s.attempts | 0) + 1;
    if (roll < rateAt(currentLevel())) {
      s.fails = (s.fails | 0) + 1;
      const fee = feeFor(stt ? stt.cash : 0);
      if (stt && fee > 0) stt.cash = Math.max(0, (+stt.cash || 0) - fee);
      s.fees = round6((+s.fees || 0) + fee);
      lastFailSeq++;
      lastFail = {
        seq: lastFailSeq,
        fee: fee,
        reason: TRACK.reasons[(s.fails - 1) % TRACK.reasons.length],
        at: nowFn(),
        attempt: s.attempts | 0
      };
      notify('fail', lastFail);
      return true;
    }
    s.wins = (s.wins | 0) + 1;
    return false;
  }

  // D14：升级链并入 research.js 槽位研究引擎，不再即时扣现金升级。
  // 保留 buy() 方法仅为旧调用方兼容：一律拒绝且不产生任何现金/等级变更。
  function buy() {
    return { ok: false, reason: 'merged', level: currentLevel(), cost: null };
  }

  function snapshot() {
    const s = attach();
    const state = getState();
    const cash = state ? (+state.cash || 0) : 0;
    const lvl = currentLevel();
    const rate = rateAt(lvl);
    const next = nextRate(lvl);
    const cost = costFor(lvl);
    const age = lastFail ? Math.max(0, nowFn() - lastFail.at) : 0;
    return {
      enabled: enabled,
      level: lvl, maxLevel: TRACK.maxLevel,
      rate: rate, rateText: percentText(rate),
      nextRate: next, nextRateText: next == null ? null : percentText(next),
      cost: cost, can: cost != null && cash >= cost,
      protectLeft: protectLeft(),
      protected: protectLeft() > 0,
      attempts: s.attempts | 0, wins: s.wins | 0, fails: s.fails | 0, fees: round6(s.fees),
      lastFail: lastFail ? {
        seq: lastFail.seq, fee: round6(lastFail.fee), reason: lastFail.reason,
        at: lastFail.at, ageMs: age, attempt: lastFail.attempt
      } : null,
      lastFailSeq: lastFailSeq,
      toastActive: !!(lastFail && age < TRACK.toastMs),
      rng: s.rng >>> 0
    };
  }

  return {
    onLaunch: onLaunch,
    buy: buy,
    snapshot: snapshot,
    rate: function () { return rateAt(currentLevel()); },
    nextRate: function () { return nextRate(currentLevel()); },
    cost: function () { return costFor(currentLevel()); },
    level: currentLevel,
    protectLeft: protectLeft,
    // 测试/运维接缝：禁用判定、注入随机源（不传参恢复内置 mulberry32）
    setEnabled: function (v) { enabled = v !== false; },
    isEnabled: function () { return enabled; },
    setRandom: function (fn) { randomFn = typeof fn === 'function' ? fn : null; },
    clearRandom: function () { randomFn = null; },
    state: function () { return attach(); }
  };
}

module.exports = {
  TRACK: TRACK,
  SAVE_VERSION: SAVE_VERSION,
  clampLevel: clampLevel,
  rateAt: rateAt,
  nextRate: nextRate,
  costFor: costFor,
  feeFor: feeFor,
  percentText: percentText,
  normalize: normalize,
  create: create
};

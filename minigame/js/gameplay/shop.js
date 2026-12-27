'use strict';
// D6 商店 / 广告激励中心核心模块：每日免费宝石 / 看视频得宝石 / 看视频得现金 / 看视频 2× 收入增益。
//
// 数值来源（原版 OC.META.shop / OC.META.ads，均与原版一致）：
//   - dailyGems 3：每日 1 次免费领取；
//   - gems_ad 8 宝石 × 3 次/日（placement: shop_gems_ad）；
//   - cash_ad 5 分钟收益（下限 150 × 场地货币倍率）× 3 次/日（placement: shop_cash_ad）；
//     奖励公式沿用原版 J(item, cashPerSec) = floor(max(floor * moneyScale, cashPerSec * minutes * 60))，
//     cashPerSec 取原版 Fu() = max(0, incomeAvg(60, true)) + fleetRate；
//   - ads.incomeBoostSec 300（每次 +5 分钟 2× 收入）、ads.incomeBoostMaxSec 1200（最多叠加 20 分钟）（placement: income_boost）。
// 广告次数上限与 Mock/真位通道由 platform/ads.js 按 placement 统一管理（每日计数见 ads.snapshot().caps）；
// 本模块只负责发奖与存档归一化：
//   - 每日领取记录：el.meta.flags.shopDaily = { day:'YYYY-MM-DD', at:<ms> }（bundle wu() flags 透传 → 随主存档落盘）；
//   - 宝石：el.meta.gems；现金：el.sim.state.cash；2× 收入：el.meta.boosts.adLeft + 回调 applyBoost()（原版 Tu()）。
// 只做广告激励，不含任何内购 / SKU / 去广告权益。
// 约束：无 DOM/BOM、无 eval/new Function、无 Math.random、不格式化金额（界面文案走 ui-i18n.js + core/money.js）。

const SAVE_VERSION = 1;
const DAILY_GEMS = 3;
const GEMS_AD = 8;
const GEMS_AD_PER_DAY = 3;
const CASH_AD_MINUTES = 5;
const CASH_AD_FLOOR = 150;
const CASH_AD_PER_DAY = 3;
const BOOST_SEC = 300;
const BOOST_MAX_SEC = 1200;
const PLACEMENT_GEMS = 'shop_gems_ad';
const PLACEMENT_CASH = 'shop_cash_ad';
const PLACEMENT_BOOST = 'income_boost';
// D14：宝石兑现金包（本地货币购买，非广告、非内购）
const GEMS_PACKS = [
  { id: 'cash_m', gems: 60, minutes: 60, floor: 1800 },
  { id: 'cash_l', gems: 180, minutes: 240, floor: 7200 }
];

function isNum(v) { return typeof v === 'number' && isFinite(v); }
function pad2(n) { return n < 10 ? '0' + n : '' + n; }

// 本地自然日键（与原版每日重置口径一致：本地 0 点）
function dateKeyOf(ts) {
  const d = new Date(isNum(+ts) ? +ts : Date.now());
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

function create(opts) {
  opts = opts || {};
  const getMeta = typeof opts.getMeta === 'function' ? opts.getMeta : function () { return null; };
  const getSim = typeof opts.getSim === 'function' ? opts.getSim : function () { return null; };
  const nowFn = typeof opts.now === 'function' ? opts.now : function () { return Date.now(); };
  const applyBoost = typeof opts.applyBoost === 'function' ? opts.applyBoost : null;
  const cashPerSecFn = typeof opts.cashPerSec === 'function' ? opts.cashPerSec : function () { return 0; };
  const moneyScaleFn = typeof opts.moneyScale === 'function' ? opts.moneyScale : function () { return 1; };
  const capsFn = typeof opts.caps === 'function' ? opts.caps : null;
  const onChange = typeof opts.onChange === 'function' ? opts.onChange : null;

  const cfg = {
    dailyGems: DAILY_GEMS, gemsAd: GEMS_AD, gemsAdPerDay: GEMS_AD_PER_DAY,
    cashMinutes: CASH_AD_MINUTES, cashFloor: CASH_AD_FLOOR, cashPerDay: CASH_AD_PER_DAY,
    boostSec: BOOST_SEC, boostMaxSec: BOOST_MAX_SEC
  };
  if (opts.config && typeof opts.config === 'object') {
    for (const k in cfg) {
      if (Object.prototype.hasOwnProperty.call(cfg, k) && isNum(+opts.config[k]) && +opts.config[k] > 0) cfg[k] = +opts.config[k];
    }
  }
  let gemsPacks = GEMS_PACKS.map(function (p) { return { id: p.id, gems: p.gems, minutes: p.minutes, floor: p.floor }; });
  if (Array.isArray(opts.cashPacks) && opts.cashPacks.length) {
    const list = [];
    for (let i = 0; i < opts.cashPacks.length; i++) {
      const p = opts.cashPacks[i];
      if (!p || typeof p.id !== 'string') continue;
      list.push({
        id: p.id,
        gems: Math.max(1, Math.floor(num2(p.gems, 1))),
        minutes: Math.max(1, Math.floor(num2(p.minutes, 60))),
        floor: Math.max(1, Math.floor(num2(p.floor, 1)))
      });
    }
    if (list.length) gemsPacks = list;
  }

  function num2(v, d) { const n = +v; return isNum(n) && n > 0 ? n : d; }

  function notify(kind, detail) {
    if (!onChange) return;
    try { onChange(kind, detail || null); } catch (e) { /* 宿主诊断失败不影响发奖 */ }
  }

  // 每日领取记录（el.meta.flags.shopDaily；flags 由 bundle wu() 透传）
  function dailyState(meta) {
    const flags = meta && meta.flags && typeof meta.flags === 'object' ? meta.flags : null;
    const cur = flags && flags.shopDaily && typeof flags.shopDaily === 'object' ? flags.shopDaily : null;
    const day = cur && typeof cur.day === 'string' ? cur.day : '';
    const at = cur && isNum(+cur.at) && +cur.at > 0 ? Math.floor(+cur.at) : 0;
    return { day: day, at: at };
  }

  function capsOf(placement, fallbackPerDay) {
    let c = null;
    if (capsFn) {
      try { c = capsFn(placement); } catch (e) { c = null; }
    }
    if (c && typeof c === 'object') {
      const perDay = isNum(+c.perDay) ? Math.max(0, Math.floor(+c.perDay)) : fallbackPerDay;
      const used = isNum(+c.used) ? Math.max(0, Math.floor(+c.used)) : (isNum(+c.left) ? Math.max(0, perDay - Math.floor(+c.left)) : 0);
      const left = isNum(+c.left) ? Math.max(0, Math.floor(+c.left)) : Math.max(0, perDay - used);
      return { perDay: perDay, used: used, left: left };
    }
    return { perDay: fallbackPerDay, used: 0, left: fallbackPerDay };
  }

  function cashPerSec() {
    let v = 0;
    try { v = +cashPerSecFn(); } catch (e) { v = 0; }
    return isNum(v) && v > 0 ? v : 0;
  }

  function moneyScale() {
    let s = 1;
    try { s = +moneyScaleFn(); } catch (e) { s = 1; }
    return isNum(s) && s > 0 ? s : 1;
  }

  function cashReward(cpsOverride) {
    const cps = (cpsOverride != null && isNum(+cpsOverride)) ? Math.max(0, +cpsOverride) : cashPerSec();
    const floor = Math.max(1, Math.floor(cfg.cashFloor * moneyScale()));
    return Math.floor(Math.max(floor, cps * cfg.cashMinutes * 60));
  }

  function packReward(p) {
    const floor = Math.max(1, Math.floor(p.floor * moneyScale()));
    return Math.floor(Math.max(floor, cashPerSec() * p.minutes * 60));
  }

  function boostLeft() {
    const meta = getMeta();
    const boosts = meta && meta.boosts && typeof meta.boosts === 'object' ? meta.boosts : null;
    const v = boosts ? +boosts.adLeft : 0;
    return isNum(v) && v > 0 ? v : 0;
  }

  function status() {
    const meta = getMeta() || {};
    const today = dateKeyOf(nowFn());
    const ds = dailyState(meta);
    const gems = Math.max(0, Math.floor(+meta.gems || 0));
    const gc = capsOf(PLACEMENT_GEMS, cfg.gemsAdPerDay);
    const cc = capsOf(PLACEMENT_CASH, cfg.cashPerDay);
    const left = boostLeft();
    return {
      day: today,
      gems: gems,
      daily: {
        gems: cfg.dailyGems, claimed: ds.day === today, claimedDay: ds.day, claimedAt: ds.at
      },
      gemsAd: {
        placement: PLACEMENT_GEMS, gems: cfg.gemsAd,
        perDay: gc.perDay, used: Math.min(gc.used, gc.perDay), left: gc.left
      },
      cashAd: {
        placement: PLACEMENT_CASH, minutes: cfg.cashMinutes, floor: Math.floor(cfg.cashFloor * moneyScale()),
        perDay: cc.perDay, used: Math.min(cc.used, cc.perDay), left: cc.left, reward: cashReward()
      },
      boost: {
        placement: PLACEMENT_BOOST, sec: cfg.boostSec, maxSec: cfg.boostMaxSec,
        left: Math.round(left * 10) / 10, leftSec: Math.round(left),
        active: left > 0, full: left >= cfg.boostMaxSec - 0.5
      },
      cashPacks: gemsPacks.map(function (p) {
        return { id: p.id, gems: p.gems, minutes: p.minutes, reward: packReward(p) };
      })
    };
  }

  // 每日免费宝石：每个本地自然日 1 次（写入 flags.shopDaily，随主存档落盘）
  function claimDaily() {
    const meta = getMeta();
    if (!meta || typeof meta !== 'object') return { ok: false, reason: 'no-meta' };
    const today = dateKeyOf(nowFn());
    const ds = dailyState(meta);
    if (ds.day === today) return { ok: false, reason: 'claimed', gems: Math.max(0, Math.floor(+meta.gems || 0)) };
    if (!meta.flags || typeof meta.flags !== 'object') meta.flags = {};
    const add = Math.max(1, Math.floor(cfg.dailyGems));
    meta.gems = Math.max(0, Math.floor(+meta.gems || 0)) + add;
    meta.flags.shopDaily = { day: today, at: Math.floor(nowFn()) };
    const res = { ok: true, kind: 'shopDaily', added: add, gems: meta.gems, day: today };
    notify('daily', res);
    return res;
  }

  // 看视频得宝石（shop_gems_ad）：广告已成功返回 rewarded 后由 UI 层调用
  function grantGemsAd() {
    const meta = getMeta();
    if (!meta || typeof meta !== 'object') return { ok: false, reason: 'no-meta' };
    const add = Math.max(1, Math.floor(cfg.gemsAd));
    meta.gems = Math.max(0, Math.floor(+meta.gems || 0)) + add;
    const res = { ok: true, kind: 'shopGemsAd', added: add, gems: meta.gems };
    notify('gemsAd', res);
    return res;
  }

  // 看视频得现金（shop_cash_ad）：现金直接加到 sim.state.cash（与原版 addCash 同一落点）
  function grantCashAd(cpsOverride) {
    const sim = getSim();
    if (!sim || !sim.state || typeof sim.state.cash !== 'number') return { ok: false, reason: 'no-sim' };
    const reward = cashReward(cpsOverride);
    if (!(reward > 0)) return { ok: false, reason: 'bad-reward' };
    sim.state.cash += reward;
    const res = { ok: true, kind: 'shopCashAd', added: reward, cash: sim.state.cash };
    notify('cashAd', res);
    return res;
  }

  // 看视频得 2× 收入增益（income_boost）：adLeft + 5 分钟，最多叠加 20 分钟；随后调用原版 Tu() 重算 el.econBX
  function grantBoost() {
    const meta = getMeta();
    if (!meta || typeof meta !== 'object') return { ok: false, reason: 'no-meta' };
    const cur = boostLeft();
    if (cur >= cfg.boostMaxSec - 0.5) return { ok: false, reason: 'full', left: Math.round(cur), leftSec: Math.round(cur) };
    if (!meta.boosts || typeof meta.boosts !== 'object') meta.boosts = { adLeft: 0, packLeft: 0 };
    const next = Math.min(cfg.boostMaxSec, cur + cfg.boostSec);
    meta.boosts.adLeft = next;
    if (applyBoost) {
      try { applyBoost(); } catch (e) { /* 原版 Tu 重算失败不回滚计时（下一帧 tick 仍会按 el.econBX 走原版逻辑） */ }
    }
    const res = { ok: true, kind: 'shopBoost', added: Math.round(cfg.boostSec), left: Math.round(next * 10) / 10, leftSec: Math.round(next) };
    notify('boost', res);
    return res;
  }

  return {
    id: 'shop',
    version: SAVE_VERSION,
    placements: { gems: PLACEMENT_GEMS, cash: PLACEMENT_CASH, boost: PLACEMENT_BOOST },
    dateKey: dateKeyOf,
    cashReward: cashReward,
    status: status,
    claimDaily: claimDaily,
    grantGemsAd: grantGemsAd,
    grantCashAd: grantCashAd,
    grantBoost: grantBoost,
    buyCashPack: function (packId) {
      const meta = getMeta();
      if (!meta || typeof meta !== 'object') return { ok: false, reason: 'no-meta' };
      let p = null;
      for (let i = 0; i < gemsPacks.length; i++) if (gemsPacks[i].id === packId) p = gemsPacks[i];
      if (!p) return { ok: false, reason: 'bad-pack' };
      const sim = getSim();
      if (!sim || !sim.state || typeof sim.state.cash !== 'number') return { ok: false, reason: 'no-sim' };
      const have = Math.max(0, Math.floor(+meta.gems || 0));
      if (have < p.gems) return { ok: false, reason: 'need-gems', need: p.gems, gems: have };
      const reward = packReward(p);
      if (!(reward > 0)) return { ok: false, reason: 'bad-reward' };
      meta.gems = have - p.gems;
      sim.state.cash += reward;
      const res = { ok: true, kind: 'shopCashPack', id: p.id, gemsSpent: p.gems, gems: meta.gems, added: reward, cash: sim.state.cash, minutes: p.minutes };
      notify('cashPack', res);
      return res;
    }
  };
}

module.exports = {
  create: create,
  dateKeyOf: dateKeyOf,
  PLACEMENTS: { gems: PLACEMENT_GEMS, cash: PLACEMENT_CASH, boost: PLACEMENT_BOOST },
  DEFAULTS: {
    dailyGems: DAILY_GEMS, gemsAd: GEMS_AD, gemsAdPerDay: GEMS_AD_PER_DAY,
    cashMinutes: CASH_AD_MINUTES, cashFloor: CASH_AD_FLOOR, cashPerDay: CASH_AD_PER_DAY,
    boostSec: BOOST_SEC, boostMaxSec: BOOST_MAX_SEC
  },
  GEMS_PACKS: GEMS_PACKS
};

#!/usr/bin/env node
// D14 本地船员抽卡系统验证（Node，无浏览器）：
//   卡池 56 张 / 四稀有度中文卡 / 包定价与保底（10 抽 rare+、12 抽 legendary）/ 广告包每日 3 次与日切 /
//   重复返还与满级溢出双倍 / 升级曲线到 10 级 / 上阵规则与 autoSeat / 收藏与乘数加成 / RNG 确定性（禁 Math.random）/
//   存档往返与脏数据归一化。
// 用法：node scripts/verify/d14-cards-run.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const cards = require(path.join(ROOT, 'minigame', 'js', 'gameplay', 'cards.js'));
const shop = require(path.join(ROOT, 'minigame', 'js', 'gameplay', 'shop.js'));
const checks = [];
let fails = 0;
function mkCheck(name, ok, detail) {
  checks.push({ name, ok: !!ok });
  if (!ok) fails++;
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}` + (ok ? '' : '  ' + JSON.stringify(detail).slice(0, 600)));
  return !!ok;
}
const CAT = cards.catalog();
const DAY1 = new Date(2026, 11, 27, 10, 0, 0).getTime();
const DAY2 = new Date(2026, 11, 28, 10, 0, 0).getTime();

function mk(opts) {
  opts = opts || {};
  const el = { meta: opts.meta || { gems: 0, flags: {} } };
  let now = opts.now || DAY1;
  const applied = [];
  const svc = cards.create({
    getMeta: () => el.meta,
    now: () => now,
    seed: opts.seed == null ? 0x12345678 : opts.seed,
    spendGems: (cost) => {
      if (!el.meta || (+el.meta.gems || 0) < cost) return false;
      el.meta.gems -= cost;
      return true;
    },
    apply: (b) => applied.push(b)
  });
  svc.status();
  return { el, svc, applied, setNow: (t) => { now = t; } };
}

// ---- 1~4 卡池
mkCheck('catalogCount56', CAT.length === 56, { n: CAT.length });
const ids = new Set(CAT.map((c) => c.id));
mkCheck('catalogUniqueIds', ids.size === 56 && CAT.every((c) => /^cr-/.test(c.id)), { unique: ids.size });
const cnOk = CAT.every((c) => typeof c.name === 'string' && /[\u4e00-\u9fa5]/.test(c.name) && !/[A-Za-z]{3,}/.test(c.name));
mkCheck('catalogAllChineseNames', cnOk, { sample: CAT.slice(0, 3).map((c) => c.name) });
const rarCount = { common: 0, rare: 0, epic: 0, legendary: 0 };
CAT.forEach((c) => { if (rarCount[c.rarity] != null) rarCount[c.rarity]++; });
mkCheck('catalogFourRarities', rarCount.common > 0 && rarCount.rare > 0 && rarCount.epic > 0 && rarCount.legendary > 0 && rarCount.common >= rarCount.legendary, rarCount);
mkCheck('catalogSixSystems', cards.SEAT_SLOTS.every((s) => CAT.some((c) => c.sys === s)), cards.SEAT_SLOTS);

// ---- 5 包定价与广告位
const pk = cards.PACKS;
mkCheck('packPricingAndAd',
  pk.crewJunior.costSingle === 30 && pk.crewJunior.costTen === 270 && pk.crewJunior.adPerDay === 3 && pk.crewJunior.placement === 'cards_crew_pack' &&
  pk.crewSenior.costSingle === 60 && pk.crewSenior.costTen === 540 && pk.crewSenior.adPool === null && pk.crewSenior.adPerDay === 0,
  { j: pk.crewJunior, s: pk.crewSenior });

// ---- 6 宝石不足拒绝且不改状态
{
  const h = mk({ meta: { gems: 10, flags: {} } });
  const r = h.svc.openPack('crewJunior', 1, 'gems');
  const st = h.svc.status();
  mkCheck('insufficientGemsRejected', r.ok === false && r.reason === 'need-gems' && h.el.meta.gems === 10 && st.opened.crewJunior === 0 && st.gemsSpent === 0, { r, gems: h.el.meta.gems, st: { opened: st.opened, gemsSpent: st.gemsSpent } });
}

// ---- 7 初级十连 270 与 10 抽保底 rare+
{
  const h = mk({ meta: { gems: 1000, flags: {} } });
  const r = h.svc.openPack('crewJunior', 10, 'gems');
  const gemsAfterOpen = 1000 - 270;
  const returned = r.results.reduce((a, x) => a + (x.gems || 0), 0);
  const anyRarePlus = r.results.some((x) => x.rarity === 'rare' || x.rarity === 'epic' || x.rarity === 'legendary');
  mkCheck('juniorTenCost270PityRarePlus',
    r.ok === true && r.cost === 270 && r.count === 10 && r.results.length === 10 && anyRarePlus && r.results[9].pityHit === true &&
    r.gems === gemsAfterOpen + returned && r.pityRemain === 10 && r.opened === 0 && r.dupGems === returned && h.el.meta.gems === gemsAfterOpen + returned,
    { cost: r.cost, gems: r.gems, expect: gemsAfterOpen + returned, returned, pityRemain: r.pityRemain, opened: r.opened, dupGems: r.dupGems });
}
// ---- 8 单抽十次同样在第 10 抽触发保底（保底计数跨单抽累计）
{
  const h = mk({ meta: { gems: 1000, flags: {} } });
  const seq = [];
  for (let i = 0; i < 10; i++) seq.push(h.svc.openPack('crewJunior', 1, 'gems'));
  const hit = seq.findIndex((r) => r.results[0].pityHit === true);
  const last = seq[9];
  mkCheck('juniorSingleTenPityHit',
    hit === 9 && last.pityRemain === 10 && last.opened === 0 && h.svc.status().pity.crewJunior === 1 &&
    seq.slice(0, 9).every((r) => r.results[0].pityHit === false),
    { hit, opened: last.opened, remain: last.pityRemain, pity: h.svc.status().pity });
}

// ---- 9 高级 12 抽保底 legendary
{
  const h = mk({ meta: { gems: 5000, flags: {} } });
  const r = h.svc.openPack('crewSenior', 12, 'gems');
  const last = r.results[11];
  mkCheck('seniorTwelveLegendaryPity',
    r.ok === true && r.cost === 720 && r.results.length === 12 && last.rarity === 'legendary' && last.pityHit === true && r.pityRemain === 12 && r.opened === 0 && r.results[0].rarity !== 'common',
    { cost: r.cost, last: { rarity: last.rarity, pityHit: last.pityHit }, opened: r.opened, remain: r.pityRemain });
  const ten = h.svc.openPack('crewSenior', 10, 'gems');
  mkCheck('seniorTenCost540', ten.ok === true && ten.cost === 540 && ten.count === 10, { cost: ten.cost });
}

// ---- 10 高级包无广告位
{
  const h = mk({ meta: { gems: 1000, flags: {} } });
  const r = h.svc.openPack('crewSenior', 1, 'ad');
  mkCheck('seniorNoAdPack', r.ok === false && r.reason === 'no-ad' && h.el.meta.gems === 1000, r);
}

// ---- 11 广告包每日 3 次 + 次日重置 + 共享保底计数
{
  const h = mk({ meta: { gems: 0, flags: {} } });
  const a1 = h.svc.openAdPack();
  const a2 = h.svc.openAdPack();
  const a3 = h.svc.openAdPack();
  const a4 = h.svc.openAdPack();
  const stAfter = h.svc.status();
  mkCheck('adPackDailyCap3',
    a1.ok === true && a2.ok === true && a3.ok === true && a4.ok === false && a4.reason === 'ad-cap' &&
    a1.cost === 0 && stAfter.ads.used === 3 && stAfter.ads.left === 0 && stAfter.ads.perDay === 3 &&
    stAfter.opened.crewJunior === 3 && stAfter.ads.day === '2026-12-27',
    { ok: [a1.ok, a2.ok, a3.ok, a4.ok], reason: a4.reason, ads: stAfter.ads, opened: stAfter.opened });
  h.setNow(DAY2);
  const a5 = h.svc.openAdPack();
  const st2 = h.svc.status();
  mkCheck('adPackResetNextDay', a5.ok === true && st2.ads.used === 1 && st2.ads.left === 2 && st2.opened.crewJunior === 4, { a5: a5.ok, ads: st2.ads, opened: st2.opened });
}

// ---- 12 升级曲线：消耗 [1,2,3,4,6,8,11,15,20] 到 LV10，满级后 max
{
  const h = mk({ meta: { gems: 0, flags: {} } });
  const c0 = CAT[0];
  h.el.meta.cards = { v: 3, rng: 1, own: {}, seats: {}, pity: { crewJunior: 0, crewSenior: 0 }, opened: { crewJunior: 0, crewSenior: 0 }, ads: { day: '', used: 0 }, dupGems: 0, gemsSpent: 0 };
  h.el.meta.cards.own[c0.id] = { lv: 1, n: 0 };
  // 强制重新附着新状态
  const h2 = mk({ meta: { gems: 0, flags: {}, cards: h.el.meta.cards } });
  const needSum = cards.COPY_CURVE.reduce((a, b) => a + b, 0);
  const c1 = CAT[1];
  h2.el.meta.cards.own[c1.id] = { lv: 1, n: needSum };
  const notEnough = h2.svc.upgrade(c0.id);
  mkCheck('upgradeNeedsCopies', notEnough.ok === false && notEnough.reason === 'need-copies' && notEnough.need === 1, notEnough);
  const up = h2.svc.upgradeAll();
  const o1 = h2.svc.status().owned.find((x) => x.id === c1.id);
  mkCheck('upgradeCurveToMax10', up.ok === true && up.upgraded === 9 && o1 && o1.lv === 10 && o1.n === 0 && o1.maxed === true, { upgraded: up.upgraded, lv: o1 && o1.lv, n: o1 && o1.n });
  const upMax = h2.svc.upgrade(c1.id);
  mkCheck('upgradeAtMaxRejected', upMax.ok === false && upMax.reason === 'max', upMax);
}

// ---- 13 重复返还按稀有度 1/2/5/10，满级溢出双倍
{
  const h = mk({ meta: { gems: 10000, flags: {} } });
  // 先把全部卡预置为满级
  const own = {};
  CAT.forEach((c) => { own[c.id] = { lv: 10, n: 0 }; });
  h.el.meta.cards = { v: 3, rng: 1, own: {}, seats: {}, pity: { crewJunior: 0, crewSenior: 0 }, opened: { crewJunior: 0, crewSenior: 0 }, ads: { day: '', used: 0 }, dupGems: 0, gemsSpent: 0 };
  const h2 = mk({ meta: { gems: 10000, flags: {}, cards: { v: 3, rng: 1, own, seats: {}, pity: { crewJunior: 0, crewSenior: 0 }, opened: { crewJunior: 0, crewSenior: 0 }, ads: { day: '', used: 0 }, dupGems: 0, gemsSpent: 0 } } });
  const r = h2.svc.openPack('crewSenior', 1, 'gems');
  const res = r.results[0];
  const base = cards.RARITY[res.rarity].dupGems;
  mkCheck('maxedDupReturnsDouble',
    r.ok === true && res.isNew === false && res.overflow === true && res.dup === 1 && res.gems === base * 2 && r.dupGems === base * 2 && h2.el.meta.gems === 10000 - 60 + base * 2,
    { res, base, gems: h2.el.meta.gems });
}

// ---- 14 上阵规则：错误岗位 / 未拥有 / 正确上阵 / 解除
{
  const h = mk({ meta: { gems: 0, flags: {} } });
  const bySys = {};
  CAT.forEach((c) => { if (!bySys[c.sys]) bySys[c.sys] = c; });
  const cardClock = bySys.clock, cardCool = bySys.cooling;
  const own = {}; own[cardClock.id] = { lv: 1, n: 0 };
  const h2 = mk({ meta: { gems: 0, flags: {}, cards: { v: 3, rng: 1, own, seats: {}, pity: { crewJunior: 0, crewSenior: 0 }, opened: { crewJunior: 0, crewSenior: 0 }, ads: { day: '', used: 0 }, dupGems: 0, gemsSpent: 0 } } });
  const badSlot = h2.svc.seat('nope', cardClock.id);
  const wrongSys = h2.svc.seat('clock', cardCool.id);
  const notOwned = h2.svc.seat('cooling', cardCool.id);
  const okSeat = h2.svc.seat('clock', cardClock.id);
  const st = h2.svc.status();
  const off = h2.svc.seat('clock', null);
  const offList = h2.svc.status().seats;
  mkCheck('seatRules',
    badSlot.ok === false && badSlot.reason === 'bad-slot' && wrongSys.ok === false && wrongSys.reason === 'wrong-sys' && notOwned.ok === false && notOwned.reason === 'not-owned' &&
    okSeat.ok === true && st.seats.clock === cardClock.id && st.seatsBySlot.length === 6 && off.ok === true && !offList.clock,
    { badSlot, wrongSys, notOwned, okSeat, seats: st.seats, off });
}

// ---- 15 autoSeat 选同岗位加成最高；上阵与收藏加成写入 bonuses/apply
{
  const bySys = {};
  CAT.forEach((c) => { const a = bySys[c.sys] = bySys[c.sys] || []; a.push(c); });
  const pick = Object.keys(bySys).map((k) => bySys[k][0]);
  const own = {};
  pick.forEach((c) => { own[c.id] = { lv: 1, n: 0 }; });
  // 给第一张卡更高等级以测试选择
  const slot0 = cards.SEAT_SLOTS[0];
  const list0 = bySys[slot0].slice().sort((a, b) => cards.crewAt(b, 10) - cards.crewAt(a, 10));
  if (list0.length >= 2) { own[list0[0].id] = { lv: 10, n: 0 }; }
  const h = mk({ meta: { gems: 0, flags: {}, cards: { v: 3, rng: 1, own, seats: {}, pity: { crewJunior: 0, crewSenior: 0 }, opened: { crewJunior: 0, crewSenior: 0 }, ads: { day: '', used: 0 }, dupGems: 0, gemsSpent: 0 } } });
  const auto = h.svc.autoSeat();
  const st = h.svc.status();
  const b = h.svc.apply();
  const modKey = cards.SEAT_MODS[slot0];
  const okPick = list0.length < 2 ? true : auto.seats[slot0] === list0[0].id;
  mkCheck('autoSeatAndBonuses',
    auto.ok === true && Object.keys(auto.seats).length === cards.SEAT_SLOTS.length && okPick &&
    st.bonuses.crew[slot0] > 0 && b.crew[slot0] > 0 && b.coll > 0 && b.mods[modKey] > 1 && h.applied.length >= 1 && st.seats[slot0] === auto.seats[slot0],
    { seats: auto.seats, okPick, crew: b.crew, coll: b.coll, mod: b.mods[modKey], expected: modKey, applied: h.applied.length });
}

// ---- 16 RNG 确定性 + 全程不触碰 Math.random
{
  const run = () => {
    const h = mk({ meta: { gems: 5000, flags: {} }, seed: 0x0BADF00D });
    const out = [];
    for (let i = 0; i < 12; i++) {
      const r = h.svc.openPack('crewJunior', 1, 'gems');
      out.push(r.results[0].id + ':' + r.results[0].rarity);
    }
    const r2 = h.svc.openPack('crewSenior', 12, 'gems');
    r2.results.forEach((x) => out.push(x.id + ':' + x.rarity));
    return out.join(',') + '|' + JSON.stringify(h.svc.status().seats) + '|' + h.el.meta.gems;
  };
  const orig = Math.random;
  let touched = 0;
  Math.random = function () { touched++; return orig(); };
  let a, b2, err = null;
  try { a = run(); b2 = run(); } catch (e) { err = String(e); } finally { Math.random = orig; }
  mkCheck('deterministicRngNoMathRandom', err === null && a === b2 && touched === 0, { err, touched, same: a === b2 });
}

// ---- 17 存档往返与脏数据归一化
{
  const h = mk({ meta: { gems: 2000, flags: {} }, seed: 7 });
  h.svc.openPack('crewJunior', 10, 'gems');
  h.svc.autoSeat();
  const saved = JSON.parse(JSON.stringify(h.svc.state()));
  const h2 = mk({ meta: { gems: h.el.meta.gems, flags: {}, cards: saved }, seed: 999 });
  const st2 = h2.svc.status();
  const st1 = h.svc.status();
  const same = st2.owned.length === st1.owned.length && st2.owned.length > 0 && st2.dupGems === st1.dupGems && st2.opened.crewJunior === st1.opened.crewJunior && JSON.stringify(st2.seats) === JSON.stringify(st1.seats);
  const dirty = cards.normalize({ v: 99, rng: 'x', own: { 'cr-unknown': { lv: 999, n: 999 }, [CAT[0].id]: { lv: 250, n: -5 } }, seats: { clock: 'cr-unknown' }, opened: { crewJunior: 'abc' }, ads: { day: 5, used: 99 }, dupGems: -3 }, { seed: 1 });
  mkCheck('saveRoundTripAndNormalize',
    same && h2.svc.status().gems === h.el.meta.gems &&
    dirty.v === 3 && dirty.own[CAT[0].id].lv === 10 && dirty.own[CAT[0].id].n === 0 && !dirty.own['cr-unknown'] && !dirty.seats.clock &&
    dirty.ads.used === 3 && dirty.dupGems === 0 && dirty.opened.crewJunior === 0,
    { same, dirty: { v: dirty.v, own: dirty.own, seats: dirty.seats, ads: dirty.ads, opened: dirty.opened } });
}

// ---- 18 status 字段完整性
{
  const h = mk({ meta: { gems: 0, flags: {} } });
  const st = h.svc.status();
  mkCheck('statusShape',
    st.version === 3 && st.total === 56 && st.ownedCount === 0 && Array.isArray(st.packs) && st.packs.length === 2 &&
    st.packs[0].id === 'crewJunior' && st.packs[1].id === 'crewSenior' && st.packs[0].costSingle === 30 && st.packs[1].costSingle === 60 &&
    st.packs[0].pity.every === 10 && st.packs[1].pity.every === 12 && st.packs[0].adLeft === 3 && st.packs[1].adLeft === 0 &&
    Array.isArray(st.seatsBySlot) && st.seatsBySlot.length === 6,
    { version: st.version, total: st.total, packs: st.packs.map((p) => ({ id: p.id, costSingle: p.costSingle, adLeft: p.adLeft })) });
}

// ---- 19 D14-fix：onChange('apply') 内再调 cards.apply() 不会无限递归
{
  let changeCalls = 0, maxDepth = 0, depth = 0, err = null, svc = null;
  try {
    svc = cards.create({
      getMeta: () => ({ gems: 1000, flags: {} }),
      now: () => DAY1,
      seed: 1,
      spendGems: () => true,
      onChange: (kind) => {
        changeCalls++;
        if (kind === 'apply') {
          depth++;
          if (depth > maxDepth) maxDepth = depth;
          svc.apply(); // 模拟宿主「收到 apply 通知后又调 apply」的回归路径
          depth--;
        }
      }
    });
    svc.apply();
  } catch (e) { err = String((e && e.stack) || e); }
  mkCheck('onChangeApplyNoRecursion', err === null && changeCalls === 1 && maxDepth === 1 && svc !== null && svc.status().ownedCount === 0, { err, changeCalls, maxDepth });
}

// ---- 20 D14-fix：空卡库 coll===0，全部乘数保持 1.0（数值零漂移）
{
  const h = mk({ meta: { gems: 100, flags: {} } });
  const b = h.svc.apply();
  const modsAllOne = cards.MULT_KEYS.every((k) => b.mods[k] === 1);
  mkCheck('collEmptyLibraryBaseline', b.coll === 0 && modsAllOne && cards.MULT_KEYS.indexOf('tokenValueMult') >= 0, { coll: b.coll, mods: b.mods });
}

// ---- 21 D14-fix：有卡时收藏加成 coll>0 生效并接入 tokenValueMult
{
  const own = {}; own[CAT[0].id] = { lv: 1, n: 0 };
  const h = mk({ meta: { gems: 0, flags: {}, cards: { v: 3, rng: 1, own, seats: {}, pity: { crewJunior: 0, crewSenior: 0 }, opened: { crewJunior: 0, crewSenior: 0 }, ads: { day: '', used: 0 }, dupGems: 0, gemsSpent: 0 } } });
  const b = h.svc.bonuses();
  const expect = Math.round((1 + CAT[0].coll1) * 1e6) / 1e6;
  mkCheck('collPositiveWiredToMult', b.coll > 0 && b.mods.tokenValueMult > 1 && Math.abs(b.mods.tokenValueMult - expect) < 1e-9, { coll: b.coll, mult: b.mods.tokenValueMult, expect, coll1: CAT[0].coll1 });
}

// ---- 22 D14-fix：upgradeAll 三种无升级场景 reason 精确（empty / need-copies / max）+ 可升级成功路径
{
  const mkWithOwn = (own) => mk({ meta: { gems: 0, flags: {}, cards: { v: 3, rng: 1, own, seats: {}, pity: { crewJunior: 0, crewSenior: 0 }, opened: { crewJunior: 0, crewSenior: 0 }, ads: { day: '', used: 0 }, dupGems: 0, gemsSpent: 0 } } });
  const rEmpty = mk({ meta: { gems: 0, flags: {} } }).svc.upgradeAll();
  const rNeed = mkWithOwn({ [CAT[0].id]: { lv: 1, n: 0 } }).svc.upgradeAll();
  const rMax = mkWithOwn({ [CAT[0].id]: { lv: 10, n: 0 } }).svc.upgradeAll();
  const hOk = mkWithOwn({ [CAT[0].id]: { lv: 1, n: 1 } });
  const rOk = hOk.svc.upgradeAll();
  const stOk = hOk.svc.status().owned.find((x) => x.id === CAT[0].id);
  mkCheck('upgradeAllReasonsExact',
    rEmpty.ok === false && rEmpty.reason === 'empty' && rEmpty.upgraded === 0 &&
    rNeed.ok === false && rNeed.reason === 'need-copies' && rNeed.upgraded === 0 &&
    rMax.ok === false && rMax.reason === 'max' && rMax.upgraded === 0 &&
    rOk.ok === true && rOk.upgraded === 1 && stOk && stOk.lv === 2,
    { rEmpty, rNeed, rMax, rOk, lv: stOk && stOk.lv });
}

// ---- 23 D14-fix：shop.buyCashPack 完整验证（60 宝石→60m 保底 1800×scale；180 宝石→240m 保底 7200×scale；宝石不足拒绝；扣宝石/加现金准确）
{
  const meta = { gems: 200, flags: {} };
  const sim = { state: { cash: 1000 } };
  const changes = [];
  let cps = 0;
  const scale = 2;
  const svc = shop.create({
    getMeta: () => meta, getSim: () => sim, now: () => DAY1,
    moneyScale: () => scale, cashPerSec: () => cps,
    onChange: (kind, detail) => changes.push({ kind, detail })
  });
  const r1 = svc.buyCashPack('cash_m');
  const after1 = { gems: meta.gems, cash: sim.state.cash };
  const r2 = svc.buyCashPack('cash_l'); // 140 宝石 < 180 → 拒绝
  const after2 = { gems: meta.gems, cash: sim.state.cash };
  meta.gems = 180;
  const r3 = svc.buyCashPack('cash_l');
  const after3 = { gems: meta.gems, cash: sim.state.cash };
  const before = { gems: meta.gems, cash: sim.state.cash };
  const r4 = svc.buyCashPack('cash_l'); // 0 宝石 → 拒绝
  const after4 = { gems: meta.gems, cash: sim.state.cash };
  cps = 10; // cashPerSec=10 → 60m=36000 > 保底 3600
  meta.gems = 60;
  const r5 = svc.buyCashPack('cash_m');
  const after5 = { gems: meta.gems, cash: sim.state.cash };
  mkCheck('buyCashPackPricingAndFloor',
    r1.ok === true && r1.id === 'cash_m' && r1.gemsSpent === 60 && r1.added === 1800 * scale && r1.minutes === 60 &&
    after1.gems === 140 && after1.cash === 1000 + 1800 * scale &&
    r2.ok === false && r2.reason === 'need-gems' && after2.gems === 140 && after2.cash === 1000 + 1800 * scale &&
    r3.ok === true && r3.id === 'cash_l' && r3.gemsSpent === 180 && r3.added === 7200 * scale && r3.minutes === 240 &&
    after3.gems === 0 && after3.cash === 1000 + 1800 * scale + 7200 * scale &&
    r4.ok === false && r4.reason === 'need-gems' && after4.gems === before.gems && after4.cash === before.cash &&
    r5.ok === true && r5.added === Math.floor(10 * 60 * 60) && after5.gems === 0 && after5.cash === after4.cash + 36000,
    { r1, after1, r2, r3, after3, r4, r5, after5 });
  mkCheck('buyCashPackNotifies', changes.length === 3 && changes.every((c) => c.kind === 'cashPack'), { changes: changes.map((c) => c.kind) });
}

console.log('CHECKS', checks.length, 'PASS', checks.length - fails, 'FAIL', fails);
process.exit(fails ? 1 : 0);

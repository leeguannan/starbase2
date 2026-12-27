#!/usr/bin/env node
// D7 原版研发（Research）核心引擎验证（Node vm，无浏览器）：
//   A) 模块级（minigame/js/gameplay/research.js + 包内 OC.META.research 配置）：
//      配置与默认值 / 归一化（坏档、越界等级、锁定槽运行、重复运行、rocket* 保留）/
//      成本与 300 秒收入封顶（两位有效数字向上取整）/ 首次免费 / 开始与拒绝（maxed/running/busy/need-cash）/
//      计时完成与修正器落地 / 离线到期结算 / 研究速度影响时长 / 宝石加速 / 视频减时（超长与直接完成）/
//      槽位按序解锁与宝石扣费 / 满级 / 存档往返 / API 审计
//   B) bundle 集成（bundle.js + 模块）：
//      wu() flags 透传 flags.lab / 修正器经原版 Tu() 落到 el.C 经济与算力配置 / 存档往返与重挂恢复 /
//      未挂引擎时 bundle 数值与存档 flags 不变
//
// 用法：node scripts/verify/d7-research-run.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BUNDLE = path.join(ROOT, 'minigame', 'js', 'orig', 'bundle.js');
const RES_PATH = path.join(ROOT, 'minigame', 'js', 'gameplay', 'research.js');
const ART_DIR = path.join(ROOT, 'artifacts', 'd7');
const BASE_CLOCK_MS = 1766000000000;
const require = createRequire(import.meta.url);
const resMod = require(RES_PATH);

const checks = [];
function mkCheck(name, ok, detail) {
  checks.push({ name, ok: !!ok, detail });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}` + (ok ? '' : '  ' + JSON.stringify(detail).slice(0, 700)));
  return !!ok;
}

const ITEM_IDS = ['tokenPricing', 'researchSpeed', 'kernelFusion', 'quantization', 'computeDisc', 'heatsink', 'undervolt', 'thermalDisc', 'batching', 'promptCache', 'ingressDisc'];

// ===================== A) 模块级检查 =====================
function runModuleChecks(CFG) {
  console.log('== A) 模块级：配置/归一化/成本/开始/完成/加速/槽位/存档/审计 ==');

  function mkEngine(opt = {}) {
    const meta = opt.meta || { gems: opt.gems != null ? opt.gems : 0, mods: {}, flags: {} };
    let cash = opt.cash != null ? opt.cash : 1000;
    let now = opt.now != null ? opt.now : BASE_CLOCK_MS;
    const evts = [];
    const setCalls = [];
    const eng = resMod.create({
      getMeta: () => meta, config: CFG, now: () => now,
      incomePerSec: () => (opt.income != null ? opt.income : 0),
      getCash: () => cash,
      spendCash: (n) => { if (cash >= n) { cash -= n; return true; } return false; },
      spendGems: (n) => { const g = Math.floor(meta.gems || 0); if (g >= n) { meta.gems = g - n; return true; } return false; },
      setModifier: (k, v) => { setCalls.push([k, v]); if (meta.mods[k] === v) return false; meta.mods[k] = v; return true; },
      onChange: (k, d) => evts.push({ k, d })
    });
    eng.status();
    return {
      eng, meta, evts, setCalls,
      get cash() { return cash; },
      set now(v) { now = v; }, get now() { return now; },
      advance: (sec) => { now += Math.round(sec * 1000); }
    };
  }

  // 1) 配置与默认值
  {
    const t = mkEngine({ gems: 0, cash: 1000, income: 0 });
    const s = t.eng.status();
    const ids = s.items.map((x) => x.id);
    const tabs = s.tabs.map((x) => x.id);
    const ok = s.items.length === 12 && ids.join(',') === ITEM_IDS.concat('reliability').join(',') && // D14：新增可研究的可靠性工程（并入槽位研究引擎）
      ['general', 'ingress', 'compute', 'thermal', 'reliability'].every((x) => tabs.includes(x)) &&
      s.maxLevel === 50 && s.secCap === 28800 && s.priceCapSec === 300 && s.skipGemsPerMin === 1 &&
      s.slotGems.join(',') === '0,30,150,400,1000' && s.adCutSec === 1800 &&
      s.totalSlots === 5 && s.openSlots === 1 && s.runningSlots === 0 && s.firstLocked === 1 && s.fresh === true &&
      s.items[0].level === 0 && s.items[0].cost === 0 && s.items[0].durationSec === 75 && s.items[0].maxed === false &&
      s.items[1].cost === 0 && s.items[1].durationSec === 120 &&
      s.items[0].perLevel === 0.02 && s.items[0].modifier === 'tokenValueMult' && s.items[0].dir === 1 &&
      s.items[1].modifier === 'researchTimeMult' && s.items[1].dir === -1 && s.items[6].modifier === 'wattsMult' && s.items[6].perLevel === 0.03 &&
      s.slots[0].open === true && s.slots[0].run === null && s.slots[1].open === false && s.slots[1].unlockGems === 30 &&
      s.slots[4].unlockGems === 1000 && s.modifiers.tokenValueMult === 1 && s.modifiers.researchTimeMult === 1 &&
      t.meta.flags && t.meta.flags.lab && t.meta.flags.lab.v === 2;
    mkCheck('module.configAndDefaults', ok, { n: s.items.length, ids, tabs, s: { maxLevel: s.maxLevel, slotGems: s.slotGems, adCutSec: s.adCutSec, items0: s.items[0], slots: s.slots.slice(0, 2) } });
  }

  // 2) 归一化：坏档 / 越界等级 / 锁定槽运行 / 重复运行 / 未知 id / rocket* 保留
  {
    const bad = resMod.normalize({
      v: 9,
      levels: { tokenPricing: 999, researchSpeed: -3, kernelFusion: 2.9, nope: 5, quantization: '7' },
      slots: [
        { open: true, run: { id: 'tokenPricing', from: 3, start: 100, dur: 75 } },
        { open: true, run: { id: 'tokenPricing', from: 3, start: 100, dur: 75 } },
        { open: false, run: { id: 'kernelFusion', from: 0, start: 1, dur: 5 } },
        { run: { id: 'nope', start: 1, dur: 5 } },
        'oops'
      ],
      rocket: { id: 'sparrow', seen: 2.7 },
      rocket_sparrow: { id: 'sparrow', seen: -4 }
    }, CFG);
    const junk = resMod.normalize('oops', CFG);
    const ok = bad.v === 2 && bad.levels.tokenPricing === 50 && bad.levels.researchSpeed === undefined &&
      bad.levels.kernelFusion === 2 && bad.levels.nope === undefined && bad.levels.quantization === 7 &&
      bad.slots.length === 5 && bad.slots[0].open === true && bad.slots[0].run && bad.slots[0].run.id === 'tokenPricing' &&
      bad.slots[0].run.from === 3 && bad.slots[0].run.start === 100 && bad.slots[0].run.dur === 75 &&
      bad.slots[1].open === true && bad.slots[1].run === null &&
      bad.slots[2].open === false && bad.slots[2].run === null && bad.slots[3].run === null && bad.slots[4].run === null &&
      bad.rocket && bad.rocket.id === 'sparrow' && bad.rocket.seen === 2 && bad.rocket_sparrow.seen === 0 &&
      junk.v === 2 && Object.keys(junk.levels).length === 0 && junk.slots.length === 5 && junk.slots[0].open === true &&
      junk.slots.slice(1).every((x) => x.open === false && x.run === null);
    mkCheck('module.normalizeLegacy', ok, { bad: { levels: bad.levels, slots: bad.slots, rocket: bad.rocket, rocket_sparrow: bad.rocket_sparrow }, junk });
  }

  // 3) 成本公式与 300 秒收入封顶（两位有效数字向上取整）
  {
    const t = mkEngine({ income: 100 });
    t.eng.applyModifiers();
    const first = t.eng.cost('tokenPricing'); // fresh → 0
    t.meta.flags.lab.levels.tokenPricing = 1;
    const c1 = t.eng.cost('tokenPricing'); // ceil(5*1.43^1)=8 → cap sigCeil(100*300)=30000 → 8
    t.meta.flags.lab.levels.tokenPricing = 45; // ceil(5*1.43^45) ≈ 48.9M > 30000 → capped at 30000
    const cap = t.eng.cost('tokenPricing');
    const capVal = t.eng.status().priceCap;
    let t2 = mkEngine({ income: 100000 });
    t2.meta.flags.lab.levels.tokenPricing = 45;
    const capHigh = t2.eng.cost('tokenPricing');
    const t3 = mkEngine({ income: 0 });
    t3.meta.flags.lab.levels.tokenPricing = 45;
    const noCap = t3.eng.cost('tokenPricing');
    const raw45 = Math.ceil(5 * Math.pow(1.43, 45));
    const okCost = first === 0 && c1 === 8 && cap === 30000 && cap === capVal && capHigh === 30000000 && noCap === raw45;
    mkCheck('module.costAndCap', okCost, { first, c1, cap, capVal, capHigh, noCap, raw: raw45 });
  }

  // 4) 开始研究：首次免费 / 运行中拒绝 / 槽位锁拒绝 / 现金不足拒绝 / 扣费
  {
    const t = mkEngine({ cash: 1000, income: 0 });
    const r0 = t.eng.start('tokenPricing');
    const dup = t.eng.start('tokenPricing');
    const busy = t.eng.start('kernelFusion');
    const t2 = mkEngine({ cash: 0, income: 0 });
    const r1 = t2.eng.start('tokenPricing'); t2.advance(75); t2.eng.tick();
    const poor = t2.eng.start('tokenPricing');
    const t3 = mkEngine({ cash: 1000, income: 0 });
    const s3a = t3.eng.start('tokenPricing'); t3.advance(75); t3.eng.tick();
    const s3b = t3.eng.start('tokenPricing');
    const t4 = mkEngine({ cash: 1000, income: 0 });
    const bad = t4.eng.start('nope');
    const ok = r0.ok === true && r0.kind === 'start' && r0.cost === 0 && r0.gems === 0 && r0.durationSec === 75 && r0.slot === 0 && t.cash === 1000 &&
      dup.ok === false && dup.reason === 'running' && dup.slot === 0 && dup.remainingSec === 75 &&
      busy.ok === false && busy.reason === 'locked-slot' && busy.firstLocked === 1 &&
      r1.ok === true && poor.ok === false && poor.reason === 'need-cash' && poor.cost === 8 && poor.short === 8 &&
      s3b.ok === true && s3b.cost === 8 && t3.cash === 992 && s3b.durationSec === 105 &&
      bad.ok === false && bad.reason === 'bad-item' &&
      t.meta.flags.lab.slots[0].run && t.meta.flags.lab.slots[0].run.id === 'tokenPricing' &&
      t.meta.flags.lab.slots[0].run.from === 0 && t.meta.flags.lab.slots[0].run.start === BASE_CLOCK_MS / 1000 && t.meta.flags.lab.slots[0].run.dur === 75;
    mkCheck('module.startFlow', ok, { r0, dup, busy, s3b, cash: t3.cash, poor, bad, run: t.meta.flags.lab.slots[0].run });
  }

  // 5) 计时完成 → 等级 +1、槽位释放、修正器落地（1 + 0.02×1 = 1.02）、事件
  {
    const t = mkEngine({ cash: 1000, income: 0 });
    t.eng.start('tokenPricing');
    t.advance(74);
    const early = t.eng.tick();
    const sEarly = t.eng.status();
    t.advance(1);
    const done = t.eng.tick();
    const s = t.eng.status();
    const ok = early.length === 0 && sEarly.items[0].level === 0 && sEarly.runningSlots === 1 &&
      sEarly.slots[0].run && sEarly.slots[0].run.remainingSec === 1 &&
      done.length === 1 && done[0].slot === 0 && done[0].id === 'tokenPricing' && done[0].level === 1 && done[0].method === 'timer' &&
      s.items[0].level === 1 && s.items[0].running === false && s.runningSlots === 0 && s.slots[0].run === null && s.fresh === false &&
      t.meta.mods.tokenValueMult === 1.02 && s.modifiers.tokenValueMult === 1.02 && s.modifiers.researchTimeMult === 1 &&
      t.meta.flags.lab.levels.tokenPricing === 1 &&
      t.evts.some((e) => e.k === 'complete') && t.setCalls.some((c) => c[0] === 'tokenValueMult' && c[1] === 1.02);
    mkCheck('module.completeAndModifiers', ok, { early, earlyRun: sEarly.slots[0].run, done, mods: t.meta.mods, evts: t.evts.map((e) => e.k), sets: t.setCalls.length });
  }

  // 6) 离线到期：新引擎重读同一 meta，时间早已过去 → tick 结算
  {
    const meta = { gems: 0, mods: {} };
    let now = BASE_CLOCK_MS;
    const e1 = resMod.create({ getMeta: () => meta, config: CFG, now: () => now, incomePerSec: () => 0, getCash: () => 1000, spendCash: () => true });
    const r = e1.start('kernelFusion');
    now += r.durationSec * 1000 + 60000;
    const e2 = resMod.create({ getMeta: () => meta, config: CFG, now: () => now, incomePerSec: () => 0, getCash: () => 1000, spendCash: () => true });
    const done = e2.tick();
    const s = e2.status();
    const ok = r.ok === true && r.durationSec === 90 && done.length === 1 && done[0].id === 'kernelFusion' && done[0].level === 1 && done[0].method === 'timer' &&
      s.items[2].level === 1 && meta.mods.computeMult === 1.015 && s.runningSlots === 0;
    mkCheck('module.offlineComplete', ok, { r, done, computeMult: meta.mods.computeMult, lvl: s.items[2].level });
  }

  // 7) 研究速度影响时长：researchTimeMult = 1 - 0.01×5 = 0.95 → 105×0.95 = 99.75 → round 100
  {
    const t = mkEngine({ cash: 1000, income: 0 });
    t.meta.mods.researchTimeMult = 0.95;
    t.meta.flags.lab.levels.tokenPricing = 1;
    const d1 = t.eng.durationSec('tokenPricing'); // lvl 1 → 75*1.4=105 → *0.95=99.75 → 100
    const d0 = t.eng.durationSec('tokenPricing', 0); // 75*0.95=71.25 → 71
    const t2 = mkEngine({ cash: 1000, income: 0 });
    t2.meta.mods.researchTimeMult = 0; // 非法 → 回退 1
    const dFallback = t2.eng.durationSec('tokenPricing', 0);
    const ok = d1 === 100 && d0 === 71 && dFallback === 75 && t.eng.status().timeMult === 0.95;
    mkCheck('module.speedAffectsDuration', ok, { d1, d0, dFallback, tm: t.eng.status().timeMult });
  }

  // 8) 宝石加速：skipCost = ceil(剩余/60) × skipGemsPerMin（最低 1）；宝石不足拒绝；成功扣宝石并完成
  {
    const t = mkEngine({ gems: 1, cash: 1000, income: 0 });
    t.eng.start('researchSpeed'); // 120s
    t.advance(1); // 119s → ceil(119/60)=2
    const sc = t.eng.skipCost(0);
    const fail = t.eng.skip(0);
    const mid = t.eng.status();
    t.meta.gems = 5;
    const okR = t.eng.skip(0);
    const s = t.eng.status();
    const noRun = t.eng.skip(0);
    const ok = sc === 2 && fail.ok === false && fail.reason === 'need-gems' && fail.need === 2 && fail.gems === 1 &&
      mid.runningSlots === 1 && mid.slots[0].run.remainingSec === 119 && mid.slots[0].skipGems === 2 &&
      okR.ok === true && okR.gems === 2 && okR.method === 'gems' && okR.level === 1 &&
      t.meta.gems === 3 && s.items[1].level === 1 && s.runningSlots === 0 && s.slots[0].run === null && s.slots[0].skipGems === null &&
      t.meta.mods.researchTimeMult === 0.99 && noRun.ok === false && noRun.reason === 'no-run';
    mkCheck('module.skipGems', ok, { sc, fail, okR, gems: t.meta.gems, mod: t.meta.mods.researchTimeMult, noRun });
  }

  // 9) 视频减时：剩余 > 1800 秒 → start -= 1800（未完成，method ad）；剩余 ≤ 1800 → 直接完成
  {
    const t = mkEngine({ gems: 0, cash: 1e9, income: 0 });
    t.meta.flags.lab.levels.tokenPricing = 10; // 75*1.4^10 = 2169.4 → 2169
    const a = t.eng.start('tokenPricing');
    const s0 = t.eng.status();
    const c1 = t.eng.adCut(0);
    const s1 = t.eng.status();
    t.advance(370);
    const done = t.eng.tick();
    const s2 = t.eng.status();
    const t2 = mkEngine({ gems: 0, cash: 1000, income: 0 });
    t2.eng.start('researchSpeed'); // 120s ≤ 1800
    const c2 = t2.eng.adCut(0);
    const s3 = t2.eng.status();
    const noRun = t2.eng.adCut(0);
    const ok = a.ok === true && a.durationSec === 2169 && s0.slots[0].run.remainingSec === 2169 &&
      c1.ok === true && c1.method === 'ad' && c1.secCut === 1800 && c1.completed === false && c1.remainingSec === 369 &&
      s1.slots[0].run.remainingSec === 369 && done.length === 1 && done[0].method === 'timer' && done[0].level === 11 &&
      s2.items[0].level === 11 && s2.runningSlots === 0 &&
      c2.ok === true && c2.method === 'ad' && c2.secCut === 120 && c2.completed === true && c2.level === 1 &&
      s3.items[1].level === 1 && s3.runningSlots === 0 && t.meta.gems === 0 && noRun.ok === false && noRun.reason === 'no-run';
    mkCheck('module.adCut', ok, { a, c1, done, c2, s1run: s1.slots[0].run, lvl: s3.items[1].level, noRun });
  }

  // 10) 槽位解锁：必须按序、宝石不足拒绝、成功扣 30/150/400/1000
  {
    const t = mkEngine({ gems: 29, cash: 1000, income: 0 });
    const skipOrder = t.eng.unlockSlot(2);
    const poor = t.eng.unlockSlot(1);
    t.meta.gems = 2000;
    const u1 = t.eng.unlockSlot(1);
    const again = t.eng.unlockSlot(1);
    const u2 = t.eng.unlockSlot(2);
    const u3 = t.eng.unlockSlot(3);
    const u4 = t.eng.unlockSlot(4);
    const badSlot = t.eng.unlockSlot(9);
    const s = t.eng.status();
    const ok = skipOrder.ok === false && skipOrder.reason === 'first-locked' && skipOrder.first === 1 &&
      poor.ok === false && poor.reason === 'need-gems' && poor.need === 30 && poor.gems === 29 &&
      u1.ok === true && u1.gems === 30 && again.ok === false && again.reason === 'open' &&
      u2.ok === true && u2.gems === 150 && u3.ok === true && u3.gems === 400 && u4.ok === true && u4.gems === 1000 &&
      t.meta.gems === 2000 - 30 - 150 - 400 - 1000 &&
      s.openSlots === 5 && s.firstLocked === -1 && s.slots.every((x) => x.open === true) &&
      badSlot.ok === false && badSlot.reason === 'bad-slot';
    mkCheck('module.unlockSlots', ok, { skipOrder, poor, u1, u2, u3, u4, gems: t.meta.gems, open: s.openSlots, badSlot });
  }

  // 11) 满级：等级 50 → cost null、start maxed；等级被归一化夹到 50
  {
    const t = mkEngine({ gems: 0, cash: 1e12, income: 0 });
    t.meta.flags.lab = { v: 2, levels: { tokenPricing: 50 }, slots: [{ open: true, run: null }] };
    const s = t.eng.status();
    const st = t.eng.start('tokenPricing');
    t.eng.applyModifiers();
    const ok = s.items[0].level === 50 && s.items[0].maxLevel === 50 && s.items[0].maxed === true && s.items[0].cost === null &&
      s.items[0].durationSec === null && s.items[0].nextEffectPct === null &&
      st.ok === false && st.reason === 'maxed' && st.level === 50 && st.maxLevel === 50 &&
      Math.abs(t.meta.mods.tokenValueMult - 2) < 1e-9; // 1 + 0.02×50 = 2
    mkCheck('module.maxLevel', ok, { it: s.items[0], st, mod: t.meta.mods.tokenValueMult });
  }

  // 12) 存档往返：JSON 序列化后重新挂接 → 状态一致；mods 重算一致
  {
    const t = mkEngine({ gems: 12, cash: 1000, income: 0 });
    t.eng.start('tokenPricing'); t.advance(75); t.eng.tick();
    t.meta.gems = 200;
    t.eng.unlockSlot(1);
    t.eng.start('quantization');
    t.advance(30);
    const savedStr = JSON.stringify(t.meta);
    const meta2 = JSON.parse(savedStr);
    meta2.mods = {}; // 模拟只读回 flags，不信任 mods
    const t2 = mkEngine({ meta: meta2, now: t.now });
    t2.eng.applyModifiers();
    const s1 = t.eng.status(), s2 = t2.eng.status();
    const ok = meta2.flags.lab && meta2.flags.lab.levels.tokenPricing === 1 &&
      meta2.flags.lab.slots[0].run && meta2.flags.lab.slots[0].run.id === 'quantization' &&
      meta2.flags.lab.slots[1].open === true && meta2.flags.lab.slots[1].run === null &&
      s2.items[0].level === 1 && s2.items[3].running === true && s2.items[3].slot === 0 && s2.items[3].remainingSec === 60 &&
      s2.openSlots === 2 && s2.runningSlots === 1 && meta2.gems === 200 - 30 &&
      s2.modifiers.tokenValueMult === 1.02 && s2.modifiers.memoryMult === 1 && meta2.mods.tokenValueMult === 1.02 &&
      s1.items[3].running === true && s1.items[3].remainingSec === 60 && s2.items[3].durationSec === s1.items[3].durationSec;
    mkCheck('module.saveRoundTrip', ok, { lvl: s2.items[0].level, run: s2.slots[0].run, slot1: s2.slots[1], gems: meta2.gems, mods: { tv: meta2.mods.tokenValueMult, mem: meta2.mods.memoryMult } });
  }

  // 13) 修正器聚合：多级与负向（0.5% 每级）夹到合理范围；6 位小数
  {
    const t = mkEngine({ gems: 0, cash: 1000, income: 0 });
    t.meta.flags.lab = { v: 2, levels: { tokenPricing: 3, promptCache: 2, computeDisc: 10, heatsink: 4, researchSpeed: 8 }, slots: [{ open: true, run: null }] };
    const mods = t.eng.applyModifiers();
    const exp = {
      tokenValueMult: 1.06, cacheValueMult: 1.03, computeMult: 1, memoryMult: 1, costMultCompute: 0.95,
      coolingMult: 1.08, wattsMult: 1, costMultThermal: 1, uplinkMult: 1, costMultIngress: 1, researchTimeMult: 0.92
    };
    const keys = Object.keys(exp).sort().join(',');
    const ok = Object.keys(mods).sort().join(',') === keys &&
      Object.keys(exp).every((k) => Math.abs(mods[k] - exp[k]) < 1e-9) &&
      t.meta.mods.costMultCompute === 0.95 && t.meta.mods.researchTimeMult === 0.92;
    mkCheck('module.modifierAggregation', ok, { mods, exp });
  }

  // 14) API 审计：无 DOM/BOM、无 eval/new Function、无 Math.random、无金额格式化、无禁用字符
  {
    const src = fs.readFileSync(RES_PATH, 'utf8');
    const code = src.split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n');
    const banned = [/document\./, /getComputedStyle/, /localStorage/, /\bwindow\b/, /new Function/, /\beval\s*\(/, /Math\.random/, /innerHTML/, /querySelector/, /toFixed/, /['"]\$['"]/, /[¥￥]/, /[元万亿]/];
    const hits = [];
    for (const rx of banned) { const m = code.match(rx); if (m) hits.push(String(rx) + ' → ' + m[0]); }
    mkCheck('module.apiAudit', hits.length === 0 && src.indexOf("'use strict'") >= 0, { hits, bytes: fs.statSync(RES_PATH).size });
  }
}

// ===================== B) bundle 集成检查 =====================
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
var __res = null;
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
function setCash(v) { el.sim.setCash(v); return el.sim.state.cash; }
function setGems(v) { el.meta.gems = v | 0; return el.meta.gems; }
function attachRes() {
  __res = __resMod.create({
    getMeta: function () { return el.meta; },
    getConfig: function () { return OC.META && OC.META.research ? OC.META.research : null; },
    now: function () { return Date.now(); },
    incomePerSec: function () { return Math.max(0, +incomeAvg(60, true) || 0); },
    getCash: function () { return +el.sim.state.cash || 0; },
    spendCash: function (n) { if (!(el.sim.state.cash >= n)) return false; el.sim.state.cash -= n; return true; },
    spendGems: function (n) { var g = Math.max(0, Math.floor(+el.meta.gems || 0)); if (!(g >= n)) return false; el.meta.gems = g - Math.ceil(n); return true; },
    setModifier: function (key, val) {
      if (!el.meta.mods || typeof el.meta.mods !== 'object') el.meta.mods = {};
      if (el.meta.mods[key] === val) return false;
      el.meta.mods[key] = val;
      Tu();
      return true;
    }
  });
  OH.research = __res;
  __res.applyModifiers();
  __res.tick();
  return true;
}
function cfgSnap() {
  return {
    tvMul: el.C ? el.C.economy.pricePerToken / el.C0.economy.pricePerToken : null,
    ppt: el.C ? el.C.economy.pricePerToken : null,
    ppt0: el.C0 ? el.C0.economy.pricePerToken : null,
    tok: el.C ? el.C.compute.tokPerCoreGHz : null,
    tok0: el.C0 ? el.C0.compute.tokPerCoreGHz : null,
    mods: JSON.parse(JSON.stringify(el.meta.mods)),
    lvl: el.meta.flags && el.meta.flags.lab && el.meta.flags.lab.levels ? JSON.parse(JSON.stringify(el.meta.flags.lab.levels)) : null,
    lab: el.meta.flags && el.meta.flags.lab ? JSON.parse(JSON.stringify(el.meta.flags.lab)) : null
  };
}
function resBrief() {
  if (!__res) return null;
  var s = __res.status();
  return {
    lvl: s.items.map(function (x) { return x.level; }),
    open: s.openSlots, run: s.runningSlots, fresh: s.fresh,
    tv: s.modifiers.tokenValueMult, rt: s.modifiers.researchTimeMult,
    slots: s.slots.map(function (x) { return x.run ? [x.run.id, x.run.remainingSec] : (x.open ? 1 : 0); })
  };
}
function wuFlagsLab(raw) {
  var t = wu({ flags: { lab: raw } });
  return { has: !!(t && t.flags && Object.prototype.hasOwnProperty.call(t.flags, 'lab')), lab: t && t.flags && t.flags.lab ? JSON.parse(JSON.stringify(t.flags.lab)) : null };
}
function saveRaw() {
  save();
  var raw = __getItem(ZOOM.saveKey);
  if (!raw) return null;
  try { var o = JSON.parse(raw); return o && o.meta && o.meta.flags && o.meta.flags.lab ? JSON.parse(JSON.stringify(o.meta.flags.lab)) : null; } catch (e) { return 'ERR:' + e; }
}
function loadFlagsLab() {
  var t = load();
  if (!t) return { ok: false, lab: null };
  el.meta = wu(t.meta);
  au(1, null); // 对应 venue bootOrig：先读 meta 再 au(tier,S) → 原版 Tu() 以已载入 mods 重算 el.C
  return { ok: true, lab: el.meta && el.meta.flags && el.meta.flags.lab ? JSON.parse(JSON.stringify(el.meta.flags.lab)) : null };
}
function metaModsRaw() { return JSON.parse(JSON.stringify(el.meta.mods)); }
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
    'runOffline', 'Bf', 'incomeAvg', 'Tu',
  ];
  vm.runInContext('var __api = OH.api;\n' + aliases.map((n) => `var ${n} = __api.${n};`).join('\n'), ctx);
  vm.runInContext('if (OC.clock) OC.clock.now = function () { return __clockMs; };', ctx);
  const resSrc = fs.readFileSync(RES_PATH, 'utf8');
  vm.runInContext('(function () { var module = { exports: {} }; var exports = module.exports;\n' + resSrc + '\n; globalThis.__resMod = module.exports; })();', ctx);
  vm.runInContext(DRIVER_SRC, ctx);
  const env = {
    ctx, store,
    run(code) { return vm.runInContext(code, ctx); },
    setClock(ms) { clockMs = ms; ctx.__clockMs = ms; },
    getClock() { return clockMs; },
    advance(sec) { clockMs += Math.round(sec * 1000); ctx.__clockMs = clockMs; },
  };
  env.fresh = () => env.run('fresh()');
  env.attach = () => env.run('attachRes()');
  env.cfg = () => env.run('cfgSnap()');
  env.brief = () => env.run('resBrief()');
  return env;
}

function cfgFromBundle() {
  const env = makeBundleEnv();
  const json = env.run('JSON.stringify(OC.META && OC.META.research ? { maxLevel: OC.META.research.maxLevel, secCap: OC.META.research.secCap, priceCapSec: OC.META.research.priceCapSec, slotGems: OC.META.research.slotGems, skipGemsPerMin: OC.META.research.skipGemsPerMin, tabs: OC.META.research.tabs, items: OC.META.research.items } : null)');
  const cfg = JSON.parse(json);
  env.cfg0 = cfg;
  return { env, cfg };
}

function runBundleChecks() {
  console.log('== B) bundle 集成：wu flags 透传 / 修正器经 Tu 落地 / 存档往返 / 无引擎不变 ==');

  // 1) wu() flags 透传 flags.lab（任意嵌套对象原样保留）
  {
    const env = makeBundleEnv();
    const a = env.run('wuFlagsLab({v:2,levels:{tokenPricing:3},slots:[{open:true,run:null},{open:false,run:null}],rocket:{id:"sparrow",seen:1}})');
    const b = env.run('wuFlagsLab("oops")');
    const c = env.run('wuFlagsLab(null)');
    const ok = a.has === true && a.lab.v === 2 && a.lab.levels.tokenPricing === 3 && a.lab.slots.length === 2 && a.lab.slots[0].open === true && a.lab.rocket.id === 'sparrow' &&
      b.has === true && b.lab === true && c.has === true && c.lab === null;
    mkCheck('bundle.wuFlagsLabPassthrough', ok, { a, b, c });
  }

  // 2) 修正器经原版 Tu() 落到 el.C 经济与算力配置（pricePerToken ×1.02 / tokPerCoreGHz ×1.015）
  {
    const env = makeBundleEnv();
    env.fresh(); env.attach();
    const before = env.cfg();
    const r0 = env.run('(function(){ var r = __res.start("tokenPricing"); return r; })()');
    env.advance(75);
    const done0 = env.run('(function(){ var d = __res.tick(); return d; })()');
    const after0 = env.cfg();
    const r1 = env.run('(function(){ var r = __res.start("kernelFusion"); return r; })()');
    env.advance(90);
    const done1 = env.run('(function(){ var d = __res.tick(); return d; })()');
    const after1 = env.cfg();
    const ok = r0.ok === true && r0.cost === 0 && r0.durationSec === 75 && r0.slot === 0 &&
      done0.length === 1 && done0[0].id === 'tokenPricing' && done0[0].level === 1 &&
      Math.abs(after0.mods.tokenValueMult - 1.02) < 1e-9 && Math.abs(after0.tvMul - 1.02) < 1e-9 &&
      Math.abs(after0.ppt - before.ppt0 * 1.02) < Math.abs(before.ppt0) * 1e-9 &&
      before.tvMul === 1 && r1.ok === true && r1.cost === 7 && r1.durationSec === 90 && done1.length === 1 && done1[0].id === 'kernelFusion' && done1[0].level === 1 &&
      Math.abs(after1.tvMul - 1.02) < 1e-9 && Math.abs(after1.tok - after1.tok0 * 1.015) < 1e-9 && Math.abs(after1.mods.computeMult - 1.015) < 1e-9 &&
      after1.lab.levels.tokenPricing === 1 && after1.lab.levels.kernelFusion === 1;
    mkCheck('bundle.modifiersViaTu', ok, { r0, r1, done0, done1, tvMul: after0.tvMul, tv: after0.mods.tokenValueMult, cm: after1.mods.computeMult, ppt: [before.ppt0, after0.ppt], tok: [after1.tok0, after1.tok] });
  }

  // 3) 存档往返：save() 落 flags.lab → load()+wu() 读回 → 新引擎恢复等级 / 修正器 / 槽位
  {
    const env = makeBundleEnv();
    env.fresh(); env.attach();
    env.run('setGems(100)');
    env.run('(function(){ __res.start("tokenPricing"); })()');
    env.advance(75);
    env.run('(function(){ __res.tick(); })()');
    env.run('(function(){ __res.unlockSlot(1); })()');
    env.run('(function(){ __res.start("quantization"); })()');
    const mid = env.brief();
    env.advance(20);
    const savedLab = env.run('saveRaw()');
    const modsLive = env.run('metaModsRaw()');

    const env2 = makeBundleEnv({ store: env.store, clockMs: env.getClock() });
    env2.fresh();
    const loaded = env2.run('loadFlagsLab()');
    const modsAfterLoad = env2.run('metaModsRaw()');
    env2.attach();
    const after = env2.cfg();
    const brief = env2.brief();
    const ok = savedLab && savedLab.v === 2 && savedLab.levels.tokenPricing === 1 &&
      savedLab.slots[0].open === true && savedLab.slots[0].run && savedLab.slots[0].run.id === 'quantization' &&
      savedLab.slots[1].open === true && savedLab.slots[1].run === null &&
      loaded.ok === true && loaded.lab && loaded.lab.levels.tokenPricing === 1 && loaded.lab.slots[0].run && loaded.lab.slots[0].run.id === 'quantization' && loaded.lab.slots[1].open === true &&
      modsLive.tokenValueMult === 1.02 && modsAfterLoad.tokenValueMult === 1.02 && modsAfterLoad.computeMult === 1 &&
      after.lab.levels.tokenPricing === 1 && after.lab.levels.quantization === undefined &&
      Math.abs(after.mods.tokenValueMult - 1.02) < 1e-9 && Math.abs(after.tvMul - 1.02) < 1e-9 &&
      brief.lvl[0] === 1 && brief.open === 2 && brief.run === 1 && brief.slots[0] && brief.slots[0][0] === 'quantization' && brief.slots[0][1] === 70 && brief.slots[1] === 1;
    mkCheck('bundle.persistRoundTrip', ok, { mid, savedLab, loaded: loaded.lab, modsAfterLoad: { tv: modsAfterLoad.tokenValueMult }, after: { lvl: after.lab && after.lab.levels, tvMul: after.tvMul, open: after.lab && after.lab.slots.map((s) => s.open), ppt: after.ppt, ppt0: after.ppt0 }, brief });
  }

  // 4) 未挂引擎：tu 不被调用、meta.mods 与 flags 保持原版默认；挂引擎后 flags.lab 才出现
  {
    const off = makeBundleEnv(); off.fresh(); off.run('setCash(5000)');
    const c0 = off.cfg();
    const on = makeBundleEnv(); on.fresh(); on.run('setCash(5000)'); on.attach();
    const c1 = on.cfg();
    const ok = c0.mods.tokenValueMult === 1 && c0.mods.researchTimeMult === 1 && c0.lab === null &&
      c0.tvMul === 1 && c0.ppt === c0.ppt0 &&
      c1.mods.tokenValueMult === 1 && c1.mods.researchTimeMult === 1 && c1.lab && c1.lab.v === 2 && c1.lab.slots.length === 5 &&
      c1.lab.slots[0].open === true && c1.lab.slots[1].open === false && c1.lab.levels && Object.keys(c1.lab.levels).length === 0 &&
      c1.ppt === c1.ppt0;
    mkCheck('bundle.noEngineUnchanged', ok, { off: { mods: c0.mods.tokenValueMult, lab: c0.lab, tv: c0.tvMul }, on: { mods: c1.mods.tokenValueMult, lab: c1.lab && { v: c1.lab.v, slots: c1.lab.slots.map((s) => s.open), levels: c1.lab.levels }, tv: c1.tvMul } });
  }
}

// ===================== main =====================
fs.mkdirSync(ART_DIR, { recursive: true });
let bundleCfg = null;
try {
  bundleCfg = cfgFromBundle();
  runModuleChecks(bundleCfg.cfg);
  runBundleChecks();
} catch (e) {
  mkCheck('fatal', false, { error: String(e && e.stack || e) });
}
const pass = checks.filter((c) => c.ok).length;
const report = { generatedAt: new Date().toISOString(), checks, pass, total: checks.length, ok: pass === checks.length };
fs.writeFileSync(path.join(ART_DIR, 'd7-research-report.json'), JSON.stringify(report, null, 2));
console.log(`\nchecks: ${pass}/${checks.length} PASS`);
console.log('report: artifacts/d7/d7-research-report.json');
console.log('RESULT: ' + (report.ok ? 'PASS' : 'FAIL'));
process.exit(report.ok ? 0 : 1);

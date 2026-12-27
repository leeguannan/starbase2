#!/usr/bin/env node
// D8 火箭研发页签验证（Node vm，无浏览器）：
//   A) 模块级（minigame/js/gameplay/research.js + 包内 OC.META.research 完整配置，含 116 项 rocketItems）：
//      配置（29 艘 × 4 部件）/ 成本公式（costMult + 两位有效数字向上取整 + 300 秒收入封顶 + 首次免费 + 满级）/
//      时长（secGrowth + researchTimeMult）/ 效果（pctAt，shield 首级 firstGain 0.3）/ 归一化（rocket 等级夹到 4）/
//      开始与完成（不改修正器）/ 宝石加速 / 视频减时 / 执飞火箭 flyRocket（rocket / rocket_<sys> 键与存档往返）/
//      最超值标记（原版 wa()：增幅/成本评分）/ i18n 火箭文案 / API 审计
//   B) bundle 集成（bundle.js + 模块 + 原版 OC.rocketTech）：
//      rocketTech 默认值（sparrow 执飞、height 1、kestrel 13.75、mks）/ scr.lab 同步后 level/mks/height 反映研发等级 /
//      执飞火箭切换与 OCG.alt 解锁判定 / rocket_<sys> 键名 / 500ms 缓存与 invalidate
//
// 用法：node scripts/verify/d8-rocket-run.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BUNDLE = path.join(ROOT, 'minigame', 'js', 'orig', 'bundle.js');
const RES_PATH = path.join(ROOT, 'minigame', 'js', 'gameplay', 'research.js');
const I18N_PATH = path.join(ROOT, 'minigame', 'js', 'stage', 'ui-i18n.js');
const ART_DIR = path.join(ROOT, 'artifacts', 'd8');
const BASE_CLOCK_MS = 1766000000000;
const require = createRequire(import.meta.url);
const resMod = require(RES_PATH);
const i18n = require(I18N_PATH);

const checks = [];
function mkCheck(name, ok, detail) {
  checks.push({ name, ok: !!ok, detail });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}` + (ok ? '' : '  ' + JSON.stringify(detail).slice(0, 800)));
  return !!ok;
}

const SOL_IDS = ['sparrow', 'kestrel', 'heron', 'condor', 'albatross', 'phoenix', 'orion', 'voyager'];
const PART_IDS = { nose: 'rtNose', fins: 'rtFins', shield: 'rtShield', engines: 'rtEngine' };

// 独立实现：两位有效数字向上取整（原版 mt()，用于对照引擎结果）
function sigCeilRef(x) {
  const p = Math.pow(10, Math.max(0, Math.floor(Math.log10(x)) - 1));
  return Math.ceil(x / p) * p;
}
function expRawCost(it, lvl, cap) {
  const base = Math.ceil(it.baseCost * Math.pow(it.costGrowth, lvl));
  const lo = Math.ceil(it.baseCost);
  const raw = cap == null ? base : Math.min(base, Math.max(lo, cap));
  const m = it.costMult ? +it.costMult(lvl) : 1;
  const scaled = Math.max(0, raw * (m > 0 ? m : 1));
  return Math.max(1, Math.ceil(sigCeilRef(scaled)));
}
const r3 = (v) => Math.round(v * 1000) / 1000;

// ===================== A) 模块级检查 =====================
function runModuleChecks(CFG) {
  console.log('== A) 模块级：配置/成本/时长/效果/归一化/开始完成/加速/执飞/最超值/文案/审计 ==');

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

  // 1) 配置：116 项 rocketItems（29 艘 × 4 部件）、11 项基础、rocket 页签首位、字段齐全
  {
    const t = mkEngine({ cash: 1000, income: 0 });
    const s = t.eng.status();
    const rk = s.rocketItems;
    const rkIds = s.rocketIds;
    const partsFor = (rid) => rk.filter((x) => x.rocket === rid).map((x) => x.part);
    const srcFieldsOk = CFG.rocketItems.every((x) =>
      typeof x.pctAt === 'function' && typeof x.costMult === 'function' && typeof x.gainMult === 'function');
    const fieldsOk = srcFieldsOk && rk.every((x) =>
      x.tab === 'rocket' && x.dir === 1 && x.maxLevel === 4 && x.mkEvery === 1 && x.mkMax === 5 &&
      typeof x.rocket === 'string' && typeof x.part === 'string' && typeof x.best === 'boolean' &&
      typeof x.costMult === 'number' && typeof x.gainMult === 'number');
    const idOk = SOL_IDS.every((rid) => {
      const parts = partsFor(rid);
      if (parts.length !== 4) return false;
      return ['nose', 'fins', 'shield', 'engines'].every((p) => {
        const want = rid === 'sparrow' ? PART_IDS[p] : (PART_IDS[p] + '_' + rid);
        return rk.some((x) => x.id === want && x.rocket === rid && x.part === p);
      });
    });
    const noseRow = rk.find((x) => x.id === 'rtNose');
    const liveNose = CFG.rocketItems.find((x) => x.id === 'rtNose');
    const ok = rk.length === 116 && s.items.length === 12 && rkIds.length === 29 && // D14：研究项新增 reliability（火箭项数不变）
      rkIds.indexOf('sparrow') >= 0 && rkIds.indexOf('kestrel') >= 0 && rkIds.indexOf('voyager') >= 0 &&
      s.tabs.length >= 5 && s.tabs[0].id === 'rocket' && s.tabs.map((x) => x.id).slice(0, 5).join(',') === 'rocket,general,ingress,compute,thermal' &&
      fieldsOk && idOk &&
      noseRow && noseRow.tab === 'rocket' && noseRow.perLevel > 0 && liveNose.baseCost > 0 && liveNose.baseSec > 0 &&
      noseRow.level === 0 && noseRow.maxLevel === 4 && noseRow.mk === 1 && noseRow.mkMax === 5 && noseRow.maxed === false &&
      typeof noseRow.costMult === 'number' && typeof noseRow.gainMult === 'number' &&
      s.rocketChoice === null && s.rocketItems.every((x) => x.best === false || x.best === true);
    mkCheck('module.configRocketItems', ok, { n: rk.length, ids: rkIds.length, tabs: s.tabs.map((x) => x.id), nose: noseRow && { id: noseRow.id, mk: noseRow.mk, liveBaseCost: liveNose.baseCost, liveBaseSec: liveNose.baseSec }, fieldsOk, srcFieldsOk, idOk });
  }

  // 2) 成本公式：rocket 项 = max(1, ceil(sigCeil(min(ceil(baseCost×costGrowth^lvl), max(ceil(baseCost), priceCap)) × costMult(lvl))))；
  //    首次全新鲜免费；满级 null；300 秒收入封顶生效
  {
    const spNose = CFG.rocketItems.find((x) => x.id === 'rtNose');
    const spShield = CFG.rocketItems.find((x) => x.id === 'rtShield');
    const ksNose = CFG.rocketItems.find((x) => x.id === 'rtNose_kestrel');
    let allOk = true;
    const samples = [];
    for (const it of [spNose, spShield, ksNose]) {
      for (let lvl = 0; lvl <= 3; lvl++) {
        const t = mkEngine({ cash: 1e15, income: 0 });
        t.meta.flags.lab = { v: 2, levels: { tokenPricing: 1, [it.id]: lvl }, slots: [{ open: true, run: null }] };
        const got = t.eng.cost(it.id);
        const exp = expRawCost(it, lvl, null);
        if (got !== exp) allOk = false;
        samples.push([it.id, lvl, got, exp]);
      }
    }
    // 首次免费（全新鲜时 rocket 项 cost 也为 0）
    const tf = mkEngine({ cash: 1000, income: 0 });
    const freeCost = tf.eng.cost('rtNose');
    const freeStart = tf.eng.start('rtNose');
    // 满级
    const tm = mkEngine({ cash: 1e15, income: 0 });
    tm.meta.flags.lab = { v: 2, levels: { rtNose: 4, tokenPricing: 1 }, slots: [{ open: true, run: null }] };
    const sm = tm.eng.status();
    const maxedRow = sm.rocketItems.find((x) => x.id === 'rtNose');
    const maxedStart = tm.eng.start('rtNose');
    // 封顶：income=0.05 → cap = sigCeil(15) = 16；sparrow nose lvl4 base=ceil(6×1.42^4)=25 → min(25, max(6,16))=16
    const tc = mkEngine({ cash: 1e15, income: 0.05 });
    tc.meta.flags.lab = { v: 2, levels: { rtNose: 4, tokenPricing: 1 }, slots: [{ open: true, run: null }] };
    const capVal = tc.eng.status().priceCap;
    const capRef = sigCeilRef(0.05 * 300); // priceCap = sigCeil(收入×300) = 15
    const capExp = expRawCost(spNose, 3, capRef);
    // 用 lvl 3（未满级）比较封顶
    const tc2 = mkEngine({ cash: 1e15, income: 0.05 });
    tc2.meta.flags.lab = { v: 2, levels: { rtNose: 3, tokenPricing: 1 }, slots: [{ open: true, run: null }] };
    const capCost = tc2.eng.cost('rtNose');
    const capExp2 = expRawCost(spNose, 3, capVal);
    const capHigh = (() => {
      const th = mkEngine({ cash: 1e15, income: 1e9 });
      th.meta.flags.lab = { v: 2, levels: { rtNose: 3, tokenPricing: 1 }, slots: [{ open: true, run: null }] };
      return th.eng.cost('rtNose') === expRawCost(spNose, 3, null);
    })();
    const ok = allOk && freeCost === 0 && freeStart.ok === true && freeStart.cost === 0 &&
      maxedRow && maxedRow.maxed === true && maxedRow.cost === null && maxedRow.durationSec === null && maxedRow.nextEffectPct === null &&
      maxedStart.ok === false && maxedStart.reason === 'maxed' &&
      capVal === capRef && capRef === 15 && capCost === capExp && capExp2 === expRawCost(spNose, 3, capRef) && capHigh;
    mkCheck('module.rocketCostFormula', ok, { allOk, samples: samples.slice(0, 6), freeCost, freeStart, maxed: maxedRow && { cost: maxedRow.cost, maxed: maxedRow.maxed }, maxedStart, capVal, capCost, capExp2, capHigh });
  }

  // 3) 时长与效果：时长 = max(1, round(min(secCap, baseSec×secGrowth^lvl) × (mkEvery>1?2:1) × researchTimeMult))；
  //    效果 = 原版 pctAt(lvl)（shield 首级 firstGain 0.3 → +30%）
  {
    const spNose = CFG.rocketItems.find((x) => x.id === 'rtNose');
    const spShield = CFG.rocketItems.find((x) => x.id === 'rtShield');
    let durOk = true;
    const durSamples = [];
    for (const it of [spNose, spShield]) {
      for (let lvl = 0; lvl <= 4; lvl++) {
        const t = mkEngine({ cash: 1000, income: 0 });
        t.meta.mods.researchTimeMult = 0.95;
        t.meta.flags.lab = { v: 2, levels: { tokenPricing: 1, [it.id]: lvl }, slots: [{ open: true, run: null }] };
        const got = t.eng.durationSec(it.id);
        const exp = Math.max(1, Math.round(Math.min(CFG.secCap, it.baseSec * Math.pow(it.secGrowth, lvl)) * (it.mkEvery > 1 ? 2 : 1) * 0.95));
        if (got !== exp) durOk = false;
        durSamples.push([it.id, lvl, got, exp]);
      }
    }
    const t = mkEngine({ cash: 1000, income: 0 });
    const d0 = t.eng.durationSec('rtNose', 0); // 原版 rocket/tech.js 缩放后的 baseSec（含 a×ht(sparrow)）
    const dShield0 = t.eng.durationSec('rtShield', 0);
    t.meta.flags.lab = { v: 2, levels: { rtNose: 1, rtShield: 1, tokenPricing: 1 }, slots: [{ open: true, run: null }] };
    const s = t.eng.status();
    const noseRow = s.rocketItems.find((x) => x.id === 'rtNose');
    const shieldRow = s.rocketItems.find((x) => x.id === 'rtShield');
    let pctOk = true;
    for (let lvl = 0; lvl <= 4; lvl++) {
      if (Math.abs(t.eng.effectAt('rtNose', lvl) - spNose.pctAt(lvl)) > 1e-9) pctOk = false;
      if (Math.abs(t.eng.effectAt('rtShield', lvl) - spShield.pctAt(lvl)) > 1e-9) pctOk = false;
    }
    const ok = durOk && d0 === spNose.baseSec && dShield0 === spShield.baseSec &&
      pctOk && t.eng.effectAt('rtNose', 0) === 0 && t.eng.effectAt('rtShield', 0) === 0 &&
      Math.abs(t.eng.effectAt('rtShield', 1) - 30) < 1e-9 &&
      noseRow.level === 1 && Math.abs(noseRow.effectPct - r3(spNose.pctAt(1))) < 1e-9 &&
      Math.abs(noseRow.nextEffectPct - r3(spNose.pctAt(2))) < 1e-9 &&
      Math.abs(shieldRow.effectPct - 30) < 1e-9 && Math.abs(shieldRow.nextEffectPct - r3(spShield.pctAt(2))) < 1e-9 &&
      noseRow.mk === 2 && noseRow.mkMax === 5;
    mkCheck('module.rocketDurationEffect', ok, { durOk, durSamples: durSamples.slice(0, 4), d0, dShield0, pctOk, nose: noseRow && { effectPct: noseRow.effectPct, next: noseRow.nextEffectPct, mk: noseRow.mk }, shield: shieldRow && { effectPct: shieldRow.effectPct, next: shieldRow.nextEffectPct } });
  }

  // 4) 归一化：rocket 等级夹到 maxLevel 4、非数值/负数丢弃、rocket 运行保留、rocket* 对象保留
  {
    const bad = resMod.normalize({
      v: 2,
      levels: { rtNose: 99, rtNose_kestrel: -2, rtFins_heron: '3', rtEngine_condor: 4, rtShield_voyager: 5, tokenPricing: 7, nope: 3 },
      slots: [
        { open: true, run: { id: 'rtNose_kestrel', from: 1, start: 10, dur: 500 } },
        { open: false, run: { id: 'rtFins_heron', from: 0, start: 1, dur: 5 } }
      ],
      rocket: { id: 'kestrel', seen: 3 },
      rocket_vega: { id: 'perseus', seen: 1 }
    }, CFG);
    const ok = bad.v === 2 && bad.levels.rtNose === 4 && bad.levels.rtNose_kestrel === undefined &&
      bad.levels.rtFins_heron === 3 && bad.levels.rtEngine_condor === 4 && bad.levels.rtShield_voyager === 4 &&
      bad.levels.tokenPricing === 7 && bad.levels.nope === undefined &&
      bad.slots.length === 5 && bad.slots[0].open === true && bad.slots[0].run && bad.slots[0].run.id === 'rtNose_kestrel' &&
      bad.slots[0].run.from === 1 && bad.slots[0].run.dur === 500 &&
      bad.slots[1].open === false && bad.slots[1].run === null &&
      bad.rocket && bad.rocket.id === 'kestrel' && bad.rocket.seen === 3 &&
      bad.rocket_vega && bad.rocket_vega.id === 'perseus' && bad.rocket_vega.seen === 1;
    mkCheck('module.rocketNormalize', ok, { levels: bad.levels, slots: bad.slots.slice(0, 2), rocket: bad.rocket, rocket_vega: bad.rocket_vega });
  }

  // 5) 开始与完成：首次免费 → 270 秒完成 → 等级 1、MK 2；不改动 mods；完成后非首次成本生效
  {
    const t = mkEngine({ cash: 0, income: 0 });
    const r = t.eng.start('rtNose');
    t.advance(r.durationSec - 1);
    const early = t.eng.tick();
    const sEarly = t.eng.status();
    t.advance(1);
    const done = t.eng.tick();
    const s = t.eng.status();
    const row = s.rocketItems.find((x) => x.id === 'rtNose');
    const costAfter = t.eng.cost('rtNose');
    const spNose = CFG.rocketItems.find((x) => x.id === 'rtNose');
    const modVals = Object.keys(t.meta.mods).map((k) => t.meta.mods[k]);
    const modAllOne = modVals.length >= 11 && modVals.every((v) => v === 1);
    const snapModOne = Object.keys(s.modifiers).every((k) => s.modifiers[k] === 1);
    const ok = r.ok === true && r.kind === 'start' && r.cost === 0 && r.durationSec === spNose.baseSec && r.slot === 0 &&
      early.length === 0 && sEarly.slots[0].run && sEarly.slots[0].run.remainingSec === 1 &&
      done.length === 1 && done[0].id === 'rtNose' && done[0].level === 1 && done[0].method === 'timer' &&
      row && row.level === 1 && row.maxed === false && row.running === false && row.mk === 2 &&
      s.runningSlots === 0 && s.slots[0].run === null && s.fresh === false &&
      modAllOne && snapModOne && t.meta.mods.tokenValueMult === 1 &&
      t.meta.flags.lab.levels.rtNose === 1 &&
      costAfter === expRawCost(spNose, 1, null);
    mkCheck('module.rocketStartComplete', ok, { r, early, sEarlyRun: sEarly.slots[0].run, done, row: row && { level: row.level, mk: row.mk, effectPct: row.effectPct }, mods: t.meta.mods, costAfter });
  }

  // 6) 宝石加速：skipCost = max(1, ceil(剩余/60) × skipGemsPerMin)；扣宝石完成 rocket 项
  {
    const t = mkEngine({ gems: 0, cash: 1e9, income: 0 });
    const kFins = CFG.rocketItems.find((x) => x.id === 'rtFins_kestrel');
    t.meta.flags.lab = { v: 2, levels: { tokenPricing: 1 }, slots: [{ open: true, run: null }] };
    const r = t.eng.start('rtFins_kestrel');
    t.advance(1);
    const sc = t.eng.skipCost(0);
    const poor = t.eng.skip(0);
    t.meta.gems = 500;
    const g0 = t.meta.gems;
    const sk = t.eng.skip(0);
    const s = t.eng.status();
    const row = s.rocketItems.find((x) => x.id === 'rtFins_kestrel');
    const ok = r.ok === true && r.cost === expRawCost(kFins, 0, null) && r.durationSec === t.eng.durationSec('rtFins_kestrel', 0) &&
      sc === Math.max(1, Math.ceil((r.durationSec - 1) / 60)) && poor.ok === false && poor.reason === 'need-gems' && poor.need === sc &&
      sk.ok === true && sk.method === 'gems' && sk.level === 1 && sk.gems === sc &&
      t.meta.gems === g0 - sc && row && row.level === 1 && row.mk === 2 && s.runningSlots === 0 && s.slots[0].run === null;
    mkCheck('module.rocketSkip', ok, { r, sc, poor, sk, gems: t.meta.gems, row: row && { level: row.level, mk: row.mk } });
  }

  // 7) 视频减时：短研发（≤1800 秒）直接完成；长研发（>1800 秒）start -= 1800 后计时完成
  {
    const t = mkEngine({ gems: 0, cash: 1e9, income: 0 });
    t.eng.start('rtShield'); // 330 秒 ≤ 1800
    const dur = t.eng.durationSec('rtShield', 0);
    const spShield0 = CFG.rocketItems.find((x) => x.id === 'rtShield');
    const c1 = t.eng.adCut(0);
    const s1 = t.eng.status();
    const row1 = s1.rocketItems.find((x) => x.id === 'rtShield');
    const longIt = CFG.rocketItems.find((x) => x.baseSec > 1800);
    let longOk = true;
    let longDetail = null;
    if (longIt) {
      const t2 = mkEngine({ gems: 0, cash: 1e9, income: 0 });
      t2.meta.flags.lab = { v: 2, levels: { tokenPricing: 1 }, slots: [{ open: true, run: null }] };
      const r2 = t2.eng.start(longIt.id);
      const c2 = t2.eng.adCut(0);
      const s2 = t2.eng.status();
      const remain = s2.slots[0].run ? s2.slots[0].run.remainingSec : -1;
      t2.advance(r2.durationSec - 1800);
      const done2 = t2.eng.tick();
      const row2 = t2.eng.status().rocketItems.find((x) => x.id === longIt.id);
      longOk = r2.ok === true && c2.ok === true && c2.method === 'ad' && c2.secCut === 1800 && c2.completed === false &&
        remain === r2.durationSec - 1800 && done2.length === 1 && done2[0].id === longIt.id && done2[0].level === 1 &&
        done2[0].method === 'timer' && row2 && row2.level === 1;
      longDetail = { id: longIt.id, dur: r2.durationSec, c2, remain, done2 };
    }
    const ok = dur === spShield0.baseSec && c1.ok === true && c1.method === 'ad' && c1.secCut === spShield0.baseSec && c1.completed === true && c1.level === 1 &&
      row1 && row1.level === 1 && Math.abs(row1.effectPct - 30) < 1e-9 && s1.runningSlots === 0 && longOk;
    mkCheck('module.rocketAdCut', ok, { dur, c1, row1: row1 && { level: row1.level, effectPct: row1.effectPct }, longOk, longDetail });
  }

  // 8) 执飞火箭：flyRocket 写 flags.lab.rocket(_sys) = { id, seen }；非法火箭拒绝；key 规则；存档往返
  {
    const t = mkEngine({ gems: 0, cash: 1000, income: 0 });
    const f1 = t.eng.flyRocket('kestrel', 3);
    const s1 = t.eng.status();
    const st1 = JSON.parse(JSON.stringify(t.eng.state()));
    const f2 = t.eng.flyRocket('sparrow', 0);
    const fBad = t.eng.flyRocket('nope', 1);
    const fBad2 = t.eng.flyRocket('', 1);
    const fKey = t.eng.flyRocket('kestrel', 2, 'rocket_vega');
    const fKeyBad = t.eng.flyRocket('kestrel', -5, 'bogus key!');
    const meta2 = JSON.parse(JSON.stringify(t.meta));
    const t2 = mkEngine({ meta: meta2 });
    const s2 = t2.eng.status();
    const ok = f1.ok === true && f1.kind === 'flyRocket' && f1.id === 'kestrel' && f1.key === 'rocket' && f1.seen === 3 &&
      s1.rocketChoice && s1.rocketChoice.id === 'kestrel' && s1.rocketChoice.seen === 3 &&
      st1.rocket && st1.rocket.id === 'kestrel' && st1.rocket.seen === 3 && st1.v === 2 &&
      f2.ok === true && f2.seen === 0 && fBad.ok === false && fBad.reason === 'bad-rocket' &&
      fBad2.ok === false && fBad2.reason === 'bad-rocket' &&
      fKey.ok === true && fKey.key === 'rocket_vega' && t.meta.flags.lab.rocket_vega && t.meta.flags.lab.rocket_vega.id === 'kestrel' && t.meta.flags.lab.rocket_vega.seen === 2 &&
      fKeyBad.ok === true && fKeyBad.key === 'rocket' && fKeyBad.seen === 0 && t.meta.flags.lab.rocket.id === 'kestrel' && t.meta.flags.lab.rocket.seen === 0 &&
      t.evts.some((e) => e.k === 'rocket') &&
      s2.rocketChoice && s2.rocketChoice.id === 'kestrel' && s2.rocketChoice.seen === 0;
    mkCheck('module.flyRocket', ok, { f1, s1choice: s1.rocketChoice, st1rocket: st1.rocket, f2, fBad, fKey, fKeyBad, s2choice: s2.rocketChoice });
  }

  // 9) 最超值标记（原版 wa()）：每艘火箭未满级时有且仅有 1 项 best（增幅/非首次成本评分最高）；
  //    与独立计算一致；4 项全满级时无 best
  {
    const t = mkEngine({ cash: 1e15, income: 0 });
    t.meta.flags.lab = { v: 2, levels: { tokenPricing: 1 }, slots: [{ open: true, run: null }] };
    const s = t.eng.status();
    function bestOf(rid) {
      const rows = s.rocketItems.filter((x) => x.rocket === rid);
      let bestId = null, bestSc = -1;
      for (const row of rows) {
        const cur = row.effectPct || 0;
        const next = row.nextEffectPct != null ? row.nextEffectPct : cur;
        const ratio = ((100 + next) / Math.max(0.0001, 100 + cur)) - 1;
        const sc = Math.max(0, ratio) / Math.max(1, row.cost);
        if (sc > bestSc) { bestSc = sc; bestId = row.id; }
      }
      const bestRows = rows.filter((x) => x.best).map((x) => x.id);
      return { rows: rows.map((x) => [x.id, x.best ? 1 : 0]), bestRows, bestId, n: rows.length };
    }
    const sp = bestOf('sparrow');
    const ks = bestOf('kestrel');
    const vy = bestOf('voyager');
    const all4 = t.meta.flags.lab.levels;
    // 满级：sparrow 4 项等级 4
    const t2 = mkEngine({ cash: 1e15, income: 0 });
    t2.meta.flags.lab = { v: 2, levels: { tokenPricing: 1, rtNose: 4, rtFins: 4, rtShield: 4, rtEngine: 4 }, slots: [{ open: true, run: null }] };
    const s2 = t2.eng.status();
    const spMaxBest = s2.rocketItems.filter((x) => x.rocket === 'sparrow' && x.best).length;
    const ok = sp.n === 4 && sp.bestRows.length === 1 && sp.bestRows[0] === sp.bestId &&
      ks.n === 4 && ks.bestRows.length === 1 && ks.bestRows[0] === ks.bestId &&
      vy.n === 4 && vy.bestRows.length === 1 && vy.bestRows[0] === vy.bestId &&
      s2.rocketItems.filter((x) => x.rocket === 'sparrow').every((x) => x.maxed === true && x.best === false) && spMaxBest === 0;
    mkCheck('module.bestFlag', ok, { sp, ks, vy, spMaxBest, lv: Object.keys(all4).length });
  }

  // 10) i18n 火箭文案：页签键序 / 8 艘火箭中文名 / 4 部件名 / 样例输出 / 无禁用字符
  {
    const R = i18n.RESEARCH;
    const tabKeys = Object.keys(R.TAB_LABELS).join(',');
    const tabVals = Object.keys(R.TAB_LABELS).map((k) => R.TAB_LABELS[k]).join(',');
    const nameOk = SOL_IDS.every((id) => typeof R.ROCKET_NAMES[id] === 'string' && /^[\u4e00-\u9fff]+$/.test(R.ROCKET_NAMES[id]));
    const partOk = ['nose', 'fins', 'shield', 'engines'].every((p) => typeof R.PART_NAMES[p] === 'string' && /^[\u4e00-\u9fff]+$/.test(R.PART_NAMES[p]));
    const samples = {
      rn: R.rocketName('sparrow', 1), rnFallback: R.rocketName('x', 3), rp: R.rocketPartName('nose'), rpFallback: R.rocketPartName('x'),
      rc: R.ROCKET_RANGE_CURRENT('40 KM'), rr: R.ROCKET_RANGE_READY('550 KM'), rl: R.ROCKET_RANGE_LOCKED('550 KM'),
      mka: R.ROCKET_MK_ARROW(1, 2), mkm: R.ROCKET_MK_MAX(5, 5),
      eff: R.ROCKET_EFFECT('0%', '+12.2%'), effMax: R.ROCKET_EFFECT_MAX('+12.2%'),
      ms: R.MSG_ROCKET_START('鼻锥', 2), md: R.MSG_ROCKET_DONE('鼻锥', 2, 4), mdf: R.MSG_ROCKET_DONE_FREE('鼻锥', 2), mda: R.MSG_ROCKET_AD_DONE('鼻锥', 2),
      mf: R.MSG_ROCKET_FLY('红隼')
    };
    const okSamples = samples.rn === '麻雀' && samples.rnFallback === '火箭 3' && samples.rp === '鼻锥' && samples.rpFallback === '部件' &&
      samples.rc === '有效射程 40 KM' && samples.rr === '该火箭射程 550 KM' && samples.rl === '初始射程 550 KM' &&
      samples.mka === 'MK1 → MK2' && samples.mkm === 'MK5 / 5' &&
      samples.eff === '射程 0% → +12.2%' && samples.effMax === '射程 +12.2% · 已满级' &&
      samples.ms === '已开始研发：鼻锥（MK2）' && samples.md === '鼻锥 完成，MK2（宝石 -4）' &&
      samples.mdf === '鼻锥 完成，MK2' && samples.mda === '鼻锥 完成，MK2' && samples.mf === '已设为执飞火箭：红隼' &&
      R.ROCKET_FLYING === '执飞中' && R.ROCKET_FLY === '设为执飞' && R.ROCKET_LOCKED === '未解锁' &&
      R.TAG_BEST === '最超值' && R.TAG_GAIN === '高增益' && R.TAG_SALE === '折扣' &&
      R.MSG_ROCKET_CURRENT === '该火箭正在执飞' && R.MSG_ROCKET_LOCKED === '该火箭尚未解锁' && R.MSG_ROCKET_BAD === '火箭状态已变化，请重试。' &&
      R.ROCKET_HINT_CURRENT === '4 个部件共同提升飞行高度' &&
      R.ROCKET_HINT_READY === '已解锁，设为执飞后全站发射使用' &&
      R.ROCKET_HINT_LOCKED === '达成对应里程碑后解锁，拥有独立部件';
    // 文案禁用字符审计：D8 新增火箭文案不得出现 ¥￥元万亿 或 '$' 字面量（全文件其他组含正则锚点 $，故按值审计）
    const rocketStrings = [
      ...Object.keys(R.TAB_LABELS).map((k) => R.TAB_LABELS[k]),
      ...Object.keys(R.ROCKET_NAMES).map((k) => R.ROCKET_NAMES[k]),
      ...Object.keys(R.PART_NAMES).map((k) => R.PART_NAMES[k]),
      R.ROCKET_STAT, R.ROCKET_FLYING, R.ROCKET_FLY, R.ROCKET_LOCKED,
      samples.rc, samples.rr, samples.rl, R.ROCKET_HINT_CURRENT, R.ROCKET_HINT_READY, R.ROCKET_HINT_LOCKED,
      samples.mka, samples.mkm, samples.eff, samples.effMax,
      R.TAG_BEST, R.TAG_GAIN, R.TAG_SALE,
      samples.ms, samples.md, samples.mdf, samples.mda, samples.mf,
      R.MSG_ROCKET_CURRENT, R.MSG_ROCKET_LOCKED, R.MSG_ROCKET_BAD
    ];
    const hits = [];
    for (const str of rocketStrings) for (const ch of ['¥', '￥', '元', '万', '亿', '$']) if (String(str).indexOf(ch) >= 0) hits.push(String(str));
    const ok = tabKeys === 'rocket,general,ingress,compute,thermal,reliability' &&
      tabVals === '火箭,通用,工厂,货舱,发射塔,可靠性' &&
      nameOk && partOk && okSamples && hits.length === 0;
    mkCheck('module.i18nRocketCopy', ok, { tabKeys, tabVals, nameOk, partOk, okSamples, hits, samples });
  }

  // 11) API 审计：research.js 无 DOM/BOM、无 eval/new Function、无 Math.random、无金额格式化、无禁用字符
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
function writeScrLab() {
  var json = JSON.stringify(__res.state());
  OH.storage.setItem('starharbor.save.scr.lab', json);
  if (OC.rocketTech && typeof OC.rocketTech.invalidate === 'function') OC.rocketTech.invalidate();
  return json;
}
function scrLabRaw() { return __getItem('starharbor.save.scr.lab'); }
function setScrLab(obj) {
  OH.storage.setItem('starharbor.save.scr.lab', JSON.stringify(obj));
  if (OC.rocketTech && typeof OC.rocketTech.invalidate === 'function') OC.rocketTech.invalidate();
  return true;
}
function rtSnap() {
  var rt = OC.rocketTech;
  var cur = rt.current();
  var mks = rt.mks();
  return {
    cur: cur ? cur.id : null,
    newest: rt.newest(),
    better: !!rt.betterAvail(),
    height: rt.height(),
    hK: rt.height('kestrel'),
    mks: { hull: mks.hull, nose: mks.nose, fins: mks.fins, engines: mks.engines, shield: mks.shield },
    levelNose: rt.level('nose'),
    levelNoseK: rt.level('nose', 'kestrel'),
    pickKey: rt.pickKey(),
    pickKeyVega: rt.pickKey('vega'),
    startKm: rt.START_KM, mkEvery: rt.MK_EVERY, mkMax: rt.MK_MAX, maxLv: rt.MAX_LV,
    store: rt.store,
    nRockets: rt.ROCKETS.length,
    ids: rt.ROCKETS.map(function (r) { return r.id; }),
    nAll: rt.ALL_ROCKETS.length,
    nParts: rt.ALL_PARTS.length,
    unlocked: rt.ALL_ROCKETS.map(function (r) { return r.id + ':' + (rt.unlocked(r) ? 1 : 0); }),
    tabs0: OC.META.research.tabs[0] && OC.META.research.tabs[0].id
  };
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
  env.rt = () => env.run('rtSnap()');
  return env;
}

function cfgFromBundle() {
  const env = makeBundleEnv();
  const live = env.run('OC.META && OC.META.research ? OC.META.research : null');
  if (!live) throw new Error('OC.META.research 缺失');
  // 保留 rocketItems 上的原版函数（pctAt/costMult/gainMult），不做 JSON 序列化
  const cfg = {
    maxLevel: live.maxLevel, secCap: live.secCap, priceCapSec: live.priceCapSec,
    slotGems: live.slotGems, skipGemsPerMin: live.skipGemsPerMin,
    tabs: live.tabs, items: live.items, rocketItems: live.rocketItems,
    adCutMin: live.adCutMin
  };
  return { env, cfg };
}

function runBundleChecks(CFG, env0) {
  console.log('== B) bundle 集成：rocketTech 默认值 / scr.lab 等级同步 / 执飞解锁 / 缓存失效 ==');
  const spNose = CFG.rocketItems.find((x) => x.id === 'rtNose');
  const pct1 = spNose.pctAt(1);
  const pct2 = spNose.pctAt(2);

  // 1) 默认值：sparrow 执飞、height 1、kestrel 13.75、mks 全 1、8 艘太阳系 / 29 艘全部 / 116 部件；无 alt 仅 sparrow 解锁
  {
    const env = makeBundleEnv();
    env.fresh();
    const r = env.rt();
    const idsOk = SOL_IDS.every((id, i) => r.ids[i] === id);
    // at:null 的火箭恒解锁（原版 A()）：太阳系 sparrow + 其他系统首艘 lynx / gull
    const unlockedOn = r.unlocked.filter((x) => x.endsWith(':1')).join(',');
    const unlockedOk = r.unlocked.indexOf('sparrow:1') >= 0 && r.unlocked.indexOf('kestrel:0') >= 0 &&
      r.unlocked.indexOf('voyager:0') >= 0 && unlockedOn === 'sparrow:1,lynx:1,gull:1';
    const ok = r.cur === 'sparrow' && r.newest === 0 && r.better === false && r.height === 1 && r.hK === 13.75 &&
      r.mks.hull === 0 && r.mks.nose === 1 && r.mks.fins === 1 && r.mks.engines === 1 && r.mks.shield === 1 &&
      r.levelNose === 0 && r.levelNoseK === 0 && r.pickKey === 'rocket' && r.pickKeyVega === 'rocket_vega' &&
      r.startKm === 40 && r.mkEvery === 1 && r.mkMax === 5 && r.maxLv === 4 && r.store === 'scr.lab' &&
      r.nRockets === 8 && idsOk && r.nAll === 29 && r.nParts === 116 && unlockedOk && r.tabs0 === 'rocket';
    mkCheck('bundle.rocketTechDefaults', ok, r);
  }

  // 2) scr.lab 同步：完成 rtNose → state → scr.lab + invalidate → rocketTech.level/mks/height 反映等级；
  //    手写 scr.lab（rtNose=2）再 invalidate → level/mks/height 跟随；kestrel 不受 sparrow 部件影响
  {
    const env = makeBundleEnv();
    env.fresh(); env.attach();
    env.run('(function(){ __res.start("rtNose"); })()');
    env.advance(270);
    env.run('(function(){ __res.tick(); })()');
    const raw = env.run('writeScrLab()');
    const r1 = env.rt();
    const parsed = JSON.parse(raw);
    env.run('setScrLab({ v: 2, levels: { rtNose: 2 }, slots: [{ open: true, run: null }] })');
    const r2 = env.rt();
    const expH1 = 1 + pct1 / 100;
    const expH2 = 1 + pct2 / 100;
    const ok = parsed.v === 2 && parsed.levels && parsed.levels.rtNose === 1 &&
      r1.levelNose === 1 && r1.mks.nose === 2 && r1.mks.fins === 1 && r1.mks.engines === 1 && r1.mks.shield === 1 &&
      Math.abs(r1.height - expH1) < 1e-9 && Math.abs(r1.hK - 13.75) < 1e-9 && r1.levelNoseK === 0 &&
      r2.levelNose === 2 && r2.mks.nose === 3 && Math.abs(r2.height - expH2) < 1e-9 && r2.cur === 'sparrow';
    mkCheck('bundle.scrLabLevelSync', ok, { parsed: { v: parsed.v, levels: parsed.levels }, r1: { lv: r1.levelNose, mks: r1.mks, height: r1.height }, expH1, r2: { lv: r2.levelNose, mks: r2.mks, height: r2.height }, expH2, hK: r1.hK });
  }

  // 3) 执飞与解锁：无 alt 时锁定火箭写入 rocket 后 current() 回落 sparrow；注入 OCG.alt.reachedId=true → 全部解锁、
  //    current() 采用 rocket.id，height 按 kestrel 射程倍率；切换 heron 再 invalidate 后 current 跟随；去除 alt 回落
  {
    const env = makeBundleEnv();
    env.fresh(); env.attach();
    env.run('(function(){ __res.flyRocket("kestrel", 7); writeScrLab(); })()');
    const rL = env.rt();
    const lab1 = env.run('JSON.parse(scrLabRaw())');
    const noAltOk = rL.cur === 'sparrow' && rL.levelNose === 0 && lab1.rocket && lab1.rocket.id === 'kestrel' && lab1.rocket.seen === 7;
    env.run('(function(){ OCG.alt = { reachedId: function(){ return true; } }; OC.rocketTech.invalidate(); })()');
    const rA = env.rt();
    const altUnlocked = rA.unlocked.every((x) => x.endsWith(':1'));
    const altOk = altUnlocked && rA.newest === 7 && rA.cur === 'kestrel' && Math.abs(rA.height - 13.75) < 1e-9 && rA.better === true;
    env.run('(function(){ __res.flyRocket("heron", 5); writeScrLab(); })()');
    const rH = env.rt();
    const heronK = 6500 / 40;
    const heronOk = rH.cur === 'heron' && Math.abs(rH.height - heronK) < 1e-9 && rH.newest === 7;
    env.run('(function(){ delete OCG.alt; OC.rocketTech.invalidate(); })()');
    const rBack = env.rt();
    const backOk = rBack.cur === 'sparrow' && rBack.height === 1 && rBack.unlocked.filter((x) => x.endsWith(':1')).length === 3;
    const ok = noAltOk && altUnlocked && altOk && heronOk && backOk;
    mkCheck('bundle.flyRocketAndUnlock', ok, { noAlt: { cur: rL.cur, lab1: lab1.rocket }, alt: { cur: rA.cur, h: rA.height, newest: rA.newest, unlocked: altUnlocked }, heron: { cur: rH.cur, h: rH.height }, back: { cur: rBack.cur, h: rBack.height, unlockedN: rBack.unlocked.filter((x) => x.endsWith(':1')).length } });
  }

  // 4) 500ms 缓存与 invalidate：scr.lab 变更但未 invalidate 且未过 500ms 时读到旧缓存；过期或 invalidate 后读到新值
  {
    const env = makeBundleEnv();
    env.fresh();
    const r0 = env.rt(); // 建立缓存
    env.run('OH.storage.setItem("starharbor.save.scr.lab", JSON.stringify({ v: 2, levels: { rtNose: 3 }, slots: [{ open: true, run: null }] }))');
    const rCached = env.rt(); // 未过期未 invalidate → 旧值
    env.advance(0.6);
    const rExpired = env.rt(); // 500ms 过期 → 新值
    env.run('setScrLab({ v: 2, levels: { rtNose: 4 }, slots: [{ open: true, run: null }] })');
    const rInvalid = env.rt(); // invalidate → 立即新值
    const ok = r0.levelNose === 0 && rCached.levelNose === 0 && rExpired.levelNose === 3 && rInvalid.levelNose === 4 && rInvalid.mks.nose === 5 &&
      Math.abs(rExpired.height - (1 + spNose.pctAt(3) / 100)) < 1e-9 && Math.abs(rInvalid.height - (1 + spNose.pctAt(4) / 100)) < 1e-9;
    mkCheck('bundle.scrLabCacheInvalidate', ok, { lv: [r0.levelNose, rCached.levelNose, rExpired.levelNose, rInvalid.levelNose], h: [rExpired.height, rInvalid.height] });
  }
}

// ===================== main =====================
fs.mkdirSync(ART_DIR, { recursive: true });
let bundleCfg = null;
try {
  bundleCfg = cfgFromBundle();
  runModuleChecks(bundleCfg.cfg);
  runBundleChecks(bundleCfg.cfg, bundleCfg.env);
} catch (e) {
  mkCheck('fatal', false, { error: String(e && e.stack || e) });
}
const pass = checks.filter((c) => c.ok).length;
const report = { generatedAt: new Date().toISOString(), checks, pass, total: checks.length, ok: pass === checks.length };
fs.writeFileSync(path.join(ART_DIR, 'd8-rocket-report.json'), JSON.stringify(report, null, 2));
console.log(`\nchecks: ${pass}/${checks.length} PASS`);
console.log('report: artifacts/d8/d8-rocket-report.json');
console.log('RESULT: ' + (report.ok ? 'PASS' : 'FAIL'));
process.exit(report.ok ? 0 : 1);

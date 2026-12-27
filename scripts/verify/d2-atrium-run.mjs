#!/usr/bin/env node
// D2 玩法 B「星港观景台」核心模块验证（Node vm，无浏览器）：
//   A) 模块级：目录（13 件物品 / 4 类型 / 3 主题 / 5 槽位）、存档归一化与旧档、星图点购买（原子扣点/不足/重复/里程碑）、
//      布置与清空（类型/未拥有/唯一占用）、里程碑与主题称号（派生）、meta 重新挂接、orbit.spend 扣点接口、无禁用 API
//   B) bundle 集成（minigame/js/orig/bundle.js + gameplay/atrium.js + gameplay/orbit-puzzle.js）：
//      wu() 白名单透传 atrium / 存档往返（含星图点消费落盘与旧档）/ 挂载并游玩不影响原版模拟数值
//
// 用法：node scripts/verify/d2-atrium-run.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BUNDLE = path.join(ROOT, 'minigame', 'js', 'orig', 'bundle.js');
const MOD_PATH = path.join(ROOT, 'minigame', 'js', 'gameplay', 'atrium.js');
const ORBIT_PATH = path.join(ROOT, 'minigame', 'js', 'gameplay', 'orbit-puzzle.js');
const ART_DIR = path.join(ROOT, 'artifacts', 'd2');
const BASE_CLOCK_MS = 1766000000000;
const NS = 20;
const ticks = (sec) => Math.round(sec * NS);
const require = createRequire(import.meta.url);
if (!fs.existsSync(MOD_PATH) || !fs.existsSync(ORBIT_PATH)) {
  console.log('RETIRED (D14): 星港观景台（atrium.js）与星轨校准（orbit-puzzle.js）已在 D14 中移除，本脚本退役（不参与通过/失败判定）。');
  process.exit(0);
}
const mod = require(MOD_PATH);
const orbitMod = require(ORBIT_PATH);

const checks = [];
function mkCheck(name, ok, detail) {
  checks.push({ name, ok: !!ok, detail });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}` + (ok ? '' : '  ' + JSON.stringify(detail).slice(0, 700)));
  return !!ok;
}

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

// 测试用钱包 + 进度（可注入失败/异常，验证原子性）
function makeSvc(init) {
  const box = {
    meta: {},
    points: init && init.points != null ? init.points : 0,
    progress: { launches: 0, solved: 0 },
    spendCalls: [],
    failNext: null,
    events: []
  };
  const svc = mod.create({
    getMeta: () => box.meta,
    getPoints: () => box.points,
    spendPoints: (n) => {
      box.spendCalls.push(n);
      if (box.failNext === 'throw') { box.failNext = null; throw new Error('wallet down'); }
      if (box.failNext === 'reject') { box.failNext = null; return { ok: false, reason: 'wallet_reject', points: box.points }; }
      if (box.points < n) return { ok: false, reason: 'points', points: box.points };
      box.points -= n;
      return { ok: true, points: box.points };
    },
    getProgress: () => box.progress,
    onChange: (kind, payload) => { box.events.push({ kind, payload }); }
  });
  return { box, svc };
}

function runModuleChecks() {
  console.log('== A) 模块级：目录 / 归一化 / 购买 / 布置 / 里程碑与称号 / 重新挂接 / API 审计 ==');

  // 1) 目录与槽位
  {
    const items = mod.ITEMS, slots = mod.SLOTS, themes = mod.THEMES;
    const ids = items.map((i) => i.id);
    const uniq = new Set(ids).size === ids.length;
    const kindCount = {};
    const themeCount = {};
    let purchSum = 0, costBad = 0, reqBad = 0, kindBad = 0;
    const slotKinds = new Set(slots.map((s) => s.kind));
    for (const it of items) {
      kindCount[it.kind] = (kindCount[it.kind] || 0) + 1;
      themeCount[it.theme] = (themeCount[it.theme] || 0) + 1;
      if (!slotKinds.has(it.kind)) kindBad++;
      if (it.req) { if (!(it.req.launches > 0 || it.req.solved > 0) || it.cost) reqBad++; }
      else if (!(it.cost >= 0) || !Number.isFinite(it.cost)) costBad++;
      else if (it.cost > 0) purchSum += it.cost;
    }
    const slotIds = slots.map((s) => s.id);
    const ok = items.length === 13 && uniq && slots.length === 5 &&
      JSON.stringify(slotIds) === '["bay","sky","sign","rocket","badge"]' &&
      kindCount.facility === 4 && kindCount.sign === 3 && kindCount.rocket === 3 && kindCount.badge === 3 &&
      themes.length === 3 && themes.map((t) => t.id).join(',') === 'starport,orbit,aurora' &&
      themeCount.starport === 5 && themeCount.orbit === 4 && themeCount.aurora === 4 &&
      purchSum === 420 && costBad === 0 && reqBad === 0 && kindBad === 0 &&
      !!mod.itemById('dock') && mod.itemById('nope') === null && !!mod.slotById('bay') && mod.slotById('nope') === null &&
      mod.SAVE_VERSION === 1;
    mkCheck('module.catalog', ok, { count: items.length, kindCount, themeCount, purchSum, slotIds, costBad, reqBad, kindBad });
  }

  // 2) normalize：缺失/旧档/坏档
  {
    const n0 = mod.normalize(null);
    const nOld = mod.normalize({ v: 1 });
    const nBad = mod.normalize({
      v: 1,
      owned: ['hangar', 'hangar', 'dock', 'sign-orbit', 'badge-starport', 'xx', 7, null, 'observatory'],
      placed: { bay: 'sign-dock', sky: 'hangar', sign: 'rocket-cargo', rocket: 'nope', badge: 'badge-orbit', extra: 'dock' },
      evil: 'x'
    });
    const nPartial = mod.normalize({ placed: { bay: 'dock', sky: '' } });
    const nRound = mod.normalize(JSON.parse(JSON.stringify(nBad)));
    const defPlaced = { bay: 'dock', sky: '', sign: 'sign-orbit', rocket: 'rocket-model', badge: '' };
    const ok = JSON.stringify(n0) === JSON.stringify({ v: 1, owned: [], placed: defPlaced }) &&
      JSON.stringify(nOld) === JSON.stringify({ v: 1, owned: [], placed: defPlaced }) &&
      JSON.stringify(nBad.owned) === '["hangar","observatory"]' &&
      nBad.placed.bay === '' && nBad.placed.sky === 'hangar' && nBad.placed.sign === '' &&
      nBad.placed.rocket === '' && nBad.placed.badge === 'badge-orbit' && !('extra' in nBad.placed) &&
      !('extra' in nBad) && Object.keys(nBad).sort().join(',') === 'owned,placed,v' &&
      nPartial.placed.bay === 'dock' && nPartial.placed.sky === '' && nPartial.placed.sign === '' &&
      nPartial.placed.rocket === '' && nPartial.placed.badge === '' &&
      JSON.stringify(nRound) === JSON.stringify(nBad);
    mkCheck('module.normalizeLegacy', ok, { n0, nBad, nPartial, nRound });
  }

  // 3) 购买：先扣点后落库（原子）、不足/重复/免费/里程碑/未知/钱包失败/异常
  {
    const { box, svc } = makeSvc({ points: 0 });
    const s0 = svc.status();
    const b0 = svc.buy('hangar');
    const afterFail = svc.state();
    const callsAfter0 = box.spendCalls.length;
    box.points = 100;
    const b1 = svc.buy('hangar');
    const s1 = svc.status();
    const stAfterB1 = svc.state();
    const b1again = svc.buy('hangar');
    const b2 = svc.buy('sign-dock'); // 30 → 30；sign 槽被 sign-orbit 占用 → 不自动摆入
    const b3 = svc.buy('observatory'); // 60 > 30 → 不足，不扣不改
    const afterInsuff = svc.state();
    const ptsAfterInsuff = box.points;
    const b4 = svc.buy('badge-starport'); // 里程碑未达成
    const b5 = svc.buy('nope');
    const b6 = svc.buy('dock'); // 免费物品已默认拥有
    box.points = 500;
    box.failNext = 'reject';
    const b7 = svc.buy('rocket-cargo'); // 钱包拒绝 → 不加 owned
    const afterReject = svc.state();
    const ptsAfterReject = box.points;
    box.failNext = 'throw';
    const b8 = svc.buy('rocket-cargo'); // 钱包抛错 → 不加 owned、不崩
    const afterThrow = svc.state();
    const b9 = svc.buy('rocket-cargo'); // 正常成功
    const events = box.events.map((e) => e.kind);
    const ok = s0.ownedCount === 3 && s0.points === 0 && s0.placed.bay === 'dock' && s0.placed.badge === '' &&
      b0.ok === false && b0.reason === 'points' && b0.need === 40 && b0.short === 40 && callsAfter0 === 0 &&
      JSON.stringify(afterFail.owned) === '[]' && afterFail.placed.sky === '' &&
      b1.ok === true && b1.cost === 40 && b1.points === 60 && b1.slot === 'sky' &&
      JSON.stringify(stAfterB1.owned) === '["hangar"]' && stAfterB1.placed.sky === 'hangar' &&
      s1.ownedCount === 4 && s1.points === 60 &&
      b1again.ok === false && b1again.reason === 'owned' &&
      b2.ok === true && b2.points === 30 && b2.slot === null && svc.state().placed.sign === 'sign-orbit' &&
      b3.ok === false && b3.reason === 'points' && b3.need === 60 && b3.short === 30 && b3.points === 30 &&
      JSON.stringify(afterInsuff.owned) === '["hangar","sign-dock"]' && ptsAfterInsuff === 30 &&
      b4.ok === false && b4.reason === 'milestone' &&
      b5.ok === false && b5.reason === 'no_item' &&
      b6.ok === false && b6.reason === 'owned' &&
      b7.ok === false && b7.reason === 'wallet_reject' && JSON.stringify(afterReject.owned) === '["hangar","sign-dock"]' && ptsAfterReject === 500 &&
      b8.ok === false && b8.reason === 'points' && JSON.stringify(afterThrow.owned) === '["hangar","sign-dock"]' &&
      b9.ok === true && b9.points === 450 && b9.slot === null && svc.state().placed.rocket === 'rocket-model' &&
      events.join(',') === 'buy,buy,buy';
    mkCheck('module.buyAtomic', ok, {
      b0, b1, b1again, b2, b3, b4, b5, b6, b7, b8, b9, events,
      placed: svc.state().placed, owned: svc.state().owned
    });
  }

  // 4) 布置与清空：类型/未拥有/未知槽位/同物品唯一占用/占地转移
  {
    const { box, svc } = makeSvc({ points: 200 });
    svc.buy('hangar');   // 40 → sky
    svc.buy('observatory'); // 60 → bay 已占 → 无空设施槽（sky 已占）→ 不自动摆
    const p1 = svc.place('badge', 'hangar'); // 类型不匹配
    const p2 = svc.place('nope', 'hangar');
    const p3 = svc.place('bay', 'nope');
    const p4 = svc.place('sky', 'rocket-cargo'); // 未拥有且类型不匹配 → kind 先判
    const p5 = svc.place('badge', 'badge-starport'); // 未拥有（里程碑未达成）→ locked
    const p6 = svc.place('bay', 'observatory'); // 成功：bay observatory，dock 被顶掉
    const after6 = svc.state();
    const p7 = svc.place('sky', 'observatory'); // 移到 sky：bay 空、sky observatory（唯一占用）
    const after7 = svc.state();
    const p8 = svc.place('sign', 'sign-dock'); // 未购买 → locked
    const p9 = svc.place('sig', 'sign-orbit');
    const c1 = svc.clear('bay'); // bay 已空
    const c2 = svc.clear('sky'); // 清空 hangar？不，sky=observatory
    const afterC2 = svc.state();
    const c3 = svc.clear('zzz');
    svc.place('sign', 'sign-orbit');
    const c4 = svc.clear('sign');
    const ok = p1.ok === false && p1.reason === 'kind' &&
      p2.ok === false && p2.reason === 'no_slot' &&
      p3.ok === false && p3.reason === 'no_item' &&
      p4.ok === false && p4.reason === 'kind' &&
      p5.ok === false && p5.reason === 'locked' &&
      p6.ok === true && p6.slotId === 'bay' && p6.itemId === 'observatory' &&
      after6.placed.bay === 'observatory' && svc.status().items.find((i) => i.id === 'dock').placedSlot === '' &&
      p7.ok === true && p7.slotId === 'sky' && p7.itemId === 'observatory' &&
      after7.placed.sky === 'observatory' && after7.placed.bay === '' &&
      p8.ok === false && p8.reason === 'locked' &&
      p9.ok === false && p9.reason === 'no_slot' &&
      c1.ok === false && c1.reason === 'empty' &&
      c2.ok === true && c2.slotId === 'sky' && c2.itemId === 'observatory' && afterC2.placed.sky === '' &&
      c3.ok === false && c3.reason === 'no_slot' &&
      c4.ok === true && c4.slotId === 'sign' && c4.itemId === 'sign-orbit' && svc.state().placed.sign === '';
    mkCheck('module.placeAndClear', ok, { p1, p2, p3, p4, p5, p6, p7, p8, p9, c1, c2, c3, c4, placed6: after6.placed, placed7: after7.placed, placedC: afterC2.placed });
  }

  // 5) 里程碑（只读、派生）与主题称号
  {
    const { box, svc } = makeSvc({ points: 500 });
    let s0 = svc.status();
    const before = s0.items.find((i) => i.id === 'badge-starport').owned;
    const placeBefore = svc.place('badge', 'badge-starport');
    // 集齐星港主题：dock(已有) + hangar(40) + sign-dock(30) + rocket-cargo(50) + badge-starport(launches>=10)
    svc.buy('hangar'); svc.buy('sign-dock'); svc.buy('rocket-cargo');
    let s1 = svc.status();
    const beforeLaunch = s1.themes.find((t) => t.id === 'starport');
    box.progress.launches = 10;
    let s2 = svc.status();
    const starport = s2.themes.find((t) => t.id === 'starport');
    const placeOk = svc.place('badge', 'badge-starport');
    const placedAfterPlace = svc.state().placed.badge;
    // 轨道主题：observatory(60) + sign-orbit(0) + rocket-model(0) + badge-orbit(solved>=10)
    svc.buy('observatory');
    box.progress.solved = 10;
    const s3 = svc.status();
    const orbitTh = s3.themes.find((t) => t.id === 'orbit');
    const titles3 = s3.titles.slice();
    // 极光主题：全买（80+70+90）+ badge-aurora(launches>=100)
    svc.buy('dome-aurora'); svc.buy('sign-aurora'); svc.buy('rocket-aurora');
    box.progress.launches = 100;
    const s4 = svc.status();
    // 里程碑回退（异常档/换档）：badge 不再拥有 → reconcile 自动移出布置、称号回退
    box.progress.launches = 0;
    box.progress.solved = 0;
    const s5 = svc.status();
    const placed5 = svc.state().placed.badge;
    const ok = before === false && placeBefore.ok === false && placeBefore.reason === 'locked' &&
      beforeLaunch.owned === 4 && beforeLaunch.complete === false &&
      starport.owned === 5 && starport.complete === true && starport.title === '星港建造师' &&
      placeOk.ok === true && placedAfterPlace === 'badge-starport' &&
      orbitTh.owned === 4 && orbitTh.complete === true && orbitTh.title === '轨道设计师' &&
      JSON.stringify(titles3) === '["星港建造师","轨道设计师"]' && s3.title === '轨道设计师' &&
      s4.titles.length === 3 && s4.title === '极光收藏家' && s4.ownedCount === 13 && s4.points === 500 - 40 - 30 - 50 - 60 - 80 - 70 - 90 &&
      s5.ownedCount === 10 && s5.titles.length === 0 && s5.title === '' && placed5 === '' &&
      s5.items.find((i) => i.id === 'badge-starport').owned === false && s5.items.find((i) => i.id === 'badge-orbit').owned === false &&
      s5.progress.launches === 0 && s5.progress.solved === 0;
    mkCheck('module.milestonesAndTitles', ok, {
      before, placeBefore, beforeLaunch, starport, placeOk, orbitTh, titles3, s4: { titles: s4.titles, owned: s4.ownedCount, points: s4.points },
      s5: { owned: s5.ownedCount, titles: s5.titles, placedBadge: placed5, points: s5.points }
    });
  }

  // 6) 存档往返 + meta 重新挂接 + 坏档读取
  {
    const box = { meta: null, points: 100, progress: { launches: 0, solved: 0 }, events: [] };
    // 第一次：meta 不存在时创建（writeBack 由外部保证；此处模拟 venue attach 语义）
    box.meta = {};
    const svc1 = mod.create({
      getMeta: () => box.meta, getPoints: () => box.points,
      spendPoints: (n) => { if (box.points < n) return { ok: false, reason: 'points' }; box.points -= n; return { ok: true, points: box.points }; },
      getProgress: () => box.progress
    });
    svc1.buy('hangar');
    svc1.place('bay', 'hangar');
    const saved = JSON.parse(JSON.stringify(box.meta.atrium));
    // 第二次：从同一 meta 读取
    const svc2 = mod.create({
      getMeta: () => box.meta, getPoints: () => box.points,
      spendPoints: (n) => { if (box.points < n) return { ok: false, reason: 'points' }; box.points -= n; return { ok: true, points: box.points }; },
      getProgress: () => box.progress
    });
    const st2 = svc2.status();
    // 外部替换 el.meta（读档/换档）→ 下一次调用 attach 到新 meta
    const oldMeta = box.meta;
    const newMeta = {};
    box.meta = newMeta;
    const st3 = svc2.status();
    const attachedToNew = !!newMeta.atrium && !!oldMeta.atrium;
    const oldRefPresent = !!oldMeta.atrium;
    // 坏档：未知字段/类型错乱 → 默认
    const badMeta = { atrium: { v: 1, owned: 'oops', placed: 'oops', evil: 1 } };
    const svcBad = mod.create({ getMeta: () => badMeta, getPoints: () => 0, spendPoints: () => ({ ok: false }), getProgress: () => box.progress });
    const stBad = svcBad.status();
    const ok = JSON.stringify(saved) === JSON.stringify({ v: 1, owned: ['hangar'], placed: { bay: 'hangar', sky: '', sign: 'sign-orbit', rocket: 'rocket-model', badge: '' } }) &&
      st2.points === 60 && st2.purchased.join(',') === 'hangar' && st2.placed.bay === 'hangar' && st2.ownedCount === 4 &&
      st3.ownedCount === 4 && st3.placed.bay === 'hangar' && st3.placed.sky === '' && st3.points === 60 &&
      attachedToNew && oldRefPresent &&
      stBad.ownedCount === 3 && stBad.placed.bay === 'dock' && stBad.placed.sign === 'sign-orbit' && stBad.placed.badge === '' &&
      badMeta.atrium && Array.isArray(badMeta.atrium.owned) && badMeta.atrium.owned.length === 0;
    mkCheck('module.saveAndReattach', ok, { saved, st2: { p: st2.points, owned: st2.purchased, placed: st2.placed }, st3: { owned: st3.ownedCount, placed: st3.placed }, attachedToNew, oldRefPresent, bad: { owned: stBad.ownedCount, placed: stBad.placed } });
  }

  // 7) orbit.spend：扣点接口（非法/不足/成功/通知）
  {
    const meta = {};
    let lastEvt = null;
    const orb = orbitMod.create({ getMeta: () => meta, now: () => BASE_CLOCK_MS, onChange: (k, p) => { lastEvt = { k, p }; } });
    const s0 = orb.status().points;
    const r0 = orb.spend(0);
    const r1 = orb.spend(-5);
    const r2 = orb.spend('abc');
    const r3 = orb.spend(10);
    // 先赚 10 点：解第 1 关（根级旋转最短解）
    orb.openLevel(0);
    const lvl = orbitMod.levelAt(0);
    const sol = orbitMod.solveFrom(lvl, lvl.cells.map((c) => (c.rot ? 1 : 0)));
    let linked = false;
    for (const idx of sol.flips) {
      const c = lvl.cells[idx];
      const rr = orb.rotate(c.x, c.y);
      linked = !!(rr && rr.linked);
    }
    const s1 = orb.status().points;
    lastEvt = null;
    const r4 = orb.spend(4.9);
    const s2 = orb.status().points;
    const r5 = orb.spend(100);
    const ok = s0 === 0 && r0.ok === false && r0.reason === 'amount' &&
      r1.ok === false && r1.reason === 'amount' && r2.ok === false && r2.reason === 'amount' &&
      r3.ok === false && r3.reason === 'points' && r3.need === 10 && r3.points === 0 &&
      linked === true && s1 === 10 &&
      r4.ok === true && r4.spent === 4 && r4.points === 6 && s2 === 6 &&
      lastEvt && lastEvt.k === 'spend' && lastEvt.p.amount === 4 && lastEvt.p.total === 6 &&
      r5.ok === false && r5.reason === 'points' && r5.need === 94 && r5.points === 6;
    mkCheck('module.orbitSpend', ok, { r0, r1, r2, r3, s1, r4, r5, lastEvt, linked });
  }

  // 8) 模块源码无禁用 API / 无 Math.random / 无金额格式化 / 无 DOM
  {
    const src = fs.readFileSync(MOD_PATH, 'utf8');
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:"'])\/\/[^\n]*/g, '$1');
    const banned = [/Math\.random/, /\beval\s*\(/, /new\s+Function/, /document\./, /localStorage/, /window\./, /innerHTML/, /querySelector/, /getComputedStyle/, /new\s+Image/, /\btoFixed\b/, /\$/, /¥/, /￥/];
    const hits = banned.filter((rx) => rx.test(code)).map((rx) => String(rx));
    mkCheck('module.apiAudit', hits.length === 0 && src.indexOf("'use strict'") >= 0, { hits, bytes: fs.statSync(MOD_PATH).size });
  }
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
var __orbit = null;
var __atrium = null;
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
  return stBrief();
}
function stBrief() {
  var st = el.sim.state;
  return { t: st.t, tick: st.tick, cash: st.cash, revenue: st.revenue, spent: st.spent, launches: st.launches | 0,
    flights: st.flights ? st.flights.length : 0, altBest: st.altBest, kmFlown: st.kmFlown, rnd: st.rnd };
}
function stepTicks(n) { for (var i = 0; i < n; i++) tick(true); return stBrief(); }
function stSnap() { return JSON.parse(JSON.stringify(el.sim.state)); }
function metaOrbit() { return el.meta && el.meta.orbitCal ? JSON.parse(JSON.stringify(el.meta.orbitCal)) : null; }
function metaAtrium() { return el.meta && el.meta.atrium ? JSON.parse(JSON.stringify(el.meta.atrium)) : null; }
function metaHasOrbit() { return !!(el.meta && Object.prototype.hasOwnProperty.call(el.meta, 'orbitCal')); }
function metaHasAtrium() { return !!(el.meta && Object.prototype.hasOwnProperty.call(el.meta, 'atrium')); }
function wuApplyAtrium(metaObj) {
  var t = wu(metaObj);
  return { has: !!t && Object.prototype.hasOwnProperty.call(t, 'atrium'), hasOrbit: !!t && Object.prototype.hasOwnProperty.call(t, 'orbitCal'),
    atrium: t && t.atrium ? JSON.parse(JSON.stringify(t.atrium)) : null };
}
function saveAtriumRaw() {
  save();
  var raw = __getItem(ZOOM.saveKey);
  if (!raw) return null;
  try { var o = JSON.parse(raw); return { atrium: o && o.meta && o.meta.atrium ? JSON.parse(JSON.stringify(o.meta.atrium)) : null, orbitPoints: o && o.meta && o.meta.orbitCal ? (o.meta.orbitCal.points | 0) : null }; } catch (e) { return 'ERR:' + e; }
}
function loadBothRaw() {
  var t = load();
  if (!t) return { ok: false };
  el.meta = wu(t.meta);
  return { ok: true, atrium: el.meta && el.meta.atrium ? JSON.parse(JSON.stringify(el.meta.atrium)) : null, orbitPoints: el.meta && el.meta.orbitCal ? (el.meta.orbitCal.points | 0) : null };
}
function attachOrbit() {
  __orbit = __orbitMod.create({ getMeta: function () { return el.meta; }, now: function () { return Date.now(); } });
  return true;
}
function attachAtrium() {
  __atrium = __atriumMod.create({
    getMeta: function () { return el.meta; },
    getPoints: function () { return __orbit ? (__orbit.status().points | 0) : 0; },
    spendPoints: function (n) { return __orbit ? __orbit.spend(n) : { ok: false, reason: 'no_orbit', points: 0 }; },
    getProgress: function () {
      var st = el.sim && el.sim.state;
      return { launches: (st && st.launches) | 0, solved: __orbit ? (__orbit.status().solvedCount | 0) : 0 };
    },
    onChange: function () {}
  });
  return true;
}
function orbitStatus() { return __orbit ? __orbit.status() : null; }
function atriumStatus() { return __atrium ? __atrium.status() : null; }
function atriumState() { return __atrium ? __atrium.state() : null; }
function openLevel(i) { return __orbit.openLevel(i); }
function openDaily() { return __orbit.openDaily(); }
function closeOrbit() { return __orbit.close(); }
function doubleDaily() { return __orbit.doubleDaily(); }
function atriumBuy(id) { return __atrium.buy(id); }
function atriumPlace(slot, id) { return __atrium.place(slot, id); }
function atriumClear(slot) { return __atrium.clear(slot); }
function solveOpen() {
  var s = __orbit.state();
  if (!s.active) return null;
  var base = s.mode === 'level' ? __orbitMod.levelAt(s.index) : __orbitMod.dailyLevelFor(s.dateKey);
  var sol = __orbitMod.solve(base);
  if (!sol.solvable) return { solved: false, reason: 'unsolvable' };
  var cur = __orbit.state();
  for (var i = 0; i < cur.cells.length; i++) {
    if (cur.cells[i].rot !== sol.rots[i]) __orbit.rotate(cur.cells[i].x, cur.cells[i].y);
  }
  return __orbit.state();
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
  const orbitSrc = fs.readFileSync(ORBIT_PATH, 'utf8');
  vm.runInContext('(function () { var module = { exports: {} }; var exports = module.exports;\n' + orbitSrc + '\n; globalThis.__orbitMod = module.exports; })();', ctx);
  const modSrc = fs.readFileSync(MOD_PATH, 'utf8');
  vm.runInContext('(function () { var module = { exports: {} }; var exports = module.exports;\n' + modSrc + '\n; globalThis.__atriumMod = module.exports; })();', ctx);
  vm.runInContext(DRIVER_SRC, ctx);
  const env = {
    ctx, store,
    run(code) { return vm.runInContext(code, ctx); },
    setClock(ms) { clockMs = ms; ctx.__clockMs = ms; },
    getClock() { return clockMs; },
  };
  env.fresh = () => env.run('fresh()');
  return env;
}

function runBundleChecks() {
  console.log('== B) bundle 集成：wu() 白名单透传 atrium / 存档往返（含星图点消费）/ 不影响原版模拟 ==');
  // 1) wu() 白名单透传
  {
    const env = makeBundleEnv();
    const w1 = env.run(`wuApplyAtrium({ gems: 9, orbitCal: { v: 1, points: 7, current: 0, solved: [], skipped: [], daily: { date: '2026-12-26', done: false, doubled: false } }, atrium: { v: 1, owned: ['hangar', 'x', 3], placed: { bay: 'dock', sky: 'hangar', sign: 'sign-dock', rocket: 'rocket-model', badge: '', evil: 'nope' }, evil: 'drop' } })`);
    const w2 = env.run(`wuApplyAtrium({ gems: 9 })`);
    const w3 = env.run(`wuApplyAtrium(null)`);
    const longStr = 'x'.repeat(40);
    const manyOwned = [];
    for (let i = 0; i < 60; i++) manyOwned.push('i' + i);
    const w4 = env.run(`wuApplyAtrium({ atrium: { owned: ${JSON.stringify(manyOwned)}, placed: { bay: ${JSON.stringify(longStr)}, sign: 123 } } })`);
    const a1 = w1.atrium || {};
    const ok = w1.has === true && w1.hasOrbit === true &&
      a1.v === 1 && JSON.stringify(a1.owned) === '["hangar","x",3]' &&
      JSON.stringify(a1.placed) === JSON.stringify({ bay: 'dock', sky: 'hangar', sign: 'sign-dock', rocket: 'rocket-model', badge: '' }) &&
      !('evil' in a1) && Object.keys(a1).sort().join(',') === 'owned,placed,v' &&
      w2.has === false && w2.hasOrbit === false && w3.has === false &&
      w4.has === true && w4.atrium.owned.length === 40 && w4.atrium.placed.bay.length === 24 &&
      w4.atrium.placed.sign === '123' && w4.atrium.placed.sky === '' && w4.atrium.placed.rocket === '' && w4.atrium.placed.badge === '';
    mkCheck('bundle.wuPassthroughAtrium', ok, { w1, w2: { has: w2.has, hasOrbit: w2.hasOrbit }, w3: { has: w3.has }, w4: { has: w4.has, ownedLen: w4.atrium && w4.atrium.owned.length, placed: w4.atrium && w4.atrium.placed } });
  }

  // 2) 存档往返：星图点赚取 → 观景台购买/布置 → save → 重载（含星图点扣减落盘）；旧档无 atrium → 默认布置
  {
    const env = makeBundleEnv();
    env.fresh();
    env.run('attachOrbit()');
    env.run('attachAtrium()');
    const before = env.run('atriumStatus()');
    // 赚点：第 1 关 +10、每日 +30、每日双倍 +30 → 70
    env.run('openLevel(0)'); env.run('solveOpen()'); env.run('closeOrbit()');
    env.run('openDaily()'); env.run('solveOpen()'); env.run('closeOrbit()');
    const dbl = env.run('doubleDaily()');
    const ptsAfterEarn = env.run('orbitStatus().points');
    const buy0 = env.run(`atriumBuy('hangar')`); // 40 → 30
    const buy1 = env.run(`atriumBuy('sign-dock')`); // 30 → 0；sign 槽占用 → 无自动摆入
    const buy2 = env.run(`atriumBuy('rocket-cargo')`); // 50 → 不足
    const place0 = env.run(`atriumPlace('bay', 'hangar')`);
    const st = env.run('atriumStatus()');
    const raw = env.run('saveAtriumRaw()');
    const newEnv = makeBundleEnv({ store: env.store });
    const loaded = newEnv.run('loadBothRaw()');
    newEnv.run('attachOrbit()');
    newEnv.run('attachAtrium()');
    const st2 = newEnv.run('atriumStatus()');
    const orb2 = newEnv.run('orbitStatus()');
    const ok = before.ownedCount === 3 && before.placed.bay === 'dock' && before.points === 0 &&
      dbl.ok === true && ptsAfterEarn === 70 &&
      buy0.ok === true && buy0.cost === 40 && buy0.points === 30 && buy0.slot === 'sky' &&
      buy1.ok === true && buy1.points === 0 && buy1.slot === null &&
      buy2.ok === false && buy2.reason === 'points' && buy2.short === 50 &&
      place0.ok === true && place0.slotId === 'bay' && place0.itemId === 'hangar' &&
      st.points === 0 && st.ownedCount === 5 && st.placed.bay === 'hangar' && st.placed.sky === '' &&
      JSON.stringify(st.purchased) === '["hangar","sign-dock"]' &&
      raw && raw.atrium && raw.atrium.v === 1 && JSON.stringify(raw.atrium.owned) === '["hangar","sign-dock"]' &&
      JSON.stringify(raw.atrium.placed) === JSON.stringify({ bay: 'hangar', sky: '', sign: 'sign-orbit', rocket: 'rocket-model', badge: '' }) &&
      raw.orbitPoints === 0 &&
      loaded.ok === true && loaded.atrium && JSON.stringify(loaded.atrium.owned) === '["hangar","sign-dock"]' && loaded.orbitPoints === 0 &&
      st2.points === 0 && st2.ownedCount === 5 && st2.placed.bay === 'hangar' && st2.purchased.join(',') === 'hangar,sign-dock' &&
      orb2.points === 0;
    mkCheck('bundle.saveRoundTripAtrium', ok, {
      before: { owned: before.ownedCount, bay: before.placed.bay }, ptsAfterEarn, buy0, buy1, buy2, place0,
      st: { p: st.points, owned: st.ownedCount, purchased: st.purchased, placed: st.placed },
      raw, loaded: { ok: loaded.ok, atrium: loaded.atrium, orbitPoints: loaded.orbitPoints },
      st2: { p: st2.points, owned: st2.ownedCount, purchased: st2.purchased, placed: st2.placed }, orb2: orb2.points
    });

    // 旧档（无 atrium / 无 orbitCal）→ 读档无字段 → 挂载后默认布置
    const oldEnv = makeBundleEnv(); oldEnv.fresh(); oldEnv.run('save()');
    const oldRaw = oldEnv.run('__getItem(ZOOM.saveKey)');
    const oldReload = makeBundleEnv({ store: [['starharbor.save.v4', oldRaw]] });
    const oldLoaded = oldReload.run('loadBothRaw()');
    oldReload.run('attachOrbit()');
    oldReload.run('attachAtrium()');
    const oldAt = oldReload.run('atriumStatus()');
    const oldHas = oldReload.run('metaHasAtrium()');
    const oldOk = !!oldRaw && oldLoaded.ok === true && oldLoaded.atrium === null && oldLoaded.orbitPoints === null &&
      oldHas === true && oldAt.ownedCount === 3 && oldAt.points === 0 &&
      JSON.stringify(oldAt.placed) === JSON.stringify({ bay: 'dock', sky: '', sign: 'sign-orbit', rocket: 'rocket-model', badge: '' });
    mkCheck('bundle.legacyDefaultLayout', oldOk, { oldHas, oldAt: { owned: oldAt.ownedCount, placed: oldAt.placed, points: oldAt.points }, oldLoaded });
  }

  // 3) 挂载两模块并消费星图点/布置观景台不影响原版模拟数值（120s tick(true) 逐字段一致）
  {
    const a = makeBundleEnv(); a.fresh();
    const b = makeBundleEnv(); b.fresh();
    b.run('attachOrbit()'); b.run('attachAtrium()');
    b.run('openLevel(0)'); b.run('solveOpen()'); b.run('closeOrbit()');
    b.run('openDaily()'); b.run('solveOpen()'); b.run('closeOrbit()');
    b.run('doubleDaily()');
    b.run(`atriumBuy('hangar')`);
    b.run(`atriumPlace('bay', 'hangar')`);
    b.run(`atriumClear('sign')`);
    a.run(`stepTicks(${ticks(120)})`); b.run(`stepTicks(${ticks(120)})`);
    const sa = a.run('stSnap()'), sb = b.run('stSnap()');
    const diff = deepDiff(sa, sb);
    const maO = a.run('metaHasOrbit()'), mbO = b.run('metaHasOrbit()');
    const maA = a.run('metaHasAtrium()'), mbA = b.run('metaHasAtrium()');
    const mOrbit = b.run('metaOrbit()');
    const mAtrium = b.run('metaAtrium()');
    const ok = diff.length === 0 && maO === false && maA === false && mbO === true && mbA === true &&
      mOrbit && mOrbit.points === 30 && JSON.stringify(mOrbit.solved) === '[0]' && mOrbit.current === 1 &&
      mAtrium && mAtrium.v === 1 && JSON.stringify(mAtrium.owned) === '["hangar"]' &&
      mAtrium.placed.bay === 'hangar' && mAtrium.placed.sign === '' &&
      sb.cash === sa.cash && sb.launches === sa.launches;
    mkCheck('bundle.noSimImpactAtrium', ok, {
      mismatches: diff.length, first: diff.slice(0, 4), maO, mbO, maA, mbA,
      orbit: mOrbit && { p: mOrbit.points, c: mOrbit.current, solved: mOrbit.solved },
      atrium: mAtrium && { owned: mAtrium.owned, placed: mAtrium.placed },
      cash: [sa.cash, sb.cash], launches: [sa.launches, sb.launches]
    });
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
    note: 'D2 玩法 B「星港观景台」核心模块验证：模块级（目录/归一化/购买原子性/布置/里程碑称号/重新挂接/orbit.spend/API 审计）+ bundle 集成（wu 透传/存档往返含星图点消费/旧档默认布置/不影响原版模拟）。',
    bundle: { path: BUNDLE, bytes: fs.statSync(BUNDLE).size },
    module: { path: MOD_PATH, bytes: fs.statSync(MOD_PATH).size, itemCount: mod.ITEMS.length, slotCount: mod.SLOTS.length },
    durationMs: elapsedMs,
    checkCount: checks.length,
    passCount: checks.filter((c) => c.ok).length,
    pass,
    checks,
  };
  fs.writeFileSync(path.join(ART_DIR, 'd2-atrium-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`\nchecks: ${report.passCount}/${report.checkCount} PASS  elapsed ${elapsedMs} ms`);
  console.log('report: artifacts/d2/d2-atrium-report.json');
  if (!pass) process.exitCode = 1;
}

main().catch((e) => { console.error(e && e.stack ? e.stack : e); process.exitCode = 1; });

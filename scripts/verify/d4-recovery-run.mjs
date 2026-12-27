#!/usr/bin/env node
// D4 回收场扩展 验证（Node vm，无浏览器）：
//   A) 模块级（minigame/js/gameplay/recovery-site.js）：
//      回收场目录与默认值 / 存档归一化（旧档、坏档、去重、未知站点回退）/ 回收失败触发维修 /
//      维修到期与离线计时 / 维修中再次 miss 不延长 / 解锁扣现金（不足/已拥有/未知站点）/ 切换回收场 /
//      存档往返与 meta 重新挂接 / 维修中切换不打断计时 / 状态快照形状 / API 审计（无 DOM/Math.random/eval）
//   B) bundle 集成（minigame/js/orig/bundle.js + gameplay/recovery-site.js）：
//      wu() 白名单透传 meta.recovery / 存档往返 / 回收失败触发维修并可落盘 /
//      维修期间阻止自动发射上架（rollout）、到期自动恢复 / 未建着陆场不触发 /
//      离线追赶不触发且与未挂模块逐字段一致 / 模块禁用时与未挂模块逐字段一致 / 旧档无字段默认海上
//
// 用法：node scripts/verify/d4-recovery-run.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BUNDLE = path.join(ROOT, 'minigame', 'js', 'orig', 'bundle.js');
const REC_PATH = path.join(ROOT, 'minigame', 'js', 'gameplay', 'recovery-site.js');
const ART_DIR = path.join(ROOT, 'artifacts', 'd4');
const BASE_CLOCK_MS = 1766000000000;
const NS = 20;
const ticks = (sec) => Math.round(sec * NS);
const require = createRequire(import.meta.url);
if (!fs.existsSync(REC_PATH)) {
  console.log('RETIRED (D14): 回收场与维修暂停（recovery-site.js）已在 D14 中移除，本脚本退役（不参与通过/失败判定）。');
  process.exit(0);
}
const recMod = require(REC_PATH);

const checks = [];
function mkCheck(name, ok, detail) {
  checks.push({ name, ok: !!ok, detail });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}` + (ok ? '' : '  ' + JSON.stringify(detail).slice(0, 600)));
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

// ===================== A) 模块级检查 =====================
function runModuleChecks() {
  console.log('== A) 模块级：目录/归一化/维修触发与到期/解锁切换/存档/审计 ==');

  // 1) 目录与默认值
  {
    const sites = recMod.SITES;
    const ids = sites.map((s) => s.id);
    const sea = recMod.siteById('sea'), des = recMod.siteById('desert');
    const n0 = recMod.normalize(null);
    const c = recMod.create({});
    const st0 = c.state();
    const s0 = c.status();
    const ok = sites.length === 2 && ids.join(',') === 'sea,desert' &&
      recMod.REPAIR_MS === 10000 && recMod.DEFAULT_SITE === 'sea' &&
      sea && sea.cost === 0 && des && des.cost === 30000 &&
      n0.v === 1 && n0.site === 'sea' && n0.unlocked.length === 0 && n0.repairUntil === 0 &&
      st0.v === 1 && st0.site === 'sea' && st0.unlocked.length === 0 && st0.repairUntil === 0 &&
      s0.site === 'sea' && s0.siteName === '海上回收船' && s0.paused === false &&
      s0.repair.active === false && s0.repair.remainingMs === 0 && s0.repair.repairMs === 10000 &&
      s0.sites.length === 2 && s0.sites[0].unlocked === true && s0.sites[0].active === true &&
      s0.sites[1].unlocked === false && s0.sites[1].active === false && s0.sites[1].cost === 30000 &&
      s0.sites[1].canUnlock === false && s0.sites[1].needCash === 30000;
    mkCheck('module.sitesAndDefaults', ok, { ids, sea, des, n0, st0, s0: { site: s0.site, sites: s0.sites } });
  }

  // 2) 归一化：旧档 / 坏档 / 去重 / 未知站点 / 未解锁站点不可作为当前站点
  {
    const bad = recMod.normalize({ v: 9, site: 'moon', unlocked: ['desert', 'desert', 'sea', 123, 'moon', 'desert'], repairUntil: 'x' });
    const locked = recMod.normalize({ site: 'desert', unlocked: [] });
    const good = recMod.normalize({ v: 1, site: 'desert', unlocked: ['desert'], repairUntil: 1234567890123 });
    const neg = recMod.normalize({ repairUntil: -5, unlocked: 'oops', site: 7 });
    const junk = recMod.normalize('oops');
    const seaIn = recMod.normalize({ unlocked: ['sea'] });
    const float = recMod.normalize({ repairUntil: 1500.9 });
    const ok = bad.site === 'sea' && bad.unlocked.length === 1 && bad.unlocked[0] === 'desert' && bad.repairUntil === 0 && bad.v === 1 &&
      locked.site === 'sea' && locked.unlocked.length === 0 &&
      good.site === 'desert' && good.unlocked[0] === 'desert' && good.repairUntil === 1234567890123 &&
      neg.site === 'sea' && neg.unlocked.length === 0 && neg.repairUntil === 0 &&
      junk.site === 'sea' && junk.unlocked.length === 0 && junk.repairUntil === 0 &&
      seaIn.unlocked.length === 0 && float.repairUntil === 1500;
    mkCheck('module.normalizeLegacy', ok, { bad, locked, good, neg, junk, seaIn, float });
  }

  // 3) 回收失败触发维修：built=false / hit=true 不触发；维修中再次 miss 不延长；写回 meta
  {
    const meta = {};
    const state = { cash: 1000 };
    let clock = BASE_CLOCK_MS;
    const evts = [];
    const c = recMod.create({
      getMeta: () => meta, getState: () => state, now: () => clock,
      onChange: (k, p) => evts.push({ k, p })
    });
    const rNoSite = c.onMiss(state, { built: false, hit: false });
    const rHit = c.onMiss(state, { built: true, hit: true });
    const rNull = c.onMiss(state, null);
    const pBefore = c.paused();
    const r1 = c.onMiss(state, { built: true, hit: false });
    const p1 = c.paused();
    const s1 = c.status();
    const metaAfter = JSON.parse(JSON.stringify(meta.recovery));
    clock += 3000;
    const r2 = c.onMiss(state, { built: true, hit: false }); // 维修中：busy，不延长
    const s2 = c.status();
    const ok = rNoSite.ok === false && rNoSite.reason === 'no_site' &&
      rHit.ok === false && rHit.reason === 'hit' &&
      rNull.ok === false && rNull.reason === 'hit' &&
      pBefore === false && p1 === true && r1.ok === true && r1.repairUntil === BASE_CLOCK_MS + 10000 && r1.repairMs === 10000 &&
      s1.paused === true && s1.repair.active === true && s1.repair.remainingMs === 10000 && s1.repair.remainingSec === 10 &&
      s1.counts.repairs === 1 && s1.lastMiss && s1.lastMiss.at === BASE_CLOCK_MS && s1.lastMiss.until === BASE_CLOCK_MS + 10000 &&
      metaAfter.v === 1 && metaAfter.site === 'sea' && metaAfter.unlocked.length === 0 && metaAfter.repairUntil === BASE_CLOCK_MS + 10000 &&
      r2.ok === false && r2.reason === 'busy' && r2.repairUntil === BASE_CLOCK_MS + 10000 && r2.remainingMs === 7000 &&
      s2.repair.remainingMs === 7000 && s2.repair.remainingSec === 7 && s2.counts.repairs === 1 &&
      evts.length === 1 && evts[0].k === 'repair' && evts[0].p.at === BASE_CLOCK_MS && evts[0].p.repairMs === 10000;
    mkCheck('module.repairTrigger', ok, { rNoSite, rHit, r1, pBefore, p1, s1: { paused: s1.paused, repair: s1.repair, counts: s1.counts }, metaAfter, r2, s2r: s2.repair, evts });
  }

  // 4) 维修到期 / 离线（时钟跳跃）自动恢复 / 再次 miss 重新计时 / 禁用模块
  {
    const meta = {};
    const state = { cash: 0 };
    let clock = BASE_CLOCK_MS;
    const c = recMod.create({ getMeta: () => meta, getState: () => state, now: () => clock });
    const a = c.onMiss(state, { built: true, hit: false });
    clock = BASE_CLOCK_MS + 4000;
    const mid = { paused: c.paused(), ms: c.remainingMs(), sec: c.remainingSec() };
    clock = BASE_CLOCK_MS + 10000;
    const atEnd = { paused: c.paused(), ms: c.remainingMs(), sec: c.remainingSec(), active: c.status().repair.active };
    const b = c.onMiss(state, { built: true, hit: false });
    clock = BASE_CLOCK_MS + 75000; // 离线/切后台 65 秒后回来：已到期
    const afterOff = { paused: c.paused(), ms: c.remainingMs(), sec: c.remainingSec(), active: c.status().repair.active };
    c.setEnabled(false);
    const dis = c.onMiss(state, { built: true, hit: false });
    c.setEnabled(true);
    const custom = recMod.create({ getMeta: () => ({}), getState: () => state, now: () => clock, repairMs: 2500 });
    const rC = custom.onMiss(state, { built: true, hit: false });
    const ok = a.ok === true && mid.paused === true && mid.ms === 6000 && mid.sec === 6 &&
      atEnd.paused === false && atEnd.ms === 0 && atEnd.sec === 0 && atEnd.active === false &&
      b.ok === true && b.repairUntil === BASE_CLOCK_MS + 20000 &&
      afterOff.paused === false && afterOff.ms === 0 && afterOff.sec === 0 && afterOff.active === false &&
      dis.ok === false && dis.reason === 'disabled' && custom.status().repair.repairMs === 2500 && rC.ok === true && rC.repairMs === 2500;
    mkCheck('module.repairExpiryOffline', ok, { a, mid, atEnd, b, afterOff, dis, rC });
  }

  // 5) 解锁与切换：未知站点 / 已拥有 / 现金不足 / 成功扣现金 / 重复解锁 / 已锁定切换 / 切换当前站点
  {
    const meta = {};
    const state = { cash: 29999 };
    let clock = BASE_CLOCK_MS;
    const evts = [];
    const c = recMod.create({ getMeta: () => meta, getState: () => state, now: () => clock, onChange: (k, p) => evts.push({ k, p }) });
    const uMoon = c.unlock('moon');
    const uSea = c.unlock('sea');
    const uShort = c.unlock('desert');
    const cashShort = state.cash;
    const useLocked = c.use('desert');
    state.cash = 50000;
    const u1 = c.unlock('desert');
    const cashAfter = state.cash;
    const metaAfter = JSON.parse(JSON.stringify(meta.recovery));
    const uAgain = c.unlock('desert');
    const use1 = c.use('desert');
    const sDes = c.status();
    const useSea = c.use('sea');
    const useDes = c.use('desert');
    const useCur = c.use('desert');
    const useMoon = c.use('moon');
    const ok = uMoon.ok === false && uMoon.reason === 'no_site' &&
      uSea.ok === false && uSea.reason === 'owned' &&
      uShort.ok === false && uShort.reason === 'insufficient' && uShort.cost === 30000 && uShort.cash === 29999 && uShort.needCash === 1 && cashShort === 29999 &&
      useLocked.ok === false && useLocked.reason === 'locked' &&
      u1.ok === true && u1.cost === 30000 && u1.cash === 20000 && cashAfter === 20000 &&
      metaAfter.v === 1 && metaAfter.site === 'sea' && metaAfter.unlocked.length === 1 && metaAfter.unlocked[0] === 'desert' &&
      uAgain.ok === false && uAgain.reason === 'owned' && state.cash === 20000 &&
      use1.ok === true && use1.id === 'desert' && use1.prev === 'sea' && sDes.site === 'desert' && sDes.siteName === '沙漠回收场' &&
      sDes.sites[1].active === true && sDes.sites[1].unlocked === true && sDes.sites[0].active === false &&
      useSea.ok === true && useSea.id === 'sea' && useSea.prev === 'desert' &&
      useDes.ok === true && useDes.id === 'desert' && useDes.prev === 'sea' &&
      useCur.ok === false && useCur.reason === 'current' && useMoon.ok === false && useMoon.reason === 'no_site' &&
      evts.filter((e) => e.k === 'unlock').length === 1 && evts.filter((e) => e.k === 'site').length === 3;
    mkCheck('module.unlockAndSwitch', ok, { uMoon, uSea, uShort, useLocked, u1, cashAfter, metaAfter, uAgain, use1, sDes: { site: sDes.site, sites: sDes.sites }, useSea, useDes, useCur, useMoon, evts });
  }

  // 6) 存档往返与 meta 重新挂接
  {
    let meta = {};
    const state = { cash: 40000 };
    let clock = BASE_CLOCK_MS;
    const c = recMod.create({ getMeta: () => meta, getState: () => state, now: () => clock });
    c.unlock('desert');
    c.use('desert');
    c.onMiss(state, { built: true, hit: false });
    const saved = c.state();
    const metaSaved = JSON.parse(JSON.stringify(meta));
    // 重新加载：新实例读同一份 meta
    const c2 = recMod.create({ getMeta: () => meta, getState: () => state, now: () => clock });
    const s2 = c2.status();
    const c2State = c2.state();
    // 外部替换 meta：status 时重新挂接到新 meta
    const meta2 = {};
    meta = meta2;
    const s3 = c2.status();
    const attachedToNew = meta2.recovery === c2.state() || (meta2.recovery && meta2.recovery.site === 'desert');
    const ok = saved.v === 1 && saved.site === 'desert' && saved.unlocked.length === 1 && saved.repairUntil === BASE_CLOCK_MS + 10000 &&
      metaSaved.recovery.v === 1 && metaSaved.recovery.site === 'desert' &&
      s2.site === 'desert' && s2.unlocked.length === 1 && s2.unlocked[0] === 'desert' && s2.paused === true && s2.repair.remainingMs === 10000 &&
      s2.sites[1].active === true && s2.sites[1].unlocked === true &&
      c2State.site === 'desert' && c2State.unlocked[0] === 'desert' && c2State.repairUntil === BASE_CLOCK_MS + 10000 &&
      !!meta2.recovery && meta2.recovery.site === 'desert' && attachedToNew && s3.paused === true;
    mkCheck('module.saveAndReattach', ok, { saved, metaSaved, s2: { site: s2.site, unlocked: s2.unlocked, paused: s2.paused, repair: s2.repair }, c2State, meta2: meta2.recovery });
  }

  // 7) 维修中切换回收场：计时不被打断（计时全局，不因切场景重置或取消）
  {
    const meta = { recovery: { v: 1, site: 'sea', unlocked: ['desert'], repairUntil: 0 } };
    const state = { cash: 0 };
    let clock = BASE_CLOCK_MS;
    const c = recMod.create({ getMeta: () => meta, getState: () => state, now: () => clock });
    const m = c.onMiss(state, { built: true, hit: false });
    clock += 2000;
    const u = c.use('desert');
    const sMid = c.status();
    clock += 8000;
    const sEnd = c.status();
    const ok = m.ok === true && u.ok === true && sMid.site === 'desert' && sMid.paused === true && sMid.repair.remainingMs === 8000 &&
      sEnd.site === 'desert' && sEnd.paused === false && sEnd.repair.remainingMs === 0 &&
      meta.recovery.repairUntil === BASE_CLOCK_MS + 10000;
    mkCheck('module.switchDuringRepair', ok, { m, u, sMid: { site: sMid.site, paused: sMid.paused, repair: sMid.repair }, sEnd: { site: sEnd.site, paused: sEnd.paused, repair: sEnd.repair } });
  }

  // 8) 状态快照形状（sites 的 canUnlock / needCash 随现金变化）
  {
    const state = { cash: 10000 };
    const c = recMod.create({ getMeta: () => ({}), getState: () => state, now: () => BASE_CLOCK_MS });
    const sLow = c.status();
    state.cash = 40000;
    const sHigh = c.status();
    const keys = Object.keys(sLow).sort().join(',');
    const siteKeys = Object.keys(sLow.sites[0]).sort().join(',');
    const ok = keys === 'cash,counts,enabled,lastMiss,paused,repair,site,siteName,sites,unlocked,v' &&
      siteKeys === 'active,canUnlock,cost,desc,id,name,needCash,unlocked' &&
      sLow.sites[1].canUnlock === false && sLow.sites[1].needCash === 20000 &&
      sHigh.sites[1].canUnlock === true && sHigh.sites[1].needCash === 0 &&
      c.snapshot().site === sLow.site;
    mkCheck('module.statusShape', ok, { keys, siteKeys, low: sLow.sites[1], high: sHigh.sites[1] });
  }

  // 9) API 审计：无 DOM/BOM、无 Math.random、无 eval/new Function、无金额格式化
  {
    const src = fs.readFileSync(REC_PATH, 'utf8');
    const code = src.split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n');
    const banned = [/document\./, /getComputedStyle/, /localStorage/, /\bwindow\b/, /new Function/, /\beval\s*\(/, /Math\.random/, /innerHTML/, /querySelector/, /toFixed/, /(?:^|[^A-Za-z_$])'?\$'?|¥|￥/];
    const hits = [];
    for (const rx of banned) { const m = code.match(rx); if (m) hits.push(String(rx) + ' → ' + m[0]); }
    mkCheck('module.apiAudit', hits.length === 0 && src.indexOf("'use strict'") >= 0, { hits, bytes: fs.statSync(REC_PATH).size });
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
var __rec = null;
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
function setFoodBuild(n) { el.sim.setLevels({ foodBuild: n | 0 }, 0); return !!(el.sim.state && el.sim.state.shared && el.sim.state.shared.foodBuild >= 2); }
function stepTicks(n) { for (var i = 0; i < n; i++) tick(true); return brief(); }
function tickOne() { tick(true); return brief(); }
function runBf(sec) { Bf(sec); return brief(); }
function recBrief() {
  if (!__rec) return null;
  var s = __rec.status();
  return {
    site: s.site, siteName: s.siteName, paused: s.paused, unlocked: s.unlocked.slice(),
    repairUntil: s.repair.repairUntil, remainingMs: s.repair.remainingMs, remainingSec: s.repair.remainingSec,
    repairMs: s.repair.repairMs, active: s.repair.active, repairs: s.counts.repairs, cash: s.cash,
    canUnlock: s.sites.length > 1 ? s.sites[1].canUnlock : null, needCash: s.sites.length > 1 ? s.sites[1].needCash : null
  };
}
function brief() {
  var st = el.sim.state;
  var u0 = st.units && st.units[0] ? st.units[0] : null;
  return {
    t: st.t, tick: st.tick, cash: st.cash, revenue: st.revenue, spent: st.spent, launches: st.launches | 0,
    flights: st.flights ? st.flights.length : 0, boosters: st.boosters ? st.boosters.length : 0,
    caught: st.caught | 0, splashed: st.splashed | 0, ready: st.ready ? 1 : 0,
    pad: u0 ? { pad: u0.pad, roll: u0.roll, launchT: u0.launchT, load: u0.load } : null,
    rec: recBrief()
  };
}
function stSnap() { return JSON.parse(JSON.stringify(el.sim.state)); }
function metaHasRec() { return !!(el.meta && Object.prototype.hasOwnProperty.call(el.meta, 'recovery')); }
function metaRec() { return el.meta && el.meta.recovery ? JSON.parse(JSON.stringify(el.meta.recovery)) : null; }
function wuApplyRec(metaObj) {
  var t = wu(metaObj);
  return { has: !!t && Object.prototype.hasOwnProperty.call(t, 'recovery'), rec: t && t.recovery ? JSON.parse(JSON.stringify(t.recovery)) : null };
}
function saveRecRaw() {
  save();
  var raw = __getItem(ZOOM.saveKey);
  if (!raw) return null;
  try { var o = JSON.parse(raw); return o && o.meta && o.meta.recovery ? JSON.parse(JSON.stringify(o.meta.recovery)) : null; } catch (e) { return 'ERR:' + e; }
}
function loadRecRaw() {
  var t = load();
  if (!t) return { ok: false, rec: null };
  el.meta = wu(t.meta);
  return { ok: true, rec: el.meta && el.meta.recovery ? JSON.parse(JSON.stringify(el.meta.recovery)) : null };
}
function freezeForRollout() {
  var st = el.sim.state;
  st.ready = 1;
  for (var i = 0; i < st.units.length; i++) {
    var u = st.units[i];
    u.pad = 0; u.roll = -1; u.launchT = -1e9;
  }
  return { ready: st.ready, roll: st.units[0].roll, pad: st.units[0].pad };
}
function recOff() { __rec = null; OH.recMiss = undefined; OH.recPaused = undefined; return true; }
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
  // 载入与 venue.js 相同的回收场模块源码（同一份 minigame/js/gameplay/recovery-site.js）
  const recSrc = fs.readFileSync(REC_PATH, 'utf8');
  vm.runInContext('(function () { var module = { exports: {} }; var exports = module.exports;\n' + recSrc + '\n; globalThis.__recMod = module.exports; })();', ctx);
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
  env.attachRec = (rop) => {
    rop = rop || {};
    ctx.__rop = rop;
    env.run(`__rec = __recMod.create({
      getMeta: function () { return el.meta; },
      getState: function () { return el.sim.state; },
      now: function () { return Date.now(); },
      enabled: __rop.enabled !== false,
      repairMs: __rop.repairMs
    });
    OH.recMiss = function (n, e, a, t) { return __rec.onMiss(e, a, t); };
    OH.recPaused = function () { return __rec.paused(); };
    true`);
  };
  return env;
}

function runBundleChecks() {
  console.log('== B) bundle 集成：wu 透传 / 存档往返 / 回收失败触发维修 / 维修暂停发射与恢复 / 未建着陆场 / 离线 / 禁用 ==');

  // 1) wu() 白名单透传 meta.recovery
  {
    const env = makeBundleEnv();
    const wOk = env.run('wuApplyRec({recovery:{v:1,site:"desert",unlocked:["desert"],repairUntil:1234567890123}})');
    const wSea = env.run('wuApplyRec({recovery:{v:9,site:"moon",unlocked:"oops",repairUntil:"bad"}})');
    const wJunk = env.run('wuApplyRec({recovery:{unlocked:["moon",7,"desert","desert",123]}})');
    const wNone = env.run('wuApplyRec({})');
    const wOld = env.run('wuApplyRec({orbitCal:{points:10}})');
    const ok = wOk.has === true && wOk.rec.v === 1 && wOk.rec.site === 'desert' && wOk.rec.unlocked.length === 1 && wOk.rec.unlocked[0] === 'desert' && wOk.rec.repairUntil === 1234567890123 &&
      wSea.has === true && wSea.rec.site === 'sea' && wSea.rec.unlocked.length === 0 && wSea.rec.repairUntil === 0 &&
      wJunk.has === true && wJunk.rec.site === 'sea' && wJunk.rec.unlocked.length === 3 && wJunk.rec.unlocked.join(',') === 'moon,desert,desert' &&
      wNone.has === false && wOld.has === false;
    mkCheck('bundle.wuPassthroughRecovery', ok, { wOk, wSea, wJunk, wNone, wOld });
  }

  // 2) 未挂模块时 120s 与挂模块但禁用（enabled:false）逐字段一致；旧档无 recovery 字段
  {
    const off = makeBundleEnv(); off.fresh(); off.run('setCash(200000); setFoodBuild(2)');
    const dis = makeBundleEnv(); dis.fresh(); dis.run('setCash(200000); setFoodBuild(2)'); dis.attachRec({ enabled: false });
    off.run(`stepTicks(${ticks(120)})`); dis.run(`stepTicks(${ticks(120)})`);
    const a = off.st(), b = dis.st();
    const diff = deepDiff(a, b);
    const bo = off.brief();
    const offHas = off.run('metaHasRec()');
    const disMeta = dis.run('metaRec()');
    const ok = diff.length === 0 && bo.launches > 0 && bo.boosters >= 0 && offHas === false &&
      !!(disMeta && disMeta.v === 1 && disMeta.site === 'sea' && disMeta.unlocked.length === 0) &&
      dis.brief().rec.repairs === 0 && dis.brief().rec.paused === false;
    mkCheck('bundle.disabledEqualsOff', ok, { mismatches: diff.length, first: diff.slice(0, 4), off: { launches: bo.launches, cash: bo.cash, splashed: bo.splashed, boosters: bo.boosters }, offHas, disMeta, disRec: dis.brief().rec });
  }

  // 3) 回收失败触发维修（已建着陆场）+ 落盘 + 存档往返 + 重载默认海上
  {
    const env = makeBundleEnv(); env.fresh(); env.run('setCash(200000); setFoodBuild(2)'); env.attachRec();
    let prev = env.brief();
    const trace = [];
    let hit = null;
    for (let i = 0; i < ticks(300); i++) {
      const cur = env.run('tickOne()');
      if (cur.rec.repairs > prev.rec.repairs) { trace.push({ tick: cur.tick, t: cur.t, launches: cur.launches, boosters: cur.boosters, splashed: cur.splashed, rec: cur.rec }); hit = cur; break; }
      if (i % 200 === 0) trace.push({ tick: cur.tick, launches: cur.launches, boosters: cur.boosters, splashed: cur.splashed, rec: cur.rec });
      prev = cur;
    }
    const clock0 = env.getClock();
    const savedRaw = env.run('saveRecRaw()');
    const loadRes = env.run('loadRecRaw()');
    const afterLoadMeta = env.run('metaRec()');
    const okRepair = !!hit && hit.rec.paused === true && hit.rec.remainingMs === 10000 && hit.rec.remainingSec === 10 &&
      hit.rec.repairUntil === clock0 + 10000 && hit.rec.site === 'sea' && hit.rec.repairs === 1 && hit.splashed > 0;
    const okSave = !!savedRaw && savedRaw.v === 1 && savedRaw.site === 'sea' && savedRaw.unlocked.length === 0 && savedRaw.repairUntil === clock0 + 10000 &&
      !!loadRes && loadRes.ok === true && loadRes.rec && loadRes.rec.repairUntil === clock0 + 10000 &&
      !!afterLoadMeta && afterLoadMeta.repairUntil === clock0 + 10000;
    mkCheck('bundle.missTriggersRepair', okRepair && okSave, { hit: hit && { tick: hit.tick, t: hit.t, launches: hit.launches, boosters: hit.boosters, splashed: hit.splashed, rec: hit.rec }, savedRaw, loadRes, afterLoadMeta, trace: trace.slice(-4) });
    env.__hit = hit;
  }

  // 4) 维修期间阻止自动发射上架（rollout）；到期自动恢复发起发射
  {
    const env = makeBundleEnv(); env.fresh(); env.run('setCash(200000); setFoodBuild(2)'); env.attachRec();
    let hit = null, prev = env.brief();
    for (let i = 0; i < ticks(300); i++) {
      const cur = env.run('tickOne()');
      if (cur.rec.repairs > prev.rec.repairs) { hit = cur; break; }
      prev = cur;
    }
    if (!hit) throw new Error('未能在 300s 内触发回收失败（测试前提不满足）');
    const frozen = env.run('freezeForRollout()');
    const L0 = env.brief().launches;
    const clock0 = env.getClock();
    env.run(`stepTicks(${ticks(2)})`);
    const blocked = env.brief();
    const blocked2 = { ready: blocked.ready, roll: blocked.pad && blocked.pad.roll, pad: blocked.pad && blocked.pad.pad, launches: blocked.launches, paused: blocked.rec.paused, remainingMs: blocked.rec.remainingMs };
    const stillPausedBlocked = blocked2.ready === 1 && blocked2.roll === -1 && blocked2.pad === 0 && blocked2.launches === L0 && blocked2.paused === true && blocked2.remainingMs === 10000;
    // 到期：自动恢复上线
    env.setClock(clock0 + 10001);
    const beforeResume = env.brief();
    let resumed = null;
    for (let i = 0; i < 80; i++) {
      const cur = env.run('tickOne()');
      if (cur.rec.paused === false && (cur.ready === 0 || (cur.pad && cur.pad.roll >= 0) || cur.launches > beforeResume.launches)) { resumed = cur; break; }
    }
    const ok = stillPausedBlocked && frozen.ready === 1 && !!resumed && resumed.rec.paused === false &&
      (resumed.ready === 0 || (resumed.pad && resumed.pad.roll >= 0) || resumed.launches > beforeResume.launches);
    mkCheck('bundle.pausedBlocksRollout', ok, { frozen, L0, blocked: blocked2, stillPausedBlocked, resumed: resumed && { tick: resumed.tick, ready: resumed.ready, pad: resumed.pad, launches: resumed.launches, rec: resumed.rec } });
  }

  // 5) 未建着陆场（默认 foodBuild=1）120s：可正常发射、不触发维修、不暂停
  {
    const env = makeBundleEnv(); env.fresh(); env.run('setCash(200000)'); env.attachRec();
    env.run(`stepTicks(${ticks(120)})`);
    const b = env.brief();
    const ok = b.launches > 0 && b.rec.repairs === 0 && b.rec.paused === false && b.rec.remainingMs === 0 && b.rec.repairUntil === 0;
    mkCheck('bundle.noSiteNoRepair', ok, { launches: b.launches, boosters: b.boosters, splashed: b.splashed, rec: b.rec });
  }

  // 6) 离线追赶（Bf 1800s）：不触发维修（仅实时 tick 触发），且与未挂模块逐字段一致
  {
    const off = makeBundleEnv(); off.fresh(); off.run('setCash(200000); setFoodBuild(2)');
    const on = makeBundleEnv(); on.fresh(); on.run('setCash(200000); setFoodBuild(2)'); on.attachRec();
    off.run('runBf(1800)'); on.run('runBf(1800)');
    const a = off.st(), b = on.st();
    const diff = deepDiff(a, b);
    const bon = on.brief();
    const ok = diff.length === 0 && bon.launches > 0 && bon.rec.repairs === 0 && bon.rec.paused === false && bon.rec.repairUntil === 0 && bon.rec.remainingMs === 0;
    mkCheck('bundle.offlineNoRepair', ok, { mismatches: diff.length, first: diff.slice(0, 4), launches: bon.launches, boosters: bon.boosters, splashed: bon.splashed, rec: bon.rec });
  }

  // 7) 旧档默认：旧存档（无 recovery 字段）加载 → meta 无 recovery；挂模块后状态默认海上、不暂停
  {
    const env = makeBundleEnv(); env.fresh(); env.run('setCash(12345); setFoodBuild(2)'); env.run('stepTicks(40); save()');
    const oldRaw = env.run('loadRecRaw()');
    const legacyOk = oldRaw.ok === true && oldRaw.rec === null && env.run('metaHasRec()') === false;
    env.attachRec();
    const b = env.brief();
    const ok = legacyOk && b.rec.site === 'sea' && b.rec.unlocked.length === 0 && b.rec.paused === false &&
      b.rec.repairUntil === 0 && b.rec.repairMs === 10000 && env.run('metaHasRec()') === true;
    mkCheck('bundle.legacyDefault', ok, { oldRaw, rec: b.rec, hasAfterAttach: env.run('metaHasRec()') });
  }
}

function main() {
  if (!fs.existsSync(BUNDLE)) throw new Error('缺少 bundle: ' + BUNDLE);
  if (!fs.existsSync(REC_PATH)) throw new Error('缺少模块: ' + REC_PATH);
  fs.mkdirSync(ART_DIR, { recursive: true });
  const t0 = Date.now();
  runModuleChecks();
  runBundleChecks();
  const elapsedMs = Date.now() - t0;
  const pass = checks.every((c) => c.ok);
  const report = {
    generatedAt: new Date().toISOString(),
    note: 'D4 回收场扩展核心切片验证：模块级（目录/归一化/维修触发与到期/离线计时/解锁切换/存档/审计）+ bundle 集成（wu 透传/存档往返/回收失败触发维修/维修期间暂停发起新发射与到期恢复/未建着陆场不触发/离线追赶不触发且一致/禁用等价/旧档默认）。',
    bundle: { path: BUNDLE, bytes: fs.statSync(BUNDLE).size },
    module: { path: REC_PATH, bytes: fs.statSync(REC_PATH).size },
    config: { repairMs: recMod.REPAIR_MS, defaultSite: recMod.DEFAULT_SITE, sites: recMod.SITES },
    clockBaseMs: BASE_CLOCK_MS,
    stepHz: NS,
    durationMs: elapsedMs,
    checkCount: checks.length,
    passCount: checks.filter((c) => c.ok).length,
    pass,
    checks,
  };
  fs.writeFileSync(path.join(ART_DIR, 'd4-recovery-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`\nchecks: ${report.passCount}/${report.checkCount} PASS  elapsed ${elapsedMs} ms`);
  console.log('report: artifacts/d4/d4-recovery-report.json');
  if (!pass) {
    console.error('D4 RECOVERY CHECKS FAILED');
    process.exit(1);
  }
  console.log('RESULT: PASS');
}

main();

#!/usr/bin/env node
// D2 玩法 A「星轨校准」核心模块验证（Node vm，无浏览器）：
//   A) 模块级：30 关固定数据（确定性/合法/初始未连通/解算最少步数与穷举一致/难度分层）、
//      光束规则（镜面转向/出界/抵达）、解算器（0/1/2 步/不可解）、每日题（本地日期种子的确定性/可解）、
//      存档归一化/旧档、进度与解锁、旋转与重置、撤销与提示（solveFrom）、每日奖励与双倍（跨日重置）、meta 重新挂接、无禁用 API
//   B) bundle 集成（minigame/js/orig/bundle.js + gameplay/orbit-puzzle.js）：
//      wu() 白名单透传 orbitCal / 存档往返（含旧档无字段）/ 挂载本模块不影响原版模拟数值
//
// 用法：node scripts/verify/d2-orbit-puzzle-run.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BUNDLE = path.join(ROOT, 'minigame', 'js', 'orig', 'bundle.js');
const MOD_PATH = path.join(ROOT, 'minigame', 'js', 'gameplay', 'orbit-puzzle.js');
const ART_DIR = path.join(ROOT, 'artifacts', 'd2');
const BASE_CLOCK_MS = 1766000000000;
const NS = 20;
const ticks = (sec) => Math.round(sec * NS);
const require = createRequire(import.meta.url);
if (!fs.existsSync(MOD_PATH)) {
  console.log('RETIRED (D14): 星轨校准（orbit-puzzle.js）已在 D14 中移除，本脚本退役（不参与通过/失败判定）。');
  process.exit(0);
}
const mod = require(MOD_PATH);

const checks = [];
function mkCheck(name, ok, detail) {
  checks.push({ name, ok: !!ok, detail });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}` + (ok ? '' : '  ' + JSON.stringify(detail).slice(0, 700)));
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

function rotsOf(level) {
  return level.cells.map((c) => (c.rot ? 1 : 0));
}

// 穷举所有镜面朝向，求初始状态到「连通」的最少翻转数（仅用于校验内置解算器）
function bruteMinTaps(level) {
  const init = rotsOf(level);
  const m = level.cells.length;
  const total = 1 << m;
  let best = Infinity;
  for (let mask = 0; mask < total; mask++) {
    const rots = [];
    let hamming = 0;
    for (let i = 0; i < m; i++) {
      const bit = (mask >> i) & 1;
      rots.push(bit);
      if (bit !== init[i]) hamming++;
    }
    if (hamming >= best) continue;
    if (mod.trace(level, rots).ok) best = hamming;
  }
  return best;
}

function attachNew(metaRefBox, nowFn, events) {
  return mod.create({
    getMeta: () => metaRefBox.meta,
    now: nowFn,
    onChange: (kind, payload) => { if (events) events.push({ kind, payload }); }
  });
}

function solveCurrent(orb, m) {
  const st0 = orb.state();
  if (!st0.active) return { sol: null, last: null, state: st0 };
  const base = st0.mode === 'level' ? m.levelAt(st0.index) : m.dailyLevelFor(st0.dateKey);
  const sol = m.solve(base);
  const cur = st0.cells.map((c) => c.rot);
  let last = null;
  for (let i = 0; i < cur.length; i++) {
    if (cur[i] !== sol.rots[i]) last = orb.rotate(st0.cells[i].x, st0.cells[i].y);
  }
  return { sol, last, state: orb.state() };
}

// ===================== A) 模块级检查 =====================
function runModuleChecks() {
  console.log('== A) 模块级：30 关合法性/解算器/光束规则/每日题/存档/进度/奖励/时钟/API 审计 ==');
  const M = mod;

  // 1) 30 关固定数据：确定性 / 几何合法 / 初始未连通 / 解算可解 / 穷举最少步数一致
  {
    const levels = [];
    const bad = [];
    for (let i = 0; i < M.LEVEL_COUNT; i++) {
      const lv = M.levelAt(i);
      if (!lv) { bad.push([i, 'null']); continue; }
      const lv2 = M.levelAt(i);
      const tier = i < 10 ? 1 : (i < 20 ? 2 : 3);
      const wantSize = tier === 1 ? 5 : 6;
      const wantMinM = tier === 1 ? 2 : (tier === 2 ? 3 : 5);
      const wantMaxM = tier === 1 ? 3 : (tier === 2 ? 5 : 7);
      const wantMinPar = tier === 1 ? 2 : (tier === 2 ? 3 : 5);
      const keys = new Set();
      let cellsOk = true;
      for (const c of lv.cells) {
        const k = c.x + ',' + c.y;
        if (keys.has(k)) cellsOk = false;
        keys.add(k);
        if (!(c.x >= 0 && c.y >= 0 && c.x < lv.w && c.y < lv.h)) cellsOk = false;
        if (c.x === lv.ex && c.y === lv.ey) cellsOk = false;
        if (c.x === lv.rx && c.y === lv.ry) cellsOk = false;
        if (!(c.rot === 0 || c.rot === 1)) cellsOk = false;
      }
      const borderOk = (lv.ex === 0 && lv.ed === 0) || (lv.ex === lv.w - 1 && lv.ed === 2) ||
        (lv.ey === 0 && lv.ed === 1) || (lv.ey === lv.h - 1 && lv.ed === 3);
      const recvOk = lv.rx >= 0 && lv.ry >= 0 && lv.rx < lv.w && lv.ry < lv.h && !(lv.rx === lv.ex && lv.ry === lv.ey);
      const initTr = M.trace(lv, rotsOf(lv));
      const sol = M.solve(lv);
      const brute = bruteMinTaps(lv);
      const applied = sol.solvable ? M.trace(lv, sol.rots) : { ok: false };
      const okOne = JSON.stringify(lv) === JSON.stringify(lv2) && lv.w === wantSize && lv.h === wantSize &&
        lv.index === i && lv.id === i && lv.tier === tier && borderOk && recvOk && cellsOk &&
        lv.cells.length >= wantMinM && lv.cells.length <= wantMaxM &&
        initTr.ok === false && (initTr.reason === 'edge') &&
        sol.solvable === true && sol.taps === lv.par && sol.taps >= wantMinPar && brute === lv.par &&
        applied.ok === true && applied.reason === 'receiver' && lv.par <= lv.cells.length;
      if (!okOne) bad.push([i, { w: lv.w, h: lv.h, tier: lv.tier, cells: lv.cells.length, par: lv.par, brute, solTaps: sol.taps, initOk: initTr.ok, borderOk, recvOk, cellsOk }]);
      levels.push({ i, w: lv.w, h: lv.h, mirrors: lv.cells.length, par: lv.par, brute, initReason: initTr.reason });
    }
    mkCheck('module.levels30', bad.length === 0 && levels.length === 30, { bad, sample: [levels[0], levels[9], levels[10], levels[19], levels[20], levels[29]] });
  }

  // 2) 难度分层与多样性：镜面数/最少步数分层递增；30 关布局互不重复；genPuzzle 同种子可复现
  {
    const sigs = new Set();
    let dup = 0;
    const tierStat = { 1: { m: 0, p: 0, n: 0 }, 2: { m: 0, p: 0, n: 0 }, 3: { m: 0, p: 0, n: 0 } };
    for (let i = 0; i < M.LEVEL_COUNT; i++) {
      const lv = M.levelAt(i);
      const sig = JSON.stringify({ w: lv.w, h: lv.h, ex: lv.ex, ey: lv.ey, ed: lv.ed, rx: lv.rx, ry: lv.ry, cells: rotsOf(lv) });
      if (sigs.has(sig)) dup++;
      sigs.add(sig);
      const t = tierStat[lv.tier];
      t.m += lv.cells.length; t.p += lv.par; t.n++;
    }
    const avgM = (t) => tierStat[t].m / tierStat[t].n;
    const avgP = (t) => tierStat[t].p / tierStat[t].n;
    const g1 = M.genPuzzle(M.LEVEL_SPECS[0].seed, M.LEVEL_SPECS[0]);
    const g2 = M.genPuzzle(M.LEVEL_SPECS[0].seed, M.LEVEL_SPECS[0]);
    const genDet = !!g1 && !!g2 && JSON.stringify(g1) === JSON.stringify(g2) && g1.par === M.levelAt(0).par;
    const seedsUnique = new Set(M.LEVEL_SPECS.map((s) => s.seed)).size === M.LEVEL_COUNT;
    const ok = dup === 0 && sigs.size === 30 && genDet && seedsUnique &&
      avgM(3) > avgM(1) && avgP(3) > avgP(1) && avgM(2) >= avgM(1) && avgP(2) >= avgP(1);
    mkCheck('module.levelsVariety', ok, { dup, unique: sigs.size, genDet, seedsUnique, avgMirrors: { t1: avgM(1), t2: avgM(2), t3: avgM(3) }, avgPar: { t1: avgP(1), t2: avgP(2), t3: avgP(3) } });
  }

  // 3) 光束规则：转向表 / 直行出界 / 镜面转向 / 抵达轨道舱
  {
    const table = [[0, 0, 3], [0, 1, 1], [1, 0, 2], [1, 1, 0], [2, 0, 1], [2, 1, 3], [3, 0, 0], [3, 1, 2]];
    const dirOk = table.every(([d, rot, out]) => M.rotDir(d, rot) === out);
    const edgeLv = { w: 5, h: 5, ex: 0, ey: 2, ed: 0, rx: 4, ry: 0, cells: [] };
    const edgeTr = M.trace(edgeLv, []);
    const slashOk = { w: 5, h: 5, ex: 0, ey: 2, ed: 0, rx: 2, ry: 0, cells: [{ x: 2, y: 2, rot: 0 }] };
    const trS = M.trace(slashOk, [0]);
    const trB = M.trace(slashOk, [1]);
    const lastS = trS.path[trS.path.length - 1];
    const slashRight = trS.ok === true && trS.reason === 'receiver' && trS.path.length === 4 &&
      trS.path[0].x === 1 && trS.path[0].y === 2 && trS.path[1].x === 2 && trS.path[1].y === 2 &&
      trS.path[1].d === 3 && lastS.x === 2 && lastS.y === 0 && lastS.d === 3;
    const backSlashMiss = trB.ok === false && trB.reason === 'edge' && trB.path[1].d === 1;
    // 镜面默认朝向（rots 省略）与显式 rots 一致
    const trDefault = M.trace(slashOk, undefined);
    const defaultSame = JSON.stringify(trDefault) === JSON.stringify(trS);
    const ok = dirOk && edgeTr.ok === false && edgeTr.reason === 'edge' && edgeTr.path.length === 4 &&
      slashRight && backSlashMiss && defaultSame;
    mkCheck('module.traceRules', ok, { dirOk, edge: { ok: edgeTr.ok, reason: edgeTr.reason, len: edgeTr.path.length }, s: { ok: trS.ok, reason: trS.reason, path: trS.path }, b: { ok: trB.ok, reason: trB.reason, path: trB.path } });
  }

  // 4) 解算器：0 步 / 1 步 / 2 步 / 不可解（与穷举一致）
  {
    const lv0 = { w: 5, h: 5, ex: 0, ey: 0, ed: 0, rx: 2, ry: 0, cells: [] };
    const s0 = M.solve(lv0);
    const lv1 = { w: 5, h: 5, ex: 0, ey: 0, ed: 0, rx: 1, ry: 2, cells: [{ x: 1, y: 0, rot: 0 }] };
    const s1 = M.solve(lv1);
    const lv2 = { w: 5, h: 5, ex: 0, ey: 0, ed: 0, rx: 2, ry: 1, cells: [{ x: 1, y: 0, rot: 0 }, { x: 1, y: 1, rot: 0 }] };
    const s2 = M.solve(lv2);
    const lvNo = { w: 5, h: 5, ex: 0, ey: 0, ed: 0, rx: 2, ry: 0, cells: [{ x: 1, y: 0, rot: 0 }] };
    const sNo = M.solve(lvNo);
    const lvNo2 = { w: 5, h: 5, ex: 0, ey: 0, ed: 0, rx: 2, ry: 0, cells: [{ x: 1, y: 0, rot: 1 }] };
    const sNo2 = M.solve(lvNo2);
    const ok = s0.solvable && s0.taps === 0 &&
      s1.solvable && s1.taps === 1 && s1.rots[0] === 1 && M.trace(lv1, s1.rots).ok &&
      s2.solvable && s2.taps === 2 && s2.rots[0] === 1 && s2.rots[1] === 1 && M.trace(lv2, s2.rots).ok &&
      sNo.solvable === false && sNo2.solvable === false &&
      bruteMinTaps(lv1) === 1 && bruteMinTaps(lv2) === 2;
    mkCheck('module.solverMinimal', ok, { s0, s1, s2, sNo, sNo2 });
  }

  // 5) 每日题：同一日期同题（跨实例/重复调用）、不同日期不同题、可解且初始未连通、本地日期键
  {
    const a = M.dailyLevelFor('2026-12-26');
    const b = M.dailyLevelFor('2026-12-26');
    const c = M.dailyLevelFor('2026-12-27');
    const d = M.dailyLevelFor('2027-01-05');
    const solA = M.solve(a);
    const initA = M.trace(a, rotsOf(a));
    const initC = M.trace(c, rotsOf(c));
    const d0 = M.dateKeyOf(new Date(2026, 11, 26, 12, 0, 0).getTime());
    const d1 = M.dateKeyOf(new Date(2026, 0, 5, 12, 0, 0).getTime());
    const d2 = M.dateKeyOf(new Date(2026, 8, 9, 23, 59, 59).getTime());
    const keyOk = d0 === '2026-12-26' && d1 === '2026-01-05' && d2 === '2026-09-09';
    const same = JSON.stringify(a) === JSON.stringify(b);
    const diff = JSON.stringify(a) !== JSON.stringify(c) && JSON.stringify(c) !== JSON.stringify(d);
    const ok = same && diff && keyOk && a.daily === true && a.id === 'daily:2026-12-26' && a.date === '2026-12-26' &&
      a.index === -1 && a.w === 6 && a.h === 6 && a.cells.length >= 3 && a.cells.length <= 6 &&
      solA.solvable === true && solA.taps >= 3 && solA.taps === a.par &&
      initA.ok === false && initC.ok === false &&
      JSON.stringify(c) === JSON.stringify(M.dailyLevelFor('2026-12-27'));
    mkCheck('module.dailyDeterministic', ok, { same, diff, keyOk, d0, d1, d2, aId: a.id, mirrors: a.cells.length, par: a.par, solTaps: solA.taps, initOk: initA.ok });
  }

  // 6) 存档归一化 / 旧档
  {
    const n0 = M.normalize(null);
    const n1 = M.normalize(undefined);
    const nBad = M.normalize({ points: -50, current: 99, solved: [3, 3, -1, 77, '2', null, 2], skipped: [5, 'x', 5], daily: { date: '2026-12-26T10:00:00', done: true, doubled: true, evil: 1 }, evil: 'x' });
    const nLegacy = M.normalize({ solved: [0, 1, 2], current: 0, points: 25.9, daily: { date: '2026-12-26', done: false, doubled: true } });
    const nRound = M.normalize(JSON.parse(JSON.stringify(nBad)));
    const freshOk = JSON.stringify(n0) === JSON.stringify({ v: 1, points: 0, current: 0, solved: [], skipped: [], daily: { date: '', done: false, doubled: false } }) &&
      JSON.stringify(n1) === JSON.stringify(n0);
    const badOk = nBad.v === 1 && nBad.points === 0 && nBad.current === 29 &&
      JSON.stringify(nBad.solved) === '[2,3]' && JSON.stringify(nBad.skipped) === '[5]' &&
      nBad.daily.date === '2026-12-26' && nBad.daily.done === true && nBad.daily.doubled === true &&
      !('evil' in nBad) && !('evil' in nBad.daily);
    const legacyOk = nLegacy.points === 25 && nLegacy.current === 3 &&
      JSON.stringify(nLegacy.solved) === '[0,1,2]' && nLegacy.daily.done === false && nLegacy.daily.doubled === false;
    mkCheck('module.normalizeLegacy', freshOk && badOk && legacyOk && JSON.stringify(nBad) === JSON.stringify(nRound), { n0, nBad, nLegacy });
  }

  // 7) 进度与解锁：锁定/通关/首通奖励/重复通关不发奖/跳关/推进 current
  {
    const box = { meta: {} };
    const events = [];
    const orb = attachNew(box, () => new Date(2026, 11, 26, 12, 0, 0).getTime(), events);
    const attached = box.meta.orbitCal && box.meta.orbitCal === orb.metaState();
    const init = orb.status();
    const locked = orb.openLevel(1);
    const range1 = orb.openLevel(-1);
    const range2 = orb.openLevel(30);
    const open0 = orb.openLevel(0);
    const st0 = orb.state();
    const solved0 = solveCurrent(orb, M);
    const stAfter = solved0.state;
    const afterStatus = orb.status();
    const evSolve = events.filter((e) => e.kind === 'solve');
    const replayReset = orb.reset();
    const replay = solveCurrent(orb, M);
    const afterReplay = orb.status();
    const solvesAfterReplay = events.filter((e) => e.kind === "solve").length;
    const open1 = orb.openLevel(1);
    const reset1 = orb.reset();
    const st1Init = orb.state();
    const skip1 = orb.skip();
    const st2 = orb.state();
    const open2 = orb.openLevel(2);
    const solved2 = solveCurrent(orb, M);
    const finalStatus = orb.status();
    const ok = attached && init.points === 0 && init.current === 0 && init.solvedCount === 0 &&
      locked.ok === false && locked.reason === 'locked' && locked.current === 0 &&
      range1.ok === false && range1.reason === 'range' && range2.ok === false && range2.reason === 'range' &&
      open0.ok === true && st0.active && st0.mode === 'level' && st0.index === 0 && st0.w === 5 &&
      solved0.sol.taps === st0.par && stAfter.linked === true && stAfter.solved === true && stAfter.rewarded === 10 &&
      afterStatus.points === 10 && afterStatus.current === 1 && afterStatus.solvedCount === 1 &&
      JSON.stringify(afterStatus.solved) === '[0]' && evSolve.length === 1 && evSolve[0].payload.mode === 'level' && evSolve[0].payload.id === 0 &&
      replayReset.ok === true && replayReset.state.linked === false && replayReset.state.solved === true &&
      replay.state.linked === true && replay.state.solved === true && replay.state.rewarded === 0 &&
      afterReplay.points === 10 && solvesAfterReplay === 1 &&
      open1.ok === true && reset1.ok === true && st1Init.index === 1 && st1Init.linked === false &&
      skip1.ok === true && skip1.skipped === 1 && skip1.current === 2 && skip1.nextOk === true &&
      st2.index === 2 && st2.moves === 0 &&
      open2.ok === true && solved2.state.linked === true && solved2.state.rewarded === 10 &&
      finalStatus.points === 20 && finalStatus.current === 3 && finalStatus.solvedCount === 2 &&
      JSON.stringify(finalStatus.skipped) === '[1]' && JSON.stringify(finalStatus.solved) === '[0,2]';
    mkCheck('module.progressAndUnlock', ok, {
      attached, locked: { ok: locked.ok, reason: locked.reason }, range: [range1.reason, range2.reason],
      afterSolve0: { points: afterStatus.points, current: afterStatus.current, solved: afterStatus.solved },
      replay: { points: afterReplay.points, solveEvents: solvesAfterReplay },
      skip: { ok: skip1.ok, skipped: skip1.skipped, current: skip1.current, stateIndex: st2.index },
      final: { points: finalStatus.points, current: finalStatus.current, solved: finalStatus.solved, skipped: finalStatus.skipped }
    });
  }

  // 8) 旋转与重置：非镜面格返回 empty 不计步；旋转翻转朝向并计步；重置恢复初始；返回 cells 不反向污染题目
  {
    const box = { meta: {} };
    const orb = attachNew(box, () => new Date(2026, 11, 26, 12, 0, 0).getTime());
    orb.openLevel(0);
    const init = orb.state();
    const mirror = init.cells[0];
    // 找一个非镜面格
    let emptyCell = null;
    for (let y = 0; y < init.h && !emptyCell; y++) {
      for (let x = 0; x < init.w && !emptyCell; x++) {
        if (!init.cells.some((c) => c.x === x && c.y === y) && !(x === init.ex && y === init.ey) && !(x === init.rx && y === init.ry)) emptyCell = { x, y };
      }
    }
    const rEmpty = orb.rotate(emptyCell.x, emptyCell.y);
    const stEmpty = orb.state();
    const r1 = orb.rotate(mirror.x, mirror.y);
    const st1 = orb.state();
    const r2 = orb.rotate(mirror.x, mirror.y);
    const st2 = orb.state();
    const rReset = orb.reset();
    const stR = orb.state();
    // 返回的 cells 是副本：改动不影响再次读取
    stR.cells[0].rot = stR.cells[0].rot ? 0 : 1;
    const stR2 = orb.state();
    const ok = rEmpty.ok === false && rEmpty.reason === 'empty' && stEmpty.moves === 0 &&
      r1.ok === true && st1.moves === 1 && st1.cells[0].rot === (mirror.rot ? 0 : 1) &&
      r2.ok === true && st2.moves === 2 && st2.cells[0].rot === mirror.rot &&
      rReset.ok === true && stR.moves === 0 && JSON.stringify(stR.rots) === JSON.stringify(init.rots) &&
      stR.linked === false && JSON.stringify(stR2.cells) === JSON.stringify(init.cells);
    mkCheck('module.rotateAndReset', ok, { empty: { ok: rEmpty.ok, reason: rEmpty.reason, moves: stEmpty.moves }, m1: st1.cells[0], m2: st2.cells[0], resetMoves: stR.moves, initRots: init.rots });
  }

  // 8b) 撤销 / 提示（solveFrom）：撤销只在未连通时可用并回退一手；提示从当前朝向返回下一面应翻转的镜面且不改盘面；
  //     连续「提示 → 翻转提示格」恰好 par 步解出；已连通后 undo/hint 拒绝（须先 reset）；reset 清空历史
  {
    const box = { meta: {} };
    const orb = attachNew(box, () => new Date(2026, 11, 26, 12, 0, 0).getTime());
    const before = orb.undo();
    const hintBefore = orb.hint();
    orb.openLevel(0);
    const st0 = orb.state();
    const m0 = st0.cells[0], m1 = st0.cells[1];
    const undoEmpty = orb.undo();
    const r1 = orb.rotate(m0.x, m0.y);
    const st1 = orb.state();
    const r2 = orb.rotate(m1.x, m1.y);
    const st2 = orb.state();
    const u1 = orb.undo();
    const st3 = orb.state();
    const u2 = orb.undo();
    const st4 = orb.state();
    const u3 = orb.undo();
    const st5 = orb.state();
    orb.reset();
    const hSnap0 = orb.state();
    const h1 = orb.hint();
    const hSnap1 = orb.state();
    const hUnchanged = h1.ok === true && hSnap0.moves === hSnap1.moves && JSON.stringify(hSnap0.rots) === JSON.stringify(hSnap1.rots);
    const hOnMirror = h1.ok === true && hSnap0.cells.some((c) => c.x === h1.x && c.y === h1.y);
    const solFromInit = M.solveFrom(M.levelAt(0));
    let guard = 0;
    let linkedAt = -1;
    while (guard < 12) {
      const cur = orb.state();
      if (cur.linked) { linkedAt = guard; break; }
      const hh = orb.hint();
      if (!hh.ok) break;
      orb.rotate(hh.x, hh.y);
      guard++;
    }
    const stSolved = orb.state();
    const uSolved = orb.undo();
    const hSolved = orb.hint();
    const rst = orb.reset();
    const stReset = orb.state();
    const uAfterReset = orb.undo();
    const ok = before.ok === false && before.reason === 'no_session' && hintBefore.ok === false && hintBefore.reason === 'no_session' &&
      undoEmpty.ok === false && undoEmpty.reason === 'empty' && st0.canUndo === false &&
      r1.ok === true && st1.moves === 1 && st1.canUndo === true &&
      r2.ok === true && st2.moves === 2 && st2.canUndo === true &&
      u1.ok === true && st3.moves === 1 && st3.cells[1].rot === st0.cells[1].rot && st3.cells[0].rot === st1.cells[0].rot &&
      u2.ok === true && st4.moves === 0 && JSON.stringify(st4.rots) === JSON.stringify(st0.rots) && st4.canUndo === false && st5.moves === 0 &&
      u3.ok === false && u3.reason === 'empty' &&
      h1.ok === true && hUnchanged === true && hOnMirror === true && h1.remaining === st0.par &&
      solFromInit.solvable === true && solFromInit.taps === st0.par && solFromInit.flips.length === st0.par &&
      linkedAt === st0.par && stSolved.linked === true && stSolved.moves === st0.par && stSolved.canUndo === false &&
      uSolved.ok === false && uSolved.reason === 'solved' && hSolved.ok === false && hSolved.reason === 'solved' &&
      rst.ok === true && stReset.moves === 0 && stReset.canUndo === false &&
      uAfterReset.ok === false && uAfterReset.reason === 'empty';
    mkCheck('module.undoAndHint', ok, {
      before: { ok: before.ok, reason: before.reason }, undoEmpty: { ok: undoEmpty.ok, reason: undoEmpty.reason },
      afterR1: { moves: st1.moves, canUndo: st1.canUndo }, afterU1: { moves: st3.moves },
      afterU2: { moves: st4.moves, canUndo: st4.canUndo }, u3: { ok: u3.ok, reason: u3.reason },
      hint: { ok: h1.ok, x: h1.x, y: h1.y, remaining: h1.remaining, par: st0.par, unchanged: hUnchanged, onMirror: hOnMirror },
      solFromInit, linkedAt, solved: { linked: stSolved.linked, moves: stSolved.moves, canUndo: stSolved.canUndo },
      uSolved: { ok: uSolved.ok, reason: uSolved.reason }, hSolved: { ok: hSolved.ok, reason: hSolved.reason },
      afterReset: { moves: stReset.moves, canUndo: stReset.canUndo, undo: uAfterReset.reason }
    });
  }

  // 9) 每日奖励与双倍：首通 +30、重复通关不发、双倍额外 +30 仅一次、跨日重置、不计入 solved/current
  {
    let nowMs = new Date(2026, 11, 26, 12, 0, 0).getTime();
    const box = { meta: {} };
    const events = [];
    const orb = attachNew(box, () => nowMs, events);
    const s0 = orb.status();
    const dBefore = orb.doubleDaily();
    const open = orb.openDaily();
    const stOpen = orb.state();
    const solved = solveCurrent(orb, M);
    const s1 = orb.status();
    const solvesAfterFirst = events.filter((e) => e.kind === "solve").length;
    const d1 = orb.doubleDaily();
    const s2 = orb.status();
    const d2 = orb.doubleDaily();
    const resetD = orb.reset();
    const solvedAgain = solveCurrent(orb, M);
    const s3 = orb.status();
    const solvesAfterDay1 = events.filter((e) => e.kind === "solve").length;
    nowMs = new Date(2026, 11, 27, 12, 0, 0).getTime();
    const s4 = orb.status();
    const open2 = orb.openDaily();
    const stOpen2 = orb.state();
    const solved2 = solveCurrent(orb, M);
    const s5 = orb.status();
    const d3 = orb.doubleDaily();
    const s6 = orb.status();
    const solveEvents = events.filter((e) => e.kind === 'solve');
    const ok = s0.points === 0 && s0.todayKey === '2026-12-26' && s0.daily.done === false &&
      dBefore.ok === false && dBefore.reason === 'not_done' && dBefore.points === 0 &&
      open.ok === true && stOpen.mode === 'daily' && stOpen.dateKey === '2026-12-26' && stOpen.id === 'daily:2026-12-26' &&
      solved.state.linked === true && solved.state.solved === true && solved.state.rewarded === 30 &&
      s1.points === 30 && s1.daily.done === true && s1.daily.doubled === false && s1.daily.canDouble === true &&
      s1.solvedCount === 0 && s1.current === 0 && solvesAfterFirst === 1 && solveEvents[0].payload.mode === 'daily' &&
      d1.ok === true && d1.extra === 30 && d1.points === 60 && s2.points === 60 && s2.daily.doubled === true && s2.daily.canDouble === false &&
      d2.ok === false && d2.reason === 'already' && d2.points === 60 &&
      resetD.ok === true && solvedAgain.state.linked === true && s3.points === 60 && solvesAfterDay1 === 1 &&
      s4.todayKey === '2026-12-27' && s4.daily.done === false && s4.daily.doubled === false && s4.points === 60 &&
      open2.ok === true && stOpen2.id === 'daily:2026-12-27' && JSON.stringify(stOpen2.cells) !== JSON.stringify(stOpen.cells) &&
      solved2.state.linked === true && s5.points === 90 && s5.daily.done === true &&
      d3.ok === true && d3.extra === 30 && s6.points === 120 && s6.daily.doubled === true && solveEvents.length === 2;
    mkCheck('module.dailyRewardAndDouble', ok, {
      s0: { k: s0.todayKey, p: s0.points }, dBefore, first: { p: s1.points, done: s1.daily.done, canDouble: s1.daily.canDouble, solvedCount: s1.solvedCount, current: s1.current },
      d1, afterD1: { p: s2.points, doubled: s2.daily.doubled, canDouble: s2.daily.canDouble }, d2,
      afterReplay: { p: s3.points, solveEvents: solvesAfterDay1 }, nextDay: { k: s4.todayKey, p: s4.points, done: s4.daily.done, doubled: s4.daily.doubled },
      day2: { p: s5.points, d3: { ok: d3.ok, extra: d3.extra }, p2: s6.points, solveEvents: solveEvents.length }
    });
  }

  // 10) meta 被外部替换后重新挂接（load 读档后 el.meta = wu(...) 场景）
  {
    const box = { meta: {} };
    const orb = attachNew(box, () => new Date(2026, 11, 26, 12, 0, 0).getTime());
    orb.openLevel(0);
    const oldMeta = box.meta;
    const solved0 = solveCurrent(orb, M);
    const p1 = orb.status().points;
    box.meta = {};
    const st2 = orb.status();
    const attachedToNew = box.meta.orbitCal && box.meta.orbitCal === orb.metaState();
    const sameState = box.meta.orbitCal && box.meta.orbitCal.points === 10 && box.meta.orbitCal.solved.indexOf(0) >= 0;
    orb.openLevel(1);
    solveCurrent(orb, M);
    const p2 = box.meta.orbitCal ? box.meta.orbitCal.points : -1;
    const oldRefPresent = !!oldMeta.orbitCal;
    mkCheck('module.metaReattach', solved0.state.linked === true && p1 === 10 && st2.points === 10 && !!attachedToNew && !!sameState && p2 === 20 && oldRefPresent,
      { p1, p2, attachedToNew, sameState, oldRefPresent });
  }

  // 11) 模块源码无禁用 API / 无 Math.random / 无金额格式化 / 无 DOM
  {
    const src = fs.readFileSync(MOD_PATH, 'utf8');
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:"'])\/\/[^\n]*/g, '$1');
    const banned = [/Math\.random/, /\beval\s*\(/, /new\s+Function/, /document\./, /localStorage/, /window\./, /innerHTML/, /querySelector/, /getComputedStyle/, /new\s+Image/, /\btoFixed\b/, /\$/];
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
function metaHasOrbit() { return !!(el.meta && Object.prototype.hasOwnProperty.call(el.meta, 'orbitCal')); }
function wuApplyOrbit(metaObj) {
  var t = wu(metaObj);
  return { has: !!t && Object.prototype.hasOwnProperty.call(t, 'orbitCal'), orbit: t && t.orbitCal ? JSON.parse(JSON.stringify(t.orbitCal)) : null };
}
function saveOrbitRaw() {
  save();
  var raw = __getItem(ZOOM.saveKey);
  if (!raw) return null;
  try { var o = JSON.parse(raw); return o && o.meta && o.meta.orbitCal ? JSON.parse(JSON.stringify(o.meta.orbitCal)) : null; } catch (e) { return 'ERR:' + e; }
}
function loadOrbitRaw() {
  var t = load();
  if (!t) return { ok: false, orbit: null };
  el.meta = wu(t.meta);
  return { ok: true, orbit: el.meta && el.meta.orbitCal ? JSON.parse(JSON.stringify(el.meta.orbitCal)) : null };
}
function attachOrbit() {
  __orbit = __orbitMod.create({ getMeta: function () { return el.meta; }, now: function () { return Date.now(); } });
  return true;
}
function orbitStatus() { return __orbit ? __orbit.status() : null; }
function orbitState() { return __orbit ? __orbit.state() : null; }
function openLevel(i) { return __orbit.openLevel(i); }
function openDaily() { return __orbit.openDaily(); }
function closeOrbit() { return __orbit.close(); }
function resetOrbit() { return __orbit.reset(); }
function skipLevel() { return __orbit.skip(); }
function doubleDaily() { return __orbit.doubleDaily(); }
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
  const modSrc = fs.readFileSync(MOD_PATH, 'utf8');
  vm.runInContext('(function () { var module = { exports: {} }; var exports = module.exports;\n' + modSrc + '\n; globalThis.__orbitMod = module.exports; })();', ctx);
  vm.runInContext(DRIVER_SRC, ctx);
  const env = {
    ctx, store,
    run(code) { return vm.runInContext(code, ctx); },
    setClock(ms) { clockMs = ms; ctx.__clockMs = ms; },
    getClock() { return clockMs; },
  };
  env.fresh = () => env.run('fresh()');
  env.attachOrbit = () => env.run('attachOrbit()');
  return env;
}

function runBundleChecks() {
  console.log('== B) bundle 集成：wu() 白名单透传 / 存档往返（含旧档）/ 不影响原版模拟 ==');
  // 1) wu() 白名单透传
  {
    const env = makeBundleEnv();
    const w1 = env.run(`wuApplyOrbit({ gems: 9, orbitCal: { v: 1, points: 60, current: 3, solved: [0, 1], skipped: [2], daily: { date: '2026-12-26', done: true, doubled: true }, evil: 'x' } })`);
    const w2 = env.run(`wuApplyOrbit({ gems: 9 })`);
    const w3 = env.run(`wuApplyOrbit(null)`);
    const many = [];
    for (let i = 0; i < 50; i++) many.push(i % 30);
    const w4 = env.run(`wuApplyOrbit({ orbitCal: { points: 5, solved: ${JSON.stringify(many)}, skipped: [], daily: { date: 123, done: true, doubled: false } } })`);
    const o1 = w1.orbit || {};
    const ok = w1.has === true && o1.v === 1 && o1.points === 60 && o1.current === 3 &&
      JSON.stringify(o1.solved) === '[0,1]' && JSON.stringify(o1.skipped) === '[2]' &&
      o1.daily && o1.daily.date === '2026-12-26' && o1.daily.done === true && o1.daily.doubled === true &&
      !('evil' in o1) && Object.keys(o1).sort().join(',') === 'current,daily,points,skipped,solved,v' &&
      w2.has === false && w3.has === false &&
      w4.has === true && w4.orbit.solved.length === 40 && w4.orbit.daily.date === '123' &&
      w4.orbit.daily.done === true && w4.orbit.daily.doubled === false;
    mkCheck('bundle.wuPassthrough', ok, { w1, w2has: w2.has, w3has: w3.has, w4: { has: w4.has, solvedLen: w4.orbit && w4.orbit.solved.length, daily: w4.orbit && w4.orbit.daily } });
  }

  // 2) 存档往返 + 旧档（无 orbitCal）
  {
    const env = makeBundleEnv();
    env.fresh();
    env.attachOrbit();
    const before = env.run(`orbitStatus()`);
    env.run(`openLevel(0)`);
    const solved0 = env.run(`solveOpen()`);
    env.run(`openLevel(1)`);
    env.run(`skipLevel()`); // 跳过第 2 关并打开第 3 关（index 2）
    env.run(`openDaily()`);
    const solvedD = env.run(`solveOpen()`);
    const dbl = env.run(`doubleDaily()`);
    const st = env.run(`orbitStatus()`);
    const raw = env.run(`saveOrbitRaw()`);
    const newEnv = makeBundleEnv({ store: env.store });
    const loaded = newEnv.run(`loadOrbitRaw()`);
    newEnv.attachOrbit();
    const st2 = newEnv.run(`orbitStatus()`);
    const ok = before.points === 0 && before.current === 0 &&
      solved0 && solved0.linked === true && solved0.solved === true &&
      solvedD && solvedD.linked === true && solvedD.solved === true &&
      dbl.ok === true && dbl.extra === 30 && st.points === 70 && st.current === 2 &&
      JSON.stringify(st.solved) === '[0]' && JSON.stringify(st.skipped) === '[1]' &&
      st.daily.done === true && st.daily.doubled === true && st.daily.canDouble === false &&
      raw && raw.v === 1 && raw.points === 70 && raw.current === 2 &&
      JSON.stringify(raw.solved) === '[0]' && JSON.stringify(raw.skipped) === '[1]' &&
      raw.daily && raw.daily.done === true && raw.daily.doubled === true &&
      loaded.ok === true && loaded.orbit && loaded.orbit.points === 70 &&
      st2.points === 70 && st2.current === 2 && JSON.stringify(st2.solved) === '[0]' &&
      JSON.stringify(st2.skipped) === '[1]' && st2.daily.done === true && st2.daily.doubled === true;

    // 旧档（无 orbitCal 字段）→ 读档无该字段 → 挂载后默认进度
    const oldEnv = makeBundleEnv(); oldEnv.fresh(); oldEnv.run('save()');
    const oldRaw = oldEnv.run('__getItem(ZOOM.saveKey)');
    const oldReload = makeBundleEnv({ store: [['starharbor.save.v4', oldRaw]] });
    const oldLoaded = oldReload.run('loadOrbitRaw()');
    oldReload.attachOrbit();
    const oldStatus = oldReload.run('orbitStatus()');
    const oldOk = !!oldRaw && oldLoaded.ok === true && oldLoaded.orbit === null &&
      oldStatus.points === 0 && oldStatus.current === 0 && oldStatus.solvedCount === 0 &&
      JSON.stringify(oldStatus.solved) === '[]' && oldStatus.daily.done === false && oldStatus.daily.doubled === false;
    mkCheck('bundle.saveRoundTrip', ok && oldOk, {
      before: { p: before.points, c: before.current }, st: { p: st.points, c: st.current, solved: st.solved, skipped: st.skipped, daily: st.daily },
      raw: raw && { p: raw.points, c: raw.current, solved: raw.solved, skipped: raw.skipped, daily: raw.daily },
      st2: { p: st2.points, c: st2.current, solved: st2.solved, skipped: st2.skipped, daily: st2.daily },
      oldLoaded: { ok: oldLoaded.ok, orbit: oldLoaded.orbit }, oldOk
    });
  }

  // 3) 挂载本模块并游玩不影响原版模拟数值（120s tick(true) 逐字段一致；仅 meta 多出 orbitCal）
  {
    const a = makeBundleEnv(); a.fresh();
    const b = makeBundleEnv(); b.fresh(); b.attachOrbit();
    b.run('openLevel(0)');
    b.run('solveOpen()');
    b.run('closeOrbit()');
    a.run(`stepTicks(${ticks(120)})`); b.run(`stepTicks(${ticks(120)})`);
    const sa = a.run('stSnap()'), sb = b.run('stSnap()');
    const diff = deepDiff(sa, sb);
    const ma = a.run('metaHasOrbit()'), mb = b.run('metaHasOrbit()');
    const mOrbit = b.run('metaOrbit()');
    const ok = diff.length === 0 && ma === false && mb === true && mOrbit && mOrbit.points === 10 &&
      JSON.stringify(mOrbit.solved) === '[0]' && mOrbit.current === 1 && sb.cash === sa.cash && sb.launches === sa.launches;
    mkCheck('bundle.noSimImpact', ok, { mismatches: diff.length, first: diff.slice(0, 4), ma, mb, orbit: mOrbit && { p: mOrbit.points, c: mOrbit.current, solved: mOrbit.solved }, cash: [sa.cash, sb.cash], launches: [sa.launches, sb.launches] });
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
    note: 'D2 玩法 A「星轨校准」核心模块验证：模块级（30 关/解算器/光束规则/每日题/存档/进度/奖励/API 审计）+ bundle 集成（wu 透传/存档往返/不影响原版模拟）。',
    bundle: { path: BUNDLE, bytes: fs.statSync(BUNDLE).size },
    module: { path: MOD_PATH, bytes: fs.statSync(MOD_PATH).size, levelCount: mod.LEVEL_COUNT, reward: mod.REWARD },
    durationMs: elapsedMs,
    checkCount: checks.length,
    passCount: checks.filter((c) => c.ok).length,
    pass,
    checks,
  };
  fs.writeFileSync(path.join(ART_DIR, 'd2-orbit-puzzle-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`\nchecks: ${report.passCount}/${report.checkCount} PASS  elapsed ${elapsedMs} ms`);
  console.log('report: artifacts/d2/d2-orbit-puzzle-report.json');
  if (!pass) process.exitCode = 1;
}

main().catch((e) => { console.error(e && e.stack ? e.stack : e); process.exitCode = 1; });

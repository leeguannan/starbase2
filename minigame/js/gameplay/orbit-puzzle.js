'use strict';
// D2 玩法 A「星轨校准」核心模块（独立 gameplay 模块，不触碰原版收益/升级/卡池/概率）。
//
// 规则：w×h 网格（5×5 前 10 关、6×6 后 20 关）内有固定发射台（ex,ey,ed）与轨道舱（rx,ry）；
//   cells 为可旋转镜面（rot 0 = '/'，rot 1 = '\\'），点按一次翻转 90°。
//   光束从发射台沿 ed 出发，逐格前进；进入镜面按 rotDir 转向；抵达轨道舱即连通（linked=true）；
//   出界（reason 'edge'）或成环（reason 'loop'）即断开。
//   方向编号：0=东 1=南 2=西 3=北；'/' 映射 d^3，'\\' 映射 d^1。
//
// 关卡：30 个固定关卡（LEVEL_SPECS：固定种子 + 网格 + 镜面数量范围 + 最少解步数约束），
//   由 genPuzzle 确定性生成并缓存；每关都经内置解算器校验可解、初始状态未连通、最少步数 >= minTaps。
// 每日题：本地日期字符串 'YYYY-MM-DD' 经 FNV-1a 哈希后作为种子生成（离线、同一天同一题、不联网）；
//   同一日期跨设备/重载一致。
// 奖励（星图点；默认值可调，集中配置在 REWARD）：
//   - 固定关卡首通 +10（重复通关不再发放）；
//   - 每日首通 +30（每日仅一次）；
//   - 每日首通后看激励视频双倍：额外 +30（合计 60，每日仅一次；广告位 orbit_cal_double，D2-A UI 切片接入）。
// 交互辅助：undo() 回退上一手（已连通时拒绝，需先 reset 或直接进入下一关）；hint() 从当前朝向做 BFS 最短解，
//   返回下一面应翻转的镜面坐标（只提示不改盘面、不扣星图点）；两者均不影响已发放的进度与奖励。
// 星图点消耗：spend(n) 供 D2-B 星港观景台购买外观使用（不足不扣；扣点在观景台 buy() 中先扣后落库）。
// 存档：字段挂在 el.meta.orbitCal（由 bundle 的 wu() 白名单透传）：
//   { v, points, current, solved[], skipped[], daily:{ date, done, doubled } }
//   current = 最高已解锁关索引（0..29）；通关或跳关后推进到下一关。
// 约束：无 DOM/BOM、无 eval/new Function、无 Math.random（全部确定性）、金额不在本模块格式化。

const SAVE_VERSION = 1;
const LEVEL_COUNT = 30;
const MAX_MIRRORS = 10;

// 奖励默认值（星图点；D0 数值评审可调，只改这里）
const REWARD = {
  fixedFirst: 10,
  dailyFirst: 30,
  dailyDoubleExtra: 30
};

// 方向：0=东(+x) 1=南(+y) 2=西(-x) 3=北(-y)
const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];

function isNum(v) { return typeof v === 'number' && isFinite(v); }
function pad2(n) { return n < 10 ? '0' + n : String(n); }

// 光束在镜面上的转向：rot 0 = '/' → dir^3；rot 1 = '\\' → dir^1
function rotDir(dir, rot) {
  return rot ? (dir ^ 1) : (dir ^ 3);
}

// 确定性 32 位随机源（mulberry32）；不触碰 Math.random
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 字符串哈希（FNV-1a 32 位），用于每日题种子
function hashStr(str) {
  const s = String(str == null ? '' : str);
  let h = 0x811C9DC5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// 本地日期键 'YYYY-MM-DD'（按设备本地时区；离线可用）
function dateKeyOf(ts) {
  const d = new Date(ts == null ? Date.now() : ts);
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

function clampCurrent(v) {
  let n = Math.floor(+v || 0);
  if (!isFinite(n)) n = 0;
  if (n < 0) n = 0;
  if (n > LEVEL_COUNT - 1) n = LEVEL_COUNT - 1;
  return n;
}

// 光束追踪：返回 { ok, reason, path, steps }
//   rots 省略时取 level.cells[i].rot；path 为经过格子数组 [{x,y,d}]（d 为离开该格时的方向）
function trace(level, rots) {
  const w = level.w, h = level.h;
  const cells = level.cells || [];
  const pos = {};
  for (let i = 0; i < cells.length; i++) pos[cells[i].x + ',' + cells[i].y] = i;
  const path = [];
  let x = level.ex, y = level.ey, d = level.ed;
  let ok = false, reason = 'edge', ended = false;
  const limit = w * h * 4 + 8;
  let steps = 0;
  for (let guard = 0; guard < limit; guard++) {
    x += DX[d];
    y += DY[d];
    steps++;
    if (x < 0 || y < 0 || x >= w || y >= h) { reason = 'edge'; ended = true; break; }
    if (x === level.rx && y === level.ry) {
      path.push({ x: x, y: y, d: d });
      ok = true; reason = 'receiver'; ended = true;
      break;
    }
    const idx = pos[x + ',' + y];
    let out = d;
    if (idx != null) {
      const rot = rots && rots[idx] != null ? (rots[idx] ? 1 : 0) : (cells[idx].rot ? 1 : 0);
      out = rotDir(d, rot);
    }
    path.push({ x: x, y: y, d: out });
    d = out;
  }
  if (!ended) reason = 'loop';
  return { ok: ok, reason: reason, path: path, steps: steps };
}

function rotsOfMask(mask, m) {
  const a = [];
  for (let i = 0; i < m; i++) a.push((mask >> i) & 1);
  return a;
}

// 解算器（任意当前朝向）：从 rots（省略时取题目初始朝向）出发按翻转次数分层 BFS；
//   返回 { solvable, taps, flips }，flips 为依次应翻转的镜面下标（最短解之一；每面镜最多翻一次）
function solveFrom(level, rots) {
  const cells = (level && level.cells) || [];
  const m = cells.length;
  if (m > MAX_MIRRORS) return { solvable: false, taps: 0, flips: [] };
  let start = 0;
  for (let i = 0; i < m; i++) {
    const r = rots && rots[i] != null ? (rots[i] ? 1 : 0) : (cells[i].rot ? 1 : 0);
    if (r) start |= (1 << i);
  }
  const total = 1 << m;
  const dist = new Int32Array(total);
  const parent = new Int32Array(total);
  const via = new Int32Array(total);
  for (let i = 0; i < total; i++) { dist[i] = -1; parent[i] = -1; via[i] = -1; }
  const queue = [start];
  dist[start] = 0;
  let found = -1;
  for (let qi = 0; qi < queue.length; qi++) {
    const mask = queue[qi];
    const d = dist[mask];
    if (trace(level, rotsOfMask(mask, m)).ok) { found = mask; break; }
    for (let i = 0; i < m; i++) {
      const nm = mask ^ (1 << i);
      if (dist[nm] < 0) {
        dist[nm] = d + 1;
        parent[nm] = mask;
        via[nm] = i;
        queue.push(nm);
      }
    }
  }
  if (found < 0) return { solvable: false, taps: 0, flips: [] };
  const flips = [];
  let cur = found;
  while (cur !== start && cur >= 0) {
    flips.push(via[cur]);
    cur = parent[cur];
  }
  flips.reverse();
  return { solvable: true, taps: dist[found], flips: flips };
}

// 解算器（题目初始朝向）：返回最少点击次数与该解下每面镜子的朝向
//   返回 { solvable, taps, rots }；不可解或镜子过多（> 10）返回 solvable:false
function solve(level) {
  const cells = (level && level.cells) || [];
  const m = cells.length;
  if (m > MAX_MIRRORS) return { solvable: false, taps: 0, rots: [] };
  const from = solveFrom(level);
  if (!from.solvable) return { solvable: false, taps: 0, rots: [] };
  let mask = 0;
  for (let i = 0; i < m; i++) if (cells[i].rot) mask |= (1 << i);
  for (let i = 0; i < from.flips.length; i++) mask ^= (1 << from.flips[i]);
  return { solvable: true, taps: from.taps, rots: rotsOfMask(mask, m) };
}

// 确定性出题：在网格中从边界发射台出发随机游走，转弯处放镜面，终点放轨道舱；
//   再随机打乱镜面朝向作为初始状态；保证初始未连通、解算可解且最少步数 >= minTaps。
//   seed 相同 → 题目相同（不消耗 Math.random）。失败（极端参数）返回 null。
function genPuzzle(seed, spec) {
  spec = spec || {};
  const w = spec.w || 6, h = spec.h || 6;
  const minCells = spec.minCells == null ? 5 : spec.minCells;
  const maxCells = spec.maxCells == null ? 11 : spec.maxCells;
  const minMirrors = spec.minMirrors == null ? 2 : spec.minMirrors;
  const maxMirrors = spec.maxMirrors == null ? 6 : spec.maxMirrors;
  const minTaps = spec.minTaps == null ? 2 : spec.minTaps;
  const turnProb = spec.turnProb == null ? 0.55 : spec.turnProb;
  const stopProb = spec.stopProb == null ? 0.3 : spec.stopProb;
  const rng = mulberry32(seed);
  const tries = spec.tries == null ? 400 : spec.tries;
  for (let attempt = 0; attempt < tries; attempt++) {
    const side = Math.floor(rng() * 4);
    let ex, ey, ed;
    if (side === 0) { ex = 0; ey = Math.floor(rng() * h); ed = 0; }
    else if (side === 1) { ex = w - 1; ey = Math.floor(rng() * h); ed = 2; }
    else if (side === 2) { ex = Math.floor(rng() * w); ey = 0; ed = 1; }
    else { ex = Math.floor(rng() * w); ey = h - 1; ed = 3; }
    const visited = {};
    visited[ex + ',' + ey] = true;
    const mirrors = [];
    let x = ex, y = ey, d = ed, steps = 0, ok = false, rx = 0, ry = 0;
    while (steps < maxCells) {
      let nx = x + DX[d], ny = y + DY[d];
      if (nx < 0 || ny < 0 || nx >= w || ny >= h || visited[nx + ',' + ny]) break;
      // 直行可走通时，决定是否在进入下一格后停下放轨道舱（该格必为空格，不会与镜面重叠）
      const canStop = steps >= minCells - 1 && mirrors.length >= minMirrors;
      if (canStop && (steps >= maxCells - 1 || rng() < stopProb)) { rx = nx; ry = ny; ok = true; break; }
      x = nx; y = ny; visited[x + ',' + y] = true; steps++;
      if (rng() < turnProb && mirrors.length < maxMirrors) {
        const left = (d + 3) % 4, right = (d + 1) % 4;
        const cands = [];
        for (let ci = 0; ci < 2; ci++) {
          const nd = ci === 0 ? left : right;
          const tx = x + DX[nd], ty = y + DY[nd];
          if (tx >= 0 && ty >= 0 && tx < w && ty < h && !visited[tx + ',' + ty]) cands.push(nd);
        }
        if (cands.length) {
          const nd = cands[Math.floor(rng() * cands.length)];
          const rot = nd === (d ^ 3) ? 0 : 1;
          mirrors.push({ x: x, y: y, rot: rot });
          d = nd;
        }
      }
    }
    if (!ok || mirrors.length < minMirrors) continue;
    if (rx === ex && ry === ey) continue;
    const cells = [];
    for (let i = 0; i < mirrors.length; i++) {
      cells.push({ x: mirrors[i].x, y: mirrors[i].y, rot: rng() < 0.5 ? 0 : 1 });
    }
    const intended = [];
    for (let i = 0; i < mirrors.length; i++) intended.push(mirrors[i].rot);
    let same = true;
    for (let i = 0; i < cells.length; i++) if (cells[i].rot !== intended[i]) { same = false; break; }
    if (same) cells[0].rot = cells[0].rot ? 0 : 1;
    const level = { w: w, h: h, ex: ex, ey: ey, ed: ed, rx: rx, ry: ry, cells: cells };
    if (trace(level, intended).ok !== true) continue;
    const init = [];
    for (let i = 0; i < cells.length; i++) init.push(cells[i].rot);
    if (trace(level, init).ok) continue;
    const sol = solve(level);
    if (!sol.solvable || sol.taps < minTaps) continue;
    return { level: level, intended: intended, par: sol.taps };
  }
  return null;
}

// 30 关固定参数：tier1（第 1–10 关，5×5）/ tier2（第 11–20 关，6×6）/ tier3（第 21–30 关，6×6）
const LEVEL_SPECS = [];
(function buildLevelSpecs() {
  const tiers = [
    { n: 10, w: 5, h: 5, minCells: 4, maxCells: 8, minMirrors: 2, maxMirrors: 3, minTaps: 2, turnProb: 0.55, stopProb: 0.34, seedBase: 0x4F524200 },
    { n: 10, w: 6, h: 6, minCells: 5, maxCells: 10, minMirrors: 3, maxMirrors: 5, minTaps: 3, turnProb: 0.55, stopProb: 0.30, seedBase: 0x4F524240 },
    { n: 10, w: 6, h: 6, minCells: 6, maxCells: 12, minMirrors: 5, maxMirrors: 7, minTaps: 5, turnProb: 0.58, stopProb: 0.28, seedBase: 0x4F524280 }
  ];
  for (let ti = 0; ti < tiers.length; ti++) {
    const t = tiers[ti];
    for (let i = 0; i < t.n; i++) {
      LEVEL_SPECS.push({
        seed: (t.seedBase + Math.imul(i + 1, 0x9E37) + 0x13579B) >>> 0,
        w: t.w, h: t.h, minCells: t.minCells, maxCells: t.maxCells,
        minMirrors: t.minMirrors, maxMirrors: t.maxMirrors, minTaps: t.minTaps,
        turnProb: t.turnProb, stopProb: t.stopProb
      });
    }
  }
})();

const DAILY_SPEC = {
  w: 6, h: 6, minCells: 6, maxCells: 11, minMirrors: 3, maxMirrors: 6,
  minTaps: 3, turnProb: 0.56, stopProb: 0.30
};

const levelCache = [];
function levelAt(index) {
  const idx = Math.floor(+index);
  if (!isFinite(idx) || idx < 0 || idx >= LEVEL_COUNT) return null;
  if (levelCache[idx]) return levelCache[idx];
  const g = genPuzzle(LEVEL_SPECS[idx].seed, LEVEL_SPECS[idx]);
  if (!g) return null;
  const lv = g.level;
  lv.index = idx;
  lv.id = idx;
  lv.tier = idx < 10 ? 1 : (idx < 20 ? 2 : 3);
  lv.par = g.par;
  levelCache[idx] = lv;
  return lv;
}

function cloneLevel(lv) {
  const cells = [];
  for (let i = 0; i < lv.cells.length; i++) cells.push({ x: lv.cells[i].x, y: lv.cells[i].y, rot: lv.cells[i].rot ? 1 : 0 });
  return {
    w: lv.w, h: lv.h, ex: lv.ex, ey: lv.ey, ed: lv.ed, rx: lv.rx, ry: lv.ry,
    cells: cells, index: lv.index, id: lv.id, tier: lv.tier, par: lv.par,
    daily: !!lv.daily, date: lv.date || ''
  };
}

const dailyCache = {};
function dailyLevelFor(dateKey) {
  const key = typeof dateKey === 'string' && dateKey ? dateKey.slice(0, 10) : dateKeyOf(Date.now());
  if (dailyCache[key]) return dailyCache[key];
  const base = hashStr('orbit-cal|' + key);
  let out = null;
  for (let i = 0; i < 16 && !out; i++) {
    const seed = (base + Math.imul(i, 0x9E3779B1)) >>> 0;
    const g = genPuzzle(seed, DAILY_SPEC);
    if (g) {
      const lv = g.level;
      lv.index = -1;
      lv.id = 'daily:' + key;
      lv.tier = 0;
      lv.par = g.par;
      lv.daily = true;
      lv.date = key;
      out = lv;
    }
  }
  if (!out) {
    // 兜底：极端情况下退回第 1 关的克隆（仍可解、仍按日期确定）
    const fb = levelAt(0);
    if (!fb) return null;
    out = cloneLevel(fb);
    out.index = -1;
    out.id = 'daily:' + key;
    out.daily = true;
    out.date = key;
  }
  dailyCache[key] = out;
  return out;
}

// 存档归一化：白名单 + 上下界 + 去重排序；旧档/缺失返回默认值
function normalize(raw) {
  const r = raw && typeof raw === 'object' ? raw : null;
  const solved = [], skipped = [];
  const seenS = {}, seenK = {};
  if (r && Array.isArray(r.solved)) {
    for (let i = 0; i < r.solved.length; i++) {
      const raw = r.solved[i];
      const n = typeof raw === "number" && isFinite(raw) ? Math.floor(raw) : NaN;
      if (isFinite(n) && n >= 0 && n < LEVEL_COUNT && !seenS[n]) { seenS[n] = 1; solved.push(n); }
    }
  }
  if (r && Array.isArray(r.skipped)) {
    for (let i = 0; i < r.skipped.length; i++) {
      const raw = r.skipped[i];
      const n = typeof raw === "number" && isFinite(raw) ? Math.floor(raw) : NaN;
      if (isFinite(n) && n >= 0 && n < LEVEL_COUNT && !seenK[n]) { seenK[n] = 1; skipped.push(n); }
    }
  }
  solved.sort(function (a, b) { return a - b; });
  skipped.sort(function (a, b) { return a - b; });
  let cur = r ? clampCurrent(r.current) : 0;
  for (let i = 0; i < solved.length; i++) cur = Math.max(cur, Math.min(LEVEL_COUNT - 1, solved[i] + 1));
  for (let i = 0; i < skipped.length; i++) cur = Math.max(cur, Math.min(LEVEL_COUNT - 1, skipped[i] + 1));
  let points = r && isNum(+r.points) ? Math.floor(+r.points) : 0;
  if (points < 0) points = 0;
  if (points > 1000000000) points = 1000000000;
  let daily = { date: '', done: false, doubled: false };
  if (r && r.daily && typeof r.daily === 'object') {
    const dt = typeof r.daily.date === 'string' ? r.daily.date.slice(0, 10) : '';
    const done = !!r.daily.done;
    daily = { date: dt, done: done, doubled: done && !!r.daily.doubled };
  }
  return { v: SAVE_VERSION, points: points, current: cur, solved: solved, skipped: skipped, daily: daily };
}

function create(opts) {
  opts = opts || {};
  const getMeta = typeof opts.getMeta === 'function' ? opts.getMeta : function () { return null; };
  let nowImpl = typeof opts.now === 'function' ? opts.now : function () { return Date.now(); };
  const onChange = typeof opts.onChange === 'function' ? opts.onChange : null;

  function readRaw() {
    try {
      const meta = getMeta();
      if (meta && meta.orbitCal && typeof meta.orbitCal === 'object') return meta.orbitCal;
    } catch (e) { /* ignore */ }
    return null;
  }

  let st = normalize(readRaw());

  // 保证 meta.orbitCal 指向当前状态对象（外部替换 el.meta 时重新挂接）
  function attach() {
    try {
      const meta = getMeta();
      if (meta && meta.orbitCal !== st) meta.orbitCal = st;
    } catch (e) { /* ignore */ }
    return st;
  }
  attach();

  function notify(kind, payload) {
    if (!onChange) return;
    try { onChange(kind, payload); } catch (e) { /* ignore */ }
  }

  function todayKey() { return dateKeyOf(nowImpl()); }

  function rollDaily() {
    const k = todayKey();
    if (st.daily.date !== k) st.daily = { date: k, done: false, doubled: false };
    return st.daily;
  }

  let session = null;

  function openLevel(index) {
    attach();
    const idx = Math.floor(+index);
    if (!isFinite(idx) || idx < 0 || idx >= LEVEL_COUNT) return { ok: false, reason: 'range' };
    const cur = clampCurrent(st.current);
    if (idx > cur) return { ok: false, reason: 'locked', current: cur };
    const lvl = levelAt(idx);
    if (!lvl) return { ok: false, reason: 'missing' };
    const init = [];
    for (let i = 0; i < lvl.cells.length; i++) init.push(lvl.cells[i].rot ? 1 : 0);
    session = {
      mode: 'level', index: idx, level: lvl,
      init: init.slice(), rots: init.slice(), moves: 0, dateKey: '', rewarded: 0, hist: []
    };
    return { ok: true, state: state() };
  }

  function openDaily() {
    attach();
    const d = rollDaily();
    const key = d.date;
    const lvl = dailyLevelFor(key);
    if (!lvl) return { ok: false, reason: 'missing' };
    const init = [];
    for (let i = 0; i < lvl.cells.length; i++) init.push(lvl.cells[i].rot ? 1 : 0);
    session = {
      mode: 'daily', index: -1, level: lvl,
      init: init.slice(), rots: init.slice(), moves: 0, dateKey: key, rewarded: 0, hist: []
    };
    return { ok: true, state: state() };
  }

  function state() {
    attach();
    if (!session) return { active: false };
    const tr = trace(session.level, session.rots);
    const cells = [];
    for (let i = 0; i < session.level.cells.length; i++) {
      const c = session.level.cells[i];
      cells.push({ x: c.x, y: c.y, rot: session.rots[i] ? 1 : 0 });
    }
    const solvedPersist = session.mode === 'level'
      ? st.solved.indexOf(session.index) >= 0
      : (st.daily.date === session.dateKey && st.daily.done);
    return {
      active: true,
      mode: session.mode,
      index: session.mode === 'level' ? session.index : -1,
      id: session.mode === 'level' ? session.index : ('daily:' + session.dateKey),
      dateKey: session.dateKey || null,
      w: session.level.w, h: session.level.h,
      ex: session.level.ex, ey: session.level.ey, ed: session.level.ed,
      rx: session.level.rx, ry: session.level.ry,
      cells: cells,
      rots: session.rots.slice(),
      beam: tr.path,
      linked: tr.ok,
      reason: tr.reason,
      moves: session.moves,
      solved: solvedPersist,
      rewarded: session.rewarded | 0,
      par: session.level.par | 0,
      canUndo: !tr.ok && session.hist.length > 0
    };
  }

  // 点按镜面旋转一次；若光束连通则结算（首通才发奖）
  function rotate(x, y) {
    attach();
    if (!session) return { ok: false, reason: 'no_session' };
    const cx = Math.floor(+x), cy = Math.floor(+y);
    const cells = session.level.cells;
    let idx = -1;
    for (let i = 0; i < cells.length; i++) {
      if (cells[i].x === cx && cells[i].y === cy) { idx = i; break; }
    }
    if (idx < 0) return { ok: false, reason: 'empty', state: state() };
    session.rots[idx] = session.rots[idx] ? 0 : 1;
    session.hist.push(idx);
    session.moves = (session.moves | 0) + 1;
    const tr = trace(session.level, session.rots);
    if (tr.ok) {
      if (session.mode === 'level') {
        const id = session.index;
        if (st.solved.indexOf(id) < 0) {
          st.solved.push(id);
          st.solved.sort(function (a, b) { return a - b; });
          st.points = (st.points | 0) + REWARD.fixedFirst;
          session.rewarded = REWARD.fixedFirst;
          st.current = Math.max(clampCurrent(st.current), Math.min(LEVEL_COUNT - 1, id + 1));
          notify('solve', { mode: 'level', id: id, points: REWARD.fixedFirst, total: st.points, current: st.current });
        }
      } else {
        if (st.daily.date !== session.dateKey) st.daily = { date: session.dateKey, done: false, doubled: false };
        if (!st.daily.done) {
          st.daily.done = true;
          st.points = (st.points | 0) + REWARD.dailyFirst;
          session.rewarded = REWARD.dailyFirst;
          notify('solve', { mode: 'daily', date: st.daily.date, points: REWARD.dailyFirst, total: st.points });
        }
      }
    }
    return { ok: true, linked: tr.ok, state: state() };
  }

  // 重置当前题：恢复初始朝向与步数（已通关进度与奖励不回退）
  function reset() {
    attach();
    if (!session) return { ok: false, reason: 'no_session' };
    session.rots = session.init.slice();
    session.moves = 0;
    session.rewarded = 0;
    session.hist = [];
    return { ok: true, state: state() };
  }

  // 撤销上一手旋转（仅未连通时可用；已连通须先重置或进入下一关，已发放奖励不回退）
  function undo() {
    attach();
    if (!session) return { ok: false, reason: 'no_session' };
    if (trace(session.level, session.rots).ok) return { ok: false, reason: 'solved', state: state() };
    if (!session.hist.length) return { ok: false, reason: 'empty', state: state() };
    const idx = session.hist.pop();
    session.rots[idx] = session.rots[idx] ? 0 : 1;
    session.moves = Math.max(0, (session.moves | 0) - 1);
    return { ok: true, state: state() };
  }

  // 提示：从当前朝向求最短解，返回下一面应翻转的镜面坐标（不改盘面、不发奖、不扣星图点）
  function hint() {
    attach();
    if (!session) return { ok: false, reason: 'no_session' };
    const cur = session.rots.slice();
    if (trace(session.level, cur).ok) return { ok: false, reason: 'solved', state: state() };
    const sol = solveFrom(session.level, cur);
    if (!sol.solvable || !sol.flips.length) return { ok: false, reason: 'unsolvable', state: state() };
    const idx = sol.flips[0];
    const c = session.level.cells[idx];
    return { ok: true, x: c.x, y: c.y, index: idx, remaining: sol.taps, state: state() };
  }

  // 跳关（仅固定关卡）：记录 skipped、不发奖、解锁下一关并直接打开；最后一关跳过后关闭会话
  function skip() {
    attach();
    if (!session || session.mode !== 'level') return { ok: false, reason: 'no_level' };
    const id = session.index;
    if (st.solved.indexOf(id) < 0 && st.skipped.indexOf(id) < 0) {
      st.skipped.push(id);
      st.skipped.sort(function (a, b) { return a - b; });
    }
    st.current = Math.max(clampCurrent(st.current), Math.min(LEVEL_COUNT - 1, id + 1));
    let next = null;
    if (id + 1 < LEVEL_COUNT) next = openLevel(id + 1); else session = null;
    notify('skip', { id: id, current: st.current, nextIndex: next && next.ok ? id + 1 : null });
    return { ok: true, skipped: id, current: st.current, nextOk: !!(next && next.ok), state: state() };
  }

  function close() {
    attach();
    session = null;
    return { ok: true, state: state() };
  }

  // 扣除星图点（供 D2-B 星港观景台购买外观）：不足或参数非法时不扣，返回 { ok:false, reason, need/short }
  function spend(amount) {
    attach();
    const amt = Math.floor(+amount);
    if (!isFinite(amt) || amt <= 0) return { ok: false, reason: 'amount', points: st.points | 0 };
    const cur = st.points | 0;
    if (cur < amt) return { ok: false, reason: 'points', need: amt - cur, points: cur };
    st.points = cur - amt;
    notify('spend', { amount: amt, total: st.points });
    return { ok: true, spent: amt, points: st.points | 0 };
  }

  // 每日首通双倍（看激励视频后由 UI/广告层调用）：每日仅一次，额外发放 dailyDoubleExtra
  function doubleDaily() {
    attach();
    const d = rollDaily();
    if (!d.done) return { ok: false, reason: 'not_done', points: st.points | 0 };
    if (d.doubled) return { ok: false, reason: 'already', points: st.points | 0 };
    d.doubled = true;
    st.points = (st.points | 0) + REWARD.dailyDoubleExtra;
    notify('doubleDaily', { date: d.date, extra: REWARD.dailyDoubleExtra, total: st.points });
    return { ok: true, extra: REWARD.dailyDoubleExtra, points: st.points | 0 };
  }

  function status() {
    attach();
    const d = rollDaily();
    return {
      points: st.points | 0,
      current: clampCurrent(st.current),
      unlocked: clampCurrent(st.current),
      total: LEVEL_COUNT,
      solvedCount: st.solved.length,
      solved: st.solved.slice(),
      skipped: st.skipped.slice(),
      todayKey: d.date,
      daily: {
        date: d.date, done: !!d.done, doubled: !!d.doubled,
        canDouble: !!d.done && !d.doubled,
        reward: REWARD.dailyFirst, doubleExtra: REWARD.dailyDoubleExtra
      },
      reward: { fixedFirst: REWARD.fixedFirst, dailyFirst: REWARD.dailyFirst, dailyDoubleExtra: REWARD.dailyDoubleExtra },
      active: session ? { mode: session.mode, index: session.index, dateKey: session.dateKey || null } : null
    };
  }

  return {
    openLevel: openLevel,
    openDaily: openDaily,
    rotate: rotate,
    reset: reset,
    undo: undo,
    hint: hint,
    skip: skip,
    close: close,
    doubleDaily: doubleDaily,
    spend: spend,
    status: status,
    state: state,
    todayKey: todayKey,
    levelCount: LEVEL_COUNT,
    // 测试/运维接缝：注入时钟（本地日期切换测试用）
    setNow: function (fn) { nowImpl = typeof fn === 'function' ? fn : function () { return Date.now(); }; },
    // 测试/诊断：当前持久化状态引用（= meta.orbitCal）
    metaState: function () { return attach(); }
  };
}

module.exports = {
  SAVE_VERSION: SAVE_VERSION,
  LEVEL_COUNT: LEVEL_COUNT,
  REWARD: REWARD,
  LEVEL_SPECS: LEVEL_SPECS,
  rotDir: rotDir,
  trace: trace,
  solve: solve,
  solveFrom: solveFrom,
  genPuzzle: genPuzzle,
  levelAt: levelAt,
  dailyLevelFor: dailyLevelFor,
  dateKeyOf: dateKeyOf,
  hashStr: hashStr,
  normalize: normalize,
  create: create
};

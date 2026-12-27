'use strict';
// D7 原版研发（Research）核心引擎：OC.META.research 的 11 项基础研发（4 组：general/ingress/compute/thermal）
// 与研究槽位、计时、宝石加速、视频加速、修正器落点；D8 扩展接入原版 rocket/tech.js 注入的 rocketItems
// （116 项：24 艘外星系 + 8 艘太阳系火箭各 4 部件，tab='rocket'、maxLevel=4、mkEvery=1、按确定性哈希
// pctAt/costMult/gainMult 计算效果与成本系数，效果为飞行高度乘数而非 modifier）。
//
// 原版语义（screens/lab.js 引擎段逐条对齐，不改数值/公式）：
//   - 等级：levels[id]（0..maxLevel，默认 50；单项 maxLevel 可覆盖），存档归一化上限 min(单项 maxLevel, 全局 maxLevel)；
//   - 槽位：slotGems = [0,30,150,400,1000] → 5 个槽位，索引 0 恒开放；后续槽位必须按顺序用宝石解锁；
//   - 成本：cash = min(ceil(baseCost × costGrowth^level), max(ceil(baseCost), 300 秒当前收入按两位有效数字向上取整))；
//     首次（所有槽位空闲且所有等级为 0）成本为 0（原版 Bt()）；
//     rocketItems 带 costMult(level)（原版 Ee()）：再算 max(1, ceil(mt(min(...) × costMult(level))))，mt 为两位有效数字向上取整；
//   - 时长：max(1, round(min(secCap, baseSec × secGrowth^level) × researchTimeMult))；
//     researchTimeMult 取自当前修正器（自身受「研究速度」项影响），有效值 > 0，否则回退 1；
//   - 效果：基础项 dir<0 ? -(perLevel×level×100) : perLevel×level×100；rocketItems 用原版 pctAt(level)（高度乘数 F(level)-1 的百分数）；
//   - 火箭：等级同存 flags.lab.levels（0..4）；执飞火箭对象存 flags.lab.rocket = { id, seen }（原版 w(sys) 键名，供 OC.rocketTech 读取）；
//   - 完成：now >= start + dur → 等级 = min(maxLv, max(上次等级, from + 1))；完成后重算全部修正器；
//   - 宝石加速：gems = max(1, ceil(剩余秒 / 60) × skipGemsPerMin)，扣宝石后立即完成（method: 'gems'）；
//   - 视频加速（research_ad）：减免 adCutSec = max(60, 30 × 60) 秒；剩余 ≤ 减免量则直接完成（method: 'ad'），否则 start -= 减免量；
//     每日次数由 platform/ads.js 的 research_ad placement 管理；
//   - 修正器：mods[modifier] = Π( dir < 0 ? 1 - perLevel×level : 1 + perLevel×level )（6 位小数），
//     经 opts.setModifier 写回 el.meta.mods 并触发原版 Tu()（收入/成本/速度等全部由原版 Tu 消费）。
//
// 存档：el.meta.flags.lab = { v:2, levels:{id:level}, slots:[{open,run}], rocket*... }（bundle wu() flags 透传 → 随主存档落盘）。
// 约束：无 DOM/BOM、无 eval/new Function、无 Math.random、不格式化金额。

const SAVE_VERSION = 2;
const PLACEMENT_AD = 'research_ad';
const FALLBACK = {
  maxLevel: 50,
  secCap: 28800,
  priceCapSec: 300,
  slotGems: [0, 30, 150, 400, 1000],
  skipGemsPerMin: 1,
  adCutMin: 30,
  adCutFloorSec: 60
};

// D14：可靠性工程并入槽位研究引擎（原独立 launch-reliability 面板的升级链改为研究项）。
// costTable 为逐级显式现金成本（不走 costGrowth 等比，也不受 priceCap 与"首个免费"影响）；
// 每级 -0.6pp（0.006），满级 10 级把失效率从 8% 降到 2%。
const RELIABILITY_ITEM = {
  id: 'reliability', tab: 'reliability', name: '可靠性工程', stat: '发射失效率',
  modifier: '', dir: -1, perLevel: 0.006, maxLevel: 10,
  baseCost: 15000, costGrowth: 1, baseSec: 60, secGrowth: 1.45,
  costTable: [15000, 40000, 95000, 220000, 500000, 1100000, 2400000, 5200000, 11000000, 22000000]
};

function isNum(v) { return typeof v === 'number' && isFinite(v); }
function num(v, d) { return isNum(+v) ? +v : d; }

// 两位有效数字向上取整（原版 mt()：价格封顶用）
function sigCeil(x) {
  if (!(x > 0) || !isFinite(x)) return Infinity;
  const p = Math.pow(10, Math.max(0, Math.floor(Math.log10(x)) - 1));
  return Math.ceil(x / p) * p;
}

// 调用原版 rocket/tech.js 挂在 rocketItems 上的纯函数（pctAt/costMult/gainMult）；异常或非数值回退
function fnNum(fn, arg, fallback) {
  if (typeof fn !== 'function') return fallback;
  try {
    const v = +fn(arg);
    return isNum(v) ? v : fallback;
  } catch (e) { return fallback; }
}

// 从 OC.META.research 读取研发项：原版 rocketItems 在前（与 screens/lab.js 的 Pe 顺序一致）+ 基础 items
// （不含 siteItems / prestige 项）；rocketItems 额外保留 rocket/part/mkEvery 与 pctAt/costMult/gainMult 函数引用
function buildItems(config) {
  const c = config || {};
  const out = [];
  const map = {};
  const rockets = {};
  const hasRel = (Array.isArray(c.items) ? c.items : []).some(function (x) { return x && x.id === 'reliability'; });
  const lists = [Array.isArray(c.rocketItems) ? c.rocketItems : [], Array.isArray(c.items) ? c.items : [], hasRel ? [] : [RELIABILITY_ITEM]];
  for (let li = 0; li < lists.length; li++) {
    const list = lists[li];
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      if (!it || typeof it.id !== 'string' || !it.id) continue;
      if (map[it.id]) continue;
      const isRocket = typeof it.rocket === 'string' && it.rocket.length > 0;
      const row = {
        id: it.id, tab: typeof it.tab === 'string' ? it.tab : '',
        name: typeof it.name === 'string' ? it.name : it.id,
        stat: typeof it.stat === 'string' ? it.stat : '',
        modifier: typeof it.modifier === 'string' ? it.modifier : '',
        dir: it.dir === -1 ? -1 : 1,
        perLevel: Math.max(0, num(it.perLevel, 0)),
        baseCost: Math.max(0, num(it.baseCost, 1)),
        costGrowth: Math.max(1, num(it.costGrowth, 1)),
        baseSec: Math.max(1, num(it.baseSec, 60)),
        secGrowth: Math.max(1, num(it.secGrowth, 1)),
        maxLevel: Math.max(0, Math.floor(num(it.maxLevel, 0))),
        isRocket: isRocket,
        rocket: isRocket ? it.rocket : '',
        part: isRocket && typeof it.part === 'string' ? it.part : '',
        mkEvery: Math.max(0, Math.floor(num(it.mkEvery, 0))),
        pctFn: typeof it.pctAt === 'function' ? it.pctAt : null,
        costMultFn: typeof it.costMult === 'function' ? it.costMult : null,
        gainMultFn: typeof it.gainMult === 'function' ? it.gainMult : null,
        costTable: Array.isArray(it.costTable) && it.costTable.length
          ? it.costTable.map(function (v) { return Math.max(1, Math.ceil(num(v, 1))); })
          : null
      };
      map[row.id] = row;
      out.push(row);
      if (isRocket) {
        if (!rockets[row.rocket]) rockets[row.rocket] = [];
        rockets[row.rocket].push(row.id);
      }
    }
  }
  return { list: out, map: map, rockets: rockets };
}

function maxLvOf(item, config) {
  const g = Math.max(1, Math.floor(num((config || {}).maxLevel, FALLBACK.maxLevel)));
  return item.maxLevel > 0 ? Math.min(item.maxLevel, g) : g;
}

// 归一化（原版 vt()）：未知项/越界等级丢弃；槽位按 slotGems 补齐；非法/重复运行清空；保留 rocket* 附属对象（前向兼容）
function normalizeState(raw, config) {
  const c = config || {};
  const slotGems = Array.isArray(c.slotGems) && c.slotGems.length ? c.slotGems : FALLBACK.slotGems;
  const im = buildItems(c);
  const r = raw && typeof raw === 'object' ? raw : null;
  const out = { v: SAVE_VERSION, levels: {}, slots: [] };
  const src = r && r.levels && typeof r.levels === 'object' ? r.levels : null;
  if (src) {
    for (let i = 0; i < im.list.length; i++) {
      const it = im.list[i];
      const lv = Math.floor(num(src[it.id], 0));
      if (lv > 0) out.levels[it.id] = Math.min(maxLvOf(it, c), lv);
    }
  }
  if (r) {
    for (const k in r) {
      if (!Object.prototype.hasOwnProperty.call(r, k)) continue;
      if (!/^rocket(_[a-z0-9]+)?$/.test(k)) continue;
      const o = r[k];
      if (o && typeof o === 'object' && typeof o.id === 'string') {
        out[k] = { id: o.id, seen: Math.max(0, Math.floor(num(o.seen, 0))) };
      }
    }
  }
  const used = {};
  for (let i = 0; i < slotGems.length; i++) {
    const s = r && Array.isArray(r.slots) && r.slots[i] && typeof r.slots[i] === 'object' ? r.slots[i] : {};
    const open = i === 0 || !(num(slotGems[i], 0) > 0) || !!s.open;
    let run = null;
    const f = s.run;
    if (open && f && typeof f === 'object' && typeof f.id === 'string' && im.map[f.id] && !used[f.id] &&
        isNum(+f.start) && isNum(+f.dur) && +f.dur >= 0) {
      run = { id: f.id, from: Math.max(0, Math.floor(num(f.from, 0))), start: +f.start, dur: +f.dur };
      if (f.skipped === 'ad' || f.skipped === true) run.skipped = f.skipped;
      used[f.id] = 1;
    }
    out.slots.push({ open: open, run: run });
  }
  return out;
}

function create(opts) {
  opts = opts || {};
  const getMeta = typeof opts.getMeta === 'function' ? opts.getMeta : function () { return null; };
  const getConfig = typeof opts.getConfig === 'function' ? opts.getConfig : function () { return opts.config || null; };
  const nowFn = typeof opts.now === 'function' ? opts.now : function () { return Date.now(); };
  const incomeFn = typeof opts.incomePerSec === 'function' ? opts.incomePerSec : function () { return 0; };
  const getCashFn = typeof opts.getCash === 'function' ? opts.getCash : null;
  const spendCashFn = typeof opts.spendCash === 'function' ? opts.spendCash : null;
  const spendGemsFn = typeof opts.spendGems === 'function' ? opts.spendGems : null;
  const onChange = typeof opts.onChange === 'function' ? opts.onChange : null;
  let setModifierFn = typeof opts.setModifier === 'function' ? opts.setModifier : null;
  if (!setModifierFn) {
    setModifierFn = function (key, val) {
      const m = getMeta();
      if (!m || typeof m !== 'object') return false;
      if (!m.mods || typeof m.mods !== 'object') m.mods = {};
      if (m.mods[key] === val) return false;
      m.mods[key] = val;
      return true;
    };
  }

  let st = null;

  function cfg() {
    const c = getConfig() || {};
    return {
      maxLevel: Math.max(1, Math.floor(num(c.maxLevel, FALLBACK.maxLevel))),
      secCap: Math.max(1, Math.floor(num(c.secCap, FALLBACK.secCap))),
      priceCapSec: Math.max(0, num(c.priceCapSec, FALLBACK.priceCapSec)),
      slotGems: Array.isArray(c.slotGems) && c.slotGems.length ? c.slotGems.slice() : FALLBACK.slotGems.slice(),
      skipGemsPerMin: Math.max(1, Math.floor(num(c.skipGemsPerMin, FALLBACK.skipGemsPerMin))),
      tabs: Array.isArray(c.tabs) ? c.tabs : [],
      items: Array.isArray(c.items) ? c.items : [],
      adCutSec: Math.max(FALLBACK.adCutFloorSec, num(c.adCutMin, FALLBACK.adCutMin) * 60)
    };
  }

  let itemCache = null, itemRef = null, rocketRef = null, itemMap = null, rocketMap = null;
  function items() {
    const c = getConfig() || {};
    if (itemCache && itemRef === c.items && rocketRef === c.rocketItems) return itemCache;
    const im = buildItems(c);
    itemCache = im.list; itemRef = c.items; rocketRef = c.rocketItems; itemMap = im.map; rocketMap = im.rockets;
    return itemCache;
  }
  function itemOf(id) { items(); return itemMap[id] || null; }
  function maxLv(item) { return maxLvOf(item, getConfig()); }

  function normalize(raw) { return normalizeState(raw, getConfig()); }

  function writeBack() {
    const meta = getMeta();
    if (!meta || typeof meta !== 'object') return false;
    if (!meta.flags || typeof meta.flags !== 'object') meta.flags = {};
    meta.flags.lab = st;
    return true;
  }
  function sync() {
    const meta = getMeta();
    const raw = meta && meta.flags && typeof meta.flags === 'object' ? meta.flags.lab : null;
    if (!st || (raw && raw !== st)) st = normalize(raw);
    if (raw !== st) writeBack();
    return st;
  }
  function notify(kind, detail) {
    if (!onChange) return;
    try { onChange(kind, detail || null); } catch (e) { /* 宿主诊断失败不影响引擎 */ }
  }
  function save() {
    writeBack();
    notify('save', null);
  }
  function nowSec() { return num(nowFn(), 0) / 1000; }

  function levels() { return sync().levels; }
  function levelOf(id) { const l = levels()[id]; return isNum(+l) && +l > 0 ? Math.floor(+l) : 0; }

  function timeMult() {
    const meta = getMeta();
    const mods = meta && meta.mods && typeof meta.mods === 'object' ? meta.mods : null;
    const v = mods ? +mods.researchTimeMult : 1;
    return isNum(v) && v > 0 ? v : 1;
  }

  function allFresh() {
    const s = sync();
    for (let i = 0; i < s.slots.length; i++) if (s.slots[i].run) return false;
    for (const k in s.levels) if (Object.prototype.hasOwnProperty.call(s.levels, k) && s.levels[k] > 0) return false;
    return true;
  }

  function priceCap() {
    const sec = cfg().priceCapSec;
    const cps = num(incomeFn(), 0);
    if (!(sec > 0) || !(cps > 0)) return Infinity;
    return sigCeil(cps * sec);
  }

  // 原版 Ee()：基础成本公式；rocketItems 再乘 costMult(level) 并做两位有效数字向上取整（mt）
  function rawCost(it, lvl) {
    if (it.costTable) {
      const idx = Math.max(0, Math.min(it.costTable.length - 1, Math.floor(lvl)));
      let fixed = Math.max(1, it.costTable[idx]);
      if (it.costMultFn) {
        const m = fnNum(it.costMultFn, lvl, 1);
        fixed = Math.max(1, Math.ceil(fixed * (m > 0 ? m : 1)));
      }
      return fixed;
    }
    const base = Math.ceil(it.baseCost * Math.pow(it.costGrowth, lvl));
    const cap = priceCap();
    const lo = Math.ceil(it.baseCost);
    const raw = Math.min(base, Math.max(lo, cap));
    if (it.costMultFn) {
      const m = fnNum(it.costMultFn, lvl, 1);
      const scaled = Math.max(0, raw * (m > 0 ? m : 1));
      return Math.max(1, Math.ceil(sigCeil(scaled)));
    }
    return Math.max(1, raw);
  }

  function cost(id) {
    const it = itemOf(id);
    if (!it) return null;
    const lvl = levelOf(id);
    if (lvl >= maxLv(it)) return null;
    if (allFresh() && !it.costTable) return 0;
    return rawCost(it, lvl);
  }

  function durationSec(id, lvlOverride) {
    const it = itemOf(id);
    if (!it) return null;
    const lvl = lvlOverride != null ? Math.max(0, Math.floor(num(lvlOverride, 0))) : levelOf(id);
    const c = cfg();
    const raw = Math.min(c.secCap, it.baseSec * Math.pow(it.secGrowth, lvl));
    return Math.max(1, Math.round(raw * timeMult()));
  }

  function effectAt(id, lvlOverride) {
    const it = itemOf(id);
    if (!it) return 0;
    const lvl = lvlOverride != null ? Math.max(0, Math.floor(num(lvlOverride, 0))) : levelOf(id);
    const pct = it.pctFn ? fnNum(it.pctFn, lvl, it.perLevel * lvl * 100) : it.perLevel * lvl * 100;
    return it.dir < 0 ? -pct : pct;
  }

  // 修正器计算（纯读）：聚合全部带 modifier 的项，6 位小数
  function computeModifiers() {
    const list = items();
    const acc = {};
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      if (!it.modifier) continue;
      const lv = levelOf(it.id);
      const f = it.dir < 0 ? 1 - it.perLevel * lv : 1 + it.perLevel * lv;
      acc[it.modifier] = (acc[it.modifier] || 1) * f;
    }
    const out = {};
    for (const k in acc) {
      if (!Object.prototype.hasOwnProperty.call(acc, k)) continue;
      out[k] = Math.round(acc[k] * 1e6) / 1e6;
    }
    return out;
  }
  // 修正器落地（原版 Ce()）：computeModifiers → setModifier（venue 写 el.meta.mods 并调原版 Tu）
  function applyModifiers() {
    const out = computeModifiers();
    for (const k in out) {
      if (!Object.prototype.hasOwnProperty.call(out, k)) continue;
      try { setModifierFn(k, out[k]); } catch (e) { /* 单键失败不影响其余 */ }
    }
    return out;
  }

  function slotOfRun(id) {
    const s = sync();
    for (let i = 0; i < s.slots.length; i++) if (s.slots[i].run && s.slots[i].run.id === id) return i;
    return -1;
  }
  function firstFreeSlot() {
    const s = sync();
    for (let i = 0; i < s.slots.length; i++) if (s.slots[i].open && !s.slots[i].run) return i;
    return -1;
  }
  function firstLocked() {
    const s = sync();
    for (let i = 0; i < s.slots.length; i++) if (!s.slots[i].open) return i;
    return -1;
  }

  function spendCash(n) {
    if (!(n > 0)) return true;
    if (spendCashFn) { try { return !!spendCashFn(n); } catch (e) { return false; } }
    return false;
  }
  function spendGems(n) {
    if (!(n > 0)) return true;
    if (spendGemsFn) { try { return !!spendGemsFn(n); } catch (e) { return false; } }
    return false;
  }
  function gemsNow() {
    const m = getMeta();
    return m ? Math.max(0, Math.floor(num(m.gems, 0))) : 0;
  }
  function cashNow() {
    if (getCashFn) { try { return num(getCashFn(), 0); } catch (e) { return 0; } }
    return 0;
  }

  // 完成检查（原版 U()）：离线/切后台也继续计时，回来 tick 即结算
  function tick() {
    const s = sync();
    const t = nowSec();
    const done = [];
    for (let i = 0; i < s.slots.length; i++) {
      const r = s.slots[i].run;
      if (!r) continue;
      if (t + 1e-6 < r.start + r.dur) continue;
      s.slots[i].run = null;
      const it = itemOf(r.id);
      if (!it) continue;
      const lv = Math.min(maxLv(it), Math.max(levelOf(r.id), (r.from | 0) + 1));
      s.levels[r.id] = lv;
      done.push({ slot: i, id: r.id, level: lv, method: r.skipped === 'ad' ? 'ad' : (r.skipped ? 'gems' : 'timer') });
    }
    if (done.length) {
      save();
      applyModifiers();
      notify('complete', { done: done });
    }
    return done;
  }

  // 开始研究（原版 ea()）
  function start(id) {
    tick();
    const it = itemOf(id);
    if (!it) return { ok: false, reason: 'bad-item' };
    const s = sync();
    const lvl = levelOf(id);
    const mxl = maxLv(it);
    if (lvl >= mxl) return { ok: false, reason: 'maxed', level: lvl, maxLevel: mxl };
    const runAt = slotOfRun(id);
    if (runAt >= 0) {
      const r = s.slots[runAt].run;
      return { ok: false, reason: 'running', slot: runAt, level: (r.from | 0) + 1, remainingSec: Math.max(0, Math.round(r.start + r.dur - nowSec())) };
    }
    const slot = firstFreeSlot();
    if (slot < 0) {
      const locked = firstLocked();
      return { ok: false, reason: locked >= 0 ? 'locked-slot' : 'busy', firstLocked: locked };
    }
    const c = cost(id);
    if (c > 0) {
      const cash = cashNow();
      if (!(cash >= c) || !spendCash(c)) return { ok: false, reason: 'need-cash', cost: c, short: Math.max(0, c - cash) };
    }
    const d = durationSec(id, lvl);
    s.slots[slot].run = { id: id, from: lvl, start: nowSec(), dur: d };
    save();
    notify('start', { id: id, level: lvl + 1, cost: c, durationSec: d, slot: slot });
    return { ok: true, kind: 'start', id: id, level: lvl + 1, cost: c, gems: 0, durationSec: d, slot: slot };
  }

  function skipCost(slotIndex) {
    const s = sync();
    const i = Math.floor(num(slotIndex, -1));
    const r = i >= 0 && s.slots[i] ? s.slots[i].run : null;
    if (!r) return null;
    const remain = r.start + r.dur - nowSec();
    if (remain <= 0) return 0;
    return Math.max(1, Math.ceil(remain / 60) * cfg().skipGemsPerMin);
  }

  // 宝石加速立即完成（原版 na()：双击确认由 UI 负责）
  function skip(slotIndex) {
    const s = sync();
    const i = Math.floor(num(slotIndex, -1));
    const slot = i >= 0 ? s.slots[i] : null;
    const r = slot ? slot.run : null;
    if (!r) return { ok: false, reason: 'no-run' };
    const remain = r.start + r.dur - nowSec();
    if (remain <= 0) {
      const done = tick();
      return done.length ? { ok: true, kind: 'skip', free: true, id: r.id, slot: i, gems: 0, method: 'timer', level: done[0].level } : { ok: false, reason: 'no-run' };
    }
    const g = skipCost(i);
    const gems = gemsNow();
    if (!(gems >= g) || !spendGems(g)) return { ok: false, reason: 'need-gems', need: g, gems: gems };
    r.skipped = true;
    r.dur = Math.max(0, nowSec() - r.start);
    const done = tick();
    return {
      ok: true, kind: 'skip', id: r.id, slot: i, gems: g, method: 'gems',
      level: done.length ? done[0].level : Math.min(maxLv(itemOf(r.id) || {}), Math.max(levelOf(r.id), (r.from | 0) + 1))
    };
  }

  // 视频加速（原版 ra()）：减免 adCutSec；剩余不超过减免量直接完成；每日次数由 platform/ads 的 research_ad 管理
  function adCutSec() { return cfg().adCutSec; }

  function adCut(slotIndex) {
    const s = sync();
    const i = Math.floor(num(slotIndex, -1));
    const r = i >= 0 && s.slots[i] ? s.slots[i].run : null;
    if (!r) return { ok: false, reason: 'no-run' };
    const t = nowSec();
    const remain = r.start + r.dur - t;
    if (remain <= 0) {
      const done = tick();
      return { ok: true, kind: 'skip', id: r.id, slot: i, method: 'timer', secCut: 0, completed: true, level: done.length ? done[0].level : levelOf(r.id) };
    }
    const cut = adCutSec();
    const secCut = Math.round(Math.min(remain, cut));
    const nextLv = function () { return Math.min(maxLv(itemOf(r.id) || {}), Math.max(levelOf(r.id), (r.from | 0) + 1)); };
    if (remain <= cut) {
      r.skipped = 'ad';
      r.dur = Math.max(0, t - r.start);
      const done = tick();
      return { ok: true, kind: 'skip', id: r.id, slot: i, method: 'ad', secCut: secCut, completed: true, level: done.length ? done[0].level : nextLv() };
    }
    r.start -= cut;
    save();
    notify('skip', { slot: i, id: r.id, secCut: cut, method: 'ad', remainingSec: Math.round(remain - cut) });
    return { ok: true, kind: 'skip', id: r.id, slot: i, method: 'ad', secCut: cut, completed: false, remainingSec: Math.round(remain - cut) };
  }

  // 解锁研究槽位（原版 aa()：必须按顺序解锁、宝石足够）
  function unlockSlot(slotIndex) {
    const s = sync();
    const i = Math.floor(num(slotIndex, -1));
    if (!(i >= 0 && i < s.slots.length)) return { ok: false, reason: 'bad-slot' };
    if (s.slots[i].open) return { ok: false, reason: 'open' };
    const first = firstLocked();
    if (first >= 0 && first !== i) return { ok: false, reason: 'first-locked', first: first };
    const g = Math.max(0, Math.floor(num(cfg().slotGems[i], 0)));
    const gems = gemsNow();
    if (!(gems >= g) || !spendGems(g)) return { ok: false, reason: 'need-gems', need: g, gems: gems };
    s.slots[i].open = true;
    save();
    notify('slot', { slot: i, gems: g });
    return { ok: true, kind: 'slot', slot: i, gems: g };
  }

  function runInfo(r) {
    if (!r) return null;
    const t = nowSec();
    const remain = Math.max(0, r.start + r.dur - t);
    const it = itemOf(r.id);
    return {
      id: r.id, from: r.from | 0, level: (r.from | 0) + 1, start: r.start, dur: r.dur,
      remainingSec: Math.round(remain), durationSec: Math.round(r.dur),
      progress: r.dur > 0 ? Math.max(0, Math.min(1, 1 - remain / r.dur)) : 1,
      skipped: r.skipped === 'ad' ? 'ad' : (r.skipped ? 'gems' : null),
      displayName: it ? it.name : r.id
    };
  }

  // 执飞火箭（原版 da()：选一艘已解锁火箭作为全站执飞，写 flags.lab[rocket(_sys)] = { id, seen }）
  function flyRocket(id, seen, key) {
    const s = sync();
    items();
    const rk = typeof id === 'string' ? id : '';
    if (!rk || !rocketMap || !rocketMap[rk]) return { ok: false, reason: 'bad-rocket', id: rk };
    const k = typeof key === 'string' && /^rocket(_[a-z0-9]+)?$/.test(key) ? key : 'rocket';
    const seenN = Math.max(0, Math.floor(num(seen, 0)));
    s[k] = { id: rk, seen: seenN };
    save();
    notify('rocket', { id: rk, key: k, seen: seenN });
    return { ok: true, kind: 'flyRocket', id: rk, key: k, seen: seenN };
  }

  function status() {
    const s = sync();
    const c = cfg();
    const list = items();
    const mods = computeModifiers();
    const rows = [];
    const rocketRows = [];
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      const lv = levelOf(it.id);
      const mxl = maxLv(it);
      const runAt = slotOfRun(it.id);
      const run = runAt >= 0 ? s.slots[runAt].run : null;
      const maxed = lv >= mxl;
      const row = {
        id: it.id, tab: it.tab, name: it.name, stat: it.stat, modifier: it.modifier, dir: it.dir,
        perLevel: it.perLevel, level: lv, maxLevel: mxl, maxed: maxed,
        running: !!run, slot: runAt,
        cost: maxed ? null : cost(it.id),
        durationSec: maxed ? null : durationSec(it.id, lv),
        remainingSec: run ? runInfo(run).remainingSec : 0,
        effectPct: Math.round(effectAt(it.id, lv) * 1000) / 1000,
        nextEffectPct: maxed ? null : Math.round(effectAt(it.id, lv + 1) * 1000) / 1000
      };
      if (it.isRocket) {
        const mkEvery = it.mkEvery > 0 ? it.mkEvery : 0;
        const mkMax = 5; // 原版 MK_MAX = T*(S-1)+1 = 5（等级 0..4 → MK1..MK5）
        row.rocket = it.rocket;
        row.part = it.part;
        row.mkEvery = mkEvery;
        row.mk = mkEvery > 0 ? Math.min(mkMax, 1 + Math.floor(lv / mkEvery)) : 0;
        row.mkMax = mkMax;
        row.costMult = it.costMultFn ? fnNum(it.costMultFn, lv, 1) : null;
        row.gainMult = it.gainMultFn ? fnNum(it.gainMultFn, lv, 1) : null;
        row.best = false;
        rocketRows.push(row);
      } else {
        rows.push(row);
      }
    }
    // 每艘火箭的「最超值」部件（原版 wa()：下一级高度乘数增幅 / max(1, 非首次成本) 最大者）
    const bestBy = {};
    for (let i = 0; i < rocketRows.length; i++) {
      const rr = rocketRows[i];
      if (rr.maxed) continue;
      const it = itemMap[rr.id];
      if (!it) continue;
      const curPct = rr.effectPct || 0;
      const nextPct = rr.nextEffectPct != null ? rr.nextEffectPct : curPct;
      const ratio = it && it.pctFn ? ((100 + nextPct) / Math.max(0.0001, 100 + curPct)) - 1 : (it ? it.perLevel : 0);
      const sc = Math.max(0, ratio) / Math.max(1, rawCost(it, rr.level));
      if (!Object.prototype.hasOwnProperty.call(bestBy, rr.rocket) || sc > bestBy[rr.rocket].sc) bestBy[rr.rocket] = { id: rr.id, sc: sc };
    }
    for (let i = 0; i < rocketRows.length; i++) {
      const rr = rocketRows[i];
      if (Object.prototype.hasOwnProperty.call(bestBy, rr.rocket) && bestBy[rr.rocket].id === rr.id) rr.best = true;
    }
    const slots = [];
    let openN = 0, runN = 0;
    for (let i = 0; i < s.slots.length; i++) {
      const sl = s.slots[i];
      if (sl.open) openN++;
      if (sl.run) runN++;
      slots.push({
        index: i, open: sl.open,
        run: runInfo(sl.run),
        unlockGems: Math.max(0, Math.floor(num(c.slotGems[i], 0))),
        skipGems: sl.run ? skipCost(i) : null
      });
    }
    const cap = priceCap();
    const choice = s.rocket && typeof s.rocket === 'object' && typeof s.rocket.id === 'string'
      ? { id: s.rocket.id, seen: Math.max(0, Math.floor(num(s.rocket.seen, 0))) } : null;
    const tabs = c.tabs.map(function (t) { return { id: String(t.id || ''), label: String(t.label || '') }; });
    if (itemMap && itemMap.reliability && !tabs.some(function (t) { return t.id === 'reliability'; })) {
      tabs.push({ id: 'reliability', label: 'RELIABILITY' });
    }
    return {
      version: SAVE_VERSION,
      maxLevel: c.maxLevel, secCap: c.secCap, priceCapSec: c.priceCapSec,
      skipGemsPerMin: c.skipGemsPerMin, adCutSec: c.adCutSec,
      slotGems: c.slotGems.map(function (x) { return Math.max(0, Math.floor(num(x, 0))); }),
      tabs: tabs,
      items: rows,
      rocketItems: rocketRows,
      rocketIds: Object.keys(rocketMap || {}),
      rocketChoice: choice,
      slots: slots,
      openSlots: openN, runningSlots: runN, totalSlots: s.slots.length,
      firstLocked: firstLocked(),
      fresh: allFresh(),
      modifiers: mods,
      timeMult: timeMult(),
      priceCap: cap === Infinity ? null : cap
    };
  }

  return {
    id: 'research',
    version: SAVE_VERSION,
    placementAd: PLACEMENT_AD,
    normalize: normalize,
    tick: tick,
    start: start,
    cost: cost,
    durationSec: durationSec,
    effectAt: effectAt,
    skipCost: skipCost,
    skip: skip,
    adCutSec: adCutSec,
    adCut: adCut,
    unlockSlot: unlockSlot,
    flyRocket: flyRocket,
    applyModifiers: applyModifiers,
    computeModifiers: computeModifiers,
    status: status,
    levelOf: levelOf,
    slots: function () { return sync().slots; },
    state: function () { return JSON.parse(JSON.stringify(sync())); }
  };
}

module.exports = {
  create: create,
  normalize: normalizeState,
  sigCeil: sigCeil,
  buildItems: buildItems,
  PLACEMENT_AD: PLACEMENT_AD,
  FALLBACK: FALLBACK
};

'use strict';
// D2 玩法 B「星港观景台」（Spaceport Atrium）核心模块——外观收藏与布置；纯展示，不产出也不改变原版收益/升级/卡池/概率。
//
// 构成（全部数据在本模块，UI 只做绘制与命中）：
//   - 槽位 SLOTS（5 个）：bay / sky（设施 facility）、sign（灯牌）、rocket（火箭模型）、badge（徽章）；
//     每个槽位接受一种类型（kind），空槽位由 UI 画占位。
//   - 收藏 ITEMS（13 件，4 种类型 × 3 个主题）：每件属于一个主题 theme（starport 星港 / orbit 轨道 / aurora 极光）。
//     解锁来源：
//       · 免费（cost 0）：默认拥有（观景栈桥 / 轨道灯牌 / 模型火箭）；
//       · 星图点（cost > 0）：通过注入的 spendPoints(n) 原子扣点（星图点存于 meta.orbitCal.points，由 D2-A 星轨校准产出；
//         本模块不直接改 orbitCal，扣点失败时不落库）；
//       · 里程碑（req.launches 原版累计发射次数 / req.solved 星轨校准通关数，只读）：达成即拥有，不领取、不落盘。
//   - 主题称号：集齐同一主题的全部物品 → 自动获得该主题称号（纯展示，派生不落盘）。
//   - 布置：place(slotId, itemId) 把已拥有且类型匹配的物品放入槽位（同一物品只出现在一个槽位）；
//     clear(slotId) 清空槽位；购买新物品时若对应类型有空槽位则自动摆入。
// 存档：el.meta.atrium = { v:1, owned:[星图点购买的物品 id...], placed:{ bay, sky, sign, rocket, badge } }
//   （bundle 的 wu() 白名单透传）；缺失/坏档 → 默认布置（bay=dock, sign=sign-orbit, rocket=rocket-model, sky/badge 为空）；
//   未知物品/未知槽位/类型不匹配/未拥有（含里程碑未达成）一律忽略。
// 广告（可选：每日限定装饰）不在本切片，留待后续 UI 切片按需接入。
// 约束：无 DOM/BOM、无 eval/new Function、无 Math.random（纯确定性）、不格式化金额。

const SAVE_VERSION = 1;
const MAX_OWNED = 40;

// 主题（集齐该主题全部物品 → 获得称号）
const THEMES = [
  { id: 'starport', name: '星港', title: '星港建造师' },
  { id: 'orbit', name: '轨道', title: '轨道设计师' },
  { id: 'aurora', name: '极光', title: '极光收藏家' }
];

// 槽位（kind = 允许的物品类型；顺序即 UI 推荐展示顺序）
const SLOTS = [
  { id: 'bay', kind: 'facility', label: '前景设施' },
  { id: 'sky', kind: 'facility', label: '远景设施' },
  { id: 'sign', kind: 'sign', label: '灯牌' },
  { id: 'rocket', kind: 'rocket', label: '火箭模型' },
  { id: 'badge', kind: 'badge', label: '徽章' }
];

const KIND_NAMES = { facility: '设施', sign: '灯牌', rocket: '火箭模型', badge: '徽章' };

// 收藏目录（cost = 星图点价格，0 = 默认拥有；req = 只读里程碑）
const ITEMS = [
  // 星港主题（5 件）
  { id: 'dock', kind: 'facility', theme: 'starport', name: '观景栈桥', desc: '星港起点的老栈桥，第一眼看星的地方', cost: 0 },
  { id: 'hangar', kind: 'facility', theme: 'starport', name: '半圆机库', desc: '停着一排待发的货运舱', cost: 40 },
  { id: 'sign-dock', kind: 'sign', theme: 'starport', name: '泊位灯牌', desc: '闪烁的泊位编号', cost: 30 },
  { id: 'rocket-cargo', kind: 'rocket', theme: 'starport', name: '重型火箭模型', desc: '按比例缩小的货运火箭', cost: 50 },
  { id: 'badge-starport', kind: 'badge', theme: 'starport', name: '星港徽章', desc: '累计成功发射 10 次解锁', req: { launches: 10 } },
  // 轨道主题（4 件）
  { id: 'observatory', kind: 'facility', theme: 'orbit', name: '圆顶天文台', desc: '夜间向轨道方向转动穹顶', cost: 60 },
  { id: 'sign-orbit', kind: 'sign', theme: 'orbit', name: '轨道灯牌', desc: '标注近地轨道高度', cost: 0 },
  { id: 'rocket-model', kind: 'rocket', theme: 'orbit', name: '模型火箭', desc: '摆在观景台边的入门模型', cost: 0 },
  { id: 'badge-orbit', kind: 'badge', theme: 'orbit', name: '轨道徽章', desc: '星轨校准通关 10 关解锁', req: { solved: 10 } },
  // 极光主题（4 件）
  { id: 'dome-aurora', kind: 'facility', theme: 'aurora', name: '极光观测穹顶', desc: '穹顶玻璃映出极光带', cost: 80 },
  { id: 'sign-aurora', kind: 'sign', theme: 'aurora', name: '极光灯牌', desc: '灯牌随极光变色', cost: 70 },
  { id: 'rocket-aurora', kind: 'rocket', theme: 'aurora', name: '极光涂装火箭', desc: '极光渐变涂装的纪念模型', cost: 90 },
  { id: 'badge-aurora', kind: 'badge', theme: 'aurora', name: '极光徽章', desc: '累计成功发射 100 次解锁', req: { launches: 100 } }
];

// 默认布置（免费物品预置；sky/badge 留空）
const DEFAULT_PLACED = { bay: 'dock', sky: '', sign: 'sign-orbit', rocket: 'rocket-model', badge: '' };

function isNum(v) { return typeof v === 'number' && isFinite(v); }

function itemById(id) {
  for (let i = 0; i < ITEMS.length; i++) if (ITEMS[i].id === id) return ITEMS[i];
  return null;
}

function slotById(id) {
  for (let i = 0; i < SLOTS.length; i++) if (SLOTS[i].id === id) return SLOTS[i];
  return null;
}

function themeById(id) {
  for (let i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return THEMES[i];
  return null;
}

function emptyPlaced() {
  const p = {};
  for (let i = 0; i < SLOTS.length; i++) p[SLOTS[i].id] = '';
  return p;
}

function clampProgress(p) {
  const o = p && typeof p === 'object' ? p : {};
  const launches = Math.floor(+o.launches || 0);
  const solved = Math.floor(+o.solved || 0);
  return {
    launches: launches > 0 ? launches : 0,
    solved: solved > 0 ? solved : 0
  };
}

// 是否拥有：免费 / 里程碑达成 / 已购列表
function owns(item, st, progress) {
  if (!item) return false;
  if (!(item.cost > 0) && !item.req) return true;
  if (item.req) {
    const p = clampProgress(progress);
    if (item.req.launches != null) return p.launches >= (item.req.launches | 0);
    if (item.req.solved != null) return p.solved >= (item.req.solved | 0);
    return false;
  }
  return !!st && Array.isArray(st.owned) && st.owned.indexOf(item.id) >= 0;
}

// 存档归一化：白名单 + 去重 + 槽位/类型校验；旧档/缺失 → 默认布置
function normalize(raw) {
  const r = raw && typeof raw === 'object' ? raw : null;
  const owned = [];
  const seen = {};
  if (r && Array.isArray(r.owned)) {
    for (let i = 0; i < r.owned.length && owned.length < MAX_OWNED; i++) {
      const id = r.owned[i];
      if (typeof id !== 'string' || seen[id]) continue;
      const it = itemById(id);
      if (!it || !(it.cost > 0) || it.req) continue; // 只记录星图点购买的物品（免费/里程碑为派生）
      seen[id] = 1;
      owned.push(id);
    }
  }
  let placed = null;
  if (r && r.placed && typeof r.placed === 'object') {
    placed = emptyPlaced();
    for (let i = 0; i < SLOTS.length; i++) {
      const sl = SLOTS[i];
      const id = r.placed[sl.id];
      if (typeof id !== 'string' || !id) continue;
      const it = itemById(id);
      if (!it || it.kind !== sl.kind) continue;
      // 免费 / 已购 / 里程碑物品都允许在布置里（里程碑的实际拥有在 create 中按当前进度 reconcile）
      if (it.cost > 0 && !it.req && owned.indexOf(it.id) < 0) continue;
      placed[sl.id] = it.id;
    }
  } else {
    placed = emptyPlaced();
    for (let i = 0; i < SLOTS.length; i++) {
      const sl = SLOTS[i];
      const id = DEFAULT_PLACED[sl.id];
      if (!id) continue;
      const it = itemById(id);
      if (it && it.kind === sl.kind) placed[sl.id] = id;
    }
  }
  return { v: SAVE_VERSION, owned: owned, placed: placed };
}

function create(opts) {
  opts = opts || {};
  const getMeta = typeof opts.getMeta === 'function' ? opts.getMeta : function () { return null; };
  const getPoints = typeof opts.getPoints === 'function' ? opts.getPoints : function () { return 0; };
  const spendPoints = typeof opts.spendPoints === 'function' ? opts.spendPoints : null;
  const getProgress = typeof opts.getProgress === 'function' ? opts.getProgress : function () { return { launches: 0, solved: 0 }; };
  const onChange = typeof opts.onChange === 'function' ? opts.onChange : null;

  function readRaw() {
    try {
      const meta = getMeta();
      if (meta && meta.atrium && typeof meta.atrium === 'object') return meta.atrium;
    } catch (e) { /* ignore */ }
    return null;
  }

  let st = normalize(readRaw());

  // 保证 meta.atrium 指向当前状态对象（外部替换 el.meta 时重新挂接）
  function attach() {
    try {
      const meta = getMeta();
      if (meta && meta.atrium !== st) meta.atrium = st;
    } catch (e) { /* ignore */ }
    return st;
  }
  attach();

  function notify(kind, payload) {
    if (!onChange) return;
    try { onChange(kind, payload); } catch (e) { /* ignore */ }
  }

  function progress() {
    let p = null;
    try { p = getProgress(); } catch (e) { p = null; }
    return clampProgress(p);
  }

  function points() {
    let v = 0;
    try { v = +getPoints(); } catch (e) { v = 0; }
    if (!isNum(v) || v < 0) v = 0;
    return Math.floor(v);
  }

  // 把布置校正到当前拥有状态：里程碑未达成 / 已购列表非法 → 移除；同一物品只保留一个槽位
  function reconcile() {
    const p = progress();
    const used = {};
    for (let i = 0; i < SLOTS.length; i++) {
      const sl = SLOTS[i];
      const id = st.placed[sl.id];
      if (!id) continue;
      const it = itemById(id);
      if (!it || it.kind !== sl.kind || !owns(it, st, p) || used[id]) {
        st.placed[sl.id] = '';
        continue;
      }
      used[id] = 1;
    }
    return st;
  }

  function slotOfItem(id) {
    for (let i = 0; i < SLOTS.length; i++) if (st.placed[SLOTS[i].id] === id) return SLOTS[i].id;
    return '';
  }

  function firstEmptySlot(kind) {
    for (let i = 0; i < SLOTS.length; i++) {
      const sl = SLOTS[i];
      if (sl.kind === kind && !st.placed[sl.id]) return sl.id;
    }
    return '';
  }

  function catalog() {
    return ITEMS.map(function (it) {
      return {
        id: it.id, kind: it.kind, kindName: KIND_NAMES[it.kind] || it.kind,
        theme: it.theme, themeName: (themeById(it.theme) || {}).name || it.theme,
        name: it.name, desc: it.desc, cost: it.cost | 0,
        req: it.req ? { launches: it.req.launches != null ? it.req.launches | 0 : null, solved: it.req.solved != null ? it.req.solved | 0 : null } : null
      };
    });
  }

  function status() {
    attach();
    reconcile();
    const p = progress();
    const pts = points();
    const items = [];
    const ownedIds = [];
    const placedById = {};
    for (let i = 0; i < SLOTS.length; i++) placedById[SLOTS[i].id] = st.placed[SLOTS[i].id] || '';
    for (let i = 0; i < ITEMS.length; i++) {
      const it = ITEMS[i];
      const owned = owns(it, st, p);
      const cost = it.cost | 0;
      const item = {
        id: it.id, kind: it.kind, kindName: KIND_NAMES[it.kind] || it.kind,
        theme: it.theme, themeName: (themeById(it.theme) || {}).name || it.theme,
        name: it.name, desc: it.desc, cost: cost,
        req: it.req ? { launches: it.req.launches != null ? it.req.launches | 0 : null, solved: it.req.solved != null ? it.req.solved | 0 : null } : null,
        owned: owned,
        placedSlot: slotOfItem(it.id),
        canBuy: !owned && cost > 0 && !it.req,
        affordable: pts >= cost,
        needPoints: (!owned && cost > 0 && !it.req && pts < cost) ? (cost - pts) : 0
      };
      items.push(item);
      if (owned) ownedIds.push(it.id);
    }
    const themes = [];
    const titles = [];
    let ownedCount = 0;
    for (let i = 0; i < items.length; i++) if (items[i].owned) ownedCount++;
    for (let i = 0; i < THEMES.length; i++) {
      const th = THEMES[i];
      let total = 0, own = 0;
      const list = [];
      for (let j = 0; j < items.length; j++) {
        if (items[j].theme !== th.id) continue;
        total++;
        if (items[j].owned) own++;
        list.push(items[j].id);
      }
      const complete = total > 0 && own === total;
      themes.push({ id: th.id, name: th.name, title: th.title, total: total, owned: own, complete: complete, items: list });
      if (complete) titles.push(th.title);
    }
    const slots = SLOTS.map(function (sl) {
      return { id: sl.id, kind: sl.kind, kindName: KIND_NAMES[sl.kind] || sl.kind, label: sl.label, itemId: st.placed[sl.id] || '' };
    });
    let placedCount = 0;
    for (let i = 0; i < slots.length; i++) if (slots[i].itemId) placedCount++;
    return {
      v: SAVE_VERSION,
      points: pts,
      progress: p,
      owned: ownedIds,
      purchased: st.owned.slice(),
      placed: placedById,
      slots: slots,
      items: items,
      themes: themes,
      titles: titles,
      title: titles.length ? titles[titles.length - 1] : '',
      totalItems: ITEMS.length,
      ownedCount: ownedCount,
      placedCount: placedCount
    };
  }

  // 购买：先通过注入的 spendPoints 扣星图点，成功后才写入 owned（不足/异常不改任何状态）
  function buy(id) {
    attach();
    reconcile();
    const it = itemById(id);
    if (!it) return { ok: false, reason: 'no_item' };
    const p = progress();
    if (owns(it, st, p)) return { ok: false, reason: 'owned', points: points() };
    if (it.req) return { ok: false, reason: 'milestone', points: points() };
    const cost = it.cost | 0;
    if (!(cost > 0)) return { ok: false, reason: 'free', points: points() };
    if (!spendPoints) return { ok: false, reason: 'no_wallet', points: points() };
    if (points() < cost) return { ok: false, reason: 'points', need: cost, short: cost - points(), points: points() };
    let r = null;
    try { r = spendPoints(cost); } catch (e) { r = null; }
    if (!r || !r.ok) {
      return { ok: false, reason: (r && r.reason) || 'points', need: cost, short: Math.max(0, cost - points()), points: points() };
    }
    if (st.owned.indexOf(it.id) < 0) st.owned.push(it.id);
    const slot = firstEmptySlot(it.kind);
    if (slot) st.placed[slot] = it.id;
    notify('buy', { id: it.id, cost: cost, points: isNum(+r.points) ? Math.floor(+r.points) : points(), slot: slot || null });
    return { ok: true, id: it.id, cost: cost, points: isNum(+r.points) ? Math.floor(+r.points) : points(), slot: slot || null };
  }

  // 布置：已拥有 + 槽位存在 + 类型匹配；同一物品只保留一个槽位
  function place(slotId, itemId) {
    attach();
    reconcile();
    const sl = slotById(slotId);
    if (!sl) return { ok: false, reason: 'no_slot' };
    const it = itemById(itemId);
    if (!it) return { ok: false, reason: 'no_item' };
    if (it.kind !== sl.kind) return { ok: false, reason: 'kind' };
    if (!owns(it, st, progress())) return { ok: false, reason: 'locked' };
    for (let i = 0; i < SLOTS.length; i++) {
      if (st.placed[SLOTS[i].id] === it.id) st.placed[SLOTS[i].id] = '';
    }
    st.placed[sl.id] = it.id;
    notify('place', { slotId: sl.id, itemId: it.id });
    return { ok: true, slotId: sl.id, itemId: it.id };
  }

  // 清空槽位
  function clear(slotId) {
    attach();
    reconcile();
    const sl = slotById(slotId);
    if (!sl) return { ok: false, reason: 'no_slot' };
    if (!st.placed[sl.id]) return { ok: false, reason: 'empty' };
    const prev = st.placed[sl.id];
    st.placed[sl.id] = '';
    notify('clear', { slotId: sl.id, itemId: prev });
    return { ok: true, slotId: sl.id, itemId: prev };
  }

  // 诊断/测试：当前持久化状态副本
  function state() {
    attach();
    return { v: st.v, owned: st.owned.slice(), placed: JSON.parse(JSON.stringify(st.placed)) };
  }

  return {
    status: status,
    state: state,
    catalog: catalog,
    buy: buy,
    place: place,
    clear: clear
  };
}

module.exports = {
  SAVE_VERSION: SAVE_VERSION,
  THEMES: THEMES,
  SLOTS: SLOTS,
  ITEMS: ITEMS,
  KIND_NAMES: KIND_NAMES,
  DEFAULT_PLACED: DEFAULT_PLACED,
  itemById: itemById,
  slotById: slotById,
  owns: owns,
  normalize: normalize,
  create: create
};

'use strict';
// D15 功能解锁纯判定（零 DOM/BOM；只读输入，不写状态、不震动、不弹窗）
// 规则对齐原版 aO / navUnlockAt / cardsUnlockAt：货舱（extra）→ 商店（建造中即开）/科研/星图/订单；着陆场（food）→ 船员抽卡。
const DEFAULTS = require('../../config/feature-flags.js');
const i18n = require('../stage/ui-i18n.js');

const KEYS = ['shop', 'lab', 'map', 'orders', 'crew'];
const FALLBACK_ORDER = ['extra', 'food'];

function normFlags(override) {
  // 允许只覆盖部分字段：未给出的键回落到 feature-flags.js 默认值
  const o = override && typeof override === 'object' ? override : {};
  const has = function (k) { return Object.prototype.hasOwnProperty.call(o, k) && o[k] !== undefined; };
  const n = Math.floor(+(has('welcomePacksOnCrewUnlock') ? o.welcomePacksOnCrewUnlock : DEFAULTS.welcomePacksOnCrewUnlock));
  return {
    unlockAllFeatures: has('unlockAllFeatures') ? o.unlockAllFeatures === true : DEFAULTS.unlockAllFeatures === true,
    unlockOrdersWithCargo: has('unlockOrdersWithCargo') ? o.unlockOrdersWithCargo !== false : DEFAULTS.unlockOrdersWithCargo !== false,
    welcomePacksOnCrewUnlock: n > 0 ? n : 0
  };
}

function simStage(sim, id) {
  try { return !!(sim && typeof sim.stageBuilt === 'function' && sim.stageBuilt(id)); } catch (e) { return false; }
}

function simExpand(sim) {
  let ex = sim && sim.state && sim.state.expand;
  if (!ex) ex = sim && sim.expand;
  return ex && typeof ex === 'object' ? ex : null;
}

function simOrder(sim) {
  let o = null;
  try {
    if (sim && typeof sim.buildOrder === 'function') o = sim.buildOrder();
    else if (sim && Array.isArray(sim.buildOrder)) o = sim.buildOrder;
  } catch (e) { o = null; }
  return Array.isArray(o) && o.length ? o : FALLBACK_ORDER;
}

function stateExpandAt(expand, order) {
  if (!expand || !expand.run) return false;
  const lv = expand.lv | 0;
  return lv >= 0 && lv === order.indexOf('extra');
}

// 输入：{ flags?, tier?, sim? }；sim: { stageBuilt(id), state.expand|expand, buildOrder() }
// 输出：{ shop/lab/map/orders/crew: { unlocked, reasonText } }，reasonText 锁定态为中文提示，解锁态为空串
function evaluate(opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const flags = normFlags(o.flags);
  const tier = o.tier == null ? 1 : (o.tier | 0);
  const sim = o.sim || {};
  const L = i18n.NAV_LOCK;
  const free = function () { return { unlocked: true, reasonText: '' }; };

  const raw = { shop: true, lab: true, map: true, orders: true, crew: true };
  if (!(flags.unlockAllFeatures || tier > 1)) {
    const cargo = simStage(sim, 'extra');
    const food = simStage(sim, 'food');
    raw.shop = cargo || stateExpandAt(simExpand(sim), simOrder(sim));
    raw.lab = cargo;
    raw.map = cargo;
    raw.orders = flags.unlockOrdersWithCargo ? cargo : true;
    raw.crew = food;
  }
  const out = { mode: (flags.unlockAllFeatures || tier > 1) ? 'all' : 'progress' };
  for (let i = 0; i < KEYS.length; i++) {
    const k = KEYS[i];
    const ok = raw[k] === true;
    out[k] = ok ? free() : { unlocked: false, reasonText: (k === 'shop' ? L.SHOP_START : (k === 'crew' ? L.CREW : L.CARGO)) };
  }
  return out;
}

// 状态边沿：返回由 locked → unlocked 的入口 key 列表（顺序固定）
function newlyUnlocked(prev, next) {
  const keys = [];
  for (let i = 0; i < KEYS.length; i++) {
    const k = KEYS[i];
    const was = !!(prev && prev[k] && prev[k].unlocked === true);
    const now = !!(next && next[k] && next[k].unlocked === true);
    if (!was && now) keys.push(k);
  }
  return keys;
}

// 解锁 toast 文案：crew 传入本次实际赠送的欢迎包数量
function toastText(key, granted) {
  const L = i18n.NAV_LOCK;
  if (key === 'shop') return L.TOAST_SHOP;
  if (key === 'lab') return L.TOAST_LAB;
  if (key === 'map') return L.TOAST_MAP;
  if (key === 'orders') return L.TOAST_ORDERS;
  if (key === 'crew') return L.TOAST_CREW(granted | 0);
  return '';
}

module.exports = {
  KEYS: KEYS,
  FALLBACK_ORDER: FALLBACK_ORDER,
  normFlags: normFlags,
  evaluate: evaluate,
  newlyUnlocked: newlyUnlocked,
  toastText: toastText
};

'use strict';
// D4 回收场扩展（Recovery Site）核心模块——回收场维修 / 发射暂停 / 回收场解锁与切换 / 存档归一化。
//
// 接入方式：
//   - bundle（src/rocket/sim.js）在助推器回收结算分支命中「已建着陆场且未命中（miss）」时调用
//     OH.recMiss(n, e, a, t) → 本模块 onMiss()：进入维修状态（repairUntil = now + repairMs）；
//   - bundle 在自动发射「开始上架（rollout）」处检查 OH.recPaused()：维修期间返回 true → 暂停发起新一枚发射；
//     已在空中的发射/助推器按原逻辑完成（不改原 catchP / foodPay 公式与随机流）。
//   - 未提供 OH.recMiss / OH.recPaused（如数值基线 bundle 环境）时恒为原版行为，数值与存档 JSON 不变。
//   - 只读原 sim.state.cash 做回收场解锁扣费（与 D3 研发购买同一模式），不新增货币、不接内购。
//
// 默认数值（D0 数值评审可调，集中在下方常量与 SITES）：
//   - 维修时长 10 秒（只消耗时间，不扣现金/资源）；维修期间暂停发起新发射，不弹全屏遮罩；
//   - 维修计时用原版时钟（OC.clock.now() 毫秒）：切后台/离线期间继续计时，回来已到期即正常；
//   - 首版回收场 2 个：海上回收船（默认，免费）/ 沙漠回收场（现金 30,000 解锁）；
//     各回收场核心 catchP / foodPay 与原版回收公式完全一致，默认只改变外观与环境动效（纯收集）。
//
// 存档：el.meta.recovery = { v:1, site:'sea'|'desert', unlocked:['desert'...], repairUntil:<ms 时间戳|0> }
//   （bundle wu() 白名单透传）；缺失/坏档 → 默认海上回收船、无解锁、无维修。
// 约束：无 DOM/BOM、无 eval/new Function、无 Math.random、不格式化金额。

const SAVE_VERSION = 1;
const REPAIR_MS = 10000; // 默认维修时长（毫秒；D0 可调）
const DEFAULT_SITE = 'sea';
const MAX_UNLOCKED = 8;

// 回收场目录（cost = 解锁消耗现金，0 = 默认拥有；首版默认只改外观，不改回收公式/维修时长）
const SITES = [
  { id: 'sea', name: '海上回收船', desc: '回收船随海水起伏，默认回收场', cost: 0 },
  { id: 'desert', name: '沙漠回收场', desc: '陆上回收平台，沙尘与热浪', cost: 30000 }
];

function isNum(v) { return typeof v === 'number' && isFinite(v); }

function siteById(id) {
  for (let i = 0; i < SITES.length; i++) if (SITES[i].id === id) return SITES[i];
  return null;
}

function costOf(site) {
  if (!site) return 0;
  const c = +site.cost;
  return isNum(c) && c > 0 ? Math.floor(c) : 0;
}

// 存档归一化：白名单回收场 / 去重 / 截断；site 必须是已解锁站点，否则回退默认海上回收船
function normalize(raw) {
  const r = raw && typeof raw === 'object' ? raw : null;
  const unlocked = [];
  const seen = {};
  if (r && Array.isArray(r.unlocked)) {
    for (let i = 0; i < r.unlocked.length && unlocked.length < MAX_UNLOCKED; i++) {
      const id = r.unlocked[i];
      if (typeof id !== 'string' || seen[id] || id === DEFAULT_SITE) continue;
      const s = siteById(id);
      if (!s || costOf(s) <= 0) continue; // 只记录需要解锁的站点（默认站点恒可用，不落盘）
      seen[id] = 1;
      unlocked.push(id);
    }
  }
  let site = DEFAULT_SITE;
  if (r && typeof r.site === 'string' && siteById(r.site)) {
    if (r.site === DEFAULT_SITE || unlocked.indexOf(r.site) >= 0) site = r.site;
  }
  let repairUntil = 0;
  if (r && isNum(+r.repairUntil) && +r.repairUntil > 0) repairUntil = Math.floor(+r.repairUntil);
  return { v: SAVE_VERSION, site: site, unlocked: unlocked, repairUntil: repairUntil };
}

function create(opts) {
  opts = opts || {};
  const getMeta = typeof opts.getMeta === 'function' ? opts.getMeta : function () { return null; };
  const getState = typeof opts.getState === 'function' ? opts.getState : function () { return null; };
  const nowFn = typeof opts.now === 'function' ? opts.now : function () { return Date.now(); };
  const onChange = typeof opts.onChange === 'function' ? opts.onChange : null;

  let enabled = opts.enabled !== false;
  let repairMs = isNum(+opts.repairMs) && +opts.repairMs > 0 ? Math.floor(+opts.repairMs) : REPAIR_MS;
  let lastMiss = null;
  let repairs = 0;

  function readRaw() {
    try {
      const meta = getMeta();
      if (meta && meta.recovery && typeof meta.recovery === 'object') return meta.recovery;
    } catch (e) { /* ignore */ }
    return null;
  }

  let st = normalize(readRaw());

  // 保证 meta.recovery 指向当前状态对象（外部替换 el.meta 时重新挂接）
  function attach() {
    try {
      const meta = getMeta();
      if (meta && meta.recovery !== st) meta.recovery = st;
    } catch (e) { /* ignore */ }
    return st;
  }
  attach();

  function notify(kind, payload) {
    if (!onChange) return;
    try { onChange(kind, payload); } catch (e) { /* ignore */ }
  }

  function now() {
    let v = 0;
    try { v = +nowFn(); } catch (e) { v = 0; }
    return isNum(v) ? v : 0;
  }

  function cash() {
    let v = 0;
    try {
      const state = getState();
      v = state ? (+state.cash || 0) : 0;
    } catch (e) { v = 0; }
    return isNum(v) ? v : 0;
  }

  function isUnlocked(id) {
    if (id === DEFAULT_SITE) return true;
    const s = siteById(id);
    if (!s) return false;
    return st.unlocked.indexOf(id) >= 0;
  }

  function remainingMs() {
    const until = +st.repairUntil || 0;
    const t = now();
    if (!(until > t)) return 0;
    return Math.ceil(until - t);
  }

  function paused() { return remainingMs() > 0; }

  // 助推器回收失败触发维修（bundle 在 miss 分支调用；booster = { built, hit, ... }）
  //   未建着陆场（built=false）/ 未命中判定的非 miss 不计；维修中再次 miss 不延长（避免连锁延长）。
  function onMiss(simState, booster) {
    if (!enabled) return { ok: false, reason: 'disabled' };
    if (!booster || booster.hit) return { ok: false, reason: 'hit' };
    if (!booster.built) return { ok: false, reason: 'no_site' };
    attach();
    const rem = remainingMs();
    if (rem > 0) return { ok: false, reason: 'busy', repairUntil: +st.repairUntil || 0, remainingMs: rem };
    const t = now();
    st.repairUntil = t + repairMs;
    repairs++;
    lastMiss = { at: t, until: st.repairUntil, repairMs: repairMs };
    notify('repair', { at: lastMiss.at, until: lastMiss.until, repairMs: lastMiss.repairMs });
    return { ok: true, repairUntil: st.repairUntil, repairMs: repairMs };
  }

  // 解锁回收场：消耗现金（原 sim.state.cash），不足/已拥有/未知站点不改任何状态
  function unlock(id) {
    attach();
    const site = siteById(id);
    if (!site) return { ok: false, reason: 'no_site' };
    if (isUnlocked(id)) return { ok: false, reason: 'owned' };
    const cost = costOf(site);
    const c = cash();
    if (!(c >= cost)) return { ok: false, reason: 'insufficient', cost: cost, cash: c, needCash: Math.max(0, cost - c) };
    const state = getState();
    if (state) state.cash = c - cost;
    st.unlocked.push(id);
    notify('unlock', { id: id, cost: cost, cash: c - cost });
    return { ok: true, id: id, cost: cost, cash: c - cost };
  }

  // 切换当前回收场（必须已解锁；纯外观，不打断进行中的维修计时）
  function use(id) {
    attach();
    const site = siteById(id);
    if (!site) return { ok: false, reason: 'no_site' };
    if (!isUnlocked(id)) return { ok: false, reason: 'locked', id: id };
    if (st.site === id) return { ok: false, reason: 'current', site: id };
    const prev = st.site;
    st.site = id;
    notify('site', { id: id, prev: prev });
    return { ok: true, id: id, prev: prev };
  }

  function status() {
    attach();
    const rem = remainingMs();
    const active = rem > 0;
    const c = cash();
    const sites = SITES.map(function (s) {
      const un = s.id === DEFAULT_SITE || st.unlocked.indexOf(s.id) >= 0;
      const cost = costOf(s);
      return {
        id: s.id, name: s.name, desc: s.desc, cost: cost,
        unlocked: un, active: st.site === s.id,
        canUnlock: !un && cost > 0 && c >= cost,
        needCash: (!un && cost > 0 && c < cost) ? (cost - c) : 0
      };
    });
    const cur = siteById(st.site) || SITES[0];
    return {
      v: SAVE_VERSION,
      enabled: enabled,
      site: cur.id,
      siteName: cur.name,
      sites: sites,
      unlocked: st.unlocked.slice(),
      paused: active,
      repair: {
        active: active,
        remainingMs: rem,
        remainingSec: rem > 0 ? Math.ceil(rem / 1000) : 0,
        repairMs: repairMs,
        repairUntil: +st.repairUntil || 0
      },
      lastMiss: lastMiss ? { at: lastMiss.at, until: lastMiss.until, repairMs: lastMiss.repairMs } : null,
      counts: { repairs: repairs },
      cash: c
    };
  }

  // 诊断/测试：当前持久化状态副本
  function state() {
    attach();
    return { v: st.v, site: st.site, unlocked: st.unlocked.slice(), repairUntil: +st.repairUntil || 0 };
  }

  return {
    status: status,
    snapshot: status,
    state: state,
    onMiss: onMiss,
    unlock: unlock,
    use: use,
    paused: paused,
    remainingMs: remainingMs,
    remainingSec: function () { const r = remainingMs(); return r > 0 ? Math.ceil(r / 1000) : 0; },
    isUnlocked: isUnlocked,
    // 测试/运维接缝
    setEnabled: function (v) { enabled = v !== false; },
    isEnabled: function () { return enabled; },
    setRepairMs: function (n) { repairMs = isNum(+n) && +n > 0 ? Math.floor(+n) : REPAIR_MS; return repairMs; }
  };
}

module.exports = {
  SAVE_VERSION: SAVE_VERSION,
  REPAIR_MS: REPAIR_MS,
  DEFAULT_SITE: DEFAULT_SITE,
  SITES: SITES,
  siteById: siteById,
  normalize: normalize,
  create: create
};

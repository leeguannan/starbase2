'use strict';
// D9 星图与航程里程碑引擎（原版 src/rocket/height.js 的纯逻辑部分；不含 DOM/横幅/按钮）。
//
// 语义对齐原版：
//   - 里程碑表完全取自运行时 cO：太阳系 cO.milestones（config.js 静态 37 项 + systems.js 追加 8 项 = 45 项）；
//     其它星系 cO.sys[sys].milestones（proxima 30 / alpha 29）。本模块不存第二份 km/gems/inc 数据。
//   - 存档 el.meta.alt = { v:3, rec, n, at:[达成时间戳…], sx:{ proxima:{rec,n,at}, alpha:{rec,n,at} } }；
//     坏档（非对象 / 字段类型错误 / 越界 n / at 长度不符 / 旧版本）归一化；v<3 且 n>0 的旧档按原版 LEGACY_IDS 迁移。
//   - 达成条件：单次飞行高度 km >= 该里程碑 km → 依次跨越（可一次跨多项）；rec = 历史最高单次飞行高度；
//     at[i] = 第 i 项首次达成的毫秒时间戳；每项发一次 gems（原版 api.addGems 优先，否则直接记入 el.meta.gems）。
//   - 收益倍率：incomeX() = 1 + Σ 已达成里程碑的 inc（缺省用 cO.incomePer）；bundle 的 Nu() 乘上它，未达成严格 ×1。
//   - 可抵达阈值 readyKm：下一里程碑的 km 按 0.9 次幂回推（prev>0: prev×(km/prev)^0.9；否则 km×0.9），无下一项为 Infinity。
//   - 解锁链：rocketTech.unlocked(r.at) 等经 OCG.alt.reachedId(id) / planet(name) 读取本模块状态。
//
// 约束：无 DOM/BOM、无 Math.random、无小数位填充 API、无金额符号；里程格式化只用整数与字符串拼接。

var SAVE_VERSION = 3;
var ETA = 0.9;
// 原版 height.js 旧档迁移表（v<3 的存档只存里程碑 id 序列，按 id 还原 km 后重算 n）
var LEGACY_IDS = ['strato', 'meso', 'noct', 'karman', 'thermo', 'aurora', 'leo', 'lane', 'station', 'polar', 'debris', 'upper', 'meo', 'inner', 'slot', 'outer', 'half', 'nav', 'himeo', 'geo', 'grave', 'magneto', 'high', 'deepeo', 'halfway', 'cislunar', 'transfer', 'lsphere', 'moon', 'l2', 'mars'];
var LEGACY_AT = { l2: 1500000, mars: 55000000 };

function isNum(v) { return typeof v === 'number' && isFinite(v); }
function isObj(v) { return !!v && typeof v === 'object'; }
function posInt(v, d) { var n = Math.floor(+v); return isNum(n) && n >= 0 ? n : d; }
function incOf(m, per) { if (m && isNum(+m.inc) && +m.inc > 0) return +m.inc; return isNum(+per) && +per > 0 ? +per : 0; }

function cloneAt(src, len) {
  var out = [];
  for (var i = 0; i < len; i++) {
    var v = src && i < src.length ? +src[i] : 0;
    out.push(isNum(v) && v > 0 ? v : 0);
  }
  return out;
}

// 单星系档位归一化：list 为该星系里程碑数组；raw 为 {rec,n,at}；allowLegacy 仅太阳系旧档迁移使用
function normZone(raw, list, allowLegacy, per) {
  var L = Array.isArray(list) ? list : [];
  var src = isObj(raw) ? raw : {};
  var n = posInt(src.n, 0);
  var at = Array.isArray(src.at) ? src.at.slice() : [];
  var rec = isNum(+src.rec) && +src.rec > 0 ? +src.rec : 0;
  var v = isNum(+src.v) ? +src.v : 0;
  if (allowLegacy && v < 3 && n > 0) {
    var m = Math.min(n, LEGACY_IDS.length);
    var byId = {};
    for (var k = 0; k < m; k++) byId[LEGACY_IDS[k]] = isNum(+at[k]) && +at[k] > 0 ? +at[k] : 0;
    var lastId = LEGACY_IDS[m - 1];
    var found = null;
    for (var j = 0; j < L.length; j++) { if (L[j].id === lastId) { found = L[j]; break; } }
    var km = found ? +found.km : (LEGACY_AT[lastId] || 0);
    n = 0;
    while (n < L.length && +L[n].km <= km) n++;
    at = [];
    for (var q = 0; q < n; q++) at.push(byId[L[q].id] || 0);
  }
  if (n > L.length) n = L.length;
  if (!(rec > 0)) rec = n > 0 ? (+L[n - 1].km || 0) : 0;
  var outAt = cloneAt(at, L.length);
  return { rec: rec, n: n, at: outAt };
}

// 完整 meta.alt 归一化：raw 任意值 → 合法 v3 状态（新对象）
function normalize(raw, cfg) {
  var c = isObj(cfg) ? cfg : {};
  var sol = Array.isArray(c.milestones) ? c.milestones : [];
  var src = isObj(raw) ? raw : {};
  var v = isNum(+src.v) ? +src.v : 0;
  var z = normZone({ rec: src.rec, n: src.n, at: src.at, v: v }, sol, true, +c.incomePer);
  var sxIn = isObj(src.sx) ? src.sx : {};
  var sx = {};
  var systems = isObj(c.sys) ? Object.keys(c.sys) : [];
  for (var i = 0; i < systems.length; i++) {
    var name = systems[i];
    var ls = c.sys[name] && Array.isArray(c.sys[name].milestones) ? c.sys[name].milestones : [];
    var zz = normZone(sxIn[name], ls, false, +c.incomePer);
    sx[name] = { rec: zz.rec, n: zz.n, at: zz.at };
  }
  var st = { v: SAVE_VERSION, rec: z.rec, n: z.n, at: z.at, sx: sx };
  try { Object.defineProperty(st, '_ok', { value: true, enumerable: false, writable: true, configurable: true }); } catch (e) { /* 冻结环境：无标记时每次读取重新归一化 */ }
  return st;
}

// 深拷贝（去掉不可枚举标记后重新挂上）
function cloneState(st) {
  var out = { v: SAVE_VERSION, rec: st.rec, n: st.n, at: st.at.slice(), sx: {} };
  var keys = Object.keys(st.sx || {});
  for (var i = 0; i < keys.length; i++) {
    var z = st.sx[keys[i]];
    out.sx[keys[i]] = { rec: z.rec, n: z.n, at: z.at.slice() };
  }
  try { Object.defineProperty(out, '_ok', { value: true, enumerable: false, writable: true, configurable: true }); } catch (e2) { /* ignore */ }
  return out;
}

// ---- 里程格式化（原版 f(t) / z(t) 口径；纯整数拆分与字符串拼接）----
// 原版 T(t) 保留一位小数（截断）：等价于把 floor(t*10) 拆成整数位和小数位
function oneDecimal(t) {
  var n = Math.floor(t * 10);
  if (!(n > 0)) return '0.0';
  var whole = Math.floor(n / 10);
  var d = n - whole * 10;
  return whole + '.' + d;
}
function formatKm(t) {
  var x = +t;
  if (!(x > 0)) return '0 KM';
  if (!isFinite(x)) return '-- KM';
  if (x < 1e3) return Math.floor(x) + ' KM';
  if (x < 1e6) return (x < 1e4 ? oneDecimal(x / 1e3) : String(Math.floor(x / 1e3))) + 'K KM';
  if (x < 1e9) return (x < 1e7 ? oneDecimal(x / 1e6) : String(Math.floor(x / 1e6))) + 'M KM';
  return oneDecimal(x / 1e9) + 'B KM';
}
function groupThousands(intStr) {
  var s = String(intStr);
  var out = '';
  var c = 0;
  for (var i = s.length - 1; i >= 0; i--) {
    out = s.charAt(i) + out;
    c++;
    if (c % 3 === 0 && i > 0) out = ',' + out;
  }
  return out;
}
function formatKmFull(t) {
  var x = +t;
  if (!(x > 0)) return '0 KM';
  if (!isFinite(x)) return '-- KM';
  return groupThousands(Math.round(x)) + ' KM';
}

function create(opts) {
  var o = isObj(opts) ? opts : {};
  var getMeta = typeof o.getMeta === 'function' ? o.getMeta : function () { return null; };
  var getConfig = typeof o.getConfig === 'function' ? o.getConfig : function () { return null; };
  var getNowKm = typeof o.getNow === 'function' ? o.getNow : function () { return 0; };
  var nowMs = typeof o.now === 'function' ? o.now : function () { return Date.now(); };
  var addGems = typeof o.addGems === 'function' ? o.addGems : null;
  var emitFn = typeof o.emit === 'function' ? o.emit : null;
  var lastSubmit = null;

  function cfg() { var c = getConfig(); return isObj(c) ? c : {}; }
  function solList() { var c = cfg(); return Array.isArray(c.milestones) ? c.milestones : []; }
  function sysNames() { var c = cfg(); return isObj(c.sys) ? Object.keys(c.sys) : []; }
  function listOf(sys) {
    if (!sys || sys === 'sol') return solList();
    var c = cfg();
    var s = c.sys && c.sys[sys];
    return s && Array.isArray(s.milestones) ? s.milestones : [];
  }
  function incomePer() { var c = cfg(); return isNum(+c.incomePer) ? +c.incomePer : 0; }

  // 取 meta.alt（必要时归一化写回）
  function q() {
    var m = getMeta();
    if (!isObj(m)) return { v: SAVE_VERSION, rec: 0, n: 0, at: [], sx: {} };
    var a = m.alt;
    if (!isObj(a) || a.v !== SAVE_VERSION || !a._ok || !Array.isArray(a.at) || !isObj(a.sx)) {
      a = normalize(a, cfg());
      m.alt = a;
    }
    return a;
  }
  // 星系子档（proxima / alpha）；太阳系返回顶层
  function zone(sys) {
    var e = q();
    if (!sys || sys === 'sol') return e;
    var c = cfg();
    if (!(c.sys && c.sys[sys])) return e;
    if (!isObj(e.sx[sys])) {
      var ls = listOf(sys);
      e.sx[sys] = normZone(null, ls, false, incomePer());
    }
    return e.sx[sys];
  }
  function list() { return solList(); }
  function add(listArr, count) {
    var per = incomePer();
    var sum = 0;
    var lim = Math.min(count | 0, listArr.length);
    for (var i = 0; i < lim; i++) sum += incOf(listArr[i], per);
    return sum;
  }
  function nOf(sys) { return zone(sys).n; }
  function rec() { return q().rec; }
  function now() { var v = +getNowKm(); return isNum(v) && v > 0 ? v : 0; }
  function next() { var e = q(); var l = solList(); return l[e.n] || null; }
  function threshold(l, idx) {
    var e = l[idx];
    if (!e) return Infinity;
    var prev = idx > 0 ? +l[idx - 1].km : 0;
    var km = +e.km;
    return prev > 0 ? prev * Math.pow(km / prev, ETA) : km * ETA;
  }
  function readyKm() { var e = q(); return threshold(solList(), e.n); }
  function ready() { var e = q(); var l = solList(); return !!l[e.n] && now() >= threshold(l, e.n); }
  function incomeX() {
    var e = q();
    var sum = add(solList(), e.n);
    var names = sysNames();
    for (var i = 0; i < names.length; i++) sum += add(listOf(names[i]), nOf(names[i]));
    var x = 1 + sum;
    return Math.round(x * 1e6) / 1e6;
  }
  function sys() { return 'sol'; }
  function state() { return cloneState(q()); }
  function find(id) {
    var k = String(id == null ? '' : id);
    var l = solList();
    for (var i = 0; i < l.length; i++) if (l[i].id === k) return { m: l[i], sys: 'sol', i: i };
    var names = sysNames();
    for (var s = 0; s < names.length; s++) {
      var ls = listOf(names[s]);
      for (var j = 0; j < ls.length; j++) if (ls[j].id === k) return { m: ls[j], sys: names[s], i: j };
    }
    return null;
  }
  function reachedId(id) { var f = find(id); return !!f && nOf(f.sys) > f.i; }
  function reachedIn(s, i) { return nOf(s) > (i | 0); }
  function planet(name) {
    var nm = String(name == null ? '' : name);
    var all = ['sol'].concat(sysNames());
    for (var i = 0; i < all.length; i++) {
      var ls = listOf(all[i]);
      for (var j = 0; j < ls.length; j++) {
        if (ls[j].planet === nm) return nOf(all[i]) > j;
      }
    }
    return false;
  }
  function reached(i) { return q().n > (i | 0); }
  // 下一里程碑距记录高度还差多少 KM（向上取整；无下一项返回 0）
  function remainKm() {
    var e = q();
    var l = solList();
    if (!l[e.n]) return 0;
    var gap = threshold(l, e.n) - e.rec;
    return gap > 0 ? Math.ceil(gap) : 0;
  }
  function refresh() { return { rec: rec(), n: q().n, incomeX: incomeX(), next: next(), readyKm: readyKm() }; }

  // 提交一次飞行高度：更新 rec、依次跨越里程碑、发宝石、emit("altitude")、onChange。返回新达成的里程碑索引数组。
  function submit(km) {
    var t = +km;
    if (!isNum(t) || t <= 0) t = 0;
    var e = q();
    var before = { rec: e.rec, n: e.n, incomeX: 0 };
    before.incomeX = incomeX();
    var gained = [];
    if (t > e.rec) e.rec = t;
    var l = solList();
    var meta = getMeta();
    var gems = 0;
    var ms = nowMs();
    while (e.n < l.length && t >= +l[e.n].km) {
      var idx = e.n;
      var m = l[idx];
      e.n++;
      e.at[idx] = ms;
      gained.push(idx);
      var g = Math.floor(+m.gems);
      if (isNum(g) && g > 0) {
        gems += g;
        if (addGems) { try { addGems(g, 'altitude_' + m.id); } catch (err) { /* 发奖失败不阻断里程碑推进 */ } }
        else if (isObj(meta)) meta.gems = Math.max(0, Math.floor(+meta.gems || 0)) + g;
      }
      if (emitFn) { try { emitFn('altitude', { milestone: m.id, km: Math.round(t) }); } catch (err2) { /* 事件监听异常不影响状态 */ } }
    }
    lastSubmit = { km: t, gained: gained.slice(), gems: gems, rec: e.rec, n: e.n, incomeX: incomeX(), at: ms };
    if (gained.length || t > before.rec) {
      if (typeof o.onChange === 'function') { try { o.onChange('submit', lastSubmit); } catch (err3) { /* 宿主回调异常不破坏引擎状态 */ } }
    }
    return gained;
  }

  // 每帧可选调用：仅记录 ready 状态翻转并通知，不写档
  var lastReady = false;
  function tick() {
    var r = ready();
    if (r !== lastReady) {
      lastReady = r;
      if (typeof o.onChange === 'function') { try { o.onChange('ready', { ready: r, readyKm: readyKm(), now: now() }); } catch (err) { /* ignore */ } }
    }
    return r;
  }
  function flush() { return false; }

  function status() {
    var e = q();
    var nx = next();
    return {
      rec: e.rec,
      n: e.n,
      total: solList().length,
      incomeX: incomeX(),
      next: nx ? { id: nx.id, name: nx.name, km: nx.km, inc: nx.inc, gems: nx.gems, planet: nx.planet || null, opens: nx.opens || null } : null,
      readyKm: readyKm(),
      remainKm: remainKm(),
      ready: ready(),
      sys: 'sol'
    };
  }

  var api = {
    id: 'altitude',
    version: SAVE_VERSION,
    // 原版 height.js 暴露的字段/方法名
    get milestones() { return solList(); },
    fmtKm: formatKm,
    fmtKmFull: formatKmFull,
    state: state,
    rec: rec,
    now: now,
    next: next,
    reached: reached,
    incomeX: incomeX,
    incomeAdd: function (count, sysName) { return add(listOf(sysName || 'sol'), count == null ? nOf(sysName || 'sol') : count); },
    planet: planet,
    sys: sys,
    list: list,
    listOf: listOf,
    sysNames: sysNames,
    nOf: nOf,
    reachedIn: reachedIn,
    reachedId: reachedId,
    find: find,
    ready: ready,
    readyKm: readyKm,
    remainKm: remainKm,
    submit: submit,
    tick: tick,
    flush: flush,
    status: status,
    // 宿主接缝
    normalizeRaw: function (raw) { return normalize(raw, cfg()); },
    refresh: refresh,
    lastSubmit: function () { return lastSubmit ? cloneSimple(lastSubmit) : null; },
    _zones: function () {
      var e = q();
      var out = { sol: { rec: e.rec, n: e.n, total: solList().length } };
      var names = sysNames();
      for (var i = 0; i < names.length; i++) out[names[i]] = { rec: e.sx[names[i]].rec, n: e.sx[names[i]].n, total: listOf(names[i]).length };
      return out;
    }
  };
  return api;
}

function cloneSimple(v) {
  if (v == null || typeof v !== 'object') return v;
  if (Array.isArray(v)) { var a = []; for (var i = 0; i < v.length; i++) a.push(cloneSimple(v[i])); return a; }
  var o = {};
  var ks = Object.keys(v);
  for (var j = 0; j < ks.length; j++) o[ks[j]] = cloneSimple(v[ks[j]]);
  return o;
}

module.exports = {
  id: 'altitude',
  SAVE_VERSION: SAVE_VERSION,
  ETA: ETA,
  LEGACY_IDS: LEGACY_IDS,
  LEGACY_AT: LEGACY_AT,
  normalize: normalize,
  cloneState: cloneState,
  create: create,
  formatKm: formatKm,
  formatKmFull: formatKmFull,
  oneDecimal: oneDecimal
};

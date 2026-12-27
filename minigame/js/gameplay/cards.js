'use strict';
// D14 本地船员抽卡系统（零服务器、零素材、纯函数式引擎）。
//
// 数据来源：卡池 56 张按原版 reverse/reports/data-cards-catalog.csv 提取并汉化（id 保持 cr-* 兼容）；
// 稀有度/概率/返还/保底取自任务书 D14 决策记录：
//   - 4 稀有度：common / rare / epic / legendary，重复返还 1 / 2 / 5 / 10 宝石，满级溢出额外再返还一份；
//   - 等级上限 10，升级副本曲线 COPY_CURVE = [1,2,3,4,6,8,11,15,20]；
//   - crewJunior：单抽 30 宝石 / 十连 270 宝石，池 common 75% / rare 20% / epic 5%，每 10 抽保底 rare+；
//     广告位 cards_crew_pack 每日 3 次免费池 common 90% / rare 9% / epic 1%（共享 10 抽保底计数）；
//   - crewSenior：单抽 60 宝石 / 十连 540 宝石，池 rare 60% / epic 35% / legendary 5%，每 12 抽保底 legendary，无广告位；
//   - 独立 mulberry32 RNG（uint32 状态存 meta.cards.rng），全程禁 Math.random()；
//   - 上阵：6 个岗位槽位各 1 张（clock/cooling/cores/memory/power/uplink），加成经 meta.mods + 宿主 Tu() 生效；
//   - 6 张传说卡拥有即解锁永久被动（PAYS +10% / LAUNCH +20% / BAY +2 / BUILD +20% / RECOVERY +15% / CATCH +5%）。
// 存档：el.meta.cards（build-orig.mjs wu() 白名单透传）；无卡库时所有乘数为 1.0。
// 约束：无 DOM/BOM、无 eval/new Function、无 Math.random、不格式化金额（界面走 ui-i18n.js + core/money.js）。

const SAVE_VERSION = 3;
const MAX_LEVEL = 10;
const COPY_CURVE = [1, 2, 3, 4, 6, 8, 11, 15, 20];
const RARITY = {
  common: { label: '普通', order: 0, dupGems: 1 },
  rare: { label: '稀有', order: 1, dupGems: 2 },
  epic: { label: '史诗', order: 2, dupGems: 5 },
  legendary: { label: '传说', order: 3, dupGems: 10 }
};
const RARITY_KEYS = ['common', 'rare', 'epic', 'legendary'];
const SEAT_SLOTS = ['clock', 'cooling', 'cores', 'memory', 'power', 'uplink'];
const SEAT_NAMES = {
  clock: '计时调度', cooling: '发射控制', cores: '核心指挥', memory: '结构工程', power: '能源回收', uplink: '货运链路'
};
const SEAT_MODS = {
  clock: 'tokenValueMult', cooling: 'coolingMult', cores: 'computeMult',
  memory: 'memoryMult', power: 'wattsMult', uplink: 'uplinkMult'
};
const MULT_KEYS = ['tokenValueMult', 'computeMult', 'memoryMult', 'coolingMult', 'uplinkMult', 'wattsMult'];
const TAG_LABELS = {
  ROOKIE: '新秀', HEAVY: '重装', VETERAN: '老练', NIGHT: '夜班', TEST: '试飞', GROUND: '地勤',
  COMMS: '通信', GLOBAL: '全球', DEEP: '深空', ELITE: '精英', CLASSIFIED: '机密'
};
const PACKS = {
  crewJunior: {
    id: 'crewJunior', name: '初级船员包', costSingle: 30, costTen: 270,
    gemsPool: { common: 0.75, rare: 0.20, epic: 0.05 },
    adPool: { common: 0.90, rare: 0.09, epic: 0.01 },
    pity: { rarity: 'rare', every: 10 }, adPerDay: 3, placement: 'cards_crew_pack'
  },
  crewSenior: {
    id: 'crewSenior', name: '高级船员包', costSingle: 60, costTen: 540,
    gemsPool: { rare: 0.60, epic: 0.35, legendary: 0.05 },
    adPool: null,
    pity: { rarity: 'legendary', every: 12 }, adPerDay: 0, placement: null
  }
};
const PACK_IDS = ['crewJunior', 'crewSenior'];
const PERKS = {
  clockCap: { mod: 'tokenValueMult', mult: 1.10, label: '收益 +10%' },
  halfThrottle: { mod: 'coolingMult', mult: 1.20, label: '发射 +20%' },
  coreRoom: { mod: 'coreRoom', add: 2, label: '货舱 +2' },
  memStall: { mod: 'memoryMult', mult: 1.20, label: '建造 +20%' },
  psuCap: { mod: 'wattsMult', mult: 1.15, label: '回收 +15%' },
  noDrops: { mod: 'uplinkMult', mult: 1.05, label: '装载 +5%' }
};

// 56 张船员卡：[id, 中文名, 稀有度, 岗位, 中文岗位, 效果, 标签, lv1加成, lv10加成, lv1收藏, lv10收藏, 传说被动]
const CREW_ROWS = [
  ['cr-mensah', '科菲·门萨', 'common', 'clock', '商务专员', '收益', 'TEST|ROOKIE', 0.05, 0.14, 0.002, 0.006, ''],
  ['cr-rossi', '卢卡·罗西', 'common', 'clock', '商务专员', '收益', 'ELITE|ROOKIE', 0.05, 0.14, 0.002, 0.006, ''],
  ['cr-carter', '迈尔斯·卡特', 'common', 'clock', '商务专员', '收益', 'COMMS|ELITE', 0.04, 0.112, 0.002, 0.006, ''],
  ['cr-sato', '佐藤由纪', 'common', 'clock', '商务专员', '收益', 'ELITE|GLOBAL', 0.06, 0.168, 0.002, 0.006, ''],
  ['cr-halvorsen', '埃里克·哈尔沃', 'rare', 'clock', '商务专员', '收益', 'VETERAN|CLASSIFIED', 0.08, 0.4336, 0.004, 0.012, ''],
  ['cr-kapoor', '普里娅·卡普尔', 'rare', 'clock', '商务专员', '收益', 'COMMS|NIGHT', 0.12, 0.6504, 0.004, 0.012, ''],
  ['cr-dubois', '克莱尔·迪布瓦', 'epic', 'clock', '商务专员', '收益', 'COMMS|HEAVY', 0.096, 0.48, 0.008, 0.024, ''],
  ['cr-liu', '刘伟', 'epic', 'clock', '商务专员', '收益', 'ELITE|DEEP', 0.144, 0.72, 0.008, 0.024, ''],
  ['cr-zielinska', '奥拉·杰林斯卡', 'legendary', 'clock', '商务专员', '收益', 'ROOKIE|GROUND', 0.144, 0.72, 0.016, 0.048, 'clockCap'],
  ['cr-roux', '埃莉斯·鲁', 'common', 'cooling', '发射技术员', '倒计时', 'ROOKIE|NIGHT', 0.05, 0.14, 0.002, 0.006, ''],
  ['cr-jensen', '尼尔斯·延森', 'common', 'cooling', '发射技术员', '倒计时', 'VETERAN|COMMS', 0.06, 0.168, 0.002, 0.006, ''],
  ['cr-alsayed', '拉米·赛义德', 'common', 'cooling', '发射技术员', '倒计时', 'GROUND|TEST', 0.05, 0.14, 0.002, 0.006, ''],
  ['cr-ogundipe', '塔约·奥贡迪佩', 'common', 'cooling', '发射技术员', '倒计时', 'ELITE|GROUND', 0.04, 0.112, 0.002, 0.006, ''],
  ['cr-yamada', '山田花', 'rare', 'cooling', '发射技术员', '倒计时', 'DEEP|NIGHT', 0.1, 0.542, 0.004, 0.012, ''],
  ['cr-moreno', '索菲娅·莫雷诺', 'rare', 'cooling', '发射技术员', '倒计时', 'CLASSIFIED|HEAVY', 0.08, 0.4336, 0.004, 0.012, ''],
  ['cr-naidoo', '塔博·奈杜', 'rare', 'cooling', '发射技术员', '倒计时', 'GLOBAL|NIGHT', 0.12, 0.6504, 0.004, 0.012, ''],
  ['cr-eriksson', '弗蕾亚·埃里克松', 'epic', 'cooling', '发射技术员', '倒计时', 'COMMS|TEST', 0.096, 0.48, 0.008, 0.024, ''],
  ['cr-wojcik', '马雷克·沃伊奇克', 'epic', 'cooling', '发射技术员', '倒计时', 'DEEP|CLASSIFIED', 0.144, 0.72, 0.008, 0.024, ''],
  ['cr-takahashi', '高桥玲', 'legendary', 'cooling', '发射技术员', '倒计时', 'NIGHT|GLOBAL', 0.18, 0.9, 0.016, 0.048, 'halfThrottle'],
  ['cr-iyer', '阿莎·梅农', 'common', 'cores', '飞行指挥', '全线速度', 'VETERAN|NIGHT', 0.04, 0.112, 0.002, 0.006, ''],
  ['cr-nguyen', '陈梅', 'common', 'cores', '飞行指挥', '全线速度', 'HEAVY|GLOBAL', 0.05, 0.14, 0.002, 0.006, ''],
  ['cr-petersen', '奥托·布兰特', 'common', 'cores', '飞行指挥', '全线速度', 'VETERAN|GROUND', 0.05, 0.14, 0.002, 0.006, ''],
  ['cr-okafor', '维拉·诺瓦克', 'common', 'cores', '飞行指挥', '全线速度', 'VETERAN|ELITE', 0.06, 0.168, 0.002, 0.006, ''],
  ['cr-lindqvist', '英格丽德·霍尔姆', 'rare', 'cores', '飞行指挥', '全线速度', 'NIGHT|GLOBAL', 0.12, 0.6504, 0.004, 0.012, ''],
  ['cr-tanaka', '小田健', 'rare', 'cores', '飞行指挥', '全线速度', 'TEST|CLASSIFIED', 0.1, 0.542, 0.004, 0.012, ''],
  ['cr-abara', '泽德·阿巴拉', 'rare', 'cores', '飞行指挥', '全线速度', 'HEAVY|DEEP', 0.08, 0.4336, 0.004, 0.012, ''],
  ['cr-morales', '迭戈·鲁伊斯', 'epic', 'cores', '飞行指挥', '全线速度', 'DEEP|GROUND', 0.096, 0.48, 0.008, 0.024, ''],
  ['cr-nowak', '彼得·拉斯卡', 'epic', 'cores', '飞行指挥', '全线速度', 'HEAVY|COMMS', 0.144, 0.72, 0.008, 0.024, ''],
  ['cr-volkova', '娜迪亚·沃尔克', 'legendary', 'cores', '飞行指挥', '全线速度', 'NIGHT|VETERAN', 0.216, 1.08, 0.016, 0.048, 'coreRoom'],
  ['cr-silva', '安娜·席尔瓦', 'common', 'memory', '工程师', '建造速度', 'VETERAN|GLOBAL', 0.05, 0.14, 0.002, 0.006, ''],
  ['cr-zhang', '张丽', 'common', 'memory', '工程师', '建造速度', 'ELITE|NIGHT', 0.04, 0.112, 0.002, 0.006, ''],
  ['cr-obrien', '利亚姆·奥布莱恩', 'common', 'memory', '工程师', '建造速度', 'ROOKIE|GROUND', 0.05, 0.14, 0.002, 0.006, ''],
  ['cr-hassan', '萨米·哈桑', 'common', 'memory', '工程师', '建造速度', 'NIGHT|HEAVY', 0.06, 0.168, 0.002, 0.006, ''],
  ['cr-mbaye', '阿马杜·姆巴耶', 'rare', 'memory', '工程师', '建造速度', 'TEST|COMMS', 0.12, 0.6504, 0.004, 0.012, ''],
  ['cr-fischer', '莉娜·费舍尔', 'rare', 'memory', '工程师', '建造速度', 'ROOKIE|CLASSIFIED', 0.08, 0.4336, 0.004, 0.012, ''],
  ['cr-kovac', '伊娃·科瓦奇', 'epic', 'memory', '工程师', '建造速度', 'GROUND|DEEP', 0.096, 0.48, 0.008, 0.024, ''],
  ['cr-park', '朴俊', 'epic', 'memory', '工程师', '建造速度', 'GLOBAL|CLASSIFIED', 0.144, 0.72, 0.008, 0.024, ''],
  ['cr-achebe', '奥比·阿切贝', 'legendary', 'memory', '工程师', '建造速度', 'ELITE|VETERAN', 0.18, 0.9, 0.016, 0.048, 'memStall'],
  ['cr-berg', '阿斯特丽德·贝里', 'common', 'power', '回收潜水员', '回收', 'GROUND|CLASSIFIED', 0.04, 0.112, 0.002, 0.006, ''],
  ['cr-muller', '约纳斯·穆勒', 'common', 'power', '回收潜水员', '回收', 'ELITE|ROOKIE', 0.06, 0.168, 0.002, 0.006, ''],
  ['cr-garcia', '马尔科·加西亚', 'common', 'power', '回收潜水员', '回收', 'GROUND|ROOKIE', 0.05, 0.14, 0.002, 0.006, ''],
  ['cr-adeyemi', '沙德·阿德耶米', 'common', 'power', '回收潜水员', '回收', 'GROUND|COMMS', 0.05, 0.14, 0.002, 0.006, ''],
  ['cr-petrov', '伊戈尔·彼得罗夫', 'rare', 'power', '回收潜水员', '回收', 'GLOBAL|NIGHT', 0.08, 0.4336, 0.004, 0.012, ''],
  ['cr-chatterjee', '拉维·查特吉', 'rare', 'power', '回收潜水员', '回收', 'VETERAN|COMMS', 0.12, 0.6504, 0.004, 0.012, ''],
  ['cr-falana', '比西·法拉纳', 'epic', 'power', '回收潜水员', '回收', 'HEAVY|TEST', 0.096, 0.48, 0.008, 0.024, ''],
  ['cr-nakamura', '中村翔', 'epic', 'power', '回收潜水员', '回收', 'ELITE|DEEP', 0.144, 0.72, 0.008, 0.024, ''],
  ['cr-kowalczyk', '安娜·科瓦尔奇克', 'legendary', 'power', '回收潜水员', '回收', 'ROOKIE|VETERAN', 0.216, 1.08, 0.016, 0.048, 'psuCap'],
  ['cr-holm', '达格·霍尔姆', 'common', 'uplink', '货物装卸员', '货舱', 'ROOKIE|GROUND', 0.05, 0.14, 0.002, 0.006, ''],
  ['cr-osei', '夸梅·奥塞', 'common', 'uplink', '货物装卸员', '货舱', 'CLASSIFIED|TEST', 0.05, 0.14, 0.002, 0.006, ''],
  ['cr-kim', '金敏智', 'common', 'uplink', '货物装卸员', '货舱', 'COMMS|TEST', 0.06, 0.168, 0.002, 0.006, ''],
  ['cr-rao', '内哈·拉奥', 'common', 'uplink', '货物装卸员', '货舱', 'HEAVY|COMMS', 0.04, 0.112, 0.002, 0.006, ''],
  ['cr-ndiaye', '阿瓦·恩迪亚耶', 'rare', 'uplink', '货物装卸员', '货舱', 'VETERAN|DEEP', 0.08, 0.4336, 0.004, 0.012, ''],
  ['cr-cohen', '诺娅·科恩', 'rare', 'uplink', '货物装卸员', '货舱', 'GLOBAL|ROOKIE', 0.12, 0.6504, 0.004, 0.012, ''],
  ['cr-marquez', '卢斯·马尔克斯', 'epic', 'uplink', '货物装卸员', '货舱', 'ELITE|NIGHT', 0.096, 0.48, 0.008, 0.024, ''],
  ['cr-isaksen', '斯文·伊萨克森', 'epic', 'uplink', '货物装卸员', '货舱', 'NIGHT|VETERAN', 0.144, 0.72, 0.008, 0.024, ''],
  ['cr-okoro', '埃梅卡·奥科罗', 'legendary', 'uplink', '货物装卸员', '货舱', 'ELITE|GROUND', 0.144, 0.72, 0.016, 0.048, 'noDrops'],];
const CATALOG = [];
const BY_ID = {};
const BY_RARITY = { common: [], rare: [], epic: [], legendary: [] };
(function () {
  for (let i = 0; i < CREW_ROWS.length; i++) {
    const r = CREW_ROWS[i];
    const card = {
      id: r[0], name: r[1], rarity: r[2], sys: r[3], role: r[4], stat: r[5],
      tags: String(r[6] || '').split('|').filter(function (t) { return !!t; }),
      crew1: +r[7], crew10: +r[8], coll1: +r[9], coll10: +r[10], perk: r[11] || ''
    };
    CATALOG.push(card);
    BY_ID[card.id] = card;
    if (BY_RARITY[card.rarity]) BY_RARITY[card.rarity].push(card);
  }
})();

function isNum(v) { return typeof v === 'number' && isFinite(v); }
function clampInt(v, lo, hi) {
  let n = Math.floor(+v || 0);
  if (!isFinite(n)) n = lo;
  if (n < lo) n = lo;
  if (n > hi) n = hi;
  return n;
}
function round6(v) { return Math.round((+v || 0) * 1e6) / 1e6; }
function pad2(n) { return n < 10 ? '0' + n : '' + n; }
function localDayKey(ts) {
  const d = new Date(isNum(+ts) ? +ts : Date.now());
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}
function crewAt(card, lv) {
  const t = (Math.max(1, Math.min(MAX_LEVEL, lv)) - 1) / (MAX_LEVEL - 1);
  return round6(card.crew1 + (card.crew10 - card.crew1) * t);
}
function collAt(card, lv) {
  const t = (Math.max(1, Math.min(MAX_LEVEL, lv)) - 1) / (MAX_LEVEL - 1);
  return round6(card.coll1 + (card.coll10 - card.coll1) * t);
}
function seedFrom(opts) {
  if (opts && isNum(+opts.seed)) {
    const s = (+opts.seed) >>> 0;
    return s || 0x9E3779B9;
  }
  let s = 0;
  try { s = (Math.floor(typeof opts.now === 'function' ? +opts.now() : Date.now()) >>> 0); } catch (e) { s = 0; }
  return s || 0x9E3779B9;
}
function emptyState(seed) {
  return {
    v: SAVE_VERSION, rng: seed >>> 0, own: {}, seats: {},
    pity: { crewJunior: 0, crewSenior: 0 },
    opened: { crewJunior: 0, crewSenior: 0 },
    ads: { day: '', used: 0 },
    dupGems: 0, gemsSpent: 0,
    welcomePacks: 0, welcomeGranted: false
  };
}
// 归一化：白名单卡 id、等级 1..10、副本数、岗位槽位（必须已拥有且岗位匹配）、保底/广告/统计字段
function normalizeState(raw, opts) {
  opts = opts || {};
  const r = raw && typeof raw === 'object' ? raw : null;
  const out = emptyState(seedFrom(opts));
  if (!r) return out;
  if (isNum(+r.rng)) out.rng = (+r.rng) >>> 0;
  if (r.own && typeof r.own === 'object') {
    for (const id in r.own) {
      if (!Object.prototype.hasOwnProperty.call(r.own, id) || !BY_ID[id]) continue;
      const o = r.own[id];
      if (!o || typeof o !== 'object') continue;
      out.own[id] = { lv: clampInt(o.lv, 1, MAX_LEVEL), n: Math.max(0, Math.floor(+o.n || 0)) };
    }
  }
  if (r.seats && typeof r.seats === 'object') {
    for (let i = 0; i < SEAT_SLOTS.length; i++) {
      const slot = SEAT_SLOTS[i];
      const id = r.seats[slot];
      if (typeof id === 'string' && BY_ID[id] && BY_ID[id].sys === slot && out.own[id]) out.seats[slot] = id;
    }
  }
  for (let i = 0; i < PACK_IDS.length; i++) {
    const p = PACK_IDS[i];
    if (r.opened && isNum(+r.opened[p])) out.opened[p] = Math.max(0, Math.floor(+r.opened[p]));
    if (r.pity && isNum(+r.pity[p])) out.pity[p] = Math.max(0, Math.floor(+r.pity[p]));
  }
  if (r.ads && typeof r.ads === 'object') {
    out.ads.day = typeof r.ads.day === 'string' ? r.ads.day : '';
    out.ads.used = clampInt(r.ads.used, 0, PACKS.crewJunior.adPerDay);
  }
  if (isNum(+r.dupGems) && +r.dupGems > 0) out.dupGems = +r.dupGems;
  if (isNum(+r.gemsSpent) && +r.gemsSpent > 0) out.gemsSpent = +r.gemsSpent;
  if (isNum(+r.welcomePacks) && +r.welcomePacks > 0) out.welcomePacks = clampInt(r.welcomePacks, 0, 99);
  out.welcomeGranted = r.welcomeGranted === true;
  return out;
}

function create(opts) {
  opts = opts || {};
  const getMeta = typeof opts.getMeta === 'function' ? opts.getMeta : function () { return null; };
  const nowFn = typeof opts.now === 'function' ? opts.now : function () { return Date.now(); };
  const onChange = typeof opts.onChange === 'function' ? opts.onChange : null;
  const spendGemsFn = typeof opts.spendGems === 'function' ? opts.spendGems : null;
  const applyFn = typeof opts.apply === 'function' ? opts.apply : null;

  let st = normalizeState(null, { seed: opts.seed, now: nowFn });

  function attach() {
    const meta = getMeta();
    if (meta) {
      if (!meta.cards || typeof meta.cards !== 'object') meta.cards = st;
      else if (meta.cards !== st) {
        // 外部替换 el.meta 时重新归一化
        st = normalizeState(meta.cards, { seed: opts.seed, now: nowFn });
        meta.cards = st;
      }
    }
    return st;
  }
  function notify(kind, detail) {
    if (!onChange) return;
    try { onChange(kind, detail || null); } catch (e) { /* 宿主通知失败不影响引擎 */ }
  }
  function draw() {
    const s = attach();
    s.rng = (s.rng + 0x6D2B79F5) >>> 0;
    let t = s.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function rollRarity(pool) {
    const r = draw();
    let acc = 0, last = 'common';
    for (let i = 0; i < RARITY_KEYS.length; i++) {
      const k = RARITY_KEYS[i];
      if (!(pool[k] > 0)) continue;
      acc += pool[k];
      last = k;
      if (r < acc) return k;
    }
    return last;
  }
  function adsUsedToday() {
    const s = attach();
    const today = localDayKey(nowFn());
    if (s.ads.day !== today) { s.ads.day = today; s.ads.used = 0; }
    return s.ads.used | 0;
  }
  function grantCard(card) {
    const s = attach();
    const meta = getMeta() || {};
    const own = s.own[card.id];
    if (!own) {
      s.own[card.id] = { lv: 1, n: 0 };
      return { id: card.id, name: card.name, rarity: card.rarity, sys: card.sys, role: card.role, isNew: true, dup: 0, gems: 0, lv: 1, n: 0, pityHit: false };
    }
    own.lv = clampInt(own.lv, 1, MAX_LEVEL);
    own.n = Math.max(0, Math.floor(+own.n || 0)) + 1;
    let returned = RARITY[card.rarity].dupGems;
    const overflow = own.lv >= MAX_LEVEL;
    if (overflow) returned += RARITY[card.rarity].dupGems;
    if (meta && typeof meta === 'object') meta.gems = Math.max(0, Math.floor(+meta.gems || 0)) + returned;
    s.dupGems = (+s.dupGems || 0) + returned;
    return { id: card.id, name: card.name, rarity: card.rarity, sys: card.sys, role: card.role, isNew: false, dup: 1, gems: returned, overflow: overflow, lv: own.lv, n: own.n, pityHit: false };
  }

  function openPack(packId, count, source) {
    const pack = PACKS[packId];
    if (!pack) return { ok: false, reason: 'bad-pack' };
    const src = source === 'ad' ? 'ad' : (source === 'welcome' ? 'welcome' : 'gems');
    let cnt = clampInt(count == null ? 1 : count, 1, 100);
    if (src === 'ad') cnt = 1;
    if (src === 'ad' && !pack.adPool) return { ok: false, reason: 'no-ad' };
    const s = attach();
    const meta = getMeta();
    if (!meta || typeof meta !== 'object') return { ok: false, reason: 'no-meta' };
    if (src === 'welcome') {
      if (packId !== 'crewJunior') return { ok: false, reason: 'no-welcome' };
      if ((s.welcomePacks | 0) <= 0) return { ok: false, reason: 'no-welcome-left' };
      cnt = 1;
    }
    let cost = 0;
    if (src === 'gems') {
      cost = cnt === 10 ? pack.costTen : pack.costSingle * cnt;
      const gems = Math.max(0, Math.floor(+meta.gems || 0));
      if (!(gems >= cost)) return { ok: false, reason: 'need-gems', cost: cost, gems: gems };
      if (spendGemsFn) {
        if (!spendGemsFn(cost)) return { ok: false, reason: 'need-gems', cost: cost, gems: gems };
      } else {
        meta.gems = gems - cost;
      }
      s.gemsSpent = (+s.gemsSpent || 0) + cost;
    } else if (src === 'ad') {
      if (adsUsedToday() >= pack.adPerDay) return { ok: false, reason: 'ad-cap', used: s.ads.used | 0, perDay: pack.adPerDay };
      s.ads.used = (s.ads.used | 0) + 1;
    } else {
      s.welcomePacks = (s.welcomePacks | 0) - 1;
    }
    const pool = src === 'ad' ? pack.adPool : pack.gemsPool;
    const results = [];
    for (let i = 0; i < cnt; i++) {
      s.opened[packId] = (s.opened[packId] | 0) + 1;
      let rar = rollRarity(pool);
      let pityHit = false;
      if (s.opened[packId] >= pack.pity.every) {
        if (RARITY[rar].order < RARITY[pack.pity.rarity].order) rar = pack.pity.rarity;
        s.opened[packId] = 0;
        s.pity[packId] = (s.pity[packId] | 0) + 1;
        pityHit = true;
      }
      const list = BY_RARITY[rar];
      const card = list[Math.min(list.length - 1, Math.floor(draw() * list.length))];
      const res = grantCard(card);
      res.pityHit = pityHit;
      res.packId = packId;
      results.push(res);
    }
    const out = {
      ok: true, kind: 'openPack', packId: packId, count: cnt, source: src, cost: cost,
      results: results, gems: Math.max(0, Math.floor(+meta.gems || 0)),
      dupGems: s.dupGems, opened: s.opened[packId] | 0,
      pityRemain: pack.pity.every - (s.opened[packId] | 0),
      adLeft: pack.adPool ? Math.max(0, pack.adPerDay - adsUsedToday()) : 0,
      welcomeLeft: s.welcomePacks | 0
    };
    notify('open', out);
    return out;
  }

  function openAdPack() { return openPack('crewJunior', 1, 'ad'); }
  // D15 免费欢迎包：按 crewJunior 标准池（gemsPool）免费开 1 包，不扣宝石、不占每日广告次数、计入保底与重复返还
  function claimWelcomePack() { return openPack('crewJunior', 1, 'welcome'); }
  // D15 幂等赠送：仅首次调用生效（welcomeGranted=false → true），返回本次实际赠送数量
  // 门禁：仅当 unlockAllFeatures === false（上线按进度解锁）时生效；测试期常开态不自动塞免费包
  function grantWelcome(count, flagsOverride) {
    const s = attach();
    let flags = null;
    try { flags = require('./nav-unlock.js').normFlags(flagsOverride || undefined); } catch (e) { flags = null; }
    if (!flags || flags.unlockAllFeatures) return { ok: false, reason: 'flag-off', granted: 0, welcomePacks: s.welcomePacks | 0 };
    const n = clampInt(count == null ? flags.welcomePacksOnCrewUnlock : count, 0, 99);
    if (s.welcomeGranted) return { ok: false, reason: 'already-granted', granted: 0, welcomePacks: s.welcomePacks | 0 };
    s.welcomeGranted = true;
    if (n > 0) s.welcomePacks = (s.welcomePacks | 0) + n;
    const out = { ok: true, kind: 'welcome', granted: n, welcomePacks: s.welcomePacks | 0 };
    notify('welcome', out);
    return out;
  }

  function upgrade(cardId) {
    const s = attach();
    const card = BY_ID[cardId];
    const own = s.own[cardId];
    if (!card || !own) return { ok: false, reason: 'not-owned' };
    own.lv = clampInt(own.lv, 1, MAX_LEVEL);
    own.n = Math.max(0, Math.floor(+own.n || 0));
    if (own.lv >= MAX_LEVEL) return { ok: false, reason: 'max', lv: own.lv, n: own.n };
    const need = COPY_CURVE[own.lv - 1];
    if (own.n < need) return { ok: false, reason: 'need-copies', need: need, have: own.n, lv: own.lv };
    own.n -= need;
    own.lv += 1;
    const res = { ok: true, kind: 'upgrade', cardId: cardId, lv: own.lv, n: own.n, need: need };
    notify('upgrade', res);
    return res;
  }
  function upgradeAll() {
    const s = attach();
    let total = 0;
    const done = [];
    let owned = 0, notMaxed = 0;
    for (const id in s.own) {
      if (!Object.prototype.hasOwnProperty.call(s.own, id)) continue;
      const own = s.own[id];
      if (!own || !BY_ID[id]) continue;
      owned++;
      const lv = clampInt(own.lv, 1, MAX_LEVEL);
      if (lv < MAX_LEVEL) notMaxed++;
    }
    for (let i = 0; i < CATALOG.length; i++) {
      const id = CATALOG[i].id;
      let guard = 0;
      while (s.own[id] && guard < MAX_LEVEL) {
        const r = upgrade(id);
        if (!r.ok) break;
        total++;
        guard++;
        done.push(id);
      }
    }
    const out = { ok: true, kind: 'upgradeAll', upgraded: total, ids: done };
    if (total === 0) {
      out.ok = false;
      // D14-fix：区分「有船员但副本不足」(need-copies) 与「全部已满级」(max)，不再一律误报已满级
      out.reason = owned === 0 ? 'empty' : (notMaxed > 0 ? 'need-copies' : 'max');
    }
    return out;
  }

  function seat(slot, cardId) {
    if (SEAT_SLOTS.indexOf(slot) < 0) return { ok: false, reason: 'bad-slot' };
    const s = attach();
    if (cardId == null || cardId === '') {
      delete s.seats[slot];
      notify('seat', { slot: slot, cardId: null });
      return { ok: true, kind: 'seat', slot: slot, cardId: null };
    }
    const card = BY_ID[cardId];
    if (!card) return { ok: false, reason: 'bad-card' };
    if (card.sys !== slot) return { ok: false, reason: 'wrong-sys', slot: card.sys };
    if (!s.own[cardId]) return { ok: false, reason: 'not-owned' };
    s.seats[slot] = cardId;
    notify('seat', { slot: slot, cardId: cardId });
    return { ok: true, kind: 'seat', slot: slot, cardId: cardId };
  }
  function autoSeat() {
    const s = attach();
    for (let i = 0; i < SEAT_SLOTS.length; i++) {
      const slot = SEAT_SLOTS[i];
      let best = null, bestPct = -1;
      for (const id in s.own) {
        if (!Object.prototype.hasOwnProperty.call(s.own, id)) continue;
        const card = BY_ID[id];
        if (!card || card.sys !== slot) continue;
        const pct = crewAt(card, s.own[id].lv);
        if (pct > bestPct) { bestPct = pct; best = id; }
      }
      if (best) s.seats[slot] = best; else delete s.seats[slot];
    }
    notify('autoSeat', { seats: s.seats });
    return { ok: true, kind: 'autoSeat', seats: JSON.parse(JSON.stringify(s.seats)) };
  }

  function bonuses() {
    const s = attach();
    let coll = 0;
    const crew = {};
    for (let i = 0; i < SEAT_SLOTS.length; i++) crew[SEAT_SLOTS[i]] = 0;
    const mods = {};
    for (let i = 0; i < MULT_KEYS.length; i++) mods[MULT_KEYS[i]] = 1;
    const perkKeys = [];
    for (const id in s.own) {
      if (!Object.prototype.hasOwnProperty.call(s.own, id)) continue;
      const card = BY_ID[id];
      const own = s.own[id];
      if (!card || !own) continue;
      const lv = clampInt(own.lv, 1, MAX_LEVEL);
      coll += collAt(card, lv);
      if (card.perk && PERKS[card.perk]) {
        const p = PERKS[card.perk];
        perkKeys.push(card.perk);
        if (p.mult) mods[p.mod] = round6(mods[p.mod] * p.mult * 1e6 / 1e6);
        // 注：p.add（coreRoom）在下文以累加值写入
      }
    }
    let bayAdd = 0;
    for (const slot in s.seats) {
      if (!Object.prototype.hasOwnProperty.call(s.seats, slot)) continue;
      const id = s.seats[slot];
      const card = BY_ID[id];
      const own = s.own[id];
      if (!card || !own || SEAT_SLOTS.indexOf(slot) < 0) continue;
      const pct = crewAt(card, clampInt(own.lv, 1, MAX_LEVEL));
      crew[slot] = pct;
      const mk = SEAT_MODS[slot];
      if (mk) mods[mk] = round6(mods[mk] * (1 + pct));
    }
    for (const id in s.own) {
      if (!Object.prototype.hasOwnProperty.call(s.own, id)) continue;
      const card = BY_ID[id];
      if (card && card.perk && PERKS[card.perk] && PERKS[card.perk].add) bayAdd += PERKS[card.perk].add;
    }
    const coll6 = round6(coll);
    // 收藏加成接入收益倍率：tokenValueMult × (1 + coll)；空卡库 coll=0 时恒为 1.0（零漂移）
    if (coll6 > 0) mods.tokenValueMult = round6(mods.tokenValueMult * (1 + coll6));
    if (bayAdd > 0) mods.coreRoom = bayAdd;
    return { coll: coll6, crew: crew, mods: mods, bayAdd: bayAdd, perkKeys: perkKeys };
  }

  let applying = false;
  function apply() {
    // 重入保护：宿主 onChange('apply') 若再触发 cards.apply()，直接返回 null，避免无限递归
    if (applying) return null;
    applying = true;
    try {
      const s = attach();
      const b = bonuses();
      if (applyFn) {
        try { applyFn(b); } catch (e) { /* 宿主应用失败不回滚抽卡结果 */ }
      }
      notify('apply', b);
      return b;
    } finally { applying = false; }
  }

  function packsStatus() {
    const s = attach();
    const ads = adsUsedToday();
    return PACK_IDS.map(function (pid) {
      const p = PACKS[pid];
      return {
        id: pid, name: p.name, costSingle: p.costSingle, costTen: p.costTen,
        gemsPool: p.gemsPool, adPool: p.adPool,
        pity: { rarity: p.pity.rarity, every: p.pity.every, opened: s.opened[pid] | 0, remain: p.pity.every - (s.opened[pid] | 0), hits: s.pity[pid] | 0 },
        adPerDay: p.adPerDay, adLeft: p.adPool ? Math.max(0, p.adPerDay - ads) : 0,
        placement: p.placement
      };
    });
  }

  function status() {
    const s = attach();
    const meta = getMeta() || {};
    const b = bonuses();
    const owned = [];
    for (let i = 0; i < CATALOG.length; i++) {
      const c = CATALOG[i];
      const o = s.own[c.id];
      if (!o) continue;
      const lv = clampInt(o.lv, 1, MAX_LEVEL);
      const nextNeed = lv < MAX_LEVEL ? COPY_CURVE[lv - 1] : null;
      owned.push({
        id: c.id, name: c.name, rarity: c.rarity, sys: c.sys, role: c.role, stat: c.stat,
        tags: c.tags.slice(), perk: c.perk, perkLabel: c.perk && PERKS[c.perk] ? PERKS[c.perk].label : '',
        lv: lv, n: Math.max(0, Math.floor(+o.n || 0)),
        maxed: lv >= MAX_LEVEL, nextNeed: nextNeed, canUpgrade: nextNeed != null && Math.floor(+o.n || 0) >= nextNeed,
        crewPct: crewAt(c, lv), collPct: collAt(c, lv),
        seated: s.seats[c.sys] === c.id, sysName: SEAT_NAMES[c.sys] || c.sys
      });
    }
    return {
      version: SAVE_VERSION, total: CATALOG.length, ownedCount: owned.length,
      gems: Math.max(0, Math.floor(+meta.gems || 0)),
      dupGems: Math.max(0, Math.floor(+s.dupGems || 0)),
      gemsSpent: Math.max(0, Math.floor(+s.gemsSpent || 0)),
      opened: { crewJunior: s.opened.crewJunior | 0, crewSenior: s.opened.crewSenior | 0 },
      pity: { crewJunior: s.pity.crewJunior | 0, crewSenior: s.pity.crewSenior | 0 },
      ads: { day: s.ads.day, used: s.ads.used | 0, perDay: PACKS.crewJunior.adPerDay, left: Math.max(0, PACKS.crewJunior.adPerDay - adsUsedToday()) },
      welcomePacks: s.welcomePacks | 0, welcomeGranted: s.welcomeGranted === true,
      packs: packsStatus(),
      seats: JSON.parse(JSON.stringify(s.seats)),
      seatsBySlot: SEAT_SLOTS.map(function (slot) {
        const id = s.seats[slot];
        const card = id ? BY_ID[id] : null;
        return { slot: slot, sysName: SEAT_NAMES[slot], cardId: id || null, cardName: card ? card.name : null, rarity: card ? card.rarity : null, lv: id && s.own[id] ? s.own[id].lv : 0 };
      }),
      owned: owned,
      bonuses: b,
      mods: b.mods
    };
  }

  function catalog() { return CATALOG.slice(); }

  return {
    id: 'cards', version: SAVE_VERSION,
    openPack: openPack, openAdPack: openAdPack,
    claimWelcomePack: claimWelcomePack, grantWelcome: grantWelcome,
    upgrade: upgrade, upgradeAll: upgradeAll,
    seat: seat, autoSeat: autoSeat,
    bonuses: bonuses, apply: apply,
    status: status, catalog: catalog,
    state: function () { return attach(); },
    normalize: function (raw) { return normalizeState(raw, { seed: opts.seed, now: nowFn }); }
  };
}

module.exports = {
  create: create,
  normalize: normalizeState,
  catalog: function () { return CATALOG.slice(); },
  RARITY: RARITY, RARITY_KEYS: RARITY_KEYS, PACKS: PACKS, PACK_IDS: PACK_IDS,
  MAX_LEVEL: MAX_LEVEL, COPY_CURVE: COPY_CURVE, SEAT_SLOTS: SEAT_SLOTS, SEAT_NAMES: SEAT_NAMES,
  SEAT_MODS: SEAT_MODS, TAG_LABELS: TAG_LABELS, PERKS: PERKS, MULT_KEYS: MULT_KEYS,
  crewAt: crewAt, collAt: collAt, SAVE_VERSION: SAVE_VERSION
};

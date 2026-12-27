'use strict';
// M1-4 首屏 UI 灰盒的中文文案映射（原版逻辑层仍用英文标识/英文文案；本模块只负责“展示用中文”）。
// 说明：
//  - M2 组件层会替换为完整语言包；此处只覆盖原版首屏（venue 场地 tier 1）会用到的页签、卡片名、单位、
//    建造说明、教程提示与场地/星球名。
//  - 金额与数字不在这里格式化（统一走 core/money.js）；本文件只做「英文标识/英文短语 → 中文」查找。

// 页签（原版 OCG.tierTabs(1) 的 id → 中文）
const TAB_LABELS = {
  gate: '工厂',
  extra: '发射塔',
  attraction: '货舱',
  food: '着陆场',
  pax: '航站楼',
  proc: '加工厂'
};

// 卡片标题（原版 el.T.labels[id] 的英文 → 中文）
const CARD_LABELS = {
  checkInstant: '建造速度',
  boardSpeed: '发射轨速度',
  checkSpeed: '货箱生产',
  walkSpeed: '传送带速度',
  checkPay: '货箱价值',
  seatSpeed: '装载速度',
  seatInstant: '即时装载',
  seatPay: '装载收益',
  extraBuild: '货舱',
  extraSpeed: '发射倒计时',
  extraPay: '发射收益',
  extraBooths: '窗口',
  doorPay: '级段建造',
  crowdBarrier: '堆叠速度',
  foodBuild: '着陆场',
  foodSpeed: '回收成功率',
  foodPay: '回收价值',
  foodCounters: '站点商店',
  unit: '发射台',
  procBuild: '加工厂',
  procSpeed: '加工速度',
  procPay: '加工价值',
  crewBuild: '航站楼',
  crewSpeed: '值机速度',
  crewBoard: '登船速度',
  crewPay: '票价',
  moveUp: '迁往下一站'
};

// 卡面单位说明（原版 ZOOM.cardUnit[id] / ZOOM.cardUnitTier[id] 的英文 → 中文）
const CARD_UNITS = {
  checkInstant: '每枚火箭',
  boardSpeed: '米/秒 · 送塔',
  checkSpeed: '每箱',
  walkSpeed: '米/秒 · 传送带',
  checkPay: '每装一箱',
  seatSpeed: '每箱装载耗时',
  seatInstant: '立即装载',
  seatPay: '每箱收益',
  extraBuild: '货舱',
  extraSpeed: '倒计时',
  extraPay: '每次发射',
  extraBooths: '开放窗口',
  doorPay: '每节级段',
  crowdBarrier: '每次堆叠',
  foodBuild: '着陆场',
  foodSpeed: '回收成功率',
  foodPay: '每次回收',
  foodCounters: '开放窗口',
  procSpeed: '每箱加工耗时',
  procPay: '加工后价值',
  crewSpeed: '每位乘客值机',
  crewBoard: '每位乘客登船',
  crewPay: '每位乘客',
  unit: '发射台'
};

// 建造卡/锁定卡说明（原版 OCG.cards[id].model() 的 ben 英文 → 中文，按卡片 id 覆盖）
const CARD_BENS = {
  extraBuild: '建成后开始生产货箱。',
  foodBuild: '回收助推器：每次成功回收都有收益。',
  foodCounters: '建成后开放站点商店。',
  procBuild: '建成后开始加工货箱。',
  crewBuild: '建成后开放航站楼。',
  seatSpeed: '先建造货舱。'
};

// 解锁锁卡（原版 _u(e) 分支，ben 取 ZOOM.unlockCopy[id]）→ 中文
const UNLOCK_COPY = {
  seatSpeed: '引导员带位更快。',
  walkSpeed: '客人步行通道更快。',
  checkInstant: '入场闸机放行更快。',
  boardSpeed: '登机门放行更快。',
  doorPay: '每位客人在门口支付更多。',
  seatInstant: '一部分客人立即入座。',
  seatPay: '已入座的客人支付更多。',
  crowdBarrier: '立柱在闸口分流人群。'
};

// 教程/提示条英文原文 → 中文（原版 oS.steps / rocket/config.js 的 tip 文案）
const TIPS = {
  'Fill the rocket. Launch. Get paid.': '填满火箭，发射，拿到报酬。',
  'Guests arrive. Check them in to earn.': '货箱开始生产，发射后即可获得收益。',
  'CARGO is open.': '货舱已开放。',
  'LANDING PAD is open.': '着陆场已开放。'
};

// 解锁成功后原版写入 el.tips 的激励文案（原版 ZOOM.unlockTips[id] 英文 → 中文）
const UNLOCK_TIPS = {
  'Upgrade it to seat guests faster.': '升级后装载速度更快。',
  'Upgrade it to clear the path.': '升级后客人通行更快。',
  'Upgrade it: more entrances open.': '升级后开放更多入场闸机。',
  'Upgrade it to clear the door.': '升级后登机口放行更快。',
  'Upgrade it: more pay per guest.': '升级后每位客人支付更多。',
  'Upgrade it: more sit at once.': '升级后更多客人立即入座。',
  'Upgrade it: more pay per seat.': '升级后每个座位收益更高。',
  'Upgrade them: the crowd gets in faster.': '升级后人群入场更快。'
};

// 场地名（原版 ZOOM.tiers[1].name）
const TIER_NAMES = {
  'TEST SITE': '试验场'
};

// 主题/星球名（原版 ZOOM.themes[].name）
const THEME_NAMES = {
  EARTH: '地球',
  MOON: '月球',
  MARS: '火星',
  'PROXIMA B': '比邻星B'
};

// 卡面等级短语（原版 cardModel 里的英文等级词）
const LEVEL_WORDS = {
  BUILT: '已建成',
  MAX: '已满级',
  FULL: '已满'
};

// D3 发射失效率与可靠性科技（科研面板 / 失败提示条 / 发射塔信息行）文案。
// 金额与百分比外置参数由 ui-layer 用 core/money.js 与 gameplay/launch-reliability.js 的 percentText 传入，本对象不写死数值。
const REL = {
  NAME: '可靠性工程',
  TITLE: '研发',
  TECH_BTN: '提升科技',
  BACK_BTN: '返回',
  STATS_TITLE: '运行统计',
  ROW_WINS: '成功发射',
  ROW_FAILS: '失败发射',
  ROW_FEES: '累计维修费',
  rateLine: function (rateText, nextRateText) {
    if (nextRateText == null) return '发射失效率 ' + rateText + ' · 已达最低';
    return '发射失效率 ' + rateText + ' → ' + nextRateText;
  },
  protectText: function (left) {
    const n = Math.max(0, left | 0);
    if (n > 0) return '新手保护：剩余 ' + n + ' 次（期间发射失效率 0%）';
    return '新手保护：已结束';
  },
  protectShort: function (left) {
    const n = Math.max(0, left | 0);
    return n > 0 ? ('新手保护 剩余 ' + n + ' 次') : '新手保护已结束';
  },
  desc: function (feePct, stepPct, minPct) {
    return '每次发射按失效率判定；失败不结算本次发射收益，并按当前现金的 ' + feePct +
      ' 扣维修费（最低扣到 0）。每级失效率 -' + stepPct + ' 个百分点，最低 ' + minPct + '。';
  },
  failText: function (reason, negFeeText) {
    return '发射失败（' + reason + '）· 维修费 ' + negFeeText;
  },
  noteOnlineOnly: function () {
    return '仅实时在线发射参与失效率判定；离线与追赶期间不判定、不扣费。';
  },
  noteAssets: function () {
    return '失败不扣宝石、干员卡与离线收益；维修费最低扣到 0。';
  },
  noteTip: function () {
    return '也可在发射失败提示条点「提升科技」回到这里。';
  }
};

// D7 科研面板（原版 screens/lab.js）：页签 / 5 个研究槽位 / 11 项基础研发 / 宝石加速（双击确认）/
// 视频减时（research_ad）/ 解锁槽位确认弹窗文案；D8 增加「火箭」页签（原版 rocket/tech.js 注入的 rocketItems：
// 8 艘太阳系火箭 × 4 部件，MK 等级 1..5、射程百分比、设为执飞、锁定文案）。金额走 core/money.js。
const RESEARCH = {
  TITLE: '科研',
  BACK_BTN: '返回',
  GEMS_LABEL: '宝石',
  TAB_LABELS: {
    rocket: '火箭',
    general: '通用',
    ingress: '工厂',
    compute: '货舱',
    thermal: '发射塔',
    reliability: '可靠性'
  },
  // D8 火箭页签：太阳系 8 艘火箭中文名（按 OC.rocketTech.ROCKETS 的 id 映射；未知回退「火箭 N」）
  ROCKET_NAMES: {
    sparrow: '麻雀',
    kestrel: '红隼',
    heron: '苍鹭',
    condor: '神鹰',
    albatross: '信天翁',
    phoenix: '凤凰',
    orion: '猎户座',
    voyager: '旅行者'
  },
  // 4 个部件（原版 St 顺序：nose / fins / shield / engines）
  PART_NAMES: {
    nose: '鼻锥',
    fins: '尾翼',
    shield: '隔热罩',
    engines: '引擎'
  },
  rocketName: function (id, n) {
    return RESEARCH.ROCKET_NAMES[id] || ('火箭 ' + Math.max(1, n | 0 || 1));
  },
  rocketPartName: function (part) {
    return RESEARCH.PART_NAMES[part] || '部件';
  },
  ROCKET_STAT: '射程',
  ROCKET_FLYING: '执飞中',
  ROCKET_FLY: '设为执飞',
  ROCKET_LOCKED: '未解锁',
  ROCKET_RANGE_CURRENT: function (kmText) { return '有效射程 ' + kmText; },
  ROCKET_RANGE_READY: function (kmText) { return '该火箭射程 ' + kmText; },
  ROCKET_RANGE_LOCKED: function (kmText) { return '初始射程 ' + kmText; },
  ROCKET_HINT_CURRENT: '4 个部件共同提升飞行高度',
  ROCKET_HINT_READY: '已解锁，设为执飞后全站发射使用',
  ROCKET_HINT_LOCKED: '达成对应里程碑后解锁，拥有独立部件',
  ROCKET_MK_ARROW: function (from, to) { return 'MK' + from + ' → MK' + to; },
  ROCKET_MK_MAX: function (mk, max) { return 'MK' + mk + ' / ' + max; },
  ROCKET_EFFECT: function (cur, next) { return '射程 ' + cur + ' → ' + next; },
  ROCKET_EFFECT_MAX: function (cur) { return '射程 ' + cur + ' · 已满级'; },
  TAG_BEST: '最超值',
  TAG_GAIN: '高增益',
  TAG_SALE: '折扣',
  MSG_ROCKET_START: function (name, mk) { return '已开始研发：' + name + '（MK' + mk + '）'; },
  MSG_ROCKET_DONE: function (name, mk, gems) { return name + ' 完成，MK' + mk + '（宝石 -' + gems + '）'; },
  MSG_ROCKET_DONE_FREE: function (name, mk) { return name + ' 完成，MK' + mk; },
  MSG_ROCKET_AD_DONE: function (name, mk) { return name + ' 完成，MK' + mk; },
  MSG_ROCKET_FLY: function (name) { return '已设为执飞火箭：' + name; },
  MSG_ROCKET_CURRENT: '该火箭正在执飞',
  MSG_ROCKET_LOCKED: '该火箭尚未解锁',
  MSG_ROCKET_BAD: '火箭状态已变化，请重试。',
  // 11 项基础研发中文名与效果标签（按 OC.META.research.items 的 id 映射；未知项回退为通用称呼，不显示英文）
  ITEM_NAMES: {
    tokenPricing: '发射定价',
    researchSpeed: '研发速度',
    kernelFusion: '内核融合',
    quantization: '量化压缩',
    computeDisc: '货舱折扣',
    heatsink: '散热升级',
    undervolt: '降压节能',
    thermalDisc: '发射塔折扣',
    batching: '批处理调度',
    promptCache: '提示词缓存',
    ingressDisc: '工厂折扣'
  },
  ITEM_STATS: {
    tokenPricing: '发射收益',
    researchSpeed: '研发耗时',
    kernelFusion: '全站速度',
    quantization: '建造与传送带速度',
    computeDisc: '货舱升级成本',
    heatsink: '轨道与倒计时速度',
    undervolt: '回收价值',
    thermalDisc: '发射塔与着陆场成本',
    batching: '货舱产能',
    promptCache: '收益倍率',
    ingressDisc: '工厂升级成本'
  },
  itemName: function (id, en) {
    return RESEARCH.ITEM_NAMES[id] || en || '研发项目';
  },
  itemStat: function (id, en) {
    return RESEARCH.ITEM_STATS[id] || en || '效果';
  },
  SLOT_N: function (n) { return '槽位 ' + n; },
  SLOT_EMPTY: '空闲',
  SLOT_LOCK_GEMS: function (gems) { return gems + ' 宝石'; },
  DETAIL_EMPTY_TITLE: function (n) { return '槽位 ' + n + ' 空闲'; },
  DETAIL_EMPTY_HINT: '在下方选择研发项目开始研究。',
  DETAIL_LOCK_TITLE: function (n) { return '槽位 ' + n + ' 未解锁'; },
  DETAIL_LOCK_HINT: '再增加一条并行研发线，永久生效。',
  DETAIL_AD: function (min) { return '减 ' + min + ' 分'; },
  DETAIL_AD_SUB: function (left, perDay) {
    return perDay > 0 ? ('剩 ' + left + '/' + perDay) : ('剩 ' + left + ' 次');
  },
  DETAIL_AD_FULL: '今日已满',
  DETAIL_AD_BUSY: '加载中…',
  DETAIL_FINISH: function (gems) { return '完成 · ' + gems + ' 宝石'; },
  DETAIL_FINISH_ARMED: '再点确认',
  DETAIL_FINISH_SHORT: '宝石不足',
  DETAIL_TIMER: function (clockText, pct) { return '剩余 ' + clockText + ' · ' + pct + '%'; },
  LV: function (lv, max) { return 'LV ' + lv + ' / ' + max; },
  LV_ARROW: function (from, to) { return 'LV ' + from + ' → ' + to; },
  EFFECT: function (stat, curText, nextText) { return stat + ' ' + curText + ' → ' + nextText; },
  EFFECT_MAX: function (stat, curText) { return stat + ' ' + curText + ' · 已满级'; },
  COST_LINE: function (costText, durText) { return '研发 ' + costText + ' · ' + durText; },
  COST_FREE_LINE: function (durText) { return '免费 · ' + durText; },
  LINE_RUNNING: function (clockText) { return '研发中 · 剩余 ' + clockText; },
  BTN_FREE: '免费研发',
  BTN_RESEARCH: function (costText) { return '研发 ' + costText; },
  BTN_POOR: '现金不足',
  BTN_RUNNING: '研发中',
  BTN_MAXED: '已满级',
  UNLOCK_BTN: function (gems) { return '解锁 · ' + gems + ' 宝石'; },
  UNLOCK_FIRST: function (n) { return '先解锁槽位 ' + n; },
  CONFIRM_TITLE: function (n) { return '解锁槽位 ' + n; },
  CONFIRM_TEXT: function (gems) { return '再增加一条并行研发线，永久生效。消耗 ' + gems + ' 宝石。'; },
  CONFIRM_OK: function (gems) { return '支付 ' + gems + ' 宝石'; },
  CONFIRM_CANCEL: '取消',
  MSG_START: function (name, level) { return '已开始研发：' + name + '（LV ' + level + '）'; },
  MSG_DONE: function (name, level, gems) { return name + ' 完成，LV ' + level + '（宝石 -' + gems + '）'; },
  MSG_DONE_FREE: function (name) { return name + ' 完成'; },
  MSG_SKIP_ARM: function (gems) { return '再点一次确认，消耗 ' + gems + ' 宝石立即完成'; },
  MSG_GEMS_SHORT: function (need, short) { return '宝石不足：需要 ' + need + ' 宝石，还差 ' + short; },
  MSG_AD_DONE: function (name, level) { return name + ' 完成，LV ' + level; },
  MSG_AD_CUT: function (min) { return '研发时间已减少 ' + min + ' 分钟'; },
  MSG_AD_CAP: '今日视频减时次数已用完。',
  MSG_AD_SKIP: '广告未看完，未减免研发时间。',
  MSG_AD_FAIL: '广告暂时无法加载，请稍后再试。',
  MSG_AD_CHANGED: '研发状态已变化，本次未减免。',
  MSG_LOCKED: '没有空闲槽位，请先解锁更多槽位。',
  MSG_RUNNING: '该项目正在研发中。',
  MSG_MAXED: '该项目已满级。',
  MSG_POOR: function (shortText) { return '现金不足，还差 ' + shortText; },
  MSG_UNLOCK_FIRST: function (n) { return '请先解锁槽位 ' + n; },
  MSG_UNLOCKED: function (n) { return '已解锁槽位 ' + n + '，并行研发线 +1'; },
  MSG_UNLOCK_NEED: function (need, short) { return '宝石不足：解锁需要 ' + need + ' 宝石，还差 ' + short; },
  MSG_FAIL: '操作未完成',
  FOOT_NOTE: function (min) { return '首次研发免费 · 看视频每次减 ' + min + ' 分钟（每日 0 点刷新）· 宝石可立即完成'; },
  clock: function (sec) {
    const s = Math.max(0, Math.ceil(+sec || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m + ':' + (r < 10 ? '0' : '') + r;
  },
  dur: function (sec) {
    const s = Math.max(0, Math.round(+sec || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    if (m > 0 && r > 0) return m + ' 分 ' + r + ' 秒';
    if (m > 0) return m + ' 分钟';
    return r + ' 秒';
  }
};

// 底部面板信息行：收起/展开按钮与收起态提示（面板等高且可收起，避免遮挡场景）
const SHEET = {
  COLLAPSE: '收起',
  EXPAND: '展开',
  collapsed: function (tabLabel) {
    const name = String(tabLabel || '');
    return name ? ('面板已收起 · ' + name) : '面板已收起';
  }
};

// D2 玩法 A「星轨校准」面板文案（星图点为玩法内新代币；奖励数值一律由 orbit-puzzle.js 的 REWARD / 状态传入，本对象不写死数值）
const ORBIT = {
  TITLE: '星轨校准',
  ENTRY: '星轨',
  POINTS: '星图点',
  BACK_BTN: '返回',
  CLOSE_BTN: '关闭',
  LIST_BTN: '列表',
  DAILY_TITLE: '每日题',
  DAILY_DESC: function (reward) { return '每日首通 +' + reward + ' 星图点 · 本地日期出题，离线可玩，每日 0 点刷新'; },
  DAILY_DONE: function (reward) { return '今日已完成 · 已获得 ' + reward + ' 星图点'; },
  DAILY_DOUBLED: function (reward, extra) { return '今日已双倍 · 共 ' + (reward + extra) + ' 星图点'; },
  DAILY_START: '开始每日题',
  DAILY_DOUBLE: function (extra) { return '看视频双倍 +' + extra; },
  DAILY_DOUBLED_BTN: '已双倍',
  LEVELS_TITLE: '固定关卡',
  LEVELS_PROGRESS: function (solved, total) { return '已通关 ' + solved + ' / ' + total + ' 关'; },
  LEVEL_TITLE: function (n) { return '第 ' + n + ' 关'; },
  DAILY_PLAY_TITLE: function (dateKey) { return '每日题 · ' + dateKey; },
  HINT_LINE: function (x, y) { return '提示：翻转第 ' + (y + 1) + ' 行第 ' + (x + 1) + ' 列的镜面'; },
  STATUS_MOVES: function (moves, par) { return '步数 ' + moves + ' · 最少 ' + par + ' 步'; },
  STATUS_MOVES_DAILY: function (moves) { return '步数 ' + moves; },
  LINKED: '轨道已连通',
  UNLINKED: '光束未抵达轨道舱',
  BTN_RESET: '重置',
  BTN_UNDO: '撤销',
  BTN_HINT: '提示',
  BTN_SKIP: '跳过',
  RESULT_LEVEL: function (rewarded) { return rewarded > 0 ? ('校准完成！星图点 +' + rewarded) : '已通关'; },
  RESULT_DAILY: function (rewarded) { return rewarded > 0 ? ('每日题完成！星图点 +' + rewarded) : '每日题已完成'; },
  DOUBLED_TAG: function (extra) { return '已双倍 +' + extra; },
  BTN_NEXT: '下一关',
  AD_BUSY: '广告加载中…',
  AD_SKIPPED: '未看完广告，未获得双倍',
  AD_UNAVAILABLE: '广告暂不可用',
  DOUBLE_OK: function (extra) { return '双倍成功！星图点 +' + extra; },
  DOUBLE_FAIL: function (reason) { return '双倍未发放（' + reason + '）'; },
  RULE_NOTE: '点按镜面翻转 90°，让光束从发射台连通轨道舱。提示高亮下一面镜面，不扣星图点；连通后可点「下一关」或「列表」。'
};

// D2 玩法 B「星港观景台」面板文案（物品名/描述/槽位名/主题名/价格/里程碑由 atrium.js 的 status() 提供，本对象只放界面标签与提示）
const ATRIUM = {
  TITLE: '星港观景台',
  ENTRY: '观景台',
  POINTS: '星图点',
  BACK_BTN: '返回',
  TITLE_LINE_NONE: '当前称号：暂无',
  TITLE_LINE: function (t) { return '当前称号：' + t; },
  COLLECT: function (owned, total) { return '收藏 ' + owned + ' / ' + total; },
  SLOT_CUR: function (name) { return '当前：' + name; },
  SLOT_CUR_NONE: '当前：空置',
  CLEAR: '清空',
  BTN_PLACE: '摆放',
  BTN_PLACED: '已摆放',
  BTN_BUY: function (cost) { return '购买 ' + cost; },
  BTN_SHORT: '星图点不足',
  BTN_MILESTONE: '未达成',
  DESC_COST: function (cost) { return '星图点 ' + cost; },
  FOOT_NOTE: '集齐主题自动获得称号 · 异常存档自动回退默认布置',
  MSG_BOUGHT: function (name) { return '已购买：' + name; },
  MSG_PLACED_AUTO: function (name) { return '已购买并摆放：' + name; },
  MSG_PLACED: function (name) { return '已摆放：' + name; },
  MSG_CLEARED: function (label) { return label ? ('已清空：' + label) : '已清空该槽位'; },
  MSG_SHORT: function (short) { return short > 0 ? ('星图点不足，还差 ' + short) : '星图点不足'; },
  MSG_FAIL: '操作未完成'
};

// D4 回收场扩展面板文案（回收场名/描述/价格/状态由 recovery-site.js 的 status() 提供；金额走 core/money.js，秒数由服务传入，本对象不写死数值）
const RECOVERY = {
  TITLE: '回收场',
  ENTRY: '回收场',
  ENTRY_BUSY: function (sec) { return '维修' + sec + 's'; },
  BACK_BTN: '返回',
  CASH: '现金',
  RING_READY: '就绪',
  RING_SEC: function (sec) { return sec + 's'; },
  STATUS_READY: '回收场就绪 · 可正常发射',
  STATUS_REPAIR: function (sec, total) { return '维修中 · 剩余 ' + sec + ' 秒 / 共 ' + total + ' 秒'; },
  REPAIR_NOTE: '维修期间暂停发起新发射；不扣现金，离线/切后台继续计时。',
  LIST_TITLE: '回收场图鉴',
  COLLECT: function (unlocked, total) { return '已解锁 ' + unlocked + ' / ' + total; },
  BTN_CURRENT: '使用中',
  BTN_USE: '切换',
  BTN_UNLOCK: function (cost) { return '解锁 ' + cost; },
  BTN_SHORT: '现金不足',
  DESC_COST: function (cost) { return '解锁 ' + cost; },
  FOOT_NOTE: '维修期间暂停发起新发射 · 不扣现金 · 离线继续计时',
  TOAST_REPAIR: function (sec) { return '回收失败：回收场维修 ' + sec + ' 秒，暂停发射'; },
  TOAST_DONE: '回收场维修完成，恢复发射',
  BANNER_REPAIR: function (sec) { return '回收场维修中 · 剩余 ' + sec + ' 秒 · 暂停发射'; },
  STRIP_PAUSE: function (sec) { return '回收场维修中 · 暂停发射（剩余 ' + sec + ' 秒）'; },
  STRIP_RIGHT: '维修中',
  MSG_UNLOCKED: function (name) { return '已解锁：' + name; },
  MSG_USED: function (name) { return '已切换到：' + name; },
  MSG_SHORT: function (need) { return '现金不足，还差 ' + need; },
  MSG_FAIL: '操作未完成'
};

// D6 商店 / 广告激励中心（原版 Shop 的免费与广告激励部分：每日宝石 / 视频宝石 / 视频现金 / 2× 收入增益；不含内购）
const SHOP = {
  TITLE: '商店',
  BACK_BTN: '返回',
  GEMS_LABEL: '宝石',
  DAILY_NAME: '每日宝石',
  DAILY_SUB: function (g) { return '每天可免费领取 ' + g + ' 宝石'; },
  DAILY_SUB_DONE: '今日已领取，明日再来。',
  DAILY_BTN: '领取',
  DAILY_BTN_DONE: '已领取',
  DAILY_MSG: function (g) { return '领取成功 · 宝石 +' + g; },
  GEMSAD_NAME: '视频宝石',
  GEMSAD_SUB: function (g, left, perDay) { return '看一段视频领 ' + g + ' 宝石 · 今日剩余 ' + left + '/' + perDay; },
  GEMSAD_BTN: function (g) { return '看视频 +' + g; },
  GEMSAD_MSG: function (g) { return '宝石 +' + g; },
  CASHAD_NAME: '视频现金',
  CASHAD_SUB: function (min, left, perDay) { return '看一段视频领 ' + min + ' 分钟收益 · 今日剩余 ' + left + '/' + perDay; },
  CASHAD_BTN: function (cash) { return '看视频 ' + cash; },
  CASHAD_MSG: function (cash) { return '现金 +' + cash; },
  BOOST_NAME: '收入增益 ×2',
  BOOST_SUB: function (min, maxMin) { return '看一段视频，' + min + ' 分钟全场收入 ×2（最多叠加 ' + maxMin + ' 分钟）'; },
  BOOST_SUB_LEFT: function (dur) { return '生效中 · 剩余 ' + dur; },
  BOOST_SUB_FULL: '已达叠加上限。',
  BOOST_BTN: '看视频',
  BOOST_BTN_FULL: '已达上限',
  BOOST_MSG: function (dur) { return '2× 收入生效中 · 剩余 ' + dur; },
  BOOST_MSG_FULL: '2× 收入已叠加到上限。',
  CAP_BTN: '今日已满',
  CAP_MSG: '今日次数已用完，明日再来。',
  BUSY_BTN: '广告加载中…',
  AD_SKIP_MSG: '广告未看完，未发放奖励。',
  AD_FAIL_MSG: '广告暂时无法加载，请稍后再试。',
  ALREADY_MSG: '今日已领取过了。',
  FAIL_MSG: '操作未完成',
  FOOT_NOTE: '看视频奖励每日 0 点刷新 · 2× 收入仅在在线游玩时生效（离线结算不叠加）',
  dur: function (sec) {
    const s = Math.max(0, Math.round(+sec || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    if (m > 0 && r > 0) return m + ' 分 ' + r + ' 秒';
    if (m > 0) return m + ' 分钟';
    return r + ' 秒';
  }
};

// D5 「订单」面板（原版 Clients/Bookings：每站 5 个客户订单，随发射累计自动完成并结算现金 + 宝石）。
// 订单容量 / 奖励秒数由原版 api.Ru(tier) 与 OC.META.jobs.rewards 提供；金额走 core/money.js，本对象只放界面标签与客户名汉化。
const ORDER_CLIENTS = {
  pixelpal: { en: 'SCHOOL TRIP', name: '学校参观团', need: '早场参观', blurb: '一个班级来体验早场参观。' },
  lexa: { en: 'FILM CLUB', name: '摄影俱乐部', need: '经典影展周', blurb: '一周的经典老片放映。' },
  nova: { en: 'GAMER MEETUP', name: '玩家聚会', need: '游戏之夜', blurb: '大银幕上的游戏主题夜。' },
  mediq: { en: 'NURSES NIGHT', name: '夜班医护团', need: '午夜场', blurb: '夜班结束后来放松一晚。' },
  orbitbank: { en: 'BANK GALA', name: '轨道银行年会', need: '包场参观', blurb: '一家银行包下全部场地。' },
  // 高站客户目录（原版 OC.META.clientsByTier 2–5 与 ZOOM.tierClients 兜底表；当前版本只开放首站，
  // 这里预先全量汉化，避免高站开放/读档出现英文客户名；need/blurb 中的算力术语按中文习惯意译）
  rovewise: { en: 'ROVEWISE', name: '巡路智行', need: '4-8 词条', blurb: '行程规划，和你们芯片干的活一样。' },
  chirpwell: { en: 'CHIRPWELL', name: '鸣信', need: '短回复 → 上行链路', blurb: '社交 App 的短回复。' },
  archiva: { en: 'ARCHIVA', name: '档案库', need: '长请求 → 显存', blurb: '检索整份报告。' },
  patchbay: { en: 'PATCHBAY', name: '补丁港', need: '长回答', blurb: '带长回答的代码评审。' },
  civicgrid: { en: 'CIVICGRID', name: '市政网格', need: '全尺寸', blurb: '城市服务，各种尺寸一起来。' },
  helphive: { en: 'HELPHIVE', name: '客服蜂巢', need: '4-10 词条', blurb: '网店的在线客服。' },
  quillbridge: { en: 'QUILLBRIDGE', name: '羽笔桥', need: '大模型 → 卡间互联', blurb: '一个大写作模型跑满 4 张卡。' },
  antfarm: { en: 'ANTFARM', name: '蚁群工坊', need: '智能体 → 上行链路', blurb: 'AI 智能体发起短工具调用。' },
  mixwell: { en: 'MIXWELL', name: '混融', need: '混合专家 → 高速交换', blurb: '用混合专家模型做翻译。' },
  deepharbor: { en: 'DEEPHARBOR', name: '深港', need: '前沿模型 · 全链路', blurb: '长提示词在一台机读取、发往另一台。' },
  routemule: { en: 'ROUTEMULE', name: '路由骡', need: '4-8 词条', blurb: '货运路线摘要。' },
  blipchat: { en: 'BLIPCHAT', name: '闪聊', need: '★30% ≤1.5 秒', blurb: '体育 App 的实时比赛聊天。付费球迷★希望在回放结束前看到答案。' },
  casevault: { en: 'CASEVAULT', name: '案卷库', need: '长请求 → 缓存', blurb: '保险公司读取整份理赔案卷。' },
  manuforge: { en: 'MANUFORGE', name: '制造坊', need: '★ ≤6 秒 · 重复请求', blurb: '外勤技师询问同一套设备手册。' },
  skydispatch: { en: 'SKYDISPATCH', name: '航班调度', need: '★15% ≤1.2 秒 · 新请求', blurb: '航空公司运控。登机口地勤★需要马上得到答案。' },
  tidemark: { en: 'TIDEMARK', name: '潮汐标', need: '全天候', blurb: '覆盖每个时区的天气预报，从不打烊。' },
  desklight: { en: 'DESKLIGHT', name: '工位灯', need: '白天', blurb: '办公室助手。白天忙，夜里闲。' },
  reelcast: { en: 'REELCAST', name: '晚场直播', need: '晚间 · 小请求', blurb: '追剧 App 晚场节目的实时弹幕。' },
  noctua: { en: 'NOCTUA', name: '夜猫子', need: '夜间 · 大请求', blurb: '通宵处理当天的卫星图像。' },
  verdant: { en: 'VERDANT', name: '青翠学堂', need: '清洁电力', blurb: '承诺用清洁电力的学校辅导平台。' },
  vidcap: { en: 'VIDCAP', name: '直播字幕', need: '实时字幕', blurb: '为直播视频生成字幕。' },
  codeforge: { en: 'CODEFORGE', name: '代码工坊', need: '代码助手', blurb: '给开发工具团队的代码补全。' },
  aerolink: { en: 'AEROLINK', name: '航联', need: '合约问答', blurb: '行程变更与合约问题。' },
  dailywire: { en: 'DAILY DIGEST', name: '每日快讯', need: '新闻摘要', blurb: '当天要闻的简短摘要。' },
  helixbio: { en: 'HELIX BIO', name: '双螺旋生物', need: '论文评审', blurb: '新研究论文的要点笔记。' },
  atlasgo: { en: 'ATLAS GO', name: '图集出行', need: '行程规划', blurb: '旅行 App 的一日行程。' },
  quanta: { en: 'QUANTA FUND', name: '量子基金', need: '市场简报', blurb: '给分析师的晨间简报。' },
  civicone: { en: 'CIVIC ONE', name: '市民一号', need: '城市服务台', blurb: '为城市居民答疑。' },
  tutorly: { en: 'TUTORLY', name: '作业帮手', need: '作业辅导', blurb: '给学生的分步讲解。' },
  orionlab: { en: 'ORION LABS', name: '猎户座实验室', need: '模型评测', blurb: '给其他模型的回答打分。' }
};

const ORDERS = {
  TITLE: '订单',
  BACK_BTN: '返回',
  DONE_COUNT: function (done, total) { return '已完成 ' + done + ' / ' + total; },
  STATUS_DONE: '已完成',
  STATUS_RUN: '进行中',
  STATUS_TODO: '待开始',
  PROGRESS: function (served, target) { return '进度 ' + served + ' / ' + target; },
  TARGET: function (target) { return '目标 ' + target; },
  NEED_LINE: function (need, blurb) {
    if (need && blurb) return '需求：' + need + ' · ' + blurb;
    if (need) return '需求：' + need;
    return blurb;
  },
  TIME_LINE: function (dur) { return '用时 ' + dur; },
  REWARD_EST: function (cash, gems) {
    return gems > 0 ? ('预计奖励 ' + cash + ' · 宝石 +' + gems) : ('预计奖励 ' + cash);
  },
  REWARD_SETTLED: function (cash, gems) {
    return gems > 0 ? ('已结算 ' + cash + ' · 宝石 +' + gems) : ('已结算 ' + cash);
  },
  // 已完成但本局无结算记录（momentLog 不落盘，重载后无实际到账金额）→ 只标注已结算与宝石，不拿当前收入估算冒充到账现金
  REWARD_SETTLED_BARE: function (gems) {
    return gems > 0 ? ('已结算 · 宝石 +' + gems) : '已结算';
  },
  FOOT_AUTO: '订单进度随发射自动累计，完成后奖励自动到账，无需手动领取。',
  FOOT_MOVE: function (total) { return '完成全部 ' + total + ' 个订单并解锁全部系统后，可迁往下一站。'; },
  FOOT_ALL_DONE: '本站订单已全部完成，可迁往下一站。',
  FALLBACK_NAME: function (n) { return '订单 ' + n; },
  FALLBACK_NEED: '待完成',
  dur: function (sec) {
    const s = Math.max(0, Math.round(+sec || 0));
    if (s < 60) return s + ' 秒';
    const m = Math.floor(s / 60);
    const r = s % 60;
    return r > 0 ? (m + ' 分 ' + r + ' 秒') : (m + ' 分');
  },
  client: function (id, enName, enNeed, enBlurb) {
    const key = String(id || '');
    if (has(ORDER_CLIENTS, key)) {
      const c = ORDER_CLIENTS[key];
      return { name: c.name, need: c.need, blurb: c.blurb };
    }
    return { name: String(enName || key), need: String(enNeed || ''), blurb: String(enBlurb || '') };
  }
};

function has(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function tabLabel(id, fallback) {
  if (has(TAB_LABELS, id)) return TAB_LABELS[id];
  return fallback ? String(fallback) : String(id || '');
}

function cardLabel(id, fallback) {
  if (has(CARD_LABELS, id)) return CARD_LABELS[id];
  return fallback ? String(fallback) : String(id || '');
}

function cardUnit(id, fallback) {
  if (has(CARD_UNITS, id)) return CARD_UNITS[id];
  return fallback ? String(fallback) : '';
}

function cardBen(id, fallback) {
  if (has(CARD_BENS, id)) return CARD_BENS[id];
  return fallback ? String(fallback) : '';
}

function needText(id, fallback) {
  if (has(CARD_BENS, id)) return CARD_BENS[id];
  const raw = String(fallback || '');
  if (!raw) return '';
  return raw;
}

function unlockCopy(id, fallback) {
  if (has(UNLOCK_COPY, id)) return UNLOCK_COPY[id];
  return fallback ? String(fallback) : '';
}

function levelWord(word, fallback) {
  const key = String(word || '').toUpperCase();
  if (has(LEVEL_WORDS, key)) return LEVEL_WORDS[key];
  return fallback ? String(fallback) : String(word || '');
}

function tierName(name) {
  const key = String(name || '');
  if (has(TIER_NAMES, key)) return TIER_NAMES[key];
  return key;
}

function themeName(name) {
  const key = String(name || '');
  if (has(THEME_NAMES, key)) return THEME_NAMES[key];
  return key;
}

// 提示条翻译：先查原文表；再还原 "X is open."（X 为原版卡片英文名）；其余原样返回
function tipText(text, enLabels) {
  const raw = String(text || '').trim();
  if (!raw) return '';
  if (has(TIPS, raw)) return TIPS[raw];
  if (has(UNLOCK_TIPS, raw)) return UNLOCK_TIPS[raw];
  const m = /^(.+) is open\./.exec(raw);
  if (m && m[0] === raw && enLabels) {
    const en = m[1];
    for (const id in enLabels) {
      if (enLabels[id] === en && has(CARD_LABELS, id)) return CARD_LABELS[id] + '已开放。';
    }
  }
  // D5 订单相关提示（原版 game.js completeJob / updateNextSite / Zu 文案）
  const mNext = /^Next contract: (.+)\./.exec(raw);
  if (mNext && mNext[0] === raw) {
    const en = mNext[1];
    let zh = en;
    for (const id in ORDER_CLIENTS) if (ORDER_CLIENTS[id].en === en) { zh = ORDER_CLIENTS[id].name; break; }
    return '下一份订单：' + zh + '。';
  }
  const mFinish = /^Finish (\d+) client jobs to move up\./.exec(raw);
  if (mFinish && mFinish[0] === raw) return '完成 ' + mFinish[1] + ' 个订单即可迁往下一站。';
  if (raw === 'All jobs done: MOVE UP is free.') return '全部订单已完成：迁往下一站免费。';
  if (raw === 'Last job. Then MOVE UP is free.') return '最后一份订单。完成后迁往下一站免费。';
  if (raw === 'RESEARCH boosts every venue.') return '研发可提升每个场地的收益。';
  if (raw === 'Gems open RESEARCH slots.') return '宝石可解锁更多研发槽位。';
  if (raw === 'Unlock every system to move up.') return '解锁全部系统后即可迁往下一站。';
  const mDone = /^(.+) complete: MOVE UP is free\./.exec(raw);
  if (mDone && mDone[0] === raw) {
    const en = mDone[1];
    let zh = en;
    for (const id in ORDER_CLIENTS) if (ORDER_CLIENTS[id].en === en) { zh = ORDER_CLIENTS[id].name; break; }
    return zh + '已完成：迁往下一站免费。';
  }
  return raw;
}


// ===== D9 星图与航程里程碑（原版 src/rocket/altmap.js / height.js 文案全中文化）=====
// 中文名/描述与运行时 cO.milestones 的 45 项 id 一一对应（静态 37 + systems.js 追加 8）；原版英文代号由 UI 层从 cO 读取，不在此重复。
const MILESTONES = {
  strato: { name: '平流层顶', desc: '天气之上，气球能抵达的极限。' },
  meso: { name: '中间层', desc: '流星在这里燃烧殆尽。' },
  noct: { name: '夜光云层', desc: '夜空中发光的云，是这里最高的云。' },
  karman: { name: '卡门线', desc: '太空从这里开始。' },
  thermo: { name: '热层', desc: '空气稀薄，却酷热难当。' },
  aurora: { name: '极光带', desc: '北极光悬挂的地方。' },
  leo: { name: '近地轨道', desc: '低到九十分钟就能绕地球一圈。' },
  lane: { name: '卫星轨道带', desc: '地球周围最繁忙的一层。' },
  station: { name: '空间站', desc: '航天员长期驻留的高度。' },
  polar: { name: '极地轨道', desc: '越过两极，测绘整个世界。' },
  debris: { name: '太空垃圾带', desc: '数十年留下的碎片，全都飞快。' },
  upper: { name: '高层近地轨道', desc: '近地轨道的顶端。' },
  meo: { name: '中地球轨道', desc: '在拥挤的近地轨道之上。' },
  inner: { name: '内辐射带', desc: '第一道辐射带。' },
  slot: { name: '范艾伦槽', desc: '两道辐射带之间安静的缝隙。' },
  outer: { name: '外辐射带', desc: '第二道辐射带。' },
  half: { name: '半日轨道', desc: '一天绕地球两圈。' },
  nav: { name: '导航轨道', desc: '导航卫星在这里为全球指路。' },
  himeo: { name: '高轨中继带', desc: '就在静止轨道壳层之下。' },
  geo: { name: '地球同步轨道', desc: '一天一圈，悬停在同一片天空。' },
  grave: { name: '墓地轨道', desc: '老旧卫星被推到这里安息。' },
  magneto: { name: '磁层顶', desc: '地球磁盾的边缘。' },
  high: { name: '高地球轨道', desc: '通往月球路程的四分之一。' },
  deepeo: { name: '深空近地', desc: '越过所有绕地飞行的轨道。' },
  halfway: { name: '地月中途', desc: '通往月球的一半路程。' },
  cislunar: { name: '地月空间', desc: '穿梭于奔月飞船之间。' },
  transfer: { name: '地月转移轨道', desc: '飞船飞向月球的必经之路。' },
  lsphere: { name: '月球引力球', desc: '月球的引力在这里压过地球。' },
  moon: { name: '月球', desc: '到达月球的距离。' },
  beyond: { name: '越过月球', desc: '把月球甩在身后。' },
  l2: { name: '地月拉格朗日二点', desc: '月球背后的深空停泊点。' },
  solar: { name: '日心轨道', desc: '挣脱地球，环绕太阳。' },
  rocks: { name: '小行星通道', desc: '近地小行星从这里漂过。' },
  cruise: { name: '深空巡航', desc: '数月的寂静滑行。' },
  halfmars: { name: '火星半途', desc: '距红色星球一半的路程。' },
  approach: { name: '接近火星', desc: '红点渐渐变成一颗星球。' },
  mars: { name: '火星', desc: '最近时的红色星球。' },
  belt: { name: '小行星带', desc:'火星与木星之间漂浮着无数岩石。' },
  jupiter: { name: '木星', desc: '气态巨行星，风暴比任何地图都古老。' },
  saturn: { name: '土星', desc: '环带宽得足以吞下世界。' },
  uranus: { name: '天王星', desc: '躺着自转的行星。' },
  neptune: { name: '海王星', desc: '最后一颗行星，蔚蓝而多风。' },
  kuiper: { name: '柯伊伯带', desc: '行星之外的冰封世界。' },
  shock: { name: '终端激波', desc: '太阳风在这里骤然减速。' },
  helio: { name: '日球层顶', desc: '太阳影响力的边界，通往星际空间。' }
};

const STARMAP = {
  TITLE: '星图',
  KICKER: '航程里程碑',
  BACK_BTN: '关闭',
  SUB: function (rocket, range) { return '执飞 ' + rocket + ' · 射程 ' + range; },
  SUB_NONE: '尚未执飞火箭',
  OVERVIEW_TITLE: '航程概览',
  LBL_BEST: '最高里程',
  LBL_REACHED: '已抵达',
  LBL_BONUS: '收益加成',
  LBL_GEMS: '宝石',
  REACHED_OF: function (n, total) { return n + '/' + total; },
  BONUS: function (pct) { return '+' + pct + '%'; },
  NEXT_HEAD: function (en, zh) { return '下一目标 · ' + en + ' ' + zh; },
  NEXT_KM: function (km) { return '还差 ' + km + ' KM'; },
  NEXT_DONE: '太阳系里程碑已全部抵达',
  ROW_REACHED: function (gems) { return '已获 +' + gems + ' 宝石'; },
  ROW_LOCK_GEMS: function (gems) { return '宝石 +' + gems; },
  ROW_LOCK_INC: function (pct) { return '收益 +' + pct + '%'; },
  ROW_INC: function (pct) { return '+' + pct + '% 收益'; },
  TAG_MOON: '月球',
  TAG_MARS: '火星',
  TAG_PROXIMA: '通往比邻星',
  PAGE: function (page, pages) { return '第 ' + page + '/' + pages + ' 页'; },
  PREV: '上一页',
  NEXT_PAGE: '下一页',
  STATION_TITLE: '迁站预告',
  STATION_CUR: '当前站点',
  STATION_NEXT: '下一站',
  COND_ORDERS: '完成全部订单',
  COND_FACILITIES: '解锁全部设施',
  STATION_READY: '可迁站 · MOVE UP IS FREE',
  STATION_NOT_READY: '未就绪 · 条件尚未全部满足',
  STATION_LOCKED: '已是最高站点',
  STATION_NOTE: '仅作预告，迁站将在后续阶段开放',
  FOOT: '里程碑按单次飞行的最高高度依次达成，每项奖励只发放一次。',
  MSG_ALL_DONE: '太阳系里程碑已全部达成',
  EMPTY: '暂无里程碑数据'
};

// ===== D10 场景覆盖层文案（bundle ea()/Eo() 生成的英文标注、槽位与飘字；金额串保持原样）=====
const OVERLAY = (function () {
  const CUR = String.fromCharCode(36); // 金额符号（避免源码字面量）
  const W = {
    GATE: '闸口', FACTORY: '工厂', CARGO: '货物', PARTS: '零件', PLANT: '加工厂', STAGES: '展台',
    TERMINAL: '航站楼', 'LANDING PAD': '着陆平台', 'LAUNCH PAD': '发射台', 'LANDING ZONE': '着陆区',
    'MASS DRIVER': '质量投射器', '2 KM LONG': '长 2 KM', '40 KM OFFSHORE': '40 KM 海上',
    'CRATER FIELD': '环形山场', 'DUNE FIELD': '沙丘场', '+ PAD': '+ 发射台', PAX: '乘客',
    PAD: '发射台', READY: '就绪', CAUGHT: '已回收', LANDED: '已到港', FULL: '满载', IDLE: '空闲', 'NOT BUILT': '未建造',
    CAROUSEL: '旋转木马', 'CANDY STAND': '糖果摊', 'SOUVENIR SHOP': '纪念品店', GUESTS: '游客',
    LOBBY: '大厅', TRANSIT: '通道', DOOR: '出口', SEATING: '座位区', HALL: '大厅', TICKETS: '门票',
    BELT: '传送带', LIFT: '升降梯', TOWER: '塔架', ORBIT: '轨道', ARRIVALS: '到港区', HABITAT: '候机楼',
    DOME: '穹顶', LAB: '实验室', MINE: '矿场', 'ORE PIT': '矿坑', FARM: '农场', BOTTLENECK: '瓶颈'
  };
  function rx(re, s) { const m = re.exec(s); return m && m[0] === s ? m : null; }
  function dtime(s) {
    let m = rx(/^(\d+)h (\d+)m/, s);
    if (m) return m[1] + ' 时 ' + m[2] + ' 分';
    m = rx(/^(\d+)m (\d+)s/, s);
    if (m) return m[1] + ' 分 ' + m[2] + ' 秒';
    m = rx(/^(\d+)\.(\d+)s/, s);
    if (m) return m[1] + '.' + m[2] + ' 秒';
    m = rx(/^(\d+)s/, s);
    if (m) return m[1] + ' 秒';
    return null;
  }
  // 返回译文；null 表示未识别（含英文未知词）
  function tr(t) {
    if (has(W, t)) return W[t];
    if (t.charAt(0) === '+' || t.charAt(0) === '−') {
      if (t.charAt(1) === CUR) return t.slice(-7) === ' CAUGHT' ? t.slice(0, -6) + '已回收' : t;
      return null;
    }
    if (t.charAt(0) === CUR) return t; // 纯金额（如补发射台价格）原样
    if (t.indexOf('BUILDING ') === 0) {
      const d = dtime(t.slice(9));
      if (d) return '建造中 ' + d;
    }
    const dt = dtime(t);
    if (dt) return dt;
    let m = rx(/^CATCH (\d+)%/, t);
    if (m) return '回收率 ' + m[1] + '%';
    m = rx(/^PAD (\d+)/, t);
    if (m) return '发射台 ' + m[1];
    m = rx(/^P(\d+)/, t);
    if (m) return '台 ' + m[1];
    m = rx(/^(\d+)\/(\d+) PAX/, t);
    if (m) return m[1] + '/' + m[2] + ' 乘客';
    if (rx(/^[\d.,\/: %+\-−]+/, t)) return t; // 纯数字/进度串（如 1/9、0/4）
    return null;
  }
  const misses = [];
  function text(raw) {
    const s = String(raw == null ? '' : raw);
    const t = s.trim();
    if (!t) return s;
    const r = tr(t);
    return r == null ? s : r;
  }
  function note(raw) {
    const t = String(raw == null ? '' : raw).trim();
    if (!t) return text(raw);
    const r = tr(t);
    if (r == null) {
      if (misses.indexOf(t) < 0 && misses.length < 50) misses.push(t);
      return text(raw);
    }
    return r;
  }
  const SAMPLES = [
    ['GATE', '闸口'], ['FACTORY', '工厂'], ['CARGO', '货物'], ['PARTS', '零件'], ['PLANT', '加工厂'], ['STAGES', '展台'],
    ['TERMINAL', '航站楼'], ['LANDING PAD', '着陆平台'], ['LAUNCH PAD', '发射台'], ['LANDING ZONE', '着陆区'],
    ['MASS DRIVER', '质量投射器'], ['2 KM LONG', '长 2 KM'], ['40 KM OFFSHORE', '40 KM 海上'],
    ['CRATER FIELD', '环形山场'], ['DUNE FIELD', '沙丘场'], ['+ PAD', '+ 发射台'], ['PAD', '发射台'], ['PAD 1', '发射台 1'],
    ['P1', '台 1'], ['PAX', '乘客'], ['READY', '就绪'], ['LANDED', '已到港'], ['FULL', '满载'], ['IDLE', '空闲'],
    ['NOT BUILT', '未建造'], ['BUILDING 45s', '建造中 45 秒'], ['BUILDING 1m 05s', '建造中 1 分 05 秒'],
    ['BUILDING 2h 03m', '建造中 2 时 03 分'], ['CATCH 64%', '回收率 64%'], ['8s', '8 秒'], ['3.4s', '3.4 秒'],
    ['12s', '12 秒'], ['1m 05s', '1 分 05 秒'], ['2h 03m', '2 时 03 分'], ['1/9 PAX', '1/9 乘客'], ['1/9', '1/9'], ['0/4', '0/4'],
    ['CAUGHT', '已回收'], ['BUILDING 3m 05s', '建造中 3 分 05 秒'], ['CATCH 75%', '回收率 75%'], ['PAD 2', '发射台 2'], ['P3', '台 3'], ['3/9 PAX', '3/9 乘客'], ['1h 02m', '1 时 02 分'], ['450/99', '450/99']
  ];
  return { WORDS: W, text: text, note: note, SAMPLES: SAMPLES, misses: misses };
})();

// ===== D11 设置面板（全中文；滑条百分比沿用既有半角 % 口径）=====
const SETTINGS = {
  TITLE: '设置', BACK: '返回', ENTRY: '设置',
  MUSIC: '音乐', SOUND: '音效', VIBRATION: '震动', SAVER: '省电模式',
  ON: '开启', OFF: '关闭', MUTED: '已静音', PAUSED_SAVER: '已暂停 · 省电模式',
  SAVER_NOTE: '开启后暂停音乐与部分提示', NO_VIBRATE: '此设备不支持震动',
  FOOT: '更改立即生效并自动保存',
  PCT: function (n) {
    n = +n;
    if (n !== n) n = 0;
    return Math.round(Math.max(0, Math.min(100, n))) + '%';
  },
  SAMPLES: [
    ['设置', '设置'], ['返回', '返回'], ['音乐', '音乐'], ['音效', '音效'], ['震动', '震动'],
    ['省电模式', '省电模式'], ['开启', '开启'], ['关闭', '关闭'], ['已静音', '已静音'],
    ['已暂停 · 省电模式', '已暂停 · 省电模式'], ['开启后暂停音乐与部分提示', '开启后暂停音乐与部分提示'],
    ['此设备不支持震动', '此设备不支持震动'], ['更改立即生效并自动保存', '更改立即生效并自动保存']
  ]
};

module.exports = {
  TAB_LABELS: TAB_LABELS,
  CARD_LABELS: CARD_LABELS,
  CARD_UNITS: CARD_UNITS,
  CARD_BENS: CARD_BENS,
  UNLOCK_COPY: UNLOCK_COPY,
  UNLOCK_TIPS: UNLOCK_TIPS,
  TIPS: TIPS,
  TIER_NAMES: TIER_NAMES,
  THEME_NAMES: THEME_NAMES,
  REL: REL,
  RESEARCH: RESEARCH,
  SHEET: SHEET,
  ORBIT: ORBIT,
  ATRIUM: ATRIUM,
  RECOVERY: RECOVERY,
  SHOP: SHOP,
  ORDERS: ORDERS,
  ORDER_CLIENTS: ORDER_CLIENTS,
  STARMAP: STARMAP,
  OVERLAY: OVERLAY,
  MILESTONES: MILESTONES,
  SETTINGS: SETTINGS,
  tabLabel: tabLabel,
  cardLabel: cardLabel,
  cardUnit: cardUnit,
  cardBen: cardBen,
  unlockCopy: unlockCopy,
  needText: needText,
  levelWord: levelWord,
  tierName: tierName,
  themeName: themeName,
  tipText: tipText
};

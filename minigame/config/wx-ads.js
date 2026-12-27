'use strict';
// 微信广告位配置（M1-5）：把 config/ads-placements.js 的 46 个激励位（原版 45 + 新增 orbit_cal_double）映射到 4 个激励视频广告位桶，
// 插屏仅保留 active_play（app_open 为原版启动补偿位，微信无对应能力，M1 不启用）。
// adUnitId 留空 => platform/ads.js 自动走 Mock 通道；流量主开通后在 MP 后台创建广告位并回填即可切真位，
// 发奖逻辑、触发点、每日上限均不变。
//
// 桶划分（仅影响用哪个广告位加载，不改奖励数值）：
//   boost   - 场景增益/加速类（x2 收入、合约/快车道/点击增益、研究/建造/扩建/扫描/远征/燃料减时）
//   general - 常规经济类（离线双倍、合约双倍、每日奖励双倍、商店现金、虫赏、转盘金币、声望、飞行）
//   high    - 高价值/稀有类（宝石、船员包、猎头、周赛、高分票、机构玩法）
//   offer   - 赛季/地图事件/世界竞技/部族/信号搜寻/海底链路等活动向激励位

var AD_UNITS = {
  boost: { rewarded: '' },
  general: { rewarded: '' },
  high: { rewarded: '' },
  offer: { rewarded: '' }
};

// 插屏广告位：值留空 => Mock 通道；仅 active_play 启用
var INTERSTITIAL_UNITS = {
  active_play: ''
};

// 45 个激励位 -> 广告位桶（键集合与 config/ads-placements.js REWARDED 完全一致，由 platform-mock-run 校验）
var PLACEMENT_BUCKET = {
  offline_double: 'general',
  income_boost: 'boost',
  boost_jobs: 'boost',
  boost_cool: 'boost',
  boost_tap: 'boost',
  shop_gems_ad: 'high',
  shop_cash_ad: 'general',
  cards_crew_pack: 'high',
  headhunt_free: 'high',
  bug_bounty: 'general',
  job_double: 'general',
  research_ad: 'boost',
  daily_double: 'general',
  train_bonus: 'general',
  certificate_ad: 'boost',
  site_build_ad: 'boost',
  expand_ad: 'boost',
  scan_ad: 'boost',
  wheel_gold: 'general',
  cup_prize_x2: 'high',
  highshot_tickets: 'high',
  terraform_ad: 'high',
  discovery_ad: 'high',
  expedition_ad: 'boost',
  world_key: 'offer',
  world_stress_x2: 'offer',
  world_ticket: 'offer',
  world_season_x2: 'offer',
  world_clanwar: 'offer',
  clan_week_x2: 'offer',
  clan_chest_x2: 'offer',
  clash_retry: 'offer',
  clash_access: 'offer',
  clash_zero_days: 'offer',
  season_xp: 'offer',
  season_refresh: 'offer',
  season_double: 'offer',
  season_free_ad: 'offer',
  map_event_drop_x2: 'offer',
  map_event_out: 'offer',
  map_event_final_x2: 'offer',
  link_live_x2: 'offer',
  hunt_vault_x2: 'offer',
  hunt_trace: 'offer',
  flight_fuel: 'boost',
  // 本作新增（D2 星轨校准）：每日首通双倍星图点 → 常规经济类（general，沿用原版 4 桶映射）
  orbit_cal_double: 'general'
};

var RULES = {
  // 激励视频：原版 services/ads.js 只有并发锁（同一时刻仅允许 1 个广告），无播放冷却；保留字段供后续调节。
  rewardedCooldownMs: 0,
  // 插屏：原版 services/ads.js 的 Ge = 30000ms（30 秒内不重复展示）；节奏编排另由 M4 按原 interstitials 规则接入。
  interstitialCooldownMs: 30000,
  dailyReset: 'local-day',
  maxConcurrent: 1
};

var MOCK = {
  // 无广告位 id 或宿主无 wx.createRewardedVideoAd 时自动走 Mock
  outcome: 'completed', // completed | dismissed | load-failed | show-failed | interrupted
  rewardDelayMs: 600,
  interstitialOutcome: 'completed', // completed | show-failed
  interstitialDelayMs: 300,
  interstitialCooldownMs: 30000
};

module.exports = {
  ENABLED: true,
  AD_UNITS: AD_UNITS,
  INTERSTITIAL_UNITS: INTERSTITIAL_UNITS,
  PLACEMENT_BUCKET: PLACEMENT_BUCKET,
  RULES: RULES,
  MOCK: MOCK
};

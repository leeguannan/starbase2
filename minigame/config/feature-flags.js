// D15 功能解锁总开关（纯对象，零 DOM / BOM 依赖；仅本文件为解锁策略的唯一来源）
// 上线态：unlockAllFeatures 已切为 false，启用「随货舱 / 着陆场进度解锁」；验证脚本可临时注入 testFlags 覆盖。
module.exports = {
  // 上线默认：底栏入口与商店内船员抽卡页签按建造进度解锁（验证脚本需常开态时显式注入 testFlags.unlockAllFeatures=true）
  unlockAllFeatures: false,
  // 仅当 unlockAllFeatures === false 时生效：订单随「货舱建成」开放；如需订单独立常开改为 false
  unlockOrdersWithCargo: true,
  // 仅当 unlockAllFeatures === false 且首次解锁船员抽卡时：幂等赠送的免费初级船员包数量
  welcomePacksOnCrewUnlock: 2,
  // D16 广告总开关：当前无真实广告位 ID，默认关闭（不请求广告、不触发 Mock 假观看发奖、UI 隐藏全部看视频入口）。
  // 未来在 config/wx-ads.js 填入真实广告位 ID 后改 true 即可恢复全部入口。
  enableAds: false
};

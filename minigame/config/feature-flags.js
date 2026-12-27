// D15 功能解锁总开关（纯对象，零 DOM / BOM 依赖；仅本文件为解锁策略的唯一来源）
// 上线前：把下面 unlockAllFeatures 由 true 改为 false，即启用「随货舱 / 着陆场进度解锁」。
module.exports = {
  // 当前测试阶段默认常开：全部底栏入口与商店内船员抽卡页签直接开放，不自动赠送欢迎包（保持既有抽卡测试基线）
  unlockAllFeatures: true,
  // 仅当 unlockAllFeatures === false 时生效：订单随「货舱建成」开放；如需订单独立常开改为 false
  unlockOrdersWithCargo: true,
  // 仅当 unlockAllFeatures === false 且首次解锁船员抽卡时：幂等赠送的免费初级船员包数量
  welcomePacksOnCrewUnlock: 2
};

# D2-A 玩法 A「星轨校准」UI 切片报告（入口红点 + 面板 + 撤销/提示/跳过 + 双倍广告 + venue 挂载）

| 项 | 内容 |
|---|---|
| 日期 | 2026-12-26 下午 |
| 起因 | 用户指示「真机最后再做，请你继续推进功能开发」——在 D3 与 D2 核心模块之后，继续推进方案 §4.2 玩法 A 的 **UI 切片**（上一个切片遗留的：入口/红点、独立面板、触控网格、撤销/提示、跳过、`orbit_cal_double` 广告位、venue 挂载） |
| 结论 | **PASS（Node 模块 + Chrome 包内 venue 沙箱）**：① `venue.js` 升 **`d2-venue-1`**，把 `orbit-puzzle.js` 服务挂到 `venue`（`OH.orbit` 诊断接缝、`snapshot().services.orbitCal`、`meta.orbitCal` 读档/`persistSave('orbit')` 落盘、`orbit_cal_double` 走既有广告层 Mock 通道）。② `ui-layer.js` 新增：主面板信息行「星轨」入口（46×22，每日未完成时右上红点）、「星轨校准」独立面板（选关视图中每日题卡 + 6×6 宫格 30 关；游玩视图中发射台/轨道舱/镜面/光束折线逐格绘制、点按翻转、重置/撤销/提示/跳过、结算行；每日通关后「看视频双倍 +30」），命中新增 `orbitEntry/orbitDailyStart/orbitDouble/orbitLevel/orbitCell/orbitReset/orbitUndo/orbitHint/orbitSkip/orbitNext/orbitList`，面板打开时底部五页导航不高亮、提示条与页签/升级卡隐藏。③ `orbit-puzzle.js` 新增 `solveFrom(level, rots)`（任意朝向最短解 BFS）、`undo()`、`hint()`、`canUndo`，服务 `module.exports` 不变地兼容旧测试。④ `orbit_cal_double`（perDay=1）并入 `config/ads-placements.js`（**46 激励 / 27 perDay / 2 插屏**，保留原版 45/26/2 校验并导出 `ORIGINAL_*/EXTRA_KEYS`）。⑤ 测试：`venue-run.mjs` **59/59 PASS**（新增 `d2.uiOrbit`，覆盖入口→选关→每日题提示步进最优解→结算→双倍 Mock→选关→第 1 关撤销/重置/提示/下一关/跳过→锁关拒绝→关闭红点熄灭→重载续档→375×667 自适应，8 张截图），`d2-orbit-puzzle-run.mjs` **15/15**（新增 `module.undoAndHint`），`platform-mock-run.mjs` **83/83**（计数 46/27/2）。⑥ 其余回归全过：`numeric-baseline` 18/18、`d3-reliability-run` 18/18、`orig-scene-run` 17/17、`scan` 15/15（主包 **1,592.7 KB** / 4,096 KB，2 MB 目标余量 455.3 KB）、`harness-run` 6/6（单独重跑）、`money-test` PASS。⑦ 预览码 15:06 按最终包重生成（main 3,454,191 B / total 3,454,722 B / 分包 531 B，QR 46,659 B）。⑧ 真机未验证（用户明确后置） |
| 改动文件 | `minigame/js/gameplay/orbit-puzzle.js` 25,871 B `e289fefbfd18c7f1` · `minigame/js/stage/ui-layer.js` 106,818 B `4b82d9da3f056612` · `minigame/js/stage/ui-i18n.js` 11,857 B `24c4ace428a0a3d1` · `minigame/js/stage/venue.js` 36,104 B `7cf3363cd3e8246c` · `minigame/config/ads-placements.js` 7,240 B `301640784f07cd9d` · `minigame/config/wx-ads.js` 3,675 B `20a2af41fa9cc8a8` · `minigame/js/platform/ads.js` 25,092 B `c6d79755eaeaf7ad`（仅注释） · `scripts/m1/gen-ads-config.mjs` 5,879 B `6f255ae0ad55e941` · `scripts/verify/{venue-run.mjs 151,357 B `32a713c51363a226`, d2-orbit-puzzle-run.mjs 42,938 B `c26d272b7a31a16f`, platform-mock-run.mjs 42,319 B `4c9f408ad8225249`}` · `minigame/js/orig/bundle.js` **未改动**（374,220 B `69b5c1c9c69556b7`，55 条补丁） |

> 口径：sha256 前 16 位十六进制；大小单位 B。`bundle.js` 本轮零改动，原版逻辑/数值/存档透传 53→55 补丁保持上一轮状态。

> **后续变更（2026-12-26 下午，D2-B 星港观景台核心切片）**：`orbit-puzzle.js` 增 `spend(amount)`（**26,612 B** `e838a62148974c01`）——星图点已有消耗出口（观景台 `buy()` 经 `orbit.spend` 原子扣点）；新增 `minigame/js/gameplay/atrium.js`（16,222 B）、bundle 第 56 补丁透传 `meta.atrium`（**374,785 B** `ed2f9a8d2be6f62d`）、`venue.js` 升 **`d2-venue-2`**（38,034 B `f5d3c4ae33741992`）并挂 `atrium` 服务；`venue-run.mjs` **60/60**（+`d2.atriumService`，154,820 B `d6a70b1df83425d3`）、`d2-atrium-run.mjs` **12/12**、`d2-orbit-puzzle-run.mjs` 15/15、`platform-mock-run` 83/83、`d3` 18/18、`numeric-baseline` 18/18、`orig-scene-run` 17/17、`scan` 15/15（主包 **1,611.7 KB**）、`harness-run` 6/6、`money-test` PASS；**预览码 15:23（当时最新）**（main 3,479,677 B / total 3,480,208 B / 分包 531 B，QR 46,764 B），取代下文所有旧预览码；观景台本轮**无 UI**（入口/面板留待下一片）。详见 `docs/D2-B-星港观景台核心模块报告.md`。
> **后续变更（2026-12-26 傍晚，D2-B 观景台 UI 切片 + 真机顶部胶囊避让）**：① **真机顶部胶囊避让**（按用户真机截图：顶部文字/现金被微信胶囊遮挡）：`platform/env.js`（12,373 B `33b5871b48f57f0b`）`getWindowInfo()` 新增 `menuButton`（`wx.getMenuButtonBoundingClientRect()` 合法性校验，非法/null）；`stage/ui-layer.js`（125,676 B `4e7d26c95d88d9dd`）`hudTop = max(safeTop, capsule.bottom + 4)`（`CAP_GAP=4`、`layout.capsuleBottom`、`snapshot().ui.capsule`、`resize` 第 5 参），`venue.js`（`d2-venue-2`，38,959 B `fda4b6a158ea0fa6`）透传并在 resize 时重读 `env.getWindowInfo()`；无胶囊能力回退原 `safeTop`；截图中的「已连接/展开」黑条为微信真机调试 vConsole 浮层（不属本包）；② **观景台 UI 切片**：`ui-i18n.js` 增 `ATRIUM` 文案组（13,244 B `399b24067ec0314b`）；`ui-layer.js` 主面板信息行「星轨」左侧新增「观景台」入口（46×22，无红点），观景台面板含标题+星图点、当前称号/收藏、5 槽位页签、物品行（已摆放/摆放/购买 N/星图点不足/未达成）、清空、底部主题进度与 3 秒短消息；已拥有→摆放、未拥有→购买（沿用 `atrium.buy → orbit.spend` 先扣后落库）；`venue.js` 挂 `atrium`/`onAtrium` 诊断；③ 测试：`venue-run.mjs` **62/62 PASS**（+`d2.uiAtrium` 16 步 + `ui.capsule` 3 视口，187,706 B `c3007deacd9ebf0c`；新增入口使既有 hits 预期整体 +1，未弱化断言），`d2-atrium-run` 12/12、`d2-orbit-puzzle-run` 15/15、`d3-reliability-run` 18/18、`platform-mock-run` 83/83、`numeric-baseline` 18/18、`orig-scene-run` 17/17、`scan` 15/15（主包 33 文件 **1,672,614 B = 1,633.4 KB**，2 MB 目标余量 414.6 KB，总包 1,633.9 KB）、`money-test` PASS、`harness-run` 6/6（单独跑）；**预览码 16:30**（main 3,509,079 B / total 3,509,610 B / 分包 531 B，QR 46,865 B）；`bundle.js` 未改（56 补丁 374,785 B `ed2f9a8d2be6f62d`）、`atrium.js`/`orbit-puzzle.js` 未改。详见 `docs/D2-B-星港观景台UI切片报告.md`。
> **后续变更（2026-12-26 晚，D4 回收场扩展核心切片）**：新增 `minigame/js/gameplay/recovery-site.js`（9,856 B `aa8b22f5b6fcb0d0`）——2 回收场（海上回收船默认 / 沙漠回收场现金 30,000 解锁）、维修 10 秒（时间戳 `repairUntil`，离线/切后台继续计时）、`onMiss`（已建着陆场且未命中触发，维修中再 miss 不延长）、`paused()`、`unlock`（先校验现金后扣 `sim.state.cash`）、`use`（已解锁才可切换）、`normalize`（坏档/旧档回默认海上）；bundle 升 **59 条补丁（375,140 B `48b17035cef2cfb5`）**（第 57 条：sim 助推器 miss 钩子 `OH.recMiss` 仅实时 tick 且 `built` 时触发；第 58 条：自动发射 rollout 前置 `OH.recPaused` 门禁；第 59 条：`wu()` 白名单透传 `meta.recovery`）；`venue.js` 升 **`d4-venue-1`**（40,634 B `37b914a9c826ccf2`）挂 `recovery` 服务（`OH.recMiss/OH.recPaused/OH.recovery`、`snapshot().services.recovery`、`recoveryDirty → persistSave('recovery')`；本轮无 D4 UI）；新增 `d4-recovery-run.mjs`（35,464 B `bcff2f63e009c85a`）**16/16 PASS**（模块 9 + bundle 7）；全量回归：`venue-run` **63/63**（+`d4.recoveryService`）、`numeric-baseline` 18/18（bundle 零数值影响）、`d3-reliability-run` 18/18、`d2-atrium-run` 12/12、`d2-orbit-puzzle-run` 15/15、`platform-mock-run` 83/83、`orig-scene-run` 17/17、`scan` 15/15（主包 34 文件 **1,684,500 B = 1,645.0 KB**，2 MB 目标余量 403.0 KB，总包 1,645.5 KB）、`money-test` PASS、`harness-run` 6/6（单独跑）；**预览码 16:48**（main 3,523,968 B / total 3,524,499 B / 分包 531 B，QR 46,152 B）；`ui-layer.js`/`ui-i18n.js`/`env.js`/`atrium.js`/`orbit-puzzle.js`/`launch-reliability.js` 未改。详见 `docs/D4-回收场扩展核心模块报告.md`。
> **后续变更（2026-12-26 傍晚，D4 回收场 UI 切片）**：`ui-i18n.js` 升 **15,021 B** `95a7361be803637f` 新增 `RECOVERY` 文案组（回收场 / 维修中 Ns / 进度环 / 状态行 / 图鉴 / 四态按钮 / 维修说明 / 顶部横幅 / 短消息 / 完成与失败提示）；`ui-layer.js` 升 **148,245 B** `b4b9c65603ff0af4` 新增信息行「回收场」入口（46×22，位于「观景台」左侧，维修中显示 `维修Ns` 警示色）与回收场面板（现金 chip 走 `core/money.js`、维修进度环与状态行、2 站点图鉴（海上回收船 / 沙漠回收场）、使用中/切换/解锁金额/现金不足 四态按钮、解锁行始终可点并在现金不足时提示「还差 $…」、3 秒短消息），顶部非模态横幅（维修中常驻带进度条、维修完成 3 秒、与 D3 失败提示错开 40px），发射塔信息行与收起态「维修中，暂停发射（剩余 N 秒）」文案；`signature()`/`snapshot()` 增 `recovery`/`recoveryEntry`/`recoveryMsg`/`recBanner` 与 `stats.recoveryOps`；375×667 适配与坏档回退；`venue.js` 升 **`d4-venue-2`**（**41,058 B** `6690a3aab17e2713`）传 `recovery`/`onRecovery`（`diag.ui.recoveryOps/lastRecovery`）；`venue-run.mjs` 升 **221,277 B** `0b605deaae375e09` 新增 **`d4.uiRecovery`**（11 步 / 13 子条件全真，11 张 `artifacts/m1/venue-d4-recovery-*.png` 人工复查）→ **64/64 PASS**（新增入口使既有 hits 预期整体 +1，未弱化断言）；全量回归：`d4-recovery-run` 16/16、`numeric-baseline` 18/18、`d3-reliability-run` 18/18、`d2-atrium-run` 12/12、`d2-orbit-puzzle-run` 15/15、`platform-mock-run` 83/83、`orig-scene-run` 17/17、`scan` 15/15（主包 34 文件 **1,709,270 B = 1,669.2 KB**，2 MB 目标余量 378.8 KB，总包 1,669.7 KB）、`money-test` PASS、`harness-run` 6/6（单独跑）；**预览码 17:24**（main 3,554,951 B / total 3,555,482 B / 分包 531 B，QR 47,098 B）；`bundle.js`（59 补丁 375,140 B `48b17035cef2cfb5`）/`recovery-site.js`/`build-orig.mjs`/`env.js`/`atrium.js`/`orbit-puzzle.js`/`launch-reliability.js` 未改。**偏差**：回收船/起伏/沙尘场景美术未做（留待 M2 视觉层）、无解锁确认弹窗、横幅用「剩余 N 秒」；**未验证**：真机（后置）、云存档真实后端、真实广告位。详见 `docs/D4-回收场UI切片报告.md`。
> **后续变更（2026-12-26 傍晚，D5 订单面板）**：底部导航「订单」由灰盒占位改为真实订单面板（只读）：每站 5 个客户订单（状态 / 客户名 / 需求 / 进度 / 奖励，行高 56–96 自适应），完成自动结算自动到账（本局有 momentLog 记录显示「已结算 <实际现金> · 宝石 +N · 用时」，重载后无记录只显示「已结算 · 宝石 +N」不回填估算），进行中/待开始显示「预计奖励 … · 宝石 +N」，全部完成底注变「本站订单已全部完成，可迁往下一站。」；`ui-i18n.js` 升 **23,552 B** `ab85ea7a0d60acab`（`ORDERS` 文案组 + `ORDER_CLIENTS` 35 个客户全量中文：首站 5 + `clientsByTier` 2–5 20 + `tierClients` 兜底 10 + `tipText()` 8 类订单提示汉化）；`ui-layer.js` 升 **161,282 B** `da0c163848d2656d`（`groupInt/origMeta/ordersAvailable/ordersModel/drawOrders`、`openPanel('orders')`、导航「订单」切面板并与科研/星轨/观景台/回收场单例互斥、再次点击收起、点「发射」关闭、`snapshot().ui.orders`）；`venue.js` 升 **`d5-venue-1`**（41,058 B `d00a8f6cca590e34`，仅版本号）；`venue-run.mjs` 升 **255,358 B** `65ebf9ace0d79f2b` 新增 `d5.uiOrders`（11 步主流程 + 原版 completeJob 真实结算）与 `d5.ordersI18n` → **66/66 PASS**（既有 hits 断言不变）；其余回归 `d4-recovery-run` 16/16、`numeric-baseline` 18/18、`d3-reliability-run` 18/18、`d2-atrium-run` 12/12、`d2-orbit-puzzle-run` 15/15、`platform-mock-run` 83/83、`orig-scene-run` 17/17、`scan` 15/15（主包 34 文件 **1,730,838 B = 1,690.3 KB**）、`money-test` PASS、`harness-run` 6/6（单独跑）；预览码 **18:03**（main 3,581,617 B / total 3,582,148 B / 分包 531 B，QR 46,127 B `55ab75b441d79df7`，仅落盘）；详见 `docs/D5-订单面板报告.md`。
> **后续变更（2026-12-26 晚间，D6 商店与广告激励中心）**：底部导航「商店」由灰盒占位改为真实面板（原版 Shop 的免费与广告激励部分，**不含内购**）：4 行——每日宝石（`OC.META.shop.dailyGems` 3，每本地自然日 1 次，领取记录 `meta.flags.shopDaily = {day,at}` 随主存档落盘）、视频宝石（`shop_gems_ad`，8 宝石 × 3 次/日）、视频现金（`shop_cash_ad`，5 分钟收益 × 3 次/日，奖励 `floor(max(150 × rM(tier), cashPerSec × 300))`，tier1 下限 150,000）、收入增益 ×2（`income_boost`，原版无每日上限，+300 秒 / 最多叠加 1200 秒，写 `meta.boosts.adLeft` 后调原版 `Tu()` 重算 `el.econBX = 2`）；广告走既有 `platform/ads` Mock 通道（`rewarded` 才发奖，`cap`/`full`/`claimed` 拒绝且不再触发广告，加载中后三行按钮「广告加载中…」不可点）；新增 `minigame/js/gameplay/shop.js`（**10,249 B** `fb016a812c0caa38`）；`scripts/m1/build-orig.mjs` 升 **31,438 B** `43678d4304f3ec8f`（exportTail 增导出 `Tu`）并重建 `bundle.js` 升 **375,323 B** `dd4253d475a68bf4`（仍 59 条补丁、residual 全 0）；`ui-i18n.js` 升 **25,837 B** `4ef7c782f410fd25`（`SHOP` 文案组 34 键）；`ui-layer.js` 升 **176,468 B** `76376d2f5cbdd1df`（`shopAvailable/shopSnap/requestShopAd/shopModel/drawShop`、`openPanel('shop')`、`snapshot().ui.shop/shopBusy/shopMsg` 与 `stats.shopOps`、导航「商店」切面板与单例互斥）；`venue.js` 升 **`d6-venue-1`**（**44,302 B** `6498e1d15fc562a3`，挂 `shop` 服务与 `OH.shop` 诊断接缝、`snapshot().services.shop`、`shopDirty → persistSave('shop')`）；`venue-run.mjs` 升 **288,792 B** `64ed73392856aab0`（新增 `d6.uiShop` 9 步 + 公式直调与 `d6.shopI18n`；既有 `ui.greyboxNav` 改点仍占位的「星图」）→ **68/68 PASS**（9 张 `artifacts/m1/venue-d6-shop-*.png` 人工复查）；其余回归 `d4-recovery-run` 16/16、`numeric-baseline` 18/18、`d3-reliability-run` 18/18、`d2-atrium-run` 12/12、`d2-orbit-puzzle-run` 15/15、`platform-mock-run` 83/83、`orig-scene-run` 17/17、`scan` 15/15（主包 36 文件 **1,761,985 B = 1,720.7 KB**，2 MB 目标余量 327.3 KB）、`money-test` PASS、`harness-run` 6/6（单独跑）；预览码 **18:42**（main 3,623,137 B / total 3,623,668 B / 分包 531 B，QR 46,787 B `8f48fe55dcf06cc9`，仅落盘）；**偏差**：不含内购 SKU、未做 `boost_jobs/boost_cool/boost_tap`、`income_boost` 无每日上限（原版口径）、390×844 行高上限 96 留白；详见 `docs/D6-商店与广告激励报告.md`。
> **后续变更（2026-12-26 晚间，D7 研发核心模块）**：新增 `minigame/js/gameplay/research.js`（**21,749 B** `7204777981ac118e`）——原版 `OC.META.research` **11 项基础研发**（general 3 / ingress 2 / compute 3 / thermal 3，满级 50）+ 5 研发槽位（按序宝石解锁 30/150/400/1000）+ 成本（300 秒收入两位有效数字向上封顶、首次免费）+ 时长（`researchTimeMult`）+ 计时/离线结算 + 宝石加速（`ceil(剩余/60) × 1`）+ 视频减时（`research_ad` 1800 秒，剩余≤1800 直接完成）+ 修正器聚合（6 位小数，写 `meta.mods` 后调原版 `Tu()`）；存档写 `meta.flags.lab = {v:2, levels, slots, rocket*}`（`wu()` flags 透传，**bundle 未改**仍 59 补丁 375,323 B `dd4253d475a68bf4`）；`venue.js` 升 **`d7-venue-1`**（**47,496 B** `459a508b84ea2a33`）挂 `research` 服务（`OH.research`、`snapshot().services.research`、帧循环 `research.tick()`、`researchDirty → persistSave('research')`）；新增 `scripts/verify/d7-research-run.mjs`（**36,188 B** `e52715d4fc8c16e8`）**18/18 PASS**（模块 14 + bundle 集成 4）；**本轮无 UI**（科研面板仍为 D3 单科技）；全量回归：`venue-run` **68/68**、`d4-recovery-run` 16/16、`numeric-baseline` 18/18、`d3-reliability-run` 18/18、`d2-atrium-run` 12/12、`d2-orbit-puzzle-run` 15/15、`platform-mock-run` 83/83、`orig-scene-run` 17/17、`scan` 15/15（主包 36 文件 **1,786,928 B = 1,745.0 KB**，2 MB 目标余量 310,224 B）、`money-test` PASS、`harness-run` 6/6（单独跑）；**预览码 19:04**（main 3,655,175 B / total 3,655,706 B / 分包 531 B，QR 48,133 B `bcb1dc97a6984805`，仅落盘）；详见 `docs/D7-研发核心模块报告.md`。
> **后续变更（2026-12-26 晚间，D7 研发 UI 面板）**：底部导航「科研」由 D3 单科技升级为原版研发完整面板：5 页签（通用/工厂/货舱/发射塔/可靠性；原版 bundle 注入的 rocket 页签留待 D8，UI 过滤不显示）、5 槽位条（槽位 1 恒开；槽位 2–5 按序宝石 30/150/400/1000 解锁）、选中槽位详情卡（进度条/剩余时间/「减 30 分 · 剩 n/6」/「完成 · N 宝石」）、11 项基础研发行（名称 / LV x / 50 · 效果 当前→下一级 / 成本·时长 / 免费研发·研发 $ · 研发中·已满级·现金不足）、3 秒消息与底注；**宝石加速**双击确认（首击武装 4 秒、0.18 秒防抖 too-soon、武装中「再点确认」、过期自动解除；宝石不足时按钮常显「完成 · N 宝石」置灰并提示「宝石不足：需要 N 宝石，还差 M」）；**视频减时**经 research_ad（每日 6 次 Mock）仅在 rewarded 且同槽同 run 时 adCut，关闭不发奖不扣次（「广告未看完，未减免研发时间。」），加载中「加载中…」不可重复点；**解锁槽位**全屏模态确认（取消/支付 N 宝石，弹窗期间 hits 仅 2）；可靠性页签复用 D3 内容（toastTech 仍直达）；`ui-i18n.js` 升 **31,705 B** `8f7133cec546cc8e`（`RESEARCH` 文案组并导出）；`ui-layer.js` 升 **218,092 B** `9fd7f0d7fa705c7c`（`labTab/resTabIds/drawResChrome/drawResearch/drawResearchConfirm/requestResearchAd`、`snapshot().ui.research/researchBusy/researchMsg/researchSkipArm/lab`、`stats.researchOps`）；`venue.js` 升 **`d7-venue-2`**（**49,276 B** `73038d51481a1e9d`，接入 `research/onResearch/researchAdInfo/researchAd`）；`venue-run.mjs` 升 **342,640 B** `a1a9c9771fa86e8e`（新增 `d7.uiResearch` 18 子项 + `d7.researchI18n`，D3 命中 `7→12`）→ **70/70 PASS**、11 张 `venue-d7-research-*.png`；`bundle.js` / `build-orig.mjs` / `research.js` 未改；全量回归 `d7-research-run` 18/18、`d4-recovery-run` 16/16、`numeric-baseline` 18/18、`d3-reliability-run` 18/18、`d2-atrium-run` 12/12、`d2-orbit-puzzle-run` 15/15、`platform-mock-run` 83/83、`orig-scene-run` 17/17、`scan` 15/15（主包 1,836,200 B = 1,793.2 KB，2 MB 余量 260,952 B）、`money-test` PASS、`harness-run` 6/6（单独跑）；**预览码 19:56**（main 3,721,632 B / total 3,722,163 B / 分包 531 B，QR 47,386 B `992108e31ea6d7b9`，仅落盘）；详见 `docs/D7-研发UI面板报告.md`。
> **后续变更（2026-12-26 晚间，D8 火箭研发页签）**：科研面板接入原版 bundle 注入的「火箭」页签并居首（6 页签：火箭/通用/工厂/货舱/发射塔/可靠性），实现 8 艘太阳系火箭（麻雀/红隼/苍鹭/神鹰/信天翁/凤凰/猎户座/旅行者）× 4 部件（鼻锥/尾翼/隔热罩/引擎）、MK1..MK5（等级 0..4）、射程百分比（`pctAt`：麻雀鼻锥 +12.2%、隔热罩 +30%，<10 两位小数 / ≥10 一位小数）、锁定/解锁、圆点/箭头选火箭与「设为执飞」（`flyRocket` 写 `flags.lab.rocket`）、部件研发/宝石加速/视频减时复用 D7 槽位；`flags.lab` 镜像到 `OH.storage` 键 `starharbor.save.scr.lab` 且内容变化时调用 `OC.rocketTech.invalidate()`，头卡射程 = `START_KM(40) × OC.rocketTech.height(id)`（40 / 45 / 550 / 6500 / 1.7B KM）。修正 `ui-layer.js` 选中未解锁火箭时误显示空槽位详情卡的 UI 缺陷（`hideDetail` 加 `!m.rocket.unlocked`）。实测：`d8-rocket-run` **15/15**、`venue-run` **72/72**（含 `d8.uiRocket` 18 子条件 / `d8.rocketI18n` / `d7.uiResearch` / `d7.researchI18n`；8 张 `venue-d8-rocket-*.png` 逐张人工复查）、`d7-research-run` 18/18、`d4-recovery-run` 16/16、`numeric-baseline` 18/18、`d3-reliability-run` 18/18、`d2-atrium-run` 12/12、`d2-orbit-puzzle-run` 15/15、`platform-mock-run` 83/83、`orig-scene-run` 17/17、`scan` 15/15（主包 36 文件 **1,868,112 B = 1,824.3 KB**，2 MB 余量 229,040 B）、`money-test` PASS、`harness-run` 6/6（单独跑）；**预览码 21:32**（main **3,760,791 B** / total **3,761,322 B** / 分包 531 B，QR 48,022 B `10e71ef7d3ba0cf6`，仅落盘）。已知限制：bundle 中 `OCG.alt` 从未赋值（`altmap.js` 未进包）→ 实际运行默认仅麻雀解锁/可执飞，其余 7 艘的可用界面/设为执飞仅用临时测试桩验证（重载失效，不改游戏逻辑）；真机未验证（后置）。详见 `docs/D8-火箭研发报告.md`。
> **后续变更（2026-12-26 深夜，D9 星图与迁站）**：新增 `minigame/js/gameplay/altitude.js`（原版航程里程碑纯逻辑：运行时 cO 45 项太阳系 + proxima 30 / alpha 29 子系统归一，meta.alt v3 坏档归一，readyKm/incomeX/submit/40 余 API，无 toFixed）；bundle 重建 63 补丁（cO.techMult/techPart 接 rocketTech 修 HUD 射程口径、Nu() 收入倍率 ×incomeX、wu() 保留归一 meta.alt、落地 submit(h)，导出 cO/moveUp 只导出不调用，numeric-baseline 仍 18/18 容差未改）；venue `d9-venue-1` 安装 OH.altitude/OCG.alt 与落盘/Tu；底部导航第 5 项「星图」由灰盒改为真实面板（概览 rec/n/45/+X%、45 项分页中文里程碑与宝石/下一目标还差 KM、月球/火星/通往比邻星标签、站点只读预告 CAROUSEL→BOARD-01 就绪徽标、无执行按钮）；`d9-altitude-run` 22/22、`venue-run` 74/74（含 d9.uiStarMap/d9.starI18n，旧 ui.greyboxNav 与 D8 altStub 改真实语义）、既有回归全 PASS、scan 15/15（主包 1,962,083 B）、预览码 23:24 仅落盘（main 3,813,871 B / total 3,814,402 B / 分包 531 B，QR 47,738 B `561e8fe68ebc1dd3`）。D8 两条缺口（OCG.alt 未赋值→仅麻雀可执飞；顶栏 HUD KM 恒 40 与科研头卡 550 口径不一致）已解决；高站 tier 2–5 迁站/场景 UI 未接、OCG.star 星系航行未接、真机验证后置，本报告原有结论保留为当时口径。详见 docs/D9-星图与迁站报告.md。
> **后续变更（2026-12-27，D10 场景覆盖层）**：新增 `minigame/js/platform/overlay.js`（虚拟节点宿主：原版 `#callouts` 场景标注 + `#fxl` 飘字，VNode 语义/HTML-lite/qsa/transform toWindow·toWorld/飘字生命周期与 8 条 vfl 上限/hitAt·dispatchHit/snapshot·signature）；bundle 65 补丁（preamble 补真实 `tj/ej/oj`、`ea()` 标注内容→`OH.ovHtml`、命中回调→`OH.ovHit` 透传并记 `_k/_u`、`OH.api` 导出 `hC`；`$b(` 残留 0，数值/公式/存档未改）；`orig-host.js` 默认启用 overlay（`OH.overlay/el/qsa/ovHtml/ovHit`，`opts.overlay===false` 回落占位）；venue `d10-venue-1`（`OH.ovHit→ui.sceneFocus`、5Hz `hC` 刷新槽位、`diag.overlayOps/lastOverlayHit/overlayEvents`、快照 `overlay`）；`ui-layer.js`+`ui-i18n.js` 在 Canvas UI 层按原版 CSS/dltUp 关键帧绘制全中文标注与飘字（场景之上、HUD/面板之下，飘字 30fps 节流），接通场景点按→页签切换/卡片聚焦（UI 命中优先、面板打开不穿透、不购买不落盘）；`d10-overlay-run` 19/19、`venue-run` 76/76（含 `d10.uiOverlay`/`d10.overlayI18n`）、既有回归全 PASS、`numeric-baseline` 18/18 容差未改、`scan` 15/15（主包 2,048,172 B，2 MB 目标余量 48,980 B）、`harness-run` 6/6 单独跑；预览码 00:34 仅落盘（main 3,875,339 B / total 3,875,870 B / 分包 531 B / QR 46,290 B `10e0bc926b977576`），23:24（D9；main 3,813,871 B / total 3,814,402 B / 分包 531 B，QR 47,738 B `561e8fe68ebc1dd3`）为历史口径。本轮不做音效/触感/设置（归 D11）、不做 `bnLead` 引线与 `.crewr`、不做场景滚动/捏合；高站 tier2–5 与 `OCG.star` 仍后置。详见 docs/D10-场景覆盖层报告.md。

---

## 0. 结论

| 项 | 结果 |
|---|---|
| 结论 | **PASS（本地 Chrome 包内 venue 沙箱 + Node；真机未验证）** |
| venue 版本 | `m1-venue-7` → **`d2-venue-1`**（`VENUE_VERSION`） |
| 主包 | 32 文件 **1,630,937 B = 1,592.7 KB** / 4,096 KB（4 MB 硬门禁余量 2,503.3 KB，2 MB 目标余量 455.3 KB）；分包 1 文件 472 B；总包 1,593.2 KB |
| venue 沙箱 | `venue-run.mjs` **59/59 PASS**（旧 58 + 新 `d2.uiOrbit`）；8 张新截图 `artifacts/m1/venue-d2-orbit-*.png`（每张 > 20 KB） |
| 模块 | `d2-orbit-puzzle-run.mjs` **15/15 PASS**（旧 14 + `module.undoAndHint`；约 73 ms） |
| 广告 | `orbit_cal_double`（perDay=1，桶 `general`）已并入配置：**46 激励 / 27 perDay / 2 插屏**；Mock 通道 `d2.uiOrbit` 实测 `ads.used.orbit_cal_double === 1`、`ads.mode === 'mock'` |
| 其余回归 | `platform-mock-run` 83/83、`d3-reliability-run` 18/18、`numeric-baseline` 18/18（包内 bundle 数值不变）、`orig-scene-run` 17/17、`scan` 15/15、`money-test` PASS、`harness-run` 6/6（单独重跑） |
| devtools 预览码 | **15:06** 按最终包重生成：AppID `wxd0a7f1598f38eeaf`，main **3,454,191 B** / total **3,454,722 B** / 分包 531 B；`artifacts/m1/devtools-preview-qr.png` 46,659 B |
| 未验证 | 真机（iOS/Android）未扫码；真机点击/时钟仍沿用 M1-7 结论待扫码确认；云存档真实后端后置；广告真实位（`AD_UNITS`/`INTERSTITIAL_UNITS` 空串走 Mock）后置 |

---

## 1. 规格落地对照（方案 §4.2 玩法 A 本轮相关行）

| 规格项 | 本轮落地 | 状态 |
|---|---|---|
| 入口：主界面/Control Center 新入口 + 每日红点；独立面板，不占原五页导航 | 主面板信息行（提示条右侧、「收起/展开」左侧）新增 46×22「星轨」按钮：每日题未完成时 `btnOnBg` 底 + tok 边框 + 右上红点（r=3）；点击打开「星轨校准」面板，面板打开时底部五页导航全部不高亮（不占「星图」占位），提示条/页签/升级卡片区隐藏 | 已实现（**偏差**：入口在主面板信息行，不在原版 Control Center） |
| 旋转镜面/节点/分光片，让信号从发射台连通到轨道舱 | 点按镜面格翻转 90°；光束逐格绘制折线（未连通时沿出界方向多画 0.45 格表示断开）；镜面 `/` 与 `\` 两朝向、提示格高亮描边、发射台方框+方向箭头、轨道舱圆环+内点（连通转绿） | 已实现（**偏差沿用**：元件仅镜面） |
| 无计时压力，可重置、可跳关 | 游玩视图控制行：重置 / 撤销 / 提示 /（每日题无）跳过；「跳过」标记 skipped、不发奖、解锁下一关；无计时 | 已实现 |
| 30 个手工关卡（本地数据） | 选关视图 6 列×5 行 30 关宫格：锁（未解锁）/ 已通关（绿框+对勾）/ 已跳（橙点）/ 当前关（青框）；`已通关 N / 30 关` 进度 | 已实现（**偏差沿用**：脚本排布冻结） |
| 每日 1 关（本地日期种子，可离线） | 选关顶部每日题卡：标题「每日题 + 日期」、说明、右侧主按钮（「开始每日题」/「看视频双倍 +30」/「已双倍」置灰）；游玩标题「每日题 · YYYY-MM-DD」 | 已实现 |
| 奖励：星图点；每日首通可选看激励视频双倍（`orbit_cal_double`, `perDay=1`） | 结算行「每日题完成！星图点 +30」+ 按钮 [看视频双倍 +30][列表]；双倍成功后「每日题完成！星图点 +30 · 已双倍 +30」、星图点 30→60、按钮只剩 [列表]；每日只一次（`daily.doubled`） | 已实现（广告走 Mock 通道；真实广告位后置） |
| 技术：解谜逻辑纯函数 + 解法校验 + 本地种子；UI 用新组件库/Pixi 绘制 | UI 走既有 `ui-layer.js` 的 Pixi Graphics/Text 绘制（无图片素材、无 DOM）；光束/字形（星、对勾、锁、箭头、圆点）全部程序化绘制 | 已实现 |
| 双端/适配：支持触控旋转（点按/拖动）、撤销、提示（不消耗真实货币，可用星图点或每日免费次数） | 点按翻转（矩形命中 `orbitCell`）；撤销回退一格（`undo()`）；提示由 `solveFrom` BFS 最短解高亮下一面应翻转镜面（只读、不扣点）；390×844 与 375×667 均验证 | 已实现（**偏差**：提示免费、不限次、不持久化，未做拖动旋转） |
| 与现有逻辑边界：独立模块，只输出星图点，不触碰原收益/升级/卡池/概率 | 面板打开时原卡片区/页签隐藏，但 `tick(true)` 挂机、收入、存档照常；`numeric-baseline` 18/18 不变；`bundle.js` 零改动 | 已实现 |
| 存档：`meta.orbitCal` 随存档包与云存档同步 | venue 启动 `attach()` 写默认值、`orbitDirty` 下一帧 `persistSave('orbit')` 落盘；重载后 UI/服务/JSON 一致（`points 70 / current 2 / solved [0] / skipped [1] / daily done+doubled`） | 已实现（云同步后端后置） |

---

## 2. 实现细节

### 2.1 `minigame/js/gameplay/orbit-puzzle.js`（25,871 B）

- 新增 `solveFrom(level, rots)`：从**任意朝向**求最短解（分层 BFS，返回 `{ solvable, taps, flips[] }`）；`solve(level)` 改为基于 `solveFrom` 的薄封装，结果与旧实现一致（30 关校验、`numeric-baseline` 不变）。
- 会话 `create()`：新增 `hist: []`（撤销栈）；`rotate` 记录 idx；`reset` 清空历史；`state()` 新增 `canUndo: !tr.ok && hist.length > 0`。
- 新增 `undo()`：无会话 → `no_session`；已连通 → `solved`；空历史 → `empty`；否则回退一格（`rots`/`moves=max(0,moves-1)`），返回 `{ ok:true, state }`。
- 新增 `hint()`：已连通 → `solved`；否则返回 `{ ok:true, x, y, index, remaining, state }`（来自 `solveFrom` 的第一面镜面），**只读不改盘面、不扣星图点**。
- 未拦截已连通盘面的 `rotate()`（核心语义不变，避免破坏既有测试）；**锁定在 UI 层**：`handleTap` 的 `orbitCell` 分支在 `linked` 时直接返回 `solved`，不再调 `rotate`。
- `module.exports` 增 `solveFrom`；服务导出增 `undo/hint`。

### 2.2 广告位 `orbit_cal_double`（perDay=1）

| 项 | 结果 |
|---|---|
| `scripts/m1/gen-ads-config.mjs` | 新增 `EXTRA_REWARDED = [{ key:'orbit_cal_double', desc:'星轨校准：每日首通双倍星图点（看激励视频，每日一次）', perDay:1 }]`，追加到生成结果；保留原版 45/26/2 的校验，导出 `REWARDED_COUNT:46 / PER_DAY_COUNT:27 / INTERSTITIAL_COUNT:2 / ORIGINAL_REWARDED_COUNT:45 / ORIGINAL_PER_DAY_COUNT:26 / EXTRA_KEYS:['orbit_cal_double']` |
| `minigame/config/ads-placements.js` | 重新生成（7,240 B）：46 激励 / 27 perDay / 2 插屏 |
| `minigame/config/wx-ads.js` | `PLACEMENT_BUCKET` 增 `orbit_cal_double: 'general'`；头部注释改 46 位 |
| `minigame/js/platform/ads.js` | 仅头部注释；广告层行为不变（真位空串走 Mock） |
| `scripts/verify/platform-mock-run.mjs` | `ads.config.counts` 改 46/27 + ORIGINAL 45/26 + EXTRA_KEYS；`all45Placements` → `allPlacements`（46）；**83/83 PASS** |

### 2.3 `minigame/js/stage/ui-i18n.js`（11,857 B）

新增导出 `ORBIT`：`TITLE / ENTRY / POINTS / BACK_BTN / CLOSE_BTN / LIST_BTN / DAILY_* / LEVELS_* / LEVEL_TITLE / DAILY_PLAY_TITLE / HINT_LINE / STATUS_MOVES / STATUS_MOVES_DAILY / LINKED / UNLINKED / BTN_RESET / BTN_UNDO / BTN_HINT / BTN_SKIP / RESULT_LEVEL / RESULT_DAILY / DOUBLED_TAG / BTN_NEXT / AD_BUSY / AD_SKIPPED / AD_UNAVAILABLE / DOUBLE_OK / DOUBLE_FAIL / RULE_NOTE`。所有奖励数字（10/30/30）均以参数传入，不写死；说明卡文案缩短到两行内可完整显示（56 字符）。

### 2.4 `minigame/js/stage/ui-layer.js`（106,818 B）

- `create(opts)` 新增 `orbit / onOrbit / orbitAd` 及状态 `orbitHint / orbitAdBusy / orbitAdMsg / orbitAdLast / orbitEntryRect`；`snapshot()` 增 `orbit / orbitEntry / orbitHint / orbitAdBusy / orbitAdLast`，`stats` 增 `orbitOps[] / orbitDoubles`；`signature()` 增 `orbit` 段（面板状态变化才重绘）。
- `orbitModel()`：选关模型（`title/points/pointsText/view(select|play)/dailyPending/daily{key,done,doubled,canDouble,reward,extra,title,desc,btn,btnKind}/levels[30]{index,label,status,current,solved,skipped,locked,rect}/levelsTitle/levelsProgress/status{points,current,solvedCount,total,solved[],skipped[],daily}/hint{text}/adBusy/adMsg`）；游玩模型 `play{mode,index,dateKey,titleText,w,h,ex,ey,ed,rx,ry,cells,rots,beam,linked,reason,moves,par,canUndo,solved,rewarded,statusLeft,statusRight,controls[],resultText,resultButtons[]}`。**矩形字段统一挂在 orbit 模型层**：`rect / backRect / listRect / closeRect / dailyBtnRect / levelsRects / boardRect / cellRects[gy][gx] / ctrlRect / ctrlRects{id} / resultRects{id}`。
- `openPanel(name)` 支持 `'lab' | 'orbit' | null`；关闭面板清空 `orbitHint`。
- `drawInfoRow(...)`：在「收起/展开」左侧画 46×22「星轨」入口（文本区 `contentR = ex - 6`），未完成每日题时高亮加红点；命中 `kind:'orbitEntry'`。
- `drawOrbit / drawOrbitSelect / drawOrbitPlay / drawOrbitMsg`：
  - 选关：标题 + 星图点 chip（星形字形 + 数字）+ 返回按钮；每日题卡（右侧 124×34 主按钮三态）；30 关宫格（`cellH = clamp(26..42)`，格内 1–30 编号、对勾/圆点/锁字形）；底部空间足够（≥32px）时画 `RULE_NOTE` 说明卡（2 行，矮屏自动不画）。
  - 游玩：左「列表」56×28 / 右「关闭」50×28 / 星图点 / 居中标题；盘面格子 `cell = clamp(floor(min((innerW-6)/w, boardAvailH/h)), 24, 56)`（390×844：6×6 盘 cell 56 / 336；375×667：5×5 盘 cell 56 / 280）；底板 + 网格淡线；光束折线（未连通沿出界方向多画 0.45 格）；镜面底/符号（`/` 与 `\`，提示格 tok 高亮 + 描边）；发射台（方框 + 箭头）；轨道舱（圆环 + 内点，连通转绿）；每格命中 `kind:'orbitCell'` 带 `gx/gy`；状态行（左：步数/提示；右：轨道已连通/光束未抵达轨道舱）；控制行（重置/撤销[灰=不可撤销]/提示/跳过[每日题无]）；结算行（结果文案 + 按钮：每日 [orbitDouble?][orbitList]，关卡 [orbitNext?][orbitList]）。
  - 广告短消息：`drawOrbitMsg` 在游玩视图显示在状态/结算文案行（`py+ph-75`，高 26，不遮按钮；消息期间状态/结算文案让位隐藏），在选关视图显示在面板底部空白区；`ORBIT_MSG_SEC = 3` 秒后清空（`tick()` 倒计时）。
- `draw()`：orbit 面板下 `activeNav = 'none'`（五页导航全不高亮），`model.orbitEntry` 写入快照，tabs/cards 矩形清空。
- `handleTap`：新增 `orbitEntry / orbitDailyStart / orbitDouble / orbitLevel / orbitCell / orbitReset / orbitUndo / orbitHint / orbitSkip / orbitNext / orbitList`；`orbitLevel` 未解锁返回 `{ok:false, reason:'locked'}`；`orbitCell` 已连通直接返回 `solved`；`orbitHint` 读 `orbit.hint()` 写入 `orbitHint` 高亮；`orbitDouble` 调 `requestOrbitDouble()`（`orbitAd()` Promise → 仅 `r.rewarded` 时 `doubleDaily()` 发奖，记录 `orbitAdLast`，`onOrbit({kind:'orbitDouble'})`）；失败/拒绝显示 `AD_SKIPPED/AD_UNAVAILABLE` 文案不扣不加。
- 字形：`drawStarGlyph / drawCheckGlyph / drawDot / drawLockGlyph / drawArrowGlyph`（全部 Canvas 程序化绘制）。

### 2.5 `minigame/js/stage/venue.js`（36,104 B，`d2-venue-1`）

- 新增 `require('../gameplay/orbit-puzzle.js')`；启动时（bootOrig 与 reliability 之后）创建 `orbit = orbitMod.create({ getMeta: () => api.el.meta, now: origNow, onChange: ... })`，`onChange` 的 `solve/skip/doubleDaily` 置 `orbitDirty`。
- `OH.orbit = orbit` 诊断接缝；`diag.services.orbitCal = orbit.status()`；`snapshot()` 条件加 `|| orbit` 并输出 `services.orbitCal`。
- `uiLayer.create` 传 `orbit`、`onOrbit`（记录 `diag.ui.orbitOps / lastOrbit`，仅 `orbitSkip / orbitDouble / orbitCell&&linked` 置 `orbitDirty`）、`orbitAd`（`adsSvc.showRewarded('orbit_cal_double')`；无 ads 服务时 resolve 无奖）。
- 帧循环在 `relDirty` 后新增：`if (orbitDirty) { orbitDirty = false; persistSave('orbit'); }`；`attach()` 已把默认 `orbitCal` 写入存档（旧档无字段时补齐）。

### 2.6 `scripts/verify/venue-run.mjs`（149,481 B）

- hits 计数随入口按钮 +1 更新（主视图 12→13 等多处；lab 面板 `hits===7` 不变）。
- 新增 `d2` 流程段（快照 `report.d2ui`）与断言 `d2.uiOrbit`：
  1. 入口：`entry0 {x:279,y:558,w:46,h:22}`、位于 `toggleRect` 左侧、`dailyPending=true` → 点击 → 面板 `orbit`、选关视图、每日题未完成、30 关仅第 1 关 `open` 其余锁定、`levelsRects` 30 个在面板内、五页导航无 active、`hits===37`。
  2. 每日题：开始 → 6×6、`controls=[重置,撤销,提示]`（无跳过）、`cellRects 6×6` 在面板内、`par=4`；提示步进 4 步最优解（每步 `hint()` 只读、坐标合法、`moves=i+1`，末步 `linked=true`）；结算 `points 30`、`rewarded 30`、结果文案、按钮 `[看视频双倍 +30][列表]`。
  3. 双倍（Mock，`rewardDelayMs=600`）：点击后**立刻**抓 busy 态（`adBusy=true`、`adMsg` 为空、星图点仍 30、`orbitDoubles=0`、按钮 [广告加载中…（置灰 on:false）][列表]）；等 1400ms 后 `points 60`、`daily.doubled=true`、`canDouble=false`、`orbitAdLast {rewarded:true, reason:'ok', adStatus:'completed', ok:true, extra:30, points:60}`、`adMsg='双倍成功！星图点 +30'`、结果文案「每日题完成！星图点 +30 · 已双倍 +30」、按钮仅 `[列表]`、`stats.orbitDoubles===1`、`ads.used.orbit_cal_double===1`、`ads.mode==='mock'`、`services.orbitCal.points===60`；再等 3300ms（越过 `ORBIT_MSG_SEC=3`）抓 `afterMsg`：`adMsg` 为空、`adBusy=false`、结算文案恢复「每日题完成！星图点 +30 · 已双倍 +30」、按钮只剩 [列表]、星图点保持 60（消息 3 秒自动消失已实测）。
  4. 列表 → 选关（每日卡已双倍置灰 `btnKind='none'`）；第 1 关（5×5）：翻格 → 撤销（`moves 0 / canUndo false / rots 还原`）→ 再翻 → 重置（`rots 还原`）→ 提示 3 步解 → 结算 +10（`points 70`、`current 1`、`solvedCount 1`、按钮 `[下一关][列表]`）→ 下一关（第 2 关 5×5）→ 跳过（第 3 关、`skipped [1]`、`current 2`、`solved [0]`）→ 列表 → 点第 30 关（未解锁）保持选关、`lastTap {kind:'orbitLevel', ok:false, reason:'locked', id:29}` → 关闭（`panel null`、`dailyPending false`、`lastTap panelClose ok`、入口 46×22、`tabs 4`）。
  5. 重载续档：`points 70 / current 2 / solved [0] / skipped [1] / daily done+doubled`，UI/服务/存档 JSON `meta.orbitCal {v:1,...}` 一致。
  6. 375×667：入口 → 选关（`rect x8 w359`、30 关宫格不溢出、末格底 ≤ 面板底−4）→ 第 3 关（5×5、`boardRect cell 56 === w/5`、`cellRects 5×5`、盘底 ≤ 控制行 y−20、控制行按钮在面板内）。
  7. 8 张截图均 > 20 KB；全程 `ui.errors` / `errors` 为空。

---

## 3. 截图（人工复查结论）

| 文件 | 视图 | 人工复查 |
|---|---|---|
| `artifacts/m1/venue-d2-orbit-select.png` | 选关（390×844） | 标题/星图点 0/返回、每日题卡「开始每日题」、30 关宫格 1 号青框可玩其余带锁、底部说明卡两行完整无截断 ✅ |
| `artifacts/m1/venue-d2-orbit-play.png` | 每日题游玩（6×6） | 盘面 cell 56、光束自发射台经镜面折向出界、状态行「步数 0 · 最多 4 步 / 光束未抵达轨道舱」、重置/撤销(灰)/提示 ✅ |
| `artifacts/m1/venue-d2-orbit-solved.png` | 每日题通关 | 光束连到轨道舱（转绿）、「每日题完成！星图点 +30」、按钮 [看视频双倍 +30][列表]、星图点 chip 30 ✅ |
| `artifacts/m1/venue-d2-orbit-doubled.png` | 双倍成功 | 星图点 chip 60、结果文案「… · 已双倍 +30」、橙色消息条「双倍成功！星图点 +30」位于文案行、下方 [列表] 按钮完整可见可点 ✅（首版消息条盖住按钮，已修） |
| `artifacts/m1/venue-d2-orbit-level.png` | 第 2 关游玩（5×5） | 标题「第 2 关」、星图点 70、盘面居中、状态行「步数 0 · 最少 3 步 / 光束未抵达轨道舱」、四按钮含跳过 ✅ |
| `artifacts/m1/venue-d2-orbit-closed.png` | 关闭面板回主界面 | 场景完整、信息行「星轨」入口无红点（每日已完成）、其余布局不变 ✅ |
| `artifacts/m1/venue-d2-orbit-vp375-select.png` | 选关（375×667） | 每日卡「今日已双倍 · 共 60 星图点」+ 已双倍置灰、1 号已通关（绿+勾）、2 号已跳过（橙点）、3 号当前（青框）、30 关宫格不溢出；说明卡因高度不足自动不画 ✅ |
| `artifacts/m1/venue-d2-orbit-vp375-play.png` | 第 3 关游玩（375×667，5×5） | 盘面 cell 56、发射台在右上朝左、光束经镜面转下出界、状态行与四按钮不溢出 ✅ |

---

## 4. 偏差与限制

1. **提示免费、不限次、不持久化**：方案写「提示（不消耗真实货币，可用星图点或每日免费次数）」。首版实现为**免费无限次**，只高亮下一面应翻转镜面（由 `solveFrom` 最短解给出），不扣星图点、不写存档；星图点当前只增不减（消耗出口留待 D2-B 观景台/后续评审）。**后续已变更（D2-B）**：已新增 `orbit-puzzle.js` 的 `spend(amount)` 并接入观景台 `buy()` 作为星图点消耗出口；提示仍为免费不限次、不扣点——是否改为每日免费次数或扣星图点待 D0 评审。偏差已记录，待 D0 评审决定是否改为每日免费次数或扣点。
2. **入口位置**：放在主面板信息行（提示条右侧、「收起/展开」左侧），不占原版「星图」占位导航；原版五页导航全部保留且面板下不高亮。Pixi 灰盒层未虚构 Control Center。
3. **已连通盘面锁定只在 UI 层**：`orbitCell` 点击在 `linked` 时直接返回 `solved`，不调用 `rotate()`（核心模块语义保持不变，既有 30 关校验与 d3/d2 测试不变）。
4. **仅点按翻转**：方案提到「点按/拖动」，首版仅点按；拖动旋转未做（每格翻转 90°，点按已足够）。
5. **元件仅镜面 / 关卡脚本冻结**（沿用核心切片偏差）：无分光片、节点；30 关为固定种子确定性生成后缓存。
6. **375×667 覆盖的是 5×5 盘**：测试在 375×667 打开第 3 关（5×5，cell 56）；6×6 在 390×844 每日题已验证（cell 56 / 336）。按布局公式，375×667 遇 6×6 时 `cell = min((339-6)/6, 334/6) = 55`、盘底 499、控制行 531（间隙 32），但因该存档下前 10 关均为 5×5、6×6 关卡尚未解锁，**未在 375×667 实拍 6×6**。
7. **广告消息条 3 秒自动消失**：`ORBIT_MSG_SEC=3`；显示期间游玩视图的状态/结算文案暂时隐藏，避免与消息条重叠；选关视图显示在底部空白区。`venue-run` 已实测 busy 态（按钮「广告加载中…」置灰、未发奖、`orbitDoubles` 仍 0）与 3.3 秒后消息消失且结算文案/按钮恢复。选关底部说明卡在高度不足（<32px）的屏幕上不画。
8. **每日题跨日**：按设备本地日期 `YYYY-MM-DD` 取题，`daily.date` 记录当日；服务每次读取状态/生成模型前由 `rollDaily()` 检查，若 `daily.date` 不是今天则重置 `done/doubled`（沿用核心模块逻辑）。
9. **`orbit_cal_double` 为新增位而非原版位**：并入 `config/ads-placements.js` 时保留原版 45/26/2 校验，总数 46/27/2；桶 `general`；真位空串走 Mock（用户指示广告只做预留）。
10. **每日计数口径一致**：广告层 `dayKey(now)` 与星轨 `dateKeyOf(ts)` 都按设备**本地日历日** `YYYY-MM-DD` 生成（`getFullYear/getMonth/getDate`），零点同时翻日；星轨跨日重置由 `d2-orbit-puzzle-run.mjs` 的每日奖励用例（`setNow` 跳到 2026-12-27）覆盖，广告 perDay 计数由 `platform-mock-run.mjs` 覆盖。
11. **未验证**：真机（iOS/Android）未扫码；云存档真实后端后置；真实广告位后置；`harness-run` 须单独运行（并发重负载时 `fps.headless` 曾报 15 未过）。

---

## 5. 全量回归与包体

| 项 | 结果 |
|---|---|
| `venue-run.mjs` | **59/59 PASS**（旧 58 + `d2.uiOrbit`；产物 `artifacts/m1/venue-package-report.json`） |
| `d2-orbit-puzzle-run.mjs` | **15/15 PASS**（约 73 ms；新增 `module.undoAndHint`：撤销空/翻转/撤销/重置、提示只读且坐标合法、提示步进恰好 par 步解出、已连通 undo/hint 拒绝、reset 清历史） |
| `platform-mock-run.mjs` | **83/83 PASS**（46 激励 / 27 perDay / 2 插屏 + ORIGINAL 45/26 + EXTRA_KEYS；46 位全量 Mock 通道） |
| `d3-reliability-run.mjs` | **18/18 PASS**（D3 与 bundle 数值不变） |
| `numeric-baseline.mjs` | **18/18 PASS**（25 s；原版 25 脚本 vs 包内 bundle，四场景固定时钟 20Hz `tick(true)` 全一致；bundle 零改动） |
| `orig-scene-run.mjs` | **17/17 PASS** |
| `scan.mjs` | **15/15 PASS**；主包 **1,592.7 KB** / 4,096 KB（精确 1,630,937 B；4 MB 余量 2,503.3 KB，2 MB 目标余量 455.3 KB）；总包 1,593.2 KB（1,631,409 B）；主包 32 文件 + 分包 1 文件 472 B |
| `money-test.mjs` | PASS |
| `harness-run.mjs` | **6/6 PASS**（单独重跑） |
| devtools `cli preview` | 成功（15:06）；main **3,454,191 B** / total **3,454,722 B** / 分包 531 B；QR 46,659 B |

包体变化（相对上一轮 M1-7 主包 1,586,101 B）：**+44,836 B**（`ui-layer.js` 约 +36 KB、`ui-i18n.js` +2.4 KB、`orbit-puzzle.js` +3.0 KB、`venue.js` +2.1 KB、`ads-placements.js` 微调）。2 MB 目标余量从 499.1 KB 降到 455.3 KB，仍满足 ≤2 MB 预警目标。

---

## 6. 产物与复现命令

- 新增：`docs/D2-A-星轨校准UI切片报告.md`、`artifacts/m1/venue-d2-orbit-{select,play,solved,doubled,level,closed,vp375-select,vp375-play}.png`（8 张）。
- 修改：`minigame/js/gameplay/orbit-puzzle.js`、`minigame/js/stage/{ui-layer.js, ui-i18n.js, venue.js}`、`minigame/config/{ads-placements.js, wx-ads.js}`、`minigame/js/platform/ads.js`（注释）、`scripts/m1/gen-ads-config.mjs`、`scripts/verify/{venue-run.mjs, d2-orbit-puzzle-run.mjs, platform-mock-run.mjs}`。
- 产物：`artifacts/m1/venue-package-report.json`（`d2ui` 段）、`artifacts/d2/d2-orbit-puzzle-report.json`、`artifacts/m1/devtools-preview-qr.png`、`artifacts/m1/devtools-preview-info.json`。
- 复现：

```bash
node scripts/m1/gen-ads-config.mjs          # 重新生成 ads-placements.js（46/27/2）
node scripts/verify/d2-orbit-puzzle-run.mjs
node scripts/verify/platform-mock-run.mjs
node scripts/verify/venue-run.mjs            # 约 2–4 分钟，勿与 harness-run 并行
node scripts/verify/d3-reliability-run.mjs
node scripts/verify/numeric-baseline.mjs
node scripts/verify/orig-scene-run.mjs
node scripts/verify/scan.mjs
node scripts/verify/money-test.mjs
node scripts/verify/harness-run.mjs          # 单独运行
"/Applications/wechatwebdevtools.app/Contents/MacOS/cli" islogin --port 10273
"/Applications/wechatwebdevtools.app/Contents/MacOS/cli" preview --project "$PWD/minigame" --port 10273 \
  --qr-format image --qr-output "$PWD/artifacts/m1/devtools-preview-qr.png" \
  --info-output "$PWD/artifacts/m1/devtools-preview-info.json"
```

> **后续变更（2026-12-27，D11 音效·触感·设置）**：D11 已接通 15 音程序化音效、微信触感、设置随主存档持久化与全中文设置面板；`d11-audio-run` 30/30、`venue-run` 78/78、全量回归与 scan 15/15，主包 1,957,783 B（2 MB 目标余量 139,369 B）；当时预览码落盘北京时间 11:40:52（D11 历史口径；D12 最新为 12:31:05）（main 3,907,120 B / total 3,907,651 B / 分包 531 B，QR 46,552 B `598c185957b93adf`；D10 00:34 保留历史口径）；真机音频与触感统一后置，偏差与未做见报告。详见 docs/D11-音效触感与设置报告.md。

> **后续变更（2026-12-27，D12 M2 界面精修）**：D12 已完成主题 token 化（新增 ui-theme.js 2,918 B）、ui-layer 接入与 hex/rgba 归零、press/panelIn/focus/buyPulse/denyShake 五类动效、排版 QA 仪器、snapshot.theme/motion/qa 与商店行高 120；d12-ui-run 18/18、venue-run 80/80、全量回归与 scan 15/15，主包 1,967,894 B（2 MB 目标余量 129,258 B）；预览码最新落盘北京时间 12:31:05（main 3,920,389 B / total 3,920,920 B / 分包 531 B，QR 47,356 B sha256 前16 c41b8b9e77d0cdba；info 276 B a82293e9c42fef5f），D11 11:40:52 保留历史口径；真机后置，偏差与未做见报告。详见 docs/D12-M2界面精修报告.md。

---

> **D14 注记（2026-12-27）**：按 D14 任务书 A 项，「星轨校准」已彻底退役并从 `minigame/` 移除（`minigame/js/gameplay/orbit-puzzle.js` 删除，入口/面板/装配/bundle 补丁全清）。本报告为历史记录，正文未改动。

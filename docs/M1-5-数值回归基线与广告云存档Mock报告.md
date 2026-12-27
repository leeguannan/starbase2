# 《星港轨道计划》M1-5 数值回归基线与广告/云存档 Mock 报告

| 项 | 内容 |
|---|---|
| 日期 | 2026-12-25 |
| 阶段 | M1（逻辑解耦与平台层）第 5 段（M1 收尾） |
| 结论 | **PASS（本地沙箱 + Node）**：① **数值回归基线**建立并固化——Node `vm` 同一套垫片分别运行原版 25 个脚本与包内 `js/orig/bundle.js`，固定时钟 + 20Hz `tick(true)`，在 4 个场景（新档 1h/6h/24h/72h/7d、同存档续进、5 阶段购买/建造路径、60s 追赶 + `Bf(240)` + `runOffline(3600)`）**18/18 PASS**（容差 abs 1e-6 / rel 1e-9，金标准 `artifacts/m1/numeric-golden.json`）；过程中发现并修复 bundle preamble 缺少 `jobFx/GG/emit` 占位导致合约完成/晋升路径 `ReferenceError` 的缺陷（bundle 重建为 **373,329 B**，sha256 `8a50efb8…`）。② **广告平台层 + Mock**：原版 45 个激励位 / 26 个 perDay / 2 个插屏位生成进包（品牌禁词清洗后 0 命中），4 个激励位桶映射（boost/general/high/offer）与微信真位（`wx.createRewardedVideoAd` / `wx.createInterstitialAd`）双通道，Mock 默认生效；`venue.js` 升 `m1-venue-5` 并把服务挂到 `OC.services.ads`。③ **云存档平台层 + Mock**：本地优先、450,000 字节上限、纯 JS SHA-256、版本 CAS、最近 3 份本地备份、冲突 `local/cloud` 选择、坏档/离线静默不覆盖本地、`wxcloud` 适配器预留。平台层沙箱 `scripts/verify/platform-mock-run.mjs` **83/83 PASS**（`artifacts/m1/platform-mock-report.json`）。回归：`scan.mjs` 15/15（主包 1,481.5 KB / 4,096 KB，4 MB 余量 2,614.5 KB，2 MB 目标余量 566.5 KB；31 个文件）、`money-test.mjs` PASS、`venue-run.mjs` 47/47、`orig-scene-run.mjs` 17/17、`harness-run.mjs` 6/6 pass、`numeric-baseline.mjs` 18/18、`platform-mock-run.mjs` 83/83；devtools 预览码已按最新包重新生成（23:14，`artifacts/m1/devtools-preview-qr.png` 47,783 B；编译口径 main 3,309,192 B / total 3,309,723 B / 分包 531 B）。**真机复测仍待用户扫码**（用户已关闭 VPN 代理，预览码生成成功） |

> 后续变更（2026-12-26 下午，D2-A 星轨校准 UI 切片）（⚠ 后续变更：`venue.js` 已升 `d2-venue-1`，新增「星轨」入口红点/星轨校准面板/撤销/提示/跳过/`orbit_cal_double` 双倍（Mock）/`meta.orbitCal` 落盘；`venue-run.mjs` 59/59、`d2` 15/15、`platform-mock-run` 83/83（46 位）、`scan` 主包 1,592.7 KB；预览码 15:06（当时最新），main 3,454,191 B / total 3,454,722 B / 分包 531 B，QR 46,659 B；详见 `docs/D2-A-星轨校准UI切片报告.md`）。
> 后续变更（2026-12-26 下午，D2-B 星港观景台核心切片）：`orbit-puzzle.js` 增 `spend(amount)`（26,612 B）作为星图点消耗出口；新增 `atrium.js`（16,222 B，5 槽位 × 13 件 × 3 主题/420 星图点/里程碑 10·100 发射与 10 星轨通关/主题称号）；bundle 升 **56 条补丁（374,785 B `ed2f9a8d2be6f62d`）**（第 56 条白名单透传 `meta.atrium`）；`venue.js` 升 **`d2-venue-2`**（38,034 B，挂 `atrium` 服务、`orbit` 增 `spend → orbitDirty`、`atriumDirty → persistSave('atrium')`；观景台本轮无 UI）；`venue-run.mjs` **60/60**（+`d2.atriumService`，154,820 B）、`d2-atrium-run.mjs` **12/12**、`d2-orbit-puzzle-run` 15/15、`platform-mock-run` 83/83、`d3-reliability-run` 18/18、`numeric-baseline` 18/18（bundle 零数值影响、存档 JSON 不变）、`orig-scene-run` 17/17、`scan` 15/15（主包 **1,611.7 KB**，2 MB 目标余量 436.3 KB）、`money-test` PASS、`harness-run` 6/6（单独跑）；**预览码 15:23（当时最新）**（main 3,479,677 B / total 3,480,208 B / 分包 531 B，QR 46,764 B），取代上文 15:06。详见 `docs/D2-B-星港观景台核心模块报告.md`。
> 后续变更（2026-12-26 傍晚，D2-B 观景台 UI 切片 + 真机顶部胶囊避让）：① **真机顶部胶囊避让**（按用户真机截图：顶部文字/现金被微信胶囊遮挡）：`platform/env.js`（12,373 B `33b5871b48f57f0b`）`getWindowInfo()` 新增 `menuButton`（`wx.getMenuButtonBoundingClientRect()` 合法性校验，非法/null）；`stage/ui-layer.js`（125,676 B `4e7d26c95d88d9dd`）`hudTop = max(safeTop, capsule.bottom + 4)`（`CAP_GAP=4`、`layout.capsuleBottom`、`snapshot().ui.capsule`、`resize` 第 5 参），`venue.js`（`d2-venue-2`，38,959 B `fda4b6a158ea0fa6`）透传并在 resize 时重读 `env.getWindowInfo()`；无胶囊能力回退原 `safeTop`；截图中的「已连接/展开」黑条为微信真机调试 vConsole 浮层（不属本包）；② **观景台 UI 切片**：`ui-i18n.js` 增 `ATRIUM` 文案组（13,244 B `399b24067ec0314b`）；`ui-layer.js` 主面板信息行「星轨」左侧新增「观景台」入口（46×22，无红点），观景台面板含标题+星图点、当前称号/收藏、5 槽位页签、物品行（已摆放/摆放/购买 N/星图点不足/未达成）、清空、底部主题进度与 3 秒短消息；已拥有→摆放、未拥有→购买（沿用 `atrium.buy → orbit.spend` 先扣后落库）；`venue.js` 挂 `atrium`/`onAtrium` 诊断；③ 测试：`venue-run.mjs` **62/62 PASS**（+`d2.uiAtrium` 16 步 + `ui.capsule` 3 视口，187,706 B `c3007deacd9ebf0c`；新增入口使既有 hits 预期整体 +1，未弱化断言），`d2-atrium-run` 12/12、`d2-orbit-puzzle-run` 15/15、`d3-reliability-run` 18/18、`platform-mock-run` 83/83、`numeric-baseline` 18/18、`orig-scene-run` 17/17、`scan` 15/15（主包 33 文件 **1,672,614 B = 1,633.4 KB**，2 MB 目标余量 414.6 KB，总包 1,633.9 KB）、`money-test` PASS、`harness-run` 6/6（单独跑）；**预览码 16:30**（main 3,509,079 B / total 3,509,610 B / 分包 531 B，QR 46,865 B）；`bundle.js` 未改（56 补丁 374,785 B `ed2f9a8d2be6f62d`）、`atrium.js`/`orbit-puzzle.js` 未改。详见 `docs/D2-B-星港观景台UI切片报告.md`。
> 后续变更（2026-12-26 晚，D4 回收场扩展核心切片）：新增 `minigame/js/gameplay/recovery-site.js`（9,856 B `aa8b22f5b6fcb0d0`）——2 回收场（海上回收船默认 / 沙漠回收场现金 30,000 解锁）、维修 10 秒（时间戳 `repairUntil`，离线/切后台继续计时）、`onMiss`（已建着陆场且未命中触发，维修中再 miss 不延长）、`paused()`、`unlock`（先校验现金后扣 `sim.state.cash`）、`use`（已解锁才可切换）、`normalize`（坏档/旧档回默认海上）；bundle 升 **59 条补丁（375,140 B `48b17035cef2cfb5`）**（第 57 条：sim 助推器 miss 钩子 `OH.recMiss` 仅实时 tick 且 `built` 时触发；第 58 条：自动发射 rollout 前置 `OH.recPaused` 门禁；第 59 条：`wu()` 白名单透传 `meta.recovery`）；`venue.js` 升 **`d4-venue-1`**（40,634 B `37b914a9c826ccf2`）挂 `recovery` 服务（`OH.recMiss/OH.recPaused/OH.recovery`、`snapshot().services.recovery`、`recoveryDirty → persistSave('recovery')`；本轮无 D4 UI）；新增 `d4-recovery-run.mjs`（35,464 B `bcff2f63e009c85a`）**16/16 PASS**（模块 9 + bundle 7）；全量回归：`venue-run` **63/63**（+`d4.recoveryService`）、`numeric-baseline` 18/18（bundle 零数值影响）、`d3-reliability-run` 18/18、`d2-atrium-run` 12/12、`d2-orbit-puzzle-run` 15/15、`platform-mock-run` 83/83、`orig-scene-run` 17/17、`scan` 15/15（主包 34 文件 **1,684,500 B = 1,645.0 KB**，2 MB 目标余量 403.0 KB，总包 1,645.5 KB）、`money-test` PASS、`harness-run` 6/6（单独跑）；**预览码 16:48**（main 3,523,968 B / total 3,524,499 B / 分包 531 B，QR 46,152 B）；`ui-layer.js`/`ui-i18n.js`/`env.js`/`atrium.js`/`orbit-puzzle.js`/`launch-reliability.js` 未改。详见 `docs/D4-回收场扩展核心模块报告.md`。
> 后续变更（2026-12-26 傍晚，D4 回收场 UI 切片）：`ui-i18n.js` 升 **15,021 B** `95a7361be803637f` 新增 `RECOVERY` 文案组（回收场 / 维修中 Ns / 进度环 / 状态行 / 图鉴 / 四态按钮 / 维修说明 / 顶部横幅 / 短消息 / 完成与失败提示）；`ui-layer.js` 升 **148,245 B** `b4b9c65603ff0af4` 新增信息行「回收场」入口（46×22，位于「观景台」左侧，维修中显示 `维修Ns` 警示色）与回收场面板（现金 chip 走 `core/money.js`、维修进度环与状态行、2 站点图鉴（海上回收船 / 沙漠回收场）、使用中/切换/解锁金额/现金不足 四态按钮、解锁行始终可点并在现金不足时提示「还差 $…」、3 秒短消息），顶部非模态横幅（维修中常驻带进度条、维修完成 3 秒、与 D3 失败提示错开 40px），发射塔信息行与收起态「维修中，暂停发射（剩余 N 秒）」文案；`signature()`/`snapshot()` 增 `recovery`/`recoveryEntry`/`recoveryMsg`/`recBanner` 与 `stats.recoveryOps`；375×667 适配与坏档回退；`venue.js` 升 **`d4-venue-2`**（**41,058 B** `6690a3aab17e2713`）传 `recovery`/`onRecovery`（`diag.ui.recoveryOps/lastRecovery`）；`venue-run.mjs` 升 **221,277 B** `0b605deaae375e09` 新增 **`d4.uiRecovery`**（11 步 / 13 子条件全真，11 张 `artifacts/m1/venue-d4-recovery-*.png` 人工复查）→ **64/64 PASS**（新增入口使既有 hits 预期整体 +1，未弱化断言）；全量回归：`d4-recovery-run` 16/16、`numeric-baseline` 18/18、`d3-reliability-run` 18/18、`d2-atrium-run` 12/12、`d2-orbit-puzzle-run` 15/15、`platform-mock-run` 83/83、`orig-scene-run` 17/17、`scan` 15/15（主包 34 文件 **1,709,270 B = 1,669.2 KB**，2 MB 目标余量 378.8 KB，总包 1,669.7 KB）、`money-test` PASS、`harness-run` 6/6（单独跑）；**预览码 17:24**（main 3,554,951 B / total 3,555,482 B / 分包 531 B，QR 47,098 B）；`bundle.js`（59 补丁 375,140 B `48b17035cef2cfb5`）/`recovery-site.js`/`build-orig.mjs`/`env.js`/`atrium.js`/`orbit-puzzle.js`/`launch-reliability.js` 未改。**偏差**：回收船/起伏/沙尘场景美术未做（留待 M2 视觉层）、无解锁确认弹窗、横幅用「剩余 N 秒」；**未验证**：真机（后置）、云存档真实后端、真实广告位。详见 `docs/D4-回收场UI切片报告.md`。
> 后续变更（2026-12-26 傍晚，D5 订单面板）**：底部导航「订单」由灰盒占位改为真实订单面板（只读）：每站 5 个客户订单（状态 / 客户名 / 需求 / 进度 / 奖励，行高 56–96 自适应），完成自动结算自动到账（本局有 momentLog 记录显示「已结算 <实际现金> · 宝石 +N · 用时」，重载后无记录只显示「已结算 · 宝石 +N」不回填估算），进行中/待开始显示「预计奖励 … · 宝石 +N」，全部完成底注变「本站订单已全部完成，可迁往下一站。」；`ui-i18n.js` 升 **23,552 B** `ab85ea7a0d60acab`（`ORDERS` 文案组 + `ORDER_CLIENTS` 35 个客户全量中文：首站 5 + `clientsByTier` 2–5 20 + `tierClients` 兜底 10 + `tipText()` 8 类订单提示汉化）；`ui-layer.js` 升 **161,282 B** `da0c163848d2656d`（`groupInt/origMeta/ordersAvailable/ordersModel/drawOrders`、`openPanel('orders')`、导航「订单」切面板并与科研/星轨/观景台/回收场单例互斥、再次点击收起、点「发射」关闭、`snapshot().ui.orders`）；`venue.js` 升 **`d5-venue-1`**（41,058 B `d00a8f6cca590e34`，仅版本号）；`venue-run.mjs` 升 **255,358 B** `65ebf9ace0d79f2b` 新增 `d5.uiOrders`（11 步主流程 + 原版 completeJob 真实结算）与 `d5.ordersI18n` → **66/66 PASS**（既有 hits 断言不变）；其余回归 `d4-recovery-run` 16/16、`numeric-baseline` 18/18、`d3-reliability-run` 18/18、`d2-atrium-run` 12/12、`d2-orbit-puzzle-run` 15/15、`platform-mock-run` 83/83、`orig-scene-run` 17/17、`scan` 15/15（主包 34 文件 **1,730,838 B = 1,690.3 KB**）、`money-test` PASS、`harness-run` 6/6（单独跑）；预览码 **18:03**（main 3,581,617 B / total 3,582,148 B / 分包 531 B，QR 46,127 B `55ab75b441d79df7`，仅落盘）；详见 `docs/D5-订单面板报告.md`。
> **后续变更（2026-12-26 晚间，D6 商店与广告激励中心）**：底部导航「商店」由灰盒占位改为真实面板（原版 Shop 的免费与广告激励部分，**不含内购**）：4 行——每日宝石（`OC.META.shop.dailyGems` 3，每本地自然日 1 次，领取记录 `meta.flags.shopDaily = {day,at}` 随主存档落盘）、视频宝石（`shop_gems_ad`，8 宝石 × 3 次/日）、视频现金（`shop_cash_ad`，5 分钟收益 × 3 次/日，奖励 `floor(max(150 × rM(tier), cashPerSec × 300))`，tier1 下限 150,000）、收入增益 ×2（`income_boost`，原版无每日上限，+300 秒 / 最多叠加 1200 秒，写 `meta.boosts.adLeft` 后调原版 `Tu()` 重算 `el.econBX = 2`）；广告走既有 `platform/ads` Mock 通道（`rewarded` 才发奖，`cap`/`full`/`claimed` 拒绝且不再触发广告，加载中后三行按钮「广告加载中…」不可点）；新增 `minigame/js/gameplay/shop.js`（**10,249 B** `fb016a812c0caa38`）；`scripts/m1/build-orig.mjs` 升 **31,438 B** `43678d4304f3ec8f`（exportTail 增导出 `Tu`）并重建 `bundle.js` 升 **375,323 B** `dd4253d475a68bf4`（仍 59 条补丁、residual 全 0）；`ui-i18n.js` 升 **25,837 B** `4ef7c782f410fd25`（`SHOP` 文案组 34 键）；`ui-layer.js` 升 **176,468 B** `76376d2f5cbdd1df`（`shopAvailable/shopSnap/requestShopAd/shopModel/drawShop`、`openPanel('shop')`、`snapshot().ui.shop/shopBusy/shopMsg` 与 `stats.shopOps`、导航「商店」切面板与单例互斥）；`venue.js` 升 **`d6-venue-1`**（**44,302 B** `6498e1d15fc562a3`，挂 `shop` 服务与 `OH.shop` 诊断接缝、`snapshot().services.shop`、`shopDirty → persistSave('shop')`）；`venue-run.mjs` 升 **288,792 B** `64ed73392856aab0`（新增 `d6.uiShop` 9 步 + 公式直调与 `d6.shopI18n`；既有 `ui.greyboxNav` 改点仍占位的「星图」）→ **68/68 PASS**（9 张 `artifacts/m1/venue-d6-shop-*.png` 人工复查）；其余回归 `d4-recovery-run` 16/16、`numeric-baseline` 18/18、`d3-reliability-run` 18/18、`d2-atrium-run` 12/12、`d2-orbit-puzzle-run` 15/15、`platform-mock-run` 83/83、`orig-scene-run` 17/17、`scan` 15/15（主包 36 文件 **1,761,985 B = 1,720.7 KB**，2 MB 目标余量 327.3 KB）、`money-test` PASS、`harness-run` 6/6（单独跑）；预览码 **18:42**（main 3,623,137 B / total 3,623,668 B / 分包 531 B，QR 46,787 B `8f48fe55dcf06cc9`，仅落盘）；**偏差**：不含内购 SKU、未做 `boost_jobs/boost_cool/boost_tap`、`income_boost` 无每日上限（原版口径）、390×844 行高上限 96 留白；详见 `docs/D6-商店与广告激励报告.md`。
> **后续变更（2026-12-26 晚间，D7 研发核心模块）**：新增 `minigame/js/gameplay/research.js`（**21,749 B** `7204777981ac118e`）——原版 `OC.META.research` **11 项基础研发**（general 3 / ingress 2 / compute 3 / thermal 3，满级 50）+ 5 研发槽位（按序宝石解锁 30/150/400/1000）+ 成本（300 秒收入两位有效数字向上封顶、首次免费）+ 时长（`researchTimeMult`）+ 计时/离线结算 + 宝石加速（`ceil(剩余/60) × 1`）+ 视频减时（`research_ad` 1800 秒，剩余≤1800 直接完成）+ 修正器聚合（6 位小数，写 `meta.mods` 后调原版 `Tu()`）；存档写 `meta.flags.lab = {v:2, levels, slots, rocket*}`（`wu()` flags 透传，**bundle 未改**仍 59 补丁 375,323 B `dd4253d475a68bf4`）；`venue.js` 升 **`d7-venue-1`**（**47,496 B** `459a508b84ea2a33`）挂 `research` 服务（`OH.research`、`snapshot().services.research`、帧循环 `research.tick()`、`researchDirty → persistSave('research')`）；新增 `scripts/verify/d7-research-run.mjs`（**36,188 B** `e52715d4fc8c16e8`）**18/18 PASS**（模块 14 + bundle 集成 4）；**本轮无 UI**（科研面板仍为 D3 单科技）；全量回归：`venue-run` **68/68**、`d4-recovery-run` 16/16、`numeric-baseline` 18/18、`d3-reliability-run` 18/18、`d2-atrium-run` 12/12、`d2-orbit-puzzle-run` 15/15、`platform-mock-run` 83/83、`orig-scene-run` 17/17、`scan` 15/15（主包 36 文件 **1,786,928 B = 1,745.0 KB**，2 MB 目标余量 310,224 B）、`money-test` PASS、`harness-run` 6/6（单独跑）；**预览码 19:04**（main 3,655,175 B / total 3,655,706 B / 分包 531 B，QR 48,133 B `bcb1dc97a6984805`，仅落盘）；详见 `docs/D7-研发核心模块报告.md`。
> **后续变更（2026-12-26 晚间，D7 研发 UI 面板）**：底部导航「科研」由 D3 单科技升级为原版研发完整面板：5 页签（通用/工厂/货舱/发射塔/可靠性；原版 bundle 注入的 rocket 页签留待 D8，UI 过滤不显示）、5 槽位条（槽位 1 恒开；槽位 2–5 按序宝石 30/150/400/1000 解锁）、选中槽位详情卡（进度条/剩余时间/「减 30 分 · 剩 n/6」/「完成 · N 宝石」）、11 项基础研发行（名称 / LV x / 50 · 效果 当前→下一级 / 成本·时长 / 免费研发·研发 $ · 研发中·已满级·现金不足）、3 秒消息与底注；**宝石加速**双击确认（首击武装 4 秒、0.18 秒防抖 too-soon、武装中「再点确认」、过期自动解除；宝石不足时按钮常显「完成 · N 宝石」置灰并提示「宝石不足：需要 N 宝石，还差 M」）；**视频减时**经 research_ad（每日 6 次 Mock）仅在 rewarded 且同槽同 run 时 adCut，关闭不发奖不扣次（「广告未看完，未减免研发时间。」），加载中「加载中…」不可重复点；**解锁槽位**全屏模态确认（取消/支付 N 宝石，弹窗期间 hits 仅 2）；可靠性页签复用 D3 内容（toastTech 仍直达）；`ui-i18n.js` 升 **31,705 B** `8f7133cec546cc8e`（`RESEARCH` 文案组并导出）；`ui-layer.js` 升 **218,092 B** `9fd7f0d7fa705c7c`（`labTab/resTabIds/drawResChrome/drawResearch/drawResearchConfirm/requestResearchAd`、`snapshot().ui.research/researchBusy/researchMsg/researchSkipArm/lab`、`stats.researchOps`）；`venue.js` 升 **`d7-venue-2`**（**49,276 B** `73038d51481a1e9d`，接入 `research/onResearch/researchAdInfo/researchAd`）；`venue-run.mjs` 升 **342,640 B** `a1a9c9771fa86e8e`（新增 `d7.uiResearch` 18 子项 + `d7.researchI18n`，D3 命中 `7→12`）→ **70/70 PASS**、11 张 `venue-d7-research-*.png`；`bundle.js` / `build-orig.mjs` / `research.js` 未改；全量回归 `d7-research-run` 18/18、`d4-recovery-run` 16/16、`numeric-baseline` 18/18、`d3-reliability-run` 18/18、`d2-atrium-run` 12/12、`d2-orbit-puzzle-run` 15/15、`platform-mock-run` 83/83、`orig-scene-run` 17/17、`scan` 15/15（主包 1,836,200 B = 1,793.2 KB，2 MB 余量 260,952 B）、`money-test` PASS、`harness-run` 6/6（单独跑）；**预览码 19:56**（main 3,721,632 B / total 3,722,163 B / 分包 531 B，QR 47,386 B `992108e31ea6d7b9`，仅落盘）；详见 `docs/D7-研发UI面板报告.md`。
> **后续变更（2026-12-26 晚间，D8 火箭研发页签）**：科研面板接入原版 bundle 注入的「火箭」页签并居首（6 页签：火箭/通用/工厂/货舱/发射塔/可靠性），实现 8 艘太阳系火箭（麻雀/红隼/苍鹭/神鹰/信天翁/凤凰/猎户座/旅行者）× 4 部件（鼻锥/尾翼/隔热罩/引擎）、MK1..MK5（等级 0..4）、射程百分比（`pctAt`：麻雀鼻锥 +12.2%、隔热罩 +30%，<10 两位小数 / ≥10 一位小数）、锁定/解锁、圆点/箭头选火箭与「设为执飞」（`flyRocket` 写 `flags.lab.rocket`）、部件研发/宝石加速/视频减时复用 D7 槽位；`flags.lab` 镜像到 `OH.storage` 键 `starharbor.save.scr.lab` 且内容变化时调用 `OC.rocketTech.invalidate()`，头卡射程 = `START_KM(40) × OC.rocketTech.height(id)`（40 / 45 / 550 / 6500 / 1.7B KM）。修正 `ui-layer.js` 选中未解锁火箭时误显示空槽位详情卡的 UI 缺陷（`hideDetail` 加 `!m.rocket.unlocked`）。实测：`d8-rocket-run` **15/15**、`venue-run` **72/72**（含 `d8.uiRocket` 18 子条件 / `d8.rocketI18n` / `d7.uiResearch` / `d7.researchI18n`；8 张 `venue-d8-rocket-*.png` 逐张人工复查）、`d7-research-run` 18/18、`d4-recovery-run` 16/16、`numeric-baseline` 18/18、`d3-reliability-run` 18/18、`d2-atrium-run` 12/12、`d2-orbit-puzzle-run` 15/15、`platform-mock-run` 83/83、`orig-scene-run` 17/17、`scan` 15/15（主包 36 文件 **1,868,112 B = 1,824.3 KB**，2 MB 余量 229,040 B）、`money-test` PASS、`harness-run` 6/6（单独跑）；**预览码 21:32**（main **3,760,791 B** / total **3,761,322 B** / 分包 531 B，QR 48,022 B `10e71ef7d3ba0cf6`，仅落盘）。已知限制：bundle 中 `OCG.alt` 从未赋值（`altmap.js` 未进包）→ 实际运行默认仅麻雀解锁/可执飞，其余 7 艘的可用界面/设为执飞仅用临时测试桩验证（重载失效，不改游戏逻辑）；真机未验证（后置）。详见 `docs/D8-火箭研发报告.md`。
> **后续变更（2026-12-26 深夜，D9 星图与迁站）**：新增 `minigame/js/gameplay/altitude.js`（原版航程里程碑纯逻辑：运行时 cO 45 项太阳系 + proxima 30 / alpha 29 子系统归一，meta.alt v3 坏档归一，readyKm/incomeX/submit/40 余 API，无 toFixed）；bundle 重建 63 补丁（cO.techMult/techPart 接 rocketTech 修 HUD 射程口径、Nu() 收入倍率 ×incomeX、wu() 保留归一 meta.alt、落地 submit(h)，导出 cO/moveUp 只导出不调用，numeric-baseline 仍 18/18 容差未改）；venue `d9-venue-1` 安装 OH.altitude/OCG.alt 与落盘/Tu；底部导航第 5 项「星图」由灰盒改为真实面板（概览 rec/n/45/+X%、45 项分页中文里程碑与宝石/下一目标还差 KM、月球/火星/通往比邻星标签、站点只读预告 CAROUSEL→BOARD-01 就绪徽标、无执行按钮）；`d9-altitude-run` 22/22、`venue-run` 74/74（含 d9.uiStarMap/d9.starI18n，旧 ui.greyboxNav 与 D8 altStub 改真实语义）、既有回归全 PASS、scan 15/15（主包 1,962,083 B）、预览码 23:24 仅落盘（main 3,813,871 B / total 3,814,402 B / 分包 531 B，QR 47,738 B `561e8fe68ebc1dd3`）。D8 两条缺口（OCG.alt 未赋值→仅麻雀可执飞；顶栏 HUD KM 恒 40 与科研头卡 550 口径不一致）已解决；高站 tier 2–5 迁站/场景 UI 未接、OCG.star 星系航行未接、真机验证后置，本报告原有结论保留为当时口径。详见 docs/D9-星图与迁站报告.md。
> **后续变更（2026-12-27，D10 场景覆盖层）**：新增 `minigame/js/platform/overlay.js`（虚拟节点宿主：原版 `#callouts` 场景标注 + `#fxl` 飘字，VNode 语义/HTML-lite/qsa/transform toWindow·toWorld/飘字生命周期与 8 条 vfl 上限/hitAt·dispatchHit/snapshot·signature）；bundle 65 补丁（preamble 补真实 `tj/ej/oj`、`ea()` 标注内容→`OH.ovHtml`、命中回调→`OH.ovHit` 透传并记 `_k/_u`、`OH.api` 导出 `hC`；`$b(` 残留 0，数值/公式/存档未改）；`orig-host.js` 默认启用 overlay（`OH.overlay/el/qsa/ovHtml/ovHit`，`opts.overlay===false` 回落占位）；venue `d10-venue-1`（`OH.ovHit→ui.sceneFocus`、5Hz `hC` 刷新槽位、`diag.overlayOps/lastOverlayHit/overlayEvents`、快照 `overlay`）；`ui-layer.js`+`ui-i18n.js` 在 Canvas UI 层按原版 CSS/dltUp 关键帧绘制全中文标注与飘字（场景之上、HUD/面板之下，飘字 30fps 节流），接通场景点按→页签切换/卡片聚焦（UI 命中优先、面板打开不穿透、不购买不落盘）；`d10-overlay-run` 19/19、`venue-run` 76/76（含 `d10.uiOverlay`/`d10.overlayI18n`）、既有回归全 PASS、`numeric-baseline` 18/18 容差未改、`scan` 15/15（主包 2,048,172 B，2 MB 目标余量 48,980 B）、`harness-run` 6/6 单独跑；预览码 00:34 仅落盘（main 3,875,339 B / total 3,875,870 B / 分包 531 B / QR 46,290 B `10e0bc926b977576`），23:24（D9；main 3,813,871 B / total 3,814,402 B / 分包 531 B，QR 47,738 B `561e8fe68ebc1dd3`）为历史口径。本轮不做音效/触感/设置（归 D11）、不做 `bnLead` 引线与 `.crewr`、不做场景滚动/捏合；高站 tier2–5 与 `OCG.star` 仍后置。详见 docs/D10-场景覆盖层报告.md。

---

## 1. 背景：M1 收尾缺什么

M1-4b 之后，主循环/存档/首屏灰盒 UI 已在包内沙箱通过（`venue-run.mjs` 47/47），但方案 §13.2 与 M1 计划还缺两项：

1. **数值回归基线**：裁剪/补丁后的包内 bundle 必须与原版 25 脚本在**同存档、同固定步长**下数值一致（24h / 7d、续档、购买/建造路径、离线/追赶），且金标准可复跑；
2. **广告 / 云存档 Mock**：去内购/社交/排行/公会之后，仅保留微信官方激励视频/插屏与云存档；M1 先落平台层与 Mock（不接真实流量主/云开发），接口与数据结构沿用原版，M2/M4 再接触发点与真实后端。

---

## 2. 数值回归基线（M1-5a）

### 2.1 新增 `scripts/verify/numeric-baseline.mjs`

- **双运行**：Node `vm` 两个独立上下文，共用同一套最小垫片（假 `Date`/固定 `OC.clock.now()`、`OH.storage`/`localStorage` Map 存储、`OH` 占位元素与主画布垫片），分别加载
  - **A) 原版 25 个脚本**（`PUB` 源码，顺序与 `scripts/m1/build-orig.mjs` 的 `FILES` 一致，含等价 `PREAMBLE_STUBS`：UI 空操作、`LG()` 恒 false 等，与 bundle preamble 一致）；
  - **B) 包内 bundle**（`minigame/js/orig/bundle.js`，50 条补丁拼接成品，`OH.api` 全局别名）。
- **驱动一致性**：同一段 `DRIVER_SRC` 在两个上下文里逐字执行，只通过原版函数/状态交互（`fresh/stepTicks/setCash/actBuy/actBuild/saveRaw/restoreFrom/runBf/runOff/runSnapshot`）；快照含 `st` 全量 + `servedTotal/lifeBase/carry/job/gems/metaFlags/isNew/tips/momentLog/keyState/incBuf(±B)/boostExtra/earn60/stageBuilt/claim/saveWrites/saveChars`。
- **固定条件**：固定时钟 `BASE_CLOCK_MS = 1766000000000`、20Hz 固定步长 `tick(true)`、容差 `abs 1e-6 / rel 1e-9`；存档 JSON 比对时把随机 `userId` 归一为 `<uid>`；原版存档键 `launchpad.save.v4` 与包内 `starharbor.save.v4` 分别注入同一 raw 存档。
- **用法**：`node scripts/verify/numeric-baseline.mjs`（完整 ~25s，写 golden + report）；`--fast`（1h 冒烟 ~0.7s，不写 golden）；`--pub <dir>` 可指定原版目录。
- **产物**：`artifacts/m1/numeric-baseline-report.json`、`artifacts/m1/numeric-golden.json`。

### 2.2 场景与结果（18/18 PASS，25.4s）

| 场景 | 检查点 | 结果（两边逐字段一致） |
|---|---|---|
| A `fresh-24h-7d` | `fresh.init` / `3600s` / `21600s` / `86400s` / `259200s` / `604800s` + `24h.saveJson` | 现金 `750 → 478,750 → 2,878,750 → 11,518,750 → 34,558,750 → 80,638,750`；24h 存档 JSON 逐字节一致（`saveChars 7,905`） |
| B `saved-24h` | `saved.restore` / `+3600s` / `+86400s` | 24h 存档恢复到全新上下文：`t=86400 cash=11,518,750` → `t=90000 cash=11,998,750` → `t=176400 cash=23,518,750` |
| C `buys-path` | `buys.phase1.factory` → `phase2.cargo` → `phase3.tower` → `phase4.landing` → `phase5.seat` | 各阶段状态与现金一致：`t=600 cash=87,625`（`checkSpeed=2`）→ `t=1200 cash=340,540 served=232`（建 CARGO）→ `t=1800 cash=392,180 served=480` → `t=3000 cash=916,285 served=976 job=1 gems=1 foodSpeed=2`（建着陆场，合约 0→1 完成）→ `t=5400 cash=2,794,655.04 served=1,960`（seatSpeed 买入） |
| D `offline` | `offline.after60s` / `offline.Bf240` / `offline.runOffline3600` | `t=60 cash=6,750` → `Bf(240)` 后 `t=300 cash=40,083.33` → `runOffline(3600)` 后 `t=3900 cash=40,083.33`（离线追赶窗口按原版规则封顶） |

### 2.3 发现并修复的 bundle 缺陷

- 原版 `completeJob()`（`src/game.js`）在合约完成时调用 `jobFx(h)`（`src/ui/jobs.js`）与 `GG()`（`src/ui/hud.js`），并调用 `emit("job", h)`（`src/host.js`）；这 3 个标识符所在的脚本均未随包。此前 preamble 只补了 UI/场景类空操作，**合约首次完成即 `ReferenceError`**（M1-4 灰盒流程未走到合约完成，故未暴露；数值基线 C 场景建着陆场后 `served` 过阈值触发 `completeJob`）。
- 修复：`scripts/m1/build-orig.mjs` 的 preamble 追加 `function jobFx() {} function GG() {} function emit() {}`，并把 `'jobFx','GG','emit'` 追加到 `injected.preambleUiStubs`；**不新增补丁**（仍 50 条）。`jobFx` 仅为提示/飘字视觉，`GG` 仅清 `unitGhost`，`emit` 为宿主/统计事件——空操作不改变逻辑与数值，记入偏差。
- 重建：`node scripts/m1/build-orig.mjs --pkg` → `sources: 25 files, 369,217 B`、`patches applied: 50`、残留扫描不变、`vm.Script` 语法校验通过；bundle **373,329 B**，sha256 `8a50efb8e1d5aadb43dfe6021626d3a1aaf0d40b82ef99a0bab0c336eb717a7c`（M1-4b 为 373,135 B）。

---

## 3. 广告平台层与 Mock（M1-5b）

### 3.1 配置

- `scripts/m1/gen-ads-config.mjs`：在 `vm` 中执行原版 `config/ad-placements.js`，校验 **45 激励 / 26 perDay / 2 插屏**，生成包内 CJS `minigame/config/ads-placements.js`。新增品牌/第三方 SDK 关键字清洗（原版 `terraform_ad` / `discovery_ad` 的 `desc` 提到原后端名 → 替换为 `cloud-functions`），并在写出前用 `scan.mjs` 同款品牌正则断言 0 命中。
  - 产物：`minigame/config/ads-placements.js`（6,879 B，sha256 `f8b79506…`）：`REWARDED`（45 键，含 `desc` 与 26 个 `perDay`）、`INTERSTITIAL`（`active_play`/`app_open`）、`REWARDED_COUNT=45`、`PER_DAY_COUNT=26`、`INTERSTITIAL_COUNT=2`。
- 新增 `minigame/config/wx-ads.js`（3,479 B，sha256 `af6e5236…`）：
  - `AD_UNITS`：4 个激励位桶 `boost / general / high / offer`，`rewarded` 广告位 id 默认留空（→ Mock）；流量主开通后在 MP 后台建位并回填即可切真位；
  - `PLACEMENT_BUCKET`：45 个激励位 → 桶的全映射（boost 10：收入/合约/快车道/点击/研究/建造/扩建/扫描/远征/燃料；general 8：离线/合约/每日双倍、商店现金、虫赏、转盘、声望、飞行；high 7：宝石/船员包/猎头/周赛/高分票/机构两种；offer 20：世界竞技/部族/赛季/地图事件/信号搜寻/海底链路）；
  - `INTERSTITIAL_UNITS`：仅 `active_play`（`app_open` 为原版启动补偿位，微信无对应能力，M1 不启用）；
  - `RULES`：`rewardedCooldownMs: 0`（原版激励只有并发锁、无冷却）、`interstitialCooldownMs: 30000`（原版 `services/ads.js` 的 30 秒）、`dailyReset: 'local-day'`；
  - `MOCK`：`outcome`（`completed/dismissed/load-failed/show-failed/interrupted`）、`rewardDelayMs: 600`、插屏延迟与结果。

### 3.2 `minigame/js/platform/ads.js`（24,972 B，sha256 `b9f4d562…`）

- **API**：`createAds({ wx, storage, config, placements, now, timer, mock, rules })` → `{ id, showRewarded / showRewardedAd（原版同名别名）, showInterstitial, handleHide, capLeft, consumeCap, placementInfo, snapshot, resetDaily, setMock, lastResult }`。
- **返回结构**兼容原版 `services/ads.js`（`rewarded/reward/placement/status/shown/fulfillment/attemptId/delivery{provider,totalDurationMs,errorCode?}`），并补 `reason`、`errorCode`、`capLeft`、`interrupted`、`provider`。
- **激励位逻辑**（对应原版 `he()`）：
  - 位置校验 `unknown-placement` → 开关 `disabled/ads_disabled` → 并发锁 `busy/ad_already_in_flight` → 每日上限 `capped/daily_cap`（原版由调用方先查 `capLeft`，本层入口再做一次保护，结果一致）→ （cooldown 默认 0）；
  - **Mock**：延迟 `rewardDelayMs` 后按 `outcome` 结算——`completed` 发奖并 `used[placement]++`、`completed++`、持久化到存储键 `ads.daily`（`{ day, completed, used }`，本地日重置，同原版结构）；`dismissed` 不发奖不占上限；`load-failed`（`no_fill`）、`show-failed`（`mock_display_failed`）静默失败不占上限；
  - **真位**：按 `adUnitId` 缓存 `wx.createRewardedVideoAd` 实例（同桶复用），`onClose(res)` 仅在 `isEnded=true` 发奖；先 `show()` 失败再 `load() → show()` 重试一次；`load` 失败记 `load-failed/no_fill`，`show` 两次失败或展示中 `onError` 记 `show-failed/show_failed`；
  - **切后台中断**：`handleHide()` 对进行中的 **Mock 与微信真位**（含插屏）统一按 `dismissed/interrupted` 结算——不发奖、不占上限、释放并发锁；真位在中断后若仍晚到 `onClose/onError`，因 `pending` 已结算会被忽略，不会重复发奖。
- **插屏**（对应原版 `we()`）：仅 `active_play` 启用；30 秒冷却（`too_soon`）；`force:true` 可绕过（调试/原版强制展示）；`app_open` 返回 `not_enabled`；Mock 与真位（`createInterstitialAd → load() → show()`）双通道。
- **每日上限持久化**：`storage` 注入（宿主传 `platform/storage.js`）；重启后同日恢复上限计数，跨本地日自动清空。

### 3.3 `minigame/js/platform/cloud-save.js`（29,390 B，sha256 `00c69a9e…`）

- **协议字段**沿用原版 `services/vaultFirebase` + `src/cloud.js`：`schemaVersion=1`、`uid`、`revision`、`saveVersion(=5)`、`minWriterVersion`、`payloadJson`、`payloadHash`、`writerInstallId`、`resetGeneration`、`createdAt`、`platform`；**上限 450,000 字节**（`MAX_PAYLOAD_BYTES`，同原版 `maxPayloadBytes:450000`）；写盘节流常量 `WRITE_INTERVAL_MS=120000`、`COVER_WRITE_INTERVAL_MS=600000` 一并导出供上层编排。
- **纯 JS SHA-256 + UTF-8 字节计数 + 规范 JSON**（键排序、跳过 `undefined`），不依赖 `crypto.subtle`/`TextEncoder`/DOM/eval；与 Node `crypto` 逐值比对一致。
- **本地优先**：
  - 本地元数据 `cloud.meta = { uid, revision, hash, saveVersion, syncedAt, dirty }`、安装 id `cloud.install`、备份槽 `cloud.bak.0..2`（环形最近 3 份，写满覆盖最旧）；
  - `pull(localJson, { localSource })`：`cloud_empty` / `in_sync` / `remote_adopt`（本地无档直接用云端）/ `remote_newer`（本地未改、远端更新，返回 `remoteJson + head`，由 `acceptRemote` 落元数据）/ `local_ahead`（本地有未同步修改、远端未变）/ `conflict`（本地有改且远端已变、或新设备本地有档、或 `localSource='backup'`，同原版备份源一律冲突）/ 失败状态 `offline`、`error`、`too_large`、`invalid-head`（`schema/uid/revision/saveVersion/minWriterVersion/payloadHash/resetGeneration`）、`invalid-payload`（`missing/size/hash/json/version`）——全部带 `localIntact: true` 且**不写本地、不覆盖远端**；
  - `upload(localJson)`：超限直接 `too_large`（不截断、不上传）；`getHead` 失败静默返回并标 `dirty`；`head.payloadHash === 本地 hash` → `in_sync`；`head.revision > 本地 meta.revision` → `conflict/revision_conflict`（不覆盖，除非由冲突已确认的 `resolve('local')` 发起）；正常 `revision+1` 的 CAS PUT，`provider.put` 校验 revision 连续性、字节上限与 `payloadHash`；冲突时返回 `conflict` 并保留远端；成功后写元数据并推入本地备份环；
  - `resolve('local' | 'cloud')`：`local` → 以当前 head 为基上传新 revision；`cloud` → 把本地冲突档存入备份（`reason:'pre_cloud'`，同原版 `save_pre_cloud` 语义）、元数据切到远端 revision 并返回云端 json；无冲突返回 `no_conflict`；`acceptRemote(json, head)` 校验 hash 后落元数据；
  - `setUid(nextUid)`（换 openid）：uid 变化即清空当前 uid 的 meta/冲突/lastError，云存档按 uid 隔离；`state()` 返回模式、uid、installId、revision、hash、dirty、conflict、backups、lastError、stats；
  - `restoreBackup(slot)` / `listBackups()` 本地恢复。
- **适配器**：
  - `createMockProvider({ remote })`：内存远端（多设备共享同一 `remote`），支持 `setOffline`、`failNext(n, kind)`、`corruptNext(type)`（`payload-sha/payload-json/payload-size/head-schema/head-uid/head-hash/head-hash-mismatch`）、`setOnPut(fn)`（模拟 CAS 竞争）、`dump()`；
  - `createWxCloudProvider({ call })`：微信云开发/云函数预留，`call(op, args)` 映射 `save.getHead` / `save.getPayload` / `save.put`，未注入 → `unavailable`（静默降级），网络/离线异常映射 `offline`。

### 3.4 `minigame/js/stage/venue.js` 挂接（`m1-venue-5`，30,415 B，sha256 `fa150982…`）

- 启动时创建 `adsMod.createAds({ storage: storageMod.createStorage('starharbor.') })`，挂到 `G.OC.services.ads`（原版 `src/host.js` 的 `RewardedAd(e)` 通过 `OC.services.ads.showRewardedAd(e)` 路由，adUnitId 留空时走 Mock）；
- `wx.onHide` 回调里调用 `adsSvc.handleHide()`（中断进行中的广告；`diag.adsHideInterrupts` 计数），随后才 `persistSave('hide')`；
- 诊断：`diag.services = { ads: snapshot }`，`GameGlobal.__starharbor.snapshot().services.ads` 可读（`venue-run` 报告 `snapshotInitial.services.ads.mode = 'mock'`、`enabled=true`、`caps=26`）；原版 `OC.services.ads` 的其余字段（`interstitials` 等）M2/M4 按需补。
- 云存档实例不在启动时创建（需 openid 由宿主登录后注入 `uid`），平台层已可独立使用。

### 3.5 平台层沙箱 `scripts/verify/platform-mock-run.mjs`（83/83 PASS）

| 分组 | 覆盖点 |
|---|---|
| `ads.config`（4） | 45/26/2 计数；45 键全映射且无多余键；默认广告位 id 全空；插屏仅 `active_play`；冷却 30,000ms / 激励 0 |
| `ads.mock`（19） | 模式/placementInfo/capLeft；看完发奖与 daily 持久化；`shop_gems_ad` perDay=3（3 次成功第 4 次 `capped`）；`dismissed` 不发奖不占上限；`load-failed`/`show-failed` 不占上限；并发连点 `busy` 且首调仍完成；`handleHide` 中断不发奖、释放锁、之后可再播；重启恢复计数；跨日重置；未知位；开关关闭；45 个激励位全部可完成一次（无广告位全流程可玩） |
| `ads.interstitial.mock`（6） | 完成；30s 冷却 `too_soon`；`force` 绕过；冷却后可播；`app_open` `not_enabled`；未知位 |
| `ads.wx`（13） | 模式判定；假 `wx` 对象：`isEnded=true` 发奖、同桶复用实例；`isEnded=false` 关闭不发奖不占上限；首次 `show` 拒绝 → `load+show` 重试成功；`load` 失败 `no_fill`；两次展示失败 `show_failed`；展示中 `onError`；展示中切后台 `handleHide` 中断（激励与插屏）且晚到 `onClose`/`show` 完成不二次发奖；插屏真位 `load→show`；无广告位 id 时即使宿主支持也回退 Mock |
| `cloud.crypto`（4） | SHA-256 对 Node `crypto`（空串/ASCII/中文/长串/JSON）；UTF-8 字节计数；规范 JSON 排序；encode 哈希稳定 |
| `cloud.flow`（5） | 超限拒绝（`too_large`，远端不写）；450,000 字节边界允许、+1 拒绝；空云 `cloud_empty`；首传 rev1 元数据/远端一致；再拉 `in_sync` |
| `cloud.devices`（4） | 设备 B 同档 `in_sync`；设备 A 推 rev2；设备 B `remote_newer`；`acceptRemote` 后 `in_sync` |
| `cloud.conflict`（6） | 双向冲突（本地 hash / 远端 revision+hash / summary）；`resolve('local')` 以 rev4 上传本地档；无冲突 `no_conflict`；设备 A 冲突 → `resolve('cloud')` 采用云端并留 `pre_cloud` 备份 |
| `cloud.corrupt`（9） | payload 哈希/JSON/超限、head schema/uid/哈希格式/哈希不符、payload 版本不符 → 全部拒绝且本地元数据与远端载荷不变，恢复后仍 `in_sync` |
| `cloud.offline`（4） | 离线拉取静默；离线上传标 dirty 且远端不变；网络错误 `error`；恢复后上传成功（rev5）且清 dirty |
| `cloud.dirtyfresh`（1） | 新设备离线首传标 dirty（revision 0）后联网：面对已存在远端档 → `conflict`（本地 hash 完整、远端不覆盖）；无 meta 的新设备遇远端档同样 `conflict`；采用远端档后 `in_sync` |
| `cloud.cas`（1） | `put` 前另一端推进 revision → CAS 拒绝 `conflict/revision_conflict`，远端载荷仍为 v1、本地 revision 不变 |
| `cloud.restart`（2） | 4 次上传后备份环仅最近 3 份（最旧被覆盖）、`restoreBackup` 取回最新、越界 `not_found`；新实例恢复 revision/hash/dirty/backups/installId 且 `pull` `in_sync` 不重复上传 |
| `cloud.uid`（2） | 换 openid 后元数据清空、新 uid `cloud_empty`、首传 rev1；两 uid 远端载荷互不覆盖；切回旧 uid 重新 `in_sync` |
| `cloud.wxcloud`（3） | 未配置 `unavailable`；注入 `call` 后上传 rev1 + `in_sync`；网络异常映射 `offline` 且本地完整 |

---

## 4. 回归与预览码

| 项 | 结果 |
|---|---|
| `node scripts/verify/scan.mjs` | **15/15 PASS**；主包 1,481.5 KB（1,517,086 B）/ 4,096 KB 硬门禁，余量 2,614.5 KB（2,677,218 B）；2 MB 目标余量 566.5 KB（580,066 B，WARN 通过）；总包 1,482.0 KB；31 个文件；品牌词 0、DOM 0、`$`/¥ 0、新代码 eval 0 |
| `node scripts/verify/money-test.mjs` | PASS（59 个值 + 5 个规范样例，`mismatches=0`） |
| `node scripts/verify/venue-run.mjs` | **47/47 PASS**（`snapshotInitial.services.ads = { mode:'mock', enabled:true, busy:false, caps:26 }`） |
| `node scripts/verify/numeric-baseline.mjs` | **18/18 PASS**，25.4s（bundle 373,329 B） |
| `node scripts/verify/platform-mock-run.mjs` | **83/83 PASS** |
| `node scripts/verify/orig-scene-run.mjs` | **17/17 PASS** |
| `node scripts/verify/harness-run.mjs` | **6/6 pass**（webgl2/webgl1/hostdom + subprobe-fail/noentry/hang） |
| devtools `cli preview` | 成功（AppID `wxd0a7f1598f38eeaf`，23:14）；`artifacts/m1/devtools-preview-qr.png`（47,783 B，470×470）与 `devtools-preview-info.json`：编译口径 **total 3,309,723 B / main 3,309,192 B（3.15 MB / 4 MB）/ 分包 531 B** |

**M1 收尾口径**：方案 §12.3 的 M1 条目中「模块裁剪、wx 适配、打包、数值回归基线、广告/云存档 Mock、灰盒可玩主循环」均已有本地证据；剩余为原版覆盖层（标注/飘字/瓶颈引线）与 M2 UI 精修、真机统一复测。

---

## 5. 偏差与限制

**有意偏差（均已记录）**

1. **bundle preamble 增加 `jobFx/GG/emit` 空操作占位**：三者在原版分别属于 UI toast/金币（`ui/jobs.js`）、清 `unitGhost`（`ui/hud.js`）、宿主/统计事件（`src/host.js`），未随包；空操作不改变经济与状态数值（数值基线 18/18 验证）。
2. **广告每日上限在平台层入口再校验一次**：原版由调用方先查 `capLeft`、完成后再 `useCap`；本层在 `showRewarded` 入口返回 `capped/daily_cap`（不发奖、不展示），最终行为与原版上限一致。
3. **激励冷却默认 0**：保留 `RULES.rewardedCooldownMs` 字段供后续调节，不改变原版「仅并发锁」的行为。
4. **Mock 通道的 4 个结果分支**（看完/关闭/加载失败/展示失败）与 `rewardDelayMs=600` 为测试/无广告位降级语义，原版用模拟遮罩；真位路径不经过这些分支。
5. **插屏只启用 `active_play`**：`app_open`（启动补偿位）在微信无对应广告能力，保留配置键但不启用；插屏节奏编排（原版 `services/interstitials.js`）留待 M4。
6. **广告配置 `desc` 品牌词清洗**：原版 `terraform_ad`/`discovery_ad` 描述里的原后端名替换为 `cloud-functions`，`perDay` 与键名不变。
7. **云存档简化点**：原版 `src/cloud.js` 的 identity marker/多设备设备锁、`device_only_conflict`、云端历史归档槽（`playerSaveBackups`）、`save_recovery_pair` 等账号恢复流程未在本层实现；M1 只保留本地优先、CAS、SHA-256、450KB、3 份本地备份、冲突选择与坏档拒绝，满足 Mock 验收；`wxcloud` 适配器只定义 `save.getHead/getPayload/put` 三个云函数操作（真实后端 M4 落地）。
8. **云存档 `saveVersion` 固定为 5**（原版 `vault.SV`），`minWriterVersion = min(saveVersion, 5)`；`resetGeneration` 原样透传。
9. **本地备份存的是同步载荷 JSON**（最近 3 份，环形），不含原版 `save_pre_cloud/save_corrupt/local_corrupt` 等全部槽位；`resolve('cloud')` 的冲突前本地副本以 `reason:'pre_cloud'` 存入备份环。
10. **venue 仅挂接 `OC.services.ads`**：原版 `OC.services` 的 `interstitials/remoteConfig/...` 未挂；云存档实例等宿主取得 openid 后再创建（M4）。
11. **当前包内广告全部为 Mock（重要）**：`config/wx-ads.js` 的 4 个激励位与 `active_play` 插屏 `adUnitId` 均为空，`MOCK.outcome = 'completed'`，因此**当前预览包中每次激励视频/插屏都会在 600ms / 300ms 延迟后按「已完成」直接发奖，不播放真实广告**。这是 M1 的平台层 Mock（方案 §13.5「无广告位时全流程可玩」与测试用），**不是可上线状态**：M4 必须回填流量主广告位 id（真位路径已验证 `isEnded`/关闭/重试/`onError`/中断，但未接过真实广告位），并复核微信广告合规与隐私指引；禁止带空广告位配置提审。

**限制与未验证**

1. **真机未测（M1-3/M1-4/M1-4b/M1-5）**：用户已关闭 VPN；预览码已按最终包重生成（最新 13:48，见上；**后续已更新至 18:03、再更新至 18:42、再更新至 19:04、再更新至 19:56、再更新至 21:32（D8）、再更新至 23:24（D9 历史口径；main 3,813,871 B / total 3,814,402 B / 分包 531 B，QR 47,738 B `561e8fe68ebc1dd3`）、最新更新至 00:34（D10；main 3,875,339 B / total 3,875,870 B / 分包 531 B，QR 46,290 B `10e0bc926b977576`），见文首后续变更注记**）；真机复测需扫码确认：场景 + HUD/升级卡/分页/转屏/续档/离线结算/无报错，以及 `GameGlobal.__starharbor.snapshot().services.ads`（`mode:'mock'`、`caps` 26 项、`day/completed/used`）；另可观察 `diag.adsHideInterrupts`（切后台中断计数）。
2. **真实流量主广告位未验证**：`adUnitId` 全空，真位路径只在假 `wx` 对象上验证（`isEnded`、关闭、重试、`onError`、插屏 `load→show`）；MP 后台建位回填后的真实填充率、弱网、审核与频控需 M4 在真机/体验版验证。
3. **真实微信云开发后端未接**：`createWxCloudProvider` 只以假 `call` 验证协议映射；云函数鉴权、配额、真实弱网/超时重试与多设备真冲突时序需 M4 联调。
4. **原版 `services/ads.js` 的远程开关/隐私同意/统计埋点/`OCNative.max` 事件** 未迁移（首版不接第三方统计、无内购、无 `OCNative`）；M4 按微信隐私与广告合规要求补 `wx.getPrivacySetting`/隐私授权流程。
5. **数值基线覆盖**：固定 20Hz `tick(true)`、未引入随机种子差异场景（原版 sim 无随机经济分支时等价）；未覆盖 `moveUp` 换场、prestige、卡片/研究/离线奖励领取等 M2 以后系统；数值回归仅覆盖 25 个随包脚本的现有逻辑。
6. **预览码文件扩展名**：`devtools-preview-qr.png` 实际为 JPEG 数据（470×470，工具输出如此，历史同），扫码可用。

---

## 6. 下一步

1. **真机统一验证（用户扫码）**：用最新 13:48（后续 18:03、再更新至 18:42、再更新至 19:04、再更新至 19:56、再更新至 21:32（D8）、最新 00:34（D10；main 3,875,339 B / total 3,875,870 B / 分包 531 B，QR 46,290 B `10e0bc926b977576`）；D9 历史口径 23:24（main 3,813,871 B / total 3,814,402 B / 分包 531 B，QR 47,738 B `561e8fe68ebc1dd3`））预览码复核 M1-3/M1-4/M1-4b/M1-5/D3/D2 核心模块/M1-6/M1-7（场景完整显示与等高底栏/收起展开、HUD、页签/升级卡、分页横滑、转屏、续档、离线、无报错、点击有响应、`snapshot().ui/.save/.services.ads`、`snapshot().hostViewport`、`snapshot().camera.worldY`、`snapshot().clock`）；回传截图或现象。
2. **M2 UI 精修与覆盖层**：重建原版标注/飘字/瓶颈引线、HUD 状态条/里程碑、底部导航真实页面；把 `LG()` 切回原版金币飞入语义；按脏区重绘降低 6Hz 全屏纹理上传。
3. **M1 剩余可选补测**：安全区极值（0/59/34）、横屏、WebGL1 在 venue 视角下的复核；如需在 devtools 复测编译体积，继续用 `cli preview` 口径记录。
4. **M4 广告/云存档联调**：申请流量主并回填 4 个激励位 + 1 个插屏位、接入激励触发点（离线双倍/增益/每日奖励/商店等按原版 `ad-placements` 逐项）、云函数后端与隐私指引；在真机跑 `platform-mock-run` 对应的验收清单（看完/关闭/加载失败/连点/切后台/上限/重启/冲突/弱网/换 openid/450KB 边界）。

---

---

## 7. 后续迭代记录

- **2026-12-25 深夜（D3 首版，另一份报告）**：按用户指示「广告仅代码预留、云存档联调放在最后一步」，优先实现 D3 发射失效率与可靠性科技：bundle 补丁 50→52（**373,684 B**，sha256 `1e18da58…`；新增实时 `tick(true)` 发射分支判定钩子与 `wu()` 透传 `meta.reliability`），`numeric-baseline.mjs` 仍 **18/18 PASS**（未设 `OH.relFail` 时 bundle 行为与原版一致）；`platform-mock-run.mjs` 83/83 不变；`venue.js` 升 `d3-venue-1`；新增 `scripts/verify/d3-reliability-run.mjs` 18/18 与 `venue-run.mjs` 55/55（旧 47 + 新 8，含 375×667 矮屏科研面板与中文避头尾折行断言）；`scan.mjs` 15/15（主包 1,512.0 KB）；devtools 预览码 00:13 按最终包重生成（main 3,348,757 B / total 3,349,288 B / 分包 531 B，QR 47,502 B），**取代本报告中的 23:14 旧预览码**。详见 `docs/D3-发射失效率与可靠性科技报告.md`。
- **2026-12-26 凌晨（D2 玩法 A「星轨校准」核心模块切片，另一份报告）**：按用户「持续完成其他功能开发」，在 D3 后新增 `minigame/js/gameplay/orbit-puzzle.js`（22,924 B：镜面光束规则/分层 BFS 解算器/30 关固定种子关卡/每日日期种子题/星图点奖励默认 10·30·30/`meta.orbitCal` 归一化与服务）与 `scripts/verify/d2-orbit-puzzle-run.mjs`（**14/14 PASS**）；bundle 新增 1 条补丁（52→53，**374,186 B**，sha256 `a80f8fe0…`：`wu()` 白名单透传 `meta.orbitCal`，无字段不写入），`numeric-baseline.mjs` 仍 **18/18 PASS**（数值与存档 JSON 不变）、`d3-reliability-run.mjs` 18/18、`venue-run.mjs` 55/55、`platform-mock-run.mjs` 83/83、`money-test.mjs` PASS、`orig-scene-run.mjs` 17/17、`harness-run.mjs` 6/6（单独重跑）；`scan.mjs` 15/15（主包 1,534.9 KB / 4,096 KB，2 MB 目标余量 513.1 KB）；devtools 预览码 00:23 按最终包重生成（main 3,377,735 B / total 3,378,266 B / 分包 531 B，QR 46,190 B），**取代 00:13 旧预览码**。本切片无 UI（模块未被 venue 加载）；详见 `docs/D2-星轨校准核心模块报告.md`。
- **2026-12-26 中午（M1-6 UI 遮挡/等高/收起修复，另一份报告）**：按用户真机截图反馈（「UI 遮挡游戏界面、发射塔面板高于其他三个、无法收回」），把原版 `#sim` 位于 HUD 与底部 UI 之间的结构还原为「场景视口内缩」：`ui-layer` 计算 `viewport` 并回调 `onViewport` → `venue.js`（`m1-venue-6`）调 `OH.setViewport(top, vh)` → `orig-host.js` 收窄 `OH.viewport`（新增 `oy/top/bottom/winW/winH/insets`、`getViewport`）并触发 resize；bundle 新增 2 条补丁（53→55，**374,220 B**，sha256 `69b5c1c9…`：`ig.world.position.y = OH.viewport.oy || 0`；画质切换 `renderer.resize(OH.winW || a.clientWidth, OH.winH || a.clientHeight, n)`）。底部面板改为等高分层：30px 信息行共用（提示条 / 发射塔失效率 / 收起态文案 + 右侧 46×22「收起/展开」按钮）、8px 分页槽恒定保留，390×844 四页签及分页态面板顶边均为 554；新增收起态（只留信息行 + 导航、`hits = 6`、场景视口 623、相机重算、滑动 `reason = 'collapsed'`、不持久化）。验证：`venue-run.mjs` **57/57 PASS**（+`ui.sheetEqualHeight`、`ui.sheetCollapse`，旧布局/命中/相机断言全部更新为严格新数值），`d2-orbit-puzzle-run.mjs` 14/14、`d3-reliability-run.mjs` 18/18、数值基线 **18/18**（数值/存档不变）、`platform-mock-run.mjs` **83/83** 不变、`money-test.mjs` PASS、`orig-scene-run.mjs` 17/17、`scan.mjs` 15/15（主包 **1,543.4 KB** / 4,096 KB，2 MB 目标余量 504.6 KB）、`harness-run.mjs` 6/6（单独运行）；devtools 预览码 13:12 按最终包重生成（main 3,387,312 B / total 3,387,843 B / 分包 531 B，QR 46,591 B）；375×667 展开态两侧黑边（原版固定宽行为）与信息行在发射塔页签替代提示条已记录为偏差，真机复核待扫码；详见 `docs/M1-6-底部面板等高布局与场景视口修复报告.md`。
- **2026-12-26 中午（M1-7 真机触摸失效与时钟单位修复，另一份报告）**：真机调试反馈「点击任何区域均无效」；控制台 `[wxapplib] [common reportUserBehavior] handleAction {...}` 为微信基础库正常行为上报（`errno:0`、`errMsg:"reportUserBehavior:ok"`），非错误。根因：真机 `wx.getPerformance().now()` 为微秒、开发者工具为毫秒，`platform/clock.js` 直接当毫秒用 → 点击时长放大 1000 倍（全部超 `TAP_MAX_MS = 800` 被丢弃）、帧步长亦放大 1000 倍；`env.js` 的 `performance` 兜底同受影响。修复：`clock.js` 单位标定（`calibrate()` 按读数增量/墙钟增量判定 0.001/1/1000，不可用则弃用，新增 `info()`）；`env.js` 全局 `performance.now()` 毫秒归一化（兜底用 `clock.now()`、非毫秒宿主原地换算，`__starharborEnv.perf` 诊断）；`venue.js` 升 `m1-venue-7` 且 `snapshot().clock` 暴露 `{source, scale, envPerf}`；`venue.html` 支持 `perfunits=/perfglobal=` 微秒模拟；`orig.html` 补 `clock.js` 预加载；`venue-run.mjs` **58/58 PASS**（+`clock.perfUnits`：微秒模拟下经真实 `wx.onTouchStart/End` 点击「发射塔」生效、墙钟 1.21s、`perf.elapsed` 增量 1.201s、恢复毫秒后 `scale:1`）；其余回归：`d2` 14/14、`d3` 18/18、`numeric-baseline` 18/18、`platform-mock-run` 83/83、`money-test` PASS、`orig-scene-run` 17/17、`scan` 15/15（主包 1,548.9 KB / 4,096 KB，2 MB 目标余量 499.1 KB）、`harness-run` 6/6（单独运行）；bundle 未变（55 条补丁 374,220 B）；预览码 13:48 重生成（main 3,393,952 B / total 3,394,483 B / 分包 531 B，QR 46,891 B）。灰盒可点：4 页签/升级卡/「收起/展开」/「科研」；占位无响应：商店/订单/星图、场景画面、未开面板时的「发射」；真机确认待扫码（回传 `snapshot().clock / ui.stats.lastTap / errors`）；详见 `docs/M1-7-真机触摸失效与时钟单位修复报告.md`。

*本报告数据来自 2026-12-25 本机运行 `node scripts/verify/{numeric-baseline,platform-mock-run,scan,money-test,venue-run,orig-scene-run,harness-run}.mjs`、`node scripts/m1/build-orig.mjs --pkg`、`node scripts/m1/gen-ads-config.mjs` 与 `cli preview`（端口 10273）的输出，以及 `artifacts/m1/{numeric-baseline-report,numeric-golden,platform-mock-report,venue-package-report,devtools-preview-info}.json`、`artifacts/m0/{scan-report,money-test,harness-report}.json`、`artifacts/m1/devtools-preview-qr.png`。*

> **后续变更（2026-12-27，D11 音效·触感·设置）**：D11 已接通 15 音程序化音效、微信触感、设置随主存档持久化与全中文设置面板；`d11-audio-run` 30/30、`venue-run` 78/78、全量回归与 scan 15/15，主包 1,957,783 B（2 MB 目标余量 139,369 B）；当时预览码落盘北京时间 11:40:52（D11 历史口径；D12 最新为 12:31:05）（main 3,907,120 B / total 3,907,651 B / 分包 531 B，QR 46,552 B `598c185957b93adf`；D10 00:34 保留历史口径）；真机音频与触感统一后置，偏差与未做见报告。详见 docs/D11-音效触感与设置报告.md。

> **后续变更（2026-12-27，D12 M2 界面精修）**：D12 已完成主题 token 化（新增 ui-theme.js 2,918 B）、ui-layer 接入与 hex/rgba 归零、press/panelIn/focus/buyPulse/denyShake 五类动效、排版 QA 仪器、snapshot.theme/motion/qa 与商店行高 120；d12-ui-run 18/18、venue-run 80/80、全量回归与 scan 15/15，主包 1,967,894 B（2 MB 目标余量 129,258 B）；预览码最新落盘北京时间 12:31:05（main 3,920,389 B / total 3,920,920 B / 分包 531 B，QR 47,356 B sha256 前16 c41b8b9e77d0cdba；info 276 B a82293e9c42fef5f），D11 11:40:52 保留历史口径；真机后置，偏差与未做见报告。详见 docs/D12-M2界面精修报告.md。

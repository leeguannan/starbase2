# D2 玩法 B「星港观景台」核心模块报告（首切片：收藏 / 布置 / 星图点消费 / 存档）

| 项 | 内容 |
|---|---|
| 日期 | 2026-12-26 下午 |
| 起因 | 用户指示「我希望你可以持续推进，直至必须我确认或者验证为止」——在 D2-A 完成后继续推进方案 §4.2 玩法 B「星港观景台」的**核心切片**（收藏、布置、解锁、星图点消耗出口、存档、测试；UI 留待下一片） |
| 结论 | **PASS（Node 模块 + Node vm bundle 沙箱）**：① 新增 `minigame/js/gameplay/atrium.js`（**16,222 B**，sha256 `7f8369da7c399674…`）：5 槽位（`bay/sky` 设施、`sign` 灯牌、`rocket` 火箭模型、`badge` 徽章）× 13 件收藏（设施 4 / 灯牌 3 / 火箭模型 3 / 徽章 3；3 主题 `starport 星港` 5 件、`orbit 轨道` 4 件、`aurora 极光` 4 件）；解锁来源＝免费默认 3 件、星图点购买（7 件合计 **420** 星图点，经注入的 `spendPoints(n)` 先扣后落库）、只读里程碑（累计发射 10/100 次、星轨校准通关 10 关，达成即拥有、不落盘）；集齐主题自动获得称号（星港建造师/轨道设计师/极光收藏家，派生不落盘）；`place/clear` 校验类型/拥有/唯一占用，购买时若对应类型有空槽自动摆入；`normalize()` 坏档/旧档回默认布置（`bay=dock, sign=sign-orbit, rocket=rocket-model`）。② `orbit-puzzle.js` 新增 `spend(amount)`（**26,612 B**，`e838a62148974c01…`）：非法/不足不扣，成功扣点并 `notify('spend')`；星图点不再是「只增不减」。③ `scripts/m1/build-orig.mjs` 新增第 **56** 条补丁：`wu()` 白名单透传 `meta.atrium`（`owned` 数组截断 40、`placed` 仅 5 个槽位字符串各截断 24；缺失不写入）；bundle 重建 **374,785 B**（sha256 `ed2f9a8d2be6f62d…`，56 补丁，残留检查不变）。④ `venue.js` 升 **`d2-venue-2`**（**38,034 B**，`f5d3c4ae33741992…`）：bootOrig 之后创建 `atrium` 服务（`OH.atrium` 接缝、`snapshot().services.atrium`、`diag.services.atrium`），`orbit` 的 `onChange` 增 `spend → orbitDirty`，新增 `atriumDirty → persistSave('atrium')`；本轮**无 UI**（入口/面板留待下一片）。⑤ 新增 `scripts/verify/d2-atrium-run.mjs`（**38,720 B**，`99a084aa20fa8cf6…`）**12/12 PASS**（约 50 ms）；`venue-run.mjs` **60/60 PASS**（新增 `d2.atriumService`：默认布置/计数/只读进度/星图点 70 联动/存档 `meta.atrium` 默认）；其余回归全过：`d2-orbit-puzzle-run` 15/15、`d3-reliability-run` 18/18、`numeric-baseline` 18/18（bundle 零数值影响）、`platform-mock-run` 83/83、`orig-scene-run` 17/17、`scan` 15/15（主包 **1,611.7 KB**，2 MB 目标余量 436.3 KB）、`money-test` PASS、`harness-run` 6/6（单独跑）。⑥ 预览码 15:23 重生成（main 3,479,677 B / total 3,480,208 B / 分包 531 B，QR 46,764 B）。⑦ 真机未验证（用户后置） |
| 改动文件 | `minigame/js/gameplay/atrium.js` **新增** 16,222 B `7f8369da7c399674` · `minigame/js/gameplay/orbit-puzzle.js` 26,612 B `e838a62148974c01` · `minigame/js/stage/venue.js` 38,034 B `f5d3c4ae33741992` · `minigame/js/orig/bundle.js` 374,785 B `ed2f9a8d2be6f62d`（56 补丁） · `scripts/m1/build-orig.mjs` 29,402 B `9c52d7bc0fe935fa` · `scripts/verify/d2-atrium-run.mjs` **新增** 38,720 B `99a084aa20fa8cf6` · `scripts/verify/venue-run.mjs` 154,820 B `d6a70b1df83425d3` |

> 口径：sha256 前 16 位十六进制；大小单位 B。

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

## 0. 结论

| 项 | 结果 |
|---|---|
| 结论 | **PASS（Node 模块 + bundle 沙箱；venue 服务挂载已在 Chrome 包内沙箱验证）** |
| venue 版本 | `d2-venue-1` → **`d2-venue-2`**（`VENUE_VERSION`） |
| 主包 | 33 文件 **1,650,395 B = 1,611.7 KB** / 4,096 KB（4 MB 余量 2,484.3 KB，2 MB 目标余量 436.3 KB）；分包 1 文件 472 B；总包 1,612.2 KB |
| bundle | 56 补丁 **374,785 B**（sha256 `ed2f9a8d2be6f62d…`），残留扫描 `navigator` 3 / `fetch` 2 白名单、其余 0 |
| 模块测试 | `d2-atrium-run.mjs` **12/12 PASS**（产物 `artifacts/d2/d2-atrium-report.json`） |
| venue 沙箱 | `venue-run.mjs` **60/60 PASS**（旧 59 + 新 `d2.atriumService`） |
| 其余回归 | `d2-orbit-puzzle-run` 15/15、`d3-reliability-run` 18/18、`numeric-baseline` 18/18、`platform-mock-run` 83/83、`orig-scene-run` 17/17、`scan` 15/15、`money-test` PASS、`harness-run` 6/6（单独跑） |
| devtools 预览码 | **15:23** 按最终包重生成：main **3,479,677 B** / total **3,480,208 B** / 分包 531 B；`artifacts/m1/devtools-preview-qr.png` 46,764 B |
| 未验证 | 真机（iOS/Android）；观景台 **UI 入口/面板/布置交互** 尚未实现（下一片）；云存档真实后端与真实广告位后置 |

---

## 1. 规格落地对照（方案 §4.2 玩法 B）

| 规格项 | 本轮落地 | 状态 |
|---|---|---|
| 定位：长线收藏/展示玩法，用星图点与里程碑解锁设施、涂装、徽章 | 独立模块 `atrium.js`：13 件收藏（设施/灯牌/火箭模型/徽章）× 3 主题；星图点购买 + 只读里程碑解锁 | 核心逻辑已实现 |
| 核心玩法：2D 星港场景的布置模式：从收藏库拖放/更换观景设施、灯牌、火箭模型、干员徽章等；设施有主题标签，集齐主题获得「星港称号/徽章」（纯展示） | 槽位模型：5 个槽位（`bay/sky` 设施、`sign` 灯牌、`rocket` 火箭模型、`badge` 徽章）；`place(slot,item)`/`clear(slot)` 更换/清空；每件物品带主题 `theme`；集齐主题 → 称号（星港建造师/轨道设计师/极光收藏家，派生） | 核心逻辑已实现（**偏差**：布置为槽位放置，无拖放；UI 场景未画） |
| 解锁来源：星轨校准（星图点）、发射次数/等级等原版里程碑（只读）、节日/活动附加条件（可选） | 星图点：观景台 `buy()` → `orbit.spend(n)` 原子扣点（星图点来自 D2-A 星轨校准）；原版里程碑：只读 `sim.state.launches`（10 / 100 次）；跨系统里程碑：只读星轨校准通关数（10 关） | 已实现（**偏差**：原版「等级」里程碑未接——当前无稳定只读等级字段；节日/活动条件未做） |
| 奖励：纯外观、徽章、称号、图鉴；不提供核心数值加成 | 只输出展示数据；不触碰 `sim.state`、收益、卡池、概率（`bundle.noSimImpactAtrium` 120s `tick(true)` 逐字段一致） | 已实现 |
| 广告：可选，看激励视频领取「每日限定装饰/双倍星图点」，每日限额；不卖数值 | 未接入（可选，留待 UI 切片评估；若接入沿用 `ads.js` Mock/真位双通道与 perDay 上限） | 未实现（可选） |
| 入口：主界面新入口或星轨校准面板内进入；独立场景 | 未实现（下一片 UI 切片；当前仅 `OH.atrium` 诊断接缝与 `services.atrium`） | 未实现 |
| 存档：独立进度与布置数据（可选字段），随存档包与云存档同步；坏档容错，缺失时使用默认布置 | `meta.atrium = { v:1, owned:[已购 id…], placed:{ bay, sky, sign, rocket, badge } }`；bundle `wu()` 第 56 补丁白名单透传（缺失不写入）；`normalize()` 去重/白名单/槽位类型校验；缺失或坏档 → 默认布置 | 已实现（云同步后端后置） |
| 技术：Pixi 场景层 + 组件 UI；资源原创矢量/程序化绘制；控制包体 | 本轮为纯逻辑模块（16.2 KB）与 bundle 透传；无图片素材；UI 程序化绘制留待下一片 | 部分（UI 未做） |
| 验收：解锁、布置、保存/恢复、坏档默认布局、入口与返回 | 解锁/布置/保存恢复/坏档默认布局由 `d2-atrium-run` + `venue-run` 覆盖；**入口与返回未实现**（无 UI） | 部分（入口与返回待下一片） |

---

## 2. 收藏目录（`ITEMS`，13 件）

| 主题 | 物品 id | 类型 | 名称 | 解锁 |
|---|---|---|---|---|
| 星港 `starport`（称号：星港建造师） | `dock` | 设施 | 观景栈桥 | 免费（默认摆在 `bay`） |
| 星港 | `hangar` | 设施 | 半圆机库 | 星图点 40 |
| 星港 | `sign-dock` | 灯牌 | 泊位灯牌 | 星图点 30 |
| 星港 | `rocket-cargo` | 火箭模型 | 重型火箭模型 | 星图点 50 |
| 星港 | `badge-starport` | 徽章 | 星港徽章 | 里程碑：累计发射 ≥ 10 次 |
| 轨道 `orbit`（称号：轨道设计师） | `observatory` | 设施 | 圆顶天文台 | 星图点 60 |
| 轨道 | `sign-orbit` | 灯牌 | 轨道灯牌 | 免费（默认摆在 `sign`） |
| 轨道 | `rocket-model` | 火箭模型 | 模型火箭 | 免费（默认摆在 `rocket`） |
| 轨道 | `badge-orbit` | 徽章 | 轨道徽章 | 里程碑：星轨校准通关 ≥ 10 关 |
| 极光 `aurora`（称号：极光收藏家） | `dome-aurora` | 设施 | 极光观测穹顶 | 星图点 80 |
| 极光 | `sign-aurora` | 灯牌 | 极光灯牌 | 星图点 70 |
| 极光 | `rocket-aurora` | 火箭模型 | 极光涂装火箭 | 星图点 90 |
| 极光 | `badge-aurora` | 徽章 | 极光徽章 | 里程碑：累计发射 ≥ 100 次 |

- **槽位 `SLOTS`**：`bay` 前景设施（facility）、`sky` 远景设施（facility）、`sign` 灯牌（sign）、`rocket` 火箭模型（rocket）、`badge` 徽章（badge）。槽位只接受对应 `kind`；不限制主题。
- **星图点总消耗**：40+30+50+60+80+70+90 = **420**（30 关首通合计 300 星图点，每日首通 30/日 + 双倍额外 30/日 → 约 1–2 周可收集完，待 D0 评审；集中常量 `ITEMS[].cost`，调价只改表）。
- **默认布置**：`bay=dock, sign=sign-orbit, rocket=rocket-model`，`sky/badge` 为空。

---

## 3. 模块 API（`atrium.create(opts)`）

- `opts`：`getMeta()`（取 `el.meta`，状态写回 `meta.atrium`）、`getPoints()`（当前星图点，供 UI 显示可买/差多少）、`spendPoints(n)`（由 venue 接到 `orbit.spend(n)`；观景台不直接改 `orbitCal`）、`getProgress()` → `{ launches, solved }`（只读原版 `sim.state.launches` 与星轨通关数）、`onChange(kind, payload)`。
- 服务方法：
  - `status()`：`{ v, points, progress:{launches,solved}, owned[全部拥有], purchased[已购], placed{bay..badge}, slots[{id,kind,kindName,label,itemId}], items[{id,kind,kindName,theme,themeName,name,desc,cost,req,owned,placedSlot,canBuy,affordable,needPoints}], themes[{id,name,title,total,owned,complete,items}], titles[], title, totalItems, ownedCount, placedCount }`。
  - `buy(id)`：先校验（未知 / 已拥有 / 里程碑 / 免费 / 点数不足）→ 调 `spendPoints(cost)` → **仅在 `{ok:true}` 时**写入 `owned` 并尝试自动摆入空槽（`slot` 返回摆入的槽位或 `null`）→ `notify('buy')`。返回 `{ ok, id?, cost?, points?, slot?, reason?, need?, short? }`。
  - `place(slotId, itemId)`：槽位存在 / 物品存在 / 类型匹配 / 已拥有（含里程碑）；同一物品只在一个槽位（自动从旧槽位移除）；`notify('place')`。
  - `clear(slotId)`：空槽返回 `{ ok:false, reason:'empty' }`；成功 `notify('clear')`。
  - `catalog()`：目录副本（含 `kindName/themeName`）；`state()`：持久化状态副本 `{v, owned, placed}`。
- `normalize(raw)`：`owned` 只保留「星图点购买」物品（免费/里程碑为派生，不入库），去重、上限 40；`placed` 只保留「槽位存在 + 类型匹配 + 免费/已购/里程碑」的物品，未知键丢弃；`placed` 整体缺失（旧档）→ 默认布置。
- `reconcile()`（每次 `status/buy/place/clear` 开头）：按当前 `getProgress()` 校正布置——里程碑不再满足（换档/异常档）或非法 → 自动移出槽位，保证「布置 ⊆ 拥有」。
- 代码约束：`'use strict'`；无 DOM/BOM、无 `Math.random`、无 `eval/new Function`、不格式化金额（`module.apiAudit` 校验）。

---

## 4. `orbit.spend(amount)` 与数值影响

- `orbit-puzzle.js` 新增 `spend(amount)`：`amount` 非正/非数 → `{ ok:false, reason:'amount' }`；`points < amt` → `{ ok:false, reason:'points', need: amt - points }`（不扣）；成功 → `points -= amt`、`notify('spend', { amount, total })`、返回 `{ ok:true, spent, points }`（`amount` 向下取整）。
- 星图点自此**可增可减**：收入（关卡/每日/双倍）不变，支出只来自观景台 `buy()`；`doubleDaily()` / `solved` / `current` 等进度字段不受影响；`REWARD` 默认值未改（待 D0 评审）。
- 原子性：`atrium.buy()` 先调 `spendPoints`，只有返回 `ok:true` 才写入 `owned`/`placed`；钱包拒绝/抛错/不足均不落库（`module.buyAtomic` 覆盖）。

---

## 5. bundle 第 56 补丁与 venue 挂载（`d2-venue-2`）

- **bundle 补丁**（`src/game.js` `wu()`）：在 `orbitCal` 透传之后追加
  `e.atrium && typeof e.atrium == "object" && (t.atrium = { v:1, owned: Array.isArray ? slice(0,40) : [], placed: { bay/sky/sign/rocket/badge 各 String().slice(0,24) } })`。
  - 缺失 `atrium` → 不写入（旧档与 `numeric-baseline` 存档 JSON 不变）；多出的 `evil` 等字段丢弃；`owned` 不逐项校验，读档时由 `normalize()` 过滤。
- **`venue.js`**：
  - `VENUE_VERSION = 'd2-venue-2'`；`require('../gameplay/atrium.js')`。
  - `orbit` 服务 `onChange` 增 `kind === 'spend'` → `orbitDirty = true`（下一帧 `persistSave('orbit')`）。
  - bootOrig 与 orbit 之后创建 `atrium`：`getMeta: () => api.el.meta`、`getPoints`（`orbit.status().points`）、`spendPoints`（`orbit.spend(n)`，无 orbit 时 `{ok:false, reason:'no_orbit'}`）、`getProgress`（`sim.state.launches` 与 `orbit.status().solvedCount`）、`onChange`（`buy/place/clear` → `atriumDirty`）。
  - `OH.atrium = atrium`（诊断/测试接缝）；`diag.services.atrium = atrium.status()`；`snapshot()` 的 `services` 条件加 `|| atrium` 并输出 `services.atrium`。
  - 帧循环在 `orbitDirty` 之后：`if (atriumDirty) { atriumDirty = false; persistSave('atrium'); }`。
  - 首次挂载会把默认 `meta.atrium` 写回 `el.meta` 并随 `persistSave('boot')` 落盘（与 `meta.orbitCal` 行为一致）。

---

## 6. 验证

### 6.1 `scripts/verify/d2-atrium-run.mjs`（**12/12 PASS**，约 50 ms）

| 检查 | 覆盖 |
|---|---|
| `module.catalog` | 13 件物品/4 类型计数（设施 4、灯牌 3、火箭 3、徽章 3）/3 主题（5/4/4）/5 槽位（bay,sky,sign,rocket,badge）/总价 420/类型与槽位匹配/`itemById/slotById`/`SAVE_VERSION 1` |
| `module.normalizeLegacy` | null/`{v:1}` → 默认布置；坏档（重复 owned、免费/里程碑/未知/非字符串混入、类型错配 placed、未知键）→ 过滤且无 `evil`；部分 placed → 缺省槽位为空；`normalize(normalize(x))` 幂等；里程碑物品允许暂存 placed（由 reconcile 按进度处理） |
| `module.buyAtomic` | 0 点购买失败（未调用钱包、状态不变）；100 点买 hangar（40→60，自动摆入 `sky`）；重复购买 `owned`；买 sign-dock（30→30，`sign` 已占 → 不自动摆）；买 observatory 点数不足（`need 60 / short 30`，不扣不改）；里程碑 `milestone`；未知 `no_item`；免费已拥有 `owned`；钱包拒绝 `wallet_reject` 不落库；钱包抛错不崩不落库；随后正常购买成功；`onChange` 仅成功时触发 3 次 |
| `module.placeAndClear` | 类型不匹配 `kind`；未知槽位 `no_slot`；未知物品 `no_item`；未拥有 `locked`；合法摆放顶掉原物品；同物品换槽（旧槽清空）；空槽 `clear` → `empty`；未知槽位 `clear` → `no_slot`；清空成功 |
| `module.milestonesAndTitles` | 里程碑未达成 → 不可摆放；`launches=10` → 星港徽章拥有、星港主题集齐 → 称号「星港建造师」；`solved=10` → 轨道主题集齐 → 「轨道设计师」且 `title` 取最新完成；`launches=100` → 三主题全齐（13/13 拥有，剩余星图点 80）；进度回退 → 徽章失去拥有、已摆徽章被 reconcile 移出、称号清空（派生） |
| `module.saveAndReattach` | 购买/布置写回 `meta.atrium` 结构精确；从同 meta 重读恢复（60 点、已购 hangar、`bay=hangar`）；外部替换 meta → attach 写到新 meta（与 orbit 语义一致）；坏档 `{owned:'oops', placed:'oops'}` → 默认布置且写回合法结构 |
| `module.orbitSpend` | `spend(0/-5/'abc')` → `amount`；未赚点时 `spend(10)` → `points/need 10`；解第 1 关（+10）后 `spend(4.9)` → 扣 4、余 6、`onChange('spend')`；`spend(100)` → `need 94` 不扣 |
| `module.apiAudit` | 模块源码无禁用 API / 无 `Math.random` / 无金额格式化 / 无 `$ ¥ ￥` |
| `bundle.wuPassthroughAtrium` | `wu()` 透传 `atrium`（仅 `v/owned/placed`，`placed` 仅 5 槽位、未知键丢弃）；与 `orbitCal` 并存；无 `atrium` 时不写入；60 项 owned 截断 40、超长槽位字符串截断 24、数字转字符串 |
| `bundle.saveRoundTripAtrium` | 实机路径：解第 1 关 +10、每日 +30、双倍 +30 → 70 点 → `atriumBuy('hangar')`（→30，摆入 sky）→ `atriumBuy('sign-dock')`（→0）→ `atriumBuy('rocket-cargo')` 点数不足 → `atriumPlace('bay','hangar')` → `save()` 存档 JSON `meta.atrium` 与 `orbitCal.points=0` 落盘 → 新环境 `load()` 重挂载后状态一致（**星图点扣减已落盘**） |
| `bundle.legacyDefaultLayout` | 旧档（无 `atrium`、无 `orbitCal`）读档无字段 → 挂载后默认布置 3 件、0 点、`meta.atrium` 自动补写 |
| `bundle.noSimImpactAtrium` | 挂载两模块并完成 每日题/双倍/购买/布置/清空 后与空环境各跑 120s `tick(true)`：`sim.state` 逐字段一致，`cash/launches` 相同；仅 `meta` 多出 `orbitCal`（30 点）与 `atrium`（1 件已购、`bay=hangar`、`sign` 已清空） |

### 6.2 `venue-run.mjs` 新增 `d2.atriumService`（**60/60 PASS**）

- `before`：`services.atrium = { v:1, points:0, totalItems:13, ownedCount:3+badges, placedCount:3, placed{默认}, purchased:[], slots 5（bay:dock, sky:, sign:sign-orbit, rocket:rocket-model, badge:）, items 13, themes 3, titles:[] }`，`progress.solved === 0`。
- `select`：`points 0 / ownedCount 3`（与 `before` 一致）。
- `reload`：`points 70`（与 `services.orbitCal.points` 一致）、`progress.solved === 1`、`ownedCount === 3 + 由 progress 推导的徽章数`。
- `closed`：`points 70`、`placed.bay === 'dock'`。
- 存档：`saveJson.meta.atrium = { v:1, owned:[], placed{默认} }`（未消费前即默认布置落盘）；全程无 UI 错误。

### 6.3 全量回归与包体

| 项 | 结果 |
|---|---|
| `venue-run.mjs` | **60/60 PASS**（产物 `artifacts/m1/venue-package-report.json`） |
| `d2-atrium-run.mjs` | **12/12 PASS**（产物 `artifacts/d2/d2-atrium-report.json`） |
| `d2-orbit-puzzle-run.mjs` | **15/15 PASS**（`orbit.spend` 新增后不变） |
| `d3-reliability-run.mjs` | **18/18 PASS** |
| `numeric-baseline.mjs` | **18/18 PASS**（约 24 s；bundle 56 补丁后原版 vs 包内四场景全一致，存档 JSON 不变） |
| `platform-mock-run.mjs` | **83/83 PASS** |
| `orig-scene-run.mjs` | **17/17 PASS** |
| `scan.mjs` | **15/15 PASS**；主包 33 文件 **1,650,395 B = 1,611.7 KB** / 4,096 KB（4 MB 余量 2,484.3 KB，2 MB 目标余量 436.3 KB）；总包 1,612.2 KB |
| `money-test.mjs` | PASS |
| `harness-run.mjs` | **6/6 PASS**（单独运行） |
| devtools `cli preview` | 成功（15:23）；main **3,479,677 B** / total **3,480,208 B** / 分包 531 B；QR 46,764 B |

包体变化（相对上一轮 1,630,937 B）：**+19,458 B**（`atrium.js` 16,222 B + bundle 补丁/`venue.js` 增量约 3.2 KB）。2 MB 目标余量 455.3 → 436.3 KB。

---

## 7. 偏差与限制

1. **无 UI（入口与返回未实现）**：本轮只做核心逻辑 + 服务挂载，玩家当前看不到观景台；方案验收中的「入口与返回」留待下一片 D2-B UI 切片（入口、收藏库列表、槽位布置、主题称号展示、购买确认、存档/坏档提示）。 **后续变更（2026-12-26 傍晚，D2-B 观景台 UI 切片）**：已完成入口（信息行「星轨」左侧「观景台」46×22，无红点）与面板（5 槽位页签/物品行/购买/摆放/清空/主题进度/收藏/称号/3 秒消息/坏档回退/375×667），见 `docs/D2-B-星港观景台UI切片报告.md`；仍为列表式面板（非 2D 场景拖放/预览渲染）。
2. **里程碑只用「累计发射次数」与「星轨通关数」**：原版 `sim.state.launches` 单调可读；方案提到的「等级」里程碑暂未接入（当前包内无稳定只读等级字段，后续可在 `orig-host` 补一个只读塔等级接口后加入）；节日/活动附加条件未做。
3. **徽章为观景台主题徽章**（星港/轨道/极光），不是原版干员卡徽章——不改卡牌系统与卡池（符合「只把干员徽章作为外观展示元素，不改卡牌机制」的边界）。
4. **布置为槽位放置**（5 槽位 × 类型匹配），不做自由拖放/坐标摆放；同一物品全局唯一占用；更换时旧物品自动腾位。
5. **默认价格与产出节奏未评审**：总价 420 星图点（约 1–2 周收集）；待 D0 数值评审调整 `ITEMS[].cost` 或星轨奖励。
6. **每日限定装饰广告（可选）未接入**：如需接入，建议新增激励位（如 `atrium_daily_deco`，perDay 1）沿用现有 Mock/真位通道；本轮不加位，避免在需求确认前扩大广告位数量。
7. **首次挂载写回默认 `meta.atrium`**：与 `meta.orbitCal` 行为一致；不挂载 atrium 的环境（`numeric-baseline` / `d2-orbit-puzzle-run` / `d3`）存档 JSON 不变。`venue-run` 的存档断言已覆盖默认结构。
8. **`spend()` 向下取整**：`spend(4.9)` 扣 4；非法/非正/不足均不扣；不触碰 `daily/current/solved/skipped`。
9. **未验证**：真机（iOS/Android）、云存档真实后端、真实广告位；观景台 UI 交互未实现，因此无截图。

---

## 8. 产物与复现命令

- 新增：`minigame/js/gameplay/atrium.js`、`scripts/verify/d2-atrium-run.mjs`、`docs/D2-B-星港观景台核心模块报告.md`、`artifacts/d2/d2-atrium-report.json`。
- 修改：`minigame/js/gameplay/orbit-puzzle.js`（`spend`）、`scripts/m1/build-orig.mjs`（+1 补丁，共 56）、`minigame/js/orig/bundle.js`（374,785 B）、`minigame/js/stage/venue.js`（`d2-venue-2`）、`scripts/verify/venue-run.mjs`（`d2.atriumService`）。
- 复现：

```bash
node scripts/m1/build-orig.mjs --pkg
node scripts/verify/d2-atrium-run.mjs
node scripts/verify/d2-orbit-puzzle-run.mjs
node scripts/verify/venue-run.mjs            # 约 3–4 分钟，勿与 harness-run 并行
node scripts/verify/numeric-baseline.mjs
node scripts/verify/d3-reliability-run.mjs
node scripts/verify/platform-mock-run.mjs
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

> **D14 注记（2026-12-27）**：按 D14 任务书 A 项，「观星台」已彻底退役并从 `minigame/` 移除（`minigame/js/gameplay/atrium.js` 删除，入口/面板/装配/bundle 补丁全清）。本报告为历史记录，正文未改动。

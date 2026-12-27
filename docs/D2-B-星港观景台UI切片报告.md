# D2-B 玩法 B「星港观景台」UI 切片报告（入口 / 槽位收藏面板 / 购买·摆放·清空 / 坏档回退 / 真机顶部胶囊避让）

| 项 | 内容 |
|---|---|
| 日期 | 2026-12-26 傍晚 |
| 起因 | ① 用户真机截图反馈「最顶部文字、钱都被遮挡」；② 用户要求持续自主推进，**不要频繁让用户测试，等整体进度 80%–90% 再统一验证** |
| 结论 | **PASS（Node 模块 + Chrome 包内 venue 沙箱）**：A) **真机顶部胶囊避让**——`env.getWindowInfo()` 新增读取 `wx.getMenuButtonBoundingClientRect()`（`menuButton`，字段非法/缺失回退 `null`）；`ui-layer` 将 HUD 顶边改为 `max(safeTop, menuButton.bottom + 4)`，整块顶部 HUD（头像 / 高度 / 宝石 / 地球·场地·每分钟收入 / 现金卡）下移到右上角胶囊下方；`venue.js` 透传并在 `onWindowResize` 时重新读取；沙箱 `venue.html` 新增 `?capsule=1` 真机胶囊 mock；`venue-run` 新增 `ui.capsule`（390×844 胶囊 51..83 → HUD 顶 87 底 143、视口 143→554 高 411；375×667 胶囊 left 280/right 368 → 视口 143→377 高 234；无胶囊回退 hudTop=47/底 103/视口高 451；截图 `venue-capsule-390.png`、`venue-capsule-375.png`）。B) **观景台 UI 切片**——主面板信息行新增「观景台」入口（46×22，位于「星轨」左侧）；独立「星港观景台」面板：标题 + 星图点 + 返回、当前称号 + 收藏数、5 槽位页签（前景设施 / 远景设施 / 灯牌 / 火箭模型 / 徽章，有物品时右上角圆点）、当前槽位 + 清空、当前类型物品行（已摆放 / 摆放 / 购买 N / 星图点不足 / 未达成，行高 40–58 自适应）、底部主题收集进度 + 规则说明 + 3 秒短消息；购买经 `atrium.buy → orbit.spend` 先扣后落库、不足不扣（提示「星图点不足，还差 N」）、购买后有空槽自动摆入（「已购买并摆放：X」）、同一物品唯一占用、`ui.atrium / ui.atriumEntry / ui.atriumMsg / stats.atriumOps` 诊断。测试：`venue-run` **62/62 PASS**（旧 61 + `d2.uiAtrium`；同时更新信息行入口相关 `hits` 期望：主面板 13→14 等、`baseHits` +1），`d2-atrium-run` 12/12、`d2-orbit-puzzle-run` 15/15、`d3-reliability-run` 18/18、`platform-mock-run` 83/83、`numeric-baseline` 18/18、`orig-scene-run` 17/17、`scan` 15/15（主包 **1,633.4 KB**，2 MB 目标余量 414.6 KB）、`money-test` PASS、`harness-run` 6/6（单独跑）；**bundle 零改动**（56 补丁 374,785 B）。预览码 **16:30** 重生成（main 3,509,079 B / total 3,509,610 B / 分包 531 B，QR 46,865 B）。真机复核按用户要求后置到整体 80%–90% 时统一进行 |
| 改动文件 | `minigame/js/platform/env.js` 12,373 B `33b5871b48f57f0b` · `minigame/js/stage/ui-layer.js` 125,676 B `4e7d26c95d88d9dd` · `minigame/js/stage/ui-i18n.js` 13,244 B `399b24067ec0314b` · `minigame/js/stage/venue.js` 38,959 B `fda4b6a158ea0fa6` · `scripts/harness/venue.html` 20,955 B `049775e419ec7956` · `scripts/verify/venue-run.mjs` 187,706 B `c3007deacd9ebf0c`；未改：`minigame/js/orig/bundle.js` 374,785 B `ed2f9a8d2be6f62d`（56 补丁）、`minigame/js/gameplay/atrium.js` 16,222 B `7f8369da7c399674`、`minigame/js/gameplay/orbit-puzzle.js` 26,612 B `e838a62148974c01` |

> 口径：sha256 前 16 位十六进制；大小单位 B。`scripts/harness/index.html` 未改动。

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
| 结论 | **PASS（Node 模块 + Chrome 包内 venue 沙箱；真机后置到 80%–90% 节点统一验证）** |
| venue 版本 | `d2-venue-2`（未变） |
| 主包 | 33 文件 **1,672,614 B = 1,633.4 KB** / 4,096 KB（4 MB 余量 2,462.6 KB；2 MB 目标余量 414.6 KB）；分包 1 文件 531 B；总包 1,633.9 KB / 30,720 KB |
| bundle | 未改动：56 补丁 374,785 B（sha256 `ed2f9a8d2be6f62d…`） |
| venue 沙箱 | `venue-run.mjs` **62/62 PASS**（旧 61 + 新 `d2.uiAtrium`；`ui.capsule` 保持 PASS） |
| 其余回归 | `d2-atrium-run` 12/12（12/12 不变）、`d2-orbit-puzzle-run` 15/15、`d3-reliability-run` 18/18、`platform-mock-run` 83/83、`numeric-baseline` 18/18、`orig-scene-run` 17/17、`scan` 15/15、`money-test` PASS、`harness-run` 6/6（单独跑） |
| devtools 预览码 | **16:30** 按最终包重生成：AppID `wxd0a7f1598f38eeaf`，main **3,509,079 B** / total **3,509,610 B** / 分包 531 B；`artifacts/m1/devtools-preview-qr.png` 46,865 B |
| 未验证 | 真机（按用户要求后置到 80%–90% 阶段统一扫码）；云存档真实后端、真实广告位后置 |

---

## 1. 真机顶部遮挡：诊断与修复（A）

### 1.1 诊断（用户真机截图 16:14）

- 顶部 HUD 原先从 `safeTop`（真机安全区顶部，约 47）开始绘制，右侧现金卡位于 `w-120 .. w-8` 横向区间；微信**右上角胶囊按钮**（`···` / `◎`，真机与开发者工具常驻，不可隐藏）实际位于约 `top 51 .. bottom 83`、`left ≈ w-95 .. w-7`，与 HUD 的右列/中列在纵向上重叠 → 现金数字被胶囊盖住、中列「试验场 / 每分钟收入」被压。
- 截图中的「已连接」黑条与「展开」按钮是**微信真机调试（vConsole）浮层**，不是本包 UI，体验版/正式版不出现；本包需要长期避让的只有系统状态栏（安全区）与右上角胶囊。
- 结论：需要按胶囊矩形下移 HUD；无胶囊能力（旧基础库/开发者工具异常返回值）时回退到原 `safeTop` 行为。

### 1.2 修复

| 文件 | 改动 |
|---|---|
| `minigame/js/platform/env.js` | `getWindowInfo()` 新增 `menuButton`：读取 `wx.getMenuButtonBoundingClientRect()`，校验 `bottom > top`、`right > left`、`top >= 0`、`bottom <= height * 0.5`、`left >= 0`、`right <= width + 1`，合法则返回 `{top,bottom,left,right,width,height}`，否则 `null`（异常 try/catch） |
| `minigame/js/stage/ui-layer.js` | 新增 `CAP_GAP = 4`、`normMenuButton()`、`sameCapsule()`；`create()` 接收 `menuButton`；`computeLayout()` 中 `hudTop = Math.max(safeTop, menuButton ? menuButton.bottom + CAP_GAP : 0)`；`layout` 增 `capsuleBottom`；`snapshot()` 增 `capsule`；`resize(nw, nh, nsTop, nsBottom, nCapsule)` 第 5 参可更新胶囊（未传则保持） |
| `minigame/js/stage/venue.js` | `diag.info.menuButton`（进入 `snapshot().info`）；`uiLayer.create({ menuButton })`；`wx.onWindowResize` 重新读取 `env.getWindowInfo()` 后把新安全区与新胶囊一并传给 `ui.resize(...)`，并同步 `diag.info` |
| `scripts/harness/venue.html` | wx mock 新增 `getMenuButtonBoundingClientRect()`：`?capsule=1` 时返回 `{top: SAFE_TOP+4, bottom: top+32, left: W-7-88, right: W-7, width: 88, height: 32}`（随 `W`/`SAFE_TOP` 动态计算）；缺省返回全 0（模拟无胶囊 → 回退） |

效果：真机 390×844、安全区 47 时，胶囊 51..83 → HUD 顶 87、底 143（场景视口从 143 开始，原 103，缩小 40 逻辑像素）；HUD 内头像 / 40 KM / 宝石 / 地球·试验场·每分钟收入 / 现金卡全部在胶囊下方，互不遮挡。

### 1.3 验证（`venue-run` → `ui.capsule`）

| 场景 | 胶囊 | HUD / 视口 |
|---|---|---|
| 390×844 `?capsule=1` | `{51, 83, 295, 383, 88×32}`（`info.menuButton` 同值） | `hudTop 87`、`hudBottom 143`、`layout.capsuleBottom 83`；`ui.viewport` 与 `sceneView` 均为 `top 143 / bottom 554 / height 411` |
| 375×667（`resize` 后） | `{51, 83, 280, 368, 88×32}`（随 W 重算） | `hudTop 87`、`hudBottom 143`；视口 `143 → 377`、高 234 |
| 无胶囊（默认页 `capsule=0`） | `ui.capsule === null` | 回退 `hudTop 47`、`hudBottom 103`、视口 `103 → 554`、高 451（与原布局一致） |

- 截图：`artifacts/m1/venue-capsule-390.png`、`artifacts/m1/venue-capsule-375.png`（人工复查：HUD 整体在胶囊下方，无重叠、无截断）。
- 既有全部布局断言（390/375/414/768、收起/展开、D3 科研面板、D2 星轨面板）在无胶囊页面继续通过。

---

## 2. 观景台 UI 切片（B）

### 2.1 入口与面板

- **入口**：主面板信息行右侧按钮组从左到右为 `[观景台] [星轨] [收起/展开]`，每个 46×22、间隔 6；「星轨」与「收起/展开」坐标不变（`orbitEntry` 仍为 x=279 / toggle x=331 @390）；「观景台」为 `atriumEntry`（x=227 @390）。无红点（无每日待办）。
- **面板**：打开后覆盖底部面板区（HUD 与底部导航保留，五页导航均不高亮；信息行 / 页签 / 卡片 / 提示条隐藏；`panel === 'atrium'`）。布局（`px=8, py=hudBottom+8, pw=w-16, ph=navY-8-py`）：
  1. 标题行：`星港观景台` + 星图点 chip（★ 星图点 N）+ `返回`（`panelClose`）。
  2. 称号 / 收藏行：`当前称号：暂无`（已获称号时高亮 `COLORS.tok`）+ `收藏 owned / 13`。
  3. 槽位页签（5 个等宽）：`前景设施 / 远景设施 / 灯牌 / 火箭模型 / 徽章`（取自 `atrium.status().slots[].label`）；选中青色；槽位有物品时右上角小圆点（`atriumSlot`）。
  4. 当前槽位行：`当前：<物品名>` 或 `当前：空置`；右侧 `清空`（46×22，仅非空槽显示；`atriumClear`）。
  5. 物品行（当前槽位类型，最多 4 件；行高 `clamp(floor((limitY-rowsTop-gap*(n-1))/n), 40, 58)` 随面板高度自适应）：
     - 名称 + 次行：`主题名 · 描述 [· 星图点 价格]`（1 行省略）；
     - 右侧 78×按钮：`已摆放`（置灰）/ `摆放`（绿框可点）/ `购买 N`（绿框可点）/ `星图点不足`（置灰，但仍可点→提示还差 N 不扣点）/ `未达成`（里程碑，不可点）；
     - 只有 `摆放` / `购买` 状态生成命中（`atriumItem`）。
  6. 底部：`主题进度`（如 `星港 1/5 · 轨道 2/4 · 极光 0/4`，集齐追加 `已集齐`）、`FOOT_NOTE`（`集齐主题自动获得称号 · 异常存档自动回退默认布置`）、短消息 pill（面板底部居中，3 秒自动消失；与星轨面板共用 `ORBIT_MSG_SEC = 3`）。

### 2.2 交互与数据流

| 操作 | 命中 → 结果 | 结果/消息 |
|---|---|---|
| 打开/关闭面板 | `atriumEntry` → `openPanel('atrium')`；`panelClose` → `openPanel(null)`（清空短消息） | `ui.panel === 'atrium' / null`；关闭后 `ui.atrium === null`、`ui.atriumEntry` 恢复 |
| 切换槽位 | `atriumSlot` → 记录 `atriumSlot`（默认 `bay`），清空短消息 | 重新计算 `ui.atrium.rows`（当前类型物品） |
| 摆放 | `atriumItem`（已拥有）→ `atrium.place(slot, id)` | `{kind:'atriumPlace', ok, slot}`；消息 `已摆放：X`；同一物品从旧槽自动移出 |
| 购买 | `atriumItem`（未拥有且价格 > 0）→ `atrium.buy(id)` → `orbit.spend(cost)` **先扣后落库**（失败不写 owned/placed） | 成功 `{kind:'atriumBuy', ok:true, points, slot}`：有同类型空槽 → `已购买并摆放：X`，否则 `已购买：X`；不足 `{ok:false, reason:'points', points:当前点数}` → `星图点不足，还差 N`，不扣点 |
| 清空 | `atriumClear` → `atrium.clear(slot)` | 消息 `已清空：<槽位名>`（空槽时 `clearRect === null`，无命中） |
| 落盘 | `atrium.onChange(buy/place/clear)` → venue `atriumDirty` → 下一帧 `persistSave('atrium')`；`orbit.spend` → `orbitDirty` → `persistSave('orbit')`（D2-B 核心已接） | 重新加载后 `meta.atrium` / `meta.orbitCal.points` 一致 |
| 诊断 | `onAtrium` → `diag.ui.atriumOps++`、`diag.ui.lastAtrium`；`ui.stats.atriumOps`（最近 30 条）、`ui.stats.lastTap` | `snapshot().ui.atrium / atriumEntry / atriumMsg` |

### 2.3 文案（`ui-i18n.js` → `ATRIUM`）

`TITLE 星港观景台` / `ENTRY 观景台` / `POINTS 星图点` / `BACK_BTN 返回` / `TITLE_LINE_NONE 当前称号：暂无` / `TITLE_LINE(t)` / `COLLECT(o,t)` / `SLOT_CUR(name)` / `SLOT_CUR_NONE 当前：空置` / `CLEAR 清空` / `BTN_PLACE 摆放` / `BTN_PLACED 已摆放` / `BTN_BUY(n) 购买 n` / `BTN_SHORT 星图点不足` / `BTN_MILESTONE 未达成` / `DESC_COST(n) 星图点 n` / `FOOT_NOTE` / `MSG_BOUGHT` / `MSG_PLACED_AUTO` / `MSG_PLACED` / `MSG_CLEARED` / `MSG_SHORT(n) 星图点不足，还差 n` / `MSG_FAIL 操作未完成`。物品名称/描述/槽位名/主题名来自 `atrium.js` 的 `status()`，UI 不重复硬编码。无英文残留（既有 ascii 审计保持通过）、无禁用金额字符。

### 2.4 `venue.js` 挂接

- `uiLayer.create({ ..., atrium: atrium, onAtrium(res) { diag.ui.atriumOps++; diag.ui.lastAtrium = {...}; } })`。
- 面板打开/关闭不触发存档；`meta.atrium` 的落盘仍由核心切片的 `atrium.onChange → atriumDirty → persistSave('atrium')` 负责。

---

## 3. 验证

### 3.1 `d2.uiAtrium`（`venue-run.mjs` 新增，**全部 PASS**）

流程（接在 D2-A 星轨 UI 流程之后，存档状态：星图点 70 / 已通关第 1 关 / 每日已双倍）：

1. 390×844 主面板：`ui.atriumEntry = {x:227, y:558, w:46, h:22}`，位于「星轨」左侧间隔 6 且「星轨」→「收起」间隔 6；点入口 → `panel='atrium'`。
2. 面板默认 `bay`：`slotId 'bay'`、星图点 70、5 页签（labels / active / itemId `dock,,sign-orbit,rocket-model,`）、`当前：观景栈桥`、可清空、`当前称号：暂无`、`收藏 3 / 13`、`星港 1/5 · 轨道 2/4 · 极光 0/4`、`FOOT_NOTE` 含「默认布置」；4 行 = `dock 已摆放(placed)`、`hangar 购买 40(buy,on)`、`observatory 购买 60(buy,on)`、`dome-aurora 星图点不足(buy,off,还差 10,可点)`；行/页签/返回矩形全部在面板内、末行底 ≤ 面板底-80；`ui.hits === 15`（返回 1 + 槽位 5 + 清空 1 + 物品按钮 3 + 导航 5）；导航全不高亮；`ui.orbitEntry/atriumEntry === null`；`status = {points 70, ownedCount 3, placedCount 3, placed 默认, titles [], solved 1}`。
3. 徽章页签：3 件 `未达成(locked)` 均不可点；`当前：空置`、无清空；`lastTap {kind:'atriumSlot', ok:true, id:'badge'}`。
4. 灯牌页签：`当前：轨道灯牌`；`sign-orbit 已摆放`、`sign-dock 购买 30(on)`、`sign-aurora 购买 70(on)`。
5. 买泊位灯牌：`lastTap {atriumBuy, ok, id sign-dock, slot null, points 40}`、`services.orbitCal.points === 40`；`sign-dock → 摆放(place,on)`、`sign-aurora → 星图点不足(还差 30)`；消息 `已购买：泊位灯牌`；布置不变（灯牌槽已占不自动摆入）。
6. 摆放泊位灯牌：`placed.sign = sign-dock`、`sign-orbit → 摆放`、`当前：泊位灯牌`、消息 `已摆放：泊位灯牌`、`lastTap {atriumPlace, slot sign}`。
7. 清空灯牌槽：`placed.sign = ''`、`当前：空置`、`canClear false`、`clearRect null`、消息 `已清空：灯牌`、`lastTap {atriumClear, id sign}`。
8. 回 `bay` 点圆顶天文台（60，当前 40 点）：`lastTap {atriumBuy, ok:false, reason:'points', id observatory, points 40}`、消息 `星图点不足，还差 20`、星图点仍 40、布置/已购不变、`sign-aurora` 等不可买。
9. 买半圆机库（40）：星图点 0；`bay` 已占 → 自动摆入 `sky`；消息 `已购买并摆放：半圆机库`；`lastTap {atriumBuy, slot sky, points 0}`；`ownedCount 5`。
10. 把机库从 `sky` 换到 `bay`：`placed = {bay:hangar, sky:'', sign:'', rocket:rocket-model, badge:''}`、`sky` 自动腾空、`当前：半圆机库`、`dock → 摆放`、消息 `已摆放：半圆机库`。
11. 面板保持打开等 3.3 秒：`ui.atrium.msg === ''`、`hasMsg false`、`ui.atriumMsg === ''`（消息 3 秒自动消失）；点返回 → `panel null`、`ui.atrium null`、`atriumEntry` 恢复。
12. 存档：`meta.atrium = {v:1, owned:['sign-dock','hangar'], placed:{bay:'hangar', sky:'', sign:'', rocket:'rocket-model', badge:''}}`、`meta.orbitCal.points === 0`。
13. 重载续档：页面打开时 `ui.panel null`、`ui.atrium null`；`services.atrium = {points 0, ownedCount 5, placedCount 2, placed 同上, purchased ['sign-dock','hangar']}`；再点入口打开 → `bay`、`当前：半圆机库`、`收藏 5 / 13`、机库 `已摆放`、栈桥 `摆放(on)`。
14. 375×667：入口 → 面板；`bay` 4 行行高 56（≥40、≤58，等高等宽）、行/页签/清空/返回均在面板内、末行底 ≤ 面板底-80、页签 x 递增。
15. 坏档回退：`meta.atrium = {v:1, owned:'oops', placed:{bay:'hacker', sign:123, sky:'rocket-model'}}` 写入存档 → 重载无报错；`services.atrium = {purchased [], ownedCount 3, placedCount 0, placed 全空}`（未知/类型错配/非字符串项全部丢弃，不崩）；打开面板正常显示 `bay`：`当前：空置`、`收藏 3 / 13`、`观景栈桥 摆放(on)`。
16. 9 张截图均 > 20 KB；全程 `ui.errors` / `errors` 为空。

### 3.2 既有断言的同步更新（仅计数/预期，不弱化）

- 信息行新增第 3 个按钮（观景台）→ 主面板命中 +1：`ui.hud` 13→14；`ui.stacking` 14→15（3 处）；`ui.swipe` 12→13；`ui.viewport` 375/414/768/390 13→14；`ui.sheetEqualHeight` 公式 `+ 5 + 2` → `+ 5 + 3`；`ui.sheetCollapse` 收起态 7→8、`uC375` 7→8、`uE375/uBack` 公式 `+5+2`→`+5+3`；D3 `baseHits()` 增 `+ (u.atriumEntry ? 1 : 0)`（`uFail +1`、`uNonBlock +1` 等相对断言仍成立）。
- 面板打开时（科研 / 星轨 / 观景台）信息行不绘制 → `uPanel.hits === 7`、`D.select.ui.hits === 37`、`ui.hits === 15`（观景台）保持整数值校验。

### 3.3 全量回归与包体

| 项 | 结果 |
|---|---|
| `venue-run.mjs` | **62/62 PASS**（产物 `artifacts/m1/venue-package-report.json`；新增 `d2.uiAtrium`，`ui.capsule` 保持） |
| `d2-atrium-run.mjs` | **12/12 PASS** |
| `d2-orbit-puzzle-run.mjs` | **15/15 PASS** |
| `d3-reliability-run.mjs` | **18/18 PASS** |
| `platform-mock-run.mjs` | **83/83 PASS** |
| `numeric-baseline.mjs` | **18/18 PASS**（约 24 s；bundle 未改动，原版 vs 包内四场景一致） |
| `orig-scene-run.mjs` | **17/17 PASS** |
| `scan.mjs` | **15/15 PASS**；主包 33 文件 **1,672,614 B = 1,633.4 KB** / 4,096 KB（4 MB 余量 2,462.6 KB；2 MB 目标余量 414.6 KB）；总包 1,633.9 KB / 30,720 KB |
| `money-test.mjs` | PASS |
| `harness-run.mjs` | **6/6 PASS**（单独运行） |
| devtools `cli preview` | 成功（16:30）；main **3,509,079 B** / total **3,509,610 B** / 分包 531 B；QR 46,865 B |

包体变化（相对 D2-B 核心切片 1,650,395 B）：**+22,219 B**（`ui-layer.js` +18,858 B、`venue.js` +925 B、`ui-i18n.js` +1,387 B、`env.js` +约 0.7 KB 等）。2 MB 目标余量 436.3 → 414.6 KB。

### 3.4 截图清单（`artifacts/m1/`）

- 胶囊避让：`venue-capsule-390.png`、`venue-capsule-375.png`
- 观景台面板（9 张）：`venue-d2-atrium-bay.png`、`venue-d2-atrium-badge.png`、`venue-d2-atrium-bought.png`、`venue-d2-atrium-placed.png`、`venue-d2-atrium-short.png`、`venue-d2-atrium-auto.png`、`venue-d2-atrium-reopen.png`、`venue-d2-atrium-vp375.png`、`venue-d2-atrium-recover.png`
- 人工复查：390×844 面板四行留白适中；375×667 四行 56 高紧贴主题进度行、无溢出；徽章页「未达成」与里程碑文案正确；375×667 与 390×844 布局一致；胶囊避让后 HUD 在胶囊下方。

---

## 4. 偏差与限制

1. **布置为「槽位页签 + 物品行」列表式面板**，不是方案中的 2D 星港场景拖放/画布摆放；摆放=选中槽位后点列表按钮，纯程序化 UI、无图片素材。
2. **徽章为主题徽章**（星港徽章/轨道徽章/极光徽章），里程碑仅「累计发射 10/100 次」「星轨通关 10 关」；原版「等级」里程碑仍未接（无稳定只读等级字段）。
3. **每日限定装饰广告（可选）未接**：仍不加新广告位。
4. **称号/收藏为纯展示**：不改任何收益/卡池/概率（核心切片 `noSimImpactAtrium` 已验证；本次 UI 层仅读 `atrium.status()` 和调用 `atrium.buy/place/clear`）。
5. **价格 420 星图点总价与产出节奏待 D0 评审**（调价只改 `atrium.js` 的 `ITEMS[].cost`）。
6. **真机未复测**：按用户要求「不要频繁测试，整体 80%–90% 再统一验证」，本轮仅本地沙箱验证；真机顶部胶囊矩形以 `?capsule=1` mock 模拟（top=safeTop+4、高 32、宽 88、右边距 7），真机实际数值可能略有差异，但公式为 `max(safeTop, capsule.bottom + 4)`，任意合法胶囊矩形均能避让。
7. **vConsole「已连接/展开」浮层**：真机调试时由微信叠加在 HUD 上方，本包无法控制，体验版/正式版不出现。

---

## 5. 产物与复现命令

- 新增：`docs/D2-B-星港观景台UI切片报告.md`、截图 11 张（2 胶囊 + 9 观景台）。
- 修改：`minigame/js/platform/env.js`（menuButton）、`minigame/js/stage/ui-layer.js`（HUD 胶囊避让 + 观景台入口与面板）、`minigame/js/stage/ui-i18n.js`（ATRIUM 文案）、`minigame/js/stage/venue.js`（menuButton 透传 + atrium/onAtrium 挂接）、`scripts/harness/venue.html`（capsule mock）、`scripts/verify/venue-run.mjs`（`ui.capsule`、`d2.uiAtrium`、hits 计数）。
- 复现：

```bash
node --check minigame/js/platform/env.js minigame/js/stage/ui-layer.js minigame/js/stage/ui-i18n.js minigame/js/stage/venue.js scripts/verify/venue-run.mjs
node scripts/verify/venue-run.mjs            # 约 3–4 分钟，勿与 harness-run 并行
node scripts/verify/d2-atrium-run.mjs
node scripts/verify/d2-orbit-puzzle-run.mjs
node scripts/verify/d3-reliability-run.mjs
node scripts/verify/platform-mock-run.mjs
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

> **D14 注记（2026-12-27）**：按 D14 任务书 A 项，「观星台」已彻底退役并从 `minigame/` 移除（`minigame/js/gameplay/atrium.js` 删除，入口/面板/装配/bundle 补丁全清）。本报告为历史记录，正文未改动。

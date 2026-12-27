# 《星港轨道计划》M1-4 首屏 HUD 与升级卡层报告

| 项 | 内容 |
|---|---|
| 日期 | 2026-12-25 |
| 阶段 | M1（逻辑解耦与平台层）第 4 段 |
| 结论 | **PASS（本地沙箱）**：在 Pixi 上重建首屏**灰盒** UI 层（HUD / 提示条 / 页签 / 升级卡 / 底部导航），数据与判定全部取自原版逻辑层，不复制数值表；`wx.onTouch*` 点击命中接通「切页签 → 买升级卡 → 建造货舱（CARGO）→ 解锁分项卡 → 产生真实收入 → 存档续档」的灰盒可玩主循环。**M1-4b 覆盖补全（2026-12-25 晚）**：原版解锁锁卡（`lock:'unlock'`，用原版 `XM` 注入 `seatSpeed` 步骤真实驱动 `_u/Ku/U.fire`）、满级卡（`LV 40 / 40`「已满级」）、stacking 卡（`doorPay/crowdBarrier`，stub 模拟）、>3 张卡分页横滑（CARGO 4 卡 2 页 + 分页点，横滑不触发点击）、多视口 375×667 与 `wx.onWindowResize`（414×896 / 768×1024 / 390×844，`renderer.resize + OH.resize` 联动相机）全部补齐。`venue-run.mjs` **47/47 断言 PASS**（原 26 项 + M1-4 14 项 + M1-4b 7 项：`ui.unlockLock`、`ui.maxCard`、`ui.stackingCards`、`ui.cardSwipe`、`ui.viewport375`、`ui.resize`、`ui.viewportShots`）；7 张 UI 截图已人工查看。回归 `scan.mjs` 15/15（主包 1,417.0 KB / 4,096 KB，余量 2,679.0 KB；2 MB 目标余量 631.0 KB）、`money-test.mjs` PASS、`orig-scene-run.mjs` 17/17、`harness-run.mjs` 6 pass 全过。**M1-3/M1-4 版真机未测**（用户 19:55 决定「继续推进，最后统一做真机验证」；devtools CLI `preview` 仍因 IDE 代理 `127.0.0.1:7897` 未监听而无法生成新码） |

> 后续变更（2026-12-26 中午）：用户真机截图反馈「UI 遮挡游戏界面、发射塔面板高于其他三个、无法收起」，随后以 M1-6 修复：① 场景视口内缩（`ui-layer` 回调 `onViewport` → `venue.js` 调 `OH.setViewport` → `orig-host` 收窄 `OH.viewport` → 原版 `zg()` 重算相机，bundle 补丁 53→55、374,220 B）；② 旧 `computeLayout`「`hasStrip` 才加 22px 信息条 + 分页槽仅在 `paged` 计入」导致 `extra` 顶边比 `gate` 高 38px 的问题，改为等高分层（30px 信息行 + 恒定 8px 分页槽，四页签及分页态面板顶边一致：390×844 均为 554）；③ 信息行右侧新增 46×22「收起/展开」按钮（`panelToggle` 命中，收起态只留信息行 + 导航、`hits = 6`、场景视口扩大并重算相机、不持久化）。`venue.js` 升 `m1-venue-6`，`venue-run.mjs` **57/57**（原 47 项断言更新为严格新数值 + 新增 `ui.sheetEqualHeight`、`ui.sheetCollapse`、3 张折叠/展开截图），其余回归（d2 14/14、d3 18/18、numeric 18/18、platform 83/83、money PASS、orig-scene 17/17、scan 15/15 主包 1,543.4 KB、harness 6/6）全过；预览码 13:12 重生成（main 3,387,312 B / total 3,387,843 B / 分包 531 B，QR 46,591 B）；真机复核待扫码。详见 `docs/M1-6-底部面板等高布局与场景视口修复报告.md`。
>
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

## 1. 背景：M1-3 之后缺什么

M1-3 已把帧循环对齐到原版 `tick(true)` 并接入存档/离线，但包内没有 UI 层：起始站点 `el.U.fired` 全 false（没有「建造」点击），新档 `sim` 只推进时间与服务进度，**现金恒定 750、收入恒 0**（M1-3 报告 §4.5 已记录为「无 UI 阶段的预期」）。M1-4 的目标是补齐**最小可交互首屏**：

- 让玩家看得到：资金、每分钟收入、场地/星球名、提示条、页签、卡片（等级/效果/价格）、底部导航灰盒；
- 让玩家点得动：`wx.onTouch*` → 页签切换 / 买升级卡 / 点建造卡建站；
- 让循环转起来：原版 `sim.buy` / `standOpened` / `tick` 驱动真实收入，且购买写入存档、重载延续。

**技术路线**：不移植原版 DOM `ui/*.js`（小游戏无 DOM），自写 `ui-layer.js` 在**离屏 2D canvas** 程序化绘制整屏 UI，包成一张 Pixi 纹理（`PIXI.Texture.from(canvas)` + `PIXI.Sprite`）挂在 `ig.app.stage` 最上层；全部数值/判定复用原版 `sim.*`、`OCG.tierTabs/cards/tabLock/standOpened`、`ZOOM.cardNeeds/cardUnit/…` 与 bundle 新增导出的原版函数。**灰盒**定位：布局与信息结构按原作主屏骨架，配色沿用原版色板，但**不是最终视觉**（M2 再精修）。

---

## 2. 改动清单

### 2.1 `scripts/m1/build-orig.mjs`

- 尾部导出（`OH.api`）在 M1-3 基础上追加 8 个：`Du, _u, Ku, Yu, qu, lf, incomeAvg, Ru`（不新增补丁、不改 preamble）；**M1-4b 再追加 `cS`（原版 tier1 解锁集合，仅测试用：注入 `seatSpeed` 步骤时成对 `cS.push` 并在断言后成对还原）**。
  - 已使用：`qu()`（下一场地是否可达 → 页签槽位 `unit → moveUp`）、`_u(id)`/`Ku(id)`（原版 tier 解锁锁判定与解锁价）、`Yu(id)`（是否单位卡 → 购买时传 `el.sel`）、`incomeAvg(60,true)`（HUD 每分钟收入）、`cS`（测试用）；
  - 预留未调用：`Du`、`lf`、`Ru`（随同批导出，供 M1-5 数值基线与 M2 覆盖层使用，当前无引用）。
  - **未导出 `zb`**：M1-4b 曾把 `zb`（原版 `ui/cards.js` 的解锁购买函数）加入尾部导出，但该文件未随包、bundle 内无 `zb` 标识符，导致 bundle 启动 `ReferenceError`，已回退；解锁购买改在 `ui-layer.js` 内以等价实现 `buyUnlock()` 完成（见 §2.3、§5 偏差 11）。
- 重建输出（M1-4b 后）：`sources: 25 files, 369217 B`、`patches applied: 50`（不变）、bundle **373,135 B**（M1-3 为 372,766 B，M1-4 首版 372,975 B，+160 B 来自 `cS: cS` 导出），sha256 `16287c6d40117a8afd24a5bd9eac1d7a1314e25a8405bd2bfcdbc0cf75876781`（**M1-5 再更新：preamble 追加 `jobFx/GG/emit` 空操作占位修复合约完成 ReferenceError，bundle **373,329 B**，sha256 `8a50efb8e1d5aadb43dfe6021626d3a1aaf0d40b82ef99a0bab0c336eb717a7c`；尾部导出不变**）；`experiments/m1-orig/bundle.js` 与 `minigame/js/orig/bundle.js` 字节一致（同 sha）；残留扫描不变（白名单外全 0：`navigator` 3、`fetch(` 2）；`vm.Script` 语法校验通过。

### 2.2 新增 `minigame/js/stage/ui-i18n.js`（7,255 B，sha256 `bf5efc21…`）

纯数据映射 + 取词函数，业务代码不出现 `元/万/亿` 与 `$` 字面量：

- `TAB_LABELS`：gate 工厂 / extra 发射塔 / attraction 货舱 / food 着陆场 / pax 航站楼 / proc 加工厂；
- `CARD_LABELS`：checkInstant 建造速度、boardSpeed 发射轨速度、checkSpeed 货箱生产、walkSpeed 传送带速度、checkPay 货箱价值、seatSpeed 装载速度、extraSpeed 发射倒计时、extraPay 发射收益、doorPay 级段建造、crowdBarrier 堆叠速度、foodBuild 着陆场、foodSpeed 回收成功率、foodPay 回收价值、foodCounters 站点商店、extraBuild 货舱…；
- `CARD_UNITS`、`CARD_BENS`（extraBuild「建成后开始生产货箱。」、foodBuild「回收助推器：每次成功回收都有收益。」、seatSpeed「先建造货舱。」等）；
- `TIPS`（4 条：`Fill the rocket. Launch. Get paid.` → 「填满火箭，发射，拿到报酬。」、`Guests arrive. Check them in to earn.` → 「货箱开始生产，发射后即可获得收益。」、`CARGO is open.` → 「货舱已开放。」、`LANDING PAD is open.` → 「着陆场已开放。」）、`TIER_NAMES`（TEST SITE → 试验场）、`THEME_NAMES`（EARTH → 地球、MOON → 月球、MARS → 火星、PROXIMA B → 比邻星B）、`LEVEL_WORDS`（BUILT → 已建成、MAX → 已满级、FULL → 已满）；
- **M1-4b 新增 `UNLOCK_TIPS`**（原版 `ZOOM.unlockTips` 的 8 条英文解锁提示 → 中文，如 `Upgrade it to seat guests faster.` → 「升级后装载速度更快。」）；`tipText` 查表时一并查 `UNLOCK_TIPS`，避免解锁购买后的提示条出现残英文；
- 导出 `tabLabel/cardLabel/cardUnit/cardBen/needText/levelWord/tierName/themeName/tipText/UNLOCK_TIPS`；`tipText` 支持 `X is open.` 反查（如 `CARGO is open.` → 「货舱已开放。」），查不到时回退原文（测试 `ui.textsZh` 审计 31 条文本、解锁场景 `ui.unlockLock` 审计全部文本，去白名单单位后均无残留英文单词）。

### 2.3 新增 `minigame/js/stage/ui-layer.js`（48,354 B，sha256 `befe70fd…`）

`create(opts)` → `{ attach, resize(nw, nh, nsTop, nsBottom), tick, handleTap, handleSwipe, snapshot, isAttached }`；`opts = { api, width, height, safeTop, safeBottom, pixelRatio, createCanvas, onError, onBuy }`。

**绘制**

- 离屏 2D canvas 尺寸 `w*dpr × h*dpr`（`dpr = min(pixelRatio, 2)`），逻辑坐标 = 窗口 CSS 像素；`PIXI.Texture.from(canvas)` + `PIXI.Sprite`（`scale = 1/dpr`）挂在 `ig.app.stage` 最上层；每次重绘后 `texture.source.update()`。
- **`rebuildSprite()`（M1-4b 新增，resize 用）**：画布尺寸变化后销毁旧 Sprite/Texture，重新 `PIXI.Texture.from(canvas)` + `new PIXI.Sprite`（`scale 1/dpr`、位置 0,0、`ig.app.stage.addChild`、`ig.uiSprite = sprite`）。原因：Pixi 8 在 WebGL2 下对已上传画布纹理做 `source.resize + update` 不会真正重分配 GPU 纹理，连续 resize（实测 375→414→768）后整屏 UI 被按旧尺寸采样压扁在 375×667 区域；销毁重建后 414/768/390 恢复正常（仅首次直接以 768 启动本来也正常）。
- 节流：`REFRESH_SEC = 0.16`（≈6Hz）；每次重绘前对「页签/卡片/提示/HUD/布局」算状态签名，未变化则跳过重绘（`draws` 不增长）。
- 版式（390×844，safeTop 47 / safeBottom 34，实测 `layout`）：HUD 顶栏 `y 47..103`（56 高：头像 / 小火箭+`40 KM` / 宝石+数量 / 居中星球名+场地名+`每分钟收入 $X/min` / 右侧绿框现金卡）；提示条 `y 562..592`（30 高，「新」徽标 + 文案）；4 页签 `y 598..636`（38 高）；升级卡 `y 644..756`（112 高：标题 / 等级进度条 / `now → next` / 单位 / 价格按钮）；底部导航 `y 764..844`（`navBaseH 46 + safeBottom 34 = 80` 高，5 项：商店/订单/发射(高亮)/科研/星图；图标与文字按 `navBaseH` 定位，命中矩形含安全区，不遮挡内容）。375×667 时：`hudTop 47 / hudBottom 103 / tipTop 385 / tabsTop 421 / cardsTop 467 / cardsBottom 579 / navY 587 / navH 80`（`navY+navH=667`）；414×896：`tipTop 614 / tabsTop 650 / cardsTop 696 / cardsBottom 808 / navY 816`；768×1024：`tipTop 742 / tabsTop 778 / cardsTop 824 / cardsBottom 936 / navY 944`。
- 状态色沿用原版色板（`COLORS` 取原版 19 色同值：`#e9edf2 / #63d3dc / #3ccdff / #46e08a / #ffb23e` 等），可买价格按钮为绿底描边、不可买为暗底；`isNew` 卡片右上角红点（`#ff3d5e`）。HUD 顶栏与底部导航用不透明底 `#070a0f`（初版 `rgba(7,10,15,0.94/0.96)` 会让场景月亮透过 HUD 出现在「试验场」文字后面，已改为不透明，与原作不透明 HUD 面板一致）。

**数据（全部取自原版，不复制数值表）**

- `visibleTabs()`：`OCG.tierTabs(el.tier)` 过滤 `t.shown()`（对应原版 `ui/tabs.js qC()`）；`tabCards()` 复刻原版 `jC()`（build/stage 未建只显 build 卡；stacking 卡按 `sim.stacking()`/`stageBuilt('stage')` 过滤；`qu()` 为真时 `unit` 槽换 `moveUp`），`buildModel()` 再按 `Z.tabMax || 4` 截断（对应原版 `UC`）；
  - **`filterStack()` 修复（M1-4b）**：原实现把 stacking 卡的过滤条件写反（`foodCounters` 在 `stageBuilt` 时被跳过、`doorPay/crowdBarrier` 在 `!stageBuilt` 时被跳过）。修复后：stacking 开启时，`gate` 页签为 `checkInstant, doorPay, boardSpeed`、`extra`（已建 CARGO）为 `crowdBarrier, extraSpeed, extraPay, seatSpeed`；关闭时恢复 `extraSpeed, extraPay, seatSpeed`。
- `cardModelFor(id)` 复刻原版 `ui/cards.js cardModel()`：`ZOOM.cardNeeds`（`Tb`）→ `OCG.cards[id].model(id)`（建造卡等注册卡）→ `_u/Ku`（解锁锁）→ `sim.level/cost/cardInfo` + `Yu`；字段 `id/kind/lock/locked/name/ben/lvText/lvp/now/next/unitText/cost/can/max/prog/priceText/isNew`；
  - 解锁锁卡（`_u` 为真）：`kind:'lock', lock:'unlock', locked:true, cost:Ku(id), priceText:'解锁 ' + formatMoney(cost)`，`prog = cash/cost` 夹在 0..1；购入后同一卡片立即退回普通升级卡（`kind:'up'`、`LV 1 / 30`、`0.60s → 0.54s`、`$1.50K`）；
  - 满级卡（`sim.state.shared[id]` 达上限）：`max:true, can:false, cost:null, priceText:'已满级'`、`lvText:'LV 40 / 40'`、`lvp:1`、`next:''`；
- `currentTip()`：`el.tips` 末条优先，否则 `el.moments` 末条 tip（起始 `start` 带 `fresh:true`）；
- `themeOf()`：`ZOOM.themes[].venues` 匹配 `el.T.name`；HUD 收入 `incomeAvg(60,true) * 60` → `formatMoney(round) + '/min'`，现金 `formatMoney(cash)`（唯一 `core/money.js`）。

**交互（`handleTap(x, y)` 逆序命中 `hits`：卡片 → 页签 → 导航；`handleSwipe(x0,y0,x1,y1)` 处理卡片横滑）**

- 页签：`OCG.tabLock` 防御检查 → `el.tab = id`，`el.follow.lastSwitch = Date.now()`；
- 建造卡（`lock === 'build'`）：`cash >= sim.buildCost(stage)` → `sim.buy(id, 0)` → `OCG.standOpened(id, cost)`（原版 `tiers/chip.js` 的 `r()`：tips / isNew / enterCards / keyState 建造动画 / `cC()` / `save()`）；若 `standOpened` 不可用则回退 `api.cC() + api.save()`；
- 升级卡：`can && cash >= cost` → `sim.buy(id, unit)` → `el.isNew.delete(id)` → `api.cC()`；
- **解锁锁卡购买 `buyUnlock(id)`（M1-4b 新增）**：原版 `ui/cards.js` 的 `zb(e)` 未随包（且依赖大量未随包符号，不能整段抽取；导出 `zb` 会让 bundle 启动报 `ReferenceError`，已回退），故在本层按其逻辑等价实现：校验 `el.U`/`api._u(id)` → 取 `api.Ku(id)` 与现金比对（不足返回 `{ok:false, reason:'insufficient', cost}`） → `st.cash -= cost; st.spent += cost` → `el.U.fire(id, t)` → `el.lastStep = id` → 需要时 `el.isNew.add(id)` → `el.pendingCards.delete(id)` → `el.tips = [ZOOM.unlockTips[id] || '']`、`el.tipUntil = 0` → `el.momentLog.push({id, t, tip, paid, needed})` → `el.follow.lastSwitch = Date.now()`；原版 `zb` 末尾的 `save()` 由 venue `onBuy → persistSave('buy')` 统一触发；原版 `zb` 中 ladder/quests 步骤与 DOM 视觉（`Eb`/翻牌/闪烁）跳过。`tapCard` 的 unlock 分支改调 `buyUnlock(id)`，成功后 `api.cC()`；
- **>3 张卡分页横滑（M1-4b 新增）**：`CARDS_PER_PAGE = 3`、`SWIPE_MIN = 36`。`layout` 增 `cardPage/cardPages/cardPerPage/paged`；`>3` 张时 `paged:true, pagerH:8`、`cardStart = pageIdx*3`、末页左对齐，卡片区绘制 3 张 + 居中分页点（激活青色 10×3、未激活 4×3）；`drawCards` 只画当前页，其余卡 `visible:false, rect:null`；`cardsKey = tabId + '|' + ids.join(',')` 变化时 `cardPage` 归 0。`handleSwipe` 判定：`no-pages`（未分页）→ `outside`（起点不在卡片区）→ `short`（横向位移 < 36px）→ `edge`（已在首/末页）；成功则 `cardPage ± 1`、`stats.swipes++`、`stats.lastSwipe = {ok:true, kind:'swipe', dx, dy, page, pages, reason:null}`、`draw(true)`；
- 锁定 / 余额不足 / 满级 / 灰盒导航 / 空点：只记录 `lastTap`（`reason: 'need-stage' | 'locked' | 'unlock' | 'insufficient' | 'max' | 'greybox' | 'empty'`），不改变逻辑状态；
- 每次点击后立即 `draw(true)`；`stats = { taps, tabSwitches, buys[], swipes, lastSwipe, lastTap }`；`snapshot()` 含 `attached/width/height/safeTop/safeBottom/dpr/refreshMs/draws/tab/tabs(rect)/cards(rect,visible)/hud/tip/nav(rect)/layout(含 paged/cardPage/cardPages/cardPerPage)/hits/texts/stats/errors`（不可见卡 `visible:false, rect:null`）。

### 2.4 `minigame/js/stage/venue.js`（`VENUE_VERSION = 'm1-venue-4'`，29,295 B，sha256 `a9226c7d…`）

- **建层**：`api.Lg()` 之后 `uiLayer.create({ api, width, height, safeTop, safeBottom, pixelRatio, createCanvas, onError, onBuy })` + `ui.attach()`；建层/挂载失败只 `recordError('ui.attach')` 并置 `diag.ui.attached=false`，**不阻塞原版场景**。
  - `onBuy`：`persistSave('buy')` + `diag.ui.buys / lastBuy` 计数。
- **帧循环**：`api.WI(dt)` 之后 `ui.tick(dt)`（内部节流 + 签名比对）；连续 5 次异常停止刷新并记 `diag.errors`。
- **触摸 → 点击 / 横滑**：`wx.onTouchStart/onTouchMove/onTouchEnd/onTouchCancel`。按下记录 `{id, x0, y0, x, y, moved, t0}`；move 位移 > `TAP_SLOP(14px)` 标 `moved`；抬起取 `changedTouches` 优先（`readTouch(e, true)`）；`cancelled` 直接忽略；`moved` 或总位移 > 14px → `ui.handleSwipe(x0, y0, x, y)`（横滑切卡页，不触发点击）；否则（时长 ≤ `TAP_MAX_MS(800ms)`）→ `ui.handleTap(p.x, p.y)`（异常记 `ui.tap`）。
- **resize（M1-4b 修复）**：`wx.onWindowResize` 时依次：① 显式 `api.ig.app.renderer.resize(w, h, min(dpr, 2))`（本包 Pixi 初始化被 patch 为 `{canvas, width, height, …}`，没有 `resizeTo`/ResizeObserver，原版不会自己改渲染器尺寸）→ ② `OH.resize()` 触发原版 `OH.onResize → zg()` 重算相机（`ig.k = min(w/380, h/420)`、`ig.W = 380`、`ig.H = h/k`、`ig.app.resize()`）→ ③ 重新读 `env.getWindowInfo().safeArea` 传 `ui.resize(w, h, safeTop, safeBottom)`（内部销毁重建 Pixi 纹理，见 §2.3）。
- **安全区修正（M1-4 复查发现并修复）**：首版把 `env.getWindowInfo()` 的返回值当成有 `safeTop/safeBottom` 字段传给了 UI 层，实测快照 `safeTop=0/safeBottom=0`（HUD 顶到状态栏、底部导航不让 Home 条）。`getWindowInfo()` 实际返回 `safeArea:{top,bottom}`；现改为传 `diag.info.safeTop`（= `safeArea.top` = 47）与 `diag.info.safeBottom`（= `height - safeArea.bottom` = 34），并在 `ui.attached` 断言中锚定布局：`hudTop 47 / hudBottom 103 / navY 764 / navH 80 / navY+navH = 844`、卡片底边 ≤ `navY`。
- **诊断**：`snapshot().ui`（UI 层快照）；`snapshot().logic.stageBuilt { extra, food, stage }`；`diag.ui { attached, buys, lastBuy }`。

### 2.5 `scripts/harness/venue.html`（19,884 B，sha256 `728aa55f…`）

- `wx` mock 补全 `onTouchStart/onTouchMove/onTouchEnd/onTouchCancel` 回调登记；`wxStats.touch = { start, move, end, cancel }`；新增 `wxStats.resize` 计数；
- 新增 `venue.touchStart(x,y) / touchMove(x,y) / touchEnd(x,y) / touchCancel(x,y) / tap(x,y)`（`tap = touchStart + touchEnd`；`touch` 保留为 `touchStart` 别名）；事件对象含 `touches` 与 `changedTouches`（`touchEnd/touchCancel` 的 `touches` 为空数组，与真机一致）；
- **多视口参数（M1-4b 新增）**：支持查询参数 `?w=&h=&dpr=&safeTop=&safeBottom=`（缺省 390/844/2/47/34；`numParam` 解析），`applyViewport()` 同步 html/body/#game 样式与 canvas 宽高 = `W*DPR × H*DPR`；`wx.getWindowInfo/getSystemInfoSync` 返回动态的 `W/H/safeArea`（`safeArea { top: SAFE_TOP, bottom: H - SAFE_BOTTOM }`）；
- **`venue.resize(w, h, safeTop?, safeBottom?)`（M1-4b 新增）**：更新 W/H/安全区 → `applyViewport()` → `wxStats.resize++` → 触发所有 `wx.onWindowResize` 回调 `{windowWidth, windowHeight, windowSize}`，用于模拟真机转屏/分屏/窗口变化；`venue.info()` 增加 `wxStats.resize` 与 `viewport:{w,h,dpr,safeTop,safeBottom}`。

### 2.6 `scripts/verify/venue-run.mjs`（81,488 B，sha256 `34cf2cf6…`）

- 在损坏档测试之后新增 M1-4 序列（9 步）：① 新档 UI 快照 + `venue-pkg-ui-fresh.png` → ② 点首卡（$750 < $1.63K，余额不足）→ ③ `api.Bf(300)` 原版追赶产生真实收入后点同一卡购买 → `venue-pkg-ui-bought.png` → ④ 重载续档 → ⑤ 点 TOWER 页签、点锁定卡 `seatSpeed` → ⑥ 切 CARGO 页签 + `sim.setCash(50000)`（攒钱模拟）点建造卡 → `venue-pkg-ui-built.png` → ⑦ 点底部导航灰盒、点场景空白 → ⑧ 在可买卡上拖动 40px（>14px 阈值）与 `touchCancel`，均不应触发点击 → ⑨ 点「着陆场」页签（未建着陆场只显建造卡 `foodBuild`，`建造 $210K`、现金 40,000 不足故 `can=false`），文案审计无残英文、无报错。
- `report.ui` 记录 M1-4 快照（`fresh/tapInsufficient/income/tapBuy/reload/tabSwitch/lockedTap/buildReady/tapBuild/navTap/emptyTap/drag/cancel/foodTab/shots`）。
- **M1-4b 新增步骤 10–15（均在损坏档/旧 UI 序列之后；先采集 `uiInfoBefore = await info()` 供旧断言 `ui.touchEvents/ui.touchSlopCancel` 使用，避免 375 重载清零触摸计数）**：
  - 10 解锁锁：`el.U = api.XM({minGapSec: oS.minGapSec, steps: [...oS.steps, {id:'seatSpeed', cards:['seatSpeed'], reveal:[]}]}, el.U.fired)` + `cS.push('seatSpeed')`（成对还原），`el.tab='extra'`，`setCash(500)` → 卡片断言 → 点卡（不足）→ `setCash(15500)` → 点卡购买 → 读 `_u/unlocked/fired/order/lastStep/tips/momentLog/cash/spent/cost/level`；
  - 11 满级卡：`shared.checkInstant = 40`（原值 2，测后还原）、`setCash(500000)`、`tab='gate'` → 点卡 → 断言「已满级」不扣款；
  - 12 stacking 卡：`sim.stacking = () => true`（原版 `sim.stacking` 为可写自有属性；测后还原）、`shared.foodCounters = 2`、`tab='gate'` → gate 3 卡 → `tab='extra'` → 4 卡分页 + `venue-pkg-ui-stack.png`；
  - 13 横滑：左滑（`300→240→170`）→ 第 2 页单卡 `seatSpeed` → 点第 4 张买入 LV2 + `venue-pkg-ui-paged.png` → 右滑回第 1 页 → 还原 stacking 后 3 卡拖动 → `no-pages`；
  - 14 多视口：`reloadVenue({w:375,h:667,dpr:2})`（`Emulation.setDeviceMetricsOverride` + 导航 `venue.html?w=375&h=667&dpr=2`，走真实启动路径）→ `tab='gate'` → `venue-pkg-ui-vp375.png`；
  - 15 resize：`resVp(414,896,2)` → `resVp(768,1024,2)`（`venue-pkg-ui-vp768.png`）→ `resVp(390,844,2)`，每次读整份状态（renderer/camera/ui）；
- `report.coverage` 记录 `unlock/max/stacking/swipe/viewport` 全量快照；`report.note` 改为 M1-4b 口径。
- 总计 **47 项断言**（原 26 项 + M1-4 新增 14 项 + M1-4b 新增 7 项：`ui.unlockLock`、`ui.maxCard`、`ui.stackingCards`、`ui.cardSwipe`、`ui.viewport375`、`ui.resize`、`ui.viewportShots`）。

---

## 3. 验证结果（2026-12-25 本机）

### 3.1 包内 venue 沙箱 `scripts/verify/venue-run.mjs`：**47/47 PASS**

环境：Chrome headless、WebGL2（SwiftShader）、`scripts/harness/venue.html`（无 DOM/BOM 注入、`Function`/`eval` 投毒、`Intl` 等真机缺失全局遮蔽、`wx` mock + 本地存储映射 `localStorage` 前缀 `venue.wx.`）。默认 390×844 DPR2；`ui.viewport375` 与 `ui.resize` 用例切换 375×667（重载真实启动路径）、414×896 / 768×1024 / 390×844（`venue.resize` 模拟窗口变化）。

原 26 项（M0 19 项 + M1-3 7 项）全部保持 PASS；M1-4 新增 14 项；**M1-4b 新增 7 项（41–47）**：

| # | 断言 | 结果 | 实测数据 |
|---|---|---|---|
| 27 | `ui.attached` | PASS | `attached=true`、`tab='gate'`、页签 `工厂,发射塔,货舱,着陆场`、导航 5 项 `商店,订单,发射,科研,星图`、`hits=11`（4 页签+2 卡+5 导航）、`draws=1`、`safeTop=47`、`safeBottom=34`、`layout { hudTop:47, hudBottom:103, tipTop:562, tabsTop:598, cardsTop:644, cardsBottom:756, navY:764, navH:80 }`、导航命中区 `y 764..844`、卡片底 ≤ 764、`errors=[]` |
| 28 | `ui.hud` | PASS | `cash=750/$750`、`incomeMin=0/$0.00/min`、`height=40/40 KM`、`gems=0`、`tierName=试验场`、`themeName=地球`；提示 `填满火箭，发射，拿到报酬。`，`fresh=true` |
| 29 | `ui.cardsInitial` | PASS | 卡表 `checkInstant,boardSpeed`：建造速度 `LV 1 / 40` `15.0s → 14.0s` 每枚火箭 `$1.63K` `can=false`；发射轨速度 `LV 1 / 25` `2.7 → 3.0 m/s` 米/秒 · 送塔 `$6.00K` `can=false`；rect `(8,644,184×112)` / `(198,644,184×112)` |
| 30 | `ui.textsZh` | PASS | 31 条文本；去掉白名单单位（`$/KM/LV/min/m/s/K/M/B/s`）后 `asciiLeft=[]` |
| 31 | `ui.tapInsufficient` | PASS | 点首卡 `(100,700)`：`{kind:'card', ok:false, reason:'insufficient', id:'checkInstant'}`，`taps=1`、`buys=0`、现金仍 750、`LV 1 / 40`、`errors=[]` |
| 32 | `ui.incomeThenBuy` | PASS | `Bf(300)` 后 `sim.t=242.05`、现金 `32,083.33`、HUD `$32.1K` / `$6.00K/min`、卡片 `can=true`；点卡：`{ok:true, cardKind:'up', cost:1625, x:100, y:700}` → `sim.t=242.4`、`tick=448`、现金 `30,458.33`（差 `1625.00`）、卡 `LV 2 / 40` `14.0s → 13.0s` `$2.10K`、`save.lastWhere='buy'`、存档 10,428 字符、`writes=3`、`errors=[]` |
| 33 | `ui.buyPersists` | PASS | 重载 `ok=true`：`restored=true`、`fresh=false`、`offline='catchup'` 1.19s；卡 `LV 2 / 40` `$2.10K`；`sim.t=243.85`、现金 `30,458.33`、`taps=0`、`errors=[]` |
| 34 | `ui.tabSwitchLocked` | PASS | 点 TOWER 页签 `(148,617)`：`tab='extra'`（仅 extra active）；卡表 `extraSpeed` `$10.0K`(可买) / `extraPay` `$2.00K`(可买) / `seatSpeed` `{kind:'lock', lock:'need', priceText:'未开放', ben:'先建造货舱。', can:false}`；点 `seatSpeed` `(322,700)`：`{ok:false, reason:'need-stage'}`，现金前后均 `30,458.33`（差 0）、`taps=2`、`tabSwitches=1`、`buys=[]`、`errors=[]` |
| 35 | `ui.buildCard` | PASS | `el.tab='attraction'` + `setCash(50000)`：首卡 `extraBuild {kind:'lock', lock:'build', name:'货舱', ben:'建成后开始生产货箱。', cost:10000, can:true, prog:1, priceText:'建造 $10.0K'}`；点 `(195,700)`：`{ok:true, cardKind:'build', cost:10000, opened:true}` → 现金 `40,000`（差 `10000`）；`stageBuilt {extra:true, food:false, stage:true}`；卡表变为 `checkSpeed/walkSpeed/checkPay`（`货箱生产/传送带速度/货箱价值`，`LV 1 / 40`、`LV 1 / 35`、`LV 1 / 80`，`$750/$1.25K/$1.25K`，均 `isNew=true` 且 `can=true`）；提示 `货舱已开放。` `fresh=false`；`taps=3`、`buys=1`、存档 10,490 字符 |
| 36 | `ui.greyboxNav` | PASS | 点导航「商店」`(39,778)`：`{kind:'nav', ok:false, reason:'greybox', key:'shop', index:0}`、`taps=4`；点场景空白 `(195,330)`：`{kind:'none', ok:false, reason:'empty'}`、`taps=5`；`buys=1`（不触发购买）、现金 40,000 不变、`errors=[]` |
| 37 | `ui.shots` | PASS | 3 张截图 125,517 / 125,508 / 137,378 B，sha256 两两不同（纹理在买入/建造后确实刷新） |
| 38 | `ui.touchEvents` | PASS | `wxStats.touch = { start:8, move:1, end:7, cancel:1 }`（在 375 重载前采集；统计重载后：5 次点击（页签/锁定卡/建造/导航/空白）+ 1 次拖动 + 1 次取消 + 1 次着陆场页签 = 8 次按下；`end = 7` 次抬起；`end = start - cancel`） |
| 39 | `ui.touchSlopCancel` | PASS | 在可买卡 `checkSpeed` 上 `touchStart → touchMove(+40px) → touchEnd(同点)`：`taps` 仍 5、`buys=1`、`lastTap` 仍为上一次 `empty`、卡仍 `LV 1 / 40`、现金 40,000（差 0）；`touchStart → touchCancel` 同样忽略；`errors=[]` |
| 40 | `ui.foodTab` | PASS | 点「着陆场」页签 `(338,617)`：`tab='food'`（仅 food active）；卡表仅 1 张 `foodBuild {kind:'lock', lock:'build', name:'着陆场', ben:'回收助推器：每次成功回收都有收益。', cost:210000, priceText:'建造 $210K', can:false, prog:0.1905}`（40,000/210,000）；提示仍「货舱已开放。」`fresh=false`；19 条文本 `asciiLeft=[]`；`taps=6`、`tabSwitches=2`、`buys=1`、`errors=[]` |
| 41 | `ui.unlockLock` | PASS | **setup**：`el.U = XM({steps:[start, seatSpeed]})` + `cS=['seatSpeed']`、已建 CARGO、`setCash(500)`。**就绪**：extra 3 卡 `extraSpeed, extraPay, seatSpeed`（均 `can:false`）；`seatSpeed {kind:'lock', lock:'unlock', locked:true, name:'装载速度', ben:'引导员带位更快。', cost:15000, priceText:'解锁 $15.0K', prog 0.0333}`。**余额不足**：点 `(322,700)` → `{ok:false, reason:'insufficient', cost:15000}`、`buys` 仍 1、现金差 0、`taps=7`。**可买**：`setCash(15500)` 后 `can:true, prog:1` → 点卡 `{ok:true, cardKind:'unlock', cost:15000}`、`buys` 2、`taps=8`；`_u` 由 true 变 **false**、`U.isUnlocked('seatSpeed')=true`、`fired.seatSpeed` 为数字、`order=['start','seatSpeed']`、`lastStep='seatSpeed'`、`el.tips=['Upgrade it to seat guests faster.']`、`momentLog` 末条 `{id:'seatSpeed', paid:15000}`、现金 `500`（15500−15000）、`spent` 含 15000、`cost:1500`、`level:1`；卡片同位立即回落为 `kind:'up', LV 1 / 30, 0.60s → 0.54s, 每箱装载耗时, $1.50K, can:false, max:false`；提示条「升级后装载速度更快。」；全文本 `asciiLeft=[]`、`errors=[]`。**还原**：`el.U` 原对象、`cS=[]`、`_u=false` |
| 42 | `ui.maxCard` | PASS | `shared.checkInstant=40`（原值 2）+ `setCash(500000)`、`tab='gate'`：卡 `{lvText:'LV 40 / 40', lvp:1, now:'0.9s', next:'', cost:null, can:false, max:true, priceText:'已满级', unitText:'每枚火箭', name:'建造速度'}`；点 `(100,700)` → `{kind:'card', ok:false, reason:'max', cost:null, cardKind:null}`、现金差 0、`taps=9`、`buys` 仍 2、`errors=[]`；还原 `checkInstant=2`（`restore.lv===2`） |
| 43 | `ui.stackingCards` | PASS | **stub**：`sim.stacking=()=>true` + `shared.foodCounters=2`（原版 `sim.stacking` 为可写自有属性，非 simulation 内部逻辑扰动；测后均还原为 `false`/`1`）。gate：`checkInstant, doorPay, boardSpeed`（`foodCounters` 被正确排除），`hits=12`、`pages=[0,1]`；`doorPay` `级段建造 LV 1 / 40 24.0s → 22.1s 每节级段 $2.00K can:true`。extra（已建 CARGO）：`crowdBarrier, extraSpeed, extraPay, seatSpeed`（4 张）→ `cardPages=2, cardPage=0, cardPerPage=3, layout.paged=true, hits=12`，前 3 张 `visible:true` 带 rect（`x 8 / w 120.67`；第 3 张右缘 382），第 4 张 `visible:false, rect:null`；`crowdBarrier` `堆叠速度 LV 1 / 25 4.0s → 3.6s 每次堆叠 $2.00K can:true`。还原后 extra 回到 3 卡 `extraSpeed, extraPay, seatSpeed`、`paged=false`、`hits=12`；`errors=[]` |
| 44 | `ui.cardSwipe` | PASS | 4 卡第 2 页场景：左滑 `300→240→170`（`y = cardsTop+56`）→ `cardPage=1, cardPages=2`、前 3 张 `visible:false, rect:null`、第 4 张 `seatSpeed visible true rect {x:8,y:cardsTop,w:120.67}`、`hits=10`、`swipes=1`、`taps` 仍 9、`lastSwipe {ok:true, kind:'swipe', dx:-130, dy:0, page:1, pages:2, reason:null}`（横滑未误触点击）。点第 4 张 `(68,700)` → `{ok:true, id:'seatSpeed', cardKind:'up', cost:1500}`、卡 `LV 2 / 30`、`buys` 3、`taps=10`、现金差 1500；截图 `venue-pkg-ui-paged.png` 136,202 B。右滑 `80→140→230` → 回第 1 页、`cards[0]=crowdBarrier visible`、`swipes=2`、`taps` 仍 10、`lastSwipe dx:150`。还原 stacking 后 3 卡拖动 `300→240` → `{ok:false, kind:'swipe', dx:-60, reason:'no-pages', page:0, pages:1}`、`swipes` 仍 2、`taps` 仍 10、卡片仍可见；`errors=[]` |
| 45 | `ui.viewport375` | PASS | `reloadVenue({w:375,h:667,dpr:2})`（`Emulation` 覆盖 + `venue.html?w=375&h=667&dpr=2` 真实启动）成功；`viewport {w:375,h:667,dpr:2,safeTop:47,safeBottom:34}`、`wxStats.resize=0`；UI `375×667, safeTop 47, safeBottom 34, dpr:2, tab:'gate'`；`layout { hudTop:47, hudBottom:103, tipTop:385, tabsTop:421, cardsTop:467, cardsBottom:579, navY:587, navH:80 }`、`navY+navH=667`；页签 4 项（`x 8, w 85.25, y 421`；第 4 项右缘 367）；卡 2 张 `checkInstant, boardSpeed`（`x 8 / 190.5, w 176.5, y 467`；右缘 367）；导航 5 项（`w 75, y 587, h 80`，底 667）；`hits=11`、`asciiLeft=[]`、`errors=[]` |
| 46 | `ui.resize` | PASS | `venue.resize` 三次均返回 true：414×896（`renderer 414×896 res 2`、`camera k=1.08947, W=380, H=822.42`、`navY 816 / cardsTop 696 / cardsBottom 808 / tabsTop 650 / tipTop 614`、`tabs[0].w 95`、`cards w 196`、`card1.x 210`、`hits 11`）→ 768×1024（`renderer 768×1024`、`k=2.02105, W=380, H=506.67`、`navY 944 / cardsTop 824 / cardsBottom 936 / tabsTop 778 / tipTop 742`、`tabs[0].w 183.5`、`cards w 373`、`card1.x 387`）→ 390×844（`renderer 390×844`、`k=1.02632, W=380, H=822.36`、`navY 764 / cardsTop 644 / cardsBottom 756`、`nav0.w 153.6`）；375 视口 `renderer 375×667 res 2`、`k=0.98684, W=380, H=675.9`；相机 `k ≈ w/380`（容差 0.01）、`W=380`（0.6）、`H ≈ h/k`（0.6）；`draws` 严格递增（`2 < 4 < 5 < 7`）；`covInfo.wxStats.resize=3`、`viewport {390,844,2,47,34}`；`asciiLeft=[]`、`errors=[]` |
| 47 | `ui.viewportShots` | PASS | 4 张新截图 `venue-pkg-ui-{stack,paged,vp375,vp768}.png` 存在且 >20,000 B（146,295 / 136,202 / 100,963 / 208,434 B）、4 个 sha256 互不相同且均不同于 fresh（375/768 截图确实换了视口与渲染尺寸） |

报告：`artifacts/m1/venue-package-report.json`（`checks=47`、`pass=true`、`pkgBundle 373135 B / 16287c6d…`）；截图 `artifacts/m1/venue-pkg-ui-{fresh,bought,built,stack,paged,vp375,vp768}.png`（已人工查看，见 §3.2）。

### 3.2 截图人工查看结论

七张截图（390×844 与 375×667、768×1024 均为 DPR2，768×1024 为 1536×2048 像素）均已用读图方式逐张查看：

| 截图 | 内容 | 复查结论 |
|---|---|---|
| `venue-pkg-ui-fresh.png` | 新档：HUD（头像 / 火箭 `40 KM` / 宝石 `0` / 地球·试验场 / 每分钟收入 `$0.00/min` / 绿框 `$750`）、提示条「新 填满火箭，发射，拿到报酬。」、页签「工厂」高亮、2 张卡（建造速度 `LV 1 / 40` `15.0s → 14.0s` `每枚火箭` `$1.63K` 暗底不可买；发射轨速度 `LV 1 / 25` `2.7 → 3.0 m/s` `米/秒 · 送塔` `$6.00K` 暗底）、底部导航 5 项「发射」高亮 | 中文全部正常渲染；顶部 47px 状态栏留白、底部 34px Home 条留白正确；HUD 改为不透明后场景月亮不再透到「试验场」文字后面；卡片/页签/导航互不遮挡；场景（橙色工厂、青色发射塔、月牙轨道弧）在 UI 下方可见 |
| `venue-pkg-ui-bought.png` | `Bf(300)` 后点卡购买：`$30.5K`、`$5.71K/min`（该帧）、建造速度变 `LV 2 / 40` `14.0s → 13.0s`、按钮变绿底 `$2.10K`、进度条填充变长；场景火箭已出现 | 买入后纹理刷新生效（现金/等级/价格/按钮态/进度条/场景全部变化） |
| `venue-pkg-ui-built.png` | 建造 CARGO 后：`$40.0K`、`$5.00K/min`、提示条变「货舱已开放。」（无「新」徽标）、「货舱」页签高亮、3 张分项卡「货箱生产 / 传送带速度 / 货箱价值」带右上红点（`新`）、绿色可买按钮；场景中火箭与工位已重建 | 建造 → 分项卡解锁 → 提示更新 → 场景重建全链路可见；3 列卡片 `now → next` 行最长 `$1.00K → $1.10K` 在卡宽内完整显示（本轮顺带修正了箭头与数字间距） |
| `venue-pkg-ui-stack.png`（M1-4b） | stacking stub + 已建 CARGO 的 extra 页：4 张卡分页（可见 `crowdBarrier 堆叠速度 LV 1 / 25 4.0s → 3.6s $2.00K`、`extraSpeed 发射倒计时`、`extraPay 发射收益`），提示条「升级后装载速度更快。」（解锁 `seatSpeed` 后原版英文 `Upgrade it to seat guests faster.` 的中文映射） | 4 卡只显示前 3 张、第 4 张不溢出；提示条中文映射生效；分页点居中显示 |
| `venue-pkg-ui-paged.png`（M1-4b） | 左滑到第 2 页：单卡 `seatSpeed 装载速度 LV 2 / 30 0.54s → 0.49s 每箱装载耗时 $1.97K` 左对齐，居中分页点（第 2 个点为激活青色） | 像素实测：页 0 激活点在 `x≈184–194` CSS、页 1 激活点在 `x≈196–206` CSS（青色 `#3ccdff`），未激活点 `#2b323a`；分页点位置正确 |
| `venue-pkg-ui-vp375.png`（M1-4b） | 375×667 真实视口启动 + 切 `gate` 页：HUD/提示条/4 页签/2 卡/5 导航全部按 375 宽重排（`cardsTop 467`、`navY 587`、导航底 667） | 底部导航紧贴屏幕底、卡片与导航不重叠；375 宽下卡片 176.5×2 列、页签 4 等分（85.25）无截断 |
| `venue-pkg-ui-vp768.png`（M1-4b） | `venue.resize(768,1024)` 后：UI 全屏按 768×1024 重排（`tabs[0].w 183.5`、`cards w 373`、`card1.x 387`、`navY 944`） | **修复后复测**：重建 Pixi 纹理后 UI 正常铺满 768×1024，不再出现此前「按 375 旧纹理采样压扁在左上角」的问题；场景相机 `k=2.02105` 同步放大 |

> 另用探针点击「着陆场」页签复查：显示 `foodBuild` 建造卡「着陆场 / 回收助推器：每次成功回收都有收益。/ 建造 $210K」（暗底不可买），19 条文本无残留英文、`errors=[]`；该场景已固化为 `ui.foodTab` 断言。
>
> **注意**：以上是**灰盒**界面（程序化 2D 绘制的占位 UI，非最终产品美术）；场景层为原版 venue 场景。

### 3.3 回归

| 命令 | 结果 | 关键数据 |
|---|---|---|
| `node scripts/m1/build-orig.mjs --pkg` | **PASS** | 25 文件 369,217 B → 50 条补丁 → **373,135 B**（M1-4b 口径），sha256 `16287c6d4011…`；**M1-5 后为 373,329 B、sha256 `8a50efb8e1d5…`**（仅 preamble 增 `jobFx/GG/emit` 占位）；`experiments` 与包内字节一致；残留白名单外全 0 |
| `node scripts/verify/scan.mjs` | **PASS 15/15** | 主包 `mainBytes=1,451,052`（1,417.0 KB / 4,096 KB，余量 2,743,252 B = 2,679.0 KB）；目标 ≤2,048 KB 通过（`headroomToTargetBytes=646,100` = 631.0 KB）；总包 1,451,524 B（1,417.5 KB）；27 文件（主 26 + 子 1）——**M1-5 后：主包 1,517,086 B（1,481.5 KB），4 MB 余量 2,678,484 B（2,614.5 KB），2 MB 目标余量 580,066 B（566.5 KB），31 文件**；无 eval/DOM/金额违规（bundle 仍为例外） |
| `node scripts/verify/money-test.mjs` | **PASS** | 59 个值对比 0 差异 |
| `node scripts/verify/orig-scene-run.mjs` | **PASS 17/17** | M1-1 严格沙箱（使用重建后的 bundle） |
| `node scripts/verify/harness-run.mjs` | **PASS 6 pass** | webgl2 / webgl1 / hostdom / subprobe-fail / subprobe-noentry / subprobe-hang |
| `node scripts/verify/venue-run.mjs` | **PASS 47/47** | 见 §3.1 |

---

## 4. 与原版的精确对照

| 原版行为（`src/ui/*.js` + `main.js`） | M1-4 处理 |
|---|---|
| `ui/tabs.js qC()`：`OCG.tierTabs(tier)` 经 `t.shown()` 过滤 | `visibleTabs()` 同源调用 `OCG.tierTabs(el.tier)` + `t.shown()` |
| `ui/tabs.js jC()`：build/stage 未建只显 build 卡；stacking 卡按 `sim.stacking()`/`stageBuilt('stage')`；`tabMax` 截断；`qu()` 可达时 `unit → moveUp` | `tabCards()` 逐条复刻 |
| `ui/cards.js cardModel()`：`cardNeeds` → `OCG.cards[id].model` → `_u/Ku` → `sim.cardInfo` | `cardModelFor()` 按同序；文案/单位/需求经 `ui-i18n.js` 汉化 |
| 升级卡购买 `Zb()`：`sim.buy(id, unit)` → `isNew.delete` → `feedback()` → `cC()`/`updateCards()` | `sim.buy(id, unit)` → `isNew.delete(id)` → `cC()`；**跳过 `feedback()`**（已核实仅视觉，不改逻辑）；额外 `persistSave('buy')`（见 §5 偏差 2） |
| 建造卡 `tiers/chip.js r()`：`sim.buy(id,0)` → `standOpened(id, cost)`（tips / isNew / enterCards / keyState / cC / save） | 同源调用 `sim.buy(id, 0)` + `OCG.standOpened(id, cost)`（`el.tips=['CARGO is open.']`、`isNew` 3 项、`keyState.extraBuild`、`cC()`、`save()` 均由原版完成） |
| 提示条取 `el.tips` 末条 / `el.moments` 末条 `tip` | `currentTip()` 同规则；`tipText()` 将 `X is open.` 映射为「X已开放。」 |
| HUD 资金 = 持有现金 + 金币；收入 = `incomeAvg(60)` 折算 | HUD 现金 `formatMoney(sim.state.cash)`（`LG()` 仍恒 false，见 §5 偏差 9）；收入 `formatMoney(round(incomeAvg(60,true)*60)) + '/min'` |
| `ui/hud.js` 状态条「STRATOPAUSE 40/50 KM · MILESTONES」 | 未画（M2） |
| 点击：DOM `click` 事件命中卡片/页签 | `wx.onTouchStart/Move/End/Cancel` → 位移 ≤14px 且 ≤800ms 判点击（`changedTouches` 优先）→ 逆序命中矩形；位移 >14px 且横向占优 → `handleSwipe` 切卡页 |
| 解锁购买 `ui/cards.js zb(e)`：扣款 → `U.fire(id, t)` → `lastStep` → `pendingCards.delete` → `tips=[unlockTips[id]]` → `momentLog.push` → `save()` | `ui-layer.js buyUnlock(id)` 等价复刻逻辑状态部分（`cS` 判定走原版 `_u/Ku`，`U.fire` 走原版 `XM` 创建的 `U`），`save()` 由 venue `onBuy → persistSave('buy')` 统一触发；原版中 ladder/quests 步骤与 DOM 视觉（翻牌/闪烁）跳过 |
| 卡片列表 `ui/cards.js` `#cards` 为 3 列 grid，>3 张无横滑（原版靠 `tabMax` 截断，多数页签 ≤3 张） | 灰盒差异化：>3 张时每页 3 张 + 居中分页点 + 左右横滑（`SWIPE_MIN=36`）；`tabMax` 截断规则不变 |
| stacking 卡：`sim.stacking()` / `stageBuilt('stage')` 决定 `foodCounters` 与 `doorPay/crowdBarrier` 是否出现 | `filterStack()` 按原条件过滤（测试用 stub `sim.stacking=()=>true` 模拟）；M1-4b 修正了条件写反的 bug |
| resize：原版由 Pixi `resizeTo` / `ResizeObserver` 同步渲染器，`OH.onResize → zg()` 重算相机 | 本包无 DOM 观察器：venue 先 `ig.app.renderer.resize(w, h, min(dpr,2))` → `OH.resize()` → 重新读取 `safeArea` → `ui.resize()`（销毁重建 Pixi 纹理） |

---

## 5. 偏差与限制

**有意偏差（均已记录）**

1. **渲染方式**：离屏 2D canvas 程序化绘制整屏 → Pixi 纹理，不移植原版 DOM `ui/*.js` / CSS；视觉为灰盒，非最终界面。
2. **升级卡购买后即时存档**：原版 `Zb()` 购买后不立即 `save()`（依赖 5s 节流与切后台）；本包在 `onBuy` 中加一次 `persistSave('buy')`，确保紧接着杀进程也不丢购买。建造卡因 `standOpened` 内部已 `save()`，不受影响。
3. **跳过 `feedback()`**：原版购买成功的按钮动效/音效（`ui/feedback.js`）未重建；已核对不改逻辑。
4. **起始提示徽标**：`el.moments[0]` 未被消费（原版 moments UI 未随包），提示条「新」徽标会一直显示到 `el.tips` 出现（建造货舱后消失）。
5. **底部导航为灰盒**：5 项仅展示与命中记录（`reason:'greybox'`），不切页、不扣款、不改变逻辑状态；真实商店/订单/科研/星图页归 M2+。
6. **收入为 0 时显示 `$0.00/min`**：`core/money.js` 无 `$0` 短形式（与 M1-2 金额格式口径一致）。
7. **不画原版进度状态条**：HUD 未实现「STRATOPAUSE 40/50 KM · MILESTONES」条与里程碑进度（M2）。
8. **6Hz 全屏重绘**：`REFRESH_SEC=0.16` + 状态签名跳过；无脏区局部更新。真机全屏纹理上传开销未测（M2 优化）。
9. **`LG()` 仍恒 false**：金额始终留在 `sim.state.cash`，无原版金币飞入 HUD 动画（总额等价）。
10. **未接的交互**：场景拖拽视角、建造翻牌/倒计时动画、飘字与瓶颈引线均未接（M2/M1-5）；卡片横滑（>3 张）已在 M1-4b 以灰盒分页实现。
11. **解锁购买为本层等价实现 `buyUnlock()`**：原版 `ui/cards.js zb(e)` 未随包且依赖大量未随包符号（`Tf/hI/pV/uC/VC/Uu/GG/Zu/zT/Tm/Hm/Vm` 等），从 bundle 导出 `zb` 会启动 `ReferenceError`（已回退）。`buyUnlock()` 只复刻逻辑状态（扣款/spent/U.fire/lastStep/pendingCards/tips/momentLog/follow），ladder/quests 步骤与 DOM 视觉（`Eb`/翻牌/闪烁）跳过；`save()` 由 venue `onBuy` 统一触发。
12. **解锁锁在正式流程不可达（原版配置事实）**：bundle 加载 `src/rocket/config.js` 后执行 `cS.length=0` 且 `oS.steps` 仅保留 `start` 步骤，而原版 `_u(e)` 要求 `cS.indexOf(e)>=0`、`U.fire` 要求存在对应 step。即原版当前版本（1.5.0）tier1 的 `seatSpeed` 等解锁锁在正常开局并不触发，属原版逻辑现状，不是本层缺陷。测试用原版导出 `XM` 注入 `{id:'seatSpeed', cards:['seatSpeed'], reveal:[]}` 步骤并成对 `cS.push('seatSpeed')` 还原 pre-rocket 配置下「解锁集合与步骤成对存在」的状态，**不 stub `_u/Ku`**。
13. **`cS` 导出仅测试用**：M1-4b 在尾部导出追加 `cS`（bundle +160 B → 373,135 B）；业务代码除测试注入外不写 `cS`。
14. **stacking 卡为 stub 模拟**：`sim.stacking` 由 `src/rocket/config.js` 闭包内计算，正式新档流程不可置为 true；测试直接覆盖 `sim.stacking=()=>true` 并置 `shared.foodCounters=2`，测后还原，**不扰动原版内部逻辑**；同时修正了 `filterStack()` 过滤条件写反的 bug。
15. **>3 张卡分页横滑为灰盒差异化**：原版 `#cards` 为 3 列 grid 无横滑（靠 `tabMax` 截断），本层对 `>3` 张做「每页 3 张 + 居中分页点 + 左右横滑」，卡片数据与顺序仍取自原版。
16. **resize 需重建 Pixi 纹理**：Pixi 8 + WebGL2 下对已上传画布纹理 `source.resize + update` 不能重分配 GPU 纹理，连续 resize 会把 UI 压扁在旧尺寸区域；M1-4b 在 `ui.resize` 内销毁旧 Sprite/Texture 并重新 `PIXI.Texture.from(canvas)`（`rebuildSprite()`），并在 `venue.js` 显式调用 `renderer.resize + OH.resize` 联动原版相机。
17. **重载后提示条为空**：`el.tips` 不随存档持久化（原版如此）；`venue-pkg-ui-vp375.png` 等重载截图提示条区域为空属预期。

**限制与未验证**

1. **真机未测（M1-3 + M1-4 + M1-4b）**：用户 19:55 决定最后统一验证。真机新增风险点：`wx.getWindowInfo().safeArea` 在刘海屏/灵动岛/Android 挖孔屏的真实值下 HUD 与底部导航留白；系统字体对中文（`试验场/货舱/填满火箭…`）与 `→` 的字形/宽度差异（本包未用 `wx.loadFont`）；`wx.onTouch*` 的 `clientX/clientY` 坐标系与 `changedTouches` 行为；横滑手势在真机的阈值手感；实时 6Hz 离屏 canvas 重绘 + 纹理上传在低端机上的帧率与发热；`persistSave('buy')` 在真机同步存储的耗时；`wx.onWindowResize` 真机触发时序与 `renderer.resize` 重建纹理的稳定性。
2. ~~**devtools 预览码仍为 M1-2 旧码**~~：**M1-5 更新（2026-12-25 23:14）：用户关闭 VPN 后 `cli preview --port 10273` 已成功按最新包重生成预览码**（AppID `wxd0a7f1598f38eeaf`，编译口径 main 3,309,192 B / total 3,309,723 B / 分包 531 B，`artifacts/m1/devtools-preview-qr.png` 47,783 B、`devtools-preview-info.json`）。此前 19:14 失败原因为 IDE 配置代理 `127.0.0.1:7897` 未监听（`cli islogin` 正常）；如再遇同类错误可重启 IDE 后重跑：
   `"/Applications/wechatwebdevtools.app/Contents/MacOS/cli" preview --project "$PWD/minigame" --port 10273 --qr-format image --qr-output "$PWD/artifacts/m1/devtools-preview-qr.png" --info-output "$PWD/artifacts/m1/devtools-preview-info.json"`；或直接在开发者工具点「预览」/「编译」。
3. **测试覆盖面（M1-4b 后）**：已覆盖 390×844 / 375×667 / 414×896 / 768×1024、WebGL2（Chrome headless）、`wx.onWindowResize`、解锁锁卡、满级卡、stacking 卡、>3 张分页横滑、横滑不误触点击、`no-pages`；**仍未覆盖**：WebGL1、横屏、多指/第二指触控、`lock:'locked'`、`moveUp` 槽位、`food` 页签建成后的 `foodSpeed/foodPay/foodCounters`（只测了未建 `foodBuild` 建造卡）、安全区非 47/34 的极值（0/59/34 等，harness 已支持 `safeTop/safeBottom` 参数可注入）、金额 `K/M/B` 大数下卡片 `now → next` 的自适应字号（只测到 `$1.00K → $1.10K`）、`tipText` 的 `X is open.` 反查只测了 `CARGO is open.`、`UNLOCK_TIPS` 只测了 `seatSpeed` 一条（其余 7 条为同表映射）。
4. **`Du / lf / Ru` 导出当前无调用**：随 M1-4 一并导出，供 M1-5 数值基线与 M2 覆盖层使用；若后续确认不用可移除（M1-5 数值基线使用原版同源函数驱动，未直接调用这三项，仍保留供 M2）。
5. **包体**：本地 `scan.mjs` 主包 1,417.0 KB（2 MB 目标余量 631.0 KB，4 MB 硬门禁余量 2,679.0 KB）；**M1-5 后主包 1,481.5 KB（4 MB 余量 2,614.5 KB，2 MB 目标余量 566.5 KB），devtools 实测编译口径 main 3,309,192 B / total 3,309,723 B（3.15 MB / 4 MB，23:14 预览码）**。

---

## 6. 下一步（M1 其余与衔接）

1. ~~**M1-5 数值回归基线**~~ **（已完成，2026-12-25 晚：`scripts/verify/numeric-baseline.mjs` 固定 20Hz `tick(true)` 对比原版 25 脚本与包内 bundle，新档 1h/6h/24h/72h/7d + 24h 存档 JSON、续档、5 阶段购买/建造（`checkSpeed → checkPay → extraSpeed → extraPay → seatSpeed`）、追赶 + 离线，18/18 PASS；顺带修复 preamble 缺 `jobFx/GG/emit` 占位缺陷；见 `docs/M1-5-数值回归基线与广告云存档Mock报告.md`）**。
2. ~~**自适应布局用例**~~：M1-4b 已完成 375×667 / 414×896 / 768×1024 / 390×844 与 `wx.onWindowResize` 联动、Pixi 纹理重建修复；剩余可选补测：安全区极值（顶部 0/59、底部 0/34）与横屏。
3. ~~**广告 / 云存档 Mock**~~ **（已完成，2026-12-25 晚：`config/{ads-placements,wx-ads}.js` + `platform/{ads,cloud-save}.js`，`platform-mock-run.mjs` 83/83 PASS，`venue.js` 升 `m1-venue-5` 并挂 `OC.services.ads`；见 `docs/M1-5-数值回归基线与广告云存档Mock报告.md`）**。
4. **真机统一验证（M1-3 + M1-4 + M1-4b + M1-5）**：最新预览码已生成（2026-12-26 13:48；**后续已更新至 18:03、再更新至 18:42、再更新至 19:04、再更新至 19:56、再更新至 21:32（D8）、再更新至 23:24（D9 历史口径；main 3,813,871 B / total 3,814,402 B / 分包 531 B，QR 47,738 B `561e8fe68ebc1dd3`）、最新更新至 00:34（D10；main 3,875,339 B / total 3,875,870 B / 分包 531 B，QR 46,290 B `10e0bc926b977576`），见文首后续变更注记**，`artifacts/m1/devtools-preview-qr.png`，main 3,393,952 B / total 3,394,483 B / 分包 531 B，QR 46,891 B；含 D3、D2 核心模块、M1-6 UI 修复与 M1-7 时钟单位修复），确认场景 + 新 HUD/页签/卡片/导航显示、点页签切换、攒钱后点卡购买、建造 CARGO 后分项卡与提示更新、4 卡分页横滑、转屏/窗口变化后 UI 与相机同步、无报错、`GameGlobal.__starharbor.snapshot().ui` 与 `.services.ads`（`mode:'mock'`、`caps` 26 项）字段、杀进程重进购买与现金延续、切后台/回前台离线结算；**M1-6 还需确认**：场景完整显示于 HUD 与底部面板之间、四页签面板顶边一致（切到发射塔不跳动）、点「收起」后场景扩大且导航可点、点「展开」恢复、`snapshot().ui.collapsed/viewport/toggleRect`、`snapshot().hostViewport` 与 `snapshot().camera.worldY`；回传截图或数据。
5. **M2 精修 UI**：按原版主屏骨架精修 HUD（含状态条/里程碑）、卡片（翻牌/进度/飘字与瓶颈引线）、底部导航真实页面，并把 `LG()` 切回原版语义（金币飞入 HUD 归账）、按脏区重绘降低纹理上传频率。

---

*本报告数据来自 2026-12-25 本机（M1-4b 覆盖补全完成全部代码/测试改动后）运行 `node scripts/m1/build-orig.mjs --pkg`、`node scripts/verify/{scan,money-test,orig-scene-run,harness-run,venue-run}.mjs` 的输出（`artifacts/m1/patch-report.json`、`artifacts/m0/scan-report.json`、`artifacts/m1/orig-scene-report.json`、`artifacts/m0/harness-report.json`、`artifacts/m1/venue-package-report.json`、`artifacts/m1/venue-pkg-ui-*.png`），以及用户 2026-12-25 19:55 关于「暂缓真机验证、继续推进」与随后「你继续工作吧」的指示。*

> **后续变更（2026-12-27，D11 音效·触感·设置）**：D11 已接通 15 音程序化音效、微信触感、设置随主存档持久化与全中文设置面板；`d11-audio-run` 30/30、`venue-run` 78/78、全量回归与 scan 15/15，主包 1,957,783 B（2 MB 目标余量 139,369 B）；当时预览码落盘北京时间 11:40:52（D11 历史口径；D12 最新为 12:31:05）（main 3,907,120 B / total 3,907,651 B / 分包 531 B，QR 46,552 B `598c185957b93adf`；D10 00:34 保留历史口径）；真机音频与触感统一后置，偏差与未做见报告。详见 docs/D11-音效触感与设置报告.md。

> **后续变更（2026-12-27，D12 M2 界面精修）**：D12 已完成主题 token 化（新增 ui-theme.js 2,918 B）、ui-layer 接入与 hex/rgba 归零、press/panelIn/focus/buyPulse/denyShake 五类动效、排版 QA 仪器、snapshot.theme/motion/qa 与商店行高 120；d12-ui-run 18/18、venue-run 80/80、全量回归与 scan 15/15，主包 1,967,894 B（2 MB 目标余量 129,258 B）；预览码最新落盘北京时间 12:31:05（main 3,920,389 B / total 3,920,920 B / 分包 531 B，QR 47,356 B sha256 前16 c41b8b9e77d0cdba；info 276 B a82293e9c42fef5f），D11 11:40:52 保留历史口径；真机后置，偏差与未做见报告。详见 docs/D12-M2界面精修报告.md。

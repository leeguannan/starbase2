# D4 回收场扩展 UI 切片报告（入口 / 面板 / 顶部非模态提示 / 发射入口暂停文案）

| 项 | 内容 |
|---|---|
| 日期 | 2026-12-26 傍晚 |
| 起因 | 用户指示「继续推进到 80%–90% 再统一测试、不要再频繁发二维码/让测试」——在 D4 核心切片（维修/暂停/解锁/切换/存档）之后，继续推进 **D4 UI 切片**：信息行「回收场」入口、回收场图鉴面板（维修进度环 + 站点列表 + 解锁/切换）、顶部非模态维修横幅与「维修完成」提示、发射入口维修暂停文案、375×667 自适应与坏档回退 |
| 结论 | **PASS（Chrome 包内 venue 沙箱 + 全量回归）**：① `ui-i18n.js` 增 `RECOVERY` 文案组（**15,021 B** `95a7361be803637f`）；② `ui-layer.js`（**148,245 B** `b4b9c65603ff0af4`）新增「回收场」入口（46×22，位于「观景台」左侧）、回收场面板、顶部非模态横幅（维修中常驻带进度条 / 维修完成 3 秒）、发射塔信息行暂停发射文案、收起态暂停文案、`recoveryModel/recBannerModel/recEntryModel/recStrip/pollRecovery`、`snapshot().ui.recovery/recoveryEntry/recoveryMsg/recBanner`、`stats.recoveryOps`；③ `venue.js` 升 **`d4-venue-2`**（**41,058 B** `6690a3aab17e2713`）传 `recovery`/`onRecovery`（`diag.ui.recoveryOps/lastRecovery`）；④ `venue-run.mjs` 升 **221,277 B** `0b605deaae375e09`，新增 **`d4.uiRecovery`**（11 步，13 个子条件全真）→ **64/64 PASS**（`artifacts/m1/venue-run-last.log` 64 PASS / 0 FAIL、`venue-package-report.json` 5,063,541 B，fatal null）；既有 hits 断言随新增入口整体 +1（未弱化）；⑤ 其余回归：`d4-recovery-run` 16/16、`numeric-baseline` 18/18、`d3-reliability-run` 18/18、`d2-atrium-run` 12/12、`d2-orbit-puzzle-run` 15/15、`platform-mock-run` 83/83、`orig-scene-run` 17/17、`scan` 15/15（主包 34 文件 **1,709,270 B = 1,669.2 KB**，2 MB 目标余量 378.8 KB，总包 1,669.7 KB）、`money-test` PASS、`harness-run` 6/6（单独跑）；⑥ 预览码 **17:24** 按最终包重生成（main **3,554,951 B** / total **3,555,482 B** / 分包 531 B，`artifacts/m1/devtools-preview-qr.png` 47,098 B；**不再主动发给用户，留待 80%–90% 统一验证**）；⑦ 11 张 D4 UI 截图已人工复查 |
| 改动文件 | `minigame/js/stage/ui-i18n.js` 15,021 B `95a7361be803637f` · `minigame/js/stage/ui-layer.js` 148,245 B `b4b9c65603ff0af4` · `minigame/js/stage/venue.js` 41,058 B `6690a3aab17e2713`（`d4-venue-2`） · `scripts/verify/venue-run.mjs` 221,277 B `0b605deaae375e09`（+`d4.uiRecovery`） · `docs/D4-回收场UI切片报告.md` **新增** · `docs/` 各文档本轮注记 |
| 未改 | `minigame/js/orig/bundle.js` 375,140 B `48b17035cef2cfb5`（仍 59 补丁）· `minigame/js/gameplay/recovery-site.js` 9,856 B `aa8b22f5b6fcb0d0` · `scripts/m1/build-orig.mjs` 31,241 B `5248c64621525bf8` · `platform/env.js`、`atrium.js`、`orbit-puzzle.js`、`launch-reliability.js`、`scripts/harness/index.html` |

> 口径：sha256 前 16 位十六进制；大小单位 B。`#` 口径：`scan.mjs` 主包 = `minigame/` 下除 `subpackages/` 外的文件；微信开发者工具 `preview` 的 main 为工具侧打包统计，两者口径不同。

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
| 结论 | **PASS**（Chrome 包内 venue 沙箱 `venue-run` 64/64 + 全量回归 + 11 张截图人工复查） |
| venue 版本 | `d4-venue-1` → **`d4-venue-2`**（`VENUE_VERSION`） |
| 专项测试 | `d4.uiRecovery` 已并入 `venue-run.mjs`（13 个子条件全真，report `d4ui.subs` 全 true）；`d4-recovery-run.mjs` 仍 **16/16 PASS**（模块与 bundle 逻辑未改） |
| 全量回归 | `venue-run` **64/64**、`numeric-baseline` 18/18、`d3-reliability-run` 18/18、`d2-atrium-run` 12/12、`d2-orbit-puzzle-run` 15/15、`platform-mock-run` 83/83、`orig-scene-run` 17/17、`scan` 15/15、`money-test` PASS、`harness-run` 6/6（单独跑） |
| 主包 | 34 文件 **1,709,270 B = 1,669.2 KB** / 4,096 KB（4 MB 余量 2,426.8 KB，2 MB 目标余量 378.8 KB）；分包 1 文件 472 B；总包 1,669.7 KB |
| 包体变化 | 相比 D4 核心切片（主包 1,684,500 B / bundle 375,140 B）：主包 **+24,770 B**（ui-layer +22,569 B、ui-i18n +1,777 B、venue +424 B）；bundle **0 B** |
| devtools 预览码 | **17:24** 按最终包重生成：AppID `wxd0a7f1598f38eeaf`，main **3,554,951 B** / total **3,555,482 B** / 分包 531 B；`artifacts/m1/devtools-preview-qr.png` 47,098 B；仅存档，不主动发送 |
| 未验证 | 真机（按用户要求后置到总进度 80%–90% 统一验证）、回收船/海面起伏/沙尘热浪的**场景美术**（留待 M2 视觉层）、云存档真实后端 / 真实广告位（后置） |

---

## 1. 范围与设计

方案 §4.4 的 **UI 切片**（沿用 D2-A / D2-B 的分片方式：核心服务先落，再补 UI）。本轮不改 `recovery-site.js` 任何逻辑与数值、不改 bundle 与存档格式，仅在 `ui-layer` / `ui-i18n` / `venue` 接 UI。

| 方案要求（§4.4） | 本切片落地 | 说明 |
|---|---|---|
| 顶部非模态提示「回收场维修中 00:08」 | **维修中常驻横幅**：`回收场维修中 · 剩余 N 秒 · 暂停发射`（警示琥珀色 + 底部进度条显示剩余比例），随剩余秒数每秒刷新；不可点、不阻塞其他操作 | 维修结束瞬间自动切换为 **3 秒** 绿色横幅「回收场维修完成，恢复发射」后消失；与 D3 失败提示条同时存在时下移 40px 错开；面板打开时不绘制（面板内有状态卡） |
| 手操发射入口禁用态文案 | ① 发射塔（`extra`）页签信息行在维修中替换失效率条：`回收场维修中 · 暂停发射（剩余 N 秒）` + 右侧「维修中」（琥珀色）；② 面板收起态信息行同样显示该暂停文案；③ 信息行「回收场」入口按钮在维修中变为 `维修Ns`（警示色） | 灰盒阶段没有独立的手操「发射」按钮（原版自动发射，底部「发射」为导航项）；禁用态统一以这三处文案表达 |
| 维修进度环 | 回收场面板顶部维修状态卡：左侧进度环（就绪=满环绿 +「就绪」；维修中=剩余比例琥珀弧 +「Ns」），右侧状态行 `维修中 · 剩余 N 秒 / 共 10 秒` 或 `回收场就绪 · 可正常发射` + 说明 | 进度环为纯推导（`remainingMs / repairMs`），不新增状态 |
| 回收场切换 / 图鉴面板 | 信息行新增「回收场」入口（46×22，位于「观景台」左侧，间隔 6）；面板含标题 + 现金 chip（`core/money.js`）+ 返回、维修状态卡、`回收场图鉴`（`已解锁 x / 2` + 2 站点行：图标 / 名称 / 描述 / 按钮） | 按钮四态：`使用中`（当前，不可点）、`切换`（已解锁，可点→`use`）、`解锁 <金额>`（现金足够，可点→`unlock`）、`现金不足`（可点但 `unlock` 返回 `insufficient` → 面板提示「现金不足，还差 $…」且不扣款） |
| 现金不足提示 / 操作反馈 | 面板底部 3 秒短消息：`已解锁：沙漠回收场` / `已切换到：沙漠回收场` / `现金不足，还差 $25.0K` / `操作未完成` | 金额统一 `core/money.js`；面板关闭或打开面板时清空旧消息 |
| 375×667 矮屏 | 入口四按钮仍不挤压文案区（375 宽入口 x=160 ≥ 140）；面板 359×468：状态卡 78 + 两行站点各 96 + 底注/消息不溢出 | 与 390×844 同一布局公式（行高 64–96 自适应） |
| 坏档回退 | `meta.recovery` 非法（未知站点 / unlocked 非数组 / repairUntil 负数）→ 服务回默认海上，面板显示 `使用中`/`现金不足` + `已解锁 1 / 2`，`ui.errors` 为空 | 归一化在 `recovery-site.js`（核心切片已实现），本轮补 venue UI 级断言 |

**本轮未做（见 §5 偏差）**：回收船 / 海面起伏 / 沙尘热浪的场景层绘制；解锁二次确认弹窗；回收场外观差异。

---

## 2. 界面结构

### 2.1 信息行入口（主面板）

```
[ 提示条 / 失效率条 / 收起态文案 ]  [回收场] [观景台] [星轨] [收起/展开]
```

| 元素 | 命中 kind | 尺寸 | 位置（390×844） | 说明 |
|---|---|---|---|---|
| 回收场（就绪） | `recoveryEntry` | 46×22 | x=175, y=558 | `i18n.RECOVERY.ENTRY`；打开/关闭回收场面板（与科研/星轨/观景台互斥，同属 `panel` 单例） |
| 回收场（维修中） | `recoveryEntry` | 46×22 | 同上 | `i18n.RECOVERY.ENTRY_BUSY(N)`（`维修Ns`），警示底色/描边/文字（`warnBg`/`tok`） |

> 与既有入口关系：`观景台 x=227`、`星轨 x=279`、`收起/展开 x=331`（间隔均 6）；既有位置不变，仅新增最左侧入口，信息行文案区 390 宽仍余 140+ px（375 宽余 130+ px）。

### 2.2 顶部非模态横幅

| 状态 | 文案 | 样式 | 出现/消失 |
|---|---|---|---|
| 维修中（常驻） | `回收场维修中 · 剩余 N 秒 · 暂停发射` | `warnBg` + 琥珀描边/左条/进度条（剩余比例），文字两行：文案 + 进度条 | `recovery.paused()` 为真即显示，每秒刷新；不占命中 |
| 维修完成（3 秒） | `回收场维修完成，恢复发射` | `btnOnBg` + 绿色描边/左条，末 0.3s 淡出 | 维修由真转假时 `pollRecovery()` 置 3 秒通知 |
| 与 D3 共存 | — | 下移 40px（`hudBottom + 46`） | 两者均为非模态，不互相遮挡 |

- 横幅位置：`y = hudBottom + 6`（390×844 为 109，高 34，位于场景视口顶部之上）；面板打开时 `recBanner = null`（面板内有状态卡）。
- 非模态证据：点横幅中心返回 `lastTap = { kind:'none', reason:'empty' }`，面板/暂停状态不变（`d4.uiRecovery` 已断言）。

### 2.3 回收场面板（`panel === 'recovery'`）

```
回收场                    [现金 $20.0K] [返回]
──────────────────────────────────────────────
┌ (环 就绪/8s)  回收场就绪 · 可正常发射 / 维修中 · 剩余 8 秒 / 共 10 秒 ┐
│                维修期间暂停发起新发射；不扣现金，离线/切后台继续计时。    │
└───────────────────────────────────────────────────────────────────┘
回收场图鉴                                        已解锁 2 / 2
┌ [船] 海上回收船                                 [ 使用中 / 切换 ] ┐
│      回收船随海水起伏，默认回收场                                    │
├ [沙] 沙漠回收场                                 [ 解锁 $30.0K / 现金不足 ] ┤
│      陆上回收平台，沙尘与热浪 · 解锁 $30.0K                            │
└───────────────────────────────────────────────────────────────────┘
维修期间暂停发起新发射 · 不扣现金 · 离线继续计时
                          [ 3 秒短消息胶囊 ]
```

- 命中：`panelClose`（返回，54×28）、`recSite`（站点按钮 96×32，仅当前站不占命中：`use`/`unlock` 行均占）、`nav`×5；面板打开时 `hits = 7`，底部导航不高亮，信息行入口/横幅/提示条均隐藏。
- 行高：`clamp(floor((limitY - rowsTop - gap)/n), 64, 96)`；390×844 行高 96（两行底部 479 ≤ 面板底 − 84），375×667 行高 96（两行底部 479 ≤ 495）。
- 站点图标 `drawSiteGlyph`：`sea` = 波浪 + 船体，`desert` = 沙丘 + 太阳；纯 canvas 路径绘制，不引入图片素材。

### 2.4 发射入口暂停文案（维修中）

| 位置 | 就绪 | 维修中（`paused`） |
|---|---|---|
| 发射塔页签信息行（`extra`） | 失效率条（`发射失效率 x% → y%` + 新手保护） | `回收场维修中 · 暂停发射（剩余 N 秒）`（左，琥珀）+ `维修中`（右，空间足够时绘制） |
| 收起态信息行 | `面板已收起 · 当前页签` | `回收场维修中 · 暂停发射（剩余 N 秒）` |
| 信息行回收场入口 | `回收场` | `维修Ns`（警示色） |
| 顶部横幅 | 无 | 常驻维修横幅（带进度条） |

---

## 3. `ui-layer.js` 实现要点

- 新增 `opts.recovery` / `opts.onRecovery`；状态 `recoveryEntryRect`、`recoveryMsg`（3 秒）、`recNotice`（`repair`/`done`，3 秒）、`recPausedSeen`（维修边沿），`stats.recoveryOps`。
- 模型函数：`recoverySnap()`、`recoveryModel()`（面板：标题/现金/维修/图鉴/行状态/消息/矩形）、`recEntryModel()`（入口文案）、`recBannerModel()`（常驻维修横幅或 3 秒通知）、`recStrip(base)`（发射塔信息行替换，返回 `{ left, right, protected:false, warn:true }`）、`pollRecovery()`（tick 中检测 paused 边沿置/清通知）。
- `openPanel(name)` 增加 `'recovery'`，关闭时清 `recoveryMsg`；`buildModel()`：
  - `panel` 优先级 `lab → orbit → atrium → recovery`；`anyPanel` 时隐藏 D3 失败提示条与回收场横幅；
  - `sheet.collapsedText` 在收起且维修中显示暂停文案；
  - `strip` 在 `extra` 页签且有面板时用 `recStrip(relStrip())`。
- 绘制：`drawRing()`（距环）、`drawSiteGlyph()`、`drawRecovery()`、`drawRecoveryMsg()`、`drawRecBanner()`；`drawInfoRow()` 增第 6 参 `recEntry`，在「观景台」左侧绘制回收场入口并续接 `contentR`；`draw()` 增 `recovery` 分支与横幅绘制（`drawRecBanner(model.recBanner, L, !!model.toast)`）。
- 重绘签名 `signature()` 增 `rec`（面板：站点/暂停/剩余秒/现金/消息/行状态）、`recBanner`（模式/文案/剩余 0.1s 粒度）、`recEntry`（标签）→ 维修中每秒至少重绘一次，横幅倒计时与「维修Ns」同步；`recBanner` 仅用 `remainingSec` 参与签名，避免 6Hz 无谓重绘。
- `tick()`：`pollRecovery()` 在 `pollReliability()` 之后；`recoveryMsg` / `recNotice` 计时递减并置 `dirty`。
- `handleTap()`：`recoveryEntry` 打开/关闭面板；`recSite` 按 `hit.op` 调 `recovery.use(id)` / `recovery.unlock(id)`，按结果写短消息（成功/`insufficient` 还差金额/`操作未完成`），成功后回调 `onRecovery(res)` 并推 `stats.recoveryOps`。
- `snapshot()`：增 `recovery`（面板模型）、`recoveryEntry`、`recoveryMsg`、`recBanner`、`stats.recoveryOps`。
- 金额：面板现金 chip、按钮「解锁 $30.0K」、提示「还差 $25.0K」全部经 `core/money.js`（`scan.mjs` 15/15：`money.singleFormatter`、无 `'$'` 字面量）。

### 3.1 `venue.js`（`d4-venue-2`）

- `uiLayer.create` 增 `recovery: recovery`、`onRecovery: (res) => { diag.ui.recoveryOps++; diag.ui.lastRecovery = { kind, ok, reason, id }; }`（落盘仍由 `recovery.onChange → recoveryDirty → persistSave('recovery')` 负责，与 UI 解耦）。
- 其余挂载（`OH.recMiss/recPaused/recovery`、`services.recovery` 快照）不变；`VENUE_VERSION` 升 `d4-venue-2`。

---

## 4. 验证

### 4.1 `venue-run.mjs` 新增 `d4.uiRecovery`（64/64 PASS）

Chrome 无头包内 venue 沙箱（390×844，DPR 2；`pinReliability(true)` 固定 D3 成功，避免随机失败干扰时序）。**13 个子条件**：`open / short / rich / unlock / use / close / repairOn / strip / repairPanel / done / vp375 / recover / shots`（`report.d4ui.subs` 全 `true`）。

| 步 | 操作 | 断言要点 |
|---|---|---|
| 0 | `writeSave` 将 `meta.recovery` 归零 → 重载 → `setCash(5000)` | 入口 `recoveryEntry` 46×22、`x=175`，与观景台/星轨/收起三按钮各间隔 6、同高；`x ≥ 150`；`recBanner === null`；`panel === null`；texts 含「回收场」 |
| 1 | 点「回收场」入口 | 面板打开：标题「回收场」、现金 chip `$6.00K`（= `money.formatMoney(model.cash)`）、`就绪`、`ringFrac === 1`、状态行「回收场就绪 · 可正常发射」、图鉴 `已解锁 1 / 2`、行 `sea|使用中|current`、`desert|现金不足|unlock(on=0,needCash∈[15000,30000))`、`hits === 7`、入口/横幅隐藏、五导航不高亮 |
| 2 | 点沙漠「现金不足」按钮 | `lastTap = {kind:'recUnlock', ok:false, reason:'insufficient', id:'desert', needCash}`；`msg === '现金不足，还差 ' + $··K`；现金未扣、`unlocked []`、`site 'sea'`；`recoveryOps` 末条 ok=false |
| 3 | `setCash(50000)` | 行变 `解锁 $30.0K`（on=true、canUnlock=true、needCash=0） |
| 4 | 点「解锁 $30.0K」 | `lastTap.kind === 'recUnlock'` ok=true cost=30000；`msg === '已解锁：沙漠回收场'`；图鉴 `已解锁 2 / 2`；沙漠行变 `切换`（on=true）；存档 `meta.recovery.unlocked === ['desert']`、`site 'sea'`、`repairUntil 0`、`S.cash ≥ 20000` |
| 5 | 点「切换」 | 沙漠行 `使用中`（active）、海上行 `切换`；`msg === '已切换到：沙漠回收场'`；服务 `site 'desert'`；存档 `site 'desert'`、`unlocked ['desert']` |
| 6 | 点返回 → `OH.recMiss(...{built:true,hit:false})` | 面板关闭、`recBanner === null`、入口仍 46×22；维修开始后 `services.recovery.paused === true`、入口变 `维修Ns`（texts 匹配 `/^维修\d+s$/`）、横幅 `mode 'repair'`/`persistent true`/文案 `/^回收场维修中 · 剩余 (9|10) 秒 · 暂停发射$/`/`frac ∈ (0,1]`、`rect y=109, 高 34`（在 HUD 与底部面板之间）；**点横幅中心**返回 `lastTap {kind:'none', reason:'empty'}`（非模态不阻塞、面板仍为 null） |
| 7 | 点发射塔页签 → 再点工厂 | `ui.tab 'extra'`、`strip = { left:'回收场维修中 · 暂停发射（剩余 8|9|10 秒）', right:'维修中', warn:true, protected:false }`、`stripTop != null`、横幅仍在；切回工厂后 `strip` 无 warn |
| 8 | 维修中打开回收场面板 → 等 1.2s | `paused true`、状态行 `/^维修中 · 剩余 (8|9|10) 秒 \/ 共 10 秒$/`、环 `Ns`（`ringText === remainingSec + 's'`）、`ringFrac ∈ (0,1]`、维修中沙漠仍 `使用中`/海上 `切换`、`hits === 7`、横幅/strip/入口均 null；1.2s 后 `remainingSec` 至少 −1、`ringFrac` 严格减小；**上一轮 3 秒消息已自动消失**（`msg === ''`） |
| 9 | 返回 → `setEnabled(false)` 防随机新维修 → 等维修自然结束（`remainingMs + 500ms`）→ 再等 3.3s | 结束时 `paused false`、横幅 `mode 'done'`、`persistent false`、文案「回收场维修完成，恢复发射」、`remain ∈ (0,3]`、入口恢复「回收场」、texts 无 `维修Ns`；3.3s 后 `recBanner === null`、入口仍在；随后 `setEnabled(true)` |
| 10 | 重载 375×667 → 打开面板 | 入口 x=160 ≥ 140、与观景台间隔 6；面板 359×468、两行各 96 且等高等宽、按钮落在行内、行底 ≤ 面板底 − 84；`已解锁 2 / 2`、`就绪` 满环 |
| 11 | 坏档写入 `meta.recovery = {v:1, site:'moon', unlocked:'oops', repairUntil:-5}` → 重载 → 开面板 | 服务回默认 `sea`、`paused false`、`unlocked []`；面板 `就绪`/`已解锁 1 / 2`、海 `使用中`、沙漠 `现金不足`；`ui.errors` / `errors` 为空 |
| — | 截图 | 11 张 `venue-d4-recovery-*.png` 全部 >20 KB：`ready / short / rich / unlocked / used / repair-banner / strip / repair-panel / done / vp375 / recover`（已人工查看：就绪/维修横幅/维修面板/发射塔暂停条/375 面板/完成横幅/已解锁/现金不足） |

**既有断言调整（未弱化）**：新增入口使非面板态 hits 整体 +1——`u0 14→15`、`uStackGate/Extra/Back 15→16`、`uSw1 13→14`、`uV375/414/768/390 14→15`、`uGate/uExtraT/uFood/uExtraPage/uB/uE375/uBack` 的 `+ 5 + 3 → + 5 + 4`、`uC/uC375 8→9`；D3 `baseHits()` 增 `+ (u.recoveryEntry ? 1 : 0)`（其 `baseHits+1`、`baseHits` 断言随之自动成立）；面板打开态（`lab 7`、`orbit 37`、`atrium 15`）与 `d4.uiRecovery` 面板态 `7` 不变。

### 4.2 全量回归

| 验证 | 结果 | 备注 |
|---|---|---|
| `venue-run.mjs` | **64/64 PASS**（`artifacts/m1/venue-run-last.log` 64 PASS / 0 FAIL，`RESULT: PASS`；`venue-package-report.json` checks 64 / pass 64 / fatal null） | 既有 63 项全过 + 新增 `d4.uiRecovery`；`d4ui.subs` 13 项全 true |
| `d4-recovery-run.mjs` | **16/16 PASS**（93 ms） | 模块/bundle 逻辑未改 |
| `numeric-baseline.mjs` | **18/18 PASS**（24.4 s） | bundle 零改动、零数值影响 |
| `d3-reliability-run.mjs` | **18/18 PASS** | D3 未受影响 |
| `d2-atrium-run.mjs` / `d2-orbit-puzzle-run.mjs` | **12/12** / **15/15** | — |
| `platform-mock-run.mjs` | **83/83 PASS** | — |
| `orig-scene-run.mjs` | **17/17 PASS** | — |
| `scan.mjs` | **15/15 PASS** | 主包 34 文件 **1,709,270 B = 1,669.2 KB**（4 MB 余量 2,426.8 KB；2 MB 目标余量 378.8 KB）；总包 1,709,742 B = 1,669.7 KB；分包 472 B |
| `money-test.mjs` | **PASS** | — |
| `harness-run.mjs` | **6/6 PASS**（单独跑；webgl2/webgl1/hostdom + 分包异常 fail/noentry/hang） | `scripts/harness/index.html` 未改动 |
| devtools `preview` | 成功（**17:24**） | main **3,554,951 B** / total **3,555,482 B** / 分包 531 B；QR 47,098 B（`artifacts/m1/devtools-preview-qr.png`，仅存档） |

---

## 5. 偏差与待决

1. **回收船 / 海面起伏 / 沙尘热浪的场景美术未做**：本轮只做 HUD/面板层（入口、面板、进度环、顶部横幅、发射入口暂停文案）。回收场外观与站位属原版场景层（`orig/bundle.js` Pixi 场景 + `venue.js` 相机/视口），留待 **M2 视觉层 / D4 视觉切片**；`recovery-site.js` 的站点 `desc` 已按「回收船随海水起伏」「沙尘与热浪」预留文案。
2. **手操发射入口禁用文案的落点**：灰盒阶段没有独立的手操「发射」按钮（原版自动发射，底部「发射」为导航项），因此以「发射塔信息行 / 顶部常驻横幅 / 信息行入口 `维修Ns` / 收起态文案」四处表达；若后续 M2 增独立发射按钮，可直接复用 `services.recovery.paused`。
3. **解锁无二次确认弹窗**：点「解锁 $30.0K」直接调用 `recovery.unlock`（现金不足不扣）；因首版仅 30,000 现金一处消费且按钮文案已含价格，暂不做确认弹窗（如 D0 评审要求可加）。
4. **面板列表精简为 2 站**：图鉴标题 + `已解锁 x / 2`；站点仅图标/名称/描述/按钮四元素，无「站点详情」二级页。
5. **顶部横幅文案不用 `00:08` 计时格式**：按项目金额/数字约定与中文可读性，用「剩余 N 秒」整秒（`Math.ceil`），与面板状态卡/入口 `维修Ns` 一致；若 D0 希望 `00:08` 可改 `i18n.RECOVERY` 一处。
6. **既有 hits 断言 +1 为新增入口所致**：已逐项核对并保留原断言语义（非面板态 +1、面板态不变），未删除或弱化任何旧断言。
7. **测试里的现金漂移窗口**：收入持续入账，UI 模型现金取自上帧绘制、服务快照实时计算，故模型/快照现金与 `needCash` 用区间断言（仍保证落在「现金不足」或「可解锁」分支）；`d4.uiRecovery` 在解锁/切换前以 `setCash` 显式定档（5,000 / 50,000），维修结束前 `setEnabled(false)` 仅为消除随机新维修对时序的干扰（不改变产品逻辑）。
8. **真机未验证**：按用户要求统一后置到整体进度 80%–90%；届时用最新预览码复核 `snapshot().ui.recovery / ui.recBanner / ui.recoveryEntry` 与存档 `meta.recovery`。**本轮不再向用户发二维码/请求测试。**

---

## 6. 产物与复现命令

- 新增：`docs/D4-回收场UI切片报告.md`、`artifacts/m1/venue-d4-recovery-*.png`（11 张，合计 1,594,992 B）。
- 修改：`minigame/js/stage/ui-i18n.js`（15,021 B `95a7361be803637f`）、`minigame/js/stage/ui-layer.js`（148,245 B `b4b9c65603ff0af4`）、`minigame/js/stage/venue.js`（41,058 B `6690a3aab17e2713`，`d4-venue-2`）、`scripts/verify/venue-run.mjs`（221,277 B `0b605deaae375e09`，+`d4.uiRecovery`，64 项）、`artifacts/m1/devtools-preview-qr.png` / `devtools-preview-info.json`（17:24）、`docs/` 各文档后续变更注记、`docs/星港轨道计划-复刻与差异化方案.md`（状态行 / §4.4 / §16 / 出处 / M0 引用 v1.10）、`docs/M0-技术验证报告.md`（v1.10 + 第十八阶段进展）。
- 复现：

```bash
node scripts/m1/build-orig.mjs --pkg                    # 未改：仍 59 补丁 / 375,140 B
node scripts/verify/d4-recovery-run.mjs                 # 16/16
node scripts/verify/venue-run.mjs                       # 64/64，约 4–5 分钟；勿与 harness-run 并行
node scripts/verify/numeric-baseline.mjs                # 18/18
node scripts/verify/d3-reliability-run.mjs              # 18/18
node scripts/verify/d2-atrium-run.mjs                   # 12/12
node scripts/verify/d2-orbit-puzzle-run.mjs             # 15/15
node scripts/verify/platform-mock-run.mjs               # 83/83
node scripts/verify/orig-scene-run.mjs                  # 17/17
node scripts/verify/scan.mjs                            # 15/15，主包 1,669.2 KB
node scripts/verify/money-test.mjs                      # PASS
node scripts/verify/harness-run.mjs                     # 6/6，单独运行
"/Applications/wechatwebdevtools.app/Contents/MacOS/cli" islogin --port 10273
"/Applications/wechatwebdevtools.app/Contents/MacOS/cli" preview --project "$PWD/minigame" --port 10273 \
  --qr-format image --qr-output "$PWD/artifacts/m1/devtools-preview-qr.png" \
  --info-output "$PWD/artifacts/m1/devtools-preview-info.json"
```

---

## 7. 下一步

1. **D4 视觉切片（可选，M2 一并）**：海上回收船 / 海水起伏 / 沙漠沙尘热浪的程序化场景元素与低端降级（不改数值）。
2. **M2 UI 组件层与新视觉皮肤**：替换灰盒配色/组件（页签、卡片、面板、按钮、提示条），主题 skeleton、动效与多视口适配。
3. **M3 页面重建 + 汉化**：商店/订单/星图等约 20 屏 + 40+ 弹窗、术语表与词表回填、逐屏对照。
4. 推进到整体进度 **80%–90%** 后，再**统一一次**请用户验证：真机扫码复核（胶囊避让 / 观景台 / 星轨 / 回收场 / 存档）、D0 数值评审（D3 / D2 / 观景台 / D4 参数）、真实广告位与云存档真实后端联调。

> **后续变更（2026-12-27，D11 音效·触感·设置）**：D11 已接通 15 音程序化音效、微信触感、设置随主存档持久化与全中文设置面板；`d11-audio-run` 30/30、`venue-run` 78/78、全量回归与 scan 15/15，主包 1,957,783 B（2 MB 目标余量 139,369 B）；当时预览码落盘北京时间 11:40:52（D11 历史口径；D12 最新为 12:31:05）（main 3,907,120 B / total 3,907,651 B / 分包 531 B，QR 46,552 B `598c185957b93adf`；D10 00:34 保留历史口径）；真机音频与触感统一后置，偏差与未做见报告。详见 docs/D11-音效触感与设置报告.md。

> **后续变更（2026-12-27，D12 M2 界面精修）**：D12 已完成主题 token 化（新增 ui-theme.js 2,918 B）、ui-layer 接入与 hex/rgba 归零、press/panelIn/focus/buyPulse/denyShake 五类动效、排版 QA 仪器、snapshot.theme/motion/qa 与商店行高 120；d12-ui-run 18/18、venue-run 80/80、全量回归与 scan 15/15，主包 1,967,894 B（2 MB 目标余量 129,258 B）；预览码最新落盘北京时间 12:31:05（main 3,920,389 B / total 3,920,920 B / 分包 531 B，QR 47,356 B sha256 前16 c41b8b9e77d0cdba；info 276 B a82293e9c42fef5f），D11 11:40:52 保留历史口径；真机后置，偏差与未做见报告。详见 docs/D12-M2界面精修报告.md。

---

> **D14 注记（2026-12-27）**：按 D14 任务书 A 项，「回收场」（含 10 秒维修暂停）已彻底退役并从 `minigame/` 移除（`minigame/js/gameplay/recovery-site.js` 删除，入口/面板/装配/bundle 补丁全清）；`launch-reliability.js` 的判定/维修费/保护/统计保留。本报告为历史记录，正文未改动。

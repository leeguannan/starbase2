# D7 原版研发（Research）UI 面板报告（5 页签 + 5 槽位 + 11 项研发行 + 宝石加速/视频减时 + 解锁确认）

| 项 | 内容 |
|---|---|
| 日期 | 2026-12-26 晚 |
| 起因 | 用户指示「请继续完成 D7 研发 UI 面板：实现页签、5 个槽位、11 项研发行、宝石加速与视频减时的按钮和确认，并补上对应回归与截图。」——在 D7 核心引擎之后，以原版 `screens/lab.js` 面板 UI 为口径，把底部导航「科研」由 D3 单科技（可靠性）升级为原版研发（Research）完整面板；**不做火箭研发页签（D8：`rocket` 页签 / `rocketItems`）**，不动引擎公式与数值（`research.js` / `bundle.js` 零改动） |
| 结论 | **PASS（Chrome 包内 venue 沙箱 + Node 侧 i18n 校验 + 全量回归）**：① `ui-i18n.js` 升 **31,705 B** `8f7133cec546cc8e`：新增并导出 `RESEARCH` 文案组（标题/返回/宝石/5 页签/11 项研发名与效果/槽位/详情/视频减时/宝石完成/计时/按钮/确认弹窗/消息/底注/`clock`/`dur`）；② `ui-layer.js` 升 **218,092 B** `9fd7f0d7fa705c7c`：科研面板 5 页签（通用/工厂/货舱/发射塔/可靠性；原版运行时注入的 `rocket` 页签在 UI 过滤，留待 D8）、5 槽位条（槽位 1 恒开，槽位 2–5 按序宝石 30/150/400/1000）、选中槽位详情卡（运行中：进度条/剩余时间/「减 30 分 · 剩 n/6」视频减时按钮/「完成 · N 宝石」宝石加速按钮；锁定：解锁按钮；空闲：提示）、11 项基础研发行（名称 / LV x / 50 · 当前→下一级效果 / 成本·时长或运行剩余 / 免费研发·研发 $ · 研发中·已满级·现金不足 按钮）；**宝石加速**双击确认（首击武装 4 秒窗口、0.18 秒防抖 `too-soon`、`finishOn` 置灰表示宝石不足、过期自动解除）；**视频减时**经 `research_ad`（每日 6 次，`platform/ads` Mock）`rewarded` 才 `adCut`、关闭不发奖不扣次；**解锁槽位**按序校验 + 全屏模态确认（取消/支付 N 宝石，弹窗期间 `hits` 仅 2）；可靠性页签复用 D3 内容（`toastTech` 直达）；③ `venue.js` 升 **`d7-venue-2`**（**49,276 B** `73038d51481a1e9d`）：接入 `research` / `onResearch`（`diag.ui.researchOps` / `lastResearch`）/ `researchAdInfo`（`ads.placementInfo('research_ad')`）/ `researchAd`（`ads.showRewarded('research_ad')`）；④ `venue-run.mjs` 升 **342,640 B** `a1a9c9771fa86e8e`：新增 `d7.uiResearch`（18 子项：setup/open/start/poor/arm/skip/spdStart/armExpire/adDismiss/adDone/tabs/unlockFirst/unlockConfirm/parallel/close/vp375/reload/shots）+ `d7.researchI18n`；D3 两处命中数随 5 页签 `7→12`；**70/70 PASS**，11 张 `artifacts/m1/venue-d7-research-*.png` 人工复查；⑤ `bundle.js`（375,323 B `dd4253d475a68bf4`，59 补丁）与 `scripts/m1/build-orig.mjs`（31,438 B `43678d4304f3ec8f`）**未改**；⑥ 全量回归：`d7-research-run` 18/18、`d4-recovery-run` 16/16、`numeric-baseline` 18/18、`d3-reliability-run` 18/18、`d2-atrium-run` 12/12、`d2-orbit-puzzle-run` 15/15、`platform-mock-run` 83/83、`orig-scene-run` 17/17、`scan` 15/15（主包 36 文件 **1,836,200 B = 1,793.2 KB**，2 MB 目标余量 260,952 B）、`money-test` PASS、`harness-run` 6/6（单独跑）；⑦ 预览码 **19:56** 按最终包重生成（main **3,721,632 B** / total **3,722,163 B** / 分包 531 B，`artifacts/m1/devtools-preview-qr.png` **47,386 B** `992108e31ea6d7b9`；**仅落盘，不发图不请求扫码**） |
| 改动文件 | `minigame/js/stage/ui-i18n.js` 31,705 B `8f7133cec546cc8e` · `minigame/js/stage/ui-layer.js` 218,092 B `9fd7f0d7fa705c7c` · `minigame/js/stage/venue.js` 49,276 B `73038d51481a1e9d`（`d7-venue-2`） · `scripts/verify/venue-run.mjs` 342,640 B `a1a9c9771fa86e8e` · `docs/D7-研发UI面板报告.md` **新增** · `docs/` 各文档本轮注记 |
| 未改 | `minigame/js/orig/bundle.js` 375,323 B `dd4253d475a68bf4`（59 补丁） · `scripts/m1/build-orig.mjs` 31,438 B `43678d4304f3ec8f` · `minigame/js/gameplay/research.js` 21,749 B `7204777981ac118e` · `scripts/verify/d7-research-run.mjs` 36,188 B `e52715d4fc8c16e8` · `minigame/js/platform/ads.js` / `config/ads-placements.js` / `config/wx-ads.js` · `platform/env.js` · `scripts/harness/index.html` |

> 口径：sha256 前 16 位十六进制；大小单位 B。`#` 口径：`scan.mjs` 主包 = `minigame/` 下除 `subpackages/` 外的文件；微信开发者工具 `preview` 的 main 为工具侧打包统计，两者口径不同。
> **后续变更（2026-12-26 深夜，D9 星图与迁站）**：新增 `minigame/js/gameplay/altitude.js`（原版航程里程碑纯逻辑：运行时 cO 45 项太阳系 + proxima 30 / alpha 29 子系统归一，meta.alt v3 坏档归一，readyKm/incomeX/submit/40 余 API，无 toFixed）；bundle 重建 63 补丁（cO.techMult/techPart 接 rocketTech 修 HUD 射程口径、Nu() 收入倍率 ×incomeX、wu() 保留归一 meta.alt、落地 submit(h)，导出 cO/moveUp 只导出不调用，numeric-baseline 仍 18/18 容差未改）；venue `d9-venue-1` 安装 OH.altitude/OCG.alt 与落盘/Tu；底部导航第 5 项「星图」由灰盒改为真实面板（概览 rec/n/45/+X%、45 项分页中文里程碑与宝石/下一目标还差 KM、月球/火星/通往比邻星标签、站点只读预告 CAROUSEL→BOARD-01 就绪徽标、无执行按钮）；`d9-altitude-run` 22/22、`venue-run` 74/74（含 d9.uiStarMap/d9.starI18n，旧 ui.greyboxNav 与 D8 altStub 改真实语义）、既有回归全 PASS、scan 15/15（主包 1,962,083 B）、预览码 23:24 仅落盘（main 3,813,871 B / total 3,814,402 B / 分包 531 B，QR 47,738 B `561e8fe68ebc1dd3`）。D8 两条缺口（OCG.alt 未赋值→仅麻雀可执飞；顶栏 HUD KM 恒 40 与科研头卡 550 口径不一致）已解决；高站 tier 2–5 迁站/场景 UI 未接、OCG.star 星系航行未接、真机验证后置，本报告原有结论保留为当时口径。详见 docs/D9-星图与迁站报告.md。
> **后续变更（2026-12-27，D10 场景覆盖层）**：新增 `minigame/js/platform/overlay.js`（虚拟节点宿主：原版 `#callouts` 场景标注 + `#fxl` 飘字，VNode 语义/HTML-lite/qsa/transform toWindow·toWorld/飘字生命周期与 8 条 vfl 上限/hitAt·dispatchHit/snapshot·signature）；bundle 65 补丁（preamble 补真实 `tj/ej/oj`、`ea()` 标注内容→`OH.ovHtml`、命中回调→`OH.ovHit` 透传并记 `_k/_u`、`OH.api` 导出 `hC`；`$b(` 残留 0，数值/公式/存档未改）；`orig-host.js` 默认启用 overlay（`OH.overlay/el/qsa/ovHtml/ovHit`，`opts.overlay===false` 回落占位）；venue `d10-venue-1`（`OH.ovHit→ui.sceneFocus`、5Hz `hC` 刷新槽位、`diag.overlayOps/lastOverlayHit/overlayEvents`、快照 `overlay`）；`ui-layer.js`+`ui-i18n.js` 在 Canvas UI 层按原版 CSS/dltUp 关键帧绘制全中文标注与飘字（场景之上、HUD/面板之下，飘字 30fps 节流），接通场景点按→页签切换/卡片聚焦（UI 命中优先、面板打开不穿透、不购买不落盘）；`d10-overlay-run` 19/19、`venue-run` 76/76（含 `d10.uiOverlay`/`d10.overlayI18n`）、既有回归全 PASS、`numeric-baseline` 18/18 容差未改、`scan` 15/15（主包 2,048,172 B，2 MB 目标余量 48,980 B）、`harness-run` 6/6 单独跑；预览码 00:34 仅落盘（main 3,875,339 B / total 3,875,870 B / 分包 531 B / QR 46,290 B `10e0bc926b977576`），23:24（D9；main 3,813,871 B / total 3,814,402 B / 分包 531 B，QR 47,738 B `561e8fe68ebc1dd3`）为历史口径。本轮不做音效/触感/设置（归 D11）、不做 `bnLead` 引线与 `.crewr`、不做场景滚动/捏合；高站 tier2–5 与 `OCG.star` 仍后置。详见 docs/D10-场景覆盖层报告.md。

---

## 0. 结论

| 项 | 结果 |
|---|---|
| 结论 | **PASS**（`venue-run` 70/70 + `d7-research-run` 18/18 + 全量回归；11 张新截图人工复查） |
| venue 版本 | `d7-venue-1` → **`d7-venue-2`**（`VENUE_VERSION`） |
| 数据来源 | 引擎只读：`gameplay/research.js` 的 `status()`（11 项 / 5 槽位 / 成本 / 时长 / 效果 / `skipGems` / `firstLocked` / `adCutSec` / `fresh`）与 `el.meta.gems`、`sim.state.cash`、`platform/ads.placementInfo('research_ad')`；UI 不含任何数值公式 |
| 面板结构 | 标题「科研」+ 宝石 chip + 「返回」+ 分隔线 + **5 页签行**（通用/工厂/货舱/发射塔/可靠性，`y=panelY+56 h=30`）→ 内容自 `panelY+94` 起：**5 槽位条**（h=46）→ **选中槽位详情卡**（h=72，与槽位条间距 6）→ **研发行**（rd 间距 6/8，`rowH=clamp(46,84)`，不越 `panelY+panelH-64`）→ 3 秒消息（`panelY+panelH-62`）→ 底注（`panelY+panelH-30`） |
| 11 项研发行 | 通用 3（发射定价 / 研发速度 / 内核融合）、工厂 2（量化压缩 / 工厂折扣）、货舱 3（货舱折扣 / 批处理调度 / 提示词缓存）、发射塔 3（散热升级 / 降压节能 / 发射塔折扣）；每行：名称、`LV x / 50`、`效果 当前% → 下一级%`（满级 `效果 +N%`）、`免费 · 时长` / `研发 $成本 · 时长` / `研发中 · 剩余 m:ss`、按钮（免费研发 / 研发 $X / 研发中 / 已满级 / 现金不足） |
| 宝石加速（双击确认） | 首击武装：`resSkipArm={slot,at,until}`，`RES_SKIP_ARM_SEC=4`；0.18 秒内再击 `too-soon` 不生效仍武装；武装中按钮「再点确认」；再击执行 `research.skip(slot)` 扣宝石立即完成；宝石不足：按钮常显「完成 · N 宝石」但置灰（`finishOn=false`，与 D3 解锁按钮同语义），点击提示 `宝石不足：需要 N 宝石，还差 M`；4 秒过期自动解除 |
| 视频减时（`research_ad`） | 详情卡左按钮「减 30 分 / 剩 n/6」（次数为 0 显示「今日已满」且不可点；不可知次数时不显示副标）；点击后 `researchBusy=true`，两按钮变「加载中…」并临时移出命中；`rewarded` 且同槽同 run 才 `research.adCut(slot)`（剩余 ≤ 1800 秒直接完成 `method:'ad'`）；`dismissed`/切后台中断（`closed`/`interrupted`）提示「广告未看完，未减免研发时间。」，其它失败/拒绝提示「广告暂时无法加载，请稍后再试。」，次数已满（`cap`）提示「今日视频减时次数已用完。」。以上情况均不发奖、不扣次数 |
| 解锁槽位 | 槽位 2–5 按序解锁（30/150/400/1000 宝石）：非首个锁槽提示「请先解锁槽位 N」；宝石不足提示差额；可解锁时点「解锁 · N 宝石」弹出**全屏遮罩确认框**（`w=min(pw-32,300) h=156`，标题「解锁槽位 N」/「再增加一条并行研发线，永久生效。消耗 N 宝石。」/「取消」/「支付 N 宝石」）；弹窗期间 `hits` 仅保留 `resConfirmCancel`/`resConfirmOk`，取消不扣、确认后 `research.unlockSlot` 扣宝石并选中新槽位 |
| 可靠性页签 | 复用 D3 面板内容（节点 / 失效率 / 说明 / 购买按钮 / 运行统计 / 底注），页签行与返回钮由 `drawResChrome` 绘制；`toastTech` 仍直接打开可靠性页签；D3 相关命中数随 5 页签更新（`7→12`、小屏 12） |
| 专项测试 | `scripts/verify/venue-run.mjs`：新增 `d7.uiResearch`（18 子项）+ `d7.researchI18n` → **70/70 PASS**（`artifacts/m1/venue-package-report.json` 6,229,051 B；`report.d7ui` 含完整调试字段） |
| 全量回归 | `d7-research-run` 18/18、`d4-recovery-run` 16/16、`numeric-baseline` 18/18、`d3-reliability-run` 18/18、`d2-atrium-run` 12/12、`d2-orbit-puzzle-run` 15/15、`platform-mock-run` 83/83、`orig-scene-run` 17/17、`scan` 15/15、`money-test` PASS、`harness-run` 6/6（单独跑；`eval.uboCounterObserved` 为已知「仅记录」项） |
| 主包 | 36 文件 **1,836,200 B = 1,793.2 KB** / 4,096 KB（4 MB 余量 2,358,104 B = 2,303.0 KB，2 MB 目标余量 260,952 B = 254.8 KB）；分包 1 文件 472 B；总包 1,836,672 B = 1,793.6 KB |
| 包体变化 | 相比 D7 核心（主包 1,786,928 B）：**+49,272 B**（ui-layer +41,624 B、ui-i18n +5,868 B、venue +1,780 B）；bundle 0 B、research.js 0 B |
| devtools 预览码 | **19:56** 按最终包重生成：AppID `wxd0a7f1598f38eeaf`，main **3,721,632 B** / total **3,722,163 B** / 分包 531 B；`artifacts/m1/devtools-preview-qr.png` 47,386 B `992108e31ea6d7b9`、`devtools-preview-info.json` 276 B；仅存档，不主动发送 |
| 未验证 | 真机（按用户要求后置到总进度 80%–90% 统一验证）；火箭研发页签（D8）；视频减时真实广告位（`config/wx-ads.js` 的 `AD_UNITS` 保持空串走 Mock）；云存档真实后端（后置） |

---

## 1. 范围与设计

D7 核心（`gameplay/research.js`）已提供完整语义与修正器落点，本切片只做**表现层与交互层**：把底部导航「科研」从 D3 单科技面板升级为原版 `screens/lab.js` 的研发面板结构，数据只读引擎 `status()`，操作全部经引擎 `start/skip/adCut/unlockSlot`，不重复实现任何公式。

| 原版面板语义（`screens/lab.js`） | 本切片落地 | 说明 |
|---|---|---|
| 页签：`GENERAL / FACTORY / CARGO / TOWER` + 运行时常量 `rocket` + `RESEARCH` 标题、槽位/卡片 | 统一 `panel='lab'`，`resTabIds()` 仅输出 `RES_TAB_ORDER = ['general','ingress','compute','thermal']`（按引擎 `tabs` 可用性过滤），`reliability` 可用时追加为第 5 页签；页签中文名来自 `i18n.RESEARCH.TAB_LABELS` | 原版运行时 `rocket/tech.js` 会向 `OC.META.research.tabs` 注入 `rocket`（引擎快照 `tabs` 为 5 项 `rocket,general,ingress,compute,thermal`）；本版本不展示未汉化的 `rocket` 页签（D8 火箭研发一并接入），避免出现 fallback「其他」页签 |
| 5 槽位（1 恒开，2–5 按序宝石解锁） | 顶部 5 个等宽槽位块（h=46）：显示「槽位 N」+ 副文本（运行中 `m:ss` / 空闲「空闲」/ 锁定「N 宝石」）；选中态青色描边；未解锁槽位也可点击选中查看解锁按钮 | 选中槽位自动规则：显式选择优先 → 否则首个运行中槽位 → 否则槽位 1；切换页签不清除选择 |
| 运行中槽位：名称 / 等级箭头 / 进度条 / 剩余时间 / 左「−30M」视频按钮 / 右「FINISH ◆ N」宝石按钮 | 选中槽位详情卡（h=72）：名称 + `LV 0 → 1`；进度条；`剩余 m:ss · p%`；左按钮「减 30 分」+ 副标「剩 n/6」；右按钮「完成 · N 宝石」/「再点确认」 | 与 D3 解锁按钮一致的置灰语义：宝石不足时仍显示宝石价但置灰（原版 `FINISH` 键同时带宝石价与 `.no` 置灰类），点击后提示差额；`finishTappable` 始终为 true（点击走提示而非静默） |
| 宝石加速：双击确认（`TAP AGAIN`），4 秒窗口、间隔 ≥0.18 秒 | `RES_SKIP_ARM_SEC=4` / `RES_SKIP_DEBOUNCE_SEC=0.18`；首击武装（`reason:'arm', armed:true`）；窗口内 0.18 秒内再击 `too-soon`（不解除武装）；≥0.18 秒再击执行 `research.skip(slot)`；4 秒到期 `tick`/模型刷新清除；切换页签/槽位/开始/解锁/确认均清除武装；成功后 `research.setMsg` 写 3 秒消息 | 武装状态 `snapshot().ui.researchSkipArm = {slot, until}`；武装按钮标签「再点确认」、描边高亮；宝石不足时 `skip()` 返回 `need-gems`，消息「宝石不足：需要 N 宝石，还差 M」，不扣宝石仍运行 |
| 视频减时：`research_ad`，每日 3→本项目 6 次（`config/ads-placements.js` `perDay: 6`） | 经 `venue.js` 注入的 `researchAdInfo()` 取 `{perDay, left}`（`ads.placementInfo('research_ad')` 的 `capLeft`）、`researchAd()` 调 `ads.showRewarded('research_ad')`；UI `requestResearchAd(slot)` 串行锁 `researchBusy` 防重入；完成回调校验「同槽同 run」后才 `research.adCut(slot)`，结果写 `stats.researchOps` + `onResearch`（`lastResearch`） | 剩余次数为 0 时按钮「今日已满」不可点；加载中两按钮显示「加载中…」且 `adTappable=false`/`finishOn` 保持、`adOn=false`；`dismissed`/`closed`/`interrupted` 不发奖不扣次并提示「广告未看完，未减免研发时间。」；其它失败/拒绝提示「广告暂时无法加载，请稍后再试。」；任务已变化（同槽同 run 校验失败）提示「研发状态已变化，本次未减免。」并记 `changed`；次数已满时按钮「今日已满」不可点、消息「今日视频减时次数已用完。」 |
| 研发行：名称 / LV x / max / 当前 → 下一级效果 / 成本·时长 / 按钮态（可买/不足/运行中/满级） | 每页签行由 `researchModel` 生成：`name/lvText/effectText/line3/btn/on/tappable/disabled/cost`；现金不足按钮「现金不足」置灰但可点（点击提示「现金不足：还差 $X」）；满级行无第三行与按钮；运行中行按钮「研发中」不可点、第三行「研发中 · 剩余 m:ss」；`line3` 金额统一走 `core/money.js`（`money.formatMoney`） | 首次（全槽空闲且全 0 级）成本 0 显示「免费研发」「免费 · 时长」；`status()` 已保证首次免费口径，UI 只读 |
| 解锁槽位：点击未解锁槽位 → 解锁按钮（原版为按键直接扣宝石） | 本项目采用**全屏模态确认**（`resConfirm={slot,gems}`）：首次解锁按钮点击只弹确认框不扣宝石；「取消」关闭且不扣；「支付 N 宝石」调 `research.unlockSlot(slot)`；非首个锁槽点击提示「请先解锁槽位 N」；宝石不足提示「宝石不足：解锁需要 N 宝石，还差 M」 | 模态期间 `hits` 被过滤为仅 `resConfirmCancel`/`resConfirmOk` 两个命中，遮罩 `COLORS.modalDim='rgba(3,7,11,0.72)'` 拦截底层输入（含底部导航）；确认框 `w=min(pw-32,300) h=156` |
| 顶部标题「RESEARCH」/ 返回 / 宝石数 / 底注 | `drawResChrome`：标题「科研」、宝石 chip（`宝石 N`）、「返回」、分隔线、5 页签行；底注「首次研发免费 · 看视频每次减 30 分钟（每日 0 点刷新）· 宝石可立即完成」；消息胶囊在底注上方显示 3 秒（`RES_MSG_SEC=3`） | 面板几何沿用底部面板等高布局（`py=111`、`px=8`、`ph` 随视口）；375×667 下 `rect={x:8,y:111,w:359,h:468}`、行高 55、无省略号/英文开头/越界 |
| 可靠性科技（D3）在科研面板内的入口 | 页签行第 5 项「可靠性」+ 原有 D3 内容（`drawLab` 改为 `drawResChrome` 后接 D3 节点卡）；`toastTech` 打开面板时 `labTab='reliability'`；面板关闭清空 `labTab` 等状态 | `model.research` 在可靠性页签为 null（避免两套模型同时存在），`model.lab` 始终带 `title/tab/tabs/gemsText/gemsLabel/gemsRect/backRect`；导航「科研」在 `reliability || researchAvailable()` 时可用 |

**不做**：火箭研发页签与 `rocketItems`（D8）；`siteItemsTycoon` 与 `prestige`；真实广告位（保持 Mock）；云存档后端；音效与动效精修（M2）。

---

## 2. 实现要点

### 2.1 `minigame/js/stage/ui-i18n.js`（31,705 B `8f7133cec546cc8e`）

- 在 `REL` 之后新增并导出 `RESEARCH` 文案组（全部中文；不含 `¥￥元万亿` 与 `$` 字面量，金额由调用方用 `money.formatMoney` 拼入）：
  - 框架：`TITLE('科研')`、`BACK_BTN('返回')`、`GEMS_LABEL('宝石')`、`TAB_LABELS`（general 通用 / ingress 工厂 / compute 货舱 / thermal 发射塔 / reliability 可靠性）、`FOOT_NOTE(min)`、`clock(sec)`（`m:ss`，向上取整，`61:01`）、`dur(sec)`（`45 秒` / `2 分钟` / `1 分 15 秒` / `0 秒`）。
  - 11 项研发：`ITEM_NAMES`（发射定价 / 研发速度 / 内核融合 / 量化压缩 / 货舱折扣 / 散热升级 / 降压节能 / 发射塔折扣 / 批处理调度 / 提示词缓存 / 工厂折扣）、`ITEM_STATS`（发射收益 / 研发耗时 / 全站速度 / 建造与传送带速度 / 货舱升级成本 / 轨道与倒计时速度 / 回收价值 / 发射塔与着陆场成本 / 货舱产能 / 收益倍率 / 工厂升级成本）；`itemName(id, en)` 未知回退「研发项目」、`itemStat(id, en)` 回退「效果」。
  - 槽位与详情：`SLOT_N(n)`、`SLOT_EMPTY('空闲')`、`SLOT_LOCK_GEMS(n)`（`'30 宝石'`）、`DETAIL_EMPTY_TITLE(n)`、`DETAIL_EMPTY_HINT`、`DETAIL_LOCK_TITLE(n)`、`DETAIL_LOCK_HINT`、`DETAIL_AD(min)`（`'减 30 分'`）、`DETAIL_AD_SUB(left, perDay)`（`perDay>0 ? '剩 5/6' : '剩 3 次'`）、`DETAIL_AD_FULL('今日已满')`、`DETAIL_AD_BUSY('加载中…')`、`DETAIL_FINISH(gems)`（`'完成 · 2 宝石'`）、`DETAIL_FINISH_ARMED('再点确认')`、`DETAIL_FINISH_SHORT('宝石不足'，保留键)`、`DETAIL_TIMER(clock, pct)`（`'剩余 1:15 · 37%'`）。
  - 行文本与按钮：`LV(lv, max)`（`'LV 0 / 50'`）、`LV_ARROW(from, to)`（`'LV 2 → 3'`）、`EFFECT(stat, cur, next)`（`'发射收益 0% → +2%'`）、`EFFECT_MAX(stat, cur)`（`'发射收益 +100%'`）、`COST_LINE(costText, durText)`（`'研发 $8 · 1 分 45 秒'`）、`COST_FREE_LINE(durText)`（`'免费 · 1 分 15 秒'`）、`LINE_RUNNING(clock)`（`'研发中 · 剩余 0:42'`）、`BTN_FREE('免费研发')`、`BTN_RESEARCH(costText)`、`BTN_POOR('现金不足')`、`BTN_RUNNING('研发中')`、`BTN_MAXED('已满级')`。
  - 解锁与确认：`UNLOCK_BTN(gems)`（`'解锁 · 30 宝石'`）、`UNLOCK_FIRST(num)`（`'先解锁槽位 2'`）、`CONFIRM_TITLE(num)`（`'解锁槽位 2'`）、`CONFIRM_TEXT(gems)`（`'再增加一条并行研发线，永久生效。消耗 30 宝石。'`）、`CONFIRM_OK(gems)`（`'支付 30 宝石'`）、`CONFIRM_CANCEL('取消')`。
  - 消息：`MSG_START(name, lv)`、`MSG_DONE(name, lv, gems)`、`MSG_DONE_FREE(name)`、`MSG_SKIP_ARM(gems)`（`'再点一次确认，消耗 2 宝石立即完成'`）、`MSG_GEMS_SHORT(need, short)`、`MSG_AD_DONE(name, lv)`、`MSG_AD_CUT(min)`、`MSG_AD_CAP`、`MSG_AD_SKIP`、`MSG_AD_FAIL`、`MSG_AD_CHANGED`、`MSG_LOCKED`、`MSG_RUNNING`、`MSG_MAXED`、`MSG_POOR(shortText)`、`MSG_UNLOCK_FIRST(num)`、`MSG_UNLOCKED(num)`、`MSG_UNLOCK_NEED(need, short)`、`MSG_FAIL('操作未完成')`。

### 2.2 `minigame/js/stage/ui-layer.js`（218,092 B `9fd7f0d7fa705c7c`）

- 状态：`labTab='general'`、`resSelSlot=null`、`resSkipArm=null`（`{slot,at,until}`）、`resConfirm=null`（`{slot,gems}`）、`researchBusy=false`、`researchMsg=null`（`{text,remain}`）；`stats.researchOps`（最近 40 条）。
- opts 新增：`research`（引擎服务）、`onResearch`（诊断回调）、`researchAd`（`() => ads.showRewarded('research_ad')`）、`researchAdInfo`（`() => ({perDay, left})`）。
- 辅助：`researchAvailable/researchSnap/researchSetMsg/pctText/resTabIds/resTabIdsWithRel/resEffectiveTab/resTabsModel/resItemName/resPushOp/requestResearchAd/researchModel`。
- 模型 `researchModel(snap, activeId, cash, gems)`：
  - `slots[5]`（`open/locked/selected/state(locked|running|idle)/remainingSec/durationSec/progress/runId/runName/from/to/level/unlockGems/skipGems/subText/rect`）；
  - `detail`：`running`（`name/from/to/lvText/timerText/remainingSec/progress/adLabel/adSub/adOn/adTappable/adBusy/finishLabel/finishGems/finishOn/finishArmed/finishTappable/adRect/finishRect`）、`locked`（`title/hint/unlockGems/unlockLabel/unlockOn/unlockFirst/unlockRect`）、`idle`（`title/hint`）；
  - `rows`（仅当前页签；`id/name/stat/level/maxLevel/lvText/maxed/running/effectText/cost/costText/durSec/durText/line3/btn/on/tappable/disabled/affordable/rect/btnRect`）；
  - `confirm`（`slot/num/gems/title/text/okLabel/cancelLabel/boxRect/okRect/cancelRect`）、`msg/hasMsg/armed/footNote/rect/backRect/gemsRect`。
  - `finishLabel`：武装 → `再点确认`；否则恒为 `完成 · N 宝石`；`finishOn = canPay || isArmed`（置灰仅影响配色，不隐藏价签、不移除命中）。
- 绘制：
  - `drawResChrome(model)`：标题、宝石 chip、返回（`panelClose` 命中）、分隔线、页签行（`resTab` 命中，每页签等分宽度、高 30、y=`py+56`）。
  - `drawResearch(m)`：槽位条（`resSlot` ×5）、详情卡（运行中 `resAdCut`/`resFinish` 两按钮、锁定 `resUnlock`、空闲无按钮）、研发行（`resStart` 命中仅当 `tappable`）、底注、消息胶囊；所有文案 `fitSize` 自适应宽度。
  - `drawResearchConfirm(m)`：全屏遮罩 `modalDim` + 居中卡片（标题/说明/取消/支付两按钮命中 `resConfirmCancel`/`resConfirmOk`）；`draw()` 在底部导航命中之后绘制弹窗，并把本次 `hits` 过滤为仅这两个模态命中。
  - `drawLab` 改为 `drawResChrome` + 从 `py+94` 起绘制可靠性内容（复用原 D3 节点卡/统计/底注/`relBuy` 命中）。
- 交互（`handleTap` 新增分支，按命中顺序）：
  - `resTab`：切页签（写 `labTab`）、清弹窗/武装；返回 `{kind:'resTab', ok, id}`。
  - `resSlot`：选中槽位、清弹窗/武装；返回 `{kind:'resSlot', ok, slot}`。
  - `resStart`：`research.start(id)`；成功自动选中 `r.slot`、写消息 `已开始研发：X（LV n）`；失败按 `need-cash/locked-slot/running/maxed` 写对应消息；返回 `{kind:'resStart', ok, reason, id, cost, level, slot}`。
  - `resFinish`：未武装 → 设 `resSkipArm={slot, at:now, until:now+4}`，消息「再点一次确认，消耗 N 宝石立即完成」，返回 `{ok:true, reason:'arm', armed:true, gems:N}`；0.18 秒内 → `{ok:false, reason:'too-soon', armed:true}`；否则清武装并 `research.skip(slot)`：成功按 `free` 写「X 完成（免费）」或「X 完成，LV n（宝石 -N）」，`need-gems` 写「宝石不足：需要 N 宝石，还差 M」，返回 `{ok, reason, armed:false, gems, method, level}`。
  - `resAdCut`：`requestResearchAd(slot)`，立即返回 `{kind:'resAdCut', ok:true, pending:true, slot}`；异步结算后（`onResearch` 通过 `stats.researchOps` 追加终态 `{kind:'resAdCut', ok, reason, slot, placement, rewarded, completed, secCut, method, gems, level}`）。
  - `resUnlock`：按序与宝石校验，通过则 `resConfirm={slot,gems}` 返回 `{ok:true, stage:'confirm', slot, gems}`；否则写消息并返回 `{ok:false, reason:'first-locked'|'need-gems'|..., slot, gems:null}`。
  - `resConfirmCancel` / `resConfirmOk`：关闭弹窗 / 执行 `research.unlockSlot(slot)`（成功写「已解锁槽位 N，并行研发线 +1」并选中新槽位；失败写对应消息）。
  - 所有 `res*` 结果同步写入 `stats.lastTap`、`stats.researchOps`（`resTab`/`resSlot` 只入队不触发 `onResearch`，与 `lastTap` 一致）。
- `openPanel('lab')` 条件改为 `reliability || researchAvailable()`；关闭面板清空 `labTab` 相关选中/武装/弹窗/消息；`toastTech` 时 `labTab='reliability'`；`tick` 递减 `researchMsg.remain` 并清除过期 `resSkipArm`（标记 `dirty` 重绘）。
- `snapshot()` 新增：`ui.research`（仅研究页签非空）、`ui.researchBusy`、`ui.researchMsg`、`ui.researchSkipArm`、`ui.lab`（含 `title/tab/tabs/gemsText/gemsLabel/gemsRect/backRect`，面板 `lab` 时始终非空）、`ui.stats.researchOps`。
- `signature` 包含 `lab.tab/tabs/gems` 与 `research` 段（detail 双按钮文案、弹窗、消息、武装等），避免无变化重绘。

### 2.3 `minigame/js/stage/venue.js`（49,276 B `73038d51481a1e9d`，`VENUE_VERSION='d7-venue-2'`）

- `uiLayer.create` 新增：
  - `research: research`；
  - `onResearch(op)`：写 `diag.ui.researchOps`（最近 40 条）与 `diag.ui.lastResearch`（`kind/ok/reason/id/slot/placement/rewarded/completed/secCut/method/gems/level`）；
  - `researchAdInfo()`：`adsSvc.placementInfo('research_ad')` → `{perDay, left}`（`left` 非有限数时为 `-1`，UI 视为未知不显示次数）；
  - `researchAd(placement)`：`adsSvc.showRewarded(placement || 'research_ad')`。
- 引擎 `research` 与 `d7-venue-1` 相同（`OH.research`、`snapshot().services.research`、帧循环 `research.tick()`、`researchDirty → persistSave('research')`）；**本轮未改 `research.js`、`bundle.js`、`build-orig.mjs`、`ads.js`、`ads-placements.js`、`wx-ads.js`**。

### 2.4 `scripts/verify/venue-run.mjs`（342,640 B `a1a9c9771fa86e8e`）

- D3 两处命中数随 5 页签更新：`toastOpensLabPanel` 与 `labPanelSmallViewport` 的 `hits === 12`（1 返回 + 5 页签 + 1 购买 + 5 导航）；未弱化任何既有断言。
- 新增 D7 UI 块（紧接 D6 之后）：
  - helper：`tapD7(rect)` 点击并同步读取 `snapshot().ui.stats.lastTap`（与其它段读取 lastTap 的方式一致）；`shotOk7`；`rowsIn7/tabsIn7` 几何校验；`asciiD7/badStart7` 文案校验。
  - 步骤：0 清档（`gems=0, mods={}, delete flags.lab`）→ 重载 → 广告 Mock `completed`、清每日计数、现金 1000；1 打开科研（5 页签/5 槽位/空闲详情/3 行免费研发，`hits=19`）；2 启动首次免费研发（`cost 0 → slot 0`）；**2b 宝石不足**（0 宝石双击完成 → `need-gems` 差额提示、按钮置灰但常显「完成 · 2 宝石」、仍运行 `hits=20`）；3 宝石加速双击（设宝石 10；同步两击 → `arm` + `too-soon`；140ms 后状态武装；再点确认 → 扣 2 宝石完成 LV1、修正器 `tokenValueMult=1.02`、存档 `flags.lab.levels.tokenPricing=1`）；4 4 秒武装过期（开始研发速度 → 武装 → 等 4.35 秒 → 武装清除仍运行、宝石不变、按钮回「完成 · 2 宝石」）；5 视频减时（`dismissed`：加载中态 + 不发奖不扣次 + 消息；`completed`：直接完成 LV1、`researchTimeMult=0.99`、次数 1/6、成本/时长 166 秒）；6 页签切换（工厂 2 行 / 货舱 3 行 / 发射塔 3 行，并集 11 项全中文；可靠性页签 `research=null` + D3 内容 + `hits=12`；回通用）；7 解锁槽位（设宝石 200；槽位 3 →「先解锁槽位 2」`first-locked` 不扣、`gems=null`、`unlockGems=150`；槽位 2 → 确认弹窗 `hits=2` → 取消不扣 `hits=20` → 再开 → 支付 30 → 解锁成功 `hits=19`、宝石 170、`flags.lab.slots[1].open=true`）；8 并行两条（tokenPricing 槽 1 / kernelFusion 槽 2，`runningSlots=2`、`adSub='剩 5/6'`、切回槽位 1）；9 关闭（`panel/research/lab` 全 null、`researchOps.length>=8`）与重开（仍通用页签 + 并行两槽）；10 375×667（面板 `y=111..579`、行高 55、无省略号/英文/越界）；11 重载持久（`flags.lab`、`meta.mods`、宝石 170、并行任务与修正器全部恢复，`hits=19`）。
  - 截图（11 张，均 > 20KB，人工逐张查看）：`venue-d7-research-{open,running,skiparm,done,ad,reliability,confirm,unlocked,parallel,vp375,reloaded}.png`。
  - `d7.researchI18n`（Node 侧）：`RESEARCH` 63 个键齐全、5 页签/11 项名称与效果全中文、未知 id 回退、样例输出逐条断言、无 `¥￥元万亿` 与空串。
- 失败与修正记录（本轮共跑 3 次 `venue-run`，最终 70/70）：
  1. 首轮 `d3.toastOpensLabPanel` / `d3.labPanelSmallViewport` / `d7.uiResearch` FAIL：根因是 `resTabIds` 把引擎 `tabs` 中未知的 `rocket` 追加成第 6 个页签并回退为「其他」→ 改为只输出 4 个基础页签（+可靠性），`hits` 回到 19/20/18/12。
  2. 首轮 `d7.uiResearch` 另含三处测试侧问题：`tapD7` 只返回 `venue.tap` 的布尔值（应读取 `stats.lastTap`）；`finishLabel` 原在宝石不足时改显示「宝石不足」与测试期望/原版「FINISH + 宝石价」语义不符 → UI 改为恒显「完成 · N 宝石」+ `finishOn` 置灰，测试补上 `need-gems` 交互路径；`dblTap` 直接用 `evalVal` 返回值对象丢失字段 → 改为读取同步写入的 `stats.researchOps` 末两条。
  3. 第二轮 `d7.uiResearch` 仅剩 `unlockFirst`：`dSel3.unlockGems === 400` 写错（槽位 3 为 `slotGems[2] = 150`，400 是槽位 4）；同时 setup 断言 `sv0.tabs.length === 4` 应为运行时含 `rocket` 的 5 项（UI 过滤为 4 页签）→ 修正后 70/70 PASS。

---

## 3. 验证记录

| 命令 | 结果 | 备注 |
|---|---|---|
| `node --check`（ui-i18n / ui-layer / venue / venue-run） | PASS | 语法 |
| `node scripts/verify/venue-run.mjs` | **70/70 PASS** | `artifacts/m1/venue-package-report.json` 6,229,051 B（`checks 70, pass true`）；`artifacts/m1/venue-run-last.log` 1,635 B |
| `node scripts/verify/d7-research-run.mjs` | **18/18 PASS** | `artifacts/d7/d7-research-report.json` 16,897 B；引擎未改动 |
| `node scripts/verify/d4-recovery-run.mjs` | 16/16 PASS | |
| `node scripts/verify/numeric-baseline.mjs` | 18/18 PASS | bundle 零数值影响 |
| `node scripts/verify/d3-reliability-run.mjs` | 18/18 PASS | |
| `node scripts/verify/d2-atrium-run.mjs` | 12/12 PASS | |
| `node scripts/verify/d2-orbit-puzzle-run.mjs` | 15/15 PASS | |
| `node scripts/verify/platform-mock-run.mjs` | 83/83 PASS | `research_ad` 仍 Mock，零改动 |
| `node scripts/verify/orig-scene-run.mjs` | 17/17 PASS | |
| `node scripts/verify/scan.mjs` | 15/15 PASS | 主包 36 文件 **1,836,200 B = 1,793.2 KB**，4 MB 余量 2,358,104 B，2 MB 目标余量 260,952 B = 254.8 KB；总包 1,836,672 B；分包 1 文件 472 B |
| `node scripts/verify/money-test.mjs` | PASS | |
| `node scripts/verify/harness-run.mjs` | 6/6 PASS（单独跑） | `pass:true`；`eval.uboCounterObserved` 为已知「仅记录」项 |
| devtools CLI `preview` | 成功 | **19:56**：main 3,721,632 B / total 3,722,163 B / 分包 531 B；QR `artifacts/m1/devtools-preview-qr.png` 47,386 B `992108e31ea6d7b9`（仅落盘） |

截图产物（`artifacts/m1/`，均人工查看）：

| 文件 | 大小 | 内容 |
|---|---|---|
| `venue-d7-research-open.png` | 149,450 B | 打开「科研」：5 页签、5 槽位、空闲详情、3 行免费研发、底注 |
| `venue-d7-research-running.png` | 162,837 B | 首次免费研发开始：槽位 1 计时/进度、详情双按钮（宝石不足置灰）、行「研发中」、消息 |
| `venue-d7-research-skiparm.png` | 165,607 B | 宝石加速武装：按钮「再点确认」、消息「再点一次确认，消耗 2 宝石立即完成」、宝石 10 |
| `venue-d7-research-done.png` | 161,114 B | 扣 2 宝石完成 LV1：宝石 8、行 LV1/成本 8、下一级效果、完成消息 |
| `venue-d7-research-ad.png` | 160,313 B | 视频减时完成 LV1：研发速度 LV1、成本 15、次数剩 5/6、修正器已生效 |
| `venue-d7-research-reliability.png` | 162,561 B | 可靠性页签：5 页签高亮第 5 项 + D3 节点/统计/说明/购买钮 |
| `venue-d7-research-confirm.png` | 133,518 B | 解锁槽位确认弹窗：遮罩 + 「解锁槽位 2 / 消耗 30 宝石 / 取消 / 支付 30 宝石」 |
| `venue-d7-research-unlocked.png` | 162,591 B | 解锁成功：槽位 2 空闲、宝石 170、槽位 3 起 150/400/1000、消息 |
| `venue-d7-research-parallel.png` | 162,819 B | 两条并行：槽位 1/2 计时、槽位 2 详情（发射定价与内核融合）、行高自适应 |
| `venue-d7-research-vp375.png` | 144,723 B | 375×667：页面完整、行高 55、无省略号/英文 |
| `venue-d7-research-reloaded.png` | 155,051 B | 重载后：并行两槽/等级/宝石 170/修正器保留 |

---

## 4. 偏差与待决

1. **`rocket` 页签未展示（D8）**：引擎快照 `tabs` 为 5 项（原版 `rocket/tech.js` 注入 `rocket`），D7 UI 只显示已汉化的 4 个基础页签 + 可靠性；`resTabsModel` 的「其他」回退名仅作兜底。D8 接入火箭研发时补 `TAB_LABELS.rocket` 与 `rocketItems` 渲染分支。
2. **解锁槽位采用模态确认**：原版是槽位上的宝石键直接解锁（带按序与宝石不足置灰）；本项目按「宝石加速与视频减时的按钮和确认」一并给解锁加了全屏确认弹窗，避免误触扣宝石。确认框文案中「再增加一条并行研发线，永久生效」为新增系统文案（原版仅 `UNLOCK +1 PARALLEL`）。
3. **宝石不足时的完成按钮**：为对齐原版「FINISH 键 + 宝石价 + `.no` 置灰」并保留价签，按钮恒显「完成 · N 宝石」，`finishOn=false` 仅置灰；点击后不直接完成而是武装 → 再点提示差额（引擎拒绝 `need-gems`，不扣宝石）。`DETAIL_FINISH_SHORT` 文案键保留在 `RESEARCH` 供后续精简显示用。
4. **视频减时次数显示**：「剩 n/6」依赖 `platform/ads.placementInfo('research_ad')` 的 `capLeft`；若广告层未提供有限值，UI 退化为不显示次数副标（仍可用按钮主文案）。真实广告位为空串，当前走 Mock（`MOCK = {outcome:'completed', rewardDelayMs:600}`）。
5. **每日 6 次 vs 原版 3 次**：沿用 D6/`config/ads-placements.js` 的 `research_ad perDay: 6`（本项目口径），底注文案「每日 0 点刷新」与 D3/D6 一致。
6. **UI 为原创差异化样式**：扁平卡片 + 细描边 + 青色高亮，沿用现有 `COLORS` 主题，不复刻原版 DOM 键盘帽（keycap）外观；面板几何/信息层级与交互口径对齐原版。
7. **数值未评审**：研发成本/时长/宝石价/减时分钟/每日次数均为原版或其他已落系统直译，待 D0 数值评审统一确认。
8. **真机未验证**：按「80%–90% 统一验证」后置；本轮仅在本地 Chrome 沙箱 + Node 验证，无真机触摸/字体/性能数据。

---

## 5. 产物与复现命令

产物：

- `artifacts/m1/venue-package-report.json`（6,229,051 B，checks 70 / pass true；`d7ui.subs` 18 项全 true）
- `artifacts/m1/venue-run-last.log`（1,635 B，70 PASS / 0 FAIL）
- 11 张 `artifacts/m1/venue-d7-research-*.png`（133,518–165,607 B）
- `artifacts/d7/d7-research-report.json`（16,897 B，checks 18 / pass 18）
- `artifacts/m1/devtools-preview-qr.png` 47,386 B（`992108e31ea6d7b9`，仅存档）· `artifacts/m1/devtools-preview-info.json` 276 B
- `artifacts/m0/scan-report.json`（`mainBytes 1,836,200 / totalBytes 1,836,672`）· `artifacts/m0/harness-report.json`

复现：

```bash
node --check minigame/js/stage/ui-i18n.js && node --check minigame/js/stage/ui-layer.js && \
  node --check minigame/js/stage/venue.js && node --check scripts/verify/venue-run.mjs
node scripts/verify/venue-run.mjs                            # 70/70，约 5–6 分钟；勿与 harness-run 并行
node scripts/verify/d7-research-run.mjs                      # 18/18
node scripts/verify/d4-recovery-run.mjs                      # 16/16
node scripts/verify/numeric-baseline.mjs                     # 18/18
node scripts/verify/d3-reliability-run.mjs                   # 18/18
node scripts/verify/d2-atrium-run.mjs                        # 12/12
node scripts/verify/d2-orbit-puzzle-run.mjs                  # 15/15
node scripts/verify/platform-mock-run.mjs                    # 83/83
node scripts/verify/orig-scene-run.mjs                       # 17/17
node scripts/verify/scan.mjs                                 # 15/15，主包 1,793.2 KB
node scripts/verify/money-test.mjs                           # PASS
node scripts/verify/harness-run.mjs                          # 6/6（单独跑）
# 预览码（仅落盘，不发图）：
CLI="/Applications/wechatwebdevtools.app/Contents/MacOS/cli"
"$CLI" preview --project "$PWD/minigame" --port 10273 --qr-format image \
  --qr-output "$PWD/artifacts/m1/devtools-preview-qr.png" --info-output "$PWD/artifacts/m1/devtools-preview-info.json"
```

---

## 6. 下一步

按「继续推进到 80%–90% 再统一验证」的队列，后续切片：

1. **D8 火箭研发**：`rocket/tech.js` 的 `rocketItems`（8 火箭 × 4 部件）、`flags.lab.rocket*` 真实结构、`rocket` 页签（本次已预留过滤点）与火箭解锁/发射联动。
2. **星图 / 迁站**：原版 Map / MOVE UP（`qu()` / `el.reach` / `MOVE UP IS FREE` 提示已汉化），连接高站客户与场景。
3. **原版覆盖层**：场景标注、收益飘字、瓶颈引线、金币飞入（`momentLog` 驱动）。
4. **M2 UI 精修 + 音效层**，以及 80%–90% 时统一真机验证与真实广告位 / 云存档后端接入。

> **后续变更（2026-12-27，D11 音效·触感·设置）**：D11 已接通 15 音程序化音效、微信触感、设置随主存档持久化与全中文设置面板；`d11-audio-run` 30/30、`venue-run` 78/78、全量回归与 scan 15/15，主包 1,957,783 B（2 MB 目标余量 139,369 B）；当时预览码落盘北京时间 11:40:52（D11 历史口径；D12 最新为 12:31:05）（main 3,907,120 B / total 3,907,651 B / 分包 531 B，QR 46,552 B `598c185957b93adf`；D10 00:34 保留历史口径）；真机音频与触感统一后置，偏差与未做见报告。详见 docs/D11-音效触感与设置报告.md。

> **后续变更（2026-12-27，D12 M2 界面精修）**：D12 已完成主题 token 化（新增 ui-theme.js 2,918 B）、ui-layer 接入与 hex/rgba 归零、press/panelIn/focus/buyPulse/denyShake 五类动效、排版 QA 仪器、snapshot.theme/motion/qa 与商店行高 120；d12-ui-run 18/18、venue-run 80/80、全量回归与 scan 15/15，主包 1,967,894 B（2 MB 目标余量 129,258 B）；预览码最新落盘北京时间 12:31:05（main 3,920,389 B / total 3,920,920 B / 分包 531 B，QR 47,356 B sha256 前16 c41b8b9e77d0cdba；info 276 B a82293e9c42fef5f），D11 11:40:52 保留历史口径；真机后置，偏差与未做见报告。详见 docs/D12-M2界面精修报告.md。

---

> **D14 注记（2026-12-27）**：按 D14 任务书 C/D 项，科研面板已并入「可靠性」页签，火箭页签加入头卡蓝图预览；旧有槽位/广告减时/宝石秒完逻辑沿用。本报告为历史记录，正文未改动。

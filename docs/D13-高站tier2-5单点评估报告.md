# D13 高站 tier2–5 只读单点评估报告

| 项目 | 内容 |
|---|---|
| 阶段 | D13 M2 后续·高站 tier2–5 只读单点评估 |
| 日期 | 2026-12-27 |
| 性质 | 只读评估 / 证据复核 / 包体推演；不实现高站、不改 `minigame/**`、不重建 bundle、不重新生成预览码 |
| 结论 | **推荐 C：当前维持单站 CAROUSEL（tier1）**；高站未启动；A1（仅 tier2 BOARD）仅在用户明确批准并完成 devtools/真机分包 PoC 后再评估 |
| 依据 | `docs/D13-高站tier2-5单点评估-任务书.md`、D12 收尾基线、原版只读参考目录实测、新增 `scripts/verify/d13-highstation-probe.mjs` |

## 0. 结论摘要

- 代码与包体基线未动：`minigame/**` 零写入，扫描仍为 15/15，主包 **1,967,894 B**（2 MB 余量 **129,258 B**）、总包 **1,968,366 B**、唯一分包 472 B、mainFiles 41、fileCount 42。
- 原版 D9 的 10 文件共 386,753 B 是不完整清单：漏了 tier2 BOARD 的 `src/tiers/board/sim.js`（22,656 B）与 `src/tiers/board/ui.js`（24,400 B）、tier4 ROW 的 `src/tiers/row/sim.js`（22,538 B），三项共 69,594 B；按高站核心口径校正后为 456,347 B。
- 高站 tier2–5 最小闭包合计 **300,566 B**：BOARD 85,825 / RACK 71,036 / ROW 78,369 / HALL 65,336。另列 16 项新增/周边候选共 503,112 B（仅三项为闭包硬前置，其余为周边或非 sites 线）；「D9 10 项 + 16 候选」的 889,865 B 是候选池上界，不能当成全部必装。
- 包体：全候选池一旦进入主包，主包变为 2,857,759 B，超 2 MB 目标 760,607 B；只放 tier2 进主包也仅剩 43,433 B，计入 8,000–24,000 B 桥接估算后余 19,433–35,433 B，UI/补丁收益前就会被预算挡住。把高站放进分包则在计量上保留主包，但跨包 require、下载后自动执行等仍是**假设，待 devtools/真机验证**。
- 状态：原版 `index.html` 未装载 tiers/{board,rack,row,hall} 及 scene/{board,row,hall}；现 bundle 只注册 tier1，`sceneOf(2)` 读取未注册的 `OCG.scenes.chip` 为 undefined；`OCG.ladder=se==="sites"?"sites":"chips"` 默认 `chips`，`sites` 需显式入口；`moveUp`、`qu()`、`Uu()`、`Wu()`、`carry`、`prevRig` 与存档白名单均未接通高站。`OCG.star` 与高站星图强耦合（`OCG.chipsApi && OCG.netApi`），继续后置。
- 推荐 **C：当前维持单站**。A1（仅 tier2 BOARD）是条件候选，需先有用户明确批准和单独 PoC；A2（tier2–5 全做）与 B（自研简化高站）当前不推荐。

## 1. 依据与复核

### 1.1 任务与工作区

- 工作区：`/Users/gary/Documents/deepseek-harness/starbase2.nosync`（非 git 仓库，无回滚）。
- 原版只读参考：`/Users/gary/Documents/deepseek-harness/default-workspace/irl/main/assets/public`（不复制、不搬入小游戏）。
- 任务书：`docs/D13-高站tier2-5单点评估-任务书.md`（§6.2 探针骨架、§6.3 17 条检查、§6.4 路线矩阵估算口径）。
- 本轮允许新增：`scripts/verify/d13-highstation-probe.mjs`、`artifacts/d13/d13-highstation-report.json`、本报告；仅追加 D13 注记/状态到既有文档。`minigame/**`、`scripts/m1/build-orig.mjs`、`scripts/verify/` 既有脚本不改，不生成预览码。

### 1.2 任务书 §4.2 只读复核

- 14 个基线文件字节数与 sha256 前 16 位全部命中，详见 §2 表。
- `scan.mjs` 输出：`pass: true`，15 条 checks 全 ok；`minigame.mainBytes = 1,967,894`、`totalBytes = 1,968,366`、`headroomToTargetBytes = 129,258`、`mainFiles.length = 41`、`fileCount = 42`；`subFiles` 仅 `subpackages/expedition/game.js` 472 B。
- `find`/递归枚举 `minigame` 未发现 `.bak`、`.tmp`、`.orig` 等残留，只有 42 个正常文件。
- 原版 `src/tiers` 实测 14 个 JS 合计 437,830 B，`src/ui` 实测 12 个 JS 合计 92,186 B，`src/ladder` 实测 3 个 JS 合计 14,842 B；`index.html` 的 `<script src>` 共 198 个且互不重复。

### 1.3 D9 口径更正

D9 报告 §8 的「高站 10 文件 = 386,753 B」只统计了 D9 当时列出的文件，不是一个可运行的高站闭包：

1. `src/tiers/board.js` 自身不创建模拟器，`src/tiers/board/sim.js`（22,656 B）的 `createSim` 是必需实现；`src/tiers/board/ui.js`（24,400 B）负责置 `OCG.board.uiReady`，缺它则 BOARD 不完成注册。
2. `src/tiers/row.js` 开头明确检查 `OCG.row && OCG.row.createSim`，缺 `src/tiers/row/sim.js`（22,538 B）会直接 `return`。
3. 因此 D9 的 10 文件仍可作为「星图/迁站场景面」历史口径，但不能用于包体估算；D13 以本报告 §3 的闭包表为准，并在 `docs/D9-星图与迁站报告.md` 追加更正注记。

## 2. 基线（只读证明）

### 2.1 基线与 D12 收尾一致

| 文件 | 字节 | sha256 前 16 |
|---|---:|---|
| `minigame/js/stage/ui-theme.js` | 2,918 | `f584cd017deb26ce` |
| `minigame/js/stage/ui-layer.js` | 267,540 | `05bd9312f975c1ea` |
| `minigame/js/stage/ui-i18n.js` | 45,456 | `8db115b1cc7aec01` |
| `minigame/js/stage/venue.js` | 54,989 | `f86f6c9e25064c74` |
| `minigame/js/orig/bundle.js` | 376,554 | `5cb86ab569d9d8a4` |
| `minigame/js/platform/overlay.js` | 20,966 | `cd10ef165d3e2ddf` |
| `minigame/js/platform/orig-host.js` | 8,543 | `1dc047f942baaf4d` |
| `minigame/js/platform/audio.js` | 12,934 | `5af49fbb91b74fcd` |
| `minigame/js/platform/haptics.js` | 2,294 | `f820d365152e9aa7` |
| `minigame/js/gameplay/settings.js` | 3,776 | `7300d4903869181c` |
| `scripts/harness/venue.html` | 23,787 | `1ee2b3f8114266f1` |
| `scripts/m1/build-orig.mjs` | 35,919 | `0a591d06486d3fb8` |
| `scripts/verify/venue-run.mjs` | 530,550 | `3935242d9e99fd0b` |
| `scripts/verify/d12-ui-run.mjs` | 17,833 | `08d60fe1e2a2a9d5` |

### 2.2 只读边界

- `d13-highstation-probe.mjs` 只调用 `fs.readFileSync` / `fs.statSync` / `fs.readdirSync` 读取仓库与原版参考目录；唯一写操作是 `artifacts/d13/d13-highstation-report.json`。
- 探针不调用 `scripts/verify/scan.mjs`，只读取既有 `artifacts/m0/scan-report.json`；不执行 `build-orig`，不触碰 `minigame/**`，不生成二维码/预览码。
- `minigame/js/orig/bundle.js` 仍为 D12 的 376,554 B / `5cb86ab569d9d8a4`；`scripts/harness/venue.html` 未改；无新素材文件。

## 3. 高站闭包与状态

### 3.1 层级映射

| tier | 名称 | 现工作区 | 原版入口 |
|---:|---|---|---|
| 1 | CAROUSEL | 已运行（现 bundle 的 `src/tiers/chip.js` 简化线） | `src/tiers/chip.js`，index.html 已含 |
| 2 | BOARD | 未注册 | `src/tiers/board.js`，index.html **未含** |
| 3 | RACK | 未注册 | `src/tiers/rack.js`，index.html **未含** |
| 4 | ROW | 未注册 | `src/tiers/row.js`，index.html **未含** |
| 5 | HALL | 未注册 | `src/tiers/hall.js`，index.html **未含** |

### 3.2 每档最小文件集与字节

| tier | 文件 | 字节 | 小计 | 关键前提 |
|---:|---|---:|---:|---|
| 2 BOARD | `src/tiers/board.js` 3,283；`src/tiers/board/sim.js` 22,656；`src/tiers/board/ui.js` 24,400；`src/scene/board.js` 35,486 | 85,825 | **85,825** | `tryRegister` 四条件：`s.createSim`、`s.sceneReady`、`s.uiReady`、`OCG.scenes.board`；缺一不完成注册 |
| 3 RACK | `src/tiers/rack.js` 71,036 | 71,036 | **71,036** | 单文件自包含，内置 `registerScene("rack")`；无 `tryRegister` |
| 4 ROW | `src/tiers/row.js` 22,796；`src/tiers/row/sim.js` 22,538；`src/scene/row.js` 33,035 | 78,369 | **78,369** | `row/sim.js` 必须先于 `row.js` 进入注册表，否则 `OCG.row.createSim` 缺失导致 `return` |
| 5 HALL | `src/tiers/hall.js` 36,614；`src/scene/hall.js` 28,722 | 65,336 | **65,336** | `tiers/hall.js` 执行 `registerTier(5,…)`，场景独立注册 |
| 合计 | 最小高站集 | — | **300,566** | 不含桥接、UI 重写、数值/存档适配、测试 |

### 3.3 额外模块与周边系统（16 项）

| 文件 | 字节 | 类别 | 结论 / 原因 |
|---|---:|---|---|
| `src/tiers/board/sim.js` | 22,656 | 必需 | `OCBoard.createSim`/`tryRegister` 来源，已计入 tier2 |
| `src/tiers/board/ui.js` | 24,400 | 必需 | 置 `OCG.board.uiReady` 并二次 `tryRegister`；BOARD 内联 DOM UI |
| `src/tiers/row/sim.js` | 22,538 | 必需 | `OCG.row.createSim` 来源，已计入 tier4 |
| `src/tiers/chips-board.js` | 83,152 | 无关 | chips 线全屏地图，受 `OCG.ladder` 门控；不属 sites tier2–5 |
| `src/tiers/process.js` | 43,163 | 待证 | 后续 PROCESS 阶梯，index 未加载 |
| `src/tiers/qtwists.js` | 33,432 | 待证 | 条件性 process 变体，index 未加载 |
| `src/tiers/quantum.js` | 8,724 | 待证 | 局部增强，不注册 tier/scene，index 未加载 |
| `src/event/board.js` | 5,899 | 条件必需 | 事件板，原版 index 已加载，属周边 |
| `src/agency/net.js` | 11,391 | 条件必需 | 机构网络，原版 index 已加载，属周边 |
| `src/rocket/globe.js` | 42,950 | 条件必需 | sites 专属高站导航周边，原版 index 已加载 |
| `src/rocket/starmap.js` | 17,286 | 条件必需 | 依赖 `OCG.chipsApi && OCG.netApi` 的 sites 星图周边 |
| `src/rocket/altcam.js` | 12,397 | 条件必需 | sites 专属相机，原版 index 已加载 |
| `src/rocket/altmap.js` | 22,027 | 条件必需 | sites 专属地图，原版 index 已加载 |
| `src/rocket/flight.js` | 69,906 | 条件必需 | sites 专属飞行流程，原版 index 已加载 |
| `src/cards.js` | 48,351 | 条件必需 | 卡片系统，原版 index 已加载，属共享 |
| `src/prestige.js` | 34,840 | 条件必需 | 声望系统，原版 index 已加载，属共享 |
| **合计** | **503,112** | — | 其中闭包三件 69,594 B；其余 433,518 B 为周边/非 sites/待证，不能全部计为高站硬成本 |

### 3.4 注册与入口现状

- 原版 `src/registry.js`：`s.registerTier=function(e,t){… return t.def?ZOOM.tiers[e]=t.def:t.def=ZOOM.tiers[e]||null,s.tiers[e]=t,c=r(),t}`；`s.sceneOf=function(e){const t=s.tiers[e],n=t&&t.scene;return n&&(typeof n=="string"?s.scenes[n]:n)||s.scenes.chip}`。`s.sceneOf(e)` 结尾回退 `s.scenes.chip`，但当前 bundle **无** `registerScene("chip")`，因此 `sceneOf(2)` 在未注册高站时返回 undefined，调用方取 `scene.ready` 等字段会出错；不能把一个未注册 tier 当成可安全切换。
- 现 `bundle.js`：`OH.api` 含 `registerTier(` 1 次（仅 tier1）、`sceneOf(` 4 次、`moveUp` 12 次、`OCG.star` 8 次、`chipsApi` 10 次、`netApi` 0 次（按原文精确子串实测，与任务书粗计不同，以探针为准）。`build-orig.mjs` 的 FILES 共 25 项，含 `src/tiers/chip.js`，但不含 `src/scene/chip.js` 与所有高站文件；注释写明「去掉 src/scene/chip.js」。
- 原版 `src/game.js` 的 `moveUp(e,t)` 先要求 `ZOOM.tiers[n]` 存在且 `n>el.tier`；非目标站点切换时还要 `qu()`。`qu()` 为 `!!ZOOM.tiers[el.tier+1] && Uu() && Wu()`；`Uu()` 要求 `el.job.index >= Au`；`Wu()` 在 tier>1 时放行，对 tier1 有 `el.U`/`cS.every` 门控。高站必须完成四档注册与迁站条件适配，不能只往 `ZOOM.tiers` 塞对象。
- 存档：`save()` JSON 含 `tier`、`carry`、`prevRig`、`ladder`；但原版 `wu()` 白名单不含这些字段（当前 bundle 的增量字段为 reliability/orbitCal/atrium/recovery 等）。`carry` 只在 `completeJob` 且 `qu()` 为真、下一 tier 存在时累积。高站接入前必须设计新存档字段迁移、旧档保底与回滚，不可假定现有 D4 存档天然兼容。
- 阶梯：`src/tiers/chips.js` 顶部 `OCG.ladder=se==="sites"?"sites":"chips"`；默认 chips、sites 需显式（`window.__OC_LADDER`、查询参数 `?oc_ladder=sites` 或 `localStorage["oc.latch.ladder"]`）触发。默认 `chips` 时进入的是 chips 梯线（含 chips-board 等大地图），不是 sites tier2–5；不能把 chips 模块混入高站成本。
- 星图：`src/rocket/starmap.js` 入口 `if(!ZOOM.rocketTabs||!ZOOM.systems||!OCG.chipsApi||!OCG.netApi)return;`；`globe.js` 也依赖 `OCG.chipBoard`、`chipsApi`、`netApi`。因此 `OCG.star`/高站星图与 chips/net 强耦合，维持后置。

### 3.5 数值口径

原版 `src/sim.js` 的层级倍率不是简单的 `30^(tier-1)`：`oM(t)` 从 2 起逐层乘 `eM(s)`，`eM/nM` 读取每层 `OCG.tiers[s].scale` 与 `wattScale`（缺省 `ZOOM.site.scale=30`、`wattScale=10`）；`rM(t)=oM(t)*(ZOOM.moneyX>0?ZOOM.moneyX:1)`，`sM(t)=oM(t)`。D13 不对四档做具体数值承诺，只确认需要按每层 def 的 scale/wattScale 建立 golden，不能复用 tier1 的单一 `30` 常数或用 D8/D9 的现有基线替代高站数值验证。

## 4. 承载与包体推演

### 4.1 假设（均为估算，不是实现承诺）

1. 2 人队/精修档口径，人日为含实现、自测、回归与文档的粗估区间，误差可能达 ±40%，不应作为排期承诺。
2. 桥接/适配新增估 **8,000–24,000 B**（仅接入 shim、事件/导出与最小适配，不含 UI 重写）；高站 UI 若重写 DOM/Canvas，另计。
3. 高站闭包分别按最小 tier2（85,825 B）、四档最小集（300,566 B）和全候选池（889,865 B）测试；全候选池包含非必需周边，仅是上界。
4. 主包计量沿用 scan.mjs 现行口径：`mainFiles = files.filter(f => !isSub(f.rel))`，`mainBytes` 只累加 mainFiles，限定 `^(js|subpackages)/` 的 JS；`pkg.mainTargetLe2MB` 校验 mainBytes≤2,097,152。分包存在与 `subpackageEntries` 已由现有 JSON 证明，但**分包下载/执行/跨包 require 语义是假设，待 devtools/真机验证**。
5. 2 MB 目标硬顶 2,097,152 B；4 MB 上限 4,194,304 B；基线 main=1,967,894 B、total=1,968,366 B、余量=129,258 B。

### 4.2 方案 I–IV 推演

| 方案 | 放置 | 主包（未计桥接） | 总包（未计桥接） | 2 MB 结论 | 备注 |
|---|---|---:|---:|---|---|
| I | 全候选池（889,865 B）并入主包 | 2,857,759 B | 2,858,231 B | FAIL（超 760,607 B） | 4 MB 余量 1,336,545 B；只是最坏上界 |
| II | 全候选池放分包（main 不变） | 1,967,894 B | 2,858,231 B | PASS（余 129,258 B） | 需桥接；跨包运行假设未验 |
| III | 仅 tier2 闭包（85,825 B）入主包 | 2,053,719 B | 2,054,191 B | 临界 PASS（余 43,433 B） | 计桥接后余 19,433–35,433 B；加 UI/补丁即越 2 MB |
| IV | 仅 tier2 闭包放分包（main 不变） | 1,967,894 B | 2,054,191 B | PASS（余 129,258 B） | 需桥接；跨包运行假设未验 |

### 4.3 计入桥接（8,000–24,000 B）的区间

- 全候选池入主包：主包 **2,865,759–2,881,759 B**，超 2 MB **768,607–784,607 B**；总包 **2,866,231–2,882,231 B**；4 MB 余量 1,312,545–1,328,545 B。
- 全候选池入分包：主包 **1,967,894–1,991,894 B**（仅桥接可能入主包），总包 **2,866,231–2,882,231 B**，2 MB 结论取决于桥接最终大小与主包余量 129,258 B；总包仍低于 4 MB/30 MB。
- 仅 tier2 入主包：主包 **2,061,719–2,077,719 B**，2 MB 余量仅 **19,433–35,433 B**；总包 **2,062,191–2,078,191 B**；未计 UI/补丁 25,000–65,000 B 就已经逼近红线，UI 重写后必然超目标。
- 仅 tier2 入分包：主包 **1,967,894–1,991,894 B**（桥接入主包的最坏估算），总包 **2,062,191–2,078,191 B**，总包低于 4 MB/30 MB；主包 2 MB 余量在桥接上界下仍有 105,258 B，但跨包执行未验。

### 4.4 分包现有证据

- `minigame/game.json` 仅 1 个分包：`{ "name": "expedition", "root": "subpackages/expedition/" }`，入口 `subpackages/expedition/game.js` 472 B。
- `minigame/subpackages/expedition/game.js` 注释提到 `wx.loadSubpackage`；`minigame/js/spike/entry.js` 与 `scripts/harness/index.html` 也有模拟/分支；但生产环境下下载完成回调、自动执行、`require` 跨包路径与 `GameGlobal` 共享均为**假设，待 devtools/真机验证**。本轮没有真机或 devtools 会话，因此不能把方案 II/IV 标成已验证可行。

## 5. 桥接/UI/存档/数值回归面

### 5.1 DOM 触点审计（22 文件 / 11 类 token）

高站原始模块大量依赖浏览器 DOM/全局对象，而当前小游戏主包禁止 DOM/BOM/WebView。以下为原版只读源文件对 11 类 token 的精确出现次数（简单子串计数，含注释/字符串，仅作改造面度量，不等于可自动重写的 DOM 调用数）：

| 文件 | 字节级源文件路径 | 合计触点 |
|---|---|---:|
| `src/tiers/board.js` | BOARD 注册/条件壳 | 3 |
| `src/tiers/rack.js` | RACK tier | 17 |
| `src/tiers/row.js` | ROW tier | 11 |
| `src/tiers/hall.js` | HALL tier | 24 |
| `src/tiers/chips.js` | chips 梯线 | 14 |
| `src/tiers/net.js` | 网络 | 3 |
| `src/tiers/chips-board.js` | chips 全屏地图 | 91 |
| `src/tiers/process.js` | PROCESS 阶梯 | 6 |
| `src/tiers/qtwists.js` | process 变体 | 0 |
| `src/tiers/quantum.js` | 局部增强 | 9 |
| `src/scene/board.js` | BOARD 场景 | 9 |
| `src/scene/row.js` | ROW 场景 | 7 |
| `src/scene/hall.js` | HALL 场景 | 7 |
| `src/scene/chip.js` | chip 场景 | 7 |
| `src/rocket/globe.js` | sites 导航周边 | 41 |
| `src/rocket/starmap.js` | sites 星图周边 | 36 |
| `src/rocket/flight.js` | sites 飞行周边 | 61 |
| `src/event/board.js` | 事件板周边 | 8 |
| `src/agency/net.js` | 机构网络周边 | 21 |
| `src/tiers/board/sim.js` | BOARD 模拟 | 0 |
| `src/tiers/board/ui.js` | BOARD DOM UI | 16 |
| `src/tiers/row/sim.js` | ROW 模拟 | 0 |

**DOM 总触点（11 类合计）：391**。分项：`document.` 100、`window.` 50、`localStorage` 15、`querySelector` 95、`innerHTML` 47、`getComputedStyle` 2、`createElement` 61、`navigator` 2、`location` 5、`URLSearchParams` 4、`setTimeout(` 10。即使只做最小 tier2，`board.js`+`board/ui.js`+`scene/board.js` 也已有 28 处触点，`board/ui.js` 是一个内联 DOM UI，必须重写为 Canvas/小游戏组件，工作量不在闭包字节里。

### 5.2 桥接与状态面

- 需把原版 `OCG`/`ZOOM`/`OH.api` 从 bundle 作用域以受控方式暴露给小游戏层，同时保持当前 bundle 66 个补丁不回归。严禁 eval/new Function/字符串定时器、DOM/BOM、`Math.random` 等（既有 D12 约束继续有效）。
- 需要按顺序加载 `board/sim.js`、`board/ui.js`、`row/sim.js`（以及各场景）并满足 `tryRegister` 四条件；RACK 单文件可直接注册，HALL 需同时注册场景。高站不能只在 `ZOOM.tiers` 写对象。
- 需处理 `sceneOf` 在未注册时的回退、`moveUp`/`qu` 门槛、`carry`/`prevRig`/`tier`/`ladder` 的存档迁移与白名单。现有 D4 存档恢复与 D9 星图断言均不可被高站改动破坏。
- 需为 `chipsApi`、`netApi`、`OCG.chipBoard`、`OCG.star` 提供真实对象或明确关闭高站星图功能；`OCG.star` 后置，不应为了让 `starmap.js` 不报错而引入整套 chips/net。

### 5.3 数值与测试回归面

- 数值：原版每层 `scale`/`wattScale` 不同，需四档各自建立数值 golden 与离线收益、迁站 carry、宝石/订单/科研/回收场等乘区回归；现有 `numeric-baseline-run.mjs` 不得被改写/放宽。
- UI：D12 的 `d12-ui-run` 与 `venue-run` 80/80 覆盖当前单站 UI/动效/QA 仪器；高站若加入 DOM/Canvas 重写，必须新增等价 QA 走查，不能复用当前 390×844/375×667 的布局常量硬套。
- 全量回归：D2–D12 现有测试、`platform-mock-run`、`orig-scene-run`、`scan.mjs`、`money-test.mjs`、`harness-run.mjs` 全部必须保持 PASS；任一高站实现前应另建独立 PoC 分支/副本，避免在本无回滚工作区直接试错。

## 6. 决策矩阵、推荐与 D14 建议

估算口径：**2 人队/精修档**的人日为区间粗估，包含实现、自测、回归与文档，不含外部凭据等待；实际以 PoC 测量为准。

| 路线 | 内容 | 字节估算（含桥接/适配） | 人日估算 | 2 MB 影响 | 回归/风险 | 结论 |
|---|---|---|---|---|---|---|
| A1 | 仅 tier2 BOARD（最小可迁站+可玩） | 118,825–174,825 B（闭包 85,825 + 桥接 8,000–24,000 + UI/补丁 25,000–65,000） | 8–15 人日 | 入主包：闭包后余 43,433 B，计桥接余 19,433–35,433 B，UI/补丁前已逼近；入分包：主包计量不变但需桥接 | 高：BOARD 四文件就绪契约、DOM UI 重写、分包假设未验证 | 条件候选；先单独立项 PoC |
| A2 | tier2–5 全做（sites 梯） | 415,566–590,566 B（最小闭包 300,566 + 桥接 25,000–70,000 + UI/补丁 90,000–220,000） | 30–52 人日 | 最小闭包入主包即超 2 MB（+300,566 B）；仅分包可保留主包计量 | 很高：四档经济/数值、存档字段、D2–D9 契约与全量回归 | 当前不推荐启动 |
| B | 自研简化高站（不接原版模块） | 45,000–95,000 B（数据/渲染/桥接/测试） | 14–28 人日 | 需控制在 129,258 B 余量内；超余量可能需分包 | 中：新增独立模型，仍需数值/存档/导航契约测试；有与 D12 风格/存档双轨风险 | 备选；需单独立项 |
| C | 维持单站（现状） | 0 B | 0 人日 | 现状 PASS：main 1,967,894 B / 余量 129,258 B | 最低：全量回归保持 D12 基线 | **推荐：当前维持** |

### 推荐与前提条件

**推荐 C：当前维持单站 CAROUSEL（tier1）。** 当前阶段的价值在把已有单站的真机验证、广告位/云存档接入和 D12 UI 质量收口，而不是在主包余量不足 130 KB 的情况下接入一个需重写 DOM UI、补存档迁移、重做四档数值的子系统。

**下一步决定点**：是否批准 A1（仅 tier2 BOARD）作为隔离 PoC。未获用户明确批准前按路线 C 执行，不启动高站代码、不占 D14 默认范围；若批准，先验证分包运行语义与 tier2 桥接，再决定是否扩大范围。

如用户明确要求高站，建议按以下前提条件重组：

- 前提条件 1：用户明确批准 A1 作为单独 PoC；不在 D14 默认范围。
- 前提条件 2：先在隔离副本/devtools 验证分包下载、自动执行、跨包 `require` 与 `GameGlobal` 共享；未验证前不得把高站放进主包（方案 III 的 43,433 B 余量不足 UI/补丁）。
- 前提条件 3：先冻结 `OCG.star`/chips-net 周边；高站 PoC 只做 tier2 BOARD 的迁站最短路径，不纳入 tier3–5、OCG.star、chips-board 等。
- 前提条件 4：建立 tier2 独立数值/存档 golden、DOM 重写清单与回滚预案，再动任何现有 bundle/venue 代码。
- 前提条件 5：真实广告位与云存档后端需要用户提供真实广告位/云环境；真机统一验证窗口需用户扫码。

### D14 建议

1. **D14 真机统一验证窗口**：覆盖既有单站 D2–D12 关键路径；需用户扫码，本轮不请求、不附二维码。
2. **D14 真实广告位与云存档后端代码侧收尾**：仅当用户提供真实广告位/云环境后接入；继续保持 `config/wx-ads.js` 空串与后端后置。
3. **D14 D4 场景美术补完**：无用户凭据依赖，可优先推进；不触碰高站。
4. 高站 tier2–5 维持只读评估结论；如用户改优先级，另开 A1 PoC，不直接并入 D14。
5. `OCG.star` 继续后置：`OCG.star` 依赖 `OCG.chipsApi && OCG.netApi`，与高站/星图耦合，不纳入近期范围。

## 7. 风险与不确定性

| 风险 | 概率/影响 | 说明与缓解 |
|---|---|---|
| 估算偏差 | 高/中 | 人日与 UI 重写字节均为区间粗估，可能偏差 ±40%；先 PoC 实测再定排期，不对外承诺日期 |
| 分包语义未验证 | 高/高 | 仅看到 `game.json`、注释与 mock；真实 `wx.loadSubpackage` 执行/跨包 require 未知；必须真机/devtools 验证 |
| DOM 重写超预算 | 高/高 | 391 触点、`board/ui.js` 16 处 DOM 触点；UI 重写字节不在闭包估算内；先做最小只读 PoC，不触碰 D12 UI |
| 存档迁移破坏 | 中/高 | `tier`/`carry`/`prevRig`/`ladder` 不在现有白名单；需独立迁移与回滚；不能影响旧档 |
| 数值回归 | 中/高 | `oM`/`scale`/`wattScale` 多档差异，现有 golden 不覆盖；需四档独立数值基线 |
| 阶梯误选 | 中/中 | 默认 `chips`，`sites` 需显式入口；误把 chips 模块算进高站会虚增 100+ KB 且引发入口行为差异 |
| `OCG.star` 耦合 | 中/中 | `starmap.js`/`globe.js` 依赖 `chipsApi`/`netApi`；继续后置，避免为高站引入未验证星图 |
| 预算挤压 | 高/高 | 主包仅 129,258 B 余量；任何主包新增都会挤占 2 MB；只允许分包+验证通过后再评估 |
| 无真机证据 | 高/中 | 本轮为只读评估，没有真机、devtools、云环境；结论是决策依据，不是上线许可 |

## 8. 证据与复现

### 8.1 探针

```bash
node --check scripts/verify/d13-highstation-probe.mjs
node scripts/verify/d13-highstation-probe.mjs
```

- 探针落盘：`artifacts/d13/d13-highstation-report.json`；17 条检查覆盖 §6.3 清单：`baseline.minigameHashes`、`baseline.scan`、`baseline.noBak`、`orig.accessible`、`orig.extraModules`、`orig.indexHtmlScripts`、`closure.tables`、`tier.registry`、`ladder.facts`、`moveup.gates`、`dom.audit`、`size.projection`、`subpackage.rules`、`bundle.facts`、`routes.matrix`、`docs.sync`、`summary.allPass`。
- 只读范围：探针读取 `minigame` 目标文件/目录、原版参考目录、`artifacts/m0/scan-report.json` 与文档；唯一写入是上述 `artifacts/d13` JSON。未运行 scan、build-orig、venue-run 或其他写 `minigame` 的脚本。

### 8.2 回归与文档同步

- D13 不改变业务代码，仍按任务书做全量回归并写入 `artifacts/m1/d13-reg-*.log`（16 项串行执行；`harness-run` 单独执行），实际结果：

| 回归项 | 结果 | 日志 |
|---|---|---|
| `scan` | 15/15 PASS；主包 1,967,894 B / 总包 1,968,366 B / 余量 129,258 B | `artifacts/m1/d13-reg-scan.log` |
| `venue-run` | 80/80 PASS（report.checks 80/80） | `artifacts/m1/d13-reg-venue-run.log` |
| `d12-ui-run` | 18/18 PASS | `artifacts/m1/d13-reg-d12-ui-run.log` |
| `d11-audio-run` | 30/30 PASS | `artifacts/m1/d13-reg-d11-audio-run.log` |
| `d10-overlay-run` | 19/19 PASS | `artifacts/m1/d13-reg-d10-overlay-run.log` |
| `d9-altitude-run` | 22/22 PASS | `artifacts/m1/d13-reg-d9-altitude-run.log` |
| `d8-rocket-run` | 15/15 PASS | `artifacts/m1/d13-reg-d8-rocket-run.log` |
| `d7-research-run` | 18/18 PASS | `artifacts/m1/d13-reg-d7-research-run.log` |
| `d4-recovery-run` | 16/16 PASS | `artifacts/m1/d13-reg-d4-recovery-run.log` |
| `numeric-baseline` | 18/18 PASS（容差未改） | `artifacts/m1/d13-reg-numeric-baseline.log` |
| `d3-reliability-run` | 18/18 PASS | `artifacts/m1/d13-reg-d3-reliability-run.log` |
| `d2-atrium-run` | 12/12 PASS | `artifacts/m1/d13-reg-d2-atrium-run.log` |
| `d2-orbit-puzzle-run` | 15/15 PASS | `artifacts/m1/d13-reg-d2-orbit-puzzle-run.log` |
| `platform-mock-run` | 83/83 PASS | `artifacts/m1/d13-reg-platform-mock-run.log` |
| `orig-scene-run` | 17/17 PASS | `artifacts/m1/d13-reg-orig-scene-run.log` |
| `money-test` | PASS | `artifacts/m1/d13-reg-money-test.log` |
| `harness-run`（单独） | 6 个 pass 全 PASS（webgl2/webgl1/hostdom/subprobe-fail/subprobe-noentry/subprobe-hang） | `artifacts/m1/d13-reg-harness-run.log` |

- 汇总日志 `artifacts/m1/d13-reg-summary.txt`；全部 17 个回归进程退出码 0，未改任何既有断言、容差或门禁。
- 文档：`docs/M0-技术验证报告.md` → v1.20，新增第二十八阶段（D13）；`docs/星港轨道计划-复刻与差异化方案.md` → v1.20 括注、新增 §4.12、§16 第 9 条；`docs/D9-星图与迁站报告.md` 追加口径更正注记；`docs/D12-M2界面精修报告.md` 追加 D13 执行注记；本报告为 D13 主报告。
- 本轮不新增 `.bak`、不删文件、不触碰 `docs/D11-*`、`docs/D12-*任务书/接手提示词`、`docs/D10-*`、`docs/D13-*任务书/接手提示词` 的冻结正文，不重生成预览码。

### 8.3 关键计算原始值

| 指标 | 数值（B） |
|---|---:|
| D9 10 文件 | 386,753 |
| 闭包校正三项 | 69,594 |
| 闭包校正核心（D9+69,594） | 456,347 |
| tier2 最小闭包 | 85,825 |
| tier3 最小闭包 | 71,036 |
| tier4 最小闭包 | 78,369 |
| tier5 最小闭包 | 65,336 |
| tier2–5 最小闭包合计 | 300,566 |
| 16 项新增候选合计 | 503,112 |
| 全候选池上界（D9+16 候选） | 889,865 |
| 当前主包 | 1,967,894 |
| 当前总包 | 1,968,366 |
| 当前 2 MB 余量 | 129,258 |
| 全候选池入主包 | 2,857,759 |
| 全候选池入主包超 2 MB | 760,607 |
| tier2 入主包 | 2,053,719 |
| tier2 入主包后 2 MB 余量 | 43,433 |
| 桥接估算 | 8,000–24,000 |

## 9. 偏差与未做

- **未做**：未实现任何高站代码、未注册 tier2–5、未改 `bundle.js`/`venue.js`/`ui-layer.js`、未引入 DOM/WebView、未改 `scan.mjs`/既有测试、未重新生成预览码、未请求扫码/真机测试。
- **未验证**：分包真实运行语义、devtools/真机上的高站行为、真实广告位与云存档后端、四档数值与存档迁移、UI 重写成本；均为后置或待用户环境。
- **统计口径偏差**：任务书对 bundle 的若干子串粗计（如 `registerTier(` 2 次、`sceneOf(` 5 次）与本轮原文精确计数（1 次、4 次）不同；探针以原文精确子串为准并在报告注明，未改任务书。
- **D9 更正**：D9 报告历史 10 文件/386,753 B 保留为当时记录，通过追加注记明确其不是完整闭包；D13 主报告采用 456,347 B 校正核心与 300,566 B 最小高站闭包。
- **估算不确定性**：A1/A2/B 人日与桥接/UI 字节为 2 人队/精修档区间估算，未经 PoC 实测，±40% 误差属正常；不构成排期承诺。
- **未做整体换肤/关闭动效/转场/场景层改动**：D13 只读评估，UI 精修维持 D12 结果。

## 10. 结论

**D13 结论：推荐 C（当前维持单站 CAROUSEL/tier1），高站 tier2–5 维持后置。** 现有单站主包 1,967,894 B、2 MB 余量 129,258 B，已接近目标红线；高站不是「加几个脚本」即可获得的功能，而是至少 300,566 B 的最小闭包 + 8,000–24,000 B 桥接估算 + DOM UI 重写 + 存档迁移 + 多档数值/回归的独立子系统。A1（仅 tier2 BOARD）只能作为用户明确批准后的独立 PoC，且必须先验证分包运行语义；A2 与 B 当前不推荐。维持 C 不阻塞既有单站的真机验证、真实广告位/云存档接入与 D4 美术补完。

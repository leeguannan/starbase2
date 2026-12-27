# D13 任务书：高站 tier2–5 只读单点评估

| 项 | 内容 |
|---|---|
| 编号 | D13（M2 后评估阶段；D2–D12 已交付） |
| 类型 | **只读评估**：不改 `minigame/**` 任何文件、不重建 bundle、不改任何门禁与既有测试、不重新生成预览码 |
| 一句话 | 用可复现的静态审计 + 算术推演 + 可选只读干跑，回答「原版高站 tier2–5 是什么状态、要接它需要什么、装不装得下、值不值得做」，并给出带数字与前提的决策建议 |
| 基线 | D12 收尾（2026-12-27 12:28–12:32 落盘，已独立复核）：`d12-ui-run` 18/18、`venue-run` 80/80、`scan` 15/15；主包 1,967,894 B、2 MB 目标余量 129,258 B |
| 必交产物 | ① `docs/D13-高站tier2-5单点评估报告.md` ② `scripts/verify/d13-highstation-probe.mjs`（新增，只读探针）③ `artifacts/d13/d13-highstation-report.json` ④ `artifacts/m1/d13-reg-*.log` ⑤ 文档同步（M0 / 方案 / D9 / D12） |
| 规模限制 | 新增脚本 ≤ 24,000 B；JSON ≤ 300 KB；**`minigame/` 增删改 0 字节**；不新增 npm 依赖 |
| 硬红线（详见 §8） | 不写 `minigame/**`、不改 `scripts/verify/*` 既有文件（除新增 d13 探针）、不改 `scan.mjs`、不删文件、不新建 `.bak`、不碰真实广告/云存档/真机、不把估算写成事实 |

---

## 0. 目标（一句话）

在不改动小游戏包（`minigame/` 零变更）的前提下，对原版参考包的高站 `tier2–5`（BOARD / RACK / ROW / HALL）及原版两套 `ladder`（`chips` / `sites`）做一次**只读单点评估**：产出可复现的探针脚本与自包含报告，用实测字节、源码证据与规则实证回答——**参考包里的高站到底是什么状态、tier2–5 的真实闭包有多大、需要多少桥接/补丁/UI 重写、现有包体与分包能否承载、各路线的人日区间与风险、该不该做、做哪一档**，并在结论里给出 D14 建议。

---

## 1. 依据

### 1.1 路线依据

- **D9 报告 §8「高站可行性（tier 2–5 复核）与 D10 建议」**：首次给出高站 10 文件清单 386,753 B、三路线初判（A 接原版 tier2–5 / B 自研简化 / C 保持单站）、以及「如启动先单点只读评估 tier2」的建议。
- **D10 / D11 / D12 报告末尾的建议**：均把「高站 tier2–5 先独立做只读评估，再决定逐站落地或保持单站」列为后续项；`docs/D12-M2界面精修报告.md` §8 第 3 条：「先独立只读评估数值、性能、包体与场景桥接成本，再决定逐站落地或保持单站；`OCG.star` 继续后置」。
- **方案 §4.9/§4.10/§4.11 与 §16 第 7/8 条**：明确当前为「单站 CAROUSEL（tier1）」「高站 tier2–5 需原版 386,753 B 模块与场景桥接，moveUp 现包会崩，如启动先单点只读评估 tier2」。
- **用户已定路线（沿用）**：真机统一验证后置（由用户在总进度 80%–90% 后统一扫码）、真实广告位与云存档后端待用户凭据/环境、`OCG.star` 后置、内购/支付/去广告权益/社交/公会/排行榜/推送不做。D13 不触碰这些依赖，属于**不需要用户提供任何东西就能做完**的评估。

### 1.2 设计依据（只读参考，不进包）

原版逆向资料（只读，禁止复制文件/素材入 `minigame/`）：

- 源码与入口：`/Users/gary/Documents/deepseek-harness/default-workspace/irl/main/assets/public/`（含 `index.html`、`src/` 134 个 JS、全树 232 个 JS、`config/`、`vendor/` 等）。
- 逆向报告：`/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/`
  - `00-Idle-Rocket-Launchpad-逆向分析总报告.md` §3.2「两层世界线：`OCG.ladder`」、§3.3「三层 tier 与主题」（第 121–139 行附近）
  - `E-progression-quests.md` §0「两套阶梯与三层层级」（第 10–40 行附近）、§10「Tiers：BOARD 与 PROCESS」（第 589 行起）
  - `09-游戏界面图解.md`（23 张实测运行截图解读，含图 11 星图；可作「原版真机跑到哪一层」的旁证）
  - `B-rocket-flight.md`、`C-render-scene.md`（Pixi 场景 / 发射场 / 高度里程碑）
- 逆向资料包副本：`/Users/gary/Documents/deepseek-harness/default-workspace/irl/dist/stage/IdleRocketLaunchpad-1.5.0-reverse-kit/`（含 `README.md`、`01-reports/`、`02-recovered-webapp/assets/public/index.html`）。两份 `index.html` 是否一致需复核。

### 1.3 现状基线（D12 收尾，已独立复核，2026-12-27）

- `artifacts/m1/venue-run-last.log`：`RESULT: PASS`、`EXIT=0`、80 个 `PASS` / 0 个 `FAIL`（含 `d12.motion`、`d12.typography`）。
- `artifacts/m1/d12-reg-*.log`：`d12-ui-run` 18/18、`d10-overlay-run` 19/19、`d11-audio-run` 30/30、`numeric-baseline` 18/18、`platform-mock-run` 83/83、`d2-orbit-puzzle-run` 15/15、`d2-atrium-run` 12/12、`d3-reliability-run` 18/18、`d4-recovery-run` 16/16、`d7-research-run` 18/18、`d8-rocket-run` 15/15、`d9-altitude-run` 22/22、`orig-scene-run` PASS、`money-test` PASS、`harness-run` PASS、`scan` PASS。
- `artifacts/m0/scan-report.json`：15 checks 全 PASS；`mainBytes=1,967,894`、`totalBytes=1,968,366`、`headroomToTargetBytes=129,258`、`mainFiles=41`、`fileCount=42`；`subFiles=[{rel:'subpackages/expedition/game.js',bytes:472}]`。
- `find minigame -name "*.bak*"` 为空。
- 文档：M0 报告 v1.19；方案自身的「文档版本」是 **v1.4**，其中 3 处括注「M0 …（当前 v1.19）」（第 5、7、649 行）；D12 的 20 篇注记已加（19 篇带 D11 注记的 + D11 报告；另 D12 任务书/提示词文本里也出现 D12 字样，不算报告）；最新预览码 12:31（main 3,920,389 B / total 3,920,920 B / 分包 531 B，QR 47,356 B），本轮**不需要**重新生成。

### 1.4 本仓库相关文件（D12 收尾实测）

| 文件 | 字节 | sha256 前 16 | 说明 |
|---|---:|---|---|
| `minigame/js/stage/ui-theme.js` | 2,918 | `f584cd017deb26ce` | D12 新增主题 token |
| `minigame/js/stage/ui-layer.js` | 267,540 | `05bd9312f975c1ea` | D12 后 |
| `minigame/js/stage/ui-i18n.js` | 45,456 | `8db115b1cc7aec01` | 未变 |
| `minigame/js/stage/venue.js` | 54,989 | `f86f6c9e25064c74` | `d11-venue-1` |
| `minigame/js/orig/bundle.js` | 376,554 | `5cb86ab569d9d8a4` | 66 补丁 / 25 源文件 |
| `minigame/js/platform/overlay.js` | 20,966 | `cd10ef165d3e2ddf` | D10 |
| `minigame/js/platform/orig-host.js` | 8,543 | `1dc047f942baaf4d` | D10 后 |
| `minigame/js/platform/audio.js` | 12,934 | `5af49fbb91b74fcd` | D11 |
| `minigame/js/platform/haptics.js` | 2,294 | `f820d365152e9aa7` | D11 |
| `minigame/js/gameplay/settings.js` | 3,776 | `7300d4903869181c` | D11 |
| `minigame/game.json` | — | — | 1 个分包 `expedition` → `subpackages/expedition/` |
| `minigame/subpackages/expedition/game.js` | 472 | — | M0 分包示例（`G.__spikeSub`），未业务使用 |
| `scripts/m1/build-orig.mjs` | 35,919 | `0a591d06486d3fb8` | 构建 `bundle.js` 的补丁/导出脚本（D13 不改） |
| `scripts/verify/venue-run.mjs` | 530,550 | `3935242d9e99fd0b` | 80 条（D13 不改） |
| `scripts/verify/d12-ui-run.mjs` | 17,833 | `08d60fe1e2a2a9d5` | 18 条（D13 不改） |
| `scripts/harness/venue.html` | 23,787 | `1ee2b3f8114266f1` | 沙箱（D13 不改） |

> 上表是 D13 的「只读基线」。D13 结束后这些文件必须**逐字节一致**：探针 `baseline.minigameHashes` 对其中 14 个文件（10 个 `minigame/` JS + 4 个 `scripts/`）做 bytes+sha256 前 16 断言；`minigame/game.json` 与分包入口 `minigame/subpackages/expedition/game.js` 由 `baseline.scan` / `baseline.noBak` 覆盖。

---

## 2. 范围

### 2.1 做（A–F）

- **A 基线核对（只读）**：复核 §1.3/§1.4 的数字；留档 `scan-report` 关键字段、`find minigame -name "*.bak*"` 空。
- **B 高站闭包与状态审计（核心）**：
  - 逐档拆 tier2 BOARD / tier3 RACK / tier4 ROW / tier5 HALL：注册文件、def 来源、scene、sim/ui 子文件、就绪契约（`tryRegister`）、最小文件集；
  - 两条世界线（`sites` / `chips` ladder）与高站的关系；`chips` 线模块（`chips.js/net.js/chips-board.js/process.js/qtwists.js/quantum.js`）是否属于「高站」、是否默认入口；
  - 原版 `index.html` 实际加载哪些高站相关脚本、哪些**没加载**；参考包里 sites 梯 tier2–5 是否装配、能否从 `?oc_ladder=sites` 进入；
  - 更正 D9 的 10 文件 / 386,753 B 口径：给出「D9 清单 vs 新闭包」差集与每项增删理由；
  - 周边模块判定：`ui/*.js`（12 文件 92,186 B）、`cards.js`、`prestige.js`、`host.js`、`event/board.js`、`agency/net.js`、`rocket/{globe,starmap,altcam,altmap,flight}.js`、`ladder/*.js` 等逐个标「必需 / 条件 / 无关 / 待证」并给依据。
- **C 包体与分包承载可行性**：按 `scan.mjs` 现规则做算术推演（全部入主包 / 入分包 / 仅 tier2 入主包 / 仅 tier2 入分包 / 分包拆分），给 `mainBytes`、`totalBytes`、2 MB 与 4 MB 余量预测；复核分包机制假设（标注「待 devtools/真机验证」）；列出「若进分包，主包需要新增哪些桥（`OH.api` 已有 `el/OCG/ZOOM/qu/moveUp/cO` 等，够不够、还缺什么）」。
- **D 桥接/运行时/UI/存档/数值/回归面**：
  - `moveUp` / `qu` / `Uu` / `Wu` 链、`OCG.sceneOf` 回退语义、`ZOOM.tiers` 运行时键集；
  - 存档：`el.tier`、`prevRig`、`carry`、`wu()` 白名单是否保留 tier 相关字段；`venue.js`/UI 层对 `el.tier` 的现有假设；
  - 桥接债：候选模块的 DOM/BOM 触点分类计数（`document.`/`window.`/`localStorage`/`querySelector`/`innerHTML`/`getComputedStyle`/`createElement`/`navigator`/`location`/`URLSearchParams`/`setTimeout` 等）与需补丁/桩清单；
  - UI 债：原版高站 UI 是 DOM（`tiers/board/ui.js`、`row.js` 内 UI、`ui/*.js` 等），小游戏无 DOM，列出「必须重写的高站界面清单」与与 D12 token 层的对接点（标注估算）；
  - 数值与回归面：`rM=30^(tier-1)`/`sM=10^(tier-1)` 等层级缩放、离线/追赶、`numeric-baseline` 18/18 会否被迫改、D2/D3/D4/D9 既有系统与高站的兼容假设、`OCG.alt`/`cO`/`ZOOM.sysOf` 与 `starmap.js` 依赖 `OCG.chipsApi && OCG.netApi` 的耦合说明（`OCG.star` 仍后置）。
- **E 决策矩阵与工作量估算**：路线 A1（仅 tier2 BOARD）、A2（tier2–5 全做）、B（自研简化）、C（维持单站）四行矩阵（字节区间 / 人日区间 / 风险 / 对 2 MB 与门禁影响 / 对数值与回归影响 / 结论）；推荐 1 条路线 + 前提条件 + D14 建议。
- **F 交付与同步**：探针脚本 + JSON 证据 + 评估报告 + 文档同步（§9） + 全量回归日志。

### 2.2 不做与偏差（写进 D13 报告「偏差与未做」）

1. **不改 `minigame/**` 任何字节**（新增/修改/删除全禁止）：`d12-ui-run.mjs` 的 `scan.state` 硬断言 `mainFiles.length===41`、`mg.fileCount===42`、`mg.mainBytes===1,967,894`、`passCount===15`、`ck.length===15`，任何包内变动都会直接 FAIL。
2. **不实现任何 tier2–5 代码/UI/资源**，不产出可进包的新 bundle，不修改 `scripts/m1/build-orig.mjs`（不重建 `bundle.js`）。
3. **不执行 `moveUp`** 于现包；可选干跑只在 `experiments/d13/` + Node 沙箱/`vm` 里做（不进包、不改参考目录、限时）；拿不到结论就如实写「干跑未完成/失败点」。
4. 不碰 `OCG.star` 实现、真实广告位、云存档真实后端、D4 场景美术、D1 品牌视觉、提审材料；不做真机/扫码；**不重新生成预览码**（包未变，D12 12:31 预览仍为最新；报告写一句即可）。
5. 不改 `scripts/verify/*` 既有文件、不改 `scan.mjs` 门禁、不放宽/删除任何断言、不改 `docs/D12-*` 历史任务书/提示词及 D10/D11 文档。
6. 不把估算写成承诺：所有字节/人日预测标「估算」并写假设；微信平台机制（分包加载/`require` 跨包）无仓库实证的一律标「假设，待 devtools/真机验证」。
7. 不引入新依赖（不 `npm install`）；不新增图片/字体/音频素材（本轮本就不改包）；不把原版文件/素材复制进任何新文件位置（报告只做短引用）。

---

## 3. 现状基线（必须逐项复核）

### 3.1 关键数字（D12 收尾）

| 项 | 值 |
|---|---|
| `venue-run` | 80/80 PASS（`artifacts/m1/venue-run-last.log`，`RESULT: PASS`，`EXIT=0`） |
| `d12-ui-run` | 18/18 PASS（`artifacts/m1/d12-reg-d12-ui-run.log`） |
| `d10-overlay-run` / `d11-audio-run` | 19/19 / 30/30 |
| `numeric-baseline` / `platform-mock-run` | 18/18 / 83/83 |
| 其余专项 | d2-orbit 15/15、d2-atrium 12/12、d3 18/18、d4 16/16、d7 18/18、d8 15/15、d9 22/22、orig-scene PASS、money PASS、harness PASS |
| `scan` | 15/15 PASS；主包 1,967,894 B（1,921.8 KB）；总包 1,968,366 B；主包 4 MB 余量 2,226,410 B；2 MB 目标余量 **129,258 B** |
| 文件数 | `mainFiles=41`、`fileCount=42`（42 = 41 主包 + 1 分包 472 B）；`subFiles=[subpackages/expedition/game.js 472]` |
| 备份/临时 | `find minigame -name "*.bak*"` 空 |
| 文档版本 | M0 v1.19（`grep -c "v1.19" docs/M0-技术验证报告.md` = 1，头部）；方案「文档版本」v1.4，含 3 处「（当前 v1.19）」（第 5/7/649 行）；方案旧名/旧标记不要乱改 |
| 预览码 | 12:31 最新（main 3,920,389 / total 3,920,920 / 分包 531 / QR 47,356 B）；本轮不重生成 |

### 3.2 关键文件基线（只读断言用）

见 §1.4 表。数字来源：`stat -f '%z'`、`shasum -a 256 | cut -c1-16`（2026-12-27 14:00 左右复核）。

### 3.3 预算与门禁硬顶（D13 必须保持全部 PASS；不得修改这些测试）

- **`d10-overlay-run.mjs` `budget.sizes`（L463–473，基线为 D9 备份）** 硬顶：`overlay ≤ 22,528`、`orig-host ≤ 10,916`、`ui-layer ≤ 275,667`、`ui-i18n ≤ 46,917`、`venue ≤ 61,167`、`bundle ≤ 377,008`、六项合计增量 ≤ 61,440 且每项 `!== 0`。
- **`d11-audio-run.mjs` `budget.d11`（L484–495）** 上限：`audio ≤ 13,000`、`haptics ≤ 2,400`、`settings ≤ 3,800`、`venue ≤ 62,500`、`ui ≤ 287,800`、`i18n ≤ 47,200`、`bundle ≤ 376,700`、正向增量 ≤ 40,000、`scan` pass、`headroom ≥ 90,000`。
- **`d12-ui-run.mjs`**：`budget.d12`（theme ≤ 5,200、ui ≤ 275,500、inc ≤ 21,000）+ `scan.state` 精确断言（见 §2.2 第 1 条；`headroom ≥ 118,000`）。
- **`scan.mjs` 规则（实测，D13 评估分包可行性的依据）**：
  1. `mainFiles = files.filter(f => !isSub(f.rel))`；`isSub(rel)` 判断是否以 `game.json.subpackages[].root` 开头；`mainBytes = mainFiles 之和`，`totalBytes = 全部文件之和`；
  2. `pkg.mainLe4MB`（4,194,304 硬门禁）、`pkg.totalLe30MB`、`pkg.mainTargetLe2MB`（2,097,152，**warnOnly 但项目约定必须 PASS**）；
  3. `cfg.gameJson`：`game.json` 需至少有 1 个 `subpackages`；`cfg.subpackageEntries`：每个分包 `root/game.js` 必须存在；
  4. **eval**：`files.filter(f => /\.js$/.test(f.rel))` → **含分包**；自有代码 `new Function` / `eval(` / `Function(` / 字符串 `setTimeout/setInterval` 必须 0；3 个 vendor 文件有锁定计数（`libs/pixi.min.js` newFunction 5、`libs/unsafe-eval.js` 1、`libs/pixi-perf.js` 0）；
  5. **dom**：`files.filter(f => /\.js$/.test(f.rel) && !f.rel.startsWith('libs/') && !isSub(f.rel))` → **跳过分包**；仅 `js/platform/env.js` 白名单；禁 `document.` / `localStorage` / `.innerHTML` / `querySelector(All)` / `getComputedStyle` / `new Image` / `window.`；
  6. **money**：`/^(js|subpackages)\//` 的 `.js`（除 `js/core/money.js` 与 `js/orig/bundle.js` 豁免）→ **含分包**；禁 `'$'`/`"$"` 字面量、`¥￥`、字符串里的 `元/万/亿`、`toFixed(`（记录不判 FAIL 但需报告）；
  7. **assets**：全部文件（除 libs）禁 `woff2|woff|ttf|otf|ogg|m4a|mp3|wav|png|jpg|jpeg|gif|webp` → **含分包**；
  8. **brand**：`js|json|html|txt`（除 libs）禁 `chakra|jetbrains|idle rocket|launchpad|firebase|oc-native|cordova|launchpad.save|adcolony|applovin` → **含分包**；仅 `ip.pixiLicensePresent` 查 `libs/pixi-LICENSE.txt`。
- 结论：**D13 不动 `minigame/`，则以上全部保持现状（PASS）**；任何「顺手加个文件试试」都会破坏 `d12-ui-run`。

### 3.4 现有分包

`minigame/game.json` 仅 1 个分包：`{ "name": "expedition", "root": "subpackages/expedition/" }`；`minigame/subpackages/expedition/game.js`（472 B）为 M0 示例：`G.__spikeSub = { name:'expedition', title:'远征集结', level:3, items:['星图残片','补给舱'], loadedAt: Date.now() }`；入口注释写「由 `wx.loadSubpackage({ name: 'expedition' })` 下载并自动执行……真实玩法分包在 M1+ 迁移」。该分包当前未被业务代码使用（`grep` 可证）。

---

## 4. 探测事实

> 时点：2026-12-27 14:00–14:20 只读抽查。**这些是起点，不是结论**；接手后逐项按 §4.2 复核，结果写进 D13 报告 §1 与 §3。

### 4.1 已核实（可直接引用，仍需复核一遍）

#### 4.1.1 原版参考与规模

- `IRL/main/assets/public` 下：`src/**/*.js` = **134** 个；public 全树 `*.js` = **232** 个；`index.html` 中 `<script src="...js">` = **198** 个。
- `src/tiers/` 整个目录 = **14 个文件、437,830 B**：
  `board.js 3,283`、`board/sim.js 22,656`、`board/ui.js 24,400`、`chip.js 4,321`、`chips-board.js 83,152`、`chips.js 19,441`、`hall.js 36,614`、`net.js 42,274`、`process.js 43,163`、`qtwists.js 33,432`、`quantum.js 8,724`、`rack.js 71,036`、`row.js 22,796`、`row/sim.js 22,538`。
- `src/ui/*.js` = 12 文件、92,186 B；`src/ladder/{config,rules,ui}.js` = 336 + 1,555 + 12,951 = 14,842 B。
- `src/scene/*.js`（含 tier1 场景）：`core.js 24,007`、`draw.js 3,494`、`launch.js 97,512`、`agents.js 6,688`、`frame.js 11,609`、`fx.js 8,196`、`chip.js 94,066`、`board.js 35,486`、`row.js 33,035`、`hall.js 28,722`（`src/tiers` + `src/scene` 合计 966,555 B）。

#### 4.1.2 D9 清单核实与「不完整」的发现

D9 报告 §8 的 10 文件合计 **386,753 B**（逐项核实成立）：
`tiers/board.js 3,283`、`tiers/rack.js 71,036`、`tiers/row.js 22,796`、`tiers/hall.js 36,614`、`tiers/chips.js 19,441`、`tiers/net.js 42,274`、`scene/chip.js 94,066`、`scene/board.js 35,486`、`scene/row.js 33,035`、`scene/hall.js 28,722`。

**但作为闭包它不完整**（任务书已实测）：
- `src/tiers/board/sim.js` **22,656**、`src/tiers/board/ui.js` **24,400**、`src/tiers/row/sim.js` **22,538** —— 不在 D9 清单；`board/sim.js`/`board/ui.js` 是 `OCBoard` 的 sim/ui（`board.js` 的 `tryRegister()` 等 `s.createSim / s.tierSpec / s.sceneReady / s.uiReady / OCG.scenes.board`），`row/sim.js` 是 `OCG.row.createSim` 的来源（`row.js` 开头 `if(!f||!f.createSim){console.warn("ROW: src/tiers/row/sim.js must load before src/tiers/row.js");return}`）。→ 三者是否必需由 §5.2 逐项论证。
- 其它高站相关候选（不在 D9 清单、不在现 bundle）：`tiers/chips-board.js 83,152`、`tiers/process.js 43,163`、`tiers/qtwists.js 33,432`、`tiers/quantum.js 8,724`、`event/board.js 5,899`、`agency/net.js 11,391`、`rocket/globe.js 42,950`、`rocket/starmap.js 17,286`、`rocket/altcam.js 12,397`、`rocket/altmap.js 22,027`、`rocket/flight.js 69,906`、`cards.js 48,351`、`prestige.js 34,840`。
- 上述 16 个新增候选合计 **503,112 B**；与 D9 清单简单相加 889,865 B（**不能直接当闭包**，哪些进闭包由 B 阶段判定）。

#### 4.1.3 关键机制原文（均已核实，节点索引供复核）

1. `src/registry.js`（2,013 B，全文很短，建议报告引用其关键三行）：
   - `s.registerTier=function(e,t){… return t.def?ZOOM.tiers[e]=t.def:t.def=ZOOM.tiers[e]||null,s.tiers[e]=t,c=r(),t}`；
   - `s.sceneOf=function(e){const t=s.tiers[e],n=t&&t.scene;return n&&(typeof n=="string"?s.scenes[n]:n)||s.scenes.chip}`；
   - 另有 `registerScene/registerTab/registerCard/tierTabs/tabOf/clientsOf/chipTier/twistOf/simHooksOf/specOf/jobsOf/statusOf`。
2. `src/config.js` 的 `ZOOM.tiers` 只定义 3 个键：`1 CAROUSEL/CAROUSEL (style venue)`、`2 BOARD/BOARD-01`、`3 RACK/RACK-01`（键 1 的 def 约 850 B、2 约 450 B、3 约 2.3 KB；整段 `tiers:{…}` 约 1,722 B）。**键 4 ROW、5 HALL 的 def 只在模块里**（`row.js` 的 `name:"ROW",rig:"ROW-01"`；`hall.js` 的 `name:"HALL",rig:"HALL-01"`；`rack.js` 有 `name:"RACK",rig:"RACK-01"`）。
3. `src/tiers/board.js`（3,283 B）：`OCG.registerTier(2,{id:"board",scene:"chip",tabs:["compute","thermal","ingress"],clients:()=>fu.clientsByTier&&fu.clientsByTier[2]||ZOOM.tierClients[2],twist:null});` 并定义 `s.BOARD` 与 `s.tierSpec`；末尾 `s.tryRegister=function(){return s.full||!s.createSim||!s.tierSpec||!s.sceneReady||!(OCG.scenes&&OCG.scenes.board)||!s.uiReady?!1:(OCG.registerTier(2,s.tierSpec()),s.full=!0,!0)},s.tryRegister()`。**注意**：`registerTier(2,…)` 在文件开头被调用一次（传简化对象、`def` 缺省 → `t.def?…:t.def=ZOOM.tiers[e]||null` 走「不回写 def」分支），末尾就绪后再 `registerTier(2,s.tierSpec())` 真正落 def。—— 评估必须解释这两次调用与就绪契约。
4. `src/tiers/rack.js`（71,036 B）：`registerTier(3,{id:"rack",def:Me,scene:xt||"chip",tabs:[…4 个…],clients:mt,twist:Fe,spec:g.spec,jobs:g.sizes,statuses:…})`；含 1 处 `registerScene`。
5. `src/tiers/row.js`（22,796 B）：`const x=4`，`registerTier(x,{id:"row",def:{name:"ROW",rig:"ROW-01",maxUnits:4,style:"row",unitWord:"RACK",unitShort:"R",unitsTag:"racks in row",…}})`；开头依赖 `OCG.row.createSim`（来自 `row/sim.js`）。
6. `src/tiers/hall.js`（36,614 B）：`registerTier(5,{id:"hall",def:Ze,scene:"hall",tabs:et,clients:Qe,twist:tt,spec:{cores:12,clock:12,cooling:8,power:3},jobs:H,statuses:at,displayScale:!0,…})`；含 1 处 `registerScene`；含 `const M=()=>el.tier===5&&OCG.ladder!=="chips"`。
7. `src/scene/{board,chip,row,hall}.js` 各有 **1 处 `registerScene`**；`src/tiers/chip.js`（在包、4,321 B）开头 `OCG.VENUE=!0; for(const a of ZOOM.tabs)OCG.registerTab(a);` 等，并含 `registerTier(1,{id:"cinema",scene:"venue",tabs:OCG.venueTabs(1…)…})`。
8. `src/tiers/chips.js`（19,441 B，**不在现 bundle**）：顶部 `const se=(()=>{if(typeof window.__OC_LADDER=="string")return window.__OC_LADDER;try{const e=new URLSearchParams(location.search).get("oc_ladder");return e||localStorage.getItem("oc.latch.ladder")||""}catch{return""}})();OCG.ladder=se==="sites"?"sites":"chips";`，并读档 `ZOOM.saveKey` 的 `ladderMode`（或 `meta.chips`）做迁移。→ **无参数/无存储时默认 `chips`**；`sites` 需显式 `?oc_ladder=sites` 或 `ladderMode="sites"`。
9. `src/game.js`（20,596 B）：
   - `function moveUp(e,t){const n=t||el.tier+1;if(!ZOOM.tiers[n]||n<=el.tier)return!1;… if(!t&&!qu())return!1; …}`；
   - `function qu(){return!!ZOOM.tiers[el.tier+1]&&Uu()&&Wu()}`；
   - `moveUp` 长度约 1,959 字符（D9 记录），函数体还用到 `el.carry`、`TG()`、`el.sim.state.cash/tpsEMA/units`、`el.prevRig`、`el.T.rig`、`OG()` 等（评估需列全）。
10. 现 bundle（`minigame/js/orig/bundle.js`，376,554 B，66 补丁，25 源文件）：
    - `build-orig.mjs` 的 `FILES`（L32–39，25 项）：含 `src/tiers/chip.js`，**不含** `tiers/chips.js`、任何 `tiers/{board,rack,row,hall}.js`、`scene/{chip,board,row,hall}.js`、`rocket/{globe,starmap,flight,altcam,altmap}.js`；注释原文：「去掉 src/scene/chip.js（chip 场景，非必需）与全部 UI/网络/统计脚本」「ladder.js 必须保留…；tiers/chip.js 必须保留（否则 sceneOf(1) 回退 chip）」。
    - `OH.api`（`build-orig.mjs` exportTail，L485–508）导出：`el, ig, OCG, ZOOM, Qm, mg, ug, yg, ou, xS, Lg, WI, au, cC, zg, tick, save, load, iy, Gy, Ay, wu, Ny, XM, $M, rM, Um, Gm, Zf, Mm, jf, oS, hS, runOffline, Bf, Bu, Au, eF, Du, _u, Ku, Yu, qu, lf, incomeAvg, Ru, cS, Tu, cO, moveUp, hC, getQ`。
    - bundle 内 `wu()`（约 index 178,644 起）为 `vu()` 归一 + 白名单拷贝（`gems/mods/ent/boosts/flags/shopSeenDay/worldSeenDay/settings/userId/reliability/orbitCal/…`）——**`tier` 是否在其白名单、`el.tier` 存档是否保留必须核查并在报告写结论**。
    - bundle 中 `moveUp` 出现 12 次、`ZOOM.tiers` 31 次、`registerTier` 2 次、`sceneOf` 5 次、`OCG.star` 8 次、`chipsApi` 10 次、`tier` 190 次（仅字符串计数，供对照）。
11. 原版入口与两套 ladder 的逆向结论（`irl/reports/00-…逆向分析总报告.md` 第 121–139 行）：
    - 「`src/tiers/chips.js` 顶部决定 `OCG.ladder = (URL ?oc_ladder= | localStorage oc.latch.ladder) === "sites" ? "sites" : "chips"`」；
    - 「`chips`（**默认回落值**）：Tier 2..N 全部是 Tier 1 场馆的克隆（`scale:30, wattScale:1`）……`sites`：真正的阶梯：Tier1 场馆 → Tier2 BOARD → Tier3 RACK → …」；
    - 「`sites` 专属模块（rocket/*、starmap、altmap、flight）在 `index.html` 中均已加载，运行时按 ladder 分支启用」；
    - 「`tiers/board`、`rack`、`row`、`hall`、`quantum`、`process`、`qtwists` 多为后续产品阶梯的模拟/UI 模块，当前入口只装配主路径与 chips 地图，不能视为同时运行」。
12. 原版 `index.html` 实测（`src="…js"` 列表，198 项）：**不含** `src/tiers/{board,rack,row,hall}.js`、`src/scene/{board,row,hall}.js`、`src/tiers/board/sim.js`、`src/tiers/board/ui.js`、`src/tiers/row/sim.js`、`src/tiers/{process,qtwists,quantum}.js`；**含** `src/tiers/chip.js`（序 41）、`src/tiers/chips.js`（54）、`src/tiers/net.js`（55）、`src/tiers/chips-board.js`（58）、`src/scene/chip.js`（24）、`src/rocket/{globe(59),starmap(60),height(61),altcam(62),altmap(63),flight(64)}`、`src/cards.js`（42）、`src/prestige.js`（43）、`src/host.js`（47）、`src/event/board.js`（87）、`src/agency/net.js`（102）等；`src/tiers/row.js` 是唯一在源码里提到 `src/tiers/row/sim.js` 的文件（告警字符串）。
13. 高站候选模块 DOM/BOM 触点粗测（`document.`/`window.`/`localStorage`/`querySelector(All)`/`.innerHTML`/`getComputedStyle`/`createElement`/`navigator`/`location`/`URLSearchParams`/`setTimeout(` 计数之和；**粗测，最终以 probe 的 `domAudit` 为准**）：

| 模块 | B | DOM 粗计 | 备注 |
|---|---:|---:|---|
| `tiers/board.js` | 3,283 | 3 | `window.`×3 |
| `tiers/rack.js` | 71,036 | 17 | `document.`×5、`innerHTML`×4、`createElement`×4 等 |
| `tiers/row.js` | 22,796 | 11 | `document.`×3、`window.`×3 等 |
| `tiers/hall.js` | 36,614 | 24 | `querySelector`×8、`OCG.ladder`×1 |
| `tiers/chips.js` | 19,441 | 14 | `localStorage`×6、`URLSearchParams`×2、`OCG.ladder`×4 |
| `tiers/net.js` | 42,274 | 3 | `OCG.ladder`×1 |
| `tiers/chips-board.js` | 83,152 | 91 | `document.`×26、`querySelector`×31、`createElement`×21、`OCG.ladder`×1 |
| `tiers/process.js` | 43,163 | 6 | `OCG.ladder`×1 |
| `tiers/qtwists.js` | 33,432 | 0 | `OCG.ladder`×1 |
| `tiers/quantum.js` | 8,724 | 9 | `localStorage`×4 |
| `scene/board.js` | 35,486 | 9 | |
| `scene/row.js` | 33,035 | 7 | |
| `scene/hall.js` | 28,722 | 7 | |
| `scene/chip.js` | 94,066 | 7 | |
| `rocket/globe.js` | 42,950 | 41 | `querySelector`×20 |
| `rocket/starmap.js` | 17,286 | 36 | `document.`×16、`querySelector`×7 |
| `rocket/flight.js` | 69,906 | 61 | `querySelector`×17、`createElement`×11 |
| `event/board.js` | 5,899 | 8 | |
| `agency/net.js` | 11,391 | 21 | `window.`×7、`navigator`×2 |

14. 高站承载的粗投影（供核对；**最终数字以报告与 probe 复算为准**）：
    - 现 `mainBytes=1,967,894`；`+ D9 清单 386,753` = 2,354,647 → 超 2 MB（2,097,152）**257,495 B**；
    - `+ D9 + 16 新增候选（503,112）` = 2,857,759 → 超 2 MB **760,607 B**，但仍小于 4,194,304（4 MB 余量 1,336,545 B，未计桥接/补丁/UI 重写）；
    - 若全部进分包（新建或复用 `expedition`）：`mainBytes` 不变（详见 §5.3 假设），`totalBytes` = 1,968,366 + 分包字节（≪ 30 MB 上限）。
15. 微信小游戏分包（`wx.loadSubpackage`、分包 `game.js` 自动执行、分包 `require` 路径、跨包全局 `GameGlobal`、单分包/总包平台上限）**未在本仓库实测**：凡报告涉及处必须标注「假设，待 devtools/真机验证」，只在有仓库证据时写「仓库证据」。

### 4.2 待复核（动手前先做，写进 D13 报告 §1）

1. `index.html` 脚本清单（数量 198、是否含各高站文件）与 `02-recovered-webapp/assets/public/index.html` 是否一致（先 `diff -q` 两份文件，再决定是否合并引用）；`irl/dist/stage/…/01-reports/`、`README.md`、`tools/shot` 里有没有别的加载说明/截图能证明原版是否跑过 BOARD/RACK。
2. `OCG.ladder` 在参考包默认值（`chips`）与 `?oc_ladder=sites` 时的实际装配差异：`sites` 下哪些模块会启用/哪些因缺装配而不跑；`tiers/board.js` 等是否根本没有被任何入口加载（grep `tiers/board`、`board.js`、`load`、`script` 等全 `irl/` 与两份 index.html）。
3. `ZOOM.tiers` 运行时注册后的键集（`1..3` 来自 config；`4/5` 来自 row/hall 是否执行；`OCG.tiers` 注册键）；`OCG.scenes` 在现包/参考包注册了哪些（`scene/chip.js` 未进现包 → `OCG.sceneOf(2)` 返回 `s.scenes.chip`=未注册 → 与 D9「`sceneOf(2)` 为 null」对齐）。
4. `tiers/board.js` 的 `s.tierSpec / s.createSim / s.sceneReady / s.uiReady` 分别由谁赋值（`board/sim.js` 的 `s.createSim`？`board/ui.js` 的 `s.uiReady`？`scene/board.js` 的 `s.sceneReady`？`s.tierSpec` 在 `board.js` 内？）与赋值顺序。
5. `rocket/starmap.js`/`globe.js` 依赖 `OCG.chipsApi && OCG.netApi`（`if(!ZOOM.rocketTabs||!ZOOM.systems||!OCG.chipsApi||!OCG.netApi)return;`）在参考包的真实状态——`OCG.star` 与 `chips` ladder 的耦合关系。
6. `el.tier`/`prevRig`/`carry`/`ladderMode` 在 `save()`/`wu()`/`load()` 中的实际保留情况；`venue.js`/`ui-layer.js` 的 `buildModel`/`snapshot` 对 `el.tier` 的现有读取与假设（只读 grep，不改）。
7. 现 bundle 66 补丁是否含与高站冲突/可复用的条目（如 `wu()` 白名单、`Tu()`、`OCG.alt` 接线、`OH.api` 导出）——列出与高站接入相关的已有接缝清单。
8. 复核 386,753/437,830/503,112 等数字与 `src/ui`（12/92,186）、`src/ladder`（3/14,842）实测；确认 `find minigame -name "*.bak*"` 为空；确认 `docs/D12-M2界面精修报告.md` §8 原文（用于 §1 依据）。
9. `reports/E-progression-quests.md` §0 表里写 `sites` 是「默认回落值之一」、而 `00-总报告` 写 `chips`（默认回落值）——两处口径不一致，必须以源码原文（`chips.js` 的 `se==="sites"?"sites":"chips"`）为准并在报告里指出（引用两处原文）。

---

## 5. 评估方案（按顺序 A → B → C → D → E；每步产出直接进报告与 probe 断言）

### 5.1 A — 基线核对（只读）

1. 跑 `node scripts/verify/scan.mjs`（会重写 `artifacts/m0/scan-report.json` 的 `generatedAt`，数值应不变：15/15、main 1,967,894、total 1,968,366、headroom 129,258、mainFiles 41、fileCount 42）。
2. 记录 §1.4 表的 bytes + sha256 前 16（`stat -f '%z'`、`shasum -a 256 | cut -c1-16`）。
3. `find minigame -name "*.bak*"` 应为空；列出 `minigame` 全部文件集合与 D12 基线一致（41 主包 + 1 分包）。
4. 记录 `git` 不可用（本仓非 git，无回滚）——所以**不要**在 `minigame/` 做任何试探性写入。

### 5.2 B — 闭包与状态审计（核心）

**B1 tier2–5 逐档表**（每档一行组）：
- 档位 / 名称 / `ZOOM.tiers` 来源 / 注册文件与 `registerTier(n,…)` 调用形态（含 `board.js` 两次调用的解释）/ `scene` 名与 `registerScene` 文件 / sim/ui 子文件 / 就绪门控（`tryRegister` 等）/ 依赖的全局符号（按原文提取）/ 最小文件集与字节。
- tier1 现状对照：现 bundle 中 tier1 注册链（`tiers/chip.js` + `config.js` 的 `ZOOM.tiers[1]`）与 `OCG.VENUE`、`venue.js` 的关系，说明为什么现在 `moveUp` 会崩（`qu()` 为 false？`sceneOf(2)` 为空？两说都要按证据写清）。

**B2 两条世界线**：
- `sites`：tier1 CAROUSEL → tier2 BOARD → tier3 RACK → tier4 ROW → tier5 HALL；`rocket/*` 属于 sites 专属。
- `chips`：默认回落；`tiers/chips.js` 把 tier 2..n 注册为 chip tier（rig `CHIP-xx`），`chips-board.js` 接管 `#chipBoard` 全屏地图；`net/process/qtwists/quantum/chips-board` 以 `OCG.ladder` 门控。
- 判定：哪些模块**只属于 chips 线**（不该算「高站 tier2–5 闭包」）、哪些是共享/依赖、`chips` 线是否应单列为「非本轮高站范围」。
- 回答：**参考包在默认入口与 `?oc_ladder=sites` 下，sites 梯 tier2–5 到底能不能到达/是否装配**；结合 `index.html` 不加载高站模块 + `reports/00` 的说法 +（如存在）`09-游戏界面图解.md` 的实测截图，给出证据链与结论，并区分「证据」与「推断」。

**B3 周边模块判定表**（逐项 verdict：必需 / 条件必需 / 无关 / 待证 + 一行依据）：`ui/*.js`（12 个）、`cards.js`、`prestige.js`、`host.js`、`event/board.js`、`agency/net.js`、`rocket/{globe,starmap,altcam,altmap,flight}.js`、`ladder/*`、`scene/chip.js`、`scene/{board,row,hall}.js`、`tiers/board/{sim,ui}.js`、`tiers/row/sim.js`、`tiers/{chips,net,chips-board,process,qtwists,quantum}.js`。方法：静态引用（`grep` 精确符号/文件名） + 就绪契约 + 逆向报告交叉验证；不可凭感觉。

**B4 输出结构**（写进报告 §3 与 `artifacts/d13/d13-highstation-report.json` 的 `closure`）：
```
closure = {
  d9List: [{ file, bytes, inBundle:false, inIndexHtml:false }, …],        // 10 项合计 386,753
  additions: [{ file, bytes, why, verdict }, …],                          // 至少含 board/sim、board/ui、row/sim + chips 线 + 周边
  tiers: { "2": { files:[…], bytes:N, sceneFiles:[…], minSet:[…] }, "3": …, "4": …, "5": … },
  shared: [{ file, bytes, usedBy:[…] }, …],
  excluded: [{ file, bytes, reason }, …],
  totals: { d9:386753, additions:N, closureAll:N, minTier2:N, minTier2to5:N }
}
```
`totals` 的每个数字必须与 `tiers/minSet` 求和一致（probe 会复算）。

**B5 D9 口径更正**：在报告里用一小节明确写「D9 §8 的 386,753 B 是 10 个核心文件，不含 board/sim、board/ui、row/sim、chips 线其余文件与周边；新口径为 X B（闭包）/ Y B（tier2 最小集）」；并提醒 D9 报告将追加 D13 注记（§9）。

### 5.3 C — 包体与分包承载可行性

**C1 算术推演**（每个方案写清公式、代入值、结论）：

| 方案 | 承载 | `mainBytes` 预测 | `totalBytes` 预测 | 2 MB 目标 | 4 MB 硬门禁 | 备注 |
|---|---|---|---|---:|---:|---|
| I | 闭包全部并入主包（高站 bundle 进 main） | 1,967,894 + 闭包 + 桥接估 | 同左 + 472 | 超 X B | 余 Y B | 不含 UI 重写；桥接/补丁字节给区间 |
| II | 闭包进分包（新建或复用 `expedition`） | 1,967,894 + 主包桥接估（可能为 0） | 1,968,366 + 分包字节 + 桥接 | 视主包桥接 | 余 Z B | 分包字节不计入 `mainBytes`（scan 规则） |
| III | 仅 tier2 最小集进主包 | 1,967,894 + tier2 闭包 + 桥接估 | 同左 + 472 | 判定 | 判定 | 最小可跑口径 |
| IV | 仅 tier2 最小集进分包 | 1,967,894 + 桥接估 | 1,968,366 + tier2 分包 + 桥接 | 判定 | 判定 | |

- 必须同时说明：主包桥接若需要改 `orig-host.js`/`venue.js`（现 `orig-host` 距 d10 硬顶仅剩 2,373 B、`venue` 剩 6,178 B、`bundle` 剩 454 B），**即便走分包，主包也几乎没有字节余量**——这是关键约束，必须在报告里点明（数字按 §3.3 硬顶自算）。
- 二次压缩/瘦身（如剔除无关模块、压缩注释、共用 chunk）若提出，须标注为「估算/未验证」，不做实现。

**C2 分包机制**：
- 写清「仓库证据」：scan 的分包计量与跳过 dom 规则（§3.3）、`game.json` 现有分包与 `game.js` 入口、`wx.loadSubpackage` 仅出现在 `subpackages/expedition/game.js` 注释与 M0 harness 中（以 `grep` 实证为准）。
- 写清「假设（待 devtools/真机验证）」：分包下载触发、分包 `game.js` 是否自动执行、主包 `require` 分包模块的路径/时序、跨包访问 `GameGlobal`、分包大小上限与主包合计上限。
- 关键架构问题：现 `bundle.js` 是单个 IIFE 闭包，内部符号（`ZOOM/el/OCG/OC/window` 补丁目标、顶层短函数）外部不可见；若高站 bundle 放分包，必须把所需符号经 `OH.api`/`GameGlobal` 显式桥出（现有 `OH.api` 有 `el/OCG/ZOOM/qu/moveUp/cO` 等，列出还缺的：如 `fu`、`Uu`、`Wu`、`TG`、`OG`、`Tu`、`rM`、`sM`、各 `register*` 之外的内部函数…由 D 阶段按源码引用清单确定）并给出预估新增字节与改造范围（只评估）。

**C3 结论**：在现门禁与 2 MB 目标下，哪个方案「可行/有条件可行/不可行」，各自的前提（如主包改哪些文件、是否改 `build-orig.mjs`、是否需要把 bundle 拆成两份、是否破坏 d10 硬顶）。

### 5.4 D — 桥接/运行时/UI/存档/数值/回归面

**D1 迁站链与存档**：`moveUp`/`qu`/`Uu`/`Wu` 的源码级梳理；`el.tier` 的读写点（`game.js`/`save.js`/`wu()`/`venue.js`/`ui-layer.js` 只读 grep）；结论：存档目前能否保存 tier>1、`wu()` 是否需要新补丁、`Th()`/`Tu()` 等重算函数是否需要在迁站后调用。

**D2 桥接债**：用 probe 的 `domAudit` 产出每个候选文件的 DOM/BOM 触点分类计数，并换算为「需要 GLOBAL_PATCHES/精确补丁/OH 桥的水位」；列出可能需要的 `OH` 新桥点（`OH.storage`/`OH.css`/`OH.ovHtml`/`OH.ovHit` 等现有是否覆盖高站场景；`OH.api` 需新增哪些导出）。

**D3 UI 债**：把「原版高站 = Pixi 场景（`scene/*.js`）+ DOM UI（`tiers/*` 内联 DOM、`ui/*.js`）」拆开；列出必须重写的界面清单（BOARD 的 compute/thermal/ingress/gpus 页签、升级卡、迁站条、HALL/ROW/RACK 的页签与卡片等——按源码原文列，不编造），标注「估算界面数/行数」；给与现有 `ui-layer.js`（五页签、卡片、商店/订单/科研/星图/回收场/观景台/星轨/设置面板）的对接点与潜在冲突（如导航是 tier1 五页签，高站页签是 `compute/thermal/ingress/…`，是否要新增页签体系）。

**D4 数值与回归面**：层级缩放 `rM=30^(tier-1)`、`sM=10^(tier-1)`、`ZOOM.site.scale=30`、`wattScale=10`；高站经济与 `cO`（航程/里程碑）、`OCG.alt`、`Nu()`（收入倍率）、`Tu()` 的关系；`numeric-baseline.mjs`（18/18，固定时钟四场景）会被哪些改动打破、是否需要新 golden；`D2/D3/D4/D9` 的既有契约（`OCG.orbitCal`/`reliability`/`recovery`/`altitude`、`wu()` 白名单、`ad` 冷却、插屏「tier2 首次触发」逻辑——注意逆向报告提到「首次插屏 600 s 或 tier 2」，说明原版广告逻辑已引用 tier）是否受影响。全部为「只读推断 + 标注需实现时验证」。

**D5 可选只读干跑实验（有边界、限时）**：
- 目的：用最小成本验证 B1 的静态结论（如：把 `board.js + board/sim.js + board/ui.js + scene/board.js` 按候选顺序在 Node `vm` 里加载到一个最小 `sandbox`（提供 `window/globalThis/OCG/el/ZOOM/OH` 桩与 `console`），观察 `OCG.tiers[2]` 是否注册、`tryRegister` 卡在哪个条件、`moveUp` 是否可调用）。
- 边界：只写 `experiments/d13/`（新目录，可留可清理——清理只用 `mavis-trash` 且仅限自己新建的临时文件）与 `artifacts/d13/dryrun.json`；**绝不写 `minigame/`**、不生成进包 bundle、不改 `irl/` 参考目录；不追求跑通完整玩法/渲染；**限时 60–90 分钟**，失败/卡住即记录「首个失败点 + 缺失符号列表」为结论，不继续硬啃。
- 产出：`artifacts/d13/dryrun.json`（若做）内容 `{attempted:[files…], order:[…], stubs:[…], firstError:{file,message}, registeredTiers:[…], tryRegister:{board:…}, moveUpProbe:{ok,reason}, elapsedMs}`；报告 §5 引用它，标「实验性、非最终结论」。

### 5.5 E — 决策矩阵与工作量估算

**E1 路线矩阵**（报告 §6；每行都要有数字或区间 + 依据 + 风险；人日口径对齐方案 §12「2 人队 / 精修档」或明确标注单人）：

| 路线 | 内容 | 新增字节（闭包/桥接/UI/补丁，估算区间） | 人日（估算区间） | 对 2 MB/门禁 | 对数值/回归 | 风险 | 结论 |
|---|---|---|---|---|---|---|---|
| A1 | 仅 tier2 BOARD（最小可迁站+可玩） | … | … | … | … | … | … |
| A2 | tier2–5 全做（sites 梯） | … | … | … | … | … | … |
| B | 自研简化高站（不做原版模块接入） | … | … | … | … | … | … |
| C | 维持单站（现状） | 0 | 0 | 现状 PASS | 0 | 最低 | … |

- 若 B2 判定「参考包未装配 sites 高站 / 原版实际未运行 tier2–5」，必须把该事实作为「A1/A2 的还原度收益」依据写清：接高站不是「还原已存在内容」而是「补齐未装配模块」，风险与价值评估要相应调整。
- 「chips ladder」按 B2 结论决定是否单列一行（它可能是原版默认线，但与「高站 tier2–5」不是同一内容；若可能值得做，也只写评估，不改变本轮只读）。

**E2 推荐与 D14 建议**：
- 推荐 1 条路线并写清前提（如「须在用户真机统一验证通过后再启动」「若启动先 A1，验收后再评估 A2」等，由证据决定，不预设结论）；
- 给 D14 候选 2–3 条（例如：真机统一验证窗口 / 若 A1 被批准则 tier2 实现任务书 / 真实广告位与云存档代码侧收尾 / D4 美术补完），并说明依赖（用户扫码 / 用户凭据 / 无需依赖）。
- 估算纪律：每个数字带假设与算式；无依据时给区间并写「不确定性来源」（如「未做干跑，桥接补丁字节按 DOM 触点数 × 经验系数估算」）；不把区间中值写成承诺。

---

## 6. 测试与证据：`scripts/verify/d13-highstation-probe.mjs`

### 6.1 定位与纪律

- Node ESM（与 `scripts/verify/d9-altitude-run.mjs`、`d12-ui-run.mjs` 风格一致）；只读仓库文件 + 只读原版参考目录；**不调用 `scan.mjs`**、不写 `minigame/`、不写 `artifacts/m0/scan-report.json`、不写 `artifacts/m1/*` 以外的地方（只写 `artifacts/d13/d13-highstation-report.json`，可另写 `artifacts/d13/dryrun.json` 由干跑脚本产出）。
- 硬编码默认路径并支持环境变量覆盖：
  - `ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')`
  - `IRL_PUBLIC = process.env.IRL_PUBLIC || '/Users/gary/Documents/deepseek-harness/default-workspace/irl/main/assets/public'`
  - `IRL_REPORTS = process.env.IRL_REPORTS || '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports'`
- 输出：每条 check 打印 `[PASS] name` / `[FAIL] name`，末尾 `checks: n/n PASS  RESULT: PASS|FAIL`，退出码 0/1；JSON 落盘 `artifacts/d13/d13-highstation-report.json`（自动 `mkdirSync(recursive:true)`）。

### 6.2 样式骨架（可直接起手，检查项按 §6.3 补齐）

```js
#!/usr/bin/env node
// D13 高站 tier2–5 只读单点评估探针
// 只读：不改 minigame/**、不调 scan.mjs、不重建 bundle、不改任何既有测试/文档；只写 artifacts/d13/d13-highstation-report.json
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MINI = path.join(ROOT, 'minigame');
const IRL_PUBLIC = process.env.IRL_PUBLIC || '/Users/gary/Documents/deepseek-harness/default-workspace/irl/main/assets/public';
const IRL_REPORTS = process.env.IRL_REPORTS || '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports';
const DOCS = path.join(ROOT, 'docs');
const ART = path.join(ROOT, 'artifacts', 'd13');
const SCAN = path.join(ROOT, 'artifacts', 'm0', 'scan-report.json');
const REPORT_MD = path.join(DOCS, 'D13-高站tier2-5单点评估报告.md');

const P = (rel) => path.join(ROOT, rel);
const bytes = (abs) => fs.statSync(abs).size;
const sha16 = (abs) => crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex').slice(0, 16);
const txt = (abs) => fs.readFileSync(abs, 'utf8');
const exists = (abs) => fs.existsSync(abs);
const countOf = (s, needle) => s.split(needle).length - 1;

const report = { generatedAt: new Date().toISOString(), checks: [] };
const checks = [];
function mkCheck(name, ok, detail) {
  checks.push({ name, ok: !!ok, detail });
  console.log((ok ? '[PASS] ' : '[FAIL] ') + name);
}

// ---- 1 baseline.minigameHashes：minigame 关键文件与 3 个脚本必须与 D12 收尾一致（只读证明）----
{
  const BASE = [
    ['minigame/js/stage/ui-theme.js', 2918, 'f584cd017deb26ce'],
    ['minigame/js/stage/ui-layer.js', 267540, '05bd9312f975c1ea'],
    ['minigame/js/stage/ui-i18n.js', 45456, '8db115b1cc7aec01'],
    ['minigame/js/stage/venue.js', 54989, 'f86f6c9e25064c74'],
    ['minigame/js/orig/bundle.js', 376554, '5cb86ab569d9d8a4'],
    ['minigame/js/platform/overlay.js', 20966, 'cd10ef165d3e2ddf'],
    ['minigame/js/platform/orig-host.js', 8543, '1dc047f942baaf4d'],
    ['minigame/js/platform/audio.js', 12934, '5af49fbb91b74fcd'],
    ['minigame/js/platform/haptics.js', 2294, 'f820d365152e9aa7'],
    ['minigame/js/gameplay/settings.js', 3776, '7300d4903869181c'],
    ['scripts/harness/venue.html', 23787, '1ee2b3f8114266f1'],
    ['scripts/m1/build-orig.mjs', 35919, '0a591d06486d3fb8'],
    ['scripts/verify/venue-run.mjs', 530550, '3935242d9e99fd0b'],
    ['scripts/verify/d12-ui-run.mjs', 17833, '08d60fe1e2a2a9d5'],
  ];
  const bad = [];
  for (const [rel, b, h] of BASE) {
    const abs = P(rel);
    if (!exists(abs) || bytes(abs) !== b || sha16(abs) !== h) bad.push(rel);
  }
  report.baselineHashes = { files: BASE.length, bad };
  mkCheck('baseline.minigameHashes', bad.length === 0, report.baselineHashes);
}

// ---- 2 baseline.scan：scan-report 数值与 D12 收尾一致 ----
{
  const scan = JSON.parse(txt(SCAN));
  const mg = scan.minigame || {};
  const okCount = (scan.checks || []).filter((c) => c.ok === true).length;
  const ok = scan.pass === true && okCount === 15 && (scan.checks || []).length === 15 &&
    mg.mainBytes === 1967894 && mg.totalBytes === 1968366 && mg.headroomToTargetBytes === 129258 &&
    (scan.mainFiles || []).length === 41 && mg.fileCount === 42 && (scan.subFiles || []).length === 1 &&
    scan.subFiles[0].rel === 'subpackages/expedition/game.js' && scan.subFiles[0].bytes === 472;
  report.baselineScan = { pass: scan.pass, okCount, mainBytes: mg.mainBytes, totalBytes: mg.totalBytes,
    headroom: mg.headroomToTargetBytes, mainFiles: (scan.mainFiles || []).length, fileCount: mg.fileCount, subFiles: scan.subFiles };
  mkCheck('baseline.scan', ok, report.baselineScan);
}

// ---- 3 baseline.noBak ----
{
  const walk = (dir, base = '') => { /* fs.readdirSync 递归，收集 rel */ };
  // 自行实现；断言 minigame 下无 /\.bak/ 或 .tmp/.orig 临时文件，且文件总数 = 42
  mkCheck('baseline.noBak', /* ok */ false, report.baselineNoBak = { /* … */ });
}

// ---- 4 orig.accessible：D9 10 文件逐项字节 + 合计 386,753 ----
// ---- 5 orig.extraModules：16 新增候选 + src/ui 12/92,186 + src/tiers 14/437,830 + src/ladder 3/14,842 ----
// ---- 6 orig.indexHtmlScripts：198 个 script；含/不含清单与报告一致 ----
// ---- 7 closure.tables：报告 closure 汇总与复算一致（tol 0）----
// ---- 8 tier.registry：registerTier 2/3/4/5/1、registerScene 1 处/文件、tryRegister 门控 ----
// ---- 9 ladder.facts：chips.js 原文 OCG.ladder 三元 + oc_ladder + oc.latch.ladder ----
// ---- 10 moveup.gates：moveUp 守卫原文 + qu() 原文 + bundle sceneOf 证据 ----
// ---- 11 dom.audit：18+ 文件触点分类计数（与原版文件逐项复算一致）----
// ---- 12 size.projection：公式复算（见 §6.3）----
// ---- 13 subpackage.rules：scan.mjs 文本片段 + game.json ----
// ---- 14 bundle.facts：OH.api 导出文段、registerTier/sceneOf/moveUp/OCG.star/chipsApi/netApi 计数、FILES 25 项 ----
// ---- 15 routes.matrix：报告路线矩阵/推荐/D14 建议/OCG.star 说明 ----
// ---- 16 docs.sync：报告文件+章节、M0 v1.20+第二十八阶段、方案 §4.12+§16 第 9 条+0 处 v1.19、D9/D12 注记 ----
// ---- 17 summary.allPass ----

report.pass = checks.length >= 16 && checks.every((c) => c.ok);
report.summary = { total: checks.length, pass: checks.filter((c) => c.ok).length, fail: checks.filter((c) => !c.ok).map((c) => c.name) };
fs.mkdirSync(ART, { recursive: true });
fs.writeFileSync(path.join(ART, 'd13-highstation-report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`\nchecks: ${report.summary.pass}/${report.summary.total} PASS  ` + (report.pass ? 'RESULT: PASS' : 'RESULT: FAIL'));
process.exit(report.pass ? 0 : 1);
```

> 骨架里 `baseline.noBak` 与 4–17 的 `/* … */` 是占位，实现时补齐；`countOf` 等 helper 可按需增删。**不得**在脚本里引入 `scan.mjs` 或写入 `minigame/`。

### 6.3 17 条检查清单（全部 PASS 才算 D13 PASS；退出码 0）

| # | 名称 | 断言内容（通过条件） |
|---|---|---|
| 1 | `baseline.minigameHashes` | §1.4 中带哈希的 14 个文件（10 个 `minigame/` JS + 4 个 `scripts/`，即 §6.2 骨架 `BASE` 数组）bytes 与 sha256 前 16 与表完全一致；缺文件/不一致 → FAIL |
| 2 | `baseline.scan` | `scan-report.json`：`pass===true`、15 条全 `ok`、`mainBytes===1967894`、`totalBytes===1968366`、`headroom===129258`、`mainFiles.length===41`、`fileCount===42`、`subFiles===[{rel:'subpackages/expedition/game.js',bytes:472}]` |
| 3 | `baseline.noBak` | 递归遍历 `minigame`（按 `scan.mjs` 的 `walk` 规则跳过 `.` 开头项）：无 `/\.bak/`、`.tmp`、`.orig` 等文件名；文件总数 === 42（41 主包 + 1 分包） |
| 4 | `orig.accessible` | `IRL_PUBLIC` 存在；D9 10 文件逐项存在且字节与 §4.1.2 表一致、合计 === 386753 |
| 5 | `orig.extraModules` | `board/sim.js 22656`、`board/ui.js 24400`、`row/sim.js 22538`、`chips-board.js 83152`、`process.js 43163`、`qtwists.js 33432`、`quantum.js 8724`、`event/board.js 5899`、`agency/net.js 11391`、`rocket/globe.js 42950`、`rocket/starmap.js 17286`、`rocket/altcam.js 12397`、`rocket/altmap.js 22027`、`rocket/flight.js 69906`、`cards.js 48351`、`prestige.js 34840` 全部存在且字节一致（16 项合计 503112）；`src/ui` 12 文件/92186 B；`src/tiers` 14 文件/437830 B；`src/ladder` 3 文件/14842 B |
| 6 | `orig.indexHtmlScripts` | `index.html` 的 `<script src="…js…">` 计数 === 198（在报告与 JSON 中记录所用正则）；不含清单（board/rack/row/hall 的 tiers 与 scene、board/sim、board/ui、row/sim、process/qtwists/quantum）逐项 0 次；含清单（scene/chip、tiers/chip、tiers/chips、net、chips-board、rocket/globe、rocket/starmap、rocket/altcam、rocket/altmap、rocket/flight）逐项 ≥1 次；与报告 §3 一致 |
| 7 | `closure.tables` | 报告 closure（或 JSON `report.closure`）中：`d9List` 10 项求和 386,753；`tiers` 各档 `files` 求和 === 该档 `bytes`；`totals.closureAll`/`totals.minTier2`/`totals.minTier2to5` === 对应条目求和；`additions` 至少含 `board/sim.js`、`board/ui.js`、`row/sim.js` 三项且各自带 `why` 与 `verdict` |
| 8 | `tier.registry` | 原版源码中：`board.js` 含 `registerTier(2,` 且含 `tryRegister` 与 `s.full=!0`；`rack.js` 含 `registerTier(3,`；`row.js` 含 `registerTier(` 且 `const x=4`；`hall.js` 含 `registerTier(5,`；`tiers/chip.js` 含 `registerTier(1,`；`scene/board.js|row.js|hall.js|chip.js` 各含 1 处 `registerScene(`；与报告 tierMap 一致 |
| 9 | `ladder.facts` | `tiers/chips.js` 含 `OCG.ladder=se==="sites"?"sites":"chips"`、`oc_ladder`、`oc.latch.ladder`、`window.__OC_LADDER`；统计 `OCG.ladder` 在候选模块出现次数并记录；报告 ladder 结论含「默认 chips、sites 需显式」且引用原文 |
| 10 | `moveup.gates` | `game.js` 含 `function moveUp(e,t){const n=t||el.tier+1;if(!ZOOM.tiers[n]||n<=el.tier)return!1;`（或等价原文片段）与 `function qu(){return!!ZOOM.tiers[el.tier+1]&&Uu()&&Wu()}`；`registry.js` 含 `s.sceneOf=function(e){const t=s.tiers[e],n=t&&t.scene;return n&&(typeof n=="string"?s.scenes[n]:n)||s.scenes.chip}`；报告结论与此一致（含现包 `sceneOf(2)` 的空值解释） |
| 11 | `dom.audit` | 报告 `domAudit` 覆盖 §4.1.3-13 表 19 个文件 + `tiers/board/{sim,ui}.js`、`row/sim.js`（≥22 文件），每文件给出分类计数（至少 11 类 token）与合计；probe 对其中至少 6 个文件复算并全等（0 容差）；报告 dom 总计数与复算一致 |
| 12 | `size.projection` | 报告 `projection` 字段（或 JSON `report.projection`）与公式复算一致：`allInMain = 1967894 + closureAll`；`over2MB = allInMain - 2097152`；`allInMainTotal = 1968366 + closureAll`；`allInMainHeadroom4MB = 4194304 - allInMain`；`subMain = 1967894`；`subTotal = 1968366 + subBytes`；`tier2InMain = 1967894 + minTier2`；且每个数字带 ± 桥接估算区间字段（区间可为 0 但需存在） |
| 13 | `subpackage.rules` | `scan.mjs` 文本含 `const mainFiles = files.filter((f) => !isSub(f.rel))`、`const mainBytes = mainFiles.reduce`、`!isSub(x.rel)`、`files.filter((x) => /\.js$/.test(x.rel))`、`/^(js|subpackages)\//`、`pkg.mainTargetLe2MB`、`cfg.subpackageEntries`；`game.json` 恰 1 个 `subpackages` 项 `{name:'expedition',root:'subpackages/expedition/'}` 且 `game.js` 472 B；报告 `subpackageFacts` 与之一致；报告含「假设，待 devtools/真机验证」字样（平台机制段落） |
| 14 | `bundle.facts` | `bundle.js` 含 `OH.api = {`、`el: el, ig: ig, OCG: OCG, ZOOM: ZOOM`、`cO: cO, moveUp: moveUp`、`qu: qu`；计数：`registerTier(`、`sceneOf(`、`moveUp`、`OCG.star`、`chipsApi`、`netApi` 与报告记录一致（0 容差）；`build-orig.mjs` `FILES` 数组 25 项且不含 `tiers/board.js` 等任何高站文件、含 `src/tiers/chip.js`、不含 `src/scene/chip.js`、注释含「去掉 src/scene/chip.js」 |
| 15 | `routes.matrix` | 报告 §6 含路线表（≥4 行：A1、A2、B、C；每行有字节/人日/风险/2 MB 影响/结论字段）；有明确「推荐」结论（≥1 条，带前提条件）；有「D14 建议」（≥2 条候选）；有对 `OCG.star` 后置与关系的说明；含「估算」标识 |
| 16 | `docs.sync` | ① `docs/D13-高站tier2-5单点评估报告.md` 存在且含 §0–§10 必需标题关键字（头部表、依据与复核、基线、闭包与状态、承载与包体、桥接/UI/存档/数值回归面、决策矩阵、风险、证据与复现、偏差与未做、结论与 D14 建议）；② M0 含 `v1.20`（报告版本行）且 `v1.19` 在 M0 中 0 处、含 `第二十八阶段进展（D13`；③ 方案含 `### 4.12` 与 `D13` 进度口径、含 `第 9 条`/`9. **D13 已完成` 的 §16 新条目、方案内 `v1.19` 0 处；④ `docs/D9-星图与迁站报告.md` 与 `docs/D12-M2界面精修报告.md` 各含 `后续变更（2026-12-27，D13`；⑤ `artifacts/d13/d13-highstation-report.json` 存在且 `pass===true` |
| 17 | `summary.allPass` | `checks.length >= 16`，前 16 条全 `ok`，`report.pass === true`，打印 `checks: n/n PASS  RESULT: PASS` |

> 说明：check 16 的文案匹配可做宽松（字符串包含即可），但数字断言（M0 v1.20、方案 v1.19 归零）必须严格。若方案自身的「文档版本」被人为写成 v1.20 而不只是括注 → 报告里要说明（方案自身版本号本轮不乱改，见 §9）。

### 6.4 回归（改不了包也要跑全量，证明只读无破坏；串行执行，`venue-run` 单独跑）

```bash
cd /Users/gary/Documents/deepseek-harness/starbase2.nosync
node scripts/verify/scan.mjs                                  > artifacts/m1/d13-reg-scan.log 2>&1
node scripts/verify/d13-highstation-probe.mjs                 > artifacts/m1/d13-reg-probe.log 2>&1
node scripts/verify/d12-ui-run.mjs                            > artifacts/m1/d13-reg-d12-ui-run.log 2>&1
node scripts/verify/d10-overlay-run.mjs                       > artifacts/m1/d13-reg-d10-overlay-run.log 2>&1
node scripts/verify/d11-audio-run.mjs                         > artifacts/m1/d13-reg-d11-audio-run.log 2>&1
node scripts/verify/numeric-baseline.mjs                      > artifacts/m1/d13-reg-numeric-baseline.log 2>&1
node scripts/verify/platform-mock-run.mjs                     > artifacts/m1/d13-reg-platform-mock-run.log 2>&1
node scripts/verify/d2-orbit-puzzle-run.mjs                   > artifacts/m1/d13-reg-d2-orbit-puzzle-run.log 2>&1
node scripts/verify/d2-atrium-run.mjs                         > artifacts/m1/d13-reg-d2-atrium-run.log 2>&1
node scripts/verify/d3-reliability-run.mjs                    > artifacts/m1/d13-reg-d3-reliability-run.log 2>&1
node scripts/verify/d4-recovery-run.mjs                       > artifacts/m1/d13-reg-d4-recovery-run.log 2>&1
node scripts/verify/d7-research-run.mjs                       > artifacts/m1/d13-reg-d7-research-run.log 2>&1
node scripts/verify/d8-rocket-run.mjs                         > artifacts/m1/d13-reg-d8-rocket-run.log 2>&1
node scripts/verify/d9-altitude-run.mjs                       > artifacts/m1/d13-reg-d9-altitude-run.log 2>&1
node scripts/verify/orig-scene-run.mjs                        > artifacts/m1/d13-reg-orig-scene-run.log 2>&1
node scripts/verify/money-test.mjs                            > artifacts/m1/d13-reg-money-test.log 2>&1
node scripts/verify/venue-run.mjs                             > artifacts/m1/d13-reg-venue-run.log 2>&1   # 单独跑，期间不改 minigame
```
- 期望：全部 PASS 且数字与 D12 收尾一致（scan 15/15 main 1,967,894 / headroom 129,258；d12-ui-run 18/18；d10 19/19；d11 30/30；venue-run 80/80；numeric-baseline 18/18；platform-mock-run 83/83；d9 22/22；d8 15/15；d7 18/18；d4 16/16；d3 18/18；d2-orbit 15/15；d2-atrium 12/12；orig-scene/money PASS）。
- 若 `venue-run` 在真机/沙箱偶发抖动（历史上出现过与重负载并行时 fps 抖动），**单独重跑**并记录，不放宽断言。
- 记录每条日志的 `RESULT`/`EXIT` 与通过计数进报告 §7。
- 不重新生成预览码（包未变）；若因任何原因重生成，只允许落盘 `--info-output` 与 QR 文件，不附二维码、不请求扫码，并在报告注明。

### 6.5 产物 JSON 结构（`artifacts/d13/d13-highstation-report.json`，建议）

```json
{
  "generatedAt": "…",
  "checks": [{ "name": "baseline.minigameHashes", "ok": true, "detail": { } }],
  "baselineHashes": { "files": 14, "bad": [] },
  "baselineScan": { },
  "orig": { "d9Sum": 386753, "extraSum": 503112, "tiersDir": 437830, "uiDir": { "files": 12, "bytes": 92186 } },
  "closure": { "d9List": [], "additions": [], "tiers": {}, "shared": [], "excluded": [], "totals": {} },
  "domAudit": { "files": [], "byToken": {} },
  "projection": { "allInMain": 0, "over2MB": 0, "allInMainTotal": 0, "allInMainHeadroom4MB": 0, "subMain": 1967894, "subTotal": 0, "tier2InMain": 0, "assumptions": [] },
  "subpackageFacts": { },
  "bundleFacts": { },
  "routes": { },
  "docs": { },
  "summary": { "total": 17, "pass": 17, "fail": [] },
  "pass": true
}
```

---

## 7. 验收标准（全部满足才算 D13 PASS）

1. **报告** `docs/D13-高站tier2-5单点评估报告.md` 自包含（模板同 D12 报告：头部表 + 章节 + 结论），至少包含：§0 结论摘要；§1 依据与复核（§4.2 逐项结论）；§2 基线（含只读证明）；§3 高站闭包与状态（含 D9 清单更正与差集）；§4 承载与包体推演（4 方案表 + 分包机制假设标注）；§5 桥接/UI/存档/数值回归面（+ 可选干跑结果）；§6 决策矩阵、推荐与 D14 建议；§7 风险与不确定性；§8 证据与复现；§9 偏差与未做；§10 结论。
2. **探针** `scripts/verify/d13-highstation-probe.mjs` ≥16 条（按 §6.3 为 17 条）全 PASS，`artifacts/d13/d13-highstation-report.json` `pass===true`；脚本纯只读（未调用 `scan.mjs`、未写 `minigame/`）。
3. **只读证明**：§1.4 的 14 个文件 bytes+sha256 前 16 与基线完全一致；`scan` 15/15 且数字不变（main 1,967,894 / total 1,968,366 / headroom 129,258 / mainFiles 41 / fileCount 42）；`d12-ui-run` 18/18、`d10` 19/19、`d11` 30/30、`venue-run` 80/80 及 §6.4 全部回归 PASS；`find minigame -name "*.bak*"` 空。
4. **决策回答完整**：报告明确回答了 ① 原版高站是什么状态（装配与否、可达路径、证据链）② 真实闭包与 tier2–5 分档字节（含 D9 差集）③ 承载方式结论（主包/分包/仅 tier2）④ 路线 A1/A2/B/C 的字节与人日区间、风险与前提 ⑤ 推荐路线 + 触发条件 + D14 候选；每个数字带来源或计算式，估算标区间与假设。
5. **文档同步**齐全（§9）与 **硬约束**（§8）无违反。
6. **最终回复口径**符合 §11：先给结论与关键数字；明确声明未改 `minigame/`、未重建 bundle、未重新生成预览码；给出评估的核心发现（≥3 条）；列交付文件（带大小/sha 前 16，经 `stat` 验证）；不附二维码、不请求扫码、不调用回合收尾工具。

---

## 8. 硬约束（不得违反）

1. **零 `minigame/` 写入**：不新建、不修改、不删除 `minigame/**`（含 `game.json`、分包、`bundle.js`、任何 config/UI/平台文件）。这是 D13 的「只读」定义，也是保住 `d12-ui-run` `scan.state`（41/42/1,967,894/15）的前提。
2. **不改既有脚本**：只允许**新增** `scripts/verify/d13-highstation-probe.mjs`（可另在 `experiments/d13/` 新增干跑临时文件，不进包）。不改 `scripts/m1/build-orig.mjs`、`scripts/verify/{scan,venue-run,d10-overlay-run,d11-audio-run,d12-ui-run,numeric-baseline,platform-mock-run,d2-*,d3,d4,d7,d8,d9,orig-scene,money-test,harness-run}.mjs`、`scripts/harness/*`、`scripts/build-vendor.mjs`。
3. **不删文件**：不删除任何既有文件；自己新建的临时文件如要清理，仅用 `/Users/gary/.minimax/bin/mavis-trash -- <target>` 且仅限 `experiments/d13/` 下自己新建的临时文件（`artifacts/d13/` 产物保留）。不新建 `.bak`。
4. **不改门禁/不断言**：不改 `scan.mjs` 任何规则或阈值；不放宽/删除任何既有测试断言；若回归失败如实报告。
5. **不碰原版参考目录**：`irl/main/assets/public`、`irl/reports`、`irl/dist/stage/…` 一律只读；不复制/移动任何原版文件或素材进包或工作区其它位置；报告只做短引用（单句 + 文件路径）。
6. **不引入依赖**：不 `npm install`、不改 `package.json`；脚本仅用 Node 内置模块（`node:fs`/`path`/`crypto`/`url`/`vm` 等）。
7. **不越域**：不实现高站/tier2+ 逻辑或 UI；不碰 `OCG.star` 实现、真实广告位（`config/wx-ads.js` 不改）、云存档真实后端、D4 美术、D1 品牌、提审材料；不做真机/扫码；不生成/附二维码；不请求用户现在测试。
8. **不做付费/权益类**：不引入内购/支付/去广告权益/社交/公会/排行榜/推送；不写原版品牌禁词进任何 `minigame`（本就不写 `minigame`）。
9. **交付物质量**：中文、自包含、每个结论有证据、估算与事实分离；报告与脚本里不出现 `TODO` 等占位残留（`grep -n "TODO"` 应无，引用原文除外）；代码围栏成对。
10. **不改历史输入**：`docs/D12-M2界面精修-任务书.md`、`docs/D12-接手提示词.md`、`docs/D13-高站tier2-5单点评估-任务书.md`、`docs/D13-接手提示词.md`、`docs/D11-*`、`docs/D10-*`、`docs/D9-*` 的既有正文（D9 只允许按 §9 追加一条注记）不改。
11. **时间盒**：可选干跑（D5）限时 60–90 分钟；超时即收束为「干跑未完成/首个失败点」写进报告，不无限深挖。
12. **不编造**：不虚构原版不存在的行为、不虚构平台 API 能力；不确定处写「待证/假设/未验证」，并在报告 §7 风险与不确定性汇总。

---

## 9. 文档同步（完成后必须做全）

1. **新增 `docs/D13-高站tier2-5单点评估报告.md`**（自包含中文；模板参考 `docs/D12-M2界面精修报告.md`）：头部表（日期/阶段/结论/口径/硬约束遵守）；§0 结论摘要（含推荐路线与 3–5 条关键发现）；§1 依据与复核（含 §4.2 逐项结论）；§2 基线（只读证明：14 文件哈希 + scan 数字 + 无 `.bak`）；§3 高站闭包与状态（tier2–5 逐档、两条 ladder、D9 口径更正、原版装配状态与证据链）；§4 承载与包体推演（四方案表、分包机制假设清单、主包余量约束）；§5 桥接/UI/存档/数值回归面（+ 干跑结果，如做）；§6 决策矩阵、推荐与 D14 建议；§7 风险与不确定性；§8 证据与复现（命令、产物路径、文件清单 + sha256 前 16）；§9 偏差与未做；§10 结论。
2. **`docs/M0-技术验证报告.md`**：报告版本改为 **v1.20**（当前 `grep -n "v1.19"` 命中 1 处=头部；`grep -c "v1.19"` 改后应为 0，除历史阶段文字里若出现 v1.19 需一并判断——改前先 grep 全部命中，确保报告版本语义一致）；在「第二十七阶段进展（D12 M2 界面精修…）」之后追加 **「第二十八阶段进展（D13 高站 tier2–5 只读单点评估，2026-12-27…）」** 条目：意图、关键发现（真实闭包数字 vs D9 386,753 的差集、原版装配状态结论、承载结论、推荐路线）、探针/回归/scan 数字、未改 `minigame` 的只读声明、文件清单（含 `docs/D13-…报告.md` 与探针脚本大小/sha 前 16）。
3. **`docs/星港轨道计划-复刻与差异化方案.md`**：把 3 处括注「（当前 v1.19）」更新为「（当前 v1.20）」（当前第 5、7、649 行；`grep -n "v1.19"` 改后 0 处，**不要**把方案自身的「文档版本 v1.4」改成 v1.20，也不新增假的 v1.19→v1.20 方案版本号）；在 §4.11 之后新增 **`### 4.12 D13 高站 tier2–5 单点评估进度口径（2026-12-27）`**（照 §4.11 风格：已完成/核心结论/边界口径/验证与体积/D14 建议，含关键数字）；在 **§16 下一步** 末尾追加第 9 条 `9. **D13 已完成（2026-12-27…）**：…`（紧接现有第 8 条 D12）。
4. **追加 D13 注记**（格式照 D12：`> **后续变更（2026-12-27，D13 高站 tier2–5 只读单点评估）**：…详见 docs/D13-高站tier2-5单点评估报告.md。`）到 **2 篇**：
   - `docs/D9-星图与迁站报告.md`（§8 的 386,753 B 口径被更正/补充——注记里写新闭包数字、差集与原版装配状态结论）；
   - `docs/D12-M2界面精修报告.md`（§8 的 D13 建议 3 已执行——注记里写结论与推荐）。
   其余 20 篇带 D12 注记的报告**不动**。
5. **不动**：`docs/D12-M2界面精修-任务书.md`、`docs/D12-接手提示词.md`、`docs/D13-高站tier2-5单点评估-任务书.md`、`docs/D13-接手提示词.md`、`docs/D11-*`、`docs/D10-*`（既有正文）。任务书与提示词写完后不再改；实现与任务书有出入写进 D13 报告 §9。
6. **预览码指针**：本轮包未变，**不更新**任何「最新预览码」指针；在报告里写一句「包未变，最新预览码仍为 D12 12:31 版本」即可。

---

## 10. 风险与兜底

| # | 风险 | 兜底 |
|---|---|---|
| 1 | 把 D9 的 386,753 当完整闭包照抄 | 任务书已标明不完整并列出 3 个漏项 + 16 候选；B 阶段必须重审、给差集；probe check 5/7 会抓 |
| 2 | 把「index.html 没加载」直接当「原版没有高站」 | 必须交叉核对两份 index.html、参考包 README/逆向报告/截图；区分「证据」与「推断」，给两种解释与权重 |
| 3 | 误写 `minigame/`（哪怕加一个空文件） | 硬禁令；一旦发生立即 `mavis-trash` 清理并在报告如实记录；probe `baseline.minigameHashes` 与 `d12-ui-run` 会 FAIL |
| 4 | 为了让数字好看而放宽/修改断言 | 禁止；任何 FAIL 如实报告；必要时在报告解释 |
| 5 | 把平台机制写成事实 | 平台机制段逐条标「假设，待 devtools/真机验证」；仓库证据只写可 grep 到的 |
| 6 | 估算过度精确 | 用区间 + 假设 + 不确定性来源；禁止「精确到个位的人日」 |
| 7 | 原版单行压缩源码引用出错 | 引用前用 `node`/`grep` 定位原文并复述片段；报告里只放短引用与文件路径，不大段复制 |
| 8 | 干跑失控耗时 | 限时 60–90 分钟，失败即记录；不追求完整运行 |
| 9 | 路径/中文文件名编码问题 | Node 用 `path.join` 与 UTF-8 常量；原版报告目录中文文件名读取失败时用 `IRL_REPORTS` 环境变量覆盖并记录 |
| 10 | `scan-report.json` 的 `generatedAt` 更新导致断言不稳 | probe 只断言数值字段，不断言 `generatedAt` |
| 11 | 报告/脚本残留标记 | 写完 `grep -n "TODO"` 检查；围栏计数检查（任务书为偶数） |
| 12 | 人日口径混乱 | 统一用方案 §12 的「2 人队 / 精修档」口径并在表头注明；如需单人另注 |
| 13 | 把「原版高站 = 只有 Pixi 场景」或「只有 DOM UI」说成其一 | 明确拆成「Pixi 场景（scene/*.js）+ DOM UI（tiers 内联 + ui/*.js）」，分别估成本 |
| 14 | 本轮结束改了历史文档里的已完成数字 | 只允许 §9 列出的 4 类同步；改前 `git` 不可用，务必先备份意识（只读）与 grep 计数确认改动范围 |

---

## 11. 交付物与最终回复口径

### 11.1 必交文件

| 文件 | 说明 |
|---|---|
| `docs/D13-高站tier2-5单点评估报告.md` | 评估报告（新增，自包含） |
| `scripts/verify/d13-highstation-probe.mjs` | 只读探针（新增，≥16 条 PASS） |
| `artifacts/d13/d13-highstation-report.json` | 探针证据 JSON（`pass:true`） |
| `artifacts/m1/d13-reg-*.log` | §6.4 各回归日志（共 17 份左右） |
| 同步后的 `docs/M0-技术验证报告.md`、`docs/星港轨道计划-复刻与差异化方案.md`、`docs/D9-星图与迁站报告.md`、`docs/D12-M2界面精修报告.md` | 按 §9 改 |
| （可选）`artifacts/d13/dryrun.json`、`experiments/d13/*` | 干跑实验（如做） |

### 11.2 最终回复口径（中文、自包含）

1. **第一句给结论**：评估完成 + 推荐路线（如「建议 …，前提是 …」）。
2. **只读声明 + 数字**：`minigame/` 0 改动；`d13-highstation-probe` n/n；`scan` 15/15（main 1,967,894 / total 1,968,366 / headroom 129,258 / mainFiles 41 / fileCount 42）；`d12-ui-run` 18/18、`d10` 19/19、`d11` 30/30、`venue-run` 80/80 及全量回归 PASS；未重建 bundle、未重新生成预览码。
3. **核心发现（3–5 条，带数字）**：例如 ① 高站真实闭包（分档字节、与 D9 386,753 的差集，含 `board/sim.js`、`board/ui.js`、`row/sim.js` 等）② 原版装配状态结论（默认 ladder = chips、index.html 不含高站模块、sites 可达性）③ 承载结论（全入主包超 2 MB X B / 分包下主包余量仍紧：`orig-host` 余 2,373 B、`venue` 余 6,178 B、`bundle` 余 454 B）④ 路线 A1/A2/B/C 的字节与人日区间 ⑤ 推荐与 D14 建议。
4. **交付文件**：路径 + 大小 + sha256 前 16（`stat`/`shasum` 验证后写）。
5. **未做/未验证**：真机（用户后置）、真实广告位/云存档（用户凭据）、干跑是否执行及结论、平台分包机制未实测等。
6. 不附二维码、不请求用户现在扫码/测试、不调用回合收尾工具；文件用 `<deliver-assets>` 列出（至少：评估报告 + 探针脚本 + JSON；如交付文档用中文 caption）。

### 11.3 收尾自检命令（发出最终回复前在仓库跑一遍）

```bash
cd /Users/gary/Documents/deepseek-harness/starbase2.nosync
find minigame -name "*.bak*" | wc -l
node -e 'const r=require("./artifacts/m0/scan-report.json");console.log(r.pass, r.checks.length, r.minigame.mainBytes, r.minigame.totalBytes, r.minigame.headroomToTargetBytes, r.mainFiles.length, r.minigame.fileCount)'
node -e 'const r=require("./artifacts/d13/d13-highstation-report.json");console.log(r.pass, r.summary.total, r.summary.pass, r.summary.fail)'
stat -f '%z %N' docs/D13-*.md scripts/verify/d13-highstation-probe.mjs artifacts/d13/d13-highstation-report.json
shasum -a 256 docs/D13-*.md scripts/verify/d13-highstation-probe.mjs | cut -c1-16
tail -3 artifacts/m1/d13-reg-venue-run.log
grep -n "v1.19" docs/M0-技术验证报告.md "docs/星港轨道计划-复刻与差异化方案.md" ; echo "v1.19 residue lines above (M0/plan 应为 0)"
```

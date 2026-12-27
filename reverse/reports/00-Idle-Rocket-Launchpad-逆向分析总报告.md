# Idle Rocket Launchpad 1.5.0 (19) 逆向分析总报告

> 样本：`/Users/gary/Downloads/Idle+Rocket+Launchpad_1.5.0_APKPure.xapk`（XAPK，77.4 MB）
> 包名：`com.studioadept.launchpad` ｜ versionCode `19` ｜ versionName `1.5.0` ｜ commit `e57479d` ｜ channel `store`
> 解包工作区：`/Users/gary/Documents/deepseek-harness/default-workspace/irl/`
> 分析日期：2026-12-24

---

## 0. 结论先行：能不能逆向？

**能，而且属于「高可逆」样本。** 分级评估如下：

| 维度 | 评估 | 说明 |
|---|---|---|
| 壳 / 加固 | 低难度 | 无 DexGuard、无字符串加密、无 VMP；仅有 Pairip DRM 替换 `Application` 与 LicenseActivity，dex 本身可直接读常量。 |
| 游戏引擎 | **无引擎黑盒** | 不是 Unity/il2cpp、不是 Unreal、没有任何游戏原生 `.so`；12 个 `.so` 全属第三方 SDK。 |
| 游戏逻辑 | **明文可读** | 全部逻辑在 `assets/public/**/*.js`，单行压缩 + 短标识符混淆，但常量、字符串、数值、配置对象完全明文。 |
| 渲染 | 源码可读 | PixiJS v8（`vendor/pixi.min.js` 840 KB）2D 渲染 + DOM UI；场景搭建代码可读。 |
| 后端 | 部分可见 | 客户端可见 Firebase 项目标识、两个 callable 云函数（`clubApi`、`agencyApi`）与全部 Firestore 集合名/字段契约；**服务端源码不在包内**（无 `firestore.rules`）。 |
| 反调试/完整性 | 弱 | 未见代码级反调试、反 root、完整性自校验；有网络授时防改时钟、`netgate` 断网门控、存档 SHA-256 校验。 |
| 明文获取成本 | 中低 | 需要一点脚本化抽取（去混淆靠正则/常量定位），但不必逆向字节码。 |

**核心判断**：这是 Studio Adept 用 **Capacitor（Ionic）** 打包的 Web 放置游戏——一个完整 SPA 塞进 Android WebView，壳里再叠 ~25 个广告/归因 SDK。拿到 `assets/public/` 就等于拿到全部客户端源码（只差可读变量名）。因此「了解游戏全貌并形成完整说明文档」完全可以做到，本报告即为其成果。

### 本次分析的覆盖度与局限

- 覆盖：`assets/public` 下 **config / screens / services / src / vendor / proposals 全部目录**，加上 4 个 split APK（XML、DEX、ARSC）与全部 dex 常量/字符串。
- 方法：静态读取；未运行游戏、未联网、未修改 APK。
- 局限：① 标识符已混淆，函数名均为短名（`Tu`、`el`、`oc`…），文中保留这些原名便于对照源码；② 服务端规则、云函数实现不可见，在线校验强度只能由客户端契约推断；③ 数值均出自源码字面量，商店实际价格以 Play 结算为准。

---

## 1. 逆向方法与产物清单

### 1.1 工具链

- macOS 上**没有** `aapt/aapt2/apktool/jadx/dexdump/baksmali`；只靠 `unzip`、`python3`（标准库）、Node.js。
- 自研解析器（`irl/tools/`）：
  - `axml.py` — 二进制 AndroidManifest 解码（输出 `reports/AndroidManifest.decoded.xml`，828 行，ElementTree 校验通过）
  - `arsc.py` — `resources.arsc` 资源表解析（字符串、版本、广告位常量）
  - `dex.py` — DEX 头/类/方法表解析（multidex 8 个）
  - `dexconst.py` — DEX 字符串/常量池导出（`reports/sdk_constants.txt` 与 `reports/dex_packages.txt` → SDK 包名归因）
- JS 侧：`grep -o` + Python 正则抽取函数名/字符串/数字常量；局部用 `jsbeautifier`/Prettier 格式化后逐段阅读；对纯配置模块用 Node `vm` 在空沙箱求值取数据（未执行游戏逻辑）。

### 1.2 产物清单（全部在 `irl/reports/`）

| 文件 | 内容 | 规模 |
|---|---|---|
| `00-Idle-Rocket-Launchpad-逆向分析总报告.md` | 本文件：结论、游戏全貌、架构总览、数值速查 | — |
| `A-core-economy.md` | 主循环、固定步长、经济公式、成本、合同、离线结算、时钟防作弊、存档 | 821 行 |
| `B-rocket-flight.md` | 火箭站点/升级、30 个发射场、行星门控、科技树（29 火箭×4 部件）、手操飞行物理、104 个高度里程碑、图鉴 | 564 行 |
| `C-render-scene.md` | Pixi 初始化、14 层舞台、场景插件协议、纹理缓存、粒子池、tiers/chips-board、DOM UI z-index、程序化音效、性能调度 | 650 行 |
| `D-cards-units.md` + `data-cards-catalog.csv` | 收藏卡 56 张全清单、稀有度/等级曲线/阵容/部门加成/perks、场馆升级卡 18 轨、抽卡经济、头像 | 520 行 + CSV |
| `E-progression-quests.md` | 两套 ladder、prestige、商店阶梯礼包、教练任务、Race、Cup、Vault、Daily/FTUE/首周、pace 调速 | 844 行 |
| `F-social-events.md` | 公会/公会战/竞技场/排行榜/赛季/猎头/地图事件/Agency/远征/限时赛/节日/转盘/扫描/内购 SKU、Firestore 契约与可伪造性 | 504 行 |
| `G-monetization-backend.md` | 29 个 IAP SKU、45 激励位 + 2 插屏位、224 个远程配置键、198 个埋点事件、Adjust、隐私 UMP/ATT、21 类本地通知、云存档、netgate | 831 行 |
| `H-android-host.md` + `AndroidManifest.decoded.xml` | 权限/组件/ABI/SDK 全表、Capacitor 配置、本地化、assets、凭证 | 852 行 |
| `manifest.json`、`resources_strings.txt`、`sdk_constants.txt`、`dex_packages.txt`、`locale_stats.txt`、`sdk_versions.txt` | 解析中间件 | — |

建议阅读顺序：本文件 → 按兴趣进入 A–H。本文件已提炼每个子系统的「结论 + 关键数值」，细节与完整表格见对应子报告。

---

## 2. 包结构与解包结果

```
Idle+Rocket+Launchpad_1.5.0_APKPure.xapk
├── manifest.json                 XAPK 清单（version 2）
├── icon.png                      512×512 图标
├── com.studioadept.launchpad.apk base APK，67 MB，8 个 dex（classes.dex … classes8.dex）
├── config.arm64_v8a.apk          单一 ABI split，全部 12 个 .so
├── config.xxhdpi.apk             单一密度 split
├── config.{ar,de,en,es,fr,hi,in,it,ja,ko,my,pt,ru,th,tr,vi,zh}.apk  17+1 个语言 split
└── （已解包到 irl/main/：）AndroidManifest.xml, classes*.dex, resources.arsc, res/, assets/, lib/
```

### 2.1 Android 宿主层（详见 H 报告）

| 项 | 值 |
|---|---|
| package / version | `com.studioadept.launchpad` / 1.5.0 (19) |
| SDK | minSdk 24，targetSdk 36，compileSdk 36（Android 16） |
| 打包形态 | AAB → bundletool 拆分包，`requiredSplitTypes=base__abi,base__density`；仅 arm64-v8a + xxhdpi |
| Application | `com.pairip.application.Application`（Pairip DRM 授权壳）+ `LicenseActivity` |
| 安全属性 | `allowBackup=false`、`extractNativeLibs=false`、`hardwareAccelerated=true`、`debuggable` 未开；无 `networkSecurityConfig`（默认禁明文） |
| 组件 | 188 个：Activity 131 / Provider 21 / Receiver 18 / Service 18；`exported=true` 仅 12 个 |
| 权限（20） | INTERNET、AD_ID、ACCESS_ADSERVICES_{AD_ID,ATTRIBUTION,TOPICS}、POST_NOTIFICATIONS、BILLING、CHECK_LICENSE、INSTALL_REFERRER、ATTEST、USE_BIOMETRIC 等；**无相机/麦克风/位置** |
| uses-feature 5 项 | 全部 `required=false` |
| 原生库 | 12 个 `.so`，全为第三方 SDK（AppLovin crash-reporter/unitycoherence、Adjust signer、Quack、Pangle×6、APM×2、DataStore×1）；**无游戏引擎 .so** |

**宿主形态**：`assets/capacitor.config.json` → appId `com.studioadept.launchpad`、webDir `www`、backgroundColor `#222222`、loggingBehavior `none`、SplashScreen `launchAutoHide=false`。9 个 Capacitor 插件：@capacitor-firebase/{analytics, app-check, crashlytics, messaging, remote-config} 与 @capacitor/{app, haptics, local-notifications, preferences, splash-screen}。`assets/` 内还保留 `cordova.js`、`cordova_plugins.js`（由 Cordova 迁移的痕迹）。

**第三方 SDK 名单**：
- 广告变现（25+）：AppLovin MAX、AdMob 25.4.0、ironSource/UnityAds 9.5.0、Chartboost 9.13.0、Pangle 8.1.0.5、Mintegral、BidMachine 3.7.1.3、InMobi、Moloco、HyprMX、PubMatic、Yandex、APS、Fyber、Vungle、Smaato、PubNative、Ogury、Bigo、Maio、MobileFuse、5corp、MyTarget、YNET、Amazon Advertising（动态 dex 5.3 MB）。
- 归因/分析/合规：Adjust（+libsigner.so）、Firebase Analytics/Crashlytics/Messaging/RemoteConfig/Sessions、AppMetrica、Play Integrity / App Check、Privacy Sandbox ads 1.1.0-beta11、Amazon Privacy Pass、Google UMP 4.0.0。
- 关键默认值：`google_analytics_*` 与 `firebase_analytics_collection_enabled` 全部 **false**。
- 凭证线索：`admob_app_id=ca-app-pub-7259604542315387~2702569317`、`google_app_id=1:475613822751:android:5d6da589432bd9b31d7a2a`（app 内嵌凭证，非用户数据）。

### 2.2 Web 层（`assets/public/`）

- 体量：约 10 MB、270 个文件、232 个 JS 文件（其中 `src/ services/ screens/ config/` 下 213 个）；`index.html` 110 KB、117 个 DOM id。
- 形态：单行压缩 JS，IIFE 写入全局 `window.OC` / `OCG` / `ZOOM`；短标识符混淆，字符串与数值明文。
- 语言：**全英文**，含中文 scan 为 0 命中；语言 split 只翻译 Android 资源（且 zh 为繁体）；AdMob `monetization_ads_*` 仅存在于 values-en → 部分翻译。
- 目录：`vendor/`（pixi.min.js 840 KB、oc-native.js 110 KB、firebase.js 599 KB、unsafe-eval、fonts）、`config/`（纯数据表）、`services/`（持久化/网络/商业化服务）、`src/`（玩法核心，含 rocket/ scene/ tiers/ venue/ ui/ agency/ expedition/ event/ holiday/ launch-window/ ladder/ wheel/ scan/ cup/ first-week/ 子目录）、`screens/`（各页面控制器与 HTML）、`proposals/`（设计稿，不运行）。

---

## 3. 游戏全貌

### 3.1 一句话定位

**Idle Rocket Launchpad** 是一款「放置 + 增量（idle/incremental）」游戏：玩家经营一座航天发射场，从现金流、算力/芯片生产、合同订单起步，扩建发射场与火箭科技，向月球、火星与半人马座进军；同时挂着卡牌收集（56 张 crew 卡）、赛季通行证、公会/公会战、竞技场、排行榜、限时活动与大量内购/广告变现。

- 主题：太空/火箭（图标、文案、美术一致）。
- 语言：英文 UI。
- 平台：Android（仅 arm64-v8a + xxhdpi 的 bundle split）；WebView 内运行，依赖 Firebase 与 AppLovin MAX 原生桥。

### 3.2 两层「世界线」：`OCG.ladder`

`src/tiers/chips.js` 顶部决定 `OCG.ladder = (URL ?oc_ladder= | localStorage oc.latch.ladder) === "sites" ? "sites" : "chips"`。

| 模式 | 内容 |
|---|---|
| `chips`（**默认回落值**） | Tier 2..N 全部是 Tier 1 场馆的克隆（`scale:30, wattScale:1`），启用「舰队」后台收益；另有芯片/GPU 流水线场景与独立全屏城市地图 `#chipBoard`（`tiers/chips-board.js`，z-index 3，接管主帧回调 `WI`）。 |
| `sites` | 真正的阶梯：Tier1 场馆 → Tier2 BOARD → Tier3 RACK → …；火箭/发射场主题 EARTH→MOON→MARS，配火箭科技树、手操飞行与星际航行。 |

> 两个模式共用同一套经济与存档框架，`OCG.ladder` 只决定内容装配。`sites` 专属模块（rocket/*、starmap、altmap、flight）在 `index.html` 中均已加载，运行时按 ladder 分支启用。

### 3.3 三层「tier」与主题

| tier | 名称 | style | 说明 |
|---|---|---|---|
| 1 | CAROUSEL | venue | 场馆/发射台本体（设施、升级、客户、卡牌位都在这一层） |
| 2 | BOARD | board | 机柜/主板层 |
| 3 | RACK | sled | 集群/机架层（后续还有 ROW、HALL） |

- 旧 `src/config.js` 还存有 `themepark / entertainment / waterworld` 主题枚举，说明早期版本是主题公园题材，后改名/换皮为航天（`scene/venue.js` 为未加载的主题公园版场景）。
- `tiers/board`、`rack`、`row`、`hall`、`quantum`、`process`、`qtwists` 多为后续产品阶梯的模拟/UI 模块，当前入口只装配主路径与 chips 地图，不能视为同时运行。

### 3.4 核心循环（一分钟版）

1. **场馆（Tier1）**：设施（看台/摊位/工位等，由 `src/venue/sim.js` 模拟）接待「客户」，把「服务量」累计到合同；同时产出净现金 `revenue − elecCost − penalty`。
2. **合同（Jobs）**：服务量凑满 → 领取现金（≈ 45~180 秒当前收入）+ 宝石，合同越深档位越大；5 档后触发 `MOVE UP` 升层。
3. **升级与扩建**：用现金买设施/单位/插槽，成本 `= 里程碑倍率 × baseCost × costGrowth^(等级-1) × 早期折价`；用宝石秒建/秒升。卡牌、研究、声望提供乘子。
4. **升层 / 声望**：升层放大币值（每层 ×30、瓦特 ×10）并换主题；声望（Prestige/Franchise）重置现金/升级/站点换取永久乘子。
5. **离线**：回来时按 `k×(1+S/p)×rate + O` 结算离线收益（默认 25% 速率），广告/权益可加倍或三倍。
6. **元系统**：宝石、卡牌、研究点 CREDITS、声望点数、赛季 XP、公会徽章、活动代币等。

### 3.5 货币与资源

| 名称 | 作用 | 主要来源 |
|---|---|---|
| 现金 `cash` | 主软货币，买设施/升级/插槽 | 场馆收入、合同、离线、广告/礼包 |
| 宝石 `gems` | 硬货币，秒建/秒升/抽卡/买体力/买级 | 内购、合同、里程碑、成就、广告、活动 |
| CREDITS / token | 研究点（`src/compute.js` 产出），火箭科技研究 | 研究设施产出 |
| 声望点 / Franchise 点 | 转生货币 | 声望重置结算 |
| 赛季 XP | 30 级通行证轨道 | 签到、任务、广告、对局 |
| 公会徽章 / 战功 | 公会商店与兑换 | 公会战、公会任务 |
| 竞技场奖杯 | 排行榜积分 | 竞技场胜利（+32/胜） |
| 活动代币（map event 等） | 限时活动兑换 | 活动期间产出 |

### 3.6 界面与玩法版图

**页面控制器（`screens/`）**：场馆/主界面、`shop`（商店：宝石/IAP/礼包/每日）、`cards`（卡牌收集：CONTROL CENTER / CREW AT THE SITE）、`lab`（研发 R&D）、`season`（赛季通行证）、`leaderboards`、`profile`、`daily`（签到）、`headhunt`（猎头）、`map-event*`（地图事件）、`welcome`（离线回归）、`settings`、`consent`（隐私同意）、`ftue`（新手引导）、`world*`（世界/竞技场/公会）、`dev`（开发面板，调试口）。

**子系统全景**（共约 30 个，详见 A–G）：

| 分组 | 系统 |
|---|---|
| 核心经营 | 场馆模拟、板/芯片/机架阶梯、合同、离线收益、增益（4 类临时 boost）、目标阶梯、教练建议、节奏补偿 pace |
| 航天（sites） | 发射场扩建、火箭科技树、手操飞行、高度里程碑、星图航行、太空图鉴、首次发射教学 |
| 元进度 | 声望/转生、研究 R&D、扩建加速、收藏卡 56 张、场馆升级卡 18 轨、头像/皮肤 |
| 日活与赛制 | 每日签到、首周任务、Race 竞速、Cup 奖杯联赛、竞技场（真人 + AI bot）、排行榜 |
| 社交 | 公会、公会战 Clash、公会仓库/徽章、世界战况 Feed、Agency 代理公会 |
| 限时 | 赛季（30 天）、地图事件（hunt/link 5 天轮换）、HIGH SHOT 限时赛（30 小时）、节日促销（7 档期）、每周增益窗口、转盘、扫描、远征、猎头 |
| 商业化 | 29 个 IAP SKU、商店限时礼包、VIP 礼包弹窗、欢迎回归、45 个激励位 + 2 个插屏位、远程配置、埋点、推送、云存档、隐私同意、评分引导 |

---

## 4. 技术架构

### 4.1 运行时分层

```
Android (Kotlin/Java)
 ├─ Pairip DRM Application + LicenseActivity
 ├─ 25+ 广告/归因 SDK（AppLovin MAX、AdMob、Adjust、AppMetrica、Firebase…；Java/Kotlin + 12 个 .so）
 └─ Capacitor WebView（本地加载 assets/public/index.html）
      ├─ vendor: pixi.min.js（WebGL 2D 渲染）｜ firebase*.js（Firestore/Auth/Functions）｜ oc-native.js（Capacitor 原生桥）
      ├─ config/* 纯数据表（products, iap-catalog, ad-placements, remote-defaults, analytics-events, season, …）
      ├─ src/core  ├─ src/game.js 经济与状态 ├─ src/sim.js 板级模拟 └─ src/venue/sim.js 场馆模拟
      ├─ src/scene/* + src/tiers/*  （Pixi 世界渲染、场景与层）
      ├─ src/ui/* + screens/*       （DOM 面板、弹窗、页面）
      └─ services/*                 （iap, ads, interstitials, store-offers, remote-config, analytics, privacy, vault, social, clans, clash, arena, season, notifications, launch …）
```

- **单一全局命名空间**：`window.OC`（配置/服务/API）、`OCG`（游戏侧全局）、`ZOOM`（常量表）、`OC.META`（元数据表）、`OC.CONFIG`（数据表）。
- **OCNative 原生桥**：`vendor/oc-native.js` 不是渲染代码，而是 Capacitor 插件入口，暴露 `OCNative.max`（AppLovin MAX）、`OCNative.iap` / `OCNative.store`、`OCNative.analytics`、通知、触觉、状态栏等；Web 侧 `services/ads.js`、`services/iap.js` 通过它调原生，Web 环境有 mock 模式。
- **数据流**：`config/*` 静态配置 → `src/*` 状态机（`el`、`sim.state`）→ `services/*` 持久化（localStorage + Firestore）与网络（Firebase callable）。事件总线 `r.api.on/emit`、`r.svc.on/emit`。

### 4.2 主循环与模拟频率（详见 A）

- `src/main.js` 的 `requestAnimationFrame` 循环：单帧 `dt` clamp 到 0.25 s；累加器 `n += dt × SPEED`（`SPEED` 为 dev 倍速 1/4/16）；固定步长 `xS = 0.05 s`、`NS = 20` tick/模拟秒；每帧最多补 400 tick（=20 模拟秒），超出丢累加器；`OC.netGate.blocked()` 或暂停时 `n = 0`。
- 节流：0.1 s 重算经济乘子 `Tu()` → 0.25 s 发 `change` 快照 → 1 s 刷 UI → **5 s 自动存档**；`visibilitychange→hidden` 与 `pagehide` 立即存档。
- 采样：模拟 20 Hz；收入/服务统计 1 Hz（`incBuf` 181 长度环形缓冲 = 3 分钟窗）；ladder 5 Hz。
- 离线：`e = (clock.now() − savedAt)/1000`；`e > 240 s` 走 `runOffline(e)`，`e > 0.25 s` 走短时补算 `Bf(e)`；时钟跳变（`OC.clock.onJump`）复用同一分支 → 改时钟不能刷收益。

### 4.3 渲染（详见 C）

- **一套 Pixi Application**（优先 WebGL、`autoDensity`、按画质 DPR 1.5/2 与抗锯齿），逻辑舞台 42×24 等比缩放居中。
- **14 个固定层**（由后到前）：`bg → glow ×2 → floor → sites → trails → agents → fxDark → fx → labels → e2/e3 浮层 → live → callout`；高频绘制集中在 `sites` 与 `live`。
- 场景是数据驱动的插件：`OCG.registerTier` 绑定 `OCG.registerScene` 的渲染函数集；`OCG.sceneOf(tier)` 取当前场景。
- **UI 主要是 DOM**（`hud/tabs/nav/cards/jobs/feedback/moments/strip/toast/popups/dev`），CSS 变量 + `transform: scale()` 适配；Pixi 只负责世界与坐标飞线/标注。
- 性能：静态矢量层烘焙 `cacheAsTexture`、`GraphicsContext` 结构复用池、1600 点粒子池 / 150 点 glow 池、TypedArray、预生成贴图；`pixi-perf.js` 覆写 Pixi 内部 `ParticleBuffer.generateParticleUpdate` 与 `GlShaderSystem._generateShaderSync`；`frame.js` 做 EMA + 0.6 s/2.5 s 迟滞降档；`power.js` 按电量、热档、刷新率、迟到率调度 60/30/20 目标帧率与 DPR（最低 1.5/1.25）；启动后一次 >24 ms 降 low / <18 ms 升 high。
- **音频全程序化合成**：`sfx.js` 用 WebAudio Oscillator/BiquadFilter/GainNode，无音频资源文件；`train-cine.js` 是独立的 DOM + 2D Canvas 过场，未接入火箭链路。

### 4.4 数据与持久化

- **本地存档**：`localStorage["launchpad.save.v4"]`（v3 迁移、`save-ns.js` 迁移旧 `overclock.*` 键）；JSON 存档；`src/vault.js` 维护 5 个槽（`save / save_bak / save_corrupt / save_pre_cloud / save_local_corrupt`），SHA-256 写后回读校验、60 s 自动落盘、750 ms 防抖、每 8 次落盘一份备份。
- **云存档**：Firestore 主文档 + 恢复归档 + 备份子集合；客户端 JSON 规范化后 SHA-256 校验，整文档比较并交换（CAS），revision/generation/归档/双份 payload 防覆盖丢档；普通写间隔 120 s、封面期 600 s、失败退避 15→300 s；仅 Android；v5 存档上限 450,000 字节；核心数据包 `{b:1, sv:5, gen, at, items, raw, tokens}`。
- **Firebase**：项目 `com-studioadept-launchpad`，sender `475613822751`，measurement `G-Q311VF13EN`。

### 4.5 网络与后端（详见 F）

- **两个 callable 云函数**（均 `httpsCallable`、timeout 10 s）：
  - `clubApi` — 社交/公会/竞技场/金库/公会战/推送，60+ op；
  - `agencyApi` — 代理公会系统，独立 Firebase app `agency`。
- **Firestore 集合**：`players`、`arenaEntries`、`arenaHits`、`mapEvents/{id}_live`、`mapEventPlayers`、`worldWars/{YYYY-MM-DD}`、`worldClash/live`、`moderation/shadowBans`、`chatRooms/{clanId}/messages`。
- 包内**没有** `firestore.rules` 与服务端源码；客户端契约显示：`arenaEntries`（trophies/wins）、`arenaHits`、`mapEventPlayers`、`players` 分数为客户端直写（写榜仅 20 s 节流 `oc/throttled` + `runTransaction`）；公会战的 `clashSign`/`claimKey` 与金库 `vaultKeys` 为一次性服务端凭证（16~64 位 base64url）。
- **纯本地子系统**：`services/season.js` 中 Firebase 调用次数为 0 —— 赛季/转盘/扫描/远征/节日/首周全部本地状态机，可离线修改。
- **netgate**：默认 `offline_block_from_venue=2`、`grace_sec=5`，断网持续 5 s → 全屏遮罩 + 模拟停摆（不是断网继续产出）；属 UI 软门控。
- **时钟**：`OC.clock.now() = 墙钟 + offset`，网络授时 `time.akai.com` → `timeapi.io`，超时 4 s，跳变容忍 120 s；跳变走离线结算公式（只按 25% 结算，无额外奖惩）。

### 4.6 安全 / 反作弊观察

| 项 | 现状 |
|---|---|
| 代码保护 | 仅 JS 压缩 + 短名混淆 + Pairip DRM（LicenseActivity）；无字符串加密、无控制流混淆、无 VMP。 |
| 反调试 | 未见 `debugger` 陷阱、ptrace 检测、root 检测。 |
| 完整性 | 无 APK 签名/文件哈希自校验；`debuggable` 未开。 |
| 网络 | targetSdk 36 默认禁明文；包内无自定义 `network_security_config`。 |
| 时间作弊 | 网络授时 + 120 s 跳变容忍；跳变只按离线 25% 折算。 |
| 断网 | netgate 5 s 后停摆模拟。 |
| 客户端权威 | 经济、商店发奖、卡牌抽取、赛季、竞技场 AI 均在客户端结算；收据校验默认非强制（见 G）。 |
| 存档 | SHA-256 回读校验 + 多槽备份 + CAS 云同步，但校验值本身由客户端计算。 |

结论：护甲主要在**打包层与商业化 SDK**，不在玩法逻辑层——这是 WebView 打包游戏的固有形态。

---

## 5. 系统详解（要点版）

### 5.1 核心循环与经济（全文见 A）

**版本指纹**：`src/build-info.js` → version `1.5.0`、build `19`、commit `e57479d`、channel `store`、label `1.5.0 (19)`。

**核心状态**：
- `el`（`src/game.js`）：`tier/T/C/C0/sim/U/N/lifeBase/incBuf(+incBufB, 181)/boostExtra/econIM/econBX/carry/claim/offlineRun/servedTotal/job/meta`；`el.meta = {gems, mods, ent, boosts, settings, flags, userId}`。
- `sim.state`（板级 `src/sim.js`）：`cash/revenue/elecCost/penalty/computeTPS/memoryTPS/serviceTPS/tempC/thermalFactor/throttled/shutdown/tokensDone/rejected429/dropped504/bucket/queue/status`。
- 场馆状态见 `src/venue/sim.js`（Tier1 CAROUSEL 客流/看台/摊位模型）。

**经济乘子唯一入口 `Tu()`**：每次从 `C0` 重算 `C`（防乘子叠乘漂移）；`Iu()` = boost 时 2 否则 1；`Nu() = (income3x?3 : income2x?2 : 1) × Iu()`；`pricePerToken = C0.pricePerToken × tokenValueMult × cacheValueMult × s`；HUD 用 `incBufB` 剥离 boost 额外量。

**层级缩放**：每层 `rM = 30^(tier−1)`（Tier1..5 = 1 / 30 / 900 / 27000 / 810000）；瓦特 `sM = 10^(tier−1)`；`ZOOM.site.scale=30, wattScale=10`。

**成本公式**：`cost = 里程碑倍率 × baseCost × costGrowth^(等级−1) × 早期折扣`；里程碑 `mult=1.5 / every=10`（场馆卡 `every=5`）；早期折扣 `tS=[.35,.5,.6,.7,.75,.8,.85,.9]`；场馆单位价 `200×4^(n−2)`（第 2 个 $800），插槽 `600×3.5^(n−2)`。

**收入**：板级单 tick 收入与成本见 A §4.7；场馆 Tier1 收入见 A §4.9；板级需求/供给/吞吐见 A §4.5–4.6。收入采样 1 Hz 写入 `incBuf`，`Fu() = max(0, incomeAvg(60,true)) + max(0, OCG.fleetRate(true))`。

**离线结算 `runOffline`**：`可得 = k×(1 + S/p)×rate + O`，其中 `k`=真实模拟窗口净现金、`S`=未模拟秒数、`p`=已模拟秒数、**`rate = 0.25`**（`idle3x` → 0.75）。`ZOOM.offline = {capSec:5400, simSec:3600, minSec:240, windowSec:120, catchUpWindowSec:20, budgetMs:500, minSimSec:20}`。离线期间完成的合同现金全额到账（唯一不打折项）。

**合同 `OC.META.jobs`**：`perSite:5, cells:50, tierSizeMult:1.75, sizes:[750,3500,8600,24000,76000]`；奖励 `cashSec=[45,60,90,120,180]` 秒当前收入 + 宝石 `[1,1,2,3,4]`（一个周期合计 ≈495 秒收入的现金）；服务量换算 `Su = (4+8)/2 = 6` token/请求。

**增益与上限**：广告 1200 s、礼包 172800 s（48 h）；研究 maxLevel 50、secCap 28800；声望 unlockTier 3、offline 加成 +0.05 速率、+3600 s 上限。

### 5.2 火箭、飞行与太空图鉴（全文见 B）

- **火箭模式经济**：`pricePerToken=1`、`startCash=2`、`waveAmp=0`、全局 `milestone.mult=1`、`moneyX=1000`。
- **六个功能系统 / 页签**：`FACTORY, TOWER, CARGO, TERMINAL, PLANT, LANDING PAD`，共 22 个有效升级；每项有 `baseCost/costGrowth/初始值/每级倍率/top` 与早期折价。
- **发射场（共 30 个）**：Sol 12 个（EARTH 4：`TEST SITE / COASTAL PAD / TWIN TOWERS / ORBIT DEPOT`；MOON 4：`COLONY PORT / LUNAR PAD / ICE MINE / RAIL LAUNCHER`；MARS 4：`LANDING FIELD / FUEL PLANT / HABITAT RING / RETURN PAD`），Proxima 9 个（PROXIMA B/D/C 各 3），Alpha 9 个（RIGIL B / CHIRON / TOLIMAN B 各 3）。价格自 `TEST SITE` 免费、`COASTAL PAD` 6e7/1 h、`TWIN TOWERS` 1e10/4 h、`ORBIT DEPOT` 1e12/12 h 起，外星最贵至 `FAR GATE 3e51 / 76 h`。`rocket/config.js` 里另外 38 个 `name` 字面量（`STRATOPAUSE / MESOSPHERE / … / MARS`）是高度里程碑名，不是发射场。
- **行星门槛**：MOON `384,400 km & stage≥4`；MARS `55,000,000 km & stage≥8`；PX-D `3.2M km & stage≥15`；PX-C `210M km & stage≥18`；CHIRON `4M km & stage≥24`；TOLIMAN B `900M km & stage≥27`。
- **星图航行**：Proxima 与 Alpha 航程均 48 h（172,800 s）；Proxima 需 `helio & stage≥12`、Alpha 需 `px_gap & stage≥21`；宝石速跳 `ceil(剩余秒/60)` = 1 宝石/分钟。
- **科技树 `OC.rocketTech` / `ALL_ROCKETS`**：**29 枚火箭 × 4 部件（NOSE/FINS/ENGINE/SHIELD）= 116 个研究项**（Sol 8、Proxima 10、Alpha 11）；每部件 0–4 级、通常每级 +25%（SPARROW 隔热罩首级 +30%）；满级标称成本 ×1.42^4 ≈ 4.07、时间 ×1.30；单次研究上限 28,800 s；单级差异由 FNV 哈希权重生成。
- **手操飞行 `flight.js`**：120 Hz 子步、60 Hz 绘制；推力 34、重力 −10/s、耗油 17/s、热量 `(.17+.001v)/shield/s`、冷却 `(.17+.001v)/fins/s`；阻力 `.0006×nose × v|v|`；红区 `heat≥0.8` 推力 ×1.5；满热持续 0.1 s 爆炸；燃料箱 `100×(1+2s)`（SPARROW 100、45 s 燃烧量/超时；射程升到 384,400 km → tank 300、135 s）；分离 Δv `15(1+q)+.6vq`，AI q=1 → +30+.6v；最优 AI 阈值 `.97/.84`，复算 `clearAlt≈2.921 km`、`sepAlt≈0.1135 km`、最高 40.000 km；达 90% 射程可 `FLY TO CLAIM`。
- **高度里程碑 `height.js`**：**104 个** — Sol 45（+240% 收入、1,925 宝石）、Proxima 30（+160%、2,617 宝石）、Alpha 29（+150%、2,455 宝石）；全领合计 **+550% 收入、6,997 宝石**。
- **图鉴 `altmap.js` / `altcam.js`**：`readyKm = 0.9×km`；不足显示红条，≥90% 且当前里程碑可 `FLY TO CLAIM`；altCam 自动遥测 7.5 s + 0.35 s 淡出、阶段阈值 `.13/.45/.80/.86`，不改成绩。
- **`stars.js` 不是星空**：是场馆三星评级（阈值、奖励 5/10/15 宝石与卡包）；`starmap.js` 为三星系航线图；源码无独立星座命名表。

### 5.3 卡牌、单位、阵容（全文见 D，附 56 张 CSV）

- 两套同名「卡」：**收藏卡 CREW CARD 56 张**（权威 `src/cards.js`，入口 `screens/cards.js`「CONTROL CENTER / CREW AT THE SITE」）；**场馆升级卡 VENUE CARD** = 18 条升级轨（`src/venue/sim.js` + `src/ui/cards.js`，`cardModel` 输出 lock/goal/up/unit 四形态）。
- 卡结构：`{id:"cr-<slug>", type:"crew", name, sys(6 岗位), r(0..3), tags(2), bio, role}`；存档 v3：`own[id]={lv,n}`、`seats[stage][sys]=cardId`、`pity/ads/gifts/dupGems`。
- 分布：common 24 / rare 14 / epic 12 / legendary 6；岗位 cores 10、cooling 10、clock 9、memory 9、power 9、uplink 9；倾向 rig 20 / arena 20 / even 16；11 个标签（VETERAN 13、NIGHT 13、ROOKIE 12、ELITE 12…）。
- 等级上限 10；升级副本表 `[1,2,3,4,6,8,11,15,20]`（累计 70 张）；等级倍率 lv≥5 ×1.5、lv≥10 ×2（仅 `bp>0` 的 rare+ 生效）。
- crew% 曲线（even，lv1→lv10）：common .05→.14、rare .10→.542、epic .12→.60、legendary .18→.90；lean 再乘 rig ×1.2 / arena ×0.8，最高 legendary-rig-lv10 = 1.08。
- 阵容：6 个座位 = 6 岗位，一卡一岗、不可跨岗、须已拥有；每 stage 一套 6 座；`chips` 模式按 `Ee()` 清理多余 seats。
- 加成映射 `Tu()`：cores→`compute.tokPerCoreGHz`、memory→`foodMult`、cooling→`extraMult`、uplink→`checkMult`、power→`entranceMult`、clock→`pricePerToken`；公式 `l(m) = 1 + z + 0.05×bp`。
- TEAM 部门加成：同岗位每多 1 张 rare+ 卡 +2%（cores/cooling 满配 6 张 = +10%，其余 5 张 = +8%）。
- **`const Rt = !1` 关死了客户标签匹配整链**（`pe`/`se`/`ce`/`tagged` 成死代码，pay/job 恒 0）；`?oc_cardbonus=off` 把 `F[]` 全字段清零 = 一键关整卡加成；`disc%` 折扣仅 epic（4%→7.6%）/ legendary（8%→14.3%）。
- 抽卡：`crewJunior` 30 宝石/包（保底 rare/10 包，广告免费 90/9/1，日限 3）；`crewSenior` 60 宝石/包（保底 legendary/12 包）；解锁第 2 份合同赠 2 个 crewJunior；重复退 1/2/5/10 宝石；公会币商店 `crew_junior=60`、`crew_senior=150`。
- 6 个传奇专属 perk：volkova `coreRoom`（BAY+2/房×1.5）、zielinska `clockCap`（PAYS+10%/caps×1.15）、achebe `memStall`（BUILD+20%）、takahashi `halfThrottle`（LAUNCH+20%）、kowalczyk `psuCap`（RECOVERY+15%）、okoro `noDrops`（CATCH+5%）；`cards-bonus.js` 另含 night .3（≤120 min）、build .3、stamp 1、fleet 1.5、buildFast .75、jobCash 2。
- `expand.js` 是场馆扩建（12 级 600→36000 s，宝石 1 宝石/分钟，广告每次 60~1800 s、每建筑最多 4 次）；`lab.js` 是研发 R&D（8 项 × 50 级，槽位 0/30/150/400/1000 宝石），不产卡；头像 14 款（8 款 vip 免费 + 6 款各 50 宝石），已拥有的收藏卡可当头像。

### 5.4 进度、声望、任务、赛跑、奖杯（全文见 E）

- **Prestige（Franchise/转生）**：收益 `floor(pend × paramsMult)`；chips 走幂曲线 `k·(x/base)^exp`（k=25、exp=1/4、base=3.5e8）；门槛 `max(1, ceil(u()×ne()/100))`，`ne()` 默认 400；重置现金/升级/站点，保留 R&D、crew、gems、记录。7 个条目：PUBLIC OUTREACH +0.15×paramsMult/级（上限 10）、SPONSORSHIPS +0.25×income（30）、FLIGHT VETERANS +0.15 compute（25）、LEAN FACTORY +0.15 memory（25）、NIGHT OPS +0.10 offline（6）、STARTUP GRANT +1 seed（8）、HEAD START +1 起始站（上限 2，成本 60×4^n）。
- **商店阶梯礼包 Ladder**（`ladder_1` ORBIT SUPPLY $19.99：1700 宝石 + 10 精英包 + 2 传奇；`ladder_2` DEEP SPACE SUPPLY $49.99：3500 宝石 + 30 精英包 + 12 传奇）：窗口 72 h、最多弹 2 次、间隔 12 h、首弹需 10 分钟且 ≥150 宝石、免条件兜底 12 h；状态机 `armed → next → bought / expired`。
- **Quests（教练建议，非任务列表）**：14 种目标类型（CLUSTER .30 / FIX .35 / UPGRADE .20 / LEVEL .15 / SPEED .15 / INCOME .05 / CELLS −.25 / FINISH .25 / LAB_START 1.20 / LAB_DONE −.10 …）；现金奖励 `max(0.5×money, 10 s×income)` 并以「目标花费×0.5」封顶；每完成 6 个目标额外 3 宝石。
- **Race 竞速**：现金/距离赛交替 30/60/60/45 分钟，4 bot；名次奖励 20 宝石+精英包 → 12 → 8 → 4 → 2 宝石；bot 目标系数 `[1.02, 0.90, 0.78, 0.62]`、位差 `[.06, −.02, −.10, −.18]`、防碾压 1.75；连败 2 次起每次 +0.08，上限 +0.24。
- **Cup 奖杯赛**：每周 30 座、前 12 晋级、至少 2 场；7 段位 CADET→LEGEND（周宝石 8/10/12/15/18/22/26，单场基准分 33→45，护盘 +0~+6%）；单场积分 = 名次分 50/38/28/20/14 + 差距最多 15（上限 65），赛季积分 ×(1+0.25×段位)；4 周一赛季，星级 BRONZE 12 / SILVER 30 / GOLD 60；名次系数 1.0/0.7/0.45/0.25/0.15 ×段位宝石（可看广告 ×2）；周里程碑 40/110/200/320/480 分 → 3/5/8/10/15 宝石。
- **Daily / FTUE / First Week**：7 日循环（5 / 15 / 包 / 900 s / 5 / 包 / 15+1800 s+传奇包）+ 第 10/20/28 天里程碑（20/30/50 宝石 + 3600 s），进度条 28 天、宽限 1 天；FTUE 30 步 6 条教练；首周 12–13 任务 7 宝箱共 140 分（安装 ≤2 天且已升 2 项才触发）。
- **pace 调速**：`paceX = clamp((par/minPerDay)^0.5, 1, 3)`，60 s 更新、单次漂移 ≤1%，作用于收入/服务/时间；7nm 默认建造 600 s；合同与价格倍率区间 `[0.1, 5]`。

### 5.5 社交、对抗与限时活动（全文见 F）

- **公会 Clans**：每夜一场；报名截止 19:00 UTC、开战 20:00 UTC；等级上限 50，`xp = round(331(n−1)^3 × (1+0.49×max(0,n−10)/40) / 250) × 250`；24 徽章 0~300 宝石；战功兑换胜 30 / 败 10 宝石；仓库与徽章见 `config/clan-vault.js`、`config/clan-emblems.js`。
- **公会战 Clash**：周一 00:00 UTC 起 5 天；6 个 BOSS 轮换、7 层（PERIMETER→CORE）；`HP = max(1e6, 700×(A+B)/2)`；每轮 3 次攻击（20 s/次）、归零日 ≤5 次（每周免费 10 + 广告 10）；进攻名额 3（8 h 补 1 / 20 宝石）。
- **竞技场**：9 段位（BRONZE→WORLD，周期 1/1/3/3/7/7/7/7/7 天）、30 席；AI bot 补位（强度 `anchor×(0.6+0.55r)`、胜率 `0.55+0.37r`、每日 1~17 战）；真人侧 `arenaJoin/arenaState/arenaClaim`；奖杯每胜 +32（8 s 节流）。
- **排行榜**：5 指标（bench/trophies/revenue/weekBench/weekRevenue），榜容 100（服务端上限 200），周一 UTC 归零；名称 3~16 位 + 26 屏蔽词 + 9 头像 + ~150 国家。
- **赛季**：30 天（第 27 天结束）、30 级、200 XP/级、买级 50 宝石；PRO $4.99 / ELITE $19.99（+5 级 + 边框）；广告 XP 10（日限 3）；首签 200 XP。
- **地图事件**：5 天一轮换 `hunt ↔ link`（epoch `2026-10-15T07:00Z`）；LINK = cable 120 / 3 格（4 格 100 宝石）/ mult `[1,3,10]` / 伙伴上限 5；HUNT = 15 城 / 4~7 城网格 / 15 档藏宝 / 32 强（冠军 100 宝石 + crewSenior）。
- **Agency 代理公会**：独立 `agencyApi`，30 席 30 级、每日 SUPPLY DROP、5 档周任务（MOON→HELIOPAUSE）、24 徽章、行星勘探 + 扇区改造（广告 +1 charge）；`discovery/terraform` 各 10% holdout A/B。
- **远征**：8 区域（DEBRIS FIELD→ICE SHELF）、6 档掉落（COMMON→ARTIFACT）、8 次保底、24 件遗物（fx：income/research/trip/offlineCap/offlineRate/odds/skips）。
- **HIGH SHOT 限时赛**：每 30 小时轮换 highshot/redline/duel。**节日促销**：7 档期（圣诞/元旦/情人节/复活/夏季/万圣/黑五）。**增益窗口**：每周 48 h 轮换（远征 −25% / 竞速 ×2 / 扫描 ×2 / 研究 −20%）。**转盘**：每日免费 1 + 金币 2。**扫描**：9 星 × 8 遗迹，充能恢复 7200 s。**猎头**：每日 1 次免费 + 4 个付费档位 + 天梯。
- **内购 SKU**：见 §5.6 与 G。

### 5.6 商业化、后端、埋点（全文见 G）

- **IAP 共 29 个 SKU**（前缀 `com.studioadept.launchpad.`）：宝石 6 档（`gems_1..6` → 客户端 `gems_100…6300`，$1.99~$99.99；`gems_2750` 实发 2850）、`no_ads` $9.99（去强制插屏 + 200 宝石）、`income_2x` $4.99、`income_3x` $9.99、`idle_3x` $4.99、`welcome_pack`/`welcome_pack_last` $1.99（250/300 宝石，复用同一 productId）、`vip_bundle` $19.99（永久非订阅：vip + noAds + income2x，520 或 1100 宝石 + 2 张 crewSenior）、`ladder_1` $19.99、`ladder_2` $49.99、`card_bundle` $9.99、`season_pro` $4.99、`season_elite` $19.99、`headhunt_1..4` $1.99/$4.99/$9.99/$19.99、`holiday_hero/mega/deal/pick_1..3/flash`（默认不启用）。
- **支付校验**：原生 `OCNative.store` / `OCNative.iap`；Web 侧有 Google Play 离线 RSA 验签、可选 `playVerify` 云函数与可选 Adjust 校验；随包默认 `iap_signature_enforce=true, iap_signer_enforce=false, iap_server_verify=false, iap_server_enforce=false` → **无强制服务端收据验证**；发奖幂等由客户端 `grants` 控制。
- **广告**：仅通过 `OCNative.max` 接 **AppLovin MAX**，Web 包不含 AdMob/UnityAds/ironSource 代码，也无硬编码 MAX SDK Key/ad unit ID；Web 定义 **47 个广告位：45 个激励位 + 2 个插屏位**（placement 字符串），无内置真实 ad unit ID。激励位默认无日限，次级上限如 `scan_ad=12→4`、`headhunt_free=3→1`、`wheel_gold=5→2`；`shop_gems_ad` 8 宝石/次、每日 3 次。
- **插屏频控**：首次需活跃 600 s 或 tier 2；触发后间隔 250 s、最小间隔 120 s、社交操作后冷却 30 s；`noAds` 只取消强制插屏；`app_open` 是欠账补偿广告而非独立开屏网络。
- **商店限时礼包 `store-offers.js`**：定向信号 + 加权评分（5 类、5 种触发）；默认第 2 次会话起、总游玩 ≥15 分钟；展示间隔 15 min、每会话最多 2 次、每日最多 3 次、24 h 最多 10 条记录，连续忽略 3 次冷却 7 天。
- **远程配置**：`OC.CONFIG.remote.defaults` **224 个标量键、153 个数值范围**；优先级 测试 latch → 即时 override → 原生返回值 → 已应用缓存 → 随包默认；原生拉取激活上限 60 s；非法取值回退默认。
- **埋点**：注册表 **198 个事件**，按事件配置写入 Firebase Analytics（GA4）与 AppMetrica；Adjust 单独映射关键事件、广告曝光、活跃时长、广告收入里程碑；购买收入由原生收据验证队列上报。
- **隐私**：分析/广告双 opt-in；iOS ATT；Google UMP 风格 `PrivacyGate` 地区表单（31 个 EEA 相关地区）；评分引导需 600 s 活跃或购买后触发。
- **本地通知**：21 种类型、40 个 ID 槽位、3 通道；默认每日上限 3 条、22:00–09:00 免打扰。

---

## 6. 数值速查表

| 主题 | 关键数值 |
|---|---|
| 版本 | 1.5.0 (19)，commit `e57479d`，channel `store` |
| 模拟 | 固定步长 0.05 s，20 tick/秒；单帧 dt ≤0.25 s；每帧最多 400 tick；存档 5 s 一次；收入窗 181 s |
| 层级缩放 | 每层币值 ×30，瓦特 ×10 |
| 成本 | `里程碑倍率(1.5/10 级) × baseCost × costGrowth^(lv−1) × 早期折扣` |
| 离线 | `k×(1+S/p)×rate + O`，rate 0.25（idle3x 0.75）；min 240 s、sim 3600 s、cap 5400 s、窗宽 120 s |
| 合同 | 5 档：sizes `[750,3500,8600,24000,76000]`，cashSec `[45,60,90,120,180]`，gems `[1,1,2,3,4]` |
| 声望 | 门槛 `max(1, ceil(u×ne/100))`，ne=400；chips 曲线 k=25、exp=1/4、base=3.5e8 |
| 收藏卡 | 56 张（24/14/12/6），等级 1–10，副本累计 70，lv5 ×1.5、lv10 ×2 |
| 卡包 | crewJunior 30 宝石（保底 rare/10）；crewSenior 60 宝石（保底 legendary/12） |
| 火箭 | 29 火箭 × 4 部件 = 116 研究项，0–4 级 +25%/级，研究上限 28,800 s |
| 飞行 | 120 Hz 子步，推力 34，重力 −10/s，耗油 17/s，满热 0.1 s 爆炸，满箱 45 s（SPARROW） |
| 高度 | 104 里程碑：Sol 45(+240%,1925💎)、Proxima 30(+160%,2617💎)、Alpha 29(+150%,2455💎)；合计 +550%、6997💎 |
| 行星门槛 | MOON 384,400 km & stage≥4；MARS 55,000,000 km & stage≥8；Alpha 需 `px_gap & stage≥21` |
| 赛季 | 30 天（27 天结束）、30 级、200 XP/级、买级 50 宝石；PRO $4.99 / ELITE $19.99 |
| 竞技场 | 每胜 +32 奖杯；bot 胜率 `0.55+0.37r` |
| 公会战 | 周一 00:00 UTC 起 5 天，7 层 BOSS，`HP=max(1e6, 700(A+B)/2)` |
| 广告位 | 45 激励 + 2 插屏；首次插屏 600 s 或 tier2，间隔 250 s，最小 120 s |
| 远程配置 | 224 键 / 153 数值范围 |
| 埋点 | 198 个注册事件；Adjust + GA4 + AppMetrica |
| IAP | 29 个 SKU；宝石 $1.99~$99.99；VIP $19.99 永久 |
| 云存档 | 仅 Android，v5 上限 450,000 字节，普通写 120 s |
| 推送 | 21 类本地通知，每日 ≤3 条，22:00–09:00 免打扰 |

---

## 7. 对「能不能逆向 / 能逆到什么程度」的最终回答

1. **能**。`assets/public` 就是完整的客户端源码（压缩+短名混淆），配合自研 AXML/ARSC/DEX 解析器可把整个包读到配置级精度。本报告与 A–H 八份子报告覆盖了 **经济公式、全部数值表、全部系统规则、全部商品/广告位/事件/远程配置键**。
2. **不能直接得到的三样**：可读变量名（已混淆为短名）、服务端实现（云函数 `clubApi`/`agencyApi` 与 Firestore 规则不在包内）、商店实时价格（由 Play 返回）。
3. **护甲薄弱点**：Pairip 只在 Application 层；玩法逻辑、经济、发奖、校验开关全在明文 JS 里，改一个布尔常量（如 `Rt`、`ZOOM.*`、远程默认值）即可改变行为。这也是 WebView 打包放置游戏的通用风险面。
4. **若后续要继续深挖**，最自然的三个方向是：① 用 Prettier 全量格式化 `assets/public/src` 并做符号重命名，得到近似源码的阅读副本；② 在本地起一个静态服务用浏览器加载 `assets/public`（mock 模式），对照本报告的公式做数值验证；③ 云存档/排行榜互通性测试（受限于 F 报告列出的客户端直写字段）。

---

## 8. 子报告索引

- A 核心循环与经济：[A-core-economy.md](</Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/A-core-economy.md>)
- B 火箭与飞行：[B-rocket-flight.md](</Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/B-rocket-flight.md>)
- C 渲染与场景：[C-render-scene.md](</Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/C-render-scene.md>)
- D 卡牌与单位：[D-cards-units.md](</Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/D-cards-units.md>) ｜ 卡牌全表：[data-cards-catalog.csv](</Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/data-cards-catalog.csv>)
- E 进度与任务：[E-progression-quests.md](</Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/E-progression-quests.md>)
- F 社交与活动：[F-social-events.md](</Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/F-social-events.md>)
- G 商业化与后端：[G-monetization-backend.md](</Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/G-monetization-backend.md>)
- H Android 宿主：[H-android-host.md](</Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/H-android-host.md>) ｜ 解码清单：[AndroidManifest.decoded.xml](</Users/gary/Documents/deepseek-harness/default-workspace/irl/reports/AndroidManifest.decoded.xml>)

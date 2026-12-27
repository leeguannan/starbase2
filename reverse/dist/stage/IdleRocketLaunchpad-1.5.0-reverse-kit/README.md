# Idle Rocket Launchpad 1.5.0 (19) — 逆向分析资料包

样本：`Idle+Rocket+Launchpad_1.5.0_APKPure.xapk`（包名 `com.studioadept.launchpad`，versionCode 19）。
结论：**可逆向，高可逆样本**——非 Unity/il2cpp，游戏逻辑是 `assets/public` 中的明文 JavaScript（单行压缩 + 短标识符，常量/数值/字符串全部明文）；宿主为 Capacitor(Ionic) WebView 壳，叠加 25+ 广告/归因 SDK，仅 Pairip DRM 替换 `Application`。

本次更新新增 **实测运行截图图集（23 张，860×1864 PNG）**：把解包出的原始 Web 层在无头 Chrome 中真实运行并逐屏截图，写成中文图解 `01-reports/09-游戏界面图解.md`，与总报告和各子报告交叉引用。截图脚本在 `04-tools/shot/`。

## 目录结构

```
IdleRocketLaunchpad-1.5.0-reverse-kit/
├── README.md                      本文件
├── 01-reports/                    文档与结果（中文）
│   ├── 00-MASTER-REPORT.md              ★ 先读这份（逆向分析总报告）
│   ├── 09-游戏界面图解.md               ★ 23 张实机截图逐张解读（界面 × 系统 × 源码对应）
│   ├── A-core-economy.md          核心循环与经济系统（公式逐条还原）
│   ├── B-rocket-flight.md         发射场 / 站点升级 / 火箭科技 / 手操飞行 / 高度里程碑
│   ├── C-render-scene.md          Pixi 渲染、舞台分层、DOM UI、音效、性能调度
│   ├── D-cards-units.md           收藏卡、单位、稀有度、抽卡、阵容与传奇 perk
│   ├── E-progression-quests.md    chips/sites 两套世界线、声望、商店阶梯、任务、Race、Cup、节奏
│   ├── F-social-events.md         公会/公会战、竞技场、排行榜、赛季、猎头、地图事件、远征、节日、转盘等
│   ├── G-monetization-backend.md  29 个 IAP SKU、47 个广告位、224 个远程配置键、198 个埋点、云存档、netgate
│   ├── H-android-host.md          Manifest / 权限 / 组件 / ABI / SDK 全表 / Capacitor 配置 / 本地化
│   ├── screenshots/               01–23 正式截图（首启、主界面、设施升级、里程碑、星图、科研、干员开包、商店、增益、竞速、档案、手操飞行等）
│   ├── AndroidManifest.decoded.xml   解码后的可读清单
│   ├── manifest.json                 清单结构快照
│   ├── data-cards-catalog.csv        56 张收藏卡机器可读清单
│   ├── locale_stats.txt / sdk_versions.txt
│   └── _raw/                         大体积中间数据：resources_strings.txt、sdk_constants.txt、dex_packages.txt
├── 02-recovered-webapp/           逆向出的游戏源码（明文）
│   └── assets/public/             完整 Web 应用：index.html、src/（232 个 JS 文件）、services/、screens/、config/、vendor/pixi.min.js 等
├── 03-assets/                     素材与宿主侧原件
│   ├── icon.png                   应用图标 512×512
│   ├── AndroidManifest.binary.xml 原始二进制清单
│   ├── resources.arsc             基础包资源表
│   ├── host-config/               capacitor.config.json、capacitor.plugins.json
│   ├── native-libs-arm64/         arm64-v8a 原生库（广告/归因 SDK 的 .so，无游戏引擎）
│   └── locale-splits/             18 种语言的 resources.arsc（游戏本体仅英文）
└── 04-tools/                      自写解析器与截图工具
    ├── axml.py / arsc.py / dex.py / dexconst.py / gen_report.py   清单/资源/DEX/报告解析
    └── shot/                      cdp.mjs（零依赖 CDP 驱动）、lib.mjs（操作助手）、tour.mjs / tabs_clean.mjs（图集采集脚本）
```

## 怎么读

1. 先看 **01-reports/00-MASTER-REPORT.md**：§0 结论与覆盖度、§3 游戏全貌、§6 数值速查表。
2. 想快速建立直观印象，打开 **01-reports/09-游戏界面图解.md**：从首启 ATT/隐私弹窗、新号主界面，到四类设施升级卡、里程碑、地球星图、R&D 火箭/基础设施、干员开包、商店各分类、BOOSTS 广告增益、SPACE RACE、个人档案，再到手操飞行点火与 HEAT 教学，共 23 张图逐张标注「画面里有什么 / 背后是哪个系统」。
3. 查具体系统按 A–H 索引跳转（图解每节都给了对应报告章节）。
4. 看代码：`02-recovered-webapp/assets/public/`（入口 `index.html`，核心逻辑在 `src/`）。文件是单行压缩 JS，建议 `npx prettier --parser babel <file>` 或 `js-beautify` 格式化后阅读；全局命名空间 `OCG`，默认 `OCG.ladder = "chips"`，`?oc_ladder=sites` 切到另一条世界线。
5. 想复核宿主层：`03-assets/AndroidManifest.binary.xml` 可用 `04-tools/axml.py` 解码；`04-tools/gen_report.py` 是报告数据生成脚本。

## 截图是怎么来的（可复核）

- 运行的是本包 `02-recovered-webapp/assets/public` 的原始明文 Web 应用（等同于 APK 内游戏逻辑），在无头 Chrome 中按 430×932、DPR 2、移动 UA 加载；输出 860×1864 PNG。**不是在 Android 真机/模拟器上截的**，是游戏自己的 Web 层真实运行结果，不是模拟图或重绘。
- `cdp.mjs` 只依赖 Node ≥22 的 WebSocket 与 Playwright 缓存中的 Chrome for Testing；通过 CDP `Fetch` 拦截并阻断所有非 `127.0.0.1`/`data:`/`blob:` 请求，因此不会连接游戏的线上后端、Firebase 或广告服务。
- 启动方式：在 `02-recovered-webapp/assets/public` 下运行 `python3 -m http.server 18765 --bind 127.0.0.1`，再 `node tour.mjs`。`lib.mjs` 中 `BASE` 默认指向 18765，`IRL_SHOTS` 可用环境变量覆盖输出目录；Chrome 路径可用 `IRL_CHROME` 覆盖。
- 为了在几分钟内展示中前期全部界面，使用游戏**自带**的 DEV 面板（`src/ui/dev.js`，发布构建默认被 `window.__OC_STORE_BUILD=!0` 删除，截图时注入为 `false` 以显示，见「图 04」）发放现金与钻石，并用其 `FINISH BUILD` 完成 CARGO / LANDING PAD 的计时建造。其余开包、抽卡、手操飞行、切页与各弹窗均为正常 UI 交互。图 23 的 HEAT 教学浮层是飞行原生教学，非脚本添加。
- 截图语言为游戏内英文；正式图文件名为 `01-first-launch-att.png` … `23-flight-heat-tip.png`。`irl/reports/screenshots/_probe/` 的开发中间图未随包分发。

## 未收录（保持包体精简）

- 原始 XAPK 本身与 8 个 `classes*.dex`（原始文件仍在你提供的下载路径）。
- `main/res` 下约 8.8 MB 第三方 SDK 资源、`main/assets` 下广告 SDK 的 H5 素材（audience_network、iads 等）。
- 说明：A–H 各系统报告以源码阅读 + 静态交叉核对还原，**未在 Android 真机/模拟器运行验证**；本次新增的截图仅验证了 Web 层在桌面无头浏览器中的实际渲染与交互（无外部网络），未覆盖 Android 原生广告、真实计费页、Firebase 推送等宿主侧行为。

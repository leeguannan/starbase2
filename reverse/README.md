# 逆向工程参考资料（reverse/）

本目录是原版《Idle Rocket Launchpad 1.5.0》逆向分析产出的镜像，来源于本机 `/Users/gary/Documents/deepseek-harness/default-workspace/irl/`（2026-12-27 复制入库）。

> **用途与边界**：仅供学习、对比与还原原版逻辑（数值/系统/界面参考）。版权归原作者所有。**禁止把本目录任何文件复制进 `minigame/`**（项目硬约束：零原版素材/源码进包）。本目录不参与 `scripts/verify/scan.mjs` 与 `d12-ui-run` 的包体断言（它们只扫描 `minigame/`）。

## 目录映射（原 `irl/` → 本仓库 `reverse/`）

| 原路径 | 本仓库路径 | 内容 | 体积 / 文件数 |
|---|---|---|---|
| `irl/reports/` | `reverse/reports/` | 逆向分析报告（总报告 + 09 界面图解 + A–H 分报告）、`screenshots/`（01–23 正式图 + `_probe/` 过程图）、中间数据（`dex_packages.txt`、`resources_strings.txt`、`sdk_constants.txt`、`AndroidManifest.decoded.xml`、`manifest.json`、`data-cards-catalog.csv` 等）与生成脚本（`build_report.py`、`build_catalog.py`、`extract_cards.py`） | 20 MB / 104 |
| `irl/main/assets/public/` | `reverse/main/assets/public/` | 逆向出的原版 Web 应用明文源码：`index.html`、`src/`（134 个 JS）、`services/`、`screens/`、`config/`、`proposals/`、`audio/`、`icons/`、`vendor/`、`plugins/` 等（整个 Web 应用共 270 个文件、232 个 JS） | 10 MB / 270 |
| `irl/dist/stage/IdleRocketLaunchpad-1.5.0-reverse-kit/` | `reverse/dist/stage/IdleRocketLaunchpad-1.5.0-reverse-kit/` | 整理好的「逆向分析资料包」：`README.md`、`01-reports/`、`02-recovered-webapp/`、`03-assets/`、`04-tools/` | 25 MB / 355 |
| `irl/tools/` | `reverse/tools/` | 自写解析器（`axml.py`、`arsc.py`、`dex.py`、`dexconst.py`、`gen_report.py`）与截图探针（`shot/`） | 236 KB / 38 |

> 说明：`reverse/main/assets/public/` 与 `reverse/dist/stage/.../02-recovered-webapp/assets/public/` 内容逐字节一致；`reverse/reports/` 与 `reverse/dist/stage/.../01-reports/` 的 Markdown 报告内容一致（仅总报告文件名不同：`00-Idle-Rocket-Launchpad-逆向分析总报告.md` ↔ `00-MASTER-REPORT.md`）。保留两套路径是为了让 `docs/` 里引用的原 `irl/...` 路径可以在 `reverse/...` 直接对上。

## 怎么读（先看这三处）

1. **总报告**：`reverse/reports/00-Idle-Rocket-Launchpad-逆向分析总报告.md`（同 `reverse/dist/stage/IdleRocketLaunchpad-1.5.0-reverse-kit/01-reports/00-MASTER-REPORT.md`）；界面图解：`reverse/reports/09-游戏界面图解.md`。资料包说明：`reverse/dist/stage/IdleRocketLaunchpad-1.5.0-reverse-kit/README.md`。
2. **原版源码**：`reverse/main/assets/public/`（入口 `index.html`，核心在 `src/`；单行压缩 JS，全局命名空间 `OCG`，默认 `OCG.ladder="chips"`，`?oc_ladder=sites` 切到 `sites` 世界线）。
3. **资料包**：`reverse/dist/stage/IdleRocketLaunchpad-1.5.0-reverse-kit/` 自带 README、报告、recovered-webapp、assets（图标/清单/资源表/17 个 locale arsc/arm64 原生库）与工具。

## 未入库的内容（仍保留在原 `irl/` 本机路径）

以下为原始样本/解包输入，不属于逆向产出，且体积大，未提交：

- `irl/xapk_raw/`（原始 XAPK/APK 与 split 配置，约 74 MB；含 67 MB 的 `com.studioadept.launchpad.apk`）
- `irl/splits/`（split 资源/原生库提取，约 5.6 MB）
- `irl/main/` 除 `assets/public/` 以外的解包原件（`classes*.dex`、`res/`、`lib/`、第三方 SDK 资源等）
- `.DS_Store`、`tools/__pycache__/` 等本机垃圾文件

原版样本也可从 APKPure 重新获取（包名 `com.studioadept.launchpad`，versionCode 19）。

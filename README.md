# 星港轨道计划（starbase2）

微信小游戏《星港轨道计划》——原版《Idle Rocket Launchpad 1.5.0》的高还原复刻＋全汉化＋差异化系统（星轨校准、星港观景台、发射可靠性、回收场扩展、星图等），原生小游戏运行环境（无 DOM/WebView），零原版素材（程序化绘制与合成）。

## 目录结构

| 目录 | 内容 |
|---|---|
| `minigame/` | 微信小游戏工程本体（可直接导入微信开发者工具） |
| `docs/` | 阶段任务书、接手提示词、交付报告与项目全貌说明 |
| `scripts/` | 构建脚本与 `scripts/verify/` 下的验证/回归脚本 |
| `reverse/` | 逆向工程参考资料（原版逆向报告、原版 Web 源码、reverse-kit、工具；仅供对照，禁止复制进 `minigame/`） |
| `artifacts/`（不入库） | 本地测试产物与报告 JSON，由验证脚本生成 |
| `experiments/`（不入库） | 开发过程中的一次性补丁、备份与探针 |

## 快速开始

- 无 npm 依赖，无需 install；Node 22+。
- 验证：`node scripts/verify/scan.mjs`（包体门禁）等；全部脚本位于 `scripts/verify/`。
- `venue-run` 与 `harness-run` 需要本机 Chrome（可用 `IRL_CHROME` 覆盖路径）。
- 验证脚本串行执行，运行时不要并发修改 `minigame/`。

## 文档入口

- 项目全貌与评审交接说明：[docs/项目全貌与评审交接说明.md](docs/项目全貌与评审交接说明.md)
- 逆向工程参考资料：[reverse/README.md](reverse/README.md)（原版逆向分析报告、原版 Web 明文源码、reverse-kit、工具）
- 复刻与差异化方案：[docs/星港轨道计划-复刻与差异化方案.md](docs/星港轨道计划-复刻与差异化方案.md)
- 最新阶段（D13）：[docs/D13-高站tier2-5单点评估报告.md](docs/D13-高站tier2-5单点评估报告.md)

## 当前状态

- M0、M1-1…M1-7、D2–D12 已交付；D13 为高站 tier2–5 只读单点评估（结论：维持单站 CAROUSEL/tier1）。
- 待办：真机统一验证、真实广告位、云存档真实后端、D4 场景美术、D1 品牌视觉、提审合规。

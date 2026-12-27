# 卡牌 / 单位 / 阵容 / 加成 子系统技术说明

> 目标工程：`/Users/gary/Documents/deepseek-harness/default-workspace/irl/main/assets/public`
> 负责范围：`src/cards.js`、`src/cards-bonus.js`、`src/cards-perks.js`、`src/ui/cards.js`、`src/expand.js`、`src/venue/sim.js`、`screens/cards.js`、`screens/clients.js`、`screens/lab.js`、`config/avatars-premium.js`、`config/clan-emblems.js`、`config/clan-vault.js`
> 配套数据：`data-cards-catalog.csv`（56 张卡全清单）、`extract_cards.py`（抽取脚本）、`build_catalog.py`（CSV 生成）、`_cards_raw.json`（原始结构化中间件）

---

## 0. 一句话结论：这是两套互不相同的"卡"

| 体系 | 载体 | 入口 | 数量 | 数据源 |
|---|---|---|---|---|
| **收藏卡（CREW CARD）** | 抽卡获得的小人卡，56 张 | 导航 `Cards` → `screens/cards.js`（标题 `CONTROL CENTER / CREW AT THE SITE`） | 56 | `src/cards.js` |
| **场馆升级卡（VENUE CARD）** | 每局现场可点击的升级轨（接待/入场/售卖/落座…） | 舞台 HUD 的卡片条 → `src/ui/cards.js` | 18 条轨 + 1 条 `unit` + `moveUp` 目标卡 | `src/venue/sim.js` + `src/ui/cards.js` |

收藏卡唯一权威数据文件是 `src/cards.js`（`window.OCG.cards` 契约）。`src/cards-bonus.js` / `src/cards-perks.js` 是它的**插件层**，通过 `OC.cards` 契约挂载，缺失时整块功能降级为 no-op。

---

## 1. 收藏卡数据模型（`src/cards.js`）

### 1.1 卡牌定义（`Ce.crew`）

每张卡由 `wt` 数组生成，运行时展开为对象：

```js
{ id:"cr-<slug>", type:"crew", name:"VERA NOVAK", sys:"cores",
  r:0..3,              // 稀有度索引
  tags:["VETERAN","ELITE"],
  bio:"Calls a go before you ask.",
  role:"FLIGHT DIRECTOR" }   // role 由 sys 反查 de[]
```

- `id` 命名空间固定为 `cr-` 前缀（共 56 个）。
- `sys` 只能取 6 个岗位之一：`cores / clock / memory / cooling / power / uplink`。
- `tags` 取自 11 个固定标签：`ROOKIE, HEAVY, VETERAN, NIGHT, TEST, GROUND, COMMS, GLOBAL, DEEP, ELITE, CLASSIFIED`，每卡恰好 2 个。

### 1.2 存档结构（`Ne()`，版本 `v:3`）

```
{ v:3, unlocked:bool, own:{ [cardId]:{lv, n} }, seats:{ [stage]:{ [sys]:cardId } },
  legacy:null, fm:{}, pity:{}, opened:{}, ads:{day,used}, seen:{},
  gifts:[{pack,min,exact,src,n}], gemsSpent, dupGems, navDay, refund }
```

- `own[id].lv` 等级（1..10）、`own[id].n` 累计副本数。
- `seats[stage][sys] = cardId`：一个 stage（芯片模式下 = 一个 tier/场地）每个岗位只能放 1 张卡。
- `legacy`：旧版 `seats` 键格式的迁移暂存区。
- `fm`：芯片 FM 缓存。

### 1.3 稀有度表（`k[]` / `S{}`）

| 稀有度 | label | 色值 | crew[base, perLv] | tag[base, perLv] | disc[base, perLv] | coll | dupGems |
|---|---|---|---|---|---|---|---|
| common | COMMON | `#b9c4ce` | 0.05, 0.01 | 0.03, 0.006 | 0, 0 | 0.002 | 1 |
| rare | RARE | `#5b9dff` | 0.10, 0.019 | 0.065, 0.012 | 0, 0 | 0.004 | 2 |
| epic | EPIC | `#b583ff` | 0.12, 0.02 | 0.08, 0.013 | 0.04, 0.004 | 0.008 | 5 |
| legendary | LEGENDARY | `#f2c94c` | 0.18, 0.03 | 0.12, 0.018 | 0.08, 0.007 | 0.016 | 10 |

`dupGems` = 重复卡折算宝石；满级重复按 `Ye()` 额外累加 `Σ Ie` 份稀有度 dupGems。

### 1.4 稀有度加成表 `F[]`（同时决定"岗位加成等级 bp"与"部门可加成"）

| 稀有度索引 | lv | bp | dept | night | nightMin | build | stamp |
|---|---|---|---|---|---|---|---|
| 0 common | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| 1 rare | 1 | 1 | 1 | 0 | 0 | 0 | 1 |
| 2 epic | 2 | 1 | 1 | 0.03 | 15 | 0.03 | 1 |
| 3 legendary | 3 | 1 | 1 | 0.06 | 30 | 0.06 | 1 |

> `P`（卡片加成总开关）为真，除非 `?oc_cardbonus=off` / `localStorage["oc.latch.cardbonus"]="off"`；为假时上表所有字段被清零，整套加成归零。

---

## 2. 等级、升级曲线与副本

| 项 | 值 | 出处 |
|---|---|---|
| 等级上限 `C` | **10** | `src/cards.js` |
| 升到 lv n+1 所需副本 `Ie` | `[1,2,3,4,6,8,11,15,20]`（lv1→2 需 1，lv9→10 需 20，累计 70 张） | `Ie` |
| 等级倍率 `mt` | `[[10,2],[5,1.5]]`：lv≥10 → ×2，lv≥5 → ×1.5；**仅 bp>0 的稀有度生效**（common 恒 ×1） | `We()` |
| 额外 bp 阈值 `yt` | `[5,10]` | `oe()` |
| 收藏加成等级系数 `Et` | 2（`P` 关闭时为 0） | `It()` |

### 2.1 crew%（岗位产出加成）完整 1→10 级曲线（lean=even）

| lv | common | rare | epic | legendary |
|---|---|---|---|---|
| 1 | 0.050 | 0.100 | 0.120 | 0.180 |
| 2 | 0.060 | 0.119 | 0.140 | 0.210 |
| 3 | 0.070 | 0.138 | 0.160 | 0.240 |
| 4 | 0.080 | 0.157 | 0.180 | 0.270 |
| 5 | 0.090 | **0.264** | **0.300** | **0.450** |
| 6 | 0.100 | 0.295 | 0.340 | 0.510 |
| 7 | 0.110 | 0.326 | 0.380 | 0.570 |
| 8 | 0.120 | 0.357 | 0.420 | 0.630 |
| 9 | 0.130 | 0.388 | 0.460 | 0.690 |
| 10 | 0.140 | **0.542** | **0.600** | **0.900** |

> bold = 触发等级倍率。rig 倾向卡整列 ×1.2，arena 倾向卡整列 ×0.8。

### 2.2 tag%（客户需求匹配收益，lv1）

| 稀有度 | tag lv1 | tag lv10（lv≥10 ×2） |
|---|---|---|
| common | 0.030 | 0.084 |
| rare | 0.065 | 0.182 |
| epic | 0.080 | 0.220 |
| legendary | 0.120 | 0.330 |

### 2.3 disc%（升级折扣，只对 epic/legendary 生效）

| 稀有度 | lv1 | lv10 |
|---|---|---|
| epic | 4.0% | 7.6% |
| legendary | 8.0% | 14.3% |

折扣作用范围 `St`：uplink→`checkSpeed`；memory→`checkInstant`；cooling→`extraSpeed`；cores→`seatSpeed`；power→`foodSpeed`；clock→`checkPay,foodPay,extraPay`（`baseCost *= 1 - disc`）。

### 2.4 coll%（收藏度加成，按"已拥有卡的等级"求和）

| 稀有度 | lv1 | lv5 | lv10 |
|---|---|---|---|
| common | 0.2% | 0.4% | 0.6% |
| rare | 0.4% | 0.8% | 1.2% |
| epic | 0.8% | 1.6% | 2.4% |
| legendary | 1.6% | 3.2% | 4.8% |

作用：`economy.pricePerToken *= (1 + pay) * (1 + coll)`。

### 2.5 bp（岗位加成等级，来自稀有度 + 等级阈值）

| 稀有度 | lv1–4 | lv5–9 | lv10 |
|---|---|---|---|
| common | 0 | 0 | 0 |
| rare | 1 | 2 | 3 |
| epic | 2 | 3 | 4 |
| legendary | 3 | 4 | 5 |

作用：非 twist 状态下作为倍率 `1 + 0.05*bp` 叠加到该岗位所有产出；twist（地图事件）状态下改为"点数"直接加进 base。

---

## 3. 阵容槽位与放置规则

- **座位数 = 6**，与岗位一一对应：`cores, clock, memory, cooling, power, uplink`（`de[]` 数组顺序即座位顺序，UI 里前 3 个在上一排、后 3 个在下一排：`cd-seat` + `p<3?" up":""`）。
- **一卡一岗**：`Xe(e,t,n)` 写入 `seats[stage][sys] = cardId`；同岗位换卡必须先 `ge()` 卸下。
- **不可跨岗**：`s(c,a)` 校验 `l.sys === c`（岗位一致），否则丢弃。
- **必须已拥有**：`t.own[a]` 存在才可上座。
- **不能占用已拥有卡的重复席位**：`o[a]` 去重表。
- **stage 维度**：`w()` = 当前舞台（chips 模式下 = 当前 tier，每 tier 各有一套 6 座）；`Ee()` = 芯片数量；超出数量级的 seats 会被 `Dt()` 清理。
- **锁定规则 `D(e,t)`**：
  - 非 chips 模式 → `Nt(t)`：tier 1 且 `el.U`（场馆解锁系统）未解锁该卡则锁定；
  - chips 模式且 `e !== el.tier` → 仅 tier 1 且 `cS` 列表内、`!el.U.isUnlocked(t)` 时锁定；
  - 座位卡在 UI 上以 `BOTTLENECK` 角标显示，点击提示解锁文案。
- **上阵加成（`Se()`）**：只统计"未锁定 stage + 已上座"的卡；`crew[sys] = z(card) = re(card,lv) + Le(card)`。

### 3.1 lean 倾向（`Ge` / `Ve`）

| 倾向 | 名单人数 | crew% 倍率 | arena 倍率 |
|---|---|---|---|
| `rig` | 20 | **×1.2** | ×0.5 |
| `even` | 16 | ×1.0 | ×1.0 |
| `arena` | 20 | **×0.8** | **×1.75** |

`rig` 名单：okafor sato hassan jensen muller kim lindqvist kapoor mbaye naidoo chatterjee cohen nowak liu park wojcik nakamura isaksen volkova kowalczyk。
`arena` 名单：iyer carter zhang ogundipe berg rao abara halvorsen fischer moreno petrov ndiaye morales dubois kovac eriksson falana marquez zielinska okoro。

### 3.2 TEAM 部门加成（`Le()`）

同一岗位每多拥有 1 张"可部门加成"的卡（`F[r].dept>0` ⇒ 稀有度 ≥ rare），该卡额外 **+2%**（`gt=0.02`）。common 卡不参与。

| 岗位 | 可加成卡数（rare+） | 满配 TEAM 上限 |
|---|---|---|
| cores | 6 | +10% |
| cooling | 6 | +10% |
| clock | 5 | +8% |
| memory | 5 | +8% |
| power | 5 | +8% |
| uplink | 5 | +8% |

---

## 4. 加成系统总表（`Tu()`：卡 → 场馆全局）

| 岗位 | 影响对象 | 倍率公式 |
|---|---|---|
| cores | `compute.tokPerCoreGHz` | `× l("cores")` |
| memory | `venue.foodMult`（建造速度） | `× l("memory")` |
| cooling | `venue.extraMult`（货台速度） | `× l("cooling")` |
| uplink | `venue.checkMult`（检票速度） | `× l("uplink")` |
| power | `venue.entranceMult`（入场吞吐） | `× l("power")` |
| clock | `economy.pricePerToken` | `× l("clock")` |

其中 `l(m) = 1 + crew%(m) + (twist ? 0 : 0.05 * bp(m))`。

### 4.1 客户需求标签匹配（`pe` / `se`）—— 当前被硬关闭

`pe` 维护 49 个客户 id → 2 个需求标签（如 `pixelpal:["ROOKIE","GROUND"]`）。`se(card, client)` = 交集数量，上限 2；`ce(card, client) = tag%(lv) * fit`。

**关键发现：`const Rt = !1`** —— `se()` 首行即 `if(!Rt) return 0`，因此整套"客户标签匹配"收益在当前构建中恒为 0：`pay` 恒 0、`job` 恒 0、`tagged` 恒空。`pe` 表与 `Je()`/`Ce()` 的 tag 分支仍在，属于**保留但停用**的功能。

### 4.2 芯片 FM（`et()`）

`et(stage) = ( ∏_{seats} (1 + crew%) * (1 + 0.05*bp) )^(1/6)` —— 6 个岗位的几何平均。

---

## 5. 抽卡包经济（`X` / `vt`）

| 包 | 类型 | 名称 | 概率 | 保底 | 免费(广告) | 广告位/每日 | 宝石 1/10 连 |
|---|---|---|---|---|---|---|---|
| `crewJunior` | crew | CREW PACK `#63d3dc` | common 75 / rare 20 / epic 5 | rare / 每 10 包 | common 90 / rare 9 / epic 1 | `cards_crew_pack` / 3 | 30 / 270 |
| `crewSenior` | crew | ELITE CREW PACK `#f2c94c` | rare 60 / epic 35 / legendary 5 | legendary / 每 12 包 | — | 无 | 60 / 540 |
| `crewClan` | crew | AGENCY PACK `#a98bff` | common 100 | — | — | — | — |
| `crewClanR` | crew | — | common 85 / rare 15 | — | — | — | — |

- 旧包名映射 `vt`：`modelOpen→crewJunior`、`modelFrontier→crewSenior`、`crewElite→crewSenior`。
- **解锁赠送**：`navUnlockJobs.cards = 2`（完成第 2 份合同解锁卡片页），赠送 2 个 `crewJunior` 包（`_e`，src `welcome`）。
- **每日广告开包**：`crewJunior` 每天 3 次（`ads.perDay`）。
- **重复卡**：按稀有度折 `dupGems`（1/2/5/10）；满级重复按 `Ye()` 额外折算。

---

## 6. perks 永久被动（`src/cards-perks.js`）

| 卡 | key | 标签 | 实现 | 数值 |
|---|---|---|---|---|
| `cr-volkova` | `coreRoom` | BAY +2 | `UN.coreRoom = round(room0*1.5)`；`hallCap×1.5`；`bayAdd+2` | ×1.5 / +2 |
| `cr-zielinska` | `clockCap` | PAYS +10% | 所有 caps `×1.15`；level `×1.15`；`pricePerToken×1.1` | ×1.15 / ×1.1 |
| `cr-achebe` | `memStall` | BUILD +20% | 覆写 `unitRates/serviceRate`（stall 恢复）；`foodMult×1.2` | ×1.2 |
| `cr-takahashi` | `halfThrottle` | LAUNCH +20% | `throttleFactor = 1-(1-n)*0.5`（节流减半）；`extraMult×1.2` | 节流 ×0.5 / ×1.2 |
| `cr-kowalczyk` | `psuCap` | RECOVERY +15% | `psuW.base×1.15`；`entranceMult×1.15` | ×1.15 |
| `cr-okoro` | `noDrops` | CATCH +5% | 覆写 `route/demandRate`（掉落不分流）；`instantAdd+0.05` | +0.05 |

内部常量：`p={room:1.5, clock:1.15, stall:.5, throttle:.5, psu:1.15, over:1}`；`G=["coreRoom","clockCap","memStall","halfThrottle","psuCap","noDrops"]`。
判定 `Mt(key)`：存在映射到该 key 的卡且玩家已拥有（`P` 关闭时一律 false）。

---

## 7. `src/cards-bonus.js`：网络/排行榜板加成

| 常量 | 值 | 含义 |
|---|---|---|
| `CAP.night` | 0.3 | 离线收益加成 30% |
| `CAP.nightMin` | 120 | 离线加成持续上限 120 分钟 |
| `CAP.build` | 0.3 | BUILD 产出 +30% |
| `CAP.stamp` | 1 | 节点盖章上限 1 |
| `w` | 1.5 | fleet 系数：`OCG.netFx.fleet = (1+fleet)*1.5 - 1` |
| `k` | 0.75 | buildFast：`prestige.board.params.k *= 0.75` |
| `N` | 2 | jobCash：任务 `cashSec × 2` |
| `P` | 1 | 板子加速总倍率 |

递减函数 `l(t,n)`（半饱和）：`t<=n/2 ? t : n/2 + n/2*(1 - exp((n/2 - t)/(n/2)))`。

依赖 `OC.cards` 契约（`addLine / roster / on / bon / tagged / perk`），缺失则整个模块不启用。

---

## 8. 场馆升级卡与单位（`src/venue/sim.js` + `src/ui/cards.js`）

### 8.1 升级轨清单

- 通用轨 `Ak`（15 条）：`checkSpeed, checkInstant, checkPay, walkSpeed, boardSpeed, doorPay, crowdBarrier, foodBuild, foodSpeed, foodCounters, foodPay, extraBuild, extraSpeed, extraBooths, extraPay`
- 演出轨 `Pk`（3 条）：`seatSpeed, seatInstant, seatPay`
- 合计 `Ck` = 18 条。

每条升级的 stat 形态二选一：
- 线性：`stat = min(max, base + add*(lv-1))`
- 指数：`stat = base * mult^(lv-1)`

### 8.2 `cardModel()` 返回的 4 种卡形态（`src/ui/cards.js`）

| kind | 含义 | 关键字段 |
|---|---|---|
| `lock` | 未解锁（瓶颈/付费解锁） | `cost, price:"LOCKED", early` |
| `goal` | 阶段目标卡 `moveUp` | `lv:"TO <tier>"`, `jobsLeft`, `prog` |
| `up` | 可购买升级轨 | `lv, now, next, cost, can, max, prog` |
| `unit` | 新增一个场馆单位 | `now:"OWNED n/maxUnits"`, `cost:unitCost()` |

UI 角标：`BOTTLENECK`（瓶颈）/ `NEW`（新）/ `WITHIN REACH`（即将达成目标）/ `<CHIP> HOT`（cooling 卡在散热告警时）。

### 8.3 单位（unit）体系

| 项 | 值 |
|---|---|
| 单位上限 | tier1/2 = `sS.max` = **4**；tier3 = 8；场馆主题 tier2/3/4/6 = 6/3/2/3 |
| 单位价格 | `base 200`，`growth ×4`（tier2 为 ×2.2），`venueMult` 按 tier：2→0.6, 4→3, 6→2.5, 7→1.5, 8→0.25, 9→3, 10→2.5, 11→2.5, 12→2 |
| 其它 | `cardCostMult 1.5`（买单位后升级卡涨价）、`nextShare 1/60`、`coreRoom 0`、`tierMoney 10` |
| 单位名 | tier1 HALL/halls、tier2 GPU/GPUs on board、tier3 SLED/sleds in rack、场馆 RINK/WHEEL/COASTER/STAGE |

### 8.4 等级上限 `venueMaxLv`（按 tier × 轨）

| tier | checkSpeed | checkInstant | checkPay | seatSpeed | seatPay | foodSpeed | foodPay | extraSpeed | extraPay |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 25 | 25 | 30 | 50 | 15 | 15 | 20 | 15 | 15 |
| 2 | 25 | 20 | 35 | 50 | 20 | 15 | 25 | 15 | 20 |
| 3 | 25 | 25 | 35 | 55 | 20 | 15 | 25 | 15 | 25 |
| 4 | 25 | 25 | 40 | 60 | 25 | 20 | 30 | 20 | 25 |
| 5 | 25 | 25 | 35 | 55 | 20 | 15 | 25 | 15 | 20 |
| 6–8 | 25 | 25 | 40 | 60 | 25 | 20 | 30 | 20 | 30 |
| 9 | 25 | 25 | 40 | 65 | 25 | 15 | 30 | 15 | 30 |
| 10 | 25 | 25 | 40 | 60 | 25 | 20 | 30 | 20 | 30 |
| 11 | 25 | 25 | 40 | 65 | 25 | 20 | 30 | 20 | 30 |
| 12 | 30 | 30 | 40 | 65 | 25 | 20 | 30 | 20 | 30 |

### 8.5 `src/expand.js` —— 场馆扩建（不是"扩卡"）

- 扩展项映射 `M`：`foodBuild→food`、`extraBuild→extra`、`foodCounters→stage`、`procBuild→proc`、`crewBuild→pax`。
- 建造顺序 `v()`：`["food","extra"]` 或 `["extra","food"]`。
- 建造时长 `ZOOM.venueExpandSec[tier]`（秒，两个阶段）：tier1 `[600,900]`、tier2 `[1200,1500]`、tier3 `[1800,2400]`、tier4 `[3000,3600]`、tier5 `[4500,5400]`、tier6 `[6300,7200]`、tier7 `[9000,10800]`、tier8 `[12600,14400]`、tier9 `[16200,18000]`、tier10 `[19800,21600]`、tier11 `[25200,28800]`、tier12 `[32400,36000]`；再乘 `venue_expand_mult`（默认 1，上限 10）。
- 价格取 `sim.buildCost(key)`。
- **跳过方式**：
  - 宝石：`max(1, ceil(max(0,剩余秒)/60) * skipGemsPerMin)`，默认 1 宝石/分钟；
  - 激励广告：`min(剩余秒, max(60, certificate_ad_cut_min=30*60), max(60, cut_max=30*60), max(60, cut_share*剩余秒))`，其中 `cut_share=0.25`；每建筑最多 4 次广告（`certificate_ad_per_build`）。

---

## 9. `screens/lab.js` 在卡牌体系中的位置

**结论：实验室 = 研发（R&D），与收藏卡完全解耦。**

- 全文 `crew`/`pack` 出现 0 次；其内部 "cards" 指的是**研发卡**（研究项目卡片），不是收藏卡。
- 研究配置在 `src/meta.js`：`research = { maxLevel:50, secCap:28800, priceCapSec:300, trainTimeMult:.5, slotGems:[0,30,150,400,1000], skipGemsPerMin:1, tabs:[general,ingress,compute,thermal], items:[...] }`。
- 研究项结构：`{id, name, stat, modifier, dir, perLevel, baseCost, costGrowth, baseSec, secGrowth}`。

| id | 名称 | 标签 | modifier | dir | perLevel | baseCost | costGrowth | baseSec | secGrowth |
|---|---|---|---|---|---|---|---|---|---|
| tokenPricing | LAUNCH RATES | INCOME | tokenValueMult | +1 | 0.02 | 5 | 1.43 | 75 | 1.4 |
| researchSpeed | RESEARCH SPEED | TIME | researchTimeMult | −1 | 0.01 | 10 | 1.48 | 120 | 1.4 |
| kernelFusion | MISSION CONTROL | ALL SPEED | computeMult | +1 | 0.015 | 7 | 1.45 | 90 | 1.4 |
| quantization | ASSEMBLY ROBOTS | BUILD & BELT | memoryMult | +1 | 0.02 | 7 | 1.45 | 90 | 1.4 |
| computeDisc | CARGO DISCOUNT | COST | costMultCompute | −1 | 0.005 | 8 | 1.48 | 120 | 1.4 |
| heatsink | LAUNCH CREWS | RAIL & LAUNCH | coolingMult | +1 | 0.02 | 5 | 1.45 | 75 | 1.4 |
| undervolt | SALVAGE TEAMS | RECOVERY | wattsMult | −1 | 0.03 | 7 | 1.45 | 90 | 1.4 |
| thermalDisc | TOWER DISCOUNT | COST | costMultThermal | −1 | 0.005 | 8 | 1.48 | 120 | 1.4 |

- 实验室槽位解锁成本（宝石）：`slotGems = [0, 30, 150, 400, 1000]`；研究等级上限 50，单项时长上限 28800 秒，单项价格上限 300 秒产出。
- 研发加速：`trainTimeMult = .5`（训练时间 ×0.5）。
- 研发**不发卡**，但与 prestige（NEW PROGRAM / 声誉）系统连通：`prestige.board.params.k *= 0.75`（cards-bonus 的 buildFast）。

---

## 10. 头像 / 皮肤付费（`config/avatars-premium.js` + `services/social.js`）

- 配置：`OC.CONFIG.premiumAvatars = { gemPrice: 50, list:[14] }`。
- 购买逻辑：`qe(e)` 把非 vip/event 归为 `gems`；`et(e) = max(1, floor(e.price || gemPrice || 50))`；vip 档凭 `iap.entitlements().vip` 免费拥有（购买返回 `reason:"vip"`），event 档限活动（`reason:"event"`），其余花宝石写入 `avatarsOwned`。
- 收藏卡也能当头像：`"card:" + cardId` 形式，且必须**已拥有**（`Ce()` 校验）。

| 档位 | 数量 | 价格 | 清单 |
|---|---|---|---|
| vip | 8 | 0（需 VIP 权益） | CEO CAT `av-vip-ceocat`、PIRATE、 `av-vip-pirate`、WIZARD、ALIEN、VIKING、BANANA、GAMER DUCK、GRANNY（色 `#f2c94c`） |
| gems | 6 | 50 宝石 | GAMER `#63d3dc`、BARISTA `#ff7a2e`、ASTRO `#5b9dff`、CHEF `#a98bff`、SKATER `#46e08a`、PUNK `#ff6fa8` |

---

## 11. Clan：仓库与徽章

### 11.1 `config/clan-vault.js`（`OC.VAULT`）

- 容量：`sizes.base = [2000,2250,2500,2500,2750,3000]`，每级 +4%，等级上限 26，向上取整到 50。
- 6 级奖励：standard×2 + 10 宝石 → standard×1 + 15 宝石 + ≥30 现金 → gold×1 + 20 宝石 + 20 credits → standard+gold + 30 宝石 → gold×1 + 40 宝石 + `crewJunior` 包 → gold×2 + epic×1 + 60 宝石 + 40 credits。
- 箱子掉率：
  - `standard`：common 75 / rare 25，现金 ≥10
  - `gold`：rare 62 / epic 30 / legendary 8，现金 ≥30
  - `epic`：epic 75 / legendary 25，现金 ≥60 + 20 宝石
- 卡片包兑换 `packs.crew`：common/rare → `crewJunior`，epic/legendary → `crewSenior`。
- 积分 `points`：arena 1、stress 3、war 50、donate 1、clash 1、clash_layer 1。
- 规则 `rules`：保留 3 张卡、换卡/新成员 24 小时（24×36e5 ms）、宽限 +1。
- Bot：`perMemberDay 185`，系数 [0.6, 1.2]，爆发窗口 [35,100] 秒，爆发档 [12,18,25,30,45,50,60,100]，追平 7 天。
- 起始：`index [2,6]`，每级 ×1.7，补洞 [10,30] 小时。
- **商店（credits）**：`crew_junior` = `crewJunior`×1 = **60**；`crew_senior` = `crewSenior`×1 = **150**。
- 已下架（退款映射）：`model_open` = crewJunior×1 = 60；`model_frontier` = crewSenior×1 = 150。

### 11.2 `config/clan-emblems.js`

`OC.CONFIG.clanEmblems.list[]`，元素为 `{id, name, premium, d(SVG path)}`；免费（前 10 个 `premium:0`）：BOLT、SHIELD、STAR、HEX、CHIP、CROWN、DIAMOND、RING、CUBE、WAVE，其余为付费徽章（`premium>0`，走 credits/商店流程）。

---

## 12. 收藏卡全清单（56 张）

> 完整字段见 `data-cards-catalog.csv`（列：id,name,rarity,cost,base,unlock,sys,role,stat,tags,level_max,copies_to_lv2,copies_to_lv10,crew_pct_lv1/5/10,tag_pct_lv1,disc_pct_lv1/10,coll_pct_lv1/10,bp_lv1/10,lean,rig_mult,arena_mult,perk,perk_label,gem_dup,clients_matched）。

**统计**：稀有度 common 24 / rare 14 / epic 12 / legendary 6；岗位 cores 10、cooling 10、clock 9、memory 9、power 9、uplink 9；倾向 rig 20 / arena 20 / even 16；标签出现次数 VETERAN 13、NIGHT 13、ROOKIE 12、ELITE 12、COMMS 12、GROUND 12、TEST 10、GLOBAL 10、CLASSIFIED 8、HEAVY 8、DEEP 8。

| 岗位 | 稀有度分布（common/rare/epic/legendary） | 传奇卡（带 perk） |
|---|---|---|
| cores | 4 / 3 / 2 / 1 | `cr-volkova` NADIA VOLKOVA（coreRoom · BAY +2） |
| clock | 4 / 2 / 2 / 1 | `cr-zielinska` OLA ZIELIŃSKA（clockCap · PAYS +10%） |
| memory | 4 / 2 / 2 / 1 | `cr-achebe` OBI ACHEBE（memStall · BUILD +20%） |
| cooling | 4 / 3 / 2 / 1 | `cr-takahashi` REI TAKAHASHI（halfThrottle · LAUNCH +20%） |
| power | 4 / 2 / 2 / 1 | `cr-kowalczyk` ANNA KOWALCZYK（psuCap · RECOVERY +15%） |
| uplink | 4 / 2 / 2 / 1 | `cr-okoro` EMEKA OKORO（noDrops · CATCH +5%） |

### 12.1 完整 56 张（id / 名称 / 稀有度 / 岗位 / 标签 / 倾向 / crew%lv1 / bp / perk）


**cores** — FLIGHT DIRECTOR（ALL SPEED）：Flight directors speed up every timer on the site.

| id | name | rarity | tags | lean | crew% lv1 | crew% lv10 | disc% lv1 | bp lv10 | perk |
|---|---|---|---|---|---|---|---|---|---|
| cr-iyer | ASHA MENON | common | VETERAN|NIGHT | arena | 0.04 | 0.112 | 0.0 | 0 |  |
| cr-nguyen | MAI TRAN | common | HEAVY|GLOBAL | even | 0.05 | 0.14 | 0.0 | 0 |  |
| cr-petersen | OTTO BRANDT | common | VETERAN|GROUND | even | 0.05 | 0.14 | 0.0 | 0 |  |
| cr-okafor | VERA NOVAK | common | VETERAN|ELITE | rig | 0.06 | 0.168 | 0.0 | 0 |  |
| cr-lindqvist | INGRID HOLM | rare | NIGHT|GLOBAL | rig | 0.12 | 0.6504 | 0.0 | 3 |  |
| cr-tanaka | KEN ODA | rare | TEST|CLASSIFIED | even | 0.1 | 0.542 | 0.0 | 3 |  |
| cr-abara | ZED ABARA | rare | HEAVY|DEEP | arena | 0.08 | 0.4336 | 0.0 | 3 |  |
| cr-morales | DIEGO RUIZ | epic | DEEP|GROUND | arena | 0.096 | 0.48 | 0.04 | 4 |  |
| cr-nowak | PIOTR LASKA | epic | HEAVY|COMMS | rig | 0.144 | 0.72 | 0.04 | 4 |  |
| cr-volkova | NADIA VOLK | legendary | NIGHT|VETERAN|ROOKIE | rig | 0.216 | 1.08 | 0.08 | 5 | BAY +2 |

**clock** — BROKER（PAYOUTS）：Every payout is a little bigger.

| id | name | rarity | tags | lean | crew% lv1 | crew% lv10 | disc% lv1 | bp lv10 | perk |
|---|---|---|---|---|---|---|---|---|---|
| cr-mensah | KOFI MENSAH | common | TEST|ROOKIE | even | 0.05 | 0.14 | 0.0 | 0 |  |
| cr-rossi | LUCA ROSSI | common | ELITE|ROOKIE | even | 0.05 | 0.14 | 0.0 | 0 |  |
| cr-carter | MILES CARTER | common | COMMS|ELITE | arena | 0.04 | 0.112 | 0.0 | 0 |  |
| cr-sato | YUKI SATO | common | ELITE|GLOBAL | rig | 0.06 | 0.168 | 0.0 | 0 |  |
| cr-halvorsen | ERIK HALVOR | rare | VETERAN|CLASSIFIED | arena | 0.08 | 0.4336 | 0.0 | 3 |  |
| cr-kapoor | PRIYA KAPOOR | rare | COMMS|NIGHT | rig | 0.12 | 0.6504 | 0.0 | 3 |  |
| cr-dubois | CLAIRE DUBOIS | epic | COMMS|HEAVY | arena | 0.096 | 0.48 | 0.04 | 4 |  |
| cr-liu | WEI LIU | epic | ELITE|DEEP | rig | 0.144 | 0.72 | 0.04 | 4 |  |
| cr-zielinska | OLA ZIELINSKA | legendary | ROOKIE|GROUND|TEST | arena | 0.144 | 0.72 | 0.08 | 5 | PAYS +10% |

**memory** — ENGINEER（BUILD SPEED）：Engineers build rockets faster.

| id | name | rarity | tags | lean | crew% lv1 | crew% lv10 | disc% lv1 | bp lv10 | perk |
|---|---|---|---|---|---|---|---|---|---|
| cr-silva | ANA SILVA | common | VETERAN|GLOBAL | even | 0.05 | 0.14 | 0.0 | 0 |  |
| cr-zhang | LI ZHANG | common | ELITE|NIGHT | arena | 0.04 | 0.112 | 0.0 | 0 |  |
| cr-obrien | LIAM OBRIEN | common | ROOKIE|GROUND | even | 0.05 | 0.14 | 0.0 | 0 |  |
| cr-hassan | SAMI HASSAN | common | NIGHT|HEAVY | rig | 0.06 | 0.168 | 0.0 | 0 |  |
| cr-mbaye | AMADOU MBAYE | rare | TEST|COMMS | rig | 0.12 | 0.6504 | 0.0 | 3 |  |
| cr-fischer | LENA FISCHER | rare | ROOKIE|CLASSIFIED | arena | 0.08 | 0.4336 | 0.0 | 3 |  |
| cr-kovac | IVA KOVAC | epic | GROUND|DEEP | arena | 0.096 | 0.48 | 0.04 | 4 |  |
| cr-park | JUN PARK | epic | GLOBAL|CLASSIFIED | rig | 0.144 | 0.72 | 0.04 | 4 |  |
| cr-achebe | OBI ACHEBE | legendary | ELITE|VETERAN|COMMS | even | 0.18 | 0.9 | 0.08 | 5 | BUILD +20% |

**cooling** — LAUNCH TECH（COUNTDOWN）：Launch techs run the countdown faster.

| id | name | rarity | tags | lean | crew% lv1 | crew% lv10 | disc% lv1 | bp lv10 | perk |
|---|---|---|---|---|---|---|---|---|---|
| cr-roux | ELISE ROUX | common | ROOKIE|NIGHT | even | 0.05 | 0.14 | 0.0 | 0 |  |
| cr-jensen | NILS JENSEN | common | VETERAN|COMMS | rig | 0.06 | 0.168 | 0.0 | 0 |  |
| cr-alsayed | RAMI ALSAYED | common | GROUND|TEST | even | 0.05 | 0.14 | 0.0 | 0 |  |
| cr-ogundipe | TAYO OGUNDIPE | common | ELITE|GROUND | arena | 0.04 | 0.112 | 0.0 | 0 |  |
| cr-yamada | HANA YAMADA | rare | DEEP|NIGHT | even | 0.1 | 0.542 | 0.0 | 3 |  |
| cr-moreno | SOFIA MORENO | rare | CLASSIFIED|HEAVY | arena | 0.08 | 0.4336 | 0.0 | 3 |  |
| cr-naidoo | THABO NAIDOO | rare | GLOBAL|NIGHT | rig | 0.12 | 0.6504 | 0.0 | 3 |  |
| cr-eriksson | FREJA ERIKS | epic | COMMS|TEST | arena | 0.096 | 0.48 | 0.04 | 4 |  |
| cr-wojcik | MAREK WOJCIK | epic | DEEP|CLASSIFIED | rig | 0.144 | 0.72 | 0.04 | 4 |  |
| cr-takahashi | REI TAKAHASHI | legendary | NIGHT|GLOBAL|VETERAN | even | 0.18 | 0.9 | 0.08 | 5 | LAUNCH +20% |

**power** — RECOVERY DIVER（RECOVERY）：Divers get more out of every booster caught.

| id | name | rarity | tags | lean | crew% lv1 | crew% lv10 | disc% lv1 | bp lv10 | perk |
|---|---|---|---|---|---|---|---|---|---|
| cr-berg | ASTRID BERG | common | GROUND|CLASSIFIED | arena | 0.04 | 0.112 | 0.0 | 0 |  |
| cr-muller | JONAS MULLER | common | ELITE|ROOKIE | rig | 0.06 | 0.168 | 0.0 | 0 |  |
| cr-garcia | MARCO GARCIA | common | GROUND|ROOKIE | even | 0.05 | 0.14 | 0.0 | 0 |  |
| cr-adeyemi | SADE ADEYEMI | common | GROUND|COMMS | even | 0.05 | 0.14 | 0.0 | 0 |  |
| cr-petrov | IGOR PETROV | rare | GLOBAL|NIGHT | arena | 0.08 | 0.4336 | 0.0 | 3 |  |
| cr-chatterjee | RAVI CHATTERJEE | rare | VETERAN|COMMS | rig | 0.12 | 0.6504 | 0.0 | 3 |  |
| cr-falana | BISI FALANA | epic | HEAVY|TEST | arena | 0.096 | 0.48 | 0.04 | 4 |  |
| cr-nakamura | SHO NAKAMURA | epic | ELITE|DEEP | rig | 0.144 | 0.72 | 0.04 | 4 |  |
| cr-kowalczyk | ANNA KOWAL | legendary | ROOKIE|VETERAN|TEST | rig | 0.216 | 1.08 | 0.08 | 5 | RECOVERY +15% |

**uplink** — CARGO HANDLER（CARGO）：Handlers make cargo faster.

| id | name | rarity | tags | lean | crew% lv1 | crew% lv10 | disc% lv1 | bp lv10 | perk |
|---|---|---|---|---|---|---|---|---|---|
| cr-holm | DAG HOLM | common | ROOKIE|GROUND | even | 0.05 | 0.14 | 0.0 | 0 |  |
| cr-osei | KWAME OSEI | common | CLASSIFIED|TEST | even | 0.05 | 0.14 | 0.0 | 0 |  |
| cr-kim | MINJI KIM | common | COMMS|TEST | rig | 0.06 | 0.168 | 0.0 | 0 |  |
| cr-rao | NEHA RAO | common | HEAVY|COMMS | arena | 0.04 | 0.112 | 0.0 | 0 |  |
| cr-ndiaye | AWA NDIAYE | rare | VETERAN|DEEP | arena | 0.08 | 0.4336 | 0.0 | 3 |  |
| cr-cohen | NOA COHEN | rare | GLOBAL|ROOKIE | rig | 0.12 | 0.6504 | 0.0 | 3 |  |
| cr-marquez | LUZ MARQUEZ | epic | ELITE|NIGHT | arena | 0.096 | 0.48 | 0.04 | 4 |  |
| cr-isaksen | SVEN ISAKSEN | epic | NIGHT|VETERAN | rig | 0.144 | 0.72 | 0.04 | 4 |  |
| cr-okoro | EMEKA OKORO | legendary | ELITE|GROUND|GLOBAL | arena | 0.144 | 0.72 | 0.08 | 5 | CATCH +5% |

---

## 13. 公式汇总（可直接实现）

```js
// 稀有度索引 r ∈ {0:common,1:rare,2:epic,3:legendary}
We(r, lv)  = F[r].bp ? (lv>=10 ? 2 : lv>=5 ? 1.5 : 1) : 1          // 等级倍率
qe(card)   = Ve[lean(card)].rig                                  // 1.2 / 1 / 0.8
re(card,lv)= (k[r].crew[0] + k[r].crew[1]*(lv-1)) * We(r,lv) * qe(card)   // 岗位产出%
he(card,lv)= k[r].disc[0]>0 ? k[r].disc[0] + k[r].disc[1]*(lv-1) : 0   // 升级折扣%
me(card,lv)= (k[r].tag[0]  + k[r].tag[1] *(lv-1)) * We(r,lv) * qe(card)   // 客户匹配收益%（当前 Rt=false 停用）
oe(card,lv)= F[r].lv>0 ? F[r].lv + #{5,10} 中 <= lv 的个数 : 0          // 岗位加成等级 bp
It(card,lv)= k[r].coll * (1 + 2*(lv-1)/9)                               // 收藏度%
Le(card)   = (同岗位其它已拥有的 dept>0 卡数) * 0.02                    // TEAM 部门加成
z(card)    = re(card,lv) + Le(card)                                    // 实际上位的产出%

l(sys)     = 1 + z(sys) + (twist ? 0 : 0.05 * oe(sys,lv))               // 场馆全局倍率
coll 合计  = Σ_{已拥有卡} It(card, lv)
pricePerToken *= (1 + pay) * (1 + coll)
pay = Σ ce(card, client)   // 当前恒为 0（Rt=false）

芯片 FM     = ( ∏_{6 座} (1 + z(card)) * (1 + 0.05*bp) ) ^ (1/6)
```

---

## 14. 关键发现与风险

1. **`Rt = !1` 关闭了客户标签匹配整条链**：`pe`（49 客户需求标签）、`se/ce/Ce` 的 tag 分支、`tagged` 列表全部成为死代码；`pay`/`job` 收益恒 0。若要复活，只需把 `Rt` 置 true。
2. **三张表共用一个 `P` 开关**：`?oc_cardbonus=off` 会把 `F[]` 全字段清零（bp/dept/night/build/stamp），同时 `qe` 恒 1、`Et` 变 0、perks 全失效 —— 即"整卡加成"是一个可一键关闭的实验特性。
3. **`re/me` 已经把 lean 倍率乘进去**，但 `arena` 倍率（`je`）只在 UI/竞技场侧使用；arena 倾向卡在"卡牌产出"上被惩罚（×0.8），换取 arena ×1.75。
4. **common 卡几乎没有价值**：无 TEAM 加成（dept=0）、无 bp、无折扣、等级倍率恒 1，crew% 上限仅 0.14（even）；同岗位 rare 卡 lv1 即 0.10 且 lv10 可达 0.542。
5. **数值上限**：单卡 crew% 最高 0.9（legendary lv10 × rig 1.2 = 1.08）；coll 满配 56 张全满 ≈ 56×0.006 ~ 0.336 起（按稀有度混合实际更高）。
6. **收藏卡的"成本"只有两种**：抽包（30/60 宝石）或 clan credits（60/150）；重复卡还能退 1/2/5/10 宝石，所以抽到 common 不算亏（保底 rare 10 包内必出）。
7. **`src/ui/cards.js` 是场馆升级卡 UI，不是收藏卡 UI**；收藏卡 UI 在 `screens/cards.js`。两个"cards"同名文件容易误读。
8. **lab.js 不产出卡**，研发树只影响全局 modifier；它与 prestige（NEW PROGRAM）系统联动，而非与收藏卡联动。

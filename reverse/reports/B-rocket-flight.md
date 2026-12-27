# B. 火箭发射 / 飞行模拟 / 太空图鉴技术说明

> 范围：`src/rocket/{config,sim,flight,systems,height,starmap,tech,altcam,altmap,globe}.js`、`src/stars.js`、`src/scene/launch.js`、`src/tutorial.js`、`src/train-cine.js`。  
> 结论先行：这是一套与主 venue 客流模拟并行的 **site-factory 火箭工业子游戏**：在行星地图上买地、建厂、升级产线 → 自动造火箭/装货/发射并形成站点收入 → 用研发提高火箭性能、用主动飞行小游戏刷高度 → 高度里程碑永久加主收入并给宝石，进而解锁行星、发射场和新火箭。主动飞行本身不发钱，结算的是高度记录与里程碑；钱来自站点自动经济。

## 1. 模块职责、运行时对象

| 文件 | 角色 | 关键导出/钩子 |
|---|---|---|
| `src/rocket/config.js` | 火箭模式的总配置：改写全局 `aS.economy/demand/milestone/venue.sites`，定义 22 个升级、6 个功能 tab、主题、门控、全部火箭经济规则 | 写 `aS.*`、`ZOOM.themes/tabs/siteKit/venuePrice/...`、`cO.*`、`OCG.*` |
| `src/rocket/systems.js` | 追加 Sol 外太阳系里程碑、Proxima/Alpha 三组行星主题、9 个外星发射场和后续火箭表 | `cO.milestones/sys`、`ZOOM.themes/systems/boardGates/planetBuilds` |
| `src/rocket/sim.js` | 单站点生产流水线模拟、成本/产量、施工、离线结算、存档扩展 | `el.sim`、建筑 `stage`、`rate`、`tick` 等 |
| `src/rocket/tech.js` | 火箭研究所：21 枚火箭 × 4 部件的 84 个研究项、等级、成本/时间/倍率、预览 | `OC.rocketTech`、`OC.META.research`、`scr.lab` |
| `src/rocket/height.js` | 高度记录、里程碑奖励领取、收入倍率、宝石、行星/火箭解锁、串行化 | `OCG.alt`、`OC.alt`、本地 + 服务端记录 |
| `src/rocket/flight.js` | 手操发射小游戏：热、燃料、节流、分离、结算、自动演示 AI/幽灵轨迹 | `OCG.flight`、`OC.flight`、`OCG.flightEvent` |
| `src/rocket/globe.js` | 2D Canvas 行星地图、发射场 pin、建造/安装/进入场地卡片、与星图/里程碑互跳 | `OCG.globe` |
| `src/rocket/altmap.js` | 对数高度轨道的“里程碑图鉴”，显示要求、奖励、FLY TO CLAIM / ROCKET TECH | `OCG.altMap` |
| `src/rocket/altcam.js` | 自动飞行时的远程遥测小画中画（7.5 s 演示），不是额外收益系统 | `OCG.altCam` |
| `src/rocket/starmap.js` | 恒星系统航行图（不是星座图）：Sol/Proxima/Alpha 的航行门控与 48 h 殖民船计时 | `OCG.starMap`、`OCG.star`、`el.meta.star` |
| `src/stars.js` | **同名但不是星空数据**：场馆 3 星评级、目标阈值、宝石/卡包奖励 | `OCG.stars`、`OC.stars`、`ZOOM.venueStars`（基础配置在 `src/config.js`） |
| `src/scene/launch.js` | 97 KB 的发射场/火箭装配/回收/人群车辆 2D 渲染与交互层，不定义核心数值 | 视觉与动画 |
| `src/tutorial.js` | 通用首次 4 步 factory 引导 + 全游戏 coachmark 提示（含地图点 pin/OPEN） | `OC.tutorial` |
| `src/train-cine.js` | 奖励结算小动画；全仓库仅自己引用，不参与火箭链路 | `OC.trainCine` |

`src/rocket/no-contracts.js` 为 333 B；火箭配置直接把 `ZOOM.contractsOff=true`、`ZOOM.navUnlockJobs={lab:0,shop:0,clients:0,cards:0,map:0}`。

---

## 2. 火箭模式与主经济的换算

`src/rocket/config.js` 开头覆盖主配置：

```js
aS.economy.pricePerToken = 1;
aS.economy.startCash = 2;
aS.demand.waveAmp = 0;
aS.milestone = { every: 10, mult: 1 };
ZOOM.moneyX = 1000;
```

| 项目 | 规则 |
|---|---|
| 现金钱包 | 与主 `cash` 同一 UI 钱包；火箭站点收入显示 `formatMoney(rate*60) + "/min"`。起始现金仅 **2**，首站 TEST SITE 免费。 |
| Token 定价 | `pricePerToken=1`（火箭模式将通用 token 结算系数改为 1）。 |
| 需求波动 | `demand.waveAmp=0`，取消需求正弦波；火箭站点改用工业流水线模拟。 |
| 全局里程碑 | `every=10, mult=1`，取消通用每 10 级放大。 |
| 显示单位 | `moneyX=1000`；金额格式化函数 `lF` 处理 K/M/B 等量级。 |
| 宝石 | 直接读 `OC.api.state().gems` / `el.meta.gems`；建造跳过、星图跳跃、高度里程碑奖励共用。 |
| 主收入乘数 | 每个已领取高度里程碑的 `inc` 累加：`finalIncome = baseIncome × (1 + Σ inc)`。`height.js` 包装存档 `Nu` 让收入乘以 `1+Σinc`。 |
| 站点收入 | `sim.js` 依据装载货物/回收助推器/乘客票价/精炼差值给 `rate`，地图卡片以 `/min` 展示；不直接增加 token 持仓。 |
| 主动飞行加钱？ | **不直接加 cash/token**。`flight` 结算只提交高度记录并触发 `alt.submit(km)`；之后奖励是收入乘数、宝石、解锁，详见 §7。 |

全部三系统里程碑若全领：**104 个、+550% 收入、6,997 宝石**（Sol 45 个/+240%/1,925；Proxima 30 个/+160%/2,617；Alpha 29 个/+150%/2,455）。

---

## 3. 站点系统、部件与升级

### 3.1 六个功能系统（`ZOOM.tabs`）

| tab id | 名称 | 系统/产物 | 对应升级 |
|---|---|---|---|
| `gate` | FACTORY | 上级/助推器制造与输送；首场地即“工厂造火箭” | `foodCounters` STAGE SHOP、`checkInstant` BUILD SPEED、`doorPay` STAGE BUILD、`boardSpeed` RAIL SPEED |
| `extra` | TOWER | 发射塔：装货、倒计时、堆叠、发射估值 | `crowdBarrier` STACK SPEED、`extraSpeed` LAUNCH TIME、`extraPay` LAUNCH VALUE、`seatSpeed` LOAD SPEED、`extraBuild` CARGO |
| `attraction` | CARGO | 货物产线（原矿/原料/样本/组件），每装一箱结算 | `extraBuild` CARGO、`checkSpeed` CARGO PRODUCTION、`walkSpeed` BELT SPEED、`checkPay` CARGO VALUE |
| `pax` | TERMINAL（部分场地 DOME/HABITAT/BUNKHOUSE/LAB DOME） | 乘客/殖民者/矿工/研究员检票、登船、票价；crewOnly | `crewBuild` TERMINAL、`crewSpeed` CHECK-IN SPEED、`crewBoard` BOARDING SPEED、`crewPay` TICKET PRICE |
| `proc` | PLANT（场地可改名 REFINERY/PACKER/KITCHEN 等） | 把原料加工成高值成品，`rawCap`、`procOut`；procOnly | `procBuild` PLANT、`procSpeed` PROCESSING、`procPay` VALUE MULTIPLIER |
| `food` | LANDING PAD | 海上回收助推器：成功率、回收价值、pad 数量 | `foodBuild` LANDING PAD、`foodSpeed` SUCCESS RATE、`foodPay` RECOVERY VALUE |

### 3.2 升级全表（baseCost / costGrowth / 初始值 / 每级倍率 / 满级）

升级下一级成本：`round(baseCost × costGrowth^lv × (early[lv] ?? 1))`（`lv`=当前等级，从 0 起）。  
`early` 数组 `eO=[0.25,0.25,0.30,0.35,0.40,0.50,0.60,0.70,0.80,0.90]`，只作用于标有“早期折价”的行。  
数值：`stat.base` 线性/倒数/乘法；`stat.add` 线性；`stat.mult` 为每级乘数。带 `max:1` 的 stat 是成功率，不可超过 100%。

| key | 显示名 | tab | baseCost | costGrowth | 初始/成长 | 早期折价 | top |
|---|---|---|---:|---:|---|---|---:|
| checkInstant | BUILD SPEED（部分场地 BOOSTER/POD BUILD） | gate | 6.5 | 1.29 | base 15，mult 0.93（建造秒数） | ✓ | 40 |
| boardSpeed | RAIL SPEED / STACK RAIL SPEED | gate | 6 | 1.35 | 8/3≈2.6667，mult 1.12 | – | 25 |
| checkSpeed | CARGO PRODUCTION（按场地可改名） | attraction | 3 | 1.28 | 3，mult 0.9 | ✓ | 40 |
| walkSpeed | BELT SPEED | attraction | 5 | 1.28 | 1，mult 1.1 | ✓ | 35 |
| checkPay | CARGO VALUE | attraction | 5 | 1.27 | 1，mult 1.1 | ✓ | 80 |
| seatSpeed | LOAD SPEED | extra | 6 | 1.31 | 0.6，mult 0.9 | ✓ | 30 |
| extraSpeed | LAUNCH TIME | extra | 10 | 1.35 | 3.75，mult 0.9 | – | 20 |
| extraPay | LAUNCH VALUE | extra | 8 | 1.27 | 2，mult 1.1 | ✓ | 80 |
| extraBuild | CARGO | attraction | 10 | 1 | add 1，max 1 | – | 2 |
| foodCounters | STAGE SHOP | gate | 3 | 1 | add 1，max 1 | – | 2 |
| doorPay | STAGE BUILD | gate | 8 | 1.32 | 24，mult 0.92 | ✓ | 40 |
| crowdBarrier | STACK SPEED | extra | 8 | 1.33 | 4，mult 0.9 | ✓ | 25 |
| foodBuild | LANDING PAD | food | 210 | 1 | add 1，max 1 | – | 2 |
| foodSpeed | SUCCESS RATE | food | 90 | 2.1 | base .75，+0.05/级，max 1 | – | 6 |
| foodPay | RECOVERY VALUE | food | 30 | 1.27 | 4，mult 1.1 | ✓ | 80 |
| crewSpeed | CHECK-IN SPEED | pax | 6 | 1.29 | 5，mult 0.92 | ✓ | 40 |
| crewBoard | BOARDING SPEED | pax | 7 | 1.32 | 1.2，mult 0.9 | ✓ | 25 |
| procBuild | PLANT | proc | 40 | 1 | add 1，max 1 | – | 2 |
| procSpeed | PROCESSING | proc | 5 | 1.28 | 3.6，mult 0.9 | ✓ | 40 |
| procPay | VALUE MULTIPLIER | proc | 6 | 1.3 | 2，mult 1.05 | ✓ | 25 |
| crewPay | TICKET PRICE | pax | 6 | 1.27 | 1，mult 1.1 | ✓ | 80 |
| crewBuild | TERMINAL | pax | 40 | 1 | add 1，max 1 | – | 2 |

隐藏项 `seatInstant/seatPay/extraBooths` 标了 `off:true`，不走普通火箭升级。另有 `sS.max=1, sS.price={base:2000,growth:4}, sS.cardCostMult=1.3`。  
`foodSpeed` 满级为 75%+6×5%=105% 封顶 100%；`checkPay` 满级 1.1^80≈2045 倍初始货值；`crewPay` 满级 1.1^80；`procPay` 满级 1.05^25≈3.386 倍；`extraSpeed` 满级 3.75×.9^20≈0.455 s 级倒计时（配置值，UI 以实际帧为准）。

### 3.3 生产线流水线（`sim.js`）

- 每个场地 `aS.venue.sites[id]` 覆写决定启用哪些阶段：`extra`（装货/塔）、`food`（回收 pad）、`stage/foodCounters`（上级）、`proc`（精炼/包装）、`crew`（pax：`seats`、`walkLen`、`walkV`、`crewGap`、`crewCap`、`buildOrder`）。
- 初始地球：`buildOrder=["extra","food"]`；建造 CARGO 后开装货线，建 LANDING PAD 后开回收；第三项是上级/精炼/乘客等，按站点表。
- 循环：货物在产线生成 → 传送带按 `walkSpeed`/长度移动 → 到塔后装入火箭（`seatSpeed` 决定装载节拍）→ 倒计时 `extraSpeed` → 发射并结算 `extraPay` 的每发估值+各箱货值/票价 → 第一级（或可回收 booster）返回海上由 pad 捕获；`catches` 为每发可捕获数，`foodSpeed` 判定成功 → `foodPay` 给的回收价值。未捕获/失败则该枚回收收益为 0。
- 精炼场地：`procOut=2` 表示一单位原料产 2 箱成品，`procPayK=0.75` 是价值缩放；`rawCap=5` 是原料缓冲上限。例：PROXIMA D LAVA PIT 一车矿石→SMELTER MILL 两锭；PROXIMA C ICE DRILL→CRYO PLANT 制 FUEL CELL；MARS 的 ICE/CO2→EXTRACTOR→FUEL PLANT 制 METHANE。
- 乘客线：`seats=4`、`walkLen=8`、`walkV=1.4`、`crewGap=0.33`、`crewCap=24`，每乘客按 `crewPay` 支付；部分站点 `arrivals:true/noCargo:true` 变为来自 SOL 的殖民船到达再转乘。
- 施工：`checkInstant` 给出建造秒数；`extraBuild/foodBuild/procBuild/crewBuild/foodCounters` 是 `top:2`、`add:1/max:1` 的设施槽升级，用来解锁额外设施，而不是指数乘数升级。建站/扩产需要真实等待或宝石/广告。
- 离线：火箭站点按最后时间戳补算产能/收入；退出不影响已记录产量；`noZone` 场地不做区带限制。

### 3.4 全部 30 个发射场：行星、名称、价格、建时

价格来自 `ZOOM.venuePrice`（`rocket/config.js` 先覆盖 1–12，`systems.js` 覆盖 13–30）；时间来自 `ZOOM.venueBuildSec` 与 `planetBuilds()`。站点 1 为开局站点、无购买价。

| id | 行星/系统 | 发射场 RIG | 价格（火箭币） | 建造时间 |
|---:|---|---|---:|---:|
| 1 | EARTH / sol | TEST SITE | 0（开局） | 0 |
| 2 | EARTH | COASTAL PAD | 6e7 | 3,600 s = 1 h |
| 3 | EARTH | TWIN TOWERS | 1e10 | 14,400 s = 4 h |
| 4 | EARTH | ORBIT DEPOT | 1e12 | 43,200 s = 12 h |
| 5 | MOON / sol | COLONY PORT | 3e13 | 14,400 s = 4 h |
| 6 | MOON | LUNAR PAD | 1e15 | 43,200 s = 12 h |
| 7 | MOON | ICE MINE | 1e17 | 86,400 s = 24 h |
| 8 | MOON | RAIL LAUNCHER | 3e18 | 129,600 s = 36 h |
| 9 | MARS / sol | LANDING FIELD | 1e20 | 86,400 s = 24 h |
| 10 | MARS | FUEL PLANT | 3e21 | 129,600 s = 36 h |
| 11 | MARS | HABITAT RING | 1e23 | 172,800 s = 48 h |
| 12 | MARS | RETURN PAD | 3e24 | 216,000 s = 60 h |
| 13 | PROXIMA B / proxima | FIRST LANDING | 1e26 | 0 |
| 14 | PROXIMA B | ALGAE FARM | 3e27 | 140,400 s = 39 h |
| 15 | PROXIMA B | TWILIGHT PAD | 1e29 | 175,800 s = 48 h 50 m |
| 16 | PROXIMA D / proxima | SUN FORGE | 3e30 | 129,600 s = 36 h |
| 17 | PROXIMA D | MAGMA RAIL | 1e32 | 175,200 s = 48 h 40 m |
| 18 | PROXIMA D | MINERS DEPOT | 3e33 | 219,000 s = 60 h 50 m |
| 19 | PROXIMA C / proxima | ICE HARBOR | 1e35 | 172,800 s = 48 h |
| 20 | PROXIMA C | CRYO PLANT | 3e36 | 219,000 s = 60 h 50 m |
| 21 | PROXIMA C | STARPORT | 1e38 | 273,600 s = 76 h |
| 22 | RIGIL B / alpha | SEA PORT | 3e39 | 0 |
| 23 | RIGIL B | KELP FARM | 1e41 | 140,400 s = 39 h |
| 24 | RIGIL B | FLOAT YARD | 3e42 | 175,800 s = 48 h 50 m |
| 25 | CHIRON / alpha | RING MINE | 1e44 | 129,600 s = 36 h |
| 26 | CHIRON | HULL WORKS | 3e45 | 175,200 s = 48 h 40 m |
| 27 | CHIRON | CREW RING | 1e47 | 219,000 s = 60 h 50 m |
| 28 | TOLIMAN B / alpha | GLASS QUARRY | 3e48 | 172,800 s = 48 h |
| 29 | TOLIMAN B | LENS WORKS | 1e50 | 219,000 s = 60 h 50 m |
| 30 | TOLIMAN B | FAR GATE | 3e51 | 273,600 s = 76 h |

动态时间公式：每颗外星行星一组 3 个场地，首场地硬编码为 0 或 36 h/48 h；后两个按 `A=[1,1.25,1.5]`，`sum=3.75`，`sec=round(S×86400×A[p]/3.75/600)×600`。`planetDays=[6.1,7.6,9.5]` 分别对应每系统第 1/2/3 颗行星。上面 39 h、48 h 50 m、60 h 50 m、76 h 均由该公式得出。

外星场地按 `systems.js` 的 `t.cargo/t.proc/siteKit` 定义各自的原料、成品与标签，均复用同一套流水线。已见的具体例子：PROXIMA B 的 ALGAE FARM 用 `maxUnits:2` 生物反应器把 algae 炼成 biofuel，TWILIGHT PAD 生产 seed pod；PROXIMA D 的 SUN FORGE 生产太阳能电池并由 PACKER 每 4 格压成一箱 panel crate，MAGMA RAIL/LAVA PIT 把矿石或熔渣加工成 ingot；PROXIMA C 有 ICE HARBOR、CRYO PLANT 的 fuel cell 线、STARPORT 的 probe；ALPHA 的 RIGIL B/CHIRON/TOLIMAN B 则分别以 SEA PORT/KELP FARM/FLOAT YARD、RING MINE/HULL WORKS/CREW RING、GLASS QUARRY/LENS WORKS/FAR GATE 命名并配置对应产线。

#### 建造/扩建时间原表（`ZOOM.venueExpandSec`）

- EARTH：`[120,600]`（site1）、`[120,600]`（2）、`[120,1800]`（3）、`[120,1200,3600]`（4）；覆盖后 5 `[1200,1800]`、6 `[120,1800]`、7 `[120,1200,3600]`、8 `[120,1200]`、9 `[120,3600]`、10 `[120,1800,3600]`、11 `[120,1800,3600]`、12 `[120]`。
- PROXIMA：13 `[1800,3600]`、14 `[300,2400,5400]`、15 `[300,5400]`、16 `[3600]`、17 `[300,2400]`、18 `[300,2400,5400]`、19 `[300,5400]`、20 `[300,3600,5400]`、21 `[600]`。
- ALPHA：22 `[1800,3600]`、23 `[300,2400,5400]`、24 `[3600]`、25 `[3600]`、26 `[3600]`、27 `[300,2400,5400]`、28 `[5400]`、29 `[5400]`、30 `[600]`。

---

## 4. 星球、发射场解锁与星图航行

### 4.1 行星地图（`globe.js`）

`globe.js` 是 `OCG.globe`：Canvas2D 画自转/拖拽的行星（不是 three.js），overlay `#globe`，引脚按经纬度贴到球面。每颗行星的入口 pin 由场地证书 `OCG.netApi.cert(t)` 与 `OCG.chipsApi.info(t)` 驱动四态：

1. `n.on`：当前在此发射，显示 “Launching here now”。
2. `owned`：显示 “Earning while you are away”，`formatMoney(rate*60)/min`，按钮 **LAUNCH FROM HERE** → `enter(t)`。
3. 施工证书 `running`：显示剩余时间、**BUILDING**、可花宝石 `skipGems(left)` 立即完成，或看广告。
4. `done` → **OPEN THE SITE**；`ready/locked` → **OPEN · 价格**，现金足够即 `startCert`；不足显示进度；locked 显示 “Opens after <previous rig>”。

对每个系统首个未拥有场地，如 `ZOOM.boardGates[next]` 未开，卡片显示 `why` 与 `need()` 勾选清单。已开但尚未到该行星：显示 `RANGE now / milestone.km` 进度条与 **ORBIT · MILESTONES ›**（打开 altMap）或 **STAR MAP ›**（`FLY TO PROXIMA` / 未设 planet 时）。点 pin/拖拽会调 `OC.tutorial.mapMoved()`。地球 12 个主场地坐标 `H={1:[26,-97.2],2:[5.2,-52.8],3:[28.3,-16.5],4:[-3,40.2],5:[-6,12],6:[16,56],7:[-62,-8],8:[34,-18],9:[20,-66],10:[44,-12],11:[-10,-70],12:[-4,-2]}`；其它行星由 theme.globe.pins 给出。广告实验 `site_ad_enabled=true`、`site_ad_holdout_pct=50` 只是 A/B holdout，不改经济公式。

### 4.2 行星主题与门控

`ZOOM.themes` 共 9 个 playable 行星（+`ZOOM.systems` 含 2 个系统占位/未来节点）：

| board | 行星/系统 | 解锁字段 | 门控条件（`ZOOM.boardGates[board+1]`） |
|---:|---|---|---|
| 0 | EARTH / sol | 默认 | 开局 |
| 1 | MOON / sol | `unlock:"MOON"` | `alt.planet("moon") && stage>=4`；文案 REACH THE MOON；清单 BUILD ORBIT DEPOT(stage≥4)+REACH THE MOON'S ORBIT(384,400 km) |
| 2 | MARS / sol | `unlock:"MARS"` | `alt.planet("mars") && stage>=8`；REACH MARS；BUILD RAIL LAUNCHER(stage≥8)+REACH MARS'S ORBIT(55,000,000 km) |
| 3 | PROXIMA B / proxima | `unlock:"PROXIMA"` | `boardGates[4]`：`OCG.star.arrived("proxima")`；FLY TO PROXIMA；先做 helio（18B km）与 stage≥12 RETURN PAD，再从星图航行 48 h |
| 4 | PROXIMA D / proxima | `unlock:"PROXIMA D"` | `boardGates[5]`：`alt.planet("pxd") && stage>=15`；REACH PROXIMA D；BUILD TWILIGHT PAD(stage≥15)+到 3.2M km |
| 5 | PROXIMA C / proxima | `unlock:"PROXIMA C"` | `boardGates[6]`：`alt.planet("pxc") && stage>=18`；REACH PROXIMA C；BUILD MINERS DEPOT(stage≥18)+到 210M km |
| 6 | RIGIL B / alpha | `unlock:"ALPHA CENTAURI"` | `boardGates[7]`：`OCG.star.arrived("alpha")`；FLY TO ALPHA CENTAURI；先到 px_gap（2B km）与 stage≥21 STARPORT，再从 Proxima 航行 48 h |
| 7 | CHIRON / alpha | `unlock:"CHIRON"` | `boardGates[8]`：`alt.planet("chiron") && stage>=24`；REACH CHIRON；BUILD FLOAT YARD(stage≥24)+到 4M km |
| 8 | TOLIMAN B / alpha | `unlock:"TOLIMAN B"` | `boardGates[9]`：`alt.planet("tolb") && stage>=27`；REACH TOLIMAN B；BUILD CREW RING(stage≥27)+到 900M km |

`stage()` 是 `OCG.chipsApi.stage()` 的工业建造阶段计数；`alt.planet("moon")` 等表示该里程碑已被领取。外观参数：`PROXIMA B` look key `b`、grav 70、zone `DUSK FLATS`、globe.km 7160、seed 31；`PROXIMA D` key `d`、grav 55、zone `SLAG FIELD`、km 5100、seed 47；`PROXIMA C` key `c`、grav 110、zone `ICE SHELF`、km 9000、seed 59。Alpha 三星对应 RIGIL B/CHIRON/TOLIMAN B，均由 `systems.js` 的 theme.look/globe 配置渲染。

### 4.3 星图（`starmap.js`）不是星座图

`ocg.starmap` 读 `ZOOM.systems`（定义于 `systems.js` 末尾）：

| 系统 id | 名称 | 坐标 (x,y) | boards | 恒星色 | 距离 ly | 航行时间 tripSec | 进入需求 need() |
|---|---|---|---:|---|---:|---:|---|
| sol | SOL | (0.24, 0.42) | [0,1,2] | #ffd27a | 0 | – | 母星 |
| proxima | PROXIMA CENTAURI | (0.74, 0.30) | [3,4,5] | #ff6a3d | 4.24 | 48 h = 172,800 s | 领取 `helio`（REACH THE HELIOPAUSE 18B km）且 `stage>=12`（BUILD RETURN PAD） |
| alpha | ALPHA CENTAURI | (0.46, 0.72) | [6,7,8] | #ffe2a0 | 4.37 | 48 h = 172,800 s | 领取 `px_gap`（REACH THE GAP 2B km）且 `stage>=21`（BUILD STARPORT），从 proxima 出发 |
| soon2 | 占位 | (0.80, 0.68) | – | – | – | – | `soon:true`，无名称/无交互 |

- 星图入口：`OCG.chipsApi.stage() >= ZOOM.boardFirst(2)`（9）或已到达 Proxima；否则 toast “The STAR MAP opens when LANDING FIELD on MARS is built.”
- 状态存 `el.meta.star={trip,arr,seen}`；`trip={sys,at,end,sec}`；`arr[sys]=end` 表示到达过。屏幕刷新时若 `now>=trip.end` 自动到达；发事件 `starmap {action:"arrived"|"launch"|"skip"}`。
- `startTrip(sys)` 需 `need().every(done)` 且无进行中的 trip；旅行期间可花宝石秒到：默认 `gems = ceil(remainingSec/60)`（1 宝石/分钟，向上取整），若 `OCG.netApi.skipGems` 提供则用它；调用 `netApi.spendGems(gems,"trip_skip")`。
- 星图用 160 颗程序化星点、节点坐标映射，虚线航线；无“星座名/连线星座”的数据结构。源码里并没有 URSA MAJOR、ORION 等星座目录；**星座问题属于误命名：`stars.js` 是场馆星级，`starmap.js` 是恒星系航线图**，故没有可列的星座清单。`globe.js` 只是行星轮廓，同样没有星座表。
- `ZOOM.sysOf(board/tier)` 用 `themes[boardOf(tier)].sys` 得到 `sol/proxima/alpha`；`tech.js`、`alt.js` 都按系统隔离火箭进度与里程碑。

---

## 5. 火箭科技树（`tech.js` / `OC.rocketTech`）

### 5.1 结构、等级与权重

- 每枚火箭 4 个部件：`rtNose` NOSE CONE、`rtFins` FINS、`rtEngine` ENGINES、`rtShield` HEAT SHIELD；每部件 `MAX_LV=4`（等级 0..4），`MK_EVERY=1, MK_MAX=5`，显示 MK 等级 `mkOf(lv)=min(5,1+floor(max(0,lv)/1))` → MK1..5。
- 火箭共 **29 枚**：Sol 8、Proxima 10、Alpha 11；每枚 4 个部件，共 **116 个研究项**。`tech.js` 的 `r` 数组 8 枚，`systems.js` 的 `cO.sys.proxima/alpha.rockets` 分别 10、11 枚，均汇入 `OC.rocketTech.ALL_ROCKETS`。下文火箭表列全 29 行。
- 基础部件表：

| part id | 名称 | stat | perLevel | firstGain | baseCost | baseSec |
|---|---|---|---:|---:|---:|---:|
| rtNose | NOSE CONE | RANGE | +25% | 0 | 6 | 270 s |
| rtFins | FINS | RANGE | +25% | 0 | 7 | 300 s |
| rtEngine | ENGINES | RANGE | +25% | 0 | 6 | 270 s |
| rtShield | HEAT SHIELD | RANGE | +25% | 0.30（仅 SPARROW 首级） | 8 | 330 s |

- 高度倍率公式：`MAX_LV=4, START_KM=40, MK_EVERY=1`，`F(part,lv)=∏_{e<lv} st(part,e)`；通常 `st(part,e)=1+perLevel(part)×gainF(part.id,e)`；SPARROW shield 的 `e=0` 改用 `firstGain=0.30` 代替 0.25。`heightMult(part,lv)=∏ st`；`rocketHeight = rocket.km/40 × ∏ F(part,lv)`；`legacyHeight` 则用旧档的统一权重 `∏(1+0.25×gain)` 做兼容换算。
- 伪随机权重：FNV-1a 风格 hash 后归一到 4 个等级；每条部件有 `.gainF(id,e)` / `.costF(id,e)`，单级倍率与成本并不严格固定，但总和符合配置：
  - 升满 4 级的总高度乘数均值 `(1+0.25)^4 ≈ 2.4414`（各部件由于权重浮动略不同）。
  - 单级成本指数均值对应总成本 `×1.42^4≈4.07`；单级耗时总增长 `×1.30`，`baseSec` 经 `sec=min(secCap||28800, baseSec*lv^ft)` 截断。
- 科技树节点属性：`id`（`rtNose_<rocket>`，首枚无后缀）、`name`、`rocket`、`mk`、`maxLevel:4`、`baseCost`、`costGrowth`、`baseSec`、`secGrowth`、`costF(lv)`、`gainF(lv)`、`pctAt(lv)`、`height(lv)`、`preview()`。研究成本在 `OC.META.research` 的统一 research 模型里扣；`cO.rocketTimeX` / `cO.rocketPace[i]` 影响研究时长（见下）。

### 5.2 火箭与部件生成规则

`ROCKETS` 返回当前 `sys` 的火箭列表；`unlocked(rocket)` 判 `!at || OCG.alt.reachedId(at)`；`current()` 取 `scr.lab` 中系统对应 key `rocket` / `rocket_proxima` / `rocket_alpha`，若指向未解锁或未到达则回退到组内第一枚。`ALL_ROCKETS` 全量带 `sys` 字段。锁定显示与目标高度：

```js
// n = 组内索引，s = 下一枚火箭，goal = 里程碑(s.at).km 或 t.goal；无则 t.km * 8
ft = ln(1.30)/(4*ln(1.25)); // J(d,lv)=baseSec*lv^ft
b = 4; N = ln(1.25); W = ln(1.42)/(4*N);
I = 0.7; f = 4; c = I*f = 2.8;
gain = (goal/t.km)^(1/(I*b*f)) - 1;
baseSec = max(5, round(J(E)*a*ut*pace(t)));
secGrowth = (J(H)/J(E))^(1/c);
baseCost = baseCostBase * E^W * a;
costGrowth = (1+t.gain)^(b*W);
// E=t.km/40, H=goal/40; J(d,lv)=min(secCap||28800, baseSecBase[d]*lv^ft)
```

其中 `ut=cO.rocketTimeX>0?cO.rocketTimeX:1`，`pace(t)=cO.rocketPace?.[i]`（正值优先）否则 `t.pace||1`；`baseCostBase={rtNose:6,rtFins:7,rtEngine:6,rtShield:8}`，`baseSecBase={270,300,270,330}`；`cO.rocketPace` 可整体调研究时长。组内首枚火箭（及部分新系统首枚）会复用基础部件对象；其余克隆并生成系统专属 id。`cO.rocketTimeX`/`rocketPace` 是外部可调的速度倍率钩子。

### 5.3 全火箭表（`ALL_ROCKETS`）

下表的 `解锁里程碑` 是 `at`（需要 `OCG.alt.reachedId(at)`）；`km` 为初始基础高度（km）；`pace` 为研究/生成时长缩放；`hull` 是 `tech.js` 的 hull 参数；`goal` 是最后一枚的额外终点。`at:null` 即系统起始火箭，无需里程碑。

| 系统 | # | id | 名称 | 解锁里程碑 at | 基础 km | pace | hull | goal |
|---|---:|---|---|---|---:|---:|---:|---|
| sol | 0 | sparrow | SPARROW | null | 40 | .85 | 0 | – |
| sol | 1 | kestrel | KESTREL | station | 550 | .65 | 1 | – |
| sol | 2 | heron | HERON | slot | 6,500 | .5 | 2 | – |
| sol | 3 | condor | CONDOR | grave | 65,000 | .45 | 3 | – |
| sol | 4 | albatross | ALBATROSS | beyond | 850,000 | .35 | 4 | – |
| sol | 5 | phoenix | PHOENIX | rocks | 7,800,000 | 1.2 | 5 | – |
| sol | 6 | orion | ORION | mars | 72,000,000 | 1.2 | 6 | – |
| sol | 7 | voyager | VOYAGER | saturn | 1,660,000,000 | 1.2 | 7 | helio |
| proxima | 0 | lynx | LYNX | null | 40 | 2.5 | 8 | – |
| proxima | 1 | centaur | CENTAUR | px_leo | 520 | 2.5 | 9 | – |
| proxima | 2 | kite | KITE | px_ring | 19,500 | 2.5 | 10 | – |
| proxima | 3 | comet | COMET | px_free | 1,040,000 | 2 | 6 | – |
| proxima | 4 | nova | NOVA | px_out | 26,000,000 | 1.6 | 7 | – |
| proxima | 5 | pulsar | PULSAR | pxc | 270,000,000 | 1.6 | 7 | – |
| proxima | 6 | quasar | QUASAR | px_gap | 2,600,000,000 | 4 | 6 | – |
| proxima | 7 | nebula | NEBULA | px_dust | 7,280,000,000 | 4 | 7 | – |
| proxima | 8 | eclipse | ECLIPSE | px_ice | 20,800,000,000 | 4 | 6 | – |
| proxima | 9 | magnetar | MAGNETAR | px_bow | 57,200,000,000 | 4 | 7 | – |
| alpha | 0 | gull | GULL | null | 40 | 2.5 | 11 | – |
| alpha | 1 | triton | TRITON | ac_leo | 520 | 2.5 | 12 | – |
| alpha | 2 | helios | HELIOS | ac_moon | 19,500 | 2.5 | 13 | – |
| alpha | 3 | chariot | CHARIOT | ac_free | 1,040,000 | 2 | 6 | – |
| alpha | 4 | argo | ARGO | ac_out | 26,000,000 | 1.6 | 7 | – |
| alpha | 5 | zenith | ZENITH | tolb | 1,170,000,000 | 4 | 7 | – |
| alpha | 6 | meridian | MERIDIAN | ac_tmoon | 3,250,000,000 | 4 | 6 | – |
| alpha | 7 | horizon | HORIZON | ac_comet | 9,100,000,000 | 4 | 7 | – |
| alpha | 8 | vanguard | VANGUARD | ac_wake | 26,000,000,000 | 4 | 6 | – |
| alpha | 9 | odyssey | ODYSSEY | ac_halo | 71,500,000,000 | 4 | 7 | – |
| alpha | 10 | pioneer | PIONEER | ac_mark | 117,000,000,000 | 4 | 6 | – |

合计 **Sol 8 + Proxima 10 + Alpha 11 = 29 枚火箭、每枚 4 部件、共 116 个可研究部件项**。`PIONEER` 的 `goal=ac_mark` 已存在，alpha 最终里程碑 `ac_rim` 是额外高度目标（`t.goal` 缺省时用 `t.km*8`）。研究存储只在 `scr.lab`，不占主客流转职 `el.tier`。

---

## 6. 手操飞行（`flight.js`）

### 6.1 状态与常量

```js
// 源文件开头
Xt=1.9, He=1, Et=10, Zt=34, Jt=6e-4, je=17, Qt=.17, $t=.001,
Ue=45, rt=.97, Lt=.84, dt=.2, Wt=1.5, Kt=3, Ye=.1, te=.045;
// 玩家等级读取：OC.rocketTech.level(partId)
thrust = 34 * (1 + .02*engines);
drag   = .0006 / (1 + .02*nose);
shield = 1 + .03*shield;
fins   = 1 + .03*fins;
run = {alt:0,v:0,heat:0,fuel:tank,cap:tank,t:0,over:false,done:false,sep:false}
```

燃料箱随火箭当前高度容量放大：

```js
s = clamp(ln(max(40, range)/40) / ln(384400/40), 0, 1);
fuelCapacity = 100 * (1 + 2*s);          // Ot(range)
timeLimit   = 45 * (fuelCapacity/100);   // ht(run), 基准100→45 s
```

范围值 `Z()` 来自 `width/高度范围`（基础 SPARROW 40 km；研发后的 `rocketHeight`）；活动可把油箱改为 `100*fuelX`、热量倍率 `heatX`（提高 shield/fins 的散热/耐热代价）。`visK` 约 `1+1.5*s` 用于视觉高度压缩；`clearAlt=refAlt*.045/visK` 以下为低空稠密大气免费燃烧，不耗油不积热；`sepAlt=ct(...)*.4` 是推荐分离点（本火箭档位 max 的 40%）。

### 6.2 单步积分（`tt` / 120 Hz 子步、60 Hz 绘制）

```text
dt 子步 = frameDt / round(frameDt / (1/120)) ≈ 1/120 s
t.t += dt

若 正在点火 lit 且 (低空 atmo 或 fuel>0):
    burnSec += dt
    hot = !atmo && heat >= 0.8       // 红区燃烧，推力×1.5但继续积热
    if !atmo:
        fuel = max(0, fuel - 17*dt)
        heat += (0.17 + 0.001*max(0,v)) / shield * dt
    v += (thrust * (hot?1.5:1) - 10) * dt
否则（熄火/耗尽）:
    v -= 10 * (fuel<=0 ? 3 : 1) * dt
    heat = max(0, heat - (0.17 + 0.001*max(0,v))/fins * dt)
v -= drag * v * abs(v) * dt
alt = max(0, alt + v*dt)
heat >= 1: heat=1, hotT += dt; 否则 hotT=0
hotT >= 0.1 s  → over=true, done=true（爆炸）
(fuel<=0 && v<=0 && t>1) || (zone && fuel<=0) || t>timeLimit → done=true
```

- 操作按住才点火；松手立即进熄火冷却。红区（heat≥0.8）燃烧推力为 1.5×，但热量到 1.0 并持续 **0.1 s** 会爆炸 `OVERHEATED`，所以最优策略通常在约 0.97 熄火、降回 0.84 或最优点再点火（AI 的 `le`/`se` 表：off `[.99,.97,.95,.9,.84]`，on `[.9,.86,.82,.78,.45,.24]`，枚举所有 on/off 组合取最高 raw alt）。
- `dt=.2` 是热区/红区阈值余量；`vt` 起飞后倒计时/燃油/热量教学条；`xe`/`xa` 绘制仪表格。

### 6.3 分级/分离（`pt`）

- 达到 `sepAlt` 后按分离按钮（或 AI 自动）调用 `pt`：
  - `a = sepReady!=null ? max(0,t-sepReady) : 0`；`q = clamp(1-(a-0.4)/1.6, 0, 1)`。
  - `t.sep=true; t.sepQ=q; t.v += 15*(1+q) + max(0,t.v)*0.6*q`。
  - AI 设 `sepReady=null` 得 `q=1`：瞬时 `Δv=30+0.6v`；手动越早 q≈1，越晚下降（0.4 s 内完美，2.0 s 归零仍给基础 +15）。若已 `sep` 不可重复。
- `ct`/AI 自动演示：先枚举 5×6 阈值组合、`re()` 120 Hz 模拟到燃料耗尽或超时，取最高 raw alt；`oa()` 再用最优阈值轨迹画 ghost。`s.alt.reached` 后 `submit` 比较最高记录；`falling` 阶段不计分，`apexKm=run.alt*scale` 为结算高度。
- 结算：`km=apexKm`；`NEW RECORD/REACHED`；`alt.submit(km)` 返回新里程碑 idx；展示 km、MILESTONE CLAIMED 的奖励文案、下一目标剩余距离；按钮 RETRY（不扣费重置 run）、看广告补一次 `+ut() RANGE`（`showRewardedAd("flight_fuel")`，设置 `boosted=true` 并重置）、BACK。`flight` 本身不写 cash；奖励通过 `alt.submit` 的 milestone claim 发放。
- `scale=maxRange/referenceFinalRawAlt`，所以基础 SPARROW 的 raw 物理最高可正好映射到 40 km；用我的独立 Python 复算（无研发、满箱、AI `.97/.84`）：`refAlt≈1,793,368.21 raw`，`clearAlt≈80,701.57 raw→2.921 km`，`sepAlt≈3,135.52 raw→0.1135 km`，`final raw≈1,105,078.52→40.000 km`，在 `45 s` 上限时刚好耗尽并达最高。此数值为按源码重写的离线校验，不是设备采样。
- 视觉/教学：`flBarsTut` → 第一次 barsA≥1 触发 HEAT 条教学；`flFuelTut` → fuel≤0.1 且未教学时触发；`flSepTut` → 首次到达 `sepAlt` 时出现 “DROP BOOSTER” 教学并暂停。三项写入 `el.meta.flags`，避免重播。`flightEvent` 可注入热量/燃料/分数倍率。

### 6.4 与外层交互

- `flight.open()` 打开 #flight canvas；`flight.range/fuelCap/flying`；`_dev` 提供 auto/drop/run/film/boom/step/tut 等调试。
- `altCam` 另监听发射场 sim 的 `flights`/`ships`，在站点自动游玩时弹 7.5 秒遥测小窗（见 §8）。
- 主楼层 `scene/launch.js`：97 KB，纯 Pixi/Canvas2D 发射场景；定义 hall0..3 发射区、`railTilt/railFold/bayFlash/debris/boom/ships/held/slips/puffs/splash` 动画状态；根据 `ZOOM.themes`、`ZOOM.boardOf/sysOf` 换地球/月球/火星/外星配色；绘制场区内火箭分段（nose/fairL/fairR/les/shield/fins/engines/strapL/strapR）、发射台、塔架、回收船、工人/乘客/车辆/助推器回收动画，以及站点标签（FACTORY、LAUNCH PAD、LANDING PAD、STAGE SHOP、CARGO、TOWER、TERMINAL、HABITAT、FARM、PLANT、ORE PIT、MINERS 等）。它不改变 §3–§5 的数值，只是表现与输入热区；渲染名表列 29 枚火箭 id（小写），不构成额外经济逻辑。

---

## 7. 高度系统与太空图鉴（`height.js`、`altmap.js`、`altcam.js`）

### 7.1 状态、记录和奖励

- `OCG.alt`（别名 `OC.alt`）保存 `el.meta.alt`：`{rec:最大高度, claimed:[...], sys:{sol:{...},proxima:{...},alpha:{...}}}`（持久化在存档 `alt` 字段，经 `wu` 包装）。每个系统独立记录/领取/最高里程碑索引 `n`。
- `alt.state()` 返回当前系统进度；`alt.now()` 当前高度记录（km）；`alt.rec()`；`alt.reached(i)`；`alt.next()` 下一个未领取里程碑（默认取当前 `state.n`，到顶则 null）；`alt.list()` 当前系统里程碑；`alt.nOf(system)`/`reachedIn(system)` 跨系统查询。
- 提交 `alt.submit(km)`：只接受超过自身最佳的高度；遍历当前系统有序里程碑，`km>=m.km` 则触发新里程碑并累计 `inc`、`gems`、`planet`、`opens`，返回新 idx/数量；`alt.tick()`/`flush()` 负责存档。达到阈值后**自动领取**，不需要重复点击；`reward()` 供 UI 读取 `+N% INCOME`、`+N GEMS`、`OPENS <planet>`、解锁火箭名。
- 收入倍率 `incomeX=1+Σ_claimed inc`；`incomePer` 基础值常用 0.10；`alt.fmtKm`：<1000 整数 km；<10k `x.xK KM`；<1e6 `floor(t/1000)K KM`；<1e7 `x.xM KM`；<1e9 `floor(t/1e6)M KM`；<1e12 `x.xB KM`；否则带逗号整数 km。`fmtKmFull` 更完整。
- 领取只改变主收入的加法乘数与宝石/解锁，不把高度直接当现金；里程碑 `opens`/`planet` 控制 `ZOOM.boardGates` 与 `OCG.star`。
- 第一次飞行后 `el.meta.flags` 记录教学，不阻断再次飞；`alt.ready(i)` 判定 `ceil(range/90%)` 门槛。`readyKm(i)` 是 `milestone.km*0.9`（90% 射程即可“FUTURE CLAIM”，但实际必须达到 km 才自动领；地图显示“AT 90% RANGE, FLY IT YOURSELF TO CLAIM”）。`ready()` 为当前可达下一里程碑且射程≥90%。

### 7.2 全量里程碑表

格式：`名称 | 需要高度 km | 领取后收入 inc | 宝石 gems | 额外解锁`。所有 `inc` 是加法百分比（`.03`=+3%，`.10`=+10%）。

#### Sol（45 条，+240%，1,925 宝石；`cO.milestones` 初始 37 + `systems.js` 8）

| 名称 | km | inc | gems | 额外 |
|---|---:|---:|---:|---|
| STRATOPAUSE | 50 | .03 | 3 | |
| MESOSPHERE | 76 | .03 | 4 | |
| NOCTILUCENT | 83 | .03 | 5 | |
| KÁRMÁN LINE | 100 | .10 | 10 | |
| THERMOSPHERE | 130 | .03 | 7 | |
| AURORA BELT | 170 | .03 | 8 | |
| LOW ORBIT | 230 | .10 | 14 | |
| SATELLITE LANE | 320 | .03 | 10 | |
| SPACE STATION | 420 | .10 | 18 | |
| POLAR ORBIT | 600 | .03 | 12 | |
| DEBRIS BELT | 900 | .03 | 14 | |
| UPPER LEO | 1,300 | .03 | 16 | |
| MEDIUM ORBIT | 2,000 | .10 | 22 | |
| INNER BELT | 3,000 | .03 | 18 | |
| THE SLOT | 5,000 | .03 | 20 | |
| OUTER BELT | 8,000 | .03 | 22 | |
| HALF-DAY ORBIT | 12,000 | .03 | 24 | |
| NAV ORBIT | 20,200 | .10 | 28 | |
| HIGH MEO | 28,000 | .03 | 26 | |
| GEO | 35,786 | .10 | 32 | |
| GRAVEYARD | 50,000 | .03 | 28 | |
| MAGNETOPAUSE | 70,000 | .03 | 30 | |
| HIGH ORBIT | 100,000 | .10 | 36 | |
| DEEP EARTH | 140,000 | .03 | 32 | |
| HALFWAY | 200,000 | .03 | 34 | |
| CISLUNAR | 250,000 | .03 | 36 | |
| LUNAR TRANSFER | 300,000 | .03 | 38 | |
| LUNAR SPHERE | 325,000 | .03 | 40 | |
| MOON | 384,400 | .10 | 50 | planet:"moon"（开 MOON 场地） |
| BEYOND THE MOON | 650,000 | .03 | 52 | |
| DEEP SPACE | 1,500,000 | .10 | 60 | |
| SOLAR ORBIT | 3,000,000 | .03 | 56 | |
| ASTEROID LANE | 6,000,000 | .03 | 60 | |
| DEEP CRUISE | 12,000,000 | .10 | 68 | |
| HALFWAY TO MARS | 27,500,000 | .03 | 66 | |
| MARS APPROACH | 40,000,000 | .03 | 70 | |
| MARS | 55,000,000 | .10 | 80 | planet:"mars" |
| ASTEROID BELT | 350,000,000 | .03 | 84 | |
| JUPITER | 630,000,000 | .10 | 90 | |
| SATURN | 1,280,000,000 | .10 | 96 | 解锁 VOYAGER(at saturn) |
| URANUS | 2,700,000,000 | .03 | 90 | |
| NEPTUNE | 4,350,000,000 | .10 | 100 | |
| KUIPER BELT | 7,500,000,000 | .03 | 96 | |
| TERMINATION SHOCK | 13,000,000,000 | .03 | 100 | |
| HELIOPAUSE | 18,000,000,000 | .10 | 120 | opens:"THE TRIP TO PROXIMA" |

#### Proxima Centauri（30 条，+160%，2,617 宝石）

| 名称 | km | inc | gems | 额外 |
|---|---:|---:|---:|---|
| RED HAZE | 50 | .03 | 40 | |
| AIRGLOW | 90 | .03 | 45 | |
| EDGE OF SPACE | 130 | .10 | 60 | |
| LOW ORBIT | 400 | .10 | 70 | |
| FLARE BELT | 1,200 | .03 | 60 | |
| MAGNETIC SHELL | 4,000 | .03 | 64 | |
| DUST RING | 15,000 | .03 | 66 | |
| HIGH ORBIT | 60,000 | .10 | 76 | |
| HILL SPHERE | 250,000 | .03 | 70 | |
| FREE FLIGHT | 800,000 | .03 | 72 | |
| STARWARD | 2,000,000 | .03 | 76 | |
| PROXIMA D | 3,200,000 | .10 | 90 | planet:"pxd" |
| THE GLARE | 8,000,000 | .03 | 80 | |
| OUTBOUND | 20,000,000 | .03 | 82 | |
| DUST DISK | 50,000,000 | .10 | 90 | |
| COLD REACHES | 90,000,000 | .03 | 86 | |
| HALFWAY TO C | 130,000,000 | .03 | 88 | |
| C APPROACH | 170,000,000 | .03 | 90 | |
| PROXIMA C | 210,000,000 | .10 | 110 | planet:"pxc" |
| OUTER RIM | 450,000,000 | .03 | 96 | |
| COMET CLOUD | 950,000,000 | .03 | 100 | |
| THE GAP | 2,000,000,000 | .10 | 120 | opens:"THE TRIP TO ALPHA CENTAURI" |
| FLARE FRONT | 3,300,000,000 | .03 | 100 | |
| DUST LANES | 5,600,000,000 | .03 | 102 | |
| TWIN SUNS RISE | 9,300,000,000 | .10 | 110 | |
| ICE WANDERERS | 16,000,000,000 | .03 | 104 | |
| THE QUIET | 27,000,000,000 | .03 | 106 | |
| BOW SHOCK | 44,000,000,000 | .03 | 108 | |
| DEEP FIELD | 76,000,000,000 | .10 | 116 | |
| PROXIMA'S EDGE | 120,000,000,000 | .10 | 140 | |

#### Alpha Centauri（29 条，+150%，2,455 宝石）

| 名称 | km | inc | gems | 额外 |
|---|---:|---:|---:|---|
| SEA HAZE | 50 | .03 | 40 | |
| TWIN GLOW | 90 | .03 | 45 | |
| EDGE OF SPACE | 130 | .10 | 60 | |
| LOW ORBIT | 400 | .10 | 70 | |
| STORM TOPS | 1,200 | .03 | 60 | |
| AURORA SHELL | 4,000 | .03 | 64 | |
| TIDE MOON | 15,000 | .03 | 66 | |
| HIGH ORBIT | 60,000 | .10 | 76 | |
| HILL SPHERE | 250,000 | .03 | 70 | |
| FREE FLIGHT | 800,000 | .03 | 72 | |
| GIANT'S SHADOW | 2,000,000 | .03 | 76 | |
| CHIRON | 4,000,000 | .10 | 90 | planet:"chiron" |
| THE RINGS | 9,000,000 | .03 | 80 | |
| OUTBOUND | 20,000,000 | .03 | 82 | |
| BETWEEN THE SUNS | 60,000,000 | .10 | 90 | |
| THE LONG DARK | 140,000,000 | .03 | 86 | |
| HALFWAY ACROSS | 300,000,000 | .03 | 88 | |
| SECOND DAWN | 550,000,000 | .03 | 90 | |
| TOLIMAN B | 900,000,000 | .10 | 110 | planet:"tolb" |
| GLASS STORMS | 1,500,000,000 | .03 | 92 | |
| TOLIMAN'S MOONS | 2,500,000,000 | .03 | 94 | |
| THE FAR SIDE | 4,200,000,000 | .10 | 100 | |
| COMET BELT | 7,000,000,000 | .03 | 96 | |
| THE COLD SHELF | 12,000,000,000 | .03 | 98 | |
| SOLAR WAKE | 20,000,000,000 | .03 | 100 | |
| DEEP DRIFT | 34,000,000,000 | .10 | 106 | |
| ICE HALO | 55,000,000,000 | .03 | 104 | |
| LAST BEACON | 90,000,000,000 | .03 | 110 | |
| TWIN SUNS' RIM | 150,000,000,000 | .10 | 140 | |

`reachedId(id)` 在所有系统中查找同名 id；`planet(themeId)` 通过 milestone.planet 查是否已领取；`opens` 仅是提示/星图流程文本，真正的星际门控在 `boardGates` 用 `OCG.star.arrived` 判定。

### 7.3 太空图鉴地图（`altMap.js`）

- 画布将 y 轴设为对数高度：`K=680` 地球基线，`y=cy-(K+km)*k`；自动缩放至 `max(1.2e8, last.km*2.2)`；x 轴分栏显示各行星/里程碑的投影点，背景有星座式细线（只是装饰性连线，无命名/无数据表）。
- 顶部标题 `n / b.length CLAIMED`；卡片含名称、格式化距离、blurb、收入/宝石奖励、`OPENS <planet>`、`opens` 文案、`ROCKET TECH ›` 打开科技。
- 选中里程碑时：`readyKm(i)=km*0.9`；若未到 90% 显示红条并提示自己飞；达到当前 level 且 `range >= readyKm` 显示 `FLY TO CLAIM ›`（`OCG.flight.open`）；否则显示 `ROCKET TECH ›`；已完成显示绿色勾。地图的 `locked()` 由 `OCG.chipsApi/lab` 是否已解锁决定，锁定文案为对应 `unlockCopy`（如 R&D opens when CARGO is built）。
- API：`open/close/isOpen/locked/lockCopy/pick(i)/scroll(t)/_bench`；点击画布 pin 选最近里程碑；滚轮拖动 `e.s∈[0,1]` 弹性。旧地图 `Uc` 包装禁止与 altMap 同时展示。

### 7.4 自动遥测窗（`altCam.js`）

- `OCG.altCam={active,shownKm,_dev}`；仅在 `OCG.venue._lz`（发射场）有 `ships` 且 sim 的 `flights` 移除记录时触发；`seenFlights`/`alts` 最多 6 组配对 `{alt,n}`，只对 `l.y<60` 的离场 ship 弹小窗。
- 条件：未锁 lab、当前不在显示、未冻结、`OCG.alt.ready()` 为假（有可领里程碑）时跳过、`Tutorial.active()` 或 FTUE coach 活跃时跳过、sim/globe/altMap 不可见时跳过。
- 动画：`v=7.5s, K=.35s`；`t` 以 `min(.05,dt)` 推进，阶段 `STAGE SEP`(t<.13)、`BURN`(<.45)、`PITCH OVER`(<.8)、`ENGINE CUTOFF`(<.86)、`COASTING`。显示高度 `alt*ease(t/7.5)`（smoothstep），右侧标尺从当前到 `max(1.1*alt,1.1*下一里程碑km)`，标记下一里程碑距离 `−fmtKm(m.km-t)`、当前高度；canvas 104px 画 46 星、速度线、火箭喷焰/分离/烟团；× 关闭并丢弃 queued next；可连续显示队列。
- 不参与任何经济或成绩提交；只是从自动 sim 发射生成的小画中画提示（让玩家理解自动飞行探索高度）。

---

## 8. 首次发射教学、`tutorial.js`、`train-cine.js`、`stars.js`

### 8.1 首次流程与教学

1. 新游戏（火箭模式默认 `el.tier===1`, `job.index===0`，BUILD SPEED 等级≤1、1 个 unit、lifetime<20）由 `OC.tutorial` 弹 4 步：`users`（这是工厂，造火箭）→ `cores`（买 BUILD SPEED 让造火箭更快，完成于等级 > 初始）→ `chip`（火箭滚向塔并发射）→ `billing`（每次发射都付款，HUD income/cash）。URL `?oc_tutorial=off/on`、`localStorage["oc.latch.tutorial"]`、`window.__OC_TUTORIAL` 可开关；步骤 metadata flags.tutDone。`next()` 需达到完成条件；超时/不在前台自动结束（15 s away/18e4 ms 总上限）。
2. 然后 `tutorial.js` 的 hint/coachmarks 监控界面：新功能出现时提示点击，包括地图上的 `venue_ready`/`venue_open`/`venue_pin`/`venue_build`/`planet_c`，以及 `vip: The research team wants a payload sent: tap the crate.`（火箭线把 VIP 引导文案改为 payload crate）、expeditions/scans/agency/bench/jobs/cards 等其它系统。`tutorial.mapMoved()` 被 globe 调用以推动 pin 提示；不会自动替你点。
3. 实际第一飞在 `flight.js` 内部单独教 HEAT/FUEL/DROP BOOSTER（见 §6.3），独立于 `tutorial.js`；完成标记 `flBarsTut/flFuelTut/flSepTut`。
4. `train-cine.js`：无关，导出 `OC.trainCine`，仅 `play/playing/skip/enabled/finish/_test`，文案是 `Founding ... / + REPUTATION / +N% INCOME`，动画阶段 `RESET .24s, OUT0 .3, OUT1 1, TR0 .78, TR1 1.7, DIE0 1.12, DIE1 1.48, CO0 1.42, CO1 2.55, POW 2.65, HOLD 1`；全 src 中无 rocket/flight/cO/OCG.train 引用，可视为另一模块或未接入的奖励动画，不纳入首次发射链路。

### 8.2 `src/stars.js`（场馆星级，不是星空）

- 文件最前守卫 `OCG.ladder!=="chips" || !OCG.VENUE || !OCG.chipsApi`，只处理 venue 的 “CROWD PLEASER / NOBODY TURNED AWAY / STAR VENUE” 三个星目标；不是 `starmap.js` 的星座数据。
- `ZOOM.venueStars`（`src/config.js`）`goals`（1–12 场地目标值，每项 2 个指标阈值）：1 `[180,330]`、2 `[280,310]`、3 `[350,370]`、4 `[410,430]`、5 `[260,365]`、6 `[2900,6600]`、7 `[320,435]`、8 `[7100,13500]`、9 `[350,480]`、10 `[370,520]`、11 `[380,525]`、12 `[460,650]`。
- 奖励 `rewards:[{gems:5},{gems:10,pack:"crewJunior"},{gems:15,pack:"crewSenior"}]`；每场馆 4 个小 board 阶段合计 12 星，board 完成给 `{gems:40,pack:"crewSenior",min:"legendary"}`，`boardGemX:1.5`。奖励显示在 Rig/Map，可 `OCG.stars.claim(venue,star)`；`OCG.stars` 导出 `lot,board,plate,goalList,FOOT`，`OC.stars={state,stats,goals,open,grant,owed,claim}`。它只发宝石/卡包，不影响高度/火箭。

---

## 9. 关键数值速查表

| 问题 | 数值/公式 |
|---|---|
| 起始现金 / Token 定价 | 2 / `pricePerToken=1` |
| 首站 / 第二地球站价格/时间 | TEST SITE 免费 / COASTAL PAD 6e7、1 h；TWIN TOWERS 1e10、4 h；ORBIT DEPOT 1e12、12 h |
| 最终外星站 | FAR GATE 3e51、76 h；最贵 STARPORT 1e38（60h50m）/ GLASS QUARRY 3e48 |
| 普通部件基础成本 | NOSE 6、FINS 7、ENGINE 6、SHIELD 8（研究币 baseCost，成本随火箭基础 km/40 与进度放大） |
| 普通部件基础时长 | 270/300/270/330 s（基准火箭 pace .85，再按 rocket pace 缩放） |
| 满级倍率 | 4 级×+25% → 均值 2.4414×；SPARROW shield 首级 +30% |
| 满级研究成长标称 | 成本总×1.42^4≈4.07、时间总×1.30；单级由 hash 权重决定（不是固定每级相同） |
| 飞行积分 dt | 120 Hz 子步；`Δt≈1/120`；帧间隔上限 .05 s |
| 燃烧耗油 / 热 | fuel −17/s；heat +=(.17+.001v)/shield /s；冷却 =(.17+.001v)/fins /s |
| 推力/阻力 | thrust 34×eng加成，-10/s 重力；drag .0006×nose；v−=drag v|v|dt；红区推力×1.5；耗尽熄灭重力×3 |
| 过热/爆炸 | heat≥1 并持续 .1 s（hotT≥.1）→ done/over；heat≥.8 为红区 |
| 基础燃料/时限 | SPARROW 40km：tank=100，满箱=45 s 燃烧量，45 s timeout；范围升到384400km→tank=300、135 s |
| 分离 | 达 sepAlt（推荐值≈本档 max 的40%）后；手动 q=clamp(1−(delay−.4)/1.6,0,1)，Δv=15(1+q)+.6vq；AI q=1→+30+.6v |
| 里程碑总览 | 104 个；Sol 45(+240%,1925💎)、Proxima 30(+160%,2617💎)、Alpha 29(+150%,2455💎)；全领+550%、6997💎 |
| 行星门槛 | MOON: 384,400km & stage≥4；MARS:55,000,000km & stage≥8；PX-D:3.2M km & stage≥15；PX-C:210M km & stage≥18；CHIRON:4M km & stage≥24；TOLIMAN B:900M km & stage≥27；Proxima/Alpha 必须先满足 helio/px_gap & 星图航行48h |
| 星图航行 | Proxima 48 h (172,800 s)；Alpha（从 Proxima）48 h；宝石速跳默认 ceil(剩余秒/60)=1💎/min（可用 skipGems 覆盖） |
| AltMap | `readyKm=0.9×km`；不够显示红条，≥90% 且当前里程碑可 `FLY TO CLAIM`；否则 `ROCKET TECH` |
| AltCam | 7.5 s + 0.35 s 淡出；阶段阈值 .13/.45/.80/.86；不改变成绩 |
| 升级早期系数 | eO[.25,.25,.30,.35,.40,.50,.60,.70,.80,.90]，仅前10级有；无 early 的项无额外折价 |

### 代码交叉索引

- 火箭总配置：`src/rocket/config.js`（`aS.economy`、`aS.upgrades`、`ZOOM.themes/venuePrice/venueBuildSec/boardGates`）。
- 追加里程碑与外星系统：`src/rocket/systems.js`（`cO.milestones.push`、`cO.sys.proxima/alpha`、`ZOOM.systems`、`ZOOM.boardGates[4..9]`）。
- 科技：`src/rocket/tech.js`（`OC.rocketTech`、`ALL_ROCKETS`、`rocketHeight`、FNV hash）。
- 高度：`src/rocket/height.js`（`OCG.alt`、`submit`、`fmtKm`、`incomeX`）。
- 飞行：`src/rocket/flight.js`（`tt` 积分、`ct`/`re` AI、`pt` 分级、`Ot` 燃料、`rt`/`vt` 结算教学）。
- 地图/图鉴：`src/rocket/globe.js`、`altmap.js`、`altcam.js`、`starmap.js`。

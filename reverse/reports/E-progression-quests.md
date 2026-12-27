# E. 进度 / 声望 / 转生 / 关卡阶梯 / 任务 / 赛跑 / 奖杯 / 金库 子系统技术说明

> 代码根目录：`/Users/gary/Documents/deepseek-harness/default-workspace/irl/main/assets/public`
> 形态：Capacitor 打包的 Web 游戏（PixiJS + Firebase），JS 已压缩为单行、标识符短名混淆；常量与字符串完整可见。
> 方法：以 `jsbeautifier` 反压缩后，用正则抽取函数名 / 字符串字面量 / 数字常量表，逐文件核对后还原公式。
> 覆盖文件：`src/prestige.js`、`src/ladder.js`、`src/ladder/{config,rules,ui}.js`、`src/quests.js`、`src/race.js`、`src/cup/{core,cup}.js`、`src/vault.js`、`src/expand.js`、`src/duo.js`、`src/pace.js`、`src/pace7.js`、`src/tiers/{board,process}.js`、`screens/{leaderboards,season,profile,daily}.js`、`config/{daily-rewards,ftue}.js`、`src/first-week/{keep,ui}.js`，并交叉引用 `src/config.js`、`src/meta.js`、`src/rocket/config.js`、`src/tiers/chips.js`、`config/{season,season-rewards,social,remote-defaults,iap-catalog,products}.js`、`services/{daily-rewards,season,notifications}.js`。

---

## 0. 全局结构：两套「阶梯（ladder）」与三层「层级（tier）」

游戏存在**两套互斥的世界线**，由 `OCG.ladder` 决定（URL `?oc_ladder=` 或 localStorage `oc.latch.ladder`）：

| ladder 模式 | 取值 | 世界内容 | 配置文件 |
|---|---|---|---|
| `sites` | 默认回落值之一 | 火箭/发射场主题：EARTH → MOON → MARS，18 个发射台，页签 FACTORY/TOWER/CARGO/TERMINAL/PLANT/LANDING | `src/rocket/config.js` |
| `chips` | 另一模式 | 芯片/机房主题：机柜 → 芯片 → 集群，主题 EARTH/MOON/MARS 各 4 座 | `src/tiers/chips.js` |

> 说明：代码中**不存在** `ZOO` / `LOOP` 两个主题常量；`grep -rl "ZOO"` 命中的都是 `zoom`（缩放）子串，真实的主题枚举是 `themepark / entertainment / waterworld`（旧 `src/config.js`）、`EARTH / MOON / MARS`（`src/rocket/config.js`、`src/scan/config.js`）以及 chips 模式的同名单主题。阶梯的实现载体叫 **ladder**（商店限时礼包），层级叫 **tier**。

### 0.1 tier 层级表（`ZOOM.tiers`，`src/config.js`）

| tier | 名称 | style | 说明 |
|---|---|---|---|
| 1 | `CAROUSEL` | `venue` | 场馆/发射台本体（设施与升级都在这一层） |
| 2 | `BOARD` | `board` | 机柜/主板层（`src/tiers/board.js` 注册，`OCG.registerTier(2, …)`） |
| 3 | `RACK` | `sled` | 集群/机架层（`src/tiers/process.js` 风格的芯片扩展） |

### 0.2 chips 模式的 tier 扩展

- `OCG.CHIPS = { n, scale: 30, names, boards, themes }`；`n` = 主题数（3）或 `ZOOM.boardLast`。
- 每个主题 4 座 venue，共 12 站；`ZOOM.boardOf / isBoardFirst / boardSize / boardFirst / boardLast` 由主题推导。
- tier 2..n 逐个注册为 chip tier（rig 名 `CHIP-xx`）。
- **板级解锁门槛**（`ZOOM.boardGates`）：

| 板 | 解锁条件 | 提示文案 |
|---|---|---|
| board 2 | 到达 MOON 轨道 **且** stage ≥ 4（`BUILD ORBIT DEPOT`） | `REACH THE MOON` / 需 `REACH THE MOON'S ORBIT (384,400 KM)` |
| board 3 | 到达 MARS 轨道 **且** stage ≥ 8（`BUILD RAIL LAUNCHER`） | `REACH MARS` / 需 `REACH MARS'S ORBIT (55,000,000 KM)` |

### 0.3 火箭/发射台档位数值（`src/rocket/config.js`，sites 模式）

| tier | 建造秒数 | 扩建秒数（数组，按 index） | 售价 |
|---|---|---|---|
| 2 | 3600 | [120, 600] | 6e7 |
| 3 | 4×3600 | [120, 600] | 1e10 |
| 4 | 12×3600 | [120, 1800] | 1e12 |
| 5 | 4×3600 | [120, 1200, 3600] | 3e13 |
| 6 | 12×3600 | [1200, 1800] | 1e15 |
| 7 | 24×3600 | [120, 1800] | 1e17 |
| 8 | 36×3600 | [120, 1200, 3600] | 3e18 |
| 9 | 24×3600 | [120, 1200] | 1e20 |
| 10 | 36×3600 | [120, 3600] | 3e21 |
| 11 | 48×3600 | [120, 1800, 3600] | 1e23 |
| 12 | 60×3600 | [120] | 3e24 |

旧 `src/config.js`（themepark 版）另有一套 `venuePrice = {2:8e4, 3:113e5, 4:82e7, 5:67e8, 6:5e11, 7:22e12, 8:12e14, 9:32e14, 10:3e17, 11:3e19, 12:144e19}`。

### 0.4 tier 内「关卡阶梯」目标星（`ZOOM.venueStars`）

每个 tier 有 **2 个目标**（`goals[tier] = [起始阈值, 达成阈值]`），达星给奖励：

| 星序 | 奖励 |
|---|---|
| 第 1 颗 | `gems: 5` |
| 第 2 颗 | `gems: 10` + `pack: crewJunior` |
| 第 3 颗 | `gems: 15` + `pack: crewSenior` |
| 板级（tier ≥ 2）加送 | `gems: 40` + `pack: crewSenior(min: legendary)`，宝石额外 ×1.5（`boardGemX`） |

`goals` 各 tier：[180,330] [280,310] [350,370] [410,430] [260,365] [2900,6600] [320,435] [7100,13500] [350,480] [370,520] [380,525] [460,650]。

### 0.5 升级里程碑（`ZOOM.milestone`）

`{ every: 10, mult: 1.5 }` —— 每 10 级触发一次里程碑，收益 ×1.5。
埋点事件 `upgrade_milestone{system,unit,level}` 覆盖 5/10/15/20/25/30/40/50/75/100 级。

---

## 1. Prestige（声望 / 转生 / Franchise）—— `src/prestige.js`

### 1.1 名称与定位

代码中「声望」= **REPUTATION**，`paramsMult` 是它的倍率项；「转生」= **PRESTIGE**，代码里称 *franchise*（`prestige{action:"train"|"reveal"}` 事件）。玩家资产是「节目 / PROGRAM N」与「模型 ASTRA」。

### 1.2 触发条件（可训练 `canTrain`）

```
canTrain = revealed && !!sim && !offlineRun && ve() && v() >= B()
```

| 项 | 公式 | 说明 |
|---|---|---|
| `v()` 待领声望 | `floor((chips ? je(Q()) : pend) * T("paramsMult") + 1e-9)` | `T(x)` 取 `el.meta.mods[x]`，非正/非有限则 1 |
| `B()` 门槛 | chips 模式 `max(1, ceil(u() * ne() / 100 - 1e-9))`，否则 **1** | `u()` = 模型规模 |
| `u(e)` 模型规模 | `META.prestige.baseModel(7) + earned (+ e)` | `e` 为额外模型数 |
| `ve()` | 已揭示（revealed）且处于可训练态 | |

「差距门槛」`ne()`：`min(remote train_min_gain_pct, 1000)`，回退 `board.minGainPct`（默认 100）。
远程默认：**`train_min_gain_pct = 400`**（sites 模式实际使用值），`train_bonus_pct = 10`（限 1–100），`train_params_exp = 0`（限 0–0.5，低于 0.15 时回落到 `board.params.exp`），`train_plain_delay_ms = 1500`。

### 1.3 收益曲线（chips 模式的「训练」）

| 函数 | 公式 | 数值 |
|---|---|---|
| `je(x)` | `board.params.k * (x / board.params.base) ^ exp` | chips：`k=25, base=3.5e8, exp=1/4`；sites：`k=25, base=2e12, exp=1/4` |
| `ee()` 所需 pend | `board.params.base * ((v()+1) / T("paramsMult") / k) ^ (1/exp)` | 用于 UI「还需多少」 |
| 可见模型名 | `"PROGRAM " + (e+1)` | 基础模型 `ASTRA` |

### 1.4 合同需求（声望门槛）与收益系数

```
ge(tier, index, contract) = needs[tier][clamp(index)] + (contract > 5 ? (contract - 5) * needContractStep : 0)
```

| tier | 5 段需求值 `needs` |
|---|---|
| 4 | 30 / 40 / 50 / 65 / 80 |
| 5 | 100 / 130 / 170 / 220 / 280 |

- `needContractStep = 25`（第 6 个合同起每单 +25）
- 需求满足系数 `F(need, have)`：`have >= need ? 1 : max(needMin, (t/need)^needExp)`，`needExp = 0.8`、`needMin = 0.05`
- 合同收入系数 `K() = jobMult * factorFor(model) * modelBonus.job`
- `paramsPerJob = [1, 2, 4, 8, 16]`（每完成一单的声望倍率阶梯）
- `modelBonus`：chips `{ income: 0.5, job: 0.25 }`；sites `{ income: 0.5, job: 0 }`

### 1.5 执行转生 `D({bonus, start})` 时发生什么

1. 声望入账：`o = v() + floor(bonus)`；`earned += o`，钱包 `wallet += o`，`trainings++`。
2. 起始位点 `start = a`，`clamp(0, U())`，`U() = min(2, j("headStart"))`（HEAD START 条目等级，上限 2 站）。
3. `a > 1` 时执行 `moveUp(1 + a)`，并按 `A(e) * Au` 给每站补 pend（`Au` = 每 tier 的合同收入表）。
4. **重置**：`pend = 0`，`bySite = {}`，`runStartAt = now`，`px = 2`，`life0 = uu()`，`offSim = 0`，`claimed = 0`。
5. `runs.push(...)`，最多保留 **12** 条历史记录。

### 1.6 重置 / 保留内容

| 类别 | 内容 |
|---|---|
| **重置（RESETS）** | `CASH`（现金）、`ALL UPGRADES (LV 1)`（所有升级回到 1 级）、`SITE`（站点 / 合同） |
| **保留（KEEPS）· chips 模式** | `R&D, crew, gems, altitude record`；当 `keptBuilds` 生效时追加 `, no BUILD wait`（站点模式 `tO.keptBuilds = true`） |
| **保留（KEEPS）· sites 模式** | `R&D, crew, gems, REPUTATION` |

### 1.7 Prestige 条目（`META.prestige.items`）

| id | 名称 | 属性 | 修饰 | 每级 | 等级上限 | 基础成本 | 成本成长 | 基础秒 | 秒成长 |
|---|---|---|---|---|---|---|---|---|---|
| scalingLaws | PUBLIC OUTREACH | REPUTATION | `paramsMult` | +0.15 | 10 | 4 | 1.6 | 1200 | 1.3 |
| premiumModel | SPONSORSHIPS | INCOME | `tokenValueMult` | +0.25 | 30 | 2 | 1.4 | 900 | 1.15 |
| moe | FLIGHT VETERANS | ALL SPEED | `computeMult` | +0.15 | 25 | 3 | 1.45 | 1200 | 1.2 |
| flashAttn | LEAN FACTORY | BUILD & BELT | `memoryMult` | +0.15 | 25 | 3 | 1.45 | 1200 | 1.2 |
| nightTraining | NIGHT OPS | OFFLINE | `offlineMult` | +0.10 | 6 | 3 | 1.6 | 1800 | 1.3 |
| seedRound | STARTUP GRANT | START CASH | `seedMult` | +1 | 8 | 2 | 1.5 | 900 | 1.2 |
| headStart | HEAD START | START SITE | `headStart` | +1 站 | 2 | 60 | 4 | 7200 | 3 |

条目等级：`j(id) = round((T(modifier) - 1) / perLevel)`。

### 1.8 转生广告加成

- 条件：远程 `train_bonus_enabled` + `ads_enabled` + `rewarded_enabled` 全开，且能调起 `showRewardedAd`。
- 加成：`train_bonus_pct` 默认 **10**（限 1–100），额外奖励 `ceil(v() * pct / 100)`，UI 显示 `×1.1`。

### 1.9 chips 模式对 prestige 的覆盖（`src/tiers/chips.js`）

`unlockTier = 99`、`needs = {}`、`seedMin = 15`、`board = { unlockStage: 3, params: {k:25, base:3.5e8, exp:1/4, exp0:1/3}, minGainPct: 100, seedFloor: 50, modelBonus: {income:0.5, job:0.25} }`，并移除 `headStart` 条目。
sites 模式（`src/rocket/config.js`）：`board = { unlockStage:3, params:{k:25, base:2e12, exp:1/4}, minGainPct:400, seedFloor:50, seedMin:15, modelBonus:{income:0.5, job:0}, keptBuilds:true, instantResearch:true }`，同时 `OC.META.research.trainTimeMult = 1`。
其它：`rerunGemMult = 0.5`、`openOnRerun = true`、`seedCash = 100`、`offline{rateAdd:0.05, capAddSec:3600}`、`cashWarnSec = 600`、`unlockTier = 3`（基础）。

---

## 2. Ladder（阶梯礼包 / VIP Offer）—— `src/ladder/{config,rules,ui}.js` + `src/ladder.js`

这是**商店内的限时一档 Offer（阶梯购买）**，不是段位赛。

### 2.1 阶梯档位（`OCG.LADDER.steps`）

| 步 | sku | 名称 | 价值倍数 | 宝石 | ELITE 卡包 | ★ LEGENDARY | 价格 |
|---|---|---|---|---|---|---|---|
| 1 | `ladder_1` | ORBIT SUPPLY | **3× VALUE** | 1700 | 10 | 2 | `usd_19_99`（$19.99） |
| 2 | `ladder_2` | DEEP SPACE SUPPLY | **4× VALUE** | 3500 | 30 | 12 | `usd_49_99`（$49.99） |

`config/products.js` 文案：`ladder_1` = "1,700 gems, 10 elite packs, 2 legendary crew"；`ladder_2` = "3,500 gems, 30 elite packs, 12 legendary crew"。类型 `consumable`，`restore:false`，受 `ladder_enabled` 开关控制。

### 2.2 时序规则（`src/ladder/rules.js`）

| 参数 | 默认值 | 含义 |
|---|---|---|
| `hours` | **72** | 单步可用窗口（小时）；超时 `done = "expired"` |
| `shows` | **2** | 最多弹窗展示次数 |
| `restHours` | **12** | 两次展示之间的最小间隔 |
| `delayMin` | **10** | 首次展示前的冷却（分钟） |
| `gemsBelow` | **150** | 宝石低于此值不弹首次窗（但仍可等满 waitHours） |
| `waitHours` | **12** | 免条件的兜底等待时长 |

`popupDue` 判定：
```
shows >= shows                      → false
shows > 0  → (now - last) >= 12h
shows = 0  → (now - at >= 10min && gems >= 150) || (now - at >= 12h)
```

### 2.3 状态机（`ladderRules`）

- `norm(e)`：状态 `{v:1, step:0..9, at, shows, last, done:""|"bought"|"expired", buys, b:0..99, g:"h"|"o"|"x"}`；`b` 是分组随机数，`g` 是 holdout/实验分组标记。
- `onPurchase(e, sku, now, cfg)`：
  - 匹配当前步 sku → `buys++`；还有下一步 → `step++`，`at=now`，`shows=0`，`last=0`，返回 `"next"`；否则 `done="bought"`，返回 `"bought"`。
  - 未购买且 sku 不在 steps 中（首次）→ `step=1`，`at=now`，返回 `"armed"`。
- `roll(e, now, cfg)`：`step>0 && at>0 && now >= at + 72h` → `done="expired"`。
- `live(e, now, cfg)`：返回 `{step, of, sku, name, value, endsAt, left}`。
- `shown(e, now)`：`shows++`，`last = now`。

### 2.4 UI 行为（`src/ladder/ui.js`）

- 商店顶部插入 gold 徽标行：`"<value>× VALUE!"` + `"STEP n / of"`；点击打开模态窗。
- 模态窗含：价值标签、倒计时（`ONE TIME · ENDS IN hh:mm:ss`）、三项奖励（宝石 / ELITE CREW PACK / ★ LEGENDARY）、OFFER STEPS 步骤条、DROP RATES 按钮（打开 `crewSenior` 卡牌概率页）。
- 文案：「One time, gone when the clock runs out.」
- 轮询：`W()` 每 **2s** 检查是否应弹窗；`g()` 每 **1s** 刷新倒计时与标签。
- 埋点：`ladder_step{step, action}`，action ∈ `armed | next | bought | expired`。

---

## 3. Quests（任务 / 教练提示系统）—— `src/quests.js`

> 注意区分三套「任务」：
> 1. `src/quests.js` = **教练提示系统（coach goals）**，给出下一步该干什么的卡片并给小额现金/宝石奖励；
> 2. `config/season.js` = **赛季任务（daily / weekly quests）**，给 XP；
> 3. `src/first-week/ui.js` = **首周任务板**，给点数/宝箱。

### 3.1 导出 API（`OC.quests`）

`QUESTS`（配置）、`nextGoal`、`goalProgress`、`goalTarget`、`goalText`、`ladderTick`、`newLadder`、`project`、`pillShort`、`price`、`complete`、`paceOf`、`goalCash`。

### 3.2 目标类型与权重（`QUESTS.types`）

| type | family | 权重 w | 优先级 prio | 目标文案 |
|---|---|---|---|---|
| MOVEUP | big | 0 | 3 | `MOVE UP TO <next site>` |
| UNLOCK | big | 0 | 2 | `UNLOCK <CARD>` |
| CLUSTER | big | 0.30 | 1 | `ADD <CLUSTER> n` |
| FIX | spend | 0.35 | — | `COOL BELOW <throttleAtC - 3>°C` / `POWER FOR FULL CLOCK` / `LET MORE USERS IN` / `FEED THE CORES` |
| UPGRADE | spend | 0.20 | — | `UPGRADE <CARD> ×n` |
| LEVEL | spend | 0.15 | — | `<CARD> TO LV n` |
| SPEED | rate | 0.15 | — | `REACH <n> TOK/S` |
| INCOME | rate | 0.05 | — | `EARN $x/S` |
| CELLS | grid | −0.25 | — | `FILL n CELLS` |
| FINISH | grid | 0.25 | — | `FINISH <THIS JOB>` |
| LAB_START | lab | 1.20 | — | `START A RESEARCH` |
| LAB_DONE | lab | −0.10 | — | `COMPLETE A RESEARCH` |
| CASH | rate | 0 | — | `EARN <$>` |
| TAP | tap | 0 | — | `TAP <name> ×N` |

### 3.3 节奏与节奏分（`QUESTS.pace`）

| pace 项 | 值 | 含义 |
|---|---|---|
| UPGRADE | 0.45 | 升级类建议步长比例 |
| LEVEL | 0.87 | 等级目标 |
| FIX | 1.00 | 修复目标（基准） |
| CELLS | 0.50 | 单元填充 |
| FINISH | 0.85 | 完单 |
| SPEED | 0.57 | 提速 |
| INCOME | 0.70 | 增收 |
| UNLOCK | 0.90 | 解锁 |
| CLUSTER | 1.00 | 加簇 |
| `paceLate` | UPGRADE 1.05 / CELLS 0.95 / FINISH 0.95 | 后期修正 |
| `paceRampSec` | 2400 | 节奏爬坡窗口 |
| `paceLearn` | 0.35 | 学习率 |
| `staleSec` / `quickSec` / `labIdleSec` | 330 / 60 / 60 | 建议时效 |

其它关键参数：`target{firstSec:90, mainSec:270, rampSec:600}`、`hardMaxSec:345`、`minSec:20`、`afterShortSec:90`、`reactionSec:5`、`maxBuy:5`、`introGoals:1`、`introMinSec:45`、`unlockLevels:3`、`laterClusterSec:60`、`guards:true`、`usefulFrac:0.5`、`ribbonLock:0.4`、`heatMarginC:2`、`coolFixMarginC:3`、`rate{margin:{SPEED:0.92, INCOME:0.85}, minGain:1.1, lagSec:45, untilSec:1800}`、`tap{n:15, gap:4, score:0.8}`、`pauseSec:1.5`、`gapSec:10`、`maxChars:20`。

### 3.4 奖励公式

```
goalCash(goal, state):
  base = max(reward.minCash * (state.money || 1), ee(reward.cashSec * (state.income || 0)))
  若 goal.cost > 0 且 reward.spendCap > 0 → base = min(base, ee(reward.spendCap * goal.cost))
```

| reward 项 | 值 |
|---|---|
| `cashSec` | 10 |
| `minCash` | 0.5 |
| `spendCap` | 0.5（不超过该目标花费的一半） |
| `gemsEvery` | 6 |
| `gems` | 3 |

即：**每完成 6 个目标额外给 3 宝石**；现金奖励 = 10 秒收入与 0.5×minCash 取大，并被「目标花费 × 0.5」封顶。

### 3.5 对齐与轮换

- `align`：card 1.2 / against 0.3 / rate 0.35 / grid 0.2 / hint 2
- `rotation`：recent 3、perRecentType 0.4、sameCard 0.4、sameFamily 0.2、labGap 3
- 完成历史 `hist` 只保留 **6** 条
- `pill` 状态灯：THERMAL SHUTDOWN/THROTTLE、RUNNING HOT、POWER CAP、QUEUE OVERFLOW、MEMORY-BOUND、COMPUTE-BOUND、INGRESS-LIMITED、INGRESS-GATE、BALANCED、ONLINE、CARGO SHORT、BELT SLOW、ROCKETS LATE、PADS BUSY、GATE QUEUE、TRANSIT JAM、SEATS FULL、FEW GUESTS、ENTRANCE JAM、FOOD LINE、SHOP LINE、RESTROOM LINE、ARCADE LINE、PHOTO LINE、GAMES LINE

### 3.6 赛季任务（`config/season.js`，与 XP 绑定）

| 档位 | XP | 任务池 |
|---|---|---|
| quick | 20 | q_fix2 / q_buy5 / q_research1 / q_job1 / q_card3 / q_pack1(max 2) / q_arena2(from 3, max 8) / q_donate1(from 3, max 3) |
| steady | 30 | s_fix4 / s_buy8 / s_play5 / s_card5(max 20) / s_research2(max 8) / s_card2(max 4) / s_win2(max 6) / s_hack1(max 2) / s_lay15 / s_scan12 |
| big | 40 | b_job1(max 4) / b_earn8 / b_fix5 / b_research3(max 12) / b_gems30(max 60) / b_arena4(max 12) / b_hack2(max 3) |
| long | 40 | l_buy70 / l_fix55 / l_job7 / l_earn45 |
| video | 20 | v_video2 |
| weekly | 100（成对任务 150） | w_job6 / w_buy100 / w_fix20 / w_gems60 / w_cards6 / w_research6 / w_pack4 / w_play30 / w_moveup1 / w_video10 / w_quests5 / w_arena15 / w_donate6 / w_hack4 / w_cables2 / w_cities5 |

- 已下架池：`q_offline / q_daily / b_earn8`。
- 第 1 天特判：`day1Quests = {count:4, xp:45}`，避开 `offline/daily/earnMin/researchDone/mapLay/mapScan/mapCable/mapCity`。
- 刷新：**每天 1 次**（`refresh.perDay = 1`），通过激励广告重掷（`season_refresh` placement）；可手动 swap。
- 视频 XP：`adXp = {xp:10, perLevel:2/3, step:5, max:30, cap:3}`，每天最多 3 次。
- 签到：首签 `firstCheckInXp = 200`，之后 `checkInXp = 20`。
- 等级：`maxLevel = 30`，`xpPerLevel = 200`，买级 `levelGemPrice = 50` 宝石/级。
- 赛季：`days = 30`、`endingDay = 27`、`restartOnComplete = true`、`ramp{dayGrowth:0.04, stageGrowth:0.6, stageFrom:2, stageMax:7}`。
- 奖励轨：`free` / `pro` / `elite` 各 30 格（`config/season-rewards.js`），末格 pro = `gems25 + crewSenior + big`，elite = `gems150 + crewSenior×5 + boostSec7200 + frame + big`；bonusCrate `{free:{gems:2, boostSec:600}, pass:{pack:crewJunior}}`；价值标称 pro `+400%` / elite `+650%`（`services/season.js` 内置回落表为 `+500%` / `+800%`）；赛季框 `GOLDEN WINGS`。
- 现金奖励换算：`cashFloorPerMin = 30`（×`moneyScale`），与 `cashPerSec × 60` 取大。

---

## 4. Race（赛跑 / 竞速）—— `src/race.js` + `ZOOM.race`

仅在 chips/赛事世界线可用（`race.js` 在站点模式下不装载）。两种赛制：**cash（现金赛）** 与 **dist（距离赛）**。

### 4.1 赛程表（循环 4 轮）

| 轮次 | 类型 | 时长 |
|---|---|---|
| 1 | cash | 30 min |
| 2 | dist | 60 min |
| 3 | cash | 60 min |
| 4 | dist | 45 min |

- 解锁：`unlockRides = 3`（第 3 个设施后可开赛）。
- 首次延迟 `firstDelaySec = 60`；冷却 `cooldownSec = 180`。
- 赛程指针循环：`n = (n + 1) % schedule.length`。

### 4.2 名次奖励表（`ZOOM.race.rewards`）

| 名次 | 奖励 |
|---|---|
| 1 | `gems 20 + pack crewJunior` |
| 2 | `gems 12` |
| 3 | `gems 8` |
| 4 | `gems 4` |
| 5+ | `gems 2` |

### 4.3 数值参数全表

| 参数 | 值 | 含义 |
|---|---|---|
| `cashX` | 1 | 现金赛基准倍率 |
| `cashGrow` | `[0.9, 100, 0.03]` | 现金增长（底/拐点/斜率） |
| `cashLive` | 0.5 | 在线现金占比 |
| `cashLiveK` | `[0.25, 20]` | 在线现金参数 |
| `distX` | 1.05 | 距离赛倍率 |
| `botTarget` | `[1.02, 0.90, 0.78, 0.62]` | 4 个 bot 的目标速度系数（逐个 ±0.04 抖动） |
| `botGap` | `[0.06, -0.02, -0.10, -0.18]` | 4 个 bot 的初始位差（±0.015） |
| `botStretch` | `[0.9, 0.75, 0.6]` | bot 拉伸系数 |
| `botChase` | 1.3 | 追击系数 |
| `inactiveSpeed` | 0.35 | 玩家离线时的速度衰减 |
| `activePressure` | 0.95 | 玩家活跃时的压迫强度 |
| `inactivePressure` | 0.22 | 玩家离线时的压迫强度 |
| `antiStomp` | 1.75 | 防碾压（不让玩家被 bot 无限压制） |
| `pityAfter` | 2 | 连败 2 次后触发补偿 |
| `pityStep` | 0.08 | 每次补偿 +0.08 |
| `pityMax` | 0.24 | 补偿上限 0.24 |

### 4.4 赛跑过程

- 4 段赛程 UI（`.rs` 为 4 列网格），每段显示名次、头像、进度条。
- bot 每段按 `tg = t * rand(target-0.04, target+0.04)` 生成目标速度，`spd = tg / dur * rand(0.9, 1.1)`。
- 玩家离线时 `iw`（inactive window）以 `/90` 速率衰减，活跃时以 `/180` 速率回升；`c = 1 - iw` 决定压迫强度插值。
- 「防碾压」：`h = clamp((o - k - u*0.08) / (u*0.22), 1, antiStomp)`，限制 bot 的相对碾压幅度。
- 现金赛文案：「Launch income and offline earnings count.」；距离赛：「Every rocket you launch adds the height it reaches.」
- 埋点：`race_start{kind, minutes, stage, pity}`、`race_end{kind, place, minutes, vs_target}`、`race_claim{kind, place, gems, pack}`。

---

## 5. Cup（奖杯赛 / 联赛杯）—— `src/cup/core.js` + `src/cup/cup.js`

`src/cup/core.js` 是纯函数模块（可 `module.exports`），`src/cup/cup.js` 是 UI 与云端房间编排。

### 5.1 时间基准

| 项 | 值 |
|---|---|
| `WEEK_ZERO` | `Date.UTC(2026, 0, 5, 7)`（2026-01-05 周一 07:00 UTC） |
| `WEEK_MS` | 604800000（7 天） |
| 赛季长度 `SEASON_WEEKS` | **4 周** |
| `weekOf(t)` | `floor((t - WEEK_ZERO) / WEEK_MS)` |
| `seasonOf(t)` | `floor(t / 4)`；`seasonWeek(t) = t % 4` |

### 5.2 房间与晋级

| 项 | 值 |
|---|---|
| `SEATS` | **30** 座/房间 |
| `UP` | 前 **12** 名晋级 |
| `MIN_RACES_UP` | 至少跑 **2** 场才晋级（`move = place<=12 && races>=2 && league<6`） |
| `PLATE_RACES` | **2** 场（保住「护盘」所需场次） |

### 5.3 段位（联赛）表

| 段位 | id | 颜色 | 周奖励宝石基数 `gems` | 每场基准分 `ppr` | 护盘加成 `plate` |
|---|---|---|---|---|---|
| 0 | CADET | #8aa0b8 | 8 | 33 | 0 |
| 1 | PILOT | #63d3dc | 10 | 35 | +1% |
| 2 | FLIGHT LEAD | #58d6ff | 12 | 37 | +2% |
| 3 | CAPTAIN | #46e08a | 15 | 39 | +3% |
| 4 | COMMANDER | #e9b949 | 18 | 41 | +4% |
| 5 | DIRECTOR | #ff9a5a | 22 | 43 | +5% |
| 6 | LEGEND | #c58cff | 26 | 45 | +6% |

- 缺席降段：`afterAbsence(league, hadRace>0) = max(0, league - 1)`。
- 护盘（plate）：`plateOf(t) = t.races >= 2 ? LEAGUES[league].plate : 0`，护盘在下周提供**收入加成**（UI 显示 `+X% INCOME`），并需每周跑满 2 场才保留；晋级到更高段位后按新段位的 plate 计。

### 5.4 单场积分

```
racePoints(place, gapSec) = {
  base  = PLACE_PTS[place],                 // PLACE_PTS = [50, 38, 28, 20, 14]
  bonus = clamp(round((gapSec - 0.5) * 20), 0, 15)   // MARGIN = {from:0.5, per:20, max:15}
  total = base + bonus
}
```

- 单场上限 `MAX_RACE_PTS = 50 + 15 = 65`。
- 差距上限 `RACE_GAP_SEC = 1500`（25 分钟）。
- 每日场次上限 `RACES_PER_DAY = 50`；座位校验 `seatPossible`：`0 ≤ pts ≤ 65 × races` 且 `races ≤ 50 × 已过天数`。

### 5.5 赛季积分与名次带

```
SEASON_PLACE = [[1,10], [3,7], [12,5], [20,3], [30,1]]
seasonPoints(league, place, races) = round( base(place) * (1 + 0.25 * league) )   // SEASON_LEAGUE = 0.25
```

UI 名次带：`1ST` / `2-3` / `4-12` / `13-20` / `21-30`；段位越高每周积分越高（×1.00 → ×2.50）。

### 5.6 赛季星级（跨赛季保留的铭牌）

| 星 | 名称 | 赛季积分门槛 | 奖励 |
|---|---|---|---|
| 1 | BRONZE | 12 | gems 10 |
| 2 | SILVER | 30 | gems 25 |
| 3 | GOLD | 60 | gems 50 + pack crewJunior |

`starOf(pts)` = 已达成的里程碑数；赛季结束后 `seasonAfter` 把该星写到玩家名字旁，并**持续一整个赛季**。

### 5.7 周内里程碑（每周积分进度条）

| 积分 | 宝石 |
|---|---|
| 40 | 3 |
| 110 | 5 |
| 200 | 8 |
| 320 | 10 |
| 480 | 15 |

### 5.8 名次奖金（`prizeOf`）

系数：第 1 名 **1.0**；2–3 名 **0.7**；4–12 名 **0.45**；13–20 名 **0.25**；21 名以后 **0.15**。
奖金 = `round(LEAGUES[league].gems × 系数)`，最少 1 宝石。可通过激励广告 **×2**（`cup_prize_x2`）。

### 5.9 机器人与房间生成

| 项 | 值 |
|---|---|
| `BOT.topRaces` | 13 |
| `BOT.shape` | 2.4 |
| `BOT.leagueRaces` | 0.12（段位越高 bot 场次越多） |
| `BOT.jitter` | 0.15 |
| bot 场次 | `max(1, round((1 + 13*(1-i)^2.4) * (1 + 0.12*league)))`，`i = (rank+0.5)/30` |
| bot 总分 | `round(races * ppr * (1 - 0.15 + 0.3*rand))` |
| bot 节奏 | `pace = 0.8 + 0.45*rand` |
| bot 优势等级 x | 0–3，分布由 rand 阈值决定（<.04→3, <.15→2, <.5→1, 否则 0） |
| 座位强度排序 | `strengthOrder(seed)`：对 `seed:i` 做 FNV-1a 变体哈希排序（`hash32`） |
| 房间进度 | `roomFrac = clamp((now - weekStart)/WEEK_MS, 0, 1)`；`roomScale = max(0.4, (ends - start)/WEEK_MS)` |
| bot 已有进度 | `p = round(total * scale * frac^pace)`，`r = min(races, floor(races * scale * frac^pace + 0.35))` |

### 5.10 姓名规则

- 合法：3–16 字符，`^[A-Za-z0-9_-]+( [A-Za-z0-9_-]+)*$`；过滤 25 个脏词（asshole / bastard / bitch / chuj / cunt / dziwka / faggot / fuck / hitler / jebac / jebany / kurwa / kutas / nazi / nigg / pedo / penis / pizda / pussy / shit / skurwysyn / slut / vagina / whore）。
- 默认名：`"Pilot-" + (hash32(uid) % 900 + 1000)`。
- 随机名：16 个音节前缀 × 12 个主题词，按 5 档概率生成。

### 5.11 周结算与埋点

- `weekEnd()`：把房间归档（`id = "w-1_l_0"`），结算上周（`last = {w, room, paid, v}`），清空当周状态。
- 埋点：`cup_join{league, week_day, seats}`（`week_day` 0–6，自周一 07:00 UTC 起算）、`cup_points{points, place, total, races, league, first}`、`cup_milestone{index 1-5}`、`cup_prize{place, league, gems, x2, move, races, plate, season_pts, star_gems}`、`cup_view{league, place, seated, last, tab}`。
- 远程开关：`cup_enabled`、`cup_plate_enabled`。

---

## 6. Vault（金库 / 存档槽）—— `src/vault.js`

「金库」= **本地存档槽 + 云同步 + 完整性校验**层（`OC.vault`）。

### 6.1 五个槽位（`SLOTS`）

| key | 用途 |
|---|---|
| `save` | 主存档（primary） |
| `save_bak` | 备份（backup） |
| `save_corrupt` | 损坏存档隔离区 |
| `save_pre_cloud` | 上云前快照 |
| `save_local_corrupt` | 本地损坏存档隔离区 |

- 命名空间前缀 `oc.vault.`；世代标记 `cloud.gen`；IAP 交付标记 `launchpad.iap.delivered`。
- 常量：`B = 1`（版本）、`L = 5`（槽位数）、`ot = 750`（防抖 ms）、`st = 3`、`at = 20`、`ct = 60000`（自动落盘 60s）。

### 6.2 备份节奏

`backupEvery` 取 `OC.CONFIG.firebase.cloud.backupEvery`，默认 **8**（每 8 次落盘产生一次备份），并强制 `max(1, floor(...))`。

### 6.3 完整性

- `sha256(text)` 走 `crypto.subtle.digest("SHA-256")`；`byteLength` 记录字节数。
- 写入后 **回读校验**（read-back），不一致即判定失败并触发 purge；`keepPreCloud` 在上云前保留快照。
- `valid / fresh / brokenSave / localText / parkLocal` 负责判定与隔离。
- 事件钩子：`visibilitychange`、`pagehide` 时立即 flush；`onPersist` 抛错会被捕获并记录 `[vault] persist failed`。

### 6.4 附加

- `mergeEntitlements`：合并 IAP 权益（`meta.ent`），`careerFell`：检测「职业倒退」异常。
- 外部存储适配器 `OCNative.prefs`（Android SharedPreferences 桥）；安装 ID 使用 32 字符表 `abcdefghijklmnopqrstuvwxyz0123456789`，缺失时为 `unknown-install`。
- `firebas e` 版服务在 `services/vault-firebase.js`。

---

## 7. Expand（扩建 / 加速）—— `src/expand.js`

| 项 | 公式 / 值 |
|---|---|
| 扩建耗时 | `A(index) = ZOOM.venueExpandSec[tier][index-1] × V()`，`V()` = `venue_expand_mult`（clamp 0–10，默认 **1**，远程 `venue_expand_mult`） |
| 扩建倍率 | `venue_expand_mult` 默认 1；建造倍率 `venue_build_mult` 默认 1 |
| 跳过广告的宝石消耗 | `skipGems(sec) = max(1, ceil(sec / 60) × (META.research.skipGemsPerMin || 1))` → **每剩余 1 分钟 1 宝石** |
| 广告可削减秒数 | `X(sec) = min(sec, max(1800, 1800), max(1800, 0.25×sec))` → 实际 `min(sec, 1800)`；参数：`certificate_ad_cut_min=30`（分）、`certificate_ad_cut_share=0.25`、`certificate_ad_cut_max=30`（分） |
| 每建造广告次数上限 | `certificate_ad_per_build = 4`（`floor`） |
| 双击确认窗口 | `z = 4` 秒；确认后冷却 `W = 0.18` 秒 |
| 建造顺序 | venue 模式 `["food","extra"]`；rocket/tabs 模式 `["extra","food"]` |

---

## 8. Duo（双屏布局）—— `src/duo.js`

不是数值系统，是响应式布局适配：

| 模式 | 判定 | 行为 |
|---|---|---|
| `phone` | 默认 / latch 关闭 / 粗指针 | 单屏 |
| `fill` | 宽 > 480 | 填充式 |
| `pages` | 宽 ≥ 700 且 高 > 宽×1.15 | 双页并排，宽屏额外挂载 `clients` 面板 |

- 判定来源：localStorage `oc.latch.duo`（`on`/`off`）与 `matchMedia("(pointer: coarse)")`。
- 切换时更新 `<html>` 的 `duo-pages` / `duo-fill` class，并每 1s 复查（`pages` 模式）。

---

## 9. Pace（节奏自平衡）—— `src/pace.js` / `src/pace7.js`

### 9.1 pace.js（通用）

| 项 | 值 |
|---|---|
| 远程键 | `pace_par_min`（每日目标活跃分钟，remote-defaults 默认 **0**） |
| 指数 `x` | 0.5 |
| `paceX` 上限 `l` | **3**（下限 1） |
| 更新周期 | **60 秒** |
| 单次最大漂移 `f` | **1%** |

```
target = clamp( (par / max(actualMinPerDay, 0.01)) ^ 0.5 , 1, 3 )     // 仅当 par>0 且已过 ≥1 天
paceX ← 在线：向 target 缓动，每步不超过 ±1%；离线：直接取 target
```
`paceX` 作为乘子挂在收入 / 服务 / 时间三个函数上（`Nu`、`Gu`、`Pu`）。状态：`{x, target, par, days, minPerDay, live}`。

### 9.2 pace7.js（5nm/7nm 调速，仅 chips 模式）

| 远程键 | 默认 | 允许区间 | 作用 |
|---|---|---|---|
| `pace_7nm_job_mult` | 1 | [0.1, 5] | 合同（`p===1`）收益倍率 |
| `pace_7nm_price_mult` | 1 | [0.1, 5] | tier1 升级 baseCost 与 units.price.base 倍率 |
| `build_5nm_sec` | **600**（10 分钟） | [60, 86400] | 5nm 建造耗时（倍率 = 值/600） |
| `build_5nm_income_mult` | 1 | [0.1, 20] | 收入倍率 |

`jobOf(netId)` 仅对 `p===1` 且非教程的合同生效；`startJob` 把当时的 job 倍率写入存档 `jm`。

---

## 10. Tiers：BOARD 与 PROCESS —— `src/tiers/{board,process}.js`

### 10.1 BOARD（tier 2，`src/tiers/board.js`）

- `OCG.registerTier(2, {id:"board", scene:"chip", tabs:["compute","thermal","ingress"]})`。
- 基础配置：名称 `BOARD`、rig `BOARD-01`、`maxUnits = 4`（4 张 GPU）、单位词 `GPU`、槽位词 `SOCKETS`。
- 4 个页签：`COMPUTE`（cores / clock / gpuNext）、`THERMAL`（cooling / power / moveUp）、`INGRESS`（uplink / memory / moveUp）、`GPUS`（gpu2/gpu3/gpu4，按 `gpusShown()` 显示）。
- 6 个升级槽：`clock`、`cooling`、`power`、`uplink`、`memory`、`unit2`。
- 标签映射：`uplink→NIC`、`cores→GPU CORES`、`clock→GPU GEN`、`memory→VRAM`、`cooling→AIRFLOW`、`power→PSU`、`unit→+ GPU`。
- 状态标签：`st.gate=NIC`、`st.tok=HOST CPU`、`st.queue=VRAM`、`st.mem=VRAM`、`st.clock=GEN`、`st.cool=CASE FANS`、`st.power=PSU`。
- 布局：`colGap 6`、`qPitch 7`、`qRows 4`、`cardPad 4`、`fans 8`。
- 当 tier2 且未购买 `moveUp` 时，`gpuNext` 自动替换为 `moveUp`。

### 10.2 PROCESS（`src/tiers/process.js`，芯片工艺链）

**工艺（LOOKS）按 tier**：

| tier | 工艺 | 冷却 | HBM | 相数 | 起始相数 | mood 色 | 形态 |
|---|---|---|---|---|---|---|---|
| 2 | 5nm | LIQUID（液冷） | HBM3 | 12 | 3 | 4029439 | — |
| 3 | 3nm | IMMERSION（浸没） | HBM3E | 16 | 5 | 10513407 | compact |
| 4 | 2nm | CRYO（低温） | HBM4 | 16 | 7 | 9431295 | compact |

**三个可购买模块**：

| 模块 | 解锁 tier | unlock | price | growth | 关键参数 |
|---|---|---|---|---|---|
| NPU | 2 | 50 | 30 | 1.3 | speed 6、cap 0.75、offStep 0.04、watts 0.25、share0 0.25、cells 24；「Tensor work at ¼ the watts」 |
| BRIDGE | 3 | 50 | 40 | 1.3 | speed 6、prem 2、share0 0.30、chips 2、full 0.98；「Big models span the chiplets. They pay ×3」 |
| BOOST | 4 | 50 | 40 | 1.32 | b0 0.15、step 0.015、max 0.60、stopC 75、resumeC 70、ramp 1、wave 2、mean 1.15、pay 1.1；「BOOST sprints the clock」 |

**过程参数（PROC）**：`needSec 6`、`needBuys 3`、`fixSec 45`、`levelGrowth 0.006`、`demandExp 0.9`、`emaSec 3`。

**REACTOR（自有电站）**：`tiers [3,4]`、`unlock 60`、`price 45`、`growth 1.3`、`w0 120`（W）、`wX 1.08`、parts 8；
`cost(level) = w0 × level × wX^(level-1)`；解锁价 = `60 × rM(tier)`。

**状态标签**：COMPUTE-BOUND / MEMORY-BOUND / QUEUE OVERFLOW / POWER CAP / INGRESS-LIMITED / BALANCED / THERMAL THROTTLE / THERMAL SHUTDOWN / needs UPLINK / queue empty / low memory / too hot / needs 2 clusters。

---

## 11. Daily Rewards（每日登录奖励）—— `config/daily-rewards.js` + `services/daily-rewards.js` + `screens/daily.js`

### 11.1 7 日循环奖励（`CONFIG.dailyRewards.week`）

| 天 | 奖励 |
|---|---|
| 1 | gems 5 |
| 2 | gems 15 |
| 3 | pack crewJunior ×1 |
| 4 | boostSec 900（15 分钟） |
| 5 | gems 5 |
| 6 | pack crewJunior ×1 |
| 7 | gems 15 + boostSec 1800 + pack crewSenior ×1 |

### 11.2 里程碑

| 天 | 奖励 |
|---|---|
| 10 | gems 20 |
| 20 | gems 30 |
| 28 | gems 50 + boostSec 3600 |

### 11.3 进度条与宽限

| 项 | 值 |
|---|---|
| `barDays` | **28** 天一轮（进度条长度） |
| `graceDays` | **1** 天宽限（漏签后仍算连续） |
| `cashFloorPerMin` | **30**（现金换算下限，× `moneyScale`，与 `cashPerSec×60` 取大） |
| `day` 状态 | `claimed` / `today` / `upcoming` |
| 「大赏」判定 | `day % 7 === 0` 或 `day === barDays` |
| 状态字段 | `{day, lap, lastDay, lastAt, claims, best}`；`lap` 记录第几圈（每次 28 天 +1） |
| 连续天数 | `streak = (lap - 1) * barDays + barDay` |

### 11.4 倍倍奖励

- `daily_double_enabled` 开启且广告可用时，可看激励广告把当日奖励翻倍（placement `daily_double`）。
- 每日 UI（`screens/daily.js`）：`DAY n · LAP m`、`STREAK`、`CLAIM`、`NEXT`；按钮 aria-label：`Daily rewards, day n, a reward is waiting` / `…, claimed today`。
- 远程开关：`daily_rewards_enabled`（默认 true）、`daily_popup_install_min = 8`（安装满 8 分钟才允许弹窗）、`daily_double_enabled`（默认 true）。

---

## 12. FTUE（新手引导）—— `config/ftue.js`

### 12.1 步骤表（30 步，index 10 → 370）

| index | id | phase | 触发条件 |
|---|---|---|---|
| 10 | first_screen_rendered | boot | 信号 `rendered` |
| 15 | cargo_built | core | buy `extraBuild` level ≥ 2 |
| 20 | first_checkin_buy | core | buy `checkSpeed` |
| 30 | seating_shown | core | unlock reveal `seatSpeed` |
| 40 | seating_unlock | core | unlock paid `seatSpeed` |
| 70 | instant_checkin_shown | gate | unlock reveal `checkInstant` |
| 80 | instant_checkin_unlock | gate | unlock paid `checkInstant` |
| 126 | seat_income_shown | seating | unlock reveal `seatPay` |
| 128 | seat_income_unlock | seating | unlock paid `seatPay` |
| 130 | first_booking_done | bookings | 事件 `job` + `jobsDone ≥ 1` |
| 135 | food_stand_built | stands | buy `foodBuild` level ≥ 2 |
| 138 | milestone_bar_seen | meta | 里程碑条首次展示 |
| 140 | first_research_open | meta | 打开 screen `lab` |
| 150 | first_research | meta | research start 或 modifiers + `researchLevels ≥ 1` |
| 160 | ride_2 | growth | unlock unit2（tier1 units ≥ 2） |
| 165 | ride_3 | growth | unlock unit3（tier1 units ≥ 3） |
| 170 | venue_bookings_done | bookings | job index 4 且 tier1 jobIndex ≥ 5 或 tier ≥ 2 |
| 175 | second_stand_built | stands | buy `extraBuild` level ≥ 2 |
| 190 | ftue_complete | completion | net install n=2 + `chipStage ≥ 2` |
| 200 | first_offline_claim | return | `welcome:claimed` 且 `outcome.claimed` |
| 210 | first_rewarded_ad | ad | `ads:rewarded` 且 `result.rewarded` |
| 220 | first_shop_open | meta | screen `shop` |
| 230 | first_profile_open | meta | screen `profile` |
| 235 | first_iap | shop | `iap:purchased` |
| 240 | first_booking_start | board | net action `start` |
| 260 | venue_2_open | board | net install n=2 |
| 270 | first_card_pack | meta | cards action `open` |
| 290 | venue_3_open | board | net install n=3 |
| 300 | franchise_revealed | prestige | prestige action `reveal` |
| 310 | first_franchise | prestige | prestige action `train` run=1 |
| 330 | venue_4_open | board | net install n=4 |
| 340 | theme_park_complete | board | net action `complete` goal=true |
| 350 | second_franchise | prestige | prestige action `train` run=2 |
| 360 | rocket_2_unlocked | rockets | altitude milestone `station` |
| 370 | rocket_2_flown | rockets | research action `fly` |

### 12.2 教练提示（`coaches`，6 条）

| id | 区间 | 目标 | 延迟 | 过期 | 文案 |
|---|---|---|---|---|---|
| coach_cargo_build | after first_screen_rendered → until cargo_built | `card:extraBuild` | 0s | 40s | "Build CARGO to load your rockets."（fallback: 打开 CARGO 页签） |
| coach_milestone | after cargo_built → until first_research_open | `altbar` | 2s | 20s | "Fly higher to break milestones. Each one adds income for good." |
| coach_lab | after milestone_bar_seen → until first_research_open | `nav:lab` | 1s | ∞（1/0） | "Upgrade your rocket in R&D to fly higher. Tap R&D." |
| coach_research | after first_research_open → until first_research | `lab:pick` | 1s | ∞ | "Upgrade the rocket to reach the next milestone. Your first research is free." |
| coach_rocket_lab | after rocket_2_unlocked → until rocket_2_flown | `nav:lab` | 0s | ∞ | "New rocket unlocked! Open R&D to fly it." |
| coach_rocket_fly | after rocket_2_unlocked → until rocket_2_flown | `lab:rkfly` | 0s | ∞ | "KESTREL has its own upgrades and goes much higher. Fly it!" |

### 12.3 远程开关

`ftue_enabled`（true）、`ftue_coach_enabled`（true）、`ftue_window_active_min`（90）、`ftue_heartbeat_sec`（20）。
埋点：`ftue_step{step, step_index, phase}`、`ftue_prompt`。

---

## 13. First Week（首周任务板）—— `src/first-week/ui.js` + `src/first-week/keep.js`

### 13.1 激活条件

1. `fw_enabled`（默认 true）；
2. 安装时间 ≤ **2 天**（`now - installedAt <= 2×864e5`）；
3. `flags.tutDone === true`；
4. 已升级项目数 ≥ **2**（`sum(level-1) >= 2`）；
5. 不在 holdout 组（`fw_holdout_pct` 默认 **0**；`b < holdout` → 组 `h`，对用户隐藏；否则组 `o`）。

### 13.2 13 个任务（`p`）

| id | 解锁日 | 计数键 `k` | 次数 `n` | 文案 | 积分 |
|---|---|---|---|---|---|
| cg | 1 | cargo | 1 | BUILD CARGO | 5 |
| lp | 1 | pad | 1 | BUILD THE LANDING PAD | 5 |
| r1 | 1 | research | 1 | FINISH YOUR FIRST RESEARCH | 5 |
| d1 | 1 | daily | 1 | CLAIM A DAILY REWARD | 5 |
| m1 | 2 | milestone | 1 | BREAK YOUR FIRST RANGE MILESTONE | 10 |
| pk1 | 2 | pack | 1 | OPEN YOUR FIRST CREW PACK | 10 |
| s2 | 3 | site | 2 | OPEN LAUNCH SITE 2 | 20 |
| ra1 | 4 | race | 1 | FINISH YOUR FIRST RACE | 20 |
| rk2 | 4 | rocket | 2 | ACQUIRE A NEW ROCKET | 20 |
| s3 | 5 | site | 3 | OPEN LAUNCH SITE 3 | 20 |
| ex1 | 5 | exp | 1 | SEND YOUR FIRST EXPEDITION | 20 |
| s4 | 6 | site | 4 | OPEN LAUNCH SITE 4 | 20 |
| moon | 7 | moon | 1 | REACH THE MOON MILESTONE | 20 |

积分规则：`pts = round(20 / 当天任务数)`（`nt = 20`），总分 **140**。

### 13.3 7 个每日宝箱（`h`）

| 日 | 积分门槛 `pts = 20×day` | 奖励 |
|---|---|---|
| 1 | 20 | gems 10 |
| 2 | 40 | pack crewJunior ×1 |
| 3 | 60 | gems 20 |
| 4 | 80 | pack crewJunior ×2 |
| 5 | 100 | gems 30 |
| 6 | 120 | gems 40 |
| 7 | 140 | pack crewSenior ×1 + ★（star） |

### 13.4 规则细节

- 每天最多显示 **3** 个未领取任务（`Dt = 3`）。
- 任务现金奖励：`lt(minutes)`，`minutes` = day1→1、day2→2、其余→**3**；实际金额 = `cashPerSec × minutes × 60`，无收入时回退 `floor(30 × minutes × moneyScale)`。
- 任务计数来源：统计接口 `hi{site, research, milestone, pack, cargo, pad, rocket, daily, moon}`；`race/exp/daily` 通过 analytics 事件计数（`race_end` / `expedition_send` / `daily_reward_claim`）。
- 天数 `day = floor((now - st) / 864e5) + 1`，最多展示 7 天。
- 全部完成 → 结算弹窗「FIRST WEEK COMPLETE / MISSION ACCOMPLISHED」。
- 埋点：`fw_open{from}`、`fw_task{id, day, pts}`、`fw_chest{i, pts, day, tasks_open, to_claim, next_min}`、`fw_claim{id, day, task_day, pts, cash}`、`fw_complete{cash, day}`、`fw_go{kind}`、`fw_go_locked{kind}`。
- `src/first-week/keep.js` 只是一层存档包装：在 `wu`（存档保存）钩子里把 `t.fw` 深拷贝进存档，防止状态被原地修改。

---

## 14. Leaderboards 与 Profile（进度相关部分）

### 14.1 榜单（`screens/leaderboards.js` + `config/social.js`）

| 项 | 值 |
|---|---|
| 作用域 | `global` / `country` |
| 周期 | `week` / `season` / `all` |
| 指标 | `revenue` / `km` / `bench`（社交默认 metric = `bench`，label `RANGE`） |
| 榜单容量 | **100** |
| 模拟数据 | seed `20261008`、size **2400**、epoch `2026-10-01`、日增 **+18%** |
| 缓存 | `leaderboard_cache_sec = 300` |
| 提交门槛 | `score_submit_min_sec = 300`（安装满 5 分钟才允许上榜） |
| 百分位 | `myRank == null ? 101 : max(1, ceil(myRank / total × 100))` |

### 14.2 Profile（`screens/profile.js`）

展示三个名次：`posBench`（bench）、`posRevenue`（revenue）、`posKm`（km）。
数字格式：现金用现金格式化、距离用 `a.leaderboards.kmFmt`、其余用数值 + 后缀。

---

## 15. 远程开关速查（`config/remote-defaults.js`，与本子系统相关）

| 键 | 默认 | 含义 |
|---|---|---|
| `daily_rewards_enabled` | true | 每日奖励 |
| `daily_popup_install_min` | 8 | 弹窗最小安装分钟 |
| `daily_double_enabled` | true | 每日奖励看广告翻倍 |
| `ftue_enabled` / `ftue_coach_enabled` | true | 新手引导与教练 |
| `ftue_window_active_min` / `ftue_heartbeat_sec` | 90 / 20 | 引导活跃窗口 / 心跳 |
| `leaderboards_enabled` | true | 榜单 |
| `leaderboard_cache_sec` / `score_submit_min_sec` | 300 / 300 | 缓存 / 提交门槛 |
| `cup_enabled` / `cup_plate_enabled` | true | 奖杯赛 / 护盘 |
| `ladder_enabled` | true | 阶梯礼包 |
| `ladder_hours` / `ladder_shows` / `ladder_rest_hours` / `ladder_delay_min` / `ladder_gems_below` / `ladder_wait_hours` | 72 / 2 / 12 / 10 / 150 / 12 | 阶梯礼包时序 |
| `fw_enabled` / `fw_holdout_pct` | true / 0 | 首周活动 |
| `train_bonus_pct` / `train_params_exp` / `train_min_gain_pct` / `train_plain_delay_ms` | 10 / 0 / 400 / 1500 | 转生训练 |
| `season_pass_enabled` / `season_unlock_tier` / `season_level_gem_price` / `season_ad_xp_cap` / `season_purchase_enabled` | true / 2 / 50 / 3 / true | 赛季 |
| `pace_par_min` | 0 | 每日目标活跃分钟 |
| `pace_7nm_job_mult` / `pace_7nm_price_mult` / `build_5nm_sec` / `build_5nm_income_mult` | 1 / 1 / 600 / 1 | 7nm 调速 |
| `venue_build_mult` / `venue_expand_mult` | 1 / 1 | 建造 / 扩建倍率 |
| `certificate_ad_cut_min` / `certificate_ad_cut_share` / `certificate_ad_cut_max` / `certificate_ad_per_build` | 30 / 0.25 / 30 / 4 | 扩建广告 |

---

## 16. 结论性要点

1. **两条世界线**：`OCG.ladder = chips | sites`；不存在 ZOO/LOOP 主题，真实主题为 `themepark/entertainment/waterworld` 与 `EARTH/MOON/MARS`。
2. **tier = 1 场馆 / 2 板 / 3 机架**；chips 模式按主题再展开成 tier 2..n，板级门槛是「到达 MOON/MARS 轨道 + 建造指定 stage」。
3. **Prestige**（声望/转生）收益 = `floor(pend × paramsMult)`；chips 走幂曲线 `k·(x/base)^exp`（k=25、exp=1/4）；重置现金/升级/站点，保留 R&D、crew、gems、记录。
4. **Prestige 条目 7 件**，每级 0.10–0.25，成本成长 1.4–1.6；HEAD START 最多 +2 起始站点。
5. **Ladder** 是两档限时商店 Offer（3×/4× VALUE，$19.99/$49.99），72 小时窗口、最多弹 2 次、间隔 12 小时、首弹需 10 分钟且 ≥150 宝石。
6. **Cup** 每周 30 座 12 晋级、7 段位、4 周一赛季；单场积分 = 名次分 50/38/28/20/14 + 差距最多 15；赛季 ×(1+0.25×段位)；星级 BRONZE 12 / SILVER 30 / GOLD 60。
7. **Race** 每轮现金/距离交替（30/60/60/45 分钟），名次奖励 20 宝石+1 精英包 → 2 宝石；连败 2 次起每次 +0.08，上限 +0.24。
8. **Vault** 是 5 槽存档 + SHA-256 回读校验 + 60 秒自动落盘 + 每 8 次一份备份。
9. **Daily**：7 日循环 + 第 10/20/28 天里程碑，进度条 28 天、宽限 1 天，现金按每分钟 ≥30 结算。
10. **FTUE** 30 步 / 6 条教练提示；**First Week** 13 任务 / 7 宝箱 / 140 分，安装 2 天内且已升 2 项才触发。
11. **quests.js** 其实是教练建议系统，14 种目标类型，现金封顶为目标花费 ×0.5，每 6 次给 3 宝石。
12. **pace / pace7** 是服务器驱动的节奏自平衡与建造/合同调速，`paceX ∈ [1,3]`，7nm 默认 600 秒建造、合同/价格倍率区间 [0.1,5]。

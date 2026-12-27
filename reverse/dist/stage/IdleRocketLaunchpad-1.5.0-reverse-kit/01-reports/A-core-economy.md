# A · 核心循环与经济系统 技术说明

> 目标：还原 Android 端 Capacitor Web 游戏（PixiJS 渲染 + Firebase 后端）的**主循环**与**经济系统**。
> 分析根目录：`irl/main/assets/public`（`src/*.js` 已压缩为单行，标识符混淆为短名，常量与字符串字面量完整）。
> 版本：`1.5.0 (19)` / commit `e57479d` / channel `store`（`src/build-info.js`）。
> 本文所有公式均按源码逐字还原，数值取自 `src/config.js`(`ZOOM`/`aS`/`eS`/`oS`/`sS`)、`src/meta.js`(`OC.META`)、`src/game.js`、`src/sim.js`、`src/venue/sim.js`、`src/main.js`。

---

## 0. 分层速览

| 层 | 文件 | 职责 |
|---|---|---|
| 壳/循环 | `src/main.js` | `requestAnimationFrame` 驱动、固定步长 tick、存档、离线结算、可见性/时钟跳变 |
| 玩法状态 | `src/game.js` | 全局状态 `el`、经济重算 `Tu()`、合同系统、离线结算 `runOffline()`、跨层迁移 `moveUp()` |
| 场馆模拟 | `src/venue/sim.js` (`zh`) | Tier1「CAROUSEL」客流/看台/摊位模型 |
| 计算板模拟 | `src/sim.js` (`VM`/`zh`) | Tier2–5 GPU/板级：令牌桶、显存带宽、功耗/散热、429/504 惩罚 |
| 配置 | `src/config.js` | `ZOOM`（全局常量）、`aS`（场馆基准）、`eS`（板级基准）、`oS`（目标阶梯）、`sS`（单位规格） |
| 元数据 | `src/meta.js` | `OC.META`：合同、客户端、研究、声望、商店、广告配置 |
| 元持久化 | `src/game.js` `vu()/wu()` | `el.meta` = `{gems, mods, ent, boosts, settings, flags, userId}` |
| 时钟 | `src/clock.js` | `OC.clock`：`now()`、网络授时、跳变检测 |
| 网络门控 | `src/netgate.js` | 断网遮罩、阻断逻辑 |
| 存储 | `src/save.js`, `src/save-ns.js` | `localStorage["launchpad.save.v4"]`、旧 key 迁移 |
| 增益 | `src/boosts.js` | 4 类临时增益、广告/礼包计时、远端配置开关 |
| 性能 | `src/power.js` | 画质档、电量/热状态、FPS 降级 |
| 节奏 | `src/pace.js`, `src/pace7.js` | 在线时长驱动的收益倍率（chips 阶梯） |
| 副货币 | `src/compute.js` | "CREDITS"（研究点）产出公式 |
| 榜单 | `src/bench.js` | POPULARITY 评分 |

**两种 ladder（阶梯）模式**：`src/tiers/chips.js` 顶部决定 `OCG.ladder = (URL ?oc_ladder= | localStorage oc.latch.ladder) === "sites" ? "sites" : "chips"`，**默认 `chips`**。`chips` 模式下 Tier2..N 全部是 Tier1 场馆的克隆（`scale:30, wattScale:1`），并启用「舰队」后台收益；`sites` 模式才是 Tier1 场馆 → Tier2 BOARD → Tier3 RACK → Tier4 ROW → Tier5 HALL 的站点阶梯。

---

## 1. 主循环（`src/main.js`）

### 1.1 启动流程 `GS()`

1. `load()` 读存档（`launchpad.save.v4`，失败回退 `v3`）。
2. 恢复：`el.tier / el.job / el.servedTotal / el.incBuf / el.srvBuf / el.isNew / el.sel / el.lifeBase / el.tab / el.lastStep / el.unitGhost / el.reach / el.claim / el.carry / el.prevRig / el.ladder`。
3. 画质选择：`location.hash` 含 `low`/`high`，否则按 `hardwareConcurrency<=4 || deviceMemory<=3` 自动降到 `low`。
4. 离线时长 `s = (OC.clock.now() - savedAt)/1000`（**单位：秒**，`clock.now()` 返回毫秒）。

### 1.2 RAF 主函数

```
a = min(0.25, max(0, (now - last)/1000))     // 单帧最大补偿 0.25s
n += a * SPEED                                // SPEED = dev 面板倍速（1/4/16），默认 1
if (Zp())  n = 0                              // 暂停
if (OC.netGate.blocked()) n = 0               // 断网阻断：模拟完全停摆
while (n >= xS && k < 400) { tick(m); n -= xS; k++ }
if (k >= 400) n = 0                           // 追帧上限 400 tick/帧
```

- `xS = 1/20 = 0.05s`（固定步长），`NS = 20`（tick/模拟秒）。
- 每帧最多补 400 tick = 20 模拟秒；超出直接丢弃累加器（**不追帧、不惩罚**）。
- 单帧 dt 被 clamp 到 0.25s（避免切后台回来后一次性爆跑）。

### 1.3 帧内子循环（节流）

| 周期 | 动作 |
|---|---|
| 0.1s（`Qm.calm` 时 0.2s） | `Nu() !== el.econIM` → `Tu()`（重算全部经济乘子） |
| 0.25s | `emit("change", xd())`（对外快照） |
| 1s | `xO()`（UI 刷新）+ `eN()` |
| 5s | `save()`（自动存档，`ZOOM.saveEverySec = 5`） |

### 1.4 存档触发点

- 定时：`acc += dt; acc >= ZOOM.saveEverySec → save()`。
- `visibilitychange → hidden`：立即 `save()`。
- `pagehide`：立即 `save()`。
- 事件驱动：`Iy`（dirty 标记）置位时提前存档。

### 1.5 可见性恢复 / 时钟跳变

两者都走同一条离线结算分支：

```
e = (OC.clock.now() - S)/1000                       // 离开秒数
e > ZOOM.offline.minSec(240)  → runOffline(e)       // 完整离线结算
e > 0.25                       → Bf(e)              // 短时补算
```

`OC.clock.onJump(e => ...)` 复用同一分支：时钟被改（防作弊）时按离线公式结算，而不是白送收益。

---

## 2. 固定步长与模拟频率

| 常量 | 值 | 含义 |
|---|---|---|
| `xS` | 1/20 s = 0.05 s | 单个 tick 的模拟时长 |
| `NS` | 20 | 每个「模拟秒」的 tick 数 |
| `AS` | 180 | 收入环形缓冲长度（= 180 模拟秒 = 3 分钟窗口） |
| `AS+1` | 181 | `el.incBuf` / `el.incBufB` 实际长度（`Float64Array`） |
| `srvBuf` | 61 | 服务量环形缓冲长度 |
| `im.tok/net/srv` | 91 | ladder 的 token/net/srv 环形缓冲 |
| `ZOOM.seed` | 1 | 模拟 RNG 种子（`ZOOM.seed + tier - 1`） |

### 2.1 `tick(e)`（`src/game.js`）

```
tick(e):
  t = Sf()                       // = 1（库存倍率钩子）
  n = el.sim; s = n.state; o = el.econBX || 1
  i = o > 1 ? (s.revenue - s.penalty) : 0
  n.step(xS, e ? ou : null)      // 推进模拟；e 非空时采集统计 ou
  if (o > 1) { el.boostExtra += (s.revenue - s.penalty - i) * (1 - 1/o); ku(xS) }
  else if (!el.offlineRun && (adLeft>0 || packLeft>0)) ku(xS)
  a = el.N.update(n, _u); a && Nf(a)
  Gu(s.ev.done)                  // 累计「服务量」→ 合同进度
  if (s.tick % NS === 0) {       // 每 1 模拟秒采样一次
      r = s.revenue - s.elecCost - s.penalty
      el.incBuf[incHead]  = r
      el.incBufB[incHead] = r - el.boostExtra     // 剥离 2× boost 的额外部分
      incHead = (incHead+1) % 181; incN++
      el.srvBuf[srvHead] = el.servedTotal; srvHead = (srvHead+1) % 61; srvN++
      xf()                                       // MOVE UP 可达性判定
      if (tier===1 && job.index >= 5) Xu()
      if (!el.offlineRun) vm(s, r - el.boostExtra) // 目标阶梯推进
  }
  if (!el.offlineRun && s.tick % 5 === 0) ladderStep()
```

**采样频率**：模拟 20 Hz，统计 1 Hz（HUD 显示），ladder 5 Hz（每 5 tick = 0.25s）。

### 2.2 收入窗口读取

- `incomeAvg(e, t)`：`t=true` 用 `incBufB`（不含 boost 额外量），`t=false` 用 `incBuf`。
  `i = min(e, incN-1)`；返回 `(buf[head-1] - buf[head-1-i]) / i`。
- `Fu()`（当前每秒净收入）= `max(0, incomeAvg(60, true)) + max(0, OCG.fleetRate(true))`（chips 舰队收益）。
- `yf()`（瞬时净率）= `(buf[head-1] - buf[head]) / AS`。
- `Vu()`（服务速率）= `(srvBuf[head-1] - srvBuf[head-n]) / (n-1) * Pu()`。

---

## 3. 核心状态对象

### 3.1 全局 `el`（`src/game.js` 头部）

| 字段 | 含义 |
|---|---|
| `tier` | 当前层号（1..5） |
| `T` | 当前层定义（`ZOOM.tiers[tier]`） |
| `C0` / `C` | **基准配置** / **实际配置**（`C` = `C0` 叠加所有乘子后的结果） |
| `sim` | 当前模拟器实例（`zh(el.C, seed, opts)`） |
| `U` / `N` | 卡片解锁进度 / 目标阶梯进度 |
| `sel` | 选中的单位索引 |
| `isNew` | 未读卡片集合（`Set`） |
| `lifeBase` | **累计总收入**（跨层累加），`uu() = lifeBase + sim.state.revenue` |
| `incBuf/incBufB/incN/incHead` | 收入环形缓冲（含/不含 boost 额外量） |
| `boostExtra` | 2× boost 期间多出的收益（用于剥离） |
| `econIM` / `econBX` | 当前收益乘数（income multiplier）/ boost 基准倍率（1 或 2） |
| `carry` | 跨层携带现金（升层时结算进新层） |
| `prevRig` | 上一层记录（用于「已比旧机器快」判定） |
| `claim` | 离线结算凭据（见 §6） |
| `offlineRun` | 离线结算进行中标志（期间不触发 boost/提示/阶梯） |
| `servedTotal` | 全局累计服务量 |
| `meta` | 见 §9 |
| `job` | `{index, served, startT, best[]}` 合同进度 |
| `meta.chips` | chips 模式舰队状态 `{stage, chips:{[tier]:{S,rate,elec,srv}}, v}` |

### 3.2 模拟状态 `sim.state`（板级 `src/sim.js`）

```
{ t, tick, cash, shared{uplink,cooling,power}, units[...], bucket,
  tempC, thermalFactor, throttled, shutdown, shutdownLeft, shutdowns, spikeLeft,
  rngArr, rngTok, rngSpike, arrivals, admitted, rejected429, dropped504, droppedTokens,
  tokensDone, revenue, elecCost, penalty, spent, energyJ,
  lastDropT, last429T, qEMA, utilEMA, netEMA, tpsEMA, demandRate,
  fPowerCap, fEff, computeTPS, memoryTPS, serviceTPS, util, watts, queue,
  status:"INGRESS-LIMITED", statusSince, statusShown, bottleneck, ev{...} }
```

单位（GPU）状态：`{levels{cores,clock,memory}, queue, qCmp, qMem, qEMA, fCap, fEff, computeTPS, memoryTPS, serviceTPS, util, done, tokensDone, kind, mk, offline}`。

### 3.3 场馆状态（`src/venue/sim.js`）

```
{ t, tick, cash, shared{...}, units[8], unitsBought, rngArr/Gate/Spike/Seat,
  spikeLeft, crowdOpen, crowdNeedAt, barrierLv, expand{lv,run}, food{...}, extra{...},
  statusStage, left, gate{queue,cap,busy,svc,svcTime,qEMA,checked,instant,acc},
  ent{crowd,cap,acc,...}, ... }
```

---

## 4. 经济系统总公式

### 4.1 货币缩放（层级）

```
tM(cfg, r):  cfg.economy.pricePerToken *= r
              cfg.economy.electricityPerWs *= r
              cfg.economy.startCash *= r
              for (k in cfg.upgrades) cfg.upgrades[k].baseCost *= r

eM(tier) = OCG.tiers[tier].scale > 0 ? tiers[tier].scale : ZOOM.site.scale (=30)
nM(tier) = OCG.tiers[tier].wattScale > 0 ? ... : ZOOM.site.wattScale (=10)
oM(tier) = ∏_{s=2..tier} eM(s)
rM(tier) = oM(tier) * (ZOOM.moneyX > 0 ? ZOOM.moneyX : 1)
sM(tier) = oM(tier)
```

`chips` 阶梯显式注册 `scale:30, wattScale:1`，因此：

| tier | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| `rM`（钱） | 1 | 30 | 900 | 27 000 | 810 000 |
| `iM`（瓦特） | 1 | 10 | 100 | 1 000 | 10 000 |

### 4.2 乘子重算 `Tu()`（每次收益乘数/成本乘数变化时）

```
s = Nu()                                     // 总收益乘数
C.economy.pricePerToken = C0.economy.pricePerToken
                              * mods.tokenValueMult * mods.cacheValueMult * s
C.compute.tokPerCoreGHz = C0.compute.tokPerCoreGHz * mods.computeMult * speedBoost
C.venue.walkMult    = C0.venue.walkMult    * mods.memoryMult
C.venue.boardMult   = C0.venue.boardMult   * mods.coolingMult
C.venue.checkMult   = C0.venue.checkMult   * mods.uplinkMult
C.venue.foodMult    = C0.venue.foodMult    * mods.memoryMult
C.venue.extraMult   = C0.venue.extraMult   * mods.coolingMult
C.venue.entranceMult= C0.venue.entranceMult* (1 + max(0, 1 - mods.wattsMult))
C.power.wPerCoreGHz2= C0.power.wPerCoreGHz2 * mods.wattsMult
for (a in Mu) C.upgrades[a].baseCost = C0.upgrades[a].baseCost * mods[Mu[a]]
el.econIM = s;  el.econBX = Iu()
```

**总收益乘数**：

```
Iu() = (!el.offlineRun && (boosts.adLeft>0 || boosts.packLeft>0)) ? 2 : 1     // 临时 2×
Nu() = (ent.income3x ? 3 : ent.income2x ? 2 : 1) * Iu()                      // 永久 ×2/×3
```

> 关键：`econBX` = 2 时，`pricePerToken` 实际被乘 2，但 HUD 显示用 `incBufB`（剥离 boost 额外量），因此 HUD 永远显示「真实基础收益」，避免玩家误判。

### 4.3 升级成本（通用，`src/sim.js`）

```
CM(cfg, lvl, upg) = milestone.mult ^ floor((lvl+1) / (upg.msEvery || milestone.every))
bM(upg, lvl)      = upg.early ? upg.early[lvl-1]
                    : lvl===1 ? upg.firstMult : lvl===2 ? upg.secondMult : 1
EM(upg, lvl)      = (upg.late && lvl > upg.late.from)
                    ? upg.late.from - 1 + (lvl - upg.late.from)/upg.late.k
                    : lvl - 1
LM(cfg, key, lvl) = CM(cfg,lvl,upg) * upg.baseCost * upg.costGrowth ^ EM(upg,lvl) * bM(upg,lvl)
```

即 **`cost = 里程碑倍率 × baseCost × costGrowth^(等级-1) × 早期折扣`**（晚期有 `late` 折线斜率）。

数值属性：
- 加法型：`wM(stat,lvl) = stat.base + stat.add*(lvl-1)`
- 乘法型：`PM(stat,lvl) = stat.base * stat.mult^(lvl-1)`

`CM` 的里程碑倍率 `mult = 1.5`，`every = 10`（板级默认）或 `msEvery = 5`（场馆多数卡）。

### 4.4 单位 / 插槽价格

**场馆单位（Tier1 "HALL/ATTRACTION"）**：`jM(units,lvl,scale) = price.base * price.growth^(lvl-2) * scale`
`sS.price = {base:200, growth:4, growthBy:{2:2.2}, nextShare:1/60, venueMult{...}, buildRide{...}}`，`sS.cardCostMult = 1.5`，`sS.max = 4`。
→ 第 2 个单位 $800，第 3 个 $3 200，第 4 个 $12 800（再乘 `cardCostMult^已买数`）。

**chips 板插槽**：`socketPrice = sockets.base * sockets.growth^(slot-2) * moneyScale * kind.price`
`sockets = {max:4, base:600, growth:3.5, hintMult:2.5, swapBack:.5, swapOfflineSec:15}`
套接等级：`sockets.arrive = [[8,6,2],[10,8,4],[12,10,5]]`，`mkStep=[1,1,.5]`（每层 +1 core / +1 clock / +0.5 mem）。
制程升级价：`mkPrice = mkBase(.12) * c * mkGrowth(1.5)^(mk-1)`；阶梯累计 `mkLadder = c*.12*(1.5^(mk-1)-1)/0.5`。

**卡牌解锁价**（`lS`）：`seatSpeed:15, checkInstant:150, seatPay:240, moveUp:5e3, moveUpReachSec:300, clusterHint:2500`，实际支付 `lS[key] * rM(tier)`。

### 4.5 需求侧（板级）

```
reqRate = baseReqPerSec * client.reqMult
          * (1 + growthPerLevel)^(总等级)
          * (computeRatio)^computeExp
          * (1 + waveAmp * sin(2π * t / wavePeriodSec))
          * (spike 生效 ? spikeMult : 1)
```

板级基准（`eS.demand`）：`baseReqPerSec:1.4, growthPerLevel:.006, computeExp:.9, waveAmp:.35, wavePeriodSec:90, spikeChancePerMin:.5, spikeMult:2.5, spikeDurSec:8, tokensPerReqMin:4, tokensPerReqMax:8`。
场馆基准（`aS.demand`）：`baseReqPerSec:.37, growthPerLevel:.0024, computeExp:.8, maxOver:1.5, waveAmp:.3, tokensPerReqMin:6, tokensPerReqMax:6`。

到达数用**泊松分布** `gM(λ, rng)`（λ>30 时用正态近似 `round(t + sqrt(t)*N(0,1))`）；每请求 token 数在 `[min,max]` 均匀取整。

### 4.6 供给 / 吞吐（板级）

```
有效时钟   L = min(clockGHz, PSUcap, 热降频因子) * (shutdown ? 0 : 1)
计算吞吐   computeTPS = cores * L * tokPerCoreGHz * cmp / qLoad
显存吞吐   memoryTPS  = bandwidthTPS / memLoad
服务吞吐   serviceTPS = min(computeTPS, memoryTPS)
实际出队   Q = min(queue, serviceTPS * dt)
```

**功耗上限**（`Oe`）：单单元时钟上限
`clockCap = sqrt((psuW - idleW) / (cores * wPerCoreGHz2))`；
多单元时按「先满足小核」贪心分配剩余瓦特（`Ue`/`UM`）。

**散热**：
```
C_th  = heatCapacityJperC * (wPerC / upgrades.cooling.wPerC.base)
tempC += (W - wPerC * (tempC - ambientC)) / C_th * dt
tempC >= shutdownAtC(95) → shutdown 持续 shutdownSec(4)
tempC >= throttleAtC(83) → throttled，thermalFactor → throttleFactor(.7)
tempC <= recoverAtC(70)  → 解除
thermalFactor 每 tick 以 0.5*dt 速率向目标逼近
```

### 4.7 收入与成本（板级，单 tick）

```
revenue  = tokensServed * pricePerToken * client.pay
elecCost = min(watts * dt * electricityPerWs, revenue)
penalty  = min(dropPenaltyFrac * droppedTokens * pricePerToken * client.pay, revenue - elecCost)
net      = revenue - elecCost - penalty        // 进 cash、netEMA、incBuf
```

基准（`eS.economy`）：`pricePerToken:.05, electricityPerWs:.001, dropPenaltyFrac:.5, startCash:4`。
**限流惩罚**：令牌桶 `uplink.refill`（base 32, mult 1.15）不足 → `rejected429`（直接丢弃请求，无收入）；队列/显存不足 → `dropped504`（丢弃 token，扣 `dropPenaltyFrac`）。

**状态机**（`ce()` / `Ue`）：
`THERMAL SHUTDOWN > THERMAL THROTTLE > POWER CAP > QUEUE OVERFLOW > MEMORY-BOUND > COMPUTE-BOUND > INGRESS-LIMITED > BALANCED`。
判定窗口 `Be = 3` 秒；`statusShown` 需保持 `vt = 2` 秒才对外切换（防闪烁）。

### 4.8 收入（场馆 Tier1）

```
payPerGuest = (checkPay + doorPay + seatPayAvg + standPay) * payMult
payMult     = economy.pricePerToken
seatPayAvg  = Σ_units (seatPay + showPay) * (unit.rate / totalRate)
showPay     = seatPay * showPayShare(.3) * bonusUnitMult
standPay    = foodOn ? foodPay * min(1, capFood/cap) : 0
            + extraOn ? extraPay * min(1, capExtra/cap) : 0
```

卡片基础数值（`aS.venue.upgrades`）：

| 卡片 | baseCost | costGrowth | stat | 效果 |
|---|---|---|---|---|
| checkSpeed | 4.3 | 1.3225 | base 4.5, mult .8836, msEvery 5 | 检票速度 |
| checkInstant | 40 | 1.25 | base 1, add 1 | 检票口数量 |
| checkPay | 6.39 | 1.2769 | base .5, add .5, msEvery 5 | 检票收入 |
| walkSpeed | 30 | 1.09 | base 1.3, mult 1/.94 | 步行速度 |
| boardSpeed | 60 | 1.09 | base .8, mult .94 | 上板速度 |
| doorPay | 40 | 1.15 | base .3, add .15 | 门票收入 |
| seatSpeed | 12 | 1.13 | base 2.4, mult .94, early | 入座速度 |
| seatInstant | 50 | 1.18 | base 0, add .03, max .6 | 瞬时入座比例 |
| seatPay | 129 | 1.3225 | base .7, add .7, msEvery 5 | 乘骑收入 |
| crowdBarrier | 60 | 1.23 | base 10, mult 1.1, unlock 200 | 客流闸门（解锁需累计 $200） |
| foodBuild | 200 | 1 | base 0, add 1, max 1 | 糖果摊 |
| foodSpeed | 52.5 | 1.21 | base 6, mult .8836, msEvery 5 | 服务速度 |
| foodCounters | 200 | 2 | base 1, add 1, max 8 | 柜台数 |
| foodPay | 86 | 1.3225 | base 1.6, add .8, msEvery 5 | 糖果收入 |
| extraBuild | 700 | 1 | base 0, add 1, max 1 | 纪念品店 |
| extraSpeed | 84 | 1.21 | base 6, mult .8836, msEvery 5 | 收银速度 |
| extraBooths | 300 | 2 | base 1, add 1, max 8 | 收银台数 |
| extraPay | 645 | 1.3225 | base 2.4, add 1.2, msEvery 5 | 商品收入 |

`early`（前 8 级折扣系数）：`tS = [.35, .5, .6, .7, .75, .8, .85, .9]`。
客流结构（`aS.venue`）：`gateCap:9, lobbyCap:11, hallCap:7, pathLen:12, spacing:1.25, seats:24, instantMax:.75, exitSec:.1, exitFrac:.35, fillWaitSec:8, showPayShare:.3, entranceRate:.7/1.5, entranceMax:5, entranceCrowd:8, entranceStep:1.08, entranceEvery:5, gateLane:[4,6,6,7,7], foodQueue:8, extraQueue:8, buildMargin:1.25`。

### 4.9 板级升级基准（`eS.upgrades`）

| 升级 | baseCost | costGrowth | 数值 |
|---|---|---|---|
| uplink | 220 | 1.3 | refill base 32 mult 1.15；burst base 12 add 1 |
| cores | 6 | 1.42 | count base 2 add 1 |
| clock | 8.5 | 1.45 | ghz base 1 add .15 |
| memory | 320 | 1.3 | bandwidth base 175 mult 1.15；queue base 450 add 20 |
| cooling | 35 | 1.22 | wPerC base 7.5 mult 1.15 |
| power | 100 | 1.3 | psuW base 950 mult 1.15 |

板级基准电力/热：`power {idleW:20, wPerCoreGHz2:15}`、`thermal {ambientC:25, heatCapacityJperC:150, throttleAtC:83, recoverAtC:70, throttleFactor:.7, shutdownAtC:95, shutdownSec:4}`、`compute.tokPerCoreGHz:4`。

---

## 5. 合同（Jobs / Contracts）系统

### 5.1 合同规模

`fu.jobs`（`OC.META.jobs`）：

```
perSite: 5            // 每层 5 个合同
cells: 50             // 规模取整粒度
tierSizeMult: 1.75
needsAllUnlocks: true // Tier1 需解锁全部系统才能升层
sizes        = [750, 3500, 8600, 24000, 76000]              // Tier1
tierSizes = { 2:[650,3450,17650,86250,320000],
              3:[2500,12000,50000,260000,1000000],
              4:[7000,35000,190000,560000,1080000],
              5:[4800,32000,68000,170000,410000] }
```

`Ru(tier)`：Tier1 → `sizes`；否则取 `OCG.jobsOf(tier)` → `tierSizes[tier]` → `sizes * 1.75^(tier-1)` 按 50 取整（`ju()`）。

### 5.2 服务量累计 `Gu(e)`

```
t = e / Su                     // Su = (tokensPerReqMin+tokensPerReqMax)/2 = 6
if (el.offlineRun) t *= el.offJobRate || ZOOM.offline.rate
el.servedTotal += t
el.job.served += t
if (el.job.served >= Ru(tier)[el.job.index]) completeJob(size, sim.state.t)
```

### 5.3 完成奖励 `completeJob(size, t)`

```
reward = fu.jobs.rewards[min(index, 4)]
cash   = Fu() * reward.cashSec        // = 当前每秒收入 × cashSec 秒
gems   = reward.gems
el.meta.gems += gems
if (已可升层 qu()) el.carry += cash    // 延迟到升层时结算
else sim.state.cash += cash
el.job.index++; el.job.served = 0; el.job.startT = t
best[index] = 本次用时（取最小）
```

奖励表（`fu.jobs.rewards`）：

| 合同序号 | cashSec（= 多少秒的收入） | gems |
|---|---|---|
| 0 | 45 | 1 |
| 1 | 60 | 1 |
| 2 | 90 | 2 |
| 3 | 120 | 3 |
| 4 | 180 | 4 |

→ 合同总奖励 = 当前收入率 × (45+60+90+120+180) = **当前收入率 × 495 秒**。

### 5.4 升层 `moveUp()`

```
carry = el.carry; el.carry = 0
cash  = max(0, sim.state.cash - moveCost) + carry
el.lifeBase += sim.state.revenue          // 累计收入并入全局
au(tier+1)                                  // 重建配置与模拟器
el.sim.setCash(max(cash, C.economy.startCash))
el.job = {index:0, served:0, startT:..., best:[]}
el.prevRig = {name, tier, tps: round(tpsEMA * sM(tier)), passed, lv, cash, pop}
```

`qu()`（可升层）= 存在下一层 && `job.index >= 5` && `Wu()`（Tier1 需 `cS=["seatSpeed","seatPay","checkInstant"]` 全部解锁）。
`xf()` 额外判定「升层可达」：剩余合同量 / 服务速率 ≤ `lS.moveUpReachSec = 300` 秒 → 置 `el.reach`。

### 5.5 目标阶梯 `oS`（Tier1 引导，节流 5 tick）

`oS.minGapSec = 20`，步骤及跳转奖励：

| id | 触发条件 | jump.levels | jump.cash | jump.lifetime |
|---|---|---|---|---|
| start | 初始 | — | 4 | 0 |
| seatSpeed | status = "SEATS FULL" 持续 3s | checkSpeed 8, checkPay 3 | 12 | 120 |
| seatPay | bottleneck = seatPay 持续 3s | checkSpeed 18, checkPay 10, seatSpeed 12, foodBuild 2 | 300 | 3 000 |
| checkInstant | bottleneck = checkInstant 持续 3s | checkSpeed 24, checkPay 16, seatSpeed 18, seatPay 8, foodBuild 2, foodSpeed 6 | 600 | 9 000 |
| unit2 | lifetimeEarned ≥ 2500 | checkSpeed 16, checkPay 8, seatSpeed 10 | 400 | 3 000 |

---

## 6. 离线结算（核心公式）

### 6.1 参数（`ZOOM.offline`）

| 参数 | 值 | 含义 |
|---|---|---|
| `rate` | **0.25** | 离线收益速率（正常） |
| `capSec` | **5400** | 离线结算上限（1.5 小时） |
| `simSec` | 3600 | 真实模拟的秒数上限（1 小时） |
| `minSec` | 240 | 低于此时长走「短时补算」 |
| `windowSec` | 120 | 真实模拟的单次预算窗口（120 模拟秒） |
| `catchUpWindowSec` | 20 | 短时补算的真实模拟窗口 |
| `budgetMs` | 500 | 单次模拟的挂钟预算（超时即中断并外推） |
| `minSimSec` | 20 | 预算检查前至少模拟的秒数 |

远端可覆盖（`Af()`）：`remoteConfig.offline_rate`（上限 1）→ `ZOOM.offline.rate`；`remoteConfig.offline_cap_min`（分钟，上限 1440）→ `ZOOM.offline.capSec`。

### 6.2 `Lf()` 速率表

```
idle = ent.idle3x
cap      = idle ? 24*3600 : ZOOM.offline.capSec
rate     = ZOOM.offline.rate * (idle ? 3 : 1)      // idle3x → 0.75
jobRate  = ZOOM.offline.rate                        // 合同进度仍按 0.25
```

（声望模块 `prestige.js` 的「夜间训练」可再叠加：`rate += t*0.05`，`cap += t*3600`。）

### 6.3 `runOffline(e)` 完整还原

```
t = Lf()                       // {idle, cap, rate, jobRate}
e = min(e, t.cap)
el.offJobRate = t.jobRate
i  = min(e, ZOOM.offline.simSec)        // 真正要模拟的秒数
h  = round(i * NS)                      // → tick 数（NS=20）
d  = Ef(h, ZOOM.offline.windowSec).i    // 实际跑了多少 tick
Uf(h - d, perSec)                       // 剩余 tick 用「快进」补（只加 t 与服务量）
p  = (d >= h) ? i : d / NS              // 真正被模拟的秒数
S  = e - p                               // 未被模拟（外推）的秒数

O  = Σ 离线期间完成合同的现金（carried 的不计）
C  = sim.state.cash_after - cash_before - O
k  = max(0, C)                          // 真实模拟产生的现金
x  = (k + (S > 0 && p > 0 ? k / p * S : 0)) * t.rate
sim.state.cash = cash_before            // 还原：离线收益只在 claim 中发放
claim.amount  += max(0, x + O)
```

**最终公式**：

```
离线可得 = [ k + k × (S / p) ] × rate  +  离线完成合同的现金（全额，不打折）
        = k × (1 + S/p) × rate + O
```
其中 `k` = 真实模拟窗口内的净现金、`S` = 剩余未模拟秒数、`p` = 已模拟秒数、`rate` = 0.25（idle3x 时 0.75）。

> 即：**离线收益率恒为在线的 25%**（idle3x 为 75%），与离线时长无关（超过 1 小时的部分按同样的 25% 外推，但总时长被 `cap` 截断）；**离线期间完成的合同按 100% 现金结算**（唯一不打折的部分）。

### 6.4 `Ef(e, t)`：受限真实模拟

```
s = min(e, round(t * NS))          // t = windowSec(120) → 2400 tick
o = round(ZOOM.offline.minSimSec * NS)  // 400 tick（20 模拟秒）
start = performance.now()
Gu 包装：累加 served
for (c = 0; c < s; c++) {
    tick(false)
    if ((c & 63) === 63 && c >= o && performance.now() - start > budgetMs(500)) { c++; break }
}
return { i: c, perSec: c > 0 ? served/c * NS : 0 }
```

### 6.5 `Uf(e, perSec)`：快进

```
n = floor(e / NS)                  // 剩余整秒
for (s = 0; s < n; s++) {
    sim.state.t += 1
    if (perSec > 0) Gu(perSec)
    if (tier===1 && job.index >= 5) Xu()
}
```

### 6.6 `Bf(e)`：短时补算（离线 < 240 秒）

```
t = round(min(e, 240) * NS)
a = Ef(t, 有boost ? Infinity : ZOOM.offline.catchUpWindowSec(20))
if (a.i < t && a.i > 0) {
    r  = (t - a.i) / a.i                     // 外推比例
    Δrev = (state.revenue - rev0) * r       // 场馆模式下用 model().income 覆盖
    Δelec= (state.elecCost - elec0) * r
    Δpen = (state.penalty - pen0) * r
    h    = Δrev - Δelec - Δpen
    state.cash += h + (lifeBase 增量) * r
    state.revenue += Δrev; state.elecCost += Δelec; state.penalty += Δpen
    state.tokensDone += (tokensDone - tok0) * r;  state.energyJ += (energyJ - j0) * r
    el.lifeBase += lifeBase增量 * r
    Uf(t - a.i, a.perSec)                    // 剩余 tick 快进
    incBuf[*] += h; incBufB[*] += h; srvBuf[*] += 服务量增量
}
```

### 6.7 离线凭据 `el.claim`

```
{ amount, sec, stays, capped, idle, lossy, tok, rej, drop, req, jobs, jobCash, jobGems }
```
`tok/rej/drop` 按 `v = e/p`（离线/在线时间比）放大，用于展示「你错过了多少 token / 429 / 504」。

### 6.8 chips 舰队的离线叠加（`src/tiers/chips.js`）

```
runOffline 包装：
   ge(e)                                    // 基础离线结算
   n = M(true)                              // 舰队后台收入率
   s = n * min(e, t.cap) * t.rate
   el.claim.amount += s ; el.claim.fleet += s
```
在线时每 tick：`cash += M() * xS`（`M` = 各闲置 chip 的 rate 之和）。

---

## 7. 时钟与防作弊跳变（`src/clock.js`）

- 存储键：`launchpad.save.clock`；`OC.clock.now()` = 墙钟 + `offset`。
- 网络授时源顺序：`https://time.akamai.com/?iso` → `https://timeapi.io/api/time/current/zone?timeZone=UTC`；超时 `S = 4s`；有效区间 2024-01-01 .. 2100-01-01。
- 激活条件：Capacitor 原生平台，或 `?oc_clock=net`，或 `localStorage.oc.latch.clock === "net"`。
- **跳变容忍** `k = 12e4 ms`（120 秒）：偏移超过 120 秒才认为发生跳变。
- `onJump(cb)`：检测到跳变时回调，`main.js` 用它触发 `runOffline/Bf`（**改时钟 = 按离线结算，不会白送**）。
- 轮询间隔 `g = 3e4`（30 秒）；`visibilitychange` 时 hidden → `save()`，visible → `sync()`。

---

## 8. 网络门控（`src/netgate.js`）

| 项 | 值 |
|---|---|
| 默认 `offline_block_from_venue` | 2 |
| 默认 `offline_block_grace_sec` | 5 |
| 激活条件 | `?oc_netgate=on/off` 或 `localStorage.oc.latch.netgate`；默认**仅在 iframe 内启用**（`window.top !== window`） |
| 适用范围 | 当前 venue（stage/tier）≥ from，或 `prestige.trainings > 0` |
| 判定 | `navigator.onLine === false` 或 fake，持续 ≥ `grace` 秒 → `blocked = true` |
| 效果 | 全屏 "NO CONNECTION" 遮罩，应用 inert；`main.js` 中 `OC.netGate.blocked()` 为真 → 累加器归零，**模拟完全停摆**（不会「离线继续产出」） |
| 解除 | "TRY AGAIN" 按钮 → 重新检测 |

---

## 9. 元持久化 `el.meta`（`src/game.js` `vu()/wu()`）

### 9.1 结构

```
{
  gems: 0,
  mods: { tokenValueMult:1, cacheValueMult:1, computeMult:1, memoryMult:1,
          coolingMult:1, wattsMult:1, uplinkMult:1,
          costMultCompute:1, costMultThermal:1, costMultIngress:1,
          researchTimeMult:1, rackLinkMult:1, rackFabricCostMult:1,
          rowKvMult:1, rowDecodeMult:1, hallPeakMult:1, hallPueMult:1 },   // 18 项
  ent: { noAds:false, income2x:false, income3x:false, idle3x:false, vip:false }, // 5 项
  boosts: { adLeft:0, packLeft:0 },
  settings: { music:.3, sound:.3, vibration:true, batterySaver:false },
  flags: {},
  userId: <28 位随机串>,
  shopSeenDay: "", worldSeenDay: ""
}
```

### 9.2 归一化 `wu(e)`

- `gems` → `max(0, floor(+gems||0))`。
- `mods`：仅接受 **> 0 且有限** 的值（所以乘子只能加强，不能削弱）。
- `ent`：布尔化。
- `boosts.adLeft`：由 `adLeft` 或 `adIncomeUntil - now` 推导，**上限 `fu.ads.incomeBoostMaxSec = 1200`**。
- `boosts.packLeft`：上限 `xu = 2 × welcome.incomeBoostSec = 2×86400 = 172800` 秒（48 小时）。
- `flags`：对象原样保留（布尔或对象）。
- `settings`：覆盖默认值。
- `userId`：长度 ≥ 8 的字符串才接受。

### 9.3 修饰符 → 升级成本的映射 `Mu`

| 升级 | 成本乘子 |
|---|---|
| checkSpeed, walkSpeed, checkPay, crewSpeed, crewBoard, crewPay | `costMultCompute` |
| crowdBarrier, seatSpeed, extraSpeed, extraPay, foodSpeed, foodPay | `costMultThermal` |
| checkInstant, boardSpeed, doorPay | `costMultIngress` |

### 9.4 研究（`OC.META.research`）

```
maxLevel: 50, secCap: 28800, priceCapSec: 300, trainTimeMult: .5,
slotGems: [0, 30, 150, 400, 1000], skipGemsPerMin: 1
```
12 条研究项，每条：`{modifier, dir, perLevel, baseCost, costGrowth(1.43~1.48), baseSec(75~120), secGrowth:1.4}`。
**研究升级成本**：`baseCost * costGrowth^level`；**研究时长**：`baseSec * secGrowth^level`，上限 `secCap = 28800` 秒。

### 9.5 声望 / Prestige（`OC.META.prestige`）

```
unlockTier: 3
paramsPerJob: [1, 2, 4, 8, 16]        // 每轮声望参数
baseModel: 7                            // 模型基数
needContractStep: 25, needExp: .8, needMin: .05
rerunGemMult: .5, seedCash: 100
offline: { rateAdd: .05, capAddSec: 3600 }   // 每轮「夜间训练」提升离线速率与上限
cashWarnSec: 600
```
声望物品 7 项（含 `headStart` 起始层、`seedRound` 种子现金等）。

### 9.6 商店与广告（`OC.META.shop` / `.ads`）

```
ads: { incomeBoostSec: 300, incomeBoostMaxSec: 1200, adSec: 1 }
shop.dailyGems: 3
shop.welcome: { gems:250, incomeBoostSec:86400, cashMinutes:30, $1.99 }
gems 包: 8 / 100 / 255 / 520 / 1100 / 2750(2850) / 6300
cash 包: 5 / 60 / 240 分钟 → 60 / 180 gems（floor 150 / 1800 / 7200）
```

---

## 10. 增益系统（`src/boosts.js`）

| 增益 | 倍率 | 说明 |
|---|---|---|
| `income` | ×2 | 每次广告 +300 秒，上限 1200 秒（`boost_free_sec` 首次免费 120 秒） |
| `jobs` | ×2 | 合同填充速度 ×2（实现方式：`Gu` 包装，服务量只记一半） |
| `cool` | ×1.5 | 所有产线 1.5× 速度 |
| `tap` | ×2 | 点击力度 ×2 |

远端配置默认值：`ads_enabled, rewarded_enabled, boosts_popup_enabled = true`，`boost_onboard_play_sec = 150`，`boost_free_sec = 120`。
内置购买：`income_2x` $4.99（永久 ×2）、`income_3x` $9.99（永久 ×3）。

**增益倒计时**：`ku(dt)` 优先扣 `packLeft`，再扣 `adLeft`；两者归零时触发 `Tu()` 重算。

---

## 11. 副货币 CREDITS（`src/compute.js`）

```
每完成一个合同发放：
u(t, e, n) = max(1, round( perJob * n * S(e) * s * (ln(1 + (t+1)/s) - ln(1 + t/s)) ))
perJob = 25, half = 5, s = half * n = 5n
S(e) = 1 + (lifeMax-1) * min(1, max(0, e-1)/(lifeDays-1))     lifeMax=1.75, lifeDays=90
d()  = min(2, 1 + 0.25 * trainings)                            prestigeStep=.25, prestigeMax=2
n   = 今日已完成合同数（与 life 倍率相乘）
```
首日累计 ≈ `25 × 1.75 × Δln(...)`；随「今日合同数」与「生命周期」上升。

---

## 12. 节奏倍率（`src/pace.js` / `src/pace7.js`）

`pace.js`（通用）：
```
state = {since, live(秒), par, x}
目标倍率 S() = min(3, max(1, pow( par / max(live/60/days, .01), .5) ))
逼近速度 f = .01（每次 ±1%）
```
`Nu()`（收益乘数）被包装为 `Nu() * el.paceX`。

`pace7.js`（仅 `OCG.ladder === "chips"`）：远端键 `pace_7nm_job_mult / price_mult / build_5nm_sec / build_5nm_income_mult`，默认 `{job:1, price:1, build:600, inc:1}`，夹取区间 `job [.1,5] / price [.1,5] / build [60,86400] / inc [.1,20]`；`buildX = build/600`，价格倍率作用于 Tier1 的 `upgrades.baseCost` 与 `units.price.base`。

---

## 13. 榜单 POPULARITY（`src/bench.js`）

```
y = 60 秒窗口, O = 1.05（记录倍率）, H = 10（sqrt 系数）, F = .25
L(n) = H * sqrt(n)
score = sqrt(base) × (size/baseModel)^0.25
```
记录每分钟最佳（`M(60)` 窗口）。
`S()`（榜单价值）= `{ lab: tokenValueMult×cacheValueMult, models: 1+pay, collection: 1+collection }`。

---

## 14. 存档格式（`src/save.js`）

键：`launchpad.save.v4`（`ZOOM.saveKey`），旧键 `launchpad.save.v3`。

```jsonc
{
  "v": 4, "savedAt": <OC.clock.now() 毫秒>,
  "tier": 1,
  "S": { /* sim.state */ "cash": sim.state.cash + carry },
  "fired": {}, "isNew": [], "isNewNoStart": 1,
  "sel": 0, "lifeBase": 0, "tab": "gate", "lastStep": "start",
  "unitGhost": -1, "need": {}, "reach": false, "reachAt": null,
  "inc": { "buf": [181], "n": 0, "head": 0 },
  "incB": { "buf": [181], "extra": 0 },
  "meta": { /* 见 §9 */ },
  "job": { "index": 0, "served": 0, "startT": 0, "best": [] },
  "served": 0,
  "srv": { "buf": [61], "n": 0, "head": 0 },
  "claim": null, "ladder": null, "q90": 0,
  "carry": 0, "prevRig": null, "fine7": 1, "lv2": 1
}
```

- 写档后调用 `OC.clock.save()`，并删除 v3 键。
- 读档校验 `iy()`：tier 合法、shared 升级 1..999、units 为数组、cash/t/tempC 有限数；失败则备份到 `<key>.bad` 并以 `_metaOnly` 启动（只保留 meta）。
- `src/save-ns.js`：把旧 key（`tycoon.e-zoom.`、`overclock.iap.`、`overclock.mockstore.`、`overclock.devchip`）迁移到 `launchpad.*` 命名空间并删除旧键。
- `src/release-guard.js`：生产构建判定 `__OC_STORE_BUILD === true` 或 `Capacitor.isNativePlatform() && !navigator.webdriver`；非生产环境清理 `oc.rc`、`oc.latch.*`、`oc.dev.*`。

---

## 15. 性能与画质（`src/power.js`）

- `Qm` 状态：`on, pin(-1), forceCalm, saver, osLow, batLow, thermal, level, upAt, upHold:2e4, vsync:16.667, target:60, calm, motion`。
- `calm` 触发条件：`forceCalm || saver || osLow || batLow || level >= 3`。
- FPS 目标：power off → `renderFps`；`level>=1` → ≤30；`level>=3` → ≤20；闲置 >20s（热时 >5s）→ ≤30。
- DPR 上限：`level>=3 → 1.25`，`level>=2 → 1.5`，否则 ≤9（受 `Q.dpr` 限制）。
- 热等级映射 `Xm = [0, 0, 2, 3]`；电量 <15% 且未充电 → `batLow`。
- 画质档：`low {dpr:1.5, reqTarget:12, svcTarget:26, dotCap:700, glowCap:40, heat:2, renderFps:30}`、`high {dpr:2, reqTarget:22, svcTarget:55, dotCap:1600, glowCap:150, heat:6, renderFps:60}`。

---

## 16. 数值速查表

| 类别 | 键 | 值 |
|---|---|---|
| 步长 | `xS` / `NS` | 0.05 s / 20 tick 每模拟秒 |
| 缓冲 | `AS` / `AS+1` / `srvBuf` | 180 / 181 / 61 |
| 存档 | `ZOOM.saveEverySec` | 5 s |
| 离线 | rate / capSec / simSec / minSec | 0.25 / 5400 / 3600 / 240 |
| 离线 | windowSec / catchUpWindowSec / budgetMs / minSimSec | 120 / 20 / 500 / 20 |
| 离线 | idle3x cap / rate | 86400 / 0.75 |
| 层级缩放 | `ZOOM.site.scale` / `wattScale` | 30 / 10 |
| 合同 | perSite / jobs.rewards cashSec | 5 / [45,60,90,120,180] |
| 合同 | Tier1 sizes | [750, 3500, 8600, 24000, 76000] |
| 合同 | tierSizeMult / cells | 1.75 / 50 |
| 服务换算 | `Su` | 6 token/请求 |
| 板级经济 | pricePerToken / electricityPerWs / dropPenaltyFrac | 0.05 / 0.001 / 0.5 |
| 板级需求 | baseReqPerSec / growthPerLevel / computeExp | 1.4 / 0.006 / 0.9 |
| 板级需求 | waveAmp / wavePeriodSec / spike | .35 / 90 / 0.5·min⁻¹, ×2.5, 8 s |
| 板级热 | ambient / throttle / recover / shutdown | 25 / 83 / 70 / 95 °C |
| 板级电 | idleW / wPerCoreGHz2 | 20 / 15 |
| 里程碑 | mult / every | 1.5 / 10（场馆卡 5） |
| 研究 | maxLevel / secCap / slotGems | 50 / 28800 / [0,30,150,400,1000] |
| 增益 | adBoost / adMax / packCap | 300 / 1200 / 172800 s |
| 声望 | unlockTier / baseModel / paramsPerJob | 3 / 7 / [1,2,4,8,16] |
| 时钟 | 跳变容忍 / 超时 / 轮询 | 120 s / 4 s / 30 s |
| 门控 | from_venue / grace | 2 / 5 s |
| 构建 | version / build / commit | 1.5.0 / 19 / e57479d |

---

## 17. 关键结论（可操作点）

1. **模拟与显示解耦**：模拟固定 20 Hz，统计 1 Hz，`incomeAvg` 用 180 秒窗口做平滑；HUD 读 `incBufB` 剥离 2× boost 的额外量，因此玩家看到的永远是基础收益。
2. **离线是 25% 速率的线性外推**：真实模拟至多 3600 秒（120 秒窗口、500 ms 挂钟预算），其余按 `k×S/p` 外推，整体再乘 0.25（idle3x → 0.75）；唯一全额结算的是离线期间完成的合同现金。
3. **收益乘数只有一个入口**：`Tu()` 每次都从 `C0`（未乘过的基准）重算 `C`，避免乘子叠加漂移；`econBX` 记录当前 boost 基准倍率，用于把显示值除回去。
4. **层级经济靠 ×30 缩放**：每层价格、瓦特、成本基线全部乘 30（`rM`），使每层都从「同样的相对起点」开始。
5. **防作弊靠「时钟跳变 = 离线结算」**：时钟跳变 >120 秒即走离线公式，没有额外惩罚也没有额外收益。
6. **断网阻断是真的停摆**：`netGate.blocked()` 时主循环累加器归零，不会出现「断网继续产出」。
7. **离线上限 1.5 小时**（idle3x 24 小时），远端配置可覆盖速率（≤1）与上限（≤1440 分钟）。

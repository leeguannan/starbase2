# F — 线上社交 / 公会 / 冲突对抗 / 竞技场 / 排行榜 / 赛季 / 限时活动 子系统技术说明

> 代码根：`irl/main/assets/public`（Capacitor 打包 Web 游戏，PixiJS + Firebase SDK，JS 单行压缩、标识符短名混淆，常量与字符串完整可见）。
> 分析范围：`services/{clans,clans-firebase,clan-push,clash,clash-firebase,arena-live,arena-bots,social,social-firebase,world-feed,vault,vault-firebase,season,map-event-net,launch}.js`、`src/{headhunt,map-event,map-event-hunt,map-event-link,first-pack}.js`、`src/{agency,expedition,event,holiday,launch-window,wheel,scan,first-week}/*`、`config/{clan-clash,clan-vault,map-event,season,season-rewards,social,products}.js`。
> 仓库内**不存在** `firestore.rules` / 云函数服务端源码（`irl/xapk_raw` 仅含 APK），因此服务端校验只能依据客户端契约反推，下文明确标注哪些字段是"客户端可写"。

---

## 1. 系统地图

| 子系统 | 入口文件 | 形态 | 周期 | 在线性 |
|---|---|---|---|---|
| 公会 Clans | `services/clans.js` + `services/clans-firebase.js` | 本地模型 + `clubApi` 云函数 | 常驻；战争每晚 | 本地可离线，云端需登录 |
| 公会战 Clash | `services/clash.js` + `services/clash-firebase.js` + `config/clan-clash.js` | 每周公会对抗（BOSS 7 层） | 周一 00:00 UTC 起 5 天 | 云端签名 + `claimKey` |
| 竞技场（真人） | `services/arena-live.js` | Firestore 直读直写 + `clubApi` | 赛季制（档位周期 1~7 天） | 强在线 |
| 竞技场（AI） | `services/arena-bots.js` | 纯本地模拟 | 赛季制 | 纯离线 |
| 排行榜 | `services/social.js` + `services/social-firebase.js` | `players` 集合 + 事务 | 日榜 + 周榜（周一 UTC 归零） | 需 Firebase |
| 赛季 | `services/season.js` + `config/season*.js` | 纯本地状态机 | 30 天赛季（第 27 天结束） | 纯本地 |
| 猎头 Headhunt | `src/headhunt.js` + `config/headhunt.js` | 日抽 + 付费档位 + 天梯 | 每日 1 次免费 | 依赖 IAP |
| 地图事件 Map Event | `src/map-event*.js` + `config/map-event.js` | 限时 5 天双变体轮换 | 5 天 | 可选云端 PK |
| 代理 Agency | `src/agency/*` | 独立公会代理模拟（`agencyApi`） | 常驻 + 每日补给 | 新系统，RC 灰度 10% |
| 远征 Expedition | `src/expedition/*` | 分队/概率掉落 | 按行程计时 | 纯本地 |
| 限时赛 Event | `src/event/*` | HIGH SHOT 三变体轮换 | 每 30 小时 | 纯本地 |
| 节日促销 Holiday | `src/holiday/*` | 档期 SKU 促销 | 7 个节日档期 | 纯本地 + IAP |
| 增益窗口 Launch Window | `src/launch-window/*` | 周轮换 4 类增益 | 每周 48 小时 | 纯本地 |
| 转盘 Wheel | `src/wheel/*` | 每日免费/金币双盘 | 每日 1+2 次 | 纯本地 |
| 扫描 Scan | `src/scan/*` | 星球遗迹发掘 | 充能 7200s 恢复 | 纯本地 |
| 首周/首包 | `src/first-week/*`、`src/first-pack.js` | 新手 7 日任务册 + 开箱动画 | 首周 | 纯本地 |
| 世界战况 Feed | `services/world-feed.js` | 只读 Firestore 聚合 | 日/周 | 只读 |

---

## 2. 技术底座

### 2.1 Firebase 接入

| 项 | 值 |
|---|---|
| SDK 加载 | 动态注入 `vendor/firebase.js`（`window.OCFirebase`），失败码 `oc/sdk` |
| 命名空间 | `oc-social`（社交/公会）、`agency`（代理系统独立 app 名） |
| Functions 区域 | `us-central1`（`config.functionsRegion` 可覆盖） |
| 认证 | 匿名登录；`cloud.ensureAuth`；未登录错误 `auth/network-request-failed` |
| 超时表 | `sdk 20s / auth 15s / call 10s / read 10s` |
| 通用错误码 | `oc/offline`、`oc/timeout`、`oc/sdk`、`permission-denied`、`deadline-exceeded`、`unavailable`、`cancelled` |

### 2.2 云函数（Callable）

| 云函数名 | 归属 | op 集合 |
|---|---|---|
| `clubApi` | 社交 / 公会 / 竞技场 / 金库 / 公会战 / 推送 | 见 §3.3 |
| `agencyApi` | 新公会代理系统 | `my, block, browse, catalogue, chatDelete, chatReport, chatSend, claimWeek, clanTop, contribute, crewCollect, crewHelp, crewAsk, discovery, discoveryClaim, discoveryPuzzle, discoverySolve, dropClaim, missionClaim, picks, syncProfile, terraform, terraformCharge, terraformAdCharge, terraformClaim, unlockEmblem, create, join, kick, leave, setRole, transfer, update` |

### 2.3 开关与灰度机制

- **Remote Config**：绝大多数子系统用 `rc_<key>` 形式的 latch 或 RC 布尔/数字键控制（如 `season_pass_enabled`、`map_event_enabled`、`headhunt_enabled`、`fw_enabled`）。
- **本地 latch**：`oc.latch.<name>`（localStorage）或 URL 查询参数 `oc_<name>`，取值 `on/off`。仅 `oc.latch.<name>===1` 视为开启（`services/launch.js` 中 `switch` 判定）。
- **Holdout（A/B）**：`agency/ops.js` 与 `first-week` 用 `b = Math.floor(Math.random()*100)`，与 `*_holdout_pct` 比较决定进入 `h`（holdout 抑制组）还是 `o`（实验组）；`__OC_NO_HOLDOUT===true` 可强制全量。玩家分组写入 analytics user property `discovery_group` / `terraform_group`。
- **启动编排**（`services/launch.js`）：`remoteConfig.init → privacy.init → iap.prefetch → ATT → analytics.init → ads.init → iap.init → interstitials.init → rate.init → ads.initialize → analytics.appOpen/gameBoot → 隐私弹窗 → analytics.activateDefaultOnProviders → setUserProperties{adj_network:"Organic"} → iap.reconcile → social.init → ftue.init → notifications.init → welcomeBack/dailyRewards/season/vipOffer init → season.maybeAnnounce → ftue.start`，异常也必须发出 `launch:settled`。

---

## 3. 数据模型

### 3.1 Firestore 集合 / 文档

| 集合 | 文档 | 字段 | 读写方 |
|---|---|---|---|
| `players` | `{uid}` | `name, avatar, country, tier, score, bench, peakTps, weekKey, weekScore, weekBench, trophies, createdAt, updatedAt` | 客户端 `setDoc`/`updateDoc` + `runTransaction` |
| `arenaEntries` | `{seasonId_uid}` | `roomId, seasonId, league, uid, name, avatar, country, trophies, duels, wins, updatedAt` | 客户端直写 `updateDoc`（`updatedAt: serverTimestamp()`） |
| `arenaHits` | `{uid}` | `seasonId, hits: { [对手uid]: { n: increment(1), at: serverTimestamp(), name, avatar, country } }` | 客户端 `setDoc(merge:true)` |
| `mapEvents` | `{eventId}_live` | 实时事件态（读取用） | 只读 |
| `mapEventPlayers` | `{uid}` | `v, w, n, pp, at` | 客户端 `setDoc`（`at: serverTimestamp()`） |
| `worldWars` | `{YYYY-MM-DD}` | `day, phase("paired"\|"settled"), total, pairs[{id, a{clanId,name,tag,emblem{id,color}}, b{...}, result{a,b,winner}}], updatedAt` | 服务端写 / 客户端只读 |
| `worldClash` | `live` | `week, boss{id,name}, startAt, endAt, layers(7), total, pairs[{id, hp, a{clanId,name,tag,emblem,members,hackers,bench,progress,layer,breachedAt}, b{...}, decided{winner,at,by("breach"\|"end")}}], updatedAt` | 服务端写 / 客户端只读 |
| `moderation` | `shadowBans` | `uids: { [uid]: true }` | 服务端写（影子封禁） |
| `chatRooms` | `{clanId}/messages/{id}` | `uid, name, avatar, role, text, createdAt, system, hidden, kind` | 客户端写（clan chat / agency chat） |
| `clanVault`（文档） | `{clanId}` | 服务端金库态（由 `vaultState` 返回） | 服务端 |

### 3.2 客户端本地存档键

| 键 | 归属 | 内容要点 |
|---|---|---|
| `oc_clans` | clans | 本地公会（成员、等级、徽章、战争报名、聊天日志） |
| `oc.latch.clans` / `oc.latch.clash` / `oc.latch.mapEvent` / `oc.latch.mapevent` | 各服务 | 开关 latch |
| `clash_retry, clash_access, clash_zero_days, clash_layer, clash_run_start, clash_run_end` | clash | 战局本地态 |
| `clashKeys` / `vaultKeys` | clash-firebase / vault-firebase | `{uid, claims:[{c,i,k}], buys:{}}`，`k` 为 16~64 位 base64url 随机串的一次性凭证 |
| `oc_firstpack` | first-pack | 首包开箱进度 |
| `oc_mapevent` / `oc_mapEvent` | map-event | 事件态（两种命名并存） |
| `agencyLive` | agency | `{v:1, uid, at, st}` 存活态 |
| `oc.agency.keys` / `oc.agency.lost` | agency | 幂等键 & 离线补发队列（≤6 个 / 30s 冷却） |
| `oc.latch.season` / `oc.latch.clan_push` / `oc.latch.firstpack` | 各服务 | latch |

### 3.3 `clubApi` op 全集

`browse, create, leave, join, apply, withdraw, resolve, update, setRole, transfer, kick, chatSend, chatDelete, donate, donateLeft, warJoin, warRally, unlockEmblem, claimWeek, syncProfile, weekRank, clanTop, clanMembers, chatWatch, markRead, unread, contribute, pushSync, arenaJoin, arenaState, arenaClaim, vaultState, vaultClaim, vaultBuy, clashStart, clashFinish, clashRetry, clashAbandon, clashBuyAccess, clashAdAccess, clashBuyZeroDays, clashSign, clashAdZeroDays, clashClaim, clashClaimLayer`

错误码：`not_found / full / policy / cooldown / bench / already / pending / tag_taken / not_member / forbidden / officers_full / daily_limit / war_closed / in_clan / slow / duplicate / not_ready / donate_limit / arena_paused / arena_tickets_mult / arena_ticket_refills_per_day / pending / invalid / none`。

### 3.4 关键可伪造性结论（读写契约）

| 数据 | 客户端是否可直接写 | 是否有服务端校验信号 | 结论 |
|---|---|---|---|
| `players` 分数（`score/bench/weekScore/weekBench/trophies`） | 是（`setDoc`/`updateDoc`） | 有 `runTransaction` 事务 + **20 秒节流**（`oc/throttled`）+ `serverTimestamp` | 事务只保证不覆盖并发，**不阻止数值伪造**；仓库无 rules 文件，阈值校验依赖服务端规则是否存在 |
| `arenaEntries`（trophies/wins/duels） | 是（`updateDoc`） | 仅 `serverTimestamp` | **可直接伪造** trophies/wins |
| `arenaHits` | 是（`increment` + `merge`） | 计数器用 `increment()`（仍为客户端选择计数目标） | 可重复命中刷量 |
| `mapEventPlayers` | 是（`setDoc`） | 无 | **可伪造** 地图 PK 排名 |
| `chatRooms/*/messages` | 是（`setDoc`/`updateDoc`） | `hidden/kind` 字段由服务端回写用于隐藏 | 客户端可自造发言，服务端可隐藏 |
| `players` 名称/头像/国家 | 是 | 客户端侧校验：名称 3~16 位 `^[A-Za-z0-9 _-]+$`、26 个屏蔽词、头像白名单 9 个、国家码 `^[A-Z]{2}$`；`createdAt` 伪造被回滚标记 `noTrophies/noWeekBench` | 纯客户端校验 |
| 赛季 / 转盘 / 扫描 / 远征 / 节日 / 首周 | 不写云端 | 无 | **完全本地可改**（`services/season.js` 中 `firestore|httpsCallable` 出现 0 次） |
| 公会战结算 | 不可直写 | `clashSign` 签名 + `clashClaim(claimKey, claimVerdict)` + `clashKeys` 一次性密钥 | 服务端权威 |
| 公会金库领取 | 不可直写 | `vaultClaim` + `vaultKeys` 本地一次性凭证（16~64 位） | 服务端权威但凭证由客户端生成 |

---

## 4. 机制详解

### 4.1 公会 Clans（`services/clans.js`）

| 项 | 值 |
|---|---|
| 可见性 | `open` / `by_request` / `closed` |
| 角色 | `owner`（LEADER） / `officer` / `member` |
| 权限 | owner：身份/公告/角色/转让/踢人/申请/聊天管理；officer：公告/踢人/申请/聊天管理；member：无 |
| 名称/Tag | 名 3~20 字；Tag 2~5 位 A-Z0-9；含屏蔽词拒绝 |
| 公告/描述 | 描述 120 字；公告 120 字；聊天 160 字；申请 80 字；踢人理由 40 字 |
| 限流 | 聊天 300 条/日，保留 50 条；日志保留 20 条；申请上限 30 条、TTL 72h；拒绝 24h 冷却；踢人 24h 冷却；退会 5 分钟冷却 |
| 慢操作 | `slowMs = 5000`（关键写操作延迟，防连点） |
| 贡献权重 | `arena:1, stress:3, war:50, donate:1, event:2` |
| 等级 | 上限 50 级；`xpForLevel(n)=round(331*(n-1)^3*(1+0.49*max(0,n-10)/40)/250)*250`；`hp=331*(n-1)^3` |
| 战争窗口 | 报名截止 **19:00 UTC**（`signupEnd=19h`），开战 **20:00 UTC**（`warEnd=20h`），**每夜一场**，战果按日结算记入 `warTr {tr,w,l}`；文案 "War every night. Sign up before 19:00 UTC." |
| 战争名额 | 超出基础名额每 20 分钟 +1 席，上限 3 席（`ne={max:3, bonus:.05, gap:20*60s}`） |
| 战争奖励 | 胜 `gems 30` + `xp [2000,800]`；败 `gems 10` + `xp [400,150]`；胜方 income 至少 +10 |
| 徽章 | 24 个：bolt/shield/star/hex/chip/crown/diamond/ring(0 币)、cube/wave/node/fan/gear/flame/wing/key/signal(0)、atom/eye(100)、rocket/infinity(150)、wolf/kraken(200)、phoenix/dragon(300)；调色板 8 色 `#a98bff #ff4f6d #46e08a #ffb23e #4fd8ff #ff7a2e #f2c94c #e6edf7` |
| 自定义徽章 | `art` 字段长度 ≤8000，正则 `^[MmZzLlHhVvCcSsQqTtAa0-9eE.,+\-\s]+$`；名称大写 ≤16 |
| 排行分享 | `share:0.1`（前 10%）、`maxTop:200`、`pack:"crewJunior"` |
| 聊天富文本码 | `:b: :r: :act: :clan: :m:0 :warrec: :roster :mm: :history :welcome: :rally: :rival: :wf: :es: :ef: :gap: :skip: :line: :wk :answer: :reply: :recruit: :own: :app: :open:` |

### 4.2 公会战 Clash（`config/clan-clash.js`）

| 项 | 值 |
|---|---|
| 赛程 | 周一 00:00 UTC 起 5 天（`weekday0:1, startHourUTC:0, days:5`） |
| BOSS | 6 轮换 `ORACLE-9 / TITAN-X / COLOSSUS / HYPERION / AEGIS-7 / MONOLITH`（按 epoch 1970-01-05 起的周次轮换） |
| 层数 | 7 层：`PERIMETER / PROXY MESH / ICE WALL / HONEYPOT / BLACK ICE / KERNEL / CORE` |
| BOSS 血量 | `max(1e6, 700*(我方强度+对方强度)/2)` |
| 单次跑图 | 20 秒；伤害 `power * 20 * 1 * (1+zeroDays) * exp(gauss(0,0.15))` |
| 进攻名额 | 3 次；8 小时补充；每日广告 +1；宝石买 1 次 20 宝石 |
| 归零日 | 每轮最多 5 次；每周免费 10 次；广告 10 次；加油包 `10 次/30 宝石`、`25 次/65 宝石`、`50 次/120 宝石` |
| 重试 | 每轮 1 次 |
| 碎片 | 3 档 `2e-5→1 / 5e-5→2 / 1e-4→3`，每次额外 +1e-4，上限 60 |
| 信用点 | 胜 ×1.5；单独破层 ×1.25 |
| 奖励 | 胜 `gems 60 + crate gold`；败 `gems 20`；逐层 `cashMin 10/10/15` → `gems 10/15/20` |
| ELO | `hr={k:40, decay:0.9, top:20}`，衰减 0.9 |
| 缓存 | 60s |

### 4.3 竞技场（`arena-live.js` 真人 vs `arena-bots.js` AI）

**段位（LEAGUE_CONST）**

| 段位 | 赛季天数 | 日票 | 升级系数 | 降级系数 | 基础分 | 宝石 | 平方系数 |
|---|---|---|---|---|---|---|---|
| BRONZE | 1 | 25 | 0.90 | 0 | 4.5 | 45 | 0.20 |
| SILVER | 1 | 25 | 0.50 | 0 | 4.25 | 60 | 0.35 |
| GOLD | 3 | 15 | 0.30 | 0.20 | 4.0 | 90 | 0.55 |
| PLATINUM | 3 | 15 | 0.20 | 0.25 | 3.5 | 120 | 0.80 |
| DIAMOND | 7 | 15 | 0.15 | 0.25 | 3.25 | 150 | 1.10 |
| CHAMP1 | 7 | 10 | 0.12 | 0.25 | 3.0 | 165 | 1.45 |
| CHAMP2 | 7 | 10 | 0.10 | 0.30 | 2.75 | 180 | 1.85 |
| CHAMP3 | 7 | 8 | 0.08 | 0.30 | 2.5 | 200 | 2.30 |
| WORLD | 7 | 8 | 0 | 0.35 | 2.25 | 225 | 2.80 |

**共享规则**

- 赛季起点 = `1970-01-05`（周一）+ 4 天（`DAY_OFFSET=4`）；`seasonKey=⌊(day7-4)/seasonDays⌋`；`seasonId = league + "-" + key`。
- 每次胜利 `perWin = round(3*mult)+round(1*mult)`；最大 `maxWin = round(5*mult)+round(2*mult)`；每日对局上限 `tickets*2`。
- 晋级线 `promoteAt=⌊名次*up⌋`，降级线 `demoteAt=⌊名次*down⌋`。
- 名次奖励倍率 `placeMult`：1→3、2→2.4、3→2、4~5→1.6、6~10→1.3、11~20→1、>20→0.75。
- 宝石 `B = round(gems * placeMult * (seasonDays/3) * clamp(名次/20, 0.4, 1))`。

**真人（arena-live.js）**

- `arenaEntries` 文档 id = `seasonId + "_" + uid`；房间 id = `seasonId + "-r1"`；roster 查询 `where("roomId","==") limit 25`。
- 奖杯：每胜 32 分，节流 8s，爆发上限 3，容差 100；新号初始上限 2000。
- 客户端直接 `updateDoc(arenaEntries/{id})` 与 `setDoc(arenaHits/{uid})`；claim 走 `clubApi:arenaClaim(claimKey, claimVerdict)`。
- 影子封禁用户（`moderation/shadowBans`）在榜单中剔除。

**AI（arena-bots.js）**

- 每个席位生成 30 席，扣除真实玩家后由 bot 填充（`bot-00` ~ `bot-29`）。
- bot 强度 `anchor*(0.6+0.55*rnd)`，胜率 `0.55+0.37r`，行动率 `0.55+0.37r`。
- 每日行动次数分布：`act<0.35 → 1~3 次`；`<0.8 → 4~9 次`；否则 `10~17 次`，并受 tickets 上限约束。
- bot 行为完全本地计算，与真人走同一套积分/升降级公式（所以真人赛事也由 AI 补齐席位）。

### 4.4 排行榜（`services/social.js` + `services/social-firebase.js`）

| 项 | 值 |
|---|---|
| 指标 | `bench`(RANGE)、`trophies`(TROPHIES)、`revenue`(TOTAL REVENUE)、`weekBench`(RANGE GAINED)、`weekRevenue`(REVENUE THIS WEEK) |
| 榜容量 | 客户端 `boardSize=100`；服务端 `readBoard` limit 100~200 |
| 周榜归零 | `weekKey` = 周一 UTC 的 `YYYY-MM-DD`；`weekResetsAt` = 下一个周一 UTC 零点 |
| 名称规则 | 3~16 位 `^[A-Za-z0-9 _-]+$`，默认前缀 `Manager-`，26 个屏蔽词 |
| 头像 | 9 个：human / chip / gpu / fan / bolt / wave / cube / node / core |
| 国家 | 约 150 项 `ISO2 → 名称` |
| 等级段（普通） | CINEMA / CONCERT HALL / THEME PARK / STADIUM / ARENA / RESORT / EXPO（7 档） |
| 等级段（芯片榜） | VENUE 1~4 OF 4（映射 CINEMA/CONCERT HALL/THEME PARK/STADIUM）+ QUANTUM 1~4（TRANSMON / ION TRAP / ATOM GRID / MAJORANA），共 8 档 |
| 写榜节流 | 20 秒一次（`oc/throttled`），`scoreMax=1e300`、`rangeMax=1e9`、`tierMax=8` |
| 本地榜单（mock） | seed=20261008，size=2400，epoch="2026-10-01"，每日增长 0.18 |
| 榜单过滤 | `where("weekKey"==)` / `where("country"==)` / `where(metric>0)` + `orderBy(desc)`；`getCountFromServer` 取总数；至少拉取 25 条 |

### 4.5 赛季（`services/season.js` + `config/season.js` + `config/season-rewards.js`）

| 项 | 值 |
|---|---|
| 赛季长度 | 30 天，第 27 天结束（`endingDay`），`restartOnComplete=true`（完成后次日开新赛季） |
| 等级 | 上限 30 级，`xpPerLevel=200`；`levelGemPrice=50` 宝石买级 |
| 通行证 | free / pro（$4.99）/ elite（$19.99，额外 +5 级 + 赛季边框）；PRO 轨额外 +5 级 |
| 通行证加成 | `bonus={xpPer:200, cap:30}`；档位文案 PRO "+400%"、ELITE "+650%" |
| 签到 | 首签 200 XP，日签 20 XP |
| 任务 | 每日 4 条（首日 `day1Quests={count:4,xp:45}`）、每周 4 条（`xp:100`，第二周 150）；档位 quick(20 XP) / steady(30) / big(40) / long(40) / video(20) |
| 任务刷新 | 每日 1 次；可付费/广告刷新，swap 次数受 `swaps` 限制 |
| 广告 XP | `adXp={xp:10, perLevel:2~3, step:5, max:30, cap:3}`，位置 `season_xp`；每日上限受 RC `season_ad_xp_cap` 控制 |
| 社交/活动任务 | `socialDaily=1`、`eventDaily=1`、`eventWeekly=1`（活动周任务需 `eventWeekMinH=48` 小时游戏时长） |
| 成长斜坡 | `ramp={dayGrowth:0.04, stageGrowth:0.6, stageFrom:2, stageMax:7}`（前期任务 XP 低，后期按天/阶段线性成长） |
| 现金门槛 | `cashHoldSec=300`（现金达标才结算）、`cashFloorPerMin=30`、`slateMaxMin=30` |
| 关闭购买 | `purchaseCloseMin=10`（赛季结束前 10 分钟关闭购买） |
| 结转 | `carriedMax=99`（未领取奖励顺延下季） |
| 赛季名 | 30 个：FIRST LIGHT … ESCAPE VELOCITY |
| XP 指标 | fix / buy / job / researchStart / researchDone / packOpen / cardGet / cardUp / video / playMin / earnCash / cardLevel / earnMin / daily / offline / moveUp / world / gemsSpend / questClaim / arenaFight / arenaWin / clanGive / clashHack / mapLay / mapScan / mapCable / mapCity（部分带 `requires` 与最小权重） |
| 奖励轨 | free 30 级（gems 2~15 / crewJunior·crewSenior 包 / boostSec 900~1800）、pro 30 级（gems 10~50 / boostSec 900~2700）、elite 30 级（gems 50~200 / boostSec 1800~7200 / crewSenior×5）、额外 `bonusCrate`、边框 GOLDEN WINGS |
| 通行证成本 | crewJunior 30 宝石 / crewSenior 60 宝石（`packGems`） |
| 存储 | **纯本地**：`{v:1, season, start, xp, claimed[], owned{pro,elite}, carried{pro,elite}, txns[], quests{…}, weekly{…}, checkInSeason, announced, pitched, recap, cosmetics{owned,equipped}, bonusClaimed, done, stats{questsDone, levelsBought}}` |

### 4.6 猎头 Headhunt（`src/headhunt.js` + `config/headhunt.js`）

| 项 | 值 |
|---|---|
| 槽位 | `free` / `top` / `gem` |
| 免费抽 | 每日 1 次（`headhunt_free_per_day=1`），权重 common 75 / rare 20 / epic 5 |
| 宝石抽 | `headhunt_gem_price=120` 宝石，出 epic |
| 付费档位 | `headhunt_1` $1.99（rare + 50 宝石）、`headhunt_2` $4.99（epic + 210）、`headhunt_3` $9.99（legendary + 60）、`headhunt_4` $19.99（legendary + 900） |
| 天梯衰减 | `headhunt_ladder_decay_days=3`（每 3 天衰减一档） |
| 解锁条件 | `headhunt_unlock_chip=2`、`headhunt_unlock_play_min=30`、`headhunt_unlock_session=2` |
| 付费福利 | `headhunt_payer_free_gems=40` |
| 埋点 | `headhunt_take` |

### 4.7 地图事件 Map Event（`config/map-event.js` + `src/map-event.js|map-event-hunt.js|map-event-link.js`）

**通用骨架**

| 项 | 值 |
|---|---|
| 轮换 | `epochMs = 2026-10-15T07:00Z`，周期 5 天，变体轮换 `["hunt","link"]` |
| 变体 | `link` = TOUR ROUTE / MAPS / STOPS / TURBO；`hunt` = TALENT HUNT / TIPS / STARS / SWEEP（另有精简变体 `t`，同字段覆盖） |
| 掉落 | 每 4 小时 4 档，保留 3 档，首档 1 档 |
| 银行 | 上限 40（事件币） |
| 复活 | 每场 3 次（通用）/ 5 次（每城 1 次） |
| 宝石包 | 12/30 宝石、40/90 宝石（best 档）；每日宝石上限 120 |
| 现金购买 | 5 档起步 10 现金，增长 1.6，每日最多 5 次 |
| 结算折算 | 剩余事件币每 25 折 1 宝石 |
| 箱子 | `event_crate_small`(cur25/boost1/gems40)、`event_crate`(cur70/boost2/gems100)、`event_crate_big`(cur160/boost5/gems220)；crateValue {cur:2, boost:20} |
| 最后机会 | 结束前 12 小时且进度落后 15% 内触发 |
| 结束提醒 | 结束前 3 小时推送 |
| 来源乘数 | daily 5、offline 3、job 3、wave 1、clear 2、attack 1、breach 1、bug 1 |
| 里程奖励 | 12 档 track；link 里程 10→480，hunt 里程 2→44；溢出里程碑 link 60 / hunt 6，最多 10 次，gems 5，份额 0.5，卡 common 0.75/rare 0.25，包 crewJunior |
| RC 键 | `map_event_enabled / map_event_currency / map_event_src_mult / map_event_drop_h / map_event_gem_cap / map_event_pack / map_event_rv_out / map_event_last_chance / map_event_drops / map_event_ends / map_event_live / map_event_open` |

**变体 A — LINK（TOUR ROUTE，铺设线路）**

| 项 | 值 |
|---|---|
| 线路 | cable 120；slots 3（开第 4 格需 100 宝石）；同时在线上限 5（slot4Live=1） |
| 完美度 | 10% 判定 perfect；mult `[1,3,10]`，阈值 `multAt [0,30,100]` |
| 保持 | hold 6 |
| 涡轮 | 25 宝石 / 最短 30 站 / 完美 40% |
| 重复事件 | 每 24h 一档：24h→cur×2；48h→cash≥2；72h→cur×3；96h→cur×4；120h→`live`（top 1，basic 3，包 crewSenior+crewJunior） |
| 公会 | clanPoints 2；clanMatchXp 100 |
| 伙伴系统 | 上限 5；伙伴分享 40%（leader 20%）；空闲 24 分钟切断；nudge 8 小时；伙伴类型 steady 50%/rate .5、fast 25%/.8、slow 20%/.3、ghost 5%/.05；会话 3~5 次，单次 10~40 分钟，活跃时段 7:5~23:5，跟随率 0.5，burst 12~22 分钟、速率 0.7，ghost 回复率 0.4；真人伙伴：活跃 60 分钟、分享 3、领先 9、轮询 5 分钟、可见 12 分钟 |
| 皮肤 | ATLANTIC-1 / PACIFIC-7 / ARCTIC-3 / INDIAN-5 |
| 变体词 | PERFECT ×2 / LONG HAUL(cable150, repMult1.5) / RUSH HOUR / CLAN |

**变体 B — HUNT（TALENT HUNT，网格挖宝）**

| 项 | 值 |
|---|---|
| 城市 | 15 座；每 4 城一网格 |
| 网格形状 | 城市 5 → 1x2 / 2x2；6 → 加 1x3；7 → 1x2 / 1x3 / 2x2 / 2x3；最后一档 4 形状 |
| 战利品 | cash 60% / ping 12% / gem 3% / key 1%；数值 cash 1~3、ping 1、gem 2、key 1 |
| 扫荡 | sweep 25 宝石；trace 15 宝石，每城 1 次复活 |
| 藏宝处 | 15 档（min 2~30）：cur 2~4、gems 5/10/15/20、满 18 档出卡（common .7 / rare .3）、满 30 档 gems 20 + 卡（rare .8 / epic .2）；包池 crewJunior，crew 线 crewSenior/crewJunior |
| 加时 | min 10 → cur 2 |
| 赛制 | 32 强（size 30）：冠军 gems 100 + crewSenior；3 名 gems 60 + crewJunior；10 名 gems 30；20 名 gems 15；30 名 gems 5；中位 22 名；top 40/48 |
| 皮肤 | HIDDEN STARS / LOST TOURISTS / BACKSTAGE / STREET ACTS |
| 变体词 | BIG NIGHT(vaultMult1.25) / LUCKY LOOT(lootMult2) / FREE TRACE(freeTrace2) / DEEP SCAN(sizeAdd1, vaultMult1.5) |

**联机 PK（`services/map-event-net.js`）**

- Firestore：`mapEvents/{id}_live`（只读）、`mapEventPlayers/{uid}`（客户端直写 `{v:1,w,n,pp,at:serverTimestamp()}`）。
- 伪造 mock 对手 10 人：kernix/PL、hexqueen/DE、bytewolf/US、novaflux/BR、qbit_zen/JP、synthra/FR、r00tkit/NG、lumen-ops/KE、darkfiber/IN、pingpong/ZA。
- 时间常量：30 小时 / 5 小时 / 10 小时。

### 4.8 代理 Agency（`src/agency/*`）

| 项 | 值 |
|---|---|
| 入口 | 解锁阶段 2；座位 30；副手 2；创建消耗 50 宝石；名 3~20 / Tag 2~5 / 留言 160 字 |
| 等级 | 30 级；`xpFor(lv)=round(238*(lv-1)^2.19/50)*50` |
| XP 来源 | 补给掉落 20（上限 20）、发射每 25 次 1 点（上限 40）、扫描 10（上限 60）、远征 20（上限 60）、飞行 10（上限 50）、协助 10（上限 50） |
| 解锁（GRANTS） | Lv1 每日免费 SUPPLY DROP；Lv3 +1 扫描充能；Lv5 远征 -5%；Lv8 离线 +15min；Lv12 CREW CALL +1 副本；Lv15 远征全局 -10%；Lv20 离线 +30min；Lv25 扫描 +2；Lv30 补给包 +5% |
| 周任务 | 5 档 MOON / MARS / JUPITER / SATURN / HELIOPAUSE；需求 `common3 / rare1 / epic1`；奖励 `{gems3,scans1}` → `{gems10, pack crewSenior}` |
| 徽章 | 24 个 emblem（star…dragon），premium 档 0~300；8 色调色板 |
| 牌面 | `card={max:5, sites:[3,5,7,9]}` |
| 补给 | SUPPLY DROP 每日 key `drop:YYYY-MM-DD`；MISSION key `mission:<week>:<tier>` |
| CREW CALL | `crewAsk` → `crewHelp`（+XP，偶得 +1 宝石）→ `crewCollect` |
| 行星勘探 | 稀有度 COMMON / RARE / EPIC / LEGENDARY；8 类星球（HOT GIANT / RINGED GIANT / SUPER-EARTH / OCEAN / ICE / ROCK / LAVA / DESERT WORLD）；成员协作搜索，`catalogue` 升级缩短搜索 %；op `discovery / discoveryPuzzle / discoverySolve / discoveryClaim` |
| 改造 | 扇区改造需 charge，广告 +1 charge（`terraformAdCharge`），`terraformClaim` 结算 "N sectors terraformed" |
| 云端 | `agencyApi`（独立 Firebase app `agency`），`chatRooms/{clanId}/messages` orderBy createdAt desc limit 100 |
| 离线 | `oc.agency.lost` 队列补发（≤6 个 / 30s 冷却），`oc.agency.keys` 做幂等 |
| 灰度 | `discovery_enabled` / `terraform_enabled`，各 `*_holdout_pct=10` |

### 4.9 远征 Expedition（`src/expedition/*`）

| 项 | 值 |
|---|---|
| 解锁 | 阶段 3；小队 2，第二队 500 宝石；广告减免 30 分钟，每日 5 次 |
| 保底 | 8 次未出 ARTIFACT 必进保底（`pityAfter`） |
| 区域（8） | DEBRIS FIELD(stage3, 1~2h)、MOON(stage5, 2~4h)、MARS(stage9, 2/4/8h)、DEEP SPACE(stage11, 4/8/12h)、FLARE BELT(stage13, 4/8h)、TWILIGHT LINE(stage14, 4/8/12h)、LAVA FIELDS(stage16, 8/12/16h)、ICE SHELF(stage19, 8/16/24h)；每区 2~3 档行程 |
| 掉落档位 | 6 档：COMMON / UNCOMMON / RARE / EPIC / LEGENDARY / ARTIFACT；权重例：63/24/6.5/1.4/0.1/5 |
| 档位内容 | cash / boost / gems 组合（如 w60/20/20）；第 6 档为 art（权重 1，artGems 80） |
| 遗物 | 24 件（12 基础 + 12 proxima）：sat / toolbag / capsule / plaque / icecore / glass / probe / fossil / crystal / core / signal / comet；proxima：flarestone / buoy / shieldtile / moss / seedpod / mapstone / ingot / cinder / firegem / beacon / diamond / cryocell。效果 fx：income / research / trip / offlineCap / offlineRate / boost / cash / gems / odds / skips |
| 数值系数 | cashPow 0.6、gemPow 0.5 |

### 4.10 限时赛 Event（`src/event/*`，HIGH SHOT）

| 项 | 值 |
|---|---|
| 事件时长 | 30 小时；`epoch=17954784e5`；事件 ID 形如 `E<序号>` |
| 变体轮换 | `highshot` → `redline` → `duel`（30 小时一轮） |
| 门票 | 初始 5，上限 5，每 30 分钟回 1；广告 +3 票（每日 3 次）；宝石包 5 票/20 宝石（每日 3 次） |
| 目标分 | 基础 80，台阶 `[92,4] / [96,1] / [98,0.5]`，上限 98 |
| 检查点 | 6 名 +5 / 3 名 +10 / 1 名 +15 |
| 得分 | perfect 10 / good 4 / red 2；等级倍率 `lvMult 0.1`，上限 30% |
| 赛道奖励 | 200 gems3、500 boost10、900 cash15、1400 gems3、2000 boost20、2800 cash20、3800 gems5、5000 cash30、6400 boost30、8000 pack1 |
| 溢出 | 每 1200 分 overflow，cashMin 10 |
| 热区 | flightHeat 2 |
| Redline | 分区 `[.3,.21,.16,.13,.11,.095,.08,.07]`，每区 5 秒、40 分；燃料系数 0.9 |
| Duel | 5 个奖杯 BRONZE~DIAMOND，目标分 85~98，spread `[2,1.75,1.5,1.25,1]`，胜分 `[60,100,150]`，奖杯步进 0.25，失败分摊 0.5，奖杯奖励 150 |
| 榜单 | 取前 100 |

### 4.11 节日促销 Holiday（`src/holiday/*`）

| 项 | 值 |
|---|---|
| 档期（7） | 圣诞 12/12~12/26（flashH56 / presentH32）、元旦 12/30~1/2、情人节 2/11~2/15、复活节（复活节前 3 天 ~ 后 2 天）、夏季 6/21~6/28（flashH56）、万圣节 10/20~11/1（flashH56）、黑五（感恩节后第 4 天起 4 天） |
| 档期封顶 | 覆盖上限 21 天；置顶上限 7 天、缓冲 10 分钟 |
| SKU | hero $19.99、mega $49.99、deal $9.99、pick $1.99/$4.99/$9.99、flash $4.99 |
| 英雄包 | gems 2000 + 20 个 elite 包 + 5 legendary + 换购 500 宝石 |
| 巨 Mega | gems 5000 + 40 包 + 14 legendary + 换购 1000 宝石 |
| 折扣 deal | gems 1100 |
| 自选 pick | gems 300/800/1600 + 包 5/11/22（crew 变体带 legendary 1/2） |
| 限时 flash | gems 600 + 10 包 + 2×收益 12h + cash 60 |
| 赠礼 present | gems 50 + 1 包 |
| 价值换算 | gemsPerUsd 55、pack 54、legendary 500；包默认 crewSenior |
| 卡片锁 | `card:xx-YYYY`（`/^card:[a-z]{2}-[A-Za-z0-9_.-]{1,40}$/`），锁定后 slot/rung/kind 绑定不可换 |
| 弹窗 | 会话内 45 秒、最多 5 次 |
| 本地状态 | `{v:1, ev:{}, pins:{}, paid:[]}` |

### 4.12 增益窗口 Launch Window（`src/launch-window/*`）

| 项 | 值 |
|---|---|
| 轮换 | epoch `2026-11-28T00:00Z`，周期 7 天，长度 48 小时，解锁阶段 3 |
| 顺序 | `["exped","race","scan","research"]` |
| TRANSFER WINDOW | 远征时长 -25%（mult 0.75，dir=time） |
| PERIGEE | 竞速宝石 ×2（mult 2，dir=pay） |
| FULL MOON | 扫描恢复速度 ×2（mult 2，dir=rate） |
| SOLAR ECLIPSE | 研究速度 -20%（mult 0.8，dir=time） |
| 机制 | `lwRules={slot, kindOf, at, next, spans, warp, unwarp}`，warp/unwarp 按倍速折算时长 |

### 4.13 转盘 Wheel（`src/wheel/*`）

| 项 | 值 |
|---|---|
| 每日次数 | 免费 1 次 + 金币 2 次（`goldSpins`） |
| 免费盘 | cash2(w26)、tickets1(w18, alt cash2)、cash3(w18)、scans1(w14, alt cash3)、tickets2(w12, alt3)、pack1(w4)、tickets3(w6, alt5)、gems5(w2) |
| 金币盘 | cash10(w22)、tickets4(w18, alt15)、cash20(w16)、scans2(w14, alt15)、gems10(w10)、cash30(w9)、tickets6(w10, alt20)、gems50(w1, jackpot) |
| 表演 | spinMs 4200、6 圈、落点抖动 0.7、提示延迟 700ms、提示停留 20s |
| 计量 | 累计 14 次（`meterSpins`）得 gems 30 |
| 状态 | `{v:1, un, freeDay, goldDay, goldCount, promptDay, spins, meter, owe[], b(holdout 0-99), g("h"/"o"/"x")}` |

### 4.14 扫描 Scan（`src/scan/*`）

| 项 | 值 |
|---|---|
| 解锁 | 阶段 5；充能上限 4；充能恢复 7200s（2h） |
| 每日广告 | 4 次加充能 |
| 储藏 | bankMax 10 |
| 命中角度 | hot 22° / warm 45° / spread 60° / gap 20°；hitDeg 9° |
| 目标 | 9 个星球 × 8 个遗迹 = 72 处（EARTH RARE EARTH DEPOSIT … PROXIMA C DEEP ICE VEIN / RIGIL B KELP REEF / CHIRON RING ORE SEAM / TOLIMAN B GLASS SAND DUNE） |
| 标记 | 最多 12 处；已采集型遗迹 10% 概率、14400s 后、间隔 7200s 再生 |
| 收益 | 采集完成 gives `doneIncome` 1.02 比例加成 |
| 热度 | FAR / NEAR / CLOSE |
| 规则函数 | `scanRules={ang, place, spot, reload, targets, scan, reward, done, income}` |

### 4.15 首周 / 首包

**首周任务册（`src/first-week/ui.js`）**

| 天 | 任务 |
|---|---|
| 1 | BUILD CARGO、BUILD THE LANDING PAD、FINISH YOUR FIRST RESEARCH、CLAIM A DAILY REWARD |
| 2 | BREAK YOUR FIRST RANGE MILESTONE、OPEN YOUR FIRST CREW PACK |
| 3 | OPEN LAUNCH SITE 2 |
| 4 | FINISH YOUR FIRST RACE、ACQUIRE A NEW ROCKET |
| 5 | OPEN LAUNCH SITE 3、SEND YOUR FIRST EXPEDITION |
| 6 | OPEN LAUNCH SITE 4 |
| 7 | REACH THE MOON MILESTONE |

- 每日总积分 20，按当天任务数均分（`pts = round(20 / 当天任务数)`）；全周合计 140 分。
- 每日登录奖励：第 1 天 gems10、2 天 crewJunior×1、3 天 gems20、4 天 crewJunior×2、5 天 gems30、6 天 gems40、7 天 crewSenior×1（★ 里程碑，积分 = 20×day）。
- 状态 `{v:1, el, st, b, g, c{race,exp,daily}, hi{site,research,milestone,pack,cargo,pad,rocket,daily,moon}, done{}, cash{}, paid{}, ch[7], seen}`；`fw_enabled` / `fw_holdout_pct=0`。

**首包开箱（`src/first-pack.js`）**：ELITE CREW PACK 开箱动画，等待方式三选一（`jobX2` 加速、`chips`、纯等待），含落点/旋转交互、卡牌 `crewSenior`/`epic` 发放（`silent` 通道），本地键 `oc_firstpack`。

### 4.16 世界战况 Feed（`services/world-feed.js`）

| Feed | 文档 | 结构 |
|---|---|---|
| 每日战争 | `worldWars/{YYYY-MM-DD}` | `phase`（paired / settled）+ `pairs`（双方公会 tag/emblem/结果 a/b/winner） |
| 公会战 | `worldClash/live` | `boss`、`startAt/endAt`、`layers=7`、`pairs`（hp、双方公会详情、`decided{winner,at,by}`） |
| 影子封禁 | `moderation/shadowBans` | `uids{}`，命中者在榜单/对手列表中剔除 |
| 对手（Rivals） | 由 `players` 派生 | id 形如 `p:<uid>`，`bench>0` 才入选，`real:true` |

### 4.17 内购 SKU（`config/products.js`，idPrefix `com.studioadept.launchpad.`）

| SKU | 价格 | 品类 | 内容 |
|---|---|---|---|
| no_ads | $9.99 | 非消耗 | 去广告 + 200 宝石 |
| income_2x / income_3x | $4.99 / $9.99 | 非消耗 | 全局收益 ×2 / ×3 永久 |
| idle_3x | $4.99 | 非消耗 | 离线收益 ×3，离线存储 ≤24h |
| welcome_pack | $1.99 | 消耗 | 250 宝石 + 2×收益 24h + 30min 现金 |
| welcome_pack_last | $1.99 | 消耗 | 300 宝石 + 2×收益 24h + 1h 现金 |
| vip_bundle | $19.99 | 非消耗 | 去广告 + 2×收益 + 520 宝石 + 2 legendary + 7 日后补 1100 宝石 |
| ladder_1 | $19.99 | 消耗 | 1700 宝石 + 10 elite 包 + 2 legendary |
| ladder_2 | $49.99 | 消耗 | 3500 宝石 + 30 elite 包 + 12 legendary |
| card_bundle | $9.99 | 消耗 | 300 宝石 + 10 elite 包（保底 legendary）+ 2 legendary |
| season_pro | $4.99 | 消耗 | PRO 轨 + FREE 奖励翻倍 |
| season_elite | $19.99 | 消耗 | PRO+ELITE 轨 + 5 级 + 赛季边框 |
| headhunt_1..4 | $1.99/$4.99/$9.99/$19.99 | 消耗 | rare+50 / epic+210 / legendary+60 / legendary+900 宝石 |
| holiday_hero / mega / deal | $19.99/$49.99/$9.99 | 消耗 | 节日槽位（value 5580 / 14160 / 1100） |
| holiday_pick_1..3 | $1.99/$4.99/$9.99 | 消耗 | 自选档（rung 1~3，value 570/1394/2788） |
| holiday_flash | $4.99 | 消耗 | 限时档（value 1140） |
| gems_100/255/520/1100/2750/6300 | $1.99/$4.99/$9.99/$19.99/$49.99/$99.99 | 消耗 | 纯宝石（productId `gems_1`~`gems_6`） |

---

## 5. 关键常量速查

| 常量 | 值 | 出处 |
|---|---|---|
| 公会战报名截止 / 开战 | 19:00 / 20:00 UTC | `services/clans.js` |
| 公会战时长 | 5 天（周一 00:00 UTC 起） | `config/clan-clash.js` |
| BOSS 血量公式 | `max(1e6, 700*(A+B)/2)` | `config/clan-clash.js` |
| 单轮攻击次数 | 3（8h 补充，广告 +1/日，20 宝石/次） | `config/clan-clash.js` |
| 归零日 | 每轮 ≤5 次，每周免费 10 / 广告 10 | `config/clan-clash.js` |
| 赛季长度 / 结束日 / 最大等级 | 30 天 / 第 27 天 / 30 级 | `config/season.js` |
| 赛季 XP / 级 / 买级 | 200 / 200 / 50 宝石 | `config/season.js` |
| 写榜节流 | 20 秒 | `services/social.js` |
| 榜单容量 | 100（服务端上限 200） | `services/social.js` |
| 竞技场席位数 | 30 | `services/arena-bots.js` |
| 竞技场赛季周期 | 1~7 天（按段位） | `services/arena-bots.js` |
| 地图事件周期 / 轮换 | 5 天 / hunt↔link | `config/map-event.js` |
| 代理等级上限 / 座位 | 30 / 30 | `src/agency/config.js` |
| 代理灰度 | discovery、terraform 各 10% holdout | `src/agency/ops.js` |
| 限时赛时长 | 30 小时 | `src/event/config.js` |
| 增益窗口 | 每周 48 小时 | `src/launch-window/*` |
| 转盘每日 | 免费 1 + 金币 2 | `src/wheel/*` |
| 扫描充能 | 上限 4，恢复 7200s | `src/scan/*` |
| 首周任务 | 12 个 / 7 天 / 140 分 | `src/first-week/ui.js` |
| 金库容量 | `base[2000,2250,2500,2500,2750,3000]`，每级 +4%，上限 26 级 | `config/clan-vault.js` |
| 金库 bot 贡献 | 每成员每天 185 点，系数 0.6~1.2，补算 7 天 | `config/clan-vault.js` |

---

## 6. 附录：主要导出与函数清单

- `services/clans.js`：`profile/clan/apply/join/leave/kick/setRole/transfer/announce/donate/war(join|signup|ready|result)/chat(send|delete|report|history)/emblem(unlock|equip)/memberList/rank` 等。
- `config/clan-clash.js` 导出：`windowOf / bossOf / strength / hrOf / pair / hpFor / rng / damage / shardsFor / layerOf / ratioPos / etaSec / eloUpdate / hash / refill / creditsFor / xpFor / decayE / layerName`。
**全局规则对象（挂在 `globalThis.OCG` 上，各 `rules.js` 负责装配）**

| 全局名 | 键 |
|---|---|
| `OCG.scanRules` | `ang, place, spot, reload, targets, scan, reward, done, income` |
| `OCG.expedRules` | `AREA, ART, artsOf, mods, odds, roll, amount, findText, nextDry, tripSec, artChance` |
| `OCG.lwRules` | `slot, kindOf, at, next, spans, warp, unwrap` |
| `OCG.holidayRules` | `easter, blackFriday, span, sane, windowOf, eventAt, live, latest, upcoming, rung, slotOf, skuOf, usdOf, contents, value, stamp, clean, cards, norm, rec, pinRung, pin, route, settle, paidOf, popupDue, popped, dayKey` |
| `OCG.hsRules` | `eventOf, eventEnd, fresh, roll, refill, nextTicketAt, target, zone, checkpoints, duelRound, duelFree, mult, score, apply, roadDue, challenges, bracket` |
| `OCG.wheelRules` | `norm, dayOf, wedges, odds, rollSlice, landingDeg, status, spin` |
| `OCG.mapEvent / mapEventForce / mapEventDev / mapEventNames / mapEventLink / mapEventHunt` | 地图事件配置与两个变体（`config/map-event.js`） |
| `OCG.AGENCY` | 代理系统配置（`src/agency/config.js`） |

**其它导出**
- `services/clans.js` → `OC.services.clans`：`visible / state / refresh / browse / create / join / apply / withdraw / resolve / leave / update / setRole / transfer / kick / chat{messages, subscribe, send, remove, state, markRead, unread} / contribute(kind∈arena|stress|war|event) / donate / donateState / dutyToday / dutyMark / dutySince / XP_PER_POINT(=2) / DAY_CAP({arena:2000, stress:600}) / POINTS({arena:1,stress:3,war:50,donate:1,event:2})`；另有 `warSignups(count)`、`forceWarPhase("war"|"signup")` 供内部/GM 使用。
- `config/clan-clash.js`：`windowOf / bossOf / strength / hrOf / pair / hpFor / rng / damage / shardsFor / layerOf / ratioPos / etaSec / eloUpdate / hash / refill / creditsFor / xpFor / decayE / layerName`。
- `src/agency/*`：`config`（AGENCY）、`net`（`agencyApi` 客户端）、`discovery` / `terraform` / `ops` / `screens` / `ui`。

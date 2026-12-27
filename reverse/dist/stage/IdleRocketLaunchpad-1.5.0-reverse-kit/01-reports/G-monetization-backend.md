# G. 商业化、内购、广告、远程配置、埋点与云存档技术说明

## 0. 范围、方法与结论摘要

- 分析根目录：`/Users/gary/Documents/deepseek-harness/default-workspace/irl/main/assets/public`。这是 Capacitor 包装的 PixiJS Web 游戏；所有文件是单行压缩 JavaScript，统一通过 IIFE 写入 `window.OC`。
- 静态读取全部 27 个指定模块；对 51 KB 的事件注册表、57 KB 的 IAP 服务、52 KB 的云存档采用 Node `vm` 仅在空沙箱求值纯配置，并配合正则抽取、分号换行与函数级片段阅读。未执行游戏逻辑、未联网、未修改源码。
- 主要配置入口与数量：`OC.CONFIG.products` 29 个 SKU；`OC.CONFIG.iapCatalog` 29 个商品目录项、2 个宝石兑现金项、2 个赠钻广告项；`OC.CONFIG.ads.rewarded` 45 个激励位；`OC.CONFIG.analyticsEvents.events` 198 个注册事件；`OC.CONFIG.remote.defaults` 224 个键、`limits` 153 个数值边界；`OC.CONFIG.notifications` 21 个通知类型、40 个 ID 槽位、3 个通道。
- 内购是**客户端主导的本地发奖**：真实商店流程由 `OCNative.store` 承担；Web 层另做 Google Play 离线 RSA 验签、可选 `playVerify` 云函数和可选 Adjust 校验；随包默认 `iap_signature_enforce=true, iap_signer_enforce=false, iap_server_verify=false, iap_server_enforce=false`，没有强制服务端收据验证。
- 广告仅通过原生桥 `window.OCNative.max` 接 AppLovin MAX；Web 包不含 AdMob、Unity Ads、ironSource 等第二套 SDK，也没有硬编码 MAX SDK Key 或 ad unit ID。Web 只定义 45 个激励位、2 个插屏位，并在 mock 模式模拟。
- 云存档开启、仅 `android` 平台；Firestore 主文档 + 恢复归档 + 备份子集合，客户端 JSON 规范化后用 SHA-256 校验，整文档比较并交换、轮询/退避，不是字段级实时同步；核心不可变包是 `OC.vault` 的 `{b:1,sv:5,gen,at,items,raw,tokens}`。

## 1. 内购（IAP）

### 1.1 商品清单

真实商店 SKU 为 `com.studioadept.launchpad.` + 下表 `productId`。注意客户端 `sku` 与发给商店的 `productId` 不完全相同：`welcome_pack_last` 复用 `welcome_pack`，`gems_100…6300` 映射到 `gems_1…gems_6`。价格列是 `stubUsdPrice`/目录 `priceTiers` 的美元参考价；原生商店加载成功后 UI 使用商店返回的本地化 `price`。

| 客户端 SKU | 商店 productId | 类型 | 参考价 USD | 分区 / 标题 | 奖励或权益（`grants`） |
|---|---|---|---|---|---:|
| `no_ads` | `no_ads` | nonConsumable | $9.99 | offers / REMOVE ADS | `entitlement:noAds` + 200 gems；仅去强制插屏，激励仍可选 |
| `income_2x` | `income_2x` | nonConsumable | $4.99 | offers / 2× INCOME PACK | `entitlement:income2x`，全局收入永久 ×2 |
| `income_3x` | `income_3x` | nonConsumable | $9.99 | offers / 3× INCOME PACK | `entitlement:income3x`，全局收入永久 ×3 |
| `idle_3x` | `idle_3x` | nonConsumable | $4.99 | offers / 3× IDLE INCOME | `entitlement:idle3x`，离线收入 ×3、离线上限 24h |
| `welcome_pack` | `welcome_pack` | consumable | $1.99 | welcome / WELCOME PACK | 250 gems + `boostSec:86400`（2× 收入 24h）+ `cashMinutes:30` |
| `welcome_pack_last` | `welcome_pack` | consumable | $1.99 | welcome / COMMANDER PACK | 300 gems + `boostSec:86400` + `cashMinutes:60`；同 IAP，靠客户端 SKU 区分档位 |
| `vip_bundle` | `vip_bundle` | nonConsumable | $19.99 | bundles / VIP BUNDLE | `entitlement:vip,includes:[noAds,income2x]`；520 gems（条件满足改 1100）+ 2 张 `crewSenior` legendary |
| `ladder_1` | `ladder_1` | consumable | $19.99 | ladder / ORBIT SUPPLY | 1700 gems + 10 个 `crewSenior` 卡包 + 2 张 legendary `crewSenior` |
| `ladder_2` | `ladder_2` | consumable | $49.99 | ladder / DEEP SPACE SUPPLY | 3500 gems + 30 个 `crewSenior` 卡包 + 12 张 legendary `crewSenior` |
| `card_bundle` | `card_bundle` | consumable | $9.99 | bundles / CARD BUNDLE | 300 gems + 10 个 `crewSenior` 包（`5+5`，`min:"legendary"`）；描述称 2 legendary |
| `season_pro` | `season_pro` | consumable | $4.99 | season / SEASON PASS PRO | `{season:"pro"}`：本季 PRO 轨道，FREE 奖励可再领一次 |
| `season_elite` | `season_elite` | consumable | $19.99 | season / SEASON PASS ELITE | `{season:"elite"}`：PRO+ELITE、+5 级、赛季头像框 |
| `headhunt_1` | `headhunt_1` | consumable | $1.99 | headhunt / TOP TALENT · RARE | `headhunt.rung:1` 当日 RARE + 50 gems |
| `headhunt_2` | `headhunt_2` | consumable | $4.99 | headhunt / TOP TALENT · EPIC | `headhunt.rung:2` 当日 EPIC + 210 gems |
| `headhunt_3` | `headhunt_3` | consumable | $9.99 | headhunt / TOP TALENT · LEGENDARY | `headhunt.rung:3` 当日 LEGENDARY + 60 gems |
| `headhunt_4` | `headhunt_4` | consumable | $19.99 | headhunt / TOP TALENT · LEGENDARY | `headhunt.rung:4` 当日 LEGENDARY + 900 gems |
| `holiday_hero` | `holiday_hero` | consumable | $19.99 | holiday / HOLIDAY HERO PACK | `holiday:{slot:"hero",value:5580}`；文案：限定头像、2000 gems、20 ELITE packs、5 LEGENDARY |
| `holiday_mega` | `holiday_mega` | consumable | $49.99 | holiday / HOLIDAY MEGA PACK | `holiday:{slot:"mega",value:14160}`；文案：限定头像、5000 gems、40 ELITE packs、14 LEGENDARY |
| `holiday_deal` | `holiday_deal` | consumable | $9.99 | holiday / HOLIDAY DEAL | `holiday:{slot:"deal",value:1100}`；1100 gems |
| `holiday_pick_1` | `holiday_pick_1` | consumable | $1.99 | holiday / HOLIDAY PICK | `holiday:{slot:"pick",rung:1,value:570}`，宝石/精英包动态档 |
| `holiday_pick_2` | `holiday_pick_2` | consumable | $4.99 | holiday / HOLIDAY PICK PLUS | `holiday:{slot:"pick",rung:2,value:1394}` |
| `holiday_pick_3` | `holiday_pick_3` | consumable | $9.99 | holiday / HOLIDAY PICK MAX | `holiday:{slot:"pick",rung:3,value:2788}` |
| `holiday_flash` | `holiday_flash` | consumable | $4.99 | holiday / HOLIDAY FLASH DEAL | `holiday:{slot:"flash",value:1140}`；文案：600 gems、10 ELITE packs、2× income 12h |
| `gems_100` | `gems_1` | consumable | $1.99 | gems / 100 GEMS | 100 gems；仅小 audience |
| `gems_255` | `gems_2` | consumable | $4.99 | gems / 255 GEMS | 255 gems |
| `gems_520` | `gems_3` | consumable | $9.99 | gems / 520 GEMS | 520 gems，badge POPULAR |
| `gems_1100` | `gems_4` | consumable | $19.99 | gems / 1100 GEMS | 1100 gems |
| `gems_2750` | `gems_5` | consumable | $49.99 | gems / 2850 GEMS | `grants.gems:2850`（SKU 名仍为 2750） |
| `gems_6300` | `gems_6` | consumable | $99.99 | gems / 6300 GEMS | 6300 gems；badge BEST VALUE，仅大 audience |

商品目录补充：

- `iapCatalog.priceTiers`：`usd_1_99,$1.99`、`usd_4_99,$4.99`、`usd_9_99,$9.99`、`usd_14_99,$14.99`（定义但无商品引用）、`usd_19_99,$19.99`、`usd_49_99,$49.99`、`usd_99_99,$99.99`。
- `audiences.big={payer:true,fromBoard:2}`；`gems_100` 仅 `small`，`gems_6300` 仅 `big`，其余无 audience 限制。
- 免费/软货币目录：`free.gems_ad→shop_gems_ad`，每日 3 次、每次 8 gems；`free.cash_ad→shop_cash_ad`，每日 3 次、5 分钟收入且 `cashFloor:150`；`daily.gems_daily=3 gems`。
- 宝石兑现金：`gemItems.cash_m` 60 gems → 60 分钟收入、保底 1800；`gemItems.cash_l` 180 gems → 240 分钟、保底 7200。
- 限购/恢复元数据：`no_ads,income_2x,income_3x,idle_3x,vip_bundle` 为可恢复永久项；welcome 两档 `limit:1,restore:false`，窗口分别从 `first_shop_visit` 起 10800s、86400s 且后者在 `welcome_pack` 后 3600s 出现；其余消耗品可重复。
- `income_2x` 在已拥有 `income_3x` 时由 `coveredBy` 标记已覆盖。`income_3x` 与 `income_2x` 是不同永久权益；`vip_bundle` 另给 `vip` 组合权益。
- VIP 的 boosted 条件：`grants.boosted={if:"noAds",fromDay:7,gems:1100}`，发奖时已持有 noAds 或安装 ≥7 天则钻数从 520 改为 1100，而不是叠加两份钻。
- 假日包实际发奖由 `holiday` 槽位和对应活动服务展开，`value` 是定价/价值锚点，不应简单当宝石数量；`holiday_*` 商店配置默认 `holiday_offers_enabled=false` 且各节日时间窗为 0，当前默认不启用。

### 1.2 原生桥、购买控制流与发奖幂等

- 首选适配器 `OCNative.store`（仅原生 shell 且插件存在），调用 `initialize`、`getProducts(ids)`、`purchase`、`restorePurchases({sync:false})`、`finishPurchase`、`verify`、`setPurchaseUpdateHandler`。没有原生 store 时进入 `mockShop`，用本地账本和 UI 模拟，仅用于测试/fixture；有原生壳却无 store 与 mock 的行为不同。
- `iap.getProducts` 先初始化；校验目录价/sku 与商店返回，`priceMicros`、`currencyCode` 需安全整数/3 位字母币种；失败缓存并指数退避重查，起点约 15s，封顶 5min。
- `availability(sku)` 依次检查 `iap_enabled`、catalog 开关/audience/持有状态/coveredBy/限购、商店价格与可用性；显示价优先使用原生 `price`，没有时回退参考价。
- 购买结果由原生事件或 `purchase()` Promise 进入统一对账；按 `purchaseToken`（Android）/`transactionId`（iOS）去重。持久 journal 最多保留最近 50 条，状态含 `pending→granted→finished/rejected`；完成后调用 `finishPurchase` 幂等重试，延迟序列约 `0/750/2000 ms`，未完成项在下一次启动/恢复时对账。
- 发奖按商品 `grants` 分项执行，每个部件有容错和失败埋点：entitlement（含 `includes`）→ cashMinutes（`cashPerSec` 换算、应用保底）→ cards/packs→gems→追销 bonus→boostSec。`nonConsumable` 同时写 `no_ads` 等用户属性。可重复消耗品在发放前先落盘防重复领，崩溃恢复由 journal 补发或标记拒绝。
- 恢复购买（`restorePurchases`）：非测试交易汇总为 `purchase_reconcile_result`，测试交易为 `test_purchase_reconcile_result`；恢复出来的已拥有非消耗品只补权益，不重复发消耗品。测试/沙盒、Xcode、debug build、license_test 环境在统计或收入处理中另有排除标记。
- 单价与收入统计：`priceMicros/1e6` 得到金额；`purchase` 事件带 `transaction_id,value,currency,product_id`，收入/交易 ID 去重集合最多 256 条；金额/币种或交易号无效则跳过收入上报。

### 1.3 校验方式与强度

三条可选校验链均围绕真实购买结果，默认配置决定是否拒绝：

1. **商店/原生层**：原生 `verify(purchase)` 返回 `valid/invalid/mismatch/valid/not_verified` 等；Android 本地校验使用 `OC.CONFIG.playLicenseKey`（或内置默认公钥），WebCrypto `RSASSA-PKCS1-v1_5` + SHA-1 验证 `purchaseData` 的 `purchaseSignature`，并核对 `packageName=com.studioadept.launchpad`、`purchaseToken`、`productIds/productId` 一致性。返回 `invalid/mismatch` 且 `iap_signature_enforce=true` 时拒绝；若 `appSigner` 不在两个白名单 SHA-256 指纹之一，则只有 `iap_signer_enforce=true` 才以 `play_foreign_signer` 拒绝。默认 `signer_enforce=false`，因此 foreign-signer 分支不拒绝。
2. **自建服务端**：仅 Android、当 `iap_server_verify=true` 且 `OC.cloud` 可用时，`ensureAuth` 后用 Firebase Callable `playVerify`（区域随 Firebase `us-central1`，超时 4000ms）提交 `{productId,purchaseToken}`。返回 `fake/cancelled` 且 `iap_server_enforce=true` 才拒绝；其他状态记录 `serverStatus` 后继续。默认 `server_verify=false,server_enforce=false`，不调用。
3. **Adjust 收入验证**：`OCNative.adjust.verifyAndTrackPlayStorePurchase({purchaseToken,productId,transactionId,deduplicationId,revenue,callbackParameters})` 或 `verifyAndTrackAppStorePurchase(...)`。Adjust 判 `verified_failed` 时，若 Web 离线签名已 `valid` 或平台为 iOS，降级为 `not_verified + adjust_failed_store_verified` 并仍发奖；否则可能拒绝。Adjust 同时承担收入回传与去重。
- **结论**：不是“客户端直接把收据当已支付”；它先信原生商店购买态和 finish 流程，再叠加可配置的本地密码学/服务端/Adjust 检查。但开箱默认即高信任客户端：没有强制服务端收据 API 验真、没有强制签名/签名者拒绝，适合改动客户端并伪造原生桥的场景。即便开启 `iap_server_verify`，不是 `enforce` 也只是旁路日志。
- 原生购买收入额外异步上报：`An()` 为 Android `purchaseToken` / iOS `transactionId` 建最多 50 条 `natRev` 队列，先尝试 Adjust `verifyAndTrack*`，再用 `OCNative.appmetrica.logPurchaseRevenue({productId,transactionId,priceMicros,currency,source,flow})`；各自成功后清标记，失败保留。该路径只对原生壳存在。

### 1.4 商店限时礼包 `store-offers`

`config/store-offers.js` 不是独立商品表，而是已有 IAP SKU 的“推荐货架”配置：

- `offers`：`gems_100/255/520/1100/2750/6300`（family `gems`）、`income_2x/3x`（`income`）、`idle_3x`（`idle`）、`card_bundle`（`cards`）、`season_pro/elite`（`pass`），以及 `headhunt` 动态层（`layer:"headhunt"`，sku 空，由 headhunt 当前 free/top 线索构造）。gemTiers 顺序：`gems_100,gems_255,gems_520,gems_1100,gems_2750,gems_6300`。
- `rotation=[income,cards,pass,idle,gems]`；`triggers={gems_short:[gems],card_pack:[cards,headhunt,gems],map_event_last:[event]}`。
- 定向信号窗口：`activityDays:7,purchaseMemoryDays:90,gemSpendMin:50,gemSpendCountMin:3,gemLowBalanceFloor:200,gemLowBalanceSpendMult:1.5,gemVeryLowBalance:100,cardPacksMin:3,offlineClaimsMin:2,stockedPacks:5,seasonMinDay:3,seasonMinDaysLeft:7`。
- 评分：`gemsShort95,gemsBase60,gemsPerHundredSpent1,gemsSpendCap20,gemsFamiliarTier25,gemsVeryLow10,cardsBase70,cardsPerPack2,cardsPackCap10,cardsPriorPurchase15,cardsTrigger10,incomeTrain65,incomeTrigger10,idleOffline60,seasonPass65,eventLast90,headhuntFree75,headhuntTop62,firstPurchase50,rotation10`。按已购/遗漏/触发加权，人工段高于 rotation；先排除冷却、不可用、已拥有、无价、排队等，再依分数、上次展示时间、rotation 顺序选一个。
- 可接受触发事件：`session_timed,chip_install,build_start,gem_spend,card_pack,research_done,train,arena_win,gems_short,map_event_last`（`session_timed` 由计时器而非外部 `trigger` 入队）。信号来源包括钻石消费、开包、研究/建造/训练、离线领取、arena 胜利（还监听 AppMetrica row 的 `world_arena_attack`）、真实非恢复购买 `iap:purchased` 等。
- 频率默认：`store_offers_enabled=true,min_session=2,after_ftue=true,first_play_min=15,warmup_min=3,timed_min=5,new_session_min=30,gap_min=15,purchase_rest_min=30,rest_hours=12,max_session=2,max_day=3,declines=3,decline_days=7,settle_sec=8,quiet_sec=3,milestone_ttl_sec=120`。
- 状态机：持久于 `svc.storeOffers`；每次会话累计 `sessPlayMs`；触发先写 `pending`，等 `settle_sec`（默认 8s）且 UI 连续空闲 `quiet_sec`（3s）后展示，超过 TTL 120s 作废。展示前还要求已完成 FTUE、总游玩≥15min、到 `nextPlayMs`、本会话预热≥3min、本会话展示<2、24h 内展示<3、无 VIP/引导/离线待领/广告/购买/其他模态。
- 展示后：该 family `shownAt=now`（默认 12h 冷却，headhunt 24h），`nextPlayMs=playMs+gap`，记录最近展示（最多 10 个时间戳、24h 窗口），`sessShows++`；不展示/拒绝累计 declines，满 3 次 snooze 7 天并清零；购买后 `nextPlayMs=playMs+30min`、记购买历史（保留 24 条、记忆 90 天）。
- 埋点：`store_offer_action` 记录 `offer_id,origin,action,trigger,segment,selection_reason,where,refuse_reason`；动作 `shown/dismissed/...` 以及 `season_after_purchase→season_pitch` 等分支用于追销与冷却。

### 1.5 VIP 通行证式弹窗 `vip-offer.js`

- 主商品固定 `vip_bundle`，**不存在单独的月卡/等级通行证进度**；“VIP”在此模块是 $19.99 永久礼包弹窗及追销编排。奖励结构见商品表：vip 权益、noAds+income2x、520/1100 gems、两张 crewSenior legendary，权益是永久的，非订阅。
- 首次弹窗条件：`vip_offer_enabled && iap_enabled`、未拥有 vip 权益、`iap.product(vip_bundle)` 可用；展示次数 `< max_shows`（默认 5），累计活跃 `activePlayMs≥max(10,vip_offer_first_active_min=12)×60s`，近 24h 展示 `< vip_offer_per_day`（默认 1）。另有 `force` latch，仅供调试/强制不重复。
- 状态存 `svc.vipOffer.state`：`shows`、最近 5 次 `at`、`closed,bought`、`follow` 子状态（`welcome`/`vip` 各含 `at,play,shown,popAt,paid,pin`）。1000ms 轮询；阻断阶段包括 `disabled/owned/open/hidden/launch/session_start(<10s)/screen/coach/layer` 等。
- 追销 1：`vip_followup_enabled=true, vip_followup_ad_pause_min=10, vip_followup_popup_min=10, vip_followup_bonus_gems=500, vip_followup_window_min=15`。看过广告暂停、弹窗冷却或触发条件后 15min 窗口内，对 `vip_bundle` 目标追加 `bonusGems=500`（累计奖励随 `bonus` 参数上报），只在未购买时有效。
- 追销 2：`card_followup_enabled=true, card_followup_bonus_gems=100, card_followup_window_min=15`，对卡包相关购买意向追加 100 gems 限时提示。
- 埋点 `vip_offer {origin,action,boosted,show_n,bonus}`，动作集合含 `shown/closed/buy_tap/purchased` 等；由 `origin` 区分自动、强制或欢迎路径。
- 默认 `welcome_pack_enabled=true`，欢迎包两档在首次进商店后按窗口出现；`vip_offer_first_active_min` 允许 10..600，`vip_offer_per_day` 限域 1..3，`max_shows` 0..20。

### 1.6 离线回归、每日签到与首包引导

- **welcome-back（`services/welcome-back.js`）**：离线收益领取入口，激励位 `offline_double`。`claimPlain()` 按倍率 1 直接 `api.claimOffline(1)`，可重复调用幂等；`claimDouble` 在 `offline_double_enabled && ads_enabled && rewarded_enabled` 且待领金额>0、倍率>1 时给出一次看激励使离线收益翻倍的上下文：`rewardType:"cash", rewardAmount:round(amount*(multiplier-1)),...`。倍率由 `offline_ad_multiplier=2` 和离线费率/时长档计算，默认基础 `offline_rate=0.25`、最低 `offline_cap_min=90`。完成后发剩余一倍收益，重复请求返回已领；界面状态含 `available,idle3x,jobs,ad_ready,double_offered`。
- **daily-rewards（`services/daily-rewards.js`）**：每日一轮签到条，状态机按本地/校时日期、连续 streak、宽限、lap；配置来自 `OC.CONFIG.dailyRewards`（另文件）。奖励由周期 `week` 与 `milestones` 组合，按 `(day-1)%len` 取周期，再合并当日 milestone 的 gems/cashMin/boostSec/packs；部分日标 `big`（7 倍/末日）。`daily_rewards_enabled=true`，可用需启用、时钟已校验、当日未领；`claimDouble` 在已领普通奖励后以激励 `daily_double` 补差额（`daily_double_enabled=true`，从第 2 次领取起）。埋点 `daily_reward_offer` / `daily_reward_claim` 含 day, lap, streak, gems, cash, boost_sec, packs, milestone, grace_used, restarted, origin, multiplier。
- **first-pack（`src/first-pack.js`）**：名字易误认为首充 IAP，实际是**首包强制引导/免费礼包提示**，不是商品 SKU、不产生购买。需在持有 `cards.rig`、`cards.unlocked`、`cards.ui.modal` 且 `el` 已加载、ladder=chips 时启用；latch 可 `off`；只有当前 `gemsSpent()==0` 且连续 3 次每秒轮询 UI 空闲（无弹窗、coach、launch ads 等）才进入等待/延迟状态；若已花钻石直接 `done` 不触发。状态记录在 `el.meta.flags.fpk`（如 `{s:"wait"}` 或 `{s:"late"...}`）；仅新手首次领取，不参与原生支付或恢复购买。

## 2. 广告变现

### 2.1 广告网络、原生桥与模拟模式

- Web 唯一真实广告提供者：`OCNative.max`（AppLovin MAX 的原生封装）。`services/ads.js` 的 `provider()`：有原生 shell 且 `OCNative.max` 存在 → `applovin-max`；有 shell 无 bridge → `none`；无 shell（浏览器/开发 mock）→ `mock`。
- 原生桥方法：`prepareRewarded()`, `isRewardedReady()`, `showRewardedAd(placement)`, `prepareInterstitial()`, `showInterstitial(placement)`，可选 `getInterstitialPreparationContext()` 返回 `{errorCode,networkName,adUnitId,...}`；并可接收原生 `OnAdRevenuePaidEvent` 自定义事件获取 `{adUnitId,adFormat,placement,networkName,revenue,...}`。因此**真实广告位/广告单元 ID、MED/瀑布流网络在 Android 原生层**，压缩 Web 资产只暴露逻辑广告位字符串，无法从这些文件恢复具体的 MAX ad unit ID 或各 mediation 网络优先级。
- 静态扫描这些广告文件只发现 AppLovin 标识；没有 AdMob、Unity Ads、ironSource、banner、MREC 或原生广告集成。iOS/Android 的具体网络与 eCPM 需另读 `AndroidManifest`/原生 dex/资源（不在本报告文件范围）。
- mock 调试 latches：`oc_ads=instant|nofill|fail`、`oc_ad_load_ms=0..10000`、`oc_clock_offset_min`、`oc_platform`；mock 激励展示由 `ui.adOverlay(adSec)` 或至少 600ms 模拟，插屏 `prepare` 至少 300ms；`instant` 直接成功。`ads_enabled/rewarded_enabled/interstitial_enabled/app_open_enabled` 远程键总闸。
- 请求状态：未知 placement → `unavailable(unknown_placement)`；同时只允许一个激励请求，重复 → `busy(ad_already_in_flight)`；关闭总闸/离线/无填充/展示失败各有 `errorCode`。成功完成才写 `daily.completed++`；`daily={day:本地YYYY-MM-DD,completed,used:{placement:n}}`，跨日重置。广告全屏时 `sfx.hold`、`ads:hold`、`power.adCover` 暂停玩法/计时。
- 统一结果结构：`{rewarded,placement,status,shown,fulfillment:"ad",attemptId,delivery:{provider,totalDurationMs,networkName,adUnitId,errorCode,revenueUsd,currency,...}}`；埋点 `ad_request,ad_reward_grant,ad_impression,ad_revenue_paid,ad_rewarded_result,first_ad_watch` 等。奖励由各业务模块先登记再调用 `ads.showRewardedAd(placement,offer)`，核对完成后发奖；`services/ads.js` 只处理播放/结果和每日计数。

### 2.2 广告位 ID 表（45 个激励位 + 2 个插屏位）

`placement` 即 Web 传递的广告位 ID。`perDay` 是通用客户端日上限；未写 `perDay` 表示这里返回 Infinity，但对应业务仍有状态/资质限制；例如 `scan_ad` 配置 12 而远程 `scan_ad_per_day=4`、`headhunt_free` 配置 3 而远程 `headhunt_free_per_day=1`，实际以业务模块再核对为准。

| 广告位 ID | 类型 | perDay | 说明（源码 desc） |
|---|---|---:|---|
| `offline_double` | rewarded | ∞ | Welcome back: claim the offline earnings x2. |
| `income_boost` | rewarded | ∞ | Venue: the x2 INCOME key and the BOOSTS popup's INCOME row, +5 min of x2 income banked to 60 min (src/boosts.js). |
| `boost_jobs` | rewarded | ∞ | BOOSTS popup: CONTRACTS x2 (contracts fill twice as fast), +5 min banked to 60 min (src/boosts.js). |
| `boost_cool` | rewarded | ∞ | BOOSTS popup: FAST LANE, +5 min banked to 60 min (src/boosts.js). |
| `boost_tap` | rewarded | ∞ | BOOSTS popup: TAP POWER x2 (what a tap adds is doubled), +5 min banked to 60 min (src/boosts.js). |
| `shop_gems_ad` | rewarded | 3 | Shop: 8 free gems for a view. |
| `shop_cash_ad` | rewarded | 3 | Shop: 5 min of income for a view. |
| `cards_crew_pack` | rewarded | 3 | Shop: open a CREW card pack for a view (src/cards.js). |
| `headhunt_free` | rewarded | 3 | HEADHUNT (CARDS strip, SHOP, the layer): hire the FREE LEAD, a RARE card (EPIC one day in four), for a view (src/headhunt.js; headhunt_free_per_day, 1 by default). |
| `bug_bounty` | rewarded | ∞ | Venue: a VIP GUEST drifts by, TAP pays the tip, 3-5 min of board income (+ a card pack or gems) for a view (FA cash_crate). |
| `job_double` | rewarded | ∞ | Contract band: x2 on a finished contract, its cash x2 and its gems x5 (job_double_gems_mult) for a view. |
| `research_ad` | rewarded | 6 | RESEARCH: cut a running research by 30 min for a view. |
| `daily_double` | rewarded | ∞ | DAILY REWARDS: x2 on the day's whole reward (gems, packs, boost time) for a view, from the 2nd daily claim on (services/daily-rewards.js). |
| `train_bonus` | rewarded | ∞ | FRANCHISE (prestige): +10% BRAND on that FRANCHISE for a view (train_bonus_pct; src/prestige.js). |
| `certificate_ad` | rewarded | 12 | CONTRACTS: cut the next venue BUILD by 30 min (certificate_ad_cut_min / _max / _share; 4 a BUILD) for a view (screens/clients.js adCut). |
| `site_build_ad` | rewarded | 5 | MAP (the globe's site card): cut a launch site's BUILD as certificate_ad does (certificate_ad_cut_*, 4 a BUILD) for a view; its own cap, 5 a day (owner 2026-12-10; src/rocket/globe.js). |
| `expand_ad` | rewarded | 12 | VENUE: cut a running EXPANSION (room for a stand) by 30 min, the BUILD cut (certificate_ad_cut_*), 4 an expansion, for a view (src/expand.js). |
| `scan_ad` | rewarded | 12 | SCANS: +1 scan charge for a view; 4 a day (scan_ad_per_day; src/scan/ui.js counts them, this is only the ceiling). |
| `wheel_gold` | rewarded | 5 | DAILY SPIN: a GOLD spin for a view; wheel_gold_spins a day (2; src/wheel/ui.js). |
| `cup_prize_x2` | rewarded | 2 | WEEKLY CUP: x2 last week's prize for a view, once a week (src/cup/cup.js). |
| `highshot_tickets` | rewarded | 10 | HIGH SHOT: +3 tickets for a view; 3 a day (highshot_ad_per_day; src/event/ui.js). |
| `terraform_ad` | rewarded | 6 | AGENCY TERRAFORMING: +1 charge for a view; 3 per event (the server counts them: firebase/agency-functions TERRAFORM.adCharges; src/agency/terraform.js). |
| `discovery_ad` | rewarded | 6 | AGENCY DISCOVERY: +1 puzzle charge for a view; 3 a day (the server counts them: firebase/agency-functions DISCOVERY.adCharges; src/agency/discovery.js). |
| `expedition_ad` | rewarded | 12 | EXPEDITIONS: cut a running expedition by 30 min (expedition_ad_cut_min) for a view; 5 a day (expedition_ad_per_day; src/expedition/ui.js). |
| `world_key` | rewarded | 1 | WORLD map: +1 STRESS TEST KEY for a view (once a day, while a key is missing). |
| `world_stress_x2` | rewarded | ∞ | WORLD: x2 on a STRESS TEST run's cash payout for a view. |
| `world_ticket` | rewarded | 2 | WORLD ARENA: refill half the day's attack TICKETS for a view (twice a day; live: at 0 tickets, into the bonus pool, arena_ticket_refills_per_day). |
| `world_season_x2` | rewarded | ∞ | WORLD ARENA LIVE: x2 on the season result's gems (arenaClaim) for a view (docs/arena-live.md). |
| `world_clanwar` | rewarded | ∞ | WORLD CLAN: x2 on the clan war reward (gems + cash) for a view. |
| `clan_week_x2` | rewarded | ∞ | WORLD CLAN: x2 on the CLAN WEEK award, a second crew pack for a view (docs/clans.md §10.2). |
| `clan_chest_x2` | rewarded | ∞ | WORLD CLAN PERKS: x2 on the DAILY CLAN CHEST (gems, cash, CYCLES; the crew pack chance stays) for a view; the chest itself is once a UTC day (screens/world-clan-perks.js). |
| `clash_retry` | rewarded | ∞ | CLAN CLASH: replay a finished HACK, the new attempt replaces its damage and shards (one retry per run). |
| `clash_access` | rewarded | 1 | CLAN CLASH: +1 ROOT ACCESS (a HACK) for a view, once a day. |
| `clash_zero_days` | rewarded | ∞ | CLAN CLASH: +10 ZERO-DAYS for a view, once a week (the service keeps the weekly cap). |
| `season_xp` | rewarded | 3 | SEASON PASS QUESTS: season XP for a view (config/season.js adXp: 10 XP, growing with the pass level to 30). |
| `season_refresh` | rewarded | 1 | SEASON PASS QUESTS: REFRESH ALL, every unfinished daily quest rerolled for a view (config/season.js refresh). |
| `season_double` | rewarded | ∞ | SEASON PASS: x2 on a FREE big cell (every 5th level) for a view; the cells are the cap. |
| `season_free_ad` | rewarded | ∞ | SEASON PASS: the first claim of a FREE video cell (levels 3, 8 ... 28) for a view; the cells are the cap. |
| `map_event_drop_x2` | rewarded | 6 | MAP EVENT: x2 on a DROP of the event currency (SPOOLS / PINGS) for a view. |
| `map_event_out` | rewarded | 2 | MAP EVENT: OUT OF SPOOLS / PINGS, +3 for a view. |
| `map_event_final_x2` | rewarded | 1 | MAP EVENT: x2 on the RESULT card's gems (the leftover and the HUNT prize) for a view, once an event. |
| `link_live_x2` | rewarded | 6 | SUBSEA LINK: x2 on a LINK LIVE payout (its gems) for a view. |
| `hunt_vault_x2` | rewarded | 20 | SIGNAL HUNT: x2 on a city's VAULT for a view. |
| `hunt_trace` | rewarded | 1 | SIGNAL HUNT: a TRACE (one tile of each hidden server marked) for a view, once per city. |
| `flight_fuel` | rewarded | ∞ | ROCKET FLIGHT result card: +RANGE, the next flight's range goes up by twice the next milestone's last 10% of its bar (in km), for a view. (The id is from the old +20% FUEL ad.) |
| `active_play` | interstitial | ∞ | The forced cadence during ordinary play (services/interstitials.js, Fish Away rules). |
| `app_open` | interstitial | ∞ | The makeup ad owed after the app was killed under an interstitial (services/interstitials.js). |

### 2.3 激励视频奖励表：按业务展开

| 广告位 | 触发场景与交付 | 额外业务约束 |
|---|---|---:|
| `offline_double` | 离线回归翻倍：领取离线收益后追加 `amount*(multiplier-1)`，最终为 `offline_ad_multiplier=2` 倍 | `offline_double_enabled`；无待领/金额 0 不发 |
| `income_boost` | 场地 x2 INCOME 键或 BOOSTS 弹窗 INCOME 行，+5min x2 income，banked 上限 60min | 资产时长未满才展示 |
| `boost_jobs` | CONTRACTS x2（合同填充快一倍），+5min，banked ≤60min | `boost` 服务 |
| `boost_cool` | FAST LANE +5min，banked ≤60min | `boost` 服务 |
| `boost_tap` | TAP POWER x2（每次点击产出翻倍）+5min，banked ≤60min | `boost` 服务 |
| `shop_gems_ad` | Shop 免费 8 gems/次，perDay 3 | 远程 `ads_enabled`；`free.gems_ad` |
| `shop_cash_ad` | Shop 免费 5min 当前收入现金，保底 150，perDay 3 | `cashFloor:150` |
| `cards_crew_pack` | Shop 看广告开 1 个 CREW 卡包，perDay 3 | cards 模块 |
| `headhunt_free` | HEADHUNT 免费领当前稀有位（RARE；四天一次 EPIC），配置 perDay 3 | 实际 `headhunt_free_per_day=1` |
| `bug_bounty` | 场地 VIP GUEST 点击小费：3–5min 场地收入 + 卡包或钻石；首次免费 tip 一次，之后可看广告领取 | `bug_enabled=true`；首玩 390s 后出现，间隔默认 60–180s；类型 VIP/STAR/CELEBRITY 由概率与付费状态决定 |
| `job_double` | 完成合同奖励 x2：现金翻倍、钻石按 `job_double_gems_mult=5` 倍 | 完成弹窗窗口 `job_double_window_sec=30`，活跃要求 `job_double_min_active_sec=420` |
| `research_ad` | 运行中的研究减 30min（`research_ad_cut_min=30`），perDay 6 | `research_ad_enabled=true` |
| `daily_double` | 当日整个签到奖励 x2（gems、卡包、boost 时长），从第 2 次签到起可看 | `daily_double_enabled=true`；每日一次状态由签到服务管 |
| `train_bonus` | FRANCHISE/转生：该品牌 +10% BRAND（`train_bonus_pct=10`） | `train_bonus_enabled=true`，增益最低阈值 `train_min_gain_pct=400` |
| `certificate_ad` | 下一场地 BUILD 减 30min，每 BUILD 最多 4 次、上限/比例可配，perDay 12 | `certificate_ad_cut_min=30,cut_share=0.25,cut_max=30,per_build=4` |
| `site_build_ad` | MAP 发射场 BUILD 减时，与 certificate 相同的减时参数，perDay 5 | 独立每日上限；`site_ad_enabled=true,holdout 50%` |
| `expand_ad` | 场地 EXPANSION（增加看台）减 30min，每 expansion 最多 4 次，perDay 12 | 与 BUILD 同组远程参数 |
| `scan_ad` | SCANS +1 扫描次数，配置 perDay 12 | 远程 `scan_ad_per_day=4` 为真实上限 |
| `wheel_gold` | DAILY SPIN 得一次 GOLD spin，配置 perDay 5 | 远程 `wheel_gold_spins=2` 每日金转上限 |
| `cup_prize_x2` | WEEKLY CUP 上周奖励 x2，配置 perDay 2 | 服务按“每周一次”限 |
| `highshot_tickets` | HIGH SHOT +3 门票，配置 perDay 10 | 远程 `highshot_ad_per_day=3` |
| `terraform_ad` | AGENCY TERRAFORMING +1 charge，配置 perDay 6 | 服务端 agency-functions 计 `adCharges`，每事件 3 次；默认 `terraform_enabled=false` |
| `discovery_ad` | AGENCY DISCOVERY +1 puzzle charge，perDay 6 | 服务端计 `adCharges`，每日 3 次；默认 `discovery_enabled=false` |
| `expedition_ad` | 运行中的远征减 30min（`expedition_ad_cut_min=30`），配置 perDay 12 | 远程 `expedition_ad_per_day=5` |
| `world_key` | WORLD map +1 STRESS TEST KEY，perDay 1 | 仅缺 key 时 |
| `world_stress_x2` | STRESS TEST 现金产出 x2 | WORLD stress |
| `world_ticket` | WORLD ARENA 补充当日一半进攻票，perDay 2 | 远程 `arena_ticket_refills_per_day=2` |
| `world_season_x2` | WORLD ARENA LIVE 赛季结算钻石 x2 | arenaClaim |
| `world_clanwar` | WORLD CLAN 公会战奖励（gems+cash）x2 | clanwar |
| `clan_week_x2` | CLAN WEEK 奖励 x2，额外一份 crew pack | CLAW WEEK |
| `clan_chest_x2` | 每日 CLAN CHEST 奖励 x2（gems,cash,CYCLES；卡包概率不翻倍） | 公会宝箱本身按 UTC 日一次 |
| `clash_retry` | CLAN CLASH 重放已结束 HACK，新伤害/碎片替换旧结果，一次 run 一次 | clash |
| `clash_access` | CLAN CLASH +1 ROOT ACCESS（一次 HACK），perDay 1 | clash |
| `clash_zero_days` | CLAN CLASH +10 ZERO-DAYS | 每周一次由服务限制 |
| `season_xp` | SEASON PASS 任务：看广告得季节 XP，配置 perDay 3 | `config/season.js adXp`：10 XP 起，随通行证等级升至 30 |
| `season_refresh` | SEASON PASS 任务 REFRESH ALL，重摇所有未完成每日任务，perDay 1 | season |
| `season_double` | SEASON PASS 免费大格（每 5 级）奖励 x2 | 格本身只能领一次 |
| `season_free_ad` | SEASON PASS 首次领取免费视频格（3,8,…,28 级） | 免费视频格 |
| `map_event_drop_x2` | MAP EVENT 活动货币（SPOOLS/PINGS）掉落 x2，perDay 6 | 默认 `map_event_enabled=false` |
| `map_event_out` | MAP EVENT 活动货币耗尽后 +3，perDay 2 | map event |
| `map_event_final_x2` | MAP EVENT RESULT 卡钻石（剩余+HUNT 奖）x2，perDay 1 | 每活动一次 |
| `link_live_x2` | SUBSEA LINK 的 LINK LIVE 钻石 payout x2，perDay 6 | link_live |
| `hunt_vault_x2` | SIGNAL HUNT 城市 VAULT x2，perDay 20 | hunt |
| `hunt_trace` | SIGNAL HUNT 一次 TRACE（标出每类隐藏服务器一格），perDay 1 | 每城一次 |
| `flight_fuel` | ROCKET FLIGHT 结果卡加航程：下一程推进到下一里程碑条最后 10% 的两倍 km 数；旧名 +20% FUEL | 飞行结果页 |

### 2.4 插屏频控与 App Open

`config/ad-placements.js` 仅两个插屏逻辑位：

| 广告位 ID | 含义 |
|---|---|
| `active_play` | 普通游玩中的强制节奏插屏（注释称 Fish Away rules） |
| `app_open` | App 在插屏展示期间被杀后的补偿性 App Open 广告 |

默认频控及实现要点：

- `interstitial_enabled=true, ads_enabled=true, app_open_enabled=true`；远程 `interstitial_first_active_sec=600`（10min 活跃）或 `interstitial_first_tier=2` 先满足其一可触发首插，`interstitial_first_tier_delay_sec=0`；之后 `repeat_sec=250`、`min_gap_sec=120`、`interstitial_social_exit_sec=30`、`interstitial_gems=1`。`repeat_sec` 合法范围 30..3600、`min_gap_sec` 30..600、`first_active_sec` 60..7200。
- 每次完成插屏：`done++`，下次到期时间 `now+repeat_sec`；成功展示（`completed` 或 `shown`）才计完成，完成后可发 `interstitial_gems` 钻（默认 1，作为强制广告后的安慰奖，通过 `api.addGems(g,"interstitial")`）。
- 触发还要求：当前可展示、没有正在展示、距上次用户点击足够（源码约 60s 静默门槛）、页面/模态允许、未暂停、不是社交流程退出冷却（30s）；用倒计时/armed 状态等待合适交互；`holdsPlayClock()` 在插屏展示或激励播放中为真，礼包与活跃计时暂停。
- 拥有 `noAds` 权益（`no_ads` 商品或 `vip_bundle` 包含）后：不展示强制 `active_play`/`app_open` 插屏，也不触发“首插后无广告 offer”；激励视频保持自愿可看。
- App Open：原生/本地持久 `pending:{format:"interstitial",placement,at}`；启动读取并把 `appOpenDue` 设为待补，`appOpenFrom=now`，约 35s 内显示一次 `app_open`（`recovery:true`），成功清除；超过恢复窗口清除，不无限补发。
- 插屏后无广告追销：首次插屏完成且无 noAds、尚无 offer 记录时 `offerDue=true`，延时约 500ms 进入一次性 no-ads 推荐；远程 `interstitial_gems=1` 是钻数，不是 offer 次数。
- 埋点链：准备 `ad_interstitial_preparation`（attempt_id,placement,provider,ready,duration_ms,recovery,error_code,delivery 等）→展示结果 `ad_interstitial_result`/`ad_interstitial_shown` → 收入/曝光；`firstAdOwed()` 依据 done==0、due、rest 等状态统一判断首插资格。

## 3. 远程配置

### 3.1 获取、优先级与容灾

- 配置随包在 `OC.CONFIG.remote.defaults`（224 个标量键）与 `OC.CONFIG.remote.limits`（153 个 `[min,max]` 数值区间）；`services/remote-config.js` 是唯一统一读取层，业务不直接读原生值。
- 原生桥为 `window.OCNative.remoteConfig`（仅真实 native shell）。`load(defaults, cb)` 把字符串/数字/布尔默认值传给原生层；`allow()` 在隐私同意完成后放行拉取/激活；`setSignals({install_ts})` 传安装秒级时间用于 Audience/时间条件。拉取有 60000ms（60s）硬激活上限；`release`/store native 环境才启用，dev/profile 或 webdriver 默认不拉远程。
- 优先级从高到低：显式测试 latch `oc_rc_<key>`（仅非 release）→ 已激活的 `nowKeys` override（`setOverride(key,val,{now:true})`，内存即时覆盖，持久存在 `oc.rc`）→ 原生本次返回的 `remote` → 已激活的 `applied` 缓存 → 随包 defaults。未激活前只用 latch/defaults；`rc_status` 事件上报 `result,attempt,wait_sec,fetch_sec,consent_wait,signal,error`，`wait/fetch` 以 0.1s 精度记录。
- 类型处理：bool 接受 `true/1/"true"/"1"` 与反向；number 接受有限数字或非空数字字符串、四舍五入？不，代码是 `Number(trim)` 后按 limits clamp；string trim，空串作无效；未知键回退并 `console.error`。`OC.CONFIG.remote.defaults` 是所有事件/GC 门控的冻结基线。
- 本报告完整键表如下（“范围”为空表示只按类型校验/clamp；布尔不做 range）。它是**随包默认值**，不代表线上 Firebase Remote Config 当前值。

| 键 | 默认值 | 范围（limits） |
|---|---|---|
| `ads_enabled` | `true` | — |
| `rewarded_enabled` | `true` | — |
| `interstitial_enabled` | `true` | — |
| `interstitial_first_active_sec` | `600` | 60..7200 |
| `interstitial_first_tier` | `2` | 0..20 |
| `interstitial_first_tier_delay_sec` | `0` | 0..7200 |
| `interstitial_repeat_sec` | `250` | 30..3600 |
| `interstitial_min_gap_sec` | `120` | 30..600 |
| `interstitial_social_exit_sec` | `30` | 0..300 |
| `interstitial_gems` | `1` | 0..10 |
| `app_open_enabled` | `true` | — |
| `rate_prompt_enabled` | `true` | — |
| `rate_prompt_active_sec` | `600` | 60..7200 |
| `rate_prompt_after_iap` | `true` | — |
| `rate_url_ios` | `""` | — |
| `rate_url_android` | `"https://play.google.com/store/apps/details?id=com.studioadept.launchpad"` | — |
| `offline_double_enabled` | `true` | — |
| `offline_ad_multiplier` | `2` | 1..3 |
| `offline_rate` | `0.25` | 0.01..1 |
| `offline_cap_min` | `90` | 10..1440 |
| `offline_plain_delay_ms` | `1500` | — |
| `bug_enabled` | `true` | — |
| `bug_first_play_sec` | `390` | 0..3600 |
| `bug_min_sec` | `60` | 10..3600 |
| `bug_max_sec` | `180` | 10..7200 |
| `bug_claimed_sec` | `120` | 0..3600 |
| `bug_visible_sec` | `45` | 5..120 |
| `bug_retry_sec` | `20` | 5..600 |
| `bug_free_minutes` | `2` | 0.5..120 |
| `bug_min_minutes` | `3` | 1..120 |
| `bug_max_minutes` | `5` | 1..120 |
| `bug_zeroday_gems` | `8` | 0..100 |
| `bug_heisen_pct` | `15` | 0..80 |
| `bug_plain_delay_ms` | `1500` | 0..5000 |
| `bug_world_enabled` | `false` | — |
| `tap_push_enabled` | `false` | — |
| `boosts_popup_enabled` | `true` | — |
| `boost_onboard_play_sec` | `150` | 0..3600 |
| `boost_free_sec` | `120` | 30..3600 |
| `job_double_enabled` | `true` | — |
| `job_double_window_sec` | `30` | 5..120 |
| `job_double_min_active_sec` | `420` | 0..7200 |
| `job_double_gems_mult` | `5` | 1..20 |
| `research_ad_enabled` | `true` | — |
| `research_ad_cut_min` | `30` | 1..240 |
| `certificate_ad_enabled` | `true` | — |
| `certificate_ad_cut_min` | `30` | 1..240 |
| `certificate_ad_cut_share` | `0.25` | 0..1 |
| `certificate_ad_cut_max` | `30` | 1..1440 |
| `certificate_ad_per_build` | `4` | 0..20 |
| `daily_rewards_enabled` | `true` | — |
| `daily_popup_install_min` | `8` | 0..120 |
| `daily_double_enabled` | `true` | — |
| `daily_plain_delay_ms` | `1500` | 0..5000 |
| `train_bonus_enabled` | `true` | — |
| `train_bonus_pct` | `10` | 1..100 |
| `train_plain_delay_ms` | `1500` | 0..5000 |
| `train_params_exp` | `0` | 0..0.5 |
| `train_min_gain_pct` | `400` | 0..1000 |
| `ftue_enabled` | `true` | — |
| `ftue_coach_enabled` | `true` | — |
| `ftue_window_active_min` | `90` | 10..600 |
| `ftue_heartbeat_sec` | `20` | 5..120 |
| `leaderboards_enabled` | `true` | — |
| `leaderboard_cache_sec` | `300` | 30..3600 |
| `score_submit_min_sec` | `300` | 30..3600 |
| `analytics_batch_window_sec` | `60` | 10..600 |
| `perf_health_interval_sec` | `300` | 60..1800 |
| `consent_refusal_policy` | `"notice"` | — |
| `iap_enabled` | `true` | — |
| `iap_signature_enforce` | `true` | — |
| `iap_signer_enforce` | `false` | — |
| `iap_server_verify` | `false` | — |
| `iap_server_enforce` | `false` | — |
| `welcome_pack_enabled` | `true` | — |
| `vip_offer_enabled` | `true` | — |
| `vip_offer_first_active_min` | `12` | 10..600 |
| `vip_offer_per_day` | `1` | 1..3 |
| `vip_offer_max_shows` | `5` | 0..20 |
| `vip_followup_enabled` | `true` | — |
| `vip_followup_ad_pause_min` | `10` | 0..60 |
| `vip_followup_popup_min` | `10` | 0..120 |
| `vip_followup_bonus_gems` | `500` | 0..5000 |
| `vip_followup_window_min` | `15` | 1..120 |
| `card_followup_enabled` | `true` | — |
| `card_followup_bonus_gems` | `100` | 0..5000 |
| `card_followup_window_min` | `15` | 1..120 |
| `arena_paused` | `false` | — |
| `arena_power_exponent` | `6` | 2..12 |
| `arena_exploit_pp` | `5` | 0..15 |
| `exploit_cache_sec` | `180` | 0..900 |
| `exploit_backdoor_chance` | `0.25` | 0..1 |
| `arena_ticket_refills_per_day` | `2` | 0..5 |
| `arena_tickets_mult` | `1` | 0.5..2 |
| `pace_par_min` | `0` | 0..600 |
| `pace_7nm_job_mult` | `1` | 0.1..5 |
| `pace_7nm_price_mult` | `1` | 0.1..5 |
| `build_5nm_sec` | `600` | 60..86400 |
| `build_5nm_income_mult` | `1` | 0.1..20 |
| `venue_build_mult` | `1` | 0..10 |
| `venue_expand_mult` | `1` | 0..10 |
| `site2_price` | `0` | 0..1000000000000 |
| `site2_build_sec` | `0` | 0..86400 |
| `scan_ad_per_day` | `4` | 0..20 |
| `scan_enabled` | `true` | — |
| `expedition_enabled` | `true` | — |
| `expedition_unlock_stage` | `3` | 1..12 |
| `expedition_time_mult` | `1` | 0..10 |
| `expedition_ad_cut_min` | `30` | 1..240 |
| `expedition_ad_per_day` | `5` | 0..20 |
| `expedition_squad2_gems` | `500` | 0..5000 |
| `cup_enabled` | `true` | — |
| `cup_plate_enabled` | `true` | — |
| `highshot_enabled` | `true` | — |
| `highshot_holdout_pct` | `20` | 0..100 |
| `highshot_tickets_start` | `5` | 1..20 |
| `highshot_regen_min` | `30` | 5..240 |
| `highshot_ad_per_day` | `3` | 0..10 |
| `ladder_enabled` | `true` | — |
| `ladder_holdout_pct` | `50` | 0..100 |
| `ladder_hours` | `72` | 1..240 |
| `ladder_shows` | `2` | 0..10 |
| `ladder_rest_hours` | `12` | 1..72 |
| `ladder_delay_min` | `10` | 0..1440 |
| `ladder_gems_below` | `150` | 0..100000 |
| `ladder_wait_hours` | `12` | 0..72 |
| `holiday_offers_enabled` | `false` | — |
| `holiday_xmas_start_ms` | `0` | 0..4102444800000 |
| `holiday_xmas_end_ms` | `0` | 0..4102444800000 |
| `holiday_newyear_start_ms` | `0` | 0..4102444800000 |
| `holiday_newyear_end_ms` | `0` | 0..4102444800000 |
| `holiday_valentine_start_ms` | `0` | 0..4102444800000 |
| `holiday_valentine_end_ms` | `0` | 0..4102444800000 |
| `holiday_easter_start_ms` | `0` | 0..4102444800000 |
| `holiday_easter_end_ms` | `0` | 0..4102444800000 |
| `holiday_summer_start_ms` | `0` | 0..4102444800000 |
| `holiday_summer_end_ms` | `0` | 0..4102444800000 |
| `holiday_halloween_start_ms` | `0` | 0..4102444800000 |
| `holiday_halloween_end_ms` | `0` | 0..4102444800000 |
| `holiday_blackfriday_start_ms` | `0` | 0..4102444800000 |
| `holiday_blackfriday_end_ms` | `0` | 0..4102444800000 |
| `fw_enabled` | `true` | — |
| `fw_holdout_pct` | `0` | 0..100 |
| `calendar_enabled` | `true` | — |
| `wheel_enabled` | `true` | — |
| `wheel_holdout_pct` | `20` | 0..100 |
| `wheel_gold_spins` | `2` | 0..5 |
| `wheel_meter_spins` | `14` | 5..60 |
| `lw_enabled` | `true` | — |
| `lw_holdout_pct` | `20` | 0..100 |
| `lw_exped_mult` | `0.75` | 0.25..1 |
| `lw_race_mult` | `2` | 1..5 |
| `lw_scan_mult` | `2` | 1..5 |
| `lw_research_mult` | `0.8` | 0.25..1 |
| `agency_enabled` | `false` | — |
| `agency_holdout_pct` | `10` | 0..100 |
| `discovery_enabled` | `false` | — |
| `discovery_holdout_pct` | `10` | 0..100 |
| `discovery_ad_enabled` | `true` | — |
| `terraform_enabled` | `false` | — |
| `terraform_holdout_pct` | `10` | 0..100 |
| `terraform_ad_enabled` | `true` | — |
| `site_ad_enabled` | `true` | — |
| `site_ad_holdout_pct` | `50` | 0..100 |
| `season_pass_enabled` | `true` | — |
| `season_unlock_tier` | `2` | 1..20 |
| `season_level_gem_price` | `50` | 1..1000 |
| `season_ad_xp_cap` | `3` | 0..10 |
| `season_pitch_enabled` | `true` | — |
| `season_restart_on_complete` | `true` | — |
| `season_purchase_enabled` | `true` | — |
| `map_event_enabled` | `false` | — |
| `map_event_src_mult` | `1` | 0..5 |
| `map_event_gem_cap` | `120` | 0..1000 |
| `map_event_rv_out` | `2` | 0..10 |
| `map_event_drop_h` | `4` | 1..24 |
| `map_event_last_chance` | `true` | — |
| `map_event_real_partners` | `false` | — |
| `headhunt_enabled` | `true` | — |
| `headhunt_unlock_chip` | `2` | 1..4 |
| `headhunt_unlock_play_min` | `30` | 0..600 |
| `headhunt_unlock_session` | `2` | 1..20 |
| `headhunt_free_per_day` | `1` | 1..3 |
| `headhunt_gem_price` | `120` | 1..1000 |
| `headhunt_payer_free_gems` | `40` | 0..500 |
| `headhunt_ladder_decay_days` | `3` | 1..30 |
| `headhunt_auto_offer` | `true` | — |
| `headhunt_offer_rest_hours` | `24` | 1..168 |
| `notif_enabled` | `true` | — |
| `notif_daily_cap` | `3` | 0..10 |
| `notif_quiet_start_h` | `22` | 0..23 |
| `notif_quiet_end_h` | `9` | 0..23 |
| `notif_daily_enabled` | `true` | — |
| `notif_timers_enabled` | `true` | — |
| `notif_clan_enabled` | `false` | — |
| `notif_daily_hour` | `19` | 0..23 |
| `notif_daily_days` | `3` | 0..7 |
| `notif_comeback_days` | `7` | 0..30 |
| `notif_min_lead_sec` | `120` | 0..3600 |
| `notif_ask_enabled` | `true` | — |
| `notif_ask_clan_enabled` | `false` | — |
| `notif_ask_expedition_enabled` | `true` | — |
| `notif_ask_active_sec` | `300` | 0..3600 |
| `store_offers_enabled` | `true` | — |
| `store_offers_min_session` | `2` | 1..20 |
| `store_offers_after_ftue` | `true` | — |
| `store_offers_first_play_min` | `15` | 0..600 |
| `store_offers_warmup_min` | `3` | 0..60 |
| `store_offers_timed_min` | `5` | 1..120 |
| `store_offers_new_session_min` | `30` | 1..720 |
| `store_offers_gap_min` | `15` | 0..240 |
| `store_offers_purchase_rest_min` | `30` | 0..600 |
| `store_offers_rest_hours` | `12` | 1..168 |
| `store_offers_max_session` | `2` | 0..5 |
| `store_offers_max_day` | `3` | 0..10 |
| `store_offers_declines` | `3` | 1..10 |
| `store_offers_decline_days` | `7` | 1..60 |
| `store_offers_settle_sec` | `8` | 0..120 |
| `store_offers_quiet_sec` | `3` | 0..60 |
| `store_offers_milestone_ttl_sec` | `120` | 10..900 |
| `offline_block_from_venue` | `2` | 0..99 |
| `offline_block_grace_sec` | `5` | 1..120 |
| `world_enabled` | `false` | — |
| `ab_variant` | `""` | — |

## 4. 埋点

### 4.1 注册表、校验与去向

- `config/analytics-events.js` 为强白名单注册表：198 个事件，每个含 `params`、`scope`（progression/ads/shop 等）、`sinks`、可选 `adjust`、`userProps` 等；含全局上下文键和用户属性白名单。未注册事件被丢弃并记 `analytics_dropped` 诊断，非法 GA4 名称（须 `^[A-Za-z][A-Za-z0-9_]{0,39}$`，禁止 `firebase_/google_/ga_` 前缀）也丢弃；参数不在事件或全局上下文白名单中同样丢弃。
- `services/analytics.js` 默认双写 **Firebase Analytics（GA4，经原生桥 `OCNative.firebase.logEvent`）+ Yandex AppMetrica（`OCNative.appmetrica.logEvent`）**。事件可按注册项覆盖 sinks，例如 `screen_view` 只到 AppMetrica；原生 AppLovin `OnAdRevenuePaidEvent` 转成 `ad_impression` 只发 Firebase；JS 广告桥的 `ad_impression` 走 AppMetrica。参数按注册项做长度截断、数值/枚举整形，并合并 `progression/ads/shop` 作用域上下文与全局上下文；两类 SDK 的载荷组装略有差别。
- **Adjust**：按事件注册项 `adjust` 走专属 `OCNative.adjust.trackEvent(name,payload)`，不把每个通用事件都复制过去；`purchase` 特别排除在通用 Adjust 直发外，改走原生购买收入验证队列 `verifyAndTrackPlayStorePurchase/verifyAndTrackAppStorePurchase`；`app_open` 映射 Adjust `app_open`。SDK 初始化时才注册 Adjust，并按隐私状态发送 `setPrivacyConsent({analytics,analyticsConsentKnown,ads})`。有 `facebook` 注册标记的事件只做 debug 打印，没有 Meta SDK；若线上把映射配在 Adjust，可由 Adjust 转发。
- 原生广告收入事件 `An/Xn` 记录 `ad_impression`（sink 仅 firebase）并传广告收入字段：`adUnitId,adFormat,placement,networkName,revenue,currency` 等。AppMetrica 有独立 `logAdRevenue`/广告收入路径；JS 点击事件仍走注册表。聚合收入同时驱动 Adjust 广告收入里程碑与累计收入事件。
- 本地持久化：`oc.analytics.install` 保存伪匿名安装 ID `pid`、首次打开时间、同意/用户属性、once 标记、最大游玩时长/留存天数、Adjust 里程碑集合、收入去重集合、待发队列等；`oc.analytics.rows` 为网络/原生失败重试队列，最多 500 条、32KB 单批预算（300KB 本地队列上限），按指定 sink 补发，服务器默认约 2s 后刷新。原生重试和 AppMetrica/Firebase 队列互不混淆。
- 隐私联动：`privacy:change` 后调用原生 `firebase.setConsent({analytics,ads})`（若存在）、`crashlytics.setAnalyticsConsent(analytics 或 null)`、`appmetrica.setAnalyticsConsent(analytics)`、`adjust.setPrivacyConsent(...)`；Firebase 未允许时事件进入等待队列，拒绝则丢弃队列；AppMetrica 也按同意门控；用户属性含 `att_status`、`consent_ads`、`payer`、`gems_balance`。传输/构建标识来自 `OC.BUILD` 和平台桥。
- AppMetrica/Adjust/Firebase 账户 ID、Adjust token 由原生配置，不在 Web 配置内。App 的 Firebase projectId 与 measurementId 见第 7 节，但埋点实际调用 Firebase 原生插件。

### 4.2 Adjust 原生里程碑（与注册事件直发分开）

| 维度 | 阈值/名称 |
|---|---|
| 广告展示 | 累计 `ad_impressions` 达 1,5,10,20,25,45,100,200,500 |
| 活跃游玩 | `playtime_` + 5,10,20,40,80,150,250,400 分钟（键名例如 `playtime_5`） |
| 广告收入 | `ad_revenue_0.5_usd` 等阈值 0.5,1,2,4,6,7,10,15 USD（源码内部键 `ad_revenue_05_usd` 等） |
| 留存 | D1 → `ret_D1`（另有 D3/D7/D30 内部留存里程碑，是否直发 Adjust 见注册表） |
| 首次/会话 | `first_open`、`app_open`、`game_boot`、`session_end`；Adjust 初始化后按 install/playtime/impression/revenue 累计值匹配，一次里程碑只触发一次 |

累计广告收入使用十分位/浮点阈值保护与去重，iOS/Android 原生收入验证队列 `natRev` 最多 50 条，分别在 Adjust 和 AppMetrica 成功后清标记。统计排除测试交易：原生标记 `sandbox/xcode/debug_build/license_test` 等，mock/测试环境不作为真实收入。

### 4.3 注册事件、参数与去向表（198 项）

去向列来自每条事件注册的 `sinks`/`adjust`（`firebase+appmetrica` 为默认双发；Adjust 另列为直发映射）；参数表只列注册参数，全局上下文与用户属性另按运行时追加。带 `*` 的可选/复用参数含义以源码为准。

| 事件名 | 参数 | 去向 / Adjust 映射 |
|---|---|---|
| `app_open` | — | firebase+appmetrica；Adjust `app_open` |
| `game_boot` | platform, native, app_variant, app_build, first_frame_ms, early | firebase+appmetrica |
| `screen_view` | screen | firebase+appmetrica |
| `session_end` | session_active_minutes, session_wall_minutes, last_screen, buys, bookings, unlocks, starved_sec, starved_max_sec, tta_cheapest_sec, tta_ribbon_sec, booking_index, last_action, last_action_sec | firebase+appmetrica |
| `progression_milestone` | milestone, milestone_minutes, active_play_minutes | firebase+appmetrica |
| `retention_milestone` | milestone, milestone_day, age_hours, active_play_minutes | firebase+appmetrica |
| `retention_day` | day, age_hours, sessions_total, active_play_minutes | firebase+appmetrica |
| `ad_rewarded_result` | attempt_id, ad_format, placement, status, shown, rewarded, fulfillment, provider, ad_unit_id, network_name, error_code, total_duration_ms | firebase+appmetrica |
| `ad_impression` | attempt_id, ad_format, placement, status, shown, rewarded, fulfillment, ad_platform, ad_source, ad_unit_name, value, currency | firebase+appmetrica |
| `ad_revenue_paid` | attempt_id, ad_format, placement, provider, network_name, revenue_usd, revenue_currency | firebase+appmetrica |
| `ad_interstitial_preparation` | attempt_id, ad_format, placement, provider, ready, duration_ms, recovery, error_code | firebase+appmetrica |
| `ad_interstitial_result` | attempt_id, ad_format, placement, status, shown, completed, recovery, provider, error_code | firebase+appmetrica |
| `ad_interstitial_shown` | attempt_id, placement | firebase+appmetrica |
| `purchase_result` | product_id, success, store_success, cancelled, pending, response_code, price_micros, currency_code, revenue_price_status, revenue_transaction_status, verification_status, verification_code, verification_retryable, purchase_flow, purchase_recovered, purchase_environment, signature_status, verification_message, app_signer | firebase+appmetrica |
| `test_purchase_result` | product_id, outcome, store_success, response_code, verification_status, verification_code, verification_retryable, purchase_flow, purchase_recovered, purchase_environment, signature_status, platform, native, transaction_present, purchase_token_present | firebase+appmetrica |
| `purchase` | transaction_id, value, currency, product_id | firebase+appmetrica；Adjust `purchase` |
| `purchase_reconcile_result` | purchase_flow, reconcile_status, granted_count, settled_count, pending_count, rejected_count, purchase_count | firebase+appmetrica |
| `test_purchase_reconcile_result` | purchase_flow, reconcile_status, granted_count, settled_count, pending_count, rejected_count, purchase_count | firebase+appmetrica |
| `purchase_revenue_terminal` | product_id, revenue_provider, terminal_reason, purchase_platform, purchase_flow, purchase_recovered | firebase+appmetrica |
| `ad_request` | attempt_id, ad_format, placement, provider, fulfillment, recovery, reward_type, reward_amount, reward_duration_ms, reward_multiplier, item_id | firebase+appmetrica |
| `ad_reward_grant` | attempt_id, placement, granted, rejection_reason, fulfillment, reward_type, reward_amount, reward_duration_ms, reward_multiplier, item_id | firebase+appmetrica |
| `rewarded_offer` | placement, action, variant, reward_amount, free, where | firebase+appmetrica |
| `store_offer_action` | offer_id, origin, action, trigger, segment, selection_reason, where, refuse_reason | firebase+appmetrica |
| `first_purchase` | product_id, price, currency, price_usd, session_count, purchase_flow, hours_since_install | firebase+appmetrica |
| `first_ad_watch` | placement, hours_since_install | firebase+appmetrica |
| `gem_grant` | gems, origin, balance | firebase+appmetrica |
| `gem_spend` | gems, reason, item_id, balance | firebase+appmetrica |
| `cash_pack_buy` | pack_id, gems, cash | firebase+appmetrica |
| `tab_time` | tab_opens, tab_seconds, tab_switches | firebase+appmetrica |
| `ftue_step` | step, step_index, phase, dwell_ms, session_count | firebase+appmetrica |
| `ftue_prompt` | prompt_id, prompt_state, visible_ms, step, step_index | firebase+appmetrica |
| `tap_push` | stage, taps, bottleneck_pct, maxed_pct, first | firebase+appmetrica |
| `ftue_blocked` | action, block_reason, short_by | firebase+appmetrica |
| `ftue_heartbeat` | step, step_index, phase, dwell_ms, idle_ms, screen, reason | firebase+appmetrica |
| `perf_health` | fps_avg, fps_cap, quality, drops, long_tasks, window_sec | firebase+appmetrica |
| `boot_timing` | boot_script_ms, boot_layout_ms, boot_scene_ms, boot_save_ms, boot_auth_ms, boot_cloud_ms, boot_data_ms, boot_controller_ms, boot_ms, boot_reveal_ms, fresh | firebase+appmetrica |
| `venue_presim` | presim_ms, guests, sim_sec, origin | firebase+appmetrica |
| `app_check_status` | app_check, provider, app_check_ms, app_check_error | firebase+appmetrica |
| `rate_prompt` | trigger, action, stars | firebase+appmetrica |
| `notif_permission` | origin, step, result, os_state | firebase+appmetrica |
| `notif_schedule` | count, daily, timers, clan, types, first_min, dropped, reason | firebase+appmetrica |
| `notif_open` | type, cat, delay_min | firebase+appmetrica |
| `notif_setting` | setting, on | firebase+appmetrica |
| `vip_offer` | origin, action, boosted, show_n, bonus | firebase+appmetrica |
| `iap_grant_part_failed` | product_id, part, message | firebase+appmetrica |
| `system_reveal` | step_id | firebase+appmetrica |
| `system_unlock` | system, cost, via_ribbon, since_reveal_sec | firebase+appmetrica |
| `ride_add` | ride_index, ride_kind, cost, since_hint_sec | firebase+appmetrica |
| `stand_build` | stand, stand_name, cost | firebase+appmetrica |
| `upgrade_batch` | tier, count, cash_spent, on_bottleneck, systems_hist, status_hist, batch_seconds, starved_sec | firebase+appmetrica |
| `upgrade_milestone` | system, unit, level | firebase+appmetrica |
| `booking_done` | booking_id, booking_sec, cash_reward, gems_reward, offline | firebase+appmetrica |
| `goal_complete` | goal_id, goal_index, reward_cash, reward_gems, goal_sec | firebase+appmetrica |
| `race_start` | kind, minutes, stage, pity | firebase+appmetrica |
| `race_end` | kind, place, minutes, vs_target | firebase+appmetrica |
| `race_claim` | kind, place, gems, pack | firebase+appmetrica |
| `cup_join` | league, week_day, seats | firebase+appmetrica |
| `cup_points` | points, place, total, races, league, first | firebase+appmetrica |
| `cup_milestone` | index, gems, points, league | firebase+appmetrica |
| `cup_view` | league, place, seated, last, tab | firebase+appmetrica |
| `cup_prize` | place, league, gems, x2, move, races, plate, season_pts, star_gems | firebase+appmetrica |
| `highshot_open` | from, tickets, level | firebase+appmetrica |
| `highshot_run` | event, level, target, pct, hit, points, drop, red, zone_sec, over, tickets, runs | firebase+appmetrica |
| `ladder_step` | step, action | firebase+appmetrica |
| `holiday_view` | event, cards, phase, rung | firebase+appmetrica |
| `holiday_grant` | event, slot, rung, route, gems, swap | firebase+appmetrica |
| `holiday_claim` | event | firebase+appmetrica |
| `fw_open` | from | firebase+appmetrica |
| `fw_task` | id, day, pts | firebase+appmetrica |
| `fw_chest` | i, pts, day, tasks_open, to_claim, next_min | firebase+appmetrica |
| `fw_claim` | id, day, task_day, pts, cash | firebase+appmetrica |
| `fw_complete` | cash, day | firebase+appmetrica |
| `fw_go` | kind, day | firebase+appmetrica |
| `fw_go_locked` | kind, day | firebase+appmetrica |
| `calendar_open` | from, view | firebase+appmetrica |
| `wheel_open` | from, spins_left | firebase+appmetrica |
| `wheel_spin` | tier, kind, amount, alt, meter, meter_prize | firebase+appmetrica |
| `agency_card_show` | n, picks, from | firebase+appmetrica |
| `agency_join` | agency, from, members | firebase+appmetrica |
| `agency_leave` | agency, role, days | firebase+appmetrica |
| `agency_create` | agency, emblem, policy | firebase+appmetrica |
| `agency_open` | from, member | firebase+appmetrica |
| `drop_claim` | level, gems, scans, pack | firebase+appmetrica |
| `crew_call_ask` | card, rarity, need | firebase+appmetrica |
| `crew_call_help` | rarity, gem, helps_today | firebase+appmetrica |
| `comms_open` | unread | firebase+appmetrica |
| `comms_send` | len | firebase+appmetrica |
| `mission_claim` | tier, gems, scans, pack | firebase+appmetrica |
| `discovery_open` | from | firebase+appmetrica |
| `terraform_ad_charge` | charges, ads_left | firebase+appmetrica |
| `discovery_ad_charge` | charges, ads_left | firebase+appmetrica |
| `puzzle_solve` | kind, score, cut | firebase+appmetrica |
| `planet_claim` | rarity, gems, scans, packs, milestone | firebase+appmetrica |
| `catalogue_open` | — | firebase+appmetrica |
| `terraform_open` | from, state | firebase+appmetrica |
| `terraform_charge` | reward, captured, spent | firebase+appmetrica |
| `terraform_claim` | result, gems, scans, packs, spent | firebase+appmetrica |
| `launch_window_open` | from, kind, left_h | firebase+appmetrica |
| `launch_window_boost` | kind, amount | firebase+appmetrica |
| `highshot_tickets` | via, amount, tickets | firebase+appmetrica |
| `highshot_road` | event, step, kind, amount, points | firebase+appmetrica |
| `highshot_prize` | rank, of, bracket, points, sample | firebase+appmetrica |
| `expedition_send` | area, hours, squad, stage, trips | firebase+appmetrica |
| `expedition_report` | area, hours, tier, kind, ads, pity | firebase+appmetrica |
| `expedition_claim` | area, hours, tier, kind, gems, pack, artifact, cash_min | firebase+appmetrica |
| `expedition_skip` | area, hours, sec_left, ads | firebase+appmetrica |
| `expedition_squad` | gems, trips | firebase+appmetrica |
| `scan_use` | planet, heat, charges_left, scans | firebase+appmetrica |
| `scan_ad` | charges, ads | firebase+appmetrica |
| `scan_claim` | planet, kind, find, found | firebase+appmetrica |
| `venue_star` | venue, star, goal, venue_sec, on_return, gems, pack, origin | firebase+appmetrica |
| `venue_star_claim` | venue, star, gems, pack, from | firebase+appmetrica |
| `venue_stars_board` | board, gems, pack | firebase+appmetrica |
| `venue_sheet_open` | venue, stars, from, entered | firebase+appmetrica |
| `venue_expand` | action, venue, lv, sec, sec_left, method, gems, ads | firebase+appmetrica |
| `offline_block` | action, blocked_sec | firebase+appmetrica |
| `research_start` | research_id, level, cash_cost, duration_sec, slot | firebase+appmetrica |
| `research_complete` | research_id, level, method | firebase+appmetrica |
| `research_skip` | research_id, level, gems, sec_left | firebase+appmetrica |
| `research_slot_unlock` | slot, gems | firebase+appmetrica |
| `rocket_pick` | rocket_id, rocket, from_rocket_id, newest_rocket | firebase+appmetrica |
| `flight_start` | kind, range_km, boosted, session_flight, ms_before | firebase+appmetrica |
| `flight_end` | kind, pct, km, range_km, end, sec, hot_pct, holds, fuel_left_pct, need_pct, milestones, ms_before, boosted, session_flight | firebase+appmetrica |
| `offline_offer` | away_min, amount, capped, idle3x, jobs, ad_ready, double_offered | firebase+appmetrica |
| `offline_claim` | away_min, amount, multiplier, method, capped, idle3x | firebase+appmetrica |
| `daily_reward_offer` | day, lap, streak, grace_used, restarted, origin | firebase+appmetrica |
| `daily_reward_claim` | day, lap, streak, gems, cash, boost_sec, packs, milestone, grace_used, restarted, origin, multiplier | firebase+appmetrica |
| `privacy_prompt` | prompt, result, att_status | firebase+appmetrica |
| `rc_status` | result, attempt, wait_sec, fetch_sec, consent_wait, signal, error | firebase+appmetrica |
| `leaderboard_view` | scope, result, my_rank, total, period, metric | firebase+appmetrica |
| `leaderboard_profile_view` | scope, period, rank, is_self, metric | firebase+appmetrica |
| `leaderboard_open` | origin, metric, world | firebase+appmetrica |
| `world_profile_view` | origin, is_self | firebase+appmetrica |
| `world_event_open` | event, from | firebase+appmetrica |
| `world_stress_run` | test, waves, cleared, full, cash, card, bench, card_pct, exploits, caches, backdoor | firebase+appmetrica |
| `world_arena_attack` | league, band, win, gained, trophies, bench, card_pct, exploits, caches, backdoor, swing | firebase+appmetrica |
| `world_clan` | action, result, role, members, item, period | firebase+appmetrica |
| `arena_join` | league, result, room_real, late | firebase+appmetrica |
| `arena_season_claim` | league, place, move, gems, x2 | firebase+appmetrica |
| `arena_refill` | league, tickets, live, left | firebase+appmetrica |
| `arena_fight` | league, tickets, live | firebase+appmetrica |
| `arena_defence_view` | origin, total, breached, in_room | firebase+appmetrica |
| `arena_strike_back` | league, from, live | firebase+appmetrica |
| `world_tutorial` | step | firebase+appmetrica |
| `world_clan_intro` | action, picks, position, result | firebase+appmetrica |
| `profile_edit` | field, result | firebase+appmetrica |
| `score_submit` | result, submit_reason, score | firebase+appmetrica |
| `booking_start` | booking_id, region, row, bonus, choice, offline | firebase+appmetrica |
| `venue_open` | venue_name, theme, cost, prev_venue_min, hours_since_install | firebase+appmetrica |
| `venue_build_start` | venue_name, theme, cost, build_sec, prev_venue_min, hours_since_install | firebase+appmetrica |
| `board_complete` | — | firebase+appmetrica |
| `franchise_reveal` | brand_pending | firebase+appmetrica |
| `franchise` | run, brand, brand_total, brand_from, cash_lost, run_sec, brand_bonus | firebase+appmetrica |
| `brand_spend` | brand, item_id, wallet | firebase+appmetrica |
| `card_pack_open` | pack, n, src, new_count, best_rarity, dup_gems | firebase+appmetrica |
| `headhunt_view` | origin, left, rung | firebase+appmetrica |
| `headhunt_take` | slot, card_id, rarity, rung, price_kind, price, is_new, origin | firebase+appmetrica |
| `first_pack_step` | step, late, gems, pack, rarity, sys, gain_pct, ms | firebase+appmetrica |
| `clash_open` | from | firebase+appmetrica |
| `clash_run_start` | zero_days, access_left | firebase+appmetrica |
| `clash_run_end` | damage, shards, counted | firebase+appmetrica |
| `clash_retry` | damage, shards, counted | firebase+appmetrica |
| `clash_layer` | layer | firebase+appmetrica |
| `clash_result` | won, breached, rank | firebase+appmetrica |
| `clash_sign` | week | firebase+appmetrica |
| `zero_day_buy` | pack, gems | firebase+appmetrica |
| `vault_open` | index | firebase+appmetrica |
| `vault_claim` | index, reward | firebase+appmetrica |
| `vault_full` | index | firebase+appmetrica |
| `season_start` | season, day, carried_pro, carried_elite, tier, days_since_install | firebase+appmetrica |
| `season_open` | origin, season, day, level, pro, elite, claimable, tab | firebase+appmetrica |
| `season_quest_claim` | season, day, quest_id, metric, kind, quest_tier, xp, level, auto, swapped | firebase+appmetrica |
| `season_quest_swap` | season, day, quest_from, quest_to, quest_tier | firebase+appmetrica |
| `season_quest_refresh` | season, day, rerolled, used, level, origin | firebase+appmetrica |
| `season_level_up` | season, day, level, xp_total, origin | firebase+appmetrica |
| `season_reward_claim` | season, day, track, level, kind, gems, packs, boost_sec, cash, again, doubled, all, ad | firebase+appmetrica |
| `season_ad_xp` | season, day, xp, used, level | firebase+appmetrica |
| `season_level_buy` | season, day, levels, gems, level | firebase+appmetrica |
| `season_purchase` | season, day, level, track, sku, origin, carried, ready_cells | firebase+appmetrica |
| `season_end` | season, day, level, xp_total, pro, elite, claimed_free, claimed_pro, claimed_elite, unclaimed, quests_done, levels_bought, complete | firebase+appmetrica |
| `season_complete` | season, day, level, xp_total, pro, elite, quests_done, levels_bought | firebase+appmetrica |
| `map_event_open` | kind, from | firebase+appmetrica |
| `map_event_currency` | kind, src, n | firebase+appmetrica |
| `map_event_spend` | kind, what, n, gems, cash | firebase+appmetrica |
| `map_event_tier` | kind, track_tier | firebase+appmetrica |
| `map_event_crate` | kind, action, sku, why | firebase+appmetrica |
| `map_event_result` | kind, track_tier, score, place, gems, cur | firebase+appmetrica |
| `link_match` | mode, slot, real, xp | firebase+appmetrica |
| `link_lay` | n, perfect, mult | firebase+appmetrica |
| `link_live` | cable, share | firebase+appmetrica |
| `link_nudge` | cable | firebase+appmetrica |
| `link_cut` | cable | firebase+appmetrica |
| `hunt_scan` | n, loot, servers | firebase+appmetrica |
| `hunt_city` | city, scans, boosters | firebase+appmetrica |
| `hunt_booster` | what, via | firebase+appmetrica |
| `push_token_registered` | platform, refresh | firebase+appmetrica |
| `push_received` | type | firebase+appmetrica |
| `push_opened` | type | firebase+appmetrica |

## 5. 隐私同意：GDPR、ATT、Android/iOS PrivacyGate

### 5.1 状态模型与持久化

- `services/privacy.js` 暴露 `getState/saveChoices/acceptAndRequestSystemPermission/decline/requestSystemPermission/launchPrompt/shouldShowLaunchPrompt/launchPrivacyPending/region/iosGate/recordIosAnswer/reopenForm/syncFormAnswer/setRefusalPolicy/simulate/resetMock`。
- 同意选择存 `svc.privacy.consent`（API 持久化），规范 `{version:2,analytics:boolean,ads:boolean}`；兼容旧值 `"accepted"`→两项 true、`"declined"`→两项 false、JSON 字符串/对象。状态字段：`platform`（ios/android/web）、`native`、`appConsent`（accepted/declined/custom/unknown）、`choices`、`attStatus`（authorized/denied/notDetermined/restricted/unavailable）、`trackingRefused`、`systemTrackingDenied`、`canAnalytics`、`canAds`、`canTrack`。
- **核心推导**：`canAnalytics = choices.analytics`；`canAds = choices.ads && (非原生 iOS || attStatus == authorized)`。因此 iOS 原生只有用户同时同意广告且系统 ATT authorized 才允许广告标识/追踪；仅 analytics=true 不含广告。`canTrack = canAnalytics || canAds`。在隐私拒绝时若策略为 `decline-all` 则强制两项 false；默认策略为 `notice`，保留用户选择但 `canAds` 仍受 ATT denied/restricted 压制。
- 启动提示决定 `launchPrompt(state)`：原生且 appConsent=unknown → ATT 拒绝/restricted 时 `no-tracking-notice`，否则 `consent`；原生 iOS 且 ATT=notDetermined 且用户至少选 an/ads 中一个 → `consent`（请求 ATT）；其他 `none`。`shouldShowLaunchPrompt` 仅在返回 `consent` 时为真；`launchPrivacyPending` 对非 none 为真。

### 5.2 ATT（iOS）

- 原生桥优先 `Capacitor.Plugins.TrackingConsent`：`getStatus()` → 合法状态；`requestPermission()` 触发系统 ATT；`openSettings()` 打开系统设置。文本常量使用应用名 `"Idle Rocket Launchpad"` 与系统 ATT 文案“Allow … to track your activity across other companies' apps and websites?”。后台回前台会重新读 `getStatus`，若变化则发出 `privacy:change`。
- Web mock/非原生开发环境：模拟系统弹窗 `pv-att`，状态默认 `"notDetermined"`，持久在 `oc.mock.att`；latch `oc_att=authorized|denied` 可模拟；无 UI 时无法模拟并保持原状态。`requestSystemPermission()` 在 iOS 原生上调真实 ATT；Web 上返回当前模拟状态。
- `saveChoices(analytics, ads, {requestSystemPermission?=true})`：保存 version2；若用户勾选任一且为 iOS 则默认调用 ATT；ATT 返回 denied/restricted 且 policy=decline-all 时回写两项 false。`acceptAndRequestSystemPermission()` 两项 true 后请求，`decline()` 两项 false 不请求。

### 5.3 UMP / Google PrivacyGate（GDPR/地区）

- 代码并未直接 `import { ConsentInformation }`；通过原生封装 `Capacitor.Plugins.PrivacyGate`，注释/日志明确是 Google's form / Google's stored answer（UMP 式同意管理）。iOS 需同时存在 `TrackingConsent` 才启用 `iosGate`；Android 读取 `PrivacyGate.storedAnswer()` 同步。方法：`storedAnswer()`, `consult({present:true,debugGeography?:"eea"})`, `reopenForm({debugGeography?:"eea"})`, `holdMaxFlow()`。无插件/非原生则返回未知。
- 表单答案归一化为 `{gdprApplies:boolean|null,hasTcString:boolean,purposeConsents:string}`。GDPR 适用且存在 TC String 时，从字符串读取 purposes：1=存储/访问信息、3=创建个性化广告档案、4=选择个性化广告。`analyticsFromForm = consent purpose 1`；`ads = !(gdpr && tc && !(p1&&p3&&p4))`；任一核心用途 1/3/4 缺失视为 `refusedInForm`。若 `gdprApplies` 明确 false/outside，则 analytics=true、ads 取决于 ATT authorized；GDPR 明确 true 但没有 TC string → 两项 false；信息未知则等待，不贸然给同意。
- `region()`：可用 `oc_region` latch，否则 `navigator.language` 主区域/Intl maximize；EEA 国家/地区集合为 AT,BE,BG,HR,CY,CZ,DK,EE,FI,FR,DE,GR,HU,IE,IT,LV,LT,LU,MT,NL,PL,PT,RO,SK,SI,ES,SE,IS,LI,NO,GB,CH（31 项；含英国/瑞士等按代码集合）。`eea=true/false` latch 可覆盖；返回 `{country,eea,source}`。开发 profile 下 `oc_eea=1` 传 `debugGeography:"eea"` 给原生 consult/reopen。
- `iosGate()`：当 iOS 有 Google gate+ATT 时，先读 ATT 与 stored answer；若 ATT=notDetermined 且表单尚未明确拒绝，调用 `consult({present:true})` 显示表单（记录 region）；随后若表单未拒绝则 `requestSystemPermission()` 请求 ATT；调用 `holdMaxFlow()` 阻止 MAX 自动弹自己的 CMP；最终返回状态。`recordIosAnswer()` 处理启动回答：若 appConsent 仍 unknown，必要时展示表单或 ATT，再以 `answerFromPrompts(att,form,region)` 合成两项选择并记 `privacy_prompt {prompt:"gate",result:"form_refused"|"prompts",att_status}`。
- `reopenForm()` 调用原生重开（可能先咨询再 reopen），展示后结合当前 ATT 和表单写回选择。`syncFormAnswer()` 仅在 Android 原生读取 `PrivacyGate.storedAnswer()`（无插件时的 web mock 可用 ads.cmp state 模拟）；映射 `{analytics:p1,ads:!refused}`，与本地比较，变化则写回并记 `privacy_prompt gate/form_accepted|form_refused`。`setRefusalPolicy("notice"|"decline-all")` 影响 ATT denied 时是否强制全退（默认 notice）。
- 默认广告 SDK 同意门控：分析层把 `canAnalytics`、`canAds`、`attStatus` 同步到 Firebase/AppMetrica/Adjust/Crashlytics；MAX 的 CMP 由原生 PrivacyGate/MAX consent flow 接口及上述 gate 安排。首次启动 `launchPrompt()` 只能由原生 UI 驱动；`requestSystemPermission()` 还会处理拒绝后策略回落。整体是双 Opt-in（分析、广告分开）+ 地区表单 + iOS 系统 ATT。

## 6. 评分引导 `services/rate.js`

- 默认远程参数：`rate_prompt_enabled=true`，`rate_prompt_active_sec=600`（最低强制 60s），`rate_prompt_after_iap=true`，`rate_url_ios=""`（默认空=不启用评分，需要远端配置 App Store URL），`rate_url_android="https://play.google.com/store/apps/details?id=com.studioadept.launchpad"`。读参仍经 remoteConfig，支持 latch `oc_rc_*`。
- 可用条件：`enabled` 开关且平台 URL 非空且有 `OC.ui.modal`。两种到期源：累计活跃 `activePlayMs` ≥ `max(60,rate_prompt_active_sec)*1000`（默认 600s）；或 `interstitials.firstAdOwed()` 为真、或最近一次真实非恢复 IAP 成功（`iap:purchased` 且 `outcome.ok && !restored`）后 `rate_prompt_after_iap`，观察 `iapOwed` 在 2000ms 后到期。IAP 触发先置 `iapAt`，状态里一旦过期并展示就置 `iapDone=true` 和 `timeDone=true`。
- 阻止展示的环境：已有评分弹窗/isOpen、`document.visibilityState!=="visible"`、启动遮罩仍 pending、有任意 `.oc-scrim/.oc-ad/.oca-break/[aria-modal]`（1500ms 安静期）、刚发生 `moveUp` 或 `prestige(action=train)` 后 30000ms arrival 冷却、购买进行中、插屏/激励播放中、新手引导活动、WORLD HACK/世界比赛运行、当前 screen 为 `flight`。打开后 `holdsAds=true`；关闭后再阻塞 30000ms。
- 交互：弹窗标题 `"ENJOYING IDLE ROCKET LAUNCHPAD?"`，5 星自选。点击后 450ms 动画：5 星→先调用原生 `Capacitor.Plugins.InAppReview.requestReview()`（若可用），失败或不可用则 `openUrl(平台商店 URL)`，并 toast Thanks；1–4 星→切到 `"THANK YOU"` 反馈页，优先展示 `META.settings.discordUrl`（默认 `https://discord.gg/u9sAb5Sq27`），有 Discord 按钮（打开 URL 并记录 feedback）或 CLOSE。`NOT NOW`/点关闭也会保存状态并等下次资格。状态 `svc.rate.state={timeDone,iapDone,rated5,shows,stars,at}`；`rated5` 后永久停止；`timeDone` 阻止时间触发的重复弹窗，不阻止之后首次 IAP 再触发。
- 埋点 `rate_prompt {trigger:"play_time"|"iap"|"manual"|"dev",action:"shown"|"rated"|"dismissed"|"feedback",stars?}`；`manual` 只在 status 允许且主动 `show` 时进入，`dev` 不计次数不落盘。商店 URL 用 `oc.cap` `getPlatform()` 判断，iOS URL 空时直接 disabled。

## 7. 本地推送/通知

### 7.1 桥、权限与计划器

- 原生桥：`window.OCNative.notifications`（`available/check/request/channels/schedule/cancel/pending/onTap/onAppState/openSettings`）；另有原生 `push:open` 插件回调用于通知点击路由；Web mock 存 `oc.mock.notif`（默认 prompt，`oc_notif_answer=deny` 模拟拒绝），调度只打印。无 Capacitor LocalNotifications 直接调用；由原生 bridge 统一实现。`OCNative.notifications` 缺失且非 mock 时 `unsupported`，Web 只显示“IN THE APP ONLY”。
- 状态 `svc.notif.state={on,userOff,cats:{daily,timers,clan},asked:{first_session,clan_join,expedition},softNo,osAsks,os,hours:[],clanSeen}`。权限 `prompt/prompt-with-rationale/granted/denied`；用户软拒绝 `softNo`，最多两次 OS 询问防骚扰；`notif_enabled=true`，`notif_daily_cap=3`、`quiet_start_h=22`、`quiet_end_h=9`、`notif_daily_hour=19`、`daily_days=3`、`comeback_days=7`、`min_lead_sec=120`，通道开关 `notif_daily_enabled=true,notif_timers_enabled=true,notif_clan_enabled=false`（服务内置默认 clan=true，以远程默认表为准）。`notif_ask_*` 控制软引导：首次主动询问，clan/expedition 可关，活跃至少 300s 且无模态、事件安静 1500ms/做完动作 2500ms 才问。
- 前台启动：读权限、隐藏/清除已送达，按当前游戏状态 `plan(now)` 产出通知列表和丢弃原因；退到后台（`visibilitychange`/session end/`onAppState(false)`）：取消旧的 40 个槽位中未用项并 `schedule(items)`。每项 `{id,title,body,at,channel,extra:{type,cat,at,merged}}`。ID 范围 `7101..7140`（`ids:{first:7101,count:40}`）；通道映射 timers→`oc_timers`（importance 3）、clan→`oc_clan`（3）、daily→`oc_daily`（2）。
- `config/notifications.js.rules`：`mergeMin=20,labBatchMin=10,labMax=3,bookingMinLeadMin=10,dailyGapH=3,dailyMinLeadH=6,vaultRemindH=4,weekWarnH=3,cupWarnH=4,horizonDays=8,maxPending=24,warDays=2,historyMax=21,historyMinSamples=3,askQuietMs=1500,askAfterMomentMs=2500`。合并：20 分钟内多个到期项合并到最高优先级事项并保持最后时间；文案追加次要项短句；研究 10 分钟内批量合并（最多 3 组）。过滤：早于 now+120s、超 8 天 horizon、每日通知与其它通知前后 3h 间隔、深夜免打扰（22:00–09:00）、每日全局 cap 3 条（按本地日分组，按优先级挑选）；最多保留 24 个 pending。每日类型排程 3 天窗口 + 第 7 天 comeback（如开启），每日 19:00 附近；若已有密集事项改为统一 `"daily"` 摘要。
- 文案模板来自 `copy`，占位符 `{rig},{client},{item},{lv},{area},{cap},{h},{day},{gems},{n},{name},{skin},{cur},...`；未填变量时仍有标题；支持短句 `short` 与 `plus` 拼接。`notif_schedule` 带 count、daily/timers/clan 计数、types、first_min、dropped(wait/horizon/quiet/cap/busy_day/max_pending)、reason；另有 `notif_permission/notif_setting/notif_open` 事件。

### 7.2 通知类型与触发表（21 类）

| type | 通道 | 优先级 | 触发/文案核心 | 点击去向 |
|---|---|---:|---|---|
| `build` | timers | 90 | 场地 BUILD 完成倒计时：`BUILD COMPLETE / Your {rig} build is done.` | `clients` |
| `venue` | timers | 85 | 根据当前税率/现金估算攒够下一发射场价格时：`{rig} IS AFFORDABLE`；默认仅限 7200s 内 | 不开特定面板（留在当前/工程） |
| `lab` | timers | 80 | 研究完成：单个 `{item} LV {lv}` 或 10min 内批量 `{n}` 项；`RESEARCH DONE` | `lab` |
| `booking` | timers | 70 | 当前合同预计完工（剩余≥10min才排）：`CONTRACT DONE` | 无特殊跳转 |
| `expedition` | timers | 72 | 远征队返回时间：`SQUAD IS BACK / ... from {area}` | 无特殊跳转 |
| `cup` | timers | 75 | WEEKLY CUP 结束前 4h：`WEEKLY CUP ENDS SOON` | 无特殊跳转 |
| `scan` | timers | 50 | 扫描充能满时：`SCANS RECHARGED / All {n}` | 无特殊跳转 |
| `war` | clan | 75 | DAILY WAR 开战或相关定时：`DAILY WAR IS LIVE / … until {end}. RALLY +5% POPULARITY` | `world→clan` |
| `access` | clan | 65 | ROOT ACCESS 充满：`ROOT ACCESS FULL {n}/{n}` | `world→clan` |
| `clash` | clan | 60 | WEEKLY HACK/BOSS 开放：`WEEKLY HACK OPEN / {boss} is up` | `world→clan` |
| `vault` | clan | 55 | CLAN VAULT 达标/4h提醒：`CLAN VAULT READY` | `world→clan` |
| `offline` | timers | 50 | 当前现金产出率下离线上限储满预计时间（最多 7200s）：`OFFLINE STORAGE FULL / {cap}` | 无特殊跳转 |
| `arena` | timers | 45 | 竞技场票恢复满（`ARENA TICKETS BACK`）或新赛季开（`NEW ARENA SEASON`） | `world→arena` |
| `week` | clan | 40 | CLAN WEEK 结束前 3h：`CLAN WEEK ENDS SOON` | `world→clan` |
| `map_event_ends` | timers | 58 | 地图活动结束前提醒：`{skin} ENDS SOON / {h} h left` | `world→mapevent` |
| `map_event_live` | timers | 52 | 地图活动开始：`{title} IS LIVE / {skin} is on the WORLD map for 5 days` | `world→mapevent` |
| `map_event_rival` | timers | 47 | 对手超过你的排名：`{name} passed you in {skin}` | `world→mapevent` |
| `map_event_partner` | timers | 44 | 合伙人铺设进度：`{name} laid {n} on {skin}. Lay your end.` | `world→mapevent` |
| `map_event_drops` | timers | 42 | 活动掉落货币满：`{cur} READY / DROPS are full` | `world→mapevent` |
| `daily` | daily | 30 | 每日摘要（奖励、通行证、活动、转盘、任务、离线满、压力测试 keys、公会捐献、免费卡包等），`copy.daily.*`；按本地日 19 点排 | 无特定/默认当下 |
| `comeback` | daily | 20 | 距上次打开若干天（默认 7）后回流：`YOUR ROCKETS MISSED YOU` | 无特定 |

额外：通知点击回调 `We(route,tab)` 会先等 launch 收尾；若当前是 busy 模态（除 coach/rate）延迟重试，切到目标 screen 并调用对应 tab；`push:open` 类型映射 `join_request→world/requests`，其余 world 通知路由到相应页。历史 `oc.svc.history` 最多保留 21 条样本，少于 3 条时用默认 19 点估计通常活跃小时；`onAppState` 在前台取消本地计划并重排，后台重新 schedule。所有通知是本地/原生计划，不是服务端 FCM 推送。

## 8. Firebase 项目与云存档

### 8.1 Firebase 项目与配置

- `config/firebase-config.js`：`FIREBASE_ENABLED=true`，`CLANS_ENABLED=false`、`ARENA_ENABLED=false`、`CLASH_ENABLED=false`、`VAULT_ENABLED=false`、`CLAN_PUSH_ENABLED=false`；云端存档 `CLOUD_SAVE_ENABLED=true`、`platforms:["android"]`。
- Web App Firebase config：
  - `apiKey`: `AIzaSyCbWlw-3lQzikqIclTgIEBvXNQMxzyJNa8`
  - `authDomain`: `com-studioadept-launchpad.firebaseapp.com`
  - `projectId`: `com-studioadept-launchpad`
  - `storageBucket`: `com-studioadept-launchpad.firebasestorage.app`
  - `messagingSenderId`: `475613822751`
  - `appId`: `1:475613822751:web:65ad01eaa49c56201d7a2a`
  - `measurementId`: `G-Q311VF13EN`
- `auth.provider="anonymous"` 为默认；`appCheck.mode="off"`, `webSiteKey=""`；`functionsRegion="us-central1"`；`paths={players:"players",boards:"boards",shadowBans:"moderation/shadowBans"}`；`boardIds={global:"global",countryPrefix:"c-",weeklyPrefix:"w-",revenuePrefix:"r-",trophiesPrefix:"t-"}`；callable functions：`socialSubmitScore,socialUpdateProfile,socialDeleteProfile,socialPublishBoards`。
- `cloud`：`saves:"playerSaves",archive:"playerSaveRecoveryArchive",archiveSub:"playerSaveBackups",maxPayloadBytes:450000,writeIntervalMs:120000,coverWriteIntervalMs:600000,bootTimeoutMs:6000,reconnectReadMs:10000,flushWaitMs:4000,identityFlushWaitMs:30000,retryBaseMs:15000,retryMaxMs:300000,backupEvery:8,pickerTimeoutMs:45000,functions:{bootstrap:"createGameCenterBootstrapToken",exchange:"exchangeGameCenterNativeToken"}`。
- `limits`：`minWriteSec:20,tierMax:8,rangeMax:1e9,scoreMax:1e300,trophiesPerWin:32,trophiesPaceSec:8,trophiesBurst:3,trophiesSlack:100,trophiesCreateMax:2000,profileEditsPerDay:20`。本地模块 `vendor/firebase.js` 动态加载，secondary app 名 `oc-social`；Firestore SDK 启用本地持久缓存与 long polling（Firestore `initializeFirestore`）。原生壳可走 `OCNative.firebaseAuth`/AppCheck mint 桥。

### 8.2 启动门控、账户绑定与隐私保护

- 仅 Android 原生壳启用云存档（`enabled()`= CLOD_SAVE_ENABLED && platform 属于 platforms && 有原生认证桥），Web/非 Android 直接 off；`cloud.hold`/`gameHold` Promise 在同步完成/放弃前压住 mods 加载，避免先玩旧本地档覆盖云存档。启动按 `localStorage oc.cloud.probe`、`oc_cloud=early|off` 等 latch 可切 early 启动/慢启动诊断；无 `oc_cloud.probe` 指示时先尝试恢复再启动，网络超时 6000ms。
- Firebase Auth：匿名登录保持 uid；在 Android 原生提供 `OCNative.googleSignIn`（Google ID token）时，用 `GoogleAuthProvider.credential` 链接或切换到已存在账号；iOS 提供 `OCNative.gameCenter` 时，经 callable `createGameCenterBootstrapToken` → 原生 `authorizeFirebase({mode:"link",bootstrapCustomToken})` → callable `exchangeGameCenterNativeToken` → `signInWithCustomToken` 恢复 Game Center 绑定。`providerId` 常量 `google.com`/`gc.apple.com`，subject hash=SHA-256(`providerId:uid`)。身份切换用本地 journal marker 记录 `{version:1,sourceUid,targetUid,providerId,subjectHash}`，崩溃/超时后凭 marker 恢复链接或切换，不丢原匿名存档；`identity` 状态快照可看 `linked,email,sessionLost,recoveryPending,deviceOnlyRecovery,identityPending,busy,stage,lastFailure`。
- Firebase App Check 默认 off；若有原生 bridge 可 `initialize/getToken`，token 缓存/提前刷新，失败退原生 token。安全规则应限制 `playerSaves/{uid}` 只允许该 uid 读写（原生/云端规则不在 Web 包内）；客户端仍会校验文档 schema/uid/rev/gen/hash/tokens。

### 8.3 存档文档结构与完整性

- 主文档路径 `playerSaves/{uid}`。字段：`schemaVersion:1, uid, revision(>=1 单调递增), saveVersion, minWriterVersion, payloadJson(规范 JSON 字符串), payloadHash(SHA-256 64 hex), writerInstallId(最多64), platform, resetGeneration(非负整数), createdAt/updatedAt(Firestore Timestamp)`。`createdAt` 保留首次创建时间，更新不覆盖。
- 读头严格校验：schema=1、uid、revision/saveVersion≥1、minWriterVersion≤saveVersion、resetGeneration≥0、createdAt 合法、payloadJson 非空且字节数≤450000、payloadHash/SHA-256 与 payloadJson 匹配、能 JSON.parse、bundle 的 `sv/gen` 与头一致；若 `saveVersion>当前支持` 或 `minWriterVersion>当前版本`，标记 `future=true` 要求升级，不尝试发奖/覆盖。服务器时间以认证 token `iat` 作为可信时钟锚。
- 存档 payload 为 `OC.vault` 输出的 envelope，当前结构 `{b:1,sv:5,gen,at,items:{v4...},raw,tokens}`：`b` bundle 标记、`sv` schema/save 版本（当前 SV=5）、`gen` reset generation、`at` 保存时间、`items` v4 业务状态（资源、进度、已发奖、升级等）、`raw` 非结构化兼容数据、`tokens` 购买/续期令牌集合。规范化 JSON 经 SHA-256。`vault.valid`/`atGen`/`mergeEntitlements` 由另一模块提供；合并只在云版本是本地 token 超集且选择云时并回本地 entitlement flags（仅 `meta.ent` 为真），不泛化合并所有进度。
- 写入：`encode(bundle)` 校验大小并算 hash；`encodeAt(bundle,gen)` 盖当前 generation。更新调用本地标记 `oc.cloud.*.sending` 保存待写 hash，用 Firestore 事务/条件更新：首次事务 `runTransaction` 读现文档，若 revision/resetGeneration/createdAt 与预期不符抛 `oc/revision-conflict`，否则写 revision+1；已有 revision 的 fast path `updateDoc` 保留 createdAt，权限拒绝转冲突。本地保存成功后写 meta（uid/revision/gen/hash）。失败保留 pending，15s 起指数退避封顶 300s，在线/回前台/flush 立即重试。
- 轮询与触发：写后等待 `writeIntervalMs=120s`（普通保存）或封面期间 `coverWriteIntervalMs=600s` 才允许下一次远端写（`minWriteSec=20` 下界）；`flush` 等待最多 4000ms（身份切换 30000ms）。`visibilitychange→hidden` 触发 flush(false)；`online` 触发 `resumeAfterOffline`；重连 `getDocFromServer` 超时 10000ms；启动/定时一次读取，不是 Firestore onSnapshot 实时字段同步。写入前后用 `sending`/`meta` journal 保证 crash 后识别“最后已发出的 hash”并对账；`bootTimeoutMs=6000`，`retryBaseMs=15000,retryMaxMs=300000`。
- 备份/恢复：云端主文档被另一个版本/设备改动且本机有未上传修改时，不盲目覆盖。先根据本地 primary/backup、meta hash、远端 revision 比较做三方决策（见下）；若需保留本地进度而上行，先将本地 bundle 写到 `playerSaveRecoveryArchive/{uid}/playerSaveBackups/{archiveId}`，archiveId = SHA-256(`gen:revision:localHash:remoteHash`)，再事务检查远端头未变、归档冲突保护，写归档后更新主文档 revision+1。归档字段包含 `schemaVersion:1,uid,reason:"identity_recovery_pair",sourceRevision,sourceResetGeneration,saveVersion,minWriterVersion,payloadJson,payloadHash,writerInstallId,platform,backedUpAt,counterpartSourceRevision,counterpartSourceResetGeneration,counterpartSaveVersion,counterpartMinWriterVersion,counterpartPayloadJson,counterpartPayloadHash`；即同一归档同时保全本机与远端两份完整 payload。本地 `vault` 还使用 `backupEvery:8`（最少 1）：成功保存计数每达到 8 的倍数就把主存档槽镜像写一份到本地 `save_bak`，普通保存先写 primary 后异步备份，云端恢复/迁移写入则主备都写并回读校验。云端恢复任务失败按 retry 抖动延期（`attempt` 计数递增、上限封顶 5 后继续按最大退避重试），并不会丢弃恢复快照。恢复/冲突选择成功后采用远端头并写本地 meta；失败保持 device-only/只读保护，不丢本地。
- 冲突策略 `policy.decide` 输入本地来源 missing/corrupt/unavailable/primary/backup、localGen、remoteGen、localHash/remoteHash、localMeta.revision、remoteRevision：远端为空→本地有数据则 upload_local否则same；remoteGen>localGen→use_remote，反之 upload_local；本地 missing/corrupt→use_remote；hash same→same；无可靠 meta/本地来自 backup→conflict；remoteRevision<meta.revision→upload_local；仅本地变→upload_local，仅远端变→use_remote，两者都变→conflict。`recommend(local,remote)` 先比较是否有意义进度，再比 `vault.describe` 的 score、lastAt；`compareTokens` 判 same/local_superset/remote_superset/divergent。`lostProgress` 检测保存代/游玩时长回退/生涯分数下降，防止旧档覆盖新进度。
- 用户冲突 UI `src/cloud-ui.js` 全屏 `#ocCloud`：`pick` 展示 CLOUD SAVE/THIS DEVICE 选项、游玩时长格式化、说明“nothing changes until you confirm”；`block` 用于网络/权限/保存损坏/待重试，提示 RETRY/CHECK AGAIN；若 `deviceChoiceCloudPaused`（选了云缺购买的本地档）则本地继续可玩、云同步保持暂停，云文档不改，新购买只写本机；若两份都有不同已完成购买，`purchase_review` 保护两边完整经济并交支持人工审查，不自动合并/重放已付费奖励。`close/hideSplash/isOpen/fmtPlay/fmtDate` 为配套工具。选择 cloud 时重新 server read 并验证头未变再 adopt；选择 device 时持久 offline marker 并 deviceOnly 阻碍后续上传，直到联网重试成功完成恢复对账。

## 9. netgate 网络门控

- `src/netgate.js` 默认 `offline_block_from_venue=2`、`offline_block_grace_sec=5`，并读远程同名键（clamp 到 defaults 范围）；调试 latch `oc_netgate=off|on|fake`、`oc_netgate_from`、`oc_netgate_ms`、全局 `__OC_NETGATE=off`、`__OC_NETGATE_FROM/__OC_NETGATE_MS`。iframe 嵌入（top!=window）默认自动关闭门控，除非显式 `oc_netgate=on`；`oc.netgate=off/0` 禁用。仅在前台页面有效运行时启动。
- 适用条件：`applies = remoteGatesEnabled && (当前档位 stage >= fromVenue (默认2) || 已转生/训练次数 prestige.trainings>0)`；`stage` 取 `OCG.chipsApi.stage()`，非 chips 模式取 `el.meta.tier`；`prestige.trainings` 取 `el.meta.prestige.trainings`。即新账号第 0/1 档离线不拦，从第 2 档起或已有转生，离线必须满足条件。
- 离线判定 `navigator.onLine===false` 或调试 `fake=true`；在线恢复立即评估（online/offline 事件 + 1s 轮询），离线持续累计 `offSince`；若状态满足适用条件，连续离线达 `graceMs`（默认 5000ms）后进入 blocked；未达则仅显示离线不阻断。注意计时只从脚本观察到的离线开始，首次加载若已离线 `offSince` 在首次 check 设置，给 5s 宽限。
- blocked 时创建固定全屏 `#netGate`（z-index 2147483500），显示离线说明/TRY AGAIN；设置 `#app.inert=true`，模糊焦点并聚焦重试按钮，显示期间每 1s 复检；只**遮罩/屏蔽输入**并非强制断网或阻止后台网络；`fake` 读作离线直到 TRY AGAIN，开发面板可强制模拟。清除时隐藏层、恢复 inert、埋点 `offline_block{action:"cleared",duration_sec?}`；显示埋点 `offline_block` action shown。状态有 `{on,from,venue,applies,offline,offFor,blocked,fake,grace}`，`check()` 供外部触发。门控不直接处理 IAP/广告支付，只阻止离线超宽限的后续游玩以诱导联网恢复云端/服务端状态；其宽限与云存档离线队列独立。

## 10. 交叉结论与商业化风险观察

1. **付费档位由客户端配置驱动**：原生商品仅有 catalog 内 SKU；`welcome_pack_last` 与 `welcome_pack` 同商店 ID、`gems_2750` 实际发 2850，原生/服务端收据处理必须信任客户端声明的 SKU 才能发放对应档奖励；默认无强制验签/服务端核验，是主要完整性边界。
2. **广告变现只有 MAX 一个 SDK/桥**：具体 ad unit/瀑布流在原生 `OCNative.max`；Web 45 激励位有独立每日 cap 与远程覆盖（如 scan 12→4、headhunt 3→1、wheel_gold 5→2）。大量 ad 位依赖活动/系统状态而非仅靠 cap（例如 daily_double 每轮、season 每格）。部分远程默认把功能关掉（terraforming/discovery/map_event），代码中的配置不能视作线上全部启用。
3. **插屏不是固定每 N 次**：是活跃门槛 600s/tier2 → repeat 250s → min gap 120s，并叠加 noAds、静默/模态/点击冷却与社交退出 30s；App Open 是补偿已中断插屏一次，不是独立开屏广告网络。无广告付费只去掉强制插屏，不屏蔽自愿激励。
4. **VIP 是永久礼包不是订阅/等级进度**：核心商品 `vip_bundle` $19.99（vip+noAds+income2x+钻+2 legendary），另有 500 gems followup（广告暂停10min、弹窗冷却10min、窗口15min）和卡包 100 gems followup（窗口15min）；没有周期扣费或续订。
5. **通知均在客户端本地计划**：默认 3 条/日上限、22–09 免打扰、8 天 horizon、40 原生 ID 槽和合并策略；Web 不展示实际系统通知，只有原生桥开启后才有真实推送。远程默认 `notif_clan_enabled=false`， clan 通道相关通知默认被类别开关挡住。
6. **数据合规面**：Firebase/AppMetrica/Adjust 三端在 analytics 同意后才允许日志；广告另受 ATT/地区表单约束；Crashlytics 用 analytics 同意；默认启动为非 EEA 区根据语言判断，但 `oc_region/oc_eea` 可覆盖，测试时注意模拟 EEA 表单位置。
7. **云存档防覆盖机制明显强于内购防伪**：rev+generation+hash 的事务/归档/双份保留避免丢档，但客户端仍可改本地并提交自洽的新 revision；是否接受取决于服务端 Firestore 规则/云函数，不能仅凭 Web 代码认定防作弊。云存档只 Android；`CLANS/ARENA/CLASH/VAULT` 等开关默认关，Firebase 配置仍完整。
8. **netgate 是软门控**：关掉/嵌入 iframe/离线带宽限可绕过遮罩，且它不切断网络；其意义是 UI 层强提醒与阻断操作，不是安全边界。

# Android 宿主层 / 原生 SDK / 打包配置 技术说明

> 样本：`com.studioadept.launchpad`（**Idle Rocket Launchpad**），XAPK 拆包件。
> 分析工具链：macOS 环境无 `aapt/aapt2/apktool/jadx/dexdump/baksmali`，本报告全部数据由本会话自研 Python 解析器产出（`tools/axml.py` AXML 解码、`tools/dex.py` DEX 结构解析、`tools/arsc.py` resources.arsc 解析、`tools/dexconst.py` DEX 常量提取），不依赖外部工具。

## 1. 应用标识与打包配置

| 项 | 值 |
|---|---|
| package | `com.studioadept.launchpad` |
| versionCode | `19` |
| versionName | `1.5.0` |
| minSdkVersion | `24` |
| targetSdkVersion | `36` |
| compileSdkVersion | `36`（codename `16`） |
| platformBuildVersionCode / Name | `36` / `16` |
| requiredSplitTypes | `base__abi,base__density` |
| splitTypes | ``（空） |
| installLocation | 未声明（默认 internal） |

**打包形态**：XAPK = 1 个 base APK（67 MB，8 个 dex）+ 17 个语言 split + `config.xxhdpi`（xxhdpi 密度）+ `config.arm64_v8a`（单一 ABI 拆分）。`requiredSplitTypes="base__abi,base__density"` 表明这是 Android App Bundle（`.aab`）经 bundletool 生成的拆分包，`base__abi`/`base__density` 为强制拆分维度，因此**仅支持 arm64-v8a + xxhdpi 单一密度**，其它设备从 Play 侧按需下载对应 split。

**构建/打包线索**

| 来源 | 线索 |
|---|---|
| `main/META-INF/version-control-info.textproto` | `generate_error_reason: NO_SUPPORTED_VCS_FOUND`（构建环境无受支持 VCS，AGP 回退生成） |
| `main/androidsupportmultidexversion.txt` | `git.version=a1f28028ba4e22c11cfaffe0e37ae27be1eea0c3`（AndroidX 多 dex 支持库版本溯源） |
| `main/META-INF/stamp-cert-sha256` | APK 签名证书 SHA-256 指纹（bundletool 拆分标记） |
| `main/assets/dexopt/baseline.prof(.m)` | Baseline Profile（AGP 8.x R8 baseline profile） |
| `main/classes.dex` … `classes8.dex` | 8 个 dex，multidex（非 legacy multidex，依赖 minSdk 24） |
| `main/META-INF/BNDLTOOL.SF` / `BNDLTOOL.RSA`（各 split） | 每个 split 独立签名，确认为 bundletool 产物 |

**application 节点属性**

| 属性 | 值 | 说明 |
|---|---|---|
| `android:theme` | `@0x7F14000D` | 主题资源 |
| `android:label` | `@0x7F130021` | app_name = "Idle Rocket Launchpad" |
| `android:icon` | `@0x7F100001` | 图标 |
| `android:name` | `com.pairip.application.Application` | **Pairip** 授权/DRM 壳 Application（继承自 App 入口，负责 license check） |
| `android:allowBackup` | `false` | 禁止 ADB 备份 |
| `android:hardwareAccelerated` | `true` | 硬件加速（WebView 渲染必需） |
| `android:supportsRtl` | `true` | 支持 RTL |
| `android:extractNativeLibs` | `false` | so 直接从 APK 映射加载（`useLegacyNativeLibrary=false`） |
| `android:roundIcon` | `@0x7F100003` | 圆形图标 |
| `android:appCategory` | `0` | 未分类（游戏类应为 1） |
| `android:appComponentFactory` | `androidx.core.app.CoreComponentFactory` | AndroidX 组件工厂 |

> **未声明**：`android:networkSecurityConfig`、`android:usesCleartextTraffic` 均不存在。`targetSdk=36` ≥ 28，平台默认禁止明文 HTTP（明文流量被系统拒绝），且若宿主 WebView 内存在 `http://` 资源需依赖 Cordova/Capacitor 层的白名单配置；本包 `assets/` 内未见自定义 `network_security_config.xml`。

## 2. 权限清单

### 2.1 uses-permission（20 条）

| 权限 | 保护级别 | 归属 | 用途 |
|---|---|---|---|
| `android.permission.INTERNET` | normal | 网络 | 广告/归因/云函数请求 |
| `android.permission.ACCESS_NETWORK_STATE` | normal | 网络 | 判断联网类型 |
| `com.android.vending.BILLING` | normal | 计费 | Google Play Billing（订阅/内购） |
| `com.google.android.gms.permission.AD_ID` | normal | 广告 | Google 广告 ID |
| `android.permission.POST_NOTIFICATIONS` | normal | 系统 | Android 13+ 通知权限（本地/远程推送） |
| `android.permission.WAKE_LOCK` | normal | 电源 | AdMob/ExoPlayer 播放保活 |
| `android.permission.VIBRATE` | normal | 硬件 | 本地通知触感 |
| `android.permission.RECEIVE_BOOT_COMPLETED` | normal | 系统 | 开机重启服务（推送/归因） |
| `android.permission.ACCESS_ADSERVICES_AD_ID` | normal | 广告 | Privacy Sandbox 广告 ID |
| `android.permission.ACCESS_ADSERVICES_ATTRIBUTION` | normal | 广告 | Privacy Sandbox 归因 API |
| `android.permission.ACCESS_ADSERVICES_TOPICS` | normal | 广告 | Privacy Sandbox 主题 API |
| `android.permission.USE_BIOMETRIC` | normal | 硬件 | 生物识别 |
| `android.permission.USE_FINGERPRINT` | normal | 硬件 | 指纹（兼容旧版） |
| `com.android.vending.CHECK_LICENSE` | normal | 计费 | Play 许可校验（Pairip 亦做 license check） |
| `android.permission.ACCESS_WIFI_STATE` | normal | 网络 | Wi-Fi 状态/SSID |
| `com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE` | normal |  |  |
| `com.google.android.c2dm.permission.RECEIVE` | normal | 推送 | Firebase Cloud Messaging |
| `android.permission.FOREGROUND_SERVICE` | normal | 系统 | 前台服务 |
| `com.amazon.privacypass.ATTEST` | normal | 隐私 | Amazon Privacy Pass 证明（第三方归因） |
| `com.studioadept.launchpad.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` | normal | 自定义 | AGP 8 自动生成：非导出动态广播接收器保护 |

### 2.2 自定义权限（permission-decl）

| 权限名 | protectionLevel | 说明 |
|---|---|---|
| `com.studioadept.launchpad.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` | 0x00000002 | AGP 自动注入签名级权限，用于保护非导出 receiver |

> 权限面小结：无 `CAMERA`/`RECORD_AUDIO`/`READ_CONTACTS`/`ACCESS_FINE_LOCATION` 等高敏权限；`USE_BIOMETRIC` 来自 AndroidX Biometric（Google 登录流程可能调用）。`ACCESS_ADSERVICES_*` + `ATTEST` + `AD_ID` 构成 2024+ 的广告隐私合规三件套（Privacy Sandbox + Privacy Pass）。

## 3. uses-feature / uses-library / queries

### 3.1 uses-feature

| feature | required | 说明 |
|---|---|---|
| `android.hardware.sensor.light` | false | 光线传感器（部分广告 SDK 用于场景/亮度优化） |
| `android.hardware.sensor.compass` | false | 指南针 |
| `android.hardware.sensor.gyroscope` | false | 陀螺仪 |
| `android.hardware.sensor.barometer` | false | 气压计 |
| `android.hardware.sensor.proximity` | false | 距离感应 |

> 全部 `required=false`：五项传感器均为**软依赖**，缺 Sensor 的机型仍可安装运行。

### 3.2 uses-library

| library | required | 说明 |
|---|---|---|
| `com.amazon.privacypass` | false | Amazon Privacy Pass（广告归因证明） |
| `android.ext.adservices` | false | 系统级 AdServices API（Privacy Sandbox） |
| `androidx.window.extensions` | false | 可折叠屏窗口扩展 |
| `androidx.window.sidecar` | false | 窗口侧边栏/折叠屏支持 |

### 3.3 queries（包可见性）

| intent | data / scheme | 用途 |
|---|---|---|
| `android.intent.action.VIEW` | `https` + BROWSABLE | 浏览器跳转（自定义标签页） |
| `android.intent.action.VIEW` | `android.intent.category.BROWSABLE` / `DEFAULT` | Custom Tabs |
| `android.support.customtabs.action.CustomTabsService` | — | Chrome Custom Tabs |
| `android.intent.action.INSERT` | `vnd.android.cursor.dir/event` | 日历写入（事件归因/深度链接） |
| `android.intent.action.VIEW` | `sms` | 短信 |
| `android.intent.action.DIAL` | `tel` | 拨号 |
| `android.intent.action.VIEW` | `com.android.vending` | Google Play 商品页跳转 |

## 4. 组件完整清单

共 193 个组件条目：activity 131、permission-decl 1、provider 21、receiver 18、service 18、uses-library 4。

### 4.1 按归属统计

| 归属 | 合计 | Activity | Service | Receiver | Provider | 其它 |
|---|---|---|---|---|---|---|
| AppLovin MAX | 23 | 20 | 2 | 0 | 1 | 0 |
| AndroidX | 20 | 2 | 5 | 9 | 2 | 2 |
| Pangle / CSJ（穿山甲） | 18 | 18 | 0 | 0 | 0 | 0 |
| Bigo Ads | 11 | 10 | 0 | 0 | 1 | 0 |
| 第三方（未归类） | 9 | 3 | 0 | 3 | 3 | 0 |
| Smaato | 7 | 7 | 0 | 0 | 0 | 0 |
| PubNative | 7 | 7 | 0 | 0 | 0 | 0 |
| Google Play 服务 | 6 | 2 | 3 | 1 | 0 | 0 |
| BidMachine | 6 | 5 | 0 | 0 | 1 | 0 |
| ironSource UnityAds | 6 | 4 | 0 | 0 | 2 | 0 |
| Mintegral / Mbridge | 6 | 4 | 0 | 1 | 1 | 0 |
| Google Ads / AdMob | 5 | 3 | 1 | 0 | 1 | 0 |
| MobileFuse | 5 | 4 | 0 | 0 | 1 | 0 |
| Fyber | 5 | 5 | 0 | 0 | 0 | 0 |
| HyprMX | 4 | 4 | 0 | 0 | 0 | 0 |
| Moloco | 4 | 4 | 0 | 0 | 0 | 0 |
| Chartboost | 4 | 3 | 1 | 0 | 0 | 0 |
| Yandex Ads | 4 | 2 | 0 | 0 | 2 | 0 |
| Firebase | 4 | 0 | 2 | 1 | 1 | 0 |
| Amazon Ads / APS | 4 | 3 | 0 | 0 | 0 | 1 |
| Ogury | 4 | 3 | 0 | 1 | 0 | 0 |
| PubMatic | 3 | 3 | 0 | 0 | 0 | 0 |
| AOSP / framework | 3 | 2 | 0 | 0 | 0 | 1 |
| InMobi | 3 | 2 | 0 | 0 | 1 | 0 |
| Google | 3 | 0 | 2 | 1 | 0 | 0 |
| Adjust | 2 | 0 | 0 | 1 | 1 | 0 |
| Play 核心库 | 2 | 2 | 0 | 0 | 0 | 0 |
| 5corp | 2 | 2 | 0 | 0 | 0 | 0 |
| 其他 | 2 | 0 | 1 | 0 | 1 | 0 |
| Maio | 2 | 2 | 0 | 0 | 0 | 0 |
| Vungle | 2 | 1 | 0 | 0 | 1 | 0 |
| Meta Audience Network | 2 | 1 | 0 | 0 | 1 | 0 |
| 自有（StudioAdept） | 1 | 0 | 0 | 0 | 0 | 1 |
| 自有（StudioAdept 游戏逻辑） | 1 | 1 | 0 | 0 | 0 | 0 |
| Capacitor 社区插件 | 1 | 0 | 1 | 0 | 0 | 0 |
| Unity Ads / LevelPlay | 1 | 1 | 0 | 0 | 0 | 0 |
| Pairip DRM | 1 | 1 | 0 | 0 | 0 | 0 |

### 4.2 Activity（131）

| # | 组件名 | 关键属性 |
|---|---|---|
| 1 | `com.studioadept.tycoon.MainActivity` | exported=true；launchMode=2 |
| 2 | `com.hyprmx.android.sdk.activity.HyprMXOfferViewerActivity` | launchMode=1 |
| 3 | `com.hyprmx.android.sdk.activity.HyprMXRequiredInformationActivity` | — |
| 4 | `com.hyprmx.android.sdk.activity.HyprMXNoOffersActivity` | — |
| 5 | `com.hyprmx.android.sdk.overlay.HyprMXBrowserActivity` | — |
| 6 | `com.google.android.gms.ads.AdActivity` | exported=false |
| 7 | `com.google.android.gms.ads.OutOfContextTestingActivity` | exported=false |
| 8 | `com.google.android.gms.ads.NotificationHandlerActivity` | exported=false；launchMode=2 |
| 9 | `com.google.android.play.core.hsdp.service.HsdpShimActivity` | exported=false；launchMode=1 |
| 10 | `com.moloco.sdk.xenoss.sdkdevkit.android.adrenderer.internal.templates.renderer.fullscreen.FullscreenWebviewActivity` | exported=false |
| 11 | `com.moloco.sdk.xenoss.sdkdevkit.android.adrenderer.internal.vast.VastActivity` | exported=false |
| 12 | `com.moloco.sdk.xenoss.sdkdevkit.android.adrenderer.internal.staticrenderer.StaticAdActivity` | exported=false |
| 13 | `com.moloco.sdk.xenoss.sdkdevkit.android.adrenderer.internal.mraid.MraidActivity` | exported=false |
| 14 | `androidx.credentials.playservices.controllers.identityauth.HiddenActivity` | exported=false；enabled=true |
| 15 | `androidx.credentials.playservices.controllers.identitycredentials.IdentityCredentialApiHiddenActivity` | exported=false；enabled=true |
| 16 | `com.ysocorp.ysonetwork.webview.YNWebViewActivity` | — |
| 17 | `com.chartboost.sdk.view.CBImpressionActivity` | exported=false |
| 18 | `com.chartboost.sdk.internal.clickthrough.EmbeddedBrowserActivity` | exported=false |
| 19 | `com.chartboost.sdk.view.FullscreenAdActivity` | exported=false |
| 20 | `com.five_corp.ad.AdActivity` | exported=false |
| 21 | `com.five_corp.ad.AdReportDialogActivity` | exported=false；launchMode=1 |
| 22 | `com.yandex.mobile.ads.common.AdActivity` | — |
| 23 | `com.yandex.mobile.ads.features.debugpanel.ui.IntegrationInspectorActivity` | exported=false |
| 24 | `com.pubmatic.sdk.webrendering.mraid.POBVideoPlayerActivity` | exported=false |
| 25 | `com.pubmatic.sdk.webrendering.ui.POBFullScreenActivity` | exported=false |
| 26 | `com.pubmatic.sdk.common.browser.POBInternalBrowserActivity` | exported=false |
| 27 | `com.my.target.common.MyTargetActivity` | — |
| 28 | `com.android.billingclient.api.ProxyBillingActivity` | exported=false |
| 29 | `com.android.billingclient.api.ProxyBillingActivityV2` | exported=false |
| 30 | `com.applovin.adview.AppLovinFullscreenActivity` | exported=false；launchMode=1 |
| 31 | `com.applovin.adview.AppLovinFullscreenImmersiveActivity` | exported=false；launchMode=1 |
| 32 | `com.applovin.sdk.AppLovinWebViewActivity` | — |
| 33 | `com.applovin.mediation.MaxDebuggerActivity` | — |
| 34 | `com.applovin.mediation.MaxDebuggerDetailActivity` | — |
| 35 | `com.applovin.mediation.MaxDebuggerMultiAdActivity` | — |
| 36 | `com.applovin.mediation.MaxDebuggerAdUnitsListActivity` | — |
| 37 | `com.applovin.mediation.MaxDebuggerAdUnitWaterfallsListActivity` | — |
| 38 | `com.applovin.mediation.MaxDebuggerAdUnitDetailActivity` | — |
| 39 | `com.applovin.mediation.MaxDebuggerCmpNetworksListActivity` | — |
| 40 | `com.applovin.mediation.MaxDebuggerTcfConsentStatusesListActivity` | — |
| 41 | `com.applovin.mediation.MaxDebuggerTcfInfoListActivity` | — |
| 42 | `com.applovin.mediation.MaxDebuggerTcfStringActivity` | — |
| 43 | `com.applovin.mediation.MaxDebuggerTestLiveNetworkActivity` | — |
| 44 | `com.applovin.mediation.MaxDebuggerTestModeNetworkActivity` | — |
| 45 | `com.applovin.mediation.MaxDebuggerUnifiedFlowActivity` | — |
| 46 | `com.applovin.mediation.MaxDebuggerWaterfallSegmentsActivity` | — |
| 47 | `com.applovin.mediation.MaxDebuggerAxonEventsListActivity` | — |
| 48 | `com.applovin.creative.MaxCreativeDebuggerActivity` | — |
| 49 | `com.applovin.creative.MaxCreativeDebuggerDisplayedAdActivity` | — |
| 50 | `com.inmobi.ads.rendering.InMobiAdActivity` | — |
| 51 | `com.inmobi.ads.rendering.InMobiInAppBrowserActivity` | — |
| 52 | `com.mobilefuse.sdk.MobileFuseFullscreenActivity` | — |
| 53 | `com.mobilefuse.sdk.MobileFuseFullscreenTransparentActivity` | — |
| 54 | `com.mobilefuse.sdk.experimental.NativeInterstitialActivity` | — |
| 55 | `com.google.android.gms.auth.api.signin.internal.SignInHubActivity` | exported=false |
| 56 | `com.unity3d.ads.adplayer.FullScreenWebViewDisplay` | exported=false |
| 57 | `com.google.android.gms.common.api.GoogleApiActivity` | exported=false |
| 58 | `com.amazon.device.ads.DTBInterstitialActivity` | exported=true |
| 59 | `com.amazon.device.ads.DTBAdActivity` | — |
| 60 | `com.amazon.aps.ads.activity.ApsInterstitialActivity` | exported=true |
| 61 | `com.bytedance.sdk.openadsdk.activity.single.TTCeilingLandingPageActivity` | launchMode=0 |
| 62 | `com.bytedance.sdk.openadsdk.activity.single.IABLandingPageActivity` | launchMode=0 |
| 63 | `com.bytedance.sdk.openadsdk.activity.single.TTLandingPageActivity` | launchMode=0 |
| 64 | `com.bytedance.sdk.openadsdk.activity.single.TTPlayableLandingPageActivity` | launchMode=0 |
| 65 | `com.bytedance.sdk.openadsdk.activity.single.TTVideoLandingPageLink2Activity` | launchMode=0 |
| 66 | `com.bytedance.sdk.openadsdk.activity.single.TTHistoryLandingPageActivity` | launchMode=0 |
| 67 | `com.bytedance.sdk.openadsdk.activity.single.TTHistoryActivity` | launchMode=0 |
| 68 | `com.bytedance.sdk.openadsdk.activity.single.TTDelegateActivity` | launchMode=0 |
| 69 | `com.bytedance.sdk.openadsdk.activity.single.TTWebsiteActivity` | launchMode=0 |
| 70 | `com.bytedance.sdk.openadsdk.activity.single.TTAppOpenAdActivity` | launchMode=0 |
| 71 | `com.bytedance.sdk.openadsdk.activity.single.TTAppOpenAdTransActivity` | launchMode=0 |
| 72 | `com.bytedance.sdk.openadsdk.activity.single.TTRewardVideoActivity` | launchMode=0 |
| 73 | `com.bytedance.sdk.openadsdk.activity.TTRewardWebActivity` | launchMode=0 |
| 74 | `com.bytedance.sdk.openadsdk.activity.TTFullWebActivity` | launchMode=0 |
| 75 | `com.bytedance.sdk.openadsdk.activity.single.TTRewardExpressVideoActivity` | launchMode=0 |
| 76 | `com.bytedance.sdk.openadsdk.activity.single.TTFullScreenVideoActivity` | launchMode=0 |
| 77 | `com.bytedance.sdk.openadsdk.activity.single.TTFullScreenExpressVideoActivity` | launchMode=0 |
| 78 | `com.bytedance.sdk.openadsdk.activity.single.TTAdActivity` | launchMode=0 |
| 79 | `io.bidmachine.nativead.view.VideoPlayerActivity` | — |
| 80 | `io.bidmachine.rendering.ad.fullscreen.FullScreenActivity` | — |
| 81 | `io.bidmachine.rendering.ad.view.ExpandActivity` | — |
| 82 | `io.bidmachine.iab.mraid.MraidActivity` | — |
| 83 | `io.bidmachine.iab.vast.activity.VastActivity` | — |
| 84 | `jp.maio.sdk.android.v2.AdActivity` | — |
| 85 | `jp.maio.sdk.android.v2.PlayableActivity` | — |
| 86 | `com.vungle.ads.internal.ui.VungleActivity` | launchMode=1 |
| 87 | `com.facebook.ads.AudienceNetworkActivity` | exported=false |
| 88 | `com.mobilefuse.sdk.ad.rendering.splashad.MobileFuseSplashAdActivity` | — |
| 89 | `com.smaato.sdk.ng.consent.UserConsentActivity` | — |
| 90 | `com.smaato.sdk.ng.interstitial.activity.MraidInterstitialActivity` | — |
| 91 | `com.smaato.sdk.ng.interstitial.activity.VastInterstitialActivity` | — |
| 92 | `com.smaato.sdk.ng.rewarded.activity.MraidRewardedActivity` | — |
| 93 | `com.smaato.sdk.ng.rewarded.activity.VastRewardedActivity` | — |
| 94 | `com.smaato.sdk.ng.contentinfo.AdFeedbackActivity` | exported=false |
| 95 | `com.smaato.sdk.ng.utils.browser.BrowserActivity` | exported=false |
| 96 | `com.fyber.inneractive.sdk.activities.InneractiveInternalBrowserActivity` | — |
| 97 | `com.fyber.inneractive.sdk.activities.InneractiveFullscreenAdActivity` | — |
| 98 | `com.fyber.inneractive.sdk.activities.InneractiveRichMediaVideoPlayerActivityCore` | — |
| 99 | `com.fyber.inneractive.sdk.activities.InternalStoreWebpageActivity` | — |
| 100 | `com.fyber.inneractive.sdk.activities.FyberReportAdActivity` | — |
| 101 | `com.ironsource.sdk.controller.ControllerActivity` | — |
| 102 | `com.ironsource.sdk.controller.InterstitialActivity` | — |
| 103 | `com.ironsource.sdk.controller.OpenUrlActivity` | — |
| 104 | `com.unity3d.ironsourceads.internal.services.InlineStoreActivity` | — |
| 105 | `com.ironsource.mediationsdk.testSuite.TestSuiteActivity` | exported=false |
| 106 | `com.google.android.play.core.common.PlayCoreDialogWrapperActivity` | exported=false |
| 107 | `sg.bigo.ads.ad.splash.AdSplashActivity` | — |
| 108 | `sg.bigo.ads.ad.splash.LandscapeAdSplashActivity` | — |
| 109 | `sg.bigo.ads.controller.form.AdFormActivity` | — |
| 110 | `sg.bigo.ads.api.AdActivity` | — |
| 111 | `sg.bigo.ads.api.PopupAdActivity` | — |
| 112 | `sg.bigo.ads.api.LandingStyleableActivity` | — |
| 113 | `sg.bigo.ads.api.LandscapeAdActivity` | — |
| 114 | `sg.bigo.ads.api.CompanionAdActivity` | — |
| 115 | `sg.bigo.ads.api.LandscapeCompanionAdActivity` | — |
| 116 | `sg.bigo.ads.core.mraid.MraidVideoActivity` | — |
| 117 | `com.mbridge.msdk.config.activity.MBRewardVideoActivity` | exported=false |
| 118 | `com.mbridge.msdk.activity.MBCommonActivity` | exported=false |
| 119 | `com.mbridge.msdk.out.LoadingActivity` | — |
| 120 | `com.mbridge.msdk.reward.player.MBRewardVideoActivity` | — |
| 121 | `net.pubnative.lite.sdk.consent.UserConsentActivity` | — |
| 122 | `net.pubnative.lite.sdk.interstitial.activity.MraidInterstitialActivity` | — |
| 123 | `net.pubnative.lite.sdk.interstitial.activity.VastInterstitialActivity` | — |
| 124 | `net.pubnative.lite.sdk.rewarded.activity.MraidRewardedActivity` | — |
| 125 | `net.pubnative.lite.sdk.rewarded.activity.VastRewardedActivity` | — |
| 126 | `net.pubnative.lite.sdk.contentinfo.AdFeedbackActivity` | exported=false |
| 127 | `net.pubnative.lite.sdk.utils.browser.BrowserActivity` | exported=false |
| 128 | `com.ogury.ad.interstitial.ui.InterstitialActivity` | exported=false |
| 129 | `com.ogury.ad.interstitial.ui.InterstitialAndroid8TransparentActivity` | exported=false |
| 130 | `com.ogury.ad.interstitial.ui.InterstitialAndroid8RotableActivity` | exported=false |
| 131 | `com.pairip.licensecheck.LicenseActivity` | exported=false |

### 4.3 Service（18）

| # | 组件名 | 关键属性 |
|---|---|---|
| 1 | `io.capawesome.capacitorjs.plugins.firebase.messaging.MessagingService` | exported=false |
| 2 | `com.google.android.gms.ads.AdService` | exported=false；enabled=true |
| 3 | `androidx.credentials.playservices.CredentialProviderMetadataHolder` | exported=false；enabled=true |
| 4 | `com.chartboost.sdk.internal.video.repository.exoplayer.VideoRepositoryDownloadService` | exported=false |
| 5 | `com.google.firebase.components.ComponentDiscoveryService` | exported=false；directBootAware=true |
| 6 | `io.appmetrica.analytics.internal.AppMetricaService` | exported=false；enabled=true |
| 7 | `com.applovin.impl.adview.activity.FullscreenAdService` | exported=false |
| 8 | `com.applovin.impl.adview.activity.AppRestartDuringAdDetectionService` | exported=false |
| 9 | `com.google.android.gms.measurement.AppMeasurementService` | exported=false；enabled=true |
| 10 | `com.google.android.gms.measurement.AppMeasurementJobService` | exported=false；enabled=true；permission=android.permission.BIND_JOB_SERVICE |
| 11 | `com.google.android.gms.auth.api.signin.RevocationBoundService` | exported=true；permission=com.google.android.gms.auth.api.signin.permission.REVOCATION_NOTIFICATION |
| 12 | `com.google.firebase.messaging.FirebaseMessagingService` | exported=false；directBootAware=true |
| 13 | `androidx.work.impl.background.systemalarm.SystemAlarmService` | exported=false；enabled=@0x7F050003；directBootAware=false |
| 14 | `androidx.work.impl.background.systemjob.SystemJobService` | exported=true；enabled=@0x7F050005；directBootAware=false；permission=android.permission.BIND_JOB_SERVICE |
| 15 | `androidx.work.impl.foreground.SystemForegroundService` | exported=false；enabled=@0x7F050004；directBootAware=false |
| 16 | `com.google.android.datatransport.runtime.backends.TransportBackendDiscovery` | exported=false |
| 17 | `com.google.android.datatransport.runtime.scheduling.jobscheduling.JobInfoSchedulerService` | exported=false；permission=android.permission.BIND_JOB_SERVICE |
| 18 | `androidx.room.MultiInstanceInvalidationService` | exported=false；directBootAware=true |

### 4.4 BroadcastReceiver（18）

| # | 组件名 | 关键属性 |
|---|---|---|
| 1 | `com.capacitorjs.plugins.localnotifications.TimedNotificationPublisher` | — |
| 2 | `com.capacitorjs.plugins.localnotifications.NotificationDismissReceiver` | — |
| 3 | `com.capacitorjs.plugins.localnotifications.LocalNotificationRestoreReceiver` | exported=false；directBootAware=true |
| 4 | `com.adjust.sdk.AdjustReferrerReceiver` | exported=true；permission=android.permission.INSTALL_PACKAGES |
| 5 | `com.google.android.gms.measurement.AppMeasurementReceiver` | exported=false；enabled=true |
| 6 | `com.google.firebase.iid.FirebaseInstanceIdReceiver` | exported=true；permission=com.google.android.c2dm.permission.SEND |
| 7 | `androidx.work.impl.utils.ForceStopRunnable$BroadcastReceiver` | exported=false；enabled=true；directBootAware=false |
| 8 | `androidx.work.impl.background.systemalarm.ConstraintProxy$BatteryChargingProxy` | exported=false；enabled=false；directBootAware=false |
| 9 | `androidx.work.impl.background.systemalarm.ConstraintProxy$BatteryNotLowProxy` | exported=false；enabled=false；directBootAware=false |
| 10 | `androidx.work.impl.background.systemalarm.ConstraintProxy$StorageNotLowProxy` | exported=false；enabled=false；directBootAware=false |
| 11 | `androidx.work.impl.background.systemalarm.ConstraintProxy$NetworkStateProxy` | exported=false；enabled=false；directBootAware=false |
| 12 | `androidx.work.impl.background.systemalarm.RescheduleReceiver` | exported=false；enabled=false；directBootAware=false |
| 13 | `androidx.work.impl.background.systemalarm.ConstraintProxyUpdateReceiver` | exported=false；enabled=@0x7F050003；directBootAware=false |
| 14 | `androidx.work.impl.diagnostics.DiagnosticsReceiver` | exported=true；enabled=true；directBootAware=false；permission=android.permission.DUMP |
| 15 | `androidx.profileinstaller.ProfileInstallReceiver` | exported=true；enabled=true；directBootAware=false；permission=android.permission.DUMP |
| 16 | `com.google.android.datatransport.runtime.scheduling.jobscheduling.AlarmManagerSchedulerBroadcastReceiver` | exported=false |
| 17 | `com.mbridge.msdk.foundation.same.broadcast.NetWorkChangeReceiver` | exported=true |
| 18 | `com.ogury.core.internal.LogEnablerReceiver` | exported=true；enabled=true |

### 4.5 ContentProvider（21）

| # | 组件名 | 关键属性 |
|---|---|---|
| 1 | `androidx.core.content.FileProvider` | exported=false；authorities=com.studioadept.launchpad.fileprovider；grantUriPermissions=true |
| 2 | `com.capacitorjs.plugins.localnotifications.LocalNotificationsAssetProvider` | exported=false；authorities=com.studioadept.launchpad.localnotifications.fileprovider；grantUriPermissions=true |
| 3 | `com.google.android.gms.ads.MobileAdsInitProvider` | exported=false；authorities=com.studioadept.launchpad.mobileadsinitprovider |
| 4 | `com.yandex.mobile.ads.core.initializer.YandexAdsInitializeProvider` | exported=false；authorities=com.studioadept.launchpad.YandexAdsInitializeProvider |
| 5 | `com.yandex.mobile.ads.features.debugpanel.data.local.DebugPanelFileProvider` | exported=false；authorities=com.studioadept.launchpad.monetization.ads.inspector.fileprovider；grantUriPermissions=true |
| 6 | `com.my.target.common.MyTargetContentProvider` | exported=false；enabled=true；authorities=com.studioadept.launchpad.mytargetcontentprovider |
| 7 | `io.appmetrica.analytics.internal.PreloadInfoContentProvider` | exported=true；enabled=true；authorities=com.studioadept.launchpad.appmetrica.preloadinfo.retail |
| 8 | `com.applovin.sdk.AppLovinInitProvider` | exported=false；authorities=com.studioadept.launchpad.applovininitprovider |
| 9 | `com.inmobi.sdk.InMobiInitProvider` | exported=false；authorities=com.studioadept.launchpad.inmobi.sdk.initprovider |
| 10 | `com.mobilefuse.sdk.MobileFuseSdkInitProvider` | exported=false；authorities=com.studioadept.launchpad.mobilefusesdkinitprovider |
| 11 | `androidx.startup.InitializationProvider` | exported=false；authorities=com.studioadept.launchpad.androidx-startup |
| 12 | `com.squareup.picasso.PicassoProvider` | exported=false；authorities=com.studioadept.launchpad.com.squareup.picasso |
| 13 | `io.bidmachine.BidMachineInitProvider` | exported=false；authorities=com.studioadept.launchpad.bidmachineinitprovider |
| 14 | `com.adjust.sdk.SystemLifecycleContentProvider` | exported=false；authorities=com.studioadept.launchpad.adjust-lifecycle-provider |
| 15 | `com.google.firebase.provider.FirebaseInitProvider` | exported=false；authorities=com.studioadept.launchpad.firebaseinitprovider；directBootAware=true |
| 16 | `com.vungle.ads.VungleProvider` | exported=false；authorities=com.studioadept.launchpad.vungle-provider |
| 17 | `com.facebook.ads.AudienceNetworkContentProvider` | exported=false；authorities=com.studioadept.launchpad.AudienceNetworkContentProvider |
| 18 | `com.ironsource.lifecycle.IronsourceLifecycleProvider` | exported=false；authorities=com.studioadept.launchpad.IronsourceLifecycleProvider |
| 19 | `com.ironsource.lifecycle.LevelPlayActivityLifecycleProvider` | exported=false；authorities=com.studioadept.launchpad.LevelPlayActivityLifecycleProvider |
| 20 | `sg.bigo.ads.controller.provider.BigoAdsProvider` | exported=false；authorities=com.studioadept.launchpad.BigoAdsProvider |
| 21 | `com.mbridge.msdk.config.component.status.MBComponentLifecycleProvider` | exported=false；authorities=com.studioadept.launchpad.mbcomponentlifcycleprovider |

### 4.6 permission-decl（1）

| # | 组件名 | 关键属性 |
|---|---|---|
| 1 | `com.studioadept.launchpad.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` | — |

### 4.10 uses-library（4）

| # | 组件名 | 关键属性 |
|---|---|---|
| 1 | `com.amazon.privacypass` | — |
| 2 | `android.ext.adservices` | — |
| 3 | `androidx.window.extensions` | — |
| 4 | `androidx.window.sidecar` | — |

### 4.12 exported=true 的组件（对外暴露面）

| 组件 | 类型 | 保护权限 | intent-filter | 备注 |
|---|---|---|---|---|
| `com.studioadept.tycoon.MainActivity` | activity | — | `android.intent.action.MAIN` | 唯一 LAUNCHER 入口（`com.studioadept.tycoon` 包名来自旧项目 `tycoon`） |
| `com.adjust.sdk.AdjustReferrerReceiver` | receiver | android.permission.INSTALL_PACKAGES | `com.android.vending.INSTALL_REFERRER` | **安装来源归因**：监听 `com.android.vending.INSTALL_REFERRER`，由 `INSTALL_PACKAGES` 系统权限保护，第三方应用不可调用 |
| `io.appmetrica.analytics.internal.PreloadInfoContentProvider` | provider | — | 无 | AppMetrica 预加载信息 Provider，`exported=true` 且无权限保护（authorities 限定本包名域） |
| `com.google.android.gms.auth.api.signin.RevocationBoundService` | service | com.google.android.gms.auth.api.signin.permission.REVOCATION_NOTIFICATION | 无 | Google 登录撤销服务，`REVOOCATION_NOTIFICATION` 保护 |
| `com.google.firebase.iid.FirebaseInstanceIdReceiver` | receiver | com.google.android.c2dm.permission.SEND | `com.google.android.c2dm.intent.RECEIVE` | FCM 实例 ID，`c2dm.permission.SEND` 保护 |
| `com.amazon.device.ads.DTBInterstitialActivity` | activity | — | 无 | Amazon Ads 插屏 Activity，exported 但无 intent-filter（需显式指定组件名启动） |
| `com.amazon.aps.ads.activity.ApsInterstitialActivity` | activity | — | 无 | Amazon APS 插屏 Activity，同上 |
| `androidx.work.impl.background.systemjob.SystemJobService` | service | android.permission.BIND_JOB_SERVICE | 无 | WorkManager 系统 JobService，`BIND_JOB_SERVICE` 保护 |
| `androidx.work.impl.diagnostics.DiagnosticsReceiver` | receiver | android.permission.DUMP | `androidx.work.diagnostics.REQUEST_DIAGNOSTICS` | WorkManager 诊断，`DUMP` 权限保护 |
| `androidx.profileinstaller.ProfileInstallReceiver` | receiver | android.permission.DUMP | `androidx.profileinstaller.action.INSTALL_PROFILE` | Profile Installer，`DUMP` 权限保护 |
| `com.mbridge.msdk.foundation.same.broadcast.NetWorkChangeReceiver` | receiver | — | `android.net.conn.CONNECTIVITY_CHANGE` | 网络状态广播（CONNECTIVITY_CHANGE），无权限但 action 为系统广播 |
| `com.ogury.core.internal.LogEnablerReceiver` | receiver | — | `com.ogury.sdk.intent.ENABLE_LOGS` | Ogury 调试开关广播，action 为自定义（`com.ogury.sdk.intent.ENABLE_LOGS`），可被同包或显式指定包触发 |

> **安全面观察**：① `com.adjust.sdk.AdjustReferrerReceiver` 以 `exported=true` + `permission=android.permission.INSTALL_PACKAGES` 暴露，属系统级权限保护，第三方应用无法调用；② 自建 Provider 全部 `exported=false`（`FileProvider`、`PicassoProvider` 等），`grantUriPermissions=true` 走临时授权；③ 主入口 `com.studioadept.tycoon.MainActivity` `exported=true`（LAUNCHER 唯一入口，意图里只有 MAIN/LAUNCHER，无深层 scheme）；④ 三处 SDK 组件 `exported=true` 且无权限（AppMetrica `PreloadInfoContentProvider`、Mbridge `NetWorkChangeReceiver`、Ogury `LogEnablerReceiver`），前两者分别受 authorities 命名空间与系统广播 action 约束，后者是可被显式唤起的调试开关；⑤ 无 `android:debuggable="true"`（release 构建）。

### 4.13 meta-data（54 条，SDK 初始化与凭证入口）

| name | value / resource | 说明 |
|---|---|---|
| `com.facebook.sdk.ApplicationId` | `@0x7F130118` | Meta SDK 应用 ID（资源 `facebook_app_id`） |
| `com.facebook.sdk.ClientToken` | `@0x7F130119` | Meta SDK Client Token |
| `com.google.android.gms.ads.APPLICATION_ID` | `@0x7F13001D` | AdMob 应用 ID（资源 `admob_app_id`） |
| `com.google.android.gms.ads.flag.OPTIMIZE_INITIALIZATION` | `true` | 开启 GMA 初始化优化 |
| `com.google.android.gms.ads.flag.OPTIMIZE_AD_LOADING` | `true` | 开启 GMA 广告加载优化 |
| `firebase_analytics_collection_enabled` | `false` | **Analytics 默认关闭**（由 JS 侧按需开启） |
| `google_analytics_automatic_screen_reporting_enabled` | `false` | **自动屏幕上报关闭** |
| `google_analytics_default_allow_analytics_storage` | `false` | **默认禁止分析存储** |
| `google_analytics_default_allow_ad_storage` | `false` | **默认禁止广告存储** |
| `google_analytics_default_allow_ad_user_data` | `false` | **默认禁止广告用户数据** |
| `google_analytics_default_allow_ad_personalization_signals` | `false` | **默认禁止广告个性化信号** |
| `firebase_messaging_auto_init_enabled` | `false` | FCM 自动初始化关闭（需 JS 调 init） |
| `com.google.firebase.messaging.default_notification_channel_id` | `oc_clan` | 默认通知渠道 `oc_clan`（游戏内公告渠道） |
| `com.google.firebase.messaging.default_notification_icon` | `@0x7F08023D` | 通知小图标资源 |
| `com.google.firebase.messaging.default_notification_color` | `@0x7F0603D2` | 通知颜色资源 |
| `android.support.FILE_PROVIDER_PATHS` | `@0x7F160003` | FileProvider 路径配置（3 处） |
| `android.support.FILE_PROVIDER_PATHS` | `@0x7F160006` | FileProvider 路径配置（3 处） |
| `androidx.credentials.CREDENTIAL_PROVIDER_KEY` | `androidx.credentials.playservices.CredentialProviderPlayServicesImpl` | Credential Manager 实现选择 |
| `android.support.FILE_PROVIDER_PATHS` | `@0x7F160002` | FileProvider 路径配置（3 处） |
| `com.google.android.play.billingclient.version` | `9.1.0` | Play Billing 版本 |
| `com.google.firebase.components:com.google.firebase.remoteconfig.FirebaseRemoteConfigKtxRegistrar` | `com.google.firebase.components.ComponentRegistrar` |  |
| `com.google.firebase.components:com.google.firebase.remoteconfig.RemoteConfigRegistrar` | `com.google.firebase.components.ComponentRegistrar` |  |
| `com.google.firebase.components:com.google.firebase.analytics.connector.internal.AnalyticsConnectorRegistrar` | `com.google.firebase.components.ComponentRegistrar` |  |
| `com.google.firebase.components:com.google.firebase.appcheck.playintegrity.FirebaseAppCheckPlayIntegrityRegistrar` | `com.google.firebase.components.ComponentRegistrar` |  |
| `com.google.firebase.components:com.google.firebase.appcheck.debug.FirebaseAppCheckDebugRegistrar` | `com.google.firebase.components.ComponentRegistrar` |  |
| `com.google.firebase.components:com.google.firebase.messaging.FirebaseMessagingKtxRegistrar` | `com.google.firebase.components.ComponentRegistrar` |  |
| `com.google.firebase.components:com.google.firebase.messaging.FirebaseMessagingRegistrar` | `com.google.firebase.components.ComponentRegistrar` |  |
| `com.google.firebase.components:com.google.firebase.appcheck.FirebaseAppCheckKtxRegistrar` | `com.google.firebase.components.ComponentRegistrar` |  |
| `com.google.firebase.components:com.google.firebase.appcheck.FirebaseAppCheckRegistrar` | `com.google.firebase.components.ComponentRegistrar` |  |
| `com.google.firebase.components:com.google.firebase.crashlytics.FirebaseCrashlyticsKtxRegistrar` | `com.google.firebase.components.ComponentRegistrar` |  |
| `com.google.firebase.components:com.google.firebase.crashlytics.CrashlyticsRegistrar` | `com.google.firebase.components.ComponentRegistrar` |  |
| `com.google.firebase.components:com.google.firebase.sessions.FirebaseSessionsRegistrar` | `com.google.firebase.components.ComponentRegistrar` |  |
| `com.google.firebase.components:com.google.firebase.installations.FirebaseInstallationsKtxRegistrar` | `com.google.firebase.components.ComponentRegistrar` |  |
| `com.google.firebase.components:com.google.firebase.installations.FirebaseInstallationsRegistrar` | `com.google.firebase.components.ComponentRegistrar` |  |
| `com.google.firebase.components:com.google.firebase.ktx.FirebaseCommonLegacyRegistrar` | `com.google.firebase.components.ComponentRegistrar` |  |
| `com.google.firebase.components:com.google.firebase.FirebaseCommonKtxRegistrar` | `com.google.firebase.components.ComponentRegistrar` |  |
| `com.google.firebase.components:com.google.firebase.abt.component.AbtRegistrar` | `com.google.firebase.components.ComponentRegistrar` |  |
| `com.google.firebase.components:com.google.firebase.datatransport.TransportRegistrar` | `com.google.firebase.components.ComponentRegistrar` |  |
| `com.mobilefuse.sdk.disable_auto_init` | `true` | MobileFuse 关闭自动初始化（由聚合层调度） |
| `com.google.android.gms.cloudmessaging.FINISHED_AFTER_HANDLED` | `true` | FCM 后台处理标记 |
| `androidx.lifecycle.ProcessLifecycleInitializer` | `androidx.startup` | AndroidX Startup：ProcessLifecycle |
| `com.unity3d.services.core.configuration.AdsSdkInitializer` | `androidx.startup` | Unity Ads 通过 AndroidX Startup 初始化 |
| `androidx.emoji2.text.EmojiCompatInitializer` | `androidx.startup` | AndroidX Startup：EmojiCompat |
| `androidx.work.WorkManagerInitializer` | `androidx.startup` | AndroidX Startup：WorkManager |
| `androidx.profileinstaller.ProfileInstallerInitializer` | `androidx.startup` | AndroidX Startup：ProfileInstaller |
| `com.bytedance.sdk.pangle.version` | `8.1.0.5` | **Pangle SDK 版本** |
| `com.google.android.gms.version` | `@0x7F0B000D` |  |
| `backend:com.google.android.datatransport.cct.CctBackendFactory` | `cct` |  |
| `android.webkit.WebView.EnableSafeBrowsing` | `true` | WebView 开启安全浏览 |
| `com.android.vending.splits.required` | `true` | 标记为 Play 分发拆分包 |
| `com.android.stamp.source` | `https://play.google.com/store` | 来源标记：Play 商店 |
| `com.android.stamp.type` | `STAMP_TYPE_DISTRIBUTION_APK` | STAMP_TYPE_DISTRIBUTION_APK |
| `com.android.vending.splits` | `@0x7F160007` |  |
| `com.android.vending.derived.apk.id` | `3` | 派生 APK ID=3 |

> 54 条 meta-data 中 18 条是 Firebase `ComponentRegistrar` SPI 注册（RemoteConfig / AnalyticsConnector / AppCheck(PlayIntegrity+Debug) / Messaging / Crashlytics / Sessions / Installations / ABT / DataTransport），说明 **Firebase 组件化装配完整**。

### 4.14 平台凭证与广告位 ID（`resources.arsc` 解析值）

| 资源名 | 值 | 说明 |
|---|---|---|
| `admob_app_id` | `ca-app-pub-7259604542315387~2702569317` | Google AdMob 应用 ID |
| `google_app_id` | `1:475613822751:android:5d6da589432bd9b31d7a2a` | Firebase 项目 ID（Android 客户端） |
| `gcm_defaultSenderId` | `475613822751` | FCM 发送方 ID |
| `default_web_client_id` | `475613822751-0ghh9hgb0cnigha7qnj617v4anfhjjih.apps.googleusercontent.com` | Google OAuth Web 客户端 ID |
| `google_api_key` | `AIzaSyDflNj2OulBkyO4R3xCqaCT_Axilz5xdQ8` | Google API Key |
| `google_crash_reporting_api_key` | `AIzaSyDflNj2OulBkyO4R3xCqaCT_Axilz5xdQ8` | Crashlytics API Key |
| `google_storage_bucket` | `com-studioadept-launchpad.firebasestorage.app` | Firebase Storage 桶 |
| `project_id` | `com-studioadept-launchpad` | Firebase 项目 ID |
| `facebook_app_id` | `939132842468485` | Meta（Audience Network）应用 ID |
| `facebook_client_token` | `c2365b436c76590d1ff00fee73f1e44b` | Meta Client Token |
| `app_name` | `Idle Rocket Launchpad` | 应用名 |

## 5. Capacitor 宿主层（WebView 壳）

**结论**：本应用**不是 Unity/il2cpp 原生游戏**——base APK 内 `lib/` 为空，无 `libunity.so`/`libil2cpp.so`；游戏本体是 **Capacitor（Ionic）WebView 应用**，全部游戏逻辑在 `assets/public/` 的 10 MB 网页资源中。

| 项 | 值 |
|---|---|
| `capacitor.config.json` appId | `com.studioadept.launchpad` |
| `capacitor.config.json` appName | `Idle Rocket Launchpad` |
| `capacitor.config.json` webDir | `www` |
| `capacitor.config.json` backgroundColor | `#222222` |
| `capacitor.config.json` loggingBehavior | `none`（release 关闭日志） |
| `capacitor.config.json` SplashScreen | `launchAutoHide=false`, `showSpinner=false`（原生闪屏由 JS 控制隐藏） |
| `capacitor.config.json` LocalNotifications | `smallIcon=ic_stat_notify`, `iconColor=#63D3DC` |
| `capacitor.config.json` FirebaseMessaging | `presentationOptions=[]`（前台不弹通知横幅） |

**Capacitor 插件清单（`assets/capacitor.plugins.json`，9 个）**

| # | 插件 | 包名 | 作用 |
|---|---|---|---|
| 1 | `@capacitor-firebase/analytics` | `io.capawesome.capacitorjs.plugins.firebase.analytics` | Firebase Analytics 事件上报 |
| 2 | `@capacitor-firebase/app-check` | `io.capawesome.capacitorjs.plugins.firebase.appcheck` | Play Integrity App Check（防作弊/防重放） |
| 3 | `@capacitor-firebase/crashlytics` | `io.capawesome.capacitorjs.plugins.firebase.crashlytics` | 崩溃上报 |
| 4 | `@capacitor-firebase/messaging` | `io.capawesome.capacitorjs.plugins.firebase.messaging` | FCM 推送（前台/后台） |
| 5 | `@capacitor-firebase/remote-config` | `io.capawesome.capacitorjs.plugins.firebase.remoteconfig` | 远程配置（远端开关/参数） |
| 6 | `@capacitor/app` | `com.capacitorjs.plugins.app` | App 生命周期/返回键/状态栏事件 |
| 7 | `@capacitor/haptics` | `com.capacitorjs.plugins.haptics` | 触感反馈 |
| 8 | `@capacitor/local-notifications` | `com.capacitorjs.plugins.localnotifications` | 本地定时通知 |
| 9 | `@capacitor/preferences` | `com.capacitorjs.plugins.preferences` | 本地键值存储 |
| 10 | `@capacitor/splash-screen` | `com.capacitorjs.plugins.splashscreen` | 启动闪屏控制 |

> `assets/public/` 内含 `cordova.js`（52 KB）、`cordova_plugins.js`、`index.html`（110 KB）、`config/`、`screens/`、`services/`、`src/`、`vendor/`、`plugins/`、`icons/`、`audio/`、`proposals/`——`cordova.js` + `cordova_plugins.js` 表明这是 **Cordova 迁移到 Capacitor** 的应用（Capacitor 兼容层保留了 Cordova 插件桥）。

## 6. ABI 与原生库

| 项 | 值 |
|---|---|
| ABI splits | 仅 `arm64_v8a`（无 armeabi-v7a / x86 / x86_64） |
| base APK 内 .so | **0 个**（`lib/` 目录不存在） |
| `config.arm64_v8a.apk` 内 .so | 12 个，全部位于 `lib/arm64-v8a/` |

### 6.1 原生库清单（`lib/arm64-v8a/`）

| .so | 大小 | 归属 | 用途 |
|---|---|---|---|
| `libunitycoherencenative.so` | 493,112 B | AppLovin MAX（Unity Coherence） | AppLovin MAX 的 Unity 广告场景渲染支持库，**非游戏引擎** |
| `libquack.so` | 1,298,000 B | com.koushikdutta.quack | Quack 运行时（应用/JS 调试注入），导出 `QuackContext.createContext/destroyContext/waitForDebugger` |
| `libsigner.so` | 1,304,840 B | com.adjust.sdk.sig | Adjust 原生签名库（`NativeLibHelper.nSign`），用于归因参数签名 |
| `libapplovin-native-crash-reporter.so` | 843,152 B | AppLovin MAX | AppLovin 原生崩溃收集器（`NativeCrashReporter_*`） |
| `libtt_ugen_layout.so` | 440,672 B | Pangle / CSJ（穿山甲） | ByteDance UGen（Yoga）布局引擎，供 Pangle 信息流原生渲染 |
| `libnms.so` | 302,248 B | Pangle / CSJ（穿山甲） | Pangle `com.pgl.ssdk.ces.a` 相关原生模块 |
| `libapminsightb.so` | 124,352 B | APM 探针（com.apm.*，SDK 侧） | APM Crash/性能采集 B 通道 |
| `libapminsighta.so` | 102,256 B | APM 探针（com.apm.*，SDK 侧） | APM Crash/性能采集 A 通道（DEX 中直接引用 `libapminsighta.so`） |
| `libpglarmor.so` | 68,776 B | Pangle / CSJ（穿山甲） | `com.bytedance.sdk.component.pglcrypt.PglCryptUtils.bc` 加解密/加固 |
| `libbuffer_pgl.so` | 9,000 B | Pangle / CSJ（穿山甲） | Pangle 通用缓冲区工具 |
| `libfile_lock_pgl.so` | 6,312 B | Pangle / CSJ（穿山甲） | Pangle 文件锁工具 |
| `libdatastore_shared_counter.so` | 7,112 B | AndroidX DataStore | DataStore 多进程共享计数器 |

> **判定**：所有 `.so` 均为第三方广告/归因/调试 SDK 的原生库，**无一条属于游戏本体**。应用是纯 JS/Capacitor 运行时 + WebView，唯一的"游戏性"计算在 Web 侧（`assets/public/src`、`screens`、`services`）。

### 6.2 DEX 分布（8 个 dex，multidex）

| dex | 大小 |
|---|---|
| `classes.dex` | 9,547,808 B |
| `classes2.dex` | 44,248 B |
| `classes3.dex` | 8,458,324 B |
| `classes4.dex` | 9,748,712 B |
| `classes5.dex` | 9,955,448 B |
| `classes6.dex` | 8,496,036 B |
| `classes7.dex` | 7,228,224 B |
| `classes8.dex` | 4,794,900 B |

> 另注：`assets/audience_network/` 内含 2 个 dex（合计 5.3 MB）——Meta Audience Network 以**资产内动态加载 dex** 的方式下发，规避了主包体积与 Play 政策。

## 7. 第三方 SDK 名单

版本证据来源：`main/*.properties`（Google/Firebase Play 库版本凭证）、`main/META-INF/*.kotlin_module`（AAR 名带版本）、DEX 字符串、`assets/` 资源、Manifest 组件。未直接暴露版本的标注为"包内未直接暴露"。

### 7.1 广告 / 变现（核心变现层）

| SDK | 包名/前缀 | 证据 | 版本 |
|---|---|---|---|
| AppLovin MAX | `com.applovin.*（1736 类）` | DEX、Manifest（`com.applovin.sdk.AppLovinSdk`）、`libapplovin-native-crash-reporter.so` | ≥ 13.2.0（DEX 内提示文案）；确切值未暴露 |
| Google AdMob / Play Ads | `com.google.android.gms.ads.*` | Manifest `com.google.android.gms.ads.AdService`、`admob_app_id=ca-app-pub-7259604542315387~2702569317` | play-services-ads 25.4.0 |
| Unity Ads / ironSource LevelPlay | `com.unity3d.ads.*（1553 类）+ com.ironsource.*（3201 类）` | DEX 字符串 `!SDK-VERSION-STRING!:com.ironsource:mediationsdk:9.5.0` | 9.5.0 |
| Chartboost | `com.chartboost.*（1320 类）` | META-INF/ChartboostMonetization-9.13.0_release.kotlin_module | 9.13.0 |
| InMobi | `com.inmobi.*（1654 类）` | DEX | 包内未直接暴露 |
| Moloco | `com.moloco.*（1258 类）` | META-INF/moloco-sdk_release.kotlin_module、assets/com.moloco.sdk.xenoss.sdkdevkit.mraid.js | 包内未直接暴露 |
| HyprMX | `com.hyprmx.*（590 类）` | DEX（需 API 28+） | 包内未直接暴露 |
| PubMatic | `com.pubmatic.*（679 类）` | DEX、assets/PubMatic_Logo.svg | 包内未直接暴露 |
| Pangle / CSJ（穿山甲） | `com.bytedance.*（3664 类）+ com.ss.android/com.yahoo` | DEX、6 个 PGL 原生 .so、assets/pob_mraid.js、manifest `com.bytedance.sdk.pangle.version` | 8.1.0.5（URL 内 version_code=4250） |
| Yandex Ads | `com.yandex.*（122 类）` | DEX | 包内未直接暴露 |
| Amazon Ads（APS） | `com.amazon.*（302 类）` | META-INF/aps-sdk_release.kotlin_module、assets/aps-mraid.js | 包内未直接暴露 |
| Mintegral / Mbridge | `com.mbridge.*（3503 类）` | DEX、assets/mbridge_download_dialog_view.xml | 包内未直接暴露 |
| Fyber (Inneractive) | `com.fyber.*（1633 类）` | DEX、assets/fyb_*_endcard_tmpl.html | 包内未直接暴露 |
| Vungle | `com.vungle.*（671 类）` | META-INF/vungle-ads_release.kotlin_module | 包内未直接暴露 |
| Smaato | `com.smaato.*（967 类）` | DEX | 包内未直接暴露 |
| PubNative | `net.pubnative.*（959 类）` | DEX | 包内未直接暴露 |
| Ogury | `com.ogury.*（744 类）` | DEX | 包内未直接暴露 |
| Meta Audience Network | `com.facebook.ads.*（167 类）` | assets/audience_network/（内含 2 个 dex） | 包内未直接暴露 |
| Bigo Ads | `sg.bigo.*（1876 类）` | DEX | 包内未直接暴露 |
| 5corp | `com.five_corp.*（372 类）` | DEX | 包内未直接暴露 |
| BidMachine | `io.bidmachine.*（1594 类）` | META-INF/bidmachine-android-sdk_ba_3_7_1.kotlin_module、assets/bm_networks/gam.bmnetwork | 3.7.1（模块）/ 3.7.1.3（配置） |
| Maio | `jp.maio.*（70 类）` | DEX | 包内未直接暴露 |
| MobileFuse | `com.mobilefuse.*（1667 类）` | META-INF/mobilefuse-sdk-*_release.kotlin_module、assets/mobilefuse/ | 包内未直接暴露 |
| MyTarget | `com.my.target.*（1401 类）` | Manifest `MyTargetActivity`、DEX | 包内未直接暴露 |
| Verve / Tolower / Adjoe / Line 等 | `com.verve.* / com.tolower.* / com.adjoe.* / com.linecorp.*` | DEX | 包内未直接暴露 |
| YNET / YSNetwork（WebView 型广告） | `com.ysocorp.ysonetwork.*` | Manifest `YNWebViewActivity` | 包内未直接暴露 |
| APM 探针（com.apm.*） | `com.apm.*（209 类）` | DEX 中引用 `libapminsighta.so`/`libapminsightb.so` | 包内未直接暴露 |

### 7.2 归因 / 分析 / 推送 / 账号

| SDK | 包名/前缀 | 证据 | 版本 |
|---|---|---|---|
| Adjust | `com.adjust.sdk.*（274 类）` | Manifest `AdjustReferrerReceiver`、libsigner.so | 包内未直接暴露 |
| Firebase Analytics | `com.google.firebase.analytics` | analytics 插件、firebase-analytics.properties | 23.0.0 |
| Firebase Crashlytics | `com.google.firebase.crashlytics` | crashlytics 插件 | 包内未直接暴露 |
| Firebase Cloud Messaging | `com.google.firebase.messaging` | messaging 插件、Manifest `MessagingService` | FCM client 17.2.0 |
| Firebase Remote Config | `com.google.firebase.remoteconfig` | remote-config 插件 | 包内未直接暴露 |
| Firebase App Check | `com.google.firebase.appcheck` | app-check 插件、googleid/integrity | googleid 1.2.0 / integrity 1.4.0 |
| Yandex AppMetrica | `io.appmetrica.*（2244 类）` | DEX | 包内未直接暴露 |
| Google Play Services Ads / Auth / Location / Places / FIDO / Cronet | `com.google.android.gms.*` | play-services-*.properties | ads 25.4.0、auth 21.1.1、location 19.0.0、places-placereport 17.0.0、fido 21.0.0、cronet 18.1.1 |
| Google Play Billing | `com.android.billingclient.api.*` | Manifest `ProxyBillingActivity`、billing.properties | 9.1.0 |
| Google UMP（同意表单） | `com.google.android.ump.*` | user-messaging-platform.properties | 4.0.0 |
| AndroidX Privacy Sandbox Ads | `androidx.privacysandbox.ads.*` | META-INF/androidx.privacysandbox.ads_ads-adservices.version | 1.1.0-beta11 |
| Amazon Privacy Pass | `com.amazon.privacypass.*` | uses-library、permission ATTEST | 包内未直接暴露 |
| Play Core / App Set / Blockstore / Identity Credentials | `com.google.android.play.core.*` | play-services-appset/blockstore/identity-credentials.properties | appset 16.1.0 / blockstore 16.4.0 / identity-credentials 16.0.0-alpha08 |

### 7.3 宿主 / 平台 / 工具链

| SDK | 包名/前缀 | 证据 | 版本 |
|---|---|---|---|
| Capacitor (Ionic) | `com.getcapacitor.*` | assets/capacitor.config.json、capacitor.plugins.json、cordova.js | Capacitor 5/6 系列（版本号未在包内直接标注） |
| Pairip DRM | `com.pairip.*（48 类）` | Manifest `android:name=com.pairip.application.Application`、`LicenseActivity` | 包内未直接暴露 |
| Quack | `com.koushikdutta.quack.*` | libquack.so | 包内未直接暴露 |
| Kotlin stdlib / Coroutines | `kotlin.* / kotlinx.coroutines.*` | DEX、META-INF/kotlin-stdlib.kotlin_module | coroutines 1.10.2 |
| Jetpack Compose | `androidx.compose.*` | androidx.compose.*.version | runtime 1.7.0 / UI 1.2.1 |
| Material Components | `com.google.android.material.*` | com.google.android.material_material.version | 1.12.0 |
| Room / DataStore / WorkManager / Biometric / Browser / WebKit | `androidx.*` | META-INF/androidx.*.version | room 2.5.2 / datastore 1.1.7 / work 2.8.1 / biometric 1.1.0 / browser 1.8.0 / webkit 1.14.0 |
| Media3 / ExoPlayer | `androidx.media3.*` | androidx.media_media.version、exo_* 字符串资源 | media 1.7.0 |
| OkHttp / Okio（AppLovin shadow 副本） | `com.applovin.shadow.okhttp3.*` | 根目录 com/applovin/shadow/okhttp3、META-INF/okhttp.kotlin_module | 包内未直接暴露 |
| Google Protobuf | `com.google.protobuf.*` | 根目录 google/protobuf/*.proto | 包内未直接暴露 |
| Google Play Review | `com.google.android.play.core.review` | review.properties | 2.0.2 |
| Firebase measurement / encoders / hsdp / core-common | `com.google.android.gms.measurement.* / com.google.firebase.encoding.*` | *.properties | measurement 23.0.0 / encoders 17.0.0 / hsdp 2.0.1 / core-common 2.0.4 |

## 8. Gradle / 依赖版本线索

本包未包含 Gradle 元数据（`gradle/` 目录、version catalog 均不在 AAR 合并产物中），但保留了 AAR 合并时注入的版本凭证文件，可直接还原依赖版本。

### 8.1 Google / Firebase Play 库（`main/*.properties`）

| 依赖 | 版本 | 依赖 | 版本 |
|---|---|---|---|
| `billing` | 9.1.0 | `play-services-base` | 18.5.0 |
| `core-common` | 2.0.4 | `play-services-basement` | 18.9.0 |
| `firebase-analytics` | 23.0.0 | `play-services-cloud-messaging` | 17.2.0 |
| `firebase-encoders-proto` | 16.0.0 | `play-services-cronet` | 18.1.1 |
| `firebase-encoders` | 17.0.0 | `play-services-fido` | 21.0.0 |
| `firebase-iid-interop` | 17.1.0 | `play-services-identity-credentials` | 16.0.0-alpha08 |
| `firebase-measurement-connector` | 20.0.1 | `play-services-location` | 19.0.0 |
| `googleid` | 1.2.0 | `play-services-measurement-api` | 23.0.0 |
| `hsdp` | 2.0.1 | `play-services-measurement-base` | 23.0.0 |
| `integrity` | 1.4.0 | `play-services-measurement-impl` | 23.0.0 |
| `play-services-ads-api` | 25.4.0 | `play-services-measurement-sdk-api` | 23.0.0 |
| `play-services-ads-identifier` | 18.2.0 | `play-services-measurement-sdk` | 23.0.0 |
| `play-services-ads` | 25.4.0 | `play-services-measurement` | 23.0.0 |
| `play-services-appset` | 16.1.0 | `play-services-places-placereport` | 17.0.0 |
| `play-services-auth-api-phone` | 18.0.2 | `play-services-stats` | 17.0.2 |
| `play-services-auth-base` | 18.0.10 | `play-services-tasks` | 18.2.0 |
| `play-services-auth-blockstore` | 16.4.0 | `review` | 2.0.2 |
| `play-services-auth` | 21.1.1 | `user-messaging-platform` | 4.0.0 |

### 8.2 AndroidX / 第三方 AndroidX（`main/META-INF/*.version`，共 101 个）

| 依赖 | 版本 | 依赖 | 版本 |
|---|---|---|---|
| `androidx.activity_activity-compose.` | 1.11.0 | `androidx.lifecycle_lifecycle-extensions.` | 2.2.0 |
| `androidx.activity_activity-ktx.` | 1.11.0 | `androidx.lifecycle_lifecycle-livedata-core-ktx.` | 2.7.0 |
| `androidx.activity_activity.` | 1.11.0 | `androidx.lifecycle_lifecycle-livedata-core.` | 2.7.0 |
| `androidx.annotation_annotation-experimental.` | 1.4.1 | `androidx.lifecycle_lifecycle-livedata.` | 2.7.0 |
| `androidx.appcompat_appcompat-resources.` | 1.7.1 | `androidx.lifecycle_lifecycle-process.` | 2.7.0 |
| `androidx.appcompat_appcompat.` | 1.7.1 | `androidx.lifecycle_lifecycle-runtime-compose.` | 2.7.0 |
| `androidx.autofill_autofill.` | 1.0.0 | `androidx.lifecycle_lifecycle-runtime-ktx.` | 2.7.0 |
| `androidx.biometric_biometric.` | 1.1.0 | `androidx.lifecycle_lifecycle-runtime.` | 2.7.0 |
| `androidx.browser_browser.` | 1.8.0 | `androidx.lifecycle_lifecycle-service.` | 2.7.0 |
| `androidx.cardview_cardview.` | 1.0.0 | `androidx.lifecycle_lifecycle-viewmodel-ktx.` | 2.7.0 |
| `androidx.compose.animation_animation-core.` | 1.2.1 | `androidx.lifecycle_lifecycle-viewmodel-savedstate.` | 2.7.0 |
| `androidx.compose.animation_animation.` | 1.2.1 | `androidx.lifecycle_lifecycle-viewmodel.` | 2.7.0 |
| `androidx.compose.foundation_foundation-layout.` | 1.2.1 | `androidx.loader_loader.` | 1.1.0 |
| `androidx.compose.foundation_foundation.` | 1.2.1 | `androidx.localbroadcastmanager_localbroadcastmanager.` | 1.0.0 |
| `androidx.compose.material_material-icons-core.` | 1.2.1 | `androidx.media_media.` | 1.7.0 |
| `androidx.compose.material_material-ripple.` | 1.2.1 | `androidx.navigation_navigation-common.` | 2.3.5 |
| `androidx.compose.material_material.` | 1.2.1 | `androidx.navigation_navigation-fragment.` | 2.3.5 |
| `androidx.compose.runtime_runtime-saveable.` | 1.7.0 | `androidx.navigation_navigation-runtime.` | 2.3.5 |
| `androidx.compose.runtime_runtime.` | 1.7.0 | `androidx.navigation_navigation-ui.` | 2.3.5 |
| `androidx.compose.ui_ui-geometry.` | 1.2.1 | `androidx.preference_preference-ktx.` | 1.2.0 |
| `androidx.compose.ui_ui-graphics.` | 1.2.1 | `androidx.preference_preference.` | 1.2.1 |
| `androidx.compose.ui_ui-text.` | 1.2.1 | `androidx.print_print.` | 1.0.0 |
| `androidx.compose.ui_ui-unit.` | 1.2.1 | `androidx.privacysandbox.ads_ads-adservices-java.` | 1.1.0-beta11 |
| `androidx.compose.ui_ui-util.` | 1.2.1 | `androidx.privacysandbox.ads_ads-adservices.` | 1.1.0-beta11 |
| `androidx.compose.ui_ui.` | 1.2.1 | `androidx.profileinstaller_profileinstaller.` | 1.4.0 |
| `androidx.coordinatorlayout_coordinatorlayout.` | 1.3.0 | `androidx.recyclerview_recyclerview.` | 1.3.2 |
| `androidx.core_core-ktx.` | 1.17.0 | `androidx.room_room-ktx.` | 2.5.2 |
| `androidx.core_core-splashscreen.` | 1.2.0 | `androidx.room_room-runtime.` | 2.5.2 |
| `androidx.core_core-viewtree.` | 1.0.0 | `androidx.savedstate_savedstate-ktx.` | 1.2.1 |
| `androidx.core_core.` | 1.17.0 | `androidx.savedstate_savedstate.` | 1.2.1 |
| `androidx.credentials_credentials-play-services-auth.` | 1.6.0 | `androidx.slidingpanelayout_slidingpanelayout.` | 1.2.0 |
| `androidx.credentials_credentials.` | 1.6.0 | `androidx.sqlite_sqlite-framework.` | 2.3.1 |
| `androidx.cursoradapter_cursoradapter.` | 1.0.0 | `androidx.sqlite_sqlite.` | 2.3.1 |
| `androidx.customview_customview-poolingcontainer.` | 1.0.0 | `androidx.startup_startup-runtime.` | 1.1.1 |
| `androidx.customview_customview.` | 1.1.0 | `androidx.tracing_tracing.` | 1.2.0 |
| `androidx.databinding_viewbinding.` | 8.1.1 | `androidx.transition_transition.` | 1.5.0 |
| `androidx.datastore_datastore-core.` | 1.1.7 | `androidx.vectordrawable_vectordrawable-animated.` | 1.1.0 |
| `androidx.datastore_datastore-preferences-core.` | 1.1.7 | `androidx.vectordrawable_vectordrawable.` | 1.1.0 |
| `androidx.datastore_datastore-preferences.` | 1.1.7 | `androidx.versionedparcelable_versionedparcelable.` | 1.1.1 |
| `androidx.datastore_datastore.` | 1.1.7 | `androidx.viewpager2_viewpager2.` | 1.1.0-beta02 |
| `androidx.documentfile_documentfile.` | 1.0.0 | `androidx.viewpager_viewpager.` | 1.0.0 |
| `androidx.drawerlayout_drawerlayout.` | 1.1.1 | `androidx.webkit_webkit.` | 1.14.0 |
| `androidx.dynamicanimation_dynamicanimation.` | 1.0.0 | `androidx.window_window.` | 1.0.0 |
| `androidx.emoji2_emoji2-views-helper.` | 1.3.0 | `androidx.work_work-runtime-ktx.` | 2.8.1 |
| `androidx.emoji2_emoji2.` | 1.3.0 | `androidx.work_work-runtime.` | 2.8.1 |
| `androidx.exifinterface_exifinterface.` | 1.3.6 | `com.google.android.material_material.` | 1.12.0 |
| `androidx.fragment_fragment-ktx.` | 1.8.9 | `kotlinx_coroutines_android.` | 1.10.2 |
| `androidx.fragment_fragment.` | 1.8.9 | `kotlinx_coroutines_core.` | 1.10.2 |
| `androidx.interpolator_interpolator.` | 1.0.0 | `kotlinx_coroutines_play_services.` | 1.10.2 |
| `androidx.legacy_legacy-support-core-utils.` | 1.0.0 | `kotlinx_coroutines_slf4j.` | 1.10.2 |

### 8.3 AAR 模块名（`main/META-INF/*.kotlin_module`，含版本）

| 模块 | 推断版本 |
|---|---|
| `ChartboostMonetization-9.13.0_release` | 未标注 |
| `aps-sdk_release` | 未标注 |
| `bidmachine-android-sdk_ba_3_7_1` | 3.7.1 |
| `com.applovin.shadow.okio` | 未标注 |
| `common_release` | 未标注 |
| `core-utils_release` | 未标注 |
| `java_kotlin-bytestring_lib` | 未标注 |
| `java_kotlin-lite-lite_extensions` | 未标注 |
| `java_kotlin-lite-well_known_protos_kotlin_lite` | 未标注 |
| `kotlin-stdlib` | 未标注 |
| `mobilefuse-sdk-common_release` | 未标注 |
| `mobilefuse-sdk-core_release` | 未标注 |
| `mobilefuse-sdk-mraid_release` | 未标注 |
| `mobilefuse-sdk-telemetry_release` | 未标注 |
| `mobilefuse-video-player_release` | 未标注 |
| `moloco-sdk_release` | 未标注 |
| `okhttp` | 未标注 |
| `openwrapcore_release` | 未标注 |
| `sdk-core_prodRelease` | 未标注 |
| `unity-ads_defaultRelease` | 未标注 |
| `vungle-ads_release` | 未标注 |
| `webrendering_release` | 未标注 |

### 8.4 其它构建痕迹

| 文件 | 内容 |
|---|---|
| `main/META-INF/services/kotlinx.coroutines.CoroutineExceptionHandler` | 协程异常处理器 SPI |
| `main/META-INF/services/kotlinx.coroutines.internal.MainDispatcherFactory` | 主调度器 SPI |
| `main/META-INF/services/nt.g` | 第三方 SDK SPI（混淆名） |
| `main/META-INF/services/ru.ok.tracer.manifest.TracerLiteManifest` | 性能追踪 SDK 入口 |
| `main/META-INF/version-control-info.textproto` | `generate_error_reason: NO_SUPPORTED_VCS_FOUND` |
| `main/androidsupportmultidexversion.txt` | `git.version=a1f28028ba4e22c11cfaffe0e37ae27be1eea0c3` |
| `main/assets/dexopt/baseline.prof` / `.m` | R8 Baseline Profile |
| `main/stamp-cert-sha256` | 签名证书 SHA-256 |

## 9. 本地化 / 语言 split

| locale | 语言 | 字符串数 | 与英文相同（未翻译） | 已翻译 | 相对 en 缺失 key |
|---|---|---|---|---|---|
| `ar` | 阿拉伯语 | 355 | 13 | 342 | 64 |
| `de` | 德语 | 365 | 27 | 338 | 54 |
| `en` | 英语 | 312 | 251 | 61 | 0 |
| `es` | 西班牙语 | 359 | 19 | 340 | 56 |
| `fr` | 法语 | 363 | 25 | 338 | 56 |
| `hi` | 印地语 | 344 | 21 | 323 | 64 |
| `in` | 印度尼西亚语 | 355 | 36 | 319 | 64 |
| `it` | 意大利语 | 332 | 29 | 303 | 64 |
| `ja` | 日语 | 365 | 27 | 338 | 54 |
| `ko` | 韩语 | 358 | 14 | 344 | 56 |
| `my` | 缅甸语 | 251 | 22 | 229 | 65 |
| `pt` | 葡萄牙语 | 351 | 20 | 331 | 64 |
| `ru` | 俄语 | 404 | 13 | 391 | 63 |
| `th` | 泰语 | 350 | 16 | 334 | 64 |
| `tr` | 土耳其语 | 372 | 28 | 344 | 32 |
| `vi` | 越南语 | 349 | 28 | 321 | 65 |
| `zh` | 中文 | 448 | 26 | 422 | 38 |

**翻译完整性判定**

- base APK 的 `resources.arsc` **只有 `default`（英文）locale**，共 2533 个 key；其余全部通过 17 个语言 split 分发。
- 各语言 split 与英文相比，**只有 13–36 条字符串保持英文原样，300+ 条为真实翻译**（如 `abc_action_bar_home_description = 瀏覽首頁`、`abc_activity_chooser_view_see_all = 查看全部`）→ 翻译由翻译团队实际完成，不是机器占位。
- **但存在成片缺失**：每个非 en locale 相对 `values-en` 缺失 32–65 个 key，缺失项集中于 `monetization_ads_*`（AdMob 的 instream / rewarded / tools 广告 UI 文案）与 `drawable-en` 专属 drawable。
- 结论：**属于"部分翻译"**。系统/框架文案（AndroidX、Material、Media3、指纹、屏幕朗读）已随语言 split 本地化；**广告相关的激励视频/插屏/落地页文案仅提供英文版**，其他语言运行时按 Android 资源回退规则命中 `values-en`，用户看到英文广告文案。
- `zh` 资源使用**繁体中文**（`瀏覽首頁`、`查看全部`、`主動畫面`），说明中文走的是 `zh-rTW`/`zh-rHK` 一路翻译资源而非简体。
- 另有 `config.xxhdpi.apk`（密度 split，含 `res/drawable-anydpi-v21/` 下的 Chartboost 占位图标、Media3 `exo_*` 图标）与 `config.arm64_v8a.apk`（ABI split）。

## 10. assets 资源清单

| 条目 | 大小 | 归属/用途 |
|---|---|---|
| `PubMatic_Logo.svg` | 3,515 B | PubMatic logo |
| `ad-viewer` | 112,024 B | OpenWrap/OMS 广告查看器 |
| `ad.html` | 16,164 B | 广告容器页 |
| `android_bridge.js` | 10,422 B | Android JS 桥 |
| `aps-mraid.js` | 11,529 B | Amazon APS MRAID |
| `aps_mobile_client_config.json` | 391 B | Amazon APS 客户端配置（采样率/超时指标） |
| `audience_network` | 5,294,676 B | Meta Audience Network 动态加载 dex（2 个 dex） |
| `bm_networks` | 228 B | BidMachine 广告网络配置（gam.bmnetwork / gam_dynamic.bmnetwork） |
| `capacitor.config.json` | 505 B | Capacitor 配置 |
| `capacitor.plugins.json` | 1,287 B | Capacitor 插件清单 |
| `com.moloco.sdk.xenoss.sdkdevkit.mraid.js` | 17,240 B | Moloco Xenoss MRAID |
| `dexopt` | 9,209 B | Baseline Profile |
| `dic` | 4,016 B | 字典/映射数据（加密样式字节） |
| `dsa_page.html` | 13,200 B | 广告 DSA 页面 |
| `dtb-m.js` | 82,880 B | 广告竞价/展示脚本 |
| `favicon.ico` | 0 B | 空文件 |
| `fyb_iframe_endcard_tmpl.html` | 520 B | Fyber iframe endcard 模板 |
| `fyb_static_endcard_tmpl.html` | 3,350 B | Fyber 静态 endcard 模板 |
| `ia_js_load_monitor.txt` | 968 B | IAA JS 加载监控配置 |
| `ia_mraid_bridge.txt` | 28,630 B | MRAID bridge 描述文件 |
| `iads` | 1,495,614 B | IAA 广告 SDK 资源（7 文件） |
| `mbridge_download_dialog_view.xml` | 25,224 B | Mbridge 下载弹窗布局 |
| `mobilefuse` | 101,968 B | MobileFuse SDK 资源（10 文件） |
| `mraid-bridge.js` | 7,969 B | MRAID bridge |
| `mraid.js` | 14,400 B | MRAID v1 |
| `mraid3.js` | 34,522 B | MRAID v3 |
| `native-bridge.js` | 53,118 B | 原生桥（WebView ↔ Native 广告） |
| `omsdk-v1.js` | 49,723 B | Open Measurement SDK |
| `openwrapsdk.js` | 4,445 B | PubMatic OpenWrap SDK |
| `pob_info_button.svg` | 334 B | PubMatic OpenWrap info 按钮 |
| `pob_mraid.js` | 30,449 B | PubMatic OpenWrap MRAID |
| `pob_person_button.svg` | 643 B | PubMatic OpenWrap person 按钮 |
| `public` | 9,946,244 B | Capacitor WebView 网页应用（游戏本体：index.html / src / screens / services / vendor / cordova.js） |
| `rv_binddatas.xml` | 2,072 B | RuntimeView 布局数据 |
| `sdk_core.min.js` | 270,359 B | 广告聚合核心 JS |
| `template` | 124,373 B | 广告模板资源（12 文件） |
| `ui.js` | 4,073 B | UI 脚本 |

### 10.1 APK 根级非 `res/` 目录（第三方 SDK 直接写入 APK 根）

| 路径 | 说明 |
|---|---|
| `com/applovin/shadow/okhttp3/` | AppLovin 对 OkHttp3 的**重定位（shadow）打包**，避免与宿主 OkHttp 冲突 |
| `google/protobuf/*.proto` | Protobuf 描述文件（Firebase/Play 用） |
| `kotlin/**/builtins/` | Kotlin 内建函数字节码 |
| `okhttp3/internal/publicsuffix/` | OkHttp 公共后缀表 |
| `org/apache/cordova/allowlist/` | Cordova 兼容层白名单（Capacitor 保留） |
| `src/google/protobuf/` | Protobuf 运行时源映射 |
| `explorestack/protobuf/` | 第三方 protobuf fork（归因/竞价） |

## 11. 结论要点

1. **宿主形态**：Capacitor（Ionic）WebView 壳，非 Unity/il2cpp。base APK 无 `lib/`，游戏逻辑全在 `assets/public/`（10 MB 网页应用），保留 `cordova.js`/`cordova_plugins.js` 说明由 Cordova 迁移而来。
2. **打包**：AAB→bundletool 拆分（`requiredSplitTypes=base__abi,base__density`），仅 arm64-v8a + xxhdpi；8 个 dex（multidex）+ Baseline Profile；release 构建（无 debuggable）。
3. **DRM**：Application 入口被 `com.pairip.application.Application` 替换，配 `LicenseActivity` 做授权校验。
4. **广告层极重**：25+ 家广告/变现 SDK 并存（AppLovin MAX、AdMob、ironSource/UnityAds、Chartboost、InMobi、Moloco、HyprMX、PubMatic、Pangle、Mintegral、Fyber、Smaato、BidMachine、MobileFuse、Bigo、Maio、5corp、PubNative、Ogury、Audience Network…），DEX 中 `com.google.*`(6534)、`com/bytedance.*`(3664)、`com/mbridge.*`(3503)、`com/ironsource.*`(3201) 类计数最高。
5. **12 个原生 .so 全部来自第三方 SDK**（AppLovin、Pangle×6、Adjust signer、Quack、APM×2、DataStore），无游戏引擎库。
6. **归因与合规**：Adjust（exported receiver + libsigner.so）、Play Integrity/App Check、Privacy Sandbox（ACCESS_ADSERVICES_* + androidx.privacysandbox.ads 1.1.0-beta11）、Amazon Privacy Pass（ATTEST）、Google UMP 4.0.0。
7. **权限面克制**：无相机/麦克风/位置/通讯录；敏感面集中在广告 ID、通知、生物识别、开机启动。
8. **本地化部分完成**：17 语言 split，真翻译覆盖率约 95%，但 AdMob `monetization_ads_*` 文案仅存在于 `values-en`，其它语言回退显示英文；中文为繁体。

---

*本报告由 `tools/axml.py` / `tools/dex.py` / `tools/arsc.py` / `tools/dexconst.py` 对解包内容直接解析生成；解码后的清单见 `reports/AndroidManifest.decoded.xml`（828 行），结构化数据见 `reports/manifest.json`。*

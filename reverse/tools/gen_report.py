#!/usr/bin/env python3
"""Assemble reports/H-android-host.md from decoded manifest + collected inventories."""
import json, os, glob, re
from collections import Counter, defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
R = lambda *p: os.path.join(ROOT, *p)
M = json.load(open(R('reports', 'manifest.json'), encoding='utf-8'))
# normalise: component type lives in attrs['_type']
COMPONENTS = []
for kind, name, attrs in M['components']:
    if kind == 'component':
        kind = attrs.get('_type', 'component')
    COMPONENTS.append((kind, name, attrs))
M['components'] = COMPONENTS
out = []
W = out.append


def esc(s):
    return str(s).replace('|', '\\|')


def group_owner(name):
    """Map a component FQCN to an owning SDK / library for grouping."""
    n = name
    rules = [
        ('com.studioadept.launchpad', '自有（StudioAdept）'),
        ('com.studioadept.tycoon', '自有（StudioAdept 游戏逻辑）'),
        ('com.pairip', 'Pairip DRM'),
        ('io.capawesome.capacitorjs', 'Capacitor 社区插件'),
        ('com.getcapacitor', 'Capacitor 核心'),
        ('com.google.android.gms.ads', 'Google Ads / AdMob'),
        ('com.google.android.gms', 'Google Play 服务'),
        ('com.google.firebase', 'Firebase'),
        ('com.google.android.play', 'Play 核心库'),
        ('com.applovin', 'AppLovin MAX'),
        ('com.unity3d.ads', 'Unity Ads / LevelPlay'),
        ('com.ironsource', 'ironSource UnityAds'),
        ('com.chartboost', 'Chartboost'),
        ('com.inmobi', 'InMobi'),
        ('com.moloco', 'Moloco'),
        ('com.hyprmx', 'HyprMX'),
        ('com.pubmatic', 'PubMatic'),
        ('com.bytedance', 'Pangle / CSJ（穿山甲）'),
        ('com.ss.android', 'Pangle / CSJ（穿山甲）'),
        ('com.yahoo', 'Pangle / CSJ（穿山甲）'),
        ('com.yandex', 'Yandex Ads'),
        ('com.amazon', 'Amazon Ads / APS'),
        ('com.mbridge', 'Mintegral / Mbridge'),
        ('com.fyber', 'Fyber'),
        ('com.vungle', 'Vungle'),
        ('com.smaato', 'Smaato'),
        ('net.pubnative', 'PubNative'),
        ('com.ogury', 'Ogury'),
        ('com.facebook', 'Meta Audience Network'),
        ('sg.bigo', 'Bigo Ads'),
        ('com.five_corp', '5corp'),
        ('io.bidmachine', 'BidMachine'),
        ('jp.maio', 'Maio'),
        ('com.mobilefuse', 'MobileFuse'),
        ('com.adjust', 'Adjust'),
        ('com.koushikdutta.quack', 'Quack（调试/注入）'),
        ('androidx.', 'AndroidX'),
        ('com.google.android.material', 'Material Components'),
        ('android.media3', 'Media3 / ExoPlayer'),
        ('android.webkit', 'WebView'),
        ('com.android.vending', 'Google Play Billing'),
        ('com.google.android.play.core', 'Play Core'),
        ('android.support', '旧版 Support'),
        ('com.android.', 'AOSP / framework'),
    ]
    for pref, label in rules:
        if n.startswith(pref):
            return label
    if n.startswith('android.'):
        return 'AOSP / framework'
    if n.startswith('com.google.'):
        return 'Google'
    if n.startswith('com.'):
        return '第三方（未归类）'
    return '其他'


def flags_of(attrs):
    fl = []
    for k in ('android:exported', 'android:enabled', 'android:process', 'android:launchMode',
              'android:authorities', 'android:directBootAware', 'android:foregroundServiceType'):
        if k in attrs:
            fl.append('%s=%s' % (k.split(':')[1], attrs[k]))
    if attrs.get('android:permission'):
        fl.append('permission=%s' % attrs['android:permission'])
    if attrs.get('android:uses-permission'):
        v = attrs['android:uses-permission']
        fl.append('uses-permission=%s' % (','.join(v) if isinstance(v, list) else v))
    if attrs.get('android:readPermission'):
        fl.append('readPermission=%s' % attrs['android:readPermission'])
    if attrs.get('android:writePermission'):
        fl.append('writePermission=%s' % attrs['android:writePermission'])
    if attrs.get('android:grantUriPermissions'):
        fl.append('grantUriPermissions=%s' % attrs['android:grantUriPermissions'])
    return '；'.join(fl)


W('# Android 宿主层 / 原生 SDK / 打包配置 技术说明')
W('')
W('> 样本：`com.studioadept.launchpad`（**Idle Rocket Launchpad**），XAPK 拆包件。')
W('> 分析工具链：macOS 环境无 `aapt/aapt2/apktool/jadx/dexdump/baksmali`，本报告全部数据由本会话自研 Python 解析器产出（`tools/axml.py` AXML 解码、`tools/dex.py` DEX 结构解析、`tools/arsc.py` resources.arsc 解析、`tools/dexconst.py` DEX 常量提取），不依赖外部工具。')
W('')

# ---------------- 1. 标识与打包配置 ----------------
mf = M['manifest']
sdk = {}
for line in open(R('reports', 'AndroidManifest.decoded.xml'), encoding='utf-8'):
    m = re.search(r'<uses-sdk ([^>]*)>', line)
    if m:
        for kv in re.findall(r'(\w+)="([^"]*)"', m.group(1)):
            sdk[kv[0]] = kv[1]
W('## 1. 应用标识与打包配置')
W('')
W('| 项 | 值 |')
W('|---|---|')
W('| package | `%s` |' % mf.get('package'))
W('| versionCode | `%s` |' % mf.get('android:versionCode'))
W('| versionName | `%s` |' % mf.get('android:versionName'))
W('| minSdkVersion | `%s` |' % sdk.get('minSdkVersion'))
W('| targetSdkVersion | `%s` |' % sdk.get('targetSdkVersion'))
W('| compileSdkVersion | `%s`（codename `%s`） |' % (mf.get('android:compileSdkVersion'), mf.get('android:compileSdkVersionCodename')))
W('| platformBuildVersionCode / Name | `%s` / `%s` |' % (mf.get('platformBuildVersionCode'), mf.get('platformBuildVersionName')))
W('| requiredSplitTypes | `%s` |' % mf.get('android:requiredSplitTypes'))
W('| splitTypes | `%s`（空） |' % mf.get('android:splitTypes'))
W('| installLocation | 未声明（默认 internal） |')
W('')
W('**打包形态**：XAPK = 1 个 base APK（67 MB，8 个 dex）+ 17 个语言 split + `config.xxhdpi`（xxhdpi 密度）+ `config.arm64_v8a`（单一 ABI 拆分）。`requiredSplitTypes="base__abi,base__density"` 表明这是 Android App Bundle（`.aab`）经 bundletool 生成的拆分包，`base__abi`/`base__density` 为强制拆分维度，因此**仅支持 arm64-v8a + xxhdpi 单一密度**，其它设备从 Play 侧按需下载对应 split。')
W('')
W('**构建/打包线索**')
W('')
W('| 来源 | 线索 |')
W('|---|---|')
W('| `main/META-INF/version-control-info.textproto` | `generate_error_reason: NO_SUPPORTED_VCS_FOUND`（构建环境无受支持 VCS，AGP 回退生成） |')
W('| `main/androidsupportmultidexversion.txt` | `git.version=a1f28028ba4e22c11cfaffe0e37ae27be1eea0c3`（AndroidX 多 dex 支持库版本溯源） |')
W('| `main/META-INF/stamp-cert-sha256` | APK 签名证书 SHA-256 指纹（bundletool 拆分标记） |')
W('| `main/assets/dexopt/baseline.prof(.m)` | Baseline Profile（AGP 8.x R8 baseline profile） |')
W('| `main/classes.dex` … `classes8.dex` | 8 个 dex，multidex（非 legacy multidex，依赖 minSdk 24） |')
W('| `main/META-INF/BNDLTOOL.SF` / `BNDLTOOL.RSA`（各 split） | 每个 split 独立签名，确认为 bundletool 产物 |')
W('')
W('**application 节点属性**')
W('')
W('| 属性 | 值 | 说明 |')
W('|---|---|---|')
app = M['application']
appdesc = {
    'android:name': ('com.pairip.application.Application', '**Pairip** 授权/DRM 壳 Application（继承自 App 入口，负责 license check）'),
    'android:appComponentFactory': ('androidx.core.app.CoreComponentFactory', 'AndroidX 组件工厂'),
    'android:allowBackup': ('false', '禁止 ADB 备份'),
    'android:hardwareAccelerated': ('true', '硬件加速（WebView 渲染必需）'),
    'android:supportsRtl': ('true', '支持 RTL'),
    'android:extractNativeLibs': ('false', 'so 直接从 APK 映射加载（`useLegacyNativeLibrary=false`）'),
    'android:appCategory': ('0', '未分类（游戏类应为 1）'),
    'android:theme': ('@0x7F14000D', '主题资源'),
    'android:label': ('@0x7F130021', 'app_name = "Idle Rocket Launchpad"'),
    'android:icon': ('@0x7F100001', '图标'),
    'android:roundIcon': ('@0x7F100003', '圆形图标'),
}
for k, v in app.items():
    desc = appdesc.get(k, ('', ''))
    W('| `%s` | `%s` | %s |' % (k, v, desc[1] or desc[0]))
W('')
W('> **未声明**：`android:networkSecurityConfig`、`android:usesCleartextTraffic` 均不存在。`targetSdk=36` ≥ 28，平台默认禁止明文 HTTP（明文流量被系统拒绝），且若宿主 WebView 内存在 `http://` 资源需依赖 Cordova/Capacitor 层的白名单配置；本包 `assets/` 内未见自定义 `network_security_config.xml`。')
W('')

# ---------------- 2. 权限 ----------------
W('## 2. 权限清单')
W('')
W('### 2.1 uses-permission（%d 条）' % len(M['permissions']))
W('')
permmap = {
    'android.permission.INTERNET': ('网络', '广告/归因/云函数请求'),
    'android.permission.ACCESS_NETWORK_STATE': ('网络', '判断联网类型'),
    'android.permission.ACCESS_WIFI_STATE': ('网络', 'Wi-Fi 状态/SSID'),
    'android.permission.WAKE_LOCK': ('电源', 'AdMob/ExoPlayer 播放保活'),
    'android.permission.VIBRATE': ('硬件', '本地通知触感'),
    'android.permission.RECEIVE_BOOT_COMPLETED': ('系统', '开机重启服务（推送/归因）'),
    'android.permission.POST_NOTIFICATIONS': ('系统', 'Android 13+ 通知权限（本地/远程推送）'),
    'android.permission.FOREGROUND_SERVICE': ('系统', '前台服务'),
    'com.android.vending.BILLING': ('计费', 'Google Play Billing（订阅/内购）'),
    'com.android.vending.CHECK_LICENSE': ('计费', 'Play 许可校验（Pairip 亦做 license check）'),
    'com.google.android.c2dm.permission.RECEIVE': ('推送', 'Firebase Cloud Messaging'),
    'com.google.android.gms.permission.AD_ID': ('广告', 'Google 广告 ID'),
    'android.permission.ACCESS_ADSERVICES_AD_ID': ('广告', 'Privacy Sandbox 广告 ID'),
    'android.permission.ACCESS_ADSERVICES_ATTRIBUTION': ('广告', 'Privacy Sandbox 归因 API'),
    'android.permission.ACCESS_ADSERVICES_TOPICS': ('广告', 'Privacy Sandbox 主题 API'),
    'android.permission.USE_BIOMETRIC': ('硬件', '生物识别'),
    'android.permission.USE_FINGERPRINT': ('硬件', '指纹（兼容旧版）'),
    'com.amazon.privacypass.ATTEST': ('隐私', 'Amazon Privacy Pass 证明（第三方归因）'),
    'android.permission.BIND_GET_INSTALL_REFERRER_SERVICE': ('归因', '安装来源归因（Adjust 等）'),
    'com.studioadept.launchpad.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION': ('自定义', 'AGP 8 自动生成：非导出动态广播接收器保护'),
}
W('| 权限 | 保护级别 | 归属 | 用途 |')
W('|---|---|---|---|')
for lvl, name, mn, mx in M['permissions']:
    info = permmap.get(name, ('', ''))
    pl = {'normal': 'normal', 'dangerous': 'dangerous', 'signature': 'signature'}.get(lvl, lvl)
    W('| `%s` | %s | %s | %s |' % (name, pl, info[0], info[1]))
W('')
W('### 2.2 自定义权限（permission-decl）')
W('')
W('| 权限名 | protectionLevel | 说明 |')
W('|---|---|---|')
for kind, name, attrs in M['components']:
    if kind == 'permission-decl':
        pl = attrs.get('android:protectionLevel', '')
        W('| `%s` | %s | AGP 自动注入签名级权限，用于保护非导出 receiver |' % (name, pl))
W('')
W('> 权限面小结：无 `CAMERA`/`RECORD_AUDIO`/`READ_CONTACTS`/`ACCESS_FINE_LOCATION` 等高敏权限；`USE_BIOMETRIC` 来自 AndroidX Biometric（Google 登录流程可能调用）。`ACCESS_ADSERVICES_*` + `ATTEST` + `AD_ID` 构成 2024+ 的广告隐私合规三件套（Privacy Sandbox + Privacy Pass）。')
W('')

# ---------------- 3. feature / library / query ----------------
W('## 3. uses-feature / uses-library / queries')
W('')
W('### 3.1 uses-feature')
W('')
W('| feature | required | 说明 |')
W('|---|---|---|')
featex = {
    'android.hardware.sensor.light': '光线传感器（部分广告 SDK 用于场景/亮度优化）',
    'android.hardware.sensor.compass': '指南针',
    'android.hardware.sensor.gyroscope': '陀螺仪',
    'android.hardware.sensor.barometer': '气压计',
    'android.hardware.sensor.proximity': '距离感应',
}
for name, req, _ in M.get('features', []):
    W('| `%s` | %s | %s |' % (name, req, featex.get(name, '—')))
W('')
W('> 全部 `required=false`：五项传感器均为**软依赖**，缺 Sensor 的机型仍可安装运行。')
W('')
W('### 3.2 uses-library')
W('')
W('| library | required | 说明 |')
W('|---|---|---|')
for name, req in [('com.amazon.privacypass', 'false'), ('android.ext.adservices', 'false'),
                   ('androidx.window.extensions', 'false'), ('androidx.window.sidecar', 'false')]:
    W('| `%s` | %s | %s |' % (name, req, {
        'com.amazon.privacypass': 'Amazon Privacy Pass（广告归因证明）',
        'android.ext.adservices': '系统级 AdServices API（Privacy Sandbox）',
        'androidx.window.extensions': '可折叠屏窗口扩展',
        'androidx.window.sidecar': '窗口侧边栏/折叠屏支持',
    }[name]))
W('')
W('### 3.3 queries（包可见性）')
W('')
W('| intent | data / scheme | 用途 |')
W('|---|---|---|')
W('| `android.intent.action.VIEW` | `https` + BROWSABLE | 浏览器跳转（自定义标签页） |')
W('| `android.intent.action.VIEW` | `android.intent.category.BROWSABLE` / `DEFAULT` | Custom Tabs |')
W('| `android.support.customtabs.action.CustomTabsService` | — | Chrome Custom Tabs |')
W('| `android.intent.action.INSERT` | `vnd.android.cursor.dir/event` | 日历写入（事件归因/深度链接） |')
W('| `android.intent.action.VIEW` | `sms` | 短信 |')
W('| `android.intent.action.DIAL` | `tel` | 拨号 |')
W('| `android.intent.action.VIEW` | `com.android.vending` | Google Play 商品页跳转 |')
W('')

# ---------------- 4. 组件 ----------------
W('## 4. 组件完整清单')
W('')
counts = Counter(kind for kind, _, _ in M['components'])
W('共 %d 个组件条目：%s。' % (len(M['components']), '、'.join('%s %d' % (k, v) for k, v in sorted(counts.items()))))
W('')
W('### 4.1 按归属统计')
W('')
own = defaultdict(lambda: defaultdict(int))
for kind, name, attrs in M['components']:
    own[group_owner(name)][kind] += 1
W('| 归属 | 合计 | Activity | Service | Receiver | Provider | 其它 |')
W('|---|---|---|---|---|---|---|')
for owner in sorted(own, key=lambda o: -sum(own[o].values())):
    c = own[owner]
    W('| %s | %d | %d | %d | %d | %d | %d |' % (
        owner, sum(c.values()), c.get('activity', 0), c.get('service', 0),
        c.get('receiver', 0), c.get('provider', 0),
        sum(v for k, v in c.items() if k not in ('activity', 'service', 'receiver', 'provider'))))
W('')

def table(kind, title, note=''):
    rows = [(n, a) for k, n, a in M['components'] if k == kind]
    if not rows:
        return
    W('### %s' % title)
    W('')
    if note:
        W(note)
        W('')
    W('| # | 组件名 | 关键属性 |')
    W('|---|---|---|')
    for i, (n, a) in enumerate(rows, 1):
        W('| %d | `%s` | %s |' % (i, n, flags_of(a) or '—'))
    W('')

table('activity', '4.2 Activity（%d）' % counts.get('activity', 0))
table('service', '4.3 Service（%d）' % counts.get('service', 0))
table('receiver', '4.4 BroadcastReceiver（%d）' % counts.get('receiver', 0))
table('provider', '4.5 ContentProvider（%d）' % counts.get('provider', 0))
table('permission-decl', '4.6 permission-decl（%d）' % counts.get('permission-decl', 0))
table('permission-tree', '4.7 permission-tree（%d）' % counts.get('permission-tree', 0))
table('uses-permission', '4.8 uses-permission（%d，与第 2 节一致）' % counts.get('uses-permission', 0))
table('uses-feature', '4.9 uses-feature（%d）' % counts.get('uses-feature', 0))
table('uses-library', '4.10 uses-library（%d）' % counts.get('uses-library', 0))
table('queries', '4.11 queries（%d）' % counts.get('queries', 0))

W('### 4.12 exported=true 的组件（对外暴露面）')
W('')
# intent-filter map from decoded xml
IFMAP = {}
cur = None
for line in open(R('reports', 'AndroidManifest.decoded.xml'), encoding='utf-8'):
    s = line.strip()
    m = re.search(r'<(activity|service|receiver|provider)\b([^>]*)>', s)
    if m:
        nm = re.search(r'name="([^"]+)"', m.group(2))
        cur = nm.group(1) if nm else None
        if cur:
            IFMAP.setdefault(cur, [])
        continue
    if s.startswith('</'):
        cur = None
        continue
    m = re.search(r'<action name="([^"]+)"', s)
    if m and cur:
        IFMAP[cur].append(m.group(1))
    m = re.search(r'<category name="([^"]+)"', s)
    if m and cur:
        IFMAP[cur].append('category:' + m.group(1))
W('| 组件 | 类型 | 保护权限 | intent-filter | 备注 |')
W('|---|---|---|---|---|')
note_map = {
    'com.adjust.sdk.AdjustReferrerReceiver': '**安装来源归因**：监听 `com.android.vending.INSTALL_REFERRER`，由 `INSTALL_PACKAGES` 系统权限保护，第三方应用不可调用',
    'com.mbridge.msdk.foundation.same.broadcast.NetWorkChangeReceiver': '网络状态广播（CONNECTIVITY_CHANGE），无权限但 action 为系统广播',
    'com.ogury.core.internal.LogEnablerReceiver': 'Ogury 调试开关广播，action 为自定义（`com.ogury.sdk.intent.ENABLE_LOGS`），可被同包或显式指定包触发',
    'io.appmetrica.analytics.internal.PreloadInfoContentProvider': 'AppMetrica 预加载信息 Provider，`exported=true` 且无权限保护（authorities 限定本包名域）',
    'com.amazon.device.ads.DTBInterstitialActivity': 'Amazon Ads 插屏 Activity，exported 但无 intent-filter（需显式指定组件名启动）',
    'com.amazon.aps.ads.activity.ApsInterstitialActivity': 'Amazon APS 插屏 Activity，同上',
    'com.studioadept.tycoon.MainActivity': '唯一 LAUNCHER 入口（`com.studioadept.tycoon` 包名来自旧项目 `tycoon`）',
    'androidx.work.impl.background.systemjob.SystemJobService': 'WorkManager 系统 JobService，`BIND_JOB_SERVICE` 保护',
    'androidx.work.impl.diagnostics.DiagnosticsReceiver': 'WorkManager 诊断，`DUMP` 权限保护',
    'androidx.profileinstaller.ProfileInstallReceiver': 'Profile Installer，`DUMP` 权限保护',
    'com.google.firebase.iid.FirebaseInstanceIdReceiver': 'FCM 实例 ID，`c2dm.permission.SEND` 保护',
    'com.google.android.gms.auth.api.signin.RevocationBoundService': 'Google 登录撤销服务，`REVOOCATION_NOTIFICATION` 保护',
}
for kind, name, attrs in M['components']:
    if kind not in ('activity', 'service', 'receiver', 'provider'):
        continue
    if attrs.get('android:exported') == 'true':
        ifs = '、'.join('`%s`' % x for x in IFMAP.get(name, [])) or '无'
        W('| `%s` | %s | %s | %s | %s |' % (name, kind, attrs.get('android:permission', '—'), ifs, note_map.get(name, '')))
W('')
W('> **安全面观察**：① `com.adjust.sdk.AdjustReferrerReceiver` 以 `exported=true` + `permission=android.permission.INSTALL_PACKAGES` 暴露，属系统级权限保护，第三方应用无法调用；② 自建 Provider 全部 `exported=false`（`FileProvider`、`PicassoProvider` 等），`grantUriPermissions=true` 走临时授权；③ 主入口 `com.studioadept.tycoon.MainActivity` `exported=true`（LAUNCHER 唯一入口，意图里只有 MAIN/LAUNCHER，无深层 scheme）；④ 三处 SDK 组件 `exported=true` 且无权限（AppMetrica `PreloadInfoContentProvider`、Mbridge `NetWorkChangeReceiver`、Ogury `LogEnablerReceiver`），前两者分别受 authorities 命名空间与系统广播 action 约束，后者是可被显式唤起的调试开关；⑤ 无 `android:debuggable="true"`（release 构建）。')
W('')

# ---------------- 5. Capacitor ----------------
W('### 4.13 meta-data（54 条，SDK 初始化与凭证入口）')
W('')
W('| name | value / resource | 说明 |')
W('|---|---|---|')
meta_rows = []
for line in open(R('reports', 'AndroidManifest.decoded.xml'), encoding='utf-8'):
    s = line.strip()
    if not s.startswith('<meta-data'):
        continue
    nm = re.search(r'name="([^"]+)"', s)
    val = re.search(r'value="([^"]*)"', s)
    res = re.search(r'resource="([^"]*)"', s)
    meta_rows.append((nm.group(1) if nm else '?',
                      val.group(1) if val else (res.group(1) if res else ''),
                      'resource' if res and not val else 'value'))
MD_NOTE = {
    'com.google.android.gms.ads.APPLICATION_ID': 'AdMob 应用 ID（资源 `admob_app_id`）',
    'com.google.android.gms.ads.flag.OPTIMIZE_INITIALIZATION': '开启 GMA 初始化优化',
    'com.google.android.gms.ads.flag.OPTIMIZE_AD_LOADING': '开启 GMA 广告加载优化',
    'firebase_analytics_collection_enabled': '**Analytics 默认关闭**（由 JS 侧按需开启）',
    'google_analytics_automatic_screen_reporting_enabled': '**自动屏幕上报关闭**',
    'google_analytics_default_allow_analytics_storage': '**默认禁止分析存储**',
    'google_analytics_default_allow_ad_storage': '**默认禁止广告存储**',
    'google_analytics_default_allow_ad_user_data': '**默认禁止广告用户数据**',
    'google_analytics_default_allow_ad_personalization_signals': '**默认禁止广告个性化信号**',
    'firebase_messaging_auto_init_enabled': 'FCM 自动初始化关闭（需 JS 调 init）',
    'com.google.firebase.messaging.default_notification_channel_id': '默认通知渠道 `oc_clan`（游戏内公告渠道）',
    'com.google.firebase.messaging.default_notification_icon': '通知小图标资源',
    'com.google.firebase.messaging.default_notification_color': '通知颜色资源',
    'com.facebook.sdk.ApplicationId': 'Meta SDK 应用 ID（资源 `facebook_app_id`）',
    'com.facebook.sdk.ClientToken': 'Meta SDK Client Token',
    'com.google.android.play.billingclient.version': 'Play Billing 版本',
    'com.mobilefuse.sdk.disable_auto_init': 'MobileFuse 关闭自动初始化（由聚合层调度）',
    'com.bytedance.sdk.pangle.version': '**Pangle SDK 版本**',
    'com.android.vending.splits.required': '标记为 Play 分发拆分包',
    'com.android.stamp.source': '来源标记：Play 商店',
    'com.android.stamp.type': 'STAMP_TYPE_DISTRIBUTION_APK',
    'com.android.vending.derived.apk.id': '派生 APK ID=3',
    'android.webkit.WebView.EnableSafeBrowsing': 'WebView 开启安全浏览',
    'com.unity3d.services.core.configuration.AdsSdkInitializer': 'Unity Ads 通过 AndroidX Startup 初始化',
    'androidx.lifecycle.ProcessLifecycleInitializer': 'AndroidX Startup：ProcessLifecycle',
    'androidx.work.WorkManagerInitializer': 'AndroidX Startup：WorkManager',
    'androidx.profileinstaller.ProfileInstallerInitializer': 'AndroidX Startup：ProfileInstaller',
    'androidx.emoji2.text.EmojiCompatInitializer': 'AndroidX Startup：EmojiCompat',
    'android.support.FILE_PROVIDER_PATHS': 'FileProvider 路径配置（3 处）',
    'androidx.credentials.CREDENTIAL_PROVIDER_KEY': 'Credential Manager 实现选择',
    'com.google.android.gms.cloudmessaging.FINISHED_AFTER_HANDLED': 'FCM 后台处理标记',
}
for nm, val, kind in meta_rows:
    W('| `%s` | `%s` | %s |' % (nm, val, MD_NOTE.get(nm, '')))
W('')
W('> 54 条 meta-data 中 18 条是 Firebase `ComponentRegistrar` SPI 注册（RemoteConfig / AnalyticsConnector / AppCheck(PlayIntegrity+Debug) / Messaging / Crashlytics / Sessions / Installations / ABT / DataTransport），说明 **Firebase 组件化装配完整**。')
W('')

W('### 4.14 平台凭证与广告位 ID（`resources.arsc` 解析值）')
W('')
W('| 资源名 | 值 | 说明 |')
W('|---|---|---|')
creds = [
    ('admob_app_id', 'ca-app-pub-7259604542315387~2702569317', 'Google AdMob 应用 ID'),
    ('google_app_id', '1:475613822751:android:5d6da589432bd9b31d7a2a', 'Firebase 项目 ID（Android 客户端）'),
    ('gcm_defaultSenderId', '475613822751', 'FCM 发送方 ID'),
    ('default_web_client_id', '475613822751-0ghh9hgb0cnigha7qnj617v4anfhjjih.apps.googleusercontent.com', 'Google OAuth Web 客户端 ID'),
    ('google_api_key', 'AIzaSyDflNj2OulBkyO4R3xCqaCT_Axilz5xdQ8', 'Google API Key'),
    ('google_crash_reporting_api_key', 'AIzaSyDflNj2OulBkyO4R3xCqaCT_Axilz5xdQ8', 'Crashlytics API Key'),
    ('google_storage_bucket', 'com-studioadept-launchpad.firebasestorage.app', 'Firebase Storage 桶'),
    ('project_id', 'com-studioadept-launchpad', 'Firebase 项目 ID'),
    ('facebook_app_id', '939132842468485', 'Meta（Audience Network）应用 ID'),
    ('facebook_client_token', 'c2365b436c76590d1ff00fee73f1e44b', 'Meta Client Token'),
    ('app_name', 'Idle Rocket Launchpad', '应用名'),
]
for a, b, c in creds:
    W('| `%s` | `%s` | %s |' % (a, b, c))
W('')

W('## 5. Capacitor 宿主层（WebView 壳）')
W('')
W('**结论**：本应用**不是 Unity/il2cpp 原生游戏**——base APK 内 `lib/` 为空，无 `libunity.so`/`libil2cpp.so`；游戏本体是 **Capacitor（Ionic）WebView 应用**，全部游戏逻辑在 `assets/public/` 的 10 MB 网页资源中。')
W('')
W('| 项 | 值 |')
W('|---|---|')
W('| `capacitor.config.json` appId | `com.studioadept.launchpad` |')
W('| `capacitor.config.json` appName | `Idle Rocket Launchpad` |')
W('| `capacitor.config.json` webDir | `www` |')
W('| `capacitor.config.json` backgroundColor | `#222222` |')
W('| `capacitor.config.json` loggingBehavior | `none`（release 关闭日志） |')
W('| `capacitor.config.json` SplashScreen | `launchAutoHide=false`, `showSpinner=false`（原生闪屏由 JS 控制隐藏） |')
W('| `capacitor.config.json` LocalNotifications | `smallIcon=ic_stat_notify`, `iconColor=#63D3DC` |')
W('| `capacitor.config.json` FirebaseMessaging | `presentationOptions=[]`（前台不弹通知横幅） |')
W('')
W('**Capacitor 插件清单（`assets/capacitor.plugins.json`，9 个）**')
W('')
W('| # | 插件 | 包名 | 作用 |')
W('|---|---|---|---|')
plugins = [
    ('@capacitor-firebase/analytics', 'io.capawesome.capacitorjs.plugins.firebase.analytics', 'Firebase Analytics 事件上报'),
    ('@capacitor-firebase/app-check', 'io.capawesome.capacitorjs.plugins.firebase.appcheck', 'Play Integrity App Check（防作弊/防重放）'),
    ('@capacitor-firebase/crashlytics', 'io.capawesome.capacitorjs.plugins.firebase.crashlytics', '崩溃上报'),
    ('@capacitor-firebase/messaging', 'io.capawesome.capacitorjs.plugins.firebase.messaging', 'FCM 推送（前台/后台）'),
    ('@capacitor-firebase/remote-config', 'io.capawesome.capacitorjs.plugins.firebase.remoteconfig', '远程配置（远端开关/参数）'),
    ('@capacitor/app', 'com.capacitorjs.plugins.app', 'App 生命周期/返回键/状态栏事件'),
    ('@capacitor/haptics', 'com.capacitorjs.plugins.haptics', '触感反馈'),
    ('@capacitor/local-notifications', 'com.capacitorjs.plugins.localnotifications', '本地定时通知'),
    ('@capacitor/preferences', 'com.capacitorjs.plugins.preferences', '本地键值存储'),
    ('@capacitor/splash-screen', 'com.capacitorjs.plugins.splashscreen', '启动闪屏控制'),
]
for i, (p, pkg, d) in enumerate(plugins, 1):
    W('| %d | `%s` | `%s` | %s |' % (i, p, pkg, d))
W('')
W('> `assets/public/` 内含 `cordova.js`（52 KB）、`cordova_plugins.js`、`index.html`（110 KB）、`config/`、`screens/`、`services/`、`src/`、`vendor/`、`plugins/`、`icons/`、`audio/`、`proposals/`——`cordova.js` + `cordova_plugins.js` 表明这是 **Cordova 迁移到 Capacitor** 的应用（Capacitor 兼容层保留了 Cordova 插件桥）。')
W('')

# ---------------- 6. ABI / native ----------------
W('## 6. ABI 与原生库')
W('')
W('| 项 | 值 |')
W('|---|---|')
W('| ABI splits | 仅 `arm64_v8a`（无 armeabi-v7a / x86 / x86_64） |')
W('| base APK 内 .so | **0 个**（`lib/` 目录不存在） |')
W('| `config.arm64_v8a.apk` 内 .so | 12 个，全部位于 `lib/arm64-v8a/` |')
W('')
W('### 6.1 原生库清单（`lib/arm64-v8a/`）')
W('')
W('| .so | 大小 | 归属 | 用途 |')
W('|---|---|---|---|')
sos = [
    ('libunitycoherencenative.so', 493112, 'AppLovin MAX（Unity Coherence）', 'AppLovin MAX 的 Unity 广告场景渲染支持库，**非游戏引擎**'),
    ('libquack.so', 1298000, 'com.koushikdutta.quack', 'Quack 运行时（应用/JS 调试注入），导出 `QuackContext.createContext/destroyContext/waitForDebugger`'),
    ('libsigner.so', 1304840, 'com.adjust.sdk.sig', 'Adjust 原生签名库（`NativeLibHelper.nSign`），用于归因参数签名'),
    ('libapplovin-native-crash-reporter.so', 843152, 'AppLovin MAX', 'AppLovin 原生崩溃收集器（`NativeCrashReporter_*`）'),
    ('libtt_ugen_layout.so', 440672, 'Pangle / CSJ（穿山甲）', 'ByteDance UGen（Yoga）布局引擎，供 Pangle 信息流原生渲染'),
    ('libnms.so', 302248, 'Pangle / CSJ（穿山甲）', 'Pangle `com.pgl.ssdk.ces.a` 相关原生模块'),
    ('libapminsightb.so', 124352, 'APM 探针（com.apm.*，SDK 侧）', 'APM Crash/性能采集 B 通道'),
    ('libapminsighta.so', 102256, 'APM 探针（com.apm.*，SDK 侧）', 'APM Crash/性能采集 A 通道（DEX 中直接引用 `libapminsighta.so`）'),
    ('libpglarmor.so', 68776, 'Pangle / CSJ（穿山甲）', '`com.bytedance.sdk.component.pglcrypt.PglCryptUtils.bc` 加解密/加固'),
    ('libbuffer_pgl.so', 9000, 'Pangle / CSJ（穿山甲）', 'Pangle 通用缓冲区工具'),
    ('libfile_lock_pgl.so', 6312, 'Pangle / CSJ（穿山甲）', 'Pangle 文件锁工具'),
    ('libdatastore_shared_counter.so', 7112, 'AndroidX DataStore', 'DataStore 多进程共享计数器'),
]
for n, sz, own2, use in sos:
    W('| `%s` | %s | %s | %s |' % (n, '{:,} B'.format(sz), own2, use))
W('')
W('> **判定**：所有 `.so` 均为第三方广告/归因/调试 SDK 的原生库，**无一条属于游戏本体**。应用是纯 JS/Capacitor 运行时 + WebView，唯一的"游戏性"计算在 Web 侧（`assets/public/src`、`screens`、`services`）。')
W('')
W('### 6.2 DEX 分布（8 个 dex，multidex）')
W('')
W('| dex | 大小 |')
W('|---|---|')
for f in sorted(glob.glob(R('main', 'classes*.dex'))):
    W('| `%s` | %s |' % (os.path.basename(f), '{:,} B'.format(os.path.getsize(f))))
W('')
W('> 另注：`assets/audience_network/` 内含 2 个 dex（合计 5.3 MB）——Meta Audience Network 以**资产内动态加载 dex** 的方式下发，规避了主包体积与 Play 政策。')
W('')

# ---------------- 7. SDK 名单 ----------------
W('## 7. 第三方 SDK 名单')
W('')
W('版本证据来源：`main/*.properties`（Google/Firebase Play 库版本凭证）、`main/META-INF/*.kotlin_module`（AAR 名带版本）、DEX 字符串、`assets/` 资源、Manifest 组件。未直接暴露版本的标注为"包内未直接暴露"。')
W('')
W('### 7.1 广告 / 变现（核心变现层）')
W('')
W('| SDK | 包名/前缀 | 证据 | 版本 |')
W('|---|---|---|---|')
ad_sdks = [
    ('AppLovin MAX', 'com.applovin.*（1736 类）', 'DEX、Manifest（`com.applovin.sdk.AppLovinSdk`）、`libapplovin-native-crash-reporter.so`', '≥ 13.2.0（DEX 内提示文案）；确切值未暴露'),
    ('Google AdMob / Play Ads', 'com.google.android.gms.ads.*', 'Manifest `com.google.android.gms.ads.AdService`、`admob_app_id=ca-app-pub-7259604542315387~2702569317`', 'play-services-ads 25.4.0'),
    ('Unity Ads / ironSource LevelPlay', 'com.unity3d.ads.*（1553 类）+ com.ironsource.*（3201 类）', 'DEX 字符串 `!SDK-VERSION-STRING!:com.ironsource:mediationsdk:9.5.0`', '9.5.0'),
    ('Chartboost', 'com.chartboost.*（1320 类）', 'META-INF/ChartboostMonetization-9.13.0_release.kotlin_module', '9.13.0'),
    ('InMobi', 'com.inmobi.*（1654 类）', 'DEX', '包内未直接暴露'),
    ('Moloco', 'com.moloco.*（1258 类）', 'META-INF/moloco-sdk_release.kotlin_module、assets/com.moloco.sdk.xenoss.sdkdevkit.mraid.js', '包内未直接暴露'),
    ('HyprMX', 'com.hyprmx.*（590 类）', 'DEX（需 API 28+）', '包内未直接暴露'),
    ('PubMatic', 'com.pubmatic.*（679 类）', 'DEX、assets/PubMatic_Logo.svg', '包内未直接暴露'),
    ('Pangle / CSJ（穿山甲）', 'com.bytedance.*（3664 类）+ com.ss.android/com.yahoo', 'DEX、6 个 PGL 原生 .so、assets/pob_mraid.js、manifest `com.bytedance.sdk.pangle.version`', '8.1.0.5（URL 内 version_code=4250）'),
    ('Yandex Ads', 'com.yandex.*（122 类）', 'DEX', '包内未直接暴露'),
    ('Amazon Ads（APS）', 'com.amazon.*（302 类）', 'META-INF/aps-sdk_release.kotlin_module、assets/aps-mraid.js', '包内未直接暴露'),
    ('Mintegral / Mbridge', 'com.mbridge.*（3503 类）', 'DEX、assets/mbridge_download_dialog_view.xml', '包内未直接暴露'),
    ('Fyber (Inneractive)', 'com.fyber.*（1633 类）', 'DEX、assets/fyb_*_endcard_tmpl.html', '包内未直接暴露'),
    ('Vungle', 'com.vungle.*（671 类）', 'META-INF/vungle-ads_release.kotlin_module', '包内未直接暴露'),
    ('Smaato', 'com.smaato.*（967 类）', 'DEX', '包内未直接暴露'),
    ('PubNative', 'net.pubnative.*（959 类）', 'DEX', '包内未直接暴露'),
    ('Ogury', 'com.ogury.*（744 类）', 'DEX', '包内未直接暴露'),
    ('Meta Audience Network', 'com.facebook.ads.*（167 类）', 'assets/audience_network/（内含 2 个 dex）', '包内未直接暴露'),
    ('Bigo Ads', 'sg.bigo.*（1876 类）', 'DEX', '包内未直接暴露'),
    ('5corp', 'com.five_corp.*（372 类）', 'DEX', '包内未直接暴露'),
    ('BidMachine', 'io.bidmachine.*（1594 类）', 'META-INF/bidmachine-android-sdk_ba_3_7_1.kotlin_module、assets/bm_networks/gam.bmnetwork', '3.7.1（模块）/ 3.7.1.3（配置）'),
    ('Maio', 'jp.maio.*（70 类）', 'DEX', '包内未直接暴露'),
    ('MobileFuse', 'com.mobilefuse.*（1667 类）', 'META-INF/mobilefuse-sdk-*_release.kotlin_module、assets/mobilefuse/', '包内未直接暴露'),
    ('MyTarget', 'com.my.target.*（1401 类）', 'Manifest `MyTargetActivity`、DEX', '包内未直接暴露'),
    ('Verve / Tolower / Adjoe / Line 等', 'com.verve.* / com.tolower.* / com.adjoe.* / com.linecorp.*', 'DEX', '包内未直接暴露'),
    ('YNET / YSNetwork（WebView 型广告）', 'com.ysocorp.ysonetwork.*', 'Manifest `YNWebViewActivity`', '包内未直接暴露'),
    ('APM 探针（com.apm.*）', 'com.apm.*（209 类）', 'DEX 中引用 `libapminsighta.so`/`libapminsightb.so`', '包内未直接暴露'),
]
for a, b, c, d in ad_sdks:
    W('| %s | `%s` | %s | %s |' % (a, b, c, d))
W('')
W('### 7.2 归因 / 分析 / 推送 / 账号')
W('')
W('| SDK | 包名/前缀 | 证据 | 版本 |')
W('|---|---|---|---|')
attr = [
    ('Adjust', 'com.adjust.sdk.*（274 类）', 'Manifest `AdjustReferrerReceiver`、libsigner.so', '包内未直接暴露'),
    ('Firebase Analytics', 'com.google.firebase.analytics', 'analytics 插件、firebase-analytics.properties', '23.0.0'),
    ('Firebase Crashlytics', 'com.google.firebase.crashlytics', 'crashlytics 插件', '包内未直接暴露'),
    ('Firebase Cloud Messaging', 'com.google.firebase.messaging', 'messaging 插件、Manifest `MessagingService`', 'FCM client 17.2.0'),
    ('Firebase Remote Config', 'com.google.firebase.remoteconfig', 'remote-config 插件', '包内未直接暴露'),
    ('Firebase App Check', 'com.google.firebase.appcheck', 'app-check 插件、googleid/integrity', 'googleid 1.2.0 / integrity 1.4.0'),
    ('Yandex AppMetrica', 'io.appmetrica.*（2244 类）', 'DEX', '包内未直接暴露'),
    ('Google Play Services Ads / Auth / Location / Places / FIDO / Cronet', 'com.google.android.gms.*', 'play-services-*.properties', 'ads 25.4.0、auth 21.1.1、location 19.0.0、places-placereport 17.0.0、fido 21.0.0、cronet 18.1.1'),
    ('Google Play Billing', 'com.android.billingclient.api.*', 'Manifest `ProxyBillingActivity`、billing.properties', '9.1.0'),
    ('Google UMP（同意表单）', 'com.google.android.ump.*', 'user-messaging-platform.properties', '4.0.0'),
    ('AndroidX Privacy Sandbox Ads', 'androidx.privacysandbox.ads.*', 'META-INF/androidx.privacysandbox.ads_ads-adservices.version', '1.1.0-beta11'),
    ('Amazon Privacy Pass', 'com.amazon.privacypass.*', 'uses-library、permission ATTEST', '包内未直接暴露'),
    ('Play Core / App Set / Blockstore / Identity Credentials', 'com.google.android.play.core.*', 'play-services-appset/blockstore/identity-credentials.properties', 'appset 16.1.0 / blockstore 16.4.0 / identity-credentials 16.0.0-alpha08'),
]
for a, b, c, d in attr:
    W('| %s | `%s` | %s | %s |' % (a, b, c, d))
W('')
W('### 7.3 宿主 / 平台 / 工具链')
W('')
W('| SDK | 包名/前缀 | 证据 | 版本 |')
W('|---|---|---|---|')
plat = [
    ('Capacitor (Ionic)', 'com.getcapacitor.*', 'assets/capacitor.config.json、capacitor.plugins.json、cordova.js', 'Capacitor 5/6 系列（版本号未在包内直接标注）'),
    ('Pairip DRM', 'com.pairip.*（48 类）', 'Manifest `android:name=com.pairip.application.Application`、`LicenseActivity`', '包内未直接暴露'),
    ('Quack', 'com.koushikdutta.quack.*', 'libquack.so', '包内未直接暴露'),
    ('Kotlin stdlib / Coroutines', 'kotlin.* / kotlinx.coroutines.*', 'DEX、META-INF/kotlin-stdlib.kotlin_module', 'coroutines 1.10.2'),
    ('Jetpack Compose', 'androidx.compose.*', 'androidx.compose.*.version', 'runtime 1.7.0 / UI 1.2.1'),
    ('Material Components', 'com.google.android.material.*', 'com.google.android.material_material.version', '1.12.0'),
    ('Room / DataStore / WorkManager / Biometric / Browser / WebKit', 'androidx.*', 'META-INF/androidx.*.version', 'room 2.5.2 / datastore 1.1.7 / work 2.8.1 / biometric 1.1.0 / browser 1.8.0 / webkit 1.14.0'),
    ('Media3 / ExoPlayer', 'androidx.media3.*', 'androidx.media_media.version、exo_* 字符串资源', 'media 1.7.0'),
    ('OkHttp / Okio（AppLovin shadow 副本）', 'com.applovin.shadow.okhttp3.*', '根目录 com/applovin/shadow/okhttp3、META-INF/okhttp.kotlin_module', '包内未直接暴露'),
    ('Google Protobuf', 'com.google.protobuf.*', '根目录 google/protobuf/*.proto', '包内未直接暴露'),
    ('Google Play Review', 'com.google.android.play.core.review', 'review.properties', '2.0.2'),
    ('Firebase measurement / encoders / hsdp / core-common', 'com.google.android.gms.measurement.* / com.google.firebase.encoding.*', '*.properties', 'measurement 23.0.0 / encoders 17.0.0 / hsdp 2.0.1 / core-common 2.0.4'),
]
for a, b, c, d in plat:
    W('| %s | `%s` | %s | %s |' % (a, b, c, d))
W('')

# ---------------- 8. 依赖版本线索 ----------------
W('## 8. Gradle / 依赖版本线索')
W('')
W('本包未包含 Gradle 元数据（`gradle/` 目录、version catalog 均不在 AAR 合并产物中），但保留了 AAR 合并时注入的版本凭证文件，可直接还原依赖版本。')
W('')
W('### 8.1 Google / Firebase Play 库（`main/*.properties`）')
W('')
W('| 依赖 | 版本 | 依赖 | 版本 |')
W('|---|---|---|---|')
props = []
for f in sorted(glob.glob(R('main', '*.properties'))):
    txt = open(f, encoding='utf-8', errors='replace').read()
    m = re.search(r'version=([^\s]+)', txt)
    if m:
        props.append((os.path.basename(f)[:-11], m.group(1)))
half = (len(props) + 1) // 2
for i in range(half):
    a = props[i]
    b = props[i + half] if i + half < len(props) else ('', '')
    W('| `%s` | %s | %s | %s |' % (a[0], a[1], ('`%s`' % b[0]) if b[0] else '', b[1]))
W('')
W('### 8.2 AndroidX / 第三方 AndroidX（`main/META-INF/*.version`，共 101 个）')
W('')
W('| 依赖 | 版本 | 依赖 | 版本 |')
W('|---|---|---|---|')
vs = []
for f in sorted(glob.glob(R('main', 'META-INF', '*.version'))):
    v = open(f, encoding='utf-8', errors='replace').read().strip().split('\n')[0]
    if v.startswith('task '):
        continue
    vs.append((os.path.basename(f)[:-7], v))
half = (len(vs) + 1) // 2
for i in range(half):
    a = vs[i]
    b = vs[i + half] if i + half < len(vs) else ('', '')
    W('| `%s` | %s | %s | %s |' % (a[0], a[1], ('`%s`' % b[0]) if b[0] else '', b[1]))
W('')
W('### 8.3 AAR 模块名（`main/META-INF/*.kotlin_module`，含版本）')
W('')
W('| 模块 | 推断版本 |')
W('|---|---|')
for f in sorted(glob.glob(R('main', 'META-INF', '*.kotlin_module'))):
    n = os.path.basename(f)[:-len('.kotlin_module')]
    mm = re.search(r'(\d+_\d+_\d+)', n)
    W('| `%s` | %s |' % (n, mm.group(1).replace('_', '.') if mm else '未标注'))
W('')
W('### 8.4 其它构建痕迹')
W('')
W('| 文件 | 内容 |')
W('|---|---|')
W('| `main/META-INF/services/kotlinx.coroutines.CoroutineExceptionHandler` | 协程异常处理器 SPI |')
W('| `main/META-INF/services/kotlinx.coroutines.internal.MainDispatcherFactory` | 主调度器 SPI |')
W('| `main/META-INF/services/nt.g` | 第三方 SDK SPI（混淆名） |')
W('| `main/META-INF/services/ru.ok.tracer.manifest.TracerLiteManifest` | 性能追踪 SDK 入口 |')
W('| `main/META-INF/version-control-info.textproto` | `generate_error_reason: NO_SUPPORTED_VCS_FOUND` |')
W('| `main/androidsupportmultidexversion.txt` | `git.version=a1f28028ba4e22c11cfaffe0e37ae27be1eea0c3` |')
W('| `main/assets/dexopt/baseline.prof` / `.m` | R8 Baseline Profile |')
W('| `main/stamp-cert-sha256` | 签名证书 SHA-256 |')
W('')

# ---------------- 9. 本地化 ----------------
W('## 9. 本地化 / 语言 split')
W('')
loc_rows = []
for line in open(R('reports', 'locale_stats.txt'), encoding='utf-8'):
    m = re.match(r'^(\S+) \| (\d+) \| (\d+) \| (\d+) \| (\d+)$', line.strip())
    if m:
        loc_rows.append(m.groups())
names = {'ar': '阿拉伯语', 'de': '德语', 'en': '英语', 'es': '西班牙语', 'fr': '法语', 'hi': '印地语',
         'in': '印度尼西亚语', 'it': '意大利语', 'ja': '日语', 'ko': '韩语', 'my': '缅甸语',
         'pt': '葡萄牙语', 'ru': '俄语', 'th': '泰语', 'tr': '土耳其语', 'vi': '越南语', 'zh': '中文'}
W('| locale | 语言 | 字符串数 | 与英文相同（未翻译） | 已翻译 | 相对 en 缺失 key |')
W('|---|---|---|---|---|---|')
for lang, n, same, tr, miss in loc_rows:
    W('| `%s` | %s | %s | %s | %s | %s |' % (lang, names.get(lang, '—'), n, same, tr, miss))
W('')
W('**翻译完整性判定**')
W('')
W('- base APK 的 `resources.arsc` **只有 `default`（英文）locale**，共 2533 个 key；其余全部通过 17 个语言 split 分发。')
W('- 各语言 split 与英文相比，**只有 13–36 条字符串保持英文原样，300+ 条为真实翻译**（如 `abc_action_bar_home_description = 瀏覽首頁`、`abc_activity_chooser_view_see_all = 查看全部`）→ 翻译由翻译团队实际完成，不是机器占位。')
W('- **但存在成片缺失**：每个非 en locale 相对 `values-en` 缺失 32–65 个 key，缺失项集中于 `monetization_ads_*`（AdMob 的 instream / rewarded / tools 广告 UI 文案）与 `drawable-en` 专属 drawable。')
W('- 结论：**属于"部分翻译"**。系统/框架文案（AndroidX、Material、Media3、指纹、屏幕朗读）已随语言 split 本地化；**广告相关的激励视频/插屏/落地页文案仅提供英文版**，其他语言运行时按 Android 资源回退规则命中 `values-en`，用户看到英文广告文案。')
W('- `zh` 资源使用**繁体中文**（`瀏覽首頁`、`查看全部`、`主動畫面`），说明中文走的是 `zh-rTW`/`zh-rHK` 一路翻译资源而非简体。')
W('- 另有 `config.xxhdpi.apk`（密度 split，含 `res/drawable-anydpi-v21/` 下的 Chartboost 占位图标、Media3 `exo_*` 图标）与 `config.arm64_v8a.apk`（ABI split）。')
W('')

# ---------------- 10. assets ----------------
W('## 10. assets 资源清单')
W('')
W('| 条目 | 大小 | 归属/用途 |')
W('|---|---|---|')
assets_desc = {
    'public': ('Capacitor WebView 网页应用（游戏本体：index.html / src / screens / services / vendor / cordova.js）', '9,946,244 B'),
    'audience_network': ('Meta Audience Network 动态加载 dex（2 个 dex）', '5,294,676 B'),
    'iads': ('IAA 广告 SDK 资源（7 文件）', '1,495,614 B'),
    'template': ('广告模板资源（12 文件）', '124,373 B'),
    'sdk_core.min.js': ('广告聚合核心 JS', '270,359 B'),
    'mobilefuse': ('MobileFuse SDK 资源（10 文件）', '101,968 B'),
    'ad-viewer': ('OpenWrap/OMS 广告查看器', '112,024 B'),
    'dtb-m.js': ('广告竞价/展示脚本', '82,880 B'),
    'omsdk-v1.js': ('Open Measurement SDK', '49,723 B'),
    'native-bridge.js': ('原生桥（WebView ↔ Native 广告）', '53,118 B'),
    'ia_mraid_bridge.txt': ('MRAID bridge 描述文件', '28,630 B'),
    'mbridge_download_dialog_view.xml': ('Mbridge 下载弹窗布局', '25,224 B'),
    'mraid3.js': ('MRAID v3', '34,522 B'),
    'mraid.js': ('MRAID v1', '14,400 B'),
    'mraid-bridge.js': ('MRAID bridge', '7,969 B'),
    'com.moloco.sdk.xenoss.sdkdevkit.mraid.js': ('Moloco Xenoss MRAID', '17,240 B'),
    'aps-mraid.js': ('Amazon APS MRAID', '11,529 B'),
    'pob_mraid.js': ('PubMatic OpenWrap MRAID', '30,449 B'),
    'openwrapsdk.js': ('PubMatic OpenWrap SDK', '4,445 B'),
    'ad.html': ('广告容器页', '16,164 B'),
    'dsa_page.html': ('广告 DSA 页面', '13,200 B'),
    'fyb_static_endcard_tmpl.html': ('Fyber 静态 endcard 模板', '3,350 B'),
    'fyb_iframe_endcard_tmpl.html': ('Fyber iframe endcard 模板', '520 B'),
    'android_bridge.js': ('Android JS 桥', '10,422 B'),
    'ui.js': ('UI 脚本', '4,073 B'),
    'dic': ('字典/映射数据（加密样式字节）', '4,016 B'),
    'rv_binddatas.xml': ('RuntimeView 布局数据', '2,072 B'),
    'aps_mobile_client_config.json': ('Amazon APS 客户端配置（采样率/超时指标）', '391 B'),
    'bm_networks': ('BidMachine 广告网络配置（gam.bmnetwork / gam_dynamic.bmnetwork）', '228 B'),
    'capacitor.config.json': ('Capacitor 配置', '505 B'),
    'capacitor.plugins.json': ('Capacitor 插件清单', '1,287 B'),
    'dexopt': ('Baseline Profile', '9,209 B'),
    'PubMatic_Logo.svg': ('PubMatic logo', '3,515 B'),
    'pob_info_button.svg': ('PubMatic OpenWrap info 按钮', '334 B'),
    'pob_person_button.svg': ('PubMatic OpenWrap person 按钮', '643 B'),
    'favicon.ico': ('空文件', '0 B'),
    'ia_js_load_monitor.txt': ('IAA JS 加载监控配置', '968 B'),
}
for name in sorted(os.listdir(R('main', 'assets'))):
    p = R('main', 'assets', name)
    if os.path.isdir(p):
        sz = sum(os.path.getsize(os.path.join(r, f)) for r, _, fs in os.walk(p) for f in fs)
        n = sum(len(fs) for _, _, fs in os.walk(p))
    else:
        sz = os.path.getsize(p)
        n = 1
    d, dsz = assets_desc.get(name, ('—', ''))
    W('| `%s` | %s | %s |' % (name, '{:,} B'.format(sz) if not dsz else dsz, d))
W('')
W('### 10.1 APK 根级非 `res/` 目录（第三方 SDK 直接写入 APK 根）')
W('')
W('| 路径 | 说明 |')
W('|---|---|')
W('| `com/applovin/shadow/okhttp3/` | AppLovin 对 OkHttp3 的**重定位（shadow）打包**，避免与宿主 OkHttp 冲突 |')
W('| `google/protobuf/*.proto` | Protobuf 描述文件（Firebase/Play 用） |')
W('| `kotlin/**/builtins/` | Kotlin 内建函数字节码 |')
W('| `okhttp3/internal/publicsuffix/` | OkHttp 公共后缀表 |')
W('| `org/apache/cordova/allowlist/` | Cordova 兼容层白名单（Capacitor 保留） |')
W('| `src/google/protobuf/` | Protobuf 运行时源映射 |')
W('| `explorestack/protobuf/` | 第三方 protobuf fork（归因/竞价） |')
W('')

# ---------------- 11. 结论 ----------------
W('## 11. 结论要点')
W('')
W('1. **宿主形态**：Capacitor（Ionic）WebView 壳，非 Unity/il2cpp。base APK 无 `lib/`，游戏逻辑全在 `assets/public/`（10 MB 网页应用），保留 `cordova.js`/`cordova_plugins.js` 说明由 Cordova 迁移而来。')
W('2. **打包**：AAB→bundletool 拆分（`requiredSplitTypes=base__abi,base__density`），仅 arm64-v8a + xxhdpi；8 个 dex（multidex）+ Baseline Profile；release 构建（无 debuggable）。')
W('3. **DRM**：Application 入口被 `com.pairip.application.Application` 替换，配 `LicenseActivity` 做授权校验。')
W('4. **广告层极重**：25+ 家广告/变现 SDK 并存（AppLovin MAX、AdMob、ironSource/UnityAds、Chartboost、InMobi、Moloco、HyprMX、PubMatic、Pangle、Mintegral、Fyber、Smaato、BidMachine、MobileFuse、Bigo、Maio、5corp、PubNative、Ogury、Audience Network…），DEX 中 `com.google.*`(6534)、`com/bytedance.*`(3664)、`com/mbridge.*`(3503)、`com/ironsource.*`(3201) 类计数最高。')
W('5. **12 个原生 .so 全部来自第三方 SDK**（AppLovin、Pangle×6、Adjust signer、Quack、APM×2、DataStore），无游戏引擎库。')
W('6. **归因与合规**：Adjust（exported receiver + libsigner.so）、Play Integrity/App Check、Privacy Sandbox（ACCESS_ADSERVICES_* + androidx.privacysandbox.ads 1.1.0-beta11）、Amazon Privacy Pass（ATTEST）、Google UMP 4.0.0。')
W('7. **权限面克制**：无相机/麦克风/位置/通讯录；敏感面集中在广告 ID、通知、生物识别、开机启动。')
W('8. **本地化部分完成**：17 语言 split，真翻译覆盖率约 95%，但 AdMob `monetization_ads_*` 文案仅存在于 `values-en`，其它语言回退显示英文；中文为繁体。')
W('')
W('---')
W('')
W('*本报告由 `tools/axml.py` / `tools/dex.py` / `tools/arsc.py` / `tools/dexconst.py` 对解包内容直接解析生成；解码后的清单见 `reports/AndroidManifest.decoded.xml`（828 行），结构化数据见 `reports/manifest.json`。*')

os.makedirs(R('reports'), exist_ok=True)
open(R('reports', 'H-android-host.md'), 'w', encoding='utf-8').write('\n'.join(out) + '\n')
print('written reports/H-android-host.md lines=%d' % len(out))

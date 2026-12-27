# C. 渲染架构 / 场景层级 / UI 框架 / 性能优化

分析对象：`/Users/gary/Documents/deepseek-harness/default-workspace/irl/main/assets/public`。源码为 Capacitor WebView 内的 PixiJS v8 风格 2D 游戏；原文件几乎全部压成单行，本文用反混淆后的函数名、字段名、字符串与数值交叉核实。大文件采用 `grep -o`、Python 正则、分段抽取及 Prettier 格式化副本定位，没有把压缩源码当作可读架构文档。

## 0. 核心结论

1. **渲染只有一套 Pixi 应用**：`scene/core.js` 创建并管理 `ig.app`；各场景只往固定的 `ig.layers` 中画图元。DOM 负责 HUD、卡片、标签页、弹窗、导航、飘字与训练过场，不承担世界坐标绘制。
2. **“场景”是数据驱动的舞台**：`OCG.registerTier` 把等级绑定到 `OCG.registerScene` 的渲染函数集，再由 `OCG.sceneOf(tier)` 取当前场景。`venue` 是主题公园/发射基地，`chip` 是芯片/GPU 流水线，后续还有 `board`、`rack`、`row`、`hall` 与量子/工艺变体。
3. **必须先区分运行时与源码树**：当前 `index.html` 静态加载的是 `scene/launch.js` 的 `venue` 注册、`scene/chip.js`，以及 `tiers/chip.js`、`chips.js`、`net.js`、`chips-board.js`。`scene/venue.js`、旧 `scene/hall.js/row.js/board.js`、`tiers/board.js`、`rack.js`、`hall.js`、`row.js`、`process.js`、`qtwists.js`、`quantum.js` 不在本 APK 的 `index.html` 引用列表内，应列为源码树中的备用/后续版本，不能写成当前已激活。
4. **主要优化是“少重建、少分配、少调用 draw call”**：静态矢量层烘焙为纹理，`GraphicsContext` 按结构复用，粒子使用预分配 `PIXI.Particle` 池，固定粒子层用 `ParticleContainer`，部分热路径打补丁到 Pixi 内部，DOM 文本做差量写入。
5. **性能治理分两层**：`main.js + config.js` 决定初始画质并在启动后做一次低/高档纠正；`power.js` 的 `Qm` 再做持续的电源、热、帧率与分辨率调度。`ZOOM.quality.low/high.renderFps` 通过 `power.js` 的 `Lv()` 间接生效，并与自适应 `Qm.target` 一起决定渲染节流，不能笼统写成“只声明未使用”。

---

## 1. 启动顺序与模块边界

### 1.1 脚本装配

`index.html` 中与渲染相关的加载顺序：

```text
vendor/pixi.min.js
vendor/unsafe-eval.min.js
vendor/oc-native.js
config.js → registry.js
src/scene/core.js → draw.js → chip.js → launch.js → agents.js → frame.js → fx.js
src/ui/dom.js → tabs.js → cards.js → feedback.js → moments.js → strip.js → jobs.js → hud.js → nav.js → toast.js → popups.js → dev.js
src/sim.js → src/game.js（业务模拟/状态）
src/tiers/chip.js → chips.js → net.js → chips-board.js
src/sfx.js → train-cine.js
src/main.js
```

`config.js` 先提供 `ZOOM`；`registry.js` 只建立注册表，不创建对象；`core.js` 开始就需要 `ZOOM.quality.high`；`main.js` 最后接管固定步长模拟、rAF 与性能探针。
`src/power.js` 虽不在本子系统文件清单里，但它在 `main.js` 之前已提供全局 `Qm/Lv/Sv/Km`，直接决定画质是否降级到省电档、热档、DPR 与目标帧率，因此本文在相关处一并说明。

### 1.2 源码规模与职责

| 文件 | 格式化后规模/形态 | 实际职责 |
|---|---:|---|
| `src/scene/core.js` | 渲染中枢 | Pixi Application、图层、调色板变量、程序化图集、缩放滚动、静态缓存、GraphicsContext 池、场景切换 |
| `src/scene/draw.js` | 矢量工具 | `station(name, rect, box)`、虚线/折线/弧线/扇形、瓶口高亮、白条、TilingSprite 流纹 |
| `src/scene/chip.js` | 大型场景 | 芯片/GPU 工厂：几何 `Ix`、布局 `Ox/Px`、静态绘制 `Ew`、动态 `Fw`、箭线/粒子/热与瓶颈 |
| `src/scene/launch.js` | 约 6,338 行、93 个函数 | **当前被 index 加载的 `venue`**：火箭/发射基地、园区/仓储/矿区等多主题站点 |
| `src/scene/venue.js` | 约 9,851 行、206 个函数 | 另一版大型 `venue`：艺术公园、舞台、体育场、水滑梯、柜位/观众/座位/角色动画；会覆盖同名注册 |
| `src/scene/agents.js` | 实例系统 | 请求/Token/服务/产出/拒绝/掉落六类 agent，金币、火花、热粒子、弧长路径与对象池 |
| `src/scene/frame.js` | 帧管线 | 标准/own 场景两条更新渲染路径、事件抽稀、迟滞、flush 顺序、错误恢复 |
| `src/scene/fx.js` | 特效状态机 | 建造/解锁/弹出、扫描线、闪光、相机拉远、截图缩放转场、peek 预览 |
| `src/scene/hall.js`、`row.js`、`board.js` | 旧大型场景 | 未在 index 加载；分别对应 HALL 能源/多排柜、ROW 四柜、旧 BOARD 多插槽渲染 |
| `src/tiers/chip.js` | 关卡配置 | 注册 tier 1，设置 `OCG.VENUE=true`，把卡片槽映射到 venue stage |
| `src/tiers/chips.js` | 阶梯重写 | `OCG.CHIPS`、档次合并/重标定、动态注册多个 venue/chip tier、外观切换与迁移 |
| `src/tiers/chips-board.js` | 独立 Pixi 覆盖场景 | “BROWSER”城市/机柜地图、节点选关、数据包动画、硬件迁移过场、接管 `WI` |
| `src/tiers/net.js` | 进度/网络数据 | 节点、认证、安装、收益倍率缓存 `netFx` 与地图几何数据 |
| `src/tiers/board.js` + `board/sim.js` + `board/ui.js` | 完整 BOARD 模式 | 新 GPU 插槽模拟/公式与 UI；等 `OCBoard.sceneReady && OCBoard.uiReady` 双闸后替换 tier 2 场景 |
| `src/tiers/rack.js` | 自包含 RACK 模式 | 多 sled、NVLink/TOR/InfiniBand、热/拥塞模拟与渲染，`window.__rack` |
| `src/tiers/hall.js` | 自包含 HALL 模式 | 昼夜电价、PPA、太阳能、电池、PUE、多机柜商业模拟 |
| `src/tiers/row.js` + `row/sim.js` | 完整 ROW 模式 | 四柜一行、调度/路由/KV 复用、延迟与布局 |
| `src/tiers/quantum.js`、`process.js`、`qtwists.js` | 扩展层 | 量子阶梯数据、工艺变体、继承基础场景的专用渲染变体 |
| `src/pixi-perf.js` | 运行时补丁 | 粒子缓冲快速生成器、shader 同步函数缓存 |
| `src/sfx.js` | WebAudio | 15 种程序化音色、循环 BGM、语音/冷却、触觉、事件桥 |
| `src/train-cine.js` | 独立 Canvas 过场 | 原生 DOM + 2D Canvas 的 “FOUNDING” 训练/转生动画，不是 Pixi 场景 |
| `src/ui/*.js` | 12 个 DOM 模块 | 见第 7 节；负责所有可点击/可读界面与反馈 |
| `vendor/oc-native.js` | 约 110 KB | Capacitor 运行时与广告/商店/推送/崩溃等原生插件 facade；**无绘制代码** |

---

## 2. Pixi 应用、图层与坐标系统

### 2.1 初始化

`scene/core.js` 的 `Lg()` 执行：

```js
app = new PIXI.Application();
await app.init({
  resizeTo: document.querySelector('#sim'),
  background: '#000000',
  antialias: Q.name === 'high',
  resolution: Math.min(window.devicePixelRatio || 1, Q.dpr),
  autoDensity: true,
  autoStart: false,
  preference: 'webgl',
});
```

- `autoStart:false`：渲染由 `frame.js` 的 `WI()` 明确调用 `app.render()`；打开全屏地图时由 `chips-board.js` 自己调用。
- `preference:'webgl'`：明确优先 WebGL；`unsafe-eval.min.js` 是 Pixi 某些 shader 路径所需的前置依赖。
- `antialias` 仅在 `high` 开启；低画质关 AA 并限制 DPR=1.5。
- `power.js` 的 `Km()` 可在热/省电档进一步把有效 DPR 压到 `min(devicePixelRatio, Q.dpr, 1.5 或 1.25)`，并 `renderer.resize(..., 新DPR)`、置 `cacheDirty=true`；因此物理分辨率不固定等于初始配置。
- canvas 被插入 `#sim`（`prepend`），DOM 的 `#callouts/#fxl` 覆盖其上。
- 尺寸由 `ResizeObserver` 驱动，`zg()` 同时更新 renderer、世界变换、DOM 标注层尺寸与 `--ts`。

### 2.2 舞台层级（由后到前）

顶层 `app.stage`：

```text
bgGrid  (TilingSprite, 32×32 网格，tint=ink-3，alpha=0.07)
world   (Container；scale=l，position.x=ox)
└─ scene (Container；由当前场景绘制)
   ├─ static     静态站点/背景图形
   ├─ mov        仍参与 z 排序或脉冲动画的站点
   ├─ flow       TilingSprite 流纹（滚动 tilePosition）
   ├─ tiles      ParticleContainer：led/小砖块粒子（池 _g，900）
   ├─ dyn        动态 Graphics：风扇、闸门、柱状条、热覆盖、选中框
   ├─ fx         扫描线、闪光轮廓、rig 高亮等特效 Graphics/Sprite
   ├─ dots       ParticleContainer：人员/客人/ride 点（池 Tg，1600）
   ├─ shadeBox   ParticleContainer：阴影/遮罩粒子（池 Fg，400）
   ├─ shadeMask  Graphics；作为 shadeBox 的 mask
   ├─ props      ParticleContainer：装饰/浮具（池 Og，600）
   ├─ over       顶层进度、环、点击提示 Graphics
   ├─ pin        场景内 pin 标记层（pin 另配合 DOM #pinco）
   ├─ glow       ParticleContainer，blendMode='add'：火花/金币光（池 XP，150）
   └─ snap       peek/zoom 转场截图 Sprite
```

`peekG` 在需要时插在 `app.stage` 索引 1（`bgGrid` 后、`world` 前）。`chips-board` 打开时把另一棵 `root/cam` 直接追加到 `app.stage` 末尾，同时隐藏 `ig.world`、`ig.layers.pin` 与 DOM callouts。

> 注意：旧的 `scene/hall.js/row.js/board.js` 通过场景对象的 `draw/dynamic` 回调向外层 `ig.layers` 添加子节点；因此 `sceneOf(tier)` 返回的对象提供的是“如何填充这组固定层”，不是每个场景各自创建一个 Application。

### 2.3 逻辑坐标、固定宽度与 DPR

- `ZOOM.refW=380`、`ZOOM.refH=420` 是设计基准。
- `zg()` 计算 `l = max(0.1, min(clientW/380, clientH/420))`。
- `fixedW`（venue）强制逻辑宽度 `W=380`，水平居中留黑 `ox=(clientW−W*l)/2`；普通 chip 场景取 `W=clientW/l`、`H=clientH/l`。
- `world.scale=l`、`world.position=(ox,0)`；纵向滚动不是改世界 `y` 后逐节点重排，而是惯性滚动值经 `Ug()` 作用于场景 pivot/position，再同步 DOM overlay 的 2D `transform` 与 `--ts`。
- `geo(W,H,ts)` 中 `ts=clamp(0.98/l, 1, 1.3)`，为缩放预留线宽/细节补偿。
- 场景缓存与转场截图都在逻辑坐标下生成，再受渲染器 DPR 影响。

### 2.4 CSS 调色板是唯一色源

`core.js` 从 `:root` 的 CSS 自定义属性读取：`--req --tok --out --rej --pow --cool --hot --mem --permit --ink --ink-2 --ink-3 --ink-4 --teal --line --line-2 --line-3 --panel --new`，转成 Pixi 用的十六进制与粒子的字节序颜色（`yg`）。`Cg/Sg/kg` 等包装在读值未变时不写 tint/alpha/width，避免每帧触发 Graphics 脏标记。动态绘制中也有兜底色，如 `road: 2500920`、`line-3: 3818576`，由主题解析 `A(name, fallback)` 取色（源码以十进制存）。

---

## 3. 场景插件协议、静态绘制与缓存

### 3.1 注册表

`registry.js` 暴露 `OCG.registerTier(n, def)`、`OCG.registerScene(id, obj)`、`OCG.registerTab`、`OCG.registerCard`。

- tier 保存 `def`（数值/文案/单位/卡片）与 `scene`、`tabs`、`twist`、`spec`、`jobs`、`statuses`、`scale`、`chip` 等。
- `OCG.sceneOf(tier)` 解析 `tier.scene` 的字符串或对象，缺省回退 `OCG.scenes.chip`。
- `tierTabs` 按 tier 缓存，允许 tier 增删 tab。
- 场景实现常见键：`geo`、`layout`、`draw`、`dynamic`、`flows`、`callouts`、`updateCallouts`、`anchor`、`leadAt/leadRib`、`arrive`、`frame`、`frame` 之外的 `snapRect/landRect/landRects`、`seed/feedback`。`own:true` 表示自己合并模拟/绘制步进，`fixedW:true` 表示固定 380 逻辑宽。

### 3.2 `draw.js` 与站点机制

- `station(name, rect, box)` 创建 `PIXI.Container + PIXI.Graphics`，把 pivot/position 设在矩形底边中心，记录 `_rect/_box/_art/_ghost`，注册到 `ig.stationC[name]`，便于相机、坐标锚点与 DOM 引导线定位。
- 站点默认画进 `static`；若其 key 在 pop/pulse/keyState 等状态中，`pC()` 会将它移到 `mov` 并按 `ig.stationOrder` 排序。这就是“静态层烘焙 + 少量活动站点前置”的混合策略。
- Ghost 绘制 `MI()`：真实图形 alpha 降到 `ZOOM.ghostA=.2`，虚线轮廓 alpha 为 `ghostLineA=.5`。
- `mI` 折线、`gI` 以约 `0.12 rad` 步长采样圆弧、`xI` 任意间距虚线、`wI/TI` 矩形虚线（间距 4/3）、`yI` 五叶风扇曲线。
- `BI` 用 `TilingSprite` 表示流动，记录在 `ig.flows`，其 `tilePosition` 每帧按速度推进；`Ag` 根据目标圆度选择 `tileR[8]` 的细节档。
- `ZI` 画瓶颈热区：面积大于 6000 时自动降到 `alpha=.08,width=1.5`，否则 `.3,width=2`，避免大面积叠色。`jI` 是白 tint Sprite 动态条。

### 3.3 静态层 `cacheAsTexture`

`Qg()` 在 `cacheDirty` 时把 `static` 容器整体烘为纹理：

```text
res = max(1, min(4,
        renderer.resolution * k * max(1, camZ),
        4000 / (jg() + 16),
        4000 / (W + 16)))
static.cacheAsTexture({ resolution: res, antialias: true })
```

- 纹理像素总量近似受 4000 上限约束，同时随 DPR 与相机缩放增加采样，最大 4×。
- 已缓存时若新旧分辨率差 `<0.02` 只 `updateCacheTexture()`，否则重建。
- 缩放转场/相机拉远（`zoomCam`）期间取消缓存，使用源矢量层，防止高倍纹理失真；结束后重烘。
- 重建由 `cacheDirty` 显式触发：购买/展开/主题/大小/画质变化、动态样式迁移等。失败仅 `console.warn('cacheAsTexture failed', el)`，不致命。
- 这使 venue 的海量过山车/轨道/座位/柜台路径只需一次栅格化；每帧仍在动的对象放到 `mov/dyn/fx`，不会被烘死。

### 3.4 `GraphicsContext` 结构复用池

重建场景时不是无脑 new 全部 Graphics：

1. `aC()` 在清空旧树前按确定性序列化签名字典收集旧 `GraphicsContext`。
2. `cC()` 清空 `static/mov/flow/dyn/over/...`，移除并销毁闲置子节点，清空 tile 池，调用场景 `draw → dynamic → flows`。
3. 新 Graphics 通过 `iC()` 查 `Map Jw`；结构签名命中则直接复用旧 context。
4. `sC()` 销毁本轮未复用的 context。

签名关注 actions、路径点、fill/stroke 的结构、几何变换、纹理空间等；颜色、alpha、矩阵显示参数、fill 规则、线宽、对齐、miter/cap/join、pixelLine 等表现属性不参与键。也就是说复用“形状骨架实例”，而不是盲目复用整个显示对象。此池服务于静止/低频重建的 Graphics，热路径的动态条仍可能每轮 new，属于进一步可优化点。

### 3.5 程序化图集与贴图复用

`Hg()` 只创建一个 `256×192` Canvas atlas，经 `PIXI.Texture.from(canvas)` 切子纹理：

| 区域（自上而下/左到右） | 子纹理 | 用途 |
|---|---|---|
| `(0,0)` 32×32 | `mg.dot` | 通用圆点、人员、数据包、地图节点粒子（UV 静态） |
| `(32,0)` | `mg.tile` | 圆角小方块/流纹基元 |
| `(64,0)` | `mg.coin` | 金币/火花 glow |
| `(96,0)` | `mg.spark` | 短线火花 |
| `(128,0)` 64×64 | `mg.soft` | 柔光、热量、柔粒子、量子路径 |
| `(192,0)` | `mg.bead` | 小珠/刻度 |
| `(224,0)` | `mg.led` | LED |
| `(2,38)` 12×12 | `mg.bar` | 短条 |
| `(32,32)` | `mg.guest` | 客人 |
| `(x*32,128)` ×8 | `mg.rider[0..7]` | 客人/乘坐角色的逐帧外形变体 |
| `(x*32,64)` ×8 | `mg.tileR[0..7]` | 圆角半径 `.5,1,1.5,2,2.5,3,4,5` 的圆角方砖，供 LOD |
| `(x*32,96 / 160)` | `mg.props[...]` | candy/cone/cup/popcorn/snack/hat/balloon/photo/glow/horn 等装饰；共 8 列两行 |

另有 Canvas 纹理：`dashV` 4×16、`dashH` 16×4、`lanes` 16×8、`blobV` 16×32、`air` 8×32、`grid` 32×32、惰性生成的 `mood` 128×128。所有小粒子共享纹理图集，减少纹理绑定和内存；颜色主要靠 per-particle tint/vertex color。

---

## 4. 帧管线、粒子与动画

### 4.1 `frame.js` 的两条路径

**标准场景**（chip、board、rack 等）`WI(t)`：

1. 视觉 `dt` 限幅；由模拟 drop/admit 速率做 EMA 得 `ig.reqRate/tokRate`。
2. 用四档阈值与迟滞决定请求、服务 spawn 档位：升档等待约 `0.6s`，降档等待约 `2.5s`，避免负载抖动造成粒子忽多忽少。
3. 单帧事件抽稀：admission 最多约 12 个、drop/reject 另有上限，超额攒入 pending；token 分裂累计携带，避免爆发时每帧创建成千上万 agent。
4. `zS/$S` 生成请求/服务，`nI` 让现有个体沿弧长路径前进；`rI/fI` 更新金币和火花，`dI` 更新热光，`aV/lV` 更新砖块/LED，`DI` 更新强调脉冲。
5. 流纹：`flow.tilePosition += speed*dt*motion`，reduced-motion 时约乘 `.4`。
6. `SC.frame(t, a, S)` 调当前场景自己的动态钩子；扫描 agent 生命周期；按固定顺序 `flush` 粒子容器；`Qg()` 检查静态缓存；`app.render()`。
7. 记录 `msUpd`（更新/flush）与 `msRen`（Pixi render）的 EMA，系数 `.05`。

**own 场景**（venue）`eV(t)`：

- `dt` clamp 到 `[1/240, 0.1]`；动画时间 clamp 到 `[0,0.5]`。
- 场景把模拟推进与视觉更新合并在自己的 `ul/frame` 中，减少一次模拟数组遍历；随后同样 `cV` 动画、agents、coins、flows、`DI`、场景 frame、扫描、`sortY`、flush、缓存与 render。
- 因此 venue 的粒子运动与园区客人/演出模拟可共享状态，但固定步长插值与标准路径不同，视觉平滑依赖外部主循环与自身累积步进。

错误处理 `EI`：限频每 1s 把最近异常记到 `oc.lastFrameErr`，并 `KS` 清 agent、`wC` 重置速率基线、`cC` 重建场景、`Qg` 恢复缓存，尝试从单帧崩溃自愈。

### 4.2 粒子池

`Rg` 是通用固定容量池，构造时一次 new 出 `capacity` 个 `PIXI.Particle` 放入 `free` 栈：

- `get(texture?)`：pop 空闲项，赋 `_i` 并 push 到 `particleChildren`；返回 `null` 表示耗尽，调用方必须容错丢粒子。
- `put()`：与数组末尾 swap-remove 后归栈，O(1)，无逐帧 GC。
- `flush()`：仅 `dirty` 或纹理集合变化才调用 `pc.update()`；静态 UV 池记录纹理版本，避免重复上传顶点。
- `sortY`：可选的按 y 插入排序，venue 重叠角色使用。

| 池 | 容器 | 容量 | 用途 |
|---|---|---:|---|
| `_g` | tiles | 900 | LED、柜台/砖块、圆形/圆角小砖 |
| `Tg` | dots | `ZOOM.quality.high.dotCap = 1600` | 客人、rider、数据点 |
| `Og` | props | 600 | 浮具、装饰物，可 sortY |
| `Fg` | shadeBox | 400 | 阴影块，受 shadeMask 裁切 |
| `XP` | glow | `ZOOM.quality.high.glowCap = 150` | 加法混合的 coin/soft 火花 |

另有权重较小的直接池：agent 记录池 `QS`、glow 记录池 `HS` 等。`class Rg` 容量写死为 `quality.high.*`，所以切到 `low` **不会**缩小已分配的 Pixi particle 池；仅限制模拟 agent 数量与生成速率。

### 4.3 Agent 类型与视觉速率

| kind | 语义 | 速度/缩放关键值 | 行为 |
|---:|---|---|---|
| 1 | 请求/客人 | `reqSpeed=112`，缩放 `reqScale=.34`，±8% 抖动 | 入门/闸机/路径→分叉或拒绝 |
| 2 | Token/有效流 | `tokSpeed=104`，缩放 `.23` | 分裂最多 5 路，`splitAcc` 累积余数 |
| 3 | 服务/入座 | `svcSpeed=96`，±6% 抖动，缩放约为 `.34*.85` | 占柜/入座，完成后转产出 |
| 4 | 产出/付款 | `outSpeed=138`，缩放 `.25` | 沿输出路径落点后调用场景 `arrive` |
| 5 | 拒绝弹道 | `rejSpeed=62` | 反向/抛出，快速淡出销毁 |
| 6 | 掉落 | 路径决定 | 通用 drop |

视觉常量集中在 `ZOOM.vis`：`coinSpeed=120`、`outSpeed=138`、`reqSpeed=112`、`svcSpeed=96`、`tokSpeed=104`、`rejSpeed=62`、`reqScale=.34`、`tokScale=.23`、`outScale=.25`。agent 沿预计算弧长数组匀速推进；Sprite 沿速度方向拉伸，上限 `1.8×`；端点淡出避免突现。

金币使用 `XP` 与 `HS`，由累加器 `sI` 合并发放：`rI` 每次 drain `ceil(sI/6)`，金币冷却 high `.16s` / low `.28s`；登录落地火花 low 5/high 10、乘二后上限给反馈。热量粒子数由 `Q.heat * clamp((tempC−66)/16,0,1) * (throttled?1.5:1)` 决定，low 每档 2，high 每档 6，低热时完全为零。

### 4.4 `fx.js` 动画状态机

| 效果 | 参数/算法 |
|---|---|
| 建造/解锁入场 | 每站点 `p` 进度在 `buildInSec=.7` 或 `unlockInSec=.95` 内推进；ghost alpha 回到 1、scaleY 由 `.5→1`、轻微 overshoot `1+0.1sin` |
| 弹出反馈 | `popSec=.32`，scale 约 +.06 脉冲；`gpulse` ghost 闪烁约 1.3s |
| 扫描线 | 白 tint 青绿 Sprite，高 `1.5`，自站点底部扫过，alpha `0.9*(1−t)` |
| Flash/rig 高亮 | `fx` 层轮廓/菱形；rig 标记用 teal alpha `.12`、stroke `2.6`，约 1.4s 闪烁并缩放；新标记会取消旧动画 |
| 相机拉远 | `ig.cam` 约从 `1.07→1`，`.9s` ease-out；`zoom.pullSec=1.5` |
| 静态快照 | `uV` 暂时隐藏 dots/props/over/glow/fx/snap，`generateTexture` 当前场景矩形，分辨率 `min(2, renderer.res*k)`，再恢复 visible |
| 跨 tier 缩放 | `fV` 取新旧快照，未被拥有的列覆盖黑色 slot（`slotDark=.86`），错峰 `stagger=.22` 最大 `.9`，slots 淡入/淡出 `slotSec=.35`；相机按 `z0^(1-ease)` 拉远，旧图前 30% 淡出、新图 55% 后淡入；完成销毁纹理并触发 `hI('col0')` 火花；同时切 `aria-busy` |
| Peek 预览 | 下一 tier 完成度驱动 `peekK`；上升 `.4/s`、下降 `1.5/s`，物理滞留死区 `.15px`；`peekG` 画框 + DOM `#peekLbl` + 空槽 |

`vfx` 本身不创建常驻每帧分配的对象；flash/snapshot 等有显式 destroy/回收。`reduced-motion (nF)` 会压低流动速度、关闭炫动、缩短过场，但它与画质 `low` 是两个独立维度。

---

## 5. Chip 场景与 Tiers：从流水线到产品阶梯

### 5.1 `scene/chip.js`：矢量芯片/GPU 工厂

**几何与分支**

- `Ix(W,H,ts)` 返回外层宽高、左右列边、顶部 bill、PSU band、队列 `q`、splitY、tok、bucket、funnel、users、clock、memc、cool 等矩形/坐标。设计基准 380×420；左右列宽 `clamp(round(W*.165),58,78)`。
- 调色/风格来自 `OCG.procLook(tier)`（工艺覆盖）或内置 `ux`（`gen`、冷却 `air/liquid/cryo/dilution/vacuum`、相位数等）。`Mx` 为图案/配色。
- `Ox` 自适应列数 2..4、行数 3..8（上限 12..16），最大化 `min(tw,th)*sqrt(h/16)`；`Lx` 画卡带 die 网格或 GPU board；`Px` 计算单位槽位、门槽数、3 台终端（phone/laptop/phone）、2 或 4 个风扇、列坐标等。

**站点顺序**（后到前按名称）：

```text
bg → power → cooling → clock → memc → core
→ col0..colN（每个计算单元）
→ mem0..（对应显存）
→ source → gate → tok → profit
```

部分 GPU/变体没有独立 `memc`，Token 宽度收窄到中心 `±34`。队列 `q` 是 gate 内 1..4 列、每列可多行的小槽格；`cw=12`，要求间距至少 4.5；bucket/funnel 把 users→die 的流分开。

**静态 `Ew`**

矢量绘制背景与 mood 径向光、电源线、散热片/风扇/空气/液冷/低温/稀释/真空管线、clock/mem 区、core 总线/分叉/虚线；每列 GPU 板或芯片卡及 die 图案、金色触点、显存小板、终端 laptop/phone、漏斗、闸门、token 槽、profit 柜与 ghost。`stationOrder` 明确排序；`Gx` 是带圆角的 tile 砖纹，可复用路径。

**动态 `Fw`**

- `_g` 池按单元发出 `tile/tileR/led/bead/bar`，画砖格进度、pips、队列点。
- 动态 Graphics：闸门开合、PSU/热条、风扇 `yI` 旋转、过载 hot/rgb/reject 覆盖、`ZI` 瓶颈强调、选中框 `selG`。
- `jI`/白 Sprite 画高亮条、来源脉冲与设备闪烁；`devFlash` 为 Float32 记录设备反馈。
- 量子子模式（若 `Tx().q`）把普通砖换成 `mg.soft` 柔粒并走 `Lw` 专用路径。

图元密度高但纹理极少：静态几乎全靠同一个 Canvas atlas 与矢量 Graphics；性能瓶颈更可能是 Graphics 重建/顶点数，而非纹理切换，因而有第 3.3/3.4 节的缓存。

### 5.2 Tier 概念

“tier”是纵向产品关卡的**配置 id**，不是独立进程或独立 Pixi App。每个 tier 提供：

- 场景后端：`venue`（园区/发射场）；`chip`（芯片、GPU 卡）；`board`（GPU 插槽母板）；`rack`（多 sled 柜）；`row`（四柜一行）；`hall`（多排大型机房）；`chipNpu/chipBridge/chipBoost/chipQ_*`（专用变体）。
- 单位/槽位语义和布局：`maxUnits`、`cols/rows/gap/aspect`，如 GPU 列 2 行 8，SLED 列 1 行 4。
- 模拟 twist、卡池、升级、job、status、单位文案、缩放 `scale`。
- 页签集合：compute/thermal/ingress，进一步 rack 增加 interconnect，row 增加 scheduler，vacuum 等增加行级 tab。

`ZOOM.tiers` 初始定义：

| tier | name / rig | style / 单位 | 关键结构 |
|---:|---|---|---|
| 1 | CAROUSEL / CAROUSEL | venue / HALL | 园区处理器，卡片柜位对应 gate/attraction/food/extra |
| 2 | BOARD / BOARD-01 | gpu / GPU | 2×8、gap 2.6、pad 4、aspect 1.1、maxW 18、VRAM 14 |
| 3 | RACK / RACK-01 | sled / SLED | 1×4、gap 7、pad 3、aspect 2.2、maxW 16、VRAM 0 |
| 4 | ROW | row / RACK | 四机柜行；`row/sim.js` 调度/路由/KV |
| 5 | HALL | hall | 昼夜能源、多排 racks；`hall.js + scene/hall.js` |

后续 tier 会被 `chips.js`、`process.js`、`qtwists.js` 动态替换/增加，故不能把 `ZOOM.tiers` 的静态前 3 项当成完整关卡表。

### 5.3 `tiers/chip.js` 与 `chips.js`

1. `tiers/chip.js` 设置 `OCG.VENUE=true`，注册 tier 1：`id:'cinema'`、`scene:'venue'`、`tabs:OCG.venueTabs(1)`；购买 build 后写 `keyState build`、重建 `cC()`，调用 `OCG.venue.showStage` 揭示新建筑。
2. `chips.js` 先定 `OCG.ladder`：优先级为 `window.__OC_LADDER`、URL `oc_ladder`、`localStorage['oc.latch.ladder']`、存档 `ladderMode`；显式 `'sites'` 保留旧站点模式，其余进入 `'chips'`。旧档 tier>1 且模式不同会复制到带模式后缀的存档键，避免丢档。
3. `OCG.CHIPS`：若量子数据 `OCG.QUANTUM` 存在，取 `n=QUANTUM.last`（8）；否则 `n=可玩主题数×4`。`scale=30`；`names` 是各档显示标题；`boards` 以每 4 个 tier 为一组（如 BOARD-01 1..4、BOARD-02 5..8）并带 themes；`themes` 决定园区外观。
4. `step5` 把后期多档压缩：`k=3`，将花费/收益按 1/3 次方拆成多个小档；`cards=[clock,power,cooling,memory,uplink]`，`coresGrowth=1.12`，后期 `from=60,k=3`。这是数值阶梯重标定，不是渲染降级。
5. `for tier=2..CHIPS.n` 继承 tier1 def 并 `registerTier`：id `venueN`、`chip:true`、`tabs:venueTabs`、`scale:30`；有 `OCG.VENUE` 时 `scene:'venue'`，否则 `'chip'`。删除不用的旧 `ZOOM.tiers`。
6. `OCG.chipRig=O(t)` 设为主题名/`CHIP-xx`；导出 `OCG.chipsApi` 与 `OCG.venueSave/venueStartIncome` 等。因当前 index 有 venue 且按序加载，这条路径正是当前主要可视玩法。

### 5.4 `tiers/chips-board.js`：独立全屏地图覆盖层

文件顶部若 `OCG.ladder !== 'chips'` 直接退出。自建 `OCG.chipBoard`：

```text
ig.app.stage
└─ root (visible=false)
   └─ cam
      ├─ art         Graphics（地图/母板底图）
      ├─ art2        Graphics（第二遍/线路）
      ├─ tileLayer   Container（节点卡/站点 Sprite，mask 裁切）
      ├─ fx          Container（迁移动画）
      ├─ dotLayer    Container（72 个预分配 mg.dot Sprite 包）
      └─ snap        Container（转场快照）
```

- `dotLayer` 固定 72 个 `PIXI.Sprite(mg.dot)`；每节点进度按服务速率 `E.srvOf(t)/6` 累积、最多约 9 个/s，沿 `Ee→Zt` 路径以速度 24–36 前进，tint `tok/out`，缩放 `.13/.16`，寿命约 1.3–1.9s；池满直接丢包。
- 地图缓存键 `X.key` 包含 `W,H,k,stage,tier,cst,two,th,cc,map`（节点 cores 指纹）；只有结构/主题/阶段变动才清空、销毁重画 tile/labels。已有站点 shimmer 以 `sin(t*1.7+ph)` 调制；每 500ms 才刷新一次 DOM 文本。
- 打开：约 `.65s`（`reduced-motion=.15s`）从原卡片缩放拉远并交叉淡出，隐藏 `ig.world`、pin、callouts，加 `body.cb-on`；关闭 `.5s`。
- `zoomTo` 约 `.5s`；硬件迁移 `'q'` 2.4s：旧图 `.3s` 淡出 → 新母板走线 `1.15..1.8s` / 节点按离中心距离 `1.45+.07*(l−H)` 错峰出现 → `1.7s` art 淡入、`1.95s` tile 层与高亮、`2.0s` UI overlay、`2.0..2.4s` dot 层 → cleanup 销毁旧 Graphics/子纹理，恢复原静态缓存；边框 flash `.9s`。
- 覆盖 `WI`：地图开启时不再跑常规场景帧，而是 `Oe(clamped dt) → ig.app.render() → ig.renders++`；关闭后 `ig.world.alpha` 在 `.25s` 内从 0 恢复到 1。底部/顶部 `FG` 每 500ms 更新地图状态点；HUD rig 点击开关地图，`nav Clients` 被隐藏并启用 `nav Map`。这不是“再加一层普通 UI”，而是 Pixi 主循环的模式切换。

### 5.5 其余 tier 实现

**完整 BOARD（tiers/board.js、board/sim.js、board/ui.js）**

- `tiers/board.js` 先注册 tier2 `scene:'chip'`，等 `OCG.scenes.board` 与 `OCBoard.sceneReady/uiReady` 后切成 `scene:'board'`。tabs 含 compute/thermal/ingress 与条件性 gpus；twist 委派 `createSim`、`ui.onSite/onJob/ribbon/jobLabel`。
- `board/sim.js` 的 `createSim/createBoardSim` 与 `projectBoard` 计算电源、冷却、NIC、PCB 空间、功耗墙、温度降频、有效请求、Token 产出与净值；`honestGain` 识别 PSU/AIRFLOW/NIC 的真实瓶颈。机种 STD/LITE/PRO/HBM 用 `cmp/w/bw/q/kv/price` 六维：STD `1/1/1/1/1/1`；LITE `.65/.42/.7/.5/2.2/.6`、mkMax 10；PRO `1.5/2.25/1.1/1/1.3/1.1`；HBM `1/1/1.6/2.5/.3/1.2`。socket 最多 4，base 600、growth 3.5、offline 15s、swapBack .5s；UI 的插槽购买/升级/换卡 modal 全部走 `OC.ui.modal/button`，DOM 不是 Pixi。`window.__board` 为调试接口。

**RACK（tiers/rack.js）**

- 自包含模拟+渲染，注册 `rack` 场景：`geo:De, layout:Ue, draw:_e, dynamic:ze, flows:Ye, callouts:Je, updateCallouts:Qe, anchor:Ze, frame:tn, snapRect, landRect, landRects`；注册 tier3：tabs compute/thermal/ingress/interconnect，`jobs:g.sizes`，`jobUnits:'client'`。
- 站点 `bg,power,cooling,core,ws(多 sled),switch,ib,source,gate,tok,profit`。实现 NVLink、TOR、InfiniBand 三层互连，带 `swBar/ibBar/swFlow/ibFlow/pileSw/leds` 热/拥塞可视化；多 sled 通过 `RK` 配置拓扑。
- 关键阶梯：`sizes=[2500,12000,50000,260000,1e6]`；规格 cores 6/clock 5/cooling 3；PSU×1.25、cool×1.2、uplink×1.2；NV 起始 80、倍率 1.3、耗材 150、价格增长 1.6；TOR 起始 600、倍率 `2^.25`、耗材 600、增长 1.5；IB 起始 1500、倍率 1.25、耗材 6000、增长 1.45、解锁 15000。导出 `OCG.rack` 与 `window.__rack`。

**HALL（tiers/hall.js + scene/hall.js）**

- `tiers/hall.js` 仅在 `el.tier===5` 启用：一天 `daySec=600`，起始 2 点，1 小时折 25 实际秒；分时电价（夜约 .5、日间 1、11–15.5 约 .7、17–21 约 3）、PUE 1.12..1.35。PPA base 100、price .75、mult 1.3、cost 12、growth 1.45、max 1.35；solar base 200、mult 1.3、cost 24、growth 1.45；battery base 100、mult 1.3、4 小时、eff .9、cost 30、growth 1.45、chargeAt .8/dischargeAt 1.5。注册 `scene:'hall'`、tabs、spec `{cores:12,clock:12,cooling:8,power:3}`、displayScale；`OCG.hall` 暴露 API。
- 旧 `scene/hall.js` 自绘 `bg,power,cooling,core,hall rows,memN,source,gate,tok,profit`，另有 `hppa/hbatt/hsolar/hday` 能源站。类型色 `G={STD:9344929,LITE:5941759,PRO:16758087,HBM:11111423}`（源码以十进制存）；电池 SOC、太阳能亮度、PPA 柱高/LED 随模拟更新，提供 `snapRect/landRect`。当前 index 不加载该场景，tier5 的完整运行依赖后续装配。

**ROW（tiers/row.js + row/sim.js、scene/row.js）**

- `tiers/row.js` 若缺 `OCG.row.createSim` 只告警退出；tabs compute/thermal/ingress/scheduler。def 为 ROW / ROW-01、4 柜、单位 RACK，标签 cores→NODES、clock→GPU GEN、memory→VRAM、cooling→CHILLER、power→FEED、uplink→SPINE；客户如 ROUTEMULE/BLIPCHAT 等。twist 注入 BATCH 8/16/32/64、LANES one/first/express、ROUTER spread/sticky、KV cache/复用率与 SLA 状态；`row/sim.js` 导出 KINDS/NOTCHES/LANES/ROUTERS/SCHED/CLIENTS/createSim。
- `scene/row.js`（旧，未加载）是四机柜一行自绘：类型色 STD `3134660`、LITE `8378623`、PRO `16752451`、HBM `11635967`；在 `mg.dot` Canvas 源上原地画环/`coin2` 白描边复用；逐帧更新队列高度、吞吐条、延迟条和 req/rej 阈值色。

**PROCESS / QUANTUM / QTWISTS**

- `tiers/quantum.js` 提供 5..8 档：`TRANSMON / ION TRAP / ATOM GRID / MAJORANA`，`first=5,last=8`，行为受 `__OC_QUANTUM`、URL `oc_quantum`、`localStorage['oc.latch.quantum']` 与 venue 模式约束；旧档迁移到 `.quantum`。当前 index 未加载它，但 `chips.js`、`process.js`、`qtwists.js` 都为其保留分支。
- `tiers/process.js` 注入 `OCG.procLook`，在 tier2/3/4 注册 `chipNpu`（NPU/tensor 工艺）、`chipBridge`（桥接/共享）、`chipBoost`（动态 boost）三个复制基础 chip 的场景；重写 geo/layout/draw/dynamic/callouts/update/anchor/frame，并追加 npu/bridge/boost tab 与 reactor 热/功耗模型。reactor 用于 tier3/4 及 quantum：unlock 60、price 45、growth 1.3、w0 120、wX 1.08、parts 8；Boost 参数示例 `b=.15, step=.015, max=.6, stopC=75, resumeC=70, ramp=1, wave=2`。重写 tick/offline/completeJob/install 注入机制。
- `tiers/qtwists.js` 以 `chipQ` 基座继承并替换场景，生成 `chipQ_decoder / chipQ_shuttle / chipQ_tweezers / chipQ_braid` 四种量子渲染/模拟变体：decoder 侧重误差/纠错覆盖，shuttle 侧重 shuttle/zones/junction，tweezers 侧重阵列/Rydberg，braid 侧重 winding/anyons；仍用同一 Pixi 层，由专用 geo/layout/draw/dynamic/callout/frame 驱动，并注册对应 tab/卡片/tier twist。
- `tiers/net.js` 负责 chips 阶梯的节点/认证/目标/区域数据与 `net.board` 图形元数据；`netApi` 暴露 `node/state/isDone/activeId/next/pick/buy/cert/startCert/finishCert/install/skipGems/incomeMin/fx/progress/order` 等。`netFx` 对 `pay/job/fleet/offline/cert/gems` 倍率按 `order+job` 缓存，供 chips-board、chips 经济和动画共用。

---

## 6. Venue：当前发射基地与未加载的主题公园版

### 6.1 当前 index 的 `scene/launch.js`

这是 `OCG.registerScene('venue', {... own:true, fixedW:true ...})` 的**实际运行版**，不是传统意义的一段一次性 launch 动画；它是一套可长期扩展的基地/园区 diorama 引擎，火箭只是初始主题包装。

- **规模与细节档**：约 93 个函数；内置 `pe={lod:2,sil:1.3,det:.8,detA:.75}`，按解析度、主题与 `detail` 控制星/尘/海、烟雾/碎片等复杂度。常量如 `Mt=16748487`（粉/暖色）、`Nt='#ff8fc7'`、`zt=28`、`Zt=6`、`he=.8`、`bo=.6`。
- **主题**：`pal` 支持夜/昼，mars/moon/look 等色板覆盖；重力 `grav=140`（地球）/80（火星）/46（月球）用于抛物/碎片。`venueStages` 可把同一舞台切为 farm/lab/mine/pit/depot、terminal、stacking 火箭、crew、arrivals、rail、proc、noCargo、assembly 等产业外观。
- **状态**：`c={railTilt[4],railFold[4],bayFlash[4],debris[],boom[],ships[],held[],slips[],puffs[],splash[],stars,simL,pal:1,...}`，数组是长期复用的对象池。
- **几何**：`_e` 仅给 bill 顶牌（`cx±70, y=4..24`）和基础 `W/H`；`Ue` 真正布局：`ground=clamp(H*.72,262,H−92)`，仓库 `shed x=4..76`，机库/库存，halls/pads 最多 3 列（x=`[205,262,319]`；2 列 `[176,236]`；1 列 `[200]`），pad 底到发射塔顶、`crane.jibY`、`towerX=333+d`、海面/splash、rail 起止与长度、由蓝图算出的 rocket hull 高度 `rkH`、proc plant/asm、shop、terminal、orbit 等。该函数把“地面工业区—发射台—塔架—天空/轨道”压进 380 宽的逻辑舞台。
- **静态 `Ne`**：按 `station` 画 `bg → gate → source（仓库/机库与最末升降机）→ hall0..3（bt 映射站点）→ rail / foodBuild（塔/plant/launch tree）/ plant / stage / crane / pax → profit`，`ig.stationOrder=['bg','source', ...布局余项]`。每个站点内再分层绘制星空/行星、地形、厂房、飞机/火箭零件、烟雾灯光等景深。辅助 `He(blueprint)/to(rocketHull)/Rt` 负责蓝图换算、船体、尾焰；对外 `OCG.venue.rocketBlueprint/rocketHull/setHeights/_lz/expandBurst`。
- **动态 `ta`**：重建 `dyn` 的子 Graphics/容器：`c.pg/pm/sg/sm`（塔架/发射台多遍）、`amb.c`（星空、尘、海、浪 `wm`）、`c.g`（地面粒子）、`c.tc/tm`（发射塔与光）、`c.rc`（火箭、烟雾、碎片、船、arrival 等），以及 `ig.selG` 选中图形。子 Graphics 按型复用；`frame ia` 用时间与模拟状态推进发射、漂移、吊臂、碎片、停靠，`Oc` 等对火箭分部件绘制。
- **特效**：`expandBurst` 在 towerX 附近释放约 28 个 splash 粒子；启动/升级有烟、尾焰、爆闪。打开场景时向文档注入 `.dlt.vfl/vmiss/vshow` 内联样式供浮动反馈使用。

### 6.2 未被 index 加载的 `scene/venue.js`

这是更偏“主题乐园/演艺场馆”的完整第二实现，同样 `registerScene('venue')`，故只要被单包构建或延后加载就会覆盖 launch 版。分析时不能把两者的几何混写。

- **上限**：最多 6 个厅 `pt=6`、默认 4 个 unit、容量上限 `Vo=96`；固定逻辑宽 380；状态 `M` 持有 `showT/prevSeated/coin/seat/showSpr/sv/fl/rot/fling` 等 typed array 与对象池。
- **几何 `pn`**：顶部 bill 招牌 y=3..21；底部 3 台 users 终端、gate/funnel；每厅 `cols[]`（`i,row,owned,ghost,cx,x0,x1,r,die,card:null,mem[],q,grid,seats,nv,tiles,kind,art,ex,xg`）；首厅 `cellW` 可到其他厅 1.3×，有走廊 `corrY`、门、`PIN=27` 顶栏。厅内 `grid.pts` 是座位/骑乘轨迹采样点；`art.ride` 有 body/bounds/masks、`art.screens`。
- **主题 kind**：`wa(art kind)` 根据索引生成过山车/摩天轮等 ride、舞台、环形/椭圆看台体育场、水滑梯塔/池/滑道、普通摊位；全部是程序化矢量，没有为每个设施准备位图。
- **静态 `cr` 与顺序**：`bg → source（3 台终端）→ path → gate（crowdV 分支）→ door（层/厅圆角框、幕布、屏、座位）→ hall0..5（设施/轨道/看台/水景）→ 摊位 `food/extra` → profit`；实际 `stationOrder` 会把 roam 厅放后、`fixIds`、摊位 build 等细排。摊位按 `checkInstant/seatInstant/walkSpeed/boardSpeed/doorPay/seatPay/seatSpeed` 切换招揽图案 `lr`。`MI` 画 ghost 虚线；道路/站台是大面积矢量 path，动态移动时按需隐藏。
- **动态 `Fr`**：从 `_g` 取点阵画地面装饰 gl/lob/pen（alpha .1–.12）、柜台 LED；每厅已拥有时用 `M.seat` 存 `mg.guest/mg.rider[0]`，`body` 存其他 rider 变体；`M.showSpr` 白 Sprite 表示高亮屏幕；`M.sv` 是 Uint8Array 座位状态，值变才更新 `Dr`；`M.fl` 火花取 `XP` 并回收。每轮重建 `selG/ringG/tapG/pathG/grpG` Graphics（未池化，但非每帧），`ringG/tapG` 挂 `over`，`selG` 挂 `dyn`。现金 bill Sprite/flow 分支当前关闭（死代码）。
- **每帧 `ul`**：累积模拟数据（arrived/turnedAway/instantSeats/boarded/seated/shows、步进 `_r/Ql`），各厅 `ic/hc/pc/Ns` 更新人物、ride、排队、座位灯；路径运动、环形/轨迹/屏/队列与自定义效果；火花以约 `.9s` 上升 16 并递减 alpha。`OCG.venue` 暴露 `say/panTo/showStage/pushJam/pathRoom/legRoom/showGroups/showPaths/walkers/_wk/pathNet`，诊断 walkers/groups/paths 可开关。

---

## 7. UI 框架：DOM 数据面板 + Pixi 世界 + 坐标反馈

### 7.1 分工

- **Pixi 负责**：场所/设施、芯片/柜/行、人员/粒子/流动、热/功率/瓶颈覆盖、选中框、地图、过场快照。
- **DOM/CSS 负责**：HUD、jobs、tabs、cards、nav、toast、popup、devPanel、callout label、pin label、#trail 引导信号、#fxl 飘字。没有 React/Vue 运行时，均为原生 DOM 模板与事件监听。
- 这样文字保持可访问性与浏览器字体渲染，不把长文本烘进 atlas；代价是 DOM 更新/动画与 Pixi 帧率相互独立，需要显式节流和坐标同步。

### 7.2 页面 z-index 与布局

`#app` 最宽 480px 居中，纵向 flex，含安全区；`#hud` 78px 三列网格；`#sim` flex 占满剩余，`overflow:hidden`，承载 canvas。

| 层/元素 | 定位 | z-index | 说明 |
|---|---|---:|---|
| `#callouts`、`#fxl` | absolute，380×420，origin 0 0，`pointer-events:none`，用 `--ts` 缩放 | fxl=2；callouts 在 sim 内容栈内（无独立 z） | DOM 站点标注/飘字；由 core 随相机更新 transform |
| `#trail` | absolute | 4 | 从点击卡片到 Pixi station 的竖向发光拖尾；SVG/矩形渐变 |
| `#sim > #adBoost` 等 | absolute | 4 | 视频增益/活动按钮 |
| `#devChip` / `#devPanel` | absolute | 5 / 6 | 调试入口/面板 |
| `#jobPop` | absolute center | 7 | 合同完成飞奖励 |
| `#toast` | absolute bottom ≈232/240px+safe | 20 | 单例提示队列 |
| `#popup.scrim` | 全屏 | 30 | 离线收益/升阶队列 modal |
| `.tcine` | absolute inset 0 | 50 | `train-cine` 的 Canvas + DOM 过场，最高于游戏 |
| `#chipBoard`（map UI overlay） | absolute，origin 0 0，`pointer-events:none` | 3 | `tiers/chips-board` 的 DOM 标题/标签，canvas 内容在 Pixi `root`；`body.cb-on` 切交互 |

HUD 文案采用 `font-display`/`font-data` 等 CSS 变量，辅助技术通过 `aria-label`/`role=dialog`/`aria-modal`/`aria-busy` 获取状态。

### 7.3 各 DOM 模块

| 文件 | 关键机制与职责 |
|---|---|
| `ui/dom.js` | 缓存约 57 个元素引用 `Qb`；`tj` 文本差量写 `_t`；`ej` 颜色差量 `_c`；`oj` 条件 class；`nj` 强制重排后重播 CSS 动画。`aj` 在打开 `screens`/`duo-pages` 页面时暂停 blink/pillblink 动画，关闭恢复。 |
| `ui/tabs.js` | 按 tier 动态重建 `#tabs`，计算槽可见性/锁定；最多显示约 4 个主槽，多余折叠；切换动画 `grow 800ms`、`new 1900ms`、`CTA 6000ms`；多 unit 指示圆点与目标徽章。 |
| `ui/cards.js` | 按 upgrade/pack/目标/升阶生成卡片 DOM；`statOf/ub/Sb/Cb` 计算前后数值预览；`updateCards` 差量更新；点击/长按购买，resize 重算字号避免溢出。 |
| `ui/feedback.js` | `trail(t,e)` 驱动 `#trail`，从点击卡片定位到 Pixi station 屏幕锚点；`VC` 在 `#fxl` 追加浮字，最多 4 个，超出淘汰最旧；CSS animationend 回收，另设约 2200ms 保底；`MC` 700ms 数值缓动；按 `cores/clock/memory/cooling/power/uplink/unit` 等类型分发音/光/数字反馈。 |
| `ui/moments.js` | 消费模拟产出的 `el.moments`：记录 `momentLog`，按键逐个触发 `hI` 火花、切 tab、塞入 `enterCards/tips`；用 `lO` 按 `momentGapSec=1.2` 节流，队列型提示与 `tipQueueSec/tipGapSec` 协调。 |
| `ui/strip.js` | HUD 下沿状态带：目标/阶段 pill、电力或产线状态指示，按状态变色/文案；组件只更新缓存节点，不重建整段 HTML。 |
| `ui/jobs.js` | 展示当前合同/订单进度条与 `#jobPop` 完成飞行奖励；通过事件委托处理 `#jobs` 点击，切换/弹出输入时避免误触。 |
| `ui/hud.js` | 顶栏现金/宝石/速率/等级等数据；数字格式 `tG`（k/m/b），金额与速率以缓动值显示；`cG Map` 维护橡胶带缩放反馈，变化时 bump。 |
| `ui/nav.js` | 底部 `#nav`；管理各设备入口的世界/lab/shop/clients/map 锁、解锁节点点；显示离线/任务/到访 badge；和小屏布局配合。 |
| `ui/toast.js` | `aN` 单例 `#toast`，先走 `OC.ui.toast`，屏幕模块未启时用它兜底；默认显示 `2400ms`；`oN` 队列最多 3 条；教程/FTUE coach 时 `iN` 抑制普通提示。 |
| `ui/popups.js` | 离线收益/迁移等 modal 的 `popQ` 队列；`#popup` z30；约 `350ms` 防误触遮罩，领取后加 cash、触发金币飞入与 save/FG，等约 `140ms` 再消费下一条；`renderClaim` 准备内容。 |
| `ui/dev.js` | dev 构建的隐藏面板；长按/点击 `#devChip` 或 dev hash 打开 `#devPanel`；按钮 `devCash/devGems/simulateOffline/devFinishJob/devGoal/devGroups/devPaths/devJob5`，并提供 `SPEED/jv` 等时间倍率。生产版不暴露给普通玩家。 |

UI 不创建 Pixi 层，只有 `feedback.js` 读取/使用颜色等少量 Pixi 工具；DOM overlay 与 Pixi 的接口是 `IG` 坐标/`stationOf`/`anchor`/`snapRect` 和每帧/重建时的 transform 同步。

---

## 8. 音效、触觉与训练过场

### 8.1 `sfx.js`

**程序化音色**：共 15 个键 `tap,buy,deny,unlock,job,reward,goal,big,stage,charge,core,power,flip,rare,pack`。每项形如 `[gain, pitchFactor, synthFn]`：

- `a()`：多正弦谐波叠加（基波/2×/3×），频率指数滑音、attack、指数衰减、release；音阶常量 C5..A7。
- `p()`：xorshift32 伪随机噪声 + 可变截止低通/谐振成形，同样带包络；用于敲击/气流/颗粒质感。
- 第一次生成后写入 `n.buf` 复用，不在每次点击合成。

**音量与解锁**

- 默认 `sound=.3`、`music=.3`；旧档 `sound .7/.56`、`music .7` 迁到 `.3` 并写 `flags.audio30`。音量映射 `P(v)=v^1.6`。
- 原生平台且无 `oc.latch.sound/oc_sound` 显式覆盖时默认静音 `B`；浏览器预览默认开。`OC.sfx.preview` 对静音平台只提示一次不播放。
- 首次 `pointerdown/touchend/click/keydown`（capture）解锁：创建/恢复 AudioContext、播 1-sample `22050Hz` 静音 buffer，再以约 `40ms` 间隔后台预热全部音色。iOS 设 `navigator.audioSession.type='ambient'`；Android `latencyHint='playback'`，其他 `'balanced'`。
- 总线 `sfx bus → out gain → destination`。`batterySaver===true` 或主动省电状态 `Qm.on && (forceCalm||osLow||batLow)` 时 `X()` 静音 SFX/BGM。

**限流**

- 全局同时 voice `>=6` 拒绝新音；同名默认冷却 `80ms`，覆盖 `tap=35,buy=45,deny=120,flip=40,core=30` ms。
- `log` 只保留最近 20 条调试记录。
- `buy` 在 `1600ms` 连买窗口内音高按 `2^(run/12)` 最多升 7 个半音，防止完全单调。

**BGM**

- 曲目 `['audio/music.ogg','audio/music.m4a']`，iOS 逆序；延迟约 600ms 后 fetch + `decodeAudioData`，失败顺序尝试下一格式并缓存 `r.buf`。
- loop source → gain fade（`2.5s` 线性到 1）→ bus；默认按音乐设置混音。空闲未播时 budget 1 个 source。
- 120s (`K=12e4`) 无输入后 `gt(2)` 2s 淡出并置 `idled`，下一次输入渐回；普通暂停/隐藏用约 60ms 短淡出 (`Q=60`)，广告 `hold(true)` 把 gain 50ms 内压到 0，恢复 time constant `.4s`。
- 无声且 voice 清零 8s 后 `D()` 释放 AudioContext；`visibilitychange/pageshow` 处理 WebView 暂停、打断（`interrupted`）和 stale（Watchdog `Pt=700ms` currentTime 不前进）时重建。
- 广告展示 `OC.sfx.hold(true/false)` 暂停/恢复；`OC.sfx.state()` 暴露 ctx/unlocked/voices/volume/buffers/music level 等诊断。

**事件接线**

- 全局捕获点击 `button,[role=button],[role=switch],[role=tab],a[href],input,select,label,summary,#hudRig` → `tap`+轻震。
- `Bd` 事件：`buy` 升调 buy；FTUE blocked→deny；unlock paid/unit→unlock；moveUp→big；train（无过场时）→big；purchase→reward；research start/complete/slot→buy/goal/unlock；job→job；goal→goal；chipsApi `install/buy` 包装→big；离线领取→reward；rewarded ad 暂停音乐、成功→reward。

**触觉**

- 原生走 Capacitor `Haptics`：impact `LIGHT/MEDIUM/HEAVY`，notification `SUCCESS/WARNING/ERROR`；Web fallback `navigator.vibrate`。
- `30ms` 节流，`settings.vibration===false` 禁用，日志保留 20 条。
- 时长表：`light 10, medium 18, heavy 28, success [18,60,26], warning [22,50,22], error [30,40,30,40,30]` ms。事件可指定 `impact/notify`；`Bd.vibrate(ms)` 按 ≤10/≤20/≤30/>30 分档映射。
- 导出 `OC.haptics={tap,impact,notify,native,supported,log}`。

### 8.2 `train-cine.js`：DOM + 2D Canvas 的训练仪式

- **调用**：`OC.prestige` 的 `train` 与“PROGRAM FX”试播调用 `OC.trainCine.play({name,size0,size1,x0,x1,params,run,wallet0,reset,wallet,target})`。结束时先 `reset()` 再 `wallet(t)` 回填新基地等级与滚动后的收益；新基地成立/声望奖励的音效由 prestige/sfx 监听。
- **开关**：`__OC_CINE`、URL `oc_cine`、`localStorage['oc.latch.cine']`；`on` 或（非 `off` 且不是 `navigator.webdriver`）启用。`reduced-motion` 仍可播极短版，`exitAt=1.6s`。
- **DOM**：`.tcine` `role=dialog aria-modal=true aria-label="Founding <name>"` z50；包含全屏 `<canvas>`、`.tc-top`（FOUNDING + 名称）、`.tc-bar` 进度条、`.tc-pct` 百分比、`.tc-stamp`（名称、size、`+N REPUTATION` 与星标 SVG）。CSS 只动 `opacity/transform/scaleX`。
- **Canvas**：独立 2D context，不走 Pixi；DPR `min(devicePixelRatio, low?1.5:2)`；逻辑布局 `ht(W,H,K)`，`K=clamp(3+run,4,8)` 路走线/核心通道；中心芯片封装尺寸 `h=min(W*.6,H*.36,300)`（半径/半尺寸由实现除 2），pins 每侧 `h>=220?9:7`，环带核心 `4K+4`，对角层 `2K−1`，cell `max(3,min(6,h*.05))`。走线、端口、探针、离子/电子、环、粒子全部由 Canvas 程序绘制。
- **时间线（秒）**：`RESET .24 → OUT .30..1.00 → TR .78..1.70 → DIE 1.12..1.48 → CO 1.42..2.55 → POW 2.65`。

| 阶段 | 视觉/状态 |
|---|---|
| RESET/OUT | 清空阶段；旧结果/覆盖层淡出，重置各粒子/走线进度 |
| TR | K 路 input 走线/封装引脚点亮，入口束流入 |
| DIE | 芯片 die 核心激活、点亮颜色层 |
| CO | 核心环带与冷却/封装结构依次显现 |
| POW | 全面供电，生成 2 个环 + `low 34 / high 68` 粒子；持续流按 `low/high` 20/38 in、14/26 out 速率发射 |
| 飞抵/结尾 | K 个落地 orb 沿贝塞尔轨迹飞向 `target`，钱包按 `landed/K` 线性滚到 `params`；分数/完成印章出现 |

`exitAt=clamp(5..14)`，`endAt=exitAt+(reducedMotion?.45:.16+.025*(K−1)+.5+.08)`，总时长约 3.25..12.2s。主场景在过场期间被降到最低热点/限制更新目标（约 8），避免同时全速渲染。
- **跳过与清理**：点击/Enter/Space/Escape 调 `skip/F`：未过 RESET 则只 reset；正常模式若 `t < POW−.05` 先跳到 `POW−.05`；之后跳到 `exitAt`，再次点击直接 finish。`reset` 另有 `RESET*1000+400ms` 安全保护，防止回调丢失。`finish/q` 取消 rAF、清 timer、调用 `wallet(null)`、`.out` 后约 260ms 移除 DOM。`OC.trainCine={play,playing,skip,enabled,finish,_test{pause,advance,state}}`。

### 8.3 `vendor/oc-native.js` 的真实作用

- 它是随包内置的 **Capacitor 运行时 + 原生插件 JS 门面**，不是渲染器。核心创建 `window.Capacitor`，实现平台判断、插件注册/代理、事件监听与 Web fallback（Cookies/Http/SystemBars 等）。
- 顶层 `window.OCNative`（version 1）聚合：`platform,max,adjust,appmetrica,crashlytics,firebase,remoteConfig,appCheck,store,prefs,googleSignIn,gameCenter,notifications,push,status()`。
- 业务封装包括：Preferences get/set/remove；GoogleSignIn Android idToken 长度/诊断；GameCenterAuth iOS JWT 校验；Firebase Analytics/Remote Config/App Check/Crashlytics；AdMob 与 AppLovin MAX mediation（重试指数退避、隐私 consent、rewarded/interstitial/banner、Android 卡死 rewarded 复位）；Google Play Billing/StoreKit IAP；LocalNotifications/Firebase Messaging。
- **没有** `PIXI/WebGL/canvas/getContext/texture/Shader/render` 绘制实现；grep 未发现。它对画面的影响是间接运行环境：平台值决定音频 latencyHint/曲目顺序与默认静音，SystemBars/safe-area 决定 WebView 可用区，原生广告可覆盖或 `hold` 音频/暂停游戏，WebView 的 DPR/硬件并发数进入画质选择。因此不能把它列为 native 渲染辅助或 GPU 驱动层。

---

## 9. 性能优化清单（按机制）

| 机制 | 实现位置 | 收益 | 注意点 |
|---|---|---|---|
| 静态层烘焙 | `core.Qg` + `fx` cacheDirty | 复杂 static 矢量不逐帧画；路径多时收益大 | 缩放/peek 取消缓存；需正确标脏；分辨率上限和内存需平衡 |
| 活动站点分层 | `draw.station/pC` | 只把 pop/build/pulse 的 station 移入 `mov` | 每帧仍尽可能依赖静态 GPU 纹理 |
| GraphicsContext 池 | `Jw/aC/iC/sC` | 大幅减少重建时的 context 分配与 GC | 形状签名要稳定，表现属性不参与；动态临时 Graphics 未全覆盖 |
| 固定粒子池 | `Rg` 五池 | 预分配、O(1) 回收、池满无损丢弃 | `low` 不缩池；容量偏保守以固定内存换稳定 |
| `ParticleContainer` | tiles/dots/props/shade/glow | 批处理同纹理粒子，vertex color 改色 | 依赖相对严格的属性布局；glow 需加法混合 |
| UV 静态/dirty flush | `Rg.flush` | 仅 dirty 时上传；避免每帧重建顶点 | `put` 回收会标脏，粒子越多上传越明显 |
| Pixi 内部快路径 | `pixi-perf.js` | 消除通用布局解析/动态生成闭包 | 与 Pixi 版本内部结构强耦合，需回归验证 |
| 文本/颜色 DOM diff | `ui/dom.js _t/_c` | 防止每帧 `textContent`/style 重排 | 只覆盖缓存节点；新节点仍需 innerHTML |
| 反馈数量与冷却 | `fx/#fxl≤4`、`agents` pending/抽稀 | 上限可预测，防事件洪峰拖垮帧 | 抽稀是视觉语义，不改变实际模拟 |
| 音频缓冲/voice 上限 | `sfx prewarm/buf/voices<=6` | 减少运行时合成/解码 | 平台自动播放约束靠手势解锁 |
| 动画/隐藏降级 | `nF reduced-motion`、visibility/audio idle、`chips-board` 挂起原世界 | 后台/过场/省电时减少工作 | 与 low/high 画质独立，不能混称 |
| 量化/迟滞 | `frame.js` EMA、.6/2.5s 档位、accent bucket `v*4+dropped+tokens+reveal`、地图 500ms label、overlay 1s hysteresis | 减少抖动和无效 DOM/Graphic 写入 | 数值视觉可滞后于模拟 |
| 地图绘制缓存/池 | `chips-board X.key、72 dot Sprite、生成纹理` | 地图不随每帧重建；包对象复用 | `on` 时直接接管主循环，旧场景停更 |
| 电源/热控持续调度 | `power.js Qm/Lv/Qv/Km/Sv` | 省电、热档、低帧应用自动降目标帧率、DPR、motion；可回升 | 与 `main.js` 的初始化/一次性调质相互叠加，排障需同时看 `Q.name` 与 `Qm` |

### 9.1 运行时的两层调度与边界

1. **`main.js` 的固定模拟与 rAF 节流**：模拟步长 `NS=20 → xS=.05s`，每帧最多 400 步 catch-up，仍积压则丢余量；`ig.simAlpha=clamp(leftover/xS,0,1)` 插值。rAF 的 `dt` 限幅 `.25s`，防止休眠回前台后一次补太多。`power.js` 先由 `Lv()` 得出 `Qm.target=r`，渲染后再由 `Qv()` 按迟到率/工作耗时调 `Qm.level` 影响后续目标；渲染条件为 `Qm.on ? Sv(e,i,r) : e−i >= (r<1000 ? 1000/r−3 : 0)`，`Sv` 实际是 `e−i >= 1000/r − Qm.vsync*.4`。`Qm.on` 默认 true，通常走 `Sv` 节流；关闭后低画质 `renderFps<60` 且无输入超过 4s 才用该目标，否则用 1000（“不限/探测”）。`renderFps` 并非死字段，见下。
2. **`power.js Lv()` 的目标帧率**：`Qm.on` 时默认目标 60；若 `Q.renderFps < 60` 且（`Q.saver` 或距上次用户输入 `e>4000ms`）则降至 `Q.renderFps`；距上次输入超过 `20s`（`qm`）或低电量热档 `>=1` 时超过 `5s`（`zm`）进一步最高 30；`Jm()` 派生等级 `>=1` 最高 30、`>=3` 最高 20。没有模拟工作时返回 20。因此 low（30）与 high（60）确实影响稳态播放，但并非硬锁 30/60，还会被省电/热/空闲与低档上限叠加。
3. **`power.js` 持续反馈环**：`Km()` 在 `forceCalm/saver/osLow/batLow/Jm()>=3` 时进入 calm（motion 系数 .5、`pwr-calm` class），可把 Q 切换到电池档 `Bm()`：DPR 1.5、`renderFps:20`、`saver:true`、服务目标仍用 high 的 55；退出恢复 `Qm.baseQ`。热等级 2/3 时 DPR 上限分别 1.5/1.25；默认档 DPR 上限 9（即交给 Q.dpr 与设备 DPR）。`Qv()` 以至少约 4s 且 24 帧窗口统计迟到比例与工作耗时占比，迟到 `>20%` 或工作 `>60%` 目标预算时升一级，条件良好经 `upHold`（初始 20s，频繁震荡指数退避到 10 分钟）再降回；级别变时 `Km()` 改 DPR、标记静态缓存重建。还有 `Iv/uv` 通过 32 个 vsync 样本识别实际刷新率，偏移用 `−.4/−.75/+1.75` 容忍；`Qm.timed` 可在 rAF 过慢时用定时器补偿。此层可升可降，不是一次性的。
4. **`main.js` 的一次性画质档纠正**：仅在初始 `auto`（非 hash 强制）且启动后 5s、运行时间累计满 3s 时判断；平均帧间隔 `>24ms` 且不是 low → low，`<18ms` 且不是 high、不是弱机 → high；随后 `R=true` 永久退出这条分支。它只改 Q 档，不替代 `power.js` 的持续调度。`mC('auto')` 更新 Q、`renderer.resize(clientW,clientH,min(devicePixelRatio,Q.dpr))`、置缓存脏并裁掉超 `Q.dotCap` 的 agents。
5. **低档不缩粒子池**：`Tg`/`XP` 的构造容量固定取 `ZOOM.quality.high.dotCap=1600`、`glowCap=150`；`Q.dotCap` 只限 `ig.agents.length`，`Q.glowCap` 在当前场景代码中未见对称裁剪。故 low 省的是渲染分辨率/AA、部分 CPU 对象数、速率/热量与音效降级，显存/大池成本仍固定。`Q.heat`、`reqTarget/svcTarget` 控制粒子丰度/响应而非改变玩法语义。
6. **`pixi-perf.js` 版本耦合**：覆写 `ParticleBuffer.prototype.generateParticleUpdate` 与 `GlShaderSystem._generateShaderSync`，必须匹配当前 Pixi 内部字段与布局枚举；升级 Pixi 是第一回归风险。`cacheAsTexture` 的静态层还依赖手动 `cacheDirty`，电源档改变 DPR 时 `Km()` 已负责标脏，否则会用到错误分辨率纹理。
7. **地图接管时序**：`chips-board` 以 `ig.world.visible=false`、`ig.world.alpha` 与重写 `WI` 实现地图，若遗漏恢复 alpha/visible/静态缓存，可能出现关闭地图后世界停留 0.25s 淡入或过暗的问题；源码已有 restore/cache，报告以现状为准。

---

## 10. 关键常量总表

### 10.1 画质、分辨率、时间

| 项 | low | high | 说明 |
|---|---:|---:|---|
| `ZOOM.quality.*.dpr` | 1.5 | 2 | 与设备 DPR 取 min |
| `reqTarget` | 12 | 22 | 请求速率 EMA 目标，控制粒子生成档 |
| `svcTarget` | 26 | 55 | 服务速率目标 |
| `dotCap` | 700 | 1600 | 当前只用于 `ig.agents` 活跃数量上限 |
| `glowCap` | 40 | 150 | 配置值；XP 实际初始容量取 high 150 |
| `heat` | 2 | 6 | 热粒子每档密度 |
| `renderFps` | 30 | 60 | 由 `power.js Lv()` 间接使用：low 且省电/输入空闲 >4s，或 `Qm.on=false` 的低画质探测期限制目标；默认 `Qm.on=true` 下稳态生效 |
| `antialias` | false | true | Pixi init |

`ZOOM.refW=380`、`refH=420`；`quality` 默认 high，main 可换 Q。`saveEverySec=5`。视觉时长：`buildInSec=.7`、`unlockInSec=.95`、`popSec=.32`、`ghostA=.2`、`ghostLineA=.5`、`hotWarnC=78`、`tipSec=4.2`、`momentGapSec=1.2`、`tipQueueSec=3.5`、`tipGapSec=2.5`、`unitGhost={cashFrac:.5,lifetime:3s}`。转场：`zoom.pullSec=1.5`、`slotSec=.35`、`stagger=.22`、`staggerMax=.9`、`slotDark=.86`、`peek.from=.5`、`shrink=.12`。模拟：`NS=20`、`xS=.05`、catch-up limit 400、rAF dt cap .25、异步离线上限 3600/墙钟 5400、离线收益 rate .25、去抖窗 120、预算 500ms 等（详见 `ZOOM.offline`）。电源调度：`Qm.on=true` 默认，`qm=20000ms`、`zm=5000ms`、`upHold` 初值 20000ms 最大 600000ms、级别 0..3、SAVER DPR 1.5/renderFps20；低档稳态 `Lv` 可给 30，电池/热压迫可至 30/20，无模拟负载 20。

### 10.2 渲染池、缓存与效果

| 常量/字段 | 值 | 说明 |
|---|---:|---|
| atlas | 256×192 | 一个 Canvas atlas + 若干小 Canvas texture |
| `bgGrid` | 32×32 | 平铺，tint ink-3，alpha .07 |
| `_g / Tg / Og / Fg / XP` | 900 / 1600 / 600 / 400 / 150 | 预分配粒子上限 |
| static 缓存 resolution | 1..4，并受 4000/(h+16)、4000/(W+16) 约束 | 随 resolution、DPR、camZ 调整 |
| snapshot 分辨率 | `min(2, renderer.res*k)` | 转场截图上限 2× |
| `ZOOM.vis.reqSpeed` | 112 | 请求速度 |
| `tokSpeed / svcSpeed / outSpeed / rejSpeed` | 104 / 96 / 138 / 62 | 其余粒子速率 |
| `reqScale / tokScale / outScale` | .34 / .23 / .25 | 粒子基础尺寸 |
| `coinSpeed` | 120 | 金币/光粒速度 |
| spawn 迟滞 | .6s 升 / 2.5s 降 | 速率档位切换 |
| pending 抽稀 | 约 12 admit/帧；drop/reject 各约 6/帧 | 具体以 `frame.js` 常量 m 及分支为准 |
| coin 冷却 | low .28s / high .16s | 金币生成 |
| `Q.heat` | low 2 / high 6 | 每级热度粒子 |
| 火花爆发 | low 1 / high 2；落地 5/10×2 | agents/fx |
| `zi` alpha/width | 大面积 `.08/1.5`；小面积 `.3/2` | 瓶颈热区，面积阈值 6000 |
| train-cine 粒子 | 初始环 2；POW low34/high68；流 20/38 入、14/26 出 | 2D Canvas 独立于 Pixi 池 |
| train-cine 时序 | RESET .24、OUT .30–1、TR .78–1.7、DIE 1.12–1.48、CO 1.42–2.55、POW 2.65 | 秒；低动态短版 exit 1.6 |

### 10.3 场景/经济相关高频常量

| 域 | 关键值 |
|---|---|
| `chips.js` | `scale=30`；`CHIPS.n = QUANTUM.last(8) 或 playableThemes*4`；`step5` 合并步长 `k=3`、cards `[clock,power,cooling,memory,uplink]`、cores growth 1.12、late from 60 |
| board | STD/LITE/PRO/HBM 六维见 5.5；socket max4、base 600、growth 3.5、offline 15s、swapBack .5s；siteScale30、wattScale10、stdTok6 |
| rack | sizes `[2500,12000,50000,260000,1e6]`；PSU1.25/cool1.2/uplink1.2；NV 80×1.3 cost150 g1.6；TOR600×2^.25 cost600 g1.5；IB1500×1.25 cost6000 g1.45 unlock15000 |
| hall | daySec600、startHour2、hourLen25、PUE 1.12..1.35、sunRise6/sunSet18；PPA100/p.75/m1.3/c12/g1.45/max1.35；solar200/m1.3/c24/g1.45；battery100/m1.3/4h/e.9/c30/g1.45/charge.8/discharge1.5 |
| process | NPU tier2、BRIDGE tier3、BOOST tier4；reactor tiers 3/4/quantum：unlock60 price45 growth1.3 w0=120 wX=1.08 parts8；boost b=.15 step=.015 max=.6 stopC75 resumeC70 ramp1 wave2 |
| quantum | first=5 last=8；TRANSMON、ION TRAP、ATOM GRID、MAJORANA；每 board 4 档 |
| launch venue | 最多3 hall/pad 列；`ground=clamp(H*.72,262,H−92)`；重力 earth140/mars80/moon46；pe lod2/sil1.3/det.8/detA.75；expandBurst 约28粒 |
| venue.js 旧版 | 最多 6 厅、默认 4 unit、容量上限96；固定逻辑宽380；火花上升约 .9s/16 |

### 10.4 音频/触觉常量

| 项 | 值 |
|---|---|
| 默认音量 | sound .3、music .3；`P=v^1.6` |
| 音色 | 15 种，见 8.1 |
| 最大并发 voice | 6 |
| 同名冷却 | 默认80ms；tap35/buy45/deny120/flip40/core30 |
| BGM 空闲 | 120s 无输入→淡出2s；普通淡出约60ms；广告 hold 50ms→0、恢复约400ms |
| 音频释放 | voice=0 后 8s；stale watchdog 700ms；解码/预取延迟 600ms；预热间隔40ms |
| 触觉 | 30ms节流；light10/medium18/heavy28；success[18,60,26]/warning[22,50,22]/error[30,40,30,40,30] ms |

---

## 11. 总体评价与阅读结论

该客户端不是“每层一个独立页面”的常规单页应用，而是**一个 Pixi 舞台 + 一组数据驱动场景插件 + 原生 DOM 经营面板 + 少量全屏模式接管**：

- 画面主体由 `draw.js` 的统一站点/流纹/帧缓存抽象建立；chip 场景是密集矢量工厂，venue 是叙事性更强、对象与动画更多的 diorama；两者共享 `core/frame/agents/fx`。
- tier 是内容与规则分档，场景是实现后端。`tiers/chips.js` 将多个主题重新映射到 venue/chip；`board/rack/row/hall/quantum/process/qtwists` 是源码树更完整的后续玩法，本 APK 只装配了主路径与地图入口（实际激活以 index 引用为准）。
- UI 是数据驱动 DOM 而非 Canvas；其可访问性、更新节流、与 Pixi 的坐标反馈（callout、trail、flit）是整个体验的重要组成，不能用“Pixi 游戏”忽略。
- 性能投资集中在渲染层：纹理烘焙、上下文复用、固定粒子池、Pixi 内部修补、视觉事件抽稀，以及 `power.js` 的两级帧率/DPR 调度（`main.js` 启动后一次性选档 + `power.js` 持续电源/热控）。最值得继续验证/优化的点是低画质池不缩容、热/省电档与 Q 档叠加的状态复杂度、以及版本耦合的 `pixi-perf` 补丁。
- 本报告所有量化均来自本目录源码的字符串、字段与分支抽取；`oc-native.js` 明确与渲染无关，`train-cine.js` 是独立 Canvas，不应当作 Pixi 场景或 native GPU 渲染。

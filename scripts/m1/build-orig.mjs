#!/usr/bin/env node
// M1-1：把原版（Idle Rocket Launchpad 1.5.0）逻辑与 venue 主场景脚本从逆向产物中取出，
// 打最小精确补丁（去 DOM/BOM 依赖，改走宿主桥 OH），拼接为单一 bundle（共享顶层作用域）。
//
// 产物（实验目录，不进小游戏包）：
//   experiments/m1-orig/bundle.js          —— 原版代码补丁后拼接（单函数作用域 + strict）
//   experiments/m1-orig/patch-report.json  —— 每条补丁命中次数、残留 token 统计、sha256
// 加 --pkg 时另外写出：
//   minigame/js/orig/bundle.js             —— 进入小游戏主包的原版逻辑 bundle（不进实验目录的拷贝不生效）
//
// 用法：node scripts/m1/build-orig.mjs [--pub <public 目录>] [--out <输出目录>] [--pkg]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DEFAULT_PUB = '/Users/gary/Documents/deepseek-harness/default-workspace/irl/main/assets/public';

function argOf(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const PUB = path.resolve(argOf('--pub', process.env.IRL_PUB || DEFAULT_PUB));
const OUT_DIR = path.resolve(argOf('--out', path.join(ROOT, 'experiments', 'm1-orig')));
const PKG = process.argv.includes('--pkg');
const PKG_BUNDLE = path.join(ROOT, 'minigame', 'js', 'orig', 'bundle.js');

// 加载顺序与原版 index.html 一致；去掉 src/scene/chip.js（chip 场景，非必需）与全部 UI/网络/统计脚本。
// ladder.js 必须保留（被引用符号 um 等）；tiers/chip.js 必须保留（否则 sceneOf(1) 回退 chip）。
const FILES = [
  'src/build-info.js', 'src/release-guard.js', 'src/save-ns.js', 'src/clock.js', 'src/pixi-perf.js',
  'src/meta.js', 'src/quests.js', 'src/config.js', 'src/rocket/config.js', 'src/rocket/systems.js',
  'src/util.js', 'src/registry.js', 'src/sim.js', 'src/rocket/sim.js', 'src/game.js',
  'src/rocket/tech.js', 'src/ladder.js', 'src/save.js', 'src/tiers/chip.js',
  'src/scene/core.js', 'src/scene/draw.js', 'src/scene/launch.js', 'src/scene/agents.js',
  'src/scene/frame.js', 'src/scene/fx.js',
];

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

// ---------- 补丁表 ----------
// 先做正则/跨文件通用替换（按顺序），再做逐文件精确替换（from 必须恰好命中 expect 次）。
const GLOBAL_PATCHES = [
  // 存档键命名空间改名：原版旧键（launchpad.*）不再使用，避免品牌串进入包体且新游戏无旧档可迁
  { id: '存档键 launchpad.*→starharbor.*', rx: /"launchpad\./g, to: '"starharbor.', expect: 4 },
  // window.localStorage -> OH.storage（原版所有 localStorage 触点都在 try/catch 内；spike 不启用持久化）
  { id: 'window.localStorage→OH.storage', rx: /window\.localStorage/g, to: 'OH.storage', expect: 2 },
  // 渲染像素比改由宿主桥提供
  { id: 'window.devicePixelRatio→OH.dpr', rx: /window\.devicePixelRatio\|\|1/g, to: 'OH.dpr||1', expect: 2 },
  // 其余 window 标识符 -> globalThis（沙箱里 globalThis = GameGlobal）
  { id: 'window→globalThis', rx: /(?<![\w$])window(?![\w$])/g, to: 'globalThis', expect: 19 },
  // 裸 localStorage -> OH.storage（仍在 try/catch 内）
  { id: 'localStorage→OH.storage', rx: /(?<![\w$.])localStorage(?![\w$])/g, to: 'OH.storage', expect: 14 },
  // clock.js 的 document.hidden（r=false 时不可达，仍清零）
  { id: 'document.hidden→OH.hidden', rx: /document\.hidden/g, to: 'OH.hidden', expect: 3 },
];

const PATCHES = [
  // ===== src/clock.js =====
  {
    file: 'src/clock.js', id: 'visibilitychange 监听→OH.onVisibility（r=false 不可达）',
    from: 'document.addEventListener("visibilitychange",(()=>{OH.hidden?D():f()}))',
    to: 'OH.onVisibility&&OH.onVisibility(()=>{OH.hidden?D():f()})', expect: 1,
  },
  { file: 'src/clock.js', id: 'location.search→OH.locationSearch', from: 'location.search', to: 'OH.locationSearch', expect: 1 },
  { file: 'src/clock.js', id: 'navigator.onLine→OH.onLine', from: 'navigator.onLine', to: 'OH.onLine', expect: 1 },

  // ===== src/util.js =====
  {
    file: 'src/util.js', id: 'matchMedia→OH.reducedMotion',
    from: 'matchMedia("(prefers-reduced-motion: reduce)").matches', to: 'OH.reducedMotion===true', expect: 1,
  },

  // ===== src/scene/core.js =====
  {
    file: 'src/scene/core.js', id: 'Mg() 调色板：getComputedStyle→OH.css',
    from: 'function Mg(){const t=getComputedStyle(document.documentElement);', to: 'function Mg(){const t=OH.css;', expect: 1,
  },
  {
    file: 'src/scene/core.js', id: 'Yg() 离屏画布→OH.createCanvas',
    from: 'const a=document.createElement("canvas");return a.width=t,a.height=e,n(a.getContext("2d")),PIXI.Texture.from(a)',
    to: 'const a=OH.createCanvas();return a.width=t,a.height=e,n(a.getContext("2d")),PIXI.Texture.from(a)', expect: 1,
  },
  {
    file: 'src/scene/core.js', id: 'Hg() 离屏画布→OH.createCanvas',
    from: 'function Hg(){const t=document.createElement("canvas");', to: 'function Hg(){const t=OH.createCanvas();', expect: 1,
  },
  {
    file: 'src/scene/core.js', id: 'Lg() 挂载点/Pixi 初始化：去掉 #sim/resizeTo，canvas 由宿主桥提供',
    from: 'const t=document.getElementById("sim"),e=new PIXI.Application;await e.init({resizeTo:t,background:"#000000",antialias:Q.name==="high",resolution:Math.min(OH.dpr||1,Q.dpr),autoDensity:!0,autoStart:!1,preference:"webgl"}),t.prepend(e.canvas),ig.app=e',
    to: 'const t=OH.viewport,e=new PIXI.Application;await e.init({canvas:OH.mainCanvas,width:t.clientWidth,height:t.clientHeight,background:"#000000",antialias:Q.name==="high",resolution:Math.min(OH.dpr||1,Q.dpr),autoDensity:!0,autoStart:!1,preference:"webgl"}),t.prepend(e.canvas),ig.app=e',
    expect: 1,
  },
  {
    file: 'src/scene/core.js', id: 'ResizeObserver→OH.onResize',
    from: 'try{new ResizeObserver((()=>zg())).observe(t)}catch{globalThis.addEventListener("resize",(()=>zg()))}',
    to: 'try{OH.onResize((()=>zg()))}catch{}', expect: 1,
  },
  {
    file: 'src/scene/core.js', id: 'zg() 取视口尺寸→OH.viewport',
    from: 'function zg(t){const e=document.getElementById("sim"),n=Qb.callouts,a=e.clientWidth,o=e.clientHeight;',
    to: 'function zg(t){const e=OH.viewport,n=Qb.callouts,a=e.clientWidth,o=e.clientHeight;', expect: 1,
  },
  {
    file: 'src/scene/core.js', id: 'Zg() 捏合提示元素：getElementById/createElement→OH',
    from: 'const e=document.getElementById("sim");return e?(t=ig.pinEl=document.createElement("div")',
    to: 'const e=OH.viewport;return e?(t=ig.pinEl=OH.el("div")', expect: 1,
  },
  {
    file: 'src/scene/core.js', id: 'fC() 船员角标元素→OH.el（OC.cards 未加载时不可达）',
    from: 'const s=document.createElement("div");s.className="crewr"', to: 'const s=OH.el("div");s.className="crewr"', expect: 1,
  },
  {
    file: 'src/scene/core.js', id: 'mC() 画质切换：querySelectorAll→OH.qsa（无节点，返回空数组）',
    from: 'document.querySelectorAll("[data-q]").forEach((n=>n.classList.toggle("on",n.dataset.q===t)))',
    to: 'OH.qsa("[data-q]").forEach((n=>n.classList.toggle("on",n.dataset.q===t)))', expect: 1,
  },

  // ===== src/scene/launch.js =====
  {
    file: 'src/scene/launch.js', id: 'ea() 标注 div→OH.el',
    from: 'const T=document.createElement("div");return T.className="co "+k', to: 'const T=OH.el("div");return T.className="co "+k', expect: 1,
  },
  {
    file: 'src/scene/launch.js', id: 'ea() 命中 button→OH.el',
    from: 'const k=document.createElement("button");return k.type="button"', to: 'const k=OH.el("button");return k.type="button"', expect: 1,
  },
  {
    file: 'src/scene/launch.js', id: 'lo() 导航按钮宽度：getElementById→null',
    from: 'document.getElementById(s)', to: 'null', expect: 2,
  },
  {
    file: 'src/scene/launch.js', id: 'ht() 飘字：无覆盖层直接返回；元素→OH.el',
    from: 'const a=Qb.fxl;if(!a||!e&&a.querySelectorAll(".vfl").length>=8)return!1;const s=document.createElement("div");',
    to: 'const a=Qb.fxl;if(!OH.overlay||!a)return!1;const s=OH.el("div");', expect: 1,
  },
  {
    file: 'src/scene/launch.js', id: '样式注入：createElement("style")→OH.el',
    from: 'try{const t=document.createElement("style");', to: 'try{const t=OH.el("style");', expect: 1,
  },
  {
    file: 'src/scene/launch.js', id: '样式注入：document.head→OH.head',
    from: 'document.head.appendChild(t)', to: 'OH.head.appendChild(t)', expect: 1,
  },

  // ===== src/game.js =====
  {
    file: 'src/game.js', id: 'game.js 的 const OC 声明改为对 preamble var OC 的赋值（避免与常量声明冲突）',
    from: ',OC=globalThis.OC=globalThis.OC||{};OC.screens=OC.screens||{};',
    to: ';OC=globalThis.OC=globalThis.OC||{};OC.screens=OC.screens||{};', expect: 1,
  },

  // ===== src/scene/frame.js =====
  {
    file: 'src/scene/frame.js', id: 'bnLead() 瓶颈引线：无覆盖层直接返回',
    from: 'function bnLead(t,o){let n=ig.bnLeadEl;', to: 'function bnLead(t,o){if(!OH.overlay)return;let n=ig.bnLeadEl;', expect: 1,
  },
  {
    file: 'src/scene/frame.js', id: 'bnLead() createElementNS→OH.el（不可达分支）',
    from: 'n=ig.bnLeadEl=document.createElementNS(UI,"svg")', to: 'n=ig.bnLeadEl=OH.el("svg")', expect: 1,
  },

  // ===== src/scene/fx.js =====
  {
    file: 'src/scene/fx.js', id: 'MV() 捏合提示元素→OH.el',
    from: 's=ig.peekLbl=document.createElement("div")', to: 's=ig.peekLbl=OH.el("div")', expect: 1,
  },
  {
    file: 'src/scene/fx.js', id: 'fC() 船员空位提示：innerHTML 图标→无覆盖层直接清空文本（占位元素不渲染）',
    from: 'a.innerHTML=\'<i style="display:inline-block;width:11px;height:7px;margin-right:4px;border:1px dashed #6b8f7c;vertical-align:-1px"></i>\'.repeat(Math.min(i,3))+\'<span style="margin-left:4px"></span>\',a.lastChild.textContent=I)',
    to: 'a.textContent="",a.lastChild.textContent=I)', expect: 1,
  },

  // ===== M1-2：包内零 DOM 方法名 / 零品牌串（覆盖层不渲染，占位元素仅承接属性写入）=====
  {
    file: 'src/scene/core.js', id: '清空 pinEl：innerHTML→textContent',
    from: 'ig.pinEl&&(ig.pinEl.innerHTML="")', to: 'ig.pinEl&&(ig.pinEl.textContent="")', expect: 1,
  },
  {
    file: 'src/scene/core.js', id: 'callout 图标：innerHTML→textContent（占位元素）',
    from: 's.innerHTML=i.icon', to: 's.textContent=i.icon', expect: 1,
  },
  {
    file: 'src/scene/core.js', id: 'dC() 命中区查询：querySelectorAll→OH.qsa',
    from: 'Qb.callouts.querySelectorAll(".hit")', to: 'OH.qsa(".hit")', expect: 1,
  },
  {
    file: 'src/scene/core.js', id: 'fC() 船员角标查询：querySelectorAll→OH.qsa',
    from: 'e.querySelectorAll(".crewr")', to: 'OH.qsa(".crewr")', expect: 1,
  },
  {
    file: 'src/scene/core.js', id: '画布内 "$" 图标字体：去掉原版字体名（回退系统等宽字体）',
    from: 'e.font=\'700 25px "JetBrains Mono", Menlo, Consolas, monospace\'', to: 'e.font=\'700 25px Menlo, Consolas, monospace\'', expect: 1,
  },
  {
    file: 'src/scene/launch.js', id: 'ea() 清空标注容器：innerHTML→textContent',
    from: 'o.innerHTML="",Aw={},_w=[]', to: 'o.textContent="",Aw={},_w=[]', expect: 1,
  },
  {
    file: 'src/scene/launch.js', id: 'ea() 标注内容/命中区：innerHTML→textContent，querySelectorAll→OH.qsa',
    from: 'T.innerHTML=b,o.appendChild(T),_w.push([T,d]),T.querySelectorAll("[data-v]").forEach((G=>Aw[G.dataset.v]=G)),T}',
    to: 'T.textContent=b,o.appendChild(T),_w.push([T,d]),OH.qsa("[data-v]").forEach((G=>Aw[G.dataset.v]=G)),T}', expect: 1,
  },
  {
    file: 'src/scene/frame.js', id: 'bnLead() SVG 内容：innerHTML→textContent（overlay=null 不可达分支）',
    from: 'n.innerHTML=\'<polyline/><circle r="2.4"/><text>BOTTLENECK</text><rect class="bx"/>\'',
    to: 'n.textContent=""', expect: 1,
  },

  // ===== D3（发射失效率与可靠性科技）：原成功分支之前插入独立判定钩子；存档透传 meta.reliability =====
  // 判定只在实时 tick（tick(true) 传入统计对象 o）生效；离线/追赶（tick(false)/Bf/advance 传 null）不判定、不扣费。
  // OH.relFail 由宿主（venue.js → gameplay/launch-reliability.js）提供；未提供（如数值基线 bundle 环境）时恒走原成功分支。
  {
    file: 'src/rocket/sim.js', id: 'D3 发射分支前置 OH.relFail 判定（失败：不 launches++/不发 flight/不发 orbit 收益）',
    from: '}else if(a.pad===2&&(a.padT+=r,a.padT>=t.countSec)){a.pad=0,e.launches++,a.launchT=e.t,t.orbit>0&&K(t.orbit*t.payMult);',
    to: '}else if(a.pad===2&&(a.padT+=r,a.padT>=t.countSec)){if(o&&OH.relFail&&OH.relFail(n,e,a,t,c)){a.pad=0,a.launchT=e.t,a.load=0,a.padT=0,a.crew=0,a.cb=0,a.chand=0;continue}a.pad=0,e.launches++,a.launchT=e.t,t.orbit>0&&K(t.orbit*t.payMult);',
        expect: 1,
  },
  {
    file: 'src/game.js', id: 'D3 wu() 透传 meta.reliability（白名单字段；无字段时不写入，旧档数值与存档 JSON 不变）',
    from: 'typeof e.userId=="string"&&e.userId.length>=8&&(t.userId=e.userId),t}',
    to: 'typeof e.userId=="string"&&e.userId.length>=8&&(t.userId=e.userId),e.reliability&&typeof e.reliability=="object"&&(t.reliability={v:1,level:e.reliability.level|0,attempts:e.reliability.attempts|0,wins:e.reliability.wins|0,fails:e.reliability.fails|0,fees:+e.reliability.fees||0,rng:e.reliability.rng>>>0}),t}',
    expect: 1,
  },

  // ===== D2 玩法 A「星轨校准」：存档透传 meta.orbitCal（白名单字段；无字段时不写入，旧档与原数值不变） =====
  {
    file: 'src/game.js', id: 'D2 星轨校准：wu() 白名单透传 meta.orbitCal（缺失时不写入，旧档与原数值不变）',
    from: 'rng:e.reliability.rng>>>0}),t}',
    to: 'rng:e.reliability.rng>>>0}),e.orbitCal&&typeof e.orbitCal=="object"&&(t.orbitCal={v:1,points:e.orbitCal.points|0,current:e.orbitCal.current|0,solved:Array.isArray(e.orbitCal.solved)?e.orbitCal.solved.slice(0,40):[],skipped:Array.isArray(e.orbitCal.skipped)?e.orbitCal.skipped.slice(0,40):[],daily:e.orbitCal.daily&&typeof e.orbitCal.daily=="object"?{date:String(e.orbitCal.daily.date==null?"":e.orbitCal.daily.date).slice(0,10),done:!!e.orbitCal.daily.done,doubled:!!e.orbitCal.daily.doubled}:{date:"",done:false,doubled:false}}),t}',
    expect: 1,
  },

  // ===== D2 玩法 B「星港观景台」：存档透传 meta.atrium（白名单字段；无字段时不写入，旧档与原数值不变） =====
  {
    file: 'src/game.js', id: 'D2 星港观景台：wu() 白名单透传 meta.atrium（缺失时不写入，旧档与原数值不变）',
    from: 'doubled:!!e.orbitCal.daily.doubled}:{date:"",done:false,doubled:false}}),t}',
    to: 'doubled:!!e.orbitCal.daily.doubled}:{date:"",done:false,doubled:false}}),e.atrium&&typeof e.atrium=="object"&&(t.atrium={v:1,owned:Array.isArray(e.atrium.owned)?e.atrium.owned.slice(0,40):[],placed:e.atrium.placed&&typeof e.atrium.placed=="object"?{bay:String(e.atrium.placed.bay==null?"":e.atrium.placed.bay).slice(0,24),sky:String(e.atrium.placed.sky==null?"":e.atrium.placed.sky).slice(0,24),sign:String(e.atrium.placed.sign==null?"":e.atrium.placed.sign).slice(0,24),rocket:String(e.atrium.placed.rocket==null?"":e.atrium.placed.rocket).slice(0,24),badge:String(e.atrium.placed.badge==null?"":e.atrium.placed.badge).slice(0,24)}:{}}),t}',
    expect: 1,
  },

  // ===== UI 布局修复：原版场景只渲染在 HUD 与底部面板之间的可见区域（对应原版 #sim 视口）；全屏画布仅作宿主，UI 叠加其上 =====
  // OH.viewport 由 orig-host 提供 clientWidth/clientHeight/oy：UI 层挂载后按底部面板顶边调用 OH.setViewport()，
  // zg() 重算相机/世界布局（ig.W/ig.H）并把世界容器下移到 oy（HUD 底边），底部面板区域不再压在场景上。
  {
    file: 'src/scene/core.js', id: 'zg() 世界容器按 OH.viewport.oy 下移（场景渲染在 HUD 与底部面板之间；未设置时 oy=0）',
    from: 'ig.world&&(ig.world.scale.set(l),ig.world.position.set(ig.ox,0))',
    to: 'ig.world&&(ig.world.scale.set(l),ig.world.position.set(ig.ox,OH.viewport.oy||0))',
    expect: 1,
  },
  {
    file: 'src/scene/core.js', id: 'mC() 画质切换的 renderer.resize 改用整窗尺寸 OH.winW/winH（避免缩成场景视口尺寸裁掉全屏 UI）',
    from: 'const n=Math.min(OH.dpr||1,Q.dpr),a=$("sim");try{ig.app.renderer.resize(a.clientWidth,a.clientHeight,n)}catch{}',
    to: 'const n=Math.min(OH.dpr||1,Q.dpr),a=$("sim");try{ig.app.renderer.resize(OH.winW||a.clientWidth,OH.winH||a.clientHeight,n)}catch{}',
    expect: 1,
  },

  // ===== D4 回收场扩展：回收失败触发维修 + 维修期间暂停发起新发射 + 存档透传 meta.recovery =====
  // OH.recMiss / OH.recPaused 由宿主（venue.js → gameplay/recovery-site.js）提供；未提供（如数值基线 bundle 环境）时恒走原逻辑。
  // 维修只在实时 tick（tick(true) 传入统计对象 o）触发；离线/追赶（o 为 null）不触发、不改 catchP/foodPay 与随机流。
  {
    file: 'src/rocket/sim.js', id: 'D4 助推器回收失败钩子 OH.recMiss（仅实时 tick 且已建着陆场 built 时触发；不改 catchP/foodPay）',
    from: ':(e.splashed++,o&&(o.foodMiss++,o.left+=l)),e.landed.push(',
    to: ':(a.built&&o&&OH.recMiss&&OH.recMiss(n,e,a,t),e.splashed++,o&&(o.foodMiss++,o.left+=l)),e.landed.push(',
    expect: 1,
  },
  {
    file: 'src/rocket/sim.js', id: 'D4 自动发射上架（rollout）前置 OH.recPaused 判定（维修期间不发起新发射；已在空中的发射按原逻辑完成）',
    from: ',e.ready)for(let c=0;c<f;c++){const a=d[c];if(a.pad===0&&a.roll<0&&',
    to: ',e.ready&&!(OH.recPaused&&OH.recPaused(n,e,t)))for(let c=0;c<f;c++){const a=d[c];if(a.pad===0&&a.roll<0&&',
    expect: 1,
  },
  {
    file: 'src/game.js', id: 'D4 回收场：wu() 白名单透传 meta.recovery（缺失时不写入，旧档与原数值不变）',
    from: 'badge:String(e.atrium.placed.badge==null?"":e.atrium.placed.badge).slice(0,24)}:{}}),t}',
    to: 'badge:String(e.atrium.placed.badge==null?"":e.atrium.placed.badge).slice(0,24)}:{}}),e.recovery&&typeof e.recovery=="object"&&(t.recovery={v:1,site:e.recovery.site==="desert"?"desert":"sea",unlocked:Array.isArray(e.recovery.unlocked)?e.recovery.unlocked.filter((function(x){return typeof x=="string"})).slice(0,8):[],repairUntil:+e.recovery.repairUntil||0}),t}',
    expect: 1,
  },

  // ===== D9 星图与航程里程碑（原版 src/rocket/height.js 语义）：cO 科技口径 + Nu 收入倍率 + wu 透传 alt + sim 落地提交 =====
  // cO.techMult/techPart 接原版 OC.rocketTech（延时读取，bundle 末尾才挂到 OC 上）；无研发时 height()=1 → 基础 40 KM 不变。
  {
    file: 'src/rocket/config.js', id: 'D9 cO.techMult/techPart 接 OC.rocketTech（HUD KM 与研发头卡同口径）',
    from: 'cO={start:40,jitter:.03,techMult:null,techPart:null,incomePer:.1,',
    to: 'cO={start:40,jitter:.03,techMult:function(){var m=OC.rocketTech;return m&&typeof m.height=="function"?m.height():1},techPart:function(t,e,n){var m=OC.rocketTech;return m&&typeof m.heightMult=="function"?m.heightMult(t,e,n):1},incomePer:.1,',
    expect: 1,
  },
  {
    file: 'src/game.js', id: 'D9 Nu() 收入倍率 ×OCG.alt.incomeX()（未安装/未达成时严格 ×1）',
    from: 'function Nu(){const e=el.meta.ent;return(e.income3x?3:e.income2x?2:1)*Iu()}',
    to: 'function Nu(){const e=el.meta.ent,t=(e.income3x?3:e.income2x?2:1)*Iu();return typeof OCG<"u"&&OCG.alt&&typeof OCG.alt.incomeX=="function"?t*(+OCG.alt.incomeX()||1):t}',
    expect: 1,
  },
  {
    file: 'src/game.js', id: 'D9 wu() 保留并归一化 meta.alt（白名单不含 alt，原版 height.js 的 wu 包裹写法）',
    from: 'repairUntil:+e.recovery.repairUntil||0}),t}',
    to: 'repairUntil:+e.recovery.repairUntil||0}),e.alt&&typeof e.alt=="object"&&(t.alt=typeof OCG<"u"&&OCG.alt&&typeof OCG.alt.normalizeRaw=="function"?OCG.alt.normalizeRaw(e.alt):e.alt),t}',
    expect: 1,
  },
  {
    file: 'src/rocket/sim.js', id: 'D9 每次飞行落地高度提交给 OCG.alt.submit(h)（未安装时不生效，不进入存档/收益）',
    from: 'e.altBest>=h||(e.altBest=h),e.kmFlown+=h,e.flights.push(',
    to: 'e.altBest>=h||(e.altBest=h),e.kmFlown+=h,typeof OCG<"u"&&OCG.alt&&typeof OCG.alt.submit=="function"&&OCG.alt.submit(h),e.flights.push(',
    expect: 1,
  },

  // ===== D10 场景覆盖层：标注内容走 OH.ovHtml（虚拟节点宿主解析 HTML-lite）；命中回调改走 OH.ovHit 并透传返回值 =====
  {
    file: 'src/scene/launch.js', id: 'D10 ea() 标注内容：textContent→OH.ovHtml（虚拟节点解析 <br>/<span>）',
    from: 'T.textContent=b,o.appendChild(T)', to: 'OH.ovHtml(T,b),o.appendChild(T)', expect: 1,
  },
  {
    file: 'src/scene/launch.js', id: 'D10 ea() 命中回调：$b→OH.ovHit（未加载 cards.js；return 透传结果，f._k/_u 记录 key/unit 供 hitList）',
    from: 'a=(d,x)=>()=>{try{$b(d,x)}catch(el){console.error(el)}}',
    to: 'a=(d,x)=>{const f=()=>{try{return OH.ovHit?OH.ovHit(d,x):0}catch(el){console.error(el)}};f._k=d;f._u=x;return f}', expect: 1,
  },
  // ===== D11 音效与反馈：jobFx 完成时通知 venue（原版 ui/jobs.js 未随包加载，仅 preamble 空桩） =====
  {
    file: 'preamble', id: 'D11 jobFx(h) 调用 OH.onJob(h)（宿主反馈桥；异常吞掉保持原版空桩的无害语义）',
    from: 'function jobFx() {} function GG() {} function emit() {}',
    to: 'function jobFx(h){if(OH.onJob)try{OH.onJob(h)}catch(e){}} function GG() {} function emit() {}',
    expect: 1,
  },
];

// 残留 token 检查（最终 bundle 内，不含注入 preamble 的注释/字符串）
const RESIDUAL = [
  { name: 'document.', rx: /document\./g, expectZero: true },
  { name: 'getComputedStyle', rx: /getComputedStyle/g, expectZero: true },
  { name: 'ResizeObserver', rx: /ResizeObserver/g, expectZero: true },
  { name: 'createElementNS', rx: /createElementNS/g, expectZero: true },
  { name: 'createElement(', rx: /createElement\(/g, expectZero: true },
  { name: 'getElementById', rx: /getElementById/g, expectZero: true },
  { name: 'localStorage', rx: /localStorage/g, expectZero: true },
  { name: 'matchMedia', rx: /matchMedia/g, expectZero: true },
  { name: 'window.', rx: /window\./g, expectZero: true },
  { name: 'window(bare)', rx: /(?<![\w$])window(?![\w$])/g, expectZero: true },
  // M1-2：包内零 DOM 方法名与零品牌/字体串（scan.mjs 对主包业务代码同口径审计）
  { name: '.innerHTML', rx: /\.innerHTML\b/g, expectZero: true },
  { name: 'querySelector', rx: /\bquerySelector(All)?\b/g, expectZero: true },
  { name: 'brand/font（launchpad|jetbrains|idle rocket|firebase|…）', rx: /chakra|jetbrains|idle\s*rocket|launchpad|firebase|oc-?native|cordova|adcolony|applovin/gi, expectZero: true },
  // 白名单：均为不可达分支或被 typeof 保护（在报告中记录数量，不要求为 0）
  { name: 'navigator（release-guard typeof 保护）', rx: /(?<![\w$])navigator(?![\w$])/g, expectZero: false, allow: 3 },
  { name: 'fetch(（clock 校准源，r=false 不可达）', rx: /(?<![\w$.])fetch\(/g, expectZero: false, allow: 2 },
  { name: 'eval(（原版无）', rx: /(?<![\w$.])eval\(/g, expectZero: true },
  { name: 'new Function（原版无）', rx: /new Function\b/g, expectZero: true },
];

function main() {
  if (!fs.existsSync(PUB)) throw new Error('原版 public 目录不存在: ' + PUB);
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // 1) 读取 25 个源文件
  const src = new Map();
  let totalBytes = 0;
  for (const f of FILES) {
    const abs = path.join(PUB, f);
    if (!fs.existsSync(abs)) throw new Error('缺少原版脚本: ' + f);
    const text = fs.readFileSync(abs, 'utf8');
    src.set(f, text);
    totalBytes += Buffer.byteLength(text);
  }

  // 2) 从 chip.js 提取 Yw()（venue 的 ta() 末尾调用；chip.js 未随包加载）
  const chipPath = path.join(PUB, 'src/scene/chip.js');
  const chip = fs.existsSync(chipPath) ? fs.readFileSync(chipPath, 'utf8') : '';
  const ywStart = chip.indexOf('function Yw(){');
  const ywEnd = chip.indexOf('const Xw=', ywStart);
  let ywSrc = '';
  if (ywStart >= 0 && ywEnd > ywStart) {
    ywSrc = chip.slice(ywStart, ywEnd).trim();
    if (!/^function Yw\(\)\{[\s\S]*\}$/.test(ywSrc) || !ywSrc.includes('ig.selG')) {
      throw new Error('chip.js Yw() 提取结果不符合预期: ' + ywSrc.slice(0, 80));
    }
  } else {
    throw new Error('未能在 chip.js 中定位 function Yw() { ... } const Xw=');
  }

  // 2b) 从 ui/hud.js 提取 OG()（tiers/chip.js 在加载时把它包装成 venue 版本；game.js 在晋升流程里调用）
  const hudPath = path.join(PUB, 'src/ui/hud.js');
  const hud = fs.existsSync(hudPath) ? fs.readFileSync(hudPath, 'utf8') : '';
  const ogStart = hud.indexOf('function OG(){');
  const ogEnd = hud.indexOf('const _G=', ogStart);
  let ogSrc = '';
  if (ogStart >= 0 && ogEnd > ogStart) {
    ogSrc = hud.slice(ogStart, ogEnd).trim();
    if (!/^function OG\(\)\{[\s\S]*\}$/.test(ogSrc) || !ogSrc.includes('el.sim.state')) {
      throw new Error('hud.js OG() 提取结果不符合预期: ' + ogSrc.slice(0, 80));
    }
  } else {
    throw new Error('未能在 ui/hud.js 中定位 function OG() { ... } const _G=');
  }

  // 3) 打补丁
  const patchLog = [];
  const fileLog = [];
  let patchSeq = 0;
  for (const f of FILES) {
    let code = src.get(f);
    const before = code;
    const applied = [];
    for (const p of GLOBAL_PATCHES) {
      const hits = (code.match(p.rx) || []).length;
      if (hits > 0) code = code.replace(p.rx, () => p.to);
      applied.push({ seq: ++patchSeq, scope: 'global', id: p.id, count: hits });
    }
    for (const p of PATCHES) {
      if (p.file !== f) continue;
      const parts = code.split(p.from);
      const hits = parts.length - 1;
      if (hits !== p.expect) {
        throw new Error(`补丁未按预期命中 ${f} :: ${p.id} (expect ${p.expect}, got ${hits}) :: ${p.from.slice(0, 90)}`);
      }
      code = parts.join(p.to);
      applied.push({ seq: ++patchSeq, scope: 'file', id: p.id, count: hits });
    }
    src.set(f, code);
    fileLog.push({
      file: f, bytes: Buffer.byteLength(before), patchedBytes: Buffer.byteLength(code),
      changed: before !== code, patches: applied.filter((a) => a.count > 0),
    });
    for (const a of applied) if (a.count > 0) patchLog.push({ file: f, ...a });
  }

  // 校验全局替换总命中数（避免个别文件命中数变化时静默通过）
  const globalHits = {};
  for (const a of patchLog) {
    if (a.scope === 'global') globalHits[a.id] = (globalHits[a.id] || 0) + a.count;
  }
  for (const p of GLOBAL_PATCHES) {
    const got = globalHits[p.id] || 0;
    if (got !== p.expect) throw new Error(`全局补丁命中总数不符 ${p.id}: expect ${p.expect}, got ${got}`);
  }

  // 4) 注入 preamble（未随包加载模块的顶层符号 + 宿主桥）与尾部导出
  let preamble = [
    '// ---- M1 preamble（非原版代码；补足未加载模块的顶层符号，全部经宿主桥 OH）----',
    '// 宿主桥与 Pixi 从 globalThis 取（小游戏 CommonJS 运行时与沙箱 loader 都能解析；宿主在加载 bundle 前写入）',
    'var OH = globalThis.OH;',
    'var PIXI = globalThis.PIXI;',
    'var OC = globalThis.OC = globalThis.OC || {};',
    'let Aw = {}, _w = [];',
    'const Qm = { on: true, pin: -1, forceCalm: false, saver: false, osLow: false, batLow: false, thermal: 0, level: 0, calm: false, motion: 1, target: 60, res: 0 };',
    'const $ = function (id) { return OH.byId(id); };',
    'const Qb = OH.qb;',
    '// Yw() 原样取自 src/scene/chip.js（未随包加载）：venue 的 ta() 末尾调用；同时补上 chip.js 声明的 Aw/_w。',
    ywSrc,
    '// OG() 原样取自 src/ui/hud.js（未随包加载）：tiers/chip.js 加载时会将其替换为 venue 版本。',
    ogSrc,
    '// ui/hud.js 的硬币/持有现金记账钩子（hud.js 未随包加载；M1-3 起帧循环调用原版 tick()/save() 需要）：',
    '// 原版在 HUD 可见（LG 为真）时把 tickNet 记入 el.cashHeld 并生成金币，由金币动画归账，save() 时用 xG() 把未归账金额加回。',
    '// 本包尚未重建 HUD 金币层：LG() 恒 false，yG() 直接走 TG()（无金币时等价于不截留），金额始终留在 sim.state.cash。',
    'function xG() { const a = ig.coins || []; let t = el.cashHeld || 0; for (let i = 0; i < a.length; i++) t += a[i].amt || 0; return t; }',
    'function TG() { const t = el.sim && el.sim.state; if (!t) return; t.cash += xG(); el.cashHeld = 0; const a = ig.coins || []; for (let i = 0; i < a.length; i++) a[i].amt = 0; }',
    'function LG() { return false; }',
    'function yG(t) { const e = t.tickNet || 0; if (!LG()) { TG(); return; } if (e > 0) { el.cashHeld += e; t.cash -= e; } }',
    '// 未随包加载的 UI 模块函数占位（M2 在 Pixi 上重建 UI 前为无害空操作）：',
    '// 原版逻辑路径（离线结算收尾、站点建成、到站、发射奖励等）会调用它们刷新 DOM 覆盖层/弹窗/任务面板。',
    'function showPopup() {} function HO() {} function Eb() {} function updateJobs() {} function Id() {}',
    'function FG() {} function jO() {} function VC() {} function wT() {}',
    '// M1-5：合约完成/晋升/目标阶梯路径引用的未随包 UI/宿主函数（ui/jobs.js jobFx、ui/hud.js GG、host.js emit）：',
    'function jobFx() {} function GG() {} function emit() {}',
    '// D10 场景覆盖层：原版 src/ui/dom.js 未随包加载，补齐其文本/类/颜色写入器（虚拟节点语义由 OH.overlay 承接）：',
    'function tj(t,e){if(!t||t._t===e)return;t._t=e;t.textContent=e}',
    'function ej(t,e){if(t&&t._c!==e){t._c=e;t.style.color=e}}',
    'function oj(t,e,o){if(t&&t.classList.contains(e)!==!!o)t.classList.toggle(e,!!o)}',
  ].join('\n');

  // D11 66 号补丁：preamble 在文件补丁之后拼装，单独在此应用并计入 patchLog（seq 66）。
  for (const p of PATCHES) {
    if (p.file !== 'preamble') continue;
    const parts = preamble.split(p.from);
    const hits = parts.length - 1;
    if (hits !== p.expect) {
      throw new Error(`补丁未按预期命中 preamble :: ${p.id} (expect ${p.expect}, got ${hits})`);
    }
    preamble = parts.join(p.to);
    patchLog.push({ file: 'preamble', seq: ++patchSeq, scope: 'preamble', id: p.id, count: hits });
  }

  const exportTail = [
    '// ---- M1 尾部导出（供 venue 入口的驱动循环 / 启动读档 / 快照读取）----',
    'OH.api = {',
    '  el: el, ig: ig, OCG: OCG, ZOOM: ZOOM, Qm: Qm, mg: mg, ug: ug, yg: yg, ou: ou, xS: xS,',
    '  Lg: Lg, WI: WI, au: au, cC: cC, zg: zg,',
    '  tick: tick, save: save, load: load, iy: iy, Gy: Gy, Ay: Ay, wu: wu, Ny: Ny,',
    '  XM: XM, $M: $M, rM: rM, Um: Um, Gm: Gm, Zf: Zf, Mm: Mm, jf: jf, oS: oS, hS: hS,',
    '  runOffline: runOffline, Bf: Bf, Bu: Bu, Au: Au, eF: eF,',
    '  // M1-4：重建首屏 UI 层所需的原版判定/数据函数（卡片可买性、解锁价、收入速率、任务进展）',
    '  Du: Du, _u: _u, Ku: Ku, Yu: Yu, qu: qu, lf: lf, incomeAvg: incomeAvg, Ru: Ru,',
    '  // M1-4b（覆盖补测）：原版 tier1 解锁集合 cS（原版 rocket/config.js 运行时会清空；测试可临时 push 注入解锁锁卡）',
    '  cS: cS,',
    '  // D6 商店/广告激励中心：授予 2× 收入增益（meta.boosts.adLeft）后调用原版 Tu() 重算经济配置与 el.econBX（原版 addBoost 同样调用 Tu）',
    '  Tu: Tu,',
    '  // D9 星图：运行时里程碑配置 cO（含 systems.js 追加后的 45 项与 cO.sys 两星系）与迁站函数 moveUp（只导出，不调用）',
    '  cO: cO, moveUp: moveUp,',
    '  // D10 场景覆盖层：原版 src/ui/hud.js 由 5Hz 周期调用 hC() 刷新动态槽位（未随包加载）',
    '  hC: hC,',
    '  getQ: function () { return Q; }',
    '};',
  ].join('\n');

  const header = '/* 由 scripts/m1/build-orig.mjs 生成：原版逻辑与 venue 场景补丁拼接。勿手改。 */\n';
  const body = FILES.map((f) => `\n// ==== ${f} ====\n${src.get(f)}`).join('\n');
  const bundle = header + '(function () {\n"use strict";\n' + preamble + '\n' + body + '\n' + exportTail + '\n})();\n';

  // 5) 语法校验（只编译不执行）
  try {
    new vm.Script(bundle, { filename: 'm1-orig-bundle.js' });
  } catch (e) {
    throw new Error('bundle 语法校验失败: ' + (e && e.stack || e));
  }

  // 6) 残留 token 扫描（只扫原版拼接代码：body + preamble，不含头部注释）
  const scanText = preamble + '\n' + body;
  const residual = {};
  let residualOk = true;
  for (const r of RESIDUAL) {
    const hits = (scanText.match(r.rx) || []).length;
    residual[r.name] = hits;
    if (r.expectZero && hits !== 0) residualOk = false;
    if (!r.expectZero && r.allow != null && hits > r.allow) residualOk = false;
  }
  const ctxs = [];
  for (const r of RESIDUAL) {
    if (!r.expectZero) continue;
    let m;
    const rx = new RegExp(r.rx.source, 'g');
    let n = 0;
    while ((m = rx.exec(scanText)) && n < 6) {
      ctxs.push({ token: r.name, ctx: scanText.slice(Math.max(0, m.index - 60), m.index + 80) });
      n++;
    }
  }

  // 7) 写产物
  const bundlePath = path.join(OUT_DIR, 'bundle.js');
  fs.writeFileSync(bundlePath, bundle);
  let pkgInfo = null;
  if (PKG) {
    fs.mkdirSync(path.dirname(PKG_BUNDLE), { recursive: true });
    fs.writeFileSync(PKG_BUNDLE, bundle);
    pkgInfo = { path: PKG_BUNDLE, bytes: Buffer.byteLength(bundle), sha256: sha256(bundle) };
  }
  const report = {
    generatedAt: new Date().toISOString(),
    pub: PUB,
    outDir: OUT_DIR,
    sourceCount: FILES.length,
    sourceBytes: totalBytes,
    sources: FILES,
    injected: {
      preambleSymbols: ['OC', 'Aw', '_w', 'Qm', 'Qb', '$', 'Yw', 'OG'],
      // M1-3：ui/hud.js 记账钩子（xG/TG/LG/yG）+ 未随包 UI 模块的空操作占位
      preambleHooks: ['xG', 'TG', 'LG', 'yG'],
      preambleDom: ['tj', 'ej', 'oj'],
      preambleUiStubs: ['showPopup', 'HO', 'Eb', 'updateJobs', 'Id', 'FG', 'jO', 'VC', 'wT', 'jobFx', 'GG', 'emit'],
      ywFromChip: { bytes: ywSrc.length },
      ogFromHud: { bytes: ogSrc.length },
      omitted: ['src/scene/chip.js'],
    },
    patches: patchLog,
    files: fileLog,
    residual,
    residualOk,
    residualContexts: ctxs,
    bundle: {
      path: bundlePath,
      bytes: Buffer.byteLength(bundle),
      sha256: sha256(bundle),
      syntaxOk: true,
    },
    pkg: pkgInfo,
  };
  fs.writeFileSync(path.join(OUT_DIR, 'patch-report.json'), JSON.stringify(report, null, 2) + '\n');
  if (PKG) {
    const artDir = path.join(ROOT, 'artifacts', 'm1');
    fs.mkdirSync(artDir, { recursive: true });
    fs.writeFileSync(path.join(artDir, 'patch-report.json'), JSON.stringify(report, null, 2) + '\n');
  }

  console.log(`sources: ${FILES.length} files, ${totalBytes} B`);
  console.log(`patches applied: ${patchLog.length}`);
  console.log('residual:', JSON.stringify(residual));
  console.log(`bundle: ${bundlePath} (${Buffer.byteLength(bundle)} B, sha256 ${report.bundle.sha256.slice(0, 12)})`);
  if (pkgInfo) console.log(`pkg bundle: ${PKG_BUNDLE} (${pkgInfo.bytes} B, sha256 ${pkgInfo.sha256.slice(0, 12)})`);
  if (!residualOk) {
    console.error('RESIDUAL CHECK FAILED');
    for (const c of ctxs) console.error('  ', c.token, JSON.stringify(c.ctx));
    process.exit(1);
  }
  console.log('RESULT: PASS');
}

main();

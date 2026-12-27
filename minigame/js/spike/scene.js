'use strict';
// M0 验证场景（原作「2D 工程蓝图线稿风」方向稿 + 原作三阶段发射模型）：
//  - 全部视觉由 2D 离屏 canvas 程序化绘制（纯线稿：无渐变、无高光、无拟物材质）-> PIXI.Texture，不引入任何图片素材；
//  - 场景构图对照原作主屏：顶部两栏 HUD + 信息行（70/30 分隔），左侧发射区（琥珀线稿工厂 / 青色发射轨 / 白色线稿火箭），
//    右侧海上着陆区（紫色桁架回收塔 + 青色捕捉臂 + D4 回收船）；底部为提示条 / 页签按钮 / 升级卡 / 5 图标导航；
//  - 发射模型对照原作 src/scene/launch.js + src/rocket/sim.js：
//      点火蓄能：countSec = extraSpeed(3.75) / (k * extraMult(1)) = 3.75s（台面低尾焰 + 冒烟）；
//      升空加速：sepSec = 2.6s，升空高度 = Kt * M^2（Kt = max(120, horizon-150)，M = t/sepSec，零初速匀加速）；
//      清场冷却：clearSec = 1.2s（等待火箭回到台面）。
//  - 合成场景仍覆盖：Graphics、Sprite（图集子纹理 + 程序化纹理）、Text（中文换行/测量）、TilingSprite、
//    ParticleContainer ×2（两种属性布局）、烟雾/火星对象池、自建命中测试按钮、分包状态提示条。

const money = require('../core/money.js');

const FONT = 'sans-serif';
const FONT_M = 'monospace';
const SHIP_BOB_AMP = 2.5;       // px，±2.5
const SHIP_TILT_DEG = 1.6;      // 度，±1.6
const SHIP_BOB_PERIOD = 3.2;    // 秒

// 原作发射时序（站点 0 / 1 级默认值）
const CHARGE_SEC = 3.75;        // LAUNCH TIME：extraSpeed base 3.75 / extraMult 1
const ASCENT_SEC = 2.6;         // sepSec：站点 0 默认 2.6
const CLEAR_SEC = 1.2;          // clearSec：默认 1.2
const LAUNCH_SPAN = CHARGE_SEC + ASCENT_SEC;

// 全屏统一的 24px 细蓝图网格（三张底图按全局坐标对齐绘制）
const GRID = 24;
const GRID_OX = 4;
const GRID_OY = 8;

// Pixi Graphics 用色（数字）
const COL = {
  bg: 0x040916,
  ink: 0xe6f3ff,
  ink2: 0x9fb6d4,
  ink3: 0x55698a,
  amber: 0xf9ba5b,
  amberHot: 0xffb23e,
  cyan: 0x76ccee,
  teal: 0x3ccdff,
  purple: 0x7e74cb,
  green: 0x46e08a,
  red: 0xff5a6a,
  hudLine: 0x1d3253,
  hudDim: 0x3c5a8c
};

// canvas 2D 用色（字符串）
const PAL = {
  bg: '#040916',
  bgDeep: '#040913',
  sea: '#051320',
  grid: 'rgba(74,120,184,0.085)',
  white: '#e6f3ff',
  inkDim: '#d8e0eb',
  amber: '#f9ba5b',
  amberFill: 'rgba(249,186,91,0.2)',
  cyan: '#76ccee',
  cyanDim: 'rgba(118,204,238,0.55)',
  purple: '#7e74cb',
  purpleDim: 'rgba(126,116,203,0.62)',
  red: '#ff5a6a',
  cloud: 'rgba(92,140,200,0.36)',
  faint: 'rgba(150,190,235,0.42)',
  blueGrey: 'rgba(150,180,220,0.5)'
};

const SUB_STYLE = {
  idle: { accent: 0x3ccdff, border: 0x2e587e, tint: 0x9fb6d4, tagInk: 0x04202b },
  loading: { accent: 0xffb648, border: 0xffb648, tint: 0xffd79a, tagInk: 0x241800 },
  loaded: { accent: 0x46e08a, border: 0x46e08a, tint: 0x8ff5c6, tagInk: 0x04200f },
  failed: { accent: 0xff5a6a, border: 0xff5a6a, tint: 0xff9d90, tagInk: 0x2a0a0e }
};

// ---------- 小工具 ----------
function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function lerp(a, b, k) { return a + (b - a) * k; }
function a2(v) { return Math.round(v * 100) / 100; }

function makeRng(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ---------- canvas 2D 绘制小工具 ----------
function line(g, x0, y0, x1, y1) {
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1, y1);
  g.stroke();
}
function polyPath(g, pts, close) {
  g.beginPath();
  for (let i = 0; i < pts.length; i += 2) {
    if (i === 0) g.moveTo(pts[0], pts[1]);
    else g.lineTo(pts[i], pts[i + 1]);
  }
  if (close) g.closePath();
}
function strokePoly(g, pts, style, lw, close) {
  polyPath(g, pts, close);
  g.strokeStyle = style;
  g.lineWidth = lw;
  g.stroke();
}
function fillPoly(g, pts, style) {
  polyPath(g, pts, true);
  g.fillStyle = style;
  g.fill();
}
// 统一蓝图网格（global 坐标 GRID_OX + k*GRID / GRID_OY + k*GRID；贴图原点对应世界 (ox, oy)）
function drawGrid(g, ox, oy, w, h) {
  g.save();
  g.strokeStyle = PAL.grid;
  g.lineWidth = 1;
  g.beginPath();
  const gx0 = Math.ceil((ox - GRID_OX) / GRID) * GRID + GRID_OX;
  for (let gx = gx0; gx < ox + w; gx += GRID) {
    const lx = gx - ox;
    g.moveTo(lx, 0);
    g.lineTo(lx, h);
  }
  const gy0 = Math.ceil((oy - GRID_OY) / GRID) * GRID + GRID_OY;
  for (let gy = gy0; gy < oy + h; gy += GRID) {
    const ly = gy - oy;
    g.moveTo(0, ly);
    g.lineTo(w, ly);
  }
  g.stroke();
  g.restore();
}
// 线稿云（平底 + 三段弧顶）
function drawCloud(g, x, y, w) {
  const h = w * 0.34;
  g.save();
  g.strokeStyle = PAL.cloud;
  g.lineWidth = 1.1;
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(x, y + h);
  g.lineTo(x + w, y + h);
  g.stroke();
  g.beginPath();
  g.moveTo(x + w * 0.04, y + h);
  g.bezierCurveTo(x - w * 0.04, y + h * 0.55, x + w * 0.08, y - h * 0.05, x + w * 0.24, y + h * 0.4);
  g.bezierCurveTo(x + w * 0.26, y - h * 0.3, x + w * 0.46, y - h * 0.5, x + w * 0.54, y + h * 0.12);
  g.bezierCurveTo(x + w * 0.62, y - h * 0.42, x + w * 0.9, y - h * 0.28, x + w * 0.94, y + h * 0.2);
  g.bezierCurveTo(x + w * 0.98, y + h * 0.32, x + w * 0.98, y + h * 0.8, x + w * 0.96, y + h);
  g.stroke();
  g.restore();
}
// 线稿卫星
function drawSat(g, x, y) {
  g.save();
  g.translate(x, y);
  g.rotate(-0.34);
  g.strokeStyle = PAL.faint;
  g.lineWidth = 1;
  g.strokeRect(-9.5, -3, 6, 6);
  g.strokeRect(3.5, -3, 6, 6);
  g.strokeRect(-2.6, -2.4, 5.2, 4.8);
  line(g, 0, -2.4, 0, -6.2);
  g.beginPath();
  g.arc(0, -7.4, 1.1, 0, Math.PI * 2);
  g.stroke();
  g.restore();
}
// 线稿月牙（朝右开口）
function drawMoon(g, cx, cy, r) {
  g.beginPath();
  g.arc(cx, cy, r, Math.PI * 0.5, Math.PI * 1.5, false);
  g.arc(cx + r * 0.42, cy, r * 0.82, Math.PI * 1.42, Math.PI * 0.58, true);
  g.closePath();
  g.fillStyle = 'rgba(150,170,205,0.28)';
  g.fill();
}
// 回收塔捕捉臂（带斜撑的平行四边形线稿梁）
function drawArm(g, x0, y0, x1, y1, th, color) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.sqrt(dx * dx + dy * dy) || 1;
  const nx = (-dy / len) * (th / 2);
  const ny = (dx / len) * (th / 2);
  strokePoly(g, [x0 + nx, y0 + ny, x1 + nx, y1 + ny, x1 - nx, y1 - ny, x0 - nx, y0 - ny], color, 1.2, true);
  g.strokeStyle = 'rgba(118,204,238,0.62)';
  g.lineWidth = 1;
  const n = Math.max(3, Math.round(len / 6));
  for (let i = 1; i < n; i++) {
    const k = i / n;
    const px = x0 + dx * k;
    const py = y0 + dy * k;
    line(g, px + nx, py + ny, px - nx, py - ny);
  }
}

function create(PIXI, opts) {
  const W = opts.width;
  const H = opts.height;
  const safeTop = opts.safeTop || 0;
  const safeBottom = opts.safeBottom || 0;
  const res = opts.resolution || 2;
  const RS = 1 / res; // res 超采样纹理 -> 逻辑尺寸的缩放系数
  const atlas = opts.atlas;
  const createCanvas = opts.createCanvas;

  // 图层顺序（自下而上）：world 场景 -> uiBack 场景标注/提示 -> fx 火箭与尾焰 -> ui 顶部 HUD/底部面板/按钮
  // 发射时顶部信息行收起到进度条栏（panelBottom 169 -> 131），火箭在 fx 层保持不透明持续上升，最后自然没入面板下缘。
  const root = new PIXI.Container();
  const world = new PIXI.Container();
  const uiBack = new PIXI.Container();
  const fx = new PIXI.Container();
  const ui = new PIXI.Container();
  root.addChild(world, uiBack, fx, ui);

  // ---------- 布局（390×844 / safeTop 47 / safeBottom 34） ----------
  const topY = safeTop + 8;                        // 55
  const bar1H = 50;                                // 55..105 顶部第一栏（头像/标题/现金卡）
  const bar2H = 26;                                // 105..131 目标进度栏
  const infoH = 38;                                // 131..169 信息行（中文换行说明；发射时收起）
  const compactBottom = topY + bar1H + bar2H;      // 131
  const fullBottom = compactBottom + infoH;        // 169

  const navH = 42;
  const navY = H - safeBottom - 4 - navH;          // 764
  const cardsH = 74;
  const cardsY = navY - 8 - cardsH;                // 682
  const tabsH = 46;
  const tabsY = cardsY - 6 - tabsH;                // 630
  const tipH = 30;
  const tipY = tabsY - 6 - tipH;                   // 594
  const sceneBottom = tipY - 6;                    // 588

  const horizon = Math.round(H * 0.54);            // 456
  const deepH = sceneBottom - horizon;             // 132
  const dividerX = Math.round(W * 0.70);           // 273
  const landingCx = Math.round(W * 0.872);         // 340
  const shipBaseX = dividerX + 26;                 // 299
  const shipBaseY = horizon + 52;                  // 508
  const rocketCx = Math.round(W * 0.525);          // 205
  const rocketBaseY = horizon - 20;                // 436
  const launchHeight = Math.max(120, horizon - 150); // 原作 Kt(a)=max(120, ground-150) = 306

  const rnd = makeRng(20261226);
  let texCount = 0;

  // 所有程序化贴图先登记，最后打包进一张图集 canvas：
  // 小游戏/软件 GL 环境下逐 canvas 上传纹理有固定开销（远高于像素数），单图集可显著缩短首帧。
  const ATLAS_ITEMS = [];
  function defineTex(name, lw, lh, draw) {
    ATLAS_ITEMS.push({ name: name, w: lw, h: lh, draw: draw });
  }

  function buildAtlas(items, atlasWidth) {
    const pad = 2;
    const list = items.slice().sort(function (a, b) { return b.h - a.h; });
    let x = pad;
    let y = pad;
    let rowH = 0;
    const placed = [];
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      const pw = Math.max(1, Math.round(it.w * res));
      const ph = Math.max(1, Math.round(it.h * res));
      if (x + pw + pad > atlasWidth) {
        x = pad;
        y += rowH + pad;
        rowH = 0;
      }
      placed.push({ it: it, x: x, y: y, pw: pw, ph: ph });
      x += pw + pad;
      if (ph > rowH) rowH = ph;
    }
    const totalH = y + rowH + pad;
    const c = createCanvas(atlasWidth, totalH);
    const g = c.getContext('2d');
    g.clearRect(0, 0, atlasWidth, totalH);
    for (let i = 0; i < placed.length; i++) {
      const p = placed[i];
      g.save();
      g.beginPath();
      g.rect(p.x, p.y, p.pw, p.ph);
      g.clip();
      g.translate(p.x, p.y);
      g.scale(p.pw / p.it.w, p.ph / p.it.h);
      p.it.draw(g, p.it.w, p.it.h);
      g.restore();
    }
    const base = PIXI.Texture.from(c);
    const out = { __size: [atlasWidth, totalH] };
    for (let i = 0; i < placed.length; i++) {
      const p = placed[i];
      out[p.it.name] = new PIXI.Texture({
        source: base.source,
        frame: new PIXI.Rectangle(p.x, p.y, p.pw, p.ph)
      });
      texCount++;
    }
    return out;
  }

  // =====================================================================
  // 1) 天空底图（W × horizon）：深海军蓝 + 细网格 + 稀疏星点 + 虚线轨道弧 + 卫星 + 月牙 + 线稿云
  // =====================================================================
  defineTex('sky', W, horizon, function (g, w, h) {
    g.fillStyle = PAL.bg;
    g.fillRect(0, 0, w, h);
    drawGrid(g, 0, 0, w, h);

    // 稀疏星点（避开顶部 HUD 区域：y >= 174）
    for (let i = 0; i < 64; i++) {
      const x = 6 + rnd() * (w - 12);
      const y = 174 + rnd() * (h - 186);
      const r = 0.4 + rnd() * rnd() * 0.85;
      const a = 0.12 + rnd() * 0.4;
      g.fillStyle = 'rgba(200,224,255,' + a2(a) + ')';
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    // 十字标记星（4 颗）
    for (let i = 0; i < 4; i++) {
      const x = 22 + rnd() * (w - 44);
      const y = 192 + rnd() * (h - 240);
      g.strokeStyle = 'rgba(190,220,255,0.42)';
      g.lineWidth = 0.7;
      line(g, x - 2.6, y, x + 2.6, y);
      line(g, x, y - 2.6, x, y + 2.6);
    }

    // 发射区（x < dividerX）：虚线轨道弧 + 卫星 + 线稿云
    g.save();
    g.beginPath();
    g.rect(0, 0, dividerX, h);
    g.clip();
    g.strokeStyle = 'rgba(105,182,214,0.20)';
    g.lineWidth = 1;
    g.setLineDash([3, 6]);
    g.beginPath();
    g.arc(52, 428, 262, -1.42, -0.62);
    g.stroke();
    g.beginPath();
    g.arc(52, 428, 208, -1.36, -0.72);
    g.stroke();
    g.setLineDash([]);
    drawSat(g, 58, 250);
    drawCloud(g, 26, 228, 42);
    drawCloud(g, 150, 178, 34);
    drawCloud(g, 236, 230, 26);
    g.restore();

    // 着陆区（x >= dividerX）：月牙 + 线稿云
    g.save();
    g.beginPath();
    g.rect(dividerX, 0, w - dividerX, h);
    g.clip();
    drawMoon(g, 330, 218, 11.5);
    drawCloud(g, 284, 242, 26);
    g.restore();
  });

  // =====================================================================
  // 2) 发射区地面（dividerX × deepH，贴 (0, horizon)）：紫地面线 + 齿刻度 + 地下传送带/货运机/竖轨直梯 + 琥珀箱
  // =====================================================================
  defineTex('ground', dividerX, deepH, function (g, w, h) {
    g.fillStyle = PAL.bgDeep;
    g.fillRect(0, 0, w, h);
    drawGrid(g, 0, horizon, w, h);

    // 紫色地面线 + 齿状刻度
    g.fillStyle = PAL.purple;
    g.fillRect(0, 0, w, 2);
    g.strokeStyle = 'rgba(126,116,203,0.55)';
    g.lineWidth = 1;
    for (let x = 4; x < w; x += 8) line(g, x, 3, x, 6.5);

    // 地下货运机（左，青色线稿）
    g.strokeStyle = PAL.cyan;
    g.lineWidth = 1.3;
    g.strokeRect(10, 46, 10, 42);
    g.strokeStyle = PAL.cyanDim;
    g.lineWidth = 1;
    line(g, 10, 54, 20, 54);
    line(g, 10, 80, 20, 80);
    strokePoly(g, [24, 56, 24, 88, 58, 88, 58, 56, 50, 48, 44, 56, 36, 48, 30, 56], PAL.cyan, 1.3, false);
    g.strokeStyle = 'rgba(118,204,238,0.8)';
    g.lineWidth = 1;
    g.strokeRect(28, 66, 6, 6);
    g.strokeRect(37, 66, 6, 6);
    g.strokeRect(46, 66, 6, 6);

    // 地下传送带（滚轮 + 琥珀货箱）
    g.strokeStyle = PAL.cyanDim;
    g.lineWidth = 1.2;
    line(g, 58, 80, 140, 80);
    line(g, 58, 90, 140, 90);
    for (let x = 64; x <= 136; x += 9) {
      g.beginPath();
      g.arc(x, 85, 2.4, 0, Math.PI * 2);
      g.stroke();
    }
    const beltBox = [84, 112];
    for (let i = 0; i < beltBox.length; i++) {
      g.fillStyle = PAL.amberFill;
      g.fillRect(beltBox[i], 69, 13, 11);
      g.strokeStyle = PAL.amber;
      g.lineWidth = 1.2;
      g.strokeRect(beltBox[i], 69, 13, 11);
      g.strokeStyle = 'rgba(249,186,91,0.6)';
      g.lineWidth = 1;
      line(g, beltBox[i], 74.5, beltBox[i] + 13, 74.5);
    }

    // 竖轨直梯（对准上方发射轨塔身 x = 140..154）
    g.strokeStyle = PAL.cyanDim;
    g.lineWidth = 1.3;
    line(g, 140, 0, 140, 80);
    line(g, 154, 0, 154, 80);
    g.strokeStyle = 'rgba(118,204,238,0.45)';
    g.lineWidth = 1;
    for (let y = 8; y < 80; y += 8) line(g, 140, y, 154, y);
    const liftBox = [14, 46];
    for (let i = 0; i < liftBox.length; i++) {
      g.fillStyle = PAL.amberFill;
      g.fillRect(142, liftBox[i], 10, 12);
      g.strokeStyle = PAL.amber;
      g.lineWidth = 1.2;
      g.strokeRect(142, liftBox[i], 10, 12);
    }

    // 右侧管路（低对比装饰）
    g.strokeStyle = 'rgba(118,204,238,0.32)';
    g.lineWidth = 1;
    line(g, 154, 88, 258, 88);
    line(g, 190, 88, 190, 108);
    line(g, 232, 88, 232, 100);
    // 底部压暗（与底部面板衔接）
    g.fillStyle = 'rgba(4,9,22,0.55)';
    g.fillRect(0, 112, w, h - 112);
  });

  // =====================================================================
  // 3) 着陆区海面（(W-dividerX) × deepH，贴 (dividerX, horizon)）：深青底 + 细网格 + 小弧浪花
  // =====================================================================
  defineTex('sea', W - dividerX, deepH, function (g, w, h) {
    g.fillStyle = PAL.sea;
    g.fillRect(0, 0, w, h);
    drawGrid(g, dividerX, horizon, w, h);
    g.strokeStyle = 'rgba(120,190,220,0.22)';
    g.lineWidth = 1;
    for (let i = 0; i < 13; i++) {
      const x = 8 + rnd() * (w - 16);
      const y = 12 + rnd() * (h - 34);
      const r = 2.6 + rnd() * 3;
      g.beginPath();
      g.arc(x, y, r, Math.PI * 1.08, Math.PI * 1.92);
      g.stroke();
    }
    g.fillStyle = 'rgba(4,9,22,0.5)';
    g.fillRect(0, 118, w, h - 118);
  });

  // =====================================================================
  // 4) 工厂（104×170，贴 (18, 285)）：琥珀线稿主塔楼（内部火箭剪影 + 楼板格栅）+ 附属厂房 + 吊臂
  // =====================================================================
  defineTex('factory', 104, 170, function (g, w, h) {
    const A = PAL.amber;
    g.lineJoin = 'miter';
    // 主塔楼外框（内部微填充压住网格，无渐变）
    g.fillStyle = 'rgba(249,186,91,0.045)';
    g.fillRect(24, 18, 50, 152);
    g.strokeStyle = A;
    g.lineWidth = 1.6;
    g.strokeRect(24, 18, 50, 152);
    // 顶部帽檐 + 竖向栅格
    g.lineWidth = 1.4;
    line(g, 34, 8, 34, 18);
    line(g, 64, 8, 64, 18);
    line(g, 34, 8, 64, 8);
    g.lineWidth = 1;
    for (let x = 39; x <= 59; x += 5) line(g, x, 8, x, 18);
    line(g, 24, 26, 74, 26);
    // 内部楼板格栅
    g.strokeStyle = 'rgba(249,186,91,0.32)';
    g.lineWidth = 1;
    for (let y = 35; y <= 163; y += 9) line(g, 24, y, 74, y);
    // 内部待装火箭剪影（浅蓝灰线稿）
    g.strokeStyle = PAL.blueGrey;
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(49, 32);
    g.quadraticCurveTo(44, 44, 42, 54);
    g.lineTo(42, 148);
    g.lineTo(56, 148);
    g.lineTo(56, 54);
    g.quadraticCurveTo(54, 44, 49, 32);
    g.closePath();
    g.stroke();
    line(g, 42, 64, 56, 64);
    line(g, 42, 132, 56, 132);
    // 内部两侧脚手架竖轨
    g.strokeStyle = 'rgba(249,186,91,0.5)';
    g.lineWidth = 1;
    line(g, 31, 30, 31, 168);
    line(g, 67, 30, 67, 168);
    // 左侧附属厂房
    g.fillStyle = 'rgba(249,186,91,0.045)';
    g.fillRect(0, 100, 24, 70);
    g.strokeStyle = A;
    g.lineWidth = 1.4;
    g.strokeRect(0, 100, 24, 70);
    // 烟囱
    strokePoly(g, [4, 100, 4, 82, 12, 82, 12, 100], A, 1.3, false);
    line(g, 4, 88, 12, 88);
    line(g, 4, 94, 12, 94);
    // 窗格（三排 × 两组）
    for (let r = 0; r < 3; r++) {
      const wy = 110 + r * 19;
      for (let cix = 0; cix < 2; cix++) {
        const wx = 4 + cix * 11;
        g.strokeStyle = 'rgba(249,186,91,0.9)';
        g.lineWidth = 1.1;
        g.strokeRect(wx, wy, 7, 11);
        g.strokeStyle = 'rgba(249,186,91,0.5)';
        line(g, wx + 2.2, wy + 2, wx +2.2, wy + 9);
        line(g, wx + 4.8, wy + 4, wx + 4.8, wy + 9);
      }
    }
    // 右侧吊臂
    g.strokeStyle = A;
    g.lineWidth = 1.3;
    line(g, 74, 60, 98, 60);
    line(g, 74, 74, 98, 60);
    line(g, 90, 60, 90, 78);
    g.beginPath();
    g.arc(90, 81, 1.6, 0, Math.PI * 2);
    g.stroke();
    // 底部基线
    line(g, 0, 169, 104, 169);
  });

  // =====================================================================
  // 5) 发射轨塔（56×140，贴 (136, 316)）：青色双竖轨 + 斜线填充 + 琥珀货箱 + 顶部连接臂
  // =====================================================================
  defineTex('railTower', 56, 140, function (g, w, h) {
    const C1 = PAL.cyan;
    g.fillStyle = 'rgba(118,204,238,0.06)';
    g.fillRect(4, 0, 14, 140);
    g.strokeStyle = C1;
    g.lineWidth = 1.4;
    g.strokeRect(4, 0, 14, 140);
    // 斜线填充
    g.save();
    g.beginPath();
    g.rect(4, 0, 14, 140);
    g.clip();
    g.strokeStyle = 'rgba(118,204,238,0.48)';
    g.lineWidth = 1;
    for (let k = -140; k < 30; k += 9) {
      g.beginPath();
      g.moveTo(4 + k, 140);
      g.lineTo(4 + k + 140, 0);
      g.stroke();
    }
    g.restore();
    // 横向连接杆
    g.strokeStyle = C1;
    g.lineWidth = 1.2;
    const rungs = [40, 84, 128];
    for (let i = 0; i < rungs.length; i++) line(g, 2, rungs[i], 20, rungs[i]);
    // 琥珀货箱
    const boxes = [18, 60, 102];
    for (let i = 0; i < boxes.length; i++) {
      const by = boxes[i];
      g.fillStyle = PAL.amberFill;
      g.fillRect(5, by, 12, 12);
      g.strokeStyle = PAL.amber;
      g.lineWidth = 1.4;
      g.strokeRect(5, by, 12, 12);
      g.strokeStyle = 'rgba(249,186,91,0.6)';
      g.lineWidth = 1;
      line(g, 5, by + 6, 17, by + 6);
    }
    // 顶部连接臂（伸向火箭）
    g.strokeStyle = C1;
    g.lineWidth = 1.4;
    line(g, 18, 12, 52, 12);
    line(g, 52, 8, 52, 16);
    line(g, 18, 18, 26, 12);
  });

  // =====================================================================
  // 6) 发射台座（76×18，贴 (167, 438)）：白色线稿台座
  // =====================================================================
  defineTex('pad', 76, 18, function (g) {
    const W1 = PAL.white;
    fillPoly(g, [8, 0, 68, 0, 60, 16, 16, 16], 'rgba(230,243,255,0.05)');
    strokePoly(g, [8, 0, 68, 0, 60, 16, 16, 16], W1, 1.5, true);
    g.strokeStyle = W1;
    g.lineWidth = 1.5;
    line(g, 4, 0, 72, 0);
    line(g, 2, 16, 74, 16);
    g.strokeStyle = 'rgba(230,243,255,0.72)';
    g.lineWidth = 1.1;
    line(g, 20, 0, 24, 16);
    line(g, 56, 0, 52, 16);
    line(g, 38, 0, 38, 16);
    line(g, 16, 8, 60, 8);
  });

  // =====================================================================
  // 7) 火箭（80×168；鼻尖 y=4、喷口底 y=160、体 x 28..52、翼 14..66）：白色线稿
  // =====================================================================
  defineTex('rocket', 80, 168, function (g) {
    const W1 = '#e6f3ff';
    g.lineJoin = 'round';
    // 鼻锥 + 箭体一体轮廓
    g.beginPath();
    g.moveTo(40, 4);
    g.quadraticCurveTo(34.5, 16, 28, 34);
    g.lineTo(28, 140);
    g.lineTo(52, 140);
    g.lineTo(52, 34);
    g.quadraticCurveTo(45.5, 16, 40, 4);
    g.closePath();
    g.fillStyle = 'rgba(230,243,255,0.055)';
    g.fill();
    g.strokeStyle = W1;
    g.lineWidth = 1.7;
    g.stroke();
    // 肩线
    g.lineWidth = 1.2;
    line(g, 28, 34, 52, 34);
    // 双环带
    g.strokeStyle = PAL.inkDim;
    g.lineWidth = 1.3;
    line(g, 28, 44, 52, 44);
    line(g, 28, 48, 52, 48);
    line(g, 28, 128, 52, 128);
    line(g, 28, 132, 52, 132);
    // 琥珀货舱窗
    g.fillStyle = 'rgba(249,186,91,0.55)';
    g.fillRect(37, 68, 6, 18);
    g.strokeStyle = PAL.amber;
    g.lineWidth = 1.5;
    g.strokeRect(35.5, 58, 9, 32);
    // 尾翼
    g.strokeStyle = W1;
    g.lineWidth = 1.5;
    strokePoly(g, [28, 104, 14, 134, 14, 148, 28, 138], W1, 1.5, true);
    strokePoly(g, [52, 104, 66, 134, 66, 148, 52, 138], W1, 1.5, true);
    // 底部裙线 + 三喷口（喷口底 y=160）
    g.lineWidth = 1.2;
    line(g, 28, 140, 52, 140);
    for (let i = 0; i < 3; i++) {
      const cx = 32 + i * 8;
      strokePoly(g, [cx - 3.4, 142, cx - 4.4, 160, cx + 4.4, 160, cx + 3.4, 142], W1, 1.3, true);
    }
    // 箭体箭头（^）与短刻度
    strokePoly(g, [36, 118, 40, 112, 44, 118], 'rgba(230,243,255,0.82)', 1.2, false);
    g.strokeStyle = 'rgba(230,243,255,0.55)';
    g.lineWidth = 1;
    for (let i = 0; i < 4; i++) line(g, 30, 76 + i * 8, 34, 76 + i * 8);
  });

  // =====================================================================
  // 8) 回收塔（88×236，贴 (296, 256)；horizon 在局部 y=200；灯点局部 (44,25)）
  //    紫色桁架（双轨 + X 撑）+ 白框滑架 + 青色「<」捕捉臂 + 红顶灯 + 平台 + 水中支腿
  // =====================================================================
  defineTex('landingTower', 88, 236, function (g) {
    const P1 = PAL.purple;
    const C1 = PAL.cyan;
    // 顶部天线臂与桁架
    g.strokeStyle = P1;
    g.lineWidth = 1.2;
    line(g, 44, 28, 44, 44);
    line(g, 18, 44, 50, 44);
    strokePoly(g, [20, 44, 25, 50, 30, 44, 35, 50, 40, 44, 45, 50, 50, 44], P1, 1, false);
    line(g, 20, 44, 20, 56);
    // 红顶灯
    g.fillStyle = PAL.red;
    g.beginPath();
    g.arc(44, 25, 2.4, 0, Math.PI * 2);
    g.fill();
    // 主桁架柱
    g.fillStyle = 'rgba(126,116,203,0.06)';
    g.fillRect(32, 44, 24, 152);
    g.strokeStyle = P1;
    g.lineWidth = 1.5;
    g.strokeRect(32, 44, 24, 152);
    for (let y = 44; y <= 196; y += 19) {
      g.strokeStyle = 'rgba(126,116,203,0.85)';
      g.lineWidth = 1.1;
      line(g, 27, y, 61, y);
      if (y < 196) {
        g.strokeStyle = PAL.purpleDim;
        g.lineWidth = 1;
        line(g, 32, y, 56, y + 19);
        line(g, 56, y, 32, y + 19);
      }
    }
    // 侧梯
    g.strokeStyle = 'rgba(126,116,203,0.5)';
    g.lineWidth = 1;
    line(g, 28, 56, 28, 196);
    line(g, 31, 56, 31, 196);
    for (let y = 62; y < 196; y += 8) line(g, 28, y, 31, y);
    // 白色捕捉框（滑架，线稿描边，透出桁架）
    g.fillStyle = 'rgba(4,9,22,0.35)';
    g.fillRect(31, 98, 34, 38);
    g.strokeStyle = PAL.white;
    g.lineWidth = 1.4;
    g.strokeRect(31, 98, 34, 38);
    // 青色捕捉臂（「<」形，带斜撑）
    drawArm(g, 38, 117, 8, 84, 4.2, C1);
    drawArm(g, 38, 117, 8, 150, 4.2, C1);
    // 平台
    g.fillStyle = 'rgba(126,116,203,0.08)';
    g.fillRect(4, 196, 80, 8);
    g.strokeStyle = P1;
    g.lineWidth = 1.5;
    g.strokeRect(4, 196, 80, 8);
    // 平台小栏杆
    g.lineWidth = 1;
    line(g, 8, 196, 8, 188);
    line(g, 8, 188, 20, 188);
    // 水中支腿 + X 撑
    g.strokeStyle = 'rgba(126,116,203,0.85)';
    g.lineWidth = 1.3;
    const legsX = [16, 36, 52, 72];
    for (let i = 0; i < legsX.length; i++) line(g, legsX[i], 204, legsX[i], 236);
    line(g, 16, 220, 72, 220);
    g.strokeStyle = PAL.purpleDim;
    g.lineWidth = 1;
    line(g, 16, 204, 36, 234);
    line(g, 36, 204, 16, 234);
    line(g, 52, 204, 72, 234);
    line(g, 72, 204, 52, 234);
  });

  // =====================================================================
  // 9) 回收船（56×34；水线局部 y=26、cx=28）：青色线稿船体 + 甲板室 + 琥珀舷窗 + 桅杆 + A 架回收网环
  // =====================================================================
  defineTex('ship', 56, 34, function (g) {
    const C1 = PAL.cyan;
    const W1 = PAL.white;
    // 船体
    fillPoly(g, [4, 18, 52, 18, 48, 26, 8, 26], 'rgba(118,204,238,0.08)');
    strokePoly(g, [4, 18, 52, 18, 48, 26, 8, 26], C1, 1.5, true);
    g.strokeStyle = 'rgba(118,204,238,0.75)';
    g.lineWidth = 1;
    line(g, 6, 22, 50, 22);
    // 甲板室
    g.fillStyle = 'rgba(118,204,238,0.08)';
    g.fillRect(16, 8, 18, 10);
    g.strokeStyle = C1;
    g.lineWidth = 1.4;
    g.strokeRect(16, 8, 18, 10);
    // 琥珀舷窗（2 个）
    for (let i = 0; i < 2; i++) {
      const wx = 19 + i * 7;
      g.fillStyle = 'rgba(249,186,91,0.5)';
      g.fillRect(wx, 10.5, 4.5, 4.5);
      g.strokeStyle = PAL.amber;
      g.lineWidth = 1.1;
      g.strokeRect(wx, 10.5, 4.5, 4.5);
    }
    // 桅杆
    g.strokeStyle = W1;
    g.lineWidth = 1.4;
    line(g, 25, 8, 25, 0);
    line(g, 21, 3, 29, 3);
    // 船尾 A 架 + 回收网环
    g.strokeStyle = C1;
    g.lineWidth = 1.3;
    line(g, 38, 18, 44, 5);
    line(g, 50, 18, 44, 5);
    line(g, 41, 11, 47, 11);
    g.strokeStyle = '#69d6f2';
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(44, 13, 5.2, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = 'rgba(105,214,242,0.6)';
    g.lineWidth = 0.9;
    line(g, 39.6, 13, 48.4, 13);
    line(g, 44, 8.6, 44, 17.4);
    // 船首小旗
    strokePoly(g, [8, 18, 8, 12, 13, 13.5, 8, 15], C1, 1.1, false);
  });

  // =====================================================================
  // 10/11) 尾焰（普通混合线稿菱形：外焰 22×64 琥珀 / 内焰 12×38 浅黄）
  // =====================================================================
  defineTex('flameOuter', 22, 64, function (g) {
    fillPoly(g, [11, 0, 19, 20, 11, 64, 3, 20], 'rgba(255,150,60,0.3)');
    strokePoly(g, [11, 0, 19, 20, 11, 64, 3, 20], '#ffb23e', 1.5, true);
    g.strokeStyle = 'rgba(255,214,150,0.6)';
    g.lineWidth = 1;
    line(g, 11, 8, 11, 50);
  });
  defineTex('flameCore', 12, 38, function (g) {
    fillPoly(g, [6, 0, 10.5, 14, 6, 38, 1.5, 14], 'rgba(255,230,160,0.6)');
    strokePoly(g, [6, 0, 10.5, 14, 6, 38, 1.5, 14], '#ffe6a8', 1.3, true);
  });

  // =====================================================================
  // 12) 海浪瓦片（256×32，可无缝平铺；3 张不同振幅/相位/速度）
  // =====================================================================
  function makeWave(amp, ph, color, alpha, lw, arcs) {
    const c = createCanvas(256, 32);
    const g = c.getContext('2d');
    g.clearRect(0, 0, 256, 32);
    g.lineCap = 'round';
    g.strokeStyle = color;
    g.globalAlpha = alpha;
    g.lineWidth = lw;
    g.beginPath();
    for (let x = 0; x <= 256; x += 2) {
      const y = 16 + Math.sin((x / 256) * Math.PI * 4 + ph) * amp + Math.sin((x / 256) * Math.PI * 2 + ph * 1.7) * (amp * 0.32);
      if (x === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
    if (arcs) {
      g.globalAlpha = Math.min(1, alpha * 1.25);
      g.lineWidth = lw;
      for (let k = 0; k < 2; k++) {
        const cx = 64 + k * 128;
        g.beginPath();
        g.arc(cx, 16 - amp * 0.5, 3.4, Math.PI * 1.08, Math.PI * 1.92);
        g.stroke();
      }
    }
    g.globalAlpha = 1;
    texCount++;
    return PIXI.Texture.from(c);
  }
  const waveFarTex = makeWave(2.2, 0.4, '#4f93b4', 0.5, 1.1, false);
  const waveMidTex = makeWave(2.8, 1.6, '#3f87aa', 0.55, 1.3, true);
  const waveNearTex = makeWave(3.4, 2.9, '#357a9e', 0.5, 1.5, true);

  // =====================================================================
  // 13) 打包图集（全部静态程序化贴图合并为 1 张 canvas 纹理）
  // =====================================================================
  const ART = buildAtlas(ATLAS_ITEMS, 1024);
  const skyTex = ART.sky;
  const groundTex = ART.ground;
  const seaTex = ART.sea;
  const factoryTex = ART.factory;
  const railTowerTex = ART.railTower;
  const padTex = ART.pad;
  const rocketTex = ART.rocket;
  const landingTowerTex = ART.landingTower;
  const shipTex = ART.ship;
  const flameOuterTex = ART.flameOuter;
  const flameCoreTex = ART.flameCore;

  // =====================================================================
  // 14) 场景装配（world）：天空/星层/地面/海面/工厂/发射轨/台座/回收塔/海浪/回收船/粒子
  // =====================================================================
  const skySpr = new PIXI.Sprite(skyTex);
  skySpr.x = 0;
  skySpr.y = 0;
  skySpr.width = W;
  skySpr.height = horizon;
  world.addChild(skySpr);

  // 动态闪烁星（图集 dot；uvs 静态布局 -> pixi-perf G/g 分支）
  const starLayer = new PIXI.ParticleContainer({
    dynamicProperties: { vertex: true, position: true, color: true, rotation: false, uvs: false }
  });
  starLayer.texture = atlas.dot;
  world.addChild(starLayer);
  const starData = [];
  for (let i = 0; i < 70; i++) {
    const p = new PIXI.Particle({ texture: atlas.dot, anchorX: 0.5, anchorY: 0.5, alpha: 1 });
    const x = rnd() * W;
    const y = 176 + rnd() * (horizon - 190);
    const size = 0.035 + rnd() * 0.07;
    p.x = x;
    p.y = y;
    p.scaleX = size;
    p.scaleY = size;
    p.tint = i % 7 === 0 ? 0x9fe8ff : (i % 11 === 0 ? 0xffe6c4 : 0xffffff);
    starLayer.addParticle(p);
    starData.push({ p: p, x: x, y: y, phase: rnd() * 6.283, tw: 0.6 + rnd() * 1.5 });
  }

  const groundSpr = new PIXI.Sprite(groundTex);
  groundSpr.x = 0;
  groundSpr.y = horizon;
  groundSpr.width = dividerX;
  groundSpr.height = deepH;
  world.addChild(groundSpr);

  const seaSpr = new PIXI.Sprite(seaTex);
  seaSpr.x = dividerX;
  seaSpr.y = horizon;
  seaSpr.width = W - dividerX;
  seaSpr.height = deepH;
  world.addChild(seaSpr);

  const factorySpr = new PIXI.Sprite(factoryTex);
  factorySpr.x = 18;
  factorySpr.y = 285;
  factorySpr.width = 104;
  factorySpr.height = 170;
  world.addChild(factorySpr);

  const railSpr = new PIXI.Sprite(railTowerTex);
  railSpr.x = 136;
  railSpr.y = 316;
  railSpr.width = 56;
  railSpr.height = 140;
  world.addChild(railSpr);

  const padSpr = new PIXI.Sprite(padTex);
  padSpr.x = 167;
  padSpr.y = 438;
  padSpr.width = 76;
  padSpr.height = 18;
  world.addChild(padSpr);

  const landingSpr = new PIXI.Sprite(landingTowerTex);
  landingSpr.x = 296;
  landingSpr.y = 256;
  landingSpr.width = 88;
  landingSpr.height = 236;
  world.addChild(landingSpr);

  // 回收塔顶红灯（加色小点，随 update 脉冲）
  const beaconSpr = new PIXI.Sprite(atlas.dot);
  beaconSpr.anchor.set(0.5);
  beaconSpr.x = landingCx;
  beaconSpr.y = 281;
  beaconSpr.scale.set(0.32);
  beaconSpr.tint = 0xff5a6a;
  beaconSpr.blendMode = 'add';
  world.addChild(beaconSpr);

  // 海面三层波浪（仅在着陆区宽度内平铺）
  const waveW = W - dividerX;
  const waveFar = new PIXI.TilingSprite({ texture: waveFarTex, width: waveW, height: 26 });
  waveFar.x = dividerX;
  waveFar.y = horizon + 12;
  waveFar.alpha = 0.85;
  const waveMid = new PIXI.TilingSprite({ texture: waveMidTex, width: waveW, height: 26 });
  waveMid.x = dividerX;
  waveMid.y = horizon + 50;
  waveMid.alpha = 0.82;
  const waveNear = new PIXI.TilingSprite({ texture: waveNearTex, width: waveW, height: 26 });
  waveNear.x = dividerX;
  waveNear.y = horizon + 88;
  waveNear.alpha = 0.78;
  world.addChild(waveFar, waveMid, waveNear);

  // 海上回收船（D4：绕水线中点起伏 ±2.5px、轻倾 ±1.6°）
  const ship = new PIXI.Container();
  ship.x = shipBaseX;
  ship.y = shipBaseY;
  const shipBody = new PIXI.Sprite(shipTex);
  shipBody.width = 56;
  shipBody.height = 34;
  shipBody.x = -28;
  shipBody.y = -26;
  ship.addChild(shipBody);
  const radar = new PIXI.Graphics();
  radar.roundRect(-6, -0.9, 12, 1.8, 0.9).fill(0xd9ecff);
  radar.circle(0, 0, 1.8).fill(0x76ccee);
  radar.circle(0, 0, 0.7).fill(0xfff0c0);
  radar.x = 25 - 28;
  radar.y = 0 - 26;
  ship.addChild(radar);
  world.addChild(ship);

  // 烟雾对象池（普通混合，柔光圆点）
  const MAX_PUFFS = 40;
  const smokeLayer = new PIXI.Container();
  world.addChild(smokeLayer);
  const puffPool = [];
  for (let i = 0; i < MAX_PUFFS; i++) {
    const s = new PIXI.Sprite(atlas.dot);
    s.anchor.set(0.5);
    s.visible = false;
    smokeLayer.addChild(s);
    puffPool.push({ s: s, on: false, life: 0, max: 1, x: 0, y: 0, vx: 0, vy: 0, s0: 10, s1: 30, a0: 0.2, drag: 1.4, buoy: -5 });
  }
  let puffCursor = 0;

  function spawnPuff(x, y, vx, vy, max, s0, s1, a0, tint, drag, buoy) {
    let p = null;
    for (let i = 0; i < MAX_PUFFS; i++) {
      const q = puffPool[(puffCursor + i) % MAX_PUFFS];
      if (!q.on) {
        p = q;
        puffCursor = (puffCursor + i + 1) % MAX_PUFFS;
        break;
      }
    }
    if (!p) {
      p = puffPool[puffCursor];
      puffCursor = (puffCursor + 1) % MAX_PUFFS;
    }
    p.on = true;
    p.life = 0;
    p.max = max;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.s0 = s0;
    p.s1 = s1;
    p.a0 = a0;
    p.drag = drag == null ? 1.4 : drag;
    p.buoy = buoy == null ? -5 : buoy;
    p.s.visible = true;
    p.s.tint = tint == null ? 0xdfe9f8 : tint;
    p.s.x = x;
    p.s.y = y;
    p.s.scale.set(s0 / 32);
    p.s.alpha = 0;
    return p;
  }

  // 火星对象池（加色）
  const MAX_SPARKS = 16;
  const sparkLayer = new PIXI.Container();
  sparkLayer.blendMode = 'add';
  world.addChild(sparkLayer);
  const sparkPool = [];
  for (let i = 0; i < MAX_SPARKS; i++) {
    const s = new PIXI.Sprite(atlas.spark);
    s.anchor.set(0.5);
    s.visible = false;
    s.tint = 0xffc46a;
    sparkLayer.addChild(s);
    sparkPool.push({ s: s, on: false, life: 0, max: 1, x: 0, y: 0, vx: 0, vy: 0, size: 6, grav: 190 });
  }
  let sparkCursor = 0;

  function spawnSpark(x, y, vx, vy, max, size) {
    let p = null;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const q = sparkPool[(sparkCursor + i) % MAX_SPARKS];
      if (!q.on) {
        p = q;
        sparkCursor = (sparkCursor + i + 1) % MAX_SPARKS;
        break;
      }
    }
    if (!p) {
      p = sparkPool[sparkCursor];
      sparkCursor = (sparkCursor + 1) % MAX_SPARKS;
    }
    p.on = true;
    p.life = 0;
    p.max = max;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.size = size;
    p.s.visible = true;
    p.s.x = x;
    p.s.y = y;
    p.s.alpha = 1;
    return p;
  }

  // 余烬粒子（图集 spark；uvs 动态布局 -> pixi-perf d/x 分支）
  const emberLayer = new PIXI.ParticleContainer({
    dynamicProperties: { vertex: true, position: true, color: true, rotation: false, uvs: true }
  });
  emberLayer.texture = atlas.spark;
  emberLayer.blendMode = 'add';
  world.addChild(emberLayer);
  const emberData = [];
  for (let i = 0; i < 22; i++) {
    const p = new PIXI.Particle({ texture: atlas.spark, anchorX: 0.5, anchorY: 0.5, alpha: 0.8 });
    const size = 0.1 + rnd() * 0.14;
    p.scaleX = size;
    p.scaleY = size;
    p.tint = i % 3 === 0 ? 0xffe6b8 : 0xffd27a;
    emberLayer.addParticle(p);
    emberData.push({
      p: p,
      x: 14 + rnd() * 180,
      rise: 26 + rnd() * 36,
      phase: rnd() * 6.283,
      drift: 3 + rnd() * 6,
      off: rnd()
    });
  }

  // =====================================================================
  // 15) 火箭（fx 层：位于 uiBack 之上、ui 之下）+ 尾焰（普通混合线稿）
  // =====================================================================
  const rocket = new PIXI.Container();
  rocket.x = rocketCx;
  rocket.y = rocketBaseY;
  const flameGlow = new PIXI.Sprite(atlas.dot);
  flameGlow.anchor.set(0.5);
  flameGlow.y = 22;
  flameGlow.visible = false;
  flameGlow.tint = 0xffb23e;
  flameGlow.blendMode = 'add';
  const flameOuter = new PIXI.Sprite(flameOuterTex);
  flameOuter.anchor.set(0.5, 0);
  flameOuter.y = 0;
  flameOuter.visible = false;
  const flameCore = new PIXI.Sprite(flameCoreTex);
  flameCore.anchor.set(0.5, 0);
  flameCore.y = 0;
  flameCore.visible = false;
  const rocketBody = new PIXI.Sprite(rocketTex);
  rocketBody.width = 80;
  rocketBody.height = 168;
  rocketBody.x = -40;
  rocketBody.y = -160;
  rocket.addChild(flameGlow, flameOuter, flameCore, rocketBody);
  fx.addChild(rocket);

  // =====================================================================
  // 16) uiBack：场景标注（分隔虚线、着陆场标签、装载 2/8、进度 chip、分包小字、船标、探针小字）
  // =====================================================================
  // 70/30 虚线分隔（发射区 | 海上着陆区）
  const dividerGfx = new PIXI.Graphics();
  for (let y = 170; y < sceneBottom; y += 11) {
    dividerGfx.moveTo(dividerX, y).lineTo(dividerX, Math.min(sceneBottom, y + 5.5));
  }
  dividerGfx.stroke({ width: 1.2, color: 0x3c5f8f, alpha: 0.55 });
  uiBack.addChild(dividerGfx);

  function mkText(parent, str, x, y, size, fill, weight, extra) {
    const style = Object.assign(
      { fontFamily: FONT, fontSize: size, fill: fill, fontWeight: weight || '400' },
      extra || {}
    );
    const t = new PIXI.Text({ text: str, style: style });
    t.x = x;
    t.y = y;
    parent.addChild(t);
    return t;
  }

  // 着陆场标签（右栏上方）
  const landLabel = mkText(uiBack, '着陆场', landingCx, 175, 11.5, '#9a92e8', '600', { letterSpacing: 2 });
  landLabel.anchor.set(0.5, 0);
  const catchLabel = mkText(uiBack, '回收成功率 75%', landingCx, 191, 10.5, '#dbe6ff', '500');
  catchLabel.anchor.set(0.5, 0);
  const zoneLabel = mkText(uiBack, '离岸 40 KM', landingCx, 550, 8, '#5b74a0', '400', { fontFamily: FONT_M, letterSpacing: 1 });
  zoneLabel.anchor.set(0.5, 0);

  // 装载 2/8 标注（发射区上方，火箭鼻尖之上；升空时箭体逼近前整组淡出，避免压住文字与方框）
  const padCallout = new PIXI.Container();
  const padText1 = mkText(padCallout, '装载', 168, 199, 10, '#8fa6c6', '400');
  const padText2 = mkText(padCallout, '2/8', 192, 198, 11, '#f9ba5b', '700');
  const padBoxes = new PIXI.Graphics();
  for (let i = 0; i < 8; i++) {
    const bx = 168 + i * 9.5;
    if (i < 2) {
      padBoxes.rect(bx, 218, 7, 7).fill({ color: 0xf9ba5b, alpha: 0.92 });
    } else {
      padBoxes.rect(bx, 218, 7, 7).fill({ color: 0x1a1408, alpha: 0.5 });
      padBoxes.rect(bx, 218, 7, 7).stroke({ width: 1.1, color: 0xf9ba5b, alpha: 0.72 });
    }
  }
  padCallout.addChild(padBoxes);
  const gainText = mkText(padCallout, '+' + money.formatMoney(1000), 242, 231, 10, '#46e08a', '700', { fontFamily: FONT_M });
  gainText.anchor.set(1, 0);
  gainText.alpha = 0.92;
  uiBack.addChild(padCallout);

  // 状态 chip（左上：工厂 待命 / 点火蓄能 N% / 升空加速 N%）
  const CHIP_W = 118;
  const CHIP_H = 28;
  const chip = new PIXI.Container();
  chip.x = 22;
  chip.y = 176;
  const chipBg = new PIXI.Graphics();
  const chipText = new PIXI.Text({ text: '', style: { fontFamily: FONT, fontSize: 10.5, fill: '#ffffff', fontWeight: '700' } });
  chipText.x = 9;
  chipText.y = 4.5;
  const chipBar = new PIXI.Graphics();
  chip.addChild(chipBg, chipText, chipBar);
  uiBack.addChild(chip);

  // 分包状态小字（chip 下方，完整文本保留在 state.subText；这里截断显示）
  const subStat = new PIXI.Text({ text: '', style: { fontFamily: FONT, fontSize: 9, fill: '#ffffff' } });
  subStat.x = 22;
  subStat.y = 206;
  uiBack.addChild(subStat);

  // 回收船标注（随船体起伏）
  const shipLabel = new PIXI.Text({
    text: '回收船',
    style: { fontFamily: FONT, fontSize: 8.5, fill: '#9fb6d4', fontWeight: '400', letterSpacing: 1 }
  });
  shipLabel.anchor.set(0.5, 0);
  shipLabel.x = shipBaseX;
  shipLabel.y = shipBaseY + 21;
  uiBack.addChild(shipLabel);

  // 探针小字（左下，场景底缘之上）
  const diagText = new PIXI.Text({ text: '', style: { fontFamily: FONT_M, fontSize: 8.5, fill: '#55698a' } });
  diagText.x = 12;
  diagText.y = 574;
  diagText.alpha = 0.85;
  uiBack.addChild(diagText);

  // =====================================================================
  // 17) ui：顶部 HUD（两栏 + 信息行）+ 底部提示条 + 页签按钮 + 升级卡 + 底部导航
  // =====================================================================
  const hudGfx = new PIXI.Graphics();
  // 顶部 HUD 底（不透明，完全遮住其后经过的火箭；自绘与天空对齐的细网格）
  hudGfx.rect(0, 0, W, compactBottom).fill({ color: 0x040916, alpha: 1 });
  for (let gx = GRID_OX; gx < W; gx += GRID) hudGfx.moveTo(gx, 0).lineTo(gx, compactBottom);
  for (let gy = GRID_OY; gy < compactBottom; gy += GRID) hudGfx.moveTo(0, gy).lineTo(W, gy);
  hudGfx.stroke({ width: 1, color: 0x4a78b8, alpha: 0.085 });
  // 第一栏底部刻度尺线（y = 105）
  hudGfx.moveTo(0, compactBottom - bar2H).lineTo(W, compactBottom - bar2H);
  for (let x = 12; x < W; x += 24) {
    hudGfx.moveTo(x, compactBottom - bar2H - 5).lineTo(x, compactBottom - bar2H);
  }
  hudGfx.stroke({ width: 1, color: 0x1d3253, alpha: 1 });
  // 第二栏底部线（y = 131）
  hudGfx.moveTo(0, compactBottom).lineTo(W, compactBottom);
  hudGfx.stroke({ width: 1, color: 0x1d3253, alpha: 1 });
  // 头像（圆环 + 简笔宇航员）
  hudGfx.circle(34, 80, 19).fill({ color: 0x071426, alpha: 1 });
  hudGfx.circle(34, 80, 19).stroke({ width: 1.6, color: 0x3d7fa0, alpha: 1 });
  hudGfx.circle(34, 76, 4.4).stroke({ width: 1.4, color: 0x76ccee, alpha: 1 });
  hudGfx.roundRect(25.5, 83, 17, 11, 5.5).stroke({ width: 1.4, color: 0x76ccee, alpha: 1 });
  // 小火箭图标（琥珀）
  hudGfx.poly([68, 62, 72.5, 70, 63.5, 70]).fill({ color: 0xf9ba5b, alpha: 1 });
  hudGfx.rect(64.5, 70, 7, 9).fill({ color: 0xf9ba5b, alpha: 1 });
  hudGfx.poly([64.5, 75, 61, 81, 64.5, 79]).fill({ color: 0xf9ba5b, alpha: 1 });
  hudGfx.poly([71.5, 75, 75, 81, 71.5, 79]).fill({ color: 0xf9ba5b, alpha: 1 });
  hudGfx.poly([66.5, 81, 68, 85, 69.5, 81]).fill({ color: 0xffb23e, alpha: 0.9 });
  // 现金卡（绿框 + 绿图标块）
  hudGfx.rect(260, 63, 120, 34).fill({ color: 0x0a1d18, alpha: 0.96 }).stroke({ width: 1.2, color: 0x2f9d63, alpha: 0.95 });
  hudGfx.rect(260, 63, 26, 34).fill({ color: 0x46e08a, alpha: 1 });
  hudGfx.roundRect(264.5, 72, 17, 16, 2).stroke({ width: 1.3, color: 0x0b2a1c, alpha: 1 });
  hudGfx.circle(273, 80, 2.2).fill({ color: 0x0b2a1c, alpha: 1 });
  hudGfx.rect(266.6, 77.5, 2.4, 5).fill({ color: 0x0b2a1c, alpha: 1 });
  hudGfx.rect(277, 77.5, 2.4, 5).fill({ color: 0x0b2a1c, alpha: 1 });
  // 目标进度条（40/50 = 80%）
  hudGfx.rect(76, 115, 152, 6).fill({ color: 0x16294a, alpha: 1 });
  hudGfx.rect(76, 115, 121.6, 6).fill({ color: 0xf9ba5b, alpha: 1 });
  hudGfx.moveTo(228, 112).lineTo(228, 124);
  hudGfx.stroke({ width: 1.2, color: 0x3c5a8c, alpha: 1 });
  hudGfx.rect(196.4, 110, 2.4, 16).fill({ color: 0xe6f3ff, alpha: 0.95 });
  // 里程碑分隔线
  hudGfx.moveTo(316, 109).lineTo(316, 127);
  hudGfx.stroke({ width: 1, color: 0x1d3253, alpha: 1 });
  ui.addChild(hudGfx);

  // 信息行背景（不透明 + 对齐网格；发射时整体 alpha 随面板收起淡出）
  const infoBg = new PIXI.Graphics();
  infoBg.rect(0, compactBottom, W, infoH).fill({ color: 0x040916, alpha: 1 });
  for (let gx = GRID_OX; gx < W; gx += GRID) infoBg.moveTo(gx, compactBottom).lineTo(gx, fullBottom);
  for (let gy = GRID_OY; gy < fullBottom; gy += GRID) {
    if (gy > compactBottom) infoBg.moveTo(0, gy).lineTo(W, gy);
  }
  infoBg.stroke({ width: 1, color: 0x4a78b8, alpha: 0.085 });
  ui.addChild(infoBg);

  // 顶部文本
  const titleCx = 197;
  const smallTop = mkText(ui, 'NEAR EARTH', titleCx, 57, 7, '#3ccdff', '400', { fontFamily: FONT_M, letterSpacing: 1.2 });
  smallTop.anchor.set(0.5, 0);
  smallTop.alpha = 0.9;
  const titleText = mkText(ui, '星港轨道计划', titleCx, 66, 18, '#e8f1ff', '700');
  titleText.anchor.set(0.5, 0);
  const latinText = mkText(ui, 'STARHARBOR ORBIT PROJECT', titleCx, 89, 7.5, '#3ccdff', '400', { fontFamily: FONT_M, letterSpacing: 0.4 });
  latinText.anchor.set(0.5, 0);
  latinText.alpha = 0.9;
  const kmText = mkText(ui, '40 KM', 80, 64, 13, '#e6f3ff', '700', { fontFamily: FONT_M });
  const statsText = mkText(ui, '发射 0 次', 80, 84, 11, '#3ccdff', '600');
  const cashText = mkText(ui, money.formatMoney(3400000), 323, 80, 14, '#46e08a', '700', { fontFamily: FONT_M });
  cashText.anchor.set(0.5, 0.5);
  const goalLabel = mkText(ui, '目标 50 KM', 12, 118, 11, '#d8e6fb', '600');
  goalLabel.anchor.set(0, 0.5);
  const kmNow = mkText(ui, '40/50 KM', 236, 118, 10.5, '#9fb6d4', '400', { fontFamily: FONT_M });
  kmNow.anchor.set(0, 0.5);
  const mileLabel = mkText(ui, '里程碑 ›', 380, 118, 10.5, '#3ccdff', '600');
  mileLabel.anchor.set(1, 0.5);

  // 中文换行说明（信息行）
  const wrapText = new PIXI.Text({
    text: '助推器在海面回收：回收成功即按回收价值结算；回收失败时回收场进入维修，维修期间暂停发射。',
    style: {
      fontFamily: FONT,
      fontSize: 11.5,
      fill: '#a4b8da',
      fontWeight: '400',
      wordWrap: true,
      wordWrapWidth: W - 28,
      breakWords: true,
      lineHeight: 17
    }
  });
  wrapText.x = 14;
  wrapText.y = 133;
  ui.addChild(wrapText);

  // ---------- 升级卡（两张） ----------
  const cardsGfx = new PIXI.Graphics();
  function drawCard(x, y, w, h) {
    cardsGfx.poly([x, y, x + w, y, x + w, y + h - 8, x + w - 8, y + h, x, y + h])
      .fill({ color: 0x0a1817, alpha: 0.94 })
      .stroke({ width: 1.2, color: 0x2c6b53, alpha: 1 });
    cardsGfx.rect(x + 1, y + 2, 2.5, h - 4).fill({ color: 0x46e08a, alpha: 0.85 });
    cardsGfx.circle(x + w - 13, y + 12, 2).fill({ color: 0x3ccdff, alpha: 1 });
    cardsGfx.poly([x + 15, y + 54, x + w - 10, y + 54, x + w - 10, y + 68, x + 10, y + 68, x + 10, y + 59])
      .fill({ color: 0x46e08a, alpha: 1 });
  }
  const cardA = { x: 10, y: cardsY, w: 182, h: cardsH };
  const cardB = { x: 198, y: cardsY, w: 182, h: cardsH };
  drawCard(cardA.x, cardA.y, cardA.w, cardA.h);
  drawCard(cardB.x, cardB.y, cardB.w, cardB.h);
  ui.addChild(cardsGfx);

  function addCardTexts(c, title, sub, value, valueFill, barLabel) {
    mkText(ui, title, c.x + 12, c.y + 6, 12, '#e6f3ff', '700');
    mkText(ui, sub, c.x + 12, c.y + 22, 7, '#7f95b5', '400', { fontFamily: FONT_M, letterSpacing: 0.5 });
    const v = mkText(ui, value, c.x + 12, c.y + 32, 14, valueFill, '700', { fontFamily: FONT_M });
    v.alpha = 0.96;
    const b = mkText(ui, barLabel, c.x + c.w / 2, c.y + 61, 10, '#04200f', '700');
    b.anchor.set(0.5, 0.5);
  }
  addCardTexts(cardA, '回收价值', 'RECOVERY VALUE', money.formatMoney(3400000), '#46e08a', '回收成功率 75%');
  addCardTexts(cardB, '维修费', 'REPAIR FEE', '-' + money.formatMoney(1200), '#f9ba5b', '维修等待 10 秒');

  // ---------- 底部导航（5 图标 + 中间青色激活火箭块 + 状态点） ----------
  const navGfx = new PIXI.Graphics();
  // 刻度尺线
  navGfx.moveTo(0, navY - 2).lineTo(W, navY - 2);
  for (let x = 8; x < W; x += 16) {
    navGfx.moveTo(x, navY - 7).lineTo(x, navY - 2);
  }
  navGfx.stroke({ width: 1, color: 0x1d3253, alpha: 1 });
  navGfx.rect(0, navY, W, H - navY).fill({ color: 0x040916, alpha: 0.96 });
  // 中间青色激活块（切左上/右下角）+ 深墨火箭
  navGfx.poly([171, 766, 229, 766, 229, 794, 219, 804, 161, 804, 161, 776]).fill({ color: 0x3ccdff, alpha: 1 });
  const ink = 0x04202b;
  navGfx.poly([195, 771, 199.5, 779, 190.5, 779]).fill({ color: ink, alpha: 1 });
  navGfx.rect(191.5, 779, 7, 8).fill({ color: ink, alpha: 1 });
  navGfx.poly([191.5, 784, 187.5, 789, 191.5, 787.5]).fill({ color: ink, alpha: 1 });
  navGfx.poly([198.5, 784, 202.5, 789, 198.5, 787.5]).fill({ color: ink, alpha: 1 });
  navGfx.poly([193.4, 788, 195, 792, 196.6, 788]).fill({ color: ink, alpha: 1 });
  // 四个灰色线稿图标（无文字：盒 / 星球 / 烧瓶 / 显示器）
  const navInk = 0x55698a;
  const nw = 1.5;
  // 盒
  navGfx.rect(31, 778, 16, 13).stroke({ width: nw, color: navInk, alpha: 1 });
  navGfx.moveTo(31, 783).lineTo(47, 783);
  navGfx.moveTo(36, 774).lineTo(36, 778);
  navGfx.moveTo(42, 774).lineTo(42, 778);
  navGfx.moveTo(36, 774).lineTo(42, 774);
  navGfx.stroke({ width: nw, color: navInk, alpha: 1 });
  // 星球
  navGfx.circle(117, 785.5, 7).stroke({ width: nw, color: navInk, alpha: 1 });
  navGfx.ellipse(117, 786.5, 12.5, 4.2).stroke({ width: nw, color: navInk, alpha: 1 });
  // 烧瓶
  navGfx.poly([270, 775, 270, 782, 262.5, 795, 283.5, 795, 276, 782, 276, 775]).stroke({ width: nw, color: navInk, alpha: 1 });
  navGfx.moveTo(266, 790).lineTo(280, 790);
  navGfx.stroke({ width: nw, color: navInk, alpha: 1 });
  // 显示器
  navGfx.rect(341, 777, 20, 13).stroke({ width: nw, color: navInk, alpha: 1 });
  navGfx.moveTo(351, 790).lineTo(351, 794);
  navGfx.moveTo(346, 794).lineTo(356, 794);
  navGfx.stroke({ width: nw, color: navInk, alpha: 1 });
  // 状态点（清晰实心点）
  navGfx.circle(39, 771, 2.2).fill({ color: 0x46e08a, alpha: 1 });
  navGfx.circle(117, 771, 2.2).fill({ color: 0x3ccdff, alpha: 1 });
  navGfx.circle(273, 771, 2.2).fill({ color: 0x46e08a, alpha: 1 });
  navGfx.circle(351, 771, 2.2).fill({ color: 0x3ccdff, alpha: 1 });
  ui.addChild(navGfx);

  // 状态点呼吸光晕
  const navGlow = [];
  const glowDefs = [[39, 0x46e08a], [117, 0x3ccdff], [273, 0x46e08a], [351, 0x3ccdff]];
  for (let i = 0; i < glowDefs.length; i++) {
    const s = new PIXI.Sprite(atlas.dot);
    s.anchor.set(0.5);
    s.x = glowDefs[i][0];
    s.y = 771;
    s.scale.set(0.2);
    s.tint = glowDefs[i][1];
    s.blendMode = 'add';
    s.alpha = 0.2;
    ui.addChild(s);
    navGlow.push(s);
  }

  // ---------- 底部提示条（原版主屏提示条位：左侧「分包」标签 + 状态文字） ----------
  const banner = new PIXI.Container();
  banner.x = W / 2;
  banner.y = tipY + tipH / 2;
  const bannerBg = new PIXI.Graphics();
  const bannerTag = new PIXI.Graphics();
  const bannerTagText = new PIXI.Text({ text: '分包', style: { fontFamily: FONT, fontSize: 9.5, fill: '#ffffff', fontWeight: '700' } });
  bannerTagText.anchor.set(0.5, 0.5);
  bannerTagText.x = -(W / 2 - 10) + 8 + 16;
  bannerTagText.y = 0;
  const bannerText = new PIXI.Text({ text: '', style: { fontFamily: FONT, fontSize: 11, fill: '#ffffff', fontWeight: '600' } });
  bannerText.anchor.set(0, 0.5);
  bannerText.y = 0;
  banner.addChild(bannerBg, bannerTag, bannerTagText, bannerText);
  ui.addChild(banner);

  // ---------- 页签按钮（3 个：发射 / 加载分包 / 音效） ----------
  const btnDefs = [
    { id: 'fire', label: '发射', x: 10, w: 146 },
    { id: 'sub', label: '加载分包', x: 161, w: 132 },
    { id: 'beep', label: '音效', x: 298, w: 82 }
  ];
  const BTN_H = tabsH;
  const BTN_Y = tabsY;
  const buttons = [];
  const btnRefs = {};
  btnDefs.forEach(function (def) {
    const c = new PIXI.Container();
    c.pivot.set(def.w / 2, BTN_H / 2);
    c.x = def.x + def.w / 2;
    c.y = BTN_Y + BTN_H / 2;
    const bg = new PIXI.Graphics();
    c.addChild(bg);
    const label = new PIXI.Text({
      text: def.label,
      style: { fontFamily: FONT, fontSize: 14, fill: '#ffffff', fontWeight: '700' }
    });
    label.anchor.set(0.5, 0.5);
    label.x = def.w / 2;
    label.y = BTN_H / 2 - 0.5;
    c.addChild(label);
    ui.addChild(c);
    btnRefs[def.id] = { def: def, c: c, bg: bg, label: label };
    buttons.push({ id: def.id, label: def.label, x: def.x, y: BTN_Y, w: def.w, h: BTN_H });
  });

  function chamferTRPath(g, x, y, w, h, cut) {
    g.poly([x, y, x + w - cut, y, x + w, y + cut, x + w, y + h, x, y + h]);
  }

  // ---------- 状态 ----------
  const state = {
    fires: 0,
    launchT: -1,
    launchPhase: 'idle',
    launchThrottle: 0,
    launchCharge: 0,
    launchRisePx: 0,
    frames: 0,
    shipMin: 0,
    shipMax: 0,
    tiltMin: 0,
    tiltMax: 0,
    subText: '分包：未加载',
    bannerText: '分包：未加载',
    subPhase: 'idle',
    bannerPulse: 0,
    launchPin: -1,
    panelK: 0,
    panelTarget: 0,
    panelBottom: fullBottom,
    puffAcc: 0,
    sparkAcc: 0,
    trailAcc: 0
  };

  function paintBtn(id, pressed) {
    const r = btnRefs[id];
    if (!r) return;
    const w = r.def.w;
    const h = BTN_H;
    const bg = r.bg;
    bg.clear();
    if (id === 'fire') {
      // 激活页签：实心青色 + 右上切角 + 底部深青条 + 深色状态点
      chamferTRPath(bg, 0, 0, w, h, 10);
      bg.fill({ color: pressed ? 0x2fb8e6 : 0x3ccdff, alpha: 1 });
      bg.rect(0, h - 3.5, w, 3.5).fill({ color: 0x1a7ea0, alpha: 1 });
      bg.circle(w - 12, 11, 2.4).fill({ color: 0x0a4358, alpha: 1 });
      r.label.tint = 0x04202b;
    } else {
      let border = 0x1d3253;
      let dot = 0x46e08a;
      if (id === 'sub') {
        const ph = state.subPhase;
        border = ph === 'loaded' ? 0x46e08a : (ph === 'failed' ? 0xff5a6a : (ph === 'loading' ? 0xffb648 : 0x1d3253));
        dot = ph === 'loaded' ? 0x46e08a : (ph === 'failed' ? 0xff5a6a : (ph === 'loading' ? 0xffb648 : 0x3ccdff));
      }
      chamferTRPath(bg, 0, 0, w, h, 10);
      bg.fill({ color: 0x0b1729, alpha: pressed ? 0.82 : 0.96 });
      chamferTRPath(bg, 0, 0, w, h, 10);
      bg.stroke({ width: 1.2, color: border, alpha: 0.95 });
      bg.circle(w - 12, 11, 2.4).fill({ color: dot, alpha: 1 });
    }
    r.c.scale.set(pressed ? 0.97 : 1);
  }

  function hit(x, y) {
    for (let i = 0; i < buttons.length; i++) {
      const b = buttons[i];
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b.id;
    }
    return null;
  }

  function press(id, down) {
    paintBtn(id, !!down);
  }

  function refreshStats() {
    statsText.text = '发射 ' + state.fires + ' 次';
  }

  // 纯函数：给定发射后经过的秒数，返回该时刻的发射阶段 / 进度（与画面更新共用同一模型）
  function launchSample(t) {
    if (!(t >= 0) || t >= LAUNCH_SPAN) {
      return { phase: 'idle', t: t, throttle: 0, risePx: 0, riseFrac: 0, scale: 1, charge: 0, m: 0, chargeSec: CHARGE_SEC, ascentSec: ASCENT_SEC, launchHeight: launchHeight };
    }
    if (t < CHARGE_SEC) {
      // 点火蓄能：低尾焰 + 轻微抖动，火箭固定在台面；蓄能进度在整个蓄能时长内逐步爬升
      const k = Math.min(1, t / CHARGE_SEC);
      const charge = 1 - Math.pow(1 - k, 2);
      return {
        phase: 'charge', t: t,
        throttle: 0.1 + 0.28 * charge,
        risePx: 0, riseFrac: 0,
        scale: 1 + 0.02 * charge,
        charge: charge, m: 0,
        chargeSec: CHARGE_SEC, ascentSec: ASCENT_SEC, launchHeight: launchHeight
      };
    }
    // 升空加速：零初速匀加速（位移 ∝ 时间²），总高度 = Kt = max(120, horizon-150)
    // 视觉上随高度轻微收小（远去的透视感）；原作 1.25 是固定绘制比例，不是动画缩放
    const m = Math.min(1, (t - CHARGE_SEC) / ASCENT_SEC);
    const risePx = launchHeight * m * m;
    return {
      phase: 'ascent', t: t,
      throttle: 0.42 + 0.58 * Math.min(1, (t - CHARGE_SEC) / 0.35),
      risePx: risePx, riseFrac: m * m,
      scale: 1.02 - 0.16 * m,
      charge: 1, m: m,
      chargeSec: CHARGE_SEC, ascentSec: ASCENT_SEC, launchHeight: launchHeight
    };
  }

  // 验证/截图辅助：把发射时钟钉在某一时刻（-1 / null 取消），仅用于确定性截图，不影响正常播放
  function pinLaunch(t) {
    if (t == null || !(t >= 0)) {
      state.launchPin = -1;
      if (state.launchT >= LAUNCH_SPAN + CLEAR_SEC) state.launchT = -1;
      state.panelTarget = (state.launchT >= 0 && state.launchT < LAUNCH_SPAN) ? 1 : 0;
      return;
    }
    state.launchPin = t;
    state.launchT = t;
    state.panelTarget = 1;
    applyPanelLayout(1);
  }

  function fire() {
    if (state.launchT >= 0) return false; // 蓄能/升空/清场期间再次点击不重复发射
    state.fires++;
    state.launchT = 0;
    state.panelTarget = 1;
    state.launchPhase = 'charge';
    state.launchThrottle = 0;
    state.launchCharge = 0;
    state.launchRisePx = 0;
    refreshStats();
    return true;
  }

  // 顶部面板在「完整态（含信息行）」与「紧凑态（进度栏下缘）」之间过渡（k=0 完整，k=1 紧凑）
  let panelBottomCur = fullBottom;
  function applyPanelLayout(k) {
    const kk = clamp(k, 0, 1);
    state.panelK = kk;
    infoBg.alpha = 1 - kk;
    wrapText.alpha = 1 - kk;
    panelBottomCur = lerp(fullBottom, compactBottom, kk);
    state.panelBottom = panelBottomCur;
  }

  // 装载 / 收益标注随升空淡出：risePx ≥ 10 开始淡出，到 46 完全隐藏（此时箭尖已进入标注区 y≈236）
  function applyPadCallout(risePx) {
    const a = clamp(1 - (risePx - 10) / 36, 0, 1);
    padCallout.alpha = a;
    padCallout.visible = a > 0.01;
  }

  function fitBannerText(text) {
    const s = String(text);
    if (s.length <= 24) return s;
    return s.slice(0, 23) + '…';
  }

  function redrawBanner() {
    const style = SUB_STYLE[state.subPhase] || SUB_STYLE.idle;
    bannerText.text = fitBannerText(state.bannerText);
    bannerText.tint = style.tint;
    const hw = W / 2 - 10; // 185
    const cut = 8;
    bannerBg.clear();
    bannerBg.poly([-hw, -15, hw - cut, -15, hw, -15 + cut, hw, 15, -hw, 15]).fill({ color: 0x0b1526, alpha: 0.95 });
    bannerBg.poly([-hw, -15, hw - cut, -15, hw, -15 + cut, hw, 15, -hw, 15]).stroke({ width: 1.2, color: style.border, alpha: 0.95 });
    bannerTag.clear();
    bannerTag.rect(-hw + 8, -9, 32, 18).fill({ color: style.accent, alpha: 1 });
    bannerTagText.tint = style.tagInk;
    bannerText.x = -hw + 10 + 44;
    bannerText.y = 0;
  }

  function setSub(text, phase) {
    state.subText = String(text);
    state.bannerText = String(text);
    state.subPhase = phase || 'idle';
    state.bannerPulse = 1;
    // 小字仅作状态提示：先去掉尾部「Lv.N」再截断到 16 字（完整文本见提示条与 state.subText），避免出现省略号
    const smallText = state.subText.replace(/\s*Lv\.\d+\s*$/, '');
    subStat.text = smallText.length > 16 ? smallText.slice(0, 15) + '…' : smallText;
    subStat.tint = (SUB_STYLE[state.subPhase] || SUB_STYLE.idle).tint;
    redrawBanner();
    const r = btnRefs.sub;
    if (r) {
      const ph = state.subPhase;
      r.label.text = ph === 'loading' ? '加载中…' : (ph === 'loaded' ? '已加载' : (ph === 'failed' ? '重试' : '加载分包'));
      r.label.tint = ph === 'loaded' ? 0x8ff5c0 : (ph === 'failed' ? 0xff9d90 : (ph === 'loading' ? 0xffd79a : 0xd8e6fb));
      paintBtn('sub', false);
    }
  }

  function setDiag(text) {
    diagText.text = text;
  }

  // 场景左上状态 chip：空闲「工厂 待命」/ 点火蓄能 / 升空加速
  let chipKey = '';
  function paintChip(phase, frac) {
    const f = clamp(frac, 0, 1);
    const pct = Math.round(f * 100);
    const key = phase + '|' + pct;
    if (key === chipKey) return;
    chipKey = key;
    let color = 0xf9ba5b;
    let tint = 0xffd79a;
    let label = '工厂 待命';
    if (phase === 'charge') {
      color = 0xffb23e;
      tint = 0xffd79a;
      label = '点火蓄能 ' + pct + '%';
    } else if (phase === 'ascent') {
      color = 0x3ccdff;
      tint = 0x8fe6ff;
      label = '升空加速 ' + pct + '%';
    }
    chipText.text = label;
    chipText.tint = tint;
    chipBg.clear();
    chipBg.poly([0, 0, CHIP_W - 6, 0, CHIP_W, 6, CHIP_W, CHIP_H, 0, CHIP_H]).fill({ color: 0x0a1526, alpha: 0.88 });
    chipBg.poly([0, 0, CHIP_W - 6, 0, CHIP_W, 6, CHIP_W, CHIP_H, 0, CHIP_H]).stroke({ width: 1.1, color: color, alpha: 0.85 });
    chipBar.clear();
    chipBar.rect(9, 19, 100, 4).fill({ color: 0x16294a, alpha: 0.95 });
    chipBar.rect(9, 19, Math.max(2.4, 100 * f), 4).fill({ color: color, alpha: 0.95 });
  }

  function applyFlame(throttle, t) {
    if (!(throttle > 0.001)) {
      flameGlow.visible = false;
      flameOuter.visible = false;
      flameCore.visible = false;
      return;
    }
    flameGlow.visible = true;
    flameOuter.visible = true;
    flameCore.visible = true;
    const th = clamp(throttle, 0, 1);
    const flick = 0.93 + 0.05 * Math.sin(t * 47) + 0.03 * Math.sin(t * 83 + 1.7);
    const sy = (0.05 + 0.98 * Math.pow(th, 1.55)) * flick;
    const sx = 0.5 + 0.55 * th;
    flameOuter.scale.set(sx * RS, sy * RS);
    flameOuter.alpha = 0.95;
    flameOuter.x = Math.sin(t * 31) * 0.8 * th;
    flameCore.scale.set((0.62 + 0.3 * th) * RS, sy * 0.72 * RS);
    flameCore.alpha = 0.95;
    flameCore.x = flameOuter.x;
    // 仅保留贴近焰体的低强度暖色微光（不产生脱离焰体的光球，保持线稿观感）
    flameGlow.scale.set(0.32 + 0.42 * th);
    flameGlow.alpha = 0.08 + 0.18 * th;
    flameGlow.y = 18 + 16 * th;
  }

  function updatePuffs(dt) {
    for (let i = 0; i < MAX_PUFFS; i++) {
      const p = puffPool[i];
      if (!p.on) continue;
      p.life += dt;
      if (p.life >= p.max) {
        p.on = false;
        p.s.visible = false;
        continue;
      }
      const k = p.life / p.max;
      const damp = Math.max(0, 1 - p.drag * dt);
      p.vx *= damp;
      p.vy = p.vy * damp + p.buoy * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const size = lerp(p.s0, p.s1, Math.sqrt(k));
      p.s.x = p.x;
      p.s.y = p.y;
      p.s.scale.set(size / 32);
      p.s.alpha = p.a0 * Math.min(1, k * 9) * Math.pow(1 - k, 1.35);
    }
  }

  function updateSparks(dt) {
    for (let i = 0; i < MAX_SPARKS; i++) {
      const p = sparkPool[i];
      if (!p.on) continue;
      p.life += dt;
      if (p.life >= p.max) {
        p.on = false;
        p.s.visible = false;
        continue;
      }
      p.vy += p.grav * dt;
      p.vx *= Math.max(0, 1 - 0.8 * dt);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const k = p.life / p.max;
      p.s.x = p.x;
      p.s.y = p.y;
      const sc = (p.size * (1 - 0.55 * k)) / 32;
      p.s.scale.set(sc);
      p.s.alpha = Math.min(1, (1 - k) * 1.6);
    }
  }

  function update(dt, t) {
    state.frames++;
    // 海浪平铺滚动（远慢近快）
    waveFar.tilePosition.x -= 6 * dt;
    waveMid.tilePosition.x -= 10 * dt;
    waveNear.tilePosition.x -= 15 * dt;

    // 回收船：上下 ±2.5px、轻倾 ±1.6°，周期 3.2s（D4 默认参数）
    const w = (Math.PI * 2) / SHIP_BOB_PERIOD;
    const offY = Math.sin(t * w) * SHIP_BOB_AMP;
    ship.y = shipBaseY + offY;
    ship.rotation = Math.sin(t * w * 0.8 + 0.6) * ((SHIP_TILT_DEG * Math.PI) / 180);
    shipLabel.y = ship.y + 21;
    if (offY < state.shipMin) state.shipMin = offY;
    if (offY > state.shipMax) state.shipMax = offY;
    if (ship.rotation < state.tiltMin) state.tiltMin = ship.rotation;
    if (ship.rotation > state.tiltMax) state.tiltMax = ship.rotation;
    radar.scale.x = 0.25 + 0.75 * Math.abs(Math.cos(t * 1.15));

    // 回收塔顶红灯脉冲
    beaconSpr.alpha = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(t * 2.4));

    // 星点轻微闪烁（不漂移，保持稀疏星图）
    for (let i = 0; i < starData.length; i++) {
      const s = starData[i];
      s.p.alpha = 0.2 + 0.55 * (0.5 + 0.5 * Math.sin(t * s.tw + s.phase));
    }

    // 余烬（发射区地面附近缓慢上升的琥珀火星）
    for (let i = 0; i < emberData.length; i++) {
      const e = emberData[i];
      e.p.y = horizon - 3 - ((t * e.rise + e.off * 34) % 34);
      e.p.x = e.x + Math.sin(t * 1.1 + e.phase) * e.drift;
      e.p.alpha = 0.12 + 0.42 * (0.5 + 0.5 * Math.sin(t * 3 + e.phase));
    }

    // 底部导航状态点呼吸
    for (let i = 0; i < navGlow.length; i++) {
      navGlow[i].alpha = 0.16 + 0.26 * (0.5 + 0.5 * Math.sin(t * 2.2 + i * 1.3));
    }

    // ---------- 发射时序（原作三阶段：点火蓄能 -> 升空二次加速 -> 清场冷却） ----------
    if (state.launchT >= 0) {
      if (state.launchPin >= 0) state.launchT = state.launchPin;
      else state.launchT += dt;
      const lt = state.launchT;
      if (lt >= LAUNCH_SPAN + CLEAR_SEC) {
        state.launchT = -1;
        state.launchPhase = 'idle';
        state.launchThrottle = 0;
        state.launchCharge = 0;
        state.launchRisePx = 0;
        state.panelTarget = 0;
        rocket.x = rocketCx;
        rocket.y = rocketBaseY;
        rocket.scale.set(1);
        rocket.alpha = 1;
        applyFlame(0, t);
        applyPadCallout(0);
        paintChip('idle', 0.35);
      } else {
        const smp = launchSample(lt);
        state.launchPhase = smp.phase;
        state.launchThrottle = smp.throttle;
        state.launchCharge = smp.charge;
        state.launchRisePx = smp.risePx;
        applyPadCallout(smp.phase === 'ascent' ? smp.risePx : 0);
        if (smp.phase === 'charge') {
          // 点火蓄能：固定台面轻微震颤，尾焰由弱转强，持续低强度烟团与火星
          rocket.x = rocketCx + Math.sin(t * 68) * 0.34 * smp.charge;
          rocket.y = rocketBaseY + Math.sin(t * 53) * 0.22 * smp.charge;
          rocket.scale.set(smp.scale);
          rocket.alpha = 1;
          applyFlame(smp.throttle, t);
          paintChip('charge', smp.charge);
          state.puffAcc += dt * (1.4 + 11 * smp.charge);
          while (state.puffAcc >= 1) {
            state.puffAcc -= 1;
            const side = rnd() < 0.5 ? -1 : 1;
            spawnPuff(
              rocketCx + side * (6 + rnd() * 15),
              rocketBaseY + 4 + rnd() * 3,
              side * (8 + rnd() * 30),
              -(4 + rnd() * 16),
              1.5 + rnd() * 1.1,
              8, 30 + rnd() * 18,
              0.15 + 0.12 * smp.charge,
              rnd() < 0.45 ? 0xffd9b0 : 0xb9c9e2,
              1.1, -6
            );
          }
          state.sparkAcc += dt * (1.4 + 9 * smp.charge);
          while (state.sparkAcc >= 1) {
            state.sparkAcc -= 1;
            const side = rnd() < 0.5 ? -1 : 1;
            spawnSpark(rocketCx + (rnd() - 0.5) * 26, rocketBaseY + 2, side * (20 + rnd() * 70), -(30 + rnd() * 80), 0.5 + rnd() * 0.5, 5 + rnd() * 5);
          }
        } else if (smp.phase === 'ascent') {
          // 升空加速：位移 ∝ t²；尾焰全开、地面大烟团 + 火箭尾迹烟
          rocket.x = rocketCx;
          rocket.y = rocketBaseY - smp.risePx;
          rocket.scale.set(smp.scale);
          // 不提前淡出：发射期间顶部信息行收起，火箭保持不透明持续加速上升，直到自然没入面板下缘
          rocket.alpha = 1;
          applyFlame(smp.throttle, t);
          paintChip('ascent', smp.m);
          const since = lt - CHARGE_SEC;
          if (since < 1.9) {
            state.puffAcc += dt * (46 * (1 - since / 2.1));
            while (state.puffAcc >= 1) {
              state.puffAcc -= 1;
              const side = rnd() < 0.5 ? -1 : 1;
              spawnPuff(
                rocketCx + (rnd() - 0.5) * 24,
                rocketBaseY + 3 + rnd() * 5,
                side * (36 + rnd() * 108),
                -(6 + rnd() * 26),
                1.1 + rnd() * 1.0,
                12, 40 + rnd() * 28,
                0.24 + rnd() * 0.12,
                rnd() < 0.4 ? 0xffe2c4 : 0xc7d5ea,
                1.5, 3
              );
            }
          }
          if (lt < LAUNCH_SPAN - 0.1) {
            state.trailAcc += dt * 34;
            while (state.trailAcc >= 1) {
              state.trailAcc -= 1;
              spawnPuff(
                rocketCx + (rnd() - 0.5) * 12,
                rocket.y + 8 + rnd() * 10,
                (rnd() - 0.5) * 18,
                14 + rnd() * 24,
                0.7 + rnd() * 0.5,
                9, 30 + rnd() * 14,
                0.13 + rnd() * 0.06,
                0xd6e2f4,
                1.0, 6
              );
            }
          }
          if (since < 1.8) {
            state.sparkAcc += dt * 40 * (1 - since / 2.0);
            while (state.sparkAcc >= 1) {
              state.sparkAcc -= 1;
              const side = rnd() < 0.5 ? -1 : 1;
              spawnSpark(rocketCx + (rnd() - 0.5) * 18, rocketBaseY + 2, side * (40 + rnd() * 120), -(40 + rnd() * 120), 0.55 + rnd() * 0.6, 6 + rnd() * 6);
            }
          }
        } else {
          // 清场冷却（clearSec）：火箭已离场，面板展开复位，火箭淡入回到台面准备下一次发射
          state.launchPhase = 'idle';
          state.launchThrottle = 0;
          state.panelTarget = 0;
          applyFlame(0, t);
          const kin = (lt - (LAUNCH_SPAN + 0.45)) / 0.5;
          rocket.x = rocketCx;
          rocket.y = rocketBaseY;
          rocket.scale.set(1);
          rocket.alpha = kin > 0 ? Math.min(1, kin) : 0;
          applyPadCallout(0);
          paintChip('idle', 0.35);
        }
      }
    }

    // 面板收缩/展开过渡（约 0.14s）
    if (Math.abs(state.panelK - state.panelTarget) > 0.0005) {
      const step = dt * 7.5;
      const nk = state.panelTarget > state.panelK
        ? Math.min(state.panelTarget, state.panelK + step)
        : Math.max(state.panelTarget, state.panelK - step);
      applyPanelLayout(nk);
    }

    updatePuffs(dt);
    updateSparks(dt);

    // 提示条脉冲（提示已更新）
    if (state.bannerPulse > 0) {
      state.bannerPulse = Math.max(0, state.bannerPulse - dt * 3.2);
      banner.scale.set(1 + 0.035 * state.bannerPulse);
    }
  }

  function textMetrics() {
    let lines = 1;
    try { lines = Math.max(1, Math.round(wrapText.height / 17)); } catch (e) { /* ignore */ }
    let measured = null;
    try {
      const m = PIXI.CanvasTextMetrics.measureText(wrapText.text, wrapText.style);
      measured = { lines: m.lines.length, width: m.width, height: m.height, maxLineWidth: m.maxLineWidth };
    } catch (e) {
      measured = { error: String(e && e.message ? e.message : e) };
    }
    return {
      titleWidth: titleText.width,
      titleHeight: titleText.height,
      latinWidth: latinText.width,
      latinHeight: latinText.height,
      wrapWidth: wrapText.width,
      wrapHeight: wrapText.height,
      wrapLines: lines,
      statsWidth: statsText.width,
      measured: measured
    };
  }

  function stats() {
    return {
      fires: state.fires,
      frames: state.frames,
      launchT: state.launchT,
      launchPhase: state.launchPhase,
      launchThrottle: Math.round(state.launchThrottle * 1000) / 1000,
      launchCharge: Math.round(state.launchCharge * 1000) / 1000,
      launchRisePx: Math.round(state.launchRisePx * 100) / 100,
      chargeSec: CHARGE_SEC,
      ascentSec: ASCENT_SEC,
      clearSec: CLEAR_SEC,
      launchHeight: launchHeight,
      launchPin: state.launchPin,
      panelBottom: Math.round(panelBottomCur * 10) / 10,
      panelK: Math.round(state.panelK * 1000) / 1000,
      rocketX: rocket.x,
      rocketY: rocket.y,
      rocketBaseY: rocketBaseY,
      rocketCx: rocketCx,
      rocketScale: rocket.scale.x,
      rocketAlpha: rocket.alpha,
      text: state.subText,
      subText: state.subText,
      bannerText: state.bannerText,
      subPhase: state.subPhase,
      substatTint: subStat.tint,
      horizon: horizon,
      shipBaseY: shipBaseY,
      shipBaseX: shipBaseX,
      shipY: ship.y,
      shipRotationDeg: (ship.rotation * 180) / Math.PI,
      shipBobRangePx: [state.shipMin, state.shipMax],
      shipTiltRangeDeg: [(state.tiltMin * 180) / Math.PI, (state.tiltMax * 180) / Math.PI],
      shipBobAmpPx: SHIP_BOB_AMP,
      shipTiltAmpDeg: SHIP_TILT_DEG,
      shipBobPeriodSec: SHIP_BOB_PERIOD,
      stars: starData.length,
      embers: emberData.length,
      chipVisible: chip.visible,
      chipText: chipText.text,
      art: { textures: texCount, puffs: MAX_PUFFS, sparks: MAX_SPARKS },
      buttons: buttons.map(function (b) {
        return { id: b.id, label: btnRefs[b.id] ? btnRefs[b.id].label.text : b.label, x: b.x, y: b.y, w: b.w, h: b.h };
      })
    };
  }

  // 初始状态
  applyPanelLayout(0);
  applyPadCallout(0);
  paintBtn('fire', false);
  paintBtn('sub', false);
  paintBtn('beep', false);
  setSub('分包：未加载', 'idle');
  state.bannerPulse = 0;
  banner.scale.set(1);
  paintChip('idle', 0.35);

  return {
    root: root,
    buttons: buttons,
    hit: hit,
    press: press,
    fire: fire,
    setSub: setSub,
    setDiag: setDiag,
    update: update,
    textMetrics: textMetrics,
    stats: stats,
    launchSample: launchSample,
    pinLaunch: pinLaunch,
    CHARGE_SEC: CHARGE_SEC,
    ASCENT_SEC: ASCENT_SEC
  };
}

module.exports = { create: create, CHARGE_SEC: CHARGE_SEC, ASCENT_SEC: ASCENT_SEC, CLEAR_SEC: CLEAR_SEC };

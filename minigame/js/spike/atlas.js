'use strict';
// 程序化纹理图集（M0）：用 2D 离屏 canvas 绘制 6 个 32×32 精灵 -> PIXI.Texture.from(canvas)
// -> 再按 frame 切出子纹理（与原版 src/scene/core.js 的 Yg/Hg/mg.* 方案一致）。
// 不引入任何图片素材文件。

const CELL = 32;
const NAMES = ['dot', 'spark', 'coin', 'point', 'chevron', 'ring'];

function build(PIXI, createCanvas) {
  const c = createCanvas(CELL * NAMES.length, CELL);
  const g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);

  // 0 dot：柔光圆点
  {
    const cx = CELL * 0.5;
    const grd = g.createRadialGradient(cx, cx, 0, cx, cx, 15);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.35, 'rgba(255,255,255,0.72)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, CELL, CELL);
  }

  // 1 spark：四角星
  {
    g.save();
    g.translate(CELL * 1.5, CELL * 0.5);
    g.fillStyle = '#ffffff';
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const r = i % 2 === 0 ? 14 : 4;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.closePath();
    g.fill();
    g.beginPath();
    g.arc(0, 0, 3, 0, Math.PI * 2);
    g.fillStyle = '#fff6d8';
    g.fill();
    g.restore();
  }

  // 2 coin：琥珀色币
  {
    const cx = CELL * 2.5;
    g.beginPath();
    g.arc(cx, 16, 13, 0, Math.PI * 2);
    g.fillStyle = '#ffb648';
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = '#b8741a';
    g.stroke();
    g.beginPath();
    g.arc(cx, 16, 8, 0, Math.PI * 2);
    g.lineWidth = 1.6;
    g.strokeStyle = 'rgba(255,240,200,0.9)';
    g.stroke();
    g.beginPath();
    g.arc(cx - 4, 12, 2.4, 0, Math.PI * 2);
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.fill();
  }

  // 3 point：星图点（青色菱形）
  {
    const cx = CELL * 3.5;
    g.beginPath();
    g.moveTo(cx, 3);
    g.lineTo(cx + 12, 16);
    g.lineTo(cx, 29);
    g.lineTo(cx - 12, 16);
    g.closePath();
    g.fillStyle = '#35e0c8';
    g.fill();
    g.lineWidth = 1.6;
    g.strokeStyle = 'rgba(220,255,250,0.85)';
    g.stroke();
    g.beginPath();
    g.moveTo(cx, 9);
    g.lineTo(cx + 5, 16);
    g.lineTo(cx, 23);
    g.lineTo(cx - 5, 16);
    g.closePath();
    g.fillStyle = 'rgba(8,48,44,0.55)';
    g.fill();
  }

  // 4 chevron：V 形箭头
  {
    const cx = CELL * 4.5;
    g.strokeStyle = '#ffffff';
    g.lineWidth = 3.2;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(cx - 9, 11);
    g.lineTo(cx, 21);
    g.lineTo(cx + 9, 11);
    g.stroke();
  }

  // 5 ring：圆环
  {
    const cx = CELL * 5.5;
    g.beginPath();
    g.arc(cx, 16, 11, 0, Math.PI * 2);
    g.lineWidth = 3;
    g.strokeStyle = '#ffffff';
    g.stroke();
  }

  const base = PIXI.Texture.from(c);
  const frames = {};
  for (let i = 0; i < NAMES.length; i++) {
    frames[NAMES[i]] = new PIXI.Texture({
      source: base.source,
      frame: new PIXI.Rectangle(i * CELL, 0, CELL, CELL)
    });
  }
  frames.base = base;
  frames.canvasSize = [c.width, c.height];
  frames.names = NAMES.slice();
  return frames;
}

module.exports = { build: build, NAMES: NAMES, CELL: CELL };

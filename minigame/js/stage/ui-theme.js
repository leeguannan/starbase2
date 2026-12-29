'use strict';
// 《星港轨道计划》UI 设计 token（M2 精修）：颜色 / 字体 / 字号 / 圆角 / 间距 / 动效时长与缓动。
// 纯数据 + 纯函数，Node 可直接 require；不依赖任何平台模块。
const NAME = 'starharbor-blueprint';
const VERSION = 'd12-theme-1';

// 原 ui-layer.js COLORS 的 23 个键：键名与值必须原样保留（既有截图/断言依赖）
const COLORS = {
  hudBg: '#070a0f', panelBg: '#070a0f', cardBg: '#0b1017', cardLine: '#2b323a',
  line: '#1b2026', line2: '#2b323a', line3: '#4a535d',
  ink: '#e9edf2', ink2: '#a5aeb8', ink3: '#6b747e',
  inkDark: '#04121a', teal: '#63d3dc', cyan: '#3ccdff', out: '#46e08a', tok: '#ffb23e', new: '#ff3d5e',
  btnOnBg: '#0e2c25', btnOffBg: '#0c1016', tipBg: '#0b1118', cashBg: '#0c1c14', tabOffBg: '#0d1219', warnBg: '#170c10',
  modalDim: 'rgba(3,7,11,0.72)',
  // D12 新增 11 个语义色：从 ui-layer 内联字面量提升（值不得改，像素级等价）
  red: '#ff4f4f', yellow: '#ffe066', violet: '#a98bff', blue: '#5b9dff', sky: '#4fd8ff',
  inkBright: '#e6edf7', steel: '#424950', knob: '#1b2028',
  shadow: '#000', shadowClear: 'rgba(0,0,0,0)', textShadow: 'rgba(0,0,0,0.92)'
};
// 原版标注颜色类映射（原 OV_COL 10 键；键与值都不变）
const OVERLAY_COLORS = {
  amber: COLORS.tok, blue: COLORS.blue, red: COLORS.red, green: COLORS.out, violet: COLORS.violet,
  yellow: COLORS.yellow, cyan: COLORS.sky, white: COLORS.inkBright, teal: COLORS.teal, dimv: COLORS.steel
};
const FONT = ' "PingFang SC","Microsoft YaHei",sans-serif';
function font(px, weight) { return String(weight || 600) + ' ' + px + 'px' + FONT; }
// 字号标尺（值与现有界面常用字号一致；ui-layer 的标题/返回/行标签/副注等改用 TYPE.*）
const TYPE = { micro: 8, tiny: 8.5, small: 9.4, note: 9.5, body2: 10, body: 10.5, sub: 11, label: 11.5, label2: 12, name: 12.5, num: 13, num2: 13.5, strong: 14, title: 17 };
const RADIUS = { sm: 4, md: 5, lg: 6, pill: 13 };
const SPACE = [2, 4, 6, 8, 10, 12, 14, 16];
// 动效参数（毫秒 / px / 透明度系数）
const MOTION = {
  pressMs: 120, pressAlpha: 0.7, pressFill: 0.08,
  panelInMs: 200, panelDy: 12,
  focusMs: 1200, pulseMs: 240, pulseAlpha: 0.9,
  shakeMs: 240, shakeAmp: 3,
  toastSlideMs: 240, toastDy: 26
};
function clamp01(t) { t = +t; if (!(t > 0)) return 0; return t > 1 ? 1 : t; }
// D16 船员矢量头像专用 token（独立于 COLORS，34 键保持不变）：低饱和写实肤色 / 自然发色
const AVATAR = {
  skins: ['#c9a487', '#b58b6e', '#96705a', '#d3b295', '#a17a5e'],
  hairs: ['#1d2229', '#2b2520', '#3a322b', '#4d463f', '#666d75', '#8b9096']
};
const EASE = {
  linear: function (t) { return clamp01(t); },
  outQuad: function (t) { t = clamp01(t); return 1 - (1 - t) * (1 - t); },
  outCubic: function (t) { t = clamp01(t); var u = 1 - t; return 1 - u * u * u; },
  inOutQuad: function (t) { t = clamp01(t); return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
};
module.exports = { NAME: NAME, VERSION: VERSION, COLORS: COLORS, OVERLAY_COLORS: OVERLAY_COLORS, AVATAR: AVATAR, FONT: FONT, font: font, TYPE: TYPE, RADIUS: RADIUS, SPACE: SPACE, MOTION: MOTION, EASE: EASE, clamp01: clamp01 };

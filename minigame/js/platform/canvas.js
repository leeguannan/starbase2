'use strict';
// 画布管理：
//  - 小游戏首次调用 wx.createCanvas() 返回上屏主画布，必须在任何离屏画布之前创建；
//  - 离屏画布直接返回 wx 原生 canvas（可被 WebGL texImage2D 上传）；
//  - 主画布交给 Pixi 前包一层极薄 facade：补齐 style（autoDensity 写宽高用）与
//    addEventListener/removeEventListener（WebGL 上下文丢失监听、EventSystem 初始化用）。
//    wx 原生 canvas 没有 style / addEventListener，不能让 Pixi 直接触碰。

let mainRaw = null;

function ensureMainCanvas() {
  if (!mainRaw) mainRaw = wx.createCanvas();
  return mainRaw;
}

function getMainCanvasRaw() {
  return mainRaw;
}

function createOffscreenCanvas(width, height) {
  const c = wx.createCanvas();
  if (width != null) c.width = width;
  if (height != null) c.height = height;
  return c;
}

function createMainCanvasFacade(raw) {
  const style = {};
  const listeners = Object.create(null);
  return {
    get width() { return raw.width; },
    set width(v) { raw.width = v; },
    get height() { return raw.height; },
    set height(v) { raw.height = v; },
    get style() { return style; },
    addEventListener: function (type, fn) {
      (listeners[type] || (listeners[type] = [])).push(fn);
    },
    removeEventListener: function (type, fn) {
      const list = listeners[type];
      if (!list) return;
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
    dispatchEvent: function () { return true; },
    getContext: function (type, attrs) { return raw.getContext(type, attrs); },
    getBoundingClientRect: function () {
      return { x: 0, y: 0, left: 0, top: 0, right: raw.width, bottom: raw.height, width: raw.width, height: raw.height };
    }
  };
}

module.exports = {
  ensureMainCanvas: ensureMainCanvas,
  getMainCanvasRaw: getMainCanvasRaw,
  createOffscreenCanvas: createOffscreenCanvas,
  createMainCanvasFacade: createMainCanvasFacade
};

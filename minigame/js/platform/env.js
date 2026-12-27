'use strict';
// 小游戏运行环境最小垫片：
//  1) window/self 指向全局对象（GameGlobal）；navigator 极简实现；
//  2) 极简 document 桩 + 全局 addEventListener 空实现——仅满足 Pixi 初始化所需：
//     - EventSystem 初始化注册 DOM 监听（空监听，本项目不使用 Pixi 事件系统）；
//     - DOMPipe 构造时调用 document.createElement('div')（本项目不使用 DOMContainer，给惰性元素桩）；
//     - CanvasSource 依赖 HTMLCanvasElement 做 instanceof 判定（按鸭子类型提供 hasInstance 垫片）。
//     触摸统一走 wx.onTouch* + 自建命中测试；
//  3) performance 兜底（Pixi 8 的 Ticker/Scheduler 直接调用全局 performance.now()）。
// 不提供任何真实 DOM 元素、选择器、innerHTML 布局等业务 DOM 能力。

const canvasMod = require('./canvas.js');
const clockMod = require('./clock.js');

function makeStubElement() {
  return {
    style: {},
    children: [],
    nodeName: 'DIV',
    className: '',
    textContent: '',
    innerHTML: '',
    parentNode: null,
    appendChild: function () { return arguments[0]; },
    removeChild: function () { return arguments[0]; },
    append: function () {},
    remove: function () {},
    contains: function () { return false; },
    setAttribute: function () {},
    getAttribute: function () { return null; },
    addEventListener: function () {},
    removeEventListener: function () {},
    querySelector: function () { return null; },
    querySelectorAll: function () { return []; },
    getBoundingClientRect: function () {
      return { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    }
  };
}

function globalObject() {
  if (typeof GameGlobal !== 'undefined') return GameGlobal;
  if (typeof globalThis !== 'undefined') return globalThis;
  return this;
}

function makeStubDocument() {
  return {
    addEventListener: function () {},
    removeEventListener: function () {},
    dispatchEvent: function () { return false; },
    createElement: function (tag) {
      if (String(tag).toLowerCase() === 'canvas') return canvasMod.createOffscreenCanvas();
      return makeStubElement();
    },
    createElementNS: function () { return makeStubElement(); },
    body: makeStubElement(),
    fonts: undefined,
    baseURI: ''
  };
}

// 微信开发者工具模拟器会在游戏上下文里暴露宿主页面的真实 `document`（真机没有这个对象）。
// Pixi 8.22 的根渲染目标判定 Px() 会先靠 HTMLCanvasElement 鸭子类型垫片把 wx 画布识别为画布源，
// 再调用 `document.body.contains(t)`（t 是主画布 facade 或 wx 画布对象，并不是宿主 DOM 的 Node）：
//   - 真机 / harness：document 是上面的极简桩，contains 恒返回 false；
//   - 开发者工具：document.body.contains 是宿主原生 DOM 方法，传入非 Node 会抛
//     "TypeError: parameter 1 is not of type 'Node'"，于是首帧起每次 render 都失败。
// 这里只把宿主 DOM 上 Pixi 会用到的 body 方法包一层：非 Node 参数按桩语义处理，真实 Node 行为不变。
// （Pixi 其余 document.* 调用：createElement('div') 用于 DOMPipe 构造、appendChild 仅在无障碍/DOM 容器/
//  下载/HTMLText 测量时使用，均只传真实节点或本项目不启用；实测覆盖见 harness 的 hostdom pass。）
function hardenHostDocument(doc) {
  const patched = [];
  try {
    const body = doc && doc.body;
    if (!body) return { detected: true, hardened: false, patched: patched };
    const wrap = function (name, fallback) {
      const orig = body[name];
      if (typeof orig !== 'function' || body['__starharborSafe_' + name]) return;
      try {
        body[name] = function () {
          try { return orig.apply(this, arguments); } catch (e) { return fallback(arguments[0]); }
        };
        body['__starharborSafe_' + name] = true;
        patched.push(name);
      } catch (e) { /* 宿主 DOM 不允许覆盖时保持原样 */ }
    };
    wrap('contains', function () { return false; });
    wrap('appendChild', function (node) { return node; });
    wrap('removeChild', function (node) { return node; });
  } catch (e) { /* ignore */ }
  return { detected: true, hardened: patched.length > 0, patched: patched };
}

function install() {
  const G = globalObject();
  if (!G.window) G.window = G;
  if (!G.self) G.self = G;
  if (typeof G.navigator === 'undefined') {
    G.navigator = {
      userAgent: 'miniGame/wechat',
      platform: 'wechat-minigame',
      maxTouchPoints: 5,
      hardwareConcurrency: 4,
      msPointerEnabled: false
    };
  }
  if (typeof G.addEventListener !== 'function') G.addEventListener = function () {};
  if (typeof G.removeEventListener !== 'function') G.removeEventListener = function () {};
  if (typeof G.document === 'undefined') {
    G.document = makeStubDocument();
    G.__starharborEnv = { hostDocument: false };
  } else {
    G.__starharborEnv = { hostDocument: true, harden: hardenHostDocument(G.document) };
  }
  // 全局 performance 统一为「毫秒」口径：Pixi 8 的 Ticker/Scheduler、原版 bundle（OC.clock 与 27 处
  // performance.now() 计时）都直接读它。真机缺全局 performance 时不能用 wx.getPerformance().now() 原值
  // （真机为微秒，会放大 1000 倍：OC.clock 走快、Pixi ticker delta 失真），改用 clock.js 已标定到毫秒的时钟；
  // 若宿主已有全局 performance 但单位不是毫秒，原地包一层换算到毫秒。
  const envInfo0 = G.__starharborEnv || (G.__starharborEnv = {});
  const envPerf = envInfo0.perf = { shim: false, scale: 1, wrapped: false };
  const perfHost = G.performance;
  if (!perfHost || typeof perfHost.now !== 'function') {
    G.performance = {
      __starharborPolyfill: true,
      now: function () { return clockMod.now(); }
    };
    envPerf.shim = true;
  } else if (!perfHost.__starharborPolyfill) {
    try {
      const sc = clockMod.calibrate(function () { return perfHost.now(); });
      if (sc === sc) {
        envPerf.scale = sc;
        if (sc !== 1) {
          const origNow = perfHost.now;
          let inPlace = false;
          try {
            perfHost.now = function () { return (+origNow.call(perfHost)) * sc; };
            inPlace = perfHost.now !== origNow;
          } catch (e) { inPlace = false; }
          if (inPlace) {
            perfHost.__starharborNormalized = true;
            envPerf.wrapped = true;
          } else {
            // 宿主对象只读/冻结，无法原地改写：改挂到 G.performance（真机模块按全局名查找，能拿到新对象）
            try {
              G.performance = { __starharborWrapped: true, now: function () { return (+origNow.call(perfHost)) * sc; } };
              envPerf.replaced = true;
            } catch (e2) {
              envPerf.scale = 1;
            }
          }
        }
      }
    } catch (e) { /* 标定失败：保留宿主原样（clock.js 也不会采用无法标定的读数） */ }
  }
  // Pixi 8.22 通过 `HTMLCanvasElement && t instanceof HTMLCanvasElement` 识别画布纹理源，
  // 通过 `HTMLImageElement && t instanceof HTMLImageElement` 识别 wx.createImage() 对象。
  // 小游戏没有这些 DOM 构造器，按「鸭子类型」提供 instanceof 垫片（不提供任何 DOM 元素能力）。
  if (typeof G.HTMLCanvasElement === 'undefined') G.HTMLCanvasElement = makeInstanceShim('canvas');
  if (typeof G.HTMLImageElement === 'undefined') G.HTMLImageElement = makeInstanceShim('image');
  if (typeof G.HTMLVideoElement === 'undefined') G.HTMLVideoElement = makeInstanceShim('video');
  // 真机运行时（如 iOS）可能没有 Intl：Pixi 8.22 在模块初始化时用 `Intl == null ? void 0 : Intl.Segmenter`
  // 探测分词器；Intl 作为未声明标识符会直接抛 ReferenceError（Chrome 与开发者工具自带 Intl，本地沙箱不会暴露）。
  // 缺失时补一个最小占位对象；没有 Segmenter 时 Pixi 自动回退到 [...str] 按码点切分。
  const envInfo = G.__starharborEnv || (G.__starharborEnv = {});
  envInfo.intlShim = false;
  if (typeof G.Intl === 'undefined') {
    try {
      G.Intl = { Segmenter: undefined };
      envInfo.intlShim = true;
    } catch (e) {
      envInfo.intlError = String((e && e.message) || e);
    }
  }
  envInfo.intl = typeof G.Intl;
  return G;
}

function makeInstanceShim(kind) {
  function Shim() {}
  try {
    Object.defineProperty(Shim, Symbol.hasInstance, {
      value: function (obj) {
        if (!obj || typeof obj !== 'object') return false;
        if (kind === 'canvas') {
          return typeof obj.getContext === 'function' && typeof obj.width === 'number' && typeof obj.height === 'number';
        }
        if (kind === 'image') {
          return ('src' in obj) && typeof obj.width === 'number';
        }
        if (kind === 'video') {
          return ('src' in obj) && ('videoWidth' in obj);
        }
        return false;
      }
    });
  } catch (e) { /* ignore */ }
  return Shim;
}

function getWindowInfo() {
  let w = null;
  try {
    if (typeof wx !== 'undefined' && typeof wx.getWindowInfo === 'function') w = wx.getWindowInfo();
  } catch (e) { w = null; }
  if (!w || !w.windowWidth) {
    try { w = (typeof wx !== 'undefined' && wx.getSystemInfoSync) ? wx.getSystemInfoSync() : null; } catch (e) { w = null; }
  }
  w = w || {};
  const width = w.windowWidth || 375;
  const height = w.windowHeight || 667;
  const pixelRatio = w.pixelRatio || 2;
  const sa = w.safeArea || null;
  const safeArea = sa && typeof sa.top === 'number'
    ? { top: sa.top, left: sa.left || 0, right: sa.right || width, bottom: sa.bottom || height, width: sa.width || width, height: sa.height || height }
    : { top: 0, left: 0, right: width, bottom: height, width: width, height: height };
  // 右上角胶囊按钮（菜单按钮）矩形：真机/开发者工具固定悬浮在右上角，HUD 必须避让（否则现金/文字被遮挡）。
  // 真机微信基础库支持 wx.getMenuButtonBoundingClientRect()（2.1.0+）；缺失或返回值异常时返回 null（HUD 回退为只用安全区顶部）。
  let menuButton = null;
  try {
    if (typeof wx !== 'undefined' && typeof wx.getMenuButtonBoundingClientRect === 'function') {
      const mb = wx.getMenuButtonBoundingClientRect();
      if (mb && typeof mb.top === 'number' && typeof mb.bottom === 'number' && typeof mb.left === 'number' && typeof mb.right === 'number' &&
          mb.bottom > mb.top && mb.right > mb.left && mb.top >= 0 && mb.bottom <= height * 0.5 &&
          mb.left >= 0 && mb.right <= width + 1) {
        menuButton = {
          top: mb.top, bottom: mb.bottom, left: mb.left, right: mb.right,
          width: mb.right - mb.left, height: mb.bottom - mb.top
        };
      }
    }
  } catch (e) { menuButton = null; }
  return {
    width: width,
    height: height,
    pixelRatio: pixelRatio,
    statusBarHeight: w.statusBarHeight || 0,
    safeArea: safeArea,
    menuButton: menuButton,
    platform: w.platform || ''
  };
}

function capabilities() {
  const has = (name) => {
    try { return typeof wx !== 'undefined' && typeof wx[name] === 'function'; } catch (e) { return false; }
  };
  const base = {};
  try {
    if (typeof wx !== 'undefined' && typeof wx.getAppBaseInfo === 'function') base.app = wx.getAppBaseInfo() || {};
    if (typeof wx !== 'undefined' && typeof wx.getDeviceInfo === 'function') base.device = wx.getDeviceInfo() || {};
  } catch (e) { /* ignore */ }
  const lib = (base.app && (base.app.SDKVersion || base.app.version)) || '';
  return {
    getWindowInfo: has('getWindowInfo'),
    webAudio: has('createWebAudioContext'),
    innerAudio: has('createInnerAudioContext'),
    loadSubpackage: has('loadSubpackage'),
    loadFont: has('loadFont'),
    createImage: has('createImage'),
    rewardedVideo: has('createRewardedVideoAd'),
    interstitial: has('createInterstitialAd'),
    cloud: has('cloud'),
    storageSync: has('getStorageSync') && has('setStorageSync'),
    sdkVersion: lib,
    platform: (base.device && base.device.platform) || '',
    model: (base.device && base.device.model) || ''
  };
}

module.exports = {
  globalObject: globalObject,
  install: install,
  getWindowInfo: getWindowInfo,
  capabilities: capabilities
};

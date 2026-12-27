'use strict';
// 原版逻辑/场景宿主桥 OH（M1-2）：
// 把原版 25 个脚本对浏览器宿主的依赖收敛为单一对象（调色板、视口、占位元素、主画布、离屏画布、生命周期）。
//  - css：原版样式表 :root 的 19 个颜色变量（原版 Mg() 原用 getComputedStyle 读取）；
//  - viewport / qb / el / byId / qsa / head：轻量占位对象，仅承接原版覆盖层（标注/飘字/角标）的属性写入；
//    overlay=null 时原版飘字/瓶颈引线/标注不渲染，覆盖层由 M2 在 Canvas/Pixi 上重建；
//  - mainCanvas：宿主主画布 facade（platform/canvas.js），createCanvas：离屏画布；
//  - onResize / resize / setHidden / onVisibility：视口与前后台生命周期同步；
//  - storage：localStorage 风格适配器（getItem/setItem/removeItem），由入口传入 platform/storage.js 的封装
//    （wx 同步存储 + 单 key 1MB 保护）；未传时为 null（原版读写均在 try/catch 内）。

const overlayMod = require('./overlay.js');

const CSS_VARS = {
  '--req': '#5b9dff', '--tok': '#ffb23e', '--out': '#46e08a', '--rej': '#ff4f4f', '--pow': '#ffe066',
  '--cool': '#4fd8ff', '--hot': '#ff7a2e', '--mem': '#a98bff', '--permit': '#e6edf7', '--ink': '#e9edf2',
  '--ink-2': '#a5aeb8', '--ink-3': '#6b747e', '--ink-4': '#424950', '--teal': '#63d3dc', '--line': '#1b2026',
  '--line-2': '#2b323a', '--line-3': '#4a535d', '--panel': '#0a0c0f', '--new': '#ff3d5e'
};

const QB_KEYS = ['callouts', 'fxl', 'hud', 'hudR', 'cashLink', 'cards', 'tabs', 'goalBtn', 'goalProg', 'popup'];

function makeStyle() {
  return {
    setProperty: function () {},
    getPropertyValue: function () { return ''; },
    removeProperty: function () { return ''; }
  };
}

function makePlaceholderEl(tag) {
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    style: makeStyle(),
    dataset: {},
    children: [],
    lastChild: { textContent: '' },
    className: '',
    id: '',
    textContent: '',
    hidden: false,
    type: '',
    offsetParent: null,
    offsetLeft: 0,
    offsetWidth: 0,
    isConnected: false,
    appendChild: function (c) { el.children.push(c); return c; },
    append: function () {},
    prepend: function () {},
    setAttribute: function () {},
    getAttribute: function () { return null; },
    removeAttribute: function () {},
    addEventListener: function () {},
    removeEventListener: function () {},
    remove: function () {},
    getBoundingClientRect: function () {
      return { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    },
    classList: { add: function () {}, remove: function () {}, toggle: function () {}, contains: function () { return false; } }
  };
  return el;
}

function createHost(opts) {
  opts = opts || {};
  let width = opts.width || 375;
  let height = opts.height || 667;
  // 场景视口内缩（对应原版 #sim 位于 #hud 与底部面板之间的可见区域）：
  // insetTop = 场景顶边在窗口内的 y 偏移；insetBottom = 窗口底部被底部面板/导航占用的高度。
  // 默认 0/0（整窗）——原版 Lg() 初始化 Pixi 时按整窗尺寸创建 renderer；UI 层挂载后再由
  // OH.setViewport() 把视口收窄到 HUD 与底部面板之间，zg() 据此重算相机/世界布局，世界容器按 viewport.oy 下移。
  let insetTop = 0;
  let insetBottom = 0;
  const dpr = opts.dpr || 1;
  const createCanvas = opts.createCanvas || function () { return null; };

  const style = makeStyle();
  const viewport = {
    clientWidth: width,
    clientHeight: height,
    oy: 0,
    top: 0,
    bottom: height,
    winW: width,
    winH: height,
    insets: { top: 0, bottom: 0 },
    style: style,
    prepend: function () {},
    appendChild: function (c) { return c; },
    addEventListener: function () {},
    removeEventListener: function () {},
    setPointerCapture: function () {},
    getBoundingClientRect: function () {
      return {
        x: 0, y: viewport.top, left: 0, top: viewport.top,
        right: viewport.clientWidth, bottom: viewport.top + viewport.clientHeight,
        width: viewport.clientWidth, height: viewport.clientHeight
      };
    }
  };

  // D10 场景覆盖层：默认启用虚拟节点宿主（#callouts / #fxl）；opts.overlay===false 时回落旧占位元素
  const useOverlay = opts.overlay !== false;
  const overlay = useOverlay ? overlayMod.createOverlay({ viewportOy: function () { return viewport.oy; } }) : null;

  const qb = {};
  for (let i = 0; i < QB_KEYS.length; i++) qb[QB_KEYS[i]] = makePlaceholderEl('div');
  if (useOverlay) {
    qb.callouts = overlay.roots.callouts;
    qb.fxl = overlay.roots.fxl;
  } else {
    // 原版 zg() 从标注容器的 CSS 变量 --ts 读标注缩放；占位元素以 _ts 字段承接
    qb.callouts.style.getPropertyValue = function (name) { return name === '--ts' ? (qb.callouts._ts || '1') : ''; };
    qb.fxl.style.getPropertyValue = function (name) { return name === '--ts' ? (qb.fxl._ts || '1') : ''; };
  }

  const resizeCbs = [];
  const visibilityCbs = [];

  // 把窗口尺寸与场景内缩同步到占位视口（原版 zg()/Lg()/mC() 读取的 clientWidth/clientHeight/oy）
  function syncViewport() {
    const ch = Math.max(1, height - insetTop - insetBottom);
    viewport.clientWidth = width;
    viewport.clientHeight = ch;
    viewport.oy = insetTop;
    viewport.top = insetTop;
    viewport.bottom = insetTop + ch;
    viewport.winW = width;
    viewport.winH = height;
    viewport.insets.top = insetTop;
    viewport.insets.bottom = insetBottom;
    OH.winW = width;
    OH.winH = height;
  }
  function fireResize() {
    for (let i = 0; i < resizeCbs.length; i++) {
      try { resizeCbs[i](); } catch (e) { /* 原版布局回调异常由入口错误通道记录 */ }
    }
  }

  const OH = {
    dpr: dpr,
    reducedMotion: false,
    storage: opts.storage || null,
    overlay: overlay,
    hidden: false,
    locationSearch: '',
    onLine: undefined,
    head: makePlaceholderEl('head'),
    css: { getPropertyValue: function (name) { return CSS_VARS[name] || ''; } },
    viewport: viewport,
    qb: qb,
    el: useOverlay ? overlay.el : makePlaceholderEl,
    byId: function (id) { return String(id) === 'sim' ? viewport : null; },
    qsa: useOverlay ? overlay.qsa : function () { return []; },
    // D10：HTML-lite 解析入口与场景命中路由（venue.js 会覆盖 ovHit 为 ui.sceneFocus）
    ovHtml: useOverlay ? overlay.html : null,
    ovHit: function () { return null; },
    onResize: function (cb) { if (typeof cb === 'function') resizeCbs.push(cb); },
    onVisibility: function (cb) { if (typeof cb === 'function') visibilityCbs.push(cb); },
    createCanvas: function (w, h) { return createCanvas(w, h); },
    mainCanvas: null,
    winW: width,
    winH: height,
    // 视口尺寸变化（wx.onWindowResize）时由入口调用：更新窗口尺寸/场景视口并通知原版布局重算
    resize: function (w, h) {
      if (!(w > 0) || !(h > 0)) return;
      width = w;
      height = h;
      syncViewport();
      fireResize();
    },
    // 由 UI 层根据底部面板布局调用（venue.js 的 onViewport）：
    //   top = 场景在窗口内的 y 偏移（HUD 底边）；vh = 场景可见高度（HUD 底边到面板顶边）。
    //   与当前内缩一致时不重复触发；返回是否发生变化。
    setViewport: function (top, vh) {
      const t = Math.max(0, Math.min(height - 1, +top || 0));
      let hh = +vh;
      if (!(hh > 0)) hh = height - t;
      hh = Math.max(1, Math.min(height - t, hh));
      const nb = Math.max(0, height - t - hh);
      if (Math.abs(t - insetTop) < 0.5 && Math.abs(nb - insetBottom) < 0.5) return false;
      insetTop = t;
      insetBottom = nb;
      syncViewport();
      fireResize();
      return true;
    },
    getViewport: function () {
      return {
        width: viewport.clientWidth, height: viewport.clientHeight, top: viewport.top, bottom: viewport.bottom,
        oy: viewport.oy, winW: width, winH: height, insets: { top: insetTop, bottom: insetBottom }
      };
    },
    // 前后台切换时由入口调用：同步 hidden 并通知原版可见性监听
    setHidden: function (hidden) {
      OH.hidden = !!hidden;
      for (let i = 0; i < visibilityCbs.length; i++) {
        try { visibilityCbs[i](); } catch (e) { /* ignore */ }
      }
    }
  };
  syncViewport();
  return OH;
}

module.exports = { createHost: createHost, CSS_VARS: CSS_VARS };

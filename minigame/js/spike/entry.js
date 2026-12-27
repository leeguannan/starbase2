'use strict';
// M0 spike 入口：安装环境垫片 -> 加载 Pixi 8.22 + 无 eval 补丁 + pixi-perf -> 替换 DOMAdapter ->
// 初始化渲染器 -> 构建合成验证场景 -> 自建触摸命中 -> 渲染循环 / 生命周期 / 分包 / 音频 / 存储探针。

const env = require('../platform/env.js');
const canvas = require('../platform/canvas.js');
const pixi = require('../platform/pixi.js');
const clock = require('../platform/clock.js');
const inputMod = require('../platform/input.js');
const audioMod = require('../platform/audio.js');
const storageMod = require('../platform/storage.js');
const atlasMod = require('./atlas.js');
const sceneMod = require('./scene.js');
const money = require('../core/money.js');

const SPIKE_VERSION = 'm0-spike-1';

function g() { return env.globalObject(); }

function detectGL(mainRaw) {
  const info = { version: 'unknown', requested: 'webgl', renderer: '', vendor: '' };
  try {
    let gl = null;
    try { gl = mainRaw.getContext('webgl2'); } catch (e) { gl = null; }
    if (gl) info.requested = 'webgl2';
    else {
      try { gl = mainRaw.getContext('webgl'); } catch (e) { gl = null; }
      if (gl) info.requested = 'webgl';
    }
    if (gl) {
      info.version = String(gl.getParameter(gl.VERSION) || '');
      info.vendor = String(gl.getParameter(gl.VENDOR) || '');
      info.renderer = String(gl.getParameter(gl.RENDERER) || '');
    }
  } catch (e) {
    info.version = 'error: ' + (e && e.message ? e.message : String(e));
  }
  return info;
}

function fatalScreen(mainRaw, text) {
  try {
    if (!mainRaw || typeof mainRaw.getContext !== 'function') return;
    const ctx = mainRaw.getContext('2d');
    if (!ctx) return;
    const w = mainRaw.width || 390;
    const h = mainRaw.height || 844;
    ctx.fillStyle = '#0d1730';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ff8a8a';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText('星港轨道计划 · M0 启动失败', 20, 80);
    ctx.fillStyle = '#e8f0ff';
    ctx.font = '13px sans-serif';
    const lines = String(text).split('\n');
    for (let i = 0; i < lines.length && i < 20; i++) ctx.fillText(lines[i].slice(0, 60), 20, 116 + i * 22);
  } catch (e) { /* ignore */ }
}

function start() {
  const G = g();
  const api = {
    version: SPIKE_VERSION,
    ready: false,
    errors: [],
    boot: { startedAt: Date.now(), firstFrameMs: null, pixiReadyMs: null, renderMs: null },
    info: null,
    pixi: { version: '' },
    renderer: null,
    caps: null,
    evalProbe: null,
    atlas: null,
    audio: null,
    storage: null,
    lifecycle: { hidden: 0, shown: 0, pausedFrames: 0, resumedFrames: 0 },
    state: {
      fires: 0,
      storedLaunches: 0,
      subLoaded: false,
      subError: '',
      subProgress: 0,
      sub: null,
      subClicks: 0,
      subPhase: 'idle',
      subEntry: false,
      subLog: [],
      lastHit: null,
      frames: 0,
      fps: 0,
      elapsed: 0
    },
    snapshot: null
  };
  api.sampleLaunch = function (t) { return scene ? scene.launchSample(t) : null; };
  api.pinLaunch = function (t) { if (scene && typeof scene.pinLaunch === 'function') scene.pinLaunch(t); };

  let scene = null;
  let appRef = null;
  let inputRef = null;
  let audioRef = null;
  let storageRef = null;
  let diagInfo = { gl: null };

  function recordError(where, err) {
    const msg = (err && (err.stack || err.message)) ? String(err.stack || err.message) : String(err);
    api.errors.push({ where: where, msg: msg.slice(0, 400), at: Date.now() });
    try { console.error('[spike] ' + where + ': ' + msg); } catch (e) { /* ignore */ }
  }

  api.snapshot = function () {
    const out = {
      version: api.version,
      ready: api.ready,
      errors: api.errors.slice(),
      boot: api.boot,
      info: api.info,
      pixi: api.pixi,
      renderer: api.renderer,
      caps: api.caps,
      evalProbe: api.evalProbe,
      atlas: api.atlas,
      audio: api.audio,
      storage: api.storage,
      lifecycle: api.lifecycle,
      state: api.state,
      moneySamples: {
        zero: money.formatMoney(0),
        small: money.formatMoney(0.75),
        ten: money.formatMoney(12),
        k120: money.formatMoney(1200),
        k123: money.formatMoney(12340),
        m123: money.formatMoney(1230000),
        neg: money.formatMoney(-1200)
      }
    };
    if (scene) {
      out.text = scene.textMetrics();
      out.scene = scene.stats();
    }
    if (inputRef) out.input = { counts: inputRef.counts, total: inputRef.total() };
    return out;
  };

  try {
    if (typeof wx.onError === 'function') {
      wx.onError(function (res) {
        api.errors.push({ where: 'wx.onError', msg: String((res && (res.message || res.errMsg)) || res).slice(0, 400), at: Date.now() });
      });
    }
    if (typeof wx.onUnhandledRejection === 'function') {
      wx.onUnhandledRejection(function (res) {
        api.errors.push({ where: 'unhandledRejection', msg: String((res && res.reason) || res).slice(0, 400), at: Date.now() });
      });
    }
  } catch (e) { recordError('wx.onError init', e); }

  G.__spike = api;
  if (typeof G.__SPIKE_HOOK__ === 'function') {
    try { G.__SPIKE_HOOK__(api); } catch (e) { recordError('hook', e); }
  }

  boot().catch(function (err) {
    recordError('boot', err);
    fatalScreen(canvas.getMainCanvasRaw(), '启动异常：\n' + (err && err.message ? err.message : String(err)));
    if (typeof G.__SPIKE_HOOK__ === 'function') { try { G.__SPIKE_HOOK__(api); } catch (e) { /* ignore */ } }
  });

  async function boot() {
    const tBoot = clock.now();
    // 1) 主画布必须最先创建（小游戏首次 wx.createCanvas() 为上屏画布；
    //    必须在 env.install()/Pixi 任何可能调用 wx.createCanvas 的代码之前）
    const mainRaw = canvas.ensureMainCanvas();
    // 2) 环境垫片（window/navigator/document 最小桩/performance 兜底/HTMLCanvasElement instanceof 垫片）
    env.install();
    const info = env.getWindowInfo();
    const safeTop = info.safeArea.top;
    const safeBottom = Math.max(0, info.height - info.safeArea.bottom);
    const resolution = Math.min(info.pixelRatio || 1, 2);
    api.info = {
      width: info.width,
      height: info.height,
      pixelRatio: info.pixelRatio,
      safeTop: safeTop,
      safeBottom: safeBottom,
      statusBarHeight: info.statusBarHeight,
      platform: info.platform,
      resolution: resolution
    };
    api.caps = env.capabilities();
    const facade = canvas.createMainCanvasFacade(mainRaw);

    // 3) 加载 Pixi 8.22 + unsafe-eval 补丁 + pixi-perf，并替换 DOMAdapter
    const PIXI = pixi.load();
    api.pixi.version = String(PIXI.VERSION || '');
    api.renderer = { domAdapter: pixi.installAdapter(PIXI) };
    api.evalProbe = pixi.installEvalProbe(PIXI);

    // 4) 初始化渲染器
    const tInit0 = clock.now();
    const app = new PIXI.Application();
    await app.init({
      canvas: facade,
      width: info.width,
      height: info.height,
      resolution: resolution,
      autoDensity: true,
      antialias: true,
      background: 0x060a16,
      backgroundAlpha: 1,
      autoStart: false,
      preference: 'webgl',
      powerPreference: 'high-performance'
    });
    appRef = app;
    api.boot.pixiReadyMs = Math.round(clock.now() - tInit0);

    const gl = detectGL(mainRaw);
    diagInfo.gl = gl;
    api.renderer = Object.assign({}, api.renderer, {
      rendererType: (app.renderer && app.renderer.name) || 'webgl',
      width: app.renderer.width,
      height: app.renderer.height,
      resolution: app.renderer.resolution,
      canvasWidth: mainRaw.width,
      canvasHeight: mainRaw.height,
      webGLVersion: gl.version,
      glVendor: gl.vendor,
      glRenderer: gl.renderer,
      contextRequested: gl.requested
    });

    // 5) 图集（2D 离屏 canvas -> Texture -> 子纹理）
    const atlas = atlasMod.build(PIXI, canvas.createOffscreenCanvas);
    api.atlas = {
      names: atlas.names.slice(),
      canvasSize: atlas.canvasSize,
      subTextures: atlas.names.length,
      baseWidth: atlas.base.width,
      baseHeight: atlas.base.height
    };

    // 6) 场景
    const tScene0 = clock.now();
    scene = sceneMod.create(PIXI, {
      width: info.width,
      height: info.height,
      safeTop: safeTop,
      safeBottom: safeBottom,
      resolution: resolution,
      atlas: atlas,
      createCanvas: canvas.createOffscreenCanvas
    });
    app.stage.addChild(scene.root);
    api.boot.sceneMs = Math.round(clock.now() - tScene0);

    // 7) 音频 / 存储 / 输入
    audioRef = audioMod.createAudio();
    api.audio = { available: audioRef.available, initError: audioRef.initError, state: audioRef.state(), beeps: 0, failed: 0 };
    storageRef = storageMod.createStorage('starharbor.m0.');
    const stored = storageRef.get('launches', 0);
    api.state.storedLaunches = typeof stored === 'number' ? stored : 0;

    inputRef = inputMod.createInput();
    let pressedId = null;

    function subLogAdd(entry) {
      const log = api.state.subLog;
      log.push(entry);
      if (log.length > 16) log.shift();
    }

    function doSubLoad() {
      api.state.subClicks++;
      subLogAdd('click#' + api.state.subClicks);
      if (api.state.subPhase === 'loading') {
        // 重复点击：刷新进度提示（不重复发起请求）
        scene.setSub('分包：加载中… ' + Math.round(api.state.subProgress || 0) + '%', 'loading');
        return;
      }
      if (api.state.subLoaded) {
        // 已加载：重新点亮状态条，保证每次点击都有可见反馈
        const sub = api.state.sub || {};
        scene.setSub('分包：已加载 · ' + (sub.title || 'expedition') + ' Lv.' + (sub.level || 1), 'loaded');
        return;
      }
      if (typeof wx.loadSubpackage !== 'function') {
        api.state.subPhase = 'failed';
        api.state.subError = 'wx.loadSubpackage 不可用';
        subLogAdd('unsupported');
        scene.setSub('分包：当前环境不支持分包加载', 'failed');
        return;
      }
      api.state.subPhase = 'loading';
      api.state.subProgress = 0;
      api.state.subError = '';
      api.state.subEntry = false;
      api.state.subLog = ['click#' + api.state.subClicks, 'start'];
      scene.setSub('分包：加载中… 0%', 'loading');
      try { console.log('[spike] loadSubpackage start: expedition'); } catch (e) { /* ignore */ }

      let finished = false;
      let timer = 0;
      function finish(tag) {
        if (finished) return false;
        finished = true;
        if (timer) { clearTimeout(timer); timer = 0; }
        if (tag) subLogAdd(tag);
        return true;
      }
      // 兜底：5 秒内没有任何回调 -> 超时失败（把「无反馈」变成可见的失败状态）
      timer = setTimeout(function () {
        if (!finish('timeout')) return;
        api.state.subPhase = 'failed';
        api.state.subError = 'timeout 5000ms（wx.loadSubpackage 未收到任何回调）';
        scene.setSub('分包：加载超时（5 秒无回调）', 'failed');
        try { console.error('[spike] loadSubpackage timeout after 5000ms'); } catch (e) { /* ignore */ }
      }, 5000);

      try {
        const task = wx.loadSubpackage({
          name: 'expedition',
          success: function () {
            api.state.subProgress = 100;
            if (!finish('success')) return;
            const sub = G.__spikeSub || null;
            api.state.subEntry = !!sub;
            api.state.subLoaded = true;
            const info = sub || {};
            api.state.sub = { name: info.name || 'expedition', title: info.title || '', level: info.level || 0, items: info.items || [] };
            if (sub) {
              api.state.subPhase = 'loaded';
              api.state.subError = '';
              scene.setSub('分包：已加载 · ' + (sub.title || 'expedition') + ' Lv.' + (sub.level || 1), 'loaded');
            } else {
              // 下载回调成功但分包入口未执行：同样显式报错，避免「点了没反应」
              api.state.subPhase = 'failed';
              api.state.subError = 'success 回调已触发，但分包入口 game.js 未执行（G.__spikeSub 缺失）';
              scene.setSub('分包：已下载但入口未执行', 'failed');
            }
            try { console.log('[spike] loadSubpackage success', JSON.stringify(info)); } catch (e) { /* ignore */ }
          },
          fail: function (err) {
            finish('fail');
            const raw = (err && (err.errMsg || err.message)) ? String(err.errMsg || err.message) : String(err || 'unknown');
            api.state.subPhase = 'failed';
            api.state.subError = raw.slice(0, 200);
            // 提示条只给短文案（避免截断省略号）；完整错误保留在 state.subError 与控制台
            scene.setSub('分包：加载失败', 'failed');
            try { console.error('[spike] loadSubpackage fail: ' + raw); } catch (e) { /* ignore */ }
          },
          complete: function () {
            subLogAdd('complete');
          }
        });
        if (task && typeof task.onProgressUpdate === 'function') {
          task.onProgressUpdate(function (r) {
            const p = r && typeof r.progress === 'number' ? Math.max(0, Math.min(100, Math.round(r.progress))) : 0;
            api.state.subProgress = p;
            subLogAdd('progress:' + p);
            if (api.state.subPhase === 'loading' && !finished) scene.setSub('分包：加载中… ' + p + '%', 'loading');
          });
        }
      } catch (e) {
        finish('throw');
        api.state.subPhase = 'failed';
        api.state.subError = String((e && (e.stack || e.message)) || e).slice(0, 200);
        recordError('loadSubpackage', e);
        scene.setSub('分包：加载异常', 'failed');
      }
    }

    function onButton(id) {
      if (id === 'fire') {
        const started = scene.fire();
        const ok = audioRef.beep(520, 130, 'triangle');
        api.state.fires = scene.stats().fires;
        api.state.storedLaunches = api.state.fires;
        if (started) storageRef.set('launches', api.state.fires);
        api.audio.beeps = audioRef.counts.beeps;
        api.audio.failed = audioRef.counts.failed;
        api.audio.beepOk = ok;
      } else if (id === 'beep') {
        const ok = audioRef.beep(880, 90, 'sine');
        api.audio.beeps = audioRef.counts.beeps;
        api.audio.failed = audioRef.counts.failed;
        api.audio.beepOk = ok;
      } else if (id === 'sub') {
        doSubLoad();
      }
    }

    inputRef.on('down', function (ev) {
      const id = scene.hit(ev.x, ev.y);
      api.state.lastHit = { x: Math.round(ev.x), y: Math.round(ev.y), id: id || null };
      if (id) { pressedId = id; scene.press(id, true); }
    });
    inputRef.on('move', function (ev) {
      if (pressedId && scene.hit(ev.x, ev.y) !== pressedId) {
        scene.press(pressedId, false);
        pressedId = null;
      }
    });
    inputRef.on('up', function (ev) {
      const was = pressedId;
      const id = scene.hit(ev.x, ev.y);
      if (was) scene.press(was, false);
      pressedId = null;
      if (id && id === was) onButton(id);
    });
    inputRef.on('cancel', function () {
      if (pressedId) scene.press(pressedId, false);
      pressedId = null;
    });

    // 8) 渲染循环（自驱 rAF；切后台暂停、回前台恢复）
    let last = clock.now();
    let elapsed = 0;
    let frames = 0;
    let fpsFrames = 0;
    let fpsAcc = 0;
    let rafId = 0;
    let paused = false;
    let rendering = false;

    function frame() {
      rafId = 0;
      if (paused) return;
      rafId = requestAnimationFrame(frame);
      const tNow = clock.now();
      let dt = (tNow - last) / 1000;
      last = tNow;
      if (!(dt > 0)) dt = 0;
      if (dt > 0.1) dt = 0.1;
      elapsed += dt;
      frames++;
      fpsFrames++;
      fpsAcc += dt;
      if (fpsAcc >= 0.5) {
        const fps = Math.round(fpsFrames / fpsAcc);
        api.state.fps = fps;
        fpsFrames = 0;
        fpsAcc = 0;
        const glVer = diagInfo.gl && diagInfo.gl.version ? (String(diagInfo.gl.version).indexOf('WebGL 2') === 0 ? 'WebGL2' : 'WebGL1') : 'WebGL?';
        scene.setDiag(glVer + ' · ' + info.width + '×' + info.height + ' @' + resolution + 'x · ' + fps + ' FPS');
      }
      try {
        scene.update(dt, elapsed);
        rendering = true;
        app.render();
      } catch (e) {
        rendering = false;
        recordError('render', e);
      }
      stateSync();
      if (frames === 1) {
        api.boot.firstFrameMs = Math.round(clock.now() - tBoot);
        api.boot.renderMs = Math.round(clock.now() - tScene0);
        api.ready = true;
      }
    }

    function stateSync() {
      api.state.frames = frames;
      api.state.elapsed = Math.round(elapsed * 1000) / 1000;
      api.audio.beeps = audioRef.counts.beeps;
      api.audio.failed = audioRef.counts.failed;
      api.storage = { stats: storageRef.stats, probe: storageRef.get('launches', 0) };
    }

    try {
      wx.onHide(function () {
        api.lifecycle.hidden++;
        paused = true;
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      });
      wx.onShow(function () {
        api.lifecycle.shown++;
        if (paused) {
          paused = false;
          last = clock.now();
          api.lifecycle.resumedFrames = frames;
          rafId = requestAnimationFrame(frame);
        }
      });
    } catch (e) { recordError('lifecycle', e); }

    // 首帧
    last = clock.now();
    rafId = requestAnimationFrame(frame);
  }
}

module.exports = { start: start, SPIKE_VERSION: SPIKE_VERSION };

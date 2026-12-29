'use strict';
const env = require('../platform/env.js');
const canvas = require('../platform/canvas.js');
const pixi = require('../platform/pixi.js');
const clock = require('../platform/clock.js');
const origHost = require('../platform/orig-host.js');
const storageMod = require('../platform/storage.js');
const uiLayer = require('./ui-layer.js');
const adsMod = require('../platform/ads.js');
const reliabilityMod = require('../gameplay/launch-reliability.js');
const cardsMod = require('../gameplay/cards.js');
const shopMod = require('../gameplay/shop.js');
const navUnlock = require('../gameplay/nav-unlock.js');
const researchMod = require('../gameplay/research.js');
const altitudeMod = require('../gameplay/altitude.js');
const audioMod = require('../platform/audio.js');
const hapticsMod = require('../platform/haptics.js');
const settingsMod = require('../gameplay/settings.js');
const featureFlags = require('../../config/feature-flags.js');
const VENUE_VERSION = 'd11-venue-1';
const TAP_SLOP = 14; // 点击判定：按下到抬起位移不超过 14px 且不超过 800ms（clock.now() 已统一为毫秒口径）
const TAP_MAX_MS = 800;
function detectGL(rawMain) {
  const info = { version: 'unknown', renderer: '', vendor: '', requested: 'webgl' };
  try {
    let gl = null;
    try { gl = rawMain.getContext('webgl2'); info.requested = 'webgl2'; } catch (e) { gl = null; }
    if (!gl) { try { gl = rawMain.getContext('webgl'); info.requested = 'webgl'; } catch (e) { gl = null; } }
    if (gl) {
      info.version = String(gl.getParameter(gl.VERSION) || '');
      info.vendor = String(gl.getParameter(gl.VENDOR) || '');
      info.renderer = String(gl.getParameter(gl.RENDERER) || '');
      info.drawingBufferWidth = gl.drawingBufferWidth;
      info.drawingBufferHeight = gl.drawingBufferHeight;
    }
  } catch (e) {
    info.version = 'error: ' + (e && e.message ? e.message : String(e));
  }
  return info;
}
function countChildren(c) {
  if (!c) return 0;
  if (c.particleChildren) return c.particleChildren.length;
  if (c.children) return c.children.length;
  return 0;
}
function fatalScreen(mainRaw, text) {
  try {
    if (!mainRaw || typeof mainRaw.getContext !== 'function') return;
    const ctx = mainRaw.getContext('2d');
    if (!ctx) return;
    const w = mainRaw.width || 390;
    const h = mainRaw.height || 844;
    ctx.fillStyle = '#040916';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#e9edf2';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText('星港轨道计划 · 场景启动异常', 20, 80);
    const lines = String(text).split('\n');
    for (let i = 0; i < lines.length && i < 16; i++) ctx.fillText(lines[i].slice(0, 60), 20, 116 + i * 22);
  } catch (e) { /* ignore */ }
}
function createOrigStorage() {
  const raw = storageMod.createStorage('');
  const adapter = {
    getItem: function (key) {
      const v = raw.get(String(key), null);
      if (v === null || v === undefined) return null;
      return typeof v === 'string' ? v : String(v);
    },
    setItem: function (key, value) { raw.set(String(key), String(value)); },
    removeItem: function (key) { raw.remove(String(key)); }
  };
  return { adapter: adapter, stats: raw.stats };
}
function start() {
  const G = env.globalObject();
  const diag = {
    version: VENUE_VERSION,
    mode: 'orig-venue',
    stage: 'init',
    ready: false,
    running: false,
    paused: false,
    errors: [],
    logs: [],
    info: null,
    gl: null,
    adapter: null,
    evalProbe: null,
    wxStats: { canvasCount: 0 },
    boot: { firstFrameMs: null },
    save: {
      enabled: false, restored: false, fresh: false, metaOnly: false, rejected: false, offline: null, offlineSec: 0,
      saveKey: null, resolvedKey: null, savedAt: null, lastSaveAt: null, chars: 0, writes: 0, fails: 0,
      offlineRuns: 0, catchUps: 0, hiddenGapSec: 0, lastWhere: null, lastError: null
    },
    perf: { frames: 0, elapsed: 0, fps: 0, renders: 0, msUpd: 0, msRen: 0 },
    overlayOps: 0,
    lastOverlayHit: null,
    overlayEvents: [],
    hCCalls: 0,
    feedback: { calls: 0, last: null, lastAt: null },
    feedbackEvents: [],
    jobFx: 0,
    navLocks: null,            // D15 底栏解锁快照（shop/lab/map/orders/crew）
    navUnlockEvents: [],       // D15 解锁边沿事件（诊断/测试）
    testFlags: null,           // D15 仅测试注入：覆盖 config/feature-flags.js（生产保持 null）
    ui: { attached: false }
  };
  G.__starharbor = diag;
  // D16：功能开关（diag.testFlags 仅测试注入，缺省键回落 config/feature-flags.js）
  function flagsOn(k) {
    const t = diag.testFlags;
    if (t && Object.prototype.hasOwnProperty.call(t, k) && t[k] !== undefined) return t[k];
    return featureFlags[k];
  }
  function adsOn() { return flagsOn('enableAds') !== false; }
  let api = null;
  let OH = null;
  let storage = null;
  let ui = null;
  let adsSvc = null;
  let reliability = null;
  let relDirty = false;
  let cards = null;
  let cardsDirty = false;
  let shop = null;
  let shopDirty = false;
  let research = null;
  let researchDirty = false;
  const researchRawMods = {}; // 研究原始修正值（与船员乘数合并后写入 meta.mods）
  let altitude = null;      // D9 星图里程碑服务（gameplay/altitude.js；OCG.alt 接缝）
  let altitudeDirty = false;
  let settingsSvc = null, audio = null, haptics = null, settingsDirty = false;
  let lastRocketLabJson = null; // D8：flags.lab → OH.storage 'starharbor.save.scr.lab' 的最近一次同步内容（变化才写 + rocketTech.invalidate）
  let sceneView = null; // UI 层同步的场景可见区域（HUD 底边 → 底部面板顶边；已应用到 OH.viewport）
  let uiErrors = 0;
  let frames = 0;
  let elapsed = 0;
  let fpsFrames = 0;
  let fpsAcc = 0;
  let loopErrors = 0;
  let hiddenAt = 0;
  const LOOP_ERROR_LIMIT = 8;
  function nowMs() { return clock.now(); }
  function origNow() {
    try {
      if (G.OC && G.OC.clock && typeof G.OC.clock.now === 'function') return G.OC.clock.now();
    } catch (e) { /* ignore */ }
    return Date.now();
  }
  function log(level, args) {
    const parts = [];
    for (let i = 0; i < args.length; i++) {
      let a = args[i];
      try { parts.push(typeof a === 'string' ? a : (a && (a.stack || a.message) ? String(a.stack || a.message) : JSON.stringify(a))); }
      catch (e) { parts.push(String(a)); }
    }
    if (diag.logs.length < 200) diag.logs.push('[' + level + '] ' + parts.join(' '));
  }
  function recordError(where, err) {
    const msg = (err && (err.stack || err.message)) ? String(err.stack || err.message) : String(err);
    if (diag.errors.length < 60) diag.errors.push(where + ': ' + msg.slice(0, 600));
    try { console.error('[venue] ' + where + ': ' + msg.slice(0, 400)); } catch (e) { /* ignore */ }
  }
  function fbCall(label, fn) {
    try { return fn(); } catch (e) { recordError('feedback.' + label, e); return false; }
  }
  function fbEmit(label, fn) {
    try {
      diag.feedback.calls = (diag.feedback.calls | 0) + 1;
      diag.feedback.last = label; diag.feedback.lastAt = Math.round(nowMs());
      diag.feedbackEvents.push(label); if (diag.feedbackEvents.length > 20) diag.feedbackEvents.shift();
      return fn();
    } catch (e) { recordError('feedback.' + label, e); return false; }
  }
  var fb = {
    tap: function () { return fbEmit('tap', function () { audio && audio.tap(); }); },
    buy: function () { return fbEmit('buy', function () { audio && audio.buy(); }); },
    deny: function () { return fbEmit('deny', function () { audio && audio.play('deny'); haptics && haptics.vibrate('heavy'); }); },
    unlock: function () { return fbEmit('unlock', function () { audio && audio.play('unlock'); haptics && haptics.vibrate('light'); }); },
    job: function () { return fbEmit('job', function () { audio && audio.play('job'); haptics && haptics.vibrate('light'); }); },
    reward: function () { return fbEmit('reward', function () { audio && audio.play('reward'); haptics && haptics.vibrate('light'); }); },
    goal: function () { return fbEmit('goal', function () { audio && audio.play('goal'); haptics && haptics.vibrate('light'); }); },
    big: function () { return fbEmit('big', function () { audio && audio.play('big'); haptics && haptics.vibrate('light'); }); },
    flip: function () { return fbEmit('flip', function () { audio && audio.play('flip'); }); },
    preview: function (kind, vol) { return audio ? audio.preview(kind, vol) : false; },
    vibrate: function (kind) { return haptics ? haptics.vibrate(kind || 'light') : false; },
    supported: function () { return !!(haptics && haptics.supported()); },
    play: function (name, rate) { return audio ? audio.play(name, rate) : false; }
  };
  diag.log = function () { log('log', Array.prototype.slice.call(arguments)); };
  // D15：底栏解锁判定与边沿提示（纯规则见 gameplay/nav-unlock.js；生产只读 config/feature-flags.js）
  let navLocksPrev = null;
  let offCatch = false; // 离线追赶期间抑制解锁边沿提示
  function evalNavLocks() {
    let tier = 1;
    let sim = null;
    try {
      const el = api && api.el;
      if (el) tier = el.tier | 0;
      const s = el && el.sim;
      if (s) sim = {
        stageBuilt: function (id) { try { return !!s.stageBuilt(id); } catch (e) { return false; } },
        state: s.state,
        buildOrder: function () { try { return typeof s.buildOrder === 'function' ? s.buildOrder() : null; } catch (e) { return null; } }
      };
    } catch (e) { recordError('navLocks.input', e); }
    try {
      return navUnlock.evaluate({ flags: diag.testFlags || undefined, tier: tier, sim: sim });
    } catch (e) {
      recordError('navLocks.eval', e);
      return navUnlock.evaluate({ flags: { unlockAllFeatures: true }, tier: tier });
    }
  }
  function refreshNavLocks() {
    const next = evalNavLocks();
    const prev = navLocksPrev;
    navLocksPrev = next;
    diag.navLocks = next;
    let granted = 0;
    try {
      if (next.crew && next.crew.unlocked && cards && typeof cards.grantWelcome === 'function') {
        const gr = cards.grantWelcome(undefined, diag.testFlags || undefined);
        if (gr && gr.granted > 0) { granted = gr.granted | 0; cardsDirty = true; }
      }
    } catch (e) { recordError('navLocks.welcome', e); }
    if (!prev || offCatch) return next;
    let keys = [];
    try { keys = navUnlock.newlyUnlocked(prev, next); } catch (e) { recordError('navLocks.edge', e); }
    if (keys.length) {
      const texts = [];
      for (let i = 0; i < keys.length; i++) {
        const tx = navUnlock.toastText(keys[i], keys[i] === 'crew' ? granted : 0);
        if (tx) texts.push(tx);
      }
      if (texts.length) {
        const text = texts.join('，');
        if (diag.navUnlockEvents.length >= 20) diag.navUnlockEvents.shift();
        diag.navUnlockEvents.push({ keys: keys.slice(), text: text, granted: granted });
        if (ui && typeof ui.notice === 'function') ui.notice(text);
        fb.unlock();
      }
    }
    return next;
  }
  function syncRocketLab() {
    if (!OH || !OH.storage || !research) return false;
    let json = '';
    try { json = JSON.stringify(research.state()); } catch (e) { recordError('rocketLab.state', e); return false; }
    if (json === lastRocketLabJson) return false;
    try {
      OH.storage.setItem('starharbor.save.scr.lab', json);
      lastRocketLabJson = json;
      if (G && G.OC && G.OC.rocketTech && typeof G.OC.rocketTech.invalidate === 'function') G.OC.rocketTech.invalidate();
      // D14：部件/火箭等级变化后清 250ms 零件缓存并立即重建场景几何，保证切换与 MK 变化即时可见
      try { if (typeof OH.clearRocketCache === 'function') OH.clearRocketCache(); } catch (e) { /* ignore */ }
      try { if (api && api.ig && api.ig.ready && typeof api.cC === 'function') api.cC(); } catch (e) { recordError('rocketLab.cC', e); }
      return true;
    } catch (e) {
      recordError('rocketLab.sync', e);
      return false;
    }
  }
  function rocketInfo() {
    syncRocketLab();
    const rt = (G && G.OC && G.OC.rocketTech) || null;
    if (!rt || typeof rt.current !== 'function' || typeof rt.groupOf !== 'function') return null;
    let system = 'sol';
    try {
      if (api && api.ZOOM && typeof api.ZOOM.sysOf === 'function' && api.el && api.el.tier) system = api.ZOOM.sysOf(api.el.tier) || 'sol';
    } catch (e) { system = 'sol'; }
    let cur = null;
    try { cur = rt.current(); } catch (e) { cur = null; }
    const curId = cur && cur.id ? String(cur.id) : '';
    let newest = 0;
    try { newest = rt.newest() | 0; } catch (e) { newest = 0; }
    let better = false;
    try { better = !!rt.betterAvail(); } catch (e) { better = false; }
    const startKm = +rt.START_KM > 0 ? +rt.START_KM : 40;
    let src = [];
    try { src = rt.groupOf(system) || []; } catch (e) { src = []; }
    const list = [];
    const hBy = {};
    let curInList = false;
    for (let i = 0; i < src.length; i++) {
      const r = src[i];
      if (!r || !r.id) continue;
      const id = String(r.id);
      let unlocked = false;
      try { unlocked = !!rt.unlocked(r); } catch (e) { unlocked = false; }
      let h = 0;
      try { h = +rt.height(id) || 0; } catch (e) { h = 0; }
      if (h > 0) hBy[id] = h;
      const isCur = !!curId && id === curId;
      if (isCur) curInList = true;
      let mks = null;
      try {
        const mk = rt.mks(id);
        if (mk) mks = { hull: mk.hull | 0, nose: mk.nose | 0, fins: mk.fins | 0, engines: mk.engines | 0, shield: mk.shield | 0 };
      } catch (e) { mks = null; }
      list.push({
        id: id, name: String(r.name || id), i: r.i != null ? (r.i | 0) : i,
        at: r.at != null ? String(r.at) : null,
        km: +r.km || 0, goalKm: +r.goalKm || 0, gain: +r.gain || 0,
        unlocked: unlocked, current: isCur, mks: mks
      });
    }
    if (!curInList && list.length) list[0].current = true;
    return {
      system: system, startKm: startKm,
      currentId: curInList ? curId : (list.length ? list[0].id : ''),
      newest: newest, better: better,
      list: list, hBy: hBy
    };
  }
  function persistSave(where) {
    if (!api || typeof api.save !== 'function' || !OH || !OH.storage) return false;
    try {
      api.save();
      const s = storage.stats;
      const key = diag.save.resolvedKey || diag.save.saveKey;
      const raw = OH.storage.getItem(key);
      diag.save.writes = s.writes;
      diag.save.fails = s.rejects + s.errors;
      diag.save.chars = raw ? raw.length : 0;
      diag.save.lastWhere = where;
      diag.save.lastSaveAt = Math.round(nowMs());
      if (raw) {
        try { const p = JSON.parse(raw); diag.save.savedAt = p ? p.savedAt : null; } catch (e) { /* ignore */ }
      }
      return true;
    } catch (e) {
      diag.save.lastError = String(e && e.message || e);
      recordError('save:' + where, e);
      return false;
    }
  }
  diag.snapshot = function () {
    const out = {
      version: diag.version,
      mode: diag.mode,
      stage: diag.stage,
      ready: diag.ready,
      running: diag.running,
      paused: diag.paused,
      errors: diag.errors.slice(0, 20),
      boot: diag.boot,
      info: diag.info,
      gl: diag.gl,
      adapter: diag.adapter,
      evalProbe: diag.evalProbe,
      wxStats: diag.wxStats,
      save: {
        enabled: diag.save.enabled, restored: diag.save.restored, fresh: diag.save.fresh,
        metaOnly: diag.save.metaOnly, rejected: diag.save.rejected === true,
        offline: diag.save.offline, offlineSec: diag.save.offlineSec,
        saveKey: diag.save.saveKey, resolvedKey: diag.save.resolvedKey, savedAt: diag.save.savedAt,
        lastSaveAt: diag.save.lastSaveAt, chars: diag.save.chars, writes: diag.save.writes, fails: diag.save.fails,
        offlineRuns: diag.save.offlineRuns, catchUps: diag.save.catchUps,
        hiddenGapSec: diag.save.hiddenGapSec, lastWhere: diag.save.lastWhere, lastError: diag.save.lastError
      },
      perf: {
        frames: frames,
        elapsed: Math.round(elapsed * 1000) / 1000,
        fps: diag.perf.fps,
        renders: (api && api.ig && api.ig.renders) | 0,
        msUpd: +(+((api && api.ig && api.ig.msUpd) || 0)).toFixed(2),
        msRen: +(+((api && api.ig && api.ig.msRen) || 0)).toFixed(2)
      }
    };
    out.ui = null;
    out.sceneView = sceneView;
    out.navLocks = diag.navLocks || evalNavLocks();
    out.navUnlockEvents = (diag.navUnlockEvents || []).slice(-20);
    out.overlay = {
      enabled: !!(OH && OH.overlay),
      lastHit: diag.lastOverlayHit || null,
      ops: diag.overlayOps | 0,
      events: (diag.overlayEvents || []).slice(-20),
      hCCalls: diag.hCCalls | 0
    };
    try {
      if (OH && OH.overlay && typeof OH.overlay.snapshot === 'function') {
        const os = OH.overlay.snapshot();
        for (const k in os) if (k !== 'enabled') out.overlay[k] = os[k];
      }
    } catch (e) { out.overlay.error = String(e && e.message || e); }
    out.feedback = {
      settings: settingsSvc ? settingsSvc.snapshot() : null,
      audio: audio ? audio.state() : null,
      haptics: haptics ? haptics.state() : null,
      calls: diag.feedback ? diag.feedback.calls | 0 : 0,
      last: diag.feedback ? diag.feedback.last || null : null,
      lastAt: diag.feedback ? diag.feedback.lastAt || null : null,
      jobFx: diag.jobFx | 0,
      saverFlag: !!(api && api.Qm && api.Qm.saver)
    };
    if (adsSvc || reliability || shop || research || cards || altitude || settingsSvc) {
      try {
        out.services = {};
        if (adsSvc) out.services.ads = adsSvc.snapshot();
        if (shop) out.services.shop = shop.status();
        if (research) out.services.research = research.status();
        if (cards) out.services.cards = cards.status();
        if (altitude) out.services.altitude = altitude.status();
        if (settingsSvc) out.services.settings = settingsSvc.snapshot();
        if (reliability) out.services.reliability = reliability.snapshot();
      } catch (e) { out.services = { error: String(e && e.message || e) }; }
    }
    if (!api) return out;
    if (ui) {
      try { out.ui = ui.snapshot(); } catch (e) { out.ui = { error: String(e && e.message || e) }; }
    }
    const ig = api.ig || {};
    const el = api.el || {};
    const L = ig.L || {};
    const lay = ig.layers || {};
    const st = el.sim ? el.sim.state : null;
    out.scene = {
      id: ig.SC && ig.SC.id ? ig.SC.id : null,
      sceneOf1: (function () { try { return api.OCG.sceneOf(1).id; } catch (e) { return 'err:' + e.message; } })(),
      tier: el.tier,
      simVenue: !!(el.sim && el.sim.venue)
    };
    out.layout = {
      keys: Object.keys(L).length,
      cols: L.cols ? L.cols.length : 0,
      W: L.W, H: L.H, owned: L.owned, ground: L.ground, base: L.base,
      gateX: L.gateX, gateW: L.gateW, gateSig: L.gateSig
    };
    out.camera = {
      k: ig.k, ox: ig.ox, oy: ig.oy, W: ig.W, H: ig.H, cashX: ig.cashX, scrollY: ig.scrollY, scrollMax: ig.scrollMax,
      worldY: ig.world && ig.world.position ? ig.world.position.y : null
    };
    try { out.hostViewport = (OH && typeof OH.getViewport === 'function') ? OH.getViewport() : null; } catch (e) { out.hostViewport = null; }
    try {
      out.clock = {
        source: clock.info().source,
        scale: clock.info().scale,
        envPerf: (G.__starharborEnv && G.__starharborEnv.perf) ? {
          shim: !!G.__starharborEnv.perf.shim, scale: G.__starharborEnv.perf.scale,
          wrapped: !!G.__starharborEnv.perf.wrapped, replaced: !!G.__starharborEnv.perf.replaced
        } : null
      };
    } catch (e) { out.clock = null; }
    out.layers = {
      static: countChildren(lay.static), mov: countChildren(lay.mov), flow: countChildren(lay.flow), dyn: countChildren(lay.dyn),
      fx: countChildren(lay.fx), over: countChildren(lay.over), pin: countChildren(lay.pin), snap: countChildren(lay.snap),
      glow: countChildren(lay.glow), tiles: countChildren(lay.tiles), dots: countChildren(lay.dots), props: countChildren(lay.props)
    };
    out.dyn = {
      flows: (ig.flows || []).length, fans: (ig.fans || []).length, tiles: (ig.tiles || []).length,
      agents: (ig.agents || []).length, dyn: (ig.dyn || []).length, overlays: (ig.overlays || []).length,
      keyState: Object.keys(ig.keyState || {}).length
    };
    out.sim = st ? {
      t: +(+st.t || 0).toFixed(2), tick: st.tick | 0, cash: Math.round((+st.cash || 0) * 100) / 100,
      units: st.units ? st.units.length : 0, ready: !!st.ready
    } : null;
    out.logic = {
      incN: el.incN | 0, incHead: el.incHead | 0, incBuf: el.incBuf ? el.incBuf.length : 0,
      srvN: el.srvN | 0, moments: el.moments ? el.moments.length : 0,
      job: el.job ? { index: el.job.index | 0, served: Math.round((+el.job.served || 0) * 100) / 100 } : null,
      servedTotal: Math.round((+el.servedTotal || 0) * 100) / 100,
      lifeBase: Math.round((+el.lifeBase || 0) * 100) / 100,
      timeOn: !!(el.meta && el.meta.flags && el.meta.flags.timeOn),
      hasMeta: !!el.meta, hasNeed: !!el.N, hasU: !!el.U,
      cashHeld: +(+el.cashHeld || 0).toFixed(2),
      gems: (el.meta && el.meta.gems) | 0,
      boostExtra: +(+el.boostExtra || 0).toFixed(4),
      claim: el.claim ? +el.claim.amount : null,
      isNew: Array.from(el.isNew || []),
      sel: el.sel | 0,
      srvBuf: el.srvBuf ? el.srvBuf.length : 0,
      keys: Object.keys(ig.keyState || {}).map(function (k) {
        const v = ig.keyState[k];
        return k + ':' + (typeof v === 'string' ? v : (v && typeof v.p === 'number' ? 'p' + Math.round(v.p * 100) / 100 : 'obj'));
      }),
      stageBuilt: (function () {
        try {
          return { extra: !!el.sim.stageBuilt('extra'), food: !!el.sim.stageBuilt('food'), stage: !!el.sim.stageBuilt('stage') };
        } catch (e) { return null; }
      })()
    };
    out.colors = {
      keys: Object.keys(api.ug || {}).length, teal: api.ug && api.ug.teal, ink: api.ug && api.ug.ink,
      out: api.ug && api.ug.out, tok: api.ug && api.ug.tok, rej: api.ug && api.ug.rej
    };
    out.textures = { keys: Object.keys(api.mg || {}).length, names: Object.keys(api.mg || {}) };
    try {
      const r = ig.app && ig.app.renderer;
      out.renderer = r ? {
        pixi: (G.PIXI && G.PIXI.VERSION) || null,
        resolution: r.resolution, width: r.width, height: r.height,
        screenW: ig.app.screen && ig.app.screen.width, screenH: ig.app.screen && ig.app.screen.height
      } : null;
    } catch (e) { out.renderer = { error: String(e && e.message || e) }; }
    return out;
  };
  function bootOrig() {
    const el = api.el;
    const ig = api.ig;
    const ZOOM = api.ZOOM;
    const saveInfo = diag.save;
    let t = null;
    try { t = api.load(); } catch (e) { recordError('load', e); t = null; }
    const metaOnly = !!(t && t._metaOnly);
    el.presim = t ? 'save' : false;
    el.meta = api.wu(t && t.meta);
    if (api.Qm) api.Qm.saver = !!(el.meta && el.meta.settings && el.meta.settings.batterySaver);
    const freshInit = function () {
      api.au(1, null);
      try {
        const c0 = el.sim.cost(el.sim.venue ? 'checkSpeed' : 'cores', 0);
        el.sim.setCash(Math.ceil(c0 * 100) / 100);
      } catch (e) { recordError('fresh.setCash', e); }
      el.U = api.XM(api.oS);
      el.N = api.$M(null, 1);
      el.isNew = new Set();
      el.job = api.Bu();
      el.servedTotal = 0;
      el.lifeBase = 0;
      el.sel = 0;
      el.tab = 'gate';
      el.lastStep = 'start';
      el.unitGhost = -1;
      el.reach = false;
      el.reachAt = null;
      el.claim = null;
      el.ladder = api.Mm(0);
      el.prevRig = null;
      const startKeys = (ZOOM.stepKeys && ZOOM.stepKeys.start) || [];
      el.moments = [{ id: 'start', keys: startKeys.slice(), cards: api.hS.slice(), tip: api.jf(api.oS.steps[0]) }];
      ig.keyState = {};
      for (let i = 0; i < startKeys.length; i++) ig.keyState[startKeys[i]] = { p: 0 };
    };
    const restore = function (sv) {
      api.au(sv.tier, sv.S);
      el.job = api.Ny(sv.job);
      el.servedTotal = Math.max(0, +sv.served || 0);
      if (sv.srv) {
        el.srvBuf.set(sv.srv.buf);
        el.srvN = api.eF(sv.srv.n | 0, 0, el.srvBuf.length);
        el.srvHead = api.eF(sv.srv.head | 0, 0, el.srvBuf.length - 1);
      }
      el.U = api.XM(api.oS, sv.fired || {});
      el.N = api.$M(sv.need || null, api.rM(el.tier));
      el.reach = !!sv.reach;
      el.reachAt = typeof sv.reachAt === 'number' ? sv.reachAt : null;
      if (sv.inc) {
        el.incBuf.set(sv.inc.buf);
        el.incN = api.eF(sv.inc.n | 0, 0, el.incBuf.length);
        el.incHead = api.eF(sv.inc.head | 0, 0, el.incBuf.length - 1);
      }
      if (sv.incB) {
        el.incBufB.set(sv.incB.buf);
        el.boostExtra = isFinite(+sv.incB.extra) ? +sv.incB.extra : 0;
      } else {
        el.incBufB.set(el.incBuf);
      }
      el.isNew = new Set(Array.isArray(sv.isNew) ? sv.isNew : []);
      el.sel = api.eF(sv.sel | 0, 0, el.sim.state.units.length - 1);
      el.lifeBase = +sv.lifeBase || 0;
      el.tab = typeof sv.tab === 'string' ? sv.tab : 'gate';
      el.lastStep = typeof sv.lastStep === 'string' ? sv.lastStep : 'start';
      el.unitGhost = typeof sv.unitGhost === 'number' ? sv.unitGhost : -1;
      if (el.job.index >= api.Au && ZOOM.tiers[el.tier + 1]) el.unitGhost = -1;
      if (!sv.isNewNoStart) {
        const h = api.hS || [];
        for (let i = 0; i < h.length; i++) el.isNew.delete(h[i]);
      }
      if (sv._key === ZOOM.saveKeyV3) { el.reach = false; el.reachAt = null; el.isNew.delete('moveUp'); }
      el.claim = api.Zf(sv.claim);
      el.carry = sv.carry || 0;
      el.prevRig = sv.prevRig && sv.prevRig.tier < el.tier ? sv.prevRig : null;
      el.ladder = api.Um(sv.ladder);
      api.Gm(sv.q90);
      if (!(el.sim.state.shutdownLeft > 0)) { el.sim.state.shutdown = false; el.sim.state.shutdownLeft = 0; }
      ig.keyState = {};
      return (origNow() - (+sv.savedAt || origNow())) / 1000;
    };
    let sec = 0;
    let restored = false;
    if (metaOnly) {
      t = null;
      freshInit();
    } else if (t) {
      try { sec = restore(t); restored = true; } catch (e) {
        recordError('restore', e);
        try { api.Gy(t._key, t._raw); } catch (e2) { recordError('restore.Gy', e2); }
        t = null;
        sec = 0;
        freshInit();
      }
    } else {
      freshInit();
    }
    if (t && !el.meta.flags.timeOn && (el.lifeBase + el.sim.state.revenue > 0 || el.tier > 1)) el.meta.flags.timeOn = true;
    if (!el.meta.flags.timeOn) sec = 0;
    let offline = null;
    offCatch = true; // D15：离线追赶期间不触发解锁边沿提示（追赶结束后的首帧统一刷新）
    try {
      if (sec > ZOOM.offline.minSec) {
        try { api.runOffline(sec); offline = 'offline'; } catch (e) { recordError('runOffline', e); }
      } else if (sec > 0.25) {
        try { api.Bf(sec); offline = 'catchup'; } catch (e) { recordError('Bf', e); }
      }
    } finally { offCatch = false; }
    saveInfo.restored = restored;
    saveInfo.fresh = !restored;
    saveInfo.metaOnly = metaOnly;
    saveInfo.offline = offline;
    saveInfo.offlineSec = Math.round(sec * 100) / 100;
    saveInfo.resolvedKey = t ? (t._key || ZOOM.saveKey) : ZOOM.saveKey;
    if (el.saveRejected) saveInfo.rejected = true;
    return { restored: restored, fresh: !restored, offline: offline, offlineSec: sec };
  }
  try {
    if (typeof wx !== 'undefined' && typeof wx.onError === 'function') {
      wx.onError(function (res) {
        recordError('wx.onError', (res && (res.message || res.errMsg)) || res);
      });
    }
    if (typeof wx !== 'undefined' && typeof wx.onUnhandledRejection === 'function') {
      wx.onUnhandledRejection(function (res) {
        recordError('unhandledRejection', (res && res.reason) || res);
      });
    }
  } catch (e) { recordError('wx.onError init', e); }
  boot().catch(function (err) {
    recordError('boot', err);
    diag.stage = 'failed';
    fatalScreen(canvas.getMainCanvasRaw(), '启动异常：\n' + (err && err.message ? err.message : String(err)));
  });
  async function boot() {
    const tBoot = clock.now();
    const mainRaw = canvas.ensureMainCanvas();
    diag.wxStats.canvasCount++;
    env.install();
    const info = env.getWindowInfo();
    const resolution = Math.min(Math.max(1, info.pixelRatio || 1), 3);
    diag.info = {
      width: info.width, height: info.height, pixelRatio: info.pixelRatio,
      resolution: resolution, safeTop: info.safeArea.top,
      safeBottom: Math.max(0, info.height - info.safeArea.bottom),
      statusBarHeight: info.statusBarHeight, platform: info.platform,
      menuButton: info.menuButton || null,
      intlShim: !!(G.__starharborEnv && G.__starharborEnv.intlShim),
      intl: typeof G.Intl
    };
    const facade = canvas.createMainCanvasFacade(mainRaw);
    const PIXI = pixi.load();
    diag.adapter = pixi.installAdapter(PIXI);
    diag.evalProbe = pixi.installEvalProbe(PIXI);
    storage = createOrigStorage();
    diag.save.enabled = true;
    OH = origHost.createHost({
      width: info.width,
      height: info.height,
      dpr: info.pixelRatio || 1,
      storage: storage.adapter,
      createCanvas: function (w, h) {
        diag.wxStats.canvasCount++;
        return canvas.createOffscreenCanvas(w, h);
      }
    });
    OH.mainCanvas = facade;
    G.OH = OH;
    OH.rocketBlueprint = function (t) {
      try {
        const og = G.OCG;
        if (og && og.venue && typeof og.venue.rocketBlueprint === 'function') return og.venue.rocketBlueprint(t);
      } catch (e) { recordError('rocketBlueprint', e); }
      return null;
    };
    diag.gl = detectGL(mainRaw);
    diag.stage = 'bundle';
    require('../orig/bundle.js');
    api = OH.api;
    if (!api) throw new Error('原版 bundle 未导出 OH.api');
    OH.ovHit = function (key, unit) {
      let res = null;
      try {
        res = (ui && typeof ui.sceneFocus === 'function') ? ui.sceneFocus(key, unit) : null;
      } catch (e) { recordError('overlay.hit', e); res = { ok: false, reason: 'error' }; }
      diag.overlayOps = (diag.overlayOps | 0) + 1;
      const ev = {
        kind: 'hit', key: String(key == null ? '' : key),
        unit: (unit == null || !isFinite(+unit)) ? null : (+unit | 0),
        ok: !!(res && res.ok), tab: (res && res.tab) || null, card: (res && res.card) || null,
        focused: !!(res && res.focused), reason: (res && res.reason) || null, at: Math.round(clock.now())
      };
      diag.lastOverlayHit = ev;
      if (!diag.overlayEvents) diag.overlayEvents = [];
      diag.overlayEvents.push(ev);
      if (diag.overlayEvents.length > 200) diag.overlayEvents.splice(0, diag.overlayEvents.length - 200);
      return res;
    };
    if (typeof api.tick !== 'function' || typeof api.save !== 'function' || typeof api.load !== 'function') {
      throw new Error('原版 bundle 缺少 tick/save/load 导出（请重跑 build-orig.mjs --pkg）');
    }
    diag.save.saveKey = api.ZOOM.saveKey;
    diag.stage = 'altitude';
    try {
      altitude = altitudeMod.create({
        getMeta: function () { return api.el ? api.el.meta : null; },
        getConfig: function () { return (api && api.cO) || (G && G.OC && G.OC.cO) || null; },
        now: origNow,
        getNow: function () {
          try { return api.el && api.el.sim && typeof api.el.sim.height === 'function' ? (+api.el.sim.height() || 0) : 0; } catch (e) { return 0; }
        },
        addGems: function (g, why) {
          const m = api.el ? api.el.meta : null;
          if (!m) return 0;
          const add = Math.max(0, Math.floor(+g || 0));
          m.gems = Math.max(0, Math.floor(+m.gems || 0)) + add;
          return add;
        },
        emit: function (ev, data) {
          if (!diag.altEvents) diag.altEvents = [];
          if (diag.altEvents.length < 200) diag.altEvents.push({ ev: ev, id: data && data.milestone ? data.milestone : null, km: data && data.km != null ? data.km : null });
          if (ev === 'altitude' && data && data.milestone) fbCall('big', function () { fb.big(); });
        },
        onChange: function (kind) {
          altitudeDirty = true;
          if (kind === 'submit' && typeof api.Tu === 'function') {
            try { api.Tu(); } catch (e) { recordError('altitude.Tu', e); }
          }
        }
      });
      OH.altitude = altitude; // 诊断/测试接缝（venue-run 读取状态/提交测试高度用）
      api.OCG.alt = altitude; // 原版 bundle 内 OCG.alt 的引用全部指向同一对象（守卫解除：火箭解锁链/面板门槛/收入倍率/落地提交）
      diag.services = diag.services || {};
      diag.services.altitude = altitude.status();
    } catch (e) {
      recordError('altitude', e);
      altitude = null;
    }
    diag.stage = 'services';
    try {
      adsSvc = adsMod.createAds({ storage: storageMod.createStorage('starharbor.'), enableAds: function () { return adsOn(); } });
      if (G.OC) {
        G.OC.services = G.OC.services || {};
        G.OC.services.ads = adsSvc;
      }
      if (adsSvc && typeof adsSvc.showRewarded === 'function') {
        var origShowRewarded = adsSvc.showRewarded;
        var wrappedRewarded = function (placement) {
          if (audio) audio.hold(true);
          var p;
          try { p = origShowRewarded.call(adsSvc, placement); }
          catch (e) { if (audio) audio.hold(false); return Promise.reject(e); }
          return Promise.resolve(p).then(function (r) {
            if (audio) audio.hold(false);
            if (r && r.rewarded) fbCall('reward', function () { fb.reward(); });
            return r;
          }, function (e) { if (audio) audio.hold(false); throw e; });
        };
        adsSvc.showRewarded = wrappedRewarded;
        adsSvc.showRewardedAd = wrappedRewarded;
      }
      diag.services = diag.services || {};
      diag.services.ads = adsSvc.snapshot();
    } catch (e) {
      recordError('services', e);
    }
    diag.stage = 'init';
    const bootRes = bootOrig();
    diag.boot.state = bootRes;
    try {
      settingsSvc = settingsMod.create({
        getMeta: function () { return api.el ? api.el.meta : null; },
        onChange: function (key, value, kind) {
          try {
            if (key === 'sound' && audio) audio.setSound(value);
            if (key === 'music' && audio) audio.setMusic(value);
            if (key === 'batterySaver') {
              if (api.Qm) api.Qm.saver = value === true;
              if (audio) audio.setSaver(value === true);
            }
            if (key === 'vibration' && value === true && haptics) haptics.vibrate('light');
            if (kind !== 'slide') { settingsDirty = true; persistSave('settings'); settingsDirty = false; }
            if (audio) audio.refresh();
            diag.ui.settingsOps = (diag.ui.settingsOps | 0) + 1;
            diag.ui.lastSetting = { key: key, value: value, kind: kind || null };
          } catch (e) { recordError('settings.change', e); }
        }
      });
      settingsSvc.ensure();
      audio = audioMod.createEngine({
        getSettings: function () { try { return settingsSvc.snapshot(); } catch (e) { return null; } },
        now: origNow
      });
      haptics = hapticsMod.createHaptics({
        getSettings: function () { try { return settingsSvc.snapshot(); } catch (e) { return null; } },
        now: origNow
      });
      audio.setSaver(settingsSvc.get('batterySaver') === true);
      OH.settings = settingsSvc; OH.audio = audio; OH.haptics = haptics; OH.feedback = fb;
      OH.onJob = function (h) { fbCall('job', function () { fb.job(); }); diag.jobFx = (diag.jobFx | 0) + 1; };
      diag.services = diag.services || {};
      diag.services.settings = settingsSvc.snapshot();
    } catch (e) { recordError('settings', e); settingsSvc = null; audio = null; haptics = null; }
    try {
      reliability = reliabilityMod.create({
        getMeta: function () { return api.el.meta; },
        getState: function () { return api.el.sim.state; },
        now: origNow,
        launches: (api.el.sim && api.el.sim.state && api.el.sim.state.launches) | 0,
        onChange: function (kind) {
          if (kind === 'fail') {
            relDirty = true; // 研发购买由 onTechBuy 同步落盘
            fbCall('deny', function () { fb.deny(); }); // D14-fix：发射失败走重震（tap/flip/buy 仍不震）
          }
        },
        getReliabilityLevel: function () {
          try { return research ? (research.levelOf('reliability') | 0) : 0; } catch (e) { return 0; }
        }
      });
      OH.relFail = function (n, e, a, t, c) { return reliability.onLaunch(e, a, t, c); };
      OH.reliability = reliability; // 诊断/测试接缝（GameGlobal.__starharbor / venue-run 注入 RNG 用）
      diag.services = diag.services || {};
      diag.services.reliability = reliability.snapshot();
    } catch (e) {
      recordError('reliability', e);
      reliability = null;
    }
    try {
      shop = shopMod.create({
        getMeta: function () { return api.el.meta; },
        getSim: function () { return api.el.sim; },
        now: origNow,
        applyBoost: function () { if (typeof api.Tu === 'function') api.Tu(); },
        cashPerSec: function () {
          let avg = 0;
          try { avg = (typeof api.incomeAvg === 'function') ? +api.incomeAvg(60, true) : 0; } catch (e) { avg = 0; }
          let fleet = 0;
          try { fleet = (api.OCG && typeof api.OCG.fleetRate === 'function') ? +api.OCG.fleetRate(true) : 0; } catch (e) { fleet = 0; }
          return Math.max(0, isFinite(avg) ? avg : 0) + Math.max(0, isFinite(fleet) ? fleet : 0);
        },
        moneyScale: function () { try { return typeof api.rM === 'function' ? +api.rM(api.el.tier) || 1 : 1; } catch (e) { return 1; } },
        caps: function (placement) {
          if (!adsSvc || typeof adsSvc.placementInfo !== 'function') return null;
          try {
            const info = adsSvc.placementInfo(placement);
            if (!info) return null;
            return { perDay: info.perDay, left: info.capLeft };
          } catch (e) { return null; }
        },
        onChange: function (kind) { shopDirty = true; }
      });
      OH.shop = shop; // 诊断/测试接缝（GameGlobal.__starharbor / venue-run 校验发奖与公式用）
      diag.services = diag.services || {};
      diag.services.shop = shop.status();
    } catch (e) {
      recordError('shop', e);
      shop = null;
    }
    try {
      research = researchMod.create({
        getMeta: function () { return api.el.meta; },
        getConfig: function () { return (G && G.OC && G.OC.META && G.OC.META.research) || null; },
        now: origNow,
        incomePerSec: function () {
          let avg = 0;
          try { avg = (typeof api.incomeAvg === 'function') ? +api.incomeAvg(60, true) : 0; } catch (e) { avg = 0; }
          let fleet = 0;
          try { fleet = (api.OCG && typeof api.OCG.fleetRate === 'function') ? +api.OCG.fleetRate(true) : 0; } catch (e) { fleet = 0; }
          return Math.max(0, isFinite(avg) ? avg : 0) + Math.max(0, isFinite(fleet) ? fleet : 0);
        },
        getCash: function () { return api.el && api.el.sim && api.el.sim.state ? (+api.el.sim.state.cash || 0) : 0; },
        spendCash: function (n) {
          const st = api.el && api.el.sim ? api.el.sim.state : null;
          if (!st || !(st.cash >= n)) return false;
          st.cash -= n;
          return true;
        },
        spendGems: function (n) {
          const m = api.el ? api.el.meta : null;
          if (!m) return false;
          const g = Math.max(0, Math.floor(+m.gems || 0));
          const need = Math.max(0, Math.ceil(+n || 0));
          if (!(g >= need)) return false;
          m.gems = g - need;
          return true;
        },
        setModifier: function (key, val) {
          const m = api.el ? api.el.meta : null;
          if (!m) return false;
          if (!m.mods || typeof m.mods !== 'object') m.mods = {};
          researchRawMods[key] = val;
          let v = val;
          if (cards) {
            try {
              const cb = cards.bonuses();
              if (cb && cb.mods && key !== 'coreRoom' && typeof cb.mods[key] === 'number' && cb.mods[key] > 0) v = Math.round(v * cb.mods[key] * 1e6) / 1e6;
            } catch (e) { /* 船员修正失败不阻断研究 */ }
          }
          if (m.mods[key] === v) return false;
          m.mods[key] = v;
          if (typeof api.Tu === 'function') { try { api.Tu(); } catch (e) { recordError('research.Tu', e); } }
          return true;
        },
        onChange: function (kind) { researchDirty = true; if (kind === 'complete') fbCall('goal', function () { fb.goal(); }); }
      });
      research.applyModifiers();
      research.tick();
      // D14：旧档 meta.reliability.level（独立面板时代）迁移到研究等级
      try {
        if (reliability && research) {
          const oldLv = (reliability.state() && reliability.state().level) | 0;
          if (oldLv > 0 && research.levelOf('reliability') < oldLv) {
            const meta = api.el && api.el.meta;
            if (meta) {
              if (!meta.flags || typeof meta.flags !== 'object') meta.flags = {};
              if (!meta.flags.lab || typeof meta.flags.lab !== 'object') meta.flags.lab = {};
              if (!meta.flags.lab.levels || typeof meta.flags.lab.levels !== 'object') meta.flags.lab.levels = {};
              meta.flags.lab.levels.reliability = Math.min(10, oldLv);
              research.applyModifiers();
            }
          }
        }
      } catch (e) { recordError('reliability.migrate', e); }
      syncRocketLab(); // D8：flags.lab → scr.lab 首次同步（rocketTech.current()/height()/unlocked() 随即生效）
      OH.research = research; // 诊断/测试接缝（GameGlobal.__starharbor / venue-run 校验研发与修正器用）
      diag.services = diag.services || {};
      diag.services.research = research.status();
    } catch (e) {
      recordError('research', e);
      research = null;
    }
    try {
      cards = cardsMod.create({
        getMeta: function () { return api.el.meta; },
        now: origNow,
        spendGems: function (n) {
          const m = api.el ? api.el.meta : null;
          if (!m) return false;
          const g = Math.max(0, Math.floor(+m.gems || 0));
          const need = Math.max(0, Math.ceil(+n || 0));
          if (!(g >= need)) return false;
          m.gems = g - need;
          return true;
        },
        apply: function (b) {
          const m = api.el ? api.el.meta : null;
          if (!m) return;
          if (!m.mods || typeof m.mods !== 'object') m.mods = {};
          if (research) { try { research.applyModifiers(); } catch (e) { recordError('cards.research', e); } }
          if (b && b.mods) {
            for (const k in b.mods) {
              if (!Object.prototype.hasOwnProperty.call(b.mods, k)) continue;
              if (k !== 'coreRoom' && (k in researchRawMods)) continue;
              if (typeof b.mods[k] === 'number') m.mods[k] = b.mods[k];
            }
          }
          if (typeof api.Tu === 'function') { try { api.Tu(); } catch (e) { recordError('cards.Tu', e); } }
        },
        onChange: function (kind) {
          cardsDirty = true;
          if (kind === 'apply') return; // D14-fix：apply 自身的通知不再回调 apply（防递归）
          try { if (cards) cards.apply(); } catch (e) { recordError('cards.apply', e); }
        }
      });
      OH.cards = cards; // D14：本地抽卡引擎（诊断/测试接缝）
      try { cards.apply(); } catch (e) { recordError('cards.apply', e); }
      diag.services = diag.services || {};
      diag.services.cards = cards.status();
    } catch (e) {
      recordError('cards', e);
      cards = null;
    }
    persistSave('boot');
    diag.stage = 'pixi';
    await api.Lg();
    // D16-release：bundle 内 ZOOM.quality.high.dpr 仍为 2，Lg() 后显式把 renderer 提到目标 DPR（上限 3）
    try { if (api.ig && api.ig.app && api.ig.app.renderer && typeof api.ig.app.renderer.resize === 'function') api.ig.app.renderer.resize(info.width, info.height, resolution); } catch (e) { recordError('renderer.dpr', e); }
    if (!api.ig.ready) throw new Error('Lg() 后 ig.ready 仍为 false');
    diag.gl = detectGL(mainRaw);
    diag.stage = 'ui';
    try {
      ui = uiLayer.create({
        api: api,
        width: info.width,
        height: info.height,
        safeTop: diag.info.safeTop,
        safeBottom: diag.info.safeBottom,
        menuButton: diag.info.menuButton,
        pixelRatio: info.pixelRatio,
        createCanvas: function (cw, ch) { return OH.createCanvas(cw, ch); },
        reliability: reliability,
        cards: cards,
        onCards: function (res) {
          diag.ui.cardsOps = (diag.ui.cardsOps | 0) + 1;
          diag.ui.lastCards = res ? { kind: res.kind, ok: !!res.ok, reason: res.reason || null, pack: res.pack || res.packId || null, id: res.id != null ? res.id : null } : null;
        },
        cardsAd: function (placement) {
          if (!adsSvc || typeof adsSvc.showRewarded !== 'function') return Promise.resolve({ rewarded: false, reason: 'no-service', status: 'unavailable' });
          return adsSvc.showRewarded(placement || 'cards_crew_pack');
        },
        shop: shop,
        onShop: function (res) {
          diag.ui.shopOps = (diag.ui.shopOps | 0) + 1;
          diag.ui.lastShop = res ? {
            kind: res.kind, ok: !!res.ok, reason: res.reason || null,
            placement: res.placement || null,
            added: res.added != null ? (res.added | 0) : null,
            leftSec: res.leftSec != null ? (res.leftSec | 0) : null
          } : null;
        },
        shopAd: function (placement) {
          if (!adsSvc || typeof adsSvc.showRewarded !== 'function') return Promise.resolve({ rewarded: false, reason: 'no-service', status: 'unavailable' });
          return adsSvc.showRewarded(placement);
        },
        research: research,
        settings: settingsSvc,
        onSettingsCommit: function () { persistSave('settings'); },
        feedback: fb,
        navLocks: function () { return diag.navLocks || evalNavLocks(); },
        adsEnabled: adsOn,
        overlay: OH.overlay, // D10 场景覆盖层（#callouts / #fxl 虚拟节点宿主）
        altitude: altitude, // D9 星图里程碑服务（OCG.alt）；UI 只读展示与分页，不提供迁站执行
        onAltitude: function (res) {
          diag.ui.altitudeOps = (diag.ui.altitudeOps | 0) + 1;
          diag.ui.lastAltitude = res ? { kind: res.kind, ok: !!res.ok, page: res.page != null ? (res.page | 0) : null } : null;
        },
        onResearch: function (res) {
          diag.ui.researchOps = (diag.ui.researchOps | 0) + 1;
          diag.ui.lastResearch = res ? {
            kind: res.kind, ok: !!res.ok, reason: res.reason || null,
            id: res.id != null ? String(res.id) : null,
            slot: res.slot != null ? (res.slot | 0) : null,
            placement: res.placement || null,
            rewarded: res.rewarded === true, completed: res.completed === true,
            secCut: res.secCut != null ? (res.secCut | 0) : null,
            method: res.method || null,
            op: res.op || null,
            index: res.index != null ? (res.index | 0) : null,
            gems: res.gems != null ? (res.gems | 0) : null,
            level: res.level != null ? (res.level | 0) : null
          } : null;
        },
        researchAdInfo: function () {
          if (!adsSvc || typeof adsSvc.placementInfo !== 'function') return null;
          try {
            const info = adsSvc.placementInfo('research_ad');
            if (!info) return null;
            const perDay = info.perDay | 0;
            const left = isFinite(info.capLeft) ? Math.max(0, info.capLeft | 0) : -1;
            return { perDay: perDay, left: left };
          } catch (e) { return null; }
        },
        researchAd: function (placement) {
          if (!adsSvc || typeof adsSvc.showRewarded !== 'function') return Promise.resolve({ rewarded: false, reason: 'no-service', status: 'unavailable' });
          return adsSvc.showRewarded(placement || 'research_ad');
        },
        researchRockets: rocketInfo, // D8 火箭页签（原版 OC.rocketTech：8 艘太阳系火箭列表/解锁/执飞/射程倍率）
        rocketBlueprint: function (t) { return OH.rocketBlueprint ? OH.rocketBlueprint(t) : null; }, // D14 E 蓝图矢量几何
        onError: function (where, err) { recordError('ui:' + where, err); },
        onBuy: function (res) {
          persistSave('buy');
          diag.ui.buys = (diag.ui.buys | 0) + 1;
          diag.ui.lastBuy = { id: res && res.id, cardKind: (res && res.cardKind) || null, cost: (res && typeof res.cost === 'number' && isFinite(res.cost)) ? res.cost : null };
        },
        onTechBuy: function (res) {
          persistSave('reliability');
          diag.ui.techBuys = (diag.ui.techBuys | 0) + 1;
          diag.ui.lastTechBuy = { ok: !!(res && res.ok), level: (res && res.level) | 0, cost: (res && typeof res.cost === 'number' && isFinite(res.cost)) ? res.cost : null, reason: (res && res.reason) || null };
        },
        onViewport: function (vp) {
          if (!OH || !vp) return;
          try {
            if (typeof OH.setViewport === 'function') OH.setViewport(vp.top, vp.height);
            sceneView = {
              top: vp.top, bottom: vp.bottom, height: vp.height,
              width: vp.width, winHeight: vp.winHeight, collapsed: !!vp.collapsed
            };
          } catch (e) { recordError('viewport', e); }
        }
      });
      ui.attach();
      diag.ui.attached = true;
    } catch (e) {
      recordError('ui.attach', e);
      ui = null;
      diag.ui.attached = false;
    }
    let paused = false;
    let rafId = 0;
    let last = clock.now();
    let acc = 0;
    let saveAcc = 0;
    let hCAcc = 0;
    const saveEvery = (+api.ZOOM.saveEverySec || 5);
    function frame() {
      rafId = 0;
      if (paused) return;
      rafId = requestAnimationFrame(frame);
      const now = clock.now();
      let dt = (now - last) / 1000;
      last = now;
      if (!(dt > 0)) dt = 0;
      if (dt > 0.1) dt = 0.1;
      acc += dt;
      let steps = 0;
      while (acc >= api.xS && steps < 20) {
        try { api.tick(true); } catch (e) {
          loopErrors++;
          recordError('tick', e);
          if (loopErrors >= LOOP_ERROR_LIMIT) { paused = true; diag.paused = true; break; }
        }
        acc -= api.xS;
        steps++;
      }
      try { refreshNavLocks(); } catch (e) { recordError('navLocks.refresh', e); }
      if (relDirty) {
        relDirty = false;
        persistSave('reliability');
      }
      if (cardsDirty) {
        cardsDirty = false;
        persistSave('cards');
      }
      if (shopDirty) {
        shopDirty = false;
        persistSave('shop');
      }
      if (research) {
        try { research.tick(); } catch (e) { recordError('research.tick', e); }
      }
      if (researchDirty) {
        researchDirty = false;
        persistSave('research');
        syncRocketLab();
      }
      if (altitudeDirty) {
        altitudeDirty = false;
        persistSave('altitude');
      }
      if (settingsDirty) { settingsDirty = false; persistSave('settings'); }
      hCAcc += dt;
      if (hCAcc >= 0.2) {
        hCAcc = 0;
        if (audio) { try { audio.refresh(); } catch (e) { recordError('audio.refresh', e); } }
        if (api && typeof api.hC === 'function') {
          try { api.hC(); diag.hCCalls = (diag.hCCalls | 0) + 1; } catch (e) { recordError('overlay.hC', e); }
        }
      }
      try { api.WI(dt); } catch (e) {
        loopErrors++;
        recordError('WI', e);
        if (loopErrors >= LOOP_ERROR_LIMIT) { paused = true; diag.paused = true; }
      }
      if (ui) {
        try { ui.tick(dt); } catch (e) {
          uiErrors++;
          recordError('ui.tick', e);
          if (uiErrors >= 5) {
            recordError('ui.disabled', new Error('UI 层连续异常，已停用'));
            ui = null;
            diag.ui.attached = false;
          }
        }
      }
      frames++;
      elapsed += dt;
      fpsFrames++;
      fpsAcc += dt;
      if (fpsAcc >= 0.5) {
        diag.perf.fps = Math.round(fpsFrames / fpsAcc);
        fpsFrames = 0;
        fpsAcc = 0;
      }
      if (frames === 1) {
        try { if (api.el.meta && api.el.meta.flags) api.el.meta.flags.timeOn = true; } catch (e) { /* ignore */ }
        diag.boot.firstFrameMs = Math.round(clock.now() - tBoot);
        diag.ready = true;
        diag.running = true;
      }
      saveAcc += dt;
      if (saveAcc >= saveEvery) {
        saveAcc = 0;
        persistSave('auto');
      }
    }
    try {
      if (typeof wx !== 'undefined' && typeof wx.onHide === 'function') {
        wx.onHide(function () {
          paused = true;
          diag.paused = true;
          hiddenAt = origNow();
          if (audio) { try { audio.setHidden(true); } catch (e) { recordError('audio.hide', e); } }
          if (adsSvc) {
            try {
              const hr = adsSvc.handleHide();
              if (hr && hr.interrupted) diag.adsHideInterrupts = (diag.adsHideInterrupts | 0) + 1;
            } catch (e) { recordError('ads.hide', e); }
          }
          persistSave('hide');
          if (OH) OH.setHidden(true);
          if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        });
      }
      if (typeof wx !== 'undefined' && typeof wx.onShow === 'function') {
        wx.onShow(function () {
          if (OH) OH.setHidden(false);
          if (audio) { try { audio.setHidden(false); } catch (e) { recordError('audio.show', e); } }
          if (hiddenAt && api) {
            const gapSec = Math.max(0, (origNow() - hiddenAt) / 1000);
            hiddenAt = 0;
            diag.save.hiddenGapSec = Math.round(gapSec * 100) / 100;
            try {
              if (diag.ready && gapSec > 0.05) {
                const meta = api.el.meta;
                const on = !!(meta && meta.flags && meta.flags.timeOn);
                offCatch = true; // D15：后台追赶期间不弹解锁边沿提示
                try {
                  if (on && gapSec > api.ZOOM.offline.minSec) {
                    api.runOffline(gapSec);
                    diag.save.offlineRuns++;
                  } else if (gapSec > 0.25) {
                    api.Bf(gapSec);
                    diag.save.catchUps++;
                  }
                  refreshNavLocks(); // 离线追赶完成后静默对齐快照（offCatch 仍为 true，不弹边沿提示）
                } finally { offCatch = false; }
              }
            } catch (e) { recordError('onShow.gap', e); }
          }
          if (paused) {
            paused = false;
            diag.paused = false;
            last = clock.now();
            acc = 0;
            rafId = requestAnimationFrame(frame);
          }
        });
      }
      if (typeof wx !== 'undefined' && typeof wx.onWindowResize === 'function') {
        wx.onWindowResize(function (res) {
          if (!res || !(res.windowWidth > 0) || !(res.windowHeight > 0)) return;
          try {
            const igr = api && api.ig;
            if (igr && igr.app && igr.app.renderer && typeof igr.app.renderer.resize === 'function') {
              const dpr = Math.min(Math.max(1, info.pixelRatio || 1), 3);
              igr.app.renderer.resize(res.windowWidth, res.windowHeight, dpr);
            }
          } catch (e) { recordError('renderer.resize', e); }
          if (OH) OH.resize(res.windowWidth, res.windowHeight);
          if (ui) {
            let nsTop = diag.info.safeTop;
            let nsBottom = diag.info.safeBottom;
            let nCap = diag.info.menuButton || null;
            try {
              const wi = env.getWindowInfo();
              if (wi && wi.safeArea) {
                nsTop = wi.safeArea.top;
                nsBottom = Math.max(0, wi.height - wi.safeArea.bottom);
              }
              if (wi) nCap = wi.menuButton || null;
            } catch (e) { /* 保留旧安全区 */ }
            diag.info.safeTop = nsTop;
            diag.info.safeBottom = nsBottom;
            diag.info.menuButton = nCap;
            try { ui.resize(res.windowWidth, res.windowHeight, nsTop, nsBottom, nCap); } catch (e) { recordError('ui.resize', e); }
          }
        });
      }
      let touch = null;
      const readTouch = function (e, preferChanged) {
        if (!e) return null;
        const ch = e.changedTouches && e.changedTouches.length ? e.changedTouches : null;
        const ts = e.touches && e.touches.length ? e.touches : null;
        const list = preferChanged ? (ch || ts) : (ts || ch);
        const t = list && list[0];
        if (!t) return null;
        return { id: t.identifier, x: +t.clientX || 0, y: +t.clientY || 0 };
      };
      if (typeof wx !== 'undefined' && typeof wx.onTouchStart === 'function') {
        wx.onTouchStart(function (e) {
          const p = readTouch(e, false);
          if (!p) return;
          if (audio) { try { audio.onInput(); audio.unlock(); } catch (err) { recordError('audio.unlock', err); } }
          touch = { id: p.id, x0: p.x, y0: p.y, x: p.x, y: p.y, moved: false, drag: false, t0: clock.now() };
          if (ui && typeof ui.handleDown === 'function') {
            try { touch.drag = !!ui.handleDown(p.x, p.y); } catch (err) { recordError('ui.down', err); }
          }
        });
      }
      if (typeof wx !== 'undefined' && typeof wx.onTouchMove === 'function') {
        wx.onTouchMove(function (e) {
          if (!touch) return;
          const p = readTouch(e, false);
          if (!p) return;
          touch.x = p.x;
          touch.y = p.y;
          if (audio) { try { audio.onInput(); } catch (err) { /* ignore */ } }
          if (touch.drag) {
            if (ui && typeof ui.handleMove === 'function') { try { ui.handleMove(p.x, p.y); } catch (err) { recordError('ui.drag', err); } }
            return;
          }
          const mdx = p.x - touch.x0;
          const mdy = p.y - touch.y0;
          if (Math.sqrt(mdx * mdx + mdy * mdy) > TAP_SLOP) touch.moved = true;
        });
      }
      const endTouch = function (e, cancelled) {
        if (!touch) return;
        const t = touch;
        touch = null;
        if (cancelled) return;
        const p = readTouch(e, true) || { x: t.x, y: t.y };
        if (t.drag) {
          if (ui && typeof ui.handleUp === 'function') { try { ui.handleUp(p.x, p.y); } catch (err) { recordError('ui.drop', err); } }
          return;
        }
        const dx = p.x - t.x0;
        const dy = p.y - t.y0;
        if (t.moved || Math.sqrt(dx * dx + dy * dy) > TAP_SLOP) {
          if (ui) { try { ui.handleSwipe(t.x0, t.y0, p.x, p.y); } catch (err) { recordError('ui.swipe', err); } }
          return;
        }
        if (clock.now() - t.t0 > TAP_MAX_MS) return;
        if (!ui) return;
        try { ui.handleTap(p.x, p.y); } catch (err) { recordError('ui.tap', err); }
      };
      if (typeof wx !== 'undefined' && typeof wx.onTouchEnd === 'function') {
        wx.onTouchEnd(function (e) { endTouch(e, false); });
      }
      if (typeof wx !== 'undefined' && typeof wx.onTouchCancel === 'function') {
        wx.onTouchCancel(function (e) { endTouch(e, true); });
      }
    } catch (e) { recordError('lifecycle', e); }
    diag.stage = 'running';
    last = clock.now();
    rafId = requestAnimationFrame(frame);
  }
}
module.exports = { start: start, VENUE_VERSION: VENUE_VERSION };

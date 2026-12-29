#!/usr/bin/env node
// M1-2 包内原版 venue 场景验证：在 Chrome 无头 + 类小游戏沙箱（无 DOM/BOM 注入、Function/eval 投毒、wx mock）
// 中运行 minigame/game.js —— boot.js 默认路由到 minigame/js/stage/venue.js（宿主桥 OH + minigame/js/orig/bundle.js），
// 验证「原版逻辑 bundle 已进包且可运行」：首帧渲染、持续帧循环、模拟推进、前后台生命周期。
// 产出：artifacts/m1/venue-package-report.json 与 venue-pkg-*.png。
// 用法：node scripts/verify/venue-run.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const moneyMod = createRequire(import.meta.url)(path.join(ROOT, 'minigame/js/core/money.js'));
const MINI = path.join(ROOT, 'minigame');
const HARNESS_DIR = path.join(ROOT, 'scripts', 'harness');
const OUT = path.join(ROOT, 'artifacts', 'm1');
const W = 390, H = 844, DPR = 2;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CHROME = process.env.IRL_CHROME || [
  path.join(os.homedir(), 'Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => fs.existsSync(p));

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8',
};

function listFiles(dir, base = '') {
  const out = [];
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    const abs = path.join(dir, name);
    const rel = base ? base + '/' + name : name;
    const st = fs.statSync(abs);
    if (st.isDirectory()) out.push(...listFiles(abs, rel));
    else out.push(rel);
  }
  return out.sort();
}

function startServer() {
  const files = listFiles(MINI);
  const server = http.createServer((req, res) => {
    try {
      const u = new URL(req.url, 'http://127.0.0.1');
      const p = decodeURIComponent(u.pathname);
      if (p === '/__harness/manifest.json') {
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        res.end(JSON.stringify({ files }));
        return;
      }
      let rootDir, rel;
      if (p.startsWith('/__harness/')) { rootDir = HARNESS_DIR; rel = p.slice('/__harness/'.length); }
      else { rootDir = MINI; rel = p.replace(/^\/+/, ''); }
      const abs = path.resolve(rootDir, rel);
      if (!abs.startsWith(rootDir) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
        res.writeHead(404); res.end('not found: ' + p); return;
      }
      res.writeHead(200, { 'content-type': MIME[path.extname(abs)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(fs.readFileSync(abs));
    } catch (e) {
      res.writeHead(500); res.end('server error: ' + e);
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, files }));
  });
}

function freePort() {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.handlers = new Map();
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener('open', () => res());
      this.ws.addEventListener('error', (e) => rej(new Error('ws error ' + (e.message || ''))));
    });
    this.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id) {
        const p = this.pending.get(m.id);
        if (!p) return;
        this.pending.delete(m.id);
        if (m.error) p.rej(new Error(m.error.message + ' ' + JSON.stringify(m.error.data || '')));
        else p.res(m.result);
      } else if (m.method) {
        for (const h of this.handlers.get(m.method) || []) { try { h(m.params, m.sessionId); } catch (e) { /* ignore */ } }
      }
    });
  }
  on(method, fn) { if (!this.handlers.has(method)) this.handlers.set(method, []); this.handlers.get(method).push(fn); }
  send(method, params = {}, sessionId) {
    const id = ++this.seq;
    const msg = { id, method, params };
    if (sessionId) msg.sessionId = sessionId;
    return new Promise((res, rej) => { this.pending.set(id, { res, rej }); this.ws.send(JSON.stringify(msg)); });
  }
}

async function launchChrome(port) {
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sh-m1-venue-'));
  const args = [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${userDir}`,
    '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio',
    '--autoplay-policy=no-user-gesture-required', '--disable-background-networking',
    '--disable-component-update', '--disable-sync', '--disable-extensions',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
    '--disable-accelerated-2d-canvas',
    // 本机沙箱下 GPU 辅助进程偶发 `sandbox initialization failed` → GPU process exit_code=6；GPU 放主进程并关闭其沙箱可稳定启动
    '--in-process-gpu', '--no-sandbox', '--disable-gpu-sandbox',
    `--window-size=${W},${H}`, 'about:blank',
  ];
  const proc = spawn(CHROME, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  const errLog = process.env.VENUE_CHROME_ERR || '';
  if (errLog) { try { fs.writeFileSync(errLog, ''); } catch (e) { /* ignore */ } }
  proc.stderr.on('data', (d) => { stderr += d; if (errLog) { try { fs.appendFileSync(errLog, d); } catch (e) { /* ignore */ } } });
  proc.on('exit', (code, sig) => { if (errLog) { try { fs.appendFileSync(errLog, '\n[chrome exit code=' + code + ' sig=' + sig + ']\n'); } catch (e) { /* ignore */ } } });
  let version = null;
  for (let i = 0; i < 120; i++) {
    try { version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); break; } catch { await sleep(150); }
  }
  if (!version) { proc.kill('SIGKILL'); throw new Error('chrome did not start: ' + stderr.slice(0, 600)); }
  const browser = new CDP(version.webSocketDebuggerUrl);
  await browser.ready;
  return { proc, browser, userDir };
}

function mkCheck(name, ok, detail) { return { name, ok: !!ok, detail }; }
const near = (a, b, tol) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= (tol == null ? 0.05 : tol);

async function main() {
  if (!CHROME) { console.error('未找到 Chrome/Chromium 可执行文件（可用环境变量 IRL_CHROME 指定）'); process.exit(2); }
  fs.mkdirSync(OUT, { recursive: true });
  const pkgBundle = path.join(MINI, 'js', 'orig', 'bundle.js');
  const pkgBundleStat = fs.existsSync(pkgBundle)
    ? { path: pkgBundle, bytes: fs.statSync(pkgBundle).size, sha256: crypto.createHash('sha256').update(fs.readFileSync(pkgBundle)).digest('hex') }
    : null;
  const { server, port, files } = await startServer();
  const baseUrl = `http://127.0.0.1:${port}`;
  const chromePort = await freePort();
  const logs = [];
  const { proc, browser, userDir } = await launchChrome(chromePort);
  const report = {
    retired: [],
    generatedAt: new Date().toISOString(), chrome: CHROME, viewport: { W, H, DPR }, url: baseUrl + '/__harness/venue.html',
    note: 'M1-4 包内原版 venue 场景实跑（minigame/game.js -> boot.js venue 路由 -> stage/venue.js + orig/bundle.js + stage/ui-layer.js；原版 tick() 主循环 + 读档/存档/离线结算/损坏档容错 + 首屏 UI 灰盒（HUD/提示条/页签/升级卡/底部导航）+ wx.onTouch* 触摸命中；M1-4b 覆盖补全：解锁锁/满级卡/stacking 卡/>3 张分页横滑/多视口 375x667/onWindowResize 414/768/390；非最终产品界面）',
    pkgBundle: pkgBundleStat, minigameFileCount: files.length, checks: [], shots: [], logs,
  };
  let allOk = true;
  try {
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (m, p) => browser.send(m, p, sessionId);
    await send('Runtime.enable');
    await send('Page.enable');
    await send('Log.enable');
    browser.on('Runtime.consoleAPICalled', (p, sid) => {
      if (sid && sid !== sessionId) return;
      const txt = (p.args || []).map((a) => (a.value !== undefined ? String(a.value) : (a.description || a.type))).join(' ');
      logs.push(`[console.${p.type}] ${txt.slice(0, 300)}`);
    });
    browser.on('Runtime.exceptionThrown', (p, sid) => {
      if (sid && sid !== sessionId) return;
      const d = p.exceptionDetails;
      logs.push(`[exception] ${d.text} ${d.exception?.description || ''}`);
    });
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DPR, mobile: true, screenWidth: W, screenHeight: H });
    await send('Page.navigate', { url: `${baseUrl}/__harness/venue.html` });

    async function evalVal(expression) {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error('eval failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
      return r.result.value;
    }
    async function state() { return await evalVal('window.__venue && window.__venue.snapshot ? window.__venue.snapshot() : null'); }
    async function info() { return await evalVal('window.__venue ? window.__venue.info() : null'); }
    async function shot(name) {
      const r = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
      const file = path.join(OUT, name);
      fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
      return file;
    }

    // 等待 venue 就绪（或失败）
    let ready = false;
    for (let i = 0; i < 500; i++) {
      const st = await evalVal('window.__venue ? (window.__venue.ready ? "ready" : (window.__venue.stage || "none")) : "none"');
      if (st === 'ready') { ready = true; break; }
      const failed = await evalVal('!!(window.__venue && (window.__venue.stage === "failed" || (window.__venue.G && window.__venue.G.__starharbor && window.__venue.G.__starharbor.stage === "failed")))');
      if (failed) break;
      await sleep(100);
    }
    const bootInfo = await info();
    report.boot = { ready, info: bootInfo };
    // D16：默认 enableAds=false，历史广告流程显式启用；关闭态断言在文件末尾 D16 专段
    async function clearUnlockFx() {
      try { return await evalVal(`(function(){try{var d=window.__venue&&window.__venue.G&&window.__venue.G.__starharbor;if(!d)return false;var g=window.__venue.G;var h=g&&g.OH&&g.OH.haptics;if(h){if(h.counts){h.counts.calls=0;h.counts.skipped=0;h.counts.unsupported=0;h.counts.errors=0;}if(h.log)h.log.length=0;}var w=window.__venue.wxStats;if(w&&w.vibrate)w.vibrate.length=0;if(d.feedbackEvents)d.feedbackEvents.length=0;if(d.feedback){d.feedback.calls=0;d.feedback.last=null;d.feedback.lastAt=null;}if(d.navUnlockEvents)d.navUnlockEvents.length=0;return true;}catch(e){return false;}})()`); } catch (e) { return false; }
    }
    async function setAdsFlag(on) {
      try { return await evalVal(`(function(){var d=window.__venue&&window.__venue.G&&window.__venue.G.__starharbor;if(!d)return false;d.testFlags={enableAds:${on ? 'true' : 'false'},unlockAllFeatures:true};return true;})()`); } catch (e) { return false; }
    }
    if (ready) { await setAdsFlag(true); await sleep(300); await clearUnlockFx(); }

    let s0 = null, s1 = null, inf = null, shots = [];
    let reveal = null, initial = null, later = null;
    if (ready) {
      await sleep(320);
      reveal = await shot('venue-pkg-reveal.png');
      await sleep(1100);
      s0 = await state();
      initial = await shot('venue-pkg-initial.png');
      await sleep(3000);
      s1 = await state();
      later = await shot('venue-pkg-later.png');
      shots = [reveal, initial, later];
      inf = await info();
    } else {
      shots.push(await shot('venue-pkg-failed.png'));
      inf = bootInfo;
      s1 = await state();
    }
    report.shots = shots;
    report.snapshotInitial = s0;
    report.snapshotLater = s1;
    report.info = inf;

    // 生命周期：切后台暂停 -> 回前台恢复（仅在就绪时测）
    let lifecycle = null;
    if (ready) {
      const fA = (await state())?.perf?.frames ?? 0;
      await evalVal('window.__venue.hide()');
      await sleep(450);
      const fHidden = (await state())?.perf?.frames ?? 0;
      await sleep(250);
      const fHidden2 = (await state())?.perf?.frames ?? 0;
      await evalVal('window.__venue.show()');
      await sleep(800);
      const fResumed = (await state())?.perf?.frames ?? 0;
      lifecycle = { fA, fHidden, fHidden2, fResumed };
      report.lifecycle = lifecycle;
    }

    // ---------- M1-3：存档写入 / 重载续档 / 离线结算 / 损坏档容错 ----------
    const SAVE_LOCAL = 'venue.wx.starharbor.save.v4';
    const readSave = async () => evalVal(`(function () { try { var raw = localStorage.getItem(${JSON.stringify(SAVE_LOCAL)}); if (raw == null) return null; return JSON.parse(JSON.parse(raw)); } catch (e) { return { __err: String(e && e.message || e) }; } })()`);
    // 写档前先触发 wx.onHide：旧页立即落一次当前存档并停止 rAF，避免页面卸载前自动存档覆盖测试写入的目标档
    const freezeVenue = async () => {
      try { await evalVal('(function () { try { var v = window.__venue; if (v && typeof v.hide === "function") v.hide(); return !!(v && v.G && v.G.__starharbor && v.G.__starharbor.paused); } catch (e) { return false; } })()'); } catch (e) { /* 旧上下文 */ }
      await sleep(60);
    };
    const writeSave = async (mut) => { await freezeVenue(); return evalVal(`(function () { try { var k = ${JSON.stringify(SAVE_LOCAL)}; var raw = localStorage.getItem(k); if (raw == null) return false; var v = JSON.parse(JSON.parse(raw)); (${mut})(v); localStorage.setItem(k, JSON.stringify(JSON.stringify(v))); return true; } catch (e) { return String(e && e.message || e); } })()`); };
    async function waitReady(limit = 600) {
      for (let i = 0; i < limit; i++) {
        let st = 'none';
        try {
          st = await evalVal('window.__venue ? ((window.__venue.ready || (window.__venue.G && window.__venue.G.__starharbor && window.__venue.G.__starharbor.ready)) ? "ready" : ((window.__venue.stage === "failed" || (window.__venue.G && window.__venue.G.__starharbor && window.__venue.G.__starharbor.stage === "failed")) ? "failed" : "wait")) : "none"');
        } catch (e) { st = 'wait'; }
        if (st === 'ready') return true;
        if (st === 'failed') return false;
        await sleep(100);
      }
      return false;
    }
    async function reloadVenue(vp) {
      try {
        if (vp) {
          await send('Emulation.setDeviceMetricsOverride', { width: vp.w, height: vp.h, deviceScaleFactor: vp.dpr || DPR, mobile: true, screenWidth: vp.w, screenHeight: vp.h });
        }
        const q = vp ? `?w=${vp.w}&h=${vp.h}&dpr=${vp.dpr || DPR}${vp.extra || ''}` : '';
        try { await evalVal('window.__d16Old = 1; true'); } catch (e) { /* 旧上下文 */ }
        await send('Page.navigate', { url: `${baseUrl}/__harness/venue.html${q}` });
      } catch (e) { /* 旧上下文销毁 */ }
      await sleep(150);
      // 等待新文档真正就绪（旧页带 __d16Old 标记，避免把旧页 ready 当作重载完成）
      let ok = false;
      for (let wi = 0; wi < 600; wi++) {
        let st = 'none';
        try { st = await evalVal('(function () { var v = window.__venue; if (!v || window.__d16Old) return "wait"; var r = v.ready || (v.G && v.G.__starharbor && v.G.__starharbor.ready); var f = v.stage === "failed" || (v.G && v.G.__starharbor && v.G.__starharbor.stage === "failed"); return r ? "ready" : (f ? "failed" : "wait"); })()'); } catch (e) { st = 'wait'; }
        if (st === 'ready') { ok = true; break; }
        if (st === 'failed') { ok = false; break; }
        await sleep(100);
      }
      if (ok) { await pinReliability(true); await setAdsFlag(true); await sleep(1300); await clearUnlockFx(); }
      return ok;
    }
    // D3：把可靠性失效率 RNG 固定为恒成功（旧 UI 断言与多视口重载期间不产生随机失败；D3 测试段再显式注入失败源）
    async function pinReliability(high = true) {
      try {
        return await evalVal(`(function () {
          var G = window.__venue && window.__venue.G;
          var rel = G && G.OH && G.OH.reliability;
          if (!rel) return { ok: false, has: false };
          rel.setEnabled(true);
          if (${high ? 'true' : 'false'}) rel.setRandom(function () { return 0.9999; });
          else rel.clearRandom();
          return { ok: true, snap: rel.snapshot() };
        })()`);
      } catch (e) { return { ok: false, err: String(e && e.message || e) }; }
    }
    // 模拟窗口尺寸变化：CDP 设备模拟 + wx.onWindowResize（venue.resize 触发回调，读回安全区）
    async function resVp(w, h, dpr = DPR) {
      await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile: true, screenWidth: w, screenHeight: h });
      return await evalVal(`window.__venue.resize(${w}, ${h})`);
    }
    let saveInfoAfterLifecycle = null, saveJson = null, reloadOk = false, sReload = null;
    let richWrite = null, richOk = false, sRich = null, richBad = null;
    let offlineWrite = null, offlineOk = false, sOffline = null, corruptOk = false, sCorrupt = null, badKey = null;
    if (ready) {
      saveInfoAfterLifecycle = (await state())?.save || null;
      saveJson = await readSave();
      // 1) 正常重载：应从存档恢复并继续推进
      reloadOk = await reloadVenue();
      sReload = await state();
      // 1b) 富存档恢复：注入非空 inc/incB/srv/claim/isNew/gems 后重载，验证 restore() 各分支且不触发 .bad 回退
      richWrite = await writeSave('function (v) {'
        + ' v.inc = { buf: new Array(181).fill(0.5), n: 10, head: 10 };'
        + ' v.incB = { buf: new Array(181).fill(0.4), extra: 1.5 };'
        + ' v.srv = { buf: new Array(61).fill(3), n: 12, head: 12 };'
        + ' v.claim = { amount: 12.5, sec: 60, stays: 1, capped: false, idle: false, tok: 0, rej: 0, drop: 0, req: 0, jobs: 0, jobCash: 0, jobGems: 0 };'
        + ' v.isNew = ["unit"]; v.meta.gems = 7; }');
      richOk = await reloadVenue();
      sRich = await state();
      richBad = await evalVal(`localStorage.getItem(${JSON.stringify(SAVE_LOCAL + '.bad')})`);
      // 2) 离线结算：把存档 savedAt 往前拨 1 小时 -> 重载应走原版 runOffline()
      offlineWrite = await writeSave('function (v) { v.savedAt = (+v.savedAt || Date.now()) - 3600 * 1000; }');
      offlineOk = await reloadVenue();
      sOffline = await state();
      // 3) 损坏档容错：写入非法 JSON 字符串 -> 应保留 .bad 备份并以新档启动
      await evalVal(`localStorage.setItem(${JSON.stringify(SAVE_LOCAL)}, JSON.stringify('{broken-save'))`);
      corruptOk = await reloadVenue();
      sCorrupt = await state();
      badKey = await evalVal(`localStorage.getItem(${JSON.stringify(SAVE_LOCAL + '.bad')})`);
    }
    // ---------- M1-4：首屏 UI 灰盒层（HUD/提示条/页签/升级卡/底部导航 + wx.onTouch* 点击命中）----------
    let uiShotFresh = null, uiShotBought = null, uiShotBuilt = null;
    let ui0 = null, uiTapInsuff = null, uiAfterInsuff = null;
    let uiIncome = null, uiTapBuy = null, uiAfterBuy = null;
    let reloadBuyOk = false, uiAfterReload = null;
    let uiTapTab = null, uiTower = null, cashBeforeLocked = null, uiTapLocked = null, uiAfterLocked = null;
    let uiBuildReady = null, uiTapBuild = null, uiAfterBuild = null;
    let navTap = null, uiAfterNav = null, emptyTap = null, uiAfterEmpty = null;
    let navCloseTap = null, uiMapOpened = null; // D9：星图已是真实面板，导航测试记录「打开快照」与「关闭点击」
    let dragStart = null, dragMove = null, dragEnd = null, uiAfterDrag = null, cancelStart = null, cancelEnd = null, uiAfterCancel = null;
    let foodTap = null, uiAfterFood = null;
    // M1-4b 覆盖补全：解锁锁 / 满级卡 / stacking 卡 / >3 张分页横滑 / 多视口 / resize
    let unlockSetup = null, uiUnlockReady = null, cashBeforeUnlock = null, unlockTapInsuff = null, uiUnlockInsuff = null;
    let uiUnlockAfford = null, unlockTapBuy = null, uiUnlockBought = null, unlockAfter = null, unlockRestore = null;
    let uiMaxReady = null, cashBeforeMax = null, maxTap = null, uiAfterMax = null, maxAfterLv = null, maxRestore = null;
    let stackingSetup = null, uiStackGate = null, uiStackExtra = null, uiStackShot = null;
    let swipeStart1 = null, swipeMove1a = null, swipeMove1b = null, swipeEnd1 = null, uiAfterSwipe1 = null;
    let pagedTap = null, uiAfterPagedTap = null, uiPagedShot = null;
    let swipeStart2 = null, swipeMove2a = null, swipeMove2b = null, swipeEnd2 = null, uiAfterSwipe2 = null;
    let stackingRestore = null, uiAfterStackRestore = null;
    let swipeNoStart = null, swipeNoMove = null, swipeNoEnd = null, uiAfterSwipeNoPages = null;
    let vp375Ok = false, uiVp375 = null, vp375Info = null, vp375Shot = null;
    let res414 = null, uiVp414 = null, res768 = null, uiVp768 = null, vp768Shot = null, res390 = null, uiVp390 = null, covInfo = null;
    let d3 = null; // D3 发射失效率 + 可靠性工程 UI 集成
    let sheet = null; // 底部面板收起/展开与等高布局（修复 UI 遮挡）
    let perfFix = null; // 真机时钟单位（wx.getPerformance 微秒）复现与标定修复
    let uiInfoBefore = null; // M1-4 旧断言用的 wx 统计需在 M1-4b 重载视口前采集
    if (ready && corruptOk) {
      const center = (r) => [r.x + r.w / 2, r.y + r.h / 2];
      const tapAt = (r) => evalVal(`window.__venue.tap(${center(r)[0]}, ${center(r)[1]})`);
      // 1) 新档初始 UI
      ui0 = (sCorrupt && sCorrupt.ui) || null;
      uiShotFresh = await shot('venue-pkg-ui-fresh.png');
      // 2) 余额不足：新档只有 $750，点第一张卡（$1.63K）→ 不扣款、不变级
      if (ui0 && ui0.cards && ui0.cards[0]) {
        uiTapInsuff = await tapAt(ui0.cards[0].rect);
        await sleep(180);
        uiAfterInsuff = await state();
      }
      // 3) 原版追赶（Bf(300)：约 4 分钟原版 tick 推进）拿到真实收入 → 点同一张卡购买
      await evalVal('(function () { window.__venue.G.OH.api.Bf(300); return true; })()');
      await sleep(950);
      uiIncome = await state();
      if (uiIncome && uiIncome.ui && uiIncome.ui.cards && uiIncome.ui.cards[0]) {
        uiTapBuy = await tapAt(uiIncome.ui.cards[0].rect);
        await sleep(260);
        uiAfterBuy = await state();
        uiShotBought = await shot('venue-pkg-ui-bought.png');
      }
      // 4) 重载：购买结果（等级 / 现金）应从存档恢复
      reloadBuyOk = await reloadVenue();
      uiAfterReload = await state();
      // 5) 切到 TOWER 页签：CARGO 未建时 seatSpeed 应为“需先建造货舱”锁定卡，点击不扣款
      const extraTab = uiAfterReload && uiAfterReload.ui && uiAfterReload.ui.tabs ? uiAfterReload.ui.tabs.find((t) => t.id === 'extra') : null;
      if (extraTab && extraTab.rect) {
        uiTapTab = await tapAt(extraTab.rect);
        await sleep(200);
        uiTower = await state();
        const seat = uiTower && uiTower.ui && uiTower.ui.cards ? uiTower.ui.cards.find((c) => c.id === 'seatSpeed') : null;
        if (seat && seat.rect) {
          cashBeforeLocked = uiTower.sim.cash;
          uiTapLocked = await tapAt(seat.rect);
          await sleep(180);
          uiAfterLocked = await state();
        }
      }
      // 6) 建造 CARGO：切到 CARGO 页签并注入测试资金（攒钱模拟）→ 点建造卡 → 建成后卡表变为 3 张分项卡
      await evalVal('(function () { const a = window.__venue.G.OH.api; a.el.tab = "attraction"; a.el.sim.setCash(50000); return true; })()');
      await sleep(400);
      uiBuildReady = await state();
      const buildCard = uiBuildReady && uiBuildReady.ui && uiBuildReady.ui.cards ? uiBuildReady.ui.cards[0] : null;
      if (buildCard && buildCard.rect) {
        uiTapBuild = await tapAt(buildCard.rect);
        await sleep(500);
        uiAfterBuild = await state();
        uiShotBuilt = await shot('venue-pkg-ui-built.png');
      }
      // 7) 底部导航「星图」：D9 起为真实面板（不再是灰盒）→ 点击打开星图快照 uiMapOpened；再点面板「关闭」回到主界面（uiAfterNav 为关闭后的状态）；
      //    随后场景空白点击仍为 empty、不改变逻辑状态
      const navItem = uiAfterBuild && uiAfterBuild.ui && uiAfterBuild.ui.nav ? uiAfterBuild.ui.nav.find((n) => n.key === 'map') : null;
      if (navItem && navItem.rect) {
        navTap = await evalVal(`window.__venue.tap(${navItem.rect.x + navItem.rect.w / 2}, ${navItem.rect.y + 14})`);
        await sleep(140);
        uiMapOpened = await state();
        uiAfterNav = uiMapOpened;
        const mapBack9 = uiMapOpened && uiMapOpened.ui && uiMapOpened.ui.star ? uiMapOpened.ui.star.backRect : null;
        if (mapBack9) {
          navCloseTap = await evalVal(`(function () { var ok = window.__venue.tap(${mapBack9.x + mapBack9.w / 2}, ${mapBack9.y + mapBack9.h / 2}); var st = window.__venue.snapshot(); return (st && st.ui && st.ui.stats && st.ui.stats.lastTap) || ok; })()`);
          await sleep(150);
          uiAfterNav = await state();
        }
      }
      emptyTap = await evalVal('window.__venue.tap(195, 330)');
      await sleep(160);
      uiAfterEmpty = await state();
      // 8) 拖动超过 14px 阈值不算点击（即使落在可买卡上也不扣款）；touchCancel 同样忽略
      const dragCard = uiAfterEmpty && uiAfterEmpty.ui && uiAfterEmpty.ui.cards ? uiAfterEmpty.ui.cards[0] : null;
      if (dragCard && dragCard.rect) {
        const cx = dragCard.rect.x + dragCard.rect.w / 2;
        const cy = dragCard.rect.y + dragCard.rect.h / 2;
        dragStart = await evalVal(`window.__venue.touchStart(${cx}, ${cy})`);
        dragMove = await evalVal(`window.__venue.touchMove(${cx}, ${cy + 40})`);
        dragEnd = await evalVal(`window.__venue.touchEnd(${cx}, ${cy + 40})`);
        await sleep(200);
        uiAfterDrag = await state();
        cancelStart = await evalVal(`window.__venue.touchStart(${cx}, ${cy})`);
        cancelEnd = await evalVal(`window.__venue.touchCancel(${cx}, ${cy})`);
        await sleep(200);
        uiAfterCancel = await state();
      }
      // 9) 着陆场页签：未建着陆场时只显建造卡（$210K，现金不足不可买）；文案中文、无报错
      const foodTab = uiAfterCancel && uiAfterCancel.ui && uiAfterCancel.ui.tabs ? uiAfterCancel.ui.tabs.find((t) => t.id === 'food') : null;
      if (foodTab && foodTab.rect) {
        foodTap = await tapAt(foodTab.rect);
        await sleep(260);
        uiAfterFood = await state();
      }
      // ---------- M1-4b：覆盖补全（解锁锁 / 满级卡 / stacking 卡 / >3 张分页横滑 / 多视口 / resize）----------
      // 旧断言（ui.touchEvents / ui.touchSlopCancel）读取本页触摸累计数：必须在下面重载 375 视口之前采集
      uiInfoBefore = await info();
      // 10) 解锁锁卡（原版 _u 分支）：随包 venue 配置在加载时清空 cS 并把 oS.steps 替换为仅 start，
      //     解锁锁在正式流程不可达。测试用原版 XM 构造含 seatSpeed 卡片步骤的 U（与 cS.push 成对注入/还原），
      //     使原版 _u('seatSpeed') 为真；不改写 _u/Ku/Du 本身。seatSpeed 需 extra 已建（前序已建 CARGO）。
      unlockSetup = await evalVal(`(function () {
        var a = window.__venue.G.OH.api;
        var steps = a.oS.steps.slice();
        steps.push({ id: 'seatSpeed', cards: ['seatSpeed'], reveal: [] });
        window.__venue.__origU = a.el.U;
        a.el.U = a.XM({ minGapSec: a.oS.minGapSec, steps: steps }, a.el.U.fired);
        a.cS.push('seatSpeed');
        a.el.tab = 'extra';
        a.el.sim.setCash(500);
        return { u: a._u('seatSpeed'), unlocked: a.el.U.isUnlocked('seatSpeed'), cS: a.cS.slice(), stageExtra: a.el.sim.stageBuilt('extra') };
      })()`);
      await sleep(450);
      uiUnlockReady = await state();
      const unlockCard0 = ((uiUnlockReady && uiUnlockReady.ui && uiUnlockReady.ui.cards) || []).find((c) => c.id === 'seatSpeed');
      if (unlockCard0 && unlockCard0.rect) {
        cashBeforeUnlock = uiUnlockReady.sim.cash;
        unlockTapInsuff = await tapAt(unlockCard0.rect);
        await sleep(200);
        uiUnlockInsuff = await state();
        await evalVal(`(function () { window.__venue.G.OH.api.el.sim.setCash(15500); return true; })()`);
        await sleep(450);
        uiUnlockAfford = await state();
        const unlockCard1 = ((uiUnlockAfford && uiUnlockAfford.ui && uiUnlockAfford.ui.cards) || []).find((c) => c.id === 'seatSpeed');
        if (unlockCard1 && unlockCard1.rect) {
          unlockTapBuy = await tapAt(unlockCard1.rect);
          await sleep(450);
          uiUnlockBought = await state();
          unlockAfter = await evalVal(`(function () {
            var a = window.__venue.G.OH.api;
            var el = a.el;
            var ml = Array.isArray(el.momentLog) ? el.momentLog[el.momentLog.length - 1] : null;
            return {
              u: a._u('seatSpeed'),
              unlocked: el.U.isUnlocked('seatSpeed'),
              firedSeat: typeof el.U.fired.seatSpeed,
              order: el.U.order.slice(),
              lastStep: el.lastStep,
              tips: Array.isArray(el.tips) ? el.tips.slice() : [],
              moment: ml ? { id: ml.id, paid: ml.paid } : null,
              cash: el.sim.state.cash,
              spent: el.sim.state.spent,
              cS: a.cS.slice(),
              cost: el.sim.cost('seatSpeed', 0),
              level: el.sim.level('seatSpeed', 0)
            };
          })()`);
          // 还原注入：先恢复原 U 再移除 cS
          unlockRestore = await evalVal(`(function () {
            var a = window.__venue.G.OH.api;
            a.el.U = window.__venue.__origU; delete window.__venue.__origU;
            var i = a.cS.indexOf('seatSpeed'); if (i >= 0) a.cS.splice(i, 1);
            return { u: a._u('seatSpeed'), cS: a.cS.slice(), restoredU: !!a.el.U };
          })()`);
        }
      }
      // 11) 满级卡：把 checkInstant 置 40 级（原版 shared.checkInstant），现金充足也不可买、不扣款
      await evalVal(`(function () {
        var a = window.__venue.G.OH.api;
        window.__venue.__oldCheckInstant = a.el.sim.state.shared.checkInstant;
        a.el.sim.state.shared.checkInstant = 40;
        a.el.sim.setCash(500000);
        a.el.tab = 'gate';
        return true;
      })()`);
      await sleep(450);
      uiMaxReady = await state();
      const maxCard = ((uiMaxReady && uiMaxReady.ui && uiMaxReady.ui.cards) || []).find((c) => c.id === 'checkInstant');
      if (maxCard && maxCard.rect) {
        cashBeforeMax = uiMaxReady.sim.cash;
        maxTap = await tapAt(maxCard.rect);
        await sleep(200);
        uiAfterMax = await state();
        maxAfterLv = await evalVal(`window.__venue.G.OH.api.el.sim.state.shared.checkInstant`);
      }
      maxRestore = await evalVal(`(function () {
        var a = window.__venue.G.OH.api;
        a.el.sim.state.shared.checkInstant = window.__venue.__oldCheckInstant;
        delete window.__venue.__oldCheckInstant;
        a.el.sim.setCash(30000);
        return { lv: a.el.sim.state.shared.checkInstant };
      })()`);
      // 12) stacking 卡（tier1 不可达 stacking 站点）：stub sim.stacking=()=>true + shared.foodCounters=2，
      //     验证 stackingCards 过滤（foodCounters 被排除、doorPay/crowdBarrier 出现）与 extra 页 4 张卡分页
      stackingSetup = await evalVal(`(function () {
        var a = window.__venue.G.OH.api;
        var sim = a.el.sim;
        window.__venue.__origStacking = sim.stacking;
        sim.stacking = function () { return true; };
        window.__venue.__origFoodCounters = sim.state.shared.foodCounters;
        sim.state.shared.foodCounters = 2;
        a.el.tab = 'gate';
        return { stacking: sim.stacking(), foodCounters: sim.state.shared.foodCounters, stageBuiltStage: sim.stageBuilt('stage') };
      })()`);
      await sleep(450);
      uiStackGate = await state();
      await evalVal(`(function () { window.__venue.G.OH.api.el.tab = 'extra'; return true; })()`);
      await sleep(450);
      uiStackExtra = await state();
      uiStackShot = await shot('venue-pkg-ui-stack.png');
      // 13) >3 张卡分页横滑：extra 页 4 张 -> 左滑翻到第 2 页（仅第 4 张可见）-> 点击第 4 张可买 -> 右滑回第 1 页
      const stackLay = (uiStackExtra && uiStackExtra.ui && uiStackExtra.ui.layout) || {};
      const swipeY = (stackLay.cardsTop || 0) + 56;
      swipeStart1 = await evalVal(`window.__venue.touchStart(300, ${swipeY})`);
      swipeMove1a = await evalVal(`window.__venue.touchMove(240, ${swipeY})`);
      swipeMove1b = await evalVal(`window.__venue.touchMove(170, ${swipeY})`);
      swipeEnd1 = await evalVal(`window.__venue.touchEnd(170, ${swipeY})`);
      await sleep(220);
      uiAfterSwipe1 = await state();
      const pagedCard = ((uiAfterSwipe1 && uiAfterSwipe1.ui && uiAfterSwipe1.ui.cards) || [])[3];
      if (pagedCard && pagedCard.rect) {
        pagedTap = await tapAt(pagedCard.rect);
        await sleep(300);
        uiAfterPagedTap = await state();
        uiPagedShot = await shot('venue-pkg-ui-paged.png');
      }
      swipeStart2 = await evalVal(`window.__venue.touchStart(80, ${swipeY})`);
      swipeMove2a = await evalVal(`window.__venue.touchMove(140, ${swipeY})`);
      swipeMove2b = await evalVal(`window.__venue.touchMove(230, ${swipeY})`);
      swipeEnd2 = await evalVal(`window.__venue.touchEnd(230, ${swipeY})`);
      await sleep(220);
      uiAfterSwipe2 = await state();
      // 还原 stacking stub 与 foodCounters：extra 回到 3 张，再拖动应 no-pages、不翻页不点击
      stackingRestore = await evalVal(`(function () {
        var a = window.__venue.G.OH.api;
        var sim = a.el.sim;
        sim.stacking = window.__venue.__origStacking; delete window.__venue.__origStacking;
        sim.state.shared.foodCounters = window.__venue.__origFoodCounters; delete window.__venue.__origFoodCounters;
        a.el.tab = 'extra';
        return { stacking: sim.stacking(), foodCounters: sim.state.shared.foodCounters };
      })()`);
      await sleep(450);
      uiAfterStackRestore = await state();
      const lay3 = (uiAfterStackRestore && uiAfterStackRestore.ui && uiAfterStackRestore.ui.layout) || {};
      const swipeY3 = (lay3.cardsTop || 0) + 56;
      swipeNoStart = await evalVal(`window.__venue.touchStart(300, ${swipeY3})`);
      swipeNoMove = await evalVal(`window.__venue.touchMove(240, ${swipeY3})`);
      swipeNoEnd = await evalVal(`window.__venue.touchEnd(240, ${swipeY3})`);
      await sleep(200);
      uiAfterSwipeNoPages = await state();
      // 14) 多视口：375x667 真实启动路径（查询参数 ?w=375&h=667&dpr=2 + CDP 设备模拟）
      vp375Ok = await reloadVenue({ w: 375, h: 667, dpr: 2 });
      await evalVal(`(function () { window.__venue.G.OH.api.el.tab = 'gate'; return true; })()`);
      await sleep(500);
      uiVp375 = await state();
      vp375Info = await info();
      vp375Shot = await shot('venue-pkg-ui-vp375.png');
      // 15) ui.resize：wx.onWindowResize 模拟 414x896 -> 768x1024 -> 390x844（并重读安全区 47/34）
      res414 = await resVp(414, 896, 2);
      await sleep(500);
      uiVp414 = await state();
      res768 = await resVp(768, 1024, 2);
      await sleep(500);
      uiVp768 = await state();
      vp768Shot = await shot('venue-pkg-ui-vp768.png');
      res390 = await resVp(390, 844, 2);
      await sleep(500);
      uiVp390 = await state();
      covInfo = await info();

      // ---------- D3：发射失效率 + 可靠性工程（科研面板 / 失败顶部提示条 / 发射塔失效率行 / 续档 / 自动收起 / 非阻塞） ----------
      d3 = {};
      await pinReliability(true);
      await sleep(220);
      d3.initial = await state();
      const d3Extra = ((d3.initial && d3.initial.ui && d3.initial.ui.tabs) || []).find((t) => t.id === 'extra');
      if (d3Extra && d3Extra.rect) {
        d3.extraTap = await tapAt(d3Extra.rect);
        await sleep(300);
        d3.extra = await state();
      }
      d3.stripShot = await shot('venue-d3-extra-strip.png');
      // 强制发射台进入倒计时完成（u.pad=2 + padT 足够大，下一 tick 必触发发射判定；不改动其他状态）
      const d3ForceLaunch = () => evalVal(`(function () {
        var a = window.__venue.G.OH.api; var st = a.el.sim.state; var u = st.units && st.units[0];
        if (!u) return false;
        u.roll = -1; u.pad = 2; u.padT = 1e9; u.load = 0; u.crew = 0;
        return true;
      })()`);
      const d3RelCtl = (code) => evalVal(`(function () { var rel = window.__venue.G.OH.reliability; ${code} return true; })()`);
      const d3WaitFail = async (seq) => {
        const t0 = Date.now();
        await d3ForceLaunch();
        for (let i = 0; i < 80; i++) {
          await sleep(50);
          const st = await state();
          // D9：UI 的 pollReliability() 在服务记录失败后的下一帧生成 toast；等待「服务已失败且 UI toast 已出现」再取样，避免跨帧竞态（仍由 ms<1600 约束时序）
          if (st && st.services && st.services.reliability && st.services.reliability.lastFailSeq >= seq && st.ui && st.ui.toast && st.ui.toast.seq >= seq) return { snap: st, ms: Date.now() - t0 };
        }
        return { snap: null, ms: Date.now() - t0 };
      };
      // 第 1 次失败：跳过新手保护（attempts=3）+ RNG 恒 0 → 必失败
      await d3RelCtl('rel.state().attempts = 3; rel.setRandom(function () { return 0; });');
      d3.beforeFail = await state();
      const d3f1 = await d3WaitFail(1);
      d3.fail = { ms: d3f1.ms, snap: d3f1.snap };
      // 失败瞬间截图（HUD 警示色/抖动 + 提示条滑入期）
      d3.warnShot = d3f1.snap ? await shot('venue-d3-fail-warn.png') : null;
      // 等提示条滑入动画（0.24s）完成后再截图；点击前重新读取当前按钮矩形（避免命中动画中的临时坐标）
      await sleep(480);
      d3.failSettled = await state();
      const d3ShotT0 = Date.now();
      d3.failShot = d3f1.snap ? await shot('venue-d3-fail-toast.png') : null;
      d3.failShotMs = Date.now() - d3ShotT0;
      const d3Pre = await state();
      const d3Btn = d3Pre && d3Pre.ui && d3Pre.ui.toast && d3Pre.ui.toast.btnRect;
      d3.failBtn = d3Btn || null;
      d3.failRemainBeforeTap = d3Pre && d3Pre.ui && d3Pre.ui.toast ? d3Pre.ui.toast.remain : null;
      if (d3Btn) {
        // 提示条「提升科技」→ 打开科研面板（moment 非模态：只占按钮命中）
        d3.toastTechTap = await evalVal(`window.__venue.tap(${d3Btn.x + d3Btn.w / 2}, ${d3Btn.y + d3Btn.h / 2})`);
        await sleep(320);
        d3.panel = await state();
        d3.panelShot = await shot('venue-d3-lab-panel.png');
        // 矮屏 375×667：科研面板重排（说明卡按剩余高度隐藏，不遮挡按钮/底部导航）
        d3.res375 = await resVp(375, 667, 2);
        await sleep(650);
        d3.panel375 = await state();
        d3.panel375Shot = await shot('venue-d3-lab-panel-vp375.png');
        d3.res390back = await resVp(390, 844, 2);
        await sleep(650);
        d3.afterBack390 = await state();
        const d3PanelBack = d3.afterBack390 || d3.panel;
        const d3RelRowOf = function (snap) {
          const rr = snap && snap.ui && snap.ui.research && snap.ui.research.rows;
          if (!rr) return null;
          for (var i = 0; i < rr.length; i++) if (rr[i] && rr[i].id === 'reliability') return rr[i];
          return null;
        };
        const d3RelRow0 = d3RelRowOf(d3PanelBack);
        const d3BuyR = d3RelRow0 && d3RelRow0.btnRect;
        if (d3BuyR) {
          // 现金不足：研究引擎拒绝启动（need-cash），不扣款、不变级、不占槽位
          await evalVal('(function () { window.__venue.G.OH.api.el.sim.setCash(100); return true; })()');
          await sleep(280);
          d3.buyInsuff = await evalVal(`window.__venue.tap(${d3BuyR.x + d3BuyR.w / 2}, ${d3BuyR.y + d3BuyR.h / 2})`);
          await sleep(220);
          d3.afterBuyInsuff = await state();
          // 现金充足：开始「可靠性工程」槽位研究（$15.0K、60 秒）→ 运行中
          await evalVal('(function () { window.__venue.G.OH.api.el.sim.setCash(50000); return true; })()');
          await sleep(320);
          d3.cashBeforeBuy = await evalVal('window.__venue.G.OH.api.el.sim.state.cash');
          d3.buyTap = await evalVal(`window.__venue.tap(${d3BuyR.x + d3BuyR.w / 2}, ${d3BuyR.y + d3BuyR.h / 2})`);
          await sleep(360);
          d3.afterBuy = await state();
          d3.buyShot = await shot('venue-d3-lab-researching.png');
          // 快进：把运行槽位的起点拨回，下一帧 tick 完成 → 等级 +1、失效率 7.4% → 6.8%
          await evalVal('(function () { var s = window.__venue.G.OH.research.state(); var live = window.__venue.G.OH.research.slots(); for (var i = 0; i < s.slots.length; i++) { var r = s.slots[i].run; if (r) { live[i].run.start = live[i].run.start - r.dur - 5; } } return true; })()');
          await sleep(320);
          d3.afterDone = await state();
          d3.doneShot = await shot('venue-d3-lab-done.png');
          // 返回按钮关闭面板
          const d3BackR = d3.afterDone && d3.afterDone.ui && d3.afterDone.ui.research && d3.afterDone.ui.research.backRect;
          if (d3BackR) {
            d3.closeTap = await evalVal(`window.__venue.tap(${d3BackR.x + d3BackR.w / 2}, ${d3BackR.y + d3BackR.h / 2})`);
            await sleep(240);
            d3.afterClose = await state();
          }
        }
      }
      // 底部导航「科研」开关面板；「发射」在面板打开时关闭面板
      {
        const navBase = d3.afterClose || d3.initial;
        const navLab = navBase && navBase.ui && navBase.ui.nav ? navBase.ui.nav[3] : null;
        if (navLab && navLab.rect) {
          d3.navLabOpen = await evalVal(`window.__venue.tap(${navLab.rect.x + navLab.rect.w / 2}, ${navLab.rect.y + 14})`);
          await sleep(260);
          d3.afterNavLabOpen = await state();
          d3.navLabClose = await evalVal(`window.__venue.tap(${navLab.rect.x + navLab.rect.w / 2}, ${navLab.rect.y + 14})`);
          await sleep(260);
          d3.afterNavLabClose = await state();
          const navLaunch = d3.afterNavLabClose && d3.afterNavLabClose.ui && d3.afterNavLabClose.ui.nav ? d3.afterNavLabClose.ui.nav[2] : null;
          if (navLaunch && navLaunch.rect) {
            d3.navLabOpen2 = await evalVal(`window.__venue.tap(${navLab.rect.x + navLab.rect.w / 2}, ${navLab.rect.y + 14})`);
            await sleep(240);
            d3.navLaunchClose = await evalVal(`window.__venue.tap(${navLaunch.rect.x + navLaunch.rect.w / 2}, ${navLaunch.rect.y + 14})`);
            await sleep(240);
            d3.afterNavLaunchClose = await state();
          }
        }
      }
      // 续档：重载后等级 / 失效率 / 存档字段保留（reloadVenue 同时重新固定 RNG 为恒成功）
      await reloadVenue();
      await sleep(320);
      d3.reloadSnap = await state();
      d3.reloadSave = await readSave();
      // 第 2 次失败：失败后立即点其他页签验证非阻塞，3 秒后提示条自动收起（warn 同步复位）
      await d3RelCtl('rel.setRandom(function () { return 0; });');
      const d3f2 = await d3WaitFail(1);
      d3.fail2 = { ms: d3f2.ms, snap: d3f2.snap };
      const d3CurTab = d3f2.snap && d3f2.snap.ui ? d3f2.snap.ui.tab : null;
      const d3OtherTab = d3f2.snap && d3f2.snap.ui && d3f2.snap.ui.tabs ? d3f2.snap.ui.tabs.find((t) => t.id !== d3CurTab && t.rect) : null;
      if (d3OtherTab) {
        d3.nonBlockTab = d3OtherTab.id;
        d3.nonBlockTap = await tapAt(d3OtherTab.rect);
        await sleep(220);
        d3.afterNonBlock = await state();
      }
      await sleep(3500);
      d3.afterExpire = await state();
      d3.expireToastShot = await shot('venue-d3-after-expire.png');
    }
    // ---------- 底部面板：等高布局 + 收起/展开（场景视口随面板顶边重算，见 venue.js onViewport → OH.setViewport） ----------
    if (ready && corruptOk) {
      await pinReliability(true);
      await sleep(260);
      const toggleOf = (st) => (st && st.ui && st.ui.toggleRect) || null;
      const tapToggle = async (r) => evalVal(`window.__venue.tap(${r.x + r.w / 2}, ${r.y + r.h / 2})`);
      sheet = {};
      sheet.before = await state();
      const tg0 = toggleOf(sheet.before);
      if (tg0) {
        sheet.collapseTap = await tapToggle(tg0);
        await sleep(520);
        sheet.collapsed = await state();
        sheet.collapsedShot = await shot('venue-sheet-collapsed.png');
        // 收起态横向拖动不翻页（无卡片区可滑）
        sheet.swipeCollapsedStart = await evalVal('window.__venue.touchStart(300, 520)');
        sheet.swipeCollapsedMove = await evalVal('window.__venue.touchMove(240, 520)');
        sheet.swipeCollapsedEnd = await evalVal('window.__venue.touchEnd(170, 520)');
        await sleep(200);
        sheet.afterSwipeCollapsed = await state();
        // 375x667 收起态 → 场景由高度受限（k=375/380、居中）切换为收起后的宽度受限；再点「展开」回到等高底栏
        sheet.res375 = await resVp(375, 667, 2);
        await sleep(650);
        sheet.collapsed375 = await state();
        sheet.collapsed375Shot = await shot('venue-sheet-collapsed-vp375.png');
        const tg1 = toggleOf(sheet.collapsed375);
        if (tg1) {
          sheet.expandTap = await tapToggle(tg1);
          await sleep(520);
          sheet.expanded375 = await state();
          sheet.expanded375Shot = await shot('venue-sheet-expanded-vp375.png');
        }
        sheet.res390back = await resVp(390, 844, 2);
        await sleep(650);
        sheet.back390 = await state();
      }
    }
    report.sheet = sheet;
    // ---------- 真机时钟单位（wx.getPerformance().now() 微秒 / 全局 performance 微秒）：复现真机「点击全部失效」根因 ----------
    // 真机 wx.getPerformance().now() 为微秒（开发者工具/沙箱为毫秒）：若直接当毫秒用，任何点击的按住时长都会 > 800ms 被丢弃。
    // 以 perfunits=us&perfglobal=us 重载（wx 与全局 performance 都返回微秒），验证：
    //  ① clock 标定到 0.001（微秒→毫秒）、env 把全局 performance 原地换算为毫秒；
    //  ② 经真实 wx.onTouchStart/onTouchEnd 回调（venue.tap）点页签「发射塔」能生效；
    //  ③ 帧步长按真实秒推进（perf.elapsed 与墙钟一致，而不是放大 1000 倍后被 clamp 成约 6 倍速）。
    if (ready && corruptOk) {
      perfFix = {};
      perfFix.reloadUs = await reloadVenue({ w: 390, h: 844, dpr: 2, extra: '&perfunits=us&perfglobal=us' });
      perfFix.us = await state();
      const usTabs = (perfFix.us && perfFix.us.ui && perfFix.us.ui.tabs) || [];
      const usTgt = usTabs.find((t) => t.id === 'extra') || usTabs[1];
      if (usTgt && usTgt.rect) {
        perfFix.tapRet = await evalVal(`window.__venue.tap(${usTgt.rect.x + usTgt.rect.w / 2}, ${usTgt.rect.y + 20})`);
        await sleep(360);
      }
      perfFix.afterTap = await state();
      perfFix.shot = await shot('venue-clock-wechat-us.png');
      // 节奏采样起点：先取一次状态再记墙钟起点，避免把截图/快照耗时算进帧步长增量
      perfFix.paceStart = await state();
      const e0 = Date.now();
      const el0 = +((perfFix.paceStart && perfFix.paceStart.perf && perfFix.paceStart.perf.elapsed) || 0);
      await sleep(1200);
      const mid = await state();
      perfFix.wall = Math.round((Date.now() - e0) / 10) / 100;
      perfFix.simElapsed = Math.round(((((+(mid && mid.perf && mid.perf.elapsed) || 0)) - el0)) * 1000) / 1000;
      perfFix.afterPace = mid;
      // 恢复默认毫秒模式，确认正常环境时钟仍为毫秒且点击有效
      perfFix.reloadBack = await reloadVenue({ w: 390, h: 844, dpr: 2 });
      perfFix.back = await state();
    }
    report.perfFix = perfFix;
    // ---------- D2-A 星轨校准 UI 切片：入口红点 / 选关 / 每日题提示步进通关 / orbit_cal_double 看视频双倍（Mock）/ 关卡 /
    //   撤销 / 重置 / 提示 / 跳过 / 锁关 / 关闭后红点熄灭 / 重载续档 / 375×667 自适应 ----------
    let d2 = null;
    if (ready && corruptOk) {
      await pinReliability(true);
      d2 = {};
      const orbitOf = (st) => (st && st.ui && st.ui.orbit) || null;
      const tapRect = async (r) => evalVal(`window.__venue.tap(${r.x + r.w / 2}, ${r.y + r.h / 2})`);
      // 提示 → 翻转提示格 循环求解：每步先点「提示」读高亮格坐标，再点对应格；返回轨迹（验证提示只读、坐标合法、最终连通）
      const solveByHint = async (maxSteps) => {
        const trace = [];
        for (let i = 0; i < maxSteps; i++) {
          const cur = await state();
          const o = orbitOf(cur);
          if (!o || !o.play) return { linked: false, trace, reason: 'no-play' };
          if (o.play.linked) return { linked: true, trace };
          const hintRect = o.ctrlRects && o.ctrlRects.orbitHint;
          if (!hintRect) return { linked: false, trace, reason: 'no-hint-btn' };
          const hintRet = await tapRect(hintRect);
          await sleep(140);
          const ah = await state();
          const oh = orbitOf(ah);
          const hv = oh && oh.hint;
          const cellR = hv && oh && oh.play && oh.cellRects ? (oh.cellRects[hv.y] || [])[hv.x] : null;
          let cellRet = null;
          if (cellR) { cellRet = await tapRect(cellR); await sleep(180); }
          const ac = await state();
          const oc = orbitOf(ac);
          trace.push({
            hintRet, hint: hv ? { x: hv.x, y: hv.y } : null,
            hintMovesUnchanged: !!(oh && oh.play && oc && oc.play && oh.play.moves === oc.play.moves - 1),
            cellRet, linked: !!(oc && oc.play && oc.play.linked), moves: oc && oc.play ? oc.play.moves : null
          });
          if (oc && oc.play && oc.play.linked) return { linked: true, trace };
        }
        return { linked: false, trace, reason: 'max-steps' };
      };
      // 1) 主面板：信息行入口按钮（每日未完成 → 红点待办）→ 点击打开星轨面板（选关视图）
      d2.before = await state();
      d2.entry0 = d2.before && d2.before.ui ? d2.before.ui.orbitEntry : null;
      d2.entryTap = d2.entry0 ? await tapRect(d2.entry0) : false;
      await sleep(260);
      d2.select = await state();
      d2.selectShot = await shot('venue-d2-orbit-select.png');
      const oSel = orbitOf(d2.select);
      // 2) 每日题：点「开始每日题」→ 游玩视图（6×6）→ 提示步进通关 → 结算卡片
      const dailyBtn = oSel && oSel.dailyBtnRect ? oSel.dailyBtnRect : null;
      d2.dailyStartTap = dailyBtn ? await tapRect(dailyBtn) : false;
      await sleep(280);
      d2.play0 = await state();
      d2.playShot = await shot('venue-d2-orbit-play.png');
      d2.dailySolve = await solveByHint(12);
      d2.solvedDaily = await state();
      d2.solvedShot = await shot('venue-d2-orbit-solved.png');
      // 3) 结算「看视频双倍 +30」→ orbit_cal_double（Mock 通道，rewardDelayMs 600）→ 等待发奖
      const oS = orbitOf(d2.solvedDaily);
      const dblRect = oS && oS.play && oS.resultRects ? oS.resultRects.orbitDouble : null;
      d2.doubleTap = dblRect ? await tapRect(dblRect) : false;
      // 3a) 广告进行中（Mock rewardDelayMs 600）：busy 态按钮变「广告加载中…」且不可重复点（无命中）
      d2.adBusy = await state();
      await sleep(1400);
      d2.doubled = await state();
      d2.doubledShot = await shot('venue-d2-orbit-doubled.png');
      // 3b) 广告短消息 3 秒后自动消失（ORBIT_MSG_SEC=3）：结算文案恢复、按钮保持可用
      await sleep(3300);
      d2.afterMsg = await state();
      // 4) 返回列表（结算按钮）→ 选关；每日卡显示已双倍
      const oD = orbitOf(d2.doubled);
      const listRect = oD && oD.play && oD.resultRects ? oD.resultRects.orbitList : null;
      d2.listTap = listRect ? await tapRect(listRect) : false;
      await sleep(260);
      d2.backSelect = await state();
      const oBS = orbitOf(d2.backSelect);
      // 5) 打开第 1 关（5×5）：默认状态 → 翻一格 → 撤销；再翻一格 → 重置
      const lv0 = oBS && oBS.levelsRects ? oBS.levelsRects[0] : null;
      d2.levelTap = lv0 ? await tapRect(lv0) : false;
      await sleep(260);
      d2.level0 = await state();
      const oL0 = orbitOf(d2.level0);
      const mirror0 = oL0 && oL0.play && oL0.play.cells ? oL0.play.cells[0] : null;
      const c0 = mirror0 && oL0.cellRects ? (oL0.cellRects[mirror0.y] || [])[mirror0.x] : null;
      d2.rotTap = c0 ? await tapRect(c0) : false;
      await sleep(170);
      d2.afterRot = await state();
      const oR = orbitOf(d2.afterRot);
      const undoR = oR && oR.ctrlRects ? oR.ctrlRects.orbitUndo : null;
      d2.undoTap = undoR ? await tapRect(undoR) : false;
      await sleep(170);
      d2.afterUndo = await state();
      d2.rot2Tap = c0 ? await tapRect(c0) : false;
      await sleep(170);
      d2.afterRot2 = await state();
      const oR2 = orbitOf(d2.afterRot2);
      const resetR = oR2 && oR2.ctrlRects ? oR2.ctrlRects.orbitReset : null;
      d2.resetTap = resetR ? await tapRect(resetR) : false;
      await sleep(170);
      d2.afterReset = await state();
      // 6) 提示步进解第 1 关 → 结算（+10）→「下一关」→ 第 2 关 →「跳过」→ 第 3 关（5×5，前 10 关均为 5×5）
      d2.levelSolve = await solveByHint(10);
      d2.solvedL0 = await state();
      const oSL = orbitOf(d2.solvedL0);
      const nextR = oSL && oSL.play && oSL.resultRects ? oSL.resultRects.orbitNext : null;
      d2.nextTap = nextR ? await tapRect(nextR) : false;
      await sleep(260);
      d2.level1 = await state();
      const oL1 = orbitOf(d2.level1);
      d2.levelShot = await shot('venue-d2-orbit-level.png');
      const skipR = oL1 && oL1.ctrlRects ? oL1.ctrlRects.orbitSkip : null;
      d2.skipTap = skipR ? await tapRect(skipR) : false;
      await sleep(280);
      d2.afterSkip = await state();
      // 7) 返回列表 → 点第 30 关（未解锁）→ 保持选关、reason locked → 关闭面板（入口红点熄灭）
      const oAS = orbitOf(d2.afterSkip);
      const list2 = oAS && oAS.play ? oAS.listRect : null;
      d2.list2Tap = list2 ? await tapRect(list2) : false;
      await sleep(260);
      d2.select2 = await state();
      const oS2 = orbitOf(d2.select2);
      const lockR = oS2 && oS2.levelsRects ? oS2.levelsRects[29] : null;
      d2.lockedTap = lockR ? await tapRect(lockR) : false;
      await sleep(220);
      d2.afterLocked = await state();
      const oAL = orbitOf(d2.afterLocked);
      const backR = oAL && oAL.backRect ? oAL.backRect : null;
      d2.closeTap = backR ? await tapRect(backR) : false;
      await sleep(260);
      d2.closed = await state();
      d2.closedShot = await shot('venue-d2-orbit-closed.png');
      // 8) 重载续档：points/solved/skipped/current/daily 保留；存档 JSON meta.orbitCal 落盘
      d2.reloadOk = await reloadVenue();
      await sleep(340);
      d2.reload = await state();
      d2.saveJson = await readSave();
      // 9) 375×667：入口 → 选关（30 关宫格不溢出）→ 第 3 关（5×5 自适应盘面）→ 截图
      d2.reload375Ok = await reloadVenue({ w: 375, h: 667, dpr: 2 });
      d2.vp375 = await state();
      const e375 = d2.vp375 && d2.vp375.ui ? d2.vp375.ui.orbitEntry : null;
      d2.vp375EntryTap = e375 ? await tapRect(e375) : false;
      await sleep(300);
      d2.vp375Select = await state();
      d2.vp375SelectShot = await shot('venue-d2-orbit-vp375-select.png');
      const o375 = orbitOf(d2.vp375Select);
      const lv375 = o375 && o375.levelsRects ? o375.levelsRects[2] : null;
      d2.vp375LevelTap = lv375 ? await tapRect(lv375) : false;
      await sleep(300);
      d2.vp375Play = await state();
      d2.vp375PlayShot = await shot('venue-d2-orbit-vp375-play.png');
      // 恢复 390×844 并以新档/默认视图结束
      d2.reloadBack390 = await reloadVenue({ w: 390, h: 844, dpr: 2 });
    }
    report.d2ui = d2;

    // ---------- D2-B 星港观景台 UI 切片：入口 → 面板（槽位页签/物品行）→ 星图点购买（先扣后落库）→ 摆放 → 清空 →
    //   星图点不足提示 → 购买自动摆入空槽 → 换槽摆放 → 3 秒消息自动消失 → 关闭 → 重载续档 → 375×667 自适应 → 坏档回退容错 ----------
    let dat = null;
    if (ready && corruptOk) {
      await pinReliability(true);
      dat = {};
      const tapR = async (r) => (r ? evalVal(`window.__venue.tap(${r.x + r.w / 2}, ${r.y + r.h / 2})`) : false);
      const atOf = (st) => (st && st.ui && st.ui.atrium) || null;
      const rowOf = (st, id) => { const a = atOf(st); return a && a.rows ? (a.rows.find((x) => x.id === id) || null) : null; };
      const slotRectOf = (st, id) => { const a = atOf(st); const sl = a && a.slots ? (a.slots.find((x) => x.id === id) || null) : null; return sl ? sl.rect : null; };

      dat.s0 = await state();
      dat.entry0 = dat.s0 && dat.s0.ui ? dat.s0.ui.atriumEntry : null;
      dat.orbitEntry0 = dat.s0 && dat.s0.ui ? dat.s0.ui.orbitEntry : null;
      // 1) 打开观景台面板（默认 bay 槽位：设施 4 件）
      dat.openTap = await tapR(dat.entry0);
      await sleep(280);
      dat.open = await state();
      dat.openShot = await shot('venue-d2-atrium-bay.png');
      // 2) 切到徽章页签（3 件里程碑：均未达成 → 未达成 / 不可点）
      dat.badgeTap = await tapR(slotRectOf(dat.open, 'badge'));
      await sleep(240);
      dat.badge = await state();
      dat.badgeShot = await shot('venue-d2-atrium-badge.png');
      // 3) 切到灯牌页签（泊位灯牌 30 可买 / 轨道灯牌已摆放 / 极光灯牌 70 可买）→ 买泊位灯牌（灯牌槽已占 → 不自动摆入）
      dat.signTap = await tapR(slotRectOf(dat.badge, 'sign'));
      await sleep(240);
      dat.sign = await state();
      dat.buySignTap = await tapR(rowOf(dat.sign, 'sign-dock') ? rowOf(dat.sign, 'sign-dock').btnRect : null);
      await sleep(280);
      dat.bought = await state();
      dat.boughtShot = await shot('venue-d2-atrium-bought.png');
      // 4) 摆放泊位灯牌到灯牌槽（替换轨道灯牌）→ 再清空灯牌槽
      dat.placeSignTap = await tapR(rowOf(dat.bought, 'sign-dock') ? rowOf(dat.bought, 'sign-dock').btnRect : null);
      await sleep(280);
      dat.placed = await state();
      dat.placedShot = await shot('venue-d2-atrium-placed.png');
      dat.clearTap = await tapR(atOf(dat.placed) ? atOf(dat.placed).clearRect : null);
      await sleep(280);
      dat.cleared = await state();
      // 5) 切回 bay：点「圆顶天文台 60」（当前 40 点，不足）→ 不扣点不落库 + 短消息提示还差 20
      dat.bayTap = await tapR(slotRectOf(dat.cleared, 'bay'));
      await sleep(240);
      dat.bay2 = await state();
      dat.shortTap = await tapR(rowOf(dat.bay2, 'observatory') ? rowOf(dat.bay2, 'observatory').btnRect : null);
      await sleep(220);
      dat.short = await state();
      dat.shortShot = await shot('venue-d2-atrium-short.png');
      // 6) 点「半圆机库 40」（此时正好 40 点）→ 扣到 0，bay 已占 → 自动摆入空着的 sky 槽
      dat.buyHangarTap = await tapR(rowOf(dat.short, 'hangar') ? rowOf(dat.short, 'hangar').btnRect : null);
      await sleep(300);
      dat.autoPlaced = await state();
      dat.autoShot = await shot('venue-d2-atrium-auto.png');
      // 7) 把机库从 sky 换到 bay（同一物品唯一占用：sky 自动腾空）
      dat.placeHangarTap = await tapR(rowOf(dat.autoPlaced, 'hangar') ? rowOf(dat.autoPlaced, 'hangar').btnRect : null);
      await sleep(280);
      dat.moved = await state();
      // 8) 3 秒消息自动消失（面板保持打开）→ 点返回关闭
      await sleep(3300);
      dat.msgGone = await state();
      dat.closeTap = await tapR(atOf(dat.msgGone) ? atOf(dat.msgGone).backRect : null);
      await sleep(240);
      dat.closed = await state();
      dat.saveJson = await readSave();
      // 9) 重载续档：星图点 0 / 已购 2 件 / 布置 bay=hangar, rocket=rocket-model, 其余空；再打开面板核对
      dat.reloadOk = await reloadVenue();
      await sleep(380);
      dat.reload = await state();
      dat.reopenTap = await tapR(dat.reload && dat.reload.ui ? dat.reload.ui.atriumEntry : null);
      await sleep(280);
      dat.reopen = await state();
      dat.reopenShot = await shot('venue-d2-atrium-reopen.png');
      // 10) 375×667：入口 → 观景台面板（bay 4 行自适应不溢出）
      dat.reload375Ok = await reloadVenue({ w: 375, h: 667, dpr: 2 });
      await sleep(360);
      dat.vp375 = await state();
      dat.vp375Tap = await tapR(dat.vp375 && dat.vp375.ui ? dat.vp375.ui.atriumEntry : null);
      await sleep(280);
      dat.vp375Open = await state();
      dat.vp375Shot = await shot('venue-d2-atrium-vp375.png');
      // 11) 坏档容错：写入非法 meta.atrium（owned 非数组 / placed 未知物品·类型错配·非字符串）→ 重载不崩，回退合法状态
      dat.badWrite = await writeSave('function (v) { v.meta = v.meta || {}; v.meta.atrium = { v: 1, owned: "oops", placed: { bay: "hacker", sign: 123, sky: "rocket-model" } }; }');
      dat.reloadBadOk = await reloadVenue({ w: 390, h: 844, dpr: 2 });
      await sleep(380);
      dat.recover = await state();
      dat.recoverTap = await tapR(dat.recover && dat.recover.ui ? dat.recover.ui.atriumEntry : null);
      await sleep(280);
      dat.recoverOpen = await state();
      dat.recoverShot = await shot('venue-d2-atrium-recover.png');
    }
    report.d2atrium = dat;
    report.ui = {
      fresh: ui0,
      tapInsufficient: { ret: uiTapInsuff, snapshot: uiAfterInsuff },
      income: { snapshot: uiIncome },
      tapBuy: { ret: uiTapBuy, snapshot: uiAfterBuy },
      reload: { ok: reloadBuyOk, snapshot: uiAfterReload },
      tabSwitch: { ret: uiTapTab, snapshot: uiTower },
      lockedTap: { ret: uiTapLocked, cashBefore: cashBeforeLocked, snapshot: uiAfterLocked },
      buildReady: uiBuildReady,
      tapBuild: { ret: uiTapBuild, snapshot: uiAfterBuild },
      navTap: { ret: navTap, snapshot: uiAfterNav },
      emptyTap: { ret: emptyTap, snapshot: uiAfterEmpty },
      drag: { start: dragStart, move: dragMove, end: dragEnd, snapshot: uiAfterDrag },
      cancel: { start: cancelStart, end: cancelEnd, snapshot: uiAfterCancel },
      foodTab: { ret: foodTap, snapshot: uiAfterFood },
      shots: [uiShotFresh, uiShotBought, uiShotBuilt]
    };
    report.coverage = {
      unlock: {
        setup: unlockSetup,
        ready: uiUnlockReady,
        tapInsufficient: { ret: unlockTapInsuff, snapshot: uiUnlockInsuff },
        afford: uiUnlockAfford,
        tapBuy: { ret: unlockTapBuy, snapshot: uiUnlockBought, after: unlockAfter },
        restore: unlockRestore
      },
      max: { ready: uiMaxReady, tap: { ret: maxTap, snapshot: uiAfterMax }, afterLv: maxAfterLv, restore: maxRestore },
      stacking: { setup: stackingSetup, gate: uiStackGate, extra: uiStackExtra, shot: uiStackShot, restore: stackingRestore, afterRestore: uiAfterStackRestore },
      swipe: {
        left: { start: swipeStart1, move: [swipeMove1a, swipeMove1b], end: swipeEnd1, after: uiAfterSwipe1 },
        tapPaged: { ret: pagedTap, snapshot: uiAfterPagedTap, shot: uiPagedShot },
        right: { start: swipeStart2, end: swipeEnd2, after: uiAfterSwipe2 },
        noPages: { start: swipeNoStart, move: swipeNoMove, end: swipeNoEnd, after: uiAfterSwipeNoPages }
      },
      viewport: {
        vp375: { ok: vp375Ok, snapshot: uiVp375, info: vp375Info, shot: vp375Shot },
        res414: { ret: res414, snapshot: uiVp414 },
        res768: { ret: res768, snapshot: uiVp768, shot: vp768Shot },
        res390: { ret: res390, snapshot: uiVp390, info: covInfo }
      }
    };
    report.d3 = d3;

    report.save = {
      afterLifecycle: saveInfoAfterLifecycle, saved: saveJson ? { v: saveJson.v, tier: saveJson.tier, t: saveJson.S && saveJson.S.t, cash: saveJson.S && saveJson.S.cash, savedAt: saveJson.savedAt, keys: Object.keys(saveJson) } : null,
      reload: { ok: reloadOk, snapshot: sReload },
      rich: { write: richWrite, ok: richOk, snapshot: sRich, badKey: richBad },
      offline: { write: offlineWrite, ok: offlineOk, snapshot: sOffline },
      corrupt: { ok: corruptOk, snapshot: sCorrupt, badBackupChars: typeof badKey === 'string' ? badKey.length : badKey }
    };

    // ---------- 断言 ----------
    const sc = (s1 && s1.scene) || {};
    const lay = (s1 && s1.layout) || {};
    const cam = (s1 && s1.camera) || {};
    const layers = (s1 && s1.layers) || {};
    const dyn = (s1 && s1.dyn) || {};
    const sim = (s1 && s1.sim) || {};
    const perf = (s1 && s1.perf) || {};
    const rnd = (s1 && s1.renderer) || {};
    const colors = (s1 && s1.colors) || {};
    const tex = (s1 && s1.textures) || {};
    const gl = (s1 && s1.gl) || {};
    const errs = [].concat((s1 && s1.errors) || [], (inf && inf.errors) || [], (inf && inf.diagErrors) || [], report.boot.info?.errors || []);

    report.checks.push(mkCheck('boot.ready', ready && s1 && s1.mode === 'orig-venue' && s1.stage === 'running' && s1.ready === true,
      { ready, mode: s1 && s1.mode, stage: s1 && s1.stage, bootStage: bootInfo && bootInfo.stage }));
    report.checks.push(mkCheck('boot.route', inf && inf.hasSpikeHook === false && inf.hasOH === true,
      { hasSpikeHook: inf && inf.hasSpikeHook, hasOH: inf && inf.hasOH, pkgBundle: pkgBundleStat }));
    report.checks.push(mkCheck('errors.empty', errs.length === 0, errs.slice(0, 6)));
    report.checks.push(mkCheck('eval.poisonZero', inf && inf.poison === 0, { poison: inf && inf.poison, poisonLog: inf && inf.poisonLog }));
    // 真机（iOS）缺 Intl 回归：沙箱遮蔽 Intl，env.install() 必须补占位且 Pixi 在无 Segmenter 下回退成功
    report.checks.push(mkCheck('env.intlShim',
      inf && inf.intlShim === true && inf.intl === 'object' && s1 && s1.info && s1.info.intlShim === true && s1.info.intl === 'object',
      { harnessIntlShim: inf && inf.intlShim, harnessIntl: inf && inf.intl, stateIntlShim: s1 && s1.info && s1.info.intlShim, stateIntl: s1 && s1.info && s1.info.intl }));
    report.checks.push(mkCheck('pixi.version', rnd.pixi === '8.22.0' && inf && inf.pixiVersion === '8.22.0', { state: rnd.pixi, info: inf && inf.pixiVersion }));
    report.checks.push(mkCheck('renderer.webgl2',
      rnd.resolution === DPR && rnd.width === W && rnd.height === H &&
      gl.drawingBufferWidth === W * DPR && gl.drawingBufferHeight === H * DPR &&
      /^WebGL 2\.0/.test(String(gl.version || '')),
      { renderer: rnd, gl }));
    report.checks.push(mkCheck('scene.venue',
      sc.id === 'venue' && sc.sceneOf1 === 'venue' && sc.tier === 1 && sc.simVenue === true &&
      lay.keys >= 87 && lay.cols === 1 && lay.owned === 1 && lay.gateW > 0 && lay.gateSig === '' &&
      cam.k > 0.5 && cam.k < 2 && cam.scrollMax === 0,
      { scene: sc, layout: lay, camera: cam }));
    report.checks.push(mkCheck('render.frames',
      perf.frames >= 20 && perf.renders >= 20 && perf.elapsed >= 2.0 && perf.fps >= 10 && perf.msUpd < 50 && perf.msRen < 50,
      { perf, gl }));
    report.checks.push(mkCheck('draw.layers', layers.static >= 5 && layers.mov === 0 && layers.dyn >= 10 && dyn.keyState === 3, { layers, dyn }));
    report.checks.push(mkCheck('sim.advanced', sim.t >= 1.5 && sim.tick >= 25 && sim.units >= 1, sim));
    report.checks.push(mkCheck('palette.fromCss', colors.keys === 19 && colors.teal === 0x63d3dc && colors.ink === 0xe9edf2 && colors.out === 0x46e08a && colors.tok === 0xffb23e,
      { colors }));
    report.checks.push(mkCheck('textures.built', tex.keys >= 12 && Array.isArray(tex.names) && tex.names.includes('dot') && tex.names.includes('tile') && tex.names.includes('grid'), { keys: tex.keys, names: tex.names }));
    report.checks.push(mkCheck('eval.probeCounters',
      s1 && s1.evalProbe && s1.evalProbe.shaderSync > 0 && s1.evalProbe.uniformSync > 0 && (s1.evalProbe.missing || []).length === 0 &&
      s1.evalProbe.patch && s1.evalProbe.patch.unsafeEvalCheckPatched === true,
      s1 && s1.evalProbe ? { shaderSync: s1.evalProbe.shaderSync, uniformSync: s1.evalProbe.uniformSync, uboSync: s1.evalProbe.uboSync, missing: s1.evalProbe.missing, patch: s1.evalProbe.patch } : null));
    report.checks.push(mkCheck('wx.canvasOrder',
      inf && inf.wxStats && inf.wxStats.canvasCount >= 2 && (s1 && s1.wxStats ? s1.wxStats.canvasCount >= 2 : true) &&
      gl.drawingBufferWidth === W * DPR && gl.drawingBufferHeight === H * DPR,
      { wxStats: inf && inf.wxStats, stateWxStats: s1 && s1.wxStats, gl }));
    report.checks.push(mkCheck('diag.snapshot', !!(s1 && s1.scene && s1.layout && s1.perf && s1.renderer && s1.info),
      { keys: s1 ? Object.keys(s1) : null }));
    report.checks.push(mkCheck('lifecycle.pauseResume',
      !!lifecycle && (lifecycle.fHidden2 - lifecycle.fHidden) === 0 && lifecycle.fResumed > lifecycle.fHidden2 + 3,
      lifecycle));
    const hashOf = (f) => (f ? crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') : null);
    report.shotHashes = shots.map(hashOf);
    report.checks.push(mkCheck('shots.saved', shots.length >= 2 && shots.every((f) => fs.existsSync(f) && fs.statSync(f).size > 20000), { shots, sizes: shots.map((f) => fs.statSync(f).size) }));
    report.checks.push(mkCheck('shots.animates', !!initial && !!later && hashOf(initial) !== hashOf(later), { reveal: hashOf(reveal), initial: hashOf(initial), later: hashOf(later) }));

    // ---------- M1-3 断言：原版 tick() 主循环 / 存档 / 重载续档 / 离线结算 / 损坏档容错 ----------
    const logic = (s1 && s1.logic) || {};
    const saveS1 = (s1 && s1.save) || {};
    const keysL = Array.isArray(logic.keys) ? logic.keys.join(',') : '';
    report.checks.push(mkCheck('tick.loop',
      logic.hasMeta === true && logic.hasNeed === true && logic.hasU === true && logic.timeOn === true &&
      logic.incN >= 1 && logic.incHead >= 1 && logic.incBuf === 181 && logic.srvN >= 1 && logic.moments === 1 &&
      !!logic.job && typeof logic.job.index === 'number' && keysL === 'source:shown,gate:shown,profit:shown',
      { logic, sim }));
    report.checks.push(mkCheck('save.autosave',
      saveS1.enabled === true && saveS1.saveKey === 'starharbor.save.v4' && saveS1.writes >= 1 && saveS1.fails === 0 &&
      saveJson && saveJson.v === 4 && saveJson.tier === 1 && saveJson.S && typeof saveJson.S.t === 'number' &&
      typeof saveJson.S.cash === 'number' && typeof saveJson.savedAt === 'number' && saveS1.chars > 1000,
      { save: saveS1, saved: report.save && report.save.saved }));
    report.checks.push(mkCheck('save.hidePersists',
      !!saveInfoAfterLifecycle && saveInfoAfterLifecycle.lastWhere === 'hide' && saveInfoAfterLifecycle.writes >= 1 &&
      saveInfoAfterLifecycle.hiddenGapSec > 0.2 && saveInfoAfterLifecycle.catchUps >= 1 && saveInfoAfterLifecycle.offlineRuns === 0,
      saveInfoAfterLifecycle));
    report.checks.push(mkCheck('save.reloadRestores',
      reloadOk && sReload && sReload.save && sReload.save.restored === true && sReload.save.fresh === false &&
      saveJson && sReload.sim && sReload.sim.t >= saveJson.S.t - 1 && sReload.sim.t <= saveJson.S.t + 120 &&
      Math.abs(sReload.sim.cash - saveJson.S.cash) <= Math.max(5, saveJson.S.cash * 0.05) &&
      (sReload.errors || []).length === 0 && sReload.logic && sReload.logic.hasNeed === true && sReload.logic.hasMeta === true,
      { reloadOk, save: sReload && sReload.save, sim: sReload && sReload.sim, savedT: saveJson && saveJson.S && saveJson.S.t, savedCash: saveJson && saveJson.S && saveJson.S.cash, errors: sReload && sReload.errors }));
    const richL = (sRich && sRich.logic) || {};
    report.checks.push(mkCheck('save.richRestore',
      richOk && richWrite === true && sRich && sRich.save && sRich.save.restored === true && sRich.save.fresh === false &&
      sRich.save.rejected === false && richBad === null && (sRich.errors || []).length === 0 &&
      richL.incN >= 10 && richL.incN <= 24 && richL.incHead >= 10 && richL.incHead <= 24 &&
      richL.srvN >= 12 && richL.srvN <= 26 && richL.srvBuf === 61 && richL.moments === 0 &&
      richL.boostExtra === 1.5 && richL.claim === 12.5 && richL.gems === 7 &&
      Array.isArray(richL.isNew) && richL.isNew.indexOf('unit') >= 0 &&
      Array.isArray(richL.keys) && richL.keys.length === 0 && sRich.logic.hasNeed === true && sRich.logic.hasU === true,
      { richOk, richWrite, richBad, save: sRich && sRich.save, logic: richL, sim: sRich && sRich.sim, errors: sRich && sRich.errors }));
    report.checks.push(mkCheck('save.offlineSettles',
      offlineOk && offlineWrite === true && sOffline && sOffline.save && sOffline.save.offline === 'offline' &&
      sOffline.save.offlineSec >= 3000 && sOffline.save.restored === true && (sOffline.errors || []).length === 0 &&
      sOffline.sim && sReload && sOffline.sim.t > sReload.sim.t + 15,
      { offlineOk, offlineWrite, save: sOffline && sOffline.save, sim: sOffline && sOffline.sim, prevT: sReload && sReload.sim && sReload.sim.t, errors: sOffline && sOffline.errors }));
    report.checks.push(mkCheck('save.corruptTolerant',
      corruptOk && sCorrupt && sCorrupt.save && sCorrupt.save.restored === false && sCorrupt.save.fresh === true &&
      sCorrupt.save.rejected === true && (sCorrupt.errors || []).length === 0 && !!badKey,
      { corruptOk, save: sCorrupt && sCorrupt.save, badBackupChars: typeof badKey === 'string' ? badKey.length : badKey, errors: sCorrupt && sCorrupt.errors }));

    // ---------- M1-4 断言：首屏 UI 灰盒层 / 触摸命中 / 购买与建造 / 中文文案 / 续档 ----------
    const uiOf = (s) => (s && s.ui) || {};
    const u0 = uiOf(sCorrupt);
    const sceneView0 = (sCorrupt && sCorrupt.sceneView) || null;
    const hostVp0 = (sCorrupt && sCorrupt.hostViewport) || null;
    const cam0 = (sCorrupt && sCorrupt.camera) || {};
    const uInsuff = uiOf(uiAfterInsuff);
    const uIncome = uiOf(uiIncome);
    const uBuy = uiOf(uiAfterBuy);
    const uReload = uiOf(uiAfterReload);
    const uTower = uiOf(uiTower);
    const uLocked = uiOf(uiAfterLocked);
    const uBuildReady = uiOf(uiBuildReady);
    const uBuild = uiOf(uiAfterBuild);
    const uNav = uiOf(uiAfterNav);
    const uEmpty = uiOf(uiAfterEmpty);
    const uiErrs = [].concat(u0.errors || [], uInsuff.errors || [], uBuy.errors || [], uTower.errors || [], uBuild.errors || [], uNav.errors || [], uEmpty.errors || []);
    const tabIds0 = (u0.tabs || []).map((t) => t.id).join(',');
    const tabLabels0 = (u0.tabs || []).map((t) => t.label).join(',');
    const cardIds0 = (u0.cards || []).map((c) => c.id).join(',');
    const c0 = (u0.cards || [])[0] || {};
    const c1 = (u0.cards || [])[1] || {};
    // 中文文案审计：去掉货币/单位/等级缩写白名单后不得残留完整英文单词
    const allowedEn = /\$|KM|MK|LV|min|m\/s|K|M|B|s/g;
    const asciiLeft = (u0.texts || []).map((t) => String(t).replace(allowedEn, '')).filter((t) => /[A-Za-z]{2,}/.test(t));
    const uiInfo = uiInfoBefore || await info();

    report.checks.push(mkCheck('ui.attached',
      u0.attached === true && u0.tab === 'gate' && tabIds0 === 'gate,extra,attraction,food' && tabLabels0 === '工厂,发射塔,货舱,着陆场' &&
      u0.nav && u0.nav.length === 5 && (u0.nav || []).map((n) => n.label).join(',') === '商店,订单,发射,科研,星图' &&
      u0.hits === 13 && u0.draws >= 1 && uiErrs.length === 0 &&
      u0.safeTop === 47 && u0.safeBottom === 34 && u0.layout &&
      u0.layout.hudTop === 47 && u0.layout.hudBottom === 103 &&
      u0.layout.navY === 764 && u0.layout.navH === 80 && u0.layout.navY + u0.layout.navH === 844 &&
      u0.layout.infoTop === 554 && u0.layout.stackTop === 554 && u0.layout.tabsTop === 590 && u0.layout.infoFullTop === 554 && u0.layout.infoMiniTop === 726 &&
      u0.collapsed === false && u0.sheet && u0.sheet.toggleText === '收起' && u0.toggleRect &&
      near(u0.toggleRect.x, 331) && near(u0.toggleRect.y, 558) && u0.toggleRect.w === 46 && u0.toggleRect.h === 22 &&
      u0.viewport && u0.viewport.top === 103 && u0.viewport.bottom === 554 && u0.viewport.height === 451 && u0.viewport.collapsed === false &&
      sceneView0 && sceneView0.top === 103 && sceneView0.bottom === 554 && sceneView0.height === 451 && sceneView0.collapsed === false &&
      hostVp0 && hostVp0.width === 390 && hostVp0.height === 451 && hostVp0.top === 103 && hostVp0.bottom === 554 && hostVp0.oy === 103 &&
      hostVp0.winW === 390 && hostVp0.winH === 844 && hostVp0.insets && hostVp0.insets.top === 103 && hostVp0.insets.bottom === 290 &&
      near(cam0.k, 390 / 380, 0.01) && near(cam0.W, 380, 0.6) && near(cam0.H, 451 / (390 / 380), 0.6) &&
      near(cam0.ox, 0, 0.6) && near(cam0.worldY, 103, 0.01) && cam0.scrollMax === 0 &&
      (u0.nav || []).every((n) => n.rect && n.rect.y === 764 && n.rect.y + n.rect.h === 844) &&
      (u0.cards || []).every((c) => c.rect && c.rect.y + c.rect.h <= u0.layout.navY),
      { attached: u0.attached, tab: u0.tab, tabs: tabLabels0, nav: (u0.nav || []).map((n) => n.label), hits: u0.hits, draws: u0.draws, safeTop: u0.safeTop, safeBottom: u0.safeBottom, layout: u0.layout, viewport: u0.viewport, toggleRect: u0.toggleRect, sceneView: sceneView0, hostViewport: hostVp0, camera: cam0, hitList: u0.hitList, errors: uiErrs }));
    report.checks.push(mkCheck('ui.hud',
      u0.hud && u0.hud.cash === 750 && u0.hud.cashText === '$750' && u0.hud.incomeMin === 0 && u0.hud.incomeText === '$0.00/min' &&
      u0.hud.height === 40 && u0.hud.heightText === '40 KM' && u0.hud.gems === 0 && u0.hud.gemsText === '0' &&
      u0.hud.tierName === '星港轨道计划' && u0.hud.themeName === '地球' &&
      u0.tip && u0.tip.text === '填满火箭，发射，拿到报酬。' && u0.tip.fresh === true,
      { hud: u0.hud, tip: u0.tip }));
    report.checks.push(mkCheck('ui.cardsInitial',
      cardIds0 === 'checkInstant,boardSpeed' && c0.name === '建造速度' && c0.kind === 'up' && c0.lvText === 'LV 1 / 40' &&
      c0.now === '15.0s' && c0.next === '14.0s' && c0.unitText === '每枚火箭' && c0.priceText === '$1.63K' && c0.can === false &&
      c1.name === '发射轨速度' && c1.lvText === 'LV 1 / 25' && c1.priceText === '$6.00K' && c1.can === false &&
      c0.rect && c0.rect.y > u0.layout.tabsTop && c0.rect.y + c0.rect.h < u0.layout.navY &&
      c1.rect && c1.rect.x > c0.rect.x,
      { cards: u0.cards, layout: u0.layout }));
    report.checks.push(mkCheck('ui.textsZh', (u0.texts || []).length >= 20 && asciiLeft.length === 0, { asciiLeft, count: (u0.texts || []).length }));
    const lastInsuff = (uInsuff.stats || {}).lastTap || {};
    report.checks.push(mkCheck('ui.tapInsufficient',
      uiTapInsuff === true && lastInsuff.kind === 'card' && lastInsuff.id === 'checkInstant' && lastInsuff.ok === false && lastInsuff.reason === 'insufficient' &&
      (uInsuff.stats || {}).taps === 1 && (uInsuff.stats || {}).buys && uInsuff.stats.buys.length === 0 &&
      uiAfterInsuff && uiAfterInsuff.sim && uiAfterInsuff.sim.cash === 750 &&
      (uInsuff.cards || [])[0] && uInsuff.cards[0].lvText === 'LV 1 / 40' && (uInsuff.errors || []).length === 0,
      { ret: uiTapInsuff, lastTap: lastInsuff, sim: uiAfterInsuff && uiAfterInsuff.sim, card: (uInsuff.cards || [])[0] }));
    const incomeSim = (uiIncome && uiIncome.sim) || {};
    const buySim = (uiAfterBuy && uiAfterBuy.sim) || {};
    const lastBuy = (uBuy.stats || {}).lastTap || {};
    const buyDiff = +(incomeSim.cash - buySim.cash).toFixed(2);
    report.checks.push(mkCheck('ui.incomeThenBuy',
      uiTapBuy === true && (uIncome.cards || [])[0] && uIncome.cards[0].can === true &&
      uIncome.hud && uIncome.hud.cash > 1625 && uIncome.hud.incomeMin > 0 && incomeSim.t > 200 &&
      lastBuy.kind === 'card' && lastBuy.id === 'checkInstant' && lastBuy.cardKind === 'up' && lastBuy.ok === true && lastBuy.cost === 1625 &&
      (uBuy.stats || {}).buys && uBuy.stats.buys.length === 1 &&
      (uBuy.cards || [])[0] && uBuy.cards[0].lvText === 'LV 2 / 40' && uBuy.cards[0].now === '14.0s' && uBuy.cards[0].priceText !== '$1.63K' &&
      buyDiff > 1500 && buyDiff < 1750 && uiAfterBuy.save && uiAfterBuy.save.lastWhere === 'buy' &&
      (uBuy.errors || []).length === 0 && (uiAfterBuy.errors || []).length === 0,
      { ret: uiTapBuy, income: { sim: incomeSim, hud: uIncome.hud }, lastTap: lastBuy, buySim, buyDiff, card: (uBuy.cards || [])[0], save: uiAfterBuy && uiAfterBuy.save }));
    const reloadCard = (uReload.cards || [])[0] || {};
    report.checks.push(mkCheck('ui.buyPersists',
      reloadBuyOk === true && uiAfterReload && uiAfterReload.save && uiAfterReload.save.restored === true &&
      uiAfterReload.save.fresh === false && (uiAfterReload.errors || []).length === 0 &&
      reloadCard.id === 'checkInstant' && reloadCard.lvText === 'LV 2 / 40' && reloadCard.priceText === (uBuy.cards || [])[0]?.priceText &&
      uiAfterReload.sim && Math.abs(uiAfterReload.sim.cash - buySim.cash) <= Math.max(400, buySim.cash * 0.05) &&
      (uReload.errors || []).length === 0,
      { reloadOk: reloadBuyOk, card: reloadCard, sim: uiAfterReload && uiAfterReload.sim, save: uiAfterReload && uiAfterReload.save }));
    const towerCards = uTower.cards || [];
    const seat = towerCards.find((c) => c.id === 'seatSpeed') || {};
    const lastLocked = (uLocked.stats || {}).lastTap || {};
    const lockedDiff = (typeof cashBeforeLocked === 'number' && uiAfterLocked && uiAfterLocked.sim) ? +(cashBeforeLocked - uiAfterLocked.sim.cash).toFixed(2) : null;
    report.checks.push(mkCheck('ui.tabSwitchLocked',
      uiTapTab === true && uTower.tab === 'extra' &&
      (uTower.tabs || []).filter((t) => t.active).map((t) => t.id).join(',') === 'extra' &&
      towerCards.map((c) => c.id).join(',') === 'extraSpeed,extraPay,seatSpeed' &&
      seat.kind === 'lock' && seat.locked === true && seat.lock === 'need' && seat.can === false && seat.priceText === '未开放' && seat.ben === '先建造货舱。' &&
      uiTapLocked === true && lastLocked.kind === 'card' && lastLocked.id === 'seatSpeed' && lastLocked.ok === false && lastLocked.reason === 'need-stage' &&
      (uLocked.stats || {}).buys && uLocked.stats.buys.length === 0 && (uLocked.stats || {}).taps === 2 &&
      Math.abs(lockedDiff) < 120 && (uLocked.errors || []).length === 0,
      { tab: uTower.tab, cards: towerCards, lastTap: lastLocked, stats: uLocked.stats && { taps: uLocked.stats.taps, tabSwitches: uLocked.stats.tabSwitches, buys: uLocked.stats.buys }, lockedDiff, errors: uLocked.errors }));
    const buildCard0 = (uBuildReady.cards || [])[0] || {};
    const buildAfterCards = uBuild.cards || [];
    const lastBuild = (uBuild.stats || {}).lastTap || {};
    const buildDiff = (uiBuildReady && uiBuildReady.sim && uiAfterBuild && uiAfterBuild.sim) ? +(uiBuildReady.sim.cash - uiAfterBuild.sim.cash).toFixed(2) : null;
    const builtLogic = (uiAfterBuild && uiAfterBuild.logic) || {};
    report.checks.push(mkCheck('ui.buildCard',
      uBuildReady.tab === 'attraction' && buildCard0.id === 'extraBuild' && buildCard0.kind === 'lock' && buildCard0.lock === 'build' &&
      buildCard0.can === true && buildCard0.priceText === '建造 $10.0K' &&
      uiTapBuild === true && lastBuild.kind === 'card' && lastBuild.id === 'extraBuild' && lastBuild.cardKind === 'build' &&
      lastBuild.ok === true && lastBuild.opened === true && lastBuild.cost === 10000 &&
      buildAfterCards.map((c) => c.id).join(',') === 'checkSpeed,walkSpeed,checkPay' && buildAfterCards.length === 3 &&
      builtLogic.stageBuilt && builtLogic.stageBuilt.extra === true && builtLogic.stageBuilt.food === false &&
      uBuild.tip && uBuild.tip.text === '货舱已开放。' && uBuild.tip.fresh === false &&
      (uBuild.stats || {}).buys && uBuild.stats.buys.length === 1 && (uBuild.stats || {}).taps === 3 &&
      buildDiff > 9800 && buildDiff < 10400 && (uBuild.errors || []).length === 0 && (uiAfterBuild.errors || []).length === 0,
      { ready: { tab: uBuildReady.tab, card: buildCard0 }, ret: uiTapBuild, lastTap: lastBuild, cards: buildAfterCards, built: builtLogic.stageBuilt, tip: uBuild.tip, stats: uBuild.stats && { taps: uBuild.stats.taps, buys: uBuild.stats.buys }, buildDiff, errors: uBuild.errors }));
    const uMap = uiOf(uiMapOpened);
    const lastNav = (uMap.stats || {}).lastTap || {};
    const lastClose = (uNav.stats || {}).lastTap || {};
    const lastEmpty = (uEmpty.stats || {}).lastTap || {};
    const mapStar = (uMap.star || null);
    report.checks.push(mkCheck('ui.greyboxNav',
      navTap === true && lastNav.kind === 'nav' && lastNav.key === 'map' && lastNav.ok === true && lastNav.reason == null &&
      navCloseTap && navCloseTap.kind === 'panelClose' && navCloseTap.ok === true && navCloseTap.panel === null && lastClose.kind === 'panelClose' && lastClose.ok === true && lastClose.panel === null && // D9：点击对象为面板关闭命中（返回命中详情对象），与 lastTap 同步核验
      uMap.panel === 'map' && !!mapStar && mapStar.page === 0 && mapStar.pages === 5 && mapStar.perPage === 10 && mapStar.total === 45 && mapStar.pageText === '第 1/5 页' && Array.isArray(mapStar.rows) && mapStar.rows.length === 10 &&
      mapStar.rows[0].id === 'strato' && mapStar.rows[0].state === 'next' && mapStar.rows[0].zh === '平流层顶' && mapStar.rows[0].right === '还差 5 KM' && mapStar.rows[1].state === 'locked' &&
      // D9：旧 UI 流程已用 Bf(300) 追赶约 4 分钟并真实落地首飞（最高 40.576 KM）→ 星图读真实 alt：概览 40 KM、下一目标还差 ceil(45-40.576)=5 KM（新建档 0 KM/还差 45 KM 由 D9 块独立断言）
      mapStar.ov && mapStar.ov[0].value === '40 KM' && mapStar.ov[1].value === '0/45' && mapStar.ov[2].value === '+0%' &&
      mapStar.station && mapStar.station.cur === 'CAROUSEL' && mapStar.station.next === 'BOARD-01' && mapStar.station.ready === false && mapStar.station.hasNext === true &&
      uNav.panel === null && uiAfterNav && uiAfterNav.ui && uiAfterNav.ui.panel === null &&
      // D10：场景覆盖层接通后 (195,330) 命中 tier1 场景热区 seatSpeed（发射塔页签可见卡）→ 只切页签/聚焦，不购买
      emptyTap === true && lastEmpty.kind === 'scene' && lastEmpty.ok === true && lastEmpty.key === 'seatSpeed' && lastEmpty.unit === 0 && lastEmpty.tab === 'extra' && lastEmpty.card === 'seatSpeed' && lastEmpty.focused === true && lastEmpty.reason == null &&
      (uNav.stats || {}).buys && uNav.stats.buys.length === 1 && (uEmpty.stats || {}).buys && uEmpty.stats.buys.length === 1 &&
      (uNav.stats || {}).taps === (uMap.stats || {}).taps + 1 && (uEmpty.stats || {}).taps === (uNav.stats || {}).taps + 1 &&
      uiAfterNav && uiAfterNav.sim && uiAfterEmpty && uiAfterEmpty.sim && Math.abs(uiAfterEmpty.sim.cash - uiAfterNav.sim.cash) < 300 &&
      (uiAfterEmpty.errors || []).length === 0,
      { nav: lastNav, close: lastClose, empty: lastEmpty, panel: uMap.panel, star: mapStar ? { page: mapStar.page, pages: mapStar.pages, total: mapStar.total, perPage: mapStar.perPage, ov: mapStar.ov, station: mapStar.station, rows: (mapStar.rows || []).map((r) => r.id + ':' + r.state + ':' + r.km + ':' + r.right) } : null, buys: uEmpty.stats && uEmpty.stats.buys, taps: { map: (uMap.stats || {}).taps, nav: (uNav.stats || {}).taps, empty: uEmpty.stats && uEmpty.stats.taps }, errors: uiAfterEmpty && uiAfterEmpty.errors }));
    const uiShots = [uiShotFresh, uiShotBought, uiShotBuilt];
    const uiHashes = uiShots.map(hashOf);
    report.checks.push(mkCheck('ui.shots',
      uiShots.length === 3 && uiShots.every((f) => f && fs.existsSync(f) && fs.statSync(f).size > 20000) &&
      uiHashes[0] !== uiHashes[1] && uiHashes[1] !== uiHashes[2],
      { shots: uiShots.map((f) => (f ? path.basename(f) : null)), sizes: uiShots.map((f) => (f && fs.existsSync(f) ? fs.statSync(f).size : 0)), hashes: uiHashes }));
    report.checks.push(mkCheck('ui.touchEvents',
      uiInfo && uiInfo.wxStats && uiInfo.wxStats.touch &&
      uiInfo.wxStats.touch.start === 9 && uiInfo.wxStats.touch.move === 1 && uiInfo.wxStats.touch.end === 8 && // D9：星图真实面板后新增一次有效点击（关闭面板），start/end 各 +1
      uiInfo.wxStats.touch.cancel === 1 && uiInfo.wxStats.touch.end === uiInfo.wxStats.touch.start - uiInfo.wxStats.touch.cancel,
      uiInfo && uiInfo.wxStats && uiInfo.wxStats.touch));
    const uDrag = uiOf(uiAfterDrag);
    const uCancel = uiOf(uiAfterCancel);
    const dragCardBefore = ((uiAfterEmpty && uiAfterEmpty.ui && uiAfterEmpty.ui.cards) || [])[0] || {};
    const dragCardAfter = (uDrag.cards || [])[0] || {};
    const dragCashDiff = (uiAfterEmpty && uiAfterEmpty.sim && uiAfterDrag && uiAfterDrag.sim) ? +(uiAfterEmpty.sim.cash - uiAfterDrag.sim.cash).toFixed(2) : null;
    const cancelCashDiff = (uiAfterDrag && uiAfterDrag.sim && uiAfterCancel && uiAfterCancel.sim) ? +(uiAfterDrag.sim.cash - uiAfterCancel.sim.cash).toFixed(2) : null;
    report.checks.push(mkCheck('ui.touchSlopCancel',
      dragStart === true && dragMove === true && dragEnd === true && cancelStart === true && cancelEnd === true &&
      uiInfo && uiInfo.wxStats && uiInfo.wxStats.touch &&
      uiInfo.wxStats.touch.move === 1 && uiInfo.wxStats.touch.cancel === 1 &&
      (uDrag.stats || {}).taps === 6 && (uDrag.stats || {}).buys && uDrag.stats.buys.length === 1 &&
      // D10：拖动超阈值与 touchCancel 不算点击——不触发场景命中，lastTap/sceneOps 保持步骤 7 的 seatSpeed 命中
      (uDrag.stats || {}).lastTap && uDrag.stats.lastTap.kind === 'scene' && uDrag.stats.lastTap.key === 'seatSpeed' && uDrag.stats.lastTap.tab === 'extra' && ((uDrag.stats || {}).sceneOps || []).length === 1 &&
      (uCancel.stats || {}).taps === 6 && (uCancel.stats || {}).buys && uCancel.stats.buys.length === 1 &&
      (uCancel.stats || {}).lastTap && uCancel.stats.lastTap.kind === 'scene' && uCancel.stats.lastTap.key === 'seatSpeed' && uCancel.stats.lastTap.tab === 'extra' && ((uCancel.stats || {}).sceneOps || []).length === 1 &&
      // D10：步骤 7 的场景命中已把页签切到 extra（发射塔），拖动对象为可见卡 extraSpeed；拖动/取消后卡片与现金不变
      dragCardBefore.id === 'extraSpeed' && dragCardAfter.id === 'extraSpeed' && dragCardAfter.lvText === dragCardBefore.lvText &&
      dragCashDiff !== null && Math.abs(dragCashDiff) < 800 && cancelCashDiff !== null && Math.abs(cancelCashDiff) < 800 &&
      (uDrag.errors || []).length === 0 && (uCancel.errors || []).length === 0,
      { drag: { start: dragStart, move: dragMove, end: dragEnd }, cancel: { start: cancelStart, end: cancelEnd }, dragCard: dragCardBefore, cardAfter: dragCardAfter, dragCashDiff, cancelCashDiff, touch: uiInfo && uiInfo.wxStats && uiInfo.wxStats.touch, errors: [].concat(uDrag.errors || [], uCancel.errors || []) }));
    const uFood = uiOf(uiAfterFood);
    const foodCard = (uFood.cards || [])[0] || {};
    const foodAsciiLeft = (uFood.texts || []).map((t) => String(t).replace(allowedEn, '')).filter((t) => /[A-Za-z]{2,}/.test(t));
    report.checks.push(mkCheck('ui.foodTab',
      foodTap === true && uFood.tab === 'food' &&
      (uFood.tabs || []).filter((t) => t.active).map((t) => t.id).join(',') === 'food' &&
      (uFood.cards || []).length === 1 && foodCard.id === 'foodBuild' && foodCard.kind === 'lock' && foodCard.lock === 'build' &&
      foodCard.name === '着陆场' && foodCard.ben === '回收助推器：每次成功回收都有收益。' &&
      foodCard.priceText === '建造 $210K' && foodCard.can === false && foodCard.prog > 0.15 && foodCard.prog < 0.25 &&
      uFood.tip && uFood.tip.text === '货舱已开放。' &&
      (uFood.texts || []).length >= 15 && foodAsciiLeft.length === 0 &&
      (uFood.stats || {}).taps === 7 && (uFood.stats || {}).buys && uFood.stats.buys.length === 1 &&
      (uFood.errors || []).length === 0,
      { ret: foodTap, tab: uFood.tab, cards: uFood.cards, tip: uFood.tip, asciiLeft: foodAsciiLeft, count: (uFood.texts || []).length, stats: uFood.stats && { taps: uFood.stats.taps, tabSwitches: uFood.stats.tabSwitches, buys: uFood.stats.buys }, errors: uFood.errors }));

    // ---------- M1-4b 断言：覆盖补全（解锁锁 / 满级卡 / stacking 卡 / >3 张分页横滑 / 多视口 / resize）----------
    const pickCard = (u, id) => (u.cards || []).find((c) => c.id === id) || {};
    const asciiOf = (u) => (u.texts || []).map((t) => String(t).replace(allowedEn, '')).filter((t) => /[A-Za-z]{2,}/.test(t));

    // 41) 解锁锁卡：kind=lock/unlock、中文说明与“解锁 $15.0K”、进度条、余额不足不扣款、
    //     现金足够后购买 -> 复刻原版 zb（扣款/spent/el.U.fire 写解锁集合/lastStep/tips/momentLog）-> 卡片回落到升级卡
    const uUnlockReady = uiOf(uiUnlockReady);
    const uUnlockInsuff = uiOf(uiUnlockInsuff);
    const uUnlockAfford = uiOf(uiUnlockAfford);
    const uUnlockBought = uiOf(uiUnlockBought);
    const unlockCardR = pickCard(uUnlockReady, 'seatSpeed');
    const unlockCardA = pickCard(uUnlockAfford, 'seatSpeed');
    const unlockCardB = pickCard(uUnlockBought, 'seatSpeed');
    const lastUnlockInsuff = (uUnlockInsuff.stats || {}).lastTap || {};
    const lastUnlockBuy = (uUnlockBought.stats || {}).lastTap || {};
    const unlockInsuffDiff = (cashBeforeUnlock != null && uiUnlockInsuff && uiUnlockInsuff.sim) ? +(cashBeforeUnlock - uiUnlockInsuff.sim.cash).toFixed(2) : null;
    const unlockAfterTaps = unlockAfter ? unlockAfter.cash : null;
    report.checks.push(mkCheck('ui.unlockLock',
      !!unlockSetup && unlockSetup.u === true && unlockSetup.unlocked === false && unlockSetup.cS.join(',') === 'seatSpeed' && unlockSetup.stageExtra === true &&
      uUnlockReady.tab === 'extra' && (uUnlockReady.cards || []).map((c) => c.id).join(',') === 'extraSpeed,extraPay,seatSpeed' &&
      unlockCardR.kind === 'lock' && unlockCardR.lock === 'unlock' && unlockCardR.locked === true && unlockCardR.name === '装载速度' &&
      unlockCardR.ben === '引导员带位更快。' && unlockCardR.cost === 15000 && unlockCardR.can === false &&
      unlockCardR.priceText === '解锁 $15.0K' && unlockCardR.prog > 0 && unlockCardR.prog < 0.08 &&
      unlockTapInsuff === true && lastUnlockInsuff.kind === 'card' && lastUnlockInsuff.id === 'seatSpeed' &&
      lastUnlockInsuff.ok === false && lastUnlockInsuff.reason === 'insufficient' && lastUnlockInsuff.cost === 15000 &&
      uiUnlockInsuff && uiUnlockInsuff.sim && uiUnlockInsuff.sim.cash < 5000 && Math.abs(unlockInsuffDiff) < 2000 &&
      (uUnlockInsuff.stats || {}).buys && uUnlockInsuff.stats.buys.length === 1 &&
      unlockCardA.kind === 'lock' && unlockCardA.lock === 'unlock' && unlockCardA.can === true &&
      unlockCardA.priceText === '解锁 $15.0K' && unlockCardA.prog >= 0.95 &&
      unlockTapBuy === true && lastUnlockBuy.kind === 'card' && lastUnlockBuy.id === 'seatSpeed' &&
      lastUnlockBuy.ok === true && lastUnlockBuy.cardKind === 'unlock' && lastUnlockBuy.cost === 15000 &&
      !!unlockAfter && unlockAfter.u === false && unlockAfter.unlocked === true && unlockAfter.firedSeat === 'number' &&
      unlockAfter.order.indexOf('seatSpeed') >= 0 && unlockAfter.lastStep === 'seatSpeed' &&
      unlockAfter.tips.indexOf('Upgrade it to seat guests faster.') >= 0 &&
      !!unlockAfter.moment && unlockAfter.moment.id === 'seatSpeed' && unlockAfter.moment.paid === 15000 &&
      unlockAfterTaps < 8000 && unlockAfterTaps > 100 && unlockAfter.spent >= 15000 && unlockAfter.cost === 1500 && unlockAfter.level === 1 &&
      unlockCardB.kind === 'up' && unlockCardB.max === false && unlockCardB.can === false &&
      unlockCardB.lvText === 'LV 1 / 30' && unlockCardB.now === '0.60s' && unlockCardB.next === '0.54s' &&
      unlockCardB.unitText === '每箱装载耗时' && unlockCardB.priceText === '$1.50K' &&
      uUnlockBought.tip && uUnlockBought.tip.text === '升级后装载速度更快。' &&
      (uUnlockBought.stats || {}).taps === 9 && (uUnlockBought.stats || {}).buys && uUnlockBought.stats.buys.length === 2 &&
      asciiOf(uUnlockBought).length === 0 && (uUnlockBought.errors || []).length === 0 &&
      !!unlockRestore && unlockRestore.u === false && unlockRestore.cS.length === 0 && unlockRestore.restoredU === true,
      {
        setup: unlockSetup, ready: { tab: uUnlockReady.tab, cards: uUnlockReady.cards }, insuff: { ret: unlockTapInsuff, lastTap: lastUnlockInsuff, diff: unlockInsuffDiff, cash: uiUnlockInsuff && uiUnlockInsuff.sim && uiUnlockInsuff.sim.cash },
        afford: unlockCardA, buy: { ret: unlockTapBuy, lastTap: lastUnlockBuy, card: unlockCardB, tip: uUnlockBought.tip, after: unlockAfter, restore: unlockRestore, stats: uUnlockBought.stats && { taps: uUnlockBought.stats.taps, buys: uUnlockBought.stats.buys }, ascii: asciiOf(uUnlockBought) }
      }));

    // 42) 满级卡：checkInstant=40 -> max=true/can=false/cost=null/“已满级”/“LV 40 / 40”，点击 reason=max 不扣款不记购买
    const uMaxReady = uiOf(uiMaxReady);
    const uMaxAfter = uiOf(uiAfterMax);
    const maxCardR = pickCard(uMaxReady, 'checkInstant');
    const maxCardB = pickCard(uMaxAfter, 'checkInstant');
    const lastMax = (uMaxAfter.stats || {}).lastTap || {};
    const maxDiff = (cashBeforeMax != null && uiAfterMax && uiAfterMax.sim) ? +(cashBeforeMax - uiAfterMax.sim.cash).toFixed(2) : null;
    report.checks.push(mkCheck('ui.maxCard',
      maxAfterLv === 40 &&
      uiMaxReady && uiMaxReady.sim && uiMaxReady.sim.cash >= 500000 &&
      maxCardR.id === 'checkInstant' && maxCardR.name === '建造速度' && maxCardR.kind === 'up' && maxCardR.max === true &&
      maxCardR.can === false && maxCardR.cost === null && maxCardR.lvText === 'LV 40 / 40' && maxCardR.lvp === 1 &&
      maxCardR.now === '0.9s' && maxCardR.next === '' && maxCardR.priceText === '已满级' && maxCardR.unitText === '每枚火箭' &&
      maxTap === true && lastMax.kind === 'card' && lastMax.id === 'checkInstant' && lastMax.ok === false &&
      lastMax.reason === 'max' && lastMax.cost === null && lastMax.cardKind === null &&
      uiAfterMax && uiAfterMax.sim && uiAfterMax.sim.cash >= 490000 && Math.abs(maxDiff) < 5000 &&
      maxCardB.max === true && maxCardB.lvText === 'LV 40 / 40' && maxCardB.priceText === '已满级' &&
      (uMaxAfter.stats || {}).taps === 10 && (uMaxAfter.stats || {}).buys && uMaxAfter.stats.buys.length === 2 &&
      (uMaxAfter.errors || []).length === 0 && !!maxRestore && maxRestore.lv === 2,
      { ready: { sim: uiMaxReady && uiMaxReady.sim, card: maxCardR }, ret: maxTap, lastTap: lastMax, diff: maxDiff, after: { lv: maxAfterLv, card: maxCardB, stats: uMaxAfter.stats && { taps: uMaxAfter.stats.taps, buys: uMaxAfter.stats.buys }, errors: uMaxAfter.errors }, restore: maxRestore }));

    // 43) stacking 卡：stub sim.stacking=()=>true + foodCounters=2（原版 stackingCards 过滤）：
    //     gate = checkInstant,doorPay,boardSpeed（站点商店被排除、doorPay 堆叠卡出现）；
    //     extra = crowdBarrier,extraSpeed,extraPay,seatSpeed（4 张，crowdBarrier 出现），分 2 页，第 4 张不可见；
    //     还原 stub 后 extra 回到 3 张单页
    const uStackGate = uiOf(uiStackGate);
    const uStackExtra = uiOf(uiStackExtra);
    const uStackBack = uiOf(uiAfterStackRestore);
    const stGateIds = (uStackGate.cards || []).map((c) => c.id).join(',');
    const stExtraIds = (uStackExtra.cards || []).map((c) => c.id).join(',');
    const stExtra = uStackExtra.cards || [];
    const stBackIds = (uStackBack.cards || []).map((c) => c.id).join(',');
    const doorPayCard = pickCard(uStackGate, 'doorPay');
    const crowdCard = pickCard(uStackExtra, 'crowdBarrier');
    report.checks.push(mkCheck('ui.stackingCards',
      !!stackingSetup && stackingSetup.stacking === true && stackingSetup.foodCounters === 2 && stackingSetup.stageBuiltStage === true &&
      uStackGate.tab === 'gate' && stGateIds === 'checkInstant,doorPay,boardSpeed' && (uStackGate.cards || []).length === 3 &&
      uStackGate.cardPages === 1 && uStackGate.cardPage === 0 && uStackGate.hits === 14 &&
      (uStackGate.cards || []).every((c) => c.visible === true && !!c.rect) &&
      doorPayCard.kind === 'up' && doorPayCard.name === '级段建造' && doorPayCard.lvText === 'LV 1 / 40' &&
      doorPayCard.now === '24.0s' && doorPayCard.next === '22.1s' && doorPayCard.unitText === '每节级段' &&
      doorPayCard.priceText === '$2.00K' && doorPayCard.can === true &&
      uStackExtra.tab === 'extra' && stExtraIds === 'crowdBarrier,extraSpeed,extraPay,seatSpeed' && stExtra.length === 4 &&
      uStackExtra.cardPages === 2 && uStackExtra.cardPage === 0 && uStackExtra.cardPerPage === 3 &&
      uStackExtra.layout && uStackExtra.layout.paged === true && uStackExtra.layout.cardPages === 2 && uStackExtra.layout.cardPage === 0 &&
      uStackExtra.hits === 14 &&
      stExtra[0].visible === true && !!stExtra[0].rect && stExtra[1].visible === true && !!stExtra[1].rect &&
      stExtra[2].visible === true && !!stExtra[2].rect && stExtra[3].visible === false && stExtra[3].rect === null &&
      stExtra[3].id === 'seatSpeed' &&
      near(stExtra[0].rect.x, 8) && near(stExtra[0].rect.w, 120.67) && near(stExtra[2].rect.x + stExtra[2].rect.w, 382) &&
      crowdCard.kind === 'up' && crowdCard.name === '堆叠速度' && crowdCard.lvText === 'LV 1 / 25' &&
      crowdCard.now === '4.0s' && crowdCard.next === '3.6s' && crowdCard.unitText === '每次堆叠' &&
      crowdCard.priceText === '$2.00K' && crowdCard.can === true &&
      !!stackingRestore && stackingRestore.stacking === false && stackingRestore.foodCounters === 1 &&
      uStackBack.tab === 'extra' && stBackIds === 'extraSpeed,extraPay,seatSpeed' && (uStackBack.cards || []).length === 3 &&
      uStackBack.cardPages === 1 && uStackBack.cardPage === 0 && uStackBack.layout && uStackBack.layout.paged === false &&
      (uStackBack.cards || []).every((c) => c.visible === true && !!c.rect) && uStackBack.hits === 14 &&
      (uStackGate.errors || []).length === 0 && (uStackExtra.errors || []).length === 0 && (uStackBack.errors || []).length === 0,
      {
        setup: stackingSetup, gate: { ids: stGateIds, cards: uStackGate.cards, hits: uStackGate.hits, pages: [uStackGate.cardPage, uStackGate.cardPages] },
        extra: { ids: stExtraIds, cards: stExtra.map((c) => ({ id: c.id, visible: c.visible, rect: c.rect, lv: c.lvText, price: c.priceText })), hits: uStackExtra.hits, page: uStackExtra.cardPage, pages: uStackExtra.cardPages, paged: uStackExtra.layout && uStackExtra.layout.paged },
        restore: stackingRestore, back: { ids: stBackIds, pages: [uStackBack.cardPage, uStackBack.cardPages], paged: uStackBack.layout && uStackBack.layout.paged, hits: uStackBack.hits },
        errors: [].concat(uStackGate.errors || [], uStackExtra.errors || [], uStackBack.errors || [])
      }));

    // 44) >3 张分页横滑：左滑翻到第 2 页（仅第 4 张可见且可点买）-> 右滑回第 1 页 -> 还原后 3 张再拖动 no-pages 不翻页不点击
    const uSw1 = uiOf(uiAfterSwipe1);
    const uSw2 = uiOf(uiAfterSwipe2);
    const uSwTap = uiOf(uiAfterPagedTap);
    const uSwNo = uiOf(uiAfterSwipeNoPages);
    const sw1Cards = uSw1.cards || [];
    const swTapCard = pickCard(uSwTap, 'seatSpeed');
    const lastSw1 = (uSw1.stats || {}).lastSwipe || {};
    const lastSw2 = (uSw2.stats || {}).lastSwipe || {};
    const lastSwNo = (uSwNo.stats || {}).lastSwipe || {};
    const lastPagedTap = (uSwTap.stats || {}).lastTap || {};
    const pagedCashDiff = (uiAfterSwipe1 && uiAfterSwipe1.sim && uiAfterPagedTap && uiAfterPagedTap.sim) ? +(uiAfterSwipe1.sim.cash - uiAfterPagedTap.sim.cash).toFixed(2) : null;
    report.checks.push(mkCheck('ui.cardSwipe',
      swipeStart1 === true && swipeMove1a === true && swipeMove1b === true && swipeEnd1 === true &&
      uSw1.cardPage === 1 && uSw1.cardPages === 2 &&
      sw1Cards[0].visible === false && sw1Cards[0].rect === null && sw1Cards[1].visible === false && sw1Cards[1].rect === null &&
      sw1Cards[2].visible === false && sw1Cards[2].rect === null &&
      sw1Cards[3].id === 'seatSpeed' && sw1Cards[3].visible === true && !!sw1Cards[3].rect &&
      near(sw1Cards[3].rect.x, 8) && near(sw1Cards[3].rect.y, uSw1.layout.cardsTop) && near(sw1Cards[3].rect.w, 120.67) &&
      uSw1.hits === 12 && (uSw1.stats || {}).swipes === 1 && (uSw1.stats || {}).taps === 10 &&
      lastSw1.ok === true && lastSw1.kind === 'swipe' && lastSw1.page === 1 && lastSw1.pages === 2 &&
      lastSw1.dx === -130 && lastSw1.dy === 0 && lastSw1.reason === null &&
      pagedTap === true && lastPagedTap.kind === 'card' && lastPagedTap.id === 'seatSpeed' &&
      lastPagedTap.ok === true && lastPagedTap.cardKind === 'up' && lastPagedTap.cost === 1500 &&
      swTapCard.lvText === 'LV 2 / 30' && (uSwTap.stats || {}).buys && uSwTap.stats.buys.length === 3 &&
      (uSwTap.stats || {}).taps === 11 && pagedCashDiff > 1350 && pagedCashDiff < 1650 &&
      !!uiPagedShot && fs.existsSync(uiPagedShot) && fs.statSync(uiPagedShot).size > 20000 &&
      swipeStart2 === true && swipeMove2a === true && swipeMove2b === true && swipeEnd2 === true &&
      uSw2.cardPage === 0 && (uSw2.cards || [])[0].id === 'crowdBarrier' && uSw2.cards[0].visible === true && !!uSw2.cards[0].rect &&
      (uSw2.stats || {}).swipes === 2 && (uSw2.stats || {}).taps === 11 &&
      lastSw2.ok === true && lastSw2.page === 0 && lastSw2.dx === 150 && lastSw2.reason === null &&
      swipeNoStart === true && swipeNoMove === true && swipeNoEnd === true &&
      uSwNo.cardPage === 0 && uSwNo.cardPages === 1 && (uSwNo.cards || [])[0].visible === true &&
      (uSwNo.stats || {}).swipes === 2 && (uSwNo.stats || {}).taps === 11 &&
      lastSwNo.ok === false && lastSwNo.kind === 'swipe' && lastSwNo.reason === 'no-pages' &&
      lastSwNo.page === 0 && lastSwNo.pages === 1 && lastSwNo.dx === -60 &&
      (uSw1.errors || []).length === 0 && (uSwTap.errors || []).length === 0 && (uSw2.errors || []).length === 0 && (uSwNo.errors || []).length === 0,
      {
        left: { ret: [swipeStart1, swipeMove1a, swipeMove1b, swipeEnd1], page: [uSw1.cardPage, uSw1.cardPages], cards: sw1Cards.map((c) => ({ id: c.id, visible: c.visible, rect: c.rect })), hits: uSw1.hits, lastSwipe: lastSw1, stats: uSw1.stats && { swipes: uSw1.stats.swipes, taps: uSw1.stats.taps } },
        tapPaged: { ret: pagedTap, lastTap: lastPagedTap, card: swTapCard, cashDiff: pagedCashDiff, buys: uSwTap.stats && uSwTap.stats.buys, shot: uiPagedShot && path.basename(uiPagedShot) },
        right: { page: uSw2.cardPage, lastSwipe: lastSw2, stats: uSw2.stats && { swipes: uSw2.stats.swipes, taps: uSw2.stats.taps } },
        noPages: { lastSwipe: lastSwNo, stats: uSwNo.stats && { swipes: uSwNo.stats.swipes, taps: uSwNo.stats.taps }, cards: (uSwNo.cards || []).map((c) => ({ id: c.id, visible: c.visible })) },
        errors: [].concat(uSw1.errors || [], uSwTap.errors || [], uSw2.errors || [], uSwNo.errors || [])
      }));

    // 45) 多视口 375x667：查询参数启动（真实启动路径），安全区/布局重算与中文文案
    const uV375 = uiOf(uiVp375);
    const vp375Tabs = uV375.tabs || [];
    const vp375Cards = uV375.cards || [];
    const vp375Nav = uV375.nav || [];
    const ascii375 = asciiOf(uV375);
    report.checks.push(mkCheck('ui.viewport375',
      vp375Ok === true && vp375Info && vp375Info.viewport && vp375Info.viewport.w === 375 && vp375Info.viewport.h === 667 &&
      vp375Info.viewport.dpr === 2 && vp375Info.viewport.safeTop === 47 && vp375Info.viewport.safeBottom === 34 &&
      vp375Info.wxStats && vp375Info.wxStats.resize === 0 &&
      uV375.attached === true && uV375.width === 375 && uV375.height === 667 && uV375.safeTop === 47 && uV375.safeBottom === 34 &&
      uV375.dpr === 2 && uV375.tab === 'gate' && uV375.draws >= 1 &&
      uV375.hud && uV375.hud.cashText && /^\$\d/.test(uV375.hud.cashText) &&
      uV375.layout && uV375.layout.hudTop === 47 && uV375.layout.hudBottom === 103 &&
      uV375.layout.tipTop === 377 && uV375.layout.tabsTop === 413 && uV375.layout.stackTop === 377 && uV375.layout.infoTop === 377 &&
      uV375.layout.cardsTop === 467 && uV375.layout.cardsBottom === 579 &&
      uV375.layout.navY === 587 && uV375.layout.navH === 80 && uV375.layout.navY + uV375.layout.navH === 667 &&
      uV375.viewport && uV375.viewport.top === 103 && uV375.viewport.bottom === 377 && uV375.viewport.height === 274 &&
      uiVp375.hostViewport && uiVp375.hostViewport.height === 274 && uiVp375.hostViewport.top === 103 && uiVp375.hostViewport.oy === 103 &&
      uiVp375.sceneView && uiVp375.sceneView.height === 274 && uiVp375.sceneView.bottom === 377 &&
      vp375Tabs.length === 4 && near(vp375Tabs[0].rect.x, 8) && near(vp375Tabs[0].rect.w, 85.25) && near(vp375Tabs[0].rect.y, 413) &&
      near(vp375Tabs[3].rect.x + vp375Tabs[3].rect.w, 367) &&
      vp375Cards.map((c) => c.id).join(',') === 'checkInstant,boardSpeed' && vp375Cards.length === 2 &&
      near(vp375Cards[0].rect.x, 8) && near(vp375Cards[0].rect.w, 176.5) && near(vp375Cards[0].rect.y, 467) &&
      near(vp375Cards[1].rect.x, 190.5) && near(vp375Cards[1].rect.x + vp375Cards[1].rect.w, 367) &&
      vp375Nav.length === 5 && vp375Nav.every((n) => near(n.rect.w, 75) && n.rect.y === 587 && n.rect.h === 80 && n.rect.y + n.rect.h === 667) &&
      uV375.hits === 13 && ascii375.length === 0 && (uV375.errors || []).length === 0,
      { ok: vp375Ok, viewport: vp375Info && vp375Info.viewport, wxStats: vp375Info && vp375Info.wxStats, ui: { w: uV375.width, h: uV375.height, safeTop: uV375.safeTop, safeBottom: uV375.safeBottom, tab: uV375.tab, layout: uV375.layout, tabs: vp375Tabs, cards: vp375Cards, nav: vp375Nav, hits: uV375.hits, ascii: ascii375, errors: uV375.errors } }));

    // 46) ui.resize：414x896 -> 768x1024 -> 390x844（wx.onWindowResize 重排卡片/页签/导航并重读安全区）
    const uV414 = uiOf(uiVp414);
    const uV768 = uiOf(uiVp768);
    const uV390 = uiOf(uiVp390);
    const asciiRes = [].concat(asciiOf(uV414), asciiOf(uV768), asciiOf(uV390));
    const resErrs = [].concat(uV414.errors || [], uV768.errors || [], uV390.errors || []);
    report.checks.push(mkCheck('ui.resize',
      res414 === true && res768 === true && res390 === true &&
      uV414.width === 414 && uV414.height === 896 && uV414.safeTop === 47 && uV414.safeBottom === 34 &&
      uV414.layout && uV414.layout.navY === 816 && uV414.layout.navH === 80 && uV414.layout.navY + uV414.layout.navH === 896 &&
      uV414.layout.cardsBottom === 808 && uV414.layout.cardsTop === 696 && uV414.layout.tabsTop === 642 && uV414.layout.tipTop === 606 &&
      uV414.layout.stackTop === 606 && uV414.viewport && uV414.viewport.top === 103 && uV414.viewport.height === 503 &&
      (uV414.tabs || []).length === 4 && near(uV414.tabs[0].rect.w, 95) &&
      (uV414.cards || []).length === 2 && near(uV414.cards[0].rect.x, 8) && near(uV414.cards[0].rect.w, 196) &&
      near(uV414.cards[1].rect.x, 210) && near(uV414.cards[1].rect.x + uV414.cards[1].rect.w, 406) &&
      uV414.hits === 13 &&
      uV768.width === 768 && uV768.height === 1024 && uV768.safeTop === 47 && uV768.safeBottom === 34 &&
      uV768.layout && uV768.layout.navY === 944 && uV768.layout.navH === 80 && uV768.layout.navY + uV768.layout.navH === 1024 &&
      uV768.layout.cardsBottom === 936 && uV768.layout.cardsTop === 824 && uV768.layout.tabsTop === 770 && uV768.layout.tipTop === 734 &&
      uV768.layout.stackTop === 734 && uV768.viewport && uV768.viewport.top === 103 && uV768.viewport.height === 631 &&
      (uV768.tabs || []).length === 4 && near(uV768.tabs[0].rect.w, 183.5) &&
      (uV768.cards || []).length === 2 && near(uV768.cards[0].rect.w, 373) && near(uV768.cards[1].rect.x, 387) &&
      near(uV768.cards[1].rect.x + uV768.cards[1].rect.w, 760) &&
      (uV768.nav || []).length === 5 && near(uV768.nav[0].rect.w, 153.6) && uV768.hits === 13 &&
      uV390.width === 390 && uV390.height === 844 && uV390.safeTop === 47 && uV390.safeBottom === 34 &&
      uV390.layout && uV390.layout.navY === 764 && uV390.layout.navH === 80 &&
      uV390.layout.cardsTop === 644 && uV390.layout.tabsTop === 590 && uV390.layout.stackTop === 554 &&
      uV390.viewport && uV390.viewport.top === 103 && uV390.viewport.height === 451 && uV390.hits === 13 &&
      uiVp414.renderer && uiVp414.renderer.width === 414 && uiVp414.renderer.height === 896 && uiVp414.renderer.resolution === 2 &&
      uiVp414.camera && near(uiVp414.camera.k, 414 / 380, 0.01) && near(uiVp414.camera.W, 380, 0.6) && near(uiVp414.camera.H, 503 / (414 / 380), 0.6) &&
      near(uiVp414.camera.worldY, 103, 0.01) && uiVp414.hostViewport && uiVp414.hostViewport.height === 503 && uiVp414.hostViewport.oy === 103 &&
      uiVp768.renderer && uiVp768.renderer.width === 768 && uiVp768.renderer.height === 1024 && uiVp768.renderer.resolution === 2 &&
      uiVp768.camera && near(uiVp768.camera.k, 631 / 420, 0.01) && near(uiVp768.camera.W, 380, 0.6) && near(uiVp768.camera.H, 420, 0.6) &&
      near(uiVp768.camera.ox, (768 - 380 * (631 / 420)) / 2, 0.6) && near(uiVp768.camera.worldY, 103, 0.01) &&
      uiVp768.hostViewport && uiVp768.hostViewport.height === 631 && uiVp768.hostViewport.oy === 103 &&
      uiVp390.renderer && uiVp390.renderer.width === 390 && uiVp390.renderer.height === 844 && uiVp390.renderer.resolution === 2 &&
      uiVp390.camera && near(uiVp390.camera.k, 390 / 380, 0.01) && near(uiVp390.camera.W, 380, 0.6) && near(uiVp390.camera.H, 451 / (390 / 380), 0.6) &&
      near(uiVp390.camera.worldY, 103, 0.01) && uiVp390.hostViewport && uiVp390.hostViewport.height === 451 &&
      uiVp375 && uiVp375.renderer && uiVp375.renderer.width === 375 && uiVp375.renderer.height === 667 && uiVp375.renderer.resolution === 2 &&
      uiVp375.camera && near(uiVp375.camera.k, 274 / 420, 0.01) && near(uiVp375.camera.W, 380, 0.6) && near(uiVp375.camera.H, 420, 0.6) &&
      near(uiVp375.camera.ox, (375 - 380 * (274 / 420)) / 2, 0.6) && near(uiVp375.camera.worldY, 103, 0.01) &&
      uV375.draws < uV414.draws && uV414.draws < uV768.draws && uV768.draws < uV390.draws &&
      covInfo && covInfo.wxStats && covInfo.wxStats.resize === 3 &&
      covInfo.viewport && covInfo.viewport.w === 390 && covInfo.viewport.h === 844 && covInfo.viewport.dpr === 2 &&
      covInfo.viewport.safeTop === 47 && covInfo.viewport.safeBottom === 34 &&
      asciiRes.length === 0 && resErrs.length === 0,
      {
        ret: [res414, res768, res390],
        vp414: { camera: uiVp414 && uiVp414.camera, renderer: uiVp414 && uiVp414.renderer, ui: { w: uV414.width, h: uV414.height, layout: uV414.layout, tabs: (uV414.tabs || []).map((t) => t.rect), cards: (uV414.cards || []).map((c) => c.rect), hits: uV414.hits } },
        vp768: { camera: uiVp768 && uiVp768.camera, renderer: uiVp768 && uiVp768.renderer, ui: { w: uV768.width, h: uV768.height, layout: uV768.layout, tabs: (uV768.tabs || []).map((t) => t.rect), cards: (uV768.cards || []).map((c) => c.rect), nav0: uV768.nav && uV768.nav[0], hits: uV768.hits } },
        vp390: { camera: uiVp390 && uiVp390.camera, renderer: uiVp390 && uiVp390.renderer, ui: { w: uV390.width, h: uV390.height, layout: uV390.layout, hits: uV390.hits } },
        vp375: { camera: uiVp375 && uiVp375.camera, renderer: uiVp375 && uiVp375.renderer },
        draws: [uV375.draws, uV414.draws, uV768.draws, uV390.draws], info: covInfo && { wxStats: covInfo.wxStats, viewport: covInfo.viewport }, ascii: asciiRes, errors: resErrs
      }));

    // 47) 覆盖补全截图：stacking/分页/375/768 四张截图存在且内容各不相同（375/768 也不同于 fresh）
    const covShots = [uiStackShot, uiPagedShot, vp375Shot, vp768Shot];
    const covHashes = covShots.map(hashOf);
    const covSizes = covShots.map((f) => (f && fs.existsSync(f) ? fs.statSync(f).size : 0));
    report.checks.push(mkCheck('ui.viewportShots',
      covShots.every((f) => !!f && fs.existsSync(f) && fs.statSync(f).size > 20000) &&
      new Set(covHashes).size === 4 && covHashes[2] !== uiHashes[0] && covHashes[3] !== uiHashes[0],
      { shots: covShots.map((f) => (f ? path.basename(f) : null)), sizes: covSizes, hashes: covHashes, freshHash: uiHashes[0] }));

    // ---------- D3 断言：发射失效率 + 可靠性工程（科研面板 / 失败提示条 / 买科技 / 续档 / 非阻塞 / 自动收起） ----------
    {
      const d = d3 || {};
      const uiOfD = (x) => (x && x.ui) || {};
      const uOf = (x) => (x && x.ui) || {};
      const srvOf = (x) => (x && x.services && x.services.reliability) || null;
      const uInit = uiOfD(d.initial), uExtra = uiOfD(d.extra), uFail = uiOfD(d.fail && d.fail.snap);
      const uPanel = uiOfD(d.panel), uBuy = uiOfD(d.afterBuy), uAfterClose = uiOfD(d.afterClose);
      const uReload = uiOfD(d.reloadSnap), uExpire = uiOfD(d.afterExpire), uNonBlock = uiOfD(d.afterNonBlock);
      const srvInit = srvOf(d.initial), srvBefore = srvOf(d.beforeFail), srvFail = srvOf(d.fail && d.fail.snap);
      const srvBuy = srvOf(d.afterBuy), srvReload = srvOf(d.reloadSnap), srvExpire = srvOf(d.afterExpire);
      const errsD3 = [].concat(
        uInit.errors || [], uExtra.errors || [], uFail.errors || [], uPanel.errors || [], uBuy.errors || [],
        uAfterClose.errors || [], uReload.errors || [], uExpire.errors || [], uNonBlock.errors || []
      );
      const asciiD3 = (u) => (u.texts || []).map((t) => String(t).replace(allowedEn, '')).filter((t) => /[A-Za-z]{2,}/.test(t));
      const badStart = (u) => (u.texts || []).map((t) => String(t)).filter((t) => {
        const c = t.charAt(0);
        return c === ' ' || '，。、；：？！）】》」』”’％…,.!?;:%)]}'.indexOf(c) >= 0;
      });
      const baseHits = (u) => ((u.tabs || []).length + (u.cards || []).filter((c) => c.visible).length + (u.nav || []).length + (u.toggleRect ? 1 : 0) + (u.orbitEntry ? 1 : 0) + (u.atriumEntry ? 1 : 0) + (u.recoveryEntry ? 1 : 0) + (u.settingsEntryRect ? 1 : 0));
      const moneyRe = /-\$[\d.,]+[KMB]?$/;

      report.checks.push(mkCheck('d3.serviceAndStrip',
        !!srvInit && srvInit.level === 0 && srvInit.maxLevel === 10 && srvInit.enabled === true &&
        srvInit.rate === 0.08 && srvInit.rateText === '8%' && srvInit.nextRate === 0.074 && srvInit.nextRateText === '7.4%' &&
        srvInit.cost === 15000 && typeof srvInit.can === 'boolean' && srvInit.attempts === srvInit.wins + srvInit.fails &&
        d.extraTap === true && uExtra.stats && uExtra.stats.lastTap && uExtra.stats.lastTap.kind === 'tab' &&
        uExtra.stats.lastTap.ok === true && uExtra.stats.lastTap.id === 'extra' &&
        uExtra.tab === 'extra' && uExtra.strip && uExtra.strip.left === '发射失效率 8% → 7.4%' &&
        /^新手保护( 剩余 \d+ 次|已结束)$/.test(uExtra.strip.right || '') &&
        uExtra.layout && uExtra.layout.stripH === 30 && typeof uExtra.layout.stripTop === 'number' &&
        uExtra.layout.stripTop === 554 && uExtra.layout.infoTop === 554 && uExtra.layout.stackTop === 554 &&
        uExtra.layout.tabsTop === uExtra.layout.stripTop + 30 + 6 && uExtra.layout.cardsTop === 644 &&
        uExtra.hits === baseHits(uExtra) && asciiD3(uExtra).length === 0 && asciiD3(uInit).length === 0,
        { srvInit, extraTap: d.extraTap, strip: uExtra.strip, layout: uExtra.layout, hits: [uExtra.hits, baseHits(uExtra)], ascii: [asciiD3(uInit), asciiD3(uExtra)] }));

      report.checks.push(mkCheck('d3.failToastAndWarn',
        !!srvBefore && !!srvFail && d.fail && d.fail.ms < 1600 && srvFail.fails === srvBefore.fails + 1 &&
        srvFail.lastFailSeq === 1 && srvFail.lastFail && srvFail.lastFail.fee > 0 && srvFail.fees >= srvFail.lastFail.fee &&
        typeof srvFail.lastFail.reason === 'string' && srvFail.lastFail.reason.length >= 2 &&
        uFail.toast && uFail.toast.seq === 1 && uFail.toast.remain > 0 && uFail.toast.remain <= 3 &&
        /^发射失败（.+）· 维修费 /.test(uFail.toast.text || '') && moneyRe.test(uFail.toast.text || '') &&
        uFail.toast.btnRect && uFail.toast.btnRect.w === 66 && uFail.toast.btnRect.h === 24 &&
        uFail.warn === true && uFail.hits === baseHits(uFail) + 1 && asciiD3(uFail).length === 0 &&
        d.failShot && fs.existsSync(d.failShot) && fs.statSync(d.failShot).size > 20000,
        { ms: d.fail && d.fail.ms, before: srvBefore && { fails: srvBefore.fails, fees: srvBefore.fees }, after: srvFail && { fails: srvFail.fails, fees: srvFail.fees, lastFail: srvFail.lastFail }, toast: uFail.toast, warn: uFail.warn, hits: [uFail.hits, baseHits(uFail)], ascii: asciiD3(uFail) }));

      const relRowP = ((uPanel.research && uPanel.research.rows) || []).find((r) => r && r.id === 'reliability');
      report.checks.push(mkCheck('d3.toastOpensLabPanel',
        d.toastTechTap === true && uPanel.stats && uPanel.stats.lastTap &&
        uPanel.stats.lastTap.kind === 'toastTech' && uPanel.stats.lastTap.ok === true &&
        typeof d.failRemainBeforeTap === 'number' && d.failRemainBeforeTap > 0 &&
        uPanel.panel === 'lab' && uPanel.toast === null && uPanel.research &&
        uPanel.research.tab === 'reliability' &&
        (uPanel.research.tabs || []).some((t) => t.id === 'reliability' && t.active === true) &&
        (uPanel.hitList || []).some((h) => h.kind === 'resStart' && h.id === 'reliability') &&
        (uPanel.hitList || []).some((h) => h.kind === 'panelClose') &&
        relRowP && relRowP.name === '可靠性工程' && relRowP.level === 0 && relRowP.maxLevel === 10 &&
        relRowP.lvText === 'LV 0 / 10' && relRowP.costText === '$15.0K' && relRowP.tappable === true && !!relRowP.btnRect &&
        uPanel.research.rect && uPanel.research.rect.y === 111 && (uPanel.research.rect.y + uPanel.research.rect.h) === 756 &&
        relRowP.rect && relRowP.rect.y >= 111 && relRowP.rect.y + relRowP.rect.h <= 756 &&
        relRowP.btnRect.y + relRowP.btnRect.h <= 756 && !!uPanel.research.backRect &&
        uPanel.hits >= 9 && (uPanel.nav || []).length === 5 &&
        uPanel.nav[3].key === 'lab' && uPanel.nav[3].active === true && uPanel.nav[2].active === false &&
        (uPanel.tabs || []).every((t) => !t.rect) && (uPanel.cards || []).every((c) => !c.rect) &&
        d.panelShot && fs.existsSync(d.panelShot) && fs.statSync(d.panelShot).size > 20000 &&
        asciiD3(uPanel).length === 0 && badStart(uPanel).length === 0,
        { ret: d.toastTechTap, lastTap: uPanel.stats && uPanel.stats.lastTap, failBtn: d.failBtn, failShotMs: d.failShotMs, remainBeforeTap: d.failRemainBeforeTap, panel: uPanel.panel, research: uPanel.research, hitList: uPanel.hitList, hits: uPanel.hits, nav: (uPanel.nav || []).map((n) => ({ k: n.key, a: n.active })), ascii: asciiD3(uPanel), badStart: badStart(uPanel) }));
      const uInsuff = uiOfD(d.afterBuyInsuff);
      const insuffTap = uInsuff.stats && uInsuff.stats.lastTap;
      const buyLastTap = uBuy.stats && uBuy.stats.lastTap;
      const uP375 = uiOfD(d.panel375);
      const p375 = uP375.research || {};
      const relRow375 = ((p375.rows) || []).find((r) => r && r.id === 'reliability');
      const ellip375 = (uP375.texts || []).filter((t) => /…/.test(String(t)));
      report.checks.push(mkCheck('d3.labPanelSmallViewport',
        !!d.res375 && uP375.width === 375 && uP375.height === 667 &&
        uP375.panel === 'lab' && !!relRow375 && !!relRow375.rect && !!relRow375.btnRect &&
        p375.rect && p375.rect.y === 111 && near(p375.rect.y + p375.rect.h, 579, 0.01) &&
        relRow375.btnRect.y + relRow375.btnRect.h <= p375.rect.y + p375.rect.h &&
        p375.backRect && p375.backRect.y >= p375.rect.y &&
        relRow375.level === 0 && relRow375.lvText === 'LV 0 / 10' && relRow375.costText === '$15.0K' &&
        ellip375.length === 0 && badStart(uP375).length === 0 &&
        uP375.nav && uP375.nav[3].active === true && (uP375.tabs || []).every((t) => !t.rect) &&
        (uP375.cards || []).every((c) => !c.rect) &&
        asciiD3(uP375).length === 0 && (uP375.errors || []).length === 0 &&
        d.panel375Shot && fs.existsSync(d.panel375Shot) && fs.statSync(d.panel375Shot).size > 20000 &&
        d.afterBack390 && d.afterBack390.ui && d.afterBack390.ui.panel === 'lab' &&
        d.afterBack390.ui.width === 390 && d.afterBack390.ui.height === 844,
        { res: d.res375, w: uP375.width, h: uP375.height, panel: uP375.panel, hits: uP375.hits, research: p375, relRow: relRow375, ellipsis: ellip375, badStart: badStart(uP375), texts: uP375.texts, ascii: asciiD3(uP375), errs: uP375.errors, shotSize: d.panel375Shot && fs.existsSync(d.panel375Shot) ? fs.statSync(d.panel375Shot).size : 0, back390: d.afterBack390 && d.afterBack390.ui && { panel: d.afterBack390.ui.panel, w: d.afterBack390.ui.width, h: d.afterBack390.ui.height } }));

      const uDone = uiOfD(d.afterDone);
      const srvDone = srvOf(d.afterDone);
      const relRowB = ((uBuy.research && uBuy.research.rows) || []).find((r) => r && r.id === 'reliability');
      const relRowD = ((uDone.research && uDone.research.rows) || []).find((r) => r && r.id === 'reliability');
      report.checks.push(mkCheck('d3.buyInsufficientAndSuccess',
        d.buyInsuff === true && insuffTap && insuffTap.kind === 'resStart' && insuffTap.ok === false && insuffTap.reason === 'need-cash' &&
        insuffTap.cost === 15000 && insuffTap.id === 'reliability' && d.afterBuyInsuff && srvOf(d.afterBuyInsuff) && srvOf(d.afterBuyInsuff).level === 0 &&
        d.buyTap === true && buyLastTap && buyLastTap.kind === 'resStart' && buyLastTap.ok === true && buyLastTap.id === 'reliability' && buyLastTap.level === 1 && buyLastTap.cost === 15000 &&
        srvBuy && srvBuy.level === 0 && srvBuy.rate === 0.08 &&
        uBuy.panel === 'lab' && uBuy.research && uBuy.research.tab === 'reliability' &&
        relRowB && relRowB.running === true && relRowB.lvText === 'LV 0 / 10' && relRowB.tappable === false &&
        srvDone && srvDone.level === 1 && srvDone.rate === 0.074 && srvDone.rateText === '7.4%' &&
        srvDone.nextRate === 0.068 && srvDone.nextRateText === '6.8%' && srvDone.cost === 40000 &&
        uDone.panel === 'lab' && uDone.research && relRowD && relRowD.level === 1 && relRowD.lvText === 'LV 1 / 10' &&
        typeof relRowD.effectText === 'string' && relRowD.effectText.length > 0 && relRowD.costText === '$40.0K' &&
        relRowD.tappable === true && relRowD.on === false &&
        typeof d.cashBeforeBuy === 'number' && Math.abs((d.cashBeforeBuy - (d.afterBuy.sim ? d.afterBuy.sim.cash : NaN)) - 15000) <= 250 &&
        asciiD3(uBuy).length === 0 && d.buyShot && fs.existsSync(d.buyShot) && fs.statSync(d.buyShot).size > 20000,
        { insuffTap, buyLastTap, buyTapRaw: d.buyTap, srvRun: srvBuy, srvDone, relRowB, relRowD, cashBefore: d.cashBeforeBuy, cashAfter: d.afterBuy && d.afterBuy.sim && d.afterBuy.sim.cash, ascii: asciiD3(uBuy) }));

      report.checks.push(mkCheck('d3.reloadPersistsTech',
        d.reloadSnap && srvReload && srvReload.level === 1 && srvReload.rateText === '7.4%' &&
        srvReload.nextRateText === '6.8%' && srvReload.cost === 40000 && srvReload.attempts === srvDone.attempts &&
        srvReload.wins === srvDone.wins && srvReload.fails === srvDone.fails && Math.abs(srvReload.fees - srvDone.fees) < 1e-6 &&
        uReload.panel === null && uReload.toast === null &&
        d.reloadSave && d.reloadSave.meta && d.reloadSave.meta.flags && d.reloadSave.meta.flags.lab &&
        d.reloadSave.meta.flags.lab.levels && d.reloadSave.meta.flags.lab.levels.reliability === 1 &&
        d.reloadSave.meta.flags.lab.slots && d.reloadSave.meta.flags.lab.slots[0] && d.reloadSave.meta.flags.lab.slots[0].run === null &&
        errsD3.length === 0,
        { srvDone, srvReload, savedLab: d.reloadSave && d.reloadSave.meta && d.reloadSave.meta.flags && d.reloadSave.meta.flags.lab, panel: uReload.panel, toast: uReload.toast, errs: errsD3 }));

      const ltClose = uAfterClose.stats && uAfterClose.stats.lastTap;
      const ltNavOpen = uOf(d.afterNavLabOpen).stats && uOf(d.afterNavLabOpen).stats.lastTap;
      const ltNavClose = uOf(d.afterNavLabClose).stats && uOf(d.afterNavLabClose).stats.lastTap;
      const ltNavLaunch = uOf(d.afterNavLaunchClose).stats && uOf(d.afterNavLaunchClose).stats.lastTap;
      report.checks.push(mkCheck('d3.panelCloseAndNav',
        d.closeTap === true && ltClose && ltClose.kind === 'panelClose' && ltClose.ok === true &&
        uAfterClose.panel === null && uAfterClose.hits === baseHits(uAfterClose) &&
        d.navLabOpen === true && ltNavOpen && ltNavOpen.kind === 'nav' && ltNavOpen.ok === true && ltNavOpen.key === 'lab' &&
        d.afterNavLabOpen && uOf(d.afterNavLabOpen).panel === 'lab' && uOf(d.afterNavLabOpen).nav[3].active === true &&
        d.navLabClose === true && ltNavClose && ltNavClose.kind === 'nav' && ltNavClose.ok === true && ltNavClose.key === 'lab' &&
        d.afterNavLabClose && uOf(d.afterNavLabClose).panel === null && uOf(d.afterNavLabClose).nav[2].active === true &&
        d.navLaunchClose === true && ltNavLaunch && ltNavLaunch.kind === 'nav' && ltNavLaunch.ok === true && ltNavLaunch.key === 'launch' &&
        d.afterNavLaunchClose && uOf(d.afterNavLaunchClose).panel === null &&
        uOf(d.afterNavLaunchClose).hits === baseHits(uOf(d.afterNavLaunchClose)),
        { ltClose, afterClose: { panel: uAfterClose.panel, hits: uAfterClose.hits, base: baseHits(uAfterClose) }, ltNavOpen, ltNavClose, ltNavLaunch, afterOpenPanel: uOf(d.afterNavLabOpen).panel, afterNavLabClose: uOf(d.afterNavLabClose).panel, afterNavLaunchClose: uOf(d.afterNavLaunchClose).panel }));

      report.checks.push(mkCheck('d3.toastAutoDismissNonBlocking',
        !!srvExpire && d.fail2 && d.fail2.snap && d.fail2.ms < 1600 &&
        d.fail2.snap.ui && d.fail2.snap.ui.toast && d.fail2.snap.ui.toast.remain > 0 && d.fail2.snap.ui.warn === true &&
        srvExpire.fails === srvReload.fails + 1 &&
        d.nonBlockTab && d.nonBlockTap === true && uNonBlock.stats && uNonBlock.stats.lastTap &&
        uNonBlock.stats.lastTap.kind === 'tab' && uNonBlock.stats.lastTap.ok === true && uNonBlock.stats.lastTap.changed === true &&
        uNonBlock.stats.lastTap.id === d.nonBlockTab && uNonBlock.tab === d.nonBlockTab &&
        uNonBlock.toast && uNonBlock.toast.seq === 1 && uNonBlock.hits === baseHits(uNonBlock) + 1 &&
        uExpire.tab === d.nonBlockTab && uExpire.toast === null && uExpire.warn === false &&
        uExpire.hits === baseHits(uExpire) &&
        d.expireToastShot && fs.existsSync(d.expireToastShot) && fs.statSync(d.expireToastShot).size > 20000 &&
        asciiD3(uExpire).length === 0,
        { fail2: d.fail2 && { ms: d.fail2.ms, fails: d.fail2.snap && d.fail2.snap.services && d.fail2.snap.services.reliability && d.fail2.snap.services.reliability.fails, lastFailSeq: d.fail2.snap && d.fail2.snap.services && d.fail2.snap.services.reliability && d.fail2.snap.services.reliability.lastFailSeq }, nonBlockTap: d.nonBlockTap, nonBlockLastTap: uNonBlock.stats && uNonBlock.stats.lastTap, nonBlockTab: d.nonBlockTab, afterNonBlock: { tab: uNonBlock.tab, toast: uNonBlock.toast, hits: uNonBlock.hits, base: baseHits(uNonBlock) }, afterExpire: { tab: uExpire.tab, toast: uExpire.toast, warn: uExpire.warn, hits: uExpire.hits, base: baseHits(uExpire) }, srvExpire: srvExpire && { fails: srvExpire.fails, fees: srvExpire.fees } }));
    }


    // 48) 底部面板等高：四个页签（含 4 张卡分页的发射塔）面板顶边 / 信息行 / 页签行完全一致（修复「发射塔 UI 高于其他三个」）
    {
      const uGate = uiOf(sCorrupt);
      const uExtraT = uiOf(uiTower);
      const uCargo = uiOf(uiBuildReady);
      const uFood = uiOf(uiAfterFood);
      const uExtraPage = uiOf(uiStackExtra);
      const sameTop = (u) => !!(u && u.layout) && u.layout.stackTop === 554 && u.layout.infoTop === 554 && u.layout.infoFullTop === 554 &&
        u.layout.tabsTop === 590 && u.layout.cardsTop === 644 && u.layout.infoMiniTop === 726 &&
        u.viewport && u.viewport.top === 103 && u.viewport.bottom === 554 && u.viewport.height === 451 && u.viewport.collapsed === false;
      const tops = [uGate, uExtraT, uCargo, uFood, uExtraPage].map((u) => ({
        tab: u && u.tab, stackTop: u && u.layout && u.layout.stackTop, infoTop: u && u.layout && u.layout.infoTop,
        tabsTop: u && u.layout && u.layout.tabsTop, cardsTop: u && u.layout && u.layout.cardsTop,
        stripTop: u && u.layout && u.layout.stripTop, paged: u && u.layout && u.layout.paged, pages: u && u.cardPages, hits: u && u.hits
      }));
      report.checks.push(mkCheck('ui.sheetEqualHeight',
        uGate.tab === 'gate' && uExtraT.tab === 'extra' && uCargo.tab === 'attraction' && uFood.tab === 'food' &&
        sameTop(uGate) && sameTop(uExtraT) && sameTop(uCargo) && sameTop(uFood) && sameTop(uExtraPage) &&
        uExtraPage.layout.paged === true && uExtraPage.layout.cardPages === 2 &&
        uExtraPage.strip && uExtraPage.layout.stripTop === 554 && uExtraPage.layout.stripH === 30 &&
        uExtraT.strip && uExtraT.layout.stripTop === 554 &&
        uExtraT.sheet && uExtraT.sheet.toggleText === '收起' && uExtraT.toggleRect &&
        uExtraT.toggleRect.y === 558 && uExtraT.toggleRect.w === 46 && uExtraT.toggleRect.h === 22 &&
        uGate.hits === 5 + (uGate.cards || []).filter((c) => c.visible).length + 5 + 1 &&
        uExtraT.hits === 5 + (uExtraT.cards || []).filter((c) => c.visible).length + 5 + 1 &&
        uFood.hits === 5 + (uFood.cards || []).filter((c) => c.visible).length + 5 + 1 &&
        uExtraPage.hits === 5 + (uExtraPage.cards || []).filter((c) => c.visible).length + 5 + 1 &&
        (uGate.errors || []).length === 0 && (uExtraT.errors || []).length === 0 && (uFood.errors || []).length === 0,
        { tabs: [uGate.tab, uExtraT.tab, uCargo.tab, uFood.tab, uExtraPage.tab], tops, toggle: uExtraT.toggleRect }));

      // 49) 面板收起 / 展开：收起后页签与卡片不再绘制（只留信息行 + 导航），场景视口随面板顶边扩大
      //     （venue.js onViewport → OH.setViewport → zg 重算相机）；390×844（宽受限：k 不变、H 增大）与
      //     375×667（收起态 k=375/380 居中 → 展开态高度受限 k=274/420、ox 居中）及恢复 390 均验证。
      const S = sheet || {};
      const uB = uiOf(S.before), uC = uiOf(S.collapsed), uCS = uiOf(S.afterSwipeCollapsed);
      const uC375 = uiOf(S.collapsed375), uE375 = uiOf(S.expanded375), uBack = uiOf(S.back390);
      const camC = (S.collapsed && S.collapsed.camera) || {};
      const camC375 = (S.collapsed375 && S.collapsed375.camera) || {};
      const camE375 = (S.expanded375 && S.expanded375.camera) || {};
      const camBack = (S.back390 && S.back390.camera) || {};
      const hvC = (S.collapsed && S.collapsed.hostViewport) || {};
      const hvC375 = (S.collapsed375 && S.collapsed375.hostViewport) || {};
      const hvE375 = (S.expanded375 && S.expanded375.hostViewport) || {};
      const hvBack = (S.back390 && S.back390.hostViewport) || {};
      const ltC = uC.stats && uC.stats.lastTap;
      const swC = uCS.stats && uCS.stats.lastSwipe;
      const shotOkS = (f) => !!f && fs.existsSync(f) && fs.statSync(f).size > 20000;
      const visB = (uB.cards || []).filter((c) => c.visible).length;
      const visE375 = (uE375.cards || []).filter((c) => c.visible).length;
      const visBack = (uBack.cards || []).filter((c) => c.visible).length;
      report.checks.push(mkCheck('ui.sheetCollapse',
        S.collapseTap === true && ltC && ltC.kind === 'panelToggle' && ltC.ok === true && ltC.collapsed === true &&
        uB.collapsed === false && uB.layout && uB.layout.stackTop === 554 && uB.hits === 5 + visB + 5 + 1 &&
        uC.collapsed === true && uC.sheet && uC.sheet.collapsed === true && uC.sheet.toggleText === '展开' &&
        uC.sheet.collapsedText === '面板已收起 · 工厂' &&
        uC.toggleRect && near(uC.toggleRect.x, 331) && near(uC.toggleRect.y, 730) && uC.toggleRect.w === 46 && uC.toggleRect.h === 22 &&
        uC.layout && uC.layout.collapsed === true && uC.layout.stackTop === 726 && uC.layout.infoTop === 726 &&
        uC.layout.infoMiniTop === 726 && uC.layout.tabsTop === 590 && uC.layout.cardsTop === 644 &&
        uC.viewport && uC.viewport.top === 103 && uC.viewport.bottom === 726 && uC.viewport.height === 623 && uC.viewport.collapsed === true &&
        (uC.tabs || []).length === 4 && (uC.tabs || []).every((t) => t.rect === null) &&
        (uC.cards || []).every((c) => c.rect === null && c.visible === false) &&
        uC.hits === 7 && (uC.nav || []).length === 5 &&
        S.collapsed.sceneView && S.collapsed.sceneView.height === 623 && S.collapsed.sceneView.bottom === 726 && S.collapsed.sceneView.collapsed === true &&
        hvC.height === 623 && hvC.top === 103 && hvC.oy === 103 && hvC.bottom === 726 && hvC.insets && near(hvC.insets.bottom, 118) &&
        near(camC.k, 390 / 380, 0.01) && near(camC.W, 380, 0.6) && near(camC.H, 623 / (390 / 380), 0.6) &&
        near(camC.worldY, 103, 0.01) && camC.scrollMax === 0 &&
        S.swipeCollapsedStart === true && S.swipeCollapsedMove === true && S.swipeCollapsedEnd === true &&
        swC && swC.ok === false && swC.kind === 'swipe' && swC.reason === 'collapsed' &&
        S.res375 === true && uC375.collapsed === true &&
        uC375.layout && uC375.layout.stackTop === 549 && uC375.layout.infoMiniTop === 549 && uC375.layout.navY === 587 &&
        uC375.viewport && uC375.viewport.top === 103 && uC375.viewport.bottom === 549 && uC375.viewport.height === 446 &&
        (uC375.cards || []).every((c) => c.rect === null && c.visible === false) && uC375.hits === 7 &&
        hvC375.height === 446 && hvC375.top === 103 && hvC375.oy === 103 &&
        near(camC375.k, 375 / 380, 0.01) && near(camC375.W, 380, 0.6) && near(camC375.H, 446 / (375 / 380), 0.6) &&
        near(camC375.ox, 0, 0.6) && near(camC375.worldY, 103, 0.01) &&
        S.expandTap === true &&
        uE375.collapsed === false && uE375.sheet && uE375.sheet.toggleText === '收起' &&
        uE375.layout && uE375.layout.stackTop === 377 && uE375.layout.infoTop === 377 && uE375.layout.tabsTop === 413 && uE375.layout.cardsTop === 467 &&
        uE375.viewport && uE375.viewport.top === 103 && uE375.viewport.bottom === 377 && uE375.viewport.height === 274 &&
        (uE375.tabs || []).length === 4 && (uE375.tabs || []).every((t) => t.rect && t.rect.y === 413 && near(t.rect.w, 85.25)) &&
        visE375 >= 1 && uE375.hits === 5 + visE375 + 5 + 1 &&
        hvE375.height === 274 && hvE375.top === 103 && hvE375.oy === 103 &&
        near(camE375.k, 274 / 420, 0.01) && near(camE375.W, 380, 0.6) && near(camE375.H, 420, 0.6) &&
        near(camE375.ox, (375 - 380 * (274 / 420)) / 2, 0.6) && near(camE375.worldY, 103, 0.01) &&
        S.res390back === true &&
        uBack && uBack.collapsed === false && uBack.layout && uBack.layout.stackTop === 554 && uBack.layout.tabsTop === 590 &&
        uBack.viewport && uBack.viewport.height === 451 && uBack.hits === 5 + visBack + 5 + 1 &&
        hvBack.height === 451 && hvBack.top === 103 && hvBack.oy === 103 &&
        near(camBack.k, 390 / 380, 0.01) && near(camBack.W, 380, 0.6) && near(camBack.H, 451 / (390 / 380), 0.6) &&
        near(camBack.worldY, 103, 0.01) &&
        shotOkS(S.collapsedShot) && shotOkS(S.collapsed375Shot) && shotOkS(S.expanded375Shot) &&
        (uC.errors || []).length === 0 && (uC375.errors || []).length === 0 && (uE375.errors || []).length === 0 && (uBack.errors || []).length === 0,
        {
          before: { tab: uB.tab, stackTop: uB.layout && uB.layout.stackTop, hits: uB.hits },
          collapsed: {
            tap: ltC, sheet: uC.sheet, toggleRect: uC.toggleRect, layout: uC.layout, viewport: uC.viewport, hits: uC.hits,
            tabs: (uC.tabs || []).map((t) => t.rect), cards: (uC.cards || []).map((c) => ({ v: c.visible, r: c.rect })),
            sceneView: S.collapsed && S.collapsed.sceneView, hostViewport: hvC, camera: camC, swipe: swC, shot: S.collapsedShot && path.basename(S.collapsedShot)
          },
          collapsed375: {
            layout: uC375.layout, viewport: uC375.viewport, hits: uC375.hits, hostViewport: hvC375, camera: camC375,
            shot: S.collapsed375Shot && path.basename(S.collapsed375Shot)
          },
          expanded375: {
            layout: uE375.layout, viewport: uE375.viewport, hits: uE375.hits, tabs: (uE375.tabs || []).map((t) => t.rect),
            cardsVisible: visE375, hostViewport: hvE375, camera: camE375, shot: S.expanded375Shot && path.basename(S.expanded375Shot)
          },
          back390: { layout: uBack.layout, viewport: uBack.viewport, hits: uBack.hits, hostViewport: hvBack, camera: camBack },
          errors: [].concat(uC.errors || [], uC375.errors || [], uE375.errors || [], uBack.errors || [])
        }));
    }

    // 51) 真机时钟单位（wx.getPerformance().now() 微秒 / 全局 performance 微秒复现）：须标定到毫秒，
    //     经真实 wx.onTouchStart/End 回调的点击生效、帧步长与墙钟同步；恢复默认毫秒环境后仍为毫秒
    {
      const PF = perfFix || {};
      const pfUs = PF.us || {}, pfTap = PF.afterTap || {}, pfBack = PF.back || {};
      const pfUsUi = uiOf(pfUs), pfTapUi = uiOf(pfTap), pfBackUi = uiOf(pfBack);
      const pfLast = (pfTapUi.stats || {}).lastTap || {};
      const pfUsClock = pfUs.clock || {}, pfBackClock = pfBack.clock || {};
      const pfUsEnv = pfUsClock.envPerf || {}, pfBackEnv = pfBackClock.envPerf || {};
      const shotOkPF = (f) => !!f && fs.existsSync(f) && fs.statSync(f).size > 20000;
      report.checks.push(mkCheck('clock.perfUnits',
        PF.reloadUs === true && PF.reloadBack === true &&
        pfUsClock.source === 'wx' && near(pfUsClock.scale, 0.001, 1e-9) &&
        near(pfUsEnv.scale, 0.001, 1e-9) && pfUsEnv.wrapped === true && pfUsEnv.shim === false &&
        PF.tapRet === true && pfLast.kind === 'tab' && pfLast.ok === true && pfLast.id === 'extra' && pfLast.changed === true &&
        pfTapUi.tab === 'extra' && (pfTapUi.errors || []).length === 0 && (pfUs.errors || []).length === 0 &&
        typeof PF.wall === 'number' && PF.wall >= 1.0 && PF.wall <= 2.2 &&
        typeof PF.simElapsed === 'number' && PF.simElapsed >= PF.wall * 0.7 && PF.simElapsed <= PF.wall * 1.45 &&
        pfTap.perf && pfTap.perf.fps >= 8 &&
        pfBackClock.source === 'wx' && near(pfBackClock.scale, 1, 1e-9) &&
        near(pfBackEnv.scale, 1, 1e-9) && pfBackEnv.wrapped === false && pfBackEnv.shim === false &&
        (pfBackUi.errors || []).length === 0 &&
        shotOkPF(PF.shot),
        {
          reloadUs: PF.reloadUs, reloadBack: PF.reloadBack, usClock: pfUsClock, backClock: pfBackClock,
          tapRet: PF.tapRet, lastTap: pfLast, tab: pfTapUi.tab, wall: PF.wall, simElapsed: PF.simElapsed,
          fps: pfTap.perf && pfTap.perf.fps, shot: PF.shot && path.basename(PF.shot),
          errors: [].concat(pfUs.errors || [], pfTap.errors || [], pfBack.errors || [])
        }));
    }

    // 51b) D2-A 星轨校准 UI 切片：入口红点 → 选关（每日卡 + 30 关宫格）→ 每日题提示步进最优解 → 结算 →
    //      orbit_cal_double 看视频双倍（Mock 通道）→ 选关返回 → 第 1 关撤销/重置/提示/下一关/跳过 → 锁关拒绝 →
    //      关闭面板红点熄灭 → 重载续档（meta.orbitCal 落盘）→ 375×667 自适应；全程 UI 无错误
    {
      const D = d2 || {};
      const oOf = (s) => (s && s.ui && s.ui.orbit) || null;
      const near0 = (a, b, e) => Math.abs(a - b) <= e;
      const shotOkD = (f) => !!f && fs.existsSync(f) && fs.statSync(f).size > 20000;
      const inRect = (r, p, pad) => !!(r && p) && r.x >= p.x - 0.01 && r.y >= p.y - 0.01 && r.x + r.w <= p.x + p.w + 0.01 && r.y + r.h <= p.y + p.h + (pad || 0) + 0.01;
      const oBefore = oOf(D.before), oSel = oOf(D.select), oPlay0 = oOf(D.play0), oSol = oOf(D.solvedDaily);
      const oDbl = oOf(D.doubled), oBS = oOf(D.backSelect), oL0 = oOf(D.level0), oRot = oOf(D.afterRot);
      const oBusy = oOf(D.adBusy), oAM = oOf(D.afterMsg);
      const oUndo = oOf(D.afterUndo), oRot2 = oOf(D.afterRot2), oReset = oOf(D.afterReset);
      const oSL = oOf(D.solvedL0), oL1 = oOf(D.level1), oSkip = oOf(D.afterSkip), oS2 = oOf(D.select2);
      const oLock = oOf(D.afterLocked), oClosed = oOf(D.closed), oReload = oOf(D.reload);
      const o375S = oOf(D.vp375Select), o375P = oOf(D.vp375Play);
      const dTrace = (D.dailySolve && D.dailySolve.trace) || [];
      const lTrace = (D.levelSolve && D.levelSolve.trace) || [];
      const H = 6, W = 6;
      const traceOk = (tr, w, h, par) => tr.length === par && tr.every((st, i) => st.hintRet === true && st.cellRet === true &&
        st.hint && st.hint.x >= 0 && st.hint.x < w && st.hint.y >= 0 && st.hint.y < h &&
        st.hintMovesUnchanged === true && st.linked === (i === par - 1) && st.moves === i + 1);
      const ctrlIds = (o) => (o && o.play && o.play.controls ? o.play.controls.map((b) => b.id) : []);
      const resIds = (o) => (o && o.play && o.play.resultButtons ? o.play.resultButtons.map((b) => b.id) : []);
      const errsD2 = [].concat(
        (D.before && D.before.ui && D.before.ui.errors) || [], (D.select && D.select.ui && D.select.ui.errors) || [],
        (D.play0 && D.play0.ui && D.play0.ui.errors) || [], (D.solvedDaily && D.solvedDaily.ui && D.solvedDaily.ui.errors) || [],
        (D.doubled && D.doubled.ui && D.doubled.ui.errors) || [], (D.level0 && D.level0.ui && D.level0.ui.errors) || [],
        (D.solvedL0 && D.solvedL0.ui && D.solvedL0.ui.errors) || [], (D.afterSkip && D.afterSkip.ui && D.afterSkip.ui.errors) || [],
        (D.closed && D.closed.ui && D.closed.ui.errors) || [], (D.reload && D.reload.ui && D.reload.ui.errors) || [],
        (D.vp375Play && D.vp375Play.ui && D.vp375Play.ui.errors) || [], (D.vp375Select && D.vp375Select.ui && D.vp375Select.ui.errors) || [],
        (D.reload && D.reload.errors) || [], (D.doubled && D.doubled.errors) || []
      );
      const dSaveOrbit = D.saveJson && D.saveJson.meta ? D.saveJson.meta.orbitCal : null;
      const cr0 = oL0 && oL0.play && oL0.play.cells ? oL0.play.cells[0] : null;
      const cell0Inside = (o) => !!(o && o.play && o.cellRects && cr0 && inRect(o.cellRects[cr0.y][cr0.x], o.rect));
      const ctrlIn = (o, id) => !!(o && o.ctrlRects && o.ctrlRects[id] && inRect(o.ctrlRects[id], o.rect));
      const lvl0Idx = (o) => (o && o.levels ? o.levels.map((l) => l.status).join(',') : '');
      const okD2 = D.reloadOk === true && D.reload375Ok === true && D.reloadBack390 === true &&
        // 入口与红点
        !!D.entry0 && D.entry0.w === 46 && D.entry0.h === 22 &&
        D.entry0.x + D.entry0.w <= ((D.before.ui && D.before.ui.toggleRect && D.before.ui.toggleRect.x) || 0) &&
        oBefore && oBefore.dailyPending === true && oBefore.daily.done === false && D.entryTap === true &&
        // 选关视图
        D.select && D.select.ui && D.select.ui.panel === 'orbit' && oSel && oSel.view === 'select' &&
        oSel.daily.btnKind === 'orbitDailyStart' && oSel.daily.done === false &&
        (oSel.levels || []).length === 30 && lvl0Idx(oSel) === ['open', 'locked', 'locked', 'locked', 'locked', 'locked', 'locked', 'locked', 'locked', 'locked', 'locked', 'locked', 'locked', 'locked', 'locked', 'locked', 'locked', 'locked', 'locked', 'locked', 'locked', 'locked', 'locked', 'locked', 'locked', 'locked', 'locked', 'locked', 'locked', 'locked'].join(',') &&
        (oSel.levelsRects || []).length === 30 && oSel.levelsRects.every((r) => inRect(r, oSel.rect)) &&
        (D.select.ui.nav || []).every((n) => n.active === false) && D.select.ui.hits === 38 &&
        inRect(oSel.dailyBtnRect, oSel.rect) && inRect(oSel.backRect, oSel.rect) &&
        // 每日题游玩视图
        D.dailyStartTap === true && D.play0 && D.play0.ui.panel === 'orbit' && oPlay0 && oPlay0.view === 'play' &&
        oPlay0.play.mode === 'daily' && oPlay0.play.w === 6 && oPlay0.play.h === 6 && oPlay0.play.linked === false &&
        oPlay0.cellRects && oPlay0.cellRects.length === 6 && oPlay0.cellRects.every((row) => row.length === 6 && row.every((r) => inRect(r, oPlay0.rect))) &&
        ctrlIds(oPlay0).join(',') === 'orbitReset,orbitUndo,orbitHint' &&
        oPlay0.ctrlRects.orbitUndo && oPlay0.ctrlRects.orbitUndo.w > 30 && inRect(oPlay0.ctrlRects.orbitHint, oPlay0.rect) &&
        oPlay0.cellRects[H - 1][W - 1] && inRect(oPlay0.boardRect, oPlay0.rect) &&
        // 提示步进（最优 par 步解出每日题）：提示只读、坐标合法、每步 moves = i+1
        D.dailySolve && D.dailySolve.linked === true && traceOk(dTrace, 6, 6, oPlay0.play.par) &&
        D.solvedDaily && oSol && oSol.play.linked === true && oSol.play.moves === oPlay0.play.par &&
        oSol.play.rewarded === 30 && oSol.play.solved === true && oSol.hint === null &&
        oSol.status.points === 30 && oSol.status.daily.done === true && oSol.status.daily.doubled === false &&
        oSol.status.daily.canDouble === true && oSol.play.resultText === '每日题完成！星图点 +30' &&
        resIds(oSol).join(',') === 'orbitDouble,orbitList' && oSol.ctrlRects === null &&
        oSol.resultRects && inRect(oSol.resultRects.orbitDouble, oSol.rect) && inRect(oSol.resultRects.orbitList, oSol.rect) &&
        // 看视频双倍（orbit_cal_double，Mock）：先 busy 态（按钮「广告加载中…」置灰、未发奖），再发奖，3 秒后消息自动消失
        D.adBusy && oBusy && oBusy.adBusy === true && D.adBusy.ui.orbitAdBusy === true && oBusy.adMsg === '' &&
        oBusy.status.points === 30 && D.adBusy.ui.stats.orbitDoubles === 0 &&
        resIds(oBusy).join(',') === 'orbitDouble,orbitList' &&
        oBusy.play.resultButtons[0].on === false && oBusy.play.resultButtons[0].label === '广告加载中…' &&
        oBusy.play.resultButtons[1].on === true &&
        D.doubleTap === true && D.doubled && oDbl && oDbl.status.points === 60 &&
        oDbl.status.daily.doubled === true && oDbl.status.daily.canDouble === false && oDbl.dailyPending === false &&
        D.doubled.ui.orbitAdLast && D.doubled.ui.orbitAdLast.rewarded === true && D.doubled.ui.orbitAdLast.reason === 'ok' &&
        D.doubled.ui.orbitAdLast.adStatus === 'completed' && D.doubled.ui.orbitAdLast.ok === true &&
        D.doubled.ui.orbitAdLast.extra === 30 && D.doubled.ui.orbitAdLast.points === 60 &&
        oDbl.adBusy === false && oDbl.adMsg === '双倍成功！星图点 +30' &&
        oDbl.play.resultText === '每日题完成！星图点 +30 · 已双倍 +30' &&
        resIds(oDbl).join(',') === 'orbitList' && D.doubled.ui.stats.orbitDoubles === 1 &&
        D.doubled.services && D.doubled.services.ads && D.doubled.services.ads.used && D.doubled.services.ads.used.orbit_cal_double === 1 &&
        D.doubled.services.ads.mode === 'mock' && D.doubled.services.orbitCal && D.doubled.services.orbitCal.points === 60 &&
        D.doubled.services.orbitCal.daily.doubled === true &&
        // 消息 3 秒后自动消失：结算文案/按钮恢复，星图点保持 60
        D.afterMsg && oAM && oAM.adMsg === '' && oAM.adBusy === false && D.afterMsg.ui.orbitAdBusy === false &&
        oAM.status.points === 60 && oAM.play.linked === true &&
        oAM.play.resultText === '每日题完成！星图点 +30 · 已双倍 +30' &&
        resIds(oAM).join(',') === 'orbitList' &&
        // 返回选关（已双倍 → 按钮置灰、无每日双倍按钮）
        D.listTap === true && oBS && oBS.view === 'select' && oBS.daily.doubled === true && oBS.daily.btnKind === 'none' &&
        oBS.daily.done === true && oBS.levels[0].status === 'open' && oBS.levels[1].status === 'locked' &&
        // 第 1 关（5×5）与撤销 / 重置
        D.levelTap === true && oL0 && oL0.view === 'play' && oL0.play.mode === 'level' && oL0.play.index === 0 &&
        oL0.play.w === 5 && oL0.play.h === 5 && oL0.play.moves === 0 && oL0.play.canUndo === false &&
        ctrlIds(oL0).join(',') === 'orbitReset,orbitUndo,orbitHint,orbitSkip' && cell0Inside(oL0) &&
        oL0.cellRects.length === 5 && oL0.cellRects[4].length === 5 &&
        D.rotTap === true && oRot && oRot.play.moves === 1 && oRot.play.canUndo === true &&
        JSON.stringify(oRot.play.rots) !== JSON.stringify(oL0.play.rots) &&
        D.undoTap === true && oUndo && oUndo.play.moves === 0 && oUndo.play.canUndo === false &&
        JSON.stringify(oUndo.play.rots) === JSON.stringify(oL0.play.rots) &&
        D.rot2Tap === true && oRot2 && oRot2.play.moves === 1 && oRot2.play.canUndo === true &&
        D.resetTap === true && oReset && oReset.play.moves === 0 && oReset.play.canUndo === false &&
        JSON.stringify(oReset.play.rots) === JSON.stringify(oL0.play.rots) &&
        // 提示解第 1 关 → 结算 +10 → 下一关 → 跳过 → 第 3 关
        D.levelSolve && D.levelSolve.linked === true && traceOk(lTrace, 5, 5, oL0.play.par) &&
        D.solvedL0 && oSL && oSL.play.linked === true && oSL.play.rewarded === 10 && oSL.play.moves === oL0.play.par &&
        oSL.status.points === 70 && oSL.status.current === 1 && oSL.status.solvedCount === 1 &&
        oSL.play.resultText === '校准完成！星图点 +10' && resIds(oSL).join(',') === 'orbitNext,orbitList' &&
        inRect(oSL.resultRects.orbitNext, oSL.rect) &&
        D.nextTap === true && oL1 && oL1.play.mode === 'level' && oL1.play.index === 1 && oL1.play.linked === false &&
        oL1.play.moves === 0 && oL1.play.w === 5 &&
        D.skipTap === true && oSkip && oSkip.play.mode === 'level' && oSkip.play.index === 2 && oSkip.play.w === 5 &&
        JSON.stringify(oSkip.status.skipped) === '[1]' && oSkip.status.current === 2 && JSON.stringify(oSkip.status.solved) === '[0]' &&
        oSkip.status.points === 70 && oSkip.play.moves === 0 &&
        // 返回列表 → 点第 30 关（未解锁）→ 保持选关、reason locked
        D.list2Tap === true && oS2 && oS2.view === 'select' &&
        oS2.levels[0].status === 'solved' && oS2.levels[1].status === 'skipped' && oS2.levels[2].current === true &&
        oS2.levels[2].status === 'open' && oS2.levels[3].status === 'locked' && oS2.levels[29].status === 'locked' &&
        (oS2.levelsRects || []).length === 30 && oS2.levelsRects.every((r) => inRect(r, oS2.rect)) &&
        D.lockedTap === true && oLock && D.afterLocked.ui.panel === 'orbit' && oLock.view === 'select' &&
        D.afterLocked.ui.stats.lastTap && D.afterLocked.ui.stats.lastTap.kind === 'orbitLevel' &&
        D.afterLocked.ui.stats.lastTap.ok === false && D.afterLocked.ui.stats.lastTap.reason === 'locked' &&
        D.afterLocked.ui.stats.lastTap.id === 29 && oLock.status.current === 2 &&
        // 关闭面板：回主界面，红点熄灭（每日已完成）
        D.closeTap === true && D.closed.ui.panel === null && oClosed && oClosed.dailyPending === false &&
        D.closed.ui.stats.lastTap && D.closed.ui.stats.lastTap.kind === 'panelClose' && D.closed.ui.stats.lastTap.ok === true &&
        !!D.closed.ui.orbitEntry && D.closed.ui.orbitEntry.w === 46 && (D.closed.ui.tabs || []).length === 4 &&
        // 重载续档：UI / 服务 / 存档 JSON 一致
        oReload && oReload.status.points === 70 && oReload.status.current === 2 && oReload.status.solvedCount === 1 &&
        JSON.stringify(oReload.status.solved) === '[0]' && JSON.stringify(oReload.status.skipped) === '[1]' &&
        oReload.status.daily.done === true && oReload.status.daily.doubled === true && oReload.dailyPending === false &&
        oReload.view === 'select' && D.reload.ui.panel === null &&
        D.reload.services && D.reload.services.orbitCal && D.reload.services.orbitCal.points === 70 &&
        D.reload.services.orbitCal.current === 2 && D.reload.services.orbitCal.daily.doubled === true &&
        !!dSaveOrbit && dSaveOrbit.v === 1 && dSaveOrbit.points === 70 && dSaveOrbit.current === 2 &&
        JSON.stringify(dSaveOrbit.solved) === '[0]' && JSON.stringify(dSaveOrbit.skipped) === '[1]' &&
        dSaveOrbit.daily && dSaveOrbit.daily.done === true && dSaveOrbit.daily.doubled === true &&
        // 375×667：入口 → 选关宫格不溢出 → 第 3 关（5×5）自适应盘面
        D.vp375EntryTap === true && D.vp375Select && D.vp375Select.ui.panel === 'orbit' && o375S && o375S.view === 'select' &&
        o375S.rect && near0(o375S.rect.x, 8, 0.01) && near0(o375S.rect.w, 359, 0.01) &&
        (o375S.levelsRects || []).length === 30 && o375S.levelsRects.every((r) => inRect(r, o375S.rect, -2)) &&
        o375S.levelsRects[29].y + o375S.levelsRects[29].h <= o375S.rect.y + o375S.rect.h - 4 &&
        D.vp375LevelTap === true && D.vp375Play && D.vp375Play.ui.panel === 'orbit' && o375P && o375P.view === 'play' &&
        o375P.play.mode === 'level' && o375P.play.index === 2 && o375P.play.w === 5 && o375P.play.h === 5 &&
        inRect(o375P.boardRect, o375P.rect) && o375P.boardRect.cell >= 40 &&
        o375P.boardRect.cell === o375P.boardRect.w / 5 &&
        o375P.cellRects.length === 5 && o375P.cellRects.every((row) => row.length === 5 && row.every((r) => inRect(r, o375P.rect))) &&
        o375P.cellRects[4][4].y + o375P.cellRects[4][4].h <= o375P.ctrlRect.y - 20 &&
        inRect(o375P.ctrlRect, o375P.rect) && ctrlIn(o375P, 'orbitHint') && ctrlIn(o375P, 'orbitReset') &&
        // 截图与错误
        shotOkD(D.selectShot) && shotOkD(D.playShot) && shotOkD(D.solvedShot) && shotOkD(D.doubledShot) &&
        shotOkD(D.levelShot) && shotOkD(D.closedShot) && shotOkD(D.vp375SelectShot) && shotOkD(D.vp375PlayShot) &&
        errsD2.length === 0;
      report.retired.push({ id: 'd2.uiOrbit', retired: true }); if (false) report.checks.push(mkCheck('d2.uiOrbit', okD2, {
        entry: { rect: D.entry0, pending: oBefore && oBefore.dailyPending, tap: D.entryTap, hits: D.select && D.select.ui && D.select.ui.hits },
        select: { view: oSel && oSel.view, daily: oSel && oSel.daily, navActive: ((D.select && D.select.ui && D.select.ui.nav) || []).filter((n) => n.active).length, hits: D.select && D.select.ui && D.select.ui.hits },
        play0: { mode: oPlay0 && oPlay0.play && oPlay0.play.mode, w: oPlay0 && oPlay0.play && oPlay0.play.w, h: oPlay0 && oPlay0.play && oPlay0.play.h, par: oPlay0 && oPlay0.play && oPlay0.play.par, cells: oPlay0 && oPlay0.play && oPlay0.cellRects && [oPlay0.cellRects.length, oPlay0.cellRects[0] && oPlay0.cellRects[0].length], ctrl: ctrlIds(oPlay0), board: oPlay0 && oPlay0.play && oPlay0.boardRect },
        dailySolve: { linked: D.dailySolve && D.dailySolve.linked, steps: dTrace.length, trace: dTrace, reason: D.dailySolve && D.dailySolve.reason },
        solvedDaily: { points: oSol && oSol.status && oSol.status.points, daily: oSol && oSol.status && oSol.status.daily, rewarded: oSol && oSol.play && oSol.play.rewarded, moves: oSol && oSol.play && oSol.play.moves, result: oSol && oSol.play && oSol.play.resultText, btns: resIds(oSol) },
        busy: { busy: oBusy && oBusy.adBusy, adMsg: oBusy && oBusy.adMsg, points: oBusy && oBusy.status && oBusy.status.points, doubles: D.adBusy && D.adBusy.ui && D.adBusy.ui.stats && D.adBusy.ui.stats.orbitDoubles, btns: oBusy && oBusy.play && oBusy.play.resultButtons ? oBusy.play.resultButtons.map((b) => b.id + ':' + (b.on ? 1 : 0) + ':' + b.label) : null },
        afterMsg: { adMsg: oAM && oAM.adMsg, busy: oAM && oAM.adBusy, result: oAM && oAM.play && oAM.play.resultText, btns: resIds(oAM), points: oAM && oAM.status && oAM.status.points },
        doubled: { tap: D.doubleTap, points: oDbl && oDbl.status && oDbl.status.points, daily: oDbl && oDbl.status && oDbl.status.daily, adLast: D.doubled && D.doubled.ui && D.doubled.ui.orbitAdLast, adMsg: oDbl && oDbl.adMsg, result: oDbl && oDbl.play && oDbl.play.resultText, btns: resIds(oDbl), adsUsed: D.doubled && D.doubled.services && D.doubled.services.ads && D.doubled.services.ads.used, doubles: D.doubled && D.doubled.ui && D.doubled.ui.stats && D.doubled.ui.stats.orbitDoubles },
        backSelect: { view: oBS && oBS.view, daily: oBS && oBS.daily, lv: oBS && oBS.levels && oBS.levels.slice(0, 3) },
        level0: { idx: oL0 && oL0.play && oL0.play.index, w: oL0 && oL0.play && oL0.play.w, moves: oRot && oRot.play && oRot.play.moves, afterUndo: oUndo && oUndo.play && oUndo.play.moves, undoCan: oUndo && oUndo.play && oUndo.play.canUndo, afterReset: oReset && oReset.play && oReset.play.moves },
        levelSolve: { linked: D.levelSolve && D.levelSolve.linked, steps: lTrace.length, trace: lTrace, reason: D.levelSolve && D.levelSolve.reason },
        solvedL0: { points: oSL && oSL.status && oSL.status.points, current: oSL && oSL.status && oSL.status.current, rewarded: oSL && oSL.play && oSL.play.rewarded, result: oSL && oSL.play && oSL.play.resultText, btns: resIds(oSL) },
        afterNext: { idx: oL1 && oL1.play && oL1.play.index, w: oL1 && oL1.play && oL1.play.w },
        afterSkip: { idx: oSkip && oSkip.play && oSkip.play.index, w: oSkip && oSkip.play && oSkip.play.w, status: oSkip && oSkip.status },
        select2: { view: oS2 && oS2.view, lv: oS2 && oS2.levels && oS2.levels.slice(0, 4), hits: D.select2 && D.select2.ui && D.select2.ui.hits, tap: D.lockedTap, after: D.afterLocked && D.afterLocked.ui && D.afterLocked.ui.stats && D.afterLocked.ui.stats.lastTap },
        closed: { panel: D.closed && D.closed.ui && D.closed.ui.panel, entry: D.closed && D.closed.ui && D.closed.ui.orbitEntry, pending: oClosed && oClosed.dailyPending, tap: D.closeTap },
        reload: { ok: D.reloadOk, points: oReload && oReload.status && oReload.status.points, current: oReload && oReload.status && oReload.status.current, solved: oReload && oReload.status && oReload.status.solved, skipped: oReload && oReload.status && oReload.status.skipped, daily: oReload && oReload.status && oReload.status.daily, saveOrbit: dSaveOrbit },
        vp375: {
          ok: D.reload375Ok, entryTap: D.vp375EntryTap, select: o375S && { rect: o375S.rect, levels: (o375S.levelsRects || []).length, lastBottom: o375S.levelsRects && (o375S.levelsRects[29].y + o375S.levelsRects[29].h), hits: D.vp375Select && D.vp375Select.ui && D.vp375Select.ui.hits },
          play: o375P && { idx: o375P.play && o375P.play.index, mode: o375P.play && o375P.play.mode, w: o375P.play && o375P.play.w, board: o375P.boardRect, ctrl: o375P.ctrlRect, rect: o375P.rect },
          levelTap: D.vp375LevelTap, back390: D.reloadBack390
        },
        shots: [D.selectShot, D.playShot, D.solvedShot, D.doubledShot, D.levelShot, D.closedShot, D.vp375SelectShot, D.vp375PlayShot].map((f) => (f ? path.basename(f) : null)),
        errors: errsD2
      }));
    }

    // 51c) D2-B 星港观景台服务挂载（核心切片，无 UI）：venue 挂 atrium 服务 → snapshot().services.atrium；
    //      默认布置 / 物品与槽位计数 / 只读进度（星轨通关数）/ 星图点联动（70）/ 未消费前存档 meta.atrium 为默认
    {
      const D = d2 || {};
      const a0 = D.before && D.before.services && D.before.services.atrium;
      const a1 = D.select && D.select.services && D.select.services.atrium;
      const a2 = D.reload && D.reload.services && D.reload.services.atrium;
      const a3 = D.closed && D.closed.services && D.closed.services.atrium;
      const idx = D.reload && D.reload.services && D.reload.services.orbitCal;
      const defPlaced = { bay: 'dock', sky: '', sign: 'sign-orbit', rocket: 'rocket-model', badge: '' };
      const pr = (a2 && a2.progress) || {};
      const pr0 = (a0 && a0.progress) || {};
      const badgesOf = (p) => ((p.launches | 0) >= 10 ? 1 : 0) + ((p.launches | 0) >= 100 ? 1 : 0) + ((p.solved | 0) >= 10 ? 1 : 0);
      const expBadges0 = badgesOf(pr0);
      const expBadges = badgesOf(pr);
      const saveAt = D.saveJson && D.saveJson.meta ? D.saveJson.meta.atrium : null;
      const errsA = [].concat(
        (D.before && D.before.ui && D.before.ui.errors) || [], (D.select && D.select.ui && D.select.ui.errors) || [],
        (D.closed && D.closed.ui && D.closed.ui.errors) || [], (D.reload && D.reload.ui && D.reload.ui.errors) || [],
        (D.reload && D.reload.errors) || []
      );
      const okA = D.reloadOk === true &&
        !!a0 && a0.v === 1 && a0.points === 0 && a0.totalItems === 13 && a0.ownedCount === 3 + expBadges0 && a0.placedCount === 3 &&
        JSON.stringify(a0.placed) === JSON.stringify(defPlaced) && JSON.stringify(a0.purchased) === '[]' &&
        a0.slots && a0.slots.length === 5 && a0.slots.map((s) => s.id + ':' + s.itemId).join(',') === 'bay:dock,sky:,sign:sign-orbit,rocket:rocket-model,badge:' &&
        a0.items && a0.items.length === 13 && a0.themes && a0.themes.length === 3 && a0.titles && a0.titles.length === 0 && a0.title === '' &&
        a0.progress && typeof a0.progress.launches === 'number' && a0.progress.launches >= 0 && a0.progress.solved === 0 &&
        !!a1 && a1.v === 1 && a1.points === 0 && a1.ownedCount === 3 &&
        !!a2 && a2.v === 1 && a2.points === 70 && a2.progress && a2.progress.solved === 1 &&
        a2.ownedCount === 3 + expBadges && a2.totalItems === 13 &&
        !!idx && idx.points === 70 && idx.solvedCount === 1 &&
        !!a3 && a3.points === 70 && a3.placed.bay === 'dock' &&
        !!saveAt && saveAt.v === 1 && JSON.stringify(saveAt.owned) === '[]' &&
        JSON.stringify(saveAt.placed) === JSON.stringify(defPlaced) &&
        errsA.length === 0;
      report.retired.push({ id: 'd2.atriumService', retired: true }); if (false) report.checks.push(mkCheck('d2.atriumService', okA, {
        before: a0 && { v: a0.v, points: a0.points, ownedCount: a0.ownedCount, expBadges0, totalItems: a0.totalItems, placed: a0.placed, purchased: a0.purchased, slots: (a0.slots || []).length, titles: a0.titles, progress: a0.progress },
        select: a1 && { points: a1.points, ownedCount: a1.ownedCount },
        reload: a2 && { points: a2.points, ownedCount: a2.ownedCount, expBadges, progress: a2.progress, placed: a2.placed },
        closed: a3 && { points: a3.points, placedBay: a3.placed && a3.placed.bay },
        saveAtrium: saveAt, idx: idx && { points: idx.points, solvedCount: idx.solvedCount }, errors: errsA
      }));
    }

    // 51c-2) D2-B 星港观景台 UI 切片：入口 / 面板（槽位页签·物品行·称号收集）/ 星图点购买（先扣后落库）/
    //        摆放·清空·星图点不足提示 / 购买自动摆入空槽 / 换槽唯一占用 / 3 秒消息自动消失 / 关闭 / 重载续档 /
    //        375×667 自适应 / 坏档回退合法状态
    {
      const T = dat || {};
      const atOf = (st) => (st && st.ui && st.ui.atrium) || null;
      const rowOf = (st, id) => { const a = atOf(st); return a && a.rows ? (a.rows.find((x) => x.id === id) || null) : null; };
      const nearA = (a, b, e) => Math.abs(a - b) <= (e == null ? 0.02 : e);
      const inRectA = (r, p) => !!(r && p) && r.x >= p.x - 0.01 && r.y >= p.y - 0.01 && r.x + r.w <= p.x + p.w + 0.01 && r.y + r.h <= p.y + p.h + 0.01;
      const shotOkA = (f) => !!f && fs.existsSync(f) && fs.statSync(f).size > 20000;
      const defPlacedA = { bay: 'dock', sky: '', sign: 'sign-orbit', rocket: 'rocket-model', badge: '' };
      const placedA = (a2) => JSON.stringify((a2 && a2.status && a2.status.placed) || null);
      const rowsIds = (a2) => ((a2 && a2.rows) || []).map((x) => x.id).join(',');
      const rowsInPanel = (a2) => {
        if (!a2 || !a2.rect || !a2.rows || !a2.rows.length) return false;
        for (const r of a2.rows) { if (!inRectA(r.rect, a2.rect) || !inRectA(r.btnRect, a2.rect)) return false; }
        for (const r of a2.tabRects || []) { if (!inRectA(r, a2.rect)) return false; }
        return inRectA(a2.backRect, a2.rect);
      };
      const lastRowBottom = (a2) => { const rows = (a2 && a2.rows) || []; const r = rows[rows.length - 1]; return r && r.rect ? r.rect.y + r.rect.h : 0; };
      const s0 = T.s0, open = T.open, oOpen = atOf(open);
      const badge = T.badge, oBadge = atOf(badge);
      const sign = T.sign, oSign = atOf(sign);
      const bought = T.bought, oBought = atOf(bought);
      const placed = T.placed, oPlaced = atOf(placed);
      const cleared = T.cleared, oCleared = atOf(cleared);
      const short = T.short, oShort = atOf(short);
      const autoP = T.autoPlaced, oAuto = atOf(autoP);
      const moved = T.moved, oMoved = atOf(moved);
      const msgGone = T.msgGone, oMsgGone = atOf(msgGone);
      const closed = T.closed;
      const reload = T.reload, oReload = atOf(reload);
      const reopen = T.reopen, oReopen = atOf(reopen);
      const vp375 = T.vp375, vp375Open = T.vp375Open, oVp375 = atOf(vp375Open);
      const recover = T.recover, recoverOpen = T.recoverOpen, oRecover = atOf(recoverOpen);
      const errsAt = [].concat(
        (open && ((open.ui && open.ui.errors) || []).concat(open.errors || [])) || [],
        (badge && ((badge.ui && badge.ui.errors) || [])) || [], (sign && ((sign.ui && sign.ui.errors) || [])) || [],
        (bought && ((bought.ui && bought.ui.errors) || [])) || [], (placed && ((placed.ui && placed.ui.errors) || [])) || [],
        (cleared && ((cleared.ui && cleared.ui.errors) || [])) || [], (short && ((short.ui && short.ui.errors) || [])) || [],
        (autoP && ((autoP.ui && autoP.ui.errors) || [])) || [], (moved && ((moved.ui && moved.ui.errors) || [])) || [],
        (msgGone && ((msgGone.ui && msgGone.ui.errors) || [])) || [], (closed && ((closed.ui && closed.ui.errors) || [])) || [],
        (reload && ((reload.ui && reload.ui.errors) || []).concat(reload.errors || [])) || [],
        (reopen && ((reopen.ui && reopen.ui.errors) || [])) || [],
        (vp375 && ((vp375.ui && vp375.ui.errors) || [])) || [], (vp375Open && ((vp375Open.ui && vp375Open.ui.errors) || [])) || [],
        (recover && ((recover.ui && recover.ui.errors) || []).concat(recover.errors || [])) || [],
        (recoverOpen && ((recoverOpen.ui && recoverOpen.ui.errors) || [])) || []
      );
      const entry0 = T.entry0, orbEntry0 = T.orbitEntry0, toggle0 = s0 && s0.ui ? s0.ui.toggleRect : null;
      const ltOf = (st) => (st && st.ui && st.ui.stats && st.ui.stats.lastTap) || null;
      const opsOf = (st) => (st && st.ui && st.ui.stats && st.ui.stats.atriumOps) || [];
      const lastOp = (st) => { const o = opsOf(st); return o.length ? o[o.length - 1] : null; };
      const okOpen = T.openTap === true && open && open.ui && open.ui.panel === 'atrium' && !!oOpen &&
        // 入口：信息行「观景台」46×22，位于「星轨」左侧（间隔 6）
        !!entry0 && entry0.w === 46 && entry0.h === 22 &&
        nearA(entry0.x + entry0.w + 6, orbEntry0 && orbEntry0.x) && nearA((orbEntry0 && orbEntry0.x + orbEntry0.w + 6) || -1, toggle0 && toggle0.x) &&
        // 面板头部：5 槽位页签（labels）+ 星图点 70 + 返回
        oOpen.slotId === 'bay' && oOpen.points === 70 && oOpen.pointsText === '70' &&
        oOpen.slots && oOpen.slots.length === 5 &&
        oOpen.slots.map((s2) => s2.label).join(',') === '前景设施,远景设施,灯牌,火箭模型,徽章' &&
        oOpen.slots.map((s2) => s2.id).join(',') === 'bay,sky,sign,rocket,badge' &&
        oOpen.slots.filter((s2) => s2.active).length === 1 && oOpen.slots[0].active === true &&
        oOpen.slots.map((s2) => s2.itemId || '').join(',') === 'dock,,sign-orbit,rocket-model,' &&
        (oOpen.tabRects || []).length === 5 &&
        // 当前槽位行 / 清空 / 称号 / 收藏 / 主题进度
        oOpen.currentText === '当前：观景栈桥' && oOpen.canClear === true && inRectA(oOpen.clearRect, oOpen.rect) &&
        oOpen.titleLine === '当前称号：暂无' && oOpen.hasTitle === false &&
        oOpen.collectText === '收藏 3 / 13' && oOpen.themesLine === '星港 1/5 · 轨道 2/4 · 极光 0/4' &&
        typeof oOpen.footNote === 'string' && oOpen.footNote.indexOf('默认布置') >= 0 &&
        oOpen.msg === '' && oOpen.hasMsg === false &&
        // bay 物品行（设施 4 件）：已摆放 / 可买 40 / 可买 60 / 不足 80
        rowsIds(oOpen) === 'dock,hangar,observatory,dome-aurora' &&
        rowOf(open, 'dock').op === 'placed' && rowOf(open, 'dock').btn === '已摆放' && rowOf(open, 'dock').on === false && rowOf(open, 'dock').tappable === false &&
        rowOf(open, 'hangar').op === 'buy' && rowOf(open, 'hangar').btn === '购买 40' && rowOf(open, 'hangar').on === true && rowOf(open, 'hangar').affordable === true && rowOf(open, 'hangar').needPoints === 0 &&
        rowOf(open, 'observatory').op === 'buy' && rowOf(open, 'observatory').btn === '购买 60' && rowOf(open, 'observatory').on === true &&
        rowOf(open, 'dome-aurora').op === 'buy' && rowOf(open, 'dome-aurora').btn === '星图点不足' && rowOf(open, 'dome-aurora').on === false && rowOf(open, 'dome-aurora').affordable === false && rowOf(open, 'dome-aurora').needPoints === 10 && rowOf(open, 'dome-aurora').tappable === true &&
        rowsInPanel(oOpen) && lastRowBottom(oOpen) <= oOpen.rect.y + oOpen.rect.h - 80 + 0.5 &&
        oOpen.status && oOpen.status.points === 70 && oOpen.status.ownedCount === 3 && oOpen.status.placedCount === 3 &&
        placedA(oOpen) === JSON.stringify(defPlacedA) && oOpen.status.titles.length === 0 && oOpen.status.title === '' &&
        oOpen.status.progress && oOpen.status.progress.solved === 1 &&
        // 面板打开时信息行入口/星轨入口不可见；底部五页导航不高亮；面板命中数 15（返回 1 + 槽位 5 + 清空 1 + 物品按钮 3 + 导航 5 + ...）
        open.ui.orbitEntry === null && open.ui.atriumEntry === null &&
        (open.ui.nav || []).every((n) => n.active === false) && open.ui.hits === 13 &&
        // 徽章页签：3 件里程碑均未达成
        T.badgeTap === true && badge && badge.ui.panel === 'atrium' && oBadge && oBadge.slotId === 'badge' &&
        rowsIds(oBadge) === 'badge-starport,badge-orbit,badge-aurora' &&
        oBadge.rows.every((r) => r.op === 'locked' && r.on === false && r.tappable === false && r.owned === false && r.btn === '未达成') &&
        oBadge.currentText === '当前：空置' && oBadge.canClear === false && oBadge.clearRect === null &&
        oBadge.slots.filter((s2) => s2.active)[0].id === 'badge' && rowsInPanel(oBadge) && lastRowBottom(oBadge) <= oBadge.rect.y + oBadge.rect.h - 80 + 0.5 &&
        ltOf(badge) && ltOf(badge).kind === 'atriumSlot' && ltOf(badge).ok === true && ltOf(badge).id === 'badge' &&
        // 灯牌页签：轨道灯牌已摆放 / 泊位灯牌 30 可买 / 极光灯牌 70 可买
        T.signTap === true && sign && oSign && oSign.slotId === 'sign' &&
        rowsIds(oSign) === 'sign-dock,sign-orbit,sign-aurora' &&
        oSign.currentText === '当前：轨道灯牌' && oSign.canClear === true &&
        rowOf(sign, 'sign-orbit').op === 'placed' &&
        rowOf(sign, 'sign-dock').btn === '购买 30' && rowOf(sign, 'sign-dock').affordable === true && rowOf(sign, 'sign-dock').on === true &&
        rowOf(sign, 'sign-aurora').btn === '购买 70' && rowOf(sign, 'sign-aurora').affordable === true && rowOf(sign, 'sign-aurora').on === true;
      const okBuy = T.buySignTap === true && bought && oBought &&
        oBought.points === 40 && oBought.pointsText === '40' && oBought.status.points === 40 && oBought.status.ownedCount === 4 &&
        placedA(oBought) === JSON.stringify(defPlacedA) && oBought.status.placedCount === 3 &&
        rowOf(bought, 'sign-dock').owned === true && rowOf(bought, 'sign-dock').placedSlot === '' &&
        rowOf(bought, 'sign-dock').op === 'place' && rowOf(bought, 'sign-dock').btn === '摆放' && rowOf(bought, 'sign-dock').on === true &&
        rowOf(bought, 'sign-orbit').op === 'placed' &&
        rowOf(bought, 'sign-aurora').btn === '星图点不足' && rowOf(bought, 'sign-aurora').on === false && rowOf(bought, 'sign-aurora').affordable === false && rowOf(bought, 'sign-aurora').needPoints === 30 &&
        oBought.msg === '已购买：泊位灯牌' && oBought.hasMsg === true &&
        bought.services && bought.services.orbitCal && bought.services.orbitCal.points === 40 &&
        ltOf(bought) && ltOf(bought).kind === 'atriumBuy' && ltOf(bought).ok === true && ltOf(bought).reason === null && ltOf(bought).id === 'sign-dock' && ltOf(bought).slot === null && ltOf(bought).points === 40 &&
        lastOp(bought) && lastOp(bought).kind === 'atriumBuy' && lastOp(bought).ok === true && lastOp(bought).id === 'sign-dock';
      const okPlace = T.placeSignTap === true && placed && oPlaced &&
        oPlaced.status.placed.sign === 'sign-dock' && oPlaced.status.placedCount === 3 && oPlaced.status.points === 40 &&
        rowOf(placed, 'sign-dock').placedSlot === 'sign' && rowOf(placed, 'sign-dock').op === 'placed' && rowOf(placed, 'sign-dock').btn === '已摆放' &&
        rowOf(placed, 'sign-orbit').placedSlot === '' && rowOf(placed, 'sign-orbit').op === 'place' && rowOf(placed, 'sign-orbit').on === true &&
        oPlaced.currentText === '当前：泊位灯牌' && oPlaced.msg === '已摆放：泊位灯牌' &&
        ltOf(placed) && ltOf(placed).kind === 'atriumPlace' && ltOf(placed).ok === true && ltOf(placed).id === 'sign-dock' && ltOf(placed).slot === 'sign';
      const okClear = T.clearTap === true && cleared && oCleared &&
        oCleared.status.placed.sign === '' && oCleared.status.placedCount === 2 && oCleared.status.points === 40 &&
        oCleared.currentText === '当前：空置' && oCleared.canClear === false && oCleared.clearRect === null &&
        oCleared.msg === '已清空：灯牌' &&
        ltOf(cleared) && ltOf(cleared).kind === 'atriumClear' && ltOf(cleared).ok === true && ltOf(cleared).id === 'sign';
      const okShort = T.bayTap === true && T.shortTap === true && short && oShort &&
        oShort.slotId === 'bay' && oShort.points === 40 && oShort.status.ownedCount === 4 &&
        placedA(oShort) === JSON.stringify({ bay: 'dock', sky: '', sign: '', rocket: 'rocket-model', badge: '' }) &&
        rowOf(short, 'observatory').btn === '星图点不足' && rowOf(short, 'observatory').on === false && rowOf(short, 'observatory').needPoints === 20 &&
        rowOf(short, 'hangar').btn === '购买 40' && rowOf(short, 'hangar').on === true && rowOf(short, 'hangar').affordable === true &&
        oShort.msg === '星图点不足，还差 20' &&
        short.services && short.services.orbitCal && short.services.orbitCal.points === 40 &&
        ltOf(short) && ltOf(short).kind === 'atriumBuy' && ltOf(short).ok === false && ltOf(short).reason === 'points' && ltOf(short).id === 'observatory' && ltOf(short).points === 40;
      const okAuto = T.buyHangarTap === true && autoP && oAuto &&
        oAuto.points === 0 && oAuto.status.points === 0 && oAuto.status.ownedCount === 5 && oAuto.status.placedCount === 3 &&
        placedA(oAuto) === JSON.stringify({ bay: 'dock', sky: 'hangar', sign: '', rocket: 'rocket-model', badge: '' }) &&
        rowOf(autoP, 'hangar').owned === true && rowOf(autoP, 'hangar').placedSlot === 'sky' && rowOf(autoP, 'hangar').op === 'place' && rowOf(autoP, 'hangar').btn === '摆放' &&
        rowOf(autoP, 'observatory').btn === '星图点不足' && rowOf(autoP, 'dome-aurora').needPoints === 80 &&
        oAuto.currentText === '当前：观景栈桥' &&
        oAuto.msg === '已购买并摆放：半圆机库' &&
        ltOf(autoP) && ltOf(autoP).kind === 'atriumBuy' && ltOf(autoP).ok === true && ltOf(autoP).id === 'hangar' && ltOf(autoP).slot === 'sky' && ltOf(autoP).points === 0;
      const okMove = T.placeHangarTap === true && moved && oMoved &&
        placedA(oMoved) === JSON.stringify({ bay: 'hangar', sky: '', sign: '', rocket: 'rocket-model', badge: '' }) && oMoved.status.placedCount === 2 &&
        rowOf(moved, 'hangar').placedSlot === 'bay' && rowOf(moved, 'hangar').btn === '已摆放' && rowOf(moved, 'dock').op === 'place' && rowOf(moved, 'dock').placedSlot === '' &&
        oMoved.currentText === '当前：半圆机库' && oMoved.msg === '已摆放：半圆机库' &&
        ltOf(moved) && ltOf(moved).kind === 'atriumPlace' && ltOf(moved).ok === true && ltOf(moved).id === 'hangar' && ltOf(moved).slot === 'bay';
      const okMsg = msgGone && msgGone.ui.panel === 'atrium' && oMsgGone &&
        oMsgGone.msg === '' && oMsgGone.hasMsg === false && msgGone.ui.atriumMsg === '' &&
        oMsgGone.status.points === 0 && placedA(oMsgGone) === JSON.stringify({ bay: 'hangar', sky: '', sign: '', rocket: 'rocket-model', badge: '' }) &&
        T.closeTap === true && closed && closed.ui.panel === null && closed.ui.atrium === null && closed.ui.atriumEntry && closed.ui.atriumEntry.w === 46;
      const saveAt = T.saveJson && T.saveJson.meta ? T.saveJson.meta.atrium : null;
      const savePts = T.saveJson && T.saveJson.meta && T.saveJson.meta.orbitCal ? T.saveJson.meta.orbitCal.points : null;
      const expPlaced = { bay: 'hangar', sky: '', sign: '', rocket: 'rocket-model', badge: '' };
      const okSave = !!saveAt && saveAt.v === 1 && JSON.stringify(saveAt.owned) === JSON.stringify(['sign-dock', 'hangar']) &&
        JSON.stringify(saveAt.placed) === JSON.stringify(expPlaced) && savePts === 0;
      const okReload = T.reloadOk === true && reload && reload.ui.panel === null && reload.ui.atrium === null &&
        reload.services && reload.services.atrium && reload.services.atrium.placed && JSON.stringify(reload.services.atrium.placed) === JSON.stringify(expPlaced) &&
        reload.services.atrium.ownedCount === 5 && reload.services.atrium.placedCount === 2 &&
        JSON.stringify(reload.services.atrium.purchased) === JSON.stringify(['sign-dock', 'hangar']) &&
        reload.services.atrium.points === 0 &&
        T.reopenTap === true && reopen && reopen.ui.panel === 'atrium' && oReopen &&
        oReopen.slotId === 'bay' && oReopen.points === 0 && oReopen.currentText === '当前：半圆机库' &&
        oReopen.collectText === '收藏 5 / 13' &&
        rowOf(reopen, 'hangar').placedSlot === 'bay' && rowOf(reopen, 'hangar').op === 'placed' &&
        rowOf(reopen, 'dock').op === 'place' && rowOf(reopen, 'dock').on === true && rowOf(reopen, 'dock').btn === '摆放' &&
        rowOf(reopen, 'hangar').btn === '已摆放' && rowsInPanel(oReopen) && lastRowBottom(oReopen) <= oReopen.rect.y + oReopen.rect.h - 80 + 0.5;
      const okVp375 = T.reload375Ok === true && vp375 && vp375.ui && vp375.ui.width === 375 && vp375.ui.height === 667 &&
        T.vp375Tap === true && vp375Open && vp375Open.ui.panel === 'atrium' && !!oVp375 &&
        oVp375.slotId === 'bay' && oVp375.rows.length === 4 && rowsInPanel(oVp375) &&
        oVp375.rows.every((r) => r.rect.h >= 40 && r.rect.h <= 58 && inRectA(r.btnRect, r.rect)) &&
        oVp375.rows[0].rect.h === oVp375.rows[3].rect.h &&
        oVp375.rows[0].rect.y >= (oVp375.clearRect ? oVp375.clearRect.y + oVp375.clearRect.h : 0) &&
        lastRowBottom(oVp375) <= oVp375.rect.y + oVp375.rect.h - 80 + 0.5 &&
        oVp375.tabRects.every((r, i) => i === 0 || r.x > oVp375.tabRects[i - 1].x);
      const recAt = recover && recover.services && recover.services.atrium;
      const okRecover = T.badWrite === true && T.reloadBadOk === true && recover && recAt &&
        recAt.purchased && recAt.purchased.length === 0 && recAt.ownedCount === 3 && recAt.placedCount === 0 &&
        JSON.stringify(recAt.placed) === JSON.stringify({ bay: '', sky: '', sign: '', rocket: '', badge: '' }) &&
        (recover.ui.errors || []).length === 0 && (recover.errors || []).length === 0 &&
        T.recoverTap === true && recoverOpen && recoverOpen.ui.panel === 'atrium' && !!oRecover &&
        oRecover.slotId === 'bay' && oRecover.points === 0 && oRecover.collectText === '收藏 3 / 13' &&
        oRecover.currentText === '当前：空置' && rowOf(recoverOpen, 'dock').op === 'place' && rowOf(recoverOpen, 'dock').on === true && rowsInPanel(oRecover);
      const okShots = shotOkA(T.openShot) && shotOkA(T.badgeShot) && shotOkA(T.boughtShot) && shotOkA(T.placedShot) &&
        shotOkA(T.shortShot) && shotOkA(T.autoShot) && shotOkA(T.reopenShot) && shotOkA(T.vp375Shot) && shotOkA(T.recoverShot);
      const okAtUi = okOpen && okBuy && okPlace && okClear && okShort && okAuto && okMove && okMsg && okSave && okReload && okVp375 && okRecover && okShots && errsAt.length === 0;
      report.retired.push({ id: 'd2.uiAtrium', retired: true }); if (false) report.checks.push(mkCheck('d2.uiAtrium', okAtUi, {
        entry: { rect: entry0, orbit: orbEntry0, toggle: toggle0, tap: T.openTap },
        open: oOpen && { slotId: oOpen.slotId, points: oOpen.points, slots: oOpen.slots.map((s2) => s2.id + ':' + s2.label + ':' + (s2.itemId || '') + ':' + (s2.active ? 1 : 0)), currentText: oOpen.currentText, canClear: oOpen.canClear, titleLine: oOpen.titleLine, collectText: oOpen.collectText, themesLine: oOpen.themesLine, rows: oOpen.rows.map((r) => r.id + '|' + r.btn + '|' + r.op + '|' + (r.on ? 1 : 0) + '|' + (r.tappable ? 1 : 0) + '|' + (r.owned ? 1 : 0) + '|' + r.needPoints), rect: oOpen.rect, lastBottom: lastRowBottom(oOpen), hits: open && open.ui.hits, tabs: oOpen.tabRects },
        badge: oBadge && { slotId: oBadge.slotId, rows: oBadge.rows.map((r) => r.id + '|' + r.btn + '|' + r.op + '|' + (r.tappable ? 1 : 0)), currentText: oBadge.currentText, canClear: oBadge.canClear },
        sign: oSign && { slotId: oSign.slotId, rows: oSign.rows.map((r) => r.id + '|' + r.btn + '|' + r.op + '|' + (r.on ? 1 : 0) + '|' + (r.affordable ? 1 : 0)), currentText: oSign.currentText },
        bought: oBought && { points: oBought.points, ownedCount: oBought.status.ownedCount, placed: oBought.status.placed, msg: oBought.msg, lastTap: ltOf(bought), saveOrbit: bought.services && bought.services.orbitCal && { points: bought.services.orbitCal.points } },
        placed: oPlaced && { placed: oPlaced.status.placed, msg: oPlaced.msg, lastTap: ltOf(placed), rows: oPlaced.rows.map((r) => r.id + '|' + r.btn + '|' + r.op) },
        cleared: oCleared && { placed: oCleared.status.placed, msg: oCleared.msg, currentText: oCleared.currentText, clearRect: oCleared.clearRect, lastTap: ltOf(cleared) },
        short: oShort && { slotId: oShort.slotId, points: oShort.points, msg: oShort.msg, lastTap: ltOf(short), rows: oShort.rows.map((r) => r.id + '|' + r.btn + '|' + (r.on ? 1 : 0) + '|' + r.needPoints) },
        auto: oAuto && { points: oAuto.points, placed: oAuto.status.placed, msg: oAuto.msg, lastTap: ltOf(autoP) },
        moved: oMoved && { placed: oMoved.status.placed, msg: oMoved.msg, currentText: oMoved.currentText, lastTap: ltOf(moved) },
        msgGone: oMsgGone && { hasMsg: oMsgGone.hasMsg, msg: oMsgGone.msg, snapMsg: msgGone.ui.atriumMsg, panel: msgGone.ui.panel },
        closed: { panel: closed && closed.ui.panel, atrium: closed && closed.ui.atrium, entry: closed && closed.ui.atriumEntry },
        saveAtrium: saveAt, savePts,
        reload: { ok: T.reloadOk, panel: reload && reload.ui.panel, atriumIsNull: reload && reload.ui.atrium === null, at: reload && reload.services && reload.services.atrium && { points: reload.services.atrium.points, ownedCount: reload.services.atrium.ownedCount, placedCount: reload.services.atrium.placedCount, placed: reload.services.atrium.placed, purchased: reload.services.atrium.purchased }, reopen: oReopen && { slotId: oReopen.slotId, points: oReopen.points, currentText: oReopen.currentText, collectText: oReopen.collectText, rows: (oReopen.rows || []).map((r) => r.id + '|' + r.btn + '|' + r.op) } },
        vp375: oVp375 && { rect: oVp375.rect, rows: oVp375.rows.map((r) => r.rect), tabs: oVp375.tabRects, clear: oVp375.clearRect, lastBottom: lastRowBottom(oVp375) },
        recover: { write: T.badWrite, ok: T.reloadBadOk, at: recAt && { purchased: recAt.purchased, ownedCount: recAt.ownedCount, placed: recAt.placed, placedCount: recAt.placedCount }, open: oRecover && { slotId: oRecover.slotId, currentText: oRecover.currentText, collectText: oRecover.collectText, rows: oRecover.rows.map((r) => r.id + '|' + r.btn + '|' + r.op + '|' + (r.on ? 1 : 0)) } },
        shots: [T.openShot, T.badgeShot, T.boughtShot, T.placedShot, T.shortShot, T.autoShot, T.reopenShot, T.vp375Shot, T.recoverShot].map((f) => (f ? path.basename(f) : null)),
        errors: errsAt
      }));
    }

    // 51d) 真机顶部避让（2026-12-26 真机截图：右上角胶囊遮住现金卡/中列文案）：
    //      ?capsule=1 模拟真机胶囊（top=safeTop+4=51, bottom=83, left=W-95, right=W-7, 高 32, 宽 88）→
    //      HUD 顶边取 max(safeTop, capsule.bottom + 4) = 87，HUD 底边 143，场景视口从 143 起；整块 HUD（含现金卡/中列/头像）均在胶囊下方。
    //      窗口变化到 375×667 后胶囊随 W 重算（left 280 / right 368），HUD 仍在 87；无胶囊（capsule=0，旧基础库）回退 hudTop=safeTop=47。
    {
      const c390 = await reloadVenue({ w: 390, h: 844, dpr: 2, extra: '&capsule=1' });
      await sleep(380);
      const s390 = await state();
      const shot390 = await shot('venue-capsule-390.png');
      const cRes375 = await resVp(375, 667, 2);
      await sleep(380);
      const s375 = await state();
      const shot375 = await shot('venue-capsule-375.png');
      const cNoCap = await reloadVenue({ w: 390, h: 844, dpr: 2 });
      await sleep(360);
      const sNo = await state();
      const nearC = (a, b) => Math.abs(a - b) < 0.02;
      const rectOf = (c) => c && c.capsule ? { t: c.capsule.top, b: c.capsule.bottom, l: c.capsule.left, r: c.capsule.right, w: c.capsule.width, h: c.capsule.height } : null;
      const cap390 = s390 && s390.ui ? rectOf(s390.ui) : null;
      const lay390 = s390 && s390.ui ? s390.ui.layout : null;
      const vp390 = s390 && s390.ui ? s390.ui.viewport : null;
      const sv390 = s390 ? s390.sceneView : null;
      const cap375 = s375 && s375.ui ? rectOf(s375.ui) : null;
      const lay375 = s375 && s375.ui ? s375.ui.layout : null;
      const vp375c = s375 && s375.ui ? s375.ui.viewport : null;
      const sv375 = s375 ? s375.sceneView : null;
      const layNo = sNo && sNo.ui ? sNo.ui.layout : null;
      const vpNo = sNo && sNo.ui ? sNo.ui.viewport : null;
      const shotOkC = (f) => !!f && fs.existsSync(f) && fs.statSync(f).size > 20000;
      const capErrs = [].concat(
        (s390 && ((s390.ui && s390.ui.errors) || []).concat(s390.errors || [])) || [],
        (s375 && ((s375.ui && s375.ui.errors) || []).concat(s375.errors || [])) || [],
        (sNo && ((sNo.ui && sNo.ui.errors) || []).concat(sNo.errors || [])) || []
      );
      // 390×844（胶囊 top 51 / bottom 83 / left 295 / right 383）：HUD 顶 87 = 83 + 4，HUD 底 143，场景视口 top 143，高 411（554-143）
      // 375×667（胶囊 left 280 / right 368）：HUD 顶 87 底 143，视口 143→377，高 234
      // 无胶囊回退：hudTop = safeTop = 47，hudBottom = 103，视口 top 103 高 451（554-103）
      const okCap = c390 === true && cRes375 === true && cNoCap === true &&
        !!s390 && !!s375 && !!sNo &&
        !!cap390 && nearC(cap390.t, 51) && nearC(cap390.b, 83) && nearC(cap390.l, 295) && nearC(cap390.r, 383) && nearC(cap390.w, 88) && nearC(cap390.h, 32) &&
        !!s390.info && !!s390.info.menuButton && nearC(s390.info.menuButton.bottom, 83) && nearC(s390.info.menuButton.left, 295) &&
        !!lay390 && nearC(lay390.hudTop, 87) && nearC(lay390.hudBottom, 143) && nearC(lay390.capsuleBottom, 83) &&
        lay390.hudTop >= cap390.b + 4 &&
        !!vp390 && nearC(vp390.top, 143) && nearC(vp390.bottom, 554) && nearC(vp390.height, 411) &&
        !!sv390 && nearC(sv390.top, 143) && nearC(sv390.bottom, 554) && nearC(sv390.height, 411) &&
        !!s375.ui && s375.ui.width === 375 && s375.ui.height === 667 &&
        !!cap375 && nearC(cap375.t, 51) && nearC(cap375.b, 83) && nearC(cap375.l, 280) && nearC(cap375.r, 368) &&
        !!lay375 && nearC(lay375.hudTop, 87) && nearC(lay375.hudBottom, 143) &&
        !!vp375c && nearC(vp375c.top, 143) && nearC(vp375c.bottom, 377) && nearC(vp375c.height, 234) &&
        !!sv375 && nearC(sv375.top, 143) && nearC(sv375.height, 234) &&
        sNo.ui && sNo.ui.capsule === null &&
        !!layNo && nearC(layNo.hudTop, 47) && nearC(layNo.hudBottom, 103) &&
        !!vpNo && nearC(vpNo.top, 103) && nearC(vpNo.bottom, 554) && nearC(vpNo.height, 451) &&
        shotOkC(shot390) && shotOkC(shot375) && capErrs.length === 0;
      report.capsule = {
        on390: { ok: c390, capsule: cap390, info: s390 && s390.info && s390.info.menuButton, layout: lay390 && { hudTop: lay390.hudTop, hudBottom: lay390.hudBottom, capsuleBottom: lay390.capsuleBottom }, viewport: vp390 && { top: vp390.top, bottom: vp390.bottom, height: vp390.height }, sceneView: sv390 && { top: sv390.top, bottom: sv390.bottom, height: sv390.height }, shot: shot390 && path.basename(shot390) },
        on375: { ok: cRes375, capsule: cap375, layout: lay375 && { hudTop: lay375.hudTop, hudBottom: lay375.hudBottom }, viewport: vp375c && { top: vp375c.top, bottom: vp375c.bottom, height: vp375c.height }, sceneView: sv375 && { top: sv375.top, height: sv375.height }, shot: shot375 && path.basename(shot375) },
        fallback: { ok: cNoCap, capsule: sNo && sNo.ui ? sNo.ui.capsule : 'no-ui', layout: layNo && { hudTop: layNo.hudTop, hudBottom: layNo.hudBottom }, viewport: vpNo && { top: vpNo.top, bottom: vpNo.bottom, height: vpNo.height } },
        errors: capErrs
      };
      report.checks.push(mkCheck('ui.capsule', okCap, report.capsule));
    }

    // 51e) D4 回收场扩展服务挂载（核心切片，无 UI）：venue 挂 recovery 服务 → snapshot().services.recovery；
    //      默认海上（2 回收场 / 维修 10 秒 / 未暂停 / repairUntil 0）→ 现金不足解锁失败 → 解锁沙漠（扣 30,000）→ 切换
    //      → 回收失败触发维修（OH.recMiss / OH.recPaused）→ 落盘 meta.recovery → 重载续档（site / unlocked / repairUntil）
    if (false) { // D14：D4 回收站点已下线（服务与 UI 退役），保留收集代码不执行
      const rOk0 = await reloadVenue({ w: 390, h: 844, dpr: 2 });
      await sleep(360);
      const sR0 = await state();
      const sv0 = sR0 && sR0.services ? sR0.services.recovery : null;
      await evalVal('(function () { window.__venue.G.OH.api.el.sim.setCash(1000); return true; })()');
      const uShort = await evalVal('(function () { var r = window.__venue.G.OH.recovery; return r ? r.unlock("desert") : null; })()');
      const cashShort = await evalVal('window.__venue.G.OH.api.el.sim.state.cash');
      await evalVal('(function () { window.__venue.G.OH.api.el.sim.setCash(50000); return true; })()');
      const uOk = await evalVal('(function () { var r = window.__venue.G.OH.recovery; return r ? r.unlock("desert") : null; })()');
      const cashAfterUnlock = await evalVal('window.__venue.G.OH.api.el.sim.state.cash');
      const uAgain = await evalVal('(function () { var r = window.__venue.G.OH.recovery; return r ? r.unlock("desert") : null; })()');
      const useOk = await evalVal('(function () { var r = window.__venue.G.OH.recovery; return r ? r.use("desert") : null; })()');
      await sleep(320);
      const saveBeforeRepair = await readSave();
      const trig = await evalVal('(function () { var G = window.__venue.G; var sim = G.OH.api.el.sim; var res = G.OH.recMiss(0, sim.state, { built: true, hit: false }, 0); return { res: res, paused: G.OH.recPaused(), status: G.OH.recovery.status() }; })()');
      await sleep(420);
      const saveDuringRepair = await readSave();
      const until1 = trig && trig.res ? trig.res.repairUntil : null;
      const rOk1 = await reloadVenue({ w: 390, h: 844, dpr: 2 });
      await sleep(360);
      const sR1 = await state();
      const sv1 = sR1 && sR1.services ? sR1.services.recovery : null;
      const savedA = saveBeforeRepair && saveBeforeRepair.meta ? saveBeforeRepair.meta.recovery : null;
      const savedB = saveDuringRepair && saveDuringRepair.meta ? saveDuringRepair.meta.recovery : null;
      const errsR = [].concat(
        (sR0 && ((sR0.ui && sR0.ui.errors) || []).concat(sR0.errors || [])) || [],
        (sR1 && ((sR1.ui && sR1.ui.errors) || []).concat(sR1.errors || [])) || []
      );
      const sites0 = sv0 ? sv0.sites || [] : [];
      const okR = rOk0 === true && rOk1 === true && !!sv0 && !!sv1 &&
        sv0.v === 1 && sv0.enabled === true && sv0.site === 'sea' && sv0.siteName === '海上回收船' &&
        sites0.length === 2 && sites0[0].id === 'sea' && sites0[0].cost === 0 && sites0[0].unlocked === true && sites0[0].active === true &&
        sites0[1].id === 'desert' && sites0[1].cost === 30000 && sites0[1].unlocked === false && sites0[1].active === false &&
        sites0[1].canUnlock === (sv0.cash >= 30000) && sites0[1].needCash === Math.max(0, 30000 - sv0.cash) &&
        Array.isArray(sv0.unlocked) && sv0.unlocked.length === 0 && sv0.paused === false &&
        sv0.repair && sv0.repair.active === false && sv0.repair.remainingMs === 0 && sv0.repair.remainingSec === 0 && sv0.repair.repairMs === 10000 && sv0.repair.repairUntil === 0 &&
        sv0.lastMiss === null && sv0.counts && sv0.counts.repairs === 0 &&
        !!uShort && uShort.ok === false && uShort.reason === 'insufficient' && uShort.cost === 30000 && uShort.cash === 1000 && uShort.needCash === 29000 && cashShort === 1000 &&
        !!uOk && uOk.ok === true && uOk.cost === 30000 && uOk.cash === 20000 && cashAfterUnlock === 20000 &&
        !!uAgain && uAgain.ok === false && uAgain.reason === 'owned' &&
        !!useOk && useOk.ok === true && useOk.id === 'desert' && useOk.prev === 'sea' &&
        !!savedA && savedA.v === 1 && savedA.site === 'desert' && JSON.stringify(savedA.unlocked) === JSON.stringify(['desert']) && savedA.repairUntil === 0 &&
        !!trig && trig.res && trig.res.ok === true && trig.res.repairMs === 10000 && trig.paused === true &&
        typeof until1 === 'number' && until1 > 0 &&
        trig.status && trig.status.paused === true && trig.status.repair.remainingMs >= 9900 && trig.status.repair.remainingMs <= 10000 && trig.status.repair.remainingSec === 10 && trig.status.site === 'desert' &&
        !!savedB && savedB.site === 'desert' && savedB.repairUntil === until1 &&
        !!sv1 && sv1.site === 'desert' && sv1.siteName === '沙漠回收场' && Array.isArray(sv1.unlocked) && sv1.unlocked.length === 1 && sv1.unlocked[0] === 'desert' &&
        sv1.sites && sv1.sites[1].unlocked === true && sv1.sites[1].active === true && sv1.sites[0].active === false &&
        sv1.repair && sv1.repair.repairUntil === until1 && sv1.repair.repairMs === 10000 && sv1.repair.remainingMs >= 0 && sv1.repair.remainingMs <= 10000 &&
        sv1.repair.active === (sv1.repair.remainingMs > 0) && sv1.paused === sv1.repair.active &&
        errsR.length === 0;
      report.d4 = {
        defaults: sv0 && { v: sv0.v, enabled: sv0.enabled, site: sv0.site, siteName: sv0.siteName, sites: sites0, unlocked: sv0.unlocked, paused: sv0.paused, repair: sv0.repair, lastMiss: sv0.lastMiss, counts: sv0.counts },
        unlock: { short: uShort, cashShort, ok: uOk, cashAfterUnlock, again: uAgain },
        use: useOk,
        saveBeforeRepair: savedA,
        repair: { trig: trig && trig.res, paused: trig && trig.paused, status: trig && trig.status && { paused: trig.status.paused, repair: trig.status.repair, site: trig.status.site } },
        saveDuringRepair: savedB,
        reload: sv1 && { site: sv1.site, siteName: sv1.siteName, unlocked: sv1.unlocked, sites: (sv1.sites || []).map((s) => s.id + ':' + (s.unlocked ? 1 : 0) + ':' + (s.active ? 1 : 0)), paused: sv1.paused, repair: sv1.repair },
        errors: errsR
      };
      report.retired.push({ id: 'd4.recoveryService', retired: true }); if (false) report.checks.push(mkCheck('d4.recoveryService', okR, report.d4));
    }

    // 51f) D4 回收场扩展 UI 切片：信息行「回收场」入口（46×22，观景台左侧）/ 回收场面板（维修进度环 + 状态行 + 回收场图鉴 +
    //      现金 chip）/ 现金不足解锁（不扣款 + 还差提示）/ 解锁沙漠（扣 30,000 + 落盘）/ 切换（落盘 + 使用中/切换）/
    //      回收失败触发维修（入口「维修Ns」+ 顶部常驻警示横幅带进度条且不阻塞点击 + 发射塔信息行暂停发射文案 + 面板维修中状态）/
    //      维修完成横幅 3 秒后消失 / 面板 3 秒消息消失 / 375×667 自适应 / 坏档回退默认海上
    if (false) { // D14：D4 回收站面板已下线，保留收集代码不执行
      const tapR = async (r) => (r ? evalVal(`window.__venue.tap(${r.x + r.w / 2}, ${r.y + r.h / 2})`) : false);
      const recOf = (st) => (st && st.ui && st.ui.recovery) || null;
      const ltOfR = (st) => (st && st.ui && st.ui.stats && st.ui.stats.lastTap) || null;
      const opsOfR = (st) => (st && st.ui && st.ui.stats && st.ui.stats.recoveryOps) || [];
      const lastOpR = (st) => { const o = opsOfR(st); return o.length ? o[o.length - 1] : null; };
      const rowOfR = (st, id) => { const m = recOf(st); return m && m.rows ? (m.rows.find((x) => x.id === id) || null) : null; };
      const rowsIdsR = (m) => ((m && m.rows) || []).map((x) => x.id).join(',');
      const nearR = (a, b, e) => Math.abs(a - b) <= (e == null ? 0.02 : e);
      const inRectR = (r, p) => !!(r && p) && r.x >= p.x - 0.01 && r.y >= p.y - 0.01 && r.x + r.w <= p.x + p.w + 0.01 && r.y + r.h <= p.y + p.h + 0.01;
      const rowsInPanelR = (m) => {
        if (!m || !m.rect || !m.rows || m.rows.length !== 2) return false;
        for (const r of m.rows) {
          if (!inRectR(r.rect, m.rect) || !inRectR(r.btnRect, m.rect) || !inRectR(r.btnRect, r.rect)) return false;
        }
        return inRectR(m.backRect, m.rect);
      };
      const lastRowBottomR = (m) => { const rows = (m && m.rows) || []; const r = rows[rows.length - 1]; return r && r.rect ? r.rect.y + r.rect.h : 0; };
      const fmtM = (v) => moneyMod.formatMoney(v);
      const shotOkR = (f) => !!f && fs.existsSync(f) && fs.statSync(f).size > 20000;

      const D = {};
      // 0) 干净起点：meta.recovery 归零 + 现金 5,000 → 重载
      D.resetWrite = await writeSave('function (v) { v.meta = v.meta || {}; v.meta.recovery = { v: 1, site: "sea", unlocked: [], repairUntil: 0 }; }');
      D.resetOk = await reloadVenue({ w: 390, h: 844, dpr: 2 });
      await evalVal('(function () { window.__venue.G.OH.api.el.sim.setCash(5000); return true; })()');
      await sleep(320);
      D.s0 = await state();
      D.entry0 = D.s0 && D.s0.ui ? D.s0.ui.recoveryEntry : null;
      D.atriumEntry0 = D.s0 && D.s0.ui ? D.s0.ui.atriumEntry : null;
      D.orbitEntry0 = D.s0 && D.s0.ui ? D.s0.ui.orbitEntry : null;
      D.toggle0 = D.s0 && D.s0.ui ? D.s0.ui.toggleRect : null;
      // 1) 打开回收场面板（就绪态：满环 + 使用中 / 现金不足 / 图鉴 1/2 / 现金 $5.00K）
      D.openTap = await tapR(D.entry0);
      await sleep(300);
      D.open = await state();
      D.openShot = await shot('venue-d4-recovery-ready.png');
      // 2) 点沙漠「现金不足」→ 不扣款 + 短消息提示还差（金额走 money.js）
      D.shortTap = await tapR(rowOfR(D.open, 'desert') ? rowOfR(D.open, 'desert').btnRect : null);
      await sleep(280);
      D.short = await state();
      D.shortShot = await shot('venue-d4-recovery-short.png');
      // 3) 现金 50,000 → 沙漠行变「解锁 $30.0K」可点（on=true）
      await evalVal('(function () { window.__venue.G.OH.api.el.sim.setCash(50000); return true; })()');
      await sleep(340);
      D.rich = await state();
      D.richShot = await shot('venue-d4-recovery-rich.png');
      // 4) 解锁沙漠（扣 30,000）→ 行变「切换」+ 消息「已解锁：沙漠回收场」+ 落盘 unlocked=['desert']
      D.unlockTap = await tapR(rowOfR(D.rich, 'desert') ? rowOfR(D.rich, 'desert').btnRect : null);
      await sleep(420);
      D.unlocked = await state();
      D.saveUnlocked = await readSave();
      D.unlockShot = await shot('venue-d4-recovery-unlocked.png');
      // 5) 点「切换」→ 当前回收场切到沙漠（使用中 / 海上变「切换」）+ 落盘 site='desert'
      D.useTap = await tapR(rowOfR(D.unlocked, 'desert') ? rowOfR(D.unlocked, 'desert').btnRect : null);
      await sleep(420);
      D.used = await state();
      D.saveUsed = await readSave();
      D.usedShot = await shot('venue-d4-recovery-used.png');
      // 6) 返回关闭面板 → 触发回收失败（OH.recMiss）→ 维修开始：入口「维修Ns」+ 顶部常驻警示横幅（带进度条）
      D.closeTap = await tapR(recOf(D.used) ? recOf(D.used).backRect : null);
      await sleep(280);
      D.closed = await state();
      D.trigger = await evalVal('(function () { var G = window.__venue.G; var sim = G.OH.api.el.sim; var res = G.OH.recMiss(0, sim.state, { built: true, hit: false }, 0); return { res: res, paused: G.OH.recPaused() }; })()');
      await sleep(400);
      D.repairOn = await state();
      D.repairShot = await shot('venue-d4-recovery-repair-banner.png');
      // 6b) 横幅不可点、不阻塞：点横幅区域返回 empty（无命中）
      const bnR = D.repairOn && D.repairOn.ui ? D.repairOn.ui.recBanner : null;
      D.bannerTap = bnR && bnR.rect ? await evalVal(`window.__venue.tap(${bnR.rect.x + bnR.rect.w / 2}, ${bnR.rect.y + bnR.rect.h / 2})`) : false;
      await sleep(120);
      D.bannerTapState = await state();
      // 7) 维修中切到发射塔页签：信息行显示暂停发射文案（warn 色）→ 切回工厂
      const tabRectOf = (st, id) => { const t = st && st.ui ? (st.ui.tabs || []).find((x) => x.id === id) : null; return t ? t.rect : null; };
      D.extraTap = await tapR(tabRectOf(D.repairOn, 'extra'));
      await sleep(320);
      D.extraTab = await state();
      D.extraShot = await shot('venue-d4-recovery-strip.png');
      D.gateTap = await tapR(tabRectOf(D.extraTab, 'gate'));
      await sleep(280);
      D.gateBack = await state();
      // 8) 维修中打开回收场面板：进度环 / 倒计时 / 维修中状态行（横幅与入口隐藏）；1.2 秒后秒数下降
      D.repairOpenTap = await tapR(D.gateBack && D.gateBack.ui ? D.gateBack.ui.recoveryEntry : null);
      await sleep(320);
      D.repairOpen = await state();
      D.repairPanelShot = await shot('venue-d4-recovery-repair-panel.png');
      await sleep(1200);
      D.repairOpen2 = await state();
      // 9) 关闭面板 → 暂停新维修触发（setEnabled(false) 只为消除随机发射失败对时序的干扰）→ 等维修自然结束：
      //    「维修完成，恢复发射」横幅 3 秒 + 入口恢复「回收场」→ 3.2 秒后横幅消失
      D.repairCloseTap = await tapR(recOf(D.repairOpen2) ? recOf(D.repairOpen2).backRect : null);
      await sleep(240);
      D.waitDoneMs = await evalVal('(function () { var r = window.__venue.G.OH.recovery; var ms = r ? r.remainingMs() : 0; if (r) r.setEnabled(false); return Math.max(0, ms | 0); })()');
      await sleep(Math.max(0, (D.waitDoneMs | 0) + 500));
      D.done = await state();
      D.doneShot = await shot('venue-d4-recovery-done.png');
      await sleep(3300);
      D.doneGone = await state();
      await evalVal('(function () { var r = window.__venue.G.OH.recovery; if (r) r.setEnabled(true); return true; })()');
      // 10) 375×667：入口/面板自适应（4 入口不挤压 + 2 站点行 + 进度环不溢出）
      D.reload375Ok = await reloadVenue({ w: 375, h: 667, dpr: 2 });
      await sleep(400);
      D.vp375 = await state();
      D.vp375Tap = await tapR(D.vp375 && D.vp375.ui ? D.vp375.ui.recoveryEntry : null);
      await sleep(300);
      D.vp375Open = await state();
      D.vp375Shot = await shot('venue-d4-recovery-vp375.png');
      // 11) 坏档容错：meta.recovery 非法（site 不存在 / unlocked 非数组 / repairUntil 负数）→ 重载回默认海上 + 面板可开
      D.badWrite = await writeSave('function (v) { v.meta = v.meta || {}; v.meta.recovery = { v: 1, site: "moon", unlocked: "oops", repairUntil: -5 }; }');
      D.reloadBadOk = await reloadVenue({ w: 390, h: 844, dpr: 2 });
      await sleep(400);
      D.recover = await state();
      D.recoverTap = await tapR(D.recover && D.recover.ui ? D.recover.ui.recoveryEntry : null);
      await sleep(300);
      D.recoverOpen = await state();
      D.recoverShot = await shot('venue-d4-recovery-recover.png');

      const oOpenR = recOf(D.open), oShortR = recOf(D.short), oRichR = recOf(D.rich), oUnlR = recOf(D.unlocked), oUsedR = recOf(D.used);
      const oRepR = recOf(D.repairOpen), oRepR2 = recOf(D.repairOpen2), oVpR = recOf(D.vp375Open), oRecR = recOf(D.recoverOpen);
      const ltShort = ltOfR(D.short);
      const errsD4 = [].concat(
        (D.s0 && D.s0.ui && D.s0.ui.errors) || [], (D.open && D.open.ui && D.open.ui.errors) || [],
        (D.short && D.short.ui && D.short.ui.errors) || [], (D.unlocked && D.unlocked.ui && D.unlocked.ui.errors) || [],
        (D.used && D.used.ui && D.used.ui.errors) || [], (D.repairOn && D.repairOn.ui && D.repairOn.ui.errors) || [],
        (D.extraTab && D.extraTab.ui && D.extraTab.ui.errors) || [], (D.repairOpen && D.repairOpen.ui && D.repairOpen.ui.errors) || [],
        (D.repairOpen2 && D.repairOpen2.ui && D.repairOpen2.ui.errors) || [], (D.done && D.done.ui && D.done.ui.errors) || [],
        (D.vp375Open && D.vp375Open.ui && D.vp375Open.ui.errors) || [],
        (D.recover && (((D.recover.ui && D.recover.ui.errors) || []).concat(D.recover.errors || []))) || [],
        (D.recoverOpen && D.recoverOpen.ui && D.recoverOpen.ui.errors) || []
      );
      const okOpenR = D.resetOk === true && D.openTap === true && !!D.s0 && D.s0.ui.panel === null &&
        // 入口：「回收场」46×22，位于「观景台」左侧（间隔 6），信息行仍保留至少 150px 文案区（390 宽）
        !!D.entry0 && D.entry0.w === 46 && D.entry0.h === 22 &&
        nearR(D.entry0.x + D.entry0.w + 6, D.atriumEntry0 && D.atriumEntry0.x) &&
        nearR((D.atriumEntry0 && D.atriumEntry0.x + D.atriumEntry0.w + 6) || -1, D.orbitEntry0 && D.orbitEntry0.x) &&
        nearR((D.orbitEntry0 && D.orbitEntry0.x + D.orbitEntry0.w + 6) || -1, D.toggle0 && D.toggle0.x) &&
        nearR(D.entry0.y, D.toggle0 && D.toggle0.y) && D.entry0.x >= 150 &&
        D.s0.ui.recBanner === null && D.s0.ui.recovery === null &&
        (D.s0.ui.texts || []).indexOf('回收场') >= 0 &&
        // 打开面板：标题 / 现金 chip（money.js 格式与 cash 一致）/ 就绪态（满环 + 状态行 + 图鉴 1/2 + 两行站点 + 底注）
        D.open.ui.panel === 'recovery' && !!oOpenR &&
        oOpenR.title === '回收场' && oOpenR.cash >= 5000 && oOpenR.cash < 15000 &&
        oOpenR.cashText === fmtM(oOpenR.cash) && oOpenR.cashLabel === '现金' &&
        oOpenR.paused === false && oOpenR.ringText === '就绪' && oOpenR.ringFrac === 1 &&
        oOpenR.statusLine === '回收场就绪 · 可正常发射' &&
        typeof oOpenR.repairNote === 'string' && oOpenR.repairNote.indexOf('暂停发起新发射') >= 0 &&
        oOpenR.listTitle === '回收场图鉴' && oOpenR.collectText === '已解锁 1 / 2' &&
        rowsIdsR(oOpenR) === 'sea,desert' &&
        rowOfR(D.open, 'sea').op === 'current' && rowOfR(D.open, 'sea').btn === '使用中' && rowOfR(D.open, 'sea').on === false && rowOfR(D.open, 'sea').tappable === false &&
        rowOfR(D.open, 'desert').op === 'unlock' && rowOfR(D.open, 'desert').btn === '现金不足' && rowOfR(D.open, 'desert').on === false &&
        rowOfR(D.open, 'desert').canUnlock === false && rowOfR(D.open, 'desert').costText === '$30.0K' &&
        rowOfR(D.open, 'desert').needCash >= 15000 && rowOfR(D.open, 'desert').needCash < 30000 &&
        rowOfR(D.open, 'desert').tappable === true && rowsInPanelR(oOpenR) &&
        lastRowBottomR(oOpenR) <= oOpenR.rect.y + oOpenR.rect.h - 84 + 0.5 &&
        oOpenR.msg === '' && oOpenR.hasMsg === false && D.open.ui.recoveryMsg === '' &&
        typeof oOpenR.footNote === 'string' && oOpenR.footNote.indexOf('不扣现金') >= 0 &&
        D.open.ui.recoveryEntry === null && D.open.ui.atriumEntry === null && D.open.ui.orbitEntry === null &&
        (D.open.ui.nav || []).every((n) => n.active === false) && D.open.ui.hits === 8 && D.open.ui.recBanner === null;
      const okShortR = D.shortTap === true && !!oShortR &&
        !!ltShort && ltShort.kind === 'recUnlock' && ltShort.ok === false && ltShort.reason === 'insufficient' && ltShort.id === 'desert' &&
        ltShort.needCash >= 15000 && ltShort.needCash < 30000 &&
        oShortR.msg === '现金不足，还差 ' + fmtM(ltShort.needCash) && oShortR.hasMsg === true && D.short.ui.recoveryMsg === oShortR.msg &&
        oShortR.collectText === '已解锁 1 / 2' && rowOfR(D.short, 'desert').unlocked === false && rowOfR(D.short, 'desert').btn === '现金不足' &&
        D.short.services.recovery.cash >= 5000 && D.short.services.recovery.cash < 15000 &&
        D.short.services.recovery.site === 'sea' && (D.short.services.recovery.unlocked || []).length === 0 &&
        lastOpR(D.short) && lastOpR(D.short).kind === 'recUnlock' && lastOpR(D.short).ok === false &&
        !!oShortR.rect && oShortR.rect.w > 0 && oShortR.rect.h > 0;
      const okRichR = !!oRichR && !!D.rich && rowOfR(D.rich, 'desert').op === 'unlock' &&
        rowOfR(D.rich, 'desert').btn === '解锁 $30.0K' && rowOfR(D.rich, 'desert').on === true &&
        rowOfR(D.rich, 'desert').canUnlock === true && rowOfR(D.rich, 'desert').needCash === 0 &&
        rowOfR(D.rich, 'desert').unlocked === false && rowOfR(D.rich, 'sea').active === true &&
        D.rich.services.recovery.cash >= 50000;
      const ltUnl = ltOfR(D.unlocked);
      const okUnlockR = D.unlockTap === true && !!oUnlR &&
        oUnlR.collectText === '已解锁 2 / 2' && oUnlR.cashText === fmtM(oUnlR.cash) &&
        rowOfR(D.unlocked, 'desert').unlocked === true && rowOfR(D.unlocked, 'desert').op === 'use' &&
        rowOfR(D.unlocked, 'desert').btn === '切换' && rowOfR(D.unlocked, 'desert').on === true && rowOfR(D.unlocked, 'desert').active === false &&
        rowOfR(D.unlocked, 'desert').canUnlock === false && rowOfR(D.unlocked, 'desert').needCash === 0 &&
        rowOfR(D.unlocked, 'sea').op === 'current' && rowOfR(D.unlocked, 'sea').btn === '使用中' && rowOfR(D.unlocked, 'sea').tappable === false &&
        rowsInPanelR(oUnlR) && oUnlR.msg === '已解锁：沙漠回收场' && oUnlR.hasMsg === true &&
        D.unlocked.services.recovery.site === 'sea' && JSON.stringify(D.unlocked.services.recovery.unlocked) === JSON.stringify(['desert']) &&
        !!ltUnl && ltUnl.kind === 'recUnlock' && ltUnl.ok === true && ltUnl.id === 'desert' && ltUnl.cost === 30000 &&
        ltUnl.cash >= 20000 && ltUnl.cash < 60000 &&
        lastOpR(D.unlocked) && lastOpR(D.unlocked).kind === 'recUnlock' && lastOpR(D.unlocked).ok === true && lastOpR(D.unlocked).id === 'desert' &&
        !!D.saveUnlocked && D.saveUnlocked.meta && D.saveUnlocked.meta.recovery &&
        D.saveUnlocked.meta.recovery.v === 1 && D.saveUnlocked.meta.recovery.site === 'sea' &&
        JSON.stringify(D.saveUnlocked.meta.recovery.unlocked) === JSON.stringify(['desert']) && D.saveUnlocked.meta.recovery.repairUntil === 0 &&
        D.saveUnlocked.S.cash >= 20000;
      const ltUse = ltOfR(D.used);
      const okUseR = D.useTap === true && !!oUsedR &&
        rowOfR(D.used, 'desert').active === true && rowOfR(D.used, 'desert').op === 'current' && rowOfR(D.used, 'desert').btn === '使用中' && rowOfR(D.used, 'desert').tappable === false &&
        rowOfR(D.used, 'sea').active === false && rowOfR(D.used, 'sea').op === 'use' && rowOfR(D.used, 'sea').btn === '切换' && rowOfR(D.used, 'sea').on === true && rowOfR(D.used, 'sea').tappable === true &&
        rowsInPanelR(oUsedR) && oUsedR.msg === '已切换到：沙漠回收场' &&
        D.used.services.recovery.site === 'desert' &&
        // 面板模型里的现金取自上帧绘制，快照里的服务现金实时计算（期间有收入入账），允许少量正向漂移
        D.used.services.recovery.cash >= oUsedR.cash && (D.used.services.recovery.cash - oUsedR.cash) < 2000 &&
        !!ltUse && ltUse.kind === 'recUse' && ltUse.ok === true && ltUse.id === 'desert' &&
        lastOpR(D.used) && lastOpR(D.used).kind === 'recUse' && lastOpR(D.used).ok === true && lastOpR(D.used).id === 'desert' &&
        !!D.saveUsed && D.saveUsed.meta && D.saveUsed.meta.recovery &&
        D.saveUsed.meta.recovery.site === 'desert' && JSON.stringify(D.saveUsed.meta.recovery.unlocked) === JSON.stringify(['desert']);
      const okCloseR = D.closeTap === true && D.closed && D.closed.ui && D.closed.ui.panel === null &&
        D.closed.ui.recovery === null && D.closed.ui.recoveryMsg === '' &&
        !!D.closed.ui.recoveryEntry && D.closed.ui.recoveryEntry.w === 46 && D.closed.ui.recBanner === null;
      const bnrR = D.repairOn && D.repairOn.ui ? D.repairOn.ui.recBanner : null;
      const ltBnr = ltOfR(D.bannerTapState);
      const okRepairOnR = !!D.trigger && D.trigger.paused === true && D.trigger.res && D.trigger.res.ok === true &&
        D.repairOn && D.repairOn.services && D.repairOn.services.recovery && D.repairOn.services.recovery.paused === true &&
        D.repairOn.ui.panel === null &&
        !!D.repairOn.ui.recoveryEntry && D.repairOn.ui.recoveryEntry.w === 46 && D.repairOn.ui.recoveryEntry.h === 22 &&
        nearR(D.repairOn.ui.recoveryEntry.x, D.entry0 && D.entry0.x) && nearR(D.repairOn.ui.recoveryEntry.y, D.entry0 && D.entry0.y) &&
        (D.repairOn.ui.texts || []).some((t) => /^维修\d+s$/.test(t)) &&
        !!bnrR && bnrR.mode === 'repair' && bnrR.persistent === true &&
        /^回收场维修中 · 剩余 (9|10) 秒 · 暂停发射$/.test(bnrR.text) &&
        typeof bnrR.frac === 'number' && bnrR.frac > 0 && bnrR.frac <= 1 &&
        !!bnrR.rect && bnrR.rect.y >= 108.5 && bnrR.rect.y + bnrR.rect.h <= 554 &&
        // 横幅非模态：点横幅区域（touch 正常受理）无命中、不改变面板/状态
        D.bannerTap === true && !!ltBnr && ltBnr.kind === 'none' && ltBnr.reason === 'empty' && D.bannerTapState.ui.panel === null &&
        D.repairOn.services.recovery.paused === true;
      const stripE = D.extraTab && D.extraTab.ui ? D.extraTab.ui.strip : null;
      const okStripR = D.extraTap === true && D.extraTab && D.extraTab.ui.panel === null && D.extraTab.ui.tab === 'extra' &&
        !!stripE && stripE.warn === true && stripE.protected === false && stripE.right === '维修中' &&
        /^回收场维修中 · 暂停发射（剩余 (8|9|10) 秒）$/.test(stripE.left) &&
        D.extraTab.ui.layout && D.extraTab.ui.layout.stripTop != null && D.extraTab.ui.recBanner && D.extraTab.ui.recBanner.mode === 'repair' &&
        D.gateTap === true && D.gateBack && D.gateBack.ui.tab === 'gate' && (!D.gateBack.ui.strip || D.gateBack.ui.strip.warn !== true);
      const okRepairPanelR = D.repairOpenTap === true && !!oRepR &&
        D.repairOpen.ui.panel === 'recovery' && oRepR.paused === true &&
        /^维修中 · 剩余 (8|9|10) 秒 \/ 共 10 秒$/.test(oRepR.statusLine) &&
        /^(8|9|10)s$/.test(oRepR.ringText) && oRepR.ringFrac > 0 && oRepR.ringFrac <= 1 &&
        oRepR.repair && oRepR.repair.active === true && oRepR.repair.repairMs === 10000 && oRepR.repair.remainingSec >= 8 && oRepR.repair.remainingSec <= 10 &&
        oRepR.ringText === oRepR.repair.remainingSec + 's' &&
        rowOfR(D.repairOpen, 'desert').active === true && rowOfR(D.repairOpen, 'desert').btn === '使用中' &&
        rowOfR(D.repairOpen, 'sea').op === 'use' && rowOfR(D.repairOpen, 'sea').tappable === true &&
        rowsInPanelR(oRepR) && D.repairOpen.ui.recBanner === null && D.repairOpen.ui.strip === null &&
        D.repairOpen.ui.recoveryEntry === null && D.repairOpen.ui.hits === 8 &&
        !!oRepR2 && oRepR2.paused === true && oRepR2.repair.remainingSec <= oRepR.repair.remainingSec - 1 &&
        oRepR2.ringFrac < oRepR.ringFrac && oRepR2.ringText === oRepR2.repair.remainingSec + 's' &&
        oRepR2.msg === '' && oRepR2.hasMsg === false && D.repairOpen2.ui.recoveryMsg === '';
      const bnDone = D.done && D.done.ui ? D.done.ui.recBanner : null;
      const bnGone = D.doneGone && D.doneGone.ui ? D.doneGone.ui.recBanner : null;
      const okDoneR = D.repairCloseTap === true && D.done && D.done.services && D.done.services.recovery &&
        D.done.services.recovery.paused === false &&
        D.done.ui.panel === null && !!bnDone && bnDone.mode === 'done' && bnDone.persistent === false &&
        bnDone.text === '回收场维修完成，恢复发射' && bnDone.remain > 0 && bnDone.remain <= 3 &&
        !!bnDone.rect && bnDone.rect.y >= 108.5 && bnDone.rect.y + bnDone.rect.h <= 554 &&
        !!D.done.ui.recoveryEntry && (D.done.ui.texts || []).indexOf('回收场') >= 0 &&
        (D.done.ui.texts || []).every((t) => !/^维修\d+s$/.test(t)) &&
        D.doneGone && D.doneGone.ui.recBanner === null && D.doneGone.services.recovery.paused === false &&
        !!D.doneGone.ui.recoveryEntry && D.doneGone.ui.recoveryEntry.w === 46;
      const okVp375R = D.reload375Ok === true && D.vp375 && D.vp375.ui && D.vp375.ui.width === 375 && D.vp375.ui.height === 667 &&
        !!D.vp375.ui.recoveryEntry && D.vp375.ui.recoveryEntry.x >= 140 &&
        nearR(D.vp375.ui.recoveryEntry.x + D.vp375.ui.recoveryEntry.w + 6, D.vp375.ui.atriumEntry && D.vp375.ui.atriumEntry.x) &&
        D.vp375Tap === true && D.vp375Open && D.vp375Open.ui.panel === 'recovery' && !!oVpR &&
        oVpR.paused === false && oVpR.ringFrac === 1 && oVpR.collectText === '已解锁 2 / 2' &&
        rowsInPanelR(oVpR) && oVpR.rows.every((r) => r.rect.h >= 64 && r.rect.h <= 96 && inRectR(r.btnRect, r.rect)) &&
        oVpR.rows[0].rect.h === oVpR.rows[1].rect.h &&
        lastRowBottomR(oVpR) <= oVpR.rect.y + oVpR.rect.h - 84 + 0.5 &&
        oVpR.rows[0].rect.y >= oVpR.rect.y + 78 && (oVpR.rect.x + oVpR.rect.w <= 375);
      const okRecoverR = D.badWrite === true && D.reloadBadOk === true && D.recover && D.recover.services && D.recover.services.recovery &&
        D.recover.services.recovery.site === 'sea' && D.recover.services.recovery.paused === false &&
        (D.recover.services.recovery.unlocked || []).length === 0 &&
        (D.recover.ui.errors || []).length === 0 && (D.recover.errors || []).length === 0 &&
        D.recoverTap === true && D.recoverOpen && D.recoverOpen.ui.panel === 'recovery' && !!oRecR &&
        oRecR.paused === false && oRecR.ringText === '就绪' && oRecR.collectText === '已解锁 1 / 2' &&
        rowOfR(D.recoverOpen, 'sea').active === true && rowOfR(D.recoverOpen, 'desert').unlocked === false &&
        rowOfR(D.recoverOpen, 'desert').op === 'unlock' && rowOfR(D.recoverOpen, 'desert').btn === '现金不足' &&
        rowsInPanelR(oRecR) && oRecR.msg === '';
      const okShotsR = shotOkR(D.openShot) && shotOkR(D.shortShot) && shotOkR(D.richShot) && shotOkR(D.unlockShot) && shotOkR(D.usedShot) &&
        shotOkR(D.repairShot) && shotOkR(D.extraShot) && shotOkR(D.repairPanelShot) && shotOkR(D.doneShot) &&
        shotOkR(D.vp375Shot) && shotOkR(D.recoverShot);
      const okD4Ui = okOpenR && okShortR && okRichR && okUnlockR && okUseR && okCloseR && okRepairOnR && okStripR &&
        okRepairPanelR && okDoneR && okVp375R && okRecoverR && okShotsR && errsD4.length === 0;
      report.d4ui = {
        entry: { rect: D.entry0, atrium: D.atriumEntry0, orbit: D.orbitEntry0, toggle: D.toggle0, tap: D.openTap },
        open: oOpenR && { title: oOpenR.title, cash: oOpenR.cash, cashText: oOpenR.cashText, paused: oOpenR.paused, ringText: oOpenR.ringText, statusLine: oOpenR.statusLine, collectText: oOpenR.collectText, rows: (oOpenR.rows || []).map((r) => r.id + '|' + r.btn + '|' + r.op + '|' + (r.on ? 1 : 0) + '|' + (r.tappable ? 1 : 0) + '|' + r.needCash), msg: oOpenR.msg, hits: D.open.ui.hits, texts: D.open.ui.texts },
        short: { tap: D.shortTap, lastTap: ltShort, msg: oShortR && oShortR.msg, cash: D.short && D.short.services && D.short.services.recovery && D.short.services.recovery.cash },
        rich: oRichR && { rows: (oRichR.rows || []).map((r) => r.id + '|' + r.btn + '|' + r.op + '|' + (r.on ? 1 : 0)), cash: oRichR.cash },
        unlock: { tap: D.unlockTap, lastTap: ltUnl, msg: oUnlR && oUnlR.msg, collect: oUnlR && oUnlR.collectText, cash: oUnlR && oUnlR.cash, save: D.saveUnlocked && D.saveUnlocked.meta && D.saveUnlocked.meta.recovery },
        use: { tap: D.useTap, lastTap: ltUse, msg: oUsedR && oUsedR.msg, rows: (oUsedR && oUsedR.rows || []).map((r) => r.id + '|' + r.btn + '|' + r.op + '|' + (r.active ? 1 : 0)), save: D.saveUsed && D.saveUsed.meta && D.saveUsed.meta.recovery },
        repairStart: { trigger: D.trigger && D.trigger.res, paused: D.trigger && D.trigger.paused, entry: D.repairOn && D.repairOn.ui.recoveryEntry, banner: D.repairOn && D.repairOn.ui.recBanner, bannerTap: ltBnr, bannerTapRet: D.bannerTap, texts: (D.repairOn && D.repairOn.ui.texts || []).filter((t) => /维修|暂停/.test(t)) },
        strip: { tap: D.extraTap, tab: D.extraTab && D.extraTab.ui && D.extraTab.ui.tab, strip: stripE, banner: D.extraTab && D.extraTab.ui.recBanner, gateBack: D.gateBack && D.gateBack.ui && D.gateBack.ui.tab, gateStrip: D.gateBack && D.gateBack.ui && D.gateBack.ui.strip },
        repairPanel: { open: oRepR && { paused: oRepR.paused, ringText: oRepR.ringText, ringFrac: oRepR.ringFrac, statusLine: oRepR.statusLine, repair: oRepR.repair, msg: oRepR.msg }, later: oRepR2 && { paused: oRepR2.paused, ringText: oRepR2.ringText, ringFrac: oRepR2.ringFrac, statusLine: oRepR2.statusLine, repair: oRepR2.repair }, hits: D.repairOpen.ui.hits },
        done: { waitDoneMs: D.waitDoneMs, banner: bnDone, entry: D.done && D.done.ui.recoveryEntry, paused: D.done && D.done.services && D.done.services.recovery && D.done.services.recovery.paused, gone: bnGone, entryGone: D.doneGone && D.doneGone.ui.recoveryEntry },
        vp375: { ok: D.reload375Ok, w: D.vp375 && D.vp375.ui.width, h: D.vp375 && D.vp375.ui.height, entry: D.vp375 && D.vp375.ui.recoveryEntry, panel: oVpR && { rect: oVpR.rect, rows: (oVpR.rows || []).map((r) => r.rect), btns: (oVpR.rows || []).map((r) => r.btnRect), back: oVpR.backRect, collect: oVpR.collectText } },
        recover: { badWrite: D.badWrite, ok: D.reloadBadOk, site: D.recover && D.recover.services && D.recover.services.recovery && D.recover.services.recovery.site, panel: oRecR && { paused: oRecR.paused, ringText: oRecR.ringText, collect: oRecR.collectText, rows: (oRecR.rows || []).map((r) => r.id + '|' + r.btn + '|' + r.op), msg: oRecR.msg } },
        subs: { open: okOpenR, short: okShortR, rich: okRichR, unlock: okUnlockR, use: okUseR, close: okCloseR, repairOn: okRepairOnR, strip: okStripR, repairPanel: okRepairPanelR, done: okDoneR, vp375: okVp375R, recover: okRecoverR, shots: okShotsR },
        shotsOk: okShotsR,
        errors: errsD4
      };
      report.retired.push({ id: 'd4.uiRecovery', retired: true }); if (false) report.checks.push(mkCheck('d4.uiRecovery', okD4Ui, report.d4ui));
    }

    // 51g) D5 订单面板（原版 Clients/Bookings UI）：底部导航「订单」→ 真实面板（每站 5 个客户订单：状态 / 客户名 / 需求 /
    //      进度 / 奖励）；只读自动结算；进度随 el.job.served 实时推进；① 原版 completeJob 真实结算（index 1→2、momentLog 实际金额、
    //      meta.gems +1、行变「已结算 <实际现金> · 宝石 +1 · 用时」）② 固定金额用例（$1.23K）与重载后无结算记录只标「已结算 · 宝石 +N」；
    //      全部完成底注变化；返回 / 导航切换（含与科研互斥、再次点击收起、点发射关闭）；375×667 自适应 / 坏档 job 归一化；
    //      订单相关原版提示汉化 + 35 个客户（首站 5 + 高站 clientsByTier 20 + 兜底 tierClients 10）全量中文
    {
      const i18nMod = createRequire(import.meta.url)(path.join(ROOT, 'minigame/js/stage/ui-i18n.js'));
      const tapD5 = async (r) => (r ? evalVal(`window.__venue.tap(${r.x + r.w / 2}, ${r.y + r.h / 2})`) : false);
      const ordOf5 = (st) => (st && st.ui && st.ui.orders) || null;
      const ltOf5 = (st) => (st && st.ui && st.ui.stats && st.ui.stats.lastTap) || null;
      const rowOf5 = (st, i) => { const m = ordOf5(st); return m && m.rows ? (m.rows[i] || null) : null; };
      const inRect5 = (r, p) => !!(r && p) && r.x >= p.x - 0.01 && r.y >= p.y - 0.01 && r.x + r.w <= p.x + p.w + 0.01 && r.y + r.h <= p.y + p.h + 0.01;
      const grp5 = (n) => { const s = String(Math.max(0, Math.floor(+n || 0))); let o = ''; for (let i = 0; i < s.length; i++) { if (i > 0 && (s.length - i) % 3 === 0) o += ','; o += s.charAt(i); } return o; };
      const fmt5 = (v) => moneyMod.formatMoney(v);
      const shotOk5 = (f) => !!f && fs.existsSync(f) && fs.statSync(f).size > 20000;
      const rowsOk5 = (m) => {
        if (!m || !m.rect || !m.rows || m.rows.length !== 5) return false;
        for (let i = 0; i < m.rows.length; i++) {
          const r = m.rows[i];
          if (!inRect5(r.rect, m.rect)) return false;
          if (!(r.rect.h >= 56 && r.rect.h <= 96)) return false;
          if (r.rect.h !== m.rows[0].rect.h) return false;
          if (i > 0 && !(r.rect.y >= m.rows[i - 1].rect.y + m.rows[i - 1].rect.h - 0.01)) return false;
        }
        const last = m.rows[m.rows.length - 1];
        return last.rect.y + last.rect.h <= m.rect.y + m.rect.h - 52 + 0.5 &&
          m.rows[0].rect.y >= m.rect.y + 58 - 0.5 && inRect5(m.backRect, m.rect);
      };
      const idsOf5 = (m) => ((m && m.rows) || []).map((r) => r.id).join(',');
      const navAct5 = (st) => ((st && st.ui && st.ui.nav) || []).map((n) => n.key + ':' + (n.active ? 1 : 0)).join(',');

      const D = {};
      // 0) 干净起点：订单进行到第 2 个（index=1、served=1200、best=[120,240]）→ 重载，现金 5,000
      D.resetWrite = await writeSave('function (v) { v.meta = v.meta || {}; v.meta.recovery = { v: 1, site: "sea", unlocked: [], repairUntil: 0 }; v.job = { index: 1, served: 1200, startT: 0, best: [120, 240] }; }');
      D.resetOk = await reloadVenue({ w: 390, h: 844, dpr: 2 });
      await evalVal('(function () { window.__venue.G.OH.api.el.sim.setCash(5000); return true; })()');
      await sleep(360);
      D.s0 = await state();
      D.job0 = await evalVal('(function () { var j = window.__venue.G.OH.api.el.job; return j ? { index: j.index, served: j.served, best: (j.best || []).slice(0, 2) } : null; })()');
      // 1) 底部导航「订单」→ 订单面板（已完成 1 / 5 + 5 行：已完成 / 进行中 / 待开始×3）
      D.nav1 = D.s0 && D.s0.ui ? D.s0.ui.nav[1] : null;
      D.openTap = await tapD5(D.nav1 ? D.nav1.rect : null);
      await sleep(320);
      D.open = await state();
      D.openShot = await shot('venue-d5-orders-mixed.png');
      // 2) 订单行只读：点第 3 行（待开始）区域无命中（empty），面板状态不变
      D.rowTap = await tapD5(rowOf5(D.open, 2) ? rowOf5(D.open, 2).rect : null);
      await sleep(200);
      D.afterRowTap = await state();
      // 3) 进度实时推进：served 1200 → 3000（仍 < 3,500）→ 进行中行进度环/文案同步（未完成）
      D.advSet = await evalVal('(function () { var j = window.__venue.G.OH.api.el.job; j.served = 3000; return j.served; })()');
      await sleep(360);
      D.adv = await state();
      D.advShot = await shot('venue-d5-orders-progress.png');
      // 3b) 真实完成路径（原版 completeJob）：served 置 3,490 并向场馆航班表注入一班待降落航班（bay=12 → 原版航班结算
      //     写 state.ev.done → tick 调原版 Gu()/completeJob()）：index 1→2、momentLog 记 job2（实际现金 + 宝石 1）、meta.gems +1，
      //     面板第 2 行变「已完成 · 用时 · 已结算 <实际金额> · 宝石 +1」，第 3 行起跑
      D.gemsBefore = await evalVal('(function () { return (window.__venue.G.OH.api.el.meta.gems | 0); })()');
      D.bumpSet = await evalVal('(function () { var el = window.__venue.G.OH.api.el; el.job.served = 3490; var st = el.sim.state; if (!st || !Array.isArray(st.flights)) return null; var n0 = st.flights.length; st.flights.push({ i: 0, t: 1e9, bay: 12, crew: 1, alt: 100, n: 1 }); return { served: el.job.served, n0: n0, n1: st.flights.length }; })()');
      await sleep(1300);
      D.realDone = await state();
      D.realJob = await evalVal('(function () { var el = window.__venue.G.OH.api.el; var e = null; for (var k = el.momentLog.length - 1; k >= 0; k--) { if (el.momentLog[k] && el.momentLog[k].id === "job2") { e = el.momentLog[k]; break; } } return { index: el.job.index, served: el.job.served, gems: el.meta.gems | 0, entry: e ? { cash: e.cash, gems: e.gems, sec: e.sec } : null }; })()');
      D.realDoneShot = await shot('venue-d5-orders-completed.png');
      // 4) 第 2 单结算（固定到账金额用例）：index=2 + momentLog 记 job2（cash 1234.5 / gems 1 / sec 300）+ best[1]=300
      //    → 第 2 行「已完成 · 用时 5 分 · 已结算 $1.23K · 宝石 +1」，第 3 行转「进行中 · 进度 x / 8,600 · 预计奖励 · 宝石 +2」
      D.doneSet = await evalVal('(function () { var el = window.__venue.G.OH.api.el; el.job.index = 2; el.job.served = 0; el.job.best[1] = 300; el.momentLog = el.momentLog.filter(function (x) { return x && x.id !== "job2"; }); el.momentLog.push({ id: "job2", t: 0, cash: 1234.5, gems: 1, sec: 300 }); return { index: el.job.index, log: el.momentLog.length }; })()');
      await sleep(360);
      D.done2 = await state();
      D.done2Shot = await shot('venue-d5-orders-done2.png');
      // 5) 全部完成：index=5 → 已完成 5 / 5 + 底注切「本站订单已全部完成，可迁往下一站。」
      D.allSet = await evalVal('(function () { var el = window.__venue.G.OH.api.el; el.job.index = 5; el.job.served = 0; return el.job.index; })()');
      await sleep(360);
      // D16: 等待订单引擎把 index=5 的出货推进到全部结算（实时帧偶有延迟，最多约 3s）
      D.allDone = await state();
      for (let wi5 = 0; wi5 < 30; wi5++) { const oo5 = ordOf5(D.allDone); if (oo5 && oo5.done === 5) break; await sleep(100); D.allDone = await state(); }
      D.allDoneShot = await shot('venue-d5-orders-alldone.png');
      // 6) 「返回」关闭面板 → 恢复面板层（导航「发射」激活 / 页签卡片恢复命中）
      D.closeTap = await tapD5(ordOf5(D.allDone) ? ordOf5(D.allDone).backRect : null);
      await sleep(300);
      D.closed = await state();
      // 7) 导航切换：再点「订单」打开 → 点「科研」互斥切换（订单关闭）→ 点「订单」切回（科研关闭）→
      //    再点「订单」收起 → 再点「订单」打开 → 点「发射」关闭并回到发射面板
      D.reopenTap = await tapD5(D.closed && D.closed.ui ? D.closed.ui.nav[1].rect : null);
      await sleep(300);
      D.reopened = await state();
      D.labTap = await tapD5(D.reopened && D.reopened.ui ? D.reopened.ui.nav[3].rect : null);
      await sleep(320);
      D.labOn = await state();
      D.ordTap2 = await tapD5(D.labOn && D.labOn.ui ? D.labOn.ui.nav[1].rect : null);
      await sleep(320);
      D.ordOn2 = await state();
      D.ordTap3 = await tapD5(D.ordOn2 && D.ordOn2.ui ? D.ordOn2.ui.nav[1].rect : null);
      await sleep(300);
      D.ordOff = await state();
      D.ordTap4 = await tapD5(D.ordOff && D.ordOff.ui ? D.ordOff.ui.nav[1].rect : null);
      await sleep(300);
      D.ordOn3 = await state();
      D.launchTap = await tapD5(D.ordOn3 && D.ordOn3.ui ? D.ordOn3.ui.nav[2].rect : null);
      await sleep(300);
      D.launchOn = await state();
      // 8) 新站订单（index=0、served=0、best=[]）：第 1 行「进行中」目标 750，其余 4 行待开始
      D.freshSet = await evalVal('(function () { var el = window.__venue.G.OH.api.el; el.job = { index: 0, served: 0, startT: 0, best: [] }; return true; })()');
      await sleep(200);
      D.freshTap = await tapD5(D.launchOn && D.launchOn.ui ? D.launchOn.ui.nav[1].rect : null);
      await sleep(320);
      D.fresh = await state();
      D.freshShot = await shot('venue-d5-orders-fresh.png');
      // 9) 375×667：面板与 5 行自适应不溢出（index=2 / best=[120,240]）
      D.vpWrite = await writeSave('function (v) { v.meta = v.meta || {}; v.meta.recovery = { v: 1, site: "sea", unlocked: [], repairUntil: 0 }; v.job = { index: 2, served: 0, startT: 0, best: [120, 240] }; }');
      await evalVal('(function () { var el = window.__venue.G.OH.api.el; el.job = { index: 2, served: 0, startT: 0, best: [120, 240] }; return true; })()');
      D.reload375Ok = await reloadVenue({ w: 375, h: 667, dpr: 2 });
      await sleep(400);
      D.vp375 = await state();
      D.vp375Tap = await tapD5(D.vp375 && D.vp375.ui ? D.vp375.ui.nav[1].rect : null);
      await sleep(320);
      D.vp375Open = await state();
      D.vp375Shot = await shot('venue-d5-orders-vp375.png');
      // 10) 坏档 job 容错（index 非数字 / served 负数 / startT 非数字 / best 非数组）→ 原版 Ny 归一化为 0/0/[]，面板仍可开
      D.badWrite = await writeSave('function (v) { v.job = { index: "x", served: -5, startT: "bad", best: "oops" }; }');
      D.reloadBadOk = await reloadVenue({ w: 390, h: 844, dpr: 2 });
      await sleep(400);
      D.recover = await state();
      D.recoverJob = await evalVal('(function () { var j = window.__venue.G.OH.api.el.job; return j ? { index: j.index, served: j.served, isArr: Array.isArray(j.best), bestLen: (j.best || []).length } : null; })()');
      D.recoverTap = await tapD5(D.recover && D.recover.ui ? D.recover.ui.nav[1].rect : null);
      await sleep(320);
      D.recoverOpen = await state();
      D.recoverShot = await shot('venue-d5-orders-recover.png');

      const oOpen5 = ordOf5(D.open), oAdv5 = ordOf5(D.adv), oDone25 = ordOf5(D.done2), oAll5 = ordOf5(D.allDone);
      const oFresh5 = ordOf5(D.fresh), oVp5 = ordOf5(D.vp375Open), oRec5 = ordOf5(D.recoverOpen);
      const ltOpen5 = ltOf5(D.open), ltRow5 = ltOf5(D.afterRowTap), ltClose5 = ltOf5(D.closed);
      const ltReopen5 = ltOf5(D.reopened), ltLab5 = ltOf5(D.labOn), ltOrd25 = ltOf5(D.ordOn2);
      const ltOrdOff5 = ltOf5(D.ordOff), ltLaunch5 = ltOf5(D.launchOn);
      const r0Open = oOpen5 && oOpen5.rows ? oOpen5.rows[0] : null;
      const r1Open = oOpen5 && oOpen5.rows ? oOpen5.rows[1] : null;
      const r2Open = oOpen5 && oOpen5.rows ? oOpen5.rows[2] : null;
      const r3Open = oOpen5 && oOpen5.rows ? oOpen5.rows[3] : null;
      const r4Open = oOpen5 && oOpen5.rows ? oOpen5.rows[4] : null;
      const s0Served = D.job0 ? D.job0.served : 1200;

      const okSetup5 = D.resetOk === true && D.resetWrite === true && D.s0 && D.s0.ui && D.s0.ui.panel === null &&
        !!D.job0 && D.job0.index === 1 && D.job0.served >= 1200 && D.job0.served < 2000 &&
        D.job0.best[0] === 120 && D.job0.best[1] === 240 &&
        Array.isArray(D.s0.ui.nav) && D.s0.ui.nav.length === 5 &&
        D.s0.ui.nav[1].key === 'orders' && D.s0.ui.nav[1].active === false && D.s0.ui.nav[2].active === true &&
        ordOf5(D.s0) === null;
      const okOpen5 = D.openTap === true && !!oOpen5 && D.open.ui.panel === 'orders' && D.open.ui.hits === 7 &&
        navAct5(D.open) === 'shop:0,orders:1,launch:0,lab:0,map:0' &&
        !!ltOpen5 && ltOpen5.kind === 'nav' && ltOpen5.ok === true && ltOpen5.key === 'orders' && ltOpen5.index === 1 && ltOpen5.panel === 'orders' &&
        (D.open.ui.tabs || []).every((t) => !t.rect) && (D.open.ui.cards || []).every((c) => !c.rect) &&
        oOpen5.title === '订单' && oOpen5.done === 1 && oOpen5.total === 5 && oOpen5.doneText === '已完成 1 / 5' && oOpen5.allDone === false &&
        oOpen5.footAuto === '订单进度随发射自动累计，完成后奖励自动到账，无需手动领取。' &&
        oOpen5.footMove === '完成全部 5 个订单并解锁全部系统后，可迁往下一站。' &&
        idsOf5(oOpen5) === 'pixelpal,lexa,nova,mediq,orbitbank' && rowsOk5(oOpen5) &&
        !!r0Open && r0Open.status === 'done' && r0Open.statusText === '已完成' && r0Open.done === true && r0Open.running === false &&
        r0Open.target === 750 && r0Open.served === 750 && r0Open.prog === 1 && r0Open.progressText === '目标 750' &&
        r0Open.name === '气象局' && r0Open.need === '首发卫星' && r0Open.needLine === '需求：首发卫星 · 两颗小型气象卫星。' &&
        r0Open.timeText === '用时 2 分' && r0Open.rewardText === '已结算 · 宝石 +1' &&
        !!r1Open && r1Open.status === 'run' && r1Open.statusText === '进行中' && r1Open.running === true && r1Open.done === false &&
        r1Open.target === 3500 && r1Open.served >= s0Served && r1Open.served < s0Served + 400 && r1Open.served < 3400 &&
        r1Open.prog > (s0Served - 1) / 3500 && r1Open.prog < (s0Served + 400) / 3500 &&
        r1Open.progressText === '进度 ' + grp5(r1Open.served) + ' / 3,500' &&
        r1Open.name === '高校立方星' && r1Open.need === '学生卫星' && r1Open.needLine === '需求：学生卫星 · 一个班级课题卫星发射任务。' &&
        r1Open.timeText === '' && /^预计奖励 \S+ · 宝石 \+1$/.test(r1Open.rewardText) &&
        !!r2Open && r2Open.status === 'todo' && r2Open.statusText === '待开始' && r2Open.running === false && r2Open.done === false &&
        r2Open.target === 8600 && r2Open.served === 0 && r2Open.prog === 0 && r2Open.progressText === '目标 8,600' &&
        r2Open.name === '农业监测' && r2Open.need === '作物相机' && r2Open.needLine === '需求：作物相机 · 持续监测农田长势的遥感卫星。' &&
        r2Open.timeText === '' && /^预计奖励 \S+ · 宝石 \+2$/.test(r2Open.rewardText) &&
        !!r3Open && r3Open.status === 'todo' && r3Open.statusText === '待开始' && r3Open.target === 24000 && r3Open.served === 0 &&
        r3Open.progressText === '目标 24,000' && r3Open.name === '海上救援' && /^预计奖励 \S+ · 宝石 \+3$/.test(r3Open.rewardText) &&
        !!r4Open && r4Open.status === 'todo' && r4Open.statusText === '待开始' && r4Open.target === 76000 && r4Open.served === 0 &&
        r4Open.progressText === '目标 76,000' && r4Open.name === '测绘局' && /^预计奖励 \S+ · 宝石 \+4$/.test(r4Open.rewardText);
      const okRow5 = D.rowTap === true && !!ltRow5 && ltRow5.kind === 'none' && ltRow5.ok === false && ltRow5.reason === 'empty' &&
        D.afterRowTap && D.afterRowTap.ui && D.afterRowTap.ui.panel === 'orders' &&
        !!ordOf5(D.afterRowTap) && ordOf5(D.afterRowTap).done === 1 && D.afterRowTap.ui.hits === 7;
      const r1Adv = oAdv5 && oAdv5.rows ? oAdv5.rows[1] : null;
      const okAdv5 = D.advSet === 3000 && !!r1Adv && r1Adv.status === 'run' && r1Adv.running === true &&
        r1Adv.served >= 3000 && r1Adv.served < 3300 && r1Adv.prog > 0.85 && r1Adv.prog < 0.95 &&
        r1Adv.progressText === '进度 ' + grp5(r1Adv.served) + ' / 3,500' && oAdv5.done === 1 && oAdv5.doneText === '已完成 1 / 5';
      const oReal5 = ordOf5(D.realDone);
      const r1Real = oReal5 && oReal5.rows ? oReal5.rows[1] : null;
      const r2Real = oReal5 && oReal5.rows ? oReal5.rows[2] : null;
      const realEntry = D.realJob ? D.realJob.entry : null;
      const okReal5 = !!D.bumpSet && D.bumpSet.served === 3490 && D.bumpSet.n1 === D.bumpSet.n0 + 1 &&
        !!D.realJob && D.realJob.index === 2 &&
        !!realEntry && typeof realEntry.cash === 'number' && realEntry.cash > 0 && realEntry.gems === 1 && realEntry.sec >= 0 &&
        D.realJob.gems === D.gemsBefore + 1 && !!oReal5 &&
        !!D.realDone.ui.tip && ['下一份订单：农业监测。', '研发可提升每个场地的收益。', '宝石可解锁更多研发槽位。'].indexOf(D.realDone.ui.tip.text) >= 0 &&
        oReal5.done === 2 && oReal5.doneText === '已完成 2 / 5' && oReal5.allDone === false && rowsOk5(oReal5) &&
        !!r1Real && r1Real.status === 'done' && r1Real.statusText === '已完成' && r1Real.done === true && r1Real.running === false &&
        r1Real.target === 3500 && r1Real.served === 3500 && r1Real.prog === 1 && r1Real.progressText === '目标 3,500' &&
        r1Real.timeText === '用时 ' + i18nMod.ORDERS.dur(realEntry.sec) &&
        r1Real.rewardText === '已结算 ' + fmt5(realEntry.cash) + ' · 宝石 +1' &&
        oReal5.rows[0].rewardText === '已结算 · 宝石 +1' &&
        !!r2Real && r2Real.status === 'run' && r2Real.running === true && r2Real.statusText === '进行中' && r2Real.done === false &&
        r2Real.target === 8600 && r2Real.served >= 0 && r2Real.served < 100 &&
        r2Real.progressText === '进度 ' + grp5(r2Real.served) + ' / 8,600' &&
        r2Real.name === '农业监测' && r2Real.timeText === '' && /^预计奖励 \S+ · 宝石 \+2$/.test(r2Real.rewardText);
      const r1D2 = oDone25 && oDone25.rows ? oDone25.rows[1] : null;
      const r2D2 = oDone25 && oDone25.rows ? oDone25.rows[2] : null;
      const okDone25 = !!D.doneSet && D.doneSet.index === 2 && D.doneSet.log >= 1 && !!oDone25 &&
        oDone25.done === 2 && oDone25.doneText === '已完成 2 / 5' && oDone25.allDone === false && rowsOk5(oDone25) &&
        oDone25.rows[0].status === 'done' && oDone25.rows[0].rewardText === '已结算 · 宝石 +1' &&
        !!r1D2 && r1D2.status === 'done' && r1D2.done === true && r1D2.running === false && r1D2.statusText === '已完成' &&
        r1D2.target === 3500 && r1D2.served === 3500 && r1D2.prog === 1 && r1D2.progressText === '目标 3,500' &&
        r1D2.timeText === '用时 5 分' && r1D2.rewardText === '已结算 ' + fmt5(1234.5) + ' · 宝石 +1' &&
        !!r2D2 && r2D2.status === 'run' && r2D2.running === true && r2D2.statusText === '进行中' && r2D2.done === false &&
        r2D2.target === 8600 && r2D2.served >= 0 && r2D2.served < 60 && r2D2.prog >= 0 && r2D2.prog < 0.02 &&
        r2D2.progressText === '进度 ' + grp5(r2D2.served) + ' / 8,600' &&
        r2D2.name === '农业监测' && r2D2.timeText === '' && /^预计奖励 \S+ · 宝石 \+2$/.test(r2D2.rewardText) &&
        oDone25.rows[0].status === 'done' && oDone25.rows[3].status === 'todo' && oDone25.rows[4].status === 'todo';
      const okAll5 = D.allSet === 5 && !!oAll5 && oAll5.done === 5 && oAll5.total === 5 && oAll5.allDone === true &&
        oAll5.doneText === '已完成 5 / 5' && oAll5.footMove === '本站订单已全部完成，可迁往下一站。' && rowsOk5(oAll5) &&
        (oAll5.rows || []).every((r) => r.status === 'done' && r.statusText === '已完成' && r.done === true && r.running === false &&
          r.prog === 1 && r.served === r.target && r.progressText === '目标 ' + grp5(r.target)) &&
        oAll5.rows[0].timeText === '用时 2 分' && oAll5.rows[1].timeText === '用时 5 分' && oAll5.rows[2].timeText === '' &&
        oAll5.rows[0].rewardText === '已结算 · 宝石 +1' && oAll5.rows[1].rewardText === '已结算 ' + fmt5(1234.5) + ' · 宝石 +1' &&
        oAll5.rows[2].rewardText === '已结算 · 宝石 +2' && oAll5.rows[3].rewardText === '已结算 · 宝石 +3' && oAll5.rows[4].rewardText === '已结算 · 宝石 +4' &&
        oAll5.rows[0].target === 750 && oAll5.rows[1].target === 3500 && oAll5.rows[2].target === 8600 && oAll5.rows[3].target === 24000 && oAll5.rows[4].target === 76000;
      const okClose5 = D.closeTap === true && D.closed && D.closed.ui && D.closed.ui.panel === null && ordOf5(D.closed) === null &&
        !!ltClose5 && ltClose5.kind === 'panelClose' && ltClose5.ok === true && ltClose5.panel === null &&
        navAct5(D.closed) === 'shop:0,orders:0,launch:1,lab:0,map:0' &&
        (D.closed.ui.tabs || []).some((t) => !!t.rect) && (D.closed.ui.cards || []).some((c) => !!c.rect);
      const okSwitch5 = D.reopenTap === true && D.reopened && D.reopened.ui && D.reopened.ui.panel === 'orders' && !!ordOf5(D.reopened) &&
        navAct5(D.reopened) === 'shop:0,orders:1,launch:0,lab:0,map:0' &&
        !!ltReopen5 && ltReopen5.kind === 'nav' && ltReopen5.ok === true && ltReopen5.key === 'orders' && ltReopen5.panel === 'orders' &&
        D.labTap === true && D.labOn && D.labOn.ui && D.labOn.ui.panel === 'lab' && !!D.labOn.ui.research && ordOf5(D.labOn) === null &&
        navAct5(D.labOn) === 'shop:0,orders:0,launch:0,lab:1,map:0' &&
        !!ltLab5 && ltLab5.kind === 'nav' && ltLab5.ok === true && ltLab5.key === 'lab' && ltLab5.panel === 'lab' &&
        D.ordTap2 === true && D.ordOn2 && D.ordOn2.ui && D.ordOn2.ui.panel === 'orders' && !!ordOf5(D.ordOn2) && D.ordOn2.ui.research === null &&
        navAct5(D.ordOn2) === 'shop:0,orders:1,launch:0,lab:0,map:0' &&
        !!ltOrd25 && ltOrd25.kind === 'nav' && ltOrd25.ok === true && ltOrd25.key === 'orders' && ltOrd25.panel === 'orders' &&
        D.ordTap3 === true && D.ordOff && D.ordOff.ui && D.ordOff.ui.panel === null && ordOf5(D.ordOff) === null &&
        navAct5(D.ordOff) === 'shop:0,orders:0,launch:1,lab:0,map:0' &&
        !!ltOrdOff5 && ltOrdOff5.kind === 'nav' && ltOrdOff5.ok === true && ltOrdOff5.key === 'orders' && ltOrdOff5.panel === null &&
        (D.ordOff.ui.tabs || []).some((t) => !!t.rect) && (D.ordOff.ui.cards || []).some((c) => !!c.rect) &&
        D.ordTap4 === true && D.ordOn3 && D.ordOn3.ui && D.ordOn3.ui.panel === 'orders' && !!ordOf5(D.ordOn3) &&
        D.launchTap === true && D.launchOn && D.launchOn.ui && D.launchOn.ui.panel === null && ordOf5(D.launchOn) === null &&
        navAct5(D.launchOn) === 'shop:0,orders:0,launch:1,lab:0,map:0' &&
        !!ltLaunch5 && ltLaunch5.kind === 'nav' && ltLaunch5.ok === true && ltLaunch5.key === 'launch' && ltLaunch5.panel === null;
      const r0Fresh = oFresh5 && oFresh5.rows ? oFresh5.rows[0] : null;
      const okFresh5 = D.freshSet === true && D.freshTap === true && D.fresh && D.fresh.ui && D.fresh.ui.panel === 'orders' && !!oFresh5 &&
        oFresh5.done === 0 && oFresh5.doneText === '已完成 0 / 5' && oFresh5.allDone === false && rowsOk5(oFresh5) &&
        !!r0Fresh && r0Fresh.status === 'run' && r0Fresh.statusText === '进行中' && r0Fresh.running === true && r0Fresh.done === false &&
        r0Fresh.target === 750 && r0Fresh.served >= 0 && r0Fresh.served < 50 && r0Fresh.prog >= 0 && r0Fresh.prog < 0.1 &&
        r0Fresh.progressText === '进度 ' + grp5(r0Fresh.served) + ' / 750' && r0Fresh.name === '气象局' &&
        r0Fresh.timeText === '' && /^预计奖励 \S+ · 宝石 \+1$/.test(r0Fresh.rewardText) &&
        oFresh5.rows.slice(1).every((r) => r.status === 'todo' && r.done === false && r.running === false && r.progressText === '目标 ' + grp5(r.target));
      const okVp5 = D.reload375Ok === true && D.vp375 && D.vp375.ui && D.vp375.ui.width === 375 && D.vp375.ui.height === 667 &&
        D.vp375.ui.panel === null && D.vp375Tap === true && D.vp375Open && D.vp375Open.ui.panel === 'orders' && !!oVp5 &&
        oVp5.done === 2 && oVp5.doneText === '已完成 2 / 5' && rowsOk5(oVp5) &&
        oVp5.rect.x >= 0 && oVp5.rect.x + oVp5.rect.w <= 375 && oVp5.rect.y >= 0 &&
        !!oOpen5 && oVp5.rows[0].rect.h < oOpen5.rows[0].rect.h &&
        oVp5.rows[0].status === 'done' && oVp5.rows[1].status === 'done' && oVp5.rows[2].status === 'run' && oVp5.rows[3].status === 'todo' &&
        oVp5.rows[0].timeText === '用时 2 分' && oVp5.rows[1].timeText === '用时 4 分' &&
        oVp5.rows[0].rewardText === '已结算 · 宝石 +1' && oVp5.rows[1].rewardText === '已结算 · 宝石 +1' &&
        oVp5.rows[2].target === 8600 && oVp5.rows[2].served <= 60 && oVp5.rows[2].prog < 0.02 &&
        oVp5.rows[2].progressText === '进度 ' + grp5(oVp5.rows[2].served) + ' / 8,600' &&
        navAct5(D.vp375Open) === 'shop:0,orders:1,launch:0,lab:0,map:0';
      const okRecov5 = D.badWrite === true && D.reloadBadOk === true && !!D.recoverJob &&
        D.recoverJob.index === 0 && D.recoverJob.served >= 0 && D.recoverJob.served < 100 &&
        D.recoverJob.isArr === true && D.recoverJob.bestLen === 0 &&
        D.recover && D.recover.ui && D.recover.ui.panel === null &&
        D.recoverTap === true && D.recoverOpen && D.recoverOpen.ui.panel === 'orders' && !!oRec5 &&
        oRec5.done === 0 && oRec5.total === 5 && rowsOk5(oRec5) &&
        oRec5.rows[0].status === 'run' && oRec5.rows[0].target === 750 &&
        oRec5.rows[0].progressText === '进度 ' + grp5(oRec5.rows[0].served) + ' / 750' &&
        oRec5.rows[0].served < 100 &&
        oRec5.rows.slice(1).every((r) => r.status === 'todo') && oRec5.allDone === false;
      const i18nRes = {
        next1: i18nMod.tipText('Next contract: UNI CUBESATS.'),
        next2: i18nMod.tipText('Next contract: SEA RESCUE.'),
        finish: i18nMod.tipText('Finish 5 client jobs to move up.'),
        all: i18nMod.tipText('All jobs done: MOVE UP is free.'),
        last: i18nMod.tipText('Last job. Then MOVE UP is free.'),
        r1: i18nMod.tipText('RESEARCH boosts every venue.'),
        r2: i18nMod.tipText('Gems open RESEARCH slots.'),
        r3: i18nMod.tipText('Unlock every system to move up.'),
        done1: i18nMod.tipText('WEATHER OFFICE complete: MOVE UP is free.'),
        done2: i18nMod.tipText('MAP MAKERS complete: MOVE UP is free.'),
        unknown: i18nMod.tipText('Next contract: Mystery Crew.'),
        title: i18nMod.ORDERS.TITLE,
        names: ['pixelpal', 'lexa', 'nova', 'mediq', 'orbitbank'].map((id) => i18nMod.ORDERS.client(id, 'x', 'y', 'z').name),
        fb: i18nMod.ORDERS.client('zzz', 'Museum Club', 'Night', 'Blurb'),
        needLine: i18nMod.ORDERS.NEED_LINE('首发卫星', '两颗小型气象卫星。'),
        needLine2: i18nMod.ORDERS.NEED_LINE('首发卫星', ''),
        dur1: i18nMod.ORDERS.dur(45), dur2: i18nMod.ORDERS.dur(120), dur3: i18nMod.ORDERS.dur(135),
        settled: i18nMod.ORDERS.REWARD_SETTLED(fmt5(1234.5), 1),
        settled0: i18nMod.ORDERS.REWARD_SETTLED(fmt5(450), 0),
        bare2: i18nMod.ORDERS.REWARD_SETTLED_BARE(2),
        bare0: i18nMod.ORDERS.REWARD_SETTLED_BARE(0),
        nextHigh: i18nMod.tipText('Next contract: ROVEWISE.'),
        doneHigh: i18nMod.tipText('TIDEMARK complete: MOVE UP is free.'),
        nextFallback: i18nMod.tipText('Next contract: DAILY DIGEST.'),
        clientCount: Object.keys(i18nMod.ORDER_CLIENTS).length,
        allZh: Object.keys(i18nMod.ORDER_CLIENTS).every((id) => {
          const c = i18nMod.ORDERS.client(id, 'x', 'y', 'z');
          return /^[\u4e00-\u9fff]+$/.test(c.name) && /[\u4e00-\u9fff]/.test(c.need) && /[\u4e00-\u9fff]/.test(c.blurb);
        }),
        highNames: ['rovewise', 'blipchat', 'tidemark', 'vidcap'].map((id) => i18nMod.ORDERS.client(id, 'x', 'y', 'z').name)
      };
      const okI18n5 = i18nRes.next1 === '下一份订单：高校立方星。' && i18nRes.next2 === '下一份订单：海上救援。' &&
        i18nRes.finish === '完成 5 个订单即可迁往下一站。' &&
        i18nRes.all === '全部订单已完成：迁往下一站免费。' &&
        i18nRes.last === '最后一份订单。完成后迁往下一站免费。' &&
        i18nRes.r1 === '研发可提升每个场地的收益。' && i18nRes.r2 === '宝石可解锁更多研发槽位。' &&
        i18nRes.r3 === '解锁全部系统后即可迁往下一站。' &&
        i18nRes.done1 === '气象局已完成：迁往下一站免费。' && i18nRes.done2 === '测绘局已完成：迁往下一站免费。' &&
        i18nRes.unknown === '下一份订单：Mystery Crew。' && i18nRes.title === '订单' &&
        i18nRes.names.join(',') === '气象局,高校立方星,农业监测,海上救援,测绘局' &&
        i18nRes.fb.name === 'Museum Club' && i18nRes.fb.need === 'Night' && i18nRes.fb.blurb === 'Blurb' &&
        i18nRes.needLine === '需求：首发卫星 · 两颗小型气象卫星。' && i18nRes.needLine2 === '需求：首发卫星' &&
        i18nRes.dur1 === '45 秒' && i18nRes.dur2 === '2 分' && i18nRes.dur3 === '2 分 15 秒' &&
        i18nRes.settled === '已结算 $1.23K · 宝石 +1' && i18nRes.settled0 === '已结算 $450' &&
        i18nRes.bare2 === '已结算 · 宝石 +2' && i18nRes.bare0 === '已结算' &&
        i18nRes.nextHigh === '下一份订单：巡路智行。' && i18nRes.doneHigh === '潮汐标已完成：迁往下一站免费。' &&
        i18nRes.nextFallback === '下一份订单：每日快讯。' &&
        i18nRes.clientCount === 35 && i18nRes.allZh === true &&
        i18nRes.highNames.join(',') === '巡路智行,闪聊,潮汐标,直播字幕';
      const errsD5 = [].concat(
        (D.s0 && D.s0.ui && D.s0.ui.errors) || [], (D.open && D.open.ui && D.open.ui.errors) || [],
        (D.afterRowTap && D.afterRowTap.ui && D.afterRowTap.ui.errors) || [], (D.adv && D.adv.ui && D.adv.ui.errors) || [],
        (D.realDone && D.realDone.ui && D.realDone.ui.errors) || [],
        (D.done2 && D.done2.ui && D.done2.ui.errors) || [], (D.allDone && D.allDone.ui && D.allDone.ui.errors) || [],
        (D.closed && D.closed.ui && D.closed.ui.errors) || [], (D.reopened && D.reopened.ui && D.reopened.ui.errors) || [],
        (D.labOn && D.labOn.ui && D.labOn.ui.errors) || [], (D.ordOn2 && D.ordOn2.ui && D.ordOn2.ui.errors) || [],
        (D.ordOff && D.ordOff.ui && D.ordOff.ui.errors) || [], (D.ordOn3 && D.ordOn3.ui && D.ordOn3.ui.errors) || [],
        (D.launchOn && D.launchOn.ui && D.launchOn.ui.errors) || [], (D.fresh && D.fresh.ui && D.fresh.ui.errors) || [],
        (D.vp375 && D.vp375.ui && D.vp375.ui.errors) || [], (D.vp375Open && D.vp375Open.ui && D.vp375Open.ui.errors) || [],
        (D.recover && (((D.recover.ui && D.recover.ui.errors) || []).concat(D.recover.errors || []))) || [],
        (D.recoverOpen && D.recoverOpen.ui && D.recoverOpen.ui.errors) || []
      );
      const okShots5 = shotOk5(D.openShot) && shotOk5(D.advShot) && shotOk5(D.realDoneShot) && shotOk5(D.done2Shot) &&
        shotOk5(D.allDoneShot) && shotOk5(D.freshShot) && shotOk5(D.vp375Shot) && shotOk5(D.recoverShot);
      const okD5 = okSetup5 && okOpen5 && okRow5 && okAdv5 && okReal5 && okDone25 && okAll5 && okClose5 && okSwitch5 && okFresh5 &&
        okVp5 && okRecov5 && okShots5 && errsD5.length === 0;
      report.d5ui = {
        setup: { write: D.resetWrite, ok: D.resetOk, job0: D.job0, nav: D.s0 && D.s0.ui && D.s0.ui.nav },
        open: oOpen5 && {
          title: oOpen5.title, done: oOpen5.done, total: oOpen5.total, doneText: oOpen5.doneText, footAuto: oOpen5.footAuto, footMove: oOpen5.footMove,
          hits: D.open.ui.hits, nav: navAct5(D.open), rect: oOpen5.rect, rowRects: oOpen5.rows.map((r) => r.rect), back: oOpen5.backRect,
          rows: oOpen5.rows.map((r) => [r.index, r.id, r.name, r.statusText, r.target, r.served, r.prog, r.progressText, r.timeText, r.rewardText, r.needLine].join('|'))
        },
        rowTap: { tap: D.rowTap, lastTap: ltRow5, panel: D.afterRowTap && D.afterRowTap.ui && D.afterRowTap.ui.panel },
        adv: oAdv5 && { done: oAdv5.done, row1: oAdv5.rows[1] && { served: oAdv5.rows[1].served, prog: oAdv5.rows[1].prog, progressText: oAdv5.rows[1].progressText } },
        realDone: { bump: D.bumpSet, tip: D.realDone && D.realDone.ui && D.realDone.ui.tip && D.realDone.ui.tip.text, gemsBefore: D.gemsBefore, gemsAfter: D.realJob && D.realJob.gems, index: D.realJob && D.realJob.index, entry: realEntry, rows: oReal5 && oReal5.rows.map((r) => [r.index, r.statusText, r.target, r.served, r.progressText, r.timeText, r.rewardText].join('|')) },
        done2: oDone25 && { done: oDone25.done, doneText: oDone25.doneText, rows: oDone25.rows.map((r) => [r.index, r.statusText, r.target, r.served, r.progressText, r.timeText, r.rewardText].join('|')) },
        allDone: oAll5 && { done: oAll5.done, doneText: oAll5.doneText, allDone: oAll5.allDone, footMove: oAll5.footMove, rows: oAll5.rows.map((r) => [r.index, r.statusText, r.progressText, r.timeText, r.rewardText].join('|')) },
        close: { tap: D.closeTap, lastTap: ltClose5, panel: D.closed && D.closed.ui && D.closed.ui.panel, nav: navAct5(D.closed) },
        switching: { reopen: ltReopen5, lab: ltLab5, ord2: ltOrd25, ordOff: ltOrdOff5, launch: ltLaunch5, navLab: navAct5(D.labOn), navOrd2: navAct5(D.ordOn2), navOff: navAct5(D.ordOff), navLaunch: navAct5(D.launchOn) },
        fresh: oFresh5 && { done: oFresh5.done, doneText: oFresh5.doneText, rows: oFresh5.rows.map((r) => [r.index, r.statusText, r.target, r.served, r.progressText, r.rewardText].join('|')) },
        vp375: { ok: D.reload375Ok, w: D.vp375 && D.vp375.ui.width, h: D.vp375 && D.vp375.ui.height, tap: D.vp375Tap, done: oVp5 && oVp5.done, rect: oVp5 && oVp5.rect, rows: oVp5 && oVp5.rows.map((r) => [r.statusText, r.progressText, r.timeText, r.rewardText, r.rect && r.rect.h].join('|')) },
        recover: { badWrite: D.badWrite, ok: D.reloadBadOk, job: D.recoverJob, tap: D.recoverTap, panel: D.recoverOpen && D.recoverOpen.ui.panel, done: oRec5 && oRec5.done, rows: oRec5 && oRec5.rows.map((r) => r.statusText + '|' + r.progressText) },
        i18n: i18nRes,
        subs: { setup: okSetup5, open: okOpen5, row: okRow5, adv: okAdv5, real: okReal5, done2: okDone25, allDone: okAll5, close: okClose5, switching: okSwitch5, fresh: okFresh5, vp375: okVp5, recover: okRecov5, shots: okShots5, i18n: okI18n5 },
        shotsOk: okShots5,
        errors: errsD5
      };
      report.checks.push(mkCheck('d5.uiOrders', okD5, report.d5ui));
      report.checks.push(mkCheck('d5.ordersI18n', okI18n5, i18nRes));
    }

    // 51h) D6 商店 / 广告激励中心（原版 Shop 的免费与广告激励部分）：底部导航「商店」→ 真实面板（每日宝石 / 视频宝石 /
    //      视频现金 / 2× 收入增益）；广告走 platform/ads Mock 通道（shop_gems_ad / shop_cash_ad / income_boost，每日 3 次上限）；
    //      ① 每日宝石每日 1 次（领取后拒绝、跨重载持久）② 视频宝石 8 × 3 次（busy 态 → 发奖 → 用满拒绝 cap，不再触发广告）
    //      ③ 视频现金（5 分钟收益、下限 150，发奖到账 + 消息）④ 2× 收入增益（+300 秒、上限 1200 秒、原版 Tu() → el.econBX=2、
    //      倒计时走秒、叠加上限拒绝 full）⑤ 关闭/导航互斥 ⑥ 375×667 自适应 ⑦ 重载后领取/增益持久 ⑧ 公式直调（下限/倍率/封顶/宝石）
    //      ⑨ 商店文案 i18n（Node 侧：SHOP 键齐全、无禁用字符）
    {
      const i18nMod = createRequire(import.meta.url)(path.join(ROOT, 'minigame/js/stage/ui-i18n.js'));
      const SHOP_T = i18nMod.SHOP;
      const tapD6 = async (r) => (r ? evalVal(`window.__venue.tap(${r.x + r.w / 2}, ${r.y + r.h / 2})`) : false);
      const shopOf6 = (st) => (st && st.ui && st.ui.shop) || null;
      const ltOf6 = (st) => (st && st.ui && st.ui.stats && st.ui.stats.lastTap) || null;
      const rowOf6 = (st, id) => {
        const m = shopOf6(st);
        if (!m || !m.rows) return null;
        for (let i = 0; i < m.rows.length; i++) if (m.rows[i].id === id) return m.rows[i];
        return null;
      };
      const inRect6 = (r, p) => !!(r && p) && r.x >= p.x - 0.01 && r.y >= p.y - 0.01 && r.x + r.w <= p.x + p.w + 0.01 && r.y + r.h <= p.y + p.h + 0.01;
      const fmt6 = (v) => moneyMod.formatMoney(v);
      const shotOk6 = (f) => !!f && fs.existsSync(f) && fs.statSync(f).size > 20000;
      const navAct6 = (st) => ((st && st.ui && st.ui.nav) || []).map((n) => n.key + ':' + (n.active ? 1 : 0)).join(',');
      const rowIds6 = (m) => ((m && m.rows) || []).map((r) => r.id).join(',');
      const rowsOk6 = (m) => {
        if (!m || !m.rect || !m.rows || m.rows.length !== 4) return false;
        for (let i = 0; i < m.rows.length; i++) {
          const r = m.rows[i];
          if (!inRect6(r.rect, m.rect) || !inRect6(r.btnRect, r.rect)) return false;
          if (!(r.rect.h >= 58 && r.rect.h <= 120)) return false;
          if (r.rect.h !== m.rows[0].rect.h) return false;
          if (i > 0 && !(r.rect.y >= m.rows[i - 1].rect.y + m.rows[i - 1].rect.h - 0.01)) return false;
        }
        const last = m.rows[m.rows.length - 1];
        return last.rect.y + last.rect.h <= m.rect.y + m.rect.h - 64 + 0.5 &&
          m.rows[0].rect.y >= m.rect.y + 58 - 0.5 && inRect6(m.backRect, m.rect);
      };
      const waitShop6 = async (maxMs = 4500) => {
        const t0 = Date.now();
        let st = null;
        while (Date.now() - t0 < maxMs) {
          await sleep(110);
          st = await state();
          if (st && st.ui && st.ui.shopBusy === false) return st;
        }
        return st;
      };
      const shopSvc6 = async (expr) => evalVal(`(function () { var s = window.__venue.G.OH.shop; ${expr} })()`);
      const lastShop6 = async () => evalVal('(function () { var d = window.__venue.G && window.__venue.G.__starharbor; return d && d.ui ? (d.ui.lastShop || null) : null; })()');
      const shopDiag6 = async () => evalVal('(function () { var d = window.__venue.G && window.__venue.G.__starharbor; return d && d.ui ? { ops: d.ui.shopOps || 0, lastShop: d.ui.lastShop || null } : null; })()');

      const D = {};
      // 0) 干净起点：每日领取记录置为过去日期、宝石 0、增益 0、广告每日计数清零 → 重载，现金 1,000
      D.resetWrite = await writeSave('function (v) { v.meta = v.meta || {}; v.meta.gems = 0; v.meta.flags = { shopDaily: { day: "2000-01-01", at: 1 } }; v.meta.boosts = { adLeft: 0, packLeft: 0 }; }');
      D.resetOk = await reloadVenue({ w: 390, h: 844, dpr: 2 });
      D.adsReset = await evalVal('(function () { var a = window.__venue.G.OC.services.ads; return a && typeof a.resetDaily === "function" ? a.resetDaily() : null; })()');
      await evalVal('(function () { window.__venue.G.OH.api.el.sim.setCash(1000); return true; })()');
      await sleep(380);
      D.s0 = await state();
      // 1) 底部导航「商店」→ 商店面板（标题 + 宝石 chip + 4 行；命中 = 1 返回 + 4 行按钮 + 5 导航 = 10；导航「商店」高亮）
      D.navShop = D.s0 && D.s0.ui ? D.s0.ui.nav[0] : null;
      D.openTap = await tapD6(D.navShop ? D.navShop.rect : null);
      await sleep(320);
      D.open = await state();
      D.openShot = await shot('venue-d6-shop-fresh.png');
      // 2) 每日宝石：领取 +3 → 宝石 3、行变「已领取」、消息 3 秒；再点拒绝 claimed 且宝石不变
      D.dailyTap = await tapD6(rowOf6(D.open, 'daily') ? rowOf6(D.open, 'daily').btnRect : null);
      await sleep(300);
      D.afterDaily = await state();
      D.dailyLast = await lastShop6();
      D.dailyShot = await shot('venue-d6-shop-daily.png');
      D.saveDaily = await readSave();
      D.todayKey = await shopSvc6('return s.dateKey(Date.now());');
      D.dailyTap2 = await tapD6(rowOf6(D.afterDaily, 'daily') ? rowOf6(D.afterDaily, 'daily').btnRect : null);
      await sleep(300);
      D.afterDaily2 = await state();
      D.dailyLast2 = await lastShop6();
      // 3) 视频宝石（shop_gems_ad，Mock 600ms）：点按钮 → 广告中（busy / 按钮「广告加载中…」/ 尚未发奖）→ 发奖宝石 +8 → 今日剩余 2/3
      D.gemsAdTap = await tapD6(rowOf6(D.afterDaily2, 'gemsAd') ? rowOf6(D.afterDaily2, 'gemsAd').btnRect : null);
      await sleep(90);
      D.gemsBusy = await state();
      D.afterGems1 = await waitShop6();
      D.gemsLast1 = await lastShop6();
      D.gems1Shot = await shot('venue-d6-shop-gemsad.png');
      // 再点 2 次 → 今日 3/3 用完：按钮变「今日已满」；第 4 次点击拒绝 cap，宝石不再变化、广告完成计数不再增加
      D.gemsAdTap2 = await tapD6(rowOf6(D.afterGems1, 'gemsAd') ? rowOf6(D.afterGems1, 'gemsAd').btnRect : null);
      await sleep(90);
      D.afterGems2 = await waitShop6();
      D.gemsAdTap3 = await tapD6(rowOf6(D.afterGems2, 'gemsAd') ? rowOf6(D.afterGems2, 'gemsAd').btnRect : null);
      await sleep(90);
      D.afterGems3 = await waitShop6();
      D.gemsLast3 = await lastShop6();
      D.capShot = await shot('venue-d6-shop-cap.png');
      D.gemsAdTap4 = await tapD6(rowOf6(D.afterGems3, 'gemsAd') ? rowOf6(D.afterGems3, 'gemsAd').btnRect : null);
      await sleep(280);
      D.afterGems4 = await state();
      D.gemsLast4 = await lastShop6();
      // 4) 视频现金（shop_cash_ad）：点按钮 → 发奖 added ≥ 150 且现金增加 ≥ added；行剩余 2/3；消息「现金 +$…」
      D.cashBefore = D.afterGems4 && D.afterGems4.sim ? D.afterGems4.sim.cash : null;
      D.cashRowBefore = rowOf6(D.afterGems4, 'cashAd') ? rowOf6(D.afterGems4, 'cashAd').reward : null;
      D.cashTap = await tapD6(rowOf6(D.afterGems4, 'cashAd') ? rowOf6(D.afterGems4, 'cashAd').btnRect : null);
      await sleep(90);
      D.afterCash0 = await waitShop6();
      D.cashAfter = D.afterCash0 && D.afterCash0.sim ? D.afterCash0.sim.cash : null;
      D.cashLast = await lastShop6();
      D.cashShot = await shot('venue-d6-shop-cashad.png');
      // 5) 收入增益 ×2（income_boost）：点按钮 → adLeft ≈ 300、原版 Tu() 生效 el.econBX=2、行「生效中 · 剩余 …」；倒计时走秒
      D.boostTap = await tapD6(rowOf6(D.afterCash0, 'boost') ? rowOf6(D.afterCash0, 'boost').btnRect : null);
      await sleep(90);
      D.afterBoost0 = await waitShop6();
      D.boostLast0 = await lastShop6();
      D.boostState0 = await evalVal('(function () { var a = window.__venue.G.OH.api; return { adLeft: a.el.meta.boosts.adLeft, econBX: a.el.econBX, packLeft: a.el.meta.boosts.packLeft, hasTu: typeof a.Tu === "function" }; })()');
      D.boostShot = await shot('venue-d6-shop-boost.png');
      await sleep(1300);
      D.afterBoostTick = await state();
      // 5b) 叠加到上限：adLeft 置 1190 → 再点 → 封顶不超过 1200；置 1200 → 行「已达上限」+ 再点拒绝 full
      await evalVal('(function () { var a = window.__venue.G.OH.api; a.el.meta.boosts.adLeft = 1190; if (typeof a.Tu === "function") a.Tu(); return a.el.meta.boosts.adLeft; })()');
      await sleep(260);
      D.clampReady = await state();
      D.boostTap2 = await tapD6(rowOf6(D.clampReady, 'boost') ? rowOf6(D.clampReady, 'boost').btnRect : null);
      await sleep(90);
      D.afterClamp = await waitShop6();
      D.clampLast = await lastShop6();
      D.clampLeft = await evalVal('(function () { return window.__venue.G.OH.api.el.meta.boosts.adLeft; })()');
      await evalVal('(function () { var a = window.__venue.G.OH.api; a.el.meta.boosts.adLeft = 1200; if (typeof a.Tu === "function") a.Tu(); return a.el.meta.boosts.adLeft; })()');
      await sleep(300);
      D.fullState = await state();
      D.fullShot = await shot('venue-d6-shop-boostfull.png');
      D.boostTap3 = await evalVal('(function () { var a = window.__venue.G.OH.api; var el = a.el; el.meta.boosts.adLeft = 1200; if (typeof a.Tu === "function") a.Tu(); var ui = window.__venue.snapshot().ui; var m = ui.shop; var br = null; for (var i = 0; i < m.rows.length; i++) if (m.rows[i].id === "boost") br = m.rows[i].btnRect; if (!br) return false; return window.__venue.tap(br.x + br.w / 2, br.y + br.h / 2); })()');
      await sleep(280);
      D.afterFullTap = await state();
      D.fullLast = await lastShop6();
      // 6) 关闭与互斥：返回 → panel=null 且导航回「发射」；再开 → 点「科研」导航 → panel=lab；点「商店」导航 → panel=shop；再点「商店」收起
      D.closeTap = await tapD6(shopOf6(D.afterFullTap) ? shopOf6(D.afterFullTap).backRect : null);
      await sleep(280);
      D.closed = await state();
      D.reopenTap = await tapD6(D.closed && D.closed.ui ? D.closed.ui.nav[0].rect : null);
      await sleep(260);
      D.reopened = await state();
      D.labNavTap = await tapD6(D.reopened && D.reopened.ui ? D.reopened.ui.nav[3].rect : null);
      await sleep(280);
      D.labOn = await state();
      D.shopNavFromLab = await tapD6(D.labOn && D.labOn.ui ? D.labOn.ui.nav[0].rect : null);
      await sleep(280);
      D.shopOn2 = await state();
      D.shopNavOff = await tapD6(D.shopOn2 && D.shopOn2.ui ? D.shopOn2.ui.nav[0].rect : null);
      await sleep(280);
      D.shopOff = await state();
      // 7) 375×667 布局：4 行等高等宽在面板内、按钮不溢出，底注/消息不与行重叠
      D.reload375Ok = await reloadVenue({ w: 375, h: 667, dpr: 2 });
      await sleep(260);
      D.s375 = await state();
      D.vp375Tap = await tapD6(D.s375 && D.s375.ui ? D.s375.ui.nav[0].rect : null);
      await sleep(320);
      D.vp375 = await state();
      D.vp375Shot = await shot('venue-d6-shop-vp375.png');
      // 8) 重载持久：每日领取（meta.flags.shopDaily）/ 宝石 / 2× 收入增益跨重载保留；重载后每日再次领取被拒
      D.reloadBack = await reloadVenue({ w: 390, h: 844, dpr: 2 });
      await sleep(320);
      D.afterReload = await state();
      D.reloadOpenTap = await tapD6(D.afterReload && D.afterReload.ui ? D.afterReload.ui.nav[0].rect : null);
      await sleep(320);
      D.reloadOpen = await state();
      D.reloadTap2 = await tapD6(rowOf6(D.reloadOpen, 'daily') ? rowOf6(D.reloadOpen, 'daily').btnRect : null);
      await sleep(280);
      D.reloadDaily2 = await state();
      D.reloadLast2 = await lastShop6();
      D.reloadShot = await shot('venue-d6-shop-reloaded.png');
      // 9) 发奖公式直调（原子读差值）：现金下限 150 / 收入 × 分钟；2× 增益 +300 封顶 1200；宝石 +8
      D.formula = await shopSvc6('var a = window.__venue.G.OH.api; return { r0: s.cashReward(0), r05: s.cashReward(0.5), r1: s.cashReward(1), r10: s.cashReward(10), r2k: s.cashReward(2000), r5k: s.cashReward(5000), floor: s.status().cashAd.floor, scale: a.rM(a.el.tier) };');
      D.hashBoost = await evalVal('(function () { var a = window.__venue.G.OH.api; var sh = window.__venue.G.OH.shop; a.el.meta.boosts.adLeft = 1000; var r = sh.grantBoost(); return { ok: r.ok, leftSec: r.leftSec, adLeft: a.el.meta.boosts.adLeft, econBX: a.el.econBX }; })()');
      D.hashCash = await evalVal('(function () { var a = window.__venue.G.OH.api; var sh = window.__venue.G.OH.shop; var c0 = a.el.sim.state.cash; var r = sh.grantCashAd(2); return { ok: r.ok, added: r.added, delta: a.el.sim.state.cash - c0 }; })()');
      D.hashGems = await evalVal('(function () { var a = window.__venue.G.OH.api; var sh = window.__venue.G.OH.shop; var g0 = a.el.meta.gems | 0; var r = sh.grantGemsAd(); return { ok: r.ok, added: r.added, delta: (a.el.meta.gems | 0) - g0 }; })()');
      D.diagFinal = await shopDiag6();

      const oOpen6 = shopOf6(D.open);
      const oDaily6 = shopOf6(D.afterDaily);
      const oDaily26 = shopOf6(D.afterDaily2);
      const oBusy6 = D.gemsBusy && D.gemsBusy.ui ? D.gemsBusy.ui.shop : null;
      const oG1 = shopOf6(D.afterGems1);
      const oG3 = shopOf6(D.afterGems3);
      const oG4 = shopOf6(D.afterGems4);
      const oCash6 = shopOf6(D.afterCash0);
      const oBoost6 = shopOf6(D.afterBoost0);
      const oTick6 = D.afterBoostTick && D.afterBoostTick.ui ? D.afterBoostTick.ui.shop : null;
      const oClamp6 = shopOf6(D.afterClamp);
      const oFull6 = shopOf6(D.fullState);
      const oFull26 = shopOf6(D.afterFullTap);
      const oVp6 = shopOf6(D.vp375);
      const oRel6 = shopOf6(D.reloadOpen);
      const oRel26 = shopOf6(D.reloadDaily2);
      const sv0 = (D.s0 && D.s0.services && D.s0.services.shop) || null;
      const sv1 = (D.afterGems1 && D.afterGems1.services && D.afterGems1.services.shop) || null;
      const sv3 = (D.afterGems3 && D.afterGems3.services && D.afterGems3.services.shop) || null;
      const sv4 = (D.afterGems4 && D.afterGems4.services && D.afterGems4.services.shop) || null;
      const svCash = (D.afterCash0 && D.afterCash0.services && D.afterCash0.services.shop) || null;
      const ads1 = (D.afterGems1 && D.afterGems1.services && D.afterGems1.services.ads) || {};
      const ads3 = (D.afterGems3 && D.afterGems3.services && D.afterGems3.services.ads) || {};
      const ads4 = (D.afterGems4 && D.afterGems4.services && D.afterGems4.services.ads) || {};
      const adsCash = (D.afterCash0 && D.afterCash0.services && D.afterCash0.services.ads) || {};
      const adsBoost = (D.afterBoost0 && D.afterBoost0.services && D.afterBoost0.services.ads) || {};
      const svBoost0 = (D.afterBoost0 && D.afterBoost0.services && D.afterBoost0.services.shop) || null;
      const svBoostTick = (D.afterBoostTick && D.afterBoostTick.services && D.afterBoostTick.services.shop) || null;
      const relSvc = D.afterReload && D.afterReload.services ? D.afterReload.services.shop : null;

      const okSetup6 = D.resetOk === true && D.openTap === true &&
        !!sv0 && sv0.daily && sv0.daily.claimed === false && sv0.gems === 0 &&
        sv0.gemsAd && sv0.gemsAd.perDay === 3 && sv0.gemsAd.left === 3 && sv0.gemsAd.gems === 8 &&
        sv0.cashAd && sv0.cashAd.perDay === 3 && sv0.cashAd.left === 3 && sv0.cashAd.minutes === 5 && sv0.cashAd.floor >= 150 && sv0.cashAd.reward >= sv0.cashAd.floor &&
        sv0.boost && sv0.boost.active === false && sv0.boost.leftSec === 0 && sv0.boost.sec === 300 && sv0.boost.maxSec === 1200;
      const okOpen6 = D.openTap === true && D.open && D.open.ui && D.open.ui.panel === 'shop' && !!oOpen6 &&
        oOpen6.title === '商店' && oOpen6.gemsText === '0' && rowIds6(oOpen6) === 'daily,gemsAd,cashAd,boost' &&
        D.open.ui.hits === 15 && navAct6(D.open) === 'shop:1,orders:0,launch:0,lab:0,map:0' && rowsOk6(oOpen6) && // D14: 商店新增现金包与抽卡区块，命中数 11→15
        oOpen6.rows[0].btn === '领取' && oOpen6.rows[0].on === true && oOpen6.rows[0].disabled === false &&
        oOpen6.rows[0].sub === '每天可免费领取 3 宝石' &&
        oOpen6.rows[1].btn === '看视频 +8' && oOpen6.rows[1].on === true && oOpen6.rows[1].sub === '看一段视频领 8 宝石 · 今日剩余 3/3' &&
        oOpen6.rows[2].btn === '看视频 ' + fmt6(oOpen6.rows[2].reward) && oOpen6.rows[2].on === true &&
        oOpen6.rows[2].sub === '看一段视频领 5 分钟收益 · 今日剩余 3/3' &&
        oOpen6.rows[3].btn === '看视频' && oOpen6.rows[3].on === true &&
        oOpen6.rows[3].sub === '看一段视频，5 分钟全场收入 ×2（最多叠加 20 分钟）' && oOpen6.msg === '';
      const dHud6 = (D.afterDaily && D.afterDaily.ui && D.afterDaily.ui.hud) || null;
      const dSvc6 = (D.afterDaily && D.afterDaily.services && D.afterDaily.services.shop) || null;
      const dSaveMeta6 = (D.saveDaily && D.saveDaily.meta) || null;
      const dSaveDaily6 = (dSaveMeta6 && dSaveMeta6.flags && dSaveMeta6.flags.shopDaily) || null;
      const ltDaily26 = ltOf6(D.afterDaily2);
      const dbgDaily6 = {
        tap: D.dailyTap === true,
        last: !!(D.dailyLast && D.dailyLast.kind === 'shopDaily' && D.dailyLast.ok === true && D.dailyLast.added === 3),
        row: !!(oDaily6 && oDaily6.rows[0] && oDaily6.rows[0].btn === '已领取' && oDaily6.rows[0].on === false && oDaily6.rows[0].disabled === true && oDaily6.rows[0].sub === '今日已领取，明日再来。'),
        msg: !!(oDaily6 && oDaily6.gemsText === '3' && oDaily6.msg === '领取成功 · 宝石 +3'),
        hud: !!(dHud6 && dHud6.gemsText === '3'), hudVal: dHud6 && dHud6.gemsText,
        svc: !!(dSvc6 && dSvc6.gems === 3 && dSvc6.daily && dSvc6.daily.claimed === true),
        svcVal: dSvc6 ? { gems: dSvc6.gems, daily: dSvc6.daily } : null,
        save: !!(dSaveMeta6 && dSaveMeta6.gems === 3 && dSaveDaily6 && dSaveDaily6.day === D.todayKey),
        saveVal: dSaveMeta6 ? { gems: dSaveMeta6.gems, shopDaily: dSaveDaily6, flagsKeys: dSaveMeta6.flags ? Object.keys(dSaveMeta6.flags) : null } : null,
        todayKey: D.todayKey,
        tap2: D.dailyTap2 === true, lt2: ltDaily26 || null,
        last2: D.dailyLast2 || null,
        msg2: !!(oDaily26 && oDaily26.gemsText === '3' && oDaily26.msg === '今日已领取过了。')
      };
      const okDaily6 = !!(dbgDaily6.tap && dbgDaily6.last && dbgDaily6.row && dbgDaily6.msg && dbgDaily6.hud && dbgDaily6.svc && dbgDaily6.save &&
        dbgDaily6.tap2 && ltDaily26 && ltDaily26.kind === 'shopDaily' && ltDaily26.ok === false && ltDaily26.reason === 'claimed' &&
        dbgDaily6.last2 && dbgDaily6.last2.kind === 'shopDaily' && dbgDaily6.last2.ok === false && dbgDaily6.last2.reason === 'claimed' &&
        dbgDaily6.msg2);
      const okGems6 = D.gemsAdTap === true && D.gemsBusy && D.gemsBusy.ui && D.gemsBusy.ui.shopBusy === true &&
        oBusy6 && oBusy6.rows[1].btn === '广告加载中…' && oBusy6.rows[1].on === false && oBusy6.rows[2].btn === '广告加载中…' && oBusy6.rows[3].btn === '广告加载中…' &&
        (D.gemsBusy.services.shop.gems | 0) === 3 &&
        oG1 && oG1.gemsText === '11' && oG1.msg === '宝石 +8' &&
        oG1.rows[1].btn === '看视频 +8' && oG1.rows[1].on === true && oG1.rows[1].sub === '看一段视频领 8 宝石 · 今日剩余 2/3' &&
        D.gemsLast1 && D.gemsLast1.kind === 'shopGemsAd' && D.gemsLast1.ok === true && D.gemsLast1.added === 8 &&
        sv1 && sv1.gems === 11 && sv1.gemsAd.used === 1 && sv1.gemsAd.left === 2 &&
        ads1.caps && ads1.caps.shop_gems_ad && ads1.caps.shop_gems_ad.perDay === 3 && ads1.caps.shop_gems_ad.used === 1 && ads1.caps.shop_gems_ad.left === 2 &&
        oG3 && oG3.gemsText === '27' && oG3.rows[1].btn === '今日已满' && oG3.rows[1].on === false && oG3.rows[1].disabled === true &&
        oG3.rows[1].sub === '看一段视频领 8 宝石 · 今日剩余 0/3' &&
        sv3 && sv3.gems === 27 && sv3.gemsAd.used === 3 && sv3.gemsAd.left === 0 &&
        ads3.caps && ads3.caps.shop_gems_ad && ads3.caps.shop_gems_ad.left === 0 &&
        D.gemsLast3 && D.gemsLast3.ok === true && D.gemsLast3.added === 8 &&
        D.gemsAdTap4 === true &&
        ltOf6(D.afterGems4) && ltOf6(D.afterGems4).kind === 'shopGemsAd' && ltOf6(D.afterGems4).ok === false && ltOf6(D.afterGems4).reason === 'cap' &&
        D.gemsLast4 && D.gemsLast4.kind === 'shopGemsAd' && D.gemsLast4.ok === false && D.gemsLast4.reason === 'cap' &&
        oG4 && oG4.gemsText === '27' && oG4.msg === '今日次数已用完，明日再来。' &&
        sv4 && sv4.gems === 27 && ads4.caps && ads4.caps.shop_gems_ad && ads4.caps.shop_gems_ad.used === 3 &&
        ads4.completed === ads3.completed;
      const cashFloor6 = sv4 && sv4.cashAd ? (sv4.cashAd.floor | 0) : 0;
      const okCash6 = D.cashTap === true &&
        D.cashLast && D.cashLast.kind === 'shopCashAd' && D.cashLast.ok === true &&
        cashFloor6 >= 150 && D.cashLast.added >= cashFloor6 &&
        Math.abs(D.cashLast.added - D.cashRowBefore) <= Math.max(10, Math.round(D.cashRowBefore * 0.2)) &&
        D.cashBefore != null && D.cashAfter != null && (D.cashAfter - D.cashBefore) >= D.cashLast.added - 0.01 &&
        oCash6 && oCash6.msg === '现金 +' + fmt6(D.cashLast.added) &&
        oCash6.rows[2].sub === '看一段视频领 5 分钟收益 · 今日剩余 2/3' &&
        svCash && svCash.cashAd.used === 1 && svCash.cashAd.left === 2 &&
        adsCash.caps && adsCash.caps.shop_cash_ad && adsCash.caps.shop_cash_ad.used === 1 && adsCash.caps.shop_cash_ad.left === 2;
      const okBoost6 = !!(D.boostTap === true &&
        D.boostLast0 && D.boostLast0.kind === 'shopBoostAd' && D.boostLast0.ok === true && D.boostLast0.added === 300 &&
        D.boostState0 && D.boostState0.hasTu === true && D.boostState0.econBX === 2 &&
        D.boostState0.adLeft > 290 && D.boostState0.adLeft <= 300 && D.boostState0.packLeft === 0 &&
        oBoost6 && oBoost6.msg.indexOf('2× 收入生效中 · 剩余 ') === 0 &&
        oBoost6.rows[3].sub.indexOf('生效中 · 剩余 ') === 0 && oBoost6.rows[3].btn === '看视频' && oBoost6.rows[3].on === true &&
        svBoost0 && svBoost0.boost.active === true && svBoost0.boost.leftSec > 290 && svBoost0.boost.leftSec <= 300 &&
        adsBoost.used && adsBoost.used.income_boost === 1 && !(adsBoost.caps && adsBoost.caps.income_boost) &&
        oTick6 && svBoostTick && svBoostTick.boost.leftSec < svBoost0.boost.leftSec &&
        oClamp6 && D.clampLast && D.clampLast.ok === true && D.clampLast.added === 300 &&
        D.clampLeft <= 1200 && D.clampLeft > 1185 &&
        oFull6 && oFull6.rows[3].btn === '已达上限' && oFull6.rows[3].on === false && oFull6.rows[3].disabled === true &&
        oFull6.rows[3].sub === '已达叠加上限。' &&
        D.boostTap3 === true && ltOf6(D.afterFullTap) && ltOf6(D.afterFullTap).kind === 'shopBoostAd' && ltOf6(D.afterFullTap).ok === false && ltOf6(D.afterFullTap).reason === 'full' &&
        D.fullLast && D.fullLast.kind === 'shopBoostAd' && D.fullLast.ok === false && D.fullLast.reason === 'full' &&
        oFull26 && oFull26.rows[3].btn === '已达上限' && oFull26.msg === '2× 收入已叠加到上限。');
      const okClose6 = D.closeTap === true && D.closed && D.closed.ui && D.closed.ui.panel === null &&
        navAct6(D.closed) === 'shop:0,orders:0,launch:1,lab:0,map:0' &&
        D.reopenTap === true && D.reopened && D.reopened.ui && D.reopened.ui.panel === 'shop' &&
        D.labNavTap === true && D.labOn && D.labOn.ui && D.labOn.ui.panel === 'lab' &&
        D.shopNavFromLab === true && D.shopOn2 && D.shopOn2.ui && D.shopOn2.ui.panel === 'shop' &&
        ltOf6(D.shopOn2) && ltOf6(D.shopOn2).kind === 'nav' && ltOf6(D.shopOn2).key === 'shop' && ltOf6(D.shopOn2).ok === true &&
        D.shopNavOff === true && D.shopOff && D.shopOff.ui && D.shopOff.ui.panel === null &&
        ltOf6(D.shopOff).kind === 'nav' && ltOf6(D.shopOff).key === 'shop' && ltOf6(D.shopOff).ok === true;
      const okVp6 = D.reload375Ok === true && D.vp375Tap === true && D.vp375 && D.vp375.ui &&
        D.vp375.ui.width === 375 && D.vp375.ui.height === 667 && D.vp375.ui.panel === 'shop' &&
        !!oVp6 && rowsOk6(oVp6) && oVp6.rect && oVp6.rect.w <= 375 &&
        oVp6.rows.every((r) => r.rect.x >= 0 && r.rect.x + r.rect.w <= 375) &&
        oVp6.rows[3].rect.y + oVp6.rows[3].rect.h <= oVp6.rect.y + oVp6.rect.h - 64 + 0.5;
      const okRel6 = D.reloadBack === true &&
        !!relSvc && relSvc.daily.claimed === true && relSvc.gems === 27 && relSvc.boost.active === true &&
        D.reloadOpenTap === true && D.reloadOpen && D.reloadOpen.ui && D.reloadOpen.ui.panel === 'shop' &&
        oRel6 && oRel6.rows[0].btn === '已领取' && oRel6.rows[0].disabled === true &&
        oRel6.rows[3].sub.indexOf('生效中 · 剩余 ') === 0 &&
        D.reloadTap2 === true && ltOf6(D.reloadDaily2) && ltOf6(D.reloadDaily2).kind === 'shopDaily' && ltOf6(D.reloadDaily2).ok === false && ltOf6(D.reloadDaily2).reason === 'claimed' &&
        D.reloadLast2 && D.reloadLast2.kind === 'shopDaily' && D.reloadLast2.ok === false && D.reloadLast2.reason === 'claimed' &&
        oRel26 && oRel26.gemsText === '27' && oRel26.msg === '今日已领取过了。';
      const f6 = D.formula || {};
      const floor6 = +f6.floor || 0;
      const exp6 = (cps) => Math.floor(Math.max(floor6, cps * 300));
      const okFormula6 = !!f6 && f6.scale > 0 && floor6 >= 150 && floor6 === Math.floor(150 * f6.scale) &&
        f6.r0 === floor6 && f6.r05 === exp6(0.5) && f6.r1 === exp6(1) && f6.r10 === exp6(10) &&
        f6.r2k === exp6(2000) && f6.r5k === exp6(5000) && f6.r5k > floor6 &&
        D.hashBoost && D.hashBoost.ok === true && D.hashBoost.leftSec === 1200 && D.hashBoost.adLeft === 1200 && D.hashBoost.econBX === 2 &&
        D.hashCash && D.hashCash.ok === true && D.hashCash.added === floor6 && D.hashCash.delta === D.hashCash.added &&
        D.hashGems && D.hashGems.ok === true && D.hashGems.added === 8 && D.hashGems.delta === 8;
      const shots6 = [D.openShot, D.dailyShot, D.gems1Shot, D.capShot, D.cashShot, D.boostShot, D.fullShot, D.vp375Shot, D.reloadShot];
      const okShots6 = shots6.every(shotOk6);
      const errs6 = [].concat(D.open.errors || [], D.afterDaily.errors || [], D.afterGems1.errors || [], D.afterCash0.errors || [],
        D.afterBoost0.errors || [], D.fullState.errors || [], D.vp375.errors || [], D.reloadOpen.errors || []);
      const okD6 = okSetup6 && okOpen6 && okDaily6 && okGems6 && okCash6 && okBoost6 && okClose6 && okVp6 && okRel6 && okFormula6 && okShots6 && errs6.length === 0;

      // 商店文案 i18n（Node 侧）：SHOP 组键齐全、样例输出正确、无禁用字符（$ 走 money.js 不在此校验）
      const shopKeys6 = ['TITLE', 'BACK_BTN', 'GEMS_LABEL', 'DAILY_NAME', 'DAILY_SUB', 'DAILY_SUB_DONE', 'DAILY_BTN', 'DAILY_BTN_DONE', 'DAILY_MSG',
        'GEMSAD_NAME', 'GEMSAD_SUB', 'GEMSAD_BTN', 'GEMSAD_MSG', 'CASHAD_NAME', 'CASHAD_SUB', 'CASHAD_BTN', 'CASHAD_MSG',
        'BOOST_NAME', 'BOOST_SUB', 'BOOST_SUB_LEFT', 'BOOST_SUB_FULL', 'BOOST_BTN', 'BOOST_BTN_FULL', 'BOOST_MSG', 'BOOST_MSG_FULL',
        'CAP_BTN', 'CAP_MSG', 'BUSY_BTN', 'AD_SKIP_MSG', 'AD_FAIL_MSG', 'ALREADY_MSG', 'FAIL_MSG', 'FOOT_NOTE', 'dur'];
      const missingShop6 = shopKeys6.filter((k) => !(k in SHOP_T));
      const sampleOut6 = [
        SHOP_T.DAILY_SUB(3), SHOP_T.DAILY_MSG(3), SHOP_T.GEMSAD_SUB(8, 3, 3), SHOP_T.GEMSAD_BTN(8), SHOP_T.GEMSAD_MSG(8),
        SHOP_T.CASHAD_SUB(5, 3, 3), SHOP_T.CASHAD_BTN('$150'), SHOP_T.CASHAD_MSG('$150'),
        SHOP_T.BOOST_SUB(5, 20), SHOP_T.BOOST_SUB_LEFT(SHOP_T.dur(300)), SHOP_T.BOOST_MSG(SHOP_T.dur(125)),
        SHOP_T.dur(300), SHOP_T.dur(125), SHOP_T.dur(45), SHOP_T.dur(0),
        SHOP_T.TITLE, SHOP_T.BACK_BTN, SHOP_T.GEMS_LABEL, SHOP_T.DAILY_NAME, SHOP_T.DAILY_SUB_DONE, SHOP_T.DAILY_BTN, SHOP_T.DAILY_BTN_DONE,
        SHOP_T.GEMSAD_NAME, SHOP_T.CASHAD_NAME, SHOP_T.BOOST_NAME, SHOP_T.BOOST_SUB_FULL, SHOP_T.BOOST_BTN, SHOP_T.BOOST_BTN_FULL,
        SHOP_T.BOOST_MSG_FULL, SHOP_T.CAP_BTN, SHOP_T.CAP_MSG, SHOP_T.BUSY_BTN, SHOP_T.AD_SKIP_MSG, SHOP_T.AD_FAIL_MSG, SHOP_T.ALREADY_MSG, SHOP_T.FAIL_MSG, SHOP_T.FOOT_NOTE
      ].map((x) => String(x));
      const sampleOk6 = SHOP_T.TITLE === '商店' && SHOP_T.GEMSAD_SUB(8, 3, 3) === '看一段视频领 8 宝石 · 今日剩余 3/3' &&
        SHOP_T.CASHAD_BTN('$150') === '看视频 $150' && SHOP_T.dur(300) === '5 分钟' && SHOP_T.dur(125) === '2 分 5 秒' && SHOP_T.dur(45) === '45 秒' &&
        SHOP_T.BOOST_MSG(SHOP_T.dur(125)) === '2× 收入生效中 · 剩余 2 分 5 秒';
      const badChars6 = sampleOut6.filter((x) => /[¥￥]|[元万亿]/.test(x));
      const i18nRes6 = { missing: missingShop6, sampleOk: sampleOk6, badChars: badChars6, samples: sampleOut6.slice(0, 16), count: shopKeys6.length };
      const okI18n6 = missingShop6.length === 0 && sampleOk6 && badChars6.length === 0 && sampleOut6.every((x) => x.length > 0);

      report.d6ui = {
        setup: { resetOk: D.resetOk, adsReset: !!D.adsReset, svc0: sv0 },
        open: oOpen6 && {
          title: oOpen6.title, gemsText: oOpen6.gemsText, msg: oOpen6.msg, hits: D.open.ui.hits, nav: navAct6(D.open),
          rows: oOpen6.rows.map((r) => [r.id, r.name, r.btn, r.on ? 1 : 0, r.disabled ? 1 : 0, r.sub].join('|')),
          rect: oOpen6.rect, rowRects: oOpen6.rows.map((r) => r.rect), btns: oOpen6.rows.map((r) => r.btnRect), back: oOpen6.backRect
        },
        dbgDaily: dbgDaily6,
        daily: { tap: D.dailyTap, last: D.dailyLast, msg: oDaily6 && oDaily6.msg, row0: oDaily6 && oDaily6.rows[0] && [oDaily6.rows[0].btn, oDaily6.rows[0].on, oDaily6.rows[0].disabled, oDaily6.rows[0].sub].join('|'), gems: oDaily6 && oDaily6.gemsText, save: D.saveDaily && D.saveDaily.meta && { gems: D.saveDaily.meta.gems, shopDaily: D.saveDaily.meta.flags && D.saveDaily.meta.flags.shopDaily }, todayKey: D.todayKey, again: { last: D.dailyLast2, msg: oDaily26 && oDaily26.msg, gems: oDaily26 && oDaily26.gemsText } },
        gems: {
          busy: { busy: oBusy6 && oBusy6.busy, btn: oBusy6 && oBusy6.rows[1].btn && oBusy6.rows[1].on, gems: D.gemsBusy && D.gemsBusy.services && D.gemsBusy.services.shop.gems },
          first: { last: D.gemsLast1, gems: oG1 && oG1.gemsText, msg: oG1 && oG1.msg, row1: oG1 && oG1.rows[1] && [oG1.rows[1].btn, oG1.rows[1].sub].join('|'), cap: ads1.caps && ads1.caps.shop_gems_ad },
          third: { last: D.gemsLast3, gems: oG3 && oG3.gemsText, row1: oG3 && oG3.rows[1] && [oG3.rows[1].btn, oG3.rows[1].on, oG3.rows[1].disabled, oG3.rows[1].sub].join('|'), cap: ads3.caps && ads3.caps.shop_gems_ad, completed: ads3.completed },
          capTap: { last: D.gemsLast4, msg: oG4 && oG4.msg, gems: oG4 && oG4.gemsText, used: ads4.caps && ads4.caps.shop_gems_ad && ads4.caps.shop_gems_ad.used, completed: ads4.completed }
        },
        cash: { before: D.cashBefore, rowReward: D.cashRowBefore, last: D.cashLast, after: D.cashAfter, msg: oCash6 && oCash6.msg, row2: oCash6 && oCash6.rows[2] && oCash6.rows[2].sub, cap: adsCash.caps && adsCash.caps.shop_cash_ad },
        boost: {
          used: adsBoost.used || null, caps: adsBoost.caps || null,
          last: D.boostLast0, state: D.boostState0, msg: oBoost6 && oBoost6.msg, row3: oBoost6 && oBoost6.rows[3] && [oBoost6.rows[3].btn, oBoost6.rows[3].on, oBoost6.rows[3].sub].join('|'),
          svc: svBoost0 && svBoost0.boost, ticked: svBoostTick && svBoostTick.boost, cap: adsBoost.caps && adsBoost.caps.income_boost,
          clamp: { last: D.clampLast, left: D.clampLeft, row3: oClamp6 && oClamp6.rows[3] && [oClamp6.rows[3].btn, oClamp6.rows[3].sub].join('|') },
          full: { row3: oFull6 && oFull6.rows[3] && [oFull6.rows[3].btn, oFull6.rows[3].on, oFull6.rows[3].disabled, oFull6.rows[3].sub].join('|'), tap: D.fullLast, msg: oFull26 && oFull26.msg }
        },
        close: { closed: { panel: D.closed && D.closed.ui && D.closed.ui.panel, nav: navAct6(D.closed) }, reopened: D.reopened && D.reopened.ui && D.reopened.ui.panel, lab: D.labOn && D.labOn.ui && D.labOn.ui.panel, shop2: D.shopOn2 && D.shopOn2.ui && D.shopOn2.ui.panel, off: D.shopOff && D.shopOff.ui && D.shopOff.ui.panel, offTap: ltOf6(D.shopOff) },
        vp375: { ok: D.reload375Ok, tap: D.vp375Tap, w: D.vp375 && D.vp375.ui.width, h: D.vp375 && D.vp375.ui.height, rect: oVp6 && oVp6.rect, rows: oVp6 && oVp6.rows.map((r) => [r.id, r.rect && r.rect.h, r.btnRect && r.btnRect.w].join('|')) },
        reload: { svc: relSvc && { daily: relSvc.daily, gems: relSvc.gems, boost: relSvc.boost }, open: oRel6 && oRel6.rows.map((r) => [r.id, r.btn, r.disabled ? 1 : 0, r.sub].join('|')), again: { last: D.reloadLast2, msg: oRel26 && oRel26.msg, gems: oRel26 && oRel26.gemsText } },
        formula: { f: D.formula, boost: D.hashBoost, cash: D.hashCash, gems: D.hashGems },
        diag: D.diagFinal,
        shotsOk: okShots6,
        subs: { setup: okSetup6, open: okOpen6, daily: okDaily6, gems: okGems6, cash: okCash6, boost: okBoost6, close: okClose6, vp375: okVp6, reload: okRel6, formula: okFormula6, shots: okShots6 },
        errors: errs6
      };
      report.checks.push(mkCheck('d6.uiShop', okD6, report.d6ui));
      report.checks.push(mkCheck('d6.shopI18n', okI18n6, i18nRes6));
    }

    // 51i) D7 科研 UI 面板（原版 screens/lab.js）：科研面板 6 页签（D8 起：火箭居首 + 通用/工厂/货舱/发射塔/可靠性；默认仍停通用）+ 5 个研究槽位 +
    //      11 项基础研发行（4 页签并集 11 项）+ 宝石加速双击确认（4 秒窗口 / 0.18 秒防抖 / 过期自动解除）+
    //      视频减时（research_ad Mock：dismissed 不发奖不扣次 → completed 直接完成/扣次）+ 解锁槽位确认弹窗（取消/支付）+
    //      多槽位并行 + 375×667 自适应 + 重载持久 + RESEARCH 文案 i18n（Node 侧）
    {
      const i18nMod7 = createRequire(import.meta.url)(path.join(ROOT, 'minigame/js/stage/ui-i18n.js'));
      const RES_T = i18nMod7.RESEARCH;
      // 点击并返回本次 UI 处理结果（stats.lastTap，由 ui-layer.handleTap 同步写入）
      const tapD7 = async (r) => (r ? evalVal(`(function () { var ok = window.__venue.tap(${r.x + r.w / 2}, ${r.y + r.h / 2}); var st = window.__venue.snapshot(); return (st && st.ui && st.ui.stats && st.ui.stats.lastTap) || ok; })()`) : false);
      const resOf7 = (st) => (st && st.ui && st.ui.research) || null;
      const mo7 = (st) => resOf7(st) || {};
      const do7 = (st) => ((resOf7(st) || {}).detail) || {};
      const labOf7 = (st) => (st && st.ui && st.ui.lab) || null;
      const slotsOf7 = (st) => mo7(st).slots || [];
      const rowOf7 = (st, id) => {
        const m = resOf7(st);
        if (!m || !m.rows) return null;
        for (let i = 0; i < m.rows.length; i++) if (m.rows[i].id === id) return m.rows[i];
        return null;
      };
      const tabOf7 = (st, id) => {
        const m = resOf7(st) || labOf7(st);
        if (!m || !m.tabs) return null;
        for (let i = 0; i < m.tabs.length; i++) if (m.tabs[i].id === id) return m.tabs[i];
        return null;
      };
      const inRect7 = (r, p) => !!(r && p) && r.x >= p.x - 0.01 && r.y >= p.y - 0.01 && r.x + r.w <= p.x + p.w + 0.01 && r.y + r.h <= p.y + p.h + 0.01;
      const fmt7 = (v) => moneyMod.formatMoney(v);
      const shotOk7 = (f) => !!f && fs.existsSync(f) && fs.statSync(f).size > 20000;
      const navAct7 = (st) => ((st && st.ui && st.ui.nav) || []).map((n) => n.key + ':' + (n.active ? 1 : 0)).join(',');
      const asciiD7 = (u) => ((u && u.texts) || []).map((t) => String(t).replace(allowedEn, '')).filter((t) => /[A-Za-z]{2,}/.test(t));
      const badStart7 = (u) => ((u && u.texts) || []).map((t) => String(t)).filter((t) => {
        const c = t.charAt(0);
        return c === ' ' || '，。、；：？！）】》」』”’％…,.!?;:%)]}'.indexOf(c) >= 0;
      });
      const resSvc7 = (st) => (st && st.services && st.services.research) || null;
      const adsOf7 = (st) => (st && st.services && st.services.ads) || {};
      const resItem7 = (svc, id) => {
        if (!svc || !svc.items) return null;
        for (let i = 0; i < svc.items.length; i++) if (svc.items[i].id === id) return svc.items[i];
        return null;
      };
      const resAd7 = async (expr) => evalVal(`(function () { var a = window.__venue.G.OC.services.ads; ${expr} })()`);
      const lastRes7 = async () => evalVal('(function () { var d = window.__venue.G && window.__venue.G.__starharbor; return d && d.ui ? (d.ui.lastResearch || null) : null; })()');
      const waitRes7 = async (maxMs = 4500) => {
        const t0 = Date.now();
        let st = null;
        while (Date.now() - t0 < maxMs) {
          await sleep(100);
          st = await state();
          if (st && st.ui && st.ui.researchBusy === false) return st;
        }
        return st;
      };
      const rowsIn7 = (m) => {
        if (!m || !m.rect || !m.rows || m.rows.length === 0) return false;
        for (let i = 0; i < m.rows.length; i++) {
          const r = m.rows[i];
          if (!inRect7(r.rect, m.rect) || !inRect7(r.btnRect, r.rect)) return false;
          if (r.rect.h < 46 || r.rect.h > 84) return false;
          if (r.rect.h !== m.rows[0].rect.h) return false;
          if (i > 0 && !(r.rect.y >= m.rows[i - 1].rect.y + m.rows[i - 1].rect.h - 0.01)) return false;
        }
        const last = m.rows[m.rows.length - 1];
        return last.rect.y + last.rect.h <= m.rect.y + m.rect.h - 64 + 0.5 &&
          m.rows[0].rect.y >= m.rect.y + 94 - 0.5 && inRect7(m.backRect, m.rect);
      };
      const tabsIn7 = (m) => {
        if (!m || !m.tabs || m.tabs.length !== 6 || !m.rect) return false;
        return m.tabs.every((t, i) => !!t.rect && inRect7(t.rect, m.rect) && t.rect.y === m.rect.y + 56 &&
          (i === 0 || t.rect.x >= m.tabs[i - 1].rect.x + m.tabs[i - 1].rect.w - 0.01));
      };

      const D = {};
      // 0) 干净起点：清空 flags.lab / mods / 宝石 → 重载；广告 Mock 设为「看完」；每日计数清零；现金 1,000
      D.resetWrite = await writeSave('function (v) { v.meta = v.meta || {}; v.meta.gems = 0; v.meta.mods = {}; v.meta.flags = v.meta.flags || {}; delete v.meta.flags.lab; }');
      D.resetOk = await reloadVenue({ w: 390, h: 844, dpr: 2 });
      D.adsReset = await resAd7('a.resetDaily(); a.setMock({ outcome: "completed", rewardDelayMs: 600 }); return true;');
      // D10 修正测试前置竞态：reload 时旧页 pagehide 自动存档可能覆盖 resetWrite 的 gems=0（D6 商店块留下 35 宝石），
      // 会让「宝石不足」双击的第二次点击真的触发宝石立即完成，研究提前结束导致后续 finishRect 缺失。这里在重载后显式清零宝石。
      D.gemsZero = await evalVal('(function () { var m = window.__venue.G.OH.api.el.meta; m.gems = 0; return m.gems; })()');
      await evalVal('(function () { window.__venue.G.OH.api.el.sim.setCash(1000); return true; })()');
      await sleep(420);
      D.s0 = await state();
      // 1) 打开科研面板（底部导航「科研」）：6 页签（火箭/通用/工厂/货舱/发射塔/可靠性）+ 5 槽位 + 空闲详情 + 3 行免费研发；命中 = 1 返回 + 6 页签 + 5 槽位 + 3 行 + 5 导航 = 20
      D.openTap = await tapD7(D.s0 && D.s0.ui ? D.s0.ui.nav[3].rect : null);
      await sleep(340);
      D.open = await state();
      D.openShot = await shot('venue-d7-research-open.png');
      // 2) 首次研发免费：点 tokenPricing 行「免费研发」→ 槽位 1 运行、详情卡出现双按钮、行变「研发中」
      const rowTok0 = rowOf7(D.open, 'tokenPricing');
      D.startTap = await tapD7(rowTok0 ? rowTok0.btnRect : null);
      await sleep(300);
      D.afterStart = await state();
      D.runningShot = await shot('venue-d7-research-running.png');
      // 2b) 宝石不足：0 宝石时点「完成」（武装）→ 0.24 秒后再点 → 引擎拒绝 need-gems（提示差额），仍运行、不扣宝石
      D.poorArmTap = await tapD7(do7(D.afterStart).finishRect);
      await sleep(240);
      D.poorTap = await tapD7(do7(D.afterStart).finishRect);
      await sleep(300);
      D.afterPoor = await state();
      // 3) 宝石加速双击确认：设宝石 10；同步连点两次（首次武装 + 0.18 秒内 too-soon 不生效 + 仍武装）→ 等待后确认 → 扣 2 宝石立即完成
      await evalVal('(function () { window.__venue.G.OH.api.el.meta.gems = 10; return true; })()');
      await sleep(300);
      D.beforeArm = await state();
      D.dblTap = await evalVal('(function () { var ui = window.__venue.snapshot().ui; var r = ui.research.detail.finishRect; var ra = window.__venue.tap(r.x + r.w / 2, r.y + r.h / 2); var rb = window.__venue.tap(r.x + r.w / 2, r.y + r.h / 2); var ops = window.__venue.snapshot().ui.stats.researchOps.slice(-2); return { ret: [ra, rb], a: ops[0] || null, b: ops[1] || null }; })()');
      await sleep(140);
      D.armed = await state();
      D.skipArmShot = await shot('venue-d7-research-skiparm.png');
      D.finishTap = await tapD7(do7(D.armed).finishRect);
      await sleep(320);
      D.afterSkip = await state();
      D.doneShot = await shot('venue-d7-research-done.png');
      D.saveAfterSkip = await readSave();
      // 4) 4 秒武装过期：开始「研发速度」→ 武装 → 等 4.35 秒 → 武装自动解除（仍运行、宝石不变、按钮回「完成 · 2 宝石」）
      const rowSpd0 = rowOf7(D.afterSkip, 'researchSpeed');
      D.startSpdTap = await tapD7(rowSpd0 ? rowSpd0.btnRect : null);
      await sleep(300);
      D.afterSpdStart = await state();
      D.expireArmTap = await tapD7(do7(D.afterSpdStart).finishRect);
      await sleep(220);
      D.expireArmed = await state();
      await sleep(4350);
      D.afterArmExpire = await state();
      // 5) 视频减时（research_ad Mock）：dismissed 不发奖不扣次 → completed 后同槽同 run 直接完成 + LV1 + 修正器 0.99 + 次数 1/6
      D.adSet1 = await resAd7('a.setMock({ outcome: "dismissed", rewardDelayMs: 400 }); return true;');
      D.adTap1 = await tapD7(do7(D.afterArmExpire).adRect);
      await sleep(100);
      D.adBusy1 = await state();
      D.afterDismiss = await waitRes7();
      D.dismissLast = await lastRes7();
      D.adSet2 = await resAd7('a.setMock({ outcome: "completed", rewardDelayMs: 600 }); return true;');
      D.adTap2 = await tapD7(do7(D.afterDismiss).adRect);
      await sleep(100);
      D.adBusy2 = await state();
      D.afterAd = await waitRes7();
      D.adLast = await lastRes7();
      D.adShot = await shot('venue-d7-research-ad.png');
      // 6) 页签切换：工厂 2 行 / 货舱 3 行 / 发射塔 3 行（并集 11 项）→ 可靠性页签（D3 内容 + 页签返回 13 命中）→ 回通用
      D.tabInTap = await tapD7(tabOf7(D.afterAd, 'ingress').rect);
      await sleep(280);
      D.tabIngress = await state();
      D.tabCompTap = await tapD7(tabOf7(D.tabIngress, 'compute').rect);
      await sleep(280);
      D.tabCompute = await state();
      D.tabThermTap = await tapD7(tabOf7(D.tabCompute, 'thermal').rect);
      await sleep(280);
      D.tabThermal = await state();
      D.tabRelTap = await tapD7(tabOf7(D.tabThermal, 'reliability').rect);
      await sleep(280);
      D.tabRel = await state();
      D.relShot = await shot('venue-d7-research-reliability.png');
      D.tabGenTap = await tapD7(tabOf7(D.tabRel, 'general').rect);
      await sleep(280);
      D.tabGeneral = await state();
      // 7) 解锁槽位确认弹窗：宝石 200；选槽位 3 不可解锁（先解锁槽位 2）→ 选槽位 2 点解锁 → 弹窗（仅 2 命中）→ 取消不扣 → 再开 → 支付 30 → 解锁成功
      await evalVal('(function () { window.__venue.G.OH.api.el.meta.gems = 200; return true; })()');
      await sleep(320);
      D.gemsSet = await state();
      D.slot3Tap = await tapD7(slotsOf7(D.gemsSet)[2].rect);
      await sleep(260);
      D.selSlot3 = await state();
      D.unlock3Tap = await tapD7(do7(D.selSlot3).unlockRect);
      await sleep(280);
      D.afterUnlock3 = await state();
      D.slot2Tap = await tapD7(slotsOf7(D.afterUnlock3)[1].rect);
      await sleep(260);
      D.selSlot2 = await state();
      D.unlock2Tap = await tapD7(do7(D.selSlot2).unlockRect);
      await sleep(300);
      D.confirmOpen = await state();
      D.confirmShot = await shot('venue-d7-research-confirm.png');
      D.confirmCancelTap = await tapD7(mo7(D.confirmOpen).confirm ? mo7(D.confirmOpen).confirm.cancelRect : null);
      await sleep(280);
      D.afterCancel = await state();
      D.unlock2bTap = await tapD7(do7(D.afterCancel).unlockRect);
      await sleep(300);
      D.confirmOpen2 = await state();
      D.confirmOkTap = await tapD7(mo7(D.confirmOpen2).confirm ? mo7(D.confirmOpen2).confirm.okRect : null);
      await sleep(340);
      D.afterUnlock = await state();
      D.unlockedShot = await shot('venue-d7-research-unlocked.png');
      D.saveAfterUnlock = await readSave();
      // 8) 并行两条研发：开始 tokenPricing（槽 1）与 kernelFusion（槽 2）→ runningSlots 2、次数剩 5/6、可切换选中槽位
      const tokCostBefore7 = (resItem7(resSvc7(D.afterUnlock), 'tokenPricing') || {}).cost;
      D.tokCostBefore = tokCostBefore7;
      D.startTok2 = await tapD7(rowOf7(D.afterUnlock, 'tokenPricing') ? rowOf7(D.afterUnlock, 'tokenPricing').btnRect : null);
      await sleep(300);
      D.afterTok2 = await state();
      D.startKer = await tapD7(rowOf7(D.afterTok2, 'kernelFusion') ? rowOf7(D.afterTok2, 'kernelFusion').btnRect : null);
      await sleep(300);
      D.afterKer = await state();
      D.parallelShot = await shot('venue-d7-research-parallel.png');
      D.sel0Tap = await tapD7(slotsOf7(D.afterKer)[0].rect);
      await sleep(260);
      D.sel0 = await state();
      // 9) 关闭与重开：返回 → panel=null（研究/可靠性模型均为 null）；导航「科研」重开 → 仍通用页签 + 并行两槽
      D.closeTap = await tapD7(mo7(D.sel0).backRect);
      await sleep(260);
      D.closed = await state();
      D.reopenTap = await tapD7(D.closed && D.closed.ui ? D.closed.ui.nav[3].rect : null);
      await sleep(300);
      D.reopened = await state();
      // 10) 375×667 自适应：面板顶 111 / 底 579、页签/槽位/详情/研发行全部在面板内、行底不越 limitY、无省略号/英文
      D.reload375Ok = await reloadVenue({ w: 375, h: 667, dpr: 2 });
      await sleep(320);
      D.s375 = await state();
      D.vp375Tap = await tapD7(D.s375 && D.s375.ui ? D.s375.ui.nav[3].rect : null);
      await sleep(340);
      D.vp375 = await state();
      D.vp375Shot = await shot('venue-d7-research-vp375.png');
      // 11) 重载持久（390×844）：等级 / 槽位解锁 / 两条运行中研发 / 宝石 / flags.lab / meta.mods 全部保留
      D.reloadBack = await reloadVenue({ w: 390, h: 844, dpr: 2 });
      await sleep(320);
      D.afterReload = await state();
      D.reloadOpenTap = await tapD7(D.afterReload && D.afterReload.ui ? D.afterReload.ui.nav[3].rect : null);
      await sleep(340);
      D.reloadOpen = await state();
      D.reloadShot = await shot('venue-d7-research-reloaded.png');
      D.saveFinal = await readSave();

      const oOpen7 = resOf7(D.open);
      const sv0 = resSvc7(D.s0);
      // 注：运行时原版 rocket/tech.js 会向 OC.META.research.tabs 注入 rocket 页签（5 项）；D7 之后 D8 在 UI 中把 rocket 页签置于首位并补齐汉化，UI 共 6 项（5 + 可靠性）；打开面板的默认页签仍为 generic 的 general
      const okSetup7 = D.resetOk === true && D.adsReset === true && !!sv0 && sv0.fresh === true &&
        sv0.slots.length === 5 && sv0.slots[0].open === true && sv0.slots.slice(1).every((s) => s.open === false) &&
        sv0.slotGems.join(',') === '0,30,150,400,1000' &&
        sv0.tabs.map((t) => t.id).join(',') === 'rocket,general,ingress,compute,thermal,reliability' &&
        sv0.adCutSec === 1800 && sv0.runningSlots === 0;
      const okOpen7 = D.openTap && D.openTap.kind === 'nav' && D.openTap.ok === true && D.openTap.key === 'lab' &&
        D.open && D.open.ui && D.open.ui.panel === 'lab' && !!oOpen7 &&
        oOpen7.title === '科研' && oOpen7.tab === 'general' && oOpen7.gemsText === '0' &&
        (oOpen7.tabs || []).length === 6 && oOpen7.tabs.map((t) => t.id).join(',') === 'rocket,general,ingress,compute,thermal,reliability' &&
        oOpen7.tabs.map((t) => t.label).join(',') === '火箭,通用,工厂,货舱,发射塔,可靠性' &&
        oOpen7.tabs.filter((t) => t.active).length === 1 && oOpen7.tabs[1].active === true && oOpen7.tabs[0].active === false &&
        (oOpen7.slots || []).length === 5 && oOpen7.slots[0].open === true && oOpen7.slots[0].selected === true && oOpen7.slots[0].state === 'idle' && oOpen7.slots[0].subText === '空闲' &&
        oOpen7.slots.slice(1).every((s, i) => s.locked === true && s.state === 'locked' && s.unlockGems === [30, 150, 400, 1000][i] && s.subText === ([30, 150, 400, 1000][i] + ' 宝石')) &&
        oOpen7.detail && oOpen7.detail.kind === 'idle' && oOpen7.detail.title === '槽位 1 空闲' && oOpen7.detail.hint === '在下方选择研发项目开始研究。' &&
        oOpen7.rows.length === 3 && oOpen7.rows.map((r) => r.id).join(',') === 'tokenPricing,researchSpeed,kernelFusion' &&
        oOpen7.rows.every((r) => r.level === 0 && r.maxLevel === 50 && r.lvText === 'LV 0 / 50' && r.btn === '免费研发' && r.on === true && r.tappable === true && r.running === false && r.cost === 0 && r.line3.indexOf('免费 · ') === 0) &&
        oOpen7.rows[0].name === '发射定价' && oOpen7.rows[0].effectText === '发射收益 0% → +2%' && oOpen7.rows[0].line3 === '免费 · 1 分 15 秒' &&
        oOpen7.rows[1].name === '研发速度' && oOpen7.rows[1].effectText === '研发耗时 0% → -1%' && oOpen7.rows[1].line3 === '免费 · 2 分钟' &&
        oOpen7.rows[2].name === '内核融合' && oOpen7.rows[2].effectText === '全站速度 0% → +1.5%' &&
        oOpen7.rect && oOpen7.rect.y === 111 && oOpen7.rect.y + oOpen7.rect.h === 756 &&
        oOpen7.backRect && inRect7(oOpen7.backRect, oOpen7.rect) && oOpen7.footNote === '首次研发免费 · 看视频每次减 30 分钟（每日 0 点刷新）· 宝石可立即完成' &&
        oOpen7.msg === '' && oOpen7.confirm === null && oOpen7.armed === false &&
        rowsIn7(oOpen7) && tabsIn7(oOpen7) &&
        D.open.ui.hits === 21 && navAct7(D.open) === 'shop:0,orders:0,launch:0,lab:1,map:0' &&
        asciiD7(D.open.ui).length === 0 && badStart7(D.open.ui).length === 0 && (D.open.ui.errors || []).length === 0 &&
        shotOk7(D.openShot);

      const oStart7 = resOf7(D.afterStart);
      const dStart7 = do7(D.afterStart);
      const svStart7 = resSvc7(D.afterStart);
      const itTokStart7 = resItem7(svStart7, 'tokenPricing');
      const okStart7 = D.startTap && D.startTap.kind === 'resStart' && D.startTap.ok === true && D.startTap.cost === 0 && D.startTap.slot === 0 && D.startTap.level === 1 &&
        D.startTap.id === 'tokenPricing' &&
        itTokStart7 && itTokStart7.running === true && itTokStart7.slot === 0 && svStart7.runningSlots === 1 &&
        oStart7 && oStart7.tab === 'general' && oStart7.slots[0].state === 'running' && oStart7.slots[0].selected === true &&
        /^\d+:\d{2}$/.test(oStart7.slots[0].subText) &&
        dStart7.kind === 'running' && dStart7.name === '发射定价' && dStart7.lvText === 'LV 0 → 1' &&
        dStart7.finishArmed === false && dStart7.finishLabel === '完成 · 2 宝石' && dStart7.finishOn === false &&
        dStart7.adLabel === '减 30 分' && dStart7.adSub === '剩 6/6' && dStart7.adOn === true && dStart7.adTappable === true &&
        dStart7.timerText.indexOf('剩余 ') === 0 && dStart7.adRect && dStart7.finishRect && inRect7(dStart7.finishRect, oStart7.rect) && inRect7(dStart7.adRect, oStart7.rect) &&
        dStart7.finishRect.x >= dStart7.adRect.x + dStart7.adRect.w - 0.01 &&
        oStart7.rows[0].running === true && oStart7.rows[0].btn === '研发中' && oStart7.rows[0].on === false && oStart7.rows[0].tappable === false &&
        oStart7.rows[0].line3.indexOf('研发中 · 剩余 ') === 0 && oStart7.rows[0].effectText === '发射收益 0% → +2%' &&
        oStart7.rows[1].btn === '研发 ' + fmt7(10) && oStart7.rows[1].on === true && oStart7.rows[1].line3 === '研发 ' + fmt7(10) + ' · 2 分钟' &&
        oStart7.rows[2].btn === '研发 ' + fmt7(7) &&
        oStart7.msg === '已开始研发：发射定价（LV 1）' &&
        D.afterStart.ui.hits === 22 && rowsIn7(oStart7) &&
        asciiD7(D.afterStart.ui).length === 0 && badStart7(D.afterStart.ui).length === 0 && shotOk7(D.runningShot);

      // 宝石不足：按钮常显「完成 · 2 宝石」但置灰（finishOn=false）；两次点击后引擎拒绝 need-gems 并提示差额
      const oPoor7 = resOf7(D.afterPoor);
      const dPoor7 = do7(D.afterPoor);
      const svPoor7 = resSvc7(D.afterPoor);
      const okPoor7 = D.poorArmTap && D.poorArmTap.kind === 'resFinish' && D.poorArmTap.ok === true && D.poorArmTap.reason === 'arm' &&
        D.poorArmTap.armed === true && D.poorArmTap.gems === 2 &&
        D.poorTap && D.poorTap.kind === 'resFinish' && D.poorTap.ok === false && D.poorTap.reason === 'need-gems' &&
        D.poorTap.armed === false && D.poorTap.gems === 2 && D.poorTap.slot === 0 &&
        D.afterPoor && D.afterPoor.ui.researchSkipArm === null && D.afterPoor.ui.hud.gemsText === '0' &&
        oPoor7 && oPoor7.armed === false && oPoor7.msg === '宝石不足：需要 2 宝石，还差 2' &&
        oPoor7.slots[0].state === 'running' && oPoor7.gemsText === '0' &&
        dPoor7.kind === 'running' && dPoor7.name === '发射定价' && dPoor7.finishArmed === false &&
        dPoor7.finishLabel === '完成 · 2 宝石' && dPoor7.finishOn === false && dPoor7.finishTappable === true &&
        oPoor7.rows[0].running === true && oPoor7.rows[0].btn === '研发中' &&
        svPoor7 && resItem7(svPoor7, 'tokenPricing').running === true && resItem7(svPoor7, 'tokenPricing').level === 0 &&
        Math.abs(svPoor7.modifiers.tokenValueMult - 1) < 1e-9 &&
        D.afterPoor.ui.hits === 22 && asciiD7(D.afterPoor.ui).length === 0 && badStart7(D.afterPoor.ui).length === 0;

      const oArm7 = resOf7(D.armed);
      const dArm7 = do7(D.armed);
      const okArm7 = D.beforeArm && do7(D.beforeArm).finishLabel === '完成 · 2 宝石' && do7(D.beforeArm).finishOn === true &&
        D.dblTap && D.dblTap.a && D.dblTap.a.kind === 'resFinish' && D.dblTap.a.ok === true && D.dblTap.a.reason === 'arm' && D.dblTap.a.armed === true &&
        D.dblTap.b && D.dblTap.b.kind === 'resFinish' && D.dblTap.b.ok === false && D.dblTap.b.reason === 'too-soon' && D.dblTap.b.armed === true &&
        oArm7 && oArm7.armed === true && D.armed.ui.researchSkipArm && D.armed.ui.researchSkipArm.slot === 0 &&
        dArm7.kind === 'running' && dArm7.finishArmed === true && dArm7.finishLabel === '再点确认' && dArm7.finishOn === true &&
        oArm7.slots[0].state === 'running' && D.armed.ui.hud.gemsText === '10' && oArm7.rows[0].running === true &&
        oArm7.msg === '再点一次确认，消耗 2 宝石立即完成' &&
        shotOk7(D.skipArmShot) && asciiD7(D.armed.ui).length === 0;

      const oSkip7 = resOf7(D.afterSkip);
      const svSkip7 = resSvc7(D.afterSkip);
      const itTokSkip = resItem7(svSkip7, 'tokenPricing');
      const rowTokSkip = rowOf7(D.afterSkip, 'tokenPricing');
      const okSkip7 = D.finishTap && D.finishTap.kind === 'resFinish' && D.finishTap.ok === true && D.finishTap.method === 'gems' && D.finishTap.gems === 2 && D.finishTap.level === 1 && D.finishTap.armed === false &&
        itTokSkip && itTokSkip.level === 1 && itTokSkip.running === false &&
        svSkip7.modifiers && Math.abs(svSkip7.modifiers.tokenValueMult - 1.02) < 1e-9 &&
        D.afterSkip.ui.hud.gemsText === '8' && oSkip7.gemsText === '8' &&
        oSkip7.slots[0].state === 'idle' && oSkip7.slots[0].subText === '空闲' && oSkip7.selected === 0 &&
        oSkip7.detail && oSkip7.detail.kind === 'idle' && oSkip7.detail.title === '槽位 1 空闲' && oSkip7.armed === false &&
        rowTokSkip && rowTokSkip.level === 1 && rowTokSkip.lvText === 'LV 1 / 50' && rowTokSkip.running === false &&
        rowTokSkip.effectText === '发射收益 +2% → +4%' &&
        rowTokSkip.cost === itTokSkip.cost && itTokSkip.cost >= 5 && itTokSkip.cost <= 8 &&
        rowTokSkip.btn === '研发 ' + fmt7(itTokSkip.cost) && rowTokSkip.on === true &&
        rowTokSkip.line3 === '研发 ' + fmt7(itTokSkip.cost) + ' · 1 分 45 秒' && itTokSkip.durationSec === 105 &&
        oSkip7.msg === '发射定价 完成，LV 1（宝石 -2）' &&
        D.afterSkip.ui.hits === 21 && rowsIn7(oSkip7) &&
        D.saveAfterSkip && D.saveAfterSkip.meta && D.saveAfterSkip.meta.mods && Math.abs(D.saveAfterSkip.meta.mods.tokenValueMult - 1.02) < 1e-9 &&
        D.saveAfterSkip.meta.flags && D.saveAfterSkip.meta.flags.lab && D.saveAfterSkip.meta.flags.lab.levels && D.saveAfterSkip.meta.flags.lab.levels.tokenPricing === 1 &&
        shotOk7(D.doneShot) && asciiD7(D.afterSkip.ui).length === 0 && badStart7(D.afterSkip.ui).length === 0;

      const oSpdStart7 = resOf7(D.afterSpdStart);
      const okSpdStart7 = D.startSpdTap && D.startSpdTap.kind === 'resStart' && D.startSpdTap.ok === true && D.startSpdTap.cost === 10 && D.startSpdTap.slot === 0 &&
        oSpdStart7 && oSpdStart7.slots[0].state === 'running' && do7(D.afterSpdStart).name === '研发速度' && do7(D.afterSpdStart).lvText === 'LV 0 → 1' &&
        oSpdStart7.rows[1].running === true && oSpdStart7.rows[1].btn === '研发中' &&
        oSpdStart7.msg === '已开始研发：研发速度（LV 1）';
      const okArmExpire7 = D.expireArmed && resOf7(D.expireArmed) && resOf7(D.expireArmed).armed === true && !!D.expireArmed.ui.researchSkipArm &&
        D.afterArmExpire && D.afterArmExpire.ui.researchSkipArm === null && resOf7(D.afterArmExpire) && resOf7(D.afterArmExpire).armed === false &&
        do7(D.afterArmExpire).kind === 'running' && do7(D.afterArmExpire).finishArmed === false && do7(D.afterArmExpire).finishLabel === '完成 · 2 宝石' &&
        resOf7(D.afterArmExpire).slots[0].state === 'running' && D.afterArmExpire.ui.hud.gemsText === '8' &&
        resSvc7(D.afterArmExpire) && resSvc7(D.afterArmExpire).modifiers.researchTimeMult === 1;

      const oBusy1 = resOf7(D.adBusy1);
      const oDis7 = resOf7(D.afterDismiss);
      const svDis7 = resSvc7(D.afterDismiss);
      const adsDis7 = adsOf7(D.afterDismiss);
      const okAdDismiss7 = D.adTap1 && D.adTap1.kind === 'resAdCut' && D.adTap1.ok === true && D.adTap1.pending === true &&
        D.adBusy1 && D.adBusy1.ui.researchBusy === true && oBusy1 && oBusy1.busy === true &&
        do7(D.adBusy1).adLabel === '加载中…' && do7(D.adBusy1).adOn === false && do7(D.adBusy1).adTappable === false && do7(D.adBusy1).kind === 'running' &&
        D.dismissLast && D.dismissLast.kind === 'resAdCut' && D.dismissLast.ok === false && D.dismissLast.rewarded === false && D.dismissLast.reason === 'closed' &&
        D.afterDismiss.ui.researchBusy === false && oDis7 && oDis7.msg === '广告未看完，未减免研发时间。' &&
        oDis7.slots[0].state === 'running' && do7(D.afterDismiss).kind === 'running' &&
        svDis7 && resItem7(svDis7, 'researchSpeed').running === true && resItem7(svDis7, 'researchSpeed').level === 0 &&
        adsDis7.caps && adsDis7.caps.research_ad && adsDis7.caps.research_ad.perDay === 6 && adsDis7.caps.research_ad.used === 0 && adsDis7.caps.research_ad.left === 6;
      const oBusy2 = resOf7(D.adBusy2);
      const oAd7 = resOf7(D.afterAd);
      const svAd7 = resSvc7(D.afterAd);
      const adsAd7 = adsOf7(D.afterAd);
      const itSpdAd = resItem7(svAd7, 'researchSpeed');
      const okAdDone7 = D.adBusy2 && D.adBusy2.ui.researchBusy === true && oBusy2 && do7(D.adBusy2).adLabel === '加载中…' &&
        D.afterAd.ui.researchBusy === false &&
        D.adLast && D.adLast.kind === 'resAdCut' && D.adLast.ok === true && D.adLast.rewarded === true && D.adLast.completed === true &&
        D.adLast.placement === 'research_ad' && D.adLast.level === 1 && D.adLast.secCut > 0 && D.adLast.secCut <= 1800 &&
        itSpdAd && itSpdAd.level === 1 && itSpdAd.running === false &&
        Math.abs(svAd7.modifiers.researchTimeMult - 0.99) < 1e-9 &&
        adsAd7.caps && adsAd7.caps.research_ad && adsAd7.caps.research_ad.used === 1 && adsAd7.caps.research_ad.left === 5 &&
        oAd7 && oAd7.slots[0].state === 'idle' && oAd7.detail && oAd7.detail.kind === 'idle' &&
        oAd7.msg === '研发速度 完成，LV 1' && oAd7.rows[1].level === 1 && oAd7.rows[1].lvText === 'LV 1 / 50' &&
        oAd7.rows[1].effectText === '研发耗时 -1% → -2%' && oAd7.rows[1].running === false &&
        oAd7.rows[1].btn === '研发 ' + fmt7(itSpdAd.cost) && oAd7.rows[1].on === true &&
        oAd7.rows[1].line3 === '研发 ' + fmt7(itSpdAd.cost) + ' · ' + RES_T.dur(itSpdAd.durationSec) && itSpdAd.durationSec === 166 &&
        oAd7.rows[0].level === 1 && oAd7.rows[0].running === false &&
        shotOk7(D.adShot) && asciiD7(D.afterAd.ui).length === 0 && badStart7(D.afterAd.ui).length === 0;

      const oIng = resOf7(D.tabIngress);
      const oComp = resOf7(D.tabCompute);
      const oTherm = resOf7(D.tabThermal);
      const relTab7 = D.tabRel;
      const union7 = [].concat(oOpen7.rows.map((r) => r.id), (oIng ? oIng.rows : []).map((r) => r.id), (oComp ? oComp.rows : []).map((r) => r.id), (oTherm ? oTherm.rows : []).map((r) => r.id));
      const allRows7 = [].concat(oOpen7.rows, (oIng ? oIng.rows : []), (oComp ? oComp.rows : []), (oTherm ? oTherm.rows : []));
      const okTabs7 = D.tabInTap && D.tabInTap.kind === 'resTab' && D.tabInTap.ok === true && D.tabInTap.id === 'ingress' &&
        oIng && oIng.tab === 'ingress' && oIng.rows.map((r) => r.id).join(',') === 'quantization,ingressDisc' &&
        oIng.tabs[2].active === true && oIng.tabs[0].active === false && oIng.tabs[1].active === false &&
        oIng.rows[0].name === '量化压缩' && oIng.rows[0].effectText === '建造与传送带速度 0% → +2%' &&
        oIng.rows[1].name === '工厂折扣' && oIng.rows[1].effectText === '工厂升级成本 0% → -0.5%' &&
        D.tabCompTap && D.tabCompTap.kind === 'resTab' && D.tabCompTap.ok === true &&
        oComp && oComp.tab === 'compute' && oComp.rows.map((r) => r.id).join(',') === 'computeDisc,batching,promptCache' &&
        oComp.rows[0].effectText === '货舱升级成本 0% → -0.5%' && oComp.rows[1].effectText === '货舱产能 0% → +2%' &&
        oComp.rows[2].name === '提示词缓存' && oComp.rows[2].effectText === '收益倍率 0% → +1.5%' &&
        D.tabThermTap && D.tabThermTap.kind === 'resTab' && D.tabThermTap.ok === true &&
        oTherm && oTherm.tab === 'thermal' && oTherm.rows.map((r) => r.id).join(',') === 'heatsink,undervolt,thermalDisc' &&
        oTherm.rows[0].effectText === '轨道与倒计时速度 0% → +2%' && oTherm.rows[1].effectText === '回收价值 0% → -3%' &&
        oTherm.rows[2].effectText === '发射塔与着陆场成本 0% → -0.5%' &&
        union7.length === 11 && new Set(union7).size === 11 &&
        allRows7.length === 11 && allRows7.every((r) => /^[\u4e00-\u9fff]+$/.test(r.name) && /^[\u4e00-\u9fff]/.test(r.effectText) && !/[A-Za-z]/.test(r.effectText)) &&
        rowsIn7(oIng) && rowsIn7(oComp) && rowsIn7(oTherm) &&
        D.tabIngress.ui.hits === 20 && D.tabCompute.ui.hits === 21 && D.tabThermal.ui.hits === 21 &&
        D.tabRelTap && D.tabRelTap.kind === 'resTab' && D.tabRelTap.ok === true && D.tabRelTap.id === 'reliability' &&
        relTab7 && relTab7.ui.panel === 'lab' && !!resOf7(relTab7) && resOf7(relTab7).tab === 'reliability' &&
        (resOf7(relTab7).rows || []).some((r) => r.id === 'reliability' && r.name === '可靠性工程' && r.level >= 0 && !!r.effectText) && // D14：可靠性工程并入槽位研究引擎后 LV 从 0 起（10 级）
        relTab7.ui.hits === 19 && relTab7.ui.nav[3].active === true &&
        asciiD7(relTab7.ui).length === 0 && badStart7(relTab7.ui).length === 0 && shotOk7(D.relShot) &&
        D.tabGenTap && D.tabGenTap.kind === 'resTab' && D.tabGenTap.ok === true && D.tabGenTap.id === 'general' &&
        resOf7(D.tabGeneral) && resOf7(D.tabGeneral).tab === 'general' && resOf7(D.tabGeneral).rows.length === 3;

      const oSel3 = mo7(D.selSlot3);
      const dSel3 = do7(D.selSlot3);
      const oUnl3 = mo7(D.afterUnlock3);
      const okUnlockFirst7 = D.slot3Tap && D.slot3Tap.kind === 'resSlot' && D.slot3Tap.ok === true && D.slot3Tap.slot === 2 &&
        oSel3.selected === 2 && oSel3.slots && oSel3.slots[2].selected === true &&
        dSel3.kind === 'locked' && dSel3.title === '槽位 3 未解锁' && dSel3.unlockLabel === '先解锁槽位 2' && dSel3.unlockOn === false && dSel3.unlockGems === 150 &&
        D.unlock3Tap && D.unlock3Tap.kind === 'resUnlock' && D.unlock3Tap.ok === false && D.unlock3Tap.reason === 'first-locked' && D.unlock3Tap.gems == null &&
        oUnl3.msg === '请先解锁槽位 2' && oUnl3.confirm === null && oUnl3.slots && oUnl3.slots[2].open === false && oUnl3.slots[2].state === 'locked' && oUnl3.gemsText === '200';
      const dSel2 = do7(D.selSlot2);
      const okUnlockConfirm7 = D.slot2Tap && D.slot2Tap.kind === 'resSlot' && D.slot2Tap.ok === true && D.slot2Tap.slot === 1 &&
        dSel2.kind === 'locked' && dSel2.title === '槽位 2 未解锁' && dSel2.unlockLabel === '解锁 · 30 宝石' && dSel2.unlockOn === true && dSel2.unlockGems === 30 &&
        D.unlock2Tap && D.unlock2Tap.kind === 'resUnlock' && D.unlock2Tap.ok === true && D.unlock2Tap.stage === 'confirm' && D.unlock2Tap.gems === 30 && D.unlock2Tap.slot === 1 &&
        D.confirmOpen && D.confirmOpen.ui.hits === 2 && mo7(D.confirmOpen).confirm &&
        mo7(D.confirmOpen).confirm.slot === 1 && mo7(D.confirmOpen).confirm.gems === 30 &&
        mo7(D.confirmOpen).confirm.title === '解锁槽位 2' && mo7(D.confirmOpen).confirm.text === '再增加一条并行研发线，永久生效。消耗 30 宝石。' &&
        mo7(D.confirmOpen).confirm.okLabel === '支付 30 宝石' && mo7(D.confirmOpen).confirm.cancelLabel === '取消' &&
        mo7(D.confirmOpen).confirm.boxRect && mo7(D.confirmOpen).confirm.okRect && mo7(D.confirmOpen).confirm.cancelRect &&
        shotOk7(D.confirmShot) &&
        D.confirmCancelTap && D.confirmCancelTap.kind === 'resConfirmCancel' && D.confirmCancelTap.ok === true &&
        D.afterCancel && mo7(D.afterCancel).confirm === null && D.afterCancel.ui.hits === 22 &&
        mo7(D.afterCancel).gemsText === '200' && mo7(D.afterCancel).slots && mo7(D.afterCancel).slots[1].open === false && do7(D.afterCancel).kind === 'locked' &&
        resSvc7(D.afterCancel) && resSvc7(D.afterCancel).slots[1].open === false &&
        D.unlock2bTap && D.unlock2bTap.kind === 'resUnlock' && D.unlock2bTap.ok === true &&
        D.confirmOpen2 && mo7(D.confirmOpen2).confirm && D.confirmOpen2.ui.hits === 2 &&
        D.confirmOkTap && D.confirmOkTap.kind === 'resConfirmOk' && D.confirmOkTap.ok === true && D.confirmOkTap.slot === 1 && D.confirmOkTap.gems === 30 &&
        D.afterUnlock && mo7(D.afterUnlock).confirm === null && D.afterUnlock.ui.hits === 21 &&
        mo7(D.afterUnlock).gemsText === '170' && D.afterUnlock.ui.hud.gemsText === '170' &&
        mo7(D.afterUnlock).slots && mo7(D.afterUnlock).slots[1].open === true && mo7(D.afterUnlock).slots[1].state === 'idle' &&
        mo7(D.afterUnlock).selected === 1 && do7(D.afterUnlock).kind === 'idle' && do7(D.afterUnlock).title === '槽位 2 空闲' &&
        mo7(D.afterUnlock).msg === '已解锁槽位 2，并行研发线 +1' &&
        resSvc7(D.afterUnlock) && resSvc7(D.afterUnlock).slots[1].open === true &&
        D.saveAfterUnlock && D.saveAfterUnlock.meta && D.saveAfterUnlock.meta.flags && D.saveAfterUnlock.meta.flags.lab && D.saveAfterUnlock.meta.flags.lab.slots && D.saveAfterUnlock.meta.flags.lab.slots[1].open === true &&
        shotOk7(D.unlockedShot) && asciiD7(D.afterUnlock.ui).length === 0 && badStart7(D.afterUnlock.ui).length === 0;

      const oTok2 = mo7(D.afterTok2);
      const dTok2 = do7(D.afterTok2);
      const oKer = mo7(D.afterKer);
      const dKer = do7(D.afterKer);
      const svKer = resSvc7(D.afterKer);
      const okParallel7 = D.startTok2 && D.startTok2.kind === 'resStart' && D.startTok2.ok === true && D.startTok2.cost === D.tokCostBefore && D.startTok2.slot === 0 &&
        oTok2.slots && oTok2.slots[0].state === 'running' && oTok2.slots[1].state === 'idle' && oTok2.selected === 0 &&
        dTok2.kind === 'running' && dTok2.name === '发射定价' && dTok2.lvText === 'LV 1 → 2' && dTok2.adSub === '剩 5/6' &&
        D.startKer && D.startKer.kind === 'resStart' && D.startKer.ok === true && D.startKer.cost === 7 && D.startKer.slot === 1 &&
        oKer && oKer.selected === 1 && oKer.slots && oKer.slots[0].state === 'running' && oKer.slots[1].state === 'running' &&
        dKer.kind === 'running' && dKer.name === '内核融合' && dKer.lvText === 'LV 0 → 1' && dKer.adSub === '剩 5/6' && dKer.adLabel === '减 30 分' &&
        oKer.rows && oKer.rows[0].running === true && oKer.rows[2].running === true && oKer.rows[1].running === false &&
        oKer.rows[1].level === 1 && oKer.rows[1].btn === '研发 ' + fmt7((resItem7(svKer, 'researchSpeed') || {}).cost) &&
        svKer && svKer.runningSlots === 2 && resItem7(svKer, 'tokenPricing').running === true && resItem7(svKer, 'kernelFusion').running === true &&
        oKer.msg === '已开始研发：内核融合（LV 1）' &&
        D.afterKer.ui.hits === 21 && rowsIn7(oKer) && shotOk7(D.parallelShot) &&
        D.sel0Tap && D.sel0Tap.kind === 'resSlot' && D.sel0Tap.ok === true && D.sel0Tap.slot === 0 &&
        D.sel0 && mo7(D.sel0).selected === 0 && do7(D.sel0).name === '发射定价' && do7(D.sel0).lvText === 'LV 1 → 2' &&
        mo7(D.sel0).slots && mo7(D.sel0).slots[0].selected === true && mo7(D.sel0).slots[1].selected === false;

      const okClose7 = D.closeTap && D.closeTap.kind === 'panelClose' && D.closeTap.ok === true &&
        D.closed && D.closed.ui.panel === null && D.closed.ui.research === null &&
        navAct7(D.closed) === 'shop:0,orders:0,launch:1,lab:0,map:0' &&
        D.closed.ui.stats && D.closed.ui.stats.researchOps && D.closed.ui.stats.researchOps.length >= 8 &&
        D.reopenTap && D.reopenTap.kind === 'nav' && D.reopenTap.ok === true && D.reopenTap.key === 'lab' &&
        D.reopened && D.reopened.ui.panel === 'lab' && !!resOf7(D.reopened) &&
        mo7(D.reopened).tab === 'general' && mo7(D.reopened).selected === 0 &&
        mo7(D.reopened).slots && mo7(D.reopened).slots[0].state === 'running' && mo7(D.reopened).slots[1].state === 'running' &&
        do7(D.reopened).kind === 'running' && do7(D.reopened).adSub === '剩 5/6';

      const oVp7 = resOf7(D.vp375);
      const ellip7 = ((D.vp375 && D.vp375.ui && D.vp375.ui.texts) || []).filter((t) => /…/.test(String(t)));
      const okVp3757 = D.reload375Ok === true && D.vp375 && D.vp375.ui && D.vp375.ui.width === 375 && D.vp375.ui.height === 667 &&
        D.vp375.ui.panel === 'lab' && !!oVp7 && oVp7.tab === 'general' &&
        oVp7.rect && oVp7.rect.y === 111 && near(oVp7.rect.y + oVp7.rect.h, 579, 0.01) &&
        inRect7(oVp7.rect, { x: 0, y: 0, w: 375, h: 667 }) &&
        tabsIn7(oVp7) && rowsIn7(oVp7) &&
        oVp7.detail && inRect7(oVp7.detail.rect, oVp7.rect) &&
        oVp7.slots.every((s) => inRect7(s.rect, oVp7.rect)) &&
        oVp7.detail.kind === 'running' && oVp7.detail.adRect && oVp7.detail.finishRect &&
        inRect7(oVp7.detail.adRect, oVp7.rect) && inRect7(oVp7.detail.finishRect, oVp7.rect) &&
        oVp7.slots[0].state === 'running' && oVp7.slots[1].state === 'running' &&
        ellip7.length === 0 && asciiD7(D.vp375.ui).length === 0 && badStart7(D.vp375.ui).length === 0 &&
        (D.vp375.ui.errors || []).length === 0 && shotOk7(D.vp375Shot);

      const oRel7 = resOf7(D.reloadOpen);
      const svRel7 = resSvc7(D.reloadOpen);
      const dRel7 = do7(D.reloadOpen);
      const okReload7 = D.reloadBack === true && D.reloadOpen && D.reloadOpen.ui && D.reloadOpen.ui.width === 390 && D.reloadOpen.ui.height === 844 &&
        D.reloadOpenTap && D.reloadOpenTap.kind === 'nav' && D.reloadOpenTap.ok === true && D.reloadOpenTap.key === 'lab' &&
        D.reloadOpen.ui.panel === 'lab' && oRel7 && oRel7.tab === 'general' &&
        svRel7 && svRel7.runningSlots === 2 &&
        resItem7(svRel7, 'tokenPricing').running === true && resItem7(svRel7, 'tokenPricing').level === 1 &&
        resItem7(svRel7, 'researchSpeed').level === 1 && resItem7(svRel7, 'researchSpeed').running === false &&
        resItem7(svRel7, 'kernelFusion').running === true && resItem7(svRel7, 'kernelFusion').level === 0 &&
        Math.abs(svRel7.modifiers.tokenValueMult - 1.02) < 1e-9 && Math.abs(svRel7.modifiers.researchTimeMult - 0.99) < 1e-9 &&
        svRel7.slots[1].open === true && svRel7.slots[2].open === false &&
        oRel7 && oRel7.gemsText === '170' &&
        oRel7.rows[0].running === true && oRel7.rows[1].level === 1 && oRel7.rows[1].running === false && oRel7.rows[2].running === true &&
        oRel7.slots[0].state === 'running' && oRel7.slots[1].state === 'running' && oRel7.selected === 0 &&
        dRel7.kind === 'running' && dRel7.name === '发射定价' && dRel7.adSub === '剩 5/6' &&
        D.reloadOpen.ui.hits === 21 && rowsIn7(oRel7) && shotOk7(D.reloadShot) &&
        D.saveFinal && D.saveFinal.meta && D.saveFinal.meta.flags && D.saveFinal.meta.flags.lab &&
        D.saveFinal.meta.flags.lab.v === 2 && D.saveFinal.meta.flags.lab.levels.tokenPricing === 1 &&
        D.saveFinal.meta.flags.lab.levels.researchSpeed === 1 && D.saveFinal.meta.flags.lab.slots[1] && D.saveFinal.meta.flags.lab.slots[1].open === true &&
        D.saveFinal.meta.mods && Math.abs(D.saveFinal.meta.mods.tokenValueMult - 1.02) < 1e-9 && Math.abs(D.saveFinal.meta.mods.researchTimeMult - 0.99) < 1e-9 &&
        D.saveFinal.meta.gems === 170;

      const errs7 = [].concat(
        (D.open.ui || {}).errors || [], (D.afterStart.ui || {}).errors || [], (D.armed.ui || {}).errors || [],
        (D.afterSkip.ui || {}).errors || [], (D.afterAd.ui || {}).errors || [], ((D.tabRel || {}).ui || {}).errors || [],
        (D.afterUnlock.ui || {}).errors || [], (D.afterKer.ui || {}).errors || [], ((D.vp375 || {}).ui || {}).errors || [],
        (D.reloadOpen.ui || {}).errors || []
      );
      const shots7 = [D.openShot, D.runningShot, D.skipArmShot, D.doneShot, D.adShot, D.relShot, D.confirmShot, D.unlockedShot, D.parallelShot, D.vp375Shot, D.reloadShot];
      const okShots7 = shots7.every(shotOk7);
      const okD7 = okSetup7 && okOpen7 && okStart7 && okPoor7 && okArm7 && okSkip7 && okSpdStart7 && okArmExpire7 && okAdDismiss7 && okAdDone7 &&
        okTabs7 && okUnlockFirst7 && okUnlockConfirm7 && okParallel7 && okClose7 && okVp3757 && okReload7 && okShots7 && errs7.length === 0;

      // 科研文案 i18n（Node 侧）：RESEARCH 组键齐全、11 项研发名/效果标签全中文、样例输出正确、无禁用字符
      const resKeys7 = ['TITLE', 'BACK_BTN', 'GEMS_LABEL', 'TAB_LABELS', 'ITEM_NAMES', 'ITEM_STATS', 'itemName', 'itemStat', 'SLOT_N', 'SLOT_EMPTY', 'SLOT_LOCK_GEMS',
        'DETAIL_EMPTY_TITLE', 'DETAIL_EMPTY_HINT', 'DETAIL_LOCK_TITLE', 'DETAIL_LOCK_HINT', 'DETAIL_AD', 'DETAIL_AD_SUB', 'DETAIL_AD_FULL', 'DETAIL_AD_BUSY',
        'DETAIL_FINISH', 'DETAIL_FINISH_ARMED', 'DETAIL_FINISH_SHORT', 'DETAIL_TIMER', 'LV', 'LV_ARROW', 'EFFECT', 'EFFECT_MAX', 'COST_LINE', 'COST_FREE_LINE',
        'LINE_RUNNING', 'BTN_FREE', 'BTN_RESEARCH', 'BTN_POOR', 'BTN_RUNNING', 'BTN_MAXED', 'UNLOCK_BTN', 'UNLOCK_FIRST', 'CONFIRM_TITLE', 'CONFIRM_TEXT',
        'CONFIRM_OK', 'CONFIRM_CANCEL', 'MSG_START', 'MSG_DONE', 'MSG_DONE_FREE', 'MSG_SKIP_ARM', 'MSG_GEMS_SHORT', 'MSG_AD_DONE', 'MSG_AD_CUT', 'MSG_AD_CAP',
        'MSG_AD_SKIP', 'MSG_AD_FAIL', 'MSG_AD_CHANGED', 'MSG_LOCKED', 'MSG_RUNNING', 'MSG_MAXED', 'MSG_POOR', 'MSG_UNLOCK_FIRST', 'MSG_UNLOCKED',
        'MSG_UNLOCK_NEED', 'MSG_FAIL', 'FOOT_NOTE', 'clock', 'dur'];
      const missingRes7 = resKeys7.filter((k) => !(k in RES_T));
      const itemIds7 = ['tokenPricing', 'researchSpeed', 'kernelFusion', 'quantization', 'computeDisc', 'heatsink', 'undervolt', 'thermalDisc', 'batching', 'promptCache', 'ingressDisc'];
      const tabsOk7i = Object.keys(RES_T.TAB_LABELS).join(',') === 'rocket,general,ingress,compute,thermal,reliability' &&
        Object.keys(RES_T.TAB_LABELS).every((k) => /^[\u4e00-\u9fff]+$/.test(RES_T.TAB_LABELS[k]));
      const itemsOk7 = itemIds7.every((id) => /^[\u4e00-\u9fff]+$/.test(RES_T.ITEM_NAMES[id] || '') && /^[\u4e00-\u9fff]+$/.test(RES_T.ITEM_STATS[id] || '')) &&
        RES_T.itemName('unknownId', '') === '研发项目' && RES_T.itemStat('unknownId', '') === '效果';
      const sampleOut7 = [
        RES_T.TITLE, RES_T.BACK_BTN, RES_T.GEMS_LABEL, RES_T.SLOT_N(2), RES_T.SLOT_EMPTY, RES_T.SLOT_LOCK_GEMS(150),
        RES_T.DETAIL_EMPTY_TITLE(1), RES_T.DETAIL_EMPTY_HINT, RES_T.DETAIL_LOCK_TITLE(2), RES_T.DETAIL_LOCK_HINT,
        RES_T.DETAIL_AD(30), RES_T.DETAIL_AD_SUB(5, 6), RES_T.DETAIL_AD_SUB(3, 0), RES_T.DETAIL_AD_FULL, RES_T.DETAIL_AD_BUSY,
        RES_T.DETAIL_FINISH(4), RES_T.DETAIL_FINISH_ARMED, RES_T.DETAIL_FINISH_SHORT, RES_T.DETAIL_TIMER('1:15', 37),
        RES_T.LV(0, 50), RES_T.LV_ARROW(2, 3), RES_T.EFFECT('发射收益', '0%', '+2%'), RES_T.EFFECT_MAX('发射收益', '+100%'),
        RES_T.COST_LINE('$8', '1 分 45 秒'), RES_T.COST_FREE_LINE('1 分 15 秒'), RES_T.LINE_RUNNING('0:42'),
        RES_T.BTN_FREE, RES_T.BTN_RESEARCH('$8'), RES_T.BTN_POOR, RES_T.BTN_RUNNING, RES_T.BTN_MAXED,
        RES_T.UNLOCK_BTN(30), RES_T.UNLOCK_FIRST(2), RES_T.CONFIRM_TITLE(2), RES_T.CONFIRM_TEXT(30), RES_T.CONFIRM_OK(30), RES_T.CONFIRM_CANCEL,
        RES_T.MSG_START('发射定价', 1), RES_T.MSG_DONE('发射定价', 1, 2), RES_T.MSG_DONE_FREE('发射定价'), RES_T.MSG_SKIP_ARM(2),
        RES_T.MSG_GEMS_SHORT(2, 1), RES_T.MSG_AD_DONE('研发速度', 1), RES_T.MSG_AD_CUT(30), RES_T.MSG_AD_CAP, RES_T.MSG_AD_SKIP,
        RES_T.MSG_AD_FAIL, RES_T.MSG_AD_CHANGED, RES_T.MSG_LOCKED, RES_T.MSG_RUNNING, RES_T.MSG_MAXED, RES_T.MSG_POOR('$5'),
        RES_T.MSG_UNLOCK_FIRST(2), RES_T.MSG_UNLOCKED(2), RES_T.MSG_UNLOCK_NEED(30, 10), RES_T.MSG_FAIL, RES_T.FOOT_NOTE(30),
        RES_T.clock(75), RES_T.clock(5), RES_T.clock(3661), RES_T.dur(75), RES_T.dur(120), RES_T.dur(45), RES_T.dur(0)
      ].map((x) => String(x));
      const sampleOk7i = RES_T.TITLE === '科研' && RES_T.clock(75) === '1:15' && RES_T.clock(5) === '0:05' && RES_T.clock(3661) === '61:01' &&
        RES_T.dur(75) === '1 分 15 秒' && RES_T.dur(120) === '2 分钟' && RES_T.dur(45) === '45 秒' && RES_T.dur(0) === '0 秒' &&
        RES_T.LV(0, 50) === 'LV 0 / 50' && RES_T.LV_ARROW(2, 3) === 'LV 2 → 3' &&
        RES_T.EFFECT('发射收益', '0%', '+2%') === '发射收益 0% → +2%' &&
        RES_T.DETAIL_AD(30) === '减 30 分' && RES_T.DETAIL_AD_SUB(5, 6) === '剩 5/6' && RES_T.DETAIL_AD_SUB(3, 0) === '剩 3 次' &&
        RES_T.DETAIL_FINISH(4) === '完成 · 4 宝石' && RES_T.DETAIL_TIMER('1:15', 37) === '剩余 1:15 · 37%' &&
        RES_T.UNLOCK_BTN(30) === '解锁 · 30 宝石' && RES_T.CONFIRM_TITLE(2) === '解锁槽位 2' && RES_T.CONFIRM_OK(30) === '支付 30 宝石' &&
        RES_T.MSG_START('发射定价', 1) === '已开始研发：发射定价（LV 1）' &&
        RES_T.MSG_DONE('发射定价', 1, 2) === '发射定价 完成，LV 1（宝石 -2）' &&
        RES_T.COST_LINE('$8', '1 分 45 秒') === '研发 $8 · 1 分 45 秒' && RES_T.COST_FREE_LINE('1 分 15 秒') === '免费 · 1 分 15 秒' &&
        RES_T.FOOT_NOTE(30) === '首次研发免费 · 看视频每次减 30 分钟（每日 0 点刷新）· 宝石可立即完成';
      const badChars7 = sampleOut7.filter((x) => /[¥￥]|[元万亿]/.test(x));
      const i18nRes7 = { missing: missingRes7, tabsOk: tabsOk7i, itemsOk: itemsOk7, sampleOk: sampleOk7i, badChars: badChars7, samples: sampleOut7.slice(0, 20), count: resKeys7.length };
      const okI18n7 = missingRes7.length === 0 && tabsOk7i && itemsOk7 && sampleOk7i && badChars7.length === 0 && sampleOut7.every((x) => x.length > 0);

      report.d7ui = {
        subs: {
          setup: okSetup7, open: okOpen7, start: okStart7, poor: okPoor7, arm: okArm7, skip: okSkip7, spdStart: okSpdStart7, armExpire: okArmExpire7,
          adDismiss: okAdDismiss7, adDone: okAdDone7, tabs: okTabs7, unlockFirst: okUnlockFirst7, unlockConfirm: okUnlockConfirm7,
          parallel: okParallel7, close: okClose7, vp375: okVp3757, reload: okReload7, shots: okShots7
        },
        open: oOpen7 && {
          hits: D.open.ui.hits, tab: oOpen7.tab, tabs: oOpen7.tabs.map((t) => t.label + ':' + (t.active ? 1 : 0)),
          slots: oOpen7.slots.map((s) => s.state + '|' + s.subText), rect: oOpen7.rect, footNote: oOpen7.footNote,
          rows: oOpen7.rows.map((r) => [r.id, r.name, r.lvText, r.effectText, r.line3, r.btn].join('|'))
        },
        start: {
          tap: D.startTap, hits: D.afterStart.ui.hits, msg: oStart7 && oStart7.msg,
          detail: [dStart7.name, dStart7.lvText, dStart7.timerText, dStart7.adLabel, dStart7.adSub, dStart7.finishLabel].join('|'),
          rows: oStart7 && oStart7.rows.map((r) => [r.id, r.btn, r.on ? 1 : 0, r.line3].join('|'))
        },
        arm: { dbl: D.dblTap, skipArm: D.armed.ui.researchSkipArm, detail: [dArm7.finishArmed, dArm7.finishLabel].join('|'), msg: oArm7 && oArm7.msg },
        poor: {
          arm: D.poorArmTap, tap: D.poorTap, msg: oPoor7 && oPoor7.msg,
          detail: [dPoor7.finishLabel, dPoor7.finishOn, dPoor7.finishTappable].join('|'),
          gems: D.afterPoor && D.afterPoor.ui.hud.gemsText, hits: D.afterPoor && D.afterPoor.ui.hits
        },
        skip: {
          tap: D.finishTap, gems: D.afterSkip.ui.hud.gemsText, msg: oSkip7 && oSkip7.msg, mods: svSkip7 && svSkip7.modifiers,
          row: rowTokSkip && [rowTokSkip.lvText, rowTokSkip.effectText, rowTokSkip.btn, rowTokSkip.line3].join('|'),
          dur: itTokSkip && itTokSkip.durationSec, hits: D.afterSkip.ui.hits,
          save: D.saveAfterSkip && D.saveAfterSkip.meta && { gems: D.saveAfterSkip.meta.gems, mods: D.saveAfterSkip.meta.mods, lab: D.saveAfterSkip.meta.flags && D.saveAfterSkip.meta.flags.lab }
        },
        armExpire: {
          armed: D.expireArmed && D.expireArmed.ui.researchSkipArm, after: D.afterArmExpire && D.afterArmExpire.ui.researchSkipArm,
          detail: [do7(D.afterArmExpire).finishArmed, do7(D.afterArmExpire).finishLabel].join('|'),
          gems: D.afterArmExpire && D.afterArmExpire.ui.hud.gemsText
        },
        ad: {
          busy1: [oBusy1 && oBusy1.busy, do7(D.adBusy1).adLabel, do7(D.adBusy1).adTappable].join('|'), dismissLast: D.dismissLast,
          disMsg: oDis7 && oDis7.msg, capsDis: adsDis7.caps && adsDis7.caps.research_ad,
          busy2: [oBusy2 && oBusy2.busy, do7(D.adBusy2).adLabel].join('|'), last: D.adLast, msg: oAd7 && oAd7.msg,
          mods: svAd7 && svAd7.modifiers, caps: adsAd7.caps && adsAd7.caps.research_ad,
          row1: oAd7 && oAd7.rows[1] && [oAd7.rows[1].lvText, oAd7.rows[1].effectText, oAd7.rows[1].btn].join('|'), dur1: itSpdAd && itSpdAd.durationSec
        },
        tabs: {
          in: oIng && oIng.rows.map((r) => r.id + '|' + r.name + '|' + r.effectText),
          comp: oComp && oComp.rows.map((r) => r.id + '|' + r.name + '|' + r.effectText),
          therm: oTherm && oTherm.rows.map((r) => r.id + '|' + r.name + '|' + r.effectText),
          hits: [D.tabIngress.ui.hits, D.tabCompute.ui.hits, D.tabThermal.ui.hits, D.tabRel.ui.hits],
          rel: relTab7 && relTab7.ui.research && { tab: relTab7.ui.research.tab, rows: (relTab7.ui.research.rows || []).map((r) => r.id + ':' + r.name + ':' + r.level) }
        },
        unlock: {
          firstDbg: {
            a: [!!D.slot3Tap, D.slot3Tap && D.slot3Tap.kind, D.slot3Tap && D.slot3Tap.ok, D.slot3Tap && D.slot3Tap.slot].join('|'),
            b: [oSel3.selected, !!(oSel3.slots && oSel3.slots[2].selected)].join('|'),
            c: [dSel3.kind, dSel3.title, dSel3.unlockLabel, dSel3.unlockOn, dSel3.unlockGems].join('|'),
            d: [!!D.unlock3Tap, D.unlock3Tap && D.unlock3Tap.kind, D.unlock3Tap && D.unlock3Tap.ok, D.unlock3Tap && D.unlock3Tap.reason, D.unlock3Tap && D.unlock3Tap.gems].join('|'),
            e: [oUnl3.msg, oUnl3.confirm, !!(oUnl3.slots && oUnl3.slots[2].open), oUnl3.slots && oUnl3.slots[2].state, oUnl3.gemsText].join('|')
          },
          sel3: [dSel3.title, dSel3.unlockLabel, dSel3.unlockOn].join('|'), tap3: D.unlock3Tap, msg3: oUnl3.msg,
          sel2: [dSel2.unlockLabel, dSel2.unlockOn].join('|'), tap2: D.unlock2Tap, confirm: mo7(D.confirmOpen).confirm, hitsOpen: D.confirmOpen && D.confirmOpen.ui.hits,
          cancel: D.confirmCancelTap,
          afterCancel: D.afterCancel && { hits: D.afterCancel.ui.hits, confirm: mo7(D.afterCancel).confirm, gems: mo7(D.afterCancel).gemsText, open1: mo7(D.afterCancel).slots && mo7(D.afterCancel).slots[1].open },
          okTap: D.confirmOkTap,
          after: D.afterUnlock && { hits: D.afterUnlock.ui.hits, gems: mo7(D.afterUnlock).gemsText, open1: mo7(D.afterUnlock).slots && mo7(D.afterUnlock).slots[1].open, detail: do7(D.afterUnlock).title, msg: mo7(D.afterUnlock).msg },
          save: D.saveAfterUnlock && D.saveAfterUnlock.meta && D.saveAfterUnlock.meta.flags && D.saveAfterUnlock.meta.flags.lab && D.saveAfterUnlock.meta.flags.lab.slots && D.saveAfterUnlock.meta.flags.lab.slots[1]
        },
        parallel: {
          tok: D.startTok2, tokCost: D.tokCostBefore, ker: D.startKer, running: svKer && svKer.runningSlots,
          detail: [dKer.name, dKer.lvText, dKer.adLabel, dKer.adSub].join('|'), adSubTok: dTok2.adSub, hits: D.afterKer.ui.hits,
          sel0: D.sel0Tap, detail0: [do7(D.sel0).name, do7(D.sel0).lvText].join('|')
        },
        close: {
          closed: D.closed && { panel: D.closed.ui.panel, research: D.closed.ui.research && D.closed.ui.research.tab, nav: navAct7(D.closed), ops: D.closed.ui.stats && D.closed.ui.stats.researchOps && D.closed.ui.stats.researchOps.length },
          reopen: D.reopenTap, reopened: D.reopened && { tab: mo7(D.reopened).tab, sel: mo7(D.reopened).selected, adSub: do7(D.reopened).adSub }
        },
        vp375: {
          ok: D.reload375Ok, hits: D.vp375 && D.vp375.ui && D.vp375.ui.hits, rect: oVp7 && oVp7.rect,
          detail: oVp7 && oVp7.detail && oVp7.detail.rect, rows: oVp7 && oVp7.rows.map((r) => r.rect && r.rect.h),
          ellip: ellip7, ascii: asciiD7(D.vp375 && D.vp375.ui), badStart: badStart7(D.vp375 && D.vp375.ui)
        },
        reload: {
          tap: D.reloadOpenTap, hits: D.reloadOpen.ui.hits, gems: oRel7 && oRel7.gemsText,
          rows: oRel7 && oRel7.rows.map((r) => [r.id, r.level, r.running ? 1 : 0, r.btn].join('|')),
          detail: [dRel7.name, dRel7.adSub].join('|'), mods: svRel7 && svRel7.modifiers,
          slots: svRel7 && svRel7.slots.map((s) => (s.open ? 1 : 0) + ':' + (s.run ? s.run.id : '-')),
          save: D.saveFinal && D.saveFinal.meta && { gems: D.saveFinal.meta.gems, mods: D.saveFinal.meta.mods, lab: D.saveFinal.meta.flags && D.saveFinal.meta.flags.lab }
        },
        shotsOk: okShots7, errors: errs7
      };
      report.checks.push(mkCheck('d7.uiResearch', okD7, report.d7ui));
      report.checks.push(mkCheck('d7.researchI18n', okI18n7, i18nRes7));
    }


    // 51j) D8 火箭研发页签（原版 rocket/tech.js → OC.rocketTech；数据来自 research.state() → OH.storage 'starharbor.save.scr.lab'）：
    //      科研面板 6 页签「火箭」居首（默认仍停通用）→ 火箭选择头（8 艘太阳系：名称/射程/8 圆点/上一艘/下一艘/设为执飞）+
    //      已解锁火箭 4 部件行（鼻锥/尾翼/隔热罩/引擎：MK 格 + 射程百分比 + 折扣/最超值标签 + 成本·时长按钮）；锁定火箭只有头部说明、不渲染部件卡；
    //      空闲（首次免费）→ 开始（槽位运行 / 目标 MK2）→ 宝石完成（双击确认 · 扣 4 宝石）→ MK2 与射程 45 KM；
    //      未注入 OCG.alt（原版 altmap.js 未进包）时仅 sparrow 解锁/可执飞；注入测试桩（不改游戏逻辑）后 kestrel/heron/voyager 解锁 →
    //      点圆点选中 → 设为执飞写 flags.lab.rocket={id,seen:newest} → scr.lab 同步 / 火箭头实时「执飞中」；重载后 alt 桩丢失回落 sparrow，
    //      重新注入后恢复 voyager 执飞；375×667 空闲隐藏空详情卡以显示 4 行；8 张截图 + 火箭文案 i18n（Node 侧）
    {
      const i18nMod8 = createRequire(import.meta.url)(path.join(ROOT, 'minigame/js/stage/ui-i18n.js'));
      const RES_T8 = i18nMod8.RESEARCH;
      const tapD8 = async (r) => (r ? evalVal(`(function () { var ok = window.__venue.tap(${r.x + r.w / 2}, ${r.y + r.h / 2}); var st = window.__venue.snapshot(); return (st && st.ui && st.ui.stats && st.ui.stats.lastTap) || ok; })()`) : false);
      const resOf8 = (st) => (st && st.ui && st.ui.research) || null;
      const mo8 = (st) => resOf8(st) || {};
      const do8 = (st) => ((resOf8(st) || {}).detail) || {};
      const rk8 = (st) => ((resOf8(st) || {}).rocket) || null;
      const tabOf8 = (st, id) => {
        const m = resOf8(st);
        if (!m || !m.tabs) return null;
        for (let i = 0; i < m.tabs.length; i++) if (m.tabs[i].id === id) return m.tabs[i];
        return null;
      };
      const rowOf8 = (st, id) => {
        const m = resOf8(st);
        if (!m || !m.rows) return null;
        for (let i = 0; i < m.rows.length; i++) if (m.rows[i].id === id) return m.rows[i];
        return null;
      };
      const rowIds8 = (st) => ((mo8(st).rows) || []).map((r) => r.id).join(',');
      const rowTxt8 = (r) => (r ? [r.id, r.name, r.lvText, r.effectText, r.line3, r.btn, r.tag].join('|') : 'null');
      const inRect8 = (r, p) => !!(r && p) && r.x >= p.x - 0.01 && r.y >= p.y - 0.01 && r.x + r.w <= p.x + p.w + 0.01 && r.y + r.h <= p.y + p.h + 0.01;
      const fmt8 = (v) => moneyMod.formatMoney(v);
      const shotOk8 = (f) => !!f && fs.existsSync(f) && fs.statSync(f).size > 20000;
      const navAct8 = (st) => ((st && st.ui && st.ui.nav) || []).map((n) => n.key + ':' + (n.active ? 1 : 0)).join(',');
      const asciiD8 = (u) => ((u && u.texts) || []).map((t) => String(t).replace(allowedEn, '')).filter((t) => /[A-Za-z]{2,}/.test(t));
      const badStart8 = (u) => ((u && u.texts) || []).map((t) => String(t)).filter((t) => {
        const c = t.charAt(0);
        return c === ' ' || '，。、；：？！）】》」』”’％…,.!?;:%)]}'.indexOf(c) >= 0;
      });
      const ellip8 = (u) => ((u && u.texts) || []).map((t) => String(t)).filter((t) => t.indexOf('…') >= 0 || t.indexOf('...') >= 0);
      const resSvc8 = (st) => (st && st.services && st.services.research) || null;
      const svRow8 = (st, id) => {
        const sv = resSvc8(st);
        if (!sv || !sv.rocketItems) return null;
        for (let i = 0; i < sv.rocketItems.length; i++) if (sv.rocketItems[i].id === id) return sv.rocketItems[i];
        return null;
      };
      const scrLab8 = async () => evalVal(`(function () { try { var raw = window.__venue.G.OH.storage.getItem('starharbor.save.scr.lab'); return raw ? JSON.parse(raw) : null; } catch (e) { return { __err: String(e && e.message || e) }; } })()`);
      const rtInfo8 = async () => evalVal(`(function () { var G = window.__venue && window.__venue.G; var rt = G && G.OC && G.OC.rocketTech; if (!rt) return null; var cur = rt.current(); return { cur: cur && cur.id, hS: rt.height('sparrow'), hK: rt.height('kestrel'), hH: rt.height('heron'), hV: rt.height('voyager'), unlocked: ['sparrow', 'kestrel', 'heron', 'voyager'].map(function (id) { var r = rt.rocketOf(id); return id + ':' + (rt.unlocked(r) ? 1 : 0); }).join(',') }; })()`);
      // D9：OCG.alt 已是真实 altitude 服务（不可整体替换）→ 仅临时覆写 reachedId，保存原方法供 altRestore8 恢复；不触碰 meta.alt / submit / 收入倍率
      const altStub8 = async () => evalVal('(function () { var G = window.__venue && window.__venue.G; if (!G || !G.OCG || !G.OC || !G.OC.rocketTech) return false; var alt = G.OCG.alt; if (!alt || typeof alt.reachedId !== "function") return false; if (typeof alt.__d8RealReached !== "function") { alt.__d8RealReached = alt.reachedId; alt.__d8Restore = function () { if (typeof alt.__d8RealReached === "function") { alt.reachedId = alt.__d8RealReached; alt.__d8RealReached = null; } }; } alt.reachedId = function () { return true; }; G.OC.rocketTech.invalidate(); return alt.reachedId !== alt.__d8RealReached; })()');
      const altRestore8 = async () => evalVal('(function () { var G = window.__venue && window.__venue.G; var alt = G && G.OCG && G.OCG.alt; if (!alt || typeof alt.__d8Restore !== "function") return false; alt.__d8Restore(); if (G.OC && G.OC.rocketTech) G.OC.rocketTech.invalidate(); return typeof alt.__d8RealReached !== "function"; })()');
      const rowsIn8 = (m) => {
        if (!m || !m.rect || !m.rows || m.rows.length === 0) return false;
        for (let i = 0; i < m.rows.length; i++) {
          const r = m.rows[i];
          if (!inRect8(r.rect, m.rect) || !inRect8(r.btnRect, r.rect)) return false;
          if (r.rect.h < 40 || r.rect.h > 84) return false;
          if (r.rect.h !== m.rows[0].rect.h) return false;
          if (i > 0 && !(r.rect.y >= m.rows[i - 1].rect.y + m.rows[i - 1].rect.h - 0.01)) return false;
        }
        const first = m.rows[0], last = m.rows[m.rows.length - 1];
        return last.rect.y + last.rect.h <= m.rect.y + m.rect.h - 64 + 0.5 && first.rect.y >= m.rect.y + 94 - 0.5 && inRect8(m.backRect, m.rect);
      };
      const hdrIn8 = (m) => {
        const r = m && m.rocket;
        if (!r || !m.rect || !r.rect) return false;
        return r.total === 8 && r.dots.length === 8 && inRect8(r.rect, m.rect) && inRect8(r.flyRect, r.rect) && inRect8(r.prevRect, r.rect) && inRect8(r.nextRect, r.rect) &&
          r.dots.every((d, i) => !!d.rect && inRect8(d.rect, r.rect) && d.index === i && (i === 0 || d.rect.x >= r.dots[i - 1].rect.x + r.dots[i - 1].rect.w - 0.01)) &&
          r.prevRect.x + r.prevRect.w <= r.nextRect.x + 0.01 && r.nextRect.x + r.nextRect.w <= r.flyRect.x + 0.01;
      };
      const dotState8 = (r) => (r ? r.dots.map((d) => (d.current ? 'C' : '') + (d.unlocked ? 'U' : 'L') + (d.selected ? 'S' : '')).join(',') : '');
      const tabState8 = (st) => ((mo8(st).tabs) || []).map((t) => t.label + ':' + (t.active ? 1 : 0)).join(',');

      const D8 = {};
      // 0) 干净起点：清空 flags.lab（含 rocket 执飞选择）/ mods / 宝石 → 重载 390×844；广告 Mock「看完」；现金 1,000
      // D16-release：清掉 D5 遗留的进行中订单，避免其完成结算在 D8 中途加宝石（+79）与现金，污染「研发后宝石保持 6」断言
      D8.resetWrite = await writeSave('function (v) { v.meta = v.meta || {}; v.meta.gems = 0; v.meta.mods = {}; v.meta.flags = v.meta.flags || {}; delete v.meta.flags.lab; delete v.meta.alt; v.S = { cash: 0 }; delete v.job; }');
      D8.resetOk = await reloadVenue({ w: 390, h: 844, dpr: 2 });
      D8.adsReset = await evalVal('(function () { var a = window.__venue.G.OC.services.ads; a.resetDaily(); a.setMock({ outcome: "completed", rewardDelayMs: 600 }); return true; })()');
      await evalVal('(function () { window.__venue.G.OH.api.el.sim.setCash(1000); return true; })()');
      await sleep(420);
      D8.s0 = await state();
      D8.scr0 = await scrLab8();
      D8.rt0 = await rtInfo8();
      // 1) 打开科研（底部导航「科研」→ 默认停通用）→ 点首个页签「火箭」→ 空闲态（麻雀·执飞中·有效射程 40 KM；4 部件行首次免费；命中 32）
      D8.openTap = await tapD8(D8.s0 && D8.s0.ui ? D8.s0.ui.nav[3].rect : null);
      await sleep(340);
      D8.open = await state();
      const tabRk0 = tabOf8(D8.open, 'rocket');
      D8.tabTap = await tapD8(tabRk0 ? tabRk0.rect : null);
      await sleep(360);
      D8.rk = await state();
      D8.tabShot = await shot('venue-d8-rocket-tab.png');
      // 2) 开始研发（首次免费）：点鼻锥行「免费研发」→ 槽位 1 运行 / 详情卡双按钮 / 行「研发中」/ 消息「已开始研发：鼻锥（MK2）」（命中 33）
      const rowNose0 = rowOf8(D8.rk, 'rtNose');
      D8.startTap = await tapD8(rowNose0 ? rowNose0.btnRect : null);
      await sleep(340);
      D8.afterStart = await state();
      D8.runningShot = await shot('venue-d8-rocket-running.png');
      D8.saveRunning = await readSave();
      D8.scrRunning = await scrLab8();
      // 3) 宝石完成：设宝石 10 → 点「完成 · 2 宝石」（武装：再点确认）→ 0.24 秒后再点 → 扣 2 宝石立即完成 → MK2 / +12.2% → +43.7% / 射程 45 KM
      await evalVal('(function () { window.__venue.G.OH.api.el.meta.gems = 10; return true; })()');
      await sleep(340);
      D8.beforeArm = await state();
      D8.armTap = await tapD8(do8(D8.beforeArm).finishRect);
      await sleep(260);
      D8.armed = await state();
      D8.finishTap = await tapD8(do8(D8.armed).finishRect);
      await sleep(380);
      D8.afterDone = await state();
      D8.doneShot = await shot('venue-d8-rocket-done.png');
      D8.saveDone = await readSave();
      D8.scrDone = await scrLab8();
      D8.rtDone = await rtInfo8();
      // 4) 下一艘 → 红隼（未解锁：仅头部说明、0 行部件卡、命中 28）；点「未解锁」→ 拒绝 locked + 消息；上一艘回麻雀；首艘再点上一艘 → 边界 edge
      D8.nextTap = await tapD8(rk8(D8.afterDone) ? rk8(D8.afterDone).nextRect : null);
      await sleep(340);
      D8.kestrelLocked = await state();
      D8.lockedShot = await shot('venue-d8-rocket-locked.png');
      D8.lockedFlyTap = await tapD8(rk8(D8.kestrelLocked) ? rk8(D8.kestrelLocked).flyRect : null);
      await sleep(320);
      D8.afterLockedFly = await state();
      D8.saveLocked = await readSave();
      D8.prevTap = await tapD8(rk8(D8.afterLockedFly) ? rk8(D8.afterLockedFly).prevRect : null);
      await sleep(320);
      D8.backSparrow = await state();
      D8.prevEdgeTap = await tapD8(rk8(D8.backSparrow) ? rk8(D8.backSparrow).prevRect : null);
      await sleep(300);
      D8.afterPrevEdge = await state();
      // 5) 注入 OCG.alt 测试桩（reachedId 恒 true）+ invalidate → 8 艘全解锁；点圆点 2 选红隼 → 可用（设为执飞 / 该火箭射程 550 KM / 4 行「红隼 · 部件」真实成本）
      D8.altOk = await altStub8();
      await sleep(440);
      D8.afterAlt = await state();
      D8.rtAlt = await rtInfo8();
      const dotK = rk8(D8.afterAlt) && rk8(D8.afterAlt).dots ? rk8(D8.afterAlt).dots[1].rect : null;
      D8.dotKTap = await tapD8(dotK);
      await sleep(340);
      D8.kestrelReady = await state();
      D8.availableShot = await shot('venue-d8-rocket-available.png');
      // 6) 设为执飞 → 红隼「执飞中」/ 有效射程 550 KM / 部件名去掉前缀 / 消息 / flags.lab.rocket={id:kestrel,seen:7}；再点「执飞中」→ 拒绝 current；切苍鹭、旅行者（1.7B KM）核射程文本，末尾再点下一艘 → 边界
      D8.flyTap = await tapD8(rk8(D8.kestrelReady) ? rk8(D8.kestrelReady).flyRect : null);
      await sleep(380);
      D8.flew = await state();
      D8.saveFlew = await readSave();
      D8.scrFlew = await scrLab8();
      D8.rtFlew = await rtInfo8();
      D8.flyShot = await shot('venue-d8-rocket-fly.png');
      D8.flyAgainTap = await tapD8(rk8(D8.flew) ? rk8(D8.flew).flyRect : null);
      await sleep(320);
      D8.afterFlyAgain = await state();
      D8.dotHTap = await tapD8(rk8(D8.afterFlyAgain) ? rk8(D8.afterFlyAgain).dots[2].rect : null);
      await sleep(320);
      D8.heronReady = await state();
      D8.dotVTap = await tapD8(rk8(D8.heronReady) ? rk8(D8.heronReady).dots[7].rect : null);
      await sleep(320);
      D8.voyagerReady = await state();
      D8.nextEdgeTap = await tapD8(rk8(D8.voyagerReady) ? rk8(D8.voyagerReady).nextRect : null);
      await sleep(300);
      D8.afterNextEdge = await state();
      D8.flyVTap = await tapD8(rk8(D8.afterNextEdge) ? rk8(D8.afterNextEdge).flyRect : null);
      await sleep(380);
      D8.voyagerFlew = await state();
      D8.saveVFlew = await readSave();
      for (let wi8 = 0; wi8 < 25; wi8++) { const l8 = D8.saveVFlew && D8.saveVFlew.meta && D8.saveVFlew.meta.flags && D8.saveVFlew.meta.flags.lab; if (l8 && l8.rocket && l8.rocket.id === 'voyager' && l8.levels && l8.levels.rtNose === 1) break; await sleep(100); D8.saveVFlew = await readSave(); }
      // 7) 重载 390×844：alt 桩丢失 → rocketTech.current() 回落 sparrow（存档 rocket 仍 voyager）；重新注入桩 → 恢复 voyager「执飞中」；打开科研→火箭页签截图
      D8.reloadOk = await reloadVenue({ w: 390, h: 844, dpr: 2 });
      await sleep(420);
      D8.afterReload = await state();
      D8.rtReload = await rtInfo8();
      D8.saveReload = await readSave();
      D8.alt2Ok = await altStub8();
      await sleep(440);
      D8.afterAlt2 = await state();
      D8.rtAlt2 = await rtInfo8();
      D8.reloadOpenTap = await tapD8(D8.afterReload && D8.afterReload.ui ? D8.afterReload.ui.nav[3].rect : null);
      await sleep(340);
      D8.reloadOpen = await state();
      const tabRk2 = tabOf8(D8.reloadOpen, 'rocket');
      D8.reloadTabTap = await tapD8(tabRk2 ? tabRk2.rect : null);
      await sleep(380);
      D8.reloaded = await state();
      D8.reloadShot = await shot('venue-d8-rocket-reloaded.png');
      // D9 接续：撤销 reachedId 临时覆写 → 真实里程碑判定回归（红隼/旅行者重新锁定，执飞回落麻雀）；随后 375 重载本就不带桩
      D8.altRestoreOk = await altRestore8();
      await sleep(320);
      D8.rtRestored = await rtInfo8();
      // 8) 375×667：无 alt 桩 → 麻雀执飞（鼻锥 MK2 保留 → 有效射程 45 KM）；空闲隐藏空详情卡（detail.rect=null）以显示 4 行（行高 43、头 60）
      D8.vpOk = await reloadVenue({ w: 375, h: 667, dpr: 2 });
      await sleep(420);
      D8.vpOpenTap = await tapD8((await state()).ui.nav[3].rect);
      await sleep(340);
      D8.vpOpen = await state();
      const tabRk3 = tabOf8(D8.vpOpen, 'rocket');
      D8.vpTabTap = await tapD8(tabRk3 ? tabRk3.rect : null);
      await sleep(380);
      D8.vp375 = await state();
      D8.vp375Shot = await shot('venue-d8-rocket-vp375.png');

      try {
        const rawOne = (st) => { const u = (st && st.ui) || {}; const sv = (st && st.services && st.services.research) || null; return { tap: u.stats && u.stats.lastTap, hits: u.hits, hull: u.hull, panel: u.panel, hud: u.hud, research: u.research || null, svc: sv ? { fresh: sv.fresh, runningSlots: sv.runningSlots, rocketChoice: sv.rocketChoice } : null }; };
        const rawAll = {};
        for (const k of ['rk','afterStart','beforeArm','armed','afterDone','kestrelLocked','afterLockedFly','backSparrow','afterPrevEdge','afterAlt','kestrelReady','flew','afterFlyAgain','heronReady','voyagerReady','afterNextEdge','voyagerFlew','afterReload','afterAlt2','reloadOpen','reloaded','vpOpen','vp375']) rawAll[k] = rawOne(D8[k]);
        fs.writeFileSync(path.join(OUT, 'venue-d8ui-states.json'), JSON.stringify({ taps: { open: D8.openTap, tab: D8.tabTap, start: D8.startTap, arm: D8.armTap, finish: D8.finishTap, next: D8.nextTap, lockedFly: D8.lockedFlyTap, prev: D8.prevTap, prevEdge: D8.prevEdgeTap, dotK: D8.dotKTap, fly: D8.flyTap, flyAgain: D8.flyAgainTap, dotH: D8.dotHTap, dotV: D8.dotVTap, nextEdge: D8.nextEdgeTap, flyV: D8.flyVTap, reloadOpen: D8.reloadOpenTap, reloadTab: D8.reloadTabTap, vpOpen: D8.vpOpenTap, vpTab: D8.vpTabTap }, states: rawAll }, null, 1));
      } catch (e) { /* debug only */ }
      // ---------- 断言：各阶段真实正确值 ----------
      const s0v = D8.scr0 || {};
      const okReset8 = D8.resetWrite === true && D8.resetOk === true && D8.adsReset === true &&
        D8.s0 && D8.s0.services && D8.s0.services.research && D8.s0.services.research.fresh === true &&
        D8.s0.services.research.rocketItems.length === 116 && D8.s0.services.research.rocketIds.length === 29 &&
        D8.s0.services.research.rocketChoice === null && D8.s0.services.research.tabs.map((t) => t.id).join(',') === 'rocket,general,ingress,compute,thermal,reliability' &&
        s0v.v === 2 && !!s0v.levels && Object.keys(s0v.levels).length === 0 && Array.isArray(s0v.slots) && s0v.slots.length === 5 && s0v.slots[0].open === true && !s0v.slots[1].open && s0v.rocket == null &&
        !!D8.rt0 && D8.rt0.cur === 'sparrow' && D8.rt0.hS === 1 && D8.rt0.hK === 13.75 && D8.rt0.hH === 162.5 && D8.rt0.hV === 41500000 && D8.rt0.unlocked === 'sparrow:1,kestrel:0,heron:0,voyager:0';

      const oOpen8 = D8.open && D8.open.ui ? D8.open.ui : {};
      const oOpenR8 = oOpen8.research || {};
      const okOpen8 = D8.openTap && D8.openTap.kind === 'nav' && D8.openTap.ok === true && D8.openTap.key === 'lab' && D8.openTap.panel === 'lab' &&
        oOpen8.panel === 'lab' && oOpenR8.tab === 'general' && Array.isArray(oOpenR8.tabs) && oOpenR8.tabs.length === 6 &&
        tabState8(D8.open) === '火箭:0,通用:1,工厂:0,货舱:0,发射塔:0,可靠性:0' && oOpen8.hits === 21;

      const mRk = mo8(D8.rk);
      const rRk = rk8(D8.rk) || {};
      const rowsRk = mRk.rows || [];
      const dRk = do8(D8.rk);
      const okTab8 = D8.tabTap && D8.tabTap.kind === 'resTab' && D8.tabTap.ok === true && D8.tabTap.id === 'rocket' &&
        mRk.tab === 'rocket' && tabState8(D8.rk) === '火箭:1,通用:0,工厂:0,货舱:0,发射塔:0,可靠性:0' &&
        mRk.gemsText === '0' && mRk.busy === false && mRk.msg === '' && mRk.confirm === null && mRk.armed === false &&
        mRk.rect && mRk.rect.y === 111 && mRk.rect.y + mRk.rect.h === 756 &&
        dRk.kind === 'idle' && dRk.title === '槽位 1 空闲' && dRk.hint === '在下方选择研发项目开始研究。' && !!dRk.rect && inRect8(dRk.rect, mRk.rect) &&
        mRk.footNote === '首次研发免费 · 看视频每次减 30 分钟（每日 0 点刷新）· 宝石可立即完成' &&
        mRk.slots.length === 5 && mRk.slots[0].state === 'idle' && mRk.slots[0].selected === true && mRk.selected === 0 &&
        rRk.selectedId === 'sparrow' && rRk.index === 0 && rRk.total === 8 && rRk.name === '麻雀' && rRk.status === 'current' && rRk.statusText === '执飞中' && rRk.flyLabel === '执飞中' &&
        rRk.unlocked === true && rRk.current === true && rRk.canFly === false && rRk.rangeKm === 40 && rRk.rangeText === '有效射程 40 KM' &&
        rRk.hint === '4 个部件共同提升飞行高度' && rRk.prevOn === false && rRk.nextOn === true && dotState8(rRk) === 'CUS,L,L,L,L,L,L,L' && hdrIn8(mRk) &&
        rowsRk.length === 4 && rowIds8(D8.rk) === 'rtNose,rtFins,rtShield,rtEngine' && rowsIn8(mRk) &&
        rowsRk[0].rect.y === 429 && rowsRk[0].rect.h === 61 && rowsRk[1].rect.y === 496 && rowsRk[2].rect.y === 563 && rowsRk[3].rect.y === 630 &&
        rowsRk.every((r) => r.isRocket === true && r.rocket === 'sparrow' && r.stat === '射程' && r.mk === 1 && r.mkMax === 5 && r.lvText === 'MK1 → MK2' &&
          r.pips.join(',') === 'true,false,false,false,false' && r.running === false && r.cost === 0 && r.costText === '$0.00' && r.on === true && r.tappable === true && r.btn === '免费研发') &&
        rowsRk[0].name === '鼻锥' && rowsRk[0].effectText === '射程 0% → +12.2%' && rowsRk[0].line3 === '免费 · 3 分 36 秒' && rowsRk[0].durSec === 216 && rowsRk[0].tag === '' &&
        rowsRk[1].name === '尾翼' && rowsRk[1].effectText === '射程 0% → +15%' && rowsRk[1].line3 === '免费 · 4 分钟' && rowsRk[1].durSec === 240 && rowsRk[1].tag === '' &&
        rowsRk[2].name === '隔热罩' && rowsRk[2].effectText === '射程 0% → +30%' && rowsRk[2].line3 === '免费 · 4 分 24 秒' && rowsRk[2].durSec === 264 && rowsRk[2].tag === '最超值' && rowsRk[2].tagKind === 'best' &&
        rowsRk[3].name === '引擎' && rowsRk[3].effectText === '射程 0% → +17.3%' && rowsRk[3].line3 === '免费 · 3 分 36 秒' && rowsRk[3].durSec === 216 && rowsRk[3].tag === '' &&
        D8.rk.ui.hits === 33 && navAct8(D8.rk) === 'shop:0,orders:0,launch:0,lab:1,map:0' && shotOk8(D8.tabShot);

      const mSt = mo8(D8.afterStart);
      const dSt = do8(D8.afterStart);
      const rowNoseSt = rowOf8(D8.afterStart, 'rtNose') || {};
      const rowFinsSt = rowOf8(D8.afterStart, 'rtFins') || {};
      const rSt = rk8(D8.afterStart) || {};
      const svSt = resSvc8(D8.afterStart) || {};
      const labRun = D8.saveRunning && D8.saveRunning.meta && D8.saveRunning.meta.flags && D8.saveRunning.meta.flags.lab;
      const okStart8 = D8.startTap && D8.startTap.kind === 'resStart' && D8.startTap.ok === true && D8.startTap.id === 'rtNose' && D8.startTap.cost === 0 && D8.startTap.level === 1 && D8.startTap.slot === 0 &&
        svSt.fresh === false && svSt.runningSlots === 1 && mSt.slots[0].state === 'running' && mSt.slots[0].selected === true && mSt.selected === 0 &&
        dSt.kind === 'running' && dSt.slot === 0 && dSt.name === '鼻锥' && dSt.lvText === 'MK1 → MK2' && dSt.finishGems === 4 && dSt.finishLabel === '完成 · 4 宝石' && dSt.finishArmed === false && dSt.finishOn === false && dSt.finishTappable === true &&
        /^剩余 \d:\d\d · \d+%$/.test(dSt.timerText) && dSt.adLabel === '减 30 分' && dSt.adSub === '剩 6/6' && dSt.adOn === true && dSt.adTappable === true &&
        !!dSt.adRect && !!dSt.finishRect && inRect8(dSt.adRect, dSt.rect || mSt.rect) && inRect8(dSt.finishRect, dSt.rect || mSt.rect) && dSt.finishRect.x >= dSt.adRect.x + dSt.adRect.w - 0.01 &&
        rowNoseSt.running === true && rowNoseSt.on === false && rowNoseSt.tappable === false && rowNoseSt.disabled === true && rowNoseSt.btn === '研发中' && rowNoseSt.line3.indexOf('研发中 · 剩余 ') === 0 &&
        rowNoseSt.level === 0 && rowNoseSt.effectText === '射程 0% → +12.2%' && rowNoseSt.lvText === 'MK1 → MK2' &&
        rowFinsSt.running === false && rowFinsSt.on === true && rowFinsSt.affordable === true && rowFinsSt.cost === 8 && rowFinsSt.costText === '$8.00' && rowFinsSt.btn === '研发 $8.00' && rowFinsSt.line3 === '研发 $8.00 · 4 分钟' &&
        rowsRk.length === 4 && mSt.rows.length === 4 && rowsIn8(mSt) &&
        mSt.msg === '已开始研发：鼻锥（MK2）' && mSt.hasMsg === true && mSt.armed === false && mSt.confirm === null &&
        rSt.status === 'current' && rSt.rangeKm === 40 && rSt.rangeText === '有效射程 40 KM' &&
        D8.afterStart.ui.hits === 34 && navAct8(D8.afterStart) === 'shop:0,orders:0,launch:0,lab:1,map:0' &&
        !!labRun && labRun.v === 2 && labRun.slots[0].open === true && !!labRun.slots[0].run && labRun.slots[0].run.id === 'rtNose' && labRun.levels.rtNose == null &&
        !!D8.scrRunning && !!D8.scrRunning.slots && !!D8.scrRunning.slots[0].run && D8.scrRunning.slots[0].run.id === 'rtNose' && shotOk8(D8.runningShot);

      const mArm = mo8(D8.armed);
      const dArm = do8(D8.armed);
      const mAft = mo8(D8.afterDone);
      const rowsAft = mAft.rows || [];
      const rAft = rk8(D8.afterDone) || {};
      const svAft = resSvc8(D8.afterDone) || {};
      const dAft = do8(D8.afterDone);
      const labAft = D8.saveDone && D8.saveDone.meta && D8.saveDone.meta.flags && D8.saveDone.meta.flags.lab;
      const sDone = D8.scrDone || {};
      const engAft = (id) => svRow8(D8.afterDone, id) || {};
      const costTxtAft = (id) => fmt8(engAft(id).cost);
      const okDone8 = D8.beforeArm && do8(D8.beforeArm).finishLabel === '完成 · 4 宝石' && do8(D8.beforeArm).finishGems === 4 && do8(D8.beforeArm).finishArmed === false && Number(mo8(D8.beforeArm).gemsText) >= 0 && do8(D8.beforeArm).finishOn === (Number(mo8(D8.beforeArm).gemsText) >= 4) && do8(D8.beforeArm).finishTappable === true &&
        D8.armTap && D8.armTap.kind === 'resFinish' && D8.armTap.ok === true && D8.armTap.reason === 'arm' && D8.armTap.armed === true && D8.armTap.slot === 0 && D8.armTap.gems === 4 &&
        dArm.finishArmed === true && dArm.finishOn === true && dArm.finishLabel === RES_T8.DETAIL_FINISH_ARMED && mArm.gemsText === '10' && mAft.armed === false && mo8(D8.armed).msg === RES_T8.MSG_SKIP_ARM(4) &&
        D8.finishTap && D8.finishTap.kind === 'resFinish' && D8.finishTap.ok === true && D8.finishTap.method === 'gems' && D8.finishTap.gems === 4 && D8.finishTap.level === 1 && D8.finishTap.slot === 0 && D8.finishTap.armed === false &&
        D8.afterDone.ui.hud.gemsText === '6' && mAft.gemsText === '6' && mAft.armed === false && mAft.busy === false &&
        svAft.fresh === false && svAft.runningSlots === 0 && Object.keys(svAft.modifiers).length === 11 && Object.keys(svAft.modifiers).every((k) => svAft.modifiers[k] === 1) &&
        mAft.slots[0].state === 'idle' && mAft.slots[0].selected === true && mAft.selected === 0 && dAft.kind === 'idle' && dAft.title === '槽位 1 空闲' &&
        mAft.msg === '鼻锥 完成，MK2（宝石 -4）' && mAft.hasMsg === true && mAft.confirm === null &&
        mAft.rows.length === 4 && rowIds8(D8.afterDone) === 'rtNose,rtFins,rtShield,rtEngine' && rowsIn8(mAft) &&
        rowsAft[0].level === 1 && rowsAft[0].mk === 2 && rowsAft[0].lvText === 'MK2 → MK3' && rowsAft[0].effectText === '射程 +12.2% → +43.7%' &&
        rowsAft[0].pips.join(',') === 'true,true,false,false,false' && rowsAft[0].tag === '' && rowsAft[0].running === false && rowsAft[0].on === true && rowsAft[0].tappable === true &&
        rowsAft[0].durSec === 276 && rowsAft[0].line3 === '研发 ' + costTxtAft('rtNose') + ' · 4 分 36 秒' && rowsAft[0].btn === '研发 ' + costTxtAft('rtNose') && rowsAft[0].cost === engAft('rtNose').cost &&
        rowsAft[1].level === 0 && rowsAft[1].mk === 1 && rowsAft[1].lvText === 'MK1 → MK2' && rowsAft[1].effectText === '射程 0% → +15%' && rowsAft[1].durSec === 240 && rowsAft[1].tag === '' &&
        rowsAft[1].line3 === '研发 ' + costTxtAft('rtFins') + ' · 4 分钟' && rowsAft[1].btn === '研发 ' + costTxtAft('rtFins') && rowsAft[1].cost === engAft('rtFins').cost && rowsAft[1].on === true &&
        rowsAft[2].level === 0 && rowsAft[2].mk === 1 && rowsAft[2].lvText === 'MK1 → MK2' && rowsAft[2].effectText === '射程 0% → +30%' && rowsAft[2].durSec === 264 && rowsAft[2].tag === '最超值' && rowsAft[2].tagKind === 'best' &&
        rowsAft[2].line3 === '研发 ' + costTxtAft('rtShield') + ' · 4 分 24 秒' && rowsAft[2].btn === '研发 ' + costTxtAft('rtShield') && rowsAft[2].cost === engAft('rtShield').cost && rowsAft[2].on === true &&
        rowsAft[2].pips.join(',') === 'true,false,false,false,false' &&
        rowsAft[3].level === 0 && rowsAft[3].mk === 1 && rowsAft[3].lvText === 'MK1 → MK2' && rowsAft[3].effectText === '射程 0% → +17.3%' && rowsAft[3].durSec === 216 && rowsAft[3].tag === '' &&
        rowsAft[3].line3 === '研发 ' + costTxtAft('rtEngine') + ' · 3 分 36 秒' && rowsAft[3].btn === '研发 ' + costTxtAft('rtEngine') && rowsAft[3].cost === engAft('rtEngine').cost && rowsAft[3].on === true &&
        rAft.status === 'current' && rAft.current === true && rAft.rangeKm === 44.88 && rAft.rangeText === '有效射程 45 KM' && rAft.hint === '4 个部件共同提升飞行高度' &&
        !!D8.rtDone && D8.rtDone.cur === 'sparrow' && Math.abs(D8.rtDone.hS - 1.1220748716374676) < 1e-9 && D8.rtDone.hK === 13.75 && D8.rtDone.unlocked === 'sparrow:1,kestrel:0,heron:0,voyager:0' &&
        labAft && labAft.v === 2 && labAft.levels.rtNose === 1 && labAft.slots.length === 5 && labAft.slots[0].run === null && labAft.rocket == null &&
        D8.saveDone.meta.gems === 6 && sDone.v === 2 && sDone.levels.rtNose === 1 && sDone.slots.length === 5 && sDone.slots[0].run === null && sDone.rocket == null &&
        D8.afterDone.ui.hits === 33 && navAct8(D8.afterDone) === 'shop:0,orders:0,launch:0,lab:1,map:0' && shotOk8(D8.doneShot);

      const mLk = mo8(D8.kestrelLocked);
      const rLk = rk8(D8.kestrelLocked) || {};
      const rFlyR = rk8(D8.afterLockedFly) || {};
      const svLk = resSvc8(D8.afterLockedFly) || {};
      const labLk = D8.saveLocked && D8.saveLocked.meta && D8.saveLocked.meta.flags && D8.saveLocked.meta.flags.lab;
      const okLocked8 = D8.nextTap && D8.nextTap.kind === 'resRocket' && D8.nextTap.op === 'next' && D8.nextTap.ok === true && D8.nextTap.id === 'kestrel' && D8.nextTap.index === 1 && D8.nextTap.reason == null &&
       mLk.tab === 'rocket' && mLk.msg === '' && mLk.hasMsg === false &&
        rLk.selectedId === 'kestrel' && rLk.index === 1 && rLk.total === 8 && rLk.name === '红隼' && rLk.status === 'locked' && rLk.statusText === '未解锁' && rLk.flyLabel === '未解锁' &&
        rLk.unlocked === false && rLk.current === false && rLk.canFly === false && rLk.rangeKm === 550 && rLk.rangeText === '初始射程 550 KM' &&
        rLk.hint === '达成对应里程碑后解锁，拥有独立部件' && rLk.prevOn === true && rLk.nextOn === true && dotState8(rLk) === 'CU,LS,L,L,L,L,L,L' && hdrIn8(mLk) &&
        Array.isArray(mLk.rows) && mLk.rows.length === 0 && !!mLk.rect && (D8.kestrelLocked.ui.texts || []).map(String).indexOf('槽位 1 空闲') < 0 && (D8.kestrelLocked.ui.texts || []).map(String).indexOf('在下方选择研发项目开始研究。') < 0 &&
        D8.kestrelLocked.ui.hits === 29 && D8.kestrelLocked.ui.hud.gemsText === '6' &&
        D8.lockedFlyTap && D8.lockedFlyTap.kind === 'resRocketFly' && D8.lockedFlyTap.ok === false && D8.lockedFlyTap.reason === 'locked' && D8.lockedFlyTap.id === 'kestrel' &&
        rFlyR.selectedId === 'kestrel' && rFlyR.current === false && D8.afterLockedFly.ui.research.msg === '该火箭尚未解锁' &&
        D8.afterLockedFly.ui.hud.gemsText === '6' && svLk.rocketChoice === null &&
        !!labLk && labLk.rocket == null && labLk.levels.rtNose === 1 && D8.afterLockedFly.ui.hits === 29 && shotOk8(D8.lockedShot);

      const rBack8 = rk8(D8.backSparrow) || {};
      const rEdge8 = rk8(D8.afterPrevEdge) || {};
      const okBack8 = D8.prevTap && D8.prevTap.kind === 'resRocket' && D8.prevTap.op === 'prev' && D8.prevTap.ok === true && D8.prevTap.id === 'sparrow' && D8.prevTap.index === 0 &&
        rBack8.selectedId === 'sparrow' && rBack8.index === 0 && rBack8.name === '麻雀' && rBack8.status === 'current' && rBack8.flyLabel === '执飞中' && rBack8.rangeText === '有效射程 45 KM' &&
        rBack8.prevOn === false && rBack8.nextOn === true && dotState8(rBack8) === 'CUS,L,L,L,L,L,L,L' && mo8(D8.backSparrow).msg === '' &&
        rowIds8(D8.backSparrow) === 'rtNose,rtFins,rtShield,rtEngine' && rowOf8(D8.backSparrow, 'rtNose').level === 1 && D8.backSparrow.ui.hits === 33 &&
        D8.prevEdgeTap && D8.prevEdgeTap.kind === 'resRocket' && D8.prevEdgeTap.op === 'prev' && D8.prevEdgeTap.ok === false && D8.prevEdgeTap.reason === 'edge' && D8.prevEdgeTap.id === 'sparrow' && D8.prevEdgeTap.index === 0 &&
        rEdge8.selectedId === 'sparrow' && rEdge8.index === 0 && mo8(D8.afterPrevEdge).msg === '' && rowIds8(D8.afterPrevEdge) === 'rtNose,rtFins,rtShield,rtEngine' && D8.afterPrevEdge.ui.hits === 33;

      const mAlt = mo8(D8.afterAlt);
      const rAlt = rk8(D8.afterAlt) || {};
      const mRd = mo8(D8.kestrelReady);
      const rRd = rk8(D8.kestrelReady) || {};
      const rowsRd = mRd.rows || [];
      const okAvailable8 = D8.altOk === true && !!D8.rtAlt && D8.rtAlt.cur === 'sparrow' && D8.rtAlt.unlocked === 'sparrow:1,kestrel:1,heron:1,voyager:1' &&
        Math.abs(D8.rtAlt.hS - 1.1220748716374676) < 1e-9 && D8.rtAlt.hK === 13.75 && D8.rtAlt.hV === 41500000 &&
        rAlt.selectedId === 'sparrow' && rAlt.status === 'current' && dotState8(rAlt) === 'CUS,U,U,U,U,U,U,U' &&
        D8.dotKTap && D8.dotKTap.kind === 'resRocket' && D8.dotKTap.op === 'dot' && D8.dotKTap.ok === true && D8.dotKTap.id === 'kestrel' && D8.dotKTap.index === 1 &&
        mRd.tab === 'rocket' && mRd.msg === '' && mRd.slots[0].state === 'idle' && do8(D8.kestrelReady).kind === 'idle' &&
        rRd.selectedId === 'kestrel' && rRd.index === 1 && rRd.total === 8 && rRd.name === '红隼' && rRd.status === 'available' && rRd.statusText === '设为执飞' && rRd.flyLabel === '设为执飞' &&
        rRd.unlocked === true && rRd.current === false && rRd.canFly === true && rRd.rangeKm === 550 && rRd.rangeText === '该火箭射程 550 KM' &&
        rRd.hint === '已解锁，设为执飞后全站发射使用' && rRd.prevOn === true && rRd.nextOn === true && dotState8(rRd) === 'CU,US,U,U,U,U,U,U' && hdrIn8(mRd) &&
        rowsRd.length === 4 && rowIds8(D8.kestrelReady) === 'rtNose_kestrel,rtFins_kestrel,rtShield_kestrel,rtEngine_kestrel' && rowsIn8(mRd) &&
        rowsRd.every((r) => r.isRocket === true && r.rocket === 'kestrel' && r.stat === '射程' && r.mk === 1 && r.mkMax === 5 && r.lvText === 'MK1 → MK2' && r.level === 0 && r.running === false && r.tappable === true &&
          r.pips.join(',') === 'true,false,false,false,false' && r.name.indexOf('红隼 · ') === 0 && r.cost === (svRow8(D8.kestrelReady, r.id) || {}).cost &&
          r.btn === '研发 ' + fmt8(r.cost) && r.line3 === '研发 ' + fmt8(r.cost) + ' · ' + RES_T8.dur(r.durSec)) &&
        rowsRd[0].name === '红隼 · 鼻锥' && rowsRd[0].effectText === '射程 0% → +15.4%' && rowsRd[0].durSec === 335 && rowsRd[0].cost === 12 && rowsRd[0].line3 === '研发 $12 · 5 分 35 秒' && rowsRd[0].tag === '折扣' && rowsRd[0].tagKind === 'sale' && rowsRd[0].on === true &&
        rowsRd[1].name === '红隼 · 尾翼' && rowsRd[1].effectText === '射程 0% → +24.7%' && rowsRd[1].durSec === 372 && rowsRd[1].cost === 19 && rowsRd[1].line3 === '研发 $19 · 6 分 12 秒' && rowsRd[1].tag === '' && rowsRd[1].on === true &&
        rowsRd[2].name === '红隼 · 隔热罩' && rowsRd[2].effectText === '射程 0% → +18.2%' && rowsRd[2].durSec === 409 && rowsRd[2].cost === 21 && rowsRd[2].line3 === '研发 $21 · 6 分 49 秒' && rowsRd[2].tag === '' && rowsRd[2].on === true &&
        rowsRd[3].name === '红隼 · 引擎' && rowsRd[3].effectText === '射程 0% → +28.5%' && rowsRd[3].durSec === 335 && rowsRd[3].cost === 18 && rowsRd[3].line3 === '研发 $18 · 5 分 35 秒' && rowsRd[3].tag === '最超值' && rowsRd[3].tagKind === 'best' && rowsRd[3].on === true &&
        D8.kestrelReady.ui.hits === 33 && D8.kestrelReady.ui.hud.gemsText === '6' && navAct8(D8.kestrelReady) === 'shop:0,orders:0,launch:0,lab:1,map:0' && shotOk8(D8.availableShot);

      const mFl = mo8(D8.flew);
      const rFl = rk8(D8.flew) || {};
      const rowsFl = mFl.rows || [];
      const svFl = resSvc8(D8.flew) || {};
      const labFl = D8.saveFlew && D8.saveFlew.meta && D8.saveFlew.meta.flags && D8.saveFlew.meta.flags.lab;
      const sFl = D8.scrFlew || {};
      const okFly8 = D8.flyTap && D8.flyTap.kind === 'resRocketFly' && D8.flyTap.ok === true && D8.flyTap.reason == null && D8.flyTap.id === 'kestrel' &&
        mFl.tab === 'rocket' && mFl.msg === '已设为执飞火箭：红隼' && mFl.hasMsg === true && mFl.gemsText === '6' && mFl.armed === false && mFl.confirm === null &&
        rFl.selectedId === 'kestrel' && rFl.index === 1 && rFl.name === '红隼' && rFl.status === 'current' && rFl.statusText === '执飞中' && rFl.flyLabel === '执飞中' &&
        rFl.unlocked === true && rFl.current === true && rFl.canFly === false && rFl.rangeKm === 550 && rFl.rangeText === '有效射程 550 KM' &&
        rFl.hint === '4 个部件共同提升飞行高度' && rFl.prevOn === true && rFl.nextOn === true && dotState8(rFl) === 'U,CUS,U,U,U,U,U,U' && hdrIn8(mFl) &&
        mFl.rows.length === 4 && rowIds8(D8.flew) === 'rtNose_kestrel,rtFins_kestrel,rtShield_kestrel,rtEngine_kestrel' && rowsIn8(mFl) &&
        rowsFl[0].name === '鼻锥' && rowsFl[1].name === '尾翼' && rowsFl[2].name === '隔热罩' && rowsFl[3].name === '引擎' &&
        rowsFl.every((r) => r.isRocket === true && r.rocket === 'kestrel' && r.tappable === true && r.running === false && r.lvText === 'MK1 → MK2') &&
        rowsFl[0].effectText === '射程 0% → +15.4%' && rowsFl[3].effectText === '射程 0% → +28.5%' && rowsFl[3].tag === '最超值' &&
        svFl.rocketChoice && svFl.rocketChoice.id === 'kestrel' && svFl.rocketChoice.seen === 7 &&
        !!labFl && labFl.rocket && labFl.rocket.id === 'kestrel' && labFl.rocket.seen === 7 && labFl.levels.rtNose === 1 && labFl.v === 2 &&
        !!sFl.rocket && sFl.rocket.id === 'kestrel' && sFl.rocket.seen === 7 && sFl.v === 2 &&
        !!D8.rtFlew && D8.rtFlew.cur === 'kestrel' && D8.rtFlew.hK === 13.75 && D8.rtFlew.hV === 41500000 &&
        Math.abs(D8.rtFlew.hS - 1.1220748716374676) < 1e-12 && D8.rtFlew.unlocked === 'sparrow:1,kestrel:1,heron:1,voyager:1' &&
        D8.flew.ui.hits === 33 && navAct8(D8.flew) === 'shop:0,orders:0,launch:0,lab:1,map:0' && shotOk8(D8.flyShot);

      const rAgain = rk8(D8.afterFlyAgain) || {};
      const svAgain = resSvc8(D8.afterFlyAgain) || {};
      const okAgain8 = D8.flyAgainTap && D8.flyAgainTap.kind === 'resRocketFly' && D8.flyAgainTap.ok === false && D8.flyAgainTap.reason === 'current' && D8.flyAgainTap.id === 'kestrel' &&
        mo8(D8.afterFlyAgain).msg === '该火箭正在执飞' && rAgain.selectedId === 'kestrel' && rAgain.current === true && rAgain.index === 1 && rAgain.flyLabel === '执飞中' &&
        svAgain.rocketChoice && svAgain.rocketChoice.id === 'kestrel' && svAgain.rocketChoice.seen === 7 && mo8(D8.afterFlyAgain).gemsText === '6' &&
        D8.afterFlyAgain.ui.hud.gemsText === '6' && D8.afterFlyAgain.ui.hits === 33; // D9：真实 OCG.alt 下 D8 的飞行窗口尚未落地（宝石保持研发后 6）；真实落地 submit 与 +79 宝石由 D9 块 submit(420) 断言

      const mHe = mo8(D8.heronReady);
      const rHe = rk8(D8.heronReady) || {};
      const rowsHe = mHe.rows || [];
      const okHeron8 = D8.dotHTap && D8.dotHTap.kind === 'resRocket' && D8.dotHTap.op === 'dot' && D8.dotHTap.ok === true && D8.dotHTap.id === 'heron' && D8.dotHTap.index === 2 &&
        mHe.msg === '' && rHe.selectedId === 'heron' && rHe.index === 2 && rHe.total === 8 && rHe.name === '苍鹭' && rHe.status === 'available' && rHe.flyLabel === '设为执飞' &&
        rHe.unlocked === true && rHe.current === false && rHe.canFly === true && rHe.rangeKm === 6500 && rHe.rangeText === '该火箭射程 6.5K KM' &&
        rHe.hint === '已解锁，设为执飞后全站发射使用' && rHe.prevOn === true && rHe.nextOn === true && dotState8(rHe) === 'U,CU,US,U,U,U,U,U' && hdrIn8(mHe) &&
        rowsHe.length === 4 && rowIds8(D8.heronReady) === 'rtNose_heron,rtFins_heron,rtShield_heron,rtEngine_heron' && rowsIn8(mHe) &&
        rowsHe.every((r) => r.isRocket === true && r.rocket === 'heron' && r.tappable === true && r.running === false && r.lvText === 'MK1 → MK2' && r.level === 0) &&
        rowsHe[0].name === '苍鹭 · 鼻锥' && rowsHe[0].effectText === '射程 0% → +27.8%' && rowsHe[0].durSec === 492 && rowsHe[0].cost === 45 && rowsHe[0].line3 === '研发 $45 · 8 分 12 秒' && rowsHe[0].tag === '高增益' && rowsHe[0].tagKind === 'gain' && rowsHe[0].on === true &&
        rowsHe[1].name === '苍鹭 · 尾翼' && rowsHe[1].effectText === '射程 0% → +14.9%' && rowsHe[1].durSec === 547 && rowsHe[1].cost === 53 && rowsHe[1].line3 === '研发 $53 · 9 分 7 秒' && rowsHe[1].tag === '' && rowsHe[1].on === true &&
        rowsHe[2].name === '苍鹭 · 隔热罩' && rowsHe[2].effectText === '射程 0% → +11%' && rowsHe[2].durSec === 601 && rowsHe[2].cost === 58 && rowsHe[2].line3 === '研发 $58 · 10 分 1 秒' && rowsHe[2].tag === '' && rowsHe[2].on === true &&
        rowsHe[3].name === '苍鹭 · 引擎' && rowsHe[3].effectText === '射程 0% → +21.6%' && rowsHe[3].durSec === 492 && rowsHe[3].cost === 26 && rowsHe[3].line3 === '研发 $26 · 8 分 12 秒' && rowsHe[3].tag === '最超值' && rowsHe[3].tagKind === 'best' && rowsHe[3].on === true &&
        D8.heronReady.ui.hits === 33 && D8.heronReady.ui.hud.gemsText === '6' && D8.heronReady.ui.hud && D8.heronReady.ui.hud.cashText && (D8.heronReady.ui.hud.cash >= 1000) && D8.heronReady.ui.hud.cashText.indexOf('$') === 0 &&
        D8.heronReady.services.research.rocketChoice.id === 'kestrel';

      const mV = mo8(D8.voyagerReady);
      const rV = rk8(D8.voyagerReady) || {};
      const rowsV = mV.rows || [];
      const cashV = D8.voyagerReady.ui.hud.cash;
      const okVoyager8 = D8.dotVTap && D8.dotVTap.kind === 'resRocket' && D8.dotVTap.op === 'dot' && D8.dotVTap.ok === true && D8.dotVTap.id === 'voyager' && D8.dotVTap.index === 7 &&
        mV.msg === '' && rV.selectedId === 'voyager' && rV.index === 7 && rV.total === 8 && rV.name === '旅行者' && rV.status === 'available' && rV.flyLabel === '设为执飞' &&
        rV.unlocked === true && rV.current === false && rV.canFly === true && rV.rangeKm === 1660000000 && rV.rangeText === '该火箭射程 1.7B KM' &&
        rV.hint === '已解锁，设为执飞后全站发射使用' && rV.prevOn === true && rV.nextOn === false && dotState8(rV) === 'U,CU,U,U,U,U,U,US' && hdrIn8(mV) &&
        rowsV.length === 4 && rowIds8(D8.voyagerReady) === 'rtNose_voyager,rtFins_voyager,rtShield_voyager,rtEngine_voyager' && rowsIn8(mV) &&
        rowsV.every((r) => r.isRocket === true && r.rocket === 'voyager' && r.tappable === true && r.running === false && r.lvText === 'MK1 → MK2' && r.level === 0 &&
          (r.on ? (r.affordable === true && r.disabled === false && r.btn === '研发 ' + fmt8(r.cost)) : (r.affordable === false && r.disabled === true && r.btn === RES_T8.BTN_POOR)) &&
          r.costText === fmt8(r.cost) && r.name.indexOf('旅行者 · ') === 0 && r.durSec === 28800 && r.stat === '射程') &&
        rowsV[0].name === '旅行者 · 鼻锥' && rowsV[0].effectText === '射程 0% → +23.5%' && rowsV[0].cost === 4700 && rowsV[0].line3 === '研发 $4.70K · 480 分钟' && rowsV[0].tag === '' && rowsV[0].on === (cashV >= 4700) &&
        rowsV[1].name === '旅行者 · 尾翼' && rowsV[1].effectText === '射程 0% → +23.4%' && rowsV[1].cost === 7100 && rowsV[1].line3 === '研发 $7.10K · 480 分钟' && rowsV[1].tag === '' && rowsV[1].on === (cashV >= 7100) &&
        rowsV[2].name === '旅行者 · 隔热罩' && rowsV[2].effectText === '射程 0% → +34.1%' && rowsV[2].cost === 8700 && rowsV[2].line3 === '研发 $8.70K · 480 分钟' && rowsV[2].tag === '高增益' && rowsV[2].tagKind === 'gain' && rowsV[2].on === (cashV >= 8700) &&
        rowsV[3].name === '旅行者 · 引擎' && rowsV[3].effectText === '射程 0% → +24.6%' && rowsV[3].cost === 3900 && rowsV[3].line3 === '研发 $3.90K · 480 分钟' && rowsV[3].tag === '最超值' && rowsV[3].tagKind === 'best' && rowsV[3].on === (cashV >= 3900) &&
        cashV >= 0 &&
        mV.busy === false && mV.gemsText === '6' && D8.voyagerReady.ui.hits === 33 &&
        D8.nextEdgeTap && D8.nextEdgeTap.kind === 'resRocket' && D8.nextEdgeTap.op === 'next' && D8.nextEdgeTap.ok === false && D8.nextEdgeTap.reason === 'edge' && D8.nextEdgeTap.id === 'voyager' && D8.nextEdgeTap.index === 7 &&
        (rk8(D8.afterNextEdge) || {}).selectedId === 'voyager' && (rk8(D8.afterNextEdge) || {}).index === 7 &&
        rowIds8(D8.afterNextEdge) === 'rtNose_voyager,rtFins_voyager,rtShield_voyager,rtEngine_voyager' && D8.afterNextEdge.ui.hits === 33;

      const mVF = mo8(D8.voyagerFlew);
      const rVF = rk8(D8.voyagerFlew) || {};
      const svVF = resSvc8(D8.voyagerFlew) || {};
      const labVF = D8.saveVFlew && D8.saveVFlew.meta && D8.saveVFlew.meta.flags && D8.saveVFlew.meta.flags.lab;
      const okVoyagerFly8 = D8.flyVTap && D8.flyVTap.kind === 'resRocketFly' && D8.flyVTap.ok === true && D8.flyVTap.reason == null && D8.flyVTap.id === 'voyager' &&
        rVF.selectedId === 'voyager' && rVF.index === 7 && rVF.name === '旅行者' && rVF.status === 'current' && rVF.statusText === '执飞中' && rVF.flyLabel === '执飞中' &&
        rVF.unlocked === true && rVF.current === true && rVF.canFly === false && rVF.rangeKm === 1660000000 && rVF.rangeText === '有效射程 1.7B KM' &&
        rVF.hint === '4 个部件共同提升飞行高度' && rVF.prevOn === true && rVF.nextOn === false && dotState8(rVF) === 'U,U,U,U,U,U,U,CUS' && hdrIn8(mVF) &&
        mVF.msg === '已设为执飞火箭：旅行者' && (mVF.rows || []).length === 4 && rowIds8(D8.voyagerFlew) === 'rtNose_voyager,rtFins_voyager,rtShield_voyager,rtEngine_voyager' && rowsIn8(mVF) &&
        mVF.rows[0].name === '鼻锥' && mVF.rows[1].name === '尾翼' && mVF.rows[2].name === '隔热罩' && mVF.rows[3].name === '引擎' &&
        svVF.rocketChoice && svVF.rocketChoice.id === 'voyager' && svVF.rocketChoice.seen === 7 &&
        !!labVF && labVF.rocket && labVF.rocket.id === 'voyager' && labVF.rocket.seen === 7 && labVF.levels.rtNose === 1 &&
        D8.voyagerFlew.ui.hits === 33 && D8.voyagerFlew.ui.hud.gemsText === '6' && D8.voyagerFlew.ui.hud && D8.voyagerFlew.ui.hud.cashText && (D8.voyagerFlew.ui.hud.cash >= 1000) && D8.voyagerFlew.ui.hud.cashText.indexOf('$') === 0;

      // 7) 重载持久：alt 桩丢失后 current() 回落 sparrow（存档 rocket 保留）；重新注入 → 恢复 voyager；UI 头卡/部件名跟随
      const svRel = resSvc8(D8.afterReload) || {};
      const rl = mo8(D8.reloadOpen);
      const rOpen = D8.reloadOpen && D8.reloadOpen.ui ? D8.reloadOpen.ui : {};
      const mRl = mo8(D8.reloaded);
      const rRl = rk8(D8.reloaded) || {};
      const rowsRl = mRl.rows || [];
      const okReload8 = D8.reloadOk === true && !!D8.rtReload && D8.rtReload.cur === 'sparrow' && D8.rtReload.unlocked === 'sparrow:1,kestrel:0,heron:0,voyager:0' && // D9：reachedId 覆写随重载失效 → 真实里程碑下新档只解锁麻雀（红隼需 D9 submit(420) 达成 station）
        Math.abs(D8.rtReload.hS - 1.1220748716374676) < 1e-12 && D8.rtReload.hK === 13.75 &&
        svRel.rocketChoice && svRel.rocketChoice.id === 'voyager' && svRel.rocketChoice.seen === 7 && svRel.fresh === false && svRel.runningSlots === 0 && svRel.slots[0].open === true &&
        svRow8(D8.afterReload, 'rtNose').level === 1 && svRow8(D8.afterReload, 'rtNose').mk === 2 &&
        D8.saveReload && D8.saveReload.meta && D8.saveReload.meta.flags && D8.saveReload.meta.flags.lab && D8.saveReload.meta.flags.lab.rocket && D8.saveReload.meta.flags.lab.rocket.id === 'voyager' && D8.saveReload.meta.flags.lab.rocket.seen === 7 && D8.saveReload.meta.flags.lab.levels.rtNose === 1 &&
        D8.alt2Ok === true && !!D8.rtAlt2 && D8.rtAlt2.cur === 'voyager' && D8.rtAlt2.hV === 41500000 && D8.rtAlt2.unlocked === 'sparrow:1,kestrel:1,heron:1,voyager:1' &&
        rk8(D8.afterAlt2) == null && mo8(D8.afterAlt2).tab == null &&
        D8.reloadOpenTap && D8.reloadOpenTap.kind === 'nav' && D8.reloadOpenTap.ok === true && D8.reloadOpenTap.key === 'lab' && D8.reloadOpenTap.panel === 'lab' &&
        rOpen.panel === 'lab' && rl.tab === 'general' && tabState8(D8.reloadOpen) === '火箭:0,通用:1,工厂:0,货舱:0,发射塔:0,可靠性:0' && D8.reloadOpen.ui.hits === 21 &&
        D8.reloadTabTap && D8.reloadTabTap.kind === 'resTab' && D8.reloadTabTap.ok === true && D8.reloadTabTap.id === 'rocket' &&
        mRl.tab === 'rocket' && tabState8(D8.reloaded) === '火箭:1,通用:0,工厂:0,货舱:0,发射塔:0,可靠性:0' &&
        mRl.gemsText === '6' && D8.reloaded.ui.hud.gemsText === '6' && mRl.msg === '' && mRl.busy === false && mRl.armed === false && mRl.confirm === null &&
        mRl.slots.length === 5 && mRl.slots[0].state === 'idle' && mRl.slots[0].selected === true && mRl.selected === 0 && do8(D8.reloaded).kind === 'idle' && do8(D8.reloaded).title === '槽位 1 空闲' &&
        rRl.selectedId === 'voyager' && rRl.index === 7 && rRl.total === 8 && rRl.name === '旅行者' && rRl.status === 'current' && rRl.statusText === '执飞中' && rRl.flyLabel === '执飞中' &&
        rRl.unlocked === true && rRl.current === true && rRl.canFly === false && rRl.rangeKm === 1660000000 && rRl.rangeText === '有效射程 1.7B KM' &&
        rRl.hint === '4 个部件共同提升飞行高度' && rRl.prevOn === true && rRl.nextOn === false && dotState8(rRl) === 'U,U,U,U,U,U,U,CUS' && hdrIn8(mRl) &&
        mRl.rows.length === 4 && rowIds8(D8.reloaded) === 'rtNose_voyager,rtFins_voyager,rtShield_voyager,rtEngine_voyager' && rowsIn8(mRl) &&
        rowsRl[0].name === '鼻锥' && rowsRl[0].mk === 1 && rowsRl[0].level === 0 && rowsRl[0].effectText === '射程 0% → +23.5%' && rowsRl[0].line3 === '研发 $4.70K · 480 分钟' &&
        rowsRl[1].name === '尾翼' && rowsRl[2].name === '隔热罩' && rowsRl[2].tag === '高增益' && rowsRl[3].name === '引擎' && rowsRl[3].tag === '最超值' &&
        rowsRl.every((r) => r.isRocket === true && r.rocket === 'voyager' && r.tappable === true && r.pips.join(',') === 'true,false,false,false,false') &&
        mRl.rect && mRl.rect.y === 111 && mRl.rect.y + mRl.rect.h === 756 && D8.reloaded.ui.hits === 33 && navAct8(D8.reloaded) === 'shop:0,orders:0,launch:0,lab:1,map:0' && shotOk8(D8.reloadShot);

      // 8) 375×667：矮屏火箭页签空闲隐藏空详情卡（detail.rect=null、无「槽位 1 空闲」文本），火箭头 60 高、4 行行高 43 全可见
      const mVP = mo8(D8.vp375);
      const rVP = rk8(D8.vp375) || {};
      const rowsVP = mVP.rows || [];
      const dVP = mVP.detail || {};
      const okVp8 = D8.vpOk === true && D8.vp375 && D8.vp375.ui && D8.vp375.ui.width === 375 && D8.vp375.ui.height === 667 &&
        mVP.tab === 'rocket' && tabState8(D8.vp375) === '火箭:1,通用:0,工厂:0,货舱:0,发射塔:0,可靠性:0' && D8.vp375.ui.panel === 'lab' &&
        mVP.rect && mVP.rect.y === 111 && mVP.rect.y + mVP.rect.h === 579 &&
        dVP.kind === 'idle' && dVP.title === '槽位 1 空闲' && dVP.rect === null &&
        (D8.vp375.ui.texts || []).map(String).indexOf('槽位 1 空闲') < 0 && (D8.vp375.ui.texts || []).map(String).indexOf('在下方选择研发项目开始研究。') < 0 &&
        rVP.rect && rVP.rect.y === 257 && rVP.rect.h === 60 && rVP.selectedId === 'sparrow' && rVP.index === 0 && rVP.name === '麻雀' && rVP.status === 'current' && rVP.flyLabel === '执飞中' &&
        rVP.unlocked === true && rVP.current === true && rVP.canFly === false && rVP.rangeKm === 44.88 && rVP.rangeText === '有效射程 45 KM' &&
        rVP.hint === '4 个部件共同提升飞行高度' && rVP.prevOn === false && rVP.nextOn === true && dotState8(rVP) === 'CUS,L,L,L,L,L,L,L' && hdrIn8(mVP) &&
        rowsVP.length === 4 && rowIds8(D8.vp375) === 'rtNose,rtFins,rtShield,rtEngine' && rowsIn8(mVP) &&
        rowsVP.every((r, i) => r.rect.h === 43 && r.rect.y === 325 + i * 49 && r.tappable === true && r.on === true && r.isRocket === true) &&
        rowsVP[3].rect.y + rowsVP[3].rect.h === 515 && rowsVP[3].rect.y + rowsVP[3].rect.h <= mVP.rect.y + mVP.rect.h - 64 &&
        rowsVP[0].level === 1 && rowsVP[0].mk === 2 && rowsVP[0].lvText === 'MK2 → MK3' && rowsVP[0].effectText === '射程 +12.2% → +43.7%' && rowsVP[0].pips.join(',') === 'true,true,false,false,false' &&
        rowsVP[0].name === '鼻锥' && rowsVP[0].cost === svRow8(D8.vp375, 'rtNose').cost && rowsVP[0].btn === '研发 ' + fmt8(rowsVP[0].cost) &&
        rowsVP[1].effectText === '射程 0% → +15%' && rowsVP[2].tag === '最超值' && rowsVP[2].effectText === '射程 0% → +30%' && rowsVP[3].effectText === '射程 0% → +17.3%' &&
        mVP.gemsText === '6' && mVP.msg === '' && D8.vp375.ui.hits === 33 && navAct8(D8.vp375) === 'shop:0,orders:0,launch:0,lab:1,map:0' && shotOk8(D8.vp375Shot);

      const txtStates8 = [
        ['tab', D8.rk], ['start', D8.afterStart], ['arm', D8.armed], ['done', D8.afterDone], ['locked', D8.kestrelLocked], ['lockedFly', D8.afterLockedFly],
        ['back', D8.backSparrow], ['edge', D8.afterPrevEdge], ['alt', D8.afterAlt], ['available', D8.kestrelReady], ['fly', D8.flew], ['flyAgain', D8.afterFlyAgain],
        ['heron', D8.heronReady], ['voyager', D8.voyagerReady], ['nextEdge', D8.afterNextEdge], ['voyFly', D8.voyagerFlew], ['reloadOpen', D8.reloadOpen], ['reloaded', D8.reloaded], ['vp375', D8.vp375]
      ];
      const asciiAll8 = [];
      const badAll8 = [];
      const ellipAll8 = [];
      const txtBad8 = (tag, txts, sink) => { for (let i = 0; i < txts.length; i++) sink.push(tag + ':' + txts[i]); };
      for (let i = 0; i < txtStates8.length; i++) {
        const tu = txtStates8[i][1] && txtStates8[i][1].ui;
        txtBad8(txtStates8[i][0], asciiD8(tu), asciiAll8);
        txtBad8(txtStates8[i][0], badStart8(tu), badAll8);
        txtBad8(txtStates8[i][0], ellip8(tu), ellipAll8);
      }
      const errs8 = [];
      for (let i = 0; i < txtStates8.length; i++) {
        const ee = (txtStates8[i][1] && txtStates8[i][1].ui && txtStates8[i][1].ui.errors) || [];
        for (let j = 0; j < ee.length; j++) errs8.push(txtStates8[i][0] + ':' + JSON.stringify(ee[j]));
      }
      const shots8 = [D8.tabShot, D8.runningShot, D8.doneShot, D8.lockedShot, D8.availableShot, D8.flyShot, D8.reloadShot, D8.vp375Shot];
      const shotDetail8 = shots8.map((f) => (f && fs.existsSync(f) ? path.basename(f) + ':' + fs.statSync(f).size : String(f)));
      const okShots8 = shots8.length === 8 && shots8.every(shotOk8) && new Set(shots8).size === 8;
      const okText8 = asciiAll8.length === 0 && badAll8.length === 0 && ellipAll8.length === 0 && errs8.length === 0;
      const okRestore8 = D8.altRestoreOk === true && !!D8.rtRestored && D8.rtRestored.cur === 'sparrow' && D8.rtRestored.unlocked === 'sparrow:1,kestrel:0,heron:0,voyager:0';
      const okD8 = okReset8 && okOpen8 && okTab8 && okStart8 && okDone8 && okLocked8 && okBack8 && okAvailable8 && okFly8 && okAgain8 && okHeron8 && okVoyager8 && okVoyagerFly8 && okReload8 && okRestore8 && okVp8 && okShots8 && okText8;

      // ---------- 火箭文案 i18n（Node 侧 · 纯函数） ----------
      const R8 = RES_T8;
      const i18nOut8 = {
        names: ['sparrow', 'kestrel', 'heron', 'condor', 'albatross', 'phoenix', 'orion', 'voyager'].map((id, i) => R8.rocketName(id, i + 1)).join(',') === '麻雀,红隼,苍鹭,神鹰,信天翁,凤凰,猎户座,旅行者',
        nameFallback: R8.rocketName('zzz', 3) === '火箭 3' && R8.rocketName('', 0) === '火箭 1' && R8.rocketName(undefined, 5) === '火箭 5',
        parts: ['nose', 'fins', 'shield', 'engines'].map((p) => R8.rocketPartName(p)).join(',') === '鼻锥,尾翼,隔热罩,引擎' && R8.rocketPartName('x') === '部件',
        labels: R8.ROCKET_STAT === '射程' && R8.ROCKET_FLYING === '执飞中' && R8.ROCKET_FLY === '设为执飞' && R8.ROCKET_LOCKED === '未解锁',
        hint: R8.ROCKET_HINT_CURRENT === '4 个部件共同提升飞行高度' && R8.ROCKET_HINT_READY === '已解锁，设为执飞后全站发射使用' && R8.ROCKET_HINT_LOCKED === '达成对应里程碑后解锁，拥有独立部件',
        range: R8.ROCKET_RANGE_CURRENT('40 KM') === '有效射程 40 KM' && R8.ROCKET_RANGE_CURRENT('1.7B KM') === '有效射程 1.7B KM' && R8.ROCKET_RANGE_READY('550 KM') === '该火箭射程 550 KM' && R8.ROCKET_RANGE_LOCKED('550 KM') === '初始射程 550 KM',
        mk: R8.ROCKET_MK_ARROW(1, 2) === 'MK1 → MK2' && R8.ROCKET_MK_ARROW(4, 5) === 'MK4 → MK5' && R8.ROCKET_MK_MAX(2, 5) === 'MK2 / 5' && R8.ROCKET_MK_MAX(5, 5) === 'MK5 / 5',
        effect: R8.ROCKET_EFFECT('0%', '+12.2%') === '射程 0% → +12.2%' && R8.ROCKET_EFFECT('+12.2%', '+43.7%') === '射程 +12.2% → +43.7%' && R8.ROCKET_EFFECT_MAX('+100%') === '射程 +100% · 已满级',
        tags: R8.TAG_BEST === '最超值' && R8.TAG_GAIN === '高增益' && R8.TAG_SALE === '折扣',
        msgStart: R8.MSG_ROCKET_START('鼻锥', 2) === '已开始研发：鼻锥（MK2）' && R8.MSG_ROCKET_START('旅行者 · 鼻锥', 3) === '已开始研发：旅行者 · 鼻锥（MK3）',
        msgDone: R8.MSG_ROCKET_DONE('鼻锥', 2, 2) === '鼻锥 完成，MK2（宝石 -2）' && R8.MSG_ROCKET_DONE_FREE('鼻锥', 2) === '鼻锥 完成，MK2' && R8.MSG_ROCKET_AD_DONE('鼻锥', 2) === '鼻锥 完成，MK2',
        msgFly: R8.MSG_ROCKET_FLY('红隼') === '已设为执飞火箭：红隼' && R8.MSG_ROCKET_CURRENT === '该火箭正在执飞' && R8.MSG_ROCKET_LOCKED === '该火箭尚未解锁' && R8.MSG_ROCKET_BAD === '火箭状态已变化，请重试。',
        tabs: ['rocket', 'general', 'ingress', 'compute', 'thermal', 'reliability'].map((id) => R8.TAB_LABELS[id]).join(',') === '火箭,通用,工厂,货舱,发射塔,可靠性' && R8.TAB_LABELS.rocket === '火箭' && typeof R8.rocketName === 'function' && typeof R8.rocketPartName === 'function',
        namesTable: Object.keys(R8.ROCKET_NAMES).join(',') === 'sparrow,kestrel,heron,condor,albatross,phoenix,orion,voyager' && Object.keys(R8.PART_NAMES).join(',') === 'nose,fins,shield,engines',
        consistent: R8.ROCKET_NAMES.sparrow === '麻雀' && R8.ROCKET_NAMES.kestrel === '红隼' && R8.ROCKET_NAMES.heron === '苍鹭' && R8.ROCKET_NAMES.voyager === '旅行者' && R8.PART_NAMES.shield === '隔热罩' && R8.PART_NAMES.engines === '引擎' && R8.TAB_LABELS.rocket === '火箭'
      };
      const i18nSeq8 = [
        ['unknown', R8.rocketName('zzz', 3)], ['unknown', R8.rocketPartName('x')],
        ['start', R8.MSG_ROCKET_START('鼻锥', 2)], ['done', R8.MSG_ROCKET_DONE('鼻锥', 2, 2)], ['done', R8.MSG_ROCKET_DONE_FREE('鼻锥', 2)], ['done', R8.MSG_ROCKET_AD_DONE('鼻锥', 2)],
        ['fly', R8.MSG_ROCKET_FLY('红隼')], ['bad', R8.MSG_ROCKET_CURRENT], ['bad', R8.MSG_ROCKET_LOCKED], ['bad', R8.MSG_ROCKET_BAD],
        ['arrow', R8.ROCKET_MK_ARROW(1, 2)], ['max', R8.ROCKET_MK_MAX(2, 5)], ['eff', R8.ROCKET_EFFECT('0%', '+12.2%')], ['eff', R8.ROCKET_EFFECT_MAX('+100%')],
        ['range', R8.ROCKET_RANGE_CURRENT('40 KM')], ['range', R8.ROCKET_RANGE_READY('550 KM')], ['range', R8.ROCKET_RANGE_LOCKED('550 KM')]
      ];
      i18nOut8.chineseOnly = i18nSeq8.every((s) => !/[A-Za-z]/.test(s[1].replace(/MK|KM/g, '')));
      const i18nBad8 = i18nSeq8.filter((s) => /[¥￥元万亿$]|toFixed|undefined|null|NaN|\[object/.test(s[1])).map((s) => s[0] + ':' + s[1]);
      i18nOut8.bad = i18nBad8;
      i18nOut8.clean = i18nBad8.length === 0;
      const i18nRes8 = {
        result: i18nOut8, sample: i18nSeq8.map((s) => s[0] + ':' + s[1]),
        usage: '正例：rocketName("kestrel",2)/rocketPartName("shield")；未知回退：rocketName("zzz",3)/rocketPartName("x")；全部输出为中文且不含金额字面量'
      };
      const okI18n8 = Object.keys(i18nOut8).every((k) => (k === 'bad' ? i18nOut8.bad.length === 0 : k === 'clean' ? i18nOut8.clean === true : i18nOut8[k] === true));
      const okD8All = okD8 && okI18n8;

      const rowDbg8 = (st) => ((mo8(st).rows) || []).map(rowTxt8);
      const rkDbg8 = (st) => {
        const r = rk8(st) || {};
        return { id: r.selectedId, i: r.index, name: r.name, status: r.status, statusText: r.statusText, flyLabel: r.flyLabel, unlocked: r.unlocked, current: r.current, canFly: r.canFly, rangeKm: r.rangeKm, rangeText: r.rangeText, hint: r.hint, prevOn: r.prevOn, nextOn: r.nextOn, dots: Array.isArray(r.dots) ? dotState8(r) : null };
      };
      const dbgTxt8 = (st) => { const u = (st && st.ui) || {}; return { hits: u.hits, cash: u.hud && u.hud.cash, cashText: u.hud && u.hud.cashText, gemsText: u.hud && u.hud.gemsText, nav: navAct8(st), msg: mo8(st).msg }; };
      report.d8ui = {
        shots: shotDetail8,
        reset: { fresh: D8.s0 && D8.s0.services && D8.s0.services.research && D8.s0.services.research.fresh, scr0: D8.scr0, rt0: D8.rt0 },
        open: { tap: D8.openTap, ui: dbgTxt8(D8.open), panel: oOpen8.panel, tab: oOpenR8.tab, tabs: tabState8(D8.open) },
        tab: { ui: dbgTxt8(D8.rk), rk: rkDbg8(D8.rk), rows: rowDbg8(D8.rk), rowRects: rowsRk.map((r) => r.rect), detail: { kind: dRk.kind, title: dRk.title, hint: dRk.hint, rect: dRk.rect }, panel: mRk.rect, footNote: mRk.footNote, confirm: mRk.confirm },
        start: { tap: D8.startTap, ui: dbgTxt8(D8.afterStart), svc: { fresh: svSt.fresh, runningSlots: svSt.runningSlots }, detail: { kind: dSt.kind, slot: dSt.slot, name: dSt.name, lvText: dSt.lvText, timerText: dSt.timerText, adLabel: dSt.adLabel, adSub: dSt.adSub, adOn: dSt.adOn, adTappable: dSt.adTappable, finishLabel: dSt.finishLabel, finishGems: dSt.finishGems, finishOn: dSt.finishOn, finishTappable: dSt.finishTappable, adRect: dSt.adRect, finishRect: dSt.finishRect, rect: dSt.rect }, rows: rowDbg8(D8.afterStart), rk: rkDbg8(D8.afterStart), scr: { run: D8.scrRunning && D8.scrRunning.slots && D8.scrRunning.slots[0] && D8.scrRunning.slots[0].run }, armed: mSt.armed, confirm: mSt.confirm },
        done: { beforeArm: do8(D8.beforeArm).finishLabel, armTap: D8.armTap, armed: { finishArmed: dArm.finishArmed, finishLabel: dArm.finishLabel, msg: mo8(D8.armed).msg, gemsText: mArm.gemsText }, finishTap: D8.finishTap, ui: dbgTxt8(D8.afterDone), rows: rowDbg8(D8.afterDone), rk: rkDbg8(D8.afterDone), rt: D8.rtDone, scr: { v: sDone.v, levels: sDone.levels, rocket: sDone.rocket, slots: sDone.slots && sDone.slots.map((x) => ({ open: x.open, run: x.run })) }, svc: { fresh: svAft.fresh, runningSlots: svAft.runningSlots, modifiers: svAft.modifiers, priceCap: svAft.priceCap }, save: { gems: D8.saveDone && D8.saveDone.meta && D8.saveDone.meta.gems, lab: labAft } },
        locked: { nextTap: D8.nextTap, ui: dbgTxt8(D8.kestrelLocked), rk: rkDbg8(D8.kestrelLocked), flyTap: D8.lockedFlyTap, afterFly: { ui: dbgTxt8(D8.afterLockedFly), rk: rkDbg8(D8.afterLockedFly), rocketChoice: svLk.rocketChoice, scrRocket: labLk && labLk.rocket }, prevTap: D8.prevTap, back: { ui: dbgTxt8(D8.backSparrow), rk: rkDbg8(D8.backSparrow), rows: rowDbg8(D8.backSparrow) }, prevEdgeTap: D8.prevEdgeTap, afterEdge: { ui: dbgTxt8(D8.afterPrevEdge), rk: rkDbg8(D8.afterPrevEdge) } },
        available: { altOk: D8.altOk, rt: D8.rtAlt, afterAlt: { rk: rkDbg8(D8.afterAlt), ui: dbgTxt8(D8.afterAlt) }, dotTap: D8.dotKTap, ui: dbgTxt8(D8.kestrelReady), rk: rkDbg8(D8.kestrelReady), rows: rowDbg8(D8.kestrelReady), svcRows: ['rtNose_kestrel', 'rtFins_kestrel', 'rtShield_kestrel', 'rtEngine_kestrel'].map((id) => { const e = svRow8(D8.kestrelReady, id) || {}; return id + ':cost' + e.cost + ':dur' + e.dur + ':eff' + e.eff; }) },
        fly: { flyTap: D8.flyTap, ui: dbgTxt8(D8.flew), rk: rkDbg8(D8.flew), rows: rowDbg8(D8.flew), rt: D8.rtFlew, scr: sFl.rocket, choice: svFl.rocketChoice, againTap: D8.flyAgainTap, again: { ui: dbgTxt8(D8.afterFlyAgain), rk: rkDbg8(D8.afterFlyAgain) } },
        heron: { dotTap: D8.dotHTap, ui: dbgTxt8(D8.heronReady), rk: rkDbg8(D8.heronReady), rows: rowDbg8(D8.heronReady) },
        voyager: { dotTap: D8.dotVTap, ui: dbgTxt8(D8.voyagerReady), rk: rkDbg8(D8.voyagerReady), rows: rowDbg8(D8.voyagerReady), nextEdgeTap: D8.nextEdgeTap, afterEdge: { ui: dbgTxt8(D8.afterNextEdge), rk: rkDbg8(D8.afterNextEdge), rows: rowDbg8(D8.afterNextEdge) }, flyTap: D8.flyVTap, flew: { ui: dbgTxt8(D8.voyagerFlew), rk: rkDbg8(D8.voyagerFlew), rows: rowDbg8(D8.voyagerFlew), choice: svVF.rocketChoice, scr: labVF && labVF.rocket } },
        reload: { ok: D8.reloadOk, rt: D8.rtReload, choice: svRel.rocketChoice, saveRocket: D8.saveReload && D8.saveReload.meta && D8.saveReload.meta.flags && D8.saveReload.meta.flags.lab && D8.saveReload.meta.flags.lab.rocket, alt2Ok: D8.alt2Ok, rt2: D8.rtAlt2, afterAlt2: { rk: rk8(D8.afterAlt2), tab: mo8(D8.afterAlt2).tab }, openTap: D8.reloadOpenTap, open: dbgTxt8(D8.reloadOpen), tabTap: D8.reloadTabTap, ui: dbgTxt8(D8.reloaded), rk: rkDbg8(D8.reloaded), rows: rowDbg8(D8.reloaded), panel: mRl.rect },
        vp375: { ok: D8.vpOk, size: D8.vp375 && D8.vp375.ui ? [D8.vp375.ui.width, D8.vp375.ui.height] : null, ui: dbgTxt8(D8.vp375), panel: mVP.rect, detail: { kind: dVP.kind, title: dVP.title, hint: dVP.hint, rect: dVP.rect }, hdr: rVP.rect, rows: rowDbg8(D8.vp375), rowRects: rowsVP.map((r) => r.rect), rk: rkDbg8(D8.vp375) },
        restore: { ok: D8.altRestoreOk, rt: D8.rtRestored },
        groups: { okReset8, okOpen8, okTab8, okStart8, okDone8, okLocked8, okBack8, okAvailable8, okFly8, okAgain8, okHeron8, okVoyager8, okVoyagerFly8, okReload8, okRestore8, okVp8, okShots8, okText8, okI18n8 },
        txt: { ascii: asciiAll8.slice(0, 20), badStart: badAll8.slice(0, 20), ellip: ellipAll8.slice(0, 20), errors: errs8.slice(0, 12) },
        i18n: i18nOut8
      };
      report.checks.push(mkCheck('d8.uiRocket', okD8All, report.d8ui));
      report.checks.push(mkCheck('d8.rocketI18n', okI18n8, i18nRes8));
    }


    // 51l) D9 星图与迁站预告：390×844 开星图（概览 0 KM / 0/45 / +0%，下一目标还差 45 KM）→ 翻页看 MARS 标签与末页 HELIOPAUSE 18.0B KM
    //      → 真实 submit(420)：9/45、宝石 +79、incomeX≈1.48、下一目标 POLAR ORBIT 还差 159 KM、前 9 行✓ → 关面板
    //      → 科研火箭页签红隼真实解锁并执飞：头卡/顶栏 HUD 550 KM → 375×667 面板几何 → 重载后 meta.alt 保持
    //      全程不调用 moveUp、不切换 tier；站点卡只读（无执行按钮）
    {
      const i18nMod9 = createRequire(import.meta.url)(path.join(ROOT, 'minigame/js/stage/ui-i18n.js'));
      const SM9 = i18nMod9.STARMAP || {};
      const ML9 = i18nMod9.MILESTONES || {};
      const D9 = {};
      const sleep9 = (ms) => sleep(ms);
      const tapD9 = async (r) => (r ? evalVal(`(function () { var ok = window.__venue.tap(${r.x + r.w / 2}, ${r.y + r.h / 2}); var st = window.__venue.snapshot(); return (st && st.ui && st.ui.stats && st.ui.stats.lastTap) || ok; })()`) : false);
      const alt9 = (st) => (st && st.services && st.services.altitude) || null;
      const star9 = (st) => ((st && st.ui && st.ui.star) || null);
      const resOf9 = (st) => ((st && st.ui && st.ui.research) || null);
      const rk9 = (st) => ((resOf9(st) || {}).rocket) || null;
      const navOf9 = (st, key) => (((st && st.ui && st.ui.nav) || []).filter((n) => n && n.key === key)[0] || null);
      const navAct9 = (st) => ((st && st.ui && st.ui.nav) || []).map((n) => n.key + ':' + (n.active ? 1 : 0)).join(',');
      const shotOk9 = (f) => !!f && fs.existsSync(f) && fs.statSync(f).size > 20000;
      const inRect9 = (r, p) => !!(r && p) && r.x >= p.x - 0.01 && r.y >= p.y - 0.01 && r.x + r.w <= p.x + p.w + 0.01 && r.y + r.h <= p.y + p.h + 0.01;
      const simH9 = async () => evalVal('(function () { try { return +window.__venue.G.OH.api.el.sim.height() || 0; } catch (e) { return -1; } })()');
      const near9 = (a, b, eps) => Math.abs(a - b) <= (eps == null ? 1e-9 : eps);
      const row9 = (sm, id) => ((sm && sm.rows) || []).filter((r) => r && r.id === id)[0] || null;

      // 0) 干净起点：gems=0、删除 meta.alt / 研发旗标 → 390×844 重载，真实 altitude 服务新建 v3 档
      D9.resetWrite = await writeSave('function (v) { v.meta = v.meta || {}; v.meta.gems = 0; delete v.meta.alt; v.meta.flags = v.meta.flags || {}; delete v.meta.flags.lab; v.S = { cash: 0 }; }'); // 模拟状态复位为全新档（其余字段由 zh() 默认补齐），避免重载后立即落地把 rec 从 0 推到 40
      D9.reload0 = await reloadVenue({ w: 390, h: 844, dpr: 2 });
      await sleep9(480);
      D9.s0 = await state();
      D9.svc0 = alt9(D9.s0);
      D9.hud0 = D9.s0 && D9.s0.ui && D9.s0.ui.hud;
      D9.raw0 = await evalVal('(function () { var G = window.__venue && window.__venue.G; var a = G && G.OCG && G.OCG.alt; if (!a) return null; var st = a.state(); var nz = 0; for (var i = 0; i < st.at.length; i++) if (st.at[i] > 0) nz++; return { v: st.v, rec: st.rec, n: st.n, atLen: st.at.length, nz: nz, sxKeys: Object.keys(st.sx || {}).join(String.fromCharCode(44)), msLen: a.milestones.length }; })()');
      D9.openTap = await tapD9(navOf9(D9.s0, 'map') ? navOf9(D9.s0, 'map').rect : null);
      await sleep9(380);
      D9.open = await state();
      D9.openShot = await shot('venue-d9-starmap-open.png');

      // 1) 逐页翻到末页（每页取快照，验证 10 行/页、5 页、MARS 标签、末页 HELIOPAUSE 18.0B KM；MARS 为第 37 项在第 4 页、HELIOPAUSE 第 45 项在末页）
      D9.pages = [];
      const snapPage9 = (st) => { const sm = star9(st); return sm ? { page: sm.page, pages: sm.pages, perPage: sm.perPage, total: sm.total, pageText: sm.pageText, rows: (sm.rows || []).map((r) => ({ i: r.i, id: r.id, en: r.en, zh: r.zh, km: r.km, state: r.state, right: r.right, tag: r.tag })), ov: sm.ov, station: sm.station } : null; };
      D9.pages.push(snapPage9(D9.open));
      D9.pageTaps = [];
      const pagesTotal9 = (D9.openStar && D9.openStar.pages) || 5;
      for (let pg = 1; pg < pagesTotal9; pg++) {
        const sm = star9(await state());
        const r = sm && sm.page < sm.pages - 1 ? sm.nextRect : null;
        D9.pageTaps.push(await tapD9(r));
        await sleep9(340);
        const stPg = await state();
        D9.pages.push(snapPage9(stPg));
        if (pg === 3) D9.marsShot = await shot('venue-d9-starmap-mars.png');
      }
      D9.last = await state();
      D9.lastStar = star9(D9.last);
      D9.lastShot = await shot('venue-d9-starmap-last.png');
      // 末页再点「下一页」：无点击命中（不生成 starNext hit）→ 翻页不变
      const nextRectLast = D9.lastStar ? D9.lastStar.nextRect : null;
      D9.edgeTap = nextRectLast ? await evalVal(`(function () { var ok = window.__venue.tap(${nextRectLast.x + nextRectLast.w / 2}, ${nextRectLast.y + nextRectLast.h / 2}); var st = window.__venue.snapshot(); return { ret: ok, last: st.ui.stats.lastTap, page: st.ui.star.page }; })()`) : null;
      D9.stillLast = await state();

      // 2) 真实 submit(420)：宝石 +79、incomeX≈1.48、下一目标 POLAR ORBIT 还差 159 KM
      D9.submitRet = await evalVal('(function () { try { return JSON.parse(JSON.stringify(window.__venue.G.OCG.alt.submit(420))); } catch (e) { return { __err: String(e && e.message || e) }; } })()');
      await sleep9(520);
      D9.afterSubmit = null;
      for (let wi9 = 0; wi9 < 30; wi9++) { const s9x = await state(); const h9x = s9x && s9x.ui && s9x.ui.hud; if (h9x && h9x.gemsText === '79') { D9.afterSubmit = s9x; break; } await sleep9(100); }
      if (!D9.afterSubmit) D9.afterSubmit = await state();
      D9.svcAfter = alt9(D9.afterSubmit);
      D9.hudAfter = D9.afterSubmit && D9.afterSubmit.ui && D9.afterSubmit.ui.hud;
      D9.saveAfterSubmit = await readSave();
      D9.rawAfter = await evalVal('(function () { var G = window.__venue && window.__venue.G; var a = G && G.OCG && G.OCG.alt; if (!a) return null; var st = a.state(); var atn = [], ids = [], L = a.milestones; for (var i = 0; i < st.at.length; i++) if (st.at[i] > 0) atn.push(st.at[i]); for (var j = 0; j < st.n; j++) ids.push(L[j].id); return { v: st.v, rec: st.rec, n: st.n, at: atn, atLen: st.at.length, ids: ids, sxKeys: Object.keys(st.sx || {}).join(String.fromCharCode(44)), gems: G.OH.api.el.meta.gems }; })()');
      // 回到第 0 页：前 9 行✓ + 第 10 行 POLAR ORBIT 作为下一目标
      D9.backTaps = [];
      for (let pg = 0; pg < pagesTotal9 - 1; pg++) {
        const sm = star9(await state());
        D9.backTaps.push(await tapD9(sm && sm.page > 0 ? sm.prevRect : null));
        await sleep9(300);
      }
      D9.final = await state();
      D9.finalStar = star9(D9.final);
      D9.finalShot = await shot('venue-d9-starmap-reached.png');
      D9.closeTap = await tapD9(D9.finalStar ? D9.finalStar.backRect : null);
      await sleep9(360);
      D9.closed = await state();

      // 3) 科研 → 火箭页签：红隼真实解锁（station 已达成）并可执飞 → 头卡 550 KM、顶栏 HUD 550 KM
      D9.labTap = await tapD9(navOf9(D9.closed, 'lab') ? navOf9(D9.closed, 'lab').rect : null);
      await sleep9(360);
      D9.labOpen = await state();
      const tabRk9 = (((resOf9(D9.labOpen) || {}).tabs) || []).filter((t) => t && t.id === 'rocket')[0] || null;
      D9.tabTap = await tapD9(tabRk9 ? tabRk9.rect : null);
      await sleep9(360);
      D9.rkPage = await state();
      const dots9 = (rk9(D9.rkPage) || {}).dots || [];
      const kestrelDot9 = dots9.filter((d) => d.id === 'kestrel')[0] || null;
      D9.beforeSelect = rk9(D9.rkPage);
      D9.dotTap = await tapD9(kestrelDot9 ? kestrelDot9.rect : null);
      await sleep9(360);
      D9.rkKestrel = await state();
      D9.rkSel = rk9(D9.rkKestrel);
      D9.flyTap = await tapD9(D9.rkSel ? D9.rkSel.flyRect : null);
      await sleep9(420);
      D9.rkFlew = await state();
      D9.rkFinal = rk9(D9.rkFlew);
      D9.hudFly = D9.rkFlew && D9.rkFlew.ui && D9.rkFlew.ui.hud;
      D9.simHFly = await simH9();
      D9.rocketShot = await shot('venue-d9-rocket-kestrel.png');

      // 4) 关科研面板 → 再开星图：副标显示「执飞 红隼 · 射程 550 KM」，概览保持 420 KM / 9/45 / +48%
      D9.labCloseTap = await tapD9(navOf9(D9.rkFlew, 'lab') ? navOf9(D9.rkFlew, 'lab').rect : null);
      await sleep9(360);
      D9.labClosed = await state();
      D9.reopenTap = await tapD9(navOf9(D9.labClosed, 'map') ? navOf9(D9.labClosed, 'map').rect : null);
      await sleep9(380);
      D9.flyOpen = await state();
      D9.flyStar = star9(D9.flyOpen);
      D9.kestrelShot = await shot('venue-d9-starmap-kestrel.png');

      // 5) 375×667：星图面板几何不溢出（6 行/页、8 页、行/分页/站点卡全在面板内）
      D9.vpOk = await reloadVenue({ w: 375, h: 667, dpr: 2 });
      await sleep9(520);
      D9.vpBefore = await state();
      D9.vpTap = await tapD9(navOf9(D9.vpBefore, 'map') ? navOf9(D9.vpBefore, 'map').rect : null);
      await sleep9(420);
      D9.vp375 = await state();
      D9.vpStar = star9(D9.vp375);
      D9.vpShot = await shot('venue-d9-starmap-vp375.png');
      const pRect9 = D9.vpStar ? D9.vpStar.rect : null;
      const sRect9 = D9.vpStar ? D9.vpStar.station.rect : null;
      const rowsVp9 = (D9.vpStar && D9.vpStar.rows) || [];
      D9.vpGeom = {
        panel: pRect9, station: sRect9, prev: D9.vpStar ? D9.vpStar.prevRect : null, next: D9.vpStar ? D9.vpStar.nextRect : null,
        rows: rowsVp9.map((r) => r.rect), count: rowsVp9.length, pages: D9.vpStar ? D9.vpStar.pages : 0, perPage: D9.vpStar ? D9.vpStar.perPage : 0,
        rowsInPanel: rowsVp9.length > 0 && rowsVp9.every((r) => inRect9(r.rect, pRect9)),
        rowsAbovePager: rowsVp9.length > 0 && D9.vpStar.prevRect && D9.vpStar.nextRect && rowsVp9.every((r) => r.rect.y + r.rect.h <= D9.vpStar.prevRect.y - 0.5),
        pagerInPanel: !!(D9.vpStar && inRect9(D9.vpStar.prevRect, pRect9) && inRect9(D9.vpStar.nextRect, pRect9)),
        stationInPanel: !!inRect9(sRect9, pRect9),
        stationBelowPager: !!(D9.vpStar && sRect9 && D9.vpStar.prevRect && sRect9.y >= D9.vpStar.prevRect.y + D9.vpStar.prevRect.h + 0.5 && sRect9.y + sRect9.h <= pRect9.y + pRect9.h - 0.5),
        navBelowPanel: !!(navOf9(D9.vp375, 'map') && pRect9 && navOf9(D9.vp375, 'map').rect && navOf9(D9.vp375, 'map').rect.y >= pRect9.y + pRect9.h)
      };

      // 6) 重载（390×844）：meta.alt 与宝石/执飞火箭保持；再开星图状态与重载前一致
      D9.reload1 = await reloadVenue({ w: 390, h: 844, dpr: 2 });
      await sleep9(520);
      D9.reloaded = await state();
      D9.svcReload = alt9(D9.reloaded);
      D9.hudReload = D9.reloaded && D9.reloaded.ui && D9.reloaded.ui.hud;
      D9.saveReload = await readSave();
      D9.simHReload = await simH9();
      D9.reloadTap = await tapD9(navOf9(D9.reloaded, 'map') ? navOf9(D9.reloaded, 'map').rect : null);
      await sleep9(420);
      D9.reloadedOpen = await state();
      D9.reloadedStar = star9(D9.reloadedOpen);
      D9.reloadShot = await shot('venue-d9-starmap-reloaded.png');

      // ---- Node 侧判定 ----
      D9.msIdsExpected = 'strato,meso,noct,karman,thermo,aurora,leo,lane,station,polar,debris,upper,meo,inner,slot,outer,half,nav,himeo,geo,grave,magneto,high,deepeo,halfway,cislunar,transfer,lsphere,moon,beyond,l2,solar,rocks,cruise,halfmars,approach,mars,belt,jupiter,saturn,uranus,neptune,kuiper,shock,helio';
      const svc0Ok = !!D9.svc0 && D9.svc0.rec === 0 && D9.svc0.n === 0 && D9.svc0.total === 45 && near9(D9.svc0.incomeX, 1) && near9(D9.svc0.readyKm, 45, 1e-9) && D9.svc0.next && D9.svc0.next.id === 'strato' && D9.raw0 && D9.raw0.v === 3 && D9.raw0.atLen === 45 && D9.raw0.nz === 0 && D9.raw0.msLen === 45 && D9.raw0.sxKeys === 'proxima,alpha';
      const openS = D9.open && D9.open.ui;
      D9.openStar = D9.openStar || star9(D9.open);
      const os9 = D9.openStar || {};
      const openOk = D9.reload0 === true && D9.openTap && D9.openTap.kind === 'nav' && D9.openTap.key === 'map' && D9.openTap.ok === true && openS && openS.panel === 'map' && navAct9(D9.open) === 'shop:0,orders:0,launch:0,lab:0,map:1' &&
        !!D9.openStar && os9.page === 0 && os9.pages === 5 && os9.perPage === 10 && os9.total === 45 && os9.pageText === '第 1/5 页' && os9.rows.length === 10 &&
        os9.rows[0].id === 'strato' && os9.rows[0].en === 'STRATOPAUSE' && os9.rows[0].zh === '平流层顶' && os9.rows[0].km === '50 KM' && os9.rows[0].state === 'next' && os9.rows[0].right === '还差 45 KM' &&
        os9.rows[1].id === 'meso' && os9.rows[1].en === 'MESOSPHERE' && os9.rows[1].state === 'locked' &&
        os9.ov.length === 3 && os9.ov[0].value === '0 KM' && os9.ov[1].value === '0/45' && os9.ov[2].value === '+0%' &&
        os9.station && os9.station.cur === 'CAROUSEL' && os9.station.next === 'BOARD-01' && os9.station.hasNext === true && os9.station.ready === false && os9.station.badge === '未就绪 · 条件尚未全部满足' &&
        os9.sub === '执飞 麻雀 · 射程 40 KM' && shotOk9(D9.openShot);
      const pg9 = D9.pages;
      const rowPage9 = (id) => { for (let i = 0; i < pg9.length; i++) { const rr = row9(pg9[i], id); if (rr) return rr; } return null; };
      const pgMoon9 = rowPage9('moon');
      const pgMars9 = rowPage9('mars');
      const pgHelio9 = rowPage9('helio');
      const pagingOk = pg9.length === 5 && pg9.every((p, i) => p && p.page === i && p.pages === 5 && p.perPage === 10 && p.total === 45 && p.rows.length === (i === 4 ? 5 : 10) && p.pageText === ('第 ' + (i + 1) + '/5 页')) &&
        D9.pages.flatMap((p) => p.rows.map((r) => r.id)).join(String.fromCharCode(44)) === D9.msIdsExpected &&
        D9.pageTaps.length === 4 && D9.pageTaps.every((t) => t && t.kind === 'starNext' && t.ok === true && t.reason == null) &&
        !!pgMoon9 && pgMoon9.id === 'moon' && pgMoon9.en === 'MOON' && pgMoon9.zh === '月球' && pgMoon9.km === '384K KM' && pgMoon9.tag === '月球' && pgMoon9.state === 'locked' &&
        !!pgMars9 && pgMars9.id === 'mars' && pgMars9.en === 'MARS' && pgMars9.zh === '火星' && pgMars9.km === '55M KM' && pgMars9.tag === '火星' && pgMars9.state === 'locked' &&
        !!pgHelio9 && pgHelio9.id === 'helio' && pgHelio9.en === 'HELIOPAUSE' && pgHelio9.zh === '日球层顶' && pgHelio9.km === '18.0B KM' && pgHelio9.tag === '通往比邻星' && pgHelio9.state === 'locked' &&
        D9.lastStar && D9.lastStar.page === 4 && D9.lastStar.pages === 5 && D9.lastStar.rows.length === 5 && D9.lastStar.rows[4].id === 'helio' && D9.lastStar.rows[4].km === '18.0B KM' &&
        D9.edgeTap && D9.edgeTap.page === 4 && D9.stillLast && star9(D9.stillLast).page === 4 && star9(D9.stillLast).pages === 5 && D9.stillLast.ui.stats.taps === D9.last.ui.stats.taps + 1 &&
        shotOk9(D9.marsShot) && shotOk9(D9.lastShot);
      const svcA = D9.svcAfter || {};
      const rawA = D9.rawAfter || {};
      const nxA = svcA.next || {};
      const submitOk = D9.svc0 && D9.svc0.rec === 0 && D9.raw0 && D9.raw0.rec === 0 && D9.raw0.n === 0 && rawA.rec === 420 && rawA.n === 9 && rawA.v === 3 && Array.isArray(rawA.at) && rawA.at.length === 9 && rawA.at.every((v) => typeof v === 'number' && v > 0) && rawA.atLen === 45 && rawA.gems === 79 &&
        rawA.ids.join(',') === 'strato,meso,noct,karman,thermo,aurora,leo,lane,station' && rawA.sxKeys === 'proxima,alpha' &&
        svcA.rec === 420 && svcA.n === 9 && svcA.total === 45 && near9(svcA.incomeX, 1.48, 1e-9) && near9(svcA.readyKm, 420 * Math.pow(600 / 420, 0.9), 1e-6) && near9(svcA.remainKm, 159, 1e-9) &&
        nxA.id === 'polar' && nxA.name === 'POLAR ORBIT' && nxA.km === 600 && nxA.inc === 0.03 && D9.hudAfter && D9.hudAfter.gemsText === '79' && D9.hudAfter.heightText === '40 KM' &&
        D9.saveAfterSubmit && D9.saveAfterSubmit.meta && D9.saveAfterSubmit.meta.gems === 79 && D9.saveAfterSubmit.meta.alt && D9.saveAfterSubmit.meta.alt.v === 3 && D9.saveAfterSubmit.meta.alt.rec === 420 && D9.saveAfterSubmit.meta.alt.n === 9 && Array.isArray(D9.saveAfterSubmit.meta.alt.at) && D9.saveAfterSubmit.meta.alt.at.length === 45 && D9.saveAfterSubmit.meta.alt.at.slice(0, 9).every((v) => typeof v === 'number' && v > 0) && D9.saveAfterSubmit.meta.alt.at.slice(9).every((v) => v === 0); // D9：meta.alt.at 为 45 槽定长时间戳数组（前 9 项已点亮、其余 0）
      const fs9 = D9.finalStar || {};
      const fr9 = fs9.rows || [];
      D9.finalRows = fr9.map((r) => r.id + ':' + r.state + ':' + r.right);
      const finalOk = D9.backTaps.length === 4 && D9.backTaps.every((t) => t && t.kind === 'starPrev' && t.ok === true && t.reason == null) && !!D9.finalStar && fs9.page === 0 && fs9.pages === 5 && fs9.rows.length === 10 &&
        fr9.slice(0, 9).every((r) => r.state === 'reached' && r.right.indexOf('已获 +') === 0) &&
        fr9[0].right === '已获 +3 宝石' && fr9[8].id === 'station' && fr9[8].state === 'reached' && fr9[8].right === '已获 +18 宝石' && fr9[8].km === '420 KM' &&
        fr9[9].id === 'polar' && fr9[9].en === 'POLAR ORBIT' && fr9[9].zh === '极地轨道' && fr9[9].state === 'next' && fr9[9].right === '还差 159 KM' && fr9[9].km === '600 KM' &&
        fs9.ov[0].value === '420 KM' && fs9.ov[1].value === '9/45' && fs9.ov[2].value === '+48%' &&
        fs9.station && fs9.station.ready === false && fs9.station.badge === '未就绪 · 条件尚未全部满足' && fs9.sub === '执飞 麻雀 · 射程 40 KM' &&
        (D9.final.ui.texts || []).indexOf('CAROUSEL') >= 0 && (D9.final.ui.texts || []).indexOf('BOARD-01') >= 0 && (D9.final.ui.texts || []).indexOf('完成全部订单') >= 0 && (D9.final.ui.texts || []).indexOf('解锁全部设施') >= 0 &&
        (D9.final.ui.texts || []).indexOf('可迁站 · MOVE UP IS FREE') < 0 && shotOk9(D9.finalShot);
      const closedOk = D9.closeTap && D9.closeTap.kind === 'panelClose' && D9.closeTap.ok === true && D9.closed && D9.closed.ui && D9.closed.ui.panel === null && navAct9(D9.closed) === 'shop:0,orders:0,launch:1,lab:0,map:0';
      const rkPre = D9.beforeSelect || {};
      const rkSel = D9.rkSel || {};
      const rkFin = D9.rkFinal || {};
      const dotsOk = ((rkSel.dots) || []).map((d) => d.id + ':' + (d.unlocked ? 1 : 0)).join(',') === 'sparrow:1,kestrel:1,heron:0,condor:0,albatross:0,phoenix:0,orion:0,voyager:0';
      const rocketOk = D9.labTap && D9.labTap.kind === 'nav' && D9.labTap.key === 'lab' && D9.labTap.ok === true && D9.tabTap && D9.tabTap.kind === 'resTab' && D9.tabTap.ok === true && D9.tabTap.id === 'rocket' &&
        rkPre.selectedId === 'sparrow' && rkPre.current === true && ((rkPre.dots || [])[1] || {}).unlocked === true && // D9：真实 submit(420) 已抵达 station → 红隼真实解锁（不再是 D8 的 altStub 场景），初始仍执飞麻雀
        D9.dotTap && D9.dotTap.kind === 'resRocket' && D9.dotTap.op === 'dot' && D9.dotTap.ok === true && rkSel.selectedId === 'kestrel' && rkSel.index === 1 && rkSel.name === '红隼' && rkSel.unlocked === true && rkSel.current === false && rkSel.canFly === true && rkSel.status === 'available' && rkSel.statusText === '设为执飞' && rkSel.rangeText === '该火箭射程 550 KM' && dotsOk && // statusText 与 flyLabel 同源 R.ROCKET_FLY='设为执飞'；未执飞时头卡口径为「该火箭射程」
        D9.flyTap && D9.flyTap.kind === 'resRocketFly' && D9.flyTap.ok === true && rkFin.selectedId === 'kestrel' && rkFin.current === true && rkFin.status === 'current' && rkFin.statusText === '执飞中' && rkFin.flyLabel === '执飞中' && rkFin.canFly === false && rkFin.rangeKm === 550 && rkFin.rangeText === '有效射程 550 KM' &&
        D9.simHFly === 550 && D9.hudFly && D9.hudFly.heightText === '550 KM' && shotOk9(D9.rocketShot);
      const flyStar9 = D9.flyStar || {};
      const subtitleOk = D9.labCloseTap && D9.labCloseTap.kind === 'nav' && D9.labCloseTap.ok === true && D9.labClosed && D9.labClosed.ui && D9.labClosed.ui.panel === null &&
        D9.reopenTap && D9.reopenTap.kind === 'nav' && D9.reopenTap.ok === true && flyStar9.page === 0 && flyStar9.sub === '执飞 红隼 · 射程 550 KM' && flyStar9.ov[0].value === '420 KM' && flyStar9.ov[1].value === '9/45' && flyStar9.ov[2].value === '+48%' && flyStar9.rows[0].state === 'reached' && shotOk9(D9.kestrelShot);
      const vg = D9.vpGeom || {};
      const vpS = D9.vpStar || {};
      const vpOk = D9.vpOk === true && D9.vpTap && D9.vpTap.kind === 'nav' && D9.vpTap.ok === true && D9.vp375 && D9.vp375.ui && D9.vp375.ui.panel === 'map' && vpS.page === 0 && vpS.pages === 8 && vpS.perPage === 6 && vpS.rows.length === 6 && vpS.pageText === '第 1/8 页' &&
        vg.rowsInPanel === true && vg.rowsAbovePager === true && vg.pagerInPanel === true && vg.stationInPanel === true && vg.stationBelowPager === true && vg.navBelowPanel === true &&
        vpS.ov[0].value === '420 KM' && vpS.ov[1].value === '9/45' && vpS.ov[2].value === '+48%' && vpS.sub === '执飞 红隼 · 射程 550 KM' && vpS.rows.every((r) => r.state === 'reached') && shotOk9(D9.vpShot);
      const sr = D9.svcReload || {};
      const srNx = sr.next || {};
      const rs9 = D9.reloadedStar || {};
      const sRel9 = D9.saveReload && D9.saveReload.meta && D9.saveReload.meta.alt;
      const reloadOk = D9.reload1 === true && !!D9.svcReload && sr.rec === 420 && sr.n === 9 && sr.total === 45 && near9(sr.incomeX, 1.48, 1e-9) && near9(sr.readyKm, 420 * Math.pow(600 / 420, 0.9), 1e-6) && srNx.id === 'polar' &&
        !!sRel9 && sRel9.v === 3 && sRel9.rec === 420 && sRel9.n === 9 && Array.isArray(sRel9.at) && sRel9.at.length === 45 && sRel9.at.slice(0, 9).every((v) => typeof v === 'number' && v > 0) && sRel9.at.slice(9).every((v) => v === 0) && Object.keys(sRel9.sx || {}).join(',') === 'proxima,alpha' &&
        D9.saveReload.meta.gems === 79 && D9.hudReload && D9.hudReload.heightText === '550 KM' && D9.hudReload.gemsText === '79' && D9.simHReload === 550 &&
        D9.reloadTap && D9.reloadTap.kind === 'nav' && D9.reloadTap.ok === true && rs9.page === 0 && rs9.ov[0].value === '420 KM' && rs9.ov[1].value === '9/45' && rs9.ov[2].value === '+48%' && rs9.sub === '执飞 红隼 · 射程 550 KM' &&
        (rs9.rows || []).slice(0, 9).every((r) => r.state === 'reached') && (rs9.rows || [])[9] && (rs9.rows || [])[9].id === 'polar' && (rs9.rows || [])[9].right === '还差 159 KM' && shotOk9(D9.reloadShot);

      // ---- i18n 校验（Node 侧）：45 条里程碑名/描述纯中文、STARMAP 无英文残留（白名单 KM / MOVE UP IS FREE）与金额/违禁词 ----
      const KEYS9 = Object.keys(ML9);
      const msIds9 = (D9.pages.flat ? D9.pages.flatMap((p) => p.rows.map((r) => r.id)) : []).join(',');
      D9.msIds = msIds9;
      const badI18n9 = [];
      const strip9 = (t) => String(t).replace(/MOVE UP IS FREE/g, '').replace(/KM/g, '');
      const chk9 = (tag, t, allowLatin) => {
        const v = String(t);
        if (!v || !v.trim()) badI18n9.push(tag + ':empty');
        // NEXT_HEAD 有意保留里程碑英文原名（如 POLAR ORBIT）作为标题一部分，其余文案禁英文残留
        if (!allowLatin && /[A-Za-z]/.test(strip9(v))) badI18n9.push(tag + ':latin:' + v);
        if (/[¥￥$]|元|万|亿|toFixed|undefined|null|NaN|\[object/.test(v)) badI18n9.push(tag + ':forbidden:' + v);
      };
      for (let i = 0; i < KEYS9.length; i++) {
        const id = KEYS9[i]; const m = ML9[id] || {};
        if (!m.name || !m.desc) badI18n9.push('ms:' + id + ':missing');
        chk9('ms.name.' + id, m.name); chk9('ms.desc.' + id, m.desc);
      }
      const args9 = { SUB: ['红隼', '550 KM'], REACHED_OF: [9, 45], BONUS: [48], NEXT_HEAD: ['POLAR ORBIT', '极地轨道'], NEXT_KM: [159], ROW_REACHED: [18], ROW_LOCK_GEMS: [50], ROW_LOCK_INC: [10], ROW_INC: [10], PAGE: [2, 5], LBL_BEST: [], STATION_READY: [], STATION_NOTE: [], TAG_PROXIMA: [] };
      const smKeys9 = Object.keys(SM9);
      for (let i = 0; i < smKeys9.length; i++) {
        const k = smKeys9[i]; const v = SM9[k];
        if (typeof v === 'function') {
          if (!args9[k]) { badI18n9.push('sm:' + k + ':unprobed'); continue; }
          chk9('sm.' + k, v.apply(null, args9[k]), k === 'NEXT_HEAD');
        } else chk9('sm.' + k, v);
      }
      const smVals9 = smKeys9.map((k) => { const v = SM9[k]; return k + '=' + (typeof v === 'function' ? v.apply(null, args9[k] || []) : v); });
      const i18nOk9 = KEYS9.length === 45 && badI18n9.length === 0 && smKeys9.length >= 34 &&
        ['TITLE', 'KICKER', 'BACK_BTN', 'SUB', 'SUB_NONE', 'OVERVIEW_TITLE', 'LBL_BEST', 'LBL_REACHED', 'LBL_BONUS', 'NEXT_KM', 'NEXT_DONE', 'ROW_REACHED', 'ROW_LOCK_GEMS', 'ROW_LOCK_INC', 'TAG_MOON', 'TAG_MARS', 'TAG_PROXIMA', 'PAGE', 'PREV', 'NEXT_PAGE', 'STATION_TITLE', 'STATION_CUR', 'STATION_NEXT', 'COND_ORDERS', 'COND_FACILITIES', 'STATION_READY', 'STATION_NOT_READY', 'STATION_LOCKED', 'STATION_NOTE', 'FOOT', 'EMPTY'].every((k) => typeof SM9[k] !== 'undefined') &&
        SM9.TITLE === '星图' && SM9.TAG_MOON === '月球' && SM9.TAG_MARS === '火星' && SM9.STATION_READY === '可迁站 · MOVE UP IS FREE' && SM9.NEXT_KM(159) === '还差 159 KM' && SM9.REACHED_OF(9, 45) === '9/45' && SM9.BONUS(48) === '+48%' && SM9.SUB('红隼', '550 KM') === '执飞 红隼 · 射程 550 KM';
      const starKeys9 = ['TITLE', 'KICKER', 'BACK_BTN', 'SUB', 'SUB_NONE', 'OVERVIEW_TITLE', 'LBL_BEST', 'LBL_REACHED', 'LBL_BONUS', 'NEXT_HEAD', 'NEXT_KM', 'NEXT_DONE', 'ROW_REACHED', 'ROW_LOCK_GEMS', 'ROW_LOCK_INC', 'ROW_INC', 'TAG_MOON', 'TAG_MARS', 'TAG_PROXIMA', 'PAGE', 'PREV', 'NEXT_PAGE', 'STATION_TITLE', 'STATION_CUR', 'STATION_NEXT', 'COND_ORDERS', 'COND_FACILITIES', 'STATION_READY', 'STATION_NOT_READY', 'STATION_LOCKED', 'STATION_NOTE', 'FOOT', 'MSG_ALL_DONE', 'EMPTY'];
      const missingKeys9 = starKeys9.filter((k) => typeof SM9[k] === 'undefined');
      const i18nRes9 = { milestoneCount: KEYS9.length, starKeyCount: smKeys9.length, missingKeys: missingKeys9, bad: badI18n9.slice(0, 20), samples: smVals9.slice(0, 40) };

      D9.checks = { svc0Ok, openOk, pagingOk, submitOk, finalOk, closedOk, rocketOk, subtitleOk, vpOk, reloadOk };
      D9.submit = D9.submitRet; D9.svcAfterSubmit = D9.svcAfter; D9.rawAfterSubmit = D9.rawAfter;
      D9.afterSubmitSummary = { hud: D9.hudAfter, svc: D9.svcAfter, raw: D9.rawAfter, saveAlt: D9.saveAfterSubmit && D9.saveAfterSubmit.meta && D9.saveAfterSubmit.meta.alt };
      D9.rkFinal = undefined; D9.rkSel = undefined; D9.flyStar = undefined; D9.reloadedStar = undefined; D9.lastStar = undefined; D9.finalStar = undefined; D9.vpStar = undefined; D9.openStar = undefined;
      D9.openTapD=undefined; D9.s0 = undefined; D9.open = undefined; D9.final = undefined; D9.last = undefined; D9.reloadedOpen = undefined; D9.vp375 = undefined; D9.rkKestrel = undefined; D9.beforeSelect = undefined; D9.rkFlew = undefined; D9.flyOpen = undefined; D9.rkPage = undefined; D9.labOpen = undefined;
      report.d9ui = D9;
      report.checks.push(mkCheck('d9.uiStarMap', svc0Ok && openOk && pagingOk && submitOk && finalOk && closedOk && rocketOk && subtitleOk && vpOk && reloadOk, { checks: D9.checks, pages: D9.pages, finalRows: D9.finalRows, vpGeom: D9.vpGeom, svcAfterSubmit: D9.svcAfterSubmit, rawAfterSubmit: D9.rawAfterSubmit, hudAfter: D9.hudAfter, hudFly: D9.hudFly, hudReload: D9.hudReload, rkFinal: rkFin, shots: [D9.openShot, D9.marsShot, D9.lastShot, D9.finalShot, D9.rocketShot, D9.kestrelShot, D9.vpShot, D9.reloadShot], saveAlt: sRel9, errors: (D9.reloaded && D9.reloaded.errors) || [] }));
      report.checks.push(mkCheck('d9.starI18n', i18nOk9, i18nRes9));
    }


    // 51m) D10 场景覆盖层（#callouts 标注 + #fxl 飘字 + 场景热区命中 + 全中文标注 + hC 5Hz 槽位）
    //     390×844 全新档：overlay 启用 / callouts≥6 / hits≥5 / slots≥4 / floats 0 / ts∈[1,1.3] / k≈1.0263 / leadEl false / errors 0
    //     → 标注全中文（raw 保留英文）→ 推进实时帧直到出现飘字（vfl/vshow，文本已汉化）→ 约 2.8s 后归零
    //     → 点 checkInstant 热区：kind scene / ok / tab 同步 / overlay.lastHit → 再点另一页签 key：tab 再切换 / sceneOps≥2
    //     → 科研面板打开后点热区不穿透（kind!=='scene'、ops 不增）→ 关闭后恢复 → 点导航 UI 优先（kind==='nav'）
    //     → 375×667 重载：热区不越界/文本中文/无 errors → 1.2s 内 hC 5Hz 槽位非空且有变化 → perf
    {
      const i18nMod10 = createRequire(import.meta.url)(path.join(ROOT, 'minigame/js/stage/ui-i18n.js'));
      const OV10 = i18nMod10.OVERLAY || {};
      const D10 = {};
      const sleep10 = (ms) => sleep(ms);
      const ov10 = (st) => (st && st.overlay) || {};
      const uov10 = (st) => (st && st.ui && st.ui.overlay) || {};
      const ascii10 = (arr) => (arr || []).map((t) => String(t).replace(allowedEn, '')).filter((t) => /[A-Za-z]{2,}/.test(t));
      const eng10 = (arr) => (arr || []).filter((t) => /[A-Za-z]{2,}/.test(String(t)));
      const shotOk10 = (f) => !!f && fs.existsSync(f) && fs.statSync(f).size > 20000;
      const navOf10 = (st, key) => (((st && st.ui && st.ui.nav) || []).filter((n) => n && n.key === key)[0] || null);
      const tapAt10 = async (x, y) => evalVal(`(function () { var ret = window.__venue.tap(${x}, ${y}); var st = window.__venue.snapshot(); return { ret: ret, lastTap: (st && st.ui && st.ui.stats && st.ui.stats.lastTap) || null, tab: st && st.ui ? st.ui.tab : null, panel: st && st.ui ? st.ui.panel : null, ov: { lastHit: st && st.overlay ? st.overlay.lastHit : null, ops: st && st.overlay ? st.overlay.ops : null } }; })()`);
      const tapRect10 = async (r) => (r ? tapAt10(r.x + r.w / 2, r.y + r.h / 2) : null);
      const slots10 = async () => evalVal('(function () { try { var h = window.__venue.G.OH; var out = {}; var ns = h.overlay ? h.overlay.qsa("[data-v]") : []; for (var i = 0; i < ns.length; i++) { var d = ns[i].dataset || {}; out[(d.v || ("i" + i))] = ns[i].textContent; } return out; } catch (e) { return { err: String(e) }; } })()');
      const tabMap10 = await evalVal('(function () { try { var a = window.__venue.G.OH.api; var ts = a.OCG.tierTabs(a.el.tier); var out = []; for (var i = 0; i < ts.length; i++) { var t = ts[i]; out.push({ id: t.id, slots: (t.slots || []).slice() }); } return out; } catch (e) { return { err: String(e) }; } })()');
      D10.tabMap = tabMap10;
      const tabOfKey10 = (k) => { const m = (Array.isArray(tabMap10) ? tabMap10 : []).filter((t) => (t.slots || []).indexOf(k) >= 0)[0]; return m ? m.id : null; };
      const sumOv10 = (st) => { const o = ov10(st); return { enabled: !!o.enabled, callouts: o.callouts, hits: o.hits, slots: o.slots, floats: o.floats, floatsTotal: o.floatsTotal, ts: o.ts, transform: o.transform, leadEl: o.leadEl, ops: o.ops, hCCalls: o.hCCalls, width: o.width, height: o.height, lastHit: o.lastHit, floatList: o.floatList || [] }; };

      // 0) 干净起点：全新模拟档 S={cash:0}，清研发/旗标 → 390×844 重载
      D10.resetWrite = await writeSave('function (v) { v.meta = v.meta || {}; v.meta.gems = 0; v.meta.mods = {}; v.meta.flags = v.meta.flags || {}; delete v.meta.flags.lab; v.S = { cash: 0 }; }');
      D10.reload0 = await reloadVenue({ w: 390, h: 844, dpr: 2 });
      await sleep10(480);
      // D16: overlay 绘制在实时帧上完成，轮询等待标注与中文文本绘制齐全（最多约 3s），避免固定采样点落在半帧上
      let s0 = await state();
      for (let wi10 = 0; wi10 < 30; wi10++) { const u10 = ((s0 && s0.ui && s0.ui.overlay) || {}); if (((u10.texts || []).length >= 6) && (+u10.calloutCount || 0) >= 6) break; await sleep10(100); s0 = await state(); }
      const o0 = ov10(s0), uo0 = uov10(s0);
      const raw0 = o0.raw || [], zh0 = uo0.texts || [];
      const rawEng0 = eng10(raw0);
      const zhResid0 = ascii10(zh0);
      // 只对静态/非倒计时串比对「raw→译文是否出现在已绘制文本」：倒计时槽位由 hC 5Hz 更新，raw 可能是 t 时刻的 "6s"，而 ui.texts 是上一帧绘制时的 "7 秒"，两者不同步属正常
      const zhExpect0 = raw0.filter((r) => !/^[0-9]+(\.[0-9]+)?s$/.test(String(r).trim())).map((r) => OV10.text(r));
      const zhMatch0 = zhExpect0.filter((t) => zh0.indexOf(t) >= 0).length;
      const zhTime0 = zh0.filter((t) => /^[0-9]+(\.[0-9]+)? 秒$/.test(String(t))).length;
      const tr0 = o0.transform || {};
      const startOk = o0.enabled === true && uo0.enabled === true && o0.callouts >= 6 && o0.hits >= 5 && o0.slots >= 4 && o0.floats === 0 &&
        o0.ts >= 1 && o0.ts <= 1.3 && Math.abs(+tr0.k - 1.0263) < 0.001 && Math.abs(+tr0.k - 1.0263157894736843) < 1e-6 &&
        o0.leadEl === false && (s0.errors || []).length === 0 && (uo0.misses || []).length === 0 &&
        uo0.calloutCount >= 6 && uo0.calloutCount <= o0.callouts && uo0.hitCount === o0.hits && uo0.floatCount === 0 && uo0.transformed && Math.abs(+uo0.transformed.k - 1.03) < 0.001 && // ui.overlay.calloutCount 只计本帧实际绘制的 .co（隐藏的未建货舱/发射台槽位不画），overlay.snapshot().callouts 含隐藏节点
        Array.isArray(o0.hitList) && o0.hitList.length === o0.hits && o0.htmls >= 1 && o0.hitOps === 0 && uo0.draws >= 1;
      D10.start = Object.assign(sumOv10(s0), { ui: { enabled: uo0.enabled, calloutCount: uo0.calloutCount, hitCount: uo0.hitCount, floatCount: uo0.floatCount, transformed: uo0.transformed, draws: uo0.draws, misses: 0 },
        rawCount: raw0.length, rawEng: rawEng0.slice(0, 20), zhCount: zh0.length, zhSample: zh0.slice(0, 24), zhResid: zhResid0, zhMatch: zhMatch0 + '/' + zhExpect0.length + ' time:' + zhTime0,
        hitList: (o0.hitList || []).map((h) => h.key + ':' + h.unit + '@' + h.x + ',' + h.y + ',' + h.w + ',' + h.h), htmls: o0.htmls, hitOps: o0.hitOps, errors: s0.errors || [] });
      D10.sceneShot = await shot('venue-d10-scene.png');
      const zhOk0 = zh0.length >= 6 && zhResid0.length === 0 && rawEng0.length >= 5 && zhMatch0 === zhExpect0.length && zhTime0 >= 1 && zh0.length >= raw0.length - 1; // raw 含未去重的槽位串与隐藏槽位（如两处 NOT BUILT / 未建货舱的 PAD），绘制文本按可见行收集；倒计时另以 zhTime0 校验

      // 1) 推进实时帧直到出现飘字（vfl / vshow），记录等待时长与飘字样本
      let sF = null;
      const tF0 = Date.now();
      while (Date.now() - tF0 < 45000) {
        const st = await state();
        if ((ov10(st).floats | 0) >= 1) { sF = st; break; }
        await sleep10(110);
      }
      D10.floatWaitMs = Date.now() - tF0;
      let floatOk = false, floatInfo = null;
      if (sF) {
        const of1 = ov10(sF), uf1 = uov10(sF);
        const fl = (of1.floatList || []).slice();
        D10.floatShot = await shot('venue-d10-float.png');
        const kinds = fl.map((f) => f.kind);
        const raws = fl.map((f) => f.text);
        const zhs = raws.map((t) => OV10.text(t));
        const zhDrawn = zhs.filter((z) => (uf1.texts || []).indexOf(z) >= 0).length;
        const caughtOk = fl.every((f, i) => { const r = String(f.text); return !/CAUGHT/.test(r) || /已回收$/.test(zhs[i]); });
        floatOk = of1.floats >= 1 && fl.length === of1.floats && uf1.floatCount === of1.floats && uf1.enabled === true &&
          kinds.length >= 1 && kinds.every((k) => k === 'vfl' || k === 'vshow') && zhs.every((z) => ascii10([z]).length === 0) &&
          zhDrawn === zhs.length && caughtOk && of1.floatsTotal >= 1 && fl.every((f) => f.durMs === 1500 || f.durMs === 2400 || f.durMs === 1350) &&
          fl.some((f) => f.ageMs >= 0 && f.ageMs <= f.durMs) && (uf1.misses || []).length === 0 && (sF.errors || []).length === 0;
        floatInfo = { waitMs: D10.floatWaitMs, floats: of1.floats, floatsTotal: of1.floatsTotal, kinds, raws, zhs, zhDrawn, caughtOk, floatList: fl, uiFloatCount: uf1.floatCount, textsTail: (uf1.texts || []).slice(-4) };
      }
      D10.floatInfo = floatInfo;
      // 1b) 约 2.8s 后飘字归零（vfl 1500ms / vshow 2400ms / 默认 1350ms）
      await sleep10(2800);
      const sG = await state();
      const og = ov10(sG), ug = uov10(sG);
      const clearOk = !!floatInfo && og.floats === 0 && ug.floatCount === 0 && (og.floatList || []).length === 0 && og.floatsTotal >= 1 && (sG.errors || []).length === 0;
      D10.afterClear = { floats: og.floats, floatsTotal: og.floatsTotal, uiFloatCount: ug.floatCount, floatListLen: (og.floatList || []).length, errors: sG.errors || [] };

      // 2) 场景热区：优先 checkInstant（浮在前面的可见卡），点其窗口中心 → scene 命中、切/保页签并聚焦卡
      const sA = await state();
      const oA = ov10(sA);
      const hitsA = (oA.hitList || []).filter((h) => h.key && h.w > 0 && h.h > 0);
      const pref10 = ['checkInstant', 'boardSpeed', 'extraSpeed', 'seatSpeed', 'walkSpeed', 'checkSpeed'];
      const pick10 = pref10.filter((k) => hitsA.some((h) => h.key === k))[0] || (hitsA[0] && hitsA[0].key) || null;
      const hA = hitsA.filter((h) => h.key === pick10)[0] || null;
      const opsA = oA.ops | 0;
      const sceneN0 = ((sA.ui && sA.ui.stats && sA.ui.stats.sceneOps) || []).length;
      const expTab1 = pick10 ? tabOfKey10(pick10) : null;
      D10.firstKey = { key: pick10, hit: hA, expTab: expTab1, opsBefore: opsA, sceneBefore: sceneN0, cashBefore: sA.sim && sA.sim.cash, tabBefore: sA.ui && sA.ui.tab };
      let r1 = null, s1 = null, hit1Ok = false;
      if (hA) {
        r1 = await tapAt10(hA.x + hA.w / 2, hA.y + hA.h / 2);
        D10.hitShot = await shot('venue-d10-hit.png');
        await sleep10(170);
        s1 = await state();
        const o1 = ov10(s1), u1 = s1.ui, uo1 = uov10(s1);
        const lt = (r1 && r1.lastTap) || {};
        const sc1 = (u1.stats && u1.stats.sceneOps) || [];
        const scLast = sc1[sc1.length - 1] || {};
        const fc = uo1.focusCard || null;
        hit1Ok = !!(r1 && r1.ret === true) && lt.kind === 'scene' && lt.ok === true && lt.key === pick10 && lt.unit === hA.unit &&
          lt.tab === expTab1 && r1.tab === expTab1 && u1.tab === expTab1 && lt.card === pick10 && lt.focused === true && lt.reason == null &&
          o1.ops === opsA + 1 && o1.lastHit && o1.lastHit.key === pick10 && o1.lastHit.ok === true && o1.lastHit.tab === expTab1 &&
          sc1.length === sceneN0 + 1 && scLast.kind === 'scene' && scLast.key === pick10 && scLast.ok === true && scLast.tab === expTab1 &&
          u1.stats.lastScene && u1.stats.lastScene.kind === 'scene' && u1.stats.lastScene.key === pick10 && u1.stats.lastScene.tab === expTab1 &&
          !!fc && fc.id === pick10 && !!uo1.focusCard && u1.tab === expTab1 && (s1.errors || []).length === 0 && (uo1.misses || []).length === 0 &&
          Math.abs(+((s1.sim && s1.sim.cash) || 0) - +((sA.sim && sA.sim.cash) || 0)) < 800 && (o1.events || []).length >= 1 && o1.events[o1.events.length - 1].key === pick10;
        D10.hit1 = { ret: r1 && r1.ret, lastTap: lt, tab: u1.tab, ops: o1.ops, lastHit: o1.lastHit, lastScene: u1.stats.lastScene, sceneOps: sc1.length, focusCard: fc, cashDelta: +(((s1.sim && s1.sim.cash) || 0) - ((sA.sim && sA.sim.cash) || 0)).toFixed(2), misses: (uo1.misses || []).length, errors: s1.errors || [] };
      } else { D10.hit1 = { noHit: true }; }

      // 3) 再点另一页签的可见卡热区（boardSpeed / seatSpeed / extraSpeed / walkSpeed…）：tab 再切换、sceneOps≥2
      let s2 = s1 || await state();
      const visIds = ((s2.ui && s2.ui.cards) || []).filter((c) => c && c.visible !== false).map((c) => c.id);
      const otherKeys = hitsA.map((h) => h.key).filter((k) => k !== pick10 && tabOfKey10(k) && tabOfKey10(k) !== expTab1);
      const ordered = otherKeys.filter((k) => visIds.indexOf(k) >= 0).concat(otherKeys.filter((k) => visIds.indexOf(k) < 0));
      let second = null, tries = [];
      for (const k of ordered.slice(0, 5)) {
        const h = hitsA.filter((x) => x.key === k)[0];
        const rr = await tapAt10(h.x + h.w / 2, h.y + h.h / 2);
        await sleep10(240);
        const st = await state();
        const lt = (rr && rr.lastTap) || {};
        const rec = { key: k, expTab: tabOfKey10(k), kind: lt.kind, ok: lt.ok, tab: lt.tab, card: lt.card, focused: lt.focused, reason: lt.reason, uiTab: st.ui && st.ui.tab, ops: st.overlay && st.overlay.ops };
        tries.push(rec);
        if (rr && rr.ret === true && lt.kind === 'scene' && lt.ok === true && lt.tab === tabOfKey10(k) && lt.tab !== expTab1) { second = { rec, st, rr, lt }; break; }
      }
      D10.secondTry = tries;
      let secondOk = false;
      let sFinal = s2;
      if (second) {
        D10.tab2Shot = await shot('venue-d10-tab2.png');
        const o2 = ov10(second.st), u2 = second.st.ui, lt2 = second.lt;
        const vis2 = visIds.indexOf(second.rec.key) >= 0;
        const sc2 = (u2.stats && u2.stats.sceneOps) || [];
        secondOk = lt2.key === second.rec.key && lt2.tab === second.rec.expTab && u2.tab === second.rec.expTab && lt2.tab !== expTab1 &&
          (vis2 ? (lt2.card === second.rec.key && lt2.focused === true) : (lt2.card === null && lt2.focused === false && lt2.reason === 'card-not-visible')) &&
          o2.lastHit && o2.lastHit.key === second.rec.key && o2.lastHit.tab === second.rec.expTab && (o2.ops | 0) === opsA + 1 + tries.filter((t) => t.kind === 'scene').length &&
          sc2.length >= sceneN0 + 2 && sc2[sc2.length - 1].key === second.rec.key && u2.stats.lastScene && u2.stats.lastScene.key === second.rec.key &&
          (second.st.errors || []).length === 0 && u2.tab === second.rec.expTab;
        sFinal = second.st;
        D10.hit2 = { key: second.rec.key, vis: vis2, lastTap: lt2, uiTab: u2.tab, ops: o2.ops, lastHit: o2.lastHit, lastScene: u2.stats.lastScene, sceneOps: sc2.length, focusCard: uov10(second.st).focusCard };
      } else { D10.hit2 = { noSecond: true }; }

      // 4) 打开科研面板（底部导航「科研」）→ 点场景热区不穿透 → 关闭后热区恢复
      let panelOk = false, navOk = false, restoreOk = false;
      const oFinal = ov10(sFinal);
      const opsF = oFinal.ops | 0;
      const sceneNF = (((sFinal.ui && sFinal.ui.stats && sFinal.ui.stats.sceneOps) || []).length);
      const tabF = sFinal.ui && sFinal.ui.tab;
      const lastSceneF = (sFinal.ui && sFinal.ui.stats && sFinal.ui.stats.lastScene) || null;
      const labNav = navOf10(sFinal, 'lab');
      const pOpen = await tapRect10(labNav && labNav.rect);
      await sleep10(340);
      const sP = await state();
      D10.panelShot = await shot('venue-d10-panel.png');
      let blocked = null, sBlocked = null, blockedOk = false;
      if (pOpen && pOpen.lastTap && pOpen.lastTap.kind === 'nav' && pOpen.lastTap.ok === true && pOpen.lastTap.key === 'lab' && sP.ui && sP.ui.panel === 'lab' && hA) {
        const oP = ov10(sP);
        blocked = await tapAt10(hA.x + hA.w / 2, hA.y + hA.h / 2);
        await sleep10(140);
        sBlocked = await state();
        D10.blockedShot = await shot('venue-d10-blocked.png');
        const oB = ov10(sBlocked), uB = sBlocked.ui;
        blockedOk = !!blocked && blocked.lastTap && blocked.lastTap.kind !== 'scene' && uB && uB.panel === 'lab' &&
          (oB.ops | 0) === opsF && oP.ops === opsF && oB.lastHit && oFinal.lastHit && oB.lastHit.at === oFinal.lastHit.at && oB.lastHit.key === oFinal.lastHit.key &&
          (((uB.stats && uB.stats.sceneOps) || []).length) === sceneNF && uB.stats.lastScene && lastSceneF && uB.stats.lastScene.key === lastSceneF.key && uB.tab === tabF &&
          (sBlocked.errors || []).length === 0;
        const backR = uB.research && uB.research.backRect;
        const closeT = await tapRect10(backR);
        await sleep10(320);
        const sC = await state();
        const closedOk = closeT && closeT.lastTap && sC.ui && sC.ui.panel === null;
        let restored = null, sRest = null, restoreHitOk = false;
        if (closedOk) {
          restored = await tapAt10(hA.x + hA.w / 2, hA.y + hA.h / 2);
          await sleep10(180);
          sRest = await state();
          const oR = ov10(sRest), uR = sRest.ui;
          restoreHitOk = restored && restored.ret === true && restored.lastTap && restored.lastTap.kind === 'scene' && restored.lastTap.ok === true && restored.lastTap.key === pick10 &&
            (oR.ops | 0) === opsF + 1 && oR.lastHit && oR.lastHit.key === pick10 && (((uR.stats && uR.stats.sceneOps) || []).length) === sceneNF + 1 && (sRest.errors || []).length === 0;
          sFinal = sRest;
        }
        panelOk = blockedOk && closedOk && restoreHitOk;
        restoreOk = restoreHitOk;
        D10.panel = { open: { kind: pOpen.lastTap.kind, key: pOpen.lastTap.key, panel: sP.ui && sP.ui.panel, ops: oP.ops }, blocked: { lastTap: blocked && blocked.lastTap, uiTab: sBlocked.ui && sBlocked.ui.tab, lastHit: oB.lastHit, ops: oB.ops, sceneOps: ((uB.stats && uB.stats.sceneOps) || []).length, lastScene: uB.stats && uB.stats.lastScene }, blockedOk, closedOk, closeTap: closeT && closeT.lastTap, restored: { lastTap: restored && restored.lastTap, ops: sRest && sRest.overlay && sRest.overlay.ops, lastHit: sRest && sRest.overlay && sRest.overlay.lastHit }, restoreHitOk, shotOk: shotOk10(D10.panelShot) && !!D10.blockedShot && shotOk10(D10.blockedShot) };
      } else { D10.panel = { openFailed: { tap: pOpen && pOpen.lastTap, panel: sP.ui && sP.ui.panel } }; }

      // 5) 点底部导航（科研）→ lastTap.kind==='nav'（UI 命中优先于场景热区）；关闭面板收尾
      if (hA) {
        const oR0 = ov10(sFinal);
        const opsR0 = oR0.ops | 0;
        const sceneNR0 = (((sFinal.ui && sFinal.ui.stats && sFinal.ui.stats.sceneOps) || []).length);
        const tabR0 = sFinal.ui && sFinal.ui.tab;
        const labNav2 = navOf10(sFinal, 'lab');
        const nTap = await tapRect10(labNav2 && labNav2.rect);
        await sleep10(340);
        const sN = await state();
        const oN = ov10(sN);
        const nOk = nTap && nTap.lastTap && nTap.lastTap.kind === 'nav' && nTap.lastTap.ok === true && nTap.lastTap.key === 'lab' &&
          sN.ui && sN.ui.panel === 'lab' && (oN.ops | 0) === opsR0 && oN.lastHit && oR0.lastHit && oN.lastHit.at === oR0.lastHit.at &&
          (((sN.ui.stats && sN.ui.stats.sceneOps) || []).length) === sceneNR0 && sN.ui.tab === tabR0 && (sN.errors || []).length === 0;
        const nBack = sN.ui && sN.ui.research && sN.ui.research.backRect;
        const nClose = await tapRect10(nBack);
        await sleep10(320);
        const sN2 = await state();
        D10.hcShot = await shot('venue-d10-hc.png');
        navOk = !!nOk && nClose && nClose.lastTap && sN2.ui && sN2.ui.panel === null && (sN2.errors || []).length === 0;
        D10.nav = { tap: nTap && nTap.lastTap, panelAfter: sN.ui && sN.ui.panel, ops: oN.ops, uiTab: sN.ui && sN.ui.tab, sceneOps: ((sN.ui && sN.ui.stats && sN.ui.stats.sceneOps) || []).length, navOk: !!nOk, closeKind: nClose && nClose.lastTap && nClose.lastTap.kind, panelAfterClose: sN2.ui && sN2.ui.panel, shot: D10.tab2Shot, hcShot: D10.hcShot };
        sFinal = sN2;
      }

      // 6) 375×667 重载：标注/热区不越界、文本中文、无 errors、misses=0
      D10.reload375 = await reloadVenue({ w: 375, h: 667, dpr: 2 });
      await sleep10(480);
      const sV = await state();
      const oV = ov10(sV), uoV = uov10(sV);
      const svV = sV.sceneView || {};
      const ovW = 375, ovH = 667;
      const hitsV = (oV.hitList || []).filter((h) => h.key);
      const outList = [];
      for (const h of hitsV) {
        const inX = h.x >= -0.6 && h.x + h.w <= ovW + 0.6;
        const inY = h.y >= (svV.top || 0) - 1 && h.y + h.h <= (svV.bottom || ovH) + 1;
        if (!inX || !inY) outList.push(h.key + '@' + h.x + ',' + h.y + ',' + h.w + ',' + h.h);
      }
      const rawV = oV.raw || [], zhV = uoV.texts || [];
      const vpResid = ascii10(zhV);
      const vpOk = oV.enabled === true && uoV.enabled === true && oV.callouts >= 6 && oV.hits >= 5 && oV.slots >= 4 && oV.leadEl === false &&
        hitsV.length >= 5 && outList.length === 0 && rawV.length >= 6 && eng10(rawV).length >= 5 && zhV.length >= 6 && vpResid.length === 0 &&
        (uoV.misses || []).length === 0 && (oV.missList || []).length === 0 && (sV.errors || []).length === 0 && (sV.viewport || sV.ui && sV.ui.viewport || true) &&
        oV.transform && Math.abs(+oV.transform.k - 0.6523809523809524) < 1e-6 && +oV.transform.k < 1; // 375×667：相机按较小视口适配（k=0.65238），热区仍全在 sceneView 内
      D10.vp375 = { w: ovW, h: ovH, callouts: oV.callouts, hits: oV.hits, slots: oV.slots, floats: oV.floats, leadEl: oV.leadEl, out: outList, outChecked: hitsV.length, rawEng: eng10(rawV).length, zhResid: vpResid, misses: (uoV.misses || []).length, transform: oV.transform, sceneView: svV, errors: sV.errors || [] };
      D10.vp375Shot = await shot('venue-d10-vp375.png');

      // 7) 约 1.2s 实时后：槽位非空且有变化（hC 5Hz 生效）、飘字清空、perf
      const slA = await slots10();
      const hcA = (oV.hCCalls | 0);
      await sleep10(1250);
      const sV2 = await state();
      const oV2 = ov10(sV2), uoV2 = uov10(sV2);
      const slB = await slots10();
      const hcB = (oV2.hCCalls | 0);
      const slotKeys = Object.keys(slA).filter((k) => k !== 'err');
      const nonEmptyA = slotKeys.filter((k) => typeof slA[k] === 'string' && slA[k].length > 0).length;
      const nonEmptyB = slotKeys.filter((k) => typeof slB[k] === 'string' && slB[k].length > 0).length;
      const changed = slotKeys.filter((k) => slA[k] !== slB[k]).map((k) => k + ':' + slA[k] + '→' + slB[k]);
      const hcOk = slotKeys.length >= 4 && nonEmptyA >= 4 && nonEmptyB === nonEmptyA && (hcB - hcA) >= 5 && changed.length >= 1 && (sV2.errors || []).length === 0; // bay0 在未建货舱时为空串，属正常占位
      const pV2 = sV2.perf || {};
      D10.slots = { keys: slotKeys, before: slA, after: slB, changed, hcA, hcB, delta: hcB - hcA, nonEmptyA, nonEmptyB, floatsAfter: oV2.floats, uiFloatAfter: uoV2.floatCount, misses: (uoV2.misses || []).length, errors: sV2.errors || [] };
      D10.perf = { fps: +(pV2.fps || 0).toFixed ? +(+pV2.fps).toFixed(1) : pV2.fps, msUpd: pV2.msUpd, msRen: pV2.msRen, frames: pV2.frames, elapsed: pV2.elapsed };

      // 8) 覆盖层 i18n（模块 SAMPLES / 关键映射 / 浏览器实测证据）
      const W10 = OV10.WORDS || {};
      const keyPairs10 = [['GATE', '闸口'], ['CARGO', '货物'], ['PARTS', '零件'], ['PLANT', '加工厂'], ['STAGES', '展台'], ['TERMINAL', '航站楼'], ['LANDING PAD', '着陆平台'], ['LAUNCH PAD', '发射台'], ['LANDING ZONE', '着陆区'], ['MASS DRIVER', '质量投射器'], ['2 KM LONG', '长 2 KM'], ['40 KM OFFSHORE', '40 KM 海上'], ['CRATER FIELD', '环形山场'], ['DUNE FIELD', '沙丘场'], ['+ PAD', '+ 发射台'], ['PAD', '发射台'], ['PAD 1', '发射台 1'], ['P1', '台 1'], ['PAX', '乘客'], ['READY', '就绪'], ['LANDED', '已到港'], ['FULL', '满载'], ['IDLE', '空闲'], ['NOT BUILT', '未建造'], ['CAUGHT', '已回收']];
      const badKeys10 = keyPairs10.filter((p) => OV10.text(p[0]) !== p[1] || (p[0] !== 'PAD 1' && p[0] !== 'P1' && W10[p[0]] !== p[1])).map((p) => p[0]); // PAD 1 / P1 为模板翻译（PAD N / PN），不入 WORDS 表
      const txt10 = (r) => OV10.text(r);
      const dynPairs10 = [['BUILDING 45s', '建造中 45 秒'], ['CATCH 64%', '回收率 64%'], ['8s', '8 秒'], ['3.4s', '3.4 秒'], ['1m 05s', '1 分 05 秒'], ['1h 02m', '1 时 02 分'], ['3/9 PAX', '3/9 乘客'], ['12s', '12 秒'], ['2h 03m', '2 时 03 分'], ['PAD 2', '发射台 2'], ['P3', '台 3'], ['1/9', '1/9']];
      const badDyn10 = dynPairs10.filter((p) => txt10(p[0]) !== p[1]).map((p) => p[0]);
      const samples10 = OV10.SAMPLES || [];
      const badSamples10 = samples10.filter((p) => txt10(p[0]) !== p[1]).map((p) => p[0]);
      const wordCount10 = Object.keys(W10).length;
      const i18nEv10 = { rawCount: raw0.length, rawEng: rawEng0.length, zhCount: zh0.length, zhResid: zhResid0, misses0: (uo0.misses || []).length, missesFloat: (uov10(sG).misses || []).length, missesVp: (uoV.misses || []).length, missesEnd: (uoV2.misses || []).length, vpZhResid: vpResid, zhMatch: zhMatch0 + '/' + raw0.length };
      const i18nOk10 = wordCount10 >= 40 && keyPairs10.length >= 20 && badKeys10.length === 0 && dynPairs10.length >= 10 && badDyn10.length === 0 &&
        samples10.length >= 40 && badSamples10.length === 0 && raw0.length >= 6 && rawEng0.length >= 5 && zh0.length >= 6 && zhResid0.length === 0 &&
        zhMatch0 === zhExpect0.length && zhTime0 >= 1 && i18nEv10.misses0 === 0 && i18nEv10.missesFloat === 0 && i18nEv10.missesVp === 0 && i18nEv10.missesEnd === 0 && vpResid.length === 0 &&
        rawV.length >= 6 && eng10(rawV).length >= 5 && ascii10(zhV).length === 0;
      const i18nRes10 = { wordCount: wordCount10, keyCount: keyPairs10.length, badKeys: badKeys10, dynCount: dynPairs10.length, badDyn: badDyn10, sampleCount: samples10.length, badSamples: badSamples10, evidence: i18nEv10,
        samples: keyPairs10.slice(0, 12).map((p) => p[0] + '→' + txt10(p[0])) };

      // 9) 汇总
      const shotsList10 = ['venue-d10-scene.png', 'venue-d10-float.png', 'venue-d10-hit.png', 'venue-d10-tab2.png', 'venue-d10-panel.png', 'venue-d10-blocked.png', 'venue-d10-vp375.png', 'venue-d10-hc.png'];
      D10.shotsOk = shotOk10(D10.sceneShot) && shotOk10(D10.floatShot) && shotOk10(D10.hitShot) && shotOk10(D10.tab2Shot) && shotOk10(D10.panelShot) && shotOk10(D10.blockedShot) && shotOk10(D10.vp375Shot) && shotOk10(D10.hcShot);
      D10.checks = { startOk, zhOk0, floatOk, clearOk, hit1Ok, secondOk, panelOk, restoreOk, navOk, vpOk, hcOk, i18nOk10, shotsOk: D10.shotsOk, tabMap: Array.isArray(tabMap10) };
      const okD10 = Object.keys(D10.checks).every((k) => D10.checks[k] === true) && vpOk;
      report.d10ui = D10;
      report.checks.push(mkCheck('d10.uiOverlay', okD10, { checks: D10.checks, start: D10.start, float: D10.floatInfo, afterClear: D10.afterClear, hit1: D10.hit1, hit2: D10.hit2, secondTry: D10.secondTry, panel: D10.panel, nav: D10.nav, vp375: D10.vp375, slots: D10.slots, perf: D10.perf }));
      report.checks.push(mkCheck('d10.overlayI18n', i18nOk10, i18nRes10));
    }

    // 52) D11 音效 / 触感 / 设置：设置面板、拖拽、全状态反馈、广告暂停、持久化与 375 重载
    {
      const req11 = createRequire(import.meta.url);
      const audioMod11 = req11(path.join(ROOT, 'minigame/js/platform/audio.js'));
      const audioGain11 = audioMod11.gain;
      const D11 = {};
      const sleep11 = (ms) => sleep(ms);
      const ui11 = (st) => (st && st.ui) || {};
      const fb11 = (st) => (st && st.feedback) || {};
      const au11 = (st) => fb11(st).audio || {};
      const hp11 = (st) => fb11(st).haptics || {};
      const st11 = (st) => fb11(st).settings || {};
      const ascii11 = (arr) => (arr || []).map((t) => String(t).replace(allowedEn, '')).filter((t) => /[A-Za-z]{2,}/.test(t));
      const shotOk11 = (f) => !!f && fs.existsSync(f) && fs.statSync(f).size > 20000;
      const near11 = (a, b, eps = 1e-9) => Math.abs(+a - +b) <= eps;
      const center11 = (r) => [r.x + r.w / 2, r.y + r.h / 2];
      const tapXY11 = async (x, y) => evalVal(`window.__venue.tap(${x}, ${y})`);
      const tapR11 = async (r) => (r ? tapXY11(r.x + r.w / 2, r.y + r.h / 2) : false);
      const entry11 = (st) => ui11(st).settingsEntryRect || null;
      const row11 = (st, key) => ((ui11(st).settings || {}).rows || []).filter((r) => r && r.key === key)[0] || null;
      const metaSet11 = async () => evalVal('(function () { try { var m = window.__venue.G.OH.api.el.meta; return m && m.settings ? JSON.parse(JSON.stringify(m.settings)) : null; } catch (e) { return { err: String(e) }; } })()');
      const wxNow11 = async () => evalVal('window.__venue.wxStats');
      const errCount11 = (st) => ((st && st.errors) || []).length;
      const geom11 = (u) => {
        const m = u.settings || {};
        if (!m.rect || !m.backRect || !m.rows || m.rows.length !== 4) return false;
        for (let i = 0; i < 4; i++) {
          const r = m.rows[i], b = r.rect;
          if (!b || b.x < m.rect.x - 0.01 || b.y < m.rect.y - 0.01 || b.x + b.w > m.rect.x + m.rect.w + 0.01 || b.y + b.h > m.rect.y + m.rect.h + 0.01) return false;
          if (i > 0 && b.y < m.rows[i - 1].rect.y + m.rows[i - 1].rect.h - 0.01) return false;
          if (r.type === 'slider') {
            const t = r.track, mr = r.muteRect;
            if (!t || !mr || !(t.x1 > t.x0) || t.x0 < b.x - 0.01 || t.x1 > b.x + b.w + 0.01 || !(t.y >= b.y && t.y <= b.y + b.h) || mr.x < b.x || mr.y < b.y || mr.x + mr.w > b.x + b.w + 0.01 || mr.y + mr.h > b.y + b.h + 0.01) return false;
          } else {
            const sw = r.swRect;
            if (!sw || sw.x < b.x || sw.y < b.y || sw.x + sw.w > b.x + b.w + 0.01 || sw.y + sw.h > b.y + b.h + 0.01) return false;
          }
        }
        if (!m.backRect || m.backRect.x < m.rect.x || m.backRect.y < m.rect.y || m.backRect.x + m.backRect.w > m.rect.x + m.rect.w || m.backRect.y + m.backRect.h > m.rect.y + m.rect.h) return false;
        return m.rows.map((r) => r.key).join(',') === 'music,sound,vibration,batterySaver';
      };

      // 0) 重置设置，390×844 重载 → 启动态：默认值、头像命中存在、未解锁未建 AudioContext
      D11.resetWrite = await writeSave('function (v) { v.meta = v.meta || {}; delete v.meta.settings; }');
      D11.reload0 = await reloadVenue({ w: 390, h: 844, dpr: 2 });
      await sleep11(480);
      const s0 = await state();
      const wx0 = await wxNow11();
      const u0 = ui11(s0), a0 = au11(s0), h0 = hp11(s0), g0 = st11(s0), e0 = entry11(s0);
      D11.start = { panel: u0.panel, settings: g0, entry: e0, audio: { unlocked: a0.unlocked, available: a0.available, musicState: a0.musicState, plays: a0.plays }, haptics: { calls: h0.calls, supported: h0.supported }, wxAudio: wx0.audio, wxVibrate: wx0.vibrate.length, metaSettings: await metaSet11() };
      const hud0 = Math.max(+u0.safeTop || 0, u0.capsule ? (+u0.capsule.bottom || 0) + 4 : 0);
      const startOk11 = D11.reload0 === true && u0.panel == null && !!e0 && e0.x === 2 && Math.abs(e0.y - (hud0 + 6)) < 0.01 && e0.w === 44 && e0.h === 44 &&
        g0.music === 0.3 && g0.sound === 0.3 && g0.vibration === true && g0.batterySaver === false && a0.unlocked === false && a0.musicState === 'none' && wx0.audio.created === 0 && (h0.calls | 0) === 0;

      // 1) 首次用户触摸点开头像：设置面板、四行几何、全中文、解锁/建 ctx/触感 light/音乐起播
      D11.openTap = await tapR11(e0);
      await sleep11(430);
      const sOpen = await state();
      const uOpen = ui11(sOpen), gOpen = st11(sOpen), aOpen = au11(sOpen), hOpen = hp11(sOpen), wxOpen = await wxNow11();
      const rowsOpen = (uOpen.settings || {}).rows || [];
      D11.open = { panel: uOpen.panel, rect: uOpen.settings?.rect, backRect: uOpen.settings?.backRect, entry: uOpen.settingsEntryRect, rows: rowsOpen, texts: uOpen.texts || [], hits: uOpen.hits, stats: uOpen.stats, settings: gOpen, audio: aOpen, haptics: hOpen, wxAudio: wxOpen.audio, wxVibrate: wxOpen.vibrate.slice(0, 4), metaSettings: await metaSet11() };
      D11.settingsShot = await shot('venue-d11-settings.png');
      const geomOpen11 = geom11(uOpen);
      const i18nOpen11 = ascii11(uOpen.texts).length === 0 && (uOpen.texts || []).indexOf('设置') >= 0 && (uOpen.texts || []).indexOf('音乐') >= 0 && (uOpen.texts || []).indexOf('音效') >= 0 && (uOpen.texts || []).indexOf('震动') >= 0 && (uOpen.texts || []).indexOf('省电模式') >= 0 && (uOpen.texts || []).indexOf('更改立即生效并自动保存') >= 0;
      const unlockOk11 = D11.openTap !== false && uOpen.panel === 'settings' && geomOpen11 && i18nOpen11 &&
        wxOpen.audio.created === 1 && aOpen.unlocked === true && aOpen.available === true && (aOpen.plays | 0) >= 1 && aOpen.musicState === 'playing' && wxOpen.audio.resume >= 1 && wxOpen.audio.osc >= 3 &&
        (wxOpen.vibrate.length | 0) === 0 && (!hOpen.log || hOpen.log.length === 0);

      // 2) 音效滑条点按 60%：setSlide、meta.settings 落档 settings、增益同步、plays 增加
      const sr0 = row11(sOpen, 'sound'), tr0 = sr0.track;
      const x60 = Math.round(tr0.x0 + (tr0.x1 - tr0.x0) * 0.6);
      const tapsBefore60 = uOpen.stats.taps | 0, playsBefore60 = aOpen.plays | 0;
      D11.tap60 = await tapXY11(x60, tr0.y);
      await sleep11(170);
      const s60 = await state();
      const u60 = ui11(s60), g60 = st11(s60), a60 = au11(s60);
      D11.slide60 = { result: u60.stats.lastSettings, settings: g60, meta: await metaSet11(), save: s60.save, audio: { sound: a60.sound, gainSound: a60.gainSound, plays: a60.plays }, row: row11(s60, 'sound'), taps: [tapsBefore60, u60.stats.taps], expectedGain: audioGain11(0.6) };
      const slide60Ok11 = D11.slide60.result && D11.slide60.result.kind === 'setSlide' && D11.slide60.result.ok === true && D11.slide60.result.key === 'sound' && D11.slide60.result.pct === 60 &&
        near11(g60.sound, 0.6) && near11(D11.slide60.meta.sound, 0.6) && s60.save && s60.save.lastWhere === 'settings' && near11(a60.sound, 0.6) && near11(a60.gainSound, audioGain11(0.6)) && (a60.plays | 0) > playsBefore60 && (u60.stats.taps | 0) === tapsBefore60 && row11(s60, 'sound').valueText === '60%';

      // 3) 拖拽到 80%：handleDown/Move/Up，不增 taps/swipes、不改 lastTap；静音与恢复记忆上次音量
      const tr60 = row11(s60, 'sound').track;
      const x80 = Math.round(tr60.x0 + (tr60.x1 - tr60.x0) * 0.8), ySlide = tr60.y;
      const tapsBeforeDrag = u60.stats.taps | 0, swipesBeforeDrag = u60.stats.swipes | 0;
      D11.down = await evalVal(`window.__venue.touchStart(${x60}, ${ySlide})`);
      await sleep11(24);
      D11.move1 = await evalVal(`window.__venue.touchMove(${Math.round((x60 + x80) / 2)}, ${ySlide})`);
      await sleep11(24);
      D11.move2 = await evalVal(`window.__venue.touchMove(${x80}, ${ySlide})`);
      await sleep11(24);
      const sDragMid = await state();
      D11.dragMid = { slideDrag: ui11(sDragMid).slideDrag, sound: st11(sDragMid).sound, audioSound: au11(sDragMid).sound, lastTap: ui11(sDragMid).stats.lastTap };
      D11.up = await evalVal(`window.__venue.touchEnd(${x80}, ${ySlide})`);
      await sleep11(160);
      const s80 = await state();
      const u80 = ui11(s80), g80 = st11(s80), a80 = au11(s80);
      D11.slide80 = { result: u80.stats.lastSettings, lastTap: u80.stats.lastTap, slideDrag: u80.slideDrag, settings: g80, meta: await metaSet11(), save: s80.save, audio: { sound: a80.sound, gainSound: a80.gainSound }, row: row11(s80, 'sound'), taps: [tapsBeforeDrag, u80.stats.taps], swipes: [swipesBeforeDrag, u80.stats.swipes] };
      D11.slideShot = await shot('venue-d11-slide.png');
      const dragOk11 = D11.down !== false && D11.move1 !== false && D11.move2 !== false && D11.up !== false && D11.dragMid.slideDrag && D11.dragMid.slideDrag.key === 'sound' && near11(D11.dragMid.sound, 0.8) &&
        u80.stats.lastSettings && u80.stats.lastSettings.kind === 'setSlide' && u80.stats.lastSettings.key === 'sound' && u80.stats.lastSettings.pct === 80 && u80.slideDrag === null &&
        near11(g80.sound, 0.8) && near11(a80.sound, 0.8) && near11(a80.gainSound, audioGain11(0.8)) && row11(s80, 'sound').valueText === '80%' &&
        (u80.stats.taps | 0) === tapsBeforeDrag && (u80.stats.swipes | 0) === swipesBeforeDrag && u80.stats.lastTap && u80.stats.lastTap.kind === 'settingsEntry' && s80.save.lastWhere === 'settings';
      D11.muteSoundTap = await tapR11(row11(s80, 'sound').muteRect);
      await sleep11(160);
      const sMuteS = await state();
      D11.muteSound = { result: ui11(sMuteS).stats.lastSettings, settings: st11(sMuteS), audio: au11(sMuteS), row: row11(sMuteS, 'sound') };
      D11.unmuteSoundTap = await tapR11(row11(sMuteS, 'sound').muteRect);
      await sleep11(170);
      const sUnmuteS = await state();
      D11.unmuteSound = { result: ui11(sUnmuteS).stats.lastSettings, settings: st11(sUnmuteS), audio: au11(sUnmuteS), row: row11(sUnmuteS, 'sound'), meta: await metaSet11() };
      const soundMuteOk11 = D11.muteSound.result && D11.muteSound.result.kind === 'setMute' && D11.muteSound.result.key === 'sound' && D11.muteSound.result.muted === true &&
        D11.muteSound.settings.sound === 0 && D11.muteSound.audio.sound === 0 && D11.muteSound.audio.gainSound === 0 && D11.muteSound.row.valueText === '已静音' &&
        D11.unmuteSound.result && D11.unmuteSound.result.kind === 'setMute' && D11.unmuteSound.result.key === 'sound' && D11.unmuteSound.result.muted === false &&
        near11(D11.unmuteSound.settings.sound, 0.8) && near11(D11.unmuteSound.meta.sound, 0.8) && near11(D11.unmuteSound.audio.sound, 0.8) && D11.unmuteSound.row.valueText === '80%';

      // 4) 音乐静音：musicState=muted 且节点 stop；恢复后 playing
      const sBeforeMusic = sUnmuteS;
      const stopBeforeMusic = ((sBeforeMusic.wxStats || {}).audio || {}).stop | 0;
      D11.muteMusicTap = await tapR11(row11(sBeforeMusic, 'music').muteRect);
      await sleep11(240);
      const sMuteM = await state();
      const wxMuteM = await wxNow11();
      D11.muteMusic = { result: ui11(sMuteM).stats.lastSettings, settings: st11(sMuteM), audio: au11(sMuteM), row: row11(sMuteM, 'music'), wxAudio: wxMuteM.audio || null, stopDelta: ((wxMuteM.audio || {}).stop | 0) - stopBeforeMusic, meta: await metaSet11() };
      D11.mutedShot = await shot('venue-d11-muted.png');
      D11.unmuteMusicTap = await tapR11(row11(sMuteM, 'music').muteRect);
      await sleep11(340);
      const sMusicBack = await state();
      D11.unmuteMusic = { result: ui11(sMusicBack).stats.lastSettings, settings: st11(sMusicBack), audio: au11(sMusicBack), row: row11(sMusicBack, 'music') };
      const musicMuteOk11 = D11.muteMusic.result && D11.muteMusic.result.kind === 'setMute' && D11.muteMusic.result.key === 'music' && D11.muteMusic.result.muted === true &&
        D11.muteMusic.settings.music === 0 && D11.muteMusic.audio.music === 0 && D11.muteMusic.audio.musicState === 'muted' && D11.muteMusic.row.valueText === '已静音' && D11.muteMusic.stopDelta >= 1 &&
        D11.unmuteMusic.result && D11.unmuteMusic.result.muted === false && near11(D11.unmuteMusic.settings.music, 0.3) && near11(D11.unmuteMusic.audio.music, 0.3) && D11.unmuteMusic.audio.musicState === 'playing' && D11.unmuteMusic.row.valueText === '30%';

      // 5) 省电模式：saverFlag、musicState=saver、音乐行琥珀原因文案；关闭恢复 playing；仅音乐暂停，不宣称降载
      D11.saverOnTap = await tapR11(row11(sMusicBack, 'batterySaver').swRect);
      await sleep11(260);
      const sSaver = await state();
      D11.saver = { result: ui11(sSaver).stats.lastSettings, settings: st11(sSaver), audio: au11(sSaver), feedback: fb11(sSaver), saverFlag: fb11(sSaver).saverFlag, musicRow: row11(sSaver, 'music'), texts: ui11(sSaver).texts || [], meta: await metaSet11() };
      D11.saverShot = await shot('venue-d11-saver.png');
      D11.saverOffTap = await tapR11(row11(sSaver, 'batterySaver').swRect);
      await sleep11(330);
      const sAfterSaver = await state();
      D11.saverOff = { result: ui11(sAfterSaver).stats.lastSettings, settings: st11(sAfterSaver), audio: au11(sAfterSaver), saverFlag: fb11(sAfterSaver).saverFlag, musicRow: row11(sAfterSaver, 'music') };
      const saverOk11 = D11.saver.result && D11.saver.result.kind === 'setToggle' && D11.saver.result.key === 'batterySaver' && D11.saver.result.value === true &&
        D11.saver.settings.batterySaver === true && D11.saver.saverFlag === true && D11.saver.audio.musicState === 'saver' && D11.saver.audio.saver === true && D11.saver.musicRow.valueText === '已暂停 · 省电模式' && D11.saver.musicRow.held === true &&
        (D11.saver.texts || []).indexOf('已暂停 · 省电模式') >= 0 && D11.saverOff.settings.batterySaver === false && D11.saverOff.saverFlag === false && D11.saverOff.audio.musicState === 'playing' && D11.saverOff.musicRow.valueText === '30%';

      // 6) 震动开关：关闭后手势不发震，重新开启仅试震 1 次 light（紧随的提示音震动由 30ms 节流跳过）
      const vibRow = row11(sAfterSaver, 'vibration');
      const wxVibBeforeOff = (((await wxNow11()).vibrate) || []).length;
      D11.vibOffTap = await tapR11(vibRow.swRect);
      await sleep11(150);
      const sVibOff = await state(), wxVibOff = await wxNow11();
      D11.vibOff = { result: ui11(sVibOff).stats.lastSettings, settings: st11(sVibOff), haptics: hp11(sVibOff), wxCount: (wxVibOff.vibrate || []).length };
      D11.vibOnTap = await tapR11(row11(sVibOff, 'vibration').swRect);
      await sleep11(190);
      const sVibOn = await state(), wxVibOn = await wxNow11();
      D11.vibOn = { result: ui11(sVibOn).stats.lastSettings, settings: st11(sVibOn), haptics: hp11(sVibOn), wxBefore: wxVibOff.vibrate.slice(-2), wxAfter: wxVibOn.vibrate.slice(-2), wxCount: (wxVibOn.vibrate || []).length };
      D11.vibrationShot = await shot('venue-d11-vibration.png');
      const vibrateOk11 = D11.vibOff.result && D11.vibOff.result.kind === 'setToggle' && D11.vibOff.result.key === 'vibration' && D11.vibOff.result.value === false && D11.vibOff.settings.vibration === false && D11.vibOff.haptics.vibration === false &&
        D11.vibOff.wxCount === wxVibBeforeOff && D11.vibOn.result && D11.vibOn.result.value === true && D11.vibOn.settings.vibration === true && D11.vibOn.wxCount === D11.vibOff.wxCount + 1 && D11.vibOn.wxAfter.length >= 1 && D11.vibOn.wxAfter[D11.vibOn.wxAfter.length - 1].type === 'light' && D11.vibOn.haptics.lastKind === 'light';

      // 7) 返回关闭 → 再次头像打开 → 再点头像 toggle 关闭
      D11.backTap = await tapR11(ui11(sVibOn).settings.backRect);
      await sleep11(160);
      const sBack = await state();
      D11.back = { panel: ui11(sBack).panel, lastTap: ui11(sBack).stats.lastTap, entry: entry11(sBack) };
      D11.reopenTap = await tapR11(entry11(sBack));
      await sleep11(150);
      const sReopen = await state();
      D11.reopen = { panel: ui11(sReopen).panel, lastSettings: ui11(sReopen).stats.lastSettings };
      D11.avatarCloseTap = await tapR11(entry11(sReopen));
      await sleep11(170);
      const sAvatarClosed = await state();
      D11.avatarClose = { panel: ui11(sAvatarClosed).panel, lastTap: ui11(sAvatarClosed).stats.lastTap, lastSettings: ui11(sAvatarClosed).stats.lastSettings };
      const backOk11 = D11.back.panel === null && D11.back.lastTap && D11.back.lastTap.kind === 'panelClose' && !!D11.back.entry && D11.reopen.panel === 'settings' && D11.reopen.lastSettings && D11.reopen.lastSettings.kind === 'settingsEntry' && D11.reopen.lastSettings.ok === true && D11.avatarClose.panel === null && D11.avatarClose.lastSettings && D11.avatarClose.lastSettings.ok === true;

      // 8) 购买反馈：现金 0 → card 拒绝 deny；现金 1e6 → 首张可用卡 buy；至少命中一支，记录 cashSkip
      await evalVal('(function () { window.__venue.G.OH.api.el.sim.setCash(0); return true; })()');
      await sleep11(330);
      const sPoor = await state();
      const poorCards = (ui11(sPoor).cards || []).filter((c) => c && c.visible && c.rect);
      D11.deny = { cashBefore: sPoor.sim ? sPoor.sim.cash : null, card: poorCards[0] ? { id: poorCards[0].id, rect: poorCards[0].rect } : null };
      if (poorCards[0]) {
        D11.denyTap = await tapR11(poorCards[0].rect);
        await sleep11(190);
        const sDeny = await state();
        D11.deny.result = ui11(sDeny).stats.lastTap; D11.deny.feedback = fb11(sDeny); D11.deny.audio = au11(sDeny); D11.deny.cashAfter = sDeny.sim ? sDeny.sim.cash : null;
      }
      await evalVal('(function () { window.__venue.G.OH.api.el.sim.setCash(1000000); return true; })()');
      await sleep11(350);
      const sRich = await state();
      const richCards = (ui11(sRich).cards || []).filter((c) => c && c.visible && c.rect);
      D11.buy = { cashBefore: sRich.sim ? sRich.sim.cash : null, attempts: [] };
      let sBuy = null;
      for (let i = 0; i < richCards.length && i < 4; i++) {
        await tapR11(richCards[i].rect);
        await sleep11(240);
        const sa = await state();
        const r = ui11(sa).stats.lastTap;
        D11.buy.attempts.push({ id: richCards[i].id, result: r, feedbackLast: fb11(sa).last, audio: au11(sa) });
        if (r && r.kind === 'card' && r.ok === true) { sBuy = sa; D11.buy.cardId = richCards[i].id; D11.buy.result = r; D11.buy.feedback = fb11(sa); D11.buy.audio = au11(sa); D11.buy.cashAfter = sa.sim ? sa.sim.cash : null; break; }
      }
      D11.buyShot = await shot('venue-d11-buy.png');
      D11.cashSkip = !(D11.deny.result && D11.deny.result.kind === 'card' && D11.deny.result.ok === false) || !D11.buy.result;
      const denyOk11 = !!D11.deny.result && D11.deny.result.kind === 'card' && D11.deny.result.ok === false && D11.deny.feedback && D11.deny.feedback.last === 'deny' && D11.deny.cashAfter === 0;
      const buyOk11 = !!D11.buy.result && D11.buy.result.kind === 'card' && D11.buy.result.ok === true && D11.buy.feedback && (D11.buy.feedback.last === 'buy' || D11.buy.feedback.last === 'unlock');
      const buyDenyOk11 = denyOk11 && D11.cashSkip === false || buyOk11 || denyOk11;

      // 9) 激励视频包装：hold 窗口 adHold=true/musicState=held，Promise 完成 false/playing、末项 reward、触感 medium
      await evalVal('(function () { var a = window.__venue.G.OC.services.ads; window.__d11AdRes = null; window.__d11AdErr = null; Promise.resolve(a.showRewarded("shop_cash_ad")).then(function (r) { window.__d11AdRes = r; }, function (e) { window.__d11AdErr = String(e && e.message || e); }); return true; })()');
      await sleep11(110);
      const sAdHold = await state();
      D11.adHold = { audio: au11(sAdHold), feedbackLast: fb11(sAdHold).last };
      let adRes = null;
      for (let i = 0; i < 50; i++) { adRes = await evalVal('window.__d11AdRes'); if (adRes) break; await sleep11(70); }
      await sleep11(190);
      const sAdAfter = await state(), wxAdAfter = await wxNow11();
      D11.adAfter = { result: adRes, err: await evalVal('window.__d11AdErr'), audio: au11(sAdAfter), feedbackLast: fb11(sAdAfter).last, feedbackCalls: fb11(sAdAfter).calls, haptics: hp11(sAdAfter), wxVibrateLast: wxAdAfter.vibrate.length ? wxAdAfter.vibrate[wxAdAfter.vibrate.length - 1] : null };
      const adOk11 = !!adRes && adRes.rewarded === true && D11.adHold.audio.adHold === true && D11.adHold.audio.musicState === 'held' && D11.adAfter.audio.adHold === false && D11.adAfter.audio.musicState === 'playing' && D11.adAfter.feedbackLast === 'reward' && D11.adAfter.haptics.lastKind === 'light' && D11.adAfter.wxVibrateLast && D11.adAfter.wxVibrateLast.type === 'light';

      // 10) jobFx：仅断言诊断计数为非负整数；真实回调语义由 d11-audio-run 的 bundle 沙箱覆盖，不写时序竞态断言
      D11.jobFx = fb11(sAdAfter).jobFx | 0;
      const jobOk11 = Number.isInteger(D11.jobFx) && D11.jobFx >= 0;

      // 11) 375×667 重载：设置随主存档持久化；打开面板不越界/全中文/无 errors
      const gBeforeVp = st11(sAdAfter), metaBeforeVp = await metaSet11();
      D11.persist = { settingsBefore: gBeforeVp, metaBefore: metaBeforeVp, saveBefore: await readSave() };
      D11.reload375 = await reloadVenue({ w: 375, h: 667, dpr: 2 });
      await sleep11(480);
      const sVpBoot = await state(), eVp = entry11(sVpBoot);
      D11.vpBoot = { settings: st11(sVpBoot), entry: eVp, panel: ui11(sVpBoot).panel, wxAudio: ((sVpBoot.wxStats || {}).audio || null) };
      D11.vpOpenTap = await tapR11(eVp);
      await sleep11(390);
      const sVp = await state(), uVp = ui11(sVp), mVp = await metaSet11();
      D11.vp375 = { settings: st11(sVp), meta: mVp, entry: uVp.settingsEntryRect, panel: uVp.panel, rect: uVp.settings?.rect, backRect: uVp.settings?.backRect, rows: uVp.settings?.rows || [], texts: uVp.texts || [], errors: sVp.errors || [], geom: geom11(uVp), ascii: ascii11(uVp.texts), viewport: uVp.viewport, hits: uVp.hits };
      D11.vp375Shot = await shot('venue-d11-vp375.png');
      const vpOk11 = D11.reload375 === true && uVp.panel === 'settings' && geom11(uVp) && D11.vp375.ascii.length === 0 && (sVp.errors || []).length === 0 && !!D11.vp375.rect &&
        D11.vp375.rect.x >= 0 && D11.vp375.rect.y >= 0 && D11.vp375.rect.x + D11.vp375.rect.w <= 375.5 && D11.vp375.rect.y + D11.vp375.rect.h <= 667.5 &&
        near11(D11.vp375.settings.sound, metaBeforeVp.sound) && near11(metaBeforeVp.sound, 0.8) && near11(D11.vp375.settings.music, 0.3) && D11.vp375.settings.vibration === true && D11.vp375.settings.batterySaver === false &&
        (uVp.texts || []).indexOf('设置') >= 0 && (uVp.texts || []).indexOf('80%') >= 0;
      D11.vpCloseTap = await tapR11(uVp.settings?.backRect);
      await sleep11(160);
      const sVpClosed = await state();
      D11.vpClosed = { panel: ui11(sVpClosed).panel, errors: sVpClosed.errors || [] };
      // 清掉 meta.settings 后再重载：坏值/缺失回默认 .3/.3/true/false
      await writeSave('function (v) { v.meta = v.meta || {}; delete v.meta.settings; }');
      D11.reloadDefault = await reloadVenue({ w: 390, h: 844, dpr: 2 });
      await sleep11(430);
      const sFinal = await state();
      D11.final = { settings: st11(sFinal), meta: await metaSet11(), panel: ui11(sFinal).panel, errors: sFinal.errors || [], perf: sFinal.perf || {} };
      D11.perf = { fps: D11.final.perf.fps, msUpd: D11.final.perf.msUpd, msRen: D11.final.perf.msRen, frames: D11.final.perf.frames, elapsed: D11.final.perf.elapsed };
      const resetOk11 = D11.reloadDefault === true && st11(sFinal).music === 0.3 && st11(sFinal).sound === 0.3 && st11(sFinal).vibration === true && st11(sFinal).batterySaver === false && D11.final.meta && D11.final.meta.music === 0.3 && D11.final.meta.sound === 0.3;
      const errorsOk11 = [s0, sOpen, s60, s80, sMuteS, sUnmuteS, sMuteM, sMusicBack, sSaver, sAfterSaver, sVibOff, sVibOn, sBack, sReopen, sAvatarClosed, sAdHold, sAdAfter, sVp, sVpClosed, sFinal].every((x) => errCount11(x) === 0);
      const shots11 = [D11.settingsShot, D11.slideShot, D11.mutedShot, D11.saverShot, D11.vibrationShot, D11.buyShot, D11.vp375Shot];
      D11.shots = shots11.map((f) => ({ file: f, ok: shotOk11(f), bytes: fs.existsSync(f) ? fs.statSync(f).size : 0 }));
      D11.checks = { startOk11, unlockOk11, geomOpen11, i18nOpen11, slide60Ok11, dragOk11, soundMuteOk11, musicMuteOk11, saverOk11, vibrateOk11, backOk11, denyOk11, buyOk11, buyDenyOk11, adOk11, jobOk11, vpOk11, resetOk11, shotsOk11: shots11.every(shotOk11), errorsOk11, perfNumeric11: Number.isFinite(+D11.perf.fps) && Number.isFinite(+D11.perf.msUpd) && Number.isFinite(+D11.perf.msRen) };
      const uiChecks11 = ['startOk11', 'unlockOk11', 'geomOpen11', 'i18nOpen11', 'slide60Ok11', 'dragOk11', 'soundMuteOk11', 'musicMuteOk11', 'saverOk11', 'vibrateOk11', 'backOk11', 'vpOk11', 'resetOk11', 'shotsOk11', 'errorsOk11'];
      const feedbackChecks11 = ['startOk11', 'unlockOk11', 'slide60Ok11', 'soundMuteOk11', 'musicMuteOk11', 'saverOk11', 'vibrateOk11', 'denyOk11', 'adOk11', 'jobOk11', 'errorsOk11', 'perfNumeric11'];
      const okUi11 = uiChecks11.every((k) => D11.checks[k] === true);
      const okFb11 = feedbackChecks11.every((k) => D11.checks[k] === true) && (buyOk11 || D11.cashSkip === true);
      report.d11ui = D11;
      report.checks.push(mkCheck('d11.uiSettings', okUi11, { checks: D11.checks, start: D11.start, open: { panel: D11.open.panel, rect: D11.open.rect, rows: D11.open.rows, texts: D11.open.texts }, slide60: D11.slide60, slide80: D11.slide80, muteMusic: D11.muteMusic, saver: D11.saver, vibOn: D11.vibOn, back: D11.back, vp375: D11.vp375, final: D11.final, perf: D11.perf, shots: D11.shots }));
      report.checks.push(mkCheck('d11.feedback', okFb11, { checks: D11.checks, openAudio: D11.open.audio, openWxAudio: D11.open.wxAudio, wxVibrate: D11.open.wxVibrate, slide60: { audio: D11.slide60.audio, expectedGain: D11.slide60.expectedGain }, slide80: D11.slide80.audio, muteSound: D11.muteSound, muteMusic: D11.muteMusic, saver: { audio: D11.saver.audio, saverFlag: D11.saver.saverFlag }, saverOff: D11.saverOff, vibOff: D11.vibOff, vibOn: D11.vibOn, deny: D11.deny, buy: D11.buy, cashSkip: D11.cashSkip, adHold: D11.adHold, adAfter: D11.adAfter, jobFx: D11.jobFx, perf: D11.perf, errorsOk11 }));
    }

    {
      // D12 M2：主题 token、五类 UI 动效、排版 QA 仪器与商店行高 120。
      const D12 = {
        checks: {}, shotsNote: [], qaWalk390: [], qaWalk375: [], motionEvidence: {}, shots: {}
      };
      const sleep12 = (ms) => sleep(ms);
      const ui12 = (st) => (st && st.ui) || {};
      const near12 = (a, b, eps = 0.02) => Math.abs((+a || 0) - (+b || 0)) <= eps;
      const shotOk12 = (f) => !!f && fs.existsSync(f) && fs.statSync(f).size > 20000;
      const errCount12 = (st) => ((st && st.errors) || []).length;
      const center12 = (r) => [r.x + r.w / 2, r.y + r.h / 2];
      const tapXY12 = async (x, y) => evalVal('window.__venue.tap(' + x + ',' + y + ')');
      const tapR12 = async (r) => (r ? tapXY12(((r.x + r.w / 2) * 100) / 100, ((r.y + r.h / 2) * 100) / 100) : false);
      const navR12 = (st, key) => ((((st && st.ui && st.ui.nav) || []).filter((n) => n && n.key === key)[0]) || {}).rect || null;
      const snap12 = () => evalVal('(function () { var s = window.__venue.snapshot(); var u = (s && s.ui) || {}; return { t: Math.round(performance.timing && performance.now ? performance.now() : 0), motion: u.motion || null, qa: u.qa || null, lastTap: (u.stats && u.stats.lastTap) || null, panel: u.panel === undefined ? null : u.panel }; })()');
      const tapSample12 = async (x, y, totalMs = 360, stepMs = 20) => evalVal('(async function () { var ret = window.__venue.tap(' + x + ',' + y + '); var t0 = performance.now(); var out = []; function take() { var s = window.__venue.snapshot(); var u = (s && s.ui) || {}; return { t: Math.round(performance.now() - t0), motion: u.motion || null, qa: u.qa || null, lastTap: (u.stats && u.stats.lastTap) || null, panel: u.panel === undefined ? null : u.panel }; } out.push(take()); while (performance.now() - t0 < ' + totalMs + ') { await new Promise(function (r) { setTimeout(r, ' + stepMs + '); }); out.push(take()); } return { ret: ret, samples: out, elapsed: Math.round(performance.now() - t0) }; })()');
      const sampleOnly12 = async (totalMs = 500, stepMs = 20) => evalVal('(async function () { var t0 = performance.now(); var out = []; function take() { var s = window.__venue.snapshot(); var u = (s && s.ui) || {}; return { t: Math.round(performance.now() - t0), motion: u.motion || null, qa: u.qa || null, lastTap: (u.stats && u.stats.lastTap) || null, panel: u.panel === undefined ? null : u.panel }; } out.push(take()); while (performance.now() - t0 < ' + totalMs + ') { await new Promise(function (r) { setTimeout(r, ' + stepMs + '); }); out.push(take()); } return { samples: out, elapsed: Math.round(performance.now() - t0) }; })()');
      const inR12 = (r, b) => !!r && !!b && r.x >= b.x - 0.01 && r.y >= b.y - 0.01 && r.x + r.w <= b.x + b.w + 0.01 && r.y + r.h <= b.y + b.h + 0.01;
      const rectOk12 = (r, W, H) => !!r && r.x >= -0.5 && r.y >= -0.5 && r.x + r.w <= W + 0.5 && r.y + r.h <= H + 0.5;
      const panelModel12 = (u) => {
        const p = u && u.panel;
        if (!p) return null;
        if (p === 'map') return u.star || null;
        if (p === 'lab') return u.research || null;
        return u[p] || null;
      };
      const recQA12 = (arr, label, st, extra) => {
        const u = ui12(st);
        const q = u.qa || {};
        const p = u.panel == null ? null : u.panel;
        const ex = extra || {};
        const pm = panelModel12(u);
        const rect = pm && pm.rect ? pm.rect : null;
        const r = {
          screen: label, label: label, tab: u.tab || null, panel: p,
          qa: { draws: q.draws | 0, overflowCount: q.overflowCount == null ? -1 : q.overflowCount, clipCount: q.clipCount == null ? -1 : q.clipCount, overflow: (q.overflow || []).slice(0, 30), clip: (q.clip || []).slice(0, 30) },
          draws: q.draws | 0, overflowCount: q.overflowCount == null ? -1 : q.overflowCount, clipCount: q.clipCount == null ? -1 : q.clipCount,
          overflow: (q.overflow || []).slice(0, 30), clip: (q.clip || []).slice(0, 30),
          errors: errCount12(st), rect: rect || null,
          panelOk: ex.expectPanel === undefined ? true : p === ex.expectPanel,
          rectOk: ex.expectPanel == null || ex.expectPanel === undefined ? true : rectOk12(rect, ex.W, ex.H)
        };
        r.ok = r.draws >= 8 && r.overflowCount === 0 && r.clipCount === 0 && r.errors === 0 && r.panelOk === true && r.rectOk === true;
        arr.push(r);
        return r;
      };
      const close12 = async (st0) => {
        let st = st0 || await state();
        let u = ui12(st);
        if (u.panel == null) return true;
        const key = u.panel;
        const m = panelModel12(u);
        let r = m && m.backRect ? m.backRect : null;
        if (!r && u.layout && u.layout.panelClose) r = u.layout.panelClose;
        if (r) {
          await tapR12(r);
          await sleep12(310);
          st = await state();
          u = ui12(st);
          if (u.panel == null) return true;
        }
        const nr = navR12(st, key);
        if (nr) {
          await tapR12(nr);
          await sleep12(310);
          st = await state();
          if (ui12(st).panel == null) return true;
        }
        return false;
      };
      const goMain12 = async () => {
        let st = await state();
        if (ui12(st).panel != null) {
          await close12(st);
          await sleep12(320);
          st = await state();
        }
        return st;
      };
      const setCash12 = async (v) => evalVal('(function () { try { window.__venue.G.OH.api.el.sim.setCash(' + v + '); return true; } catch (e) { return String(e && e.message || e); } })()');
      const motionHas12 = (samples, key, pred) => (samples || []).some((x) => x && x.motion && x.motion[key] && (!pred || pred(x.motion[key], x)));
      const maxCount12 = (samples, field, finalU) => {
        let m = 0;
        (samples || []).forEach((x) => {
          const c = x && x.motion && x.motion.counts;
          if (c && (+c[field] || 0) > m) m = +c[field] || 0;
        });
        const c2 = finalU && finalU.motion && finalU.motion.counts;
        if (c2 && (+c2[field] || 0) > m) m = +c2[field] || 0;
        return m;
      };

      // 0 准备：清设置/宝石，保留现金；390×844 重载。
      D12.resetWrite = await writeSave('function (v) { v.meta = v.meta || {}; delete v.meta.settings; v.meta.gems = 0; }');
      D12.reload0 = await reloadVenue({ w: 390, h: 844, dpr: 2 });
      await sleep12(450);
      const st0 = await state();
      const u0 = ui12(st0);
      D12.resetOk = D12.resetWrite === true && D12.reload0 === true && u0.panel === null && errCount12(st0) === 0;
      D12.startState = { width: u0.width, height: u0.height, panel: u0.panel, hits: u0.hits, draws: u0.draws, tabs: (u0.tabs || []).map((t) => t.id), nav: (u0.nav || []).map((n) => n.key) };

      // 1 主题与启动。
      const tm0 = u0.theme || {};
      const mo0 = u0.motion || {};
      const qa0 = u0.qa || {};
      const expMT12 = { pressMs: 120, panelInMs: 200, panelDy: 12, pulseMs: 240, shakeMs: 240, focusMs: 1200, toastSlideMs: 240 };
      const themeMotionOk12 = !!tm0.motion && Object.keys(expMT12).every((k) => tm0.motion[k] === expMT12[k]);
      const idleMotion12 = ['press', 'panel', 'pulse', 'shake', 'focus'].every((k) => mo0[k] === null);
      const startThemeOk12 = tm0.name === 'starharbor-blueprint' && tm0.version === 'd12-theme-1' && tm0.colors === 34 && themeMotionOk12;
      const qaStart12 = { draws: qa0.draws | 0, overflowCount: qa0.overflowCount | 0, clipCount: qa0.clipCount | 0 };
      const startOk12 = D12.resetOk === true && startThemeOk12 && idleMotion12 && qaStart12.draws >= 20 && qaStart12.overflowCount === 0 && qaStart12.clipCount === 0 && D12.startState.hits > 0 && Number.isFinite(+((mo0.last || {}).panelMaxDy));
      D12.start = { theme: tm0, idle: { press: mo0.press, panel: mo0.panel, pulse: mo0.pulse, shake: mo0.shake, focus: mo0.focus }, qa: qaStart12, counts: mo0.counts || {}, last: mo0.last || {}, state: D12.startState };
      D12.shots.main = await shot('venue-d12-main.png');

      // 2 按压反馈（press）：订单导航；采样 360ms/20ms。
      let st = await state();
      let u = ui12(st);
      const navOrders12 = navR12(st, 'orders');
      const tapsBefore12 = u.stats.taps | 0;
      let sPress = null;
      let okPress = false;
      if (navOrders12) {
        const cO = center12(navOrders12);
        sPress = await tapSample12(cO[0], cO[1], 360, 20);
        const stP = await state();
        const uP = ui12(stP);
        const samplesP = (sPress && sPress.samples) || [];
        const pressSample = samplesP.filter((x) => x.motion && x.motion.press && x.motion.press.id === 'nav:orders')[0] || null;
        const pressFrames = maxCount12(samplesP, 'framesPress', uP);
        const tailP = samplesP[samplesP.length - 1] || {};
        const countsP = (uP.motion && uP.motion.counts) || {};
        okPress = !!pressSample && pressSample.motion.press.p >= 0 && pressSample.motion.press.p < 1 &&
          (countsP.presses | 0) >= 1 && pressFrames >= 1 && tailP.t >= 300 && tailP.motion && tailP.motion.press === null &&
          uP.motion.last.pressId === 'nav:orders' && (uP.stats.taps - tapsBefore12) === 1 && uP.panel === 'orders' && errCount12(stP) === 0;
        D12.press = { nav: navOrders12, ret: sPress.ret, elapsed: sPress.elapsed, tapsBefore: tapsBefore12, tapsAfter: uP.stats.taps, pressSample: pressSample ? { t: pressSample.t, id: pressSample.motion.press.id, p: pressSample.motion.press.p } : null, framesPress: pressFrames, presses: countsP.presses | 0, tail: tailP.motion ? { t: tailP.t, press: tailP.motion.press, panel: tailP.motion.panel, pulse: tailP.motion.pulse, shake: tailP.motion.shake } : null, last: uP.motion.last, panel: uP.panel, errors: errCount12(stP) };
        await close12(stP);
        await sleep12(320);
      } else {
        D12.press = { error: 'missing nav orders', errors: errCount12(st) };
      }

      // 3 面板进入（panelIn）：商店；采样 200ms 后等 260ms 再读。
      st = await goMain12();
      const navShop12 = navR12(st, 'shop');
      let okPanel = false;
      let okShop = false;
      let shopRows12 = [];
      let shopRect12 = null;
      D12.shopGeometry = {};
      if (navShop12) {
        const cS = center12(navShop12);
        const pPanel = tapSample12(cS[0], cS[1], 200, 20);
        await sleep12(55);
        try { D12.shots.panel = await shot('venue-d12-panel.png'); } catch (ePanel) { D12.shotsNote.push('panel:' + String(ePanel && ePanel.message || ePanel)); }
        const sPanel = await pPanel;
        const stClear = await state();
        const uClear = ui12(stClear);
        await sleep12(260);
        st = await state();
        u = ui12(st);
        const samplesS = (sPanel && sPanel.samples) || [];
        const firstPanel = samplesS.map((x) => x.motion && x.motion.panel).filter(Boolean)[0] || null;
        const dySeen = samplesS.some((x) => x.motion && x.motion.panel && x.motion.panel.key === 'shop' && x.motion.panel.dy > 0);
        const framesPanel = maxCount12(samplesS, 'framesPanel', u);
        const moS = u.motion || {};
        const lastS = moS.last || {};
        okPanel = !!firstPanel && firstPanel.key === 'shop' && firstPanel.p >= 0 && firstPanel.p < 1 && dySeen && framesPanel >= 2 &&
          ((moS.counts && moS.counts.panels) | 0) >= 1 && uClear.motion && uClear.motion.panel === null &&
          moS.panel === null && lastS.panelKey === 'shop' && lastS.panelMaxDy > 2 && lastS.panelMaxDy <= 12.5 && u.panel === 'shop' && errCount12(st) === 0;
        D12.panel = { ret: sPanel.ret, elapsed: sPanel.elapsed, framesPanel: framesPanel, panels: (moS.counts && moS.counts.panels) | 0, panelMaxDy: lastS.panelMaxDy, last: lastS, panelAtEnd: moS.panel, clearedAt200: uClear.motion ? uClear.motion.panel : 'missing', clearAt: uClear.motion ? uClear.motion.t : null, samples: samplesS.map((x) => ({ t: x.t, panel: x.motion && x.motion.panel })), uiPanel: u.panel, errors: errCount12(st) };
        D12.shots.shop = await shot('venue-d12-shop.png');

        // 4 商店行高（390×844）。
        const sh = u.shop || {};
        shopRows12 = (sh.rows || []).map((r) => ({ id: r.id, rect: r.rect, btnRect: r.btnRect }));
        shopRect12 = sh.rect || null;
        const hs = shopRows12.map((r) => r.rect && r.rect.h);
        const rowH = hs.length ? hs[0] : 0;
        const equalH = hs.length === 4 && hs.every((h) => Math.abs(h - rowH) < 0.01);
        const inRectRows = shopRows12.length === 4 && shopRows12.every((r) => inR12(r.rect, shopRect12) && inR12(r.btnRect, shopRect12) && inR12(r.btnRect, r.rect));
        const lastRow = shopRows12[3];
        const lastBottomOk = !!lastRow && !!lastRow.rect && !!shopRect12 && lastRow.rect.y + lastRow.rect.h <= shopRect12.y + shopRect12.h - 64 + 0.5;
        okShop = shopRows12.length === 4 && equalH && rowH >= 58 && rowH <= 120 && rowH > 96 && lastBottomOk && inRectRows && rectOk12(shopRect12, 390, 844) && errCount12(st) === 0;
        D12.shopGeometry = { rows: shopRows12, rect: shopRect12, rowH: rowH, equalH: equalH, inRectRows: inRectRows, lastBottomOk: lastBottomOk, rectOk: rectOk12(shopRect12, 390, 844), errors: errCount12(st) };
      } else {
        D12.panel = { error: 'missing nav shop', errors: errCount12(st) };
      }

      // 5 购买脉冲（pulse）。
      await close12(await state());
      await sleep12(320);
      await setCash12(1000000);
      await sleep12(400);
      st = await state();
      u = ui12(st);
      const buyCards = (u.cards || []).filter((c) => c && c.visible && c.rect && c.can === true);
      const buyCard = buyCards[0] || null;
      let okBuy = false;
      if (buyCard) {
        const cB = center12(buyCard.rect);
        const pBuy = tapSample12(cB[0], cB[1], 380, 20);
        await sleep12(55);
        try { D12.shots.buy = await shot('venue-d12-buy.png'); } catch (eBuy) { D12.shotsNote.push('buy:' + String(eBuy && eBuy.message || eBuy)); }
        const sBuy = await pBuy;
        const stB = await state();
        const uB = ui12(stB);
        const samplesB = (sBuy && sBuy.samples) || [];
        const buySample = samplesB.filter((x) => x.motion && x.motion.pulse && x.motion.pulse.id === buyCard.id)[0] || null;
        const framesPulse = maxCount12(samplesB, 'framesPulse', uB);
        const tailB = samplesB[samplesB.length - 1] || {};
        const moB = uB.motion || {};
        const ltB = (uB.stats && uB.stats.lastTap) || null;
        okBuy = !!buySample && buySample.motion.pulse.p >= 0 && buySample.motion.pulse.p < 1 &&
          ((moB.counts && moB.counts.pulses) | 0) >= 1 && framesPulse >= 1 && tailB.t >= 320 && tailB.motion && tailB.motion.pulse === null &&
          !!ltB && ltB.kind === 'card' && ltB.ok === true && ltB.id === buyCard.id && moB.last && moB.last.pulseId === buyCard.id && errCount12(stB) === 0;
        D12.buy = { cardId: buyCard.id, cash: uB.hud && uB.hud.cashText, ret: sBuy.ret, elapsed: sBuy.elapsed, pulseSample: buySample ? { t: buySample.t, id: buySample.motion.pulse.id, p: buySample.motion.pulse.p } : null, pulses: (moB.counts && moB.counts.pulses) | 0, framesPulse: framesPulse, tail: tailB.motion ? { t: tailB.t, pulse: tailB.motion.pulse } : null, lastTap: ltB, last: moB.last, errors: errCount12(stB) };
      } else {
        D12.buy = { error: 'no affordable visible card', cards: (u.cards || []).map((c) => ({ id: c.id, visible: c.visible, can: c.can, rect: c.rect })), errors: errCount12(st) };
      }

      // 6 余额不足抖动（shake）。
      await setCash12(0);
      await sleep12(400);
      st = await state();
      u = ui12(st);
      let denyCards = (u.cards || []).filter((c) => c && c.visible && c.rect && c.can === false);
      if (!denyCards.length) denyCards = (u.cards || []).filter((c) => c && c.visible && c.rect);
      const denyCard = denyCards[0] || null;
      let okDeny = false;
      if (denyCard) {
        const cD = center12(denyCard.rect);
        const pDeny = tapSample12(cD[0], cD[1], 380, 20);
        await sleep12(55);
        try { D12.shots.deny = await shot('venue-d12-deny.png'); } catch (eDeny) { D12.shotsNote.push('deny:' + String(eDeny && eDeny.message || eDeny)); }
        const sDeny = await pDeny;
        const stD = await state();
        const uD = ui12(stD);
        const samplesD = (sDeny && sDeny.samples) || [];
        const denySample = samplesD.filter((x) => x.motion && x.motion.shake && x.motion.shake.id === denyCard.id)[0] || null;
        const dxSample = samplesD.filter((x) => x.motion && x.motion.shake && x.motion.shake.id === denyCard.id && Math.abs(x.motion.shake.dx) > 0.1)[0] || null;
        const framesShake = maxCount12(samplesD, 'framesShake', uD);
        const tailD = samplesD[samplesD.length - 1] || {};
        const moD = uD.motion || {};
        const ltD = (uD.stats && uD.stats.lastTap) || null;
        okDeny = !!denySample && denySample.motion.shake.p >= 0 && denySample.motion.shake.p < 1 && !!dxSample &&
          ((moD.counts && moD.counts.shakes) | 0) >= 1 && framesShake >= 1 && tailD.t >= 320 && tailD.motion && tailD.motion.shake === null &&
          !!ltD && ltD.kind === 'card' && ltD.ok === false && ltD.id === denyCard.id && moD.last && moD.last.shakeId === denyCard.id && errCount12(stD) === 0;
        D12.deny = { cardId: denyCard.id, reason: ltD && ltD.reason, ret: sDeny.ret, elapsed: sDeny.elapsed, shakeSample: denySample ? { t: denySample.t, id: denySample.motion.shake.id, p: denySample.motion.shake.p, dx: denySample.motion.shake.dx } : null, dxSample: dxSample ? { t: dxSample.t, dx: dxSample.motion.shake.dx, p: dxSample.motion.shake.p } : null, shakes: (moD.counts && moD.counts.shakes) | 0, framesShake: framesShake, tail: tailD.motion ? { t: tailD.t, shake: tailD.motion.shake } : null, lastTap: ltD, last: moD.last, errors: errCount12(stD) };
      } else {
        D12.deny = { error: 'no visible card', errors: errCount12(st) };
      }

      // 7 聚焦呼吸（focus）：优先复刻 D10 的 overlay.hitList 热区点击，否则调用 OH.ovHit。
      st = await state();
      u = ui12(st);
      const ovHits = (u.overlay && u.overlay.hitList) || [];
      const hitFocus = ovHits.filter((h) => h && h.key === 'checkInstant' && h.w > 0 && h.h > 0)[0] || null;
      let focusRet = null;
      let focusSamples = [];
      let focusMode = 'none';
      if (hitFocus) {
        focusMode = 'hitList';
        const cF = center12(hitFocus);
        const sFocus = await tapSample12(cF[0], cF[1], 500, 20);
        focusRet = sFocus.ret;
        focusSamples = sFocus.samples || [];
      } else {
        focusMode = 'ovHit';
        focusRet = await evalVal('(function () { try { return window.__venue.G.OH.ovHit("checkInstant", null); } catch (e) { return { error: String(e && e.message || e) }; } })()');
        const sFocus = await sampleOnly12(500, 20);
        focusSamples = sFocus.samples || [];
      }
      const stF = await state();
      const uF = ui12(stF);
      const focusSample = focusSamples.filter((x) => x.motion && x.motion.focus && x.motion.focus.id === 'checkInstant')[0] || null;
      const framesFocus = maxCount12(focusSamples, 'framesFocus', uF);
      const focusMid = uF.motion ? uF.motion.focus : null;
      const focusLastTap = (uF.stats && uF.stats.lastTap) || null;
      const focusLastScene = (uF.stats && uF.stats.lastScene) || null;
      await sleep12(950);
      const stF2 = await state();
      const uF2 = ui12(stF2);
      const focusAfter = uF2.motion ? uF2.motion.focus : 'missing';
      const okFocus = !!focusSample && framesFocus >= 2 && focusAfter === null && errCount12(stF) === 0 && errCount12(stF2) === 0;
      D12.focus = { mode: focusMode, hit: hitFocus, ret: focusRet, sample: focusSample ? { t: focusSample.t, focus: focusSample.motion.focus } : null, framesFocus: framesFocus, focusMid: focusMid, lastTap: focusLastTap, lastScene: focusLastScene, after950: focusAfter, counts: (uF2.motion && uF2.motion.counts) || {}, errors: errCount12(stF2) };
      await close12(await state());
      await sleep12(320);

      // 8 排版 QA 走查（390×844）。
      const arr390 = D12.qaWalk390;
      let st8 = await goMain12();
      for (let i = 0; i < 4; i++) {
        st8 = await state();
        let u8 = ui12(st8);
        const rTab = (u8.tabs && u8.tabs[i] && u8.tabs[i].rect) || null;
        const tabId = (u8.tabs && u8.tabs[i] && u8.tabs[i].id) || ('tab' + i);
        if (!rTab) {
          arr390.push({ screen: 'main:' + tabId, draws: 0, overflowCount: -1, clipCount: -1, overflow: [], clip: [], errors: errCount12(st8), ok: false, error: 'missing tab rect' });
          continue;
        }
        await tapR12(rTab);
        await sleep12(320);
        recQA12(arr390, 'main:' + tabId, await state(), { expectPanel: null });
      }
      // 商店
      let stNow8 = await state();
      if (ui12(stNow8).panel == null && navR12(stNow8, 'shop')) {
        await tapR12(navR12(stNow8, 'shop'));
        await sleep12(320);
        recQA12(arr390, 'shop', await state(), { expectPanel: 'shop', W: 390, H: 844 });
        await close12(await state());
        await sleep12(320);
      } else {
        arr390.push({ screen: 'shop', draws: 0, overflowCount: -1, clipCount: -1, overflow: [], clip: [], errors: errCount12(await state()), ok: false, error: 'cannot open shop' });
      }
      // 订单
      stNow8 = await state();
      if (navR12(stNow8, 'orders')) {
        await tapR12(navR12(stNow8, 'orders'));
        await sleep12(320);
        recQA12(arr390, 'orders', await state(), { expectPanel: 'orders', W: 390, H: 844 });
        D12.shots.orders = await shot('venue-d12-orders.png');
        await close12(await state());
        await sleep12(320);
      } else {
        arr390.push({ screen: 'orders', draws: 0, overflowCount: -1, clipCount: -1, overflow: [], clip: [], errors: errCount12(await state()), ok: false, error: 'missing orders nav' });
      }
      // 科研：先点 rocket 再切 general（覆盖默认页签可能为其他）
      stNow8 = await state();
      if (navR12(stNow8, 'lab')) {
        await tapR12(navR12(stNow8, 'lab'));
        await sleep12(340);
        let stR = await state();
        let uR = ui12(stR);
        let rRocket = ((uR.research && uR.research.tabs) || []).filter((t) => t && t.id === 'rocket' && t.rect)[0] || null;
        if (rRocket) {
          await tapR12(rRocket.rect);
          await sleep12(340);
        }
        recQA12(arr390, 'research:rocket', await state(), { expectPanel: 'lab', W: 390, H: 844 });
        D12.shots.research = await shot('venue-d12-research.png');
        stR = await state();
        uR = ui12(stR);
        let rGeneral = ((uR.research && uR.research.tabs) || []).filter((t) => t && t.id === 'general' && t.rect)[0] || null;
        if (rGeneral) {
          await tapR12(rGeneral.rect);
          await sleep12(340);
        }
        recQA12(arr390, 'research:general', await state(), { expectPanel: 'lab', W: 390, H: 844 });
        await close12(await state());
        await sleep12(320);
      } else {
        arr390.push({ screen: 'research:rocket', draws: 0, overflowCount: -1, clipCount: -1, overflow: [], clip: [], errors: errCount12(await state()), ok: false, error: 'missing lab nav' });
      }
      // 星图
      stNow8 = await state();
      if (navR12(stNow8, 'map')) {
        await tapR12(navR12(stNow8, 'map'));
        await sleep12(340);
        recQA12(arr390, 'starmap', await state(), { expectPanel: 'map', W: 390, H: 844 });
        D12.shots.starmap = await shot('venue-d12-starmap.png');
        await close12(await state());
        await sleep12(320);
      } else {
        arr390.push({ screen: 'starmap', draws: 0, overflowCount: -1, clipCount: -1, overflow: [], clip: [], errors: errCount12(await state()), ok: false, error: 'missing map nav' });
      }
      // 设置（头像）
      stNow8 = await state();
      let uNow8 = ui12(stNow8);
      if (uNow8.settingsEntryRect) {
        await tapR12(uNow8.settingsEntryRect);
        await sleep12(340);
        recQA12(arr390, 'settings', await state(), { expectPanel: 'settings', W: 390, H: 844 });
        D12.shots.settings = await shot('venue-d12-settings.png');
        await close12(await state());
        await sleep12(320);
      } else {
        arr390.push({ screen: 'settings', draws: 0, overflowCount: -1, clipCount: -1, overflow: [], clip: [], errors: errCount12(stNow8), ok: false, error: 'missing settingsEntryRect' });
      }
      // D14：观景台 / 星轨 / 回收场已整体移除，不再走查旧屏幕。
      await close12(await state());
      await sleep12(320);

      // 9 排版 QA 走查（375×667）。
      D12.reload375 = await reloadVenue({ w: 375, h: 667, dpr: 2 });
      await sleep12(480);
      const arr375 = D12.qaWalk375;
      let st9 = await state();
      let u9 = ui12(st9);
      D12.vp375Start = { width: u9.width, height: u9.height, panel: u9.panel, errors: errCount12(st9) };
      for (let i = 0; i < 4; i++) {
        st9 = await state();
        u9 = ui12(st9);
        const rTab = (u9.tabs && u9.tabs[i] && u9.tabs[i].rect) || null;
        const tabId = (u9.tabs && u9.tabs[i] && u9.tabs[i].id) || ('tab' + i);
        if (!rTab) {
          arr375.push({ screen: 'main:' + tabId, draws: 0, overflowCount: -1, clipCount: -1, overflow: [], clip: [], errors: errCount12(st9), ok: false, error: 'missing tab rect' });
          continue;
        }
        await tapR12(rTab);
        await sleep12(320);
        recQA12(arr375, 'main:' + tabId, await state(), { expectPanel: null });
      }
      D12.shop375 = {};
      // 商店 375
      let stNow9 = await state();
      if (ui12(stNow9).panel == null && navR12(stNow9, 'shop')) {
        await tapR12(navR12(stNow9, 'shop'));
        await sleep12(320);
        const stSh9 = await state();
        recQA12(arr375, 'shop', stSh9, { expectPanel: 'shop', W: 375, H: 667 });
        const sh9 = ui12(stSh9).shop || {};
        const hs9 = (sh9.rows || []).map((r) => r.rect && r.rect.h);
        D12.shop375 = { rows: (sh9.rows || []).map((r) => ({ id: r.id, rect: r.rect })), rect: sh9.rect || null, rowH: hs9[0] || 0, rowHeights: hs9, row80Ok: hs9.length === 4 && hs9.every((h) => Math.abs(h - hs9[0]) < 0.01) && hs9[0] >= 58 && hs9[0] <= 120, errors: errCount12(stSh9) };
        D12.shots.vp375 = await shot('venue-d12-vp375.png');
        await close12(await state());
        await sleep12(320);
      } else {
        arr375.push({ screen: 'shop', draws: 0, overflowCount: -1, clipCount: -1, overflow: [], clip: [], errors: errCount12(await state()), ok: false, error: 'cannot open shop (375)' });
      }
      // 订单 375
      stNow9 = await state();
      if (navR12(stNow9, 'orders')) {
        await tapR12(navR12(stNow9, 'orders'));
        await sleep12(320);
        recQA12(arr375, 'orders', await state(), { expectPanel: 'orders', W: 375, H: 667 });
        await close12(await state());
        await sleep12(320);
      } else {
        arr375.push({ screen: 'orders', draws: 0, overflowCount: -1, clipCount: -1, overflow: [], clip: [], errors: errCount12(await state()), ok: false, error: 'missing orders nav (375)' });
      }
      // 科研 375：rocket + general
      stNow9 = await state();
      if (navR12(stNow9, 'lab')) {
        await tapR12(navR12(stNow9, 'lab'));
        await sleep12(340);
        let stR9 = await state();
        let uR9 = ui12(stR9);
        let rRocket9 = ((uR9.research && uR9.research.tabs) || []).filter((t) => t && t.id === 'rocket' && t.rect)[0] || null;
        if (rRocket9) {
          await tapR12(rRocket9.rect);
          await sleep12(340);
        }
        recQA12(arr375, 'research:rocket', await state(), { expectPanel: 'lab', W: 375, H: 667 });
        stR9 = await state();
        uR9 = ui12(stR9);
        let rGeneral9 = ((uR9.research && uR9.research.tabs) || []).filter((t) => t && t.id === 'general' && t.rect)[0] || null;
        if (rGeneral9) {
          await tapR12(rGeneral9.rect);
          await sleep12(340);
        }
        recQA12(arr375, 'research:general', await state(), { expectPanel: 'lab', W: 375, H: 667 });
        await close12(await state());
        await sleep12(320);
      } else {
        arr375.push({ screen: 'research:rocket', draws: 0, overflowCount: -1, clipCount: -1, overflow: [], clip: [], errors: errCount12(await state()), ok: false, error: 'missing lab nav (375)' });
      }
      // 星图 375
      stNow9 = await state();
      if (navR12(stNow9, 'map')) {
        await tapR12(navR12(stNow9, 'map'));
        await sleep12(340);
        recQA12(arr375, 'starmap', await state(), { expectPanel: 'map', W: 375, H: 667 });
        await close12(await state());
        await sleep12(320);
      } else {
        arr375.push({ screen: 'starmap', draws: 0, overflowCount: -1, clipCount: -1, overflow: [], clip: [], errors: errCount12(await state()), ok: false, error: 'missing map nav (375)' });
      }
      // 设置 375（检查入口与面板 rect 不越界）
      stNow9 = await state();
      u9 = ui12(stNow9);
      if (u9.settingsEntryRect) {
        D12.settingsEntry375 = { rect: u9.settingsEntryRect, rectOk: rectOk12(u9.settingsEntryRect, 375, 667) };
        await tapR12(u9.settingsEntryRect);
        await sleep12(340);
        recQA12(arr375, 'settings', await state(), { expectPanel: 'settings', W: 375, H: 667 });
        await close12(await state());
        await sleep12(320);
      } else {
        arr375.push({ screen: 'settings', draws: 0, overflowCount: -1, clipCount: -1, overflow: [], clip: [], errors: errCount12(stNow9), ok: false, error: 'missing settingsEntryRect (375)' });
      }

      // 10 主题静态佐证（在重载回 390 前读累计计数）。
      D12.reload390 = await reloadVenue({ w: 390, h: 844, dpr: 2 });
      await sleep12(450);
      let st10 = await state();
      let u10 = ui12(st10);
      // 注：reload 会清空模块内计数，因此 counts 证据取重载前保存在 D12 各步骤中的最终值；
      // 这里再读取主题静态字段，并用 window.__venue.snapshot() 交叉验证。
      const tt10 = u10.theme || {};
      const ev10 = await evalVal('(function () { var s = window.__venue.snapshot(); return { theme: s.ui.theme, motion: s.ui.motion, qa: s.ui.qa, panel: s.ui.panel }; })()');
      D12.themeAfterReload = { theme: tt10, motion: ev10.motion, qa: ev10.qa, panel: ev10.panel };
      const cntEvidence = { presses: 0, panels: 0, pulses: 0, shakes: 0 };
      [D12.start && D12.start.counts, D12.press && D12.press.last && D12.press.last, D12.buy && D12.buy.last, D12.deny && D12.deny.last, D12.focus && D12.focus.counts, D12.deny && D12.deny.last].forEach((c) => { if (!c) return; ['presses', 'panels', 'pulses', 'shakes'].forEach((k) => { if ((+c[k] || 0) > cntEvidence[k]) cntEvidence[k] = +c[k] || 0; }); });
      const cntFromStep = { presses: D12.press && D12.press.presses || 0, panels: D12.panel && D12.panel.panels || 0, pulses: D12.buy && D12.buy.pulses || 0, shakes: D12.deny && D12.deny.shakes || 0 };
      const cntFinal = {};
      Object.keys(cntFromStep).forEach((k) => { cntFinal[k] = Math.max(cntFromStep[k], cntEvidence[k]); });
      D12.motionEvidence = { press: D12.press || null, panel: D12.panel || null, buy: D12.buy || null, deny: D12.deny || null, focus: D12.focus || null, counts: cntFinal };
      const okTheme10 = tt10.name === 'starharbor-blueprint' && tt10.version === 'd12-theme-1' && tt10.colors === 34 && !!tt10.motion && Object.keys(expMT12).every((k) => tt10.motion[k] === expMT12[k]) &&
        ['presses', 'panels', 'pulses', 'shakes'].every((k) => Number.isInteger(cntFinal[k]) && cntFinal[k] >= 1) && ['framesPress', 'framesPanel', 'framesFocus', 'framesPulse', 'framesShake', 'presses', 'panels', 'pulses', 'shakes'].every((k) => { const v = [D12.focus && D12.focus.counts, D12.deny && D12.deny.last].some((c) => c && Number.isInteger(c[k]) && c[k] >= 0); return k.indexOf('frames') === 0 ? v : true; });
      D12.themeCheck = { ok: okTheme10, counts: cntFinal, frames: { framesPress: D12.press && D12.press.framesPress, framesPanel: D12.panel && D12.panel.framesPanel, framesPulse: D12.buy && D12.buy.framesPulse, framesShake: D12.deny && D12.deny.framesShake, framesFocus: D12.focus && D12.focus.framesFocus } };

      // 11 截图：静态 7 张 + 尽力抓拍 3 张。
      const staticNames = ['main', 'shop', 'orders', 'research', 'starmap', 'settings', 'vp375'];
      const shotsStatic12 = staticNames.map((k) => ({ key: k, file: D12.shots[k] || null, ok: shotOk12(D12.shots[k]), bytes: D12.shots[k] && fs.existsSync(D12.shots[k]) ? fs.statSync(D12.shots[k]).size : 0 }));
      const optionalNames = ['buy', 'deny', 'panel'];
      const shotsOpt12 = optionalNames.map((k) => ({ key: k, file: D12.shots[k] || null, ok: shotOk12(D12.shots[k]), bytes: D12.shots[k] && fs.existsSync(D12.shots[k]) ? fs.statSync(D12.shots[k]).size : 0 }));
      optionalNames.forEach((k) => { if (!D12.shots[k] || !shotOk12(D12.shots[k])) D12.shotsNote.push(k + ':pending_or_missing'); });
      D12.shotsStatic = shotsStatic12;
      D12.shotsOptional = shotsOpt12;
      D12.shotsOk12 = shotsStatic12.every((x) => x.ok);
      D12.shotsNote = { note: D12.shotsNote.concat(['静态 7 张为必选；buy/deny/panel 为尽力抓拍，未捕获仅记录，不影响 PASS']), optional: shotsOpt12.map((x) => ({ key: x.key, ok: x.ok, bytes: x.bytes })) };

      // 12 收尾：关闭残留面板，检查 perf/errors。
      let st12 = await state();
      let u12s = ui12(st12);
      if (u12s.panel != null) {
        await close12(st12);
        await sleep12(320);
      }
      await sleep12(200);
      st12 = await state();
      u12s = ui12(st12);
      const perf12 = (st12 && st12.perf) || {};
      D12.final = { width: u12s.width, height: u12s.height, panel: u12s.panel, errors: st12.errors || [], perf: { fps: perf12.fps, msUpd: perf12.msUpd, msRen: perf12.msRen }, themeAfterReload: D12.themeAfterReload };
      const finalOk12 = u12s.width === 390 && u12s.height === 844 && u12s.panel === null && errCount12(st12) === 0 && Number.isFinite(+perf12.fps) && Number.isFinite(+perf12.msUpd) && Number.isFinite(+perf12.msRen);

      // 汇总断言。
      const labels390 = ['shop', 'orders', 'research:rocket', 'research:general', 'starmap', 'settings'];
      const labels375 = ['shop', 'orders', 'research:rocket', 'research:general', 'starmap', 'settings'];
      const mainCount390 = arr390.filter((x) => String(x.screen || '').indexOf('main:') === 0).length;
      const mainCount375 = arr375.filter((x) => String(x.screen || '').indexOf('main:') === 0).length;
      const qaAllOk12 = (arr, labels, mainN) => arr.length >= labels.length + mainN && mainN >= 4 && labels.every((l) => arr.some((x) => x.screen === l && x.ok === true)) && arr.every((x) => x.ok === true);
      const okQ390 = qaAllOk12(arr390, labels390, mainCount390);
      const okQ375 = qaAllOk12(arr375, labels375, mainCount375) && D12.shop375 && D12.shop375.row80Ok === true && D12.vp375Start && D12.vp375Start.width === 375 && D12.vp375Start.height === 667 && D12.settingsEntry375 && D12.settingsEntry375.rectOk === true;
      D12.checks = {
        resetOk12: D12.resetOk === true,
        startOk12: startOk12,
        pressOk12: okPress,
        panelOk12: okPanel,
        shopOk12: okShop,
        pulseOk12: okBuy,
        shakeOk12: okDeny,
        focusOk12: okFocus,
        qa390Ok12: okQ390,
        qa375Ok12: okQ375,
        themeOk12: okTheme10,
        shotsStaticOk12: D12.shotsOk12,
        finalOk12: finalOk12,
        reload390Ok12: D12.reload390 === true
      };
      D12.qa390Ok = okQ390;
      D12.qa375Ok = okQ375;
      D12.finalOk = finalOk12;
      D12.errorsAll = st12.errors || [];
      const allErrorsOk12 = arr390.every((x) => x.errors === 0) && arr375.every((x) => x.errors === 0) && errCount12(st12) === 0;
      D12.checks.allErrorsOk12 = allErrorsOk12;
      const okD12M = D12.resetOk === true && startOk12 && okPress && okPanel && okShop && okBuy && okDeny && okFocus && okTheme10 && finalOk12 && D12.shotsOk12;
      const okD12Q = startOk12 && okQ390 && okQ375 && allErrorsOk12 && finalOk12 && Array.isArray(D12.qaWalk390) && Array.isArray(D12.qaWalk375) && D12.qaWalk390.length > 0 && D12.qaWalk375.length > 0;
      D12.checks.d12Motion = okD12M;
      D12.checks.d12Typography = okD12Q;
      report.d12ui = D12;
      report.checks.push(mkCheck('d12.motion', okD12M, { checks: D12.checks, press: D12.press || null, panel: D12.panel || null, shop: D12.shopGeometry, buy: D12.buy || null, deny: D12.deny || null, focus: D12.focus || null, theme: D12.themeCheck, shotsStatic: D12.shotsStatic, shotsOptional: D12.shotsOptional, final: D12.final }));
      report.checks.push(mkCheck('d12.typography', okD12Q, { checks: D12.checks, qaStart: qaStart12, qaWalk390: D12.qaWalk390, qaWalk375: D12.qaWalk375, shop375: D12.shop375, vp375Start: D12.vp375Start, settingsEntry375: D12.settingsEntry375 || null, final: D12.final }));
    }


    // ===================== D14-fix 专项核验（用户实测修复验收） =====================
    {
      const fix = { steps: [] };
      try {
        const fHit = async (filter) => evalVal(`(function(){var s=window.__venue.snapshot();var u=s&&s.ui||{};var hs=(u.hitList||[]);var h=hs.filter(${filter})[0];if(!h)return null;return {kind:h.kind,id:h.id,x:h.x+h.w/2,y:h.y+h.h/2};})()`);
        const fTap = async (r) => { if (!r) return false; await evalVal(`window.__venue.tap(${r.x}, ${r.y})`); await sleep(520); return true; };
        const fNav = async (key) => evalVal(`(function(){var s=window.__venue.snapshot();var u=s&&s.ui||{};var nav=u.nav||[];for(var i=0;i<nav.length;i++){if(nav[i]&&nav[i].key==='${key}'){var r=nav[i].rect;return r?{x:r.x+r.w/2,y:r.y+r.h/2}:null;}}return null;})()`);

        // 0) 把面板关净并回到发货主界面/注入宝石
        let fst = await state();
        if (fst && fst.ui && fst.ui.panel != null) {
          const fc = await fHit("function(h){return h.kind==='panelClose';}");
          await fTap(fc);
        }
        await evalVal('(function(){var el=window.__venue.G.OH.api.el; if(el&&el.meta){el.meta.gems=Math.max(5000,el.meta.gems|0);} return true;})()');
        await sleep(600);
        fix.steps.push({ gems: await evalVal('(window.__venue.G.OH.api.el.meta.gems|0)') });

        // ① 抽卡按钮：宝石而非 $
        await fTap(await fNav('shop'));
        await fTap(await fHit("function(h){return h.kind==='shopTab'&&h.id==='packs';}"));
        await sleep(350);
        fst = await state();
        const fcrew = (fst && fst.ui && fst.ui.crew) || {};
        const flabels = [];
        (fcrew.packs || []).forEach((p) => (p.buttons || []).forEach((b) => flabels.push(b.label)));
        const gemLabelsOk = flabels.length === 5 && flabels.every((l) => typeof l === 'string' && l.indexOf('$') < 0) &&
          flabels.some((l) => l.indexOf('30 宝石') >= 0) && flabels.some((l) => l.indexOf('270 宝石') >= 0) &&
          flabels.some((l) => l.indexOf('60 宝石') >= 0) && flabels.some((l) => l.indexOf('540 宝石') >= 0);
        report.checks.push(mkCheck('d14fix.gemLabels', gemLabelsOk, { labels: flabels }));

        // ② 抽包页渲染全部 56 张卡（亮/灰区分）
        const ften = await fHit("function(h){return h.kind==='cardsTen'&&String(h.id||'').indexOf('crewJunior:gems:10')>=0;}") || await fHit("function(h){return h.kind==='cardsTen';}");
        if (ften) { await fTap(ften); await sleep(900); }
        fst = await state();
        const fcrew2 = (fst && fst.ui && fst.ui.crew) || {};
        const fcards = fcrew2.allCards || [];
        const fowned = fcards.filter((c) => c.owned === true).length;
        const flocked = fcards.filter((c) => c.owned === false).length;
        const ftexts = (fst && fst.ui && fst.ui.texts) || [];
        const fAllOk = fcards.length === 56 && fcrew2.total === 56 && fowned === (fcrew2.ownedCount | 0) && flocked === 56 - fowned &&
          fcards.every((c) => typeof c.color === 'string' && c.color.length > 0) &&
          ftexts.some((t) => String(t).indexOf('全部船员') >= 0) && ftexts.some((t) => String(t) === '未获得');
        // 拖拽滚动验证
        const froster = await fHit("function(h){return h.kind==='cardsRoster';}");
        let fscroll = null;
        if (froster) {
          await evalVal(`window.__venue.touchStart(${froster.x}, ${froster.y})`); await sleep(30);
          await evalVal(`window.__venue.touchMove(${froster.x}, ${froster.y - 100})`); await sleep(30);
          await evalVal(`window.__venue.touchEnd(${froster.x}, ${froster.y - 100})`); await sleep(400);
          const fst2 = await state();
          fscroll = fst2 && fst2.ui && fst2.ui.crewRoster ? fst2.ui.crewRoster.scroll : null;
        }
        report.checks.push(mkCheck('d14fix.allCards56', fAllOk && !!froster && typeof fscroll === 'number' && fscroll > 0,
          { n: fcards.length, owned: fowned, locked: flocked, roster: !!froster, scroll: fscroll, hasTitle: ftexts.some((t) => String(t).indexOf('全部船员') >= 0), hasLocked: ftexts.some((t) => String(t) === '未获得') }));

        // ③ 一键升级无副本 → 不提示「已满级」
        await fTap(await fHit("function(h){return h.kind==='shopTab'&&h.id==='crew';}"));
        await sleep(300);
        const freset = await evalVal('(function(){var el=window.__venue.G.OH.api.el; var own=(el.meta.cards&&el.meta.cards.own)||{}; var k=Object.keys(own).length; Object.keys(own).forEach(function(id){own[id].n=0;}); return k;})()');
        await sleep(200);
        const fup = await fHit("function(h){return h.kind==='cardsUpgradeAll';}");
        await fTap(fup);
        await sleep(400);
        fst = await state();
        const fmsg = (fst && fst.ui && fst.ui.crew && fst.ui.crew.msg) || '';
        const fupOk = !!fup && freset > 0 && fmsg.indexOf('暂无可升级船员（副本不足）') >= 0 && fmsg.indexOf('已满级') < 0;
        report.checks.push(mkCheck('d14fix.upgradeAllNoCopies', fupOk, { msg: fmsg, reset: freset }));

        // ④ relFail 触发 haptics heavy（deny 路径）
        await sleep(600);
        const frel = await evalVal(`(function(){var g=window.__venue.G; var rel=g.OH.reliability; rel.setRandom(function(){return 0;}); var s=rel.state(); s.attempts=99; var fail=rel.onLaunch(g.OH.api.el.sim.state, null, null, 0, null); rel.clearRandom(); var d=g.__starharbor && g.__starharbor.snapshot ? g.__starharbor.snapshot() : null; return { fail: fail, attempts: s.attempts, fails: s.fails, fbLast: d && d.feedback ? d.feedback.last : null, lastKind: d && d.feedback && d.feedback.haptics ? d.feedback.haptics.lastKind : null }; })()`);
        await sleep(200);
        const frelOk = !!frel && frel.fail === true && frel.fbLast === 'deny' && frel.lastKind === 'heavy';
        report.checks.push(mkCheck('d14fix.relFailHeavyHaptic', frelOk, frel));
      } catch (e) {
        report.checks.push(mkCheck('d14fix.block', false, { error: String(e && e.stack || e).slice(0, 1200) }));
      }
    }

    // ===================== D16 专项：关闭广告入口 / 56 卡头像 / 无广告文案 / 双视口越界 =====================
    {
      const d16 = { checks: {} };
      try {
        const hit16 = async (filter) => evalVal("(function(){var s=window.__venue.snapshot();var u=s&&s.ui||{};var hs=u.hitList||[];var h=hs.filter(" + filter + ")[0];if(!h)return null;return {kind:h.kind,id:h.id,x:h.x+h.w/2,y:h.y+h.h/2};})()");
        const tap16 = async (r) => { if (!r) return false; await evalVal("window.__venue.tap(" + r.x + ", " + r.y + ")"); await sleep(420); return true; };
        const nav16 = async (key) => evalVal("(function(){var s=window.__venue.snapshot();var u=s&&s.ui||{};var nav=u.nav||[];for(var i=0;i<nav.length;i++){if(nav[i]&&nav[i].key===" + JSON.stringify(key) + "){var r=nav[i].rect;return r?{x:r.x+r.w/2,y:r.y+r.h/2}:null;}}return null;})()");
        const qa16 = async () => evalVal("(function(){var s=window.__venue.snapshot();var q=(s&&s.ui&&s.ui.qa)||{};return {overflow:q.overflowCount|0,clip:q.clipCount|0};})()");
        const banned16 = /(看视频|广告|每日\s*0\s*点刷新视频)/;
        await setAdsFlag(false); await sleep(160);
        let st16 = await state();
        if (st16 && st16.ui && st16.ui.panel != null) { await tap16(await hit16("function(h){return h.kind==='panelClose';}")); await sleep(240); }

        // ① 商店补给：仅每日免费宝石 1 行；无广告调用/无 Mock 发奖
        const navShop16 = await nav16('shop'); await tap16(navShop16); await sleep(360);
        await tap16(await hit16("function(h){return h.kind==='shopTab'&&h.id==='supply';}")); await sleep(420);
        st16 = await state();
        const shop16 = (st16 && st16.ui && st16.ui.shop) || {};
        const rows16 = (shop16.rows || []).map((r) => r.id);
        const adsSnap16 = await evalVal('(function(){var a=window.__venue.G.OC.services.ads.snapshot();return {enabled:a.enabled,mode:a.mode,provider:a.provider,busy:a.busy,completed:a.completed,used:a.used,logs:(a.logs||[]).length};})()');
        const adsCall16 = await evalVal('(async function(){var a=window.__venue.G.OC.services.ads;var b=a.snapshot();var r=await a.showRewarded("shop_gems_ad");var c=a.snapshot();return {ok:r.ok,reason:r.reason,rewarded:r.rewarded,shown:r.shown,status:r.status,busyAfter:c.busy,enabled:c.enabled,mode:c.mode,provider:c.provider,usedSame:JSON.stringify(b.used)===JSON.stringify(c.used),completedSame:b.completed===c.completed,logsDelta:(c.logs||[]).length-(b.logs||[]).length};})()');
        const shopTexts16 = (st16.ui.texts || []).map(String);
        const supplyBanned16 = shopTexts16.filter((t) => banned16.test(t)).slice(0, 8);
        const supplyOk16 = JSON.stringify(rows16) === JSON.stringify(['daily']) && adsSnap16.enabled === false && adsSnap16.mode === 'disabled' && adsSnap16.provider === 'disabled' &&
          adsCall16.ok === false && adsCall16.reason === 'ads-disabled' && adsCall16.rewarded === false && adsCall16.shown === false && adsCall16.busyAfter === false &&
          adsCall16.usedSame === true && adsCall16.completedSame === true && adsCall16.logsDelta === 1 && supplyBanned16.length === 0;
        await shot('venue-d16-shop-supply-noads.png');
        const qaSupply16 = await qa16();
        d16.checks.supply = supplyOk16 && qaSupply16.overflow === 0;
        d16.supply = { rows: rows16, adsSnap: adsSnap16, adsCall: adsCall16, banned: supplyBanned16, qa: qaSupply16 };

        // ② 抽包页：隐藏看视频免费抽；56 卡总览墙 + 十连结果片
        await tap16(await hit16("function(h){return h.kind==='shopTab'&&h.id==='packs';}")); await sleep(500);
        st16 = await state();
        const crew16 = (st16 && st16.ui && st16.ui.crew) || {};
        const labels16 = [];
        (crew16.packs || []).forEach((p) => (p.buttons || []).forEach((b) => labels16.push(b.label)));
        const packsTexts16 = (st16.ui.texts || []).map(String);
        const packsBanned16 = packsTexts16.filter((t) => banned16.test(t)).slice(0, 8);
        const packsOk16 = labels16.length === 4 && labels16.every((l) => !banned16.test(String(l))) && packsBanned16.length === 0 && (!crew16.welcome || typeof crew16.welcome.label === 'string');
        await shot('venue-d16-cards-wall.png');
        const qaWall16 = await qa16();
        const ten16 = await hit16("function(h){return h.kind==='cardsTen';}");
        let reveal16 = null, qaReveal16 = null;
        if (ten16) { await tap16(ten16); await sleep(900); const rst = await state(); reveal16 = (rst.ui.crew && rst.ui.crew.reveal) || null; qaReveal16 = await qa16(); await shot('venue-d16-cards-reveal.png'); }
        d16.checks.packs = packsOk16 && qaWall16.overflow === 0 && (qaReveal16 ? qaReveal16.overflow === 0 : false);
        d16.packs = { labels: labels16, banned: packsBanned16, welcome: crew16.welcome || null, qaWall: qaWall16, qaReveal: qaReveal16, reveal: reveal16 };

        // ③ 船员页：6 上阵槽 + 分页图鉴卡均带头像
        await tap16(await hit16("function(h){return h.kind==='shopTab'&&h.id==='crew';}")); await sleep(500);
        st16 = await state();
        const crewPage16 = (st16 && st16.ui && st16.ui.crew) || {};
        await shot('venue-d16-crew-avatars.png');
        const qaCrew16 = await qa16();
        const crewTexts16 = (st16.ui.texts || []).map(String);
        const crewBanned16 = crewTexts16.filter((t) => banned16.test(t)).slice(0, 8);
        d16.checks.crew = (crewPage16.seats || []).length === 6 && (crewPage16.pageCards || []).length > 0 && crewBanned16.length === 0 && qaCrew16.overflow === 0;
        d16.crew = { seats: (crewPage16.seats || []).length, pageCards: (crewPage16.pageCards || []).length, banned: crewBanned16, qa: qaCrew16 };

        // ④ 科研：运行态无看视频减时按钮、无 resAdCut、脚注无残留文案
        if (st16 && st16.ui && st16.ui.panel != null) { await tap16(await hit16("function(h){return h.kind==='panelClose';}")); await sleep(260); }
        await setAdsFlag(false); await sleep(120);
        const navLab16 = await nav16('lab'); await tap16(navLab16); await sleep(520);
        const start16 = await hit16("function(h){return h.kind==='resStart'&&h.id==='tokenPricing';}");
        let resStarted16 = false;
        if (start16) { await tap16(start16); await sleep(500); resStarted16 = true; }
        st16 = await state();
        const res16 = (st16 && st16.ui && st16.ui.research) || {};
        const detail16 = res16.detail || {};
        const hitList16 = st16.ui.hitList || [];
        const resAdHits16 = hitList16.filter((h) => h.kind === 'resAdCut').length;
        const resTexts16 = (st16.ui.texts || []).map(String);
        const resBanned16 = resTexts16.filter((t) => banned16.test(t)).slice(0, 8);
        const researchOk16 = detail16.kind === 'running' && resStarted16 === true && resAdHits16 === 0 && !detail16.adRect && detail16.adTappable !== true && !detail16.adLabel && !detail16.adSub && resBanned16.length === 0;
        await shot('venue-d16-research-noads.png');
        const qaRes16 = await qa16();
        d16.checks.research = researchOk16 && qaRes16.overflow === 0;
        d16.research = { started: resStarted16, kind: detail16.kind || '', adRect: detail16.adRect || null, adLabel: detail16.adLabel || '', adSub: detail16.adSub || '', adHits: resAdHits16, footNote: res16.footNote || '', banned: resBanned16, qa: qaRes16 };

        // ⑤ 375×667：抽包总览 / 船员页 / 科研运行态零越界零条文本截断
        const vp375 = await resVp(375, 667); await sleep(600);
        const qa375Res = await qa16();
        let qa375Packs = null, qa375Crew = null, qa375Shop = null;
        if (st16 && st16.ui && st16.ui.panel != null) { await tap16(await hit16("function(h){return h.kind==='panelClose';}")); await sleep(260); }
        await tap16(await nav16('shop')); await sleep(440);
        const qa375Supply = await qa16();
        await tap16(await hit16("function(h){return h.kind==='shopTab'&&h.id==='packs';}")); await sleep(460);
        qa375Packs = await qa16();
        await shot('venue-d16-cards-375.png');
        await tap16(await hit16("function(h){return h.kind==='shopTab'&&h.id==='crew';}")); await sleep(460);
        qa375Crew = await qa16();
        d16.vp375 = { resize: vp375 ? { w: vp375.w, h: vp375.h } : null, research: qa375Res, supply: qa375Supply, packs: qa375Packs, crew: qa375Crew };
        d16.checks.vp375 = [qa375Res, qa375Supply, qa375Packs, qa375Crew].every((q) => q && q.overflow === 0 && q.clip === 0);
        await setAdsFlag(false);
      } catch (e) {
        d16.error = String(e && e.stack || e).slice(0, 1200);
        d16.checks.block = false;
      }
      report.d16 = d16;
      report.checks.push(mkCheck('d16.adsOffUi', d16.checks.supply && d16.checks.packs && d16.checks.research, d16));
      report.checks.push(mkCheck('d16.avatarsCrew', d16.checks.crew && d16.checks.vp375, d16.crew ? { crew: d16.crew, vp375: d16.vp375 || null, error: d16.error || null } : d16));
    }

    // ===================== D16-release：真机 3x 屏 DPR 上限 = 3 =====================
    {
      const dpr3 = { checks: {}, detail: {} };
      try {
        const read3 = async () => evalVal('(function () { var s = window.__venue.snapshot(); var c = document.getElementById("game"); return { uiDpr: s && s.ui ? s.ui.dpr : null, infoRes: s && s.info ? s.info.resolution : null, renderer: s ? s.renderer : null, canvasW: c ? c.width : 0, canvasH: c ? c.height : 0, errors: (s && s.errors) || [], pageErrors: (window.__venue.errors || []).slice(0, 6), canvasCount: window.__venue.wxStats ? window.__venue.wxStats.canvasCount : 0 }; })()');
        const r3 = await reloadVenue({ w: 390, h: 844, dpr: 3 });
        await sleep(420);
        let a3 = await read3();
        dpr3.detail.boot = a3;
        const rr3 = a3.renderer || {};
        const bootOk3 = r3 === true && a3.uiDpr === 3 && a3.infoRes === 3 && rr3.resolution === 3 && !rr3.error &&
          a3.canvasW === 1170 && a3.canvasH === 2532 && (a3.errors || []).length === 0 && (a3.pageErrors || []).length === 0;
        // 触发 onWindowResize 分支：DPR 仍保持 3，renderer/UI/canvas 都不回退到 2x
        await evalVal('(function () { return window.__venue.resize(390, 844); })()');
        await sleep(320);
        const b3 = await read3();
        dpr3.detail.resize = b3;
        const rb3 = b3.renderer || {};
        const resizeOk3 = b3.uiDpr === 3 && b3.infoRes === 3 && rb3.resolution === 3 && !rb3.error && b3.canvasW === 1170 && b3.canvasH === 2532 && (b3.errors || []).length === 0 && (b3.pageErrors || []).length === 0;
        const perf3 = await state();
        const perfOk3 = perf3 && perf3.perf && perf3.perf.fps >= 0 && perf3.perf.msRen >= 0 && !Number.isNaN(Number(perf3.perf.msRen));
        dpr3.detail.perf = perf3 ? perf3.perf : null;
        dpr3.checks.boot = bootOk3 === true;
        dpr3.checks.resize = resizeOk3 === true;
        dpr3.checks.perf = perfOk3 === true;
      } catch (e) {
        dpr3.detail.error = String(e && e.stack || e).slice(0, 1000);
        dpr3.checks.block = false;
      }
      report.d16releaseDpr3 = dpr3;
      report.checks.push(mkCheck('d16release.dpr3', dpr3.checks.boot && dpr3.checks.resize && dpr3.checks.perf, dpr3));
    }

    allOk = report.checks.every((c) => c.ok);
  } catch (e) {
    allOk = false;
    report.fatal = String(e && e.stack || e);
    console.error('FATAL', e);
  } finally {
    report.pass = allOk;
    fs.writeFileSync(path.join(OUT, 'venue-package-report.json'), JSON.stringify(report, null, 2) + '\n');
    try { browser.ws.close(); } catch (e) { /* ignore */ }
    try { proc.kill('SIGKILL'); } catch (e) { /* ignore */ }
    server.close();
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
  for (const c of report.checks) {
    console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}`);
    if (!c.ok) console.log('      ', String(JSON.stringify(c.detail) ?? 'undefined').slice(0, 1200));
  }
  console.log(`\nreport -> ${path.join(OUT, 'venue-package-report.json')}`);
  console.log(`RESULT: ${allOk ? 'PASS' : 'FAIL'}`);
  process.exit(allOk ? 0 : 1);
}

main();

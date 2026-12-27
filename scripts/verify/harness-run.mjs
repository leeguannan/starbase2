#!/usr/bin/env node
// M0 本地 Harness 验证：在 Chrome 无头 + 类小游戏沙箱（无 DOM/BOM、Function/eval 投毒）中运行 minigame/game.js，
// 验证 Pixi 8.22 + 无 eval 补丁 + DOMAdapter + 中文文本/换行 + 图集 + 粒子 + 触摸 + 音频 + 分包 + 存储 + 生命周期。
// 产出：artifacts/m0/harness-report.json 与截图。用法：node scripts/verify/harness-run.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MINI = path.join(ROOT, 'minigame');
const HARNESS_DIR = path.join(ROOT, 'scripts', 'harness');
const OUT = path.join(ROOT, 'artifacts', 'm0');
const W = 390, H = 844, DPR = 2;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CHROME = process.env.IRL_CHROME || [
  path.join(os.homedir(), 'Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => fs.existsSync(p));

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

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8' };

function startServer() {
  const files = listFiles(MINI);
  const server = http.createServer((req, res) => {
    try {
      const u = new URL(req.url, 'http://127.0.0.1');
      const p = decodeURIComponent(u.pathname);
      if (p === '/__harness/manifest.json') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ files }));
        return;
      }
      let rootDir, rel;
      if (p.startsWith('/__harness/')) { rootDir = HARNESS_DIR; rel = p.slice('/__harness/'.length); }
      else { rootDir = MINI; rel = p.replace(/^\/+/, '') || 'index.html'; }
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

async function launchChrome(port, log) {
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sh-m0-chrome-'));
  const args = [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${userDir}`,
    '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio',
    '--autoplay-policy=no-user-gesture-required', '--disable-background-networking',
    '--disable-component-update', '--disable-sync', '--disable-extensions',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
    // 与 venue-run 一致：当前空气隔离沙箱拒绝 Chrome GPU/网络子进程的 OS 级沙箱，改由主进程内 GPU 并关闭 Chrome 自带沙箱
    '--in-process-gpu', '--no-sandbox', '--disable-gpu-sandbox',
    // 小游戏 2D 离屏 canvas 是原生(CPU)实现；关闭 Chrome 的 GPU 加速 2D canvas，避免 SwiftShader 软件光栅化把纹理绘制耗时放大成数秒
    '--disable-accelerated-2d-canvas',
    `--window-size=${W},${H}`, 'about:blank',
  ];
  const proc = spawn(CHROME, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  proc.stderr.on('data', (d) => { stderr += d; });
  let version = null;
  for (let i = 0; i < 120; i++) {
    try { version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); break; } catch { await sleep(150); }
  }
  if (!version) { proc.kill('SIGKILL'); throw new Error('chrome did not start: ' + stderr.slice(0, 600)); }
  const browser = new CDP(version.webSocketDebuggerUrl);
  await browser.ready;
  return { proc, browser, userDir };
}

async function openPass(browser, baseUrl, opts, logs) {
  const webgl1 = !!opts.webgl1;
  const hostdom = !!opts.hostdom;
  const submode = opts.submode || '';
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
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  const qs = [];
  if (webgl1) qs.push('webgl1=1');
  if (hostdom) qs.push('hostdom=1');
  if (submode) qs.push('submode=' + encodeURIComponent(submode));
  const url = `${baseUrl}/__harness/index.html${qs.length ? '?' + qs.join('&') : ''}`;
  await send('Page.navigate', { url });

  async function evalVal(expression) {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('eval failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  }
  async function state() { return await evalVal('window.__harness && window.__harness.state ? window.__harness.state() : null'); }
  async function info() { return await evalVal('window.__harness ? window.__harness.info() : null'); }
  async function tap(x, y) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await sleep(60);
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  }
  async function shot(name) {
    const r = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
    const file = path.join(OUT, name);
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    return file;
  }
  async function close() {
    try { await browser.send('Target.closeTarget', { targetId }); } catch (e) { /* ignore */ }
  }
  return { send, evalVal, state, info, tap, shot, sessionId, targetId, close };
}

function mkCheck(name, ok, detail) { return { name, ok: !!ok, detail }; }

async function runPass(browser, baseUrl, opts, logs) {
  const webgl1 = !!opts.webgl1;
  const hostdom = !!opts.hostdom;
  const tag = hostdom ? 'hostdom' : (webgl1 ? 'webgl1' : 'webgl2');
  const p = await openPass(browser, baseUrl, opts, logs);
  const checks = [];
  const shots = [];

  // 等待就绪
  let ready = false;
  for (let i = 0; i < 200; i++) {
    const r = await p.evalVal('!!(window.__harness && window.__harness.ready)');
    if (r) { ready = true; break; }
    const failed = await p.evalVal('window.__harness && window.__harness.stage === "failed"');
    if (failed) break;
    await sleep(100);
  }
  checks.push(mkCheck('harness.ready', ready, { ready }));
  await sleep(900);

  const s0 = await p.state();
  shots.push(await p.shot(`harness-${tag}-initial.png`));

  if (!s0) {
    const inf = await p.info();
    return { tag, checks: checks.concat([mkCheck('harness.state', false, inf)]), shots, state: null, info: inf };
  }

  const btns = (s0.scene && s0.scene.buttons) || [];
  const btn = (id) => btns.find((b) => b.id === id);
  const center = (b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

  // 1) 发射（真实指针事件 -> wx.onTouch* -> 命中测试 -> 场景/音频/存储）
  let bFire = btn('fire');
  if (bFire) { const c = center(bFire); await p.tap(c.x, c.y); }
  await sleep(320);
  const sFire = await p.state();
  shots.push(await p.shot(`harness-${tag}-fire.png`));
  const scFire = (sFire && sFire.scene) || {};

  // 2) 音效
  let bBeep = btn('beep');
  if (bBeep) { const c = center(bBeep); await p.tap(c.x, c.y); }
  await sleep(140);

  // 3) 分包加载
  let bSub = btn('sub');
  if (bSub) { const c = center(bSub); await p.tap(c.x, c.y); }
  await sleep(650);
  const s1 = await p.state();
  shots.push(await p.shot(`harness-${tag}-final.png`));

  // 4) 生命周期：切后台暂停、回前台恢复
  const framesBeforeHide = s1.state.frames;
  await p.evalVal('window.__harness.hide()');
  await sleep(360);
  const sHidden1 = await p.state();
  await sleep(360);
  const sHidden2 = await p.state();
  await p.evalVal('window.__harness.show()');
  await sleep(520);
  const s2 = await p.state();

  // 5) 额外采样：切回后再取一次船体起伏范围（约 3.4s 累计）
  await sleep(500);
  const s3 = await p.state();
  const inf = await p.info();

  // 5b) webgl2 pass：实时轮询验证升空位移递增（断言用），再钉住发射时钟逐帧积累烟雾拍确定性画面帧
  let ascentShots = null;
  let launchFrames = null;
  if (tag === 'webgl2') {
    const sc3 = (s3 && s3.scene) || {};
    if (sc3.launchPhase === 'charge') {
      const waitUntilRise = async (minRise, maxMs) => {
        const t0 = Date.now();
        let st = null;
        while (Date.now() - t0 < maxMs) {
          st = await p.state();
          if (st && st.scene && st.scene.launchPhase === 'ascent' && st.scene.launchRisePx >= minRise) return st;
          await sleep(45);
        }
        return st || await p.state();
      };
      const pick = (st) => {
        const s = (st && st.scene) || {};
        return { phase: s.launchPhase, risePx: s.launchRisePx, throttle: s.launchThrottle, scale: s.rocketScale, alpha: Math.round((s.rocketAlpha || 0) * 1000) / 1000, y: s.rocketY, chip: s.chipText };
      };
      const sLift = await waitUntilRise(18, 4500);
      const sClimb = await waitUntilRise(50, 3000);
      const sHigh = await waitUntilRise(92, 3000);
      ascentShots = { liftoff: pick(sLift), climbing: pick(sClimb), ascent: pick(sHigh) };

      const pin = async (t, name, holdMs) => {
        await p.evalVal(`window.__harness.G.__spike.pinLaunch(${t})`);
        await sleep(holdMs || 800);
        const st = await p.state();
        const file = await p.shot(name);
        const sc = (st && st.scene) || {};
        const scale = sc.rocketScale || 1;
        return {
          file, t: Math.round(t * 1000) / 1000,
          phase: sc.launchPhase, risePx: sc.launchRisePx,
          launchHeight: sc.launchHeight,
          scale: Math.round(scale * 1000) / 1000,
          alpha: Math.round((sc.rocketAlpha || 0) * 1000) / 1000,
          y: Math.round((sc.rocketY || 0) * 10) / 10,
          noseY: Math.round(((sc.rocketY || 0) - 156 * scale) * 10) / 10,
          panelBottom: sc.panelBottom,
          chip: sc.chipText,
        };
      };
      const C = sc3.chargeSec, A = sc3.ascentSec;
      launchFrames = {};
      launchFrames.charge = await pin(C * 0.72, `harness-${tag}-launch-charge.png`);
      launchFrames.liftoff = await pin(C + A * 0.2, `harness-${tag}-launch-liftoff.png`);
      launchFrames.climb1 = await pin(C + A * 0.4, `harness-${tag}-launch-climb1.png`);
      launchFrames.climb2 = await pin(C + A * 0.56, `harness-${tag}-launch-climb2.png`);
      launchFrames.climb3 = await pin(C + A * 0.72, `harness-${tag}-launch-climb3.png`);
      launchFrames.exit = await pin(C + A * 0.88, `harness-${tag}-launch-exit.png`);
      for (const k of Object.keys(launchFrames)) shots.push(launchFrames[k].file);
      await p.evalVal('window.__harness.G.__spike.pinLaunch(-1)');
    }
  }

  // ---------- 断言 ----------
  const ep = s3.evalProbe || {};
  const patch = ep.patch || {};
  const glVer = String(s3.renderer.webGLVersion || '');
  const isGL2 = glVer.indexOf('WebGL 2.0') === 0;
  const isGL1 = glVer.indexOf('WebGL 1.0') === 0;
  const text = s3.text || {};
  const measured = text.measured || {};
  const sc = s3.scene || {};
  const st3 = s3.state || {};
  const audio = s3.audio || {};
  const worldErrors = [].concat(s3.errors || [], inf.errors || []);
  const life = s3.lifecycle || {};

  checks.push(mkCheck('errors.empty', worldErrors.length === 0, worldErrors.slice(0, 8)));
  checks.push(mkCheck('eval.poisonZero', inf.poison === 0, { poison: inf.poison, poisonLog: inf.poisonLog }));
  checks.push(mkCheck('eval.probeCounters', ep.shaderSync > 0 && ep.uniformSync > 0 && ep.particleUpdate > 0 && (ep.missing || []).length === 0,
    { shaderSync: ep.shaderSync, uniformSync: ep.uniformSync, uboSync: ep.uboSync, particleUpdate: ep.particleUpdate, missing: ep.missing }));
  const updaters = (ep.particleUpdaters || []).map((x) => x.join('/'));
  const hasDotsBranch = updaters.includes('G/g') || updaters.some((x) => x.startsWith('G/'));
  const hasGlowBranch = updaters.includes('d/x') || updaters.some((x) => x.startsWith('d/'));
  checks.push(mkCheck('eval.pixiPerfParticleBranches', hasDotsBranch && hasGlowBranch, { updaters, note: '原版 pixi-perf.js 专用无 eval 粒子布局分支命中（G/g = uvs 静态，d/x = uvs 动态）' }));
  checks.push(mkCheck('eval.uboCounterObserved', ep.uboSync > 0, { uboSync: ep.uboSync, note: '仅记录：WebGL1 下无 UBO 属预期' }));
  checks.push(mkCheck('eval.patchFlags', patch.unsafeEvalCheckPatched === true && patch.shaderSyncNoNewFunction === true && patch.particleUpdateNoNewFunction === true,
    { unsafeEvalCheckPatched: patch.unsafeEvalCheckPatched, shaderSyncNoNewFunction: patch.shaderSyncNoNewFunction, particleUpdateNoNewFunction: patch.particleUpdateNoNewFunction, polyfills: patch.polyfills }));
  checks.push(mkCheck('renderer.webglVersion', webgl1 ? isGL1 : isGL2, { got: glVer, glRenderer: s3.renderer.glRenderer, canvas: [s3.renderer.canvasWidth, s3.renderer.canvasHeight], resolution: s3.renderer.resolution }));
  checks.push(mkCheck('renderer.canvasSize', s3.renderer.canvasWidth === W * DPR && s3.renderer.canvasHeight === H * DPR, [s3.renderer.canvasWidth, s3.renderer.canvasHeight]));
  checks.push(mkCheck('pixi.version', s3.pixi && s3.pixi.version === '8.22.0', s3.pixi));
  checks.push(mkCheck('text.zhWrapAndMeasure', !!measured.lines && measured.lines >= 2 && text.wrapHeight > 20 && text.titleWidth > 0 && text.latinWidth > 0 && !measured.error,
    { wrapLines: text.wrapLines, wrapHeight: text.wrapHeight, measured: measured, titleWidth: text.titleWidth, latinWidth: text.latinWidth }));
  checks.push(mkCheck('atlas.frames', s3.atlas && s3.atlas.subTextures === 6 && s3.atlas.canvasSize[0] === 192 && s3.atlas.canvasSize[1] === 32, s3.atlas));
  checks.push(mkCheck('particles.layouts', sc.stars === 70 && sc.embers === 22, { stars: sc.stars, embers: sc.embers }));
  const bob = sc.shipBobRangePx || [0, 0];
  const tilt = sc.shipTiltRangeDeg || [0, 0];
  checks.push(mkCheck('ship.bobAndTilt', (bob[1] - bob[0]) >= 2.0 && (tilt[1] - tilt[0]) >= 0.6,
    { bobRangePx: bob, tiltRangeDeg: tilt, ampPx: sc.shipBobAmpPx, tiltAmpDeg: sc.shipTiltAmpDeg, period: sc.shipBobPeriodSec }));
  checks.push(mkCheck('input.fireTap', st3.fires === 1 && sFire && sFire.state.fires === 1 && sc.buttons.length === 3,
    { fires: st3.fires, firesAfterTap: sFire && sFire.state.fires, buttons: (sc.buttons || []).map((b) => b.id) }));
  checks.push(mkCheck('input.touchEvents', s3.input && s3.input.counts.down >= 3 && s3.input.counts.up >= 3, s3.input));
  checks.push(mkCheck('audio.webAudioBeeps', audio.available === true && audio.beeps >= 2 && audio.failed === 0 && inf.wxStats.audioCtxCount === 1,
    { available: audio.available, beeps: audio.beeps, failed: audio.failed, audioCtxCount: inf.wxStats.audioCtxCount }));
  checks.push(mkCheck('subpackage.loaded', st3.subLoaded === true && st3.sub && st3.sub.title === '远征集结' && inf.wxStats.loadSubpackageCalls.includes('expedition') && /分包：已加载/.test(sc.text || ''),
    { subLoaded: st3.subLoaded, sub: st3.sub, calls: inf.wxStats.loadSubpackageCalls, sceneText: sc.text }));
  checks.push(mkCheck('storage.roundTrip', s3.storage && s3.storage.probe === 1 && s3.storage.stats.writes >= 1, s3.storage));
  checks.push(mkCheck('money.format', s3.moneySamples && s3.moneySamples.zero === '$0.00' && s3.moneySamples.small === '$0.75' && s3.moneySamples.ten === '$12' &&
    s3.moneySamples.k120 === '$1.20K' && s3.moneySamples.k123 === '$12.3K' && s3.moneySamples.m123 === '$1.23M' && s3.moneySamples.neg === '-$1.20K', s3.moneySamples));
  checks.push(mkCheck('lifecycle.pauseResume', sHidden1.state.frames === sHidden2.state.frames && s2.state.frames > sHidden2.state.frames && life.hidden === 1 && life.shown === 1,
    { framesBeforeHide, hidden1: sHidden1.state.frames, hidden2: sHidden2.state.frames, afterShow: s2.state.frames, life }));
  checks.push(mkCheck('fps.headless', st3.fps >= 20, { fps: st3.fps, frames: st3.frames, elapsed: st3.elapsed }));
  checks.push(mkCheck('boot.timings', typeof s3.boot.firstFrameMs === 'number' && s3.boot.firstFrameMs < 5000, s3.boot));

  // ---------- 新增：发射手感（蓄能保持 -> 二次曲线升空） ----------
  checks.push(mkCheck('launch.chargeHold',
    scFire.launchPhase === 'charge' && scFire.launchThrottle > 0.05 && scFire.launchRisePx === 0 &&
    Math.abs((scFire.rocketY || 0) - (scFire.rocketBaseY || 0)) < 0.8 && scFire.chargeSec === 3.75 && scFire.ascentSec === 2.6,
    { phase: scFire.launchPhase, throttle: scFire.launchThrottle, charge: scFire.launchCharge, risePx: scFire.launchRisePx, rocketY: scFire.rocketY, rocketBaseY: scFire.rocketBaseY, chargeSec: scFire.chargeSec, ascentSec: scFire.ascentSec, chip: scFire.chipText }));

  // 纯函数采样：验证升空位移 ∝ t²（与原作 Kt·M² 一致），并确认点火蓄能阶段位移恒为 0
  let model = null;
  try {
    model = await p.evalVal(`(function () {
      var api = window.__harness && window.__harness.G && window.__harness.G.__spike;
      if (!api || typeof api.sampleLaunch !== 'function') return null;
      var s0 = api.sampleLaunch(0);
      if (!s0) return null;
      var C = s0.chargeSec, A = s0.ascentSec, LH = s0.launchHeight;
      var ts = [0.5, 1.0, 3.7, C, C + A * 0.25, C + A * 0.5, C + A * 0.75, C + A - 0.001, C + A + 0.1];
      var out = [];
      for (var i = 0; i < ts.length; i++) {
        var r = api.sampleLaunch(ts[i]);
        out.push({ t: ts[i], phase: r.phase, risePx: r.risePx, throttle: r.throttle, scale: r.scale, m: r.m, charge: r.charge });
      }
      return { chargeSec: C, ascentSec: A, launchHeight: LH, points: out };
    })()`);
  } catch (e) { model = null; }
  let quadOk = false;
  let quadDetail = { error: 'sampleLaunch unavailable', scene: { chargeSec: sc.chargeSec, ascentSec: sc.ascentSec, launchHeight: sc.launchHeight } };
  if (model && Array.isArray(model.points) && model.points.length === 9) {
    const pts = model.points;
    const LH = model.launchHeight;
    const d1 = pts[4].risePx / LH;
    const d2 = pts[5].risePx / LH;
    const d3 = pts[6].risePx / LH;
    const d4 = pts[7].risePx / LH;
    quadOk = model.chargeSec === 3.75 && model.ascentSec === 2.6 && LH > 120 &&
      pts[0].phase === 'charge' && pts[0].risePx === 0 && pts[0].throttle > 0.05 && pts[0].throttle < 0.2 &&
      pts[1].phase === 'charge' && pts[1].risePx === 0 && pts[1].throttle > pts[0].throttle &&
      pts[2].phase === 'charge' && pts[2].risePx === 0 &&
      pts[3].phase === 'ascent' && pts[3].risePx === 0 && pts[3].m === 0 &&
      pts[4].phase === 'ascent' && Math.abs(d1 - 0.0625) < 0.002 &&
      pts[5].phase === 'ascent' && Math.abs(d2 - 0.25) < 0.004 &&
      pts[6].phase === 'ascent' && Math.abs(d3 - 0.5625) < 0.008 &&
      pts[7].phase === 'ascent' && Math.abs(d4 - 1) < 0.004 &&
      pts[8].phase === 'idle';
    quadDetail = {
      chargeSec: model.chargeSec, ascentSec: model.ascentSec, launchHeight: LH,
      riseFracAtQuarterSteps: [d1, d2, d3, d4], expect: [0.0625, 0.25, 0.5625, 1],
      throttles: [pts[0].throttle, pts[1].throttle, pts[4].throttle, pts[7].throttle],
      note: '点火蓄能 3.75s 位移恒 0；升空 2.6s 位移 ∝ t²（零初速匀加速，原作 Kt·M²）'
    };
  }
  checks.push(mkCheck('launch.quadraticModel', quadOk, quadDetail));

  if (ascentShots) {
    const L = ascentShots.liftoff;
    const C = ascentShots.climbing;
    const A = ascentShots.ascent;
    checks.push(mkCheck('launch.ascentProgression',
      L.phase === 'ascent' && C.phase === 'ascent' && A.phase === 'ascent' &&
      L.risePx >= 18 && C.risePx > L.risePx && A.risePx > C.risePx &&
      C.throttle >= L.throttle && A.throttle >= C.throttle &&
      L.alpha >= 0.95 && C.alpha >= 0.4 && A.alpha <= C.alpha + 0.05 &&
      typeof A.chip === 'string' && /升空加速/.test(A.chip),
      ascentShots));
  }

  // ---------- 新增：分包点击可见反馈 / 美术程序化纹理 ----------
  checks.push(mkCheck('subpackage.feedback',
    st3.subClicks >= 1 && st3.subPhase === 'loaded' && st3.subEntry === true &&
    Array.isArray(st3.subLog) && st3.subLog.indexOf('click#1') >= 0 && st3.subLog.indexOf('success') >= 0 &&
    sc.subPhase === 'loaded' && sc.bannerText === sc.text && /分包：已加载/.test(sc.bannerText || '') &&
    st3.lastHit && st3.lastHit.id === 'sub',
    { clicks: st3.subClicks, phase: st3.subPhase, entry: st3.subEntry, log: st3.subLog, banner: sc.bannerText, bannerPhase: sc.subPhase, lastHit: st3.lastHit, btn: (sc.buttons || []).filter((b) => b.id === 'sub') }));
  checks.push(mkCheck('art.proceduralTextures',
    !!(sc.art && sc.art.textures >= 10 && sc.art.puffs >= 30 && sc.art.sparks >= 12),
    sc.art));
  if (launchFrames) {
    const F = launchFrames;
    // climb2 钉在升空 56% 时刻（m=0.56 -> 位移占比 m²=0.3136），按相对升空高度校验，避免布局变化后阈值失真
    const c2Frac = F.climb2.launchHeight > 0 ? F.climb2.risePx / F.climb2.launchHeight : 0;
    checks.push(mkCheck('launch.pinnedFramesVisible',
      F.charge && F.charge.phase === 'charge' && /点火蓄能/.test(F.charge.chip || '') && F.charge.panelBottom <= 170 &&
      F.liftoff.phase === 'ascent' && F.climb1.phase === 'ascent' && F.climb2.phase === 'ascent' &&
      F.liftoff.alpha === 1 && F.climb1.alpha === 1 && F.climb2.alpha === 1 && F.exit.alpha === 1 &&
      F.liftoff.risePx < F.climb1.risePx && F.climb1.risePx < F.climb2.risePx && F.climb2.risePx < F.climb3.risePx && F.climb3.risePx < F.exit.risePx &&
      Math.abs(c2Frac - 0.3136) < 0.01 && F.climb2.noseY > F.climb2.panelBottom &&
      /升空加速/.test(F.climb2.chip || '') &&
      F.exit.noseY < F.exit.panelBottom && F.exit.y > F.exit.panelBottom && F.exit.panelBottom <= 170,
      Object.assign({ climb2RiseFrac: Math.round(c2Frac * 10000) / 10000, expectFrac: 0.3136 }, launchFrames)));
  }

  await p.close();
  return {
    tag,
    url: baseUrl,
    checks,
    shots,
    snapshot: s3,
    info: inf,
    summary: {
      webGLVersion: glVer,
      glRenderer: s3.renderer.glRenderer,
      firstFrameMs: s3.boot.firstFrameMs,
      fps: st3.fps,
      evalProbe: ep,
      text: { wrapLines: text.wrapLines, wrapHeight: text.wrapHeight, measured: measured, titleWidth: text.titleWidth, latinWidth: text.latinWidth },
      ship: { bobRangePx: bob, tiltRangeDeg: tilt },
      audio: { available: audio.available, beeps: audio.beeps, failed: audio.failed },
      sub: st3.sub,
      fires: st3.fires,
      poison: inf.poison,
      launch: {
        chargeSec: sc.chargeSec, ascentSec: sc.ascentSec, launchHeight: sc.launchHeight,
        panelBottom: sc.panelBottom,
        ascentShots: ascentShots, launchFrames: launchFrames, quadratic: quadDetail
      },
      art: sc.art
    },
  };
}

// 分包异常场景：fail / hang（5s 无回调 -> 超时）/ noentry（入口未执行），验证主包侧始终给出可见反馈
async function runSubProbe(browser, baseUrl, mode, logs) {
  const p = await openPass(browser, baseUrl, { webgl1: false, hostdom: false, submode: mode }, logs);
  let ready = false;
  for (let i = 0; i < 200; i++) {
    const r = await p.evalVal('!!(window.__harness && window.__harness.ready)');
    if (r) { ready = true; break; }
    const failed = await p.evalVal('window.__harness && window.__harness.stage === "failed"');
    if (failed) break;
    await sleep(100);
  }
  await sleep(380);
  const s0 = await p.state();
  const b = s0 && s0.scene && (s0.scene.buttons || []).find((x) => x.id === 'sub');
  if (b) { const c = { x: b.x + b.w / 2, y: b.y + b.h / 2 }; await p.tap(c.x, c.y); }
  let mid = null;
  if (mode === 'hang') {
    await sleep(320);
    const sMid = await p.state();
    const scMid = (sMid && sMid.scene) || {};
    const stMid = (sMid && sMid.state) || {};
    mid = { banner: scMid.bannerText, subPhase: scMid.subPhase, progress: stMid.subProgress, btnLabel: ((scMid.buttons || []).find((x) => x.id === 'sub') || {}).label };
    await sleep(5200);
  } else {
    await sleep(420);
  }
  const s1 = await p.state();
  const shot = await p.shot(`harness-sub-${mode}.png`);
  const inf = await p.info();
  const st = (s1 && s1.state) || {};
  const sc = (s1 && s1.scene) || {};
  const errs = [].concat((s1 && s1.errors) || [], (inf && inf.errors) || []);
  let ok = ready && !!s1 && errs.length === 0 && st.subClicks === 1 && st.lastHit && st.lastHit.id === 'sub';
  if (mode === 'fail') {
    ok = ok && st.subPhase === 'failed' && !!st.subError && sc.subPhase === 'failed' &&
      /分包：加载失败/.test(sc.bannerText || '') && (st.subLog || []).indexOf('fail') >= 0 && (st.subLog || []).indexOf('progress:40') >= 0;
  } else if (mode === 'hang') {
    ok = ok && !!mid && /分包：加载中/.test(mid.banner || '') && mid.btnLabel === '加载中…' &&
      st.subPhase === 'failed' && /超时/.test(sc.bannerText || '') && /timeout|超时/i.test(st.subError || '') &&
      (st.subLog || []).indexOf('timeout') >= 0;
  } else if (mode === 'noentry') {
    ok = ok && st.subPhase === 'failed' && st.subEntry === false && /入口未执行/.test(sc.bannerText || '');
  }
  await p.close();
  return {
    tag: 'subprobe-' + mode,
    checks: [mkCheck('subpackage.' + mode + 'Feedback', ok, {
      mode, clicks: st.subClicks, phase: st.subPhase, error: st.subError, log: st.subLog,
      banner: sc.bannerText, bannerPhase: sc.subPhase, btnLabel: ((sc.buttons || []).find((x) => x.id === 'sub') || {}).label,
      mid: mid, lastHit: st.lastHit, errors: errs.slice(0, 4)
    })],
    shots: [shot],
    snapshot: s1,
    pass: ok,
  };
}

async function main() {
  if (!CHROME) { console.error('未找到 Chrome/Chromium 可执行文件（可用环境变量 IRL_CHROME 指定）'); process.exit(2); }
  fs.mkdirSync(OUT, { recursive: true });
  const { server, port } = await startServer();
  const baseUrl = `http://127.0.0.1:${port}`;
  const chromePort = await freePort();
  const logs = [];
  const { proc, browser, userDir } = await launchChrome(chromePort, logs);
  const report = { generatedAt: new Date().toISOString(), chrome: CHROME, viewport: { W, H, DPR }, passes: {}, logs };
  let allOk = true;
  const ONLY = process.env.HARNESS_ONLY ? process.env.HARNESS_ONLY.split(',') : null;
  try {
    // 三个 pass：webgl2 / webgl1 / hostdom（模拟微信开发者工具暴露宿主 document 的环境，回归 Px() 的 document.body.contains 问题）
    for (const opts of [{ webgl1: false, hostdom: false }, { webgl1: true, hostdom: false }, { webgl1: false, hostdom: true }]) {
      if (ONLY && !ONLY.includes(opts.hostdom ? 'hostdom' : (opts.webgl1 ? 'webgl1' : 'webgl2'))) continue;
      const tag = opts.hostdom ? 'hostdom' : (opts.webgl1 ? 'webgl1' : 'webgl2');
      console.log(`\n=== pass ${tag} ===`);
      const r = await runPass(browser, baseUrl, opts, logs);
      report.passes[tag] = r;
      for (const c of r.checks) {
        console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}`);
        if (!c.ok) console.log('      ', String(JSON.stringify(c.detail) ?? 'undefined').slice(0, 500));
      }
      const required = r.checks.filter((c) => c.name !== 'eval.uboCounterObserved');
      const passOk = required.every((c) => c.ok);
      report.passes[tag].pass = passOk;
      if (!passOk) allOk = false;
      console.log(`pass ${tag}: ${passOk ? 'PASS' : 'FAIL'}  (ubo counter: ${r.summary?.evalProbe?.uboSync})`);
    }
    // 分包异常场景（fail / noentry / hang）：验证点击必有可见反馈与 5s 超时兜底
    for (const mode of ['fail', 'noentry', 'hang']) {
      const tag = 'subprobe-' + mode;
      if (ONLY && !ONLY.includes(tag)) continue;
      console.log(`\n=== pass ${tag} ===`);
      const r = await runSubProbe(browser, baseUrl, mode, logs);
      report.passes[tag] = r;
      for (const c of r.checks) {
        console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}`);
        if (!c.ok) console.log('      ', String(JSON.stringify(c.detail) ?? 'undefined').slice(0, 600));
      }
      const passOk = r.checks.every((c) => c.ok);
      report.passes[tag].pass = passOk;
      if (!passOk) allOk = false;
      console.log(`pass ${tag}: ${passOk ? 'PASS' : 'FAIL'}`);
    }
  } catch (e) {
    allOk = false;
    report.fatal = String(e && e.stack || e);
    console.error('FATAL', e);
  } finally {
    report.pass = allOk;
    fs.writeFileSync(path.join(OUT, 'harness-report.json'), JSON.stringify(report, null, 2) + '\n');
    try { browser.ws.close(); } catch (e) { /* ignore */ }
    try { proc.kill('SIGKILL'); } catch (e) { /* ignore */ }
    server.close();
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
  console.log(`\nreport -> ${path.join(OUT, 'harness-report.json')}`);
  console.log(`RESULT: ${allOk ? 'PASS' : 'FAIL'}`);
  process.exit(allOk ? 0 : 1);
}

main();

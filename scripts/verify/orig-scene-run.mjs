#!/usr/bin/env node
// M1-1 原场景实跑验证：在 Chrome 无头 + 类小游戏沙箱（无 DOM/BOM、Function/eval 投毒）中
// 执行 experiments/m1-orig/bundle.js（原版逻辑 + 原版 venue 场景），验证首帧渲染、持续帧循环与基础数值。
// 产出：artifacts/m1/orig-scene-report.json 与 orig-venue-*.png。
// 用法：node scripts/verify/orig-scene-run.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MINI = path.join(ROOT, 'minigame');
const HARNESS_DIR = path.join(ROOT, 'scripts', 'harness');
const ORIG_DIR = path.join(ROOT, 'experiments', 'm1-orig');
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

function startServer() {
  const server = http.createServer((req, res) => {
    try {
      const u = new URL(req.url, 'http://127.0.0.1');
      const p = decodeURIComponent(u.pathname);
      let rootDir, rel;
      if (p === '/' || p === '/orig.html') { rootDir = HARNESS_DIR; rel = 'orig.html'; }
      else if (p.startsWith('/__harness/')) { rootDir = HARNESS_DIR; rel = p.slice('/__harness/'.length); }
      else if (p.startsWith('/__orig/')) { rootDir = ORIG_DIR; rel = p.slice('/__orig/'.length); }
      else if (p.startsWith('/__minigame/')) { rootDir = MINI; rel = p.slice('/__minigame/'.length); }
      else { res.writeHead(404); res.end('not found: ' + p); return; }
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
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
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
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sh-m1-chrome-'));
  const args = [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${userDir}`,
    '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio',
    '--autoplay-policy=no-user-gesture-required', '--disable-background-networking',
    '--disable-component-update', '--disable-sync', '--disable-extensions',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
    '--disable-accelerated-2d-canvas',
    // 本机沙箱下 GPU 辅助进程偶发 sandbox initialization failed（exit_code=6）：GPU 入主进程并关闭其沙箱
    '--in-process-gpu', '--no-sandbox', '--disable-gpu-sandbox',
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

function mkCheck(name, ok, detail) { return { name, ok: !!ok, detail }; }

function readPatchReport() {
  const p = path.join(ORIG_DIR, 'patch-report.json');
  if (!fs.existsSync(p)) return null;
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return { parseError: String(e) }; }
}

async function main() {
  if (!CHROME) { console.error('未找到 Chrome/Chromium 可执行文件（可用环境变量 IRL_CHROME 指定）'); process.exit(2); }
  fs.mkdirSync(OUT, { recursive: true });
  const patchReport = readPatchReport();
  const { server, port } = await startServer();
  const baseUrl = `http://127.0.0.1:${port}`;
  const chromePort = await freePort();
  const logs = [];
  const { proc, browser, userDir } = await launchChrome(chromePort);
  const report = {
    generatedAt: new Date().toISOString(), chrome: CHROME, viewport: { W, H, DPR }, url: baseUrl + '/__harness/orig.html',
    note: '原版 venue 场景实跑（M1 spike 实验产物，非最终产品界面）',
    checks: [], shots: [], logs, patchReport: patchReport ? { residualOk: patchReport.residualOk, residual: patchReport.residual, bundle: patchReport.bundle, patches: (patchReport.patches || []).length } : null,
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
    await send('Page.navigate', { url: `${baseUrl}/__harness/orig.html` });

    async function evalVal(expression) {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error('eval failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
      return r.result.value;
    }
    async function state() { return await evalVal('window.__orig && window.__orig.state ? window.__orig.state() : null'); }
    async function info() { return await evalVal('window.__orig ? window.__orig.info() : null'); }
    async function shot(name) {
      const r = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
      const file = path.join(OUT, name);
      fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
      return file;
    }

    // 等待 boot 完成（或失败）
    let ready = false;
    for (let i = 0; i < 400; i++) {
      const st = await evalVal('window.__orig ? window.__orig.stage : "none"');
      if (st === 'running') { ready = true; break; }
      if (st === 'failed') break;
      await sleep(100);
    }
    const bootInfo = await info();
    report.boot = { ready, stage: bootInfo && bootInfo.stage, errors: bootInfo && bootInfo.errors, logs: (bootInfo && bootInfo.logs || []).slice(-20) };

    let s0 = null, s1 = null, inf = null, shots = [];
    let reveal = null, initial = null, later = null;
    if (ready) {
      await sleep(320);
      reveal = await shot('orig-venue-reveal.png');
      await sleep(1100);
      s0 = await state();
      initial = await shot('orig-venue-initial.png');
      await sleep(3000);
      s1 = await state();
      later = await shot('orig-venue-later.png');
      shots = [reveal, initial, later];
      inf = await info();
    } else {
      shots.push(await shot('orig-venue-failed.png'));
      inf = bootInfo;
      s1 = await state();
    }
    report.shots = shots;
    report.snapshotInitial = s0;
    report.snapshotLater = s1;
    report.info = inf;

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
    const errs = [].concat((s1 && s1.errors) || [], (inf && inf.errors) || [], report.boot.errors || []);
    const sp = (inf && inf.scopeProbe) || {};

    report.checks.push(mkCheck('boot.ready', ready && s1 && s1.igReady === true, { ready, stage: bootInfo && bootInfo.stage }));
    report.checks.push(mkCheck('errors.empty', errs.length === 0, errs.slice(0, 6)));
    report.checks.push(mkCheck('eval.poisonZero', inf && inf.poison === 0, { poison: inf && inf.poison, poisonLog: inf && inf.poisonLog }));
    report.checks.push(mkCheck('scope.noDomBom',
      sp.document === 'undefined' && sp.window === 'undefined' && sp.localStorage === 'undefined' &&
      sp.ResizeObserver === 'undefined' && sp.getComputedStyle === 'undefined' && sp.navigator === 'undefined' &&
      sp.location === 'undefined' && sp.matchMedia === 'undefined' && sp.fetch === 'undefined' &&
      sp.devicePixelRatio === 'undefined' && sp.globalThisIsG === true && sp.PIXI === 'object' && sp.OH === 'object',
      sp));
    const rz = patchReport && patchReport.residual;
    report.checks.push(mkCheck('bundle.noDomTokens',
      !!patchReport && patchReport.residualOk === true && rz && rz['document.'] === 0 && rz['getComputedStyle'] === 0 &&
      rz['ResizeObserver'] === 0 && rz['createElementNS'] === 0 && rz['localStorage'] === 0 && rz['window.'] === 0 && rz['window(bare)'] === 0,
      patchReport ? { residualOk: patchReport.residualOk, residual: rz, bundle: patchReport.bundle } : null));
    report.checks.push(mkCheck('pixi.version', rnd.pixi === '8.22.0' && inf && inf.pixiVersion === '8.22.0', { state: rnd.pixi, info: inf && inf.pixiVersion }));
    const gl = (inf && inf.gl) || {};
    report.checks.push(mkCheck('renderer.webgl2',
      rnd.resolution === DPR && rnd.width === W && rnd.height === H &&
      gl.canvasWidth === W * DPR && gl.canvasHeight === H * DPR &&
      gl.drawingBufferWidth === W * DPR && gl.drawingBufferHeight === H * DPR &&
      /^WebGL 2\.0/.test(String(gl.version || '')),
      { renderer: rnd, gl, adapter: inf && inf.adapter }));
    report.checks.push(mkCheck('scene.venue',
      sc.id === 'venue' && sc.sceneOf1 === 'venue' && sc.tier === 1 && sc.simVenue === true &&
      lay.keys >= 87 && lay.cols === 1 && lay.owned === 1 && lay.gateW > 0 && lay.gateSig === '' &&
      cam.k > 0.5 && cam.k < 2 && cam.scrollMax === 0,
      { scene: sc, layout: lay, camera: cam }));
    report.checks.push(mkCheck('render.frames',
      perf.renders >= 20 && perf.pageFrames >= 20 && perf.fps >= 12 && perf.pageElapsed >= 2.0 && perf.msUpd < 50 && perf.msRen < 50,
      { perf, gl }));
    report.checks.push(mkCheck('draw.layers', layers.static >= 5 && layers.mov === 0 && layers.dyn >= 10 && dyn.keyState === 3, { layers, dyn }));
    report.checks.push(mkCheck('sim.advanced', sim.t >= 1.5 && sim.tick >= 25 && sim.units >= 1, sim));
    report.checks.push(mkCheck('palette.fromCss', colors.keys === 19 && colors.teal === 0x63d3dc && colors.ink === 0xe9edf2 && colors.out === 0x46e08a && colors.tok === 0xffb23e,
      { colors }));
    report.checks.push(mkCheck('textures.built', tex.keys >= 12 && Array.isArray(tex.names) && tex.names.includes('dot') && tex.names.includes('tile') && tex.names.includes('grid'), { keys: tex.keys, names: tex.names }));
    report.checks.push(mkCheck('eval.probeCounters', inf && inf.evalProbe && inf.evalProbe.shaderSync > 0 && inf.evalProbe.uniformSync > 0 && (inf.evalProbe.missing || []).length === 0 && inf.evalProbe.patch && inf.evalProbe.patch.unsafeEvalCheckPatched === true,
      inf && inf.evalProbe ? { shaderSync: inf.evalProbe.shaderSync, uniformSync: inf.evalProbe.uniformSync, uboSync: inf.evalProbe.uboSync, particleUpdate: inf.evalProbe.particleUpdate, missing: inf.evalProbe.missing, patch: inf.evalProbe.patch } : null));
    report.checks.push(mkCheck('wx.canvasOrder', inf && inf.wxStats && inf.wxStats.canvasCount >= 2 && gl.canvasWidth === W * DPR, { wxStats: inf && inf.wxStats, gl }));
    const shotHashes = shots.map((f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'));
    report.shotHashes = shotHashes;
    const hashOf = (f) => (f ? crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') : null);
    report.checks.push(mkCheck('shots.saved', shots.length >= 2 && shots.every((f) => fs.existsSync(f) && fs.statSync(f).size > 20000), { shots, sizes: shots.map((f) => fs.statSync(f).size) }));
    report.checks.push(mkCheck('shots.animates', !!initial && !!later && hashOf(initial) !== hashOf(later), { reveal: hashOf(reveal), initial: hashOf(initial), later: hashOf(later) }));

    allOk = report.checks.every((c) => c.ok);
  } catch (e) {
    allOk = false;
    report.fatal = String(e && e.stack || e);
    console.error('FATAL', e);
  } finally {
    report.pass = allOk;
    fs.writeFileSync(path.join(OUT, 'orig-scene-report.json'), JSON.stringify(report, null, 2) + '\n');
    try { browser.ws.close(); } catch (e) { /* ignore */ }
    try { proc.kill('SIGKILL'); } catch (e) { /* ignore */ }
    server.close();
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
  for (const c of report.checks) {
    console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}`);
    if (!c.ok) console.log('      ', String(JSON.stringify(c.detail) ?? 'undefined').slice(0, 900));
  }
  console.log(`\nreport -> ${path.join(OUT, 'orig-scene-report.json')}`);
  console.log(`RESULT: ${allOk ? 'PASS' : 'FAIL'}`);
  process.exit(allOk ? 0 : 1);
}

main();

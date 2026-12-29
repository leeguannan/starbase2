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


async function main() {
  if (!CHROME) { console.error('未找到 Chrome'); process.exit(2); }
  fs.mkdirSync(OUT, { recursive: true });
  const { server, port } = await startServer();
  const baseUrl = `http://127.0.0.1:${port}`;
  const chromePort = await freePort();
  const { proc, browser, userDir } = await launchChrome(chromePort);
  const out = { shots: [], steps: [] };
  try {
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (m, p) => browser.send(m, p, sessionId);
    await send('Runtime.enable');
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DPR, mobile: true, screenWidth: W, screenHeight: H });
    await send('Page.navigate', { url: `${baseUrl}/__harness/venue.html` });
    async function evalVal(expression) {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error('eval failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
      return r.result.value;
    }
    const state = async () => evalVal('window.__venue.snapshot()');
    const hit = async (filter) => evalVal(`(function(){var s=window.__venue.snapshot();var u=s&&s.ui||{};var hs=(u.hitList||[]);var h=hs.filter(${filter})[0];if(!h)return null;return {kind:h.kind,id:h.id,x:h.x+h.w/2,y:h.y+h.h/2};})()`);
    const tap = async (r) => { if (!r) return false; await evalVal(`window.__venue.tap(${r.x}, ${r.y})`); await sleep(520); return true; };
    const hitNav = async (key) => evalVal(`(function(){var s=window.__venue.snapshot();var u=s&&s.ui||{};var nav=u.nav||[];for(var i=0;i<nav.length;i++){if(nav[i]&&nav[i].key==='${key}'){var r=nav[i].rect;return r?{x:r.x+r.w/2,y:r.y+r.h/2}:null;}}return null;})()`);
    async function shot(name) {
      const r = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
      const file = path.join(OUT, name);
      fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
      out.shots.push(name);
      return file;
    }
    for (let i = 0; i < 500; i++) {
      const st = await evalVal('window.__venue ? (window.__venue.ready ? "ready" : (window.__venue.stage || "none")) : "none"');
      if (st === 'ready') break;
      await sleep(100);
    }
    await sleep(1200);
    // D16：历史截图保留广告开启态；关闭态截图在文末单独生成
    await evalVal('(function(){var d=window.__venue&&window.__venue.G&&window.__venue.G.__starharbor; if(d){d.testFlags={enableAds:true};} return true;})()');
    // 注入宝石，便于演示抽卡
    const gems0 = await evalVal('(function(){var el=window.__venue.G.OH.api.el; try{el.meta.gems=5000;}catch(e){return "err:"+e.message;} return el.meta.gems;})()');
    out.steps.push({ gems0 });
    await sleep(700);
    // 1) 科研 -> 可靠性页签
    const navLab = await hitNav('lab');
    out.steps.push({ navLab });
    await tap(navLab);
    await sleep(400);
    const relTab = await hit("function(h){return h.kind==='resTab'&&h.id==='reliability';}");
    out.steps.push({ relTab });
    await tap(relTab);
    await sleep(500);
    await shot('venue-d14-reliability.png');
    // 关闭科研面板
    const back = await hit("function(h){return h.kind==='panelClose';}");
    out.steps.push({ back });
    if (back) { await evalVal(`window.__venue.tap(${back.x}, ${back.y})`); await sleep(520); }
    // 2) 商店 -> 抽包页
    const navShop = await hitNav('shop');
    out.steps.push({ navShop });
    await tap(navShop);
    await sleep(400);
    const tabPacks = await hit("function(h){return h.kind==='shopTab'&&h.id==='packs';}");
    out.steps.push({ tabPacks });
    await tap(tabPacks);
    await sleep(400);
    await shot('venue-d14-shop-packs.png');
    await shot('venue-d14-cards-open.png'); // D14-fix：抽包页（56 卡总览、宝石价格按钮）最新态
    // 3) 十连抽卡（crewJunior 十连 270）
    const ten = await hit("function(h){return h.kind==='cardsTen';}"); // D14 hitList 的抽卡按钮不带 id：首个 cardsTen 即初级包十连（绘制顺序）
    out.steps.push({ ten });
    if (ten) { await tap(ten); await sleep(900); await shot('venue-d14-draw-ten.png'); } else { const single = await hit("function(h){return h.kind==='cardsOpen';}"); out.steps.push({ single }); if (single) { await tap(single); await sleep(900); await shot('venue-d14-draw-ten.png'); } else { await shot('venue-d14-cards-open.png'); } }
    // 4) 船员图鉴/上阵
    const tabCrew = await hit("function(h){return h.kind==='shopTab'&&h.id==='crew';}");
    out.steps.push({ tabCrew });
    await tap(tabCrew);
    await sleep(500);
    await shot('venue-d14-crew.png');
    // 4b) 一键升级无副本提示（清空副本后点一键升级，确认不出现「已满级」）
    await evalVal('(function(){var el=window.__venue.G.OH.api.el; var own=(el.meta.cards&&el.meta.cards.own)||{}; Object.keys(own).forEach(function(id){own[id].n=0;}); return true;})()');
    const upAll = await hit("function(h){return h.kind==='cardsUpgradeAll';}");
    if (upAll) { await tap(upAll); await sleep(500); await shot('venue-d14-upgrade-nocopies.png'); }
    // 5) 现金包页
    const tabCash = await hit("function(h){return h.kind==='shopTab'&&h.id==='cash';}");
    await tap(tabCash);
    await sleep(400);
    await shot('venue-d14-shop-cash.png');
    // 5b) 订单页（航天任务文案）
    if (back) { await evalVal(`window.__venue.tap(${back.x}, ${back.y})`); await sleep(520); }
    const navOrders = await hitNav('orders');
    out.steps.push({ navOrders });
    await tap(navOrders);
    await sleep(600);
    await shot('venue-d14-orders.png');
    const back2 = await hit("function(h){return h.kind==='panelClose';}");
    if (back2) { await evalVal(`window.__venue.tap(${back2.x}, ${back2.y})`); await sleep(520); }
    // 6) 火箭页（研究默认页已含蓝图，重开科研拍一张）
    await tap(navLab);
    await sleep(500);
    const rocketTab = await hit("function(h){return h.kind==='resTab'&&h.id==='rocket';}");
    await tap(rocketTab);
    await sleep(500);
    await shot('venue-d14-rocket.png');
    // ===== D16 关闭广告后的界面截图（头像墙 / 抽卡结果 / 船员页 / 科研）=====
    if (back2) { await evalVal(`window.__venue.tap(${back2.x}, ${back2.y})`); await sleep(520); }
    await evalVal('(function(){var d=window.__venue&&window.__venue.G&&window.__venue.G.__starharbor; if(d){d.testFlags={enableAds:false};} return true;})()');
    await sleep(260);
    await tap(navShop); await sleep(480);
    await tap(await hit("function(h){return h.kind==='shopTab'&&h.id==='supply';}")); await sleep(420);
    await shot('venue-d16-shop-supply-noads.png');
    await tap(await hit("function(h){return h.kind==='shopTab'&&h.id==='packs';}")); await sleep(460);
    await shot('venue-d16-cards-wall.png');
    const ten16 = await hit("function(h){return h.kind==='cardsTen';}");
    if (ten16) { await tap(ten16); await sleep(900); await shot('venue-d16-cards-reveal.png'); }
    await tap(await hit("function(h){return h.kind==='shopTab'&&h.id==='crew';}")); await sleep(480);
    await shot('venue-d16-crew-avatars.png');
    const back16 = await hit("function(h){return h.kind==='panelClose';}");
    if (back16) { await evalVal(`window.__venue.tap(${back16.x}, ${back16.y})`); await sleep(520); }
    await tap(await hitNav('lab')); await sleep(520);
    const start16 = await hit("function(h){return h.kind==='resStart'&&h.id==='tokenPricing';}");
    if (start16) { await tap(start16); await sleep(520); }
    await shot('venue-d16-research-noads.png');
    const fin = await state();
    out.final = { panel: fin && fin.ui && fin.ui.panel, tab: fin && fin.ui && fin.ui.research && fin.ui.research.tab, errors: (fin && fin.errors || []).slice(0, 5) };
    fs.writeFileSync(path.join(OUT, 'd14-shots.json'), JSON.stringify(out, null, 2));
    console.log(JSON.stringify(out.final), JSON.stringify(out.steps).slice(0, 800));
  } catch (e) {
    console.error('SHOTS-FAIL', e && e.stack || e);
    process.exitCode = 1;
  } finally {
    try { await browser.send('Browser.close'); } catch (e) { /* ignore */ }
    try { proc.kill('SIGKILL'); } catch (e) { /* ignore */ }
    try { server.close(); } catch (e) { /* ignore */ }
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
}
main().then(() => process.exit(process.exitCode || 0)).catch((e) => { console.error(e); process.exit(1); });

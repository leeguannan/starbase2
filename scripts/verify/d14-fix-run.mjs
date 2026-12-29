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
  const out = { checks: [], errors: [] };
  const check = (name, ok, detail) => {
    out.checks.push({ name, ok: !!ok, detail: detail === undefined ? null : detail });
    console.log((ok ? 'PASS' : 'FAIL') + '  ' + name);
    if (!ok) console.log('      ' + String(JSON.stringify(detail)).slice(0, 1200));
  };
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
    for (let i = 0; i < 500; i++) {
      const st = await evalVal('window.__venue ? (window.__venue.ready ? "ready" : (window.__venue.stage || "none")) : "none"');
      if (st === 'ready') break;
      await sleep(100);
    }
    await sleep(1200);
    // D16-release：磁盘默认 unlockAllFeatures=false（上线按进度解锁）；D14-fix 验证的是功能全开后的抽卡/船员界面，显式注入常开测试态
    await evalVal('(function(){var d=window.__venue&&window.__venue.G&&window.__venue.G.__starharbor;if(d)d.testFlags={unlockAllFeatures:true};return true;})()');
    await sleep(450);
    await evalVal('(function(){var el=window.__venue.G.OH.api.el; try{el.meta.gems=5000;}catch(e){return 0;} return el.meta.gems;})()');
    await sleep(600);

    // ① 抽卡按钮文案：宝石而非 $
    await tap(await hitNav('shop'));
    await tap(await hit("function(h){return h.kind==='shopTab'&&h.id==='packs';}"));
    await sleep(300);
    let st = await state();
    const crew0 = (st && st.ui && st.ui.crew) || {};
    const packs = crew0.packs || [];
    const labels = [];
    const adsFlagOn = createRequire(import.meta.url)(path.join(ROOT, 'minigame/config/feature-flags.js')).enableAds !== false;
    packs.forEach((p) => (p.buttons || []).forEach((b) => labels.push(b.label)));
    const noDollar = labels.every((l) => typeof l === 'string' && l.indexOf('$') < 0);
    const allGems = labels.every((l) => l.indexOf('宝石') >= 0 || l.indexOf('视频') >= 0 || l.indexOf('加载') >= 0);
    const hasCosts = labels.some((l) => l.indexOf('30 宝石') >= 0) && labels.some((l) => l.indexOf('270 宝石') >= 0) && labels.some((l) => l.indexOf('60 宝石') >= 0) && labels.some((l) => l.indexOf('540 宝石') >= 0);
    check('fix.shardButtonsUseGems', noDollar && allGems && hasCosts && labels.length === (adsFlagOn ? 5 : 4), { labels });

    // ② 抽包页渲染全部 56 张卡（亮点 = 已获得，灰 = 未获得）
    const ten = await hit("function(h){return h.kind==='cardsTen'&&String(h.id||'').indexOf('crewJunior:gems:10')>=0;}") || await hit("function(h){return h.kind==='cardsTen';}");
    check('fix.cardsTenHit', !!ten, ten);
    if (ten) { await tap(ten); await sleep(1000); }
    st = await state();
    const crew1 = (st && st.ui && st.ui.crew) || {};
    const cards = crew1.allCards || [];
    const owned = cards.filter((c) => c.owned === true);
    const locked = cards.filter((c) => c.owned === false);
    const texts = (st && st.ui && st.ui.texts) || [];
    const hasAllTitle = texts.some((t) => String(t).indexOf('全部船员') >= 0);
    const hasLockedText = texts.some((t) => String(t) === '未获得');
    const hasOwnedRarity = texts.some((t) => /普通 · Lv 1/.test(String(t))) || texts.some((t) => /稀有 · Lv 1/.test(String(t)));
    const colorsOk = cards.every((c) => typeof c.color === 'string' && c.color.length > 0 && typeof c.rarName === 'string' && c.rarName.length > 0);
    check('fix.shopRendersAll56Cards',
      cards.length === 56 && crew1.total === 56 && crew1.ownedCount >= 1 && owned.length === (crew1.ownedCount | 0) && locked.length === 56 - owned.length && colorsOk && hasAllTitle && hasLockedText && hasOwnedRarity,
      { n: cards.length, ownedCount: crew1.ownedCount, owned: owned.length, locked: locked.length, hasAllTitle, hasLockedText, hasOwnedRarity, colorsOk, sample: cards.slice(0, 2) });

    // ②b 名册可滚动（上下拖动查看）
    const roster = await hit("function(h){return h.kind==='cardsRoster';}");
    let scrollAfter = null;
    if (roster) {
      await evalVal(`(function(){window.__venue.touchStart(${roster.x}, ${roster.y});})()`);
      await sleep(30);
      await evalVal(`(function(){window.__venue.touchMove(${roster.x}, ${roster.y - 100});})()`);
      await sleep(30);
      await evalVal(`(function(){window.__venue.touchEnd(${roster.x}, ${roster.y - 100});})()`);
      await sleep(400);
      const st2 = await state();
      scrollAfter = st2 && st2.ui && st2.ui.crewRoster ? st2.ui.crewRoster.scroll : null;
      await evalVal(`(function(){window.__venue.touchStart(${roster.x}, ${roster.y - 100});})()`);
      await sleep(30);
      await evalVal(`(function(){window.__venue.touchMove(${roster.x}, ${roster.y});})()`);
      await sleep(30);
      await evalVal(`(function(){window.__venue.touchEnd(${roster.x}, ${roster.y});})()`);
      await sleep(300);
    }
    check('fix.rosterScrollable', !!roster && typeof scrollAfter === 'number' && scrollAfter > 0, { roster, scrollAfter });

    // ④ 一键升级：无副本时不提示「已满级」
    await tap(await hit("function(h){return h.kind==='shopTab'&&h.id==='crew';}"));
    await sleep(300);
    const reset = await evalVal('(function(){var el=window.__venue.G.OH.api.el; var own=(el.meta.cards&&el.meta.cards.own)||{}; var k=Object.keys(own).length; Object.keys(own).forEach(function(id){ own[id].n=0; }); return { n: k };})()');
    await sleep(200);
    const upAll = await hit("function(h){return h.kind==='cardsUpgradeAll';}");
    await tap(upAll);
    await sleep(400);
    st = await state();
    const crew2 = (st && st.ui && st.ui.crew) || {};
    const msg = crew2.msg || '';
    check('fix.upgradeAllNoCopiesMessage', !!upAll && reset.n > 0 && msg.indexOf('暂无可升级船员（副本不足）') >= 0 && msg.indexOf('已满级') < 0, { reset, msg, upAll });

    // ③ 发射失败 → 重震（DENY 反馈路径：haptics heavy）
    await sleep(600);
    const relFail = await evalVal(`(function(){var g=window.__venue.G; var rel=g.OH.reliability; rel.setRandom(function(){return 0;}); var s=rel.state(); s.attempts=99; var fail=rel.onLaunch(g.OH.api.el.sim.state, null, null, 0, null); rel.clearRandom(); var d=g.__starharbor && g.__starharbor.snapshot ? g.__starharbor.snapshot() : null; return { fail: fail, attempts: s.attempts, fails: s.fails, fbLast: d && d.feedback ? d.feedback.last : null, haptics: d && d.feedback ? d.feedback.haptics : null }; })()`);
    await sleep(200);
    const hk = relFail && relFail.haptics ? relFail.haptics.lastKind : null;
    check('fix.launchFailHeavyHaptic', relFail && relFail.fail === true && relFail.fbLast === 'deny' && hk === 'heavy', relFail);

    // ②c 375x667 小视口：56 卡总览网格不越界、不挤压（零 x/y 越界）
    await evalVal('(function(){window.__venue.resize(375, 667); return true;})()');
    await sleep(700);
    let st375 = await state();
    if (st375 && st375.ui && st375.ui.panel !== 'shop') {
      await tap(await hitNav('shop'));
      await sleep(300);
    }
    await tap(await hit("function(h){return h.kind==='shopTab'&&h.id==='packs';}"));
    await sleep(500);
    st375 = await state();
    const crew375 = (st375 && st375.ui && st375.ui.crew) || {};
    const roster375 = await hit("function(h){return h.kind==='cardsRoster';}");
    const smallOk375 = st375 && st375.ui && st375.ui.width === 375 && st375.ui.height === 667 &&
      (crew375.allCards || []).length === 56 && !!roster375 &&
      roster375.x > 0 && roster375.x < 375 && roster375.y > 0 && roster375.y < 667;
    const texts375 = (st375 && st375.ui && st375.ui.texts) || [];
    check('fix.smallViewport375', smallOk375 && texts375.some((t) => String(t).indexOf('全部船员') >= 0),
      { w: st375 && st375.ui && st375.ui.width, h: st375 && st375.ui && st375.ui.height, n: (crew375.allCards || []).length, roster375, textsN: texts375.length });
    st = await state();
    out.errors = (st && st.errors || []).slice(0, 10);
    const allOk = out.errors.length === 0 && out.checks.every((c) => c.ok);
    out.pass = allOk;
    fs.writeFileSync(path.join(OUT, 'd14-fix-report.json'), JSON.stringify(out, null, 2) + '\n');
    console.log('\nchecks: ' + out.checks.filter((c) => c.ok).length + '/' + out.checks.length + ' PASS  errors: ' + out.errors.length + '  RESULT: ' + (allOk ? 'PASS' : 'FAIL'));
    process.exitCode = allOk ? 0 : 1;
  } catch (e) {
    console.error('FIXRUN-FAIL', e && e.stack || e);
    out.fatal = String(e && e.stack || e);
    try { fs.writeFileSync(path.join(OUT, 'd14-fix-report.json'), JSON.stringify(out, null, 2) + '\n'); } catch (e2) { /* ignore */ }
    process.exitCode = 1;
  } finally {
    try { await browser.send('Browser.close'); } catch (e) { /* ignore */ }
    try { proc.kill('SIGKILL'); } catch (e) { /* ignore */ }
    try { server.close(); } catch (e) { /* ignore */ }
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
}
main().then(() => process.exit(process.exitCode || 0)).catch((e) => { console.error(e); process.exit(1); });

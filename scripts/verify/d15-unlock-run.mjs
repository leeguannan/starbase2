#!/usr/bin/env node
// D15 功能解锁开关验证：
//   A. 静态检查：feature-flags.js 上线默认（unlockAllFeatures: false）、零硬编码 hex、零 '$' 金额字面量、零 Math.random；
//   B. 纯函数：nav-unlock.evaluate（默认全锁 / 显式常开 / 开始建货舱仅商店 / 货舱建成 4 开 / 着陆场建成船员开 / tier>1 / 订单开关 / 边沿与文案）；
//   C. 抽卡欢迎包：unlockAllFeatures=true 不赠送；false 时幂等赠送 2 包，领取不扣宝石、不占广告次数、计入保底与重复返还；
//   D. Chrome 无头 + venue 沙箱集成：显式注入 unlockAllFeatures=true 常开态无锁标/无拦截/无欢迎包（D14-fix 基线不退化）；测试注入 false（与磁盘默认一致）后锁定态置灰、点击 deny（heavy）、提示文案、建造推进边沿 toast、欢迎包领取、订单独立常开。
// 用法：node scripts/verify/d15-unlock-run.mjs
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const MINI = path.join(ROOT, 'minigame');
const HARNESS_DIR = path.join(ROOT, 'scripts', 'harness');
const OUT = path.join(ROOT, 'artifacts', 'm1');
const W = 390, H = 844, DPR = 2;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const FLAGS_PATH = path.join(MINI, 'config', 'feature-flags.js');
const NAV_PATH = path.join(MINI, 'js', 'gameplay', 'nav-unlock.js');
const CARDS_PATH = path.join(MINI, 'js', 'gameplay', 'cards.js');
const UI_PATH = path.join(MINI, 'js', 'stage', 'ui-layer.js');
const I18N_PATH = path.join(MINI, 'js', 'stage', 'ui-i18n.js');
const VENUE_PATH = path.join(MINI, 'js', 'stage', 'venue.js');
const flagsMod = require(FLAGS_PATH);
const navUnlock = require(NAV_PATH);
const cards = require(CARDS_PATH);

const checks = [];
let fails = 0;
function mkCheck(name, ok, detail) {
  checks.push({ name, ok: !!ok });
  if (!ok) fails++;
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}` + (ok ? '' : '  ' + String(JSON.stringify(detail)).slice(0, 700)));
  return !!ok;
}
const readText = (p) => fs.readFileSync(p, 'utf8');
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

// ===================== A. 静态检查 =====================
{
  mkCheck('static.flagsFile', path.basename(FLAGS_PATH) === 'feature-flags.js' && fs.existsSync(FLAGS_PATH), FLAGS_PATH);
  mkCheck('static.flagsDefaultReleaseOn',
    flagsMod.unlockAllFeatures === false && flagsMod.unlockOrdersWithCargo === true && flagsMod.welcomePacksOnCrewUnlock === 2 && flagsMod.enableAds === false &&
    flagsMod.isUnlockAllFeatures === undefined,
    flagsMod);
  const flagsSrc = readText(FLAGS_PATH);
  mkCheck('static.flagsSourceLiterals',
    /unlockAllFeatures\s*:\s*false/.test(flagsSrc) && /unlockOrdersWithCargo\s*:\s*true/.test(flagsSrc) && /welcomePacksOnCrewUnlock\s*:\s*2/.test(flagsSrc) && /enableAds\s*:\s*false/.test(flagsSrc),
    null);
  const pureFiles = [FLAGS_PATH, NAV_PATH];
  const noBom = pureFiles.every((p) => !/\b(window|document|localStorage|sessionStorage|wx\.|navigator)\b/.test(stripComments(readText(p))));
  mkCheck('static.pureModulesNoDomBom', noBom, null);
  const hexRe = /#[0-9a-fA-F]{3,8}\b/;
  const uiSrc = stripComments(readText(UI_PATH));
  const hexHits = [
    ['ui-layer.js', uiSrc], ['nav-unlock.js', stripComments(readText(NAV_PATH))], ['feature-flags.js', stripComments(flagsSrc)],
  ].filter(([, s]) => hexRe.test(s)).map(([n]) => n);
  mkCheck('static.noHexColor', hexHits.length === 0, { hexHits });
  const dollarRe = /['"]\$['"]|\$\s*\d/;
  const dollarHits = [
    ['nav-unlock.js', stripComments(readText(NAV_PATH))], ['feature-flags.js', stripComments(flagsSrc)],
    ['ui-i18n.js', stripComments(readText(I18N_PATH))],
  ].filter(([, s]) => dollarRe.test(s)).map(([n]) => n);
  mkCheck('static.noDollarLiteral', dollarHits.length === 0, { dollarHits });
  const rndHits = [
    ['ui-layer.js', uiSrc], ['nav-unlock.js', stripComments(readText(NAV_PATH))], ['feature-flags.js', stripComments(flagsSrc)],
    ['venue.js', stripComments(readText(VENUE_PATH))], ['cards.js', stripComments(readText(CARDS_PATH))],
  ].filter(([, s]) => s.indexOf('Math.random') >= 0).map(([n]) => n);
  mkCheck('static.noMathRandom', rndHits.length === 0, { rndHits });
  const i18n = require(I18N_PATH);
  const L = i18n.NAV_LOCK || {};
  mkCheck('static.i18nLockCopy',
    L.SHOP_START === '开始建造货舱后开放' && L.CARGO === '建成货舱后开放' && L.CREW === '建成着陆场后开放' &&
    L.TOAST_SHOP === '商店已开放' && L.TOAST_LAB === '科研已开放' && L.TOAST_MAP === '星图已开放' && L.TOAST_ORDERS === '订单已开放' &&
    typeof L.TOAST_CREW === 'function' && L.TOAST_CREW(2) === '船员抽卡已开放，赠送 2 包免费初级包' && L.TOAST_CREW(0) === '船员抽卡已开放' &&
    typeof L.FREE_BTN === 'function' && L.FREE_BTN(2) === '领取免费欢迎包（剩余 2）' && L.FREE_NONE === '免费欢迎包已领完',
    L);
}

// ===================== B. 纯函数 nav-unlock =====================
const KEYS = ['shop', 'lab', 'map', 'orders', 'crew'];
const OFF = { unlockAllFeatures: false };
const allUnlocked = (r) => KEYS.every((k) => r[k] && r[k].unlocked === true && r[k].reasonText === '');
const lockedSet = (r) => KEYS.filter((k) => !(r[k] && r[k].unlocked === true));
function simOf(o) {
  o = o || {};
  return {
    stageBuilt: (id) => !!(o.built && o.built[id]),
    state: { expand: o.expand || { lv: 0, run: null } },
    buildOrder: () => (o.order === undefined ? ['extra', 'food'] : o.order),
  };
}
{
  const lockedSim = simOf({});
  const r0 = navUnlock.evaluate({ sim: lockedSim });
  const rOn = navUnlock.evaluate({ flags: { unlockAllFeatures: true }, sim: lockedSim });
  mkCheck('unit.defaultFlagsReleaseLocked',
    r0.mode === 'progress' && KEYS.every((k) => r0[k].unlocked === false) && lockedSet(r0).length === 5 &&
    flagsMod.unlockAllFeatures === false && allUnlocked(rOn) && rOn.mode === 'all',
    { r0, rOn });

  const r1 = navUnlock.evaluate({ flags: OFF, tier: 1, sim: lockedSim });
  mkCheck('unit.initialAllLocked',
    r1.mode === 'progress' && KEYS.every((k) => r1[k].unlocked === false) &&
    r1.shop.reasonText === '开始建造货舱后开放' && r1.lab.reasonText === '建成货舱后开放' && r1.map.reasonText === '建成货舱后开放' &&
    r1.orders.reasonText === '建成货舱后开放' && r1.crew.reasonText === '建成着陆场后开放' && lockedSet(r1).length === 5, r1);

  // 开始建造货舱：run=true 且 lv===buildOrder.indexOf('extra') → 仅 shop 开
  const r2 = navUnlock.evaluate({ flags: OFF, tier: 1, sim: simOf({ expand: { run: true, lv: 0 } }) });
  mkCheck('unit.expandRunOpensShopOnly', r2.shop.unlocked === true && lockedSet(r2).join(',') === 'lab,map,orders,crew', lockedSet(r2));
  // run 非真 / lv 不匹配 / 自定义 buildOrder 时按 indexOf('extra') 对齐
  const r2a = navUnlock.evaluate({ flags: OFF, tier: 1, sim: simOf({ expand: { run: null, lv: 0 } }) });
  const r2b = navUnlock.evaluate({ flags: OFF, tier: 1, sim: simOf({ expand: { run: true, lv: 1 } }) });
  const r2c = navUnlock.evaluate({ flags: OFF, tier: 1, sim: simOf({ order: ['pax', 'food', 'extra'], expand: { run: true, lv: 0 } }) });
  const r2d = navUnlock.evaluate({ flags: OFF, tier: 1, sim: simOf({ order: ['pax', 'food', 'extra'], expand: { run: true, lv: 2 } }) });
  mkCheck('unit.expandRunMatchesBuildOrder',
    r2a.shop.unlocked === false && r2b.shop.unlocked === false && r2c.shop.unlocked === false && r2d.shop.unlocked === true && r2d.crew.unlocked === false,
    { r2a: r2a.shop, r2b: r2b.shop, r2c: r2c.shop, r2d: r2d.shop });

  // 无 buildOrder 时按 ['extra','food'] 回退
  const noOrderSim = { stageBuilt: () => false, state: { expand: { run: true, lv: 0 } }, buildOrder: () => null };
  const noOrderSim2 = { stageBuilt: (id) => id === 'extra', state: { expand: { run: true, lv: 0 } } };
  const r2e = navUnlock.evaluate({ flags: OFF, tier: 1, sim: noOrderSim });
  const r2f = navUnlock.evaluate({ flags: OFF, tier: 1, sim: noOrderSim2 });
  mkCheck('unit.fallbackBuildOrder', r2e.shop.unlocked === true && r2f.shop.unlocked === true && r2f.lab.unlocked === true && r2f.crew.unlocked === false, { e: r2e.shop, f: lockedSet(r2f) });

  // 货舱建成 → shop/lab/map/orders 全开，crew 仍锁
  const r3 = navUnlock.evaluate({ flags: OFF, tier: 1, sim: simOf({ built: { extra: true }, expand: { lv: 0, run: null } }) });
  mkCheck('unit.cargoBuiltOpensFour', ['shop', 'lab', 'map', 'orders'].every((k) => r3[k].unlocked === true) && r3.crew.unlocked === false && r3.crew.reasonText === '建成着陆场后开放', r3);

  // 着陆场建成 → crew 开
  const r4 = navUnlock.evaluate({ flags: OFF, tier: 1, sim: simOf({ built: { extra: true, food: true } }) });
  mkCheck('unit.padBuiltOpensCrew', allUnlocked(r4) && r4.mode === 'progress', r4);

  // tier > 1 → 全部直接解锁
  const r5 = navUnlock.evaluate({ flags: OFF, tier: 2, sim: lockedSim });
  const r5b = navUnlock.evaluate({ flags: OFF, tier: 3, sim: lockedSim });
  mkCheck('unit.tierGt1AllUnlocked', allUnlocked(r5) && r5.mode === 'all' && allUnlocked(r5b) && r5b.mode === 'all', { r5: r5.mode, r5b: r5b.mode });

  // unlockOrdersWithCargo=false → 订单独立常开（仅上线态生效）
  const r6 = navUnlock.evaluate({ flags: { unlockAllFeatures: false, unlockOrdersWithCargo: false }, tier: 1, sim: lockedSim });
  const r6b = navUnlock.evaluate({ flags: { unlockAllFeatures: false, unlockOrdersWithCargo: false }, tier: 1, sim: simOf({ built: { extra: true } }) });
  mkCheck('unit.ordersFlagOffAlwaysOpen',
    r6.orders.unlocked === true && lockedSet(r6).join(',') === 'shop,lab,map,crew' &&
    r6b.orders.unlocked === true && r6b.lab.unlocked === true && r6b.crew.unlocked === false, { r6: lockedSet(r6), r6b: lockedSet(r6b) });

  // 边沿检测 + toast 文案
  const e1 = navUnlock.newlyUnlocked(r1, r2);
  const e1b = navUnlock.newlyUnlocked(r2, r2);
  const e2 = navUnlock.newlyUnlocked(r2, r3);
  const e3 = navUnlock.newlyUnlocked(r3, r4);
  const e4 = navUnlock.newlyUnlocked(null, r4);
  mkCheck('unit.edgeNewlyUnlocked',
    e1.join(',') === 'shop' && e1b.length === 0 && e2.join(',') === 'lab,map,orders' && e3.join(',') === 'crew' && e4.join(',') === 'shop,lab,map,orders,crew',
    { e1, e1b, e2, e3, e4 });
  mkCheck('unit.toastTexts',
    navUnlock.toastText('shop', 0) === '商店已开放' && navUnlock.toastText('lab', 0) === '科研已开放' && navUnlock.toastText('map', 0) === '星图已开放' &&
    navUnlock.toastText('orders', 0) === '订单已开放' && navUnlock.toastText('crew', 2) === '船员抽卡已开放，赠送 2 包免费初级包' &&
    navUnlock.toastText('crew', 0) === '船员抽卡已开放' && navUnlock.toastText('launch', 0) === '', null);
  // 部分覆盖回落默认值
  const nf = navUnlock.normFlags({ unlockOrdersWithCargo: false });
  const nfOn = navUnlock.normFlags({ unlockAllFeatures: true });
  mkCheck('unit.normFlagsPartialOverride', nf.unlockAllFeatures === false && nf.unlockOrdersWithCargo === false && nf.welcomePacksOnCrewUnlock === 2 && nfOn.unlockAllFeatures === true, { nf, nfOn });
  // 无副作用：连续两次 evaluate 结果一致
  mkCheck('unit.evaluatePureRepeatable', JSON.stringify(navUnlock.evaluate({ flags: OFF, tier: 1, sim: lockedSim })) === JSON.stringify(r1), null);
}

// ===================== C. 抽卡欢迎包 =====================
const DAY1 = new Date(2026, 11, 27, 10, 0, 0).getTime();
function mkCards(meta) {
  const el = { meta: meta || { gems: 0, flags: {} } };
  const svc = cards.create({
    getMeta: () => el.meta,
    now: () => DAY1,
    seed: 0x12345678,
    spendGems: (cost) => { if ((+el.meta.gems || 0) < cost) return false; el.meta.gems -= cost; return true; },
    apply: () => {},
  });
  svc.status();
  return { el, svc };
}
{
  const a = mkCards({ gems: 120, flags: {} });
  const g0 = a.svc.grantWelcome(2, { unlockAllFeatures: true });
  const g1 = a.svc.grantWelcome(2, { unlockAllFeatures: true });
  const st0 = a.svc.status();
  mkCheck('cards.welcomeNotGrantedWhenAllOn',
    g0.ok === false && g0.reason === 'flag-off' && g0.granted === 0 && g1.ok === false && g1.reason === 'flag-off' &&
    st0.welcomePacks === 0 && st0.welcomeGranted === false, { g0, g1, st0: { w: st0.welcomePacks, g: st0.welcomeGranted } });

  const b = mkCards({ gems: 120, flags: {} });
  b.el.meta.cards = undefined;
  const bsvc = b.svc;
  const gr1 = bsvc.grantWelcome(2, { unlockAllFeatures: false });
  const gr2 = bsvc.grantWelcome(2, { unlockAllFeatures: false });
  const sb = bsvc.status();
  mkCheck('cards.welcomeGrantIdempotent',
    gr1.ok === true && gr1.granted === 2 && gr1.welcomePacks === 2 && gr2.ok === false && gr2.reason === 'already-granted' && gr2.granted === 0 &&
    sb.welcomePacks === 2 && sb.welcomeGranted === true, { gr1, gr2, sb: { w: sb.welcomePacks, g: sb.welcomeGranted } });

  const before = { gems: b.el.meta.gems, st: bsvc.status() };
  const c1 = bsvc.claimWelcomePack();
  const c2 = bsvc.claimWelcomePack();
  const c3 = bsvc.claimWelcomePack();
  const after = { gems: b.el.meta.gems, st: bsvc.status() };
  const sumGems = (c) => (c && c.results ? c.results.reduce((s, r) => s + (r.gems | 0), 0) : 0);
  const claimOk = c1.ok === true && c2.ok === true && c1.source === 'welcome' && c1.count === 1 && c2.count === 1 && c1.cost === 0 && c2.cost === 0 &&
    c1.packId === 'crewJunior' && (c1.results || []).length === 1 && (c2.results || []).length === 1 && c1.welcomeLeft === 1 && c2.welcomeLeft === 0 &&
    c1.pityRemain === 9 && c2.pityRemain === 8 && c3.ok === false && c3.reason === 'no-welcome-left';
  mkCheck('cards.welcomeClaimFreePoolAndPity', claimOk, { c1: { ok: c1.ok, source: c1.source, cost: c1.cost, left: c1.welcomeLeft, pityRemain: c1.pityRemain }, c2: { left: c2.welcomeLeft, pityRemain: c2.pityRemain }, c3: { ok: c3.ok, reason: c3.reason } });
  mkCheck('cards.welcomeNoGemsNoAds',
    before.gems === 120 && after.gems === 120 && after.st.gems === 120 && after.st.gemsSpent === 0 &&
    before.st.ads.used === 0 && after.st.ads.used === 0 && after.st.ads.left === 3 &&
    after.st.opened.crewJunior === before.st.opened.crewJunior + 2 && after.st.welcomePacks === 0 && after.st.welcomeGranted === true &&
    after.st.dupGems === before.st.dupGems + sumGems(c1) + sumGems(c2),
    { before: { gems: before.st.gems, spent: before.st.gemsSpent, ads: before.st.ads.used, opened: before.st.opened.crewJunior, dup: before.st.dupGems }, after: { gems: after.st.gems, spent: after.st.gemsSpent, ads: after.st.ads.used, opened: after.st.opened.crewJunior, dup: after.st.dupGems }, sum: sumGems(c1) + sumGems(c2) });
  // 免费包不得开通广告额度，也不得反向影响 gems 购买
  const adTry = bsvc.openAdPack();
  mkCheck('cards.welcomeDoesNotConsumeAd', adTry.ok === true && adTry.cost === 0 && adTry.adLeft === 2 && b.el.meta.gems === 120, { ok: adTry.ok, adLeft: adTry.adLeft });
  // 无欢迎包时直接走 welcome 通道必拒绝
  const bad = bsvc.openPack('crewJunior', 1, 'welcome');
  const bad2 = bsvc.openPack('crewSenior', 1, 'welcome');
  mkCheck('cards.welcomeRejectsEmptyAndOtherPack', bad.ok === false && bad.reason === 'no-welcome-left' && bad2.ok === false && bad2.reason === 'no-welcome', { bad, bad2: bad2.reason });
  // 存档往返：welcome 字段透传（归一化）
  const raw = JSON.parse(JSON.stringify(b.el.meta.cards));
  mkCheck('cards.welcomeStateShape', raw.welcomePacks === 0 && raw.welcomeGranted === true, { w: raw.welcomePacks, g: raw.welcomeGranted });
}

// ===================== D. Chrome 无头集成 =====================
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
      if (!abs.startsWith(rootDir) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) { res.writeHead(404); res.end('not found: ' + p); return; }
      res.writeHead(200, { 'content-type': MIME[path.extname(abs)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(fs.readFileSync(abs));
    } catch (e) { res.writeHead(500); res.end('server error: ' + e); }
  });
  return new Promise((resolve) => { server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, files })); });
}
function freePort() {
  return new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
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
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sh-m1-d15-'));
  const args = [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${userDir}`,
    '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio',
    '--autoplay-policy=no-user-gesture-required', '--disable-background-networking',
    '--disable-component-update', '--disable-sync', '--disable-extensions',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
    '--disable-accelerated-2d-canvas', '--in-process-gpu', '--no-sandbox', '--disable-gpu-sandbox',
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

async function main() {
  const out = { checks, errors: [], fatal: null };
  if (CHROME) {
    fs.mkdirSync(OUT, { recursive: true });
    const { server, port } = await startServer();
    const baseUrl = `http://127.0.0.1:${port}`;
    const chromePort = await freePort();
    const { proc, browser, userDir } = await launchChrome(chromePort);
    try {
      const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
      const send = (m, p) => browser.send(m, p, sessionId);
      await send('Runtime.enable');
      await send('Page.enable');
      await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DPR, mobile: true, screenWidth: W, screenHeight: H });
      await send('Page.navigate', { url: `${baseUrl}/__harness/venue.html` });
      const evalVal = async (expression) => {
        const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
        if (r.exceptionDetails) throw new Error('eval failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
        return r.result.value;
      };
      const state = async () => evalVal('window.__venue.snapshot()');
      const fbEvents = async () => evalVal('(function(){var d=window.__venue.G&&window.__venue.G.__starharbor; return d?d.feedbackEvents.slice():[];})()');
      const waitFor = async (expr, timeoutMs = 6000) => {
        const t0 = Date.now();
        while (Date.now() - t0 < timeoutMs) {
          try { if (await evalVal(expr)) return true; } catch (e) { /* retry */ }
          await sleep(120);
        }
        return false;
      };
      const hitNav = async (key) => evalVal(`(function(){var s=window.__venue.snapshot();var nav=(s.ui&&s.ui.nav)||[];for(var i=0;i<nav.length;i++){if(nav[i]&&nav[i].key==='${key}'){var r=nav[i].rect;return r?{x:r.x+r.w/2,y:r.y+r.h/2,key:nav[i].key}:null;}}return null;})()`);
      const hitKind = async (kind, id) => evalVal(`(function(){var s=window.__venue.snapshot();var hs=(s.ui&&s.ui.hitList)||[];for(var i=0;i<hs.length;i++){var h=hs[i];if(h.kind==='${kind}'${id ? `&&String(h.id||'')==='${id}'` : ''})return {x:h.x+h.w/2,y:h.y+h.h/2,id:h.id,kind:h.kind};}return null;})()`);
      const tap = async (r) => { if (!r) return false; await evalVal(`window.__venue.tap(${r.x}, ${r.y})`); await sleep(420); return true; };

      let ok = false;
      for (let i = 0; i < 500; i++) {
        const stt = await evalVal('window.__venue ? (window.__venue.ready ? "ready" : (window.__venue.stage || "none")) : "none"');
        if (stt === 'ready') { ok = true; break; }
        await sleep(100);
      }
      if (!ok) throw new Error('venue not ready');
      await sleep(1200);

      let st = await state();
      const navKeys = ['shop', 'orders', 'lab', 'map'];
      const navMap = (s) => { const o = {}; ((s.ui && s.ui.nav) || []).forEach((n) => { o[n.key] = n; }); return o; };
      const lockOfSnap = (s, k) => (s.navLocks && s.navLocks[k]) || {};

      // ---------- D1 常开态（显式测试注入 unlockAllFeatures=true；磁盘默认已为上线态 false）----------
      await evalVal('(function(){var d=window.__venue.G.__starharbor;d.testFlags={unlockAllFeatures:true};return true;})()');
      const onNow = await waitFor('(function(){var s=window.__venue.snapshot();var l=s.navLocks||{};return !!(l.mode==="all"&&l.shop&&l.shop.unlocked===true&&l.crew&&l.crew.unlocked===true);})()', 5000);
      await sleep(450);
      // 注入常开态时 navLocks 由锁定切到全开的 unlock 反馈属于切换本身，先清空再验证常开阶段交互无 deny/unlock
      await evalVal('(function(){var d=window.__venue.G.__starharbor;d.feedbackEvents.length=0;return true;})()');
      st = await state();
      const nm0 = navMap(st);
      const noLockUi = navKeys.every((k) => nm0[k] && nm0[k].locked === false && nm0[k].lockText === '' && nm0[k].dot === false);
      const texts0 = (st.ui && st.ui.texts) || [];
      const noLockTexts = !texts0.some((t) => /开放|未开放/.test(String(t)) && /开始建造|建成/.test(String(t)));
      mkCheck('browser.on.navLocksAllOpen',
        onNow && st.navLocks && st.navLocks.mode === 'all' && KEYS.every((k) => lockOfSnap(st, k).unlocked === true) && noLockUi && noLockTexts,
        { navLocks: st.navLocks && Object.keys(st.navLocks).filter((k) => KEYS.indexOf(k) >= 0).map((k) => k + ':' + st.navLocks[k].unlocked), nm0 });
      mkCheck('browser.on.noWelcomePack',
        st.services && st.services.cards && st.services.cards.welcomePacks === 0 && st.services.cards.welcomeGranted === false,
        st.services && st.services.cards && { w: st.services.cards.welcomePacks, g: st.services.cards.welcomeGranted });

      // 4 个内容底栏逐一点击：全部 ok、无 deny
      const navOpen = [];
      for (const k of navKeys) {
        await tap(await hitNav(k));
        const s2 = await state();
        navOpen.push({ k, last: s2.ui.stats.lastTap, panel: s2.ui.panel });
        const cl = await hitKind('panelClose');
        if (cl) await tap(cl);
      }
      const fbNav = await fbEvents();
      mkCheck('browser.on.navOpensNoDeny',
        navOpen.every((x) => x.last && x.last.kind === 'nav' && x.last.key === x.k && x.last.ok === true && x.last.reason == null) &&
        !fbNav.includes('deny') && navOpen.filter((x) => x.panel).length === 4,
        { navOpen, fbNav });
      // 抽包 / 船员页签常开：无锁、无欢迎包按钮
      await tap(await hitNav('shop'));
      await tap(await hitKind('shopTab', 'packs'));
      st = await state();
      const navPacksLast = st.ui.stats.lastTap;
      const crew0 = st.ui.crew || {};
      const hasWelcomeHit0 = (st.ui.hitList || []).some((h) => h.kind === 'cardsWelcome');
      const welcomeBtn0 = (crew0.packs || []).some((p) => !!p.welcome);
      mkCheck('browser.on.packsTabOpenNoWelcomeBtn',
        navPacksLast && navPacksLast.kind === 'shopTab' && navPacksLast.ok === true && st.ui.shop && st.ui.shop.tab === 'packs' &&
        crew0.welcomeLeft === 0 && !welcomeBtn0 && !hasWelcomeHit0,
        { last: navPacksLast, tab: st.ui.shop && st.ui.shop.tab, wl: crew0.welcomeLeft, hasWelcomeHit0 });
      await tap(await hitKind('shopTab', 'crew'));
      st = await state();
      mkCheck('browser.on.crewTabOpen', st.ui.stats.lastTap && st.ui.stats.lastTap.kind === 'shopTab' && st.ui.stats.lastTap.ok === true && st.ui.shop && st.ui.shop.tab === 'crew' && !!st.ui.crew, st.ui.stats.lastTap);
      const fbAllOn = await fbEvents();
      mkCheck('browser.on.noDenyInDefaultPhase', !fbAllOn.includes('deny') && !fbAllOn.includes('unlock'), fbAllOn);
      const cl0 = await hitKind('panelClose');
      if (cl0) await tap(cl0);

      // ---------- D2 测试注入上线态（unlockAllFeatures:false，不改磁盘开关文件）----------
      await evalVal('(function(){var d=window.__venue.G.__starharbor; d.testFlags={unlockAllFeatures:false}; return true;})()');
      const lockedNow = await waitFor('(function(){var s=window.__venue.snapshot();var l=s.navLocks||{};return !!(l.mode==="progress"&&l.shop&&l.shop.unlocked===false&&l.crew&&l.crew.unlocked===false);})()', 5000);
      await sleep(350);
      st = await state();
      const nl = st.navLocks || {};
      mkCheck('browser.off.initialAllLocked',
        lockedNow && nl.mode === 'progress' && KEYS.every((k) => nl[k].unlocked === false) &&
        nl.shop.reasonText === '开始建造货舱后开放' && nl.lab.reasonText === '建成货舱后开放' && nl.map.reasonText === '建成货舱后开放' &&
        nl.orders.reasonText === '建成货舱后开放' && nl.crew.reasonText === '建成着陆场后开放',
        { lockedNow, navLocks: nl });
      const nm1 = navMap(st);
      const offNavOk = navKeys.every((k) => nm1[k] && nm1[k].locked === true && nm1[k].dot === false && nm1[k].lockText.length > 0) && nm1.launch && nm1.launch.locked === false;
      mkCheck('browser.off.navGrayLockNoDot', offNavOk, { shop: nm1.shop, launch: nm1.launch });

      const denied = [];
      for (const k of navKeys) {
        await tap(await hitNav(k));
        const s2 = await state();
        denied.push({ k, last: s2.ui.stats.lastTap, panel: s2.ui.panel, toast: s2.ui.unlockToast && s2.ui.unlockToast.text, fb: s2.feedback.last, hk: s2.feedback.haptics && s2.feedback.haptics.lastKind, hitOpen: (s2.ui.hitList || []).some((h) => h.kind === 'panelClose') });
      }
      const expectReason = { shop: '开始建造货舱后开放', orders: '建成货舱后开放', lab: '建成货舱后开放', map: '建成货舱后开放' };
      mkCheck('browser.off.lockedTapDenyAndToast',
        denied.every((x) => x.last && x.last.kind === 'nav' && x.last.key === x.k && x.last.ok === false && x.last.reason === 'locked') &&
        denied.every((x) => x.panel === null && x.hitOpen === false && x.toast === expectReason[x.k] && x.fb === 'deny' && x.hk === 'heavy'),
        denied);

      // 开始建造货舱（expand.run=true, lv=idx('extra')）→ 仅商店开
      const expStart = await evalVal('(function(){var el=window.__venue.G.OH.api.el;var so=el.sim.buildOrder?el.sim.buildOrder():["extra","food"];var idx=so.indexOf("extra");el.sim.state.expand.run=true;el.sim.state.expand.lv=idx;return {order:so,idx:idx,tier:el.tier};})()');
      const shopOpened = await waitFor('(function(){var s=window.__venue.snapshot();var l=s.navLocks||{};return !!(l.shop&&l.shop.unlocked===true);})()', 5000);
      await sleep(300);
      st = await state();
      const nl2 = st.navLocks || {};
      const ev2 = (st.navUnlockEvents || []);
      const lastEv2 = ev2[ev2.length - 1] || {};
      mkCheck('browser.off.expandRunShopOnly',
        shopOpened && expStart.idx === 0 && expStart.tier === 1 && nl2.shop.unlocked === true && nl2.lab.unlocked === false && nl2.map.unlocked === false && nl2.orders.unlocked === false && nl2.crew.unlocked === false &&
        lastEv2.keys && lastEv2.keys.join(',') === 'shop' && lastEv2.text === '商店已开放' && lastEv2.granted === 0 &&
        st.ui.unlockToast && st.ui.unlockToast.text === '商店已开放' && st.feedback.last === 'unlock' && st.feedback.haptics && st.feedback.haptics.lastKind === 'light' &&
        navMap(st).shop.locked === false && navMap(st).lab.locked === true,
        { expStart, navLocks: nl2, lastEv2, toast: st.ui.unlockToast, fb: st.feedback.last, hk: st.feedback.haptics && st.feedback.haptics.lastKind });

      // 货舱建成（stageBuilt('extra')=true）→ shop/lab/map/orders 全开、crew 仍锁；边沿一次 toast 含 科研/星图/订单
      await evalVal('(function(){var sim=window.__venue.G.OH.api.el.sim; if(!sim.__d15orig) sim.__d15orig=sim.stageBuilt; sim.stageBuilt=function(id){ if(id==="extra") return true; return sim.__d15orig(id); }; return true;})()');
      const cargoOpened = await waitFor('(function(){var s=window.__venue.snapshot();var l=s.navLocks||{};return !!(l.orders&&l.orders.unlocked===true);})()', 5000);
      await sleep(300);
      st = await state();
      const nl3 = st.navLocks || {};
      const ev3 = st.navUnlockEvents || [];
      const lastEv3 = ev3[ev3.length - 1] || {};
      mkCheck('browser.off.cargoBuiltOpensFourCrewLocked',
        cargoOpened && nl3.shop.unlocked === true && nl3.lab.unlocked === true && nl3.map.unlocked === true && nl3.orders.unlocked === true && nl3.crew.unlocked === false &&
        lastEv3.keys && lastEv3.keys.join(',') === 'lab,map,orders' && lastEv3.text === '科研已开放，星图已开放，订单已开放' &&
        st.ui.unlockToast && st.ui.unlockToast.text === '科研已开放，星图已开放，订单已开放' && st.feedback.last === 'unlock' &&
        st.services.cards.welcomePacks === 0 && st.services.cards.welcomeGranted === false,
        { cargoOpened, lastEv3, toast: st.ui.unlockToast, cards: { w: st.services.cards.welcomePacks, g: st.services.cards.welcomeGranted } });
      const evCount3 = ev3.length;

      // 商店已开但着陆场未建：抽包 / 船员页签锁定 → 点击 deny heavy，停留在「补给」
      await tap(await hitNav('shop'));
      let sTab = await state();
      const shopOpenNow = sTab.ui.panel === 'shop';
      const crewTabHit = await hitKind('shopTab', 'crew');
      await tap(crewTabHit);
      st = await state();
      const denyCrew = { ok: shopOpenNow && !!crewTabHit, last: st.ui.stats.lastTap, toast: st.ui.unlockToast && st.ui.unlockToast.text, fb: st.feedback.last, hk: st.feedback.haptics && st.feedback.haptics.lastKind, tab: st.ui.shop && st.ui.shop.tab, crewNull: !st.ui.crew };
      const crewTabLocked = ((st.ui.shop && st.ui.shop.tabs) || []).filter((t) => t.locked).map((t) => t.id).sort().join(',');
      const packsTabHit = await hitKind('shopTab', 'packs');
      await tap(packsTabHit);
      st = await state();
      const denyPacks = { last: st.ui.stats.lastTap, tab: st.ui.shop && st.ui.shop.tab, toast: st.ui.unlockToast && st.ui.unlockToast.text, fb: st.feedback.last, hk: st.feedback.haptics && st.feedback.haptics.lastKind };
      mkCheck('browser.off.crewTabLockedDeny',
        denyCrew.last && denyCrew.last.kind === 'shopTab' && denyCrew.last.ok === false && denyCrew.last.reason === 'locked-crew' && denyCrew.last.tab === 'supply' &&
        denyCrew.toast === '建成着陆场后开放' && denyCrew.fb === 'deny' && denyCrew.hk === 'heavy' && denyCrew.tab === 'supply' &&
        crewTabLocked === 'crew,packs' &&
        denyPacks.last && denyPacks.last.kind === 'shopTab' && denyPacks.last.ok === false && denyPacks.last.reason === 'locked-crew' && denyPacks.tab === 'supply' &&
        denyPacks.toast === '建成着陆场后开放' && denyPacks.fb === 'deny' && denyPacks.hk === 'heavy',
        { denyCrew, crewTabLocked, denyPacks });
      const cl1 = await hitKind('panelClose');
      if (cl1) await tap(cl1);

      // 着陆场建成（stageBuilt('food')=true）→ crew 开 + 幂等赠送 2 包
      const preCards = (await state()).services.cards;
      await evalVal('(function(){var sim=window.__venue.G.OH.api.el.sim; sim.stageBuilt=function(id){ if(id==="extra"||id==="food") return true; return sim.__d15orig(id); }; return true;})()');
      const crewOpened = await waitFor('(function(){var s=window.__venue.snapshot();var l=s.navLocks||{};return !!(l.crew&&l.crew.unlocked===true);})()', 5000);
      await sleep(450);
      st = await state();
      const nl4 = st.navLocks || {};
      const ev4 = st.navUnlockEvents || [];
      const lastEv4 = ev4[ev4.length - 1] || {};
      const postCards = st.services.cards;
      mkCheck('browser.off.padBuiltCrewOpenWelcome2',
        crewOpened && KEYS.every((k) => nl4[k].unlocked === true) && lastEv4.keys && lastEv4.keys.join(',') === 'crew' && lastEv4.granted === 2 &&
        lastEv4.text === '船员抽卡已开放，赠送 2 包免费初级包' && st.ui.unlockToast && st.ui.unlockToast.text === '船员抽卡已开放，赠送 2 包免费初级包' &&
        postCards.welcomePacks === 2 && postCards.welcomeGranted === true && postCards.gems === preCards.gems && postCards.opened.crewJunior === preCards.opened.crewJunior &&
        ev4.length === evCount3 + 1 && st.feedback.last === 'unlock' && st.feedback.haptics && st.feedback.haptics.lastKind === 'light',
        { crewOpened, lastEv4, evLen: [evCount3, ev4.length], cards: { w: postCards.welcomePacks, g: postCards.welcomeGranted, gems: postCards.gems, opened: postCards.opened.crewJunior }, pre: { gems: preCards.gems, opened: preCards.opened.crewJunior } });

      // 抽包页显示「领取免费欢迎包（剩余 X）」；点击两次领完
      await tap(await hitNav('shop'));
      await sleep(350);
      await tap(await hitKind('shopTab', 'packs'));
      await sleep(350);
      st = await state();
      const crewW = st.ui.crew || {};
      const juniorPack = (crewW.packs || []).find((p) => p.id === 'crewJunior') || {};
      const wHit = await hitKind('cardsWelcome');
      mkCheck('browser.off.welcomeButtonShown',
        st.ui.stats.lastTap && st.ui.stats.lastTap.kind === 'shopTab' && st.ui.stats.lastTap.ok === true && st.ui.shop && st.ui.shop.tab === 'packs' &&
        juniorPack.welcome && juniorPack.welcome.label === '领取免费欢迎包（剩余 2）' && !!wHit && crewW.welcomeLeft === 2,
        { last: st.ui.stats.lastTap, w: juniorPack.welcome, wHit, wl: crewW.welcomeLeft, packs: (crewW.packs || []).map((p) => p.id + ':' + (p.welcome ? p.welcome.label : '-')) });

      const g0 = await evalVal('(function(){var el=window.__venue.G.OH.api.el;return {gems:el.meta.gems|0, cards:JSON.parse(JSON.stringify(window.__venue.G.OH.cards.status()))};})()');
      await tap(await hitKind('cardsWelcome'));
      await sleep(300);
      st = await state();
      const c1 = { cards: st.services.cards, last: st.ui.stats.lastTap, lastCards: (await evalVal('window.__venue.G.__starharbor.ui.lastCards')) };
      const wHit2 = await hitKind('cardsWelcome');
      const crewW2 = st.ui.crew || {};
      const junior2 = (crewW2.packs || []).find((p) => p.id === 'crewJunior') || {};
      const midOk = c1.last && c1.last.kind === 'cardsWelcome' && c1.last.ok === true && c1.lastCards && c1.lastCards.ok === true && c1.lastCards.kind === 'open' && c1.lastCards.pack === 'crewJunior' &&
        c1.cards.welcomePacks === 1 && c1.cards.welcomeGranted === true && c1.cards.gems === g0.cards.gems && c1.cards.gemsSpent === g0.cards.gemsSpent &&
        c1.cards.ads.used === g0.cards.ads.used && c1.cards.ads.left === g0.cards.ads.left && c1.cards.opened.crewJunior === g0.cards.opened.crewJunior + 1 &&
        junior2.welcome && junior2.welcome.label === '领取免费欢迎包（剩余 1）' && !!wHit2;
      await tap(await hitKind('cardsWelcome'));
      await sleep(450);
      st = await state();
      const g1 = await evalVal('(function(){var el=window.__venue.G.OH.api.el;return {gems:el.meta.gems|0, cards:JSON.parse(JSON.stringify(window.__venue.G.OH.cards.status()))};})()');
      const wHit3 = await hitKind('cardsWelcome');
      const junior3 = ((st.ui.crew || {}).packs || []).find((p) => p.id === 'crewJunior') || {};
      const dup1 = (c1.cards.dupGems | 0) - (g0.cards.dupGems | 0);
      const dup2 = (g1.cards.dupGems | 0) - (c1.cards.dupGems | 0);
      mkCheck('browser.off.welcomeClaimTwiceFree',
        midOk && g1.cards.welcomePacks === 0 && g1.cards.welcomeGranted === true && g1.gems === g0.gems && g1.cards.gems === g0.cards.gems && g1.cards.gemsSpent === g0.cards.gemsSpent &&
        g1.cards.ads.used === g0.cards.ads.used && g1.cards.ads.left === g0.cards.ads.left && g1.cards.ads.left === 3 &&
        g1.cards.opened.crewJunior === g0.cards.opened.crewJunior + 2 && !wHit3 && !junior3.welcome && st.ui.stats.lastTap && st.ui.stats.lastTap.kind === 'cardsWelcome' && st.ui.stats.lastTap.ok === true &&
        dup1 >= 0 && dup2 >= 0 && st.feedback.last === 'reward',
        { midOk, midDetail: { last: c1.last, lastCards: c1.lastCards, wp: c1.cards.welcomePacks, wg: c1.cards.welcomeGranted, gems: [c1.cards.gems, g0.cards.gems], spent: [c1.cards.gemsSpent, g0.cards.gemsSpent], ads: [c1.cards.ads.used, g0.cards.ads.used, c1.cards.ads.left, g0.cards.ads.left], opened: [c1.cards.opened.crewJunior, g0.cards.opened.crewJunior], j2: junior2.welcome, wHit2: !!wHit2 }, before: { gems: g0.cards.gems, spent: g0.cards.gemsSpent, opened: g0.cards.opened.crewJunior, ads: g0.cards.ads.used, dup: g0.cards.dupGems }, after: { gems: g1.cards.gems, spent: g1.cards.gemsSpent, opened: g1.cards.opened.crewJunior, ads: g1.cards.ads.used, dup: g1.cards.dupGems }, metaGems: [g0.gems, g1.gems], wHit3, last: st.ui.stats.lastTap, dup1, dup2 });

      // 幂等：继续跑帧 / 直接调用 engine / 开关往返都不再发
      await sleep(500);
      const idem = await evalVal('(function(){var g=window.__venue.G;var r1=g.OH.cards.grantWelcome(2,{unlockAllFeatures:false});var r2=g.OH.cards.claimWelcomePack();var d=g.__starharbor;d.testFlags={unlockAllFeatures:true};return {r1:{ok:r1.ok,reason:r1.reason,granted:r1.granted,packs:r1.welcomePacks},r2:{ok:r2.ok,reason:r2.reason},packs:g.OH.cards.status().welcomePacks,granted:g.OH.cards.status().welcomeGranted};})()');
      await sleep(350);
      const idem2 = await evalVal('(function(){var d=window.__venue.G.__starharbor;d.testFlags={unlockAllFeatures:false};return true;})()');
      await sleep(500);
      st = await state();
      mkCheck('browser.off.welcomeIdempotentNoRegrant',
        idem.r1.ok === false && idem.r1.reason === 'already-granted' && idem.r1.granted === 0 && idem.r2.ok === false && idem.r2.reason === 'no-welcome-left' &&
        idem.packs === 0 && idem.granted === true && idem2 === true && st.services.cards.welcomePacks === 0 && st.services.cards.welcomeGranted === true &&
        st.navLocks && st.navLocks.crew && st.navLocks.crew.unlocked === true,
        { idem, packs: st.services.cards.welcomePacks, granted: st.services.cards.welcomeGranted, crew: st.navLocks && st.navLocks.crew });

      // ---------- D3 订单独立常开（切换 unlockOrdersWithCargo:false）----------
      await evalVal('(function(){var el=window.__venue.G.OH.api.el;var sim=el.sim;if(sim.__d15orig){sim.stageBuilt=sim.__d15orig;}sim.state.expand.run=null;sim.state.expand.lv=0;return true;})()');
      await waitFor('(function(){var s=window.__venue.snapshot();var l=s.navLocks||{};return !!(l.mode==="progress"&&l.orders&&l.orders.unlocked===false&&l.shop&&l.shop.unlocked===false);})()', 5000);
      await sleep(400);
      await evalVal('(function(){var d=window.__venue.G.__starharbor;d.testFlags={unlockAllFeatures:false,unlockOrdersWithCargo:false};return true;})()');
      const ordersOpen = await waitFor('(function(){var s=window.__venue.snapshot();var l=s.navLocks||{};return !!(l.mode==="progress"&&l.orders&&l.orders.unlocked===true&&l.shop&&l.shop.unlocked===false);})()', 5000);
      await sleep(350);
      st = await state();
      const nl5 = st.navLocks || {};
      const ev5 = st.navUnlockEvents || [];
      const lastEv5 = ev5[ev5.length - 1] || {};
      mkCheck('browser.off.ordersIndependentAlwaysOpen',
        ordersOpen && nl5.mode === 'progress' && nl5.orders.unlocked === true && nl5.shop.unlocked === false && nl5.lab.unlocked === false && nl5.map.unlocked === false && nl5.crew.unlocked === false &&
        lastEv5.keys && lastEv5.keys.join(',') === 'orders' && lastEv5.text === '订单已开放' && st.ui.unlockToast && st.ui.unlockToast.text === '订单已开放',
        { ordersOpen, navLocks: nl5, lastEv5, toast: st.ui.unlockToast });

      st = await state();
      const venueErrs = await evalVal('(window.__venue.errors||[]).slice(0,10)');
      out.errors = (st.errors || []).slice(0, 10);
      out.venueErrors = venueErrs || [];
      mkCheck('browser.noErrors', out.errors.length === 0 && out.venueErrors.length === 0, { diag: out.errors, venue: out.venueErrors });
    } catch (e) {
      out.fatal = String(e && e.stack || e);
      console.error('D15RUN-FAIL', out.fatal);
    } finally {
      try { await browser.send('Browser.close'); } catch (e) { /* ignore */ }
      try { proc.kill('SIGKILL'); } catch (e) { /* ignore */ }
      try { server.close(); } catch (e) { /* ignore */ }
      try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    }
  } else {
    out.fatal = '未找到 Chrome，浏览器集成段跳过（纯函数段已执行）';
    mkCheck('browser.chromeAvailable', false, null);
  }
  mkCheck('run.noFatal', !out.fatal, out.fatal);
  const allOk = fails === 0 && !out.fatal;
  out.pass = allOk;
  try {
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, 'd15-unlock-report.json'), JSON.stringify(out, null, 2) + '\n');
  } catch (e) { console.error('report write failed', e); }
  console.log('\nCHECKS ' + checks.length + ' PASS ' + (checks.length - fails) + ' FAIL ' + fails + '  RESULT: ' + (allOk ? 'PASS' : 'FAIL'));
  process.exitCode = allOk ? 0 : 1;
}
main().then(() => process.exit(process.exitCode || 0)).catch((e) => { console.error(e); process.exit(1); });

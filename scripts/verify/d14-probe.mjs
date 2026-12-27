#!/usr/bin/env node
// D14 火箭探针：解锁红隼 → 真实研究 flyRocket 切执飞 → 研究 start+宝石 skip 升级 4 部件 → 切回麻雀再切红隼。
// 每步记录：OC.rocketTech.current()/mks()、OH.rocketBlueprint 的 parts/box/几何签名、scr.lab 存储值、头卡 UI 快照，
// 并拍主场景与头卡截图。产物：artifacts/m1/d14-probe.json 与 venue-d14-*.png。
// 说明：原版场景模块私有 c.L.rkKey 未暴露；以 rocketTech.current()/mks() + blueprint 签名 + 截图证明刷新。
// 用法：node scripts/verify/d14-probe.mjs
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

async function main() {
  if (!CHROME) { console.error('未找到 Chrome'); process.exit(2); }
  fs.mkdirSync(OUT, { recursive: true });
  const { server, port } = await startServer();
  const baseUrl = `http://127.0.0.1:${port}`;
  const chromePort = await freePort();
  const { proc, browser, userDir } = await launchChrome(chromePort);
  const out = { probe: {}, shots: [], steps: [], errors: [] };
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
    async function shot(name) {
      const r = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
      const file = path.join(OUT, name);
      fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
      out.shots.push(name);
      return file;
    }
    const hit = async (filter) => evalVal(`(function(){var s=window.__venue.snapshot();var u=s&&s.ui||{};var hs=(u.hitList||[]);var h=hs.filter(${filter})[0];if(!h)return null;return {kind:h.kind,id:h.id,x:h.x+h.w/2,y:h.y+h.h/2};})()`);
    const tap = async (r) => { if (!r) return false; await evalVal(`window.__venue.tap(${r.x}, ${r.y})`); await sleep(520); return true; };
    const navTo = async (key) => evalVal(`(function(){var s=window.__venue.snapshot();var u=s&&s.ui||{};var nav=u.nav||[];for(var i=0;i<nav.length;i++){if(nav[i]&&nav[i].key==='${key}'){var r=nav[i].rect;return r?{x:r.x+r.w/2,y:r.y+r.h/2}:null;}}return null;})()`);
    const info = async () => evalVal(`(function(){
      var G=window.__venue.G, rt=G&&G.OC&&G.OC.rocketTech, api=G&&G.OH&&G.OH.api;
      if(!rt) return {err:'no-rt'};
      var cur=rt.current();
      var mks={}; try{ mks=rt.mks(); }catch(e){ mks={err:e.message}; }
      var bp=null; try{ bp=G.OH.rocketBlueprint?G.OH.rocketBlueprint(mks):null; }catch(e){ bp=null; }
      var sig='', n=0, box=null;
      try{
        if(bp&&bp.parts){ box=bp.box||null; n=bp.parts.length; for(var i=0;i<bp.parts.length;i++){var d=bp.parts[i].d||[]; sig+='P'+d.length+'@'+Math.round((d[0]&&d[0][0]||0))+'/'+Math.round((d[0]&&d[0][1]||0))+';'; for(var j=0;j<d.length;j++){var p=d[j]; sig+=Math.round(p[0]*10)+','+Math.round(p[1]*10)+' ';}}}
      }catch(e){ sig='err:'+e.message; }
      var h=2166136261; for(var k=0;k<sig.length;k++){h^=sig.charCodeAt(k);h=Math.imul(h,16777619);} h=(h>>>0);
      var labRaw=''; try{ labRaw=G.OH.storage.getItem('starharbor.save.scr.lab')||''; }catch(e){ labRaw='err'; }
      var lab=null; try{ lab=labRaw?JSON.parse(labRaw):null; }catch(e){ lab=null; }
      var grp=null; try{ if(rt.groupOf&&cur){ var gg=rt.groupOf(cur.id); grp=gg?{children:gg.children?gg.children.length:null,visible:gg.visible!==false}:null; } }catch(e){ grp='err'; }
      return { cur: cur&&cur.id, mks: mks, bpParts: n, bpBox: box, bpSig: String(h),
        labRocket: lab&&lab.rocket||null, labRocketK: lab&&lab.rocket_kestrel||null,
        labLevels: lab&&lab.levels||null, labV: lab&&lab.v||null, labKeys: lab?Object.keys(lab):[],
        grp: grp,
        tech: { height: (function(){try{return rt.height?rt.height():null;}catch(e){return null;}})() } };
    })()`);
    for (let i = 0; i < 500; i++) {
      const st = await evalVal('window.__venue ? (window.__venue.ready ? "ready" : (window.__venue.stage || "none")) : "none"');
      if (st === 'ready') break;
      await sleep(100);
    }
    await sleep(1600);
    // 1) 麻雀 MK1 主场景
    out.probe.sparrow = await info();
    await shot('venue-d14-main-sparrow.png');
    // 2) 解锁红隼（模拟已到达解锁台的空天站存档）：levels.rocket_kestrel=1；并直接调用研究引擎真实接口 flyRocket 执飞
    out.probe.unlock = await evalVal(`(function(){
      var G=window.__venue.G, OH=G.OH, el=OH.api.el;
      try{ G.OCG.alt=G.OCG.alt||{}; G.OCG.alt.reachedId=function(){return true;}; }catch(e){}
      var lab=el.meta.flags.lab||{};
      lab.v=lab.v||2;
      lab.levels=Object.assign({}, lab.levels||{}, { rocket_kestrel: 1 });
      if(!lab.slots || !lab.slots.length) lab.slots=[{open:true,run:null},{open:true,run:null},{open:true,run:null},{open:true,run:null},{open:true,run:null}];
      el.meta.flags.lab=lab;
      el.meta.gems=999999; el.meta.cash=999999999;
      try{ OH.research.sync(); }catch(e){ return {ok:false,err:String(e&&e.message||e)}; }
      return {ok:true, levels:lab.levels};
    })()`);
    await sleep(300);
    out.probe.flyKestrel = await evalVal(`(function(){var G=window.__venue.G; try{ return G.OH.research.flyRocket('kestrel', 3, 'rocket'); }catch(e){ return {err:String(e&&e.message||e)}; }})()`);
    await sleep(900);
    out.probe.kestrelMk1 = await info();
    await shot('venue-d14-main-kestrel-mk1.png');
    // 3) 科研头卡（红隼 MK1）
    let nav = await navTo('lab'); await tap(nav); await sleep(400);
    let tabR = await hit("function(h){return h.kind==='resTab'&&h.id==='rocket';}");
    if (tabR) { await tap(tabR); await sleep(400); }
    out.probe.kestrelHdrUi = await evalVal(`(function(){var s=window.__venue.snapshot();var r=s&&s.ui&&s.ui.research&&s.ui.research.rocket; if(!r)return null; return {selectedId:r.selectedId||null,name:r.name||null,rangeText:r.rangeText||null, rows:(r.list||[]).map(function(x){return {id:x.id||null, mk:x.mk||null, cur:!!x.current, unlocked:!!x.unlocked};})};})()`);
    await shot('venue-d14-hdr-kestrel.png');
    let back = await hit("function(h){return h.kind==='panelClose';}"); if (back) await tap(back); await sleep(400);
    // 4) 升级红隼 4 部件：真实 research.start + 宝石 skip（notify('complete') → venue 主循环 researchDirty → syncRocketLab → scr.lab/场景重建）
    out.probe.upgrade = await evalVal(`(function(){
      var G=window.__venue.G, OH=G.OH, el=OH.api.el, res=[], last=null;
      el.meta.gems=999999999; el.meta.cash=999999999;
      var ids=['rtNose_kestrel','rtFins_kestrel','rtShield_kestrel','rtEngine_kestrel'];
      for (var r=1; r<=3; r++) for (var i=0;i<ids.length;i++){
        var s=OH.research.start(ids[i]);
        if (!s||!s.ok){ res.push({id:ids[i], round:r, start:s||null}); last={id:ids[i], round:r, start:s||null}; break; }
        var sk=OH.research.skip(s.slot);
        last={id:ids[i], round:r, level:sk&&sk.level, gems:sk&&sk.gems, ok:!!(sk&&sk.ok)};
        res.push(last);
      }
      return {ok:true, last:last, count:res.length};
    })()`);
    await sleep(1000);
    out.probe.kestrelUp = await info();
    await shot('venue-d14-main-kestrel-up.png');
    nav = await navTo('lab'); await tap(nav); await sleep(400);
    tabR = await hit("function(h){return h.kind==='resTab'&&h.id==='rocket';}");
    if (tabR) { await tap(tabR); await sleep(400); }
    out.probe.kestrelHdrUpUi = await evalVal(`(function(){var s=window.__venue.snapshot();var r=s&&s.ui&&s.ui.research&&s.ui.research.rocket; if(!r)return null; return {selectedId:r.selectedId||null,name:r.name||null,rangeText:r.rangeText||null, rows:(r.list||[]).map(function(x){return {id:x.id||null, mk:x.mk||null, cur:!!x.current, unlocked:!!x.unlocked};})};})()`);
    await shot('venue-d14-hdr-kestrel-up.png');
    back = await hit("function(h){return h.kind==='panelClose';}"); if (back) await tap(back); await sleep(400);
    // 5) 执飞切回麻雀：验证 scr.lab.rocket 更新、current()/蓝图签名变化
    out.probe.flySparrow = await evalVal(`(function(){var G=window.__venue.G; try{ return G.OH.research.flyRocket('sparrow', 3, 'rocket'); }catch(e){ return {err:String(e&&e.message||e)}; }})()`);
    await sleep(900);
    out.probe.backToSparrow = await info();
    await shot('venue-d14-main-back-sparrow.png');
    // 6) 再执飞红隼：验证切换回来
    out.probe.flyKestrel2 = await evalVal(`(function(){var G=window.__venue.G; try{ return G.OH.research.flyRocket('kestrel', 3, 'rocket'); }catch(e){ return {err:String(e&&e.message||e)}; }})()`);
    await sleep(900);
    out.probe.kestrelFinal = await info();
    await shot('venue-d14-main-kestrel-final.png');
    // errors?
    out.errors = await evalVal('(function(){var s=window.__venue.snapshot(); return (s&&(s.errors||(s.ui&&s.ui.errors))||[]).slice(0,4);})()').catch(() => []);
    fs.writeFileSync(path.join(OUT, 'd14-probe.json'), JSON.stringify(out, null, 2));
    console.log(JSON.stringify(out.probe).slice(-400));
  } catch (e) {
    out.errors.push(String((e && e.stack) || e));
    try { fs.writeFileSync(path.join(OUT, 'd14-probe.json'), JSON.stringify(out, null, 2)); } catch (e2) { /* ignore */ }
    console.error('PROBE-FAIL', (e && e.stack) || e);
    process.exitCode = 1;
  } finally {
    try { await browser.send('Browser.close'); } catch (e) { /* ignore */ }
    try { proc.kill('SIGKILL'); } catch (e) { /* ignore */ }
    try { server.close(); } catch (e) { /* ignore */ }
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
}
main().then(() => process.exit(process.exitCode || 0)).catch((e) => { console.error(e); process.exit(1); });

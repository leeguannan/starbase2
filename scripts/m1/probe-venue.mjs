#!/usr/bin/env node
// M1-4 开发探针：在包内 venue 沙箱（scripts/harness/venue.html）里运行 minigame 包，
// 等就绪后执行给定的 JS 表达式（每条表达式在页面主世界求值，可访问 window.__venue.G.OH.api），
// 把结果以 JSON 打印。用于读取原版运行时数据（页签、卡片模型、sim API 等），不写入任何产物。
//
// 用法：node scripts/m1/probe-venue.mjs "<expr1>" ["<expr2>" ...]
// 示例：node scripts/m1/probe-venue.mjs "Object.keys(window.__venue.G.OH.api)"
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
const W = 390, H = 844, DPR = 2;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CHROME = process.env.IRL_CHROME || [
  path.join(os.homedir(), 'Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => fs.existsSync(p));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8' };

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
    } catch (e) { res.writeHead(500); res.end('err ' + e); }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port })));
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
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener('open', () => res());
      this.ws.addEventListener('error', (e) => rej(new Error('ws error ' + (e.message || ''))));
    });
    this.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (!m.id) return;
      const p = this.pending.get(m.id);
      if (!p) return;
      this.pending.delete(m.id);
      if (m.error) p.rej(new Error(m.error.message));
      else p.res(m.result);
    });
  }
  send(method, params = {}, sessionId) {
    const id = ++this.seq;
    const msg = { id, method, params };
    if (sessionId) msg.sessionId = sessionId;
    return new Promise((res, rej) => { this.pending.set(id, { res, rej }); this.ws.send(JSON.stringify(msg)); });
  }
}

async function main() {
  const exprs = process.argv.slice(2);
  if (!exprs.length) { console.error('usage: node scripts/m1/probe-venue.mjs "<js expr>" ...'); process.exit(2); }
  if (!CHROME) { console.error('chrome not found'); process.exit(2); }
  const { server, port } = await startServer();
  const browserPort = await freePort();
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sh-m1-probe-'));
  const proc = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${browserPort}`, `--user-data-dir=${userDir}`,
    '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
    `--window-size=${W},${H}`, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore'] });
  let code = 1;
  try {
    let version = null;
    for (let i = 0; i < 120; i++) {
      try { version = await (await fetch(`http://127.0.0.1:${browserPort}/json/version`)).json(); break; } catch { await sleep(150); }
    }
    if (!version) throw new Error('chrome did not start');
    const browser = new CDP(version.webSocketDebuggerUrl);
    await browser.ready;
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (m, p) => browser.send(m, p, sessionId);
    await send('Runtime.enable');
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DPR, mobile: true, screenWidth: W, screenHeight: H });
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/__harness/venue.html` });
    async function evalVal(expression) {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) return { __evalError: (r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text };
      return r.result.value;
    }
    let ready = false;
    for (let i = 0; i < 500; i++) {
      let st = 'none';
      try { st = await evalVal('window.__venue ? ((window.__venue.ready || (window.__venue.G && window.__venue.G.__starharbor && window.__venue.G.__starharbor.ready)) ? "ready" : "wait") : "none"'); } catch { st = 'wait'; }
      if (st === 'ready') { ready = true; break; }
      await sleep(100);
    }
    if (!ready) throw new Error('venue not ready');
    await sleep(600);
    for (const ex of exprs) {
      const v = await evalVal(ex);
      console.log('>>> ' + ex);
      console.log(JSON.stringify(v, null, 2));
    }
    code = 0;
    try { browser.ws.close(); } catch { /* ignore */ }
  } catch (e) {
    console.error('PROBE ERROR', e && e.stack || e);
  } finally {
    try { proc.kill('SIGKILL'); } catch { /* ignore */ }
    server.close();
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
  process.exit(code);
}
main();

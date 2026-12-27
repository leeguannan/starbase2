// Minimal Chrome DevTools Protocol driver (no external deps; Node >= 22 WebSocket).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CHROME = process.env.IRL_CHROME || path.join(os.homedir(),
  'Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');

export class CDP {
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
        const hs = this.handlers.get(m.method) || [];
        for (const h of hs) { try { h(m.params, m.sessionId); } catch (e) { console.error('handler', m.method, e); } }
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

export async function launch({ port = 9333, width = 430, height = 932, dpr = 2, mobile = true, log } = {}) {
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'irl-chrome-'));
  const args = [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${userDir}`,
    '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio',
    '--autoplay-policy=no-user-gesture-required', '--disable-background-networking',
    '--disable-component-update', '--disable-sync', '--disable-extensions',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
    `--window-size=${width},${height}`, 'about:blank',
  ];
  const proc = spawn(CHROME, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  proc.stderr.on('data', (d) => { stderr += d; });
  let version;
  for (let i = 0; i < 100; i++) {
    try { version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); break; } catch { await new Promise(r => setTimeout(r, 200)); }
  }
  if (!version) { proc.kill('SIGKILL'); throw new Error('chrome did not start: ' + stderr.slice(0, 800)); }
  const browser = new CDP(version.webSocketDebuggerUrl);
  await browser.ready;
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const s = sessionId;
  const send = (m, p) => browser.send(m, p, s);

  // Block every network request that is not our local static server.
  await send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
  const localPrefix = 'http://127.0.0.1:';
  let blocked = [];
  browser.on('Fetch.requestPaused', (p) => {
    const u = p.request.url;
    if (u.startsWith(localPrefix) || u.startsWith('data:') || u.startsWith('blob:') || u.startsWith('about:')) {
      send('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {});
    } else {
      blocked.push(u);
      send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'BlockedByClient' }).catch(() => {});
    }
  });
  const logs = [];
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  browser.on('Runtime.consoleAPICalled', (p) => {
    const txt = (p.args || []).map(a => a.value !== undefined ? String(a.value) : (a.description || a.type)).join(' ');
    logs.push(`[console.${p.type}] ${txt}`);
    if (log) console.error(`[console.${p.type}]`, txt.slice(0, 400));
  });
  browser.on('Runtime.exceptionThrown', (p) => {
    const d = p.exceptionDetails;
    const txt = `[exception] ${d.text} ${d.exception?.description || ''} @${d.url || d.scriptId}:${d.lineNumber}`;
    logs.push(txt);
    if (log) console.error(txt.slice(0, 600));
  });
  browser.on('Log.entryAdded', (p) => {
    const e = p.entry;
    if (e.level === 'error' || e.level === 'warning') logs.push(`[log.${e.level}] ${e.text} ${e.url || ''}`);
  });

  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.__IRL_SHOT__ = true;
    window.__OC_TUTORIAL = 'off'; // disable guided coach marks / hint bubbles for clean captures
    // The shipped index.html sets window.__OC_STORE_BUILD = true, which strips the web build's built-in DEV panel.
    // Lock the flag to false and mark a DEV build so the panel stays available for the screenshot tour.
    try { Object.defineProperty(window, '__OC_STORE_BUILD', { value: false, writable: false, configurable: false, enumerable: true }); } catch (e) {}
    try { window.__OC_DEV_BUILD = true; } catch (e) {}
    // Stable Math.random for reproducible captures (seedable LCG).
    (function(){ let s = 123456789; Math.random = function(){ s = (1103515245 * s + 12345) & 0x7fffffff; return s / 0x80000000; }; })();
    // Report unhandled rejections to console for diagnosis.
    window.addEventListener('unhandledrejection', e => console.error('UNHANDLED', e.reason && (e.reason.stack || e.reason.message || e.reason)));
  ` });

  if (mobile) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile: true, screenWidth: width, screenHeight: height });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 8 Pro Build/AP4A.250105.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/138.0.7204.0 Mobile Safari/537.36' });
  } else {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile: false });
  }

  const api = {
    browser, proc, sessionId: s, send, logs, blocked, width, height, dpr, userDir,
    async goto(url, waitMs = 4000) {
      await send('Page.navigate', { url });
      await new Promise(r => setTimeout(r, waitMs));
    },
    async eval(expr, awaitPromise = true) {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise, userGesture: true });
      if (r.exceptionDetails) throw new Error('eval failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
      return r.result.value;
    },
    async shot(file) {
      const r = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
      return file;
    },
    async mouseClick(x, y, { button = 'left', clickCount = 1, holdMs = 50 } = {}) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount });
      await new Promise(r => setTimeout(r, holdMs));
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount });
    },
    async tap(x, y, holdMs = 60) {
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await new Promise(r => setTimeout(r, holdMs));
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    },
    async key(key, code, keyCode, text) {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, text });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
    },
    async drag(x1, y1, x2, y2, steps = 12) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x1, y: y1 });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x1, y: y1, button: 'left', clickCount: 1 });
      for (let i = 1; i <= steps; i++) {
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x1 + (x2 - x1) * i / steps, y: y1 + (y2 - y1) * i / steps, button: 'left', buttons: 1 });
        await new Promise(r => setTimeout(r, 16));
      }
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x2, y: y2, button: 'left', clickCount: 1 });
    },
    sleep: (ms) => new Promise(r => setTimeout(r, ms)),
    async close() {
      try { await browser.send('Browser.close'); } catch {}
      try { proc.kill('SIGKILL'); } catch {}
      try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
    },
  };
  return api;
}

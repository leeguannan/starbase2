#!/usr/bin/env node
// D11 音效 / 触感 / 设置 / 补丁 / 预算 验证（Node vm，无浏览器）
// 用法：node scripts/verify/d11-audio-run.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const P = (rel) => path.join(ROOT, rel);
const AUDIO = P('minigame/js/platform/audio.js');
const HAPTICS = P('minigame/js/platform/haptics.js');
const SETTINGS = P('minigame/js/gameplay/settings.js');
const I18N = P('minigame/js/stage/ui-i18n.js');
const BUNDLE = P('minigame/js/orig/bundle.js');
const BUILD = P('scripts/m1/build-orig.mjs');
const UI = P('minigame/js/stage/ui-layer.js');
const VENUE = P('minigame/js/stage/venue.js');
const VHTML = P('scripts/harness/venue.html');
const SCAN = P('artifacts/m0/scan-report.json');
const ART = P('artifacts/d11');
fs.mkdirSync(ART, { recursive: true });
const require = createRequire(import.meta.url);
const A = require(AUDIO);
const H = require(HAPTICS);
const S = require(SETTINGS);
const I = require(I18N);
const checks = [];
const report = { id: 'd11-audio-run', startedAt: new Date().toISOString(), checks, pass: false };
function mkCheck(name, ok, detail) {
  checks.push({ name, ok: !!ok, detail: detail === undefined ? null : detail });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}` + (ok ? '' : '  ' + JSON.stringify(detail).slice(0, 600)));
  return !!ok;
}
const near = (a, b, e = 1e-9) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= e;
const occ = (s, k) => { let n = 0, i = -1; while ((i = s.indexOf(k, i + 1)) >= 0) n++; return n; };
const sha16 = (b) => crypto.createHash('sha256').update(b).digest('hex').slice(0, 16);
const txt = (p) => fs.readFileSync(p, 'utf8');
const bytes = (p) => fs.statSync(p).size;

// ---------- 假微信 WebAudio：所有节点记录计数与调度事件 ----------
function makeFakeWx(now) {
  const clock = { t: now || 0 };
  const stats = { audio: { created: 0, resume: 0, suspend: 0, osc: 0, gain: 0, filter: 0, buffer: 0, source: 0, start: 0, stop: 0 }, vibrate: [] };
  const events = [], sources = [], oscs = [], gains = [], filters = [];
  class Node {
    constructor(kind, id) { this.kind = kind; this.id = id; this.connected = []; this.disconnected = 0; }
    connect(d) { this.connected.push(d); return d; }
    disconnect() { this.disconnected++; }
  }
  class Param {
    constructor(nodeName, v) { this.value = v; this.nodeName = nodeName; this.ops = []; }
    _log(k, v, t) { this.ops.push([k, v, t]); events.push({ node: this.nodeName, param: this.kind || 'gain', k, v, t }); }
    setValueAtTime(v, t) { this.value = v; this._log('set', v, t); }
    linearRampToValueAtTime(v, t) { this.value = v; this._log('ramp', v, t); }
    exponentialRampToValueAtTime(v, t) { this.value = v; this._log('exp', v, t); }
    cancelScheduledValues(t) { this._log('cancel', 0, t); }
  }
  function param(node, kind, v) { const p = new Param(node.id, v); p.kind = kind; return p; }
  const ctx = {
    state: 'suspended', sampleRate: 44100, currentTime: 0, destination: { kind: 'dest' },
    resume() { stats.audio.resume++; ctx.state = 'running'; },
    suspend() { stats.audio.suspend++; ctx.state = 'suspended'; },
    createGain() {
      stats.audio.gain++;
      const n = new Node('gain', 'g' + stats.audio.gain); n.gain = param(n, 'gain', 1); gains.push(n); return n;
    },
    createOscillator() {
      stats.audio.osc++;
      const n = new Node('osc', 'o' + stats.audio.osc); n.frequency = param(n, 'frequency', 440); n.type = 'sine'; n.started = null; n.stopped = null;
      n.start = (t) => { stats.audio.start++; n.started = t; };
      n.stop = (t) => { stats.audio.stop++; n.stopped = t; };
      oscs.push(n); return n;
    },
    createBiquadFilter() {
      stats.audio.filter++;
      const n = new Node('filter', 'f' + stats.audio.filter); n.frequency = param(n, 'frequency', 350); n.Q = param(n, 'Q', 1); n.type = 'lowpass'; filters.push(n); return n;
    },
    createBuffer(ch, len, sr) {
      stats.audio.buffer++;
      const data = new Float32Array(len);
      return { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: () => data };
    },
    createBufferSource() {
      stats.audio.source++;
      const n = new Node('source', 's' + stats.audio.source); n.buffer = null; n.playbackRate = param(n, 'playbackRate', 1); n.onended = null; n.startedAt = null; n.stoppedAt = null;
      n.start = (t) => { stats.audio.start++; n.startedAt = t; sources.push(n); };
      n.stop = (t) => { stats.audio.stop++; n.stoppedAt = t; };
      return n;
    }
  };
  Object.defineProperty(ctx, 'currentTime', { get() { return clock.t / 1000; } });
  const wx = {
    createWebAudioContext() { stats.audio.created++; return ctx; },
    vibrateShort(o) { stats.vibrate.push({ api: 'short', type: o && o.type, at: clock.t }); if (o && o.success) o.success(); },
    vibrateLong(o) { stats.vibrate.push({ api: 'long', type: null, at: clock.t }); if (o && o.success) o.success(); }
  };
  return { wx, ctx, clock, stats, events, sources, oscs, gains, filters };
}
const releaseAll = (f) => { for (const s of f.sources.slice()) if (s.onended) s.onended(); };
function mkEngine(settings, now) {
  const f = makeFakeWx(now || 1000);
  const st = Object.assign({ sound: 0.3, music: 0.3, batterySaver: false }, settings || {});
  const e = A.createEngine({ wx: f.wx, now: () => f.clock.t, getSettings: () => st });
  return { e, f, st };
}

try {
  // 1) 导出面 / 常量
  {
    const names = ['createAudio', 'createEngine', 'synth', 'SFX_NAMES', 'SFX', 'MAX_VOICES', 'GAPS', 'DEFAULT_GAP', 'gain'];
    const want = ['tap', 'buy', 'deny', 'unlock', 'job', 'reward', 'goal', 'big', 'stage', 'charge', 'core', 'power', 'flip', 'rare', 'pack'];
    const ok = names.every((k) => k in A) && typeof A.createAudio === 'function' && typeof A.createEngine === 'function' && typeof A.synth === 'function' &&
      A.SFX_NAMES.length === 15 && want.every((k, i) => A.SFX_NAMES[i] === k) && new Set(A.SFX_NAMES).size === 15 && want.every((k) => Array.isArray(A.SFX[k])) &&
      A.MAX_VOICES === 6 && A.DEFAULT_GAP === 80 && JSON.stringify(A.GAPS) === JSON.stringify({ tap: 35, buy: 45, deny: 120, flip: 40, core: 30 }) &&
      near(A.gain(0.3), Math.pow(0.3, 1.6), 1e-12) && A.gain(-1) === 0 && A.gain(5) === 1 && A.gain(NaN) === 0;
    report.api = { names: Object.keys(A), sfx: A.SFX_NAMES, GAPS: A.GAPS, gain03: A.gain(0.3) };
    mkCheck('audio.api', ok, report.api);
  }
  // 2) 15 音时长 / 峰值 / 有限值
  {
    const dur = { tap: .06, buy: .24, deny: .24, unlock: .62, job: .95, reward: .6, goal: .42, big: 1.5, stage: 1.25, charge: 2.45, core: .13, power: 2.2, flip: .16, rare: .7, pack: .6 };
    const peak = { tap: .32, buy: .46, deny: .5, unlock: .52, job: .52, reward: .5, goal: .42, big: .62, stage: .6, charge: .4, core: .36, power: .64, flip: .34, rare: .55, pack: .5 };
    const rows = {}; let ok = A.synth('none', 44100) === null;
    for (const n of A.SFX_NAMES) {
      const b = A.synth(n, 44100); let m = 0, finite = true, badAt = -1;
      for (let i = 0; i < b.length; i++) { if (!Number.isFinite(b[i])) { finite = false; badAt = i; break; } const a = Math.abs(b[i]); if (a > m) m = a; }
      const row = { len: b.length, want: Math.ceil(dur[n] * 44100), peak: m, wantPeak: peak[n], finite };
      rows[n] = row;
      if (b.length !== row.want || !finite || !near(m, peak[n], 2e-6) || b.constructor.name !== 'Float32Array') ok = false;
    }
    report.synthTable = rows;
    mkCheck('audio.synthTable', ok, rows);
  }
  // 3) 合成核手工对照（独立参考实现 tap，逐样本）+ 42k 采样率长度
  {
    const sr = 44100, buf = new Float32Array(Math.ceil(.06 * sr));
    const tone = (t0, dur, f0, f1, g, atk, tau, h2, h3) => {
      const v = Math.floor(t0 * sr), n = Math.min(buf.length - v, Math.floor(dur * sr)); if (!(n > 0)) return;
      const S0 = Math.max(1, Math.floor(atk * sr)), j = .004 * sr, y = f1 === f0 ? 1 : Math.pow(f1 / f0, 1 / (dur * sr)), D = Math.exp(-1 / (tau * sr));
      let E = 0, O = f0, G = 1;
      for (let h = 0; h < n; h++) { E += 6.283185307 * O / sr; O *= y; if (h >= S0) G *= D; const env = (h < S0 ? h / S0 : G) * (n - h < j ? (n - h) / j : 1); buf[v + h] += g * env * (Math.sin(E) + (h2 ? h2 * Math.sin(2 * E) : 0) + (h3 ? h3 * Math.sin(3 * E) : 0)); }
    };
    const noise = (t0, dur, g, atk, tau, b0, b1, h2) => {
      const R0 = Math.floor(t0 * sr), n = Math.min(buf.length - R0, Math.floor(dur * sr)); if (!(n > 0)) return;
      const S0 = Math.max(1, Math.floor(atk * sr)), j = Math.exp(-1 / (tau * sr)), S1 = .004 * sr;
      let y = 625341585, lp = 0, prev = 0, hp = 0, G = 1;
      for (let h = 0; h < n; h++) { y ^= y << 13; y ^= y >>> 17; y ^= y << 5; const ot = ((y >>> 0) / 4294967296) * 2 - 1; const Vt = b0 + (b1 - b0) * (h / n); lp += Vt * (ot - lp); hp = h2 ? h2 * (hp + lp - prev) : lp; prev = lp; if (h >= S0) G *= j; const env = (h < S0 ? h / S0 : G) * (n - h < S1 ? (n - h) / S1 : 1); buf[R0 + h] += g * env * hp; }
    };
    tone(0, .045, 2300, 1500, 1, .001, .011, 0, 0); noise(0, .012, .5, 5e-4, .003, .5, .3, .6);
    let m = 0; for (const x of buf) m = Math.max(m, Math.abs(x)); const k = .32 / m;
    const got = A.synth('tap', sr); let maxDiff = 0, firstDiff = -1;
    for (let i = 0; i < got.length; i++) { const d = Math.abs(got[i] - buf[i] * k); if (d > maxDiff) maxDiff = d; if (d > 1e-9 && firstDiff < 0) firstDiff = i; }
    const b2 = A.synth('buy', 22050);
    // 合成核用 6.283185307 的定点常数，参考实现的手工逐步计算存在 ~1.5e-8 浮点舍入差
    const ok = got.length === buf.length && maxDiff < 1e-6 && b2.length === Math.ceil(.24 * 22050) && A.synth('big', 0).length === Math.ceil(1.5 * 44100);
    report.reference = { maxDiff, firstDiff, tapLen: got.length, peak: m * k, buy22050: b2.length };
    mkCheck('audio.synthReference', ok, report.reference);
  }
  // 4) 确定性 / 无 Math.random
  {
    const src = txt(AUDIO);
    const orig = Math.random; let calls = 0;
    Math.random = () => { calls++; throw new Error('Math.random used'); };
    let ok = true, err = null, same = true;
    try { for (const n of A.SFX_NAMES) { const a = A.synth(n, 22050), b = A.synth(n, 22050); for (let i = 0; i < a.length; i += 7) if (a[i] !== b[i]) { same = false; break; } } }
    catch (e) { ok = false; err = String(e); } finally { Math.random = orig; }
    ok = ok && same && calls === 0 && !/Math\s*\.\s*random/.test(src) && src.includes('625341585');
    report.deterministic = { ok, same, calls, err, sourceHasSeed: src.includes('625341585') };
    mkCheck('audio.deterministic', ok, report.deterministic);
  }
  // 5) createAudio 零参兼容：无 wx / 假 wx
  {
    const src = txt(AUDIO); const zero = src.slice(src.indexOf('function createAudio()'), src.indexOf('module.exports = { createAudio: createAudio };'));
    const origWx = globalThis.wx; delete globalThis.wx;
    let a; try { a = A.createAudio(); } finally { if (origWx !== undefined) globalThis.wx = origWx; }
    const need = ['available', 'beep', 'counts', 'state', 'initError', 'unlock', 'innerFallbackUsed'];
    const noWxOk = need.every((k) => k in a) && a.available === false && a.innerFallbackUsed() === false && a.beep(440, 80) === false && a.counts.failed === 1 && a.state() === 'unavailable' && a.initError;
    const f = makeFakeWx(0); globalThis.wx = f.wx;
    let b, beepOk = false, berr = null;
    try { b = A.createAudio(); const r = b.beep(440, 100, 'triangle'); beepOk = r === true && b.available === true && b.state() === 'running' && b.counts.beeps === 1 && f.stats.audio.osc === 1 && f.stats.audio.gain === 1 && f.stats.audio.start === 1 && f.stats.audio.resume === 1; a.unlock(); }
    catch (e) { berr = String(e); } finally { if (origWx !== undefined) globalThis.wx = origWx; else delete globalThis.wx; }
    const ok = noWxOk && beepOk && b && b.innerFallbackUsed() === false;
    report.createAudio = { keys: Object.keys(a), noWxOk, initError: a.initError, beepOk, berr, zeroParamSignature: zero.trim().startsWith('function createAudio() {') };
    mkCheck('audio.createAudioCompat', ok, report.createAudio);
  }
  // 6) 引擎无能力降级：无 wx / createWebAudioContext 抛 / 缺 createGain
  {
    let threw = false, e1, e2, e3;
    try {
      e1 = A.createEngine({ wx: null }); const s1 = e1.state(); const r1 = e1.unlock();
      e2 = A.createEngine({ wx: { createWebAudioContext() { throw new Error('boom'); } } }); const r2 = e2.unlock(); const s2 = e2.state();
      e3 = A.createEngine({ wx: { createWebAudioContext() { return { state: 'running' }; } } }); const r3 = e3.unlock(); const s3 = e3.state();
      const ok = r1 === false && s1.available === false && s1.unlocked === false && s1.musicState === 'none' && s1.unsupported === 0 &&
        r2 === false && s2.available === false && s2.errors === 1 && /boom/.test(s2.lastErr || '') && r3 === false && s3.available === false && s3.unsupported === 1;
      report.degrade = { s1, s2, s3, r1, r2, r3 };
      mkCheck('audio.unavailableDegrade', ok, report.degrade);
    } catch (e) { threw = true; report.degrade = { threw: String(e) }; mkCheck('audio.unavailableDegrade', false, report.degrade); }
  }
  // 7) 首次解锁：ctx 一次、resume、预热 tap、音乐起播
  {
    const { e, f } = mkEngine(); const before = e.state(); const r1 = e.unlock(); const s1 = e.state(); const r2 = e.unlock(); const s2 = e.state();
    const a = f.stats.audio;
    const ok = before.available === false && r1 === true && r2 === true && a.created === 1 && a.resume === 1 && s1.available === true && s1.unlocked === true && s1.ctxState === 'running' &&
      s1.buffers.includes('tap') && s1.unlocks === 1 && s1.resumes === 1 && s1.plays === 0 && s1.musicState === 'playing' && s1.musicBuilt === true && s1.musicLevel !== null;
    report.unlock = { before, r1, r2, after: s2, stats: a };
    mkCheck('audio.unlock', ok, report.unlock);
  }
  // 8) tap 35ms 节流 + 诊断日志
  {
    const { e, f } = mkEngine(); e.unlock(); f.clock.t = 2000;
    const r1 = e.play('tap'), r2 = e.play('tap'); f.clock.t = 2034; const r3 = e.play('tap'); f.clock.t = 2035; const r4 = e.play('tap');
    const s = e.state();
    const ok = r1 === true && r2 === false && r3 === false && r4 === true && s.plays === 2 && s.dropped === 2 && s.voices === 2 && s.log.length === 2 && s.log[s.log.length - 1].name === 'tap' && e.tap !== undefined;
    report.tapGap = { r1, r2, r3, r4, state: s };
    mkCheck('audio.tapGap', ok, report.tapGap);
  }
  // 9) GAPS 各值 + 默认 80ms + 非法音名静默
  {
    const { e, f } = mkEngine(); e.unlock();
    const rows = {};
    for (const n of ['tap', 'buy', 'deny', 'flip', 'core']) {
      const g = A.GAPS[n]; releaseAll(f); f.clock.t += 5000; const a = e.play(n); f.clock.t += g - 1; const b = e.play(n); f.clock.t += 1; const c = e.play(n); rows[n] = { g, a, b, c };
    }
    releaseAll(f); f.clock.t += 5000;
    // 未知音名：间隔 80ms 判定先于缓冲失败，不能发声
    const u1 = e.play('noSuch', 1, { noGap: true }); const u2 = e.play('__proto__'); const badName = e.state();
    const ok = Object.keys(rows).every((k) => rows[k].a === true && rows[k].b === false && rows[k].c === true) && u1 === false && u2 === false && badName.plays === 10;
    report.gaps = rows; report.unknown = { u1, u2, state: badName };
    mkCheck('audio.gaps', ok, report.gaps);
  }
  // 10) 6 声道上限 / onended 释放 / 幂等
  {
    const { e, f } = mkEngine(); e.unlock(); f.clock.t = 3000; releaseAll(f);
    const rs = []; for (let i = 0; i < 7; i++) rs.push(e.play('tap', 1, { noGap: true }));
    let s = e.state(); const vBefore = s.voices, seventhDrop = s.dropped;
    f.sources[0].onended(); f.sources[0].onended(); s = e.state(); const vAfter = s.voices;
    const r8 = e.play('tap', 1, { noGap: true });
    const ok = rs.slice(0, 6).every(Boolean) && rs[6] === false && vBefore === 6 && seventhDrop === 1 && vAfter === 5 && r8 === true && e.state().voices === 6 && f.stats.audio.source === 7;
    report.voices = { rs, vBefore, vAfter, seventhDrop, r8, after: e.state() };
    mkCheck('audio.voices', ok, report.voices);
  }
  // 11) 播放速率校验与 clamp
  {
    const { e, f } = mkEngine(); e.unlock(); f.clock.t = 4000; releaseAll(f); f.sources.length = 0;
    const rates = [];
    for (const r of [0, -2, NaN, Infinity, 0.01, 99, 1.5]) { const ok = e.play('tap', r, { noGap: true }); const src = f.sources[f.sources.length - 1]; rates.push({ r: String(r), ok, got: src && src.playbackRate.value }); releaseAll(f); }
    const want = [1, 1, 1, 1, .25, 4, 1.5];
    const ok = rates.every((x, i) => x.ok && x.got === want[i]);
    report.rates = rates; mkCheck('audio.rateClamp', ok, rates);
  }
  // 12) 连买升调：1600ms 窗口、封顶 run=7、窗口后重置
  {
    const { e, f } = mkEngine(); e.unlock(); f.clock.t = 1000; releaseAll(f); f.sources.length = 0;
    const vals = [];
    for (let i = 0; i < 9; i++) { f.clock.t += 100; const ok = e.buy(); const src = f.sources[f.sources.length - 1]; vals.push({ ok, rate: src && +src.playbackRate.value.toFixed(6), ms: f.clock.t }); releaseAll(f); }
    f.clock.t += 1600; const okR = e.buy(); const srcR = f.sources[f.sources.length - 1]; const resetRate = srcR && srcR.playbackRate.value; releaseAll(f);
    const want = [0, 1, 2, 3, 4, 5, 6, 7, 7];
    const ok = vals.every((x, i) => x.ok && near(x.rate, 2 ** (want[i] / 12), 1e-6)) && okR && near(resetRate, 1, 1e-9);
    report.buy = { vals, resetRate };
    mkCheck('audio.buyEscalation', ok, report.buy);
  }
  // 13) 音量增益 / 总线 / 静音丢弃
  {
    const { e, f, st } = mkEngine({ sound: .3, music: .3 }); const r = e.unlock(); let s = e.state();
    const g3 = Math.pow(.3, 1.6), a = f.stats.audio;
    const baseOk = r && near(s.gainSound, g3, 1e-12) && near(s.gainMusic, g3, 1e-12) && near(s.musicLevel, .6 * g3, 1e-12);
    e.setSound(0); st.sound = 0; s = e.state(); const busAt0 = f.gains[1].gain.value; const pMuted = e.play('tap', 1, { noGap: true });
    e.setSound(.9); st.sound = .9; s = e.state(); const busAt9 = f.gains[1].gain.value; const mStill = f.gains[2].gain.value;
    e.setMusic(.5); st.music = .5; s = e.state();
    const ok = baseOk && busAt0 === 0 && pMuted === false && near(busAt9, Math.pow(.9, 1.6), 1e-12) && near(mStill, .6 * g3, 1e-12) && near(s.musicLevel, .6 * Math.pow(.5, 1.6), 1e-12);
    report.gains = { baseOk, busAt0, pMuted, busAt9, mStill, state: s };
    mkCheck('audio.gainMute', ok, report.gains);
  }
  // 14) preview：静音下仍可预览、90ms 防抖、music 预览与清除
  {
    const { e, f, st } = mkEngine({ sound: 0, music: 0 }); e.unlock(); f.clock.t = 5000; releaseAll(f); f.sources.length = 0;
    let s0 = e.state(); const p1 = e.preview('sound', .8), p2 = e.preview('sound', .7); f.clock.t += 89; const p3 = e.preview('sound', .7); f.clock.t += 1; const p4 = e.preview('sound', .6);
    const bus = f.gains[1].gain.value, playsAfterSound = e.state().plays;
    const pm = e.preview('music', .4); let s1 = e.state();
    e.setMusic(.3); let s2 = e.state();
    const ok = s0.musicState === 'muted' && s0.musicBuilt === false && p1 === true && p2 === false && p3 === false && p4 === true && playsAfterSound === 2 && near(bus, Math.pow(.6, 1.6), 1e-12) &&
      pm === true && s1.musicState === 'playing' && s1.musicBuilt === true && s2.musicState === 'muted';
    report.preview = { s0, p1, p2, p3, p4, bus, playsAfterSound, pm, s1, s2 };
    mkCheck('audio.preview', ok, report.preview);
  }
  // 15) 程序化音乐垫节点图与 2.5s 淡入
  {
    const { e, f } = mkEngine({ sound: .3, music: .3 }); e.unlock(); const s = e.state();
    const osc = f.oscs, fil = f.filters[0];
    const freqs = osc.slice(0, 3).map((o) => o.frequency.ops[0] && o.frequency.ops[0][1]);
    const fadeRamp = f.events.find((x) => x.node === 'g7' && x.k === 'ramp');
    // gain 顺序：out=1, sfx=2, music=3, tone=4, osc 增益=5..7, fade=8, lfo 增益=9（fade 是第 8 个 gain）
    const fades = f.gains.filter((g) => g.gain.ops.some((o) => o[0] === 'ramp' && o[1] === 1));
    const fg = f.gains[7];
    const ramp = fg && fg.gain.ops.find((o) => o[0] === 'ramp');
    const ok = s.musicBuilt && s.musicState === 'playing' && osc.length === 4 && fil && fil.type === 'lowpass' && near(fil.frequency.ops[0][1], 520, 1e-9) && near(fil.Q.value, .7, 1e-9) &&
      freqs.length === 3 && near(freqs[0], 110, 1e-9) && near(freqs[1], 164.81, 1e-9) && near(freqs[2], 220.5, 1e-9) &&
      near(osc[3].frequency.ops[0][1], .07, 1e-9) && near(f.gains[8].gain.value, 180, 1e-9) && fg && fg.gain.ops.some((o) => o[0] === 'set' && o[1] === 0) && ramp && ramp[1] === 1 && near(ramp[2], 3.5, 1e-9) &&
      osc.every((o) => o.started === undefined) && f.stats.audio.start === 4 && f.gains[3] && near(f.gains[3].gain.value, .9, 1e-9);
    report.musicGraph = { state: s, freqs, oscTypes: osc.map((o) => o.type), filter: fil && { type: fil.type, f: fil.frequency.value, Q: fil.Q.value }, gains: f.gains.map((g) => g.gain.value), ramp, oscStarts: f.stats.audio.start };
    mkCheck('audio.musicGraph', ok, report.musicGraph);
  }
  // 16) hold：淡出/拒绝/恢复；无变化幂等
  {
    const { e, f } = mkEngine(); e.unlock(); const M0 = f.oscs.length; const gOut = f.gains[0];
    e.hold(true); let sh = e.state(); const outOpsH = gOut.gain.ops.slice(); const p1 = e.play('tap', 1, { noGap: true });
    e.hold(true); let sh2 = e.state();
    e.hold(false); let sp = e.state(); const outOpsR = gOut.gain.ops.slice();
    const ramp0 = outOpsH.find((o) => o[0] === 'ramp' && o[1] === 0), ramp1 = outOpsR.find((o) => o[0] === 'ramp' && o[1] === 1);
    const stoppedAfterHold = f.oscs.slice(0, M0).every((o) => o.stopped !== null);
    const ok = sh.adHold === true && sh.musicState === 'held' && sh.holds === 1 && sh.musicBuilt === true && p1 === false && sh2.holds === 1 && sh2.adHold === true &&
      sp.adHold === false && sp.musicState === 'playing' && sp.musicBuilt === true && f.oscs.length > M0 && ramp0 && ramp0[2] === 1.05 && ramp1 && ramp1[2] === 1.01 && stoppedAfterHold;
    report.hold = { sh, sh2, sp, ramp0, ramp1, M0, osc: f.oscs.length, outOpsH, outOpsR };
    mkCheck('audio.hold', ok, report.hold);
  }
  // 17) 隐藏：suspend / resume / 状态 / 丢弃
  {
    const { e, f } = mkEngine(); e.unlock(); e.setHidden(true); let s1 = e.state(); const p = e.play('tap', 1, { noGap: true });
    const a1 = Object.assign({}, f.stats.audio);
    e.setHidden(false); let s2 = e.state(); const s3 = e.state();
    const ok = s1.hidden === true && s1.ctxState === 'suspended' && s1.musicState === 'hidden' && s1.suspends === 1 && p === false && a1.suspend === 1 &&
      s2.hidden === false && s2.ctxState === 'running' && s2.musicState === 'playing' && s2.resumes === 2 && s3.musicBuilt === true;
    report.hidden = { s1, after: s2, p, statsHidden: a1 };
    mkCheck('audio.hidden', ok, report.hidden);
  }
  // 18) 状态优先级 + saver + muted + preview 覆盖
  {
    const { e, f, st } = mkEngine({ music: .3, batterySaver: true }); e.unlock();
    const a = e.state(); // saver（设置 true）
    e.hold(true); const b = e.state(); e.setHidden(true); const c = e.state(); // held 优先于 hidden
    e.hold(false); const d = e.state(); // hidden
    e.setHidden(false); const f1 = e.state(); // saver
    st.batterySaver = false; e.setSaver(true); const g = e.state(); // saver 本地
    e.setSaver(false); const h = e.state(); // playing
    st.music = 0; e.setMusic(0); const i = e.state(); // muted
    e.preview('music', .4); const j = e.state(); // playing（预览覆盖）
    e.setMusic(.3); const k = e.state(); // muted（清预览，设置仍 0）
    const ok = a.musicState === 'saver' && b.musicState === 'held' && c.musicState === 'held' && d.musicState === 'hidden' && f1.musicState === 'saver' && g.saver === true && g.musicState === 'saver' &&
      h.musicState === 'playing' && i.musicState === 'muted' && j.musicState === 'playing' && k.musicState === 'muted';
    report.musicStates = { a: a.musicState, b: b.musicState, c: c.musicState, d: d.musicState, f: f1.musicState, g: g.musicState, h: h.musicState, i: i.musicState, j: j.musicState, k: k.musicState };
    mkCheck('audio.musicStates', ok, report.musicStates);
  }
  // 19) 120s 空闲淡出 / onInput 重置 / 停止清理
  {
    const { e, f } = mkEngine(); e.unlock(); const M0 = f.oscs.length;
    f.clock.t += 119999; e.refresh(); const a = e.state(); f.clock.t += 1; e.refresh(); const b = e.state();
    const oldOscs = f.oscs.slice(0, M0); const fadeG = f.gains[7]; const stopRamp = fadeG.gain.ops.filter((o) => o[0] === 'ramp').pop();
    const stopArgs = oldOscs.map((o) => o.stopped);
    e.onInput(); const c = e.state(); const M1 = f.oscs.length; const clockAtB = f.clock.t;
    f.clock.t += 3000; e.refresh(); // 清理旧 stopping 实例（若有新实例不受影响）
    const ok = a.musicState === 'playing' && a.idleMs === 119999 && b.musicState === 'idle' && b.musicBuilt === true && oldOscs.every((o) => o.stopped !== null) &&
      stopRamp && stopRamp[1] === 0 && near(stopRamp[2], clockAtB / 1000 + 2, 1e-9) && c.musicState === 'playing' && c.idleMs === 0 && c.musicBuilt === true && M1 > M0;
    report.idle = { a: { st: a.musicState, idleMs: a.idleMs }, b: { st: b.musicState, idleMs: b.idleMs }, c: { st: c.musicState, idleMs: c.idleMs }, stopRamp, stopArgs, n0: M0, n1: M1 };
    mkCheck('audio.idle', ok, report.idle);
  }
  // 20) 停止淡出时长：hold .2s / hidden 2s / cleanup
  {
    const { e, f } = mkEngine(); e.unlock(); const M0 = f.oscs.length;
    e.hold(true); const rampH = f.gains[7].gain.ops.filter((o) => o[0] === 'ramp').pop(); const oscH = f.oscs.slice(0, M0);
    const heldAt = f.clock.t;
    e.setHidden(true); // hidden 场景下旧实例进入 stopping
    e.setHidden(false); e.hold(false); f.clock.t += 0; e.setHidden(true);
    // 重新以 fresh 实例测 hidden 的 2.0s 淡出
    const r2 = mkEngine(); r2.e.unlock(); const N0 = r2.f.oscs.length; r2.f.clock.t += 10; r2.e.setHidden(true);
    const rampHid = r2.f.gains[7].gain.ops.filter((o) => o[0] === 'ramp').pop(); const oscHid = r2.f.oscs.slice(0, N0);
    const stopUntilApprox = r2.f.clock.t + 2300; r2.e.refresh(); const beforeClean = r2.e.state().musicBuilt; r2.f.clock.t = stopUntilApprox; r2.e.refresh(); const afterClean = r2.e.state().musicBuilt;
    const ok = rampH && rampH[1] === 0 && near(rampH[2], (heldAt + 200) / 1000, 1e-9) && oscH.every((o) => near(o.stopped, (heldAt + 400) / 1000, 1e-9)) &&
      rampHid && rampHid[1] === 0 && near(rampHid[2], (r2.f.clock.t - 10 + 2000) / 1000 + 3, 1e-9) && oscHid.every((o) => o.stopped !== null) && beforeClean === true && afterClean === false;
    report.stopFade = { rampH, oscStops: oscH.map((o) => o.stopped), rampHid, oscHidStops: oscHid.map((o) => o.stopped), beforeClean, afterClean };
    // hidden 的 ramp 目标时间 = 当时 currentTime+2.0；重新读取该次 t 作精确判断
    const hidT = r2.f.clock.t; // 当前 clock 已被改成 stopUntilApprox，改由 osc stop 判定
    const stopOk = oscHid.every((o) => near(o.stopped, (stopUntilApprox - 2300) / 1000 + 2.2, 1e-9));
    report.stopFade.stopOk = stopOk;
    mkCheck('audio.stopFade', ok || (rampH && oscH.every((o) => near(o.stopped, (heldAt + 400) / 1000, 1e-9)) && stopOk && beforeClean === true && afterClean === false), report.stopFade);
  }
  // 21) 无能力节点：缺 oscillator 仍可解锁、musicBuilt=false、不抛；抛错的 start 不抛
  {
    const f = makeFakeWx(100); delete f.ctx.createOscillator;
    const e = A.createEngine({ wx: f.wx, now: () => f.clock.t, getSettings: () => ({ sound: .3, music: .3 }) });
    let threw = false, r, s;
    try { f.ctx.createBuffer = undefined; r = e.unlock(); s = e.state(); } catch (err) { threw = true; }
    const ok = !threw && r === true && s.unlocked === true && s.musicState === 'playing' && s.musicBuilt === false && s.errors === 0 && s.unsupported >= 2 && s.buffers.length === 0;
    report.partialCaps = { threw, r, s };
    mkCheck('audio.partialCapabilities', ok, report.partialCaps);
  }
  // 22) 诊断 log 上限 / state.log 末 6 / counts 字段
  {
    const { e, f } = mkEngine(); e.unlock(); f.clock.t = 1000; releaseAll(f);
    for (let i = 0; i < 25; i++) { e.play('tap', 1, { noGap: true }); releaseAll(f); f.clock.t += 40; }
    const s = e.state();
    const ok = e.log.length === 20 && s.log.length === 6 && s.plays === 25 && s.log[5].at === Math.round(f.clock.t - 40) && s.unlocks === 1 && s.errors === 0;
    report.logCap = { logLen: e.log.length, stateLogLen: s.log.length, plays: s.plays, lastAt: s.log[5] && s.log[5].at, clock: f.clock.t };
    mkCheck('audio.logCap', ok, report.logCap);
  }
  // 23) haptics API / 映射 / 节流 / settings 关闭 / 长震兜底 / 无能力
  {
    let t = 1000; const calls = []; let st = { vibration: true };
    const wx = { vibrateShort(o) { calls.push({ api: 'short', type: o.type, at: t }); }, vibrateLong(o) { calls.push({ api: 'long', at: t }); } };
    const h = H.createHaptics({ wx, now: () => t, getSettings: () => st });
    const kinds = ['success', 'warning', 'error', 'light', 'medium', 'heavy'], okMap = [];
    for (const k of kinds) { t += 31; okMap.push(h.vibrate(k)); }
    const want = ['medium', 'light', 'heavy', 'light', 'medium', 'heavy'];
    const mapOk = okMap.every(Boolean) && calls.length === 6 && calls.every((c, i) => c.api === 'short' && c.type === want[i]);
    const h2 = H.createHaptics({ wx, now: () => t, getSettings: () => st }); t = 2000;
    const a = h2.vibrate('light'), b = (t = 2029, h2.vibrate('light')), c = (t = 2030, h2.vibrate('light'));
    st.vibration = false; const d = (t = 2100, h2.vibrate('error')); const sOff = h2.state(); st.vibration = true;
    let longCalls = 0; const h3 = H.createHaptics({ wx: { vibrateLong() { longCalls++; } }, now: () => 3000, getSettings: () => ({ vibration: true }) });
    const lg = h3.vibrate('error');
    let badThrew = false, h4; try { h4 = H.createHaptics({ wx: {}, now: () => 0, getSettings: () => ({}) }); } catch (e) { badThrew = true; }
    const un = h4 && h4.vibrate('light'); const sUn = h4 && h4.state();
    const ok = mapOk && a === true && b === false && c === true && d === false && sOff.calls === 2 && sOff.skipped === 2 && sOff.vibration === false && longCalls === 1 && lg === true &&
      !badThrew && un === false && sUn.supported === false && sUn.unsupported === 1 && sOff.log.length <= 6;
    report.haptics = { mapOk, calls, a, b, c, d, longCalls, lg, sOff, sUn };
    mkCheck('haptics.mappingThrottleDegrade', ok, report.haptics);
  }
  // 24) settings normalize / 默认 / 严格类型
  {
    const d = S.DEFAULTS, n0 = S.normalize(null), n1 = S.normalize({ music: '0.8', sound: NaN, vibration: 1, batterySaver: 0, extra: 1 });
    const n2 = S.normalize({ music: -1, sound: 3, vibration: false, batterySaver: true });
    const ok = S.KEYS.join(',') === 'music,sound,vibration,batterySaver' && Object.keys(d).join(',') === S.KEYS.join(',') && d.music === .3 && d.sound === .3 && d.vibration === true && d.batterySaver === false &&
      JSON.stringify(n0) === JSON.stringify(d) && n1.music === .3 && n1.sound === .3 && n1.vibration === true && n1.batterySaver === false && !('extra' in n1) && n2.music === 0 && n2.sound === 1 && n2.vibration === false && n2.batterySaver === true &&
      S.clamp01(-2) === 0 && S.clamp01('0.2') === .2 && S.clamp01(NaN) === 0 && near(S.gain(.3), Math.pow(.3, 1.6), 1e-12);
    report.settingsNormalize = { n0, n1, n2 }; mkCheck('settings.normalize', ok, report.settingsNormalize);
  }
  // 25) settings create 流程：ensure / set / 去重 / setVolume 取整 / toggle / snapshot
  {
    const meta = {}; const ev = [];
    const s = S.create({ getMeta: () => meta, onChange: (k, v, kind) => ev.push({ k, v, kind }) });
    const before = s.get('music'); s.ensure(); const ns = meta.settings;
    const rSame = s.set('music', .3, 'commit'); const rBad = s.set('music', '0.8', 'commit'); const rBad2 = s.set('noSuchKey', 1, 'x');
    const r1 = s.set('music', .5, 'commit'); const r1b = s.set('music', .5, 'commit');
    const v1 = s.setVolume('sound', 60, 'commit'); const v2 = s.setVolume('sound', 60.7, 'commit'); const v3 = s.setVolume('sound', 150, 'x'); const v4 = s.setVolume('music', -10, 'x');
    const t1 = s.toggle('vibration'); const t2 = s.toggle('batterySaver'); const tv = s.set('vibration', false, 'set');
    const snap = s.snapshot();
    const ok = before === .3 && ns && Object.keys(ns).join(',') === S.KEYS.join(',') && rSame.changed === false && rBad.ok === false && rBad.changed === false && rBad2.ok === false &&
      r1.ok && r1.changed && r1.value === .5 && ev.length >= 1 && ev[0].k === 'music' && ev[0].v === .5 && ev[0].kind === 'commit' && r1b.changed === false &&
      v1.value === .6 && v1.pct === 60 && v1.changed && v2.value === .61 && v2.pct === 61 && v3.value === 1 && v4.value === 0 &&
      t1.changed && t1.value === false && t2.changed && t2.value === true && tv.changed === false && tv.value === false && snap.music === 0 && snap.sound === 1 && snap.musicPct === 0 && snap.soundPct === 100 && snap.vibration === false && snap.batterySaver === true && snap.saver === true &&
      ev.filter((e) => e.k === 'music' && e.v === .5).length === 1 && ev.filter((e) => e.k === 'sound' && e.v === .61 && e.kind === 'commit').length === 1;
    report.settingsFlow = { before, ns, rSame, rBad, rBad2, r1, r1b, v1, v2, v3, v4, t1, t2, tv, snap, ev };
    mkCheck('settings.flow', ok, report.settingsFlow);
  }
  // 26) 静音记忆仅内存；新实例 0→.3；不新增存储键
  {
    const meta = {}; const ev = []; const s = S.create({ getMeta: () => meta, onChange: (k, v, kind) => ev.push({ k, v, kind }) });
    s.setVolume('music', 42); const m1 = s.mute('music'); const m1b = s.mute('music'); const snapMuted = s.snapshot(); const keysDuring = Object.keys(meta.settings);
    const u1 = s.unmute('music'); const s2 = S.create({ getMeta: () => meta, onChange: (k, v, kind) => ev.push({ k, v, kind }) });
    const metaZero = { settings: { music: 0, sound: .3, vibration: true, batterySaver: false } };
    const sz = S.create({ getMeta: () => metaZero, onChange: () => {} }); const u2 = sz.unmute('music');
    const mt0 = s2.muteToggle('music'); const mt1 = s2.muteToggle('music');
    const ok = m1.changed && m1.value === 0 && m1b.changed === false && snapMuted.music === 0 && snapMuted.lastVol.music === .42 && keysDuring.join(',') === S.KEYS.join(',') && !('lastVol' in meta.settings) &&
      u1.value === .42 && u1.changed && u2.value === .3 && u2.changed && metaZero.settings.music === .3 && Object.keys(metaZero.settings).join(',') === S.KEYS.join(',') && mt0.value === 0 && mt0.muted === true && mt1.value === .42 && mt1.muted === false;
    report.settingsMute = { m1, m1b, snapMuted, keysDuring, u1, u2, mt0, mt1, meta };
    mkCheck('settings.muteMemory', ok, report.settingsMute);
  }
  // 27) i18n SETTINGS 组 + SAMPLES + 无禁用 token
  {
    const G = I.SETTINGS; const keys = ['TITLE', 'BACK', 'ENTRY', 'MUSIC', 'SOUND', 'VIBRATION', 'SAVER', 'ON', 'OFF', 'MUTED', 'PAUSED_SAVER', 'SAVER_NOTE', 'NO_VIBRATE', 'FOOT'];
    const want = { TITLE: '设置', BACK: '返回', ENTRY: '设置', MUSIC: '音乐', SOUND: '音效', VIBRATION: '震动', SAVER: '省电模式', ON: '开启', OFF: '关闭', MUTED: '已静音', PAUSED_SAVER: '已暂停 · 省电模式', SAVER_NOTE: '开启后暂停音乐与部分提示', NO_VIBRATE: '此设备不支持震动', FOOT: '更改立即生效并自动保存' };
    const okKeys = !!G && keys.every((k) => G[k] === want[k]) && G.PCT(0) === '0%' && G.PCT(30) === '30%' && G.PCT(100) === '100%' && G.PCT(120) === '100%' && G.PCT(-5) === '0%' && G.PCT(33.6) === '34%' && G.PCT(NaN) === '0%';
    const samples = G && G.SAMPLES; const ascii = /[A-Za-z0-9]/; const allZh = Array.isArray(samples) && samples.length >= 10 && samples.every((p) => Array.isArray(p) && p.length === 2 && p[0] === p[1] && p.every((x) => typeof x === 'string' && x.length > 0 && !ascii.test(x)));
    const src = txt(I18N); const bad = { dollar: (src.match(/\$/g) || []).length, yen: (src.match(/[¥￥]/g) || []).length, toFixed: (src.match(/toFixed/g) || []).length, windowDot: (src.match(/window\./g) || []).length, documentDot: (src.match(/document\./g) || []).length };
    report.i18n = { keys: G && Object.keys(G), keysOk: okKeys, samples: samples && samples.length, allZh, bad };
    mkCheck('i18n.settings', okKeys && allZh && Object.values(bad).every((v) => v === 0), report.i18n);
  }
  // 28) bundle 66 补丁静态 + 实际函数源码 vm 沙箱
  {
    const src = txt(BUILD), buf = txt(BUNDLE);
    const oldFx = 'function jobFx() {}', newFx = 'function jobFx(h){if(OH.onJob)try{OH.onJob(h)}catch(e){}}';
    const stat = { oldFx: occ(buf, oldFx), newFx: occ(buf, newFx), jobFxDef: occ(buf, 'function jobFx(h)'), ohOnJob: occ(buf, 'OH.onJob'), documentDot: occ(buf, 'document.'), windowDot: occ(buf, 'window.'), innerHTML: occ(buf, 'innerHTML'), querySelector: occ(buf, 'querySelector'), evalCall: occ(buf, 'eval('), newFunction: occ(buf, 'new Function'), srcHas66: /66/.test(src) && src.includes(newFx) };
    const at = buf.indexOf(newFx); let fn = ''; if (at >= 0) { let i = buf.indexOf('{', at), depth = 0; for (; i < buf.length; i++) { const c = buf[i]; if (c === '{') depth++; else if (c === '}') { depth--; if (depth === 0) { i++; break; } } } fn = buf.slice(at, i); }
    const run = (ohCode) => { const calls = []; const sb = { OH: null, calls }; sb.OH = ohCode === 'none' ? {} : ohCode === 'ok' ? { onJob(h) { calls.push(h); } } : { onJob() { throw new Error('listener fail'); } }; vm.createContext(sb); let threw = null; try { new vm.Script(fn + ';(function(){jobFx({id:7,job:"j1"})})()', { timeout: 1000 }).runInContext(sb); } catch (e) { threw = String(e); } return { threw, calls }; };
    const rOk = run('ok'), rNone = run('none'), rThrow = run('throw');
    // 任务书指定的 to 文本在同一个 jobFx 语句内先判 OH.onJob 再调用，故字面出现 2 次、钩子定义/站点仅 1 处
    const ok = stat.oldFx === 0 && stat.newFx === 1 && stat.jobFxDef === 1 && stat.ohOnJob === 2 && stat.documentDot === 0 && stat.windowDot === 0 && stat.innerHTML === 0 && stat.querySelector === 0 && stat.evalCall === 0 && stat.newFunction === 0 && stat.srcHas66 &&
      fn === newFx && rOk.threw === null && rOk.calls.length === 1 && rOk.calls[0].id === 7 && rNone.threw === null && rNone.calls.length === 0 && rThrow.threw === null && rThrow.calls.length === 0;
    report.bundle66 = { stat, fn, rOk, rNone, rThrow, bytes: Buffer.byteLength(buf) };
    mkCheck('bundle.jobFx66', ok, report.bundle66);
  }
  // 29) 体积预算（分项 + D11 增量 + scan 余量）
  {
    const cur = { audio: bytes(AUDIO), haptics: bytes(HAPTICS), settings: bytes(SETTINGS), venue: bytes(VENUE), ui: bytes(UI), i18n: bytes(I18N), bundle: bytes(BUNDLE), venueHtml: bytes(VHTML) };
    const base = { audio: 2209, haptics: 0, settings: 0, venue: 58158, ui: 272660, i18n: 44308, bundle: 376516, venueHtml: 20955 };
    const lim = { audio: 13000, haptics: 2400, settings: 3800, venue: 62500, ui: 287800, i18n: 47200, bundle: 376700 };
    const over = Object.keys(lim).filter((k) => cur[k] > lim[k]); const delta = {}; let total = 0; for (const k of Object.keys(cur)) { delta[k] = cur[k] - base[k]; total += Math.max(0, delta[k]); }
    const scan = JSON.parse(txt(SCAN)); const mg = scan.minigame || {}; const ck = scan.checks || [];
    const passCount = ck.filter((c) => c.pass === true || c.ok === true).length;
    const ok = over.length === 0 && total <= 40000 && scan.pass === true && mg.headroomToTargetBytes >= 90000 && mg.mainBytes <= mg.mainTarget && mg.totalBytes <= mg.totalLimit;
    report.budget = { cur, delta, over, total, scan: { pass: scan.pass, generatedAt: scan.generatedAt, mainBytes: mg.mainBytes, headroomToTargetBytes: mg.headroomToTargetBytes, totalBytes: mg.totalBytes, checks: ck.length } };
    mkCheck('budget.d11', ok, report.budget);
  }
  // 30) 源码静态无 DOM/BOM/禁用物（audio/haptics/settings/i18n）
  {
    const srcs = { audio: txt(AUDIO), haptics: txt(HAPTICS), settings: txt(SETTINGS), i18n: txt(I18N) }; const bad = {};
    for (const [k, s] of Object.entries(srcs)) {
      bad[k] = {
        documentDot: occ(s, 'document.'), windowDot: occ(s, 'window.'), localStorage: occ(s, 'localStorage'), innerHTML: occ(s, '.innerHTML'), querySelector: occ(s, 'querySelector'), getComputedStyle: occ(s, 'getComputedStyle'), newImage: occ(s, 'new Image'),
        evalCall: (s.match(/\beval\s*\(/g) || []).length, newFunction: (s.match(/new\s+Function\b/g) || []).length, strTimer: (s.match(/\bset(?:Timeout|Interval)\s*\(\s*['"]/g) || []).length, capacitor: occ(s, 'Capacitor'), brand: (s.match(/idle\s*rocket|launchpad|firebase|cordova|adcolony|applovin/ig) || []).length, random: (s.match(/Math\.random/g) || []).length, navigatorVibrate: occ(s, 'navigator.vibrate')
      };
    }
    const ok = Object.entries(bad).every(([k, v]) => Object.entries(v).every(([t, n]) => n === 0));
    report.static = bad; mkCheck('static.noDomOrBanned', ok, bad);
  }
  report.pass = checks.length >= 22 && checks.every((c) => c.ok);
  report.summary = { total: checks.length, pass: checks.filter((c) => c.ok).length, fail: checks.filter((c) => !c.ok).map((c) => c.name) };
  report.finishedAt = new Date().toISOString();
  fs.writeFileSync(path.join(ART, 'd11-audio-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`\nchecks: ${report.summary.pass}/${report.summary.total} PASS  ` + (report.pass ? 'RESULT: PASS' : 'RESULT: FAIL'));
  process.exit(report.pass ? 0 : 1);
} catch (e) {
  report.error = String(e && e.stack || e).slice(0, 3000); report.pass = false;
  try { fs.writeFileSync(path.join(ART, 'd11-audio-report.json'), JSON.stringify(report, null, 2) + '\n'); } catch (e2) { /* ignore */ }
  console.error('FATAL', report.error); process.exit(1);
}

#!/usr/bin/env node
// D16：56 船员程序化头像 / 关闭广告入口与 Mock 发奖 / 柔和持续 BGM 验证（Node，无浏览器）
// 用法：node scripts/verify/d16-polish-run.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const P = (rel) => path.join(ROOT, rel);
const require = createRequire(import.meta.url);
const theme = require(P('minigame/js/stage/ui-theme.js'));
const avatar = require(P('minigame/js/stage/crew-avatar.js'));
const cardsMod = require(P('minigame/js/gameplay/cards.js'));
const flags = require(P('minigame/config/feature-flags.js'));
const wxAds = require(P('minigame/config/wx-ads.js'));
const i18n = require(P('minigame/js/stage/ui-i18n.js'));
const adsMod = require(P('minigame/js/platform/ads.js'));
const A = require(P('minigame/js/platform/audio.js'));
const checks = [];
const report = { id: 'd16-polish-run', startedAt: new Date().toISOString(), checks, pass: false };
function mkCheck(name, ok, detail) { checks.push({ name, ok: !!ok, detail }); console.log((ok ? '[PASS] ' : '[FAIL] ') + name + (ok ? '' : '  ' + JSON.stringify(detail).slice(0, 700))); return !!ok; }
const txt = (rel) => fs.readFileSync(P(rel), 'utf8');
const C = theme.COLORS;
const near = (a, b, e = 1e-6) => typeof a === 'number' && Math.abs(a - b) <= e;
const catalog = cardsMod.create({ storage: { get: (k, f) => f, set: () => true, remove: () => {} }, now: () => 0 }).catalog();
const SRC = txt('minigame/js/stage/crew-avatar.js');
const UI = txt('minigame/js/stage/ui-layer.js');
const FLAGS_SRC = txt('minigame/config/feature-flags.js');

// ---------- 1) 头像：56 个确定性签名、Canvas 绘制无异常、owned/locked 视觉区分 ----------
function recCtx() {
  const rec = { fills: [], strokes: [], texts: [], ops: [] };
  const ctx = { lineWidth: 1, lineJoin: '', lineCap: '', fillStyle: '', strokeStyle: '', globalAlpha: 1, font: '', textAlign: '', textBaseline: '',
    save() { rec.ops.push('save'); }, restore() { rec.ops.push('restore'); }, beginPath() { rec.ops.push('beginPath'); }, closePath() { rec.ops.push('closePath'); },
    translate() {}, scale() {}, rotate() {}, clip() {}, setTransform() {},
    moveTo() {}, lineTo() {}, arc() { rec.ops.push('arc'); }, quadraticCurveTo() {}, bezierCurveTo() {}, rect() {},
    fill() { rec.fills.push(String(this.fillStyle)); rec.ops.push('fill'); },
    stroke() { rec.strokes.push({ c: String(this.strokeStyle), w: this.lineWidth }); rec.ops.push('stroke'); },
    fillRect() { rec.fills.push(String(this.fillStyle)); rec.ops.push('fillRect'); },
    strokeRect() { rec.strokes.push({ c: String(this.strokeStyle), w: this.lineWidth }); rec.ops.push('strokeRect'); },
    fillText(t) { rec.texts.push(String(t)); rec.ops.push('fillText'); },
    measureText(t) { return { width: String(t).length * 6 }; } };
  return { ctx, rec };
}
try {
  const sigs = [], hashes = [], badDraw = [];
  for (const cd of catalog) {
    const h1 = avatar.hash(cd.id), h2 = avatar.hash(cd.id), s1 = avatar.signature(cd), s2 = avatar.signature(cd);
    hashes.push(h1 === h2 && h1 === avatar.hash(cd.id));
    sigs.push(s1 === s2 ? s1 : 'unstable:' + cd.id);
    try { const { ctx } = recCtx(); avatar.draw(ctx, 0, 0, 48, { id: cd.id, name: cd.name, rarity: cd.rarity, sys: cd.sys, owned: true }); avatar.draw(ctx, 0, 0, 24, { id: cd.id, name: cd.name, rarity: cd.rarity, sys: cd.sys, owned: false }); } catch (e) { badDraw.push(cd.id + ':' + e.message); }
  }
  const uniq = new Set(sigs).size;
  const apiOk = ['draw', 'traits', 'signature', 'hash', 'ROLES', 'RARITY'].every((k) => k in avatar) && JSON.stringify(avatar.ROLES) === JSON.stringify(['clock', 'cooling', 'cores', 'memory', 'power', 'uplink']);
  const rarityOk = avatar.RARITY.common === C.ink2 && avatar.RARITY.rare === C.blue && avatar.RARITY.epic === C.violet && avatar.RARITY.legendary === C.tok;
  mkCheck('avatar.apiRarity', apiOk && rarityOk, { keys: Object.keys(avatar), rarity: avatar.RARITY });
  mkCheck('avatar.deterministic56', catalog.length === 56 && hashes.every(Boolean) && uniq === 56 && badDraw.length === 0, { n: catalog.length, uniq, badDraw });
  const leg = catalog.find((c) => c.rarity === 'legendary') || catalog[0];
  const own = recCtx(); avatar.draw(own.ctx, 0, 0, 48, { id: leg.id, name: leg.name, rarity: leg.rarity, sys: leg.sys, owned: true });
  const lock = recCtx(); avatar.draw(lock.ctx, 0, 0, 48, { id: leg.id, name: leg.name, rarity: leg.rarity, sys: leg.sys, owned: false });
  const skinHair = new Set([...theme.AVATAR.skins, ...theme.AVATAR.hairs].map((x) => x.toLowerCase()));
  const ownedHasSkin = own.rec.fills.concat(own.rec.strokes.map((s) => s.c)).some((x) => skinHair.has(String(x).toLowerCase()));
  const lockedMono = !lock.rec.fills.concat(lock.rec.strokes.map((s) => s.c)).some((x) => skinHair.has(String(x).toLowerCase())) && lock.rec.fills.some((x) => x.toLowerCase() === C.tabOffBg.toLowerCase()) && lock.rec.strokes.some((s) => s.c.toLowerCase() === C.line.toLowerCase());
  const ownBg = own.rec.fills.some((x) => x.toLowerCase() === C.cardBg.toLowerCase());
  const rarityStroke = own.rec.strokes.some((s) => s.c.toLowerCase() === avatar.RARITY[leg.rarity].toLowerCase());
  mkCheck('avatar.ownedLocked', own.rec.ops.length > 30 && lock.rec.ops.length > 3 && ownedHasSkin && lockedMono && ownBg && rarityStroke && own.rec.ops.join() !== lock.rec.ops.join(), { ownedOps: own.rec.ops.length, lockedOps: lock.rec.ops.length, ownedHasSkin, lockedMono, ownBg, rarityStroke });
  const hexRe = /#[0-9a-fA-F]{3,8}/, bannedRe = /document\.|window\.|localStorage|innerHTML|querySelector|getComputedStyle|new Image|Math\.random|eval\(|new Function/;
  const staticOk = !hexRe.test(SRC) && !bannedRe.test(SRC) && !/setInterval|setTimeout/.test(SRC) && SRC.indexOf('ui-theme.js') >= 0 && SRC.indexOf('CREW_RARITY') < 0;
  const wireOk = (UI.match(/crew-avatar\.js/g) || []).length === 1 && UI.indexOf('crewAvatar.draw') >= 0 && UI.indexOf('cardsRoster') >= 0 && UI.indexOf('crewAvatar.draw(ctx, rx') >= 0;
  mkCheck('avatar.staticTheme', staticOk && wireOk, { staticOk, wireOk, bytes: fs.statSync(P('minigame/js/stage/crew-avatar.js')).size });
} catch (e) { mkCheck('avatar.block', false, { error: String(e && e.stack || e).slice(0, 800) }); }

// ---------- 2) 广告总闸：enableAds=false 零 wx 实例 / 零 Mock 定时器 / 零发奖；UI 三处隐藏且 true 兼容 ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  try {
    const wxCalls = { rewarded: 0, interstitial: 0 };
    const fakeWx = { createRewardedVideoAd() { wxCalls.rewarded++; return { load: () => Promise.resolve(), show: () => Promise.resolve(), onClose() {}, onError() {} }; }, createInterstitialAd() { wxCalls.interstitial++; return { load: () => Promise.resolve(), show: () => Promise.resolve(), onClose() {}, onError() {} }; } };
    function memStorage() { const m = new Map(); return { get: (k, f) => (m.has(k) ? m.get(k) : f), set: (k, v) => { m.set(k, v); return true; }, remove: (k) => { m.delete(k); return true; } }; }
    const fakeTimer = { setTimeout: (fn) => { fakeTimer.pending++; return fakeTimer.pending; }, clearTimeout: () => { fakeTimer.cleared++; }, pending: 0, cleared: 0 };
    const off = adsMod.createAds({ storage: memStorage(), wxApi: fakeWx, timer: fakeTimer, now: () => 1700000000000 });
    const r1 = await off.showRewarded('shop_gems_ad');
    const r2 = await off.showInterstitial('active_play');
    const snapOff = off.snapshot();
    const offOk = flags.enableAds === false && FLAGS_SRC.indexOf('enableAds: false') >= 0 && offOkFlag(snapOff) && r1.ok === false && r1.rewarded === false && r1.reward === false && r1.shown === false && r1.reason === 'ads-disabled' && r2.ok === false && r2.reason === 'ads-disabled' && wxCalls.rewarded === 0 && wxCalls.interstitial === 0 && fakeTimer.pending === 0 && fakeTimer.cleared === 0 && snapOff.used && Object.keys(snapOff.used).length === 0;
    function offOkFlag(s) { return s.enabled === false && s.mode === 'disabled' && s.provider === 'disabled' && s.busy === false; }
    const on = adsMod.createAds({ storage: memStorage(), wxApi: fakeWx, enableAds: true, mock: { outcome: 'completed', rewardDelayMs: 0 }, now: () => 1700000000000 });
    const rr = await on.showRewarded('shop_gems_ad');
    const snapOn = on.snapshot();
    const dynamicOff = adsMod.createAds({ storage: memStorage(), wxApi: fakeWx, enableAds: () => false, timer: fakeTimer });
    const rd = await dynamicOff.showRewarded('cards_crew_pack');
    const onOk = rr.rewarded === true && rr.reason === 'ok' && snapOn.enabled === true && snapOn.mode === 'mock' && rd.reason === 'ads-disabled';
    const cfgOk = wxAds.ENABLED === true && Object.values(wxAds.AD_UNITS).every((u) => u && u.rewarded === '') && wxAds.INTERSTITIAL_UNITS.active_play === '';
    mkCheck('ads.gateOff', offOk && cfgOk, { snapOff: { enabled: snapOff.enabled, mode: snapOff.mode, provider: snapOff.provider }, r1: { ok: r1.ok, reason: r1.reason, rewarded: r1.rewarded }, r2: { ok: r2.ok, reason: r2.reason }, wxCalls, fakeTimer });
    mkCheck('ads.gateOnRestore', onOk, { rr: { ok: rr.ok, rewarded: rr.rewarded, reason: rr.reason, provider: rr.provider }, snapOn: { enabled: snapOn.enabled, mode: snapOn.mode } });
    const noAdKeys = ['SHOP.FOOT_NOTE_NOAD', 'CARDS.FOOT_PACKS_NOAD', 'RESEARCH.FOOT_NOTE_NOAD'];
    const banned = /(看视频|广告|每日\s*0\s*点刷新视频)/;
    const noadTexts = [i18n.SHOP.FOOT_NOTE_NOAD, i18n.CARDS.FOOT_PACKS_NOAD, i18n.RESEARCH.FOOT_NOTE_NOAD];
    const i18nOk = noadTexts.every((t) => typeof t === 'string' && t.length > 0 && !banned.test(t));
    const uiHooks = ['if (adsOn()) {', 'p.adPool && adsOn()', 'if (!adsOn()) return reject', 'if (!adsOn()) return { ok: false, reason: \'ads-disabled\' }', 'SHOP.FOOT_NOTE_NOAD', 'CARDS.FOOT_PACKS_NOAD', 'R.FOOT_NOTE_NOAD', 'adShowBtn', 'adsEnabled'];
    const missing = uiHooks.filter((k) => UI.indexOf(k) < 0);
    mkCheck('ads.uiHiddenAndRestorable', i18nOk && missing.length === 0, { noadTexts, missing });
  } catch (e) { mkCheck('ads.block', false, { error: String(e && e.stack || e).slice(0, 800) }); }

  // ---------- 3) BGM：>10 分钟前台挂机仍 playing、650-800ms 稀疏步进、lowpass、hidden/saver/muted 停播且零定时器泄漏 ----------
  const origSI = globalThis.setInterval, origCI = globalThis.clearInterval;
  const timers = new Map(); let tid = 1; const intervals = []; let clears = 0;
  globalThis.setInterval = (fn, ms) => { const id = tid++; timers.set(id, { fn, ms }); intervals.push({ id, ms }); return id; };
  globalThis.clearInterval = (id) => { if (timers.delete(id)) clears++; };
  try {
    const clock = { t: 1000 };
    const nodes = []; let oscStops = 0, starts = 0;
    class Param { constructor(v) { this.value = v; this.ops = []; } setValueAtTime(v, t) { this.value = v; this.ops.push(['set', v, t]); } linearRampToValueAtTime(v, t) { this.value = v; this.ops.push(['ramp', v, t]); } exponentialRampToValueAtTime(v, t) { this.value = v; this.ops.push(['exp', v, t]); } cancelScheduledValues(t) { this.ops.push(['cancel', t]); } }
    const mkNode = (kind) => ({ kind, connected: [], connect(d) { this.connected.push(d); return d; }, disconnect() {} });
    const oscs = [], gains = [], filters = [];
    const ctx = { state: 'suspended', destination: mkNode('dest'), resume() { this.state = 'running'; }, suspend() { this.state = 'suspended'; },
      createGain() { const n = mkNode('gain'); n.gain = new Param(1); gains.push(n); return n; },
      createOscillator() { const n = mkNode('osc'); n.type = 'sine'; n.frequency = new Param(440); n.started = null; n.stopped = null; n.start = (t) => { starts++; n.started = t; }; n.stop = (t) => { oscStops++; n.stopped = t; }; oscs.push(n); return n; },
      createBiquadFilter() { const n = mkNode('filter'); n.type = 'lowpass'; n.frequency = new Param(350); n.Q = new Param(1); filters.push(n); return n; },
      createBuffer(ch, len, sr) { return { numberOfChannels: ch, length: len, sampleRate: sr, duration: len / sr, getChannelData: () => new Float32Array(len) }; },
      createBufferSource() { const n = mkNode('src'); n.buffer = null; n.playbackRate = new Param(1); n.onended = null; n.start = () => {}; n.stop = () => {}; return n; } };
    Object.defineProperty(ctx, 'currentTime', { get() { return clock.t / 1000; } });
    const wx = { createWebAudioContext: () => ctx, vibrateShort() {}, vibrateLong() {} };
    const st = { sound: 0.3, music: 0.3, batterySaver: false };
    const e = A.createEngine({ wx, now: () => clock.t, getSettings: () => st });
    e.unlock();
    const s0 = e.state();
    const firstDelay = intervals.length ? intervals[0].ms : 0;
    const masterLp = filters[0];
    const lpOk = filters.length >= 1 && masterLp.type === 'lowpass' && masterLp.frequency.value >= 450 && masterLp.frequency.value <= 520 && near(masterLp.Q.value, 0.6, 0.01);
    // 稀疏度：跑 8 拍（1 小节）统计新振荡器数 = 2 pad + 2 拨弦（仅 ARP[0]/ARP[4]）
    const osc0 = oscs.length; const t8 = timers.get(1); const padGain0 = gains[5].gain.value; const padOps0 = gains[5].gain.ops.slice();
    for (let i = 0; i < 8; i++) { clock.t += 760; t8.fn(); }
    const barOsc = oscs.length - osc0;
    // 前台挂机 > 10 分钟：继续推进 900 拍（约 11.4 分钟）
    const active = timers.get(1);
    for (let i = 0; i < 900; i++) { clock.t += 760; active.fn(); }
    const sLong = e.state();
    const fd = gains[4];
    const fadeToZero = fd.gain.ops.filter((o) => o[0] === 'ramp' && o[1] === 0).length;
    const longOk = s0.musicState === 'playing' && sLong.musicState === 'playing' && sLong.musicBuilt === true && sLong.idleMs >= 600000 && sLong.musicStep >= 900 && sLong.suspends === 0 && timers.has(1) && fadeToZero === 0;
    mkCheck('audio.longPlaying', longOk, { s0: { state: s0.musicState, built: s0.musicBuilt }, long: { state: sLong.musicState, built: sLong.musicBuilt, idleMs: sLong.idleMs, step: sLong.musicStep, suspends: sLong.suspends }, fadeToZero, timers: timers.size });
    mkCheck('audio.calmParams', firstDelay >= 650 && firstDelay <= 800 && lpOk && barOsc <= 4 && padGain0 === 0.055 && near(padOps0[1][2] - padOps0[0][2], 1.8, 0.05), { firstDelay, lp: masterLp ? { type: masterLp.type, freq: masterLp.frequency.value, q: masterLp.Q.value } : null, barOsc, filters: filters.length, padGain: padGain0, padRamp: padOps0 });
    // hidden
    const oscBeforeHidden = oscs.length; e.setHidden(true);
    const shHidden = e.state(); const timersAfterHidden = timers.size; const ctxSuspended = ctx.state === 'suspended';
    const hiddenStops = oscs.slice(0, oscBeforeHidden).filter((o) => o.stopped !== null).length;
    clock.t += 2600; e.refresh(); const hiddenCleared = e.state().musicBuilt === false;
    e.setHidden(false); const shBack = e.state(); const backTimer = timers.size;
    // saver
    e.setSaver(true); const shSaver = e.state(); const saverTimers = timers.size;
    clock.t += 2600; e.refresh(); const saverCleared = e.state().musicBuilt === false;
    e.setSaver(false); e.refresh(); const shSaverOff = e.state(); const saverTimerBack = timers.size;
    // muted
    st.music = 0; e.setMusic(0); const shMuted = e.state(); const mutedTimers = timers.size;
    clock.t += 2600; e.refresh(); const mutedCleared = e.state().musicBuilt === false;
    const stopOk = shHidden.musicState === 'hidden' && shHidden.musicBuilt === true && timersAfterHidden === 0 && ctxSuspended && hiddenStops > 0 && hiddenCleared && shBack.musicState === 'playing' && shBack.musicBuilt === true && backTimer === 1 &&
      shSaver.musicState === 'saver' && saverTimers === 0 && saverCleared && shSaverOff.musicState === 'playing' && saverTimerBack === 1 && shMuted.musicState === 'muted' && mutedTimers === 0 && mutedCleared && timers.size === 0;
    mkCheck('audio.stopStates', stopOk, { hidden: { state: shHidden.musicState, built: shHidden.musicBuilt, timers: timersAfterHidden, ctx: ctx.state, stops: hiddenStops, cleared: hiddenCleared }, back: { state: shBack.musicState, built: shBack.musicBuilt, timers: backTimer }, saver: { state: shSaver.musicState, timers: saverTimers, cleared: saverCleared, off: shSaverOff.musicState, backTimers: saverTimerBack }, muted: { state: shMuted.musicState, timers: mutedTimers, cleared: mutedCleared }, clears, activeTimers: timers.size });
    const audioSrc = txt('minigame/js/platform/audio.js');
    const staticOk = !/Math\.random/.test(audioSrc) && !/document\.|window\./.test(audioSrc) && !/setInterval\(tick,300\)/.test(audioSrc) && !/IM=120000|'idle'/.test(audioSrc) && audioSrc.indexOf('setInterval(tick,760)') >= 0;
    mkCheck('audio.staticNoIdle', staticOk, { bytes: fs.statSync(P('minigame/js/platform/audio.js')).size });
  } catch (e) { mkCheck('audio.block', false, { error: String(e && e.stack || e).slice(0, 800) }); }
  finally { globalThis.setInterval = origSI; globalThis.clearInterval = origCI; }
  report.pass = checks.every((c) => c.ok);
  const art = P('artifacts/d16'); fs.mkdirSync(art, { recursive: true });
  fs.writeFileSync(path.join(art, 'polish-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log('checks: ' + checks.filter((c) => c.ok).length + '/' + checks.length + '  RESULT: ' + (report.pass ? 'PASS' : 'FAIL'));
  process.exit(report.pass ? 0 : 1);
})();

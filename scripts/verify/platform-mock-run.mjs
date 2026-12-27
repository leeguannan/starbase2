#!/usr/bin/env node
// M1-5 平台层沙箱回归：广告（Mock/真位双通道）与云存档（本地优先 + CAS + SHA-256 + 冲突解决 + 备份环）。
// 纯 Node：createRequire 加载 minigame/js/platform/ads.js、cloud-save.js 与 config/*，注入假 wx / 假存储 / 假时钟。
// 产出：artifacts/m1/platform-mock-report.json；全部通过退出码 0，否则 1。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'artifacts', 'm1');
const require = createRequire(import.meta.url);

const placements = require(path.join(ROOT, 'minigame', 'config', 'ads-placements.js'));
const wxAdsConfig = require(path.join(ROOT, 'minigame', 'config', 'wx-ads.js'));
const adsMod = require(path.join(ROOT, 'minigame', 'js', 'platform', 'ads.js'));
const cloudMod = require(path.join(ROOT, 'minigame', 'js', 'platform', 'cloud-save.js'));

const checks = [];
function check(name, cond, detail) {
  checks.push({ name, ok: !!cond, detail: detail === undefined ? null : detail });
  if (!cond) console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail).slice(0, 300)}`);
}
function section(title) { console.log(`-- ${title}`); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clone = (v) => JSON.parse(JSON.stringify(v));

function makeStore() {
  const map = new Map();
  return {
    map,
    get(k, f) { return map.has(k) ? map.get(k) : f; },
    set(k, v) { map.set(k, v); return true; },
    remove(k) { map.delete(k); }
  };
}
function makeClock(start) {
  let t = start;
  return { now() { return t; }, advance(ms) { t += ms; }, set(v) { t = v; } };
}

const BASE_MS = 1766000000000; // 2025-12-18 前后（本地日）
const rwKeys = Object.keys(placements.REWARDED);
const perDayKeys = rwKeys.filter((k) => placements.REWARDED[k].perDay > 0);

// ---------- 假微信广告对象 ----------
function makeFakeRewardedAd(script) {
  let showIdx = 0;
  const ad = {
    script,
    loadCalls: 0,
    showCalls: 0,
    closeCb: null,
    errorCb: null,
    onClose(cb) { ad.closeCb = cb; },
    onError(cb) { ad.errorCb = cb; },
    load() {
      ad.loadCalls++;
      if (script.load === 'reject') return Promise.reject(new Error('load rejected'));
      return Promise.resolve();
    },
    show() {
      ad.showCalls++;
      const mode = script.shows[Math.min(showIdx, script.shows.length - 1)];
      showIdx++;
      if (mode === 'reject') return Promise.reject(new Error('show rejected'));
      if (script.manualClose) return Promise.resolve();
      setTimeout(() => {
        if (script.emitError) {
          if (ad.errorCb) ad.errorCb({ errCode: 1004, errMsg: 'ad error' });
        } else if (ad.closeCb) {
          ad.closeCb(script.close || { isEnded: true });
        }
      }, 1);
      return Promise.resolve();
    },
    fireClose(res) { if (ad.closeCb) ad.closeCb(res || { isEnded: true }); },
    fireError(err) { if (ad.errorCb) ad.errorCb(err || { errCode: 1004 }); }
  };
  return ad;
}
function makeFakeWx(rewardedByUnit, interstitialByUnit) {
  const created = { rewarded: [], interstitial: [] };
  return {
    created,
    createRewardedVideoAd(cfg) {
      created.rewarded.push(cfg.adUnitId);
      return rewardedByUnit[cfg.adUnitId];
    },
    createInterstitialAd(cfg) {
      created.interstitial.push(cfg.adUnitId);
      return interstitialByUnit[cfg.adUnitId];
    }
  };
}

// ================= 广告：配置完整性 =================
section('ads.config');
// 原版 45 激励位 / 26 perDay 全部保留 + 本作新增玩法 1 位（orbit_cal_double，perDay 1）→ 46 / 27
check('ads.config.counts', placements.REWARDED_COUNT === 46 && placements.PER_DAY_COUNT === 27 && placements.INTERSTITIAL_COUNT === 2 &&
  placements.ORIGINAL_REWARDED_COUNT === 45 && placements.ORIGINAL_PER_DAY_COUNT === 26 &&
  rwKeys.length === 46 && perDayKeys.length === 27 &&
  JSON.stringify(placements.EXTRA_KEYS) === '["orbit_cal_double"]' && placements.REWARDED.orbit_cal_double && placements.REWARDED.orbit_cal_double.perDay === 1 &&
  perDayKeys.includes('orbit_cal_double'),
  { rw: rwKeys.length, perDay: perDayKeys.length, i: placements.INTERSTITIAL_COUNT, extra: placements.EXTRA_KEYS, orbit: placements.REWARDED.orbit_cal_double });
check('ads.config.bucketCoverage',
  rwKeys.every((k) => Object.prototype.hasOwnProperty.call(wxAdsConfig.PLACEMENT_BUCKET, k) && Object.prototype.hasOwnProperty.call(wxAdsConfig.AD_UNITS, wxAdsConfig.PLACEMENT_BUCKET[k])) &&
  Object.keys(wxAdsConfig.PLACEMENT_BUCKET).every((k) => Object.prototype.hasOwnProperty.call(placements.REWARDED, k)),
  { mapped: Object.keys(wxAdsConfig.PLACEMENT_BUCKET).length, buckets: Object.keys(wxAdsConfig.AD_UNITS) });
check('ads.config.unitIdsEmptyByDefault',
  Object.keys(wxAdsConfig.AD_UNITS).every((b) => wxAdsConfig.AD_UNITS[b].rewarded === '') &&
  wxAdsConfig.INTERSTITIAL_UNITS.active_play === '' && !Object.prototype.hasOwnProperty.call(wxAdsConfig.INTERSTITIAL_UNITS, 'app_open'),
  { units: wxAdsConfig.AD_UNITS, interstitial: wxAdsConfig.INTERSTITIAL_UNITS });
check('ads.config.interstitialCooldown30000', wxAdsConfig.RULES.interstitialCooldownMs === 30000 && wxAdsConfig.RULES.rewardedCooldownMs === 0, wxAdsConfig.RULES);

// ================= 广告：Mock 通道 =================
section('ads.mock');
{
  const store = makeStore();
  const clock = makeClock(BASE_MS);
  const ads = adsMod.createAds({ config: wxAdsConfig, placements, storage: store, now: clock.now, mock: { rewardDelayMs: 1, interstitialDelayMs: 1 } });
  const snap0 = ads.snapshot();
  check('ads.mock.mode', snap0.mode === 'mock' && snap0.busy === false && snap0.enabled === true, { mode: snap0.mode });
  const info = ads.placementInfo('income_boost');
  check('ads.mock.placementInfo', info && info.bucket === 'boost' && info.adUnitId === '' && info.perDay === 0 && info.capLeft === Infinity,
    info && { bucket: info.bucket, perDay: info.perDay });
  check('ads.mock.capLeftInitial', ads.capLeft('shop_gems_ad') === 3 && ads.capLeft('income_boost') === Infinity && ads.capLeft('nope') === 0);

  // 看完发奖
  const r1 = await ads.showRewarded('income_boost');
  const snap1 = ads.snapshot();
  check('ads.mock.completed',
    r1.rewarded === true && r1.reward === true && r1.status === 'completed' && r1.reason === 'ok' && r1.shown === true &&
    r1.fulfillment === 'ad' && r1.provider === 'mock' && /^rw-/.test(r1.attemptId) && r1.delivery.totalDurationMs >= 0,
    r1);
  check('ads.mock.completedPersistsDaily', snap1.day === adsMod.dayKey(BASE_MS) && snap1.completed === 1 && snap1.used.income_boost === 1 &&
    ads.snapshot().lastResult.placement === 'income_boost', { day: snap1.day, completed: snap1.completed, used: snap1.used });

  // 每日上限（shop_gems_ad perDay=3）
  let ok3 = true;
  for (let i = 0; i < 3; i++) {
    clock.advance(10);
    const r = await ads.showRewarded('shop_gems_ad');
    if (!r.rewarded || r.status !== 'completed') ok3 = false;
  }
  const r4 = await ads.showRewarded('shop_gems_ad');
  check('ads.mock.dailyCap3', ok3 && ads.capLeft('shop_gems_ad') === 0 && ads.snapshot().used.shop_gems_ad === 3,
    { ok3, capLeft: ads.capLeft('shop_gems_ad'), used: ads.snapshot().used.shop_gems_ad });
  check('ads.mock.cappedBlocked', r4.rewarded === false && r4.status === 'unavailable' && r4.reason === 'capped' &&
    r4.errorCode === 'daily_cap' && r4.capLeft === 0 && r4.shown === false, r4);

  // 中途关闭：不发奖、不占上限
  ads.setMock({ outcome: 'dismissed' });
  clock.advance(10);
  const beforeD = ads.snapshot().completed;
  const rd = await ads.showRewarded('job_double');
  const afterD = ads.snapshot();
  check('ads.mock.dismissed', rd.rewarded === false && rd.status === 'dismissed' && rd.reason === 'closed' && rd.shown === true &&
    afterD.used.job_double === undefined && afterD.completed === beforeD, rd);

  // 加载失败 / 展示失败：不占上限
  ads.setMock({ outcome: 'load-failed' });
  const rl = await ads.showRewarded('daily_double');
  check('ads.mock.loadFailed', rl.rewarded === false && rl.status === 'unavailable' && rl.reason === 'load-failed' && rl.errorCode === 'no_fill' && rl.shown === false && ads.capLeft('daily_double') === Infinity, rl);
  ads.setMock({ outcome: 'show-failed' });
  const rs = await ads.showRewarded('daily_double');
  check('ads.mock.showFailed', rs.rewarded === false && rs.status === 'display_failed' && rs.reason === 'show-failed' && rs.errorCode === 'mock_display_failed' && rs.shown === false && ads.capLeft('daily_double') === Infinity, rs);
  ads.setMock({ outcome: 'completed' });

  // 连点：并发 busy，第一个仍完成
  ads.setMock({ rewardDelayMs: 25 });
  clock.advance(10);
  const p1 = ads.showRewarded('daily_double');
  const p2 = ads.showRewarded('daily_double');
  const rBusy = await p2;
  check('ads.mock.busy', rBusy.rewarded === false && rBusy.status === 'busy' && rBusy.reason === 'busy' && rBusy.errorCode === 'ad_already_in_flight' && ads.snapshot().busy === true, rBusy);
  const rFirst = await p1;
  check('ads.mock.busyFirstCompletes', rFirst.rewarded === true && rFirst.status === 'completed' && ads.snapshot().busy === false, rFirst);

  // 切后台中断：不发奖、释放锁
  ads.setMock({ rewardDelayMs: 60 });
  clock.advance(10);
  const p3 = ads.showRewarded('wheel_gold');
  await sleep(5);
  const hid = ads.handleHide();
  const rInter = await p3;
  check('ads.mock.handleHideInterrupted', hid.interrupted === true && rInter.rewarded === false && rInter.status === 'dismissed' &&
    rInter.reason === 'interrupted' && rInter.interrupted === true && rInter.errorCode === 'interrupted' &&
    ads.snapshot().busy === false && ads.snapshot().used.wheel_gold === undefined, { hid, rInter });
  ads.setMock({ rewardDelayMs: 1 });
  clock.advance(10);
  const rAfterHide = await ads.showRewarded('wheel_gold');
  check('ads.mock.usableAfterHide', rAfterHide.rewarded === true && ads.snapshot().used.wheel_gold === 1, rAfterHide);

  // 持久化 + 重启恢复 + 跨日重置
  const usedBefore = ads.snapshot().used.wheel_gold;
  const adsRestart = adsMod.createAds({ config: wxAdsConfig, placements, storage: store, now: clock.now, mock: { rewardDelayMs: 1 } });
  check('ads.mock.restartRestoresCaps', adsRestart.snapshot().used.wheel_gold === usedBefore && adsRestart.capLeft('shop_gems_ad') === 0,
    { used: adsRestart.snapshot().used });
  clock.advance(25 * 3600 * 1000);
  const adsNextDay = adsMod.createAds({ config: wxAdsConfig, placements, storage: store, now: clock.now, mock: { rewardDelayMs: 1 } });
  const snapNext = adsNextDay.snapshot();
  check('ads.mock.nextDayResets', snapNext.day !== snap1.day && snapNext.completed === 0 && Object.keys(snapNext.used).length === 0 && adsNextDay.capLeft('shop_gems_ad') === 3,
    { day: snapNext.day, completed: snapNext.completed, used: snapNext.used });

  // 未知位 / 关闭开关
  const rUnknown = await adsNextDay.showRewarded('not_a_real_placement');
  check('ads.mock.unknownPlacement', rUnknown.rewarded === false && rUnknown.status === 'unavailable' && rUnknown.reason === 'unknown-placement' && rUnknown.errorCode === 'unknown_placement', rUnknown);
  const disabledCfg = clone(wxAdsConfig);
  disabledCfg.ENABLED = false;
  const adsOff = adsMod.createAds({ config: disabledCfg, placements, storage: makeStore(), now: clock.now, mock: { rewardDelayMs: 1 } });
  const rOff = await adsOff.showRewarded('income_boost');
  check('ads.mock.disabled', rOff.rewarded === false && rOff.status === 'unavailable' && rOff.reason === 'disabled' && rOff.errorCode === 'ads_disabled' && adsOff.snapshot().mode === 'disabled', rOff);

  // 46 个激励位（原版 45 + 新增 orbit_cal_double）全部可在 Mock 通道完成一次（无广告位时全流程可玩）
  const adsAll = adsMod.createAds({ config: wxAdsConfig, placements, storage: makeStore(), now: makeClock(BASE_MS).now, mock: { rewardDelayMs: 0 } });
  let allOk = true;
  const failedPlacements = [];
  for (const k of rwKeys) {
    const r = await adsAll.showRewarded(k);
    if (!r || r.rewarded !== true || r.status !== 'completed' || r.capLeft === undefined) { allOk = false; failedPlacements.push(k); }
  }
  check('ads.mock.allPlacements', allOk && adsAll.snapshot().completed === 46 && Object.keys(adsAll.snapshot().used).length === 46,
    { allOk, failedPlacements, completed: adsAll.snapshot().completed });
}

// ================= 广告：插屏 Mock =================
section('ads.interstitial.mock');
{
  const clock = makeClock(BASE_MS);
  const ads = adsMod.createAds({ config: wxAdsConfig, placements, storage: makeStore(), now: clock.now, mock: { interstitialDelayMs: 1 } });
  const i1 = await ads.showInterstitial({ placement: 'active_play' });
  check('ads.interstitial.mock.completed', i1.rewarded === false && i1.status === 'completed' && i1.reason === 'ok' && i1.shown === true && i1.completed === true && i1.provider === 'mock', i1);
  clock.advance(1000);
  const i2 = await ads.showInterstitial({ placement: 'active_play' });
  check('ads.interstitial.mock.cooldown', i2.status === 'unavailable' && i2.reason === 'cooldown' && i2.errorCode === 'too_soon', i2);
  const i3 = await ads.showInterstitial({ placement: 'active_play', force: true });
  check('ads.interstitial.mock.forceBypass', i3.status === 'completed' && i3.shown === true, i3);
  clock.advance(30001);
  const i4 = await ads.showInterstitial({ placement: 'active_play' });
  check('ads.interstitial.mock.afterCooldown', i4.status === 'completed', i4);
  const i5 = await ads.showInterstitial({ placement: 'app_open' });
  check('ads.interstitial.mock.appOpenNotEnabled', i5.status === 'unavailable' && i5.reason === 'disabled' && i5.errorCode === 'not_enabled', i5);
  const i6 = await ads.showInterstitial({ placement: 'nope' });
  check('ads.interstitial.mock.unknown', i6.status === 'unavailable' && i6.reason === 'unknown-placement' && i6.errorCode === 'unknown_placement', i6);
}

// ================= 广告：微信真位通道（假 wx） =================
section('ads.wx');
{
  const cfg = clone(wxAdsConfig);
  cfg.AD_UNITS.boost.rewarded = 'adunit-boost';
  cfg.AD_UNITS.high.rewarded = 'adunit-high';
  cfg.AD_UNITS.general.rewarded = 'adunit-general';
  cfg.AD_UNITS.offer.rewarded = 'adunit-offer';
  const adBoost = makeFakeRewardedAd({ shows: ['ok'], load: 'ok', close: { isEnded: true } });
  const adHigh = makeFakeRewardedAd({ shows: ['ok'], load: 'ok', close: { isEnded: false } });
  const adGeneral = makeFakeRewardedAd({ shows: ['reject', 'ok'], load: 'ok', close: { isEnded: true } });
  const adOffer = makeFakeRewardedAd({ shows: ['reject', 'reject'], load: 'ok', close: { isEnded: true } });
  const fakeWx = makeFakeWx({ 'adunit-boost': adBoost, 'adunit-high': adHigh, 'adunit-general': adGeneral, 'adunit-offer': adOffer }, {});
  const clock = makeClock(BASE_MS);
  const ads = adsMod.createAds({ config: cfg, placements, wx: fakeWx, storage: makeStore(), now: clock.now });
  check('ads.wx.mode', ads.snapshot().mode === 'wx' && ads.snapshot().busy === false, { mode: ads.snapshot().mode });

  // 看完（onClose isEnded=true）→ 发奖；同桶复用广告实例
  const r1 = await ads.showRewarded('income_boost');
  clock.advance(10);
  const r2 = await ads.showRewarded('boost_jobs');
  check('ads.wx.completedIsEnded', r1.rewarded === true && r1.status === 'completed' && r1.provider === 'wx' && r1.shown === true && r1.capLeft === Infinity, { r1: Object.assign({}, r1, { capLeft: r1.capLeft === Infinity ? 'Infinity' : r1.capLeft }) });
  check('ads.wx.bucketReuse', fakeWx.created.rewarded.filter((u) => u === 'adunit-boost').length === 1 && adBoost.showCalls === 2 &&
    r2.rewarded === true && ads.snapshot().completed === 2, { created: fakeWx.created.rewarded, showCalls: adBoost.showCalls });

  // 中途关闭（isEnded=false）→ 不发奖、不占上限
  clock.advance(10);
  const r3 = await ads.showRewarded('shop_gems_ad');
  check('ads.wx.closedNoReward', r3.rewarded === false && r3.status === 'dismissed' && r3.reason === 'closed' && r3.shown === true && ads.capLeft('shop_gems_ad') === 3, r3);

  // 首次 show 失败 → load + show 重试成功
  clock.advance(10);
  const r4 = await ads.showRewarded('offline_double');
  check('ads.wx.showRetryAfterLoad', r4.rewarded === true && r4.status === 'completed' && adGeneral.showCalls === 2 && adGeneral.loadCalls === 1,
    { r4, showCalls: adGeneral.showCalls, loadCalls: adGeneral.loadCalls });

  // 重试仍展示失败 → display_failed / show_failed，不占上限
  clock.advance(10);
  const r5 = await ads.showRewarded('season_xp');
  check('ads.wx.showFailed', r5.rewarded === false && r5.status === 'display_failed' && r5.reason === 'show-failed' && r5.errorCode === 'show_failed' && ads.capLeft('season_xp') === 3,
    { r5, capLeft: ads.capLeft('season_xp') });
  check('ads.wx.busyReleasedAfterFail', ads.snapshot().busy === false);
}
{
  // 加载失败（show 失败 + load 失败）
  const cfg = clone(wxAdsConfig);
  cfg.AD_UNITS.boost.rewarded = 'adunit-boost-load';
  const adLoadFail = makeFakeRewardedAd({ shows: ['reject'], load: 'reject' });
  const fakeWx = makeFakeWx({ 'adunit-boost-load': adLoadFail }, {});
  const ads = adsMod.createAds({ config: cfg, placements, wx: fakeWx, storage: makeStore(), now: makeClock(BASE_MS).now });
  const r = await ads.showRewarded('research_ad');
  check('ads.wx.loadFailed', r.rewarded === false && r.status === 'unavailable' && r.reason === 'load-failed' && r.errorCode === 'no_fill' &&
    adLoadFail.showCalls === 1 && adLoadFail.loadCalls === 1 && ads.snapshot().busy === false, { r, loadCalls: adLoadFail.loadCalls });
}
{
  // 展示中 onError
  const cfg = clone(wxAdsConfig);
  cfg.AD_UNITS.boost.rewarded = 'adunit-boost-err';
  const adErr = makeFakeRewardedAd({ shows: ['ok'], load: 'ok', emitError: true });
  const fakeWx = makeFakeWx({ 'adunit-boost-err': adErr }, {});
  const ads = adsMod.createAds({ config: cfg, placements, wx: fakeWx, storage: makeStore(), now: makeClock(BASE_MS).now });
  const r = await ads.showRewarded('boost_cool');
  await sleep(15);
  check('ads.wx.onErrorDuringShow', r.rewarded === false && r.status === 'display_failed' && r.reason === 'show-failed' && r.errorCode === 'show_failed' && ads.snapshot().busy === false, r);
}
{
  // 真位展示中切后台：handleHide 按中断结算并释放锁；之后 onClose 晚到不重复发奖
  const cfg = clone(wxAdsConfig);
  cfg.AD_UNITS.boost.rewarded = 'adunit-boost-manual';
  const adManual = makeFakeRewardedAd({ shows: ['ok'], load: 'ok', manualClose: true });
  const fakeWx = makeFakeWx({ 'adunit-boost-manual': adManual }, {});
  const ads = adsMod.createAds({ config: cfg, placements, wx: fakeWx, storage: makeStore(), now: makeClock(BASE_MS).now });
  const p = ads.showRewarded('boost_tap');
  await sleep(5);
  const busyBefore = ads.snapshot().busy;
  const hid = ads.handleHide();
  const r = await p;
  adManual.fireClose({ isEnded: true });
  await sleep(5);
  check('ads.wx.handleHideInterrupts', busyBefore === true && hid.interrupted === true && r.rewarded === false &&
    r.status === 'dismissed' && r.reason === 'interrupted' && r.interrupted === true && r.provider === 'wx' &&
    ads.snapshot().busy === false && ads.capLeft('boost_tap') === Infinity && ads.snapshot().completed === 0,
    { busyBefore, hid, r, after: { busy: ads.snapshot().busy, completed: ads.snapshot().completed } });
}
{
  // 插屏真位展示中切后台：中断并释放锁；之后 show 完成不再二次结算
  const cfg = clone(wxAdsConfig);
  cfg.INTERSTITIAL_UNITS.active_play = 'adunit-int-manual';
  let releaseShow = null;
  const fakeInt = {
    onError() {},
    load() { return Promise.resolve(); },
    show() { return new Promise(function (res) { releaseShow = res; }); }
  };
  const fakeWx = makeFakeWx({}, { 'adunit-int-manual': fakeInt });
  const ads = adsMod.createAds({ config: cfg, placements, wx: fakeWx, storage: makeStore(), now: makeClock(BASE_MS).now });
  const p = ads.showInterstitial({ placement: 'active_play' });
  await sleep(5);
  const hid = ads.handleHide();
  const r = await p;
  if (releaseShow) releaseShow();
  await sleep(5);
  check('ads.wx.interstitialHandleHide', hid.interrupted === true && r.status === 'dismissed' && r.reason === 'interrupted' &&
    r.rewarded === false && ads.snapshot().busy === false && ads.snapshot().lastResult.attemptId === r.attemptId,
    { hid, r, busy: ads.snapshot().busy });
}
{
  // 插屏真位：load -> show 成功
  const cfg = clone(wxAdsConfig);
  cfg.INTERSTITIAL_UNITS.active_play = 'adunit-int';
  const calls = { load: 0, show: 0 };
  const fakeInt = {
    onError() {},
    load() { calls.load++; return Promise.resolve(); },
    show() { calls.show++; return Promise.resolve(); }
  };
  const fakeWx = makeFakeWx({}, { 'adunit-int': fakeInt });
  const ads = adsMod.createAds({ config: cfg, placements, wx: fakeWx, storage: makeStore(), now: makeClock(BASE_MS).now });
  const r = await ads.showInterstitial({ placement: 'active_play' });
  check('ads.wx.interstitialCompleted', r.status === 'completed' && r.provider === 'wx' && r.shown === true && r.completed === true && calls.load === 1 && calls.show === 1,
    { r, calls });
  // 无真位时即使宿主提供 wx 仍走 Mock
  const adsNoUnit = adsMod.createAds({ config: wxAdsConfig, placements, wx: fakeWx, storage: makeStore(), now: makeClock(BASE_MS).now, mock: { rewardDelayMs: 0 } });
  const rNoUnit = await adsNoUnit.showRewarded('income_boost');
  check('ads.wx.noUnitFallsBackToMock', rNoUnit.provider === 'mock' && rNoUnit.rewarded === true && adsNoUnit.snapshot().mode === 'mock', rNoUnit);
}

// ================= 云存档：纯 JS SHA-256 / 字节 / 规范 JSON =================
section('cloud.crypto');
{
  const samples = ['', 'abc', '星港轨道计划', 'a'.repeat(1000), JSON.stringify({ sv: 5, meta: { gems: 120, userId: 'uid-测试' } })];
  const shaOk = samples.every((s) => cloudMod.sha256(s) === crypto.createHash('sha256').update(s, 'utf8').digest('hex'));
  check('cloud.sha256MatchesNode', shaOk, samples.map((s) => ({ len: s.length, ours: cloudMod.sha256(s).slice(0, 12) })));
  check('cloud.byteLengthUtf8', cloudMod.byteLength('abc') === 3 && cloudMod.byteLength('星港') === 6 && cloudMod.byteLength('a星b') === 5 && cloudMod.byteLength('') === 0);
  const canon = cloudMod.canonical({ b: 1, a: { d: 2, c: 3, undef: undefined }, arr: [{ z: 1, y: 2 }] });
  check('cloud.canonicalStable', JSON.stringify(canon) === '{"a":{"c":3,"d":2},"arr":[{"y":2,"z":1}],"b":1}', JSON.stringify(canon));
  const enc1 = cloudMod.createCloudSave({ uid: 'u' }).encode({ b: 1, a: 2 });
  const enc2 = cloudMod.createCloudSave({ uid: 'u' }).encode('{"a":2,"b":1}');
  check('cloud.encodeHashStable', enc1.hash === enc2.hash && enc1.json === enc2.json, { h1: enc1.hash.slice(0, 12), h2: enc2.hash.slice(0, 12) });
}

// ================= 云存档：超限 / 首次上传 / 同步 =================
const UID = 'openid-test-A';
const svGuard = () => ({ sv: 5, gen: 0 });
const saveText = (n) => JSON.stringify(Object.assign(svGuard(), { savedAt: n, meta: { gems: n * 7, userId: 'u-' + n }, cash: n * 1000 }));
let provider = cloudMod.createMockProvider();
let storeA = makeStore();
let clock = makeClock(BASE_MS);
let cloudA = cloudMod.createCloudSave({ storage: storeA, provider, uid: UID, now: clock.now, installId: 'dev-A' });
const storeB = makeStore();
const clockB = makeClock(BASE_MS + 1000);
let cloudB = cloudMod.createCloudSave({ storage: storeB, provider, uid: UID, now: clockB.now, installId: 'dev-B' });

section('cloud.flow');
{
  const huge = JSON.stringify(Object.assign(svGuard(), { blob: 'x'.repeat(450001) }));
  const encHuge = cloudA.encode(huge);
  const rHuge = await cloudA.upload(huge);
  const rHugePull = await cloudA.pull(huge);
  check('cloud.tooLarge', encHuge.error === 'too_large' && rHuge.ok === false && rHuge.status === 'too_large' && rHuge.bytes > cloudMod.MAX_PAYLOAD_BYTES &&
    rHugePull.ok === false && rHugePull.status === 'too_large' && rHugePull.localIntact === true && Object.keys(provider.raw().heads).length === 0,
    { encHuge: encHuge.error, rHuge, rHugePull });

  // 450,000 字节边界：正好等于上限允许
  const overhead = Buffer.byteLength(JSON.stringify(Object.assign(svGuard(), { pad: '' })), 'utf8');
  const exact = JSON.stringify(Object.assign(svGuard(), { pad: 'y'.repeat(450000 - overhead) }));
  const encExact = cloudA.encode(exact);
  check('cloud.sizeBoundary450000', encExact.error === undefined && encExact.bytes === 450000 && cloudA.encode(exact + ' ').error === 'too_large', { bytes: encExact.bytes });

  const local1 = saveText(1);
  const p0 = await cloudA.pull(local1);
  check('cloud.pullEmpty', p0.ok === true && p0.status === 'cloud_empty' && p0.head === null, p0);

  const u1 = await cloudA.upload(local1);
  const st1 = cloudA.state();
  check('cloud.firstUpload',
    u1.ok === true && u1.status === 'uploaded' && u1.revision === 1 && u1.hash === cloudMod.sha256(local1) && u1.bytes === cloudMod.byteLength(local1) &&
    st1.revision === 1 && st1.dirty === false && st1.backups === 1 && st1.lastError === null &&
    provider.raw().heads[UID].revision === 1 && provider.raw().payloads[UID].payloadJson === local1,
    { u1, st1 });

  const p1 = await cloudA.pull(local1);
  check('cloud.pullInSync', p1.ok === true && p1.status === 'in_sync' && p1.head.revision === 1, p1);
}

// ================= 云存档：第二设备 / 远端更新 / 接受远端 =================
section('cloud.devices');
{
  const local1 = saveText(1);
  const pB0 = await cloudB.pull(local1);
  check('cloud.deviceBInSync', pB0.status === 'in_sync' && cloudB.state().revision === 1, pB0);

  // 设备 A 推进到 rev2
  clock.advance(60000);
  const local2 = saveText(2);
  const uA2 = await cloudA.upload(local2);
  check('cloud.deviceAUploadV2', uA2.ok === true && uA2.status === 'uploaded' && uA2.revision === 2 && cloudA.state().backups === 2, uA2);

  // 设备 B 未改本地：远端更新
  const pB1 = await cloudB.pull(local1);
  check('cloud.remoteNewer', pB1.ok === true && pB1.status === 'remote_newer' && pB1.remoteJson === local2 && pB1.remote.revision === 2 && pB1.remote.hash === cloudMod.sha256(local2),
    { status: pB1.status, rev: pB1.remote && pB1.remote.revision });
  const acc = await cloudB.acceptRemote(pB1.remoteJson, pB1.head);
  const pB2 = await cloudB.pull(local2);
  check('cloud.acceptRemote', acc.ok === true && acc.status === 'adopted' && cloudB.state().revision === 2 && pB2.status === 'in_sync', { acc, pB2: pB2.status });
}

// ================= 云存档：冲突与选择 =================
section('cloud.conflict');
{
  // 设备 B 本地修改；设备 A 推 rev3 => 冲突
  const localB = saveText(20);
  const local3 = saveText(3);
  clock.advance(60000);
  const uA3 = await cloudA.upload(local3);
  const pBc = await cloudB.pull(localB);
  check('cloud.conflictDetected',
    pBc.ok === true && pBc.status === 'conflict' && pBc.local.hash === cloudMod.sha256(localB) && pBc.remote.revision === 3 &&
    pBc.remote.hash === cloudMod.sha256(local3) && pBc.summary && pBc.summary.local.hash === pBc.local.hash && cloudB.state().conflict === true,
    { status: pBc.status, local: pBc.local, remote: pBc.remote });

  // 选择本地：上传为新 revision（CAS 基于当前 head）
  const resLocal = await cloudB.resolve('local');
  check('cloud.resolveLocalUploads',
    resLocal.ok === true && resLocal.status === 'uploaded' && resLocal.revision === 4 && resLocal.hash === cloudMod.sha256(localB) &&
    provider.raw().payloads[UID].payloadJson === localB && cloudB.state().conflict === false && uA3.revision === 3,
    { resLocal, conflict: cloudB.state().conflict });
  const resNone = await cloudB.resolve('local');
  check('cloud.resolveNoConflict', resNone.ok === false && resNone.status === 'no_conflict', resNone);

  // 设备 A（meta rev3, 本地又改为 localA2）对远端 rev4(localB)：本地有改且远端有改 => 冲突
  const localA2 = saveText(30);
  const pAc = await cloudA.pull(localA2);
  check('cloud.deviceAConflict', pAc.status === 'conflict' && pAc.local.hash === cloudMod.sha256(localA2) && pAc.remote.revision === 4, { status: pAc.status, remote: pAc.remote });
  const resCloud = await cloudA.resolve('cloud');
  const pA2 = await cloudA.pull(resCloud.json);
  const backupsA = cloudA.listBackups();
  check('cloud.resolveCloudAdopts',
    resCloud.ok === true && resCloud.status === 'resolved_cloud' && resCloud.json === localB && cloudA.state().revision === 4 &&
    cloudA.state().conflict === false && pA2.status === 'in_sync' && backupsA.some((b) => b.reason === 'pre_cloud'),
    { resCloud: resCloud.status, backupsA });
  const badChoice = await cloudA.resolve('local');
  check('cloud.resolveBadChoice', badChoice.ok === false && badChoice.status === 'no_conflict', badChoice);
}

// ================= 云存档：坏档拒绝覆盖本地 =================
section('cloud.corrupt');
{
  const localOther = saveText(99);
  const metaBefore = clone(cloudA.state());

  provider.corruptNext('payload-sha');
  const pHash = await cloudA.pull(localOther);
  check('cloud.badPayloadHash', pHash.ok === false && pHash.status === 'invalid-payload' && pHash.reason === 'hash' && pHash.localIntact === true &&
    cloudA.state().revision === metaBefore.revision && cloudA.state().hash === metaBefore.hash && provider.raw().payloads[UID].payloadJson === saveText(20),
    { pHash, state: cloudA.state() });

  const rawR = provider.raw();
  const goodJson = rawR.payloads[UID].payloadJson;
  const goodHash = rawR.heads[UID].payloadHash;
  rawR.payloads[UID].payloadJson = '{"broken":';
  rawR.heads[UID].payloadHash = cloudMod.sha256('{"broken":');
  const pJson = await cloudA.pull(localOther);
  rawR.payloads[UID].payloadJson = goodJson;
  rawR.heads[UID].payloadHash = goodHash;
  check('cloud.badPayloadJson', pJson.ok === false && pJson.status === 'invalid-payload' && pJson.reason === 'json' && pJson.localIntact === true, pJson);

  provider.corruptNext('payload-size');
  const pSize = await cloudA.pull(localOther);
  check('cloud.badPayloadSize', pSize.ok === false && pSize.status === 'invalid-payload' && pSize.reason === 'size' && pSize.localIntact === true, pSize);

  provider.corruptNext('head-schema');
  const pHead1 = await cloudA.pull(localOther);
  check('cloud.badHeadSchema', pHead1.ok === false && pHead1.status === 'invalid-head' && pHead1.reason === 'schema' && pHead1.localIntact === true, pHead1);

  provider.corruptNext('head-uid');
  const pHead2 = await cloudA.pull(localOther);
  check('cloud.badHeadUid', pHead2.ok === false && pHead2.status === 'invalid-head' && pHead2.reason === 'uid', pHead2);

  provider.corruptNext('head-hash');
  const pHead3 = await cloudA.pull(localOther);
  check('cloud.badHeadHashFormat', pHead3.ok === false && pHead3.status === 'invalid-head' && pHead3.reason === 'payloadHash', pHead3);

  provider.corruptNext('head-hash-mismatch');
  const pHead4 = await cloudA.pull(localOther);
  check('cloud.headHashMismatch', pHead4.ok === false && pHead4.status === 'invalid-payload' && pHead4.reason === 'hash' && pHead4.localIntact === true, pHead4);

  // 版本不符（payload.sv 与 head.saveVersion 不一致）
  const raw = provider.raw();
  const savedPayload = raw.payloads[UID].payloadJson;
  const wrongVer = JSON.stringify({ sv: 4, note: 'old-version' });
  raw.payloads[UID].payloadJson = wrongVer;
  raw.heads[UID].payloadHash = cloudMod.sha256(wrongVer);
  const pVer = await cloudA.pull(localOther);
  check('cloud.badPayloadVersion', pVer.ok === false && pVer.status === 'invalid-payload' && pVer.reason === 'version', pVer);
  raw.payloads[UID].payloadJson = savedPayload;
  raw.heads[UID].payloadHash = cloudMod.sha256(savedPayload);
  const pRestored = await cloudA.pull(saveText(20));
  check('cloud.localStillIntactAfterCorrupt', pRestored.status === 'in_sync' && cloudA.state().hash === cloudMod.sha256(saveText(20)), pRestored);
}

// ================= 云存档：离线 / 弱网 / 重试 =================
section('cloud.offline');
{
  const localNew = saveText(21);
  provider.setOffline(true);
  const pOff = await cloudA.pull(localNew);
  check('cloud.pullOfflineSilent', pOff.ok === false && pOff.status === 'offline' && pOff.localIntact === true, pOff);
  const uOff = await cloudA.upload(localNew);
  const stOff = cloudA.state();
  check('cloud.uploadOfflineDirty', uOff.ok === false && uOff.status === 'offline' && uOff.localIntact === true && stOff.dirty === true &&
    provider.raw().payloads[UID].payloadJson === saveText(20), { uOff, dirty: stOff.dirty });

  provider.setOffline(false);
  provider.failNext(1, 'head');
  const pErr = await cloudA.pull(localNew);
  check('cloud.pullNetworkError', pErr.ok === false && pErr.status === 'error' && pErr.localIntact === true, pErr);

  const uRetry = await cloudA.upload(localNew);
  check('cloud.uploadAfterReconnect', uRetry.ok === true && uRetry.status === 'uploaded' && uRetry.revision === 5 && cloudA.state().dirty === false,
    { uRetry, dirty: cloudA.state().dirty });
}

// ================= 云存档：离线首传标脏后的冲突与本地保护 =================
section('cloud.dirtyfresh');
{
  const pD = cloudMod.createMockProvider();
  const clockD = makeClock(BASE_MS);
  const other = cloudMod.createCloudSave({ storage: makeStore(), provider: pD, uid: 'uid-df', now: clockD.now, installId: 'dev-OTHER' });
  const upOther = await other.upload(saveText(71));
  const cD = cloudMod.createCloudSave({ storage: makeStore(), provider: pD, uid: 'uid-df', now: clockD.now, installId: 'dev-DF' });
  const localD = saveText(72);
  pD.setOffline(true);
  const upOff = await cD.upload(localD);
  const stDirty = cD.state();
  pD.setOffline(false);
  const pDiv = await cD.pull(localD);
  const cE = cloudMod.createCloudSave({ storage: makeStore(), provider: pD, uid: 'uid-df', now: clockD.now, installId: 'dev-E' });
  const pFresh = await cE.pull(localD);
  const pSame = await cD.pull(saveText(71));
  check('cloud.dirtyFreshConflict',
    upOther.revision === 1 && upOff.status === 'offline' && stDirty.dirty === true && stDirty.revision === 0 &&
    pDiv.status === 'conflict' && pDiv.local.hash === cloudMod.sha256(localD) && pDiv.remote.revision === 1 &&
    pFresh.status === 'conflict' && pFresh.local.hash === cloudMod.sha256(localD) && pSame.status === 'in_sync' &&
    pD.raw().payloads['uid-df'].payloadJson === saveText(71),
    { upOff: upOff.status, stDirty: { dirty: stDirty.dirty, revision: stDirty.revision }, pDiv: pDiv.status, pFresh: pFresh.status, pSame: pSame.status });
}

// ================= 云存档：CAS 竞争 / 重启 / 备份环 / 换 openid =================
section('cloud.cas');
{
  const p2 = cloudMod.createMockProvider();
  const s2 = makeStore();
  const c2 = cloudMod.createCloudSave({ storage: s2, provider: p2, uid: 'uid-cas', now: clock.now, installId: 'dev-CAS' });
  const v1 = saveText(31);
  const v2 = saveText(32);
  const up1 = await c2.upload(v1);
  let raced = false;
  p2.setOnPut(function (record, remote) {
    if (!raced) {
      raced = true;
      remote.heads[record.uid] = Object.assign({}, remote.heads[record.uid], { revision: record.revision });
    }
  });
  const up2 = await c2.upload(v2);
  check('cloud.casRaceRejected', up1.revision === 1 && raced === true && up2.ok === false && up2.status === 'conflict' && up2.reason === 'revision_conflict' &&
    p2.raw().payloads['uid-cas'].revision === 1 && p2.raw().payloads['uid-cas'].payloadJson === v1 && c2.state().revision === 1,
    { up2, remoteRev: p2.raw().payloads['uid-cas'].revision, stateRev: c2.state().revision });
  p2.setOnPut(null);
}

section('cloud.restart');
{
  const storeR = makeStore();
  const clockR = makeClock(BASE_MS);
  const pR = cloudMod.createMockProvider();
  const cR = cloudMod.createCloudSave({ storage: storeR, provider: pR, uid: 'uid-r', now: clockR.now, installId: 'dev-R1' });
  const texts = [saveText(41), saveText(42), saveText(43), saveText(44)];
  for (let i = 0; i < texts.length; i++) {
    clockR.advance(1000);
    await cR.upload(texts[i]);
  }
  const backups = cR.listBackups();
  const restored = cR.restoreBackup(backups[0].slot);
  const missing = cR.restoreBackup(99);
  check('cloud.backupRingMax3', backups.length === 3 && restored.ok === true && restored.json === texts[3] && missing.ok === false && missing.status === 'not_found' &&
    !backups.some((b) => b.hash === cloudMod.sha256(texts[0])),
    { count: backups.length, infos: backups.map((b) => ({ slot: b.slot, rev: b.revision, reason: b.reason })) });

  const cR2 = cloudMod.createCloudSave({ storage: storeR, provider: pR, uid: 'uid-r', now: clockR.now });
  const st = cR2.state();
  const pSync = await cR2.pull(texts[3]);
  check('cloud.restartRestoresState', st.revision === 4 && st.hash === cloudMod.sha256(texts[3]) && st.dirty === false && st.backups === 3 &&
    cR2.state().installId === 'dev-R1' && pSync.status === 'in_sync' && st.stats.uploads === 0,
    { st, pSync: pSync.status, installId: cR2.state().installId });
}

section('cloud.uid');
{
  const providerU = cloudMod.createMockProvider();
  const storeU = makeStore();
  const cU = cloudMod.createCloudSave({ storage: storeU, provider: providerU, uid: 'uid-old', now: clock.now, installId: 'dev-U' });
  const oldLocal = saveText(51);
  const newLocal = saveText(52);
  await cU.upload(oldLocal);
  cU.setUid('uid-new');
  const stNew0 = cU.state();
  const pNew0 = await cU.pull(newLocal);
  const upNew = await cU.upload(newLocal);
  const dumps = providerU.dump();
  check('cloud.uidIsolation', stNew0.uid === 'uid-new' && stNew0.revision === 0 && stNew0.hash === '' && pNew0.status === 'cloud_empty' &&
    upNew.ok === true && upNew.revision === 1 && dumps.heads['uid-old'].revision === 1 && dumps.heads['uid-new'].revision === 1 &&
    providerU.raw().payloads['uid-old'].payloadJson === oldLocal && providerU.raw().payloads['uid-new'].payloadJson === newLocal,
    { stNew0: { uid: stNew0.uid, revision: stNew0.revision }, pNew0: pNew0.status, upNew: upNew.revision, uids: dumps.uids });
  cU.setUid('uid-old');
  const pOldBack = await cU.pull(oldLocal);
  check('cloud.uidSwitchBackResync', cU.state().uid === 'uid-old' && pOldBack.status === 'in_sync' && cU.state().revision === 1, { status: pOldBack.status, st: cU.state() });
}

// ================= 云存档：wxcloud 适配器预留 =================
section('cloud.wxcloud');
{
  const pNo = cloudMod.createWxCloudProvider({});
  const cNo = cloudMod.createCloudSave({ storage: makeStore(), provider: pNo, uid: 'uid-wx', now: clock.now });
  const rNo = await cNo.pull(saveText(61));
  check('cloud.wxcloudNotConfigured', pNo.kind === 'wxcloud' && pNo.configured === false && cNo.state().mode === 'wxcloud' && rNo.ok === false && rNo.status === 'error' && rNo.reason === 'unavailable',
    { mode: cNo.state().mode, rNo });

  const remoteWx = { head: null, payload: null, puts: 0 };
  const call = async (op, args) => {
    if (op === 'save.getHead') return { ok: true, head: remoteWx.head };
    if (op === 'save.put') {
      remoteWx.puts++;
      remoteWx.head = {
        schemaVersion: args.schemaVersion, uid: args.uid, revision: args.revision, saveVersion: args.saveVersion,
        minWriterVersion: args.minWriterVersion, payloadHash: args.payloadHash, resetGeneration: args.resetGeneration,
        createdAt: args.createdAt, platform: args.platform, writerInstallId: args.writerInstallId
      };
      remoteWx.payload = { revision: args.revision, payloadJson: args.payloadJson };
      return { ok: true, head: remoteWx.head };
    }
    if (op === 'save.getPayload') return { ok: true, head: remoteWx.head, payloadJson: remoteWx.payload.payloadJson };
    return { ok: false, reason: 'unknown_op' };
  };
  const pWx = cloudMod.createWxCloudProvider({ call });
  const storeWx = makeStore();
  const cWx = cloudMod.createCloudSave({ storage: storeWx, provider: pWx, uid: 'uid-wx', now: clock.now, installId: 'dev-wx' });
  const lWx = saveText(62);
  const uWx = await cWx.upload(lWx);
  const pWxSync = await cWx.pull(lWx);
  check('cloud.wxcloudUploadAndSync', pWx.kind === 'wxcloud' && pWx.configured === true && cWx.state().mode === 'wxcloud' &&
    uWx.ok === true && uWx.status === 'uploaded' && uWx.revision === 1 && remoteWx.puts === 1 && pWxSync.status === 'in_sync',
    { uWx: uWx.status, rev: uWx.revision, pWxSync: pWxSync.status });

  // 弱网异常映射 offline
  const callFail = async () => { const e = new Error('network'); e.code = 'offline'; throw e; };
  const pFail = cloudMod.createWxCloudProvider({ call: callFail });
  const cFail = cloudMod.createCloudSave({ storage: makeStore(), provider: pFail, uid: 'uid-wx', now: clock.now });
  const rFail = await cFail.pull(lWx);
  check('cloud.wxcloudNetworkErrorMapsOffline', rFail.ok === false && rFail.status === 'offline' && rFail.localIntact === true, rFail);
}

// ================= 汇总 =================
const passed = checks.filter((c) => c.ok).length;
const failed = checks.filter((c) => !c.ok);
const report = {
  generatedAt: new Date().toISOString(),
  total: checks.length,
  passed,
  failed: failed.length,
  pass: failed.length === 0,
  ads: {
    rewardedPlacements: placements.REWARDED_COUNT,
    perDay: placements.PER_DAY_COUNT,
    interstitial: placements.INTERSTITIAL_COUNT,
    buckets: Object.keys(wxAdsConfig.AD_UNITS)
  },
  cloud: {
    maxPayloadBytes: cloudMod.MAX_PAYLOAD_BYTES,
    backupSlots: cloudMod.BACKUP_SLOTS,
    writeIntervalMs: cloudMod.WRITE_INTERVAL_MS
  },
  checks
};
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'platform-mock-report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`platform mock: ${passed}/${checks.length} PASS`);
for (const f of failed) console.log(`FAILED  ${f.name}  ${JSON.stringify(f.detail).slice(0, 400)}`);
console.log(`RESULT: ${report.pass ? 'PASS' : 'FAIL'}`);
process.exit(report.pass ? 0 : 1);

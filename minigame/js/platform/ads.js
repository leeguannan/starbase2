'use strict';
// 广告平台层（M1-5）：微信官方激励视频/插屏胶囊 + Mock 双通道。
//  - 原版 45 个激励位 / 26 个 perDay 上限 / 2 个插屏位键名与每日计数结构沿用 config/ad-placements.js；
//    D2 起新增玩法激励位 orbit_cal_double（perDay 1）同表登记，沿用同一上限/发奖/Mock 通道；
//  - 4 个微信公众号激励位桶由 config/wx-ads.js 映射，adUnitId 为空 => Mock；非空且宿主支持 => 真位；
//  - 原版行为继承：同一时刻仅 1 个广告（并发返回 busy）、每日按本地日重置并持久化（{ day, completed, used }）、
//    看完（onClose isEnded）才发奖 / 中途关闭不发奖 / 加载失败或展示失败静默返回且不消耗上限；
//  - 激励默认无冷却（原版仅并发锁），插屏冷却 30000ms（原版 services/ads.js）；
//  - 切后台：handleHide() 将进行中的 Mock 与微信真位广告统一按「中断」结算（不发奖、不占上限、释放并发锁；
//    真位若在中断后仍触发 onClose/onError，因 pending 已结算会被忽略，不会重复发奖）。
//
// 返回结构（兼容原版 services/ads.js 的 showRewardedAd 结果字段，并补充 reason / capLeft）：
//   { rewarded, reward, placement, status, reason, shown, fulfillment: 'ad', attemptId, provider,
//     errorCode?, capLeft?, interrupted?, delivery: { provider, totalDurationMs, errorCode? } }
//   status: completed | dismissed | unavailable | display_failed | busy
//   reason: ok | closed | interrupted | load-failed | show-failed | busy | cooldown | capped |
//           disabled | unknown-placement | unavailable
// 本文件不使用 DOM/BOM/eval/金额格式化；时间与存储均可注入以便确定性测试。

const placements = require('../../config/ads-placements.js');
const defaultConfig = require('../../config/wx-ads.js');
const featureFlags = require('../../config/feature-flags.js');

const STORAGE_KEY = 'ads.daily';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function pad2(n) {
  return (n < 10 ? '0' : '') + n;
}

function dayKey(ms) {
  const d = new Date(ms);
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

function createMemoryStorage() {
  const map = {};
  return {
    get: function (key, fallback) {
      return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : fallback;
    },
    set: function (key, value) {
      map[key] = value;
      return true;
    },
    remove: function (key) {
      delete map[key];
    }
  };
}

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

function resolveWx(opts) {
  if (opts && opts.wx) return opts.wx;
  try {
    if (typeof wx !== 'undefined' && wx) return wx;
  } catch (e) { /* ignore */ }
  return null;
}

function createAds(opts) {
  opts = opts || {};
  const cfg = opts.config || defaultConfig;
  const pl = opts.placements || placements;
  const storage = opts.storage || createMemoryStorage();
  const nowFn = typeof opts.now === 'function' ? opts.now : function () { return Date.now(); };
  const wxApi = resolveWx(opts);
  const timer = opts.timer || {
    setTimeout: function (fn, ms) { return setTimeout(fn, ms); },
    clearTimeout: function (id) { clearTimeout(id); }
  };
  const mock = Object.assign({}, cfg.MOCK || {}, opts.mock || {});
  const rules = Object.assign({ rewardedCooldownMs: 0, interstitialCooldownMs: 30000 }, cfg.RULES || {}, opts.rules || {});
  const rewardedEnabled = cfg.ENABLED !== false;
  const rewardedBook = pl.REWARDED || {};
  const interstitialBook = pl.INTERSTITIAL || {};
  const buckets = cfg.AD_UNITS || {};
  const interstitialUnits = cfg.INTERSTITIAL_UNITS || {};

  // D16 广告总闸：显式 opts.enableAds（布尔或函数）优先；仅传自定义 config 的旧测试按 config 行为放行；
  // 两者都未给时读 config/feature-flags.js 的 enableAds（生产 venue 会传函数，支持 diag.testFlags 动态覆盖）。
  function adsGateOn() {
    var v = opts.enableAds;
    if (typeof v === 'function') { try { v = v(); } catch (e) { v = false; } }
    if (v === undefined) v = opts.config ? true : featureFlags.enableAds;
    return v !== false;
  }
  function adsDisabled(placement) {
    return Promise.resolve(remember({
      ok: false, rewarded: false, reward: false, placement: String(placement === undefined || placement === null ? '' : placement),
      status: 'unavailable', reason: 'ads-disabled', errorCode: 'ads_disabled', shown: false,
      fulfillment: 'ad', attemptId: '', provider: 'disabled',
      delivery: { provider: 'disabled', totalDurationMs: 0, errorCode: 'ads_disabled' }
    }));
  }

  let busy = false;
  let pending = null; // 当前进行中的展示（Mock 定时器或 wx 回调）
  let seq = 0;
  let lastRewardedEndAt = -Infinity;
  let lastInterstitialShownAt = -Infinity;
  let lastResult = null;
  const adCache = {}; // adUnitId -> { ad, error }
  const logs = [];

  function log(entry) {
    logs.push(entry);
    if (logs.length > 40) logs.shift();
  }

  // ---------- 每日计数（{ day, completed, used }，本地日重置） ----------
  function readDaily() {
    const today = dayKey(nowFn());
    let r = storage.get(STORAGE_KEY, null);
    const ok = r && typeof r === 'object' && typeof r.day === 'string' && DAY_RE.test(r.day) &&
      r.used && typeof r.used === 'object' && !Array.isArray(r.used);
    if (!ok || r.day < today) {
      r = { day: today, completed: 0, used: {} };
    }
    return r;
  }

  function writeDaily(r) {
    storage.set(STORAGE_KEY, r);
  }

  function capLeft(placement) {
    const def = rewardedBook[placement];
    if (!def) return 0;
    if (!(def.perDay > 0)) return Infinity;
    const used = readDaily().used[placement] || 0;
    return Math.max(0, def.perDay - used);
  }

  function consumeCap(placement) {
    const r = readDaily();
    r.used[placement] = (r.used[placement] || 0) + 1;
    r.completed = (r.completed || 0) + 1;
    writeDaily(r);
    return capLeft(placement);
  }

  function bucketOf(placement) {
    const b = cfg.PLACEMENT_BUCKET && cfg.PLACEMENT_BUCKET[placement];
    return b && Object.prototype.hasOwnProperty.call(buckets, b) ? b : 'general';
  }

  function adUnitFor(placement) {
    const b = bucketOf(placement);
    const unit = buckets[b] && buckets[b].rewarded;
    return typeof unit === 'string' ? unit : '';
  }

  function hasRealRewardedUnit() {
    for (const k in buckets) {
      if (Object.prototype.hasOwnProperty.call(buckets, k) && buckets[k] && typeof buckets[k].rewarded === 'string' && buckets[k].rewarded) return true;
    }
    return false;
  }

  function hasRealInterstitialUnit() {
    for (const k in interstitialUnits) {
      if (Object.prototype.hasOwnProperty.call(interstitialUnits, k) && typeof interstitialUnits[k] === 'string' && interstitialUnits[k]) return true;
    }
    return false;
  }

  function canUseWxRewarded() {
    return !!(wxApi && typeof wxApi.createRewardedVideoAd === 'function');
  }

  function canUseWxInterstitial() {
    return !!(wxApi && typeof wxApi.createInterstitialAd === 'function');
  }

  // ---------- 结果构造 ----------
  function makeResult(placement, attemptId, startedAt, provider, fields) {
    fields = fields || {};
    const res = {
      rewarded: !!fields.rewarded,
      reward: !!fields.rewarded,
      placement: placement,
      status: fields.status || 'unavailable',
      reason: fields.reason || 'unavailable',
      shown: !!fields.shown,
      fulfillment: 'ad',
      attemptId: attemptId,
      provider: provider,
      delivery: {
        provider: provider,
        totalDurationMs: Math.max(0, Math.round(nowFn() - startedAt))
      }
    };
    if (fields.errorCode) {
      res.errorCode = fields.errorCode;
      res.delivery.errorCode = fields.errorCode;
    }
    if (fields.capLeft !== undefined) res.capLeft = fields.capLeft;
    if (fields.interrupted) res.interrupted = true;
    return res;
  }

  function remember(res) {
    lastResult = res;
    log({ at: nowFn(), placement: res.placement, status: res.status, reason: res.reason, rewarded: res.rewarded, errorCode: res.errorCode || null });
    return res;
  }

  // ---------- Mock 通道：激励 ----------
  function showMockRewarded(placement, attemptId, startedAt, maxDelay) {
    return new Promise(function (resolve) {
      const delay = Math.max(0, Math.min(+mock.rewardDelayMs || 0, maxDelay === undefined ? Infinity : maxDelay));
      const token = {
        mock: true,
        placement: placement,
        attemptId: attemptId,
        startedAt: startedAt,
        done: false,
        timerId: 0,
        resolve: resolve
      };
      pending = token;

      function settle(interrupted) {
        if (token.done) return;
        token.done = true;
        if (token.timerId) {
          try { timer.clearTimeout(token.timerId); } catch (e) { /* ignore */ }
          token.timerId = 0;
        }
        if (pending === token) pending = null;
        busy = false;
        const outcome = String(mock.outcome || 'completed');
        let res;
        if (interrupted || outcome === 'interrupted') {
          res = makeResult(placement, attemptId, startedAt, 'mock', {
            status: 'dismissed', reason: 'interrupted', shown: true, errorCode: 'interrupted', interrupted: true
          });
          lastRewardedEndAt = nowFn();
        } else if (outcome === 'load-failed') {
          res = makeResult(placement, attemptId, startedAt, 'mock', {
            status: 'unavailable', reason: 'load-failed', errorCode: 'no_fill'
          });
        } else if (outcome === 'show-failed') {
          res = makeResult(placement, attemptId, startedAt, 'mock', {
            status: 'display_failed', reason: 'show-failed', errorCode: 'mock_display_failed'
          });
        } else if (outcome === 'dismissed') {
          res = makeResult(placement, attemptId, startedAt, 'mock', {
            status: 'dismissed', reason: 'closed', shown: true
          });
          lastRewardedEndAt = nowFn();
        } else {
          const left = consumeCap(placement);
          res = makeResult(placement, attemptId, startedAt, 'mock', {
            rewarded: true, status: 'completed', reason: 'ok', shown: true, capLeft: left
          });
          lastRewardedEndAt = nowFn();
        }
        resolve(remember(res));
      }

      token.settle = settle;
      token.interrupt = function () { settle(true); };
      if (delay <= 0) {
        // 异步结算，保证并发调用能观察到 busy
        Promise.resolve().then(function () { settle(false); });
        return;
      }
      token.timerId = timer.setTimeout(function () {
        token.timerId = 0;
        settle(false);
      }, delay);
    });
  }

  // ---------- 微信真位通道：激励 ----------
  function getWxRewardedAd(unitId) {
    if (adCache[unitId]) return adCache[unitId];
    let ad = null;
    try {
      ad = wxApi.createRewardedVideoAd({ adUnitId: unitId });
    } catch (e) {
      ad = null;
    }
    const entry = { ad: ad, error: null };
    adCache[unitId] = entry;
    if (ad) {
      if (typeof ad.onClose === 'function') {
        ad.onClose(function (res) {
          finishWxRewarded(unitId, !!(res && res.isEnded), null);
        });
      }
      if (typeof ad.onError === 'function') {
        ad.onError(function (err) {
          entry.error = err || { errMsg: 'ad error' };
          finishWxRewarded(unitId, false, entry.error);
        });
      }
    }
    return entry;
  }

  function finishWxRewarded(unitId, ended, err, code) {
    if (!pending || !pending.wx || pending.unitId !== unitId || pending.done) return;
    const token = pending;
    if (token.showing === false && ended) return; // 尚未进入展示阶段的异步事件不作为发奖依据
    token.done = true;
    pending = null;
    busy = false;
    const placement = token.placement;
    const startedAt = token.startedAt;
    let res;
    if (ended) {
      const left = consumeCap(placement);
      res = makeResult(placement, token.attemptId, startedAt, 'wx', {
        rewarded: true, status: 'completed', reason: 'ok', shown: true, capLeft: left
      });
      lastRewardedEndAt = nowFn();
    } else if (err) {
      const c = code || (err && err.code) || 'show_failed';
      if (c === 'interrupted') {
        res = makeResult(placement, token.attemptId, startedAt, 'wx', {
          status: 'dismissed', reason: 'interrupted', shown: true, errorCode: 'interrupted', interrupted: true
        });
        lastRewardedEndAt = nowFn();
      } else {
        const loadFailed = c === 'load_failed' || c === 'load-failed' || c === 'no_fill';
        res = makeResult(placement, token.attemptId, startedAt, 'wx', {
          status: loadFailed ? 'unavailable' : 'display_failed',
          reason: loadFailed ? 'load-failed' : 'show-failed',
          errorCode: loadFailed ? 'no_fill' : 'show_failed'
        });
      }
    } else {
      res = makeResult(placement, token.attemptId, startedAt, 'wx', {
        status: 'dismissed', reason: 'closed', shown: true
      });
      lastRewardedEndAt = nowFn();
    }
    token.resolve(remember(res));
  }

  function callShow(ad) {
    try {
      return Promise.resolve(ad.show());
    } catch (e) {
      return Promise.reject(e);
    }
  }

  function callLoad(ad) {
    try {
      if (typeof ad.load !== 'function') return Promise.reject(new Error('no load'));
      return Promise.resolve(ad.load());
    } catch (e) {
      return Promise.reject(e);
    }
  }

  function taggedError(err, code) {
    const e = new Error(code);
    e.code = code;
    e.cause = err;
    return e;
  }

  // 微信激励视频常见路径：先 show()；失败则 load() 后重试一次 show()。
  function showOrLoadThenShow(ad) {
    return callShow(ad).then(function () { return null; }, function () {
      return callLoad(ad).then(function () {
        return callShow(ad).then(function () { return null; }, function (showErr) {
          throw taggedError(showErr, 'show_failed');
        });
      }, function (loadErr) {
        throw taggedError(loadErr, 'load_failed');
      });
    });
  }

  function showWxRewarded(placement, unitId, attemptId, startedAt) {
    return new Promise(function (resolve) {
      const entry = getWxRewardedAd(unitId);
      const ad = entry.ad;
      if (!ad) {
        busy = false;
        resolve(remember(makeResult(placement, attemptId, startedAt, 'wx', {
          status: 'display_failed', reason: 'show-failed', errorCode: 'create_failed'
        })));
        return;
      }
      const token = {
        wx: true,
        unitId: unitId,
        placement: placement,
        attemptId: attemptId,
        startedAt: startedAt,
        showing: false,
        done: false,
        resolve: resolve
      };
      token.interrupt = function () {
        finishWxRewarded(unitId, false, { code: 'interrupted' }, 'interrupted');
      };
      pending = token;
      showOrLoadThenShow(ad).then(function () {
        // 展示中：等待 onClose / onError 回调结算
        token.showing = true;
      }, function (err) {
        if (token.done) return;
        if (pending === token) {
          finishWxRewarded(unitId, false, err || { errMsg: 'show failed' }, (err && err.code) || 'show_failed');
        }
      });
    });
  }

  // ---------- 激励入口 ----------
  function showRewarded(placement) {
    placement = String(placement === undefined || placement === null ? '' : placement);
    if (!adsGateOn()) return adsDisabled(placement);
    seq++;
    const attemptId = 'rw-' + nowFn().toString(36) + '-' + seq;
    const startedAt = nowFn();

    if (!Object.prototype.hasOwnProperty.call(rewardedBook, placement)) {
      return Promise.resolve(remember(makeResult(placement, attemptId, startedAt, providerMode(), {
        status: 'unavailable', reason: 'unknown-placement', errorCode: 'unknown_placement'
      })));
    }
    if (!rewardedEnabled) {
      return Promise.resolve(remember(makeResult(placement, attemptId, startedAt, providerMode(), {
        status: 'unavailable', reason: 'disabled', errorCode: 'ads_disabled'
      })));
    }
    if (busy) {
      return Promise.resolve(remember(makeResult(placement, attemptId, startedAt, providerMode(), {
        status: 'busy', reason: 'busy', errorCode: 'ad_already_in_flight'
      })));
    }
    const left = capLeft(placement);
    if (left <= 0) {
      return Promise.resolve(remember(makeResult(placement, attemptId, startedAt, providerMode(), {
        status: 'unavailable', reason: 'capped', errorCode: 'daily_cap', capLeft: 0
      })));
    }
    const cooldown = Math.max(0, +rules.rewardedCooldownMs || 0);
    const since = nowFn() - lastRewardedEndAt;
    if (cooldown > 0 && since >= 0 && since < cooldown) {
      return Promise.resolve(remember(makeResult(placement, attemptId, startedAt, providerMode(), {
        status: 'unavailable', reason: 'cooldown', errorCode: 'too_soon', capLeft: left
      })));
    }
    busy = true;
    const unitId = adUnitFor(placement);
    if (unitId && canUseWxRewarded()) {
      return showWxRewarded(placement, unitId, attemptId, startedAt);
    }
    return showMockRewarded(placement, attemptId, startedAt);
  }

  // ---------- 插屏 ----------
  function showInterstitial(o) {
    o = o || {};
    const placement = String(o.placement || 'active_play');
    if (!adsGateOn()) return adsDisabled(placement);
    const force = !!o.force;
    seq++;
    const attemptId = 'in-' + nowFn().toString(36) + '-' + seq;
    const startedAt = nowFn();

    if (!Object.prototype.hasOwnProperty.call(interstitialBook, placement)) {
      return Promise.resolve(remember(makeResult(placement, attemptId, startedAt, providerMode(), {
        status: 'unavailable', reason: 'unknown-placement', errorCode: 'unknown_placement'
      })));
    }
    if (!Object.prototype.hasOwnProperty.call(interstitialUnits, placement)) {
      // app_open（启动补偿位）等未映射到微信插屏的位
      return Promise.resolve(remember(makeResult(placement, attemptId, startedAt, providerMode(), {
        status: 'unavailable', reason: 'disabled', errorCode: 'not_enabled'
      })));
    }
    if (!rewardedEnabled) {
      return Promise.resolve(remember(makeResult(placement, attemptId, startedAt, providerMode(), {
        status: 'unavailable', reason: 'disabled', errorCode: 'ads_disabled'
      })));
    }
    if (busy) {
      return Promise.resolve(remember(makeResult(placement, attemptId, startedAt, providerMode(), {
        status: 'busy', reason: 'busy', errorCode: 'ad_already_in_flight'
      })));
    }
    const cooldown = Math.max(0, +rules.interstitialCooldownMs || 0);
    const since = nowFn() - lastInterstitialShownAt;
    if (!force && since >= 0 && since < cooldown) {
      return Promise.resolve(remember(makeResult(placement, attemptId, startedAt, providerMode(), {
        status: 'unavailable', reason: 'cooldown', errorCode: 'too_soon'
      })));
    }
    busy = true;
    const unitId = typeof interstitialUnits[placement] === 'string' ? interstitialUnits[placement] : '';
    if (unitId && canUseWxInterstitial()) return showWxInterstitial(placement, unitId, attemptId, startedAt);
    return showMockInterstitial(placement, attemptId, startedAt);
  }

  function showMockInterstitial(placement, attemptId, startedAt) {
    return new Promise(function (resolve) {
      const outcome = String(mock.interstitialOutcome || 'completed');
      const delay = Math.max(0, +mock.interstitialDelayMs || 0);
      const token = {
        mock: true,
        interstitial: true,
        placement: placement,
        attemptId: attemptId,
        startedAt: startedAt,
        done: false,
        timerId: 0,
        resolve: resolve
      };
      pending = token;
      function settle() {
        if (token.done) return;
        token.done = true;
        if (token.timerId) {
          try { timer.clearTimeout(token.timerId); } catch (e) { /* ignore */ }
          token.timerId = 0;
        }
        if (pending === token) pending = null;
        busy = false;
        let res;
        if (outcome === 'show-failed') {
          res = makeResult(placement, attemptId, startedAt, 'mock', {
            status: 'display_failed', reason: 'show-failed', errorCode: 'mock_display_failed'
          });
        } else {
          lastInterstitialShownAt = nowFn();
          res = makeResult(placement, attemptId, startedAt, 'mock', {
            status: 'completed', reason: 'ok', shown: true
          });
          res.completed = true;
        }
        resolve(remember(res));
      }
      token.settle = settle;
      token.interrupt = function () {
        if (token.done) return;
        token.done = true;
        if (token.timerId) {
          try { timer.clearTimeout(token.timerId); } catch (e) { /* ignore */ }
          token.timerId = 0;
        }
        if (pending === token) pending = null;
        busy = false;
        resolve(remember(makeResult(placement, attemptId, startedAt, 'mock', {
          status: 'dismissed', reason: 'interrupted', errorCode: 'interrupted', interrupted: true
        })));
      };
      if (delay <= 0) {
        Promise.resolve().then(settle);
        return;
      }
      token.timerId = timer.setTimeout(function () {
        token.timerId = 0;
        settle();
      }, delay);
    });
  }

  function showWxInterstitial(placement, unitId, attemptId, startedAt) {
    return new Promise(function (resolve) {
      let entry = adCache['int:' + unitId];
      if (!entry) {
        let ad = null;
        try {
          ad = wxApi.createInterstitialAd({ adUnitId: unitId });
        } catch (e) {
          ad = null;
        }
        entry = { ad: ad, error: null };
        adCache['int:' + unitId] = entry;
        if (ad && typeof ad.onError === 'function') {
          ad.onError(function (err) { entry.error = err || { errMsg: 'interstitial error' }; });
        }
      }
      const ad = entry.ad;
      const token = {
        wx: true,
        interstitial: true,
        unitId: unitId,
        placement: placement,
        attemptId: attemptId,
        startedAt: startedAt,
        done: false,
        resolve: resolve
      };
      function done(res) {
        if (token.done) return;
        token.done = true;
        if (pending === token) pending = null;
        busy = false;
        if (res.status === 'completed') {
          lastInterstitialShownAt = nowFn();
          res.completed = true;
        }
        resolve(remember(res));
      }
      token.interrupt = function () {
        done(makeResult(placement, attemptId, startedAt, 'wx', {
          status: 'dismissed', reason: 'interrupted', errorCode: 'interrupted', interrupted: true
        }));
      };
      if (!ad) {
        done(makeResult(placement, attemptId, startedAt, 'wx', {
          status: 'display_failed', reason: 'show-failed', errorCode: 'create_failed'
        }));
        return;
      }
      pending = token;
      callLoad(ad).then(function () {
        return callShow(ad);
      }).then(function () {
        done(makeResult(placement, attemptId, startedAt, 'wx', {
          status: 'completed', reason: 'ok', shown: true
        }));
      }, function (err) {
        done(makeResult(placement, attemptId, startedAt, 'wx', {
          status: 'display_failed', reason: 'show-failed', errorCode: entry.error ? 'no_fill' : 'show_failed'
        }));
      });
    });
  }

  // ---------- 生命周期与诊断 ----------
  function handleHide() {
    if (!pending || pending.done || typeof pending.interrupt !== 'function') {
      return { interrupted: false, busy: busy };
    }
    pending.interrupt();
    return { interrupted: true, busy: busy };
  }

  function providerMode() {
    if (!adsGateOn() || !rewardedEnabled) return 'disabled';
    if ((hasRealRewardedUnit() || hasRealInterstitialUnit()) && (canUseWxRewarded() || canUseWxInterstitial())) return 'wx';
    return 'mock';
  }

  function placementInfo(placement) {
    const def = rewardedBook[placement];
    if (!def) return null;
    return {
      placement: placement,
      bucket: bucketOf(placement),
      adUnitId: adUnitFor(placement),
      perDay: def.perDay > 0 ? def.perDay : 0,
      capLeft: capLeft(placement),
      desc: def.desc || ''
    };
  }

  function snapshot() {
    const daily = readDaily();
    const used = clone(daily.used || {});
    const caps = {};
    for (const k in rewardedBook) {
      if (rewardedBook[k] && rewardedBook[k].perDay > 0) {
        caps[k] = { perDay: rewardedBook[k].perDay, used: used[k] || 0, left: Math.max(0, rewardedBook[k].perDay - (used[k] || 0)) };
      }
    }
    return {
      mode: providerMode(),
      enabled: rewardedEnabled && adsGateOn(),
      busy: busy,
      provider: providerMode(),
      day: daily.day,
      completed: daily.completed || 0,
      used: used,
      caps: caps,
      buckets: clone(buckets),
      interstitialUnits: clone(interstitialUnits),
      rules: clone(rules),
      mock: clone(mock),
      lastResult: lastResult ? clone(lastResult) : null,
      cooldownLeftMs: {
        rewarded: Math.max(0, (+rules.rewardedCooldownMs || 0) - Math.max(0, nowFn() - lastRewardedEndAt)),
        interstitial: Math.max(0, (+rules.interstitialCooldownMs || 0) - Math.max(0, nowFn() - lastInterstitialShownAt))
      },
      logs: logs.slice(-20)
    };
  }

  const api = {
    id: 'ads',
    showRewarded: showRewarded,
    showRewardedAd: showRewarded,
    showInterstitial: showInterstitial,
    handleHide: handleHide,
    capLeft: capLeft,
    consumeCap: consumeCap,
    placementInfo: placementInfo,
    snapshot: snapshot,
    resetDaily: function () {
      const r = { day: dayKey(nowFn()), completed: 0, used: {} };
      writeDaily(r);
      return clone(r);
    },
    setMock: function (patch) {
      if (patch && typeof patch === 'object') Object.assign(mock, patch);
      return clone(mock);
    },
    lastResult: function () { return lastResult ? clone(lastResult) : null; }
  };
  return api;
}

module.exports = {
  createAds: createAds,
  dayKey: dayKey,
  STORAGE_KEY: STORAGE_KEY
};

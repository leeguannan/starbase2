'use strict';
// D11 触感：微信短震三档映射；无 API 时静默降级，不抛异常。
var KINDS = { light: 'light', medium: 'medium', heavy: 'heavy', success: 'medium', warning: 'light', error: 'heavy' };
var MIN_GAP = 30;
function createHaptics(opts) {
  opts = opts || {};
  var w = opts.wx || (typeof wx !== 'undefined' ? wx : null);
  var now = typeof opts.now === 'function' ? opts.now : function () { return Date.now(); };
  var getSettings = typeof opts.getSettings === 'function' ? opts.getSettings : function () { return { vibration: true }; };
  var counts = { calls: 0, skipped: 0, unsupported: 0, errors: 0 };
  var log = [], lastAt = -1e9, lastKind = null;
  function pick() {
    try {
      if (!w) return null;
      if (typeof w.vibrateShort === 'function') return 'short';
      if (typeof w.vibrateLong === 'function') return 'long';
    } catch (e) { counts.errors++; }
    return null;
  }
  function supported() { return !!pick(); }
  function vibrate(kind) {
    var k = KINDS[kind] || 'light', st;
    try { st = getSettings() || {}; } catch (e) { counts.errors++; st = {}; }
    if (st.vibration === false) { counts.skipped++; return false; }
    var t = now(), api = pick();
    if (!api) { counts.unsupported++; counts.skipped++; return false; }
    if (t - lastAt < MIN_GAP) { counts.skipped++; return false; }
    lastAt = t; lastKind = k; counts.calls++;
    log.push({ kind: k, at: Math.round(t), api: api });
    if (log.length > 20) log.shift();
    try {
      var fail = function () {};
      if (api === 'short') w.vibrateShort({ type: k, fail: fail });
      else w.vibrateLong({ fail: fail });
      return true;
    } catch (e) { counts.errors++; return false; }
  }
  function state() {
    var st;
    try { st = getSettings() || {}; } catch (e) { st = {}; }
    return {
      supported: supported(), api: pick(), vibration: st.vibration !== false,
      calls: counts.calls, skipped: counts.skipped, unsupported: counts.unsupported, errors: counts.errors,
      lastKind: lastKind, lastAt: lastAt > 0 ? Math.round(lastAt) : null, log: log.slice(-6)
    };
  }
  return { supported: supported, vibrate: vibrate, state: state, counts: counts, log: log };
}
module.exports = { createHaptics: createHaptics, KINDS: KINDS, MIN_GAP: MIN_GAP };

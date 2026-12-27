'use strict';
var DEFAULTS = { music: 0.3, sound: 0.3, vibration: true, batterySaver: false };
var KEYS = ['music', 'sound', 'vibration', 'batterySaver'];
function clamp(v, a, b) { v = +v; return v === v ? Math.max(a, Math.min(b, v)) : a; }
function clamp01(v) { return clamp(v, 0, 1); }
function gain(v) { return Math.pow(clamp01(v), 1.6); }
function normalize(raw) {
var r = raw && typeof raw === 'object' ? raw : {};
return {
music: typeof r.music === 'number' && isFinite(r.music) ? clamp01(r.music) : DEFAULTS.music,
sound: typeof r.sound === 'number' && isFinite(r.sound) ? clamp01(r.sound) : DEFAULTS.sound,
vibration: typeof r.vibration === 'boolean' ? r.vibration : DEFAULTS.vibration,
batterySaver: typeof r.batterySaver === 'boolean' ? r.batterySaver : DEFAULTS.batterySaver
};
}
function create(opts) {
opts = opts || {};
var getMeta = typeof opts.getMeta === 'function' ? opts.getMeta : function () { return null; };
var onChange = typeof opts.onChange === 'function' ? opts.onChange : function () {};
var lastVol = { music: 0.3, sound: 0.3 };
function meta() { var m = getMeta(); return m && typeof m === 'object' ? m : null; }
function raw() {
var m = meta();
if (!m) return normalize(null);
if (!m.settings || typeof m.settings !== 'object') m.settings = normalize(null);
return m.settings;
}
function get(key) { return normalize(raw())[key]; }
function snapshot() {
var n = normalize(raw());
return {
music: n.music, sound: n.sound, vibration: n.vibration, batterySaver: n.batterySaver,
musicPct: Math.round(n.music * 100), soundPct: Math.round(n.sound * 100),
gainSound: gain(n.sound), gainMusic: gain(n.music),
lastVol: { music: lastVol.music, sound: lastVol.sound }, saver: n.batterySaver === true
};
}
function emit(key, value, kind) { try { onChange(key, value, kind); } catch (e) {  } }
function no(key) { return { ok: false, key: key, value: get(key), changed: false }; }
function set(key, value, kind) {
if (KEYS.indexOf(key) < 0) return no(key);
var cur = get(key), v;
if (key === 'music' || key === 'sound') {
if (typeof value !== 'number' || !isFinite(value)) return no(key);
v = clamp01(value);
} else v = !!value;
if (v === cur) return { ok: true, key: key, value: v, changed: false };
raw()[key] = v;
emit(key, v, kind || 'set');
return { ok: true, key: key, value: v, changed: true };
}
function setVolume(key, pct, kind) {
if (key !== 'music' && key !== 'sound') return no(key);
var p = clamp(pct, 0, 100), v = clamp01(Math.round(p) / 100);
if (v > 0) lastVol[key] = v;
var cur = get(key);
if (v === cur) return { ok: true, key: key, value: v, pct: Math.round(v * 100), changed: false };
raw()[key] = v;
emit(key, v, kind || 'slide');
return { ok: true, key: key, value: v, pct: Math.round(v * 100), changed: true };
}
function mute(key) {
if (key !== 'music' && key !== 'sound') return no(key);
var cur = get(key);
if (cur > 0) lastVol[key] = cur;
return set(key, 0, 'mute');
}
function unmute(key) {
if (key !== 'music' && key !== 'sound') return no(key);
var cur = get(key);
if (cur > 0) return { ok: true, key: key, value: cur, changed: false };
var restore = lastVol[key] > 0 ? lastVol[key] : 0.3;
return set(key, restore, 'mute');
}
function muteToggle(key) {
var r = get(key) > 0 ? mute(key) : unmute(key);
r.muted = r.value <= 0;
return r;
}
function toggle(key) {
if (key !== 'vibration' && key !== 'batterySaver') return no(key);
return set(key, !get(key), 'toggle');
}
function pct(v) { return Math.round(clamp01(v) * 100); }
return { get: get, snapshot: snapshot, set: set, setVolume: setVolume, mute: mute, unmute: unmute, muteToggle: muteToggle, toggle: toggle, pct: pct, ensure: function () { raw(); } };
}
module.exports = { create: create, DEFAULTS: DEFAULTS, KEYS: KEYS, normalize: normalize, clamp01: clamp01, gain: gain };

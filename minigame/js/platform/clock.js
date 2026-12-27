'use strict';
// 单调时钟（统一毫秒口径）。
// 微信小游戏 wx.getPerformance().now() 官方文档单位为「微秒」，而开发者工具 / 本地沙箱返回「毫秒」
// （微信已知平台差异）：真机上若把它当毫秒使用，触摸时长（endTouch 的 clock.now() - t.t0）会被放大 1000 倍，
// 任何点击都会超过 800ms 阈值被当成「长按」丢弃；帧步长 dt 也会放大 1000 倍（被 clamp 到 0.1s 后游戏
// 以约 6 倍速推进、存档时间错乱）。因此这里不信任任何性能时钟的天然单位：
//   首次使用时用「读数增量 / Date.now() 增量」做一次标定（读数起点不一定是 epoch，不能按数值大小猜单位），
//   自动换算到毫秒；标定失败的读数一律不用，退回全局 performance.now()（env.js 保证其为毫秒）或 Date.now()。

let wxProbed = false;
let wxScale = NaN; // 读数 × wxScale = 毫秒；NaN 表示不采用 wx 性能时钟
let wxPerf = null;

function readNum(fn) {
  try {
    const v = +fn();
    return isFinite(v) ? v : NaN;
  } catch (e) {
    return NaN;
  }
}

// 单次采样：在 ≥4ms 的窗口内比较读数增量与 Date.now() 增量，返回单位换算系数；不可用/不前进时返回 NaN。
function sampleScale(fn) {
  const d0 = Date.now();
  const v0 = readNum(fn);
  if (!(v0 === v0)) return NaN;
  let d1 = d0;
  let v1 = v0;
  let guard = 0;
  while (d1 - d0 < 4 && guard < 500000) {
    d1 = Date.now();
    v1 = readNum(fn);
    guard++;
  }
  if (!(v1 === v1) || !(v1 > v0) || !(d1 > d0)) return NaN;
  const perMs = (v1 - v0) / (d1 - d0);
  if (perMs > 100) return 0.001; // 微秒读数（真机 wx.getPerformance().now() 文档口径）
  if (perMs < 0.01) return 1000; // 秒读数
  return 1; // 毫秒读数（开发者工具 / 本地沙箱）
}

// 标定 fn() 的读数单位：返回「读数 × scale = 毫秒」的 scale；读数不可用 / 不前进 / 多次采样不一致时返回 NaN。
// 要求连续两次采样得到同一单位（单次采样窗口内若 Date.now() 发生跳变会算错比值，例如 +1s 跳变会把微秒读数误判成毫秒）。
function calibrate(fn) {
  if (typeof fn !== 'function') return NaN;
  let prev = NaN;
  for (let i = 0; i < 3; i++) {
    const sc = sampleScale(fn);
    if (!(sc === sc)) return NaN;
    if (i > 0 && sc === prev) return sc;
    prev = sc;
  }
  return NaN;
}

function wxNowMs() {
  if (!wxProbed) {
    wxProbed = true;
    try {
      if (typeof wx !== 'undefined' && wx && typeof wx.getPerformance === 'function') {
        const p = wx.getPerformance();
        if (p && typeof p.now === 'function') {
          const sc = calibrate(function () { return p.now(); });
          if (sc === sc) {
            wxScale = sc;
            wxPerf = p;
          }
        }
      }
    } catch (e) {
      wxScale = NaN;
      wxPerf = null;
    }
  }
  if (!(wxScale === wxScale) || !wxPerf) return NaN;
  try {
    const v = +wxPerf.now();
    return isFinite(v) ? v * wxScale : NaN;
  } catch (e) {
    return NaN;
  }
}

function now() {
  const w = wxNowMs();
  if (w === w) return w;
  try {
    // env.js 在真机缺全局 performance 时注入的兜底对象会回调本模块，这里跳过它避免递归
    const p = typeof performance !== 'undefined' ? performance : null;
    if (p && typeof p.now === 'function' && !p.__starharborPolyfill) {
      const v = +p.now();
      if (isFinite(v)) return v;
    }
  } catch (e) { /* ignore */ }
  return Date.now();
}

// 诊断快照：当前时钟来源与单位换算系数（1 = 毫秒；0.001 = 微秒读数已换算；1000 = 秒读数已换算）
function info() {
  if (!wxProbed) now();
  try {
    if (wxScale === wxScale && wxPerf) return { source: 'wx', scale: wxScale };
    const p = typeof performance !== 'undefined' ? performance : null;
    if (p && typeof p.now === 'function' && !p.__starharborPolyfill) return { source: 'performance', scale: 1 };
  } catch (e) { /* ignore */ }
  return { source: 'date', scale: 1 };
}

module.exports = { now: now, calibrate: calibrate, info: info };

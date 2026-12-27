'use strict';
const env = require('../platform/env.js');
const money = require('../core/money.js');
const i18n = require('./ui-i18n.js');
const relMod = require('../gameplay/launch-reliability.js');
const theme = require('./ui-theme.js');
const COLORS = theme.COLORS;
const TYPE = theme.TYPE;
const MOTION = theme.MOTION;
const EASE = theme.EASE;
const NAV_ITEMS = [
  { key: 'shop', label: '商店', active: false },
  { key: 'orders', label: '订单', active: false },
  { key: 'launch', label: '发射', active: true },
  { key: 'lab', label: '科研', active: false },
  { key: 'map', label: '星图', active: false }
];
const REFRESH_SEC = 0.16; // 约 6Hz 重绘节流（灰盒阶段够用；M2 组件层再按脏区优化）
const CARDS_PER_PAGE = 3; // 卡片区每页最多 3 张（原版卡片区为 3 列 grid）；超过 3 张分页并可左右滑动
const SWIPE_MIN = 36;     // 横向滑动翻页的最小位移（px）
const INFO_H = 30;        // 顶部信息行固定高度（提示条 / 发射塔失效率 / 收起按钮都画在这一行）
const PAGER_SLOT = 8;     // 分页圆点槽固定高度（无分页也保留，避免切换页签时面板顶边上下跳动）
const TOGGLE_W = 46;      // 「收起 / 展开」按钮宽度
const TOGGLE_H = 22;      // 「收起 / 展开」按钮高度
const CAP_GAP = 4;        // HUD 与右上角胶囊按钮底边的间距（真机胶囊固定悬浮在右上角，HUD 整体移到胶囊下方）
function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function isNum(v) { return typeof v === 'number' && isFinite(v); }
function round2(v) { return Math.round((+v || 0) * 100) / 100; }
function groupInt(n) {
  const v = Math.max(0, Math.floor(+n || 0));
  const s = String(v);
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 === 0) out += ',';
    out += s.charAt(i);
  }
  return out;
}
function origMeta() {
  try {
    const G = env.globalObject();
    return (G && G.OC && G.OC.META) || null;
  } catch (e) { return null; }
}
function normMenuButton(mb, ww, hh) {
  if (!mb || typeof mb !== 'object') return null;
  const t = +mb.top, b = +mb.bottom, l = +mb.left, r = +mb.right;
  if (!isNum(t) || !isNum(b) || !isNum(l) || !isNum(r)) return null;
  if (!(b > t) || !(r > l) || t < 0 || b > hh * 0.35 || l < 0 || r > ww + 1) return null;
  return { top: t, bottom: b, left: l, right: r, width: r - l, height: b - t };
}
function sameCapsule(a, b) {
  if (!a || !b) return !a && !b;
  return Math.abs(a.top - b.top) < 0.01 && Math.abs(a.bottom - b.bottom) < 0.01 &&
    Math.abs(a.left - b.left) < 0.01 && Math.abs(a.right - b.right) < 0.01;
}
const ODX = [1, 0, -1, 0];
const ODY = [0, 1, 0, -1];
const ORBIT_MSG_SEC = 3; // 面板内双倍广告结果短提示停留秒数
const RES_SKIP_ARM_SEC = 4;
const RES_SKIP_DEBOUNCE_SEC = 0.18;
const RES_MSG_SEC = 3;
const RES_TAB_ORDER = ['rocket', 'general', 'ingress', 'compute', 'thermal'];
const RES_PART_ORDER = ['nose', 'fins', 'shield', 'engines'];
function uiFont(px, weight) {
  return theme.font(px, weight);
}
function createLayer(opts) {
  const api = opts.api;
  const createCanvas = opts.createCanvas;
  const reportError = typeof opts.onError === 'function' ? opts.onError : function () {};
  const onBuy = typeof opts.onBuy === 'function' ? opts.onBuy : null;
  const reliability = opts.reliability || null;
  const onTechBuy = typeof opts.onTechBuy === 'function' ? opts.onTechBuy : null;
  const onViewport = typeof opts.onViewport === 'function' ? opts.onViewport : null;
  const orbit = opts.orbit || null; // D2 星轨校准玩法服务（gameplay/orbit-puzzle.js create()）
  const onOrbit = typeof opts.onOrbit === 'function' ? opts.onOrbit : null; // 玩法内状态变化 → venue 落盘（传递探针）
  const orbitAd = typeof opts.orbitAd === 'function' ? opts.orbitAd : null; // 看激励视频（orbit_cal_double）→ Promise
  const atrium = opts.atrium || null; // D2-B 星港观景台服务（gameplay/atrium.js create()）
  const onAtrium = typeof opts.onAtrium === 'function' ? opts.onAtrium : null; // 观景台购买/摆放/清空 → venue 诊断（落盘由 atrium.onChange → atriumDirty 负责）
  const recovery = opts.recovery || null; // D4 回收场扩展服务（gameplay/recovery-site.js create()）
  const onRecovery = typeof opts.onRecovery === 'function' ? opts.onRecovery : null; // 回收场解锁/切换 → venue 诊断（落盘由 recovery.onChange → recoveryDirty 负责）
  const shop = opts.shop || null; // D6 商店 / 广告激励中心服务（gameplay/shop.js create()）
  const onShop = typeof opts.onShop === 'function' ? opts.onShop : null; // 商店领取/看视频发奖 → venue 诊断（落盘由 shop.onChange → shopDirty 负责）
  const shopAd = typeof opts.shopAd === 'function' ? opts.shopAd : null; // 看激励视频（shop_gems_ad / shop_cash_ad / income_boost）→ Promise
  const research = opts.research || null; // D7 科研服务（gameplay/research.js create()）
  const onResearch = typeof opts.onResearch === 'function' ? opts.onResearch : null; // 科研 UI 操作结果 → venue 诊断（落盘由 research.onChange → researchDirty 负责）
  const researchAd = typeof opts.researchAd === 'function' ? opts.researchAd : null; // 看激励视频（research_ad）→ Promise
  const researchAdInfo = typeof opts.researchAdInfo === 'function' ? opts.researchAdInfo : null; // 当日剩余视频减时次数查询
  const researchRockets = typeof opts.researchRockets === 'function' ? opts.researchRockets : null; // D8 火箭列表/解锁/当前/射程（原版 OC.rocketTech）
  const altitude = opts.altitude || null; // D9 星图航程里程碑服务（gameplay/altitude.js create()）
  const overlay = opts.overlay || null; // D10 场景覆盖层宿主（platform/overlay.js createOverlay；.co 标注 + .dlt 飘字）
  const onAltitude = typeof opts.onAltitude === 'function' ? opts.onAltitude : null; // 星图翻页操作 → venue 诊断
  const settingsSvc = opts.settings || null;
  const onSettingsCommit = typeof opts.onSettingsCommit === 'function' ? opts.onSettingsCommit : null;
  const feedback = opts.feedback || null;
  let w = opts.width || 390;
  let h = opts.height || 844;
  let safeTop = Math.max(0, +opts.safeTop || 0);
  let safeBottom = Math.max(0, +opts.safeBottom || 0);
  let menuButton = normMenuButton(opts.menuButton, w, h); // 右上角胶囊（真机/开发者工具）：HUD 下移到胶囊底边之下
  const dpr = Math.min(Math.max(1, +opts.pixelRatio || 1), 2);
  let canvas = null;
  let ctx = null;
  let texture = null;
  let sprite = null;
  let attached = false;
  let acc = 0;
  let dirty = true;
  let lastSignature = '';
  let texts = [];
  let hits = [];
  let current = null;
  let cardPage = 0;
  let lastCardsKey = '';
  let lastLayout = null;
  let collapsed = false;      // 底部面板是否收起（只保留信息行 + 底部导航；默认展开）
  let lastViewSig = '';
  let lastViewport = null;    // 当前场景可见区域（HUD 底边 → 面板顶边；供 venue.js → OH.setViewport 同步场景相机）
  const errors = [];
  let panel = null;
  let settingsMsg = null;
  let slideDrag = null;
  let settingsEntryRect = null;
  let lastPrevAt = 0;
  let focusCard = null; // D10 场景命中聚焦：{ id, until }（1.2s 高亮描边；只切页签/聚焦，不购买）
  let ovHadFloats = false; // D10 飘字从存活→清空时强制补一次重绘
  let toast = null; // { seq, fee, reason, text, remain }
  let warnT = 0;
  let lastFailSeen = 0;
  let animT = 0;
  // —— D12 动效通道（统一用 animT 秒时钟；仅在活动期 30fps 重绘）——
  let pressFx = null;
  let panelFx = null;
  let pulseFx = null;
  let shakeFx = null;
  const motionCounts = { presses: 0, panels: 0, pulses: 0, shakes: 0, framesPress: 0, framesPanel: 0, framesPulse: 0, framesShake: 0, framesFocus: 0 };
  const motionLast = { pressId: '', panelKey: '', panelMaxDy: 0, pulseId: '', shakeId: '' };
  let qaDraws = null, qaOverflow = null, qaClip = null, qaOverflowCount = 0, qaClipCount = 0;
  let qaLast = { draws: 0, overflowCount: 0, clipCount: 0, overflow: [], clip: [] };
  try { lastFailSeen = reliability ? (reliability.snapshot().lastFailSeq | 0) : 0; } catch (e) { lastFailSeen = 0; }
  let orbitHint = null;      // { x, y }
  let orbitAdBusy = false;
  let orbitAdMsg = null;     // { text, remain }
  let orbitAdLast = null;    // { rewarded, reason, adStatus, ok } 最近一次双倍广告结果（诊断）
  let orbitEntryRect = null; // 「星轨」入口按钮命中矩形（仅主面板信息行绘制时非空）
  let atriumEntryRect = null; // 「观景台」入口按钮命中矩形（仅主面板信息行绘制时非空）
  let atriumSlot = 'bay';
  let atriumMsg = null;      // { text, remain }
  let recoveryEntryRect = null; // 「回收场」入口按钮命中矩形（仅主面板信息行绘制时非空）
  let recoveryMsg = null;       // { text, remain }
  let recNotice = null;         // { kind:'repair'|'done', text, remain }
  let recPausedSeen = false;
  let shopBusy = false;
  let shopMsg = null;           // { text, remain }
  let labTab = 'general';
  let resSelSlot = null;
  let resSkipArm = null;        // { slot, at, until }
  let resConfirm = null;        // { slot, gems }
  let researchBusy = false;
  let researchMsg = null;       // { text, remain }
  let resRocket = null;         // D8 火箭页签当前选中的火箭 id（null=自动：执飞火箭/首艘）
  const stats = {
    draws: 0,
    taps: 0,
    swipes: 0,
    tabSwitches: 0,
    buys: [],
    techBuys: [],
    lastTap: null,
    lastSwipe: null,
    orbitOps: [],
    orbitDoubles: 0,
    atriumOps: [],
    recoveryOps: [],
    shopOps: [],
    researchOps: [],
    sceneOps: [],
    settingsOps: [],
    lastSettings: null,
    lastScene: null,
    overlayDraws: 0
  };
  function noteError(where, err) {
    const msg = (err && (err.message || err.stack)) ? String(err.message || err.stack) : String(err);
    if (errors.length < 20) errors.push(where + ': ' + msg.slice(0, 300));
    reportError(where, err);
  }
  function hitIdOf(h) {
    return h ? (h.kind + ':' + (h.id != null ? h.id : (h.key != null ? h.key : (h.slot != null ? h.slot : (h.tab != null ? h.tab : ''))))) : '';
  }
  function notePress(hit) {
    if (!hit) return;
    const id = hitIdOf(hit);
    if (pressFx && pressFx.id === id && (animT - pressFx.t0) < 0.2) return;
    pressFx = { id: id, hit: { x: hit.x, y: hit.y, w: hit.w, h: hit.h }, t0: animT, dur: MOTION.pressMs / 1000 };
    motionCounts.presses++;
    motionLast.pressId = id;
    lastSignature = '';
  }
  function startPanelFx(key) {
    panelFx = { key: key, t0: animT, dur: MOTION.panelInMs / 1000 };
    motionCounts.panels++;
    motionLast.panelKey = key;
    motionLast.panelMaxDy = 0;
    lastSignature = '';
  }
  function p01(fx, dur) {
    return fx ? clamp((animT - fx.t0) / (dur || 0.001), 0, 1) : 0;
  }
  function measure(str, size, weight) {
    ctx.font = uiFont(size, weight || 600);
    if (ctx.measureText) return ctx.measureText(str).width;
    return String(str).length * size * 0.6;
  }
  function fitSize(str, maxWidth, base, min, weight) {
    let size = base;
    const s = String(str == null ? '' : str);
    if (!(maxWidth > 0)) return size;
    while (size > min && measure(s, size, weight) > maxWidth) size -= 0.5;
    return size;
  }
  function drawText(str, x, y, o) {
    o = o || {};
    const s = String(str == null ? '' : str);
    if (!s) return;
    const size = o.size || 12, weight = o.weight || 600;
    const align = o.align || 'left', base = o.baseline || 'middle';
    ctx.font = uiFont(size, weight);
    ctx.fillStyle = o.color || COLORS.ink;
    ctx.textAlign = align;
    ctx.textBaseline = base;
    if (o.maxWidth && o.maxWidth > 0) ctx.fillText(s, x, y, o.maxWidth);
    else ctx.fillText(s, x, y);
    texts.push(s);
    if (qaDraws) {
      const tw = measure(s, size, weight);
      let left = x; if (align === 'center') left = x - tw / 2; else if (align === 'right' || align === 'end') left = x - tw;
      const top = base === 'middle' ? y - size * 0.5 : (base === 'top' ? y : y - size);
      const rec = { s: s, x: round2(x), y: round2(y), size: size, w: round2(tw), l: round2(left), r: round2(left + tw), t: round2(top), b: round2(top + size) };
      qaDraws.push(rec);
      if (left < -0.5 || left + tw > w + 0.5 || top < -0.5 || top + size > h + 0.5) { if (qaOverflow.length < 30) qaOverflow.push(rec); qaOverflowCount++; }
      if (o.maxWidth && o.maxWidth > 0 && tw > o.maxWidth + 0.5) { if (qaClip.length < 30) qaClip.push(rec); qaClipCount++; }
    }
  }
  function wrapLines(str, maxWidth, size, weight, maxLines) {
    const s = String(str || '');
    if (!s) return [];
    const NO_START = '，。、；：？！）】》」』”’％…,.!?;:%)]}';
    const lines = [];
    let line = '';
    let overflow = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s.charAt(i);
      const test = line + ch;
      if (measure(test, size, weight) > maxWidth && line) {
        if (lines.length + 1 >= maxLines) { overflow = true; break; }
        if (ch === ' ') {
          lines.push(line);
          line = '';
        } else if (NO_START.indexOf(ch) >= 0 && line.length > 1) {
          lines.push(line.slice(0, -1));
          line = line.charAt(line.length - 1) + ch;
        } else {
          lines.push(line);
          line = ch;
        }
      } else {
        line = test;
      }
    }
    if (overflow) { lines.push(line + '…'); return lines; }
    if (line) lines.push(line);
    return lines;
  }
  function rrect(x, y, rw, rh, r) {
    const rr = Math.max(0, Math.min(r || 0, Math.min(rw, rh) / 2));
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + rw - rr, y);
    ctx.arcTo(x + rw, y, x + rw, y + rr, rr);
    ctx.lineTo(x + rw, y + rh - rr);
    ctx.arcTo(x + rw, y + rh, x + rw - rr, y + rh, rr);
    ctx.lineTo(x + rr, y + rh);
    ctx.arcTo(x, y + rh, x, y + rh - rr, rr);
    ctx.lineTo(x, y + rr);
    ctx.arcTo(x, y, x + rr, y, rr);
    ctx.closePath();
  }
  function fillRR(x, y, rw, rh, r, fill, stroke, lw) {
    rrect(x, y, rw, rh, r);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; ctx.stroke(); }
  }
  function drawRocketGlyph(cx, cy, s, color) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, cy - s * 1.35);
    ctx.quadraticCurveTo(cx + s * 0.8, cy - s * 0.2, cx + s * 0.55, cy + s * 0.7);
    ctx.lineTo(cx + s * 0.95, cy + s * 1.15);
    ctx.lineTo(cx + s * 0.35, cy + s * 0.92);
    ctx.lineTo(cx - s * 0.35, cy + s * 0.92);
    ctx.lineTo(cx - s * 0.95, cy + s * 1.15);
    ctx.lineTo(cx - s * 0.55, cy + s * 0.7);
    ctx.quadraticCurveTo(cx - s * 0.8, cy - s * 0.2, cx, cy - s * 1.35);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy - s * 0.15, s * 0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  function drawGemGlyph(cx, cy, s, color) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.3;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - s, cy - s * 0.55);
    ctx.lineTo(cx + s, cy - s * 0.55);
    ctx.lineTo(cx + s * 0.55, cy + s * 0.85);
    ctx.lineTo(cx - s * 0.55, cy + s * 0.85);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - s, cy - s * 0.55);
    ctx.lineTo(cx, cy + s * 0.85);
    ctx.lineTo(cx + s, cy - s * 0.55);
    ctx.stroke();
    ctx.restore();
  }
  function drawBankGlyph(cx, cy, color) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    rrect(cx - 9, cy - 5.5, 18, 11, 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 2.6, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }
  function drawStarGlyph(cx, cy, r, color) {
    ctx.save();
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 4;
      const rr = i % 2 === 0 ? r : r * 0.42;
      const px = cx + Math.cos(a) * rr;
      const py = cy + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  function drawCheckGlyph(cx, cy, r, color) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - r, cy);
    ctx.lineTo(cx - r * 0.25, cy + r * 0.75);
    ctx.lineTo(cx + r, cy - r * 0.75);
    ctx.stroke();
    ctx.restore();
  }
  function drawDot(cx, cy, r, color) {
    ctx.save();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  function drawLockGlyph(cx, cy, s, color) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy - s * 0.35, s * 0.45, Math.PI, 0);
    ctx.stroke();
    ctx.fillRect(cx - s * 0.65, cy - s * 0.25, s * 1.3, s * 0.95);
    ctx.restore();
  }
  function drawRing(cx, cy, r, frac, color, bgColor, lw) {
    ctx.save();
    ctx.lineWidth = lw || 5;
    ctx.lineCap = 'round';
    ctx.strokeStyle = bgColor || COLORS.line2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    const f = clamp(frac, 0, 1);
    if (f > 0.001) {
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * f);
      ctx.stroke();
    }
    ctx.restore();
  }
  function drawSiteGlyph(kind, cx, cy, color) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.3;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (kind === 'desert') {
      ctx.beginPath();
      ctx.arc(cx + 5, cy - 5, 2.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 10, cy + 6);
      ctx.quadraticCurveTo(cx - 3, cy - 5, cx + 2, cy + 6);
      ctx.quadraticCurveTo(cx + 6, cy + 0, cx + 11, cy + 6);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(cx - 8, cy + 1);
      ctx.lineTo(cx + 8, cy + 1);
      ctx.lineTo(cx + 5, cy + 6);
      ctx.lineTo(cx - 5, cy + 6);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy - 8);
      ctx.lineTo(cx, cy + 1);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 9, cy - 4);
      ctx.quadraticCurveTo(cx - 5, cy - 7, cx - 1, cy - 4);
      ctx.quadraticCurveTo(cx + 3, cy - 1, cx + 7, cy - 4);
      ctx.stroke();
    }
    ctx.restore();
  }
  function drawArrowGlyph(cx, cy, ed, s, color) {
    const ang = ed === 0 ? 0 : (ed === 1 ? Math.PI / 2 : (ed === 2 ? Math.PI : -Math.PI / 2));
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(s, 0);
    ctx.lineTo(-s * 0.7, -s * 0.75);
    ctx.lineTo(-s * 0.35, 0);
    ctx.lineTo(-s * 0.7, s * 0.75);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  function drawNavIcon(key, cx, cy, color) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (key === 'shop') {
      ctx.moveTo(cx - 8, cy - 2);
      ctx.lineTo(cx - 7, cy - 8);
      ctx.lineTo(cx + 7, cy - 8);
      ctx.lineTo(cx + 8, cy - 2);
      ctx.closePath();
      ctx.moveTo(cx - 7, cy - 2);
      ctx.lineTo(cx - 7, cy + 8);
      ctx.lineTo(cx + 7, cy + 8);
      ctx.lineTo(cx + 7, cy - 2);
    } else if (key === 'orders') {
      ctx.moveTo(cx - 7, cy - 5);
      ctx.lineTo(cx + 7, cy - 5);
      ctx.lineTo(cx + 7, cy + 8);
      ctx.lineTo(cx - 7, cy + 8);
      ctx.closePath();
      ctx.moveTo(cx - 3, cy - 8);
      ctx.lineTo(cx + 3, cy - 8);
      ctx.moveTo(cx - 4, cy - 1);
      ctx.lineTo(cx + 4, cy - 1);
      ctx.moveTo(cx - 4, cy + 3.5);
      ctx.lineTo(cx + 2, cy + 3.5);
    } else if (key === 'launch') {
      ctx.moveTo(cx, cy - 9);
      ctx.quadraticCurveTo(cx + 5.5, cy - 2, cx + 4, cy + 4.5);
      ctx.lineTo(cx + 7, cy + 8);
      ctx.lineTo(cx + 2.4, cy + 6);
      ctx.lineTo(cx - 2.4, cy + 6);
      ctx.lineTo(cx - 7, cy + 8);
      ctx.lineTo(cx - 4, cy + 4.5);
      ctx.quadraticCurveTo(cx - 5.5, cy - 2, cx, cy - 9);
    } else if (key === 'lab') {
      ctx.moveTo(cx - 2, cy - 8);
      ctx.lineTo(cx + 2, cy - 8);
      ctx.moveTo(cx - 2, cy - 8);
      ctx.lineTo(cx - 2, cy - 2);
      ctx.lineTo(cx - 7, cy + 7.5);
      ctx.lineTo(cx + 7, cy + 7.5);
      ctx.lineTo(cx + 2, cy - 2);
      ctx.lineTo(cx + 2, cy - 8);
      ctx.moveTo(cx - 4, cy + 3.5);
      ctx.lineTo(cx + 4, cy + 3.5);
    } else {
      ctx.arc(cx, cy, 8, 0, Math.PI * 2);
      ctx.moveTo(cx - 8, cy);
      ctx.lineTo(cx + 8, cy);
      ctx.moveTo(cx, cy - 8);
      ctx.lineTo(cx, cy + 8);
    }
    ctx.stroke();
    ctx.restore();
  }
  function visibleTabs() {
    const el = api.el;
    let tabs = [];
    try { tabs = api.OCG.tierTabs(el.tier) || []; } catch (e) { tabs = []; }
    const out = [];
    for (let i = 0; i < tabs.length; i++) {
      const t = tabs[i];
      let shown = true;
      try { if (typeof t.shown === 'function') shown = !!t.shown(); } catch (e) { shown = true; }
      if (shown) out.push(t);
    }
    return out;
  }
  function buyUnlock(id) {
    const el = api.el;
    const sim = el.sim;
    if (!el.U || typeof api._u !== 'function' || !api._u(id)) return false;
    const st = sim.state;
    let cost = Infinity;
    try { cost = typeof api.Ku === 'function' ? api.Ku(id) : Infinity; } catch (e) { cost = Infinity; }
    if (!(isNum(cost) && +st.cash >= cost)) return false;
    const tNow = +st.t || 0;
    const Z = api.ZOOM || {};
    const tipEn = (Z.unlockTips && Z.unlockTips[id]) || '';
    const needed = !!(el.N && el.N.needAt && el.N.needAt[id] !== undefined);
    st.cash -= cost;
    if (isNum(st.spent)) st.spent += cost;
    try { el.U.fire(id, tNow); } catch (e) { noteError('unlock.fire', e); return false; }
    el.lastStep = id;
    if (needed && el.isNew && typeof el.isNew.add === 'function') el.isNew.add(id);
    try { if (el.pendingCards && typeof el.pendingCards.delete === 'function') el.pendingCards.delete(id); } catch (e) { /* ignore */ }
    el.tips = [tipEn];
    el.tipUntil = 0;
    try {
      if (Array.isArray(el.momentLog)) {
        el.momentLog.push({ id: id, t: Math.round(tNow * 10) / 10, tip: tipEn, paid: Math.round(cost * 100) / 100, needed: needed });
      }
    } catch (e) { /* ignore */ }
    try { if (el.follow) el.follow.lastSwitch = Date.now(); } catch (e) { /* ignore */ }
    return true;
  }
  function tabCards(tab) {
    const el = api.el;
    const sim = el.sim;
    const Z = api.ZOOM || {};
    let stacking = false;
    let stageBuilt = false;
    try { stacking = !!(sim.stacking && sim.stacking()); } catch (e) { stacking = false; }
    try { stageBuilt = !!(sim.stageBuilt && sim.stageBuilt('stage')); } catch (e) { stageBuilt = false; }
    const stackCards = Z.stackingCards || [];
    const filterStack = function (arr) {
      const out = [];
      for (let i = 0; i < arr.length; i++) {
        const d = arr[i];
        const isStack = stackCards.indexOf(d) >= 0;
        if (!isStack) { out.push(d); continue; }
        if (!stacking) continue;
        if (d === 'foodCounters') {
          if (stageBuilt) continue;
        } else if (!stageBuilt) {
          continue;
        }
        out.push(d);
      }
      return out;
    };
    if (tab.build && sim.stageBuilt) {
      let built = false;
      try { built = !!sim.stageBuilt(tab.stage); } catch (e) { built = false; }
      if (!built) return filterStack([tab.build]);
      const rest = [];
      for (let i = 0; i < tab.slots.length; i++) if (tab.slots[i] !== tab.build) rest.push(tab.slots[i]);
      return filterStack(rest);
    }
    if (Z.stackingCards) return filterStack(tab.slots || []);
    const hasNext = !!(Z.tiers && Z.tiers[el.tier + 1]);
    let canMove = false;
    try { canMove = hasNext && typeof api.qu === 'function' && !!api.qu(); } catch (e) { canMove = false; }
    if (canMove && tab.slots.indexOf('moveUp') < 0) {
      return (tab.slots || []).map(function (r) { return r === 'unit' ? 'moveUp' : r; });
    }
    return (tab.slots || []).filter(function (r) { return r !== 'moveUp' || hasNext; });
  }
  function buildStageFor(id) {
    const map = api.ZOOM && api.ZOOM.buildIds;
    if (map) {
      for (const k in map) if (map[k] === id) return k;
    }
    if (id === 'extraBuild') return 'extra';
    if (id === 'foodBuild') return 'food';
    if (id === 'foodCounters') return 'stage';
    if (id === 'procBuild') return 'proc';
    if (id === 'crewBuild') return 'pax';
    return null;
  }
  function cardModelFor(id) {
    const el = api.el;
    const sim = el.sim;
    const Z = api.ZOOM || {};
    const T = el.T || {};
    const labels = T.labels || {};
    const cash = Math.max(0, +sim.state.cash || 0);
    const base = {
      id: id,
      kind: 'up',
      locked: false,
      lock: null,
      name: i18n.cardLabel(id, labels[id] || id),
      ben: '',
      lvText: '',
      lvp: null,
      now: '',
      next: '',
      unitText: '',
      cost: null,
      can: false,
      max: false,
      prog: null,
      priceText: '',
      isNew: false
    };
    try { base.isNew = !!(el.isNew && el.isNew.has && el.isNew.has(id)); } catch (e) { base.isNew = false; }
    const need = Z.cardNeeds && Z.cardNeeds[id];
    if (need) {
      let ok = true;
      try { ok = (sim.stageBuilt && need.stage) ? !!sim.stageBuilt(need.stage) : true; } catch (e) { ok = true; }
      if (!ok) {
        base.kind = 'lock';
        base.lock = 'need';
        base.locked = true;
        base.ben = i18n.needText(id, need.text || '');
        base.priceText = '未开放';
        return base;
      }
    }
    const reg = api.OCG && api.OCG.cards && api.OCG.cards[id];
    if (reg && typeof reg.model === 'function') {
      let m = null;
      try { m = reg.model(id); } catch (e) { m = null; }
      if (m) {
        if (m.kind === 'lock') {
          const cost = isNum(m.cost) ? m.cost : Infinity;
          base.kind = 'lock';
          base.lock = (m.pk === 'BUILD') ? 'build' : 'unlock';
          base.locked = true;
          base.ben = i18n.cardBen(id, m.ben || '');
          base.cost = isFinite(cost) ? cost : null;
          base.can = !!m.can;
          base.prog = isNum(m.prog) ? clamp(m.prog, 0, 1) : ((isFinite(cost) && cost > 0) ? clamp(cash / cost, 0, 1) : null);
          base.priceText = isFinite(cost) ? (((m.pk === 'BUILD') ? '建造 ' : '解锁 ') + money.formatMoney(cost)) : '未开放';
          return base;
        }
        if (m.kind === 'goal') {
          base.kind = 'lock';
          base.lock = 'goal';
          base.locked = true;
          base.ben = String(m.ben || '');
          base.prog = isNum(m.prog) ? clamp(m.prog, 0, 1) : null;
          base.priceText = String(m.price || '未开放');
          base.max = !!m.max;
          return base;
        }
        const lvRaw = m.lv || '';
        base.kind = 'up';
        base.lvText = i18n.levelWord(lvRaw, lvRaw);
        base.max = !!m.max;
        base.can = !!m.can;
        base.cost = isNum(m.cost) ? m.cost : null;
        base.priceText = base.max ? i18n.levelWord('BUILT', '已建成') : (isFinite(m.cost) ? money.formatMoney(m.cost) : '未开放');
        return base;
      }
    }
    if (typeof api._u === 'function' && api._u(id)) {
      let cost = Infinity;
      try { cost = api.Ku(id); } catch (e) { cost = Infinity; }
      base.kind = 'lock';
      base.lock = 'unlock';
      base.locked = true;
      base.ben = i18n.unlockCopy(id, (Z.unlockCopy && Z.unlockCopy[id]) || '');
      base.cost = isFinite(cost) ? cost : null;
      base.can = isFinite(cost) && cash >= cost;
      base.prog = (isFinite(cost) && cost > 0) ? clamp(cash / cost, 0, 1) : null;
      base.priceText = isFinite(cost) ? ('解锁 ' + money.formatMoney(cost)) : '未开放';
      return base;
    }
    const isUnit = typeof api.Yu === 'function' && api.Yu(id);
    const unit = isUnit ? (el.sel | 0) : 0;
    let lv = 1;
    let cost = Infinity;
    let info = null;
    try { lv = sim.level(id, unit); } catch (e) { lv = 1; }
    try { cost = sim.cost(id, unit); } catch (e) { cost = Infinity; }
    try { info = sim.cardInfo ? sim.cardInfo(id, unit) : null; } catch (e) { info = null; }
    const max = !isFinite(cost);
    base.kind = 'up';
    base.max = max;
    base.can = !max && cash >= cost;
    base.cost = max ? null : cost;
    base.priceText = max ? '已满级' : money.formatMoney(cost);
    if (info) {
      const hasTop = isNum(info.top) && !(lv > info.top);
      base.lvText = hasTop ? ('LV ' + lv + ' / ' + info.top) : (max ? ('LV ' + lv + ' · 已满') : ('LV ' + lv));
      base.lvp = hasTop ? clamp(lv / info.top, 0, 1) : null;
      base.now = String(info.nowText == null ? '' : info.nowText);
      base.next = max ? '' : String(info.nextText == null ? '' : info.nextText);
      const tierUnit = Z.cardUnitTier && Z.cardUnitTier[el.tier] && Z.cardUnitTier[el.tier][id];
      base.unitText = i18n.cardUnit(id, tierUnit || (Z.cardUnit && Z.cardUnit[id]) || '');
    } else {
      base.lvText = max ? ('LV ' + lv + ' · 已满') : ('LV ' + lv);
    }
    return base;
  }
  function currentTip() {
    const el = api.el;
    const tips = Array.isArray(el.tips) ? el.tips : [];
    for (let i = tips.length - 1; i >= 0; i--) {
      if (typeof tips[i] === 'string' && tips[i]) return { text: tips[i], fresh: false };
    }
    const moments = Array.isArray(el.moments) ? el.moments : [];
    for (let i = moments.length - 1; i >= 0; i--) {
      const m = moments[i];
      if (m && m.tip) return { text: m.tip, fresh: m.id === 'start' };
    }
    return { text: '', fresh: false };
  }
  function themeOf() {
    const el = api.el;
    const themes = (api.ZOOM && api.ZOOM.themes) || [];
    const name = el.T && el.T.name;
    for (let i = 0; i < themes.length; i++) {
      const t = themes[i];
      if (t && Array.isArray(t.venues) && t.venues.indexOf(name) >= 0) return t.name || 'EARTH';
    }
    return 'EARTH';
  }
  function relSnapshot() {
    if (!reliability) return null;
    try { return reliability.snapshot(); } catch (e) { noteError('rel.snapshot', e); return null; }
  }
  function labModel() {
    const s = relSnapshot();
    if (!s) return null;
    const T = relMod.TRACK;
    const feePct = relMod.percentText(T.feeFraction);
    const stepPct = relMod.percentText(T.step);
    const minPct = relMod.percentText(T.minRate);
    const max = s.cost == null;
    const costText = max ? null : money.formatMoney(s.cost);
    let priceText = '已满级';
    if (!max) priceText = s.can ? ('研发 ' + costText) : ('现金不足 · 研发 ' + costText);
    return {
      panel: panel,
      title: i18n.REL.TITLE,
      node: {
        id: 'reliability',
        name: i18n.REL.NAME,
        level: s.level,
        maxLevel: s.maxLevel,
        lvText: 'LV ' + s.level + ' / ' + s.maxLevel,
        lvp: clamp(s.level / Math.max(1, s.maxLevel), 0, 1),
        rateText: s.rateText,
        nextRateText: s.nextRateText,
        rateLine: i18n.REL.rateLine(s.rateText, s.nextRateText),
        desc: i18n.REL.desc(feePct, stepPct, minPct),
        protectLeft: s.protectLeft,
        protectText: i18n.REL.protectText(s.protectLeft),
        cost: s.cost,
        costText: costText,
        priceText: priceText,
        can: !!s.can,
        max: max
      },
      stats: {
        title: i18n.REL.STATS_TITLE,
        wins: s.wins,
        fails: s.fails,
        feesText: money.formatMoney(s.fees),
        rows: [
          { label: i18n.REL.ROW_WINS, value: String(s.wins) },
          { label: i18n.REL.ROW_FAILS, value: String(s.fails) },
          { label: i18n.REL.ROW_FEES, value: money.formatMoney(s.fees) }
        ]
      },
      notes: [
        i18n.REL.noteOnlineOnly(),
        i18n.REL.noteAssets(),
        i18n.REL.noteTip()
      ]
    };
  }
  function relStrip() {
    const s = relSnapshot();
    if (!s) return null;
    return {
      left: i18n.REL.rateLine(s.rateText, s.nextRateText),
      right: i18n.REL.protectShort(s.protectLeft),
      protected: s.protectLeft > 0
    };
  }
  function pollReliability() {
    if (!reliability) return;
    const s = relSnapshot();
    if (!s) return;
    const seq = s.lastFailSeq | 0;
    if (seq === lastFailSeen) return;
    lastFailSeen = seq;
    const lf = s.lastFail;
    if (!lf) return;
    toast = {
      seq: seq,
      fee: lf.fee,
      reason: lf.reason,
      text: i18n.REL.failText(lf.reason, money.formatMoney(-lf.fee)),
      remain: relMod.TRACK.toastMs / 1000
    };
    warnT = relMod.TRACK.shakeMs / 1000;
    dirty = true;
  }
  function researchAvailable() {
    return !!(research && typeof research.status === 'function');
  }
  function researchSnap() {
    if (!researchAvailable()) return null;
    try { return research.status(); } catch (e) { noteError('research.snap', e); return null; }
  }
  function researchSetMsg(text) {
    researchMsg = text ? { text: String(text), remain: RES_MSG_SEC } : null;
  }
  function pctText(v) {
    const n = Math.round((+v || 0) * 1000) / 1000;
    if (n === 0) return '0%';
    let s = String(Math.abs(n));
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return (n > 0 ? '+' : '-') + s + '%';
  }
  function pctTextR(v) {
    const n = +v || 0;
    if (!(n > 0)) return '0%';
    const a = Math.abs(n);
    const r = a < 10 ? Math.round(a * 100) / 100 : Math.round(a * 10) / 10;
    return (n > 0 ? '+' : '-') + String(r) + '%';
  }
  function rocketKmText(km) {
    const n = +km || 0;
    if (!(n > 0)) return '0 KM';
    function one(v) {
      const r = Math.round(v * 10) / 10;
      return r % 1 === 0 ? ((r | 0) + '.0') : String(r);
    }
    if (n < 10) return one(n) + ' KM';
    if (n < 1000) return Math.round(n) + ' KM';
    if (n < 1e6) { const v = n / 1000; return (v < 10 ? one(v) : String(Math.round(v))) + 'K KM'; }
    if (n < 1e9) { const v = n / 1e6; return (v < 10 ? one(v) : String(Math.round(v))) + 'M KM'; }
    return one(n / 1e9) + 'B KM';
  }
  function resItemRow(id, snap) {
    const s = snap || researchSnap();
    if (!s) return null;
    const lists = [s.items, s.rocketItems];
    for (let li = 0; li < lists.length; li++) {
      const arr = lists[li];
      if (!Array.isArray(arr)) continue;
      for (let i = 0; i < arr.length; i++) if (arr[i] && arr[i].id === id) return arr[i];
    }
    return null;
  }
  function resRocketsInfo() {
    if (!researchRockets) return null;
    let info = null;
    try { info = researchRockets(); } catch (e) { noteError('research.rockets', e); return null; }
    if (!info || !Array.isArray(info.list)) return null;
    return info;
  }
  function resMkOfLevel(row, level) {
    if (!row || !(row.mkEvery > 0)) return level | 0;
    return Math.min(row.mkMax || 5, 1 + Math.floor((level | 0) / row.mkEvery));
  }
  function resTabIds(snap) {
    const avail = [];
    if (snap && Array.isArray(snap.tabs)) {
      for (let i = 0; i < snap.tabs.length; i++) if (snap.tabs[i] && snap.tabs[i].id) avail.push(String(snap.tabs[i].id));
    }
    const out = [];
    for (let i = 0; i < RES_TAB_ORDER.length; i++) {
      if (!avail.length || avail.indexOf(RES_TAB_ORDER[i]) >= 0) out.push(RES_TAB_ORDER[i]);
    }
    return out;
  }
  function resTabIdsWithRel(snap) {
    const ids = resTabIds(snap);
    if (reliability) ids.push('reliability');
    return ids;
  }
  function resEffectiveTab(snap) {
    const ids = resTabIds(snap);
    if (labTab === 'reliability') return reliability ? 'reliability' : (ids.length ? ids[0] : 'reliability');
    if (snap && ids.length) return ids.indexOf(labTab) >= 0 ? labTab : ids[0];
    return reliability ? 'reliability' : 'general';
  }
  function resTabsModel(snap, activeId) {
    const R = i18n.RESEARCH;
    const ids = resTabIdsWithRel(snap);
    const out = [];
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      out.push({ id: id, label: R.TAB_LABELS[id] || '其他', active: id === activeId, rect: null });
    }
    return out;
  }
  function resItemName(id, snap) {
    const s = snap || researchSnap();
    const row = resItemRow(id, s);
    if (row) {
      if (row.rocket) {
        const R = i18n.RESEARCH;
        const partName = R.rocketPartName(row.part);
        const info = resRocketsInfo();
        const curId = info && info.currentId ? info.currentId : '';
        if (!curId || row.rocket === curId) return partName;
        let idx = -1;
        if (info) for (let i = 0; i < info.list.length; i++) if (info.list[i] && info.list[i].id === row.rocket) { idx = i; break; }
        return R.rocketName(row.rocket, idx >= 0 ? idx + 1 : 1) + ' · ' + partName;
      }
      const mapped = i18n.RESEARCH.ITEM_NAMES[id];
      if (mapped) return mapped;
    }
    return i18n.RESEARCH.itemName(id, '');
  }
  function resStartMsg(id, level, snap) {
    const R = i18n.RESEARCH;
    const row = resItemRow(id, snap);
    const name = resItemName(id, snap);
    if (row && row.rocket) return R.MSG_ROCKET_START(name, resMkOfLevel(row, level));
    return R.MSG_START(name, level | 0);
  }
  function resDoneMsg(id, level, gems, snap, kind) {
    const R = i18n.RESEARCH;
    const row = resItemRow(id, snap);
    const name = resItemName(id, snap);
    if (row && row.rocket) {
      const mk = resMkOfLevel(row, level);
      if (kind === 'free') return R.MSG_ROCKET_DONE_FREE(name, mk);
      if (kind === 'ad') return R.MSG_ROCKET_AD_DONE(name, mk);
      return R.MSG_ROCKET_DONE(name, mk, gems | 0);
    }
    if (kind === 'free') return R.MSG_DONE_FREE(name);
    if (kind === 'ad') return R.MSG_AD_DONE(name, level | 0);
    return R.MSG_DONE(name, level | 0, gems | 0);
  }
  function resPushOp(op) {
    stats.researchOps.push(op);
    if (stats.researchOps.length > 40) stats.researchOps.shift();
    if (onResearch) { try { onResearch(op); } catch (e) { noteError('onResearch', e); } }
  }
  function requestResearchAd(slot) {
    const placement = (research && research.placementAd) || 'research_ad';
    const reject = function (reason) {
      resPushOp({ kind: 'resAdCut', ok: false, reason: reason, placement: placement, rewarded: false, completed: false, secCut: 0, level: null, slot: slot });
      return { ok: false, reason: reason };
    };
    if (!researchAvailable()) return reject('no-service');
    if (researchBusy) return reject('busy');
    const sn = researchSnap();
    const sl = sn && sn.slots ? sn.slots[slot] : null;
    if (!sl || !sl.run) { researchSetMsg(i18n.RESEARCH.MSG_FAIL); dirty = true; return reject('no-run'); }
    if (researchAdInfo) {
      let info = null;
      try { info = researchAdInfo(); } catch (e) { info = null; }
      if (info && isNum(info.left) && (info.left | 0) <= 0) { researchSetMsg(i18n.RESEARCH.MSG_AD_CAP); dirty = true; return reject('cap'); }
    }
    if (!researchAd) { researchSetMsg(i18n.RESEARCH.MSG_AD_FAIL); dirty = true; return reject('no-ad'); }
    const runId = sl.run.id;
    const from = sl.run.from | 0;
    researchBusy = true;
    researchMsg = null;
    resSkipArm = null;
    dirty = true;
    let p = null;
    try { p = researchAd(placement); } catch (e) {
      researchBusy = false;
      researchSetMsg(i18n.RESEARCH.MSG_AD_FAIL);
      noteError('research.ad', e);
      return reject('error');
    }
    Promise.resolve(p).then(function (r) {
      researchBusy = false;
      const rewarded = !!(r && r.rewarded);
      let rr = null;
      if (rewarded) {
        const sn2 = researchSnap();
        const sl2 = sn2 && sn2.slots ? sn2.slots[slot] : null;
        if (sl2 && sl2.run && sl2.run.id === runId && (sl2.run.from | 0) === from) {
          try { rr = research.adCut(slot); } catch (e) { noteError('research.adCut', e); rr = null; }
        } else {
          rr = { ok: false, reason: 'run-changed' };
        }
      }
      if (rr && rr.ok) {
        resSelSlot = slot;
        if (rr.completed) researchSetMsg(resDoneMsg(rr.id, rr.level | 0, 0, sn, 'ad'));
        else researchSetMsg(i18n.RESEARCH.MSG_AD_CUT(Math.max(1, Math.round((rr.secCut | 0) / 60))));
      } else if (!rewarded) {
        const why = r && r.reason;
        if (why === 'capped' || why === 'cap') researchSetMsg(i18n.RESEARCH.MSG_AD_CAP);
        else if (why === 'closed' || why === 'interrupted') researchSetMsg(i18n.RESEARCH.MSG_AD_SKIP);
        else researchSetMsg(i18n.RESEARCH.MSG_AD_FAIL);
      } else if (rr && rr.reason === 'run-changed') {
        researchSetMsg(i18n.RESEARCH.MSG_AD_CHANGED);
      } else {
        researchSetMsg(i18n.RESEARCH.MSG_AD_FAIL);
      }
      const out = {
        kind: 'resAdCut', ok: !!(rr && rr.ok), reason: (rr && rr.reason) || (r && r.reason) || null,
        placement: placement, rewarded: rewarded,
        completed: !!(rr && rr.ok && rr.completed), secCut: rr && rr.ok ? (rr.secCut | 0) : 0,
        level: rr && rr.ok && rr.completed ? (rr.level | 0) : null, slot: slot
      };
      resPushOp(out);
      dirty = true;
      try { draw(true); } catch (e) { noteError('draw.resAd', e); }
    }, function (e) {
      researchBusy = false;
      researchSetMsg(i18n.RESEARCH.MSG_AD_FAIL);
      resPushOp({ kind: 'resAdCut', ok: false, reason: 'rejected', placement: placement, rewarded: false, completed: false, secCut: 0, level: null, slot: slot });
      dirty = true;
      noteError('research.adReject', e);
      try { draw(true); } catch (e2) { noteError('draw.resAd', e2); }
    });
    return { ok: true, pending: true };
  }
  function researchModel(snap, activeId, cash, gems) {
    const s = snap || researchSnap();
    if (!s) return null;
    const R = i18n.RESEARCH;
    const adCutMin = Math.max(1, Math.round((+s.adCutSec || 1800) / 60));
    let adInfo = null;
    if (researchAdInfo) { try { adInfo = researchAdInfo(); } catch (e) { adInfo = null; } }
    const adKnown = !!(adInfo && isNum(adInfo.left) && adInfo.left >= 0);
    const adLeft = adKnown ? Math.max(0, adInfo.left | 0) : -1;
    const adPerDay = adInfo && isNum(adInfo.perDay) ? Math.max(0, adInfo.perDay | 0) : 0;
    const busy = !!researchBusy;
    const slotsSrc = Array.isArray(s.slots) ? s.slots : [];
    let sel = 0;
    if (resSelSlot != null && resSelSlot >= 0 && resSelSlot < slotsSrc.length) sel = resSelSlot | 0;
    else {
      for (let i = 0; i < slotsSrc.length; i++) if (slotsSrc[i] && slotsSrc[i].run) { sel = i; break; }
    }
    const nowS = Date.now() / 1000;
    const armedOn = !!(resSkipArm && nowS < resSkipArm.until);
    if (resSkipArm && !armedOn) resSkipArm = null;
    const slots = [];
    for (let i = 0; i < slotsSrc.length; i++) {
      const sl = slotsSrc[i] || {};
      const run = sl.run || null;
      const open = !!sl.open;
      const locked = !open;
      const remain = run ? Math.max(0, +run.remainingSec || 0) : 0;
      const prog = run ? clamp(+run.progress || 0, 0, 1) : 0;
      const unlockGems = Math.max(0, sl.unlockGems | 0);
      let subText = R.SLOT_EMPTY;
      if (locked) subText = R.SLOT_LOCK_GEMS(unlockGems);
      else if (run) subText = R.clock(remain);
      slots.push({
        index: i, num: i + 1, open: open, locked: locked, selected: i === sel,
        state: locked ? 'locked' : (run ? 'running' : 'idle'),
        remainingSec: remain, durationSec: run ? (+run.durationSec || 0) : 0, progress: prog,
        runId: run ? run.id : null, runName: run ? resItemName(run.id, s) : '',
        from: run ? (run.from | 0) : 0, to: run ? (run.level | 0) : 0,
        level: run ? (run.level | 0) : 0,
        unlockGems: unlockGems, skipGems: run && sl.skipGems != null ? (sl.skipGems | 0) : null,
        subText: subText,
        rect: null
      });
    }
    const selSl = slots[sel] || null;
    let detail = null;
    if (!selSl) {
      detail = { kind: 'idle', slot: sel, num: sel + 1, title: R.DETAIL_EMPTY_TITLE(sel + 1), hint: R.DETAIL_EMPTY_HINT, rect: null };
    } else if (selSl.locked) {
      const first = s.firstLocked != null ? (s.firstLocked | 0) : -1;
      const isFirst = first === sel || first < 0;
      const canPay = gems >= selSl.unlockGems;
      detail = {
        kind: 'locked', slot: sel, num: sel + 1,
        title: R.DETAIL_LOCK_TITLE(sel + 1),
        hint: R.DETAIL_LOCK_HINT,
        unlockGems: selSl.unlockGems,
        unlockLabel: isFirst ? R.UNLOCK_BTN(selSl.unlockGems) : R.UNLOCK_FIRST(Math.max(0, first) + 1),
        unlockOn: isFirst && canPay,
        unlockFirst: first,
        unlockRect: null, rect: null
      };
    } else if (selSl.state === 'running') {
      const runRow = resItemRow(selSl.runId, s);
      const runLv = (runRow && runRow.rocket)
        ? R.ROCKET_MK_ARROW(resMkOfLevel(runRow, selSl.from), resMkOfLevel(runRow, selSl.to))
        : R.LV_ARROW(selSl.from, selSl.to);
      const finishGems = selSl.skipGems == null ? 0 : selSl.skipGems;
      const canPay = gems >= finishGems;
      const isArmed = armedOn && resSkipArm && resSkipArm.slot === sel;
      const adOn = !busy && adLeft !== 0;
      const finishLabel = isArmed ? R.DETAIL_FINISH_ARMED : R.DETAIL_FINISH(finishGems);
      detail = {
        kind: 'running', slot: sel, num: sel + 1,
        name: selSl.runName, from: selSl.from, to: selSl.to,
        lvText: runLv,
        timerText: R.DETAIL_TIMER(R.clock(selSl.remainingSec), Math.round(selSl.progress * 100)),
        remainingSec: selSl.remainingSec, progress: selSl.progress,
        adLabel: busy ? R.DETAIL_AD_BUSY : (adLeft === 0 ? R.DETAIL_AD_FULL : R.DETAIL_AD(adCutMin)),
        adSub: adLeft === 0 ? '' : (adKnown ? R.DETAIL_AD_SUB(adLeft, adPerDay) : ''),
        adOn: adOn, adTappable: adOn, adBusy: busy,
        finishLabel: finishLabel, finishGems: finishGems, finishOn: canPay || !!isArmed,
        finishArmed: !!isArmed, finishTappable: true,
        adRect: null, finishRect: null, rect: null
      };
    } else {
      detail = { kind: 'idle', slot: sel, num: sel + 1, title: R.DETAIL_EMPTY_TITLE(sel + 1), hint: R.DETAIL_EMPTY_HINT, rect: null };
    }
    let rocketM = null;
    let rocketSelId = '';
    const rkInfo = activeId === 'rocket' ? resRocketsInfo() : null;
    if (rkInfo && rkInfo.list.length) {
      const list = rkInfo.list;
      let selIdx = -1;
      if (resRocket) { for (let i = 0; i < list.length; i++) if (list[i] && list[i].id === resRocket) { selIdx = i; break; } }
      if (selIdx < 0 && rkInfo.currentId) { for (let i = 0; i < list.length; i++) if (list[i] && list[i].id === rkInfo.currentId) { selIdx = i; break; } }
      if (selIdx < 0) selIdx = 0;
      const rk = list[selIdx] || {};
      const startKm = +rkInfo.startKm > 0 ? +rkInfo.startKm : 40;
      const mult = rkInfo.hBy && +rkInfo.hBy[rk.id] > 0 ? +rkInfo.hBy[rk.id] : ((+rk.km || 0) > 0 ? (+rk.km / startKm) : 1);
      const rangeKm = startKm * mult;
      const kmTxt = rocketKmText(rangeKm);
      const cur = !!rk.current;
      const unl = !!rk.unlocked;
      const dots = [];
      for (let i = 0; i < list.length; i++) {
        const d = list[i] || {};
        dots.push({ index: i, id: String(d.id || ''), unlocked: !!d.unlocked, current: !!d.current, selected: i === selIdx, rect: null });
      }
      rocketM = {
        selectedId: String(rk.id || ''),
        index: selIdx, total: list.length,
        name: R.rocketName(rk.id, selIdx + 1),
        status: cur ? 'current' : (unl ? 'available' : 'locked'),
        statusText: cur ? R.ROCKET_FLYING : (unl ? R.ROCKET_FLY : R.ROCKET_LOCKED),
        flyLabel: cur ? R.ROCKET_FLYING : (unl ? R.ROCKET_FLY : R.ROCKET_LOCKED),
        unlocked: unl, current: cur, canFly: unl && !cur,
        rangeKm: Math.round(rangeKm * 100) / 100,
        rangeText: cur ? R.ROCKET_RANGE_CURRENT(kmTxt) : (unl ? R.ROCKET_RANGE_READY(kmTxt) : R.ROCKET_RANGE_LOCKED(kmTxt)),
        hint: cur ? R.ROCKET_HINT_CURRENT : (unl ? R.ROCKET_HINT_READY : R.ROCKET_HINT_LOCKED),
        dots: dots,
        prevOn: selIdx > 0, nextOn: selIdx < list.length - 1,
        rect: null, prevRect: null, nextRect: null, flyRect: null
      };
      rocketSelId = rocketM.selectedId;
    }
    const rows = [];
    const items = (activeId === 'rocket') ? [] : (Array.isArray(s.items) ? s.items : []);
    function addResRow(it) {
      const id = String(it.id);
      const lv = it.level | 0;
      const mx = Math.max(1, it.maxLevel | 0);
      const maxed = !!it.maxed || lv >= mx;
      const running = !!it.running;
      const isRk = !!it.rocket;
      const name = isRk ? resItemName(id, s) : R.itemName(id, '');
      const stat = isRk ? R.ROCKET_STAT : R.itemStat(id, '');
      const mk = isRk ? Math.max(1, Math.min(5, (it.mk | 0) || 1)) : 0;
      const mkMax = isRk ? Math.max(mk, (it.mkMax | 0) || 5) : 0;
      let lvText = '';
      let effectText = '';
      if (isRk) {
        const curTxt = pctTextR(it.effectPct);
        const nextTxt = it.nextEffectPct == null ? null : pctTextR(it.nextEffectPct);
        lvText = maxed ? R.ROCKET_MK_MAX(mk, mkMax) : R.ROCKET_MK_ARROW(mk, Math.min(mkMax, mk + 1));
        effectText = (maxed || nextTxt == null) ? R.ROCKET_EFFECT_MAX(curTxt) : R.ROCKET_EFFECT(curTxt, nextTxt);
      } else {
        const curTxt = pctText(it.effectPct);
        const nextTxt = it.nextEffectPct == null ? null : pctText(it.nextEffectPct);
        lvText = R.LV(lv, mx);
        effectText = (maxed || nextTxt == null) ? R.EFFECT_MAX(stat, curTxt) : R.EFFECT(stat, curTxt, nextTxt);
      }
      const cost = isNum(it.cost) ? +it.cost : null;
      const durSec = isNum(it.durationSec) ? Math.max(0, +it.durationSec) : 0;
      const durText = R.dur(durSec);
      const costText = cost == null ? '' : money.formatMoney(cost);
      let line3 = '';
      let btn = R.BTN_MAXED;
      let on = false;
      let tappable = false;
      let disabled = true;
      let affordable = false;
      if (maxed) {
        line3 = '';
      } else if (running) {
        btn = R.BTN_RUNNING;
        line3 = R.LINE_RUNNING(R.clock(it.remainingSec || 0));
      } else if (cost === 0) {
        affordable = true;
        btn = R.BTN_FREE; on = true; tappable = true; disabled = false;
        line3 = R.COST_FREE_LINE(durText);
      } else if (cost != null) {
        affordable = cash >= cost;
        if (affordable) { btn = R.BTN_RESEARCH(costText); on = true; tappable = true; disabled = false; }
        else { btn = R.BTN_POOR; on = false; tappable = true; disabled = true; }
        line3 = R.COST_LINE(costText, durText);
      }
      let tag = '';
      let tagKind = '';
      let pips = null;
      if (isRk) {
        if (!maxed) {
          if (it.best) { tag = R.TAG_BEST; tagKind = 'best'; }
          else if (it.gainMult != null && +it.gainMult >= 1.3) { tag = R.TAG_GAIN; tagKind = 'gain'; }
          else if (it.costMult != null && +it.costMult <= 0.8) { tag = R.TAG_SALE; tagKind = 'sale'; }
        }
        pips = [];
        for (let pi = 0; pi < mkMax; pi++) pips.push(pi < mk);
      }
      rows.push({
        id: id, name: name, stat: stat, level: lv, maxLevel: mx,
        lvText: lvText, maxed: maxed, running: running,
        effectText: effectText, cost: cost, costText: costText, durSec: durSec, durText: durText,
        line3: line3, btn: btn, on: on, tappable: tappable, disabled: disabled, affordable: affordable,
        isRocket: isRk, rocket: isRk ? String(it.rocket) : '', part: isRk ? String(it.part || '') : '',
        mk: mk, mkMax: mkMax, pips: pips, tag: tag, tagKind: tagKind,
        rect: null, btnRect: null
      });
    }
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it || it.tab !== activeId) continue;
      addResRow(it);
    }
    if (activeId === 'rocket' && rocketM && rocketM.unlocked) {
      const ritems = Array.isArray(s.rocketItems) ? s.rocketItems : [];
      for (let pi = 0; pi < RES_PART_ORDER.length; pi++) {
        const part = RES_PART_ORDER[pi];
        let found = null;
        for (let i = 0; i < ritems.length; i++) {
          const r = ritems[i];
          if (r && r.rocket === rocketSelId && r.part === part) { found = r; break; }
        }
        if (found) addResRow(found);
      }
    }
    let confirmM = null;
    if (resConfirm) {
      const cSlot = resConfirm.slot | 0;
      const cSl = slots[cSlot];
      if (cSl && cSl.locked) {
        confirmM = {
          slot: cSlot, num: cSlot + 1, gems: cSl.unlockGems,
          title: R.CONFIRM_TITLE(cSlot + 1),
          text: R.CONFIRM_TEXT(cSl.unlockGems),
          okLabel: R.CONFIRM_OK(cSl.unlockGems),
          cancelLabel: R.CONFIRM_CANCEL,
          boxRect: null, okRect: null, cancelRect: null
        };
      } else {
        resConfirm = null;
      }
    }
    return {
      title: R.TITLE,
      tab: activeId,
      tabs: resTabsModel(s, activeId),
      gems: gems | 0, gemsText: String(gems | 0), gemsLabel: R.GEMS_LABEL,
      slots: slots, selected: sel, detail: detail, rows: rows, rocket: rocketM,
      adCutMin: adCutMin, adLeft: adLeft, adPerDay: adPerDay, busy: busy,
      footNote: R.FOOT_NOTE(adCutMin),
      msg: researchMsg ? researchMsg.text : '',
      hasMsg: !!researchMsg,
      confirm: confirmM,
      armed: armedOn,
      rect: null, backRect: null, gemsRect: null
    };
  }
  function orbitSnap() {
    if (!orbit) return null;
    try { return { status: orbit.status(), state: orbit.state() }; } catch (e) { noteError('orbit.snap', e); return null; }
  }
  function requestOrbitDouble() {
    if (!orbit) return { ok: false, reason: 'no-service' };
    if (orbitAdBusy) return { ok: false, reason: 'busy' };
    let st = null;
    try { st = orbit.status(); } catch (e) { st = null; }
    if (!st || !st.daily || !st.daily.done) return { ok: false, reason: 'not_done' };
    if (st.daily.doubled) return { ok: false, reason: 'already' };
    if (!orbitAd) {
      orbitAdMsg = { text: i18n.ORBIT.AD_UNAVAILABLE, remain: ORBIT_MSG_SEC };
      return { ok: false, reason: 'no-ad' };
    }
    orbitAdBusy = true;
    orbitAdMsg = null;
    dirty = true;
    let p = null;
    try { p = orbitAd(); } catch (e) { orbitAdBusy = false; noteError('orbit.ad', e); return { ok: false, reason: 'error' }; }
    Promise.resolve(p).then(function (r) {
      orbitAdBusy = false;
      let res = null;
      if (r && r.rewarded) {
        try { res = orbit.doubleDaily(); } catch (e) { noteError('orbit.double', e); res = { ok: false, reason: 'error' }; }
        if (res && res.ok) {
          stats.orbitDoubles++;
          orbitAdMsg = { text: i18n.ORBIT.DOUBLE_OK(res.extra | 0), remain: ORBIT_MSG_SEC };
          if (onOrbit) { try { onOrbit({ kind: 'orbitDouble', ok: true, extra: res.extra, points: res.points }); } catch (e) { noteError('onOrbit', e); } }
        } else {
          orbitAdMsg = { text: i18n.ORBIT.DOUBLE_FAIL((res && res.reason) || 'error'), remain: ORBIT_MSG_SEC };
        }
      } else {
        orbitAdMsg = { text: i18n.ORBIT.AD_SKIPPED, remain: ORBIT_MSG_SEC };
      }
      orbitAdLast = {
        rewarded: !!(r && r.rewarded), reason: (r && r.reason) || null, adStatus: (r && r.status) || null,
        ok: !!(res && res.ok), extra: res && res.ok ? (res.extra | 0) : 0, points: res && res.ok ? (res.points | 0) : null
      };
      stats.orbitOps.push({ kind: 'orbitDouble', ok: !!(res && res.ok), reason: orbitAdLast.reason, phase: 'ad' });
      if (stats.orbitOps.length > 30) stats.orbitOps.shift();
      dirty = true;
      try { draw(true); } catch (e) { noteError('draw.orbitAd', e); }
    }, function (e) {
      orbitAdBusy = false;
      orbitAdMsg = { text: i18n.ORBIT.AD_SKIPPED, remain: ORBIT_MSG_SEC };
      orbitAdLast = { rewarded: false, reason: 'rejected', adStatus: null, ok: false, extra: 0, points: null };
      dirty = true;
      noteError('orbit.adReject', e);
      try { draw(true); } catch (e2) { noteError('draw.orbitAd', e2); }
    });
    return { ok: true, pending: true };
  }
  function orbitModel() {
    const sn = orbitSnap();
    if (!sn) return null;
    const s = sn.status || {};
    const st = sn.state || {};
    const d = s.daily || {};
    const R = s.reward || {};
    const cur = s.current | 0;
    const total = s.total | 0;
    const solvedList = s.solved || [];
    const skippedList = s.skipped || [];
    const dailyFirst = R.dailyFirst | 0;
    const dailyExtra = R.dailyDoubleExtra | 0;
    const levels = [];
    for (let i = 0; i < total; i++) {
      const solved = solvedList.indexOf(i) >= 0;
      const skipped = !solved && skippedList.indexOf(i) >= 0;
      const locked = i > cur;
      levels.push({
        index: i, label: String(i + 1),
        status: solved ? 'solved' : (locked ? 'locked' : (skipped ? 'skipped' : 'open')),
        current: i === cur, solved: solved, skipped: skipped, locked: locked,
        rect: null
      });
    }
    const dailyDone = !!d.done;
    const dailyDoubled = dailyDone && !!d.doubled;
    const dailyCanDouble = dailyDone && !dailyDoubled;
    const dailyDesc = dailyDoubled ? i18n.ORBIT.DAILY_DOUBLED(dailyFirst, dailyExtra)
      : (dailyDone ? i18n.ORBIT.DAILY_DONE(dailyFirst) : i18n.ORBIT.DAILY_DESC(dailyFirst));
    let dailyBtn = i18n.ORBIT.DAILY_START;
    let dailyBtnKind = 'orbitDailyStart';
    if (dailyDone) {
      if (dailyCanDouble) { dailyBtn = i18n.ORBIT.DAILY_DOUBLE(dailyExtra); dailyBtnKind = 'orbitDouble'; }
      else { dailyBtn = i18n.ORBIT.DAILY_DOUBLED_BTN; dailyBtnKind = 'none'; }
    }
    const model = {
      title: i18n.ORBIT.TITLE,
      points: s.points | 0,
      pointsText: String(s.points | 0),
      view: (st && st.active) ? 'play' : 'select',
      dailyPending: !dailyDone,
      daily: {
        key: d.date || s.todayKey || '',
        done: dailyDone, doubled: dailyDoubled, canDouble: dailyCanDouble,
        reward: dailyFirst, extra: dailyExtra,
        title: i18n.ORBIT.DAILY_TITLE, desc: dailyDesc, btn: dailyBtn, btnKind: dailyBtnKind
      },
      levelsTitle: i18n.ORBIT.LEVELS_TITLE,
      levelsProgress: i18n.ORBIT.LEVELS_PROGRESS(s.solvedCount | 0, total),
      levels: levels,
      hint: orbitHint ? { x: orbitHint.x, y: orbitHint.y, text: i18n.ORBIT.HINT_LINE(orbitHint.x, orbitHint.y) } : null,
      adBusy: orbitAdBusy,
      adMsg: orbitAdMsg ? orbitAdMsg.text : '',
      status: {
        points: s.points | 0, current: cur, solvedCount: s.solvedCount | 0, total: total,
        solved: solvedList.slice(), skipped: skippedList.slice(),
        daily: { key: d.date || '', done: dailyDone, doubled: dailyDoubled, canDouble: dailyCanDouble }
      },
      play: null,
      rect: null, backRect: null, listRect: null, closeRect: null, dailyBtnRect: null,
      levelsRects: null, boardRect: null, cellRects: null, ctrlRect: null, ctrlRects: null, resultRects: null
    };
    if (!st || !st.active) return model;
    const linked = !!st.linked;
    const isDaily = st.mode === 'daily';
    const idx = st.index | 0;
    const canNext = !isDaily && (idx + 1) <= cur && (idx + 1) < total;
    const controls = [];
    const resultButtons = [];
    let resultText = '';
    if (!linked) {
      controls.push({ id: 'orbitReset', label: i18n.ORBIT.BTN_RESET, on: true, rect: null });
      controls.push({ id: 'orbitUndo', label: i18n.ORBIT.BTN_UNDO, on: !!st.canUndo, rect: null });
      controls.push({ id: 'orbitHint', label: i18n.ORBIT.BTN_HINT, on: true, rect: null });
      if (!isDaily) controls.push({ id: 'orbitSkip', label: i18n.ORBIT.BTN_SKIP, on: true, rect: null });
    } else if (isDaily) {
      resultText = i18n.ORBIT.RESULT_DAILY(st.rewarded | 0);
      if (dailyDoubled) resultText += ' · ' + i18n.ORBIT.DOUBLED_TAG(dailyExtra);
      if (dailyCanDouble) resultButtons.push({ id: 'orbitDouble', label: orbitAdBusy ? i18n.ORBIT.AD_BUSY : i18n.ORBIT.DAILY_DOUBLE(dailyExtra), on: !orbitAdBusy, rect: null });
      resultButtons.push({ id: 'orbitList', label: i18n.ORBIT.LIST_BTN, on: true, rect: null });
    } else {
      resultText = i18n.ORBIT.RESULT_LEVEL(st.rewarded | 0);
      if (canNext) resultButtons.push({ id: 'orbitNext', label: i18n.ORBIT.BTN_NEXT, on: true, rect: null });
      resultButtons.push({ id: 'orbitList', label: i18n.ORBIT.LIST_BTN, on: true, rect: null });
    }
    const statusLeft = (!linked && orbitHint) ? i18n.ORBIT.HINT_LINE(orbitHint.x, orbitHint.y)
      : (isDaily ? i18n.ORBIT.STATUS_MOVES_DAILY(st.moves | 0) : i18n.ORBIT.STATUS_MOVES(st.moves | 0, st.par | 0));
    model.play = {
      mode: st.mode, index: idx, dateKey: st.dateKey || '',
      titleText: isDaily ? i18n.ORBIT.DAILY_PLAY_TITLE(st.dateKey || '') : i18n.ORBIT.LEVEL_TITLE(idx + 1),
      w: st.w | 0, h: st.h | 0, ex: st.ex | 0, ey: st.ey | 0, ed: st.ed | 0, rx: st.rx | 0, ry: st.ry | 0,
      cells: st.cells || [], rots: st.rots || [], beam: st.beam || [],
      linked: linked, reason: st.reason || null,
      moves: st.moves | 0, par: st.par | 0, canUndo: !!st.canUndo,
      solved: !!st.solved, rewarded: st.rewarded | 0,
      statusLeft: statusLeft,
      statusRight: linked ? i18n.ORBIT.LINKED : i18n.ORBIT.UNLINKED,
      controls: controls, resultText: resultText, resultButtons: resultButtons
    };
    return model;
  }
  function atriumSnap() {
    if (!atrium) return null;
    try { return { status: atrium.status(), state: atrium.state() }; } catch (e) { noteError('atrium.snap', e); return null; }
  }
  function atriumSetMsg(text) {
    atriumMsg = text ? { text: String(text), remain: ORBIT_MSG_SEC } : null;
  }
  function atriumModel() {
    const sn = atriumSnap();
    if (!sn) return null;
    const s = sn.status || {};
    const slots = s.slots || [];
    const items = s.items || [];
    const themes = s.themes || [];
    let slot = null;
    for (let i = 0; i < slots.length; i++) if (slots[i].id === atriumSlot) slot = slots[i];
    if (!slot && slots.length) { slot = slots[0]; atriumSlot = slot.id; }
    const slotId = slot ? slot.id : '';
    const slotItems = [];
    if (slot) {
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it.kind !== slot.kind) continue;
        let btn = '', op = 'locked', on = false;
        if (it.placedSlot === slotId) { btn = i18n.ATRIUM.BTN_PLACED; op = 'placed'; }
        else if (it.owned) { btn = i18n.ATRIUM.BTN_PLACE; op = 'place'; on = true; }
        else if (it.cost > 0) { btn = it.affordable ? i18n.ATRIUM.BTN_BUY(it.cost) : i18n.ATRIUM.BTN_SHORT; op = 'buy'; on = !!it.affordable; }
        else { btn = i18n.ATRIUM.BTN_MILESTONE; op = 'locked'; }
        const desc = (it.themeName ? it.themeName + ' · ' : '') + it.desc + (it.cost > 0 ? ' · ' + i18n.ATRIUM.DESC_COST(it.cost) : '');
        slotItems.push({
          id: it.id, name: it.name, desc: it.desc, descLine: desc, themeName: it.themeName,
          cost: it.cost | 0, owned: !!it.owned, placedSlot: it.placedSlot || '',
          affordable: !!it.affordable, needPoints: it.needPoints | 0,
          btn: btn, op: op, on: on, tappable: (op === 'place' || op === 'buy'), rect: null, btnRect: null
        });
      }
    }
    let curItem = null;
    if (slot && slot.itemId) {
      for (let i = 0; i < items.length; i++) if (items[i].id === slot.itemId) curItem = items[i];
    }
    const themeParts = [];
    for (let i = 0; i < themes.length; i++) {
      themeParts.push(themes[i].name + ' ' + (themes[i].owned | 0) + '/' + (themes[i].total | 0) + (themes[i].complete ? ' 已集齐' : ''));
    }
    const outSlots = [];
    for (let i = 0; i < slots.length; i++) {
      const sl = slots[i];
      outSlots.push({ id: sl.id, label: sl.label, kindName: sl.kindName, itemId: sl.itemId || '', active: sl.id === slotId, rect: null });
    }
    return {
      title: i18n.ATRIUM.TITLE,
      points: s.points | 0,
      pointsText: String(s.points | 0),
      slotId: slotId,
      slots: outSlots,
      currentText: curItem ? i18n.ATRIUM.SLOT_CUR(curItem.name) : i18n.ATRIUM.SLOT_CUR_NONE,
      canClear: !!(slot && slot.itemId),
      clearText: i18n.ATRIUM.CLEAR,
      rows: slotItems,
      titleLine: s.title ? i18n.ATRIUM.TITLE_LINE(s.title) : i18n.ATRIUM.TITLE_LINE_NONE,
      hasTitle: !!s.title,
      collectText: i18n.ATRIUM.COLLECT(s.ownedCount | 0, s.totalItems | 0),
      themesLine: themeParts.join(' · '),
      footNote: i18n.ATRIUM.FOOT_NOTE,
      msg: atriumMsg ? atriumMsg.text : '',
      hasMsg: !!atriumMsg,
      status: {
        points: s.points | 0, ownedCount: s.ownedCount | 0, placedCount: s.placedCount | 0,
        placed: JSON.parse(JSON.stringify(s.placed || {})),
        titles: (s.titles || []).slice(), title: s.title || '',
        progress: { launches: (s.progress && s.progress.launches) | 0, solved: (s.progress && s.progress.solved) | 0 }
      },
      rect: null, backRect: null, clearRect: null, tabRects: []
    };
  }
  function recoverySnap() {
    if (!recovery) return null;
    try { return { status: recovery.status(), state: recovery.state() }; } catch (e) { noteError('recovery.snap', e); return null; }
  }
  function recoverySetMsg(text) {
    recoveryMsg = text ? { text: String(text), remain: ORBIT_MSG_SEC } : null;
  }
  function recEntryModel() {
    const sn = recoverySnap();
    if (!sn || !sn.status) return null;
    const s = sn.status;
    if (s.paused) {
      const rem = (s.repair && (s.repair.remainingSec | 0)) || 0;
      return { paused: true, label: i18n.RECOVERY.ENTRY_BUSY(rem), remainSec: rem };
    }
    return { paused: false, label: i18n.RECOVERY.ENTRY, remainSec: 0 };
  }
  function recBannerModel() {
    if (!recovery) return null;
    let s = null;
    try { s = recovery.status(); } catch (e) { noteError('recovery.banner', e); return null; }
    if (!s) return null;
    if (s.paused) {
      const rem = (s.repair && (s.repair.remainingSec | 0)) || 0;
      const remMs = Math.max(0, (s.repair && s.repair.remainingMs) | 0);
      const totalMs = Math.max(1, (s.repair && s.repair.repairMs) | 0);
      return { mode: 'repair', persistent: true, text: i18n.RECOVERY.BANNER_REPAIR(rem), remain: 0, frac: clamp(remMs / totalMs, 0, 1) };
    }
    if (recNotice && recNotice.remain > 0) {
      return {
        mode: recNotice.kind === 'done' ? 'done' : 'repair', persistent: false,
        text: recNotice.text, remain: Math.max(0, recNotice.remain), frac: null
      };
    }
    return null;
  }
  function recStrip(base) {
    const sn = recoverySnap();
    if (sn && sn.status && sn.status.paused) {
      const rem = (sn.status.repair && (sn.status.repair.remainingSec | 0)) || 0;
      return { left: i18n.RECOVERY.STRIP_PAUSE(rem), right: i18n.RECOVERY.STRIP_RIGHT, protected: false, warn: true };
    }
    return base;
  }
  function pollRecovery() {
    if (!recovery) return;
    let s = null;
    try { s = recovery.status(); } catch (e) { noteError('recovery.poll', e); return; }
    const paused = !!s.paused;
    if (paused && !recPausedSeen) {
      recPausedSeen = true;
      const sec = (s.repair && (s.repair.remainingSec | 0)) || Math.max(1, Math.round(((s.repair && s.repair.repairMs) | 0) / 1000));
      recNotice = { kind: 'repair', text: i18n.RECOVERY.TOAST_REPAIR(sec), remain: ORBIT_MSG_SEC };
      dirty = true;
    } else if (!paused && recPausedSeen) {
      recPausedSeen = false;
      recNotice = { kind: 'done', text: i18n.RECOVERY.TOAST_DONE, remain: ORBIT_MSG_SEC };
      dirty = true;
    }
  }
  function recoveryModel() {
    const sn = recoverySnap();
    if (!sn) return null;
    const s = sn.status || {};
    const rep = s.repair || {};
    const sites = s.sites || [];
    const paused = !!s.paused;
    const repairMs = Math.max(1, rep.repairMs | 0);
    const remainingMs = Math.max(0, rep.remainingMs | 0);
    const remSec = rep.remainingSec | 0;
    const totalSec = Math.max(1, Math.round(repairMs / 1000));
    const rows = [];
    let unlockedCount = 0;
    for (let i = 0; i < sites.length; i++) {
      const it = sites[i];
      if (it.unlocked) unlockedCount++;
      const costText = money.formatMoney(it.cost | 0);
      let btn = '', op = 'current', on = false;
      if (it.active) { btn = i18n.RECOVERY.BTN_CURRENT; op = 'current'; on = false; }
      else if (it.unlocked) { btn = i18n.RECOVERY.BTN_USE; op = 'use'; on = true; }
      else { btn = it.canUnlock ? i18n.RECOVERY.BTN_UNLOCK(costText) : i18n.RECOVERY.BTN_SHORT; op = 'unlock'; on = !!it.canUnlock; }
      rows.push({
        id: it.id, name: it.name, desc: it.desc,
        descLine: it.desc + (it.unlocked ? '' : ' · ' + i18n.RECOVERY.DESC_COST(costText)),
        cost: it.cost | 0, costText: costText, unlocked: !!it.unlocked, active: !!it.active,
        canUnlock: !!it.canUnlock, needCash: it.needCash | 0,
        btn: btn, op: op, on: on, tappable: op === 'use' || op === 'unlock', rect: null, btnRect: null
      });
    }
    return {
      title: i18n.RECOVERY.TITLE,
      site: s.site || '', siteName: s.siteName || '',
      paused: paused,
      repair: {
        active: paused, remainingMs: remainingMs, remainingSec: remSec, repairMs: repairMs,
        frac: paused ? clamp(remainingMs / repairMs, 0, 1) : 0
      },
      ringText: paused ? i18n.RECOVERY.RING_SEC(remSec) : i18n.RECOVERY.RING_READY,
      ringFrac: paused ? clamp(remainingMs / repairMs, 0, 1) : 1,
      statusLine: paused ? i18n.RECOVERY.STATUS_REPAIR(remSec, totalSec) : i18n.RECOVERY.STATUS_READY,
      repairNote: i18n.RECOVERY.REPAIR_NOTE,
      listTitle: i18n.RECOVERY.LIST_TITLE,
      collectText: i18n.RECOVERY.COLLECT(unlockedCount, sites.length),
      cash: s.cash | 0,
      cashText: money.formatMoney(s.cash | 0),
      cashLabel: i18n.RECOVERY.CASH,
      rows: rows,
      footNote: i18n.RECOVERY.FOOT_NOTE,
      msg: recoveryMsg ? recoveryMsg.text : '',
      hasMsg: !!recoveryMsg,
      rect: null, backRect: null
    };
  }
  function shopAvailable() {
    return !!(shop && typeof shop.status === 'function');
  }
  function shopSnap() {
    if (!shopAvailable()) return null;
    try { return { status: shop.status() }; } catch (e) { noteError('shop.snap', e); return null; }
  }
  function shopSetMsg(text) {
    shopMsg = text ? { text: String(text), remain: ORBIT_MSG_SEC } : null;
  }
  function requestShopAd(rowId) {
    const reject = function (reason, placement) {
      if (onShop) {
        try { onShop({ kind: rowId, ok: false, reason: reason, placement: placement || null, rewarded: false, added: 0, leftSec: null }); } catch (e) { noteError('onShop', e); }
      }
      return { ok: false, reason: reason };
    };
    if (!shopAvailable()) return reject('no-service', null);
    if (shopBusy) return reject('busy', null);
    let sn = null;
    try { sn = shop.status(); } catch (e) { sn = null; }
    if (!sn) return reject('no-service', null);
    let placement = '';
    if (rowId === 'shopGemsAd') {
      if ((sn.gemsAd.left | 0) <= 0) { shopSetMsg(i18n.SHOP.CAP_MSG); dirty = true; return reject('cap', shop.placements.gems); }
      placement = shop.placements.gems;
    } else if (rowId === 'shopCashAd') {
      if ((sn.cashAd.left | 0) <= 0) { shopSetMsg(i18n.SHOP.CAP_MSG); dirty = true; return reject('cap', shop.placements.cash); }
      placement = shop.placements.cash;
    } else if (rowId === 'shopBoostAd') {
      if (sn.boost.full) { shopSetMsg(i18n.SHOP.BOOST_MSG_FULL); dirty = true; return reject('full', shop.placements.boost); }
      placement = shop.placements.boost;
    } else {
      return reject('bad-row', null);
    }
    if (!shopAd) { shopSetMsg(i18n.SHOP.AD_FAIL_MSG); dirty = true; return reject('no-ad', placement); }
    shopBusy = true;
    shopMsg = null;
    dirty = true;
    let p = null;
    try { p = shopAd(placement); } catch (e) {
      shopBusy = false;
      shopSetMsg(i18n.SHOP.AD_FAIL_MSG);
      noteError('shop.ad', e);
      return reject('error', placement);
    }
    Promise.resolve(p).then(function (r) {
      shopBusy = false;
      let res = null;
      if (r && r.rewarded) {
        try {
          if (rowId === 'shopGemsAd') res = shop.grantGemsAd();
          else if (rowId === 'shopCashAd') res = shop.grantCashAd();
          else res = shop.grantBoost();
        } catch (e) { noteError('shop.grant', e); res = null; }
        if (res && res.ok) {
          if (rowId === 'shopGemsAd') shopSetMsg(i18n.SHOP.GEMSAD_MSG(res.added | 0));
          else if (rowId === 'shopCashAd') shopSetMsg(i18n.SHOP.CASHAD_MSG(money.formatMoney(res.added | 0)));
          else shopSetMsg(i18n.SHOP.BOOST_MSG(i18n.SHOP.dur(res.leftSec | 0)));
        } else if (res && res.reason === 'full') {
          shopSetMsg(i18n.SHOP.BOOST_MSG_FULL);
        } else {
          shopSetMsg(i18n.SHOP.FAIL_MSG);
        }
      } else {
        shopSetMsg((r && r.reason === 'cap') ? i18n.SHOP.CAP_MSG : i18n.SHOP.AD_SKIP_MSG);
      }
      const out = {
        kind: rowId, ok: !!(res && res.ok), reason: (res && res.reason) || (r && r.reason) || null,
        placement: placement, rewarded: !!(r && r.rewarded),
        added: res && res.ok ? (res.added | 0) : 0,
        leftSec: res && res.kind === 'shopBoost' ? (res.leftSec | 0) : (sn.boost ? (sn.boost.leftSec | 0) : null)
      };
      stats.shopOps.push({ kind: rowId, ok: out.ok, reason: out.reason, placement: placement });
      if (stats.shopOps.length > 30) stats.shopOps.shift();
      if (onShop) { try { onShop(out); } catch (e) { noteError('onShop', e); } }
      dirty = true;
      try { draw(true); } catch (e) { noteError('draw.shopAd', e); }
    }, function (e) {
      shopBusy = false;
      shopSetMsg(i18n.SHOP.AD_SKIP_MSG);
      stats.shopOps.push({ kind: rowId, ok: false, reason: 'rejected', placement: placement });
      if (stats.shopOps.length > 30) stats.shopOps.shift();
      if (onShop) { try { onShop({ kind: rowId, ok: false, reason: 'rejected', placement: placement, rewarded: false, added: 0 }); } catch (e2) { noteError('onShop', e2); } }
      dirty = true;
      noteError('shop.adReject', e);
      try { draw(true); } catch (e2) { noteError('draw.shopAd', e2); }
    });
    return { ok: true, pending: true };
  }
  function shopModel() {
    const sn = shopSnap();
    if (!sn || !sn.status) return null;
    const s = sn.status;
    const daily = s.daily || {};
    const ga = s.gemsAd || {};
    const ca = s.cashAd || {};
    const b = s.boost || {};
    const busy = !!shopBusy;
    const rows = [];
    const dClaimed = !!daily.claimed;
    rows.push({
      id: 'daily', name: i18n.SHOP.DAILY_NAME,
      sub: dClaimed ? i18n.SHOP.DAILY_SUB_DONE : i18n.SHOP.DAILY_SUB(daily.gems | 0),
      btn: dClaimed ? i18n.SHOP.DAILY_BTN_DONE : i18n.SHOP.DAILY_BTN,
      op: 'shopDaily', on: !dClaimed && !busy, tappable: !busy, disabled: dClaimed,
      rect: null, btnRect: null
    });
    const gLeft = Math.max(0, ga.left | 0);
    rows.push({
      id: 'gemsAd', name: i18n.SHOP.GEMSAD_NAME,
      sub: i18n.SHOP.GEMSAD_SUB(ga.gems | 0, gLeft, ga.perDay | 0),
      btn: busy ? i18n.SHOP.BUSY_BTN : (gLeft > 0 ? i18n.SHOP.GEMSAD_BTN(ga.gems | 0) : i18n.SHOP.CAP_BTN),
      op: 'shopGemsAd', on: gLeft > 0 && !busy, tappable: !busy, disabled: gLeft <= 0,
      rect: null, btnRect: null
    });
    const cLeft = Math.max(0, ca.left | 0);
    const cashText = money.formatMoney(ca.reward | 0);
    rows.push({
      id: 'cashAd', name: i18n.SHOP.CASHAD_NAME,
      sub: i18n.SHOP.CASHAD_SUB(ca.minutes | 0, cLeft, ca.perDay | 0),
      btn: busy ? i18n.SHOP.BUSY_BTN : (cLeft > 0 ? i18n.SHOP.CASHAD_BTN(cashText) : i18n.SHOP.CAP_BTN),
      op: 'shopCashAd', on: cLeft > 0 && !busy, tappable: !busy, disabled: cLeft <= 0,
      reward: ca.reward | 0, rewardText: cashText,
      rect: null, btnRect: null
    });
    const bLeft = Math.max(0, b.leftSec | 0);
    const bActive = !!b.active;
    const bFull = !!b.full;
    rows.push({
      id: 'boost', name: i18n.SHOP.BOOST_NAME,
      sub: bFull ? i18n.SHOP.BOOST_SUB_FULL : (bActive ? i18n.SHOP.BOOST_SUB_LEFT(i18n.SHOP.dur(bLeft)) : i18n.SHOP.BOOST_SUB(Math.round((b.sec | 0) / 60), Math.round((b.maxSec | 0) / 60))),
      btn: busy ? i18n.SHOP.BUSY_BTN : (bFull ? i18n.SHOP.BOOST_BTN_FULL : i18n.SHOP.BOOST_BTN),
      op: 'shopBoostAd', on: !bFull && !busy, tappable: !busy, disabled: bFull,
      leftSec: bLeft,
      rect: null, btnRect: null
    });
    return {
      title: i18n.SHOP.TITLE,
      gems: s.gems | 0,
      gemsText: String(s.gems | 0),
      gemsLabel: i18n.SHOP.GEMS_LABEL,
      rows: rows,
      busy: busy,
      footNote: i18n.SHOP.FOOT_NOTE,
      msg: shopMsg ? shopMsg.text : '',
      hasMsg: !!shopMsg,
      rect: null, backRect: null
    };
  }
  function ordersAvailable() {
    try { return !!(api.el && api.el.job); } catch (e) { return false; }
  }
  function ordersModel() {
    const el = api.el;
    if (!el) return null;
    const job = el.job || null;
    const tier = el.tier | 0;
    let total = 0;
    try { total = api.Au | 0; } catch (e) { total = 0; }
    if (!(total > 0)) total = 5;
    let sizes = [];
    try { sizes = api.Ru(tier) || []; } catch (e) { sizes = []; }
    const cfg = origMeta();
    const rewards = (cfg && cfg.jobs && Array.isArray(cfg.jobs.rewards)) ? cfg.jobs.rewards : [];
    let clients = [];
    try { clients = (api.OCG && typeof api.OCG.clientsOf === 'function' && api.OCG.clientsOf(tier)) || []; } catch (e) { clients = []; }
    const index = job ? Math.max(0, job.index | 0) : 0;
    const served = job ? Math.max(0, +job.served || 0) : 0;
    const best = job && Array.isArray(job.best) ? job.best : [];
    const log = Array.isArray(el.momentLog) ? el.momentLog : [];
    let incomeSec = 0;
    try { incomeSec = (typeof api.incomeAvg === 'function') ? +api.incomeAvg(60, true) : 0; } catch (e) { incomeSec = 0; }
    if (!isFinite(incomeSec) || incomeSec < 0) incomeSec = 0;
    const rows = [];
    for (let i = 0; i < total; i++) {
      const c = clients.length ? (clients[i % clients.length] || {}) : {};
      const cid = c.id != null ? String(c.id) : ('order' + (i + 1));
      const zh = i18n.ORDERS.client(cid, c.name || '', c.need || '', c.blurb || '');
      const target = Math.max(0, Math.floor(+sizes[i] || 0));
      const isDone = i < index;
      const isRun = i === index && index < total;
      let entry = null;
      if (isDone) {
        for (let k = log.length - 1; k >= 0; k--) {
          if (log[k] && log[k].id === 'job' + (i + 1)) { entry = log[k]; break; }
        }
      }
      const rw = rewards.length ? (rewards[Math.min(i, rewards.length - 1)] || {}) : null;
      const gemsCfg = rw ? Math.max(0, rw.gems | 0) : 0;
      let rewardText = '';
      let timeText = '';
      let progressText = '';
      let prog = 0;
      let servedShown = 0;
      if (isDone) {
        prog = 1;
        servedShown = target;
        if (entry) {
          rewardText = i18n.ORDERS.REWARD_SETTLED(money.formatMoney(Math.max(0, +entry.cash || 0)), Math.max(0, entry.gems | 0));
        } else if (rw) {
          rewardText = i18n.ORDERS.REWARD_SETTLED_BARE(gemsCfg);
        }
        progressText = i18n.ORDERS.TARGET(groupInt(target));
        const sec = entry && entry.sec != null ? +entry.sec : (best[i] > 0 ? +best[i] : null);
        if (sec != null) timeText = i18n.ORDERS.TIME_LINE(i18n.ORDERS.dur(sec));
      } else if (isRun) {
        prog = target > 0 ? clamp(served / target, 0, 1) : 0;
        servedShown = Math.min(target, Math.floor(served));
        progressText = i18n.ORDERS.PROGRESS(groupInt(servedShown), groupInt(target));
        if (rw) rewardText = i18n.ORDERS.REWARD_EST(money.formatMoney(Math.round(incomeSec * (+rw.cashSec || 0))), gemsCfg);
      } else {
        progressText = i18n.ORDERS.TARGET(groupInt(target));
        if (rw) rewardText = i18n.ORDERS.REWARD_EST(money.formatMoney(Math.round(incomeSec * (+rw.cashSec || 0))), gemsCfg);
      }
      const need = zh.need || i18n.ORDERS.FALLBACK_NEED;
      rows.push({
        index: i,
        id: cid,
        name: zh.name || i18n.ORDERS.FALLBACK_NAME(i + 1),
        need: need,
        blurb: zh.blurb || '',
        needLine: i18n.ORDERS.NEED_LINE(need, zh.blurb || ''),
        status: isDone ? 'done' : (isRun ? 'run' : 'todo'),
        statusText: isDone ? i18n.ORDERS.STATUS_DONE : (isRun ? i18n.ORDERS.STATUS_RUN : i18n.ORDERS.STATUS_TODO),
        running: isRun,
        done: isDone,
        target: target,
        served: servedShown,
        prog: prog,
        progressText: progressText,
        timeText: timeText,
        rewardText: rewardText,
        rect: null
      });
    }
    const done = Math.min(total, Math.max(0, index));
    const allDone = done >= total;
    return {
      title: i18n.ORDERS.TITLE,
      done: done,
      total: total,
      doneText: i18n.ORDERS.DONE_COUNT(done, total),
      allDone: allDone,
      rows: rows,
      footAuto: i18n.ORDERS.FOOT_AUTO,
      footMove: allDone ? i18n.ORDERS.FOOT_ALL_DONE : i18n.ORDERS.FOOT_MOVE(total),
      rect: null,
      backRect: null
    };
  }
  function openPanel(name) {
    let np = null;
    if (name === 'lab' && (reliability || researchAvailable())) np = 'lab';
    else if (name === 'orbit' && orbit) np = 'orbit';
    else if (name === 'atrium' && atrium) np = 'atrium';
    else if (name === 'recovery' && recovery) np = 'recovery';
    else if (name === 'orders' && ordersAvailable()) np = 'orders';
    else if (name === 'shop' && shopAvailable()) np = 'shop';
    else if (name === 'map' && altitude) np = 'map';
    else if (name === 'settings' && settingsSvc) np = 'settings';
    if (np === panel) return false;
    panel = np;
    if (np) startPanelFx(np);
    if (np === null) {
      orbitHint = null; atriumMsg = null; recoveryMsg = null; shopMsg = null;
      resConfirm = null; resSkipArm = null; researchMsg = null; resRocket = null;
      settingsMsg = null; slideDrag = null;
    }
    if (np === 'map') starPage = 0; // D9：每次打开星图回到第一页
    lastSignature = '';
    dirty = true;
    if (attached && ctx) { try { draw(true); } catch (e) { noteError('draw.panel', e); } }
    return true;
  }
  let starPage = 0;
  function starGeom() {
    const hudTop = Math.max(safeTop, menuButton ? menuButton.bottom + CAP_GAP : 0);
    const hudBottom = hudTop + 56;
    const navH = 46 + safeBottom;
    const navY = h - navH;
    const py = hudBottom + 8;
    const ph = Math.max(120, navY - 8 - py);
    const compact = ph < 520;
    const stationH = 88, pagerH = 28;
    const stationGap = compact ? 2 : 6, pagerGap = compact ? 2 : 4, bottomPad = compact ? 4 : 8;
    const stationY = py + ph - bottomPad - stationH;
    const pagerY = stationY - stationGap - pagerH;
    const listTop = py + (compact ? 126 : 130);
    const listBottom = pagerY - pagerGap;
    const avail = Math.max(0, listBottom - listTop);
    const rowH = compact ? 34 : 36, rowGap = 2;
    const perPage = Math.max(1, Math.floor((avail + rowGap) / (rowH + rowGap)));
    return { py: py, ph: ph, compact: compact, stationH: stationH, stationY: stationY, pagerH: pagerH, pagerY: pagerY, listTop: listTop, listBottom: listBottom, rowH: rowH, rowGap: rowGap, perPage: perPage };
  }
  function starSnap() {
    if (!altitude) return null;
    try { return altitude.status(); } catch (e) { noteError('star.status', e); return null; }
  }
  function starModel() {
    const st = starSnap();
    if (!st) return null;
    let ms = [];
    try { ms = altitude.list() || []; } catch (e) { ms = []; }
    const total = ms.length || st.total || 0;
    const geo = starGeom();
    const per = Math.max(1, geo.perPage);
    const pages = Math.max(1, Math.ceil(total / per));
    if (starPage > pages - 1) starPage = pages - 1;
    if (starPage < 0) starPage = 0;
    const start = starPage * per;
    const rows = [];
    for (let i = start; i < Math.min(total, start + per); i++) {
      const m = ms[i] || {};
      const id = String(m.id || '');
      const zh = (i18n.MILESTONES[id] && i18n.MILESTONES[id].name) || id;
      const desc = (i18n.MILESTONES[id] && i18n.MILESTONES[id].desc) || '';
      const reached = i < st.n;
      const isNext = i === st.n;
      const gems = Math.max(0, Math.floor(+m.gems || 0));
      const pct = Math.round((+m.inc || 0) * 100);
      let right = '';
      if (reached) right = i18n.STARMAP.ROW_REACHED(gems);
      else if (isNext) right = i18n.STARMAP.NEXT_KM(st.remainKm != null ? st.remainKm : Math.max(0, Math.ceil(st.readyKm - st.rec)));
      else right = i18n.STARMAP.ROW_LOCK_GEMS(gems);
      let tag = '';
      if (m.planet === 'moon') tag = i18n.STARMAP.TAG_MOON;
      else if (m.planet === 'mars') tag = i18n.STARMAP.TAG_MARS;
      else if (m.opens) tag = i18n.STARMAP.TAG_PROXIMA;
      rows.push({
        i: i, id: id, en: String(m.name || ''), zh: zh, desc: desc,
        km: altitude.fmtKm(m.km), kmRaw: +m.km || 0, gems: gems, incPct: pct,
        state: reached ? 'reached' : (isNext ? 'next' : 'locked'), right: right, tag: tag,
        rect: null
      });
    }
    let sub = i18n.STARMAP.SUB_NONE;
    let gemsNow = (api.el && api.el.meta && api.el.meta.gems) | 0;
    try {
      const info = resRocketsInfo();
      if (info && info.currentId) {
        const cur = (info.list || []).filter(function (r) { return r && r.id === info.currentId; })[0] || null;
        const nm = (i18n.RESEARCH.ROCKET_NAMES && i18n.RESEARCH.ROCKET_NAMES[info.currentId]) || (cur ? cur.name : '') || info.currentId;
        const mult = info.hBy && info.hBy[info.currentId] != null ? +info.hBy[info.currentId] : 0;
        let range = 0;
        try { range = +api.el.sim.height() || 0; } catch (e2) { range = 0; }
        if (!(range > 0) && mult > 0) range = (+info.startKm || 40) * mult;
        if (range > 0) sub = i18n.STARMAP.SUB(nm, altitude.fmtKm(range));
      }
    } catch (e3) { sub = i18n.STARMAP.SUB_NONE; }
    let curStation = '', nextStation = '', ready = false, hasNext = false;
    try {
      const tiers = (api.ZOOM && api.ZOOM.tiers) || {};
      const tier = (api.el && api.el.tier) || 1;
      const tc = tiers[tier] || {};
      const tn = tiers[tier + 1] || null;
      curStation = String(tc.rig || tc.name || '');
      if (tier === 1 && (curStation === 'TEST SITE' || curStation === '')) curStation = 'CAROUSEL';
      if (tn) { hasNext = true; nextStation = String(tn.rig || tn.name || ''); }
      if (nextStation === 'TEST SITE') nextStation = 'CAROUSEL';
      if (hasNext && typeof api.qu === 'function') ready = !!api.qu();
    } catch (e4) { ready = false; }
    return {
      title: i18n.STARMAP.TITLE, kicker: i18n.STARMAP.KICKER, closeLabel: i18n.STARMAP.BACK_BTN,
      sub: sub,
      ov: [
        { label: i18n.STARMAP.LBL_BEST, value: altitude.fmtKm(st.rec), color: COLORS.ink },
        { label: i18n.STARMAP.LBL_REACHED, value: i18n.STARMAP.REACHED_OF(st.n, total), color: COLORS.cyan },
        { label: i18n.STARMAP.LBL_BONUS, value: i18n.STARMAP.BONUS(Math.round((st.incomeX - 1) * 100)), color: COLORS.out }
      ],
      gems: gemsNow,
      rows: rows, page: starPage, pages: pages, perPage: per, total: total,
      pageText: i18n.STARMAP.PAGE(starPage + 1, pages),
      prevLabel: i18n.STARMAP.PREV, nextLabel: i18n.STARMAP.NEXT_PAGE,
      station: {
        title: i18n.STARMAP.STATION_TITLE, curLabel: i18n.STARMAP.STATION_CUR, nextLabel: i18n.STARMAP.STATION_NEXT,
        cur: curStation, next: nextStation, hasNext: hasNext, ready: ready,
        conds: [i18n.STARMAP.COND_ORDERS, i18n.STARMAP.COND_FACILITIES],
        badge: !hasNext ? i18n.STARMAP.STATION_LOCKED : (ready ? i18n.STARMAP.STATION_READY : i18n.STARMAP.STATION_NOT_READY),
        note: i18n.STARMAP.STATION_NOTE, rect: null
      },
      foot: i18n.STARMAP.FOOT, geo: geo, rect: null, backRect: null, prevRect: null, nextRect: null,
      hitPrev: false, hitNext: false
    };
  }
  function drawStarMap(o, L) {
    if (!o) return;
    const px = L.panelX, py = L.panelY, pw = L.panelW, ph = L.panelH;
    const innerX = px + 10, innerW = pw - 20, right = px + pw - 10;
    const g = o.geo;
    fillRR(px, py, pw, ph, 6, COLORS.panelBg, COLORS.line2, 1);
    o.rect = { x: round2(px), y: round2(py), w: round2(pw), h: round2(ph) };
    drawText(o.title, innerX + 2, py + 24, { size: theme.TYPE.title, weight: 700, color: COLORS.ink });
    const titleW = measure(o.title, 17, 700);
    drawText(o.kicker, innerX + 2 + titleW + 8, py + 25, { size: 10, weight: 600, color: COLORS.ink3 });
    const backW = 54, backH = 28;
    const backX = right - backW, backY = py + 11;
    fillRR(backX, backY, backW, backH, 4, COLORS.tabOffBg, COLORS.line2, 1);
    drawText(o.closeLabel, backX + backW / 2, backY + backH / 2 + 0.5, { size: theme.TYPE.label, weight: 700, color: COLORS.ink2, align: 'center' });
    hits.push({ kind: 'panelClose', x: backX, y: backY, w: backW, h: backH });
    o.backRect = { x: round2(backX), y: round2(backY), w: backW, h: backH };
    drawText(o.sub, innerX + 2, py + 47, { size: 10.5, weight: 600, color: COLORS.ink2, maxWidth: innerW - 4 });
    ctx.fillStyle = COLORS.line;
    ctx.fillRect(innerX, py + 59, innerW, 1);
    const ovY = py + 65, ovH = 56;
    fillRR(innerX, ovY, innerW, ovH, 6, COLORS.cardBg, COLORS.line, 1);
    const cellW = innerW / 3;
    for (let i = 0; i < o.ov.length; i++) {
      const c = o.ov[i];
      const cx = innerX + cellW * i + cellW / 2;
      if (i > 0) { ctx.fillStyle = COLORS.line; ctx.fillRect(innerX + cellW * i, ovY + 12, 1, ovH - 24); }
      drawText(c.label, cx, ovY + 17, { size: 10, weight: 600, color: COLORS.ink3, align: 'center' });
      drawText(c.value, cx, ovY + 38, { size: fitSize(c.value, cellW - 12, 15, 10, 700), weight: 700, color: c.color, align: 'center', maxWidth: cellW - 12 });
    }
    const rowX = innerX, rowW = innerW;
    for (let i = 0; i < o.rows.length; i++) {
      const r = o.rows[i];
      const ry = g.listTop + i * (g.rowH + g.rowGap);
      const reached = r.state === 'reached', isNext = r.state === 'next';
      fillRR(rowX, ry, rowW, g.rowH, 5, isNext ? COLORS.btnOnBg : COLORS.cardBg, isNext ? COLORS.tok : COLORS.line, 1);
      const cy = ry + g.rowH / 2;
      if (reached) drawCheckGlyph(rowX + 16, cy, 7.5, COLORS.out);
      else if (isNext) { drawRing(rowX + 16, cy, 7.5, 1, COLORS.tok, COLORS.line2, 2); drawDot(rowX + 16, cy, 3, COLORS.tok); }
      else drawLockGlyph(rowX + 16, cy, 7.5, COLORS.ink3);
      const tx = rowX + 32;
      const short = g.rowH < 36;
      const y1 = ry + (short ? 12 : 13), y2 = ry + (short ? 27.5 : 29);
      const rightW = Math.min(146, rowW * 0.42);
      const leftMax = rowW - 32 - rightW - 16;
      drawText(r.en, tx, y1, { size: 10, weight: 600, color: reached ? COLORS.ink2 : COLORS.ink3, align: 'left', maxWidth: leftMax });
      drawText(r.zh, tx, y2, { size: 12.5, weight: 700, color: reached ? COLORS.ink : (isNext ? COLORS.tok : COLORS.ink2), align: 'left', maxWidth: leftMax });
      if (r.tag) {
        const zw = measure(r.zh, 12.5, 700);
        const tw = measure(r.tag, 9, 700) + 12;
        const txTag = Math.min(tx + zw + 6, tx + leftMax - tw);
        if (txTag >= tx + zw) {
          const tyTag = ry + (short ? 18.5 : 20);
          fillRR(txTag, tyTag, tw, 15, 3, COLORS.tabOffBg, r.opens ? COLORS.cyan : COLORS.tok, 1);
          drawText(r.tag, txTag + tw / 2, tyTag + 8, { size: 9, weight: 700, color: r.opens ? COLORS.cyan : COLORS.tok, align: 'center' });
        } else {
          fillRR(tx + leftMax - tw, ry + 4, tw, 15, 3, COLORS.tabOffBg, r.opens ? COLORS.cyan : COLORS.tok, 1);
          drawText(r.tag, tx + leftMax - tw / 2, ry + 12.5, { size: 9, weight: 700, color: r.opens ? COLORS.cyan : COLORS.tok, align: 'center' });
        }
      }
      drawText(r.km, rowX + rowW - 10, y1, { size: 12, weight: 700, color: isNext ? COLORS.tok : (reached ? COLORS.cyan : COLORS.ink2), align: 'right', maxWidth: rightW });
      drawText(r.right, rowX + rowW - 10, y2, { size: fitSize(r.right, rightW, 10, 8, 600), weight: 600, color: reached ? COLORS.out : (isNext ? COLORS.tok : COLORS.ink3), align: 'right', maxWidth: rightW });
      r.rect = { x: round2(rowX), y: round2(ry), w: round2(rowW), h: round2(g.rowH) };
    }
    if (!o.rows.length) drawText(i18n.STARMAP.EMPTY, px + pw / 2, g.listTop + 30, { size: 12, color: COLORS.ink3, align: 'center' });
    const pagerH = g.pagerH, btnW = 76, by = g.pagerY;
    const prevOn = o.page > 0;
    fillRR(innerX, by, btnW, pagerH, 5, prevOn ? COLORS.tabOffBg : COLORS.cardBg, prevOn ? COLORS.line2 : COLORS.line, 1);
    drawText(o.prevLabel, innerX + btnW / 2, by + pagerH / 2 + 0.5, { size: 11, weight: 700, color: prevOn ? COLORS.ink : COLORS.ink3, align: 'center' });
    o.hitPrev = prevOn;
    if (prevOn) hits.push({ kind: 'starPrev', x: innerX, y: by, w: btnW, h: pagerH });
    o.prevRect = { x: round2(innerX), y: round2(by), w: btnW, h: pagerH };
    const nxX = right - btnW;
    const nextOn = o.page < o.pages - 1;
    fillRR(nxX, by, btnW, pagerH, 5, nextOn ? COLORS.tabOffBg : COLORS.cardBg, nextOn ? COLORS.line2 : COLORS.line, 1);
    drawText(o.nextLabel, nxX + btnW / 2, by + pagerH / 2 + 0.5, { size: 11, weight: 700, color: nextOn ? COLORS.ink : COLORS.ink3, align: 'center' });
    o.hitNext = nextOn;
    if (nextOn) hits.push({ kind: 'starNext', x: nxX, y: by, w: btnW, h: pagerH });
    o.nextRect = { x: round2(nxX), y: round2(by), w: btnW, h: pagerH };
    drawText(o.pageText, px + pw / 2, by + pagerH / 2 + 0.5, { size: 11, weight: 700, color: COLORS.ink2, align: 'center' });
    const s = o.station, sy = g.stationY, sh = g.stationH;
    fillRR(innerX, sy, innerW, sh, 6, COLORS.cardBg, COLORS.line, 1);
    s.rect = { x: round2(innerX), y: round2(sy), w: round2(innerW), h: round2(sh) };
    drawText(s.title, innerX + 10, sy + 15, { size: 11.5, weight: 700, color: COLORS.ink });
    drawText(s.badge, right - 10, sy + 15, { size: fitSize(s.badge, innerW - 96, 10, 8, 700), weight: 700, color: s.ready ? COLORS.out : COLORS.ink3, align: 'right', maxWidth: innerW - 100 });
    let x = innerX + 10;
    const y2 = sy + 36;
    drawText(s.curLabel, x, y2, { size: 9.5, weight: 600, color: COLORS.ink3 }); x += measure(s.curLabel, 9.5, 600) + 5;
    drawText(s.cur, x, y2, { size: 11.5, weight: 700, color: COLORS.ink2 }); x += measure(s.cur, 11.5, 700) + 10;
    drawText('→', x, y2, { size: 12, weight: 700, color: COLORS.cyan }); x += measure('→', 12, 700) + 10;
    if (s.hasNext) {
      drawText(s.nextLabel, x, y2, { size: 9.5, weight: 600, color: COLORS.ink3 }); x += measure(s.nextLabel, 9.5, 600) + 5;
      drawText(s.next, x, y2, { size: 11.5, weight: 700, color: s.ready ? COLORS.out : COLORS.ink2 });
    } else {
      drawText(s.nextLabel, x, y2, { size: 9.5, weight: 600, color: COLORS.ink3 }); x += measure(s.nextLabel, 9.5, 600) + 5;
      drawText('—', x, y2, { size: 11.5, weight: 700, color: COLORS.ink3 });
    }
    let cx2 = innerX + 10;
    const y3 = sy + 57;
    for (let ci = 0; ci < s.conds.length; ci++) {
      if (s.ready) drawCheckGlyph(cx2 + 5, y3, 4.5, COLORS.out);
      else drawRing(cx2 + 5, y3, 4, 1, COLORS.ink3, COLORS.line2, 1.5);
      drawText(s.conds[ci], cx2 + 14, y3 + 0.5, { size: 10, weight: 600, color: s.ready ? COLORS.out : COLORS.ink2 });
      cx2 += 14 + measure(s.conds[ci], 10, 600) + 14;
    }
    drawText(s.note, innerX + 10, sy + sh - 13, { size: 9, weight: 600, color: COLORS.ink3, maxWidth: innerW - 20 });
  }
  function fbp(name, a, b) {
    if (!feedback) return;
    try { return feedback[name](a, b); } catch (e) { noteError('feedback.' + name, e); }
  }
  function settingsSetMsg(text) { settingsMsg = { text: String(text || ''), remain: ORBIT_MSG_SEC }; dirty = true; }
  function settingsSnapNow() { if (!settingsSvc) return null; try { return settingsSvc.snapshot(); } catch (e) { noteError('settings.snap', e); return null; } }
  function settingsModel() {
    const sn = settingsSnapNow(); if (!sn) return null;
    const held = sn.batterySaver === true;
    function volRow(key, label) {
      const v = key === 'music' ? sn.music : sn.sound;
      const pctv = Math.round(v * 100);
      const muted = pctv <= 0;
      const valueText = muted ? i18n.SETTINGS.MUTED : (key === 'music' && held ? i18n.SETTINGS.PAUSED_SAVER : i18n.SETTINGS.PCT(pctv));
      return { key: key, type: 'slider', label: label, value: v, pct: pctv, muted: muted, held: held && key === 'music' && !muted,
        valueText: valueText, rect: null, track: null, muteRect: null };
    }
    return {
      title: i18n.SETTINGS.TITLE, backText: i18n.SETTINGS.BACK, foot: i18n.SETTINGS.FOOT,
      rows: [
        volRow('music', i18n.SETTINGS.MUSIC),
        volRow('sound', i18n.SETTINGS.SOUND),
        { key: 'vibration', type: 'switch', label: i18n.SETTINGS.VIBRATION, on: sn.vibration === true, valueText: sn.vibration ? i18n.SETTINGS.ON : i18n.SETTINGS.OFF, note: '', rect: null, swRect: null },
        { key: 'batterySaver', type: 'switch', label: i18n.SETTINGS.SAVER, on: sn.batterySaver === true, valueText: sn.batterySaver ? i18n.SETTINGS.ON : i18n.SETTINGS.OFF, note: i18n.SETTINGS.SAVER_NOTE, rect: null, swRect: null }
      ],
      msg: settingsMsg ? settingsMsg.text : '', dragKey: slideDrag ? slideDrag.key : null, backRect: null, rect: null
    };
  }
  function buildModel() {
    const el = api.el;
    const sim = el.sim;
    const Z = api.ZOOM || {};
    const T = el.T || {};
    const st = sim.state || {};
    const rawTabs = visibleTabs();
    let tabId = typeof el.tab === 'string' ? el.tab : '';
    let hasTab = false;
    for (let i = 0; i < rawTabs.length; i++) if (rawTabs[i].id === tabId) hasTab = true;
    if (!hasTab) tabId = rawTabs.length ? rawTabs[0].id : '';
    const tabs = rawTabs.map(function (t) {
      return {
        id: t.id,
        label: i18n.tabLabel(t.id, t.label || t.short || t.id),
        active: t.id === tabId,
        rawLabel: String(t.label || ''),
        rect: null
      };
    });
    let curTab = null;
    for (let i = 0; i < rawTabs.length; i++) if (rawTabs[i].id === tabId) curTab = rawTabs[i];
    let ids = [];
    if (curTab) { try { ids = tabCards(curTab); } catch (e) { ids = []; } }
    const maxCards = (Z.tabMax && Z.tabMax > 0) ? Z.tabMax : 4;
    if (ids.length > maxCards) ids = ids.slice(0, maxCards);
    const cardsKey = tabId + '|' + ids.join(',');
    if (cardsKey !== lastCardsKey) { lastCardsKey = cardsKey; cardPage = 0; }
    const cardPages = Math.max(1, Math.ceil(ids.length / CARDS_PER_PAGE));
    if (cardPage > cardPages - 1) cardPage = cardPages - 1;
    if (cardPage < 0) cardPage = 0;
    const cards = ids.map(function (id) {
      const c = cardModelFor(id);
      c.rect = null;
      c.visible = false;
      return c;
    });
    const cash = Math.max(0, +st.cash || 0);
    let incomeSec = 0;
    try { incomeSec = (typeof api.incomeAvg === 'function') ? +api.incomeAvg(60, true) : 0; } catch (e) { incomeSec = 0; }
    if (!isFinite(incomeSec) || incomeSec < 0) incomeSec = 0;
    const incomeMin = incomeSec * 60;
    let height = 0;
    try { height = sim.height ? +sim.height() || 0 : 0; } catch (e) { height = 0; }
    const gems = (el.meta && el.meta.gems) | 0;
    const theme = themeOf();
    const tip = currentTip();
    const elLabels = T.labels || {};
    const hud = {
      cash: round2(cash),
      cashText: money.formatMoney(cash),
      incomeMin: round2(incomeMin),
      incomeText: money.formatMoney(Math.round(incomeMin)) + '/min',
      height: height,
      heightText: String(Math.round(height)) + ' KM',
      gems: gems,
      gemsText: String(gems),
      tierName: i18n.tierName(T.name || ''),
      themeName: i18n.themeName(theme)
    };
    const tipModel = { text: i18n.tipText(tip.text, elLabels), fresh: tip.fresh };
    const resSnapNow = researchAvailable() ? researchSnap() : null;
    const labOpen = panel === 'lab' && (!!reliability || !!resSnapNow);
    const labEffTab = labOpen ? resEffectiveTab(resSnapNow) : 'general';
    const researchM = (labOpen && labEffTab !== 'reliability' && resSnapNow) ? researchModel(resSnapNow, labEffTab, cash, gems) : null;
    let relM = null;
    if (labOpen) {
      relM = labModel();
      if (!relM) relM = { panel: 'lab', title: i18n.RESEARCH.TITLE, node: null, stats: { title: '', rows: [] }, notes: [] };
      relM.title = i18n.RESEARCH.TITLE;
      relM.tab = labEffTab;
      relM.tabs = resTabsModel(resSnapNow, labEffTab);
      relM.gemsText = String(gems);
      relM.gemsLabel = i18n.RESEARCH.GEMS_LABEL;
      relM.gemsRect = null;
      relM.backRect = null;
    }
    const orbitActive = panel === 'orbit' && !!orbit;
    const atriumActive = panel === 'atrium' && !!atrium;
    const recoveryActive = panel === 'recovery' && !!recovery;
    const ordersActive = panel === 'orders' && ordersAvailable();
    const shopActive = panel === 'shop' && shopAvailable();
    const orbitM = orbit ? orbitModel() : null;
    const atriumM = atriumActive ? atriumModel() : null;
    const recoveryM = recoveryActive ? recoveryModel() : null;
    const ordersM = ordersActive ? ordersModel() : null;
    const shopM = shopActive ? shopModel() : null;
    const starActive = panel === 'map' && !!altitude;
    const starM = starActive ? starModel() : null;
    const settingsActive = panel === 'settings' && !!settingsSvc;
    const settingsM = settingsActive ? settingsModel() : null;
    const anyPanel = labOpen || orbitActive || atriumActive || recoveryActive || ordersActive || shopActive || starActive || settingsActive;
    const recEntry = recovery ? recEntryModel() : null;
    let activeLabel = '';
    for (let i = 0; i < tabs.length; i++) if (tabs[i].id === tabId) activeLabel = tabs[i].label;
    const sheet = {
      collapsed: collapsed,
      toggleText: collapsed ? i18n.SHEET.EXPAND : i18n.SHEET.COLLAPSE,
      collapsedText: (collapsed && recEntry && recEntry.paused) ? i18n.RECOVERY.STRIP_PAUSE(recEntry.remainSec) : i18n.SHEET.collapsed(activeLabel)
    };
    return {
      tab: tabId, tabs: tabs, cards: cards, hud: hud, tip: tipModel, nav: [],
      cardPage: cardPage, cardPages: cardPages,
      panel: labOpen ? 'lab' : (orbitActive ? 'orbit' : (atriumActive ? 'atrium' : (recoveryActive ? 'recovery' : (ordersActive ? 'orders' : (shopActive ? 'shop' : (starActive ? 'map' : (settingsActive ? 'settings' : null))))))),
      lab: relM,
      research: researchM,
      orbit: orbitM,
      atrium: atriumM,
      recovery: recoveryM,
      orders: ordersM,
      shop: shopM,
      star: starM,
      settings: settingsM,
      orbitEntry: null,
      atriumEntry: null,
      recoveryEntry: null,
      recEntry: recEntry,
      strip: (!anyPanel && tabId === 'extra') ? recStrip(relStrip()) : null,
      toast: (!anyPanel && toast) ? { seq: toast.seq, text: toast.text, fee: toast.fee, reason: toast.reason, remain: Math.max(0, toast.remain) } : null,
      recBanner: (!anyPanel && recovery) ? recBannerModel() : null,
      warn: warnT > 0,
      sheet: sheet
    };
  }
  function computeLayout(nTabs, nCards, hasStrip) {
    const m = 8;
    const gap = 6;
    const navBaseH = 46;
    const navH = navBaseH + safeBottom;
    const navY = h - navH;
    const cardH = 112;
    const cardsBottom = navY - 8;
    const cardsTop = cardsBottom - cardH;
    const tabH = 38;
    const cardPages = nCards > 0 ? Math.max(1, Math.ceil(nCards / CARDS_PER_PAGE)) : 1;
    const paged = nCards > CARDS_PER_PAGE;
    const pagerH = PAGER_SLOT;
    const infoH = INFO_H;
    const tabsTop = cardsTop - 8 - pagerH - tabH;
    const infoFullTop = tabsTop - 6 - infoH;   // 展开态信息行顶边（= 展开态面板顶边）
    const infoMiniTop = navY - 8 - infoH;      // 收起态信息行顶边（紧贴底部导航）
    const rowTop = collapsed ? infoMiniTop : infoFullTop;
    const hudH = 56;
    const hudTop = Math.max(safeTop, menuButton ? menuButton.bottom + CAP_GAP : 0);
    const hudBottom = hudTop + hudH;
    const tabs = [];
    if (nTabs > 0) {
      const tw = (w - 2 * m - gap * (nTabs - 1)) / nTabs;
      for (let i = 0; i < nTabs; i++) tabs.push({ x: m + i * (tw + gap), y: tabsTop, w: tw, h: tabH });
    }
    const pageIdx = paged ? Math.min(cardPage, cardPages - 1) : 0;
    const cardStart = pageIdx * CARDS_PER_PAGE;
    const cardVisible = paged ? Math.max(0, Math.min(CARDS_PER_PAGE, nCards - cardStart)) : nCards;
    const cols = paged ? CARDS_PER_PAGE : Math.max(1, nCards);
    const cards = [];
    if (cardVisible > 0) {
      const cw = (w - 2 * m - gap * (cols - 1)) / cols;
      for (let i = 0; i < cardVisible; i++) cards.push({ x: m + i * (cw + gap), y: cardsTop, w: cw, h: cardH });
    }
    const nav = [];
    const nw = w / NAV_ITEMS.length;
    for (let i = 0; i < NAV_ITEMS.length; i++) nav.push({ x: i * nw, y: navY, w: nw, h: navH });
    return {
      margin: m, gap: gap,
      hudTop: hudTop, hudH: hudH, hudBottom: hudBottom,
      capsuleBottom: menuButton ? round2(menuButton.bottom) : null,
      infoTop: rowTop, infoFullTop: infoFullTop, infoMiniTop: infoMiniTop, infoH: infoH,
      stackTop: rowTop, collapsed: collapsed,
      tipTop: infoFullTop, tipH: infoH,
      tabsTop: tabsTop, tabH: tabH,
      stripTop: hasStrip ? infoFullTop : null, stripH: hasStrip ? infoH : 0,
      cardsTop: cardsTop, cardH: cardH, cardsBottom: cardsBottom, pagerH: pagerH,
      cardStart: cardStart, cardVisible: cardVisible, cardPage: pageIdx, cardPages: cardPages, paged: paged,
      pagerY: cardsTop - 8,
      navY: navY, navH: navH, navBaseH: navBaseH,
      panelX: 8, panelY: hudBottom + 8, panelW: w - 16, panelH: Math.max(120, navY - 8 - (hudBottom + 8)),
      tabs: tabs, cards: cards, nav: nav
    };
  }
  function viewportOf(L) {
    const top = L.hudBottom;
    const bottom = L.stackTop;
    return {
      top: round2(top), bottom: round2(bottom),
      height: round2(Math.max(1, bottom - top)),
      width: round2(w), winHeight: round2(h), collapsed: collapsed
    };
  }
  function notifyViewport(L) {
    const vp = viewportOf(L);
    const key = [vp.width, vp.winHeight, vp.top, vp.bottom, vp.collapsed ? 1 : 0].join('|');
    lastViewport = vp;
    if (key === lastViewSig) return;
    lastViewSig = key;
    if (!onViewport) return;
    try { onViewport(vp); } catch (e) { noteError('onViewport', e); }
  }
  function drawHud(H, L, warn) {
    const top = L.hudTop;
    const bottom = L.hudBottom;
    ctx.fillStyle = COLORS.hudBg;
    ctx.fillRect(0, 0, w, bottom);
    ctx.fillStyle = COLORS.line;
    ctx.fillRect(0, bottom - 1, w, 1);
    const ax = 24;
    const ay = top + 28;
    ctx.save();
    ctx.strokeStyle = COLORS.line3;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(ax, ay, 15, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ax, ay - 4.5, 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ax, ay + 10, 7.5, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
    ctx.restore();
    const sx = 2, sy = round2(top + 6);
    settingsEntryRect = { x: sx, y: sy, w: 44, h: 44 };
    if (panel === 'settings') {
      ctx.save(); ctx.strokeStyle = COLORS.cyan; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(ax, ay, 18, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }
    hits.push({ kind: 'settingsEntry', x: sx, y: sy, w: 44, h: 44 });
    const warnOn = !!warn && warnT > 0;
    const shake = warnOn ? Math.sin(animT * 46) * 2 * Math.min(1, warnT / 0.6) : 0;
    drawRocketGlyph(50 + shake, top + 19, 6.5, warnOn ? COLORS.new : COLORS.tok);
    drawText(H.heightText, 63, top + 19, { size: 12, weight: 700, color: warnOn ? COLORS.new : COLORS.ink });
    drawGemGlyph(50, top + 39, 6, COLORS.cyan);
    drawText(H.gemsText, 63, top + 39, { size: 12, weight: 700, color: COLORS.ink });
    const midL = 94;
    const midR = w - 122;
    const midW = Math.max(80, midR - midL);
    const cxMid = midL + midW / 2;
    drawText(H.themeName, cxMid, top + 11, { size: 9, weight: 700, color: COLORS.ink3, align: 'center', maxWidth: midW });
    const nameSize = fitSize(H.tierName, midW, 15, 10, 700);
    drawText(H.tierName, cxMid, top + 28, { size: nameSize, weight: 700, color: COLORS.ink, align: 'center', maxWidth: midW });
    const incSize = fitSize('每分钟收入 ' + H.incomeText, midW, 10, 8, 600);
    drawText('每分钟收入 ' + H.incomeText, cxMid, top + 45, { size: incSize, weight: 600, color: COLORS.ink2, align: 'center', maxWidth: midW });
    const bw = 112;
    const bh = 40;
    const bx = w - 8 - bw;
    const by = top + 8;
    fillRR(bx, by, bw, bh, 5, COLORS.cashBg, COLORS.out, 1.2);
    drawBankGlyph(bx + 15, by + bh / 2, COLORS.out);
    const cashSize = fitSize(H.cashText, bw - 38, 15, 9.5, 700);
    drawText(H.cashText, bx + bw - 8, by + bh / 2 + 0.5, { size: cashSize, weight: 700, color: COLORS.out, align: 'right', maxWidth: bw - 38 });
  }
  function drawInfoRow(sheet, tip, strip, L, orbitEntry, recEntry) {
    const x = L.margin;
    const y = L.infoTop;
    const bw = w - 2 * L.margin;
    const bh = L.infoH;
    fillRR(x, y, bw, bh, 4, COLORS.tipBg, COLORS.line2, 1);
    const tx = x + bw - 5 - TOGGLE_W;
    const ty = y + Math.round((bh - TOGGLE_H) / 2);
    fillRR(tx, ty, TOGGLE_W, TOGGLE_H, 4, COLORS.tabOffBg, COLORS.line2, 1);
    drawText(sheet.toggleText, tx + TOGGLE_W / 2, ty + TOGGLE_H / 2 + 0.5, {
      size: 10.5, weight: 700, color: COLORS.ink2, align: 'center', maxWidth: TOGGLE_W - 8
    });
    hits.push({ kind: 'panelToggle', x: tx, y: ty, w: TOGGLE_W, h: TOGGLE_H });
    sheet.toggleRect = { x: round2(tx), y: round2(ty), w: TOGGLE_W, h: TOGGLE_H };
    let contentR = tx - 6;
    let btnRight = tx;
    if (orbit && orbitEntry) {
      const ex = btnRight - 6 - TOGGLE_W;
      fillRR(ex, ty, TOGGLE_W, TOGGLE_H, 4, orbitEntry.pending ? COLORS.btnOnBg : COLORS.tabOffBg, orbitEntry.pending ? COLORS.tok : COLORS.line2, 1);
      drawText(i18n.ORBIT.ENTRY, ex + TOGGLE_W / 2 - (orbitEntry.pending ? 3 : 0), ty + TOGGLE_H / 2 + 0.5, {
        size: 10.5, weight: 700, color: orbitEntry.pending ? COLORS.tok : COLORS.ink2, align: 'center', maxWidth: TOGGLE_W - 10
      });
      if (orbitEntry.pending) drawDot(ex + TOGGLE_W - 7, ty + 6, 3, COLORS.new);
      hits.push({ kind: 'orbitEntry', x: ex, y: ty, w: TOGGLE_W, h: TOGGLE_H });
      orbitEntryRect = { x: round2(ex), y: round2(ty), w: TOGGLE_W, h: TOGGLE_H };
      btnRight = ex;
      contentR = ex - 6;
    }
    if (atrium) {
      const ax2 = btnRight - 6 - TOGGLE_W;
      fillRR(ax2, ty, TOGGLE_W, TOGGLE_H, 4, COLORS.tabOffBg, COLORS.line2, 1);
      drawText(i18n.ATRIUM.ENTRY, ax2 + TOGGLE_W / 2, ty + TOGGLE_H / 2 + 0.5, {
        size: 10.5, weight: 700, color: COLORS.ink2, align: 'center', maxWidth: TOGGLE_W - 8
      });
      hits.push({ kind: 'atriumEntry', x: ax2, y: ty, w: TOGGLE_W, h: TOGGLE_H });
      atriumEntryRect = { x: round2(ax2), y: round2(ty), w: TOGGLE_W, h: TOGGLE_H };
      btnRight = ax2;
      contentR = ax2 - 6;
    }
    if (recovery && recEntry) {
      const rx2 = btnRight - 6 - TOGGLE_W;
      fillRR(rx2, ty, TOGGLE_W, TOGGLE_H, 4, recEntry.paused ? COLORS.warnBg : COLORS.tabOffBg, recEntry.paused ? COLORS.tok : COLORS.line2, 1);
      drawText(recEntry.label, rx2 + TOGGLE_W / 2, ty + TOGGLE_H / 2 + 0.5, {
        size: fitSize(recEntry.label, TOGGLE_W - 8, 10.5, 8.5, 700), weight: 700,
        color: recEntry.paused ? COLORS.tok : COLORS.ink2, align: 'center', maxWidth: TOGGLE_W - 8
      });
      hits.push({ kind: 'recoveryEntry', x: rx2, y: ty, w: TOGGLE_W, h: TOGGLE_H });
      recoveryEntryRect = { x: round2(rx2), y: round2(ty), w: TOGGLE_W, h: TOGGLE_H };
      contentR = rx2 - 6;
    }
    if (sheet.collapsed) {
      const maxW = contentR - (x + 8);
      const cSize = fitSize(sheet.collapsedText, maxW, 11.5, 8.5, 600);
      drawText(sheet.collapsedText, x + 10, y + bh / 2 + 0.5, { size: cSize, weight: 600, color: COLORS.ink2, maxWidth: maxW });
      return;
    }
    if (strip && L.stripTop != null) {
      const leftMax = contentR - (x + 8);
      const leftSize = fitSize(strip.left, leftMax, 10.5, 8, 700);
      drawText(strip.left, x + 8, y + bh / 2 + 0.5, { size: leftSize, weight: 700, color: strip.warn ? COLORS.tok : COLORS.ink, maxWidth: leftMax });
      const lw = Math.min(measure(strip.left, leftSize, 700), leftMax);
      const rMax = contentR - (x + 8 + lw + 10);
      if (rMax >= 44) {
        const rightSize = fitSize(strip.right, rMax, 10, 7.5, 600);
        drawText(strip.right, contentR, y + bh / 2 + 0.5, {
          size: rightSize, weight: 600, color: strip.warn ? COLORS.tok : (strip.protected ? COLORS.tok : COLORS.ink3), align: 'right', maxWidth: rMax
        });
      }
      return;
    }
    if (!tip || !tip.text) return;
    let txx = x + 10;
    if (tip.fresh) {
      fillRR(x + 6, y + 7, 22, 16, 3, COLORS.cyan, null, 0);
      drawText('新', x + 17, y + 12 + 3.5, { size: 10, weight: 700, color: COLORS.inkDark, align: 'center' });
      txx = x + 34;
    }
    const maxW = contentR - txx;
    const size = fitSize(tip.text, maxW, 11.5, 8.5, 600);
    drawText(tip.text, txx, y + bh / 2 + 0.5, { size: size, weight: 600, color: COLORS.ink, maxWidth: maxW });
  }
  function drawTabs(tabs, L) {
    for (let i = 0; i < tabs.length; i++) {
      const t = tabs[i];
      const r = L.tabs[i];
      if (t.active) fillRR(r.x, r.y, r.w, r.h, 4, COLORS.cyan, null, 0);
      else fillRR(r.x, r.y, r.w, r.h, 4, COLORS.tabOffBg, COLORS.line2, 1);
      const size = fitSize(t.label, r.w - 12, 12.5, 8.5, 700);
      drawText(t.label, r.x + r.w / 2, r.y + r.h / 2 + 0.5, {
        size: size, weight: 700,
        color: t.active ? COLORS.inkDark : COLORS.ink2,
        align: 'center', maxWidth: r.w - 10
      });
    }
  }
  function drawCards(cards, L) {
    const start = L.cardStart || 0;
    const end = Math.min(cards.length, start + L.cardVisible);
    if (focusCard) motionCounts.framesFocus++;
    if (pulseFx) motionCounts.framesPulse++;
    if (shakeFx) motionCounts.framesShake++;
    for (let i = start; i < end; i++) {
      const c = cards[i];
      const r = L.cards[i - start];
      const pad = 8;
      const innerX = r.x + pad;
      const innerW = r.w - pad * 2;
      const isPulse = pulseFx && pulseFx.id === c.id;
      const isShake = shakeFx && shakeFx.id === c.id;
      let sx = 0;
      if (isShake) { const sp = p01(shakeFx, MOTION.shakeMs / 1000); sx = Math.sin(sp * Math.PI * 3) * MOTION.shakeAmp * (1 - sp); }
      ctx.save();
      if (sx) ctx.translate(sx, 0);
      fillRR(r.x, r.y, r.w, r.h, 5, COLORS.cardBg, COLORS.cardLine, 1);
      if (focusCard && focusCard.id === c.id) {
        ctx.save();
        ctx.globalAlpha = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin((Date.now() / 1000) * 12.566));
        fillRR(r.x - 1, r.y - 1, r.w + 2, r.h + 2, 6, null, COLORS.tok, 1.5);
        ctx.restore();
      }
      if (c.isNew) {
        ctx.beginPath();
        ctx.arc(r.x + r.w - 9, r.y + 9, 3, 0, Math.PI * 2);
        ctx.fillStyle = COLORS.new;
        ctx.fill();
      }
      const titleMaxW = innerW - (c.isNew ? 8 : 0);
      const nameSize = fitSize(c.name, titleMaxW, 12.5, 9, 700);
      drawText(c.name, innerX, r.y + 17, {
        size: nameSize, weight: 700,
        color: c.kind === 'lock' ? COLORS.ink2 : COLORS.ink,
        maxWidth: titleMaxW
      });
      if (c.kind === 'up') {
        if (c.lvText) drawText(c.lvText, innerX, r.y + 32, { size: 10, weight: 600, color: COLORS.ink3, maxWidth: innerW });
        const barY = r.y + 40;
        ctx.fillStyle = COLORS.line2;
        ctx.fillRect(innerX, barY, innerW, 3);
        if (c.lvp != null) {
          ctx.fillStyle = COLORS.cyan;
          ctx.fillRect(innerX, barY, Math.max(1, innerW * clamp(c.lvp, 0, 1)), 3);
        }
        if (c.now || c.next) {
          const baseY = r.y + 58;
          const nextText = c.next || '';
          const combo = c.now + (nextText ? ' → ' + nextText : '');
          const sz = fitSize(combo, innerW, 12.5, 8, 700);
          drawText(c.now, innerX, baseY, { size: sz, weight: 700, color: COLORS.ink, maxWidth: innerW });
          if (nextText) {
            const nowW = measure(c.now, sz, 700);
            const gap = Math.max(2, Math.round(sz * 0.22));
            const x2 = innerX + Math.min(nowW, innerW * 0.56) + gap;
            drawText('→', x2, baseY, { size: sz, weight: 700, color: COLORS.teal });
            const arrowW = measure('→', sz, 700);
            const nextX = x2 + arrowW + gap;
            drawText(nextText, nextX, baseY, { size: sz, weight: 700, color: COLORS.out, maxWidth: Math.max(8, innerX + innerW - nextX) });
          }
          if (c.unitText) {
            const uSize = fitSize(c.unitText, innerW, 8.5, 7.5, 600);
            drawText(c.unitText, innerX, r.y + 73, { size: uSize, weight: 600, color: COLORS.ink3, maxWidth: innerW });
          }
        }
      } else if (c.kind === 'lock') {
        if (c.ben) {
          const lines = wrapLines(c.ben, innerW, 9.5, 600, 2);
          for (let li = 0; li < lines.length; li++) {
            drawText(lines[li], innerX, r.y + 32 + li * 12, { size: 9.5, weight: 600, color: COLORS.ink2, maxWidth: innerW });
          }
        }
        if (c.prog != null) {
          const barY = r.y + 60;
          ctx.fillStyle = COLORS.line2;
          ctx.fillRect(innerX, barY, innerW, 3);
          ctx.fillStyle = COLORS.tok;
          ctx.fillRect(innerX, barY, Math.max(1, innerW * clamp(c.prog, 0, 1)), 3);
        }
      }
      const btnH = 22;
      const btnY = r.y + r.h - btnH - 6;
      const btnOn = !!c.can;
      fillRR(innerX, btnY, innerW, btnH, 4, btnOn ? COLORS.btnOnBg : COLORS.btnOffBg, btnOn ? COLORS.out : COLORS.line2, 1);
      const priceSize = fitSize(c.priceText, innerW - 8, 11, 8, 700);
      drawText(c.priceText, r.x + r.w / 2, btnY + btnH / 2 + 0.5, {
        size: priceSize, weight: 700,
        color: btnOn ? COLORS.out : COLORS.ink3,
        align: 'center', maxWidth: innerW - 8
      });
      if (isPulse) {
        const pp = p01(pulseFx, MOTION.pulseMs / 1000);
        ctx.save(); ctx.globalAlpha = (1 - pp) * MOTION.pulseAlpha;
        fillRR(r.x - 1, r.y - 1, r.w + 2, r.h + 2, 6, null, COLORS.out, 1.5 + (1 - pp));
        ctx.restore();
      }
      ctx.restore();
    }
  }
  function drawPager(L) {
    if (!L.paged || !(L.cardPages > 1)) return;
    const total = L.cardPages;
    const cy = L.pagerY;
    for (let i = 0; i < total; i++) {
      const active = i === L.cardPage;
      const dw = active ? 10 : 4;
      const dx = w / 2 + (i - (total - 1) / 2) * 12 - dw / 2;
      ctx.fillStyle = active ? COLORS.cyan : COLORS.line2;
      rrect(dx, cy - 1.5, dw, 3, 1.5);
      ctx.fill();
    }
  }
  function drawToast(t, L) {
    if (!t) return;
    const x = L.margin;
    const bw = w - 2 * L.margin;
    const bh = 34;
    const slideMs = MOTION.toastSlideMs / 1000;
    const toastSec = relMod.TRACK.toastMs / 1000;
    const slide = t.remain > (toastSec - slideMs) ? clamp((toastSec - t.remain) / slideMs, 0, 1) : 1;
    const y = L.hudBottom + 6 - (1 - slide) * MOTION.toastDy;
    ctx.save();
    ctx.globalAlpha = 0.35 + 0.65 * slide;
    fillRR(x, y, bw, bh, 5, COLORS.warnBg, COLORS.new, 1);
    fillRR(x, y + 4, 3, bh - 8, 1.5, COLORS.new, null, 0);
    const bwBtn = 66;
    const bhBtn = 24;
    const bx = x + bw - 6 - bwBtn;
    const by = y + (bh - bhBtn) / 2;
    const textX = x + 11;
    const maxW = Math.max(40, bx - 6 - textX);
    const size = fitSize(t.text, maxW, 11, 8, 700);
    drawText(t.text, textX, y + bh / 2 + 0.5, { size: size, weight: 700, color: COLORS.ink, maxWidth: maxW });
    fillRR(bx, by, bwBtn, bhBtn, 4, COLORS.btnOnBg, COLORS.out, 1);
    drawText(i18n.REL.TECH_BTN, bx + bwBtn / 2, by + bhBtn / 2 + 0.5, { size: 10.5, weight: 700, color: COLORS.out, align: 'center', maxWidth: bwBtn - 6 });
    ctx.restore();
    hits.push({ kind: 'toastTech', x: bx, y: by, w: bwBtn, h: bhBtn });
    t.rect = { x: round2(x), y: round2(y), w: round2(bw), h: round2(bh) };
    t.btnRect = { x: round2(bx), y: round2(by), w: round2(bwBtn), h: round2(bhBtn) };
  }
  function drawResChrome(m, L) {
    const px = L.panelX, py = L.panelY, pw = L.panelW, ph = L.panelH;
    const innerX = px + 10, innerW = pw - 20, right = px + pw - 10;
    fillRR(px, py, pw, ph, 6, COLORS.panelBg, COLORS.line2, 1);
    m.rect = { x: round2(px), y: round2(py), w: round2(pw), h: round2(ph) };
    drawText(m.title, innerX + 2, py + 26, { size: theme.TYPE.title, weight: 700, color: COLORS.ink });
    const backW = 54, backH = 28;
    const backX = right - backW, backY = py + 12;
    fillRR(backX, backY, backW, backH, 4, COLORS.tabOffBg, COLORS.line2, 1);
    drawText(i18n.RESEARCH.BACK_BTN, backX + backW / 2, backY + backH / 2 + 0.5, { size: theme.TYPE.label, weight: 700, color: COLORS.ink2, align: 'center' });
    hits.push({ kind: 'panelClose', x: backX, y: backY, w: backW, h: backH });
    m.backRect = { x: round2(backX), y: round2(backY), w: backW, h: backH };
    const labW = measure(m.gemsLabel, 10.5, 600);
    const numW = measure(m.gemsText, 13, 700);
    const chipW = 26 + labW + 6 + numW + 10;
    const chipX = backX - 8 - chipW;
    if (chipX > innerX + 60) {
      fillRR(chipX, py + 14, chipW, 24, 12, COLORS.tabOffBg, COLORS.line2, 1);
      drawGemGlyph(chipX + 13, py + 26, 4.6, COLORS.cyan);
      drawText(m.gemsLabel, chipX + 22, py + 26 + 0.5, { size: 10.5, weight: 600, color: COLORS.ink2 });
      drawText(m.gemsText, chipX + chipW - 8, py + 26 + 0.5, { size: 13, weight: 700, color: COLORS.cyan, align: 'right' });
      m.gemsRect = { x: round2(chipX), y: py + 14, w: round2(chipW), h: 24 };
    } else {
      m.gemsRect = null;
    }
    ctx.fillStyle = COLORS.line;
    ctx.fillRect(innerX, py + 50, innerW, 1);
    const tabs = m.tabs || [];
    const n = tabs.length;
    if (n > 0) {
      const ty = py + 56, th = 30, tg = 4;
      const tw = (innerW - tg * (n - 1)) / n;
      for (let i = 0; i < n; i++) {
        const t = tabs[i];
        const tx = innerX + i * (tw + tg);
        fillRR(tx, ty, tw, th, 4, t.active ? COLORS.btnOnBg : COLORS.tabOffBg, t.active ? COLORS.cyan : COLORS.line2, 1);
        drawText(t.label, tx + tw / 2, ty + th / 2 + 0.5, {
          size: fitSize(t.label, tw - 8, 11, 8.5, 700), weight: 700,
          color: t.active ? COLORS.cyan : COLORS.ink2, align: 'center', maxWidth: tw - 8
        });
        t.rect = { x: round2(tx), y: round2(ty), w: round2(tw), h: th };
        hits.push({ kind: 'resTab', id: t.id, x: tx, y: ty, w: tw, h: th });
      }
    }
    return { px: px, py: py, pw: pw, ph: ph, innerX: innerX, innerW: innerW, right: right };
  }
  function drawResRocketHeader(rk, topY, hdrH, innerX, innerW) {
    const R = i18n.RESEARCH;
    const x = innerX, w = innerW, y = topY;
    const tiny = hdrH < 76;
    fillRR(x, y, w, hdrH, 5, COLORS.cardBg, rk.current ? COLORS.cyan : COLORS.line, 1);
    const gx = x + 21, gy = y + (tiny ? 26 : 30);
    drawRocketGlyph(gx, gy, tiny ? 5.4 : 6.2, rk.current ? COLORS.out : (rk.unlocked ? COLORS.teal : COLORS.line3));
    if (rk.current) {
      ctx.fillStyle = COLORS.tok;
      ctx.beginPath();
      ctx.moveTo(gx - 3, gy + (tiny ? 8.5 : 9.5));
      ctx.lineTo(gx, gy + (tiny ? 13.5 : 15.5));
      ctx.lineTo(gx + 3, gy + (tiny ? 8.5 : 9.5));
      ctx.closePath();
      ctx.fill();
    }
    const flyW = tiny ? 72 : 78, flyH = tiny ? 24 : 28;
    const flyX = x + w - 10 - flyW, flyY = y + (tiny ? 7 : 8);
    fillRR(flyX, flyY, flyW, flyH, 4, rk.unlocked ? COLORS.btnOnBg : COLORS.btnOffBg,
      rk.current ? COLORS.cyan : (rk.unlocked ? COLORS.out : COLORS.line2), 1);
    drawText(rk.flyLabel, flyX + flyW / 2, flyY + flyH / 2 + 0.5, {
      size: fitSize(rk.flyLabel, flyW - 8, tiny ? 10 : 10.5, 8, 700), weight: 700,
      color: rk.current ? COLORS.cyan : (rk.unlocked ? COLORS.out : COLORS.ink3), align: 'center', maxWidth: flyW - 8
    });
    rk.flyRect = { x: round2(flyX), y: round2(flyY), w: flyW, h: flyH };
    hits.push({ kind: 'resRocketFly', id: rk.selectedId, x: flyX, y: flyY, w: flyW, h: flyH });
    const infoL = x + 34;
    const infoR = flyX - 6;
    const arW = 22, arH = tiny ? 22 : 26, arY = y + (tiny ? 7 : 9);
    const prevX = infoL, nextX = infoR - arW;
    fillRR(prevX, arY, arW, arH, 4, COLORS.tabOffBg, COLORS.line2, 1);
    drawArrowGlyph(prevX + arW / 2, arY + arH / 2, 2, tiny ? 3.8 : 4.4, rk.prevOn ? COLORS.ink : COLORS.line3);
    rk.prevRect = { x: round2(prevX), y: round2(arY), w: arW, h: arH };
    hits.push({ kind: 'resRocketPrev', x: prevX, y: arY, w: arW, h: arH });
    fillRR(nextX, arY, arW, arH, 4, COLORS.tabOffBg, COLORS.line2, 1);
    drawArrowGlyph(nextX + arW / 2, arY + arH / 2, 0, tiny ? 3.8 : 4.4, rk.nextOn ? COLORS.ink : COLORS.line3);
    rk.nextRect = { x: round2(nextX), y: round2(arY), w: arW, h: arH };
    hits.push({ kind: 'resRocketNext', x: nextX, y: arY, w: arW, h: arH });
    const nameX = prevX + arW + 8;
    const nameMaxW = Math.max(30, nextX - 6 - nameX);
    drawText(rk.name, nameX, y + (tiny ? 19 : 23), {
      size: fitSize(rk.name, nameMaxW, tiny ? 12.5 : 14, 9.5, 700), weight: 700,
      color: rk.unlocked ? COLORS.ink : COLORS.ink2, maxWidth: nameMaxW
    });
    const row2Y = y + (tiny ? 38 : 48);
    const nd = rk.dots.length;
    const dotStep = nd > 0 ? Math.min(tiny ? 14 : 16, (w - 24) / nd) : 0;
    const dotsW = nd > 0 ? dotStep * (nd - 1) : 0;
    const dotsStart = x + w - 12 - dotsW;
    const rangeMaxW = Math.max(60, dotsStart - 8 - (x + 12));
    drawText(rk.rangeText, x + 12, row2Y, {
      size: fitSize(rk.rangeText, rangeMaxW, tiny ? 9.6 : 10.5, 8, 700), weight: 700,
      color: rk.current ? COLORS.cyan : (rk.unlocked ? COLORS.teal : COLORS.ink2), maxWidth: rangeMaxW
    });
    for (let i = 0; i < nd; i++) {
      const d = rk.dots[i];
      const cx = dotsStart + i * dotStep;
      const rad = d.selected ? (tiny ? 3.4 : 3.8) : (tiny ? 2.3 : 2.6);
      ctx.beginPath();
      ctx.arc(cx, row2Y, rad, 0, Math.PI * 2);
      ctx.fillStyle = d.current ? COLORS.out : (d.unlocked ? (d.selected ? COLORS.cyan : COLORS.ink2) : (d.selected ? COLORS.line3 : COLORS.line2));
      ctx.fill();
      if (d.selected) {
        ctx.beginPath();
        ctx.arc(cx, row2Y, rad + (tiny ? 2.2 : 2.6), 0, Math.PI * 2);
        ctx.strokeStyle = d.unlocked ? COLORS.cyan : COLORS.line3;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      const hw = 14;
      d.rect = { x: round2(cx - hw / 2), y: round2(row2Y - 9), w: hw, h: 18 };
      hits.push({ kind: 'resRocketDot', id: d.id, index: d.index, x: cx - hw / 2, y: row2Y - 9, w: hw, h: 18 });
    }
    drawText(rk.hint, x + 12, y + (tiny ? 53 : 68), {
      size: fitSize(rk.hint, w - 24, tiny ? 9 : 9.6, 7.5, 600), weight: 600,
      color: COLORS.ink3, maxWidth: w - 24
    });
    rk.rect = { x: round2(x), y: round2(y), w: round2(w), h: round2(hdrH) };
  }
  function drawResearch(m, L) {
    if (!m) return;
    const c = drawResChrome(m, L);
    const px = c.px, py = c.py, pw = c.pw, ph = c.ph, innerX = c.innerX, innerW = c.innerW;
    const R = i18n.RESEARCH;
    const slots = m.slots || [];
    const sn = slots.length;
    const stripY = py + 94;
    const slotH = 46, slotG = 4;
    const slotW = sn > 0 ? (innerW - slotG * (sn - 1)) / sn : 0;
    for (let i = 0; i < sn; i++) {
      const sl = slots[i];
      const sx = innerX + i * (slotW + slotG);
      fillRR(sx, stripY, slotW, slotH, 4, sl.selected ? COLORS.cardBg : COLORS.tabOffBg, sl.selected ? COLORS.cyan : COLORS.line2, sl.selected ? 1.5 : 1);
      drawText(R.SLOT_N(sl.num), sx + slotW / 2, stripY + 15, {
        size: 9.5, weight: 700, color: sl.selected ? COLORS.cyan : COLORS.ink2, align: 'center', maxWidth: slotW - 6
      });
      const subColor = sl.state === 'running' ? (sl.selected ? COLORS.cyan : COLORS.ink) : COLORS.ink3;
      drawText(sl.subText, sx + slotW / 2, stripY + 33, {
        size: fitSize(sl.subText, slotW - 6, 10.5, 8, 700), weight: 700,
        color: subColor, align: 'center', maxWidth: slotW - 6
      });
      sl.rect = { x: round2(sx), y: round2(stripY), w: round2(slotW), h: slotH };
      hits.push({ kind: 'resSlot', slot: sl.index, x: sx, y: stripY, w: slotW, h: slotH });
    }
    const d = m.detail || null;
    const dX = innerX, dY = stripY + slotH + 6, dW = innerW, dH = 72;
    const hideDetail = !!(m.rocket && d && d.kind === 'idle' && (ph < 540 || !m.rocket.unlocked));
    if (d && hideDetail) d.rect = null;
    if (d && !hideDetail) {
      fillRR(dX, dY, dW, dH, 5, COLORS.cardBg, d.kind === 'running' ? COLORS.cyan : COLORS.line, 1);
      const cL = dX + 12, cR = dX + dW - 12, cW = cR - cL;
      if (d.kind === 'running') {
        drawText(d.name, cL, dY + 18, { size: 12.5, weight: 700, color: COLORS.ink, maxWidth: cW - 96 });
        drawText(d.lvText, cR, dY + 18, { size: 11, weight: 700, color: COLORS.cyan, align: 'right' });
        ctx.fillStyle = COLORS.line2;
        ctx.fillRect(cL, dY + 25, cW, 5);
        ctx.fillStyle = COLORS.cyan;
        ctx.fillRect(cL, dY + 25, Math.max(1, cW * clamp(d.progress, 0, 1)), 5);
        const btnH = 30;
        const btnY = dY + 37;
        const adW = 92, finW = 96, gap = 6;
        const finX = cR - finW;
        const adX = finX - gap - adW;
        fillRR(adX, btnY, adW, btnH, 4, d.adOn ? COLORS.btnOnBg : COLORS.btnOffBg, d.adOn ? COLORS.out : COLORS.line2, 1);
        if (d.adSub) {
          drawText(d.adLabel, adX + adW / 2, btnY + 11, {
            size: fitSize(d.adLabel, adW - 10, 10, 8, 700), weight: 700,
            color: d.adOn ? COLORS.out : COLORS.ink3, align: 'center', maxWidth: adW - 10
          });
          drawText(d.adSub, adX + adW / 2, btnY + 23, { size: 8.5, weight: 600, color: d.adOn ? COLORS.ink2 : COLORS.ink3, align: 'center' });
        } else {
          drawText(d.adLabel, adX + adW / 2, btnY + btnH / 2 + 0.5, {
            size: fitSize(d.adLabel, adW - 10, 10.5, 8, 700), weight: 700,
            color: d.adOn ? COLORS.out : COLORS.ink3, align: 'center', maxWidth: adW - 10
          });
        }
        d.adRect = { x: round2(adX), y: round2(btnY), w: adW, h: btnH };
        if (d.adTappable) hits.push({ kind: 'resAdCut', slot: d.slot, x: adX, y: btnY, w: adW, h: btnH });
        const finBg = d.finishArmed ? COLORS.tipBg : (d.finishOn ? COLORS.btnOnBg : COLORS.btnOffBg);
        const finLine = d.finishArmed ? COLORS.tok : (d.finishOn ? COLORS.out : COLORS.line2);
        fillRR(finX, btnY, finW, btnH, 4, finBg, finLine, d.finishArmed ? 1.5 : 1);
        drawText(d.finishLabel, finX + finW / 2, btnY + btnH / 2 + 0.5, {
          size: fitSize(d.finishLabel, finW - 10, 10.5, 8, 700), weight: 700,
          color: d.finishArmed ? COLORS.tok : (d.finishOn ? COLORS.out : COLORS.ink3), align: 'center', maxWidth: finW - 10
        });
        d.finishRect = { x: round2(finX), y: round2(btnY), w: finW, h: btnH };
        hits.push({ kind: 'resFinish', slot: d.slot, x: finX, y: btnY, w: finW, h: btnH });
        drawText(d.timerText, cL, btnY + btnH / 2 + 0.5, {
          size: fitSize(d.timerText, Math.max(40, adX - 8 - cL), 10.5, 8, 700), weight: 700,
          color: COLORS.ink2, maxWidth: Math.max(40, adX - 8 - cL)
        });
      } else if (d.kind === 'locked') {
        drawText(d.title, cL, dY + 24, { size: 12.5, weight: 700, color: COLORS.ink, maxWidth: cW - 126 });
        drawText(d.hint, cL, dY + 44, { size: 10, weight: 600, color: COLORS.ink2, maxWidth: cW - 126 });
        const ubW = 114, ubH = 30;
        const ubX = cR - ubW, ubY = dY + 21;
        fillRR(ubX, ubY, ubW, ubH, 4, d.unlockOn ? COLORS.btnOnBg : COLORS.btnOffBg, d.unlockOn ? COLORS.out : COLORS.line2, 1);
        drawText(d.unlockLabel, ubX + ubW / 2, ubY + ubH / 2 + 0.5, {
          size: fitSize(d.unlockLabel, ubW - 10, 10.5, 8, 700), weight: 700,
          color: d.unlockOn ? COLORS.out : COLORS.ink3, align: 'center', maxWidth: ubW - 10
        });
        d.unlockRect = { x: round2(ubX), y: round2(ubY), w: ubW, h: ubH };
        hits.push({ kind: 'resUnlock', slot: d.slot, x: ubX, y: ubY, w: ubW, h: ubH });
      } else {
        drawText(d.title, cL, dY + 26, { size: 12.5, weight: 700, color: COLORS.ink, maxWidth: cW });
        drawText(d.hint, cL, dY + 46, { size: 10.5, weight: 600, color: COLORS.ink2, maxWidth: cW });
      }
      d.rect = { x: round2(dX), y: round2(dY), w: round2(dW), h: dH };
    }
    let rowsTop = dY + dH + 8;
    if (m.rocket) {
      const hdrH = ph < 540 ? 60 : 86;
      const hdrY = hideDetail ? dY : (dY + dH + 6);
      drawResRocketHeader(m.rocket, hdrY, hdrH, innerX, innerW);
      rowsTop = hdrY + hdrH + 8;
    }
    const rows = m.rows || [];
    const limitY = py + ph - 64;
    const n = rows.length;
    const rg = n >= 3 ? 6 : 8;
    let rowH = n > 0 ? Math.floor((limitY - rowsTop - rg * (n - 1)) / n) : 0;
    rowH = clamp(rowH, m.rocket ? 40 : 46, 84);
    for (let i = 0; i < n; i++) {
      const it = rows[i];
      const ry = rowsTop + i * (rowH + rg);
      if (ry + rowH > limitY + 1) break;
      fillRR(innerX, ry, innerW, rowH, 5, COLORS.cardBg, it.on ? COLORS.cyan : COLORS.line, 1);
      const pips = Array.isArray(it.pips) ? it.pips : null;
      const tiny = rowH < 56 && !!pips;
      const big = rowH >= 76;
      const btnW = tiny ? 84 : 92, btnH = tiny ? 28 : 32;
      const btnX = innerX + innerW - 10 - btnW;
      const btnY = ry + Math.round((rowH - btnH) / 2);
      const rL = innerX + 12;
      const rowRight = btnX - 8;
      const lineMaxW = Math.max(60, rowRight - rL);
      const nameY = tiny ? (ry + 12.5) : (ry + Math.round(rowH * (big ? 0.26 : 0.25)) + 0.5);
      const tagH = tiny ? 13 : 15;
      let nameRight = rowRight;
      let tagW = 0, tagX = 0;
      if (it.tag) {
        tagW = measure(it.tag, tiny ? 8 : 8.5, 700) + 10;
        tagX = nameRight - tagW;
        nameRight = tagX - 4;
      }
      let pipW = 0, pipX = 0, pipS = 0, pipG = 2;
      if (pips && pips.length) {
        pipS = tiny ? 5 : 6;
        pipW = pips.length * pipS + (pips.length - 1) * pipG;
        pipX = nameRight - pipW;
        nameRight = pipX - 5;
      }
      const nameMaxW = Math.max(44, nameRight - rL);
      const nameSize = fitSize(it.name, nameMaxW, big ? 13.5 : (tiny ? 11.5 : 12), 9, 700);
      drawText(it.name, rL, nameY, { size: nameSize, weight: 700, color: (it.disabled && !it.running) ? COLORS.ink2 : COLORS.ink, maxWidth: nameMaxW });
      if (pips && pips.length) {
        const py0 = nameY - pipS / 2;
        for (let j = 0; j < pips.length; j++) {
          fillRR(pipX + j * (pipS + pipG), py0, pipS, pipS, 1.5, pips[j] ? COLORS.cyan : COLORS.line2, null, 0);
        }
      }
      if (it.tag) {
        const tc = it.tagKind === 'best' ? COLORS.tok : (it.tagKind === 'gain' ? COLORS.out : COLORS.cyan);
        fillRR(tagX, nameY - tagH / 2, tagW, tagH, 7, it.tagKind === 'best' ? COLORS.tipBg : COLORS.tabOffBg,
          it.tagKind === 'best' ? COLORS.tok : COLORS.line2, 1);
        drawText(it.tag, tagX + tagW / 2, nameY + 0.5, {
          size: fitSize(it.tag, tagW - 6, tiny ? 8 : 8.5, 7, 700), weight: 700, color: tc, align: 'center'
        });
      }
      const l2Y = nameY + (big ? 20 : (tiny ? 12 : 16));
      drawText(it.lvText + ' · ' + it.effectText, rL, l2Y, { size: big ? 10 : (tiny ? 8.6 : 9), weight: 600, color: COLORS.ink2, maxWidth: lineMaxW });
      const l3Y = l2Y + (big ? 19 : (tiny ? 11 : 15));
      if (it.line3) drawText(it.line3, rL, l3Y, { size: big ? 10 : (tiny ? 8.6 : 9.5), weight: 600, color: it.running ? COLORS.cyan : COLORS.ink3, maxWidth: lineMaxW });
      fillRR(btnX, btnY, btnW, btnH, 5, it.on ? COLORS.btnOnBg : COLORS.btnOffBg, it.on ? COLORS.out : COLORS.line2, 1);
      drawText(it.btn, btnX + btnW / 2, btnY + btnH / 2 + 0.5, {
        size: fitSize(it.btn, btnW - 10, tiny ? 10 : 11, 8, 700), weight: 700,
        color: it.on ? COLORS.out : COLORS.ink3, align: 'center', maxWidth: btnW - 10
      });
      it.rect = { x: round2(innerX), y: round2(ry), w: round2(innerW), h: round2(rowH) };
      it.btnRect = { x: round2(btnX), y: round2(btnY), w: btnW, h: btnH };
      if (it.tappable) hits.push({ kind: 'resStart', id: it.id, x: btnX, y: btnY, w: btnW, h: btnH });
    }
    const noteSize = fitSize(m.footNote, innerW - 4, 9.3, 7.5, 600);
    drawText(m.footNote, innerX + 2, py + ph - 30, { size: noteSize, weight: 600, color: COLORS.ink3, maxWidth: innerW - 4 });
    if (m.msg) {
      const tw = Math.min(pw - 40, Math.max(120, measure(m.msg, 11, 700) + 30));
      const bx = px + Math.round((pw - tw) / 2);
      const by = py + ph - 62;
      fillRR(bx, by, tw, 26, 13, COLORS.tipBg, COLORS.tok, 1);
      drawText(m.msg, px + pw / 2, by + 13 + 0.5, {
        size: fitSize(m.msg, tw - 16, 11, 8.5, 700), weight: 700, color: COLORS.tok, align: 'center', maxWidth: tw - 16
      });
    }
  }
  function drawResearchConfirm(m, L) {
    if (!m || !m.confirm) return;
    const c = m.confirm;
    const px = L.panelX, py = L.panelY, pw = L.panelW, ph = L.panelH;
    ctx.fillStyle = COLORS.modalDim;
    ctx.fillRect(0, 0, w, h);
    const bw = Math.min(pw - 32, 300);
    const bh = 156;
    const bx = Math.round((w - bw) / 2);
    const by = Math.round(py + (ph - bh) / 2);
    fillRR(bx, by, bw, bh, 8, COLORS.cardBg, COLORS.line3, 1);
    drawText(c.title, bx + bw / 2, by + 28, { size: 14.5, weight: 700, color: COLORS.ink, align: 'center', maxWidth: bw - 28 });
    const lines = wrapLines(c.text, bw - 40, 10.5, 600, 3);
    for (let i = 0; i < lines.length; i++) {
      drawText(lines[i], bx + bw / 2, by + 54 + i * 17, { size: 10.5, weight: 600, color: COLORS.ink2, align: 'center', maxWidth: bw - 40 });
    }
    const btnH = 34, btnY = by + bh - 44, gap = 8;
    const okW = 136, canW = 108;
    const canX = bx + Math.round((bw - (okW + canW + gap)) / 2);
    const okX = canX + canW + gap;
    fillRR(canX, btnY, canW, btnH, 5, COLORS.tabOffBg, COLORS.line2, 1);
    drawText(c.cancelLabel, canX + canW / 2, btnY + btnH / 2 + 0.5, { size: theme.TYPE.label, weight: 700, color: COLORS.ink2, align: 'center' });
    fillRR(okX, btnY, okW, btnH, 5, COLORS.btnOnBg, COLORS.out, 1);
    drawText(c.okLabel, okX + okW / 2, btnY + btnH / 2 + 0.5, {
      size: fitSize(c.okLabel, okW - 12, 11.5, 8.5, 700), weight: 700, color: COLORS.out, align: 'center', maxWidth: okW - 12
    });
    c.boxRect = { x: bx, y: by, w: bw, h: bh };
    c.cancelRect = { x: round2(canX), y: round2(btnY), w: canW, h: btnH };
    c.okRect = { x: round2(okX), y: round2(btnY), w: okW, h: btnH };
    hits.push({ kind: 'resConfirmCancel', x: canX, y: btnY, w: canW, h: btnH });
    hits.push({ kind: 'resConfirmOk', x: okX, y: btnY, w: okW, h: btnH });
  }
  function drawLab(lab, L) {
    if (!lab) return;
    const c = drawResChrome(lab, L);
    const px = c.px;
    const py = c.py;
    const pw = c.pw;
    const ph = c.ph;
    const innerX = c.innerX;
    const innerW = c.innerW;
    const right = c.right;
    if (!lab.node || !lab.stats) return;
    const n = lab.node;
    const cardX = innerX;
    const cardW = innerW;
    let cy = py + 94;
    const cardH = 244;
    fillRR(cardX, cy, cardW, cardH, 6, COLORS.cardBg, COLORS.cardLine, 1);
    const cL = cardX + 12;
    const cR = cardX + cardW - 12;
    const cW = cR - cL;
    drawText(n.name, cL, cy + 24, { size: 15, weight: 700, color: COLORS.ink, maxWidth: cW - 80 });
    drawText(n.lvText, cR, cy + 24, { size: 12, weight: 700, color: COLORS.cyan, align: 'right' });
    ctx.fillStyle = COLORS.line2;
    ctx.fillRect(cL, cy + 40, cW, 5);
    ctx.fillStyle = COLORS.cyan;
    ctx.fillRect(cL, cy + 40, Math.max(1, cW * clamp(n.lvp, 0, 1)), 5);
    drawText(n.rateLine, cL, cy + 66, { size: 14, weight: 700, color: COLORS.ink, maxWidth: cW });
    const descLines = wrapLines(n.desc, cW, 11, 600, 4);
    for (let i = 0; i < descLines.length; i++) {
      drawText(descLines[i], cL, cy + 88 + i * 16, { size: 11, weight: 600, color: COLORS.ink2, maxWidth: cW });
    }
    const protY = cy + 88 + descLines.length * 16 + 8;
    drawText(n.protectText, cL, protY, { size: 11.5, weight: 700, color: n.protectLeft > 0 ? COLORS.tok : COLORS.ink3, maxWidth: cW });
    const btnH = 36;
    const btnX = cL;
    const btnW = cW;
    const btnY = cy + cardH - btnH - 12;
    const btnOn = !!n.can;
    fillRR(btnX, btnY, btnW, btnH, 5, btnOn ? COLORS.btnOnBg : COLORS.btnOffBg, btnOn ? COLORS.out : COLORS.line2, 1);
    const priceSize = fitSize(n.priceText, btnW - 16, 13, 9.5, 700);
    drawText(n.priceText, btnX + btnW / 2, btnY + btnH / 2 + 0.5, {
      size: priceSize, weight: 700, color: btnOn ? COLORS.out : COLORS.ink3, align: 'center', maxWidth: btnW - 16
    });
    hits.push({ kind: 'relBuy', x: btnX, y: btnY, w: btnW, h: btnH });
    lab.buyRect = { x: round2(btnX), y: round2(btnY), w: round2(btnW), h: round2(btnH) };
    lab.rect = { x: round2(px), y: round2(py), w: round2(pw), h: round2(ph) };
    lab.cardRect = { x: round2(cardX), y: round2(cy), w: round2(cardW), h: round2(cardH) };
    cy += cardH + 10;
    const statsH = 30 + lab.stats.rows.length * 24 + 8;
    fillRR(cardX, cy, cardW, statsH, 6, COLORS.cardBg, COLORS.cardLine, 1);
    drawText(lab.stats.title, cL, cy + 20, { size: 12, weight: 700, color: COLORS.ink2 });
    for (let i = 0; i < lab.stats.rows.length; i++) {
      const row = lab.stats.rows[i];
      const ry = cy + 44 + i * 24;
      drawText(row.label, cL, ry, { size: 11.5, weight: 600, color: COLORS.ink3 });
      drawText(row.value, cR, ry, { size: 12, weight: 700, color: COLORS.ink, align: 'right', maxWidth: cW * 0.6 });
    }
    cy += statsH + 10;
    const noteLines = [];
    for (let i = 0; i < lab.notes.length; i++) {
      const ls = wrapLines(lab.notes[i], cW, 10.5, 600, 2);
      for (let j = 0; j < ls.length; j++) noteLines.push(ls[j]);
    }
    const availH = Math.max(0, py + ph - 8 - cy);
    let noteH = 18 + noteLines.length * 15 + 8;
    let showLines = noteLines.length;
    if (noteH > availH) {
      noteH = availH;
      showLines = Math.max(0, Math.floor((availH - 26) / 15));
    }
    if (noteH >= 24 && showLines > 0) {
      fillRR(cardX, cy, cardW, noteH, 6, COLORS.tipBg, COLORS.line, 1);
      for (let i = 0; i < showLines; i++) {
        drawText(noteLines[i], cL, cy + 18 + i * 15, { size: 10.5, weight: 600, color: COLORS.ink3, maxWidth: cW });
      }
    }
  }
  function drawOrbit(o, L) {
    if (!o) return;
    const px = L.panelX, py = L.panelY, pw = L.panelW, ph = L.panelH;
    const innerX = px + 10, innerW = pw - 20, right = px + pw - 10;
    fillRR(px, py, pw, ph, 6, COLORS.panelBg, COLORS.line2, 1);
    o.rect = { x: round2(px), y: round2(py), w: round2(pw), h: round2(ph) };
    if (o.view === 'play' && o.play) drawOrbitPlay(o, px, py, pw, ph, innerX, innerW, right);
    else drawOrbitSelect(o, px, py, pw, ph, innerX, innerW, right);
    drawOrbitMsg(o, px, py, pw, ph);
  }
  function drawOrbitMsg(o, px, py, pw, ph) {
    if (!o.adMsg) return;
    const tw = Math.min(pw - 40, Math.max(130, measure(o.adMsg, 11, 700) + 30));
    const bx = px + Math.round((pw - tw) / 2);
    const by = o.view === 'play' ? py + ph - 75 : py + ph - 40;
    fillRR(bx, by, tw, 26, 13, COLORS.tipBg, COLORS.tok, 1);
    drawText(o.adMsg, px + pw / 2, by + 13 + 0.5, {
      size: fitSize(o.adMsg, tw - 16, 11, 8.5, 700), weight: 700, color: COLORS.tok, align: 'center', maxWidth: tw - 16
    });
  }
  function drawOrbitSelect(o, px, py, pw, ph, innerX, innerW, right) {
    const cx0 = innerX, cw0 = innerW;
    drawText(o.title, innerX + 2, py + 26, { size: theme.TYPE.title, weight: 700, color: COLORS.ink });
    const backW = 54, backH = 28;
    const backX = right - backW, backY = py + 12;
    fillRR(backX, backY, backW, backH, 4, COLORS.tabOffBg, COLORS.line2, 1);
    drawText(i18n.ORBIT.BACK_BTN, backX + backW / 2, backY + backH / 2 + 0.5, { size: theme.TYPE.label, weight: 700, color: COLORS.ink2, align: 'center' });
    hits.push({ kind: 'panelClose', x: backX, y: backY, w: backW, h: backH });
    o.backRect = { x: round2(backX), y: round2(backY), w: backW, h: backH };
    const ptsLabel = i18n.ORBIT.POINTS;
    const labW = measure(ptsLabel, 10.5, 600);
    const numW = measure(o.pointsText, 13, 700);
    const chipW = 22 + labW + 6 + numW + 10;
    const chipX = backX - 8 - chipW;
    if (chipX > innerX + 78) {
      fillRR(chipX, py + 14, chipW, 24, 12, COLORS.cashBg, COLORS.line2, 1);
      drawStarGlyph(chipX + 12, py + 26, 5.5, COLORS.tok);
      drawText(ptsLabel, chipX + 21, py + 26 + 0.5, { size: 10.5, weight: 600, color: COLORS.ink2 });
      drawText(o.pointsText, chipX + chipW - 8, py + 26 + 0.5, { size: 13, weight: 700, color: COLORS.tok, align: 'right' });
    }
    ctx.fillStyle = COLORS.line;
    ctx.fillRect(innerX, py + 50, innerW, 1);
    const d = o.daily;
    const dy = py + 60, dh = 92;
    fillRR(cx0, dy, cw0, dh, 6, COLORS.cardBg, d.done ? COLORS.line2 : COLORS.cardLine, 1);
    drawText(d.title, cx0 + 12, dy + 24, { size: 14, weight: 700, color: COLORS.ink });
    const titleW = measure(d.title, 14, 700);
    drawText(d.key, cx0 + 24 + titleW, dy + 24, { size: 10.5, weight: 600, color: COLORS.ink3, maxWidth: Math.max(30, cw0 - titleW - 150) });
    const btnW = 124, btnH = 34;
    const btnX = cx0 + cw0 - 12 - btnW, btnY = dy + Math.round((dh - btnH) / 2);
    const hasBtn = d.btnKind !== 'none';
    const btnOn = hasBtn && !(d.btnKind === 'orbitDouble' && o.adBusy);
    fillRR(btnX, btnY, btnW, btnH, 5, btnOn ? COLORS.btnOnBg : COLORS.btnOffBg, btnOn ? COLORS.out : COLORS.line2, 1);
    const btnLabel = (d.btnKind === 'orbitDouble' && o.adBusy) ? i18n.ORBIT.AD_BUSY : d.btn;
    drawText(btnLabel, btnX + btnW / 2, btnY + btnH / 2 + 0.5, {
      size: fitSize(btnLabel, btnW - 14, 12, 9, 700), weight: 700, color: btnOn ? COLORS.out : COLORS.ink3, align: 'center', maxWidth: btnW - 14
    });
    if (hasBtn) hits.push({ kind: d.btnKind, x: btnX, y: btnY, w: btnW, h: btnH });
    o.dailyBtnRect = { x: round2(btnX), y: round2(btnY), w: btnW, h: btnH };
    const descMaxW = Math.max(60, btnX - 12 - (cx0 + 12));
    const descLines = wrapLines(d.desc, descMaxW, 10.5, 600, 2);
    for (let i = 0; i < descLines.length; i++) {
      drawText(descLines[i], cx0 + 12, dy + 48 + i * 16, { size: 10.5, weight: 600, color: d.done ? COLORS.out : COLORS.ink2, maxWidth: descMaxW });
    }
    let ly = dy + dh + 10;
    drawText(o.levelsTitle, cx0 + 2, ly + 12, { size: 12, weight: 700, color: COLORS.ink2 });
    drawText(o.levelsProgress, cx0 + cw0 - 2, ly + 12, { size: 11, weight: 600, color: COLORS.ink3, align: 'right' });
    ly += 22;
    const cols = 6, gap = 6;
    const rows = Math.max(1, Math.ceil(o.levels.length / cols));
    const availH = Math.max(60, py + ph - 8 - ly);
    const cellH = clamp(Math.floor((availH - (rows - 1) * gap) / rows), 26, 42);
    const cellW = (cw0 - (cols - 1) * gap) / cols;
    o.levelsRects = [];
    for (let i = 0; i < o.levels.length; i++) {
      const lv = o.levels[i];
      const gx = cx0 + (i % cols) * (cellW + gap);
      const gy = ly + Math.floor(i / cols) * (cellH + gap);
      let bg = COLORS.tabOffBg, line = COLORS.line2, col = COLORS.ink, bd = 1;
      if (lv.status === 'locked') { bg = COLORS.btnOffBg; line = COLORS.line; col = COLORS.ink3; }
      else if (lv.status === 'solved') { bg = COLORS.btnOnBg; line = COLORS.out; col = COLORS.out; }
      else if (lv.status === 'skipped') { bg = COLORS.tabOffBg; line = COLORS.line3; col = COLORS.ink2; }
      if (lv.current && lv.status !== 'solved') { line = COLORS.cyan; bd = 1.5; }
      fillRR(gx, gy, cellW, cellH, 4, bg, line, bd);
      drawText(lv.label, gx + cellW / 2, gy + cellH / 2 + 0.5, { size: 12.5, weight: 700, color: col, align: 'center' });
      if (lv.status === 'solved') drawCheckGlyph(gx + cellW - 9, gy + 8, 3.2, COLORS.out);
      else if (lv.status === 'skipped') drawDot(gx + cellW - 8, gy + 8, 2, COLORS.tok);
      else if (lv.status === 'locked') drawLockGlyph(gx + cellW - 9, gy + 8, 3.4, COLORS.ink3);
      lv.rect = { x: round2(gx), y: round2(gy), w: round2(cellW), h: round2(cellH) };
      o.levelsRects.push(lv.rect);
      hits.push({ kind: 'orbitLevel', index: i, x: gx, y: gy, w: cellW, h: cellH });
    }
    const gridBottom = ly + (rows - 1) * (cellH + gap) + cellH;
    const noteTop = gridBottom + 12;
    const noteAvail = py + ph - 8 - noteTop;
    if (noteAvail >= 32) {
      const noteLines = wrapLines(i18n.ORBIT.RULE_NOTE, cw0 - 24, 10.5, 600, 2);
      const noteH = Math.min(noteAvail, 18 + noteLines.length * 16 + 6);
      fillRR(cx0, noteTop, cw0, noteH, 6, COLORS.tipBg, COLORS.line, 1);
      const show = Math.max(0, Math.min(noteLines.length, Math.floor((noteH - 18) / 16)));
      for (let i = 0; i < show; i++) {
        drawText(noteLines[i], cx0 + 12, noteTop + 18 + i * 16, { size: 10.5, weight: 600, color: COLORS.ink3, maxWidth: cw0 - 24 });
      }
    }
  }
  function drawOrbitPlay(o, px, py, pw, ph, innerX, innerW, right) {
    const pl = o.play;
    const headY = py + 12, headH = 28;
    const listW = 56;
    fillRR(innerX, headY, listW, headH, 4, COLORS.tabOffBg, COLORS.line2, 1);
    drawText(i18n.ORBIT.LIST_BTN, innerX + listW / 2, headY + headH / 2 + 0.5, { size: theme.TYPE.label, weight: 700, color: COLORS.ink2, align: 'center' });
    hits.push({ kind: 'orbitList', x: innerX, y: headY, w: listW, h: headH });
    o.listRect = { x: round2(innerX), y: round2(headY), w: listW, h: headH };
    const closeW = 50;
    const closeX = right - closeW;
    fillRR(closeX, headY, closeW, headH, 4, COLORS.tabOffBg, COLORS.line2, 1);
    drawText(i18n.ORBIT.CLOSE_BTN, closeX + closeW / 2, headY + headH / 2 + 0.5, { size: theme.TYPE.label, weight: 700, color: COLORS.ink2, align: 'center' });
    hits.push({ kind: 'panelClose', x: closeX, y: headY, w: closeW, h: headH });
    o.closeRect = { x: round2(closeX), y: round2(headY), w: closeW, h: headH };
    const numW = measure(o.pointsText, 12, 700);
    const chipW = 14 + numW;
    const chipX = closeX - 8 - chipW;
    drawStarGlyph(chipX + 6, py + 26, 4.5, COLORS.tok);
    drawText(o.pointsText, chipX + 14, py + 26 + 0.5, { size: 12, weight: 700, color: COLORS.tok });
    const titleL = innerX + listW + 8;
    const titleR = chipX - 8;
    const titleMax = Math.max(40, titleR - titleL);
    drawText(pl.titleText, (titleL + titleR) / 2, py + 26 + 0.5, {
      size: fitSize(pl.titleText, titleMax, 14.5, 9.5, 700), weight: 700, color: COLORS.ink, align: 'center', maxWidth: titleMax
    });
    ctx.fillStyle = COLORS.line;
    ctx.fillRect(innerX, py + 50, innerW, 1);
    const topY = py + 56;
    const bottomLimit = py + ph - 8;
    const ctrlH = 40;
    const lineH = 20;
    const rowY = bottomLimit - ctrlH;
    const lineY = rowY - 4 - lineH;
    const boardAvailH = Math.max(80, lineY - 6 - topY);
    const cell = Math.max(24, Math.min(56, Math.floor(Math.min((innerW - 6) / pl.w, boardAvailH / pl.h))));
    const bw = cell * pl.w, bh = cell * pl.h;
    const bx = px + Math.round((pw - bw) / 2);
    const by = topY + Math.max(0, Math.round((boardAvailH - bh) / 2));
    const cxp = function (x) { return bx + (x + 0.5) * cell; };
    const cyp = function (y) { return by + (y + 0.5) * cell; };
    fillRR(bx - 4, by - 4, bw + 8, bh + 8, 6, COLORS.cardBg, COLORS.cardLine, 1);
    ctx.save();
    ctx.strokeStyle = COLORS.line;
    ctx.lineWidth = 1;
    for (let gx = 1; gx < pl.w; gx++) {
      ctx.beginPath(); ctx.moveTo(bx + gx * cell, by); ctx.lineTo(bx + gx * cell, by + bh); ctx.stroke();
    }
    for (let gy = 1; gy < pl.h; gy++) {
      ctx.beginPath(); ctx.moveTo(bx, by + gy * cell); ctx.lineTo(bx + bw, by + gy * cell); ctx.stroke();
    }
    ctx.restore();
    for (let i = 0; i < pl.cells.length; i++) {
      const c = pl.cells[i];
      fillRR(bx + c.x * cell + 3, by + c.y * cell + 3, cell - 6, cell - 6, 4, COLORS.tabOffBg, COLORS.line2, 1);
    }
    ctx.save();
    ctx.strokeStyle = pl.linked ? COLORS.out : COLORS.teal;
    ctx.lineWidth = Math.max(2, Math.round(cell * 0.1));
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cxp(pl.ex), cyp(pl.ey));
    const beam = pl.beam || [];
    let lx = pl.ex, ly2 = pl.ey, ld = pl.ed | 0;
    for (let i = 0; i < beam.length; i++) {
      ctx.lineTo(cxp(beam[i].x), cyp(beam[i].y));
      lx = beam[i].x; ly2 = beam[i].y; ld = beam[i].d | 0;
    }
    if (!pl.linked && beam.length) {
      const nx = lx + ODX[ld], ny = ly2 + ODY[ld];
      ctx.lineTo(cxp(lx) + (cxp(nx) - cxp(lx)) * 0.45, cyp(ly2) + (cyp(ny) - cyp(ly2)) * 0.45);
    }
    ctx.stroke();
    ctx.restore();
    const hs = Math.max(12, Math.round(cell * 0.54));
    for (let i = 0; i < pl.cells.length; i++) {
      const c = pl.cells[i];
      const mx = cxp(c.x), my = cyp(c.y);
      const isHint = !!(orbitHint && orbitHint.x === c.x && orbitHint.y === c.y);
      ctx.save();
      ctx.strokeStyle = isHint ? COLORS.tok : COLORS.teal;
      ctx.lineWidth = Math.max(2.5, Math.round(cell * 0.09));
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (c.rot) { ctx.moveTo(mx - hs / 2, my - hs / 2); ctx.lineTo(mx + hs / 2, my + hs / 2); }
      else { ctx.moveTo(mx - hs / 2, my + hs / 2); ctx.lineTo(mx + hs / 2, my - hs / 2); }
      ctx.stroke();
      if (isHint) {
        ctx.strokeStyle = COLORS.tok;
        ctx.lineWidth = 1.6;
        rrect(bx + c.x * cell + 2, by + c.y * cell + 2, cell - 4, cell - 4, 4);
        ctx.stroke();
      }
      ctx.restore();
    }
    fillRR(bx + pl.ex * cell + 2, by + pl.ey * cell + 2, cell - 4, cell - 4, 5, COLORS.btnOnBg, COLORS.teal, 1.4);
    drawArrowGlyph(cxp(pl.ex), cyp(pl.ey), pl.ed, Math.round(cell * 0.2), COLORS.teal);
    const rx = cxp(pl.rx), ry = cyp(pl.ry);
    const rr = Math.max(8, Math.round(cell * 0.2));
    ctx.save();
    ctx.strokeStyle = pl.linked ? COLORS.out : COLORS.ink2;
    ctx.lineWidth = Math.max(2, Math.round(cell * 0.08));
    ctx.beginPath(); ctx.arc(rx, ry, rr, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = pl.linked ? COLORS.out : COLORS.ink3;
    ctx.beginPath(); ctx.arc(rx, ry, Math.max(2, rr * 0.38), 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    o.cellRects = [];
    for (let gy = 0; gy < pl.h; gy++) {
      const row = [];
      for (let gx = 0; gx < pl.w; gx++) {
        row.push({ x: round2(bx + gx * cell), y: round2(by + gy * cell), w: cell, h: cell });
        hits.push({ kind: 'orbitCell', gx: gx, gy: gy, x: bx + gx * cell, y: by + gy * cell, w: cell, h: cell });
      }
      o.cellRects.push(row);
    }
    o.boardRect = { x: round2(bx), y: round2(by), w: round2(bw), h: round2(bh), cell: cell };
    o.ctrlRect = { x: round2(innerX), y: round2(rowY), w: round2(innerW), h: ctrlH };
    if (!pl.linked) {
      if (!o.adMsg) {
        const rightW = Math.min(120, measure(pl.statusRight, 11, 700) + 4);
        const leftMax = Math.max(60, innerW - rightW - 12);
        drawText(pl.statusLeft, innerX + 2, lineY + lineH / 2 + 0.5, {
          size: fitSize(pl.statusLeft, leftMax, 11, 8.5, 600), weight: 600,
          color: orbitHint ? COLORS.tok : COLORS.ink2, maxWidth: leftMax
        });
        drawText(pl.statusRight, innerX + innerW - 2, lineY + lineH / 2 + 0.5, { size: 11, weight: 700, color: COLORS.ink3, align: 'right', maxWidth: rightW });
      }
      const n = pl.controls.length;
      const gap = 6;
      const btnW = (innerW - gap * (n - 1)) / n;
      o.ctrlRects = {};
      o.resultRects = null;
      for (let i = 0; i < n; i++) {
        const b = pl.controls[i];
        const rx2 = innerX + i * (btnW + gap), ry2 = rowY;
        fillRR(rx2, ry2, btnW, ctrlH, 5, b.on ? COLORS.tabOffBg : COLORS.btnOffBg, b.on ? COLORS.line3 : COLORS.line, 1);
        drawText(b.label, rx2 + btnW / 2, ry2 + ctrlH / 2 + 0.5, { size: 12.5, weight: 700, color: b.on ? COLORS.ink : COLORS.ink3, align: 'center' });
        b.rect = { x: round2(rx2), y: round2(ry2), w: round2(btnW), h: ctrlH };
        o.ctrlRects[b.id] = b.rect;
        hits.push({ kind: b.id, x: rx2, y: ry2, w: btnW, h: ctrlH });
      }
    } else {
      if (!o.adMsg) {
        drawText(pl.resultText, innerX + innerW / 2, lineY + lineH / 2 + 0.5, {
          size: fitSize(pl.resultText, innerW - 8, 14, 10, 700), weight: 700, color: COLORS.out, align: 'center', maxWidth: innerW - 8
        });
      }
      const n = pl.resultButtons.length;
      const gap = 8;
      const btnW = n > 0 ? Math.min(200, (innerW - gap * (n - 1)) / n) : 0;
      const totalW = btnW * n + gap * (n - 1);
      const sx = innerX + Math.round((innerW - totalW) / 2);
      o.ctrlRects = null;
      o.resultRects = {};
      for (let i = 0; i < n; i++) {
        const b = pl.resultButtons[i];
        const rx3 = sx + i * (btnW + gap), ry3 = rowY;
        const primary = b.on && (b.id === 'orbitDouble' || b.id === 'orbitNext');
        fillRR(rx3, ry3, btnW, ctrlH, 5, b.on ? (primary ? COLORS.btnOnBg : COLORS.tabOffBg) : COLORS.btnOffBg, b.on ? (primary ? COLORS.out : COLORS.line3) : COLORS.line, 1);
        drawText(b.label, rx3 + btnW / 2, ry3 + ctrlH / 2 + 0.5, {
          size: fitSize(b.label, btnW - 12, 12.5, 9, 700), weight: 700, color: b.on ? (primary ? COLORS.out : COLORS.ink) : COLORS.ink3, align: 'center', maxWidth: btnW - 12
        });
        b.rect = { x: round2(rx3), y: round2(ry3), w: round2(btnW), h: ctrlH };
        o.resultRects[b.id] = b.rect;
        if (b.on) hits.push({ kind: b.id, x: rx3, y: ry3, w: btnW, h: ctrlH });
      }
    }
  }
  function drawAtrium(o, L) {
    if (!o) return;
    const px = L.panelX, py = L.panelY, pw = L.panelW, ph = L.panelH;
    const innerX = px + 10, innerW = pw - 20, right = px + pw - 10;
    fillRR(px, py, pw, ph, 6, COLORS.panelBg, COLORS.line2, 1);
    o.rect = { x: round2(px), y: round2(py), w: round2(pw), h: round2(ph) };
    drawText(o.title, innerX + 2, py + 26, { size: theme.TYPE.title, weight: 700, color: COLORS.ink });
    const backW = 54, backH = 28;
    const backX = right - backW, backY = py + 12;
    fillRR(backX, backY, backW, backH, 4, COLORS.tabOffBg, COLORS.line2, 1);
    drawText(i18n.ATRIUM.BACK_BTN, backX + backW / 2, backY + backH / 2 + 0.5, { size: theme.TYPE.label, weight: 700, color: COLORS.ink2, align: 'center' });
    hits.push({ kind: 'panelClose', x: backX, y: backY, w: backW, h: backH });
    o.backRect = { x: round2(backX), y: round2(backY), w: backW, h: backH };
    const ptsLabel = i18n.ATRIUM.POINTS;
    const labW = measure(ptsLabel, 10.5, 600);
    const numW = measure(o.pointsText, 13, 700);
    const chipW = 22 + labW + 6 + numW + 10;
    const chipX = backX - 8 - chipW;
    if (chipX > innerX + 72) {
      fillRR(chipX, py + 14, chipW, 24, 12, COLORS.cashBg, COLORS.line2, 1);
      drawStarGlyph(chipX + 12, py + 26, 5.5, COLORS.tok);
      drawText(ptsLabel, chipX + 21, py + 26 + 0.5, { size: 10.5, weight: 600, color: COLORS.ink2 });
      drawText(o.pointsText, chipX + chipW - 8, py + 26 + 0.5, { size: 13, weight: 700, color: COLORS.tok, align: 'right' });
    }
    ctx.fillStyle = COLORS.line;
    ctx.fillRect(innerX, py + 50, innerW, 1);
    drawText(o.titleLine, innerX + 2, py + 70, { size: 11.5, weight: 700, color: o.hasTitle ? COLORS.tok : COLORS.ink3, maxWidth: Math.max(60, innerW - 96) });
    drawText(o.collectText, right - 2, py + 70, { size: 10.5, weight: 600, color: COLORS.ink3, align: 'right' });
    const tabsTop = py + 82, tabH = 30, tGap = 5;
    const tw = (innerW - tGap * (o.slots.length - 1)) / Math.max(1, o.slots.length);
    o.tabRects = [];
    for (let i = 0; i < o.slots.length; i++) {
      const sl = o.slots[i];
      const gx = innerX + i * (tw + tGap);
      fillRR(gx, tabsTop, tw, tabH, 4, sl.active ? COLORS.cyan : COLORS.tabOffBg, sl.active ? null : COLORS.line2, 1);
      drawText(sl.label, gx + tw / 2, tabsTop + tabH / 2 + 0.5, {
        size: fitSize(sl.label, tw - 8, 11, 8.5, 700), weight: 700,
        color: sl.active ? COLORS.inkDark : COLORS.ink2, align: 'center', maxWidth: tw - 8
      });
      if (sl.itemId) drawDot(gx + tw - 7, tabsTop + 6, 2.2, sl.active ? COLORS.inkDark : COLORS.tok);
      sl.rect = { x: round2(gx), y: round2(tabsTop), w: round2(tw), h: tabH };
      o.tabRects.push(sl.rect);
      hits.push({ kind: 'atriumSlot', id: sl.id, x: gx, y: tabsTop, w: tw, h: tabH });
    }
    const curY = tabsTop + tabH + 6;
    drawText(o.currentText, innerX + 2, curY + 13, { size: 11, weight: 600, color: COLORS.ink2, maxWidth: Math.max(60, innerW - 60) });
    o.clearRect = null;
    if (o.canClear) {
      const cw2 = 46, ch2 = 22;
      const cx2 = right - cw2, cy2 = curY + 2;
      fillRR(cx2, cy2, cw2, ch2, 4, COLORS.tabOffBg, COLORS.line2, 1);
      drawText(o.clearText, cx2 + cw2 / 2, cy2 + ch2 / 2 + 0.5, { size: 10.5, weight: 700, color: COLORS.ink2, align: 'center' });
      hits.push({ kind: 'atriumClear', x: cx2, y: cy2, w: cw2, h: ch2 });
      o.clearRect = { x: round2(cx2), y: round2(cy2), w: cw2, h: ch2 };
    }
    const rowsTop = curY + 26;
    const limitY = py + ph - 80;
    const n = o.rows.length;
    const rg = 6;
    const rowH = n > 0 ? clamp(Math.floor((limitY - rowsTop - rg * (n - 1)) / n), 40, 58) : 0;
    const rowX = px + 10, rowW = pw - 20;
    for (let i = 0; i < n; i++) {
      const it = o.rows[i];
      const ry = rowsTop + i * (rowH + rg);
      fillRR(rowX, ry, rowW, rowH, 5, COLORS.cardBg, it.on ? COLORS.cardLine : COLORS.line, 1);
      const rL = rowX + 10;
      const btnW = 78, btnH = Math.min(26, rowH - 12);
      const btnX = rowX + rowW - 10 - btnW;
      const btnY = ry + Math.round((rowH - btnH) / 2);
      const tMaxW = Math.max(40, btnX - 8 - rL);
      const nameSize = fitSize(it.name, tMaxW, 12.5, 9.5, 700);
      drawText(it.name, rL, ry + Math.round(rowH * 0.36) + 0.5, { size: nameSize, weight: 700, color: it.owned ? COLORS.ink : COLORS.ink2, maxWidth: tMaxW });
      const dl = wrapLines(it.descLine, tMaxW, 10, 600, 1);
      drawText(dl[0] || '', rL, ry + Math.round(rowH * 0.72) + 1.5, { size: 10, weight: 600, color: (it.cost > 0 && !it.owned && !it.affordable) ? COLORS.ink3 : COLORS.ink2, maxWidth: tMaxW });
      fillRR(btnX, btnY, btnW, btnH, 4, it.on ? COLORS.btnOnBg : COLORS.btnOffBg, it.on ? COLORS.out : COLORS.line2, 1);
      drawText(it.btn, btnX + btnW / 2, btnY + btnH / 2 + 0.5, {
        size: fitSize(it.btn, btnW - 10, 11, 8.5, 700), weight: 700,
        color: it.on ? COLORS.out : COLORS.ink3, align: 'center', maxWidth: btnW - 10
      });
      it.rect = { x: round2(rowX), y: round2(ry), w: round2(rowW), h: round2(rowH) };
      it.btnRect = { x: round2(btnX), y: round2(btnY), w: btnW, h: round2(btnH) };
      if (it.tappable) hits.push({ kind: 'atriumItem', id: it.id, op: it.op, x: btnX, y: btnY, w: btnW, h: btnH });
    }
    const themesSize = fitSize(o.themesLine, innerW - 4, 10.5, 8, 600);
    drawText(o.themesLine, innerX + 2, py + ph - 60, { size: themesSize, weight: 600, color: COLORS.ink2, maxWidth: innerW - 4 });
    const noteSize = fitSize(o.footNote, innerW - 4, 9.5, 7.5, 600);
    drawText(o.footNote, innerX + 2, py + ph - 44, { size: noteSize, weight: 600, color: COLORS.ink3, maxWidth: innerW - 4 });
    drawAtriumMsg(o, px, py, pw, ph);
  }
  function drawAtriumMsg(o, px, py, pw, ph) {
    if (!o.msg) return;
    const tw = Math.min(pw - 40, Math.max(120, measure(o.msg, 11, 700) + 30));
    const bx = px + Math.round((pw - tw) / 2);
    const by = py + ph - 36;
    fillRR(bx, by, tw, 26, 13, COLORS.tipBg, COLORS.tok, 1);
    drawText(o.msg, px + pw / 2, by + 13 + 0.5, {
      size: fitSize(o.msg, tw - 16, 11, 8.5, 700), weight: 700, color: COLORS.tok, align: 'center', maxWidth: tw - 16
    });
  }
  function drawRecBanner(b, L, hasToast) {
    if (!b) return;
    const x = L.margin;
    const bw = w - 2 * L.margin;
    const bh = 34;
    const repair = b.mode === 'repair';
    const y = L.hudBottom + 6 + (hasToast ? 40 : 0);
    const alpha = b.persistent ? 1 : clamp(b.remain / 0.3, 0, 1);
    ctx.save();
    ctx.globalAlpha = 0.35 + 0.65 * alpha;
    fillRR(x, y, bw, bh, 5, repair ? COLORS.warnBg : COLORS.btnOnBg, repair ? COLORS.tok : COLORS.out, 1);
    fillRR(x, y + 4, 3, bh - 8, 1.5, repair ? COLORS.tok : COLORS.out, null, 0);
    const textX = x + 11;
    const maxW = bw - 20;
    const size = fitSize(b.text, maxW, 11, 8, 700);
    const ty = b.frac != null ? y + 14 : y + bh / 2;
    drawText(b.text, textX, ty + 0.5, { size: size, weight: 700, color: repair ? COLORS.ink : COLORS.out, maxWidth: maxW });
    if (b.frac != null) {
      const barX = x + 11;
      const barY = y + bh - 9;
      const barW = bw - 22;
      ctx.fillStyle = COLORS.line2;
      ctx.fillRect(barX, barY, barW, 3);
      ctx.fillStyle = COLORS.tok;
      ctx.fillRect(barX, barY, Math.max(1, barW * clamp(b.frac, 0, 1)), 3);
    }
    ctx.restore();
    b.rect = { x: round2(x), y: round2(y), w: round2(bw), h: round2(bh) };
  }
  function drawRecovery(o, L) {
    if (!o) return;
    const px = L.panelX, py = L.panelY, pw = L.panelW, ph = L.panelH;
    const innerX = px + 10, innerW = pw - 20, right = px + pw - 10;
    fillRR(px, py, pw, ph, 6, COLORS.panelBg, COLORS.line2, 1);
    o.rect = { x: round2(px), y: round2(py), w: round2(pw), h: round2(ph) };
    drawText(o.title, innerX + 2, py + 26, { size: theme.TYPE.title, weight: 700, color: COLORS.ink });
    const backW = 54, backH = 28;
    const backX = right - backW, backY = py + 12;
    fillRR(backX, backY, backW, backH, 4, COLORS.tabOffBg, COLORS.line2, 1);
    drawText(i18n.RECOVERY.BACK_BTN, backX + backW / 2, backY + backH / 2 + 0.5, { size: theme.TYPE.label, weight: 700, color: COLORS.ink2, align: 'center' });
    hits.push({ kind: 'panelClose', x: backX, y: backY, w: backW, h: backH });
    o.backRect = { x: round2(backX), y: round2(backY), w: backW, h: backH };
    const labW = measure(o.cashLabel, 10.5, 600);
    const numW = measure(o.cashText, 13, 700);
    const chipW = 20 + labW + 6 + numW + 10;
    const chipX = backX - 8 - chipW;
    if (chipX > innerX + 70) {
      fillRR(chipX, py + 14, chipW, 24, 12, COLORS.cashBg, COLORS.line2, 1);
      drawText(o.cashLabel, chipX + 10, py + 26 + 0.5, { size: 10.5, weight: 600, color: COLORS.ink2 });
      drawText(o.cashText, chipX + chipW - 8, py + 26 + 0.5, { size: 13, weight: 700, color: COLORS.out, align: 'right' });
    }
    ctx.fillStyle = COLORS.line;
    ctx.fillRect(innerX, py + 50, innerW, 1);
    const cardX = innerX, cardW = innerW;
    const cy = py + 58;
    const cardH = 78;
    fillRR(cardX, cy, cardW, cardH, 6, COLORS.cardBg, o.paused ? COLORS.tok : COLORS.cardLine, 1);
    const rcx = cardX + 38, rcy = cy + cardH / 2, rr = 21;
    drawRing(rcx, rcy, rr, o.ringFrac, o.paused ? COLORS.tok : COLORS.out, COLORS.line2, 5);
    drawText(o.ringText, rcx, rcy + 0.5, {
      size: fitSize(o.ringText, rr * 1.6, 12, 8.5, 700), weight: 700,
      color: o.paused ? COLORS.tok : COLORS.out, align: 'center', maxWidth: rr * 1.7
    });
    const tL = rcx + rr + 12;
    const tW = Math.max(60, cardX + cardW - 12 - tL);
    const statusLines = wrapLines(o.statusLine, tW, 12, 700, 2);
    for (let i = 0; i < statusLines.length; i++) {
      drawText(statusLines[i], tL, cy + 22 + i * 16, { size: 12, weight: 700, color: o.paused ? COLORS.tok : COLORS.ink, maxWidth: tW });
    }
    const noteTop = cy + 22 + statusLines.length * 16 + 4;
    const noteLines = wrapLines(o.repairNote, tW, 10, 600, 2);
    for (let i = 0; i < noteLines.length; i++) {
      if (noteTop + i * 13 > cy + cardH - 8) break;
      drawText(noteLines[i], tL, noteTop + i * 13, { size: 10, weight: 600, color: COLORS.ink3, maxWidth: tW });
    }
    const listTop = cy + cardH + 10;
    drawText(o.listTitle, innerX + 2, listTop + 8, { size: 12, weight: 700, color: COLORS.ink2 });
    drawText(o.collectText, right - 2, listTop + 8, { size: 11, weight: 600, color: COLORS.ink3, align: 'right' });
    const rowsTop = listTop + 22;
    const limitY = py + ph - 84;
    const n = o.rows.length;
    const rg = 8;
    const rowH = n > 0 ? clamp(Math.floor((limitY - rowsTop - rg * (n - 1)) / n), 64, 96) : 0;
    const rowX = px + 10, rowW = pw - 20;
    for (let i = 0; i < n; i++) {
      const it = o.rows[i];
      const ry = rowsTop + i * (rowH + rg);
      fillRR(rowX, ry, rowW, rowH, 5, COLORS.cardBg, it.active ? COLORS.out : (it.on ? COLORS.cardLine : COLORS.line), 1);
      const gx = rowX + 24, gy = ry + rowH / 2;
      drawSiteGlyph(it.id, gx, gy, it.active ? COLORS.out : (it.unlocked ? COLORS.ink : COLORS.ink3));
      const rL = rowX + 44;
      const btnW = 96, btnH = 32;
      const btnX = rowX + rowW - 10 - btnW;
      const btnY = ry + Math.round((rowH - btnH) / 2);
      const tMaxW = Math.max(50, btnX - 8 - rL);
      const nameSize = fitSize(it.name, tMaxW, 13, 9.5, 700);
      const nameY = ry + Math.round(rowH * 0.34) + 0.5;
      drawText(it.name, rL, nameY, { size: nameSize, weight: 700, color: (it.unlocked || it.canUnlock) ? COLORS.ink : COLORS.ink2, maxWidth: tMaxW });
      const dl = wrapLines(it.descLine, tMaxW, 10, 600, 2);
      for (let li = 0; li < dl.length; li++) {
        if (ry + Math.round(rowH * 0.6) + li * 13 > ry + rowH - 8) break;
        drawText(dl[li], rL, ry + Math.round(rowH * 0.66) + li * 13, {
          size: 10, weight: 600,
          color: (!it.unlocked && !it.canUnlock) ? COLORS.ink3 : COLORS.ink2, maxWidth: tMaxW
        });
      }
      fillRR(btnX, btnY, btnW, btnH, 5, it.on ? COLORS.btnOnBg : (it.active ? COLORS.tabOffBg : COLORS.btnOffBg), it.on ? COLORS.out : (it.active ? COLORS.line3 : COLORS.line2), 1);
      drawText(it.btn, btnX + btnW / 2, btnY + btnH / 2 + 0.5, {
        size: fitSize(it.btn, btnW - 12, 11.5, 8.5, 700), weight: 700,
        color: it.on ? COLORS.out : (it.active ? COLORS.ink2 : COLORS.ink3), align: 'center', maxWidth: btnW - 12
      });
      it.rect = { x: round2(rowX), y: round2(ry), w: round2(rowW), h: round2(rowH) };
      it.btnRect = { x: round2(btnX), y: round2(btnY), w: btnW, h: round2(btnH) };
      if (it.tappable) hits.push({ kind: 'recSite', id: it.id, op: it.op, x: btnX, y: btnY, w: btnW, h: btnH });
    }
    const noteSize = fitSize(o.footNote, innerW - 4, 9.5, 7.5, 600);
    drawText(o.footNote, innerX + 2, py + ph - 44, { size: noteSize, weight: 600, color: COLORS.ink3, maxWidth: innerW - 4 });
    drawRecoveryMsg(o, px, py, pw, ph);
  }
  function drawRecoveryMsg(o, px, py, pw, ph) {
    if (!o.msg) return;
    const tw = Math.min(pw - 40, Math.max(120, measure(o.msg, 11, 700) + 30));
    const bx = px + Math.round((pw - tw) / 2);
    const by = py + ph - 36;
    fillRR(bx, by, tw, 26, 13, COLORS.tipBg, COLORS.tok, 1);
    drawText(o.msg, px + pw / 2, by + 13 + 0.5, {
      size: fitSize(o.msg, tw - 16, 11, 8.5, 700), weight: 700, color: COLORS.tok, align: 'center', maxWidth: tw - 16
    });
  }
  function drawShop(o, L) {
    if (!o) return;
    const px = L.panelX, py = L.panelY, pw = L.panelW, ph = L.panelH;
    const innerX = px + 10, innerW = pw - 20, right = px + pw - 10;
    fillRR(px, py, pw, ph, 6, COLORS.panelBg, COLORS.line2, 1);
    o.rect = { x: round2(px), y: round2(py), w: round2(pw), h: round2(ph) };
    drawText(o.title, innerX + 2, py + 26, { size: theme.TYPE.title, weight: 700, color: COLORS.ink });
    const backW = 54, backH = 28;
    const backX = right - backW, backY = py + 12;
    fillRR(backX, backY, backW, backH, 4, COLORS.tabOffBg, COLORS.line2, 1);
    drawText(i18n.SHOP.BACK_BTN, backX + backW / 2, backY + backH / 2 + 0.5, { size: theme.TYPE.label, weight: 700, color: COLORS.ink2, align: 'center' });
    hits.push({ kind: 'panelClose', x: backX, y: backY, w: backW, h: backH });
    o.backRect = { x: round2(backX), y: round2(backY), w: backW, h: backH };
    const labW = measure(o.gemsLabel, 10.5, 600);
    const numW = measure(o.gemsText, 13, 700);
    const chipW = 26 + labW + 6 + numW + 10;
    const chipX = backX - 8 - chipW;
    if (chipX > innerX + 60) {
      fillRR(chipX, py + 14, chipW, 24, 12, COLORS.tabOffBg, COLORS.line2, 1);
      drawGemGlyph(chipX + 13, py + 26, 4.6, COLORS.cyan);
      drawText(o.gemsLabel, chipX + 22, py + 26 + 0.5, { size: 10.5, weight: 600, color: COLORS.ink2 });
      drawText(o.gemsText, chipX + chipW - 8, py + 26 + 0.5, { size: 13, weight: 700, color: COLORS.cyan, align: 'right' });
    }
    ctx.fillStyle = COLORS.line;
    ctx.fillRect(innerX, py + 50, innerW, 1);
    const rowsTop = py + 58;
    const limitY = py + ph - 64;
    const n = o.rows.length;
    const rg = 8;
    const rowH = n > 0 ? clamp(Math.floor((limitY - rowsTop - rg * (n - 1)) / n), 58, 120) : 0;
    const rowX = innerX, rowW = innerW;
    for (let i = 0; i < n; i++) {
      const it = o.rows[i];
      const ry = rowsTop + i * (rowH + rg);
      fillRR(rowX, ry, rowW, rowH, 5, COLORS.cardBg, it.on ? COLORS.cyan : COLORS.line, 1);
      const btnW = 104, btnH = 32;
      const btnX = rowX + rowW - 10 - btnW;
      const btnY = ry + Math.round((rowH - btnH) / 2);
      const rL = rowX + 12;
      const tMaxW = Math.max(60, btnX - 10 - rL);
      const nameSize = fitSize(it.name, tMaxW, 13.5, 10, 700);
      const nameY = ry + Math.round(rowH * 0.34) + 0.5;
      drawText(it.name, rL, nameY, { size: nameSize, weight: 700, color: it.disabled ? COLORS.ink2 : COLORS.ink, maxWidth: tMaxW });
      const sl = wrapLines(it.sub, tMaxW, 10, 600, rowH >= 70 ? 2 : 1);
      const sTop = ry + Math.round(rowH * 0.52);
      for (let li = 0; li < sl.length; li++) {
        if (sTop + li * 13 > ry + rowH - 8) break;
        drawText(sl[li], rL, sTop + li * 13, { size: 10, weight: 600, color: it.disabled ? COLORS.ink3 : COLORS.ink2, maxWidth: tMaxW });
      }
      fillRR(btnX, btnY, btnW, btnH, 5, it.on ? COLORS.btnOnBg : COLORS.btnOffBg, it.on ? COLORS.out : COLORS.line2, 1);
      drawText(it.btn, btnX + btnW / 2, btnY + btnH / 2 + 0.5, {
        size: fitSize(it.btn, btnW - 12, 11.5, 8, 700), weight: 700,
        color: it.on ? COLORS.out : COLORS.ink3, align: 'center', maxWidth: btnW - 12
      });
      it.rect = { x: round2(rowX), y: round2(ry), w: round2(rowW), h: round2(rowH) };
      it.btnRect = { x: round2(btnX), y: round2(btnY), w: btnW, h: round2(btnH) };
      if (it.tappable) hits.push({ kind: it.op, id: it.id, x: btnX, y: btnY, w: btnW, h: btnH });
    }
    const noteSize = fitSize(o.footNote, innerW - 4, 9.3, 7.5, 600);
    drawText(o.footNote, innerX + 2, py + ph - 30, { size: noteSize, weight: 600, color: COLORS.ink3, maxWidth: innerW - 4 });
    if (o.msg) {
      const tw = Math.min(pw - 40, Math.max(120, measure(o.msg, 11, 700) + 30));
      const bx = px + Math.round((pw - tw) / 2);
      const by = py + ph - 62;
      fillRR(bx, by, tw, 26, 13, COLORS.tipBg, COLORS.tok, 1);
      drawText(o.msg, px + pw / 2, by + 13 + 0.5, {
        size: fitSize(o.msg, tw - 16, 11, 8.5, 700), weight: 700, color: COLORS.tok, align: 'center', maxWidth: tw - 16
      });
    }
  }
  function drawSpeakerGlyph(cx, cy, muted, color) {
    ctx.save();
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 1.4; ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy - 2); ctx.lineTo(cx - 2, cy - 2); ctx.lineTo(cx + 2, cy - 5);
    ctx.lineTo(cx + 2, cy + 5); ctx.lineTo(cx - 2, cy + 2); ctx.lineTo(cx - 5, cy + 2);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx + 2, cy, 3.5, -0.8, 0.8); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx + 2, cy, 6, -0.8, 0.8); ctx.stroke();
    if (muted) { ctx.beginPath(); ctx.moveTo(cx - 5, cy - 5); ctx.lineTo(cx + 6, cy + 5); ctx.stroke(); }
    ctx.restore();
  }
  function drawSettings(o, L) {
    if (!o) return;
    const px = L.panelX, py = L.panelY, pw = L.panelW, ph = L.panelH;
    const innerX = px + 10, innerW = pw - 20, right = px + pw - 10;
    fillRR(px, py, pw, ph, 6, COLORS.panelBg, COLORS.line2, 1);
    o.rect = { x: round2(px), y: round2(py), w: round2(pw), h: round2(ph) };
    drawText(o.title, innerX + 2, py + 26, { size: theme.TYPE.title, weight: 700, color: COLORS.ink });
    const backW = 54, backH = 28, backX = right - backW, backY = py + 12;
    fillRR(backX, backY, backW, backH, 4, COLORS.tabOffBg, COLORS.line2, 1);
    drawText(o.backText, backX + backW / 2, backY + backH / 2 + 0.5, { size: theme.TYPE.label, weight: 700, color: COLORS.ink2, align: 'center' });
    hits.push({ kind: 'panelClose', x: backX, y: backY, w: backW, h: backH });
    o.backRect = { x: round2(backX), y: round2(backY), w: backW, h: backH };
    ctx.fillStyle = COLORS.line;
    ctx.fillRect(innerX, py + 50, innerW, 1);
    const rowsTop = py + 60, footH = 30, rowH = Math.max(48, Math.min(60, (py + ph - footH - rowsTop - 12) / 4));
    const rowX = innerX + 2, rowW = innerW - 4;
    for (let i = 0; i < o.rows.length; i++) {
      const row = o.rows[i], ry = rowsTop + i * rowH, cy = ry + (rowH - 8) / 2;
      const hot = o.dragKey === row.key || (row.type === 'switch' && row.on);
      fillRR(rowX, ry, rowW, rowH - 8, 5, COLORS.cardBg, hot ? COLORS.line3 : COLORS.line, 1);
      row.rect = { x: round2(rowX), y: round2(ry), w: round2(rowW), h: round2(rowH - 8) };
      if (row.type === 'slider') {
        fillRR(rowX + 6, cy - 15, 30, 30, 4, COLORS.tabOffBg, COLORS.line2, 1);
        drawSpeakerGlyph(rowX + 21, cy, row.muted, row.muted ? COLORS.ink3 : COLORS.out);
        hits.push({ kind: 'setMute', key: row.key, x: rowX + 4, y: ry + 2, w: 36, h: round2(rowH - 12) });
        row.muteRect = { x: round2(rowX + 4), y: round2(ry + 2), w: 36, h: round2(rowH - 12) };
        drawText(row.label, rowX + 46, cy - 8, { size: theme.TYPE.name, weight: 700, color: COLORS.ink });
        drawText(row.valueText, rowX + 46, cy + 9, { size: fitSize(row.valueText, 90, 10.5, 8, 600), weight: 600,
          color: row.muted ? COLORS.ink3 : (row.held ? COLORS.tok : COLORS.out), maxWidth: 90 });
        let tx0 = rowX + 142;
        const tx1 = rowX + rowW - 14;
        if (tx1 - tx0 < 70) tx0 = rowX + 128;
        ctx.save();
        if (row.held) ctx.globalAlpha = 0.45;
        ctx.fillStyle = COLORS.line3;
        ctx.fillRect(tx0, cy - 1, tx1 - tx0, 2);
        ctx.fillStyle = row.held ? COLORS.tok : (row.muted ? COLORS.line3 : COLORS.out);
        ctx.fillRect(tx0, cy - 2, (tx1 - tx0) * row.pct / 100, 4);
        const kx = tx0 + (tx1 - tx0) * row.pct / 100;
        ctx.beginPath(); ctx.arc(kx, cy, o.dragKey === row.key ? 8 : 7, 0, Math.PI * 2);
        ctx.fillStyle = COLORS.knob; ctx.fill();
        ctx.lineWidth = 2.5; ctx.strokeStyle = row.muted ? COLORS.line3 : (row.held ? COLORS.tok : COLORS.out); ctx.stroke();
        ctx.restore();
        hits.push({ kind: 'setSlide', key: row.key, x: round2(tx0), y: round2(ry), w: round2(tx1 - tx0), h: round2(rowH - 8) });
        row.track = { x0: round2(tx0), x1: round2(tx1), y: round2(cy), w: round2(tx1 - tx0), h: round2(rowH - 8) };
      } else {
        drawText(row.label, rowX + 12, row.note ? cy - 8 : cy, { size: theme.TYPE.name, weight: 700, color: COLORS.ink });
        if (row.note) drawText(row.note, rowX + 12, cy + 9, { size: theme.TYPE.note, weight: 600, color: COLORS.ink3, maxWidth: rowW - 116 });
        const swW = 46, swH = 26, swX = rowX + rowW - 12 - swW, swY = cy - 13;
        fillRR(swX, swY, swW, swH, 13, row.on ? COLORS.btnOnBg : COLORS.tabOffBg, row.on ? COLORS.out : COLORS.line3, 2);
        ctx.save();
        ctx.beginPath(); ctx.arc(row.on ? swX + swW - 13 : swX + 13, cy, 9, 0, Math.PI * 2);
        ctx.fillStyle = row.on ? COLORS.out : COLORS.ink3; ctx.fill(); ctx.restore();
        drawText(row.valueText, swX - 8, cy, { size: 10.5, weight: 600, color: row.on ? COLORS.out : COLORS.ink3, align: 'right', maxWidth: 48 });
        hits.push({ kind: 'setToggle', key: row.key, x: rowX, y: ry + 2, w: rowW, h: round2(rowH - 12) });
        row.swRect = { x: round2(swX), y: round2(swY), w: swW, h: swH };
      }
    }
    if (o.msg) {
      const by = py + ph - 46;
      fillRR(innerX, by, innerW, 26, 13, COLORS.tipBg, COLORS.line2, 1);
      drawText(o.msg, px + pw / 2, by + 13.5, { size: 10.5, weight: 700, color: COLORS.tok, align: 'center', maxWidth: innerW - 16 });
    } else {
      drawText(o.foot, px + pw / 2, py + ph - 18, { size: 9.5, weight: 600, color: COLORS.ink3, align: 'center', maxWidth: innerW });
    }
  }
  function drawOrders(o, L) {
    if (!o) return;
    const px = L.panelX, py = L.panelY, pw = L.panelW, ph = L.panelH;
    const innerX = px + 10, innerW = pw - 20, right = px + pw - 10;
    fillRR(px, py, pw, ph, 6, COLORS.panelBg, COLORS.line2, 1);
    o.rect = { x: round2(px), y: round2(py), w: round2(pw), h: round2(ph) };
    drawText(o.title, innerX + 2, py + 26, { size: theme.TYPE.title, weight: 700, color: COLORS.ink });
    const backW = 54, backH = 28;
    const backX = right - backW, backY = py + 12;
    fillRR(backX, backY, backW, backH, 4, COLORS.tabOffBg, COLORS.line2, 1);
    drawText(i18n.ORDERS.BACK_BTN, backX + backW / 2, backY + backH / 2 + 0.5, { size: theme.TYPE.label, weight: 700, color: COLORS.ink2, align: 'center' });
    hits.push({ kind: 'panelClose', x: backX, y: backY, w: backW, h: backH });
    o.backRect = { x: round2(backX), y: round2(backY), w: backW, h: backH };
    const chipW = measure(o.doneText, 11, 700) + 20;
    const chipX = backX - 8 - chipW;
    if (chipX > innerX + 50) {
      fillRR(chipX, py + 14, chipW, 24, 12, COLORS.tabOffBg, COLORS.line2, 1);
      drawText(o.doneText, chipX + chipW / 2, py + 26 + 0.5, {
        size: 11, weight: 700, color: o.allDone ? COLORS.out : COLORS.cyan, align: 'center', maxWidth: chipW - 10
      });
    }
    ctx.fillStyle = COLORS.line;
    ctx.fillRect(innerX, py + 50, innerW, 1);
    const rowsTop = py + 58;
    const footH = 44;
    const limitY = py + ph - footH - 8;
    const n = o.rows.length;
    const rg = 6;
    const rowH = n > 0 ? clamp(Math.floor((limitY - rowsTop - rg * (n - 1)) / n), 56, 96) : 0;
    const rowX = innerX, rowW = innerW;
    for (let i = 0; i < n; i++) {
      const it = o.rows[i];
      const ry = rowsTop + i * (rowH + rg);
      fillRR(rowX, ry, rowW, rowH, 5, COLORS.cardBg, it.running ? COLORS.cyan : (it.done ? COLORS.cardLine : COLORS.line), 1);
      const gx = rowX + 22, gy = ry + rowH / 2;
      if (it.done) {
        ctx.save();
        ctx.strokeStyle = COLORS.out;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(gx, gy, 10, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        drawCheckGlyph(gx, gy, 4.6, COLORS.out);
      } else if (it.running) {
        drawRing(gx, gy, 10, it.prog, COLORS.cyan, COLORS.line2, 3);
        drawText(String(i + 1), gx, gy + 0.5, { size: 9.5, weight: 700, color: COLORS.cyan, align: 'center' });
      } else {
        ctx.save();
        ctx.strokeStyle = COLORS.line2;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(gx, gy, 10, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        drawText(String(i + 1), gx, gy + 0.5, { size: 9.5, weight: 700, color: COLORS.ink3, align: 'center' });
      }
      const rL = rowX + 42;
      const rR = rowX + rowW - 10;
      const tW = rR - rL;
      const l1 = ry + Math.round(rowH * 0.24);
      const l2 = ry + Math.round(rowH * 0.48);
      const l3 = ry + Math.round(rowH * 0.73);
      const stCol = it.done ? COLORS.out : (it.running ? COLORS.cyan : COLORS.ink3);
      const stW = measure(it.statusText, 10.5, 700);
      const nameW = Math.max(40, tW - stW - 8);
      drawText(it.name, rL, l1, { size: fitSize(it.name, nameW, 12.5, 9, 700), weight: 700, color: it.done ? COLORS.ink2 : COLORS.ink, maxWidth: nameW });
      drawText(it.statusText, rR, l1, { size: 10.5, weight: 700, color: stCol, align: 'right' });
      const needLines = wrapLines(it.needLine, tW, 9.8, 600, 1);
      if (needLines.length) drawText(needLines[0], rL, l2, { size: 9.8, weight: 600, color: COLORS.ink2, maxWidth: tW });
      const rewW = it.rewardText ? Math.min(Math.floor(tW * 0.62), measure(it.rewardText, 9.5, 700) + 2) : 0;
      const progW = Math.max(40, tW - rewW - 8);
      const leftText = it.timeText ? (it.progressText + ' · ' + it.timeText) : it.progressText;
      drawText(leftText, rL, l3, {
        size: fitSize(leftText, progW, 9.6, 7.5, 600), weight: 600,
        color: it.done ? COLORS.ink3 : COLORS.ink2, maxWidth: progW
      });
      if (it.rewardText) {
        drawText(it.rewardText, rR, l3, {
          size: fitSize(it.rewardText, rewW, 9.5, 7.5, 700), weight: 700,
          color: it.done ? COLORS.out : COLORS.tok, align: 'right', maxWidth: rewW
        });
      }
      if (it.running && rowH >= 64) {
        const barX = rL, barW = tW, barY = ry + rowH - 8;
        ctx.fillStyle = COLORS.line2;
        ctx.fillRect(barX, barY, barW, 3);
        ctx.fillStyle = COLORS.cyan;
        ctx.fillRect(barX, barY, Math.max(1, barW * clamp(it.prog, 0, 1)), 3);
      }
      it.rect = { x: round2(rowX), y: round2(ry), w: round2(rowW), h: round2(rowH) };
    }
    const f1 = wrapLines(o.footAuto, innerW - 4, 9.3, 600, 1);
    const f2 = wrapLines(o.footMove, innerW - 4, 9.3, 600, 1);
    if (f1.length) drawText(f1[0], innerX + 2, py + ph - 34, { size: 9.3, weight: 600, color: COLORS.ink3, maxWidth: innerW - 4 });
    if (f2.length) drawText(f2[0], innerX + 2, py + ph - 19, { size: 9.3, weight: 600, color: o.allDone ? COLORS.out : COLORS.ink3, maxWidth: innerW - 4 });
  }
  function drawNav(L, activeNav) {
    ctx.fillStyle = COLORS.panelBg;
    ctx.fillRect(0, L.navY, w, h - L.navY);
    ctx.fillStyle = COLORS.line;
    ctx.fillRect(0, L.navY, w, 1);
    for (let i = 0; i < NAV_ITEMS.length; i++) {
      const it = NAV_ITEMS[i];
      const r = L.nav[i];
      const cx = r.x + r.w / 2;
      const cy = L.navY + 15;
      const active = activeNav === 'none' ? false : (activeNav ? it.key === activeNav : !!it.active);
      if (active) fillRR(cx - 25, L.navY + 4, 50, 40, 6, COLORS.cyan, null, 0);
      const col = active ? COLORS.inkDark : COLORS.ink3;
      drawNavIcon(it.key, cx, cy, col);
      drawText(it.label, cx, L.navY + 35, { size: theme.TYPE.note, weight: 700, color: col, align: 'center' });
    }
  }
  function signature(model) {
    const lab = model.lab;
    const orb = model.orbit;
    const atr = model.atrium;
    const slideT = model.toast && model.toast.remain > (relMod.TRACK.toastMs / 1000 - MOTION.toastSlideMs / 1000);
    const fxOn = !!(pressFx || panelFx || pulseFx || shakeFx || focusCard);
    const anim = (model.warn || slideT || fxOn) ? Math.round(animT * 30) : 0;
    let ovSig = '';
    if (overlay) { try { ovSig = overlay.signature(); } catch (e) { ovSig = ''; } }
    const parts = {
      w: Math.round(w), h: Math.round(h), tab: model.tab, page: cardPage, pages: model.cardPages,
      tabs: model.tabs.map(function (t) { return t.id + ':' + t.label + ':' + (t.active ? 1 : 0); }).join('|'),
      cards: model.cards.map(function (c) {
        return [c.id, c.kind, c.lock || '', c.name, c.lvText,
          c.lvp == null ? '' : Math.round(c.lvp * 1000),
          c.now, c.next, c.unitText, c.ben, c.priceText,
          c.can ? 1 : 0, c.max ? 1 : 0, c.isNew ? 1 : 0,
          c.prog == null ? '' : Math.round(c.prog * 100)].join('~');
      }).join('|'),
      hud: [model.hud.cashText, model.hud.incomeText, model.hud.heightText, model.hud.gemsText, model.hud.tierName, model.hud.themeName].join('~'),
      tip: (model.tip.fresh ? '1' : '0') + '~' + model.tip.text,
      panel: model.panel || '',
      star: model.star ? [model.star.page, model.star.pages, model.star.sub, model.star.ov.map(function (c) { return c.label + c.value; }).join('~'), model.star.rows.map(function (r) { return r.id + r.state + r.km + r.right + r.tag; }).join('|'), model.star.station.cur, model.star.station.next, model.star.station.ready ? 1 : 0, model.star.station.badge].join('#') : '',
      lab: lab ? [lab.tab || '', (lab.tabs || []).map(function (t) { return t.id + ':' + (t.active ? 1 : 0); }).join(','),
        lab.gemsText || '',
        lab.node ? [lab.node.level, lab.node.rateText, lab.node.nextRateText || '', lab.node.costText || '',
          lab.node.can ? 1 : 0, lab.node.protectLeft, lab.stats.wins, lab.stats.fails, lab.stats.feesText].join('~') : 'stub',
        lab.stats ? lab.stats.wins : '', lab.stats ? lab.stats.fails : ''].join('#') : '',
      research: model.research ? [
        model.research.tab, model.research.gems,
        model.research.busy ? 1 : 0, model.research.msg, model.research.armed ? 1 : 0,
        model.research.detail ? [model.research.detail.kind, model.research.detail.name || '', model.research.detail.lvText || '', model.research.detail.timerText || '',
          model.research.detail.adLabel || '', model.research.detail.adSub || '',
          model.research.detail.finishLabel || '', model.research.detail.unlockLabel || ''].join('~') : '',
        (model.research.slots || []).map(function (x) {
          return [x.index, x.state, x.subText, x.selected ? 1 : 0, Math.round(x.progress * 200)].join('~');
        }).join('|'),
        model.research.rocket ? [model.research.rocket.selectedId, model.research.rocket.index, model.research.rocket.status,
          model.research.rocket.name, model.research.rocket.rangeText, model.research.rocket.hint,
          (model.research.rocket.dots || []).map(function (d) { return (d.unlocked ? 1 : 0) + '' + (d.current ? 1 : 0) + '' + (d.selected ? 1 : 0); }).join(','),
          model.research.rocket.prevOn ? 1 : 0, model.research.rocket.nextOn ? 1 : 0].join('~') : '',
        (model.research.rows || []).map(function (x) {
          return [x.id, x.level, x.btn, x.on ? 1 : 0, x.disabled ? 1 : 0, x.lvText, x.effectText, x.line3,
            x.tag || '', (x.pips || []).map(function (p) { return p ? 1 : 0; }).join('')].join('~');
        }).join('|'),
        model.research.confirm ? [model.research.confirm.slot, model.research.confirm.gems].join('~') : ''
      ].join('#') : '',
      orbit: orb ? [
        orb.view, orb.points,
        orb.dailyPending ? 1 : 0, orb.daily.done ? 1 : 0, orb.daily.doubled ? 1 : 0, orb.daily.canDouble ? 1 : 0,
        orb.status.current, orb.status.solvedCount, orb.adBusy ? 1 : 0, orb.adMsg || '',
        orb.hint ? (orb.hint.x + ',' + orb.hint.y) : '',
        orb.play ? [
          orb.play.mode, orb.play.index, orb.play.linked ? 1 : 0, orb.play.moves, orb.play.canUndo ? 1 : 0,
          orb.play.reason || '', (orb.play.rots || []).join(''),
          (orb.play.controls || []).map(function (b) { return b.id + ':' + (b.on ? 1 : 0); }).join(','),
          (orb.play.resultButtons || []).map(function (b) { return b.id + ':' + (b.on ? 1 : 0) + ':' + b.label; }).join(','),
          orb.play.resultText || ''
        ].join('~') : ''
      ].join('|') : '',
      atrium: atr ? [
        atr.slotId, atr.points, atr.status.ownedCount, atr.status.placedCount, atr.status.title,
        JSON.stringify(atr.status.placed), atr.msg,
        (atr.rows || []).map(function (x) { return x.id + ':' + x.op + ':' + (x.on ? 1 : 0) + ':' + (x.placedSlot || '') + ':' + (x.affordable ? 1 : 0); }).join(',')
      ].join('|') : '',
      strip: model.strip ? [model.strip.left, model.strip.right, model.strip.protected ? 1 : 0, model.strip.warn ? 1 : 0].join('~') : '',
      rec: model.recovery ? [
        model.recovery.site, model.recovery.paused ? 1 : 0, model.recovery.repair.remainingSec,
        model.recovery.cash, model.recovery.msg,
        (model.recovery.rows || []).map(function (x) { return x.id + ':' + x.op + ':' + (x.on ? 1 : 0) + ':' + (x.unlocked ? 1 : 0); }).join(',')
      ].join('|') : '',
      recBanner: model.recBanner ? [model.recBanner.mode, model.recBanner.text, model.recBanner.remain > 0 ? Math.ceil(model.recBanner.remain * 10) : 0].join('|') : '',
      recEntry: model.recEntry ? model.recEntry.label : '',
      shop: model.shop ? [
        model.shop.gems, model.shop.busy ? 1 : 0, model.shop.msg,
        (model.shop.rows || []).map(function (x) {
          return [x.id, x.btn, x.sub, x.on ? 1 : 0, x.disabled ? 1 : 0].join('~');
        }).join('|')
      ].join('#') : '',
      orders: model.orders ? [
        model.orders.done, model.orders.total, model.orders.doneText,
        (model.orders.rows || []).map(function (x) {
          return [x.index, x.status, x.name, x.statusText, x.progressText, x.timeText, x.rewardText,
            Math.round(clamp(x.prog, 0, 1) * 200)].join('~');
        }).join('|')
      ].join('#') : '',
      sheet: (model.sheet.collapsed ? '1' : '0') + '~' + model.sheet.toggleText + '~' + model.sheet.collapsedText,
      toast: model.toast ? (model.toast.seq + '~' + model.toast.text) : '',
      settings: model.settings ? [model.settings.rows.map(function (r) { return r.key + ':' + (r.valueText || '') + ':' + (r.pct == null ? '' : r.pct) + ':' + (r.on ? 1 : 0); }).join('|'), model.settings.msg, model.settings.dragKey || ''].join('#') : '',
      warn: model.warn ? 1 : 0,
      anim: anim,
      focus: focusCard ? focusCard.id : '',
      ov: ovSig
    };
    return JSON.stringify(parts);
  }
  function drawPressFx() {
    if (!pressFx) return;
    const p = p01(pressFx, pressFx.dur);
    const r = pressFx.hit;
    ctx.save();
    ctx.globalAlpha = (1 - p) * MOTION.pressFill;
    rrect(r.x, r.y, r.w, r.h, 5);
    ctx.fillStyle = COLORS.cyan; ctx.fill();
    ctx.globalAlpha = (1 - p) * MOTION.pressAlpha;
    ctx.lineWidth = 1.6; ctx.strokeStyle = COLORS.cyan; ctx.stroke();
    ctx.restore();
    motionCounts.framesPress++;
  }
  function draw(force) {
    if (!ctx) return false;
    if (panelFx && !panel) panelFx = null;
    const model = buildModel();
    const L = computeLayout(model.tabs.length, model.cards.length, !!model.strip);
    lastLayout = L;
    const sig = signature(model);
    if (!force && sig === lastSignature) return false;
    lastSignature = sig;
    texts = [];
    hits = [];
    qaDraws = []; qaOverflow = []; qaClip = []; qaOverflowCount = 0; qaClipCount = 0;
    orbitEntryRect = null;
    atriumEntryRect = null;
    recoveryEntryRect = null;
    settingsEntryRect = null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    drawOverlay();
    drawHud(model.hud, L, model.warn);
    model.toggleRect = null;
    let pfx = null;
    if (panelFx && model.panel) {
      const p = p01(panelFx, panelFx.dur);
      const dy = (1 - EASE.outCubic(p)) * MOTION.panelDy;
      pfx = { p: p, dy: dy };
      if (dy > motionLast.panelMaxDy) motionLast.panelMaxDy = dy;
      motionCounts.framesPanel++;
    }
    if (pfx) { ctx.save(); ctx.translate(0, pfx.dy); }
    try {
      if (model.panel === 'lab' && model.research) {
        drawResearch(model.research, L);
      } else if (model.panel === 'lab' && model.lab) {
        drawLab(model.lab, L);
      } else if (model.panel === 'orbit' && model.orbit) {
        drawOrbit(model.orbit, L);
      } else if (model.panel === 'atrium' && model.atrium) {
        drawAtrium(model.atrium, L);
      } else if (model.panel === 'recovery' && model.recovery) {
        drawRecovery(model.recovery, L);
      } else if (model.panel === 'orders' && model.orders) {
        drawOrders(model.orders, L);
      } else if (model.panel === 'shop' && model.shop) {
        drawShop(model.shop, L);
      } else if (model.panel === 'map' && model.star) {
        drawStarMap(model.star, L);
      } else if (model.panel === 'settings' && model.settings) {
        drawSettings(model.settings, L);
      } else {
        ctx.fillStyle = COLORS.panelBg;
        ctx.fillRect(0, L.stackTop, w, L.navY - L.stackTop);
        ctx.fillStyle = COLORS.line;
        ctx.fillRect(0, L.stackTop, w, 1);
        drawInfoRow(model.sheet, model.tip, model.strip, L, model.orbit ? { pending: !!model.orbit.dailyPending } : null, model.recEntry);
        if (!collapsed) {
          drawTabs(model.tabs, L);
          drawCards(model.cards, L);
          drawPager(L);
        }
      }
    } finally { if (pfx) ctx.restore(); }
    model.orbitEntry = orbitEntryRect;
    model.atriumEntry = atriumEntryRect;
    model.recoveryEntry = recoveryEntryRect;
    const activeNav = model.panel === 'lab' ? 'lab' : (model.panel === 'orders' ? 'orders' : (model.panel === 'shop' ? 'shop' : (model.panel === 'map' ? 'map' : ((model.panel === 'orbit' || model.panel === 'atrium' || model.panel === 'recovery' || model.panel === 'settings') ? 'none' : 'launch'))));
    drawNav(L, activeNav);
    drawToast(model.toast, L);
    drawRecBanner(model.recBanner, L, !!model.toast);
    drawPressFx();
    if (model.panel === 'lab' || model.panel === 'orbit' || model.panel === 'atrium' || model.panel === 'recovery' || model.panel === 'orders' || model.panel === 'shop' || model.panel === 'map' || model.panel === 'settings') {
      for (let i = 0; i < model.tabs.length; i++) model.tabs[i].rect = null;
      for (let i = 0; i < model.cards.length; i++) { model.cards[i].rect = null; model.cards[i].visible = false; }
    } else if (collapsed) {
      for (let i = 0; i < model.tabs.length; i++) model.tabs[i].rect = null;
      for (let i = 0; i < model.cards.length; i++) { model.cards[i].rect = null; model.cards[i].visible = false; }
    } else {
      for (let i = 0; i < model.tabs.length; i++) {
        const r = L.tabs[i];
        model.tabs[i].rect = { x: round2(r.x), y: round2(r.y), w: round2(r.w), h: round2(r.h) };
        hits.push({ kind: 'tab', id: model.tabs[i].id, x: r.x, y: r.y, w: r.w, h: r.h });
      }
      for (let i = 0; i < model.cards.length; i++) {
        const vi = i - L.cardStart;
        const vis = vi >= 0 && vi < L.cardVisible;
        model.cards[i].visible = vis;
        if (!vis) { model.cards[i].rect = null; continue; }
        const r = L.cards[vi];
        model.cards[i].rect = { x: round2(r.x), y: round2(r.y), w: round2(r.w), h: round2(r.h) };
        hits.push({ kind: 'card', id: model.cards[i].id, x: r.x, y: r.y, w: r.w, h: r.h });
      }
    }
    model.nav = [];
    for (let i = 0; i < NAV_ITEMS.length; i++) {
      const r = L.nav[i];
      const isActive = model.panel === 'lab' ? NAV_ITEMS[i].key === 'lab' : (model.panel === 'orders' ? NAV_ITEMS[i].key === 'orders' : (model.panel === 'shop' ? NAV_ITEMS[i].key === 'shop' : (model.panel === 'map' ? NAV_ITEMS[i].key === 'map' : ((model.panel === 'orbit' || model.panel === 'atrium' || model.panel === 'recovery' || model.panel === 'settings') ? false : !!NAV_ITEMS[i].active))));
      model.nav.push({
        key: NAV_ITEMS[i].key, label: NAV_ITEMS[i].label, active: isActive,
        rect: { x: round2(r.x), y: round2(r.y), w: round2(r.w), h: round2(r.h) }
      });
      hits.push({ kind: 'nav', key: NAV_ITEMS[i].key, index: i, x: r.x, y: r.y, w: r.w, h: r.h });
    }
    if (model.panel === 'lab' && model.research && model.research.confirm) {
      drawResearchConfirm(model.research, L);
      hits = hits.filter(function (r) { return r.kind === 'resConfirmOk' || r.kind === 'resConfirmCancel'; });
    }
    const vp = viewportOf(L);
    model.viewport = vp;
    model.layout = {
      hudTop: round2(L.hudTop), hudBottom: round2(L.hudBottom), capsuleBottom: L.capsuleBottom,
      infoTop: round2(L.infoTop), infoFullTop: round2(L.infoFullTop), infoMiniTop: round2(L.infoMiniTop),
      stackTop: round2(L.stackTop), collapsed: collapsed, infoH: L.infoH,
      tipTop: round2(L.tipTop), tabsTop: round2(L.tabsTop),
      stripTop: L.stripTop == null ? null : round2(L.stripTop), stripH: L.stripH,
      cardsTop: round2(L.cardsTop), cardsBottom: round2(L.cardsBottom), pagerH: L.pagerH,
      navY: round2(L.navY), navH: round2(L.navH),
      cardPage: L.cardPage, cardPages: L.cardPages, cardPerPage: CARDS_PER_PAGE, paged: L.paged,
      viewport: vp
    };
    current = model;
    stats.draws++;
    qaLast = { draws: qaDraws.length, overflowCount: qaOverflowCount, clipCount: qaClipCount, overflow: qaOverflow.slice(), clip: qaClip.slice() };
    qaDraws = null; qaOverflow = null; qaClip = null;
    if (texture && texture.source && typeof texture.source.update === 'function') {
      try { texture.source.update(); } catch (e) { noteError('texture.update', e); }
    }
    notifyViewport(L);
    return true;
  }
  function tapTab(tabId) {
    const el = api.el;
    if (!el) return { ok: false, reason: 'no-el', id: tabId };
    let found = null;
    try {
      const tabs = visibleTabs();
      for (let i = 0; i < tabs.length; i++) if (tabs[i].id === tabId) { found = tabs[i]; break; }
    } catch (e) { found = null; }
    if (!found) return { ok: false, reason: 'no-tab', id: tabId };
    let lock = null;
    try { if (api.OCG && typeof api.OCG.tabLock === 'function') lock = api.OCG.tabLock(found); } catch (e) { lock = null; }
    if (lock) return { ok: false, reason: 'tab-locked', id: tabId };
    if (el.tab === tabId) return { ok: true, changed: false, id: tabId };
    el.tab = tabId;
    try { if (el.follow) el.follow.lastSwitch = Date.now(); } catch (e) { /* ignore */ }
    return { ok: true, changed: true, id: tabId };
  }
  function tapCard(id) {
    const el = api.el;
    const sim = el.sim;
    const model = cardModelFor(id);
    const cash = Math.max(0, +sim.state.cash || 0);
    if (model.kind === 'lock' && model.lock === 'build') {
      const stage = buildStageFor(id);
      let cost = model.cost;
      try { if (stage && sim.buildCost) cost = sim.buildCost(stage); } catch (e) { /* 保留模型成本 */ }
      if (!(isNum(cost) && cash >= cost)) {
        return { ok: false, reason: 'insufficient', id: id, cost: isNum(cost) ? cost : null, need: true };
      }
      let bought = false;
      try { bought = !!sim.buy(id, 0); } catch (e) { noteError('buy.build', e); return { ok: false, reason: 'error', id: id }; }
      if (!bought) return { ok: false, reason: 'buy-rejected', id: id };
      let opened = false;
      try {
        if (api.OCG && typeof api.OCG.standOpened === 'function') { api.OCG.standOpened(id, cost); opened = true; }
      } catch (e) { noteError('standOpened', e); }
      if (!opened) {
        try { if (api.cC) api.cC(); } catch (e) { noteError('cC', e); }
        try { if (typeof api.save === 'function') api.save(); } catch (e) { noteError('save', e); }
      }
      return { ok: true, id: id, cardKind: 'build', stage: stage, cost: cost, opened: opened };
    }
    if (model.kind === 'lock' && model.lock === 'unlock') {
      if (!(model.can && isNum(model.cost) && cash >= model.cost)) {
        return { ok: false, reason: 'insufficient', id: id, cost: isNum(model.cost) ? model.cost : null, need: true };
      }
      let unlocked = false;
      try { unlocked = buyUnlock(id); } catch (e) { noteError('unlock', e); return { ok: false, reason: 'error', id: id }; }
      if (!unlocked) return { ok: false, reason: 'locked', id: id };
      try { if (api.cC) api.cC(); } catch (e) { noteError('cC', e); }
      return { ok: true, id: id, cardKind: 'unlock', cost: model.cost };
    }
    if (model.kind === 'lock') {
      return { ok: false, reason: model.lock === 'need' ? 'need-stage' : 'locked', id: id };
    }
    if (model.max) return { ok: false, reason: 'max', id: id };
    if (!(model.can && isNum(model.cost) && cash >= model.cost)) {
      return { ok: false, reason: 'insufficient', id: id, cost: model.cost, need: true };
    }
    const isUnit = typeof api.Yu === 'function' && api.Yu(id);
    const unit = isUnit ? (el.sel | 0) : 0;
    let bought = false;
    try { bought = !!sim.buy(id, unit); } catch (e) { noteError('buy.up', e); return { ok: false, reason: 'error', id: id }; }
    if (!bought) return { ok: false, reason: 'buy-rejected', id: id };
    try { if (el.isNew && el.isNew.delete) el.isNew.delete(id); } catch (e) { /* ignore */ }
    try { if (api.cC) api.cC(); } catch (e) { noteError('cC', e); }
    return { ok: true, id: id, cardKind: 'up', unit: unit, cost: model.cost };
  }
  function applySlideAt(key, x0, x1, x, kind) {
    if (!settingsSvc) return null;
    const pct = Math.round(clamp((x - x0) / Math.max(1, x1 - x0), 0, 1) * 100);
    const r = settingsSvc.setVolume(key, pct, kind);
    if (kind === 'commit') fbp('tap');
    if (key === 'sound') { const t = Date.now(); if (t - lastPrevAt >= 90) { lastPrevAt = t; fbp('preview', 'sound', r.value); } }
    else fbp('preview', 'music', r.value);
    stats.settingsOps.push({ kind: kind || 'slide', key: key, pct: pct, at: Date.now() });
    if (stats.settingsOps.length > 20) stats.settingsOps.shift();
    lastSettingsOp = { kind: kind || 'slide', key: key, pct: pct, value: r.value };
    dirty = true; lastSignature = '';
    return r;
  }
  let lastSettingsOp = null;
  function findHit(x, y) {
    for (let i = hits.length - 1; i >= 0; i--) {
      const r = hits[i];
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r;
    }
    return null;
  }
  function handleDown(x, y) {
    if (!attached) return false;
    const hit = findHit(x, y);
    if (hit) notePress(hit);
    if (!hit || hit.kind !== 'setSlide' || !settingsSvc) return false;
    slideDrag = { key: hit.key, x0: hit.x, x1: hit.x + hit.w };
    applySlideAt(hit.key, hit.x, hit.x + hit.w, x, 'slide');
    return true;
  }
  function handleMove(x, y) {
    if (!slideDrag) return false;
    applySlideAt(slideDrag.key, slideDrag.x0, slideDrag.x1, x, 'slide');
    return true;
  }
  function handleUp(x, y) {
    if (!slideDrag) return false;
    const d = slideDrag; slideDrag = null;
    const r = applySlideAt(d.key, d.x0, d.x1, x, 'commit');
    if (onSettingsCommit) { try { onSettingsCommit(d.key, r); } catch (e) { reportError('settings.commit', e); } }
    stats.lastSettings = { kind: 'setSlide', ok: true, key: d.key, pct: r ? r.pct : null, value: r ? r.value : null, x: Math.round(x), y: Math.round(y) };
    try { draw(true); } catch (e) { noteError('draw.afterSlide', e); }
    return true;
  }
  function emitFeedback(res, hit) {
    if (!feedback || !res) return;
    try {
      const k = res.kind;
      if (k === 'scene') { if (res.ok) fbp('tap'); return; }
      if (k === 'card') { if (res.ok) { if (res.cardKind === 'unlock') fbp('unlock'); else fbp('buy'); } else if (res.reason === 'cash' || res.reason === 'gems' || res.reason === 'locked' || res.reason === 'unlock' || res.reason === 'need' || res.reason === 'max' || res.reason === 'insufficient') fbp('deny'); else fbp('tap'); return; }
      if (k === 'resStart') { if (res.ok) fbp('buy'); else if (res.reason === 'need-cash' || res.reason === 'locked-slot') fbp('deny'); else fbp('tap'); return; }
      if (k === 'resFinish') { if (res.armed) fbp('tap'); else if (res.ok) fbp('reward'); else if (res.reason === 'need-gems') fbp('deny'); return; }
      if (k === 'resConfirmOk') { if (res.ok) fbp('unlock'); else if (res.reason === 'need-gems' || res.reason === 'first-locked') fbp('deny'); return; }
      if (k === 'resUnlock') { if (res.stage === 'confirm') fbp('tap'); else if (res.reason === 'need-gems') fbp('deny'); return; }
      if (k === 'relBuy') { if (res.ok) fbp('buy'); else fbp('deny'); return; }
      if (k === 'recUnlock') { if (res.ok) fbp('unlock'); else if (res.reason === 'insufficient') fbp('deny'); return; }
      if (k === 'recUse') { if (res.ok) fbp('tap'); return; }
      if (k === 'atriumBuy') { if (res.ok) fbp('buy'); else if (res.reason === 'points') fbp('deny'); return; }
      if (k === 'atriumPlace') { if (res.ok) fbp('flip'); return; }
      if (k === 'atriumClear') { if (res.ok) fbp('tap'); return; }
      if (k === 'shopDaily') { if (res.ok) fbp('reward'); else fbp('deny'); return; }
      if (k === 'shopGemsAd' || k === 'shopCashAd' || k === 'shopBoostAd' || k === 'resAdCut') return;
      if (k === 'orbitCell') { if (res.ok) fbp('flip'); else if (res.reason) fbp('tap'); return; }
      if (k === 'orbitSkip' || k === 'orbitDouble' || k === 'orbitNext' || k === 'orbitDailyStart') { if (res.ok) fbp('unlock'); return; }
      if (k === 'orbitReset' || k === 'orbitUndo' || k === 'orbitHint') { if (res.ok) fbp('tap'); return; }
      if (k === 'setToggle' || k === 'setMute') { fbp('tap'); return; }
      if (k === 'setSlide') return;
      if (k === 'settingsEntry' || k === 'panelToggle' || k === 'panelClose' || k === 'nav' || k === 'tab' || k === 'starPrev' || k === 'starNext' || k === 'starLevel' || k === 'orbitEntry' || k === 'atriumEntry' || k === 'recoveryEntry' || k === 'orbitList' || k === 'atriumSlot' || k === 'toastTech' || k === 'resTab' || k === 'resSlot' || k === 'resRocketPrev' || k === 'resRocketNext' || k === 'resRocketDot') { if (res.ok !== false) fbp('tap'); return; }
      if (k === 'resRocket') { if (res.ok) fbp('tap'); return; }
      if (k === 'resRocketFly') { if (res.ok) fbp('buy'); else if (res.reason) fbp('deny'); return; }
      if (k === 'resConfirmCancel') { fbp('tap'); return; }
      if (res.ok === true) fbp('tap');
    } catch (e) { noteError('feedback', e); }
  }
  function handleSwipe(x0, y0, x1, y1) {
    if (slideDrag) return { ok: false, kind: 'swipe', reason: 'slider', dx: Math.round((+x1 || 0) - (+x0 || 0)), dy: Math.round((+y1 || 0) - (+y0 || 0)), page: cardPage, pages: lastLayout ? lastLayout.cardPages : 1 };
    const L = lastLayout;
    const dx = (+x1 || 0) - (+x0 || 0);
    const dy = (+y1 || 0) - (+y0 || 0);
    const res = { ok: false, kind: 'swipe', dx: Math.round(dx), dy: Math.round(dy), page: cardPage, pages: L ? L.cardPages : 1, reason: null };
    if (collapsed) { res.reason = 'collapsed'; stats.lastSwipe = res; return res; }
    if (!L || !L.paged || !(L.cardPages > 1)) { res.reason = 'no-pages'; stats.lastSwipe = res; return res; }
    if (!(y0 >= L.cardsTop && y0 <= L.cardsBottom)) { res.reason = 'outside'; stats.lastSwipe = res; return res; }
    if (Math.abs(dx) < SWIPE_MIN || Math.abs(dx) <= Math.abs(dy)) { res.reason = 'short'; stats.lastSwipe = res; return res; }
    const dir = dx < 0 ? 1 : -1;
    const np = clamp(cardPage + dir, 0, L.cardPages - 1);
    if (np === cardPage) { res.reason = 'edge'; stats.lastSwipe = res; return res; }
    cardPage = np;
    res.ok = true;
    res.page = np;
    stats.swipes++;
    stats.lastSwipe = res;
    try { draw(true); } catch (e) { noteError('draw.afterSwipe', e); }
    return res;
  }
  function handleTap(x, y) {
    stats.taps++;
    let hit = null;
    for (let i = hits.length - 1; i >= 0; i--) {
      const r = hits[i];
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) { hit = r; break; }
    }
    if (hit) notePress(hit);
    let res;
    let sceneNode = null;
    if (!hit && overlay && panel === null && !resConfirm) {
      let node = null;
      try { node = overlay.hitAt(x, y); } catch (e) { noteError('overlay.hitAt', e); }
      if (node) {
        sceneNode = node;
        let r = null;
        try { r = overlay.dispatchHit(node); } catch (e2) { noteError('overlay.dispatchHit', e2); }
        res = {
          kind: 'scene', ok: !!(r && r.ok), key: (r && r.key) || null, unit: r && r.unit != null ? r.unit : null,
          tab: (r && r.tab) || null, card: (r && r.card) || null, focused: !!(r && r.focused),
          reason: (r && r.reason) || null, x: Math.round(x), y: Math.round(y)
        };
        stats.sceneOps.push({ kind: 'scene', ok: res.ok, key: res.key, unit: res.unit, tab: res.tab, card: res.card, focused: res.focused, reason: res.reason, x: res.x, y: res.y });
        if (stats.sceneOps.length > 30) stats.sceneOps.shift();
        stats.lastScene = res;
      }
    }
    if (!hit && !sceneNode) {
      res = { kind: 'none', ok: false, reason: 'empty', x: Math.round(x), y: Math.round(y) };
    } else if (!hit) {
    } else if (hit.kind === 'tab') {
      const r = tapTab(hit.id);
      res = { kind: 'tab', ok: !!r.ok, reason: r.reason || null, id: hit.id, changed: !!r.changed, x: Math.round(x), y: Math.round(y) };
    } else if (hit.kind === 'card') {
      const r = tapCard(hit.id);
      res = {
        kind: 'card', ok: !!r.ok, reason: r.reason || null, id: hit.id,
        cardKind: r.cardKind || null, cost: isNum(r.cost) ? r.cost : null,
        opened: r.opened === true, x: Math.round(x), y: Math.round(y)
      };
      if (res.ok) { pulseFx = { id: res.id, t0: animT }; motionCounts.pulses++; motionLast.pulseId = res.id; }
      else { shakeFx = { id: res.id, t0: animT }; motionCounts.shakes++; motionLast.shakeId = res.id; }
      lastSignature = '';
    } else if (hit.kind === 'panelToggle') {
      collapsed = !collapsed;
      res = { kind: 'panelToggle', ok: true, collapsed: collapsed, x: Math.round(x), y: Math.round(y) };
    } else if (hit.kind === 'toastTech') {
      labTab = 'reliability';
      resConfirm = null;
      openPanel('lab');
      res = { kind: 'toastTech', ok: panel === 'lab', reason: panel === 'lab' ? null : 'no-service', panel: panel, x: Math.round(x), y: Math.round(y) };
    } else if (hit.kind === 'starPrev' || hit.kind === 'starNext') {
      const dir = hit.kind === 'starPrev' ? -1 : 1;
      const prevPage = starPage;
      const geo = starGeom();
      let total = 0;
      try { total = altitude ? (altitude.status().total | 0) : 0; } catch (e) { total = 0; }
      const pages = Math.max(1, Math.ceil(total / Math.max(1, geo.perPage)));
      starPage = Math.min(pages - 1, Math.max(0, starPage + dir));
      const changed = starPage !== prevPage;
      res = { kind: hit.kind, ok: changed, reason: changed ? null : 'edge', page: starPage, pages: pages, x: Math.round(x), y: Math.round(y) };
      if (onAltitude) { try { onAltitude(res); } catch (e) { noteError('onAltitude', e); } }
    } else if (hit.kind === 'panelClose') {
      openPanel(null);
      res = { kind: 'panelClose', ok: panel === null, reason: null, panel: panel, x: Math.round(x), y: Math.round(y) };
    } else if (hit.kind === 'orbitEntry') {
      const changed = openPanel(panel === 'orbit' ? null : 'orbit');
      res = { kind: 'orbitEntry', ok: changed, reason: changed ? null : 'same', panel: panel, x: Math.round(x), y: Math.round(y) };
    } else if (hit.kind === 'orbitDailyStart') {
      let r = null;
      try { r = orbit ? orbit.openDaily() : null; } catch (e) { noteError('orbit.openDaily', e); }
      orbitHint = null;
      orbitAdMsg = null;
      res = { kind: 'orbitDailyStart', ok: !!(r && r.ok), reason: (r && r.reason) || null, x: Math.round(x), y: Math.round(y) };
      if (res.ok && onOrbit) { try { onOrbit(res); } catch (e) { noteError('onOrbit', e); } }
    } else if (hit.kind === 'orbitDouble') {
      const r = requestOrbitDouble();
      res = { kind: 'orbitDouble', ok: !!r.ok, reason: r.reason || null, pending: !!r.pending, x: Math.round(x), y: Math.round(y) };
    } else if (hit.kind === 'orbitLevel') {
      let r = null;
      try { r = orbit ? orbit.openLevel(hit.index) : null; } catch (e) { noteError('orbit.openLevel', e); }
      if (r && r.ok) { orbitHint = null; orbitAdMsg = null; }
      res = { kind: 'orbitLevel', ok: !!(r && r.ok), reason: (r && r.reason) || null, id: hit.index, x: Math.round(x), y: Math.round(y) };
      if (res.ok && onOrbit) { try { onOrbit(res); } catch (e) { noteError('onOrbit', e); } }
    } else if (hit.kind === 'orbitCell') {
      let r = null;
      try {
        const cs = orbit ? orbit.state() : null;
        if (cs && cs.active && cs.linked) r = { ok: false, reason: 'solved' };
        else if (orbit) r = orbit.rotate(hit.gx, hit.gy);
      } catch (e) { noteError('orbit.rotate', e); }
      if (r && r.ok) { orbitHint = null; orbitAdMsg = null; }
      const after = orbit ? orbit.state() : null;
      res = {
        kind: 'orbitCell', ok: !!(r && r.ok), reason: (r && r.reason) || null, cell: [hit.gx, hit.gy],
        linked: !!(r && r.ok && r.linked), moves: after && after.active ? after.moves : null,
        x: Math.round(x), y: Math.round(y)
      };
      if (res.ok && onOrbit) { try { onOrbit(res); } catch (e) { noteError('onOrbit', e); } }
    } else if (hit.kind === 'orbitReset') {
      let r = null;
      try { r = orbit ? orbit.reset() : null; } catch (e) { noteError('orbit.reset', e); }
      if (r && r.ok) { orbitHint = null; orbitAdMsg = null; }
      res = { kind: 'orbitReset', ok: !!(r && r.ok), reason: (r && r.reason) || null, x: Math.round(x), y: Math.round(y) };
      if (res.ok && onOrbit) { try { onOrbit(res); } catch (e) { noteError('onOrbit', e); } }
    } else if (hit.kind === 'orbitUndo') {
      let r = null;
      try { r = orbit ? orbit.undo() : null; } catch (e) { noteError('orbit.undo', e); }
      if (r && r.ok) { orbitHint = null; orbitAdMsg = null; }
      res = { kind: 'orbitUndo', ok: !!(r && r.ok), reason: (r && r.reason) || null, x: Math.round(x), y: Math.round(y) };
      if (res.ok && onOrbit) { try { onOrbit(res); } catch (e) { noteError('onOrbit', e); } }
    } else if (hit.kind === 'orbitHint') {
      let r = null;
      try { r = orbit ? orbit.hint() : null; } catch (e) { noteError('orbit.hint', e); }
      if (r && r.ok) { orbitHint = { x: r.x, y: r.y }; orbitAdMsg = null; }
      res = {
        kind: 'orbitHint', ok: !!(r && r.ok), reason: (r && r.reason) || null,
        hint: r && r.ok ? { x: r.x, y: r.y, remaining: r.remaining | 0 } : null,
        x: Math.round(x), y: Math.round(y)
      };
    } else if (hit.kind === 'orbitSkip') {
      let r = null;
      try { r = orbit ? orbit.skip() : null; } catch (e) { noteError('orbit.skip', e); }
      if (r && r.ok) { orbitHint = null; orbitAdMsg = null; }
      res = {
        kind: 'orbitSkip', ok: !!(r && r.ok), reason: (r && r.reason) || null,
        skipped: r && r.skipped != null ? r.skipped : null, current: r ? r.current : null,
        nextOk: !!(r && r.nextOk), x: Math.round(x), y: Math.round(y)
      };
      if (res.ok && onOrbit) { try { onOrbit(res); } catch (e) { noteError('onOrbit', e); } }
    } else if (hit.kind === 'orbitNext') {
      const cs = orbit ? orbit.state() : null;
      const idx = cs && cs.active && cs.mode === 'level' ? (cs.index | 0) + 1 : -1;
      let r = null;
      try { r = orbit && idx >= 0 ? orbit.openLevel(idx) : null; } catch (e) { noteError('orbit.openLevel', e); }
      if (r && r.ok) { orbitHint = null; orbitAdMsg = null; }
      res = { kind: 'orbitNext', ok: !!(r && r.ok), reason: (r && r.reason) || null, id: idx, x: Math.round(x), y: Math.round(y) };
      if (res.ok && onOrbit) { try { onOrbit(res); } catch (e) { noteError('onOrbit', e); } }
    } else if (hit.kind === 'orbitList') {
      let r = null;
      try { r = orbit ? orbit.close() : null; } catch (e) { noteError('orbit.close', e); }
      orbitHint = null;
      orbitAdMsg = null;
      res = { kind: 'orbitList', ok: !!(r && r.ok), reason: (r && r.reason) || null, x: Math.round(x), y: Math.round(y) };
    } else if (hit.kind === 'atriumEntry') {
      const changed = openPanel(panel === 'atrium' ? null : 'atrium');
      res = { kind: 'atriumEntry', ok: changed, reason: changed ? null : 'same', panel: panel, x: Math.round(x), y: Math.round(y) };
    } else if (hit.kind === 'recoveryEntry') {
      const changed = openPanel(panel === 'recovery' ? null : 'recovery');
      res = { kind: 'recoveryEntry', ok: changed, reason: changed ? null : 'same', panel: panel, x: Math.round(x), y: Math.round(y) };
    } else if (hit.kind === 'recSite') {
      let r = null;
      if (!recovery) r = { ok: false, reason: 'no-service' };
      else if (hit.op === 'use') { try { r = recovery.use(hit.id); } catch (e) { noteError('recovery.use', e); r = { ok: false, reason: 'error' }; } }
      else { try { r = recovery.unlock(hit.id); } catch (e) { noteError('recovery.unlock', e); r = { ok: false, reason: 'error' }; } }
      let siteName = hit.id;
      try {
        const snR = recovery ? recovery.status() : null;
        if (snR && snR.sites) for (let i = 0; i < snR.sites.length; i++) if (snR.sites[i].id === hit.id) siteName = snR.sites[i].name;
      } catch (e2) { /* 保持 id */ }
      const kind = hit.op === 'use' ? 'recUse' : 'recUnlock';
      if (r && r.ok) {
        recoverySetMsg(kind === 'recUnlock' ? i18n.RECOVERY.MSG_UNLOCKED(siteName) : i18n.RECOVERY.MSG_USED(siteName));
      } else if (r && r.reason === 'insufficient') {
        recoverySetMsg(i18n.RECOVERY.MSG_SHORT(money.formatMoney(r.needCash | 0)));
      } else {
        recoverySetMsg(i18n.RECOVERY.MSG_FAIL);
      }
      res = {
        kind: kind, ok: !!(r && r.ok), reason: (r && r.reason) || null, id: hit.id,
        cost: r && isNum(r.cost) ? r.cost : null, cash: r && isNum(r.cash) ? r.cash : null,
        needCash: r && isNum(r.needCash) ? r.needCash : null,
        x: Math.round(x), y: Math.round(y)
      };
      if (res.ok && onRecovery) { try { onRecovery(res); } catch (e) { noteError('onRecovery', e); } }
    } else if (hit.kind === 'atriumSlot') {
      const sn = atriumSnap();
      const ids = sn && sn.status && sn.status.slots ? sn.status.slots.map(function (s) { return s.id; }) : [];
      if (ids.indexOf(hit.id) >= 0) {
        atriumSlot = hit.id;
        atriumSetMsg(null);
        res = { kind: 'atriumSlot', ok: true, reason: null, id: hit.id, x: Math.round(x), y: Math.round(y) };
      } else {
        res = { kind: 'atriumSlot', ok: false, reason: 'no_slot', id: hit.id, x: Math.round(x), y: Math.round(y) };
      }
    } else if (hit.kind === 'atriumClear') {
      let r = null;
      try { r = atrium ? atrium.clear(atriumSlot) : null; } catch (e) { noteError('atrium.clear', e); }
      let slLabel = '';
      try { const snA = atrium.status(); for (let i = 0; i < snA.slots.length; i++) if (snA.slots[i].id === atriumSlot) slLabel = snA.slots[i].label; } catch (e2) { slLabel = ''; }
      if (r && r.ok) atriumSetMsg(i18n.ATRIUM.MSG_CLEARED(slLabel));
      else atriumSetMsg(i18n.ATRIUM.MSG_FAIL);
      res = { kind: 'atriumClear', ok: !!(r && r.ok), reason: (r && r.reason) || null, id: atriumSlot, slot: null, x: Math.round(x), y: Math.round(y) };
      if (res.ok && onAtrium) { try { onAtrium(res); } catch (e) { noteError('onAtrium', e); } }
    } else if (hit.kind === 'atriumItem') {
      const sn0 = atriumSnap();
      const st0 = sn0 && sn0.status ? sn0.status : null;
      let it0 = null;
      if (st0) { for (let i = 0; i < st0.items.length; i++) if (st0.items[i].id === hit.id) it0 = st0.items[i]; }
      let r = null;
      let kind = 'atriumPlace';
      if (!atrium || !it0) {
        r = { ok: false, reason: 'no_item' };
      } else if (it0.owned) {
        try { r = atrium.place(atriumSlot, hit.id); } catch (e) { noteError('atrium.place', e); r = null; }
        if (!r) r = { ok: false, reason: 'error' };
      } else {
        kind = 'atriumBuy';
        try { r = atrium.buy(hit.id); } catch (e) { noteError('atrium.buy', e); r = null; }
        if (!r) r = { ok: false, reason: 'error' };
      }
      if (r.ok) {
        if (kind === 'atriumBuy') atriumSetMsg(r.slot ? i18n.ATRIUM.MSG_PLACED_AUTO(it0.name) : i18n.ATRIUM.MSG_BOUGHT(it0.name));
        else atriumSetMsg(i18n.ATRIUM.MSG_PLACED(it0.name));
      } else if (r.reason === 'points') {
        atriumSetMsg(i18n.ATRIUM.MSG_SHORT(r.short | 0));
      } else {
        atriumSetMsg(i18n.ATRIUM.MSG_FAIL);
      }
      res = {
        kind: kind, ok: !!r.ok, reason: r.reason || null, id: hit.id,
        slot: r.slot != null ? r.slot : (r.slotId || null),
        points: r.points != null ? (r.points | 0) : null,
        x: Math.round(x), y: Math.round(y)
      };
      if (res.ok && onAtrium) { try { onAtrium(res); } catch (e) { noteError('onAtrium', e); } }
    } else if (hit.kind === 'shopDaily') {
      let r = null;
      try { r = shop ? shop.claimDaily() : null; } catch (e) { noteError('shop.daily', e); r = null; }
      if (r && r.ok) shopSetMsg(i18n.SHOP.DAILY_MSG(r.added | 0));
      else if (r && r.reason === 'claimed') shopSetMsg(i18n.SHOP.ALREADY_MSG);
      else shopSetMsg(i18n.SHOP.FAIL_MSG);
      res = { kind: 'shopDaily', ok: !!(r && r.ok), reason: (r && r.reason) || null, added: r && r.ok ? (r.added | 0) : 0, x: Math.round(x), y: Math.round(y) };
      stats.shopOps.push({ kind: 'shopDaily', ok: res.ok, reason: res.reason });
      if (stats.shopOps.length > 30) stats.shopOps.shift();
      if (onShop) { try { onShop({ kind: 'shopDaily', ok: res.ok, reason: res.reason, added: res.added }); } catch (e) { noteError('onShop', e); } }
    } else if (hit.kind === 'shopGemsAd' || hit.kind === 'shopCashAd' || hit.kind === 'shopBoostAd') {
      const r = requestShopAd(hit.kind);
      if (!r.pending) {
        stats.shopOps.push({ kind: hit.kind, ok: !!r.ok, reason: r.reason || null });
        if (stats.shopOps.length > 30) stats.shopOps.shift();
      }
      res = { kind: hit.kind, ok: !!r.ok, reason: r.reason || null, pending: !!r.pending, x: Math.round(x), y: Math.round(y) };
    } else if (hit.kind === 'resRocketPrev' || hit.kind === 'resRocketNext' || hit.kind === 'resRocketDot') {
      const info = resRocketsInfo();
      const list = info && info.list ? info.list : [];
      const snR = researchSnap();
      let curIdx = -1;
      if (list.length) {
        if (resRocket) for (let i = 0; i < list.length; i++) if (list[i] && list[i].id === resRocket) { curIdx = i; break; }
        if (curIdx < 0 && info && info.currentId) for (let i = 0; i < list.length; i++) if (list[i] && list[i].id === info.currentId) { curIdx = i; break; }
        if (curIdx < 0) curIdx = 0;
      }
      const op = hit.kind === 'resRocketPrev' ? 'prev' : (hit.kind === 'resRocketNext' ? 'next' : 'dot');
      let nx = curIdx, ok = false, reason = null;
      if (!snR || !info) reason = 'no-service';
      else if (!list.length) reason = 'no-rockets';
      else if (op === 'prev') { if (curIdx > 0) { nx = curIdx - 1; ok = true; } else { reason = 'edge'; } }
      else if (op === 'next') { if (curIdx >= 0 && curIdx < list.length - 1) { nx = curIdx + 1; ok = true; } else { reason = 'edge'; } }
      else {
        const want = hit.id != null ? String(hit.id) : '';
        let idx = -1;
        for (let i = 0; i < list.length; i++) if (list[i] && list[i].id === want) { idx = i; break; }
        if (idx < 0) reason = 'bad-rocket';
        else { nx = idx; ok = true; }
      }
      if (ok) {
        resRocket = list[nx].id;
        resSkipArm = null;
        resConfirm = null;
        researchSetMsg(null);
      }
      const selId = (nx >= 0 && list[nx]) ? list[nx].id : null;
      res = {
        kind: 'resRocket', op: op, ok: ok, reason: reason, id: selId, index: nx,
        x: Math.round(x), y: Math.round(y)
      };
    } else if (hit.kind === 'resRocketFly') {
      const snR = researchSnap();
      const info = resRocketsInfo();
      const idW = hit.id != null ? String(hit.id) : '';
      let rk = null;
      if (info && info.list) for (let i = 0; i < info.list.length; i++) if (info.list[i] && info.list[i].id === idW) { rk = info.list[i]; break; }
      let rr = null;
      if (!researchAvailable() || !snR) rr = { ok: false, reason: 'no-service' };
      else if (!rk) rr = { ok: false, reason: 'bad-rocket' };
      else if (rk.current) rr = { ok: false, reason: 'current' };
      else if (!rk.unlocked) rr = { ok: false, reason: 'locked' };
      else {
        const sysKey = info.system && info.system !== 'sol' ? ('rocket_' + info.system) : 'rocket';
        try { rr = research.flyRocket(idW, info.newest | 0, sysKey); } catch (e) { noteError('research.flyRocket', e); rr = null; }
        if (!rr) rr = { ok: false, reason: 'error' };
      }
      if (rr.ok) {
        resRocket = null;
        resSkipArm = null;
        resConfirm = null;
        researchSetMsg(i18n.RESEARCH.MSG_ROCKET_FLY(i18n.RESEARCH.rocketName(idW, rk ? (rk.i | 0) + 1 : 1)));
      } else if (rr.reason === 'locked') {
        researchSetMsg(i18n.RESEARCH.MSG_ROCKET_LOCKED);
      } else if (rr.reason === 'current') {
        researchSetMsg(i18n.RESEARCH.MSG_ROCKET_CURRENT);
      } else {
        researchSetMsg(i18n.RESEARCH.MSG_ROCKET_BAD);
      }
      res = {
        kind: 'resRocketFly', ok: !!rr.ok, reason: rr.reason || null, id: idW,
        x: Math.round(x), y: Math.round(y)
      };
    } else if (hit.kind === 'resTab') {
      const okTab = hit.id === 'reliability' ? !!reliability : researchAvailable();
      if (okTab) {
        labTab = hit.id;
        resConfirm = null;
        resSkipArm = null;
        res = { kind: 'resTab', ok: true, reason: null, id: hit.id, x: Math.round(x), y: Math.round(y) };
      } else {
        res = { kind: 'resTab', ok: false, reason: 'no-service', id: hit.id, x: Math.round(x), y: Math.round(y) };
      }
    } else if (hit.kind === 'resSlot') {
      const slot = hit.slot | 0;
      const snR = researchSnap();
      if (snR && snR.slots && snR.slots[slot]) {
        resSelSlot = slot;
        resSkipArm = null;
        resConfirm = null;
        res = { kind: 'resSlot', ok: true, reason: null, slot: slot, x: Math.round(x), y: Math.round(y) };
      } else {
        res = { kind: 'resSlot', ok: false, reason: 'bad-slot', slot: slot, x: Math.round(x), y: Math.round(y) };
      }
    } else if (hit.kind === 'resStart') {
      let r = null;
      try { r = research ? research.start(hit.id) : null; } catch (e) { noteError('research.start', e); r = null; }
      if (!r) r = { ok: false, reason: 'no-service' };
      if (r.ok) {
        resSelSlot = r.slot | 0;
        resSkipArm = null;
        resConfirm = null;
        researchSetMsg(resStartMsg(hit.id, r.level | 0, null));
      } else if (r.reason === 'need-cash') {
        researchSetMsg(i18n.RESEARCH.MSG_POOR(money.formatMoney(Math.max(0, r.short | 0))));
      } else if (r.reason === 'locked-slot') {
        researchSetMsg(i18n.RESEARCH.MSG_LOCKED);
      } else if (r.reason === 'running') {
        if (r.slot != null && r.slot >= 0) resSelSlot = r.slot | 0;
        researchSetMsg(i18n.RESEARCH.MSG_RUNNING);
      } else if (r.reason === 'maxed') {
        researchSetMsg(i18n.RESEARCH.MSG_MAXED);
      } else {
        researchSetMsg(i18n.RESEARCH.MSG_FAIL);
      }
      res = {
        kind: 'resStart', ok: !!r.ok, reason: r.reason || null, id: hit.id,
        cost: isNum(r.cost) ? r.cost : null, level: r.ok ? (r.level | 0) : 0,
        slot: r.ok ? (r.slot | 0) : null, x: Math.round(x), y: Math.round(y)
      };
    } else if (hit.kind === 'resFinish') {
      const slot = hit.slot | 0;
      const tNow = Date.now() / 1000;
      const armedOk = !!(resSkipArm && resSkipArm.slot === slot && tNow < resSkipArm.until);
      if (!armedOk) {
        const snF = researchSnap();
        const slF = snF && snF.slots ? snF.slots[slot] : null;
        if (!slF || !slF.run) {
          resSkipArm = null;
          researchSetMsg(i18n.RESEARCH.MSG_FAIL);
          res = { kind: 'resFinish', ok: false, reason: 'no-run', armed: false, slot: slot, gems: null, method: null, level: null, x: Math.round(x), y: Math.round(y) };
        } else {
          resSkipArm = { slot: slot, at: tNow, until: tNow + RES_SKIP_ARM_SEC };
          const g = slF.skipGems != null ? (slF.skipGems | 0) : 0;
          researchSetMsg(i18n.RESEARCH.MSG_SKIP_ARM(g));
          res = { kind: 'resFinish', ok: true, reason: 'arm', armed: true, slot: slot, gems: g, method: null, level: null, x: Math.round(x), y: Math.round(y) };
        }
      } else if (tNow - resSkipArm.at < RES_SKIP_DEBOUNCE_SEC) {
        res = { kind: 'resFinish', ok: false, reason: 'too-soon', armed: true, slot: slot, gems: null, method: null, level: null, x: Math.round(x), y: Math.round(y) };
      } else {
        resSkipArm = null;
        let rr = null;
        try { rr = research ? research.skip(slot) : null; } catch (e) { noteError('research.skip', e); rr = null; }
        if (!rr) rr = { ok: false, reason: 'no-service' };
        if (rr.ok) {
          resSelSlot = slot;
          if (rr.free) researchSetMsg(resDoneMsg(rr.id, rr.level | 0, 0, null, 'free'));
          else researchSetMsg(resDoneMsg(rr.id, rr.level | 0, rr.gems | 0, null, 'gems'));
        } else if (rr.reason === 'need-gems') {
          researchSetMsg(i18n.RESEARCH.MSG_GEMS_SHORT(rr.need | 0, Math.max(0, (rr.need | 0) - (rr.gems | 0))));
        } else {
          researchSetMsg(i18n.RESEARCH.MSG_FAIL);
        }
        res = {
          kind: 'resFinish', ok: !!rr.ok, reason: rr.reason || null, armed: false, slot: slot,
          gems: rr.ok ? (rr.gems | 0) : (rr.need != null ? (rr.need | 0) : null),
          method: rr.ok ? (rr.method || 'gems') : null, level: rr.ok ? (rr.level | 0) : null,
          x: Math.round(x), y: Math.round(y)
        };
      }
    } else if (hit.kind === 'resAdCut') {
      const r = requestResearchAd(hit.slot | 0);
      res = {
        kind: 'resAdCut', ok: !!r.ok, reason: r.reason || null, pending: !!r.pending,
        slot: hit.slot | 0, x: Math.round(x), y: Math.round(y)
      };
    } else if (hit.kind === 'resUnlock') {
      const slot = hit.slot | 0;
      const snU = researchSnap();
      const slU = snU && snU.slots ? snU.slots[slot] : null;
      const gemsNow = api.el && api.el.meta ? Math.max(0, Math.floor(+api.el.meta.gems || 0)) : 0;
      let r = null;
      if (!researchAvailable()) r = { ok: false, reason: 'no-service' };
      else if (!slU) r = { ok: false, reason: 'bad-slot' };
      else if (slU.open) r = { ok: false, reason: 'open' };
      else {
        const first = snU.firstLocked != null ? (snU.firstLocked | 0) : -1;
        const need = Math.max(0, slU.unlockGems | 0);
        if (first >= 0 && first !== slot) r = { ok: false, reason: 'first-locked', first: first };
        else if (gemsNow < need) r = { ok: false, reason: 'need-gems', need: need, gems: gemsNow };
        else r = { ok: true, stage: 'confirm', slot: slot, gems: need };
      }
      if (r.ok) {
        resConfirm = { slot: slot, gems: r.gems | 0 };
        resSkipArm = null;
        researchSetMsg(null);
      } else if (r.reason === 'first-locked') {
        researchSetMsg(i18n.RESEARCH.MSG_UNLOCK_FIRST((r.first | 0) + 1));
      } else if (r.reason === 'need-gems') {
        researchSetMsg(i18n.RESEARCH.MSG_UNLOCK_NEED(r.need | 0, Math.max(0, (r.need | 0) - (r.gems | 0))));
      } else {
        researchSetMsg(i18n.RESEARCH.MSG_FAIL);
      }
      res = {
        kind: 'resUnlock', ok: !!(r && r.ok), reason: (r && r.reason) || null, slot: slot,
        gems: r && r.gems != null ? (r.gems | 0) : null, stage: r && r.ok ? 'confirm' : null,
        x: Math.round(x), y: Math.round(y)
      };
    } else if (hit.kind === 'resConfirmCancel') {
      resConfirm = null;
      res = { kind: 'resConfirmCancel', ok: true, reason: null, x: Math.round(x), y: Math.round(y) };
    } else if (hit.kind === 'resConfirmOk') {
      const slot = resConfirm ? (resConfirm.slot | 0) : -1;
      resConfirm = null;
      let r = null;
      try { r = research ? research.unlockSlot(slot) : null; } catch (e) { noteError('research.unlockSlot', e); r = null; }
      if (!r) r = { ok: false, reason: 'no-service' };
      if (r.ok) {
        resSelSlot = slot;
        resSkipArm = null;
        researchSetMsg(i18n.RESEARCH.MSG_UNLOCKED(slot + 1));
      } else if (r.reason === 'need-gems') {
        researchSetMsg(i18n.RESEARCH.MSG_UNLOCK_NEED(r.need | 0, Math.max(0, (r.need | 0) - (r.gems | 0))));
      } else if (r.reason === 'first-locked') {
        researchSetMsg(i18n.RESEARCH.MSG_UNLOCK_FIRST((r.first | 0) + 1));
      } else {
        researchSetMsg(i18n.RESEARCH.MSG_FAIL);
      }
      res = {
        kind: 'resConfirmOk', ok: !!r.ok, reason: r.reason || null, slot: slot,
        gems: r.ok ? (r.gems | 0) : (r.need != null ? (r.need | 0) : null),
        x: Math.round(x), y: Math.round(y)
      };
    } else if (hit.kind === 'relBuy') {
      let r;
      try { r = reliability ? reliability.buy() : { ok: false, reason: 'no-service', cost: null }; } catch (e) { noteError('rel.buy', e); r = { ok: false, reason: 'error', cost: null }; }
      if (r && r.ok) {
        stats.techBuys.push({ level: r.level, prevLevel: r.prevLevel, cost: r.cost, at: Date.now() });
        if (stats.techBuys.length > 20) stats.techBuys.shift();
      }
      res = {
        kind: 'relBuy', ok: !!(r && r.ok), reason: (r && r.reason) || null,
        level: (r && r.level) | 0, cost: r && isNum(r.cost) ? r.cost : null,
        x: Math.round(x), y: Math.round(y)
      };
      if (onTechBuy) { try { onTechBuy(res); } catch (e) { noteError('onTechBuy', e); } }
    } else if (hit.kind === 'settingsEntry') {
      const changed = openPanel(panel === 'settings' ? null : 'settings');
      res = { kind: 'settingsEntry', ok: changed, reason: changed ? null : 'same', panel: panel, x: Math.round(x), y: Math.round(y) };
    } else if (hit.kind === 'setSlide') {
      const r = applySlideAt(hit.key, hit.x, hit.x + hit.w, x, 'commit');
      res = { kind: 'setSlide', ok: !!(r && r.ok), key: hit.key, pct: r ? r.pct : null, value: r ? r.value : null, x: Math.round(x), y: Math.round(y) };
    } else if (hit.kind === 'setMute') {
      const r = settingsSvc ? settingsSvc.muteToggle(hit.key) : null;
      if (r && r.muted) settingsSetMsg(null);
      res = { kind: 'setMute', ok: !!(r && r.ok), key: hit.key, muted: !!(r && r.muted), value: r ? r.value : null, x: Math.round(x), y: Math.round(y) };
    } else if (hit.kind === 'setToggle') {
      const r = settingsSvc ? settingsSvc.toggle(hit.key) : null;
      if (hit.key === 'vibration' && r && r.value === true) {
        const sup = fbp('supported');
        if (sup === false) settingsSetMsg(i18n.SETTINGS.NO_VIBRATE);
      }
      res = { kind: 'setToggle', ok: !!(r && r.ok), key: hit.key, value: r ? r.value : null, x: Math.round(x), y: Math.round(y) };
    } else if (hit.kind === 'nav') {
      if (hit.key === 'lab') {
        if (!reliability && !researchAvailable()) {
          res = { kind: 'nav', ok: false, reason: 'greybox', key: hit.key, index: hit.index, x: Math.round(x), y: Math.round(y) };
        } else {
          const target = panel === 'lab' ? null : 'lab';
          const changed = openPanel(target);
          res = { kind: 'nav', ok: changed, reason: changed ? null : 'same', key: 'lab', index: hit.index, panel: panel, x: Math.round(x), y: Math.round(y) };
        }
      } else if (hit.key === 'orders') {
        if (!ordersAvailable()) {
          res = { kind: 'nav', ok: false, reason: 'greybox', key: hit.key, index: hit.index, x: Math.round(x), y: Math.round(y) };
        } else {
          const target = panel === 'orders' ? null : 'orders';
          const changed = openPanel(target);
          res = { kind: 'nav', ok: changed, reason: changed ? null : 'same', key: 'orders', index: hit.index, panel: panel, x: Math.round(x), y: Math.round(y) };
        }
      } else if (hit.key === 'shop') {
        if (!shopAvailable()) {
          res = { kind: 'nav', ok: false, reason: 'greybox', key: hit.key, index: hit.index, x: Math.round(x), y: Math.round(y) };
        } else {
          const target = panel === 'shop' ? null : 'shop';
          const changed = openPanel(target);
          res = { kind: 'nav', ok: changed, reason: changed ? null : 'same', key: 'shop', index: hit.index, panel: panel, x: Math.round(x), y: Math.round(y) };
        }
      } else if (hit.key === 'map') {
        if (!altitude) {
          res = { kind: 'nav', ok: false, reason: 'greybox', key: hit.key, index: hit.index, x: Math.round(x), y: Math.round(y) };
        } else {
          const target = panel === 'map' ? null : 'map';
          const changed = openPanel(target);
          res = { kind: 'nav', ok: changed, reason: changed ? null : 'same', key: 'map', index: hit.index, panel: panel, x: Math.round(x), y: Math.round(y) };
        }
      } else if (hit.key === 'launch' && panel) {
        openPanel(null);
        res = { kind: 'nav', ok: true, reason: null, key: 'launch', index: hit.index, panel: null, x: Math.round(x), y: Math.round(y) };
      } else {
        res = { kind: 'nav', ok: false, reason: 'greybox', key: hit.key, index: hit.index, x: Math.round(x), y: Math.round(y) };
      }
    } else {
      res = { kind: 'nav', ok: false, reason: 'greybox', key: hit.key, index: hit.index, x: Math.round(x), y: Math.round(y) };
    }
    stats.lastTap = res;
    if (res.kind === 'settingsEntry' || res.kind === 'setSlide' || res.kind === 'setMute' || res.kind === 'setToggle') stats.lastSettings = res;
    if (res.kind && String(res.kind).indexOf('orbit') === 0 && res.kind !== 'orbitDouble') {
      stats.orbitOps.push({
        kind: res.kind, ok: !!res.ok, reason: res.reason || null,
        id: res.id != null ? res.id : null, cell: res.cell || null,
        linked: res.linked === true, hint: res.hint || null, panel: res.panel || null
      });
      if (stats.orbitOps.length > 30) stats.orbitOps.shift();
    }
    if (res.kind && String(res.kind).indexOf('atrium') === 0) {
      stats.atriumOps.push({ kind: res.kind, ok: !!res.ok, reason: res.reason || null, id: res.id != null ? res.id : null });
      if (stats.atriumOps.length > 30) stats.atriumOps.shift();
    }
    if (res.kind && String(res.kind).indexOf('rec') === 0) {
      stats.recoveryOps.push({ kind: res.kind, ok: !!res.ok, reason: res.reason || null, id: res.id != null ? res.id : null, op: (res.kind === 'recUnlock' || res.kind === 'recUse') ? res.kind : null });
      if (stats.recoveryOps.length > 30) stats.recoveryOps.shift();
    }
    if (res.kind && String(res.kind).indexOf('res') === 0) {
      const op = {
        kind: res.kind, ok: !!res.ok, reason: res.reason || null,
        id: res.id != null ? res.id : null, slot: res.slot != null ? res.slot : null,
        op: res.op || null, index: res.index != null ? res.index : null,
        armed: res.armed === true, method: res.method || null,
        gems: res.gems != null ? res.gems : null, level: res.level != null ? res.level : null
      };
      stats.researchOps.push(op);
      if (stats.researchOps.length > 40) stats.researchOps.shift();
      if (onResearch && res.kind !== 'resTab' && res.kind !== 'resSlot') {
        try { onResearch(res); } catch (e) { noteError('onResearch', e); }
      }
    }
    if (res.ok) {
      if (res.kind === 'tab' && res.changed) stats.tabSwitches++;
      if (res.kind === 'card') {
        stats.buys.push({ id: res.id, cardKind: res.cardKind, cost: res.cost, at: Date.now() });
        if (stats.buys.length > 20) stats.buys.shift();
        if (onBuy) { try { onBuy(res); } catch (e) { noteError('onBuy', e); } }
      }
    }
    emitFeedback(res, hit);
    try { draw(true); } catch (e) { noteError('draw.afterTap', e); }
    return res;
  }
  function sceneFocus(key, unit) {
    const u = unit == null ? null : (unit | 0);
    if (panel !== null) return { ok: false, key: key || null, unit: u, reason: 'panel-open', tab: null, card: null, focused: false };
    let tabs = [];
    try { tabs = (api.OCG && api.OCG.tierTabs) ? (api.OCG.tierTabs(api.el.tier) || []) : []; } catch (e) { noteError('sceneFocus.tabs', e); tabs = []; }
    let tb = null;
    for (let i = 0; i < tabs.length; i++) if (tabs[i] && Array.isArray(tabs[i].slots) && tabs[i].slots.indexOf(key) >= 0) { tb = tabs[i]; break; }
    if (!tb) return { ok: false, key: key || null, unit: u, reason: 'no-slot', tab: null, card: null, focused: false };
    if (collapsed) { collapsed = false; dirty = true; }
    if (api.el.tab !== tb.id) {
      const r = tapTab(tb.id);
      if (!r || !r.ok) return { ok: false, key: key || null, unit: u, reason: (r && r.reason) || 'tab', tab: api.el.tab || null, card: null, focused: false };
    }
    let found = false;
    try {
      const m = buildModel();
      const cards = (m && m.cards) || [];
      let idx = -1;
      for (let ci = 0; ci < cards.length; ci++) if (cards[ci] && cards[ci].id === key) { idx = ci; break; }
      if (idx >= 0) {
        found = true;
        const per = CARDS_PER_PAGE || 4;
        const page = Math.floor(idx / per);
        if (page !== cardPage) cardPage = page;
        focusCard = { id: key, until: Date.now() / 1000 + MOTION.focusMs / 1000 };
        dirty = true; lastSignature = '';
      }
    } catch (e) { noteError('sceneFocus.cards', e); }
    return { ok: true, key: key || null, unit: u, tab: tb.id, card: found ? key : null, focused: found, reason: found ? null : 'card-not-visible' };
  }
  function motionSnapshot() {
    return {
      t: round2(animT),
      press: pressFx ? { id: pressFx.id, hit: pressFx.hit, p: round2(p01(pressFx, pressFx.dur)) } : null,
      panel: panelFx ? (function () { const p = p01(panelFx, panelFx.dur); return { key: panelFx.key, p: round2(p), dy: round2((1 - EASE.outCubic(p)) * MOTION.panelDy) }; })() : null,
      pulse: pulseFx ? { id: pulseFx.id, p: round2(p01(pulseFx, MOTION.pulseMs / 1000)) } : null,
      shake: shakeFx ? (function () { const p = p01(shakeFx, MOTION.shakeMs / 1000); return { id: shakeFx.id, p: round2(p), dx: round2(Math.sin(p * Math.PI * 3) * MOTION.shakeAmp * (1 - p)) }; })() : null,
      focus: focusCard ? { id: focusCard.id, remain: round2(Math.max(0, focusCard.until - Date.now() / 1000)) } : null,
      counts: {
        presses: motionCounts.presses, panels: motionCounts.panels, pulses: motionCounts.pulses, shakes: motionCounts.shakes,
        framesPress: motionCounts.framesPress, framesPanel: motionCounts.framesPanel, framesPulse: motionCounts.framesPulse,
        framesShake: motionCounts.framesShake, framesFocus: motionCounts.framesFocus
      },
      last: { pressId: motionLast.pressId, panelKey: motionLast.panelKey, panelMaxDy: round2(motionLast.panelMaxDy), pulseId: motionLast.pulseId, shakeId: motionLast.shakeId }
    };
  }
  function snapshot() {
    const m = current;
    return {
      attached: attached,
      width: round2(w),
      height: round2(h),
      safeTop: safeTop,
      safeBottom: safeBottom,
      capsule: menuButton ? { top: round2(menuButton.top), bottom: round2(menuButton.bottom), left: round2(menuButton.left), right: round2(menuButton.right), width: round2(menuButton.width), height: round2(menuButton.height) } : null,
      dpr: dpr,
      refreshMs: Math.round(REFRESH_SEC * 1000),
      draws: stats.draws,
      tab: m ? m.tab : null,
      tabs: m ? m.tabs : [],
      cards: m ? m.cards : [],
      cardPage: m ? m.cardPage : cardPage,
      cardPages: m ? m.cardPages : 1,
      cardPerPage: CARDS_PER_PAGE,
      hud: m ? m.hud : null,
      tip: m ? m.tip : null,
      nav: m ? m.nav : [],
      panel: m ? m.panel : panel,
      lab: m ? m.lab : null,
      research: m ? (m.research || null) : null,
      researchBusy: researchBusy,
      researchMsg: researchMsg ? researchMsg.text : '',
      researchSkipArm: resSkipArm ? { slot: resSkipArm.slot | 0, until: resSkipArm.until } : null,
      orbit: m ? m.orbit : null,
      orbitEntry: m ? (m.orbitEntry || null) : null,
      atrium: m ? m.atrium : null,
      atriumEntry: m ? (m.atriumEntry || null) : null,
      atriumMsg: atriumMsg ? atriumMsg.text : '',
      recovery: m ? (m.recovery || null) : null,
      recoveryEntry: m ? (m.recoveryEntry || null) : null,
      recoveryMsg: recoveryMsg ? recoveryMsg.text : '',
      recBanner: m ? (m.recBanner || null) : null,
      orders: m ? (m.orders || null) : null,
      shop: m ? (m.shop || null) : null,
      star: m ? (m.star || null) : null,
      settings: m ? (m.settings || null) : null,
      settingsMsg: settingsMsg ? settingsMsg.text : '',
      slideDrag: slideDrag ? { key: slideDrag.key, x0: slideDrag.x0, x1: slideDrag.x1 } : null,
      settingsEntryRect: settingsEntryRect,
      lastSettings: lastSettingsOp,
      shopBusy: shopBusy,
      shopMsg: shopMsg ? shopMsg.text : '',
      orbitHint: orbitHint ? { x: orbitHint.x, y: orbitHint.y } : null,
      orbitAdBusy: orbitAdBusy,
      orbitAdLast: orbitAdLast ? {
        rewarded: !!orbitAdLast.rewarded, reason: orbitAdLast.reason || null, adStatus: orbitAdLast.adStatus || null,
        ok: !!orbitAdLast.ok, extra: orbitAdLast.extra | 0, points: orbitAdLast.points == null ? null : (orbitAdLast.points | 0)
      } : null,
      strip: m ? m.strip : null,
      toast: m ? m.toast : null,
      warn: m ? !!m.warn : warnT > 0,
      rel: relSnapshot(),
      collapsed: m && m.sheet ? !!m.sheet.collapsed : collapsed,
      sheet: m ? m.sheet : null,
      toggleRect: m && m.sheet ? (m.sheet.toggleRect || null) : null,
      viewport: m ? m.viewport || null : lastViewport,
      layout: m ? m.layout : null,
      hits: hits.length,
      texts: texts.slice(),
      stats: {
        taps: stats.taps,
        swipes: stats.swipes,
        tabSwitches: stats.tabSwitches,
        buys: stats.buys.slice(),
        techBuys: stats.techBuys.slice(),
        orbitOps: stats.orbitOps.slice(),
        orbitDoubles: stats.orbitDoubles,
        atriumOps: stats.atriumOps.slice(),
        recoveryOps: stats.recoveryOps.slice(),
        shopOps: stats.shopOps.slice(),
        researchOps: stats.researchOps.slice(),
        sceneOps: stats.sceneOps.slice(),
        settingsOps: stats.settingsOps.slice(),
        lastSettings: stats.lastSettings,
        lastTap: stats.lastTap,
        lastSwipe: stats.lastSwipe,
        lastScene: stats.lastScene
      },
      overlay: {
        enabled: !!overlay,
        calloutCount: ovDrawn.calloutCount,
        hitCount: ovDrawn.hitCount,
        floatCount: ovDrawn.floatCount,
        texts: ovDrawn.texts.slice(),
        raw: ovDrawn.raw.slice(),
        transformed: ovDrawn.transformed ? { k: round2(ovDrawn.transformed.k), ox: round2(ovDrawn.transformed.ox), oy: round2(ovDrawn.transformed.oy), z: round2(ovDrawn.transformed.z) } : null,
        focusCard: ovDrawn.focusCard ? { id: ovDrawn.focusCard.id, until: ovDrawn.focusCard.until } : null,
        draws: stats.overlayDraws,
        misses: (i18n.OVERLAY && i18n.OVERLAY.misses) ? i18n.OVERLAY.misses.slice() : []
      },
      theme: {
        name: theme.NAME, version: theme.VERSION, colors: Object.keys(COLORS).length,
        motion: { pressMs: MOTION.pressMs, panelInMs: MOTION.panelInMs, panelDy: MOTION.panelDy, pulseMs: MOTION.pulseMs, shakeMs: MOTION.shakeMs, focusMs: MOTION.focusMs, toastSlideMs: MOTION.toastSlideMs }
      },
      motion: motionSnapshot(),
      qa: { draws: qaLast.draws, overflowCount: qaLast.overflowCount, clipCount: qaLast.clipCount, overflow: qaLast.overflow.slice(), clip: qaLast.clip.slice() },
      errors: errors.slice()
    };
  }
  function attach() {
    if (attached) return;
    const G = env.globalObject();
    const PIXI = G.PIXI;
    if (!PIXI) throw new Error('ui-layer: PIXI 未就绪');
    if (!createCanvas) throw new Error('ui-layer: 缺少 createCanvas');
    const cw = Math.max(1, Math.round(w * dpr));
    const ch = Math.max(1, Math.round(h * dpr));
    canvas = createCanvas(cw, ch);
    if (!canvas) throw new Error('ui-layer: 离屏画布创建失败');
    canvas.width = cw;
    canvas.height = ch;
    ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('ui-layer: 2D 上下文不可用');
    draw(true);
    texture = PIXI.Texture.from(canvas);
    sprite = new PIXI.Sprite(texture);
    sprite.scale.set(1 / dpr, 1 / dpr);
    sprite.position.set(0, 0);
    const ig = api.ig;
    if (!ig || !ig.app || !ig.app.stage) throw new Error('ui-layer: Pixi 舞台未就绪');
    ig.app.stage.addChild(sprite);
    ig.uiSprite = sprite;
    attached = true;
  }
  function rebuildSprite() {
    if (!attached) return false;
    const G = env.globalObject();
    const PIXI = G.PIXI;
    const ig = api.ig;
    if (!PIXI || !ig || !ig.app || !ig.app.stage || !canvas) return false;
    try {
      if (sprite) {
        try { if (sprite.parent === ig.app.stage) ig.app.stage.removeChild(sprite); } catch (e) { /* ignore */ }
        try { sprite.destroy({ texture: false, textureSource: false }); } catch (e) { /* ignore */ }
      }
      if (texture) { try { texture.destroy(true); } catch (e) { /* ignore */ } }
    } catch (e) { noteError('sprite.destroy', e); }
    texture = PIXI.Texture.from(canvas);
    sprite = new PIXI.Sprite(texture);
    sprite.scale.set(1 / dpr, 1 / dpr);
    sprite.position.set(0, 0);
    ig.app.stage.addChild(sprite);
    ig.uiSprite = sprite;
    return true;
  }
  function resize(nw, nh, nsTop, nsBottom, nCapsule) {
    if (!(nw > 0) || !(nh > 0)) return;
    const nt = isNum(nsTop) ? Math.max(0, nsTop) : safeTop;
    const nb = isNum(nsBottom) ? Math.max(0, nsBottom) : safeBottom;
    const nm = nCapsule === undefined ? menuButton : normMenuButton(nCapsule, nw, nh);
    if (Math.abs(nw - w) < 0.5 && Math.abs(nh - h) < 0.5 && nt === safeTop && nb === safeBottom && sameCapsule(nm, menuButton)) return;
    w = nw;
    h = nh;
    safeTop = nt;
    safeBottom = nb;
    menuButton = nm;
    if (canvas) {
      const cw = Math.max(1, Math.round(w * dpr));
      const ch = Math.max(1, Math.round(h * dpr));
      canvas.width = cw;
      canvas.height = ch;
    }
    lastSignature = '';
    try { rebuildSprite(); } catch (e) { noteError('sprite.rebuild', e); }
    draw(true);
  }
  const OV_COL = theme.OVERLAY_COLORS;
  const OV_GRAY = COLORS.ink3;
  const OV_INK = COLORS.ink;
  let ovDrawn = { texts: [], raw: [], calloutCount: 0, hitCount: 0, floatCount: 0, transformed: null, focusCard: null };
  function ovColorOf(node) {
    const c = node.classList;
    const names = ['amber', 'blue', 'red', 'green', 'violet', 'yellow', 'cyan', 'white', 'teal', 'dimv'];
    for (let i = 0; i < names.length; i++) if (c.contains(names[i])) return OV_COL[names[i]];
    return null;
  }
  function ovHasTextCls(c) { return c.contains('v') || c.contains('l') || c.contains('u') || c.contains('anchor') || c.contains('tag') || c.contains('flag'); }
  function ovSizeOf(node, ts) {
    const c = node.classList;
    if (c.contains('v')) {
      if (c.contains('huge')) return { size: 19, weight: 700 };
      if (c.contains('big')) return { size: 14 * ts, weight: 600 };
      if (c.contains('sm')) return { size: 9.4 * ts, weight: 600 };
      return { size: 10.5 * ts, weight: 600 };
    }
    if (c.contains('l')) return { size: 8.4 * ts, weight: 600 };
    if (c.contains('u')) return { size: 8 * ts, weight: 600 };
    if (c.contains('anchor')) return { size: (c.contains('sm') ? 10 : 11) * ts, weight: 700 };
    if (c.contains('tag')) return { size: 8.4 * ts, weight: 700 };
    if (c.contains('flag')) return { size: 7.2 * ts, weight: 700 };
    return null;
  }
  function ovStyle(node, ts, par) {
    const st = { size: par.size, weight: par.weight, color: par.color, alpha: par.alpha, scale: par.scale, ml: 0, mr: 0, hidden: false };
    const sz = ovSizeOf(node, ts);
    if (sz) {
      st.size = sz.size; st.weight = sz.weight;
      const col = ovColorOf(node);
      if (col) st.color = col;
      else if (node.classList.contains('l') || node.classList.contains('u') || node.classList.contains('tag') || node.classList.contains('flag')) st.color = OV_GRAY;
      else st.color = OV_INK;
    } else {
      const col = ovColorOf(node);
      if (col) st.color = col;
    }
    const sty = node.style;
    if (sty) {
      if (sty.display === 'none') st.hidden = true;
      if (node.classList.contains('hide')) st.hidden = true;
      if (sty.color) st.color = sty.color;
      const op = sty.opacity;
      if (op !== '' && op != null) { const o = parseFloat(op); if (o === o) st.alpha = par.alpha * o; }
      const ml = sty.marginLeft != null && sty.marginLeft !== '' ? sty.marginLeft : sty['margin-left'];
      if (ml) { const v = parseFloat(ml); if (v === v && v !== 0) st.ml = /em\s*$/.test(String(ml)) ? v * st.size : v; }
      const mr = sty.marginRight != null && sty.marginRight !== '' ? sty.marginRight : sty['margin-right'];
      if (mr) { const v2 = parseFloat(mr); if (v2 === v2 && v2 !== 0) st.mr = /em\s*$/.test(String(mr)) ? v2 * st.size : v2; }
      const tf = sty.transform || '';
      if (tf) { const m = /scale\(\s*([0-9.]+)\s*\)/.exec(tf); if (m) { const sv = parseFloat(m[1]); if (sv > 0) st.scale = par.scale * sv; } }
    }
    return st;
  }
  function ovCollect(node, ts, st, lines, pendMl) {
    const kids = node.children || [];
    if (kids.length === 0) {
      const raw = String(node.textContent == null ? '' : node.textContent);
      const txt = raw.replace(/\s+/g, ' ').trim();
      if (!txt) return;
      let zh = txt;
      try { zh = i18n.OVERLAY.text(txt); } catch (e) { zh = txt; }
      lines[lines.length - 1].push({ text: zh, raw: txt, size: st.size * st.scale, weight: st.weight, color: st.color, alpha: st.alpha, ml: (st.ml || 0) + (pendMl || 0), mr: st.mr || 0 });
      return;
    }
    let pm = pendMl || 0;
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i];
      if (!k || (k.nodeType !== 1 && k.nodeType !== 3)) continue;
      if (k.nodeType === 3) {
        const t = String(k.textContent == null ? '' : k.textContent).replace(/\s+/g, ' ').trim();
        if (!t) continue;
        let zh = t;
        try { zh = i18n.OVERLAY.text(t); } catch (e) { zh = t; }
        lines[lines.length - 1].push({ text: zh, raw: t, size: st.size * st.scale, weight: st.weight, color: st.color, alpha: st.alpha, ml: pm, mr: st.mr || 0 });
        pm = 0;
        continue;
      }
      if (k.tagName === 'BR') { lines.push([]); pm = 0; continue; }
      if (k.classList.contains('hide')) continue;
      const ks = ovStyle(k, ts, st);
      if (ks.hidden) continue;
      ks.ml += pm; pm = 0;
      ovCollect(k, ts, ks, lines, 0);
    }
  }
  function drawOverlay() {
    const D = { texts: [], raw: [], calloutCount: 0, hitCount: 0, floatCount: 0, transformed: null, focusCard: focusCard ? { id: focusCard.id, until: focusCard.until } : null };
    if (!overlay || !overlay.roots) { ovDrawn = D; return; }
    let T = null;
    try { T = overlay.transform(); } catch (e) { T = null; }
    if (!T || !(T.k > 0)) { ovDrawn = D; return; }
    D.transformed = { k: T.k, ox: T.ox, oy: T.oy, z: T.z };
    let ts = 1;
    try { ts = overlay.ts(); } catch (e) { ts = 1; }
    if (!(ts > 0)) ts = 1;
    stats.overlayDraws++;
    let rootKids = [];
    try { rootKids = overlay.roots.callouts.children || []; } catch (e) { rootKids = []; }
    let hitN = [];
    try { hitN = overlay.hitNodes(); } catch (e) { hitN = []; }
    D.hitCount = hitN.length;
    const zf = (T.k > 0 ? T.k : 1) * (T.z > 0 ? T.z : 1);
    const rootStyle = { size: 9.4 * ts * zf, weight: 600, color: OV_INK, alpha: 1, scale: 1, ml: 0, mr: 0 };
    const lines = [];
    for (let i = 0; i < rootKids.length; i++) {
      const node = rootKids[i];
      if (!node || node.nodeType !== 1 || !node.classList) continue;
      if (!node.classList.contains('co')) continue;
      if (node.classList.contains('hit') || node.classList.contains('hide')) continue;
      const left = parseFloat(node.style.left) || 0;
      const top = parseFloat(node.style.top) || 0;
      let p = null;
      try { p = overlay.toWindow(left, top); } catch (e) { p = null; }
      if (!p) continue;
      let op = 1;
      const oRaw = node.style.opacity;
      if (oRaw !== '' && oRaw != null) { const o = parseFloat(oRaw); if (o === o) op = o; }
      if (node.classList.contains('dim')) op *= 0.35;
      if (!(op > 0)) continue;
      const st = ovStyle(node, ts * zf, rootStyle);
      if (st.hidden) continue;
      lines.length = 0; lines.push([]);
      try { ovCollect(node, ts * zf, st, lines, 0); } catch (e) { noteError('overlay.collect', e); continue; }
      while (lines.length && lines[lines.length - 1].length === 0) lines.pop();
      while (lines.length && lines[0].length === 0) lines.shift();
      if (!lines.length) continue;
      D.calloutCount++;
      const cls = node.classList;
      const align = (cls.contains('tc') || cls.contains('bc') || cls.contains('mc')) ? 'center' : ((cls.contains('tr') || cls.contains('br') || cls.contains('mr')) ? 'right' : 'left');
      const valign = (cls.contains('bc') || cls.contains('br') || cls.contains('bl')) ? 'bottom' : ((cls.contains('ml') || cls.contains('mr') || cls.contains('mc')) ? 'middle' : 'top');
      ctx.save();
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.shadowColor = COLORS.textShadow; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
      let totalH = 0;
      const lh = [], lw = [];
      for (let li = 0; li < lines.length; li++) {
        const segs = lines[li];
        let wsum = 0, maxS = 0;
        for (let si = 0; si < segs.length; si++) {
          const sg = segs[si];
          const szp = Math.max(1, sg.size);
          ctx.font = uiFont(szp, sg.weight);
          sg.w = ctx.measureText(sg.text).width;
          if (!isFinite(sg.ml)) sg.ml = 0; if (!isFinite(sg.mr)) sg.mr = 0;
          wsum += sg.ml + sg.w + sg.mr;
          if (szp > maxS) maxS = szp;
        }
        const h = Math.max(maxS, 7) * 1.22;
        lh.push(h); lw.push(wsum); totalH += h;
      }
      let yTop;
      if (valign === 'bottom') yTop = p.y - totalH;
      else if (valign === 'middle') yTop = p.y - totalH / 2;
      else yTop = p.y;
      let cy = yTop;
      for (let li = 0; li < lines.length; li++) {
        const segs = lines[li];
        let x0;
        if (align === 'center') x0 = p.x - lw[li] / 2;
        else if (align === 'right') x0 = p.x - lw[li];
        else x0 = p.x;
        let cx = x0;
        const base = cy + lh[li] / 2;
        for (let si = 0; si < segs.length; si++) {
          const sg = segs[si];
          cx += sg.ml;
          ctx.font = uiFont(Math.max(1, sg.size), sg.weight);
          ctx.globalAlpha = clamp(op * (sg.alpha == null ? 1 : sg.alpha), 0, 1);
          ctx.fillStyle = sg.color || OV_INK;
          ctx.shadowBlur = 3;
          ctx.fillText(sg.text, cx, base);
          texts.push(sg.text); D.texts.push(sg.text); D.raw.push(sg.raw);
          cx += sg.w + sg.mr;
        }
        cy += lh[li];
      }
      ctx.restore();
      ctx.globalAlpha = 1; ctx.shadowBlur = 0; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    }
    let fl = [];
    try { fl = overlay.floats(); } catch (e) { fl = []; }
    D.floatCount = fl.length;
    for (let fi = 0; fi < fl.length; fi++) {
      const f = fl[fi];
      const p = clamp(f.ageMs / f.durMs, 0, 1);
      let dy, alpha, scale;
      if (p < 0.12) {
        const u = p / 0.12;
        dy = -0.6 * 9 * (1 - u) - 1.2 * 9 * u; // 底边相对锚点：-60% 高度 → -110% 高度
        alpha = u; scale = 0.8 + 0.28 * u;
      } else if (p < 0.25) {
        const u = (p - 0.12) / 0.13;
        dy = -(1.1 * 9 + (12 - 1.1 * 9) * u); alpha = 1; scale = 1.08 - 0.08 * u;
      } else if (p <= 0.7) {
        dy = -12; alpha = 1; scale = 1;
      } else {
        const u = (p - 0.7) / 0.3;
        dy = -(12 + 30 * u); alpha = clamp(1 - u, 0, 1); scale = 1;
      }
      const isShow = f.kind === 'vshow';
      const isMiss = f.kind === 'vmiss';
      const szf = (isShow ? 10.5 : 9) * ts;
      const col = isMiss ? COLORS.red : (isShow ? COLORS.out : OV_INK);
      let fop = alpha;
      if (String(f.cls || '').indexOf('vfl') >= 0) fop *= 0.85;
      let zh = f.raw || '';
      try { zh = i18n.OVERLAY.text(zh); } catch (e2) { zh = f.raw || ''; }
      let q = null;
      try { q = overlay.toWindow(f.x, f.y); } catch (e3) { q = null; }
      if (!q) continue;
      ctx.save();
      ctx.globalAlpha = clamp(fop, 0, 1);
      ctx.translate(q.x, q.y - dy);
      ctx.scale(scale, scale);
      ctx.font = uiFont(Math.max(1, szf), 700);
      ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      ctx.shadowColor = COLORS.shadow; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0; ctx.shadowBlur = 4;
      ctx.fillStyle = col;
      ctx.fillText(zh, 0, 0);
      ctx.restore();
      texts.push(zh); D.texts.push(zh); D.raw.push(f.raw || zh);
    }
    ctx.globalAlpha = 1; ctx.shadowBlur = 0; ctx.shadowColor = COLORS.shadowClear; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ovDrawn = D;
  }
  function tick(dt) {
    if (!attached) return;
    const d = dt > 0 ? dt : 0;
    animT += d;
    pollReliability();
    pollRecovery();
    let animating = false;
    if (toast) {
      toast.remain -= d;
      if (toast.remain <= 0) { toast = null; dirty = true; }
      else if (toast.remain > relMod.TRACK.toastMs / 1000 - MOTION.toastSlideMs / 1000) animating = true;
    }
    if (warnT > 0) {
      warnT -= d;
      if (warnT < 0) warnT = 0;
      animating = true;
      if (warnT === 0) dirty = true;
    }
    if (orbitAdMsg) {
      orbitAdMsg.remain -= d;
      if (orbitAdMsg.remain <= 0) { orbitAdMsg = null; dirty = true; }
    }
    if (atriumMsg) {
      atriumMsg.remain -= d;
      if (atriumMsg.remain <= 0) { atriumMsg = null; dirty = true; }
    }
    if (recoveryMsg) {
      recoveryMsg.remain -= d;
      if (recoveryMsg.remain <= 0) { recoveryMsg = null; dirty = true; }
    }
    if (shopMsg) {
      shopMsg.remain -= d;
      if (shopMsg.remain <= 0) { shopMsg = null; dirty = true; }
    }
    if (researchMsg) {
      researchMsg.remain -= d;
      if (researchMsg.remain <= 0) { researchMsg = null; dirty = true; }
    }
    if (settingsMsg) {
      settingsMsg.remain -= d;
      if (settingsMsg.remain <= 0) { settingsMsg = null; dirty = true; }
    }
    if (resSkipArm) {
      if (Date.now() / 1000 >= resSkipArm.until) { resSkipArm = null; dirty = true; }
    }
    if (recNotice) {
      recNotice.remain -= d;
      if (recNotice.remain <= 0) { recNotice = null; dirty = true; }
    }
    if (focusCard && Date.now() / 1000 >= focusCard.until) { focusCard = null; dirty = true; }
    let ovAnim = false;
    if (overlay) {
      let nf = 0;
      try { nf = overlay.floats().length; } catch (e) { nf = 0; }
      if (nf > 0) ovAnim = true; else if (ovHadFloats) dirty = true;
      ovHadFloats = nf > 0;
    }
    let fxAnim = false;
    if (panelFx && !panel) panelFx = null;
    if (pressFx) { if (animT - pressFx.t0 >= pressFx.dur) { pressFx = null; dirty = true; } else fxAnim = true; }
    if (panelFx) { if (animT - panelFx.t0 >= panelFx.dur) { panelFx = null; dirty = true; } else fxAnim = true; }
    if (pulseFx) { if (animT - pulseFx.t0 >= MOTION.pulseMs / 1000) { pulseFx = null; dirty = true; } else fxAnim = true; }
    if (shakeFx) { if (animT - shakeFx.t0 >= MOTION.shakeMs / 1000) { shakeFx = null; dirty = true; } else fxAnim = true; }
    if (focusCard) fxAnim = true;
    acc += d;
    if (animating || ovAnim || fxAnim) {
      if (acc < 1 / 30) return; // 失效率提示条滑入 / HUD 警示期 / 覆盖层飘字动画约 30fps 重绘
    } else if (!dirty && acc < REFRESH_SEC) {
      return;
    }
    acc = 0;
    dirty = false;
    try { draw(false); } catch (e) { noteError('draw', e); }
  }
  return {
    attach: attach,
    resize: resize,
    tick: tick,
    handleTap: handleTap,
    handleSwipe: handleSwipe,
    handleDown: handleDown,
    handleMove: handleMove,
    handleUp: handleUp,
    snapshot: snapshot,
    sceneFocus: sceneFocus,
    isAttached: function () { return attached; }
  };
}
module.exports = { create: createLayer, NAV_ITEMS: NAV_ITEMS, COLORS: COLORS, REFRESH_SEC: REFRESH_SEC, THEME: theme };

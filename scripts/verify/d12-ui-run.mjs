#!/usr/bin/env node
// D12 M2 界面精修验证（Node，无浏览器）：主题 token / 缓动数学 / ui-layer 静态与运行时 / 三套预算 / scan。
// 用法：node scripts/verify/d12-ui-run.mjs  产出：artifacts/d12/d12-ui-report.json
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const P = (rel) => path.join(ROOT, rel);
const THEME_PATH = P('minigame/js/stage/ui-theme.js');
const UI_PATH = P('minigame/js/stage/ui-layer.js');
const I18N_PATH = P('minigame/js/stage/ui-i18n.js');
const VENUE_PATH = P('minigame/js/stage/venue.js');
const BUNDLE_PATH = P('minigame/js/orig/bundle.js');
const AUDIO_PATH = P('minigame/js/platform/audio.js');
const HAPTICS_PATH = P('minigame/js/platform/haptics.js');
const SETTINGS_PATH = P('minigame/js/gameplay/settings.js');
const OVERLAY_PATH = P('minigame/js/platform/overlay.js');
const HOST_PATH = P('minigame/js/platform/orig-host.js');
const VHTML_PATH = P('scripts/harness/venue.html');
const SCAN_PATH = P('artifacts/m0/scan-report.json');
const ART = P('artifacts/d12');
fs.mkdirSync(ART, { recursive: true });
const require = createRequire(import.meta.url);
const theme = require(THEME_PATH);
const ui = require(UI_PATH);
const checks = [];
const report = { id: 'd12-ui-run', startedAt: new Date().toISOString(), checks, pass: false };
function mkCheck(name, ok, detail) {
  checks.push({ name, ok: !!ok, detail: detail === undefined ? null : detail });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}` + (ok ? '' : '  ' + JSON.stringify(detail).slice(0, 700)));
  return !!ok;
}
const near = (a, b, e = 1e-9) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= e;
const txt = (p) => fs.readFileSync(p, 'utf8');
const bytes = (p) => fs.statSync(p).size;
const occ = (s, k) => { let n = 0, i = -1; while ((i = s.indexOf(k, i + 1)) >= 0) n++; return n; };
const rxCount = (s, re) => (s.match(re) || []).length;
const sha16 = (b) => crypto.createHash('sha256').update(b).digest('hex').slice(0, 16);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

try {
  const themeSrc = txt(THEME_PATH), uiSrc = txt(UI_PATH);
  const legacy = {
    hudBg: '#070a0f', panelBg: '#070a0f', cardBg: '#0b1017', cardLine: '#2b323a', line: '#1b2026', line2: '#2b323a', line3: '#4a535d',
    ink: '#e9edf2', ink2: '#a5aeb8', ink3: '#6b747e', inkDark: '#04121a', teal: '#63d3dc', cyan: '#3ccdff', out: '#46e08a', tok: '#ffb23e', new: '#ff3d5e',
    btnOnBg: '#0e2c25', btnOffBg: '#0c1016', tipBg: '#0b1118', cashBg: '#0c1c14', tabOffBg: '#0d1219', warnBg: '#170c10', modalDim: 'rgba(3,7,11,0.72)'
  };
  const added = { red: '#ff4f4f', yellow: '#ffe066', violet: '#a98bff', blue: '#5b9dff', sky: '#4fd8ff', inkBright: '#e6edf7', steel: '#424950', knob: '#1b2028', shadow: '#000', shadowClear: 'rgba(0,0,0,0)', textShadow: 'rgba(0,0,0,0.92)' };
  const overlay = { amber: '#ffb23e', blue: '#5b9dff', red: '#ff4f4f', green: '#46e08a', violet: '#a98bff', yellow: '#ffe066', cyan: '#4fd8ff', white: '#e6edf7', teal: '#63d3dc', dimv: '#424950' };
  const type = { micro: 8, tiny: 8.5, small: 9.4, note: 9.5, body2: 10, body: 10.5, sub: 11, label: 11.5, label2: 12, name: 12.5, num: 13, num2: 13.5, strong: 14, title: 17 };
  const motion = { pressMs: 120, pressAlpha: 0.7, pressFill: 0.08, panelInMs: 200, panelDy: 12, focusMs: 1200, pulseMs: 240, pulseAlpha: 0.9, shakeMs: 240, shakeAmp: 3, toastSlideMs: 240, toastDy: 26 };
  const radius = { sm: 4, md: 5, lg: 6, pill: 13 };
  const space = [2, 4, 6, 8, 10, 12, 14, 16];

  // 01 API 面
  {
    const need = ['NAME', 'VERSION', 'COLORS', 'OVERLAY_COLORS', 'FONT', 'font', 'TYPE', 'RADIUS', 'SPACE', 'MOTION', 'EASE', 'clamp01'];
    const miss = need.filter((k) => !(k in theme));
    const ok = miss.length === 0 && theme.NAME === 'starharbor-blueprint' && theme.VERSION === 'd12-theme-1' && typeof theme.font === 'function' && typeof theme.clamp01 === 'function';
    report.themeApi = { miss, NAME: theme.NAME, VERSION: theme.VERSION, keys: Object.keys(theme), bytes: bytes(THEME_PATH), sha16: sha16(fs.readFileSync(THEME_PATH)) };
    mkCheck('theme.api', ok, report.themeApi);
  }
  // 02 旧 23 色原值
  {
    const miss = Object.keys(legacy).filter((k) => theme.COLORS[k] !== legacy[k]);
    const ok = miss.length === 0;
    report.colorsLegacy = { count: Object.keys(legacy).length, miss };
    mkCheck('colors.legacy', ok, report.colorsLegacy);
  }
  // 03 新 11 语义色
  {
    const miss = Object.keys(added).filter((k) => theme.COLORS[k] !== added[k]);
    const keys = Object.keys(theme.COLORS);
    const ok = miss.length === 0 && keys.length === 34;
    report.colorsNew = { count: Object.keys(added).length, total: keys.length, miss };
    mkCheck('colors.new', ok, report.colorsNew);
  }
  // 04 overlay 10 键映射
  {
    const need = ['amber', 'blue', 'red', 'green', 'violet', 'yellow', 'cyan', 'white', 'teal', 'dimv'];
    const keys = Object.keys(theme.OVERLAY_COLORS);
    const miss = need.filter((k) => theme.OVERLAY_COLORS[k] !== overlay[k]);
    const ok = miss.length === 0 && keys.length === 10 && same(keys, need);
    report.overlayColors = { count: keys.length, miss, keys, values: theme.OVERLAY_COLORS };
    mkCheck('overlayColors', ok, report.overlayColors);
  }
  // 05 MOTION 12 键精确
  {
    const miss = Object.keys(motion).filter((k) => theme.MOTION[k] !== motion[k]);
    const ok = miss.length === 0 && Object.keys(theme.MOTION).length === 12;
    report.motionTokens = { count: Object.keys(theme.MOTION).length, miss };
    mkCheck('motion', ok, report.motionTokens);
  }
  // 06 EASE 数学 + clamp01
  {
    const e = theme.EASE, c = theme.clamp01;
    const pts = [0, 0.25, 0.5, 0.75, 1];
    const math = {
      outCubic05: e.outCubic(0.5), outQuad05: e.outQuad(0.5), inOutQuad025: e.inOutQuad(0.25),
      linear: e.linear(0.3), outCubic: pts.map((t) => e.outCubic(t)), outQuad: pts.map((t) => e.outQuad(t)), inOutQuad: pts.map((t) => e.inOutQuad(t))
    };
    const lo = [c(-1), c(NaN), c(undefined), c(0), c(0.5), c('0.5'), c(1), c(2), c('x')];
    const ok = Object.keys(e).length === 4 && typeof e.linear === 'function' && typeof e.outQuad === 'function' && typeof e.outCubic === 'function' && typeof e.inOutQuad === 'function' &&
      near(math.outCubic05, 0.875) && near(math.outQuad05, 0.75) && near(math.inOutQuad025, 0.125) && near(e.linear(0.3), 0.3) &&
      near(e.outCubic(0.25), 0.578125) && near(e.outCubic(0.75), 0.984375) && near(e.outQuad(0.25), 0.4375) && near(e.outQuad(0.75), 0.9375) &&
      near(e.inOutQuad(0.5), 0.5) && near(e.inOutQuad(0.75), 0.875) &&
      near(lo[0], 0) && near(lo[1], 0) && near(lo[2], 0) && near(lo[3], 0) && near(lo[4], 0.5) && near(lo[5], 0.5) && near(lo[6], 1) && near(lo[7], 1) && near(lo[8], 0);
    report.ease = { keys: Object.keys(e), math, clamp: lo };
    mkCheck('ease', ok, report.ease);
  }
  // 07 font 逐字节一致
  {
    const exp = (px, weight) => String(weight || 600) + ' ' + px + 'px "PingFang SC","Microsoft YaHei",sans-serif';
    const samples = [[12.5, 700], [10, 600], [8.5, 0], [14, 600], [11.5, 400], ['13', '700']];
    const got = samples.map(([px, w]) => theme.font(px, w));
    const bad = samples.filter(([px, w], i) => got[i] !== exp(px, w));
    const ok = bad.length === 0 && typeof theme.FONT === 'string' && theme.FONT.length > 0;
    report.font = { bad: bad.length, samples: got.slice(0, 3) };
    mkCheck('font', ok, report.font);
  }
  // 08 TYPE / RADIUS / SPACE
  {
    const tmiss = Object.keys(type).filter((k) => theme.TYPE[k] !== type[k]);
    const rmiss = Object.keys(radius).filter((k) => theme.RADIUS[k] !== radius[k]);
    const ok = tmiss.length === 0 && Object.keys(theme.TYPE).length === 14 && rmiss.length === 0 && Object.keys(theme.RADIUS).length === 4 && same(theme.SPACE, space);
    report.typeScale = { typeCount: Object.keys(theme.TYPE).length, tmiss, radius: theme.RADIUS, rmiss, space: theme.SPACE };
    mkCheck('type', ok, report.typeScale);
  }
  // 09 ui-layer Node require 与导出
  {
    const wantNav = [['shop', '商店'], ['orders', '订单'], ['launch', '发射'], ['lab', '科研'], ['map', '星图']];
    const navOk = ui.NAV_ITEMS.length === 5 && wantNav.every(([k, l], i) => ui.NAV_ITEMS[i].key === k && ui.NAV_ITEMS[i].label === l);
    const ok = typeof ui.create === 'function' && ui.REFRESH_SEC === 0.16 && navOk && ui.COLORS === theme.COLORS && Object.keys(ui.COLORS).length === 34 && ui.THEME === theme;
    report.uiRuntime = { create: typeof ui.create, refreshSec: ui.REFRESH_SEC, nav: ui.NAV_ITEMS.map((n) => n.key + ':' + n.label), colors: Object.keys(ui.COLORS).length, colorsIdentity: ui.COLORS === theme.COLORS, themeIdentity: ui.THEME === theme };
    mkCheck('ui.runtime', ok, report.uiRuntime);
  }
  // 10 静态 theme 接线
  {
    const st = {
      requireTheme: occ(uiSrc, "require('./ui-theme.js')"), themeFont: occ(uiSrc, 'theme.font'), themeOverlay: occ(uiSrc, 'theme.OVERLAY_COLORS'),
      themeType: rxCount(uiSrc, /theme\.TYPE\./g), motionUse: rxCount(uiSrc, /MOTION\./g), easeUse: rxCount(uiSrc, /EASE\./g)
    };
    const ok = st.requireTheme === 1 && st.themeFont >= 1 && st.themeOverlay >= 1 && st.themeType >= 8 && st.motionUse >= 5 && st.easeUse >= 2;
    report.themeWiring = st;
    mkCheck('ui.static.themeWiring', ok, st);
  }
  // 11 hex / rgba? 归零
  {
    const hex = rxCount(uiSrc, /#[0-9a-fA-F]{3,8}\b/g);
    const rgba = rxCount(uiSrc, /rgba?\s*\(/g);
    const ok = hex === 0 && rgba === 0;
    report.hexZero = { hex, rgba };
    mkCheck('ui.static.hexZero', ok, report.hexZero);
  }
  // 12 动效 / QA / snapshot 钩子
  {
    const hooks = ['pressFx', 'panelFx', 'pulseFx', 'shakeFx', 'qaDraws', 'motionSnapshot', 'drawPressFx', 'overflowCount', 'clipCount', 'motion:', 'qa:', 'theme:'];
    const cnt = {}; for (const k of hooks) cnt[k] = occ(uiSrc, k);
    const extra = {
      notePress: occ(uiSrc, 'notePress('), startPanelFx: occ(uiSrc, 'startPanelFx('), framesPress: occ(uiSrc, 'framesPress'), framesPanel: occ(uiSrc, 'framesPanel'), framesPulse: occ(uiSrc, 'framesPulse'), framesShake: occ(uiSrc, 'framesShake'), framesFocus: occ(uiSrc, 'framesFocus'),
      fxAnim: occ(uiSrc, 'fxAnim'), tryFinally: occ(uiSrc, 'finally { if (pfx) ctx.restore(); }'), colKnob: occ(uiSrc, 'COLORS.knob'), colRed: occ(uiSrc, 'COLORS.red'), colShadow: occ(uiSrc, 'COLORS.shadow;'), colClear: occ(uiSrc, 'COLORS.shadowClear'), colTextShadow: occ(uiSrc, 'COLORS.textShadow'), ovCols: occ(uiSrc, 'theme.OVERLAY_COLORS'), ovGray: occ(uiSrc, 'const OV_GRAY = COLORS.ink3;'), ovInk: occ(uiSrc, 'const OV_INK = COLORS.ink;')
    };
    const ok = hooks.every((k) => cnt[k] >= 1) && extra.notePress >= 2 && extra.startPanelFx >= 2 && extra.framesPress >= 2 && extra.framesPanel >= 2 && extra.framesPulse >= 2 && extra.framesShake >= 2 && extra.framesFocus >= 2 && extra.fxAnim >= 4 && extra.tryFinally === 1 && extra.colKnob >= 1 && extra.colRed >= 1 && extra.ovCols === 1 && extra.ovGray === 1 && extra.ovInk >= 1;
    report.motionHooks = { cnt, extra };
    mkCheck('ui.static.motionHooks', ok, report.motionHooks);
  }
  // 13 无禁用 token
  {
    const scanOne = (s) => ({
      documentDot: rxCount(s, /\bdocument\./g), windowDot: rxCount(s, /\bwindow\./g), localStorage: occ(s, 'localStorage'), innerHTML: occ(s, '.innerHTML'), querySelector: rxCount(s, /querySelector(?:All)?/g), getComputedStyle: occ(s, 'getComputedStyle'),
      newImage: rxCount(s, /new\s+Image\b/g), evalCall: rxCount(s, /\beval\s*\(/g), newFunction: rxCount(s, /new\s+Function\b/g), random: rxCount(s, /Math\.random/g), strTimer: rxCount(s, /\bset(?:Timeout|Interval)\s*\(\s*['"]/g), toFixed: rxCount(s, /\.toFixed\s*\(/g),
      dollarLiteral: rxCount(s, /['"]\$['"]/g), yen: rxCount(s, /[¥￥]/g), wanyiLiteral: rxCount(s, /['"][^'"\n]*[元万亿][^'"\n]*['"]/g), brand: rxCount(s, /idle\s*rocket|launchpad|firebase|cordova|adcolony|applovin|oc-native/ig)
    });
    const bad = { theme: scanOne(themeSrc), ui: scanOne(uiSrc) };
    const ok = Object.values(bad).every((b) => Object.values(b).every((n) => n === 0));
    report.noBanned = bad;
    mkCheck('ui.static.noBanned', ok, bad);
  }
  // 14 D12 预算
  {
    const cur = { theme: bytes(THEME_PATH), ui: bytes(UI_PATH), i18n: bytes(I18N_PATH), venue: bytes(VENUE_PATH), bundle: bytes(BUNDLE_PATH) };
    const base = { theme: 0, ui: 260347, i18n: 45456, venue: 54989, bundle: 376554 };
    const inc = cur.theme + cur.ui - base.ui;
    const ok = cur.theme <= 5200 && cur.ui <= 275500 && cur.ui <= 275667 && cur.i18n === 45456 && cur.venue === 54989 && cur.bundle === 376554 && inc <= 21000;
    report.budgetD12 = { cur, inc, limits: { theme: 5200, ui: 275500, uiHard: 275667, i18n: 45456, venue: 54989, bundle: 376554, increment: 21000 } };
    mkCheck('budget.d12', ok, report.budgetD12);
  }
  // 15 D10 预算兼容（复算 d10-overlay-run L463–473）
  {
    const cur = { overlay: bytes(OVERLAY_PATH), host: bytes(HOST_PATH), ui: bytes(UI_PATH), i18n: bytes(I18N_PATH), venue: bytes(VENUE_PATH), bundle: bytes(BUNDLE_PATH) };
    const base = { overlay: 0, host: 7844, ui: fs.existsSync(P('experiments/m1-orig/ui-layer.d9.bak')) ? bytes(P('experiments/m1-orig/ui-layer.d9.bak')) : 255187, i18n: fs.existsSync(P('experiments/m1-orig/ui-i18n.d9.bak')) ? bytes(P('experiments/m1-orig/ui-i18n.d9.bak')) : 39749, venue: fs.existsSync(P('experiments/m1-orig/venue.d9.bak')) ? bytes(P('experiments/m1-orig/venue.d9.bak')) : 56047, bundle: 375984 };
    if (!base.i18n) base.i18n = 39749;
    const delta = {}; for (const k of Object.keys(cur)) delta[k] = cur[k] - base[k];
    const total = Object.values(delta).reduce((a, b) => a + b, 0);
    const ok = delta.overlay <= 22 * 1024 && delta.ui <= 20 * 1024 && delta.i18n <= 7 * 1024 && delta.venue <= 5 * 1024 && delta.host <= 3 * 1024 && delta.bundle <= 1024 && total <= 60 * 1024 && Object.values(delta).every((v) => v !== 0);
    report.budgetD10Compat = { cur, base, delta, total, limit: 60 * 1024 };
    mkCheck('budget.d10Compat', ok, report.budgetD10Compat);
  }
  // 16 D11 预算兼容（复算 d11-audio-run L484–495）
  {
    const cur = { audio: bytes(AUDIO_PATH), haptics: bytes(HAPTICS_PATH), settings: bytes(SETTINGS_PATH), venue: bytes(VENUE_PATH), ui: bytes(UI_PATH), i18n: bytes(I18N_PATH), bundle: bytes(BUNDLE_PATH), venueHtml: bytes(VHTML_PATH) };
    const base = { audio: 2209, haptics: 0, settings: 0, venue: 58158, ui: 272660, i18n: 44308, bundle: 376516, venueHtml: 20955 };
    const lim = { audio: 13000, haptics: 2400, settings: 3800, venue: 62500, ui: 287800, i18n: 47200, bundle: 376700 };
    const over = Object.keys(lim).filter((k) => cur[k] > lim[k]);
    const delta = {}; let total = 0; for (const k of Object.keys(cur)) { delta[k] = cur[k] - base[k]; total += Math.max(0, delta[k]); }
    const scan = JSON.parse(txt(SCAN_PATH)); const mg = scan.minigame || {}; const ck = scan.checks || [];
    const ok = over.length === 0 && total <= 40000 && scan.pass === true && mg.headroomToTargetBytes >= 90000 && mg.mainBytes <= mg.mainTarget && mg.totalBytes <= mg.totalLimit;
    report.budgetD11Compat = { cur, delta, over, total, scan: { pass: scan.pass, generatedAt: scan.generatedAt, mainBytes: mg.mainBytes, headroomToTargetBytes: mg.headroomToTargetBytes, totalBytes: mg.totalBytes, checks: ck.length } };
    mkCheck('budget.d11Compat', ok, report.budgetD11Compat);
  }
  // 17 scan 状态含新文件与余量
  {
    const scan = JSON.parse(txt(SCAN_PATH)); const mg = scan.minigame || {}; const files = scan.mainFiles || []; const ck = scan.checks || [];
    const curUi = bytes(UI_PATH), curTheme = bytes(THEME_PATH);
    const expMain = 1957783 - 260347 + curUi + curTheme;
    const hasTheme = files.some((f) => f.rel === 'js/stage/ui-theme.js' && f.bytes === curTheme);
    const passCount = ck.filter((c) => c.pass === true || c.ok === true).length;
    const ok = scan.pass === true && passCount === 15 && ck.length === 15 && hasTheme && files.length === 41 && mg.fileCount === 42 &&
      mg.mainBytes === expMain && mg.headroomToTargetBytes >= 118000 && mg.mainBytes <= mg.mainTarget && mg.totalBytes <= mg.totalLimit;
    report.scanState = { pass: scan.pass, passCount, checks: ck.length, hasTheme, mainFiles: files.length, fileCount: mg.fileCount, mainBytes: mg.mainBytes, expMain, headroomToTargetBytes: mg.headroomToTargetBytes, totalBytes: mg.totalBytes, mainTarget: mg.mainTarget, totalLimit: mg.totalLimit };
    mkCheck('scan.state', ok, report.scanState);
  }
  // 18 汇总
  {
    const ok = checks.length === 17 && checks.every((c) => c.ok);
    report.summary = { totalBefore: checks.length, passBefore: checks.filter((c) => c.ok).length, failBefore: checks.filter((c) => !c.ok).map((c) => c.name), ok };
    mkCheck('summary.allPass', ok, report.summary);
  }
  report.pass = checks.length >= 14 && checks.every((c) => c.ok);
  report.summary.total = checks.length; report.summary.pass = checks.filter((c) => c.ok).length; report.summary.fail = checks.filter((c) => !c.ok).map((c) => c.name);
  report.finishedAt = new Date().toISOString();
  fs.writeFileSync(path.join(ART, 'd12-ui-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`\nchecks: ${report.summary.pass}/${report.summary.total} PASS  ` + (report.pass ? 'RESULT: PASS' : 'RESULT: FAIL'));
  process.exit(report.pass ? 0 : 1);
} catch (e) {
  report.error = String(e && e.stack || e).slice(0, 3000); report.pass = false;
  try { fs.writeFileSync(path.join(ART, 'd12-ui-report.json'), JSON.stringify(report, null, 2) + '\n'); } catch (e2) { /* ignore */ }
  console.error('FATAL', report.error); process.exit(1);
}

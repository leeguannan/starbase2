#!/usr/bin/env node
// 静态门禁（M0 建立，M1-2 按用户决策调整包体口径）：
//  1) 包体门禁：主包 ≤ 4MB 硬门禁（平台上限）、总包 ≤ 30MB、分包配置与 game.json 一致性；
//     另设「主包目标 ≤ 2MB」仅预警（WARN，不计入判定），并始终记录余量。
//     （用户 2026-12-25 决定：原版逻辑 bundle 进包后主包约 1.3MB，取消原「主包余量 ≥3MB / 主包 ≤1MB」内部门槛）
//  2) 无 eval 静态扫描：自有代码零 eval/new Function；vendor 的已知出现次数锁定并注明不可达路径；
//  3) DOM 依赖审计：业务代码不得使用 DOM/BOM（仅 platform/env.js 白名单内提供极薄垫片）；
//  4) 金额格式审计：非 money.js 不得出现 '$' 字面量拼接或 ¥/￥（原版逻辑 bundle 例外：沿用原版格式化，见 ORIG_BUNDLE）；
//  5) 原创化审计：包内不得出现原版素材文件（woff2/ogg/m4a/mp3/png/jpg）与原品牌/第三方 SDK 关键字。
// 产出：artifacts/m0/scan-report.json；全部硬门禁通过退出码 0，否则 1。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MINI = path.join(ROOT, 'minigame');
const OUT = path.join(ROOT, 'artifacts', 'm0');
const IRL_PUBLIC = process.env.IRL_PUBLIC ||
  '/Users/gary/Documents/deepseek-harness/default-workspace/irl/main/assets/public';

const MB = 1024 * 1024;
const MAIN_LIMIT = 4 * MB;
const MAIN_TARGET = 2 * MB; // 仅预警，非硬门禁
const TOTAL_LIMIT = 30 * MB;
const ORIG_BUNDLE = 'js/orig/bundle.js'; // 原版逻辑 bundle（scripts/m1/build-orig.mjs 生成）

function walk(dir, base = '') {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    const abs = path.join(dir, name);
    const rel = base ? base + '/' + name : name;
    const st = fs.statSync(abs);
    if (st.isDirectory()) out.push(...walk(abs, rel));
    else out.push({ rel, size: st.size });
  }
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}

function stripComments(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1 ');
}

const checks = [];
function addCheck(name, ok, detail, opts) {
  const item = { name, ok: !!ok, detail };
  if (opts && opts.warnOnly) item.warnOnly = true;
  checks.push(item);
}

const files = walk(MINI);
const subRoots = (() => {
  try {
    const gj = JSON.parse(fs.readFileSync(path.join(MINI, 'game.json'), 'utf8'));
    return (gj.subpackages || gj.subPackages || []).map((s) => ({ name: s.name, root: String(s.root || '').replace(/\/+$/, '') }));
  } catch (e) { return []; }
})();
const isSub = (rel) => subRoots.some((s) => rel === s.root || rel.startsWith(s.root + '/'));

const mainFiles = files.filter((f) => !isSub(f.rel));
const subFiles = files.filter((f) => isSub(f.rel));
const mainBytes = mainFiles.reduce((s, f) => s + f.size, 0);
const totalBytes = files.reduce((s, f) => s + f.size, 0);

// ---------- 1) 包体门禁 ----------
addCheck('pkg.mainLe4MB', mainBytes <= MAIN_LIMIT, { mainBytes, limit: MAIN_LIMIT, headroom: MAIN_LIMIT - mainBytes });
addCheck('pkg.totalLe30MB', totalBytes <= TOTAL_LIMIT, { totalBytes, limit: TOTAL_LIMIT });
addCheck('pkg.mainTargetLe2MB', mainBytes <= MAIN_TARGET,
  { mainBytes, target: MAIN_TARGET, overBy: Math.max(0, mainBytes - MAIN_TARGET), headroomToTarget: MAIN_TARGET - mainBytes },
  { warnOnly: true });

// game.json / project.config.json
let gameJson = null, projJson = null;
try { gameJson = JSON.parse(fs.readFileSync(path.join(MINI, 'game.json'), 'utf8')); } catch (e) { /* ignore */ }
try { projJson = JSON.parse(fs.readFileSync(path.join(MINI, 'project.config.json'), 'utf8')); } catch (e) { /* ignore */ }
addCheck('cfg.gameJson', !!gameJson && Array.isArray(gameJson.subpackages) && gameJson.subpackages.length >= 1, gameJson);
addCheck('cfg.projectConfig', !!projJson && projJson.compileType === 'game' && !!projJson.appid, projJson && { compileType: projJson.compileType, appid: projJson.appid, libVersion: projJson.libVersion || '(devtools default)' });
const subOk = subRoots.length > 0 && subRoots.every((s) => fs.existsSync(path.join(MINI, s.root, 'game.js')));
addCheck('cfg.subpackageEntries', subOk, { subRoots });

// ---------- 2) 无 eval 静态扫描 ----------
const VENDOR_RULES = {
  'libs/pixi.min.js': { newFunction: 5, evalCall: 0, note: 'Pixi 8.22 原版：unsafeEvalSupported 探测（try/catch）+ 粒子/着色器/UBO/Uniform 代码生成器；由 unsafe-eval 补丁 + pixi-perf 在运行路径覆盖' },
  'libs/unsafe-eval.js': { newFunction: 1, evalCall: 0, note: '补丁内 function v 的 new Function 仅属于未安装到 PIXI 的局部类 O；运行路径由 harness 投毒 + 计数器证明不触发' },
  'libs/pixi-perf.js': { newFunction: 0, evalCall: 0, note: '原版粒子无 eval 更新函数（ParticleBuffer 覆写）' },
};
const evalFindings = [];
for (const f of files.filter((x) => /\.js$/.test(x.rel))) {
  const raw = fs.readFileSync(path.join(MINI, f.rel), 'utf8');
  const code = stripComments(raw);
  const newFn = (code.match(/\bnew\s+Function\b/g) || []).length;
  const evalCall = (code.match(/(^|[^.\w$])eval\s*\(/g) || []).length;
  const fnCall = (code.match(/(^|[^.\w$])Function\s*\(/g) || []).length;
  const strTimer = (code.match(/\bset(?:Timeout|Interval)\s*\(\s*["'`]/g) || []).length;
  const rule = VENDOR_RULES[f.rel];
  if (rule) {
    const ok = newFn === rule.newFunction && evalCall === rule.evalCall;
    evalFindings.push({ file: f.rel, vendor: true, newFn, evalCall, fnCall, strTimer, expected: rule, ok });
    addCheck('eval.vendor.' + f.rel, ok, { newFn, evalCall, expected: rule });
  } else {
    const ok = newFn === 0 && evalCall === 0 && fnCall === 0 && strTimer === 0;
    evalFindings.push({ file: f.rel, vendor: false, newFn, evalCall, fnCall, strTimer, ok });
    if (!ok) addCheck('eval.code.' + f.rel, false, { newFn, evalCall, fnCall, strTimer });
  }
}
addCheck('eval.ownCodeClean', evalFindings.filter((x) => !x.vendor).every((x) => x.ok), evalFindings.filter((x) => !x.vendor && !x.ok));

// ---------- 3) DOM 依赖审计 ----------
const DOM_ALLOWLIST = new Set(['js/platform/env.js']); // 仅环境垫片文件允许出现 document/querySelector/innerHTML 等最小桩
const domFindings = [];
for (const f of files.filter((x) => /\.js$/.test(x.rel) && !x.rel.startsWith('libs/') && !isSub(x.rel))) {
  const code = stripComments(fs.readFileSync(path.join(MINI, f.rel), 'utf8'));
  const hits = [];
  if (/\bdocument\s*\./.test(code)) hits.push('document.');
  if (/\blocalStorage\b/.test(code)) hits.push('localStorage');
  if (/\.innerHTML\b/.test(code)) hits.push('innerHTML');
  if (/\bquerySelector(All)?\b/.test(code)) hits.push('querySelector');
  if (/\bgetComputedStyle\b/.test(code)) hits.push('getComputedStyle');
  if (/\bnew\s+Image\b/.test(code)) hits.push('new Image');
  if (/\bwindow\s*\./.test(code)) hits.push('window.');
  if (hits.length) domFindings.push({ file: f.rel, hits, allowed: DOM_ALLOWLIST.has(f.rel) });
}
const domBad = domFindings.filter((d) => !d.allowed);
addCheck('dom.noBusinessDom', domBad.length === 0, domBad);

// ---------- 4) 金额格式审计 ----------
const moneyFindings = [];
for (const f of files.filter((x) => /\.js$/.test(x.rel) && /^(js|subpackages)\//.test(x.rel))) {
  if (f.rel === 'js/core/money.js') continue;
  if (f.rel === ORIG_BUNDLE) {
    // 原版逻辑 bundle 沿用原版金额格式化（lF/MF/pF，即 '$' 前缀 + K/M/B），属「保留原逻辑与数值」的一部分；
    // 新增业务/UI 一律走 js/core/money.js，由下方其余文件的审计约束。
    moneyFindings.push({ file: f.rel, hit: 'exempt: original formatter retained', exempt: true });
    continue;
  }
  const code = stripComments(fs.readFileSync(path.join(MINI, f.rel), 'utf8'));
  if (/['"]\$['"]/.test(code)) moneyFindings.push({ file: f.rel, hit: '$ literal' });
  if (/[¥￥]/.test(code)) moneyFindings.push({ file: f.rel, hit: 'CNY symbol' });
  if (/['"`][^'"`\n]*(?:元|万|亿)[^'"`\n]*['"`]/.test(code)) moneyFindings.push({ file: f.rel, hit: '元/万/亿 in string' });
  if (/\btoFixed\s*\(/.test(code)) moneyFindings.push({ file: f.rel, hit: 'toFixed (review if amount-related)' });
}
addCheck('money.singleFormatter', moneyFindings.filter((x) => !x.exempt && x.hit !== 'toFixed (review if amount-related)').length === 0, moneyFindings);

// ---------- 5) 原创化 / 素材审计 ----------
const BAD_EXT = /\.(woff2?|ttf|otf|ogg|m4a|mp3|wav|png|jpe?g|gif|webp)$/i;
const badAssets = files.filter((f) => BAD_EXT.test(f.rel) && !f.rel.startsWith('libs/'));
const BRAND_RE = /chakra|jetbrains|idle\s*rocket|launchpad|firebase|oc-?native|cordova|launchpad\.save|adcolony|applovin/i;
const brandHits = [];
for (const f of files.filter((x) => /\.(js|json|html|txt)$/.test(x.rel) && !x.rel.startsWith('libs/'))) {
  const code = stripComments(fs.readFileSync(path.join(MINI, f.rel), 'utf8'));
  if (BRAND_RE.test(code)) brandHits.push({ file: f.rel, hit: (code.match(BRAND_RE) || [])[0] });
}
addCheck('ip.noOriginalAssetsInMain', badAssets.length === 0, badAssets);
addCheck('ip.noOriginalBrandStrings', brandHits.length === 0, brandHits);
addCheck('ip.pixiLicensePresent', fs.existsSync(path.join(MINI, 'libs', 'pixi-LICENSE.txt')), { license: 'minigame/libs/pixi-LICENSE.txt' });

// 参考：原版素材目录体积（用于 M1 预算评估）
let irlSummary = null;
if (fs.existsSync(IRL_PUBLIC)) {
  const irlFiles = walk(IRL_PUBLIC);
  const byTop = {};
  for (const f of irlFiles) {
    const top = f.rel.includes('/') ? f.rel.split('/')[0] : '(root)';
    byTop[top] = (byTop[top] || 0) + f.size;
  }
  irlSummary = { totalBytes: irlFiles.reduce((s, f) => s + f.size, 0), byTop };
}

const report = {
  generatedAt: new Date().toISOString(),
  minigame: {
    mainBytes, totalBytes, mainLimit: MAIN_LIMIT, mainTarget: MAIN_TARGET, totalLimit: TOTAL_LIMIT,
    headroomBytes: MAIN_LIMIT - mainBytes, headroomToTargetBytes: MAIN_TARGET - mainBytes, fileCount: files.length
  },
  mainFiles: mainFiles.map((f) => ({ rel: f.rel, bytes: f.size })),
  subFiles: subFiles.map((f) => ({ rel: f.rel, bytes: f.size })),
  evalFindings,
  domFindings,
  moneyFindings,
  badAssets,
  brandHits,
  originalAssets: irlSummary,
  checks,
  pass: checks.every((c) => c.ok || c.warnOnly),
};
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'scan-report.json'), JSON.stringify(report, null, 2) + '\n');

console.log(`main package: ${(mainBytes / 1024).toFixed(1)} KB / 4096 KB  (headroom ${((MAIN_LIMIT - mainBytes) / 1024).toFixed(1)} KB; target ${(MAIN_TARGET / 1024).toFixed(0)} KB)`);
console.log(`total package: ${(totalBytes / 1024).toFixed(1)} KB / 30720 KB`);
if (irlSummary) console.log(`original assets public/: ${(irlSummary.totalBytes / MB).toFixed(2)} MB`);
for (const c of checks) {
  const tag = c.ok ? 'PASS' : (c.warnOnly ? 'WARN' : 'FAIL');
  console.log(`${tag}  ${c.name}${c.ok ? '' : '  ' + JSON.stringify(c.detail).slice(0, 300)}`);
}
console.log(`RESULT: ${report.pass ? 'PASS' : 'FAIL'}`);
process.exit(report.pass ? 0 : 1);

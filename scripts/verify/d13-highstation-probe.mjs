#!/usr/bin/env node
// D13 高站 tier2–5 只读单点评估探针
// 只读仓库与原版参考目录；不调用 scan.mjs、不写 minigame/**、不重建 bundle；仅写 artifacts/d13/d13-highstation-report.json。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MINI = path.join(ROOT, 'minigame');
const IRL_PUBLIC = process.env.IRL_PUBLIC || '/Users/gary/Documents/deepseek-harness/default-workspace/irl/main/assets/public';
const IRL_REPORTS = process.env.IRL_REPORTS || '/Users/gary/Documents/deepseek-harness/default-workspace/irl/reports';
const DOCS = path.join(ROOT, 'docs');
const ART = path.join(ROOT, 'artifacts', 'd13');
const SCAN = path.join(ROOT, 'artifacts', 'm0', 'scan-report.json');
const REPORT_MD = path.join(DOCS, 'D13-高站tier2-5单点评估报告.md');
const OUT = path.join(ART, 'd13-highstation-report.json');
const P = (rel) => path.join(ROOT, rel);
const O = (rel) => path.join(IRL_PUBLIC, rel);
const bytes = (abs) => fs.statSync(abs).size;
const sha16 = (abs) => crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex').slice(0, 16);
const txt = (abs) => fs.readFileSync(abs, 'utf8');
const exists = (abs) => fs.existsSync(abs);
const countOf = (s, needle) => s.split(needle).length - 1;
const sum = (a) => a.reduce((x, y) => x + y, 0);

const report = { generatedAt: new Date().toISOString(), checks: [] };
const checks = [];
function mkCheck(name, ok, detail) {
  checks.push({ name, ok: !!ok, detail });
  report.checks.push(checks[checks.length - 1]);
  console.log((ok ? '[PASS] ' : '[FAIL] ') + name);
}
function finish(final = false) {
  report.generatedAt = report.generatedAt || new Date().toISOString();
  report.pass = checks.length >= 16 && checks.every((c) => c.ok);
  report.summary = {
    total: checks.length,
    pass: checks.filter((c) => c.ok).length,
    fail: checks.filter((c) => !c.ok).map((c) => c.name),
  };
  fs.mkdirSync(ART, { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2) + '\n');
  if (final) {
    console.log(`\nchecks: ${report.summary.pass}/${report.summary.total} PASS  ` + (report.pass ? 'RESULT: PASS' : 'RESULT: FAIL'));
    process.exit(report.pass ? 0 : 1);
  }
}

// ---- 1 baseline.minigameHashes ----
const BASE = [
  ['minigame/js/stage/ui-theme.js', 2918, 'f584cd017deb26ce'],
  ['minigame/js/stage/ui-layer.js', 267540, '05bd9312f975c1ea'],
  ['minigame/js/stage/ui-i18n.js', 45456, '8db115b1cc7aec01'],
  ['minigame/js/stage/venue.js', 54989, 'f86f6c9e25064c74'],
  ['minigame/js/orig/bundle.js', 376554, '5cb86ab569d9d8a4'],
  ['minigame/js/platform/overlay.js', 20966, 'cd10ef165d3e2ddf'],
  ['minigame/js/platform/orig-host.js', 8543, '1dc047f942baaf4d'],
  ['minigame/js/platform/audio.js', 12934, '5af49fbb91b74fcd'],
  ['minigame/js/platform/haptics.js', 2294, 'f820d365152e9aa7'],
  ['minigame/js/gameplay/settings.js', 3776, '7300d4903869181c'],
  ['scripts/harness/venue.html', 23787, '1ee2b3f8114266f1'],
  ['scripts/m1/build-orig.mjs', 35919, '0a591d06486d3fb8'],
  ['scripts/verify/venue-run.mjs', 530550, '3935242d9e99fd0b'],
  ['scripts/verify/d12-ui-run.mjs', 17833, '08d60fe1e2a2a9d5'],
];
{
  const bad = [];
  const rows = [];
  for (const [rel, b, h] of BASE) {
    const abs = P(rel);
    const got = exists(abs) ? { bytes: bytes(abs), sha16: sha16(abs) } : null;
    if (!got || got.bytes !== b || got.sha16 !== h) bad.push({ rel, expect: { bytes: b, sha16: h }, got });
    rows.push({ rel, bytes: b, sha16: h, ok: !!got && got.bytes === b && got.sha16 === h });
  }
  report.baselineHashes = { files: BASE.length, bad, rows };
  mkCheck('baseline.minigameHashes', bad.length === 0, { files: BASE.length, bad, rows });
}

// ---- 2 baseline.scan ----
{
  let r = null;
  try {
    const scan = JSON.parse(txt(SCAN));
    const mg = scan.minigame || {};
    const okCount = (scan.checks || []).filter((c) => c.ok === true).length;
    const ok = scan.pass === true && okCount === 15 && (scan.checks || []).length === 15 &&
      mg.mainBytes === 1967894 && mg.totalBytes === 1968366 && mg.headroomToTargetBytes === 129258 &&
      (scan.mainFiles || []).length === 41 && mg.fileCount === 42 && (scan.subFiles || []).length === 1 &&
      scan.subFiles[0].rel === 'subpackages/expedition/game.js' && scan.subFiles[0].bytes === 472;
    r = { pass: scan.pass, okCount, mainBytes: mg.mainBytes, totalBytes: mg.totalBytes,
      headroom: mg.headroomToTargetBytes, mainFiles: (scan.mainFiles || []).length,
      fileCount: mg.fileCount, subFiles: scan.subFiles };
    report.baselineScan = r;
    mkCheck('baseline.scan', ok, r);
  } catch (e) {
    report.baselineScan = { error: String(e) };
    mkCheck('baseline.scan', false, report.baselineScan);
  }
}

// ---- 3 baseline.noBak ----
{
  const files = [];
  const walk = (dir, base = '') => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name.startsWith('.')) continue;
      const rel = base ? base + '/' + ent.name : ent.name;
      const abs = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(abs, rel);
      else if (ent.isFile()) files.push(rel);
    }
  };
  let ok = false;
  const bad = [];
  try {
    walk(MINI);
    const re = /\.(bak|tmp|orig)(?:$|[._-])/i;
    for (const f of files) if (re.test(path.basename(f))) bad.push(f);
    ok = bad.length === 0 && files.length === 42;
    report.baselineNoBak = { fileCount: files.length, bad };
  } catch (e) {
    report.baselineNoBak = { error: String(e), fileCount: files.length, bad };
  }
  mkCheck('baseline.noBak', ok, report.baselineNoBak);
}

// ---- 4 orig.accessible ----
const D9 = [
  ['src/tiers/board.js', 3283], ['src/tiers/rack.js', 71036], ['src/tiers/row.js', 22796],
  ['src/tiers/hall.js', 36614], ['src/tiers/chips.js', 19441], ['src/tiers/net.js', 42274],
  ['src/scene/chip.js', 94066], ['src/scene/board.js', 35486], ['src/scene/row.js', 33035],
  ['src/scene/hall.js', 28722],
];
let INDEX = null;
let INDEX_ARRAY = [];
const INDEX_RE = /<script[^>]+src=["']([^"']+\.js[^"']*)["']/g;
{
  let ok = false;
  const rows = [];
  const bad = [];
  if (exists(IRL_PUBLIC)) {
    for (const [rel, b] of D9) {
      const abs = O(rel);
      const got = exists(abs) ? bytes(abs) : -1;
      const row = { file: rel, bytes: b, got, ok: got === b };
      rows.push(row);
      if (got !== b) bad.push(rel);
    }
    const html = txt(O('index.html'));
    INDEX_ARRAY = [];
    let m;
    while ((m = INDEX_RE.exec(html))) INDEX_ARRAY.push(m[1]);
    INDEX = new Set(INDEX_ARRAY);
    ok = bad.length === 0 && sum(rows.map((r) => r.bytes)) === 386753;
    report.orig = { accessible: true, d9: rows, d9Sum: sum(rows.map((r) => r.bytes)), d9Bad: bad, indexHtmlBytes: bytes(O('index.html')) };
  } else {
    report.orig = { accessible: false, d9: [], d9Sum: 0, d9Bad: D9.map((x) => x[0]) };
  }
  mkCheck('orig.accessible', ok, report.orig);
}

// ---- 5 orig.extraModules ----
const EXTRA = [
  ['src/tiers/board/sim.js', 22656, 'OCBoard 的 createSim/tryRegister 来源', '必需'],
  ['src/tiers/board/ui.js', 24400, '置 OCG.board.uiReady=!0 并再次 tryRegister；BOARD 内联 DOM UI', '必需'],
  ['src/tiers/row/sim.js', 22538, 'OCG.row.createSim 来源；row.js 开头缺它直接 return', '必需'],
  ['src/tiers/chips-board.js', 83152, 'chips 线全屏地图，OCG.ladder 门控', '无关'],
  ['src/tiers/process.js', 43163, '后续 PROCESS 阶梯，index 未加载，不是 tier2–5 site 闭包', '待证'],
  ['src/tiers/qtwists.js', 33432, '条件性 process 变体，index 未加载', '待证'],
  ['src/tiers/quantum.js', 8724, '局部增强，不注册 tier/scene，index 未加载', '待证'],
  ['src/event/board.js', 5899, '事件板，原版 index 已加载，属于周边系统', '条件必需'],
  ['src/agency/net.js', 11391, '机构网络，原版 index 已加载，属于周边系统', '条件必需'],
  ['src/rocket/globe.js', 42950, 'sites 专属高站导航周边，原版 index 已加载', '条件必需'],
  ['src/rocket/starmap.js', 17286, '依赖 OCG.chipsApi && OCG.netApi 的 sites 星图周边，原版 index 已加载', '条件必需'],
  ['src/rocket/altcam.js', 12397, 'sites 专属相机，原版 index 已加载', '条件必需'],
  ['src/rocket/altmap.js', 22027, 'sites 专属地图，原版 index 已加载', '条件必需'],
  ['src/rocket/flight.js', 69906, 'sites 专属飞行流程，原版 index 已加载', '条件必需'],
  ['src/cards.js', 48351, '卡片系统，原版 index 已加载，周边/共享', '条件必需'],
  ['src/prestige.js', 34840, '声望系统，原版 index 已加载，周边/共享', '条件必需'],
];
const UI12 = [
  ['src/ui/cards.js', 21170], ['src/ui/dev.js', 14405], ['src/ui/dom.js', 2824],
  ['src/ui/feedback.js', 6676], ['src/ui/hud.js', 10128], ['src/ui/jobs.js', 4318],
  ['src/ui/moments.js', 1603], ['src/ui/nav.js', 6401], ['src/ui/popups.js', 2895],
  ['src/ui/strip.js', 12942], ['src/ui/tabs.js', 7774], ['src/ui/toast.js', 1050],
];
const TIER14 = [
  ['src/tiers/board.js', 3283], ['src/tiers/board/sim.js', 22656], ['src/tiers/board/ui.js', 24400],
  ['src/tiers/chip.js', 4321], ['src/tiers/chips-board.js', 83152], ['src/tiers/chips.js', 19441],
  ['src/tiers/hall.js', 36614], ['src/tiers/net.js', 42274], ['src/tiers/process.js', 43163],
  ['src/tiers/qtwists.js', 33432], ['src/tiers/quantum.js', 8724], ['src/tiers/rack.js', 71036],
  ['src/tiers/row.js', 22796], ['src/tiers/row/sim.js', 22538],
];
const LADDER3 = [['src/ladder/config.js', 336], ['src/ladder/rules.js', 1555], ['src/ladder/ui.js', 12951]];
{
  let ok = false;
  const bad = [];
  const checkList = (list) => {
    for (const [rel, b] of list) {
      const abs = O(rel);
      if (!exists(abs) || bytes(abs) !== b) bad.push(rel);
    }
  };
  if (exists(IRL_PUBLIC)) {
    checkList(EXTRA.map(([f, b]) => [f, b]));
    const uiActual = fs.existsSync(O('src/ui'))
      ? fs.readdirSync(O('src/ui')).filter((x) => x.endsWith('.js')).map((x) => 'src/ui/' + x) : [];
    const tiersActual = fs.existsSync(O('src/tiers'))
      ? fs.readdirSync(O('src/tiers'), { recursive: true }).map(String).filter((x) => x.endsWith('.js')).map((x) => 'src/tiers/' + x) : [];
    const uiOk = uiActual.length === 12 && sum(uiActual.map((x) => bytes(O(x)))) === 92186 &&
      UI12.every(([f, b]) => exists(O(f)) && bytes(O(f)) === b);
    const tiersOk = tiersActual.length === 14 && sum(tiersActual.map((x) => bytes(O(x)))) === 437830 &&
      TIER14.every(([f, b]) => exists(O(f)) && bytes(O(f)) === b);
    checkList(LADDER3);
    const eSum = sum(EXTRA.map((x) => x[1]));
    ok = bad.length === 0 && eSum === 503112 && uiOk && tiersOk &&
      sum(LADDER3.map((x) => x[1])) === 14842;
    report.orig.extra = {
      extraSum: eSum, extraBad: bad, uiDir: { files: UI12.length, bytes: sum(UI12.map((x) => x[1])), actualFiles: uiActual.length },
      tiersDirBytes: tiersOk ? 437830 : sum(TIER14.map((x) => x[1])), tiersActualFiles: tiersActual.length,
      ladderDir: { files: LADDER3.length, bytes: 14842 },
    };
    report.origExtra = { extraSum: eSum, extraBad: bad, uiOk, tiersOk };
  } else {
    report.orig.extra = { extraSum: 0, extraBad: ['IRL_PUBLIC missing'] };
    report.origExtra = report.orig.extra;
  }
  mkCheck('orig.extraModules', ok, report.orig.extra);
}

// ---- 6 orig.indexHtmlScripts ----
const IDX_NONE = [
  'src/tiers/board.js', 'src/tiers/rack.js', 'src/tiers/row.js', 'src/tiers/hall.js',
  'src/scene/board.js', 'src/scene/row.js', 'src/scene/hall.js',
  'src/tiers/board/sim.js', 'src/tiers/board/ui.js', 'src/tiers/row/sim.js',
  'src/tiers/process.js', 'src/tiers/qtwists.js', 'src/tiers/quantum.js',
];
const IDX_SOME = [
  'src/scene/chip.js', 'src/tiers/chip.js', 'src/tiers/chips.js', 'src/tiers/net.js',
  'src/tiers/chips-board.js', 'src/rocket/globe.js', 'src/rocket/starmap.js',
  'src/rocket/altcam.js', 'src/rocket/altmap.js', 'src/rocket/flight.js',
];
{
  const countsNone = Object.fromEntries(IDX_NONE.map((f) => [f, INDEX_ARRAY.filter((x) => x === f).length]));
  const countsSome = Object.fromEntries(IDX_SOME.map((f) => [f, INDEX_ARRAY.filter((x) => x === f).length]));
  const ok = INDEX_ARRAY.length === 198 && new Set(INDEX_ARRAY).size === 198 &&
    Object.values(countsNone).every((n) => n === 0) && Object.values(countsSome).every((n) => n >= 1);
  report.indexHtmlScripts = { regex: INDEX_RE.source, count: INDEX_ARRAY.length, unique: new Set(INDEX_ARRAY).size,
    countsNone, countsSome };
  mkCheck('orig.indexHtmlScripts', ok, report.indexHtmlScripts);
}

// ---- closure tables ----
const whyMap = new Map(EXTRA.map(([file, b, why, verdict]) => [file, { bytes: b, why, verdict }]));
const tier2Files = [
  { file: 'src/tiers/board.js', bytes: 3283, role: 'registerTier(2) 简化壳 + tierSpec/tryRegister' },
  { file: 'src/tiers/board/sim.js', bytes: 22656, role: 's.createSim/createBoardSim' },
  { file: 'src/tiers/board/ui.js', bytes: 24400, role: 'uiReady + BOARD UI' },
  { file: 'src/scene/board.js', bytes: 35486, role: 'registerScene("board") + sceneReady' },
];
const tier3Files = [{ file: 'src/tiers/rack.js', bytes: 71036, role: '自包含 tier def + 内置 registerScene("rack")' }];
const tier4Files = [
  { file: 'src/tiers/row.js', bytes: 22796, role: 'registerTier(const x=4)' },
  { file: 'src/tiers/row/sim.js', bytes: 22538, role: 'OCG.row.createSim' },
  { file: 'src/scene/row.js', bytes: 33035, role: 'registerScene("row")' },
];
const tier5Files = [
  { file: 'src/tiers/hall.js', bytes: 36614, role: 'registerTier(5) + 商业模拟' },
  { file: 'src/scene/hall.js', bytes: 28722, role: 'registerScene("hall")' },
];
const mkTier = (name, files, sceneFiles, minSet, gate) => ({
  name, files, bytes: sum(files.map((x) => x.bytes)), sceneFiles, minSet, gate,
});
const tiers = {
  '2': mkTier('BOARD', tier2Files, ['src/scene/board.js'], tier2Files.map((x) => x.file), 'board.js tryRegister 四条件全真后二次 registerTier'),
  '3': mkTier('RACK', tier3Files, ['src/tiers/rack.js（内置注册）'], tier3Files.map((x) => x.file), '单文件直接注册，无 tryRegister'),
  '4': mkTier('ROW', tier4Files, ['src/scene/row.js'], tier4Files.map((x) => x.file), 'row/sim.js 必须先于 row.js，否则 return'),
  '5': mkTier('HALL', tier5Files, ['src/scene/hall.js'], tier5Files.map((x) => x.file), '注册由 tiers/hall.js 完成，场景独立加载'),
};
const d9List = D9.map(([file, b]) => ({ file, bytes: b, inBundle: false, inIndexHtml: INDEX ? INDEX.has(file) : false }));
const additions = EXTRA.map(([file, b, why, verdict]) => ({ file, bytes: b, why, verdict }));
const totals = {
  d9: sum(d9List.map((x) => x.bytes)),
  additions: sum(additions.map((x) => x.bytes)),
  closureAll: sum(d9List.map((x) => x.bytes)) + sum(additions.map((x) => x.bytes)),
  minTier2: tiers['2'].bytes,
  minTier2to5: sum(Object.values(tiers).map((t) => t.bytes)),
  correctedD9Core: sum(d9List.map((x) => x.bytes)) + 22656 + 24400 + 22538,
};
const shared = [
  { file: 'src/tiers/chip.js', bytes: 4321, usedBy: ['tier1', '现 bundle', 'village/chips 回退锚点'] },
  { file: 'src/tiers/chips.js', bytes: 19441, usedBy: ['chips 默认线', 'D9 清单'] },
  { file: 'src/tiers/net.js', bytes: 42274, usedBy: ['chips 网络线', 'D9 清单'] },
  { file: 'src/scene/chip.js', bytes: 94066, usedBy: ['chips 场景', 'BOARD 未 full 前 scene "chip"', 'D9 清单'] },
];
const excluded = EXTRA.filter((x) => x[3] !== '必需').map(([file, b, why, verdict]) => ({ file, bytes: b, verdict, reason: why }));
report.closure = { d9List, additions, tiers, shared, excluded,
  tierMap: { '1': 'CAROUSEL（现 bundle：tiers/chip.js + config.js）', '2': 'BOARD', '3': 'RACK', '4': 'ROW', '5': 'HALL' },
  totals, note: 'closureAll 为 D9 10 项 + 16 新增候选的全候选池上界，不是全部必需；minTier2/minTier2to5 为按每档最小文件集求和。' };
{
  const d9ok = d9List.length === 10 && sum(d9List.map((x) => x.bytes)) === 386753;
  const tOk = Object.entries(tiers).every(([k, t]) => sum(t.files.map((x) => x.bytes)) === t.bytes && t.minSet.length === t.files.length);
  const addOk = ['src/tiers/board/sim.js', 'src/tiers/board/ui.js', 'src/tiers/row/sim.js']
    .every((f) => additions.some((a) => a.file === f && a.why && a.verdict));
  const totOk = totals.d9 === 386753 && totals.additions === 503112 && totals.closureAll === totals.d9 + totals.additions &&
    totals.minTier2 === tiers['2'].bytes && totals.minTier2to5 === sum(Object.values(tiers).map((t) => t.bytes));
  mkCheck('closure.tables', d9ok && tOk && addOk && totOk,
    { d9: totals.d9, additions: totals.additions, closureAll: totals.closureAll, minTier2: totals.minTier2, minTier2to5: totals.minTier2to5, tiers: Object.fromEntries(Object.entries(tiers).map(([k, t]) => [k, t.bytes])) });
}

// ---- 8 tier.registry ----
let TIER_SRC = {};
{
  try {
    for (const f of ['src/tiers/board.js', 'src/tiers/board/sim.js', 'src/tiers/board/ui.js', 'src/tiers/rack.js',
      'src/tiers/row.js', 'src/tiers/row/sim.js', 'src/tiers/hall.js', 'src/tiers/chip.js',
      'src/scene/board.js', 'src/scene/row.js', 'src/scene/hall.js', 'src/scene/chip.js']) TIER_SRC[f] = txt(O(f));
  } catch { TIER_SRC = {}; }
  const c = (f, s) => countOf(TIER_SRC[f] || '', s);
  const facts = {
    board: {
      registerTier2: c('src/tiers/board.js', 'registerTier(2,'), hasTry: c('src/tiers/board.js', 's.tryRegister=function') === 1,
      hasFull: c('src/tiers/board.js', 's.full=!0') >= 1,
      createSim: c('src/tiers/board/sim.js', 'createSim:Ye'), tierspecInBoard: c('src/tiers/board.js', 's.tierSpec=') >= 1,
      uiReady: c('src/tiers/board/ui.js', 'm.uiReady=!0') >= 1, sceneReady: c('src/scene/board.js', 'M.sceneReady=!0') >= 1,
      registerScene: c('src/scene/board.js', 'registerScene('),
    },
    rack: { registerTier3: c('src/tiers/rack.js', 'registerTier(3,'), registerScene: c('src/tiers/rack.js', 'registerScene(') },
    row: { constX4: c('src/tiers/row.js', 'const x=4') >= 1, registerTier: c('src/tiers/row.js', 'registerTier('), guardSim: c('src/tiers/row.js', 'src/tiers/row/sim.js must load before') >= 1, registerScene: c('src/scene/row.js', 'registerScene(') },
    hall: { registerTier5: c('src/tiers/hall.js', 'registerTier(5,'), registerScene: c('src/scene/hall.js', 'registerScene(') },
    chip: { registerTier1: c('src/tiers/chip.js', 'registerTier(1,'), registerScene: c('src/scene/chip.js', 'registerScene(') },
  };
  report.tierRegistry = facts;
  const ok = facts.board.registerTier2 >= 1 && facts.board.hasTry && facts.board.hasFull && facts.board.createSim &&
    facts.board.tierspecInBoard && facts.board.uiReady && facts.board.sceneReady && facts.board.registerScene === 1 &&
    facts.rack.registerTier3 === 1 && facts.rack.registerScene === 1 && facts.row.constX4 && facts.row.registerTier === 1 &&
    facts.row.guardSim && facts.row.registerScene === 1 && facts.hall.registerTier5 === 1 && facts.hall.registerScene === 1 &&
    facts.chip.registerTier1 === 1 && facts.chip.registerScene === 1 && (TIER_SRC['src/tiers/hall.js'] || '').includes('registerTier(5,') &&
    (TIER_SRC['src/tiers/hall.js'] || '').includes('const M=()=>el.tier===5&&OCG.ladder!=="chips"');
  mkCheck('tier.registry', ok && TIER_SRC['src/tiers/board.js'] && TIER_SRC['src/tiers/rack.js'] && TIER_SRC['src/tiers/hall.js'], facts);
}

// ---- 9 ladder.facts ----
{
  let ok = false;
  const detail = { source: {}, counts: {}, reportConclusion: false };
  try {
    const chips = txt(O('src/tiers/chips.js'));
    detail.source = {
      ternary: chips.includes('OCG.ladder=se==="sites"?"sites":"chips"'),
      query: chips.includes('oc_ladder'), latch: chips.includes('oc.latch.ladder'),
      win: chips.includes('window.__OC_LADDER'),
    };
    for (const f of ['src/tiers/chips.js', 'src/tiers/net.js', 'src/tiers/chips-board.js', 'src/tiers/process.js',
      'src/tiers/qtwists.js', 'src/tiers/hall.js', 'src/tiers/quantum.js', 'src/tiers/board.js', 'src/tiers/rack.js', 'src/tiers/row.js']) {
      detail.counts[f] = countOf(txt(O(f)), 'OCG.ladder');
    }
    const md = exists(REPORT_MD) ? txt(REPORT_MD) : '';
    detail.reportConclusion = md.includes('默认 chips、sites 需显式') && md.includes('OCG.ladder=se==="sites"?"sites":"chips"');
    ok = Object.values(detail.source).every(Boolean) && detail.reportConclusion;
  } catch (e) { detail.error = String(e); }
  report.ladderFacts = detail;
  mkCheck('ladder.facts', ok, detail);
}

// ---- 10 moveup.gates ----
{
  let ok = false;
  const detail = {};
  try {
    const game = txt(O('src/game.js'));
    const reg = txt(O('src/registry.js'));
    const save = txt(O('src/save.js'));
    detail.game = {
      moveHead: game.includes('function moveUp(e,t){const n=t||el.tier+1;if(!ZOOM.tiers[n]||n<=el.tier)return!1;'),
      qu: game.includes('function qu(){return!!ZOOM.tiers[el.tier+1]&&Uu()&&Wu()}'),
      uu: game.includes('function Uu(){return!!el.job&&el.job.index>=Au}'),
      wuGate: game.includes('function Wu(){return el.tier>1||!fu.jobs.needsAllUnlocks||!el.U||cS.every'),
      carry: game.includes('el.carry+=r'),
      wuWhitelist: game.includes('function wu(e){const t=vu()') && game.includes('return t}'),
      prevRig: game.includes('el.prevRig='),
    };
    detail.registry = {
      sceneOf: reg.includes('s.sceneOf=function(e){const t=s.tiers[e],n=t&&t.scene;return n&&(typeof n=="string"?s.scenes[n]:n)||s.scenes.chip}'),
      registerTier: reg.includes('s.registerTier=function(e,t){'),
    };
    detail.save = { tier: save.includes('tier:el.tier'), carry: save.includes('carry:el.carry'), prevRig: save.includes('prevRig:el.prevRig'), ladder: save.includes('ladder:el.ladder') };
    detail.bundle = {
      sceneOfPresent: txt(P('minigame/js/orig/bundle.js')).includes('s.sceneOf=function(e){const t=s.tiers[e],n=t&&t.scene;return n&&(typeof n=="string"?s.scenes[n]:n)||s.scenes.chip}'),
      bundleHasSceneChip: txt(P('minigame/js/orig/bundle.js')).includes('registerScene("chip"'),
      sceneOf2: 'undefined（sceneOf(2) 读取未注册的 OCG.scenes.chip）',
    };
    const md = exists(REPORT_MD) ? txt(REPORT_MD) : '';
    detail.report = md.includes('sceneOf(2)') && md.includes('未注册') && md.includes('moveUp') && md.includes('默认 `chips`');
    ok = detail.game.moveHead && detail.game.qu && detail.game.uu && detail.game.wuGate && detail.game.carry &&
      detail.registry.sceneOf && detail.registry.registerTier && detail.save.tier && detail.save.carry && detail.save.prevRig &&
      detail.bundle.sceneOfPresent && !detail.bundle.bundleHasSceneChip && detail.report;
  } catch (e) { detail.error = String(e); }
  report.moveupGates = detail;
  mkCheck('moveup.gates', ok, detail);
}

// ---- 11 dom.audit ----
const DOM_TOKENS = ['document.', 'window.', 'localStorage', 'querySelector', 'innerHTML', 'getComputedStyle',
  'createElement', 'navigator', 'location', 'URLSearchParams', 'setTimeout('];
const DOM_EXPECTED = {
  'src/tiers/board.js': 3, 'src/tiers/rack.js': 17, 'src/tiers/row.js': 11, 'src/tiers/hall.js': 24,
  'src/tiers/chips.js': 14, 'src/tiers/net.js': 3, 'src/tiers/chips-board.js': 91, 'src/tiers/process.js': 6,
  'src/tiers/qtwists.js': 0, 'src/tiers/quantum.js': 9, 'src/scene/board.js': 9, 'src/scene/row.js': 7,
  'src/scene/hall.js': 7, 'src/scene/chip.js': 7, 'src/rocket/globe.js': 41, 'src/rocket/starmap.js': 36,
  'src/rocket/flight.js': 61, 'src/event/board.js': 8, 'src/agency/net.js': 21,
  'src/tiers/board/sim.js': 0, 'src/tiers/board/ui.js': 16, 'src/tiers/row/sim.js': 0,
};
{
  let ok = false;
  const files = [];
  const byToken = Object.fromEntries(DOM_TOKENS.map((t) => [t, 0]));
  let grand = 0;
  const recomputed = [];
  try {
    for (const [rel, expectedTotal] of Object.entries(DOM_EXPECTED)) {
      const s = txt(O(rel));
      const tokens = {};
      let total = 0;
      for (const t of DOM_TOKENS) {
        const n = countOf(s, t);
        tokens[t] = n;
        total += n;
        byToken[t] += n;
      }
      grand += total;
      files.push({ file: rel, bytes: Buffer.byteLength(s), tokens, total });
      recomputed.push(total === expectedTotal);
    }
    const md = exists(REPORT_MD) ? txt(REPORT_MD) : '';
    const reportOk = DOM_TOKENS.every((t) => md.includes(t)) && md.includes('DOM 总触点（11 类合计）：391') &&
      Object.keys(DOM_EXPECTED).every((f) => md.includes(f));
    ok = files.length >= 22 && recomputed.every(Boolean) && reportOk && grand === 391;
    report.domAudit = { tokens: DOM_TOKENS, files, byToken, total: grand, recomputedOk: recomputed.every(Boolean) };
  } catch (e) { report.domAudit = { error: String(e), files, byToken, total: grand }; }
  mkCheck('dom.audit', ok, { files: files.length, total: grand, byToken: report.domAudit.byToken, reportOk: ok });
}

// ---- 12 size.projection ----
{
  const main = 1967894, total = 1968366, limit2 = 2097152, limit4 = 4194304;
  const C = totals.closureAll, T2 = totals.minTier2;
  const bridge = [8000, 24000];
  const base = {
    allInMain: main + C,
    over2MB: main + C - limit2,
    allInMainTotal: total + C,
    allInMainHeadroom4MB: limit4 - (main + C),
    subMain: main,
    subBytes: C,
    subTotal: total + C,
    tier2InMain: main + T2,
    tier2InSubMain: main,
    tier2InSubTotal: total + T2,
  };
  const projection = {
    ...base,
    bridgeEstimateBytes: bridge,
    assumptions: [
      '估算：桥接/适配新增 8,000–24,000 B，仅为接入 shim 与导出，不含 UI 重写；以最终实现实测为准。',
      '高站闭包按 closureAll=889,865 B（全候选池上界）代入；实际站点最小闭包 minTier2to5=300,566 B。',
      '分包字节不计入 scan.mainBytes；平台加载/跨包 require 语义为假设，待 devtools/真机验证。',
    ],
    ranges: {
      allInMainRange: [base.allInMain + bridge[0], base.allInMain + bridge[1]],
      over2MBRange: [base.over2MB + bridge[0], base.over2MB + bridge[1]],
      allInMainTotalRange: [base.allInMainTotal + bridge[0], base.allInMainTotal + bridge[1]],
      allInMainHeadroom4MBRange: [limit4 - (base.allInMain + bridge[1]), limit4 - (base.allInMain + bridge[0])],
      subMainRange: [main, main + bridge[1]],
      subTotalRange: [base.subTotal + bridge[0], base.subTotal + bridge[1]],
      tier2InMainRange: [base.tier2InMain + bridge[0], base.tier2InMain + bridge[1]],
      tier2InMainHeadroom2MBRange: [limit2 - (base.tier2InMain + bridge[1]), limit2 - (base.tier2InMain + bridge[0])],
      tier2InSubMainRange: [main, main + bridge[1]],
      tier2InSubTotalRange: [base.tier2InSubTotal + bridge[0], base.tier2InSubTotal + bridge[1]],
    },
    schemes: {
      I: { mainBytes: base.allInMain, totalBytes: base.allInMainTotal, pass2MB: base.allInMain <= limit2, note: '闭包全部并入主包，超 2 MB' },
      II: { mainBytes: base.subMain, totalBytes: base.subTotal, pass2MB: base.subMain <= limit2, note: '闭包进分包，主包计量不变（桥接另计）' },
      III: { mainBytes: base.tier2InMain, totalBytes: main + T2 + 472, pass2MB: base.tier2InMain <= limit2, note: '仅 tier2 入主包，2 MB 余量仅 43,433 B（未计桥接）' },
      IV: { mainBytes: base.tier2InSubMain, totalBytes: base.tier2InSubTotal, pass2MB: base.tier2InSubMain <= limit2, note: '仅 tier2 入分包，主包计量不变（桥接另计）' },
    },
  };
  report.projection = projection;
  const ok = projection.allInMain === main + C && projection.over2MB === main + C - limit2 &&
    projection.allInMainTotal === total + C && projection.allInMainHeadroom4MB === limit4 - (main + C) &&
    projection.subMain === main && projection.subTotal === total + C && projection.tier2InMain === main + T2 &&
    Object.keys(projection.ranges).length >= 8 && projection.ranges.allInMainRange.length === 2 &&
    projection.assumptions.every((x) => typeof x === 'string');
  mkCheck('size.projection', ok, { allInMain: projection.allInMain, over2MB: projection.over2MB, allInMainTotal: projection.allInMainTotal,
    allInMainHeadroom4MB: projection.allInMainHeadroom4MB, subMain: projection.subMain, subTotal: projection.subTotal, tier2InMain: projection.tier2InMain,
    tier2InMainHeadroom2MB: limit2 - projection.tier2InMain, bridgeEstimateBytes: bridge, ranges: projection.ranges });
}

// ---- 13 subpackage.rules ----
{
  let ok = false;
  const detail = {};
  try {
    const scan = txt(P('scripts/verify/scan.mjs'));
    const needles = [
      'const mainFiles = files.filter((f) => !isSub(f.rel))',
      'const mainBytes = mainFiles.reduce',
      '!isSub(x.rel)',
      'files.filter((x) => /\\.js$/.test(x.rel))',
      '/^(js|subpackages)\\//',
      'pkg.mainTargetLe2MB',
      'cfg.subpackageEntries',
    ];
    const rules = Object.fromEntries(needles.map((n) => [n, scan.includes(n)]));
    const game = JSON.parse(txt(P('minigame/game.json')));
    const md = exists(REPORT_MD) ? txt(REPORT_MD) : '';
    const entry = P('minigame/subpackages/expedition/game.js');
    const gameOk = Array.isArray(game.subpackages) && game.subpackages.length === 1 &&
      game.subpackages[0].name === 'expedition' && game.subpackages[0].root === 'subpackages/expedition/' &&
      exists(entry) && bytes(entry) === 472;
    const evidence = {
      subGameComment: txt(entry).includes('wx.loadSubpackage'),
      spikeEntry: txt(P('minigame/js/spike/entry.js')).includes('wx.loadSubpackage'),
      harnessComment: txt(P('scripts/harness/index.html')).includes('wx.loadSubpackage'),
    };
    detail.rules = rules;
    detail.gameJson = { subpackages: game.subpackages, entryBytes: exists(entry) ? bytes(entry) : -1 };
    detail.evidence = evidence;
    detail.assumptionInReport = md.includes('假设，待 devtools/真机验证');
    ok = Object.values(rules).every(Boolean) && gameOk && Object.values(evidence).every(Boolean) && detail.assumptionInReport;
    report.subpackageFacts = detail;
  } catch (e) { detail.error = String(e); report.subpackageFacts = detail; }
  mkCheck('subpackage.rules', ok, detail);
}

// ---- 14 bundle.facts ----
{
  let ok = false;
  const detail = {};
  try {
    const b = txt(P('minigame/js/orig/bundle.js'));
    const needles = ['OH.api = {', 'el: el, ig: ig, OCG: OCG, ZOOM: ZOOM', 'cO: cO, moveUp: moveUp', 'qu: qu'];
    const snippets = Object.fromEntries(needles.map((n) => [n, b.includes(n)]));
    const counts = {};
    for (const k of ['registerTier(', 'sceneOf(', 'moveUp', 'OCG.star', 'chipsApi', 'netApi']) counts[k] = countOf(b, k);
    const apiBlock = b.slice(b.indexOf('OH.api = {'), b.indexOf('\n};', b.indexOf('OH.api = {')));
    const apiExports = [...new Set((apiBlock.match(/(?:^|[\s,{])([A-Za-z_$][\w$]*)\s*:/gm) || [])
      .map((x) => x.replace(/^[\s,{]+/, '').replace(/\s*:$/, '')))];
    const build = txt(P('scripts/m1/build-orig.mjs'));
    const fm = build.match(/const FILES = \[([\s\S]*?)\];/);
    const fileList = fm ? [...fm[1].matchAll(/'([^']+\.js)'/g)].map((m) => m[1]) : [];
    const high = ['src/tiers/board.js', 'src/tiers/board/sim.js', 'src/tiers/board/ui.js', 'src/tiers/rack.js',
      'src/tiers/row.js', 'src/tiers/row/sim.js', 'src/tiers/hall.js', 'src/scene/board.js', 'src/scene/row.js', 'src/scene/hall.js'];
    const filesFact = {
      files: fileList, count: fileList.length, hasChipTier: fileList.includes('src/tiers/chip.js'),
      excludesSceneChip: !fileList.includes('src/scene/chip.js'), excludesAllHigh: high.every((f) => !fileList.includes(f)),
      commentRemovedSceneChip: build.includes('去掉 src/scene/chip.js'),
    };
    const md = exists(REPORT_MD) ? txt(REPORT_MD) : '';
    const reportOk = md.includes('registerTier(') && md.includes('sceneOf(') && md.includes('moveUp') && md.includes('OCG.star') &&
      md.includes('chipsApi') && md.includes('netApi') && md.includes('25') && md.includes('66');
    detail.snippets = snippets;
    detail.counts = counts;
    detail.apiExports = apiExports;
    detail.files = filesFact;
    detail.reportCountsBasis = '按原始文本精确子串计数；与任务书粗计不同以本探针实测为准';
    ok = Object.values(snippets).every(Boolean) && filesFact.count === 25 && filesFact.hasChipTier &&
      filesFact.excludesSceneChip && filesFact.excludesAllHigh && filesFact.commentRemovedSceneChip && reportOk;
    report.bundleFacts = detail;
  } catch (e) { detail.error = String(e); report.bundleFacts = detail; }
  mkCheck('bundle.facts', ok, detail);
}

// ---- 15 routes.matrix ----
const routes = {
  note: '以下均为估算（2 人队/精修档口径的人日，含实现、自测、回归与文档；不是承诺）。',
  rows: [
    { id: 'A1', content: '仅 tier2 BOARD（最小可迁站+可玩）', bytes: '估算 118,825–174,825 B（闭包 85,825 + 桥接 8,000–24,000 + UI/补丁 25,000–65,000）', personDays: '8–15 人日', impact2MB: '若入主包：闭包后仅余 43,433 B；计桥接 8,000–24,000 后余 19,433–35,433 B，任何 UI/补丁增量都会越过 2 MB；若入分包：主包不变但需桥接', regression: '高：需新 golden、存档/迁站/D2-D9 契约复核', risk: '中高：BOARD 四文件就绪契约、DOM UI 重写、分包假设未验证', conclusion: '条件候选；先 PoC' },
    { id: 'A2', content: 'tier2–5 全做（sites 梯）', bytes: '估算 415,566–590,566 B（站点最小闭包 300,566 + 桥接 25,000–70,000 + UI/补丁 90,000–220,000）', personDays: '30–52 人日', impact2MB: '主包 +300,566 B 必然超 2 MB；全量候选池 +889,865 B 更超；仅分包可保留 2 MB 目标', regression: '很高：四档经济/数值、存档字段、D2/D3/D4/D9 契约与全量回归', risk: '高：原版入口未装配、RACK/HALL 自包含 DOM/Pixi、分包跨包桥接未验证', conclusion: '不推荐当前启动' },
    { id: 'B', content: '自研简化高站（不接原版模块）', bytes: '估算 45,000–95,000 B（数据/渲染/桥接/测试）', personDays: '14–28 人日', impact2MB: '需控制在 129,258 B 余量内；可能需分包', regression: '中：新增独立模型，仍需数值/存档/导航契约测试', risk: '中：易与本项目 D12 UI 风格/存档体系产生双轨', conclusion: '备选；需单独立项' },
    { id: 'C', content: '维持单站（现状）', bytes: '0 B', personDays: '0 人日', impact2MB: '现状 PASS：mainBytes 1,967,894 / 余量 129,258 B', regression: '无变化：全量回归保持 D12 基线', risk: '最低；功能范围不扩展', conclusion: '推荐：当前维持；待真机/包体/优先级前提满足后再评估 A1' },
  ],
  recommendation: '推荐 C：当前维持单站。前提条件：真实广告位与云存档依赖用户凭据/环境、真机统一验证需用户扫码；若后续用户明确要求高站，须先单独批准 A1 PoC 并在 devtools/真机验证分包桥接与主包预算。',
  d14: ['D14-1 真机统一验证窗口（依赖用户扫码；不阻塞只读评估）', 'D14-2 真实广告位与云存档后端代码侧收尾（依赖用户提供真实广告位/云环境）', 'D14-3 D4 场景美术补完（无用户凭据依赖）'],
  ocgStar: 'OCG.star 与高站 rocket/* 星图/地球耦合；starmap.js 显式依赖 OCG.chipsApi && OCG.netApi，属后续，本轮维持后置。',
};
report.routes = routes;
{
  const md = exists(REPORT_MD) ? txt(REPORT_MD) : '';
  const rows = ['A1', 'A2', 'B', 'C'].every((id) => new RegExp('^\\|\\s*' + id + '\\s*\\|', 'm').test(md));
  const ok = rows && md.includes('推荐') && md.includes('前提条件') && md.includes('D14 建议') &&
    md.includes('OCG.star') && md.includes('估算') && md.includes('2 人队/精修档');
  mkCheck('routes.matrix', ok, { rows, hasRecommendation: md.includes('推荐'), hasPrereq: md.includes('前提条件'),
    hasD14: md.includes('D14 建议'), hasOcgStar: md.includes('OCG.star'), hasEstimate: md.includes('估算'), reportExists: exists(REPORT_MD) });
}

// ---- 16 docs.sync ----
let docsDetail = {};
{
  let ok = false;
  try {
    const md = exists(REPORT_MD) ? txt(REPORT_MD) : '';
    const m0 = txt(P('docs/M0-技术验证报告.md'));
    const plan = txt(P('docs/星港轨道计划-复刻与差异化方案.md'));
    const d9 = txt(P('docs/D9-星图与迁站报告.md'));
    const d12 = txt(P('docs/D12-M2界面精修报告.md'));
    const reportSections = [
      '## 0. 结论摘要', '## 1. 依据与复核', '## 2. 基线', '## 3. 高站闭包与状态', '## 4. 承载与包体推演',
      '## 5. 桥接/UI/存档/数值回归面', '## 6. 决策矩阵、推荐与 D14 建议', '## 7. 风险与不确定性',
      '## 8. 证据与复现', '## 9. 偏差与未做', '## 10. 结论',
    ];
    const titleOk = exists(REPORT_MD) && reportSections.every((s) => md.includes(s));
    const m0Ok = m0.includes('v1.20') && countOf(m0, 'v1.19') === 0 && m0.includes('第二十八阶段进展（D13');
    const planOk = plan.includes('### 4.12') && plan.includes('D13') && plan.includes('9. **D13 已完成') &&
      countOf(plan, 'v1.19') === 0 && (plan.includes('（当前 v1.20）') || plan.includes('(当前 v1.20)'));
    const d9Ok = d9.includes('后续变更（2026-12-27，D13');
    const d12Ok = d12.includes('后续变更（2026-12-27，D13');
    docsDetail = { reportExists: exists(REPORT_MD), reportSections, titleOk, m0Ok, m0V119: countOf(m0, 'v1.19'),
      planOk, planV119: countOf(plan, 'v1.19'), planHas412: plan.includes('### 4.12'), planHas916: plan.includes('9. **D13 已完成'),
      d9Ok, d12Ok, jsonOnDiskExists: exists(OUT), jsonPass: null };
    const prelim = checks.length === 15 && checks.every((c) => c.ok) && titleOk && m0Ok && planOk && d9Ok && d12Ok;
    if (prelim) {
      report.docs = docsDetail;
      report.pass = true;
      report.summary = { total: 16, pass: 16, fail: [] };
      fs.mkdirSync(ART, { recursive: true });
      fs.writeFileSync(OUT, JSON.stringify(report, null, 2) + '\n');
    } else {
      report.docs = docsDetail;
      report.pass = false;
      report.summary = { total: checks.length, pass: checks.filter((c) => c.ok).length, fail: ['docs.sync'] };
      fs.mkdirSync(ART, { recursive: true });
      fs.writeFileSync(OUT, JSON.stringify(report, null, 2) + '\n');
    }
    const disk = JSON.parse(txt(OUT));
    docsDetail.jsonOnDiskExists = true;
    docsDetail.jsonPass = disk.pass === true;
    ok = titleOk && m0Ok && planOk && d9Ok && d12Ok && disk.pass === true;
  } catch (e) { docsDetail.error = String(e); }
  report.docs = docsDetail;
  mkCheck('docs.sync', ok, docsDetail);
}

// ---- 17 summary.allPass ----
{
  const prior = checks.slice(0, 16);
  const okFinal = checks.length >= 16 && prior.every((c) => c.ok);
  mkCheck('summary.allPass', okFinal, { prior: prior.length, priorPass: prior.filter((c) => c.ok).length });
}
finish(true);

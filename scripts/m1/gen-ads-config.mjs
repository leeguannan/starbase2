#!/usr/bin/env node
// M1-5：从原版 config/ad-placements.js 生成小游戏包内广告位配置（键名 + perDay + desc），
// 保留原版 45 个激励位 / 26 个 perDay 上限 / 2 个插屏位，不引入任何外部依赖与 DOM。
// 产物：minigame/config/ads-placements.js（CommonJS，供 minigame/js/platform/ads.js 读取）
//
// 用法：node scripts/m1/gen-ads-config.mjs [--pub <public 目录>]
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PUB = path.resolve(process.argv.includes('--pub') ? process.argv[process.argv.indexOf('--pub') + 1]
  : (process.env.IRL_PUB || '/Users/gary/Documents/deepseek-harness/default-workspace/irl/main/assets/public'));
const SRC = path.join(PUB, 'config', 'ad-placements.js');
const OUT = path.join(ROOT, 'minigame', 'config', 'ads-placements.js');

function main() {
  if (!fs.existsSync(SRC)) throw new Error('缺少原版广告配置: ' + SRC);
  const src = fs.readFileSync(SRC, 'utf8');
  const sandbox = { window: { OC: { CONFIG: {} } } };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { timeout: 5000 });
  const ads = sandbox.window.OC.CONFIG.ads;
  if (!ads || !ads.rewarded || !ads.interstitial) throw new Error('原版广告配置结构不符合预期');
  const rewarded = ads.rewarded;
  const interstitial = ads.interstitial;
  const rKeys = Object.keys(rewarded);
  const iKeys = Object.keys(interstitial);
  const perDayCount = rKeys.filter((k) => rewarded[k] && rewarded[k].perDay != null).length;
  if (rKeys.length !== 45) throw new Error('原版激励位数量变化: ' + rKeys.length + '（预期 45）');
  if (perDayCount !== 26) throw new Error('原版 perDay 数量变化: ' + perDayCount + '（预期 26）');
  if (iKeys.length !== 2) throw new Error('原版插屏位数量变化: ' + iKeys.length + '（预期 2）');
  // 品牌/第三方 SDK 关键字清洗（scan.mjs ip.noOriginalBrandStrings）：原版 desc 提到原后端名，
  // 生成包内配置时替换为中性词，语义（广告位用途/上限）不变。
  const BRAND_MAP = [
    [/firebase\/agency-functions/gi, 'cloud-functions'],
    [/idle\s+rocket\s+launchpad/gi, 'the game'],
    [/firebase/gi, 'cloud'],
    [/launchpad/gi, 'starharbor'],
    [/chakra/gi, 'ui'],
    [/jetbrains/gi, 'mono'],
    [/oc-?native/gi, 'host'],
    [/cordova/gi, 'shell'],
    [/adcolony/gi, 'ad-mediator'],
    [/applovin/gi, 'ad-mediator']
  ];
  const sanitize = (s) => {
    let out = String(s == null ? '' : s);
    for (const [re, to] of BRAND_MAP) out = out.replace(re, to);
    return out;
  };
  const clean = (s) => sanitize(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const lines = [];
  for (const k of rKeys) {
    const v = rewarded[k] || {};
    const parts = ['desc: \'' + clean(v.desc) + '\''];
    if (v.perDay != null) parts.push('perDay: ' + (v.perDay | 0));
    lines.push('    ' + k + ': { ' + parts.join(', ') + ' },');
  }
  const iLines = [];
  for (const k of iKeys) {
    const v = interstitial[k] || {};
    iLines.push('    ' + k + ': { desc: \'' + clean(v.desc) + '\' },');
  }
  // 新增玩法自有激励位（本作新增，不在原版配置中）：与上游 45 位同表，沿用同一每日上限/发奖/Mock 通道。
  //   orbit_cal_double - D2 星轨校准：每日首通看激励视频双倍星图点（每日 1 次；方案 §4.2 / §7）
  const EXTRA_REWARDED = [
    { key: 'orbit_cal_double', desc: '星轨校准：每日首通双倍星图点（看激励视频，每日一次）', perDay: 1 }
  ];
  for (const ex of EXTRA_REWARDED) {
    if (Object.prototype.hasOwnProperty.call(rewarded, ex.key)) throw new Error('新增激励位与原版键重名: ' + ex.key);
    lines.push('    ' + ex.key + ': { desc: \'' + clean(ex.desc) + '\', perDay: ' + (ex.perDay | 0) + ' },');
  }
  const totalRewarded = rKeys.length + EXTRA_REWARDED.length;
  const totalPerDay = perDayCount + EXTRA_REWARDED.filter((x) => x.perDay > 0).length;
  const extraKeys = EXTRA_REWARDED.map((x) => "'" + x.key + "'").join(', ');
  const out = [
    "'use strict';",
    '// 由 scripts/m1/gen-ads-config.mjs 从原版 config/ad-placements.js 生成（勿手改）。',
    '// 原版 45 个激励位（26 个带 perDay 每日上限）与 2 个插屏位（active_play / app_open）',
    '// + 本作新增玩法 1 个激励位（orbit_cal_double，perDay 1）：共 ' + totalRewarded + ' 激励位 / ' + totalPerDay + ' perDay；',
    '// M1 仅保留键名 / perDay / desc，发奖与触发点由 M2/M4 按原配置继承；新增位由 D2-A UI 切片接入。',
    'var REWARDED = {',
    ...lines,
    '};',
    'var INTERSTITIAL = {',
    ...iLines,
    '};',
    'module.exports = {',
    '  REWARDED: REWARDED,',
    '  INTERSTITIAL: INTERSTITIAL,',
    '  REWARDED_COUNT: ' + totalRewarded + ',',
    '  PER_DAY_COUNT: ' + totalPerDay + ',',
    '  INTERSTITIAL_COUNT: ' + iKeys.length + ',',
    '  ORIGINAL_REWARDED_COUNT: ' + rKeys.length + ',',
    '  ORIGINAL_PER_DAY_COUNT: ' + perDayCount + ',',
    '  EXTRA_KEYS: [' + extraKeys + ']',
    '};',
    '',
  ].join('\n');
  const BRAND_RE = /chakra|jetbrains|idle\s*rocket|launchpad|firebase|oc-?native|cordova|launchpad\.save|adcolony|applovin/i;
  const brandHit = out.match(BRAND_RE);
  if (brandHit) throw new Error('生成结果仍含品牌禁词: ' + brandHit[0] + '（请扩展 BRAND_MAP）');
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, out);
  console.log('generated: ' + path.relative(ROOT, OUT) + ' (' + Buffer.byteLength(out) + ' B; rewarded=' + totalRewarded + ' [original ' + rKeys.length + ' + extra ' + EXTRA_REWARDED.length + '], perDay=' + totalPerDay + ', interstitial=' + iKeys.length + ')');
}
main();

#!/usr/bin/env node
// 金额格式回归：将 minigame/js/core/money.js 与原版 src/util.js 的 lF / MF / pF 在大量边界值上逐一比对。
// 产出：artifacts/m0/money-test.json
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'artifacts', 'm0');
const IRL_PUBLIC = process.env.IRL_PUBLIC ||
  '/Users/gary/Documents/deepseek-harness/default-workspace/irl/main/assets/public';
const require = createRequire(import.meta.url);
const ours = require(path.join(ROOT, 'minigame', 'js', 'core', 'money.js'));

// 从原版 util.js 抽出 lF/MF/pF（追加导出语句后在独立上下文执行）
const utilSrc = fs.readFileSync(path.join(IRL_PUBLIC, 'src', 'util.js'), 'utf8');
const ctx = { Math: Math, String: String, isFinite: isFinite, Number: Number };
vm.createContext(ctx);
vm.runInContext(utilSrc + '\n;globalThis.__out = { lF: lF, MF: MF, pF: pF, dF: dF };', ctx);
const orig = ctx.__out;

const corpus = [
  0, 0.001, 0.004, 0.005, 0.009, 0.01, 0.1, 0.5, 0.75, 0.999, 1, 1.005, 1.5, 2.345, 9.994, 9.995, 9.999,
  10, 10.5, 12, 99.9, 100, 123.456, 999.4, 999.499, 999.5, 999.9, 1000, 1000.4, 1200, 1234, 9999,
  10000, 12340, 99949, 99950, 999499, 999500, 1000000, 1230000, 1234567, 9995000,
  1e9, 1.234e9, 1.5e9, 999.5e9, 1e12, 1.5e12, 999.5e12, 1e15, 1.23e18,
  -0.75, -12, -1200, -1230000, -1e9,
  NaN, Infinity, -Infinity,
];
const rows = [];
let mismatches = 0;
for (const v of corpus) {
  const expMoney = orig.lF(v);
  const gotMoney = ours.formatMoney(v);
  const expShort = orig.MF(v);
  const gotShort = ours.formatShort(v);
  const expGain = orig.pF(v);
  const gotGain = ours.formatGain(v);
  const ok = expMoney === gotMoney && expShort === gotShort && expGain === gotGain;
  if (!ok) mismatches++;
  rows.push({ v: String(v), lF: expMoney, money: gotMoney, MF: expShort, short: gotShort, pF: expGain, gain: gotGain, ok });
}

// 用户指定的展示样例（硬性要求：$ 前置、K/M/B 大写、无空格）
const spec = { 0.75: '$0.75', 12: '$12', 1200: '$1.20K', 12340: '$12.3K', 1230000: '$1.23M' };
const specRows = Object.keys(spec).map((k) => ({ v: Number(k), expected: spec[k], got: ours.formatMoney(Number(k)), ok: ours.formatMoney(Number(k)) === spec[k] }));
const specOk = specRows.every((r) => r.ok);
const pass = mismatches === 0 && specOk;
const report = {
  generatedAt: new Date().toISOString(),
  total: rows.length,
  mismatches,
  specOk,
  specRows,
  pass,
  rows: rows.filter((r) => !r.ok).slice(0, 40),
  sample: rows.slice(0, 12),
};
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'money-test.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`money format: ${rows.length} values compared, mismatches=${mismatches}, specOk=${specOk}`);
for (const r of rows.filter((x) => !x.ok).slice(0, 10)) console.log('MISMATCH', JSON.stringify(r));
for (const r of specRows) console.log(`${r.ok ? 'PASS' : 'FAIL'}  formatMoney(${r.v}) -> ${r.got} (expected ${r.expected})`);
console.log(`RESULT: ${pass ? 'PASS' : 'FAIL'}`);
process.exit(pass ? 0 : 1);

#!/usr/bin/env node
// 原场景依赖探针（静态）：量化原版 Pixi 场景文件对 DOM/BOM 的依赖，作为 M0「原场景实跑」未完成原因与 M1 解耦清单的证据。
// 产出：artifacts/m0/scene-probe.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'artifacts', 'm0');
const IRL_PUBLIC = process.env.IRL_PUBLIC ||
  '/Users/gary/Documents/deepseek-harness/default-workspace/irl/main/assets/public';

const FILES = [
  'src/scene/core.js', 'src/scene/draw.js', 'src/scene/chip.js', 'src/scene/launch.js',
  'src/scene/agents.js', 'src/scene/frame.js', 'src/scene/fx.js',
  'src/config.js', 'src/registry.js', 'src/util.js', 'src/pixi-perf.js',
];
const TOKENS = [
  'document.', 'window.', 'getComputedStyle', 'localStorage', 'navigator.',
  'ResizeObserver', 'getBoundingClientRect', 'querySelector', 'querySelectorAll',
  'innerHTML', 'createElement', 'createElementNS', 'addEventListener', 'devicePixelRatio',
];

const rows = [];
for (const rel of FILES) {
  const abs = path.join(IRL_PUBLIC, rel);
  if (!fs.existsSync(abs)) { rows.push({ file: rel, missing: true }); continue; }
  const src = fs.readFileSync(abs, 'utf8');
  const counts = {};
  for (const t of TOKENS) {
    let c = 0;
    let i = 0;
    while ((i = src.indexOf(t, i)) >= 0) { c++; i += t.length; }
    if (c > 0) counts[t] = c;
  }
  rows.push({ file: rel, bytes: Buffer.byteLength(src), counts });
}

// index.html 脚本数与各资源目录大小
let scriptCount = 0;
const idx = path.join(IRL_PUBLIC, 'index.html');
if (fs.existsSync(idx)) {
  scriptCount = (fs.readFileSync(idx, 'utf8').match(/<script[^>]*src="/g) || []).length;
}
function dirSize(dir) {
  let total = 0;
  if (!fs.existsSync(dir)) return 0;
  for (const name of fs.readdirSync(dir)) {
    const abs = path.join(dir, name);
    const st = fs.statSync(abs);
    if (st.isDirectory()) total += dirSize(abs); else total += st.size;
  }
  return total;
}
const publicDir = IRL_PUBLIC;
const breakdown = {};
for (const name of fs.readdirSync(publicDir)) {
  const abs = path.join(publicDir, name);
  const st = fs.statSync(abs);
  breakdown[name] = st.isDirectory() ? dirSize(abs) : st.size;
}

const report = {
  generatedAt: new Date().toISOString(),
  irlPublic: IRL_PUBLIC,
  indexScripts: scriptCount,
  publicTotalBytes: Object.values(breakdown).reduce((a, b) => a + b, 0),
  breakdown,
  rows,
  m1DecouplingList: [
    'scene/core.js: getComputedStyle(document.documentElement) 读取 CSS 变量 -> 改为主题常量/theme 对象',
    'scene/core.js: document.getElementById("sim") 的 clientWidth/clientHeight/getBoundingClientRect -> 视口尺寸接口',
    'scene/core.js: ResizeObserver / window resize -> wx.onWindowResize + 视口适配层',
    'scene/core.js: app.init({ resizeTo: DOM 节点 }) -> canvas + 逻辑尺寸/resolution（M0 已验证路径）',
    'scene/core.js: document.createElement("canvas") 生成纹理 -> DOMAdapter.createCanvas（M0 已验证）',
    'scene/launch.js: callouts / hits 覆盖层 DOM（createElement div/button、innerHTML、querySelectorAll(".hit")）-> UI 层锚点与命中区接口',
    'scene/frame.js: createElementNS("svg") 瓶颈引线、localStorage 错误日志、performance.now -> 新 UI 叠加层 / 存储接口 / 时钟',
    'screens/* + src/ui/*: DOM 面板（Qb 引用表）-> Pixi UI 组件重建（路线 B 主体工作）',
  ],
};
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'scene-probe.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`index.html scripts: ${scriptCount}; original public total: ${(report.publicTotalBytes / 1048576).toFixed(2)} MB`);
console.log('breakdown:', Object.fromEntries(Object.entries(breakdown).map(([k, v]) => [k, (v / 1024).toFixed(0) + 'KB'])));
for (const r of rows) console.log(r.file.padEnd(22), r.missing ? 'MISSING' : ((r.bytes / 1024).toFixed(1) + 'KB').padStart(8), JSON.stringify(r.counts || {}));

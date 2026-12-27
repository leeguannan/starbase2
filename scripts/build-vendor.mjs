#!/usr/bin/env node
// 由逆向素材生成 M0 可用的 Pixi 8.22 运行时（CommonJS 包装 / 全局引用改写，不改库逻辑）。
// 源：irl/main/assets/public/{vendor/pixi.min.js, vendor/unsafe-eval.min.js, src/pixi-perf.js}
// 产物：minigame/libs/{pixi.min.js, unsafe-eval.js, pixi-perf.js, pixi-LICENSE.txt, vendor-manifest.json}
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const IRL_PUBLIC = process.env.IRL_PUBLIC ||
  '/Users/gary/Documents/deepseek-harness/default-workspace/irl/main/assets/public';
const OUT_DIR = path.join(ROOT, 'minigame', 'libs');

const SRC = {
  pixi: path.join(IRL_PUBLIC, 'vendor', 'pixi.min.js'),
  unsafeEval: path.join(IRL_PUBLIC, 'vendor', 'unsafe-eval.min.js'),
  pixiPerf: path.join(IRL_PUBLIC, 'src', 'pixi-perf.js'),
};

const PIXI_LICENSE = `The MIT License (MIT)

Copyright (c) 2013-2023 Mathew Groves, Chad Engler

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
`;

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');
const stripSourceMap = (s) => s.replace(/\n?\/\/# sourceMappingURL=\S+\s*$/m, '\n');

function readSource(key) {
  const file = SRC[key];
  if (!fs.existsSync(file)) throw new Error(`missing source for ${key}: ${file}`);
  return fs.readFileSync(file, 'utf8');
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const manifest = { generatedAt: new Date().toISOString(), irlPublic: IRL_PUBLIC, files: {} };

// 1) pixi.min.js：浏览器全局构建（顶层 var PIXI = (...)()），追加 CommonJS 导出即可。
{
  const raw = readSource('pixi');
  const out = stripSourceMap(raw).trimEnd() + '\nmodule.exports = PIXI;\n';
  fs.writeFileSync(path.join(OUT_DIR, 'pixi.min.js'), out);
  manifest.files['pixi.min.js'] = {
    source: SRC.pixi, sourceBytes: Buffer.byteLength(raw), sourceSha256: sha256(raw),
    outBytes: Buffer.byteLength(out), outSha256: sha256(out),
    transform: 'strip sourceMappingURL; append module.exports = PIXI;',
    newFunctionCount: (out.match(/new Function\b/g) || []).length,
  };
}

// 2) unsafe-eval.min.js：以 this.PIXI 读写全局，改为读取 GameGlobal.PIXI 的局部变量 PIXI。
{
  const raw = readSource('unsafeEval');
  const thisPixiCount = (raw.match(/this\.PIXI/g) || []).length;
  if (thisPixiCount !== 3) throw new Error(`unexpected this.PIXI count in unsafe-eval.min.js: ${thisPixiCount}`);
  const rewritten = raw.replace(/this\.PIXI/g, 'PIXI').replace(/\s*\/\/# sourceMappingURL=\S+\s*$/, '\n');
  const out = 'var PIXI = (typeof GameGlobal !== "undefined" ? GameGlobal : globalThis).PIXI;\n' +
    rewritten.trimEnd() + '\nmodule.exports = PIXI;\n';
  fs.writeFileSync(path.join(OUT_DIR, 'unsafe-eval.js'), out);
  manifest.files['unsafe-eval.js'] = {
    source: SRC.unsafeEval, sourceBytes: Buffer.byteLength(raw), sourceSha256: sha256(raw),
    outBytes: Buffer.byteLength(out), outSha256: sha256(out),
    transform: 'prepend var PIXI = GameGlobal.PIXI; replace this.PIXI -> PIXI; append module.exports = PIXI;',
    thisPixiReplaced: thisPixiCount,
    newFunctionCount: (out.match(/new Function\b/g) || []).length,
    note: '补丁内仍保留 1 处 new Function（function v，供未安装的生成器使用，运行路径不可达）；由 harness 的 Function/eval 投毒与计数器证明未被调用',
  };
}

// 3) src/pixi-perf.js：原版粒子无 eval 更新函数（ParticleBuffer 覆写）+ 着色器同步优化。
{
  const raw = readSource('pixiPerf');
  const out = 'var PIXI = (typeof GameGlobal !== "undefined" ? GameGlobal : globalThis).PIXI;\n' +
    stripSourceMap(raw).trimEnd() + '\nmodule.exports = PIXI;\n';
  fs.writeFileSync(path.join(OUT_DIR, 'pixi-perf.js'), out);
  manifest.files['pixi-perf.js'] = {
    source: SRC.pixiPerf, sourceBytes: Buffer.byteLength(raw), sourceSha256: sha256(raw),
    outBytes: Buffer.byteLength(out), outSha256: sha256(out),
    transform: 'prepend var PIXI = GameGlobal.PIXI; strip sourceMappingURL; append module.exports = PIXI;',
    newFunctionCount: (out.match(/new Function\b/g) || []).length,
  };
}

// 4) 许可与清单
fs.writeFileSync(path.join(OUT_DIR, 'pixi-LICENSE.txt'), PIXI_LICENSE);
manifest.license = 'PixiJS v8.22.0 · MIT · https://github.com/pixijs/pixi.js/blob/dev/LICENSE (pixi-LICENSE.txt)';
fs.writeFileSync(path.join(OUT_DIR, 'vendor-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

for (const [name, info] of Object.entries(manifest.files)) {
  console.log(`${name.padEnd(18)} ${String(info.outBytes).padStart(9)} bytes  sha256=${info.outSha256.slice(0, 12)}  newFunction=${info.newFunctionCount}`);
}
console.log('manifest ->', path.join(OUT_DIR, 'vendor-manifest.json'));

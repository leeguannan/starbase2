'use strict';
// 金额/数字格式（全项目唯一实现；规则逐行复刻原 src/util.js 的 lF / MF / pF）。
// 约束：`$` 前置；后缀 ["","K","M","B","T"] 大写；999.5 进位；金额与后缀之间不加空格。
//   - 金额 <10：2 位小数；10–999：取整；
//   - 进入 K/M/B 后：<10 保留 2 位，<100 保留 1 位，>=100 取整；例：$1.20K、$12.3K、$1.23M。
const SUFFIX = ['', 'K', 'M', 'B', 'T'];

// 对应原 fF(t)：超出 T 之后用两位小写字母（与原版一致；正常游戏数值不会到达）。
function suffixAt(index) {
  if (index < SUFFIX.length) return SUFFIX[index];
  const r = index - SUFFIX.length;
  return String.fromCharCode(97 + (Math.floor(r / 26) % 26), 97 + (r % 26));
}

// 对应原 MF(t)：无 $ 的短格式（如 1.20K、12.3K、1.23M）。
function formatShort(value) {
  let t = value;
  if (!isFinite(t)) return t > 0 ? '∞' : '0';
  let r = 0;
  while (t >= 999.5) { t /= 1e3; r++; }
  let e = t < 10 ? t.toFixed(2) : '';
  if (!e || e === '10.00') e = t < 100 ? t.toFixed(1) : '';
  if (!e || e === '100.0') e = t.toFixed(0);
  return e + suffixAt(r);
}

// 对应原 lF(t)：金额格式（$ 前置、负数前置负号）。
function formatMoney(value) {
  let t = isFinite(value) ? value : 0;
  const sign = t < 0 ? '-' : '';
  t = Math.abs(t);
  if (t < 10) return sign + '$' + t.toFixed(2);
  if (t < 1e3) return sign + '$' + Math.floor(t);
  return sign + '$' + formatShort(t);
}

// 对应原 pF(t)：飘字/收益提示格式（<=0 显示 $0.00）。
function formatGain(value) {
  const t = value;
  if (!isFinite(t) || t <= 0) return '$0.00';
  if (t < 1) return '$' + (+t.toPrecision(2));
  if (t < 10) return '$' + t.toFixed(2);
  return formatMoney(t);
}

module.exports = {
  SUFFIX: SUFFIX,
  suffixAt: suffixAt,
  formatShort: formatShort,
  formatMoney: formatMoney,
  formatGain: formatGain,
};

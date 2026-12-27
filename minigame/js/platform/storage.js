'use strict';
// 本地存储封装：wx 同步存储 + 单 key 1MB 保护（平台硬限制）+ 失败静默降级。
// M0 仅做读写探针；M1 接入 450KB 存档包与 vault 多槽备份。

const KEY_LIMIT_BYTES = 1024 * 1024;

function byteLength(str) {
  // 估算 UTF-8 字节数（不依赖 TextEncoder）
  let n = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : 3;
  }
  return n;
}

function createStorage(prefix) {
  // prefix 缺省（undefined/null）用 M0 默认前缀；传 '' 表示不加前缀（原版存档键自带 starharbor.save.* 命名空间）
  const P = (prefix === undefined || prefix === null) ? 'starharbor.m0.' : prefix;
  const stats = { reads: 0, writes: 0, rejects: 0, errors: 0 };
  return {
    stats: stats,
    get: function (key, fallback) {
      try {
        stats.reads++;
        const v = wx.getStorageSync(P + key);
        if (v === '' || v === undefined || v === null) return fallback;
        return v;
      } catch (e) {
        stats.errors++;
        return fallback;
      }
    },
    set: function (key, value) {
      try {
        let size = 0;
        if (typeof value === 'string') size = byteLength(value);
        else if (value !== undefined) size = byteLength(JSON.stringify(value));
        if (size > KEY_LIMIT_BYTES) { stats.rejects++; return false; }
        wx.setStorageSync(P + key, value);
        stats.writes++;
        return true;
      } catch (e) {
        stats.errors++;
        return false;
      }
    },
    remove: function (key) {
      try { wx.removeStorageSync(P + key); } catch (e) { stats.errors++; }
    }
  };
}

module.exports = { createStorage: createStorage, KEY_LIMIT_BYTES: KEY_LIMIT_BYTES };

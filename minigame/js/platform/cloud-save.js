'use strict';
// 云存档平台层（M1-5）：本地优先 + 版本 CAS + SHA-256 校验 + 450,000 字节上限 + 本地最近 3 份备份 + 冲突选择。
//  - 协议沿用原版 services/vaultFirebase + src/cloud.js 的关键字段：
//    schemaVersion=1、uid、revision、saveVersion、minWriterVersion、payloadJson、payloadHash、
//    writerInstallId、resetGeneration、createdAt、platform；上传 = revision + 1 的 CAS 写入；
//  - 本地优先：断网/弱网/坏档（哈希不符、超限、非 JSON、版本不符、非法 head）均静默返回错误，绝不覆盖本地；
//  - 冲突：pull 发现本地未同步修改且云端已变化（或新设备本地有档、本地来自备份槽）时返回 local/remote 摘要，
//    由 resolve('local' | 'cloud') 选择；
//  - 云端适配器：createMockProvider()（内存远端，可注入离线/坏包/CAS 竞争）与 createWxCloudProvider({ call })（微信云开发/云函数预留）；
//  - 本文件为纯 JS（自带 SHA-256 回退实现），不依赖 DOM/crypto/TextEncoder/eval。

const MAX_PAYLOAD_BYTES = 450000;
const WRITE_INTERVAL_MS = 120000;
const COVER_WRITE_INTERVAL_MS = 600000;
const BACKUP_SLOTS = 3;
const SAVE_VERSION = 5;
const SCHEMA_VERSION = 1;
const K_META = 'cloud.meta';
const K_INSTALL = 'cloud.install';
const K_BAK_NEXT = 'cloud.bak.next';
const K_BAK_PREFIX = 'cloud.bak.';

// ---------- 字节 / 规范 JSON / SHA-256 ----------
function utf8Bytes(str) {
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c >= 0xD800 && c <= 0xDBFF && i + 1 < str.length) {
      const c2 = str.charCodeAt(i + 1);
      if (c2 >= 0xDC00 && c2 <= 0xDFFF) {
        c = 0x10000 + ((c - 0xD800) << 10) + (c2 - 0xDC00);
        i++;
      }
    }
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return new Uint8Array(out);
}

function byteLength(str) {
  let n = 0;
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c >= 0xD800 && c <= 0xDBFF && i + 1 < str.length) {
      const c2 = str.charCodeAt(i + 1);
      if (c2 >= 0xDC00 && c2 <= 0xDFFF) { c = 0x10000; i++; }
    }
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c < 0x10000) n += 3;
    else n += 4;
  }
  return n;
}

function canonical(value) {
  if (Array.isArray(value)) {
    const arr = [];
    for (let i = 0; i < value.length; i++) arr.push(canonical(value[i]));
    return arr;
  }
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    const obj = {};
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (value[k] !== undefined) obj[k] = canonical(value[k]);
    }
    return obj;
  }
  return value;
}

const SHA_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
];

function rotr(x, n) {
  return (x >>> n) | (x << (32 - n));
}

function hex8(x) {
  let s = (x >>> 0).toString(16);
  while (s.length < 8) s = '0' + s;
  return s;
}

function sha256(str) {
  const bytes = utf8Bytes(String(str));
  const bitLen = bytes.length * 8;
  const total = (((bytes.length + 9) + 63) >> 6) << 6;
  const buf = new Uint8Array(total);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(total - 8, Math.floor(bitLen / 4294967296));
  view.setUint32(total - 4, bitLen >>> 0);
  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + SHA_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return hex8(h0) + hex8(h1) + hex8(h2) + hex8(h3) + hex8(h4) + hex8(h5) + hex8(h6) + hex8(h7);
}

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

function createMemoryStorage() {
  const map = {};
  return {
    get: function (key, fallback) {
      return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : fallback;
    },
    set: function (key, value) {
      map[key] = value;
      return true;
    },
    remove: function (key) {
      delete map[key];
    }
  };
}

function nowMs(o) {
  return typeof o === 'function' ? o() : Date.now();
}

// ---------- 云端适配器：Mock ----------
function createMockProvider(opts) {
  opts = opts || {};
  const remote = opts.remote || { heads: {}, payloads: {} };
  let offline = false;
  let failNextHead = 0;
  let failNextPut = 0;
  let corruptNext = null; // payload-sha | payload-json | payload-size | head-uid | head-schema | head-hash
  let onPut = null;
  const stats = { getHead: 0, getPayload: 0, put: 0, conflicts: 0 };

  function takeCorrupt(kind) {
    const types = kind === 'head'
      ? ['head-uid', 'head-schema', 'head-hash', 'head-hash-mismatch']
      : ['payload-sha', 'payload-json', 'payload-size'];
    if (corruptNext && types.indexOf(corruptNext) >= 0) {
      const c = corruptNext;
      corruptNext = null;
      return c;
    }
    return null;
  }

  function getHead(req) {
    stats.getHead++;
    if (offline) return Promise.resolve({ ok: false, reason: 'offline' });
    if (failNextHead > 0) {
      failNextHead--;
      return Promise.resolve({ ok: false, reason: 'error' });
    }
    const stored = remote.heads[req.uid];
    let head = stored ? clone(stored) : null;
    const c = takeCorrupt('head');
    if (c === 'head-schema' && head) head.schemaVersion = 2;
    if (c === 'head-uid' && head) head.uid = 'someone-else';
    if (c === 'head-hash' && head) head.payloadHash = 'not-a-sha256';
    if (c === 'head-hash-mismatch' && head) head.payloadHash = '0'.repeat(64);
    return Promise.resolve({ ok: true, head: head });
  }

  function getPayload(req) {
    stats.getPayload++;
    if (offline) return Promise.resolve({ ok: false, reason: 'offline' });
    const stored = remote.payloads[req.uid];
    const head = remote.heads[req.uid];
    if (!stored || !head || head.revision !== req.revision) return Promise.resolve({ ok: false, reason: 'missing' });
    let payloadJson = stored.payloadJson;
    const c = takeCorrupt('payload');
    if (c === 'payload-sha') payloadJson = payloadJson + ' ';
    if (c === 'payload-json') payloadJson = '{"broken":';
    if (c === 'payload-size') {
      let pad = ' ';
      const need = MAX_PAYLOAD_BYTES + 1 - byteLength(payloadJson);
      if (need > 0) {
        const chunk = new Array(1025).join(' ');
        let left = need;
        while (left > 0) {
          const n = Math.min(left, chunk.length);
          pad += chunk.slice(0, n);
          left -= n;
        }
        payloadJson = payloadJson + pad;
      }
    }
    return Promise.resolve({ ok: true, head: clone(head), payloadJson: payloadJson });
  }

  function put(record) {
    stats.put++;
    if (offline) return Promise.resolve({ ok: false, reason: 'offline' });
    if (failNextPut > 0) {
      failNextPut--;
      return Promise.resolve({ ok: false, reason: 'error' });
    }
    if (onPut) {
      try { onPut(record, remote); } catch (e) { /* ignore */ }
    }
    const cur = remote.heads[record.uid] || null;
    if (cur && record.revision !== cur.revision + 1) {
      stats.conflicts++;
      return Promise.resolve({ ok: false, reason: 'conflict', head: clone(cur) });
    }
    if (!cur && record.revision !== 1) {
      stats.conflicts++;
      return Promise.resolve({ ok: false, reason: 'conflict', head: null });
    }
    if (typeof record.payloadJson !== 'string' || byteLength(record.payloadJson) > MAX_PAYLOAD_BYTES) {
      return Promise.resolve({ ok: false, reason: 'invalid' });
    }
    if (sha256(record.payloadJson) !== record.payloadHash) {
      return Promise.resolve({ ok: false, reason: 'invalid' });
    }
    const head = {
      schemaVersion: record.schemaVersion,
      uid: record.uid,
      revision: record.revision,
      saveVersion: record.saveVersion,
      minWriterVersion: record.minWriterVersion,
      payloadHash: record.payloadHash,
      resetGeneration: record.resetGeneration,
      createdAt: record.createdAt,
      platform: record.platform,
      writerInstallId: record.writerInstallId
    };
    remote.heads[record.uid] = head;
    remote.payloads[record.uid] = { payloadJson: record.payloadJson, revision: record.revision };
    return Promise.resolve({ ok: true, head: clone(head) });
  }

  return {
    kind: 'mock',
    configured: true,
    stats: stats,
    getHead: getHead,
    getPayload: getPayload,
    put: put,
    setOffline: function (b) { offline = !!b; return offline; },
    isOffline: function () { return offline; },
    failNext: function (n, kind) {
      if (kind === 'put') failNextPut = Math.max(1, n | 0);
      else failNextHead = Math.max(1, n | 0);
    },
    corruptNext: function (type) { corruptNext = type || null; return corruptNext; },
    clearCorrupt: function () { corruptNext = null; },
    setOnPut: function (fn) { onPut = typeof fn === 'function' ? fn : null; },
    raw: function () { return remote; },
    dump: function () {
      return {
        uids: Object.keys(remote.heads || {}),
        heads: clone(remote.heads || {}),
        payloadRevisions: Object.keys(remote.payloads || {}).reduce(function (acc, k) {
          acc[k] = remote.payloads[k].revision;
          return acc;
        }, {})
      };
    }
  };
}

// ---------- 云端适配器：微信云开发/云函数预留 ----------
// call(op, args) 由宿主注入（如 wx.cloud.callFunction 封装的统一入口）；返回 { ok, head?, payloadJson? }。
function createWxCloudProvider(opts) {
  opts = opts || {};
  const call = typeof opts.call === 'function' ? opts.call : null;
  function invoke(op, args) {
    if (!call) return Promise.resolve({ ok: false, reason: 'unavailable' });
    return Promise.resolve().then(function () { return call(op, args); }).then(function (r) {
      if (!r || typeof r !== 'object') return { ok: false, reason: 'error' };
      return r;
    }, function (err) {
      const code = String((err && (err.code || err.errMsg || err.message)) || '');
      return { ok: false, reason: /offline|network|timeout/i.test(code) ? 'offline' : 'error' };
    });
  }
  return {
    kind: 'wxcloud',
    configured: !!call,
    getHead: function (req) { return invoke('save.getHead', { uid: req.uid }); },
    getPayload: function (req) { return invoke('save.getPayload', { uid: req.uid, revision: req.revision }); },
    put: function (record) { return invoke('save.put', record); }
  };
}

// ---------- 云存档主对象 ----------
function createCloudSave(opts) {
  opts = opts || {};
  const storage = opts.storage || createMemoryStorage();
  const nowFn = typeof opts.now === 'function' ? opts.now : function () { return Date.now(); };
  const provider = opts.provider || createMockProvider();
  const maxBytes = opts.maxBytes > 0 ? opts.maxBytes : MAX_PAYLOAD_BYTES;
  const platform = opts.platform || 'mp-weixin';
  const saveVersion = opts.saveVersion > 0 ? opts.saveVersion : SAVE_VERSION;
  let uid = String(opts.uid || '');
  let installId = String(opts.installId || storage.get(K_INSTALL, '') || '');
  if (!installId) {
    installId = 'dev-' + nowMs(nowFn).toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }
  if (storage.get(K_INSTALL, '') !== installId) storage.set(K_INSTALL, installId);
  let conflict = null;
  let lastError = null;
  const stats = { pulls: 0, uploads: 0, conflicts: 0, errors: 0, backups: 0, adopted: 0 };

  function fail(status, reason, extra) {
    lastError = { status: status, reason: reason || status, at: nowMs(nowFn) };
    stats.errors++;
    return Object.assign({ ok: false, status: status, reason: reason || status, localIntact: true }, extra || {});
  }

  function providerFail(r) {
    const reason = (r && r.reason) || 'error';
    return fail(reason === 'offline' ? 'offline' : 'error', reason);
  }

  function readMetaRaw() {
    const m = storage.get(K_META, null);
    return m && typeof m === 'object' && !Array.isArray(m) ? m : null;
  }

  function currentMeta() {
    const m = readMetaRaw();
    if (!m || m.uid !== uid) return null;
    return m;
  }

  function writeMeta(m) {
    storage.set(K_META, m);
  }

  function markDirty() {
    const m = currentMeta();
    if (m) {
      m.dirty = true;
      writeMeta(m);
    } else if (uid) {
      writeMeta({ uid: uid, revision: 0, hash: '', saveVersion: saveVersion, syncedAt: 0, dirty: true });
    }
  }

  function encodePayload(input) {
    const json = typeof input === 'string' ? input : JSON.stringify(canonical(input));
    const bytes = byteLength(json);
    if (bytes > maxBytes) return { error: 'too_large', bytes: bytes, limit: maxBytes, json: json };
    return { json: json, hash: sha256(json), bytes: bytes };
  }

  function validateHead(head) {
    if (!head || typeof head !== 'object') return 'head';
    if (head.schemaVersion !== SCHEMA_VERSION) return 'schema';
    if (head.uid !== uid) return 'uid';
    if (!Number.isInteger(head.revision) || head.revision < 1) return 'revision';
    if (!Number.isInteger(head.saveVersion) || head.saveVersion < 1) return 'saveVersion';
    if (!Number.isInteger(head.minWriterVersion) || head.minWriterVersion < 1 || head.minWriterVersion > head.saveVersion) return 'minWriterVersion';
    if (typeof head.payloadHash !== 'string' || !/^[0-9a-f]{64}$/.test(head.payloadHash)) return 'payloadHash';
    if (!Number.isInteger(head.resetGeneration) || head.resetGeneration < 0) return 'resetGeneration';
    return null;
  }

  function sumHead(head) {
    return {
      revision: head.revision,
      hash: head.payloadHash,
      saveVersion: head.saveVersion,
      resetGeneration: head.resetGeneration,
      createdAt: head.createdAt || 0,
      writerInstallId: head.writerInstallId || '',
      platform: head.platform || ''
    };
  }

  // ---------- 本地备份环（最近 3 份） ----------
  function pushBackup(json, info) {
    if (typeof json !== 'string' || !json.length) return null;
    info = info || {};
    let next = storage.get(K_BAK_NEXT, 0);
    if (!Number.isInteger(next) || next < 0) next = 0;
    const slot = next % BACKUP_SLOTS;
    const entry = {
      at: nowMs(nowFn),
      hash: info.hash || sha256(json),
      revision: info.revision || 0,
      bytes: byteLength(json),
      reason: info.reason || 'local',
      json: json
    };
    const ok = storage.set(K_BAK_PREFIX + slot, entry);
    if (!ok) return null;
    storage.set(K_BAK_NEXT, next + 1);
    stats.backups++;
    return { slot: slot, at: entry.at, hash: entry.hash, revision: entry.revision, bytes: entry.bytes, reason: entry.reason };
  }

  function listBackups() {
    const out = [];
    for (let i = 0; i < BACKUP_SLOTS; i++) {
      const e = storage.get(K_BAK_PREFIX + i, null);
      if (!e || typeof e !== 'object' || typeof e.json !== 'string') continue;
      out.push({ slot: i, at: e.at || 0, hash: e.hash || '', revision: e.revision || 0, bytes: e.bytes || 0, reason: e.reason || '' });
    }
    out.sort(function (a, b) { return b.at - a.at || b.slot - a.slot; });
    return out;
  }

  function restoreBackup(slot) {
    const e = storage.get(K_BAK_PREFIX + slot, null);
    if (!e || typeof e !== 'object' || typeof e.json !== 'string') return { ok: false, status: 'not_found', reason: 'not_found' };
    return {
      ok: true, status: 'restored', slot: slot, json: e.json,
      info: { at: e.at || 0, hash: e.hash || '', revision: e.revision || 0, bytes: e.bytes || 0, reason: e.reason || '' }
    };
  }

  function makeConflict(head, remoteJson, localJson, localHash, localSummary) {
    const remoteBytes = byteLength(remoteJson);
    conflict = {
      head: clone(head),
      remoteJson: remoteJson,
      localJson: localJson,
      localHash: localHash,
      local: localSummary,
      remote: { revision: head.revision, hash: head.payloadHash, bytes: remoteBytes, saveVersion: head.saveVersion }
    };
    return conflict;
  }

  function conflictResult() {
    const c = conflict;
    return {
      ok: true,
      status: 'conflict',
      head: clone(c.head),
      local: clone(c.local),
      remote: clone(c.remote),
      summary: { local: clone(c.local), remote: clone(c.remote) }
    };
  }

  // ---------- 拉取 ----------
  function pull(localJson, o) {
    o = o || {};
    const localSource = o.localSource || 'primary';
    if (!uid) return Promise.resolve(fail('no_uid', 'no_uid'));
    stats.pulls++;
    return Promise.resolve().then(function () {
      return provider.getHead({ uid: uid });
    }).then(function (r) {
      if (!r || r.ok !== true) return providerFail(r);
      const head = r.head || null;
      const hasLocal = typeof localJson === 'string' && localJson.length > 0;
      const localEnc = hasLocal ? encodePayload(localJson) : null;
      if (localEnc && localEnc.error) {
        return fail('too_large', 'too_large', { bytes: localEnc.bytes, limit: maxBytes });
      }
      const local = localEnc ? { hash: localEnc.hash, bytes: localEnc.bytes } : null;
      if (!head) {
        conflict = null;
        return { ok: true, status: 'cloud_empty', head: null, local: local };
      }
      const bad = validateHead(head);
      if (bad) return fail('invalid-head', bad, { head: clone(head) });
      if (localEnc && localEnc.hash === head.payloadHash) {
        writeMeta({ uid: uid, revision: head.revision, hash: head.payloadHash, saveVersion: head.saveVersion, syncedAt: nowMs(nowFn), dirty: false });
        conflict = null;
        return { ok: true, status: 'in_sync', head: clone(head), local: local };
      }
      return Promise.resolve().then(function () {
        return provider.getPayload({ uid: uid, revision: head.revision });
      }).then(function (pr) {
        if (!pr || pr.ok !== true) return providerFail(pr);
        const payloadJson = pr.payloadJson;
        if (typeof payloadJson !== 'string' || !payloadJson.length) return fail('invalid-payload', 'missing', { head: clone(head) });
        const pbytes = byteLength(payloadJson);
        if (pbytes > maxBytes) return fail('invalid-payload', 'size', { head: clone(head), bytes: pbytes });
        if (sha256(payloadJson) !== head.payloadHash) return fail('invalid-payload', 'hash', { head: clone(head) });
        let parsed;
        try {
          parsed = JSON.parse(payloadJson);
        } catch (e) {
          return fail('invalid-payload', 'json', { head: clone(head) });
        }
        if (parsed && typeof parsed === 'object' && typeof parsed.sv === 'number' && parsed.sv !== head.saveVersion) {
          return fail('invalid-payload', 'version', { head: clone(head) });
        }
        const remoteSummary = { revision: head.revision, hash: head.payloadHash, bytes: pbytes, saveVersion: head.saveVersion };
        if (!localEnc) {
          conflict = null;
          return { ok: true, status: 'remote_adopt', head: clone(head), remote: remoteSummary, remoteJson: payloadJson };
        }
        const meta = currentMeta();
        if (localSource === 'backup' || !meta) {
          makeConflict(head, payloadJson, localEnc.json, localEnc.hash, local);
          stats.conflicts++;
          return conflictResult();
        }
        const localDirty = meta.hash !== localEnc.hash;
        const remoteChanged = head.revision !== meta.revision || head.payloadHash !== meta.hash;
        if (!localDirty) {
          if (head.revision > meta.revision) {
            return { ok: true, status: 'remote_newer', head: clone(head), remote: remoteSummary, remoteJson: payloadJson, local: local };
          }
          if (!remoteChanged) return { ok: true, status: 'in_sync', head: clone(head), local: local };
        }
        if (localDirty && !remoteChanged) {
          return { ok: true, status: 'local_ahead', head: clone(head), local: local, remote: remoteSummary };
        }
        makeConflict(head, payloadJson, localEnc.json, localEnc.hash, local);
        stats.conflicts++;
        return conflictResult();
      });
    }).then(null, function (err) {
      return fail('error', (err && err.code) || 'exception');
    });
  }

  // ---------- 上传（revision + 1 的 CAS 写入） ----------
  function putPayload(localJson, ackConflict) {
    if (!uid) return Promise.resolve(fail('no_uid', 'no_uid'));
    const enc = encodePayload(localJson);
    if (enc.error) {
      return Promise.resolve(fail('too_large', 'too_large', { bytes: enc.bytes, limit: maxBytes }));
    }
    return Promise.resolve().then(function () {
      return provider.getHead({ uid: uid });
    }).then(function (r) {
      if (!r || r.ok !== true) {
        markDirty();
        return providerFail(r);
      }
      const head = r.head || null;
      if (head) {
        const bad = validateHead(head);
        if (bad) return fail('invalid-head', bad, { head: clone(head) });
        if (head.payloadHash === enc.hash) {
          writeMeta({ uid: uid, revision: head.revision, hash: enc.hash, saveVersion: head.saveVersion, syncedAt: nowMs(nowFn), dirty: false });
          conflict = null;
          return { ok: true, status: 'in_sync', head: clone(head), local: { hash: enc.hash, bytes: enc.bytes } };
        }
        const meta0 = currentMeta();
        const baseRevision = meta0 ? meta0.revision : 0;
        if (!ackConflict && head.revision > baseRevision) {
          stats.conflicts++;
          return {
            ok: false, status: 'conflict', reason: 'revision_conflict', localIntact: true,
            head: clone(head), local: { hash: enc.hash, bytes: enc.bytes },
            remote: { revision: head.revision, hash: head.payloadHash }
          };
        }
      }
      const newRevision = (head ? head.revision : 0) + 1;
      const record = {
        schemaVersion: SCHEMA_VERSION,
        uid: uid,
        revision: newRevision,
        saveVersion: saveVersion,
        minWriterVersion: Math.max(1, Math.min(saveVersion, SAVE_VERSION)),
        payloadJson: enc.json,
        payloadHash: enc.hash,
        writerInstallId: installId,
        resetGeneration: head && Number.isInteger(head.resetGeneration) ? head.resetGeneration : 0,
        createdAt: nowMs(nowFn),
        platform: platform
      };
      return Promise.resolve().then(function () {
        return provider.put(record);
      }).then(function (pr) {
        if (pr && pr.ok === true) {
          const h = pr.head || {
            schemaVersion: record.schemaVersion, uid: record.uid, revision: record.revision, saveVersion: record.saveVersion,
            minWriterVersion: record.minWriterVersion, payloadHash: record.payloadHash, resetGeneration: record.resetGeneration,
            createdAt: record.createdAt, platform: record.platform, writerInstallId: record.writerInstallId
          };
          writeMeta({ uid: uid, revision: h.revision, hash: enc.hash, saveVersion: record.saveVersion, syncedAt: nowMs(nowFn), dirty: false });
          const backup = pushBackup(enc.json, { hash: enc.hash, revision: h.revision, reason: 'upload' });
          stats.uploads++;
          lastError = null;
          return { ok: true, status: 'uploaded', revision: h.revision, hash: enc.hash, bytes: enc.bytes, head: clone(h), backup: backup };
        }
        const reason = (pr && pr.reason) || 'error';
        if (reason === 'conflict') {
          stats.conflicts++;
          return {
            ok: false, status: 'conflict', reason: 'revision_conflict', localIntact: true,
            head: pr.head ? clone(pr.head) : null, local: { hash: enc.hash, bytes: enc.bytes },
            remote: pr.head ? { revision: pr.head.revision, hash: pr.head.payloadHash } : null
          };
        }
        if (reason === 'invalid') return fail('rejected', 'invalid');
        markDirty();
        return providerFail(pr);
      });
    }).then(null, function (err) {
      markDirty();
      return fail('error', (err && err.code) || 'exception');
    });
  }

  function upload(localJson) {
    return putPayload(localJson, false);
  }

  // ---------- 冲突解决 ----------
  function resolve(choice, localJson) {
    if (!conflict) return Promise.resolve({ ok: false, status: 'no_conflict', reason: 'no_conflict' });
    const c = conflict;
    if (choice === 'cloud') {
      pushBackup(c.localJson, { hash: c.localHash, revision: c.head.revision, reason: 'pre_cloud' });
      writeMeta({ uid: uid, revision: c.head.revision, hash: c.head.payloadHash, saveVersion: c.head.saveVersion, syncedAt: nowMs(nowFn), dirty: false });
      conflict = null;
      stats.adopted++;
      return Promise.resolve({ ok: true, status: 'resolved_cloud', json: c.remoteJson, head: clone(c.head) });
    }
    if (choice === 'local') {
      const useJson = typeof localJson === 'string' && localJson.length ? localJson : c.localJson;
      return putPayload(useJson, true).then(function (r) {
        if (r && r.ok) conflict = null;
        return r;
      });
    }
    return Promise.resolve({ ok: false, status: 'bad_choice', reason: 'bad_choice' });
  }

  function acceptRemote(json, head) {
    if (!head || typeof head !== 'object') return Promise.resolve({ ok: false, status: 'no_head', reason: 'no_head' });
    const bad = validateHead(head);
    if (bad) return Promise.resolve(fail('invalid-head', bad));
    const enc = encodePayload(json);
    if (enc.error) return Promise.resolve(fail('too_large', 'too_large', { bytes: enc.bytes, limit: maxBytes }));
    if (enc.hash !== head.payloadHash) return Promise.resolve(fail('invalid-payload', 'hash'));
    writeMeta({ uid: uid, revision: head.revision, hash: head.payloadHash, saveVersion: head.saveVersion, syncedAt: nowMs(nowFn), dirty: false });
    conflict = null;
    stats.adopted++;
    return Promise.resolve({ ok: true, status: 'adopted', json: enc.json, head: clone(head) });
  }

  function setUid(nextUid) {
    const next = String(nextUid || '');
    if (next === uid) return state();
    uid = next;
    const m = readMetaRaw();
    if (m && m.uid !== uid) storage.remove(K_META);
    conflict = null;
    lastError = null;
    return state();
  }

  function state() {
    const m = currentMeta();
    return {
      mode: provider.kind || 'mock',
      configured: provider.configured !== false,
      uid: uid,
      installId: installId,
      revision: m ? m.revision : 0,
      hash: m ? m.hash : '',
      syncedAt: m ? m.syncedAt : 0,
      dirty: !!(m && m.dirty),
      conflict: !!conflict,
      backups: listBackups().length,
      lastError: lastError ? clone(lastError) : null,
      maxBytes: maxBytes,
      stats: clone(stats)
    };
  }

  return {
    pull: pull,
    upload: upload,
    flush: upload,
    resolve: resolve,
    acceptRemote: acceptRemote,
    backupLocal: function (json, info) { return pushBackup(json, info); },
    listBackups: listBackups,
    restoreBackup: restoreBackup,
    encode: encodePayload,
    setUid: setUid,
    state: state,
    sha256: sha256,
    byteLength: byteLength,
    canonical: canonical,
    provider: provider
  };
}

module.exports = {
  createCloudSave: createCloudSave,
  createMockProvider: createMockProvider,
  createWxCloudProvider: createWxCloudProvider,
  sha256: sha256,
  byteLength: byteLength,
  canonical: canonical,
  MAX_PAYLOAD_BYTES: MAX_PAYLOAD_BYTES,
  SAVE_VERSION: SAVE_VERSION,
  SCHEMA_VERSION: SCHEMA_VERSION,
  WRITE_INTERVAL_MS: WRITE_INTERVAL_MS,
  COVER_WRITE_INTERVAL_MS: COVER_WRITE_INTERVAL_MS,
  BACKUP_SLOTS: BACKUP_SLOTS
};

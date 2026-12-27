'use strict';
// 启动路由（M1-2）：
//  - 默认进入原版 venue 主场景（js/stage/venue.js + js/orig/bundle.js）；
//  - M0 回归 harness（scripts/harness/index.html）会注入 GameGlobal.__SPIKE_HOOK__，仍进入 M0 合成验证 spike；
//  - 可用启动参数 stage=spike|venue 覆盖（微信开发者工具：编译模式 -> 启动参数）。

const env = require('./platform/env.js');

function pickStage(G) {
  let query = null;
  try {
    if (typeof wx !== 'undefined' && typeof wx.getLaunchOptionsSync === 'function') {
      const opts = wx.getLaunchOptionsSync();
      query = opts && opts.query;
    }
  } catch (e) { query = null; }
  const want = query && (query.stage || query.mode);
  if (want === 'spike') return 'spike';
  if (want === 'venue' || want === 'orig') return 'venue';
  if (typeof G.__SPIKE_HOOK__ === 'function') return 'spike';
  return 'venue';
}

const G = env.globalObject();
const stage = pickStage(G);
if (stage === 'spike') require('./spike/entry.js').start();
else require('./stage/venue.js').start();

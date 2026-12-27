'use strict';
// M0 分包示例入口：由 wx.loadSubpackage({ name: 'expedition' }) 下载并自动执行。
// 仅用于验证分包配置、加载回调、主包/分包体积门禁；真实玩法分包在 M1+ 迁移。
(function () {
  var G = typeof GameGlobal !== 'undefined' ? GameGlobal : globalThis;
  G.__spikeSub = {
    name: 'expedition',
    title: '远征集结',
    level: 3,
    items: ['星图残片', '补给舱'],
    loadedAt: Date.now()
  };
})();

'use strict';
// 统一触摸输入：wx.onTouchStart/Move/End/Cancel -> {id, x, y}（逻辑像素，已与小游戏视口一致）。
// 不接入 Pixi EventSystem（其依赖 DOM 事件），命中测试由 UI/场景层自行完成。

function createInput() {
  const handlers = { down: [], move: [], up: [], cancel: [] };
  const counts = { down: 0, move: 0, up: 0, cancel: 0 };
  let lastEventAt = 0;

  function emit(type, e) {
    const list = (e && e.changedTouches) || [];
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      counts[type]++;
      lastEventAt = Date.now();
      const ev = {
        id: t.identifier != null ? t.identifier : i,
        x: t.clientX,
        y: t.clientY,
        time: Date.now()
      };
      const fns = handlers[type];
      for (let j = 0; j < fns.length; j++) {
        try { fns[j](ev); } catch (err) { console.error('[input] handler error', err); }
      }
    }
  }

  wx.onTouchStart(function (e) { emit('down', e); });
  wx.onTouchMove(function (e) { emit('move', e); });
  wx.onTouchEnd(function (e) { emit('up', e); });
  wx.onTouchCancel(function (e) { emit('cancel', e); });

  return {
    on: function (type, fn) {
      if (handlers[type]) handlers[type].push(fn);
    },
    counts: counts,
    total: function () { return counts.down + counts.move + counts.up + counts.cancel; },
    lastEventAt: function () { return lastEventAt; }
  };
}

module.exports = { createInput: createInput };

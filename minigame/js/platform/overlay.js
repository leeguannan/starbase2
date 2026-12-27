'use strict';
// D10 场景覆盖层宿主：虚拟节点树 + HTML-lite 解析 + 变换换算 + 飘字生命周期 + 命中分发。
// 纯逻辑，无 DOM/BOM 依赖；bundle 顶层通过 OH.overlay / OH.el / OH.qsa / OH.ovHtml / OH.ovHit 使用。

var MAX_VFL = 8;
var DUR_VFL = 1500;
var DUR_VSHOW = 2400;
var DUR_DEF = 1350;
var ZERO_RECT = { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };

function pxOf(v) {
  var n = parseFloat(v);
  return isFinite(n) ? n : 0;
}
function num(v, d) {
  var n = parseFloat(v);
  return isFinite(n) ? n : d;
}
function round2(v) {
  return Math.round(v * 100) / 100;
}

function makeStyle() {
  var s = {};
  s.setProperty = function (k, v) { s[k] = v == null ? '' : String(v); };
  s.getPropertyValue = function (k) { var v = s[k]; return v == null ? '' : String(v); };
  s.removeProperty = function (k) { var v = s[k]; if (v == null) return ''; delete s[k]; return String(v); };
  return s;
}
function camel(k) {
  if (k.indexOf('--') === 0) return k;
  return k.replace(/-([a-z])/g, function (m, c) { return c.toUpperCase(); });
}
function applyStyleString(st, str) {
  var parts = String(str || '').split(';');
  for (var i = 0; i < parts.length; i++) {
    var p = parts[i];
    var c = p.indexOf(':');
    if (c < 0) continue;
    var k = p.slice(0, c).trim();
    var v = p.slice(c + 1).trim();
    if (!k) continue;
    if (k.indexOf('--') === 0) st.setProperty(k, v);
    else st[camel(k)] = v;
  }
}

function makeTextNode(t) {
  var n = {
    nodeType: 3,
    tagName: '#TEXT',
    parentNode: null,
    children: [],
    dataset: {},
    style: makeStyle(),
    ariaLabel: null,
    _text: String(t == null ? '' : t),
    classList: {
      add: function () {}, remove: function () {}, toggle: function () { return false; }, contains: function () { return false; }
    },
    appendChild: function (c) { return c; },
    remove: function () { detach(n); },
    getBoundingClientRect: function () { return ZERO_RECT; },
    setAttribute: function () {}, getAttribute: function () { return null; },
    addEventListener: function () {}, removeEventListener: function () {}
  };
  Object.defineProperty(n, 'textContent', {
    get: function () { return n._text; },
    set: function (v) { n._text = v == null ? '' : String(v); }
  });
  Object.defineProperty(n, 'isConnected', {
    get: function () { var p = n.parentNode; while (p) { if (p._root) return true; p = p.parentNode; } return false; }
  });
  Object.defineProperty(n, 'offsetWidth', { get: function () { return 0; } });
  return n;
}

function detach(n) {
  var p = n && n.parentNode;
  if (!p || !p.children) return;
  var ix = p.children.indexOf(n);
  if (ix >= 0) p.children.splice(ix, 1);
  n.parentNode = null;
}

function VNode(tag, root) {
  var self = this;
  this.tagName = String(tag || 'div').toUpperCase();
  this.nodeType = 1;
  this._cls = [];
  this._text = '';
  this.children = [];
  this.parentNode = null;
  this.dataset = {};
  this.style = makeStyle();
  this._attrs = null;
  this._ev = null;
  this._root = !!root;
  this._fxl = false;
  this._owner = null;
  this._born = 0;
  this.ariaLabel = null;
  this.hidden = false;
  this.type = '';
  this.id = '';
  this.classList = {
    add: function () {
      for (var i = 0; i < arguments.length; i++) {
        var names = String(arguments[i] == null ? '' : arguments[i]).split(/\s+/);
        for (var j = 0; j < names.length; j++) if (names[j] && self._cls.indexOf(names[j]) < 0) self._cls.push(names[j]);
      }
    },
    remove: function () {
      for (var i = 0; i < arguments.length; i++) {
        var names = String(arguments[i] == null ? '' : arguments[i]).split(/\s+/);
        for (var j = 0; j < names.length; j++) {
          var ix = self._cls.indexOf(names[j]);
          if (ix >= 0) self._cls.splice(ix, 1);
        }
      }
    },
    toggle: function (name, force) {
      var has = self._cls.indexOf(name) >= 0;
      var on = force === undefined ? !has : !!force;
      if (on && !has) self._cls.push(name);
      if (!on && has) self._cls.splice(self._cls.indexOf(name), 1);
      return on;
    },
    contains: function (name) { return self._cls.indexOf(name) >= 0; },
    item: function (i) { return self._cls[i] == null ? null : self._cls[i]; }
  };
}

Object.defineProperty(VNode.prototype, 'className', {
  get: function () { return this._cls.join(' '); },
  set: function (v) {
    var names = String(v == null ? '' : v).trim().split(/\s+/);
    this._cls = [];
    for (var i = 0; i < names.length; i++) if (names[i]) this._cls.push(names[i]);
  }
});
Object.defineProperty(VNode.prototype, 'textContent', {
  get: function () {
    if (this.children.length) {
      var s = '';
      for (var i = 0; i < this.children.length; i++) s += this.children[i].textContent || '';
      return s;
    }
    return this._text;
  },
  set: function (v) {
    for (var i = 0; i < this.children.length; i++) { var c = this.children[i]; if (c && c.nodeType === 1) c.parentNode = null; }
    this.children.length = 0;
    this._text = v == null ? '' : String(v);
  }
});
Object.defineProperty(VNode.prototype, 'innerText', {
  get: function () { return this.textContent; },
  set: function (v) { this.textContent = v; }
});
Object.defineProperty(VNode.prototype, 'lastChild', {
  get: function () { return this.children.length ? this.children[this.children.length - 1] : { textContent: this._text || '' }; }
});
Object.defineProperty(VNode.prototype, 'firstChild', {
  get: function () { return this.children.length ? this.children[0] : null; }
});
Object.defineProperty(VNode.prototype, 'isConnected', {
  get: function () { var p = this; while (p) { if (p._root) return true; p = p.parentNode; } return false; }
});
Object.defineProperty(VNode.prototype, 'offsetWidth', { get: function () { return 0; } });
Object.defineProperty(VNode.prototype, 'offsetHeight', { get: function () { return 0; } });
Object.defineProperty(VNode.prototype, 'clientWidth', { get: function () { return 0; } });
Object.defineProperty(VNode.prototype, 'clientHeight', { get: function () { return 0; } });

VNode.prototype.appendChild = function (c) {
  if (!c) return c;
  if (c.parentNode) detach(c);
  if (this._fxl && this._owner) return this._owner._admit(c);
  c.parentNode = this;
  this.children.push(c);
  return c;
};
VNode.prototype.append = function () {
  for (var i = 0; i < arguments.length; i++) if (arguments[i]) this.appendChild(arguments[i]);
};
VNode.prototype.prepend = function (c) {
  if (!c) return;
  if (c.parentNode) detach(c);
  c.parentNode = this;
  this.children.unshift(c);
};
VNode.prototype.removeChild = function (c) {
  var ix = this.children.indexOf(c);
  if (ix >= 0) { this.children.splice(ix, 1); c.parentNode = null; }
  return c;
};
VNode.prototype.remove = function () { detach(this); };
VNode.prototype.contains = function (c) {
  var p = c && c.parentNode;
  while (p) { if (p === this) return true; p = p.parentNode; }
  return false;
};
VNode.prototype.setAttribute = function (k, v) {
  v = v == null ? '' : String(v);
  if (k === 'class') this.className = v;
  else if (k === 'style') applyStyleString(this.style, v);
  else if (k === 'aria-label') this.ariaLabel = v;
  else if (k.indexOf('data-') === 0) this.dataset[camel(k.slice(5))] = v;
  else { if (!this._attrs) this._attrs = {}; this._attrs[k] = v; }
};
VNode.prototype.getAttribute = function (k) {
  if (k === 'class') return this._cls.length ? this.className : null;
  if (k === 'style') return this.style.cssText || null;
  if (k === 'aria-label') return this.ariaLabel != null ? this.ariaLabel : (this._attrs && this._attrs[k] != null ? this._attrs[k] : null);
  if (k.indexOf('data-') === 0) { var d = this.dataset[camel(k.slice(5))]; return d == null ? null : String(d); }
  return this._attrs && this._attrs[k] != null ? this._attrs[k] : null;
};
VNode.prototype.removeAttribute = function (k) {
  if (k === 'class') this._cls = [];
  else if (k.indexOf('data-') === 0) delete this.dataset[camel(k.slice(5))];
  else if (this._attrs) delete this._attrs[k];
};
VNode.prototype.getBoundingClientRect = function () { return ZERO_RECT; };
VNode.prototype.addEventListener = function (type, fn) {
  if (!fn) return;
  if (!this._ev) this._ev = {};
  if (!this._ev[type]) this._ev[type] = [];
  this._ev[type].push(fn);
};
VNode.prototype.removeEventListener = function (type, fn) {
  var a = this._ev && this._ev[type];
  if (!a) return;
  var ix = a.indexOf(fn);
  if (ix >= 0) a.splice(ix, 1);
};
VNode.prototype.dispatchEvent = function (ev) {
  var type = ev && ev.type;
  var a = this._ev && this._ev[type];
  if (!a) return true;
  for (var i = 0; i < a.length; i++) {
    try { a[i].call(this, ev || { type: type, target: this }); } catch (e) { if (typeof console !== 'undefined') console.error(e); }
  }
  return true;
};
VNode.prototype.focus = function () {};
VNode.prototype.blur = function () {};

// HTML-lite：<br>、<span class data-v style>（可嵌套）、纯文本。返回新建的文本/元素节点数。
function parseHTML(owner, root, src) {
  root.textContent = '';
  var s = src == null ? '' : String(src);
  var stack = [root];
  var buf = '';
  var count = 0;
  function attach(parent, child) {
    child.parentNode = parent;
    parent.children.push(child);
    count++;
    return child;
  }
  function flush() {
    if (buf && !/^\s*$/.test(buf)) attach(stack[stack.length - 1], makeTextNode(buf));
    buf = '';
  }
  var i = 0, n = s.length;
  while (i < n) {
    var ch = s.charAt(i);
    if (ch === '<') {
      var gt = s.indexOf('>', i);
      if (gt < 0) { buf += s.slice(i); break; }
      var tag = s.slice(i + 1, gt).trim();
      flush();
      if (/^br\s*\/?$/i.test(tag)) {
        var br = new VNode('br');
        attach(stack[stack.length - 1], br);
      } else if (/^\/\s*span\s*$/i.test(tag)) {
        if (stack.length > 1) stack.pop();
      } else if (/^span(\s|\/|$)/i.test(tag)) {
        var el = new VNode('span');
        var re = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g, m;
        while ((m = re.exec(tag))) {
          var k = m[1];
          var v = m[2] != null ? m[2] : (m[3] != null ? m[3] : m[4]);
          if (k.toLowerCase() === 'span') continue;
          el.setAttribute(k, v == null ? '' : v);
        }
        attach(stack[stack.length - 1], el);
        if (!/\/\s*$/.test(tag)) stack.push(el);
      }
      i = gt + 1;
    } else {
      buf += ch;
      i++;
    }
  }
  flush();
  return count;
}

// 仅识别本宿主生成的 CSS 子集：.tier1 等 custom property 规则 / .co .dlt 样式；不参与布局。
function createOverlay(opts) {
  opts = opts || {};
  var nowFn = typeof opts.now === 'function' ? opts.now : function () { return Date.now(); };
  var vpOy = opts.viewportOy;
  var callouts = new VNode('div', true);
  var fxl = new VNode('div', true);
  fxl._fxl = true;
  var roots = { callouts: callouts, fxl: fxl };
  var st = { vflDropped: 0, floatsTotal: 0, htmls: 0, hits: 0 };

  function oyBase() {
    if (typeof vpOy === 'function') { var v = +vpOy(); return isFinite(v) ? v : 0; }
    var n = +vpOy;
    return isFinite(n) ? n : 0;
  }
  function durOf(c) {
    if (c.classList.contains('vshow')) return DUR_VSHOW;
    if (c.classList.contains('vfl') || c.classList.contains('vmiss')) return DUR_VFL;
    return DUR_DEF;
  }
  function kindOf(c) {
    if (c.classList.contains('vshow')) return 'vshow';
    if (c.classList.contains('vmiss')) return 'vmiss';
    if (c.classList.contains('vfl')) return 'vfl';
    return 'dflt';
  }
  function prune() {
    var ch = fxl.children;
    var t = nowFn();
    for (var i = ch.length - 1; i >= 0; i--) {
      var c = ch[i];
      var age = t - (c._born || 0);
      if (age >= durOf(c)) { ch.splice(i, 1); c.parentNode = null; }
    }
  }
  function floats() {
    prune();
    var ch = fxl.children, out = [], t = nowFn();
    for (var i = 0; i < ch.length; i++) {
      var c = ch[i];
      out.push({
        node: c, kind: kindOf(c), cls: c.className, text: c.textContent, raw: c.textContent,
        x: pxOf(c.style.left), y: pxOf(c.style.top),
        ageMs: Math.max(0, t - (c._born || 0)), durMs: durOf(c)
      });
    }
    return out;
  }
  var host = {
    roots: roots,
    el: function (tag) { return new VNode(tag || 'div'); },
    style: callouts.style,
    _admit: function (c) {
      prune();
      if (c.classList && c.classList.contains('dlt') && !c.classList.contains('vshow')) {
        var live = 0, ch = fxl.children;
        for (var i = 0; i < ch.length; i++) if (ch[i].classList.contains('dlt') && !ch[i].classList.contains('vshow')) live++;
        if (live >= MAX_VFL) {
          st.vflDropped++;
          c._rejected = true;
          c.parentNode = null;
          return c;
        }
      }
      c.parentNode = fxl;
      c._born = nowFn();
      fxl.children.push(c);
      st.floatsTotal++;
      return c;
    },
    html: function (node, src) {
      st.htmls++;
      parseHTML(host, node, src);
      return node;
    },
    qsa: function (sel) {
      var parts = String(sel == null ? '' : sel).split(',');
      var out = [];
      var all = [];
      (function walk(p) {
        var ch = p.children;
        for (var i = 0; i < ch.length; i++) {
          var c = ch[i];
          if (c.nodeType === 1) { all.push(c); walk(c); }
        }
      })(callouts);
      (function walk(p) {
        var ch = p.children;
        for (var i = 0; i < ch.length; i++) {
          var c = ch[i];
          if (c.nodeType === 1) { all.push(c); walk(c); }
        }
      })(fxl);
      for (var q = 0; q < parts.length; q++) {
        var part = parts[q].trim();
        if (!part) continue;
        var cls = [], attr = null;
        var re = /\.([\w-]+)|\[([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g, m;
        while ((m = re.exec(part))) {
          if (m[1]) cls.push(m[1]);
          else attr = [m[2], m[3] != null ? m[3] : (m[4] != null ? m[4] : m[5])];
        }
        for (var i = 0; i < all.length; i++) {
          var n = all[i], ok = true;
          for (var j = 0; j < cls.length; j++) if (!n.classList.contains(cls[j])) { ok = false; break; }
          if (ok && attr) {
            var val = null;
            if (attr[0].indexOf('data-') === 0) { val = n.dataset[camel(attr[0].slice(5))]; if (val == null) val = null; }
            else val = n.getAttribute(attr[0]);
            if (val == null) ok = false;
            else if (attr[1] != null && String(val) !== attr[1]) ok = false;
          }
          if (ok && out.indexOf(n) < 0) out.push(n);
        }
      }
      return out;
    },
    ts: function () {
      var raw = parseFloat(callouts.style.getPropertyValue('--ts'));
      if (!isFinite(raw) || raw <= 0) return 1;
      if (raw < 1) return 1;
      if (raw > 1.3) return 1.3;
      return raw;
    },
    _tsRaw: function () {
      var raw = parseFloat(callouts.style.getPropertyValue('--ts'));
      return isFinite(raw) && raw > 0 ? raw : 1;
    },
    transform: function () {
      var s = callouts.style.transform || '';
      var tr = [], sc = [], m;
      var rtr = /translate\(\s*(-?[0-9.]+(?:e[-+]?\d+)?)px\s*,\s*(-?[0-9.]+(?:e[-+]?\d+)?)px\s*\)/gi;
      while ((m = rtr.exec(s))) tr.push([+m[1], +m[2]]);
      var rsc = /scale\(\s*(-?[0-9.]+(?:e[-+]?\d+)?)\s*\)/gi;
      while ((m = rsc.exec(s))) sc.push(+m[1]);
      if (!tr.length || !sc.length) return { k: 1, ox: 0, oy: 0, sx: 0, sy: 0, z: 1, px: 0, py: 0 };
      var T = {
        ox: tr[0][0], oy: tr[0][1], k: sc[0],
        sx: tr[1] ? tr[1][0] : 0, sy: tr[1] ? tr[1][1] : 0, z: sc[1] != null ? sc[1] : 1,
        // 第三段 translate 携带的是 -px/-py，还原为正向枢轴
        px: tr[2] ? -tr[2][0] : 0, py: tr[2] ? -tr[2][1] : 0
      };
      if (!isFinite(T.k) || !isFinite(T.ox) || !isFinite(T.oy) || !isFinite(T.sx) || !isFinite(T.sy) || !isFinite(T.z) || !isFinite(T.px) || !isFinite(T.py) || !(T.k > 0) || !(T.z !== 0)) {
        return { k: 1, ox: 0, oy: 0, sx: 0, sy: 0, z: 1, px: 0, py: 0 };
      }
      return T;
    },
    toWindow: function (wx, wy) {
      var T = host.transform();
      var oy0 = oyBase();
      return {
        x: T.ox + T.k * (T.sx + T.z * (wx - T.px)),
        y: oy0 + T.oy + T.k * (T.sy + T.z * (wy - T.py))
      };
    },
    toWorld: function (winX, winY) {
      var T = host.transform();
      if (!(T.k > 0) || !(T.z !== 0)) return { x: 0, y: 0 };
      var oy0 = oyBase();
      return {
        x: T.px + (((winX - T.ox) / T.k) - T.sx) / T.z,
        y: T.py + ((((winY - oy0 - T.oy) / T.k) - T.sy) / T.z)
      };
    },
    floats: floats,
    hitNodes: function () {
      var ch = callouts.children, out = [];
      for (var i = 0; i < ch.length; i++) if (ch[i].classList && ch[i].classList.contains('hit')) out.push(ch[i]);
      return out;
    },
    hitAt: function (winX, winY) {
      var T = host.transform();
      if (!(T.k > 0)) return null;
      var ch = callouts.children;
      for (var i = ch.length - 1; i >= 0; i--) {
        var n = ch[i];
        if (!n.classList || !n.classList.contains('hit') || n.classList.contains('hide')) continue;
        var l = pxOf(n.style.left), t = pxOf(n.style.top), w = pxOf(n.style.width), h = pxOf(n.style.height);
        if (!(w > 0) || !(h > 0)) continue;
        var a = host.toWindow(l, t), b = host.toWindow(l + w, t + h);
        if (winX >= a.x && winX <= b.x && winY >= a.y && winY <= b.y) return n;
      }
      return null;
    },
    dispatchHit: function (node) {
      if (!node || !node._ev || !node._ev.click) return null;
      var fns = node._ev.click, r = null;
      st.hits++;
      for (var i = 0; i < fns.length; i++) {
        try {
          var v = fns[i].call(node, { type: 'click', target: node, preventDefault: function () {}, stopPropagation: function () {} });
          if (v !== undefined) r = v;
        } catch (e) { if (typeof console !== 'undefined') console.error(e); }
      }
      return r;
    },
    signature: function () {
      prune();
      var T = host._tsRaw();
      var s = 'T' + T + ';' + (callouts.style.transform || '') + ';';
      var ch = callouts.children;
      for (var i = 0; i < ch.length; i++) {
        var n = ch[i];
        s += n.className + '|' + (n.style.left || '') + '|' + (n.style.top || '') + '|' + (n.style.opacity || '') + '|' + (n.style.display || '') + '|' + (n.style.color || '') + '|' + n.textContent + ';';
      }
      var fl = floats();
      s += 'f' + fl.length;
      for (i = 0; i < fl.length; i++) s += '|' + fl[i].kind + ':' + fl[i].text + ':' + Math.floor(fl[i].ageMs / 33);
      return s;
    },
    snapshot: function () {
      prune();
      var ch = callouts.children, co = 0, texts = [];
      for (var i = 0; i < ch.length; i++) {
        var n = ch[i];
        if (!n.classList || !n.classList.contains('co')) continue;
        co++;
        collectText(n, texts);
      }
      var hitN = host.hitNodes(), hitList = [];
      for (i = 0; i < hitN.length; i++) {
        var hn = hitN[i];
        var l = pxOf(hn.style.left), t = pxOf(hn.style.top), w = pxOf(hn.style.width), h = pxOf(hn.style.height);
        var a = host.toWindow(l, t), b = host.toWindow(l + w, t + h);
        var fn = hn._ev && hn._ev.click && hn._ev.click[0];
        hitList.push({
          key: fn && fn._k != null ? fn._k : null,
          unit: fn && fn._u != null && isFinite(+fn._u) ? +fn._u : null,
          label: hn.getAttribute('aria-label') || '',
          x: round2(a.x), y: round2(a.y), w: round2(b.x - a.x), h: round2(b.y - a.y)
        });
      }
      var fl = floats(), floatList = [];
      for (i = 0; i < fl.length; i++) {
        texts.push(fl[i].text);
        floatList.push({ kind: fl[i].kind, text: fl[i].text, ageMs: Math.round(fl[i].ageMs), durMs: fl[i].durMs, x: fl[i].x, y: fl[i].y });
      }
      var T = host.transform(), tsV = host.ts();
      return {
        enabled: true, callouts: co, hits: hitN.length, slots: host.qsa('[data-v]').length,
        floats: fl.length, floatsTotal: st.floatsTotal, vflDropped: st.vflDropped,
        texts: texts, raw: texts.slice(), ts: tsV,
        transform: { k: T.k, ox: T.ox, oy: T.oy, z: T.z, sx: T.sx, sy: T.sy, px: T.px, py: T.py },
        leadEl: false, hitList: hitList, floatList: floatList,
        width: pxOf(callouts.style.width), height: pxOf(callouts.style.height),
        htmls: st.htmls, hitOps: st.hits
      };
    }
  };
  callouts._owner = host;
  fxl._owner = host;
  return host;
}

function collectText(n, out) {
  if (!n) return;
  if (n.nodeType === 3) {
    var t = String(n.textContent || '').trim();
    if (t) out.push(t);
    return;
  }
  var ch = n.children;
  if (ch && ch.length) {
    for (var i = 0; i < ch.length; i++) collectText(ch[i], out);
    return;
  }
  var s = String(n.textContent || '').trim();
  if (s) out.push(s);
}

module.exports = { createOverlay: createOverlay, VNode: VNode, MAX_VFL: MAX_VFL };

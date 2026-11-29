/*!
 * PatternLab 核心算法 —— Overlapping Wave Function Collapse（重叠波函数坍缩）
 *
 * 纯算法、零依赖、无 DOM。既可在浏览器 <script> 引入（挂到 window.PatternLab），
 * 也可在 Node 中 require 使用（供测试）。
 *
 * 特性：
 *  - 从任意小图样例中提取 N×N 局部模式，学习「什么和什么能相邻」
 *  - 逐格坍缩 + 支持计数约束传播（Gumin 式），可单步观察「结晶」过程
 *  - 矛盾时换路径重试（RNG 流继续推进），屡败则整体重启，全部确定性可复现
 *  - 支持把某些格子「锁定」为指定符号，实现局部重绘
 *
 * 性能注记：
 *  - 传播采用支持计数而非「可能集并集」：移除一个模式的成本是 O(兼容度)，
 *    与模式总数 P 无关，这使 N=5（P 可达数千）也能秒级生成。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PatternLab = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------------- 随机数（可复现） ---------------- */

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ---------------- 模式变换（旋转 / 镜像） ---------------- */

  // 顺时针旋转 90°
  function rotate(pat, n) {
    var out = new Array(n * n);
    for (var y = 0; y < n; y++)
      for (var x = 0; x < n; x++)
        out[x * n + (n - 1 - y)] = pat[y * n + x];
    return out;
  }
  // 水平镜像
  function reflect(pat, n) {
    var out = new Array(n * n);
    for (var y = 0; y < n; y++)
      for (var x = 0; x < n; x++)
        out[y * n + x] = pat[y * n + (n - 1 - x)];
    return out;
  }
  // symmetry=true 时给出全部 8 个对称变体
  function transforms(pat, n, symmetry) {
    var res = [pat];
    if (!symmetry) return res;
    var r = pat, i;
    for (i = 0; i < 3; i++) { r = rotate(r, n); res.push(r); }
    var m = reflect(pat, n); res.push(m);
    r = m;
    for (i = 0; i < 3; i++) { r = rotate(r, n); res.push(r); }
    return res;
  }

  function popcount32(x) {
    x = (x & 0x55555555) + ((x >>> 1) & 0x55555555);
    x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
    x = (x & 0x0f0f0f0f) + ((x >>> 4) & 0x0f0f0f0f);
    return (x * 0x01010101) >>> 24;
  }

  /* ---------------- 模型构建 ---------------- */

  /**
   * buildModel({ sample, width, height, n, symmetry })
   *  sample  : 长度 width*height 的数组，元素为符号 id（0..S-1）
   *  n       : 模式边长（奇数，3 或 5），默认 3
   *  symmetry: 是否把旋转/镜像也当作合法规律，默认 true
   *
   * 返回：模式表、频次权重、中心符号、四方向兼容位掩码、
   *       每方向兼容计数 pc、反向邻接表 rev（供支持计数传播）
   */
  function buildModel(opts) {
    var sample = opts.sample, W = opts.width, H = opts.height;
    var n = opts.n || 3, symmetry = opts.symmetry !== false;

    // 提取所有 N×N 窗口（样例按周期回绕，小图也不丢失边角规律）
    var patterns = [], weights = [], index = Object.create(null);
    for (var y = 0; y < H; y++) {
      for (var x = 0; x < W; x++) {
        var win = new Array(n * n);
        for (var dy = 0; dy < n; dy++)
          for (var dx = 0; dx < n; dx++)
            win[dy * n + dx] = sample[((y + dy) % H) * W + ((x + dx) % W)];
        var ts = transforms(win, n, symmetry);
        for (var k = 0; k < ts.length; k++) {
          var key = ts[k].join(',');
          var id = index[key];
          if (id === undefined) {
            index[key] = patterns.length;
            patterns.push(ts[k]);
            weights.push(1);
          } else weights[id]++;
        }
      }
    }

    var P = patterns.length;
    var Wd = (P + 31) >> 5;              // 每个位集需要的 uint32 字数
    var totalWeight = 0;
    for (var i2 = 0; i2 < P; i2++) totalWeight += weights[i2];

    // 每个模式「中心像素」的符号 —— 坍缩完成后用它决定格子颜色
    var mid = (n - 1) >> 1;
    var centers = new Int32Array(P);
    for (var i3 = 0; i3 < P; i3++) centers[i3] = patterns[i3][mid * n + mid];

    // 方向: 0上 1右 2下 3左
    // masks[d] 按「锚定模式 p」索引，第 p 行是允许出现在 p 的 d 方向邻居处的模式位集
    var masks = [0, 1, 2, 3].map(function () { return new Uint32Array(P * Wd); });
    var A, B, ok;
    for (var a = 0; a < P; a++) {
      for (var b = 0; b < P; b++) {
        A = patterns[a]; B = patterns[b];
        // 右邻 (d=1)：A 的 1..n-1 列 == B 的 0..n-2 列
        ok = true;
        for (var y2 = 0; y2 < n && ok; y2++)
          for (var x2 = 0; x2 < n - 1 && ok; x2++)
            if (A[y2 * n + x2 + 1] !== B[y2 * n + x2]) ok = false;
        if (ok) setBit(masks[1], a, b, Wd);
        // 左邻 (d=3)
        ok = true;
        for (y2 = 0; y2 < n && ok; y2++)
          for (x2 = 0; x2 < n - 1 && ok; x2++)
            if (A[y2 * n + x2] !== B[y2 * n + x2 + 1]) ok = false;
        if (ok) setBit(masks[3], a, b, Wd);
        // 下邻 (d=2)：A 的 1..n-1 行 == B 的 0..n-2 行
        ok = true;
        for (y2 = 0; y2 < n - 1 && ok; y2++)
          for (x2 = 0; x2 < n && ok; x2++)
            if (A[(y2 + 1) * n + x2] !== B[y2 * n + x2]) ok = false;
        if (ok) setBit(masks[2], a, b, Wd);
        // 上邻 (d=0)
        ok = true;
        for (y2 = 0; y2 < n - 1 && ok; y2++)
          for (x2 = 0; x2 < n && ok; x2++)
            if (A[y2 * n + x2] !== B[(y2 + 1) * n + x2]) ok = false;
        if (ok) setBit(masks[0], a, b, Wd);
      }
    }

    // pc[d*P + p] = 模式 p 在方向 d 上的兼容邻居数（支持计数初值）
    // rev[d]     : 反向邻接 CSR —— rev[d][p] 的邻居表 = 所有「允许 p 出现在其 d 邻位」的模式 q
    var pc = new Uint32Array(4 * P);
    var revOff = [], revList = [];
    for (var d = 0; d < 4; d++) {
      var mask = masks[d], counts = new Uint32Array(P);
      for (var q = 0; q < P; q++) {
        var rowPop = 0, base = q * Wd;
        for (var w = 0; w < Wd; w++) {
          var bits = mask[base + w];
          rowPop += popcount32(bits);
          while (bits) {
            var b = bits & -bits; bits ^= b;
            counts[w * 32 + (31 - Math.clz32(b))]++;
          }
        }
        pc[d * P + q] = rowPop;
      }
      var off = new Uint32Array(P + 1);
      for (var t = 0; t < P; t++) off[t + 1] = off[t] + counts[t];
      var list = new Uint32Array(off[P]);
      var cur = off.slice(0, P);
      for (q = 0; q < P; q++) {
        base = q * Wd;
        for (w = 0; w < Wd; w++) {
          bits = mask[base + w];
          while (bits) {
            b = bits & -bits; bits ^= b;
            var p2 = w * 32 + (31 - Math.clz32(b));
            list[cur[p2]++] = q;
          }
        }
      }
      revOff.push(off); revList.push(list);
    }

    // 符号总数（渲染用）
    var symbolCount = 0;
    for (var s = 0; s < sample.length; s++)
      if (sample[s] + 1 > symbolCount) symbolCount = sample[s] + 1;

    // 每方向兼容计数的 Uint16 切片：_reset 重启时用原生 set() 批量初始化支持数组
    var pcSlices = [];
    for (var d2 = 0; d2 < 4; d2++) {
      var sl = new Uint16Array(P);
      for (var p3 = 0; p3 < P; p3++) sl[p3] = pc[d2 * P + p3];
      pcSlices.push(sl);
    }

    return {
      n: n, P: P, Wd: Wd,
      patterns: patterns, weights: weights, centers: centers,
      masks: masks, pc: pc, pcSlices: pcSlices, revOff: revOff, revList: revList,
      totalWeight: totalWeight, symbolCount: symbolCount
    };
  }

  function setBit(arr, owner, bit, Wd) {
    arr[owner * Wd + (bit >>> 5)] |= 1 << (bit & 31);
  }

  /* ---------------- 生成器 ---------------- */

  var DX = [0, 1, 0, -1];
  var DY = [-1, 0, 1, 0];

  /**
   * new Generator(model, outW, outH, seed, { maxRestarts, locks, periodic })
   *  逐格坍缩；step() 每次坍缩一格并传播，矛盾时自动换路径重试/重启。
   *  locks: [{ cell, symbol }] 初始锁定（中心符号 ≠ symbol 的模式全部禁用）
   *  periodic: true 时四边循环 —— 输出可无缝平铺
   *
   * 传播实现：支持计数。
   *  supp[(c*4+d)*P + q] = 格子 c 的模式 q 在其 d 方向邻居处仍可搭配的剩余模式数。
   *  某模式被移除时，所有「以它为支撑」的 (邻居格子, 模式) 计数减一，归零即级联移除。
   */
  function Generator(model, outW, outH, seed, opts) {
    opts = opts || {};
    this.m = model;
    this.W = outW; this.H = outH;
    this.cellsN = outW * outH;
    this.Wd = model.Wd; this.P = model.P;
    this.baseSeed = seed >>> 0;
    this.maxRestarts = opts.maxRestarts != null ? opts.maxRestarts : 12;
    this.periodic = !!opts.periodic;
    this.locks = (opts.locks || []).slice();

    this.grid = new Uint32Array(this.cellsN * this.Wd);
    this.pop = new Int32Array(this.cellsN);
    this.wsum = new Float64Array(this.cellsN);
    this.supp = new Uint16Array(this.cellsN * 4 * this.P);
    this.queue = [];             // 待移除 (cell, pattern) 对
    this._cand = [];

    this.rng = mulberry32(this.baseSeed); // 重启不重播随机流，保证重试走不同路径
    this.status = 'progress';
    this.steps = 0; this.backtracks = 0; this.restarts = 0;
    this.solvedCount = 0;
    this.lastCollapsed = -1;
    this.collapsedOrder = [];
    if (!this._reset()) this.status = 'failed';
  }

  // 完全重置状态（重启走这里；随机流不重置）
  Generator.prototype._reset = function () {
    var P = this.P, Wd = this.Wd, m = this.m, full = 0xFFFFFFFF;
    var tail = P & 31;
    for (var c = 0; c < this.cellsN; c++) {
      var base = c * Wd;
      for (var k = 0; k < Wd; k++) this.grid[base + k] = full;
      if (tail !== 0) this.grid[base + Wd - 1] = (1 << tail) - 1;
      this.pop[c] = P;
      this.wsum[c] = m.totalWeight;
      for (var d = 0; d < 4; d++)
        this.supp.set(m.pcSlices[d], (c * 4 + d) * P);
    }
    this.solvedCount = 0;
    this.queue.length = 0;
    this.collapsedOrder.length = 0;
    this.lastCollapsed = -1;

    // 应用锁定（确定性的：失败即真失败，不再重试）
    if (this.locks.length) {
      for (var L = 0; L < this.locks.length; L++) {
        var lk = this.locks[L];
        var lbase = lk.cell * Wd;
        for (var wi = 0; wi < Wd; wi++) {
          var bits = this.grid[lbase + wi];
          while (bits) {
            var b = bits & -bits; bits ^= b;
            var lp = wi * 32 + (31 - Math.clz32(b));
            if (m.centers[lp] !== lk.symbol) this.queue.push(lk.cell, lp);
          }
        }
      }
      if (!this._drainQueue()) return false;
    }
    return true;
  };

  // 移除格子 c 的模式 p 并撤回它给四邻提供的支撑；false = 出现矛盾
  Generator.prototype._remove = function (c, p) {
    var Wd = this.Wd, P = this.P, m = this.m;
    var base = c * Wd, w = p >>> 5, bit = 1 << (p & 31);
    if (!(this.grid[base + w] & bit)) return true; // 本就不在
    this.grid[base + w] &= ~bit;
    if (--this.pop[c] === 1) this.solvedCount++;
    this.wsum[c] -= m.weights[p];
    if (this.pop[c] === 0) return false;

    var cx = c % this.W, cy = (c / this.W) | 0;
    for (var d = 0; d < 4; d++) {
      // mc 是把 c 当作 d 方向邻居的格子：p 的移除让它失去一个支撑
      var mx = cx - DX[d], my = cy - DY[d];
      if (this.periodic) {
        mx = (mx + this.W) % this.W; my = (my + this.H) % this.H;
      } else if (mx < 0 || my < 0 || mx >= this.W || my >= this.H) continue;
      var mc = my * this.W + mx;
      var list = m.revList[d], off = m.revOff[d];
      var lo = off[p], hi = off[p + 1];
      if (lo === hi) continue;
      var mbase = mc * Wd;
      for (var t = lo; t < hi; t++) {
        var q = list[t];
        var qw = q >>> 5, qbit = 1 << (q & 31);
        if (!(this.grid[mbase + qw] & qbit)) continue; // q 已不在，无需减
        if (--this.supp[(mc * 4 + d) * P + q] === 0) {
          // q 在 d 方向已无任何可搭配邻居 → 级联移除（入队）
          this.queue.push(mc, q);
        }
      }
    }
    return true;
  };

  // 处理移除队列直至清空；false = 矛盾
  Generator.prototype._drainQueue = function () {
    var q = this.queue;
    while (q.length) {
      var p = q.pop(), c = q.pop();
      if (!this._remove(c, p)) return false;
    }
    return true;
  };

  // 把格子 c 钉死为模式 p（其余模式全部入队移除）
  Generator.prototype._collapseTo = function (c, p) {
    var Wd = this.Wd, base = c * Wd;
    for (var wi = 0; wi < Wd; wi++) {
      var bits = this.grid[base + wi];
      while (bits) {
        var b = bits & -bits; bits ^= b;
        var q = wi * 32 + (31 - Math.clz32(b));
        if (q !== p) this.queue.push(c, q);
      }
    }
    this.lastCollapsed = c;
    this.collapsedOrder.push(c);
  };

  // 选最低熵未解格子；全部已解返回 -1
  Generator.prototype.pickCell = function () {
    var minW = Infinity, i, c;
    for (i = 0; i < this.cellsN; i++)
      if (this.pop[i] > 1 && this.wsum[i] < minW) minW = this.wsum[i];
    if (minW === Infinity) return -1;

    // 收集 wsum 并列最小的候选；太多则等概率随机挑一个（避免每步 O(格数×模式数)）
    var cand = this._cand;
    cand.length = 0;
    for (i = 0; i < this.cellsN; i++)
      if (this.pop[i] > 1 && this.wsum[i] <= minW + 1e-9) cand.push(i);
    if (cand.length === 1) return cand[0];
    if (cand.length > 24) return cand[(this.rng() * cand.length) | 0];

    // 精确熵 = 剩余权重和 - 最大权重（信息量越低越先坍缩），加微噪声打散并列
    var best = cand[0], bestE = Infinity;
    for (var k = 0; k < cand.length; k++) {
      c = cand[k];
      var e = this._entropy(c) + this.rng() * 1e-4;
      if (e < bestE) { bestE = e; best = c; }
    }
    return best;
  };

  Generator.prototype._entropy = function (c) {
    var base = c * this.Wd, max = 0, m = this.m;
    for (var wi = 0; wi < this.Wd; wi++) {
      var bits = this.grid[base + wi];
      while (bits) {
        var b = bits & -bits; bits ^= b;
        var p = wi * 32 + (31 - Math.clz32(b));
        if (m.weights[p] > max) max = m.weights[p];
      }
    }
    return this.wsum[c] - max;
  };

  // 在格子 c 的剩余模式里按频次加权随机选一个
  Generator.prototype.pickPattern = function (c) {
    var r = this.rng() * this.wsum[c], base = c * this.Wd, m = this.m;
    var last = -1;
    for (var wi = 0; wi < this.Wd; wi++) {
      var bits = this.grid[base + wi];
      while (bits) {
        var b = bits & -bits; bits ^= b;
        var p = wi * 32 + (31 - Math.clz32(b));
        last = p;
        r -= m.weights[p];
        if (r <= 0) return p;
      }
    }
    return last;
  };

  // 矛盾后的恢复：重启（保留锁定）。返回 false 表示彻底失败
  Generator.prototype._restartOrFail = function () {
    this.restarts++;
    if (this.restarts > this.maxRestarts) return false;
    return this._reset();
  };

  // 坍缩一格。返回 'progress' | 'done' | 'failed'
  Generator.prototype.step = function () {
    if (this.status !== 'progress') return this.status;
    this.steps++;
    var c = this.pickCell();
    if (c < 0) { this.status = 'done'; return this.status; }
    var p = this.pickPattern(c);
    this._collapseTo(c, p);
    if (!this._drainQueue()) {
      if (!this._restartOrFail()) { this.status = 'failed'; return this.status; }
    } else if (this.solvedCount >= this.cellsN) {
      this.status = 'done';
    }
    return this.status;
  };

  // 对外部：运行至完成（供测试/批量）
  Generator.prototype.run = function (maxSteps) {
    maxSteps = maxSteps || this.cellsN * 4 + 1000;
    while (this.status === 'progress' && maxSteps-- > 0) this.step();
    return this.status;
  };

  // 已解格子的符号（=所选模式中心像素）；未解返回 -1
  Generator.prototype.cellSymbol = function (c) {
    if (this.pop[c] !== 1) return -1;
    var base = c * this.Wd;
    for (var wi = 0; wi < this.Wd; wi++) {
      var bits = this.grid[base + wi];
      if (bits) {
        var b = bits & -bits;
        return this.m.centers[wi * 32 + (31 - Math.clz32(b))];
      }
    }
    return -1;
  };

  // 供运行中锁定格子（渲染「局部重绘」用）。失败返回 false
  Generator.prototype.lock = function (c, symbol) {
    if (this.status !== 'progress') return false;
    var Wd = this.Wd, base = c * Wd, m = this.m;
    // 先登记（同格去重，后涂覆盖先涂）：若引发矛盾需要重启，新锁必须在重启时一并生效
    for (var i = 0; i < this.locks.length; i++)
      if (this.locks[i].cell === c) { this.locks.splice(i, 1); break; }
    this.locks.push({ cell: c, symbol: symbol });
    for (var wi = 0; wi < Wd; wi++) {
      var bits = this.grid[base + wi];
      while (bits) {
        var b = bits & -bits; bits ^= b;
        var p = wi * 32 + (31 - Math.clz32(b));
        if (m.centers[p] !== symbol) this.queue.push(c, p);
      }
    }
    if (!this._drainQueue()) {
      // 立即矛盾：重启保锁重试；锁定彼此互斥则彻底失败
      if (!this._restartOrFail()) { this.status = 'failed'; return false; }
    } else if (this.solvedCount >= this.cellsN) {
      this.status = 'done';
    }
    return true;
  };

  /* ---------------- 图片量化（导入样例用） ---------------- */

  function toHex(r, g, b) {
    function h2(v) { var s = (v < 0 ? 0 : v > 255 ? 255 : Math.round(v)).toString(16); return s.length < 2 ? '0' + s : s; }
    return '#' + h2(r) + h2(g) + h2(b);
  }

  /**
   * quantizeImage(rgba, w, h, maxColors)
   *  rgba: Uint8ClampedArray/数组，长 w*h*4（RGBA）；透明像素按深色底合成
   *  maxColors: 最多颜色数（默认 6，超出按 median-cut 合并）
   * 返回 { grid: Uint8Array(w*h), legend: ['#rrggbb', ...] }
   */
  function quantizeImage(rgba, w, h, maxColors) {
    maxColors = maxColors || 6;
    var BG = [16, 26, 46];
    // 预合成到不透明
    var px = new Array(w * h);
    for (var i = 0; i < w * h; i++) {
      var a = rgba[i * 4 + 3] / 255;
      px[i] = [
        rgba[i * 4] * a + BG[0] * (1 - a),
        rgba[i * 4 + 1] * a + BG[1] * (1 - a),
        rgba[i * 4 + 2] * a + BG[2] * (1 - a)
      ];
    }
    // median-cut（改进版）：优先在「最大间隙」处切分——分离色簇可被精确隔离，
    // 连续渐变（无明显间隙）回退到中位切分；每次分裂色域最宽的箱子。
    // 注意首箱必须是 px 的副本：箱子会被就地排序，不能动到原始像素序。
    var boxes = [px.slice()];
    while (boxes.length < maxColors) {
      var bestBox = -1, bestScore = -1, bestAxis = 0, bestCut = -1;
      for (var bIdx = 0; bIdx < boxes.length; bIdx++) {
        var box = boxes[bIdx];
        if (box.length < 2) continue;
        var mn = [255, 255, 255], mx = [0, 0, 0];
        for (var k = 0; k < box.length; k++) {
          for (var c2 = 0; c2 < 3; c2++) {
            if (box[k][c2] < mn[c2]) mn[c2] = box[k][c2];
            if (box[k][c2] > mx[c2]) mx[c2] = box[k][c2];
          }
        }
        var axis = 0, range = -1;
        for (c2 = 0; c2 < 3; c2++) {
          var r2 = mx[c2] - mn[c2];
          if (r2 > range) { range = r2; axis = c2; }
        }
        if (range <= 12) continue; // 已足够单色
        box.sort(function (p1, p2) { return p1[axis] - p2[axis]; });
        // 找该轴上的最大间隙
        var gapAt = -1, gapMax = 0;
        for (k = 0; k < box.length - 1; k++) {
          var g = box[k + 1][axis] - box[k][axis];
          if (g > gapMax) { gapMax = g; gapAt = k; }
        }
        var cut;
        if (gapMax >= 16) cut = gapAt + 1;            // 明显色簇边界 → 间隙切分
        else cut = box.length >> 1;                    // 渐变 → 中位切分
        var score = range * box.length;
        if (score > bestScore) { bestScore = score; bestBox = bIdx; bestAxis = axis; bestCut = cut; }
      }
      if (bestBox < 0) break;
      var target = boxes[bestBox];
      boxes.splice(bestBox, 1, target.slice(0, bestCut), target.slice(bestCut));
    }
    // 箱均色 → legend；每像素最近色 → 符号
    var legend = [], centers = [];
    for (bIdx = 0; bIdx < boxes.length; bIdx++) {
      var s0 = [0, 0, 0], bx = boxes[bIdx];
      for (k = 0; k < bx.length; k++) { s0[0] += bx[k][0]; s0[1] += bx[k][1]; s0[2] += bx[k][2]; }
      var ctr = [s0[0] / bx.length, s0[1] / bx.length, s0[2] / bx.length];
      centers.push(ctr);
      legend.push(toHex(ctr[0], ctr[1], ctr[2]));
    }
    var grid = new Uint8Array(w * h);
    for (i = 0; i < w * h; i++) {
      var bi = 0, bd = Infinity;
      for (var q2 = 0; q2 < centers.length; q2++) {
        var dr = px[i][0] - centers[q2][0], dg = px[i][1] - centers[q2][1], db = px[i][2] - centers[q2][2];
        var d2 = dr * dr + dg * dg + db * db;
        if (d2 < bd) { bd = d2; bi = q2; }
      }
      grid[i] = bi;
    }
    return { grid: grid, legend: legend };
  }

  /* ---------------- 内置样例（确定性程序生成） ---------------- */

  function makeGrid(w, h, v) {
    var g = new Uint8Array(w * h);
    if (v) for (var i = 0; i < g.length; i++) g[i] = v;
    return g;
  }

  // 洞窟：元胞自动机平滑
  function sampleCave(seed) {
    var S = 28, r = mulberry32(seed);
    var g = makeGrid(S, S);
    var i, x, y, pass, k;
    for (i = 0; i < S * S; i++) g[i] = r() < 0.46 ? 1 : 0; // 1=墙
    for (pass = 0; pass < 4; pass++) {
      var nx = makeGrid(S, S);
      for (y = 0; y < S; y++) for (x = 0; x < S; x++) {
        var walls = 0;
        for (k = -1; k <= 1; k++) for (var j = -1; j <= 1; j++) {
          if (!k && !j) continue;
          var yy = y + k, xx = x + j;
          if (yy < 0 || xx < 0 || yy >= S || xx >= S) walls++; // 界外算墙
          else walls += g[yy * S + xx];
        }
        nx[y * S + x] = (g[y * S + x] ? walls >= 4 : walls >= 5) ? 1 : 0;
      }
      g = nx;
    }
    return { width: S, height: S, grid: g, legend: ['#5ad0f0', '#20304d'] };
  }

  // 迷宫：奇偶格递归回溯（完美迷宫）
  function sampleMaze(seed) {
    var S = 25, r = mulberry32(seed);
    var g = makeGrid(S, S, 1); // 全墙，1=墙 0=路
    var visited = makeGrid(S, S);
    var stack = [[1, 1]];
    visited[S + 1] = 1; g[S + 1] = 0;
    var DIR = [[0, -2], [2, 0], [0, 2], [-2, 0]];
    while (stack.length) {
      var cur = stack[stack.length - 1];
      var cx = cur[0], cy = cur[1];
      var opts = [];
      for (var d = 0; d < 4; d++) {
        var nx2 = cx + DIR[d][0], ny2 = cy + DIR[d][1];
        if (nx2 > 0 && ny2 > 0 && nx2 < S - 1 && ny2 < S - 1 && !visited[ny2 * S + nx2])
          opts.push(d);
      }
      if (!opts.length) { stack.pop(); continue; }
      var dd = opts[(r() * opts.length) | 0];
      var mx = cx + DIR[dd][0] / 2, my = cy + DIR[dd][1] / 2;
      var tx = cx + DIR[dd][0], ty = cy + DIR[dd][1];
      g[my * S + mx] = 0; g[ty * S + tx] = 0;
      visited[ty * S + tx] = 1;
      stack.push([tx, ty]);
    }
    return { width: S, height: S, grid: g, legend: ['#a5f3b0', '#101a2c'] };
  }

  // 电路板：辫化迷宫（去掉部分死胡同）+ 节点标记
  function sampleCircuit(seed) {
    var base = sampleMaze(seed);
    var S = base.width, g = base.grid, r = mulberry32(seed ^ 0x9e37);
    for (var y = 1; y < S - 1; y++) for (var x = 1; x < S - 1; x++) {
      if (g[y * S + x] !== 0) continue;
      var deg = (g[y * S + x - 1] === 0) + (g[y * S + x + 1] === 0) +
                (g[(y - 1) * S + x] === 0) + (g[(y + 1) * S + x] === 0);
      if (deg === 1 && r() < 0.75) {
        var walls = [];
        if (x > 1 && g[y * S + x - 1] === 1 && g[y * S + x - 2] === 0) walls.push([x - 1, y]);
        if (x < S - 2 && g[y * S + x + 1] === 1 && g[y * S + x + 2] === 0) walls.push([x + 1, y]);
        if (y > 1 && g[(y - 1) * S + x] === 1 && g[(y - 2) * S + x] === 0) walls.push([x, y - 1]);
        if (y < S - 2 && g[(y + 1) * S + x] === 1 && g[(y + 2) * S + x] === 0) walls.push([x, y + 1]);
        if (walls.length) {
          var w2 = walls[(r() * walls.length) | 0];
          g[w2[1] * S + w2[0]] = 0;
        }
      }
    }
    // 2=节点：度≠2 的走线端点/交叉
    var out = new Uint8Array(S * S);
    for (var y2 = 0; y2 < S; y2++) for (var x2 = 0; x2 < S; x2++) {
      var v = g[y2 * S + x2];
      if (v === 0) {
        var dg = 0;
        if (x2 > 0 && g[y2 * S + x2 - 1] === 0) dg++;
        if (x2 < S - 1 && g[y2 * S + x2 + 1] === 0) dg++;
        if (y2 > 0 && g[(y2 - 1) * S + x2] === 0) dg++;
        if (y2 < S - 1 && g[(y2 + 1) * S + x2] === 0) dg++;
        out[y2 * S + x2] = dg === 2 ? 0 : 2;
      } else out[y2 * S + x2] = 1;
    }
    return { width: S, height: S, grid: out, legend: ['#22d3ee', '#0b1226', '#fbbf24'] };
  }

  // 砖墙：8×4 错缝砌法（周期样例）
  function sampleBricks() {
    var S = 16, g = makeGrid(S, 12);
    // 0=砖A 1=砖B 2=灰浆
    for (var y = 0; y < 12; y++) {
      var row = (y / 4) | 0, mortarRow = y % 4 === 3;
      for (var x = 0; x < S; x++) {
        if (mortarRow) { g[y * S + x] = 2; continue; }
        var xo = (row % 2) * 4;
        var t = (x + xo) % 8;
        if (t === 7) g[y * S + x] = 2;
        else g[y * S + x] = ((((x + xo) / 8) | 0) + row) % 2;
      }
    }
    return { width: S, height: 12, grid: g, legend: ['#c1553b', '#8a3b2c', '#2a2e39'] };
  }

  // 墨字：程序化「汉字骨架」——每笔起于已有笔画（搭接规律），横竖撇捺折
  // 39×39 样例 = 3×3 个 11×11 字块（stride 13，含 2px 字距），宏观节奏更充分
  function drawInkChar(g, S, ox, oy, size, r) {
    var inks = [];
    function dot(x, y) {
      x = Math.max(1, Math.min(size - 1, x));
      y = Math.max(1, Math.min(size - 1, y));
      g[(oy + y) * S + (ox + x)] = 1;
      // 两成概率向下一笔「顿笔」加厚，带出笔锋密度
      if (r() < 0.2 && y + 1 < size - 1) g[(oy + y + 1) * S + (ox + x)] = 1;
      inks.push([x, y]);
    }
    // 第一笔：长竖或长横，定骨架
    var i;
    if (r() < 0.6) {
      var vx = 3 + ((r() * (size - 6)) | 0);
      for (i = 0; i < size; i++) dot(vx, i);
    } else {
      var hy = 3 + ((r() * (size - 6)) | 0);
      for (i = 0; i < size; i++) dot(i, hy);
    }
    var strokes = 6 + ((r() * 2) | 0); // 6-7 笔（WFC 输出密度天然偏高，样例从简补偿）
    for (var s = 0; s < strokes; s++) {
      // 七成搭接在已有笔画上，三成另起部件（真实汉字常由多个部件构成）
      var x, y;
      if (r() < 0.7 && inks.length) {
        var st = inks[(r() * inks.length) | 0];
        x = st[0]; y = st[1];
      } else {
        x = 2 + ((r() * (size - 4)) | 0);
        y = 2 + ((r() * (size - 4)) | 0);
      }
      var len = 4 + ((r() * 5) | 0);
      var type = r();
      if (type < 0.24) {         // 横
        var dirx = r() < 0.5 ? 1 : -1;
        for (i = 0; i < len; i++) dot(x + dirx * i, y + ((r() < 0.12) ? 1 : 0));
      } else if (type < 0.46) {  // 竖
        var diry = r() < 0.5 ? 1 : -1;
        for (i = 0; i < len; i++) dot(x, y + diry * i);
      } else if (type < 0.62) {  // 撇（右上→左下）
        for (i = 0; i < len; i++) dot(x - i, y + i);
      } else if (type < 0.76) {  // 捺（左上→右下）
        for (i = 0; i < len; i++) dot(x + i, y + i);
      } else if (type < 0.88) {  // 折（横再竖）
        for (i = 0; i < (len >> 1); i++) dot(x + i, y);
        for (i = 0; i < (len >> 1); i++) dot(x + (len >> 1), y + i);
      } else {                   // 框（口/围部件，汉字感的关键）
        var bw = 3 + ((r() * 3) | 0), bh = 3 + ((r() * 3) | 0);
        for (i = 0; i < bw; i++) { dot(x + i, y); dot(x + i, y + bh); }
        for (i = 0; i < bh; i++) { dot(x, y + i); dot(x + bw, y + i); }
      }
    }
  }

  function sampleInk(seed) {
    var S = 39, g = makeGrid(S, S);
    var r = mulberry32(seed);
    for (var by = 0; by < 3; by++)
      for (var bx = 0; bx < 3; bx++)
        drawInkChar(g, S, bx * 13, by * 13, 11, r);
    return { width: S, height: S, grid: g, legend: ['#efe6d4', '#232830'] };
  }

  var samples = {
    cave: { name: '洞窟', build: function (seed) { return sampleCave(seed); } },
    maze: { name: '迷宫', build: function (seed) { return sampleMaze(seed); } },
    circuit: { name: '电路', build: function (seed) { return sampleCircuit(seed); } },
    bricks: { name: '砖墙', build: function () { return sampleBricks(); } },
    ink: { name: '墨字', build: function (seed) { return sampleInk(seed); } }
  };

  return {
    mulberry32: mulberry32,
    buildModel: buildModel,
    quantizeImage: quantizeImage,
    Generator: Generator,
    samples: samples
  };
});

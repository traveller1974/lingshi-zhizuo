/* PatternLab 界面逻辑（依赖 wfc-core.js 提供的 window.PatternLab） */
(function () {
  'use strict';

  var PL = window.PatternLab;
  var PL_SVG = window.PatternLabSVG;   // SVG 导出纯函数（svg-export.js）
  var PAL = window.PatternLabPalette;  // P18 配色方案纯函数（palette.js）

  /* ---------------- 工具 ---------------- */

  function $(id) { return document.getElementById(id); }
  function hexToRgb(h) {
    return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  }
  var toastTimer = null;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  /* ---------------- 全局状态 ---------------- */

  var CUSTOM_LEGEND = ['#101a2e', '#5ad0f0', '#a5f3b0', '#fbbf24', '#f2789f', '#c1553b'];

  var state = {
    presetKey: 'cave',
    sampleSeed: 7,             // 预设样例的生成种子（🔁 换个样例会重掷它）
    customMode: false,
    customW: 16, customH: 16,  // 自绘画布尺寸（导入图片时可变）
    customGrid: null,          // customW×customH Uint8Array
    customLegend: CUSTOM_LEGEND.slice(), // 自绘/导入样例的调色板（导入图片后为量化色）
    customSymbol: 1,           // 当前画笔颜色
    customEraser: false,
    outSize: 48,
    n: 3,
    symmetry: true,
    periodic: false,
    speed: 6,
    seed: 42,
    paletteKey: '',            // P18 配色（'' = 原色）；只影响渲染颜色，不参与生成
    sample: null,              // {width,height,grid,legend}
    model: null,
    gen: null,
    running: false,
    lockMode: false,
    lockSymbol: 1,
    locks: [],                 // [{cell, symbol}]
    elapsed: 0,
    lastFrameTime: 0
  };

  var mainCanvas = $('mainCanvas');
  var mainCtx = mainCanvas.getContext('2d');
  var overlayCanvas = $('overlayCanvas');
  var overlayCtx = overlayCanvas.getContext('2d');
  var sampleCanvas = $('sampleCanvas');
  var sampleCtx = sampleCanvas.getContext('2d');

  /* ---------------- 样例与模型 ---------------- */

  function activeSample() {
    if (state.customMode) {
      return {
        width: state.customW, height: state.customH,
        grid: state.customGrid,
        legend: state.customLegend
      };
    }
    return state.sample;
  }

  function loadPresetSample(key) {
    state.sample = PL.samples[key].build(state.sampleSeed); // 样例种子固定，保证可复现
  }

  function rebuildModel() {
    var s = activeSample();
    state.model = PL.buildModel({
      sample: s.grid, width: s.width, height: s.height,
      n: state.n, symmetry: state.symmetry
    });
  }

  /* ---------------- 生成器与动画 ---------------- */

  function newGenerator(keepLocks) {
    if (!keepLocks) state.locks = [];
    rebuildModel();
    state.gen = new PL.Generator(state.model, state.outSize, state.outSize, state.seed, {
      locks: state.locks, periodic: state.periodic
    });
    state.elapsed = 0;
    state._lastRestarts = 0;
    updateHash(); // 分享/收藏链接始终反映当前状态
    if (state.gen.status === 'failed') {
      toast('这个组合自相矛盾了：换个种子、放宽锁定或换个样例试试');
    }
  }

  function ensureGenerator() {
    if (!state.gen || state.gen.W !== state.outSize || state.gen.m !== state.model) {
      newGenerator(false);
    }
  }

  function startRun() {
    // 有暂停中的生成 → 继续；否则按当前种子从头坍缩
    if (!(state.gen && state.gen.status === 'progress')) newGenerator(false);
    state.running = true;
  }

  function tick(ts) {
    if (state.running && state.gen && state.gen.status === 'progress') {
      var dt = state.lastFrameTime ? ts - state.lastFrameTime : 16;
      state.elapsed += dt;
      var budgetEnd = performance.now() + 12; // 每帧计算预算，避免卡顿
      var steps = 0;
      while (steps < state.speed && state.gen.status === 'progress' && performance.now() < budgetEnd) {
        state.gen.step();
        steps++;
      }
      // 矛盾重启的可观测性：把算法的「挣扎」显式展示出来
      if (state.gen.restarts > (state._lastRestarts || 0)) {
        state._lastRestarts = state.gen.restarts;
        toast('⚠ 遇到矛盾，自动重掷（第 ' + state.gen.restarts + ' 次）');
        var wrap = $('canvasWrap');
        wrap.classList.remove('flash');
        void wrap.offsetWidth; // 强制重排以重触发动画
        wrap.classList.add('flash');
      }
    } else if (state.running && (!state.gen || state.gen.status !== 'progress')) {
      state.running = false;
      if (state.gen && state.gen.status === 'failed') toast('生成失败：样例规律太紧或锁定冲突，换个种子试试');
      else if (state.gen) toast('完成 ✔ 可用锁定画笔局部重绘，或换种子再掷');
    }
    state.lastFrameTime = ts;
    render();
    requestAnimationFrame(tick);
  }

  /* ---------------- 渲染 ---------------- */

  var CELL = 12; // 主画布每格像素

  function symbolColors(legend) {
    var arr = [];
    for (var i = 0; i < legend.length; i++) arr.push(hexToRgb(legend[i]));
    return arr;
  }

  /* P18：渲染用图例——选了配色就按符号序号映射，未选回落样例原色。
     只在显示层生效：模型、生成器、随机流一律不经过这里。 */
  function displayLegend() {
    var pal = PAL ? PAL.mapPalette(state.paletteKey, activeSample().legend.length) : null;
    return pal || activeSample().legend;
  }

  function render() {
    var gen = state.gen;
    var colors = symbolColors(displayLegend());

    // 画布尺寸随输出变化
    var px = state.outSize * CELL;
    if (mainCanvas.width !== px) {
      mainCanvas.width = px; mainCanvas.height = px;
      overlayCanvas.width = px; overlayCanvas.height = px;
    }

    if (!gen) {
      mainCtx.fillStyle = '#060a12';
      mainCtx.fillRect(0, 0, px, px);
      mainCtx.fillStyle = 'rgba(125,143,168,.5)';
      mainCtx.font = (px / 16) + 'px system-ui';
      mainCtx.textAlign = 'center';
      mainCtx.fillText('点「▶ 生成」开始坍缩', px / 2, px / 2);
      return;
    }

    var m = gen.m, Wd = gen.Wd, W = gen.W;
    var bgAvg = [10, 14, 24];

    for (var c = 0; c < gen.cellsN; c++) {
      var x = (c % W) * CELL, y = ((c / W) | 0) * CELL;
      var sym = gen.cellSymbol(c);
      if (sym >= 0) {
        var col = colors[sym] || bgAvg;
        mainCtx.fillStyle = 'rgb(' + col[0] + ',' + col[1] + ',' + col[2] + ')';
        mainCtx.fillRect(x, y, CELL, CELL);
        continue;
      }
      // 未坍缩：按剩余模式做加权平均色，越确定越亮 —— 呈现「结晶前沿」
      var base = c * Wd;
      var acc = [0, 0, 0], wsum = 0;
      for (var wi = 0; wi < Wd; wi++) {
        var bits = gen.grid[base + wi];
        while (bits) {
          var b = bits & -bits; bits ^= b;
          var p = wi * 32 + (31 - Math.clz32(b));
          var pw = m.weights[p];
          var pc = colors[m.centers[p]] || bgAvg;
          acc[0] += pc[0] * pw; acc[1] += pc[1] * pw; acc[2] += pc[2] * pw;
          wsum += pw;
        }
      }
      if (wsum > 0) {
        var conf = 1 - gen.pop[c] / m.P; // 0..1 确定度
        var dim = 0.25 + 0.65 * conf;
        mainCtx.fillStyle = 'rgb(' +
          (acc[0] / wsum * dim | 0) + ',' +
          (acc[1] / wsum * dim | 0) + ',' +
          (acc[2] / wsum * dim | 0) + ')';
      } else mainCtx.fillStyle = '#060a12';
      mainCtx.fillRect(x, y, CELL, CELL);
    }

    renderOverlay();
    renderStats();
  }

  function renderOverlay() {
    var gen = state.gen, px = state.outSize * CELL;
    overlayCtx.clearRect(0, 0, px, px);

    // 最近坍缩的格子：白色描边，动画感
    if (gen && gen.lastCollapsed >= 0 && gen.status === 'progress') {
      var lc = gen.lastCollapsed;
      var lx = (lc % gen.W) * CELL, ly = ((lc / gen.W) | 0) * CELL;
      overlayCtx.strokeStyle = 'rgba(255,255,255,.85)';
      overlayCtx.lineWidth = 2;
      overlayCtx.strokeRect(lx + 1, ly + 1, CELL - 2, CELL - 2);
    }

    // 锁定标记
    if (gen) {
      var legend = displayLegend();
      for (var i = 0; i < state.locks.length; i++) {
        var lk = state.locks[i];
        if (lk.cell >= gen.cellsN) continue;
        var x = (lk.cell % gen.W) * CELL, y = ((lk.cell / gen.W) | 0) * CELL;
        overlayCtx.strokeStyle = legend[lk.symbol];
        overlayCtx.lineWidth = 2.5;
        overlayCtx.beginPath();
        overlayCtx.arc(x + CELL / 2, y + CELL / 2, CELL * 0.32, 0, Math.PI * 2);
        overlayCtx.stroke();
      }
    }
  }

  function renderStats() {
    var gen = state.gen;
    var el = $('stats');
    if (!gen) {
      el.innerHTML = '<span class="k">状态</span><span class="v">待命</span>';
      return;
    }
    var statusText, cls;
    if (gen.status === 'done') { statusText = '已完成 ✔'; cls = 'v ok'; }
    else if (gen.status === 'failed') { statusText = '失败 ✕'; cls = 'v bad'; }
    else if (state.running) { statusText = '坍缩中…'; cls = 'v warn'; }
    else { statusText = '已暂停'; cls = 'v'; }
    el.innerHTML =
      '<span class="k">状态</span><span class="' + cls + '">' + statusText + '</span>' +
      '<span class="k">已坍缩</span><span class="v">' + gen.solvedCount + ' / ' + gen.cellsN + '</span>' +
      '<span class="k">坍缩步数</span><span class="v">' + gen.steps + '</span>' +
      '<span class="k">矛盾重启</span><span class="v">' + gen.restarts + '</span>' +
      '<span class="k">耗时</span><span class="v">' + (state.elapsed / 1000).toFixed(1) + 's</span>' +
      '<span class="k">模式数 P</span><span class="v">' + gen.m.P + '</span>';
  }

  /* ---------------- 样例画布（预览 + 自绘） ---------------- */

  function renderSample() {
    var s = activeSample();
    var cw = sampleCanvas.width, ch = sampleCanvas.height;
    var cell = Math.floor(Math.min(cw / s.width, ch / s.height));
    var ox = ((cw - cell * s.width) / 2) | 0, oy = ((ch - cell * s.height) / 2) | 0;
    var v = state.sampleView;
    sampleCtx.setTransform(v.scale, 0, 0, v.scale, v.tx, v.ty);
    sampleCtx.fillStyle = '#060a12';
    sampleCtx.fillRect(0, 0, cw, ch);
    var colors = symbolColors(displayLegend());
    for (var y = 0; y < s.height; y++) {
      for (var x = 0; x < s.width; x++) {
        var c = colors[s.grid[y * s.width + x]];
        sampleCtx.fillStyle = 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')';
        sampleCtx.fillRect(ox + x * cell, oy + y * cell, cell, cell);
      }
    }
    // 自绘模式画淡网格
    if (state.customMode) {
      sampleCtx.strokeStyle = 'rgba(255,255,255,.06)';
      sampleCtx.lineWidth = 1;
      for (var gx = 0; gx <= s.width; gx++) {
        sampleCtx.beginPath();
        sampleCtx.moveTo(ox + gx * cell + .5, oy);
        sampleCtx.lineTo(ox + gx * cell + .5, oy + s.height * cell);
        sampleCtx.stroke();
        sampleCtx.beginPath();
        sampleCtx.moveTo(ox, oy + gx * cell + .5);
        sampleCtx.lineTo(ox + s.width * cell, oy + gx * cell + .5);
        sampleCtx.stroke();
      }
    }
    sampleCtx.setTransform(1, 0, 0, 1, 0, 0);
    state._sampleGeom = { ox: ox, oy: oy, cell: cell, scale: v.scale, tx: v.tx, ty: v.ty };
  }

  function samplePosToCell(e) {
    var r = sampleCanvas.getBoundingClientRect();
    var scale = sampleCanvas.width / r.width;
    var x = (e.clientX - r.left) * scale, y = (e.clientY - r.top) * scale;
    var g = state._sampleGeom;
    if (!g) return null;
    x = (x - g.tx) / g.scale; y = (y - g.ty) / g.scale;
    var cx = Math.floor((x - g.ox) / g.cell), cy = Math.floor((y - g.oy) / g.cell);
    if (cx < 0 || cy < 0 || cx >= state.customW || cy >= state.customH) return null;
    return cy * state.customW + cx;
  }

  var drawing = false;
  var undoStack = [];
  /* ---------- 自绘画布输入层：单指涂抹 · 双指缩放平移 ---------- */
  var samplePtrs = new Map();                     // pointerId -> {x,y}
  var pinch0 = null;                              // {d, cx, cy, scale, tx, ty}
  state.sampleView = { scale: 1, tx: 0, ty: 0 };  // 视图变换（桌面恒为 1/0/0）

  function clampView() {
    var v = state.sampleView, cw = sampleCanvas.width, chh = sampleCanvas.height;
    v.scale = clamp(v.scale, 1, 5);
    v.tx = clamp(v.tx, Math.min(0, cw * (1 - v.scale)), Math.max(0, cw * (1 - v.scale)));
    v.ty = clamp(v.ty, Math.min(0, chh * (1 - v.scale)), Math.max(0, chh * (1 - v.scale)));
  }
  function resetView() { state.sampleView = { scale: 1, tx: 0, ty: 0 }; renderSample(); }

  sampleCanvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  sampleCanvas.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    samplePtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    sampleCanvas.setPointerCapture(e.pointerId);
    if (samplePtrs.size === 2) {                   // 进入双指：记住初始几何
      drawing = false;
      var pts = [...samplePtrs.values()];
      pinch0 = { d: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
        cx: (pts[0].x + pts[1].x) / 2, cy: (pts[0].y + pts[1].y) / 2,
        scale: state.sampleView.scale, tx: state.sampleView.tx, ty: state.sampleView.ty };
      return;
    }
    drawing = true;
    if (state.customMode) {                        // 每笔之前压栈快照，供「↩ 撤销一笔」
      if (undoStack.length >= 30) undoStack.shift();
      undoStack.push(state.customGrid.slice());
    }
    paintSample(e);
  });
  sampleCanvas.addEventListener('pointermove', function (e) {
    var pt = samplePtrs.get(e.pointerId);
    if (pt) { pt.x = e.clientX; pt.y = e.clientY; }
    if (samplePtrs.size === 2 && pinch0) {         // 双指：缩放围绕两指中点，附带平移
      var pts = [...samplePtrs.values()];
      var nd = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      var ncx = (pts[0].x + pts[1].x) / 2, ncy = (pts[0].y + pts[1].y) / 2;
      var r = sampleCanvas.getBoundingClientRect();
      var k = sampleCanvas.width / r.width;
      var v = state.sampleView;
      v.scale = clamp(pinch0.scale * (nd / pinch0.d), 1, 5);
      v.tx = pinch0.tx + ((ncx - r.left) * k - pinch0.cx * k) - (v.scale / pinch0.scale - 1) * (pinch0.cx * k - pinch0.tx);
      v.ty = pinch0.ty + ((ncy - r.top) * k - pinch0.cy * k) - (v.scale / pinch0.scale - 1) * (pinch0.cy * k - pinch0.ty);
      clampView();
      renderSample();
      return;
    }
    if (drawing) paintSample(e);
  });
  function sampleUp(e) {
    samplePtrs.delete(e.pointerId);
    if (samplePtrs.size < 2) pinch0 = null;
    if (drawing && state.customMode) savePersist();
    if (samplePtrs.size === 0) drawing = false;
  }
  sampleCanvas.addEventListener('pointerup', sampleUp);
  sampleCanvas.addEventListener('pointercancel', sampleUp);
  sampleCanvas.addEventListener('dblclick', resetView);   // 双击复位视图（缩放后回不去时用）
  $('btnUndo').addEventListener('click', function () {
    if (!undoStack.length) { toast('没有可撤销的笔迹'); return; }
    state.customGrid = undoStack.pop();
    renderSample();
    state.gen = null;
    savePersist();
  });

  function paintSample(e) {
    if (!state.customMode) return;
    var cell = samplePosToCell(e);
    if (cell === null) return;
    state.customGrid[cell] = state.customEraser ? 0 : state.customSymbol;
    renderSample();
  }

  /* ---------------- 主画布：锁定交互 ---------------- */

  function mainPosToCell(e) {
    var r = mainCanvas.getBoundingClientRect();
    var x = (e.clientX - r.left) / r.width * state.outSize;
    var y = (e.clientY - r.top) / r.height * state.outSize;
    var cx = Math.floor(x), cy = Math.floor(y);
    if (cx < 0 || cy < 0 || cx >= state.outSize || cy >= state.outSize) return null;
    return cy * state.outSize + cx;
  }

  function applyLock(cell, erase) {
    var gen = state.gen;
    if (!gen) return;
    // 已有同格锁定先移除（重涂=换色）
    for (var i = 0; i < state.locks.length; i++) {
      if (state.locks[i].cell === cell) { state.locks.splice(i, 1); break; }
    }
    if (!erase) state.locks.push({ cell: cell, symbol: state.lockSymbol });

    if (gen.status === 'progress') {
      // 运行中：直接在当前状态上追加约束
      var ok = gen.lock(cell, state.lockSymbol);
      if (!ok) toast('这枚锁定与周围矛盾，已被忽略');
    } else if (gen.status === 'done') {
      // 已完成：带着全部锁定重新坍缩未锁定区域
      newGenerator(true);
      state.running = true;
    }
  }

  var painting = false, lpTimer = null, lpFired = false, lpStart = null;
  mainCanvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  mainCanvas.addEventListener('pointerdown', function (e) {
    if (!state.lockMode) return;
    mainCanvas.setPointerCapture(e.pointerId);
    var cell = mainPosToCell(e);
    if (cell === null) return;
    painting = true;
    if (e.pointerType === 'touch') {
      /* 触屏：先不落锁——快速点按（抬起时）= 锁定该格；长按 450ms = 解除该格 */
      lpFired = false;
      lpStart = { x: e.clientX, y: e.clientY };
      clearTimeout(lpTimer);
      lpTimer = setTimeout(function () {
        lpFired = true;
        var c = mainPosToCell(e);
        if (c !== null) applyLock(c, true);
      }, 450);
    } else {
      /* 桌面：按下即涂、移动连涂、Shift 解除——行为与现状一致 */
      applyLock(cell, e.shiftKey);
    }
  });
  mainCanvas.addEventListener('pointermove', function (e) {
    if (!painting || !state.lockMode) return;
    if (e.pointerType === 'touch') {
      if (!lpFired && lpTimer && lpStart &&
          Math.hypot(e.clientX - lpStart.x, e.clientY - lpStart.y) > 8) {
        clearTimeout(lpTimer); lpTimer = null;     /* 明显拖动：取消长按，转为连续涂抹 */
      }
      if (lpFired) return;                          /* 长按已解除：后续拖动不再涂锁定 */
    }
    var cell = mainPosToCell(e);
    if (cell !== null) applyLock(cell, e.shiftKey);
  });
  mainCanvas.addEventListener('pointerup', function (e) {
    if (state.lockMode && e.pointerType === 'touch' && !lpFired) {
      var cell = mainPosToCell(e);
      if (cell !== null) applyLock(cell, e.shiftKey);   /* 点按/拖动落下的锁，抬起时确认（applyLock 自带同格去重） */
    }
    clearTimeout(lpTimer); lpTimer = null; lpFired = false; painting = false;
  });
  mainCanvas.addEventListener('pointercancel', function () {
    clearTimeout(lpTimer); lpTimer = null; lpFired = false; painting = false;
  });

  /* ---------------- 调色板 ---------------- */

  function buildPalette(containerId, legend, onPick, initial) {
    var box = $(containerId);
    box.innerHTML = '';
    legend.forEach(function (hex, i) {
      var d = document.createElement('div');
      d.className = 'swatch' + (i === initial ? ' active' : '');
      d.style.background = hex;
      d.title = hex;
      d.addEventListener('click', function () {
        var all = box.querySelectorAll('.swatch');
        for (var k = 0; k < all.length; k++) all[k].classList.remove('active');
        d.classList.add('active');
        onPick(i);
      });
      box.appendChild(d);
    });
  }

  /* ---------------- 预设按钮 ---------------- */

  function buildPresetRow() {
    var row = $('presetRow');
    row.innerHTML = '';
    var keys = Object.keys(PL.samples);
    keys.forEach(function (key) {
      var b = document.createElement('button');
      b.className = 'btn' + (key === state.presetKey && !state.customMode ? ' active' : '');
      b.textContent = PL.samples[key].name;
      b.addEventListener('click', function () {
        state.presetKey = key;
        state.customMode = false;
        $('drawTools').classList.add('hidden');
        $('sampleHint').textContent = '样例（算法将学习它的局部规律）';
        loadPresetSample(key);
        buildPresetRow();
        renderSample();
        state.gen = null; // 样例变了，旧结果作废
        savePersist();
      });
      row.appendChild(b);
    });
    var b2 = document.createElement('button');
    b2.className = 'btn' + (state.customMode ? ' active' : '');
    b2.textContent = '✏️ 自绘';
    b2.addEventListener('click', function () {
      state.customMode = true;
      buildPresetRow();
      $('drawTools').classList.remove('hidden');
      $('sampleHint').textContent = '画点什么，然后点「▶ 生成」学习你的风格';
      renderSample();
      state.gen = null;
      savePersist();
    });
    row.appendChild(b2);
  }

  /* ---------------- 控件绑定 ---------------- */

  $('sizeRange').addEventListener('input', function () {
    state.outSize = +this.value;
    $('sizeLabel').textContent = state.outSize;
    $('sizeLabel2').textContent = state.outSize;
    state.gen = null; // 尺寸变了，旧图作废（锁定按坐标清空）
    state.locks = [];
    savePersist();
  });
  $('speedRange').addEventListener('input', function () {
    state.speed = +this.value;
    $('speedLabel').textContent = state.speed;
    savePersist();
  });
  $('nSelect').addEventListener('change', function () {
    state.n = +this.value; state.gen = null;
    if (state.n === 5 && state.outSize > 48) toast('N=5 模式数很多，大画布较吃内存，建议尺寸 ≤ 48');
    savePersist();
  });
  $('symmetryChk').addEventListener('change', function () { state.symmetry = this.checked; state.gen = null; savePersist(); });
  $('periodicChk').addEventListener('change', function () { state.periodic = this.checked; state.gen = null; savePersist(); });
  $('seedInput').addEventListener('change', function () { state.seed = (+this.value | 0) >>> 0; state.gen = null; savePersist(); });
  $('btnDice').addEventListener('click', function () {
    state.seed = (Math.random() * 999999999) | 0;
    $('seedInput').value = state.seed;
    state.gen = null;
    savePersist();
  });

  $('btnGenerate').addEventListener('click', function () {
    // 「生成」= 以输入框的种子从头坍缩（同种子必得同图；想换结果先点 🎲）
    state.seed = (+$('seedInput').value | 0) >>> 0;
    newGenerator(false);
    state.running = true;
    savePersist();
  });
  $('btnReroll').addEventListener('click', reroll);
  function reroll() {
    // 「再掷」= 换随机种子立即重新生成（高频操作，快捷键 R）
    state.seed = (Math.random() * 999999999) | 0;
    $('seedInput').value = state.seed;
    newGenerator(false);
    state.running = true;
    savePersist();
  }

  // 换个样例：重掷样例种子（砖墙为固定样式不受影响）
  $('btnResample').addEventListener('click', function () {
    state.sampleSeed = (Math.random() * 999999999) | 0;
    if (!state.customMode) {
      loadPresetSample(state.presetKey);
      renderSample();
      refreshLockPalette();
      state.gen = null;
    }
    savePersist();
  });
  $('btnPause').addEventListener('click', function () { state.running = !state.running; });
  $('btnStep').addEventListener('click', function () {
    state.running = false;
    ensureGenerator();
    if (state.gen.status === 'progress') state.gen.step();
    else if (state.gen.status !== 'progress') { newGenerator(false); state.gen.step(); }
  });

  // 自绘工具
  $('btnBrush').addEventListener('click', function () { state.customEraser = false; this.classList.add('active'); $('btnEraser').classList.remove('active'); });
  $('btnEraser').addEventListener('click', function () { state.customEraser = true; this.classList.add('active'); $('btnBrush').classList.remove('active'); });
  $('btnClearDraw').addEventListener('click', function () {
    state.customGrid = new Uint8Array(state.customW * state.customH);
    renderSample(); state.gen = null;
    savePersist();
  });
  $('btnNoise').addEventListener('click', function () {
    var r = PL.mulberry32((Math.random() * 1e9) | 0);
    var W = state.customW, H = state.customH;
    // 撒一些连通的色块当底稿
    for (var i = 0; i < 26; i++) {
      var cx = (r() * W) | 0, cy = (r() * H) | 0, sym = 1 + ((r() * (state.customLegend.length - 1)) | 0);
      var len = 2 + ((r() * 6) | 0);
      for (var s = 0; s < len; s++) {
        state.customGrid[cy * W + cx] = Math.min(sym, state.customLegend.length - 1);
        if (r() < .5) cx = clamp(cx + (r() < .5 ? 1 : -1), 0, W - 1);
        else cy = clamp(cy + (r() < .5 ? 1 : -1), 0, H - 1);
      }
    }
    renderSample(); state.gen = null;
    savePersist();
  });

  // 导入图片：降采样到 ≤32×32 + median-cut 量化 → 变成可学习样例
  function importImage(imgOrCanvas) {
    var iw = imgOrCanvas.width || imgOrCanvas.naturalWidth;
    var ih = imgOrCanvas.height || imgOrCanvas.naturalHeight;
    if (!iw || !ih) { toast('无法读取该图片'); return; }
    var MAXDIM = 32;
    var scale = Math.min(1, MAXDIM / Math.max(iw, ih));
    var w = Math.max(4, Math.min(48, Math.round(iw * scale)));
    var h = Math.max(4, Math.min(48, Math.round(ih * scale)));
    var cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    var ctx = cv.getContext('2d');
    // 大图用平滑降采样避免摩尔纹；小图（像素风）用最近邻保住硬边与纯色
    ctx.imageSmoothingEnabled = Math.max(iw, ih) > 64;
    ctx.drawImage(imgOrCanvas, 0, 0, w, h);
    var data = ctx.getImageData(0, 0, w, h);
    var result = PL.quantizeImage(data.data, w, h, 6);
    state.customW = w; state.customH = h;
    state.customGrid = result.grid;
    state.customLegend = result.legend;
    state.customSymbol = 1;
    state.customMode = true;
    // 重建 UI
    buildPresetRow();
    $('drawTools').classList.remove('hidden');
    $('sampleHint').textContent = '导入成功（已量化为 ≤6 色）——直接生成，或继续手改';
    buildPalette('drawPalette', state.customLegend, function (i) {
      state.customSymbol = i;
      state.customEraser = false;
      $('btnBrush').classList.add('active');
      $('btnEraser').classList.remove('active');
    }, 1);
    renderSample();
    refreshLockPalette();
    state.gen = null;
    savePersist();
    toast('图片已导入为 ' + w + '×' + h + ' 样例（' + result.legend.length + ' 色）');
  }

  $('btnImport').addEventListener('click', function () { $('fileInput').click(); });
  $('fileInput').addEventListener('change', function () {
    var f = this.files && this.files[0];
    this.value = '';
    if (!f) return;
    if (!/^image\//.test(f.type)) { toast('请选择图片文件'); return; }
    var img = new Image();
    img.onload = function () { importImage(img); };
    img.onerror = function () { toast('图片解码失败'); };
    img.src = URL.createObjectURL(f);
  });
  // 拖放导入
  ['dragover', 'drop'].forEach(function (ev) {
    sampleCanvas.addEventListener(ev, function (e) {
      e.preventDefault();
      if (ev !== 'drop') return;
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!f || !/^image\//.test(f.type)) return;
      var img = new Image();
      img.onload = function () { importImage(img); };
      img.src = URL.createObjectURL(f);
    });
  });

  // 锁定
  $('btnLockMode').addEventListener('click', function () {
    state.lockMode = !state.lockMode;
    this.textContent = state.lockMode ? '🔒 锁定画笔：开' : '🔓 锁定画笔：关';
    this.classList.toggle('active', state.lockMode);
    $('canvasWrap').classList.toggle('locked', state.lockMode);
    if (state.lockMode) toast('涂抹主画布锁定颜色；Shift+涂 = 解除锁定');
  });
  $('btnClearLocks').addEventListener('click', function () {
    state.locks = [];
    toast('锁定已清除');
  });

  /* ---------------- P18 配色方案 ---------------- */

  function syncPaletteButtons() {
    var btns = document.querySelectorAll('.pal-btn');
    for (var i = 0; i < btns.length; i++)
      btns[i].classList.toggle('active', (btns[i].dataset.pal || '') === state.paletteKey);
  }
  $('paletteRow').addEventListener('click', function (e) {
    var b = e.target.closest('.pal-btn');
    if (!b) return;
    state.paletteKey = b.dataset.pal || '';
    syncPaletteButtons();
    renderSample(); render(); refreshLockPalette();   // 只重画显示层，不动 state.gen / 模型 / 种子
    savePersist();
    toast(state.paletteKey
      ? '配色「' + PAL.PALETTES[state.paletteKey].name + '」——只换颜色，结构与种子不变'
      : '已回到样例原色');
  });

  /* ---------------- P18 拼贴画布 ---------------- */

  var collageCells = null;   // [{libIdx, seed}] × 4；从纹样库取纹样，各自持种子
  var COLLAGE_OUT = 32;      // 每格生成网格 32×32（同种子恒同图）

  function renderCollageCell(g2, entry, seed, px0, py0, size) {
    var model = PL.buildModel({
      sample: entry.sample.grid, width: entry.sample.w, height: entry.sample.h,
      n: (entry.n === 5) ? 5 : 3, symmetry: entry.sy !== 0
    });
    var gen = new PL.Generator(model, COLLAGE_OUT, COLLAGE_OUT, seed >>> 0, { periodic: !!entry.pe });
    gen.run();
    var colors = symbolColors(entry.sample.legend.slice(0, 8));
    var cell = size / COLLAGE_OUT;
    for (var c = 0; c < COLLAGE_OUT * COLLAGE_OUT; c++) {
      var sym = gen.cellSymbol(c);
      var col = sym >= 0 ? colors[sym] : [6, 10, 18];
      g2.fillStyle = 'rgb(' + col[0] + ',' + col[1] + ',' + col[2] + ')';
      g2.fillRect(px0 + (c % COLLAGE_OUT) * cell, py0 + ((c / COLLAGE_OUT) | 0) * cell, cell + 0.5, cell + 0.5);
    }
    return gen.status === 'done';
  }
  function drawCollage(g2, cellPx) {
    var lib = loadLibrary();
    g2.fillStyle = '#060a12';
    g2.fillRect(0, 0, cellPx * 2, cellPx * 2);
    var ok = [true, true, true, true];
    for (var i = 0; i < 4; i++) {
      var e = lib[collageCells[i].libIdx];
      if (!e || !e.sample || !e.sample.grid) continue;
      ok[i] = renderCollageCell(g2, e, collageCells[i].seed, (i % 2) * cellPx, ((i / 2) | 0) * cellPx, cellPx);
    }
    // 2×2 分隔线
    g2.strokeStyle = 'rgba(255,255,255,.14)';
    g2.lineWidth = 2;
    g2.beginPath();
    g2.moveTo(cellPx, 0); g2.lineTo(cellPx, cellPx * 2);
    g2.moveTo(0, cellPx); g2.lineTo(cellPx * 2, cellPx);
    g2.stroke();
    return ok;
  }
  function renderCollage() {
    drawCollage($('collageCanvas').getContext('2d'), 256);
  }
  function renderCollageCells() {
    var lib = loadLibrary();
    var box = $('collageCells');
    box.innerHTML = '';
    for (var i = 0; i < 4; i++) {
      (function (i) {
        var spec = collageCells[i];
        var e = lib[spec.libIdx];
        var row = document.createElement('div');
        row.className = 'collage-cell-row';
        var name = document.createElement('span');
        name.className = 'collage-cell-name';
        name.textContent = '格 ' + (i + 1) + ' · ' +
          (e ? '纹样 #' + (spec.libIdx + 1) + ' · 种子 ' + spec.seed : '（库已变化，请换纹样）');
        var bSwap = document.createElement('button');
        bSwap.className = 'btn small';
        bSwap.textContent = '🔄 换纹样';
        bSwap.addEventListener('click', function () {
          if (!loadLibrary().length) { toast('纹样库还是空的——先存几张纹样'); return; }
          spec.libIdx = (spec.libIdx + 1) % loadLibrary().length;
          spec.seed = loadLibrary()[spec.libIdx].s >>> 0;
          renderCollage(); renderCollageCells();
        });
        var bSeed = document.createElement('button');
        bSeed.className = 'btn small';
        bSeed.textContent = '🎲 换种子';
        bSeed.addEventListener('click', function () {
          spec.seed = (Math.random() * 999999999) | 0;
          renderCollage(); renderCollageCells();
        });
        row.appendChild(name); row.appendChild(bSwap); row.appendChild(bSeed);
        box.appendChild(row);
      })(i);
    }
  }
  $('btnCollage').addEventListener('click', function () {
    var lib = loadLibrary();
    if (!lib.length) { toast('纹样库还是空的——先「存入纹样库」几张，再来拼贴'); return; }
    if (!collageCells || collageCells.length !== 4) {
      collageCells = [];
      for (var i = 0; i < 4; i++) collageCells.push({ libIdx: i % lib.length, seed: lib[i % lib.length].s >>> 0 });
    }
    for (var k = 0; k < 4; k++) {
      if (collageCells[k].libIdx >= lib.length) {
        collageCells[k].libIdx = collageCells[k].libIdx % lib.length;
        collageCells[k].seed = lib[collageCells[k].libIdx].s >>> 0;
      }
    }
    $('collageModal').classList.remove('hidden');
    renderCollage();
    renderCollageCells();
  });
  $('btnCollageClose').addEventListener('click', function () {
    $('collageModal').classList.add('hidden');
  });
  $('collageModal').addEventListener('click', function (e) {
    if (e.target === $('collageModal')) $('collageModal').classList.add('hidden');
  });
  $('btnCollageExport').addEventListener('click', function () {
    if (!collageCells) { toast('先打开拼贴画布'); return; }
    var S = 512;
    var off = document.createElement('canvas');
    off.width = S * 2; off.height = S * 2;
    drawCollage(off.getContext('2d'), S);
    var a = document.createElement('a');
    a.download = 'patternlab-collage-' + Date.now() + '.png';
    a.href = off.toDataURL('image/png');
    a.click();
    toast('已导出拼贴 PNG（1024×1024，纯本地生成）');
  });

  // 导出
  $('btnExport').addEventListener('click', function () {
    if (!state.gen) { toast('先生成一张图'); return; }
    var SCALE = 12;
    var off = document.createElement('canvas');
    off.width = state.outSize * SCALE; off.height = state.outSize * SCALE;
    var ctx = off.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(mainCanvas, 0, 0, off.width, off.height);
    var a = document.createElement('a');
    a.download = 'patternlab-' + state.seed + '.png';
    a.href = off.toDataURL('image/png');
    a.click();
    toast('已导出 PNG');
  });

  // 导出 2×2 平铺：直观检验「无缝平铺」效果（非周期模式会看到接缝）
  $('btnExportTile').addEventListener('click', function () {
    if (!state.gen) { toast('先生成一张图'); return; }
    var SCALE = 6;
    var s = state.outSize * SCALE;
    var off = document.createElement('canvas');
    off.width = s * 2; off.height = s * 2;
    var ctx = off.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    for (var ty = 0; ty < 2; ty++)
      for (var tx = 0; tx < 2; tx++)
        ctx.drawImage(mainCanvas, tx * s, ty * s, s, s);
    var a = document.createElement('a');
    a.download = 'patternlab-tile-' + state.seed + '.png';
    a.href = off.toDataURL('image/png');
    a.click();
    toast(state.periodic ? '已导出 2×2 无缝平铺' : '已导出 2×2（当前未开无缝，接缝可见）');
  });

  // 复制分享链接（当前完整状态编码在 URL hash 里，任何浏览器打开即复现同图）
  $('btnShare').addEventListener('click', function () {
    updateHash();
    var url = location.href;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(
        function () { toast('分享链接已复制 ✔'); },
        function () { toast('复制失败，请手动复制地址栏：' + url); }
      );
    } else toast('请手动复制地址栏链接：' + url);
  });

  /* ---------------- 收藏夹 ---------------- */

  var SHELF_KEY = 'patternLab.shelf.v1';
  var shelf = [];
  function loadShelf() {
    try { shelf = JSON.parse(localStorage.getItem(SHELF_KEY) || '[]') || []; }
    catch (e) { shelf = []; }
  }
  function persistShelf() {
    try { localStorage.setItem(SHELF_KEY, JSON.stringify(shelf)); } catch (e) {}
  }

  $('btnShelfSave').addEventListener('click', function () {
    if (!state.gen || state.gen.status !== 'done') { toast('先等这张生成完成再收藏'); return; }
    // 缩略图
    var cv = document.createElement('canvas');
    cv.width = 72; cv.height = 72;
    var cctx = cv.getContext('2d');
    cctx.imageSmoothingEnabled = false;
    cctx.drawImage(mainCanvas, 0, 0, 72, 72);
    var entry = {
      ts: Date.now(),
      thumb: cv.toDataURL('image/png'),
      p: state.customMode ? 'custom' : state.presetKey,
      ss: state.sampleSeed, s: state.seed, sz: state.outSize,
      n: state.n, sy: state.symmetry ? 1 : 0, pe: state.periodic ? 1 : 0
    };
    if (state.customMode) {
      entry.custom = {
        w: state.customW, h: state.customH,
        legend: state.customLegend, grid: Array.from(state.customGrid)
      };
    }
    shelf.unshift(entry);
    if (shelf.length > 12) shelf.length = 12;
    persistShelf();
    renderShelf();
    toast('已收藏（' + shelf.length + '/12）');
  });

  function renderShelf() {
    var box = $('shelf');
    box.innerHTML = '';
    if (!shelf.length) {
      var emp = document.createElement('div');
      emp.className = 'shelf-empty';
      emp.textContent = '还没有收藏——掷出喜欢的图就收进来';
      box.appendChild(emp);
      return;
    }
    shelf.forEach(function (entry, i) {
      var item = document.createElement('div');
      item.className = 'shelf-item';
      var img = document.createElement('img');
      img.src = entry.thumb;
      img.title = (entry.p === 'custom' ? '自绘/导入' : (PL.samples[entry.p] ? PL.samples[entry.p].name : entry.p)) + ' · 种子 ' + entry.s;
      img.addEventListener('click', function () { restoreShelfEntry(i); });
      var del = document.createElement('button');
      del.className = 'shelf-del';
      del.textContent = '✕';
      del.title = '删除收藏';
      del.addEventListener('click', function (e) {
        e.stopPropagation();
        shelf.splice(i, 1);
        persistShelf();
        renderShelf();
      });
      item.appendChild(img);
      item.appendChild(del);
      box.appendChild(item);
    });
  }

  function restoreShelfEntry(i) {
    var e = shelf[i];
    if (!e) return;
    state.sampleSeed = e.ss >>> 0;
    state.seed = e.s >>> 0;
    state.outSize = Math.max(16, Math.min(64, e.sz));
    state.n = (e.n === 5) ? 5 : 3;
    state.symmetry = e.sy !== 0;
    state.periodic = !!e.pe;
    if (e.p === 'custom' && e.custom && e.custom.grid && e.custom.grid.length === e.custom.w * e.custom.h) {
      state.customMode = true;
      state.customW = e.custom.w; state.customH = e.custom.h;
      state.customGrid = new Uint8Array(e.custom.grid);
      state.customLegend = e.custom.legend.slice(0, 8);
      state.customSymbol = 1;
      buildPresetRow();
      $('drawTools').classList.remove('hidden');
      $('sampleHint').textContent = '已从收藏复原样例';
      buildPalette('drawPalette', state.customLegend, function (k) {
        state.customSymbol = k;
        state.customEraser = false;
        $('btnBrush').classList.add('active');
        $('btnEraser').classList.remove('active');
      }, 1);
    } else {
      state.customMode = false;
      if (PL.samples[e.p]) state.presetKey = e.p;
      loadPresetSample(state.presetKey);
      buildPresetRow();
      $('drawTools').classList.add('hidden');
      $('sampleHint').textContent = '样例（算法将学习它的局部规律）';
    }
    syncControls();
    renderSample();
    refreshLockPalette();
    state.locks = [];
    state.gen = null;
    savePersist();
    startRun(); // 同种子确定性复原同一张图
    toast('已复原收藏 #' + (i + 1));
  }

  // 画廊
  var galleryBusy = false;
  $('btnGallery').addEventListener('click', buildGallery);

  /* ---------------- 纹样库（localStorage：种子+样例网格+缩略图，最多 24 条） ---------------- */

  var LIB_KEY = 'patternlab.library.v1';
  function loadLibrary() {
    try { return JSON.parse(localStorage.getItem(LIB_KEY) || '[]') || []; }
    catch (e) { return []; }
  }
  function persistLibrary(lib) {
    try { localStorage.setItem(LIB_KEY, JSON.stringify(lib)); } catch (e) {}
  }

  $('btnLibSave').addEventListener('click', function () {
    if (!state.gen || state.gen.status !== 'done') { toast('先等这张生成完成再入库'); return; }
    var cv = document.createElement('canvas');
    cv.width = 72; cv.height = 72;
    var cctx = cv.getContext('2d');
    cctx.imageSmoothingEnabled = false;
    cctx.drawImage(mainCanvas, 0, 0, 72, 72);
    var s = activeSample();
    var entry = {
      ts: Date.now(),
      thumb: cv.toDataURL('image/png'),
      s: state.seed >>> 0, ss: state.sampleSeed, sz: state.outSize,
      n: state.n, sy: state.symmetry ? 1 : 0, pe: state.periodic ? 1 : 0,
      custom: !!state.customMode,
      sample: { w: s.width, h: s.height, grid: Array.from(s.grid), legend: s.legend.slice(0, 8) }
    };
    var lib = loadLibrary();
    lib.unshift(entry);
    if (lib.length > 24) lib.length = 24;
    persistLibrary(lib);
    renderLibrary();
    toast('已存入纹样库（' + lib.length + '/24）');
  });

  function renderLibrary() {
    var box = $('library');
    box.innerHTML = '';
    var lib = loadLibrary();
    if (!lib.length) {
      var emp = document.createElement('div');
      emp.className = 'shelf-empty';
      emp.textContent = '纹样库还是空的——掷出喜欢的图就存进来';
      box.appendChild(emp);
      return;
    }
    lib.forEach(function (entry, i) {
      var item = document.createElement('div');
      item.className = 'shelf-item';
      var img = document.createElement('img');
      img.src = entry.thumb;
      img.title = '种子 ' + entry.s + ' · 点击复原同一纹样';
      img.addEventListener('click', function () { restoreLibraryEntry(i); });
      var del = document.createElement('button');
      del.className = 'shelf-del';
      del.textContent = '✕';
      del.title = '从纹样库删除';
      del.addEventListener('click', function (e) {
        e.stopPropagation();
        var lib = loadLibrary(); lib.splice(i, 1); persistLibrary(lib); renderLibrary();
      });
      item.appendChild(img); item.appendChild(del);
      box.appendChild(item);
    });
  }

  function restoreLibraryEntry(i) {
    var e = loadLibrary()[i];
    if (!e || !e.sample || !e.sample.grid || e.sample.grid.length !== e.sample.w * e.sample.h) { toast('这条纹样已损坏'); return; }
    state.seed = e.s >>> 0;
    $('seedInput').value = state.seed;
    state.sampleSeed = (e.ss || 0) >>> 0;
    state.outSize = Math.max(16, Math.min(64, e.sz));
    state.n = (e.n === 5) ? 5 : 3;
    state.symmetry = e.sy !== 0;
    state.periodic = !!e.pe;
    if (e.custom) {
      state.customMode = true;
      state.customW = e.sample.w; state.customH = e.sample.h;
      state.customGrid = new Uint8Array(e.sample.grid);
      state.customLegend = e.sample.legend.slice(0, 8);
      state.customSymbol = 1;
      buildPresetRow();
      $('drawTools').classList.remove('hidden');
      $('sampleHint').textContent = '已从纹样库复原样例';
      buildPalette('drawPalette', state.customLegend, function (k) {
        state.customSymbol = k; state.customEraser = false;
        $('btnBrush').classList.add('active');
        $('btnEraser').classList.remove('active');
      }, 1);
    } else {
      // 预设纹样：直接以库存网格为准（样例网格在库，不依赖内置样例的重掷）
      state.customMode = false;
      state.sample = {
        width: e.sample.w, height: e.sample.h,
        grid: new Uint8Array(e.sample.grid),
        legend: e.sample.legend.slice(0, 8)
      };
      $('drawTools').classList.add('hidden');
      $('sampleHint').textContent = '样例已从纹样库复原';
    }
    syncControls();
    renderSample();
    refreshLockPalette();
    state.locks = [];
    state.gen = null;
    savePersist();
    startRun(); // 同一种子 = 同一结果
    toast('已复原纹样 #' + (i + 1) + '（种子 ' + state.seed + '）');
  }

  /* ---------------- 导出 SVG（每格一个 rect，不转光栅图） ---------------- */

  $('btnExportSvg').addEventListener('click', function () {
    if (!state.gen) { toast('先生成一张图'); return; }
    var gen = state.gen;
    var svg = PL_SVG.buildSvg({
      W: gen.W, H: gen.H, cell: CELL,
      symbolAt: function (c) { return gen.cellSymbol(c); },
      colors: symbolColors(displayLegend())   // P18：SVG 跟随当前配色
    });
    var blob = new Blob([svg], { type: 'image/svg+xml' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'patternlab-' + state.seed + '.svg';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 400);
    toast('已导出 SVG（每格一个 rect）');
  });

  function buildGallery() {
    if (galleryBusy) return;
    galleryBusy = true;
    var box = $('gallery');
    box.innerHTML = '';
    rebuildModel();
    var seeds = [];
    for (var i = 0; i < 6; i++) {
      seeds.push((Math.random() * 999999999) | 0);
      var cv = document.createElement('canvas');
      cv.width = 40; cv.height = 40;
      cv.title = '载入种子';
      box.appendChild(cv);
    }
    var idx = 0;
    var colors = symbolColors(displayLegend());
    function next() {
      if (idx >= 6) { galleryBusy = false; return; }
      var i2 = idx++;
      var g = new PL.Generator(state.model, 40, 40, seeds[i2], { periodic: state.periodic });
      g.run();
      var ctx = box.children[i2].getContext('2d');
      var img = ctx.createImageData(40, 40);
      for (var c = 0; c < 40 * 40; c++) {
        var sym = g.cellSymbol(c);
        var col = sym >= 0 ? colors[sym] : [6, 10, 18];
        img.data[c * 4] = col[0]; img.data[c * 4 + 1] = col[1];
        img.data[c * 4 + 2] = col[2]; img.data[c * 4 + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
      box.children[i2].addEventListener('click', function () {
        state.seed = seeds[i2];
        $('seedInput').value = seeds[i2];
        newGenerator(false);
        state.running = true;
        toast('已载入候选种子 #' + (i2 + 1));
        savePersist();
      });
      setTimeout(next, 16);
    }
    next();
  }

  // 手机操作条：复用既有处理函数（快捷键与顶栏按钮行为不变）
  $('mGenerate').addEventListener('click', function () { $('btnGenerate').click(); });
  $('mReroll').addEventListener('click', function () { reroll(); });

  // 空格 = 生成/暂停；R = 再掷
  window.addEventListener('keydown', function (e) {
    if (e.target !== document.body) return;
    if (e.code === 'Space') {
      e.preventDefault();
      if (!state.gen || (!state.running && state.gen.status === 'progress')) startRun();
      else state.running = !state.running;
    } else if (e.code === 'KeyR') {
      reroll();
    }
  });

  // 粘贴/点击别人的分享链接到已打开的页面 → 热应用并立即生成
  window.addEventListener('hashchange', function () {
    if (location.hash === lastHash) return;
    if (parseHash()) {
      syncControls();
      buildPresetRow();
      if (state.customMode) {
        $('drawTools').classList.remove('hidden');
        $('sampleHint').textContent = '画点什么，然后点「▶ 生成」学习你的风格';
      } else {
        $('drawTools').classList.add('hidden');
        $('sampleHint').textContent = '样例（算法将学习它的局部规律）';
        loadPresetSample(state.presetKey);
      }
      renderSample();
      refreshLockPalette();
      state.gen = null;
      startRun();
    }
  });

  /* ---------------- 持久化（设置 + 自绘样例） ---------------- */

  var PERSIST_KEY = 'patternLab.v1';
  function savePersist() {
    try {
      localStorage.setItem(PERSIST_KEY, JSON.stringify({
        presetKey: state.presetKey, sampleSeed: state.sampleSeed, customMode: state.customMode,
        outSize: state.outSize, n: state.n, symmetry: state.symmetry, periodic: state.periodic,
        speed: state.speed, seed: state.seed, paletteKey: state.paletteKey,
        customW: state.customW, customH: state.customH, customLegend: state.customLegend,
        customGrid: Array.from(state.customGrid)
      }));
    } catch (e) { /* 隐私模式等场景静默跳过 */ }
  }
  function syncControls() {
    $('sizeRange').value = state.outSize;
    $('sizeLabel').textContent = state.outSize; $('sizeLabel2').textContent = state.outSize;
    $('speedRange').value = state.speed; $('speedLabel').textContent = state.speed;
    $('nSelect').value = String(state.n);
    $('symmetryChk').checked = state.symmetry;
    $('periodicChk').checked = state.periodic;
    $('seedInput').value = state.seed;
  }
  function loadPersist() {
    try {
      var d = JSON.parse(localStorage.getItem(PERSIST_KEY) || 'null');
      if (!d) return;
      if (d.presetKey && PL.samples[d.presetKey]) state.presetKey = d.presetKey;
      if (d.sampleSeed >= 0) state.sampleSeed = d.sampleSeed >>> 0;
      if (d.customW >= 4 && d.customW <= 48 && d.customH >= 4 && d.customH <= 48 &&
          d.customGrid && d.customGrid.length === d.customW * d.customH) {
        state.customW = d.customW; state.customH = d.customH;
        state.customGrid = new Uint8Array(d.customGrid);
        if (Array.isArray(d.customLegend) && d.customLegend.length >= 2)
          state.customLegend = d.customLegend.slice(0, 8);
        state._customRestored = true;
      }
      state.customMode = !!d.customMode && state._customRestored;
      if ([16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60, 64].indexOf(d.outSize) >= 0)
        state.outSize = d.outSize;
      if (d.n === 3 || d.n === 5) state.n = d.n;
      state.symmetry = d.symmetry !== false;
      state.periodic = !!d.periodic;
      if (d.speed >= 1 && d.speed <= 40) state.speed = d.speed;
      if (d.seed >= 0) state.seed = d.seed >>> 0;
      if (!d.paletteKey || (PAL && PAL.PALETTES[d.paletteKey])) state.paletteKey = d.paletteKey || '';
      syncControls();
    } catch (e) { /* 忽略损坏数据 */ }
  }

  /* ---------------- 分享链接：状态编码进 URL hash ---------------- */

  var lastHash = '';
  function updateHash() {
    var h = '#p=' + (state.customMode ? 'custom' : state.presetKey) +
      '&ss=' + state.sampleSeed + '&s=' + state.seed + '&sz=' + state.outSize +
      '&n=' + state.n + '&sy=' + (state.symmetry ? 1 : 0) + '&pe=' + (state.periodic ? 1 : 0);
    lastHash = h;
    try { history.replaceState(null, '', h); } catch (e) { /* file:// 下个别浏览器受限 */ }
  }
  // 解析 hash 覆盖当前状态（hash 是显式意图，优先于 localStorage）；返回是否有有效字段
  function parseHash() {
    var h = location.hash.replace(/^#/, '');
    if (!h) return false;
    var q = {};
    h.split('&').forEach(function (kv) {
      var p2 = kv.split('=');
      if (p2.length === 2) q[p2[0]] = decodeURIComponent(p2[1]);
    });
    var touched = false;
    if (q.p === 'custom') { state.customMode = !!state._customRestored; touched = true; }
    else if (q.p && PL.samples[q.p]) { state.presetKey = q.p; state.customMode = false; touched = true; }
    if (q.ss >= 0 && isFinite(+q.ss)) { state.sampleSeed = (+q.ss) >>> 0; touched = true; }
    if (q.s >= 0 && isFinite(+q.s)) { state.seed = (+q.s) >>> 0; touched = true; }
    if (q.sz >= 16 && q.sz <= 64) { state.outSize = +q.sz; touched = true; }
    if (q.n === '3' || q.n === '5') { state.n = +q.n; touched = true; }
    if (q.sy === '0' || q.sy === '1') { state.symmetry = q.sy === '1'; touched = true; }
    if (q.pe === '0' || q.pe === '1') { state.periodic = q.pe === '1'; touched = true; }
    return touched;
  }

  /* ---------------- 启动 ---------------- */

  state.customGrid = new Uint8Array(16 * 16);
  // 恢复上次的设置/自绘样例（若有）；URL hash 里若带状态则优先
  loadPersist();
  if (parseHash()) syncControls();
  // 底稿：几条随手涂鸦，让自绘模式一进来就有东西可学（仅首次）
  function seedCustom() {
    var r = PL.mulberry32(1234);
    for (var i = 0; i < 4; i++) {
      var x = (r() * 14) | 0, y = (r() * 14) | 0, sym = 1 + ((r() * 5) | 0);
      for (var s = 0; s < 22; s++) {
        state.customGrid[y * 16 + x] = sym;
        if (r() < .5) x = clamp(x + (r() < .5 ? 1 : -1), 0, 15);
        else y = clamp(y + (r() < .5 ? 1 : -1), 0, 15);
      }
    }
  }
  if (!state._customRestored) seedCustom();
  if (state.customMode) {
    $('drawTools').classList.remove('hidden');
    $('sampleHint').textContent = '画点什么，然后点「▶ 生成」学习你的风格';
  }

  loadPresetSample(state.presetKey);
  buildPresetRow();
  buildPalette('drawPalette', state.customLegend, function (i) {
    state.customSymbol = i;
    state.customEraser = false;
    $('btnBrush').classList.add('active');
    $('btnEraser').classList.remove('active');
  }, 1);
  buildPalette('lockPalette', CUSTOM_LEGEND, function (i) { state.lockSymbol = i; }, 1);
  // 锁定调色板初始跟随当前预设的图例（P18：跟随当前配色映射，与画面颜色一致）
  function refreshLockPalette() {
    buildPalette('lockPalette', displayLegend(), function (i) { state.lockSymbol = i; }, 1);
  }
  // 预设切换时同步锁定调色板（事件委托，buildPresetRow 会重建按钮）
  document.getElementById('presetRow').addEventListener('click', function () {
    setTimeout(refreshLockPalette, 0);
  });

  $('btnBrush').classList.add('active');
  refreshLockPalette(); // 初始锁定色板跟随当前预设图例
  syncPaletteButtons(); // P18：恢复上次选的配色
  window.__patternLab = state; // 调试/自动化验证用
  window.__patternLab.importImage = importImage;
  renderSample();
  render();
  loadShelf();
  renderShelf();
  renderLibrary();
  requestAnimationFrame(tick);
  startRun(); // 首开即见结晶动画
})();

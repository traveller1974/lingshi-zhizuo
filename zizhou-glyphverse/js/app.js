/* ============================================================
 * 字宙 · Glyphverse — 渲染、交互、音频、命运卡
 * 依赖：js/core.js（物理内核，全局 GlyphCore）
 * ============================================================ */
(function () {
  'use strict';
  const C = window.GlyphCore;
  const D = window.GlyphDuel;
  const PG = window.GlyphPlayground; // P14 游乐场参数换算（纯函数）

  /* ---------------- 常量与全局状态 ---------------- */

  const DT = 0.005;                 // 固定物理步长（与内核测试口径一致）
  const MAX_STEPS_PER_FRAME = 140;
  const MAX_BODIES = 500;           // 引力是 O(n²) 的，这是诚实的上限
  const FONT = '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif';

  const canvas = document.getElementById('view');
  const ctx = canvas.getContext('2d');

  let W = 0, H = 0, dpr = 1;

  let U = null;                     // 当前宇宙
  let currentPreset = 'figure8';
  let paused = false;
  let simSpeed = 1, trailLen = 80;

  const cam = { cx: 0, cy: 0, zoom: 120 };
  let camTarget = null;             // 平滑追踪的目标视野
  let followId = null;
  let selectedId = null;

  let stars = [];                   // 世界坐标背景星
  let effects = [];                 // 合并/事件光环
  let E0 = 0;                       // 能量基线（HUD ΔE 用）
  let lastEscapeToast = 0;
  let simStepsTotal = 0;

  const audio = { ctx: null, master: null, voices: 0 };

  /* ---------------- 工具 ---------------- */

  const $ = id => document.getElementById(id);

  function toast(msg, ms) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), ms || 2200);
  }

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);

  // 世界 <-> 屏幕
  const w2sX = x => (x - cam.cx) * cam.zoom + W / 2;
  const w2sY = y => (y - cam.cy) * cam.zoom + H / 2;
  const s2wX = x => (x - W / 2) / cam.zoom + cam.cx;
  const s2wY = y => (y - H / 2) / cam.zoom + cam.cy;
  const viewSpan = () => Math.min(W, H) / cam.zoom;

  /* ---------------- 宇宙生命周期 ---------------- */

  function makeStars(seed) {
    // 屏幕空间视差星野：任意缩放/平移下密度恒定，带缓慢漂移与闪烁
    const rng = C.mulberry32(seed ^ 0x9e3779b9);
    stars = [];
    for (let i = 0; i < 190; i++) {
      stars.push({
        u: rng(), v: rng(),
        r: 0.5 + rng() * 1.4,
        a: 0.2 + rng() * 0.55,
        phase: rng() * Math.PI * 2,
        speed: 0.5 + rng() * 1.8,
        p: 0.02 + rng() * 0.06, // 视差系数
      });
    }
  }

  function snapshotEnergy() { E0 = C.totalEnergy(U) || 0; }

  function newUniverse(seed) {
    U = C.createUniverse({ seed: seed >>> 0 });
    U.onMerge = function (big, small) {
      // 镜头跟随/选中的体被吞并时，把注意力移交给幸存者
      if (small.id === followId) followId = big.id;
      if (small.id === selectedId) selectedId = big.id;
      if (effects.length > 40) effects.splice(0, effects.length - 40);
      effects.push({ x: big.x, y: big.y, hue: big.hue, t: 0, dur: 0.9, kind: 'ring' });
      sfxPluck(big.m, big.char);
      snapshotEnergy(); // 合并非弹性、能量真实耗散：重置基线，ΔE 只反映数值误差
    };
    U.onEscape = function (b) {
      sfxEscape(b.m);
      const now = performance.now();
      if (now - lastEscapeToast > 1600) {
        lastEscapeToast = now;
        toast('「' + b.char + '」挣脱了引力，离开了宇宙');
      }
    };
    U._phrases = []; // 掷入过的话：印在命运卡上
    makeStars(U.seed);
    selectedId = null; followId = null; effects = [];
    $('uid').textContent = '宇宙 #' + C.universeId(U);
    pgSyncUI(); // 新宇宙回到内核默认 G：游乐场滑杆与主控制台同步显示真值
    return U;
  }

  const PRESETS = {
    figure8: { fn: C.presetFigure8, label: '图八三体' },
    chaos3: { fn: C.presetChaos3, label: '三体·混沌' },
    love: { fn: C.presetLove, label: '我爱你' },
    idiom: { fn: C.presetIdiom, label: '温故知新' },
    galaxies: { fn: C.presetGalaxies, label: '星系冲撞' },
    cloud: { fn: C.presetCloud, label: '随机星云' },
  };

  function loadPreset(name, seed) {
    const p = PRESETS[name] || PRESETS.figure8;
    currentPreset = name;
    stepAccum = 0; // 新宇宙从零积累步进,防止旧累加造成突发
    newUniverse(seed !== undefined ? seed : (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0);
    p.fn(U);
    snapshotEnergy();
    if (U.view) camTarget = { cx: U.view.cx, cy: U.view.cy, zoom: Math.min(W, H) / U.view.span };
    // 预设的合并开关同步到 UI
    $('tgMerge').checked = U.mergeEnabled;
    $('hint').style.opacity = '0';
    return U;
  }

  /* ---------------- 渲染 ---------------- */

  // 发光精灵缓存（按色相 6° 分桶）
  const spriteCache = new Map();
  function glowSprite(hue) {
    const key = Math.round(hue / 6) * 6;
    let sp = spriteCache.get(key);
    if (sp) return sp;
    const S = 128;
    sp = document.createElement('canvas');
    sp.width = sp.height = S;
    const g = sp.getContext('2d');
    const grad = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    grad.addColorStop(0, 'rgba(255,255,255,0.85)');
    grad.addColorStop(0.18, 'hsla(' + key + ',85%,72%,0.55)');
    grad.addColorStop(0.45, 'hsla(' + key + ',85%,60%,0.16)');
    grad.addColorStop(1, 'hsla(' + key + ',85%,55%,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, S, S);
    spriteCache.set(key, sp);
    return sp;
  }

  function drawStars(t) {
    if (!$('tgStars').checked) return;
    ctx.fillStyle = '#dfe6f5';
    const drift = Math.log(cam.zoom) * 30;
    for (const s of stars) {
      const sx = (((s.u * W + cam.cx * cam.zoom * s.p + drift) % W) + W) % W;
      const sy = (((s.v * H + cam.cy * cam.zoom * s.p + drift * 0.6) % H) + H) % H;
      const tw = 0.72 + 0.28 * Math.sin(t * s.speed + s.phase);
      ctx.globalAlpha = s.a * tw;
      ctx.fillRect(sx - s.r / 2, sy - s.r / 2, s.r, s.r);
    }
    ctx.globalAlpha = 1;
  }

  function drawTrails() {
    if (trailLen <= 0) return;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const b of U.bodies) {
      const h = b._hist;
      if (!h || h.length < 2) continue;
      ctx.strokeStyle = 'hsla(' + b.hue + ',80%,62%,' + (b.escaped ? 0.10 : 0.30) + ')';
      ctx.lineWidth = Math.max(0.8, C.bodyRadius(U, b) * cam.zoom * 0.20);
      ctx.beginPath();
      ctx.moveTo(w2sX(h[0][0]), w2sY(h[0][1]));
      for (let i = 1; i < h.length; i++) ctx.lineTo(w2sX(h[i][0]), w2sY(h[i][1]));
      ctx.stroke();
    }
  }

  function drawBodies() {
    // 光晕层（叠加发光）
    ctx.globalCompositeOperation = 'lighter';
    for (const b of U.bodies) {
      const r = C.bodyRadius(U, b);
      const sr = r * cam.zoom;
      if (sr < 0.4) continue;
      const sx = w2sX(b.x), sy = w2sY(b.y);
      if (sx < -sr * 8 || sx > W + sr * 8 || sy < -sr * 8 || sy > H + sr * 8) continue;
      const pop = 1 + 0.9 * (b.pop || 0);
      const gsize = Math.min(400, Math.max(10, sr * 6.5)) * pop;
      ctx.globalAlpha = b.escaped ? 0.22 : 0.9;
      ctx.drawImage(glowSprite(b.hue), sx - gsize / 2, sy - gsize / 2, gsize, gsize);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    // 字符层
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const b of U.bodies) {
      const r = C.bodyRadius(U, b);
      const sr = r * cam.zoom;
      const sx = w2sX(b.x), sy = w2sY(b.y);
      if (sx < -60 || sx > W + 60 || sy < -60 || sy > H + 60) continue;
      const pop = 1 + 0.9 * (b.pop || 0);
      b.pop = b.pop > 0.02 ? b.pop * 0.88 : 0;
      if (sr >= 3.2) {
        const fs = Math.max(9, sr * 2.0 * pop);
        ctx.font = '600 ' + fs + 'px ' + FONT;
        ctx.globalAlpha = b.escaped ? 0.35 : 0.96;
        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = 'hsla(' + b.hue + ',90%,65%,0.9)';
        ctx.shadowBlur = 10;
        ctx.fillText(b.char, sx, sy + fs * 0.04);
        ctx.shadowBlur = 0;
      } else if (sr >= 0.4) {
        ctx.globalAlpha = b.escaped ? 0.3 : 0.9;
        ctx.fillStyle = 'hsla(' + b.hue + ',85%,72%,1)';
        ctx.beginPath(); ctx.arc(sx, sy, Math.max(1, sr), 0, 6.2832); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    // 选中环
    const sel = U.bodies.find(b => b.id === selectedId);
    if (sel) {
      const sr = C.bodyRadius(U, sel) * cam.zoom;
      const sx = w2sX(sel.x), sy = w2sY(sel.y);
      ctx.strokeStyle = 'rgba(126,232,250,0.85)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 4]);
      ctx.lineDashOffset = -(performance.now() / 40) % 9;
      ctx.beginPath(); ctx.arc(sx, sy, Math.max(10, sr * 1.7), 0, 6.2832); ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  function drawEffects(dtFrame) {
    ctx.globalCompositeOperation = 'lighter';
    for (let i = effects.length - 1; i >= 0; i--) {
      const e = effects[i];
      e.t += dtFrame;
      const k = e.t / e.dur;
      if (k >= 1) { effects.splice(i, 1); continue; }
      const sr = Math.max(8, C.bodyRadius(U, { m: 2 }) * cam.zoom) * (0.5 + k * 3.2);
      ctx.globalAlpha = (1 - k) * 0.8;
      ctx.strokeStyle = 'hsla(' + e.hue + ',90%,72%,1)';
      ctx.lineWidth = 2.2 * (1 - k) + 0.4;
      ctx.beginPath(); ctx.arc(w2sX(e.x), w2sY(e.y), sr, 0, 6.2832); ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  // 拖掷预览 / 黑洞 / 双指触控
  const drag = { mode: null, sx: 0, sy: 0, wx: 0, wy: 0, ghost: null };
  const pointers = new Map();   // 触屏多点：pointerId -> {x,y}
  let pinch = null;             // {d, cx, cy} 双指间距与中点（屏幕坐标）

  function removeGhost() {
    if (!drag.ghost) return;
    effects.push({ x: drag.ghost.x, y: drag.ghost.y, hue: 265, t: 0, dur: 0.7, kind: 'ring' });
    drag.ghost.alive = false;
    U.bodies = U.bodies.filter(b => b.alive);
    U._acc = null;
    drag.ghost = null;
    snapshotEnergy(); // 黑洞离场,基线回到「无洞」口径
  }

  function drawDragOverlay() {
    if (drag.mode !== 'launch') return;
    const x0 = w2sX(drag.wx), y0 = w2sY(drag.wy);
    const x1 = drag.sx, y1 = drag.sy;
    ctx.strokeStyle = 'rgba(126,232,250,0.8)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 5]);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.setLineDash([]);
    // 速度方向箭头
    const ang = Math.atan2(y1 - y0, x1 - x0);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 - 10 * Math.cos(ang - 0.4), y1 - 10 * Math.sin(ang - 0.4));
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 - 10 * Math.cos(ang + 0.4), y1 - 10 * Math.sin(ang + 0.4));
    ctx.stroke();
    // 起点预览字
    const ch = currentBrushChar();
    ctx.font = '600 18px ' + FONT;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'hsla(' + C.hueOfChar(ch) + ',85%,72%,0.95)';
    ctx.fillText(ch, x0, y0);
  }

  function drawGhost() {
    if (!drag.ghost) return;
    const b = drag.ghost;
    const sx = w2sX(b.x), sy = w2sY(b.y);
    const R = Math.max(14, C.bodyRadius(U, b) * cam.zoom);
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(glowSprite(265), sx - R * 3, sy - R * 3, R * 6, R * 6);
    ctx.globalCompositeOperation = 'source-over';
    const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, R);
    g.addColorStop(0, '#000');
    g.addColorStop(0.75, '#0a0618');
    g.addColorStop(1, 'rgba(120,80,220,0.9)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(sx, sy, R, 0, 6.2832); ctx.fill();
  }

  /* ---------------- 主循环 ---------------- */

  let lastFrame = performance.now();
  let fps = 60;
  let stepBudget = MAX_STEPS_PER_FRAME; // FPS 治理器:物理超预算时收缩的动态步数上限
  let stepAccum = 0;                    // 分数步进累加器:低速下也能均匀推进(0.1× 不再三帧一跳)

  function frame(now) {
    const frameDt = Math.min(0.05, (now - lastFrame) / 1000) || 0.016;
    lastFrame = now;
    fps = fps * 0.95 + (1 / Math.max(frameDt, 1e-4)) * 0.05;

    let stepped = 0;
    if (!paused && U.bodies.length) {
      stepAccum += simSpeed * frameDt / DT;
      let steps = Math.floor(stepAccum);
      stepAccum -= steps;
      if (steps > MAX_STEPS_PER_FRAME) { steps = MAX_STEPS_PER_FRAME; stepAccum = 0; }
      steps = Math.min(steps, stepBudget);
      // 注意:超预算的步数在这里被舍弃而非记账——过载时模拟优雅变慢(时间膨胀),
      // 而不是积累债务后爆发式补课。数值验证过,这是有界且平滑的正确语义。
      const t0 = performance.now();
      for (let i = 0; i < steps; i++) C.step(U, DT);
      const cost = performance.now() - t0;
      stepped = steps;
      if (stepped > 0 && U._duel && D.tick(U)) {
        $('tgMerge').checked = true;
        toast('两团撞上了——合体开启');
      }
      simStepsTotal += steps;
      // 治理器:物理目标 ≤8ms/帧。超支收缩(快降),富余缓慢恢复,3–8ms 死区防振荡。
      if (cost > 8) stepBudget = Math.max(4, Math.floor(stepBudget * 0.7));
      else if (cost < 3 && stepBudget < MAX_STEPS_PER_FRAME) {
        stepBudget = Math.min(MAX_STEPS_PER_FRAME, Math.ceil(stepBudget * 1.15) + 1);
      }
    }

    // 拖尾采样：每帧一次（暂停不采样）。
    // 摊销压缩替代逐帧 shift():只在超出拖尾长度 25% 时一次性裁剪,避免 O(n) 逐帧开销
    if (stepped > 0 && trailLen > 0) {
      const cap = trailLen + (trailLen >> 2) + 8;
      for (const b of U.bodies) {
        if (drag.ghost && b === drag.ghost) continue;
        if (!b._hist) b._hist = [];
        b._hist.push([b.x, b.y]);
        if (b._hist.length > cap) b._hist.splice(0, b._hist.length - trailLen);
      }
    }

    updateCamera(frameDt);
    render(frameDt, now / 1000);
    updateHUD(now);
    requestAnimationFrame(frame);
  }

  function updateCamera(dt) {
    const follow = followId && U.bodies.find(b => b.id === followId);
    if (follow) {
      cam.cx += (follow.x - cam.cx) * Math.min(1, dt * 8);
      cam.cy += (follow.y - cam.cy) * Math.min(1, dt * 8);
      camTarget = null;
    } else if (camTarget) {
      const k = Math.min(1, dt * 6);
      cam.cx += (camTarget.cx - cam.cx) * k;
      cam.cy += (camTarget.cy - cam.cy) * k;
      cam.zoom = Math.exp(Math.log(cam.zoom) + (Math.log(camTarget.zoom) - Math.log(cam.zoom)) * k);
      if (Math.abs(camTarget.cx - cam.cx) < 1e-3 && Math.abs(camTarget.zoom - cam.zoom) < 1e-3) camTarget = null;
    }
  }

  function render(dtFrame, tSec) {
    ctx.fillStyle = '#04060e';
    ctx.fillRect(0, 0, W, H);
    drawStars(tSec);
    drawTrails();
    drawBodies();
    drawEffects(dtFrame);
    drawGhost();
    drawDragOverlay();
  }

  /* ---------------- 视野控制 ---------------- */

  function fitView() {
    const bs = U.bodies;
    if (!bs.length) { camTarget = { cx: 0, cy: 0, zoom: Math.min(W, H) / 8 }; return; }
    let minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;
    for (const b of bs) {
      if (b.escaped) continue;
      const r = C.bodyRadius(U, b);
      if (b.x - r < minx) minx = b.x - r; if (b.x + r > maxx) maxx = b.x + r;
      if (b.y - r < miny) miny = b.y - r; if (b.y + r > maxy) maxy = b.y + r;
    }
    if (minx > maxx) { minx = -1; maxx = 1; miny = -1; maxy = 1; }
    const spanX = maxx - minx, spanY = maxy - miny;
    const pad = Math.max(spanX, spanY) * 0.16 + 0.8;
    camTarget = {
      cx: (minx + maxx) / 2, cy: (miny + maxy) / 2,
      zoom: Math.min(W, H) / (Math.max(spanX, spanY) + 2 * pad),
    };
    camTarget.zoom = Math.max(8, Math.min(600, camTarget.zoom));
  }

  function zoomAt(sx, sy, factor) {
    const wx = s2wX(sx), wy = s2wY(sy);
    cam.zoom = Math.max(6, Math.min(900, cam.zoom * factor));
    // 保持光标下的世界点不动
    cam.cx = wx - (sx - W / 2) / cam.zoom;
    cam.cy = wy - (sy - H / 2) / cam.zoom;
    camTarget = null;
  }

  /* ---------------- 交互 ---------------- */

  function currentBrushChar() {
    const chars = Array.from($('phrase').value.replace(/\s/g, ''));
    return chars.length ? chars[chars.length - 1]
      : C.CHAR_POOL[(Math.random() * C.CHAR_POOL.length) | 0];
  }

  function bodyAt(sx, sy) {
    let best = null, bestD = 1e9;
    for (const b of U.bodies) {
      const d = Math.hypot(w2sX(b.x) - sx, w2sY(b.y) - sy);
      const hit = Math.max(14, C.bodyRadius(U, b) * cam.zoom * 1.6);
      if (d < hit && d < bestD) { best = b; bestD = d; }
    }
    return best;
  }

  canvas.addEventListener('contextmenu', e => e.preventDefault());

  canvas.addEventListener('pointerdown', e => {
    ensureAudio();
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // 第二根手指落下 → 进入双指缩放/平移，放弃进行中的单指操作
    if (pointers.size === 2) {
      removeGhost();
      drag.mode = 'pinch';
      const pts = [...pointers.values()];
      pinch = {
        d: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
        cx: (pts[0].x + pts[1].x) / 2,
        cy: (pts[0].y + pts[1].y) / 2,
      };
      return;
    }

    const wx = s2wX(e.clientX), wy = s2wY(e.clientY);

    if (e.button === 2 || e.button === 1) {
      drag.mode = 'pan'; drag.sx = e.clientX; drag.sy = e.clientY;
      return;
    }
    if (e.shiftKey) {
      if (C.countAlive(U) >= MAX_BODIES) { toast('宇宙已满员（' + MAX_BODIES + ' 颗字）'); return; }
      const ghost = C.addBody(U, {
        x: wx, y: wy, m: 42, char: '洞', hue: 265, vx: 0, vy: 0,
      });
      ghost.eat = 5; ghost._ghost = true;
      drag.mode = 'blackhole'; drag.ghost = ghost;
      snapshotEnergy(); // 黑洞改变系统能量口径,基线随之校准
      sfxPluck(20, '洞');
      return;
    }
    drag.mode = 'launch';
    drag.sx = e.clientX; drag.sy = e.clientY;
    drag.wx = wx; drag.wy = wy;
  });

  canvas.addEventListener('pointermove', e => {
    const pt = pointers.get(e.pointerId);
    if (pt) { pt.x = e.clientX; pt.y = e.clientY; }

    if (drag.mode === 'pinch' && pointers.size >= 2) {
      const pts = [...pointers.values()];
      const nd = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const ncx = (pts[0].x + pts[1].x) / 2, ncy = (pts[0].y + pts[1].y) / 2;
      if (pinch && pinch.d > 0) zoomAt(pinch.cx, pinch.cy, nd / pinch.d);
      cam.cx -= (ncx - pinch.cx) / cam.zoom;
      cam.cy -= (ncy - pinch.cy) / cam.zoom;
      camTarget = null;
      pinch = { d: nd, cx: ncx, cy: ncy };
      return;
    }
    if (!drag.mode) return;
    if (drag.mode === 'pan') {
      cam.cx -= (e.clientX - drag.sx) / cam.zoom;
      cam.cy -= (e.clientY - drag.sy) / cam.zoom;
      drag.sx = e.clientX; drag.sy = e.clientY;
      camTarget = null; followId = null;
    } else if (drag.mode === 'blackhole') {
      if (drag.ghost) {
        drag.ghost.x = s2wX(e.clientX); drag.ghost.y = s2wY(e.clientY);
        drag.ghost.vx = 0; drag.ghost.vy = 0;
      }
    }
  });

  function endPointer(e) {
    pointers.delete(e.pointerId);
    if (drag.mode === 'pinch') {
      if (pointers.size < 2) { drag.mode = null; pinch = null; }
      return;
    }
    if (drag.mode === 'launch') {
      const wdx = s2wX(e.clientX) - drag.wx, wdy = s2wY(e.clientY) - drag.wy;
      const dist = Math.hypot(wdx, wdy);
      if (dist * cam.zoom < 6) {
        // 视为点击：选中 / 取消
        const hit = bodyAt(e.clientX, e.clientY);
        selectedId = hit ? hit.id : null;
      } else if (C.countAlive(U) >= MAX_BODIES) {
        toast('宇宙已满员（' + MAX_BODIES + ' 颗字），先送走一些吧');
      } else {
        const ch = currentBrushChar();
        const b = C.addBody(U, {
          x: drag.wx, y: drag.wy,
          vx: wdx * 0.55, vy: wdy * 0.55,
          m: 0.7 + Math.random() * 0.9, char: ch,
        });
        snapshotEnergy();
        sfxPluck(b.m, ch);
      }
    } else if (drag.mode === 'blackhole') {
      removeGhost();
    }
    drag.mode = null;
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  canvas.addEventListener('dblclick', e => {
    const hit = bodyAt(e.clientX, e.clientY);
    if (hit) {
      followId = followId === hit.id ? null : hit.id;
      toast(followId ? '正在跟随「' + hit.char + '」（再双击或按 F 取消）' : '取消跟随');
    }
  });

  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    zoomAt(e.clientX, e.clientY, Math.pow(1.0015, -e.deltaY));
  }, { passive: false });

  window.addEventListener('keydown', e => {
    if (e.target && e.target.tagName === 'INPUT') {
      if (e.key === 'Enter') throwPhrase();
      return;
    }
    if (e.code === 'Space') { e.preventDefault(); togglePause(); }
    else if (e.key === 'r' || e.key === 'R') fitView();
    else if (e.key === 'f' || e.key === 'F') {
      const sel = U.bodies.find(b => b.id === selectedId);
      if (sel) { followId = followId === sel.id ? null : sel.id; }
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      const sel = U.bodies.find(b => b.id === selectedId);
      if (sel) { sel.alive = false; U.bodies = U.bodies.filter(b => b.alive); U._acc = null; selectedId = null; snapshotEnergy(); }
    } else if (e.key === 'Escape') {
      $('modal').classList.add('hidden');
      followId = null;
    }
  });

  /* ---------------- 掷句 ---------------- */

  function throwPhrase() {
    const raw = $('phrase').value.trim();
    if (!raw) { toast('先写一句话，再掷进来'); return; }
    const text = Array.from(raw).slice(0, 60).join('');
    const need = Array.from(text).filter(c => c.trim()).length;
    if (C.countAlive(U) + need > MAX_BODIES) {
      toast('宇宙最多容纳 ' + MAX_BODIES + ' 颗字（引力是 O(n²) 的），先送走一些吧');
      return;
    }
    // 瞄准系统质心；速度以当地逃逸速度为标尺（55%–85%）：
    // 大概率被俘获开始绕行，偶尔仍挣脱——命运保留悬念
    const com = C.systemCOM(U);
    const hasMass = com.m > 0.05;
    const tx = hasMass ? com.x : cam.cx;
    const ty = hasMass ? com.y : cam.cy;
    const startDist = viewSpan() * 0.62 + 3.5;
    const vEsc = Math.sqrt(2 * U.G * Math.max(com.m, 0.02) / Math.max(startDist, 0.5));
    const speed = Math.min(2.6, Math.max(0.55, vEsc * (0.55 + U._rng() * 0.3)));
    C.phraseComet(U, text, {
      span: viewSpan(),
      targetX: tx, targetY: ty, startDist,
      angle: U._rng() * Math.PI * 2,
      speed: speed,
    });
    U._phrases.push(text);
    if (U._phrases.length > 6) U._phrases.shift();
    snapshotEnergy();
    toast('「' + (text.length > 12 ? text.slice(0, 12) + '…' : text) + '」已掷入宇宙（' + need + ' 颗字）');
    sfxWhoosh();
  }

  $('throwBtn').addEventListener('click', throwPhrase);

  /* ---------------- 双句 / 三句对撞 ---------------- */
  $('duelBtn').addEventListener('click', () => {
    const a = $('phrase').value.trim(), b = $('phraseB').value.trim(), c = $('phraseC').value.trim();
    if (!a || !b) { toast('两句话都写上，再点对撞'); return; }
    newUniverse((Date.now() ^ (Math.random() * 0xffffffff)) >>> 0);
    if (c) D.throwDuel(U, Array.from(a).slice(0, 40).join(''), Array.from(b).slice(0, 40).join(''), Array.from(c).slice(0, 40).join(''));
    else D.throwDuel(U, Array.from(a).slice(0, 40).join(''), Array.from(b).slice(0, 40).join(''));
    snapshotEnergy();
    camTarget = { cx: U.view.cx, cy: U.view.cy, zoom: Math.min(W, H) / U.view.span };
    $('tgMerge').checked = false;
    toast(c ? '三团字星三向对撞——撞上那一刻，合体开启' : '两团字星相向而行——撞上那一刻，合体开启');
    sfxWhoosh();
  });
  $('clearBtn').addEventListener('click', () => {
    newUniverse((Date.now() ^ (Math.random() * 0xffffffff)) >>> 0);
    snapshotEnergy();
    camTarget = { cx: 0, cy: 0, zoom: Math.min(W, H) / 8 };
    toast('宇宙已清空，万物归零');
  });

  document.querySelectorAll('.chip[data-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      loadPreset(btn.dataset.preset);
      toast('预设：' + PRESETS[btn.dataset.preset].label +
        (btn.dataset.preset === 'figure8' ? '（已自动关闭合体，保编舞纯净）' : ''));
    });
  });

  /* ---------------- 面板控件 ---------------- */

  function togglePause() {
    paused = !paused;
    $('pauseBtn').textContent = paused ? '▶ 播放' : '⏸ 暂停';
  }
  $('pauseBtn').addEventListener('click', togglePause);
  $('fateBtn').addEventListener('click', openFate);
  $('shotBtn').addEventListener('click', () => {
    const a = document.createElement('a');
    a.download = '字宙-' + C.universeId(U) + '-' + Math.round(U.t * 10) / 10 + '亿年.png';
    a.href = canvas.toDataURL('image/png');
    a.click();
    toast('截图已保存');
  });
  $('shareBtn').addEventListener('click', () => {
    // 分享的是完整的的故事:宇宙种子 + 预设 + 你掷进去的话
    const phrases = (U._phrases || []).slice(-3);
    const textPart = phrases.length ? '&text=' + encodeURIComponent(phrases.join(' ')) : '';
    const url = location.href.split('?')[0] + '?seed=' + U.seed + '&preset=' + currentPreset + textPart;
    const done = () => toast('宇宙链接已复制——同种子、同句话，重现同一段故事');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done, () => { promptShare(url); done(); });
    } else { promptShare(url); done(); }
  });
  function promptShare(url) {
    const ta = document.createElement('textarea');
    ta.value = url; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (_) { /* 忽略 */ }
    document.body.removeChild(ta);
  }

  $('speed').addEventListener('input', e => {
    simSpeed = parseFloat(e.target.value);
    $('speedV').textContent = simSpeed.toFixed(1) + '×';
  });
  $('grav').addEventListener('input', e => {
    U.G = parseFloat(e.target.value);
    $('gravV').textContent = U.G.toFixed(2);
    snapshotEnergy();
  });
  $('trailLen').addEventListener('input', e => {
    trailLen = parseInt(e.target.value, 10);
    $('trailLenV').textContent = String(trailLen);
  });
  $('tgMerge').addEventListener('change', e => {
    U.mergeEnabled = e.target.checked;
    toast(e.target.checked ? '碰撞合体：开' : '碰撞合体：关（字只会擦肩）');
  });

  /* ---------------- P14 游乐场（档位化三参数，只影响当前这一局） ---------------- */

  let pgTrail = 'mid'; // 拖尾档位：short / mid / long

  /* 游乐场 → 主控制台：把同一份参数同步显示到原滑杆（范围均覆盖 0.5–2 与三档拖尾） */
  function pgSyncMain() {
    $('grav').value = String(U.G);
    $('gravV').textContent = U.G.toFixed(2);
    $('speed').value = String(simSpeed);
    $('speedV').textContent = simSpeed.toFixed(1) + '×';
    $('trailLen').value = String(trailLen);
    $('trailLenV').textContent = String(trailLen);
  }
  /* 游乐场滑杆/档位按钮 → 当前真值；mode 省略时由 trailLen 反推档名 */
  function pgSyncUI(mode) {
    pgTrail = mode || (trailLen === PG.parseTrail('short') ? 'short' : trailLen === PG.parseTrail('long') ? 'long' : 'mid');
    $('pgGrav').value = String(U.G);
    $('pgGravV').textContent = U.G.toFixed(2);
    $('pgSpeed').value = String(simSpeed);
    $('pgSpeedV').textContent = simSpeed.toFixed(1) + '×';
    document.querySelectorAll('#playground .pg-trail-btns button').forEach(b =>
      b.classList.toggle('on', b.dataset.trail === pgTrail));
  }
  $('pgGrav').addEventListener('input', e => {
    const p = PG.playgroundParams(parseFloat(e.target.value), simSpeed, pgTrail);
    U.G = p.G;
    snapshotEnergy(); // 改 G 后能量基线校准（与原引力滑杆同一语义）
    pgSyncMain(); pgSyncUI();
  });
  $('pgSpeed').addEventListener('input', e => {
    const p = PG.playgroundParams(U.G, parseFloat(e.target.value), pgTrail);
    simSpeed = p.speed;
    pgSyncMain(); pgSyncUI();
  });
  document.querySelectorAll('#playground .pg-trail-btns button').forEach(b => {
    b.addEventListener('click', () => {
      trailLen = PG.parseTrail(b.dataset.trail);
      pgSyncMain(); pgSyncUI(b.dataset.trail);
    });
  });
  $('pgReset').addEventListener('click', () => {
    const p = PG.playgroundParams(1, 1, 'mid');
    U.G = p.G; simSpeed = p.speed; trailLen = p.trailLen;
    snapshotEnergy();
    pgSyncMain(); pgSyncUI('mid');
    toast('游乐场已复位：G 1.00 · 流速 1.0× · 拖尾 中');
  });

  /* ---------------- HUD ---------------- */

  let hudTimer = 0;
  function updateHUD(now) {
    if (now - hudTimer < 200) return;
    hudTimer = now;
    $('hAge').textContent = '宇宙年龄 ' + U.t.toFixed(1) + ' 亿年';
    $('hBodies').textContent = U.bodies.length;
    $('hMerges').textContent = U.stats.merges;
    let clusters = '—';
    if (U.bodies.length && U.bodies.length <= 400) clusters = C.clusterify(U).length;
    $('hClusters').textContent = clusters;
    const E = C.totalEnergy(U);
    $('hEnergy').textContent = E0 !== 0 ? (Math.abs((E - E0) / E0) * 100).toFixed(3) + '%' : '—';
    const P = C.momentum(U);
    $('hMom').textContent = Math.hypot(P.x, P.y).toFixed(3);
    $('hFps').textContent = Math.round(fps) + ' FPS';
    const sel = U.bodies.find(b => b.id === selectedId);
    $('hSel').textContent = sel
      ? '选中「' + sel.char + '」 m=' + sel.m.toFixed(1) + (followId === sel.id ? ' · 跟随中' : '')
      : (followId ? '跟随中' : '');
  }

  /* ---------------- 音频 ---------------- */

  function ensureAudio() {
    if (audio.ctx) {
      if (audio.ctx.state === 'suspended') audio.ctx.resume();
      return;
    }
    try {
      audio.ctx = new (window.AudioContext || window.webkitAudioContext)();
      audio.master = audio.ctx.createGain();
      audio.master.gain.value = 0.14;
      audio.master.connect(audio.ctx.destination);
    } catch (_) { audio.ctx = null; }
  }

  const PENTA = [261.63, 293.66, 329.63, 392.0, 440.0]; // C 大调五声音阶

  function sfxPluck(mass, ch) {
    if (!audio.ctx || !$('tgSound').checked || audio.voices > 10) return;
    const code = ch ? (ch.codePointAt(0) || 0) : 0;
    let freq = PENTA[code % PENTA.length];
    if (mass > 5) freq /= 2;
    if (mass > 20) freq /= 2;
    const t0 = audio.ctx.currentTime;
    const osc = audio.ctx.createOscillator();
    const g = audio.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(mass > 8 ? 0.9 : 0.55, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + (mass > 8 ? 0.9 : 0.45));
    osc.connect(g); g.connect(audio.master);
    osc.start(t0); osc.stop(t0 + 1);
    audio.voices++;
    osc.onended = () => audio.voices--;
    if (mass > 8) { // 大质量：加一记低音鼓点
      const o2 = audio.ctx.createOscillator();
      const g2 = audio.ctx.createGain();
      o2.type = 'sine'; o2.frequency.setValueAtTime(70, t0);
      o2.frequency.exponentialRampToValueAtTime(38, t0 + 0.3);
      g2.gain.setValueAtTime(0.8, t0);
      g2.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.35);
      o2.connect(g2); g2.connect(audio.master);
      o2.start(t0); o2.stop(t0 + 0.4);
    }
  }

  function sfxWhoosh() {
    if (!audio.ctx || !$('tgSound').checked) return;
    const t0 = audio.ctx.currentTime;
    const len = 0.35, sr = audio.ctx.sampleRate;
    const buf = audio.ctx.createBuffer(1, sr * len, sr);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2);
    const src = audio.ctx.createBufferSource();
    src.buffer = buf;
    const f = audio.ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.setValueAtTime(500, t0);
    f.frequency.exponentialRampToValueAtTime(2200, t0 + len);
    f.Q.value = 1.2;
    const g = audio.ctx.createGain(); g.gain.value = 0.35;
    src.connect(f); f.connect(g); g.connect(audio.master);
    src.start(t0);
  }

  // 离场：一声下滑的轻叹（比合并的泛音轻得多）
  function sfxEscape(mass) {
    if (!audio.ctx || !$('tgSound').checked || audio.voices > 10) return;
    const t0 = audio.ctx.currentTime;
    const osc = audio.ctx.createOscillator();
    const g = audio.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(mass > 3 ? 494 : 698, t0); // B4 / F5
    osc.frequency.exponentialRampToValueAtTime(mass > 3 ? 247 : 349, t0 + 0.6);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.22, t0 + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.65);
    osc.connect(g); g.connect(audio.master);
    osc.start(t0); osc.stop(t0 + 0.7);
    audio.voices++;
    osc.onended = () => audio.voices--;
  }

  /* ---------------- 命运报告 & 命运卡 ---------------- */

  function wrapText(g, text, maxW) {
    const lines = [];
    let cur = '';
    for (const ch of text) {
      if (g.measureText(cur + ch).width > maxW) { lines.push(cur); cur = ch; }
      else cur += ch;
    }
    if (cur) lines.push(cur);
    return lines;
  }

  function rr(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  // 轨迹指纹：把当前宇宙里每颗字的行迹(拖尾历史)画进卡片背景。
  // 含已归档的离场字——它们走过的路也是这句话的一部分。
  // 以束缚体的包围盒取景，越界轨迹(离场字)由裁剪自然截断——每张卡独一无二
  function drawFingerprint(g, CW, CH) {
    const all = U.bodies.concat(U.archived || []);
    let minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9, any = false;
    for (const b of all) {
      const h = b._hist;
      if (!h || h.length < 2) continue;
      if (!b.escaped) {
        for (const p of h) {
          if (p[0] < minx) minx = p[0]; if (p[0] > maxx) maxx = p[0];
          if (p[1] < miny) miny = p[1]; if (p[1] > maxy) maxy = p[1];
          any = true;
        }
      }
    }
    if (!any) {
      for (const b of all) {
        const h = b._hist;
        if (!h) continue;
        for (const p of h) {
          if (p[0] < minx) minx = p[0]; if (p[0] > maxx) maxx = p[0];
          if (p[1] < miny) miny = p[1]; if (p[1] > maxy) maxy = p[1];
          any = true;
        }
      }
    }
    if (!any) return;
    const w = Math.max(1e-6, maxx - minx), h2 = Math.max(1e-6, maxy - miny);
    const s = Math.min((CW - 120) / w, (CH - 120) / h2);
    const ox = CW / 2 - s * (minx + maxx) / 2;
    const oy = CH / 2 - s * (miny + maxy) / 2;
    g.save();
    rr(g, 40, 40, CW - 80, CH - 80, 16);
    g.clip();
    g.lineWidth = 1.5;
    for (const b of all) {
      const h = b._hist;
      if (!h || h.length < 2) continue;
      g.strokeStyle = 'hsla(' + b.hue + ',75%,65%,0.19)';
      g.beginPath();
      g.moveTo(ox + h[0][0] * s, oy + h[0][1] * s);
      for (let i = 1; i < h.length; i++) g.lineTo(ox + h[i][0] * s, oy + h[i][1] * s);
      g.stroke();
    }
    g.restore();
  }

  function drawFateCard(f, cvArg) {
    const cv = cvArg || $('fateCard');
    const g = cv.getContext('2d');
    const CW = cv.width, CH = cv.height; // 900 x 1200
    const rng = C.mulberry32(U.seed ^ 0xc0ffee);

    // 背景
    const bg = g.createLinearGradient(0, 0, 0, CH);
    bg.addColorStop(0, '#0b1024'); bg.addColorStop(0.55, '#070a18'); bg.addColorStop(1, '#04060e');
    g.fillStyle = bg; g.fillRect(0, 0, CW, CH);
    const vig = g.createRadialGradient(CW / 2, CH * 0.42, 80, CW / 2, CH * 0.42, CW * 0.75);
    vig.addColorStop(0, 'rgba(30,42,84,0.25)'); vig.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = vig; g.fillRect(0, 0, CW, CH);

    // 星屑
    for (let i = 0; i < 150; i++) {
      g.globalAlpha = 0.08 + rng() * 0.4;
      g.fillStyle = '#dfe6f5';
      const s = rng() * 2 + 0.4;
      g.fillRect(rng() * CW, rng() * CH, s, s);
    }
    g.globalAlpha = 1;

    // 轨迹指纹（这句话走过的路）
    drawFingerprint(g, CW, CH);

    // 背景大字
    g.save();
    g.translate(CW * 0.82, CH * 0.8);
    g.rotate(-0.12);
    g.font = '600 640px ' + FONT;
    g.fillStyle = 'rgba(245,201,107,0.045)';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('宇', 0, 0);
    g.restore();

    // 金色边框
    g.strokeStyle = 'rgba(245,201,107,0.55)'; g.lineWidth = 2;
    rr(g, 26, 26, CW - 52, CH - 52, 18); g.stroke();
    g.strokeStyle = 'rgba(245,201,107,0.18)'; g.lineWidth = 1;
    rr(g, 34, 34, CW - 68, CH - 68, 14); g.stroke();

    g.textAlign = 'center';

    // 顶部
    g.fillStyle = 'rgba(245,201,107,0.75)';
    g.font = '300 22px ' + FONT;
    g.fillText('宇宙 #' + C.universeId(U) + ' · GLYPHVERSE', CW / 2, 108);

    g.font = '600 58px ' + FONT;
    g.fillStyle = '#f5c96b';
    g.shadowColor = 'rgba(245,201,107,0.5)'; g.shadowBlur = 26;
    g.fillText('宇 宙 命 运 卡', CW / 2, 190);
    g.shadowBlur = 0;

    g.strokeStyle = 'rgba(245,201,107,0.45)';
    g.beginPath(); g.moveTo(CW / 2 - 150, 232); g.lineTo(CW / 2 + 150, 232); g.stroke();

    // 结局大字
    g.font = '600 96px ' + FONT;
    g.fillStyle = '#ffffff';
    g.shadowColor = 'rgba(126,232,250,0.55)'; g.shadowBlur = 34;
    g.fillText(f.verdict.title, CW / 2, 340);
    g.shadowBlur = 0;

    // 诗句（自动换行）
    g.font = '300 27px ' + FONT;
    g.fillStyle = '#aab4c8';
    const lines = wrapText(g, f.verdict.line, 560);
    lines.forEach((ln, i) => g.fillText(ln, CW / 2, 425 + i * 44));

    // 掷入的话（这句话是卡片的主人）
    const phrases = (U._phrases || []).slice(-3);
    let gy = 560;
    if (phrases.length) {
      gy = 596;
      g.font = '300 16px ' + FONT;
      g.fillStyle = 'rgba(245,201,107,0.55)';
      g.fillText('掷 入 的 话', CW / 2, 506);
      g.font = '400 22px ' + FONT;
      g.fillStyle = 'rgba(232,237,247,0.88)';
      const pLines = wrapText(g, phrases.map(p => '「' + p + '」').join(' · '), 640).slice(0, 2);
      pLines.forEach((ln, i) => g.fillText(ln, CW / 2, 536 + i * 34));
    }

    // 统计块 2×3
    const stats = [
      ['初始字数', f.N0], ['现存字数', f.remaining],
      ['合并次数', f.merges], ['星团数', f.clusters.length],
      ['离场字数', f.escaped.length], ['宇宙年龄', f.age.toFixed(1) + ' 亿年'],
    ];
    const gx = CW / 2 - 300, rowH = 84, colW = 300;
    stats.forEach((s, i) => {
      const x = gx + (i % 2) * colW + colW / 2;
      const y = gy + Math.floor(i / 2) * rowH;
      g.font = '300 20px ' + FONT;
      g.fillStyle = '#7d879e';
      g.fillText(s[0], x, y);
      g.font = '500 36px ' + FONT;
      g.fillStyle = '#e8edf7';
      g.fillText(String(s[1]), x, y + 40);
    });

    const dividerY = gy + rowH * 3 + 12;
    g.strokeStyle = 'rgba(255,255,255,0.08)';
    g.beginPath(); g.moveTo(90, dividerY); g.lineTo(CW - 90, dividerY); g.stroke();

    // 幸存字榜
    const boardY = dividerY + 44;
    g.font = '300 22px ' + FONT;
    g.fillStyle = 'rgba(245,201,107,0.7)';
    g.fillText('幸 存 字 榜 · 按 质 量', CW / 2, boardY);

    const maxM = f.survivors.length ? f.survivors[0].m : 1;
    f.survivors.slice(0, 5).forEach((b, i) => {
      const y = boardY + 44 + i * 38;
      const bx = 210;
      g.textAlign = 'left';
      g.fillStyle = 'hsla(' + b.hue + ',85%,68%,1)';
      g.beginPath(); g.arc(bx, y - 8, 7, 0, 6.2832); g.fill();
      g.font = '500 28px ' + FONT;
      g.fillStyle = '#e8edf7';
      g.fillText(b.char, bx + 22, y);
      const barW = 300 * Math.max(0.04, b.m / maxM);
      g.fillStyle = 'hsla(' + b.hue + ',80%,60%,0.35)';
      g.fillRect(bx + 80, y - 16, barW, 14);
      g.font = '300 18px ' + FONT;
      g.fillStyle = '#7d879e';
      g.fillText('m = ' + b.m.toFixed(1), bx + 80 + barW + 14, y - 3);
      g.textAlign = 'center';
    });

    // 底部
    const date = new Date();
    const ds = date.getFullYear() + '.' + String(date.getMonth() + 1).padStart(2, '0') + '.' +
      String(date.getDate()).padStart(2, '0');
    g.font = '300 18px ' + FONT;
    g.fillStyle = '#7d879e';
    g.fillText('字宙 GLYPHVERSE · 把一句话扔进重力场', CW / 2, 1128);
    g.font = '300 14px ' + FONT;
    g.fillStyle = '#545e74';
    g.fillText(ds + ' · 本卡由 N 体引力模拟结算 · 纯本地生成', CW / 2, 1154);
  }

  /* ---------------- 对撞命运卡 ---------------- */
  function drawDuelCard(j, cvArg) {
    const cv = cvArg || $('fateCard');
    const g = cv.getContext('2d');
    const CW = cv.width, CH = cv.height; // 900 x 1200
    const f = j.fate;
    g.fillStyle = '#070a18'; g.fillRect(0, 0, CW, CH);
    drawFingerprint(g, CW, CH);
    g.strokeStyle = 'rgba(245,201,107,0.55)'; g.lineWidth = 2;
    rr(g, 26, 26, CW - 52, CH - 52, 18); g.stroke();
    g.strokeStyle = 'rgba(245,201,107,0.18)'; g.lineWidth = 1;
    rr(g, 34, 34, CW - 68, CH - 68, 14); g.stroke();
    g.textAlign = 'center';
    const three = j.texts.length === 3;
    g.font = '300 22px ' + FONT; g.fillStyle = 'rgba(245,201,107,0.75)';
    g.fillText('宇宙 #' + C.universeId(U) + ' · GLYPHVERSE', CW / 2, 108);
    g.font = '600 58px ' + FONT; g.fillStyle = '#f5c96b';
    g.shadowColor = 'rgba(245,201,107,0.5)'; g.shadowBlur = 26;
    g.fillText(three ? '三 句 对 撞' : '双 句 对 撞', CW / 2, 190);
    g.shadowBlur = 0;
    g.strokeStyle = 'rgba(245,201,107,0.45)';
    g.beginPath(); g.moveTo(CW / 2 - 150, 232); g.lineTo(CW / 2 + 150, 232); g.stroke();
    const colors = three ? ['#7ee8fa', '#f5c96b', '#f08fb5'] : ['#7ee8fa', '#f5c96b'];
    j.texts.forEach((t, i) => {
      const s = '「' + t + '」';
      const fs = Math.max(20, Math.min(44, Math.floor(700 / s.length)));
      g.font = (i === j.winner ? '600 ' : '300 ') + fs + 'px ' + FONT;
      g.fillStyle = colors[i];
      g.globalAlpha = i === j.winner ? 1 : 0.5;
      g.fillText(s, CW / 2, 300 + i * 52);
      g.globalAlpha = 1;
    });
    g.font = '600 96px ' + FONT; g.fillStyle = '#ffffff';
    g.shadowColor = 'rgba(126,232,250,0.55)'; g.shadowBlur = 34;
    g.fillText(f.verdict.title, CW / 2, 470);
    g.shadowBlur = 0;
    g.font = '300 27px ' + FONT; g.fillStyle = '#aab4c8';
    wrapText(g, f.verdict.line, 560).slice(0, 2).forEach((ln, i) => g.fillText(ln, CW / 2, 548 + i * 40));
    g.font = '300 24px ' + FONT; g.fillStyle = 'rgba(245,201,107,0.9)';
    g.fillText(D.DUEL_LINES[C.hash32(U.seed + ':duel') % D.DUEL_LINES.length], CW / 2, 636);
    const pct = v => isFinite(v) ? Math.round(v * 100) + '%' : '—';
    const mainAll = j.inMain[0] + j.inMain[1];
    const rows = [
      ['束缚结构', pct(mainAll > 0 ? j.inMain[0] / mainAll : NaN), pct(mainAll > 0 ? j.inMain[1] / mainAll : NaN)],
      ['留存', pct(j.keep[0]), pct(j.keep[1])],
      ['吞并', String(j.cross[0]), String(j.cross[1])],
    ];
    rows.forEach((r, i) => {
      const y = 692 + i * 52;
      const labX = three ? 250 : 330;
      const valXs = three ? [410, 570, 730] : [470, 650];
      const sepXs = three ? [490, 650] : [560];
      g.textAlign = 'right';
      g.font = '300 20px ' + FONT; g.fillStyle = '#7d879e';
      g.fillText(r[0], labX, y);
      valXs.forEach((x, s) => {
        const won = j.rowWin[i] === s;
        g.textAlign = 'center';
        g.font = (won ? '600 ' : '300 ') + '26px ' + FONT;
        g.fillStyle = won ? colors[s] : '#7d879e';
        g.fillText((won ? '● ' : '') + r[s + 1], x, y);
      });
      g.textAlign = 'center'; g.font = '300 18px ' + FONT; g.fillStyle = '#545e74';
      sepXs.forEach(x => g.fillText('∶', x, y - 2));
    });
    const stats = [
      ['现存字数', f.remaining], ['合并次数', f.merges],
      ['离场字数', f.escaped.length], ['宇宙年龄', f.age.toFixed(1) + ' 亿年'],
    ];
    g.strokeStyle = 'rgba(255,255,255,0.08)';
    g.beginPath(); g.moveTo(90, 828); g.lineTo(CW - 90, 828); g.stroke();
    stats.forEach((s, i) => {
      const x = CW / 2 + (i % 2 ? 150 : -150);
      const y = 874 + Math.floor(i / 2) * 68;
      g.font = '300 20px ' + FONT; g.fillStyle = '#7d879e';
      g.fillText(s[0], x, y);
      g.font = '500 36px ' + FONT; g.fillStyle = '#e8edf7';
      g.fillText(String(s[1]), x, y + 38);
    });
    g.strokeStyle = 'rgba(255,255,255,0.08)';
    g.beginPath(); g.moveTo(90, 1022); g.lineTo(CW - 90, 1022); g.stroke();
    g.font = '300 20px ' + FONT; g.fillStyle = 'rgba(245,201,107,0.7)';
    g.fillText('幸 存 字 榜 · 按 质 量', CW / 2, 1054);
    const maxM = f.survivors.length ? f.survivors[0].m : 1;
    f.survivors.slice(0, 2).forEach((b, i) => {
      const y = 1090 + i * 28;
      const bx = 210;
      g.textAlign = 'left';
      g.fillStyle = 'hsla(' + b.hue + ',85%,68%,1)';
      g.beginPath(); g.arc(bx, y - 8, 7, 0, 6.2832); g.fill();
      g.font = '500 24px ' + FONT; g.fillStyle = '#e8edf7';
      g.fillText(b.char, bx + 22, y);
      const barW = 300 * Math.max(0.04, b.m / maxM);
      g.fillStyle = 'hsla(' + b.hue + ',80%,60%,0.35)';
      g.fillRect(bx + 80, y - 15, barW, 12);
      g.font = '300 18px ' + FONT; g.fillStyle = '#7d879e';
      g.fillText('m = ' + b.m.toFixed(1), bx + 80 + barW + 14, y - 3);
      g.textAlign = 'center';
    });
    const date = new Date();
    const ds = date.getFullYear() + '.' + String(date.getMonth() + 1).padStart(2, '0') + '.' + String(date.getDate()).padStart(2, '0');
    g.font = '300 18px ' + FONT; g.fillStyle = '#7d879e';
    g.fillText(three ? '字宙 GLYPHVERSE · 三句对撞 · 三句话，同一个重力场' : '字宙 GLYPHVERSE · 双句对撞 · 两句话，同一个重力场', CW / 2, 1140);
    g.font = '300 14px ' + FONT; g.fillStyle = '#545e74';
    g.fillText(ds + ' · 本卡由 N 体引力模拟结算 · 纯本地生成', CW / 2, 1162);
  }

  function openFate() {
    if (!U.bodies.length) { toast('宇宙空无一字，先掷点什么进来'); return; }
    if (U._duel) {
      const j = D.judge(U);
      drawDuelCard(j);
      rememberCard({ kind: 'duel', texts: j.texts.slice(), seed: U.seed, verdict: j.fate.verdict.title, winner: j.texts[j.winner], date: new Date().toISOString().slice(0, 10) });
      $('modal').classList.remove('hidden');
      return;
    }
    const f = C.fate(U);
    drawFateCard(f);
    rememberCard({ kind: 'fate', texts: (U._phrases || []).slice(-3), seed: U.seed, verdict: f.verdict.title, winner: null, date: new Date().toISOString().slice(0, 10) });
    $('modal').classList.remove('hidden');
  }

  /* ---------------- 命运卡收藏册 ---------------- */
  const CARDS_KEY = 'glyphverse.cards.v1';
  function loadCards() {
    try { const o = JSON.parse(localStorage.getItem(CARDS_KEY) || '[]'); if (Array.isArray(o)) return o; } catch (_) { /* 损坏则重来 */ }
    return [];
  }
  function rememberCard(entry) {
    const cs = loadCards();
    const sig = JSON.stringify([entry.kind, entry.texts, entry.seed, entry.winner]);
    if (cs.some(c => JSON.stringify([c.kind, c.texts, c.seed, c.winner]) === sig)) return;
    cs.unshift(entry);
    if (cs.length > 24) cs.length = 24;   // 最多 24 张
    try { localStorage.setItem(CARDS_KEY, JSON.stringify(cs)); } catch (_) { /* 存不进就算了 */ }
    toast('已存入收藏册（' + cs.length + '/24）');
  }
  function renderAlbum() {
    const cs = loadCards();
    $('albumCount').textContent = cs.length + '/24';
    $('albumList').innerHTML = cs.length ? cs.map((c, i) =>
      '<div class="album-card" data-i="' + i + '" title="点击重放同一宇宙">' +
      '<div class="album-kind">' + (c.kind === 'duel' ? '对撞' : '命运') + '</div>' +
      '<div class="album-texts">' + c.texts.map(t => '「' + t + '」').join(' ') + '</div>' +
      '<div class="album-meta">' + (c.winner ? '胜者句「' + c.winner + '」 · ' : '') + c.verdict +
      ' · 种子 ' + c.seed + ' · ' + c.date + '</div>' +
      '</div>').join('')
      : '<p class="album-empty">收藏册还是空的——出一回命运卡，就会自动收进来。</p>';
  }
  function replayCard(c) {
    newUniverse(c.seed);
    if (c.kind === 'duel') {
      D.throwDuel.apply(null, [U].concat(c.texts));
      camTarget = { cx: U.view.cx, cy: U.view.cy, zoom: Math.min(W, H) / U.view.span };
      $('tgMerge').checked = false;
    } else {
      for (const t of c.texts) {
        C.phraseComet(U, t, { span: 8, targetX: 0, targetY: 0, startDist: 6, angle: U._rng() * Math.PI * 2, speed: 0.7 });
      }
      U._phrases = c.texts.slice();
      fitView();
    }
    snapshotEnergy();
    toast('重放宇宙——同种子、同句话' + (c.kind === 'duel' ? '，结局分毫不差' : ''));
  }
  $('albumBtn').addEventListener('click', () => { renderAlbum(); $('albumModal').classList.remove('hidden'); });
  $('albumClose').addEventListener('click', () => $('albumModal').classList.add('hidden'));
  $('albumModal').addEventListener('click', e => {
    if (e.target === $('albumModal')) $('albumModal').classList.add('hidden');
  });
  $('albumList').addEventListener('click', e => {
    const card = e.target.closest('.album-card');
    if (!card) return;
    const c = loadCards()[parseInt(card.dataset.i, 10)];
    if (!c) return;
    $('albumModal').classList.add('hidden');
    replayCard(c);
  });
  $('closeModal').addEventListener('click', () => $('modal').classList.add('hidden'));
  $('modal').addEventListener('click', e => {
    if (e.target === $('modal')) $('modal').classList.add('hidden');
  });
  $('saveCard').addEventListener('click', () => {
    const a = document.createElement('a');
    a.download = '字宙命运卡-' + C.universeId(U) + '.png';
    a.href = $('fateCard').toDataURL('image/png');
    a.click();
    toast('命运卡已保存');
  });

  /* ---------------- P14 长图导出（1080×1620，纯本地生成） ----------------
   * 复用命运卡绘制（含两句/三句话、胜者句），上下加题头与种子/日期署名带；
   * 卡面 900×1200 整体 1.2 倍缩放，比例不变。只下载，不上传任何服务器。 */
  function exportLongImage() {
    if (!U.bodies.length) { toast('宇宙空无一字，先掷点什么进来'); return; }
    const oc = document.createElement('canvas');
    oc.width = 900; oc.height = 1200;
    if (U._duel) drawDuelCard(D.judge(U), oc);
    else drawFateCard(C.fate(U), oc);
    const out = document.createElement('canvas');
    out.width = 1080; out.height = 1620;
    const g2 = out.getContext('2d');
    g2.fillStyle = '#04060e'; g2.fillRect(0, 0, out.width, out.height);
    g2.imageSmoothingEnabled = true; g2.imageSmoothingQuality = 'high';
    g2.drawImage(oc, 0, 100, 1080, 1440);
    g2.textAlign = 'center';
    g2.fillStyle = 'rgba(245,201,107,0.75)';
    g2.font = '300 30px ' + FONT;
    g2.fillText('宇 宙 长 图 · GLYPHVERSE', out.width / 2, 64);
    const d = new Date();
    const ds = d.getFullYear() + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' +
      String(d.getDate()).padStart(2, '0');
    g2.fillStyle = '#7d879e';
    g2.font = '300 22px ' + FONT;
    g2.fillText('种子 ' + U.seed + ' · ' + ds + ' · 同一种子，重现同一段故事', out.width / 2, 1584);
    const a = document.createElement('a');
    a.download = '字宙长图-' + C.universeId(U) + '.png';
    a.href = out.toDataURL('image/png');
    a.click();
    toast('长图已导出（1080×1620）');
  }
  $('longShotBtn').addEventListener('click', exportLongImage);

  /* ---------------- 测试钩子（E2E 用） ---------------- */

  window.__zizhou = {
    core: C,
    getUniverse: () => U,
    DT,
    loadPreset,
    throwPhrase,
    openFate,
    stepN(n, dt) { for (let i = 0; i < n; i++) C.step(U, dt || DT); return U.t; },
    setPaused(v) { paused = !!v; },
    isPaused: () => paused,
    budget: () => stepBudget,
    phrases: () => (U._phrases || []).slice(),
    setCam(cx, cy, zoom) {
      cam.cx = cx; cam.cy = cy; cam.zoom = zoom;
      camTarget = { cx, cy, zoom };
    },
    state() {
      return { t: U.t, n: U.bodies.length, merges: U.stats.merges, seed: U.seed, preset: currentPreset };
    },
    playground: () => ({ G: U.G, speed: simSpeed, trailLen: trailLen, trail: pgTrail }),
    exportLongImage,
    energy: () => C.totalEnergy(U),
  };

  /* ---------------- 启动 ---------------- */

  resize();
  const params = new URLSearchParams(location.search);
  const seedParam = params.get('seed');
  loadPreset(params.get('preset') || 'figure8', seedParam ? parseInt(seedParam, 10) : undefined);

  $('enterBtn').addEventListener('click', () => {
    ensureAudio();
    $('intro').classList.add('gone');
    // 带话的分享链接：入场后自动代掷那句被托付的话（同种子下完全可复现）
    const textParam = (params.get('text') || '').slice(0, 40);
    if (textParam.trim()) {
      $('phrase').value = textParam;
      throwPhrase();
      toast('有人把这句话托付给了这个宇宙 ✦', 3600);
    } else {
      setTimeout(() => toast('试试在左上角写一句话，掷进宇宙 ✦', 3600), 900);
    }
  });

  requestAnimationFrame(frame);
})();

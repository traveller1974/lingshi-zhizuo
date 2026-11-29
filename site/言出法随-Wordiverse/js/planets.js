/* ============================================================
 * 言出法随 · Wordiverse —— planets.js
 * 程序化行星纹理 / 行星环 / 恒星 / 星云 / 星野。
 * 纹理在经度方向用「圆采样」保证无缝回绕。
 * ============================================================ */
'use strict';

function hexToRgb(hex) {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}
function rgba(hex, a) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}
function mix(c1, c2, t) { // c 均为 [r,g,b]
  return [Math.round(lerp(c1[0], c2[0], t)), Math.round(lerp(c1[1], c2[1], t)), Math.round(lerp(c1[2], c2[2], t))];
}
function css(c) { return `rgb(${c[0]},${c[1]},${c[2]})`; }

/* 每种类型的调色带：value∈[0,1] → [r,g,b] */
const PALETTES = {
  lava: [[0, '#2a120a'], [0.42, '#4a1c0e'], [0.60, '#8a3414'], [0.78, '#d4681f'], [0.90, '#ffa045'], [1, '#ffdf9a']],
  rocky: [[0, '#26262e'], [0.40, '#45414c'], [0.60, '#6e675e'], [0.80, '#8f8579'], [1, '#cfc5b4']],
  desert: [[0, '#6e4223'], [0.50, '#a86c38'], [0.75, '#c98d4f'], [1, '#ecd0a0']],
  ocean: [[0, '#06203e'], [0.42, '#0c3a6e'], [0.55, '#1f6fa8'], [0.62, '#4f9fc8'], [0.66, '#a8dce8'], [0.72, '#dcead8'], [1, '#f6f8ee']],
  life: [[0, '#0a2e3e'], [0.34, '#0f5a4a'], [0.46, '#2e7a44'], [0.62, '#5fa854'], [0.76, '#9cc97a'], [0.90, '#d4e4a4'], [1, '#f2f6da']],
  gas: [[0, '#5a3a22'], [0.30, '#8a5c34'], [0.50, '#c09058'], [0.70, '#e0c090'], [0.88, '#f0e0c4'], [1, '#faf2e0']],
  icegiant: [[0, '#102a5e'], [0.50, '#1f4f96'], [0.70, '#3f7fc0'], [0.85, '#7fb8dc'], [1, '#d0f0fa']],
  ice: [[0, '#4e627c'], [0.40, '#8fa4bc'], [0.65, '#c8d8e8'], [0.85, '#eaf2fa'], [1, '#ffffff']],
};
function paletteFor(type) {
  return PALETTES[type].map(([p, hex]) => [p, hexToRgb(hex)]);
}
function samplePalette(pal, v) {
  v = clamp(v, 0, 1);
  for (let i = 1; i < pal.length; i++) {
    if (v <= pal[i][0]) {
      const [p0, c0] = pal[i - 1], [p1, c1] = pal[i];
      return mix(c0, c1, (v - p0) / Math.max(1e-6, p1 - p0));
    }
  }
  return pal[pal.length - 1][1];
}

/* ---------- 纹理生成（分片任务：每步填充若干行，不阻塞帧） ---------- */
const TEX_W = 448, TEX_H = 224;
const STEP_ROWS = 28;

/* 随机数消耗顺序与旧版逐字节一致，保证既有种子生成的宇宙不变 */
function createSurfaceJob(p, rng) {
  const W = TEX_W, H = TEX_H;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(W, H);
  const data = img.data;
  const seed = rng._state;
  const t = p.type;
  const pal = paletteFor(t);
  const fbmOct = t === 'gas' ? 5 : 4;
  const scaleU = rng.range(1.6, 3.4);      // 经度方向频率
  const scaleV = rng.range(2.2, 4.6);      // 纬度方向频率
  const landTh = rng.range(0.56, 0.66);    // 海洋/陆地分界
  const turb = t === 'gas' ? rng.range(0.05, 0.16) : 0;
  const bandFreq = rng.range(5, 11);
  const R = 6.5;                            // 圆采样半径
  const stormX = p._stormX, stormY = p._stormY;
  let y = 0, finished = false;

  function fillRows(rows) {
    const end = Math.min(H, y + rows);
    for (; y < end; y++) {
      const v = y / H;
      for (let x = 0; x < W; x++) {
        const u = (x / W) * Math.PI * 2;
        const cx = Math.cos(u) * R, cy = Math.sin(u) * R;
        let val, r, g, b;

        if (t === 'gas') {
          const warp = (_N.fbm(cx * 1.2, cy * 1.2 + v * scaleV, seed + 91, 4) - 0.5) * turb;
          const band = _N.fbm(v * bandFreq + warp * 3.0, 0.5, seed + 17, 4);
          val = clamp(band * 0.85 + _N.fbm(cx * scaleU, cy * scaleU + v * 6, seed + 55, 3) * 0.3, 0, 1);
          const c = samplePalette(pal, val);
          r = c[0]; g = c[1]; b = c[2];
          const sx = stormX * W, sy = stormY * H;
          const ddx = Math.min(Math.abs(x - sx), W - Math.abs(x - sx));
          const d = Math.hypot(ddx, (y - sy) * 2.2);
          if (d < 26) {
            const k = 1 - d / 26;
            const swirl = _N.noise2(u * 8, v * 30, seed + 7) * 0.3;
            const m = k * (0.55 + swirl);
            r = lerp(r, 250, m); g = lerp(g, 235, m * 0.9); b = lerp(b, 210, m * 0.8);
          }
        } else if (t === 'lava') {
          const ridge = _N.ridged(cx * scaleU * 0.9 + v * scaleV, cy * scaleU * 0.9, seed, 4);
          const base = _N.fbm(cx * scaleU, cy * scaleU + v * scaleV, seed + 3, 4);
          val = base * 0.55 + ridge * 0.75;
          const crack = Math.pow(clamp((ridge - 0.62) / 0.38, 0, 1), 1.6);
          const c = samplePalette(pal, val);
          r = lerp(c[0], 255, crack); g = lerp(c[1], 170, crack); b = lerp(c[2], 60, crack);
        } else if (t === 'ocean' || t === 'life') {
          const n = _N.fbm(cx * scaleU, cy * scaleU + v * scaleV, seed, fbmOct);
          if (n < landTh) {
            const depth = clamp((landTh - n) / landTh, 0, 1);
            const c = samplePalette(pal, depth * 0.45);
            r = c[0]; g = c[1]; b = c[2];
          } else {
            const c = samplePalette(pal, 0.5 + (n - landTh) / (1 - landTh) * 0.55);
            r = c[0]; g = c[1]; b = c[2];
          }
        } else {
          const n = _N.fbm(cx * scaleU, cy * scaleU + v * scaleV, seed, fbmOct);
          const c = samplePalette(pal, n);
          r = c[0]; g = c[1]; b = c[2];
        }

        if (t !== 'gas' && t !== 'icegiant' && t !== 'ice' && t !== 'lava') {
          const polar = clamp((Math.abs(v - 0.5) - 0.36) / 0.14, 0, 1);
          if (polar > 0) {
            const pn = _N.noise2(Math.round(cx * 3), Math.round(cy * 3) + y, seed + 71) * 0.4 + 0.6;
            const k = clamp(polar * pn * 1.4, 0, 1) * 0.9;
            r = lerp(r, 240, k); g = lerp(g, 244, k); b = lerp(b, 250, k);
          }
        }
        const i = (y * W + x) * 4;
        data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
      }
    }
    return y >= H;
  }

  function finish() {
    ctx.putImageData(img, 0, 0);
    /* 陨石坑（岩质 / 荒漠 / 冰封） */
    if (t === 'rocky' || t === 'desert' || t === 'ice') {
      const nCr = rng.int(8, 18);
      for (let i = 0; i < nCr; i++) {
        const cxp = rng.range(0, W), cyp = rng.range(H * 0.1, H * 0.9);
        const cr = rng.range(2.5, 9);
        for (const off of [0, -W, W]) {
          ctx.beginPath();
          ctx.ellipse(cxp + off, cyp, cr, cr * 0.8, rng.range(0, 3.14), 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(0,0,0,0.22)';
          ctx.fill();
          ctx.beginPath();
          ctx.ellipse(cxp + off - cr * 0.18, cyp - cr * 0.22, cr * 0.82, cr * 0.62, 0, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(255,255,255,0.25)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
    }
    /* 冰面裂纹 */
    if (t === 'ice' || t === 'icegiant') {
      ctx.strokeStyle = 'rgba(180,220,255,0.28)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 10; i++) {
        ctx.beginPath();
        let x0 = rng.range(0, W), y0 = rng.range(0, H);
        ctx.moveTo(x0, y0);
        for (let s = 0; s < 7; s++) {
          x0 += rng.range(-24, 24); y0 += rng.range(-9, 9);
          ctx.lineTo(x0, y0);
        }
        ctx.stroke();
      }
    }
  }

  return {
    canvas: cv,
    get done() { return finished; },
    step(rows) {
      if (finished) return true;
      if (y < H) {
        fillRows(rows || STEP_ROWS);
        if (y < H) return false;
      }
      finish();
      finished = true;
      return true;
    },
    runSync() { while (!this.step(224)); return cv; },
  };
}

function createCloudJob(p, rng) {
  const W = TEX_W, H = TEX_H;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(W, H);
  const data = img.data;
  const seed = rng._state;
  const R = 5.5, sU = rng.range(2.0, 3.6), sV = rng.range(3, 6);
  let y = 0, finished = false;

  function fillRows(rows) {
    const end = Math.min(H, y + rows);
    for (; y < end; y++) {
      const v = y / H;
      for (let x = 0; x < W; x++) {
        const u = (x / W) * Math.PI * 2;
        const cx = Math.cos(u) * R, cy = Math.sin(u) * R;
        const n = _N.fbm(cx * sU, cy * sU + v * sV, seed + 400, 4);
        const a = clamp((n - 0.55) / 0.45, 0, 1);
        const i = (y * W + x) * 4;
        data[i] = 255; data[i + 1] = 255; data[i + 2] = 255;
        data[i + 3] = Math.round(Math.pow(a, 1.4) * 190);
      }
    }
    return y >= H;
  }

  return {
    canvas: cv,
    get done() { return finished; },
    step(rows) {
      if (finished) return true;
      fillRows(rows || STEP_ROWS);
      if (y < H) return false;
      ctx.putImageData(img, 0, 0);
      finished = true;
      return true;
    },
    runSync() { while (!this.step(224)); return cv; },
  };
}

/* ---------- 行星绘制 ---------- */
/* rot∈[0,1)：经度偏移；starDir：星光来向（屏幕坐标系单位向量） */
function drawPlanetBody(ctx, p, x, y, R, rot, starDir, options) {
  options = options || {};
  const tex = p.texture;

  /* 纹理尚未凝结：画一颗半成品星胚 */
  if (!tex) {
    const pg = ctx.createRadialGradient(x - R * 0.3, y - R * 0.3, R * 0.1, x, y, R);
    pg.addColorStop(0, 'rgba(96,106,132,0.5)');
    pg.addColorStop(1, 'rgba(28,34,50,0.72)');
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.arc(x, y, R, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  const W = tex.width, H = tex.height;
  const dw = W * (2 * R / H);          // 保持纵横比时的显示宽度
  /* 目标位偏移滚动：两张全图拼接，保证圆面永远被完整覆盖 */
  const off = (((rot % 1) + 1) % 1) * dw;
  const x0 = x - dw / 2 - off;

  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, R, 0, Math.PI * 2);
  ctx.clip();

  ctx.drawImage(tex, x0, y - R, dw, 2 * R);
  ctx.drawImage(tex, x0 + dw, y - R, dw, 2 * R);

  /* 云层：不同速漂移 */
  if (p.cloudTex) {
    const coff = ((((rot * 1.45 + 0.3) % 1) + 1) % 1) * dw;
    ctx.globalAlpha = 0.85;
    ctx.drawImage(p.cloudTex, x - dw / 2 - coff, y - R, dw, 2 * R);
    ctx.drawImage(p.cloudTex, x - dw / 2 - coff + dw, y - R, dw, 2 * R);
    ctx.globalAlpha = 1;
  }

  /* 晨昏线：背光面压暗（保留可见度） */
  if (starDir) {
    const g = ctx.createLinearGradient(
      x - starDir.x * R, y - starDir.y * R,
      x + starDir.x * R, y + starDir.y * R);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.5, 'rgba(0,0,0,0)');
    g.addColorStop(0.72, 'rgba(0,0,0,0.10)');
    g.addColorStop(1, 'rgba(2,4,12,0.62)');
    ctx.fillStyle = g;
    ctx.fillRect(x - R, y - R, 2 * R, 2 * R);
  }
  /* 临边昏暗 */
  const lg = ctx.createRadialGradient(x, y, R * 0.55, x, y, R);
  lg.addColorStop(0, 'rgba(0,0,0,0)');
  lg.addColorStop(0.85, 'rgba(0,0,0,0.10)');
  lg.addColorStop(1, 'rgba(0,0,0,0.38)');
  ctx.fillStyle = lg;
  ctx.fillRect(x - R, y - R, 2 * R, 2 * R);

  /* 演化灼烧覆盖层 */
  if (options.burn > 0) {
    const bg = ctx.createRadialGradient(x, y, R * 0.2, x, y, R);
    bg.addColorStop(0, `rgba(40,10,4,${0.65 * options.burn})`);
    bg.addColorStop(1, `rgba(8,2,2,${0.92 * options.burn})`);
    ctx.fillStyle = bg;
    ctx.fillRect(x - R, y - R, 2 * R, 2 * R);
  }
  if (options.frost > 0) {
    const fg = ctx.createRadialGradient(x, y, 0, x, y, R);
    fg.addColorStop(0, `rgba(140,170,210,${0.25 * options.frost})`);
    fg.addColorStop(1, `rgba(30,40,60,${0.7 * options.frost})`);
    ctx.fillStyle = fg;
    ctx.fillRect(x - R, y - R, 2 * R, 2 * R);
  }
  ctx.restore();
}

function drawAtmosphere(ctx, p, x, y, R) {
  const col = p.def.atmo;
  const glow = ctx.createRadialGradient(x, y, R * 0.85, x, y, R * 1.45);
  glow.addColorStop(0, 'rgba(0,0,0,0)');
  glow.addColorStop(0.55, rgba(col, 0.10 + (p.atmoAlpha || 0) * 0.10));
  glow.addColorStop(0.8, rgba(col, 0.16 + (p.atmoAlpha || 0) * 0.14));
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, R * 1.5, 0, Math.PI * 2);
  ctx.fill();
}

/* half: 'back' | 'front' —— 以行星中心水平线切分，实现正确遮挡 */
function drawRing(ctx, p, x, y, R, half, alphaMul) {
  if (!p.ringBands) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(p.ringTilt);
  const outer = p.ringOuter * R;
  ctx.beginPath();
  if (half === 'back') ctx.rect(-outer * 1.2, -outer * 1.2, outer * 2.4, outer * 1.2);
  else ctx.rect(-outer * 1.2, 0, outer * 2.4, outer * 1.2);
  ctx.clip();
  for (const b of p.ringBands) {
    ctx.beginPath();
    ctx.ellipse(0, 0, b.r * R, b.r * R * p.ringSquash, 0, 0, Math.PI * 2);
    ctx.strokeStyle = rgba(p.ringColor, b.alpha * (half === 'back' ? 0.75 : 1) * (alphaMul || 1));
    ctx.lineWidth = b.w * R;
    ctx.stroke();
  }
  ctx.restore();
}

/* ---------- 恒星 ---------- */
/* t：全局时间（脉动用）；evo：{scaleMul, color} 由演化时间线驱动 */
function drawStar(ctx, star, x, y, R, t, evo) {
  evo = evo || {};
  const col = evo.color || star.color;
  const core = evo.core || '#ffffff';
  const pulse = 1 + Math.sin(t * 0.9) * 0.018 + Math.sin(t * 2.3 + 1.7) * 0.008;
  const RR = R * (evo.scaleMul || 1) * pulse;

  /* 外晕 */
  let g = ctx.createRadialGradient(x, y, 0, x, y, RR * 5.2);
  g.addColorStop(0, rgba(col, 0.55));
  g.addColorStop(0.18, rgba(col, 0.16));
  g.addColorStop(0.5, rgba(col, 0.05));
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, RR * 5.2, 0, Math.PI * 2); ctx.fill();

  /* 衍射光芒 */
  ctx.save();
  ctx.translate(x, y);
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 4; i++) {
    const ang = i * Math.PI / 2 + 0.4;
    const len = RR * (4.5 + Math.sin(t * 1.7 + i) * 0.7);
    const sg = ctx.createLinearGradient(0, 0, Math.cos(ang) * len, Math.sin(ang) * len);
    sg.addColorStop(0, rgba(col, 0.35));
    sg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.strokeStyle = sg;
    ctx.lineWidth = Math.max(1, RR * 0.05);
    ctx.beginPath(); ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(ang) * len, Math.sin(ang) * len);
    ctx.stroke();
  }
  ctx.restore();

  /* 本体 */
  g = ctx.createRadialGradient(x, y, 0, x, y, RR);
  g.addColorStop(0, core);
  g.addColorStop(0.55, col);
  g.addColorStop(0.92, rgba(col, 0.85));
  g.addColorStop(1, rgba(col, 0));
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, RR, 0, Math.PI * 2); ctx.fill();
}

/* ---------- 星云与星野（一次性生成） ---------- */
function makeNebula(rng, biasHue) {
  const S = 1024;
  const cv = document.createElement('canvas');
  cv.width = S; cv.height = S;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#04060e';
  ctx.fillRect(0, 0, S, S);
  const hueBase = biasHue != null ? biasHue : rng.range(0, 360);
  ctx.globalCompositeOperation = 'lighter';
  const nBlob = rng.int(4, 7);
  for (let i = 0; i < nBlob; i++) {
    const h = (hueBase + rng.range(-38, 38) + 360) % 360;
    const x = rng.range(S * 0.1, S * 0.9), y = rng.range(S * 0.1, S * 0.9);
    const r = rng.range(S * 0.16, S * 0.45);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const light = rng.range(42, 62), sat = rng.range(45, 75);
    g.addColorStop(0, `hsla(${h},${sat}%,${light}%,${rng.range(0.045, 0.09)})`);
    g.addColorStop(0.6, `hsla(${h},${sat}%,${light * 0.6}%,${rng.range(0.02, 0.045)})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  /* 尘埃丝缕：细长低透明度椭圆 */
  for (let i = 0; i < 26; i++) {
    const h = (hueBase + rng.range(-50, 50) + 360) % 360;
    ctx.save();
    ctx.translate(rng.range(0, S), rng.range(0, S));
    ctx.rotate(rng.range(0, Math.PI));
    ctx.scale(rng.range(3, 9), 1);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rng.range(30, 70));
    g.addColorStop(0, `hsla(${h},60%,60%,${rng.range(0.012, 0.03)})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, 60, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  ctx.globalCompositeOperation = 'source-over';
  return cv;
}

function makeStarfield(rng, n) {
  const stars = [];
  for (let i = 0; i < n; i++) {
    /* 取值顺序与旧版严格一致，保证既有种子生成的星野不变 */
    const x = rng.range(0, 1), y = rng.range(0, 1);
    const z = rng.range(0.15, 1);                  // 视差层
    const size = rng.chance(0.85) ? rng.range(0.5, 1.3) : rng.range(1.4, 2.4);
    const tw = rng.range(0, Math.PI * 2);          // 闪烁相位
    const tws = rng.range(0.5, 2.4);               // 闪烁速率
    const hue = rng.chance(0.82) ? '210' : rng.pick(['35', '0', '190', '280']);
    stars.push({
      x, y, z, size, tw, tws, hue,
      col: `hsl(${hue},70%,88%)`,                  // 预生成颜色串，避免每帧分配
    });
  }
  return stars;
}

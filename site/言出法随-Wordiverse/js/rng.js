/* ============================================================
 * 言出法随 · Wordiverse —— rng.js
 * 字符串 → 种子；确定性随机数；二维值噪声 / fBm。
 * 一切宇宙皆由种子确定：同一句话，永远生成同一个宇宙。
 * ============================================================ */
'use strict';

/* xmur3 字符串哈希：把任意 UTF-8 句子折叠成 32 位种子 */
function xmur3(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return function () {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}

/* mulberry32：快速、质量足够的 32 位 PRNG */
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* RNG 门面：在同一个种子流上提供常用取值方法 */
class RNG {
  constructor(seedStrOrNum) {
    if (typeof seedStrOrNum === 'string') {
      /* xmur3 本身返回 32 位整数序列 */
      this._stream = xmur3(seedStrOrNum);
    } else {
      /* mulberry32 返回 [0,1) 浮点，包装成 32 位整数流 */
      const f = mulberry32(seedStrOrNum >>> 0);
      this._stream = () => (f() * 4294967296) >>> 0;
    }
    this._state = this._stream();
    this.seedHex = ('00000000' + (this._state >>> 0).toString(16)).slice(-8);
  }
  /* 派生独立子流：名字/纹理/轨道互不干扰 */
  fork(label) {
    const s = xmur3(this._stream() + '|' + (label || ''))();
    return new RNG(s);
  }
  advance() { this._state = this._stream(); }
  range(a, b) { this.advance(); return a + (b - a) * mulberry32(this._state)(); }
  int(a, b) { return Math.floor(this.range(a, b + 1)); }
  pick(arr) { return arr[this.int(0, arr.length - 1)]; }
  chance(p) { return this.range(0, 1) < p; }
  shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
}

/* ---------- 二维值噪声（格点哈希 + 五次插值） ---------- */
const _N = {
  h2(x, y, seed) {
    let h = seed ^ Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  },
  smooth(t) { return t * t * t * (t * (t * 6 - 15) + 10); },
  noise2(x, y, seed) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = _N.smooth(xf), v = _N.smooth(yf);
    const a = _N.h2(xi, yi, seed), b = _N.h2(xi + 1, yi, seed);
    const c = _N.h2(xi, yi + 1, seed), d = _N.h2(xi + 1, yi + 1, seed);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  },
  /* 分形布朗运动：octaves 层叠加，返回 [0,1] */
  fbm(x, y, seed, octaves, lacunarity, gain) {
    octaves = octaves || 4; lacunarity = lacunarity || 2.0; gain = gain || 0.5;
    let amp = 0.5, freq = 1, sum = 0, norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * _N.noise2(x * freq, y * freq, seed + i * 1013);
      norm += amp; amp *= gain; freq *= lacunarity;
    }
    return sum / norm;
  },
  /* 山脊噪声：用于熔岩裂缝 / 冰面裂纹 */
  ridged(x, y, seed, octaves) {
    let amp = 0.5, freq = 1, sum = 0, norm = 0;
    for (let i = 0; i < octaves; i++) {
      const n = 1 - Math.abs(_N.noise2(x * freq, y * freq, seed + i * 733) * 2 - 1);
      sum += amp * n * n; norm += amp; amp *= 0.5; freq *= 2.1;
    }
    return sum / norm;
  }
};

function lerp(a, b, t) { return a + (b - a) * t; }
function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }

/* 在 [c1,c2] 间混色，hex → rgb 字符串 */
function mixHex(c1, c2, t) {
  const p = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const A = p(c1), B = p(c2);
  return `rgb(${Math.round(lerp(A[0], B[0], t))},${Math.round(lerp(A[1], B[1], t))},${Math.round(lerp(A[2], B[2], t))})`;
}

/* ============================================================
 * 字宙 · Glyphverse — 游乐场参数换算（P14）
 * 纯计算模块，不依赖 DOM；浏览器 <script> 与 Node require 均可加载。
 * 只做档位换算与钳制：不触碰物理内核默认值，不读不写任何存储。
 * ============================================================ */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GlyphPlayground = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* 拖尾档位：短 / 中 / 长（「中」= 渲染层出厂默认 80） */
  var TRAIL_PRESETS = { short: 20, mid: 80, long: 200 };

  /* 档名 → 拖尾长度；未知档名一律回落「中」（纯函数，同入同出） */
  function parseTrail(mode) {
    return TRAIL_PRESETS.hasOwnProperty(mode) ? TRAIL_PRESETS[mode] : TRAIL_PRESETS.mid;
  }

  /* 数值钳制：非法值回落默认，四舍五入到百分位，夹进 [lo, hi] */
  function clampPlay(v, def, lo, hi) {
    if (typeof v !== 'number' || !isFinite(v)) v = def;
    v = Math.round(v * 100) / 100;
    return Math.min(hi, Math.max(lo, v));
  }

  /* 游乐场三参数一次换算：G 与时间流速钳在 0.5–2（默认 1），拖尾按档位取整值 */
  function playgroundParams(g, speed, trailMode) {
    return {
      G: clampPlay(g, 1, 0.5, 2),
      speed: clampPlay(speed, 1, 0.5, 2),
      trailLen: parseTrail(trailMode),
    };
  }

  return { TRAIL_PRESETS, parseTrail, clampPlay, playgroundParams };
}));

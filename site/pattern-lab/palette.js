/* ============================================================
 * PatternLab 配色方案（P18）—— 纯函数模块
 * 浏览器 <script> 与 Node require 均可加载。
 * 只做「符号序号 → 颜色」的映射换算：不参与 WFC 生成、不改样例、
 * 不改模型与随机流——切换配色只换渲染颜色，同一种子同一结构。
 * ============================================================ */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PatternLabPalette = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* 五套预设配色（每套 6 色，按符号序号循环取用） */
  var PALETTES = {
    mo:       { name: '墨',   colors: ['#f5f2ea', '#8a8f98', '#3c414b', '#22252d', '#5c6470', '#14161c'] },
    qingci:   { name: '青瓷', colors: ['#eaf4f0', '#9fd8c6', '#5aa896', '#3b7d74', '#2a5a57', '#173431'] },
    zhusha:   { name: '朱砂', colors: ['#f7ede4', '#f2b09c', '#e2725b', '#c14b3a', '#8f2f28', '#5a1c1a'] },
    dailan:   { name: '黛蓝', colors: ['#e8edf6', '#9db4d6', '#5f7fb2', '#3f5f92', '#2c4470', '#182a48'] },
    nuanyang: { name: '暖阳', colors: ['#fdf6e3', '#f7d488', '#f2b04a', '#e08a3c', '#b5622e', '#7a3d1f'] },
  };

  /* 配色名 → 颜色数组（拷贝）；未知 key 返回 null（调用方回落样例原色） */
  function paletteColors(key) {
    return PALETTES.hasOwnProperty(key) ? PALETTES[key].colors.slice() : null;
  }

  /* 符号数 n → 每个符号的颜色；序号超出 6 循环取用。未知 key 同样返回 null */
  function mapPalette(key, n) {
    var cols = paletteColors(key);
    if (!cols) return null;
    var out = [];
    for (var i = 0; i < n; i++) out.push(cols[i % cols.length]);
    return out;
  }

  return { PALETTES: PALETTES, paletteColors: paletteColors, mapPalette: mapPalette };
}));

/* PatternLab · SVG 导出 —— 纯函数模块（不依赖 DOM；浏览器 <script> 与 Node require 均可加载）
 * 把 WFC 平铺网格转成 SVG：每格一个 <rect>，不转光栅图；未坍缩格只铺底色。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PatternLabSVG = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var BG = '#060a12';   // 与主画布底色一致

  /* spec: { W, H, cell?, symbolAt(c) => 符号下标（≥0）或 -1（未坍缩）, colors: [[r,g,b], ...] }
   * 返回以 <svg 开头、可直接在浏览器打开的字符串。 */
  function buildSvg(spec) {
    var W = spec.W, H = spec.H, cell = spec.cell || 12;
    var w = W * cell, h = H * cell;
    var parts = [];
    parts.push('<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h +
      '" viewBox="0 0 ' + w + ' ' + h + '" shape-rendering="crispEdges">');
    parts.push('<rect width="' + w + '" height="' + h + '" fill="' + BG + '"/>');
    for (var c = 0; c < W * H; c++) {
      var sym = spec.symbolAt(c);
      if (sym < 0 || !spec.colors[sym]) continue;
      var col = spec.colors[sym];
      var x = (c % W) * cell, y = ((c / W) | 0) * cell;
      parts.push('<rect x="' + x + '" y="' + y + '" width="' + cell + '" height="' + cell +
        '" fill="rgb(' + col[0] + ',' + col[1] + ',' + col[2] + ')"/>');
    }
    parts.push('</svg>');
    return parts.join('');
  }

  return { buildSvg: buildSvg, BG: BG };
}));

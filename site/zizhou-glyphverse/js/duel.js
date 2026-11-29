/* ============================================================
 * 字宙 · Glyphverse — 双句对撞
 * 纯计算模块，不依赖 DOM；浏览器 <script> 与 Node require 均可加载。
 * 依赖：js/core.js（物理内核）。本文件不改积分器与合体规则，只负责：
 *   1) 把两句话摆成相向而行的两团（复用 phraseComet）；
 *   2) 相遇前关合体、相遇一刻开合体；
 *   3) 结算：按束缚结构 / 留存 / 吞并三项，裁定唯一的「胜者句」。
 * ============================================================ */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.GlyphDuel = factory(root.GlyphCore);
}(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';

  const START_DIST = 7;        // 每团瞄准点距全场质心的出发距离
  const OFFSET_MAX = 1.2;      // 撞击参数：两团错位量，按种子在 0–1.2 间取值
  const CONTACT_DIST = 1.2;    // 两团最近的两个字近于此距离即「撞上」，合体开启
  const SPEED = [0.55, 0.85];  // 两团相对速度 = 互逃逸速度 × 此区间内的一个数

  // 胜者句题词（由宇宙种子挑选，可复现）
  const DUEL_LINES = [
    '引力做了裁决：这一句留到了最后。',
    '两句话迎面撞上，宇宙只肯记住一句。',
    '碰撞之后，这一句替那句继续活着。',
  ];

  // 把两句话（或三句话，传 textC 即三句对撞）摆成一个对撞宇宙。调用方须先建好空宇宙（并挂好 onMerge），再调用本函数。
  // 三句模式：出发位置三向 120° 分布；乙团色相转 120°，丙团色相再转 120°（共 240°）。
  function throwDuel(u, textA, textB, textC) {
    const rng = u._rng;
    const nA = Array.from(textA).filter(c => c.trim() !== '').length;
    const nB = Array.from(textB).filter(c => c.trim() !== '').length;
    const tri = typeof textC === 'string' && Array.from(textC).some(c => c.trim() !== '');
    const nC = tri ? Array.from(textC).filter(c => c.trim() !== '').length : 0;
    // 队长 = 字数 × 队距 0.55（与 phraseComet 的 gap 一致）。出发距离保证队首相隔足够；视野把各团队尾都收进来
    const hA = nA * 0.55 / 2, hB = nB * 0.55 / 2, hC = nC * 0.55 / 2;
    const dist = Math.max(START_DIST, 2 + (hA + hB + hC) / 2);
    const span = 2 * (dist + Math.max(hA, hB, hC)) + 3;
    const offset = rng() * OFFSET_MAX;
    const k = SPEED[0] + rng() * (SPEED[1] - SPEED[0]);

    // 速度按「各团互逃逸速度」的 k 倍标定，各团均摊。
    // 质量要入场后才精确，先按均质量 1.15 估，入场后按真实质量校正（v ∝ √M）。
    const mEst = (nA + nB + nC) * 1.15;
    const vEst = k * Math.sqrt(2 * u.G * mEst / (2 * dist)) / 2;
    const n0 = u.bodies.length;
    let sideA, sideB, sideC = null;
    if (!tri) {
      C.phraseComet(u, textA, { targetX: 0, targetY: offset / 2, startDist: dist, angle: 0, speed: vEst, span });
      const mid = u.bodies.length;
      C.phraseComet(u, textB, { targetX: 0, targetY: -offset / 2, startDist: dist, angle: Math.PI, speed: vEst, span });
      sideA = u.bodies.slice(n0, mid); sideB = u.bodies.slice(mid);
    } else {
      // 三向 120°：丙团的出发角与色相都在乙团之上再转 120°
      const angs = [0, 2 * Math.PI / 3, 4 * Math.PI / 3];
      const stag = [0.5, -0.5, 0.5];
      const marks = [];
      [textA, textB, textC].forEach((t, i) => {
        C.phraseComet(u, t, {
          targetX: Math.cos(angs[i] + Math.PI / 2) * offset * stag[i],
          targetY: Math.sin(angs[i] + Math.PI / 2) * offset * stag[i],
          startDist: dist, angle: angs[i], speed: vEst, span,
        });
        marks.push(u.bodies.length);
      });
      sideA = u.bodies.slice(n0, marks[0]);
      sideB = u.bodies.slice(marks[0], marks[1]);
      sideC = u.bodies.slice(marks[1], marks[2]);
    }

    let M = 0;
    for (const b of u.bodies) M += b.m;
    const fix = Math.sqrt(M / mEst);
    for (const b of u.bodies) { b.vx *= fix; b.vy *= fix; }
    for (const b of sideA) b.side = 0;
    // 乙句色相转半圈（三句时转 120°）：各团一眼可辨；合并后留下谁的颜色，就是谁吞了谁
    for (const b of sideB) { b.side = 1; b.hue = (b.hue + (tri ? 120 : 180)) % 360; }
    if (sideC) for (const b of sideC) { b.side = 2; b.hue = (b.hue + 240) % 360; }
    // 抹平质心漂移：各团质量不等时重的走得慢，总动量仍为零
    const com = C.systemCOM(u);
    for (const b of u.bodies) { b.vx -= com.vx; b.vy -= com.vy; }

    const sides = sideC ? [sideA, sideB, sideC] : [sideA, sideB];
    const m0 = sides.map(side => side.reduce((s, b) => s + b.m, 0));
    u._duel = { a: textA, b: textB, c: sideC ? textC : null, sideA, sideB, sideC, m0, crossWin: sides.map(() => 0), contact: null };
    const prev = u.onMerge;
    u.onMerge = function (big, small) {
      if (prev) prev(big, small);
      if (big.side !== undefined && small.side !== undefined && big.side !== small.side) u._duel.crossWin[big.side]++;
    };
    // 相遇前不合体：否则字队列半秒内就各自塌成一颗，撞不成团
    u.mergeEnabled = false;
    u.escapeRadius = Math.round(span * 1.2);
    u.view = { cx: 0, cy: 0, span };
    return u;
  }

  // 每帧调用一次。任意两团之间最近的两个字近于 CONTACT_DIST 即「撞上」：开启合体。返回「这一帧是否刚刚撞上」。
  function tick(u) {
    const d = u._duel;
    if (!d || d.contact !== null) return false;
    const sides = d.sideC ? [d.sideA, d.sideB, d.sideC] : [d.sideA, d.sideB];
    let best = Infinity;
    for (let i = 0; i < sides.length; i++) {
      for (let j = i + 1; j < sides.length; j++) {
        for (const a of sides[i]) {
          if (!a.alive) continue;
          for (const b of sides[j]) {
            if (!b.alive) continue;
            const r = Math.hypot(a.x - b.x, a.y - b.y);
            if (r < best) best = r;
          }
        }
      }
    }
    if (best > CONTACT_DIST) return false;
    d.contact = u.t;
    u.mergeEnabled = true;
    return true;
  }

  // 结算。三项各记一分（平则都不记）：束缚结构、留存、吞并。分高者胜；
  // 平分依次比 留存质量 → 离场数 → 种子哈希，保证有且只有一句胜出。双句、三句皆适用。
  function argmaxUnique(arr) {
    let best = -1, tie = false;
    for (let i = 0; i < arr.length; i++) {
      if (best === -1 || arr[i] > arr[best]) { best = i; tie = false; }
      else if (arr[i] === arr[best]) tie = true;
    }
    return tie ? -1 : best;
  }
  function argminUnique(arr) {
    let best = -1, tie = false;
    for (let i = 0; i < arr.length; i++) {
      if (best === -1 || arr[i] < arr[best]) { best = i; tie = false; }
      else if (arr[i] === arr[best]) tie = true;
    }
    return tie ? -1 : best;
  }
  function judge(u) {
    const d = u._duel;
    if (!d) return null;
    const texts = d.sideC ? [d.a, d.b, d.c] : [d.a, d.b];
    const n = d.m0.length;
    const f = C.fate(u);
    const mass = new Array(n).fill(0), escaped = new Array(n).fill(0), inMain = new Array(n).fill(0);
    for (const b of u.bodies) if (b.side >= 0 && b.side < n) mass[b.side] += b.m;
    for (const b of f.escaped) if (b.side >= 0 && b.side < n) escaped[b.side]++;
    const main = f.clusters.length ? f.clusters[0] : null;
    if (main) for (const b of main.bodies) if (b.side >= 0 && b.side < n) inMain[b.side] += b.m;
    const keep = d.m0.map((m, i) => (m > 0 ? mass[i] / m : 0));
    const cross = d.crossWin;
    // rowWin[i]：第 i 项记给谁（团队序号 / -1 平）
    const rowWin = [argmaxUnique(inMain), argmaxUnique(keep), argmaxUnique(cross)];
    const pts = new Array(n).fill(0);
    for (const w of rowWin) if (w >= 0) pts[w]++;
    let winner = argmaxUnique(pts);
    if (winner === -1) winner = argmaxUnique(mass);
    if (winner === -1) winner = argminUnique(escaped);
    if (winner === -1) {
      let bh = -1;
      texts.forEach((t, i) => {
        const h = C.hash32(u.seed + ':' + t);
        if (h > bh) { bh = h; winner = i; }
      });
    }
    return { winner, texts, pts, rowWin, inMain, mass, keep, cross, escaped, fate: f };
  }

  return { throwDuel, tick, judge, START_DIST, OFFSET_MAX, CONTACT_DIST, SPEED, DUEL_LINES };
}));

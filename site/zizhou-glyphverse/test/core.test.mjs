/* 字宙 · 物理内核单元测试 —— node --test test/ */
import { createRequire } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const C = require('../js/core.js');

function near(a, b, eps, msg) {
  assert.ok(Math.abs(a - b) <= eps, `${msg || 'near'}: |${a} - ${b}| = ${Math.abs(a - b)} > ${eps}`);
}

test('随机数：同种子序列完全可复现', () => {
  const r1 = C.mulberry32(42), r2 = C.mulberry32(42);
  for (let i = 0; i < 100; i++) assert.equal(r1(), r2());
});

test('色相：同字恒定，不同字尽量分散', () => {
  assert.equal(C.hueOfChar('爱'), C.hueOfChar('爱'));
  const hues = '星风花雪月'.split('').map(C.hueOfChar);
  assert.ok(new Set(hues.map(h => Math.round(h / 30))).size >= 4, '五个字至少落在4个色相段');
});

test('图八三体编舞：两个周期后回到原位（轨道真实闭环）', () => {
  const u = C.createUniverse({ seed: 1, merge: false, softening: 1e-9 });
  C.presetFigure8(u);
  const x0 = u.bodies.map(b => [b.x, b.y]);
  const T = C.FIG8.period;
  const dt = 0.0005;
  for (let i = 0; i < Math.round(2 * T / dt); i++) C.step(u, dt);
  for (let i = 0; i < 3; i++) {
    near(u.bodies[i].x, x0[i][0], 5e-3, `图八第${i}体 x 回归`);
    near(u.bodies[i].y, x0[i][1], 5e-3, `图八第${i}体 y 回归`);
  }
});

test('图八：总能量与角动量守恒（编舞角动量为零）', () => {
  const u = C.createUniverse({ seed: 2, merge: false, softening: 1e-9 });
  C.presetFigure8(u);
  const E0 = C.totalEnergy(u), L0 = C.angularMomentum(u);
  near(L0, 0, 1e-9, '图八角动量为零');
  const dt = 0.002;
  for (let i = 0; i < 5000; i++) C.step(u, dt);
  near(C.totalEnergy(u), E0, Math.abs(E0) * 1e-4, '能量漂移 < 0.01%');
  near(C.angularMomentum(u), 0, 1e-9, '角动量保持为零');
});

test('随机云团：动量精确守恒（出厂默认软化）', () => {
  const u = C.createUniverse({ seed: 7, merge: false });
  C.presetCloud(u, 14);
  const p0 = C.momentum(u);
  for (let i = 0; i < 2000; i++) C.step(u, 0.005);
  const p1 = C.momentum(u);
  near(p1.x, p0.x, 1e-8, 'px 守恒');
  near(p1.y, p0.y, 1e-8, 'py 守恒');
});

test('随机云团：能量漂移有界（< 0.5%，出厂默认软化）', () => {
  const u = C.createUniverse({ seed: 8, merge: false });
  C.presetCloud(u, 14);
  const E0 = C.totalEnergy(u);
  for (let i = 0; i < 3000; i++) C.step(u, 0.005);
  near(C.totalEnergy(u), E0, Math.abs(E0) * 0.005, '能量漂移');
});

test('合并：质量与动量守恒、体数减一', () => {
  const u = C.createUniverse({ seed: 3, merge: true, softening: 0.04 });
  const p0x = 2.0;
  C.addBody(u, { x: -1, y: 0, vx: 1, vy: 0, m: 2, char: '追' });
  C.addBody(u, { x: 1.2, y: 0, vx: 1, vy: 0, m: 1, char: '逃' }); // 后者同速，前者追上
  C.markInitial(u);
  const P0 = C.momentum(u);
  for (let i = 0; i < 3000; i++) C.step(u, 0.004);
  assert.equal(u.bodies.length, 1, '两体并作一体');
  near(u.bodies[0].m, 3, 1e-9, '质量守恒');
  const P1 = C.momentum(u);
  near(P1.x, P0.x, 1e-9, '动量守恒');
  assert.equal(u.bodies[0].char, '追', '较重者幸存');
  assert.ok(u.stats.merges >= 1, '记了一次合并');
});

test('星团判定：圆轨道双星算一团，相互逃逸算两团', () => {
  // 圆轨道双星：等质量分离 2r=1，v = sqrt(G m /(2d))  (d=1)
  const u1 = C.createUniverse({ seed: 4, merge: false, softening: 0.01 });
  const v = Math.sqrt(1 / 2);
  C.addBody(u1, { x: -0.5, y: 0, vx: 0, vy: v, m: 1, char: '双' });
  C.addBody(u1, { x: 0.5, y: 0, vx: 0, vy: -v, m: 1, char: '星' });
  assert.equal(C.clusterify(u1).length, 1, '束缚双星 = 1 团');

  const u2 = C.createUniverse({ seed: 5, merge: false, softening: 0.01 });
  C.addBody(u2, { x: -0.5, y: 0, vx: -2, vy: 0, m: 1, char: '去' });
  C.addBody(u2, { x: 0.5, y: 0, vx: 2, vy: 0, m: 1, char: '留' });
  assert.equal(C.clusterify(u2).length, 2, '相互逃离 = 2 团');
});

test('我爱你预设：分层三体，三个字始终同团', () => {
  const u = C.createUniverse({ seed: 6, merge: false, softening: 0.02 });
  C.presetLove(u);
  for (let i = 0; i < 8000; i++) C.step(u, 0.002);
  assert.equal(u.bodies.length, 3, '三体俱在');
  const cl = C.clusterify(u);
  assert.equal(cl.length, 1, '仍是一个束缚系统');
  assert.equal(cl[0].bodies.length, 3);
});

test('温故知新预设：分层 2+2 四体长期稳定，层级判定为一团', () => {
  const u = C.createUniverse({ seed: 50, merge: false });
  C.presetIdiom(u);
  assert.equal(u.softening, 0.02);
  const E0 = C.totalEnergy(u);
  for (let i = 0; i < 16000; i++) C.step(u, 0.002); // 32 亿年
  assert.equal(u.bodies.length, 4, '四字俱在');
  const chars = u.bodies.map(b => b.char).sort().join('');
  assert.equal(chars, '温故知新'.split('').sort().join(''), '四个字一个不少');
  const cl = C.clusterify(u);
  assert.equal(cl.length, 1, '层级判定:两对双星共属一团');
  assert.equal(cl[0].bodies.length, 4);
  near(C.totalEnergy(u), E0, Math.abs(E0) * 0.002, '能量漂移 < 0.2%');
});

test('命运结算：全部合并后判「万物归一」', () => {
  const u = C.createUniverse({ seed: 9, merge: true, softening: 0.04 });
  C.addBody(u, { x: -0.6, y: 0, vx: 0.5, vy: 0, m: 2, char: '合' });
  C.addBody(u, { x: 0.6, y: 0, vx: -0.5, vy: 0, m: 1, char: '一' });
  C.markInitial(u);
  for (let i = 0; i < 4000; i++) C.step(u, 0.004);
  assert.equal(u.bodies.length, 1);
  const f = C.fate(u);
  assert.equal(f.verdict.key, 'allOne');
  assert.equal(f.N0, 2);
});

test('掷句入场：字数正确、全部有限、可复现', () => {
  const a = C.createUniverse({ seed: 11 });
  C.phraseComet(a, '你好 宇宙', { span: 8, angle: 0.7 });
  assert.equal(a.bodies.length, 4, '空格不入体，4 个字');
  for (const b of a.bodies) {
    assert.ok(isFinite(b.x) && isFinite(b.y) && isFinite(b.vx) && isFinite(b.vy), '状态有限');
  }
  const b = C.createUniverse({ seed: 11 });
  C.phraseComet(b, '你好 宇宙', { span: 8, angle: 0.7 });
  for (let i = 0; i < 4; i++) {
    assert.equal(a.bodies[i].x, b.bodies[i].x, '同种子同句 → 同入场');
    assert.equal(a.bodies[i].char, b.bodies[i].char);
  }
});

test('掷句瞄准质心：位置与速度方向确定，能量为负（俘获轨迹）', () => {
  const u = C.createUniverse({ seed: 21 });
  C.presetFigure8(u); // 系统总质量 3，merge 关闭
  C.phraseComet(u, '你好', { targetX: 0, targetY: 0, startDist: 6, span: 8, speed: 0.7, angle: 0 });
  assert.equal(u.bodies.length, 5);
  const ni = u.bodies.find(b => b.char === '你');
  // 队首字天然带 −gap/2·chars 的队形偏移
  near(ni.x, -(6 + 0.55), 1e-9, '起点在目标反方向 startDist 处');
  assert.ok(ni.vx > 0.9 * 0.7, '速度主体朝向目标');
  const E = 0.5 * (ni.vx * ni.vx + ni.vy * ni.vy) - u.G * 3 / Math.hypot(ni.x, ni.y);
  assert.ok(E < 0, '单体相对系统总质量的能量为负（俘获轨迹）');
  // 40 亿年长演化：合并关闭下总字数守恒，无一消失（弹射即归档，命运仍记得）
  for (let i = 0; i < 8000; i++) C.step(u, 0.005);
  assert.equal(u.bodies.length + u.archived.length, 5, '总数守恒（无合并）');
  const allChars = u.bodies.concat(u.archived).map(b => b.char).sort().join('');
  assert.equal(allChars, '人你地天好', '每个字都在（活跃或归档，按码位排序）');
});

test('星系吸积工况（生产形态）：合并间能量漂移有界、动量精确守恒', () => {
  // 25 倍质量核心 + 数颗亚抛物线速度的字——星系预设的典型吸积场景
  const u = C.createUniverse({ seed: 30, merge: true, softening: 0.12 });
  C.addBody(u, { x: 0, y: 0, vx: 0, vy: 0, m: 25, char: '核' });
  const rng = C.mulberry32(99);
  for (let i = 0; i < 5; i++) {
    const ang = rng() * Math.PI * 2;
    const r = 1.4 + rng() * 1.2;
    const v = Math.sqrt(25 / r) * (0.35 + rng() * 0.2);
    C.addBody(u, {
      x: Math.cos(ang) * r, y: Math.sin(ang) * r,
      vx: -Math.sin(ang) * v, vy: Math.cos(ang) * v,
      m: 1, char: '掠',
    });
  }
  C.markInitial(u);
  const P0 = C.momentum(u);
  let Eref = C.totalEnergy(u); // 渲染层口径:每次合并后重置基线
  let mergesSeen = 0, worstDrift = 0;
  for (let i = 0; i < 4000; i++) {
    C.step(u, 0.005);
    if (u.stats.merges > mergesSeen) {
      mergesSeen = u.stats.merges;
      Eref = C.totalEnergy(u);
    }
    const d = Math.abs((C.totalEnergy(u) - Eref) / Eref);
    if (d > worstDrift) worstDrift = d;
  }
  const P1 = C.momentum(u);
  near(P1.x, P0.x, 1e-8, '吸积全程 px 守恒');
  near(P1.y, P0.y, 1e-8, '吸积全程 py 守恒');
  assert.ok(mergesSeen >= 3, `发生了吸积（${mergesSeen} 次）`);
  assert.ok(worstDrift < 0.03, `合并间能量漂移 ${(worstDrift * 100).toFixed(2)}% 应 < 3%`);
  assert.ok(u.bodies.every(b => isFinite(b.x) && isFinite(b.vx)), '全程无数值蒸发');
});

test('预设离场半径与视野匹配：星系画面内的字不算离场', () => {
  const g = C.createUniverse({ seed: 40 });
  C.presetGalaxies(g);
  assert.ok(g.escapeRadius >= 25, '星系预设 escapeRadius 应 ≥ 25（视野 span 26）');
  const c = C.createUniverse({ seed: 41 });
  C.presetCloud(c);
  assert.ok(c.escapeRadius >= 8 && c.escapeRadius <= 16, '星云预设离场半径适中');
});

test('远离的离场字自动归档：归档瞬间诊断零跳变，命运仍记得', () => {
  const u = C.createUniverse({ seed: 42, merge: false, softening: 0.01 });
  u.escapeRadius = 6;
  C.addBody(u, { x: 0, y: 0, vx: 0, vy: 0, m: 4, char: '核' });
  // 带横向速度的双曲线掠过（近心距 ~0.4——生产中该距离前早已合体，此处刻意激进）
  C.addBody(u, { x: 3, y: 0, vx: 2.0, vy: 0.8, m: 1, char: '飞' });
  C.markInitial(u);
  const P0 = C.momentum(u);
  let Eprev = C.totalEnergy(u);
  let jumpAtArchive = null;
  for (let i = 0; i < 6000; i++) {
    C.step(u, 0.005);
    const E = C.totalEnergy(u);
    if (u.archived.length === 1 && jumpAtArchive === null) {
      jumpAtArchive = Math.abs(E - Eprev) / Math.abs(Eprev);
    }
    Eprev = E;
  }
  assert.equal(u.stats.escapes, 1, '「飞」被判离场');
  assert.equal(u.archived.length, 1, '「飞」已归档移出模拟');
  assert.ok(u.bodies.every(b => b.char === '核'), '活跃天体只剩核心');
  // 关键契约：归档只是冻结积分，能量账本必须纹丝不动
  assert.ok(jumpAtArchive !== null && jumpAtArchive < 1e-10,
    `归档瞬间能量跳变 ${(jumpAtArchive * 100).toExponential(1)}% 应 ≈ 0`);
  near(C.momentum(u).x, P0.x, 1e-8, '含归档体的动量仍守恒');
  // 命运报告仍记得它
  const f = C.fate(u);
  assert.equal(f.escaped.length, 1);
  assert.equal(f.escaped[0].char, '飞');
  assert.equal(f.N0, 2);
});

test('长句性能：60 字 2000 步应在 2 秒内算完', () => {
  const u = C.createUniverse({ seed: 12 });
  C.phraseComet(u, '仰观宇宙之大俯察品类之盛所以游目骋怀足以极视听之娱信可乐也', { span: 10 });
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < 2000; i++) C.step(u, 0.008);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.ok(ms < 2000, `耗时 ${ms.toFixed(0)}ms`);
});

/* ---------------- 双句对撞（v1.6） ---------------- */
const Duel = require('../js/duel.js');

test('对撞：两团相向、相遇即合、总动量守恒', () => {
  const u = Duel.throwDuel(C.createUniverse({ seed: 60 }), '春风又绿江南岸', '明月何时照我还');
  assert.ok(u._duel.sideA.every(b => b.x < 0 && b.vx > 0), '甲团在左、向右');
  assert.ok(u._duel.sideB.every(b => b.x > 0 && b.vx < 0), '乙团在右、向左');
  assert.equal(u.mergeEnabled, false, '相遇前不合体');
  const P0 = C.momentum(u);
  let hit = false;
  for (let i = 0, n = 12000; i < n; i++) {
    C.step(u, 0.005);
    if (i % 4 === 0) hit = Duel.tick(u) || hit;
  }
  assert.ok(hit, '两团在 60 亿年内撞上');
  assert.equal(u.mergeEnabled, true, '撞上后合体开启');
  const P1 = C.momentum(u);
  near(P1.x, P0.x, 1e-8, '对撞全程 px 守恒');
  near(P1.y, P0.y, 1e-8, '对撞全程 py 守恒');
});

test('对撞：胜者句判定有且唯一', () => {
  const u = Duel.throwDuel(C.createUniverse({ seed: 61 }), '甲', '乙');
  u._duel.sideA[0].m = u._duel.sideB[0].m = 1;
  u._duel.m0 = [1, 1];
  u._duel.crossWin = [2, 0];
  assert.equal(Duel.judge(u).winner, 0, '吞并 2:0 → 甲胜');
  u._duel.crossWin = [0, 2];
  assert.equal(Duel.judge(u).winner, 1, '吞并 0:2 → 乙胜');
  const v = Duel.throwDuel(C.createUniverse({ seed: 62 }), '同', '同');
  v._duel.sideA[0].m = v._duel.sideB[0].m = 1;
  v._duel.m0 = [1, 1];
  const j = Duel.judge(v);
  assert.ok(j.winner === 0 || j.winner === 1, '全平时仍产出唯一胜者');
  assert.equal(j.texts.length, 2, '结算携带两句话');
});

/* ---------------- 三句对撞（第二波） ---------------- */

test('三句对撞：20 局不同种子全部撞上，胜者有且唯一，动量守恒', () => {
  const lines = ['星垂平野阔', '月涌大江流', '风正一帆悬'];
  let hits = 0;
  for (let s = 100; s < 120; s++) {
    const u = Duel.throwDuel(C.createUniverse({ seed: s }), lines[0], lines[1], lines[2]);
    assert.equal(u.mergeEnabled, false, '相遇前不合体');
    const P0 = C.momentum(u);
    let hit = false;
    for (let i = 0, n = 16000; i < n && !hit; i++) {
      C.step(u, 0.005);
      if (i % 4 === 0) hit = Duel.tick(u);
    }
    assert.ok(hit, `种子 ${s}：三团在 80 亿年内撞上`);
    hits++;
    const P1 = C.momentum(u);
    near(P1.x, P0.x, 1e-7, `种子 ${s}：对撞全程 px 守恒`);
    near(P1.y, P0.y, 1e-7, `种子 ${s}：对撞全程 py 守恒`);
    const j = Duel.judge(u);
    assert.ok(j.winner === 0 || j.winner === 1 || j.winner === 2, `种子 ${s}：胜者是三句之一`);
    assert.equal(j.texts.length, 3, '结算携带三句话');
    assert.equal(j.pts.length, 3);
  }
  assert.equal(hits, 20, '20 局撞上率 100%');
});

test('三句对撞：三向 120° 入场、色相各转 120°、平局仍裁唯一胜者', () => {
  const u = Duel.throwDuel(C.createUniverse({ seed: 130 }), '风', '花', '雪');
  assert.equal(u._duel.sideA.length + u._duel.sideB.length + u._duel.sideC.length, 3, '三团各一字');
  // 三向 120°：从质心看三团出发角两两相差 120°（甲在左，乙丙分居上下）
  const angs = [u._duel.sideA[0], u._duel.sideB[0], u._duel.sideC[0]].map(b => Math.atan2(b.y, b.x));
  const d01 = Math.abs(((angs[1] - angs[0] + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
  const d12 = Math.abs(((angs[2] - angs[1] + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
  near(d01, Math.PI * 2 / 3, 0.05, '甲乙出发方向差 120°');
  near(d12, Math.PI * 2 / 3, 0.05, '乙丙出发方向差 120°');
  // 色相：乙转 120°，丙再转 120°（同字基准色相上各差 120°）
  const h1 = C.hueOfChar('花'), h2 = C.hueOfChar('雪');
  assert.ok(Math.abs(((u._duel.sideB[0].hue - (h1 + 120) + 540) % 360) - 180) < 1e-6, '乙团色相 = 原色相 + 120°');
  assert.ok(Math.abs(((u._duel.sideC[0].hue - (h2 + 240) + 540) % 360) - 180) < 1e-6, '丙团色相 = 原色相 + 240°');
  assert.equal(u.mergeEnabled, false, '相遇前不合体');
  // 三方全平时仍产出唯一胜者（种子哈希保底）
  u._duel.m0 = [1, 1, 1];
  u._duel.crossWin = [0, 0, 0];
  const j = Duel.judge(u);
  assert.ok([0, 1, 2].includes(j.winner), '全平仍裁出唯一胜者');
  assert.equal(j.texts.length, 3);
});

/* ---------------- P14 游乐场参数换算 ---------------- */
const PG = require('../js/playground.js');

test('游乐场参数换算：0.5–2 区间钳制、非法值回落默认', () => {
  assert.deepEqual(PG.playgroundParams(3, 0.1, 'long'), { G: 2, speed: 0.5, trailLen: 200 });
  assert.deepEqual(PG.playgroundParams(0.4, 5, 'short'), { G: 0.5, speed: 2, trailLen: 20 });
  assert.deepEqual(PG.playgroundParams(NaN, undefined, '不是档名'), { G: 1, speed: 1, trailLen: 80 });
  assert.deepEqual(PG.playgroundParams(1.25, 1.5, 'mid'), { G: 1.25, speed: 1.5, trailLen: 80 });
});

test('游乐场拖尾档位：短/中/长固定映射，同档同值（可复现）', () => {
  assert.equal(PG.parseTrail('short'), 20);
  assert.equal(PG.parseTrail('mid'), 80);
  assert.equal(PG.parseTrail('long'), 200);
  for (let i = 0; i < 50; i++) assert.equal(PG.parseTrail('long'), PG.parseTrail('long'), '同档同值');
  assert.equal(PG.parseTrail('不存在的档'), 80, '未知档名一律回落「中」');
});

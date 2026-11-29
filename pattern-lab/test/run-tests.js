/* PatternLab 核心算法测试 —— 运行: node test/run-tests.js */
'use strict';

const PL = require('../wfc-core.js');

let passed = 0, failed = 0;
function assert(cond, msg) {
  if (cond) { passed++; console.log('  ✓ ' + msg); }
  else { failed++; console.error('  ✗ ' + msg); }
}
function section(name) { console.log('\n■ ' + name); }

/* ---------- 1. 模型构建 ---------- */
section('模型构建');

// 最小样例：2×2 棋盘格
const checker = { width: 2, height: 2, grid: [0, 1, 1, 0] };
const m1 = PL.buildModel({ sample: checker.grid, width: 2, height: 2, n: 3, symmetry: true });
assert(m1.P > 0, `棋盘样例提取出 ${m1.P} 个模式（>0）`);
assert(m1.centers.length === m1.P, 'centers 长度 == P');
assert(m1.symbolCount === 2, '符号数 = 2');

// 周期回绕下每个模式在 4 个方向都至少有一个兼容邻居
let allDirOk = true;
for (let d = 0; d < 4; d++) {
  for (let p = 0; p < m1.P; p++) {
    let has = false;
    for (let w = 0; w < m1.Wd; w++) if (m1.masks[d][p * m1.Wd + w]) { has = true; break; }
    if (!has) { allDirOk = false; }
  }
}
assert(allDirOk, '周期棋盘：每个模式 4 方向都有兼容邻居');

// 对称性关闭时模式更少（5×5 斜线：其镜像「反对角线」不可能由平移得到）
const DIAG = { width: 5, height: 5, grid: [
  1,0,0,0,0,
  0,1,0,0,0,
  0,0,1,0,0,
  0,0,0,1,0,
  0,0,0,0,1 ] };
const mD = PL.buildModel({ sample: DIAG.grid, width: 5, height: 5, n: 3, symmetry: true });
const mDns = PL.buildModel({ sample: DIAG.grid, width: 5, height: 5, n: 3, symmetry: false });
assert(mDns.P < mD.P, `斜线样例：关闭对称变换后模式更少（${mDns.P} < ${mD.P}）`);

/* ---------- 2. 生成收敛性与复现性 ---------- */
section('生成收敛性（内置样例 × 多种子）');

const SIZES = [24, 40];
for (const key of Object.keys(PL.samples)) {
  for (let seed = 1; seed <= 3; seed++) {
    const s = PL.samples[key].build(seed);
    const model = PL.buildModel({ sample: s.grid, width: s.width, height: s.height, n: 3, symmetry: true });
    for (const size of SIZES) {
      const g = new PL.Generator(model, size, size, seed * 977 + size);
      const st = g.run();
      const allSolved = g.solvedCount === size * size;
      assert(st === 'done' && allSolved,
        `${PL.samples[key].name} seed=${seed} ${size}×${size} 完整坍缩（步=${g.steps} 回溯=${g.backtracks} 重启=${g.restarts}）`);
    }
  }
}

/* ---------- 3. 确定性 ---------- */
section('确定性（同种子 → 同结果）');

{
  const s = PL.samples.cave.build(7);
  const model = PL.buildModel({ sample: s.grid, width: s.width, height: s.height });
  const run = () => {
    const g = new PL.Generator(model, 32, 32, 424242);
    g.run();
    return Array.from({ length: 32 * 32 }, (_, i) => g.cellSymbol(i)).join(',');
  };
  assert(run() === run(), '两次同种子运行结果完全一致');
}

/* ---------- 4. 锁定（局部重绘） ---------- */
section('锁定约束');

{
  const s = PL.samples.bricks.build();
  const model = PL.buildModel({ sample: s.grid, width: s.width, height: s.height });
  const locks = [{ cell: 5 * 32 + 5, symbol: 2 }, { cell: 6 * 32 + 6, symbol: 0 }];
  const g = new PL.Generator(model, 32, 32, 99, { locks });
  const st = g.run();
  assert(st === 'done', '带锁定仍能收敛');
  assert(g.cellSymbol(5 * 32 + 5) === 2 && g.cellSymbol(6 * 32 + 6) === 0,
    '锁定格子的符号与要求一致');
}

{
  // 运行中锁定：先跑一半再锁
  const s = PL.samples.maze.build(3);
  const model = PL.buildModel({ sample: s.grid, width: s.width, height: s.height });
  const g = new PL.Generator(model, 30, 30, 5);
  for (let i = 0; i < 200; i++) g.step();
  const okLock = g.lock(100, 0);
  const st = g.run();
  assert(okLock && st === 'done' && g.cellSymbol(100) === 0,
    '运行中锁定成功且最终符号正确');
}

{
  // 回归：运行中连涂多枚锁定（含可能触发重启的），最终每枚都必须成立
  const s = PL.samples.cave.build(11);
  const model = PL.buildModel({ sample: s.grid, width: s.width, height: s.height });
  const g = new PL.Generator(model, 32, 32, 77);
  for (let i = 0; i < 120; i++) g.step();
  const locks = [50, 100, 200, 400, 700].map((c, i) => ({ cell: c, sym: i % 2 }));
  let allOk = true;
  for (const lk of locks) allOk = g.lock(lk.cell, lk.sym) && allOk;
  const st = g.run();
  const allHeld = locks.every(lk => g.cellSymbol(lk.cell) === lk.sym);
  assert(allOk && st === 'done' && allHeld,
    `运行中批量锁定（重启=${g.restarts}）后全部约束保持成立`);
}

/* ---------- 5. 边界模式与输出正确性 ---------- */
section('边界模式与输出正确性');

// 读取已解格子最终选定的模式 id
function patternOf(gen, c) {
  const base = c * gen.Wd;
  for (let wi = 0; wi < gen.Wd; wi++) {
    let bits = gen.grid[base + wi];
    while (bits) {
      const b = bits & -bits; bits ^= b;
      return wi * 32 + (31 - Math.clz32(b));
    }
  }
  return -1;
}
function maskBit(m, d, p, q) {
  return (m.masks[d][p * m.Wd + (q >>> 5)] & (1 << (q & 31))) !== 0;
}
// 强校验：任意相邻（周期时含跨边接缝）已选模式必须互相兼容
function checkAdjacency(gen, periodic) {
  const m = gen.m;
  for (let y = 0; y < gen.H; y++) {
    for (let x = 0; x < gen.W; x++) {
      const p = patternOf(gen, y * gen.W + x);
      let nx = x + 1;
      if (nx === gen.W) { if (!periodic) continue; nx = 0; }
      if (!maskBit(m, 1, p, patternOf(gen, y * gen.W + nx)))
        return `横向违例 @(${x},${y})`;
      let ny = y + 1;
      if (ny === gen.H) { if (!periodic) continue; ny = 0; }
      if (!maskBit(m, 2, p, patternOf(gen, ny * gen.W + x)))
        return `纵向违例 @(${x},${y})`;
    }
  }
  return null;
}

{
  const s = PL.samples.cave.build(21);
  const model = PL.buildModel({ sample: s.grid, width: s.width, height: s.height });
  const g = new PL.Generator(model, 32, 32, 9);
  g.run();
  assert(g.status === 'done' && checkAdjacency(g, false) === null,
    '非周期洞窟：全部相邻已选模式互相兼容');
}
{
  const s = PL.samples.bricks.build();
  const model = PL.buildModel({ sample: s.grid, width: s.width, height: s.height });
  for (const seed of [1, 2]) {
    const g = new PL.Generator(model, 24, 24, seed, { periodic: true });
    g.run();
    assert(g.status === 'done' && checkAdjacency(g, true) === null,
      `周期砖墙 seed=${seed}：收敛且四边接缝兼容（可无缝平铺）`);
  }
}
{
  const s = PL.samples.circuit.build(5);
  const model = PL.buildModel({ sample: s.grid, width: s.width, height: s.height });
  const g = new PL.Generator(model, 30, 30, 3, { periodic: true });
  g.run();
  assert(g.status === 'done' && checkAdjacency(g, true) === null,
    '周期电路：收敛且接缝兼容');
}

/* ---------- 6. 图片量化（导入样例用） ---------- */
section('图片量化 quantizeImage');

{
  // 三色块图：量化后恰好 3 色，且各区块符号一致
  const w = 12, h = 12;
  const rgba = new Uint8ClampedArray(w * h * 4);
  const zones = [[255, 0, 0], [0, 255, 0], [0, 0, 255]];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const z = zones[Math.floor(x / 4)];
    const i = (y * w + x) * 4;
    rgba[i] = z[0]; rgba[i + 1] = z[1]; rgba[i + 2] = z[2]; rgba[i + 3] = 255;
  }
  const q = PL.quantizeImage(rgba, w, h, 6);
  assert(q.legend.length === 3, `三色块量化为 3 色（实际 ${q.legend.length}）`);
  let uniform = true;
  for (let zx = 0; zx < 3; zx++) {
    const sym = q.grid[5 * w + zx * 4 + 1];
    for (let y = 1; y < h - 1; y++)
      for (let x = zx * 4 + 1; x < zx * 4 + 4; x++)
        if (q.grid[y * w + x] !== sym) uniform = false;
  }
  assert(uniform, '每个色块内部符号一致（无噪点）');

  // 量化样例可直接建模并生成
  const m = PL.buildModel({ sample: q.grid, width: w, height: h, n: 3, symmetry: true });
  const g = new PL.Generator(m, 24, 24, 5);
  g.run();
  assert(g.status === 'done', '量化样例可正常建模生成');
}
{
  // 单色图：只出 1 个箱子，仍能工作（生成纯色图）
  const rgba = new Uint8ClampedArray(8 * 8 * 4);
  for (let i = 0; i < 64; i++) { rgba[i * 4] = 200; rgba[i * 4 + 1] = 30; rgba[i * 4 + 2] = 90; rgba[i * 4 + 3] = 255; }
  const q = PL.quantizeImage(rgba, 8, 8, 6);
  assert(q.legend.length === 1, `单色图量化为 1 色`);
  // 透明像素合成深底
  const rgba2 = new Uint8ClampedArray(2 * 2 * 4);
  rgba2[3] = 255; // 仅 (0,0) 不透明
  const q2 = PL.quantizeImage(rgba2, 2, 2, 6);
  assert(q2.grid[0] !== q2.grid[1], '透明像素与不透明像素分属不同色箱');
}

/* ---------- 7. 输出局部规律一致性（砖墙应保持砖块结构） ---------- */
section('学习有效性');

{
  const s = PL.samples.bricks.build();
  const model = PL.buildModel({ sample: s.grid, width: s.width, height: s.height });
  const g = new PL.Generator(model, 48, 48, 12345);
  g.run();
  // 统计：灰浆(符号2)比例应与样例接近（样例 = 12×16 里 4 条横缝 + 竖缝）
  let mortar = 0;
  for (let i = 0; i < 48 * 48; i++) if (g.cellSymbol(i) === 2) mortar++;
  const ratio = mortar / (48 * 48);
  assert(ratio > 0.15 && ratio < 0.45, `砖墙灰浆占比 ${ratio.toFixed(2)} 落在合理区间（学到了砖块结构）`);
}

/* ---------- 6. 大尺寸性能冒烟 ---------- */
section('性能冒烟');

{
  const s = PL.samples.circuit.build(11);
  const t0 = Date.now();
  const model = PL.buildModel({ sample: s.grid, width: s.width, height: s.height });
  const g = new PL.Generator(model, 64, 64, 8);
  g.run();
  const ms = Date.now() - t0;
  assert(g.status === 'done' && ms < 15000, `64×64 电路完整生成耗时 ${ms}ms`);
}

/* ---------- 8. SVG 导出（纯函数） ---------- */
section('SVG 导出（svg-export.js 纯函数）');

{
  const SVG = require('../svg-export.js');
  // 2×2 棋盘：4 格全坍缩 → 1 个底 rect + 4 个格 rect
  const svg = SVG.buildSvg({
    W: 2, H: 2, cell: 12,
    symbolAt: c => [0, 1, 1, 0][c],
    colors: [[255, 0, 0], [0, 200, 80]],
  });
  assert(svg.startsWith('<svg'), 'SVG 以 <svg 开头');
  assert(svg.trimEnd().endsWith('</svg>'), 'SVG 以 </svg> 收尾');
  assert((svg.match(/<rect /g) || []).length === 5, `含 1 底 + 4 格 = 5 个 rect（实际 ${(svg.match(/<rect /g) || []).length}）`);
  assert(svg.includes('x="12" y="0"') && svg.includes('x="0" y="12"'), '格子坐标按行列落位');
  assert(svg.includes('rgb(255,0,0)') && svg.includes('rgb(0,200,80)'), 'rect 填色取自 legend');
  assert(svg.includes('xmlns="http://www.w3.org/2000/svg"'), '带 xmlns，浏览器可直接打开');

  // 未坍缩格（-1）只铺底色，不产出 rect；颜色缺失同样跳过
  const svg2 = SVG.buildSvg({
    W: 3, H: 1, cell: 10,
    symbolAt: c => (c === 1 ? -1 : 0),
    colors: [[10, 20, 30]],
  });
  assert((svg2.match(/<rect /g) || []).length === 3, '未坍缩格不产 rect（1 底 + 2 已坍缩）');
  assert(svg2.includes('width="30" height="10"'), '画布尺寸 = 格数 × cell');

  // 与真实生成器联动：砖墙 16×16 全量坍缩后导出，rect 数 = 1 + 256
  const s = PL.samples.bricks.build();
  const model = PL.buildModel({ sample: s.grid, width: s.width, height: s.height });
  const g = new PL.Generator(model, 16, 16, 42);
  g.run();
  const legend = s.legend;
  const colors = legend.map(h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]);
  const svg3 = SVG.buildSvg({ W: 16, H: 16, cell: 12, symbolAt: c => g.cellSymbol(c), colors });
  assert(g.status === 'done', '砖墙 16×16 完整坍缩（导出前置）');
  assert((svg3.match(/<rect /g) || []).length === 1 + 16 * 16, `全量坍缩导出 1+256 个 rect（实际 ${(svg3.match(/<rect /g) || []).length}）`);
}

/* ---------- P18 配色映射（纯函数，palette.js） ---------- */
const PAL = require('../palette.js');

section('配色映射（P18）');
{
  const known = ['mo', 'qingci', 'zhusha', 'dailan', 'nuanyang'];
  for (const k of known) {
    const cols = PAL.paletteColors(k);
    assert(Array.isArray(cols) && cols.length === 6 && cols.every(c => /^#[0-9a-fA-F]{6}$/.test(c)),
      `配色「${k}」为 6 个合法 hex`);
  }
  assert(PAL.paletteColors('不存在的配色') === null, '未知配色名返回 null（调用方回落样例原色）');
  const m8 = PAL.mapPalette('zhusha', 8);
  assert(m8.length === 8 && m8[6] === m8[0] && m8[7] === m8[1], 'mapPalette 超出 6 色按符号序号循环取用');
  assert(JSON.stringify(PAL.mapPalette('mo', 5)) === JSON.stringify(PAL.mapPalette('mo', 5)),
    '同 key 同符号数映射恒定（确定性）');
  assert(JSON.stringify(PAL.mapPalette('mo', 4)) !== JSON.stringify(PAL.mapPalette('qingci', 4)),
    '不同配色映射出不同颜色');
}

{
  // 换配色不改结构：同种子两次生成的符号网格逐格一致；配色只作用于颜色映射层
  const s = PL.samples.cave.build(7);
  const model = PL.buildModel({ sample: s.grid, width: s.width, height: s.height });
  const run = () => {
    const g = new PL.Generator(model, 24, 24, 8888);
    g.run();
    return Array.from({ length: 24 * 24 }, (_, i) => g.cellSymbol(i));
  };
  const syms = run();
  assert(JSON.stringify(syms) === JSON.stringify(run()),
    '同种子两次生成符号结构逐格一致（配色切换不参与生成）');
  const mapped = PAL.mapPalette('nuanyang', s.legend.length);
  assert(mapped.length === s.legend.length, `映射长度与样例符号数一致（${s.legend.length}）`);
  const colA = PAL.mapPalette('mo', s.legend.length);
  const colB = PAL.mapPalette('nuanyang', s.legend.length);
  assert(JSON.stringify(colA) !== JSON.stringify(colB) && JSON.stringify(syms) === JSON.stringify(run()),
    '同一符号网格可套不同配色——结构不变、只换色');
}

console.log(`\n========== 结果: ${passed} 通过, ${failed} 失败 ==========`);
process.exit(failed ? 1 : 0);

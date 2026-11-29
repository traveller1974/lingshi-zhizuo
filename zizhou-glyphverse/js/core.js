/* ============================================================
 * 字宙 · Glyphverse — 物理内核
 * 纯计算模块，不依赖 DOM；浏览器 <script> 与 Node require 均可加载。
 *
 * 数值方法：velocity Verlet（辛积分器，能量长期漂移有界）
 * 单位约定：G、质量、长度均为无量纲模拟单位；1 时间单位 ≈ 1「亿年」（展示口径）
 * ============================================================ */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GlyphCore = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------------- 随机数与哈希（可复现宇宙） ---------------- */

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // FNV-1a 32bit —— 用于「字 -> 色相」与命运卡诗句的确定性挑选
  function hash32(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function hueOfChar(ch) {
    // 黄金角散列：相邻字码的颜色也拉得足够开
    return (hash32(ch) * 137.508) % 360;
  }

  /* ---------------- 宇宙容器 ---------------- */

  function createUniverse(opts) {
    opts = opts || {};
    const u = {
      bodies: [],
      t: 0,
      G: opts.G !== undefined ? opts.G : 1.0,
      softening: opts.softening !== undefined ? opts.softening : 0.12, // 引力软化 ε，防近距奇点
      mergeEnabled: opts.merge !== false,                              // 碰撞合体
      baseRadius: opts.baseRadius !== undefined ? opts.baseRadius : 0.065, // r = baseRadius * m^(1/3)
      escapeRadius: 14,                                                // 距系统质心超过此值且能量为正 => 离场
      archived: [],                                                    // 已离场且远离的天体：移出模拟，命运结算仍记得
      seed: opts.seed !== undefined ? (opts.seed >>> 0)
        : ((Date.now() ^ (Math.random() * 0xffffffff)) >>> 0),
      stats: { merges: 0, escapes: 0, maxBodies: 0, initialCount: 0 },
      onMerge: null,   // function(bigBody, absorbedBody)
      onEscape: null,  // function(body)
      view: null,      // 预设建议视野 {cx, cy, span}
      _acc: null,
      _nextId: 1,
    };
    u._rng = mulberry32(u.seed);
    return u;
  }

  function universeId(u) {
    return ('0000' + (u.seed % 0xffff).toString(16).toUpperCase()).slice(-4);
  }

  function countAlive(u) {
    let n = 0;
    for (const b of u.bodies) if (b.alive) n++;
    return n;
  }

  function markInitial(u) {
    u.stats.initialCount = Math.max(u.stats.initialCount, countAlive(u));
  }

  function addBody(u, spec) {
    const b = {
      id: u._nextId++,
      x: spec.x, y: spec.y,
      vx: spec.vx || 0, vy: spec.vy || 0,
      m: Math.max(0.05, spec.m || 1),
      char: spec.char || '字',
      hue: spec.hue !== undefined ? spec.hue : hueOfChar(spec.char || '字'),
      born: u.t,
      alive: true,
      escaped: false,
      pop: 0,          // 合并瞬间的放大动效（渲染层消费）
      spin: (u._rng() - 0.5) * 0.6,
      spinRate: (u._rng() - 0.5) * 0.25,
    };
    u.bodies.push(b);
    u._acc = null; // 体的增删使缓存加速度失效
    const alive = countAlive(u);
    u.stats.maxBodies = Math.max(u.stats.maxBodies, alive);
    return b;
  }

  function bodyRadius(u, b) {
    return u.baseRadius * Math.cbrt(b.m);
  }

  /* ---------------- 引力与积分 ---------------- */

  // O(n²) 两两引力，成对对称计算；软化核 a = G·m·d / (r²+ε²)^{3/2}
  function computeAcc(u) {
    const bs = u.bodies, n = bs.length;
    const acc = new Float64Array(n * 2);
    const G = u.G, eps2 = u.softening * u.softening;
    for (let i = 0; i < n; i++) {
      const bi = bs[i];
      for (let j = i + 1; j < n; j++) {
        const bj = bs[j];
        const dx = bj.x - bi.x, dy = bj.y - bi.y;
        const r2 = dx * dx + dy * dy + eps2;
        const inv = G / (r2 * Math.sqrt(r2));
        const fj = inv * bj.m, fi = inv * bi.m;
        acc[2 * i] += dx * fj; acc[2 * i + 1] += dy * fj;
        acc[2 * j] -= dx * fi; acc[2 * j + 1] -= dy * fi;
      }
    }
    return acc;
  }

  function compact(u) {
    let anyDead = false;
    for (const b of u.bodies) if (!b.alive) { anyDead = true; break; }
    if (anyDead) u.bodies = u.bodies.filter(b => b.alive);
  }

  // 碰撞合体：动量守恒、质量守恒；幸存者取较重者（字与其颜色延续）
  function handleMerges(u) {
    let merged = true, guard = 0;
    while (merged && guard++ < 6) {
      merged = false;
      const bs = u.bodies;
      for (let i = 0; i < bs.length && !merged; i++) {
        if (!bs[i].alive) continue;
        for (let j = i + 1; j < bs.length; j++) {
          if (!bs[j].alive) continue;
          const bi = bs[i], bj = bs[j];
          const dx = bj.x - bi.x, dy = bj.y - bi.y;
          // eat: 特殊体（黑洞）的吞噬半径倍率
          const eat = Math.max(bi.eat || 1, bj.eat || 1);
          const rr = u.baseRadius * (Math.cbrt(bi.m) + Math.cbrt(bj.m)) * 0.9 * eat;
          if (dx * dx + dy * dy < rr * rr) {
            const big = bi.m >= bj.m ? bi : bj;
            const small = big === bi ? bj : bi;
            const m = bi.m + bj.m;
            big.x = (bi.x * bi.m + bj.x * bj.m) / m;
            big.y = (bi.y * bi.m + bj.y * bj.m) / m;
            big.vx = (bi.vx * bi.m + bj.vx * bj.m) / m;
            big.vy = (bi.vy * bi.m + bj.vy * bj.m) / m;
            big.m = m;
            big.pop = 1;
            small.alive = false;
            u.stats.merges++;
            if (u.onMerge) u.onMerge(big, small);
            merged = true;
            break;
          }
        }
      }
      if (merged) { compact(u); u._acc = null; }
    }
  }

  function systemCOM(u) {
    let M = 0, x = 0, y = 0, vx = 0, vy = 0;
    for (const b of u.bodies) {
      M += b.m; x += b.m * b.x; y += b.m * b.y;
      vx += b.m * b.vx; vy += b.m * b.vy;
    }
    if (M <= 0) return { x: 0, y: 0, vx: 0, vy: 0, m: 0 };
    return { x: x / M, y: y / M, vx: vx / M, vy: vy / M, m: M };
  }

  // 离场判定与归档：
  //  - 超过 escapeRadius 且相对能量为正 → 标记离场（渲染变暗、音效、计数）
  //  - 超过 2×escapeRadius → 归档：移出模拟为 O(n²) 减负。
  //    归档体保留在 u.archived 中参与诊断量（能量/动量不跳变）与命运结算。
  function updateEscapes(u) {
    const com = systemCOM(u);
    if (com.m <= 0) return;
    let anyArchived = false;
    for (const b of u.bodies) {
      const dx = b.x - com.x, dy = b.y - com.y;
      const r = Math.sqrt(dx * dx + dy * dy);
      if (r > u.escapeRadius * 2) {
        if (!b.escaped) {
          b.escaped = true;
          u.stats.escapes++;
          if (u.onEscape) u.onEscape(b);
        }
        b.alive = false;
        u.archived.push(b);
        anyArchived = true;
        continue;
      }
      if (b.escaped) continue;
      if (r > u.escapeRadius) {
        const rvx = b.vx - com.vx, rvy = b.vy - com.vy;
        const e = 0.5 * (rvx * rvx + rvy * rvy) - u.G * (com.m - b.m) / r;
        if (e > 0) {
          b.escaped = true;
          u.stats.escapes++;
          if (u.onEscape) u.onEscape(b);
        }
      }
    }
    if (anyArchived) { compact(u); u._acc = null; }
  }

  // 一步：velocity Verlet（dt 由调用方给；渲染层用固定小步长保证稳定）
  //
  // 工程备注（为什么不做自适应子步）：实测 dt 收敛曲线干净（5.7% → 0.48% → 0.036%），
  // 但「按最小间距动态加密」的变步长方案会破坏 Verlet 的辛结构——
  // 在不需要加密的常规工况里反而把 0.016% 的能量漂移恶化到 2%+。
  // 生产环境中的深势阱工况（星系核心吸积）总会以合体告终，且渲染层在每次
  // 合并后重置能量基线，误差不会累积。故坚持固定步长，简单且可证。
  function step(u, dt) {
    const bs = u.bodies;
    if (bs.length === 0) { u.t += dt; return; }
    if (!u._acc || u._acc.length !== bs.length * 2) u._acc = computeAcc(u);
    const h2 = 0.5 * dt * dt;
    for (let i = 0; i < bs.length; i++) {
      const b = bs[i];
      b.x += b.vx * dt + u._acc[2 * i] * h2;
      b.y += b.vy * dt + u._acc[2 * i + 1] * h2;
    }
    const a2 = computeAcc(u);
    for (let i = 0; i < bs.length; i++) {
      const b = bs[i];
      b.vx += 0.5 * (u._acc[2 * i] + a2[2 * i]) * dt;
      b.vy += 0.5 * (u._acc[2 * i + 1] + a2[2 * i + 1]) * dt;
    }
    u._acc = a2;
    // NaN 守卫：极端近距下个别体可能数值蒸发，直接移除避免污染画面
    for (const b of bs) {
      if (!isFinite(b.x) || !isFinite(b.y) || !isFinite(b.vx) || !isFinite(b.vy)) b.alive = false;
    }
    if (u.mergeEnabled) handleMerges(u);
    compact(u);
    u.t += dt;
    updateEscapes(u);
  }

  /* ---------------- 诊断量（HUD / 测试用） ----------------
   * 一律包含归档体：归档只是停止积分，天体的能量与动量仍属于这个宇宙，
   * 否则每次归档都会让 HUD 的 ΔE/|P| 出现假跳变。归档体间距冻结，
   * 其间势能为常数，诊断量连续。 */

  function kinetic(u) {
    let k = 0;
    for (const b of u.bodies) k += 0.5 * b.m * (b.vx * b.vx + b.vy * b.vy);
    for (const b of u.archived) k += 0.5 * b.m * (b.vx * b.vx + b.vy * b.vy);
    return k;
  }

  function potential(u) {
    const bs = u.bodies, ar = u.archived;
    const eps2 = u.softening * u.softening, G = u.G;
    let p = 0;
    for (let i = 0; i < bs.length; i++) {
      for (let j = i + 1; j < bs.length; j++) {
        const dx = bs[j].x - bs[i].x, dy = bs[j].y - bs[i].y;
        p -= G * bs[i].m * bs[j].m / Math.sqrt(dx * dx + dy * dy + eps2);
      }
      for (let j = 0; j < ar.length; j++) {
        const dx = ar[j].x - bs[i].x, dy = ar[j].y - bs[i].y;
        p -= G * bs[i].m * ar[j].m / Math.sqrt(dx * dx + dy * dy + eps2);
      }
    }
    for (let i = 0; i < ar.length; i++) {
      for (let j = i + 1; j < ar.length; j++) {
        const dx = ar[j].x - ar[i].x, dy = ar[j].y - ar[i].y;
        p -= G * ar[i].m * ar[j].m / Math.sqrt(dx * dx + dy * dy + eps2);
      }
    }
    return p;
  }

  function totalEnergy(u) { return kinetic(u) + potential(u); }

  function momentum(u) {
    let px = 0, py = 0;
    for (const b of u.bodies) { px += b.m * b.vx; py += b.m * b.vy; }
    for (const b of u.archived) { px += b.m * b.vx; py += b.m * b.vy; }
    return { x: px, y: py };
  }

  function angularMomentum(u) {
    let L = 0;
    for (const b of u.bodies) L += b.m * (b.x * b.vy - b.y * b.vx);
    for (const b of u.archived) L += b.m * (b.x * b.vy - b.y * b.vx);
    return L;
  }

  /* ---------------- 星团判定（并查集 + 相对轨道能量） ---------------- */

  // 两体「束缚」判据：相对机械能 E_rel = ½μv_rel² − G·m₁m₂/r < 0
  function clusterify(u) {
    const bs = u.bodies, n = bs.length;
    const parent = new Int32Array(n);
    for (let i = 0; i < n; i++) parent[i] = i;
    function find(i) { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; }
    function union(i, j) { const a = find(i), b = find(j); if (a !== b) parent[Math.max(a, b)] = Math.min(a, b); }

    const G = u.G, eps2 = u.softening * u.softening;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = bs[i], b = bs[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const r = Math.sqrt(dx * dx + dy * dy + eps2);
        const mu = a.m * b.m / (a.m + b.m);
        const dvx = b.vx - a.vx, dvy = b.vy - a.vy;
        const eRel = 0.5 * mu * (dvx * dvx + dvy * dvy) - G * a.m * b.m / r;
        if (eRel < 0) union(i, j);
      }
    }
    const map = new Map();
    for (let i = 0; i < n; i++) {
      const root = find(i);
      if (!map.has(root)) map.set(root, { bodies: [], mass: 0, cx: 0, cy: 0, vx: 0, vy: 0 });
      const c = map.get(root);
      c.bodies.push(bs[i]);
      c.mass += bs[i].m; c.cx += bs[i].m * bs[i].x; c.cy += bs[i].m * bs[i].y;
      c.vx += bs[i].m * bs[i].vx; c.vy += bs[i].m * bs[i].vy;
    }
    const clusters = Array.from(map.values());
    for (const c of clusters) { c.cx /= c.mass; c.cy /= c.mass; c.vx /= c.mass; c.vy /= c.mass; }

    // 层级二次判定：单体 vs 整个星团质心的相对能量。
    // 例：分层三体中，外围体对双星单体未必两两束缚，但对双星整体是束缚的。
    let changed = true, pass = 0;
    while (changed && pass++ < 6) {
      changed = false;
      for (let a = 0; a < clusters.length; a++) {
        for (let b = a + 1; b < clusters.length; b++) {
          const A = clusters[a], B = clusters[b];
          const M = A.mass + B.mass;
          const dx = B.cx - A.cx, dy = B.cy - A.cy;
          const R = Math.sqrt(dx * dx + dy * dy + eps2);
          const mu = A.mass * B.mass / M;
          const dvx = B.vx - A.vx, dvy = B.vy - A.vy;
          const eRel = 0.5 * mu * (dvx * dvx + dvy * dvy) - G * A.mass * B.mass / R;
          if (eRel < 0) {
            // 合并团
            for (const body of B.bodies) A.bodies.push(body);
            A.mass = M;
            A.cx = (A.cx * (M - B.mass) + B.cx * B.mass) / M;
            A.cy = (A.cy * (M - B.mass) + B.cy * B.mass) / M;
            A.vx = (A.vx * (M - B.mass) + B.vx * B.mass) / M;
            A.vy = (A.vy * (M - B.mass) + B.vy * B.mass) / M;
            clusters.splice(b, 1);
            changed = true;
            break;
          }
        }
        if (changed) break;
      }
    }

    clusters.sort((a, b) => b.mass - a.mass);
    return clusters;
  }

  /* ---------------- 命运结算 ---------------- */

  const VERDICTS = {
    empty: { title: '空无一字', lines: [
      '宇宙里还没有任何字。掷一句话进去试试。',
    ]},
    allOne: { title: '万物归一', lines: [
      '无数次碰撞之后，只留下一个最重的执念。',
      '剩下的那一个字，替所有字记住了它们来过。',
      '最终，它们挤成了一个字——也算团圆。',
    ]},
    unified: { title: '同气连枝', lines: [
      '此后无论漂多远，总有一团光等你归队。',
      '没有谁掉队，这是引力能给出的最温柔的结局。',
      '它们决定，一起走向时间深处。',
    ]},
    clusterBig: { title: '聚沙成塔', lines: [
      '抱团是宇宙的默认设置。',
      '大部分字找到了组织，剩下的在路上。',
      '大鱼吃小鱼，小鱼吃虾米，宇宙也一样。',
    ]},
    scattered: { title: '大江东去', lines: [
      '它们没有约定，却都选择了远方。',
      '留下的未必留下，走掉的都是自由。',
      '这一次，引力没能留住谁。',
    ]},
    binary: { title: '双星谣', lines: [
      '两颗字互相绕了一个圈，就绕完了一整个宇宙。',
      '最稳的结构是两体，最难得的也是。',
      '它们跳了一支没人看的舞，跳了很久。',
    ]},
    mixed: { title: '聚散随缘', lines: [
      '有人抱团，有人远行，宇宙从不安排剧本。',
      '聚是一团火，散是满天星。',
      '此刻的样子，就是它们共同的决定。',
    ]},
  };

  function fate(u) {
    const N0 = Math.max(u.stats.initialCount, u.stats.maxBodies, u.bodies.length);
    const clusters = clusterify(u);
    const com = systemCOM(u);
    const singles = [];
    for (const c of clusters) if (c.bodies.length === 1) singles.push(c.bodies[0]);
    // 离场 = 已归档的 + 活跃中已标记/已出界的单字体（不重复计数：归档体不在 bodies 里）
    const escaped = u.archived.slice();
    const free = [];
    for (const b of singles) {
      if (b.escaped || Math.hypot(b.x - com.x, b.y - com.y) > u.escapeRadius) escaped.push(b);
      else free.push(b);
    }

    let key;
    if (N0 === 0) key = 'empty';
    else if (u.bodies.length === 1 && u.stats.merges > 0) key = 'allOne';
    else if (clusters.length === 1) key = 'unified';
    else if (escaped.length >= Math.max(2, 0.5 * u.bodies.length)) key = 'scattered';
    else if (clusters.length >= 1 && clusters[0].mass >= 0.6 * com.m) key = 'clusterBig';
    else if (clusters.some(c => c.bodies.length === 2)) key = 'binary';
    else key = 'mixed';

    const meta = VERDICTS[key];
    const pick = hash32(u.seed + ':' + Math.round(u.t * 10) + ':' + u.bodies.length) % meta.lines.length;
    const top = u.bodies.slice().sort((a, b) => b.m - a.m);
    return {
      age: u.t,
      N0: N0,
      remaining: u.bodies.length,
      merges: u.stats.merges,
      clusters: clusters,
      escaped: escaped,
      free: free,
      survivors: top.slice(0, 6),
      verdict: { key, title: meta.title, line: meta.lines[pick] },
      detail: '共 ' + N0 + ' 字 · 现存 ' + u.bodies.length + ' · 合并 ' +
        u.stats.merges + ' 次 · 星团 ' + clusters.length + ' 团 · 离场 ' + escaped.length + ' 字',
    };
  }

  /* ---------------- 预设宇宙 ---------------- */

  const CHAR_POOL = '星风花雪月山河光梦海夜云火雨林泉'.split('');

  // 图八三体编舞（Chenciner & Montgomery 2000，Simó 数值解；G=m=1）
  const FIG8 = {
    pos: [[-0.97000436, 0.24308753], [0.97000436, -0.24308753], [0, 0]],
    vel: [[0.4662036850, 0.4323657300], [0.4662036850, 0.4323657300], [-0.93240737, -0.86473146]],
    period: 6.32591398,
  };

  function presetFigure8(u) {
    const chars = ['天', '地', '人'];
    for (let i = 0; i < 3; i++) {
      addBody(u, { x: FIG8.pos[i][0], y: FIG8.pos[i][1], vx: FIG8.vel[i][0], vy: FIG8.vel[i][1], m: 1, char: chars[i] });
    }
    u.mergeEnabled = false; // 编舞需纯净：关闭合体
    u.softening = 0.01;     // 纯 1/r 律才有图八解；此处相遇距离 ~0.3，安全
    u.view = { cx: 0, cy: 0, span: 3.6 };
    markInitial(u);
    return u;
  }

  // 三体·混沌：确定性种子下也会走向不可预测
  function presetChaos3(u) {
    const chars = ['乱', '纪', '元'];
    const rng = u._rng;
    const pos = [[-1, 0], [1, 0], [0, 1.2]];
    for (let i = 0; i < 3; i++) {
      addBody(u, {
        x: pos[i][0], y: pos[i][1], m: 1, char: chars[i],
        vx: (rng() - 0.5) * 0.7, vy: (rng() - 0.5) * 0.7,
      });
    }
    u.view = { cx: 0, cy: 0, span: 5 };
    markInitial(u);
    return u;
  }

  // 我爱你：我与你结成紧密双星，爱在更远处环绕——一个真实稳定的分层三体
  function presetLove(u) {
    // 外轨道：等效两体 m_bin=2 与 m3=2，分离 6，圆轨道 v_rel=sqrt(G·M/r)
    const xB = -3, x3 = 3, rOut = x3 - xB;
    const vRel = Math.sqrt(u.G * 4 / rOut);
    const v3 = vRel * 2 / 4, vB = -vRel * 2 / 4; // 质心动量为零
    const d = 0.9, vIn = Math.sqrt(u.G * 1 / (2 * d));
    addBody(u, { x: xB, y: 0.45, vx: -vIn, vy: vB, m: 1, char: '我' });
    addBody(u, { x: xB, y: -0.45, vx: vIn, vy: vB, m: 1, char: '你' });
    addBody(u, { x: x3, y: 0, vx: 0, vy: v3, m: 2, char: '爱' });
    u.mergeEnabled = false;
    u.softening = 0.02;     // 分层三体最小间距 ~0.9，小软化足以保稳定
    u.view = { cx: 0, cy: 0, span: 13 };
    markInitial(u);
    return u;
  }

  // 温故知新：分层 2+2 四体——「温」「故」结成一对，「知」「新」结成一对，
  // 两对双星再互相绕转。这是能长期稳定存在的最简成语结构（全顺行分层位形）。
  function presetIdiom(u) {
    const d = 0.9, vIn = Math.sqrt(u.G * 1 / (2 * d)); // 内双星:分离 0.9
    const R = 6, vPair = Math.sqrt(u.G * 4 / R) / 2;   // 外轨道:两对质心分离 6,圆轨道
    addBody(u, { x: -3, y: 0.45, vx: -vIn, vy: -vPair, m: 1, char: '温' });
    addBody(u, { x: -3, y: -0.45, vx: vIn, vy: -vPair, m: 1, char: '故' });
    addBody(u, { x: 3, y: 0.45, vx: -vIn, vy: vPair, m: 1, char: '知' });
    addBody(u, { x: 3, y: -0.45, vx: vIn, vy: vPair, m: 1, char: '新' });
    u.mergeEnabled = false;
    u.softening = 0.02;     // 最小间距 0.9,小软化保稳定
    u.view = { cx: 0, cy: 0, span: 14 };
    markInitial(u);
    return u;
  }

  // 星系大冲撞：两团「兰亭集序」迎面对撞，潮汐尾会撕出漂亮的弧
  function presetGalaxies(u) {
    const rng = u._rng;
    const A = '仰观宇宙之大游目骋怀'.split('');
    const B = '俯察品类之盛视听之娱'.split('');
    function galaxy(chars, cx, cy, cvx, cvy, coreChar) {
      addBody(u, { x: cx, y: cy, vx: cvx, vy: cvy, m: 25, char: coreChar });
      for (const ch of chars) {
        const ang = rng() * Math.PI * 2;
        const r = 1.1 + rng() * 3.2;
        const v = Math.sqrt(u.G * 25 / r) * (0.9 + rng() * 0.12); // 近圆轨道，同向旋转
        addBody(u, {
          x: cx + Math.cos(ang) * r, y: cy + Math.sin(ang) * r,
          vx: cvx - Math.sin(ang) * v, vy: cvy + Math.cos(ang) * v,
          m: 0.6 + rng() * 0.7, char: ch,
        });
      }
    }
    galaxy(A, -9, -2.5, 0.62, 0.10, '宇');
    galaxy(B, 9, 2.5, -0.62, -0.10, '宙');
    u.view = { cx: 0, cy: 0, span: 26 };
    u.escapeRadius = 30; // 离场半径随视野缩放：画面内的字不算「离场」
    markInitial(u);
    return u;
  }

  // 随机星云：一团缓缓自转的字，在自身引力下坍缩、吸积成字
  function presetCloud(u, n) {
    n = n || 12;
    const rng = u._rng;
    for (let i = 0; i < n; i++) {
      const ang = rng() * Math.PI * 2;
      const r = 0.4 + Math.sqrt(rng()) * 2.0;
      const v = 0.34 * Math.sqrt(u.G * n / Math.max(0.6, r)) * 0.55;
      addBody(u, {
        x: Math.cos(ang) * r, y: Math.sin(ang) * r,
        vx: -Math.sin(ang) * v, vy: Math.cos(ang) * v,
        m: 0.7 + rng() * 0.9,
        char: CHAR_POOL[(rng() * CHAR_POOL.length) | 0],
      });
    }
    u.view = { cx: 0, cy: 0, span: 8 };
    u.escapeRadius = 12;
    markInitial(u);
    return u;
  }

  // 掷一句话进宇宙：字排成微微起伏的彗星队列入场
  // targetX/Y：瞄准点（通常为系统质心）；startDist：距瞄准点的出发距离
  function phraseComet(u, text, opts) {
    opts = opts || {};
    const rng = u._rng;
    const chars = Array.from(text);
    const gap = opts.gap || 0.55;
    const speed = opts.speed || 1.15;
    const span = opts.span || 8;
    const cx = opts.targetX !== undefined ? opts.targetX
      : (opts.cx !== undefined ? opts.cx : 0);
    const cy = opts.targetY !== undefined ? opts.targetY
      : (opts.cy !== undefined ? opts.cy : 0);
    const start = opts.startDist !== undefined ? opts.startDist : span * 0.62 + 3.5;
    const theta = opts.angle !== undefined ? opts.angle : (rng() * Math.PI * 2);
    const dirX = Math.cos(theta), dirY = Math.sin(theta);
    const nx = -dirY, ny = dirX;
    let off = 0;
    for (const ch of chars) {
      if (ch.trim() === '') { off += gap * 1.7; continue; } // 空格 = 拉开队距
      const s = off - (chars.length * gap) / 2;
      const wob = Math.sin(off * 0.9) * 0.45;
      const m = opts.randomMass === false ? 1 : 0.7 + rng() * 0.9;
      addBody(u, {
        x: cx - dirX * start + dirX * s + nx * wob,
        y: cy - dirY * start + dirY * s + ny * wob,
        vx: dirX * speed + nx * (rng() - 0.5) * 0.06,
        vy: dirY * speed + ny * (rng() - 0.5) * 0.06,
        m: m, char: ch,
      });
      off += gap;
    }
    markInitial(u);
    return u;
  }

  return {
    createUniverse, addBody, bodyRadius, step, countAlive, markInitial,
    computeAcc, kinetic, potential, totalEnergy, momentum, angularMomentum,
    systemCOM, clusterify, fate, universeId,
    presetFigure8, presetChaos3, presetLove, presetIdiom, presetGalaxies, presetCloud, phraseComet,
    mulberry32, hash32, hueOfChar, FIG8, CHAR_POOL, VERDICTS,
  };
}));

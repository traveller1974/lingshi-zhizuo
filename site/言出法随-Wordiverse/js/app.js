/* ============================================================
 * 言出法随 · Wordiverse —— app.js
 * 主程序：宇宙生成 / 渲染循环 / 相机 / 交互 / 演化 / 导出
 * ============================================================ */
'use strict';

/* ---------- DOM ---------- */
const $ = (s) => document.querySelector(s);
const canvas = $('#space');
const ctx = canvas.getContext('2d');
const introEl = $('#intro');
const inputEl = $('#sentenceInput');
const inputBar = $('#inputbar');
const dossierEl = $('#dossier');
const toastEl = $('#toast');
const mythModal = $('#mythModal');
const historyDrawer = $('#historyDrawer');

const REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const SERIF = '"Songti SC","STSong","STZhongsong","SimSun","Noto Serif SC",serif';

/* ---------- 全局状态 ---------- */
const state = {
  universe: null,
  time: 0,
  speed: 1,
  paused: false,
  focus: null,        // {kind:'planet'|'star', idx}
  follow: false,
  evo: null,          // {t} 演化进度 0..1
  afterlife: false,
  mode: 'intro',
  cam: { x: 0, y: 0, zoom: 1, tx: 0, ty: 0, tzoom: 1 },
};
const ambience = new Ambience();
const meteors = [];   // 氛围流星（纯装饰，不属于宇宙种子）


/* ---------- 序幕背景（无宇宙时） ---------- */
const prologue = {
  nebula: makeNebula(new RNG('言出法随·序幕'), 258),
  starfield: makeStarfield(new RNG('言出法随·序幕星野'), 260),
};

/* ---------- 画布尺寸 ---------- */
let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = W * DPR; canvas.height = H * DPR;
  canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
}
window.addEventListener('resize', resize);
resize();

/* ---------- 渲染 ---------- */
function w2s(wx, wy) {
  return [(wx - state.cam.x) * state.cam.zoom + W / 2, (wy - state.cam.y) * state.cam.zoom + H / 2];
}

function drawBackground(g, uni, t) {
  /* 星云：轻视差 */
  const nb = uni ? uni.nebula : prologue.nebula;
  const ox = -state.cam.x * 0.04, oy = -state.cam.y * 0.04;
  const cover = Math.max(W, H) * 1.12;
  g.drawImage(nb, (W - cover) / 2 + ox, (H - cover) / 2 + oy, cover, cover);

  /* 星野 */
  const stars = uni ? uni.starfield : prologue.starfield;
  const amp = REDUCED ? 0 : 1;
  for (const s of stars) {
    let sx = (s.x * W - state.cam.x * s.z * 0.12) % W;
    if (sx < 0) sx += W;
    let sy = (s.y * H - state.cam.y * s.z * 0.12) % H;
    if (sy < 0) sy += H;
    const tw = 0.55 + 0.45 * Math.sin(t * s.tws + s.tw) * amp;
    g.globalAlpha = clamp(0.25 + s.z * 0.55 * tw, 0, 1);
    g.fillStyle = s.col;
    g.beginPath();
    g.arc(sx, sy, s.size * (s.z * 0.7 + 0.3), 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;

  /* 流星 */
  for (const m of meteors) {
    const a = Math.sin((1 - m.life / m.maxLife) * Math.PI);
    const tx = m.x - m.vx * 0.13, ty = m.y - m.vy * 0.13;
    const grad = g.createLinearGradient(m.x, m.y, tx, ty);
    grad.addColorStop(0, `rgba(222,236,255,${0.85 * a})`);
    grad.addColorStop(1, 'rgba(222,236,255,0)');
    g.strokeStyle = grad;
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(m.x, m.y);
    g.lineTo(tx, ty);
    g.stroke();
  }
}

function drawMoon(g, m, x, y, starDir) {
  const r = m.R * state.cam.zoom;
  const grad = g.createRadialGradient(x - (starDir ? starDir.x : -0.4) * r * 0.5, y - (starDir ? starDir.y : -0.4) * r * 0.5, r * 0.2, x, y, r);
  grad.addColorStop(0, '#b8b2a8');
  grad.addColorStop(0.7, '#6e6a62');
  grad.addColorStop(1, '#26241f');
  g.fillStyle = grad;
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
}

function evoState() {
  /* 返回演化参数：恒星缩放 / 颜色 / 行星灼烧 / 白矮星 */
  const evo = state.evo;
  if (!evo) return null;
  const t = evo.t;
  const st = { starScale: 1, starColor: null, core: '#ffffff', flash: 0, shells: null, dwarf: false };
  if (t < 0.52) {
    st.starScale = 1 + easeInOut(clamp((t - 0.08) / 0.42, 0, 1)) * 3.6;
    const red = clamp((t - 0.15) / 0.3, 0, 1);
    st.starColor = mixHex(state.universe.star.color, '#ff5a3a', red);
    st.core = mixHex('#ffffff', '#ffd0a8', red);
  } else {
    st.dwarf = true;
    st.starScale = 0.09;
    st.starColor = '#cfe0ff';
    st.core = '#ffffff';
    st.flash = clamp(1 - (t - 0.52) / 0.06, 0, 1);
    st.shells = { r: (t - 0.52) * 2600, alpha: clamp(1 - (t - 0.52) / 0.42, 0, 1) };
  }
  st.burnAt = (i, zone) => {
    if (zone === 'outer') return 0;   // 外侧远星由 frost 处理
    const start = 0.24 + (i % 4) * 0.045;
    const v = clamp((t - start) / 0.2, 0, 1);
    return zone === 'hab' ? v * 0.85 : v;
  };
  st.frostAt = (zone) => (t > 0.55 && zone === 'outer' ? clamp((t - 0.55) / 0.25, 0, 1) * 0.9 : 0);
  return st;
}

const EVO_CAPTIONS = [
  [0.02, '快进十亿年。恒星开始变老。'],
  [0.26, '它膨胀成了红巨星，吞下最内侧的行星。'],
  [0.50, '核心坍缩——'],
  [0.56, '一颗白矮星，和满轨道冷却的余烬。'],
  [0.80, '余烬渐冷。写下新的第一句话，宇宙就会重新开始。'],
];

/* 单颗行星完整绘制：卫星前后遮挡 + 行星环 + 名牌 + 选中环 */
function drawPlanetFull(g, uni, i, t, evo) {
  const p = uni.planets[i];
  const [px, py] = w2s(p.x, p.y);
  /* 凝结弹出动画 */
  const pop = p._born ? Math.min(1, (t - p._born) / 0.6) : 1;
  const R = p.R * state.cam.zoom * (0.72 + 0.28 * easeOutCubic(pop));
  if (px < -R * 4 || px > W + R * 4 || py < -R * 4 || py > H + R * 4) return;

  const dl = Math.hypot(p.x, p.y) || 1;           // 星光来向：星 → 行星
  const starDir = { x: p.x / dl, y: p.y / dl };
  const burn = evo ? evo.burnAt(i, p.zone) : 0;
  const frost = evo ? evo.frostAt(p.zone) : 0;
  const focused = state.focus && state.focus.kind === 'planet' && state.focus.idx === i;

  /* 轨道平面上的前后：sin>0 为近侧（画在恒星/行星之前） */
  const drawMoonAt = (m) => {
    const mx = px + Math.cos(m.angle) * m.dist * state.cam.zoom;
    const my = py + Math.sin(m.angle) * m.dist * state.cam.zoom * 0.6;
    drawMoon(g, m, mx, my, starDir);
  };

  for (const m of p.moons) if (Math.sin(m.angle) < 0) drawMoonAt(m);
  if (p.ringBands) drawRing(g, p, px, py, R, 'back');
  drawPlanetBody(g, p, px, py, R, p.rot, starDir, { burn, frost });
  if (burn < 0.7 && pop > 0.35) drawAtmosphere(g, p, px, py, R);
  if (p.ringBands) drawRing(g, p, px, py, R, 'front');
  for (const m of p.moons) if (Math.sin(m.angle) >= 0) drawMoonAt(m);

  /* 名牌 */
  if ((state.cam.zoom > 0.85 || focused) && pop > 0.5) {
    g.font = `${REDUCED ? 12 : 12.5}px ${SERIF}`;
    g.textAlign = 'center';
    g.globalAlpha = pop;
    g.fillStyle = focused ? 'rgba(232,214,178,0.95)' : 'rgba(200,210,235,0.6)';
    g.fillText(p.name, px, py + Math.max(R, 12) + 18);
    g.globalAlpha = 1;
  }
  if (focused) {
    g.save();
    g.strokeStyle = 'rgba(216,180,120,0.8)';
    g.setLineDash([5, 6]);
    g.lineDashOffset = -t * 12;
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(px, py, Math.max(R + 12, 20), 0, Math.PI * 2);
    g.stroke();
    g.restore();
  }
}

function drawComet(g, uni, t) {
  const c = uni.comet;
  if (!c || !c.r) return;
  const [cx0, cy0] = w2s(0, 0);
  const [sx, sy] = w2s(c.x, c.y);
  /* 尾长反比于日距 */
  const L = clamp(26000 / (c.r + 60), 40, 300) * state.cam.zoom * (state.evo ? 0.3 : 1);
  const dl = Math.hypot(c.x, c.y) || 1;
  let tx = c.x / dl, ty = (c.y / dl) * 0.55;
  const tl = Math.hypot(tx, ty) || 1;
  tx /= tl; ty /= tl;
  const headR = Math.max(2.2, 3.2 * state.cam.zoom);

  /* 尘埃尾（暖白，微弯）+ 离子尾（青，笔直） */
  for (const [dx, dy, col, wMul] of [
    [tx, ty, 'rgba(216,196,170,0.4)', 1],
    [tx * 0.985 + ty * 0.12, ty * 0.985 - tx * 0.12, 'rgba(150,220,230,0.35)', 0.55],
  ]) {
    const grad = g.createLinearGradient(sx, sy, sx + dx * L, sy + dy * L);
    grad.addColorStop(0, col);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.strokeStyle = grad;
    g.lineWidth = headR * 2.2 * wMul;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(sx, sy);
    g.lineTo(sx + dx * L, sy + dy * L);
    g.stroke();
  }
  /* 彗头 */
  const hg = g.createRadialGradient(sx, sy, 0, sx, sy, headR * 3.2);
  hg.addColorStop(0, 'rgba(235,244,255,0.95)');
  hg.addColorStop(0.4, 'rgba(190,214,240,0.4)');
  hg.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = hg;
  g.beginPath();
  g.arc(sx, sy, headR * 3.2, 0, Math.PI * 2);
  g.fill();
}

function render() {
  const g = ctx;
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  const uni = state.universe;
  const t = performance.now() / 1000;
  const evo = uni ? evoState() : null;

  g.fillStyle = '#04060e';
  g.fillRect(0, 0, W, H);
  drawBackground(g, uni, t);

  if (!uni) return;

  /* 轨道线（与真实轨迹同形：纵向压扁 0.55） */
  const [sx0, sy0] = w2s(0, 0);
  for (let i = 0; i < uni.planets.length; i++) {
    const p = uni.planets[i];
    const focused = state.focus && state.focus.kind === 'planet' && state.focus.idx === i;
    g.strokeStyle = focused ? 'rgba(216,180,120,0.35)' : 'rgba(150,170,220,0.10)';
    g.lineWidth = 1;
    g.beginPath();
    g.ellipse(sx0, sy0, p.a * state.cam.zoom, p.a * 0.55 * state.cam.zoom, 0, 0, Math.PI * 2);
    g.stroke();
  }

  /* 演化星云壳 */
  if (evo && evo.shells && evo.shells.alpha > 0) {
    const hues = [uni.hue, (uni.hue + 40) % 360, (uni.hue + 320) % 360];
    for (let k = 0; k < 3; k++) {
      const rr = evo.shells.r * (0.7 + k * 0.22) * state.cam.zoom;
      if (rr < 2) continue;
      const grad = g.createRadialGradient(sx0, sy0, Math.max(0, rr * 0.82), sx0, sy0, rr);
      grad.addColorStop(0, `hsla(${hues[k]},70%,60%,0)`);
      grad.addColorStop(0.75, `hsla(${hues[k]},75%,62%,${0.30 * evo.shells.alpha})`);
      grad.addColorStop(0.95, `hsla(${hues[k]},80%,70%,${0.14 * evo.shells.alpha})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(sx0, sy0, rr, 0, Math.PI * 2); g.fill();
    }
  }

  /* 彗星按深度分侧：远侧画在行星之下，近侧画在恒星之上 */
  if (uni.comet && uni.comet.y < 0) drawComet(g, uni, t);

  /* 行星按伪 3D 深度分两批：远侧 → 恒星 → 近侧（近侧行星遮挡恒星） */
  for (let i = 0; i < uni.planets.length; i++) {
    if (uni.planets[i].y < 0) drawPlanetFull(g, uni, i, t, evo);
  }

  /* 恒星 */
  const starParams = {
    scaleMul: evo ? evo.starScale : 1,
    color: evo && evo.starColor ? evo.starColor : uni.star.color,
    core: evo ? evo.core : '#ffffff',
  };
  drawStar(g, uni.star, sx0, sy0, uni.star.R * state.cam.zoom, t, starParams);

  if (uni.comet && uni.comet.y >= 0) drawComet(g, uni, t);

  for (let i = 0; i < uni.planets.length; i++) {
    if (uni.planets[i].y >= 0) drawPlanetFull(g, uni, i, t, evo);
  }

  /* 坍缩闪光 */
  if (evo && evo.flash > 0) {
    g.fillStyle = `rgba(255,255,255,${evo.flash * 0.85})`;
    g.fillRect(0, 0, W, H);
  }

  /* 恒星名牌 */
  if (state.cam.zoom < 0.9 || (state.focus && state.focus.kind === 'star')) {
    g.font = `13px ${SERIF}`;
    g.textAlign = 'center';
    g.fillStyle = 'rgba(232,214,178,0.8)';
    g.fillText(uni.star.name, sx0, sy0 + uni.star.R * state.cam.zoom * (evo ? evo.starScale : 1) + 24);
  }
}

/* ---------- 主循环 ---------- */
let lastT = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  const uni = state.universe;

  /* 时间推进 */
  if (uni && !state.paused) {
    const sp = state.speed;
    state.time += dt * sp;
    for (const p of uni.planets) {
      p.angle = p.angle0 + p.angVel * state.time;
      p.x = Math.cos(p.angle) * p.a;
      p.y = Math.sin(p.angle) * p.a * 0.55;   // 轻微透视压扁，轨道呈椭圆
      p.rot = (p.rot + dt * sp * p.rotSpeed * 4) % 1;
      for (const m of p.moons) m.angle += dt * sp * m.angVel;
    }
    if (uni.comet) {
      uni.comet.angle += dt * sp * uni.comet.angVel;
      uni.comet.r = uni.comet.a * (1 - uni.comet.e * uni.comet.e) / (1 + uni.comet.e * Math.cos(uni.comet.angle));
      uni.comet.x = Math.cos(uni.comet.angle) * uni.comet.r;
      uni.comet.y = Math.sin(uni.comet.angle) * uni.comet.r * 0.55;
    }
  }

  /* 演化时间线 */
  if (state.evo) {
    state.evo.t += dt / 26;
    for (const [tt, text] of EVO_CAPTIONS) {
      if (state.evo.t >= tt && state.evo.shown < tt) {
        state.evo.shown = tt;
        showEvoCaption(text);
      }
    }
    if (state.evo.t >= 1) {
      state.evo.t = 1;
      state.afterlife = true;
      state.evo = null;
      enterAfterlife();
    }
  }

  /* 相机缓动 */
  const cam = state.cam;
  if (state.follow && state.focus && state.focus.kind === 'planet' && uni) {
    const p = uni.planets[state.focus.idx];
    cam.tx = p.x; cam.ty = p.y;
  }
  cam.x = lerp(cam.x, cam.tx, 1 - Math.pow(0.0018, dt));
  cam.y = lerp(cam.y, cam.ty, 1 - Math.pow(0.0018, dt));
  cam.zoom = lerp(cam.zoom, cam.tzoom, 1 - Math.pow(0.004, dt));

  /* 流星生成与推进 */
  if (!REDUCED) {
    const nowS = now / 1000;
    if (!state._meteorAt) state._meteorAt = nowS + 4;
    if (nowS >= state._meteorAt) {
      state._meteorAt = nowS + 7 + Math.random() * 9;
      meteors.push({
        x: Math.random() * W, y: Math.random() * H * 0.45,
        vx: (Math.random() < 0.5 ? -1 : 1) * (200 + Math.random() * 180),
        vy: 70 + Math.random() * 90,
        life: 1.1, maxLife: 1.1,
      });
    }
    for (let i = meteors.length - 1; i >= 0; i--) {
      const m = meteors[i];
      m.x += m.vx * dt; m.y += m.vy * dt; m.life -= dt;
      if (m.life <= 0) meteors.splice(i, 1);
    }
  }

  /* 演化时镜头缓慢拉远，让红巨星保持视觉主体 */
  if (state.evo && state.evo.t > 0.3) {
    cam.tzoom = lerp(cam.tzoom, 0.26, dt * 0.4);
    cam.tx = lerp(cam.tx, 0, dt * 0.5); cam.ty = lerp(cam.ty, 0, dt * 0.5);
  }

  render();
  updateTimeHud();
  requestAnimationFrame(frame);
}

/* ---------- HUD ---------- */
let _lastYear = '';
function updateTimeHud() {
  const el = $('#yearLabel');
  if (!el) return;
  let txt = '';
  if (state.universe) {
    const y = Math.floor(state.time * 2);
    txt = `${state.universe.era} · 第 ${y.toLocaleString('zh-Hans-CN')} 年`;
  }
  if (txt !== _lastYear) { el.textContent = txt; _lastYear = txt; }
}

function toast(msg, ms) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => toastEl.classList.remove('show'), ms || 2600);
}

let evoCapTimer = null;
function showEvoCaption(text) {
  const el = $('#evoCaption');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(evoCapTimer);
  evoCapTimer = setTimeout(() => el.classList.remove('show'), 5200);
}

/* ---------- 聚焦 / 图鉴 ---------- */
function selectPlanet(i) {
  state.focus = { kind: 'planet', idx: i };
  state.follow = true;
  const p = state.universe.planets[i];
  state.cam.tzoom = clamp(150 / p.R, 1.2, 7);
  renderDossier();
  dossierEl.classList.add('show');
  ambience.setFocusPlanet(i);
  if (ambience.ready && ambience.on) {
    ambience.pluckNow(ambience.targetRoot * Math.pow(2, ((i * 7) % 12) / 12) * 4);
  }
}
function selectStar() {
  state.focus = { kind: 'star' };
  state.follow = false;
  state.cam.tx = 0; state.cam.ty = 0;
  state.cam.tzoom = clamp(220 / state.universe.star.R, 1.5, 4);
  renderStarDossier();
  dossierEl.classList.add('show');
  ambience.setStar(state.universe.star.cls);
}
function unfocus() {
  state.focus = null;
  state.follow = false;
  dossierEl.classList.remove('show');
  if (state.universe) { state.cam.tx = 0; state.cam.ty = 0; state.cam.tzoom = 1; }
  if (ambience.ready) ambience.setStar(state.universe ? state.universe.star.cls : 'G');
}

function barHtml(label, v, cls) {
  return `<div class="stat"><span class="stat-label">${label}</span>
    <span class="bar"><span class="bar-fill ${cls}" style="width:${v * 10}%"></span></span>
    <span class="stat-num">${v}</span></div>`;
}

function renderDossier() {
  const p = state.universe.planets[state.focus.idx];
  const u = state.universe;
  const orbital = `距恒星 ${Math.round(p.a)} 光厘 · 公转 ${p.years.toFixed(1)} 年`;
  const civLine = p.civ ? `<div class="civ">文明印记：${p.civ.label}</div>` : '';
  const moonLine = p.moons.length ? `<div class="civ">卫星 ${p.moons.length} 颗${p.ringBands ? ' · 有环' : ''}</div>`
    : (p.ringBands ? `<div class="civ">有环</div>` : '');
  dossierEl.innerHTML = `
    <button class="close" id="dossierClose" title="关闭">✕</button>
    <canvas id="dossierPreview" width="150" height="150"></canvas>
    <div class="d-title">${p.name}</div>
    <div class="d-sub"><span class="chip">${p.def.label}</span><span class="chip dim">${escapeHtml(u.era)} ${['甲', '乙', '丙', '丁', '戊', '己', '庚'][state.focus.idx]}号星</span>${state.afterlife ? '<span class="chip dim">余烬</span>' : ''}</div>
    ${barHtml('宜居', p.hab, 'hab')}${barHtml('凶险', p.danger, 'danger')}
    <ul class="traits">${p.traits.map(t => `<li>${t}</li>`).join('')}</ul>
    <div class="poem">${p.poem}</div>
    ${civLine}${moonLine}
    <div class="d-meta">${orbital}</div>`;
  $('#dossierClose').onclick = unfocus;
  const pv = $('#dossierPreview');
  const g = pv.getContext('2d');
  g.clearRect(0, 0, 150, 150);
  if (p.ringBands) drawRingPreview(g, p, 75, 75, 34);
  drawPlanetBody(g, p, 75, 75, 52, 0.3, null, {});
  drawAtmosphere(g, p, 75, 75, 52);
}

function drawRingPreview(g, p, x, y, R) {
  for (const b of p.ringBands) {
    g.beginPath();
    g.ellipse(x, y, b.r * R, b.r * R * p.ringSquash, p.ringTilt, 0, Math.PI * 2);
    g.strokeStyle = rgba(p.ringColor, b.alpha * 0.9);
    g.lineWidth = b.w * R;
    g.stroke();
  }
}

function renderStarDossier() {
  const s = state.universe.star;
  dossierEl.innerHTML = `
    <button class="close" id="dossierClose" title="关闭">✕</button>
    <canvas id="dossierPreview" width="150" height="150"></canvas>
    <div class="d-title">${s.name}</div>
    <div class="d-sub"><span class="chip">${s.label}</span><span class="chip dim">${s.temp} K</span></div>
    <div class="poem">「${s.epithet}」</div>
    <ul class="traits">
      <li>光谱型 ${s.cls}，把光分给 ${state.universe.planets.length} 颗行星</li>
      ${state.universe.feelWords.length ? `<li>从你的句子里听见了：${state.universe.feelWords.join('、')}</li>` : ''}
      <li>种子 ${state.universe.seedHex.toUpperCase()}——同一句话，永远会得到这个宇宙</li>
    </ul>
    <div class="d-meta">纪元名「${escapeHtml(state.universe.era)}」· 铸于 ${state.universe.created.toLocaleDateString('zh-Hans-CN')}</div>`;
  $('#dossierClose').onclick = unfocus;
  const pv = $('#dossierPreview').getContext('2d');
  drawStar(pv, { color: s.color }, 75, 75, 30, 1.2, {});
}

/* 行星纹理凝结：分片执行（每片约 28 行），全程不掉帧；
   用独立定时器驱动，后台标签页被节流也能慢慢完成 */
function startCooking() {
  if (state._cookTimer) clearTimeout(state._cookTimer);
  const step = () => {
    if (!state.cook || !state.cook.length) { state._cookTimer = null; return; }
    const p = state.cook[0];
    let ready = false;
    if (!p.texture) {
      if (!p._job) p._job = createSurfaceJob(p, p._texRng);
      ready = p._job.step();
      if (ready) p.texture = p._job.canvas;
    } else if (p._needCloud && !p.cloudTex) {
      if (!p._cloudJob) p._cloudJob = createCloudJob(p, p._cloudRng);
      ready = p._cloudJob.step();
      if (ready) p.cloudTex = p._cloudJob.canvas;
    } else {
      ready = true;
    }
    if (ready) {
      p._born = performance.now() / 1000;
      state.cook.shift();
      state._cookTimer = setTimeout(step, 240);   // 下一颗前的呼吸拍
    } else {
      state._cookTimer = setTimeout(step, 16);
    }
  };
  state._cookTimer = setTimeout(step, 50);
}

/* 立即补齐某颗行星的纹理（分享卡兜底用） */
function cookPlanetNow(p) {
  if (!p.texture) {
    if (!p._job) p._job = createSurfaceJob(p, p._texRng);
    p._job.runSync();
    p.texture = p._job.canvas;
  }
  if (p._needCloud && !p.cloudTex) {
    if (!p._cloudJob) p._cloudJob = createCloudJob(p, p._cloudRng);
    p._cloudJob.runSync();
    p.cloudTex = p._cloudJob.canvas;
  }
}

/* ---------- 创世 / 重铸 ---------- */
function castUniverse(sentence, silent) {
  sentence = (sentence || '').trim().slice(0, 40);
  if (!sentence) { toast('先说一句话吧——任何话都行'); activeInput().focus(); return; }

  state.universe = createUniverse(sentence);
  state.time = 0;
  state.focus = null; state.follow = false;
  state.evo = null; state.afterlife = false;
  state.paused = false;
  $('#btnPause').textContent = '⏸';   // 与 paused 复位保持同步
  state.cook = state.universe.planets.slice();   // 待凝结的行星队列
  if (state.universe.comet) state.universe.comet.angle = state.universe.comet.angle0;
  startCooking();
  state.cam = { x: 0, y: 0, zoom: 0.6, tx: 0, ty: 0, tzoom: 1 };
  dossierEl.classList.remove('show');
  $('#evoCaption').classList.remove('show');
  introEl.classList.remove('show');
  inputBar.classList.add('show');
  inputEl2.placeholder = '重写一句话，铸造新的宇宙……';
  $('#btnEvolve').classList.remove('hidden');
  $('#evolveExit').classList.remove('show');
  ambience.setStar(state.universe.star.cls);
  ambience.setDark(false);
  ambience.setDensity(1);
  state.mode = 'system';
  updateBrand();
  saveHistory(sentence, state.universe);
  try { history.replaceState(null, '', '#u=' + encodeURIComponent(sentence)); } catch (e) {}
  if (!silent) {
    const fw = state.universe.feelWords;
    toast(fw.length ? `词感应验：${fw.join('、')}——${state.universe.star.name}星系降生了`
                    : `${state.universe.star.name}星系降生了`);
  }
}

function enterAfterlife() {
  $('#btnEvolve').classList.add('hidden');
  $('#evolveExit').classList.remove('show');
  $('#evoCaption').classList.remove('show');
  inputBar.classList.add('show');
  inputEl2.value = '';
  inputEl2.placeholder = '在余烬上，写下新的第一句话……';
  ambience.setDark(true);
  ambience.setDensity(0.4);
  state.mode = 'afterlife';
}

/* ---------- 交互：拖拽 / 缩放 / 点击 ---------- */
const pointers = new Map();
let dragMoved = false, pinchDist = 0;

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  dragMoved = false;
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
  }
});
canvas.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  const prev = pointers.get(e.pointerId);
  const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) {
    if (Math.abs(dx) + Math.abs(dy) > 0) {
      if (!dragMoved && Math.hypot(dx, dy) > 3) dragMoved = true;
      if (dragMoved) {
        state.follow = false;
        state.cam.tx -= dx / state.cam.zoom;
        state.cam.ty -= dy / state.cam.zoom;
      }
    }
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinchDist > 0) {
      const k = d / pinchDist;
      state.cam.tzoom = clamp(state.cam.tzoom * k, 0.12, 8);
    }
    pinchDist = d;
    dragMoved = true;
  }
});
canvas.addEventListener('pointerup', (e) => {
  pointers.delete(e.pointerId);
  pinchDist = 0;
  if (!dragMoved && state.universe) handleClick(e.clientX, e.clientY);
});
canvas.addEventListener('pointercancel', (e) => pointers.delete(e.pointerId));

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (state.evo) return;   // 演化运镜中不与用户缩放打架
  const k = Math.exp(-e.deltaY * 0.0012);
  const nz = clamp(state.cam.tzoom * k, 0.12, 8);
  /* 缩放向指针位置收敛 */
  const mx = e.clientX - W / 2, my = e.clientY - H / 2;
  const wx = state.cam.tx + mx / state.cam.tzoom;
  const wy = state.cam.ty + my / state.cam.tzoom;
  state.cam.tx = wx - mx / nz;
  state.cam.ty = wy - my / nz;
  state.cam.tzoom = nz;
  state.follow = false;
}, { passive: false });

function handleClick(mx, my) {
  const uni = state.universe;
  if (!uni || state.evo) return;   // 演化运镜中不做拾取
  /* 先查行星（由外向内，外层大目标优先） */
  for (let i = uni.planets.length - 1; i >= 0; i--) {
    const p = uni.planets[i];
    const [px, py] = w2s(p.x, p.y);
    const r = Math.max(p.R * state.cam.zoom + 10, 18);
    if (Math.hypot(mx - px, my - py) < r) {
      selectPlanet(i);
      return;
    }
  }
  const [sx0, sy0] = w2s(0, 0);
  const sR = uni.star.R * state.cam.zoom * (state.evo ? evoState().starScale : 1);
  if (Math.hypot(mx - sx0, my - sy0) < Math.max(sR + 12, 22)) {
    selectStar();
    return;
  }
  unfocus();
}

/* ---------- 演化按钮 ---------- */
function startEvolution() {
  if (state.evo || !state.universe) return;
  state.evo = { t: 0, shown: 0 };
  state.focus = null; state.follow = false;
  dossierEl.classList.remove('show');
  $('#evolveExit').classList.add('show');
  ambience.setDark(true);
  toast('快进开始：从主序星到白矮星，约 26 秒');
}
$('#btnEvolve').addEventListener('click', startEvolution);
$('#evolveExit').addEventListener('click', () => {
  state.evo = null;
  $('#evolveExit').classList.remove('show');
  $('#evoCaption').classList.remove('show');
  ambience.setDark(false);
  if (!state.afterlife) toast('时间线已归位。恒星重新年轻了。');
});

/* ---------- 神话 / 历史 / 音乐 / 分享 ---------- */
$('#btnMyth').addEventListener('click', () => {
  if (!state.universe) { toast('先铸一个宇宙'); return; }
  const u = state.universe;
  $('#mythTitle').textContent = `「${u.era}」创世神话`;
  /* 神话段落内嵌用户句子——用 textContent 构建，杜绝注入 */
  const body = $('#mythBody');
  body.textContent = '';
  for (const p of u.myth) {
    const el = document.createElement('p');
    el.textContent = p;
    body.appendChild(el);
  }
  mythModal.classList.add('show');
});
$('#mythClose').addEventListener('click', () => mythModal.classList.remove('show'));
mythModal.addEventListener('click', (e) => { if (e.target === mythModal) mythModal.classList.remove('show'); });

$('#btnHistory').addEventListener('click', () => {
  renderHistory();
  historyDrawer.classList.add('show');
});
$('#historyClose').addEventListener('click', () => historyDrawer.classList.remove('show'));

$('#btnMusic').addEventListener('click', () => {
  const on = ambience.toggle();
  $('#btnMusic').textContent = on ? '♫ 乐·开' : '♫ 乐·静';
  $('#btnMusic').classList.toggle('active', !!on);
  if (on && !state.universe) toast('音乐已开始——铸造宇宙后，它会为这颗恒星调音');
});

function saveHistory(sentence, uni) {
  let list = [];
  try { list = JSON.parse(localStorage.getItem('wordiverse.history') || '[]'); } catch (e) { }
  list = list.filter(x => x.s !== sentence);
  list.unshift({ s: sentence, t: Date.now(),
    star: uni ? uni.star.name : undefined, seed: uni ? uni.seedHex : undefined });
  try { localStorage.setItem('wordiverse.history', JSON.stringify(list.slice(0, 24))); } catch (e) { }
}
function loadHistory() {
  try { return JSON.parse(localStorage.getItem('wordiverse.history') || '[]'); } catch (e) { return []; }
}
function coverOf(sentence) {
  try { return JSON.parse(localStorage.getItem('wordiverse.covers') || '{}')[sentence] || null; }
  catch (e) { return null; }
}

/* ---------- 画廊搜索 / 排序 / 导出合集（第二波新增；不动 castUniverse 与 #u= 机制） ---------- */
let galleryQuery = '';
let gallerySort = 'date';          // date 最新在前 | dateAsc 最早在前 | star 按恒星名
function ensureGalleryToolbar() {
  if ($('#galleryToolbar')) return;
  const bar = document.createElement('div');
  bar.id = 'galleryToolbar';
  bar.innerHTML = `
    <div class="gallery-bar">
      <input id="gallerySearch" type="text" placeholder="搜句子 / 恒星名…" autocomplete="off">
      <select id="gallerySort" title="排序">
        <option value="date">最新在前</option>
        <option value="dateAsc">最早在前</option>
        <option value="star">按恒星名</option>
      </select>
      <button class="btn gallery-export" id="btnExportColl" title="把星图集（句子/恒星/日期/种子）与封面打包成 JSON 下载，不上传任何服务器">⬇ 导出合集</button>
    </div>`;
  historyDrawer.insertBefore(bar, $('#historyBody'));
  $('#gallerySearch').addEventListener('input', () => { galleryQuery = $('#gallerySearch').value; renderHistory(); });
  $('#gallerySort').addEventListener('change', () => { gallerySort = $('#gallerySort').value; renderHistory(); });
  $('#btnExportColl').addEventListener('click', exportCollection);
}
function galleryList() {
  let list = loadHistory();
  const q = galleryQuery.trim().toLowerCase();
  if (q) list = list.filter(x =>
    String(x.s || '').toLowerCase().includes(q) || String(x.star || '').toLowerCase().includes(q));
  list = list.slice();
  if (gallerySort === 'date') list.sort((a, b) => (b.t || 0) - (a.t || 0));
  else if (gallerySort === 'dateAsc') list.sort((a, b) => (a.t || 0) - (b.t || 0));
  else if (gallerySort === 'star') list.sort((a, b) => String(a.star || '').localeCompare(String(b.star || ''), 'zh-Hans-CN'));
  return list;
}
function exportCollection() {
  const list = loadHistory().slice(0, 24).map(x => ({
    sentence: x.s,
    star: x.star || null,
    date: new Date(x.t).toISOString(),
    seed: x.seed || null,
  }));
  let covers = {};
  try { covers = JSON.parse(localStorage.getItem('wordiverse.covers') || '{}'); } catch (e) { }
  const pack = { app: 'wordiverse', version: 1, exportedAt: new Date().toISOString(), count: list.length, history: list, covers };
  const blob = new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'wordiverse-合集-' + new Date().toISOString().slice(0, 10) + '.json';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 400);
  toast(`合集已导出：${list.length} 条宇宙 · 封面 ${Object.keys(covers).length} 张 · 纯本地文件，不上传任何服务器`);
}

function renderHistory() {
  ensureGalleryToolbar();
  const list = galleryList();
  const body = $('#historyBody');
  if (!list.length) {
    body.innerHTML = galleryQuery.trim()
      ? '<div class="empty">没有匹配的条目——换个词试试。</div>'
      : '<div class="empty">还没有铸造记录。写下第一句话，铸出属于你的宇宙。</div>';
    return;
  }
  body.innerHTML = list.map((x, i) => {
    const cover = coverOf(x.s);
    const star = x.star || '—';
    return `
    <div class="hist-item gallery-card" data-i="${i}">
      ${cover ? `<img class="gallery-cover" src="${cover}" alt="">`
              : `<div class="gallery-cover gallery-nocover">${escapeHtml(x.s.slice(0, 1))}</div>`}
      <div class="gallery-meta">
        <div class="hist-sentence">${escapeHtml(x.s)}</div>
        <div class="hist-star">恒星 ${escapeHtml(star)} · <span class="hist-time">${new Date(x.t).toLocaleString('zh-Hans-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span></div>
      </div>
    </div>`;
  }).join('');
  body.querySelectorAll('.hist-item').forEach(el => {
    el.addEventListener('click', () => {
      const row = galleryList()[+el.dataset.i];
      if (!row) return;
      castUniverse(row.s, false);        // 复用 #u= 同一机制：同一句话 → 同一个宇宙
      historyDrawer.classList.remove('show');
    });
  });
  /* 旧条目懒补恒星名：同一次渲染内补算（createUniverse 就是同一套 xmur3+mulberry32 生成器） */
  let patched = false;
  const fresh = list.map(x => {
    if (x.star) return x;
    try { x.star = createUniverse(x.s).star.name; patched = true; } catch (e) { x.star = '—'; }
    return x;
  });
  if (patched) {
    try { localStorage.setItem('wordiverse.history', JSON.stringify(fresh.slice(0, 24))); } catch (e) { }
    renderHistory();                    // 用补全后的数据重渲一次
  }
}
function escapeHtml(s) {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ---------- 分享卡 ---------- */
$('#btnCard').addEventListener('click', () => {
  if (!state.universe) { toast('先铸一个宇宙'); return; }
  try { makeCard(); } catch (err) { toast('导出失败：' + err.message); }
});

/* 宇宙链接：把当前句子写进地址，复制给朋友 */
$('#btnLink').addEventListener('click', async () => {
  if (!state.universe) { toast('先铸一个宇宙'); return; }
  const url = location.href;
  let copied = false;
  try {
    await navigator.clipboard.writeText(url);
    copied = true;
  } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = url;
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    try { copied = document.execCommand('copy'); } catch (e2) {}
    ta.remove();
  }
  toast(copied ? '宇宙链接已复制——朋友打开它，看到的就是这个宇宙'
               : '复制失败，请手动复制地址栏里的链接');
});

function wrapText(g, text, maxW) {
  const lines = [];
  let line = '';
  for (const ch of text) {
    if (g.measureText(line + ch).width > maxW && line) { lines.push(line); line = ch; }
    else line += ch;
  }
  if (line) lines.push(line);
  return lines;
}

function makeCard() {
  const u = state.universe;
  /* 分享卡要求纹理齐备：未凝结的立即补齐 */
  for (const p of u.planets) cookPlanetNow(p);
  const CW = 1080, CH = 1620;
  const cv = document.createElement('canvas');
  cv.width = CW; cv.height = CH;
  const g = cv.getContext('2d');

  /* 背景：星云双次叠印 + 恒星色柔光，避免卡片过暗 */
  g.fillStyle = '#04060e';
  g.fillRect(0, 0, CW, CH);
  g.drawImage(u.nebula, -60, -60, CW + 120, CW + 120);
  g.globalAlpha = 0.9;
  g.drawImage(u.nebula, -60, -60, CW + 120, CW + 120);
  g.globalAlpha = 1;
  const glow = g.createRadialGradient(CW / 2, 540, 0, CW / 2, 540, 620);
  glow.addColorStop(0, rgba(u.star.color, 0.20));
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, CW, CH);
  const sfRng = new RNG(u.seedHex + '|card');
  for (let i = 0; i < 220; i++) {
    g.globalAlpha = sfRng.range(0.15, 0.8);
    g.fillStyle = '#dfe6ff';
    g.beginPath();
    g.arc(sfRng.range(0, CW), sfRng.range(0, CH), sfRng.range(0.4, 1.6), 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;

  /* 星系快照：直接以卡片坐标系绘制，不触碰运行时状态 */
  const maxA = u.planets[u.planets.length - 1].a * 1.2;
  const scale = 820 / maxA;
  const cx0 = CW / 2, cy0 = 540;

  for (const p of u.planets) {
    g.strokeStyle = 'rgba(150,170,220,0.18)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.ellipse(cx0, cy0, p.a * scale, p.a * 0.55 * scale, 0, 0, Math.PI * 2);
    g.stroke();
  }
  /* 彗星 */
  if (u.comet && u.comet.r) {
    const cpx = cx0 + u.comet.x * scale, cpy = cy0 + u.comet.y * scale;
    const L = clamp(26000 / (u.comet.r + 60), 40, 300) * scale;
    const dl = Math.hypot(u.comet.x, u.comet.y) || 1;
    let tx = u.comet.x / dl, ty = u.comet.y / dl;
    const tl = Math.hypot(tx, ty) || 1;
    tx /= tl; ty /= tl;
    for (const [dx, dy, col, wMul] of [
      [tx, ty, 'rgba(216,196,170,0.4)', 1],
      [tx * 0.985 + ty * 0.12, ty * 0.985 - tx * 0.12, 'rgba(150,220,230,0.35)', 0.55],
    ]) {
      const grad = g.createLinearGradient(cpx, cpy, cpx + dx * L, cpy + dy * L);
      grad.addColorStop(0, col);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.strokeStyle = grad;
      g.lineWidth = 6 * wMul;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(cpx, cpy);
      g.lineTo(cpx + dx * L, cpy + dy * L);
      g.stroke();
    }
    const hg = g.createRadialGradient(cpx, cpy, 0, cpx, cpy, 10);
    hg.addColorStop(0, 'rgba(235,244,255,0.95)');
    hg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = hg;
    g.beginPath();
    g.arc(cpx, cpy, 10, 0, Math.PI * 2);
    g.fill();
  }
  for (const p of u.planets) {
    const px = cx0 + Math.cos(p.angle) * p.a * scale;
    const py = cy0 + Math.sin(p.angle) * p.a * 0.55 * scale;
    const R = p.R * scale;
    const dl = Math.hypot(px - cx0, py - cy0) || 1;
    const starDir = { x: (px - cx0) / dl, y: (py - cy0) / dl };
    if (p.ringBands) drawRing(g, p, px, py, R, 'back');
    drawPlanetBody(g, p, px, py, R, p.rot, starDir, {});
    if (p.ringBands) drawRing(g, p, px, py, R, 'front');
    g.font = `20px ${SERIF}`;
    g.textAlign = 'center';
    g.fillStyle = 'rgba(210,220,240,0.85)';
    g.fillText(p.name, px, py + Math.max(R, 10) + 26);
  }
  drawStar(g, u.star, cx0, cy0, u.star.R * scale, 1.2, {});

  /* 文案 */
  g.textAlign = 'center';
  g.font = `bold 40px ${SERIF}`;
  g.fillStyle = 'rgba(232,214,178,0.95)';
  g.fillText(`「${u.era}」· ${u.star.name}星系`, CW / 2, 1010);

  g.font = `52px ${SERIF}`;
  g.fillStyle = 'rgba(235,240,250,0.96)';
  const lines = wrapText(g, `「${u.sentence}」`, CW - 240);
  lines.forEach((ln, i) => g.fillText(ln, CW / 2, 1105 + i * 74));

  g.font = `26px "PingFang SC","Microsoft YaHei",sans-serif`;
  g.fillStyle = 'rgba(180,195,220,0.85)';
  const habCount = u.planets.filter(p => p.hab >= 6).length;
  const feelTxt = u.feelWords.length ? `　|　词感 ${u.feelWords.join('·')}` : '';
  g.fillText(`${u.star.label} · ${u.star.temp}K　|　行星 ${u.planets.length} 颗　|　宜居 ${habCount} 颗${feelTxt}　|　种子 ${u.seedHex.toUpperCase()}`, CW / 2, 1105 + lines.length * 74 + 60);

  /* 分隔线 */
  g.strokeStyle = 'rgba(216,180,120,0.35)';
  g.beginPath();
  g.moveTo(CW / 2 - 90, 1450); g.lineTo(CW / 2 + 90, 1450);
  g.stroke();

  g.font = `24px ${SERIF}`;
  g.fillStyle = 'rgba(160,175,200,0.8)';
  g.fillText('言出法随 · 每一句话，都值得一整个宇宙', CW / 2, 1500);
  g.font = `20px "PingFang SC","Microsoft YaHei",sans-serif`;
  g.fillStyle = 'rgba(140,155,180,0.7)';
  g.fillText(`铸于 ${u.created.toLocaleDateString('zh-Hans-CN')}`, CW / 2, 1540);

  const a = document.createElement('a');
  a.download = `言出法随·${u.era}.png`;
  a.href = cv.toDataURL('image/png');
  /* 画廊封面：把分享卡缩为 216×324 JPEG 存本地（不上传任何服务器） */
  try {
    const tw = 216, th = 324;
    const tc = document.createElement('canvas');
    tc.width = tw; tc.height = th;
    tc.getContext('2d').drawImage(cv, 0, 0, tw, th);
    const covers = (() => { try { return JSON.parse(localStorage.getItem('wordiverse.covers') || '{}'); } catch (e) { return {}; } })();
    covers[u.sentence] = tc.toDataURL('image/jpeg', 0.72);
    /* 以历史顺序为权重裁剪：只保留最近 24 条 */
    const hist = loadHistory();
    const keep = {};
    hist.slice(0, 24).forEach(x => { if (covers[x.s]) keep[x.s] = covers[x.s]; });
    keep[u.sentence] = covers[u.sentence];
    localStorage.setItem('wordiverse.covers', JSON.stringify(keep));
  } catch (e) { /* 配额满等情况静默跳过：画廊回退到无封面卡片 */ }
  a.click();
  toast('分享卡已导出');
}

/* ---------- 品牌 / 时间控制 ---------- */
function updateBrand() {
  const u = state.universe;
  $('#brandSub').textContent = u ? `${u.star.full}` : '每一句话，都值得一整个宇宙';
  document.title = u ? `言出法随 · ${u.era}` : '言出法随 · Wordiverse —— 每一句话，都值得一整个宇宙';
}

$('#btnPause').addEventListener('click', () => {
  state.paused = !state.paused;
  $('#btnPause').textContent = state.paused ? '▶' : '⏸';
});
document.querySelectorAll('.speed-btn').forEach(b => {
  b.addEventListener('click', () => {
    state.speed = +b.dataset.speed;
    document.querySelectorAll('.speed-btn').forEach(x => x.classList.toggle('active', x === b));
  });
});

/* ---------- 输入 ---------- */
const inputEl2 = $('#sentenceInput2');

function activeInput() {
  return state.mode === 'intro' ? inputEl : inputEl2;
}

function castFromBar() {
  castUniverse(state.mode === 'intro' ? inputEl.value : inputEl2.value);
  if (state.mode !== 'intro') inputEl2.value = '';
}
$('#castBtn').addEventListener('click', castFromBar);
$('#castBtn2').addEventListener('click', castFromBar);
[inputEl, inputEl2].forEach(inp => {
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') castFromBar();
    e.stopPropagation();
  });
});

window.addEventListener('keydown', (e) => {
  if (e.target === inputEl || e.target === inputEl2) return;
  if (e.code === 'Space') {
    e.preventDefault();
    $('#btnPause').click();
  } else if (e.key === 'Escape') {
    if (mythModal.classList.contains('show')) mythModal.classList.remove('show');
    else if (historyDrawer.classList.contains('show')) historyDrawer.classList.remove('show');
    else unfocus();
  } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
    if (!state.universe || state.evo) return;
    if (e.key === 'ArrowUp') { selectStar(); return; }
    const n = state.universe.planets.length;
    let idx = state.focus && state.focus.kind === 'planet'
      ? state.focus.idx + (e.key === 'ArrowRight' ? 1 : -1)
      : (e.key === 'ArrowRight' ? 0 : n - 1);
    idx = (idx + n) % n;
    selectPlanet(idx);
  }
});

/* ---------- 启动 ---------- */
introEl.classList.add('show');
const samples = ['今夜月色真美', '宇宙很大，生活更大', '风把海念给山听', '炉火与雪，都在等一个人'];
const chipRow = $('#chipRow');
samples.forEach(s => {
  const b = document.createElement('button');
  b.className = 'chip chip-sample';
  b.textContent = s;
  b.addEventListener('click', () => castUniverse(s));
  chipRow.appendChild(b);
});
/* 分享链接：#u=<句子> 直接铸出那个宇宙（兼容被整体编码过的旧格式） */
try {
  const m = decodeURIComponent(location.hash || '').match(/^#u=(.+)$/);
  if (m) { castUniverse(m[1], true); toast(`来自分享的宇宙——「${m[1]}」`); }
} catch (e) {}
/* 同一标签页里粘贴新的分享链接 → 即时换宇宙 */
window.addEventListener('hashchange', () => {
  try {
    const m = decodeURIComponent(location.hash || '').match(/^#u=(.+)$/);
    if (m && (!state.universe || state.universe.sentence !== m[1])) {
      castUniverse(m[1], true);
      toast(`来自分享的宇宙——「${m[1]}」`);
    }
  } catch (e) {}
});
requestAnimationFrame(frame);

/* ============================================================
 * 第三波新增：每日一句 + 双宇宙对比（不动 castUniverse 与 #u= 机制）
 * ============================================================ */

/* ---------- 每日一句：日期哈希 → 固定一句（复用微尘生态的 fnv1a 思路，盐换成 言出法随:） ---------- */
function fnv1a(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
const DAILY_SALT = '言出法随:';
const DAILY_SENTENCES = [
  '今夜月色真美',
  '风把海念给山听',
  '炉火与雪，都在等一个人',
  '宇宙很大，生活更大',
  '星星在纸上排队',
  '时光在瓶子里慢慢发光',
  '一盏灯守着整条雨巷',
  '春天的信写了一半',
  '潮水把月亮送回天空',
  '所有河流都记得海的名字',
  '风吹过麦田，像翻一本书',
  '山顶住着一位老朋友',
  '旧铁轨通向萤火虫的夏天',
  '霜把童话写在窗上',
  '一粒种子决定去远方',
  '黄昏把影子还给了墙',
  '鲸鱼把歌留在深海',
  '灯塔数着过往的船',
  '蒲公英约好了秋天出发',
  '雨停之后，蜗牛去旅行',
  '篝火听完了整个故事',
  '风筝牵着云的手',
  '旧书里夹着一片银杏',
  '晨雾还没想好去哪座山',
];
function dailySentence(dateStr) {
  /* 哈希选句 + 天序号偏移：同一天恒同句；相邻两天索引必差 1，永不重复同句 */
  const [y, m, d] = dateStr.split('-').map(Number);
  const dayNum = Math.round(Date.UTC(y, m - 1, d) / 86400000);
  return DAILY_SENTENCES[(fnv1a(DAILY_SALT + dateStr) + dayNum) % DAILY_SENTENCES.length];
}
function wvTodayStr() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function castDaily(dateStr) {
  const s = dailySentence(dateStr);
  castUniverse(s, false);
  toast(`${dateStr === wvTodayStr() ? '今日一句' : dateStr + ' 的每日一句'}「${s}」——同一天，全站同一句`);
  return s;
}
function ensureDailyUI() {
  /* 顶栏按钮：任何时刻都可回到今天的每日宇宙 */
  const nav = document.querySelector('.topbar');
  if (nav && !$('#btnDailyWv')) {
    const b = document.createElement('button');
    b.className = 'btn';
    b.id = 'btnDailyWv';
    b.title = '铸造今天的每日一句宇宙（按日期哈希，同一天全站同一句）';
    b.textContent = '📅 每日';
    b.addEventListener('click', () => castDaily(wvTodayStr()));
    const link = $('#btnLink');
    if (link && link.parentNode) link.parentNode.insertBefore(b, link.nextSibling);
    else nav.appendChild(b);
  }
  /* 序幕的每日一句 chip */
  const row = $('#chipRow');
  if (row && !$('#chipDaily')) {
    const s = dailySentence(wvTodayStr());
    const c = document.createElement('button');
    c.className = 'chip chip-sample';
    c.id = 'chipDaily';
    c.title = `每日一句：${s}（同一天全站同一句，点它直接铸出今天的宇宙）`;
    c.textContent = '📖 ' + (s.length > 9 ? s.slice(0, 9) + '…' : s);
    c.addEventListener('click', () => castDaily(wvTodayStr()));
    row.appendChild(c);
  }
}

/* ---------- 双宇宙对比：两句话并排铸出两个宇宙（复用铸宇宙的同一生成器），一行对比关键数据 ---------- */
function compareRow(uni) {
  return {
    star: uni.star.name,
    starFull: uni.star.full,
    planets: uni.planets.length,
    seed: uni.seedHex.toUpperCase(),
    words: uni.feelWords.length ? uni.feelWords.join('、') : '（无词感）',
  };
}
function doCompare() {
  const sa = $('#cmpInputA').value.trim().slice(0, 40);
  const sb = $('#cmpInputB').value.trim().slice(0, 40);
  if (!sa || !sb) { toast('两句话都写上，才能对比两个宇宙'); return; }
  /* 复用 castUniverse 的同一生成器（castUniverse 内部正是 createUniverse）：
     这里只读结果、不切走当前视野；点「进入这个宇宙」才真正 castUniverse */
  const a = compareRow(createUniverse(sa));
  const b = compareRow(createUniverse(sb));
  const sameStar = a.star === b.star;
  const box = $('#cmpResult');
  box.innerHTML = `
    <div class="compare-cols">
      <div class="compare-side">
        <div class="cmp-sentence">「${escapeHtml(sa)}」</div>
        <div class="cmp-full">${escapeHtml(a.starFull)}</div>
        <button class="btn gold cmp-enter" data-s="${escapeHtml(sa)}">进入这个宇宙</button>
      </div>
      <div class="cmp-divider">对 比</div>
      <div class="compare-side">
        <div class="cmp-sentence">「${escapeHtml(sb)}」</div>
        <div class="cmp-full">${escapeHtml(b.starFull)}</div>
        <button class="btn gold cmp-enter" data-s="${escapeHtml(sb)}">进入这个宇宙</button>
      </div>
    </div>
    <div class="cmp-line">
      恒星 <b>${escapeHtml(a.star)}</b> ∶ <b>${escapeHtml(b.star)}</b>
      ｜ 行星 <b>${a.planets}</b> ∶ <b>${b.planets}</b> 颗
      ｜ 种子 <b>${a.seed}</b> ∶ <b>${b.seed}</b>
      ｜ 第一句关键词 <b>${escapeHtml(a.words)}</b>
    </div>`;
  if (sa === sb) {
    const note = document.createElement('p');
    note.className = 'dim cmp-note';
    note.textContent = '两句话相同——同一句话永远得到同一个宇宙，这是它的诺言。';
    box.appendChild(note);
  } else if (sameStar) {
    const note = document.createElement('p');
    note.className = 'dim cmp-note';
    note.textContent = '两句话撞出了同名恒星——但种子不同，宇宙仍是两个。';
    box.appendChild(note);
  }
  box.querySelectorAll('.cmp-enter').forEach(btn => {
    btn.addEventListener('click', () => {
      const s = btn.dataset.s;
      $('#compareModal').classList.remove('show');
      castUniverse(s, false);
    });
  });
}
function ensureCompareUI() {
  const nav = document.querySelector('.topbar');
  if (nav && !$('#btnCompare')) {
    const b = document.createElement('button');
    b.className = 'btn';
    b.id = 'btnCompare';
    b.title = '两句话各铸一个宇宙，并排对比恒星、行星、种子与词感';
    b.textContent = '⚖ 对比';
    b.addEventListener('click', () => $('#compareModal').classList.add('show'));
    nav.appendChild(b);
  }
  if (!$('#compareModal')) {
    const wrap = document.createElement('div');
    wrap.className = 'modal';
    wrap.id = 'compareModal';
    wrap.innerHTML = `
      <div class="modal-card compare-card">
        <button class="close" id="compareClose">✕</button>
        <h2>双宇宙对比</h2>
        <p class="dim">两句话各铸一个宇宙并排看——同一句话永远得到同一个宇宙，所以对比结果恒定不变。</p>
        <div class="compare-inputs">
          <input id="cmpInputA" type="text" maxlength="40" placeholder="第一句话……" autocomplete="off">
          <input id="cmpInputB" type="text" maxlength="40" placeholder="第二句话……" autocomplete="off">
        </div>
        <div class="compare-go"><button class="btn gold" id="cmpGo">对比铸造</button></div>
        <div id="cmpResult"></div>
      </div>`;
    document.body.appendChild(wrap);
    $('#compareClose').addEventListener('click', () => wrap.classList.remove('show'));
    wrap.addEventListener('click', (e) => { if (e.target === wrap) wrap.classList.remove('show'); });
    [$('#cmpInputA'), $('#cmpInputB')].forEach(inp => inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') doCompare();
      e.stopPropagation();
    }));
    $('#cmpGo').addEventListener('click', doCompare);
  }
}
window.addEventListener('keydown', (e) => {
  const m = $('#compareModal');
  if (e.key === 'Escape' && m && m.classList.contains('show')) m.classList.remove('show');
});

ensureDailyUI();
ensureCompareUI();
/* ?daily=YYYY-MM-DD 深链：直接铸出那一天的每日一句宇宙（#u= 分享已铸出宇宙时不再覆盖） */
(function initWvDailyParam() {
  try {
    const d = new URLSearchParams(location.search).get('daily');
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !state.universe) castDaily(d);
  } catch (e) {}
})();

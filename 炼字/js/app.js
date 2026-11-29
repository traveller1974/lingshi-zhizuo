/* ═══════════════════════════════════════════
 * 《炼字》主逻辑
 * 模块：状态/存档 · 炼字炉 · 藏字阁 · 图鉴 ·
 *       成就 · 拆字问答 · 提示 · 粒子 · 音效
 * ═══════════════════════════════════════════ */
(function () {
"use strict";

const D = LIANZI_DATA;
const { bases, items, recipes } = D;

/* ---------- 索引 ---------- */
const pairKey = (a, b) => (a < b ? a + "|" + b : b + "|" + a);
const pairMap = new Map();
const producedBy = {};
recipes.forEach(([a, b, r]) => {
  const k = pairKey(a, b);
  if (!pairMap.has(k)) pairMap.set(k, []);
  pairMap.get(k).push({ a, b, r });
  (producedBy[r] = producedBy[r] || []).push([a, b]);
});
const ALL = Object.keys(items);
const DISCOVERABLE = ALL.filter(c => !bases.includes(c));
const CAT_ORDER = ["基础", "笔画", "天文", "地理", "草木", "鸟兽", "人体", "人伦", "情感", "器物", "居所", "饮食", "彩蛋"];
const pick = arr => arr[Math.floor(Math.random() * arr.length)];

/* ---------- 状态与存档 ---------- */
const SAVE_KEY = "lianzi.save.v1";
const defaultState = () => ({ v: 1, disc: [], tried: [], insight: 0, sound: true, stats: { att: 0, fail: 0, maxCombo: 0, quizBest: 0 }, ach: [], ts: Date.now() });
let S = defaultState();
let discSet = new Set();
let triedSet = new Set(); // 已探过的材料组合，卸下记忆负担
let combo = 0, comboTimer = null;
let newBadges = new Set(); // 刚炼出、尚未被图鉴收编的字

function load() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) { const o = JSON.parse(raw); if (o && o.v === 1) return o; }
  } catch (e) { /* 损坏则重来 */ }
  return defaultState();
}
function save() { S.tried = [...triedSet]; S.ts = Date.now(); try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) {} }

/* ---------- DOM ---------- */
const $ = id => document.getElementById(id);
const el = {
  forge: $("btnForge"), slotA: $("slotA"), slotB: $("slotB"), msg: $("furnaceMsg"),
  furnace: document.querySelector(".furnace"),
  chipGrid: $("chipGrid"), catChips: $("catChips"), libSearch: $("libSearch"),
  libCount: $("libCount"), libEmpty: $("libEmpty"),
  progFill: $("progFill"), progText: $("progText"), insight: $("insightVal"), statLine: $("statLine"),
  recent: $("recentList"), toast: $("toast"),
  foundMask: $("foundMask"), foundChar: $("foundChar"), foundPy: $("foundPy"),
  foundCat: $("foundCat"), foundStory: $("foundStory"), foundMore: $("foundMore"), foundClose: $("foundClose"),
  foundStamp: $("foundStamp"), foundAgain: $("foundAgain"),
  comboBadge: $("comboBadge"), comboNum: $("comboNum"), comboBar: $("comboBar"),
  codexMask: $("codexMask"), codexGroups: $("codexGroups"),
  achMask: $("achMask"), achList: $("achList"), achCount: $("achCount"),
  quizMask: $("quizMask"), quizBody: $("quizBody"), quizTitle: $("quizTitle"),
  dailyMask: $("dailyMask"), dailyBody: $("dailyBody"), dailyTitle: $("dailyTitle"),
  dailyStrip: $("dailyStrip"), btnDaily: $("btnDaily"),
  dailyCheckin: $("dailyCheckin"), dailyBadges: $("dailyBadges"),
  graphMask: $("graphMask"), graphProg: $("graphProg"), graphSearch: $("graphSearch"),
  graphGrid: $("graphGrid"), graphChain: $("graphChain"), btnGraph: $("btnGraph"),
  setMask: $("setMask"), setSound: $("setSound"),
  endMask: $("endMask"),
  hint1: $("btnHint1"), hint2: $("btnHint2"),
};

let maskCount = 0;
function showMask(id) {
  const m = $(id); if (!m.hidden) return;
  m.hidden = false; maskCount++;
  document.body.classList.add("locked");
}
function hideMask(id) {
  const m = $(id); if (m.hidden) return;
  m.hidden = true; maskCount = Math.max(0, maskCount - 1);
  if (!maskCount) document.body.classList.remove("locked");
}

let toastTimer = null;
function toast(t) {
  el.toast.textContent = t; el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.toast.hidden = true; }, 2400);
}
function furnaceMsg(t, cls) { el.msg.textContent = t; el.msg.className = "furnace-msg " + (cls || ""); }

/* ---------- 音效（五声音阶拨弦） ---------- */
const PENTA = [261.63, 293.66, 329.63, 392.00, 440.00, 523.25, 587.33, 659.26, 784.00];
let AC = null;
function ctx() { if (!AC) { const C = window.AudioContext || window.webkitAudioContext; if (C) AC = new C(); } return AC; }
function pluck(freq, when, dur, vol, type) {
  const ac = ctx(); if (!ac || !S.sound) return;
  const t = ac.currentTime + (when || 0);
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type || "triangle"; o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol || 0.16, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + (dur || 0.5));
  o.connect(g); g.connect(ac.destination);
  o.start(t); o.stop(t + (dur || 0.5) + 0.05);
}
const sfx = {
  win(c) { const i = Math.min(c - 1, 5); pluck(PENTA[i], 0, .5, .15); pluck(PENTA[i + 2], .1, .6, .12); },
  fail() { pluck(96, 0, .22, .12, "sine"); pluck(72, .06, .28, .08, "sine"); },
  ach()  { [0, 2, 4, 5].forEach((n, i) => pluck(PENTA[n + 3] || PENTA[n], i * .09, .5, .11)); },
  quiz(ok) { ok ? pluck(PENTA[4], 0, .3, .12) : pluck(130, 0, .25, .1, "sine"); },
};

/* ---------- 粒子 ---------- */
const cv = $("fx"), c2 = cv.getContext("2d");
let parts = [], rafOn = false;
function sizeCanvas() { cv.width = innerWidth; cv.height = innerHeight; }
addEventListener("resize", sizeCanvas); sizeCanvas();

function burst(ch, x, y, n) {
  const r = el.forge.getBoundingClientRect();
  x = x || r.left + r.width / 2; y = y || r.top + r.height / 2;
  for (let i = 0; i < (n || 26); i++) {
    const a = Math.random() * Math.PI * 2, sp = 2 + Math.random() * 5.5;
    parts.push({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 2.6,
      g: 0.14, life: 1, ttl: 55 + Math.random() * 40,
      ch: Math.random() < 0.55 ? ch : null,
      size: 12 + Math.random() * 16,
      color: Math.random() < 0.6 ? "#a63a2b" : "#2f2a24",
      rot: Math.random() * Math.PI * 2, vr: (Math.random() - .5) * .2,
    });
  }
  if (!rafOn) { rafOn = true; requestAnimationFrame(tick); }
}
function tick() {
  c2.clearRect(0, 0, cv.width, cv.height);
  parts = parts.filter(p => p.life > 0);
  for (const p of parts) {
    p.x += p.vx; p.y += p.vy; p.vy += p.g; p.life -= 1 / p.ttl; p.rot += p.vr;
    c2.save(); c2.globalAlpha = Math.max(p.life, 0); c2.translate(p.x, p.y); c2.rotate(p.rot);
    if (p.ch) {
      c2.font = `${p.size}px KaiTi, STKaiti, serif`;
      c2.fillStyle = p.color; c2.textAlign = "center"; c2.textBaseline = "middle";
      c2.fillText(p.ch, 0, 0);
    } else {
      c2.fillStyle = p.color; c2.beginPath();
      c2.arc(0, 0, p.size * 0.14, 0, Math.PI * 2); c2.fill();
    }
    c2.restore();
  }
  if (parts.length) requestAnimationFrame(tick); else { rafOn = false; c2.clearRect(0, 0, cv.width, cv.height); }
}

/* ---------- 槽位 ---------- */
let slotA = null, slotB = null;
function renderSlots() {
  for (const [slot, v, id] of [[el.slotA, slotA, "一"], [el.slotB, slotB, "二"]]) {
    slot.innerHTML = v
      ? `<span class="zi">${v}</span>`
      : `<span class="slot-hint">材${id}</span>`;
    slot.classList.toggle("filled", !!v);
  }
  el.forge.disabled = !(slotA && slotB);
  // 已探旧路提示：这对组合炼不出新字，且你试过
  let known = false;
  if (slotA && slotB) {
    const k = pairKey(slotA, slotB);
    const fresh = (pairMap.get(k) || []).some(e => !discSet.has(e.r));
    known = !fresh && triedSet.has(k);
  }
  el.forge.classList.toggle("known", known);
  el.forge.title = known ? "此路已探：这一对炼不出新字了" : "开炼";
}
function fillSlot(ch) {
  if (slotA === null) slotA = ch;
  else if (slotB === null) slotB = ch;
  else slotB = ch;
  renderSlots();
}
function clearSlots() { slotA = slotB = null; renderSlots(); }

/* ---------- 炼字 ---------- */

/* 亲族谱：该字参与炼出的字（已炼出的列出，未炼出的只计数不剧透） */
function kinshipLine(ch) {
  const rows = [];
  for (const [k, es] of pairMap) {
    const [a, b] = k.split("|");
    if (a !== ch && b !== ch) continue;
    for (const e of es) {
      const other = a === ch ? b : a;
      if (discSet.has(other) || bases.includes(other)) rows.push(e);
    }
  }
  if (!rows.length) return "";
  const got = rows.filter(e => discSet.has(e.r));
  const left = rows.length - got.length;
  const head = got.slice(0, 10).map(e => e.r).join("、");
  if (got.length && left) return `亲族：已炼出 ${head}，另有 ${left} 个待发现`;
  if (got.length) return `亲族：已炼出 ${head}`;
  return `亲族：还有 ${left} 个亲族字待你发现`;
}

/* 字卡弹窗：isNew＝新炼出（带印章），否则为图鉴查看 */
function showCharModal(ch, isNew, a, b) {
  const it = items[ch];
  el.foundChar.textContent = ch;
  el.foundPy.textContent = it.p;
  el.foundStory.textContent = it.d;
  el.foundStamp.style.display = isNew ? "" : "none";
  el.foundAgain.hidden = !isNew;
  el.foundAgain.dataset.ch = ch;
  el.foundCat.textContent = a ? `${it.c}类 · ${a} ＋ ${b} 合成` : `${it.c}类 · 本源元素，开局即有`;
  const kin = kinshipLine(ch);
  el.foundMore.textContent = kin || (isNew ? "（它暂时引不出新字了）" : "（暂无亲族）");
  el.foundClose.textContent = isNew ? "收入图鉴" : "收 起";
  el.foundChar.style.animation = "none"; void el.foundChar.offsetWidth; el.foundChar.style.animation = "";
  showMask("foundMask");
}

/* 连击徽章（30 秒窗口可视化） */
function showCombo() {
  if (combo < 2) { hideCombo(); return; }
  el.comboNum.textContent = "连炼 ×" + combo;
  el.comboBadge.hidden = false;
  el.comboBar.style.transition = "none"; el.comboBar.style.width = "100%";
  void el.comboBar.offsetWidth;
  el.comboBar.style.transition = "width 30s linear"; el.comboBar.style.width = "0%";
}
function hideCombo() { el.comboBadge.hidden = true; }

/* 新字滚动定位并闪烁（关闭弹窗重绘后依然生效） */
function revealNewChip(ch) {
  lastRevealed = { ch, t: Date.now() };
  renderChips();
  const cell = el.chipGrid.querySelector(`.chip[data-ch="${ch}"]`);
  if (cell) cell.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

function discover(ch, a, b) {
  discSet.add(ch); S.disc.push(ch); newBadges.add(ch);
  combo++; clearTimeout(comboTimer);
  comboTimer = setTimeout(() => { combo = 0; hideCombo(); }, 30000);
  if (combo > S.stats.maxCombo) S.stats.maxCombo = combo;
  const gain = 8 + Math.min(combo - 1, 4) * 4;
  S.insight += gain;
  failStreak = 0;

  burst(ch);
  sfx.win(combo);
  const head = combo >= 5 ? "妙笔连珠！" : combo > 1 ? `连炼 ${combo}！` : "炼成了！";
  furnaceMsg(`${head}「${a}」＋「${b}」→「${ch}」（悟性 +${gain}）`, "ok");
  showCombo();
  showCharModal(ch, true, a, b);

  if (daily.active && ch === daily.target) settleDailyWin();   // 每日一题：炼中目标
  checkAchievements();
  if (S.disc.length === DISCOVERABLE.length) setTimeout(finishGame, 500);
  save(); updateHUD();
  revealNewChip(ch);
}

function finishGame() {
  showMask("endMask"); sfx.ach();
  let i = 0;
  const t = setInterval(() => {
    burst("字", 80 + Math.random() * (innerWidth - 160), 80 + Math.random() * (innerHeight - 200), 30);
    if (++i > 7) clearInterval(t);
  }, 260);
}

let failStreak = 0;
function forge() {
  if (!(slotA && slotB)) return;
  if (daily.active) daily.left--;          // 每日一题：每炉必耗一步
  S.stats.att++;
  triedSet.add(pairKey(slotA, slotB));
  const entries = pairMap.get(pairKey(slotA, slotB)) || [];
  const fresh = entries.filter(e => !discSet.has(e.r));
  if (fresh.length) {
    const e = pick(fresh);
    if (daily.active) daily.log.push(e.r === daily.target ? "hit" : "new");
    discover(e.r, e.a, e.b);
    if (daily.active) updateDailyStrip();
  } else {
    S.stats.fail++; combo = 0; hideCombo(); failStreak++;
    let line = entries.length ? pick(D.alreadyLines) : pick(D.failLines);
    if (failStreak === 3 || failStreak === 9) line += "——连折数炉，要不问问「提示一半」？";
    furnaceMsg(line, "bad");
    el.furnace.classList.remove("shake"); void el.furnace.offsetWidth; el.furnace.classList.add("shake");
    sfx.fail();
    save(); updateHUD();
    if (daily.active) {
      daily.log.push("fail");
      if (daily.left <= 0) { settleDailyFail(); return; }
      updateDailyStrip();
    }
  }
}

/* ---------- 藏字阁 ---------- */
let libCat = "全部", libQ = "";
function renderCatChips() {
  const cats = ["全部", ...CAT_ORDER];
  el.catChips.innerHTML = cats.map(c =>
    `<button class="cat-chip${c === libCat ? " on" : ""}" data-cat="${c}">${c}</button>`).join("");
}
let lastRevealed = null; // {ch, t}：最近炼出的字，5 秒内重绘仍保持闪烁
function chipHTML(c, isBase) {
  const it = items[c];
  const flash = lastRevealed && lastRevealed.ch === c && Date.now() - lastRevealed.t < 5000 ? " flash" : "";
  return `<button class="chip ${isBase ? "base-chip" : ""} ${newBadges.has(c) ? "is-new" : ""} ${flash} c-${it.c}" data-ch="${c}" title="${it.d}">
    <span class="zi">${c}</span><span class="py">${it.p}</span></button>`;
}
function renderChips() {
  const scrollKeep = el.chipGrid.scrollTop;
  const q = libQ.trim().toLowerCase();
  const list = [
    ...(libCat === "全部" ? bases : (libCat === "基础" ? bases : [])),
    ...S.disc.filter(c => libCat === "全部" || libCat === "基础" || items[c].c === libCat).reverse(),
  ].filter(c => !q || c.includes(libQ.trim()) || items[c].p.toLowerCase().includes(q));
  el.chipGrid.innerHTML = list.map(c => chipHTML(c, bases.includes(c))).join("");
  el.chipGrid.scrollTop = scrollKeep;
  el.libEmpty.hidden = list.length > 0;
  el.libCount.textContent = `（本源 ${bases.length} · 已炼 ${S.disc.length}）`;
}

/* ---------- HUD ---------- */
function updateHUD() {
  const n = S.disc.length, tot = DISCOVERABLE.length;
  el.progFill.style.width = ((n / tot) * 100).toFixed(1) + "%";
  el.progText.textContent = `${n} / ${tot}`;
  el.insight.textContent = S.insight;
  el.statLine.textContent = `尝试 ${S.stats.att} · 失手 ${S.stats.fail} · 最高连击 ${S.stats.maxCombo}`;
  el.recent.innerHTML = S.disc.slice(-5).reverse().map(c => `<b>${c}</b>`).join("") || "—";
}

/* ---------- 图鉴 ---------- */
function renderCodex() {
  el.codexGroups.innerHTML = CAT_ORDER.map(cat => {
    const cs = ALL.filter(c => items[c].c === cat);
    const got = cs.filter(c => discSet.has(c) || bases.includes(c)).length;
    return `<div class="codex-group">
      <h4>${cat}<span>${got} / ${cs.length}</span></h4>
      <div class="codex-grid">${cs.map(c => {
        const known = bases.includes(c) || discSet.has(c);
        return known
          ? `<div class="codex-cell known c-${cat}" data-ch="${c}" title="${items[c].d}"><span class="zi">${c}</span><span class="py">${items[c].p}</span></div>`
          : `<div class="codex-cell locked"><span class="zi">？</span><span class="py">未得</span></div>`;
      }).join("")}</div></div>`;
  }).join("");
}

/* ---------- 成就 ---------- */
function achMet(a) {
  switch (a.type) {
    case "count":  return S.disc.length >= a.n;
    case "list":   return a.items.every(c => discSet.has(c));
    case "sandie": return D.sandieChars.filter(c => discSet.has(c)).length >= a.n;
    case "cat":    return S.disc.filter(c => items[c].c === a.cat).length >= a.n;
    case "all":    return S.disc.length === DISCOVERABLE.length;
  }
}
function checkAchievements(silent) {
  for (const a of D.achievements) {
    if (!S.ach.includes(a.id) && achMet(a)) {
      S.ach.push(a.id);
      if (!silent) { toast(`成就达成 · ${a.name}`); sfx.ach(); }
    }
  }
  checkDailyBadges(silent);   // 打卡徽章与既有成就同一路径检查（启动静默、游玩时点亮）
}
function achProgress(a) {
  switch (a.type) {
    case "count":  return [S.disc.length, a.n];
    case "list":   return [a.items.filter(c => discSet.has(c)).length, a.items.length];
    case "sandie": return [D.sandieChars.filter(c => discSet.has(c)).length, a.n];
    case "cat":    return [S.disc.filter(c => items[c].c === a.cat).length, a.n];
    case "all":    return [S.disc.length, DISCOVERABLE.length];
  }
}
function renderAch() {
  el.achCount.textContent = `（${S.ach.length} / ${D.achievements.length}）`;
  el.achList.innerHTML = D.achievements.map(a => {
    const done = S.ach.includes(a.id);
    const [p, t] = achProgress(a);
    return `<div class="ach-item${done ? " done" : ""}">
      <div class="ach-medal">${done ? "成" : "？"}</div>
      <div class="ach-txt"><b>${a.name}</b><span>${a.desc}${done ? "" : `（${Math.min(p, t)} / ${t}）`}</span></div></div>`;
  }).join("");
}

/* ---------- 提示 ---------- */
function hintCandidates() {
  const out = [];
  for (const [k, es] of pairMap) {
    const [a, b] = k.split("|");
    if (discSet.has(a) || bases.includes(a)) {
      if (discSet.has(b) || bases.includes(b)) {
        if (es.some(e => !discSet.has(e.r))) out.push({ a, b });
      }
    }
  }
  return out;
}
function useHint(level) {
  const cost = level === 1 ? 6 : 15;
  if (S.insight < cost) { toast(`悟性不足（需 ${cost}）——多炼字、答问答可赚悟性`); sfx.fail(); return; }
  const cand = hintCandidates();
  if (!cand.length) { toast("所有能炼的都被你炼完了，还提示什么！"); return; }
  const h = pick(cand);
  S.insight -= cost; save(); updateHUD();
  if (daily.active) { DSR.usedHint++; saveDaily(); }   // 每日一题：挑战中用过提示，成绩卡如实记录
  if (level === 1) {
    const one = pick([h.a, h.b]);
    furnaceMsg(`拿「${one}」去配配看——另一半，你自己想。`, "ok");
    slotA = one; slotB = null; renderSlots();
    toast(`提示已入炉：从「${one}」出发试试`);
  } else {
    furnaceMsg(`天机尽泄：「${h.a}」＋「${h.b}」必有新字。`, "ok");
    slotA = h.a; slotB = h.b; renderSlots();
  }
  sfx.win(1);
}

/* ---------- 闲置炉语 ---------- */
const IDLE_MS = 22000;
let idleTimer = null;
function pokeIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(idleWhisper, IDLE_MS);
}
function idleWhisper() {
  if (maskCount > 0 || !el.foundMask.hidden) { pokeIdle(); return; }
  const cands = hintCandidates();
  let t;
  if (cands.length && Math.random() < 0.6) {
    const h = pick(cands);
    t = pick([
      `炉膛低语：「${h.a}」遇上「${h.b}」，会是什么？`,
      `听说「${h.a}」和「${h.b}」有缘……`,
      `「${h.a}」＋「${h.b}」这一炉，还没开过火吧？`,
    ]);
  } else {
    t = pick(D.idleLines);
  }
  furnaceMsg(t, "");
  pokeIdle();
}

/* ---------- 拆字问答 ---------- */
let QZ = null;
function quizStartScreen() {
  const pool = S.disc.filter(c => !bases.includes(c));
  el.quizTitle.textContent = "拆字问答";
  el.quizBody.innerHTML = `
    <p class="quiz-ask">反其道而行：给你一个字，猜它是哪两个字合出来的。</p>
    <p class="quiz-meta">十题一局 · 答对一题得 3 悟性 · 当前最佳：${S.stats.quizBest || 0} 分</p>
    <button class="quiz-start-btn" id="quizStart">开 考</button>
    ${pool.length < 8 ? `<p class="quiz-story">（字还太少，凑够 8 个已炼出的字才能开考）</p>` : ""}`;
  const b = $("quizStart");
  if (pool.length < 8) b.disabled = true, b.style.opacity = .5;
  b.onclick = startQuiz;
}
function makeOption(ch) {
  const pairs = producedBy[ch];
  const right = pick(pairs);
  const rightKey = pairKey(right[0], right[1]);
  const pool = [...new Set([...bases, ...S.disc])];
  const opts = [{ a: right[0], b: right[1], ok: true }];
  let guard = 0;
  while (opts.length < 4 && guard++ < 200) {
    const a = pick(pool), b = pick(pool);
    if (pairKey(a, b) === rightKey) continue;
    if (opts.some(o => pairKey(o.a, o.b) === pairKey(a, b))) continue;
    opts.push({ a, b, ok: false });
  }
  for (let i = opts.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [opts[i], opts[j]] = [opts[j], opts[i]]; }
  return { ch, opts, right };
}
function startQuiz() {
  const pool = S.disc.filter(c => !bases.includes(c));
  const qs = [];
  const shuffled = [...pool].sort(() => Math.random() - .5);
  for (const c of shuffled) { if (qs.length >= 10) break; qs.push(makeOption(c)); }
  QZ = { qs, i: 0, score: 0 };
  renderQuizQ();
}
function renderQuizQ() {
  const q = QZ.qs[QZ.i];
  el.quizTitle.textContent = `拆字问答 · 第 ${QZ.i + 1} / ${QZ.qs.length} 题`;
  el.quizBody.innerHTML = `
    <div class="quiz-qi">${q.ch}</div>
    <div class="quiz-ask">它由哪两个字合成？</div>
    <div class="quiz-opts">${q.opts.map((o, i) =>
      `<button class="quiz-opt" data-i="${i}">${o.a} ＋ ${o.b}</button>`).join("")}
    </div>
    <div class="quiz-res" id="quizRes"></div>
    <div id="quizStory"></div>`;
  el.quizBody.querySelectorAll(".quiz-opt").forEach(btn => {
    btn.onclick = () => {
      const o = q.opts[+btn.dataset.i];
      const all = el.quizBody.querySelectorAll(".quiz-opt");
      all.forEach(b2 => (b2.disabled = true));
      const res = $("quizRes"), story = $("quizStory");
      if (o.ok) {
        btn.classList.add("right");
        QZ.score++; S.insight += 3;
        res.innerHTML = `对！+3 悟性（当前得分 <b>${QZ.score}</b>）`;
      } else {
        btn.classList.add("wrong");
        all.forEach((b2, i2) => { if (q.opts[i2].ok) b2.classList.add("right"); });
        res.innerHTML = `错。正确是「${q.right[0]} ＋ ${q.right[1]}」`;
      }
      story.innerHTML = `<p class="quiz-story">${items[q.ch].d}</p><button class="quiz-next-btn" id="quizNext">${QZ.i + 1 < QZ.qs.length ? "下一题" : "看成绩"}</button>`;
      sfx.quiz(o.ok);
      save(); updateHUD();
      $("quizNext").onclick = () => {
        QZ.i++;
        if (QZ.i < QZ.qs.length) renderQuizQ(); else quizEnd();
      };
    };
  });
}
function quizEnd() {
  if (QZ.score > (S.stats.quizBest || 0)) S.stats.quizBest = QZ.score;
  save(); updateHUD();
  el.quizTitle.textContent = "拆字问答 · 放榜";
  el.quizBody.innerHTML = `
    <div class="quiz-qi">${QZ.score >= 9 ? "甲" : QZ.score >= 7 ? "乙" : QZ.score >= 5 ? "丙" : "丁"}</div>
    <p class="quiz-ask">十题得 ${QZ.score} 分，共获 ${QZ.score * 3} 悟性</p>
    <p class="quiz-meta">历史最佳：${S.stats.quizBest} 分</p>
    <button class="quiz-start-btn" id="quizAgain">再考一局</button>`;
  $("quizAgain").onclick = startQuiz;
  sfx.ach();
  QZ = null;
}

/* ---------- 配方图谱 ---------- */
let graphQ = "";
function renderGraph() {
  const q = graphQ.trim().toLowerCase();
  el.graphProg.textContent = `已发现 ${S.disc.length} / ${DISCOVERABLE.length} · 全图约 600 字`;
  const list = DISCOVERABLE.filter(c => {
    if (!q) return true;
    return c.includes(graphQ.trim()) || items[c].p.toLowerCase().includes(q);
  });
  el.graphGrid.innerHTML = list.map(c => {
    const got = discSet.has(c);
    return `<button class="g-tile ${got ? "got" : "unk"}" data-ch="${c}" title="${got ? items[c].d : "尚未炼出"}">${
      got ? `<span class="zi">${c}</span><span class="py">${items[c].p}</span>`
          : `<span class="zi">？</span><span class="py">未得</span>`}</button>`;
  }).join("") || `<p class="graph-empty">图谱里没有这个字，换个别名试试。</p>`;
}
/* 配方链：从该字一路追到本源。已发现正常显示，未发现只显「？」，不剧透 */
function graphChainRows(root) {
  const rows = [];
  const seen = new Set();
  (function walk(ch, depth) {
    if (depth > 8) return;
    if (bases.includes(ch)) { rows.push({ t: "base", ch, depth }); return; }
    if (!discSet.has(ch)) { rows.push({ t: "unk", depth }); return; }
    if (seen.has(ch)) { rows.push({ t: "dup", ch, depth }); return; }
    seen.add(ch);
    const pairs = producedBy[ch] || [];
    pairs.forEach(([a, b], i) => rows.push({ t: "eq", ch, a, b, alt: i > 0, depth }));
    const kids = [];
    pairs.forEach(([a, b]) => { if (!kids.includes(a)) kids.push(a); if (!kids.includes(b)) kids.push(b); });
    kids.forEach(k => walk(k, depth + 1));
  })(root, 0);
  return rows;
}
function renderGraphChain(ch) {
  const got = discSet.has(ch);
  const it = items[ch];
  let html = got
    ? `<div class="g-chain-head"><span class="g-big">${ch}</span><span class="g-head-meta"><b>${it.p}</b> · ${it.c}类<p>${it.d}</p></span></div>`
    : `<div class="g-chain-head unk"><span class="g-big">？</span><span class="g-head-meta"><b>尚未炼出</b><p>配方链里已知的路径如下，未发现的字一律以「？」示人。</p></span></div>`;
  html += graphChainRows(ch).map(r => {
    const ind = ` style="padding-left:${12 + r.depth * 26}px"`;
    if (r.t === "eq") {
      const part = c => bases.includes(c) ? `<span class="g-zi base">${c}</span>`
        : discSet.has(c) ? `<span class="g-zi got">${c}</span>` : `<span class="g-zi unk">？</span>`;
      return `<div class="g-row"${ind}>${r.alt
        ? `<i class="g-alt">＝ 或</i>`
        : `<b class="g-ch${discSet.has(r.ch) ? "" : " unk"}">${discSet.has(r.ch) ? r.ch : "？"}</b><i class="g-alt">＝</i>`}${part(r.a)}<i class="g-alt">＋</i>${part(r.b)}</div>`;
    }
    if (r.t === "base") return `<div class="g-row"${ind}><span class="g-zi base">${r.ch}</span><span class="g-tag">本源</span></div>`;
    if (r.t === "unk")  return `<div class="g-row"${ind}><span class="g-zi unk">？</span><span class="g-tag">尚未炼出</span></div>`;
    return `<div class="g-row"${ind}><span class="g-zi got">${r.ch}</span><span class="g-tag">前面已展开</span></div>`;
  }).join("");
  el.graphChain.innerHTML = html;
  el.graphChain.hidden = false;
}

/* ---------- 每日一题 ---------- */
function hash32(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function dailyDateStr(d) {
  d = d || new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function dailyTargetFor(dateStr) { return DISCOVERABLE[hash32(dateStr) % DISCOVERABLE.length]; }

/* 步数上限：由配方数据现算——worst = 炼成该字在最坏运气下的最少开炉数
   （每炉必耗一步：一对材料有 k 条配方时要按最坏情况逐条试出） */
const REACH = (function () {
  const pairCount = new Map();
  recipes.forEach(([a, b]) => { const k = pairKey(a, b); pairCount.set(k, (pairCount.get(k) || 0) + 1); });
  const depth = {}, worst = {};
  for (const c of ALL) { depth[c] = bases.includes(c) ? 0 : Infinity; worst[c] = bases.includes(c) ? 0 : Infinity; }
  let changed = true;
  while (changed) {
    changed = false;
    for (const [a, b, r] of recipes) {
      if (depth[a] === Infinity || depth[b] === Infinity) continue;
      const d = Math.max(depth[a], depth[b]) + 1;
      const w = worst[a] + worst[b] + (pairCount.get(pairKey(a, b)) || 1);
      if (d < depth[r]) { depth[r] = d; changed = true; }
      if (w < worst[r]) { worst[r] = w; changed = true; }
    }
  }
  return { depth, worst };
})();
function dailyLimit(ch) { return Math.max(8, Math.min(12, (REACH.worst[ch] || 1) + 4)); }

const DAILY_KEY = "lianzi.daily.v1";
let DSR = null;                                   // 持久化：{ date, steps, done, usedHint, best, finalLog, hist }
let daily = { active: false, target: null, left: 0, log: [] };  // 挑战中状态（不持久化，刷新视为放弃）
let dailyTestDate = null;                         // ?daily=YYYY-MM-DD 测试日期
function loadDaily() {
  try {
    const raw = localStorage.getItem(DAILY_KEY);
    if (raw) { const o = JSON.parse(raw); if (o && o.date && typeof o.steps === "number") return o; }
  } catch (e) { /* 损坏则重来 */ }
  return null;
}
function saveDaily() { try { localStorage.setItem(DAILY_KEY, JSON.stringify(DSR)); } catch (e) {} }
function dailyDayNum(dateStr) {   // 自 2026-11-28 起的第几天（+1）
  const [y, m, d] = dateStr.split("-").map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(2026, 10, 28)) / 86400000) + 1;
}
function dailyEmojiLog(log) { return (log || []).map(k => k === "hit" ? "🟩" : k === "new" ? "🟨" : "⬜").join(""); }

/* 换题归档：旧成绩进 hist（保留最近 60 条），再发新题。先归档、后重置，顺序不能反 */
function rollDaily(effToday) {
  const hist = (DSR && DSR.hist) || {};
  if (DSR && DSR.date && DSR.date !== effToday) {
    hist[DSR.date] = { done: !!DSR.done, steps: (DSR.finalLog || []).length, usedHint: DSR.usedHint || 0 };
  }
  const keys = Object.keys(hist).sort();
  while (keys.length > 60) delete hist[keys.shift()];
  DSR = { date: effToday, steps: dailyLimit(dailyTargetFor(effToday)), done: false, usedHint: 0, best: null, finalLog: null, hist };
  saveDaily();
}
function startDaily() {
  daily = { active: true, target: dailyTargetFor(DSR.date), left: DSR.steps, log: [] };
  DSR.done = false; DSR.finalLog = null;
  saveDaily();
  hideMask("dailyMask");
  updateDailyStrip();
  toast("开炼！今日目标已挂在炉边");
}
function settleDailyWin() {
  daily.active = false;
  DSR.done = true;
  DSR.finalLog = daily.log.slice();
  if (DSR.best == null || daily.log.length < DSR.best) DSR.best = daily.log.length;
  saveDaily();
  toast("今日题成");
  updateDailyStrip();
  if (!el.dailyMask.hidden) renderDaily();
}
function settleDailyFail() {
  daily.active = false;
  DSR.finalLog = daily.log.slice();
  saveDaily();
  updateDailyStrip();
  renderDaily();
  showMask("dailyMask");
}
function updateDailyStrip() {
  if (daily.active) {
    el.dailyStrip.innerHTML = `今日目标「<b>${daily.target}</b>」· 剩 <b>${daily.left}</b> 步`;
    el.dailyStrip.hidden = false;
  } else {
    el.dailyStrip.hidden = true;
  }
}
function renderDaily() {
  const target = dailyTargetFor(DSR.date);
  const revealed = DSR.done || daily.active || (DSR.finalLog && DSR.finalLog.length);
  const log = daily.active ? daily.log : (DSR.finalLog || []);
  const stateLine = `第 ${dailyDayNum(DSR.date)} 天 · 限 ${DSR.steps} 步${dailyTestDate ? ' · <b class="daily-test">测试日期</b>' : ""}`;
  let body = `<div class="quiz-qi daily-qi">${revealed ? target : "？"}</div>
    <p class="quiz-meta">${stateLine}</p>`;
  if (log.length) {
    body += `<div class="daily-grid">${dailyEmojiLog(log)}</div>`;
  } else if (!daily.active) {
    body += `<div class="daily-grid daily-grid-empty">今日尚未开炉</div>`;
  }
  if (DSR.done) {
    body += `<p class="quiz-res">已通关 · ${DSR.finalLog.length} 步炼成${DSR.best != null ? ` · 历史最佳 ${DSR.best} 步` : ""}</p>`;
  } else if (daily.active) {
    body += `<p class="quiz-res">挑战中 · 剩 ${daily.left} 步</p>`;
  } else if (DSR.finalLog && DSR.finalLog.length) {
    body += `<p class="quiz-res">步数用尽，未炼出目标——可再挑战</p>`;
  }
  body += `<p class="quiz-story">同一天全站同题；提示照常扣悟性。刷新页面视为放弃本次挑战（已通关的成绩不受影响）。</p>`;
  body += `<div class="daily-btns">`;
  if (!DSR.done && !daily.active && !(DSR.finalLog && DSR.finalLog.length)) {
    body += `<button class="quiz-start-btn" id="dailyGo">开炼今日</button>`;
  }
  if (DSR.done || (DSR.finalLog && DSR.finalLog.length)) {
    body += `<button class="quiz-start-btn" id="dailyCard">复制成绩卡</button>`;
  }
  if (!DSR.done && !daily.active && DSR.finalLog && DSR.finalLog.length) {
    body += `<button class="quiz-start-btn" id="dailyRetry">再挑战</button>`;
  }
  body += `<button class="quiz-next-btn" data-dclose="1">关 闭</button></div>`;
  el.dailyBody.innerHTML = body;
  renderDailyCheckin(); renderDailyBadges();   // 打卡区 + 徽章区
  const go = $("dailyGo"); if (go) go.onclick = startDaily;
  const retry = $("dailyRetry"); if (retry) retry.onclick = startDaily;
  const card = $("dailyCard"); if (card) card.onclick = copyDailyCard;
  const close = el.dailyBody.querySelector("[data-dclose]"); if (close) close.onclick = () => hideMask("dailyMask");
}
async function copyDailyCard() {
  const log = DSR.finalLog || [];
  const text = [
    "炼字·每日一题 " + DSR.date,
    (DSR.done ? "✅ " : "❌ ") + log.length + "/" + DSR.steps + " 步 · " + (DSR.usedHint ? "提示×" + DSR.usedHint : "无提示"),
    dailyEmojiLog(log),
  ].join("\n");
  try {
    await navigator.clipboard.writeText(text);
    toast("成绩卡已复制到剪贴板");
  } catch (e) {
    prompt("自动复制失败，手动全选复制这串成绩卡：", text);
  }
}

/* ---------- 打卡与徽章（成就区块） ----------
 * 连续天数按 lianzi.daily.v1 的 hist 回放，断一天归零；
 * 徽章全部本地判断，只把已达成徽章存进 lianzi.achieve.v1（徽章 id → 达成日期），不重复存 hist。 */
const ACHIEVE_KEY = "lianzi.achieve.v1";
const DAILY_BADGES = [
  { id: "first",   ch: "通", name: "首次通关",   cond: "完成一次每日一题" },
  { id: "streak3", ch: "三", name: "连续 3 天",  cond: "连续打卡 3 天" },
  { id: "streak7", ch: "七", name: "连续 7 天",  cond: "连续打卡 7 天" },
  { id: "disc100", ch: "百", name: "发现 100 字", cond: "累计炼出 100 字" },
  { id: "disc300", ch: "博", name: "发现 300 字", cond: "累计炼出 300 字" },
  { id: "nohint",  ch: "纯", name: "无提示通关", cond: "不用提示完成一次每日一题" },
];
let ACHB = (function () {
  try {
    const raw = localStorage.getItem(ACHIEVE_KEY);
    if (raw) { const o = JSON.parse(raw); if (o && typeof o === "object" && !Array.isArray(o)) return o; }
  } catch (e) { /* 损坏则重来 */ }
  return {};
})();
function saveAchieve() { try { localStorage.setItem(ACHIEVE_KEY, JSON.stringify(ACHB)); } catch (e) {} }

/* ACH-PURE-BEGIN（纯函数：供 hist 回放验证抽取，不碰状态） */
function dailyDateShift(dateStr, delta) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d) + delta * 86400000);
  return t.getUTCFullYear() + "-" + String(t.getUTCMonth() + 1).padStart(2, "0") + "-" + String(t.getUTCDate()).padStart(2, "0");
}
/* 连续天数：hist = { "YYYY-MM-DD": { done, usedHint } }；todayRec 为今日状态（null = 今天没开过页面）。
   play = 连续打卡天数（开过页面就算，断一天归零）；win = 当前连胜（连续通关，今天未通不视作断）；
   totalWins = 总通关天数。 */
function dailyStreaks(hist, todayStr, todayRec) {
  const m = Object.assign({}, hist || {});
  if (todayRec) m[todayStr] = { done: !!todayRec.done };
  const back = s => dailyDateShift(s, -1);
  let play = 0, d = m[todayStr] ? todayStr : back(todayStr);
  while (m[d]) { play++; d = back(d); }
  let win = 0;
  d = (m[todayStr] && m[todayStr].done) ? todayStr : back(todayStr);
  while (m[d] && m[d].done) { win++; d = back(d); }
  const totalWins = Object.keys(m).filter(k => m[k] && m[k].done).length;
  return { play, win, totalWins };
}
/* ACH-PURE-END */

function hasNoHintWin(hist, todayRec) {
  const h = hist || {};
  for (const k of Object.keys(h)) if (h[k] && h[k].done && !(h[k].usedHint > 0)) return true;
  return !!(todayRec && todayRec.done && !(todayRec.usedHint > 0));
}
function dailyBadgeMet(id, streaks) {
  switch (id) {
    case "first":   return streaks.totalWins >= 1;
    case "streak3": return streaks.play >= 3;
    case "streak7": return streaks.play >= 7;
    case "disc100": return S.disc.length >= 100;
    case "disc300": return S.disc.length >= 300;
    case "nohint":  return hasNoHintWin((DSR && DSR.hist) || {}, DSR && DSR.date ? DSR : null);
  }
  return false;
}
function checkDailyBadges(silent) {
  const todayStr = DSR && DSR.date ? DSR.date : dailyDateStr();
  const streaks = dailyStreaks((DSR && DSR.hist) || {}, todayStr, DSR && DSR.date ? DSR : null);
  let lit = 0;
  for (const b of DAILY_BADGES) {
    if (!ACHB[b.id] && dailyBadgeMet(b.id, streaks)) {
      ACHB[b.id] = dailyDateStr();
      lit++;
      if (!silent) setTimeout(() => toast(`徽章点亮 · ${b.name}`), 1100);  // 让位给「今日题成」等先发出的提示
    }
  }
  if (lit) {
    saveAchieve();
    if (!silent) sfx.ach();
    if (!el.dailyMask.hidden) { renderDailyCheckin(); renderDailyBadges(); }
  }
  return lit;
}
function dailyStreaksNow() {
  const todayStr = DSR && DSR.date ? DSR.date : dailyDateStr();
  return dailyStreaks((DSR && DSR.hist) || {}, todayStr, DSR && DSR.date ? DSR : null);
}
function renderDailyCheckin() {
  const st = dailyStreaksNow();
  el.dailyCheckin.innerHTML = `<div class="streaks-title">打 卡</div>
    <div class="streak-row">
      <div class="streak-box"><b>${st.play}</b><span>连续天数</span></div>
      <div class="streak-box"><b>${st.totalWins}</b><span>总通关天数</span></div>
      <div class="streak-box"><b>${st.win}</b><span>当前连胜</span></div>
    </div>`;
}
function renderDailyBadges() {
  el.dailyBadges.innerHTML = `<div class="badges-title">徽 章</div>
    <div class="badge-grid">${DAILY_BADGES.map(b => {
      const got = !!ACHB[b.id];
      return `<div class="badge-item${got ? " lit" : ""}" title="${got ? "达成于 " + ACHB[b.id] : b.cond}">
        <span class="badge-medal">${b.ch}</span>
        <span class="badge-txt"><b>${b.name}</b><i>${got ? "已达成" : b.cond}</i></span>
      </div>`;
    }).join("")}</div>`;
}
window.__LIANZI_ACH__ = { dailyStreaks, dailyDateShift, dailyBadgeMet, DAILY_BADGES };

/* ---------- 导出 / 导入 / 重置 ---------- */
async function exportSave() {
  const code = "LZ1-" + btoa(unescape(encodeURIComponent(JSON.stringify({ d: S.disc, i: S.insight, a: S.ach, t: [...triedSet], s: S.stats }))));
  try {
    await navigator.clipboard.writeText(code);
    toast("进度码已复制到剪贴板，妥善保存");
  } catch (e) {
    prompt("自动复制失败，手动全选复制这串进度码：", code);
  }
}
function importSave() {
  const p = prompt("粘贴进度码：");
  if (!p) return;
  try {
    const raw = p.trim();
    if (!raw.startsWith("LZ1-")) throw 0;
    const o = JSON.parse(decodeURIComponent(escape(atob(raw.slice(4)))));
    if (!Array.isArray(o.d)) throw 0;
    const valid = o.d.filter(c => DISCOVERABLE.includes(c));
    o.d.forEach(c => { if (!discSet.has(c)) { discSet.add(c); S.disc.push(c); } });
    if (typeof o.i === "number") S.insight += o.i;
    if (Array.isArray(o.a)) o.a.forEach(id => { if (!S.ach.includes(id) && D.achievements.some(x => x.id === id)) S.ach.push(id); });
    if (Array.isArray(o.t)) o.t.forEach(k => { if (typeof k === "string" && k.length < 12 && triedSet.size < 20000) triedSet.add(k); });
    save(); renderChips(); updateHUD(); renderAch();
    checkAchievements(true);
    toast(`导入成功：新增 ${valid.length} 个字`);
    sfx.ach();
  } catch (e) { toast("进度码无效"); }
}
function resetSave() {
  if (!confirm("确定散尽功力？所有炼出的字、悟性与成就都会清零。")) return;
  localStorage.removeItem(SAVE_KEY);
  S = defaultState(); discSet = new Set(); newBadges.clear();
  triedSet = new Set();
  combo = 0; failStreak = 0; lastRevealed = null;
  clearTimeout(comboTimer); hideCombo();
  clearSlots(); furnaceMsg("一切归零。炉火重新燃起。", "");
  renderChips(); updateHUD(); renderAch(); renderCodex();
  hideMask("setMask");
  toast("已重置，从头再炼");
}

/* ---------- 事件绑定 ---------- */
el.forge.onclick = () => { forge(); pokeIdle(); };
el.slotA.onclick = () => { slotA = null; renderSlots(); pokeIdle(); };
el.slotB.onclick = () => { slotB = null; renderSlots(); pokeIdle(); };

el.chipGrid.addEventListener("click", e => {
  const c = e.target.closest(".chip");
  if (c) { fillSlot(c.dataset.ch); pluck(PENTA[0], 0, .18, .05); pokeIdle(); }
});
el.catChips.addEventListener("click", e => {
  const c = e.target.closest(".cat-chip");
  if (c) { libCat = c.dataset.cat; renderCatChips(); renderChips(); }
});
el.libSearch.addEventListener("input", () => { libQ = el.libSearch.value; renderChips(); });

$("btnCodex").onclick = () => { renderCodex(); showMask("codexMask"); };
$("codexGroups").addEventListener("click", e => {
  const cell = e.target.closest(".codex-cell.known");
  if (!cell) return;
  const pair = (producedBy[cell.dataset.ch] || [])[0];
  showCharModal(cell.dataset.ch, false, pair && pair[0], pair && pair[1]);
});
$("btnAch").onclick   = () => { renderAch(); showMask("achMask"); };
$("btnQuiz").onclick  = () => { quizStartScreen(); showMask("quizMask"); };
$("btnGraph").onclick = () => { renderGraph(); el.graphChain.hidden = true; showMask("graphMask"); };
el.graphSearch.addEventListener("input", () => { graphQ = el.graphSearch.value; renderGraph(); });
el.graphGrid.addEventListener("click", e => {
  const tile = e.target.closest(".g-tile");
  if (tile) { renderGraphChain(tile.dataset.ch); el.graphChain.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
});
$("btnSet").onclick   = () => { el.setSound.checked = S.sound; showMask("setMask"); };

el.foundClose.onclick = () => { hideMask("foundMask"); newBadges.clear(); renderChips(); };
el.foundAgain.onclick = () => {
  const ch = el.foundAgain.dataset.ch;
  hideMask("foundMask");
  newBadges.clear(); renderChips();
  slotA = ch; slotB = null; renderSlots();
  furnaceMsg(`「${ch}」已入炉，再配一味试试。`, "ok");
  pokeIdle();
};
el.hint1.onclick = () => useHint(1);
el.hint2.onclick = () => useHint(2);

el.setSound.onchange = () => { S.sound = el.setSound.checked; save(); };
$("btnExport").onclick = exportSave;
$("btnImport").onclick = importSave;
$("btnReset").onclick = resetSave;

document.querySelectorAll("[data-close]").forEach(b => { b.onclick = () => hideMask(b.dataset.close); });
document.querySelectorAll(".mask").forEach(m => {
  m.addEventListener("click", e => { if (e.target === m) hideMask(m.id); });
});
addEventListener("keydown", e => {
  if (e.key === "Enter") {
    if (!el.foundMask.hidden) { el.foundClose.click(); return; }
    if (!el.forge.disabled && maskCount === 0) forge();
  }
  if (e.key === "Escape") document.querySelectorAll(".mask:not([hidden])").forEach(m => hideMask(m.id));
});

/* ---------- 启动 ---------- */
S = load();
discSet = new Set(S.disc);
triedSet = new Set(S.tried || []);
/* 每日一题初始化：?daily=YYYY-MM-DD 合法时替代今天（仅测试便利）；旧成绩先归档再发新题 */
(function initDaily() {
  const qp = new URLSearchParams(location.search).get("daily");
  dailyTestDate = qp && /^\d{4}-\d{2}-\d{2}$/.test(qp) ? qp : null;
  DSR = loadDaily();
  const effToday = dailyTestDate || dailyDateStr();
  if (!DSR || DSR.date !== effToday) rollDaily(effToday);
})();
window.__LIANZI_DAILY__ = { targetFor: dailyTargetFor, limitFor: dailyLimit };
el.btnDaily.onclick = () => { renderDaily(); showMask("dailyMask"); };
renderCatChips(); renderChips(); renderSlots(); updateHUD();
furnaceMsg(S.disc.length ? `欢迎回来，已炼 ${S.disc.length} 字。炉火正温。` : "从「日」和「月」开始试试？合字如炼丹，讲究火候与搭配。", "");
checkAchievements(true);
pokeIdle();
})();

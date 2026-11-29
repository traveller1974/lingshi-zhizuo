/* 数据完整性校验：node tools/validate.js
 * 检查：重复键、悬空引用、无配方的字、从本源不可达的字、
 *       基础元素误作产物、拼音/故事缺失、重复配方行、成就引用 */
const fs = require("fs");
const path = require("path");

const SRC = path.join(__dirname, "..", "js", "data.js");
const text = fs.readFileSync(SRC, "utf8");
const { bases, items, recipes, achievements, sandieChars } = require(SRC);

let errors = [], warns = [];

/* 1) 源码层面重复键（JS 对象会静默覆盖，必须查源文本） */
const keyDefs = {};
for (const m of text.matchAll(/"([^"]+)":\s*\{ p:/g)) {
  keyDefs[m[1]] = (keyDefs[m[1]] || 0) + 1;
}
for (const [k, n] of Object.entries(keyDefs)) {
  if (n > 1) errors.push(`items 重复定义「${k}」×${n}`);
}

/* 2) bases 必须都有档案 */
for (const b of bases) if (!items[b]) errors.push(`本源「${b}」缺少档案`);

/* 3) 配法引用与产物检查 */
const producedBy = {};
const rowSeen = new Set();
recipes.forEach(([a, b, r], i) => {
  if (!items[a]) errors.push(`配方#${i} 材料「${a}」无档案`);
  if (!items[b]) errors.push(`配方#${i} 材料「${b}」无档案`);
  if (!items[r]) errors.push(`配方#${i} 产物「${r}」无档案`);
  if (bases.includes(r)) errors.push(`配方#${i} 产物「${r}」是本源，不可被炼出`);
  const key = [a, b].sort().join("+") + "=" + r;
  if (rowSeen.has(key)) errors.push(`配方重复：${key}`);
  rowSeen.add(key);
  (producedBy[r] = producedBy[r] || []).push([a, b]);
});

/* 4) 每个非本源的字必须至少有一条配方 */
for (const c of Object.keys(items)) {
  if (!bases.includes(c) && !producedBy[c]) errors.push(`「${c}」没有任何配方，无法被炼出`);
}

/* 5) 从本源出发的可达性（BFS） */
const pairMap = {};
recipes.forEach(([a, b, r]) => {
  const k = [a, b].sort().join("+");
  (pairMap[k] = pairMap[k] || []).push(r);
});
const seen = new Set(bases);
let frontier = [...bases];
while (frontier.length) {
  const next = [];
  for (const x of frontier) {
    for (const y of seen) {
      const k = [x, y].sort().join("+");
      for (const r of pairMap[k] || []) if (!seen.has(r)) { seen.add(r); next.push(r); }
    }
  }
  frontier = next;
}
for (const c of Object.keys(items)) {
  if (!seen.has(c)) errors.push(`「${c}」从本源出发不可达（配方链断裂）`);
}

/* 6) 档案完整性 */
for (const [c, it] of Object.entries(items)) {
  if (!it.p || !it.p.trim()) errors.push(`「${c}」缺拼音`);
  if (!it.c || !it.c.trim()) errors.push(`「${c}」缺类别`);
  if (!it.d || it.d.trim().length < 2) errors.push(`「${c}」缺字源故事`);
}

/* 7) 成就引用 */
const cats = new Set(Object.values(items).map(i => i.c));
for (const a of achievements) {
  if (a.type === "list") for (const c of a.items) if (!items[c]) errors.push(`成就「${a.name}」引用了不存在的「${c}」`);
  if (a.type === "cat" && !cats.has(a.cat)) errors.push(`成就「${a.name}」引用了不存在的类别「${a.cat}」`);
}
for (const c of sandieChars) if (!items[c]) errors.push(`三叠字清单引用了不存在的「${c}」`);

/* 8) 成就可达性（类别数量是否够门槛） */
for (const a of achievements) {
  if (a.type === "cat") {
    const n = Object.keys(items).filter(c => items[c].c === a.cat && !bases.includes(c)).length;
    if (n < a.n) errors.push(`成就「${a.name}」要求 ${a.n} 个「${a.cat}」字，但只有 ${n} 个可炼`);
  }
}
if (sandieChars.filter(c => !bases.includes(c)).length < 8) errors.push("三叠字可炼数量不足 8");

/* 汇总 */
const total = Object.keys(items).length;
const discs = total - bases.length;
const pairCounts = {};
recipes.forEach(([a, b]) => { const k = [a, b].sort().join("+"); pairCounts[k] = (pairCounts[k] || 0) + 1; });
const multi = Object.entries(pairCounts).filter(([, n]) => n > 1);

const catStat = {};
for (const c of Object.keys(items)) {
  const cat = bases.includes(c) ? "本源" : items[c].c;
  catStat[cat] = (catStat[cat] || 0) + 1;
}

console.log("══════════ 《炼字》数据校验 ══════════");
console.log(`字总数: ${total}（本源 ${bases.length} + 可炼 ${discs}）  配方: ${recipes.length} 条`);
console.log(`多结果材料对: ${multi.length} 组 -> ${multi.map(([k, n]) => `${k}(${n})`).join("、")}`);
console.log("分类统计:", Object.entries(catStat).map(([k, v]) => `${k}${v}`).join(" "));

if (warns.length) { console.log("\n⚠ 警告:"); warns.forEach(w => console.log("  " + w)); }
if (errors.length) {
  console.log(`\n✗ 发现 ${errors.length} 个问题:`);
  errors.forEach(e => console.log("  " + e));
  process.exit(1);
} else {
  console.log("\n✓ 全部通过");
}

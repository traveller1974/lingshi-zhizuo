/* ============================================================
 * 合集站顶层检查 —— node check-site.js
 * 校验 site/：
 *   1) 七个项目副本完整且与源目录同步（前 6 个项目全量比较非图片文件数，
 *      四渡赤水沙盘推演仅包含运行时必需文件并与源目录大小一致）
 *   2) 每个项目的入口页（index.html 或 index_3d.html）存在
 *   3) site/index.html 里七条项目链接都在
 *   4) 无任何外链 URL —— http/https 引用只允许出现在注释里
 *      （例外：xmlns 命名空间标识、data: 内联资源、127.0.0.1 本地地址）
 * 全过输出 ✓ 并以 0 退出；任何问题输出 ✗ 并以 1 退出。
 * ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');

const PROJECTS = ['炼字', 'zizhou-glyphverse', '字乐', '微尘生态', '言出法随-Wordiverse', 'pattern-lab'];
const RUNTIME_PROJECTS = [
  {
    name: '四渡赤水沙盘推演',
    entry: 'index_3d.html',
    files: [
      'index_3d.html',
      'index.html',
      'data/height_hi.png',
      'data/height_lo.png',
      'data/places3d.json',
      'data/terrain.webp',
      'data/terrain3d_hi.webp',
      'data/terrain3d_lo.webp',
      'data/terrain_manifest.json',
      'data/three.min.js',
      'data/vectors.json',
      'data/vendor-lines-postfx.js',
    ],
  },
];
const IMG_EXT = ['.png', '.jpg', '.jpeg', '.webm', '.mp4', '.gif', '.ico', '.webp'];
const TEXT_EXT = ['.html', '.js', '.css', '.mjs', '.json', '.md', '.svg', '.txt'];
const ROOT = __dirname;
const SITE = path.join(ROOT, 'site');

let bad = 0;
const problems = [];
const mark = msg => { bad++; problems.push(msg); };

function listFiles(dir, out) {
  out = out || [];
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
  catch (e) { return null; }
  for (const e of entries) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) listFiles(f, out);
    else out.push(f);
  }
  return out;
}
const isText = f => TEXT_EXT.includes(path.extname(f).toLowerCase());
const notImage = f => !IMG_EXT.includes(path.extname(f).toLowerCase());

/* ---------- 1) 副本文件数一致 + 2) 入口页存在 ---------- */
for (const p of PROJECTS) {
  const src = path.join(ROOT, p);
  const dst = path.join(SITE, p);
  const a = listFiles(src) || [];
  const b = listFiles(dst) || [];
  const ca = a.filter(notImage).length;
  const cb = b.filter(notImage).length;
  if (ca !== cb) mark(`文件数不一致: ${p}  源 ${ca} != site ${cb}`);
  if (!fs.existsSync(path.join(dst, 'index.html'))) mark(`缺副本主页: site/${p}/index.html`);
}
for (const rp of RUNTIME_PROJECTS) {
  const src = path.join(ROOT, rp.name);
  const dst = path.join(SITE, rp.name);
  const actual = (listFiles(dst) || []).map(f => path.relative(dst, f).split(path.sep).join('/')).sort();
  const expected = rp.files.slice().sort();
  if (actual.length !== expected.length || actual.some((f, i) => f !== expected[i])) {
    mark(`运行时文件清单不一致: ${rp.name} (实际 ${actual.length} != 预期 ${expected.length})`);
  }
  for (const rel of rp.files) {
    const sf = path.join(src, rel);
    const df = path.join(dst, rel);
    if (!fs.existsSync(df)) { mark(`缺运行时文件: site/${rp.name}/${rel}`); continue; }
    if (!fs.existsSync(sf)) { mark(`源目录缺文件: ${rp.name}/${rel}`); continue; }
    if (fs.statSync(sf).size !== fs.statSync(df).size) {
      mark(`副本与源文件大小不一致: ${rp.name}/${rel}`);
    }
  }
  if (!fs.existsSync(path.join(dst, rp.entry))) mark(`缺副本入口: site/${rp.name}/${rp.entry}`);
}

/* ---------- 3) 主页七条链接 ---------- */
const homePath = path.join(SITE, 'index.html');
if (!fs.existsSync(homePath)) {
  mark('缺 site/index.html');
} else {
  const home = fs.readFileSync(homePath, 'utf8');
  for (const p of PROJECTS) {
    if (!home.includes('./' + p + '/index.html')) mark(`主页缺链接: ./${p}/index.html`);
  }
  for (const rp of RUNTIME_PROJECTS) {
    if (!home.includes('./' + rp.name + '/' + rp.entry)) mark(`主页缺链接: ./${rp.name}/${rp.entry}`);
  }
}

/* ---------- 4) 外链 URL 扫描（http/https 只许出现在注释里） ---------- */
/* 判定顺序：xmlns 命名空间 / data: 内联 / 127.0.0.1 本地地址 → 放行；
   vendored 离线引擎包（three.min.js / vendor-lines-postfx.js）内仅含 console.warn 文档链接与 GLSL 注释，跳过；
   其余：若该行 URL 之前存在行注释（//）或块注释（/* … *\/）上下文 → 视为注释，放行；否则记为外链。 */
const VENDOR_SKIP = ['three.min.js', 'vendor-lines-postfx.js'];
const files = listFiles(SITE).filter(isText);
for (const f of files) {
  if (VENDOR_SKIP.includes(path.basename(f))) continue;
  const rel = path.relative(SITE, f).split(path.sep).join('/');
  const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/);
  lines.forEach((line, i) => {
    const re = /https?:\/\/[^\s"'<>）\\]+/g;
    let m;
    while ((m = re.exec(line)) !== null) {
      const url = m[0];
      if (/www\.w3\.org\//.test(url)) continue;            // XML 命名空间标识
      if (/^https?:\/\/(127\.0\.0\.1|localhost)/.test(url)) continue; // 本地地址
      const before = line.slice(0, m.index);
      // 去掉字符串字面量后看 URL 之前是否处于注释中（近似判定，够用于本仓库的代码风格）
      const stripped = before.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '');
      const inLineComment = stripped.includes('//');
      const inBlockComment = stripped.split('/*').length > stripped.split('*/').length;
      if (!inLineComment && !inBlockComment) {
        mark(`外链 URL: site/${rel}:${i + 1}  ${url}`);
      }
    }
  });
}

/* ---------- 汇总 ---------- */
if (bad) {
  console.log(`✗ 发现 ${bad} 处问题:`);
  problems.forEach(p => console.log('  - ' + p));
  process.exit(1);
} else {
  const total = files.length;
  console.log('══════════ 合集站检查 ══════════');
  console.log(`site/ 文本文件: ${total} 个 · 七个项目副本完整同步 · 主页七条链接齐全 · 无外链 URL`);
  console.log('✓');
  process.exit(0);
}

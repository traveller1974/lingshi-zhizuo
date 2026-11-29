/* ============================================================
 * 合集站顶层检查 —— node check-site.js
 * 校验 site/：
 *   1) 六个项目副本与源目录文件数一致（比较非图片文本文件数）
 *   2) 每个 site/<项目>/index.html 存在
 *   3) site/index.html 里六条项目链接都在
 *   4) 无任何外链 URL —— http/https 引用只允许出现在注释里
 *      （例外：xmlns 命名空间标识、data: 内联资源、127.0.0.1 本地地址）
 * 全过输出 ✓ 并以 0 退出；任何问题输出 ✗ 并以 1 退出。
 * ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');

const PROJECTS = ['炼字', 'zizhou-glyphverse', '字乐', '微尘生态', '言出法随-Wordiverse', 'pattern-lab'];
const IMG_EXT = ['.png', '.jpg', '.jpeg', '.webm', '.mp4', '.gif', '.ico'];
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

/* ---------- 1) 副本文件数一致 + 2) index.html 存在 ---------- */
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

/* ---------- 3) 主页六条链接 ---------- */
const homePath = path.join(SITE, 'index.html');
if (!fs.existsSync(homePath)) {
  mark('缺 site/index.html');
} else {
  const home = fs.readFileSync(homePath, 'utf8');
  for (const p of PROJECTS) {
    if (!home.includes('./' + p + '/index.html')) mark(`主页缺链接: ./${p}/index.html`);
  }
}

/* ---------- 4) 外链 URL 扫描（http/https 只许出现在注释里） ---------- */
/* 判定顺序：xmlns 命名空间 / data: 内联 / 127.0.0.1 本地地址 → 放行；
   其余：若该行 URL 之前存在行注释（//）或块注释（/* … *\/）上下文 → 视为注释，放行；否则记为外链。 */
const files = listFiles(SITE).filter(isText);
for (const f of files) {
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
  console.log(`site/ 文本文件: ${total} 个 · 六个项目副本文件数一致 · 主页六条链接齐全 · 无外链 URL`);
  console.log('✓');
  process.exit(0);
}

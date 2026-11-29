/* 极简静态服务器 —— node serve.js [端口]
 * 双击 index.html 也能直接用（经典 script 标签，无模块/CORS 问题），
 * 这个服务器只是给喜欢 http 方式的开发者准备的。 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = +(process.argv[2] || 8642);
const ROOT = __dirname;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.md': 'text/plain; charset=utf-8'
};

http.createServer((req, res) => {
  let p = decodeURIComponent((req.url || '/').split('?')[0]);
  if (p === '/') p = '/index.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('404'); return; }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-store' // 开发服务器：改完文件刷新即生效
    });
    res.end(data);
  });
}).listen(PORT, '127.0.0.1', () => {
  console.log(`PatternLab → http://127.0.0.1:${PORT}/`);
});

/* 极简静态服务器：node tools/serve.js [端口]
 * 仅用于本地预览《炼字》，Ctrl+C 退出。 */
const http = require("http");
const fs = require("fs");
const path = require("path");

const port = Number(process.argv[2]) || 8091;
const root = path.join(__dirname, "..");
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml" };

http.createServer((req, res) => {
  let p = path.join(root, decodeURIComponent(req.url.split("?")[0]));
  if (/[/\\]$/.test(p)) p = path.join(p, "index.html");
  fs.readFile(p, (err, data) => {
    if (err) { res.writeHead(404); res.end("not found"); return; }
    res.writeHead(200, { "Content-Type": types[path.extname(p).toLowerCase()] || "application/octet-stream" });
    res.end(data);
  });
}).listen(port, () => console.log(`《炼字》本地预览: http://127.0.0.1:${port}/`));

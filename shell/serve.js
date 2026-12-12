// 数字教材 · 本地服务器（双击 start-win.bat 由 node 调起）
// 作用：以 http 方式提供本站，使案例媒体等资源正常加载（file:// 下会被浏览器拦截）。
const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

const ROOT = __dirname;
const PORT0 = 8642;
const MAX_TRY = 20;
const MIME = {
  '.html': 'text/html;charset=utf-8', '.js': 'text/javascript;charset=utf-8',
  '.css': 'text/css;charset=utf-8', '.json': 'application/json;charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.ico': 'image/x-icon', '.pdf': 'application/pdf',
  '.wasm': 'application/wasm', '.task': 'application/octet-stream',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
};

function serve(req, res) {
  let u;
  try { u = decodeURIComponent(req.url.split('?')[0].split('#')[0]); }
  catch (e) { u = req.url.split('?')[0]; }
  // 仅本地预览用：不向外暴露启动脚本与服务器自身源码。
  if (/^\/(?:serve\.js|start-win\.bat|start-mac\.command)$/i.test(u)) {
    res.writeHead(403); res.end('forbidden'); return;
  }
  if (u === '/__ping') { lastPing = Date.now(); res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('pong'); return; }
  if (u === '/' || u === '') u = '/index.html';
  const fp = path.join(ROOT, path.normalize(u));
  // 目录穿越防护
  if (fp !== ROOT && !fp.startsWith(ROOT + path.sep)) { res.writeHead(403); res.end('forbidden'); return; }
  fs.readFile(fp, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain;charset=utf-8' }); res.end('404 Not Found: ' + u); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream' });
    res.end(buf);
  });
}

// 心跳自退：由启动脚本设 ZHSW_AUTOEXIT=1 时启用。页面每 ~20s ping 一次；
// 关闭标签页后 ping 停止，超过 IDLE_MS 无心跳即自动退出并释放端口（无需手动关窗）。
let lastPing = Date.now();
if (process.env.ZHSW_AUTOEXIT === '1') {
  const IDLE = parseInt(process.env.ZHSW_IDLE_MS || '120000', 10);
  setInterval(() => {
    if (Date.now() - lastPing > IDLE) {
      console.log('\n检测到浏览器已关闭（长时间无心跳），服务自动退出并释放端口。');
      process.exit(0);
    }
  }, 10000).unref();
}

function openBrowser(url) {
  if (process.env.ZHSW_NO_BROWSER === '1') return; // 自检时跳过
  const cb = (e) => { if (e) console.log('（未能自动打开浏览器，请手动访问上面的地址）'); };
  // Windows: 先试 Edge，回退系统默认浏览器
  if (process.platform === 'win32') {
    const edge = 'start msedge "' + url + '"';
    exec(edge, (e) => { if (e) exec('start "" "' + url + '"', cb); else cb(null); });
  } else if (process.platform === 'darwin') {
    exec('open "' + url + '"', cb);
  } else {
    exec('xdg-open "' + url + '"', cb);
  }
}

function start(port, left) {
  const srv = http.createServer(serve);
  srv.on('error', (e) => {
    if (e.code === 'EADDRINUSE' && left > 0) {
      console.log('端口 ' + port + ' 被占用，改用 ' + (port + 1) + ' …');
      start(port + 1, left - 1);
    } else {
      console.error('启动失败：', e.message);
      console.error('请确认端口可用，或稍后重试。');
    }
  });
  // 注意：端口顺延重试也必须带这个回调，否则换端口后不打印地址、不开浏览器
  srv.listen(port, '127.0.0.1', () => {
    const url = 'http://127.0.0.1:' + port + '/';
    console.log('====================================================');
    console.log('  数字教材 · 本地服务器已启动');
    console.log('  在浏览器打开： ' + url);
    console.log('  （正在为你自动打开浏览器；若没有，请手动复制上面的地址）');
    console.log('  关闭本窗口即停止服务');
    console.log('====================================================');
    openBrowser(url);
  });
}

start(PORT0, MAX_TRY);

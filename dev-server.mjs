// Local static server with live reload. No dependencies: node dev-server.mjs [port]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const root = import.meta.dirname;
const port = Number(process.argv[2]) || 8123;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.woff2': 'font/woff2' };
const clients = new Set();
// The reminder server, when its key was made: node wird-server/key.mjs
const wird = await import('./wird-server/dev.mjs').then(m => m.local(`http://localhost:${port}`)).catch(e => { console.log('no reminder server here:', e.message); });
const reload = '<script src="/__live.js"></script>';
let timer;
fs.watch(root, { recursive: true }, (_, f) => {
  if (!f || f.startsWith('.git')) return;
  clearTimeout(timer);
  timer = setTimeout(() => clients.forEach(c => c.write('data: reload\n\n')), 250);
});
http.createServer((req, res) => {
  // Also served under /Quran-3D/, the path GitHub Pages uses, so subpath mistakes show up locally.
  let url;
  try { url = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/Quran-3D(?=\/)/, ''); } catch { res.writeHead(400).end(); return; }
  if (url === '/__live') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
    res.write(':\n\n');
    clients.add(res); req.on('close', () => clients.delete(res));
    return;
  }
  if (url === '/__live.js') { res.writeHead(200, { 'content-type': 'text/javascript' }).end("new EventSource('/__live').onmessage=()=>location.reload()"); return; }
  if (url.startsWith('/wird-api/') && wird) { wird(req, res, url.slice(9)).catch(e => { console.error(e); res.writeHead(500).end(); }); return; }
  const file = path.join(root, url.endsWith('/') ? url + 'index.html' : url);
  if (!file.startsWith(root + path.sep) || url.includes('/.')) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end('Not found'); return; }
    if (file.endsWith('index.html')) data = data.toString().replace('</body>', reload + '</body>');
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' }).end(data);
  });
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));

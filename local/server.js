// Server lokal untuk Opsi A (laptop Windows / Synology). Menjalankan folder api/ dan public/ seperti Vercel.
// Jalankan:  node server.js   (dari folder local/, setelah npm install dan mengisi .env)
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const API = path.join(ROOT, 'api');
const PUBLIC = path.join(ROOT, 'public');

// Baca .env (tanpa dependency tambahan). Nilai di environment sistem tetap diutamakan.
(function loadEnv() {
  const f = path.join(__dirname, '.env');
  if (!fs.existsSync(f)) return;
  for (const raw of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 1) continue;
    const k = line.slice(0, i).trim();
    let v = line.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[k] === undefined) process.env[k] = v;
  }
})();
process.env.LOCAL_DB = process.env.LOCAL_DB || '1';

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const MAX_BODY = 2 * 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8'
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    const type = String(req.headers['content-type'] || '');
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(Object.assign(new Error('Body terlalu besar'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve(undefined);
      if (type.includes('application/json')) {
        try { return resolve(JSON.parse(raw)); } catch (e) { return reject(Object.assign(new Error('JSON tidak valid'), { status: 400 })); }
      }
      resolve(raw);
    });
    req.on('error', reject);
  });
}

function jsonHelpers(res) {
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (obj) => {
    if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(obj));
    return res;
  };
}

async function handleApi(req, res, u, name) {
  if (!/^[a-z0-9-]+$/.test(name)) return notFound(res);
  const file = path.join(API, name + '.js');
  if (!file.startsWith(API) || !fs.existsSync(file)) return notFound(res);
  jsonHelpers(res);
  try {
    req.query = Object.fromEntries(u.searchParams);
    req.body = await readBody(req);
    const handler = require(file);
    await handler(req, res);
  } catch (e) {
    console.error('[api/' + name + ']', e);
    if (res.headersSent) return;
    const status = e.status || 500;
    res.status(status).json({ status: 'error', message: status === 500 ? 'Terjadi kesalahan di server.' : e.message });
  }
}

function notFound(res) {
  res.statusCode = 404;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify({ status: 'error', message: 'Tidak ditemukan' }));
}

function serveStatic(req, res, p) {
  let rel = decodeURIComponent(p);
  if (rel === '/') rel = '/index.html';
  let file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC)) return notFound(res);
  // cleanUrls seperti di vercel.json: /login -> login.html
  if (!fs.existsSync(file) && fs.existsSync(file + '.html')) file = file + '.html';
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return notFound(res);
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-cache');
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');
  const p = u.pathname;
  if (p.startsWith('/api/')) {
    return handleApi(req, res, u, p.slice(5).replace(/\/+$/, ''));
  }
  serveStatic(req, res, p);
});

server.listen(PORT, HOST, () => {
  console.log(`HOGA berjalan di http://${HOST}:${PORT}`);
  if (HOST === '127.0.0.1') console.log('Akses dari komputer ini saja. Untuk Apps Script, pakai Cloudflare Tunnel (lihat README).');
});

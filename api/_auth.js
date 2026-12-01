// Autentikasi: password di-hash dengan scrypt, sesi berupa cookie HttpOnly bertanda tangan HMAC.
// Tidak butuh dependency tambahan. Wajib set env AUTH_SECRET (string acak, minimal 16 karakter).

const crypto = require('crypto');
const { promisify } = require('util');
const { getClient, sendError } = require('./_supabase');

const scrypt = promisify(crypto.scrypt);

const COOKIE = 'hoga_session';
// ---- Pengaturan sesi (diatur di server) ----
const IDLE_MINUTES = 30;      // keluar otomatis bila tidak ada aktivitas selama ini
const MAX_HOURS = 24;         // batas mutlak sejak login, walau terus aktif (isi 0 = tanpa batas)
const TTL_SEC = IDLE_MINUTES * 60;
const MAX_MS = MAX_HOURS * 3600 * 1000;
const RENEW_AFTER_MS = 60 * 1000; // perpanjang paling sering sekali per menit
const USERNAME_RE = /^[a-z0-9._@-]{3,50}$/; // huruf kecil, angka, . _ @ - (boleh berupa email)
const MIN_PASSWORD = 8;
const ROLES = ['admin', 'user'];

function getSecret() {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 16) {
    throw new Error('AUTH_SECRET belum diset di environment variables (minimal 16 karakter).');
  }
  return s;
}

/* ---------- Password ---------- */

async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw, salt, 64);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

async function verifyPassword(pw, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const salt = Buffer.from(parts[1], 'hex');
  const expected = Buffer.from(parts[2], 'hex');
  if (!expected.length) return false;
  const key = await scrypt(String(pw), salt, expected.length);
  return crypto.timingSafeEqual(key, expected);
}

// Menyamakan waktu respons saat username tidak ada (mencegah enumerasi username lewat timing)
let dummyHash = null;
async function dummyVerify(pw) {
  if (!dummyHash) dummyHash = await hashPassword('dummy-password-for-timing');
  await verifyPassword(pw, dummyHash);
}

function safeEqual(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

// Nilai env sering terbawa tanda kutip / spasi saat disalin ke Vercel; bersihkan keduanya.
function cleanEnv(v) {
  let s = String(v === undefined || v === null ? '' : v).trim();
  if (s.length >= 2 && ((s[0] === '"' && s[s.length - 1] === '"') || (s[0] === "'" && s[s.length - 1] === "'"))) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

// Penjelasan spesifik kenapa username ditolak (null bila valid)
function usernameProblem(u) {
  if (USERNAME_RE.test(u)) return null;
  if (u.length < 3) return `terlalu pendek (${u.length} karakter, minimal 3)`;
  if (u.length > 50) return `terlalu panjang (${u.length} karakter, maksimal 50)`;
  const bad = [...new Set(u.replace(/[a-z0-9._@-]/g, '').split(''))].map((c) => (c === ' ' ? '"spasi"' : `"${c}"`));
  return `mengandung karakter yang tidak diizinkan: ${bad.join(' ')}`;
}

function validatePassword(pw) {
  if (typeof pw !== 'string' || pw.length < MIN_PASSWORD) {
    return `Password minimal ${MIN_PASSWORD} karakter.`;
  }
  if (pw.length > 200) return 'Password terlalu panjang.';
  return null;
}

/* ---------- Token & cookie ---------- */

function signToken(user, start) {
  const now = Date.now();
  const body = Buffer.from(JSON.stringify({ id: user.id, iat: now, st: start || now, exp: now + TTL_SEC * 1000 })).toString('base64url');
  const mac = crypto.createHmac('sha256', getSecret()).update(body).digest('base64url');
  return `${body}.${mac}`;
}

function readToken(token) {
  if (typeof token !== 'string') return null;
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  const expected = crypto.createHmac('sha256', getSecret()).update(body).digest();
  const given = Buffer.from(mac, 'base64url');
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!p || !p.id || !p.exp || p.exp < Date.now()) return null;
    if (MAX_MS && Date.now() - (p.st || p.iat) > MAX_MS) return null; // melewati batas mutlak
    return p;
  } catch (e) {
    return null;
  }
}

function parseCookies(req) {
  const out = {};
  String((req.headers && req.headers.cookie) || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i < 0) return;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

function isHttps(req) {
  return String((req.headers && req.headers['x-forwarded-proto']) || '').split(',')[0].trim() === 'https';
}

function setSessionCookie(req, res, user, start) {
  const parts = [`${COOKIE}=${signToken(user, start)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${TTL_SEC}`];
  if (isHttps(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req, res) {
  const parts = [`${COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (isHttps(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

/* ---------- Sesi ---------- */

async function getSessionUser(req) {
  const p = readToken(parseCookies(req)[COOKIE]);
  if (!p) return null;
  const { data, error } = await getClient()
    .from('app_users')
    .select('id, username, name, role, active, password_changed_at')
    .eq('id', p.id)
    .maybeSingle();
  if (error) throw error;
  if (!data || !data.active) return null;
  // Sesi yang dibuat sebelum password diganti / direset dianggap tidak berlaku lagi
  if (data.password_changed_at && p.iat < Date.parse(data.password_changed_at)) return null;
  return { id: data.id, username: data.username, name: data.name || data.username, role: data.role };
}

// Mengembalikan user, atau null setelah membalas 401/403 sendiri.
async function requireUser(req, res, opts = {}) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      sendError(res, 401, 'Silakan login terlebih dahulu.');
      return null;
    }
    if (opts.admin && user.role !== 'admin') {
      sendError(res, 403, 'Hanya admin yang boleh melakukan ini.');
      return null;
    }
    // Sesi bergulir: diperpanjang hanya oleh aktivitas user. Refresh latar belakang (header x-background) tidak dihitung.
    const background = String((req.headers && req.headers['x-background']) || '') === '1';
    const p = readToken(parseCookies(req)[COOKIE]);
    if (p && !background && Date.now() - p.iat > RENEW_AFTER_MS) setSessionCookie(req, res, user, p.st || p.iat);
    return user;
  } catch (e) {
    console.error(e);
    sendError(res, 500, e.message || 'Kesalahan autentikasi');
    return null;
  }
}

module.exports = {
  COOKIE, USERNAME_RE, MIN_PASSWORD, ROLES, cleanEnv, usernameProblem,
  hashPassword, verifyPassword, dummyVerify, safeEqual, validatePassword,
  signToken, readToken, setSessionCookie, clearSessionCookie,
  getSessionUser, requireUser
};

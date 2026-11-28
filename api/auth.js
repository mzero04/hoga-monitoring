const { getClient, sendError } = require('./_supabase');
const {
  cleanEnv, usernameProblem, hashPassword, verifyPassword, dummyVerify, safeEqual, validatePassword,
  setSessionCookie, clearSessionCookie, requireUser
} = require('./_auth');

const MAX_FAILED = 5;
const LOCK_MS = 5 * 60 * 1000;

// GET  /api/auth                    -> user yang sedang login
// POST /api/auth?action=login       { username, password }
// POST /api/auth?action=logout
// POST /api/auth?action=password    { current, next }
module.exports = async (req, res) => {
  try {
    if (req.method === 'GET') {
      const user = await requireUser(req, res);
      if (!user) return;
      return res.status(200).json({ status: 'success', user });
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return sendError(res, 405, 'Method tidak diizinkan');
    }

    const action = req.query && req.query.action;
    const body = req.body || {};

    if (action === 'logout') {
      clearSessionCookie(req, res);
      return res.status(200).json({ status: 'success' });
    }

    if (action === 'password') {
      const user = await requireUser(req, res);
      if (!user) return;
      const current = String(body.current || '');
      const next = String(body.next || '');
      const msg = validatePassword(next);
      if (msg) return sendError(res, 400, msg);

      const supabase = getClient();
      const { data: row, error } = await supabase
        .from('app_users').select('password_hash').eq('id', user.id).single();
      if (error) throw error;
      if (!(await verifyPassword(current, row.password_hash))) {
        return sendError(res, 400, 'Password saat ini salah.');
      }
      const { error: e2 } = await supabase.from('app_users').update({
        password_hash: await hashPassword(next),
        password_changed_at: new Date().toISOString() // jam server yang sama dengan penanda waktu sesi
      }).eq('id', user.id);
      if (e2) throw e2;
      setSessionCookie(req, res, user); // sesi lama tidak berlaku lagi, terbitkan yang baru
      return res.status(200).json({ status: 'success' });
    }

    if (action !== 'login') return sendError(res, 400, 'action tidak dikenal');

    /* ---------- Login ---------- */
    const username = String(body.username || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!username || !password) return sendError(res, 400, 'Username dan password wajib diisi.');

    const supabase = getClient();
    const { count, error: cErr } = await supabase
      .from('app_users').select('id', { count: 'exact', head: true });
    if (cErr) throw cErr;

    let user = null;

    if (!count) {
      // Belum ada user sama sekali: admin pertama dibuat dari ADMIN_USERNAME / ADMIN_PASSWORD
      const au = cleanEnv(process.env.ADMIN_USERNAME).toLowerCase();
      const ap = cleanEnv(process.env.ADMIN_PASSWORD);
      if (!au || !ap) {
        return sendError(res, 503, 'Belum ada user. Set ADMIN_USERNAME dan ADMIN_PASSWORD di environment variables lalu redeploy.');
      }
      const problems = [];
      const uProb = usernameProblem(au);
      if (uProb) problems.push(`ADMIN_USERNAME ${uProb}`);
      const pProb = validatePassword(ap);
      if (pProb) problems.push(`ADMIN_PASSWORD terbaca ${ap.length} karakter (${pProb.replace(/\.$/, '').toLowerCase()})`);
      if (problems.length) {
        return sendError(res, 503, 'Konfigurasi admin pertama belum valid: ' + problems.join('; ') +
          '. Perbaiki nilainya di Vercel (tanpa tanda kutip), lalu Redeploy.');
      }
      if (!(safeEqual(username, au) & safeEqual(password, ap))) {
        await dummyVerify(password);
        return sendError(res, 401, 'Username atau password salah.');
      }
      const { data, error } = await supabase.from('app_users').insert({
        username: au,
        name: 'Administrator',
        role: 'admin',
        password_hash: await hashPassword(ap),
        password_changed_at: new Date().toISOString()
      }).select('id, username, name, role').single();
      if (error) throw error;
      user = data;
    } else {
      const { data: u, error } = await supabase
        .from('app_users')
        .select('id, username, name, role, active, password_hash, failed_attempts, locked_until')
        .eq('username', username)
        .maybeSingle();
      if (error) throw error;

      if (u && u.locked_until && Date.parse(u.locked_until) > Date.now()) {
        await dummyVerify(password);
        return sendError(res, 429, 'Akun dikunci sementara karena terlalu banyak percobaan gagal. Coba lagi beberapa menit lagi.');
      }

      const ok = u ? await verifyPassword(password, u.password_hash) : (await dummyVerify(password), false);
      if (!ok || !u.active) {
        if (u && !ok) {
          const n = (u.failed_attempts || 0) + 1;
          await supabase.from('app_users').update(
            n >= MAX_FAILED
              ? { failed_attempts: 0, locked_until: new Date(Date.now() + LOCK_MS).toISOString() }
              : { failed_attempts: n }
          ).eq('id', u.id);
        }
        return sendError(res, 401, 'Username atau password salah, atau akun dinonaktifkan.');
      }
      user = u;
    }

    await supabase.from('app_users').update({
      failed_attempts: 0, locked_until: null, last_login_at: new Date().toISOString()
    }).eq('id', user.id);

    setSessionCookie(req, res, user);
    return res.status(200).json({
      status: 'success',
      user: { id: user.id, username: user.username, name: user.name || user.username, role: user.role }
    });
  } catch (err) {
    console.error(err);
    return sendError(res, 500, err.message || 'Terjadi kesalahan server');
  }
};

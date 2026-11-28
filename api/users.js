const { getClient, sendError } = require('./_supabase');
const { USERNAME_RE, ROLES, hashPassword, validatePassword, requireUser } = require('./_auth');

const PUBLIC_COLS = 'id, username, name, role, active, last_login_at, created_at';

// Hanya admin. Memastikan masih ada minimal satu admin aktif setelah perubahan.
async function otherActiveAdmins(supabase, exceptId) {
  const { count, error } = await supabase
    .from('app_users')
    .select('id', { count: 'exact', head: true })
    .eq('role', 'admin').eq('active', true).neq('id', exceptId);
  if (error) throw error;
  return count || 0;
}

module.exports = async (req, res) => {
  const me = await requireUser(req, res, { admin: true });
  if (!me) return;

  try {
    const supabase = getClient();

    // GET /api/users
    if (req.method === 'GET') {
      const { data, error } = await supabase.from('app_users').select(PUBLIC_COLS).order('id', { ascending: true });
      if (error) throw error;
      return res.status(200).json({ status: 'success', users: data || [] });
    }

    // POST /api/users  { username, name, password, role }
    if (req.method === 'POST') {
      const b = req.body || {};
      const username = String(b.username || '').trim().toLowerCase();
      const name = String(b.name || '').trim().slice(0, 80);
      const role = b.role || 'user';
      if (!USERNAME_RE.test(username)) {
        return sendError(res, 400, 'Username 3-50 karakter: huruf kecil, angka, titik, strip, garis bawah, atau @.');
      }
      if (!ROLES.includes(role)) return sendError(res, 400, 'Role tidak valid.');
      const msg = validatePassword(b.password);
      if (msg) return sendError(res, 400, msg);

      const { data, error } = await supabase.from('app_users').insert({
        username, name: name || username, role,
        password_hash: await hashPassword(b.password),
        password_changed_at: new Date().toISOString()
      }).select(PUBLIC_COLS).single();
      if (error) {
        if (error.code === '23505') return sendError(res, 409, 'Username sudah dipakai.');
        throw error;
      }
      return res.status(201).json({ status: 'success', user: data });
    }

    // PUT /api/users?id=  { name?, role?, active?, password? }
    if (req.method === 'PUT') {
      const id = Number(req.query.id);
      const b = req.body || {};
      if (!id) return sendError(res, 400, 'id wajib diisi');

      const { data: target, error: tErr } = await supabase
        .from('app_users').select('id, role, active').eq('id', id).maybeSingle();
      if (tErr) throw tErr;
      if (!target) return sendError(res, 404, 'User tidak ditemukan.');

      const patch = {};
      if (b.name !== undefined) patch.name = String(b.name).trim().slice(0, 80);
      if (b.role !== undefined) {
        if (!ROLES.includes(b.role)) return sendError(res, 400, 'Role tidak valid.');
        patch.role = b.role;
      }
      if (b.active !== undefined) patch.active = !!b.active;
      if (b.password !== undefined) {
        const msg = validatePassword(b.password);
        if (msg) return sendError(res, 400, msg);
        patch.password_hash = await hashPassword(b.password);
        patch.password_changed_at = new Date().toISOString();
        patch.failed_attempts = 0;
        patch.locked_until = null;
      }
      if (!Object.keys(patch).length) return sendError(res, 400, 'Tidak ada perubahan.');

      const losesAdmin = target.role === 'admin' && target.active &&
        ((patch.role && patch.role !== 'admin') || patch.active === false);
      if (losesAdmin) {
        if (id === me.id) return sendError(res, 400, 'Anda tidak bisa menonaktifkan atau menurunkan akun Anda sendiri.');
        if (!(await otherActiveAdmins(supabase, id))) return sendError(res, 400, 'Harus tersisa minimal satu admin aktif.');
      }

      const { data, error } = await supabase.from('app_users').update(patch).eq('id', id).select(PUBLIC_COLS).single();
      if (error) throw error;
      return res.status(200).json({ status: 'success', user: data });
    }

    // DELETE /api/users?id=
    if (req.method === 'DELETE') {
      const id = Number(req.query.id);
      if (!id) return sendError(res, 400, 'id wajib diisi');
      if (id === me.id) return sendError(res, 400, 'Anda tidak bisa menghapus akun Anda sendiri.');

      const { data: target, error: tErr } = await supabase
        .from('app_users').select('id, role, active').eq('id', id).maybeSingle();
      if (tErr) throw tErr;
      if (!target) return sendError(res, 404, 'User tidak ditemukan.');
      if (target.role === 'admin' && target.active && !(await otherActiveAdmins(supabase, id))) {
        return sendError(res, 400, 'Harus tersisa minimal satu admin aktif.');
      }
      const { error } = await supabase.from('app_users').delete().eq('id', id);
      if (error) throw error;
      return res.status(200).json({ status: 'success' });
    }

    res.setHeader('Allow', 'GET, POST, PUT, DELETE');
    return sendError(res, 405, 'Method tidak diizinkan');
  } catch (err) {
    console.error(err);
    return sendError(res, 500, err.message || 'Terjadi kesalahan server');
  }
};

const { getClient, sendError } = require('./_supabase');
const { LEGACY } = require('./_sheets');
const { requireUser } = require('./_auth');
const { STATUSES, DEFAULT_STATUS, logStatus } = require('./_status');

// POST /api/seed  { data: { sheet_key: [row, ...] } }
// Menghapus SEMUA data lama lalu mengisi ulang dengan data contoh.
module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendError(res, 405, 'Method tidak diizinkan');
  }
  const user = await requireUser(req, res, { admin: true }); // hanya admin: aksi ini menghapus semua data
  if (!user) return;
  try {
    const supabase = getClient();
    const payload = (req.body && req.body.data) || {};

    const SHEET_KEYS = LEGACY.map((c) => c.sheet_key);
    const inserts = [];
    SHEET_KEYS.forEach((k) => {
      (Array.isArray(payload[k]) ? payload[k] : []).forEach((row) => {
        const clean = { ...row };
        delete clean._id;
        if (k === '3d_attachment' && !STATUSES.includes(clean.Status)) clean.Status = DEFAULT_STATUS;
        inserts.push({ sheet_key: k, data: clean });
      });
    });

    // Pastikan 5 sheet bawaan terdaftar & aktif (tidak menimpa judul/kolom yang sudah ada dari spreadsheet)
    const have = await supabase.from('sheet_configs').select('sheet_key').in('sheet_key', SHEET_KEYS);
    if (!have.error) {
      const ex = new Set((have.data || []).map((r) => r.sheet_key));
      const missing = LEGACY.filter((c) => !ex.has(c.sheet_key));
      if (missing.length) await supabase.from('sheet_configs').insert(missing);
    }

    const del = await supabase.from('monitoring_rows').delete().in('sheet_key', SHEET_KEYS);
    if (del.error) throw del.error;

    if (inserts.length) {
      const ins = await supabase.from('monitoring_rows').insert(inserts).select('id, sheet_key, data');
      if (ins.error) throw ins.error;
      await logStatus(supabase, (ins.data || [])
        .filter((r) => r.sheet_key === '3d_attachment')
        .map((r) => ({ row_id: r.id, from_status: null, to_status: r.data.Status, changed_by: user.name || user.username })));
    }
    return res.status(200).json({ status: 'success', inserted: inserts.length });
  } catch (err) {
    console.error(err);
    return sendError(res, 500, err.message || 'Terjadi kesalahan server');
  }
};

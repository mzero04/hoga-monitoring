const { SHEET_KEYS, getClient, sendError } = require('./_supabase');

// POST /api/seed  { data: { sheet_key: [row, ...] } }
// Menghapus SEMUA data lama lalu mengisi ulang dengan data contoh.
module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendError(res, 405, 'Method tidak diizinkan');
  }
  try {
    const supabase = getClient();
    const payload = (req.body && req.body.data) || {};

    const inserts = [];
    SHEET_KEYS.forEach((k) => {
      (Array.isArray(payload[k]) ? payload[k] : []).forEach((row) => {
        const clean = { ...row };
        delete clean._id;
        inserts.push({ sheet_key: k, data: clean });
      });
    });

    const del = await supabase.from('monitoring_rows').delete().in('sheet_key', SHEET_KEYS);
    if (del.error) throw del.error;

    if (inserts.length) {
      const ins = await supabase.from('monitoring_rows').insert(inserts);
      if (ins.error) throw ins.error;
    }
    return res.status(200).json({ status: 'success', inserted: inserts.length });
  } catch (err) {
    console.error(err);
    return sendError(res, 500, err.message || 'Terjadi kesalahan server');
  }
};

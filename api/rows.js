const { SHEET_KEYS, getClient, toClientRow, sendError } = require('./_supabase');
const { isConfigured, pushUpsert, pushDelete } = require('./_sheet');

function cleanRow(row) {
  const out = {};
  Object.keys(row || {}).forEach((k) => {
    if (k !== '_id') out[k] = row[k];
  });
  return out;
}

// Dorong perubahan ke Google Sheet. Kegagalan di sini TIDAK menggagalkan penyimpanan ke database;
// sinkronisasi terjadwal di Apps Script akan merapikannya otomatis.
async function safe(fn) {
  try {
    return await fn();
  } catch (e) {
    console.error('Push ke sheet gagal:', e);
    return { ok: false, error: e.message };
  }
}

module.exports = async (req, res) => {
  try {
    const supabase = getClient();

    // GET /api/rows -> semua sheet, dikelompokkan
    if (req.method === 'GET') {
      const { data, error } = await supabase
        .from('monitoring_rows')
        .select('id, sheet_key, data')
        .order('id', { ascending: true })
        .limit(10000);
      if (error) throw error;

      const grouped = {};
      SHEET_KEYS.forEach((k) => (grouped[k] = []));
      (data || []).forEach((r) => {
        if (grouped[r.sheet_key]) grouped[r.sheet_key].push(toClientRow(r));
      });
      return res.status(200).json({ status: 'success', data: grouped, sheetSync: isConfigured() });
    }

    // POST /api/rows  { sheet_key, row }
    if (req.method === 'POST') {
      const { sheet_key, row } = req.body || {};
      if (!SHEET_KEYS.includes(sheet_key)) return sendError(res, 400, 'sheet_key tidak valid');
      if (!row || typeof row !== 'object') return sendError(res, 400, 'row wajib diisi');

      const { data, error } = await supabase
        .from('monitoring_rows')
        .insert({ sheet_key, data: cleanRow(row) })
        .select('id, data, updated_at')
        .single();
      if (error) throw error;

      const sheet = await safe(() => pushUpsert(supabase, sheet_key, data));
      return res.status(201).json({ status: 'success', row: toClientRow(data), sheet });
    }

    // PUT /api/rows?id=123  { sheet_key, row }
    if (req.method === 'PUT') {
      const id = Number(req.query.id);
      const { sheet_key, row } = req.body || {};
      if (!id) return sendError(res, 400, 'id wajib diisi');
      if (!SHEET_KEYS.includes(sheet_key)) return sendError(res, 400, 'sheet_key tidak valid');
      if (!row || typeof row !== 'object') return sendError(res, 400, 'row wajib diisi');

      const { data, error } = await supabase
        .from('monitoring_rows')
        .update({ data: cleanRow(row) })
        .eq('id', id)
        .eq('sheet_key', sheet_key)
        .select('id, data, updated_at')
        .single();
      if (error) throw error;

      const sheet = await safe(() => pushUpsert(supabase, sheet_key, data));
      return res.status(200).json({ status: 'success', row: toClientRow(data), sheet });
    }

    // DELETE /api/rows?id=123
    if (req.method === 'DELETE') {
      const id = Number(req.query.id);
      if (!id) return sendError(res, 400, 'id wajib diisi');

      const { data: existing } = await supabase
        .from('monitoring_rows')
        .select('sheet_key')
        .eq('id', id)
        .maybeSingle();

      const { error } = await supabase.from('monitoring_rows').delete().eq('id', id);
      if (error) throw error;

      const sheet = existing
        ? await safe(() => pushDelete(existing.sheet_key, id))
        : { skipped: true };
      return res.status(200).json({ status: 'success', sheet });
    }

    res.setHeader('Allow', 'GET, POST, PUT, DELETE');
    return sendError(res, 405, 'Method tidak diizinkan');
  } catch (err) {
    console.error(err);
    return sendError(res, 500, err.message || 'Terjadi kesalahan server');
  }
};

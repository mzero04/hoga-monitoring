const { isValidKey, getClient, toClientRow, sendError } = require('./_supabase');
const { isConfigured, pushUpsert, pushDelete } = require('./_sheet');
const { requireUser } = require('./_auth');
const { nextNoFromDb, renumber } = require('./_numbering');
const { loadConfigs, noColumn, userColumns } = require('./_sheets');
const { STATUSES, DEFAULT_STATUS, currentStatus, logStatus, latestStatusMeta } = require('./_status');

function cleanRow(row) {
  const out = {};
  Object.keys(row || {}).forEach((k) => {
    if (!k.startsWith('_')) out[k] = row[k]; // buang _id & metadata klien (_statusAt, dll.)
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
  const user = await requireUser(req, res);
  if (!user) return;
  const who = user.name || user.username;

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

      const sheets = await loadConfigs(supabase);
      const grouped = {};
      sheets.forEach((c) => (grouped[c.sheet_key] = []));
      const meta = await latestStatusMeta(supabase);
      (data || []).forEach((r) => {
        if (!grouped[r.sheet_key]) return;
        const row = toClientRow(r);
        const m = r.sheet_key === '3d_attachment' ? meta.get(r.id) : null;
        if (m) { row._statusAt = m.at; row._statusBy = m.by; }
        grouped[r.sheet_key].push(row);
      });
      return res.status(200).json({ status: 'success', sheets, data: grouped, sheetSync: isConfigured() });
    }

    // POST /api/rows  { sheet_key, row }
    if (req.method === 'POST') {
      const { sheet_key, row } = req.body || {};
      if (!isValidKey(sheet_key)) return sendError(res, 400, 'sheet_key tidak valid');
      if (!row || typeof row !== 'object') return sendError(res, 400, 'row wajib diisi');
      const cfg = (await loadConfigs(supabase)).find((c) => c.sheet_key === sheet_key);
      if (!cfg) return sendError(res, 400, 'Sheet tidak dikenal');

      const clean = cleanRow(row);
      if (sheet_key === '3d_attachment' && !STATUSES.includes(clean.Status)) clean.Status = DEFAULT_STATUS;
      const noKey = noColumn(cfg.columns);
      if (noKey) clean[noKey] = await nextNoFromDb(supabase, sheet_key, noKey); // nomor otomatis, isian klien diabaikan
      userColumns(cfg.columns).forEach((k) => { clean[k] = who; }); // Engineering / Request By = user yang login

      const { data, error } = await supabase
        .from('monitoring_rows')
        .insert({ sheet_key, data: clean })
        .select('id, data, updated_at')
        .single();
      if (error) throw error;

      const out = toClientRow(data);
      if (sheet_key === '3d_attachment') {
        const at = new Date().toISOString();
        if (await logStatus(supabase, { row_id: data.id, from_status: null, to_status: clean.Status, changed_by: who, changed_at: at })) {
          out._statusAt = at; out._statusBy = who;
        }
      }
      const sheet = await safe(() => pushUpsert(supabase, sheet_key, data));
      return res.status(201).json({ status: 'success', row: out, sheet });
    }

    // PUT /api/rows?id=123  { sheet_key, row }
    if (req.method === 'PUT') {
      const id = Number(req.query.id);
      const { sheet_key, row } = req.body || {};
      if (!id) return sendError(res, 400, 'id wajib diisi');
      if (!isValidKey(sheet_key)) return sendError(res, 400, 'sheet_key tidak valid');
      if (!row || typeof row !== 'object') return sendError(res, 400, 'row wajib diisi');
      const cfg = (await loadConfigs(supabase)).find((c) => c.sheet_key === sheet_key);
      if (!cfg) return sendError(res, 400, 'Sheet tidak dikenal');

      const clean = cleanRow(row);
      // Nomor tidak bisa diubah user: pertahankan nomor yang sudah ada
      const noKey = noColumn(cfg.columns);
      const { data: cur } = await supabase
        .from('monitoring_rows').select('data').eq('id', id).eq('sheet_key', sheet_key).maybeSingle();
      if (noKey && cur && cur.data && cur.data[noKey] !== undefined) clean[noKey] = cur.data[noKey];
      // Engineering / Request By: pertahankan pembuat semula; bila kosong isi dengan user yang login
      userColumns(cfg.columns).forEach((k) => { clean[k] = (cur && cur.data && cur.data[k]) || who; });
      let before = null;
      if (sheet_key === '3d_attachment') {
        const { data: old } = await supabase
          .from('monitoring_rows').select('data').eq('id', id).eq('sheet_key', sheet_key).maybeSingle();
        before = currentStatus(old && old.data);
        if (!STATUSES.includes(clean.Status)) clean.Status = before;
      }

      const { data, error } = await supabase
        .from('monitoring_rows')
        .update({ data: clean })
        .eq('id', id)
        .eq('sheet_key', sheet_key)
        .select('id, data, updated_at')
        .single();
      if (error) throw error;

      const out = toClientRow(data);
      if (before && clean.Status !== before) {
        const at = new Date().toISOString();
        if (await logStatus(supabase, { row_id: id, from_status: before, to_status: clean.Status, changed_by: who, changed_at: at })) {
          out._statusAt = at; out._statusBy = who;
        }
      }
      const sheet = await safe(() => pushUpsert(supabase, sheet_key, data));
      return res.status(200).json({ status: 'success', row: out, sheet });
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
      if (existing) {
        try {
          const c = (await loadConfigs(supabase)).find((x) => x.sheet_key === existing.sheet_key);
          await renumber(supabase, existing.sheet_key, c && noColumn(c.columns)); } // rapikan nomor 1..n
        catch (e) { console.error('Renumber gagal:', e); }
      }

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

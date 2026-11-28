const { getClient, toClientRow, sendError } = require('./_supabase');
const { requireUser } = require('./_auth');
const { STATUSES, currentStatus, logStatus } = require('./_status');
const { pushUpsert } = require('./_sheet');

// GET  /api/status?id=123            -> riwayat perubahan status satu baris 3D Attachment
// POST /api/status  { id, to }       -> ubah status (Waiting Approval / In Progress / Done) + catat riwayat
module.exports = async (req, res) => {
  const user = await requireUser(req, res);
  if (!user) return;

  try {
    const supabase = getClient();

    if (req.method === 'GET') {
      const id = Number(req.query.id);
      if (!id) return sendError(res, 400, 'id wajib diisi');
      const { data, error } = await supabase
        .from('status_logs')
        .select('id, from_status, to_status, changed_by, changed_at')
        .eq('row_id', id)
        .order('changed_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(200);
      if (error) throw error;
      return res.status(200).json({ status: 'success', logs: data || [] });
    }

    if (req.method === 'POST') {
      const id = Number((req.body || {}).id);
      const to = (req.body || {}).to;
      if (!id) return sendError(res, 400, 'id wajib diisi');
      if (!STATUSES.includes(to)) return sendError(res, 400, 'Status tidak valid.');

      const { data: row, error } = await supabase
        .from('monitoring_rows')
        .select('id, sheet_key, data, updated_at')
        .eq('id', id)
        .maybeSingle();
      if (error) throw error;
      if (!row) return sendError(res, 404, 'Baris tidak ditemukan.');
      if (row.sheet_key !== '3d_attachment') return sendError(res, 400, 'Status hanya untuk 3D Attachment.');

      const from = currentStatus(row.data);
      if (from === to && row.data && row.data.Status === to) {
        return res.status(200).json({ status: 'success', row: toClientRow(row), changed: false });
      }

      const { data: updated, error: uErr } = await supabase
        .from('monitoring_rows')
        .update({ data: { ...(row.data || {}), Status: to } })
        .eq('id', id)
        .select('id, data, updated_at')
        .single();
      if (uErr) throw uErr;

      const at = new Date().toISOString();
      const by = user.name || user.username;
      await logStatus(supabase, { row_id: id, from_status: from, to_status: to, changed_by: by, changed_at: at });

      let sheet;
      try {
        sheet = await pushUpsert(supabase, '3d_attachment', updated);
      } catch (e) {
        console.error('Push ke sheet gagal:', e);
        sheet = { ok: false, error: e.message };
      }
      return res.status(200).json({
        status: 'success', changed: true, sheet,
        row: { ...toClientRow(updated), _statusAt: at, _statusBy: by }
      });
    }

    res.setHeader('Allow', 'GET, POST');
    return sendError(res, 405, 'Method tidak diizinkan');
  } catch (err) {
    console.error(err);
    return sendError(res, 500, err.message || 'Terjadi kesalahan server');
  }
};

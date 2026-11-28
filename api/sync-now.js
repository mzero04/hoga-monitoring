const { sendError } = require('./_supabase');
const { requireUser } = require('./_auth');
const { isConfigured, callSheet } = require('./_sheet');

// POST /api/sync-now  -- dipanggil tombol "Sync Google Sheet" di aplikasi.
// Meminta Apps Script menjalankan sinkronisasi penuh (baca sheet -> /api/sync -> terapkan hasil ke sheet).
module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendError(res, 405, 'Method tidak diizinkan');
  }
  if (!(await requireUser(req, res))) return;
  if (!isConfigured()) {
    return sendError(res, 400, 'Sinkronisasi spreadsheet belum dikonfigurasi (APPS_SCRIPT_URL / SYNC_SECRET).');
  }
  const r = await callSheet({ action: 'syncNow' }, 28000);
  if (!r.ok) return sendError(res, 502, r.error);
  return res.status(200).json({ status: 'success', summary: r.data.summary || {} });
};

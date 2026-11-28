const { sendError } = require('./_supabase');
const { requireUser } = require('./_auth');
const { isConfigured, callSheet } = require('./_sheet');

// GET /api/sync-check  (admin) -> diagnosa koneksi Vercel -> Apps Script -> Vercel, dalam bahasa Indonesia.
// Buka langsung di browser setelah login: https://<domain-anda>/api/sync-check
module.exports = async (req, res) => {
  if (!(await requireUser(req, res, { admin: true }))) return;
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendError(res, 405, 'Method tidak diizinkan');
  }

  const report = { ok: false, steps: [], diagnosis: '' };
  const step = (name, ok, detail) => report.steps.push({ name, ok, detail });
  const finish = (diagnosis) => {
    report.diagnosis = diagnosis;
    report.ok = report.steps.every((s) => s.ok);
    return res.status(200).json({ status: 'success', report });
  };

  if (!isConfigured()) {
    step('Environment Vercel', false, 'APPS_SCRIPT_URL dan/atau SYNC_SECRET belum diisi.');
    return finish('Isi APPS_SCRIPT_URL dan SYNC_SECRET di Vercel (Settings > Environment Variables), lalu Redeploy.');
  }
  step('Environment Vercel', true, 'APPS_SCRIPT_URL dan SYNC_SECRET terisi.');

  let t = Date.now();
  const ping = await callSheet({ action: 'ping' }, 20000);
  const pingMs = Date.now() - t;
  if (!ping.ok) {
    step('Vercel -> Apps Script', false, `${ping.error} (${pingMs} ms)`);
    let hint = 'Periksa deployment Web App: "Execute as: Me", "Who has access: Anyone", dan APPS_SCRIPT_URL harus URL berakhiran /exec.';
    if (/Unauthorized/i.test(ping.error)) hint = 'SYNC_SECRET di Vercel tidak sama dengan Script Property SYNC_SECRET di Apps Script (periksa spasi/huruf besar-kecil).';
    else if (/Timeout/i.test(ping.error)) hint = 'Apps Script tidak merespons dalam 20 detik. Mungkin masih ada sinkronisasi lama yang berjalan; tunggu 1-2 menit lalu coba lagi.';
    else if (/bukan JSON/i.test(ping.error)) hint = 'Web App belum dideploy sebagai "Anyone", atau URL yang dipakai bukan URL /exec. Setelah mengubah Code.gs, deploy ulang sebagai New version.';
    return finish(hint);
  }
  step('Vercel -> Apps Script', true, `Terhubung (${pingMs} ms).`);

  t = Date.now();
  const test = await callSheet({ action: 'selfTest' }, 25000);
  if (!test.ok) {
    step('Apps Script -> Vercel', false, test.error);
    return finish(/Action tidak dikenal/i.test(test.error)
      ? 'Code.gs di Apps Script masih versi lama. Tempel Code.gs terbaru lalu Deploy > Manage deployments > Edit > New version.'
      : test.error);
  }
  const r = test.data.result || {};

  if (r.spreadsheetError) step('Akses Google Sheet', false, r.spreadsheetError);
  else step('Akses Google Sheet', true, `Spreadsheet "${r.spreadsheet}" terbuka.`);

  if (r.fetchError) {
    step('Apps Script -> Vercel', false, r.fetchError);
    let hint = r.fetchError;
    if (/authori|permission|izin|UrlFetchApp/i.test(r.fetchError)) hint = 'Apps Script belum diberi izin akses eksternal. Di editor Apps Script, jalankan fungsi installTriggers sekali dan setujui semua izin, lalu deploy New version.';
    else if (/SYNC_ENDPOINT/.test(r.fetchError)) hint = 'Isi Script Property SYNC_ENDPOINT dengan https://<domain-vercel>/api/sync.';
    return finish(hint);
  }

  const healthy = r.httpCode === 401 && r.json === true;
  step('Apps Script -> Vercel', healthy, `${r.endpoint} membalas HTTP ${r.httpCode}${r.ms ? ` dalam ${r.ms} ms` : ''}${r.json === false ? ' (bukan JSON)' : ''}.`);
  if (!healthy) {
    if (r.json === false) return finish('Server Vercel membalas HTML, bukan JSON. Kemungkinan Deployment Protection / Vercel Authentication aktif (matikan di Vercel > Settings > Deployment Protection untuk Production), atau SYNC_ENDPOINT salah. Cuplikan balasan: ' + (r.snippet || '').replace(/\s+/g, ' '));
    if (r.httpCode === 404) return finish('SYNC_ENDPOINT salah: harus berakhiran /api/sync (tanpa slash tambahan).');
    return finish(`Balasan tak terduga dari ${r.endpoint}: HTTP ${r.httpCode}${r.message ? ' - ' + r.message : ''}.`);
  }
  if (r.spreadsheetError) {
    return finish('Apps Script tidak bisa membuka Google Sheet (' + r.spreadsheetError + '). Isi Script Property SPREADSHEET_ID dengan ID sheet (bagian URL di antara /d/ dan /edit), dan pastikan akun pemilik script punya akses ke sheet itu.');
  }
  return finish('Semua jalur sinkronisasi sehat. Jika sinkron masih lama, sheet Anda kemungkinan berisi banyak baris pada sinkron pertama; coba lagi setelah 1-2 menit.');
};

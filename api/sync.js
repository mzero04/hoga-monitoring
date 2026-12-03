const crypto = require('crypto');
const { getClient, sendError } = require('./_supabase');
const { loadConfigs, sanitizeTabs, saveTabs, noColumn } = require('./_sheets');
const { planSync, rowForSheet, markSynced } = require('./_sheet');
const { STATUSES, DEFAULT_STATUS, currentStatus, logStatus } = require('./_status');
const { nextNumber, renumber } = require('./_numbering');

function secretOk(given) {
  const expected = process.env.SYNC_SECRET || '';
  if (!expected || typeof given !== 'string') return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const CHUNK = 200;
function chunks(arr, n) {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

// POST /api/sync  -- dipanggil oleh Google Apps Script
// body: { secret, snapshotAt, sheets: { sheet_key: [ {_ref, _id, _updated, ...kolom} ] } }
// Mengembalikan instruksi yang harus dijalankan script pada sheet (writeback / append / deleteRefs).
module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendError(res, 405, 'Method tidak diizinkan');
  }
  const body = req.body || {};
  if (!secretOk(body.secret)) return sendError(res, 401, 'Unauthorized');

  try {
    const supabase = getClient();

    // Jalan B: Apps Script mengirim daftar tab + judul kolomnya (meta). Simpan, lalu pakai sebagai daftar sheet.
    const tabs = sanitizeTabs(body.tabs);
    if (tabs.length) {
      try { await saveTabs(supabase, tabs); }
      catch (e) { console.error('saveTabs gagal (jalankan migrasi SQL sheet dinamis):', e); }
    }
    const configs = await loadConfigs(supabase);
    const cfgByKey = new Map(configs.map((c) => [c.sheet_key, c]));
    const SHEET_KEYS = tabs.length ? tabs.map((t) => t.sheet_key) : configs.map((c) => c.sheet_key);

    const { data: dbRows, error } = await supabase
      .from('monitoring_rows')
      .select('id, sheet_key, data, updated_at, sheet_synced_at')
      .order('id', { ascending: true })
      .limit(10000);
    if (error) throw error;

    const dbById = new Map((dbRows || []).map((r) => [Number(r.id), r]));
    const plans = planSync(SHEET_KEYS, dbRows || [], body, Date.now());

    const nowIso = new Date().toISOString();
    const sheetsOut = {};
    const summary = { status: 'ok', inserted: 0, updated: 0, removed: 0, appended: 0, deletedInSheet: 0, warnings: [] };

    for (const key of Object.keys(plans)) {
      const p = plans[key];
      const out = { writeback: [], append: [], deleteRefs: p.deleteRefs };

      const is3d = key === '3d_attachment';
      const noKey = noColumn((cfgByKey.get(key) || {}).columns);
      let nextNo = nextNumber((dbRows || []).filter((r) => r.sheet_key === key), noKey); // nomor otomatis untuk baris baru dari sheet

      // 1. Baris baru dari sheet -> insert
      for (const part of chunks(p.insert, CHUNK)) {
        if (is3d) part.forEach((c) => { if (!STATUSES.includes(c.data.Status)) c.data.Status = DEFAULT_STATUS; });
        if (noKey) part.forEach((c) => { c.data[noKey] = nextNo++; });
        const { data: ins, error: e1 } = await supabase
          .from('monitoring_rows')
          .insert(part.map((c) => ({ sheet_key: key, data: c.data, sheet_synced_at: nowIso })))
          .select('id, data, updated_at');
        if (e1) throw e1;
        if (is3d) {
          await logStatus(supabase, (ins || []).map((r) => ({
            row_id: r.id, from_status: null, to_status: r.data.Status, changed_by: 'Google Sheet'
          })));
        }
        (ins || []).forEach((row, i) => {
          out.writeback.push({ ref: part[i].ref, expectId: part[i].expectId, row: rowForSheet(row) });
        });
        summary.inserted += (ins || []).length;
      }

      // 2. Baris yang diedit di sheet -> update
      for (const part of chunks(p.update, 10)) {
        const statusLogs = [];
        if (is3d) {
          part.forEach((u) => {
            const oldS = currentStatus((dbById.get(u.id) || {}).data);
            // Sel Status kosong / tidak valid di sheet tidak boleh menghapus status yang sudah ada
            if (!STATUSES.includes(u.data.Status)) u.data.Status = oldS;
            if (u.data.Status !== oldS) {
              statusLogs.push({ row_id: u.id, from_status: oldS, to_status: u.data.Status, changed_by: 'Google Sheet' });
            }
          });
        }
        // Kolom No dikelola server: nomor yang diubah manual di sheet dikembalikan ke nomor di database
        if (noKey) part.forEach((u) => {
          const old = dbById.get(u.id);
          const oldNo = old && old.data ? old.data[noKey] : undefined;
          if (oldNo !== undefined && oldNo !== null && String(oldNo) !== '') u.data[noKey] = oldNo;
        });
        const results = await Promise.all(part.map((u) =>
          supabase
            .from('monitoring_rows')
            .update({ data: u.data, ...(u.needSync ? { sheet_synced_at: nowIso } : {}) })
            .eq('id', u.id)
            .eq('sheet_key', key)
            .select('id, data, updated_at')
            .single()
        ));
        results.forEach((r, i) => {
          if (r.error) throw r.error;
          out.writeback.push({ ref: part[i].ref, expectId: part[i].expectId, row: rowForSheet(r.data) });
          summary.updated += 1;
        });
        await logStatus(supabase, statusLogs);
      }

      // 3. Database menang / perbaiki versi di sheet
      p.writeback.forEach((w) => {
        const db = dbById.get(w.id);
        if (db) out.writeback.push({ ref: w.ref, expectId: w.expectId, row: rowForSheet(db) });
      });

      // 4. Baris yang sudah dihapus di sheet -> hapus dari database
      for (const part of chunks(p.remove, CHUNK)) {
        const { error: e2 } = await supabase.from('monitoring_rows').delete().in('id', part);
        if (e2) throw e2;
        summary.removed += part.length;
      }
      if (p.remove.length) await renumber(supabase, key, noKey); // rapikan nomor setelah ada baris yang dihapus di sheet

      // 5. Baris database yang belum ada di sheet -> tambahkan ke sheet
      p.append.forEach((id) => {
        const db = dbById.get(Number(id));
        if (db) out.append.push(rowForSheet(db));
      });
      summary.appended += out.append.length;
      summary.deletedInSheet += out.deleteRefs.length;

      // 6. Tandai baris yang sudah dipastikan ada di sheet
      if (p.markSynced.length) await markSynced(supabase, p.markSynced);

      summary.warnings.push(...p.warnings);
      sheetsOut[key] = out;
    }

    return res.status(200).json({ status: 'success', sheets: sheetsOut, summary });
  } catch (err) {
    console.error(err);
    return sendError(res, 500, err.message || 'Terjadi kesalahan server');
  }
};

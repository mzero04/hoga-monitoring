// Helper sinkronisasi dua arah Google Sheet <-> Supabase.
// Dipakai oleh api/rows.js (dorong perubahan aplikasi ke sheet) dan api/sync.js (tarik perubahan sheet).

const META_KEYS = ['_id', '_updated', '_ref'];
// Baris yang baru saja disinkronkan tidak boleh dianggap "dihapus dari sheet" selama masa tenggang ini.
const GRACE_MS = 90 * 1000;

function isConfigured() {
  return !!(process.env.APPS_SCRIPT_URL && process.env.SYNC_SECRET);
}

function toMs(ts) {
  const n = Date.parse(ts);
  return Number.isFinite(n) ? n : 0;
}

// Baris yang dikirim ke sheet: data + _id (id Supabase) + _updated (versi, ms epoch)
function rowForSheet(r) {
  return { ...(r.data || {}), _id: r.id, _updated: toMs(r.updated_at) };
}

function stripMeta(row) {
  const out = {};
  Object.keys(row || {}).forEach((k) => {
    if (!META_KEYS.includes(k)) out[k] = row[k];
  });
  return out;
}

function normVal(v) {
  return v === null || v === undefined ? '' : String(v).trim();
}

// Bandingkan isi dua baris tanpa membedakan angka vs teks ("2204198" == 2204198)
function sameData(a, b) {
  a = a || {};
  b = b || {};
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    if (normVal(a[k]) !== normVal(b[k])) return false;
  }
  return true;
}

async function callSheet(body, timeoutMs = 12000) {
  const url = process.env.APPS_SCRIPT_URL;
  const secret = process.env.SYNC_SECRET;
  if (!url || !secret) return { ok: false, error: 'APPS_SCRIPT_URL / SYNC_SECRET belum diset.' };

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...body, secret }),
      signal: ctrl.signal
    });
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch (e) {
      return { ok: false, error: 'Respons Apps Script bukan JSON. Cek deployment Web App (akses: Anyone).' };
    }
    if (json.status !== 'success') return { ok: false, error: json.message || 'Apps Script mengembalikan error.' };
    return { ok: true, data: json };
  } catch (e) {
    return { ok: false, error: e.name === 'AbortError' ? 'Timeout menghubungi Apps Script.' : e.message };
  } finally {
    clearTimeout(timer);
  }
}

async function markSynced(supabase, ids) {
  const list = Array.isArray(ids) ? ids : [ids];
  for (let i = 0; i < list.length; i += 200) {
    const { error } = await supabase
      .from('monitoring_rows')
      .update({ sheet_synced_at: new Date().toISOString() })
      .in('id', list.slice(i, i + 200));
    if (error) throw error;
  }
}

// Aplikasi -> Sheet: tambah / ubah satu baris
async function pushUpsert(supabase, sheetKey, dbRow) {
  if (!isConfigured()) return { skipped: true };
  const r = await callSheet({ action: 'upsert', sheet_key: sheetKey, row: rowForSheet(dbRow) });
  if (!r.ok) return { ok: false, error: r.error };
  try {
    await markSynced(supabase, dbRow.id);
  } catch (e) {
    console.error('markSynced gagal:', e);
  }
  return { ok: true };
}

// Aplikasi -> Sheet: hapus satu baris
async function pushDelete(sheetKey, id) {
  if (!isConfigured()) return { skipped: true };
  const r = await callSheet({ action: 'delete', sheet_key: sheetKey, id });
  return r.ok ? { ok: true } : { ok: false, error: r.error };
}

/**
 * Rekonsiliasi (fungsi murni, tanpa akses database) antara snapshot sheet dan isi database.
 *
 * Aturan:
 *  - Baris sheet tanpa _id                      -> baris baru, di-insert ke database.
 *  - Baris sheet dengan _id yang dobel / milik sheet lain -> diperlakukan sebagai baris baru.
 *  - _id tidak ada di database                  -> sudah dihapus di aplikasi, hapus dari sheet.
 *  - Isi sama                                   -> tidak ada perubahan (versi _updated diperbaiki bila basi).
 *  - Isi beda & _updated sama dengan database   -> sheet diedit user, update database.
 *  - Isi beda & _updated basi                   -> database lebih baru, database menang (sheet ditimpa).
 *  - Baris database tidak ada di sheet:
 *      belum pernah masuk sheet                 -> ditambahkan ke sheet.
 *      pernah sinkron > GRACE_MS lalu           -> dihapus di sheet, hapus dari database.
 *  - Proteksi: penghapusan massal dari sheet (> max(5, 50%)) diabaikan dan barisnya dipulihkan ke sheet.
 */
function planSync(keys, dbRows, payload, nowMs) {
  const snapshotAt = Number(payload && payload.snapshotAt) || nowMs;
  const dbById = new Map(dbRows.map((r) => [Number(r.id), r]));
  const plans = {};

  keys.forEach((key) => {
    const sheetRows = payload && payload.sheets && payload.sheets[key];
    if (!Array.isArray(sheetRows)) return; // sheet tidak dikirim -> jangan disentuh

    const keyDb = dbRows.filter((r) => r.sheet_key === key);
    const seen = new Set();
    const p = {
      insert: [], update: [], remove: [], markSynced: [],
      writeback: [], append: [], deleteRefs: [], warnings: []
    };

    sheetRows.forEach((sr) => {
      const hasId = !(sr._id === '' || sr._id === null || sr._id === undefined);
      const expectId = hasId ? String(sr._id).trim() : '';
      const num = hasId ? Number(sr._id) : 0;
      const sid = Number.isFinite(num) && num > 0 ? num : 0;
      const data = stripMeta(sr);
      const db = sid ? dbById.get(sid) : null;

      if (!sid) {
        p.insert.push({ ref: sr._ref, expectId, data });
        return;
      }
      if (db && (db.sheet_key !== key || seen.has(sid))) {
        p.insert.push({ ref: sr._ref, expectId, data }); // salinan baris
        return;
      }
      if (!db) {
        p.deleteRefs.push({ ref: sr._ref, expectId });
        return;
      }

      seen.add(sid);
      const same = sameData(data, db.data);
      const versionOk = Number(sr._updated) === toMs(db.updated_at);
      if (same) {
        if (!versionOk) p.writeback.push({ ref: sr._ref, expectId, id: sid });
        if (!db.sheet_synced_at) p.markSynced.push(sid);
      } else if (versionOk) {
        p.update.push({ id: sid, ref: sr._ref, expectId, data, needSync: !db.sheet_synced_at });
      } else {
        p.writeback.push({ ref: sr._ref, expectId, id: sid });
        if (!db.sheet_synced_at) p.markSynced.push(sid);
      }
    });

    const synced = keyDb.filter((r) => r.sheet_synced_at);
    const toRemove = [];
    keyDb.forEach((r) => {
      if (seen.has(Number(r.id))) return;
      if (!r.sheet_synced_at) {
        p.append.push(r.id);
      } else if (toMs(r.sheet_synced_at) < snapshotAt - GRACE_MS) {
        toRemove.push(r.id);
      }
    });

    const limit = Math.max(5, Math.ceil(synced.length * 0.5));
    if (toRemove.length > limit) {
      p.warnings.push(
        `Penghapusan massal di sheet "${key}" (${toRemove.length} baris) diabaikan dan baris dipulihkan. ` +
        'Hapus lewat aplikasi bila memang disengaja.'
      );
      p.append.push(...toRemove);
    } else {
      p.remove = toRemove;
    }

    plans[key] = p;
  });

  return plans;
}

module.exports = {
  GRACE_MS, isConfigured, toMs, rowForSheet, stripMeta, sameData,
  callSheet, markSynced, pushUpsert, pushDelete, planSync
};

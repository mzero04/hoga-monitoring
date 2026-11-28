/**
 * HOGA B - Sinkronisasi dua arah Google Sheet <-> Supabase (lewat API Vercel)
 *
 * Pasang di: Google Sheet > Extensions > Apps Script (container-bound).
 * Script Properties wajib (Project Settings > Script Properties):
 *   SYNC_ENDPOINT = https://<domain-vercel-anda>/api/sync
 *   SYNC_SECRET   = (string rahasia yang sama dengan env SYNC_SECRET di Vercel)
 *   SPREADSHEET_ID = (opsional jika script dibuat dari Extensions > Apps Script; WAJIB jika script standalone)
 *                    ID ada di URL sheet: docs.google.com/spreadsheets/d/<ID>/edit
 *
 * Kolom tersembunyi "_id" dan "_updated" ditambahkan otomatis di tiap sheet.
 * Jangan diubah / dihapus: keduanya dipakai untuk mencocokkan baris dengan database.
 */

const SHEETS = {
  '3d_attachment': {
    name: '3D Attachment',
    columns: ['No', 'Line', 'Request By', 'Jenis Attachment', 'Qty', 'Status']
  },
  'attachment_monitoring': {
    name: 'Attachment Monitoring',
    columns: ['No', 'Line', 'Module', 'Nama OP', 'Proses', 'Foto', 'Standar', 'Pre-layout', 'Actual', 'Opini Technisi', 'REMARKS']
  },
  'balance_hangtag': {
    name: 'Balance Hangtag',
    columns: ['No.', 'Line', 'Buyer', 'Style', 'File Number', 'PO#', 'Order QTY', 'Prod QTY', 'Delivery Date', 'QTY Per Delivery Date', 'Total Output', 'Balance', 'Estimasi Finish', 'Remarks']
  },
  'line_balancing': {
    name: 'Line Balancing Monitoring',
    columns: ['No', 'Line', 'Style', 'Module', 'NIK', 'Nama', 'Process', 'Output Module', 'Issue', 'Corrective Action']
  },
  'defect_monitoring': {
    name: 'Defect Monitoring',
    columns: ['No.', 'Tanggal', 'Line', 'Buyer', 'Style', 'NIK', 'Nama Operator', 'Proses', 'Defect', 'Jumlah Defect']
  }
};
const META = ['_id', '_updated'];

/* ===================== Web App (dipanggil oleh server Vercel) ===================== */

function doGet() {
  return json_({ status: 'success', message: 'HOGA B sync endpoint aktif' });
}

function doPost(e) {
  let payload;
  try {
    payload = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ status: 'error', message: 'Payload tidak valid' });
  }
  const secret = PropertiesService.getScriptProperties().getProperty('SYNC_SECRET');
  if (!secret || payload.secret !== secret) {
    return json_({ status: 'error', message: 'Unauthorized' });
  }

  try {
    if (payload.action === 'ping') {
      return json_({ status: 'success' });
    }
    if (payload.action === 'syncNow') {
      return json_({ status: 'success', summary: runSync_(25000) });
    }
    if (payload.action === 'upsert' || payload.action === 'delete') {
      const r = withLock_(25000, function () {
        return payload.action === 'upsert' ? upsertRow_(payload) : deleteRow_(payload);
      });
      if (r && r.busy) return json_({ status: 'error', message: 'Script sedang sibuk, coba lagi.' });
      return json_({ status: 'success' });
    }
    return json_({ status: 'error', message: 'Action tidak dikenal: ' + payload.action });
  } catch (err) {
    return json_({ status: 'error', message: String(err && err.message ? err.message : err) });
  }
}

// Spreadsheet target: pakai Script Property SPREADSHEET_ID bila ada, kalau tidak pakai spreadsheet tempat script terpasang.
function ss_() {
  const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  const ss = id ? SpreadsheetApp.openById(id.trim()) : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('Spreadsheet tidak ditemukan. Isi Script Property SPREADSHEET_ID dengan ID Google Sheet Anda.');
  }
  return ss;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ===================== Trigger & menu ===================== */

// Jalankan SEKALI dari editor (atau lewat menu) untuk memasang sinkronisasi otomatis.
function installTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    const h = t.getHandlerFunction();
    if (h === 'onSheetEdit' || h === 'scheduledSync') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('onSheetEdit').forSpreadsheet(ss_()).onEdit().create();
  ScriptApp.newTrigger('scheduledSync').timeBased().everyMinutes(1).create();
  console.log('Trigger otomatis terpasang (saat sel diedit + tiap 1 menit).');
  try { ss_().toast('Trigger otomatis terpasang (saat sel diedit + tiap 1 menit).', 'HOGA B Sync', 8); } catch (e) { /* standalone: tidak ada UI */ }
}

// Saat user mengedit sel: langsung sinkron. Bila script sedang sibuk, dilewati (trigger 1 menit akan menyusul).
function onSheetEdit(e) {
  if (!e || !e.range) return;
  const name = e.range.getSheet().getName();
  const known = Object.keys(SHEETS).some(function (k) { return SHEETS[k].name === name; });
  if (!known) return;
  try {
    runSync_(0);
  } catch (err) {
    console.error(err);
  }
}

function scheduledSync() {
  try {
    runSync_(5000);
  } catch (err) {
    console.error(err);
  }
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('HOGA B Sync')
    .addItem('Sinkronkan sekarang', 'menuSyncNow')
    .addItem('Pasang trigger otomatis', 'installTriggers')
    .addToUi();
}

function menuSyncNow() {
  const ui = SpreadsheetApp.getUi();
  try {
    const r = runSync_(25000);
    if (r.status === 'busy') {
      ui.alert('Sinkronisasi sedang berjalan. Coba lagi sebentar lagi.');
      return;
    }
    let msg = 'Sinkronisasi selesai.\n' +
      'Masuk ke database: ' + r.inserted + ' baru, ' + r.updated + ' diubah, ' + r.removed + ' dihapus.\n' +
      'Masuk ke sheet: ' + r.appended + ' baris ditambahkan, ' + r.deletedInSheet + ' baris dibuang.';
    if (r.warnings && r.warnings.length) msg += '\n\nPeringatan:\n' + r.warnings.join('\n');
    ui.alert(msg);
  } catch (err) {
    ui.alert('Sinkronisasi gagal: ' + err.message);
  }
}

/* ===================== Sinkronisasi penuh (sheet -> server -> sheet) ===================== */

function withLock_(waitMs, fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(waitMs)) return { busy: true };
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function runSync_(waitMs) {
  const r = withLock_(waitMs, syncLocked_);
  return r && r.busy ? { status: 'busy' } : r;
}

function syncLocked_() {
  const p = PropertiesService.getScriptProperties();
  const endpoint = p.getProperty('SYNC_ENDPOINT');
  const secret = p.getProperty('SYNC_SECRET');
  if (!endpoint || !secret) {
    throw new Error('Script Properties SYNC_ENDPOINT / SYNC_SECRET belum diisi.');
  }

  const snapshotAt = Date.now();
  const sheets = {};
  Object.keys(SHEETS).forEach(function (key) {
    sheets[key] = readRows_(getSheet_(key)).rows;
  });

  const res = UrlFetchApp.fetch(endpoint, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ secret: secret, snapshotAt: snapshotAt, sheets: sheets }),
    muteHttpExceptions: true
  });
  let json;
  try {
    json = JSON.parse(res.getContentText());
  } catch (err) {
    throw new Error('Respons server bukan JSON (HTTP ' + res.getResponseCode() + ')');
  }
  if (res.getResponseCode() !== 200 || json.status !== 'success') {
    throw new Error(json.message || 'HTTP ' + res.getResponseCode());
  }

  Object.keys(json.sheets || {}).forEach(function (key) {
    applyInstructions_(key, json.sheets[key]);
  });
  return json.summary;
}

function applyInstructions_(key, ins) {
  const sh = getSheet_(key);
  const headers = readHeaders_(sh);
  const idCol = headers.indexOf('_id') + 1;
  const lastRow = sh.getLastRow();
  // _id saat ini di sheet: dipakai untuk memastikan baris belum bergeser sejak snapshot dibaca
  const idVals = lastRow >= 1
    ? sh.getRange(1, idCol, lastRow, 1).getValues().map(function (r) { return String(r[0]).trim(); })
    : [];
  const current = function (ref) { return idVals[ref - 1] || ''; };

  (ins.writeback || []).forEach(function (w) {
    if (current(w.ref) !== String(w.expectId || '')) return; // sheet berubah; sinkron berikutnya yang menangani
    writeRow_(sh, headers, w.ref, w.row);
  });

  (ins.deleteRefs || [])
    .slice()
    .sort(function (a, b) { return b.ref - a.ref; })
    .forEach(function (d) {
      if (current(d.ref) !== String(d.expectId || '')) return;
      removeRow_(sh, headers, d.ref);
    });

  const append = ins.append || [];
  if (append.length) {
    const start = Math.max(sh.getLastRow(), 1) + 1;
    const values = append.map(function (row) { return rowToArray_(headers, row); });
    sh.getRange(start, 1, values.length, headers.length).setValues(values);
  }
}

/* ===================== Aplikasi -> Sheet (satu baris) ===================== */

function upsertRow_(payload) {
  const sh = getSheet_(payload.sheet_key);
  const headers = readHeaders_(sh);
  let target = findRowById_(sh, headers, payload.row._id);
  if (target < 0) target = Math.max(sh.getLastRow(), 1) + 1;
  writeRow_(sh, headers, target, payload.row);
}

function deleteRow_(payload) {
  const sh = getSheet_(payload.sheet_key);
  const headers = readHeaders_(sh);
  const target = findRowById_(sh, headers, payload.id);
  if (target > 1) removeRow_(sh, headers, target);
}

/* ===================== Helper sheet ===================== */

function getSheet_(key) {
  const cfg = SHEETS[key];
  if (!cfg) throw new Error('sheet_key tidak dikenal: ' + key);
  const ss = ss_();
  let sh = ss.getSheetByName(cfg.name);
  if (!sh) sh = ss.insertSheet(cfg.name);

  if (sh.getLastColumn() === 0) {
    sh.getRange(1, 1, 1, cfg.columns.length).setValues([cfg.columns]);
    sh.setFrozenRows(1);
  }
  let headers = readHeaders_(sh);

  // Sheet lama belum punya kolom baru (mis. Status, Line): tambahkan sebelum kolom tersembunyi _id/_updated.
  const missing = cfg.columns.filter(function (c) { return headers.indexOf(c) === -1; });
  if (missing.length) {
    const firstMeta = headers.findIndex(function (h) { return META.indexOf(h) !== -1; });
    const at = firstMeta === -1 ? headers.length + 1 : firstMeta + 1; // posisi kolom (1-based)
    if (firstMeta !== -1) sh.insertColumnsBefore(at, missing.length);
    sh.getRange(1, at, 1, missing.length).setValues([missing]);
    headers = readHeaders_(sh);

    // Kolom baru masih kosong, padahal database sudah punya nilainya. Nolkan versi (_updated) semua baris
    // supaya server menganggap sheet basi dan MENGISI kolom baru dari database, bukan menimpa database dengan sel kosong.
    const uCol = headers.indexOf('_updated') + 1;
    if (uCol > 0 && sh.getLastRow() >= 2) {
      sh.getRange(2, uCol, sh.getLastRow() - 1, 1).setValue(0);
    }
  }

  META.forEach(function (m) {
    if (headers.indexOf(m) === -1) {
      headers.push(m);
      sh.getRange(1, headers.length).setValue(m);
      sh.hideColumns(headers.length);
    }
  });
  return sh;
}

function readHeaders_(sh) {
  const lastCol = sh.getLastColumn();
  if (lastCol === 0) return [];
  const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); });
  while (headers.length && headers[headers.length - 1] === '') headers.pop();
  return headers;
}

function readRows_(sh) {
  const headers = readHeaders_(sh);
  const lastRow = sh.getLastRow();
  const rows = [];
  if (lastRow < 2) return { headers: headers, rows: rows };

  const tz = Session.getScriptTimeZone();
  const values = sh.getRange(2, 1, lastRow - 1, headers.length).getValues();
  values.forEach(function (r, i) {
    const obj = { _ref: i + 2 };
    let hasData = false;
    headers.forEach(function (h, c) {
      if (!h) return;
      let v = r[c];
      if (v instanceof Date) v = Utilities.formatDate(v, tz, 'yyyy-MM-dd');
      obj[h] = v;
      if (META.indexOf(h) === -1 && v !== '') hasData = true;
    });
    if (hasData) rows.push(obj);
  });
  return { headers: headers, rows: rows };
}

function rowToArray_(headers, row) {
  return headers.map(function (h) {
    if (!h) return '';
    const v = row[h];
    return v === undefined || v === null ? '' : v;
  });
}

function writeRow_(sh, headers, rowNum, row) {
  sh.getRange(rowNum, 1, 1, headers.length).setValues([rowToArray_(headers, row)]);
}

function removeRow_(sh, headers, rowNum) {
  try {
    sh.deleteRow(rowNum);
  } catch (err) {
    // Sheet tidak boleh kehilangan semua baris non-frozen: kosongkan saja barisnya
    sh.getRange(rowNum, 1, 1, headers.length).clearContent();
  }
}

function findRowById_(sh, headers, id) {
  const idCol = headers.indexOf('_id') + 1;
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return -1;
  const ids = sh.getRange(2, idCol, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === String(id)) return i + 2;
  }
  return -1;
}

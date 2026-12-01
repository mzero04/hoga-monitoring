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
    columns: ['No', 'Tanggal', 'Line', 'Request By', 'Jenis Attachment', 'Qty', 'Status']
  },
  'attachment_monitoring': {
    name: 'Attachment Monitoring',
    columns: ['No', 'Tanggal', 'Line', 'Module', 'Nama OP', 'Proses', 'Foto', 'Standar', 'Pre-layout', 'Actual', 'Opini Technisi', 'REMARKS']
  },
  'balance_hangtag': {
    name: 'Balance Hangtag',
    columns: ['No.', 'Tanggal', 'Line', 'Buyer', 'Style', 'File Number', 'PO#', 'Order QTY', 'Prod QTY', 'Delivery Date', 'QTY Per Delivery Date', 'Total Output', 'Balance', 'Estimasi Finish', 'Remarks']
  },
  'line_balancing': {
    name: 'Line Balancing Monitoring',
    columns: ['No', 'Tanggal', 'Line', 'Style', 'Module', 'NIK', 'Nama', 'Process', 'Output Module', 'Issue', 'Corrective Action']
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
  try {
    const secret = PropertiesService.getScriptProperties().getProperty('SYNC_SECRET');
    if (!secret || payload.secret !== secret) {
      return json_({ status: 'error', message: 'Unauthorized' });
    }

    if (payload.action === 'ping') {
      return json_({ status: 'success' });
    }
    if (payload.action === 'selfTest') {
      return json_({ status: 'success', result: selfTest_() });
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
    // Tercatat lengkap di Executions > klik baris > log, dan pesannya dikirim balik ke aplikasi
    console.error('doPost gagal (' + (payload && payload.action) + '): ' + (err && err.stack ? err.stack : err));
    return json_({ status: 'error', message: String(err && err.message ? err.message : err) });
  }
}

// ID spreadsheet dari Script Property. Toleran: boleh berupa URL lengkap, boleh memakai tanda kutip/spasi.
function spreadsheetId_() {
  let id = String(PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID') || '')
    .trim().replace(/^["']+|["']+$/g, '').trim();
  const m = id.match(/\/d\/([a-zA-Z0-9_-]+)/); // user menempelkan URL lengkap
  if (m) id = m[1];
  return id;
}

// Spreadsheet target: pakai Script Property SPREADSHEET_ID bila ada, kalau tidak pakai spreadsheet tempat script terpasang.
function ss_() {
  const id = spreadsheetId_();
  let ss = null;
  if (id) {
    try {
      ss = SpreadsheetApp.openById(id);
    } catch (e) {
      throw new Error('SPREADSHEET_ID tidak valid atau tidak bisa diakses: "' + id + '" (' + id.length + ' karakter; ID sheet biasanya 44 karakter). ' +
        'Salin ulang dari URL sheet, yaitu bagian di antara /d/ dan /edit, lalu tempel (jangan diketik ulang). Pesan Google: ' + (e && e.message ? e.message : e));
    }
  } else {
    ss = SpreadsheetApp.getActiveSpreadsheet();
  }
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

// Diagnosa langkah demi langkah. Jalankan dari editor (pilih debugSync > Run), lalu baca "Execution log".
// Menunjukkan langkah mana yang gagal beserta pesan aslinya dari Google. Tidak perlu deploy ulang.
function debugSync() {
  function step(name, fn) {
    const t = Date.now();
    try {
      const r = fn();
      console.log('OK     ' + name + ' (' + (Date.now() - t) + ' ms)' + (typeof r === 'string' ? ' -> ' + r : ''));
      return r;
    } catch (e) {
      console.error('GAGAL  di langkah "' + name + '" (' + (Date.now() - t) + ' ms): ' + (e && e.message ? e.message : e));
      throw e;
    }
  }
  const p = PropertiesService.getScriptProperties();
  const endpoint = p.getProperty('SYNC_ENDPOINT');
  step('1. Script Properties', function () {
    return ['SYNC_ENDPOINT', 'SYNC_SECRET', 'SPREADSHEET_ID'].map(function (k) {
      return k + '=' + (p.getProperty(k) ? 'terisi' : 'KOSONG');
    }).join(', ');
  });
  const ss = step('2. Buka spreadsheet', function () { return ss_(); });
  step('2b. Nama spreadsheet', function () { return ss.getName(); });
  Object.keys(SHEETS).forEach(function (key) {
    const name = SHEETS[key].name;
    const info = step('3. Siapkan sheet "' + name + '"', function () { return getSheetInfo_(key); });
    step('4. Baca baris "' + name + '"', function () { return readRows_(info.sh, info.headers).rows.length + ' baris'; });
  });
  step('5. Kunci script (LockService)', function () {
    const lock = LockService.getScriptLock();
    const got = lock.tryLock(5000);
    if (got) lock.releaseLock();
    return got ? 'didapat' : 'TIDAK DIDAPAT (dipegang proses lain)';
  });
  step('6. Hubungi server Vercel', function () {
    if (!endpoint) throw new Error('SYNC_ENDPOINT kosong');
    const res = UrlFetchApp.fetch(endpoint, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ secret: 'selftest', sheets: {} }),
      muteHttpExceptions: true
    });
    return 'HTTP ' + res.getResponseCode() + ' (sehat bila 401)';
  });
  console.log('SEMUA LANGKAH SELESAI');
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

  const t0 = Date.now();
  const snapshotAt = t0;
  const sheets = {};
  const infos = {}; // {sh, headers} per sheet: dibaca sekali, dipakai lagi saat menerapkan hasil
  Object.keys(SHEETS).forEach(function (key) {
    infos[key] = getSheetInfo_(key);
    sheets[key] = readRows_(infos[key].sh, infos[key].headers).rows;
  });
  const tRead = Date.now();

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

  const tServer = Date.now();
  Object.keys(json.sheets || {}).forEach(function (key) {
    applyInstructions_(key, json.sheets[key], infos[key]);
  });
  console.log('Sync selesai: baca sheet ' + (tRead - t0) + ' ms, server ' + (tServer - tRead) + ' ms, tulis sheet ' + (Date.now() - tServer) + ' ms');
  return json.summary;
}

function applyInstructions_(key, ins, info) {
  info = info || getSheetInfo_(key);
  const sh = info.sh;
  const headers = info.headers;
  const idCol = headers.indexOf('_id') + 1;
  const lastRow = sh.getLastRow();
  // _id saat ini di sheet: dipakai untuk memastikan baris belum bergeser sejak snapshot dibaca
  const idVals = lastRow >= 1
    ? sh.getRange(1, idCol, lastRow, 1).getValues().map(function (r) { return String(r[0]).trim(); })
    : [];
  const current = function (ref) { return idVals[ref - 1] || ''; };

  // Tulis ulang baris: baris yang berurutan digabung jadi SATU setValues (jauh lebih cepat daripada per baris).
  // Baris yang sudah bergeser sejak snapshot dilewati; sinkron berikutnya yang menangani.
  const wb = (ins.writeback || [])
    .filter(function (w) { return current(w.ref) === String(w.expectId || ''); })
    .sort(function (a, b) { return a.ref - b.ref; });
  for (let i = 0; i < wb.length; ) {
    let j = i;
    while (j + 1 < wb.length && wb[j + 1].ref === wb[j].ref + 1) j++;
    const values = wb.slice(i, j + 1).map(function (w) { return rowToArray_(headers, w.row); });
    writeValues_(sh.getRange(wb[i].ref, 1, values.length, headers.length), values);
    i = j + 1;
  }

  // Hapus baris dari bawah ke atas; baris berurutan dihapus sekaligus dengan satu deleteRows.
  const dels = (ins.deleteRefs || [])
    .filter(function (d) { return current(d.ref) === String(d.expectId || ''); })
    .map(function (d) { return d.ref; })
    .sort(function (a, b) { return b - a; });
  for (let i = 0; i < dels.length; ) {
    let j = i;
    while (j + 1 < dels.length && dels[j + 1] === dels[j] - 1) j++;
    removeRows_(sh, headers, dels[j], dels[i] - dels[j] + 1);
    i = j + 1;
  }

  const append = ins.append || [];
  if (append.length) {
    const start = Math.max(sh.getLastRow(), 1) + 1;
    const values = append.map(function (row) { return rowToArray_(headers, row); });
    writeValues_(sh.getRange(start, 1, values.length, headers.length), values);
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
  return getSheetInfo_(key).sh;
}

function getSheetInfo_(key) {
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
  return { sh: sh, headers: headers };
}

function readHeaders_(sh) {
  const lastCol = sh.getLastColumn();
  if (lastCol === 0) return [];
  const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); });
  while (headers.length && headers[headers.length - 1] === '') headers.pop();
  return headers;
}

function readRows_(sh, knownHeaders) {
  const headers = knownHeaders || readHeaders_(sh);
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

// Sheet sering punya dropdown validasi dengan mode "Tolak input" (mis. Line: B1..B32, sedangkan aplikasi memakai B01).
// setValues akan melempar error "violates the data validation rules". Ubah aturan jadi "tampilkan peringatan"
// (dropdown tetap ada) sebelum menulis, supaya sinkronisasi tidak diblokir.
function relaxValidation_(range) {
  try {
    const rules = range.getDataValidations();
    let changed = false;
    const relaxed = rules.map(function (row) {
      return row.map(function (rule) {
        if (rule && !rule.getAllowInvalid()) {
          changed = true;
          return rule.copy().setAllowInvalid(true).build();
        }
        return rule;
      });
    });
    if (changed) range.setDataValidations(relaxed);
  } catch (err) {
    console.log('Validasi data tidak diubah: ' + (err && err.message ? err.message : err));
  }
}

function writeValues_(range, values) {
  relaxValidation_(range);
  range.setValues(values);
}

function writeRow_(sh, headers, rowNum, row) {
  writeValues_(sh.getRange(rowNum, 1, 1, headers.length), [rowToArray_(headers, row)]);
}

function removeRows_(sh, headers, startRow, count) {
  try {
    sh.deleteRows(startRow, count);
  } catch (err) {
    // Sheet tidak boleh kehilangan semua baris non-frozen: kosongkan saja barisnya
    sh.getRange(startRow, 1, count, headers.length).clearContent();
  }
}

// Diagnosa koneksi dari sisi Apps Script (dipanggil lewat /api/sync-check di aplikasi)
function selfTest_() {
  const endpoint = PropertiesService.getScriptProperties().getProperty('SYNC_ENDPOINT');
  const out = { endpoint: endpoint || null };
  try {
    out.spreadsheet = ss_().getName();
  } catch (e) {
    out.spreadsheetError = String(e && e.message ? e.message : e);
  }
  if (!endpoint) {
    out.fetchError = 'Script Property SYNC_ENDPOINT belum diisi.';
    return out;
  }
  const t = Date.now();
  try {
    const res = UrlFetchApp.fetch(endpoint, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ secret: 'selftest', sheets: {} }), // sengaja salah: server sehat membalas 401 JSON
      muteHttpExceptions: true
    });
    out.httpCode = res.getResponseCode();
    out.ms = Date.now() - t;
    const txt = res.getContentText();
    try {
      out.json = true;
      out.message = JSON.parse(txt).message;
    } catch (e) {
      out.json = false;
      out.snippet = txt.slice(0, 160);
    }
  } catch (e) {
    out.fetchError = String(e && e.message ? e.message : e);
  }
  return out;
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

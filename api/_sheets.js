// Konfigurasi sheet dinamis (Jalan B): daftar tab/kolom disimpan di tabel sheet_configs
// dan diperbarui otomatis setiap Apps Script sinkron (mengikuti tab & baris judul di Google Spreadsheet).

const LEGACY = [
  { sheet_key: '3d_attachment', title: '3D Attachment', columns: ['No', 'Tanggal', 'Line', 'Request By', 'Jenis Attachment', 'Qty', 'Status'] },
  { sheet_key: 'attachment_monitoring', title: 'Attachment Monitoring', columns: ['No', 'Tanggal', 'Line', 'Module', 'Nama OP', 'Proses', 'Foto', 'Standar', 'Pre-layout', 'Actual', 'Opini Technisi', 'REMARKS'] },
  { sheet_key: 'balance_hangtag', title: 'Balance Hangtag', columns: ['No.', 'Tanggal', 'Line', 'Buyer', 'Style', 'File Number', 'PO#', 'Order QTY', 'Prod QTY', 'Delivery Date', 'QTY Per Delivery Date', 'Total Output', 'Balance', 'Estimasi Finish', 'Remarks'] },
  { sheet_key: 'line_balancing', title: 'Line Balancing Monitoring', columns: ['No', 'Tanggal', 'Line', 'Style', 'Module', 'NIK', 'Nama', 'Process', 'Output Module', 'Issue', 'Corrective Action'] },
  { sheet_key: 'defect_monitoring', title: 'Defect Monitoring', columns: ['No.', 'Tanggal', 'Line', 'Buyer', 'Style', 'NIK', 'Nama Operator', 'Proses', 'Defect', 'Jumlah Defect'] }
].map((s, i) => ({ ...s, position: i, active: true }));

const KEY_RE = /^[a-z0-9_]{1,60}$/;
const MAX_TABS = 30;
const MAX_COLS = 60;

const isValidKey = (k) => typeof k === 'string' && KEY_RE.test(k);
// Kolom yang diisi otomatis dengan nama user yang login.
// Daftar ini HARUS sama dengan KOLOM_USER di public/js/data.js (tidak peka huruf besar/kecil; spasi/_/- dianggap sama).
const USER_COLUMN_NAMES = ['engineering', 'engineer', 'request by', 'requested by', 'requester', 'requestor'];
const normCol = (s) => String(s).toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[\s_-]+/g, ' ').trim();
const userColumns = (columns) => (columns || []).filter((c) => USER_COLUMN_NAMES.includes(normCol(c)));
const noColumn = (columns) => (columns || []).find((c) => /^no\.?$/i.test(String(c).trim())) || null;

// Daftar sheet aktif. Bila tabel belum ada / kosong -> pakai 5 sheet bawaan.
async function loadConfigs(supabase) {
  try {
    const { data, error } = await supabase
      .from('sheet_configs')
      .select('sheet_key, title, columns, position, active')
      .eq('active', true)
      .order('position', { ascending: true });
    if (error) throw error;
    if (data && data.length) return data;
  } catch (e) {
    console.error('sheet_configs tidak terbaca, pakai bawaan:', e.message || e);
  }
  return LEGACY;
}

// Rapikan meta tab dari Apps Script: { key, title, columns[], position }
function sanitizeTabs(tabs) {
  const out = [];
  const seen = new Set();
  (Array.isArray(tabs) ? tabs : []).slice(0, MAX_TABS).forEach((t, i) => {
    if (!t || !isValidKey(t.key) || seen.has(t.key)) return;
    const cols = [];
    (Array.isArray(t.columns) ? t.columns : []).forEach((c) => {
      const s = String(c == null ? '' : c).trim();
      if (s && !s.startsWith('_') && !cols.includes(s) && cols.length < MAX_COLS) cols.push(s);
    });
    if (!cols.length) return;
    seen.add(t.key);
    out.push({ sheet_key: t.key, title: String(t.title || t.key).slice(0, 80), columns: cols, position: i, active: true });
  });
  return out;
}

async function saveTabs(supabase, tabs) {
  const nowIso = new Date().toISOString();
  const { error } = await supabase
    .from('sheet_configs')
    .upsert(tabs.map((t) => ({ ...t, updated_at: nowIso })), { onConflict: 'sheet_key' });
  if (error) throw error;
  // Tab yang sudah tidak ada di spreadsheet -> nonaktif (data tetap aman di database)
  const keep = tabs.map((t) => t.sheet_key);
  const { error: e2 } = await supabase
    .from('sheet_configs')
    .update({ active: false, updated_at: nowIso })
    .not('sheet_key', 'in', '(' + keep.join(',') + ')');
  if (e2) throw e2;
}

module.exports = { LEGACY, isValidKey, noColumn, userColumns, loadConfigs, sanitizeTabs, saveTabs };

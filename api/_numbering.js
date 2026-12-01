// Penomoran otomatis kolom "No" / "No.": diisi server (user tidak bisa mengisi/mengubahnya),
// berurutan 1..n per sheet dan dirapikan lagi setiap ada baris yang dihapus.

const NO_KEY = {
  '3d_attachment': 'No',
  'attachment_monitoring': 'No',
  'balance_hangtag': 'No.',
  'line_balancing': 'No',
  'defect_monitoring': 'No.'
};

const isBlank = (v) => v === undefined || v === null || String(v).trim() === '';
const num = (v) => (Number.isFinite(Number(v)) && !isBlank(v) ? Number(v) : null);

// Nomor berikutnya = nomor terbesar yang ada + 1
function nextNumber(rows, sheetKey) {
  const key = NO_KEY[sheetKey];
  let max = 0;
  rows.forEach((r) => {
    const n = num(r.data && r.data[key]);
    if (n !== null && n > max) max = n;
  });
  return Math.max(max, rows.length) + 1;
}

async function nextNoFromDb(supabase, sheetKey) {
  const { data, error } = await supabase
    .from('monitoring_rows').select('id, data').eq('sheet_key', sheetKey).limit(10000);
  if (error) throw error;
  return nextNumber(data || [], sheetKey);
}

// Urutkan ulang 1..n (urut nomor lama, lalu id). Hanya baris yang nomornya berubah yang diperbarui.
async function renumber(supabase, sheetKey) {
  const key = NO_KEY[sheetKey];
  const { data, error } = await supabase
    .from('monitoring_rows').select('id, data').eq('sheet_key', sheetKey).limit(10000);
  if (error) throw error;
  const rows = (data || []).slice().sort((a, b) => {
    const x = num(a.data && a.data[key]); const y = num(b.data && b.data[key]);
    const kx = x === null ? Infinity : x; const ky = y === null ? Infinity : y;
    return kx !== ky ? (kx < ky ? -1 : 1) : Number(a.id) - Number(b.id);
  });
  const changed = [];
  rows.forEach((r, i) => {
    if (num(r.data && r.data[key]) !== i + 1) {
      changed.push({ id: r.id, sheet_key: sheetKey, data: { ...(r.data || {}), [key]: i + 1 } });
    }
  });
  for (let i = 0; i < changed.length; i += 200) {
    const { error: e } = await supabase.from('monitoring_rows').upsert(changed.slice(i, i + 200), { onConflict: 'id' });
    if (e) throw e;
  }
  return changed.length;
}

module.exports = { NO_KEY, nextNumber, nextNoFromDb, renumber };

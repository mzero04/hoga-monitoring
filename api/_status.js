// Status tracking untuk sheet 3D Attachment + riwayat perubahannya (tabel status_logs).

const STATUSES = ['Waiting Approval', 'In Progress', 'Done'];
const DEFAULT_STATUS = STATUSES[0];

function currentStatus(data) {
  return STATUSES.includes(data && data.Status) ? data.Status : DEFAULT_STATUS;
}

// Mencatat riwayat. Kegagalan mencatat TIDAK menggagalkan perubahan datanya.
async function logStatus(supabase, entries) {
  const list = (Array.isArray(entries) ? entries : [entries]).filter(Boolean);
  if (!list.length) return false;
  const { error } = await supabase.from('status_logs').insert(list);
  if (error) {
    console.error('Gagal mencatat riwayat status:', error.message);
    return false;
  }
  return true;
}

// Perubahan status terakhir per baris: Map(row_id -> { at, by })
async function latestStatusMeta(supabase) {
  const map = new Map();
  try {
    const { data, error } = await supabase
      .from('status_logs')
      .select('row_id, changed_by, changed_at')
      .order('changed_at', { ascending: false })
      .order('id', { ascending: false }) // pemecah seri bila dua perubahan jatuh di milidetik yang sama
      .limit(10000);
    if (error) throw error;
    (data || []).forEach((l) => {
      if (!map.has(l.row_id)) map.set(l.row_id, { at: l.changed_at, by: l.changed_by });
    });
  } catch (e) {
    console.error('Gagal memuat riwayat status:', e.message || e);
  }
  return map;
}

module.exports = { STATUSES, DEFAULT_STATUS, currentStatus, logStatus, latestStatusMeta };

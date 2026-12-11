
const SHEET_KEYS = [
  '3d_attachment',
  'attachment_monitoring',
  'balance_hangtag',
  'line_balancing',
  'defect_monitoring'
];

let client = null;
function getClient() {
  if (client) return client;
  // Mode lokal (Opsi A, lihat folder local/): pakai PostgreSQL biasa. Di Vercel LOCAL_DB tidak diset.
  if (process.env.LOCAL_DB === '1') {
    client = require('../local/db').createClient(process.env.DATABASE_URL);
    return client;
  }
  const { createClient } = require('@supabase/supabase-js');
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY belum diset di environment variables.');
  }
  client = createClient(url, key, { auth: { persistSession: false } });
  return client;
}

const KEY_RE = /^[a-z0-9_]{1,60}$/;
const isValidKey = (k) => typeof k === 'string' && KEY_RE.test(k);

function toClientRow(r) {
  return { _id: r.id, ...(r.data || {}) };
}

function sendError(res, status, message) {
  res.status(status).json({ status: 'error', message });
}

module.exports = { SHEET_KEYS, isValidKey, getClient, toClientRow, sendError };

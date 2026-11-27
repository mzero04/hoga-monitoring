const { createClient } = require('@supabase/supabase-js');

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
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY belum diset di environment variables.');
  }
  client = createClient(url, key, { auth: { persistSession: false } });
  return client;
}

function toClientRow(r) {
  return { _id: r.id, ...(r.data || {}) };
}

function sendError(res, status, message) {
  res.status(status).json({ status: 'error', message });
}

module.exports = { SHEET_KEYS, getClient, toClientRow, sendError };

// Adapter kecil: meniru bagian dari Supabase JS client (from().select().eq()...) di atas PostgreSQL biasa (paket "pg").
// Hanya dipakai saat LOCAL_DB=1 (Opsi A: laptop/Synology). Di Vercel + Supabase, file ini tidak dipakai.
const { Pool, types } = require('pg');

// Samakan tipe data dengan yang dikembalikan Supabase (REST): bigint -> number, timestamptz -> ISO string
types.setTypeParser(20, (v) => Number(v));
types.setTypeParser(1700, (v) => Number(v));
types.setTypeParser(1184, (v) => new Date(v).toISOString());

const OPS = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };

function qi(name) {
  return '"' + String(name).replace(/"/g, '""') + '"';
}

// Nilai objek/array disimpan sebagai JSON (kolom jsonb). Nilai lain dikirim apa adanya.
function enc(v) {
  if (v !== null && typeof v === 'object' && !(v instanceof Date)) return JSON.stringify(v);
  return v;
}

function parseList(v) {
  if (Array.isArray(v)) return v;
  const s = String(v || '').trim().replace(/^\(/, '').replace(/\)$/, '');
  if (!s) return [];
  return s.split(',').map((x) => x.trim().replace(/^"(.*)"$/, '$1'));
}

class Query {
  constructor(pool, table) {
    this.pool = pool;
    this.table = table;
    this.op = 'select';
    this.cols = '*';
    this.returning = false;
    this.opts = {};
    this.filters = [];
    this.orders = [];
    this._limit = null;
    this._single = null;
    this.payload = null;
    this.conflict = null;
  }

  select(cols = '*', opts = {}) {
    if (this.op === 'select') this.cols = cols;
    else { this.returning = true; this.retCols = cols; } // .insert(...).select(...) => kembalikan baris hasil
    this.opts = { ...this.opts, ...opts };
    return this;
  }
  insert(payload) { this.op = 'insert'; this.payload = payload; return this; }
  upsert(payload, opts = {}) { this.op = 'upsert'; this.payload = payload; this.conflict = opts.onConflict || 'id'; return this; }
  update(patch) { this.op = 'update'; this.payload = patch; return this; }
  delete() { this.op = 'delete'; return this; }

  eq(c, v) { this.filters.push({ c, op: '=', v }); return this; }
  neq(c, v) { this.filters.push({ c, op: '<>', v }); return this; }
  gt(c, v) { this.filters.push({ c, op: '>', v }); return this; }
  gte(c, v) { this.filters.push({ c, op: '>=', v }); return this; }
  lt(c, v) { this.filters.push({ c, op: '<', v }); return this; }
  lte(c, v) { this.filters.push({ c, op: '<=', v }); return this; }
  in(c, list) { this.filters.push({ c, op: 'IN', v: parseList(list) }); return this; }
  not(c, op, v) {
    if (op === 'in') this.filters.push({ c, op: 'NOT IN', v: parseList(v) });
    else if (OPS[op]) this.filters.push({ c, op: { '=': '<>', '<>': '=', '>': '<=', '>=': '<', '<': '>=', '<=': '>' }[OPS[op]], v });
    else throw new Error('operator not() belum didukung: ' + op);
    return this;
  }
  order(c, opts = {}) { this.orders.push(`${qi(c)} ${opts.ascending === false ? 'DESC' : 'ASC'}`); return this; }
  limit(n) { this._limit = Number(n); return this; }
  single() { this._single = 'single'; return this; }
  maybeSingle() { this._single = 'maybe'; return this; }

  _where(params) {
    if (!this.filters.length) return '';
    const parts = this.filters.map((f) => {
      if (f.op === 'IN' || f.op === 'NOT IN') {
        if (!f.v.length) return f.op === 'IN' ? 'FALSE' : 'TRUE';
        params.push(f.v.map(enc));
        return `${qi(f.c)} ${f.op === 'IN' ? '= ANY' : '<> ALL'}($${params.length})`;
      }
      params.push(enc(f.v));
      return `${qi(f.c)} ${f.op} $${params.length}`;
    });
    return ' WHERE ' + parts.join(' AND ');
  }

  _ret() {
    if (this.opts.head) return '';
    if (!this.returning) return '';
    const c = !this.retCols || this.retCols === '*' ? '*' : this.retCols.split(',').map((x) => x.trim()).filter(Boolean).map(qi).join(', ');
    return ' RETURNING ' + c;
  }


  async exec() {
    try {
      let rows = null;
      let count = null;
      const params = [];

      if (this.op === 'select') {
        const cols = this.cols === '*' || !this.cols ? '*' : this.cols.split(',').map((c) => c.trim()).filter(Boolean).map(qi).join(', ');
        const where = this._where(params);
        if (this.opts.count) {
          const r = await this.pool.query(`SELECT count(*)::int AS n FROM ${qi(this.table)}${where}`, params);
          count = r.rows[0].n;
        }
        if (!this.opts.head) {
          let sql = `SELECT ${cols} FROM ${qi(this.table)}${where}`;
          if (this.orders.length) sql += ' ORDER BY ' + this.orders.join(', ');
          if (this._limit !== null) sql += ` LIMIT ${Number.isFinite(this._limit) ? this._limit : 1000}`;
          rows = (await this.pool.query(sql, params)).rows;
        }
      } else if (this.op === 'insert' || this.op === 'upsert') {
        const list = Array.isArray(this.payload) ? this.payload : [this.payload];
        const keys = [...new Set(list.flatMap((r) => Object.keys(r)))];
        if (!list.length) return { data: this.returning ? [] : null, error: null, count: null };
        const values = list.map((r) => '(' + keys.map((k) => {
          if (!(k in r)) return 'DEFAULT';
          params.push(enc(r[k]));
          return `$${params.length}`;
        }).join(', ') + ')').join(', ');
        let sql = `INSERT INTO ${qi(this.table)} (${keys.map(qi).join(', ')}) OVERRIDING SYSTEM VALUE VALUES ${values}`;
        if (this.op === 'upsert') {
          const conflictCols = String(this.conflict).split(',').map((c) => c.trim());
          const updCols = keys.filter((k) => !conflictCols.includes(k));
          sql += ` ON CONFLICT (${conflictCols.map(qi).join(', ')}) `;
          sql += updCols.length
            ? 'DO UPDATE SET ' + updCols.map((k) => `${qi(k)} = EXCLUDED.${qi(k)}`).join(', ')
            : 'DO NOTHING';
        }
        sql += this._ret();
        rows = (await this.pool.query(sql, params)).rows;
      } else if (this.op === 'update') {
        const patch = this.payload || {};
        const keys = Object.keys(patch);
        if (!keys.length) return { data: this.returning ? [] : null, error: null, count: null };
        const sets = keys.map((k) => { params.push(enc(patch[k])); return `${qi(k)} = $${params.length}`; });
        const where = this._where(params);
        rows = (await this.pool.query(`UPDATE ${qi(this.table)} SET ${sets.join(', ')}${where}${this._ret()}`, params)).rows;
      } else if (this.op === 'delete') {
        const where = this._where(params);
        rows = (await this.pool.query(`DELETE FROM ${qi(this.table)}${where}${this._ret()}`, params)).rows;
      }

      if (!this.returning && (this.op === 'insert' || this.op === 'upsert' || this.op === 'update' || this.op === 'delete')) {
        rows = null; // tanpa .select(), Supabase tidak mengembalikan data
      }

      let data = rows;
      if (this._single && rows) {
        if (this._single === 'single' && rows.length !== 1) {
          return { data: null, count, error: { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116' } };
        }
        data = rows.length ? rows[0] : null;
      }
      return { data, count, error: null };
    } catch (e) {
      return { data: null, count: null, error: { message: e.message, code: e.code, details: e.detail || null } };
    }
  }

  then(resolve, reject) { return this.exec().then(resolve, reject); }
}

function createClient(connectionString) {
  if (!connectionString) throw new Error('DATABASE_URL belum diset (lihat local/.env).');
  const pool = new Pool({ connectionString, max: 5 });
  return {
    from: (table) => new Query(pool, table),
    _pool: pool
  };
}

module.exports = { createClient };

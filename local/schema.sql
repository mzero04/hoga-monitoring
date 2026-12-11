-- Skema lengkap untuk PostgreSQL biasa (Opsi A: laptop/Synology).
-- Dari hasil digabung semua file supabase/*.sql, tanpa bagian khusus Supabase (RLS & grant service_role).
-- Jalankan sekali pada database kosong:  psql -U hoga -d hoga -f schema.sql

-- Satu tabel fleksibel untuk semua sheet. Kolom tiap sheet disimpan di kolom JSONB "data".
create table if not exists monitoring_rows (
  id               bigint generated always as identity primary key,
  sheet_key        text not null check (sheet_key ~ '^[a-z0-9_]{1,60}$'),
  data             jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  sheet_synced_at  timestamptz
);
create index if not exists monitoring_rows_sheet_idx on monitoring_rows (sheet_key, id);

-- updated_at hanya berubah bila ISI data berubah
create or replace function set_updated_at()
returns trigger language plpgsql as $$
begin
  if new.data is distinct from old.data then
    new.updated_at = now();
  end if;
  return new;
end $$;

drop trigger if exists monitoring_rows_updated_at on monitoring_rows;
create trigger monitoring_rows_updated_at
before update on monitoring_rows
for each row execute function set_updated_at();

-- User aplikasi (login)
create table if not exists app_users (
  id                  bigint generated always as identity primary key,
  username            text not null unique,
  name                text,
  password_hash       text not null,
  role                text not null default 'user' check (role in ('admin', 'user')),
  active              boolean not null default true,
  failed_attempts     int not null default 0,
  locked_until        timestamptz,
  last_login_at       timestamptz,
  password_changed_at timestamptz not null default now(),
  created_at          timestamptz not null default now()
);

-- Riwayat perubahan status 3D Attachment
create table if not exists status_logs (
  id          bigint generated always as identity primary key,
  row_id      bigint not null references monitoring_rows(id) on delete cascade,
  from_status text,
  to_status   text not null,
  changed_by  text not null default '-',
  changed_at  timestamptz not null default now()
);
create index if not exists status_logs_row_idx on status_logs (row_id, changed_at desc);

-- Daftar tab/sheet (Jalan B), diisi otomatis oleh sinkronisasi Google Sheet
create table if not exists sheet_configs (
  sheet_key   text primary key check (sheet_key ~ '^[a-z0-9_]{1,60}$'),
  title       text not null,
  columns     jsonb not null default '[]'::jsonb,
  position    int  not null default 0,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

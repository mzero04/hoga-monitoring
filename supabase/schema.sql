-- Jalankan di Supabase > SQL Editor
-- Satu tabel fleksibel untuk semua sheet (tab spreadsheet). Kolom tiap sheet disimpan di kolom JSONB "data".

create table if not exists public.monitoring_rows (
  id               bigint generated always as identity primary key,
  sheet_key        text not null check (sheet_key ~ '^[a-z0-9_]{1,60}$'),
  data             jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  -- Kapan baris ini terakhir dipastikan ada di Google Sheet (dipakai sinkronisasi dua arah)
  sheet_synced_at  timestamptz
);

create index if not exists monitoring_rows_sheet_idx on public.monitoring_rows (sheet_key, id);

-- Akses hanya lewat API server (service_role). RLS aktif tanpa policy = anon key tidak bisa baca/tulis.
alter table public.monitoring_rows enable row level security;

-- updated_at hanya berubah bila ISI data berubah (kolom sheet_synced_at tidak ikut menaikkan versi).
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  if new.data is distinct from old.data then
    new.updated_at = now();
  end if;
  return new;
end $$;

drop trigger if exists monitoring_rows_updated_at on public.monitoring_rows;
create trigger monitoring_rows_updated_at
before update on public.monitoring_rows
for each row execute function public.set_updated_at();

-- Izin untuk API server (service_role). Anon key sengaja TIDAK diberi akses.
grant usage on schema public to service_role;
grant select, insert, update, delete on table public.monitoring_rows to service_role;

-- User aplikasi (login)
create table if not exists public.app_users (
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
alter table public.app_users enable row level security;

-- Riwayat perubahan status 3D Attachment
create table if not exists public.status_logs (
  id          bigint generated always as identity primary key,
  row_id      bigint not null references public.monitoring_rows(id) on delete cascade,
  from_status text,
  to_status   text not null,
  changed_by  text not null default '-',
  changed_at  timestamptz not null default now()
);
create index if not exists status_logs_row_idx on public.status_logs (row_id, changed_at desc);
alter table public.status_logs enable row level security;

-- Izin untuk API server (service_role). Anon key sengaja TIDAK diberi akses.
grant usage on schema public to service_role;
grant select, insert, update, delete on table public.app_users to service_role;
grant select, insert, update, delete on table public.status_logs to service_role;


-- ===== Sheet dinamis (Jalan B): daftar tab + kolom mengikuti Google Spreadsheet =====
create table if not exists public.sheet_configs (
  sheet_key   text primary key check (sheet_key ~ '^[a-z0-9_]{1,60}$'),
  title       text not null,
  columns     jsonb not null default '[]'::jsonb,
  position    int  not null default 0,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.sheet_configs enable row level security;
grant all on public.sheet_configs to service_role;

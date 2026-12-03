-- Jalankan SEKALI di Supabase > SQL Editor (project yang dipakai aplikasi). Aman dijalankan ulang.
-- 1) Longgarkan batas sheet_key (tidak lagi hanya 5 kunci tetap)
alter table public.monitoring_rows drop constraint if exists monitoring_rows_sheet_key_check;
alter table public.monitoring_rows drop constraint if exists monitoring_rows_sheet_key_fmt;
alter table public.monitoring_rows add constraint monitoring_rows_sheet_key_fmt check (sheet_key ~ '^[a-z0-9_]{1,60}$');

-- 2) Tabel konfigurasi sheet (diisi otomatis oleh sinkronisasi Apps Script)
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

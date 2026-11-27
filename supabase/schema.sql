-- Jalankan di Supabase > SQL Editor
-- Satu tabel fleksibel untuk ke-5 sheet. Kolom tiap sheet disimpan di kolom JSONB "data".

create table if not exists public.monitoring_rows (
  id               bigint generated always as identity primary key,
  sheet_key        text not null check (sheet_key in (
                     '3d_attachment',
                     'attachment_monitoring',
                     'balance_hangtag',
                     'line_balancing',
                     'defect_monitoring'
                   )),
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

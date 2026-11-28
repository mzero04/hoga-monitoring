-- Untuk database yang SUDAH memakai schema.sql versi sebelumnya (tanpa sinkronisasi sheet).
-- Jalankan sekali di Supabase > SQL Editor. Aman diulang.

alter table public.monitoring_rows
  add column if not exists sheet_synced_at timestamptz;

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  if new.data is distinct from old.data then
    new.updated_at = now();
  end if;
  return new;
end $$;

-- Izin untuk API server (service_role)
grant usage on schema public to service_role;
grant select, insert, update, delete on table public.monitoring_rows to service_role;

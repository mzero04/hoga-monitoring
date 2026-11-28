-- Login + riwayat status 3D Attachment + kolom Line pada Attachment Monitoring.
-- Untuk database yang SUDAH dibuat dari versi sebelumnya. Jalankan sekali di Supabase > SQL Editor. Aman diulang.

-- 1. User aplikasi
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

-- 2. Riwayat perubahan status 3D Attachment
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

-- 3. Izin untuk API server (service_role). Anon key sengaja TIDAK diberi akses.
grant usage on schema public to service_role;
grant select, insert, update, delete on table public.app_users to service_role;
grant select, insert, update, delete on table public.status_logs to service_role;

-- 4. Data lama: beri status awal pada baris 3D Attachment yang belum punya
update public.monitoring_rows
   set data = data || jsonb_build_object('Status', 'Waiting Approval')
 where sheet_key = '3d_attachment' and not (data ? 'Status');

insert into public.status_logs (row_id, from_status, to_status, changed_by)
select m.id, null, coalesce(m.data->>'Status', 'Waiting Approval'), 'Sistem (migrasi)'
  from public.monitoring_rows m
 where m.sheet_key = '3d_attachment'
   and not exists (select 1 from public.status_logs l where l.row_id = m.id);

-- 5. Data lama Attachment Monitoring: "B12 - Mod 03" -> isi kolom Line = B12 (kolom Module tidak diubah)
update public.monitoring_rows
   set data = data || jsonb_build_object('Line', substring(data->>'Module' from '^B[0-9]{2}'))
 where sheet_key = 'attachment_monitoring'
   and not (data ? 'Line')
   and (data->>'Module') ~ '^B[0-9]{2}';

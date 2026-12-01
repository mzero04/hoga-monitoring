-- Merapikan kolom No / No. pada data lama menjadi 1..n per sheet (urut nomor lama, lalu id).
-- Aman dijalankan berulang. Setelah ini nomor diisi otomatis oleh aplikasi.
-- Jalankan sekali di Supabase -> SQL Editor.
with keyed as (
  select id, sheet_key,
         case when sheet_key in ('balance_hangtag', 'defect_monitoring') then 'No.' else 'No' end as k,
         data
  from public.monitoring_rows
), ranked as (
  select id, sheet_key, k,
         row_number() over (
           partition by sheet_key
           order by case when (data->>k) ~ '^[0-9]+(\.[0-9]+)?$' then (data->>k)::numeric else 1000000000 end, id
         ) as n
  from keyed
)
update public.monitoring_rows m
set data = m.data || jsonb_build_object(r.k, r.n)
from ranked r
where r.id = m.id
  and (m.data->>r.k) is distinct from r.n::text;

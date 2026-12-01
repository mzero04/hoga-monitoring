-- Mengisi kolom "Tanggal" pada baris lama yang belum punya tanggal.
-- Memakai tanggal baris pertama kali dibuat (zona waktu WIB). Aman dijalankan berulang.
-- Jalankan sekali di Supabase -> SQL Editor.
update public.monitoring_rows
set data = data || jsonb_build_object('Tanggal', to_char(created_at at time zone 'Asia/Jakarta', 'YYYY-MM-DD'))
where sheet_key in ('3d_attachment', 'attachment_monitoring', 'balance_hangtag', 'line_balancing', 'defect_monitoring')
  and coalesce(data->>'Tanggal', '') = '';

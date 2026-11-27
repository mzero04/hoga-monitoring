# HOGA B – Action Plan & Production Monitoring System

Frontend statis (Tailwind + JS) + API serverless Vercel + database Supabase,
dengan **sinkronisasi dua arah ke Google Sheet lewat Apps Script**.
Tampilan sama persis dengan versi 1 file HTML sebelumnya.

## Struktur

```
├── public/                 # frontend (index.html, css/, js/)
├── api/
│   ├── _supabase.js        # klien Supabase (service_role, hanya di server)
│   ├── _sheet.js           # logika rekonsiliasi sheet <-> database
│   ├── rows.js             # CRUD baris + dorong perubahan ke sheet
│   ├── sync.js             # dipanggil Apps Script: terima snapshot sheet
│   ├── sync-now.js         # dipanggil tombol "Sync Google Sheet"
│   └── seed.js             # isi ulang dengan data contoh
├── apps-script/Code.gs     # tempel di Google Sheet > Extensions > Apps Script
├── supabase/
│   ├── schema.sql          # instalasi baru
│   └── migration_sheet_sync.sql   # bila database sudah dibuat dari versi sebelumnya
├── vercel.json
└── .env.example
```

## Cara kerja sinkronisasi

- **Aplikasi → Sheet:** setiap tambah / ubah / hapus di aplikasi langsung dikirim ke sheet.
- **Sheet → Aplikasi:** Apps Script mengirim isi sheet ke server saat sel diedit dan tiap 1 menit.
  Aplikasi memuat ulang data sendiri tiap 60 detik, atau langsung lewat tombol **Sync Google Sheet**.
- Setiap sheet mendapat 2 kolom tersembunyi di paling kanan, `_id` dan `_updated`. **Jangan dihapus atau diubah**;
  keduanya dipakai untuk mencocokkan baris sheet dengan baris database.
- Baris baru yang diketik di sheet otomatis masuk database. Baris yang dihapus di salah satu sisi ikut terhapus di sisi lain.
- Bila baris yang sama diubah di dua tempat sebelum sempat sinkron, **versi di database (aplikasi) yang menang**.
- Proteksi: bila lebih dari 50% baris (minimal 5) hilang dari sheet sekaligus, penghapusan diabaikan dan baris dipulihkan
  ke sheet. Penghapusan massal yang disengaja harus dilakukan lewat aplikasi.
- Kegagalan menghubungi sheet tidak menggagalkan penyimpanan di aplikasi; sinkron berikutnya merapikannya.
- Baris di sheet dianggap berisi data bila ada satu sel saja yang terisi (termasuk kolom "No").
  Hindari mengisi nomor urut di baris kosong.

## Langkah setup

### 1. Supabase
1. Buat project di https://supabase.com.
2. **SQL Editor** → jalankan `supabase/schema.sql`.
   *(Sudah pernah menjalankan versi lama? Jalankan `supabase/migration_sheet_sync.sql` saja.)*
3. **Project Settings → API**: catat `Project URL` dan `service_role` key.

### 2. Deploy ke Vercel (dulu tanpa sheet)
1. Push ke GitHub → **Add New → Project** di Vercel (atau `npx vercel`).
2. Environment Variables: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`.
3. Deploy, lalu catat domainnya, misalnya `https://hoga-b.vercel.app`.

### 3. Pasang Apps Script
1. Buat string rahasia acak yang panjang (ini `SYNC_SECRET`).
2. Buka Google Sheet → **Extensions → Apps Script** → hapus isi lama → tempel seluruh `apps-script/Code.gs` → simpan.
3. **Project Settings (ikon roda gigi) → Script Properties** → tambahkan:
   - `SYNC_ENDPOINT` = `https://hoga-b.vercel.app/api/sync` (domain Anda + `/api/sync`)
   - `SYNC_SECRET` = string rahasia dari langkah 1
4. **Deploy → New deployment → Web app**: *Execute as:* **Me**, *Who has access:* **Anyone** → Deploy → salin URL `/exec`.
   Bila nanti mengubah `Code.gs`, buat versi baru: Deploy → Manage deployments → Edit → New version.
5. Di editor, pilih fungsi **installTriggers** → **Run** (setujui izin akses) satu kali.

### 4. Hubungkan Vercel ke Apps Script
Tambahkan di Vercel Environment Variables lalu **Redeploy**:
- `APPS_SCRIPT_URL` = URL `/exec` dari langkah 3.4
- `SYNC_SECRET` = string rahasia yang sama

### 5. Sinkron pertama
> **Penting:** sinkron pertama menggabungkan isi sheet dan isi database. Pastikan salah satunya kosong,
> atau datanya memang berbeda, supaya tidak terjadi baris ganda. Misalnya, jangan klik reset data contoh
> bila sheet sudah berisi data asli.

Klik **Sync Google Sheet** di sidebar aplikasi (atau menu **HOGA B Sync → Sinkronkan sekarang** di Google Sheet).
Header sheet harus sama dengan nama kolom di aplikasi (baris 1). Sheet yang belum ada akan dibuat otomatis.

## Jalankan lokal (opsional)
```bash
npm install
cp .env.example .env.local   # isi variabel
npx vercel dev
```

## Catatan keamanan

- `service_role` key hanya dipakai di `api/` (server). RLS aktif tanpa policy, jadi anon key tidak bisa akses tabel.
- Endpoint `/api/sync` dan Web App Apps Script dilindungi `SYNC_SECRET`. Jangan bagikan nilainya.
- **Aplikasi belum memakai login**: siapa pun yang membuka URL Vercel bisa membaca dan mengubah data.
  Aktifkan Vercel Deployment Protection, atau tambahkan Supabase Auth.
- Tombol reset (↺) **menghapus semua data** di database lalu mengisi data contoh.

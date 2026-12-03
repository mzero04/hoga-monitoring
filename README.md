# HOGA B – Action Plan & Production Monitoring System

Frontend statis (Tailwind + JS) + API serverless Vercel + database Supabase,
dengan **login (admin menambah user)** dan **sinkronisasi dua arah ke Google Sheet lewat Apps Script**.

## Struktur

```
├── public/
│   ├── index.html, login.html
│   ├── css/style.css
│   └── js/ data.js (skema & data contoh) · app.js (aplikasi) · users.js (sesi & kelola user)
├── api/
│   ├── auth.js        # login / logout / ganti password / cek sesi
│   ├── users.js       # kelola user (admin)
│   ├── rows.js        # CRUD baris (wajib login)
│   ├── status.js      # ubah status 3D Attachment + riwayat
│   ├── seed.js        # muat data contoh (admin)
│   ├── sync.js        # dipanggil Apps Script
│   ├── sync-now.js    # tombol "Sync Google Sheet"
│   ├── sync-check.js  # diagnosa koneksi sinkronisasi (admin)
│   └── _auth.js, _status.js, _sheet.js, _supabase.js   # helper (bukan endpoint)
├── apps-script/Code.gs
├── supabase/
│   ├── schema.sql                    # instalasi baru
│   ├── migration_auth_status.sql     # database yang sudah ada (login + status + kolom Line)
│   └── migration_sheet_sync.sql      # (versi lama) kolom sinkronisasi sheet
├── vercel.json
└── .env.example
```

## Fitur

**Login & user**
- Semua halaman data dan API wajib login. Sesi diatur di server (`api/_auth.js`): keluar otomatis setelah 30 menit tanpa aktivitas dan maksimal 24 jam sejak login (cookie HttpOnly), password disimpan sebagai hash (scrypt).
- **Admin** bisa: tambah user, reset password, jadikan admin/user biasa, nonaktifkan, hapus (menu **Kelola User** di sidebar), dan memakai tombol reset data contoh.
- **User biasa** bisa: melihat, menambah, mengubah, menghapus data, dan mengubah status 3D Attachment. Tidak bisa mengelola user atau reset data.
- Setiap user bisa mengganti password sendiri (ikon kunci). Password yang direset admin atau diganti langsung membuat sesi lama keluar.
- Akun terkunci 5 menit setelah 5 kali salah password. Selalu tersisa minimal satu admin aktif.

**3D Attachment – status tracking**
- Tiap baris punya tombol **Waiting Approval / In Progress / Done**. Baris baru otomatis *Waiting Approval*.
- Setiap perubahan tercatat (dari status apa, ke apa, oleh siapa, kapan). Lihat lewat ikon jam di kolom Aksi.
- Kolom `Status` ikut tersinkron ke Google Sheet. Mengubah sel Status di sheet juga tercatat (oleh "Google Sheet").

**Nomor otomatis & halaman**
- Kolom **No / No.** diisi otomatis oleh server (berurutan 1..n per sheet), tidak bisa diisi atau diubah user (di aplikasi maupun di Google Sheet), dan dirapikan lagi setiap ada baris yang dihapus. Data lama dirapikan dengan `supabase/migration_nomor_otomatis.sql` (sekali jalan).
- Tabel dibagi per halaman (10 / 25 / 50 / 100 baris, pilihan diingat per browser). Export CSV tetap mengekspor semua data yang terfilter.

**Filter tanggal (semua halaman)**
- Setiap sheet punya kolom **Tanggal** (baris baru otomatis berisi hari ini). Filter di header (Hari Ini / 7 Hari / 30 Hari / Bulan Ini / Pilih Sendiri) berlaku di dashboard, semua tabel, dan Export CSV.
- Kolom yang difilter diatur lewat `dateField` di tiap sheet pada `public/js/data.js` (misalnya ganti ke `'Delivery Date'` untuk Balance Hangtag).
- Baris lama tanpa tanggal: jalankan `supabase/migration_tanggal.sql` sekali. Kolom `Tanggal` ditambahkan otomatis ke Google Sheet pada sinkron berikutnya (deploy ulang Code.gs).

**Attachment Monitoring**
- Kolom baru **Line** (B01–B32) dan **Module** berupa pilihan: Part, Lining, Hood, Front, Backsleeve, Join, Assembly.
- Filter Line global memakai kolom Line. Data lama yang berisi "B12 - Mod 03" tetap tampil (nilainya dipertahankan).

## Setup

### 1. Supabase
1. Buat project di https://supabase.com, lalu **SQL Editor**.
2. Instalasi baru: jalankan `supabase/schema.sql`.
   **Sudah punya database dari versi sebelumnya:** jalankan `supabase/migration_auth_status.sql` (aman diulang). Lakukan ini **sebelum** deploy versi baru, kalau tidak aplikasi menampilkan error tabel tidak ditemukan.
3. **Project Settings → API**: catat `Project URL` dan `service_role` key.

### 2. Vercel – Environment Variables
| Nama | Isi | Wajib |
|---|---|---|
| `SUPABASE_URL` | Project URL Supabase | Ya |
| `SUPABASE_SERVICE_ROLE_KEY` | key `service_role` | Ya |
| `AUTH_SECRET` | string acak ≥ 16 karakter (disarankan 32+). Dipakai menandatangani cookie sesi | Ya |
| `ADMIN_USERNAME` | username admin pertama (huruf kecil/angka/`.`/`_`/`-`/`@`, 3–50 karakter; email boleh). Tulis tanpa tanda kutip | Ya, untuk login pertama |
| `ADMIN_PASSWORD` | password admin pertama (min. 8 karakter) | Ya, untuk login pertama |
| `APPS_SCRIPT_URL`, `SYNC_SECRET` | untuk sinkron Google Sheet | Opsional |

Membuat string acak di PowerShell:
```powershell
-join ((48..57)+(65..90)+(97..122) | Get-Random -Count 40 | ForEach-Object {[char]$_})
```
Setelah mengisi variabel, **Redeploy**.

### 3. Login pertama
Buka aplikasi → login dengan `ADMIN_USERNAME` / `ADMIN_PASSWORD`. Akun admin dibuat otomatis saat itu (hanya jika belum ada user sama sekali).
Setelah itu tambah user lain lewat **Kelola User**. `ADMIN_USERNAME` / `ADMIN_PASSWORD` sudah tidak dipakai lagi dan boleh dihapus dari Vercel; ganti password admin lewat ikon kunci.

### 4. Google Sheet (opsional)
1. Extensions → Apps Script → tempel seluruh `apps-script/Code.gs`.
2. **Project Settings → Script Properties**: `SYNC_ENDPOINT` = `https://<domain-vercel>/api/sync`, `SYNC_SECRET` (sama dengan di Vercel), dan `SPREADSHEET_ID` (ID dari URL sheet).
3. **Deploy → New deployment → Web app** (*Execute as:* Me, *Who has access:* Anyone) → salin URL `/exec` ke `APPS_SCRIPT_URL` di Vercel → Redeploy.
4. Jalankan fungsi `installTriggers` sekali.

**Sudah memasang Code.gs versi lama?** Tempel versi baru, lalu **Deploy → Manage deployments → Edit → New version**. Kolom `Status` (3D Attachment) dan `Line` (Attachment Monitoring) ditambahkan otomatis ke sheet pada sinkron berikutnya, dan terisi dari database.

## Cara kerja sinkronisasi sheet
- Aplikasi → sheet: setiap tambah/ubah/hapus langsung dikirim. Sheet → aplikasi: tiap sel diedit dan tiap 1 menit; aplikasi memuat ulang tiap 60 detik atau lewat tombol **Sync Google Sheet**.
- Dua kolom tersembunyi `_id` dan `_updated` di tiap sheet **jangan dihapus atau diubah**.
- Bila baris yang sama diubah di dua tempat sebelum sempat sinkron, versi database (aplikasi) menang.
- Bila lebih dari 50% baris (minimal 5) hilang dari sheet sekaligus, penghapusan diabaikan dan baris dipulihkan.
- Sinkron pertama menggabungkan isi sheet dan database. Pastikan salah satunya kosong supaya tidak ada baris ganda.

## Sinkron ke spreadsheet loading terus / tidak ada perubahan
1. Login sebagai admin, lalu buka `https://<domain-anda>/api/sync-check`. Halaman ini menguji tiap mata rantai (Vercel → Apps Script → Vercel, akses ke Google Sheet) dan menulis penyebabnya dalam bahasa Indonesia.
2. Penyebab yang paling sering:
   - **Web App belum "Anyone"** atau `APPS_SCRIPT_URL` bukan URL `/exec`.
   - **`SYNC_SECRET` berbeda** antara Vercel dan Script Properties.
   - **Code.gs belum di-deploy sebagai New version** setelah diganti.
   - **Vercel Deployment Protection aktif**: Apps Script mendapat halaman HTML, bukan JSON. Matikan untuk Production.
   - **Izin Apps Script** belum diberikan: jalankan fungsi `installTriggers` sekali dari editor dan setujui izinnya.
   - **Sinkron pertama dengan sheet berisi banyak baris**: Apps Script masih bekerja di latar belakang meski aplikasi sudah menyerah (45 detik). Tunggu 1-2 menit, lalu muat ulang. Di editor Apps Script, menu **Executions** menunjukkan lama dan status tiap proses.

## Sheet dinamis (Jalan B): tab baru di spreadsheet otomatis muncul di aplikasi

- Setiap **tab** di Google Spreadsheet (yang tidak tersembunyi dan namanya **tidak diawali `_`**) menjadi menu, tabel, dan form di aplikasi. Baris 1 tab = judul kolom.
- Sinkronisasi (tiap 1 menit atau tombol Sync) mengirim daftar tab + judul kolom ke server (tabel `sheet_configs`), lalu aplikasi menampilkannya setelah refresh.
- Lima tab bawaan dikenali dari namanya (3D Attachment, Attachment Monitoring, Balance Hangtag, Line Balancing Monitoring, Defect Monitoring) dan tetap memakai tampilan khusus (status 3D, rumus Balance, dll.). Kolom tambahan di tab bawaan ikut muncul sebagai isian teks.
- Tipe isian tab baru ditebak dari judul kolom: `No`/`No.` otomatis, `Line` dropdown B01-B32, `Module` dropdown, judul berisi `Tanggal`/`Date`/`Tgl` = tanggal, lainnya teks. Tab tanpa kolom tanggal tidak ikut filter tanggal.
- Aturan: judul kolom di baris 1 harus unik (tab dengan judul ganda dilewati dan muncul di peringatan sync); kolom tanpa judul tidak disentuh; maksimal 30 tab dan 60 kolom per tab.
- Mengganti nama tab aman (dilacak lewat gid tab). Menghapus / menyembunyikan tab hanya menyembunyikannya dari aplikasi; data di database tetap ada.
- **Wajib sekali**: jalankan `supabase/migration_sheet_dinamis.sql` di Supabase SQL Editor, tempel `apps-script/Code.gs` terbaru + Deploy > Manage deployments > New version, redeploy Vercel.
- Halaman Overview tetap menampilkan kartu untuk 5 sheet bawaan; sheet baru diakses lewat menu samping.

## Jalankan lokal (opsional)
```bash
npm install
cp .env.example .env.local   # isi variabel
npx vercel dev
```

## Catatan keamanan
- `service_role` key hanya di `api/` (server). RLS aktif tanpa policy, jadi anon key tidak bisa mengakses tabel.
- Jangan membagikan `AUTH_SECRET` dan `SYNC_SECRET`. Mengganti `AUTH_SECRET` membuat semua user harus login ulang.
- Gunakan HTTPS (otomatis di Vercel). Cookie sesi bertanda `Secure` saat diakses lewat HTTPS.
- Tombol reset (↺, hanya admin) **menghapus semua data** lalu mengisi data contoh.

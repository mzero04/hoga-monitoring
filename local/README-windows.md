# HOGA Monitoring di Windows (Opsi A: tanpa Docker, tanpa virtualisasi)

Panduan ini untuk laptop Windows 10 yang dijadikan server. Aplikasi berjalan dengan Node.js dan database PostgreSQL langsung di Windows.

Yang dibutuhkan: laptop tersambung listrik dan internet, akses admin di Windows (untuk instalasi dan Task Scheduler).

---

## 1. Pasang Node.js

1. Unduh **Node.js LTS** dari https://nodejs.org lalu jalankan installer.
2. Biarkan opsi default (termasuk "Add to PATH").
3. Buka PowerShell, cek:
   ```
   node -v
   npm -v
   ```
   Harus muncul versi 18 atau lebih baru.

## 2. Pasang PostgreSQL 16

1. Unduh **PostgreSQL 16** (installer EDB) dari https://www.postgresql.org/download/windows/.
2. Saat instalasi:
   - Komponen: biarkan semua terpilih (termasuk **Command Line Tools**).
   - Password untuk user `postgres`: **catat**, ini password superuser.
   - Port: **5432** (default).
   - Locale: default.
3. Selesai. Service PostgreSQL akan otomatis aktif setiap Windows menyala.

## 3. Buat database dan user aplikasi

Buka **SQL Shell (psql)** dari Start Menu. Tekan Enter sampai diminta password, lalu masukkan password user `postgres`. Jalankan:

```sql
CREATE USER hoga WITH PASSWORD 'GANTI_PASSWORD_HOGA';
CREATE DATABASE hoga OWNER hoga;
\q
```

Catat password user `hoga`. Ini yang dimasukkan ke `DATABASE_URL`.

## 4. Salin aplikasi dan pasang dependency

1. Salin seluruh folder repo (`hoga-monitoring`) ke `C:\hoga-monitoring`.
2. Buka PowerShell di folder `C:\hoga-monitoring\local`:
   ```
   cd C:\hoga-monitoring\local
   npm install
   ```
3. Salin `.env.example` menjadi `.env`, lalu isi nilainya:
   ```
   copy .env.example .env
   notepad .env
   ```
   - `DATABASE_URL`: ganti `GANTI_PASSWORD` dengan password user `hoga`.
   - `AUTH_SECRET`: isi string acak panjang (minimal 16 karakter).
   - `ADMIN_USERNAME` dan `ADMIN_PASSWORD`: akun admin pertama. Dipakai hanya saat database belum punya user.
   - `SYNC_SECRET` dan `APPS_SCRIPT_URL`: kosongkan jika belum memakai sinkronisasi Google Sheet.

## 5. Buat tabel database

Di PowerShell, masih di folder `local`:
```
psql -h 127.0.0.1 -U hoga -d hoga -f schema.sql
```
Masukkan password user `hoga`. Ulangi perintah ini tidak akan merusak data (tabel yang sudah ada dilewati), tetapi jalankan hanya saat instalasi pertama.

## 6. Jalankan aplikasi

Cara cepat: klik dua kali **start.bat**, atau di PowerShell:
```
node server.js
```
Buka browser di laptop itu: **http://localhost:3000**. Login dengan `ADMIN_USERNAME` dan `ADMIN_PASSWORD`.

Catatan: `PORT` dan `HOST` diatur di `.env`. Secara default `HOST=127.0.0.1`, jadi hanya bisa diakses dari laptop itu. Untuk Apps Script, aplikasi harus bisa diakses dari internet (lihat bagian 9).

## 7. Otomatis jalan setelah Windows menyala (Task Scheduler)

1. Buka **Task Scheduler** > **Create Task** (bukan Basic Task).
2. Tab **General**: beri nama `HOGA Monitoring`. Pilih **Run whether user is logged on or not**, dan centang **Run with highest privileges**.
3. Tab **Triggers** > New > Begin the task: **At startup**.
4. Tab **Actions** > New:
   - Program: `C:\Program Files\nodejs\node.exe`
   - Add arguments: `server.js`
   - Start in: `C:\hoga-monitoring\local`
5. Tab **Settings**: centang **If the task fails, restart every 1 minute** (maksimal 3 kali).
6. OK, masukkan password akun Windows bila diminta.

Restart laptop untuk mengetes. Buka http://localhost:3000 dari laptop itu.

## 8. Backup database otomatis

1. Buat file `%APPDATA%\postgresql\pgpass.conf` berisi satu baris:
   ```
   127.0.0.1:5432:hoga:hoga:PASSWORD_USER_HOGA
   ```
2. Coba jalankan **backup.bat** sekali. File akan muncul di folder `backup`.
3. Di Task Scheduler, buat task baru: trigger **Daily** (misalnya 02:00), action program `C:\hoga-monitoring\local\backup.bat`.
4. Simpan salinan folder `backup` ke tempat lain (flashdisk, Google Drive, atau NAS). Backup di laptop yang sama tidak melindungi dari kerusakan laptop.

## 9. Akses dari internet (untuk Apps Script / sinkronisasi)

Google Apps Script harus bisa menjangkau aplikasi dari luar. Cara yang disarankan: **Cloudflare Tunnel**.

Ringkasnya:
1. Butuh domain yang dikelola di Cloudflare (domain sendiri, sekitar Rp100–200 ribu per tahun).
2. Pasang `cloudflared` untuk Windows dari https://github.com/cloudflare/cloudflared/releases.
3. Ikuti langkah "Create a tunnel" di dashboard Cloudflare Zero Trust, arahkan hostname ke `http://localhost:3000`.
4. Di Apps Script, set `SYNC_ENDPOINT` (Script Properties) ke alamat publik itu, dan pastikan `SYNC_SECRET` sama dengan di `.env`.

Tanpa domain, tunnel hanya bisa dipakai untuk uji coba (alamat acak yang berubah setiap restart). Jangan membuka port di router tanpa HTTPS dan firewall.

## 10. Catatan keamanan dan perawatan

- Jangan commit `.env` atau folder `backup` ke GitHub. `.gitignore` sudah mengecualikannya.
- Windows 10 sudah tidak mendapat pembaruan keamanan rutin. Pertimbangkan upgrade ke Windows 11 atau batasi penggunaan laptop ini hanya untuk server.
- Atur **Active hours** di Windows Update supaya laptop tidak restart saat jam kerja.
- Laptop harus tetap tersambung listrik. Jika sering mati lampu, pertimbangkan UPS.

## Cek cepat setelah instalasi

- [ ] http://localhost:3000 tampil dan login admin berhasil.
- [ ] Tambah satu baris di Defect Monitoring, lalu muncul di tabel.
- [ ] Tambah user baru di menu Kelola User, login dengan user itu berhasil.
- [ ] Restart laptop: aplikasi kembali berjalan tanpa dibuka manual.
- [ ] backup.bat menghasilkan file di folder `backup`.

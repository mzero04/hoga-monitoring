@echo off
REM Backup database PostgreSQL ke folder backup\ (format .dump). Jalankan manual atau dari Task Scheduler.
REM Password: buat file %APPDATA%\postgresql\pgpass.conf berisi:  127.0.0.1:5432:hoga:hoga:PASSWORD_ANDA
cd /d "%~dp0"
if not exist backup mkdir backup
for /f %%i in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd-HHmm"') do set TS=%%i
"C:\Program Files\PostgreSQL\16\bin\pg_dump.exe" -h 127.0.0.1 -p 5432 -U hoga -d hoga -F c -f "backup\hoga-%TS%.dump"
if errorlevel 1 (echo BACKUP GAGAL) else (echo Backup tersimpan: backup\hoga-%TS%.dump)
REM Hapus backup yang lebih dari 30 hari
forfiles /p "backup" /m *.dump /d -30 /c "cmd /c del @path" 2>nul

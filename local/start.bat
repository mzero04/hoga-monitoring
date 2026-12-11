@echo off
REM Menjalankan HOGA Monitoring. Biarkan jendela ini terbuka, atau pasang di Task Scheduler (lihat README-windows.md).
cd /d "%~dp0"
title HOGA Monitoring
node server.js
pause

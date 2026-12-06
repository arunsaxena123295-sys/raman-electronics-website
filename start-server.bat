@echo off
cd /d "%~dp0"
echo Starting Vanguard Industrial Web Server & Visual Editor Backend...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1"
pause

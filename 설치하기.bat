@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-ui.ps1"
if errorlevel 3 powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1"
echo.
pause

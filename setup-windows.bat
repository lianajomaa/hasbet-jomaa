@echo off
cd /d "%~dp0"
echo Creating the Jomaa desktop shortcut and auto-start...
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\windows\install.ps1" -AutoStart
echo.
echo Done. Use the "Jomaa" icon on the desktop from now on.
pause

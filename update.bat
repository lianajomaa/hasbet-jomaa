@echo off
cd /d "%~dp0"
echo [Jomaa] Stopping Jomaa if it is running...
call stop.bat >nul
echo [Jomaa] Updating packages (needs internet) and rebuilding the screens...
call npm install
call npm run build
echo.
echo Done. Open Jomaa from the desktop icon.
pause

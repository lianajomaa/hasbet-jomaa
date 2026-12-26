@echo off
rem Stops Jomaa when it runs in the background (same as the stop button in the main menu).
powershell -NoProfile -Command "$c = Get-NetTCPConnection -LocalPort 5050 -State Listen -ErrorAction SilentlyContinue; if ($c) { $c | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }; Write-Host 'Jomaa stopped.' } else { Write-Host 'Jomaa is not running.' }"
timeout /t 3 >nul

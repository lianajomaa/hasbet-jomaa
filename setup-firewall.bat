@echo off
cd /d "%~dp0"
rem Asks Windows for administrator rights, then allows port 5050 on private networks.
powershell -NoProfile -Command "Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File \"%~dp0scripts\windows\install.ps1\" -Firewall; pause'"

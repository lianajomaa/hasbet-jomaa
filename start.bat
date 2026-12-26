@echo off
chcp 65001 >nul
title Jomaa
cd /d "%~dp0"

rem Options: "hidden" = started by the desktop icon (no window, no pauses), "nobrowser" = don't open the browser (auto-start)
set HIDDEN=0
set OPEN_BROWSER=1
for %%A in (%*) do (
  if /i "%%~A"=="hidden" set HIDDEN=1
  if /i "%%~A"=="nobrowser" set OPEN_BROWSER=0
)

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS version from https://nodejs.org and run this again.
  if "%HIDDEN%"=="0" pause
  exit /b 1
)

if not exist node_modules (
  echo [Jomaa] First run: installing packages, please wait...
  call npm install
  if errorlevel 1 (
    if "%HIDDEN%"=="0" pause
    exit /b 1
  )
)

if not exist web\dist\index.html (
  echo [Jomaa] Building the screens...
  call npm run build
  if errorlevel 1 (
    if "%HIDDEN%"=="0" pause
    exit /b 1
  )
)

call npm start
if "%HIDDEN%"=="0" pause

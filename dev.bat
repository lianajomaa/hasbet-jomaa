@echo off
cd /d "%~dp0"
if not exist node_modules call npm install
echo API: http://localhost:5050   UI (hot reload): http://localhost:5173
call npm run dev

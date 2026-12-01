@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist node_modules (
  echo Instalando dependencias...
  call npm install
)
echo Iniciando a Clinica Garden Mansur em http://localhost:4000
start "" http://localhost:4000
node server.js
pause

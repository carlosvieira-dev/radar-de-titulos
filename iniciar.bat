@echo off
rem Radar de Titulos - de dois cliques neste arquivo para abrir.
chcp 65001 >nul
title Radar de Titulos
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  O Radar precisa do Node.js, que e gratuito.
  echo  Vou abrir a pagina de download. Instale a versao LTS e de dois cliques neste arquivo de novo.
  echo.
  start "" https://nodejs.org/
  pause
  exit /b
)

set OPEN_BROWSER=1
node app\server.mjs
pause

@echo off
chcp 65001 >nul
title J.A.R.V.I.S. - Assistente Pessoal
echo ==================================================
echo   Iniciando J.A.R.V.I.S. - Assistente Pessoal
echo ==================================================
echo.
if not exist "node_modules" (
    echo Instalando dependencias pela primeira vez...
    call npm install
)
echo.
echo Iniciando servidor...
node server.js
pause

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

REM ==================================================
REM  Nucleo Python de IA (opcional)
REM ==================================================
set "PYAI_REQ=python\jarvis_ai\requirements.txt"
set "PYAI_MARK=python\jarvis_ai\.deps_ready"
if not exist "%PYAI_REQ%" goto :pyai_done
if exist "%PYAI_MARK%" goto :pyai_done

set "PYBIN="
where python >nul 2>nul && python -c "import sys" >nul 2>nul && set "PYBIN=python"
if not defined PYBIN where py >nul 2>nul && py -3 -c "import sys" >nul 2>nul && set "PYBIN=py -3"
if not defined PYBIN where python3 >nul 2>nul && python3 -c "import sys" >nul 2>nul && set "PYBIN=python3"
if not defined PYBIN goto :pyai_node

echo Instalando dependencias Python do nucleo de IA...
%PYBIN% -m pip install --quiet --disable-pip-version-check -r "%PYAI_REQ%" >nul 2>nul
if errorlevel 1 goto :pyai_fail
REM Pacotes de idioma do Argos (offline) — best effort, nao bloqueia.
argospm install translate-pt_en >nul 2>nul
argospm install translate-en_pt >nul 2>nul
argospm install translate-pt_es >nul 2>nul
argospm install translate-es_pt >nul 2>nul
echo ok> "%PYAI_MARK%"
echo   + nucleo Python de IA OK
goto :pyai_done

:pyai_fail
echo   ! Falha ao instalar dependencias Python - recursos Python desativados.
goto :pyai_done

:pyai_node
echo Python nao encontrado - recursos Python desativados (JARVIS funciona normal).
echo Para ativar: instale Python 3.10+ em https://www.python.org marcando "Add to PATH".

:pyai_done
echo.
echo Iniciando servidor...
node server.js
pause

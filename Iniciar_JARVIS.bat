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
REM  Nucleo Python de IA (opcional — trafilatura, pypdf,
REM  python-docx, argostranslate, noisereduce, calc AST)
REM ==================================================
set "PYAI_REQ=python\jarvis_ai\requirements.txt"
set "PYAI_MARK=python\jarvis_ai\.deps_ready"
if exist "%PYAI_REQ%" (
    if not exist "%PYAI_MARK%" (
        set "PYBIN="
        where python >nul 2>nul && python -c "import sys" >nul 2>nul && set "PYBIN=python"
        if not defined PYBIN (
            where py >nul 2>nul && py -3 -c "import sys" >nul 2>nul && set "PYBIN=py -3"
        )
        if not defined PYBIN (
            where python3 >nul 2>nul && python3 -c "import sys" >nul 2>nul && set "PYBIN=python3"
        )
        if defined PYBIN (
            echo Instalando dependencias Python do nucleo de IA...
            %PYBIN% -m pip install --quiet --disable-pip-version-check -r "%PYAI_REQ%" >nul 2>nul
            if not errorlevel 1 (
                echo   + dependencias base OK
                REM Pacotes de idioma do Argos (offline) — best effort, nao bloqueia.
                %PYBIN% -m argospm install translate-pt_en translate-en_pt translate-pt_es translate-es_pt >nul 2>nul
                echo   + idiomas offline (pt<->en/es) OK
                echo ok> "%PYAI_MARK%"
            ) else (
                echo   ! Falha ao instalar dependencias Python — recursos Python desativados.
            )
        ) else (
            echo Python nao encontrado — recursos Python desativados (JARVIS funciona normal).
            echo Para ativar: instale Python 3.10+ em https://www.python.org e marque "Add to PATH".
        )
    )
)
echo.
echo Iniciando servidor...
node server.js
pause

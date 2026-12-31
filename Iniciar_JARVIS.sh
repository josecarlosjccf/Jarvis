#!/usr/bin/env bash
# J.A.R.V.I.S. — inicialização rápida no Linux
cd "$(dirname "$0")"

echo "=================================================="
echo "  Iniciando J.A.R.V.I.S. - Assistente Pessoal"
echo "=================================================="
echo

if [ ! -d "node_modules" ]; then
    echo "Instalando dependências pela primeira vez..."
    npm install
fi

# ==================================================
#  Núcleo Python de IA (opcional — trafilatura, pypdf,
#  python-docx, argostranslate, noisereduce, calc AST)
# ==================================================
PYAI_REQ="python/jarvis_ai/requirements.txt"
PYAI_MARK="python/jarvis_ai/.deps_ready"
if [ -f "$PYAI_REQ" ] && [ ! -f "$PYAI_MARK" ]; then
    PYBIN=""
    for c in python3 python; do
        if command -v "$c" >/dev/null 2>&1; then
            PYBIN="$c"
            break
        fi
    done
    if [ -n "$PYBIN" ]; then
        echo "Instalando dependências Python do núcleo de IA..."
        if "$PYBIN" -m pip install --quiet --disable-pip-version-check -r "$PYAI_REQ" >/dev/null 2>&1; then
            echo "  + dependências base OK"
            # Pacotes de idioma do Argos (offline) — best effort, não bloqueia.
            ARGO_BIN="$(command -v argospm || echo "$HOME/.local/bin/argospm")"
            if [ -x "$ARGO_BIN" ]; then
                for pkg in translate-pt_en translate-en_pt translate-pt_es translate-es_pt; do
                    "$ARGO_BIN" install "$pkg" >/dev/null 2>&1 || true
                done
            fi
            echo "  + idiomas offline (pt<->en/es) OK"
            echo "ok" > "$PYAI_MARK"
        else
            echo "  ! Falha ao instalar dependências Python — recursos Python desativados."
        fi
    else
        echo "Python não encontrado — recursos Python desativados (JARVIS funciona normal)."
        echo "Para ativar: sudo apt install python3 python3-pip"
    fi
fi

echo
echo "Iniciando servidor..."
exec node server.js

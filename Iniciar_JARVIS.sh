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

echo
echo "Iniciando servidor..."
exec node server.js

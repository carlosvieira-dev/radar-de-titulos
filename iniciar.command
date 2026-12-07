#!/bin/bash
# Radar de Títulos - dê dois cliques neste arquivo para abrir (Mac). No Linux: ./iniciar.command
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "  O Radar precisa do Node.js, que é gratuito."
  echo "  Vou abrir a página de download. Instale a versão LTS e dê dois cliques neste arquivo de novo."
  echo ""
  (open https://nodejs.org/ || xdg-open https://nodejs.org/) >/dev/null 2>&1
  read -n 1 -s -r -p "Pressione qualquer tecla para fechar."
  exit 1
fi

OPEN_BROWSER=1 node app/server.mjs

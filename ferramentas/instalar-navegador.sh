#!/usr/bin/env bash
# Instala o Chromium do e2e no runner, sem o apt.
# O ubuntu-24.04 do GitHub já traz todas as bibliotecas de sistema do Chromium
# ("already the newest version"); o --with-deps só acrescentava 21 MB de fontes
# de fallback (CJK, tailandês, unifont) pelo espelho do Ubuntu. Em 05/11/2026 o
# espelho entregou essas fontes a ~40 KB/s e duas fatias estouraram o limite do
# job sem rodar teste. Nenhum teste compara captura de tela, então as fontes
# não mudam o que se confere. Falta de biblioteca aparece como falha clara do
# Chromium ao abrir, não como espera.
# Falha de rede se trata no download (CLAUDE.md): o binário vem da CDN do
# Playwright, com limite por tentativa e nova tentativa dentro do passo.
set -euo pipefail
for tentativa in 1 2 3; do
  if timeout 120 npx e2e-web install chromium; then exit 0; fi
  echo "download do navegador falhou ou passou de 120 s (tentativa $tentativa de 3)" >&2
  sleep 5
done
exit 1

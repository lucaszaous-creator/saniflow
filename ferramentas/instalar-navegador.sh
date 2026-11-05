#!/usr/bin/env bash
# Instala o Chromium do e2e com as dependências do sistema (apt) no runner.
# Falha de rede se trata no download (CLAUDE.md): o apt desiste logo de um
# espelho parado e tenta de novo, e cada tentativa da instalação tem limite de
# tempo. Em 05/11/2026 um espelho do Ubuntu levou 10 min entregando fontes, e a
# fatia estourou o limite do job sem rodar teste nenhum.
set -euo pipefail
printf 'Acquire::Retries "5";\nAcquire::http::Timeout "20";\nAcquire::https::Timeout "20";\n' \
  | sudo tee /etc/apt/apt.conf.d/80-bopra-rede > /dev/null
for tentativa in 1 2 3; do
  if timeout 150 npx e2e-web install chromium --with-deps; then exit 0; fi
  echo "instalação do navegador falhou ou passou de 150 s (tentativa $tentativa de 3)" >&2
  sleep 5
done
exit 1

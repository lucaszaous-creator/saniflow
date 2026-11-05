#!/usr/bin/env bash
# Guarda os registros de acesso (Marco Civil da Internet, art. 15: 6 meses).
# A API registra cada requisição com data, hora, método, caminho e IP, mas o
# Docker só mantém 30 MB por serviço (compose.yaml). Este script copia o dia
# anterior do registro da API e do proxy para arquivos comprimidos, legíveis
# só pelo root, e apaga os que passaram do prazo. O instalador agenda este
# script todo dia às 00:23 (/etc/cron.d/bopra-registros).
#   sudo infra/deploy/guardar-registros.sh                 # o dia anterior (UTC)
#   BOPRA_REGISTROS_DIA=2026-11-04 sudo infra/deploy/guardar-registros.sh
#   BOPRA_REGISTROS_DIR=/mnt/disco sudo infra/deploy/guardar-registros.sh
# Copie a pasta para fora da VPS junto com os backups.
set -euo pipefail
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ETC="${BOPRA_ETC:-/etc/bopra}"
DESTINO="${BOPRA_REGISTROS_DIR:-/var/log/bopra/acessos}"
DIAS="${BOPRA_REGISTROS_DIAS:-190}"   # 6 meses e uma folga
DIA="${BOPRA_REGISTROS_DIA:-$(date -u -d 'yesterday' +%Y-%m-%d)}"
[[ "$DIA" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || { echo "ERRO: dia inválido: $DIA (use AAAA-MM-DD)" >&2; exit 2; }
SEGUINTE="$(date -u -d "$DIA + 1 day" +%Y-%m-%d)"
umask 077; mkdir -p "$DESTINO"
EXTRA=(); grep -q '^CADDY_GLOBAL_EXTRA=local_certs' "$ETC/deploy.env" && EXTRA=(-f "$RAIZ/infra/deploy/compose.teste.yaml")
COMPOSE=(docker compose --env-file "$ETC/deploy.env" -f "$RAIZ/infra/deploy/compose.yaml" "${EXTRA[@]}")
for servico in api proxy; do
  ARQUIVO="$DESTINO/$servico-$DIA.log.gz"
  "${COMPOSE[@]}" logs --no-color --timestamps --since "${DIA}T00:00:00Z" --until "${SEGUINTE}T00:00:00Z" "$servico" | gzip -9 > "$ARQUIVO.parcial"
  gzip -t "$ARQUIVO.parcial"
  mv "$ARQUIVO.parcial" "$ARQUIVO"
  echo "Registros: $ARQUIVO ($(zcat "$ARQUIVO" | wc -l) linhas)"
done
find "$DESTINO" -name '*-????-??-??.log.gz' -mtime +"$DIAS" -delete

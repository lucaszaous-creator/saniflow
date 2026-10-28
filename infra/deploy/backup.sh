#!/usr/bin/env bash
# Backup do banco (todas as contas, registros, documentos e anexos, que ficam no
# PostgreSQL) num arquivo comprimido, com retenção. O instalador agenda este
# script todo dia às 03:17 (/etc/cron.d/bopra-backup).
#   sudo infra/deploy/backup.sh                 # grava em /var/backups/bopra
#   BOPRA_BACKUP_DIR=/mnt/disco sudo infra/deploy/backup.sh
# Copie a pasta para fora da VPS (outro provedor/armazenamento) junto com
# /etc/bopra/segredos.env: sem os dois não há restauração.
set -euo pipefail
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ETC="${BOPRA_ETC:-/etc/bopra}"
DESTINO="${BOPRA_BACKUP_DIR:-/var/backups/bopra}"
DIAS="${BOPRA_BACKUP_DIAS:-14}"
umask 077; mkdir -p "$DESTINO"
EXTRA=(); grep -q '^CADDY_GLOBAL_EXTRA=local_certs' "$ETC/deploy.env" && EXTRA=(-f "$RAIZ/infra/deploy/compose.teste.yaml")
COMPOSE=(docker compose --env-file "$ETC/deploy.env" -f "$RAIZ/infra/deploy/compose.yaml" "${EXTRA[@]}")
ARQUIVO="$DESTINO/bopra-$(date -u +%Y%m%d-%H%M%S).dump"
"${COMPOSE[@]}" exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc --no-owner' > "$ARQUIVO.parcial"
[ -s "$ARQUIVO.parcial" ] || { echo "ERRO: backup vazio" >&2; rm -f "$ARQUIVO.parcial"; exit 1; }
mv "$ARQUIVO.parcial" "$ARQUIVO"
# Confere que o arquivo é um dump legível antes de apagar os antigos.
"${COMPOSE[@]}" exec -T postgres pg_restore --list < "$ARQUIVO" > /dev/null
find "$DESTINO" -name 'bopra-*.dump' -mtime +"$DIAS" -delete
echo "Backup: $ARQUIVO ($(du -h "$ARQUIVO" | cut -f1))"

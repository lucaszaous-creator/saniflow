#!/usr/bin/env bash
# Restaura um backup feito por backup.sh. APAGA o banco atual e coloca o do
# arquivo no lugar, com a API parada durante a troca.
#   sudo infra/deploy/restaurar.sh /var/backups/bopra/bopra-AAAAMMDD-HHMMSS.dump
# Numa VPS nova: rode instalar.sh com o mesmo /etc/bopra/segredos.env e depois este.
set -euo pipefail
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ETC="${BOPRA_ETC:-/etc/bopra}"
ARQUIVO="${1:?informe o arquivo .dump}"
[ -s "$ARQUIVO" ] || { echo "ERRO: arquivo não encontrado: $ARQUIVO" >&2; exit 1; }
EXTRA=(); grep -q '^CADDY_GLOBAL_EXTRA=local_certs' "$ETC/deploy.env" && EXTRA=(-f "$RAIZ/infra/deploy/compose.teste.yaml")
COMPOSE=(docker compose --env-file "$ETC/deploy.env" -f "$RAIZ/infra/deploy/compose.yaml" "${EXTRA[@]}")
if [ "${BOPRA_RESTAURAR_SEM_PERGUNTA:-}" != 1 ]; then
  read -r -p "Isto substitui TODOS os dados atuais pelo backup. Digite RESTAURAR para continuar: " OK
  [ "$OK" = RESTAURAR ] || { echo "Cancelado."; exit 1; }
fi
"${COMPOSE[@]}" stop api
"${COMPOSE[@]}" exec -T postgres sh -c 'dropdb -U "$POSTGRES_USER" --force "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
"${COMPOSE[@]}" exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --exit-on-error' < "$ARQUIVO"
"${COMPOSE[@]}" exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -qc "analyze"'
# As senhas das roles ficam no cluster, não no dump: reaplica as do segredos.env.
"${COMPOSE[@]}" --profile tools run --rm operations scripts/configure-database-roles.mjs
"${COMPOSE[@]}" up -d --wait api
echo "Restaurado de $ARQUIVO."

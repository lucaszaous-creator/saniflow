#!/usr/bin/env bash
# Restaura um backup feito por backup.sh. APAGA o banco atual e coloca o do
# arquivo no lugar, com a API parada durante a troca.
#   sudo infra/deploy/restaurar.sh /var/backups/bopra/bopra-AAAAMMDD-HHMMSS.dump
# Numa VPS nova: rode instalar.sh com o mesmo /etc/bopra/segredos.env e depois este.
#
# Ensaio, sem tocar na produção: restaura o arquivo num banco descartável
# (bopra_ensaio_<data>) no mesmo PostgreSQL, confere tabelas e contagens contra
# o banco atual, mostra o tempo e apaga o banco de ensaio. A API continua no ar.
#   sudo infra/deploy/restaurar.sh --ensaio /var/backups/bopra/bopra-AAAAMMDD-HHMMSS.dump
# (infra/deploy/conferir-producao.sh roda o ensaio com o backup mais recente.)
set -euo pipefail
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ETC="${BOPRA_ETC:-/etc/bopra}"
ENSAIO=0
[ "${1:-}" = "--ensaio" ] && { ENSAIO=1; shift; }
ARQUIVO="${1:?informe o arquivo .dump}"
[ -s "$ARQUIVO" ] || { echo "ERRO: arquivo não encontrado: $ARQUIVO" >&2; exit 1; }
EXTRA=(); grep -q '^CADDY_GLOBAL_EXTRA=local_certs' "$ETC/deploy.env" && EXTRA=(-f "$RAIZ/infra/deploy/compose.teste.yaml")
COMPOSE=(docker compose --env-file "$ETC/deploy.env" -f "$RAIZ/infra/deploy/compose.yaml" "${EXTRA[@]}")

if [ "$ENSAIO" = 1 ]; then
  NOME="bopra_ensaio_$(date -u +%Y%m%d%H%M%S)"
  PG=("${COMPOSE[@]}" exec -T -e "ENSAIO=$NOME" postgres)
  # Nunca o banco de produção: o nome é sempre bopra_ensaio_*, e o script confere.
  "${PG[@]}" sh -c '[ "$ENSAIO" != "$POSTGRES_DB" ] && case "$ENSAIO" in bopra_ensaio_*) ;; *) exit 1;; esac' \
    || { echo "ERRO: nome de banco de ensaio inválido." >&2; exit 1; }
  # Espaço: o banco de ensaio ocupa mais ou menos o mesmo que o de produção.
  LIVRE_KB="$("${PG[@]}" sh -c 'df -Pk "$PGDATA" | awk "NR==2{print \$4}"')"
  USADO_KB="$("${PG[@]}" sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atqc "select pg_database_size(current_database())/1024"')"
  if [ "$LIVRE_KB" -lt $((USADO_KB * 2 + 262144)) ]; then
    echo "ERRO: pouco espaço para o ensaio (livre ${LIVRE_KB} KB, banco ${USADO_KB} KB). Libere disco e rode de novo." >&2; exit 1
  fi
  apagar() { "${PG[@]}" sh -c 'dropdb -U "$POSTGRES_USER" --if-exists --force "$ENSAIO"' >/dev/null 2>&1 || true; }
  trap apagar EXIT
  INICIO=$SECONDS
  "${PG[@]}" sh -c 'createdb -U "$POSTGRES_USER" "$ENSAIO"'
  "${PG[@]}" sh -c 'pg_restore -U "$POSTGRES_USER" -d "$ENSAIO" --no-owner --exit-on-error' < "$ARQUIVO"
  TEMPO=$((SECONDS - INICIO))
  # Mesmas tabelas que o banco atual e contas de verdade dentro do arquivo.
  CONSULTA="select (select count(*) from information_schema.tables where table_schema not in ('pg_catalog','information_schema')),
    case when to_regclass('auth.users') is null then -1 else (select count(*) from auth.users) end,
    case when to_regclass('public.organizations') is null then -1 else (select count(*) from public.organizations) end"
  ATUAL="$("${PG[@]}" sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -AtF" " -qc "$1"' _ "$CONSULTA")"
  RESTAURADO="$("${PG[@]}" sh -c 'psql -U "$POSTGRES_USER" -d "$ENSAIO" -AtF" " -qc "$1"' _ "$CONSULTA")"
  read -r TABELAS_ATUAL USUARIOS_ATUAL ORGS_ATUAL <<<"$ATUAL"
  read -r TABELAS USUARIOS ORGS <<<"$RESTAURADO"
  echo "Ensaio de restauração de $(basename "$ARQUIVO") em $NOME: ${TEMPO} s."
  echo "  Tabelas: $TABELAS no backup, $TABELAS_ATUAL no banco atual."
  echo "  Contas: $USUARIOS no backup, $USUARIOS_ATUAL no banco atual. Organizações: $ORGS no backup, $ORGS_ATUAL no banco atual."
  falhou=0
  [ "$USUARIOS" -ge 1 ] || { echo "ERRO: o backup restaurado não tem contas (auth.users)." >&2; falhou=1; }
  [ "$ORGS" -ge 1 ] || { echo "ERRO: o backup restaurado não tem organizações." >&2; falhou=1; }
  # Uma migração aplicada depois do backup muda a contagem de tabelas: só avisa.
  [ "$TABELAS" = "$TABELAS_ATUAL" ] || echo "Aviso: o número de tabelas difere do banco atual (houve atualização depois deste backup?)." >&2
  apagar; trap - EXIT
  echo "Banco de ensaio apagado; a produção não foi tocada."
  exit "$falhou"
fi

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

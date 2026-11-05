#!/usr/bin/env bash
# Diz ao CI que partes do repositório mudaram desde a base, uma linha
# `area=true|false` por área, no formato de $GITHUB_OUTPUT.
#
# O GitHub cobra por minuto de runner, e o macOS custa dez vezes o Linux:
# um PR que só mexe no site não precisa compilar o iOS nem o Android. Job
# pulado conta como aprovado nas verificações exigidas, então o filtro fica
# em cada job (`if:`), nunca no `paths:` do workflow, que deixaria a
# verificação exigida esperando para sempre.
#
# Sem base conhecida (workflow_dispatch, primeiro push, histórico reescrito)
# ou com mudança no próprio CI, tudo roda.
#
# Uso: ferramentas/mudancas-ci.sh <commit-base>
set -euo pipefail

declare -A AREAS=(
  [android]='^(android|core)/'
  [nucleo]='^core/'
  # O app iOS faz login contra o servidor local de api/ e lê fixtures de lá.
  # O SaniflowKit confere as tabelas de casos do núcleo, e o app empacota o
  # catálogo de legislação do portal.
  [ios]='^(ios|api)/|^core/src/test/resources/|^site/portal/dados/|^ferramentas/lojas\.mjs$'
  [api]='^api/'
  [banco]='^(api|infra)/|^ferramentas/testar-postgres-local\.py$'
  # O servidor local do e2e (e o do iOS, acima) põe os botões das lojas com ferramentas/lojas.mjs.
  [e2e]='^(site|api|tests)/|^e2e\.config\.ts$|^package(-lock)?\.json$|^ferramentas/lojas\.mjs$'
  [instalacao]='^(infra|api|site|tests-infra)/|^e2e\.infra\.config\.ts$|^package(-lock)?\.json$'
)

tudo() {
  for area in "${!AREAS[@]}"; do echo "$area=true"; done
}

base="${1:-}"
if [[ -z "$base" || "$base" =~ ^0+$ ]] || ! git cat-file -e "$base^{commit}" 2>/dev/null; then
  tudo
  exit 0
fi

arquivos="$(git diff --name-only "$base" HEAD)"
if grep -qE '^\.github/workflows/|^ferramentas/mudancas-ci\.sh$' <<<"$arquivos"; then
  tudo
  exit 0
fi

for area in "${!AREAS[@]}"; do
  if grep -qE "${AREAS[$area]}" <<<"$arquivos"; then echo "$area=true"; else echo "$area=false"; fi
done

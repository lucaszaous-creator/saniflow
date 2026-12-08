#!/usr/bin/env bash
# Homologação na mesma VPS da produção, sem colidir com ela
# (infra/homologacao/README.md). Rode como root, de um checkout próprio da
# homologação (ex.: ~/bopra-homolog), nunca do checkout da produção.
#
#   sudo infra/homologacao/homologacao.sh recriar  --dominio homolog.bopra.com.br
#   sudo infra/homologacao/homologacao.sh atualizar
#   sudo infra/homologacao/homologacao.sh conferir
#   sudo infra/homologacao/homologacao.sh desligar
#
# recriar    zera o banco da homologação, sobe a versão deste checkout do zero
#            e cria uma organização fictícia com o convite da gestora.
# atualizar  "só código": backup do banco da homologação, troca a aplicação e
#            aplica as migrações, mantendo os dados de teste.
# conferir   só lê: produção e homologação respondendo, bancos distintos.
# desligar   tira o subdomínio do Caddy da produção e para a homologação
#            (os dados ficam no volume; `recriar` começa do zero).
#
# Opções: --dominio (guardado na primeira vez), --conta email "Nome" "Empresa"
# (só no recriar; padrão: uma gestora fictícia), --plano essencial|profissional|rede
# (só no recriar; padrão rede, para caber todos os perfis; essencial = a
# avaliação de 14 dias de um cliente novo), --sem-build, --teste-local
# (ao lado do `instalar.sh --teste-local`, com homolog.bopra.localhost).
#
# O que nunca faz: reiniciar ou recriar um container da produção, tocar no
# banco da produção (só lê o identificador do cluster para provar que é outro),
# publicar porta para fora. O Caddy da produção recebe um bloco novo em
# /etc/bopra/caddy-extra e é recarregado (reload), nunca reiniciado.
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PROJETO=saniflow-homolog
BANCO=bopra_homolog
PORTA=5299

erro() { echo "ERRO: $*" >&2; exit 1; }
passo() { echo; echo "== $*"; }
valor() { [ -f "$2" ] && grep -E "^$1=" "$2" | head -1 | cut -d= -f2- || true; }
segredo() { openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 40; }

ACAO="${1:-}"; [ $# -gt 0 ] && shift
DOMINIO=""; TESTE_LOCAL=0; SEM_BUILD=0; PLANO=rede
CONTA_EMAIL="gestora@homologacao.invalid"; CONTA_NOME="Gestora Homologação"; CONTA_EMPRESA="ProActive Homologação"
while [ $# -gt 0 ]; do
  case "$1" in
    --dominio) DOMINIO="${2:-}"; shift 2 ;;
    --conta) CONTA_EMAIL="${2:-}"; CONTA_NOME="${3:-}"; CONTA_EMPRESA="${4:-}"; shift 4 ;;
    --plano) PLANO="${2:-}"; shift 2 ;;
    --sem-build) SEM_BUILD=1; shift ;;
    --teste-local) TESTE_LOCAL=1; shift ;;
    -h|--help) sed -n '2,27p' "$0"; exit 0 ;;
    *) erro "opção desconhecida: $1 (use --help)" ;;
  esac
done
case "$PLANO" in essencial|profissional|rede) ;; *) erro "plano inválido: $PLANO (essencial, profissional ou rede)." ;; esac
case "$ACAO" in recriar|atualizar|conferir|desligar) ;; *) erro "diga a ação: recriar, atualizar, conferir ou desligar (use --help)." ;; esac

# Trava: só mexe no que se chama *homolog. O nome do projeto vem do próprio
# compose (o Docker usa esse), o do banco do arquivo do PostgreSQL.
NOME_COMPOSE="$(sed -n 's/^name: *//p' "$RAIZ/infra/homologacao/compose.yaml" | head -1)"
[[ "$PROJETO" == *homolog && "$NOME_COMPOSE" == "$PROJETO" ]] || erro "o projeto do compose ('$NOME_COMPOSE') precisa ser $PROJETO. Recuso rodar."
[[ "$BANCO" == *homolog ]] || erro "o banco ('$BANCO') precisa terminar em homolog. Recuso rodar."
[ "$RAIZ" != "$(cd "${BOPRA_RAIZ_PRODUCAO:-/nao-informado}" 2>/dev/null && pwd || echo -)" ] || erro "este é o checkout da produção. Use um checkout próprio da homologação (ex.: ~/bopra-homolog)."

if [ "$TESTE_LOCAL" = 1 ]; then
  ETC_PROD="${BOPRA_ETC:-$RAIZ/tmp/teste-local/etc}"
  ETC="${BOPRA_HOMOLOG_ETC:-$RAIZ/tmp/teste-local/homolog-etc}"
  BACKUPS="${BOPRA_HOMOLOG_BACKUP_DIR:-$RAIZ/tmp/teste-local/homolog-backups}"
  DOMINIO="${DOMINIO:-homolog.bopra.localhost}"
else
  ETC_PROD="${BOPRA_ETC:-/etc/bopra}"
  ETC="${BOPRA_HOMOLOG_ETC:-/etc/bopra-homolog}"
  BACKUPS="${BOPRA_HOMOLOG_BACKUP_DIR:-/var/backups/bopra-homolog}"
  [ "$(id -u)" = 0 ] || erro "rode como root (sudo)."
fi
[ "$ETC" != "$ETC_PROD" ] || erro "a configuração da homologação não pode ficar em $ETC_PROD."
for programa in docker curl openssl; do command -v "$programa" >/dev/null || erro "falta o programa $programa."; done

# Produção: só o que é preciso para conferir e para o bloco do Caddy.
[ -f "$ETC_PROD/deploy.env" ] || erro "não achei $ETC_PROD/deploy.env: a produção precisa estar instalada (infra/deploy/instalar.sh)."
SITE="$(valor SITE_DOMAIN "$ETC_PROD/deploy.env")"; PORTAL="$(valor PORTAL_DOMAIN "$ETC_PROD/deploy.env")"; API="$(valor API_DOMAIN "$ETC_PROD/deploy.env")"
EXTRA_DIR="$(valor BOPRA_CADDY_EXTRA_DIR "$ETC_PROD/deploy.env")"
[ -n "$EXTRA_DIR" ] && [ -d "$EXTRA_DIR" ] || erro "a produção ainda não tem a pasta de blocos extras do Caddy. Atualize a produção (deploy da main) antes de ligar a homologação."
container_prod() { docker ps -q --filter "label=com.docker.compose.project=saniflow" --filter "label=com.docker.compose.service=$1" | head -1; }
PROXY="$(container_prod proxy)"
[ -n "$PROXY" ] || erro "o proxy da produção não está rodando."
docker exec "$PROXY" grep -q 'caddy-admin.sock' /etc/caddy/Caddyfile \
  && docker exec "$PROXY" grep -q 'import /etc/caddy/extra/' /etc/caddy/Caddyfile \
  || erro "o Caddy da produção ainda não aceita reload nem blocos extras. Atualize a produção (deploy da main) antes."
# O gateway da ponte da produção. Há versões do Docker que não informam o
# Gateway de uma sub-rede declarada sem ele; aí vale o primeiro endereço da
# sub-rede IPv4, que é o que o Docker dá à ponte.
IPAM="$(docker network inspect saniflow_front -f '{{range .IPAM.Config}}{{.Subnet}} {{.Gateway}}{{"\n"}}{{end}}' 2>/dev/null || true)"
[ -n "$IPAM" ] || erro "não achei a rede saniflow_front da produção."
GATEWAY="$(awk '$1 ~ /^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+\// { if ($2 != "") print $2; else { split($1, p, "[./]"); print p[1] "." p[2] "." p[3] "." p[4] + 1 }; exit }' <<<"$IPAM")"
[[ "$GATEWAY" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || erro "a rede saniflow_front não tem sub-rede IPv4 ($IPAM)."

# O domínio fica guardado depois da primeira vez.
mkdir -p "$ETC"; chmod 700 "$ETC"
DOMINIO="${DOMINIO:-$(valor DOMINIO "$ETC/homologacao.env")}"
[ -n "$DOMINIO" ] || erro "informe --dominio (ex.: homolog.bopra.com.br)."
[[ "$DOMINIO" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] || erro "domínio inválido: $DOMINIO"
for d in "$SITE" "$PORTAL" "$API" "www.$SITE"; do [ "$DOMINIO" != "$d" ] || erro "$DOMINIO é um endereço da produção."; done
echo "DOMINIO=$DOMINIO" > "$ETC/homologacao.env"

CURL=(curl --silent --show-error --max-time 15)
if [ "$TESTE_LOCAL" = 1 ]; then
  CURL+=(--insecure); for h in "$SITE" "$PORTAL" "$API" "$DOMINIO"; do CURL+=(--resolve "$h:443:127.0.0.1"); done
fi
codigo() { "${CURL[@]}" -o /dev/null -w '%{http_code}' "$1" 2>/dev/null || echo 000; }
retrato_producao() {
  # Endereços e quando cada container da produção subiu: depois tem de ser igual.
  echo "api $(codigo "https://$API/health") site $(codigo "https://$SITE/") portal $(codigo "https://$PORTAL/portal/")"
  for s in proxy api postgres; do id="$(container_prod "$s")"; echo "$s ${id:+$(docker inspect -f '{{.State.StartedAt}}' "$id")}"; done
}

COMPOSE=(docker compose -p "$PROJETO" --env-file "$ETC/compose.env" -f "$RAIZ/infra/homologacao/compose.yaml")
BORDA="$EXTRA_DIR/homologacao.caddy"
recarregar_borda() {
  docker exec "$PROXY" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>"$ETC/caddy-validate.log" || return 1
  docker exec "$PROXY" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile --address unix//config/caddy-admin.sock >/dev/null 2>"$ETC/caddy-reload.log"
}
# Troca o bloco com cópia antes; se o Caddy recusar, volta o anterior.
trocar_borda() {
  local novo="$1" copia=""
  mkdir -p "$ETC/borda-copias"
  if [ -f "$BORDA" ]; then copia="$ETC/borda-copias/homologacao.caddy.$(date -u +%Y%m%dT%H%M%SZ)"; cp -a "$BORDA" "$copia"; fi
  if [ -n "$novo" ]; then printf '%s\n' "$novo" > "$BORDA.tmp"; chmod 644 "$BORDA.tmp"; mv "$BORDA.tmp" "$BORDA"; else rm -f "$BORDA"; fi
  if ! recarregar_borda; then
    if [ -n "$copia" ]; then cp -a "$copia" "$BORDA"; else rm -f "$BORDA"; fi
    recarregar_borda || true
    erro "o Caddy da produção recusou a configuração; o bloco anterior voltou. Detalhes: $ETC/caddy-validate.log e $ETC/caddy-reload.log"
  fi
}

conferir() {
  local falhas=0
  ok_() { echo "  ok     $*"; }; falha_() { echo "  FALHA  $*"; falhas=$((falhas + 1)); }
  passo "Conferência"
  for u in "https://$API/health" "https://$SITE/" "https://$PORTAL/portal/"; do
    c="$(codigo "$u")"; [ "$c" = 200 ] && ok_ "produção $u ($c)" || falha_ "produção $u respondeu $c"
  done
  c="$(codigo "https://$DOMINIO/health")"; [ "$c" = 200 ] && ok_ "homologação https://$DOMINIO/health ($c)" || falha_ "homologação https://$DOMINIO/health respondeu $c (DNS do subdomínio apontando para a VPS? certificado emitido? logs: ${COMPOSE[*]} logs web api)"
  c="$(codigo "https://$DOMINIO/portal/")"; [ "$c" = 200 ] && ok_ "homologação https://$DOMINIO/portal/ ($c)" || falha_ "homologação https://$DOMINIO/portal/ respondeu $c"
  robots="$("${CURL[@]}" -D - -o /dev/null "https://$DOMINIO/portal/" 2>/dev/null | tr -d '\r' | grep -i '^x-robots-tag' || true)"
  [[ "$robots" == *noindex* ]] && ok_ "homologação fora dos buscadores (X-Robots-Tag noindex)" || falha_ "homologação sem X-Robots-Tag noindex"
  # Bancos distintos: o identificador do cluster (pg_control_system) e o nome.
  hid="$("${COMPOSE[@]}" exec -T postgres psql -U postgres -d "$BANCO" -tAc 'select system_identifier from pg_control_system()' 2>/dev/null | tr -d '[:space:]' || true)"
  pid="$(docker exec "$(container_prod postgres)" psql -U postgres -d bopra -tAc 'select system_identifier from pg_control_system()' 2>/dev/null | tr -d '[:space:]' || true)"
  if [ -n "$hid" ] && [ -n "$pid" ] && [ "$hid" != "$pid" ]; then ok_ "banco da homologação ($BANCO, cluster $hid) não é o da produção (cluster $pid)"
  else falha_ "não consegui provar que o banco da homologação é outro (homologação '$hid', produção '$pid')"; fi
  url="$(valor DATABASE_URL "$ETC/api.env")"
  [[ "$url" == *"@postgres:5432/$BANCO" ]] && ok_ "API da homologação aponta para $BANCO no PostgreSQL dela" || falha_ "DATABASE_URL da homologação inesperada"
  # Porta só na ponte interna, nunca em 0.0.0.0.
  publicadas="$(docker port "$PROJETO-web-1" 2>/dev/null || true)"
  if [ -n "$publicadas" ] && ! grep -qE '0\.0\.0\.0|\[::\]' <<<"$publicadas"; then ok_ "homologação publicada só em $publicadas"; else falha_ "portas da homologação: '${publicadas:-nenhuma}'"; fi
  mem="$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)"; uso="$(df -P / | awk 'NR==2{gsub("%","",$5); print $5}')"
  echo "  info   memória disponível ${mem} MB, disco em ${uso}%"
  echo; [ "$falhas" = 0 ] && echo "Conferência sem falhas." || { echo "$falhas falha(s)."; return 1; }
}

if [ "$ACAO" = conferir ]; then [ -f "$ETC/compose.env" ] || erro "a homologação ainda não foi criada."; conferir; exit $?; fi

ANTES="$(retrato_producao)"
echo "Produção antes: $(head -1 <<<"$ANTES")"
[[ "$(head -1 <<<"$ANTES")" == "api 200 site 200 portal 200" ]] || erro "a produção não está respondendo normalmente; não mexo em nada agora."

if [ "$ACAO" = desligar ]; then
  passo "Tirando $DOMINIO do Caddy da produção (reload)"
  trocar_borda ""
  [ -f "$ETC/compose.env" ] && "${COMPOSE[@]}" --profile tools down --remove-orphans
  DEPOIS="$(retrato_producao)"; [ "$ANTES" = "$DEPOIS" ] || erro "a produção mudou durante o desligamento: antes [$ANTES] depois [$DEPOIS]"
  echo "Homologação desligada; produção igual a antes. Os dados ficam no volume ${PROJETO}_postgres_data."
  exit 0
fi

passo "Memória e disco (a homologação divide a VPS com a produção)"
MEM_MIN="${BOPRA_HOMOLOG_MEM_MIN_MB:-900}"
mem="$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)"
livre="$(df -Pm / | awk 'NR==2{print $4}')"; uso="$(df -P / | awk 'NR==2{gsub("%","",$5); print $5}')"
echo "Memória disponível: ${mem} MB (mínimo ${MEM_MIN}). Disco: ${uso}% usado, ${livre} MB livres."
# Com a homologação já de pé (atualizar), a memória dela já está na conta.
if [ -z "$(docker ps -q --filter "label=com.docker.compose.project=$PROJETO" --filter label=com.docker.compose.service=api)" ]; then
  [ "$mem" -ge "$MEM_MIN" ] || erro "memória disponível abaixo de ${MEM_MIN} MB; subir a homologação apertaria a produção."
fi
[ "$livre" -ge 3072 ] && [ "$uso" -lt 85 ] || erro "pouco disco (${livre} MB livres, ${uso}% usado). Libere espaço antes."
docker image inspect bopra-proxy:2.11.7 >/dev/null 2>&1 || erro "falta a imagem bopra-proxy:2.11.7 da produção (o instalar.sh a constrói)."
# A sub-rede da homologação não pode estar em uso por outra rede.
outra="$(docker network ls -q | xargs -r docker network inspect -f '{{.Name}} {{range .IPAM.Config}}{{.Subnet}}{{end}}' | awk '$2=="172.31.51.0/24" && $1!="saniflow-homolog_front"{print $1}')"
[ -z "$outra" ] || erro "a sub-rede 172.31.51.0/24 já é da rede $outra."

passo "Configuração própria em $ETC"
SEGREDOS="$ETC/segredos.env"
if [ ! -f "$SEGREDOS" ]; then
  {
    echo "POSTGRES_PASSWORD=$(segredo)"
    for v in API AUTH DOCUMENT EVIDENCE BILLING; do echo "${v}_DATABASE_PASSWORD=$(segredo)"; done
    echo "MAIL_ENCRYPTION_KEY=$(openssl rand -base64 32)"
    echo "METRICS_TOKEN=$(segredo)"
    echo "CAIXA_SENHA=$(segredo | head -c 20)"
  } > "$SEGREDOS"
fi
# shellcheck disable=SC1090
set -a; . "$SEGREDOS"; set +a
# Senha da caixa de teste escolhida pela operação (segredo do workflow da
# homologação); sem ela, vale a gerada aqui na primeira vez.
if [ -n "${BOPRA_HOMOLOG_CAIXA_SENHA:-}" ] && [ "$BOPRA_HOMOLOG_CAIXA_SENHA" != "$CAIXA_SENHA" ]; then
  [ "${#BOPRA_HOMOLOG_CAIXA_SENHA}" -ge 12 ] || erro "a senha da caixa de teste precisa de pelo menos 12 caracteres."
  CAIXA_SENHA="$BOPRA_HOMOLOG_CAIXA_SENHA"
  sed -i '/^CAIXA_SENHA=/d' "$SEGREDOS"; printf 'CAIXA_SENHA=%s\n' "$CAIXA_SENHA" >> "$SEGREDOS"
  rm -f "$ETC/web.env"
fi
DB="postgres:5432/$BANCO"
cat > "$ETC/postgres.env" <<EOF
POSTGRES_DB=$BANCO
POSTGRES_USER=postgres
POSTGRES_PASSWORD=$POSTGRES_PASSWORD
POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256
EOF
[[ "$(valor POSTGRES_DB "$ETC/postgres.env")" == *homolog ]] || erro "POSTGRES_DB da homologação precisa terminar em homolog."
cat > "$ETC/operations.env" <<EOF
MIGRATION_DATABASE_URL=postgresql://postgres:$POSTGRES_PASSWORD@$DB
DATABASE_TLS=false
API_DATABASE_PASSWORD=$API_DATABASE_PASSWORD
AUTH_DATABASE_PASSWORD=$AUTH_DATABASE_PASSWORD
DOCUMENT_DATABASE_PASSWORD=$DOCUMENT_DATABASE_PASSWORD
EVIDENCE_DATABASE_PASSWORD=$EVIDENCE_DATABASE_PASSWORD
BILLING_DATABASE_PASSWORD=$BILLING_DATABASE_PASSWORD
AUTH_DATABASE_URL=postgresql://bopra_auth:$AUTH_DATABASE_PASSWORD@$DB
EOF
# E-mail só para a caixa de teste; sem Stripe (cobrança desligada).
cat > "$ETC/api.env" <<EOF
NODE_ENV=production
WEB_ORIGINS=https://$DOMINIO
SITE_ORIGIN=https://$DOMINIO
CONTATO_EMAIL=contato@homologacao.invalid
API_PUBLIC_URL=https://$DOMINIO
PASSWORD_RECOVERY_URL=https://$DOMINIO/portal/
COOKIE_SECURE=true
DATABASE_URL=postgresql://bopra_api:$API_DATABASE_PASSWORD@$DB
AUTH_DATABASE_URL=postgresql://bopra_auth:$AUTH_DATABASE_PASSWORD@$DB
DOCUMENT_DATABASE_URL=postgresql://saniflow_document_validator:$DOCUMENT_DATABASE_PASSWORD@$DB
EVIDENCE_DATABASE_URL=postgresql://saniflow_evidence_validator:$EVIDENCE_DATABASE_PASSWORD@$DB
DATABASE_TLS=false
SMTP_HOST=mailpit
SMTP_PORT=1025
SMTP_USER=homologacao
SMTP_PASSWORD=homologacao
SMTP_FROM=Bopra Homologação <nao-responda@homologacao.invalid>
MAIL_ENCRYPTION_KEY=$MAIL_ENCRYPTION_KEY
METRICS_TOKEN=$METRICS_TOKEN
NOTIFICACOES_INTERVALO_MS=15000
EOF
TLS_DIR="$ETC/tls"
if [ ! -f "$TLS_DIR/mailpit.pem" ]; then
  mkdir -p "$TLS_DIR"
  openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=Bopra homologação" -keyout "$TLS_DIR/ca-key.pem" -out "$TLS_DIR/ca.pem" 2>/dev/null
  openssl req -newkey rsa:2048 -nodes -subj "/CN=mailpit" -keyout "$TLS_DIR/mailpit-key.pem" -out "$TLS_DIR/mailpit.csr" 2>/dev/null
  printf 'subjectAltName=DNS:mailpit\n' > "$TLS_DIR/ext.cnf"
  openssl x509 -req -in "$TLS_DIR/mailpit.csr" -CA "$TLS_DIR/ca.pem" -CAkey "$TLS_DIR/ca-key.pem" -CAcreateserial -days 3650 -extfile "$TLS_DIR/ext.cnf" -out "$TLS_DIR/mailpit.pem" 2>/dev/null
  rm -f "$TLS_DIR/ca-key.pem" "$TLS_DIR/mailpit.csr"
  chmod 755 "$TLS_DIR"; chmod 644 "$TLS_DIR"/*.pem
fi
# Senha da caixa de teste: o hash vai para o Caddy; a senha fica em caixa.txt.
if [ ! -f "$ETC/web.env" ] || ! grep -q "^CAIXA_HASH=" "$ETC/web.env"; then
  hash="$(docker run --rm --network none bopra-proxy:2.11.7 caddy hash-password --plaintext "$CAIXA_SENHA")"
  printf "CAIXA_USUARIO=homologacao\nCAIXA_HASH='%s'\n" "$hash" > "$ETC/web.env"
fi
printf 'https://%s/caixa/\nusuário: homologacao\nsenha: %s\n' "$DOMINIO" "$CAIXA_SENHA" > "$ETC/caixa.txt"
SITE_DIR="$ETC/site"
cat > "$ETC/compose.env" <<EOF
HOMOLOG_API_ENV_FILE=$ETC/api.env
HOMOLOG_WEB_ENV_FILE=$ETC/web.env
HOMOLOG_POSTGRES_ENV_FILE=$ETC/postgres.env
HOMOLOG_OPERATIONS_ENV_FILE=$ETC/operations.env
HOMOLOG_TLS_DIR=$TLS_DIR
HOMOLOG_SITE_DIR=$SITE_DIR
HOMOLOG_BIND=$GATEWAY
HOMOLOG_PORTA=$PORTA
EOF
chmod 600 "$ETC"/*.env "$ETC/caixa.txt"
"${COMPOSE[@]}" --profile tools config --quiet

passo "Site da homologação em https://$DOMINIO (sem indexação)"
# O publicador só grava dentro de dist/ (deste checkout da homologação).
NOVO="$RAIZ/dist/homologacao-site"; rm -rf "$NOVO"
umask 022
if command -v node >/dev/null && node -e 'process.exit(Number(process.versions.node.split(".")[0])>=20?0:1)'; then
  (cd "$RAIZ" && node ferramentas/publicar-site.mjs --dominio "https://$DOMINIO" --contato contato@homologacao.invalid --destino dist/homologacao-site --aceitar-dados-da-empresa-pendentes)
else
  docker run --rm --network none -u "$(id -u):$(id -g)" -v "$RAIZ:/repo" -w /repo node:22-alpine \
    node ferramentas/publicar-site.mjs --dominio "https://$DOMINIO" --contato contato@homologacao.invalid --destino dist/homologacao-site --aceitar-dados-da-empresa-pendentes
fi
mkdir -p "$SITE_DIR"; find "$SITE_DIR" -mindepth 1 -delete; cp -a "$NOVO/." "$SITE_DIR/"; rm -rf "$NOVO"
chmod -R a+rX "$SITE_DIR"
umask 077

if [ "$SEM_BUILD" = 1 ]; then
  passo "Imagens já construídas (--sem-build)"
else
  passo "Imagens da homologação (API e operações; o proxy é o da produção)"
  "${COMPOSE[@]}" --profile tools build api operations
fi

if [ "$ACAO" = recriar ]; then
  passo "Zerando a homologação ($PROJETO, banco $BANCO)"
  "${COMPOSE[@]}" --profile tools down --volumes --remove-orphans
else
  passo "Backup do banco da homologação antes de trocar o código"
  if [ -n "$("${COMPOSE[@]}" ps -q postgres 2>/dev/null)" ]; then
    mkdir -p "$BACKUPS"; chmod 700 "$BACKUPS"
    arquivo="$BACKUPS/$BANCO-$(date -u +%Y%m%dT%H%M%SZ).dump"
    "${COMPOSE[@]}" exec -T postgres pg_dump -U postgres -d "$BANCO" -Fc > "$arquivo"
    [ -s "$arquivo" ] || erro "o backup saiu vazio: $arquivo"
    echo "Backup: $arquivo ($(du -h "$arquivo" | cut -f1))"
    ls -1t "$BACKUPS"/*.dump | tail -n +11 | xargs -r rm -f
  else
    echo "Sem banco da homologação rodando: nada a guardar (use recriar para começar)."
  fi
fi

passo "Banco e migrações da homologação"
"${COMPOSE[@]}" up -d --wait postgres
"${COMPOSE[@]}" --profile tools run --rm operations scripts/migrate-postgres.mjs
"${COMPOSE[@]}" --profile tools run --rm operations scripts/configure-database-roles.mjs

passo "API, caixa de teste e web da homologação"
"${COMPOSE[@]}" up -d --wait api mailpit
# Recria o web: o Caddyfile dele é arquivo montado (o mesmo motivo do instalar.sh).
"${COMPOSE[@]}" up -d --wait --force-recreate --no-deps web
# Pela ponte, como o Caddy da produção vai chegar.
for tentativa in $(seq 1 30); do [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://$GATEWAY:$PORTA/health" || true)" = 200 ] && break; sleep 2; done
[ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://$GATEWAY:$PORTA/health" || true)" = 200 ] || erro "o web da homologação não respondeu em $GATEWAY:$PORTA. Veja: ${COMPOSE[*]} logs web api"

passo "Subdomínio $DOMINIO no Caddy da produção (validate + reload, sem reiniciar)"
trocar_borda "# Gerado por infra/homologacao/homologacao.sh em $(date -u '+%d/%m/%Y %H:%M') UTC. Não edite à mão.
# Homologação: repassa para o web da pilha $PROJETO, publicado só em $GATEWAY:$PORTA.
$DOMINIO {
	header {
		-Server
		-Via
		Strict-Transport-Security \"max-age=31536000\"
		X-Robots-Tag \"noindex, nofollow\"
	}
	request_body {
		max_size 16MB
	}
	reverse_proxy $GATEWAY:$PORTA {
		transport http {
			keepalive 60s
		}
	}
}"
for tentativa in $(seq 1 30); do [ "$(codigo "https://$DOMINIO/health")" = 200 ] && break; sleep 2; done

if [ "$ACAO" = recriar ]; then
  passo "Organização fictícia: convite para $CONTA_EMAIL"
  SLUG="homolog-$(printf '%s' "$CONTA_EMPRESA" | iconv -f utf-8 -t ascii//TRANSLIT 2>/dev/null | tr 'A-Z' 'a-z' | tr -cs 'a-z0-9' '-' | sed 's/^-*//;s/-*$//' | head -c 30)"
  CONVITE="$(printf '{"email":"%s","nome":"%s","empresa":"%s","slug":"%s"}' "$CONTA_EMAIL" "$CONTA_NOME" "$CONTA_EMPRESA" "$SLUG" \
    | "${COMPOSE[@]}" --profile tools run --rm -T -e PASSWORD_RECOVERY_URL="https://$DOMINIO/portal/" -e MAIL_ENCRYPTION_KEY -e SMTP_HOST=mailpit -e "SMTP_FROM=Bopra Homologação <nao-responda@homologacao.invalid>" \
      operations scripts/provision-postgres.mjs | tail -n 1)"
  LINK="$(printf '%s' "$CONVITE" | sed -n 's/.*"link":"\([^"]*\)".*/\1/p')"
  [ -n "$LINK" ] || erro "o convite da organização fictícia não foi criado."
  printf '%s\n' "$LINK" > "$ETC/convite-gestora.txt"; chmod 600 "$ETC/convite-gestora.txt"
  ORG="$(printf '%s' "$CONVITE" | sed -n 's/.*"organizacaoId":"\([^"]*\)".*/\1/p')"
  if [ "$PLANO" != essencial ]; then
    # Assinatura simulada, só no banco da homologação: sem Stripe, o plano vem
    # de um price_id fictício ligado ao plano e de uma assinatura "active" longa.
    "${COMPOSE[@]}" exec -T postgres psql -v ON_ERROR_STOP=1 -U postgres -d "$BANCO" -q \
      -v org="$ORG" -v plano="$PLANO" -v preco="price_homologacao$PLANO" <<'SQL'
update app_private.plan_capacity set price_id = :'preco' where plan = :'plano';
insert into app_private.billing_accounts(organization_id, status, price_id, subscription_id, period_end)
values (:'org', 'active', :'preco', 'sub_homologacao' || replace(:'org', '-', ''), extract(epoch from now() + interval '10 years')::bigint)
on conflict (organization_id) do update set status = 'active', price_id = excluded.price_id,
  subscription_id = excluded.subscription_id, period_end = excluded.period_end, cancel_at_period_end = false;
SQL
    echo "Plano da organização fictícia: $PLANO (assinatura simulada, só na homologação)."
  else
    echo "Plano da organização fictícia: avaliação de 14 dias (limites do Essencial)."
  fi
  if [ "${BOPRA_HOMOLOG_SEM_LINK:-0}" = 1 ]; then
    echo "Convite da gestora ($CONTA_EMAIL) na caixa de teste: https://$DOMINIO/caixa/"
  else
    echo "Convite da gestora (uso único, 7 dias): $LINK"
  fi
fi

DEPOIS="$(retrato_producao)"
echo "Produção depois: $(head -1 <<<"$DEPOIS")"
[ "$ANTES" = "$DEPOIS" ] || erro "a produção mudou durante a homologação: antes [$ANTES] depois [$DEPOIS]"
echo "Produção igual a antes: mesmos códigos e nenhum container reiniciado."
conferir
echo
echo "Homologação em https://$DOMINIO/portal/ · caixa de e-mail: sudo cat $ETC/caixa.txt"

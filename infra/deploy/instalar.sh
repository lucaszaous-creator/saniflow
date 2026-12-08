#!/usr/bin/env bash
# Instala o Bopra numa VPS com Docker: PostgreSQL, API, Caddy (HTTPS automático)
# e o site publicado com o domínio real. Idempotente: rodar de novo atualiza
# imagens, aplica migrações novas e mantém os segredos já gerados.
#
# Uso na VPS (na raiz do repositório):
#   sudo infra/deploy/instalar.sh --dominio seudominio.com.br --email-operacao voce@seudominio.com.br \
#     --smtp-host smtp.provedor.com --smtp-usuario USUARIO --smtp-senha SENHA \
#     --smtp-remetente "Bopra <nao-responda@seudominio.com.br>"
#
# Endereços criados: https://DOMINIO (site), https://app.DOMINIO (portal) e
# https://api.DOMINIO (API dos aplicativos). Os três precisam apontar para o IP
# da VPS no DNS antes da instalação (registros A). https://www.DOMINIO só
# redireciona para o site; o certificado dele sai quando o registro do www existir.
#
# Primeira conta (a organização do cliente ou a sua, para testar):
#   infra/deploy/instalar.sh --dominio ... --criar-conta email@x.com "Nome" "Empresa"
# País e idioma da empresa (padrão: Brasil, em português; o idioma segue o país):
#   ... --criar-conta email@x.com "Nome" "Empresa" --pais CL [--idioma es]
# Países atendidos: api/src/paises.js. O país decide os serviços liberados e
# só a operação o altera; o idioma, cada pessoa troca no portal.
#
# Teste local completo (sem domínio, sem certificado público, SMTP de teste):
#   infra/deploy/instalar.sh --teste-local
# --sem-build reaproveita as imagens já construídas (útil para reaplicar configuração).
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DOMINIO=""; EMAIL_OPERACAO=""; TESTE_LOCAL=0
SMTP_HOST=""; SMTP_PORTA="587"; SMTP_USUARIO=""; SMTP_SENHA=""; SMTP_REMETENTE=""
CONTA_EMAIL=""; CONTA_NOME=""; CONTA_EMPRESA=""; CONTA_PAIS="BR"; CONTA_IDIOMA=""; SEM_BUILD=0

erro() { echo "ERRO: $*" >&2; exit 1; }
passo() { echo; echo "== $*"; }

while [ $# -gt 0 ]; do
  case "$1" in
    --dominio) DOMINIO="${2:-}"; shift 2 ;;
    --email-operacao) EMAIL_OPERACAO="${2:-}"; shift 2 ;;
    --smtp-host) SMTP_HOST="${2:-}"; shift 2 ;;
    --smtp-porta) SMTP_PORTA="${2:-}"; shift 2 ;;
    --smtp-usuario) SMTP_USUARIO="${2:-}"; shift 2 ;;
    --smtp-senha) SMTP_SENHA="${2:-}"; shift 2 ;;
    --smtp-remetente) SMTP_REMETENTE="${2:-}"; shift 2 ;;
    --criar-conta) CONTA_EMAIL="${2:-}"; CONTA_NOME="${3:-}"; CONTA_EMPRESA="${4:-}"; shift 4 ;;
    --pais) CONTA_PAIS="${2:-}"; shift 2 ;;
    --idioma) CONTA_IDIOMA="${2:-}"; shift 2 ;;
    --teste-local) TESTE_LOCAL=1; shift ;;
    --sem-build) SEM_BUILD=1; shift ;;
    -h|--help) sed -n '2,26p' "$0"; exit 0 ;;
    *) erro "opção desconhecida: $1 (use --help)" ;;
  esac
done

command -v docker >/dev/null || erro "instale o Docker (https://docs.docker.com/engine/install/)."
docker compose version >/dev/null 2>&1 || erro "instale o plugin docker compose."
command -v openssl >/dev/null || erro "instale o openssl."

if [ "$TESTE_LOCAL" = 1 ]; then
  DOMINIO="bopra.localhost"
  EMAIL_OPERACAO="${EMAIL_OPERACAO:-operacao@bopra.localhost}"
  ETC="${BOPRA_ETC:-$RAIZ/tmp/teste-local/etc}"
  SMTP_HOST="mailpit"; SMTP_PORTA="1025"; SMTP_USUARIO="teste"; SMTP_SENHA="teste-local"
  SMTP_REMETENTE="Bopra <nao-responda@bopra.localhost>"
else
  ETC="${BOPRA_ETC:-/etc/bopra}"
  [ -n "$DOMINIO" ] || erro "informe --dominio (ex.: bopra.com.br)."
  [[ "$DOMINIO" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] || erro "domínio inválido: $DOMINIO"
  [ -n "$EMAIL_OPERACAO" ] || erro "informe --email-operacao (avisos do certificado HTTPS)."
fi
SITE="$DOMINIO"; PORTAL="app.$DOMINIO"; API="api.$DOMINIO"

mkdir -p "$ETC"; chmod 700 "$ETC"
umask 077

segredo() { openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 40; }
# Lê um valor já gerado (para não trocar senhas de um banco existente).
valor() { [ -f "$2" ] && grep -E "^$1=" "$2" | head -1 | cut -d= -f2- || true; }

passo "Segredos em $ETC (gerados uma vez, reaproveitados nas próximas execuções)"
SEGREDOS="$ETC/segredos.env"
if [ ! -f "$SEGREDOS" ]; then
  {
    echo "POSTGRES_PASSWORD=$(segredo)"
    echo "API_DATABASE_PASSWORD=$(segredo)"
    echo "AUTH_DATABASE_PASSWORD=$(segredo)"
    echo "DOCUMENT_DATABASE_PASSWORD=$(segredo)"
    echo "EVIDENCE_DATABASE_PASSWORD=$(segredo)"
    echo "BILLING_DATABASE_PASSWORD=$(segredo)"
    echo "MAIL_ENCRYPTION_KEY=$(openssl rand -base64 32)"
    echo "METRICS_TOKEN=$(segredo)"
    echo "INDEXNOW_KEY=$(openssl rand -hex 16)"
  } > "$SEGREDOS"
  echo "Segredos novos gerados. Guarde uma cópia de $SEGREDOS fora da VPS."
else
  echo "Segredos existentes mantidos."
fi
# shellcheck disable=SC1090
set -a; . "$SEGREDOS"; set +a

# SMTP: valores novos substituem os anteriores; sem valores, mantém os anteriores.
SMTP_HOST="${SMTP_HOST:-$(valor SMTP_HOST "$ETC/api.env")}"
SMTP_PORTA="${SMTP_PORTA:-$(valor SMTP_PORT "$ETC/api.env")}"
SMTP_USUARIO="${SMTP_USUARIO:-$(valor SMTP_USER "$ETC/api.env")}"
SMTP_SENHA="${SMTP_SENHA:-$(valor SMTP_PASSWORD "$ETC/api.env")}"
SMTP_REMETENTE="${SMTP_REMETENTE:-$(valor SMTP_FROM "$ETC/api.env")}"
[ -n "$SMTP_HOST" ] && [ -n "$SMTP_REMETENTE" ] || erro "informe o SMTP (--smtp-host, --smtp-usuario, --smtp-senha, --smtp-remetente). Sem e-mail não há recuperação de senha nem avisos. Veja infra/deploy/README.md, seção E-mail."

DB="postgres:5432/bopra"
cat > "$ETC/postgres.env" <<EOF
POSTGRES_DB=bopra
POSTGRES_USER=postgres
POSTGRES_PASSWORD=$POSTGRES_PASSWORD
POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256
EOF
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

# Pagamento: preservado entre execuções; configurado por configurar-pagamento.sh.
PAGAMENTO="$ETC/pagamento.env"; [ -f "$PAGAMENTO" ] || : > "$PAGAMENTO"

cat > "$ETC/api.env" <<EOF
NODE_ENV=production
WEB_ORIGINS=https://$PORTAL
# "Solicitar acesso" da landing: a API aceita o site nesta rota e manda o pedido
# para o e-mail de contato (o mesmo que o publicar-site.mjs põe nas páginas).
SITE_ORIGIN=https://$SITE
CONTATO_EMAIL=contato@$SITE
API_PUBLIC_URL=https://$API
PASSWORD_RECOVERY_URL=https://$PORTAL/portal/
COOKIE_SECURE=true
DATABASE_URL=postgresql://bopra_api:$API_DATABASE_PASSWORD@$DB
AUTH_DATABASE_URL=postgresql://bopra_auth:$AUTH_DATABASE_PASSWORD@$DB
DOCUMENT_DATABASE_URL=postgresql://saniflow_document_validator:$DOCUMENT_DATABASE_PASSWORD@$DB
EVIDENCE_DATABASE_URL=postgresql://saniflow_evidence_validator:$EVIDENCE_DATABASE_PASSWORD@$DB
DATABASE_TLS=false
SMTP_HOST=$SMTP_HOST
SMTP_PORT=${SMTP_PORTA:-587}
SMTP_USER=$SMTP_USUARIO
SMTP_PASSWORD=$SMTP_SENHA
SMTP_FROM=$SMTP_REMETENTE
MAIL_ENCRYPTION_KEY=$MAIL_ENCRYPTION_KEY
METRICS_TOKEN=$METRICS_TOKEN
EOF
# No teste local os alertas rodam a cada 5 s (em produção, a cada minuto).
[ "$TESTE_LOCAL" = 1 ] && echo "NOTIFICACOES_INTERVALO_MS=5000" >> "$ETC/api.env"
cat "$PAGAMENTO" >> "$ETC/api.env"

SITE_DIR="$RAIZ/dist/site"
EXTRA=""; TLS_DIR=""
if [ "$TESTE_LOCAL" = 1 ]; then
  EXTRA="local_certs"
  TLS_DIR="$ETC/teste-tls"
  if [ ! -f "$TLS_DIR/ca.pem" ]; then
    mkdir -p "$TLS_DIR"
    openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=Bopra teste local" \
      -keyout "$TLS_DIR/ca-key.pem" -out "$TLS_DIR/ca.pem" 2>/dev/null
    openssl req -newkey rsa:2048 -nodes -subj "/CN=mailpit" -keyout "$TLS_DIR/mailpit-key.pem" \
      -out "$TLS_DIR/mailpit.csr" 2>/dev/null
    printf 'subjectAltName=DNS:mailpit\n' > "$TLS_DIR/ext.cnf"
    openssl x509 -req -in "$TLS_DIR/mailpit.csr" -CA "$TLS_DIR/ca.pem" -CAkey "$TLS_DIR/ca-key.pem" \
      -CAcreateserial -days 30 -extfile "$TLS_DIR/ext.cnf" -out "$TLS_DIR/mailpit.pem" 2>/dev/null
    chmod 644 "$TLS_DIR"/*.pem
  fi
fi

cat > "$ETC/deploy.env" <<EOF
ACME_EMAIL=$EMAIL_OPERACAO
API_DOMAIN=$API
PORTAL_DOMAIN=$PORTAL
SITE_DOMAIN=$SITE
APPLE_APP_ID=${APPLE_APP_ID:-}
CADDY_GLOBAL_EXTRA=$EXTRA
BOPRA_SITE_DIR=$SITE_DIR
SANIFLOW_API_ENV_FILE=$ETC/api.env
BOPRA_POSTGRES_ENV_FILE=$ETC/postgres.env
BOPRA_OPERATIONS_ENV_FILE=$ETC/operations.env
BOPRA_TESTE_TLS_DIR=$TLS_DIR
BOPRA_CADDY_EXTRA_DIR=$ETC/caddy-extra
EOF
chmod 600 "$ETC"/*.env
# Blocos extras do Caddy (o subdomínio da homologação, infra/homologacao/).
# Sem segredos: legíveis pelo proxy, gravados só pelo root.
mkdir -p "$ETC/caddy-extra"; chmod 755 "$ETC/caddy-extra"

COMPOSE=(docker compose --env-file "$ETC/deploy.env" -f "$RAIZ/infra/deploy/compose.yaml")
[ "$TESTE_LOCAL" = 1 ] && COMPOSE+=(-f "$RAIZ/infra/deploy/compose.teste.yaml")

passo "Site com o domínio $SITE (canônicas, sitemap, robots e Markdown para IAs)"
INDEXAR="--indexar --indexnow-chave $INDEXNOW_KEY"; [ "$TESTE_LOCAL" = 1 ] && INDEXAR=""
# Páginas legais: enquanto site/dados-da-empresa.json estiver incompleto, o
# site sai com os marcadores "[a preencher]" à vista e um aviso no log, para
# que nenhuma correção deixe de chegar à produção. A trava fica na cobrança:
# configurar-pagamento.sh recusa o modo real enquanto houver marcador
# publicado (docs/dados-da-empresa.md).
if [ "$TESTE_LOCAL" != 1 ]; then INDEXAR="$INDEXAR --aceitar-dados-da-empresa-pendentes"; fi
NOVO="$RAIZ/dist/site-novo"; rm -rf "$NOVO"
# O site é público: sai com permissão de leitura (os segredos acima seguem 600).
umask 022
if command -v node >/dev/null && node -e 'process.exit(Number(process.versions.node.split(".")[0])>=20?0:1)'; then
  (cd "$RAIZ" && node ferramentas/publicar-site.mjs --dominio "https://$SITE" --contato "contato@$SITE" --destino dist/site-novo $INDEXAR)
else
  docker run --rm -u "$(id -u):$(id -g)" -v "$RAIZ:/repo" -w /repo node:22-alpine \
    node ferramentas/publicar-site.mjs --dominio "https://$SITE" --contato "contato@$SITE" --destino dist/site-novo $INDEXAR
fi

# Troca o conteúdo mantendo a mesma pasta: o Caddy em execução segue montado nela.
mkdir -p "$SITE_DIR"; find "$SITE_DIR" -mindepth 1 -delete; cp -a "$NOVO/." "$SITE_DIR/"; rm -rf "$NOVO"
chmod -R a+rX "$SITE_DIR"
umask 077

passo "Configuração do Compose"
"${COMPOSE[@]}" config --quiet

passo "Imagens (API, proxy e operações)"
if [ "$SEM_BUILD" = 1 ]; then
  echo "Usando imagens já construídas (--sem-build)."
else
  "${COMPOSE[@]}" --profile tools build api proxy operations
fi

passo "Banco de dados"
"${COMPOSE[@]}" up -d --wait postgres
"${COMPOSE[@]}" --profile tools run --rm operations scripts/migrate-postgres.mjs
"${COMPOSE[@]}" --profile tools run --rm operations scripts/configure-database-roles.mjs
# Pagamento já configurado (reinstalação): religa os planos aos preços da Stripe.
MAPA="$(valor STRIPE_PRICE_MAP "$PAGAMENTO")"
if [ -n "$MAPA" ]; then
  "${COMPOSE[@]}" --profile tools run --rm -e "STRIPE_PRICE_MAP=$MAPA" operations scripts/sincronizar-precos-planos.mjs
fi

passo "API e proxy"
if [ "$TESTE_LOCAL" = 1 ]; then "${COMPOSE[@]}" up -d mailpit; fi
"${COMPOSE[@]}" up -d --wait api proxy
# O Caddyfile é montado como arquivo único: o `git pull` grava um arquivo novo e o
# container continua vendo o antigo, e o `up -d` não recria o proxy quando a imagem
# não mudou. Recriar o proxy faz cada deploy valer com o Caddyfile do repositório.
"${COMPOSE[@]}" up -d --wait --force-recreate --no-deps proxy

passo "Conferência pelo HTTPS"
CURL=(curl --silent --show-error --fail --max-time 15)
if [ "$TESTE_LOCAL" = 1 ]; then
  CURL+=(--insecure --resolve "$API:443:127.0.0.1" --resolve "$PORTAL:443:127.0.0.1" --resolve "$SITE:443:127.0.0.1" --resolve "www.$SITE:443:127.0.0.1")
fi
for tentativa in $(seq 1 30); do
  "${CURL[@]}" "https://$API/health" >/dev/null 2>&1 && break
  sleep 2
done
# Lê a resposta inteira antes de conferir: `curl | grep -q` falha com pipefail.
contem() { local corpo; corpo="$("${CURL[@]}" "$1")" || return 1; [[ "$corpo" == *"$2"* ]]; }
contem "https://$API/health" '"ok"' || erro "a API não respondeu em https://$API/health"
"${CURL[@]}" -o /dev/null "https://$API/ready" || erro "a API não ficou pronta (https://$API/ready). Veja: ${COMPOSE[*]} logs api"
contem "https://$SITE/" "<html" || erro "o site não respondeu em https://$SITE/"
contem "https://$PORTAL/portal/" "<html" || erro "o portal não respondeu em https://$PORTAL/portal/"
echo "Site, portal e API respondendo pelo HTTPS."
# www: só avisa. O registro A/AAAA do www é manual; sem ele o Caddy não emite o
# certificado e o endereço não abre (infra/deploy/README.md).
CURL_WWW=(); for arg in "${CURL[@]}"; do [ "$arg" = --fail ] || CURL_WWW+=("$arg"); done
WWW_DESTINO="$("${CURL_WWW[@]}" -o /dev/null -w '%{http_code} %{redirect_url}' "https://www.$SITE/" 2>/dev/null || true)"
if [ "$WWW_DESTINO" = "308 https://$SITE/" ]; then echo "www.$SITE redireciona para https://$SITE/."
else echo "Aviso: https://www.$SITE/ ainda não redireciona (crie o registro A/AAAA do www no DNS)." >&2; fi

if [ "$TESTE_LOCAL" != 1 ] && [ -d /etc/cron.d ]; then
  passo "Backup diário às 03:17 (/etc/cron.d/bopra-backup, arquivos em /var/backups/bopra)"
  printf 'SHELL=/bin/bash\n17 3 * * * root BOPRA_ETC=%s %s/infra/deploy/backup.sh >> /var/log/bopra-backup.log 2>&1\n' "$ETC" "$RAIZ" > /etc/cron.d/bopra-backup
  chmod 644 /etc/cron.d/bopra-backup
  passo "Registros de acesso guardados por 6 meses, todo dia às 00:23 (/etc/cron.d/bopra-registros, arquivos em /var/log/bopra/acessos)"
  printf 'SHELL=/bin/bash\n23 0 * * * root BOPRA_ETC=%s %s/infra/deploy/guardar-registros.sh >> /var/log/bopra-registros.log 2>&1\n' "$ETC" "$RAIZ" > /etc/cron.d/bopra-registros
  chmod 644 /etc/cron.d/bopra-registros
fi

if [ -n "$CONTA_EMAIL" ]; then
  # Cadastro só por convite (02/11/2026): a organização nasce com a avaliação
  # de 14 dias e um convite de uso único, válido por 7 dias, para a primeira
  # responsável técnica. Ninguém define senha aqui: a pessoa abre o link e
  # escolhe a dela. Com SMTP, o convite também vai para a fila de e-mail.
  passo "Primeira conta: convite para $CONTA_EMAIL (país $CONTA_PAIS)"
  SLUG="$(printf '%s' "$CONTA_EMPRESA" | iconv -f utf-8 -t ascii//TRANSLIT 2>/dev/null | tr 'A-Z' 'a-z' | tr -cs 'a-z0-9' '-' | sed 's/^-*//;s/-*$//' | head -c 40)"
  CONVITE="$(printf '{"email":"%s","nome":"%s","empresa":"%s","slug":"%s","pais":"%s","idioma":"%s"}' \
    "$CONTA_EMAIL" "$CONTA_NOME" "$CONTA_EMPRESA" "${SLUG:-empresa}" "$CONTA_PAIS" "$CONTA_IDIOMA" \
    | PASSWORD_RECOVERY_URL="https://$PORTAL/portal/" MAIL_ENCRYPTION_KEY="$MAIL_ENCRYPTION_KEY" SMTP_HOST="$SMTP_HOST" SMTP_FROM="$SMTP_REMETENTE" \
      "${COMPOSE[@]}" --profile tools run --rm -T -e PASSWORD_RECOVERY_URL -e MAIL_ENCRYPTION_KEY -e SMTP_HOST -e SMTP_FROM \
      operations scripts/provision-postgres.mjs | tail -n 1)"
  LINK_CONVITE="$(printf '%s' "$CONVITE" | sed -n 's/.*"link":"\([^"]*\)".*/\1/p')"
  [ -n "$LINK_CONVITE" ] || { echo "O convite da primeira conta não foi criado." >&2; exit 1; }
  echo "Organização criada. Convite da primeira responsável técnica (vale 7 dias, uso único):"
  echo "  $LINK_CONVITE"
  echo "O mesmo link vai por e-mail para $CONTA_EMAIL. Abra, escolha a senha e o portal já entra."
  # Só no teste local: o instalador aceita o convite pela API, como a pessoa faria
  # na página, e o e2e da infra lê a conta daqui (tests-infra/).
  if [ "$TESTE_LOCAL" = 1 ]; then
    SENHA_CONTA="$(segredo | head -c 16)@Bp7"
    "${CURL[@]}" -o /dev/null -X POST -H "Origin: https://$PORTAL" -H 'Content-Type: application/json' \
      --data "{\"token\":\"${LINK_CONVITE#*#convite=}\",\"senha\":\"$SENHA_CONTA\"}" "https://$PORTAL/v1/web/convites/aceitar"
    printf '{"email":"%s","senha":"%s","empresa":"%s"}\n' "$CONTA_EMAIL" "$SENHA_CONTA" "$CONTA_EMPRESA" > "$ETC/conta-teste.json"
  fi
fi

cat <<EOF

Pronto.
  Site:    https://$SITE
  Portal:  https://$PORTAL/portal/
  API:     https://$API
Próximos passos:
  1. Pagamentos: infra/deploy/configurar-pagamento.sh (pede a chave restrita rk_live_...; --teste para ensaiar). Roteiro: docs/stripe-producao.md.
  2. Buscadores: depois que o site abrir, rode
     docker run --rm -v "$RAIZ:/repo" -w /repo node:22-alpine node ferramentas/avisar-buscadores.mjs --chave \$INDEXNOW_KEY
     (a chave está em $SEGREDOS) e cadastre o domínio no Google Search Console e no Bing Webmaster Tools.
  3. Backup: já agendado todo dia às 03:17. Copie /var/backups/bopra e $SEGREDOS para fora da VPS.
EOF

#!/usr/bin/env bash
# Liga os pagamentos da Stripe numa instalação feita por instalar.sh, num passo
# só (docs/stripe-producao.md). Pede só a chave e cria ou reaproveita, na sua
# conta Stripe: os três planos mensais (Essencial R$ 99, Profissional R$ 249 e
# Rede R$ 599, com opção em dólar), o webhook para
# https://api.SEU-DOMINIO/v1/stripe/webhook com os eventos que a API trata e o
# portal do cliente (troca de plano, cancelamento no fim do período, faturas e
# cartão). Depois liga os planos aos preços no banco e reinicia a API.
#
#   sudo infra/deploy/configurar-pagamento.sh           # produção: chave restrita rk_live_...
#   sudo infra/deploy/configurar-pagamento.sh --teste   # ensaio: chave de teste (sk_test_/rk_test_)
#   printf '%s\n' rk_live_... | sudo infra/deploy/configurar-pagamento.sh
#
# Produção só aceita chave restrita de produção, e só depois que as páginas
# legais publicadas tiverem os dados da empresa (docs/dados-da-empresa.md).
# A chave e o segredo do webhook nunca aparecem na tela: vão para
# /etc/bopra/pagamento.env (permissão 600).
#
# Rodar de novo é seguro: reaproveita produtos, preços, webhook (e o segredo
# dele) e portal, e só cria o que falta.
set -euo pipefail
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ETC="${BOPRA_ETC:-/etc/bopra}"
erro() { echo "ERRO: $*" >&2; exit 1; }
TESTE=0
while [ $# -gt 0 ]; do
  case "$1" in
    --teste) TESTE=1; shift ;;
    -h|--help) sed -n '2,21p' "$0"; exit 0 ;;
    *) erro "opção desconhecida: $1 (use --help)" ;;
  esac
done
[ -f "$ETC/deploy.env" ] || erro "rode primeiro infra/deploy/instalar.sh (não achei $ETC/deploy.env)."
umask 077
valor() { [ -f "$2" ] && grep -E "^$1=" "$2" | head -1 | cut -d= -f2- || true; }
DOMINIO="$(valor SITE_DOMAIN "$ETC/deploy.env")"
BILLING="$(valor BILLING_DATABASE_PASSWORD "$ETC/segredos.env")"

# Cobrança real só com as páginas legais completas: o site publicado não pode
# ter sobrado com "[a preencher: ...]" (instalar.sh com o arquivo de liberação).
if [ "$TESTE" = 0 ]; then
  SITE_DIR="$(valor BOPRA_SITE_DIR "$ETC/deploy.env")"
  for pagina in termos.html privacidade.html; do
    if [ -f "$SITE_DIR/$pagina" ] && grep -q 'data-empresa="[a-z_]*">\[a preencher' "$SITE_DIR/$pagina"; then
      erro "as páginas legais publicadas ainda têm dados da empresa a preencher ($SITE_DIR/$pagina). Preencha site/dados-da-empresa.json (docs/dados-da-empresa.md), rode o instalar.sh e volte aqui."
    fi
  done
fi

if [ -t 0 ]; then
  if [ "$TESTE" = 1 ]; then rotulo="Chave de TESTE da Stripe (sk_test_... ou rk_test_...)"; else rotulo="Chave restrita de PRODUÇÃO da Stripe (rk_live_...)"; fi
  read -r -s -p "$rotulo: " CHAVE; echo
else
  read -r CHAVE
fi
[[ "$CHAVE" =~ ^[sr]k_(test|live)_[A-Za-z0-9]+$ ]] || erro "chave inválida."
# Confere o modo antes de falar com a Stripe (o script Node confere de novo).
if [ "$TESTE" = 1 ] && [[ "$CHAVE" == *_live_* ]]; then erro "--teste com chave de produção. Para cobrar de verdade, rode sem --teste."; fi
if [ "$TESTE" = 0 ] && [[ "$CHAVE" == *_test_* ]]; then erro "chave de teste sem --teste. Para ensaiar, rode com --teste."; fi
if [ "$TESTE" = 0 ] && [[ "$CHAVE" != rk_live_* ]]; then erro "em produção use a chave restrita (rk_live_...), com as permissões de docs/stripe-producao.md."; fi

EXTRA=()
[ -f "$RAIZ/infra/deploy/compose.teste.yaml" ] && grep -q '^CADDY_GLOBAL_EXTRA=local_certs' "$ETC/deploy.env" && EXTRA=(-f "$RAIZ/infra/deploy/compose.teste.yaml")
COMPOSE=(docker compose --env-file "$ETC/deploy.env" -f "$RAIZ/infra/deploy/compose.yaml" "${EXTRA[@]}")
# O script só fala com a Stripe (não usa o banco): roda com a imagem de
# operações fora da rede interna do banco, que não tem saída para a internet.
REDE=(); TESTE_ENV=(); MODO=()
[ "$TESTE" = 1 ] && MODO=(--teste)
[ -n "${STRIPE_API_BASE:-}" ] && TESTE_ENV=(-e "STRIPE_API_BASE=$STRIPE_API_BASE" -e "STRIPE_WEBHOOK_SECRET_TESTE=${STRIPE_WEBHOOK_SECRET_TESTE:-}")
[ -n "${STRIPE_TESTE_REDE:-}" ] && REDE=(--network "$STRIPE_TESTE_REDE")
# O webhook da última configuração vai junto, pela entrada, para ser mantido
# com o mesmo segredo quando ainda existe na conta.
ANTERIOR_ID="$(valor STRIPE_WEBHOOK_ENDPOINT_ID "$ETC/pagamento.env")"
ANTERIOR_SEGREDO="$(valor STRIPE_WEBHOOK_SECRET "$ETC/pagamento.env")"
echo "Configurando a Stripe para $DOMINIO ($([ "$TESTE" = 1 ] && echo teste || echo PRODUÇÃO))..."
printf '%s\nSTRIPE_WEBHOOK_ENDPOINT_ID=%s\nSTRIPE_WEBHOOK_SECRET=%s\n' "$CHAVE" "$ANTERIOR_ID" "$ANTERIOR_SEGREDO" \
  | docker run --rm -i --read-only --cap-drop ALL --security-opt no-new-privileges:true "${REDE[@]}" \
    -e "DOMINIO=$DOMINIO" -e "BILLING_DATABASE_PASSWORD=$BILLING" "${TESTE_ENV[@]}" \
    saniflow-operations scripts/configurar-stripe.mjs "${MODO[@]}" > "$ETC/pagamento.env.novo" \
  || { rm -f "$ETC/pagamento.env.novo"; erro "a configuração da Stripe não terminou (mensagem acima). Nada foi trocado na instalação."; }
grep -q '^STRIPE_PRICE_MAP=' "$ETC/pagamento.env.novo" || { rm -f "$ETC/pagamento.env.novo"; erro "a Stripe não devolveu a configuração esperada."; }
mv "$ETC/pagamento.env.novo" "$ETC/pagamento.env"
# api.env = configuração sem Stripe + pagamento.env (o instalador faz o mesmo).
grep -v '^STRIPE_' "$ETC/api.env" > "$ETC/api.env.novo"; cat "$ETC/pagamento.env" >> "$ETC/api.env.novo"; mv "$ETC/api.env.novo" "$ETC/api.env"
chmod 600 "$ETC"/*.env
# Liga cada plano ao seu preço na Stripe (app_private.plan_capacity.price_id);
# sem isso toda organização ficaria com o limite do Essencial. Só o price_id muda.
MAPA="$(valor STRIPE_PRICE_MAP "$ETC/pagamento.env")"
"${COMPOSE[@]}" --profile tools run --rm -e "STRIPE_PRICE_MAP=$MAPA" operations scripts/sincronizar-precos-planos.mjs
"${COMPOSE[@]}" up -d --wait --force-recreate api
echo "Pagamentos ligados. Webhook: https://api.$DOMINIO/v1/stripe/webhook"
if [ "$TESTE" = 1 ]; then
  echo "Modo TESTE: nenhuma cobrança é real. Para cobrar de verdade, siga docs/stripe-producao.md."
else
  echo "Modo PRODUÇÃO. Faça a compra real de conferência e o reembolso (docs/stripe-producao.md, passo 7)."
fi

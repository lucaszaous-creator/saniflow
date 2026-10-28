#!/usr/bin/env bash
# Liga os pagamentos da Stripe numa instalação feita por instalar.sh.
# Pede só a chave secreta (Painel da Stripe > Desenvolvedores > Chaves de API) e
# cria, na sua conta Stripe: os três planos (Essencial, Profissional e Rede, em
# reais com opção em dólar), o webhook apontado para https://api.SEU-DOMINIO e o
# portal do cliente. Depois reinicia a API com a configuração nova.
#
#   sudo infra/deploy/configurar-pagamento.sh            # pede a chave sem mostrar
#   echo sk_live_... | sudo infra/deploy/configurar-pagamento.sh
#
# Rodar de novo é seguro: reaproveita produtos, preços e portal e troca o webhook.
set -euo pipefail
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ETC="${BOPRA_ETC:-/etc/bopra}"
erro() { echo "ERRO: $*" >&2; exit 1; }
[ -f "$ETC/deploy.env" ] || erro "rode primeiro infra/deploy/instalar.sh (não achei $ETC/deploy.env)."
umask 077
DOMINIO="$(grep -E '^SITE_DOMAIN=' "$ETC/deploy.env" | cut -d= -f2-)"
BILLING="$(grep -E '^BILLING_DATABASE_PASSWORD=' "$ETC/segredos.env" | cut -d= -f2-)"
if [ -t 0 ]; then
  read -r -s -p "Chave secreta da Stripe (sk_live_... ou sk_test_...): " CHAVE; echo
else
  read -r CHAVE
fi
[[ "$CHAVE" =~ ^[sr]k_(test|live)_[A-Za-z0-9]+$ ]] || erro "chave inválida."
EXTRA=()
[ -f "$RAIZ/infra/deploy/compose.teste.yaml" ] && grep -q '^CADDY_GLOBAL_EXTRA=local_certs' "$ETC/deploy.env" && EXTRA=(-f "$RAIZ/infra/deploy/compose.teste.yaml")
COMPOSE=(docker compose --env-file "$ETC/deploy.env" -f "$RAIZ/infra/deploy/compose.yaml" "${EXTRA[@]}")
# O script só fala com a Stripe (não usa o banco): roda com a imagem de
# operações fora da rede interna do banco, que não tem saída para a internet.
REDE=(); TESTE_ENV=()
[ -n "${STRIPE_API_BASE:-}" ] && TESTE_ENV=(-e "STRIPE_API_BASE=$STRIPE_API_BASE" -e "STRIPE_WEBHOOK_SECRET_TESTE=${STRIPE_WEBHOOK_SECRET_TESTE:-}")
[ -n "${STRIPE_TESTE_REDE:-}" ] && REDE=(--network "$STRIPE_TESTE_REDE")
echo "Configurando a Stripe para $DOMINIO..."
printf '%s' "$CHAVE" | docker run --rm -i --read-only --cap-drop ALL --security-opt no-new-privileges:true "${REDE[@]}" \
  -e "DOMINIO=$DOMINIO" -e "BILLING_DATABASE_PASSWORD=$BILLING" "${TESTE_ENV[@]}" \
  saniflow-operations scripts/configurar-stripe.mjs > "$ETC/pagamento.env.novo"
grep -q '^STRIPE_PRICE_MAP=' "$ETC/pagamento.env.novo" || erro "a Stripe não devolveu a configuração esperada."
mv "$ETC/pagamento.env.novo" "$ETC/pagamento.env"
# api.env = configuração sem Stripe + pagamento.env (o instalador faz o mesmo).
grep -v '^STRIPE_' "$ETC/api.env" > "$ETC/api.env.novo"; cat "$ETC/pagamento.env" >> "$ETC/api.env.novo"; mv "$ETC/api.env.novo" "$ETC/api.env"
chmod 600 "$ETC"/*.env
# Liga cada plano ao seu preço na Stripe (app_private.plan_capacity.price_id);
# sem isso toda organização ficaria com o limite do Essencial. Só o price_id muda.
MAPA="$(grep -E '^STRIPE_PRICE_MAP=' "$ETC/pagamento.env" | cut -d= -f2-)"
"${COMPOSE[@]}" --profile tools run --rm -e "STRIPE_PRICE_MAP=$MAPA" operations scripts/sincronizar-precos-planos.mjs
"${COMPOSE[@]}" up -d --wait --force-recreate api
echo "Pagamentos ligados. Webhook: https://api.$DOMINIO/v1/stripe/webhook"
grep -q '_live_' "$ETC/pagamento.env" || echo "Atenção: chave de TESTE. Para cobrar de verdade, rode de novo com a chave sk_live_."

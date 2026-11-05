#!/usr/bin/env bash
# Conferência da produção, para rodar na VPS quando quiser (ou toda semana):
# serviços de pé, HTTPS com certificado válido, API respondendo, backups
# recentes e um ensaio de restauração do backup mais novo num banco
# descartável. Só lê: não reinicia nada, não muda configuração e não toca no
# banco de produção (o ensaio é o `restaurar.sh --ensaio`).
#
#   sudo infra/deploy/conferir-producao.sh               # tudo
#   sudo infra/deploy/conferir-producao.sh --sem-ensaio  # sem a restauração de ensaio
#
# Saída: uma linha por item ("ok", "aviso" ou "FALHA") e, no fim, o total.
# Termina com 1 se algum item falhou. docs/lancamento-na-vps.md, seção 10.
#
# Ajustes (variáveis de ambiente):
#   BOPRA_ETC               padrão /etc/bopra
#   BOPRA_BACKUP_DIR        padrão /var/backups/bopra
#   BOPRA_BACKUP_MAX_HORAS  idade máxima do backup mais novo (padrão 26: diário às 03:17 com folga)
#   BOPRA_CERT_MIN_DIAS     validade mínima do certificado (padrão 14; a renovação começa com 30)
set -uo pipefail
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ETC="${BOPRA_ETC:-/etc/bopra}"
BACKUPS="${BOPRA_BACKUP_DIR:-/var/backups/bopra}"
MAX_HORAS="${BOPRA_BACKUP_MAX_HORAS:-26}"
CERT_MIN_DIAS="${BOPRA_CERT_MIN_DIAS:-14}"
ENSAIO=1
while [ $# -gt 0 ]; do
  case "$1" in
    --sem-ensaio) ENSAIO=0; shift ;;
    -h|--help) sed -n '2,19p' "$0"; exit 0 ;;
    *) echo "ERRO: opção desconhecida: $1 (use --help)" >&2; exit 2 ;;
  esac
done

FALHAS=0; AVISOS=0
ok() { echo "  ok     $*"; }
aviso() { echo "  aviso  $*"; AVISOS=$((AVISOS + 1)); }
falha() { echo "  FALHA  $*"; FALHAS=$((FALHAS + 1)); }
secao() { echo; echo "== $*"; }
valor() { [ -f "$2" ] && grep -E "^$1=" "$2" | head -1 | cut -d= -f2- || true; }

[ -f "$ETC/deploy.env" ] || { echo "ERRO: não achei $ETC/deploy.env. Rode como root na VPS (sudo) ou informe BOPRA_ETC." >&2; exit 2; }
for programa in docker curl openssl; do
  command -v "$programa" >/dev/null || { echo "ERRO: falta o programa $programa." >&2; exit 2; }
done
SITE="$(valor SITE_DOMAIN "$ETC/deploy.env")"; PORTAL="$(valor PORTAL_DOMAIN "$ETC/deploy.env")"; API="$(valor API_DOMAIN "$ETC/deploy.env")"
TESTE_LOCAL=0; grep -q '^CADDY_GLOBAL_EXTRA=local_certs' "$ETC/deploy.env" && TESTE_LOCAL=1
COMPOSE=(docker compose --env-file "$ETC/deploy.env" -f "$RAIZ/infra/deploy/compose.yaml")
[ "$TESTE_LOCAL" = 1 ] && COMPOSE+=(-f "$RAIZ/infra/deploy/compose.teste.yaml")
CURL=(curl --silent --show-error --max-time 15)
# Teste local: certificados da CA interna do Caddy e nomes *.localhost na própria máquina.
[ "$TESTE_LOCAL" = 1 ] && CURL+=(--insecure --resolve "$API:443:127.0.0.1" --resolve "$PORTAL:443:127.0.0.1" --resolve "$SITE:443:127.0.0.1")
echo "Conferência da produção de $SITE em $(date -u '+%d/%m/%Y %H:%M') UTC$([ "$TESTE_LOCAL" = 1 ] && echo ' (teste local)')"

secao "1. Serviços"
for servico in postgres api proxy; do
  id="$("${COMPOSE[@]}" ps -q "$servico" 2>/dev/null | head -1)"
  if [ -z "$id" ]; then falha "$servico não está rodando (${COMPOSE[*]} up -d)"; continue; fi
  read -r estado saude reinicios <<<"$(docker inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}-{{end}} {{.RestartCount}}' "$id")"
  if [ "$estado" != running ]; then falha "$servico: $estado"
  elif [ "$saude" != - ] && [ "$saude" != healthy ]; then falha "$servico: rodando, saúde $saude"
  else ok "$servico rodando$([ "$saude" = healthy ] && echo ', saudável')"; fi
  [ "${reinicios:-0}" -gt 0 ] && aviso "$servico reiniciou $reinicios vez(es) desde que subiu (veja: ${COMPOSE[*]} logs --tail 100 $servico)"
done
uso="$(df -P / | awk 'NR==2{gsub("%","",$5); print $5}')"
if [ "${uso:-0}" -ge 95 ]; then falha "disco em ${uso}%"; elif [ "${uso:-0}" -ge 85 ]; then aviso "disco em ${uso}%"; else ok "disco em ${uso}%"; fi

secao "2. HTTPS e certificados"
agora="$(date -u +%s)"
for host in "$SITE" "$PORTAL" "$API"; do
  alvo="$host"; [ "$TESTE_LOCAL" = 1 ] && alvo=127.0.0.1
  certificado="$(openssl s_client -connect "$alvo:443" -servername "$host" -verify_hostname "$host" </dev/null 2>/dev/null)"
  fim="$(printf '%s' "$certificado" | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)"
  if [ -z "$fim" ]; then falha "$host: sem certificado na porta 443"; continue; fi
  dias=$(( ($(date -u -d "$fim" +%s) - agora) / 86400 ))
  verificado="$(printf '%s' "$certificado" | grep -c 'Verify return code: 0 (ok)')"
  if [ "$TESTE_LOCAL" = 1 ]; then
    # A CA interna emite certificados de horas: aqui só não pode estar vencido.
    if [ "$(date -u -d "$fim" +%s)" -le "$agora" ]; then falha "$host: certificado vencido ($fim)"; else ok "$host: certificado interno válido até $fim"; fi
  elif [ "$verificado" -lt 1 ]; then falha "$host: certificado não confere com o nome ou a cadeia (openssl s_client -connect $host:443 -servername $host)"
  elif [ "$dias" -lt "$CERT_MIN_DIAS" ]; then falha "$host: certificado vence em $dias dias ($fim); a renovação automática do Caddy não está funcionando (logs do proxy)"
  elif [ "$dias" -lt 25 ]; then aviso "$host: certificado vence em $dias dias ($fim); o Caddy renova a partir de 30, confira os logs do proxy"
  else ok "$host: certificado válido por mais $dias dias"; fi
done
corpo="$("${CURL[@]}" "https://$API/health" 2>&1)"
if [[ "$corpo" == *'"ok"'* ]]; then ok "API: https://$API/health"; else falha "API: https://$API/health não respondeu ok ($corpo)"; fi
codigo="$("${CURL[@]}" -o /dev/null -w '%{http_code}' "https://$API/ready" 2>/dev/null)"
if [ "$codigo" = 200 ]; then ok "API pronta: https://$API/ready"; else falha "API não está pronta: https://$API/ready respondeu $codigo (banco ou fila de e-mail)"; fi
for endereco in "https://$SITE/" "https://$PORTAL/portal/"; do
  corpo="$("${CURL[@]}" --fail "$endereco" 2>&1)"
  if [[ "$corpo" == *'<html'* ]]; then ok "$endereco"; else falha "$endereco não respondeu a página"; fi
done
if [ "$TESTE_LOCAL" = 0 ] && grep -q 'data-empresa="[a-z_]*">\[a preencher' "$(valor BOPRA_SITE_DIR "$ETC/deploy.env")/termos.html" 2>/dev/null; then
  aviso "as páginas legais publicadas ainda têm dados da empresa a preencher (docs/dados-da-empresa.md)"
fi

secao "3. Backups ($BACKUPS)"
if [ "$TESTE_LOCAL" = 0 ]; then
  if [ -f /etc/cron.d/bopra-backup ]; then ok "backup diário agendado (/etc/cron.d/bopra-backup)"; else falha "backup diário não está agendado (rode o instalar.sh)"; fi
fi
mapfile -t dumps < <(ls -1t "$BACKUPS"/bopra-*.dump 2>/dev/null)
MAIS_NOVO=""
if [ "${#dumps[@]}" -eq 0 ]; then
  falha "nenhum backup em $BACKUPS (rode sudo infra/deploy/backup.sh)"
else
  MAIS_NOVO="${dumps[0]}"
  horas=$(( (agora - $(stat -c %Y "$MAIS_NOVO")) / 3600 ))
  tamanho="$(du -h "$MAIS_NOVO" | cut -f1)"
  if [ ! -s "$MAIS_NOVO" ]; then falha "o backup mais novo está vazio: $MAIS_NOVO"
  elif [ "$horas" -gt "$MAX_HORAS" ]; then falha "o backup mais novo tem $horas horas ($MAIS_NOVO); o diário não está rodando (veja /var/log/bopra-backup.log)"
  else ok "backup mais novo: $(basename "$MAIS_NOVO"), $tamanho, de $horas hora(s) atrás"; fi
  ok "${#dumps[@]} backup(s) guardados (retenção de ${BOPRA_BACKUP_DIAS:-14} dias)"
fi
if [ -f /var/log/bopra-backup.log ] && tail -n 5 /var/log/bopra-backup.log | grep -q 'ERRO'; then
  aviso "a última execução do backup registrou erro (tail /var/log/bopra-backup.log)"
fi
if [ -f "$ETC/segredos.env" ]; then
  ok "segredos em $ETC/segredos.env (a cópia fora da VPS não dá para conferir daqui: confira no seu cofre)"
else
  falha "não achei $ETC/segredos.env: sem ele não há restauração"
fi

secao "4. Ensaio de restauração (banco descartável, sem tocar na produção)"
if [ "$ENSAIO" = 0 ]; then
  aviso "ensaio pulado (--sem-ensaio)"
elif [ -z "$MAIS_NOVO" ]; then
  falha "sem backup para ensaiar"
elif saida="$(BOPRA_ETC="$ETC" "$RAIZ/infra/deploy/restaurar.sh" --ensaio "$MAIS_NOVO" 2>&1)"; then
  while IFS= read -r linha; do ok "$linha"; done <<<"$saida"
else
  while IFS= read -r linha; do echo "         $linha"; done <<<"$saida"
  falha "o backup $(basename "$MAIS_NOVO") não restaurou no ensaio"
fi

echo
if [ "$FALHAS" -eq 0 ]; then
  echo "Tudo certo: $AVISOS aviso(s), nenhuma falha."
else
  echo "$FALHAS falha(s) e $AVISOS aviso(s). Veja as linhas FALHA acima."
fi
[ "$FALHAS" -eq 0 ]

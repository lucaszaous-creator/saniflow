# Implantação

**Para colocar no ar, siga [docs/lancamento-na-vps.md](../../docs/lancamento-na-vps.md).**
Os scripts desta pasta fazem tudo na VPS:

| Script | O que faz |
| --- | --- |
| `instalar.sh` | Instala ou atualiza: segredos, site com domínio, PostgreSQL, migrações, API, Caddy com HTTPS, conferência e primeira conta. `--teste-local` roda o mesmo caminho nesta máquina, com `*.bopra.localhost`, certificados internos e SMTP de teste (Mailpit). |
| `configurar-pagamento.sh` | Liga a Stripe a partir da chave secreta: planos, webhook e portal do cliente. |
| `backup.sh` / `restaurar.sh` | Backup diário do banco, com retenção, e restauração. |
| `compose.yaml` | Serviços de produção. `compose.teste.yaml` acrescenta o SMTP de teste. |

Teste local completo, como no CI (job `integration` do workflow "PostgreSQL próprio"):

```bash
infra/deploy/instalar.sh --teste-local --criar-conta dona@bopra.localhost "Conta de Teste" "Cozinha Teste Local"
# o navegador precisa confiar na CA local do Caddy:
docker cp saniflow-proxy-1:/data/caddy/pki/authorities/local/root.crt tmp/caddy-root.crt
certutil -d "sql:$HOME/.pki/nssdb" -A -t "C,," -n "Bopra teste local" -i tmp/caddy-root.crt
npx e2e run --config e2e.infra.config.ts
```

As seções abaixo detalham a configuração que os scripts escrevem.

# Instalação preparada para PostgreSQL próprio

Este pacote prepara uma API, PostgreSQL 16 privado e Caddy. Não compra VPS/domínio
nem executa implantação. A imagem da API não contém o SDK Supabase.

## Arquivos externos

Guardar com permissão restrita, fora do checkout:

## Site público, domínio e buscadores

O código-fonte do site usa o domínio provisório `https://bopra.example/` e
`noindex` em todas as páginas. No lançamento, gere o site publicado com o domínio
real e aponte o proxy para ele:

```bash
node ferramentas/publicar-site.mjs --dominio https://SEU-DOMINIO --contato contato@SEU-DOMINIO --indexar --indexnow-chave SUA-CHAVE
# no arquivo de deploy: BOPRA_SITE_DIR=../../dist/site
# depois que o site estiver no ar:
node ferramentas/avisar-buscadores.mjs --chave SUA-CHAVE
```

`SUA-CHAVE` é qualquer sequência de 8 a 128 letras, números ou hífens (por exemplo,
`openssl rand -hex 16`); guarde-a e use a mesma em todas as publicações.

O script troca o domínio e o e-mail provisórios, libera a indexação das páginas
públicas (o portal, `demo.html` e `mobile-preview.html` continuam fora), gera
`sitemap.xml` com as versões em português e espanhol ligadas por `hreflang` e
`robots.txt` com o endereço do sitemap e um bloco por robô de busca e de IA (GPTBot,
OAI-SearchBot, ChatGPT-User, ClaudeBot, Claude-SearchBot, PerplexityBot, Google-Extended
e outros), sempre com o portal fechado. Cada página pública ganha uma versão em
Markdown (`pagina.html.md`, anunciada no `<head>`) e o `llms-full.txt` junta todo o
conteúdo, para assistentes de IA lerem sem o layout. O `avisar-buscadores.mjs` envia o
sitemap ao IndexNow (Bing e parceiros; o ChatGPT e o Copilot buscam pelo índice do
Bing). O `publicar-site.mjs` recusa publicar se sobrar endereço provisório, se uma
página pública ficar fora do `llms.txt`, se uma página pública não tiver canônica ou
se uma versão de idioma não apontar de volta. O Caddy manda `X-Robots-Tag: noindex` no domínio do portal inteiro e
nos caminhos privados do site. Depois do primeiro deploy, cadastre o domínio no
Google Search Console e no Bing Webmaster Tools e envie o `sitemap.xml`.

### O que cada endereço serve (Caddyfile)

- `DOMINIO`: o site. Do caminho `/v1/` ele repassa à API só `POST /v1/web/pedido-acesso`,
  o "Solicitar acesso" da landing (até 16 KB). A API aceita essa origem por
  `SITE_ORIGIN` e manda o pedido para `CONTATO_EMAIL` (as duas ficam no `api.env`,
  gravado pelo `instalar.sh`).
- `app.DOMINIO`: só o portal. Ficam no host `/portal/`, `/v1/`, `/redefinir-senha/`,
  `/alergenos/` (página pública dos QR, que lê `/v1/publico/` na mesma origem), o que o
  portal carrega de fora de `/portal/` (`/brand/`, `/deployment.js`, `/plans.js`),
  `/favicon.ico` e `/robots.txt`. O resto vai com 308 para o mesmo caminho no site. O
  `robots.txt` desse host é `User-agent: *` com `Allow: /`, para o buscador ler o
  `X-Robots-Tag: noindex` e tirar o portal do índice. Os links do portal para termos,
  contato e guias já apontam para o site (`site` em `site/deployment.js`).
- `api.DOMINIO`: a API, com `X-Robots-Tag: noindex` e sem os cabeçalhos `Server` e `Via`.
- `www.DOMINIO`: só um 308 para `https://DOMINIO`, com o caminho. **O registro DNS do www
  é manual**: crie um `A` (e um `AAAA`, se a VPS tiver IPv6) de `www` para o IP da VPS,
  ou um `CNAME` de `www` para `DOMINIO`. Assim que o registro responder, o Caddy emite
  o certificado do www sozinho. Antes disso, o `instalar.sh` só avisa que o www
  ainda não redireciona.
- Arquivo inexistente no site e no portal: `site/404.html`, com status 404. `/favicon.ico`
  serve o símbolo da marca (`brand/bopra-mark.png`).

### HSTS

O site, o portal e o www mandam `Strict-Transport-Security: max-age=31536000;
includeSubDomains`. Por isso, todo subdomínio de `DOMINIO` precisa responder em HTTPS
por um ano depois da última visita. Não crie, por exemplo, um webmail em HTTP num
subdomínio. **`preload` fica de fora de propósito.** A inscrição na lista dos navegadores
(hstspreload.org) leva meses para sair e não se desfaz depressa. Só peça a inscrição
depois de meses estáveis com todos os subdomínios em HTTPS, e acrescente `preload`
ao cabeçalho apenas nessa hora.

### E-mail do domínio: SPF, DKIM e DMARC (DNS, fora do repositório)

Hoje o DMARC está em `p=none` e a raiz não tem SPF. Os registros abaixo são TXT no
provedor de DNS. Troque `PROVEDOR` pelo que o serviço de envio (o `SMTP_HOST` do
`instalar.sh`) indicar.

| Nome | Tipo | Valor recomendado |
|---|---|---|
| `DOMINIO` | TXT | `v=spf1 include:PROVEDOR -all`. Se a raiz não envia e-mail, use `v=spf1 -all`. |
| `app`, `api`, `www` | TXT | `v=spf1 -all` (esses nomes não enviam e-mail) |
| `SELETOR._domainkey` | TXT ou CNAME | a chave DKIM que o provedor de envio gerar |
| `_dmarc` | TXT | primeiro `v=DMARC1; p=none; rua=mailto:dmarc@DOMINIO; fo=1` por 1 ou 2 semanas; depois `v=DMARC1; p=quarantine; sp=quarantine; rua=mailto:dmarc@DOMINIO; fo=1` |

O remetente (`SMTP_FROM`, por exemplo `nao-responda@DOMINIO`) precisa passar no SPF
ou no DKIM com o domínio alinhado ao `From`. Antes de passar a `quarantine`, confira
nos relatórios do `rua` que os envios do Bopra (recuperação de senha, alertas e pedidos
de acesso) passam. Com uns meses de `quarantine` sem falso positivo, dá para ir a
`p=reject`. Confira com `dig +short TXT _dmarc.DOMINIO` e `dig +short TXT DOMINIO`.

O proxy é construído por `caddy/Dockerfile`: a imagem oficial `caddy:2.11.7-alpine` (fixada por digest) com `apk upgrade` e o binário do Caddy 2.11.7 recompilado com Go 1.26.9 e `golang.org/x/net` 0.60.0, porque a imagem oficial saiu com versões reprovadas pelo Trivy. `docker compose ... build` monta API e proxy. Quando a imagem oficial trouxer as correções, volte a usá-la diretamente no compose.

`172.31.50.10` é o único proxy confiável da API; a porta 8080 não está publicada.
Se a rede conflitar com a VPS, alterar a subnet e o IP em ambos os serviços.
Não confiar em toda a rede privada. Réplicas adicionais exigem limite compartilhado.


- `/etc/bopra/deploy.env`: baseado em `.env.example`, somente caminhos/domínios.
- `/etc/bopra/postgres.env`: baseado em `../postgres/postgres.env.example`.
- `/etc/bopra/operations.env`: manutenção e senhas individuais, baseado no exemplo.
- `/etc/bopra/api.env`: baseado em `../../api/.env.example`, somente roles da API.

Em Compose, substituir o host das conexões por `postgres` e usar
`DATABASE_TLS=false` exclusivamente nessa rede interna sem porta publicada.
O template reserva 256 MB para shared_buffers; o snapshot limita work_mem a
8 MB por operação. Dimensionar a memória total do banco conforme conexões e
volume na instalação. O benchmark usa o mesmo cache, 50 sessões e os mesmos
alvos de latência. Após importação em massa ou restore, executar ANALYZE,
incluindo app_private.snapshot_payloads; acompanhar as estatísticas do pai
particionado durante a operação.

Banco externo exige TLS/CA verificados. A API nunca recebe POSTGRES_PASSWORD
nem MIGRATION_DATABASE_URL. Gerar senhas e MAIL_ENCRYPTION_KEY aleatórios; não
usar valores de exemplo. Produção exige origens HTTPS reais e cookies seguros.

## Ordem de instalação futura

Na raiz do checkout, o prefixo dos comandos é:
`docker compose --env-file /etc/bopra/deploy.env -f infra/deploy/compose.yaml`.

1. `config --quiet` (não publicar saída completa, que contém configuração).
2. `build api operations`.
3. `up -d postgres`.
4. `run --rm operations scripts/migrate-postgres.mjs`.
5. `run --rm operations scripts/configure-database-roles.mjs`.
6. Provisionar primeira conta via stdin:
   `run --rm -T operations scripts/provision-postgres.mjs`.
7. Após domínio/SMTP/cobrança configurados, `up -d api proxy`.
8. Conferir `/ready`, login, recuperação real, dois tenants, PDF/foto e
   webhook Stripe. Validar memória/disco/latência na VPS escolhida.

A porta PostgreSQL não é publicada. Caddy é o único acesso à API, que confia
somente no IP 172.31.50.10. Manter uma instância da API. Portal usa mesma origem
para /v1; atualizar endpoints dos aplicativos antes dos builds assinados.

## Backup e restauração

Os bytes privados agora estão no banco: um pg_dump inclui dados, contas,
políticas, auditoria e arquivos no mesmo snapshot. A ferramenta existente
`ferramentas/backup-local.py` cifra o arquivo completo com AES-GCM e verifica
manifesto/hashes antes de criar o destino.

- Usar ferramentas da mesma versão principal do PostgreSQL.
- Credenciais por PGHOST/PGPORT/PGUSER e PGPASSFILE com permissão 0600.
- Chave de backup: arquivo externo com exatamente 32 bytes aleatórios.
- Usar uma pasta de blobs **vazia** para o backend nativo; o acervo está no dump.
- A ferramenta ainda exige `--writes-paused`: pausar a API durante esse
  procedimento conservador e retomá-la depois.
- Criar: `python3 ferramentas/backup-local.py create --bin /usr/lib/postgresql/16/bin --database bopra --blobs /srv/bopra-backups/empty --archive /srv/bopra-backups/arquivo.enc --workspace /srv/bopra-backups --key-file /etc/bopra/backup.key --writes-paused`.
- Restaurar: mesmo comando com `restore`, nome de banco novo e diretório de
  blobs ainda inexistente. Nunca restaura por cima do banco atual.
- Em outro cluster, preparar antes as mesmas roles PostgreSQL, sem privilégios
  universais, e depois configurar senhas novas. pg_dump não inclui roles globais.
- Conferir contagens, hash chain, arquivos e duas contas antes de promover.
  Após restauração, revogar sessões recuperadas e links de recuperação antigos.

Guardar uma cópia cifrada fora da VPS e a chave separadamente. Agendamento,
retenção, destino externo e responsáveis devem ser definidos na instalação.
RPO/RTO só podem ser confirmados por restauração cronometrada do volume real.
Guardar também segredos externos e configuração/certificados Caddy.

## Operação

Métricas privadas existentes em /internal são bloqueadas pelo proxy público.
Configurar monitor para /ready e alertas existentes de erros/latência; falhas
repetidas da fila de recuperação tornam readiness indisponível. Designar um
responsável e testar a entrega de alertas.

A API remove sessões, links e tickets vencidos em lotes de até 1.000 a cada cinco
minutos; mensagens antigas saem após um dia. Sessões ativas e a trilha de
auditoria são preservadas.

Usar rollback da imagem da API mantendo o schema compatível. Não reverter
migrações apagando tabelas. Preservar backup antes de cada atualização.

As provas de CI não substituem SMTP real, Stripe live, restore na infraestrutura
escolhida, assinatura das lojas e testes físicos de Android/iOS. Não há
publicação, contratação ou promessa de que esses itens externos foram concluídos.

# Implantação

**Para colocar no ar, siga [docs/lancamento-na-vps.md](../../docs/lancamento-na-vps.md).**
Os scripts desta pasta fazem tudo na VPS:

| Script | O que faz |
| --- | --- |
| `instalar.sh` | Instala ou atualiza: segredos, site com domínio, PostgreSQL, migrações, API, Caddy com HTTPS, conferência e primeira conta. `--teste-local` roda o mesmo caminho nesta máquina, com `*.bopra.localhost`, certificados internos e SMTP de teste (Mailpit). |
| `../homologacao/homologacao.sh` | Homologação na mesma VPS, sem colidir com a produção: projeto, banco, rede e configuração próprios, subdomínio pelo Caddy da produção com `caddy reload` (nunca restart). Veja `infra/homologacao/README.md`. |
| `configurar-pagamento.sh` | Liga a Stripe num passo: planos, webhook e portal do cliente, idempotente. Produção só com chave restrita `rk_live_` e páginas legais completas; `--teste` para ensaiar ([docs/stripe-producao.md](../../docs/stripe-producao.md)). |
| `backup.sh` / `restaurar.sh` | Backup diário do banco, com retenção, e restauração. `restaurar.sh --ensaio ARQUIVO` restaura num banco descartável, confere e apaga, sem tocar na produção. |
| `conferir-producao.sh` | Conferência para rodar na VPS: serviços, certificados, API, backups recentes e ensaio de restauração do mais novo ([docs/lancamento-na-vps.md](../../docs/lancamento-na-vps.md), seção 10). |
| `compose.yaml` | Serviços de produção. `compose.teste.yaml` acrescenta o SMTP de teste. |

Teste local completo, como no CI (jobs "Instalação na VPS" do workflow "Verificação"):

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
públicas (o portal continua fora; não há demonstração pública, e os endereços
antigos `demo.html`, `mobile-preview.html` e `portal/?demo=1` voltam para `/` com
301 no `Caddyfile`), gera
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
- Compressão e cache nos três hosts: veja "Desempenho e escala".

### Link universal do iOS

O domínio do portal publica `/.well-known/apple-app-site-association`, para o QR da
etiqueta (`/l/<lote>`) abrir o rastreio no app do iPhone. O app é identificado por
`APPLE_APP_ID`, no formato `<Team ID>.br.com.bopra` (Team ID da conta Apple Developer):

    APPLE_APP_ID=ABCDE12345.br.com.bopra infra/deploy/instalar.sh --dominio bopra.com.br ...

Sem ele o arquivo sai sem app, e o QR continua abrindo a página web do lote.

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

O proxy é construído por `caddy/Dockerfile`: a imagem oficial `caddy:2.11.7-alpine` (fixada por digest) com `apk upgrade` e o binário do Caddy 2.11.7 recompilado com Go 1.26.10 e `golang.org/x/net` 0.63.0, porque a imagem oficial saiu com versões reprovadas pelo Trivy. `docker compose ... build` monta API e proxy. Quando a imagem oficial trouxer as correções, volte a usá-la diretamente no compose.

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
6. Provisionar a primeira organização via stdin, sem senha (cadastro só por
   convite): `run --rm -T -e PASSWORD_RECOVERY_URL operations scripts/provision-postgres.mjs`
   com `{"email","nome","empresa","slug"}`. Sai o link do convite da primeira
   responsável técnica (uso único, 7 dias); com `-e MAIL_ENCRYPTION_KEY -e SMTP_HOST
   -e SMTP_FROM` ele também vai para a fila de e-mail. O `instalar.sh --criar-conta`
   faz este passo e mostra o link.
7. Após domínio/SMTP/cobrança configurados, `up -d api proxy`.
8. Conferir `/ready`, login, recuperação real, dois tenants, PDF/foto e
   webhook Stripe. Validar memória/disco/latência na VPS escolhida.

A porta PostgreSQL não é publicada. Caddy é o único acesso à API, que confia
somente no IP 172.31.50.10. Manter uma instância da API até seguir os passos de
"Desempenho e escala". Portal usa mesma origem
para /v1; atualizar endpoints dos aplicativos antes dos builds assinados.

## Desempenho e escala

Tudo roda na mesma VPS de 4 GB, sem serviço pago: PostgreSQL 16, Caddy e a API.

**PostgreSQL** (`command` do serviço `postgres` no `compose.yaml`):

| Parâmetro | Valor | Por quê |
|---|---|---|
| `shared_buffers` | 1GB | um quarto da RAM; `synced_records` e índices cabem |
| `effective_cache_size` | 2560MB | o cache do SO que o planejador pode contar |
| `work_mem` | 16MB | ordenações e hashes do snapshot sem arquivo temporário |
| `maintenance_work_mem` | 256MB | `CREATE INDEX` e vacuum mais rápidos |
| `random_page_cost` | 1.1 | disco SSD da VPS |
| `max_connections` | 60 | pools da API, com folga para psql, backup e migrations |
| `shared_preload_libraries` | `pg_stat_statements` | consultas mais caras: `select * from extensions.pg_stat_statements order by total_exec_time desc` (como `postgres`) |
| `log_min_duration_statement` | 500ms | consulta lenta aparece no log do contêiner |

O contêiner do PostgreSQL tem `mem_limit: 2g` e `shm_size: 256m`. A soma dos
`mem_limit` (API 768m, proxy 256m, PostgreSQL 2g, operações 256m) dá 3,3 GB, e o
resto fica com o sistema. A migration `20261102140000_ajustes_do_postgres.sql`
cria a extensão e põe o autovacuum de `synced_records` e `record_versions` em
2% (vacuum) e 1% (analyze), em vez dos 20% e 10% padrão, que nessas tabelas
grandes deixavam as estatísticas velhas por semanas.

A leitura de registros (view `accessible_synced_records`, policies e snapshot)
junta com o escopo da sessão, `app_private.session_read_scope()`, calculado uma
vez por consulta, em vez de chamar funções de permissão a cada linha
(`20261102100000_rls_por_juncao.sql`). Os índices parciais dos alertas de
temperatura e do resumo de validades estão em `20261102110000_indices_de_desempenho.sql`.

**Caddy**: `encode zstd gzip` no site, no portal e na API. O estático pedido com
`?v=` (CSS, JS, fonte e imagem) leva `Cache-Control: public, max-age=31536000,
immutable`. O HTML, o Markdown e todo arquivo pedido sem `?v=` levam `no-cache`
(o navegador revalida pelo ETag). As respostas da API no portal levam `no-store`.
Ao mudar um CSS ou um JS, mude o `?v=` em quem o carrega (HTML, ou o mapa de
módulos do `portal.js`): sem isso, quem já visitou continua com a versão antiga
por até um ano. O proxy da API fecha as conexões ociosas em 60 s, antes dos 72 s
do Fastify, e assim não reaproveita uma conexão já fechada (o 502 esporádico). O
corpo dos pedidos à API vai até 16 MB.

**API e a variável `WORKER`**: `WORKER` (padrão 1). Com `WORKER=1`, a instância
roda as tarefas de fundo: a fila de e-mails (envio e novas tentativas), os
alertas de temperatura, o resumo de validades e a limpeza periódica de sessões,
tickets e e-mails vencidos. Com duas instâncias da API atrás do Caddy, deixe
`WORKER=1` numa só e `WORKER=0` na outra. Com 0, a instância só atende
requisições e continua pondo e-mails na fila (`auth.mail_outbox`), que a
instância com `WORKER=1` envia. A API não guarda estado em memória entre
requisições: a renovação de token (janela de 10 s em `auth.used_refresh`) e os
limites de login e de recuperação (tabela UNLOGGED `auth.rate_limits`) ficam no
PostgreSQL. Por isso qualquer instância atende qualquer pedido, sem sessão presa
e sem Redis. Se o PostgreSQL reiniciar sem desligamento limpo, a tabela UNLOGGED
volta vazia, e o efeito é só zerar as contagens de tentativas.

**`SNAPSHOT_SIMULTANEOS`** (padrão 3, de 1 a 64): quantos snapshots (portal,
app, resfriamentos e histórico) cada instância monta ao mesmo tempo. O pedido
excedente recebe 503 com `Retry-After: 2` e `codigo` `SNAPSHOT_OCUPADO`. Banco ou
pool indisponível também dá 503, com `codigo` `BANCO_INDISPONIVEL`, em vez de 500.

**Conexões**: cada instância da API abre até 32 conexões: API 12
(`DATABASE_POOL_MAX`), Auth 8 (`AUTH_DATABASE_POOL_MAX`), documentos 3,
evidências 3, Stripe 5 e prontidão do Stripe 1. Uma instância cabe com folga em
`max_connections=60`.

**Duas instâncias no futuro, na mesma VPS e sem custo novo:**

1. No `compose.yaml`, crie um segundo serviço igual ao `api` (por exemplo
   `api2`), com `WORKER=0` no `environment`. O `api` continua com `WORKER=1`. Só
   uma instância pode ter `WORKER=1`.
2. Nas duas, use `DATABASE_POOL_MAX=8` e `AUTH_DATABASE_POOL_MAX=4`: 24 conexões
   por instância e 48 no total, abaixo de `max_connections=60`. Não suba
   `max_connections` em vez disso: cada conexão reserva `work_mem` por operação.
3. No `Caddyfile`, troque `reverse_proxy api:8080` por
   `reverse_proxy api:8080 api2:8080` com `lb_policy least_conn`, `health_uri
   /health` e `health_interval 10s`, mantendo o `import api_transport`. Faça
   isso nos três blocos (API, `/v1/*` do portal e pedido de acesso do site).
4. Reduza o `mem_limit` das duas instâncias para 512m: a soma fica em 3,5 GB,
   abaixo dos 4 GB. Antes, meça com `docker stats` o pico real de uma instância.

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

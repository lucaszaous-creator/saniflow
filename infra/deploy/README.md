# Pacote de implantação

Preparação para uma única API atrás do Caddy com TLS, portal e site estáticos.
No checkpoint `8d39d8a`, o CI aprovou Compose, Caddy, build e scanners
API/Caddy (0 HIGH/CRITICAL; outras severidades não medidas). Supabase localhost
passou em 70 cenários. A homologação na VPS e os critérios operacionais abaixo
continuam pendentes. Não houve publicação.

1. Concluir os critérios do relatório em `docs/auditoria-producao-2026-10-03/relatorio.html`.
2. Configurar DNS dos três domínios, regras de entrada 80/443 e a rede privada.
3. Guardar configuração em `/etc/bopra/api.env` fora do checkout, com leitura restrita. A API usa JWT do usuário; workers de cobrança/documentos usam roles dedicadas.
4. Configurar o compose com um arquivo externo baseado em `.env.example`.
5. Validar `docker compose --env-file /etc/bopra/deploy.env -f infra/deploy/compose.yaml config --quiet` e `docker compose ... build`. Nunca publicar a saída de `config`, que pode incluir segredos.
6. Somente após aprovação do gate, iniciar com `docker compose ... up -d`. Verificar TLS, `/health`, `/ready`, cookies, origem/CSRF, dois tenants e webhooks do sandbox.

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

O proxy é construído por `caddy/Dockerfile`: a imagem oficial `caddy:2.11.7-alpine` (fixada por digest) com `apk upgrade` e o binário do Caddy 2.11.7 recompilado com Go 1.26.9 e `golang.org/x/net` 0.60.0, porque a imagem oficial saiu com versões reprovadas pelo Trivy. `docker compose ... build` monta API e proxy. Quando a imagem oficial trouxer as correções, volte a usá-la diretamente no compose.

`172.31.50.10` é o único proxy confiável da API; a porta 8080 não está publicada.
Se a rede conflitar com a VPS, alterar a subnet e o IP em ambos os serviços.
Não confiar em toda a rede privada. Réplicas adicionais exigem limite compartilhado.

Os domínios precisam coincidir com `WEB_ORIGINS`, `PASSWORD_RECOVERY_URL`,
`STRIPE_PORTAL_RETURN_URL`, a configuração Auth e `site/portal/portal-api.js`.
Os defaults `api.bopra.example`, `app.bopra.example` e `bopra.example` são exemplos
reservados. Substitua por domínios contratados e comprovados antes de implantar;
nenhum domínio ou DNS foi adquirido/configurado nesta etapa.
A configuração do portal usa a própria origem: o host de `PORTAL_DOMAIN` encaminha
`/v1/*` para a API, preservando o Host e os headers da requisição. Os demais caminhos
servem o site. O nome Compose `saniflow` e `SANIFLOW_API_ENV_FILE` permanecem para
preservar a identidade dos volumes/configurações anteriores.
A política CSP permite estilos locais e fontes do Google; scripts são locais.

## Operação exigida

- Provar restauração do banco, Storage e segredos em ambiente isolado; definir RPO/RTO.
- Monitorar disponibilidade, erros, latência, filas de sync, falhas de webhook e cota de arquivos; alertas com responsável.
- Configurar SMTP real e comprovar recuperação/convite com tokens de uso único.
- Manter imagem anterior para rollback da API. Migrations exigem compatibilidade e plano específico de reversão, sem apagar dados.
- Definir retenção de documentos/auditoria, termos, privacidade e procedimento de suporte/incidentes.
- Node e Caddy estão fixados por digest. Conferir o scanner do SHA a implantar;
  atualizar os digests por revisão quando houver correções. A imagem da API
  remove npm/yarn/corepack após instalar as dependências, pois não os utiliza em execução.
- Validar backups dos volumes Caddy e do acervo; dados Storage não estão nos volumes deste compose.

Limites de memória/CPU são uma configuração inicial do template. O teste localhost
nunca substitui a medição nessa configuração e nessa VPS.

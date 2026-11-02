# Auditoria antes de liberar os cadastros (01/11/2026)

Pedido do proprietário: auditar o portal, o site e a segurança (incluindo os
achados da rodada de 28/10, `docs/rodada-de-testes-2026-10-28.md`) antes de
liberar os cadastros, com o domínio já em produção e no Search Console.

Três agentes, cada um numa frente, com o e2e e o Jev:

1. e2e local com o Jev (suíte completa nos dois alvos + teste novo do caminho de entrada);
2. segurança do backend (suíte da API, PostgreSQL real, revisão das PRs #33 a #36);
3. produção somente leitura (TLS, cabeçalhos, CORS, vazamentos, SEO e e2e com o Jev em `https://bopra.com.br`).

Nada do código do produto foi alterado. Ficaram dois testes novos:
`tests/auditoria-cadastro.e2e.ts` (falha de propósito até os bugs B1 a B3 serem
corrigidos) e `tests-producao/publico.e2e.ts` com `e2e.producao.config.ts`
(somente leitura, fora da suíte local e do CI).

## Resposta curta

**Pode liberar? Ainda não.** A segurança está sólida e os achados de 28/10
continuam corrigidos, mas:

- **não existe autocadastro.** A conta nasce pela operação (`instalar.sh --criar-conta`)
  e a equipe pelo gestor. O "Solicitar acesso" da landing só abre um `mailto:`.
  Se "liberar os cadastros" quer dizer o cliente criar a conta sozinho, essa
  função precisa ser construída (rota, confirmação de e-mail, limite contra
  contas em massa, início da avaliação);
- **produção está 12 commits atrás da `main`.** O portal servido é o do commit
  `4b80e43` e não tem o padrão visual novo (PR #36);
- **`www.bopra.com.br` não existe no DNS** (NXDOMAIN).

## O que está bom (provado rodando)

| Frente | Resultado |
|---|---|
| Suíte e2e local com o Jev | desktop 208 passaram, 2 falharam, 1 pulado; celular 209 passaram, 2 falharam. As duas falhas são do teste (abaixo) |
| Achados de 28/10 no portal | 21 casos "não reproduzido" nos dois alvos (T1–T5, C1, bugs 2–12, O2, Idempotency-Key, F1, duplo clique) |
| `npm --prefix api test` | 289/289 |
| API + PostgreSQL 16 real | 303 verificações aprovadas, 0 falhas; `native-postgres.integration.mjs` 30/30 |
| `validar-banco-s1-s4.sql` | S3 e S4 corrigidos; S1 igual (esperado) |
| PRs #33 a #36 | nenhuma tabela sem RLS (todas as novas com FORCE), nenhum grant novo a `anon`, toda rota nova exige sessão, escritas com CSRF |
| Segredos no histórico desde 22/10 | nenhum real |
| `npm audit --omit=dev` (raiz) | 0 |
| Login | mesma resposta e mesmo tempo para conta existente e inexistente |
| CORS e corpo | origem estranha 403; corpo de 600 KB 413 |
| C4 (duas abas renovando a sessão) | não reproduz; a VPS roda uma instância só da API |
| Produção | TLS 1.3 (Let's Encrypt até 30/01/2027), http→https 308, CSP estrita, `X-Frame-Options: DENY`, cookies `__Host-` `Secure`; nenhum `.git`, `.env`, `docs/`, `tests/` ou `.map` exposto; sem conta de teste nem URL de localhost no JS |
| SEO | sitemap com 26 URLs, todas 200; canonical, hreflang pt-BR/es recíproco, JSON-LD válido nas 26; portal e demonstração com noindex |
| e2e com o Jev em produção | 16/16 nos dois alvos, nenhum link de rodapé quebrado |

## Achados

| # | Achado | Risco | Onde | Prova | Correção proposta |
|---|---|---|---|---|---|
| P1 | Produção atrás da `main` (portal no commit `4b80e43`, HEAD `1fe4d6e`) | médio | app.bopra.com.br/portal/ | hash de `portal.js` e `portal.css` servidos = `4b80e43` | `git pull` e `instalar.sh` na VPS; depois rodar `tests-producao/` |
| P2 | `www.bopra.com.br` não resolve | médio | DNS | `dns.google` Status 3 | registro A do www + bloco no Caddy com `redir https://bopra.com.br{uri} 308` |
| A1 | Bloqueio por conta derruba a dona: 11 senhas erradas de IPs diferentes dão 429 por 15 min, mesmo com a senha certa | médio | `api/src/account-limit.js:7`, `api/src/server.js:106` | script de rascunho: 9×401, depois 429 para a dona | contar só falhas, liberar no sucesso, atraso progressivo em vez de bloqueio total |
| A2 | Pacotes com vulnerabilidade conhecida: nodemailer ≤10.1.3, fastify 5.12.2–5.12.5, fast-uri | médio | `api/package-lock.json` | `npm audit` | atualizar e apertar o regex de e-mail |
| B1 | Senha só com minúsculas aceita na API de membros: o schema pede 12 caracteres, o Auth pede maiúscula, número e símbolo; em produção deve virar o erro genérico "cadastro indisponível" | médio | `api/src/member-contracts.js:6`, `infra/supabase/config.toml:39`, `api/src/member-management.js:9` | `tests/auditoria-cadastro.e2e.ts` | mesma regra no schema e mensagem clara no formulário |
| B2 | "Solicitar acesso" sem confirmação na tela: só abre `mailto:`; sem aplicativo de e-mail o pedido some | médio | `site/app.js:36-37` | `tests/auditoria-cadastro.e2e.ts` e e2e de produção | envio para a API (fila de e-mail) com mensagem de recebido; ou, ao menos, mostrar o endereço para copiar |
| A3 | Membro recebe a senha definida pelo gestor, sem troca no primeiro acesso nem confirmação de e-mail | médio | `api/src/member-management.js:45` | lido | convite por link de definição de senha |
| P3 | Links do portal ficam no host do portal: "Solicite uma avaliação" abre `app.bopra.com.br/index.html#contato` (site inteiro servido em app. com noindex) | médio | `site/portal/index.html` (`../termos.html`, `../index.html#contato`) | e2e em produção | links absolutos para `https://bopra.com.br/` ou redirecionar no Caddy o que não for `/portal/` |
| B3 | Menu mostra "Validades e lotes" e "Rotinas e check-ins" a quem não tem esses módulos (os dados não vazam: o servidor não manda) | baixo | `site/portal/portal.js:226`, `:248` | `tests/auditoria-cadastro.e2e.ts` | menu pelos módulos da unidade, não pelo perfil |
| A4 | Recuperação de senha sem limite por conta: 5 IPs mandam 5 e-mails à mesma pessoa | baixo | `api/src/server.js:716-718` | script de rascunho (6 cartas) | `accountLimiter` também em `/recuperar` |
| A5 | Upload de PDF lê o corpo de 15 MB antes de conferir a sessão | baixo | `api/src/server.js:1471` | lido | checar sessão no `onRequest`, como `evidence.js` |
| P4 | `robots.txt` do app. bloqueia `/portal/`, então o Google não vê o noindex ("indexada, embora bloqueada") | baixo | app.bopra.com.br/robots.txt | curl | no host do portal, `Allow: /` e deixar o `X-Robots-Tag` agir |
| P5 | API sem `X-Robots-Tag`, 404 no formato padrão do Fastify e cabeçalho `via: 1.1 Caddy` | baixo | api.bopra.com.br | curl | `X-Robots-Tag: noindex`, 404 próprio, `header -Via` |
| P6 | HSTS sem `includeSubDomains`/`preload` no site e no portal | baixo | bopra.com.br, app. | curl | acrescentar depois que o www existir |
| P7 | 404 com corpo vazio e sem `/favicon.ico` | baixo | bopra.com.br | curl | página 404 estática e favicon |
| P8 | DMARC `p=none` e sem SPF na raiz | baixo | DNS | `dig` | conferir SPF do domínio de envio e passar a `p=quarantine` |

Pendências que já estavam no relatório de 28/10 e continuam:

- **UF "Não informada"**: o `<select required>` barra o envio (`site/portal/portal.js:768`); o servidor aceita UF vazia. Ainda se reproduz (baixo).
- **PDF repetido**: cada envio grava outro objeto (`api/src/server.js:1505`); só a cota limita (baixo).
- **Regra das 49 h (F5)**: o checkout é recusado quando faltam *menos* de 49 h de avaliação (`api/src/stripe-billing.js:142`); decisão do proprietário ainda aberta, sem teste.

## Falhas da suíte (do teste, não do produto)

- `tests/gestao.e2e.ts:93` e `:97`: medem a barra de horas na primeira linha "Assessoria mensal", mas `tests/financeiro.e2e.ts:32` cria antes contratos com o mesmo título e 0 h. Correção: filtrar pela linha do próprio cliente ("Rede Sabor").
- `tests/portal-funcionalidades.e2e.ts:84`: o Jev abriu o diálogo "Definir ação corretiva" mas não reconheceu a meta "abra o acompanhamento do plano" como cumprida (tap sem alvo, p=0,35). Correção: a meta nomeia a janela que se abre.

## Observações de ambiente e CI

- O Node 24 citado no `CLAUDE.md` (`/opt/nvm/versions/node/v24.22.1`) não existe no container de nuvem; tudo rodou com o Node 22.23.4 (`/opt/node22/bin`), que atende o mínimo do e2e.
- A suíte completa com o Jev passou de 30 min numa máquina só (os dois alvos em série). No CI ela é fatiada (`ferramentas/fatias-e2e.mjs`); o teste novo de cadastro precisa entrar numa fatia sem empurrar o job para perto dos 10 min.

## Ordem sugerida antes de abrir

1. P1 (atualizar produção) e P2 (www).
2. Decidir o que é "liberar cadastros": autocadastro (construir) ou pedido de acesso (corrigir B2).
3. A1, A2, B1, A3 (login, pacotes, senha, convite).
4. P3, P4, B3 e os baixos.
5. Corrigir os dois testes da suíte; cada correção roda de novo `npx e2e run` e `tests-producao/`.

## Correções aplicadas (01/11/2026, noite)

Decisão do proprietário: sem autocadastro por enquanto; o caminho de entrada
é "Solicitar acesso". Três agentes corrigiram, com o e2e e o Jev.

| Achado | Situação |
|---|---|
| A1 bloqueio por conta | corrigido: só falhas contam, espera progressiva até 60 s, a senha certa entra |
| A2 pacotes | corrigido: `npm audit --omit=dev` 0 em `api/` |
| B1 regra de senha | corrigido na API (`SENHA_FRACA`) e no formulário |
| A3 senha provisória | corrigido: troca obrigatória no primeiro acesso; antes dela a API responde 403 |
| A4 recuperação | corrigido: 3 por conta a cada 15 min, mesma resposta 202 |
| A5 upload de PDF | corrigido: sessão conferida antes de ler o corpo |
| PDF repetido | corrigido: mesmo hash reaproveita o objeto |
| B2 Solicitar acesso | corrigido: `POST /v1/web/pedido-acesso` + confirmação na tela (pt e es) |
| B3 menu por módulo | corrigido |
| P3 links do portal | corrigido no portal e no Caddy |
| UF "Não informada" | corrigido |
| P2, P4, P5, P6, P7 | corrigidos no `Caddyfile` (validado com `caddy validate` e curl num Caddy local) |
| P8 SPF, DKIM, DMARC e DNS do www | registros recomendados no `infra/deploy/README.md`; são configuração manual de DNS |
| P1 produção atrás da `main` | depende do deploy do proprietário |

Provas:

- `npm --prefix api test`: 301/301; PostgreSQL real: `native-postgres` 30/30 e `testar-postgres-local.py` 303 aprovadas na última rodada (uma rodada anterior, com o mesmo código, reprovou o p95 com a máquina dividida entre três agentes).
- e2e completo com o Jev no desktop: 237 passaram, 3 falharam, 1 pulado; os 3 arquivos foram corrigidos (`appcc` e `sem-dados-pessoais` eram erro do teste) e passaram de novo, 7/7. `portal-modelos` saiu com `WORKER_CRASH` sem asserção julgada e passou na nova rodada: **causa não identificada, investigar**.
- celular: a suíte completa **não rodou** por tempo; os arquivos novos e alterados passaram um a um.

Novas variáveis da API para o deploy: `SITE_ORIGIN` e `CONTATO_EMAIL` (o `instalar.sh` grava).
Funções ainda sem teste: editar e encerrar aviso do mural, prazo e remoção de treinamento, reagendar e cancelar agenda, revisar ficha técnica, remover logo, busca global no celular.

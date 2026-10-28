# Rodada de testes de 28/10/2026

Registro dos 5 testes pedidos pelo proprietário, um por vez. Para cada um:
o pedido, o que foi analisado, como foi verificado (e2e + Jev no site e no
portal, como manda o `CLAUDE.md`), o resultado e o que ficou pendente. No fim,
a conclusão geral responde à pergunta final.

| # | Teste | Situação |
|---|---|---|
| 1 | Testes de integração dos fluxos críticos (estilo request spec) | Frases escritas; matriz feita: 25 de 79 frases cobertas, 48 parciais, 6 sem teste. Falta: confirmar as frases e escrever os testes (passos 4 a 8) |
| 2 | Refatoração segura do `site/portal/portal.js` em camadas | Mapa e plano feitos; 9 dos 12 bugs confirmados com e2e e Jev. Falta: OK para começar o passo 0 |
| 3 | Auditoria de segurança (regras no front, segredos, RLS e policies) | Relatório validado: T1 a T5 confirmados na instalação real; S1 a S4 sem exploração hoje; nada a rotacionar. Falta: OK para cada correção |
| 4 | Idempotência de webhooks e pagamentos | Plano feito; webhook já idempotente (suíte); falta `Idempotency-Key` (confirmado). Falta: OK no plano |
| 5 | Condições de corrida (ler, decidir, gravar) | C1 e C2 confirmados, C3 confirmado pela suíte, C4 não reproduzido. Falta: OK no plano e revisão das migrations |
| — | Validação com e2e e Jev dos 5 testes | Feita: 29 achados, 21 confirmados, 3 com a proteção funcionando, 5 não reproduzidos. O procedimento se repete com os comandos da seção própria |

## Onde estamos

Nada do código foi alterado nesta rodada: só testes de validação, scripts de
validação e este documento. Todas as correções esperam o OK do proprietário,
uma por vez, e cada migration é mostrada antes de rodar.

**Decisões que dependem do proprietário:**

1. **F5, 49 h (Teste 1):** o código recusa o checkout quando faltam *menos* de
   49 h de avaliação e deixa assinar com mais de 49 h, com a cobrança no fim
   da avaliação. A frase do Teste 1 dizia o contrário. Qual é o comportamento
   desejado?
2. **Frases do Teste 1:** confirmar as frases (F1 a F10) para escrever os
   testes; a matriz mostra onde já há teste.
3. **E2E de fumaça até o checkout real (Teste 1):** fazer ou não.
4. **Plano do Teste 2:** OK para o passo 0 (testes de caracterização) e a
   refatoração.
5. **Correções do Teste 3, 4 e 5:** OK em cada uma, nesta ordem sugerida.

**Fila de correções, por risco e já com prova:**

| Ordem | Correção | Risco | Prova que vai virar "não reproduzido" |
|---|---|---|---|
| 1 | T1: o servidor recalcula a avaliação da temperatura (mantendo a leitura offline válida) | alto | `t3-t1-temperatura-forjada` |
| 2 | T2: fechar NC só gestor, com ordem de estados | alto | `t3-t2-nc-fechada-pela-equipe` |
| 3 | C1: ID do registro gerado ao abrir o formulário + repetição idêntica vira "já aplicado" | médio | `t5-c1-resposta-perdida`, `t5-c1-servidor-repeticao` |
| 4 | T3: exclusão só para gestor | médio | `t3-t3-exclusao-pela-equipe` |
| 5 | T4: autoria sempre preenchida pelo servidor | médio | `t3-t4-autoria-forjada` |
| 6 | T5: validade do lote imutável depois de criada | médio | `t3-t5-validade-estendida` |
| 7 | Bug 3 do Teste 2: baixa no lote certo (código igual em unidades diferentes) | médio | `t2-b3-baixa-lote-errado` |
| 8 | C2: boas-vindas sem duplicar (`dedupe_key` na fila de e-mail) | baixo | `t5-c2-boas-vindas-duplicada` |
| 9 | Teste 4: `Idempotency-Key` no checkout e no portal de cobrança; webhook simultâneo responde 409 | baixo | `t4-idempotency-key` |
| 10 | Demais bugs confirmados do Teste 2 (2, 4, 5, 6, 7, 8, 9, 10) | baixo | casos `t2-b*` |
| 11 | S3 e S4: FORCE RLS e RLS nas tabelas internas (migration só de policies) | baixo | `ferramentas/validar-banco-s1-s4.sql` |

**Evidências guardadas:** `tests/validacao-rodada.e2e.ts`,
`tests-infra/validacao-rodada.e2e.ts`, `ferramentas/validar-webhook-infra.mjs`
e `ferramentas/validar-banco-s1-s4.sql`; os relatórios saem em `.e2e/`.

## Teste 1 — testes de integração dos fluxos críticos

### Pedido

Cobrir os fluxos críticos com testes de integração no estilo request spec: cada
teste chama a rota de verdade, com banco de teste de verdade, e só simula o que
é de fora (Stripe, e-mail, terceiros). Em etapas:

1. listar os fluxos críticos;
2. escrever as frases describe/it de cada um (caminho feliz, erros, repetição,
   limites, acesso indevido);
3. mostrar as frases e esperar a confirmação;
4. ambiente de teste com a ferramenta do projeto e banco separado;
5. testes nas rotas, mock só de serviço externo, simultâneos com `Promise.all`;
6. E2E de fumaça só se aprovado;
7. rodar e listar bugs reais sem afrouxar teste;
8. um comando único.

Regras: proibido apagar, pular ou afrouxar teste; não mockar banco nem regra;
na dúvida sobre um teste, parar e perguntar.

### Análise (passo 1)

Stack: API Fastify (`api/src/server.js`) sobre PostgreSQL próprio, com RLS e
funções do banco fazendo as regras (`infra/supabase/migrations`, `infra/postgres`).
Já existe ferramenta de teste: `node:test` com PostgreSQL descartável criado
por `ferramentas/testar-postgres-local.py` (initdb temporário, nunca produção),
e testes de integração em `api/test/*.integration.mjs`.

Não há cadastro público: a conta da empresa é criada pela equipe Bopra
(`instalar.sh --criar-conta`), e as pessoas da equipe são cadastradas pela RT no
portal. Não há estoque; os limites são os do plano (unidades e membros) e as
faixas de código de lote.

Fluxos críticos encontrados (rota → por que é crítico):

| # | Fluxo | Rotas | Crítico por |
|---|---|---|---|
| F1 | Entrada e sessão | `POST /v1/web/acesso/entrar`, `GET /v1/web/acesso/sessao`, `POST /v1/web/acesso/sair`, `POST /v1/acesso/entrar`, `POST /v1/acesso/renovar`, `POST /v1/acesso/sair` | permissão |
| F2 | Recuperação de senha | `POST /v1/web/acesso/recuperar`, `POST /v1/web/acesso/redefinir` | permissão, e-mail |
| F3 | Cadastro de membros | `GET/POST /v1/portal/membros`, `PATCH /v1/portal/membros/:id`, `POST /v1/portal/acessos` | permissão, limite do plano |
| F4 | Unidades | `POST /v1/portal/unidades` | limite do plano |
| F5 | Assinatura e checkout | `GET /v1/portal/assinatura`, `POST /v1/portal/assinatura/checkout`, `POST /v1/portal/assinatura/portal`, `GET /v1/portal/assinatura/faturas` | dinheiro |
| F6 | Webhook de pagamento | `POST /v1/stripe/webhook` | dinheiro |
| F7 | Gravação de registros | `POST /v1/portal/alteracao`, `POST /v1/sincronizacao/alteracoes`, `POST /v1/sincronizacao/trilha` | dado de outro usuário, custos |
| F8 | Leitura do snapshot | `GET /v1/portal/snapshot`, `GET /v1/sincronizacao/snapshot` | dado de outro usuário, custos |
| F9 | Faixa de códigos de lote | `POST /v1/portal/lotes/faixa`, `POST /v1/lotes/faixa` | repetição simultânea |
| F10 | Arquivos de documentos e evidências | `POST/GET /v1/portal/documentos/:id/arquivo`, `POST /v1/portal/documentos/:id/download`, `GET /v1/files/ticket/:token`, `POST/GET /v1/anexos/:id/arquivo` | dado de outro usuário |

### Frases de comportamento (passo 2)

Aguardando a confirmação ou correção do proprietário (passo 3). Cada frase
segue "quando ..., então ...". Letras: (a) caminho feliz, (b) erro esperado,
(c) repetição, (d) limite, (e) acesso indevido.

#### F1 · Entrada e sessão

- (a) quando a pessoa entra com e-mail e senha corretos, então recebe o cookie de sessão e `GET /sessao` devolve a conta, a organização e o perfil dela.
- (a) quando o app entra, então recebe token de acesso e de renovação; ao renovar, o token antigo deixa de valer.
- (a) quando a pessoa sai, então a sessão é revogada e a próxima chamada com ela devolve 401.
- (b) quando a senha está errada ou o e-mail não existe, então a resposta é a mesma 401, sem dizer qual dos dois errou.
- (b) quando o membro está desativado, então não entra.
- (c) quando o mesmo token de renovação é usado duas vezes ao mesmo tempo, então só uma renovação vale.
- (d) quando há 6 tentativas de entrada em 15 minutos do mesmo IP, então a sexta recebe 429.
- (d) quando a sessão passou da validade, então a chamada devolve 401, mesmo com o token guardado.
- (e) quando uma sessão de outra pessoa é revogada, então a minha continua valendo, e vice-versa.

#### F2 · Recuperação de senha

- (a) quando a pessoa pede recuperação, então um e-mail com link único entra na fila (SMTP simulado) e o link permite definir a nova senha.
- (a) quando a senha é redefinida, então a senha antiga deixa de entrar e as sessões abertas são encerradas.
- (b) quando o e-mail não existe, então a resposta é igual à de um e-mail existente e nenhum e-mail sai.
- (b) quando a nova senha é fraca (menos de 12 caracteres), então é recusada.
- (c) quando o mesmo link é usado duas vezes (ou duas vezes ao mesmo tempo), então só o primeiro uso vale.
- (d) quando o link passou de 30 minutos, então é recusado.
- (e) quando o link de uma pessoa é usado, então só a senha dela muda.

#### F3 · Cadastro de membros e acessos

- (a) quando a RT cadastra um membro com perfil, unidades e módulos, então ele entra com a senha inicial e vê só as unidades e módulos liberados.
- (a) quando a RT muda o perfil ou desativa um membro, então a mudança vale na próxima chamada do membro.
- (b) quando quem cadastra é da equipe da cozinha ou cliente, então recebe 403.
- (b) quando o e-mail já existe ou a senha inicial é fraca, então é recusado sem criar nada.
- (c) quando a RT clica duas vezes em "Criar conta" (mesma operação), então só um membro é criado.
- (c) quando duas RTs cadastram ao mesmo tempo e só resta 1 vaga no plano, então só um cadastro passa.
- (d) quando o plano está no limite de membros ativos, então o cadastro é recusado com a mensagem do limite.
- (d) quando a avaliação ou a assinatura venceu, então cadastrar e alterar membros é bloqueado.
- (d) quando a RT tenta desativar a si mesma (último gestor), então é recusado.
- (e) quando a RT da empresa A tenta ler, alterar ou desativar um membro da empresa B, então recebe 404/403 e nada muda.
- (e) quando a RT tenta liberar acesso de um membro a uma unidade de outra empresa, então é recusado.

#### F4 · Unidades

- (a) quando a RT cria uma unidade dentro do limite do plano, então ela aparece no snapshot.
- (b) quando falta nome ou UF inválida, então é recusado.
- (b) quando quem cria não é gestor, então recebe 403.
- (c) quando a mesma criação chega duas vezes ao mesmo tempo, então só uma unidade é criada.
- (d) quando o plano está no limite de unidades (Essencial: 1), então é recusado.
- (e) quando a RT da empresa A tenta criar unidade na empresa B, então é recusado.

#### F5 · Assinatura e checkout (Stripe simulado)

- (a) quando a RT pede checkout de um plano, então recebe a URL de checkout da Stripe com o cliente e a organização certos.
- (a) quando a RT pede o portal de cobrança, então recebe a URL do portal do cliente dela.
- (b) quando o plano não existe, então 400 "Plano indisponível".
- (b) quando a avaliação ainda está ativa por mais de 49 horas, então o checkout é recusado (nada é cobrado antes do fim da avaliação).
- (b) quando quem pede é membro sem perfil de gestão, então recebe 403.
- (c) quando a RT clica duas vezes em checkout, então recebe a mesma sessão de checkout, e a Stripe é chamada com a mesma chave de idempotência.
- (c) quando dois checkouts do mesmo plano chegam ao mesmo tempo, então existe uma só sessão aberta.
- (c) quando há checkout aberto para outro plano, então o novo é recusado até o primeiro expirar.
- (d) quando o preço na Stripe está inativo, não é recorrente ou não é BRL, então 409 sem criar sessão.
- (d) quando a empresa nunca teve cobrança, então o portal responde 409 e as faturas vêm vazias.
- (e) quando a RT da empresa A pede faturas ou portal, então só vê os da empresa A, nunca os da B.

#### F6 · Webhook de pagamento (Stripe simulado)

- (a) quando chega `checkout.session.completed` pago e assinado, então a assinatura da empresa fica ativa no plano pago.
- (a) quando chega `customer.subscription.updated` ou `deleted`, então o plano e o status da empresa acompanham.
- (a) quando chega `invoice.payment_failed`, então a empresa fica em atraso e o acesso segue a regra de inadimplência.
- (b) quando a assinatura é inválida ou o corpo foi alterado, então 400 e nada muda.
- (b) quando o evento é de outro ambiente (teste x produção) ou outra versão de API, então 400.
- (b) quando a assinatura recuperada pertence a outro cliente Stripe, então 400 e nada muda.
- (c) quando o mesmo evento chega duas vezes (ou duas vezes ao mesmo tempo), então é aplicado uma vez só.
- (c) quando eventos chegam fora de ordem (um `updated` antigo depois de um novo), então vale o estado mais recente.
- (d) quando o evento é de tipo que o Bopra não usa, então responde "ignorado" sem mudar nada.
- (e) quando o evento é do cliente Stripe da empresa A, então só a empresa A muda.

#### F7 · Gravação de registros (portal e app)

- (a) quando o membro grava um registro (medição, lote, não conformidade) na unidade e no módulo liberados, então ele aparece no snapshot com versão 1 e autoria dele.
- (b) quando a versão base está desatualizada, então é recusado com "versão conflitante" e nada é sobrescrito.
- (b) quando o corpo é inválido, então é recusado.
- (c) quando a mesma operação (mesmo id) é reenviada, então o resultado é o mesmo e o registro não duplica.
- (c) quando duas pessoas gravam o mesmo registro ao mesmo tempo com a mesma versão base, então só uma grava e a outra recebe conflito.
- (c) quando o mesmo item do roteiro é respondido em duas visitas, então são duas respostas diferentes.
- (d) quando a avaliação ou a assinatura venceu, então gravar é bloqueado e a leitura continua.
- (d) quando a medição é de equipamento inativo, ou o lote está fora da faixa reservada, então é recusado.
- (e) quando a equipe da cozinha ou o cliente envia preço ou custo, então é recusado (campo financeiro não permitido).
- (e) quando o membro grava em unidade ou módulo não liberado, ou em registro de outra empresa, então é recusado e nada muda.

#### F8 · Leitura do snapshot

- (a) quando a RT lê o snapshot, então recebe todos os registros das unidades da empresa, com custos.
- (b) quando não há sessão válida, então 401.
- (d) quando a avaliação venceu, então a leitura continua permitida (só a escrita é bloqueada).
- (e) quando a equipe da cozinha ou o cliente lê, então não vê preço nem custo.
- (e) quando o membro lê, então só vê as unidades e os módulos liberados para ele, nunca registro de outra empresa.

#### F9 · Faixa de códigos de lote

- (a) quando a unidade reserva uma faixa, então recebe início e fim sem sobrepor faixas anteriores.
- (c) quando duas reservas chegam ao mesmo tempo para a mesma unidade e data, então as faixas não se sobrepõem.
- (c) quando a mesma reserva é reenviada (mesma operação), então devolve a mesma faixa.
- (d) quando a quantidade é zero, negativa ou acima do máximo, então é recusada.
- (e) quando a faixa é pedida para unidade de outra empresa ou sem o módulo de validades, então é recusada.

#### F10 · Arquivos de documentos e evidências

- (a) quando a RT envia o PDF de um documento, então ele fica guardado e o download devolve os mesmos bytes.
- (b) quando o arquivo não é PDF de verdade ou passa do tamanho máximo, então é recusado.
- (c) quando o mesmo envio é repetido, então não duplica o arquivo.
- (d) quando o ticket de download é usado depois de vencer, ou pela segunda vez, então é recusado.
- (e) quando uma pessoa de outra empresa pede o arquivo, o ticket ou a evidência, então recebe 404 e nenhum byte.

### Situação

O proprietário recebeu as frases e pediu para registrar e seguir para o
próximo teste da rodada, sem confirmar nem corrigir. Por isso os testes ainda
não foram escritos: pelo passo 3, as frases precisam da confirmação dele antes.

Perguntas abertas para a confirmação:

1. **Inadimplência (F6):** quando a fatura falha, a regra atual libera a
   leitura e bloqueia a gravação. Confirmar.
2. **Avaliação (F5):** o checkout fica bloqueado enquanto faltam mais de 49
   horas de avaliação. Confirmar.
3. **E2E de fumaça (passo 6):** fazer ou não o teste da entrada no portal até
   o checkout (não há cadastro público).

Pendente: passo 3 (confirmação) e passos 4 a 8 (ambiente, testes nas rotas,
E2E opcional, rodada com lista de bugs, comando único).

## Teste 2 — refatoração segura em camadas

### Pedido

Dividir um arquivo grande em camadas (UI, regra de negócio, acesso a dados)
sem mudar comportamento: mapear, apontar dependências cruzadas, duplicação e
estado global, propor a estrutura no padrão do projeto (sem framework novo),
planejar passos pequenos que mantêm nomes públicos, garantir testes de
caracterização antes do passo 1 e executar um passo por vez rodando os testes.
Regras: não corrigir bugs nem mudar regra (anotar numa lista), não renomear
rotas, props públicas ou colunas, e mostrar o plano esperando o OK.

O pedido veio com `[CAMINHO DO ARQUIVO]` sem preencher. Foi escolhido
`site/portal/portal.js`: o maior arquivo do projeto (198 KB, 1.233 linhas
longas, uma IIFE só) e o mais alterado no mês. Se o proprietário quiser outro
arquivo, o plano é refeito para ele.

### Mapa (passo 1)

Camadas: (a) UI, (b) regra de negócio, (c) dados e serviços externos.

| Trecho | Linhas | Camada |
|---|---|---|
| Boot da tela de entrada, token de recuperação, botão local | 2–34 | a (+c) |
| Datas e formatos (`today`, `plusDays`, `formatDate`, `formatMoney`…) | 35–48 | b |
| `escapeHtml` | 41 | a |
| `defaultData` (demo) e `loadData` | 49–125 | c |
| Rótulos, refs de DOM, `memberManager` | 128–136 | a/c |
| Perfis, escopo, filtros (`accessByRole`, `scopeKey`) | 137–150 | b |
| `persist`, `getSession`/`setSession`/`removeSession` | 152–155 | c |
| `currentPerson`, `isAllowed`, `scopedUnits`, `inScope` | 156–162 | b |
| Seletor de unidade, `updateIdentity` | 163–176 | a (+c) |
| `statusClass` (severidade por regex) | 177–183 | b |
| Pedaços de HTML (`pill`, `pageHeader`, `button`…) | 184–190 | a |
| Telas: painel, rotinas, NCs, plano de ação, agenda | 192–277 | a (+b no painel e na agenda) |
| `accountReportData`, `REPORT_DOCS`, `reportDocument` | 278–341 | b |
| Telas: relatórios, unidades, lotes, temperaturas, documentos, produtos, equipe | 342–441 | a (+b em relatórios, lotes, temperaturas, documentos) |
| `canWriteAccountAction` (permissão por ação) | 442–460 | b |
| `render` (monta a tela e esconde botões por permissão) | 461–485 | a (+b) |
| `enterDemo`, `enterAccount`, `restoreAccount`, `refreshPlanBanner` | 486–546 | c (+a, +b) |
| `toast`, navegação, menu, animação, campos de formulário | 547–577 | a |
| `unitRecord`, `personRecord`, `greeting`, `rejectionMessage`, `unitNames` | 583–612 | b |
| `saveAccountChange` (grava, recarrega o snapshot, re-renderiza) | 587–597 | c (+a) |
| `openForm` (diálogo genérico) | 598–606 | a |
| Formulários `open*` (NC, acesso, temperatura, equipamento, unidade, visita, ficha, documento, compromisso, senha) | 613–952 | a+b+c misturados |
| Assinatura (`SaniflowBilling.open`) | 953–958 | c |
| `handleAction`: despachante com cerca de 70 ramos `if(action...)`, vários com formulário inline (ficha técnica com 60 linhas, insumo, lote) | 959–1168 | a+b+c |
| `downloadCsv`, `applyFilters`, busca global | 1169–1192 | a+b |
| Ouvintes de eventos, envio do login, inicialização | 1193–1232 | a/c |

### Dependências cruzadas, estado global e duplicação (passo 2)

**Estado global mutável:** `data` e `account` (reatribuídos em `enterDemo` e
`enterAccount`, lidos por quase tudo), `currentView`, `activeUnitId` (também
salvo na sessão), `activeModelTab`, `recoveryToken`, `subscriptionPlan`, e os
objetos `temperatureFilters`, `reportFilters` e `fallbackSession`. Como `data` e
`account` são reatribuídos, outro arquivo não pode só importar o valor: precisa
de getters ou de um objeto de estado único (o `members.js` já usa getters).

**Dependências que travam a separação:**
- `render` é chamado de uns 25 lugares, inclusive de `enterAccount`, que é chamado por `saveAccountChange`, `openMemberAccess`, `openAccountUnit` e `memberManager.refreshSnapshot`: um ciclo dados → tela.
- `toast` é usado em todas as camadas; `inScope`, `scopedUnits` e `currentPerson` dependem do estado.
- Ordem implícita: `memberManager` usa funções declaradas depois (hoisting), `unitNames` é const (TDZ), a inicialização precisa ser a última.
- Globais de `window`: `BopraDeployment`, `SaniflowPortalApi`, `SaniflowMembers`, `SaniflowBilling`, `BopraRelatorios`, `SaniflowPlans`.
- O despachante depende da ordem dos ramos (o caso com conta antes do caso demo) e de `slice(N)` com tamanho fixo do prefixo da ação.
- Um único `<dialog>` é compartilhado pelo portal, `members.js` e `billing.js`.

**Duplicação:** formatação em °C (3 lugares), média de notas (3),
nome da organização (5), checagem `writeUnitsByModule?.X?.includes(unitId)`
(8 lugares, além de `canWriteAccountAction`), "em aberto" (`status!=='Concluída'`,
6), "fora da faixa" com duas regras diferentes (regex em 198 e `==='Acompanhar'`
em 4 lugares), recarregar snapshot + `enterAccount` + toast (4), idempotência
por `operationId` (2), opções de unidade nos filtros (4), cabeçalho de diálogo (7),
lista de medidas (2) e tipos de compromisso (2).

### Estrutura proposta (passo 3)

No padrão que o portal já usa: arquivos JS clássicos com `defer`, cada um
expondo um objeto em `window` (como `portal-api.js`, `members.js`,
`billing.js`, `relatorios-pdf.js`). Sem bundler, sem framework, sem biblioteca.

| Arquivo novo | Camada | Conteúdo |
|---|---|---|
| `site/portal/portal-formatos.js` | utilitário | datas, formatos, `escapeHtml`, remoção de acentos |
| `site/portal/portal-estado.js` | estado | `data`, `account`, `currentView`, `activeUnitId`, filtros e sessão, com getters e setters |
| `site/portal/portal-regras.js` | b | perfis e permissões (`canWriteAccountAction`, `isAllowed`, escopo), `statusClass`, "em aberto", "fora da faixa", pendências do painel, `accountReportData`, `reportDocument`, linhas do CSV, `rejectionMessage` |
| `site/portal/portal-dados.js` | c | sessão e localStorage, `persist`, `enterDemo`/`enterAccount`/`restoreAccount`, `saveAccountChange`, assinatura |
| `site/portal/portal-telas.js` | a | pedaços de HTML e os renderizadores das 12 áreas |
| `site/portal/portal-formularios.js` | a (+ chamadas às regras e aos dados) | `openForm` e os formulários `open*`, incluindo os que hoje estão inline no despachante |
| `site/portal/portal.js` (mesmo nome) | a | despachante de ações, ouvintes de eventos, envio do login e inicialização |

A ordem dos `<script defer>` em `index.html` segue a dependência: formatos →
estado → regras → dados → telas → formulários → portal. Nenhuma rota, string de
ação (`data-action`), id, classe CSS ou chave de armazenamento muda.

### Plano em passos pequenos (passo 4)

Cada passo move um pedaço só, mantém os nomes, troca o `?v=` dos scripts e
termina com `npx e2e run` (suíte completa, desktop e celular) e a conferência
`ferramentas/testar-vercel.mjs`. Se um passo quebrar, ele é desfeito antes do
próximo.

0. **Testes de caracterização** (antes de mover qualquer coisa) para o que os
   e2e de hoje não cobrem: recuperação e redefinição de senha, sair da conta,
   troca de perfil na demo, seletor de unidade, busca global, folha de produção,
   revisão de ficha técnica, formulários da demo e o conteúdo exato dos CSVs
   (inclusive como sai hoje uma temperatura negativa).
1. Mover datas, formatos e `escapeHtml` para `portal-formatos.js`.
2. Criar `portal-estado.js` com getters e setters e trocar os acessos diretos a `data`, `account` e demais variáveis.
3. Mover permissões e escopo (`accessByRole`, `isAllowed`, `inScope`, `canWriteAccountAction`, `unitNames`) para `portal-regras.js`.
4. Mover `statusClass`, "em aberto", "fora da faixa" e `rejectionMessage` para `portal-regras.js`, sem unificar as duas regras de "fora da faixa" (isso mudaria comportamento; vai para a lista).
5. Mover `accountReportData`, `REPORT_DOCS` e `reportDocument` para `portal-regras.js`.
6. Mover sessão, `persist`, `defaultData` e `loadData` para `portal-dados.js`.
7. Mover `enterDemo`, `enterAccount`, `restoreAccount`, `refreshPlanBanner` e `saveAccountChange` para `portal-dados.js`, com `render` e `toast` passados por injeção (quebra o ciclo dados → tela).
8. Mover os pedaços de HTML e as telas, uma área por vez (12 subpassos), para `portal-telas.js`.
9. Mover `openForm` e os `open*` para `portal-formularios.js`, um formulário por vez.
10. Tirar os formulários inline do despachante (ficha técnica, insumo, lote, demo) para `portal-formularios.js`, um por vez, deixando no despachante só a chamada.

### Bugs encontrados na leitura (não corrigidos, por regra da refatoração)

Lidos no código, ainda não reproduzidos no navegador. Pela regra do
`CLAUDE.md`, cada um precisa ser confirmado com e2e + Jev antes de virar
correção, fora desta refatoração.

1. Código morto: ramos `account?` que nunca rodam (1004–1005, 993, 1149, 1204).
2. CSV de temperaturas: o escape contra fórmula transforma `-18.5` em `'-18.5` (1169, 968), justamente nos congeladores.
3. Baixa de lote pode cair no lote errado quando o código não está no escopo (1040, 458), e o código do lote pode não ser único.
4. "Revisões próximas" de documentos conta um a menos que os documentos marcados "Renovar" (417). Validado com e2e: o servidor manda o status; a leitura original ("nunca manda") estava errada.
5. Primeiros passos: "Registre a primeira temperatura" fica concluído se houver lotes (238).
6. Duas regras diferentes para mostrar "Novo check-in" (247 e 456).
7. Na demo, ids de ação e de NC podem colidir (`A-046`) (616, 1052).
8. `today` fixado no carregamento: aba aberta depois da meia-noite mostra datas de ontem (35–38).
9. Status de lote da demo nunca gera "Vence em 1 dia" (1037).
10. Sair da conta não limpa os dados da organização da memória (984).
11. Filtros rodam duas vezes (eventos `input` e `change`), com dois `render` no relatório (1199, 1203).
12. Folha de produção quebra se a ficha não tiver etapas ou utensílios (803–812).

### Situação

O proprietário recebeu o mapa e o plano e pediu para registrar e seguir para o
próximo teste da rodada, sem dar o OK. Pela regra do pedido, nenhuma linha do
`portal.js` foi movida.

Pendente: OK do plano (ou troca do arquivo), passo 0 (testes de caracterização)
e passos 1 a 10, um por vez, com a suíte e2e ao fim de cada um.

## Teste 3 — auditoria de segurança

### Pedido

Partir do princípio de que tudo que está no navegador pode ser lido e alterado.

1. Listar as regras de negócio que existem só no front (preço, desconto,
   permissão, papel de admin, limite de plano, validação) e propor levar cada
   uma para o servidor, que recalcula.
2. Achar segredos no front e em variáveis de ambiente públicas, classificar
   cada um (público por design ou secreto) e dizer quais precisam de rotação.
3. Banco: (a) tabelas com RLS desligado; (b) explicar cada policy em
   português; (c) policies permissivas (`USING(true)`, `WITH CHECK(true)`, sem
   `auth.uid()`); (d) propor policies mínimas, com campos sensíveis alterados
   só pelo servidor; (e) confirmar que a chave `service_role` nunca chega ao
   navegador.
4. Relatório final: achado, risco (alto/médio/baixo), arquivo e linha,
   correção proposta.

Regras: primeiro só o relatório, sem alterar nada. Depois, as correções uma
por vez, com migration separada para as policies, esperando OK em cada uma.
Não desligar nenhuma proteção existente para "fazer funcionar".

### Como foi verificado

- Banco: um PostgreSQL 16 descartável com o `infra/postgres/bootstrap.sql` e
  todas as migrations de `infra/supabase/migrations` aplicadas, consultado no
  catálogo (`pg_class`, `pg_policies`, `pg_proc`, grants). Nada foi alterado no
  repositório nem no banco de produção.
- Front e segredos (`site/`, `site/portal/`, apps Android e iOS, histórico do
  git): levantamento em andamento; entra aqui quando terminar.

### Arquitetura que importa para a auditoria

- O navegador só fala com a API (`api/src`). Não existe PostgREST nem acesso
  direto ao banco: a API entra como `bopra_api` e, por pedido, assume o papel
  `authenticated` com as claims do JWT (`api/src/postgres/backend.js:39`).
- Só o `postgres` é superusuário ou tem `bypassrls`. Fazem login apenas
  `bopra_api` e `bopra_auth`; `anon`, `authenticated`, `service_role`, o
  worker de cobrança e os validadores não fazem login.

### 3a · Tabelas com RLS desligado

| Tabela | Quem tem acesso |
|---|---|
| `app_private.lot_code_claims`, `lot_ranges`, `lot_sequence_counters`, `notification_log`, `organization_trials` | ninguém exposto: sem grant a `anon` nem `authenticated`; só funções do servidor |
| `auth.download_tickets`, `mail_outbox`, `recovery`, `sessions`, `used_refresh`, `users` | só `bopra_auth` (serviço de login) |
| `storage.buckets` | sem grant a `anon` nem `authenticated` |

RLS ligado mas sem policy (logo, ninguém lê nem escreve fora das funções do
servidor): `app_private.billing_accounts`, `billing_events`,
`document_approvals`, `evidence_uploads`, `member_requests`, `plan_capacity`.

### 3b · Cada policy em português

Todas valem só para `authenticated`. Em toda tabela exposta há ainda a
`saniflow_active_session` (restritiva): sem sessão ativa no servidor, nenhuma
linha passa, mesmo com JWT válido (`20261003006000_active_sessions.sql:168`).

| Tabela | Policy | O que permite |
|---|---|---|
| `organizations` | `organizations_member_read` | ler a organização da qual a pessoa é membro |
| `organization_memberships` | `organization_memberships_member_read` | ler o próprio vínculo e os vínculos da organização de que é membro |
| `unit_memberships` | `unit_memberships_member_read` | ler o próprio acesso a unidades; o gestor lê o de todos |
| `units` | `units_assigned_read` | ler só as unidades a que a pessoa tem acesso |
| `profiles` | `profiles_self_or_manager_read` | ler o próprio perfil; o gestor lê o da equipe |
| `profiles` | `profiles_self_name_update` | alterar só o próprio perfil, e o grant só libera a coluna `display_name` (`20260927000000_security_foundation.sql:591`) |
| `synced_records` | `synced_records_unit_read` | leitura direta só para gestor, nas unidades que pode ler |
| `synced_records` | `saniflow_record_parent_scope` (restritiva) | resposta de visita, não conformidade e anexo só aparecem se o registro pai estiver visível |
| `record_versions` | `record_versions_unit_read` + `saniflow_version_parent_scope` | o mesmo, para o histórico de versões |
| `audit_events` | `audit_events_scope_read` | só gestor, e só eventos das unidades que pode ler |
| `storage.objects` | `saniflow_document_read/insert`, `saniflow_evidence_read/insert` | ler e enviar arquivo só no bucket certo e só se a regra de acesso ao documento ou à evidência permitir |
| `storage.object_data` | `object_bytes_read` | ler os bytes só de um arquivo que a pessoa já consegue ver em `storage.objects` (`infra/postgres/platform.sql:29`) |

Quem não é gestor lê registros pela view `public.accessible_synced_records`
(`20261003011000_evidence_access.sql:297`): ela filtra por sessão ativa,
permissão por unidade e entidade, evidência e registro pai, e entrega o corpo
sem os campos de custo a quem não é gestor.

Escrita: nenhuma tabela tem grant de INSERT/UPDATE/DELETE para
`authenticated`, exceto `storage.objects` (INSERT com a policy acima) e
`profiles.display_name`. Toda gravação passa por funções do servidor
(`apply_portal_change`, `apply_sync_batch`, `save_*`, `reserve_lot_range`,
`prepare_member_creation`, `finalize_member_creation`, `store_private_file`),
e todas as que foram conferidas checam sessão ativa, membro ou gestor e
`auth.uid()` antes de agir.

### 3c · Policies permissivas

Nenhuma. Não há `USING(true)` nem `WITH CHECK(true)`, e nenhuma policy vale
para `anon`.

### 3e · `service_role`

O papel existe no banco (herança do bootstrap), mas não faz login e não tem
grant nas tabelas; a API não usa chave `service_role` e não há PostgREST. A
conferência de que nenhum valor secreto aparece no front, nos apps e no
histórico do git faz parte do levantamento em andamento.

### Preço e plano (parte do item 1 já conferida)

O navegador manda só o nome do plano; o servidor traduz para o preço da Stripe
pela `STRIPE_PRICE_MAP` e recusa plano desconhecido
(`api/src/stripe-billing.js:93-94`, `:179`). O status de cobrança exige gestor
(`billing_status_before_native`).

### Relatório (parte do banco)

| # | Achado | Risco | Arquivo e linha | Correção proposta |
|---|---|---|---|---|
| S1 | A view `accessible_synced_records` roda com a permissão do dono (sem `security_invoker`), então a proteção depende só do filtro escrito nela; hoje o filtro está correto | baixo | `infra/supabase/migrations/20261003011000_evidence_access.sql:297` | manter (ligar `security_invoker` cortaria a leitura de quem não é gestor); acrescentar teste que prova que membro sem acesso à unidade não vê a linha nem o custo |
| S2 | `api_readiness()` e `api_readiness_v2()` podem ser chamadas por `anon`; devolvem só um booleano de prontidão do schema | baixo | `infra/supabase/migrations/20261003018000_lot_range_readiness.sql:39` | aceitável; opcionalmente restringir a `bopra_api` se o health check não precisar de `anon` |
| S3 | `FORCE ROW LEVEL SECURITY` desligado; o dono das tabelas (`postgres`) passa por cima do RLS | baixo | todas as tabelas expostas | a API não conecta como dono, então hoje não é explorável; ligar `FORCE` em migration separada como defesa em profundidade |
| S4 | 12 tabelas internas (`app_private`, `auth`, `storage.buckets`) com RLS desligado | baixo | `infra/postgres/bootstrap.sql`, migrations de `app_private` | ligar RLS sem policy (nada muda para as funções do servidor, que são `SECURITY DEFINER`); se um grant for dado por engano no futuro, continua fechado |

Nenhum achado alto ou médio no banco.

### Item 1 · Regras de negócio que existem só no front

Levantamento lendo o servidor e o SQL (não roda no navegador: o que importa é o
que a API aceita quando alguém a chama direto). O achado de temperatura foi
conferido de novo no SQL.

| Regra | O servidor garante? |
|---|---|
| Preço do plano, limite de unidades e de membros, trial e bloqueio por assinatura vencida, quem gerencia a assinatura | sim |
| Permissão por módulo e unidade, catálogos só para gestor, faixa do equipamento, esconder custo de quem não é gestor | sim |
| Código e faixa de lote, baixa de lote, documentos, compromissos, senha forte | sim |
| Avaliação "fora da faixa" da temperatura | **parcial** (T1) |
| Fechamento de não conformidade e ordem dos estados | **parcial** (T2) |
| Exclusão de registros por perfil | **não** (T3) |
| Autoria (`autorNome`, `acaoAutorNome`) | **parcial** (T4) |
| Validade do lote depois do registro | **não** (T5) |

### Item 2 · Segredos

Nenhum segredo real versionado nem no histórico do git (buscados `sk_live`,
`rk_live`, `pk_*`, `whsec_` reais, `AKIA`, `ghp_`, `xox*`, `AIza`,
`BEGIN PRIVATE KEY`). O que existe:

| O quê | Onde | Classe | Rotacionar? |
|---|---|---|---|
| Conta de teste `teste@example.invalid` | `site/portal/portal.js:30-31` (só em localhost) | fixture fictícia | não |
| `sk_test_ci123`, `whsec_ci123`, chave de e-mail de CI | `.github/workflows/supabase-local.yml:181-182` | fixtures de CI | não |
| `rk_test_fixture`, `whsec_fixture`, JWTs de teste | `api/test/*`, `api/scripts/localhost-app.mjs:93` | fixtures | não |
| Segredos do ambiente local de teste | `tmp/teste-local/etc/*.env` (fora do git) | secretos, só locais | não |
| URLs da API nos apps, domínio, contato, chave IndexNow | `android/app/build.gradle.kts:72`, `ios/.../SaniflowApp.swift:111`, `ferramentas/publicar-site.mjs` | públicos por design | não |
| Assinatura Android | `android/app/build.gradle.kts:14-51` lê do ambiente | sem valor no repo | não |

Nada a rotacionar. Segredos da Stripe, do banco e do Auth vivem só no ambiente
da API (`api/src/stripe-billing.js:32-63`).

### Relatório completo

| # | Achado | Risco | Arquivo e linha | Correção proposta |
|---|---|---|---|---|
| T1 | A medição de temperatura grava `dentroDaFaixa`, `minimo` e `maximo` mandados pelo cliente quando vem pela rota de sincronização ou quando o corpo traz `acaoCorretiva`; uma leitura fora da faixa pode ser registrada como "dentro" e o alerta por e-mail não sai | **alto** | `infra/supabase/migrations/20260927000000_security_foundation.sql:1346`; alertas em `claim_temperature_alerts` | recalcular sempre no servidor a partir do equipamento; para o modo offline, guardar a faixa capturada só se bater com uma versão real do equipamento, e marcar divergência em vez de confiar |
| T2 | NC criada sem `situacaoAcao` (padrão do portal) aceita `fechada:true` de qualquer pessoa com o módulo `visitas`; e não há ordem de estados (equipe tira uma NC de EM_VERIFICACAO) | **alto** | `security_foundation.sql:1006-1040`; `site/portal/portal.js:626-629`, `:1052` | exigir gestor para fechar NC em qualquer forma; grafo de transições permitido no servidor |
| T3 | Exclusão de medição, lote, NC e compromisso exige só a versão e o módulo; equipe pode apagar pela API | médio | `20261003001000_require_sync_base_version.sql:82`; `security_foundation.sql:925` | exclusão só para gestor (o histórico em `record_versions` continua) |
| T4 | Autoria livre: `acaoAutorNome` na criação da medição e `autorNome` em registros pela rota de sync | médio | `security_foundation.sql:930-947`; `valid_lot_optional_metadata` | o servidor preenche a autoria com o perfil de `auth.uid()` em toda rota |
| T5 | `venceEmIso` do lote pode ser estendido depois do registro | médio | `20261003017000_lot_range_allocation.sql:235-239` | validade imutável depois de criada (ou só gestor altera, com motivo) |
| S1 | A view `accessible_synced_records` depende só do filtro escrito nela (hoje correto) | baixo | `20261003011000_evidence_access.sql:297` | manter; teste que prova que membro sem acesso não vê a linha nem o custo |
| S2 | `api_readiness*` podem ser chamadas por `anon` (só um booleano) | baixo | `20261003018000_lot_range_readiness.sql:39` | aceitável; opcionalmente restringir |
| S3 | `FORCE ROW LEVEL SECURITY` desligado | baixo | tabelas expostas | ligar `FORCE` em migration separada |
| S4 | 12 tabelas internas com RLS desligado | baixo | `infra/postgres/bootstrap.sql`, migrations de `app_private` | ligar RLS sem policy |
| O1 | `plan_capacity.price_id` nasce vazio; sem o UPDATE manual toda organização fica com o limite do Essencial | baixo (operacional) | `infra/supabase/README.md:281-287` | preencher pela configuração do deploy |
| O2 | CNPJ sem checagem de dígito verificador (nem no front nem no servidor) | baixo | `site/portal/portal.js:724-726`, `api/src/server.js:776` | validar o dígito no servidor |

Observação: T1 é em parte desenho do produto (o celular sem rede guarda a
avaliação feita na hora da leitura). A correção precisa manter esse caso.

### Situação

- Relatório completo. Nada foi alterado.
- Ordem sugerida das correções, uma por vez com OK: T1, T2, T3, T4, T5; depois
  S3 e S4 em migration separada só de policies e RLS; S1, O1 e O2 por último.

## Teste 4 — idempotência de webhooks e pagamentos

### Pedido

Todo webhook e todo endpoint de pagamento aceitam repetição sem efeito
duplicado. (1) listar webhooks e endpoints que cobram, liberam plano, creditam
saldo ou mandam e-mail transacional; (2) webhooks: assinatura verificada com o
corpo bruto antes de tudo, tabela de eventos processados com o ID como chave
única, gravar o ID primeiro e responder 200 se já existir, não depender da
ordem (buscar o estado atual no gateway), responder 2xx rápido e mandar o
pesado para fila se já houver; (3) chamadas ao gateway com idempotency key
gerada uma vez por operação e reaproveitada; (4) endpoints que criam pedido ou
pagamento aceitam `Idempotency-Key` e devolvem a mesma resposta; (5) testes
com o mesmo evento 2 vezes, e 2 vezes ao mesmo tempo, provando um só efeito.

Regras: mostrar o plano antes de alterar código; não mudar valores, preços
nem regras de cobrança; não usar dado pessoal (e-mail, CPF) como chave.

### Mapa (passo 1)

| O quê | Onde | Efeito |
|---|---|---|
| Webhook Stripe `POST /v1/stripe/webhook` | `api/src/stripe-billing.js:217` | atualiza assinatura e libera ou bloqueia o plano; marca risco (disputa, reembolso, fraude) |
| `POST /v1/portal/assinatura/checkout` | `stripe-billing.js:92` | cria cliente e sessão de checkout na Stripe |
| `POST /v1/portal/assinatura/portal` | `stripe-billing.js:198` | cria sessão do portal de cobrança da Stripe (não cobra) |
| `GET /v1/portal/assinatura`, `/faturas` | `stripe-billing.js:86`, `:206` | só leitura |
| E-mail de boas-vindas | `api/src/member-management.js:59` | na criação de membro |
| E-mail de recuperação de senha | `api/src/server.js:678` | a cada pedido (limite de taxa) |
| Alerta de temperatura e resumo de validades | `api/src/notificacoes/alertas.js:21`, `:38` | enfileirados pelo servidor |
| Envio da fila de e-mail | `api/src/postgres/mail.js:28-50` (`auth.mail_outbox`) | entrega SMTP com novas tentativas |

Não há crédito de saldo, cobrança avulsa nem reembolso feitos pelo app.

### O que já existe e o que falta

| Item | Situação hoje |
|---|---|
| 2a assinatura com corpo bruto | **feito**: parser só deste webhook guarda os bytes (`stripe-billing.js:215-216`); `constructEvent` com tolerância de 300 s antes de qualquer leitura (`:218`); confere ambiente e versão da API |
| 2b tabela de eventos | **feito**: `app_private.billing_events` com `event_id` como chave primária (`20261003010000_stripe_billing.sql:28`) |
| 2c gravar o ID primeiro | **diferente, e mais seguro**: o ID é gravado na mesma transação que aplica o efeito (`:100-104`), então não existe "ID gravado e efeito perdido". Repetição já processada responde 200 sem ler a Stripe de novo (testado em `stripe-postgres.integration.mjs:128`). **Lacuna**: duas entregas simultâneas do mesmo cliente: a segunda bate no lease e responde **500** genérico (`:124`); a Stripe reenvia e aí recebe 200 |
| 2d não depender da ordem | **feito**: a assinatura é buscada na Stripe na hora (`stripe-billing.js:239`) e o lease por cliente serializa o processamento |
| 2e responder rápido | processamento curto (uma leitura na Stripe e uma chamada SQL); não há fila para cobrança no projeto, só a fila de e-mail. Manter síncrono |
| 3 chave nas chamadas ao gateway | **feito** para criar cliente (`saniflow-customer-<id da organização>`, `:105`) e checkout (`saniflow-checkout-<intenção>`, UUID gerado no banco por operação e reaproveitado nas novas tentativas, `:190`). **Falta** no portal de cobrança (`:202`, não cobra) |
| 4 `Idempotency-Key` do cliente | **não existe**. O checkout já é idempotente pela intenção reservada por organização (chamadas repetidas devolvem a mesma sessão aberta, testado em `stripe-postgres.integration.mjs:159`), mas não lê o header |
| E-mail de boas-vindas | **lacuna lida no código, não reproduzida**: duas chamadas simultâneas com o mesmo `operacaoId` podem enfileirar o e-mail duas vezes (o envio fica fora da transação que conclui o cadastro) |
| Fila de e-mail | entrega "pelo menos uma vez": se o processo cair entre o envio SMTP e a marcação de entregue, o e-mail sai de novo. Linhas presas com `for update skip locked`, então dois workers não pegam a mesma |
| Alertas | **feito**: `app_private.notification_log` com chave (tipo, organização, referência) e enfileiramento na mesma transação |

Nenhuma chave usa dado pessoal: organização, intenção, operação e evento são
UUIDs ou IDs da Stripe.

### Plano (nada alterado ainda)

1. **Testes primeiro** (item 5), no Postgres real de
   `api/test/stripe-postgres.integration.mjs` com a Stripe simulada:
   - o mesmo evento 2 vezes em sequência → 1 linha em `billing_events`, 1
     leitura da assinatura, 1 mudança de estado;
   - o mesmo evento 2 vezes ao mesmo tempo → 1 efeito; nenhuma resposta 500;
   - eventos fora de ordem (`updated` antes de `created`) → estado final igual
     ao da Stripe;
   - checkout chamado 2 vezes ao mesmo tempo com a mesma `Idempotency-Key` →
     1 sessão, mesma resposta; mesma chave com outro plano → 422;
   - criação de membro 2 vezes ao mesmo tempo com o mesmo `operacaoId` → 1
     e-mail de boas-vindas na fila (em `member-postgres.integration.mjs`).
   Os que falharem mostram as lacunas acima.
2. **Webhook concorrente** (2c): quando o lease estiver ocupado, responder
   `409` com `Retry-After` em vez de 500 genérico. Não responder 200 nesse
   caso: se a primeira entrega falhar depois, a Stripe consideraria o evento
   entregue e o efeito se perderia. A gravação do ID continua na mesma
   transação do efeito.
3. **Migration separada** `app_private.idempotency_keys` (organização, chave
   UUID, rota, hash do corpo, resposta, criada em; chave única
   organização+rota+chave; limpeza depois de 24 h).
4. **`Idempotency-Key` no checkout e no portal de cobrança** (item 4): a API
   lê o header (UUID v4), grava antes de chamar a Stripe e devolve a mesma
   resposta se repetir; corpo diferente com a mesma chave → 422. Por baixo
   continua valendo a intenção de checkout que já existe.
5. **Portal**: `site/portal/billing.js` gera a chave uma vez por clique em
   "Assinar" e a reaproveita nas novas tentativas desse clique; e2e com o Jev
   cobrindo o duplo clique.
6. **Chave na Stripe para o portal de cobrança** (item 3): a mesma
   `Idempotency-Key` do passo 4 vai como `idempotencyKey` na chamada.
7. **Boas-vindas**: enfileirar na mesma transação de `finalize_member_creation`
   só quando a conclusão for nova (migration separada).
8. Rodar a suíte da API, as integrações com Postgres, o `npx e2e run` e o CI.

Não muda preço, valor, plano nem regra de cobrança. A fila de e-mail continua
"pelo menos uma vez" (o SMTP não tem chave de idempotência); fica anotado.

### Situação

Mapa e plano feitos. Esperando OK antes do passo 1.

## Teste 5 — condições de corrida

### Pedido

Achar e corrigir race conditions. (1) listar todo "ler, decidir e gravar"
(pedido, estoque, cupom, saldo, créditos, vagas, convites, contadores, recurso
limitado); (2) dizer em uma frase o que acontece com 2 requisições iguais no
mesmo milissegundo; (3) corrigir no banco, nesta ordem: constraint única,
operação atômica, transação com lock da linha; (4) no front, desabilitar o
botão durante o envio, só como conforto; (5) para cada correção, um teste com
2 requisições simultâneas provando um só efeito.

Regras: sem Redis, fila, lock em memória ou infraestrutura nova se o banco
resolve; lista completa e plano antes de alterar; toda migration nova revisada
pelo proprietário antes de rodar; se houver duplicados que impeçam a
constraint, avisar e propor limpeza sem apagar nada.

### Como foi mapeado

Catálogo do PostgreSQL descartável (todas as funções que gravam, com o tipo de
trava que usam), leitura das rotas da API (`api/src`) e dos formulários do
portal (`site/portal`). Nada foi alterado.

### Já protegidos (não precisam de correção)

| # | Onde | Se 2 iguais chegarem juntas | Proteção que já existe |
|---|---|---|---|
| P1 | Faixa e código de lote (`reserve_lot_range`, `claim_lot_code`) | a segunda espera e recebe a mesma faixa ou o próximo código | lock da organização no banco + chave única dos códigos; teste `api/test/lot-range-postgres.integration.mjs:12`, `:20` |
| P2 | Limite de membros do plano (`prepare_member_creation`, `finalize_member_creation`) | a segunda espera e é recusada se passar do limite | lock da organização + `member_requests` com `for update`; testes `member-postgres.integration.mjs:56`, `local-members.test.js:144` |
| P3 | Limite de unidades (`save_portal_unit`) | a segunda espera; a mesma `request_id` não cria outra | lock da organização e do pedido |
| P4 | Checkout (`billing_worker`) | as duas recebem a mesma sessão | `billing_accounts` com `for update` + intenção única; testes `stripe-postgres.integration.mjs:159`, `:209` |
| P5 | Cliente na Stripe | a Stripe devolve o mesmo cliente | chave de idempotência por organização |
| P6 | Webhook | um só efeito | lease por cliente + `billing_events` com o ID do evento como chave |
| P7 | Gravação de registros (portal e sync) | a segunda é recusada por versão desatualizada | lock da organização + `versaoBase` + chave `(organização, entidade, id)` |
| P8 | Troca do token de renovação (`api/src/postgres/auth.js:132`) | a segunda vê o token já usado | `for update` + `used_refresh` com chave única |
| P9 | Uso do link de recuperação de senha (`auth.js:108`) | só uma redefine | `delete … returning` (atômico) |
| P10 | Alertas de temperatura e resumo de validades | um e-mail só | `notification_log` com chave + `on conflict do nothing returning` |
| P11 | Fila de e-mail (`api/src/postgres/mail.js:31`) | cada e-mail sai por um só worker | `for update skip locked` |
| P12 | Envio de evidência e documento | um arquivo só | lock da organização + chaves únicas de caminho; `storage.objects (bucket, nome)` único |
| P13 | Trial de 14 dias (`provision_organization`) | um trial só | lock da organização |

Os locks são `pg_advisory_xact_lock` do próprio PostgreSQL, presos à
transação: não são lock em memória da aplicação.

### Corridas encontradas

| # | Onde | Se 2 iguais chegarem juntas | Risco | Correção proposta (ordem pedida) |
|---|---|---|---|---|
| C1 | Portal: medição, lote, NC, compromisso, check-in e produto geram o ID do registro **dentro** do envio (`site/portal/portal.js:1005`, `:1022`, e os demais formulários de criação) | o botão desabilita o duplo clique, mas se a resposta se perder e a pessoa tentar de novo sai um **registro duplicado** (duas medições, dois lotes) | médio | (a) gerar o ID quando o formulário abre (como o equipamento já faz, `portal.js:695`); a chave `(organização, entidade, id)` já existente barra o segundo; e o servidor passa a responder "já aplicado" quando a repetição tiver o mesmo corpo, em vez de conflito |
| C2 | E-mail de boas-vindas (`api/src/member-management.js:59`) | as duas chamadas com o mesmo `operacaoId` recebem o resultado guardado e **as duas enfileiram o e-mail** (`finalize_member_creation` devolve `req.result` para a segunda) | baixo | (a) coluna `dedupe_key` única (nula para os demais e-mails) em `auth.mail_outbox`, com `boas_vindas:<operacaoId>`, e `insert … on conflict do nothing`. Sem dado pessoal na chave |
| C3 | Webhook do mesmo cliente ao mesmo tempo (do Teste 4) | efeito único, mas a segunda recebe **500** | baixo | responder `409` com `Retry-After` (sem mudar a trava) |
| C4 | Duas abas renovando a sessão com o mesmo token ao mesmo tempo (`auth.js:132-135`) | a segunda pode ser lida como reuso de token e **encerrar a sessão** | baixo, a confirmar | confirmar com teste antes; a detecção de reuso é proteção e não será desligada. Se confirmar, a correção fica no front (uma renovação por vez entre abas), não no banco |

Fora do escopo do banco: o limite de tentativas de login por conta é guardado
na memória do processo (`api/src/account-limit.js`), o que vale enquanto a API
roda numa instância só (é o caso da VPS). Se um dia houver réplicas, ele vai
para uma tabela no Postgres, sem Redis.

### Front (item 4)

Já existe: o formulário genérico do portal desabilita o botão e mostra
"Salvando…" (`site/portal/portal.js:602`); assinatura (`billing.js:36`) e
membros (`members.js:57`, `:78`) também. Fica como conforto; a proteção é a do
banco.

### Plano

1. **Testes primeiro**, com 2 requisições simultâneas no Postgres real:
   - C1: duas `POST /v1/portal/alteracao` com o mesmo ID e corpo → 1 registro,
     as duas com sucesso; mesmo ID com corpo diferente → a segunda recusada;
   - C2: duas criações do mesmo membro com o mesmo `operacaoId` → 1 e-mail na
     fila (`api/test/member-postgres.integration.mjs`);
   - C3: duas entregas simultâneas do mesmo evento → 1 efeito, nenhuma 500;
   - C4: duas renovações simultâneas com o mesmo token → registrar o que
     acontece (sessão viva ou encerrada);
   - regressão dos já protegidos que ainda não têm teste concorrente: P3
     (limite de unidades), P8 (renovação) e P9 (link de recuperação).
2. **Migration C2** (`dedupe_key` em `auth.mail_outbox`) — mostrada para
   revisão antes de rodar. Coluna nova e nula, então nenhum dado existente
   impede o índice único.
3. **C1 no servidor**: repetição idêntica de criação vira "já aplicado" (pode
   precisar de migration na função de gravação; também passa por revisão).
4. **C1 no portal**: ID gerado quando o formulário abre; e2e com o Jev
   cobrindo "salvar, perder a resposta, salvar de novo" → um registro só.
5. **C3** na rota do webhook.
6. **C4** só depois do teste do passo 1, com proposta separada.
7. Rodar a suíte da API, as integrações com Postgres, o `npx e2e run` e o CI.

Nenhuma infraestrutura nova: tudo resolve no PostgreSQL.

### Situação

Lista e plano feitos. Esperando OK; cada migration é mostrada antes de rodar.

## Validação com e2e e Jev (procedimento)

Pedido do proprietário depois do quinto teste: validar com e2e e Jev os
achados dos 5 prompts, para ter um procedimento que se repete. Cada achado
virou um caso que roda de verdade e grava se foi **confirmado** (o problema
aparece) ou **não reproduzido** (não aparece, ou não aparece mais depois da
correção). Os casos passam nos dois vereditos: garantem que a observação foi
feita; o veredito fica no relatório. Depois de cada correção, o mesmo comando
mostra o caso virando "não reproduzido".

### Como rodar

| Onde | Comando | Relatório |
|---|---|---|
| Portal local (servidor simulado), e2e + Jev | `PATH=/opt/nvm/versions/node/v24.22.1/bin:$PATH npx e2e run tests/validacao-rodada.e2e.ts` | `.e2e/validacao-rodada.json` |
| Instalação real em Docker (Postgres, API, Caddy, Mailpit), e2e + Jev | `npx e2e run --config e2e.infra.config.ts tests-infra/validacao-rodada.e2e.ts` (rodar sozinho: faz 3 logins e o limite é 5 a cada 15 min) | `.e2e/validacao-rodada-infra.json` |
| Webhook da Stripe na instalação real | `node ferramentas/validar-webhook-infra.mjs` | `.e2e/validacao-webhook-infra.json` |
| Banco (S1 a S4), PostgreSQL descartável | `psql -h 127.0.0.1 -p 55440 -U postgres -d postgres -X -q -A -f ferramentas/validar-banco-s1-s4.sql` | saída do psql |
| API sem banco | `npm --prefix api test` | saída do node --test |
| API + Postgres real (inclui webhooks e idempotência da Stripe) | `python3 ferramentas/testar-postgres-local.py --bin <bin do PG> --load-mixed --api-hook api/scripts/test-api-postgres.mjs --output <arquivo>` (como usuário sem root) | JSON de saída |

### Resultado da rodada de validação (28/10/2026)

Tudo rodado nesta data. Na coluna "onde": **local** = portal com servidor
simulado (desktop e celular); **real** = instalação Docker com PostgreSQL,
API, Caddy e Mailpit; **PG** = PostgreSQL descartável.

| Teste | Achado | Onde | Veredito | Evidência |
|---|---|---|---|---|
| 1 · F1 | sair encerra a sessão no servidor | local | ok (não reproduzido) | `GET /v1/web/acesso/sessao` depois de sair: 401 |
| 2 · bug 2 | CSV de temperaturas altera leitura negativa | local | **confirmado** | a célula sai `'-18.5` |
| 2 · bug 10 | sair deixa os dados da organização na página | local | **confirmado** | o nome da unidade continua no HTML escondido |
| 2 · bug 3 | baixa de lote cai no lote errado | local + Jev | **confirmado** | lotes do mesmo dia em duas unidades recebem o mesmo código (`L-1108-01`); "Dar baixa" no lote da filial abre o da outra unidade |
| 2 · bug 4 | "Revisões próximas" errado | local | **confirmado, outra causa** | o servidor manda "Renovar em N dias"; o contador mostra um a menos que os documentos a renovar (0 de 1 no desktop, 1 de 2 no celular) |
| 2 · bug 5 | primeiros passos marca temperatura como feita só com lote | local + Jev | **confirmado** | unidade com 1 lote e 0 leituras mostra "Registre a primeira temperatura" concluído |
| 2 · bug 6 | duas regras para "Novo check-in" | local | **confirmado** | equipe com visitas pode gravar (`canWriteVisits=true`), mas o botão fica escondido |
| 2 · bug 7 | ids de ação e de NC colidem na demo | local | **confirmado** | as duas recebem `A-046`; "Registrar →" abre a ação errada |
| 2 · bug 8 | data de hoje fixada no carregamento | local | **confirmado** | página aberta às 23:59; à 00:01 o compromisso ainda sugere o dia anterior e o cabeçalho também |
| 2 · bug 9 | demo nunca mostra "Vence em 1 dia" | local + Jev | **confirmado** | lote da demo que vence amanhã aparece "No prazo" |
| 2 · bug 11 | filtros renderizam duas vezes | local | não reproduzido | uma escolha de período gera um render |
| 2 · bug 12 | folha de produção quebra sem etapas | local | não reproduzido | abre com "Modo de preparo não cadastrado." e nenhum erro de script |
| 3 · T1 | avaliação "dentro da faixa" vem do cliente; alerta não sai | real + Jev | **confirmado** | 20 °C gravado como dentro, faixa inventada -100 a 300; alerta de controle (9,5 °C) saiu, o de 20 °C não; o Jev viu a leitura sem destaque |
| 3 · T2 | membro da equipe fecha a NC sem eficácia | real | **confirmado** | sync aceito; `fechada=true`; o portal da RT mostra "Concluída" |
| 3 · T3 | membro da equipe apaga medição e lote | real | **confirmado** | sync aceito; `medicao` e `lote` com `is_deleted=true` |
| 3 · T4 | autoria da ação corretiva vem do cliente | real | **confirmado** | gravado "Fiscal da Vigilância Sanitária" |
| 3 · T5 | validade do lote estendida depois do registro | real | **confirmado** | `venceEmIso` 31/10 → 27/12 |
| 3 · S1 | view depende só do próprio filtro | PG | filtro correto | membro vê só a unidade A e sem custo; direto nas tabelas, 0 linhas; gestor vê A e B com custo; `anon` sem permissão |
| 3 · S2 | `api_readiness*` para `anon` | PG | confirmado, baixo | devolve só um booleano de prontidão |
| 3 · S3 | FORCE RLS desligado | PG | confirmado, não explorável | nenhum papel com login é dono das tabelas nem tem `bypassrls` |
| 3 · S4 | 12 tabelas internas sem RLS | PG | fechadas | 24 tentativas (`authenticated` e `anon`) dão `42501`; `bopra_auth` tem acesso às de `auth`, como previsto |
| 4 · 2c | mesmo webhook 2 vezes | PG (suíte) | idempotente | "replay é reconhecido sem nova leitura Stripe" (`api/test/stripe-postgres.integration.mjs:129`); na instalação real não validável: a conta de teste está em avaliação e não tem cliente Stripe |
| 4 | duplo clique em assinar | local | ok (não reproduzido) | 1 pedido por troca de plano |
| 4 | portal sem `Idempotency-Key` | local | **confirmado** | nenhum pedido de checkout com o header |
| 5 · C1 | reenviar após perder a resposta duplica | local + Jev | **confirmado** | 2 leituras iguais na lista; o Jev confirmou na tela |
| 5 · C1 | repetição idêntica no servidor é recusada | real | **confirmado** | respostas 200 e 422; 1 registro no banco |
| 5 · C2 | boas-vindas duplicada no cadastro simultâneo | real | **confirmado** | 2 e-mails no Mailpit para o mesmo membro |
| 5 · C3 | webhook simultâneo do mesmo cliente dá 500 | PG (suíte) | confirmado | "lease impede webhooks simultâneos do mesmo customer" espera 500 (`stripe-postgres.integration.mjs:124`) |
| 5 · C4 | duas renovações simultâneas encerram a sessão | real | **não reproduzido** | as duas deram 200 e o token novo vale (há uma janela de 5 s para o mesmo token) |

Suítes de apoio: `npm --prefix api test` 162/162; API + PostgreSQL real
262 verificações aprovadas (inclui webhooks, replay, lease e corridas de
checkout, membros e lote).

### Teste 1: o que os testes de hoje já provam

Matriz das 79 frases de F1 a F10 contra os testes existentes:
**25 cobertas, 48 parciais, 6 sem teste**. As parciais usam o servidor
simulado ou mocks, ou cobrem só parte da frase. F1 (entrada e sessão) e F2
(recuperação) não têm cobertura nas suítes verdes, exceto o caminho feliz da
recuperação. `api/test/native-postgres.integration.mjs` cobre cerca de 7 delas,
mas roda fora dessas suítes.

Sem teste: liberar acesso a unidade de outra empresa (F3); unidade sem nome ou
UF inválida (F4); trial e checkout (F5, abaixo); evento de tipo não usado
(F6); quantidade da faixa de lote (F9, a rota nem tem esse campo); ticket de
download vencido ou reusado (F10).

Respostas às perguntas abertas, lidas no código:

1. **Inadimplência (F6):** confirmado: lê, não grava, sem carência
   (`infra/supabase/migrations/20261004000000_subscription_access.sql:24`,
   `api/src/subscription-access.js:6`); provado em
   `subscription-postgres.integration.mjs:55-64`. Falta um teste com
   `invoice.payment_failed` contra o banco real.
2. **Avaliação (F5):** a frase estava **invertida**. O código recusa o
   checkout quando faltam **menos** de 49 h de avaliação
   (`api/src/stripe-billing.js:102-103`); com mais de 49 h cria o checkout e
   a cobrança começa no fim da avaliação. Nenhum teste prova isso. Precisa da
   confirmação do proprietário.
3. **E2E de fumaça:** nenhum teste entra no portal e vai até o checkout real
   da Stripe; decisão do proprietário.

Achados novos desta leitura: o envio repetido de PDF cria outro objeto
(caminho aleatório por envio); o ticket de download vale 60 s e pode ser
usado mais de uma vez.

### Conclusão da validação

De 29 achados validados, **21 confirmados** (S2 e S3 entre eles, ambos de risco
baixo e sem exploração hoje), 3 com a proteção funcionando (S1, S4 e o webhook
repetido) e 5 não reproduzidos (F1, C4, o duplo clique na assinatura e os bugs
11 e 12 do Teste 2). O bug 4 do Teste 2 existe, mas a causa escrita na leitura
estava errada: o texto da lista foi corrigido abaixo. Prioridade das correções, pelo risco e
pela prova: T1 e T2 (alto), C1, T3, T4 e T5 (médio), bug 3 do Teste 2 (baixa no
lote errado), C2, `Idempotency-Key` e os demais bugs confirmados do Teste 2. Cada correção, quando aprovada, roda de novo este
procedimento: o caso precisa virar "não reproduzido".

## Correções aplicadas (28/10/2026)

O proprietário mandou corrigir todos os achados com 4 agentes trabalhando
junto com o e2e e o Jev. Cada correção foi provada rodando: o caso de
validação que saía "confirmado" passou a sair "não reproduzido", e as suítes
continuaram verdes. Nenhum teste foi apagado, pulado ou afrouxado; os testes
que afirmavam o comportamento registrado como bug foram endurecidos e estão
listados abaixo.

### Migrations novas (rodam nesta ordem)

| Arquivo | Achado | O que faz |
|---|---|---|
| `infra/supabase/migrations/20261029000000_t1_faixa_da_medicao_no_servidor.sql` | T1 | na criação da medição, a faixa precisa ser a atual do equipamento ou de uma versão anterior dele (preserva a leitura offline) e `dentroDaFaixa` precisa ser o valor calculado; motivos `MEDICAO_FAIXA_DIVERGENTE` e `MEDICAO_AVALIACAO_DIVERGENTE`. O alerta por e-mail não mudou |
| `…20261029000100_t2_fechamento_de_nc_so_gestor.sql` | T2 | fechar ou reabrir NC exige gestor; grafo de `situacaoAcao` (nova → PENDENTE/EM_ANDAMENTO → EM_VERIFICACAO → CONCLUIDA, com volta a EM_ANDAMENTO só por gestor) |
| `…20261029000200_t3_exclusao_so_gestor.sql` | T3 | excluir medição, lote, NC e compromisso exige gestor; o histórico fica |
| `…20261029000300_t4_autoria_pelo_servidor.sql` | T4 | autoria (`autor*`, `acaoAutor*`) sempre da sessão; no update os campos de autoria são descartados |
| `…20261029000400_t5_validade_do_lote_imutavel.sql` | T5 | `venceEmIso` não muda depois de criado (`LOTE_VALIDADE_IMUTAVEL`) |
| `…20261029001000_c1_criacao_repetida.sql` | C1 | repetição idêntica de uma criação vira "já aplicado"; corpo diferente continua recusado |
| `infra/postgres/migrations/20261029001100_c2_boas_vindas_sem_duplicar.sql` | C2 | `auth.mail_outbox.dedupe_key` única (`boas_vindas:<operacaoId>`, sem dado pessoal) |
| `infra/supabase/migrations/20261029001200_t4_idempotency_keys.sql` | Teste 4 | tabela `app_private.idempotency_keys` (organização, rota, chave), limpeza em 24 h |
| `infra/postgres/migrations/20261029002000_rls_force_e_tabelas_internas.sql` | S3, S4 | só RLS e policies: FORCE nas 10 tabelas expostas; RLS nas 12 internas, com policies `to bopra_auth` que mantêm o acesso de hoje; trava se algum dono não for superusuário |
| `infra/supabase/migrations/20261029002100_plan_capacity_price_map.sql` | O1 | o deploy preenche `plan_capacity.price_id` pelo `STRIPE_PRICE_MAP`; limites e preços iguais |

As migrations de C2 e de S3/S4 ficam em `infra/postgres/migrations` porque
dependem de tabelas criadas em `platform.sql`, que o runner aplica depois de
`infra/supabase/migrations`.

### Código

- **Portal (`site/portal/portal.js`, `portal.css`, `billing.js`, `portal-api.js`):**
  - bugs 2 a 10 do Teste 2: CSV mantém números negativos; baixa pelo id do
    lote; contador animado sem número intermediário (causa real do bug 4);
    primeiros passos só com leitura; uma regra para "Novo check-in"; ids de
    ação sem colisão; data do dia acompanha a virada; "Vence em 1 dia" na
    prévia; sair limpa o estado e a tela;
  - C1: o id do registro nasce ao abrir o formulário;
  - `Idempotency-Key` por clique em assinar;
  - CNPJ com dígito verificador.
- **API:** `Idempotency-Key` no checkout e no portal de cobrança (repassada à
  Stripe); webhook com lease ocupado responde 409 com `Retry-After`;
  boas-vindas com `dedupe_key`; ticket de download de uso único
  (`delete … returning`); CNPJ validado em `api/src/cnpj.js`; script
  `api/scripts/sincronizar-precos-planos.mjs` chamado pelo deploy.
- **Simulador local (`api/scripts/localhost-app.mjs`):** espelha T1 a T5, C1
  e a `Idempotency-Key`, para o portal local se comportar como o banco.

### Testes endurecidos (afirmavam o bug)

- `api/test/stripe-postgres.integration.mjs:124`: webhook simultâneo passou de
  "espera 500" para "espera 409 com `Retry-After`", sem efeito.
- `api/test/local-members.test.js`, `temperatureChange`: a medição do membro
  passou a enviar a faixa do equipamento, que agora é obrigatória.

### Antes e depois

| Achado | Antes | Depois | Onde foi provado |
|---|---|---|---|
| T1 temperatura forjada | confirmado | não reproduzido | instalação real (422, nada gravado), suíte PG, portal local + Jev |
| T2 NC fechada pela equipe | confirmado | não reproduzido | real (`SEM_PERMISSAO`, NC "Pendente"), PG, local + Jev ("Em andamento") |
| T3 exclusão pela equipe | confirmado | não reproduzido | real (`SEM_PERMISSAO`), PG |
| T4 autoria forjada | confirmado | não reproduzido | PG e local (na instalação real o T1 recusa antes) |
| T5 validade estendida | confirmado | não reproduzido | real (`LOTE_VALIDADE_IMUTAVEL`), PG, local |
| C1 resposta perdida (portal) | confirmado | não reproduzido | local + Jev ("uma leitura só") |
| C1 repetição no servidor | confirmado (200 e 422) | não reproduzido (200 e 200, 1 registro) | real, PG |
| C2 boas-vindas em dobro | confirmado (2 e-mails) | não reproduzido (1 e-mail) | real, PG |
| C3 webhook simultâneo | 500 | 409 com `Retry-After`, um efeito | PG |
| `Idempotency-Key` | ausente | presente; repetição devolve a mesma resposta | local, PG |
| Bugs 2 a 10 do Teste 2 | confirmados | não reproduzidos nos dois alvos | local + Jev |
| S3 FORCE RLS | desligado | ligado nas 10 tabelas expostas | `ferramentas/validar-banco-s1-s4.sql` |
| S4 tabelas internas | sem RLS | RLS nas 12; grant dado por engano não mostra nada | idem |
| O1 preço dos planos | UPDATE manual | preenchido pelo deploy | teste nativo |
| O2 CNPJ | sem dígito verificador | recusado no servidor e no formulário | local + Jev |
| Ticket de download | reutilizável em 60 s | uso único (`[200, 403]` simultâneo) | teste nativo |

### Suítes no código juntado

- `npm --prefix api test`: 165/165.
- API + PostgreSQL real (`testar-postgres-local.py --load-mixed --api-hook`):
  278 verificações aprovadas (eram 262).
- Instalação real em Docker, com as migrations aplicadas pelo deploy:
  `tests-infra/validacao-rodada.e2e.ts` passou, 8 casos "não reproduzido".
- e2e completo local com o Jev: 38 arquivos, 201 passaram e 1 pulado (o mesmo pulado de antes).

### Fica para depois (sem correção nesta rodada)

- Bugs 1 (código morto), 11 e 12 do Teste 2 (não se reproduziram).
- Refatoração em camadas do Teste 2 e os testes do Teste 1 (esperam a
  confirmação das frases e da regra das 49 h).
- UF obrigatória no formulário de unidade impede "Não informada" (achado
  novo do agente 4).
- Envio repetido de PDF cria outro objeto (achado da matriz do Teste 1).

## Conclusão

_Preenchida depois do quinto teste, junto com a pergunta final._

# Rodada de testes de 28/10/2026

Registro dos 5 testes pedidos pelo proprietário, um por vez. Para cada um:
o pedido, o que foi analisado, como foi verificado (e2e + Jev no site e no
portal, como manda o `CLAUDE.md`), o resultado e o que ficou pendente. No fim,
a conclusão geral responde à pergunta final.

| # | Teste | Situação |
|---|---|---|
| 1 | Testes de integração dos fluxos críticos (estilo request spec) | Passos 1 e 2 feitos; testes (passos 4 a 8) pendentes |
| 2 | Refatoração segura do `site/portal/portal.js` em camadas | Passos 1 a 4 feitos (mapa e plano); execução pendente |
| 3 | Auditoria de segurança (regras no front, segredos, RLS e policies) | Banco auditado; levantamento do front e dos segredos em andamento; nada alterado |
| 4 | _aguardando o pedido_ | — |
| 5 | _aguardando o pedido_ | — |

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
4. "Revisões próximas" de documentos é sempre 0 com conta: o servidor nunca manda o status `Renovar…` (417).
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

### Situação

- Banco: auditado, relatório acima.
- Regras só no front e segredos: levantamento em andamento; entra neste
  relatório quando terminar.
- Nada foi alterado. As correções (S3 e S4 em migration separada) esperam OK,
  uma por vez.

## Teste 4

_Aguardando o pedido._

## Teste 5

_Aguardando o pedido._

## Conclusão

_Preenchida depois do quinto teste, junto com a pergunta final._

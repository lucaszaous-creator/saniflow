# Plano das ondas 1 a 4: paridade com a concorrência, com direção própria

Pedido do proprietário em 28/10/2026: incorporar ao app e ao portal tudo o que
os concorrentes (Brasil e global) têm e o Bopra não tem, exceto a onda 5
(sondas e sensores, IA, WhatsApp, API pública). As decisões de produto, UX,
UI, CX e DX são tomadas pelo agente, e cada tela do portal é conferida com e2e
e Jev. O levantamento dos concorrentes está na conversa de 28/10 e resumido na
tabela abaixo.

## Regras que valem para todo item

Herdadas da [rodada de testes de 28/10](rodada-de-testes-2026-10-28.md); nada
aqui pode desfazer o que ela corrigiu.

- **Servidor é a autoridade.** Autoria sempre da sessão (T4); exclusão só por
  gestor, com histórico (T3); estados com grafo no servidor (T2); campos que
  não podem mudar depois de criados são imutáveis no banco (T5).
- **Repetição segura.** Id do registro nasce ao abrir o formulário; repetição
  idêntica vira "já aplicado" (C1). E-mails com `dedupe_key` (C2) e
  `notification_log`.
- **Migrations:** novas em `infra/postgres/migrations/`, testadas em
  PostgreSQL descartável; **mostradas ao proprietário antes de rodar em
  qualquer banco real**. Nada é aplicado em produção por este plano.
- **Validação:** suíte da API, núcleo, Android (unitários, lint, instrumentado
  da área) e `npx e2e run` com Jev nos alvos desktop e celular. Proibido
  apagar, pular ou afrouxar teste.
- **Portal sem engordar o `portal.js`.** O plano de refatoração do Teste 2
  espera OK. Cada área nova vive em arquivo próprio (`site/portal/<area>.js`,
  `<script defer>` expondo um objeto em `window`), no padrão de
  `members.js` e `billing.js`; o `portal.js` só registra a área.
- **Regra no núcleo.** Cálculos e frases vivem em `core/` com testes, para o
  iOS reaproveitar.
- **Pendências do proprietário intocadas:** regra das 49 h do checkout, frases
  do Teste 1, refatoração do Teste 2 e os itens "fica para depois".

## Decisões de escopo

- **iOS fica fora desta etapa.** Não há como compilar nem testar SwiftUI neste
  ambiente (Windows). Núcleo, API, Android e portal sim; cada item anota o que
  falta no iOS.
- **Escala sem ponto eletrônico.** Controle de jornada no Brasil segue a
  Portaria MTP 671/2021 (REP-P). O item vira escala de turnos com presença no
  turno, para saber quem estava na cozinha em cada registro. Não é registro de
  ponto e não se apresenta como tal.
- **Legislação com texto próprio.** Resumo, pontos-chave e link oficial; sem
  copiar texto de terceiros.
- **Treinamento e APPCC são do domínio, não genéricos.** Conteúdo baseado na
  RDC 216 e na CVS 5 (SP), com fonte; o plano APPCC é proposto pelo app e
  validado e assinado pela RT.
- **Nada é prometido no site antes de existir** (PRODUCT.md, Evidence on Hand).

## Itens

| # | Item | Concorrentes | Direção Bopra | Situação |
|---|---|---|---|---|
| 1 | Relatório com a marca da consultoria e assinatura do cliente | ProApp | Identidade da consultoria (nome, registro, contato, logo, rodapé) em todos os PDFs; a assinatura de quem recebe a visita já existia | feito (ver abaixo) |
| 2 | Resumo diário e semanal por e-mail | Trail | Resumo semanal com onde agir primeiro; preferências por pessoa no portal e no app | feito (ver abaixo) |
| 3 | Nota diária por unidade, tendência de 30 dias e semáforo da carteira | Trail, FoodDocs | Nota do dia calculada no núcleo a partir das rotinas cumpridas e das pendências | feito (ver abaixo) |
| 4 | Exportação CSV de todos os registros | Trail, FoodDocs | Exportar cada área e "tudo" do período | feito (ver abaixo) |
| 5 | Clientes e contratos | Food Checker, VittaCheck | Cliente agrupa unidades; contrato com vigência, visitas previstas e renovação | feito (ver abaixo) |
| 6 | Horas e financeiro da consultoria | VittaCheck | Horas vindas das visitas e lançamentos; receita por cliente | feito (ver abaixo) |
| 7 | Fornecedores | Food Checker, ProApp, FoodDocs | Cadastro com documentos e validade, ligado aos insumos | feito (ver abaixo) |
| 8 | Biblioteca de legislação | Food Checker, VittaCheck | Catálogo curado com situação atual e ligação aos módulos | feito (ver abaixo) |
| 9 | Assinatura por PIN em aparelho compartilhado | Trail | Modo cozinha: troca rápida de pessoa por PIN | feito (ver abaixo) |
| 10 | Aprovação do gerente em checagem crítica | Trail | Registro crítico fica "aguardando aprovação" | feito (ver abaixo) |
| 11 | Mural de avisos | SafetyCulture | Aviso por unidade com confirmação de leitura | feito (ver abaixo) |
| 12 | Treinamentos | SafetyCulture, FoodDocs, Navitas | Cursos curtos com questionário; registro de conclusão como evidência | feito (ver abaixo) |
| 13 | Escala de turnos e presença | Jolt | Ver "Decisões de escopo" | feito (ver abaixo) |
| 14 | Impressão de etiquetas com registro | Jolt, Navitas, ProApp | Ligar a impressão já modelada no núcleo; registro de cada impressão | feito (ver abaixo) |
| 15 | Recall | FoodDocs | Do insumo ou lote ao que foi produzido com ele, em poucos toques | feito (ver abaixo) |
| 16 | Plano APPCC | FoodDocs | Gerado das fichas e processos; RT valida e assina | feito (ver abaixo) |

Cada item, quando concluído, ganha aqui: o que foi feito, as migrations, os
testes e o que falta no iOS.

## Item 1 · Relatório com a marca da consultoria (feito)

- **Portal:** área nova **Configurações → Identidade nos relatórios**
  (`site/portal/configuracoes.js`), só para gestão; prévia do cabeçalho ao vivo e
  legível por leitor de tela; logo PNG/JPEG até 300 KB; "Voltar ao cabeçalho
  padrão". Os PDFs e a impressão do portal (`relatorios-pdf.js`) saem com logo,
  nome, registro e contato no topo e o rodapé da consultoria; o Bopra fica só
  no rodapé. Sem identidade personalizada (versão 0) nada muda.
- **API:** `GET/POST /v1/portal/identidade`, `POST /v1/portal/identidade/logo`,
  `POST /v1/portal/identidade/restaurar`, `GET /v1/portal/identidade/logo`,
  `GET /v1/identidade/logo` (app) e a identidade nos dois snapshots.
- **Banco:** `infra/supabase/migrations/20261030020000_identidade_da_organizacao.sql`
  (tabela privada `app_private.organization_identity`; leitura para membros,
  gravação só gestor, versão otimista, logo conferido pela assinatura do
  arquivo). **Mostrar ao proprietário antes de rodar em banco real.**
- **App Android:** identidade e logo guardados por conta
  (`dados/IdentidadeLocal.kt`), logo só baixado quando o hash muda e só usado se
  o hash bater; relatório de visita e dossiê com a faixa da consultoria e o
  rodapé dela, inclusive sem rede.
- **Núcleo:** `core/relatorio/IdentidadeDoRelatorio.kt`, com testes.
- **Testes:** `api/test/identidade.test.js` (5), 6 verificações novas em
  `ferramentas/testar-postgres-local.py` (286 aprovadas), `tests/configuracoes.e2e.ts`
  com Jev nos dois alvos, dossiê gerado no emulador conferido.
- **Achado pelo Jev:** a prévia estava escondida do leitor de tela; corrigido.
- **Também corrigido no caminho:** carrossel de unidades com uma unidade só
  ocupava meia largura.
- **iOS:** falta ler a identidade do snapshot e desenhar a faixa no PDF.

## Item 2 · Resumos por e-mail e preferências (feito)

- **Decisão:** o resumo diário de validades e o alerta de temperatura já
  existiam e seguem iguais. O que entrou é o **resumo semanal** (segunda às 7h
  de Brasília, semana anterior de segunda a domingo). Ele traz visitas
  encerradas e nota média, não conformidades abertas, concluídas e atrasadas,
  leituras fora da faixa e sem ação, descartes, e "Onde agir primeiro": as
  unidades com pendência, da mais urgente para a menos urgente. A régua de nota
  baixa é a mesma do núcleo (< 70%). Semana sem nenhum registro não vira e-mail.
- **Preferências por pessoa:** temperatura, validades e semanal. Sem escolha
  gravada vale tudo ligado, o mesmo comportamento de antes. Todo e-mail
  recorrente tem o link "Escolher o que recebo".
- **Portal:** Configurações → Avisos por e-mail (`site/portal/avisos.js`):
  - Três chaves que gravam na hora; a escolha volta atrás se der erro.
  - A gestão vê a prévia do próximo resumo, com o assunto e os mesmos números
    do e-mail.
  - Quando a semana está vazia, a prévia avisa que o e-mail não sairia.
  - Perfis que não recebem e-mail veem a explicação.
- **App Android:** Minha conta → Avisos por e-mail, para a responsável técnica
  e a nutricionista. Usa as mesmas preferências do portal e separa sem rede,
  sessão vencida e servidor fora.
- **API:**
  - Rotas do portal: `GET/POST /v1/portal/avisos` e
    `GET /v1/portal/resumo-semanal/previa`.
  - Rotas do app: `GET/POST /v1/avisos`.
  - Ciclo semanal em `notificacoes/alertas.js` e modelo `resumo_semanal` em
    `notificacoes/modelos.js`.
- **Banco:** `infra/postgres/migrations/20261030100000_resumo_semanal_e_preferencias.sql`:
  - Tabela `app_private.notification_preferences` com RLS forçado.
  - `notification_log` aceita o tipo `semanal`.
  - `notification_recipients(org, tipo)` respeita a preferência.
  - Os dois avisos antigos foram recriados só com esse filtro de destinatários.
  - `weekly_digest_data`, `claim_weekly_digest` (envio único por semana) e as
    RPCs públicas `my_notification_preferences`,
    `save_my_notification_preferences` e `weekly_digest_preview` (esta só para
    a gestão).
  - **Mostrar ao proprietário antes de rodar em banco real.**
- **Testes:**
  - Unitários da API: `api/test/notificacoes.test.js` ganhou 3 testes; os 7
    que já existiam não foram alterados. `api/test/avisos.test.js` é novo, com
    5 testes. Total da API: 186 aprovados.
  - `api/test/native-postgres.integration.mjs` ganhou um teste com números,
    ordem de atenção, preferência e envio único, rodado em Postgres 18
    descartável: 16 aprovados.
  - `tests/avisos.e2e.ts`, com o Jev nos dois alvos.
  - Testes unitários e lint do Android aprovados; tela conferida no emulador,
    gravando no servidor.
- **Fica para depois:** resumo semanal para o cliente da unidade (precisa de
  decisão sobre o que o cliente vê) e e-mail diário "o que pede ação hoje",
  que depende da nota diária do item 3.
- **iOS:** falta a seção de avisos em Minha conta.

## Item 3 · Nota do dia, tendência e semáforo (feito)

- **Regra (núcleo):** `core/painel/NotaDoDia.kt`. A nota vai de 0 a 100 e mede
  a rotina do dia, não a visita. O peso de cada parte:
  - **Temperaturas, 50%:** medições exigidas pelos turnos já começados contra
    as feitas; cada desvio sem ação corretiva tira um ponto.
  - **Validades, 25%:** cada lote vencido sem baixa tira 50.
  - **Ações, 25%:** cada ação atrasada tira 34.
  - A parte que não se aplica sai da conta, como o N/A da visita.
  - O semáforo usa as mesmas faixas da nota da visita (< 70 crítica, < 85
    atenção).
  - Lote e ação são vistos como estavam no fim de cada dia.
  - A tendência cobre até 30 dias e começa na primeira medição da unidade.
    Dia anterior ao uso do produto não conta como dia de rotina falha.
- **Mesma conta nos dois lados:** `api/src/nota-do-dia.js` espelha o núcleo.
  `core/src/test/resources/nota-do-dia-casos.json` é conferido pelo Kotlin
  (`NotaDoDiaTest`) e pelo JS (`api/test/nota-do-dia.test.js`).
- **Portal:**
  - Coluna "Nota do dia" em "Situação por unidade", com o semáforo, o que mais
    pesa, a variação contra a semana e uma linha de 30 dias.
  - O cabeçalho do cartão conta as unidades em cada cor.
  - A API manda a nota pronta em `units[].daily`; o portal só desenha
    (`site/portal/nota-do-dia.js`).
- **App Android:** cartão "Nota de hoje" no Início da RT e da nutricionista,
  com a linha dos dias e a régua de 70. Um toque abre a área que mais pesou.
- **Banco:** nenhuma migração.
- **Testes:** núcleo 6, API 6, `tests/nota-do-dia.e2e.ts` com o Jev, painel e
  visual aprovados; cartão conferido no emulador.
- **iOS:** falta o cartão; a regra já está no núcleo compartilhado.

## Item 4 · Exportação CSV de todos os registros (feito, por agente)

- **Portal:** Relatórios → **Exportar dados** (`site/portal/exportacao.js`).
  - A pessoa escolhe uma área ou "Tudo do período", a unidade (ou todas as
    autorizadas) e o período: 7, 30 ou 90 dias, este mês, mês passado ou
    datas livres.
  - Uma área sai como um CSV; "Tudo do período" sai como um `.zip` com uma
    planilha por área e um LEIA-ME, montado no navegador.
  - Áreas: temperaturas, resfriamentos, lotes e baixas, visitas com nota, NCs
    e ações, documentos e agenda.
  - Respeita o mesmo recorte de perfil e de unidade das telas; custo só para
    quem vê custo.
- **Excel em português:** UTF-8 com BOM, `;`, vírgula decimal, datas de
  Brasília, coluna "Registro" com o id e proteção contra fórmula.
- **API:** `GET /v1/portal/resfriamentos`, só leitura, com o mesmo recorte do
  snapshot.
- **App:** Minha conta → Exportar registros (CSV), para RT e nutricionista. O
  `.zip` sai da unidade ativa, inclusive com o que ainda não sincronizou.
- **Mesma regra nos dois lados:** `core/relatorio/ExportacaoCsv.kt`, conferido
  com o portal por `core/src/test/resources/exportacao-csv-casos.json`.
- **Testes:**
  - núcleo, 8 testes;
  - `api/test/exportacao.test.js`, 11 testes;
  - `tests/exportacao.e2e.ts` com o Jev: 10 aprovados.
- **Banco:** nenhuma migração.
- **iOS:** falta a ação.

## Itens 5, 6 e 7 · Clientes e contratos, horas e financeiro, fornecedores (feito)

- **Decisão de modelo:** são dados de gestão da organização, sem uso offline
  na cozinha. Ficam em tabelas privadas, com versão, e não em
  `synced_records`. Assim a lista de tipos sincronizados e o banco do app
  não mudam.
- **Banco:** `infra/supabase/migrations/20261030030000_gestao_da_consultoria.sql`.
  - Clientes, vínculo unidade→cliente (um dono por unidade), contratos
    (vigência, valor mensal, visitas e horas por mês, renovação automática),
    lançamentos de horas e fornecedores com documentos (tipo, número,
    validade).
  - `consultancy_overview` devolve tudo numa leitura e soma as horas das
    visitas encerradas por cliente e mês, nos últimos seis meses.
  - Cliente com contrato ou horas não é excluído, é arquivado.
  - `organization_suppliers` lista os fornecedores ativos para toda a equipe,
    sem as observações internas.
  - **Mostrar ao proprietário antes de rodar em banco real.**
- **Mensagens de erro em produção:** `api/src/postgres/database.js` agora
  deixa passar só os códigos que as próprias funções levantam (identificadores
  fixos em maiúsculas). Antes, toda mensagem virava "Operação indisponível",
  e a pessoa não sabia o que corrigir. Isso vale também para a identidade do
  item 1.
- **Portal, Clientes e contratos** (`clientes.js`), só para a gestão:
  - Resumo do mês: valor contratado, horas trabalhadas, contratos que vencem
    em 60 dias e unidades sem cliente.
  - Tabela por cliente com a situação do contrato, visitas e horas do mês
    contra o combinado (com barra) e o valor por hora efetivo.
  - Detalhe com seis meses; formulários de cliente, contrato e horas.
  - O último cliente salvo ou aberto vem escolhido nos formulários (achado
    do e2e).
- **Portal, Fornecedores** (`fornecedores.js`):
  - A gestão edita; a equipe consulta.
  - Documento vencido aparece primeiro, com aviso 30 dias antes.
  - Busca e filtro por categoria.
- **App:** Mais → Consulta → **Fornecedores**, com a lista guardada no aparelho
  para o recebimento sem sinal. As horas de visita entram sozinhas; o resto da
  gestão fica no portal.
- **Testes:**
  - `api/test/gestao.test.js`, 4 testes;
  - teste em Postgres real (`native-postgres.integration.mjs`), 17 aprovados;
  - `tests/gestao.e2e.ts` com o Jev: 10 aprovados.
- **iOS:** falta a tela de fornecedores.

## Item 8 · Biblioteca de legislação (feito, por agente)

- **Catálogo:** `site/portal/dados/legislacao.json`, com 17 normas: 15
  vigentes ou com mudança programada e 2 revogadas que ainda são muito
  citadas.
  - Cada norma traz resumo, "O que exige na prática", módulos do Bopra
    ligados, fonte oficial, "conferida em 28/10/2026" e "a conferir" onde a
    pesquisa não fechou.
  - CVS 3/2026 passa a valer em 01/02/2027; a CVS 5/2013 vale até 31/01/2027.
- **Um arquivo só:** o portal lê por `fetch` e o app empacota como asset. A
  situação de cada norma acompanha a data, sem editar o catálogo.
- **Portal, Legislação:** para todos os perfis.
  - Quadro "Mudança programada".
  - Busca sem acento e filtros por esfera, tema e situação.
  - Detalhe com links para as áreas que ajudam a cumprir a norma.
- **App:** Mais → Consulta → Legislação, sem rede.
- **Testes:**
  - `api/test/legislacao.test.js`, 6 testes;
  - `LegislacaoTest.kt`, 2 testes;
  - `tests/legislacao.e2e.ts` com o Jev, aprovado.
- **Fica para depois:** revisar o catálogo quando a CVS 3/2026 entrar em vigor.
- **iOS:** falta a tela.

## Item 10 · Aprovação do gerente em checagem crítica (feito)

- **Regra:** leitura de temperatura fora da faixa com ação corretiva fica
  "aguardando aprovação". A RT ou a nutricionista aprova, ou devolve com
  motivo (3 a 300 caracteres). Quem decide vem da sessão, como na T4.
- **Por que a decisão fica fora da medição:** a medição com ação corretiva é
  imutável no banco (`MEDICAO_IMUTAVEL`, desde a fundação): a leitura e a ação
  são a evidência. Devolver quer dizer "a ação não bastou"; a equipe registra
  uma nova medição com a nova ação, e o histórico mostra as duas.
- **Banco:** `infra/supabase/migrations/20261030060000_aprovacao_da_acao_corretiva.sql`.
  - Tabela `app_private.corrective_action_reviews`, com versão.
  - `review_corrective_action`: só gestão; exige ação registrada; motivo ao
    devolver.
  - `corrective_action_reviews`: lida por quem vê a unidade.
  - **Mostrar ao proprietário antes de rodar em banco real.**
- **Servidor simulado:** passou a aplicar `MEDICAO_IMUTAVEL`, que existia no
  banco mas faltava no simulador. Os 220 testes da API continuam aprovados.
- **Portal:**
  - Em Temperaturas, a ação mostra "Aguardando aprovação" com "Aprovar ação"
    e "Devolver"; "Ação aprovada" e "Ação devolvida" trazem quem decidiu e
    quando.
  - Nas pendências, a leitura com ação aguardando vira um item "Aprovação"
    para a gestão e sai da lista depois de aprovada. Antes, ficava pendente
    mesmo com ação.
- **App:** seção "Ações corretivas para aprovar" em Temperaturas. A gestão
  aprova ou devolve; a equipe vê o estado e o motivo da devolução.
- **Testes:**
  - `api/test/aprovacao.test.js`;
  - teste no Postgres real (18 aprovados);
  - `tests/aprovacao.e2e.ts` com o Jev;
  - rodada e portal: 66 aprovados.
- **iOS:** falta a seção.

## Itens 11 e 13 · Mural de avisos; escala de turnos e presença (feito, por agente)

- **Banco:** `infra/supabase/migrations/20261030040000_mural_e_escala.sql`.
  **Mostrar ao proprietário antes de rodar em banco real.**
- **Mural:**
  - A gestão publica para uma unidade ou para todas (importante e validade
    opcionais).
  - Equipe e cliente confirmam "Li e entendi" na versão que leram; mudar
    título ou texto pede nova confirmação.
  - A gestão vê quem leu e quem falta. Aviso é encerrado, não apagado.
  - No portal é a área Mural; no app, Mais → Mural, com um cartão no Início da
    cozinha quando há aviso a ler.
- **Escala:**
  - Grade da semana por unidade, com Manhã, Tarde e Noite.
  - "Estou no turno" grava a hora do servidor, dentro da janela do turno.
  - **Não é ponto eletrônico** (Portaria MTP 671/2021): não registra saída
    nem intervalo, não calcula horas nem horas extras, e as telas dizem isso.
  - No portal é a área Escala de turnos; no app, Minha escala.
- **Testes:**
  - API: `mural.test.js` 3 e `escala.test.js` 3;
  - núcleo: `PresencaNoTurnoTest`;
  - teste no Postgres real;
  - e2e com o Jev.
- **iOS:** falta.

## Item 16 · Plano APPCC (feito, por agente)

- **Decisão:** o plano é montado do cadastro (fichas com modo de preparo,
  insumos com alergênicos, equipamentos com faixa, produtos com regra de
  validade). A RT confere no local, valida e assina.
- **Conteúdo:** `site/portal/dados/appcc.json`, revisado: RDC 216/2004, CVS
  5/2013 até 31/01/2027, CVS 3/2026 a partir de 01/02/2027 e a árvore decisória
  do Codex. O que não foi confirmado está marcado "a conferir".
- **Plano gerado:**
  - Para cada etapa: perigos, medida de controle, PCC ou PC com as respostas
    P1 a P4, limites, monitoramento ligado aos equipamentos do Bopra, ação
    corretiva, verificação e registro.
  - Fluxos por família e "O que falta para o plano ficar completo".
- **Dois geradores, um resultado:** `core/appcc/PlanoAppcc.kt` e
  `site/portal/appcc.js`, conferidos pelos casos de
  `core/src/test/resources/appcc-casos.json`.
- **Portal, Plano APPCC:**
  - PDF com a identidade da consultoria.
  - "Validar e assinar" grava um documento da unidade com o PDF assinado e
    cria nova versão a cada validação.
  - Avisa quando o cadastro muda depois da validação.
- **App:** Mais → Plano APPCC, só leitura, gerado no aparelho e sem rede, com
  "Compartilhar PDF".
- **Testes:**
  - núcleo 7 e API 6;
  - `tests/appcc.e2e.ts` com o Jev: 8 aprovados.
  - Correção na tela: as linhas do plano ficavam escondidas sob a barra fixa
    ao rolar até elas.
- **Fica para depois:** campo "transporta refeições" na unidade; edição do
  plano pela RT antes de assinar.
- **iOS:** falta.

## Item 12 · Treinamentos (feito, por agente)

- **Conteúdo:** `site/portal/dados/treinamentos.json`, um arquivo só para o
  portal e o app.
  - Seis cursos curtos: higiene pessoal e das mãos, temperaturas, validade e
    identificação, contaminação cruzada, alergênicos e higienização.
  - Cada curso tem lições, 5 perguntas, nota mínima de 80% e validade de 12
    meses (escolha da consultoria; a RDC 216 não fixa prazo).
  - Datas de São Paulo corrigidas: CVS 5/2013 até 31/01/2027 e CVS 3/2026 a
    partir de 01/02/2027. O que não foi conferido está marcado "conferir".
  - O registro não substitui a carga horária exigida pela norma local, e a tela
    e o PDF dizem isso.
- **O servidor é a autoridade:** a pessoa manda só as respostas. O banco tem o
  gabarito, calcula a nota e a validade e grava sempre para quem está na
  sessão. Tentativa gravada não muda, e o reenvio idêntico volta como "já
  registrada".
- **Portal, Treinamentos:**
  - Gestão: tabela pessoa × curso (Em dia, Vence logo, Vencido, Pendente),
    atribuição à unidade ou à pessoa, e PDF do registro por pessoa com a
    assinatura da RT.
  - Equipe: "Meus treinamentos", com lições, questionário e resultado.
  - Cliente: só leitura.
- **App:** Mais → Treinamentos e cartão no Início da cozinha quando há curso
  pendente. Sem rede, as respostas ficam guardadas e são enviadas depois.
- **Banco:** `infra/supabase/migrations/20261030050000_treinamentos.sql`.
  **Mostrar ao proprietário antes de rodar em banco real.**
- **Decisão pendente do proprietário:** hoje as tentativas são apagadas junto
  com o perfil da pessoa (LGPD). Confirmar se é essa a política para evidência
  de treinamento.
- **Testes:**
  - API, 8 testes;
  - teste no Postgres real;
  - `TreinamentosTest` no Android;
  - `tests/treinamentos.e2e.ts` com o Jev.
- **iOS:** falta.

## Item 9 · PIN em aparelho compartilhado (feito, por agente)

- **O que é:** modo cozinha.
  - A gestão habilita o celular da cozinha em Minha conta → Aparelho da
    cozinha, para a unidade ativa.
  - Cada pessoa da equipe cria o próprio PIN de 6 números. PIN repetido ou em
    sequência, como 123456, é recusado.
  - "Trocar pessoa" lista só os nomes de quem tem PIN e acesso à unidade.
- **Segurança, com o servidor como autoridade:**
  - O segredo do aparelho é entregue uma vez e guardado no cofre do Keystore;
    no banco fica só o hash. O PIN fica só como hash scrypt.
  - O PIN abre uma sessão comum em nome da própria pessoa, de no máximo 12
    horas, e a autoria continua vindo da sessão (T4).
  - Uma sessão por aparelho: a da pessoa anterior cai.
  - A recusa é igual em todos os casos; 5 erros bloqueiam a pessoa por 15
    minutos, e há limites por IP e por aparelho.
  - Trocar a senha ou desativar a conta apaga o PIN.
  - Revogar o aparelho, no portal (Equipe e membros → Aparelhos da cozinha) ou
    no app, derruba a sessão na hora.
- **Banco:** `infra/postgres/migrations/20261030110000_pin_aparelho_compartilhado.sql`.
  - Tabelas `auth.shared_devices` e `auth.user_pins`, e a coluna
    `auth.sessions.shared_device_id`.
  - Funções só para o `bopra_auth`; RLS com policies só para ele.
  - **Mostrar ao proprietário antes de rodar em banco real.**
- **Testes:**
  - `api/test/pin.test.js`, incluindo a autoria da medição pela pessoa do PIN;
  - teste no Postgres real (22 aprovados);
  - `RegraDoPinTest`;
  - `tests/aparelhos.e2e.ts` com o Jev, aprovado.
- **Decisões do proprietário:**
  - PIN só para a equipe da cozinha (a gestão sempre usa e-mail e senha).
  - Os registros não enviados da pessoa anterior ficam guardados até ela
    voltar; a tela de troca avisa quantos são.
  - "Pepper" opcional nos hashes de PIN (precisa de uma variável de ambiente
    nova).
  - Os limites de tentativa.
- **iOS:** falta.

## Itens 14 e 15 · Etiquetas com registro e recall (feito, por agente)

- **Etiquetas, sem impressora integrada:**
  - PDF nos formatos 60 × 40 mm, 100 × 50 mm e folhas A4 de 21 e de 14
    etiquetas.
  - No app, o diálogo de impressão do próprio Android ou o compartilhamento;
    no portal, baixar o PDF ou imprimir pelo navegador.
  - Bluetooth e fila de impressão continuam fora;
    `RotasSemImpressaoTest` e `ProducaoSemImpressaoTest` não mudaram.
  - Conteúdo conforme a RDC 216 (4.8.15). Os alergênicos (RDC 727) só entram
    quando a ficha traz o dado.
  - Cada emissão grava um movimento do lote e soma em `etiquetasImpressas`; a
    reimpressão pede o motivo.
  - Mesmo conteúdo no app e no portal, conferido pelos casos de
    `core/src/test/resources/etiqueta-casos.json`.
- **Recall:**
  - Caminho lote → produto → ficha → insumos, ou insumo → lotes produzidos no
    período, em todas as unidades.
  - "Iniciar recolhimento" (só RT e nutricionista) dá baixa com o motivo novo
    RECOLHIMENTO, que conta como perda.
  - O relatório em PDF sai com a identidade da consultoria.
  - No portal é a área Recolhimento; no app, Mais → Recolhimento e "Rastrear
    ingredientes e recolher" no lote.
  - Mesma regra no app e no portal, conferida por
    `core/src/test/resources/recall-casos.json`.
- **Banco:** `infra/supabase/migrations/20261030070000_recall.sql` acrescenta
  RECOLHIMENTO à lista de motivos lendo a definição atual da função de
  gravação e trocando só essa lista; falha se a lista não aparecer exatamente
  uma vez. **Revisar com atenção e mostrar ao proprietário antes de rodar em
  banco real.**
- **Testes:**
  - núcleo, API e Postgres real aprovados;
  - `tests/etiquetas.e2e.ts` e `tests/recall.e2e.ts` com o Jev: 14 aprovados.
- **Fica para depois:** ligar insumo a fornecedor no cadastro; registrar lote
  usado como ingrediente de outra produção.
- **iOS:** falta.

## Achados das pesquisas de conteúdo (28/10/2026)

- **São Paulo:** a Portaria CVS 3/2026 substitui a CVS 5/2013, mas a CVS 9/2026
  adiou a vigência para **01/02/2027**; até 31/01/2027 vale a CVS 5/2013.
  Cocção e reaquecimento passam a 75 °C em SP. Conteúdo do app deve mostrar as
  duas datas.
- **PNAE:** a Resolução CD/FNDE 6/2020 foi revogada pela 4/2026 (alterada em
  22/10/2026).
- Rascunhos de conteúdo (legislação, treinamentos, APPCC) gerados por agentes
  de pesquisa ficam fora do repositório até a revisão de cada item.

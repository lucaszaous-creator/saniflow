# Varredura global de concorrentes (28/10/2026)

Pedido do proprietário: depois das ondas 1 a 4, nova busca global contra os
concorrentes; implementar o que eles têm e o Bopra não, **exceto hardware e
WhatsApp**. Pesquisa feita nos sites oficiais, centrais de ajuda e notas de
versão de 2025–2026; cada afirmação tem a fonte. O que não pôde ser confirmado
está marcado "não confirmado".

## Mudanças no mercado em 2026

- **SafetyCulture → Mitti:** `safetyculture.com` redireciona para `mitti.com`,
  que aparece como "Mitti by SafetyCulture".
- **Jolt → SmartSense:** a Jolt foi absorvida pela SmartSense ONE
  ([smartsense.co](https://www.smartsense.co/welcome-jolt-users-now-a-smartsense-solution)).
- **Zenput → Crunchtime:** a Zenput virou "Crunchtime Ops Execution" em
  fevereiro de 2026 ([crunchtime.com](https://www.crunchtime.com/operations-execution)).

## Lacunas encontradas (o que eles têm e o Bopra não)

| # | Funcionalidade | Quem tem | Esforço | Onde |
|---|---|---|---|---|
| G1 | Peso por item e por seção, e item crítico que reprova a avaliação | SULTS, SmartSense | M | Ambos, regra no núcleo |
| G2 | Lógica condicional no checklist: a resposta exige foto, nota ou ação, ou abre sub-itens | SafetyCulture/Mitti, SULTS | M–G | Ambos |
| G3 | Gerador de Manual de Boas Práticas e POPs | Food Checker | M–G | Portal; PDF no app |
| G4 | Cronograma de implantação por cliente | ProApp | M | Portal |
| G5 | Assistente de IA (modelo de checklist, perguntas à legislação, resumo) | ProApp, VittaCheck, FoodDocs, Mitti | M–G | Ambos |
| G6 | Validação de foto por IA | Crunchtime | G | App |
| G7 | Check-in e check-out da visita com localização | SULTS, VittaCheck, Trail | P | App |
| G8 | Ocorrências e reclamações (DTA, corpo estranho, falta de energia) | Safefood 360, Mitti, Trail | M | Ambos |
| G9 | Manutenção, chamados e calibração de termômetros (registro, sem hardware) | SmartSense, Safefood 360, SULTS | M | Ambos |
| G10 | Cardápio com adequação nutricional e custo por refeição (PNAE) | Galley, Nutale, UAN PRO | G | Portal |
| G11 | Matriz de alérgenos por cardápio e página pública por QR | Galley, Avendra, Meez | M | Portal e página pública |
| G12 | CMV real × custo previsto na ficha | VittaCheck | G | Portal |
| G13 | Financeiro completo: despesas, cobranças, contrato em PDF | Food Checker, VittaCheck | M | Portal |
| G14 | Integrações (Zapier, API para BI) | Trail | M | API |
| G15 | Foto ou orientação de referência no item do checklist | Trail, FoodDocs, SULTS | P–M | Ambos |
| G16 | Ranking de unidades e de avaliadores | SULTS | P | Portal |
| G17 | Plano de ação em 5W2H, com custo estimado e causa raiz | SULTS | P | Ambos |
| G18 | Alerta de rotina da equipe não iniciada (abertura, limpeza, fechamento) | ProApp, Trail, ComplianceMate | P–M | Ambos |
| G19 | Verificação em duas etapas e login com Google | VittaCheck | P–M | Portal e API |
| G20 | Gamificação da equipe | VittaCheck | M | App |
| G21 | Várias consultorias na mesma conta | VittaCheck | M | Ambos |
| G22 | Portal do fornecedor | Safefood 360 | G | Portal |
| G23 | Agendamento em massa e reabertura de checklist com trilha | Checklist Fácil | P–M | Portal |
| G24 | Programa de amostragem microbiológica | Safefood 360 | M | Portal |

**Fontes por linha:**
- G1: [sults.com.br](https://www.sults.com.br/produtos/checklist/checklist-para-alimentacao),
  [smartsense.co](https://www.smartsense.co/welcome-jolt-users-now-a-smartsense-solution)
- G2: [help.safetyculture.com/002285](https://help.safetyculture.com/002285)
- G3: [foodchecker.com.br](https://foodchecker.com.br/software-para-consultoria-de-alimentos/)
- G4: [proappme.com.br](https://proappme.com.br/)
- G5: [vittacheck.com](https://vittacheck.com/),
  [fooddocs.com/features](https://www.fooddocs.com/features),
  [mitti.com/platform](https://mitti.com/platform)
- G6: [crunchtime.com](https://www.crunchtime.com/operations-execution)
- G7: [trailapp.com](https://www.trailapp.com/)
- G8: [safefood360.com](https://safefood360.com/general/plans)
- G10: [galleysolutions.com](https://galleysolutions.com/nutrition-management-for-dietitians)
  (Nutale e UAN PRO vistos só em busca: não confirmado)
- G11: [avendra.com](https://www.avendra.com/en/uk/resources/trends-and-insights/the-fast-and-easy-way-to-share-allergen-nutrition-and-calorie-information),
  [getmeez.com](https://www.getmeez.com/nutrition-labeling)
- G18: [ladle.com](https://ladle.com/products/compliancemate/features/)
- G23: [checklistfacil.com](https://checklistfacil.com/wp-content/uploads/2026/02/Checklist-Facil-CASE-ASSAI.pdf)

## Prioridade para ganhar no Brasil

1. G3 · gerador de MBP e POPs
2. G1 · peso e item crítico
3. G2 · lógica condicional
4. G8 · ocorrências e reclamações
5. G9 · manutenção e calibração
6. G4 · cronograma de implantação
7. G7 e G18 · check-in com localização e rotinas cobradas
8. G5 · IA (pede decisão do proprietário: provedor, custo e LGPD)
9. G11 · alérgenos para o salão
10. G10 · cardápio
11. G13 · financeiro completo
12. G17 e G15 · 5W2H e referência no item

Ficam para depois: G6, G14, G16 e G19 a G24.

## Excluído por ser hardware ou WhatsApp

- **Hardware:**
  - sensores contínuos (ProApp, FoodDocs, SmartSense, ComplianceMate, Mitti,
    Trail);
  - sondas Bluetooth (Crunchtime, SmartSense);
  - impressoras de etiqueta e balanças;
  - telas de cozinha (KDS).
  - A etiqueta em PDF continua; só a impressão física fica de fora.
- **WhatsApp:** assistente da VittaCheck; contato comercial da Food Checker e da
  SULTS.

## Data da Portaria CVS 3/2026

- A VittaCheck ainda publica que a CVS 3/2026 vale desde 04/10/2026
  ([vittacheck.com](https://vittacheck.com/materiais/checklist-cvs-3-2026)).
  Essa era a data original.
- Uma busca em 28/10/2026 encontrou notícia de que a Portaria CVS 9/2026 adiou
  a vigência de 04/10/2026 para 01/02/2027. O catálogo do Bopra
  (legislação, treinamentos e APPCC) segue essa data.
- O texto oficial da CVS 9/2026 não foi encontrado no DOE nem em
  cvs.saude.sp.gov.br. Conferir antes de qualquer material comercial.

## Implementado a partir desta varredura

### G4 · Cronograma de implantação por cliente (feito)

- **O que faz:** em Clientes e contratos → detalhe do cliente, a seção
  **Implantação** traz as etapas com prazo.
  - "Montar cronograma padrão" cria diagnóstico, Manual de Boas Práticas, POPs,
    laudos, treinamento, adequações e plano APPCC, com prazos contados a partir
    do início do contrato vigente.
  - Dá para adicionar etapas próprias.
  - A tabela de clientes mostra "Implantação: N de M" e as etapas atrasadas.
- **Sugestão de conclusão, sem automatismo:** quando o documento
  correspondente está vigente nas unidades do cliente (Manual, 4 POPs, laudos
  de água e pragas, Plano APPCC validado), a etapa sugere a conclusão. Quem
  marca é a gestão, e o servidor grava quem e quando.
- **Banco:** `infra/supabase/migrations/20261030090000_cronograma_de_implantacao.sql`.
  - Tabela `app_private.implementation_steps` com versão.
  - RPCs `implementation_plan`, `save_implementation_step` e
    `delete_implementation_step`, só para a gestão.
  - **Mostrar ao proprietário antes de rodar em banco real.**
- **Testes:**
  - `api/test/cronograma.test.js`;
  - teste no Postgres real (21 aprovados);
  - `tests/cronograma.e2e.ts` com o Jev (14 aprovados, junto com o da gestão).

### G1 e G2 · Peso, item crítico e lógica condicional nos modelos (feito, por agente)

- **Peso e item crítico:**
  - Cada item pode ter peso de 1 a 5 e ser marcado como "item crítico".
  - A nota da visita é ponderada, com o N/A fora da conta.
  - Item crítico não conforme leva a visita para a faixa Crítica, qualquer que
    seja o percentual, e a tela diz qual item reprovou.
  - Modelos antigos e a RDC 216 dão a mesma nota de antes; peso só entra em
    nova versão do modelo.
- **Regras por item:**
  - "Se não conforme" e "Se conforme" (ou fora e dentro da faixa, nos itens
    numéricos) podem exigir foto, comentário ou apontamento, e mostrar
    sub-itens.
  - Sub-item fechado não conta na nota.
  - O encerramento barra a visita sem a evidência exigida.
  - O servidor recusa regra inválida (sub-item inexistente, ciclo).
- **Onde aparece:** editor de modelos no portal, checklist e encerramento no
  app, e os PDFs.
- **Mesma regra nos dois lados:** `core/src/test/resources/nota-da-visita-casos.json`
  e `condicoes-casos.json`, conferidos pelo núcleo, pela API e pelo portal.
- **Banco:** `infra/supabase/migrations/20261030080000_peso_e_condicoes_nos_modelos.sql`.
  **Mostrar ao proprietário antes de rodar em banco real.**
- **Fica para depois:**
  - o servidor recalcular a nota e conferir as regras no encerramento;
  - a carteira usar a reprovação por item crítico;
  - o editor do app montar regras (hoje só preserva as existentes).

### G3 · Gerador de Manual de Boas Práticas e POPs (feito, por agente)

- **O que faz:** área **Manual e POPs** no portal (`site/portal/boas-praticas.js`)
  monta, por unidade:
  - o Manual de Boas Práticas, em 14 capítulos;
  - os 4 POPs obrigatórios da RDC 216/2004: higienização, controle de pragas,
    reservatório de água e manipuladores.
- **De onde vêm os dados:** do cadastro do Bopra — unidade, RT, equipamentos,
  fornecedores, fichas, alergênicos, laudos e o Plano APPCC validado. O texto
  segue a UF, o município e a data (CVS 5/2013 até 31/01/2027, CVS 3/2026
  depois; SMS 2.619/2011 na capital).
- **O que falta preencher:** pendências do cadastro com botão para corrigir, e
  os campos de texto da RT à parte.
- **Validar e assinar:** cada documento vira um registro de Documentos e POPs,
  com versão, PDF assinado e o texto da RT guardado. Isso alimenta a sugestão
  do cronograma (G4); a contagem de POPs passou a considerar títulos
  diferentes, não versões.
- **App:** Mais → Manual e POPs, só leitura e sem rede, com "Compartilhar PDF".
- **Banco:** sem migração. O campo novo `documento.body.complementos` guarda o
  texto da RT; mostrar ao proprietário.
- **A conferir no texto oficial:**
  - itens 4.11.7 e 4.11.8 da RDC 216;
  - frequência dos exames na CVS 5/2013;
  - itens da SMS 2.619;
  - texto da CVS 9/2026.
- **Testes:**
  - núcleo, 7, e API, 6, com casos compartilhados;
  - `tests/boas-praticas.e2e.ts` com o Jev: 10 aprovados.
- **Fica para depois:** POPs extras da capital paulista; iOS.

### G8 · Ocorrências e reclamações (feito, por agente)

- **Decisão:** tipo sincronizado novo, `ocorrencia`. Não reaproveita a não
  conformidade, que exige uma visita; reclamação ou falta de energia acontece
  fora dela.
- **Quem faz o quê:** equipe, cliente e gestão leem; equipe e gestão
  registram; o cliente só lê.
- **Regras no servidor:**
  - Categoria fixa: reclamação de cliente, suspeita de DTA, corpo estranho,
    falta de energia ou água, outro.
  - Situação: aberta → em investigação → encerrada, com volta para aberta.
    Toda mudança de situação é da gestão.
  - Encerrar exige conclusão, e ocorrência encerrada não muda mais.
  - A linha do tempo sai com a autoria da sessão e a hora do banco (T4).
  - A repetição idêntica da criação vira "já aplicado" (C1).
- **Portal, área Ocorrências:**
  - Filtros e linha do tempo.
  - "Rastrear lotes envolvidos" abre o Recolhimento; "Abrir ação corretiva"
    fica na própria ocorrência.
  - Ocorrência grave (suspeita de DTA, corpo estranho) entra nas Pendências
    como "investigar hoje".
- **App:** Mais → Ocorrências.
  - Registro sem sinal, com o id criado quando o formulário abre.
  - O "Precisa de atenção" conta as ocorrências abertas.
  - Banco local na versão 16, com migração própria.
- **Banco:** `infra/supabase/migrations/20261030120000_ocorrencias.sql`.
  **Mostrar ao proprietário antes de rodar em banco real.**
- **Testes:**
  - núcleo e API aprovados;
  - Postgres real, 24 aprovados;
  - Android, 72 aprovados;
  - `tests/ocorrencias.e2e.ts` com o Jev: 24 aprovados, junto com o do
    portal.
- **Fica para depois:** fotos na ocorrência; ocorrências no resumo semanal e no
  CSV.

### G13 · Financeiro da consultoria (feito, por agente)

- **Banco:** `infra/supabase/migrations/20261030150000_financeiro_da_consultoria.sql`.
  - Despesas por cliente ou gerais.
  - Cobranças por cliente e mês, e custo da hora técnica da organização.
  - `consultancy_finance` devolve previsto, recebido, em aberto, horas, custo
    das horas, despesas e margem.
  - **Mostrar ao proprietário antes de rodar em banco real.**
- **Cobrança sem gerar antes:**
  - Todo mês coberto pelo contrato ativo aparece com o valor mensal.
  - A cobrança só é gravada ao registrar recebimento (inteiro ou parcial) ou
    ao ajustar o valor do mês.
  - Serviço fora do contrato entra como cobrança avulsa.
- **Margem:** previsto − horas × custo da hora − despesas do cliente. A mesma
  conta no banco, no servidor local e no portal, conferida por
  `core/src/test/resources/financeiro-casos.json`.
- **Portal:** aba **Financeiro** em Clientes e contratos.
  - Resumo do mês e tabela por cliente.
  - Cobranças com a situação e despesas.
  - "Registrar recebimento", "Lançar despesa" e "Cobrança avulsa".
- **Proposta e contrato em PDF:** no detalhe do cliente, com a identidade da
  consultoria e cláusulas editáveis. Aviso fixo: é modelo para revisão, sem
  orientação jurídica.
- **App:** sem tela nova; o financeiro fica no portal, como o resto da gestão.
- **Testes:**
  - API, 5 testes;
  - Postgres real, 26 aprovados;
  - `tests/financeiro.e2e.ts` com o Jev: 22 aprovados, junto com gestão e
    cronograma.
- **Decisões do proprietário:**
  - margem pelo previsto ou pelo recebido;
  - valor proporcional no mês de início ou de fim do contrato;
  - guardar no servidor o modelo de cláusulas da consultoria;
  - aceitar recebido acima do previsto;
  - revisão jurídica do texto padrão.

### G9 · Manutenção, chamados e calibração (feito, por agente)

- **Onde fica:** por equipamento, em Temperaturas → Equipamentos da unidade →
  Manutenção e calibração (portal), e em Equipamentos → toque no equipamento
  (app).
- **Chamados:**
  - Quem registra temperatura abre o chamado, com urgência e, se quiser, a
    leitura fora da faixa que o motivou.
  - No portal, a leitura fora da faixa tem "Abrir chamado".
  - A gestão atende e resolve com descrição; quem e quando vêm da sessão.
- **Plano preventivo:** periodicidade de semanal a anual, contada a partir da
  última realização, com histórico.
- **Calibrações:** o banco decide se o desvio ficou dentro da tolerância e
  calcula a próxima calibração. O registro não muda depois de gravado; o
  certificado fica em Documentos.
- **Avisos:** chamado urgente, termômetro fora da tolerância, calibração
  vencida e preventiva atrasada entram nas pendências da gestão e num cartão
  "Manutenção pendente" no Início do app. A nota do dia não muda.
- **Mesma regra nos dois lados:** `core/manutencao/RegraDeManutencao.kt` e
  `api/src/manutencao.js`, conferidos por
  `core/src/test/resources/manutencao-casos.json`.
- **Banco:** `infra/supabase/migrations/20261030130000_manutencao_e_calibracao.sql`.
  **Mostrar ao proprietário antes de rodar em banco real.**
- **Testes:**
  - núcleo, 6 testes, e API, 4;
  - Postgres real, 27 aprovados;
  - `tests/manutencao.e2e.ts` com o Jev: aprovado nos dois alvos. O e2e achou
    dois problemas de leitura na tela (resolução separada do rótulo e textos
    vazios colados ao título), corrigidos na própria tela.
- **Decisões do proprietário:** tolerância padrão de ±1,0 °C e validade
  padrão de 12 meses (ambas editáveis); deixar a manutenção fora da nota do
  dia.

### G11 · Alérgenos para o salão (feito, por agente)

- **Regra no núcleo:** `core/alergenos/MatrizDeAlergenos.kt`, matriz
  preparação × grupos da RDC 727/2022 (mais a linha do glúten), com "Contém" e
  "Pode conter".
  - Os dados vêm dos insumos das fichas vigentes.
  - Ficha com ingrediente sem insumo fica "incompleta" e nunca passa num
    filtro "sem …".
  - Os mesmos casos conferem o núcleo, a API e o portal.
- **Portal, área Alérgenos:**
  - Tabela no computador e cartões no celular.
  - Filtros como "sem glúten".
  - PDF com a identidade da consultoria e o aviso de alergia grave.
- **Página pública por QR:**
  - Um link por unidade, criado e revogado pela gestão.
  - O segredo tem 32 bytes aleatórios, é entregue uma vez só, e o banco
    guarda apenas o hash.
  - O QR é gerado no navegador, sem rede.
  - A página `site/alergenos/` lê o segredo do fragmento `#t=…`, então ele não
    vai para o servidor.
  - Mostra só preparações e alérgenos, sem login nem dado pessoal.
  - Responde 404 igual para qualquer falha, sem cache e com limite de
    acessos.
- **App:** Mais → Alérgenos, sem rede, com PDF.
- **Banco:** `infra/supabase/migrations/20261030140000_alergenos_publicos.sql`.
  **Mostrar ao proprietário antes de rodar em banco real.**
- **Testes:**
  - núcleo, API (7) e Postgres real aprovados;
  - `tests/alergenos.e2e.ts` com o Jev: 8 aprovados nos dois alvos.
- **Segurança da tela:** o endereço público só aparece logo depois de criado.
  Some ao sair da área, ao trocar de unidade ou ao recarregar.
- **Decisões do proprietário:**
  - a página pública segue ativa quando a assinatura está suspensa?
  - configurar o proxy ou CDN para tirar o caminho público dos logs.

### G17 · Plano de ação em 5W2H (feito, por agente)

- **O que faz:** a ação corretiva da não conformidade ganha quatro campos
  opcionais: por quê (causa raiz), onde, como e quanto (custo estimado). O
  quê, quem e quando continuam sendo a ação, o responsável e o prazo.
- **Onde aparece:**
  - portal (ao definir a ação, no plano, na execução e na verificação);
  - app, sem rede;
  - PDF da visita;
  - CSV, com colunas novas no fim do bloco da ação, sem mudar a posição das
    antigas.
- **Custo:** é campo financeiro, pela regra que já existia. Só RT e
  nutricionista informam e veem.
- **Regras no servidor:** limites de tamanho e de valor. O T2 e o T4 seguem
  iguais e respondem primeiro.
- **Banco:** `infra/supabase/migrations/20261030160000_5w2h_e_referencia.sql`;
  no app, migração do banco local de 16 para 17. **Mostrar ao proprietário
  antes de rodar em banco real.**
- **Testes:** núcleo, API, Postgres real (28 aprovados), migração do Android e
  e2e com o Jev.

### G15 · Orientação no item do modelo (feito, por agente)

- **O que faz:** cada item do modelo pode ter "Orientação para quem responde",
  de até 500 caracteres. Quem responde vê um quadro "Como avaliar" no app e no
  portal.
- **Onde se edita:** no editor de modelos do portal. O editor do app preserva
  a orientação, mas não a edita.
- **Servidor:** confere o formato. O modelo publicado continua imutável, e a
  RDC 216 do sistema não mudou.
- **Foto de referência:** fica para depois. Precisa de um depósito de arquivos
  por organização, para não embutir imagem no modelo.

### G7 · Check-in da visita com localização (feito, por agente)

- **O que faz:** o app grava o ponto (latitude, longitude e precisão) quando a
  visita começa e quando é encerrada.
  - É informativo. Sem permissão ou sem sinal, a visita abre e encerra igual.
  - A permissão é pedida uma vez, com o motivo explicado antes.
  - Não há rastreio durante a visita.
- **Portal:** "Check-in 08:12 · ±15 m" (ou "sem localização"), o check-out e
  "Ver no mapa" (link simples para o OpenStreetMap, sem script de terceiros).
- **Distância até a unidade:** pronta no núcleo e na API. Só aparece quando o
  cadastro da unidade tiver coordenadas; nada é geocodificado.
- **Servidor:** check-in só da dona da visita e imutável; check-out só junto
  do encerramento.
- **Banco:** `infra/supabase/migrations/20261030170000_checkin_e_rotinas.sql`.
  **Mostrar ao proprietário antes de rodar em banco real.**

### G18 · Rotinas da equipe com cobrança (feito, por agente)

- **Programação:** em Rotinas e check-ins, a gestão programa um modelo
  publicado como rotina da unidade, com turnos, horário, dias e tolerância.
- **Cobrança:** a rotina que não começou até o fim da tolerância vira
  pendência no painel da gestão e no Início do app ("Rotina de abertura não
  iniciada"). A nota do dia não muda.
- **Quem inicia:** no banco real, visita continua sendo só da RT e da
  nutricionista; por isso a RT ou a nutricionista toca "Iniciar" no Início.
- **Achado:** o servidor simulado e o app deixam a equipe abrir visita, mas o
  banco real recusa. É uma inconsistência que já existia e não foi corrigida
  aqui.
- **Mesma regra nos dois lados:** `core/src/test/resources/rotinas-casos.json`
  (17 casos).
- **Testes:**
  - Postgres real, 29 aprovados;
  - `tests/checkin-rotinas.e2e.ts` com o Jev: 12 aprovados.
- **Decisões do proprietário:**
  - exceção estreita para a equipe abrir só a visita da rotina;
  - coordenadas no cadastro da unidade;
  - prazo de guarda do ponto de localização (LGPD);
  - cliente ver o link do mapa.

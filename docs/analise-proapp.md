# Referência competitiva: ProApp × Saniflow

Consulta em 25/09/2026: [proappme.com.br](https://proappme.com.br/). As afirmações sobre o concorrente abaixo descrevem **o que o site publica nessa data**, não uma auditoria completa do aplicativo.

Em 25/09/2026, o cliente também forneceu 17 capturas de áreas internas do gerenciador web do ProApp. Elas são referência de escopo e arquitetura de informação, não material visual para reutilizar.

## O que as capturas internas acrescentam

O painel mostra uma navegação ampla: unidades e grupos, relatórios de acompanhamento, semáforo avaliativo, agenda, cronogramas, avaliações de checklist, relatórios de visita, plano de ação, controle de desperdício, evolução da conformidade, modelos de checklist, documentos/POPs, receitas, temperaturas, fornecedores, legislações e treinamentos. Os filtros por unidade, usuário, checklist, seção e período parecem centrais para os relatórios. O plano de ação separa estados e permite visualizar tarefas de várias unidades.

As telas capturadas tinham várias áreas vazias porque a conta de referência ainda não tinha unidades cadastradas. Portanto, elas demonstram a **estrutura da interface**, não comprovam a qualidade ou a profundidade dos fluxos após cadastrar dados. A tela de sensor indica uma área de gestão de hardware; não justifica prometer sensores no Saniflow antes de integração e homologação.

No Saniflow, a demonstração comercial mostra dados ilustrativos em nove áreas. O protótipo separado `site/portal/` amplia a navegação para 13 módulos: visão geral, rotinas, NCs, plano de ação, agenda, relatórios, unidades, lotes, temperaturas, documentos/POPs, fichas técnicas, etiquetas e equipe/acessos. A navegação agrupa gestão e operação em vez de reproduzir a longa lista do concorrente. Cada cartão deve levar a uma próxima ação concreta. O diferencial visual e funcional a validar é a ligação entre registro de campo, ação corretiva e identificação por lote/etiqueta no contexto da unidade.

## O que a proposta do ProApp comunica bem

O ProApp liga uma dor clara (“manter o padrão sem depender do dono”) a um fluxo compreensível: agendar, executar checklist offline com foto/comentário/assinatura, receber alertas e acompanhar pendências. Expõe exemplos para abertura, preparação, armazenamento, limpeza e fechamento. Mostra painel web, aplicativo Android/iOS, visão entre unidades, relatórios e planos de ação. Também apresenta ficha técnica e rotulagem nutricional, sensores de temperatura, personalização da marca, preço e teste de 7 dias.

Esse conjunto estabelece a expectativa mínima do mercado: a pessoa precisa **ver telas reais de tarefa, não apenas ler uma lista de módulos**; precisa entender o que acontece ao perder conexão; e precisa ver o caminho entre uma resposta não conforme e uma ação encerrada.

## Posicionamento Saniflow

**Promessa central:** da visita à evidência; da produção à etiqueta. A nutricionista acompanha o trabalho de campo por unidade e consegue consultar o registro que sustenta cada decisão.

| Assunto | Referência publicada pelo ProApp | Direção Saniflow | Situação no repositório |
| --- | --- | --- | --- |
| Checklists | Rotinas configuráveis e assistência por IA | Roteiro técnico por item, resposta, evidência e histórico da visita | Telas e domínio nativos presentes; IA não prometida |
| Ação corretiva | Pendência com prazo e responsável | Não conformidade ligada ao item e verificação de eficácia | Fluxos nativos presentes |
| Offline | Registro sem conexão e sincronização posterior | Foco no campo, com estado de sincronização legível | Persistência local e fluxo de sync presentes; backend de produção pendente |
| Multiu­nidade | Comparação entre operações | Unidade como contexto persistente do registro e do dossiê | Seleção e modelos nativos presentes |
| Temperatura | Registro e sensor contínuo | Registro, faixa e correção no domínio | Registro nativo presente; sensor contínuo não é promessa do site |
| Ficha/rotulagem | Custo de receita e rótulo RDC 429 | Ficha, custo, rotulagem e etiqueta de identificação de produção | Implementações nativas presentes; validar norma e saída impressa em campo |
| Impressão de etiquetas | Não é destaque na página consultada | Prévia, lote, datas, responsável, fila e impressora térmica | Fluxos Android/iOS presentes; homologação de hardware pendente |
| Painel web | Painel operacional comunicado como disponível | Protótipo navegável para explicar o produto | Demo comercial; painel de produção ainda é etapa futura |

## Prioridades de produto e de apresentação

1. **Mostrar a sequência**, não um catálogo: Início → visita → item do roteiro → não conformidade → ação → relatório; em paralelo, produção → prévia → impressão → rastreio.
2. **Manter um contrato visual:** `design-system/tokens.json` governa as três plataformas. As prévias são geradas com os mesmos tokens e revisadas contra os componentes nativos.
3. **Dar peso à etiqueta:** mostrar a prévia em iPhone e o painel, com dados de amostra e medida ilustrativa; não prometer impressoras homologadas antes do teste real.
4. **Separar demonstração de disponibilidade:** site e mockups são demonstrativos; Android/iOS têm código nativo, mas autenticação de produção, backend e distribuição nas lojas ainda requerem implantação e validação.
5. **Evitar a guerra de preço prematura:** o Saniflow ainda não tem plano comercial definido. A ação principal do site é explorar telas; não há formulário ou contato inventado.

## Critério de publicação

Cada frase funcional do site deve apontar para uma tela, domínio ou teste nos dois aplicativos. Recursos externos, integrações, IA, sensores e datas de lançamento só entram na mensagem comercial quando houver implementação e validação correspondentes.

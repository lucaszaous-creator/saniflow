# Gerenciador web Saniflow

## Situação

O site publica um **protótipo navegável** com dados ilustrativos. O gerenciador de produção ainda precisa de autenticação, persistência, permissões, API, exportação, testes de impressão e validação operacional. Os prints gerados para o site vêm do próprio protótipo, não do concorrente.

## Estrutura de navegação

| Área | Tarefa principal | Vínculos necessários |
| --- | --- | --- |
| Visão geral | Ver prioridades do dia e situação por unidade | Unidade, agenda, rotina, NC |
| Rotinas e check-ins | Acompanhar execução e evidências | Unidade, modelo, responsável, visita |
| Não conformidades | Registrar, tratar e verificar eficácia | Resposta do checklist, evidência, ação |
| Plano de ação | Dar dono, prazo e desfecho a pendências | NC, unidade, responsável, verificação |
| Agenda | Planejar visitas e retornos | Unidade, responsável, rotina ou ação |
| Relatórios | Comparar execução e pendências | Unidade, período, checklist, seção |
| Unidades | Entrar no contexto da operação | Rotinas, NCs, agenda, etiquetas |
| Modelos e documentos | Manter checklists, POPs e referências | Versão, publicação, aplicação |
| Etiquetas | Conferir dados antes da impressão | Produto, lote, preparo, validade, unidade |

## Contrato de design

As três plataformas usam `design-system/tokens.json` como fonte da linguagem branca e azul. Verde fica reservado à marca e a estados positivos. Os dados de exemplo da demo precisam ser consistentes: Cozinha Central, Restaurante Sabor e Escola Primavera; ocorrência #042 de temperatura, #038 de identificação e #031 de higienização; etiqueta de Molho de tomate e lote `SF-0924-02` na prévia web. A landing page deve chamar explicitamente a demo de protótipo.

## Próximas fatias de produção

1. Autenticação, organizações, unidades e papéis.
2. Modelos versionados e agendas vinculadas a unidades.
3. Avaliação/check-in com evidência, sincronização e histórico.
4. NC, plano de ação e verificação de eficácia.
5. Relatórios filtráveis e exportação auditável.
6. Cadastro de produto/lote e fila de impressão com formatos homologados.

O objetivo é permitir que o mesmo registro seja encontrado a partir da unidade, da visita, do plano de ação e da etiqueta, sem duplicação de contexto.

# Perfis: o que é da cozinha e o que é da RT e da nutricionista

Há quatro perfis (`api/src/member-contracts.js`). A responsável técnica (RT) e a
nutricionista formam a **gestão**: as duas têm as mesmas permissões em todas as
camadas (`app_private.is_organization_manager`, `MANAGERS` na API, `Perfil` em
`core/` e no `SaniflowKit`). A **equipe da cozinha** trabalha só nas unidades e
nos módulos que a gestão libera para ela. O **cliente** só consulta.

## Da cozinha

O que a equipe produz e registra no turno, em cada unidade liberada e no módulo
correspondente:

| Função | Módulo exigido na unidade |
|---|---|
| Cadastrar e alterar produto, com a regra de validade | Validades |
| Registrar lote, imprimir etiqueta e dar baixa (descarte) | Validades / Etiquetagem |
| Registrar temperatura e ação corretiva de um desvio | Temperaturas |
| Executar rotina e check-in | Visitas |
| Registrar ocorrência e reclamação | Nenhum (basta a unidade) |
| Fazer treinamento e ler o mural | Nenhum |

A RT e a nutricionista também podem fazer tudo isto, em qualquer unidade.

## Da RT e da nutricionista

| Função |
|---|
| Ver todas as unidades da organização |
| Ver custo de insumo, margem e preço sugerido |
| Ficha técnica e insumo (criar, versionar, arquivar) |
| Visita técnica, não conformidade, plano de ação, assinatura do relatório |
| Fechar não conformidade, aprovar ação corretiva de temperatura, encerrar ocorrência |
| Manual de Boas Práticas, POPs, Plano APPCC, modelos de visita |
| Agenda, programação de rotinas e treinamentos, mural |
| Unidades, equipamentos, convites e liberação de módulos da equipe |
| Excluir registro, recolhimento (recall) |
| Assinatura e cobrança |

## Onde cada regra mora

- **Servidor:** `app_private.can_write_unit(unidade, módulo)` decide a gravação
  da cozinha; o módulo de cada registro vem de `app_private.module_for_entity`
  (produto → `validades`). O que é só da gestão passa por
  `app_private.is_organization_manager`.
- **Portal:** `accessByRole` e `MODULO_DA_AREA` em `site/portal/portal.js`
  decidem o menu; `canWriteAccountAction` decide os botões.
- **Apps:** `Perfil` em `core/.../modelo/Basico.kt` e
  `ios/SaniflowKit/.../Modelo/Basico.swift` (`cadastraProduto`, `veCusto`,
  `conduzVisita`); o módulo por unidade é conferido em `PermissaoDeEscrita`
  (Android) e `Repositorio.podeRegistrar` (iOS).

O e2e `tests/produtos-cozinha.e2e.ts` mostra a cozinha cadastrando um produto
pelo portal, e a cozinha sem Validades sem a área de produtos.

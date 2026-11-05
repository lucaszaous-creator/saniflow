# Assinatura e acesso operacional em localhost

Política comercial `2026-11-05` (tolerância de 7 dias, docs/planos-e-precos.md), aplicada no backend e no PostgreSQL. Os preços mensais propostos continuam Essencial R$ 99 (1 unidade / 3 membros), Profissional R$ 249 (5 / 15) e Rede R$ 599 (20 / 50). A avaliação dura 14 dias por organização; troca de plano e reinício do servidor não reiniciam a avaliação. A configuração de produção não é criada nem alterada por estes testes.

| Estado | Login, histórico e arquivos autorizados | Novas operações, unidades, membros e ampliação de acessos |
|---|---|---|
| `trialing` ou `active`, dentro do período | Disponíveis conforme perfil e unidade | Permitidas dentro das permissões e quotas |
| Cancelamento agendado com período vigente | Disponíveis | Permitidas até o limite do período |
| Tolerância: `past_due` há menos de 7 dias, ou período pago vencido há menos de 7 dias sem renovação confirmada | Disponíveis | Permitidas, com os limites do plano pago; o portal avisa até quando |
| `none`, avaliação gratuita vencida, tolerância encerrada, `canceled`, `unpaid`, `paused`, `incomplete` | Disponíveis | Restritas |
| Falha ao verificar o estado comercial | Login e leituras não dependem desta consulta | Falha explícita; nenhuma operação é inventada como aceita |

Os limites usam epoch UTC. O fim é exclusivo: `agora < periodEnd` (e `agora < toleranciaAte` na tolerância). A tolerância de 7 dias conta da recusa do pagamento (`past_due_since`) ou do fim do período pago; a avaliação gratuita sem cartão e o cancelamento agendado não têm tolerância. As regras de permissões e o limite do plano continuam independentes da assinatura: pagar um plano não transforma equipe em administradora nem concede acesso a outra empresa. Desativar membros e revogar acessos continua disponível, preservando a proteção do último administrador ativo.

## Pendências offline e reentrega

Uma nova alteração recusada recebe `ASSINATURA_NECESSARIA` e não gera recibo aceito, versão ou alteração do registro. O cliente deve conservar a pendência até a assinatura voltar a permitir operações. A data informada pelo aparelho não concede tolerância: esse valor não comprova que a operação foi criada durante um período pago.

Uma alteração já aceita pelo servidor pode receber novamente seu recibo após o vencimento, sem duplicar dados. Uma faixa de lotes já emitida também permanece idempotente. A mesma pendência antes recusada pode ser enviada novamente depois de regularizar a assinatura. Nenhuma fila é descartada por vencimento e nenhum histórico é apagado. Arquivar uma pendência, se escolhido pelo usuário, permanece uma ação distinta e explícita.

## Implementação

- `api/src/subscription-access.js`: política central, validação da projeção pública e erros de acesso comercial.
- `public.subscription_access(uuid)`: consulta com JWT do membro; verifica organização e sessão; expõe apenas estado, período, cancelamento e autorização operacional. Não expõe Customer/Subscription IDs ou eventos financeiros.
- Migration `20261004000000_subscription_access.sql`: protege as escritas no banco, incluindo acesso direto pelos RPCs e Storage, sem depender da interface. Registros e versões, unidades, faixas, reservas de evidência, PDFs e aquisição de membros recebem proteção. Os helpers e cores anteriores permanecem privados.
- O estado comercial é travado na transação da escrita para evitar corrida com eventos de cobrança. O wrapper de sincronização conserva o resultado por alteração, incluindo recusas individuais sem efeitos parciais daquele item.
- A API devolve HTTP 402 nas ações web/reservas/aquisições restritas. Sincronização móvel conserva HTTP 200 com `aceitos`/`recusados`, permitindo preservar e reenviar os itens recusados.
- Uma reserva de membro ainda não finalizada também é verificada antes de criar a conta Auth. Uma assinatura vencida não gera nova conta órfã no retry; recibos já finalizados continuam idempotentes.

Não existe trial automático no boot ou na migration. Fixtures que precisam escrever iniciam uma avaliação pelo fluxo normal ou recebem um estado comercial explícito em seu banco descartável. Os dados de uso da instância interativa não são expirados nem reescritos para executar estes testes.

## Simulador isolado de eventos

`buildLocalApp({ allowBillingSimulation: true })` registra `POST /v1/local/assinatura/evento` somente no fixture de testes. O padrão é **false**. A API de produção não registra essa rota. Ela exige login de administrador, origem autorizada e CSRF; o tenant é obtido da sessão.

O simulador aceita `invoice.paid`, `invoice.payment_failed`, `customer.subscription.deleted` e `customer.subscription.updated`. O evento de pagamento exige um período fictício futuro de até 31 dias e plano dentro do uso atual. Um update não pode inventar pagamento nem estender período. IDs repetidos são idempotentes, IDs reutilizados com outros dados falham, eventos anteriores são ignorados e eventos futuros são recusados. Eventos com o mesmo segundo são processados na ordem local de recebimento. A resposta sempre informa `simulado: true`; não há cartão, dinheiro, invoice externa, fatura fiscal ou chamada Stripe.

Exemplo de evento para **fixture opt-in** já em avaliação:

```json
{"id":"evt_LocalFailed","type":"invoice.payment_failed","created":1791079200}
```

O timestamp deve ser compatível com o relógio injetado no teste. O arquivo JSON do fixture preserva estado da assinatura, deduplicação dos eventos e recibos de operações depois do restart; tokens de sessão não entram no arquivo. Os testes usam pastas temporárias próprias.

## Evidência executada

- 5 testes de política: estados, limite UTC, tenant, falha de consulta e projeção pública.
- 3 testes do simulador: ciclo, reentrega, ordem dos eventos, quotas e ausência de pagamento inventado.
- 3 integrações HTTP/JSON: ausência de plano, recusa por item, persistência/restart, recuperação de pendência e isolamento do simulador.
- 18 verificações PostgreSQL: autorização por tenant, leitura de histórico após inadimplência, idempotência de operações/faixas, proteção de novas aquisições, revogação, último administrador, regularização e limite UTC.
- 256 verificações do runner PostgreSQL completo aprovadas com fixtures comerciais explícitas, incluindo as migrations e a chamada do hook de assinatura.
- A suíte existente de domínio localhost e membros permaneceu com 17/17 testes aprovados; o provisionamento administrativo também recebeu regressão para reserva vencida e recibo finalizado.

Executar:

```powershell
node --test --test-concurrency=1 api/test/subscription-access.test.js api/test/local-subscriptions.test.js api/test/subscription-local-integration.test.js
python -X utf8 ferramentas/testar-postgres-local.py --api-hook-sem-carga api/scripts/test-subscription-postgres.mjs --output tmp/subscription-postgres/base.json
```

Os relatórios da rodada SQL estão em `docs/preparacao-local/evidencias/assinaturas-postgres-base.json` e `assinaturas-postgres-integracao.json`. Auth e Storage no runner PostgreSQL usam interfaces SQL mínimas; a execução não prova equivalência completa do Supabase hospedado ou desempenho na VPS.

## O que exige ambiente externo

Esta preparação valida a política e sua aplicação local. Produtos/Prices, Customer Portal, SMTP, webhook público, pagamento real, impostos e conciliação de reembolsos continuam dependentes da configuração do provedor e de homologação externa. O handler Stripe existente verifica assinatura e consulta o estado canônico da Subscription; o simulador local não substitui essa validação. A Stripe documenta os eventos de [ciclo de assinatura e risco](https://docs.stripe.com/billing/subscriptions/webhooks); reembolso/disputa são registrados para revisão e não são automaticamente interpretados como cancelamento pelo simulador.

Stripe Tax permanece desativado no fixture. Habilitar cobrança de impostos no ambiente real depende de configuração e registro tributário válidos; nenhum imposto ou obrigação fiscal é calculado nesta rodada local.

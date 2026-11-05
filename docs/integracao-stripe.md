# Assinatura Bopra com Stripe

> **Para ligar a cobrança real, siga [stripe-producao.md](stripe-producao.md).**
> O catálogo comercial está definido (Essencial R$ 99, Profissional R$ 249 e
> Rede R$ 599 por mês, [planos-e-precos.md](planos-e-precos.md)), e
> `infra/deploy/configurar-pagamento.sh` (com `api/scripts/configurar-stripe.mjs`)
> cria produtos, preços, webhook e portal de forma idempotente, só com chave
> restrita `rk_live_` em produção. Os eventos do webhook saem da mesma lista que a
> API trata (`STRIPE_EVENTS` em `api/src/stripe-billing.js`). A tolerância de 7
> dias depois de um pagamento que falhou está nos termos de uso (§4). O resto
> deste documento é o registro da homologação de outubro de 2026.

## Contexto e estado

A Bopra cobra assinatura das empresas que usam o sistema. Um tenant corresponde a um Customer da conta Stripe do produto. Os planos e Prices são definidos pela operação, em BRL; o navegador envia apenas o identificador do plano permitido pelo servidor.

O rebranding preserva metadados, IDs e chaves de idempotência `saniflow*` da integração.
Recursos de homologação listados abaixo mantêm seus nomes originais; não foram
renomeados nem recriados na Stripe. Veja [marca e compatibilidade](marca-bopra.md).

Implementação local: Payments via Checkout hospedado, Billing recorrente, portal de cobrança e consulta das últimas 20 faturas de assinatura. Connect fica para a etapa futura, sem criação de contas, pagamentos divididos ou transferências. Tax começa desativado.

Não existia integração Stripe no repositório. O comando solicitado `codex plugin add stripe@openai-curated` falhou porque este CLI não tem o subcomando `add`. O plugin oficial foi localizado e oferecido. O servidor MCP foi adicionado e a autenticação OAuth terminou com sucesso. As ferramentas Stripe e `stripe_implementation_planner` continuam ausentes do conjunto de ferramentas desta sessão; uma sessão nova precisa carregar o MCP. Após conferir os passos de instalação/conexão, o fallback solicitado `npx skills add https://docs.stripe.com --agent codex --yes --global` instalou as orientações oficiais. Este plano foi elaborado com essas orientações e documentação oficial; ainda não é um resultado do planner.

A Stripe CLI 1.53.0 foi instalada nesta máquina e agora está autenticada no sandbox separado de homologação, com `mode=test`. A autenticação OAuth do MCP também foi concluída, mas o plugin/planner continuam indisponíveis nesta sessão. CLI e OAuth não substituem a chave restrita do backend. Os ensaios desta rodada usam pagamentos fictícios no sandbox e PostgreSQL descartável no localhost; nenhuma operação live foi feita.

## Sandbox de homologação

Em 2026-10-03, a operação confirmou estes recursos criados pela CLI oficial no sandbox separado:

| Item | Estado confirmado |
| --- | --- |
| Conta de sandbox | `acct_1UMSkLIzACTVaOFb`, `mode=test`. |
| Plano de ensaio | `homologacao`, R$ 10 por mês, sem trial. |
| Price recorrente | `price_1UMbDLIzACTVaOFbvI2eCuPN`, BRL, `unit_amount=1000`, mensal. |
| Customer Portal próprio | `bpc_1UMbDRIzACTVaOFbvTgvVnB3`. |
| Tax e Connect | Tax desativado; Connect reservado para etapa futura. |
| Chave restrita do backend | Chave `rk_test_` criada pelo usuário, entregue fora do Git e validada nos fluxos reais; sete permissões revisadas. |
| Checkout real pago | Fatura de R$ 10 paga no sandbox; assinatura e entitlement confirmados via webhook. |
| Renovação e recusa | Test Clock real: renovação paga, recusa com `past_due`, retry pago e recuperação. |
| Cancelamento | Portal agenda fim do período; API reflete agenda; cancelamento terminal e nova tentativa validados. |

Para esse ensaio, a allowlist do servidor deve mapear `homologacao` ao Price acima e `STRIPE_PORTAL_CONFIGURATION_ID` deve apontar ao portal acima. Esses IDs identificam recursos de teste e não são credenciais. O catálogo de produção continua pendente; o valor de homologação não estabelece preço comercial.

A chave restrita lê Prices/Subscriptions/Invoices/Charges e cria Customers/Checkout/Portal Sessions. Os ensaios reais usaram esse arquivo externo e a role dedicada em banco local. OAuth da CLI foi usado separadamente para provisionar catálogo, Test Clock, cartão de teste e limpeza administrativa; não ampliamos a chave do backend. A rotação da chave de acesso total exposta na ferramenta foi confirmada pelo usuário; não foi comprovada por uma nova tentativa de autenticação com a chave antiga.

## Configuração

Configure fora do Git:

| Variável | Uso |
| --- | --- |
| `STRIPE_SECRET_KEY` | Chave restrita `rk_test_...` do sandbox; chave live somente em produção. |
| `STRIPE_WEBHOOK_SECRET` | Segredo `whsec_...` do listener local ou endpoint do ambiente correspondente. |
| `STRIPE_WEBHOOK_API_VERSION` | Padrão `2026-09-30.endive`. Para o listener CLI deste sandbox local, admite explicitamente `2026-08-26.dahlia` somente com chave de teste fora de produção. |
| `STRIPE_PRICE_MAP` | JSON, por exemplo `{"basico":"price_ID_CONFIGURADO"}`. Use Prices recorrentes ativos em BRL, com um Product por plano. |
| `STRIPE_PORTAL_RETURN_URL` | URL sem parâmetros ou fragmento no portal autorizado em `WEB_ORIGINS`. |
| `STRIPE_PORTAL_CONFIGURATION_ID` | Opcional, `bpc_...` da configuração Customer Portal deste ambiente. Definido somente pelo servidor; ausente usa a configuração padrão da Stripe. |
| `STRIPE_DATABASE_URL` | DSN Postgres exclusivo da role `saniflow_billing_worker`. |
| `STRIPE_DATABASE_CA_PEM` | Certificado CA da conexão, se necessário; produção verifica TLS. |
| `STRIPE_AUTOMATIC_TAX` | `false` inicialmente. |
| `STRIPE_TAX_REGISTRATION_CONFIRMED` | Só `true` depois de confirmar registro tributário ativo para habilitar Tax. |

Sem configuração Stripe, o módulo fica desativado. Uma configuração parcial falha na inicialização. Não existe preço real embutido no código nem coleta local de cartão. Chaves não pertencem ao frontend ou aos aplicativos.

O SDK está fixado na API `2026-09-30.endive`, incluindo a consulta canônica de Subscriptions após um evento. Em produção, configure o webhook snapshot nessa mesma versão. As permissões da chave restrita devem cobrir leitura de Prices, Subscriptions, Invoices, Charges e Checkout Sessions (retrieve/list); criação de Customers, Checkout Sessions e Customer Portal Sessions. Valide essa chave num sandbox antes da ativação.

### Versão do listener CLI local

No primeiro ensaio real deste sandbox, Checkout de teste foi pago, mas os três eventos encaminhados pela CLI 1.53.0 com `--latest` vieram com `api_version=2026-08-26.dahlia` e receberam 400 do guard de versão. Isso não comprova o lifecycle integrado. O listener disponibiliza a opção `--latest`, sem um parâmetro `--stripe-version` para escolher a versão emitida.

Para reproduzir esse listener no localhost, defina explicitamente `STRIPE_WEBHOOK_API_VERSION=2026-08-26.dahlia` junto da chave de teste e do segredo de assinatura do listener. O handler continua exigindo assinatura, modo test e igualdade exata da versão configurada; versões diferentes são rejeitadas. O SDK continua enviando `2026-09-30.endive` às APIs e consulta a Subscription atual, sem copiar seu estado de um snapshot antigo do evento. A compatibilidade dahlia é recusada com chave live ou `NODE_ENV=production`; nenhuma terceira versão é admitida. Em produção, o padrão e o único valor permitido permanecem endive.

As regressões de versão passaram; a suíte final tem **102/102 testes, zero skips**, com JUnit e resumo em `rodada-20/api-unit-final`. Stripe HTTP/Auth nessa suíte são fixtures. O ensaio real posterior confirmou webhook aceito, persistência, duas empresas, faturas, replay e cancelamento; a tentativa inicial rejeitada permanece em `stripe-real-tentativa-01`. A [documentação de testes de webhooks](https://docs.stripe.com/webhooks#test-webhook) e o [código oficial do listener CLI](https://github.com/stripe/stripe-cli/blob/master/pkg/cmd/listen.go) descrevem as opções do listener.

## Banco e permissões

A migration `20261003010000_stripe_billing.sql` cria tabelas privadas e uma role inicialmente `NOLOGIN`, sem superusuário, criação de roles ou bypass de RLS. O operador habilita o login e define uma senha gerenciada fora do repositório. O processo deve usar essa role dedicada, sem herdá-la em `authenticated`, `anon` ou qualquer conta cliente.

A role executa apenas `app_private.billing_worker(text,jsonb)` e não recebe SELECT ou escrita direta nas tabelas. A API usa parâmetros SQL, nunca concatena entrada em consultas. A conexão tem limites de pool, conexão, consulta e statement; em produção verifica o certificado TLS. A chave pública Supabase e o JWT do usuário continuam sendo usados para os RPCs públicos de leitura.

`public.billing_status(organization)` autoriza somente responsáveis técnicas e nutricionistas de um tenant ativo. `public.billing_entitled(organization)` autoriza membros ativos e devolve se a organização pode gravar: assinatura `active` ou `trialing` com período válido, ou dentro da tolerância. **Decisão de 05/11/2026 (suspensão e tolerância):** 7 dias de tolerância depois da recusa do pagamento (`past_due`, contados do primeiro evento com esse estado, guardado em `billing_accounts.past_due_since`) ou do fim de um período pago sem renovação confirmada; depois disso, novas gravações recebem `402 ASSINATURA_NECESSARIA`. Leitura, histórico, exportação e fila offline nunca são bloqueados. Durante a tolerância valem os limites do plano pago. `unpaid`, `canceled`, `paused`, `incomplete*`, o cancelamento agendado que chegou ao fim e a avaliação gratuita sem cartão não têm tolerância. `billing_status` devolve `tolerancia` e `toleranciaAte` para o portal. As novas tentativas de cobrança da Stripe precisam manter a assinatura em `past_due` por pelo menos 7 dias: se ela passar antes a `unpaid` ou `canceled`, a tolerância termina junto. Regra completa em [planos e preços](planos-e-precos.md); implementação em `app_private.subscription_entitlement` (migrations `20261105100000_tolerancia_da_assinatura*.sql`) e `api/src/subscription-access.js`. Nenhum endpoint entrega IDs de Customers ou Subscriptions ao navegador.

## Fluxos

1. Checkout autentica a sessão e verifica Origin, CSRF e perfil. Usa a organização derivada da sessão, não um ID fornecido no corpo.
2. Uma reserva persistida identifica o checkout por uma hora. Repetições usam a mesma idempotency key; um checkout aberto é reutilizado. Toda intenção sem ACK consulta as sessões do Customer antes de criar ou recuperar Checkout. Quando houver menos de 30 minutos mais uma margem de execução, a consulta também decide se é possível renovar a intenção. Uma sessão encontrada é revinculada; somente uma consulta concluída sem correspondência permite renovar a intenção, com comparação atômica do ID anterior. Falha ou paginação além de mil sessões mantém a intenção e devolve erro recuperável. Se há registro de criação iniciada sem ACK e a janela segura expirou, uma lista sem correspondência não prova ausência: a API mantém a intenção e exige reconciliação até a sessão ficar visível ou revisão administrativa. A lease vencida não autoriza outra intenção nesse caso. Intenções de antes da migration 210 não registravam esse início: uma ativação sobre base já usada deve drenar/reconciliar administrativamente as intenções antigas sem ACK antes de liberar Checkout. Uma consulta vazia não comprova que uma chamada antiga ainda invisível nunca começou. Uma assinatura já existente bloqueia a criação de outra e direciona a gestão ao portal.
3. O Customer é vinculado ao tenant antes de criar o Checkout. O Price precisa estar ativo, recorrente, em BRL e no modo correto.
4. A página de retorno apenas retorna ao portal. A confirmação de pagamento e mudanças de estado vêm do webhook.
5. O webhook verifica a assinatura nos bytes originais e a tolerância de timestamp de 300 segundos. Rejeita ambiente, conta Connect ou versão incompatíveis.
6. O Customer recebido é resolvido por vínculo persistido, sem usar metadata para conceder acesso. Uma lease de 60 segundos por Customer serializa a leitura do estado atual da Subscription. Falhas mantêm resposta de erro para nova tentativa. Eventos repetidos não têm novo efeito; eventos atrasados releem o estado atual.
7. Faturas são consultadas somente pelo Customer persistido do tenant autenticado. O portal Stripe gerencia cartão, cancelamento e alterações conforme a configuração permitida no Dashboard.

## Webhooks necessários

Inscreva apenas:

- `checkout.session.completed`
- `checkout.session.async_payment_succeeded`
- `customer.subscription.created`
- `customer.subscription.updated`
- `customer.subscription.deleted`
- `invoice.paid`
- `invoice.payment_failed`
- `charge.dispute.created`
- `charge.refunded`
- `radar.early_fraud_warning.created`

Eventos de risco ficam registrados por Customer e aparecem no contador `riskEvents` do status de cobrança. A integração atual não identifica a assinatura afetada nem implementa cancelamento, reembolso ou restrição automática por disputa. O contrato atual é somente um contador por empresa; a política de acompanhamento continua pendente. Se uma futura ação precisar da assinatura afetada, a API atual exige resolver PaymentIntent → InvoicePayments (com paginação) → Invoice.parent.subscription_details.subscription, conforme o [guia de eventos de risco](https://docs.stripe.com/billing/subscriptions/webhooks#refund-events). A Bopra não guarda cópia de nome/endereço/email de Customer, por isso `customer.updated` não é necessário neste módulo.

### Recuperação de Checkout

A migration adicional `20261003021000_stripe_checkout_recovery.sql` mantém a interface pública do worker e revoga a execução direta do core anterior. Ela corrige dois casos:

- Uma tentativa sem sessão persistida não cria Checkout com `expires_at` menor que o mínimo de 30 minutos da Stripe. A API reconcilia antes de renovar; recuperações concorrentes mantêm uma única nova intenção e chave de idempotência.
- `complete` exige aguardar a confirmação da assinatura. Uma transição confirmada para `canceled` ou `incomplete_expired` limpa o Checkout anterior; um evento repetido não apaga uma nova tentativa. Para registros históricos que ainda guardam o Checkout concluído, a recuperação exige que a assinatura terminal persistida seja a mesma da sessão.

O identificador determinístico da sessão serve para recuperar uma intenção, sempre dentro do Customer persistido do tenant. Ele não concede acesso por metadata. Customer, client_reference_id, modo e ambiente da sessão também são verificados. Uma sessão remota expirada permite uma nova intenção; uma sessão concluída ainda sem lifecycle confirmado devolve 409. Sessões do formato legado, com identificador curto sem UUID e sem metadata da intenção, bloqueiam criação e renovação para reconciliação administrativa. O hash curto não prova a intenção e não permite vínculo automático; parâmetros antigos não são repetidos com o formato novo. A [API de Checkout](https://docs.stripe.com/api/checkout/sessions/create#checkout_session_create-expires_at) exige expiração entre 30 minutos e 24 horas da criação.

## Testes e critérios para ativação

Execute `npm test` dentro de `api` e os testes PostgreSQL locais. Os 37 testes de módulo Stripe usam assinatura real do SDK em eventos fictícios; Stripe HTTP e o armazenamento são simulados para não gerar cobranças. Eles cobrem Origin, CSRF, perfil, allowlist, escopo de faturas, assinatura, tamanho do body, modo, versão, replay, ordem de reserva da lease antes da leitura canônica, TTL curto, recuperação paginada, falha fechada da reconciliação, Checkout concluído e configuração do Portal definida pelo servidor.

`api/test/stripe-postgres.integration.mjs` combina os handlers Fastify, o SDK que assina/verifica webhooks e a persistência PostgreSQL real usando a conexão da role `saniflow_billing_worker`. As verificações cobrem duas empresas, idempotência do checkout, isolamento financeiro, ausência de acesso direto às tabelas, disputa pela lease entre dois webhooks, replay sem nova leitura Stripe, recuperação da entrega concorrente, evento atrasado, entitlement e faturas. Auth e chamadas HTTP à Stripe são fixtures nessa suíte; o resultado não demonstra uma cobrança ou um login na Stripe.

O módulo exporta `runStripePostgresChecks({databaseUrl})` para ser incorporado ao runner HTTP. Para executá-lo isoladamente sobre um banco temporário com fixtures, use o runner abaixo com `--output` absoluto e uma pasta existente:

```text
python ferramentas/testar-postgres-local.py --api-hook-sem-carga api/test/stripe-postgres.integration.mjs --output CAMINHO_ABSOLUTO/stripe-postgres/base.json
```

Esse modo roda as fixtures SQL e o hook isolado, sem repetir o benchmark de carga. O runner encerra o PostgreSQL depois dos testes e guarda somente resultados sem senha ou DSN. Não execute esse hook em um banco persistente: ele reativa uma membership de fixture, limpa as contas financeiras fictícias e provisiona uma senha temporária para a role de teste.

Rodada de 2026-10-03: **25/25 cenários Stripe com PostgreSQL real passaram**, junto dos **97/97 casos do runner SQL**, em PostgreSQL 18 isolado no localhost. Evidência: `docs/auditoria-producao-2026-10-03/rodada-2/stripe-postgres/api-postgres-local.json` e `stripe-postgres/base.json`. Isso comprova a integração local dos handlers com o banco e suas permissões; o Supabase completo alvo usa PostgreSQL 15, e o fluxo remoto Stripe permanece pendente.

Retomada de Checkout em 2026-10-03: **35/35 cenários Stripe com PostgreSQL real**, **238/238 verificações do runner sem carga**, **21/21 testes Stripe de módulo** e **80/80 testes da API** passaram. O hook cobre também recuperação concorrente de intenção, ACK perdido, Checkout concluído, cancelamento seguido de nova tentativa, replay preservando essa tentativa e ACL do core revogado. Evidência local: `tmp/stripe-checkout-recovery/retry-base.json` e `api-postgres-local.json`. Essa rodada é histórica, anterior às correções adicionais de intenção/plano e ao listener real. O primeiro ensaio deixou uma lease válida de uma fixture anterior de owner incorreto; a sequência independente foi corrigida para começar após expiração simulada dessa lease, sem alterar o protocolo de produção. A repetição final usou PostgreSQL 18.4 descartável, com `carga: null`; chamadas à Stripe e Auth continuam simuladas nesse hook.

### Evidências finais de sandbox e localhost

| Roteiro | Resultado | Limites |
| --- | --- | --- |
| API e segurança | 102/102, Stripe 37/37; `rodada-20/api-unit-final`. | SDK assina eventos fictícios; HTTP Stripe/Auth simulados. |
| Recuperação com banco | 53/53; `stripe-postgres-final/api-postgres-local.json`. | PostgreSQL 18 local; Stripe HTTP/Auth simulados. |
| Prontidão de implantação | 8/8 HTTP; `stripe-readiness/api-postgres-local.json`. | Worker real; Auth settings simuladas, sem chamada à Stripe. |
| Checkout e Portal hospedados | 27/27; `stripe-real/api-postgres-local.json`. | Stripe/SDK/webhooks e PG reais; Auth/CSRF são fixtures. |
| Test Clock de Billing | 17/17; `stripe-clock/tentativa-2/api-postgres-local.json`. | Assinatura e Customer provisionados administrativamente para o Clock; não usa Checkout. |
| Base SQL da rodada real | 252/252, cluster encerrado, `carga: null`. | Interfaces SQL mínimas de Auth/Storage; não executa Supabase completo. |

Todos os caminhos da tabela pertencem a `docs/auditoria-producao-2026-10-03/rodada-20/`. As tentativas anteriores são preservadas com seus resultados e explicadas no relatório da rodada. O roteiro real não substitui o benchmark de 20 empresas/100 mil registros/50 usuários do checkpoint anterior.

O Checkout criou sessões distintas para A/B, confirmou pagamento somente em A, conferiu a fatura paga e o Portal configurado com a chave restrita. O Portal agendou cancelamento e o worker recebeu o estado canônico: `cancel_at` igual ao fim efetivo do item pode ocorrer com `cancel_at_period_end=false`. A API reconhece esse formato sem inferir o prazo originalmente contratado. O acesso continua válido até o período terminar; cancelamento terminal revoga entitlement e permite nova tentativa, sem mudar B.

O Clock avançou o período na Stripe, gerou nova fatura paga e atualizou o banco. O cartão oficial de recusa produziu fatura não paga e `past_due`, revogando entitlement. Após restaurar cartão e pagar a mesma fatura, o estado canônico e o banco voltaram a `active`; B ficou intacta em cada fase. Assinaturas fictícias e recursos do Clock foram encerrados ao final.

Os listeners locais tiveram 5xx por disputa da lease de Customer (`55P03`). A CLI não faz retry automático. Os harnesses registram esses 5xx e reenviam explicitamente os bytes e a assinatura genuínos mantidos só em memória, dentro da tolerância de 300 segundos. As reentregas tiveram 200 e um efeito por ID; replay não duplica o ledger e adulteração é rejeitada. Isso prova recuperação local por reentrega; disponibilidade do endpoint HTTPS e retry do provedor em produção continuam critérios de implantação.

A migration `20261003022000_stripe_readiness.sql` e `/ready` verificam a conexão real da role dedicada, ACLs, RLS e a migration de recuperação. Schema ausente ou privilégio indevido produz 503 genérico. O hook PostgreSQL do CI inclui os oito cenários HTTP; os testes sandbox interativos não entram no CI e não recebem chaves no GitHub.

### CI e revisão final

Fonte executável `7eb1efa77cde44dc61a78c3637480dc1ede21acb`: API 102/102, apps/core e verificações de dependências passaram. Supabase completo localhost teve 70/70 cenários e o template VPS/containers passou. As migrations 210/220 e os oito casos HTTP de readiness estão no CI. Os harnesses Stripe reais continuam locais, com chave externa ao Git; o CI não usa essa chave.

O workflow geral foi reprovado por **desempenho**, preservado em `rodada-20/ci7eb1efa`: SQL p95 2527,678/2561,187 ms contra alvo 2000 ms; HTTP 6186,09 ms contra alvo 5000 ms, para 20 empresas, 100 mil registros e 50 usuários. Nenhum erro/vazamento/divergência foi detectado nessas verificações. Os 53 casos Stripe e oito de readiness passaram; o caso de latência HTTP falhou. Não há prova de regressão causal pela Stripe ou de capacidade estável da VPS. Não alteramos SLA, dataset ou medidor e não repetimos a carga para obter verde.

O Jev sustentou os seis diagnósticos Stripe com confiança de 89–90%; o diagnóstico adicional da carga teve 86%. São avaliações específicas, sem garantia de 90% em tudo nem liberação de produção. Pedidos, respostas e hashes estão em `rodada-20/revisao-stripe` e `revisao-carga`.

[Verificação](https://github.com/lucaszaous-creator/saniflow/actions/runs/37162132916) · [Supabase localhost/VPS](https://github.com/lucaszaous-creator/saniflow/actions/runs/37162132919).

### O que ainda impede cobrança em produção

1. Definir catálogo comercial, preços, dunning (tentativas da Stripe) e cancelamento/prorrateio. A tolerância à inadimplência (7 dias) e o acesso ao histórico (sempre preservado) já estão decididos. O plano R$ 10 é de homologação.
2. Prover chave restrita live, role de banco, CA/TLS, endpoint HTTPS com webhook snapshot endive, segredos e Portal/Prices do ambiente correto; repetir readiness, autorização real/cookies e isolamento nesse ambiente. Esta rodada não exercita GoTrue/cookies reais junto da Stripe real.
3. Validar entrega e reentrega pelo endpoint implantado, monitorar falhas/leases e restaurar backup com rollback. Não basta o sandbox local.
4. Executar roteiro real de disputa, reembolso e alerta de fraude com a rotina operacional correspondente. O contador atual foi exercitado por fixtures; não há ação automática por risco.
5. Carregar o MCP/planner em uma sessão que disponibilize as ferramentas e comparar o plano. Nesta sessão o planner continua indisponível. A revisão Jev da rodada é registrada separadamente; sua confiança avalia diagnósticos específicos.
6. Concluir os critérios gerais de produção do relatório da Bopra, incluindo SMTP, DNS/TLS, aparelhos/impressoras, privacidade e carga na VPS alvo.

Nenhum recurso live foi provisionado, nenhuma migration foi enviada ao Supabase remoto e nenhum endpoint sanitário foi bloqueado pela assinatura. `billing_entitled` existe como decisão consultável. A política de bloqueio foi decidida em 05/11/2026 (7 dias de tolerância, acima).

Tax exige registro ativo, classificação do Product, tax behavior e configuração do endereço. A chave `automatic_tax` sozinha não garante cobrança de tributo. A [lista atual de países suportados](https://docs.stripe.com/tax/supported-countries) não inclui Brasil; o [guia de América Latina](https://docs.stripe.com/tax/supported-countries/latin-america-and-caribbean) limita operação doméstica nessa região ao México. Para o contexto aparente de empresa e clientes brasileiros, a automação fiscal doméstica via Stripe Tax continua pendente de uma solução compatível. Confirme o país da conta antes de habilitar Tax. Os registros e configurações de sandbox são separados do modo live. Connect exige uma decisão futura sobre contas, responsabilidades e fluxo de dinheiro antes de implementação.

## Fontes oficiais

- [Stripe MCP e planner](https://docs.stripe.com/mcp)
- [Checkout Sessions](https://docs.stripe.com/api/checkout/sessions/create)
- [Customer Portal Sessions](https://docs.stripe.com/api/customer_portal/sessions/create)
- [Eventos e verificação de assinatura](https://docs.stripe.com/webhooks)
- [Webhooks de assinaturas](https://docs.stripe.com/billing/subscriptions/webhooks)
- [Stripe Tax em assinaturas](https://docs.stripe.com/billing/taxes/collect-taxes)
- [Versões da API e SDK](https://docs.stripe.com/upgrades)

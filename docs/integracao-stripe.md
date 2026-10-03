# Assinatura Saniflow com Stripe

## Contexto e estado

O Saniflow cobra assinatura das empresas que usam o sistema. Um tenant corresponde a um Customer da conta Stripe do Saniflow. Os planos e Prices são definidos pela operação, em BRL; o navegador envia apenas o identificador do plano permitido pelo servidor.

Implementação local: Payments via Checkout hospedado, Billing recorrente, portal de cobrança e consulta das últimas 20 faturas de assinatura. Connect fica para a etapa futura, sem criação de contas, pagamentos divididos ou transferências. Tax começa desativado.

Não existia integração Stripe no repositório. O comando solicitado `codex plugin add stripe@openai-curated` falhou porque este CLI não tem o subcomando `add`. O plugin oficial foi localizado e oferecido. O servidor MCP foi adicionado e a autenticação OAuth terminou com sucesso. As ferramentas Stripe e `stripe_implementation_planner` continuam ausentes do conjunto de ferramentas desta sessão; uma sessão nova precisa carregar o MCP. Após conferir os passos de instalação/conexão, o fallback solicitado `npx skills add https://docs.stripe.com --agent codex --yes --global` instalou as orientações oficiais. Este plano foi elaborado com essas orientações e documentação oficial; ainda não é um resultado do planner.

A Stripe CLI 1.53.0 foi instalada nesta máquina. A verificação `stripe whoami --format json`, capturada sem imprimir dados da conta, indica CLI sem autenticação. Nenhuma variável Stripe está configurada no processo atual, e não há configuração nos caminhos convencionais da CLI ou nos arquivos `.env` da raiz e de `api`. A autenticação OAuth do MCP não configura uma chave privada no backend. Para o teste integrado com a Stripe, forneça pelo cofre uma chave restrita de um sandbox separado; não envie a chave no chat. Não foi criado Customer, Price ou pagamento na Stripe nesta rodada.

## Configuração

Configure fora do Git:

| Variável | Uso |
| --- | --- |
| `STRIPE_SECRET_KEY` | Chave restrita `rk_test_...` do sandbox; chave live somente em produção. |
| `STRIPE_WEBHOOK_SECRET` | Segredo `whsec_...` do listener local ou endpoint do ambiente correspondente. |
| `STRIPE_PRICE_MAP` | JSON, por exemplo `{"basico":"price_ID_CONFIGURADO"}`. Use Prices recorrentes ativos em BRL, com um Product por plano. |
| `STRIPE_PORTAL_RETURN_URL` | URL sem parâmetros ou fragmento no portal autorizado em `WEB_ORIGINS`. |
| `STRIPE_DATABASE_URL` | DSN Postgres exclusivo da role `saniflow_billing_worker`. |
| `STRIPE_DATABASE_CA_PEM` | Certificado CA da conexão, se necessário; produção verifica TLS. |
| `STRIPE_AUTOMATIC_TAX` | `false` inicialmente. |
| `STRIPE_TAX_REGISTRATION_CONFIRMED` | Só `true` depois de confirmar registro tributário ativo para habilitar Tax. |

Sem configuração Stripe, o módulo fica desativado. Uma configuração parcial falha na inicialização. Não existe preço real embutido no código nem coleta local de cartão. Chaves não pertencem ao frontend ou aos aplicativos.

O SDK está fixado na API `2026-09-30.endive`. Configure o webhook snapshot nessa mesma versão. As permissões da chave restrita devem cobrir leitura de Prices, Subscriptions, Invoices e Charges; criação de Customers, Checkout Sessions e Customer Portal Sessions. Valide essa chave num sandbox antes da ativação.

## Banco e permissões

A migration `20261003010000_stripe_billing.sql` cria tabelas privadas e uma role inicialmente `NOLOGIN`, sem superusuário, criação de roles ou bypass de RLS. O operador habilita o login e define uma senha gerenciada fora do repositório. O processo deve usar essa role dedicada, sem herdá-la em `authenticated`, `anon` ou qualquer conta cliente.

A role executa apenas `app_private.billing_worker(text,jsonb)` e não recebe SELECT ou escrita direta nas tabelas. A API usa parâmetros SQL, nunca concatena entrada em consultas. A conexão tem limites de pool, conexão, consulta e statement; em produção verifica o certificado TLS. A chave pública Supabase e o JWT do usuário continuam sendo usados para os RPCs públicos de leitura.

`public.billing_status(organization)` autoriza somente responsáveis técnicas e nutricionistas de um tenant ativo. `public.billing_entitled(organization)` autoriza membros ativos e devolve se a assinatura está `active` ou `trialing`, com período ainda válido. A decisão comercial sobre suspensão, tolerância a inadimplência e acesso aos dados armazenados precisa ser definida antes de ativar bloqueio por assinatura. Nenhum endpoint entrega IDs de Customers ou Subscriptions ao navegador.

## Fluxos

1. Checkout autentica a sessão e verifica Origin, CSRF e perfil. Usa a organização derivada da sessão, não um ID fornecido no corpo.
2. Uma reserva persistida identifica o checkout por uma hora. Repetições usam a mesma idempotency key; um checkout aberto é reutilizado. Uma assinatura já existente bloqueia a criação de outra e direciona a gestão ao portal.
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

Eventos de risco ficam registrados e aparecem no contador `riskEvents` do status de cobrança. Isso exige acompanhamento operacional; o código não inventa uma regra automática de cancelar assinatura por disputa. O Saniflow não guarda cópia de nome/endereço/email de Customer, por isso `customer.updated` não é necessário neste módulo.

## Testes e critérios para ativação

Execute `npm test` dentro de `api` e os testes PostgreSQL locais. Os 15 testes de módulo Stripe usam assinatura real do SDK em eventos fictícios; Stripe HTTP e o armazenamento são simulados para não gerar cobranças. Eles cobrem Origin, CSRF, perfil, allowlist, escopo de faturas, assinatura, tamanho do body, modo, versão, replay e ordem de reserva da lease antes da leitura canônica.

`api/test/stripe-postgres.integration.mjs` combina os handlers Fastify, o SDK que assina/verifica webhooks e a persistência PostgreSQL real usando a conexão da role `saniflow_billing_worker`. As verificações cobrem duas empresas, idempotência do checkout, isolamento financeiro, ausência de acesso direto às tabelas, disputa pela lease entre dois webhooks, replay sem nova leitura Stripe, recuperação da entrega concorrente, evento atrasado, entitlement e faturas. Auth e chamadas HTTP à Stripe são fixtures nessa suíte; o resultado não demonstra uma cobrança ou um login na Stripe.

O módulo exporta `runStripePostgresChecks({databaseUrl})` para ser incorporado ao runner HTTP. Para executá-lo isoladamente sobre um banco temporário com fixtures, use o runner abaixo com `--output` absoluto e uma pasta existente:

```text
python ferramentas/testar-postgres-local.py --api-hook api/test/stripe-postgres.integration.mjs --output CAMINHO_ABSOLUTO/stripe-postgres/base.json
```

O runner encerra o PostgreSQL depois dos testes e guarda somente resultados sem senha ou DSN. Não execute esse hook em um banco persistente: ele reativa uma membership de fixture, limpa as contas financeiras fictícias e provisiona uma senha temporária para a role de teste.

Rodada de 2026-10-03: **25/25 cenários Stripe com PostgreSQL real passaram**, junto dos **97/97 casos do runner SQL**, em PostgreSQL 18 isolado no localhost. Evidência: `docs/auditoria-producao-2026-10-03/rodada-2/stripe-postgres/api-postgres-local.json` e `stripe-postgres/base.json`. Isso comprova a integração local dos handlers com o banco e suas permissões; o Supabase completo alvo usa PostgreSQL 15, e o fluxo remoto Stripe permanece pendente.

Antes de usar dinheiro real, falta concluir no sandbox autenticado:

1. Criar Products e Prices definitivos, confirmar os preços e cadastrar seus IDs na allowlist.
2. Habilitar o Customer Portal, com produtos e Prices correspondentes à allowlist do servidor; conferir cancelamento e prorrateio. Mudanças de plano permitidas no Dashboard precisam respeitar essa mesma política. Os webhooks recebem o estado canônico de assinaturas vinculadas ao Customer, incluindo alterações administrativas realizadas na Stripe.
3. Usar Stripe CLI `stripe listen --forward-to localhost:8080/v1/stripe/webhook`, salvar o segredo do listener no ambiente local e cadastrar os tipos de evento listados.
4. Completar Checkout no sandbox e validar assinatura, cobrança inicial, renovação, falha de pagamento, cancelamento, recuperação, replay, entrega fora de ordem e faturas entre dois tenants.
5. Simular disputa, reembolso e alerta de fraude; validar registro e rotina de acompanhamento.
6. Confirmar política de inadimplência e proteção do histórico existente antes de ativar restrição por assinatura.
7. Prover role de banco, segredo de webhook, TLS e chave restrita em produção; repetir os testes do ambiente sem cobranças reais.
8. Concluir a revisão do planner numa sessão que carregue as ferramentas Stripe e revisar os resultados com o Jev.

Tax exige registro ativo, classificação do Product, tax behavior e configuração do endereço. A chave `automatic_tax` sozinha não garante cobrança de tributo. A [lista atual de países suportados](https://docs.stripe.com/tax/supported-countries) não inclui Brasil; o [guia de América Latina](https://docs.stripe.com/tax/supported-countries/latin-america-and-caribbean) limita operação doméstica nessa região ao México. Para o contexto aparente de empresa e clientes brasileiros, a automação fiscal doméstica via Stripe Tax continua pendente de uma solução compatível. Confirme o país da conta antes de habilitar Tax. Os registros e configurações de sandbox são separados do modo live. Connect exige uma decisão futura sobre contas, responsabilidades e fluxo de dinheiro antes de implementação.

## Fontes oficiais

- [Stripe MCP e planner](https://docs.stripe.com/mcp)
- [Checkout Sessions](https://docs.stripe.com/api/checkout/sessions/create)
- [Customer Portal Sessions](https://docs.stripe.com/api/customer_portal/sessions/create)
- [Eventos e verificação de assinatura](https://docs.stripe.com/webhooks)
- [Webhooks de assinaturas](https://docs.stripe.com/billing/subscriptions/webhooks)
- [Stripe Tax em assinaturas](https://docs.stripe.com/billing/taxes/collect-taxes)
- [Versões da API e SDK](https://docs.stripe.com/upgrades)

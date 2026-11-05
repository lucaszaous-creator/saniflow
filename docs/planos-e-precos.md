# Planos e preços propostos — validação local

Os valores abaixo são decisões de produto autorizadas para esta fase de desenvolvimento. Servem à simulação em localhost; não há venda, pagamento, cartão ou ativação de infraestrutura externa. Antes do lançamento, o catálogo comercial e os preços configurados no provedor de cobrança precisam ser confirmados.

| Plano | Mensalidade proposta | Unidades ativas | Membros ativos |
| --- | ---: | ---: | ---: |
| Essencial | R$ 99 | 1 | 3 |
| Profissional | R$ 249 | 5 | 15 |
| Rede | R$ 599 | 20 | 50 |

Os três planos incluem o mesmo núcleo operacional: visitas e checklists, não conformidades e ações, agenda, lotes e validades, temperaturas, documentos e fichas técnicas. O tamanho da carteira e da equipe diferencia os planos. A cobrança é mensal por organização. Não há plano anual, custo por registro nem impressão de etiquetas nesta fase.

R$ 99 oferece entrada para uma única unidade com equipe pequena; R$ 249 atende consultorias com cinco unidades; R$ 599 permite testar uma operação com vinte unidades sem tornar o primeiro acesso caro. São hipóteses comerciais a validar com custos reais de hospedagem, armazenamento, suporte e aquisição de clientes quando a infraestrutura for contratada. Esses custos ainda não foram medidos, por isso não há alegação de margem ou comparação com concorrentes.

Cada organização tem até 14 dias de avaliação uma única vez, sem cartão. Trocar de plano preserva o fim da avaliação. Reduzir o plano exige adequar unidades e membros aos novos limites. O cancelamento é agendado para o fim do período; pode ser desfeito antes do encerramento. Quando a avaliação local termina, a simulação deixa de ativar ou renovar assinaturas. Uma nova contratação requer a integração de cobrança em sandbox; não concede outro período gratuito nem inventa um pagamento aprovado.

## Pagamento pendente: 7 dias de tolerância

Decisão de produto de 05/11/2026. Quando o pagamento falha ou o período pago
termina sem renovação confirmada, a organização tem **7 dias de tolerância**
antes de as gravações pararem:

| Situação | A tolerância conta a partir de |
| --- | --- |
| Fatura recusada (`past_due` na Stripe) | o momento da recusa (o primeiro evento com `past_due`), nunca depois do fim do período |
| `active` ou `trialing` de uma assinatura da Stripe cujo período terminou sem renovação confirmada | o fim do período |

Durante a tolerância tudo continua funcionando, com os limites do plano pago, e o
portal avisa na faixa da conta e na tela Assinatura: "Pagamento pendente.
Regularize até DD/MM para não bloquear novos registros." No fim do 7º dia (o
segundo final é exclusivo, como no resto da cobrança) as novas gravações passam
a receber `402 ASSINATURA_NECESSARIA`; leitura, histórico, exportação e a fila
offline dos aplicativos continuam disponíveis, e o que ficou na fila sincroniza
quando o pagamento é regularizado.

Não têm tolerância: `unpaid`, `canceled`, `paused`, `incomplete` e
`incomplete_expired`; o cancelamento agendado que chegou ao fim (a pessoa
escolheu encerrar); e a avaliação gratuita de 14 dias sem cartão, que termina no
último dia, como descrito acima (não há pagamento pendente).

A regra é a mesma no banco (`app_private.subscription_entitlement`, migrations
`20261105100000_tolerancia_da_assinatura*.sql`), na API
(`api/src/subscription-access.js`, `SUBSCRIPTION_POLICY` versão `2026-11-05`) e
no servidor local simulado.

## Plano menor que o uso

Quando a organização passa para um plano menor (troca pelo portal de cobrança da
Stripe, ou o fim da assinatura, que volta ao limite do Essencial) e o uso fica
acima dos novos limites, **ninguém é desativado e nenhuma unidade é desligada**.
Só ficam recusados novos membros, convites, reativações de membros e unidades
novas, até o uso caber no plano. A tela Assinatura do portal explica: "Sua equipe
está acima do limite do plano. Ninguém perde o acesso, mas novos membros e
unidades ficam bloqueados até caber no plano." A contratação simulada em
localhost continua exigindo que o uso caiba no plano escolhido.

O portal apresenta plano, valor, limites e condições antes da confirmação. Em localhost, exige aceite explícito de que a operação é simulada e mantém o estado no servidor local. O catálogo devolvido pela API é a autoridade para os preços e limites locais. No billing real, os IDs de preços do servidor e o checkout Stripe são a autoridade; a interface não ativa assinatura real por conta própria.

Membros entram só por convite, em **Equipe e membros → Convidar pessoa**: a
pessoa recebe um link de uso único, válido por 7 dias, escolhe a própria senha e
fica com login, perfil e unidades próprios. O administrador ocupa uma vaga ativa e
cada convite pendente também, até ser aceito, cancelado ou vencer. Desativar libera
uma vaga e preserva os registros; reativar exige vaga disponível. Unidades podem
ser cadastradas em **Unidades** ou pelo botão **Gerenciar unidades** na equipe.
O servidor confere os limites, inclusive em cadastros concorrentes; esconder um
botão na interface não é a proteção do plano.

## Contrato do portal local

- `GET /v1/portal/assinatura`: `modo: "local"`, `planos`, `catalogo`, `assinatura`, `acesso`, `uso`, `limite`.
- `catalogo`: objetos com `id`, `nome`, `precoMensalCentavos`, `unidades`, `membros`, `diasTeste`.
- `assinatura`: `status`, `plano`, `trial_end`, `current_period_end`, `cancel_at_period_end`, `past_due_since` (só em `past_due`), `tolerancia` e `toleranciaAte`. Datas em segundos Unix.
- `uso`: unidades e membros ativos; `limite`: `plano`, `unidades` e `membros` do plano em vigor (na tolerância, o plano pago). A API com Stripe devolve `uso`, `limite` e, em `assinatura`, `tolerancia` e `toleranciaAte`, no mesmo formato (`public.billing_status`).
- `POST /v1/portal/assinatura/checkout`: corpo `{ "plano": "essencial" }`; resposta com `simulado: true` e `assinatura`.
- `POST /v1/portal/assinatura/cancelar` e `/reativar`: corpo vazio; resposta com `simulado: true`.
- `GET /v1/portal/assinatura/faturas`: lista vazia, pois não há cobranças na simulação.

Todas as rotas usam autenticação, escopo de organização e CSRF da API. O frontend envia a seleção de plano e recarrega o estado confirmado pelo servidor. A seleção na landing usa `portal/index.html?plano=...`; a revisão aparece após login técnico autorizado. Em produção, o portal continua usando a API configurada e o checkout/portal seguros da Stripe.

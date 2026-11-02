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

- `GET /v1/portal/assinatura`: `modo: "local"`, `planos`, `catalogo`, `assinatura`, `uso`.
- `catalogo`: objetos com `id`, `nome`, `precoMensalCentavos`, `unidades`, `membros`, `diasTeste`.
- `assinatura`: `status`, `plano`, `trial_end`, `current_period_end`, `cancel_at_period_end`. Datas em segundos Unix.
- `POST /v1/portal/assinatura/checkout`: corpo `{ "plano": "essencial" }`; resposta com `simulado: true` e `assinatura`.
- `POST /v1/portal/assinatura/cancelar` e `/reativar`: corpo vazio; resposta com `simulado: true`.
- `GET /v1/portal/assinatura/faturas`: lista vazia, pois não há cobranças na simulação.

Todas as rotas usam autenticação, escopo de organização e CSRF da API. O frontend envia a seleção de plano e recarrega o estado confirmado pelo servidor. A seleção na landing usa `portal/index.html?plano=...`; a revisão aparece após login técnico autorizado. Em produção, o portal continua usando a API configurada e o checkout/portal seguros da Stripe.

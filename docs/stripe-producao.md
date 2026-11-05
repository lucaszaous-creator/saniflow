# Ligar a cobrança real (Stripe em produção)

O último passo antes de vender. Tudo o que roda na VPS já está pronto e testado:
um comando cria ou acha, na sua conta Stripe, os três planos, o portal do cliente
e o webhook, grava a configuração na VPS e reinicia a API. O que fica com você
é a conta Stripe, a chave e a compra de conferência.

Tempo: 30 minutos, fora a espera da ativação da conta pela Stripe (de minutos a
alguns dias, se ela pedir documento).

## Antes de começar

- [ ] A VPS está instalada e a conferência passa (`sudo infra/deploy/conferir-producao.sh`).
- [ ] As páginas legais publicadas têm os dados da empresa
      ([dados-da-empresa.md](dados-da-empresa.md)). Sem isso o
      `configurar-pagamento.sh` recusa a chave de produção.
- [ ] Ensaio feito com a chave de teste (passo 0).

## 0. Ensaio com a chave de teste (opcional, recomendado)

No painel da Stripe, ligue o **modo de teste**, copie a chave secreta de teste
(`sk_test_...`, em Desenvolvedores > Chaves de API) e, na VPS:

```bash
cd ~/bopra
sudo infra/deploy/configurar-pagamento.sh --teste
```

No portal, abra **Assinatura**, escolha um plano e pague com o cartão de teste
`4242 4242 4242 4242` (validade futura qualquer, CVC qualquer). A assinatura
aparece ativa no portal em alguns segundos. Nada é cobrado.

## 1. Ativar a conta

Em stripe.com, com o e-mail da empresa, conclua **Ativar pagamentos**:

| Pede | O que informar |
| --- | --- |
| Tipo de empresa e país | Empresa (pessoa jurídica), Brasil |
| Dados da empresa | Razão social, CNPJ e endereço: os mesmos de `site/dados-da-empresa.json` |
| Representante | Nome, CPF, data de nascimento e endereço de quem responde pela empresa |
| Site | `https://bopra.com.br` |
| Descrição do produto | "Software por assinatura para gestão de boas práticas e segurança alimentar em cozinhas profissionais, vendido para empresas." |
| Nome na fatura do cartão | `BOPRA` |
| Suporte ao cliente | E-mail `contato@bopra.com.br` (e telefone, se quiser) |
| Conta bancária | Conta **da empresa** (no CNPJ), onde a Stripe deposita |
| Segurança | Ative a verificação em duas etapas da conta |

Em **Configurações > Detalhes públicos da empresa**, informe também a política de
privacidade (`https://bopra.com.br/privacidade.html`) e os termos
(`https://bopra.com.br/termos.html`). Em **Configurações > Formas de pagamento**,
deixe **Cartão** ligado: é o meio que a assinatura mensal usa.

A ativação termina quando o painel deixar de pedir dados. Até lá, só a chave de
teste funciona.

## 2. Criar a chave restrita

O script e a API usam a mesma chave, e ela precisa ser **restrita**: a chave
secreta padrão (`sk_live_...`) abre a conta inteira, e o script recusa.

No painel, **fora** do modo de teste: Desenvolvedores > Chaves de API > **Criar
chave restrita**. Nome: `Bopra VPS`. Permissões (o resto fica em **Nenhuma**):

| Recurso | Permissão | Quem usa |
| --- | --- | --- |
| Products | Gravação | Script: cria os três planos |
| Prices | Gravação | Script: cria os preços; API: confere o preço no checkout |
| Webhook Endpoints | Gravação | Script: cria o webhook |
| Customer portal | Gravação | Script: configura o portal; API: abre a sessão do portal |
| Customers | Gravação | API: cria o cliente de cada empresa |
| Checkout Sessions | Gravação | API: abre o checkout e retoma uma tentativa |
| Subscriptions | Leitura | API: lê o estado da assinatura a cada evento |
| Invoices | Leitura | API: lista as faturas no portal |
| Charges | Leitura | API: liga reembolso, disputa e alerta de fraude à empresa |

Copie a chave (`rk_live_...`). Ela só aparece uma vez: não guarde em e-mail nem
em chat; cole direto na VPS no passo 3. Se perder, crie outra e rode o passo 3 de
novo.

Depois do passo 3, se quiser, reduza **Products**, **Prices** e **Webhook
Endpoints** para Leitura, Leitura e Nenhuma: a API não precisa gravar neles. Para
rodar o script de novo, volte as três para Gravação antes.

## 3. Rodar o script na VPS

```bash
cd ~/bopra
sudo infra/deploy/configurar-pagamento.sh
```

Cole a chave `rk_live_...` quando ele pedir (não aparece na tela). Ele:

1. confere que é uma chave restrita de produção e que as páginas legais
   publicadas têm os dados da empresa;
2. cria ou acha, pelo `lookup_key` e pela metadata, os produtos e os preços
   mensais em reais (com opção em dólar):

   | Plano | Preço | `lookup_key` |
   | --- | --- | --- |
   | Bopra Essencial | R$ 99,00/mês | `bopra_essencial_brl_mensal` |
   | Bopra Profissional | R$ 249,00/mês | `bopra_profissional_brl_mensal` |
   | Bopra Rede | R$ 599,00/mês | `bopra_rede_brl_mensal` |

3. cria o webhook `https://api.bopra.com.br/v1/stripe/webhook` com os eventos que
   a API trata (`checkout.session.completed`,
   `checkout.session.async_payment_succeeded`, `customer.subscription.created`,
   `customer.subscription.updated`, `customer.subscription.deleted`,
   `invoice.paid`, `invoice.payment_failed`, `charge.refunded`,
   `charge.dispute.created` e `radar.early_fraud_warning.created`), na versão de
   API da integração (`2026-09-30.endive`);
4. configura o portal do cliente: troca entre os três planos (a diferença
   proporcional entra na fatura seguinte), cancelamento no fim do período pago,
   histórico de faturas, troca do cartão e dos dados de cobrança, com os links de
   privacidade e termos;
5. grava a chave, o segredo do webhook, o mapa de preços e o portal em
   `/etc/bopra/pagamento.env` (permissão 600), liga os planos aos preços no banco
   e reinicia a API.

A tela mostra um resumo sem segredo: os IDs dos preços, do webhook e do portal, e
o que foi criado ou reaproveitado. Rodar de novo é seguro: nada se duplica, e o
webhook é mantido com o mesmo segredo.

## 4. Conferir no painel e no portal

- [ ] Painel > Catálogo de produtos: os três produtos, cada um com o preço mensal
      em BRL.
- [ ] Painel > Desenvolvedores > Webhooks: o endpoint
      `https://api.bopra.com.br/v1/stripe/webhook`, ativo, com os 10 eventos.
- [ ] Painel > Configurações > Portal do cliente: a configuração "Gerencie sua
      assinatura Bopra" (a do script; a padrão da Stripe não é usada).
- [ ] No portal do Bopra, **Assinatura** mostra os três planos com os preços certos.
- [ ] `sudo infra/deploy/conferir-producao.sh` continua verde.

## 5. Compra real de conferência e reembolso

Com uma organização de teste sua (ou a sua própria), no portal:

1. **Assinatura** > escolha o **Essencial** > pague com um cartão de verdade no
   checkout da Stripe.
   - Se a organização ainda estiver na avaliação de 14 dias, a Stripe só guarda
     o cartão e a primeira cobrança fica para o fim da avaliação (nos últimos 2
     dias da avaliação o portal não deixa contratar). Para cobrar agora, no
     painel abra a assinatura e encerre o período de avaliação imediatamente: a
     Stripe gera a fatura de R$ 99 e cobra o cartão.
2. Em até 1 minuto, o portal mostra a assinatura **ativa** e a fatura paga em
   **Assinatura > Faturas**. No painel, Webhooks > o endpoint > **Entregas**:
   todas com resposta 200.
3. Em **Gerenciar assinatura** (portal da Stripe), confira a troca de plano, o
   cartão e o cancelamento. Cancele: a assinatura segue ativa até o fim do
   período, e o portal do Bopra mostra a data.
4. No painel, Pagamentos > o pagamento de R$ 99 > **Reembolsar** (valor total).
   Se quiser encerrar na hora, em Assinaturas cancele imediatamente.
5. Confira de novo as entregas do webhook (o `charge.refunded` com 200) e que o
   portal do Bopra reflete o cancelamento quando o período acabar ou na hora, se
   cancelou imediatamente.

O reembolso volta ao cartão em alguns dias; a taxa da Stripe da compra de
conferência não volta.

## Se der errado

| Mensagem ou sintoma | O que fazer |
| --- | --- |
| "chave de teste sem --teste" / "use a chave restrita" | Cole a chave `rk_live_...` do passo 2 |
| "as páginas legais publicadas ainda têm dados da empresa a preencher" | [dados-da-empresa.md](dados-da-empresa.md), depois o deploy, depois o passo 3 |
| Erro de permissão da Stripe (`permission`, `rak_`) | Confira a tabela do passo 2 e rode o passo 3 de novo |
| Entregas do webhook com erro 400 | Endpoint em outra versão de API: rode o passo 3 de novo, que recria o webhook na versão certa |
| Entregas com 5xx ou sem resposta | `sudo docker compose --env-file /etc/bopra/deploy.env -f infra/deploy/compose.yaml logs --tail 200 api` e `conferir-producao.sh`; a Stripe reenvia sozinha por até 3 dias |
| Trocar de chave (vazou, ou nova chave restrita) | Revogue a antiga no painel, crie outra (passo 2) e rode o passo 3 |

Detalhes técnicos da integração (checkout, webhook, banco e testes):
[integracao-stripe.md](integracao-stripe.md).

# Rodada de testes de 28/10/2026

Registro dos 5 testes pedidos pelo proprietário, um por vez. Para cada um:
o pedido, o que foi analisado, como foi verificado (e2e + Jev no site e no
portal, como manda o `CLAUDE.md`), o resultado e o que ficou pendente. No fim,
a conclusão geral responde à pergunta final.

| # | Teste | Situação |
|---|---|---|
| 1 | Testes de integração dos fluxos críticos (estilo request spec) | Passos 1 e 2 feitos; testes (passos 4 a 8) pendentes |
| 2 | _aguardando o pedido_ | — |
| 3 | _aguardando o pedido_ | — |
| 4 | _aguardando o pedido_ | — |
| 5 | _aguardando o pedido_ | — |

## Teste 1 — testes de integração dos fluxos críticos

### Pedido

Cobrir os fluxos críticos com testes de integração no estilo request spec: cada
teste chama a rota de verdade, com banco de teste de verdade, e só simula o que
é de fora (Stripe, e-mail, terceiros). Em etapas:

1. listar os fluxos críticos;
2. escrever as frases describe/it de cada um (caminho feliz, erros, repetição,
   limites, acesso indevido);
3. mostrar as frases e esperar a confirmação;
4. ambiente de teste com a ferramenta do projeto e banco separado;
5. testes nas rotas, mock só de serviço externo, simultâneos com `Promise.all`;
6. E2E de fumaça só se aprovado;
7. rodar e listar bugs reais sem afrouxar teste;
8. um comando único.

Regras: proibido apagar, pular ou afrouxar teste; não mockar banco nem regra;
na dúvida sobre um teste, parar e perguntar.

### Análise (passo 1)

Stack: API Fastify (`api/src/server.js`) sobre PostgreSQL próprio, com RLS e
funções do banco fazendo as regras (`infra/supabase/migrations`, `infra/postgres`).
Já existe ferramenta de teste: `node:test` com PostgreSQL descartável criado
por `ferramentas/testar-postgres-local.py` (initdb temporário, nunca produção),
e testes de integração em `api/test/*.integration.mjs`.

Não há cadastro público: a conta da empresa é criada pela equipe Bopra
(`instalar.sh --criar-conta`), e as pessoas da equipe são cadastradas pela RT no
portal. Não há estoque; os limites são os do plano (unidades e membros) e as
faixas de código de lote.

Fluxos críticos encontrados (rota → por que é crítico):

| # | Fluxo | Rotas | Crítico por |
|---|---|---|---|
| F1 | Entrada e sessão | `POST /v1/web/acesso/entrar`, `GET /v1/web/acesso/sessao`, `POST /v1/web/acesso/sair`, `POST /v1/acesso/entrar`, `POST /v1/acesso/renovar`, `POST /v1/acesso/sair` | permissão |
| F2 | Recuperação de senha | `POST /v1/web/acesso/recuperar`, `POST /v1/web/acesso/redefinir` | permissão, e-mail |
| F3 | Cadastro de membros | `GET/POST /v1/portal/membros`, `PATCH /v1/portal/membros/:id`, `POST /v1/portal/acessos` | permissão, limite do plano |
| F4 | Unidades | `POST /v1/portal/unidades` | limite do plano |
| F5 | Assinatura e checkout | `GET /v1/portal/assinatura`, `POST /v1/portal/assinatura/checkout`, `POST /v1/portal/assinatura/portal`, `GET /v1/portal/assinatura/faturas` | dinheiro |
| F6 | Webhook de pagamento | `POST /v1/stripe/webhook` | dinheiro |
| F7 | Gravação de registros | `POST /v1/portal/alteracao`, `POST /v1/sincronizacao/alteracoes`, `POST /v1/sincronizacao/trilha` | dado de outro usuário, custos |
| F8 | Leitura do snapshot | `GET /v1/portal/snapshot`, `GET /v1/sincronizacao/snapshot` | dado de outro usuário, custos |
| F9 | Faixa de códigos de lote | `POST /v1/portal/lotes/faixa`, `POST /v1/lotes/faixa` | repetição simultânea |
| F10 | Arquivos de documentos e evidências | `POST/GET /v1/portal/documentos/:id/arquivo`, `POST /v1/portal/documentos/:id/download`, `GET /v1/files/ticket/:token`, `POST/GET /v1/anexos/:id/arquivo` | dado de outro usuário |

### Frases de comportamento (passo 2)

Aguardando a confirmação ou correção do proprietário (passo 3). Cada frase
segue "quando ..., então ...". Letras: (a) caminho feliz, (b) erro esperado,
(c) repetição, (d) limite, (e) acesso indevido.

#### F1 · Entrada e sessão

- (a) quando a pessoa entra com e-mail e senha corretos, então recebe o cookie de sessão e `GET /sessao` devolve a conta, a organização e o perfil dela.
- (a) quando o app entra, então recebe token de acesso e de renovação; ao renovar, o token antigo deixa de valer.
- (a) quando a pessoa sai, então a sessão é revogada e a próxima chamada com ela devolve 401.
- (b) quando a senha está errada ou o e-mail não existe, então a resposta é a mesma 401, sem dizer qual dos dois errou.
- (b) quando o membro está desativado, então não entra.
- (c) quando o mesmo token de renovação é usado duas vezes ao mesmo tempo, então só uma renovação vale.
- (d) quando há 6 tentativas de entrada em 15 minutos do mesmo IP, então a sexta recebe 429.
- (d) quando a sessão passou da validade, então a chamada devolve 401, mesmo com o token guardado.
- (e) quando uma sessão de outra pessoa é revogada, então a minha continua valendo, e vice-versa.

#### F2 · Recuperação de senha

- (a) quando a pessoa pede recuperação, então um e-mail com link único entra na fila (SMTP simulado) e o link permite definir a nova senha.
- (a) quando a senha é redefinida, então a senha antiga deixa de entrar e as sessões abertas são encerradas.
- (b) quando o e-mail não existe, então a resposta é igual à de um e-mail existente e nenhum e-mail sai.
- (b) quando a nova senha é fraca (menos de 12 caracteres), então é recusada.
- (c) quando o mesmo link é usado duas vezes (ou duas vezes ao mesmo tempo), então só o primeiro uso vale.
- (d) quando o link passou de 30 minutos, então é recusado.
- (e) quando o link de uma pessoa é usado, então só a senha dela muda.

#### F3 · Cadastro de membros e acessos

- (a) quando a RT cadastra um membro com perfil, unidades e módulos, então ele entra com a senha inicial e vê só as unidades e módulos liberados.
- (a) quando a RT muda o perfil ou desativa um membro, então a mudança vale na próxima chamada do membro.
- (b) quando quem cadastra é da equipe da cozinha ou cliente, então recebe 403.
- (b) quando o e-mail já existe ou a senha inicial é fraca, então é recusado sem criar nada.
- (c) quando a RT clica duas vezes em "Criar conta" (mesma operação), então só um membro é criado.
- (c) quando duas RTs cadastram ao mesmo tempo e só resta 1 vaga no plano, então só um cadastro passa.
- (d) quando o plano está no limite de membros ativos, então o cadastro é recusado com a mensagem do limite.
- (d) quando a avaliação ou a assinatura venceu, então cadastrar e alterar membros é bloqueado.
- (d) quando a RT tenta desativar a si mesma (último gestor), então é recusado.
- (e) quando a RT da empresa A tenta ler, alterar ou desativar um membro da empresa B, então recebe 404/403 e nada muda.
- (e) quando a RT tenta liberar acesso de um membro a uma unidade de outra empresa, então é recusado.

#### F4 · Unidades

- (a) quando a RT cria uma unidade dentro do limite do plano, então ela aparece no snapshot.
- (b) quando falta nome ou UF inválida, então é recusado.
- (b) quando quem cria não é gestor, então recebe 403.
- (c) quando a mesma criação chega duas vezes ao mesmo tempo, então só uma unidade é criada.
- (d) quando o plano está no limite de unidades (Essencial: 1), então é recusado.
- (e) quando a RT da empresa A tenta criar unidade na empresa B, então é recusado.

#### F5 · Assinatura e checkout (Stripe simulado)

- (a) quando a RT pede checkout de um plano, então recebe a URL de checkout da Stripe com o cliente e a organização certos.
- (a) quando a RT pede o portal de cobrança, então recebe a URL do portal do cliente dela.
- (b) quando o plano não existe, então 400 "Plano indisponível".
- (b) quando a avaliação ainda está ativa por mais de 49 horas, então o checkout é recusado (nada é cobrado antes do fim da avaliação).
- (b) quando quem pede é membro sem perfil de gestão, então recebe 403.
- (c) quando a RT clica duas vezes em checkout, então recebe a mesma sessão de checkout, e a Stripe é chamada com a mesma chave de idempotência.
- (c) quando dois checkouts do mesmo plano chegam ao mesmo tempo, então existe uma só sessão aberta.
- (c) quando há checkout aberto para outro plano, então o novo é recusado até o primeiro expirar.
- (d) quando o preço na Stripe está inativo, não é recorrente ou não é BRL, então 409 sem criar sessão.
- (d) quando a empresa nunca teve cobrança, então o portal responde 409 e as faturas vêm vazias.
- (e) quando a RT da empresa A pede faturas ou portal, então só vê os da empresa A, nunca os da B.

#### F6 · Webhook de pagamento (Stripe simulado)

- (a) quando chega `checkout.session.completed` pago e assinado, então a assinatura da empresa fica ativa no plano pago.
- (a) quando chega `customer.subscription.updated` ou `deleted`, então o plano e o status da empresa acompanham.
- (a) quando chega `invoice.payment_failed`, então a empresa fica em atraso e o acesso segue a regra de inadimplência.
- (b) quando a assinatura é inválida ou o corpo foi alterado, então 400 e nada muda.
- (b) quando o evento é de outro ambiente (teste x produção) ou outra versão de API, então 400.
- (b) quando a assinatura recuperada pertence a outro cliente Stripe, então 400 e nada muda.
- (c) quando o mesmo evento chega duas vezes (ou duas vezes ao mesmo tempo), então é aplicado uma vez só.
- (c) quando eventos chegam fora de ordem (um `updated` antigo depois de um novo), então vale o estado mais recente.
- (d) quando o evento é de tipo que o Bopra não usa, então responde "ignorado" sem mudar nada.
- (e) quando o evento é do cliente Stripe da empresa A, então só a empresa A muda.

#### F7 · Gravação de registros (portal e app)

- (a) quando o membro grava um registro (medição, lote, não conformidade) na unidade e no módulo liberados, então ele aparece no snapshot com versão 1 e autoria dele.
- (b) quando a versão base está desatualizada, então é recusado com "versão conflitante" e nada é sobrescrito.
- (b) quando o corpo é inválido, então é recusado.
- (c) quando a mesma operação (mesmo id) é reenviada, então o resultado é o mesmo e o registro não duplica.
- (c) quando duas pessoas gravam o mesmo registro ao mesmo tempo com a mesma versão base, então só uma grava e a outra recebe conflito.
- (c) quando o mesmo item do roteiro é respondido em duas visitas, então são duas respostas diferentes.
- (d) quando a avaliação ou a assinatura venceu, então gravar é bloqueado e a leitura continua.
- (d) quando a medição é de equipamento inativo, ou o lote está fora da faixa reservada, então é recusado.
- (e) quando a equipe da cozinha ou o cliente envia preço ou custo, então é recusado (campo financeiro não permitido).
- (e) quando o membro grava em unidade ou módulo não liberado, ou em registro de outra empresa, então é recusado e nada muda.

#### F8 · Leitura do snapshot

- (a) quando a RT lê o snapshot, então recebe todos os registros das unidades da empresa, com custos.
- (b) quando não há sessão válida, então 401.
- (d) quando a avaliação venceu, então a leitura continua permitida (só a escrita é bloqueada).
- (e) quando a equipe da cozinha ou o cliente lê, então não vê preço nem custo.
- (e) quando o membro lê, então só vê as unidades e os módulos liberados para ele, nunca registro de outra empresa.

#### F9 · Faixa de códigos de lote

- (a) quando a unidade reserva uma faixa, então recebe início e fim sem sobrepor faixas anteriores.
- (c) quando duas reservas chegam ao mesmo tempo para a mesma unidade e data, então as faixas não se sobrepõem.
- (c) quando a mesma reserva é reenviada (mesma operação), então devolve a mesma faixa.
- (d) quando a quantidade é zero, negativa ou acima do máximo, então é recusada.
- (e) quando a faixa é pedida para unidade de outra empresa ou sem o módulo de validades, então é recusada.

#### F10 · Arquivos de documentos e evidências

- (a) quando a RT envia o PDF de um documento, então ele fica guardado e o download devolve os mesmos bytes.
- (b) quando o arquivo não é PDF de verdade ou passa do tamanho máximo, então é recusado.
- (c) quando o mesmo envio é repetido, então não duplica o arquivo.
- (d) quando o ticket de download é usado depois de vencer, ou pela segunda vez, então é recusado.
- (e) quando uma pessoa de outra empresa pede o arquivo, o ticket ou a evidência, então recebe 404 e nenhum byte.

### Situação

O proprietário recebeu as frases e pediu para registrar e seguir para o
próximo teste da rodada, sem confirmar nem corrigir. Por isso os testes ainda
não foram escritos: pelo passo 3, as frases precisam da confirmação dele antes.

Perguntas abertas para a confirmação:

1. **Inadimplência (F6):** quando a fatura falha, a regra atual libera a
   leitura e bloqueia a gravação. Confirmar.
2. **Avaliação (F5):** o checkout fica bloqueado enquanto faltam mais de 49
   horas de avaliação. Confirmar.
3. **E2E de fumaça (passo 6):** fazer ou não o teste da entrada no portal até
   o checkout (não há cadastro público).

Pendente: passo 3 (confirmação) e passos 4 a 8 (ambiente, testes nas rotas,
E2E opcional, rodada com lista de bugs, comando único).

## Teste 2

_Aguardando o pedido._

## Teste 3

_Aguardando o pedido._

## Teste 4

_Aguardando o pedido._

## Teste 5

_Aguardando o pedido._

## Conclusão

_Preenchida depois do quinto teste, junto com a pergunta final._

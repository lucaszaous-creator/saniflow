# Dados da empresa e termos a aprovar

As páginas legais do site (`site/privacidade.html`, `site/termos.html`,
`site/es/privacidad.html` e `site/es/terminos.html`) já estão escritas. Faltam
os dados da empresa que vende o Bopra, que só a dona tem, e a aprovação dos
prazos e das regras que estão nelas.

Os dados ficam num arquivo só, **`site/dados-da-empresa.json`**. Na publicação
(`ferramentas/publicar-site.mjs`, chamado pelo `instalar.sh` e pelo deploy
automático), cada campo entra nas quatro páginas, em português e em espanhol.
Ninguém precisa editar o HTML.

## O que acontece enquanto faltar algum dado

| Onde | O que se vê |
| --- | --- |
| Servidor local e CI | As páginas mostram o marcador, por exemplo `[a preencher: CNPJ]`. Os testes passam. |
| Publicação em produção (`instalar.sh` com domínio real, deploy automático) | **A publicação para com erro** e lista os campos que faltam. Site, portal e API continuam no ar com a versão anterior. |
| Liberação temporária | Na VPS, `sudo touch /etc/bopra/aceitar-dados-da-empresa-pendentes` deixa publicar com os marcadores à vista e um aviso no log. Use só enquanto os dados não chegam e apague o arquivo depois. |
| Cobrança real (`configurar-pagamento.sh` sem `--teste`) | **Recusa** enquanto as páginas publicadas tiverem marcador: não se vende sem os dados da empresa nos termos. |
| `conferir-producao.sh` | Avisa enquanto as páginas publicadas tiverem marcador. |

## 1. Os campos

Preencha os valores entre aspas em `site/dados-da-empresa.json`. Os dados vêm
do cartão CNPJ (Receita Federal) e do contrato social.

| Campo | O que é | Formato | Exemplo de formato (não é dado real) | Onde aparece |
| --- | --- | --- | --- | --- |
| `razao_social` | Razão social, como no cartão CNPJ | Texto | `Nome da Empresa Ltda.` | Privacidade §1 e Termos §1 (pt e es) |
| `cnpj` | CNPJ da empresa | 14 caracteres, com ou sem pontuação. Aceita o CNPJ numérico e o alfanumérico; os dígitos verificadores são conferidos | `00.000.000/0000-00` | Privacidade §1 e Termos §1 (pt e es) |
| `endereco` | Endereço da sede | Uma linha: logradouro, número, complemento, bairro, cidade/UF e CEP | `Rua Exemplo, 100, sala 1, Bairro, Cidade/UF, CEP 00000-000` | Privacidade §1 e Termos §1 (pt e es) |
| `foro` | Comarca eleita para disputas | Cidade/UF | `Cidade/UF` | Termos §13 (pt e es) |
| `encarregado` | Encarregado pelo tratamento de dados pessoais (DPO), art. 41 da LGPD | O **nome** da pessoa ou empresa nomeada, **ou** a palavra `dispensado` (ver abaixo) | `Nome da Pessoa` ou `dispensado` | Privacidade §1 (pt e es) |

Sobre o `encarregado`:

- **Nome:** a página diz "Encarregado pelo tratamento de dados pessoais (art. 41
  da LGPD): Nome", e o canal continua sendo o e-mail de contato.
- **`dispensado`:** só para agente de tratamento de pequeno porte (Resolução
  CD/ANPD nº 2/2022, art. 11: microempresa, empresa de pequeno porte ou startup,
  sem tratamento de alto risco). A página diz que o encarregado não foi nomeado
  por esse motivo e que o canal com os titulares é o e-mail de contato. Confirme
  o enquadramento com o advogado: o Bopra guarda dados de clientes de outras
  empresas, e é ele quem diz se isso conta como alto risco.

O e-mail de contato (`contato@SEU-DOMINIO`) não entra aqui: o `instalar.sh` já o
põe nas páginas a partir do domínio.

## 2. Como preencher

O deploy automático só avança o repositório da VPS (`git merge --ff-only`), então
o arquivo se muda no GitHub, não na VPS:

1. No GitHub, abra `site/dados-da-empresa.json`, clique no lápis (**Edit**) e
   preencha os cinco campos.
2. Escolha **Create a new branch** e abra o pull request. O CI confere o arquivo.
3. Faça o merge. O workflow **Deploy** publica o site com os dados em poucos
   minutos.
4. Abra `https://SEU-DOMINIO/termos.html` e `https://SEU-DOMINIO/privacidade.html`
   e confira os dados nas seções 1 e 13. Faça o mesmo em `/es/terminos.html` e
   `/es/privacidad.html`.
5. Se criou o arquivo de liberação temporária, apague-o:
   `sudo rm /etc/bopra/aceitar-dados-da-empresa-pendentes`.

Para ensaiar antes, na sua máquina:

```bash
node ferramentas/publicar-site.mjs --dominio https://bopra.com.br --contato contato@bopra.com.br --indexar --destino dist/ensaio
```

Sem erro, os dados estão completos e o CNPJ é válido.

## 3. Termos para aprovar

Os prazos e as regras abaixo foram escritos como proposta. Aprove ou troque cada
um, de preferência com o advogado, antes de vender. Para trocar, diga o novo
valor: o texto muda nas duas línguas e, quando o prazo também está no sistema,
no código (coluna "No sistema").

| Item | Texto atual | Onde está | No sistema | Aprovado? / Trocar para |
| --- | --- | --- | --- | --- |
| Aviso de reajuste | Reajuste avisado com pelo menos **30 dias** de antecedência, valendo a partir do período seguinte | Termos §4 | Não (é processo) | |
| Reembolso no cancelamento | Cancelamento vale no fim do período pago, **sem reembolso proporcional** do mês em curso, salvo quando a lei exigir | Termos §5 | Portal da Stripe com cancelamento no fim do período (`configurar-stripe.mjs`) | |
| Troca de plano | A diferença proporcional ao restante do período entra na **fatura seguinte** | Termos §4 | Portal da Stripe com `create_prorations` | |
| Tolerância de pagamento | Nos **7 dias** seguintes à falha do pagamento, tudo funciona; depois, novos registros ficam bloqueados até a regularização. Consulta, histórico, pendências e exportação continuam sempre disponíveis | Termos §4 e §10 | Regra da assinatura na API (implementada à parte) | Decidido em 05/11/2026 |
| Limite de responsabilidade | Total limitado ao valor pago nos **12 meses** anteriores ao fato; sem lucros cessantes nem danos indiretos; não vale para dolo ou culpa grave | Termos §11 | Não | |
| Pedidos de titulares | Resposta em até **15 dias** | Privacidade §9 | Não (é processo: atendimento pelo e-mail de contato) | |
| Registros de acesso | Guardados por **6 meses** (Marco Civil, art. 15) | Privacidade §6 | **Ver atenção abaixo** | |
| Backups | Diários, guardados por **14 dias**; dado excluído some dos backups quando o ciclo se completa | Privacidade §6 e Termos §10 | `infra/deploy/backup.sh` (`BOPRA_BACKUP_DIAS=14`) | |
| Avaliação | **14 dias**, uma vez por organização, sem cartão | Termos §3 | Sim (avaliação da organização) | |
| Foro | Comarca do campo `foro`, ressalvado o foro do consumidor | Termos §13 | Não | |
| Idioma que prevalece | Na versão em espanhol, prevalece a versão em português | `es/terminos.html` §12 | Não | |

> **Atenção: registros de acesso.** A política promete guardar os registros de
> acesso por 6 meses, como o Marco Civil exige do provedor de aplicação. Hoje a
> VPS guarda os registros dos serviços no Docker com limite de 30 MB por serviço
> (`logging` em `infra/deploy/compose.yaml`: 3 arquivos de 10 MB), o que tende a
> cobrir dias ou semanas, não 6 meses. Antes de vender, é preciso guardar esses
> registros por 6 meses (por exemplo, copiar os logs do proxy e da API para o
> armazenamento de objetos da Hostinger toda semana) ou trocar o texto com o
> advogado.

## 4. Revisão jurídica

Com os campos preenchidos e os termos aprovados, peça a um advogado a revisão das
quatro páginas publicadas. Registre aqui:

| Data | Advogado(a) e OAB | Versão revisada (data no topo das páginas) | Observações |
| --- | --- | --- | --- |
| | | | |

Quando o texto mudar, troque a data da versão no topo de cada página e o
`dateModified` do bloco JSON-LD.

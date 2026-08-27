# Servidor Saniflow

O servidor ainda não existe. Este diretório é o que ele tem de ser quando
existir, escrito a partir do que os aplicativos já fazem — não do contrário.

| O que já é executável | Onde |
|---|---|
| Esquema do banco, aplicado num Postgres de verdade | `esquema/00*.sql` |
| 34 garantias postas à prova (isolamento, trilha, perfil, faixa de lote) | `esquema/900_conferencia.sql` |
| Contrato da API, conferido contra os dois clientes | `contrato/openapi.yaml` |
| As três conferências no fluxo | `ferramentas/conferir-banco.py`, `conferir-servidor.py` |

```
python3 ferramentas/conferir-banco.py      # sobe um Postgres descartável e testa o esquema
python3 ferramentas/conferir-servidor.py   # compara o contrato com o que os apps chamam
```

O que **não** existe: uma linha de código de servidor. Nenhum endpoint responde,
`api.saniflow.com.br` não está no ar, e a entrada de demonstração continua sendo
o único caminho para percorrer o aplicativo.

---

## A decisão de pilha, e por que ela mudou

`docs/arquitetura-e-custos.html` recomenda **Expo + PowerSync + Supabase**. Esse
documento é anterior ao código e supõe um aplicativo que não foi construído: o
que existe no repositório é **Kotlin/Compose nativo e Swift/SwiftUI nativo**, com
fila de saída e trilha escritas à mão em `core/sync/`. PowerSync sincroniza
SQLite com Postgres; aqui não há SQLite compartilhado, há Room de um lado e
SwiftData do outro, e o protocolo de sincronização já está escrito e testado nos
dois. A recomendação caiu junto com a premissa.

**Recomendação: Ktor + Postgres, com o módulo `core` como dependência do
servidor.**

O motivo é específico deste repositório e não vale como conselho geral. A regra
central do projeto é *um domínio, duas implementações*, e o custo dela já é o
espelho entre Kotlin e Swift, mantido por `conferir-espelho.py`. Um servidor em
outra linguagem faria disso **três** implementações da mesma regra de validade,
do mesmo cálculo de prazo, do mesmo teto de plano — e a terceira seria a que
decide o que fica gravado. Um servidor em Kotlin importa `br.com.saniflow.core`
e roda exatamente o mesmo `RegraDeValidade`, o mesmo `UsoDoPlano`, o mesmo
`ResolucaoDeConflito` que o Android roda. Zero duplicação, e o `conferir-espelho`
continua guardando só uma fronteira em vez de três.

| Camada | Escolha | Por quê |
|---|---|---|
| Servidor | Ktor (JVM) | Importa `core` direto. O cliente HTTP dos aplicativos já é Ktor, então o vocabulário é o mesmo dos dois lados. |
| Banco | Postgres 16 gerenciado, região São Paulo | RLS nativo para isolamento, restrição de exclusão para a faixa de lote, `jsonb` para os corpos que já sobem serializados. Dado em território nacional é exigência de LGPD para o tipo de dado que o produto guarda. |
| Migrações | SQL puro, numerado | Sem ORM entre a regra e a tabela. O que está em `esquema/` é o que roda. |
| Arquivos | S3 compatível, mesma região, URL assinada | Foto de dez megabytes não passa por um servidor com trinta segundos de tempo limite. |
| Trabalhos | Fila no próprio Postgres (`SKIP LOCKED`) | Alerta de vencimento e PDF são dezenas por dia, não milhares por segundo. Um broker dedicado agora é uma peça a mais para operar sem carga que a justifique. |
| PDF | Playwright sobre o mesmo HTML do site | Mantido de `arquitetura-e-custos.html`: o relatório sai do HTML que já se sabe estilizar. |
| Painel web | Adiado | Não há tela de painel no mockup nem promessa dele no site. Entra quando houver. |

Fica de `arquitetura-e-custos.html` o que continua valendo: região São Paulo,
trilha append-only, réplica de leitura, storage com retenção definida, e a
observação sobre impressão térmica. Cai a escolha de aplicativo, de banco local
e de biblioteca de sincronização.

---

## As quatro garantias que o banco sustenta

Não são política de código: são mecanismo, e `conferir-banco.py` tenta violar
cada uma num Postgres real a cada rodada do fluxo.

**1. Uma conta não enxerga a outra.** `conta_id` em toda tabela, RLS ligada com
`FORCE`, e o papel da aplicação não é dono das tabelas — dono ignora RLS, e um
servidor conectado como dono transformaria `005_isolamento.sql` em decoração.
Sem contexto de sessão a consulta devolve zero linhas, que é a falha correta:
não ver ninguém, e não ver todo mundo. A atribuição de unidade referencia a dupla
`(unidade, conta)` por chave estrangeira, então ligar alguém da conta A a uma
unidade da conta B nem chega a ser gravado — isolamento que depende só de
política é isolamento que se apaga numa migração distraída.

**2. A trilha é somente inserção.** Sem `UPDATE`, sem `DELETE`, sem `TRUNCATE`,
em duas camadas: permissão revogada e gatilho que recusa. Duas porque a primeira
é revogável por acidente e a segunda aparece no diff. Correção entra como evento
novo apontando para o anterior, e os dois continuam na consulta. Uma trilha que
pode ser apagada não vale como evidência, e é evidência que o cliente assina.

**3. O perfil recusa o que ele não pode fazer.** `Perfil` e
`Profissional.podeEscreverEm` diziam quem pode o quê e até aqui só as telas
obedeciam — esconder não é impedir. As políticas de `005` são o espelho da regra
do núcleo: só a nutricionista abre unidade, o estabelecimento cadastra o próprio
equipamento, o portal do cliente lê e não escreve, e ninguém alcança a carteira
inteira por causa do perfil.

**4. Dois aparelhos não recebem a mesma faixa de sequencial.** `L-2608-07` é
numerado pelo aparelho porque etiquetar precisa funcionar sem sinal. A restrição
de exclusão sobre `int4range` faz o banco recusar faixas que se cruzam, em vez de
confiar que a aplicação conferiu.

---

## O protocolo de sincronização

Já está escrito e testado em `core/sync/`. O servidor não o inventa, o obedece.

- **Sobe primeiro, pergunta depois.** O aparelho grava no banco local e enfileira.
  `FilaDeSaida.ordenar` manda pai antes de filho; o servidor respeita a ordem do
  lote e **não reordena** — subir resposta de visita antes da visita tem de falhar
  de forma visível.
- **Aceite parcial é o normal.** A resposta traz `aceitos` e `recusados`. O
  aparelho tira da fila só o que foi aceito: remover o lote inteiro perde registro
  de campo por causa de um vizinho problemático.
- **Idempotência pelo id do aparelho.** A chave primária de `alteracao_recebida` é
  o `id` que o aparelho gerou. A fila reenvia o mesmo lote quando o sinal cai
  depois de o servidor gravar e antes de a resposta chegar, e reenviar não pode
  duplicar medição nem etiqueta.
- **Conflito.** `pode_aplicar(versao_base, versao_atual)` no banco é o espelho de
  `ResolucaoDeConflito.paraCadastro` no núcleo. Divergir aqui faz o aplicativo
  mostrar "aceito" para o que o servidor recusou — o pior desfecho, porque parece
  sucesso. Visita usa trava por dono, e registro de campo nunca conflita.

---

## Serviços

| Serviço | O que faz | Depende de |
|---|---|---|
| **acesso** | Entrada, renovação, revogação. Argon2id, e não bcrypt: o custo de memória é o que segura ataque com GPU, e senha de nutricionista é reusada de outro serviço com frequência. Renovação de uso único. Papel próprio no banco, sem alcance a `sessao` a partir da sincronização. | — |
| **sincronizacao** | Recebe lotes e trilha, aplica com a regra do núcleo, devolve aceites e recusas. Serve o cadastro para baixo. | acesso |
| **arquivos** | Reserva o anexo, assina a URL de envio, confere o `sha256` na confirmação. Foto truncada é evidência que não sustenta o laudo, e o `200` do armazenamento não detecta truncamento. | acesso |
| **alertas** | Varre vencimento de lote e de documento nos degraus que `DegrauDeAlerta` já define, e empurra por APNs/FCM. | sincronizacao |
| **relatorios** | Dossiê de inspeção e relatório de visita em PDF, gerados do mesmo HTML do site. Fila no Postgres. | arquivos |
| **cobranca** | Plano, assinatura, e o teto que `/v1/conta` devolve. A recusa continua sendo a frase de `UsoDoPlano`, escrita no núcleo. | acesso |

---

## Ordem de construção

Cada etapa desbloqueia uma tela que hoje não funciona. A ordem é essa e não é
arbitrária: entrar sem sincronizar é uma tela de entrada bonita, e sincronizar
sem baixar cadastro deixa a cozinha sem a equipe que a nutricionista atribuiu.

1. **acesso + `/v1/conta`.** Tira a entrada de demonstração do caminho. É a única
   chamada que hoje exige rede e não tem com quem falar.
2. **`/v1/sincronizacao/alteracoes` e `/trilha`.** O que já está enfileirado nos
   aparelhos passa a sair de lá.
3. **`/v1/sincronizacao/cadastro`.** A metade que falta: hoje os dois aplicativos
   sobem e nenhum desce.
4. **arquivos.** Sem isto a foto de não conformidade nunca sai do aparelho, e o
   dossiê exportado referencia arquivo que ninguém mais tem.
5. **alertas.** O aviso de vencimento com o aplicativo fechado é a função pela
   qual `PermissaoDoAparelho.NOTIFICACAO` é declarada essencial.
6. **relatorios** e **cobranca**.

---

## Lacunas nos aplicativos que este trabalho revelou

Não são pendências do servidor. São coisas que precisam mudar no cliente para o
servidor ter com quem falar, e estão declaradas no `README.md` da raiz.

- **A trilha nunca sai do iPhone.** `ApiSaniflow.kt` tem `enviarTrilha`;
  `Sincronizacao.swift` não tem nada equivalente. O aplicativo iOS grava a trilha
  local e não a envia — a evidência que o cliente está comprando fica no aparelho
  até alguém trocar de celular. É a lacuna mais grave da lista.
  `conferir-servidor.py` avisa a cada rodada, sem reprovar, enquanto ela existir.
- **Nenhum dos dois baixa cadastro.** O comentário no topo de `ApiSaniflow.kt`
  diz "baixa o cadastro" e não há método que o faça.
- **O insumo não sincroniza.** Há tabela de insumo nos dois aparelhos e não há
  `Entidade.INSUMO` em `core/sync/Outbox.kt`, então o preço digitado na cozinha
  não tem como subir — e é dele que sai o custo por porção.
- **`Credencial.precisaRenovar` não tem quem o chame.** A renovação está
  implementada e testada no núcleo, e a sessão vence sem tentar renovar.
- **`UsoDoPlano` não tem quem o consulte.** Falta a tela de cadastro de unidade e
  falta `plano` na resposta de entrada — o contrato já prevê `/v1/conta`.

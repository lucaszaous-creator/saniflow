# Contrato: modelos de visita, tipos de item e novas criações

Fonte única para core, API, banco, portal, Android e iOS. Acompanha
[plano-modelos-de-visita-e-itens.md](plano-modelos-de-visita-e-itens.md).

## Decisões fechadas

- **Armazenamento:** tabela própria de modelos, no nível da organização. Um modelo
  vale para todas as unidades.
- **Item extra:** registrado na visita e no relatório, mas não entra na nota.
- **Nota:** continua sem peso por gravidade.
- **Respostas informativas:** itens dos tipos texto e foto não entram na nota.

## Modelo (entidade `roteiro`)

Corpo JSON, igual no snapshot do app, no snapshot do portal e no envio de
alteração:

```json
{
  "id": "uuid | roteiro-rdc216",
  "nome": "3 a 160 caracteres",
  "segmento": "opcional, mesmo enum Segmento",
  "versao": 1,
  "substituiVersao": "id da versão anterior | null",
  "origemId": "id do modelo duplicado | null",
  "situacao": "rascunho | publicado | arquivado",
  "doSistema": false,
  "itens": [ ItemDeRoteiro ]
}
```

**Item:**

```json
{
  "id": "uuid (rdc216-NN só no modelo do sistema)",
  "ordem": 1,
  "bloco": "1 a 120 caracteres",
  "titulo": "1 a 160 caracteres",
  "texto": "1 a 2000 caracteres",
  "tipo": "conformidade | sim_nao | numero | texto | multipla_escolha | foto",
  "exigeFotoQuandoNaoConforme": true,
  "gravidadePadrao": "BAIXA | MEDIA | ALTA",
  "normaReferencia": "até 200 caracteres | null",
  "permiteNaoSeAplica": true,
  "naoConformeQuando": "sim | nao (só sim_nao; padrão nao)",
  "faixa": { "minimo": 0.0, "maximo": 5.0, "unidade": "°C" },
  "opcoes": [ { "rotulo": "Funcionando", "conforme": true } ]
}
```

- `tipo` ausente vale `conformidade`, para ler dados antigos.
- `faixa` só existe em `numero`. `minimo` e `maximo` são opcionais, mas pelo menos
  um precisa existir, e `minimo` deve ser menor ou igual a `maximo`.
- `opcoes` só existe em `multipla_escolha`, com 2 a 20 opções e rótulos únicos.
- Um modelo tem de 1 a 300 itens, com ids únicos e `ordem` contínua a partir de 1.
- A ordem dos blocos é a do primeiro item de cada bloco.

**Regras de versão e situação** (validadas no core e no servidor):

1. **Criação** entra como `rascunho` ou `publicado`.
   - `versao = 1` exige `substituiVersao = null`.
   - `versao > 1` exige `substituiVersao` apontando para um modelo da mesma
     organização com `versao - 1`.
2. **Rascunho** pode ser alterado à vontade, inclusive os itens.
3. **Publicado** não muda nome nem itens. Só pode ir para `arquivado`.
4. **Arquivado** pode voltar para `publicado` (desarquivar).
5. **Vigente** é o modelo publicado que nenhuma outra versão publicada substitui.
   Só modelos vigentes aparecem ao iniciar uma visita.
6. **`doSistema = true`** só o servidor gera, e ninguém altera.
   - O modelo do sistema é a RDC 216, com id `roteiro-rdc216` e itens
     `rdc216-01` a `rdc216-48`.
   - Ele vem sempre no snapshot, como publicado.
7. **Quem escreve:** só RT e nutricionista. Recusa `ROTEIRO_INVALIDO` (422) para
   contrato quebrado e `PERFIL_SEM_PERMISSAO` (403) para perfil errado.

**Snapshot do app** (`GET /v1/sincronizacao/snapshot`): os modelos vêm numa chave
própria de topo, `roteiros`, e não dentro de `registros`.
- Cada entrada é `{ id, versao, atualizadoEm, corpo }`, e a RDC 216 vem sempre.
- O motivo: `registros` exige unidade, e apps já instalados recusam entidade
  desconhecida ali.
- No envio, a alteração usa `entidade: "roteiro"`, e o servidor ignora o
  `unidadeId`.
- Sem a chave `roteiros` (servidor antigo), o app usa a RDC 216 do domínio.

**Linhagem** é a cadeia formada por `substituiVersao`. O comparativo e a série de
conformidade só juntam visitas da mesma linhagem.

## Visita (`visita`)

Campos novos no corpo:

- `roteiroVersao` (inteiro): cópia da versão usada, para exibição.
- `itensExtras`: lista de `ItemDeRoteiro`.
  - Cada item extra tem `id` UUID novo, `bloco = "Itens extras"` e `ordem` a
    partir de 1.
  - O tipo é `conformidade` ou `texto`.
  - Só o dono acrescenta itens extras, enquanto a visita está aberta.

O `roteiroId` já guarda a versão exata, porque cada versão tem id próprio.

## Resposta (`resposta_de_visita`)

```json
{ "itemId": "...", "resposta": "CONFORME | NAO_CONFORME | NAO_SE_APLICA | REGISTRADO",
  "valor": "texto | null", "comentario": "...", "anexos": [...], "respondidoEm": "..." }
```

O app grava `valor` e `resposta` juntos. O servidor confere a coerência quando
conhece o item.

| Tipo do item | `valor` | `resposta` |
|---|---|---|
| conformidade | null | escolhida |
| sim_nao | `sim` ou `nao` | igual a `naoConformeQuando` → NAO_CONFORME; senão CONFORME |
| numero | decimal com ponto, como `"4.5"` | dentro da faixa (limites inclusos) → CONFORME; senão NAO_CONFORME |
| multipla_escolha | rótulo da opção | `conforme` da opção |
| texto | 1 a 2000 caracteres | REGISTRADO |
| foto | null, com pelo menos 1 anexo | REGISTRADO |

- Em qualquer tipo, `NAO_SE_APLICA` com `valor` nulo é aceito se o item permitir.
- **Nota:** `REGISTRADO` sai do denominador, como `NAO_SE_APLICA`, mas conta como
  respondido.
- **Encerramento:** um item `foto` sem anexo é pendência.
- **Servidor:** `itemId` aceita UUID ou `rdc216-NN`, como hoje.

## Arquivar e excluir

- **Arquivar:**
  - insumo e ficha técnica: campo `arquivado: true` no corpo
  - produto: segue com `ativo: false`
  - modelo: `situacao = arquivado`
  - Arquivados somem das listas de escolha, mas continuam legíveis onde já
    foram usados.
- **Excluir:** alteração do tipo `EXCLUSAO`, que vira exclusão lógica no servidor
  (`is_deleted`).
  - Vale para medição, lote, apontamento (`nao_conformidade`) e compromisso.
  - Só gestores podem, pela regra já existente no servidor: migração
    `t3_exclusao_so_gestor`.

## Novas criações no app

| Criação | Entidade | O que muda |
|---|---|---|
| Agendar visita | `compromisso` | O app passa a enviar `CRIACAO` e a reagendar com `ATUALIZACAO`. Os campos são os mesmos do portal. |
| Equipamento | `equipamento` | O app passa a enviar `CRIACAO` e `ATUALIZACAO`. Os campos são os mesmos do portal. |
| Documento | `documento` | O app passa a enviar `CRIACAO`. O arquivo é foto ou PDF, usando o mesmo envio de arquivo do portal. |

## Códigos de recusa novos

`ROTEIRO_INVALIDO`, `ROTEIRO_PUBLICADO_IMUTAVEL`, `ROTEIRO_VERSAO_INVALIDA` e
`RESPOSTA_INCOERENTE`.

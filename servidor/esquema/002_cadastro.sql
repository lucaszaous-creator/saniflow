-- Cadastro: o que descreve a operação e muda devagar.
--
-- Espelha as tabelas de `Entidades.kt` do Android e de `Modelos.swift` do iOS,
-- com três acréscimos que só existem no servidor:
--
--   `conta_id`      isolamento entre clientes, repetido em toda tabela para a
--                   política de RLS não precisar de junção — política com
--                   junção é política que ninguém revisa e que fica lenta.
--   `versao`        base da detecção de conflito. O aparelho manda `versaoBase`
--                   e o servidor devolve `versaoNoServidor` na recusa, exatamente
--                   como `ResolucaoDeConflito.paraCadastro` espera.
--   `excluido_em`   exclusão é lógica. `TipoDeAlteracao.EXCLUSAO` não pode apagar
--                   linha referenciada por lote impresso no ano passado.
--
-- Campos guardados como JSON no aparelho continuam JSON aqui, e por escolha:
-- `regrasJson`, `leiturasJson` e `ingredientesJson` já sobem serializados no
-- corpo da alteração, e reabri-los em colunas obrigaria o servidor a repetir a
-- validação que o núcleo faz. `jsonb` mantém a possibilidade de consultar sem
-- criar uma segunda fonte da verdade.

SET search_path TO saniflow, public;

CREATE TABLE unidade (
    id                 id_do_aparelho PRIMARY KEY,
    conta_id           id_do_aparelho NOT NULL REFERENCES conta(id) ON DELETE RESTRICT,
    nome               text NOT NULL,
    segmento           text NOT NULL,
    cnpj               text,
    endereco           text,
    municipio          text,
    uf                 char(2),
    responsavel_local  text,
    ativa              boolean NOT NULL DEFAULT true,
    versao             bigint NOT NULL DEFAULT 1,
    criada_em          timestamptz NOT NULL DEFAULT now(),
    atualizada_em      timestamptz NOT NULL DEFAULT now(),
    excluida_em        timestamptz
);

CREATE INDEX unidade_por_conta ON unidade (conta_id) WHERE excluida_em IS NULL;

ALTER TABLE unidade ADD CONSTRAINT unidade_id_conta_unico UNIQUE (id, conta_id);

-- A atribuição referencia a unidade só agora, porque a tabela nasce neste
-- arquivo e `profissional_unidade` nasce no anterior. Pela dupla (unidade,
-- conta): assim uma linha que ligasse alguém da conta A a uma unidade da conta
-- B nem chega a ser gravada, e o isolamento deixa de depender só da política.
ALTER TABLE profissional_unidade
    ADD CONSTRAINT profissional_unidade_referencia_unidade
    FOREIGN KEY (unidade_id, conta_id) REFERENCES unidade(id, conta_id) ON DELETE CASCADE;

CREATE TABLE produto (
    id                 id_do_aparelho PRIMARY KEY,
    conta_id           id_do_aparelho NOT NULL REFERENCES conta(id) ON DELETE RESTRICT,
    unidade_id         id_do_aparelho NOT NULL REFERENCES unidade(id) ON DELETE RESTRICT,
    nome               text NOT NULL,
    categoria          text,
    -- Regras de validade por conservação. É o que decide o prazo impresso na
    -- etiqueta, e por isso nunca é recalculado a partir daqui: o lote guarda a
    -- regra que foi aplicada no momento da manipulação.
    regras             jsonb NOT NULL DEFAULT '{}'::jsonb,
    ficha_tecnica_id   id_do_aparelho,
    ativo              boolean NOT NULL DEFAULT true,
    versao             bigint NOT NULL DEFAULT 1,
    criado_em          timestamptz NOT NULL DEFAULT now(),
    atualizado_em      timestamptz NOT NULL DEFAULT now(),
    excluido_em        timestamptz
);

CREATE INDEX produto_por_unidade ON produto (unidade_id) WHERE excluido_em IS NULL;

CREATE TABLE equipamento (
    id            id_do_aparelho PRIMARY KEY,
    conta_id      id_do_aparelho NOT NULL REFERENCES conta(id) ON DELETE RESTRICT,
    unidade_id    id_do_aparelho NOT NULL REFERENCES unidade(id) ON DELETE RESTRICT,
    nome          text NOT NULL,
    minimo        double precision,
    maximo        double precision,
    turnos        text[] NOT NULL DEFAULT '{}',
    ativo         boolean NOT NULL DEFAULT true,
    versao        bigint NOT NULL DEFAULT 1,
    criado_em     timestamptz NOT NULL DEFAULT now(),
    atualizado_em timestamptz NOT NULL DEFAULT now(),
    excluido_em   timestamptz,
    -- Mesma regra de `FaixaTemperatura` no núcleo: pelo menos um limite, e o
    -- mínimo nunca acima do máximo. Repetida aqui porque o banco recebe
    -- alteração de aparelho antigo, e aparelho antigo tem a versão antiga da
    -- regra.
    CHECK (minimo IS NOT NULL OR maximo IS NOT NULL),
    CHECK (minimo IS NULL OR maximo IS NULL OR minimo <= maximo)
);

CREATE INDEX equipamento_por_unidade ON equipamento (unidade_id) WHERE excluido_em IS NULL;

CREATE TABLE local_armazenamento (
    id              id_do_aparelho PRIMARY KEY,
    conta_id        id_do_aparelho NOT NULL REFERENCES conta(id) ON DELETE RESTRICT,
    unidade_id      id_do_aparelho NOT NULL REFERENCES unidade(id) ON DELETE RESTRICT,
    nome            text NOT NULL,
    equipamento_id  id_do_aparelho REFERENCES equipamento(id) ON DELETE SET NULL,
    prateleira      text,
    versao          bigint NOT NULL DEFAULT 1,
    criado_em       timestamptz NOT NULL DEFAULT now(),
    atualizado_em   timestamptz NOT NULL DEFAULT now(),
    excluido_em     timestamptz
);

CREATE INDEX local_por_unidade ON local_armazenamento (unidade_id) WHERE excluido_em IS NULL;

CREATE TABLE insumo (
    id                        id_do_aparelho PRIMARY KEY,
    conta_id                  id_do_aparelho NOT NULL REFERENCES conta(id) ON DELETE RESTRICT,
    unidade_id                id_do_aparelho NOT NULL REFERENCES unidade(id) ON DELETE RESTRICT,
    nome                      text NOT NULL,
    preco_centavos            bigint NOT NULL DEFAULT 0,
    preco_por_quantidade      double precision NOT NULL DEFAULT 1,
    preco_por_unidade         text NOT NULL,
    composicao                jsonb NOT NULL DEFAULT '{}'::jsonb,
    densidade                 double precision NOT NULL DEFAULT 1,
    alergenicos               text[] NOT NULL DEFAULT '{}',
    pode_conter               text[] NOT NULL DEFAULT '{}',
    origem_da_composicao      text NOT NULL,
    referencia_da_composicao  text,
    transgenico               boolean NOT NULL DEFAULT false,
    versao                    bigint NOT NULL DEFAULT 1,
    criado_em                 timestamptz NOT NULL DEFAULT now(),
    atualizado_em             timestamptz NOT NULL DEFAULT now(),
    excluido_em               timestamptz
);

CREATE INDEX insumo_por_unidade ON insumo (unidade_id) WHERE excluido_em IS NULL;

COMMENT ON TABLE insumo IS
    'O aparelho tem tabela de insumo e não tem valor correspondente em `Entidade` '
    '(core/sync/Outbox.kt), então o preço digitado na cozinha hoje não tem como subir. '
    'A tabela existe aqui porque o custo por porção depende dela; a lacuna do cliente '
    'está declarada no README.';

CREATE TABLE ficha_tecnica (
    id                          id_do_aparelho PRIMARY KEY,
    conta_id                    id_do_aparelho NOT NULL REFERENCES conta(id) ON DELETE RESTRICT,
    unidade_id                  id_do_aparelho NOT NULL REFERENCES unidade(id) ON DELETE RESTRICT,
    nome                        text NOT NULL,
    tipo                        text,
    versao_da_ficha             integer NOT NULL DEFAULT 1,
    porcoes                     integer NOT NULL CHECK (porcoes > 0),
    rendimento_valor            double precision NOT NULL,
    rendimento_unidade          text NOT NULL,
    tempo_de_preparo_em_minutos integer,
    conservacao                 text NOT NULL,
    validade_em_dias            integer,
    ingredientes                jsonb NOT NULL DEFAULT '[]'::jsonb,
    modo_de_preparo             jsonb NOT NULL DEFAULT '[]'::jsonb,
    utensilios                  text[] NOT NULL DEFAULT '{}',
    substitui_versao            id_do_aparelho REFERENCES ficha_tecnica(id) ON DELETE SET NULL,
    versao                      bigint NOT NULL DEFAULT 1,
    criada_em                   timestamptz NOT NULL DEFAULT now(),
    atualizada_em               timestamptz NOT NULL DEFAULT now(),
    excluida_em                 timestamptz
);

CREATE INDEX ficha_por_unidade ON ficha_tecnica (unidade_id) WHERE excluida_em IS NULL;

COMMENT ON COLUMN ficha_tecnica.versao_da_ficha IS
    'A revisão que a cozinha lê na folha de produção (v1, v2). Não confundir com '
    '`versao`, que é o contador de conflito da sincronização.';

ALTER TABLE produto
    ADD CONSTRAINT produto_referencia_ficha
    FOREIGN KEY (ficha_tecnica_id) REFERENCES ficha_tecnica(id) ON DELETE SET NULL;

-- ── Roteiro de checklist ─────────────────────────────────────────────────

-- Só desce. O roteiro da RDC 216/2004 é do produto, não do cliente, e o
-- aparelho nunca o envia — não há `Entidade.ROTEIRO`. Roteiro próprio de cliente
-- é trabalho declarado, não recurso existente.
CREATE TABLE roteiro (
    id             id_do_aparelho PRIMARY KEY,
    conta_id       id_do_aparelho REFERENCES conta(id) ON DELETE RESTRICT,
    nome           text NOT NULL,
    segmento       text,
    versao_do_roteiro integer NOT NULL DEFAULT 1,
    itens          jsonb NOT NULL,
    publicado_em   timestamptz NOT NULL DEFAULT now(),
    atualizado_em  timestamptz NOT NULL DEFAULT now()
);

COMMENT ON COLUMN roteiro.conta_id IS
    'Nulo é roteiro do produto, visível a todas as contas. Preenchido é roteiro '
    'próprio de um cliente.';

CREATE TABLE documento (
    id                id_do_aparelho PRIMARY KEY,
    conta_id          id_do_aparelho NOT NULL REFERENCES conta(id) ON DELETE RESTRICT,
    unidade_id        id_do_aparelho NOT NULL REFERENCES unidade(id) ON DELETE RESTRICT,
    titulo            text NOT NULL,
    tipo              text NOT NULL,
    versao_do_documento integer NOT NULL DEFAULT 1,
    emitido_em        date NOT NULL,
    vence_em          date,
    anexo_id          id_do_aparelho,
    substitui_versao  id_do_aparelho REFERENCES documento(id) ON DELETE SET NULL,
    versao            bigint NOT NULL DEFAULT 1,
    criado_em         timestamptz NOT NULL DEFAULT now(),
    atualizado_em     timestamptz NOT NULL DEFAULT now(),
    excluido_em       timestamptz
);

CREATE INDEX documento_por_unidade ON documento (unidade_id) WHERE excluido_em IS NULL;
CREATE INDEX documento_por_vencimento ON documento (vence_em) WHERE excluido_em IS NULL;

CREATE TABLE compromisso (
    id                  id_do_aparelho PRIMARY KEY,
    conta_id            id_do_aparelho NOT NULL REFERENCES conta(id) ON DELETE RESTRICT,
    unidade_id          id_do_aparelho NOT NULL REFERENCES unidade(id) ON DELETE RESTRICT,
    profissional_id     id_do_aparelho NOT NULL REFERENCES profissional(id) ON DELETE RESTRICT,
    -- `timestamp` sem fuso, e não `timestamptz`, porque no aparelho isto é um
    -- `LocalDateTime`: "quarta, 09:00" é hora de parede da unidade. Guardar com
    -- fuso obrigaria a escolher um, e a agenda de uma rede com unidade no Acre
    -- passaria a mostrar 08:00 para quem marcou 09:00.
    quando              timestamp NOT NULL,
    duracao_em_minutos  integer NOT NULL DEFAULT 90,
    tipo                text NOT NULL,
    situacao            text NOT NULL,
    observacao          text,
    versao              bigint NOT NULL DEFAULT 1,
    criado_em           timestamptz NOT NULL DEFAULT now(),
    atualizado_em       timestamptz NOT NULL DEFAULT now(),
    excluido_em         timestamptz
);

CREATE INDEX compromisso_por_quando ON compromisso (quando) WHERE excluido_em IS NULL;
CREATE INDEX compromisso_por_profissional ON compromisso (profissional_id, quando);

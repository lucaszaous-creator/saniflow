-- Conta, plano e acesso.
--
-- A conta é o contrato: uma nutricionista autônoma, uma consultoria ou uma
-- rede. Tudo o mais pendura nela, e é dela que sai o isolamento entre clientes.
--
-- Todas as chaves primárias são `text`, e não `uuid`, porque o identificador é
-- gerado no aparelho — `Id.novo()` devolve UUID, mas o tipo `Id` do núcleo é uma
-- string livre e a semente de demonstração usa `prof-cozinha`. Um `uuid` no
-- servidor transformaria cada id fora do formato num erro 500 em vez de num 4xx
-- explicável, e o aparelho não teria como saber que foi ele quem errou.

CREATE SCHEMA IF NOT EXISTS saniflow;
SET search_path TO saniflow, public;

CREATE EXTENSION IF NOT EXISTS pgcrypto;
-- `btree_gist` é o que permite misturar igualdade de texto e sobreposição de
-- faixa na mesma restrição de exclusão, lá embaixo em `faixa_de_sequencial`.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Identificador vindo do aparelho. O limite existe para o campo não virar porta
-- de entrada de corpo arbitrário num índice.
CREATE DOMAIN id_do_aparelho AS text
    CHECK (VALUE ~ '^[A-Za-z0-9._:-]{1,64}$');

-- ── Conta ────────────────────────────────────────────────────────────────

CREATE TYPE plano AS ENUM ('ESSENCIAL', 'PROFISSIONAL', 'REDE');

-- Os mesmos nomes de `Perfil` no núcleo Kotlin. O Swift guarda `nutricionista`
-- e o Kotlin guarda `NUTRICIONISTA`; quem normaliza é `Perfil.de` nos dois
-- lados, e o servidor emite sempre a forma maiúscula.
CREATE TYPE perfil AS ENUM ('NUTRICIONISTA', 'ESTABELECIMENTO', 'CLIENTE');

CREATE TYPE situacao_da_conta AS ENUM ('ATIVA', 'INADIMPLENTE', 'SUSPENSA', 'ENCERRADA');

CREATE TABLE conta (
    id              id_do_aparelho PRIMARY KEY,
    nome            text NOT NULL,
    documento       text,
    plano           plano NOT NULL DEFAULT 'ESSENCIAL',
    situacao        situacao_da_conta NOT NULL DEFAULT 'ATIVA',
    -- Teto efetivo, quando o comercial negocia fora da tabela. Nulo usa o teto
    -- do plano, que é o que o site vende e o que `Plano.kt` declara.
    teto_de_unidades       integer CHECK (teto_de_unidades > 0),
    teto_de_profissionais  integer CHECK (teto_de_profissionais > 0),
    criada_em       timestamptz NOT NULL DEFAULT now(),
    atualizada_em   timestamptz NOT NULL DEFAULT now()
);

COMMENT ON COLUMN conta.teto_de_unidades IS
    'Nulo = usa o teto do plano. O aplicativo recebe o número efetivo em /v1/conta '
    'e nunca deduz o teto do nome do plano, senão uma negociação comercial vira '
    'recusa de cadastro na cozinha do cliente.';

-- ── Pessoas ──────────────────────────────────────────────────────────────

CREATE TABLE profissional (
    id                     id_do_aparelho PRIMARY KEY,
    conta_id               id_do_aparelho NOT NULL REFERENCES conta(id) ON DELETE RESTRICT,
    nome                   text NOT NULL,
    email                  text NOT NULL,
    perfil                 perfil NOT NULL,
    registro_profissional  text,
    -- Argon2id. Nunca bcrypt: o custo de memória é o que segura ataque com GPU,
    -- e senha de nutricionista é reusada de outro serviço com frequência.
    senha_hash             text,
    modulos                text[] NOT NULL DEFAULT '{}',
    ativo                  boolean NOT NULL DEFAULT true,
    versao                 bigint NOT NULL DEFAULT 1,
    criado_em              timestamptz NOT NULL DEFAULT now(),
    atualizado_em          timestamptz NOT NULL DEFAULT now()
);

-- O e-mail é o login e precisa ser único no serviço inteiro, não por conta:
-- duas contas com o mesmo e-mail tornam a entrada ambígua e não há tela para
-- desambiguar.
CREATE UNIQUE INDEX profissional_email_unico ON profissional (lower(email));
CREATE INDEX profissional_por_conta ON profissional (conta_id);

-- Redundante como unicidade e necessário como alvo: é o que permite a
-- atribuição de unidade referenciar a dupla (pessoa, conta) em vez de só a
-- pessoa, e assim tornar impossível atribuir alguém a uma unidade de outro
-- cliente. Sem isso, o isolamento entre contas dependeria só das políticas —
-- e política se apaga numa migração distraída, chave estrangeira não.
ALTER TABLE profissional ADD CONSTRAINT profissional_id_conta_unico UNIQUE (id, conta_id);

-- Quem enxerga qual unidade. É a materialização de `Profissional.unidades`, e
-- desde a unificação dos perfis nenhum perfil alcança a carteira inteira por
-- definição — quem vê tudo tem uma linha aqui para cada unidade.
CREATE TABLE profissional_unidade (
    profissional_id  id_do_aparelho NOT NULL,
    unidade_id       id_do_aparelho NOT NULL,
    conta_id         id_do_aparelho NOT NULL REFERENCES conta(id) ON DELETE RESTRICT,
    atribuida_em     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (profissional_id, unidade_id),
    -- Pela dupla, e não pelo id sozinho: atribuir alguém a uma unidade de outra
    -- conta passa a ser recusado pela chave, e não por uma política que alguém
    -- pode desativar. A unidade entra no arquivo seguinte, onde ela nasce.
    FOREIGN KEY (profissional_id, conta_id)
        REFERENCES profissional(id, conta_id) ON DELETE CASCADE
);

CREATE INDEX profissional_unidade_por_unidade ON profissional_unidade (unidade_id);

-- ── Sessão ───────────────────────────────────────────────────────────────

-- Uma linha por entrada, não por pessoa: a nutricionista usa o iPhone dela e o
-- tablet da cozinha, e revogar o tablet perdido não pode derrubar o iPhone.
CREATE TABLE sessao (
    id                id_do_aparelho PRIMARY KEY,
    profissional_id   id_do_aparelho NOT NULL REFERENCES profissional(id) ON DELETE CASCADE,
    conta_id          id_do_aparelho NOT NULL REFERENCES conta(id) ON DELETE RESTRICT,
    -- Só o resumo. Guardar o token de renovação em claro é entregar todas as
    -- sessões ativas junto com um dump do banco.
    renovacao_hash    text NOT NULL,
    aparelho          text,
    plataforma        text CHECK (plataforma IN ('android', 'ios', 'painel')),
    criada_em         timestamptz NOT NULL DEFAULT now(),
    expira_em         timestamptz NOT NULL,
    ultima_atividade  timestamptz NOT NULL DEFAULT now(),
    revogada_em       timestamptz
);

CREATE UNIQUE INDEX sessao_renovacao_unica ON sessao (renovacao_hash);
CREATE INDEX sessao_por_profissional ON sessao (profissional_id) WHERE revogada_em IS NULL;

-- Token de notificação. Separado da sessão porque o aparelho troca o token do
-- APNs sem que a sessão termine, e sair do aplicativo não deve calar o aviso de
-- vencimento se a pessoa entrar de novo no mesmo aparelho.
CREATE TABLE aparelho (
    id               id_do_aparelho PRIMARY KEY,
    profissional_id  id_do_aparelho NOT NULL REFERENCES profissional(id) ON DELETE CASCADE,
    conta_id         id_do_aparelho NOT NULL REFERENCES conta(id) ON DELETE RESTRICT,
    plataforma       text NOT NULL CHECK (plataforma IN ('android', 'ios')),
    token_de_push    text,
    versao_do_app    text,
    visto_em         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX aparelho_por_profissional ON aparelho (profissional_id);

-- ── Faixa de sequencial de lote ──────────────────────────────────────────

-- `L-2608-07`: o sequencial é atribuído pelo aparelho para a etiquetagem
-- funcionar sem sinal, e o servidor entrega faixas disjuntas para dois
-- aparelhos da mesma cozinha não imprimirem o mesmo código no mesmo dia. Ver
-- `FaixaDeSequencial` no núcleo.
CREATE TABLE faixa_de_sequencial (
    unidade_id   id_do_aparelho NOT NULL,
    dia          date NOT NULL,
    aparelho_id  id_do_aparelho NOT NULL,
    conta_id     id_do_aparelho NOT NULL REFERENCES conta(id) ON DELETE RESTRICT,
    inicio       integer NOT NULL CHECK (inicio BETWEEN 1 AND 999),
    fim          integer NOT NULL CHECK (fim BETWEEN 1 AND 999),
    reservada_em timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (unidade_id, dia, aparelho_id),
    CHECK (fim >= inicio)
);

-- Duas faixas do mesmo dia e da mesma unidade não podem se cruzar. É a garantia
-- que o núcleo assume e não tem como verificar sozinho: `int4range` com
-- exclusão faz o banco recusar a sobreposição em vez de confiar na aplicação.
ALTER TABLE faixa_de_sequencial
    ADD CONSTRAINT faixa_sem_sobreposicao
    EXCLUDE USING gist (
        unidade_id WITH =,
        dia WITH =,
        int4range(inicio, fim, '[]') WITH &&
    );

-- Trilha de auditoria e recebimento de alterações.
--
-- É a parte do banco que o cliente está de fato comprando: sem trilha
-- inviolável, o resto é uma planilha bonita. A regra do núcleo não tem exceção —
-- nada é apagado e nada é editado no lugar; correção entra como versão nova
-- apontando para a anterior (`core/sync/Trilha.kt`).
--
-- Aqui essa regra deixa de ser convenção e vira mecanismo: a aplicação não
-- recebe permissão de UPDATE nem de DELETE, e um gatilho recusa as duas mesmo
-- que alguém devolva a permissão numa migração futura. Duas camadas porque a
-- primeira é revogável por acidente e a segunda aparece no diff.

SET search_path TO saniflow, public;

CREATE TABLE evento_de_trilha (
    id              id_do_aparelho PRIMARY KEY,
    conta_id        id_do_aparelho NOT NULL REFERENCES conta(id) ON DELETE RESTRICT,
    unidade_id      id_do_aparelho REFERENCES unidade(id) ON DELETE RESTRICT,
    entidade        text NOT NULL,
    registro_id     id_do_aparelho NOT NULL,
    acao            text NOT NULL,
    descricao       text NOT NULL,
    autor_id        id_do_aparelho NOT NULL,
    autor_nome      text NOT NULL,
    autor_registro  text,
    latitude        double precision,
    longitude       double precision,
    valor_anterior  text,
    valor_novo      text,
    -- Aponta para o evento corrigido. O corrigido continua na trilha e passa a
    -- ter sucessor; nenhum dos dois some da consulta.
    corrige_evento  id_do_aparelho REFERENCES evento_de_trilha(id) ON DELETE RESTRICT,
    registrado_em   timestamptz NOT NULL,
    recebido_em     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX trilha_por_registro ON evento_de_trilha (registro_id, registrado_em);
CREATE INDEX trilha_por_unidade_e_dia ON evento_de_trilha (unidade_id, registrado_em DESC);
CREATE INDEX trilha_por_correcao ON evento_de_trilha (corrige_evento) WHERE corrige_evento IS NOT NULL;

COMMENT ON TABLE evento_de_trilha IS
    'Append-only. Não existe caminho de alteração nem de exclusão, nem na aplicação '
    'nem no banco. Uma trilha que pode ser apagada não vale como evidência, e é '
    'evidência que o cliente está comprando.';

-- ── Recebimento de alterações ────────────────────────────────────────────

-- Toda alteração que chegou, aceita ou recusada, com o corpo como veio. É o
-- diário do servidor e a única forma de reconstruir o que um aparelho enviou
-- quando alguém reclamar de um registro que "sumiu".
CREATE TABLE alteracao_recebida (
    id                 id_do_aparelho PRIMARY KEY,
    conta_id           id_do_aparelho NOT NULL REFERENCES conta(id) ON DELETE RESTRICT,
    entidade           text NOT NULL,
    registro_id        id_do_aparelho NOT NULL,
    tipo               text NOT NULL CHECK (tipo IN ('CRIACAO', 'ATUALIZACAO', 'EXCLUSAO')),
    corpo              jsonb NOT NULL,
    criada_em          timestamptz NOT NULL,
    autor_id           id_do_aparelho NOT NULL,
    versao_base        bigint,
    aceita             boolean NOT NULL,
    motivo_da_recusa   text,
    versao_no_servidor bigint,
    recebida_em        timestamptz NOT NULL DEFAULT now(),
    CHECK (aceita OR motivo_da_recusa IS NOT NULL)
);

CREATE INDEX alteracao_por_registro ON alteracao_recebida (registro_id, recebida_em);
CREATE INDEX alteracao_recusada ON alteracao_recebida (conta_id, recebida_em DESC) WHERE NOT aceita;

COMMENT ON TABLE alteracao_recebida IS
    'A chave primária é o `id` que o aparelho gerou para a alteração. É o que torna '
    'o envio idempotente: a fila reenvia o mesmo lote quando o sinal cai depois do '
    'servidor gravar e antes de a resposta chegar, e reenviar não pode duplicar '
    'medição nem etiqueta.';

-- ── Append-only, no mecanismo ────────────────────────────────────────────

CREATE OR REPLACE FUNCTION recusar_alteracao_de_trilha()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION
        'A trilha de auditoria é somente inserção. Correção entra como evento novo apontando para o anterior.'
        USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER trilha_nao_altera
    BEFORE UPDATE OR DELETE ON evento_de_trilha
    FOR EACH ROW EXECUTE FUNCTION recusar_alteracao_de_trilha();

CREATE TRIGGER alteracao_recebida_nao_altera
    BEFORE UPDATE OR DELETE ON alteracao_recebida
    FOR EACH ROW EXECUTE FUNCTION recusar_alteracao_de_trilha();

-- Sem TRUNCATE também: `TRUNCATE` não dispara gatilho de linha, e é o caminho
-- mais curto para esvaziar a trilha inteira sem que nada recuse.
CREATE TRIGGER trilha_nao_esvazia
    BEFORE TRUNCATE ON evento_de_trilha
    FOR EACH STATEMENT EXECUTE FUNCTION recusar_alteracao_de_trilha();

CREATE TRIGGER alteracao_recebida_nao_esvazia
    BEFORE TRUNCATE ON alteracao_recebida
    FOR EACH STATEMENT EXECUTE FUNCTION recusar_alteracao_de_trilha();

-- ── Versão e conflito ────────────────────────────────────────────────────

-- A regra que o aparelho já implementa em `ResolucaoDeConflito.paraCadastro`:
-- aceita quando não há base ou quando a base é igual ou mais nova que o
-- servidor; recusa quando o aparelho leu uma versão anterior, para a pessoa
-- decidir na tela em vez de sobrescrever em silêncio.
--
-- Escrita como função para o servidor e o aparelho não terem duas versões da
-- mesma comparação. A recusa devolve a versão do servidor, que é o que a
-- `Recusa` do cliente carrega em `versaoNoServidor`.
CREATE OR REPLACE FUNCTION pode_aplicar(versao_base bigint, versao_atual bigint)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT versao_base IS NULL OR versao_base >= versao_atual;
$$;

COMMENT ON FUNCTION pode_aplicar IS
    'Espelho de ResolucaoDeConflito.paraCadastro no núcleo. Se esta comparação '
    'divergir da do aparelho, o aplicativo mostra "aceito" para o que o servidor '
    'recusou — o pior desfecho possível, porque parece sucesso.';

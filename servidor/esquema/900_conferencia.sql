-- Conferência do esquema.
--
-- Não confere que as tabelas existem — isso o `CREATE TABLE` já provou ao rodar.
-- Confere as garantias que o produto vende e que só aparecem quando alguém
-- tenta violá-las:
--
--   1. a trilha não aceita alteração, exclusão nem esvaziamento;
--   2. uma conta não enxerga a outra;
--   3. o perfil recusa a escrita que ele não pode fazer;
--   4. dois aparelhos da mesma cozinha não recebem a mesma faixa de sequencial;
--   5. o servidor decide conflito igual ao aparelho;
--   6. as regras do núcleo que o banco repete continuam recusando.
--
-- Os dados de exemplo ficam dentro de uma transação porque `SET LOCAL ROLE` só
-- vale em transação: fora dela o comando avisa e **não troca de papel**, e a
-- conferência inteira passa a rodar como superusuário, que ignora RLS. Foi o que
-- aconteceu na primeira versão deste arquivo — quatro políticas apareceram como
-- violadas quando o quebrado era o aparato, e as outras três "passaram" sem
-- nunca terem sido postas à prova.
--
-- O banco é recriado a cada execução por `ferramentas/conferir-banco.py`, então
-- o que fica gravado aqui não atrapalha a próxima rodada.

SET search_path TO saniflow, public;

-- ── Aparato ──────────────────────────────────────────────────────────────

DROP TABLE IF EXISTS resultado_da_conferencia;

CREATE TABLE resultado_da_conferencia (
    ordem     serial PRIMARY KEY,
    nome      text NOT NULL,
    passou    boolean NOT NULL,
    detalhe   text
);

-- A conferência troca de papel no meio, e o papel da aplicação também precisa
-- conseguir anotar o resultado.
GRANT INSERT, SELECT ON resultado_da_conferencia TO PUBLIC;
GRANT USAGE ON SEQUENCE resultado_da_conferencia_ordem_seq TO PUBLIC;

-- Executa o comando e devolve o erro, ou nulo quando não houve erro. É o
-- inverso do teste comum: aqui o sucesso do comando é a falha da garantia.
CREATE OR REPLACE FUNCTION erro_ao_rodar(comando text)
RETURNS text
LANGUAGE plpgsql
AS $$
BEGIN
    EXECUTE comando;
    RETURN NULL;
EXCEPTION WHEN OTHERS THEN
    RETURN SQLERRM;
END;
$$;

CREATE OR REPLACE PROCEDURE deve_recusar(nome text, comando text)
LANGUAGE plpgsql
AS $$
DECLARE erro text;
BEGIN
    erro := erro_ao_rodar(comando);
    INSERT INTO saniflow.resultado_da_conferencia (nome, passou, detalhe)
    VALUES (nome, erro IS NOT NULL, coalesce(erro, 'o comando passou, e não deveria'));
END;
$$;

CREATE OR REPLACE PROCEDURE deve_aceitar(nome text, comando text)
LANGUAGE plpgsql
AS $$
DECLARE erro text;
BEGIN
    erro := erro_ao_rodar(comando);
    INSERT INTO saniflow.resultado_da_conferencia (nome, passou, detalhe)
    VALUES (nome, erro IS NULL, erro);
END;
$$;

-- Consulta de contagem em texto, e não subconsulta no argumento: `CALL` não
-- aceita subconsulta, e a alternativa seria uma variável por conferência.
CREATE OR REPLACE PROCEDURE deve_contar(nome text, consulta text, esperado bigint)
LANGUAGE plpgsql
AS $$
DECLARE obtido bigint; erro text;
BEGIN
    BEGIN
        EXECUTE consulta INTO obtido;
    EXCEPTION WHEN OTHERS THEN
        erro := SQLERRM;
    END;
    INSERT INTO saniflow.resultado_da_conferencia (nome, passou, detalhe)
    VALUES (
        nome,
        erro IS NULL AND obtido = esperado,
        coalesce(erro, CASE WHEN obtido = esperado THEN NULL
                            ELSE format('esperava %s, veio %s', esperado, obtido) END)
    );
END;
$$;

CREATE OR REPLACE PROCEDURE deve_valer(nome text, condicao boolean)
LANGUAGE plpgsql
AS $$
BEGIN
    INSERT INTO saniflow.resultado_da_conferencia (nome, passou, detalhe)
    VALUES (nome, coalesce(condicao, false), NULL);
END;
$$;

BEGIN;

-- ── Duas contas, cinco pessoas, duas unidades ────────────────────────────

INSERT INTO conta (id, nome, plano) VALUES
    ('conta-alfa', 'Consultoria Alfa', 'PROFISSIONAL'),
    ('conta-beta', 'Consultoria Beta', 'ESSENCIAL');

INSERT INTO profissional (id, conta_id, nome, email, perfil) VALUES
    ('ana',     'conta-alfa', 'Ana Paula Ribeiro', 'ana@alfa.com.br',     'NUTRICIONISTA'),
    ('cozinha', 'conta-alfa', 'Cozinha Vila Nova', 'cozinha@alfa.com.br', 'ESTABELECIMENTO'),
    ('diretor', 'conta-alfa', 'Diretoria',         'diretor@alfa.com.br', 'CLIENTE'),
    ('marina',  'conta-alfa', 'Marina Costa',      'marina@alfa.com.br',  'NUTRICIONISTA'),
    ('bruno',   'conta-beta', 'Bruno Lima',        'bruno@beta.com.br',   'NUTRICIONISTA');

INSERT INTO unidade (id, conta_id, nome, segmento) VALUES
    ('uni-alfa', 'conta-alfa', 'Cozinha Vila Nova', 'COZINHA_INDUSTRIAL'),
    ('uni-beta', 'conta-beta', 'Restaurante Bom Prato', 'RESTAURANTE');

INSERT INTO profissional_unidade (profissional_id, unidade_id, conta_id) VALUES
    ('ana', 'uni-alfa', 'conta-alfa'),
    ('cozinha', 'uni-alfa', 'conta-alfa'),
    ('diretor', 'uni-alfa', 'conta-alfa'),
    ('bruno', 'uni-beta', 'conta-beta');
-- `marina` fica de propósito sem unidade atribuída.

INSERT INTO equipamento (id, conta_id, unidade_id, nome, minimo, maximo) VALUES
    ('eq-alfa', 'conta-alfa', 'uni-alfa', 'Câmara fria', 2, 6),
    ('eq-beta', 'conta-beta', 'uni-beta', 'Freezer', -22, -18);

INSERT INTO evento_de_trilha
    (id, conta_id, unidade_id, entidade, registro_id, acao, descricao,
     autor_id, autor_nome, registrado_em)
VALUES
    ('ev-1', 'conta-alfa', 'uni-alfa', 'MEDICAO', 'med-1', 'CRIACAO',
     'Medição registrada', 'ana', 'Ana Paula Ribeiro', now());

-- Uma linha no diário. Gatilho de linha não dispara em tabela vazia, e um
-- `UPDATE` que não encontra nada "passa" — a conferência ficaria verde sem
-- nunca ter tocado no gatilho.
INSERT INTO alteracao_recebida
    (id, conta_id, entidade, registro_id, tipo, corpo, criada_em, autor_id, aceita)
VALUES
    ('alt-1', 'conta-alfa', 'MEDICAO', 'med-1', 'CRIACAO', '{}'::jsonb, now(), 'ana', true);

-- ── 1. A trilha é somente inserção ───────────────────────────────────────

CALL deve_recusar(
    'trilha recusa alteração',
    $$UPDATE saniflow.evento_de_trilha SET descricao = 'outra coisa' WHERE id = 'ev-1'$$);

CALL deve_recusar(
    'trilha recusa exclusão',
    $$DELETE FROM saniflow.evento_de_trilha WHERE id = 'ev-1'$$);

CALL deve_recusar(
    'trilha recusa esvaziamento',
    $$TRUNCATE saniflow.evento_de_trilha$$);

CALL deve_recusar(
    'diário de alterações recusa alteração',
    $$UPDATE saniflow.alteracao_recebida SET aceita = false WHERE id = 'alt-1'$$);

CALL deve_recusar(
    'diário de alterações recusa exclusão',
    $$DELETE FROM saniflow.alteracao_recebida WHERE id = 'alt-1'$$);

CALL deve_aceitar(
    'correção entra como evento novo apontando para o anterior',
    $$INSERT INTO saniflow.evento_de_trilha
        (id, conta_id, unidade_id, entidade, registro_id, acao, descricao,
         autor_id, autor_nome, corrige_evento, registrado_em)
      VALUES ('ev-2', 'conta-alfa', 'uni-alfa', 'MEDICAO', 'med-1', 'CORRECAO',
              'Leitura corrigida', 'ana', 'Ana Paula Ribeiro', 'ev-1', now())$$);

CALL deve_contar(
    'o evento corrigido continua na trilha',
    $$SELECT count(*) FROM saniflow.evento_de_trilha WHERE registro_id = 'med-1'$$, 2);

-- ── 2. Uma conta não enxerga a outra ─────────────────────────────────────

SET LOCAL ROLE saniflow_app;
SET LOCAL saniflow.conta_id = 'conta-alfa';
SET LOCAL saniflow.profissional_id = 'ana';

CALL deve_contar(
    'a nutricionista enxerga a unidade dela',
    $$SELECT count(*) FROM saniflow.unidade WHERE id = 'uni-alfa'$$, 1);

CALL deve_contar(
    'a nutricionista não enxerga a unidade da outra conta',
    $$SELECT count(*) FROM saniflow.unidade WHERE id = 'uni-beta'$$, 0);

CALL deve_contar(
    'o equipamento da outra conta também não aparece',
    $$SELECT count(*) FROM saniflow.equipamento WHERE id = 'eq-beta'$$, 0);

CALL deve_recusar(
    'escrever na unidade da outra conta é recusado',
    $$INSERT INTO saniflow.equipamento (id, conta_id, unidade_id, nome, minimo, maximo)
      VALUES ('invasor', 'conta-beta', 'uni-beta', 'Freezer', -22, -18)$$);

CALL deve_recusar(
    'carimbar a própria conta em unidade alheia também é recusado',
    $$INSERT INTO saniflow.equipamento (id, conta_id, unidade_id, nome, minimo, maximo)
      VALUES ('invasor2', 'conta-alfa', 'uni-beta', 'Freezer', -22, -18)$$);

CALL deve_recusar(
    'atribuir alguém a uma unidade de outra conta é recusado pela chave',
    $$INSERT INTO saniflow.profissional_unidade (profissional_id, unidade_id, conta_id)
      VALUES ('ana', 'uni-beta', 'conta-alfa')$$);

CALL deve_recusar(
    'a trilha da outra conta não é alcançável nem para inserir',
    $$INSERT INTO saniflow.evento_de_trilha
        (id, conta_id, unidade_id, entidade, registro_id, acao, descricao,
         autor_id, autor_nome, registrado_em)
      VALUES ('ev-x', 'conta-beta', 'uni-beta', 'MEDICAO', 'med-x', 'CRIACAO',
              'Forjado', 'ana', 'Ana', now())$$);

RESET ROLE;

-- ── 3. O perfil recusa o que ele não pode fazer ──────────────────────────

SET LOCAL ROLE saniflow_app;
SET LOCAL saniflow.conta_id = 'conta-alfa';
SET LOCAL saniflow.profissional_id = 'cozinha';

CALL deve_aceitar(
    'o estabelecimento cadastra o próprio equipamento',
    $$INSERT INTO saniflow.equipamento (id, conta_id, unidade_id, nome, minimo, maximo)
      VALUES ('eq-novo', 'conta-alfa', 'uni-alfa', 'Geladeira', 2, 6)$$);

CALL deve_recusar(
    'o estabelecimento não abre unidade nova',
    $$INSERT INTO saniflow.unidade (id, conta_id, nome, segmento)
      VALUES ('uni-nova', 'conta-alfa', 'Filial', 'RESTAURANTE')$$);

RESET ROLE;

SET LOCAL ROLE saniflow_app;
SET LOCAL saniflow.conta_id = 'conta-alfa';
SET LOCAL saniflow.profissional_id = 'diretor';

CALL deve_contar(
    'o portal do cliente lê a unidade dele',
    $$SELECT count(*) FROM saniflow.unidade WHERE id = 'uni-alfa'$$, 1);

CALL deve_recusar(
    'o portal do cliente não escreve nada',
    $$INSERT INTO saniflow.equipamento (id, conta_id, unidade_id, nome, minimo, maximo)
      VALUES ('eq-cliente', 'conta-alfa', 'uni-alfa', 'Balcão', 60, NULL)$$);

RESET ROLE;

SET LOCAL ROLE saniflow_app;
SET LOCAL saniflow.conta_id = 'conta-alfa';
SET LOCAL saniflow.profissional_id = 'marina';

CALL deve_contar(
    'nenhum perfil alcança a carteira inteira: sem atribuição, não vê',
    $$SELECT count(*) FROM saniflow.unidade$$, 0);

CALL deve_aceitar(
    'a nutricionista abre unidade nova',
    $$INSERT INTO saniflow.unidade (id, conta_id, nome, segmento)
      VALUES ('uni-nova', 'conta-alfa', 'Filial Centro', 'RESTAURANTE')$$);

RESET ROLE;

-- Sem contexto de sessão, não se enxerga nada. A falha correta é não ver
-- ninguém, e não ver todo mundo.
SET LOCAL ROLE saniflow_app;
SET LOCAL saniflow.conta_id = '';
SET LOCAL saniflow.profissional_id = '';

CALL deve_contar(
    'consulta sem contexto de sessão não devolve nada',
    $$SELECT count(*) FROM saniflow.unidade$$, 0);

CALL deve_contar(
    'sem contexto, a trilha também não devolve nada',
    $$SELECT count(*) FROM saniflow.evento_de_trilha$$, 0);

RESET ROLE;

-- ── 4. Faixa de sequencial sem sobreposição ──────────────────────────────

CALL deve_aceitar(
    'o primeiro aparelho reserva 1 a 99',
    $$INSERT INTO saniflow.faixa_de_sequencial
        (unidade_id, dia, aparelho_id, conta_id, inicio, fim)
      VALUES ('uni-alfa', DATE '2026-08-27', 'tablet', 'conta-alfa', 1, 99)$$);

CALL deve_aceitar(
    'o segundo aparelho reserva 100 a 199',
    $$INSERT INTO saniflow.faixa_de_sequencial
        (unidade_id, dia, aparelho_id, conta_id, inicio, fim)
      VALUES ('uni-alfa', DATE '2026-08-27', 'iphone', 'conta-alfa', 100, 199)$$);

CALL deve_recusar(
    'faixa que invade a do vizinho é recusada pelo banco',
    $$INSERT INTO saniflow.faixa_de_sequencial
        (unidade_id, dia, aparelho_id, conta_id, inicio, fim)
      VALUES ('uni-alfa', DATE '2026-08-27', 'outro', 'conta-alfa', 50, 150)$$);

CALL deve_aceitar(
    'a mesma faixa no dia seguinte é livre',
    $$INSERT INTO saniflow.faixa_de_sequencial
        (unidade_id, dia, aparelho_id, conta_id, inicio, fim)
      VALUES ('uni-alfa', DATE '2026-08-28', 'tablet', 'conta-alfa', 1, 99)$$);

-- ── 5. Conflito: o servidor decide igual ao aparelho ─────────────────────

-- Espelho de `ResolucaoDeConflito.paraCadastro` no núcleo.
CALL deve_valer('sem versão base, aceita',          pode_aplicar(NULL, 7));
CALL deve_valer('base igual à do servidor, aceita', pode_aplicar(7, 7));
CALL deve_valer('base mais nova, aceita',           pode_aplicar(8, 7));
CALL deve_valer('base anterior, pergunta',      NOT pode_aplicar(6, 7));

-- ── 6. Regras do núcleo repetidas no banco ───────────────────────────────

CALL deve_recusar(
    'faixa de temperatura sem nenhum limite é recusada',
    $$INSERT INTO saniflow.equipamento (id, conta_id, unidade_id, nome, minimo, maximo)
      VALUES ('eq-vago', 'conta-alfa', 'uni-alfa', 'Sem faixa', NULL, NULL)$$);

CALL deve_recusar(
    'mínimo acima do máximo é recusado',
    $$INSERT INTO saniflow.equipamento (id, conta_id, unidade_id, nome, minimo, maximo)
      VALUES ('eq-torto', 'conta-alfa', 'uni-alfa', 'Invertida', 10, 2)$$);

CALL deve_recusar(
    'não conformidade fechada sem quem a fechou é recusada',
    $$INSERT INTO saniflow.nao_conformidade
        (id, conta_id, visita_id, unidade_id, descricao, gravidade, prazo,
         responsavel, aberta_em, fechada_em)
      VALUES ('nc-1', 'conta-alfa', 'v-1', 'uni-alfa', 'Ralo sem tela', 'ALTA',
              DATE '2026-09-01', 'Cozinha', now(), now())$$);

CALL deve_recusar(
    'identificador fora do formato não entra',
    $$INSERT INTO saniflow.unidade (id, conta_id, nome, segmento)
      VALUES ('id com espaço e ; ponto e vírgula', 'conta-alfa', 'X', 'RESTAURANTE')$$);

COMMIT;

SELECT ordem, passou, nome, detalhe FROM resultado_da_conferencia ORDER BY ordem;

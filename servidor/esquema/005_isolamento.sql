-- Isolamento entre clientes e permissão por perfil.
--
-- Duas camadas, e as duas são necessárias.
--
-- A primeira é a conta: um dado de cliente ao lado de dado de concorrente, num
-- produto de conformidade sanitária, é o vazamento que encerra a empresa. Vai
-- por RLS e não por `WHERE` na aplicação, porque `WHERE` esquecido numa consulta
-- nova é a forma clássica de isso acontecer — e a consulta nova é escrita com
-- pressa, num dia em que o cliente está esperando.
--
-- A segunda é o perfil. `Perfil` e `Profissional.podeEscreverEm` já dizem quem
-- pode o quê, e até aqui só as telas obedeciam — esconder não é impedir. As
-- políticas abaixo transformam a regra do núcleo em recusa do banco.

SET search_path TO saniflow, public;

-- Papel da aplicação. Não é superusuário e não é dono das tabelas: dono ignora
-- RLS por padrão, e um servidor que se conecta como dono torna todo este
-- arquivo decorativo.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'saniflow_app') THEN
        CREATE ROLE saniflow_app NOLOGIN;
    END IF;
END;
$$;

GRANT USAGE ON SCHEMA saniflow TO saniflow_app;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA saniflow TO saniflow_app;

-- A trilha e o diário de alterações são só inserção, também na permissão.
REVOKE UPDATE, DELETE, TRUNCATE ON evento_de_trilha FROM saniflow_app;
REVOKE UPDATE, DELETE, TRUNCATE ON alteracao_recebida FROM saniflow_app;

-- Nenhuma tabela recebe DELETE. Exclusão do produto é lógica (`excluido_em`), e
-- registro de campo não se exclui: se corrige, e a correção entra na trilha.
REVOKE DELETE ON ALL TABLES IN SCHEMA saniflow FROM saniflow_app;

-- ── Quem é quem, no contexto da transação ────────────────────────────────

-- O servidor abre a transação declarando quem está autenticado. Sem isso as
-- funções abaixo devolvem nulo e as políticas recusam tudo — que é a falha
-- correta: uma consulta sem contexto de sessão precisa não ver nada, e não ver
-- todo mundo.
CREATE OR REPLACE FUNCTION conta_atual() RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT nullif(current_setting('saniflow.conta_id', true), '');
$$;

CREATE OR REPLACE FUNCTION profissional_atual() RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT nullif(current_setting('saniflow.profissional_id', true), '');
$$;

CREATE OR REPLACE FUNCTION perfil_atual() RETURNS perfil
LANGUAGE sql STABLE AS $$
    SELECT perfil FROM profissional WHERE id = profissional_atual();
$$;

-- Espelho de `Profissional.podeVer`: cada pessoa enxerga as unidades que
-- recebeu, e nenhum perfil alcança a carteira inteira por definição.
CREATE OR REPLACE FUNCTION ve_unidade(alvo text) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM profissional_unidade
        WHERE profissional_id = profissional_atual() AND unidade_id = alvo
    );
$$;

-- Espelho de `Perfil.somenteLeitura`: o portal do cliente não escreve nada.
CREATE OR REPLACE FUNCTION pode_escrever() RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT perfil_atual() IS DISTINCT FROM 'CLIENTE'::perfil;
$$;

-- ── Políticas ────────────────────────────────────────────────────────────

-- Cadastro e registro de campo seguem a mesma forma: leitura pelas unidades
-- atribuídas, escrita pelas mesmas unidades e só por quem escreve.
DO $$
DECLARE
    t text;
    com_unidade text[] := ARRAY[
        'produto', 'equipamento', 'local_armazenamento', 'insumo', 'ficha_tecnica',
        'documento', 'compromisso', 'lote', 'medicao', 'resfriamento', 'visita',
        'nao_conformidade'
    ];
BEGIN
    FOREACH t IN ARRAY com_unidade LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format($p$
            CREATE POLICY %1$I_leitura ON %1$I FOR SELECT TO saniflow_app
            USING (conta_id = conta_atual() AND ve_unidade(unidade_id))
        $p$, t);
        EXECUTE format($p$
            CREATE POLICY %1$I_escrita ON %1$I FOR INSERT TO saniflow_app
            WITH CHECK (conta_id = conta_atual() AND ve_unidade(unidade_id) AND pode_escrever())
        $p$, t);
        EXECUTE format($p$
            CREATE POLICY %1$I_alteracao ON %1$I FOR UPDATE TO saniflow_app
            USING (conta_id = conta_atual() AND ve_unidade(unidade_id) AND pode_escrever())
            WITH CHECK (conta_id = conta_atual() AND ve_unidade(unidade_id))
        $p$, t);
    END LOOP;
END;
$$;

-- Unidade: a linha é a própria unidade, então a checagem é pelo id dela.
ALTER TABLE unidade ENABLE ROW LEVEL SECURITY;
ALTER TABLE unidade FORCE ROW LEVEL SECURITY;

CREATE POLICY unidade_leitura ON unidade FOR SELECT TO saniflow_app
    USING (conta_id = conta_atual() AND ve_unidade(id));

-- Só a nutricionista abre unidade — `Perfil.cadastraUnidade`. O teto do plano é
-- conferido na aplicação, com `UsoDoPlano`, porque a recusa é uma frase que a
-- pessoa lê e frase voltada à pessoa mora no núcleo, não numa política.
CREATE POLICY unidade_escrita ON unidade FOR INSERT TO saniflow_app
    WITH CHECK (conta_id = conta_atual() AND perfil_atual() = 'NUTRICIONISTA'::perfil);

CREATE POLICY unidade_alteracao ON unidade FOR UPDATE TO saniflow_app
    USING (conta_id = conta_atual() AND ve_unidade(id) AND pode_escrever())
    WITH CHECK (conta_id = conta_atual());

-- Resposta de visita e movimento de lote herdam a unidade do pai.
ALTER TABLE resposta_de_visita ENABLE ROW LEVEL SECURITY;
ALTER TABLE resposta_de_visita FORCE ROW LEVEL SECURITY;

CREATE POLICY resposta_leitura ON resposta_de_visita FOR SELECT TO saniflow_app
    USING (conta_id = conta_atual()
           AND EXISTS (SELECT 1 FROM visita v WHERE v.id = visita_id AND ve_unidade(v.unidade_id)));

CREATE POLICY resposta_escrita ON resposta_de_visita FOR INSERT TO saniflow_app
    WITH CHECK (conta_id = conta_atual() AND pode_escrever()
                AND EXISTS (SELECT 1 FROM visita v WHERE v.id = visita_id AND ve_unidade(v.unidade_id)));

ALTER TABLE movimento_de_lote ENABLE ROW LEVEL SECURITY;
ALTER TABLE movimento_de_lote FORCE ROW LEVEL SECURITY;

CREATE POLICY movimento_leitura ON movimento_de_lote FOR SELECT TO saniflow_app
    USING (conta_id = conta_atual()
           AND EXISTS (SELECT 1 FROM lote l WHERE l.id = lote_id AND ve_unidade(l.unidade_id)));

CREATE POLICY movimento_escrita ON movimento_de_lote FOR INSERT TO saniflow_app
    WITH CHECK (conta_id = conta_atual() AND pode_escrever()
                AND EXISTS (SELECT 1 FROM lote l WHERE l.id = lote_id AND ve_unidade(l.unidade_id)));

-- Trilha, anexo, equipe e diário: escopo de conta, sem recorte por unidade.
--
-- A trilha é deliberada. Recortá-la por unidade atribuída faria a auditoria
-- perder eventos quando alguém sai da carteira, e é justamente aí que a
-- fiscalização pergunta quem fez o quê.
DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['evento_de_trilha', 'alteracao_recebida', 'anexo',
                             'profissional', 'profissional_unidade', 'aparelho',
                             'faixa_de_sequencial'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format($p$
            CREATE POLICY %1$I_da_conta ON %1$I FOR SELECT TO saniflow_app
            USING (conta_id = conta_atual())
        $p$, t);
        EXECUTE format($p$
            CREATE POLICY %1$I_insercao ON %1$I FOR INSERT TO saniflow_app
            WITH CHECK (conta_id = conta_atual())
        $p$, t);
    END LOOP;
END;
$$;

-- `profissional` e `aparelho` ainda precisam de UPDATE: trocar o token do APNs e
-- desativar alguém são operações normais. A trilha e o diário não ganham.
CREATE POLICY profissional_alteracao ON profissional FOR UPDATE TO saniflow_app
    USING (conta_id = conta_atual() AND perfil_atual() = 'NUTRICIONISTA'::perfil)
    WITH CHECK (conta_id = conta_atual());

CREATE POLICY aparelho_alteracao ON aparelho FOR UPDATE TO saniflow_app
    USING (conta_id = conta_atual() AND profissional_id = profissional_atual())
    WITH CHECK (conta_id = conta_atual());

CREATE POLICY anexo_alteracao ON anexo FOR UPDATE TO saniflow_app
    USING (conta_id = conta_atual() AND pode_escrever())
    WITH CHECK (conta_id = conta_atual());

-- Conta, sessão e roteiro ficam fora do papel da aplicação comum: quem lê e
-- escreve neles é o serviço de acesso, com papel próprio, para uma injeção de
-- SQL na sincronização não alcançar hash de senha nem token de renovação.
REVOKE ALL ON conta, sessao FROM saniflow_app;
GRANT SELECT ON conta TO saniflow_app;

ALTER TABLE conta ENABLE ROW LEVEL SECURITY;
ALTER TABLE conta FORCE ROW LEVEL SECURITY;
CREATE POLICY conta_propria ON conta FOR SELECT TO saniflow_app
    USING (id = conta_atual());

-- Roteiro do produto é visível a todos; roteiro próprio, só à conta dele.
ALTER TABLE roteiro ENABLE ROW LEVEL SECURITY;
ALTER TABLE roteiro FORCE ROW LEVEL SECURITY;
CREATE POLICY roteiro_visivel ON roteiro FOR SELECT TO saniflow_app
    USING (conta_id IS NULL OR conta_id = conta_atual());

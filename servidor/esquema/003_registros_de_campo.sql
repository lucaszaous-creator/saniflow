-- Registro de campo: o que a equipe produz durante o turno.
--
-- A diferença para o cadastro é de natureza, não de tamanho. Cadastro é estado
-- e aceita "último a escrever vence"; registro de campo é acontecimento e nunca
-- conflita — duas pessoas medindo a mesma câmara produzem duas medições, e as
-- duas são verdadeiras (`ResolucaoDeConflito.paraRegistroDeCampo`). Por isso
-- estas tabelas não ganham `excluido_em`: acontecimento não se desfaz, se
-- corrige, e a correção entra na trilha.
--
-- Datas de parede — as que saem impressas na etiqueta — são `timestamp` sem
-- fuso, espelhando o `LocalDateTime` do aparelho. Momentos do sistema são
-- `timestamptz`. Trocar os dois é como a mesma etiqueta imprime 25/08 no
-- celular e 26/08 no relatório.

SET search_path TO saniflow, public;

CREATE TABLE lote (
    id                  id_do_aparelho PRIMARY KEY,
    conta_id            id_do_aparelho NOT NULL REFERENCES conta(id) ON DELETE RESTRICT,
    unidade_id          id_do_aparelho NOT NULL REFERENCES unidade(id) ON DELETE RESTRICT,
    produto_id          id_do_aparelho NOT NULL REFERENCES produto(id) ON DELETE RESTRICT,
    -- O nome vai copiado e não resolvido por junção: renomear o produto no ano
    -- que vem não pode reescrever a etiqueta que a fiscalização fotografou.
    nome_do_produto     text NOT NULL,
    codigo              text NOT NULL,
    manipulado_em       timestamp NOT NULL,
    vence_em            timestamp NOT NULL,
    conservacao         text NOT NULL,
    -- Regra aplicada no momento da etiquetagem. Guardada com o lote pela mesma
    -- razão do nome: o lote precisa continuar explicável depois que a regra do
    -- produto mudar.
    regra               jsonb NOT NULL,
    regra_sugerida      boolean NOT NULL DEFAULT false,
    quantidade          double precision NOT NULL,
    unidade_de_medida   text NOT NULL,
    local_id            id_do_aparelho REFERENCES local_armazenamento(id) ON DELETE SET NULL,
    nome_do_local       text,
    autor_id            id_do_aparelho NOT NULL,
    autor_nome          text NOT NULL,
    autor_registro      text,
    criado_em           timestamptz NOT NULL,
    etiquetas_impressas integer NOT NULL DEFAULT 0,
    baixa_motivo        text,
    baixa_quantidade    double precision,
    baixa_observacao    text,
    baixa_custo_estimado bigint,
    baixa_em            timestamptz,
    recebido_em         timestamptz NOT NULL DEFAULT now(),
    CHECK (vence_em >= manipulado_em)
);

-- O código de lote é único por unidade e por dia. É o que a faixa de sequencial
-- existe para garantir do lado do aparelho; aqui é a rede de segurança, porque
-- duas etiquetas com o mesmo código na mesma cozinha tornam o rastreio inútil.
CREATE UNIQUE INDEX lote_codigo_por_unidade_e_dia
    ON lote (unidade_id, codigo, (manipulado_em::date));

CREATE INDEX lote_por_vencimento ON lote (unidade_id, vence_em) WHERE baixa_em IS NULL;
CREATE INDEX lote_por_produto ON lote (produto_id);

CREATE TABLE movimento_de_lote (
    id           id_do_aparelho PRIMARY KEY,
    conta_id     id_do_aparelho NOT NULL REFERENCES conta(id) ON DELETE RESTRICT,
    lote_id      id_do_aparelho NOT NULL REFERENCES lote(id) ON DELETE RESTRICT,
    tipo         text NOT NULL,
    detalhe      text,
    temperatura  double precision,
    autor_id     id_do_aparelho NOT NULL,
    autor_nome   text NOT NULL,
    em           timestamptz NOT NULL,
    latitude     double precision,
    longitude    double precision,
    recebido_em  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX movimento_por_lote ON movimento_de_lote (lote_id, em);

CREATE TABLE medicao (
    id                   id_do_aparelho PRIMARY KEY,
    conta_id             id_do_aparelho NOT NULL REFERENCES conta(id) ON DELETE RESTRICT,
    unidade_id           id_do_aparelho NOT NULL REFERENCES unidade(id) ON DELETE RESTRICT,
    equipamento_id       id_do_aparelho NOT NULL REFERENCES equipamento(id) ON DELETE RESTRICT,
    nome_do_equipamento  text NOT NULL,
    -- A faixa vigente na hora da medição, copiada. Apertar a faixa do freezer
    -- em dezembro não pode transformar em desvio a leitura conforme de julho.
    minimo               double precision,
    maximo               double precision,
    leitura              double precision NOT NULL,
    turno                text NOT NULL,
    autor_id             id_do_aparelho NOT NULL,
    autor_nome           text NOT NULL,
    autor_registro       text,
    em                   timestamptz NOT NULL,
    acao_corretiva       text,
    acao_corretiva_em    timestamptz,
    recebido_em          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX medicao_por_equipamento ON medicao (equipamento_id, em DESC);
CREATE INDEX medicao_por_unidade ON medicao (unidade_id, em DESC);

CREATE TABLE resfriamento (
    id                   id_do_aparelho PRIMARY KEY,
    conta_id             id_do_aparelho NOT NULL REFERENCES conta(id) ON DELETE RESTRICT,
    unidade_id           id_do_aparelho NOT NULL REFERENCES unidade(id) ON DELETE RESTRICT,
    lote_id              id_do_aparelho REFERENCES lote(id) ON DELETE SET NULL,
    nome_do_produto      text NOT NULL,
    codigo_do_lote       text,
    iniciado_em          timestamptz NOT NULL,
    temperatura_inicial  double precision NOT NULL,
    temperatura_alvo     double precision NOT NULL,
    limite_em_horas      integer NOT NULL,
    -- A sequência de leituras é o próprio dado da curva e nunca é colapsada.
    leituras             jsonb NOT NULL DEFAULT '[]'::jsonb,
    concluido_em         timestamptz,
    autor_id             id_do_aparelho NOT NULL,
    autor_nome           text NOT NULL,
    recebido_em          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX resfriamento_por_unidade ON resfriamento (unidade_id, iniciado_em DESC);

CREATE TABLE visita (
    id                 id_do_aparelho PRIMARY KEY,
    conta_id           id_do_aparelho NOT NULL REFERENCES conta(id) ON DELETE RESTRICT,
    unidade_id         id_do_aparelho NOT NULL REFERENCES unidade(id) ON DELETE RESTRICT,
    nome_da_unidade    text NOT NULL,
    roteiro_id         id_do_aparelho NOT NULL REFERENCES roteiro(id) ON DELETE RESTRICT,
    nome_do_roteiro    text NOT NULL,
    -- Quem abre é dono até encerrar. É a trava que substitui mesclagem
    -- automática: mesclar duas vistorias significaria inventar uma resposta que
    -- ninguém deu. Ver `ResolucaoDeConflito.paraVisita`.
    dono_id            id_do_aparelho NOT NULL REFERENCES profissional(id) ON DELETE RESTRICT,
    iniciada_em        timestamptz NOT NULL,
    encerrada_em       timestamptz,
    situacao           text NOT NULL,
    score_anterior     integer,
    assinatura_nome    text,
    assinatura_cargo   text,
    assinatura_anexo   id_do_aparelho,
    assinatura_em      timestamptz,
    versao             bigint NOT NULL DEFAULT 1,
    recebida_em        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX visita_por_unidade ON visita (unidade_id, iniciada_em DESC);
CREATE INDEX visita_aberta_por_unidade ON visita (unidade_id) WHERE encerrada_em IS NULL;

CREATE TABLE resposta_de_visita (
    visita_id      id_do_aparelho NOT NULL REFERENCES visita(id) ON DELETE CASCADE,
    item_id        text NOT NULL,
    conta_id       id_do_aparelho NOT NULL REFERENCES conta(id) ON DELETE RESTRICT,
    resposta       text NOT NULL,
    comentario     text,
    anexos         text[] NOT NULL DEFAULT '{}',
    respondido_em  timestamptz NOT NULL,
    recebida_em    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (visita_id, item_id)
);

CREATE TABLE nao_conformidade (
    id           id_do_aparelho PRIMARY KEY,
    conta_id     id_do_aparelho NOT NULL REFERENCES conta(id) ON DELETE RESTRICT,
    visita_id    id_do_aparelho NOT NULL REFERENCES visita(id) ON DELETE RESTRICT,
    unidade_id   id_do_aparelho NOT NULL REFERENCES unidade(id) ON DELETE RESTRICT,
    item_id      text,
    descricao    text NOT NULL,
    gravidade    text NOT NULL,
    prazo        date NOT NULL,
    responsavel  text NOT NULL,
    anexos       text[] NOT NULL DEFAULT '{}',
    aberta_em    timestamptz NOT NULL,
    -- Quem responde não é quem encerra. A coluna guarda quem fechou justamente
    -- para essa separação ser auditável depois: `Perfil.encerraNaoConformidade`
    -- é da nutricionista, e o estabelecimento responde e anexa evidência.
    fechada_em   timestamptz,
    fechada_por  id_do_aparelho REFERENCES profissional(id) ON DELETE RESTRICT,
    versao       bigint NOT NULL DEFAULT 1,
    recebida_em  timestamptz NOT NULL DEFAULT now(),
    CHECK ((fechada_em IS NULL) = (fechada_por IS NULL))
);

CREATE INDEX nc_aberta_por_prazo ON nao_conformidade (unidade_id, prazo) WHERE fechada_em IS NULL;
CREATE INDEX nc_por_visita ON nao_conformidade (visita_id);

-- ── Anexos ───────────────────────────────────────────────────────────────

-- A linha nasce quando o aparelho anuncia a foto, e o arquivo chega depois, por
-- URL assinada. Separar as duas coisas é o que permite a vistoria encerrar sem
-- sinal: o laudo referencia o anexo, e o anexo sobe quando der.
CREATE TABLE anexo (
    id                id_do_aparelho PRIMARY KEY,
    conta_id          id_do_aparelho NOT NULL REFERENCES conta(id) ON DELETE RESTRICT,
    unidade_id        id_do_aparelho REFERENCES unidade(id) ON DELETE RESTRICT,
    tipo              text NOT NULL DEFAULT 'image/jpeg',
    bytes             bigint,
    -- Chave no armazenamento de objetos. Nulo enquanto o arquivo não chegou.
    caminho_no_bucket text,
    soma_sha256       text,
    capturado_em      timestamptz NOT NULL,
    latitude          double precision,
    longitude         double precision,
    precisao          double precision,
    recebido_em       timestamptz,
    criado_em         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX anexo_pendente ON anexo (conta_id) WHERE caminho_no_bucket IS NULL;

ALTER TABLE documento
    ADD CONSTRAINT documento_referencia_anexo
    FOREIGN KEY (anexo_id) REFERENCES anexo(id) ON DELETE SET NULL;

ALTER TABLE visita
    ADD CONSTRAINT visita_referencia_assinatura
    FOREIGN KEY (assinatura_anexo) REFERENCES anexo(id) ON DELETE SET NULL;

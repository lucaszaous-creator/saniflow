package br.com.saniflow.dados.local

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Transaction
import androidx.room.Update
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime

@Dao
interface CadastroDao {

    @Upsert suspend fun salvarUnidades(unidades: List<UnidadeEntidade>)
    @Upsert suspend fun salvarProfissionais(profissionais: List<ProfissionalEntidade>)
    @Upsert suspend fun salvarProdutos(produtos: List<ProdutoEntidade>)
    @Upsert suspend fun salvarEquipamentos(equipamentos: List<EquipamentoEntidade>)
    @Upsert suspend fun salvarLocais(locais: List<LocalEntidade>)
    @Upsert suspend fun salvarRoteiros(roteiros: List<RoteiroEntidade>)
    @Upsert suspend fun salvarDocumentos(documentos: List<DocumentoEntidade>)
    @Upsert suspend fun salvarCompromissos(compromissos: List<CompromissoEntidade>)
    @Upsert suspend fun salvarInsumos(insumos: List<InsumoEntidade>)
    @Upsert suspend fun salvarFichas(fichas: List<FichaEntidade>)

    @Query("""
        UPDATE produto SET fichaTecnicaId = COALESCE(
            (SELECT ficha.id FROM ficha_tecnica ficha
             WHERE ficha.produtoId = produto.id AND ficha.unidadeId = produto.unidadeId
             ORDER BY ficha.versao DESC, ficha.id DESC LIMIT 1), fichaTecnicaId)
    """)
    suspend fun atualizarVinculosDasFichas()

    // Snapshot é uma fotografia completa do que a conta pode ler. Ao atualizá-la,
    // removemos apenas cópias confirmadas; filas offline continuam no aparelho.
    @Query("DELETE FROM unidade") suspend fun limparUnidadesDoSnapshot()
    @Query("DELETE FROM profissional") suspend fun limparProfissionaisDoSnapshot()
    @Query("DELETE FROM produto WHERE pendente = 0 AND NOT EXISTS (SELECT 1 FROM alteracao_pendente a WHERE a.entidade = 'PRODUTO' AND a.registroId = produto.id)") suspend fun limparProdutosConfirmados()
    @Query("DELETE FROM equipamento WHERE NOT EXISTS (SELECT 1 FROM alteracao_pendente a WHERE a.entidade = 'EQUIPAMENTO' AND a.registroId = equipamento.id)") suspend fun limparEquipamentosDoSnapshot()
    @Query("DELETE FROM local_armazenamento WHERE NOT EXISTS (SELECT 1 FROM alteracao_pendente a WHERE a.entidade = 'LOCAL' AND a.registroId = local_armazenamento.id)") suspend fun limparLocaisDoSnapshot()
    @Query("DELETE FROM documento WHERE NOT EXISTS (SELECT 1 FROM alteracao_pendente a WHERE a.entidade = 'DOCUMENTO' AND a.registroId = documento.id)") suspend fun limparDocumentosDoSnapshot()
    @Query("DELETE FROM compromisso WHERE pendente = 0 AND NOT EXISTS (SELECT 1 FROM alteracao_pendente a WHERE a.entidade = 'COMPROMISSO' AND a.registroId = compromisso.id)") suspend fun limparCompromissosDoSnapshot()

    @Query("SELECT * FROM compromisso WHERE id = :id")
    suspend fun compromissoAgora(id: String): CompromissoEntidade?
    @Query("DELETE FROM insumo WHERE pendente = 0 AND NOT EXISTS (SELECT 1 FROM alteracao_pendente a WHERE a.entidade = 'INSUMO' AND a.registroId = insumo.id)") suspend fun limparInsumosDoSnapshot()
    @Query("DELETE FROM ficha_tecnica WHERE pendente = 0 AND NOT EXISTS (SELECT 1 FROM alteracao_pendente a WHERE a.entidade = 'FICHA_TECNICA' AND a.registroId = ficha_tecnica.id)") suspend fun limparFichasConfirmadas()

    @Query("SELECT * FROM unidade WHERE ativa = 1 ORDER BY nome")
    fun unidades(): Flow<List<UnidadeEntidade>>

    @Query("SELECT * FROM unidade WHERE id = :id")
    suspend fun unidade(id: String): UnidadeEntidade?

    @Query("SELECT * FROM profissional WHERE id = :id")
    suspend fun profissional(id: String): ProfissionalEntidade?

    @Query("SELECT * FROM profissional WHERE ativo = 1 ORDER BY nome")
    fun profissionais(): Flow<List<ProfissionalEntidade>>

    @Query("SELECT * FROM profissional WHERE ativo = 1 ORDER BY nome")
    suspend fun profissionaisAgora(): List<ProfissionalEntidade>

    @Query("SELECT * FROM unidade WHERE ativa = 1 ORDER BY nome")
    suspend fun unidadesAgora(): List<UnidadeEntidade>

    @Query("SELECT * FROM produto WHERE unidadeId = :unidadeId AND ativo = 1 ORDER BY nome")
    fun produtosDaUnidade(unidadeId: String): Flow<List<ProdutoEntidade>>

    @Query("SELECT * FROM produto WHERE id = :id")
    suspend fun produto(id: String): ProdutoEntidade?

    @Query("SELECT * FROM equipamento WHERE unidadeId = :unidadeId AND ativo = 1 ORDER BY nome")
    fun equipamentosDaUnidade(unidadeId: String): Flow<List<EquipamentoEntidade>>

    @Query("SELECT * FROM equipamento WHERE unidadeId = :unidadeId AND ativo = 1 ORDER BY nome")
    suspend fun equipamentosAgora(unidadeId: String): List<EquipamentoEntidade>

    @Query("SELECT * FROM local_armazenamento WHERE unidadeId = :unidadeId ORDER BY nome")
    fun locaisDaUnidade(unidadeId: String): Flow<List<LocalEntidade>>

    @Query("SELECT * FROM roteiro ORDER BY nome")
    fun roteiros(): Flow<List<RoteiroEntidade>>

    @Query("SELECT * FROM roteiro WHERE id = :id")
    suspend fun roteiro(id: String): RoteiroEntidade?

    @Query("SELECT * FROM roteiro ORDER BY nome")
    suspend fun roteirosAgora(): List<RoteiroEntidade>

    @Query("DELETE FROM roteiro WHERE pendente = 0 AND NOT EXISTS (SELECT 1 FROM alteracao_pendente a WHERE a.entidade = 'ROTEIRO' AND a.registroId = roteiro.id)")
    suspend fun limparRoteirosConfirmados()

    @Query("SELECT * FROM equipamento WHERE unidadeId = :unidadeId ORDER BY ativo DESC, nome")
    fun todosEquipamentosDaUnidade(unidadeId: String): Flow<List<EquipamentoEntidade>>

    @Query("SELECT * FROM equipamento WHERE id = :id")
    suspend fun equipamento(id: String): EquipamentoEntidade?

    @Query("DELETE FROM compromisso WHERE id = :id")
    suspend fun apagarCompromisso(id: String)

    @Query("UPDATE insumo SET arquivado = :arquivado, pendente = 1, atualizadoEm = :em WHERE id = :id")
    suspend fun arquivarInsumo(id: String, arquivado: Boolean, em: Instant)

    @Query("UPDATE ficha_tecnica SET arquivado = :arquivado, pendente = 1 WHERE id = :id")
    suspend fun arquivarFicha(id: String, arquivado: Boolean)

    @Query("SELECT * FROM documento WHERE unidadeId = :unidadeId ORDER BY venceEm IS NULL, venceEm")
    fun documentosDaUnidade(unidadeId: String): Flow<List<DocumentoEntidade>>

    @Query("SELECT * FROM documento WHERE unidadeId = :unidadeId")
    suspend fun documentosAgora(unidadeId: String): List<DocumentoEntidade>

    @Query("SELECT * FROM documento WHERE id = :id")
    suspend fun documentoAgora(id: String): DocumentoEntidade?

    @Query(
        """
        SELECT * FROM compromisso
        WHERE profissionalId = :profissionalId AND quando BETWEEN :de AND :ate
        ORDER BY quando
        """
    )
    fun agenda(profissionalId: String, de: LocalDateTime, ate: LocalDateTime): Flow<List<CompromissoEntidade>>

    @Query("UPDATE compromisso SET situacao = :situacao WHERE id = :id")
    suspend fun mudarSituacaoDoCompromisso(id: String, situacao: String)

    /** Compromissos de toda a equipe no período: o Início mostra o que foi delegado. */
    @Query("SELECT * FROM compromisso WHERE quando BETWEEN :de AND :ate ORDER BY quando")
    suspend fun compromissosNoPeriodoAgora(de: LocalDateTime, ate: LocalDateTime): List<CompromissoEntidade>

    @Query("SELECT * FROM ficha_tecnica WHERE unidadeId = :unidadeId ORDER BY nome")
    fun fichasDaUnidade(unidadeId: String): Flow<List<FichaEntidade>>

    @Query("SELECT * FROM ficha_tecnica WHERE id = :id")
    fun ficha(id: String): Flow<FichaEntidade?>

    @Query("SELECT * FROM ficha_tecnica WHERE id = :id")
    suspend fun fichaAgora(id: String): FichaEntidade?

    @Query("SELECT * FROM insumo WHERE unidadeId = :unidadeId")
    fun insumosDaUnidade(unidadeId: String): Flow<List<InsumoEntidade>>

    @Query("SELECT * FROM insumo WHERE unidadeId = :unidadeId AND arquivado = 0")
    fun insumosAtivosDaUnidade(unidadeId: String): Flow<List<InsumoEntidade>>

    @Query("SELECT * FROM insumo WHERE unidadeId = :unidadeId")
    suspend fun insumosAgora(unidadeId: String): List<InsumoEntidade>

    @Query("SELECT * FROM insumo WHERE id = :id")
    suspend fun insumo(id: String): InsumoEntidade?
}

@Dao
interface LoteDao {

    @Query("DELETE FROM lote WHERE pendente = 0 AND NOT EXISTS (SELECT 1 FROM alteracao_pendente a WHERE a.entidade = 'LOTE' AND a.registroId = lote.id)") suspend fun limparLotesConfirmados()
    @Query("DELETE FROM movimento_de_lote WHERE pendente = 0 AND NOT EXISTS (SELECT 1 FROM alteracao_pendente a WHERE a.entidade = 'MOVIMENTO_DE_LOTE' AND a.registroId = movimento_de_lote.id)") suspend fun limparMovimentosConfirmados()

    @Upsert suspend fun salvar(lote: LoteEntidade)
    @Upsert suspend fun salvarTodos(lotes: List<LoteEntidade>)

    @Query("SELECT * FROM lote WHERE id = :id")
    fun observar(id: String): Flow<LoteEntidade?>

    @Query("SELECT * FROM lote WHERE id = :id")
    suspend fun buscar(id: String): LoteEntidade?

    @Query("SELECT * FROM lote WHERE unidadeId = :unidadeId AND baixaEm IS NULL ORDER BY venceEm")
    fun ativosDaUnidade(unidadeId: String): Flow<List<LoteEntidade>>

    @Query("SELECT * FROM lote WHERE unidadeId = :unidadeId AND baixaEm IS NULL ORDER BY venceEm")
    suspend fun ativosAgora(unidadeId: String): List<LoteEntidade>

    @Query("SELECT * FROM lote WHERE unidadeId = :unidadeId ORDER BY criadoEm DESC LIMIT :limite")
    fun recentes(unidadeId: String, limite: Int = 100): Flow<List<LoteEntidade>>

    /** Base da busca local da tela Mais: os lotes mais recentes da unidade. */
    @Query("SELECT * FROM lote WHERE unidadeId = :unidadeId ORDER BY criadoEm DESC LIMIT :limite")
    suspend fun recentesAgora(unidadeId: String, limite: Int): List<LoteEntidade>

    /**
     * Lotes manipulados dentro de um período — a base do relatório de perdas.
     *
     * O recorte é por manipulação e não por baixa: a perda pertence ao mês em
     * que o alimento foi produzido, senão um lote produzido em março e
     * descartado em abril tornaria abril pior do que foi.
     */
    @Query(
        """
        SELECT * FROM lote
        WHERE unidadeId = :unidadeId AND manipuladoEm BETWEEN :de AND :ate
        ORDER BY manipuladoEm DESC
        """
    )
    fun doPeriodo(unidadeId: String, de: LocalDateTime, ate: LocalDateTime): Flow<List<LoteEntidade>>

    @Query(
        """
        SELECT * FROM lote
        WHERE unidadeId = :unidadeId AND manipuladoEm BETWEEN :de AND :ate
        """
    )
    suspend fun doPeriodoAgora(unidadeId: String, de: LocalDateTime, ate: LocalDateTime): List<LoteEntidade>

    /** Baixas acontecidas no recorte, mesmo quando o lote foi manipulado antes dele. */
    @Query(
        """
        SELECT * FROM lote
        WHERE unidadeId = :unidadeId AND baixaEm BETWEEN :de AND :ate
        ORDER BY baixaEm
        """
    )
    suspend fun baixadosNoPeriodo(unidadeId: String, de: Instant, ate: Instant): List<LoteEntidade>

    @Query("SELECT * FROM lote WHERE id IN (:ids)")
    suspend fun porIds(ids: List<String>): List<LoteEntidade>

    /** Lotes ativos de toda a carteira: base do alerta escalonado em segundo plano. */
    @Query("SELECT * FROM lote WHERE baixaEm IS NULL")
    suspend fun todosAtivos(): List<LoteEntidade>

    @Query("SELECT codigo FROM lote WHERE unidadeId = :unidadeId AND manipuladoEm BETWEEN :de AND :ate")
    suspend fun codigosDoDia(unidadeId: String, de: LocalDateTime, ate: LocalDateTime): List<String>

    /** Exclusão local de lançamento errado; a fila leva a exclusão lógica ao servidor. */
    @Query("DELETE FROM lote WHERE id = :id")
    suspend fun apagar(id: String)

    @Query("DELETE FROM movimento_de_lote WHERE loteId = :loteId")
    suspend fun apagarMovimentos(loteId: String)

    @Query("UPDATE lote SET alertasEnviados = :degraus WHERE id = :id")
    suspend fun marcarAlertas(id: String, degraus: List<String>)

    @Query("UPDATE lote SET etiquetasImpressas = etiquetasImpressas + :quantidade WHERE id = :id")
    suspend fun somarEtiquetasImpressas(id: String, quantidade: Int)

    @Upsert suspend fun salvarMovimento(movimento: MovimentoEntidade)

    @Query("SELECT * FROM movimento_de_lote WHERE loteId = :loteId ORDER BY em")
    fun movimentos(loteId: String): Flow<List<MovimentoEntidade>>

    /** Eventos da unidade no intervalo, sem trazer o histórico integral dos lotes. */
    @Query(
        """
        SELECT movimento_de_lote.* FROM movimento_de_lote
        INNER JOIN lote ON lote.id = movimento_de_lote.loteId
        WHERE lote.unidadeId = :unidadeId AND movimento_de_lote.em BETWEEN :de AND :ate
        ORDER BY movimento_de_lote.em
        """
    )
    suspend fun movimentosDaUnidadeNoPeriodo(
        unidadeId: String,
        de: Instant,
        ate: Instant
    ): List<MovimentoEntidade>
}

@Dao
interface TemperaturaDao {

    @Query("DELETE FROM medicao WHERE pendente = 0 AND NOT EXISTS (SELECT 1 FROM alteracao_pendente a WHERE a.entidade = 'MEDICAO' AND a.registroId = medicao.id)") suspend fun limparMedicoesConfirmadas()
    @Query("DELETE FROM resfriamento WHERE pendente = 0 AND NOT EXISTS (SELECT 1 FROM alteracao_pendente a WHERE a.entidade = 'RESFRIAMENTO' AND a.registroId = resfriamento.id)") suspend fun limparResfriamentosConfirmados()

    @Query("SELECT * FROM medicao WHERE id = :id")
    suspend fun medicaoAgora(id: String): MedicaoEntidade?

    @Upsert suspend fun salvar(medicao: MedicaoEntidade)

    @Query("DELETE FROM medicao WHERE id = :id")
    suspend fun apagarMedicao(id: String)
    @Upsert suspend fun salvarTodas(medicoes: List<MedicaoEntidade>)

    @Query("SELECT * FROM medicao WHERE unidadeId = :unidadeId AND em BETWEEN :de AND :ate ORDER BY em DESC")
    fun doPeriodo(unidadeId: String, de: Instant, ate: Instant): Flow<List<MedicaoEntidade>>

    @Query("SELECT * FROM medicao WHERE unidadeId = :unidadeId AND em BETWEEN :de AND :ate")
    suspend fun doPeriodoAgora(unidadeId: String, de: Instant, ate: Instant): List<MedicaoEntidade>

    @Query("SELECT * FROM medicao WHERE equipamentoId = :equipamentoId ORDER BY em DESC LIMIT :limite")
    fun doEquipamento(equipamentoId: String, limite: Int = 60): Flow<List<MedicaoEntidade>>

    @Query("UPDATE medicao SET acaoCorretiva = :descricao, acaoCorretivaEm = :em, pendente = 1 WHERE id = :id")
    suspend fun registrarAcaoCorretiva(id: String, descricao: String, em: Instant)

    @Upsert suspend fun salvarResfriamento(resfriamento: ResfriamentoEntidade)

    @Query("SELECT * FROM resfriamento WHERE unidadeId = :unidadeId AND concluidoEm IS NULL ORDER BY iniciadoEm")
    fun resfriamentosAtivos(unidadeId: String): Flow<List<ResfriamentoEntidade>>

    @Query("SELECT * FROM resfriamento WHERE concluidoEm IS NULL")
    suspend fun todosResfriamentosAtivos(): List<ResfriamentoEntidade>

    @Query("SELECT * FROM resfriamento WHERE id = :id")
    fun resfriamento(id: String): Flow<ResfriamentoEntidade?>

    @Query("SELECT * FROM resfriamento WHERE id = :id")
    suspend fun resfriamentoAgora(id: String): ResfriamentoEntidade?

    @Query(
        """
        SELECT * FROM resfriamento
        WHERE unidadeId = :unidadeId AND iniciadoEm BETWEEN :de AND :ate
        ORDER BY iniciadoEm
        """
    )
    suspend fun doDossie(unidadeId: String, de: Instant, ate: Instant): List<ResfriamentoEntidade>
}

@Dao
interface VisitaDao {
    @androidx.room.Insert
    suspend fun arquivarRelatorio(relatorio: RelatorioArquivadoEntidade)

    @Query("SELECT * FROM relatorio_arquivado WHERE visitaId = :visitaId")
    suspend fun relatorioArquivado(visitaId: String): RelatorioArquivadoEntidade?

    @Query("DELETE FROM visita WHERE pendente = 0 AND NOT EXISTS (SELECT 1 FROM alteracao_pendente a WHERE a.entidade = 'VISITA' AND a.registroId = visita.id)") suspend fun limparVisitasConfirmadas()
    @Query("DELETE FROM resposta_de_visita WHERE pendente = 0 AND NOT EXISTS (SELECT 1 FROM alteracao_pendente a WHERE a.entidade = 'RESPOSTA_DE_VISITA' AND a.registroId = resposta_de_visita.itemId)") suspend fun limparRespostasConfirmadas()
    @Query("DELETE FROM nao_conformidade WHERE pendente = 0 AND NOT EXISTS (SELECT 1 FROM alteracao_pendente a WHERE a.entidade = 'NAO_CONFORMIDADE' AND a.registroId = nao_conformidade.id)") suspend fun limparNaoConformidadesConfirmadas()

    @Upsert suspend fun salvar(visita: VisitaEntidade)
    @Upsert suspend fun salvarResposta(resposta: RespostaEntidade)
    @Upsert suspend fun salvarRespostas(respostas: List<RespostaEntidade>)
    @Upsert suspend fun salvarNaoConformidade(naoConformidade: NaoConformidadeEntidade)

    @Query("SELECT * FROM visita WHERE id = :id")
    fun observar(id: String): Flow<VisitaEntidade?>

    @Query("SELECT * FROM visita WHERE id = :id")
    suspend fun buscar(id: String): VisitaEntidade?

    @Query(
        """
        SELECT * FROM visita
        WHERE unidadeId = :unidadeId
        ORDER BY iniciadaEm DESC
        LIMIT :limite
        """
    )
    fun daUnidade(unidadeId: String, limite: Int = 20): Flow<List<VisitaEntidade>>

    @Query("SELECT * FROM visita WHERE situacao IN ('RASCUNHO', 'EM_ANDAMENTO') ORDER BY iniciadaEm DESC")
    fun emAndamento(): Flow<List<VisitaEntidade>>

    @Query("SELECT * FROM visita WHERE situacao IN ('RASCUNHO', 'EM_ANDAMENTO') ORDER BY iniciadaEm DESC")
    suspend fun emAndamentoAgora(): List<VisitaEntidade>

    /** Visitas que a profissional encerrou no período: a linha «feita» do dia. */
    @Query("SELECT * FROM visita WHERE donoId = :donoId AND encerradaEm BETWEEN :de AND :ate ORDER BY encerradaEm")
    suspend fun encerradasDoDono(donoId: String, de: Instant, ate: Instant): List<VisitaEntidade>

    @Query(
        """
        SELECT * FROM visita
        WHERE unidadeId = :unidadeId AND encerradaEm IS NOT NULL
        ORDER BY encerradaEm DESC LIMIT 1
        """
    )
    suspend fun ultimaEncerrada(unidadeId: String): VisitaEntidade?

    /** Encerradas da unidade, da mais recente para a mais antiga. */
    @Query(
        """
        SELECT * FROM visita
        WHERE unidadeId = :unidadeId AND encerradaEm IS NOT NULL
        ORDER BY encerradaEm DESC LIMIT :limite
        """
    )
    suspend fun encerradasAgora(unidadeId: String, limite: Int = 6): List<VisitaEntidade>

    @Query(
        """
        SELECT * FROM visita
        WHERE unidadeId = :unidadeId AND encerradaEm BETWEEN :de AND :ate
        ORDER BY encerradaEm DESC
        """
    )
    suspend fun encerradasNoPeriodo(unidadeId: String, de: Instant, ate: Instant): List<VisitaEntidade>

    @Query("SELECT * FROM resposta_de_visita WHERE visitaId = :visitaId")
    fun respostas(visitaId: String): Flow<List<RespostaEntidade>>

    @Query("SELECT * FROM resposta_de_visita WHERE visitaId = :visitaId")
    suspend fun respostasAgora(visitaId: String): List<RespostaEntidade>

    @Query("SELECT * FROM resposta_de_visita WHERE visitaId IN (:visitaIds) ORDER BY respondidoEm")
    suspend fun respostasDasVisitas(visitaIds: List<String>): List<RespostaEntidade>

    @Query("SELECT * FROM nao_conformidade WHERE visitaId = :visitaId ORDER BY abertaEm")
    fun naoConformidades(visitaId: String): Flow<List<NaoConformidadeEntidade>>

    @Query("SELECT * FROM nao_conformidade WHERE visitaId = :visitaId")
    suspend fun naoConformidadesAgora(visitaId: String): List<NaoConformidadeEntidade>

    @Query("SELECT * FROM nao_conformidade WHERE visitaId IN (:visitaIds) ORDER BY abertaEm")
    suspend fun naoConformidadesDasVisitas(visitaIds: List<String>): List<NaoConformidadeEntidade>

    @Query("SELECT * FROM nao_conformidade WHERE unidadeId = :unidadeId AND fechadaEm IS NULL ORDER BY prazo")
    fun abertasDaUnidade(unidadeId: String): Flow<List<NaoConformidadeEntidade>>

    @Query("SELECT * FROM nao_conformidade WHERE unidadeId = :unidadeId ORDER BY (fechadaEm IS NOT NULL), prazo, abertaEm DESC")
    fun todasDaUnidade(unidadeId: String): Flow<List<NaoConformidadeEntidade>>

    @Query("SELECT * FROM nao_conformidade WHERE id = :id")
    suspend fun naoConformidade(id: String): NaoConformidadeEntidade?

    @Query("DELETE FROM nao_conformidade WHERE id = :id")
    suspend fun apagarNaoConformidade(id: String)

    @Query("SELECT * FROM nao_conformidade WHERE unidadeId = :unidadeId AND fechadaEm IS NULL")
    suspend fun abertasAgora(unidadeId: String): List<NaoConformidadeEntidade>

    /** Abertas de toda a carteira, para contar ações por unidade. */
    @Query("SELECT * FROM nao_conformidade WHERE fechadaEm IS NULL")
    suspend fun todasAbertasAgora(): List<NaoConformidadeEntidade>

    @Query(
        """
        SELECT * FROM nao_conformidade
        WHERE unidadeId = :unidadeId
          AND (abertaEm BETWEEN :de AND :ate OR fechadaEm BETWEEN :de AND :ate OR fechadaEm IS NULL)
        ORDER BY abertaEm
        """
    )
    suspend fun doDossie(unidadeId: String, de: Instant, ate: Instant): List<NaoConformidadeEntidade>

    @Query("""
        UPDATE nao_conformidade SET responsavel = :responsavel, prazo = :prazo,
            acaoCorretiva = :acao, situacaoAcao = 'EM_ANDAMENTO',
            porQue = :porQue, onde = :onde, como = :como, custoEstimadoCentavos = :custoEstimadoCentavos,
            versaoNoServidor = CASE WHEN versaoNoServidor IS NULL THEN NULL ELSE versaoNoServidor + 1 END,
            pendente = 1 WHERE id = :id AND unidadeId = :unidadeId AND fechadaEm IS NULL
            AND (situacaoAcao IS NULL OR situacaoAcao = 'PENDENTE')
    """)
    suspend fun atribuirAcao(
        id: String, unidadeId: String, acao: String, responsavel: String, prazo: LocalDate,
        porQue: String? = null, onde: String? = null, como: String? = null, custoEstimadoCentavos: Long? = null
    ): Int

    @Query("""
        UPDATE nao_conformidade SET execucaoDescricao = :descricao, execucaoEm = :em,
            situacaoAcao = 'EM_VERIFICACAO',
            versaoNoServidor = CASE WHEN versaoNoServidor IS NULL THEN NULL ELSE versaoNoServidor + 1 END,
            pendente = 1
        WHERE id = :id AND unidadeId = :unidadeId AND fechadaEm IS NULL AND situacaoAcao = 'EM_ANDAMENTO'
    """)
    suspend fun registrarExecucao(id: String, unidadeId: String, descricao: String, em: Instant): Int

    @Query("""
        UPDATE nao_conformidade SET resultadoEficacia = :resultado,
            verificacaoDescricao = :descricao, verificacaoEm = :em,
            situacaoAcao = :situacao, fechadaEm = :fechadaEm,
            versaoNoServidor = CASE WHEN versaoNoServidor IS NULL THEN NULL ELSE versaoNoServidor + 1 END,
            pendente = 1
        WHERE id = :id AND unidadeId = :unidadeId AND fechadaEm IS NULL AND situacaoAcao = 'EM_VERIFICACAO'
    """)
    suspend fun verificarAcao(id: String, unidadeId: String, resultado: String, descricao: String,
        em: Instant, situacao: String, fechadaEm: Instant?): Int

    /**
     * Encerramento em uma transação só.
     *
     * A assinatura, a situação e o horário precisam entrar juntos: um
     * encerramento pela metade, com assinatura gravada e situação ainda aberta,
     * produziria um relatório assinado que o aplicativo continua deixando editar.
     */
    @Transaction
    suspend fun encerrar(
        visita: VisitaEntidade,
        respostas: List<RespostaEntidade>,
        naoConformidades: List<NaoConformidadeEntidade>
    ) {
        salvarRespostas(respostas)
        naoConformidades.forEach { salvarNaoConformidade(it) }
        salvar(visita)
    }
}

@Dao
interface AnexoDao {
    @Upsert suspend fun salvar(anexo: AnexoEntidade)

    @Query("SELECT * FROM anexo WHERE id = :id")
    suspend fun buscarUm(id: String): AnexoEntidade?

    @Query("SELECT * FROM anexo")
    fun observarTodos(): Flow<List<AnexoEntidade>>

    @Query("SELECT * FROM anexo WHERE enviado = 1")
    suspend fun enviados(): List<AnexoEntidade>

    @Query("SELECT * FROM anexo WHERE id IN (:ids)")
    suspend fun buscar(ids: List<String>): List<AnexoEntidade>

    @Query("SELECT * FROM anexo WHERE enviado = 0 ORDER BY capturadoEm LIMIT :limite")
    suspend fun naoEnviados(limite: Int = 20): List<AnexoEntidade>

    @Query("UPDATE anexo SET enviado = 1, urlRemota = :url, sha256 = :hash WHERE id = :id")
    suspend fun marcarEnviado(id: String, url: String, hash: String)
}

@Dao
interface ImpressaoDao {

    @Upsert suspend fun salvarImpressora(impressora: ImpressoraEntidade)

    @Query("SELECT * FROM impressora ORDER BY padrao DESC, ultimoUsoEm DESC")
    fun impressoras(): Flow<List<ImpressoraEntidade>>

    @Query("SELECT * FROM impressora ORDER BY padrao DESC, ultimoUsoEm DESC LIMIT 1")
    suspend fun impressoraPadrao(): ImpressoraEntidade?

    @Query("UPDATE impressora SET padrao = (endereco = :endereco)")
    suspend fun definirPadrao(endereco: String)

    @Upsert suspend fun salvarTrabalho(trabalho: TrabalhoDeImpressaoEntidade)
    @Upsert suspend fun salvarItens(itens: List<ItemDeImpressaoEntidade>)
    @Transaction
    suspend fun salvarFila(trabalho: TrabalhoDeImpressaoEntidade, itens: List<ItemDeImpressaoEntidade>) {
        salvarTrabalho(trabalho)
        salvarItens(itens)
    }
    @Update suspend fun atualizarItem(item: ItemDeImpressaoEntidade)

    @Query("SELECT * FROM trabalho_de_impressao WHERE id = :id")
    fun trabalho(id: String): Flow<TrabalhoDeImpressaoEntidade?>

    @Query("SELECT * FROM trabalho_de_impressao WHERE id = :id")
    suspend fun trabalhoAgora(id: String): TrabalhoDeImpressaoEntidade?

    @Query("SELECT * FROM trabalho_de_impressao WHERE concluidoEm IS NULL ORDER BY criadoEm DESC")
    fun trabalhosAbertos(): Flow<List<TrabalhoDeImpressaoEntidade>>

    @Query("SELECT * FROM item_de_impressao WHERE trabalhoId = :trabalhoId ORDER BY ordem")
    fun itens(trabalhoId: String): Flow<List<ItemDeImpressaoEntidade>>

    @Query("SELECT * FROM item_de_impressao WHERE trabalhoId = :trabalhoId ORDER BY ordem")
    suspend fun itensAgora(trabalhoId: String): List<ItemDeImpressaoEntidade>

    @Query("UPDATE trabalho_de_impressao SET pausado = :pausado WHERE id = :id")
    suspend fun pausar(id: String, pausado: Boolean)

    @Query("UPDATE trabalho_de_impressao SET concluidoEm = :em WHERE id = :id")
    suspend fun concluir(id: String, em: Instant)
}

@Dao
interface SincronizacaoDao {

    @Upsert suspend fun salvarVersao(versao: VersaoDeRegistroEntidade)

    @Query("SELECT versao FROM versao_de_registro WHERE entidade = :entidade AND registroId = :registroId")
    suspend fun versaoConfirmada(entidade: String, registroId: String): Long?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun enfileirar(alteracao: AlteracaoPendenteEntidade)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun enfileirarTodas(alteracoes: List<AlteracaoPendenteEntidade>)

    @Query("SELECT * FROM alteracao_pendente ORDER BY criadaEm")
    suspend fun pendentes(): List<AlteracaoPendenteEntidade>

    @Query("SELECT * FROM alteracao_pendente ORDER BY criadaEm")
    fun observarPendentes(): Flow<List<AlteracaoPendenteEntidade>>

    @Query("SELECT COUNT(*) FROM alteracao_pendente")
    fun contarPendentes(): Flow<Int>

    @Query("DELETE FROM alteracao_pendente WHERE id IN (:ids)")
    suspend fun remover(ids: List<String>)

    @Query(
        """
        UPDATE alteracao_pendente
        SET tentativas = tentativas + 1, ultimaTentativaEm = :em, ultimoErro = :erro
        WHERE id IN (:ids)
        """
    )
    suspend fun registrarFalha(ids: List<String>, em: Instant, erro: String)

    /** A trilha só recebe inserção — não há atualização nem exclusão por desenho. */
    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun registrarNaTrilha(evento: EventoDeTrilhaEntidade)

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun registrarNaTrilha(eventos: List<EventoDeTrilhaEntidade>)

    @Query(
        """
        SELECT * FROM evento_de_trilha
        WHERE unidadeId = :unidadeId AND registradoEm BETWEEN :de AND :ate
        ORDER BY registradoEm
        """
    )
    fun trilhaDaUnidade(unidadeId: String, de: Instant, ate: Instant): Flow<List<EventoDeTrilhaEntidade>>

    @Query(
        """
        SELECT * FROM evento_de_trilha
        WHERE unidadeId = :unidadeId AND registradoEm BETWEEN :de AND :ate
        ORDER BY registradoEm
        """
    )
    suspend fun trilhaDaUnidadeAgora(unidadeId: String, de: Instant, ate: Instant): List<EventoDeTrilhaEntidade>

    @Query("SELECT * FROM evento_de_trilha WHERE registroId = :registroId ORDER BY registradoEm")
    fun trilhaDoRegistro(registroId: String): Flow<List<EventoDeTrilhaEntidade>>

    @Query("SELECT * FROM evento_de_trilha WHERE pendente = 1 AND autorId = :autorId ORDER BY registradoEm LIMIT :limite")
    suspend fun trilhaNaoEnviada(autorId: String, limite: Int = 200): List<EventoDeTrilhaEntidade>

    @Query("UPDATE evento_de_trilha SET pendente = 0 WHERE id IN (:ids)")
    suspend fun marcarTrilhaEnviada(ids: List<String>)

    @Upsert suspend fun salvarFaixa(faixa: FaixaDeSequencialEntidade)

    @Query("SELECT * FROM faixa_de_sequencial WHERE unidadeId = :unidadeId AND data = :data")
    suspend fun faixa(unidadeId: String, data: LocalDate): FaixaDeSequencialEntidade?

    @Query("SELECT * FROM faixa_de_sequencial WHERE unidadeId = :unidadeId")
    suspend fun faixasDaUnidade(unidadeId: String): List<FaixaDeSequencialEntidade>
}

package br.com.saniflow.dados.repositorio

import androidx.room.withTransaction
import br.com.saniflow.dados.local.BancoLocal
import br.com.saniflow.dados.rede.unidadeDoLoteNoContrato

import br.com.saniflow.core.etiqueta.EtiquetaDeManipulado
import br.com.saniflow.core.etiqueta.NormasDaEtiqueta
import br.com.saniflow.core.lote.FaixaDeSequencial
import br.com.saniflow.core.lote.GeradorDeLote
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Lote
import br.com.saniflow.core.modelo.MovimentoDeLote
import br.com.saniflow.core.modelo.TipoDeMovimento
import br.com.saniflow.core.modelo.BaixaDeLote
import br.com.saniflow.core.sync.AcaoDeTrilha
import br.com.saniflow.core.sync.Entidade
import br.com.saniflow.core.sync.TipoDeAlteracao
import br.com.saniflow.core.validade.CalculadoraDeValidade
import br.com.saniflow.core.validade.DegrauDeAlerta
import br.com.saniflow.core.validade.MotivoDeBaixa
import br.com.saniflow.core.validade.ResumoDeValidades
import br.com.saniflow.core.validade.SituacaoDeValidade
import br.com.saniflow.core.validade.ValidadeCalculada
import br.com.saniflow.dados.local.CadastroDao
import br.com.saniflow.dados.local.FaixaDeSequencialEntidade
import br.com.saniflow.dados.local.JsonDoAplicativo
import br.com.saniflow.dados.local.LoteDao
import br.com.saniflow.dados.local.SincronizacaoDao
import br.com.saniflow.dados.local.degrausJaEnviados
import br.com.saniflow.dados.local.paraDominio
import br.com.saniflow.dados.local.paraEntidade
import br.com.saniflow.dados.local.RegraJson
import br.com.saniflow.dados.local.paraJson
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime

/**
 * Etiquetagem, controle de validade e rastreio.
 *
 * A criação consome uma faixa aprovada guardada no banco local. Sem faixa,
 * reserva códigos pela API antes de iniciar a transação de criação. Os códigos
 * restantes da faixa permitem etiquetar mesmo na câmara fria sem sinal.
 */
class RepositorioDeLotes(
    private val banco: BancoLocal,
    private val loteDao: LoteDao,
    private val cadastroDao: CadastroDao,
    private val sincronizacaoDao: SincronizacaoDao,
    private val auditoria: Auditoria,
    private val permissaoDeEscrita: PermissaoDeEscrita,
    private val emDemonstracao: suspend () -> Boolean,
    private val prepararFaixa: suspend (String, LocalDate) -> Unit
) {

    @Serializable
    internal data class LoteParaEnvio(
        val id: String,
        val unidadeId: String,
        val produtoId: String,
        val nomeDoProduto: String,
        val codigo: String,
        val reservaId: String?,
        val manipuladoEmIso: String,
        val venceEmIso: String,
        val conservacao: String,
        val quantidade: Double,
        val unidadeDeMedida: String,
        val localId: String?,
        val regra: RegraJson?,
        val regraSugerida: Boolean,
        val autorId: String,
        val autorNome: String,
        val criadoEmMillis: Long,
        val baixaMotivo: String?,
        val baixaQuantidade: Double?,
        val baixaObservacao: String?,
        val baixaCustoEstimado: Long?,
        val baixaEmMillis: Long?,
        val baixaAutorId: String?,
        val baixaAutorNome: String?
    )

    fun ativosDaUnidade(unidadeId: Id): Flow<List<Lote>> =
        loteDao.ativosDaUnidade(unidadeId.valor).map { linhas -> linhas.map { it.paraDominio() } }

    fun recentes(unidadeId: Id): Flow<List<Lote>> =
        loteDao.recentes(unidadeId.valor).map { linhas -> linhas.map { it.paraDominio() } }

    fun observar(loteId: Id): Flow<Lote?> =
        loteDao.observar(loteId.valor).map { it?.paraDominio() }

    fun movimentos(loteId: Id): Flow<List<MovimentoDeLote>> =
        loteDao.movimentos(loteId.valor).map { linhas -> linhas.map { it.paraDominio() } }

    suspend fun buscar(loteId: Id): Lote? = loteDao.buscar(loteId.valor)?.paraDominio()

    /**
     * Relatório de perdas do período.
     *
     * O site chama isto de "a perda por vencimento praticamente parou", e é o
     * argumento comercial mais forte do produto. Argumento comercial sem número
     * é promessa: a conta sai daqui, dos lotes efetivamente baixados, e o custo
     * fica em branco quando o produto não tem ficha em vez de ser estimado no
     * chute.
     */
    fun relatorioDePerdas(
        unidadeId: Id,
        de: LocalDate,
        ate: LocalDate
    ): Flow<br.com.saniflow.core.relatorio.RelatorioDePerdas> =
        loteDao.doPeriodo(unidadeId.valor, de.atStartOfDay(), ate.atTime(LocalTime.MAX))
            .map { linhas ->
                br.com.saniflow.core.relatorio.RelatorioDePerdas.de(
                    lotes = linhas.map { it.paraDominio() },
                    periodo = "%02d/%02d a %02d/%02d".format(
                        de.dayOfMonth, de.monthValue, ate.dayOfMonth, ate.monthValue
                    )
                )
            }

    /** Semáforo da unidade, calculado do banco local. */
    fun resumoDeValidades(unidadeId: Id, agora: () -> LocalDateTime = LocalDateTime::now): Flow<ResumoDeValidades> =
        ativosDaUnidade(unidadeId).map { lotes ->
            ResumoDeValidades.de(lotes.map { it.validade.venceEm }, agora())
        }

    /**
     * Calcula a validade de um produto sem gravar nada.
     *
     * A tela de nova etiqueta mostra a validade enquanto a pessoa escolhe a
     * conservação, antes de qualquer confirmação — é o que dá à cozinha a chance
     * de perceber que a regra cadastrada está errada antes de imprimir quarenta
     * etiquetas erradas.
     */
    suspend fun previsaoDeValidade(
        produtoId: Id,
        conservacao: Conservacao,
        manipuladoEm: LocalDateTime
    ): ValidadeCalculada {
        val produto = cadastroDao.produto(produtoId.valor)?.paraDominio()
        return CalculadoraDeValidade.calcular(
            manipuladoEm = manipuladoEm,
            conservacao = conservacao,
            regraDoProduto = produto?.regraPara(conservacao)
        )
    }

    /**
     * Cria o lote e devolve a etiqueta pronta para impressão.
     *
     * O código de lote sai da faixa reservada para este aparelho no dia. Quando a
     * faixa acaba, uma nova reserva exige conexão. A demonstração usa uma faixa
     * local e respeita o mesmo limite de 999 códigos por dia.
     */
    suspend fun etiquetar(
        unidadeId: Id,
        produtoId: Id,
        nomeDoProduto: String,
        conservacao: Conservacao,
        manipuladoEm: LocalDateTime,
        quantidade: Double,
        unidadeDeMedida: String,
        localId: Id?,
        nomeDoLocal: String?,
        autoria: Autoria,
        nomeDaUnidade: String
    ): Pair<Lote, EtiquetaDeManipulado> {
        permissaoDeEscrita.exigirAutoria(autoria.profissionalId)
        permissaoDeEscrita.exigirModulo(unidadeId, "validades")
        val demo = emDemonstracao()
        if (!demo && !banco.inTransaction()) prepararFaixa(unidadeId.valor, manipuladoEm.toLocalDate())
        return banco.withTransaction {
        permissaoDeEscrita.exigirAutoria(autoria.profissionalId)
        permissaoDeEscrita.exigirModulo(unidadeId, "validades")
        require(quantidade.isFinite() && quantidade > 0) { "Informe uma quantidade maior que zero." }
        val produto = requireNotNull(cadastroDao.produto(produtoId.valor)) { "Produto não encontrado. Atualize o catálogo." }
        require(produto.ativo && produto.unidadeId == unidadeId.valor) { "Escolha um produto ativo desta unidade." }
        require(conservacao in produto.paraDominio().conservacoesDisponiveis) { "A conservação não está disponível para este produto." }
        val validade = previsaoDeValidade(produtoId, conservacao, manipuladoEm)
        val (codigo, reservaId) = proximoCodigo(unidadeId, manipuladoEm.toLocalDate(), demo)

        val lote = Lote(
            unidadeId = unidadeId,
            produtoId = produtoId,
            nomeDoProduto = nomeDoProduto,
            codigo = codigo,
            validade = validade,
            quantidade = quantidade,
            unidadeDeMedida = unidadeDeMedida,
            localId = localId,
            nomeDoLocal = nomeDoLocal,
            autoria = autoria
        )

        loteDao.salvar(lote.paraEntidade().copy(reservaId = reservaId,
            timeZone = sincronizacaoDao.faixa(unidadeId.valor, manipuladoEm.toLocalDate())?.timeZone))
        auditoria.registrar(
            entidade = Entidade.LOTE,
            registroId = lote.id,
            tipo = TipoDeAlteracao.CRIACAO,
            acao = AcaoDeTrilha.CRIACAO,
            descricao = "Lote registrado · ${lote.codigo}",
            corpo = JsonDoAplicativo.encodeToString(paraEnvio(lote, reservaId)),
            autoria = autoria,
            unidadeId = unidadeId,
            valorNovo = lote.codigo
        )
        registrarMovimento(lote.id, TipoDeMovimento.ETIQUETA_EMITIDA,
            detalhe = "${lote.codigo} · ${lote.nomeDoProduto}", autoria = autoria)

        lote to EtiquetaDeManipulado.de(
            lote, nomeDaUnidade, autoria, normasDaUnidade(unidadeId)
        )
        }
    }

    /**
     * As normas do rodapé desta unidade.
     *
     * A federal vale em todo o país; a estadual é da vigilância do estado, e por
     * isso vem da UF cadastrada — não do padrão do modelo. Uma etiqueta que cita
     * norma de outro estado cita norma que não se aplica, num documento que
     * existe para sustentar autuação.
     */
    suspend fun normasDaUnidade(unidadeId: Id): String =
        NormasDaEtiqueta.para(cadastroDao.unidade(unidadeId.valor)?.paraDominio()?.uf)

    /**
     * Baixa do lote — sempre com motivo.
     *
     * Sem motivo obrigatório o relatório de perdas vira uma coluna de números sem
     * causa, e é a causa que faz a cozinha mudar de comportamento.
     */
    suspend fun darBaixa(
        loteId: Id,
        motivo: MotivoDeBaixa,
        quantidade: Double,
        observacao: String?,
        custoEstimado: Long?,
        autoria: Autoria
    ) = banco.withTransaction {
        permissaoDeEscrita.exigirAutoria(autoria.profissionalId)
        val entidade = loteDao.buscar(loteId.valor) ?: return@withTransaction
        val lote = entidade.paraDominio()
        permissaoDeEscrita.exigirModulo(lote.unidadeId, "validades")
        if (!lote.ativo) return@withTransaction
        require(quantidade.isFinite() && quantidade > 0 && quantidade <= lote.quantidade) { "Informe uma quantidade válida para a baixa." }
        require(custoEstimado == null || custoEstimado >= 0) { "O custo da baixa não pode ser negativo." }
        require(observacao == null || observacao.length <= 2000) { "A observação aceita até 2.000 caracteres." }

        val comBaixa = lote.copy(
            baixa = BaixaDeLote(
                motivo = motivo,
                quantidade = quantidade,
                observacao = observacao,
                autoria = autoria,
                custoEstimado = custoEstimado
            )
        )
        loteDao.salvar(comBaixa.paraEntidade().copy(alertasEnviados = entidade.alertasEnviados, reservaId = entidade.reservaId, timeZone = entidade.timeZone))
        registrarMovimento(loteId, TipoDeMovimento.BAIXA, motivo.rotulo, autoria)

        auditoria.registrar(
            entidade = Entidade.LOTE,
            registroId = loteId,
            tipo = TipoDeAlteracao.ATUALIZACAO,
            acao = AcaoDeTrilha.BAIXA,
            descricao = "Baixa · ${lote.nomeDoProduto} · ${motivo.rotulo}",
            corpo = JsonDoAplicativo.encodeToString(BaixaParaEnvio(lote.unidadeId.valor, motivo.name,
                quantidade, observacao, custoEstimado, autoria.em.toEpochMilli(), autoria.profissionalId.valor, autoria.nome)),
            autoria = autoria,
            unidadeId = lote.unidadeId,
            valorAnterior = "ativo",
            valorNovo = motivo.name
        )
    }

    @Serializable
    private data class BaixaParaEnvio(
        val unidadeId: String,
        val baixaMotivo: String,
        val baixaQuantidade: Double,
        val baixaObservacao: String?,
        val baixaCustoEstimado: Long?,
        val baixaEmMillis: Long,
        val baixaAutorId: String,
        val baixaAutorNome: String
    )

    suspend fun registrarMovimento(
        loteId: Id,
        tipo: TipoDeMovimento,
        detalhe: String?,
        autoria: Autoria,
        temperatura: Double? = null
    ) = banco.withTransaction {
        permissaoDeEscrita.exigirAutoria(autoria.profissionalId)
        val lote = requireNotNull(loteDao.buscar(loteId.valor)) { "Lote indisponível nesta conta." }
        permissaoDeEscrita.exigirModulo(Id(lote.unidadeId), "validades")
        require(temperatura == null || temperatura.isFinite() && temperatura in -100.0..300.0)
        require(detalhe == null || detalhe.length <= 2000)
        val movimento = MovimentoDeLote(
            loteId = loteId,
            tipo = tipo,
            detalhe = detalhe,
            temperatura = temperatura,
            autoria = autoria
        )
        loteDao.salvarMovimento(movimento.paraEntidade())
        auditoria.registrar(Entidade.MOVIMENTO_DE_LOTE, movimento.id, TipoDeAlteracao.CRIACAO,
            AcaoDeTrilha.CRIACAO, "Movimento do lote · ${tipo.rotulo}",
            JsonDoAplicativo.encodeToString(MovimentoParaEnvio(movimento.id.valor, loteId.valor, lote.unidadeId,
                tipo.name, detalhe, temperatura, autoria.profissionalId.valor, autoria.nome,
                autoria.em.toEpochMilli(), autoria.onde?.latitude, autoria.onde?.longitude)), autoria, Id(lote.unidadeId))
    }

    @Serializable
    private data class MovimentoParaEnvio(val id: String, val loteId: String, val unidadeId: String,
        val tipo: String, val detalhe: String?, val temperatura: Double?, val autorId: String, val autorNome: String,
        val emMillis: Long, val latitude: Double?, val longitude: Double?)

    suspend fun contarEtiquetasImpressas(loteId: Id, quantidade: Int, autoria: Autoria) = banco.withTransaction {
        permissaoDeEscrita.exigirAutoria(autoria.profissionalId)
        val lote = requireNotNull(loteDao.buscar(loteId.valor))
        permissaoDeEscrita.exigirModulo(Id(lote.unidadeId), "validades")
        require(quantidade in 1..10000)
        loteDao.somarEtiquetasImpressas(loteId.valor, quantidade)
        auditoria.apenasTrilha(
            entidade = Entidade.LOTE,
            registroId = loteId,
            acao = AcaoDeTrilha.IMPRESSAO,
            descricao = "$quantidade etiqueta(s) impressa(s)",
            autoria = autoria,
            unidadeId = Id(lote.unidadeId),
            valorNovo = quantidade.toString()
        )
    }

    /**
     * Etiqueta em PDF emitida pelo app (item 14): para o diálogo de impressão do
     * Android ou para compartilhar. Sem impressora integrada.
     *
     * Grava, na mesma transação, o movimento do lote (etiqueta emitida ou
     * reimpressão, com o motivo e as cópias), soma as cópias em
     * etiquetasImpressas e põe na fila o total para o servidor. Reimpressão
     * exige motivo: três etiquetas do mesmo lote em câmaras diferentes precisam
     * de explicação no histórico.
     */
    suspend fun registrarEtiquetaEmPdf(
        loteId: Id,
        copias: Int,
        formato: String,
        motivo: br.com.saniflow.core.etiqueta.MotivoDeReimpressao?,
        autoria: Autoria
    ): Int = registrarEtiqueta(loteId, copias, listOf("Etiqueta em PDF", formato), motivo, autoria, "Etiqueta em PDF")

    /**
     * Etiqueta impressa direto na impressora térmica (etapa 2). Mesmo registro do
     * PDF: movimento com quem imprimiu, cópias, impressora e, na reimpressão, o
     * motivo. É o que o QR da etiqueta mostra em "Quem etiquetou".
     */
    suspend fun registrarEtiquetaImpressa(
        loteId: Id,
        copias: Int,
        impressora: String,
        formato: String,
        motivo: br.com.saniflow.core.etiqueta.MotivoDeReimpressao?,
        autoria: Autoria
    ): Int = registrarEtiqueta(loteId, copias, listOf("Impressora $impressora", formato), motivo, autoria, "Etiqueta impressa")

    private suspend fun registrarEtiqueta(
        loteId: Id,
        copias: Int,
        meio: List<String>,
        motivo: br.com.saniflow.core.etiqueta.MotivoDeReimpressao?,
        autoria: Autoria,
        rotuloDaTrilha: String
    ): Int = banco.withTransaction {
        permissaoDeEscrita.exigirAutoria(autoria.profissionalId)
        val entidade = requireNotNull(loteDao.buscar(loteId.valor)) { "Lote indisponível nesta conta." }
        permissaoDeEscrita.exigirModulo(Id(entidade.unidadeId), "validades")
        require(entidade.baixaEm == null && entidade.baixaMotivo == null) { "Lote com baixa não recebe etiqueta nova." }
        require(copias in 1..200) { "Informe de 1 a 200 cópias." }
        val reimpressao = entidade.etiquetasImpressas > 0
        require(!reimpressao || motivo != null) { "Escolha o motivo da reimpressão." }
        val detalhe = (listOfNotNull(motivo?.rotulo ?: meio.first(), if (copias == 1) "1 cópia" else "$copias cópias") + meio.drop(if (motivo == null) 1 else 0)).joinToString(" · ")
        registrarMovimento(loteId, if (reimpressao) TipoDeMovimento.REIMPRESSAO else TipoDeMovimento.ETIQUETA_EMITIDA, detalhe, autoria)
        loteDao.somarEtiquetasImpressas(loteId.valor, copias)
        val total = entidade.etiquetasImpressas + copias
        auditoria.registrar(
            entidade = Entidade.LOTE,
            registroId = loteId,
            tipo = TipoDeAlteracao.ATUALIZACAO,
            acao = AcaoDeTrilha.IMPRESSAO,
            descricao = "$rotuloDaTrilha · ${entidade.nomeDoProduto} · $detalhe",
            corpo = JsonDoAplicativo.encodeToString(EtiquetasParaEnvio(entidade.unidadeId, total)),
            autoria = autoria,
            unidadeId = Id(entidade.unidadeId),
            valorAnterior = entidade.etiquetasImpressas.toString(),
            valorNovo = total.toString()
        )
        total
    }

    @Serializable
    private data class EtiquetasParaEnvio(val unidadeId: String, val etiquetasImpressas: Int)

    /**
     * Degraus de alerta ainda não disparados, em toda a carteira.
     *
     * Roda no worker de segundo plano. O aparelho guarda quais degraus já
     * notificou por lote para que reabrir o aplicativo não faça o celular da
     * cozinha vibrar de novo pelos mesmos sete produtos.
     */
    suspend fun alertasPendentes(agora: LocalDateTime): List<AlertaDeValidade> =
        loteDao.todosAtivos().flatMap { entidade ->
            val lote = entidade.paraDominio()
            DegrauDeAlerta
                .pendentes(lote.validade.venceEm, agora, entidade.degrausJaEnviados())
                .map { AlertaDeValidade(lote, it) }
        }

    suspend fun marcarAlertaEnviado(loteId: Id, degraus: Set<DegrauDeAlerta>) {
        val atual = loteDao.buscar(loteId.valor)?.degrausJaEnviados().orEmpty()
        loteDao.marcarAlertas(loteId.valor, (atual + degraus).map { it.name })
    }

    data class AlertaDeValidade(val lote: Lote, val degrau: DegrauDeAlerta) {
        val critico: Boolean get() = degrau == DegrauDeAlerta.D0 || degrau == DegrauDeAlerta.D1
    }

    /** Lotes que exigem ação agora, ordenados pelo mais urgente. */
    fun criticosDaUnidade(unidadeId: Id, agora: () -> LocalDateTime = LocalDateTime::now): Flow<List<Lote>> =
        ativosDaUnidade(unidadeId).map { lotes ->
            lotes.filter { it.situacao(agora()).critico }.sortedBy { it.validade.venceEm }
        }

    fun porSituacao(
        unidadeId: Id,
        situacao: SituacaoDeValidade?,
        agora: () -> LocalDateTime = LocalDateTime::now
    ): Flow<List<Lote>> = ativosDaUnidade(unidadeId).map { lotes ->
        val instante = agora()
        lotes.filter { situacao == null || it.situacao(instante) == situacao }
    }

    // ── Sequencial ────────────────────────────────────────────────────────

    private suspend fun proximoCodigo(unidadeId: Id, data: LocalDate, demo: Boolean): Pair<String, String?> {
        val chave = "${unidadeId.valor}:$data"
        val guardada = sincronizacaoDao.faixa(unidadeId.valor, data)

        val faixa = guardada?.takeIf { demo || it.reservaId != null }?.let {
            FaixaDeSequencial(it.data, it.inicio, it.fim, it.proximo)
        }

        val consumida = faixa?.consumir()
        if (consumida != null) {
            val (codigo, restante) = consumida
            sincronizacaoDao.salvarFaixa(
                requireNotNull(guardada).copy(proximo = restante.proximo)
            )
            return codigo to guardada?.reservaId
        }

        check(demo) { "Conecte-se para reservar códigos de lote antes de emitir uma etiqueta." }
        val doDia = loteDao.codigosDoDia(
            unidadeId.valor,
            data.atStartOfDay(),
            data.atTime(LocalTime.MAX)
        )
        val sequencial = GeradorDeLote.proximoSequencial(doDia)
        check(sequencial <= 999) { "Os 999 códigos de lote deste dia já foram usados." }
        val novaFaixa = FaixaDeSequencial(data, sequencial, minOf(sequencial + 98, 999), sequencial)
        val (codigo, restante) = novaFaixa.consumir()
            ?: error("Os códigos de lote deste dia já foram usados.")

        sincronizacaoDao.salvarFaixa(
            FaixaDeSequencialEntidade(
                chave = chave,
                unidadeId = unidadeId.valor,
                data = restante.data,
                inicio = restante.inicio,
                fim = restante.fim,
                proximo = restante.proximo
            )
        )
        return codigo to null
    }

    companion object {
    internal fun paraEnvio(lote: Lote, reservaId: String?) = LoteParaEnvio(
        id = lote.id.valor,
        unidadeId = lote.unidadeId.valor,
        produtoId = lote.produtoId.valor,
        nomeDoProduto = lote.nomeDoProduto,
        codigo = lote.codigo,
        reservaId = reservaId,
        manipuladoEmIso = lote.validade.manipuladoEm.toString(),
        venceEmIso = lote.validade.venceEm.toString(),
        conservacao = lote.validade.conservacao.name,
        quantidade = lote.quantidade,
        unidadeDeMedida = unidadeDoLoteNoContrato(lote.unidadeDeMedida),
        localId = lote.localId?.valor,
        regra = lote.validade.regraAplicada?.paraJson(),
        regraSugerida = lote.validade.regraSugerida,
        autorId = lote.autoria.profissionalId.valor,
        autorNome = lote.autoria.nome,
        criadoEmMillis = lote.autoria.em.toEpochMilli(),
        baixaMotivo = lote.baixa?.motivo?.name,
        baixaQuantidade = lote.baixa?.quantidade,
        baixaObservacao = lote.baixa?.observacao,
        baixaCustoEstimado = lote.baixa?.custoEstimado,
        baixaEmMillis = lote.baixa?.autoria?.em?.toEpochMilli(),
        baixaAutorId = lote.baixa?.autoria?.profissionalId?.valor,
        baixaAutorNome = lote.baixa?.autoria?.nome
    )
    }
}

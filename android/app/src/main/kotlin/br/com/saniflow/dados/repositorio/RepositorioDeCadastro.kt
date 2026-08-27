package br.com.saniflow.dados.repositorio

import br.com.saniflow.core.cadastro.RascunhoDeProduto
import br.com.saniflow.core.cadastro.ValidacaoDeProduto
import br.com.saniflow.core.checklist.ScoreDeConformidade
import br.com.saniflow.core.ficha.FichaCalculada
import br.com.saniflow.core.ficha.FichaTecnica
import br.com.saniflow.core.ficha.Insumo
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Compromisso
import br.com.saniflow.core.modelo.Documento
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Produto
import br.com.saniflow.core.modelo.Profissional
import br.com.saniflow.core.modelo.Perfil
import br.com.saniflow.core.modelo.SituacaoCompromisso
import br.com.saniflow.core.modelo.Unidade
import br.com.saniflow.core.relatorio.ResumoDaUnidade
import br.com.saniflow.core.sync.AcaoDeTrilha
import br.com.saniflow.core.sync.Entidade
import br.com.saniflow.core.sync.TipoDeAlteracao
import br.com.saniflow.dados.local.CadastroDao
import br.com.saniflow.dados.local.LoteDao
import br.com.saniflow.dados.local.TemperaturaDao
import br.com.saniflow.dados.local.VisitaDao
import br.com.saniflow.dados.local.paraDominio
import br.com.saniflow.dados.local.paraEntidade
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId

/**
 * Cadastro, agenda e fichas técnicas.
 *
 * O cadastro chega pela sincronização. O aplicativo lê quase tudo e escreve uma
 * coisa: produto — porque criar um produto no meio da produção é o caso real de
 * quem descobre que vai etiquetar algo que ninguém cadastrou, e mandar essa
 * pessoa abrir o painel web em um computador que a cozinha não tem é como o
 * manipulado acaba etiquetado à mão.
 *
 * O que a separação original protegia continua protegido, por outro meio: só
 * perfil que responde tecnicamente edita (`Perfil.editaCadastro`), e toda
 * alteração entra na trilha e na fila de saída com autoria. A regra de validade
 * segue sendo o que sai impresso na etiqueta — o que mudou é que agora dá para
 * saber quem a escreveu.
 */
class RepositorioDeCadastro(
    private val cadastroDao: CadastroDao,
    private val loteDao: LoteDao,
    private val temperaturaDao: TemperaturaDao,
    private val visitaDao: VisitaDao,
    private val auditoria: Auditoria,
    private val fuso: ZoneId = ZoneId.systemDefault()
) {

    fun unidades(): Flow<List<Unidade>> =
        cadastroDao.unidades().map { linhas -> linhas.map { it.paraDominio() } }

    suspend fun unidade(id: Id): Unidade? = cadastroDao.unidade(id.valor)?.paraDominio()

    fun profissionais(): Flow<List<Profissional>> =
        cadastroDao.profissionais().map { linhas -> linhas.map { it.paraDominio() } }

    suspend fun profissional(id: Id): Profissional? = cadastroDao.profissional(id.valor)?.paraDominio()

    fun produtos(unidadeId: Id): Flow<List<Produto>> =
        cadastroDao.produtosDaUnidade(unidadeId.valor).map { linhas -> linhas.map { it.paraDominio() } }

    fun locais(unidadeId: Id) = cadastroDao.locaisDaUnidade(unidadeId.valor)

    fun documentos(unidadeId: Id): Flow<List<Documento>> =
        cadastroDao.documentosDaUnidade(unidadeId.valor).map { linhas -> linhas.map { it.paraDominio() } }

    fun roteiros() = cadastroDao.roteiros().map { linhas -> linhas.map { it.paraDominio() } }

    // ── Agenda ────────────────────────────────────────────────────────────

    fun agendaDoMes(profissionalId: Id, mes: LocalDate): Flow<List<Compromisso>> {
        val primeiro = mes.withDayOfMonth(1).atStartOfDay()
        val ultimo = mes.withDayOfMonth(mes.lengthOfMonth()).atTime(LocalTime.MAX)
        return cadastroDao.agenda(profissionalId.valor, primeiro, ultimo)
            .map { linhas -> linhas.map { it.paraDominio() } }
    }

    fun agendaDoDia(profissionalId: Id, dia: LocalDate): Flow<List<Compromisso>> =
        cadastroDao.agenda(profissionalId.valor, dia.atStartOfDay(), dia.atTime(LocalTime.MAX))
            .map { linhas -> linhas.map { it.paraDominio() } }

    suspend fun confirmarPresenca(compromissoId: Id) {
        cadastroDao.mudarSituacaoDoCompromisso(compromissoId.valor, SituacaoCompromisso.CONFIRMADA.name)
    }

    suspend fun concluirCompromisso(compromissoId: Id) {
        cadastroDao.mudarSituacaoDoCompromisso(compromissoId.valor, SituacaoCompromisso.CONCLUIDA.name)
    }

    // ── Fichas técnicas ───────────────────────────────────────────────────

    fun fichas(unidadeId: Id): Flow<List<FichaTecnica>> =
        cadastroDao.fichasDaUnidade(unidadeId.valor).map { linhas -> linhas.map { it.paraDominio() } }

    fun insumos(unidadeId: Id): Flow<List<Insumo>> =
        cadastroDao.insumosDaUnidade(unidadeId.valor).map { linhas -> linhas.map { it.paraDominio() } }

    /**
     * Ficha com custo e composição já resolvidos.
     *
     * Combina a ficha com os insumos porque o custo por porção muda quando o
     * preço do insumo muda, sem ninguém tocar na ficha. É a amarração que o site
     * promete: mudou um ingrediente, o custo e o rótulo se atualizam.
     */
    fun fichaCalculada(fichaId: Id, unidadeId: Id): Flow<FichaCalculada?> = combine(
        cadastroDao.ficha(fichaId.valor),
        cadastroDao.insumosDaUnidade(unidadeId.valor)
    ) { ficha, insumos ->
        ficha?.let {
            FichaCalculada(
                it.paraDominio(),
                insumos.map { linha -> linha.paraDominio() }.associateBy { insumo -> insumo.id }
            )
        }
    }

    suspend fun fichaCalculadaAgora(fichaId: Id, unidadeId: Id): FichaCalculada? {
        val ficha = cadastroDao.fichaAgora(fichaId.valor) ?: return null
        val insumos = cadastroDao.insumosAgora(unidadeId.valor)
            .map { it.paraDominio() }
            .associateBy { it.id }
        return FichaCalculada(ficha.paraDominio(), insumos)
    }

    // ── Resumo da unidade ─────────────────────────────────────────────────

    /**
     * O resumo que abre o aplicativo.
     *
     * Reúne cinco consultas locais e devolve a fila de ações. Fica aqui e não na
     * tela porque a mesma composição alimenta a notificação matinal e o widget —
     * e as três precisam concordar sobre o que é urgente.
     */
    suspend fun resumoDaUnidade(
        unidadeId: Id,
        nomeDaUnidade: String,
        agora: LocalDateTime = LocalDateTime.now()
    ): ResumoDaUnidade {
        val hoje = agora.toLocalDate()
        val lotes = loteDao.ativosAgora(unidadeId.valor).map { it.paraDominio() }
        val equipamentos = cadastroDao.equipamentosAgora(unidadeId.valor).map { it.paraDominio() }
        val medicoes = temperaturaDao.doPeriodoAgora(
            unidadeId.valor,
            hoje.atStartOfDay(fuso).toInstant(),
            hoje.atTime(LocalTime.MAX).atZone(fuso).toInstant()
        ).map { it.paraDominio() }
        val apontamentos = visitaDao.abertasAgora(unidadeId.valor).map { it.paraDominio() }
        val documentos = cadastroDao.documentosAgora(unidadeId.valor).map { it.paraDominio() }

        val ultimoScore = visitaDao.ultimaEncerrada(unidadeId.valor)?.let { ultima ->
            val roteiro = cadastroDao.roteiro(ultima.roteiroId)?.paraDominio() ?: return@let null
            val respostas = visitaDao.respostasAgora(ultima.id)
                .associate { Id(it.itemId) to it.paraDominio() }
            ScoreDeConformidade.de(ultima.paraDominio(respostas = respostas), roteiro)
        }

        return ResumoDaUnidade.montar(
            unidadeId = unidadeId,
            nomeDaUnidade = nomeDaUnidade,
            lotes = lotes,
            equipamentos = equipamentos,
            medicoesDeHoje = medicoes,
            naoConformidadesAbertas = apontamentos,
            documentos = documentos,
            ultimoScore = ultimoScore,
            agora = agora
        )
    }

    // ── Escrita de cadastro ───────────────────────────────────────────────

    /** O que a tela de produto recebe de volta. */
    sealed interface ResultadoDoProduto {
        data class Salvo(val produto: Produto) : ResultadoDoProduto
        data object SemPermissao : ResultadoDoProduto
        data class Invalido(val mensagens: List<String>) : ResultadoDoProduto
    }

    /**
     * Cria ou altera um produto.
     *
     * A validação roda de novo aqui, mesmo a tela já tendo validado. A tela
     * protege a pessoa de errar; o repositório protege o banco de receber o que
     * outro caminho — um teste, uma tela futura, uma sincronização mal formada —
     * mandaria sem passar por ela.
     *
     * O produto entra marcado como pendente: foi criado no aparelho e ainda não
     * existe no servidor. É a fila de saída que o leva, na ordem certa, antes dos
     * lotes que dependem dele.
     */
    suspend fun salvarProduto(
        rascunho: RascunhoDeProduto,
        autoria: Autoria,
        perfil: Perfil,
        em: Instant = Instant.now()
    ): ResultadoDoProduto {
        if (!perfil.editaCadastro) return ResultadoDoProduto.SemPermissao

        val erros = ValidacaoDeProduto.validar(rascunho)
        if (erros.isNotEmpty()) return ResultadoDoProduto.Invalido(erros.map { it.mensagem })

        val produto = ValidacaoDeProduto.converter(rascunho)
            ?: return ResultadoDoProduto.Invalido(listOf("Não foi possível montar o produto."))

        val anterior = rascunho.id?.let { cadastroDao.produto(it.valor)?.paraDominio() }
        cadastroDao.salvarProdutos(listOf(produto.paraEntidade(em = em, pendente = true)))

        val corpo = Json.encodeToString(ProdutoParaEnvio.de(produto))
        auditoria.registrar(
            entidade = Entidade.PRODUTO,
            registroId = produto.id,
            tipo = if (anterior == null) TipoDeAlteracao.CRIACAO else TipoDeAlteracao.ATUALIZACAO,
            acao = if (anterior == null) AcaoDeTrilha.CRIACAO else AcaoDeTrilha.ALTERACAO,
            descricao = if (anterior == null) {
                "Produto criado: ${produto.nome}"
            } else {
                "Produto alterado: ${produto.nome}"
            },
            corpo = corpo,
            autoria = autoria,
            unidadeId = produto.unidadeId,
            valorAnterior = anterior?.let { descrever(it) },
            valorNovo = descrever(produto)
        )

        return ResultadoDoProduto.Salvo(produto)
    }

    /**
     * Como o produto aparece na trilha.
     *
     * Texto, e não JSON: quem lê a trilha numa inspeção precisa entender o que
     * mudou sem abrir um editor. `Resfriado 5 dias · Congelado 90 dias` responde
     * a pergunta; um objeto serializado não.
     */
    private fun descrever(produto: Produto): String =
        produto.conservacoesDisponiveis.joinToString(" · ") { conservacao ->
            "${conservacao.rotulo} ${produto.regraPara(conservacao)?.rotulo().orEmpty()}"
        }.ifBlank { produto.nome }

    @Serializable
    private data class ProdutoParaEnvio(
        val id: String,
        val unidadeId: String,
        val nome: String,
        val categoria: String?,
        val ativo: Boolean,
        val regras: Map<String, RegraParaEnvio>
    ) {
        companion object {
            fun de(produto: Produto) = ProdutoParaEnvio(
                id = produto.id.valor,
                unidadeId = produto.unidadeId.valor,
                nome = produto.nome,
                categoria = produto.categoria,
                ativo = produto.ativo,
                regras = produto.regras.entries.associate { (conservacao, regra) ->
                    conservacao.name to RegraParaEnvio(
                        quantidade = regra.quantidade,
                        unidade = regra.unidade.name,
                        base = regra.base.name,
                        observacao = regra.observacao
                    )
                }
            )
        }
    }

    @Serializable
    private data class RegraParaEnvio(
        val quantidade: Int,
        val unidade: String,
        val base: String,
        val observacao: String?
    )
}

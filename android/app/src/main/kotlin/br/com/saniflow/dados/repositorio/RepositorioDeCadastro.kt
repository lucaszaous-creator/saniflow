package br.com.saniflow.dados.repositorio

import br.com.saniflow.core.checklist.ScoreDeConformidade
import br.com.saniflow.core.ficha.FichaCalculada
import br.com.saniflow.core.ficha.FichaTecnica
import br.com.saniflow.core.ficha.Insumo
import br.com.saniflow.core.modelo.Compromisso
import br.com.saniflow.core.modelo.Documento
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Produto
import br.com.saniflow.core.modelo.Profissional
import br.com.saniflow.core.modelo.SituacaoCompromisso
import br.com.saniflow.core.modelo.Unidade
import br.com.saniflow.core.relatorio.ResumoDaUnidade
import br.com.saniflow.dados.local.CadastroDao
import br.com.saniflow.dados.local.LoteDao
import br.com.saniflow.dados.local.TemperaturaDao
import br.com.saniflow.dados.local.VisitaDao
import br.com.saniflow.dados.local.paraDominio
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId

/**
 * Cadastro, agenda e fichas técnicas.
 *
 * O cadastro chega pela sincronização e é lido, não escrito, pelo aplicativo de
 * campo — quem cria produto e equipamento é o painel web. O aplicativo escreve
 * registro, não regra: a separação evita que uma nutricionista sem sinal mude a
 * regra de validade de um produto e a cozinha inteira passe o dia etiquetando com
 * um prazo que ninguém revisou.
 */
class RepositorioDeCadastro(
    private val cadastroDao: CadastroDao,
    private val loteDao: LoteDao,
    private val temperaturaDao: TemperaturaDao,
    private val visitaDao: VisitaDao,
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
}

package br.com.saniflow.dados.repositorio

import br.com.saniflow.core.checklist.ModelosDeVisita
import br.com.saniflow.core.checklist.ScoreDeConformidade
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Perfil
import br.com.saniflow.core.modelo.Profissional
import br.com.saniflow.core.modelo.SituacaoCompromisso
import br.com.saniflow.core.modelo.TipoCompromisso
import br.com.saniflow.core.modelo.Turno
import br.com.saniflow.core.painel.AlertaDoPainel
import br.com.saniflow.core.painel.Carteira
import br.com.saniflow.core.painel.CompromissoNoPainel
import br.com.saniflow.core.painel.ConformidadeDaUnidade
import br.com.saniflow.core.painel.ContagemDoDia
import br.com.saniflow.core.painel.TendenciaDaNota
import br.com.saniflow.core.painel.EquipeDaSemana
import br.com.saniflow.core.painel.EstadoDosModulos
import br.com.saniflow.core.painel.ItemDoDia
import br.com.saniflow.core.painel.LinhaDoTempo
import br.com.saniflow.core.painel.LoteDeHoje
import br.com.saniflow.core.painel.Pesquisavel
import br.com.saniflow.core.painel.PrecisaDeAtencao
import br.com.saniflow.core.painel.ResumoDoTurno
import br.com.saniflow.core.painel.TarefaDoTurno
import br.com.saniflow.core.painel.TipoDeResultado
import br.com.saniflow.core.painel.TurnoDaCozinha
import br.com.saniflow.core.painel.UnidadeNaCarteira
import br.com.saniflow.core.painel.VisitaNoPainel
import br.com.saniflow.core.validade.ResumoDeValidades
import br.com.saniflow.dados.local.CadastroDao
import br.com.saniflow.dados.local.LoteDao
import br.com.saniflow.dados.local.TemperaturaDao
import br.com.saniflow.dados.local.UnidadeEntidade
import br.com.saniflow.dados.local.VisitaDao
import br.com.saniflow.dados.local.VisitaEntidade
import br.com.saniflow.dados.local.itensExtras
import br.com.saniflow.dados.local.paraDominio
import kotlinx.coroutines.flow.first
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import java.time.temporal.TemporalAdjusters

/**
 * Leitura do Início e da tela Mais.
 *
 * Só lê: nada aqui grava, enfileira ou registra trilha. Reúne do banco local o
 * que as regras de [br.com.saniflow.core.painel] precisam e devolve a tela
 * pronta. As regras — ordem, corte, frase — ficam no núcleo, para o iOS montar o
 * mesmo Início com os mesmos números.
 */
class RepositorioDoPainel(
    private val cadastroDao: CadastroDao,
    private val loteDao: LoteDao,
    private val temperaturaDao: TemperaturaDao,
    private val visitaDao: VisitaDao,
    private val repositorioDeCadastro: RepositorioDeCadastro,
    private val fuso: ZoneId = ZoneId.systemDefault(),
    /** Ocorrências sem encerramento entram no «Precisa de atenção» (G8). */
    private val ocorrenciaDao: br.com.saniflow.dados.local.OcorrenciaDao? = null
) {

    /** O Início da responsável técnica e da nutricionista. */
    data class PainelDeCampo(
        val dia: List<ItemDoDia>,
        val alertas: List<AlertaDoPainel>,
        val conformidade: ConformidadeDaUnidade?,
        val carteira: List<UnidadeNaCarteira>,
        val equipe: EquipeDaSemana?,
        /** Nota do dia da unidade atual com os últimos 30 dias (item 3 do plano). */
        val notaDoDia: TendenciaDaNota? = null
    )

    /** O Início da equipe da cozinha. */
    data class PainelDaCozinha(
        val resumo: ResumoDoTurno,
        val tarefas: List<TarefaDoTurno>,
        val vencemHoje: List<LoteDeHoje>
    )

    /** Os números dos selos da barra de abas. */
    data class Contadores(val acoesAtrasadas: Int = 0, val lotesDeHoje: Int = 0)

    /** A linha de estado de cada módulo da tela Mais. */
    data class EstadoDaTelaMais(
        val planoDeAcao: String? = null,
        val documentos: String? = null,
        val modelos: String? = null,
        val equipamentos: String? = null
    )

    suspend fun painelDeCampo(eu: Id, unidadeAtual: Id?, agora: LocalDateTime): PainelDeCampo {
        val hoje = agora.toLocalDate()
        val pessoas = cadastroDao.profissionaisAgora()
        val unidades = unidadesVisiveis(eu)
        val visiveis = unidades.map { it.id }.toSet()

        val compromissos = compromissosDaSemana(hoje, pessoas.associate { it.id to it.nome })
            .filter { it.unidadeId.valor in visiveis || it.profissionalId == eu }

        val emAndamento = visitaDao.emAndamentoAgora()
        val encerradasHoje = visitaDao.encerradasDoDono(
            eu.valor,
            hoje.atStartOfDay(fuso).toInstant(),
            hoje.atTime(LocalTime.MAX).atZone(fuso).toInstant()
        )
        val minhas = (emAndamento.filter { it.donoId == eu.valor } + encerradasHoje).map { visitaNoPainel(it) }

        val abertasPorUnidade = visitaDao.todasAbertasAgora().groupingBy { it.unidadeId }.eachCount()
        val validadesPorUnidade = loteDao.todosAtivos().groupBy { it.unidadeId }
            .mapValues { (_, lotes) -> ResumoDeValidades.de(lotes.map { it.venceEm }, agora) }
        val historico = historicoDeVisitas(unidades.map { it.id }, hoje)
        val carteira = unidades.map { unidade ->
            val validades = validadesPorUnidade[unidade.id]
            UnidadeNaCarteira(
                unidadeId = Id(unidade.id),
                nome = unidade.nome,
                ultimoPercentual = historico[unidade.id]?.ultimoPercentual,
                acoesAbertas = abertasPorUnidade[unidade.id] ?: 0,
                diasSemVisita = historico[unidade.id]?.diasSemVisita,
                lotesVencidos = validades?.vencidos ?: 0,
                lotesVencemEm48h = validades?.vencemEm48h ?: 0,
                visitaEmAndamento = emAndamento.any { it.unidadeId == unidade.id },
                compromissoDeHoje = compromissos.firstOrNull {
                    it.unidadeId.valor == unidade.id && it.quando.toLocalDate() == hoje &&
                        (it.situacao == SituacaoCompromisso.AGENDADA || it.situacao == SituacaoCompromisso.CONFIRMADA)
                }?.tipo
            )
        }

        return PainelDeCampo(
            dia = LinhaDoTempo.doDia(eu, compromissos, minhas, agora),
            alertas = unidadeAtual?.let { alertas(it, agora) }.orEmpty(),
            conformidade = unidadeAtual?.let { unidade ->
                repositorioDeCadastro.comparativoDaUnidade(unidade)?.let { comparativo ->
                    ConformidadeDaUnidade.de(comparativo, repositorioDeCadastro.serieDeConformidade(unidade))
                }
            },
            carteira = Carteira.porRisco(carteira),
            equipe = EquipeDaSemana.de(eu, compromissos, hoje),
            notaDoDia = unidadeAtual?.let { tendenciaDaNota(it, agora) }
        )
    }

    suspend fun painelDaCozinha(unidade: Id, agora: LocalDateTime): PainelDaCozinha {
        val turno = Turno.de(agora.hour)
        val tarefas = TurnoDaCozinha.tarefas(
            equipamentos = cadastroDao.equipamentosAgora(unidade.valor).map { it.paraDominio() },
            medicoesDeHoje = medicoesDeHoje(unidade, agora.toLocalDate()),
            resfriamentosAtivos = temperaturaDao.todosResfriamentosAtivos()
                .filter { it.unidadeId == unidade.valor }
                .map { it.paraDominio() },
            turno = turno,
            agora = agora.atZone(fuso).toInstant(),
            fuso = fuso
        )
        return PainelDaCozinha(
            resumo = TurnoDaCozinha.resumo(tarefas, turno),
            tarefas = tarefas,
            vencemHoje = TurnoDaCozinha.vencemHoje(loteDao.ativosAgora(unidade.valor).map { it.paraDominio() }, agora)
        )
    }

    suspend fun contadores(unidade: Id?, agora: LocalDateTime): Contadores {
        if (unidade == null) return Contadores()
        return Contadores(
            acoesAtrasadas = PrecisaDeAtencao.acoesAtrasadas(
                visitaDao.abertasAgora(unidade.valor).map { it.paraDominio() }, agora
            ),
            lotesDeHoje = PrecisaDeAtencao.lotesQueVencemHoje(
                loteDao.ativosAgora(unidade.valor).map { it.paraDominio() }, agora
            ).size
        )
    }

    suspend fun estadoDaTelaMais(unidade: Id?, hoje: LocalDate): EstadoDaTelaMais {
        val modelos = ModelosDeVisita.atuais(cadastroDao.roteirosAgora().mapNotNull { it.paraDominio() })
        if (unidade == null) return EstadoDaTelaMais(modelos = EstadoDosModulos.modelos(modelos))
        return EstadoDaTelaMais(
            planoDeAcao = EstadoDosModulos.planoDeAcao(visitaDao.abertasAgora(unidade.valor).map { it.paraDominio() }, hoje),
            documentos = EstadoDosModulos.documentos(cadastroDao.documentosAgora(unidade.valor).map { it.paraDominio() }, hoje),
            modelos = EstadoDosModulos.modelos(modelos),
            equipamentos = EstadoDosModulos.equipamentos(cadastroDao.equipamentosAgora(unidade.valor).size)
        )
    }

    /**
     * O que a busca da tela Mais encontra.
     *
     * Lote e ficha são da unidade atual — é nela que o rastreio e a ficha abrem.
     * Unidade e pessoa vêm da carteira inteira: achar a unidade é o jeito de trocar
     * para ela.
     */
    suspend fun pesquisaveis(eu: Id?, unidade: Id?, incluirFichas: Boolean): List<Pesquisavel> = buildList {
        if (unidade != null) {
            loteDao.recentesAgora(unidade.valor, LIMITE_DE_LOTES_NA_BUSCA).forEach { lote ->
                add(
                    Pesquisavel(
                        TipoDeResultado.LOTE, Id(lote.id), lote.nomeDoProduto,
                        listOfNotNull(lote.codigo, lote.nomeDoLocal).joinToString(" · "),
                        listOf(lote.nomeDoProduto, lote.codigo)
                    )
                )
            }
            if (incluirFichas) {
                cadastroDao.fichasDaUnidade(unidade.valor).first().filter { !it.arquivado }.forEach { ficha ->
                    add(
                        Pesquisavel(
                            TipoDeResultado.FICHA, Id(ficha.id), ficha.nome,
                            "Ficha técnica v${ficha.versao} · ${ficha.porcoes} porções",
                            listOfNotNull(ficha.nome, ficha.tipo)
                        )
                    )
                }
            }
        }
        val unidades = if (eu != null) unidadesVisiveis(eu) else cadastroDao.unidadesAgora()
        unidades.forEach { linha ->
            add(
                Pesquisavel(
                    TipoDeResultado.UNIDADE, Id(linha.id), linha.nome,
                    listOfNotNull(linha.municipio, linha.uf).joinToString(" · "),
                    listOfNotNull(linha.nome, linha.municipio)
                )
            )
        }
        cadastroDao.profissionaisAgora().forEach { pessoa ->
            add(
                Pesquisavel(
                    TipoDeResultado.PESSOA, Id(pessoa.id), pessoa.nome,
                    runCatching { Perfil.valueOf(pessoa.perfil).rotulo }.getOrDefault(""),
                    listOf(pessoa.nome, pessoa.email)
                )
            )
        }
    }

    /**
     * Nota do dia e os 30 dias anteriores, contados com a mesma regra do portal
     * ([ContagemDoDia]). Lotes: os 500 mais recentes da unidade, que cobrem com
     * folga um mês de produção.
     */
    suspend fun tendenciaDaNota(unidade: Id, agora: LocalDateTime): TendenciaDaNota {
        val inicio = agora.toLocalDate().minusDays(30)
        return ContagemDoDia.tendencia(
            agora = agora,
            zona = fuso,
            equipamentos = cadastroDao.equipamentosAgora(unidade.valor).map { it.paraDominio() },
            medicoes = temperaturaDao.doPeriodoAgora(unidade.valor, inicio.atStartOfDay(fuso).toInstant(), agora.atZone(fuso).toInstant())
                .map { it.paraDominio() },
            lotes = loteDao.recentesAgora(unidade.valor, 500).map { it.paraDominio() },
            naoConformidades = visitaDao.todasDaUnidade(unidade.valor).first().map { it.paraDominio() }
        )
    }

    // ── Partes ────────────────────────────────────────────────────────────

    private suspend fun alertas(unidade: Id, agora: LocalDateTime): List<AlertaDoPainel> = PrecisaDeAtencao.alertas(
        naoConformidadesAbertas = visitaDao.abertasAgora(unidade.valor).map { it.paraDominio() },
        medicoes = medicoesDeHoje(unidade, agora.toLocalDate()),
        lotesAtivos = loteDao.ativosAgora(unidade.valor).map { it.paraDominio() },
        documentos = cadastroDao.documentosAgora(unidade.valor).map { it.paraDominio() },
        agora = agora,
        ocorrenciasAbertas = ocorrenciaDao?.categoriasSemEncerramento(unidade.valor).orEmpty().mapNotNull { categoria ->
            br.com.saniflow.core.ocorrencia.CategoriaDeOcorrencia.entries.firstOrNull { it.name == categoria }
        }
    )

    private suspend fun medicoesDeHoje(unidade: Id, hoje: LocalDate) = temperaturaDao.doPeriodoAgora(
        unidade.valor,
        hoje.atStartOfDay(fuso).toInstant(),
        hoje.atTime(LocalTime.MAX).atZone(fuso).toInstant()
    ).map { it.paraDominio() }

    /** A responsável técnica vê a carteira inteira; as demais, as unidades atribuídas. */
    private suspend fun unidadesVisiveis(eu: Id): List<UnidadeEntidade> {
        val pessoa: Profissional? = cadastroDao.profissional(eu.valor)
            ?.let { runCatching { it.paraDominio() }.getOrNull() }
        return cadastroDao.unidadesAgora().filter { pessoa == null || pessoa.podeVer(Id(it.id)) }
    }

    /** Segunda a domingo da semana de hoje: cobre o dia e o cartão da equipe. */
    private suspend fun compromissosDaSemana(hoje: LocalDate, nomes: Map<String, String>): List<CompromissoNoPainel> {
        val segunda = hoje.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))
        return cadastroDao.compromissosNoPeriodoAgora(segunda.atStartOfDay(), segunda.plusDays(6).atTime(LocalTime.MAX))
            .mapNotNull { linha ->
                // Tipo ou situação desconhecidos vêm de servidor mais novo: a linha fica de fora, o Início não cai.
                val tipo = runCatching { TipoCompromisso.valueOf(linha.tipo) }.getOrNull() ?: return@mapNotNull null
                val situacao = runCatching { SituacaoCompromisso.valueOf(linha.situacao) }.getOrNull() ?: return@mapNotNull null
                CompromissoNoPainel(
                    id = Id(linha.id),
                    unidadeId = Id(linha.unidadeId),
                    nomeDaUnidade = linha.nomeDaUnidade,
                    profissionalId = Id(linha.profissionalId),
                    nomeDoProfissional = nomes[linha.profissionalId],
                    quando = linha.quando,
                    duracaoEmMinutos = linha.duracaoEmMinutos,
                    tipo = tipo,
                    situacao = situacao
                )
            }
    }

    private suspend fun visitaNoPainel(linha: VisitaEntidade): VisitaNoPainel {
        val roteiro = cadastroDao.roteiro(linha.roteiroId)?.paraDominio()
        val respostas = visitaDao.respostasAgora(linha.id)
        val total = (roteiro?.itens?.size ?: respostas.size) + linha.itensExtras().size
        return VisitaNoPainel(
            id = Id(linha.id),
            unidadeId = Id(linha.unidadeId),
            nomeDaUnidade = linha.nomeDaUnidade,
            donoId = Id(linha.donoId),
            iniciadaEm = local(linha.iniciadaEm),
            encerradaEm = linha.encerradaEm?.let { local(it) },
            respondidos = respostas.size.coerceAtMost(total),
            total = total,
            percentual = if (linha.encerradaEm != null) notaDa(linha) else null
        )
    }

    /** Nota e tempo desde a última visita encerrada de cada unidade. */
    data class HistoricoDeVisitas(val ultimoPercentual: Int?, val diasSemVisita: Long?)

    /**
     * A parte da carteira que vem das visitas encerradas. A troca de unidade usa a
     * mesma conta do Início, para as duas telas ordenarem igual.
     */
    suspend fun historicoDeVisitas(unidades: Collection<String>, hoje: LocalDate): Map<String, HistoricoDeVisitas> =
        unidades.associateWith { id ->
            val ultima = visitaDao.ultimaEncerrada(id)
            HistoricoDeVisitas(
                ultimoPercentual = ultima?.let { notaDa(it) },
                diasSemVisita = ultima?.encerradaEm?.let { ChronoUnit.DAYS.between(it.atZone(fuso).toLocalDate(), hoje) }
            )
        }

    /** Nota recalculada das respostas, pelo modelo que a visita usou — como no comparativo. */
    private suspend fun notaDa(linha: VisitaEntidade): Int? {
        val roteiro = cadastroDao.roteiro(linha.roteiroId)?.paraDominio() ?: return null
        val respostas = visitaDao.respostasAgora(linha.id).associate { Id(it.itemId) to it.paraDominio() }
        return ScoreDeConformidade.de(linha.paraDominio(respostas = respostas), roteiro).percentual
    }

    private fun local(instante: Instant): LocalDateTime = instante.atZone(fuso).toLocalDateTime()

    private companion object {
        const val LIMITE_DE_LOTES_NA_BUSCA = 500
    }
}

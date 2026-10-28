package br.com.saniflow.core.painel

import br.com.saniflow.core.checklist.BlocoComparado
import br.com.saniflow.core.checklist.ComparativoDeVisitas
import br.com.saniflow.core.checklist.FaixaDeConformidade
import br.com.saniflow.core.checklist.PontoDeConformidade
import br.com.saniflow.core.checklist.Tendencia
import java.time.LocalDate

/**
 * O cartão «Conformidade» do Início.
 *
 * Até aqui a nota da unidade só aparecia dentro de Visitas. No Início ela vem
 * com o que dá sentido a um número: a variação contra a visita anterior do mesmo
 * modelo, a série das últimas visitas e o bloco mais fraco.
 *
 * Não recalcula nada: lê o [ComparativoDeVisitas] e a série que o repositório já
 * monta pela linhagem do modelo ([br.com.saniflow.core.checklist.ModelosDeVisita.raiz]).
 */
data class ConformidadeDaUnidade(
    val atual: PontoDeConformidade,
    /** Pontos contra a visita anterior da mesma linhagem; nula na primeira visita. */
    val variacao: Int?,
    /** Da mais antiga para a mais recente, no máximo seis. */
    val serie: List<PontoDeConformidade>,
    val piorBloco: BlocoComparado?,
    val reincidentes: Int
) {
    val faixa: FaixaDeConformidade get() = atual.faixa
    val tendencia: Tendencia get() = Tendencia.de(variacao)

    /** `▲ 6 pontos`, `▼ 1 ponto`, `estável`; nulo na primeira visita. */
    fun rotuloDaVariacao(): String? = variacao?.let {
        val pontos = if (kotlin.math.abs(it) == 1) "ponto" else "pontos"
        when {
            it > 0 -> "${Tendencia.MELHOROU.simbolo} $it $pontos"
            it < 0 -> "${Tendencia.PIOROU.simbolo} ${-it} $pontos"
            else -> "estável"
        }
    }

    /** `última visita · 12 de setembro`. */
    fun rotuloDaData(): String = "última visita · ${atual.data.dayOfMonth} de ${MESES_POR_EXTENSO[atual.data.monthValue - 1]}"

    /** `Pior bloco · Higienização 71%`; nulo quando todos os blocos estão em 100%. */
    fun rotuloDoPiorBloco(): String? = piorBloco?.let { "Pior bloco · ${it.bloco} ${it.agora}%" }

    /** `2 reincidentes`, `1 reincidente`, `sem reincidência`. */
    fun rotuloDeReincidentes(): String = when (reincidentes) {
        0 -> "sem reincidência"
        1 -> "1 reincidente"
        else -> "$reincidentes reincidentes"
    }

    companion object {
        /** A linha tracejada do gráfico: abaixo dela a unidade sai da faixa adequada. */
        const val META = 85

        fun de(comparativo: ComparativoDeVisitas, serie: List<PontoDeConformidade>): ConformidadeDaUnidade =
            ConformidadeDaUnidade(
                atual = comparativo.atual,
                variacao = comparativo.variacao,
                serie = serie.ifEmpty { listOf(comparativo.atual) },
                piorBloco = comparativo.blocos.filter { it.agora < 100 }.minByOrNull { it.agora },
                reincidentes = comparativo.reincidentes.size
            )
    }
}

/** `set` — o mês curto embaixo de cada barra. */
fun mesCurto(data: LocalDate): String = MESES_CURTOS[data.monthValue - 1]

private val MESES_CURTOS = listOf("jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez")

private val MESES_POR_EXTENSO = listOf(
    "janeiro", "fevereiro", "março", "abril", "maio", "junho",
    "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"
)

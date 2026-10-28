package br.com.saniflow.core.painel

import br.com.saniflow.core.checklist.FaixaDeConformidade
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.TipoCompromisso

/**
 * A carteira da responsável técnica, ordenada por risco.
 *
 * A pergunta que a lista responde é «onde eu preciso ir primeiro», e não «quais
 * unidades eu tenho». A ordem alfabética respondia a segunda e escondia a
 * primeira no meio da lista.
 */
data class UnidadeNaCarteira(
    val unidadeId: Id,
    val nome: String,
    /** Nota da última visita encerrada; nula quando a unidade nunca teve visita encerrada. */
    val ultimoPercentual: Int?,
    val acoesAbertas: Int,
    /** Dias desde a última visita encerrada; nulo sem visita encerrada. */
    val diasSemVisita: Long?,
    val visitaEmAndamento: Boolean = false,
    /** Compromisso de hoje na unidade, ainda por fazer. */
    val compromissoDeHoje: TipoCompromisso? = null
) {
    val faixa: FaixaDeConformidade? get() = ultimoPercentual?.let(FaixaDeConformidade::de)

    /**
     * `5 ações abertas · reinspeção hoje`, `Sem visita há 41 dias`.
     *
     * Duas informações no máximo: a linha cabe no telefone e a terceira seria
     * lida por ninguém. A ordem é a do que exige ação primeiro.
     */
    fun detalhe(): String {
        val partes = buildList {
            if (visitaEmAndamento) add("Visita em andamento")
            if (acoesAbertas == 1) add("1 ação aberta")
            if (acoesAbertas > 1) add("$acoesAbertas ações abertas")
            compromissoDeHoje?.let { add("${it.rotulo.lowercase()} hoje") }
            when {
                diasSemVisita == null -> add("sem visita encerrada")
                diasSemVisita > Carteira.DIAS_SEM_VISITA -> add("sem visita há $diasSemVisita dias")
                isEmpty() && diasSemVisita == 0L -> add("visitada hoje")
                isEmpty() && diasSemVisita == 1L -> add("última visita ontem")
                isEmpty() -> add("última visita há $diasSemVisita dias")
            }
        }
        return partes.take(2).joinToString(" · ").replaceFirstChar { it.uppercase() }
    }
}

object Carteira {

    /** A partir daqui, a falta de visita entra na frase e pesa na ordem. */
    const val DIAS_SEM_VISITA = 30

    /**
     * Do maior risco para o menor.
     *
     * Primeiro a faixa da última nota — crítica antes de atenção —, depois as
     * ações abertas, depois o tempo sem visita. Unidade sem nota fica junto das
     * de atenção: sem visita encerrada, não há como dizer que está adequada. E
     * unidade adequada sem visita há mais de um mês sobe para junto das de
     * atenção, porque a nota dela envelheceu.
     */
    fun porRisco(unidades: List<UnidadeNaCarteira>): List<UnidadeNaCarteira> =
        unidades.sortedWith(
            compareBy<UnidadeNaCarteira> { pesoDaFaixa(it) }
                .thenByDescending { it.acoesAbertas }
                .thenByDescending { it.diasSemVisita ?: Long.MAX_VALUE }
                .thenBy { it.ultimoPercentual ?: 0 }
                .thenBy { it.nome.lowercase() }
        )

    private fun pesoDaFaixa(unidade: UnidadeNaCarteira): Int {
        val envelhecida = (unidade.diasSemVisita ?: Long.MAX_VALUE) > DIAS_SEM_VISITA
        return when (unidade.faixa) {
            FaixaDeConformidade.CRITICA -> 0
            null, FaixaDeConformidade.ATENCAO -> 1
            FaixaDeConformidade.ADEQUADA, FaixaDeConformidade.EXCELENTE -> if (envelhecida) 1 else 2
        }
    }
}

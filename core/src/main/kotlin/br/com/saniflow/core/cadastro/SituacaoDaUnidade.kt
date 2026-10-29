package br.com.saniflow.core.cadastro

import br.com.saniflow.core.checklist.FaixaDeConformidade
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Unidade
import br.com.saniflow.core.painel.Carteira
import br.com.saniflow.core.painel.UnidadeNaCarteira

/**
 * O que cada cozinha da carteira pede agora, como a troca de unidade mostra.
 *
 * A ordem e o nível de risco são os da carteira do Início ([Carteira.porRisco]):
 * as duas telas mostram as mesmas unidades na mesma sequência. Aqui só se
 * acrescenta o que o cartão precisa a mais — o progresso da visita aberta e as
 * frases de cada pendência.
 */
data class SituacaoDaUnidade(
    val unidade: Unidade,
    val visita: VisitaEmCurso? = null,
    val lotesVencidos: Int = 0,
    val lotesVencemEm48h: Int = 0,
    val naoConformidadesAbertas: Int = 0,
    /** Nota da última visita encerrada; nula sem visita encerrada. */
    val ultimoPercentual: Int? = null,
    /** Dias desde a última visita encerrada; nulo sem visita encerrada. */
    val diasSemVisita: Long? = null,
    val emUso: Boolean = false
) {
    /** A mesma unidade como a carteira do Início a enxerga. */
    fun naCarteira(): UnidadeNaCarteira = UnidadeNaCarteira(
        unidadeId = unidade.id,
        nome = unidade.nome,
        ultimoPercentual = ultimoPercentual,
        acoesAbertas = naoConformidadesAbertas,
        diasSemVisita = diasSemVisita,
        visitaEmAndamento = visita != null,
        lotesVencidos = lotesVencidos,
        lotesVencemEm48h = lotesVencemEm48h
    )

    val estado: EstadoDaUnidade
        get() = when {
            visita != null -> EstadoDaUnidade.VISITA_EM_ANDAMENTO
            Carteira.nivelDeRisco(naCarteira()) < 2 -> EstadoDaUnidade.ATENCAO
            else -> EstadoDaUnidade.EM_DIA
        }

    /** O que pesa no risco, em frases prontas para o cartão, da mais grave para a menos grave. */
    val pendencias: List<Pendencia>
        get() = buildList {
            if (lotesVencidos > 0) add(Pendencia(Gravidade.CRITICA,
                plural(lotesVencidos, "lote vencido", "lotes vencidos")))
            val faixa = ultimoPercentual?.let(FaixaDeConformidade::de)
            if (faixa == FaixaDeConformidade.CRITICA) add(Pendencia(Gravidade.CRITICA, "Última nota $ultimoPercentual%"))
            if (naoConformidadesAbertas > 0) add(Pendencia(Gravidade.ALERTA,
                plural(naoConformidadesAbertas, "não conformidade aberta", "não conformidades abertas")))
            if (lotesVencemEm48h > 0) add(Pendencia(Gravidade.ALERTA,
                if (lotesVencemEm48h == 1) "1 lote vence em 48 h" else "$lotesVencemEm48h lotes vencem em 48 h"))
            if (faixa == FaixaDeConformidade.ATENCAO) add(Pendencia(Gravidade.ALERTA, "Última nota $ultimoPercentual%"))
            when {
                diasSemVisita == null -> add(Pendencia(Gravidade.ALERTA, "Sem visita encerrada"))
                diasSemVisita > Carteira.DIAS_SEM_VISITA -> add(Pendencia(Gravidade.ALERTA, "Sem visita há $diasSemVisita dias"))
            }
        }

    data class Pendencia(val gravidade: Gravidade, val texto: String)

    enum class Gravidade { CRITICA, ALERTA }

    private fun plural(n: Int, um: String, varios: String) = if (n == 1) "1 $um" else "$n $varios"
}

/** Visita aberta na unidade: o que já foi respondido do roteiro. */
data class VisitaEmCurso(val visitaId: Id, val respondidos: Int, val total: Int) {
    val progresso: Float get() = if (total <= 0) 0f else (respondidos.toFloat() / total).coerceIn(0f, 1f)
}

enum class EstadoDaUnidade(val rotulo: String) {
    VISITA_EM_ANDAMENTO("Visita em andamento"),
    ATENCAO("Atenção"),
    EM_DIA("Tudo em dia")
}

object CarteiraDeUnidades {

    /** A ordem da carteira do Início, para as duas telas contarem a mesma história. */
    fun ordenar(situacoes: List<SituacaoDaUnidade>): List<SituacaoDaUnidade> {
        val porId = situacoes.associateBy { it.unidade.id }
        return Carteira.porRisco(situacoes.map { it.naCarteira() }).mapNotNull { porId[it.unidadeId] }
    }

    /** Linha sob o título: quantas cozinhas pedem atenção. */
    fun resumo(situacoes: List<SituacaoDaUnidade>): String {
        val pedem = situacoes.count { it.estado != EstadoDaUnidade.EM_DIA }
        return when {
            situacoes.isEmpty() -> ""
            pedem == 0 -> if (situacoes.size == 1) "Tudo em dia" else "Tudo em dia nas ${situacoes.size} cozinhas"
            pedem == 1 -> "1 pede atenção"
            else -> "$pedem pedem atenção"
        }
    }

    /** A partir daqui a lista com busca vence o carrossel como primeira vista. */
    const val LIMITE_DO_CARROSSEL = 8

    /** Busca por nome, cidade ou tipo de cozinha, sem acento e sem caixa. */
    fun filtrar(situacoes: List<SituacaoDaUnidade>, termo: String): List<SituacaoDaUnidade> {
        val busca = normalizar(termo.trim())
        if (busca.isEmpty()) return situacoes
        return situacoes.filter { s ->
            listOfNotNull(s.unidade.nome, s.unidade.municipio, s.unidade.segmento.rotulo)
                .any { normalizar(it).contains(busca) }
        }
    }

    private fun normalizar(texto: String): String =
        java.text.Normalizer.normalize(texto, java.text.Normalizer.Form.NFD)
            .replace(Regex("\\p{M}+"), "").lowercase()
}

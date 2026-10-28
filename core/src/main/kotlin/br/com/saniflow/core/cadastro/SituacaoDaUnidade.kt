package br.com.saniflow.core.cadastro

import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Unidade

/**
 * O que cada cozinha da carteira pede agora.
 *
 * A escolha de unidade mostra as cozinhas em ordem de urgência e diz, em frase
 * curta, por que cada uma está ali. A regra mora no núcleo para o iPhone ordenar
 * e escrever igual ao Android.
 */
data class SituacaoDaUnidade(
    val unidade: Unidade,
    val visita: VisitaEmCurso? = null,
    val lotesVencidos: Int = 0,
    val lotesVencemEm48h: Int = 0,
    val naoConformidadesAbertas: Int = 0,
    val emUso: Boolean = false
) {
    val estado: EstadoDaUnidade
        get() = when {
            visita != null -> EstadoDaUnidade.VISITA_EM_ANDAMENTO
            lotesVencidos + lotesVencemEm48h + naoConformidadesAbertas > 0 -> EstadoDaUnidade.ATENCAO
            else -> EstadoDaUnidade.EM_DIA
        }

    /** Pendências em frases prontas para a tela, da mais grave para a menos grave. */
    val pendencias: List<Pendencia>
        get() = buildList {
            if (lotesVencidos > 0) add(Pendencia(Gravidade.CRITICA,
                plural(lotesVencidos, "lote vencido", "lotes vencidos")))
            if (naoConformidadesAbertas > 0) add(Pendencia(Gravidade.ALERTA,
                plural(naoConformidadesAbertas, "não conformidade aberta", "não conformidades abertas")))
            if (lotesVencemEm48h > 0) add(Pendencia(Gravidade.ALERTA,
                if (lotesVencemEm48h == 1) "1 lote vence em 48 h" else "$lotesVencemEm48h lotes vencem em 48 h"))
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

    /**
     * Visita aberta primeiro (é trabalho começado), depois quem tem lote vencido,
     * depois as demais pendências, por fim as cozinhas em dia. No empate, a
     * unidade em uso e então o nome.
     */
    fun ordenar(situacoes: List<SituacaoDaUnidade>): List<SituacaoDaUnidade> =
        situacoes.sortedWith(
            compareBy<SituacaoDaUnidade> { if (it.visita != null) 0 else if (it.lotesVencidos > 0) 1 else if (it.estado == EstadoDaUnidade.ATENCAO) 2 else 3 }
                .thenByDescending { it.lotesVencidos + it.naoConformidadesAbertas + it.lotesVencemEm48h }
                .thenByDescending { it.emUso }
                .thenBy { it.unidade.nome.lowercase() }
        )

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

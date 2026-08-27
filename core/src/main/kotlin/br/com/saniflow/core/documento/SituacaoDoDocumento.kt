package br.com.saniflow.core.documento

import br.com.saniflow.core.modelo.Documento
import java.time.LocalDate

/**
 * Situação de um documento da unidade.
 *
 * O site promete "controle de vencimento" e "alerta de renovação". Documento
 * vencido é o achado mais barato que um fiscal encontra: não exige medir nada,
 * não exige testemunha, e derruba a unidade sozinho. O laudo de potabilidade da
 * água é o caso clássico — semestral, e ninguém lembra.
 *
 * As faixas não são as mesmas das validades de alimento, e é de propósito.
 * Renovar um laudo laboratorial leva semanas: avisar com sete dias, como se faz
 * com um purê, seria avisar tarde demais para adiantar alguma coisa.
 */
enum class SituacaoDoDocumento(val rotulo: String, val ordemDeUrgencia: Int) {
    VENCIDO("Vencido", 0),
    VENCE_EM_30_DIAS("Renovar agora", 1),
    VENCE_EM_90_DIAS("Renovação próxima", 2),
    VIGENTE("Vigente", 3),
    SEM_VALIDADE("Sem prazo", 4);

    val exigeAcao: Boolean get() = this == VENCIDO || this == VENCE_EM_30_DIAS

    companion object {
        const val DIAS_PARA_RENOVAR = 30L
        const val DIAS_DE_AVISO = 90L

        fun de(documento: Documento, hoje: LocalDate): SituacaoDoDocumento {
            val dias = documento.diasParaVencer(hoje) ?: return SEM_VALIDADE
            return when {
                dias < 0 -> VENCIDO
                dias <= DIAS_PARA_RENOVAR -> VENCE_EM_30_DIAS
                dias <= DIAS_DE_AVISO -> VENCE_EM_90_DIAS
                else -> VIGENTE
            }
        }
    }
}

/**
 * Um documento com a situação já calculada, pronto para a lista.
 *
 * `versoesAnteriores` é contagem e não lista: a tela mostra "3ª versão" e abre o
 * histórico sob demanda. Carregar todas as versões de todos os documentos para
 * desenhar uma lista é como uma tela de unidade com quarenta POPs fica lenta.
 */
data class DocumentoNaLista(
    val documento: Documento,
    val situacao: SituacaoDoDocumento,
    val diasParaVencer: Long?,
    val versoesAnteriores: Int
) {
    /** `vencido há 12 dias`, `renovar em 8 dias`, `vigente`. */
    fun rotuloDePrazo(): String = when {
        diasParaVencer == null -> "sem prazo"
        diasParaVencer < 0 -> "vencido há ${-diasParaVencer} ${plural(-diasParaVencer, "dia", "dias")}"
        diasParaVencer == 0L -> "vence hoje"
        else -> "renovar em $diasParaVencer ${plural(diasParaVencer, "dia", "dias")}"
    }

    private fun plural(n: Long, um: String, muitos: String) = if (n == 1L) um else muitos
}

/**
 * Documentos da unidade, ordenados por urgência.
 *
 * A ordem é a da enumeração, e não a alfabética nem a de emissão: quem abre esta
 * tela quer saber o que está para vencer, não encontrar um documento específico.
 * Para encontrar existe a busca.
 */
object PastaDaUnidade {

    fun montar(documentos: List<Documento>, hoje: LocalDate): List<DocumentoNaLista> {
        // Uma versão substitui a anterior: a lista mostra a vigente de cada
        // linhagem, com a contagem do que veio antes.
        val substituidos = documentos.mapNotNull { it.substituiVersao }.toSet()
        val vigentes = documentos.filter { it.id !in substituidos }

        return vigentes
            .map { documento ->
                DocumentoNaLista(
                    documento = documento,
                    situacao = SituacaoDoDocumento.de(documento, hoje),
                    diasParaVencer = documento.diasParaVencer(hoje),
                    versoesAnteriores = documento.versao - 1
                )
            }
            .sortedWith(
                compareBy(
                    { it.situacao.ordemDeUrgencia },
                    { it.diasParaVencer ?: Long.MAX_VALUE },
                    { it.documento.titulo }
                )
            )
    }

    /** Quantos exigem ação agora — o número que aparece no resumo da unidade. */
    fun pendencias(documentos: List<Documento>, hoje: LocalDate): Int =
        montar(documentos, hoje).count { it.situacao.exigeAcao }
}

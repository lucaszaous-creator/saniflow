package br.com.saniflow.core.painel

import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.SituacaoCompromisso
import br.com.saniflow.core.modelo.TipoCompromisso
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.temporal.TemporalAdjusters

/**
 * O cartão «Equipe»: o que a responsável técnica delegou nesta semana.
 *
 * Não lista os compromissos — a Agenda faz isso. Diz quantos são, quem vai e
 * quantos ainda esperam confirmação, que é o que pede uma mensagem para alguém.
 */
data class EquipeDaSemana(
    val compromissos: Int,
    val aguardandoConfirmacao: Int,
    /** Nomes de quem recebeu compromisso, na ordem do primeiro compromisso. */
    val pessoas: List<String>,
    /** Todos são visita técnica ou reinspeção: a frase pode dizer «visitas». */
    val soVisitas: Boolean
) {
    /** `4 visitas delegadas esta semana`. */
    fun titulo(): String {
        val nome = when {
            soVisitas && compromissos == 1 -> "visita delegada"
            soVisitas -> "visitas delegadas"
            compromissos == 1 -> "compromisso delegado"
            else -> "compromissos delegados"
        }
        return "$compromissos $nome esta semana"
    }

    /** `1 aguardando confirmação`; nulo quando todos já confirmaram. */
    fun rotuloDeConfirmacao(): String? = when (aguardandoConfirmacao) {
        0 -> null
        else -> "$aguardandoConfirmacao aguardando confirmação"
    }

    companion object {
        /**
         * Compromissos de outras pessoas na semana corrente, de segunda a domingo.
         *
         * Cancelado não conta: delegar e desmarcar não é trabalho da equipe. Devolve
         * nulo quando não há nada delegado — o cartão some, como os alertas.
         */
        fun de(eu: Id, compromissos: List<CompromissoNoPainel>, hoje: LocalDate): EquipeDaSemana? {
            val inicio = hoje.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))
            val fim = inicio.plusDays(6)
            val delegados = compromissos
                .filter { it.profissionalId != eu && it.situacao != SituacaoCompromisso.CANCELADA }
                .filter { it.quando.toLocalDate() in inicio..fim }
                .sortedBy { it.quando }
            if (delegados.isEmpty()) return null
            return EquipeDaSemana(
                compromissos = delegados.size,
                aguardandoConfirmacao = delegados.count { it.situacao == SituacaoCompromisso.AGENDADA },
                pessoas = delegados.mapNotNull { it.nomeDoProfissional }.distinct(),
                soVisitas = delegados.all { it.tipo == TipoCompromisso.VISITA_TECNICA || it.tipo == TipoCompromisso.REINSPECAO }
            )
        }
    }
}

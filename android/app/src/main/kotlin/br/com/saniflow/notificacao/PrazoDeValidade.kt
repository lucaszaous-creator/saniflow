package br.com.saniflow.notificacao

import java.time.LocalDateTime
import java.time.temporal.ChronoUnit

/**
 * O prazo do lote no texto do alerta de validade.
 *
 * Na lista do aplicativo, `1d` cabe na coluna e se lê junto do resto. Na
 * notificação, sozinho na tela de bloqueio, não diz se o lote vence amanhã
 * cedo ou amanhã à noite — e é essa hora que decide se a cozinha usa o lote no
 * almoço ou dá baixa agora.
 */
object PrazoDeValidade {

    /** `vence hoje às 18:00`, `vence amanhã às 11:30`, `vence em 3 dias, 08/11`, `venceu ontem às 22:00`. */
    fun rotulo(venceEm: LocalDateTime, agora: LocalDateTime): String {
        val dias = ChronoUnit.DAYS.between(agora.toLocalDate(), venceEm.toLocalDate())
        val hora = "%02d:%02d".format(venceEm.hour, venceEm.minute)
        val data = "%02d/%02d".format(venceEm.dayOfMonth, venceEm.monthValue)
        return when {
            dias < -1 -> "venceu em $data"
            dias == -1L -> "venceu ontem às $hora"
            dias == 0L && venceEm.isBefore(agora) -> "venceu hoje às $hora"
            dias == 0L -> "vence hoje às $hora"
            dias == 1L -> "vence amanhã às $hora"
            else -> "vence em $dias dias, $data"
        }
    }
}

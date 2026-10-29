package br.com.saniflow.core.escala

import br.com.saniflow.core.modelo.Turno
import java.time.LocalDate
import java.time.LocalDateTime

/**
 * Quando a pessoa pode tocar em «Estou no turno» (item 13 de
 * docs/plano-ondas-1-4.md).
 *
 * Não é registro de ponto (Portaria MTP 671/2021): é a confirmação de que a
 * pessoa escalada chegou ao turno, para saber quem estava na cozinha. Não há
 * saída, intervalo nem cálculo de horas.
 *
 * Os turnos são os de [Turno.de]: Manhã antes das 12 h, Tarde das 12 h às 18 h,
 * Noite depois das 18 h. A confirmação abre uma hora antes do início (11 h para
 * a Tarde, 17 h para a Noite) e fecha no fim do turno, sempre no dia escalado e
 * na hora local da unidade. O servidor confere a mesma regra
 * (`app_private.shift_window_open`) com a hora dele; o app só usa esta conta para
 * mostrar o botão certo, inclusive sem rede.
 */
object PresencaNoTurno {

    enum class Situacao { CONFIRMADA, PODE_CONFIRMAR, AINDA_NAO_ABRIU, JA_PASSOU }

    /** Hora (inclusiva) em que a confirmação abre e hora (exclusiva) em que fecha. */
    fun janela(turno: Turno): IntRange = when (turno) {
        Turno.MANHA -> 0 until 12
        Turno.TARDE -> 11 until 18
        Turno.NOITE -> 17 until 24
    }

    fun situacao(turno: Turno, dia: LocalDate, confirmada: Boolean, agora: LocalDateTime): Situacao {
        if (confirmada) return Situacao.CONFIRMADA
        val hoje = agora.toLocalDate()
        return when {
            dia.isAfter(hoje) -> Situacao.AINDA_NAO_ABRIU
            dia.isBefore(hoje) -> Situacao.JA_PASSOU
            agora.hour in janela(turno) -> Situacao.PODE_CONFIRMAR
            agora.hour < janela(turno).first -> Situacao.AINDA_NAO_ABRIU
            else -> Situacao.JA_PASSOU
        }
    }

    /** A frase ao lado do turno na «Minha escala». */
    fun frase(turno: Turno, situacao: Situacao, confirmadaAs: String? = null): String = when (situacao) {
        Situacao.CONFIRMADA -> if (confirmadaAs != null) "Presença confirmada às $confirmadaAs" else "Presença confirmada"
        Situacao.PODE_CONFIRMAR -> "Confirme quando chegar"
        Situacao.AINDA_NAO_ABRIU -> "Confirmação abre às ${"%02d".format(janela(turno).first)}h no dia"
        Situacao.JA_PASSOU -> "Sem confirmação de presença"
    }
}

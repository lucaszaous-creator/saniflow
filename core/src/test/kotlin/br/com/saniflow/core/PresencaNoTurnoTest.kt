package br.com.saniflow.core

import br.com.saniflow.core.escala.PresencaNoTurno
import br.com.saniflow.core.escala.PresencaNoTurno.Situacao
import br.com.saniflow.core.modelo.Turno
import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals

class PresencaNoTurnoTest {

    private val dia = LocalDate.of(2026, 11, 3)
    private fun as_(hora: Int, minuto: Int = 0, d: LocalDate = dia) = d.atTime(hora, minuto)

    @Test
    fun `janela abre uma hora antes e fecha no fim do turno, como o servidor`() {
        assertEquals(Situacao.PODE_CONFIRMAR, PresencaNoTurno.situacao(Turno.MANHA, dia, false, as_(6)))
        assertEquals(Situacao.JA_PASSOU, PresencaNoTurno.situacao(Turno.MANHA, dia, false, as_(12)))
        assertEquals(Situacao.AINDA_NAO_ABRIU, PresencaNoTurno.situacao(Turno.TARDE, dia, false, as_(10, 59)))
        assertEquals(Situacao.PODE_CONFIRMAR, PresencaNoTurno.situacao(Turno.TARDE, dia, false, as_(11)))
        assertEquals(Situacao.JA_PASSOU, PresencaNoTurno.situacao(Turno.TARDE, dia, false, as_(18)))
        assertEquals(Situacao.PODE_CONFIRMAR, PresencaNoTurno.situacao(Turno.NOITE, dia, false, as_(17)))
        assertEquals(Situacao.PODE_CONFIRMAR, PresencaNoTurno.situacao(Turno.NOITE, dia, false, as_(23, 59)))
    }

    @Test
    fun `so vale no dia escalado e confirmada vence tudo`() {
        assertEquals(Situacao.AINDA_NAO_ABRIU, PresencaNoTurno.situacao(Turno.MANHA, dia.plusDays(1), false, as_(8)))
        assertEquals(Situacao.JA_PASSOU, PresencaNoTurno.situacao(Turno.NOITE, dia.minusDays(1), false, as_(1)))
        assertEquals(Situacao.CONFIRMADA, PresencaNoTurno.situacao(Turno.TARDE, dia.minusDays(3), true, as_(9)))
    }

    @Test
    fun `frases dizem o que fazer sem falar em ponto`() {
        assertEquals("Confirmação abre às 11h no dia", PresencaNoTurno.frase(Turno.TARDE, Situacao.AINDA_NAO_ABRIU))
        assertEquals("Presença confirmada às 06:58", PresencaNoTurno.frase(Turno.MANHA, Situacao.CONFIRMADA, "06:58"))
        assertEquals("Confirme quando chegar", PresencaNoTurno.frase(Turno.NOITE, Situacao.PODE_CONFIRMAR))
        Situacao.entries.forEach { s -> Turno.entries.forEach { t ->
            val f = PresencaNoTurno.frase(t, s).lowercase()
            assert("ponto" !in f && "jornada" !in f) { f }
        } }
    }
}

package br.com.saniflow

import br.com.saniflow.dados.MeusTreinamentos
import br.com.saniflow.dados.RotuloDoTreinamento
import br.com.saniflow.dados.SituacaoDoTreinamento
import br.com.saniflow.dados.Treinamentos
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.time.LocalDate

/** O app lê o mesmo JSON do portal; as frases de situação batem com treinamentos.js. */
class TreinamentosTest {
    private val catalogo = Treinamentos.decodificar(File("../../site/portal/dados/treinamentos.json").readText())
    private val hoje = LocalDate.of(2026, 10, 28)

    @Test fun lerOCatalogoDoPortal() {
        assertEquals(6, catalogo.cursos.size)
        val c = catalogo.curso("temperaturas-seguras")!!
        assertEquals(80, c.notaMinima)
        assertTrue(c.questionario.perguntas.all { it.correta in it.alternativas.indices })
        val certas = c.questionario.perguntas.associate { it.id to it.correta }
        assertEquals(c.questionario.perguntas.size, Treinamentos.acertosLocais(c, certas))
    }

    @Test fun frasesDaSituacao() {
        fun r(s: SituacaoDoTreinamento) = Treinamentos.rotulo(s, hoje)
        assertEquals("Em dia", r(SituacaoDoTreinamento("x", "em-dia", validoAte = "2027-10-28")).texto)
        assertEquals("Vence em 3 dias", r(SituacaoDoTreinamento("x", "em-dia", validoAte = "2026-10-31")).texto)
        assertEquals("Vencido", r(SituacaoDoTreinamento("x", "vencido", validoAte = "2026-01-01")).texto)
        assertEquals("Pendente", r(SituacaoDoTreinamento("x", "pendente", atribuido = true)).texto)
        assertEquals(RotuloDoTreinamento.Tom.CRITICO, r(SituacaoDoTreinamento("x", "pendente", atribuido = true, prazo = "2026-10-01")).tom)
        assertEquals("Opcional", r(SituacaoDoTreinamento("x", "disponivel")).texto)
        val meus = MeusTreinamentos("2026-10-28", listOf(SituacaoDoTreinamento("a", "pendente"), SituacaoDoTreinamento("b", "vencido", validoAte = "2026-01-01"),
            SituacaoDoTreinamento("c", "em-dia", validoAte = "2027-10-28"), SituacaoDoTreinamento("d", "disponivel")))
        assertEquals(2, Treinamentos.pedemAcao(meus, hoje))
    }
}

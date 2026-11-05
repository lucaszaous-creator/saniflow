package br.com.saniflow

import br.com.saniflow.core.cadastro.CategoriasDeProduto
import br.com.saniflow.core.lote.GeradorDeLote
import br.com.saniflow.core.modelo.TipoDeMovimento
import br.com.saniflow.dados.Semente
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.LocalTime

/**
 * A demonstração é por onde a revisão das lojas entra no app: precisa ser
 * coerente em qualquer dia em que for aberta.
 */
class SementeTest {
    private val hoje = LocalDate.of(2026, 11, 5)

    @Test
    fun `todo produto da demonstracao esta numa categoria de partida`() {
        val fora = Semente.produtos().mapNotNull { it.categoria }.filter { it !in CategoriasDeProduto.PADRAO }
        assertEquals(emptyList<String>(), fora)
    }

    @Test
    fun `lote nasce da regra do produto e o codigo e do dia da manipulacao`() {
        val produtos = Semente.produtos().associateBy { it.id }
        val lotes = Semente.lotes(hoje)
        assertEquals(6, lotes.size)
        lotes.forEach { lote ->
            val regra = produtos.getValue(lote.produtoId).regras.getValue(lote.validade.conservacao)
            assertEquals(lote.codigo, regra.aplicar(lote.validade.manipuladoEm), lote.validade.venceEm)
            assertTrue(lote.codigo, GeradorDeLote.valido(lote.codigo))
            val dia = lote.validade.manipuladoEm.toLocalDate()
            assertTrue(lote.codigo, lote.codigo.startsWith("L-%02d%02d-".format(dia.dayOfMonth, dia.monthValue)))
            assertEquals(lote.codigo, lote.validade.manipuladoEm.atZone(java.time.ZoneId.systemDefault()).toInstant(), lote.autoria.em)
        }
        assertEquals("códigos únicos", lotes.size, lotes.map { it.codigo }.toSet().size)
        // Um vencido, um que vence hoje e um amanhã: o que o controle de validade mostra.
        val vencimentos = lotes.associate { it.id.valor to it.validade.venceEm }
        assertEquals(hoje.minusDays(1).atTime(LocalTime.of(23, 59)), vencimentos["lote-bechamel"])
        assertEquals(hoje.atTime(LocalTime.of(23, 59)), vencimentos["lote-carne"])
        assertEquals(hoje.plusDays(1).atTime(LocalTime.of(23, 59)), vencimentos["lote-pure"])
    }

    @Test
    fun `historico do lote conta as etiquetas emitidas`() {
        Semente.lotes(hoje).forEach { lote ->
            val movimentos = Semente.movimentosDoLote(lote)
            assertEquals(lote.codigo, listOf(TipoDeMovimento.ETIQUETA_EMITIDA, TipoDeMovimento.ETIQUETA_EMITIDA, TipoDeMovimento.ARMAZENADO), movimentos.map { it.tipo })
            assertEquals("${lote.codigo} · ${lote.nomeDoProduto}", movimentos[0].detalhe)
            assertTrue(movimentos[1].detalhe!!, movimentos[1].detalhe!!.contains("${lote.etiquetasImpressas} cópias"))
            assertEquals(lote.nomeDoLocal, movimentos[2].detalhe)
            assertTrue(movimentos.all { it.loteId == lote.id && !it.autoria.em.isBefore(lote.autoria.em) })
            assertEquals(movimentos.size, movimentos.map { it.id }.toSet().size)
        }
    }
}

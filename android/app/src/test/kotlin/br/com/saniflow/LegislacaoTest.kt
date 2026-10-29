package br.com.saniflow

import br.com.saniflow.dados.FiltroDeEsfera
import br.com.saniflow.dados.FiltroDeSituacao
import br.com.saniflow.dados.Legislacao
import br.com.saniflow.dados.SituacaoDaNorma
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.time.LocalDate

/** O app lê o mesmo JSON do portal; a regra de situação e os filtros batem com legislacao.js. */
class LegislacaoTest {
    private val catalogo = Legislacao.decodificar(File("../../site/portal/dados/legislacao.json").readText())
    private val antes = LocalDate.of(2026, 10, 28)
    private val depois = LocalDate.of(2027, 2, 1)
    private fun norma(id: String) = catalogo.normas.single { it.id == id }

    @Test fun cvs3PassaAValerECvs5DeixaDeValerNaMesmaData() {
        assertEquals("Passa a valer em 01/02/2027", Legislacao.situacaoEm(norma("portaria-cvs-3-2026-sp"), antes).rotulo)
        assertEquals("Vigente até 31/01/2027", Legislacao.situacaoEm(norma("portaria-cvs-5-2013-sp"), antes).rotulo)
        assertEquals("Vigente desde 01/02/2027", Legislacao.situacaoEm(norma("portaria-cvs-3-2026-sp"), depois).rotulo)
        assertEquals(SituacaoDaNorma.Chave.REVOGADA, Legislacao.situacaoEm(norma("portaria-cvs-5-2013-sp"), depois).chave)
        assertEquals("Revogada", Legislacao.situacaoEm(norma("resolucao-cd-fnde-6-2020"), antes).rotulo)
    }

    @Test fun filtrosCombinamEsferaSituacaoTemaEBusca() {
        val todas = Legislacao.filtrar(catalogo, "", FiltroDeEsfera.TODAS, null, FiltroDeSituacao.TODAS, antes)
        assertEquals(catalogo.normas.size, todas.size)
        assertTrue("revogadas ficam no fim", todas.takeLast(2).all { it.second.chave == SituacaoDaNorma.Chave.REVOGADA })
        assertEquals(3, Legislacao.filtrar(catalogo, "", FiltroDeEsfera.ESTADUAL, null, FiltroDeSituacao.TODAS, antes).size)
        assertEquals(listOf("portaria-cvs-3-2026-sp"),
            Legislacao.filtrar(catalogo, "", FiltroDeEsfera.ESTADUAL, "agua", FiltroDeSituacao.MUDANCA, antes).map { it.first.id })
        // A RS 799 é "complementar à RDC 216/2004" e aparece junto.
        assertEquals(listOf("rdc-216-2004", "portaria-ses-rs-799-2023"), Legislacao.filtrar(catalogo, "rdc216", FiltroDeEsfera.TODAS, null, FiltroDeSituacao.TODAS, antes).map { it.first.id })
        assertEquals(listOf("portaria-cvs-3-2026-sp", "portaria-cvs-5-2013-sp"), Legislacao.proximasMudancas(catalogo, antes).map { it.id })
        assertTrue(Legislacao.proximasMudancas(catalogo, depois).isEmpty())
    }
}

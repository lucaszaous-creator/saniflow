package br.com.saniflow.core

import br.com.saniflow.core.relatorio.IdentidadeDoRelatorio
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class IdentidadeDoRelatorioTest {

    @Test
    fun `versao zero mantem o cabecalho padrao do Bopra`() {
        val padrao = IdentidadeDoRelatorio(nomeDeExibicao = "Empresa", versao = 0)
        assertFalse(padrao.personalizada)
        assertEquals("Bopra" to "Página 2", padrao.rodapeDaPagina(2))
    }

    @Test
    fun `identidade personalizada assina o rodape e junta registro e contato`() {
        val id = IdentidadeDoRelatorio("Nutri Consultoria", registro = " CRN-3 12345 ", contato = "(11) 4000-0000",
            rodape = "Assessoria técnica", versao = 3)
        assertTrue(id.personalizada)
        assertEquals("CRN-3 12345 · (11) 4000-0000", id.linhaDeContato)
        assertEquals("Assessoria técnica" to "Gerado com Bopra · Página 1", id.rodapeDaPagina(1))
        assertEquals("Nutri Consultoria", id.copy(rodape = "").rodapeDaPagina(1).first)
        assertEquals("(11) 4000-0000", id.copy(registro = "").linhaDeContato)
    }

    @Test
    fun `hash do logo precisa ser sha256 em hexadecimal minusculo`() {
        assertTrue(IdentidadeDoRelatorio.hashValido("a".repeat(64)))
        assertFalse(IdentidadeDoRelatorio.hashValido("A".repeat(64)))
        assertFalse(IdentidadeDoRelatorio.hashValido("../../logo"))
        assertFalse(IdentidadeDoRelatorio.hashValido(null))
    }
}

package br.com.saniflow

import br.com.saniflow.dados.rede.unidadeDoLoteNoContrato
import org.junit.Assert.*
import org.junit.Test

class UnidadeDoLoteNoContratoTest {
    @Test fun todasAsOpcoesDaTelaTemUnidadeValidaNoServidor() {
        assertEquals(listOf("UNIDADE", "UNIDADE", "GRAMA", "QUILO", "MILILITRO", "LITRO"),
            listOf("un.", "porções", "g", "kg", "ml", "L").map(::unidadeDoLoteNoContrato))
        assertEquals("QUILO", unidadeDoLoteNoContrato("QUILO"))
    }
    @Test fun unidadeDesconhecidaNaoViraUnidadeDiferenteSilenciosamente() {
        assertTrue(runCatching { unidadeDoLoteNoContrato("balde") }.isFailure)
    }
}

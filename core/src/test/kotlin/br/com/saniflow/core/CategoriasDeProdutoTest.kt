package br.com.saniflow.core

import br.com.saniflow.core.cadastro.CategoriasDeProduto
import kotlin.test.Test
import kotlin.test.assertEquals

class CategoriasDeProdutoTest {
    @Test
    fun `as de partida primeiro e as da cozinha depois, sem repetir`() {
        val lista = CategoriasDeProduto.sugeridas(listOf("Saladas", "Molhos", " ", "Bebidas", "Saladas"))
        assertEquals(CategoriasDeProduto.PADRAO + listOf("Bebidas", "Saladas"), lista)
    }

    @Test
    fun `mesma lista do portal`() {
        val portal = java.io.File("../site/portal/portal.js").readText()
        val trecho = Regex("""const CATEGORIAS_PADRAO=\[([^\]]*)\]""").find(portal)?.groupValues?.get(1).orEmpty()
        assertEquals(CategoriasDeProduto.PADRAO, Regex("'([^']*)'").findAll(trecho).map { it.groupValues[1] }.toList())
    }

    @Test
    fun `mesma lista do iOS`() {
        val swift = java.io.File("../ios/SaniflowKit/Sources/SaniflowKit/Cadastro/CategoriasDeProduto.swift").readText()
        val trecho = Regex("""padrao: \[String\] = \[([^\]]*)\]""").find(swift)?.groupValues?.get(1).orEmpty()
        assertEquals(CategoriasDeProduto.PADRAO, Regex("\"([^\"]*)\"").findAll(trecho).map { it.groupValues[1] }.toList())
    }
}

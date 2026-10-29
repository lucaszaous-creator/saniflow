package br.com.saniflow

import br.com.saniflow.core.alergenos.MatrizDeAlergenos
import br.com.saniflow.core.ficha.Alergenico
import br.com.saniflow.core.ficha.FichaTecnica
import br.com.saniflow.core.ficha.IngredienteDaFicha
import br.com.saniflow.core.ficha.Insumo
import br.com.saniflow.core.modelo.Dinheiro
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Preco
import br.com.saniflow.core.modelo.Quantidade
import br.com.saniflow.core.modelo.UnidadeDeMedida
import br.com.saniflow.telas.ModeloDeAlergenos
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** A tela de alérgenos (G11) passa o cadastro local para a regra do núcleo sem perder versão, arquivo nem insumo. */
class AlergenosNoAparelhoTest {

    private val unidade = Id("u")
    private val quilo = Quantidade(1.0, UnidadeDeMedida.QUILO)
    private fun insumo(id: String, contem: Set<Alergenico> = emptySet(), pode: Set<Alergenico> = emptySet()) =
        Insumo(id = Id(id), nome = id, preco = Preco(Dinheiro(100), quilo), alergenicos = contem, podeConter = pode)
    private fun ficha(id: String, nome: String, versao: Int, insumos: List<String>, substitui: String? = null) =
        FichaTecnica(id = Id(id), unidadeId = unidade, nome = nome, versao = versao, porcoes = 4, rendimento = quilo,
            ingredientes = insumos.map { IngredienteDaFicha(Id(it), it, quilo) }, substituiVersao = substitui?.let(::Id))

    @Test
    fun `versao vigente, arquivada fora e insumo apagado deixa a ficha incompleta`() {
        val insumos = listOf(insumo("farinha", setOf(Alergenico.TRIGO), setOf(Alergenico.SOJA)), insumo("leite", setOf(Alergenico.LEITE)))
        val fichas = listOf(
            ficha("p1", "Pão", 1, listOf("farinha", "leite")),
            ficha("p2", "Pão", 2, listOf("farinha"), substitui = "p1"),
            ficha("pudim", "Pudim", 1, listOf("leite")),
            ficha("bolo", "Bolo", 1, listOf("farinha", "apagado"))
        )
        val m = ModeloDeAlergenos.matrizDe(fichas, setOf(Id("pudim")), insumos)
        assertEquals(listOf("Bolo", "Pão"), m.linhas.map { it.nome })
        val pao = m.linhas.single { it.nome == "Pão" }
        assertEquals(2, pao.versao)
        assertEquals(listOf("GLUTEN", "TRIGO"), pao.contem)
        assertEquals(listOf("SOJA"), pao.podeConter)
        assertTrue(m.linhas.single { it.nome == "Bolo" }.incompleta)
        assertEquals(listOf("Pão"), m.sem(listOf("LEITE")).map { it.nome })
        assertEquals(emptyList<String>(), m.sem(listOf(MatrizDeAlergenos.GLUTEN)).map { it.nome })
    }
}

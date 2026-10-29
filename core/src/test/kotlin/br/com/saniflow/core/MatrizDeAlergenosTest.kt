package br.com.saniflow.core

import br.com.saniflow.core.alergenos.MatrizDeAlergenos
import br.com.saniflow.core.alergenos.MatrizDeAlergenos.Marca
import br.com.saniflow.core.appcc.JsonSimples
import br.com.saniflow.core.appcc.lista
import br.com.saniflow.core.appcc.objetos
import br.com.saniflow.core.appcc.texto
import br.com.saniflow.core.appcc.textoOuNulo
import br.com.saniflow.core.appcc.textos
import br.com.saniflow.core.ficha.Alergenico
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

@Suppress("UNCHECKED_CAST")
class MatrizDeAlergenosTest {

    private val arquivo = JsonSimples.ler(checkNotNull(javaClass.getResource("/alergenos-casos.json")).readText()) as Map<String, Any?>

    /** A mesma tabela que a API e o portal conferem (api/test/alergenos.test.js). */
    @Test
    fun `casos compartilhados com a API e o portal`() {
        val casos = arquivo.objetos("casos")
        assertEquals(5, casos.size)
        for (caso in casos) {
            val nome = caso.texto("nome")
            val insumos = caso.objetos("insumos").map { MatrizDeAlergenos.Insumo(it.texto("id"), it.textos("alergenicos"), it.textos("podeConter")) }
            val fichas = caso.objetos("fichas").map {
                MatrizDeAlergenos.Ficha(it.texto("id"), it.texto("nome"), (it["versao"] as Double).toInt(), it.textoOuNulo("substituiVersao"),
                    it["arquivada"] == true, it.lista("insumoIds").map { id -> id as String? })
            }
            val matriz = MatrizDeAlergenos.montar(fichas, insumos)
            val esperadas = caso.objetos("linhas")
            assertEquals(esperadas.map { it.texto("nome") }, matriz.linhas.map { it.nome }, nome)
            esperadas.zip(matriz.linhas).forEach { (e, l) ->
                assertEquals((e["versao"] as Double).toInt(), l.versao, nome)
                assertEquals(e.textos("contem"), l.contem, "$nome · ${l.nome}")
                assertEquals(e.textos("podeConter"), l.podeConter, "$nome · ${l.nome}")
                assertEquals(e["incompleta"] == true, l.incompleta, "$nome · ${l.nome}")
            }
            val extras = caso.objetos("extras").map { MatrizDeAlergenos.Grupo(it.texto("codigo"), it.texto("rotulo")) }
            assertEquals(MatrizDeAlergenos.GRUPOS + extras, matriz.grupos, nome)
            assertEquals(caso.textos("gruposComOcorrencia"), matriz.gruposComOcorrencia, nome)
            for (filtro in caso.objetos("filtros")) {
                assertEquals(filtro.textos("nomes"), matriz.sem(filtro.textos("sem")).map { it.nome }, "$nome · sem ${filtro.textos("sem")}")
            }
        }
    }

    @Test
    fun `todos os grupos da RDC 727 e a linha do gluten`() {
        val codigos = MatrizDeAlergenos.GRUPOS.map { it.codigo }
        assertEquals("GLUTEN", codigos.first())
        assertEquals(Alergenico.entries.map { it.name }, codigos.drop(1))
        assertEquals(23, codigos.size)
        assertEquals("Castanha-de-caju", MatrizDeAlergenos.GRUPOS.first { it.codigo == "CASTANHA_DE_CAJU" }.rotulo)
        // Cada cereal com glúten acende a linha do glúten.
        Alergenico.entries.filter { it.contemGluten }.forEach { cereal ->
            val m = MatrizDeAlergenos.montar(
                listOf(MatrizDeAlergenos.Ficha("f", "Teste", insumoIds = listOf("i"))),
                listOf(MatrizDeAlergenos.Insumo("i", listOf(cereal.name)))
            )
            assertEquals(Marca.CONTEM, m.linhas.single().marca(MatrizDeAlergenos.GLUTEN), cereal.name)
        }
    }

    @Test
    fun `sem dado nenhum a matriz fica vazia e nada e afirmado`() {
        val m = MatrizDeAlergenos.montar(emptyList(), emptyList())
        assertTrue(m.linhas.isEmpty())
        assertTrue(m.gruposComOcorrencia.isEmpty())
        assertEquals("—", Marca.NADA.rotulo)
    }
}

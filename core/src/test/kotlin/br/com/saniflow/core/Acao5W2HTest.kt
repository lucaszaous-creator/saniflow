package br.com.saniflow.core

import br.com.saniflow.core.appcc.JsonSimples
import br.com.saniflow.core.modelo.Gravidade
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.ItemDeRoteiro
import br.com.saniflow.core.modelo.NaoConformidade
import br.com.saniflow.core.relatorio.Acao5W2H
import java.time.Instant
import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Plano de ação em 5W2H (G17): os mesmos casos que a API e o portal conferem (api/test/acao-5w2h.test.js). */
class Acao5W2HTest {

    @Suppress("UNCHECKED_CAST")
    private val arquivo = JsonSimples.ler(checkNotNull(javaClass.getResource("/acao-5w2h-casos.json")).readText(Charsets.UTF_8)) as Map<String, Any?>

    @Suppress("UNCHECKED_CAST")
    private fun lista(nome: String) = arquivo[nome] as List<Map<String, Any?>>

    private fun texto(valor: Any?): Any? =
        if (valor is String && valor.startsWith("#")) "a".repeat(valor.drop(1).toInt()) else valor

    @Test
    fun `limites iguais aos do banco e da API`() {
        @Suppress("UNCHECKED_CAST")
        val limites = arquivo["limites"] as Map<String, Any?>
        assertEquals(Acao5W2H.LIMITE_POR_QUE, (limites["porQue"] as Number).toInt())
        assertEquals(Acao5W2H.LIMITE_ONDE, (limites["onde"] as Number).toInt())
        assertEquals(Acao5W2H.LIMITE_COMO, (limites["como"] as Number).toInt())
        assertEquals(Acao5W2H.CUSTO_MAXIMO_CENTAVOS, (limites["custoMaximoCentavos"] as Number).toLong())
    }

    @Test
    fun `custo na tela e no CSV`() {
        for (caso in lista("custo")) {
            val centavos = (caso["centavos"] as Number).toLong()
            assertEquals(caso["tela"], Acao5W2H.custo(centavos))
            assertEquals(caso["csv"], Acao5W2H.custoNoCsv(centavos))
        }
        assertEquals("", Acao5W2H.custoNoCsv(null))
    }

    @Test
    fun `leitura do custo digitado`() {
        for (caso in lista("leitura")) {
            val entrada = caso["texto"] as String
            if (caso["erro"] == true) {
                assertFailsWith<IllegalArgumentException>(entrada) { Acao5W2H.lerCusto(entrada) }
            } else {
                assertEquals((caso["centavos"] as Number?)?.toLong(), Acao5W2H.lerCusto(entrada), entrada)
            }
        }
    }

    @Test
    fun `contrato dos campos de texto e do custo`() {
        for (caso in lista("contrato")) {
            @Suppress("UNCHECKED_CAST")
            val corpo = (caso["corpo"] as Map<String, Any?>).mapValues { texto(it.value) }
            // O núcleo é tipado: tipo errado (número no texto, texto no custo) não chega aqui.
            val tipos = (corpo["porQue"] ?: "") is String && (corpo["onde"] ?: "") is String && (corpo["como"] ?: "") is String &&
                (corpo["custoEstimadoCentavos"] ?: 0) is Number
            val custo = corpo["custoEstimadoCentavos"] as? Number
            if (!tipos || (custo != null && custo.toDouble() != Math.floor(custo.toDouble()))) {
                assertFalse(caso["aceito"] as Boolean, caso["nome"] as String); continue
            }
            val problema = Acao5W2H.problema(corpo["porQue"] as String?, corpo["onde"] as String?, corpo["como"] as String?, custo?.toLong())
            assertEquals(caso["aceito"] as Boolean, problema == null, caso["nome"] as String)
        }
    }

    @Test
    fun `resumo mostra so o que foi preenchido, na ordem do 5W2H`() {
        val base = NaoConformidade(
            visitaId = Id("v"), itemId = null, descricao = "Porta da câmara sem vedação", gravidade = Gravidade.ALTA,
            prazo = LocalDate.of(2026, 11, 5), responsavel = "Rita", abertaEm = Instant.EPOCH,
            acaoCorretiva = "Trocar a vedação"
        )
        assertFalse(Acao5W2H.temDetalhes(base))
        assertEquals(listOf("O quê", "Quem", "Quando"), Acao5W2H.resumo(base).map { it.rotulo })
        val completo = base.copy(porQue = "Borracha ressecada", onde = "Câmara 2", como = "Comprar e instalar", custoEstimadoCentavos = 25000)
        assertTrue(Acao5W2H.temDetalhes(completo))
        assertEquals(
            listOf("O quê" to "Trocar a vedação", "Por quê" to "Borracha ressecada", "Onde" to "Câmara 2", "Quem" to "Rita",
                "Quando" to "05/11/2026", "Como" to "Comprar e instalar", "Quanto" to "R$ 250,00"),
            Acao5W2H.resumo(completo).map { it.rotulo to it.valor }
        )
    }

    @Test
    fun `item do modelo nasce sem orientacao`() {
        val item = ItemDeRoteiro(ordem = 1, bloco = "Câmaras", titulo = "Vedação", texto = "Borracha íntegra.")
        assertNull(item.referencia)
        assertEquals(500, ItemDeRoteiro.LIMITE_DA_REFERENCIA)
    }
}

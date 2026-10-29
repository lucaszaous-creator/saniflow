package br.com.saniflow

import br.com.saniflow.core.checklist.RoteiroRdc216
import br.com.saniflow.core.modelo.CondicaoDoItem
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.ItemDeRoteiro
import br.com.saniflow.core.modelo.RespostaDeItem
import br.com.saniflow.core.modelo.Roteiro
import br.com.saniflow.dados.local.JsonDoAplicativo
import br.com.saniflow.dados.local.RoteiroJson
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * G1/G2 no aparelho: peso, item crítico e regras chegam do snapshot no formato
 * do contrato e voltam iguais na fila; o modelo sem esses campos sobe como antes.
 */
class PesoECondicoesNoAparelhoTest {

    @Test
    fun `peso, critico e regras vao e voltam no formato do contrato`() {
        val regra = CondicaoDoItem(RespostaDeItem.NAO_CONFORME, exigirFoto = true, exigirAcao = true, mostrarItens = listOf(Id("item-2")))
        val modelo = Roteiro(id = Id("m"), nome = "Câmaras", segmento = null, itens = listOf(
            ItemDeRoteiro(id = Id("item-1"), ordem = 1, bloco = "Frio", titulo = "Câmara", texto = "Câmara a até 5 °C",
                peso = 4, critico = true, condicoes = listOf(regra)),
            ItemDeRoteiro(id = Id("item-2"), ordem = 2, bloco = "Frio", titulo = "Termômetro", texto = "Termômetro calibrado")
        ))
        val corpo = RoteiroJson.corpo(modelo)
        val primeiro = RoteiroJson.itemParaJson(modelo.itens[0]).toString()
        assertTrue(primeiro.contains("\"peso\":4"))
        assertTrue(primeiro.contains("\"critico\":true"))
        assertTrue(primeiro.contains("\"condicoes\":[{\"quando\":{\"resposta\":\"NAO_CONFORME\"},\"entao\":{\"exigirFoto\":true,\"exigirAcao\":true,\"mostrarItens\":[\"item-2\"]}}]"))
        assertEquals(modelo, RoteiroJson.deCorpo("m", corpo))
    }

    @Test
    fun `modelo sem peso nem regras sobe sem os campos novos`() {
        val rdc = RoteiroRdc216.roteiro()
        val itens = RoteiroJson.itensParaJson(rdc.itens)
        assertTrue(itens.all { item -> listOf("peso", "critico", "condicoes").none { it in item.jsonObject } })
        assertEquals(rdc.itens, RoteiroJson.itensDeTexto(itens.toString()))
    }

    @Test
    fun `item do snapshot com regras e lido como o portal gravou`() {
        val json = """{"id":"a","ordem":1,"bloco":"Frio","titulo":"Câmara","texto":"Câmara","tipo":"numero","faixa":{"minimo":0,"maximo":5,"unidade":"°C"},
            "peso":3,"critico":true,"condicoes":[{"quando":{"resposta":"NAO_CONFORME"},"entao":{"exigirComentario":true,"mostrarItens":["b"]}},
            {"quando":{"resposta":"CONFORME"},"entao":{"exigirFoto":true}}]}"""
        val item = RoteiroJson.itemDeJson(JsonDoAplicativo.parseToJsonElement(json).jsonObject)
        assertEquals(3, item.peso)
        assertTrue(item.critico)
        assertEquals(listOf(
            CondicaoDoItem(RespostaDeItem.NAO_CONFORME, exigirComentario = true, mostrarItens = listOf(Id("b"))),
            CondicaoDoItem(RespostaDeItem.CONFORME, exigirFoto = true)
        ), item.condicoes)
        assertFalse(RoteiroJson.itemDeJson(JsonDoAplicativo.parseToJsonElement("""{"id":"x","ordem":1,"bloco":"B","titulo":"T"}""").jsonObject).critico)
    }
}

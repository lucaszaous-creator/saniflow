package br.com.saniflow

import br.com.saniflow.dados.local.BancoLocal
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test
import java.io.File

/**
 * Impressão direta (etapa 2): a migração 17 → 18 só acrescenta o motivo da
 * reimpressão e o tamanho da etiqueta à fila de impressão, com o tipo que o
 * Room espera (schemas/…/18.json). Nenhuma outra tabela muda.
 */
class MigracaoDaImpressaoTest {

    private fun esquema(versao: Int): JsonObject =
        Json.parseToJsonElement(File("schemas/br.com.saniflow.dados.local.BancoLocal/$versao.json").readText()).jsonObject["database"]!!.jsonObject

    private fun tabelas(versao: Int): Map<String, JsonObject> =
        esquema(versao)["entities"]!!.jsonArray.associate { it.jsonObject["tableName"]!!.jsonPrimitive.content to it.jsonObject }

    private fun colunas(tabela: JsonObject): Map<String, JsonObject> =
        tabela["fields"]!!.jsonArray.associate { it.jsonObject["columnName"]!!.jsonPrimitive.content to it.jsonObject }

    private val novas = mapOf("motivo" to "TEXT", "formato" to "TEXT")

    @Test fun migracaoAcrescentaAsColunasComoORoomGera() {
        assertEquals(18, esquema(18)["version"]!!.jsonPrimitive.int)
        assertEquals(17, BancoLocal.MIGRACAO_17_18.startVersion)
        assertEquals(18, BancoLocal.MIGRACAO_17_18.endVersion)
        assertEquals(novas.map { (nome, tipo) -> "ALTER TABLE item_de_impressao ADD COLUMN $nome $tipo" }, BancoLocal.SQL_17_18)
        val depois = colunas(tabelas(18).getValue("item_de_impressao"))
        novas.forEach { (nome, tipo) ->
            val coluna = depois.getValue(nome)
            assertEquals(nome, tipo, coluna["affinity"]!!.jsonPrimitive.content)
            assertFalse(nome, coluna["notNull"]!!.jsonPrimitive.boolean)
        }
    }

    @Test fun soAFilaDeImpressaoGanhaColunasEntre17e18() {
        val antes = tabelas(17)
        val depois = tabelas(18)
        assertEquals(antes.keys, depois.keys)
        antes.filterKeys { it != "item_de_impressao" }.forEach { (nome, tabela) -> assertEquals(nome, tabela, depois[nome]) }
        val colunasAntes = colunas(antes.getValue("item_de_impressao"))
        val colunasDepois = colunas(depois.getValue("item_de_impressao"))
        assertEquals(novas.keys, colunasDepois.keys - colunasAntes.keys)
        colunasAntes.forEach { (nome, coluna) -> assertEquals(nome, coluna, colunasDepois[nome]) }
    }
}

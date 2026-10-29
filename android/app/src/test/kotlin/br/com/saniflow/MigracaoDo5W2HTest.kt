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
 * Plano de ação em 5W2H (G17): a migração 16 → 17 só acrescenta as quatro
 * colunas opcionais à não conformidade, com o tipo que o Room espera
 * (schemas/…/17.json). Nenhuma outra tabela muda, e nada é apagado.
 */
class MigracaoDo5W2HTest {

    private fun esquema(versao: Int): JsonObject =
        Json.parseToJsonElement(File("schemas/br.com.saniflow.dados.local.BancoLocal/$versao.json").readText()).jsonObject["database"]!!.jsonObject

    private fun tabelas(versao: Int): Map<String, JsonObject> =
        esquema(versao)["entities"]!!.jsonArray.associate { it.jsonObject["tableName"]!!.jsonPrimitive.content to it.jsonObject }

    private fun colunas(tabela: JsonObject): Map<String, JsonObject> =
        tabela["fields"]!!.jsonArray.associate { it.jsonObject["columnName"]!!.jsonPrimitive.content to it.jsonObject }

    private val novas = mapOf("porQue" to "TEXT", "onde" to "TEXT", "como" to "TEXT", "custoEstimadoCentavos" to "INTEGER")

    @Test fun migracaoAcrescentaAsColunasComoORoomGera() {
        assertEquals(17, esquema(17)["version"]!!.jsonPrimitive.int)
        assertEquals(16, BancoLocal.MIGRACAO_16_17.startVersion)
        assertEquals(17, BancoLocal.MIGRACAO_16_17.endVersion)
        val depois = colunas(tabelas(17).getValue("nao_conformidade"))
        assertEquals(novas.map { (nome, tipo) -> "ALTER TABLE nao_conformidade ADD COLUMN $nome $tipo" }, BancoLocal.SQL_16_17)
        novas.forEach { (nome, tipo) ->
            val coluna = depois.getValue(nome)
            assertEquals(nome, tipo, coluna["affinity"]!!.jsonPrimitive.content)
            assertFalse(nome, coluna["notNull"]!!.jsonPrimitive.boolean)
        }
    }

    @Test fun soANaoConformidadeGanhaColunasEntre16e17() {
        val antes = tabelas(16)
        val depois = tabelas(17)
        assertEquals(antes.keys, depois.keys)
        antes.filterKeys { it != "nao_conformidade" }.forEach { (nome, tabela) -> assertEquals(nome, tabela, depois[nome]) }
        val colunasAntes = colunas(antes.getValue("nao_conformidade"))
        val colunasDepois = colunas(depois.getValue("nao_conformidade"))
        assertEquals(novas.keys, colunasDepois.keys - colunasAntes.keys)
        colunasAntes.forEach { (nome, coluna) -> assertEquals(nome, coluna, colunasDepois[nome]) }
    }
}

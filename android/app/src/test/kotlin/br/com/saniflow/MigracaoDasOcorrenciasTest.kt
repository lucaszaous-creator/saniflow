package br.com.saniflow

import br.com.saniflow.core.sync.Entidade
import br.com.saniflow.dados.local.BancoLocal
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Ocorrências (G8): a migração 15 → 16 cria exatamente a tabela que o Room
 * espera (schemas/…/16.json) e não toca nas outras. Sem isso, o aparelho que
 * atualiza o app falharia ao abrir o banco — e a regra do projeto é falhar alto
 * em vez de apagar registro que ainda não subiu.
 */
class MigracaoDasOcorrenciasTest {

    private fun esquema(versao: Int): JsonObject =
        Json.parseToJsonElement(File("schemas/br.com.saniflow.dados.local.BancoLocal/$versao.json").readText()).jsonObject["database"]!!.jsonObject

    private fun tabelas(versao: Int): Map<String, JsonObject> =
        esquema(versao)["entities"]!!.jsonArray.associate { it.jsonObject["tableName"]!!.jsonPrimitive.content to it.jsonObject }

    @Test fun migracaoCriaATabelaComoORoomGera() {
        assertEquals(16, esquema(16)["version"]!!.jsonPrimitive.int)
        assertEquals(15, BancoLocal.MIGRACAO_15_16.startVersion)
        assertEquals(16, BancoLocal.MIGRACAO_15_16.endVersion)
        val ocorrencia = tabelas(16).getValue("ocorrencia")
        val esperado = listOf(ocorrencia["createSql"]!!.jsonPrimitive.content) +
            ocorrencia["indices"]!!.jsonArray.map { it.jsonObject["createSql"]!!.jsonPrimitive.content }
        assertEquals(esperado.map { it.replace("\${TABLE_NAME}", "ocorrencia") }, BancoLocal.SQL_15_16)
    }

    @Test fun soATabelaNovaMudaEntre15e16() {
        val antes = tabelas(15)
        val depois = tabelas(16)
        assertEquals(setOf("ocorrencia"), depois.keys - antes.keys)
        assertTrue((antes.keys - depois.keys).isEmpty())
        antes.forEach { (nome, tabela) -> assertEquals(nome, tabela, depois[nome]) }
    }

    @Test fun ocorrenciaSobeDepoisDosLotesQueCita() {
        assertTrue(Entidade.OCORRENCIA.ordemDeEnvio > Entidade.LOTE.ordemDeEnvio)
    }
}

package br.com.saniflow

import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Lote
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.validade.ValidadeCalculada
import br.com.saniflow.core.validade.RegraDeValidade
import br.com.saniflow.core.validade.UnidadeDePrazo
import br.com.saniflow.dados.local.JsonDoAplicativo
import br.com.saniflow.dados.local.ImportadorDeSnapshot
import br.com.saniflow.dados.rede.unidadeDoLoteParaExibicao
import br.com.saniflow.dados.repositorio.RepositorioDeLotes
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test
import java.time.*

class ContratoDeLoteTest {
    private fun corpo(nome: String): JsonObject {
        val texto = requireNotNull(javaClass.classLoader!!.getResourceAsStream(nome)).bufferedReader().use { it.readText() }
        return JsonDoAplicativo.parseToJsonElement(texto).jsonObject["registros"]!!.jsonObject["lote"]!!.jsonArray.single().jsonObject["corpo"]!!.jsonObject
    }

    @Test fun fixtureAndroidEhProduzidaPeloSerializerDeCriacaoComRegraReal() {
        val b = corpo("android-lot.snapshot.json")
        fun texto(chave: String) = b[chave]!!.jsonPrimitive.content
        val lote = Lote(id=Id(texto("id")), unidadeId=Id(texto("unidadeId")), produtoId=Id(texto("produtoId")),
            nomeDoProduto=texto("nomeDoProduto"), codigo=texto("codigo"), quantidade=1.0, unidadeDeMedida="un.",
            validade=ValidadeCalculada(LocalDateTime.parse(texto("manipuladoEmIso")), LocalDateTime.parse(texto("venceEmIso")),
                RegraDeValidade(1,UnidadeDePrazo.DIAS), Conservacao.RESFRIADO),
            autoria=Autoria(Id(texto("autorId")),texto("autorNome"),em=Instant.ofEpochMilli(b["criadoEmMillis"]!!.jsonPrimitive.long)))
        val real = JsonDoAplicativo.parseToJsonElement(JsonDoAplicativo.encodeToString(RepositorioDeLotes.paraEnvio(lote,texto("reservaId")))).jsonObject
        assertEquals(b.keys,real.keys)
        // JSON numbers may differ lexically (1 and 1.0), all other values must match.
        assertEquals(JsonObject(b.filterKeys { it!="quantidade" }),JsonObject(real.filterKeys { it!="quantidade" }))
        assertEquals(b["quantidade"]!!.jsonPrimitive.double,real["quantidade"]!!.jsonPrimitive.double,0.0)
        assertEquals(1,ImportadorDeSnapshot.regraDoLote(real["regra"])!!.quantidade)
    }

    @Test fun regraAusenteEhDesconhecidaERegraInvalidaEhRecusada() {
        assertNull(ImportadorDeSnapshot.regraDoLote(null));assertNull(ImportadorDeSnapshot.regraDoLote(JsonNull))
        assertNull(ImportadorDeSnapshot.regraDoLote(corpo("portal-lot-manual.snapshot.json")["regra"]))
        val ios = corpo("ios-lot.snapshot.json")["regra"]!!.jsonObject
        val camel = JsonObject(ios + mapOf("unidade" to JsonPrimitive("dias"),"base" to JsonPrimitive("fimDoDescongelamento")))
        assertEquals("FIM_DO_DESCONGELAMENTO",ImportadorDeSnapshot.regraDoLote(camel)!!.base)
        for (ruim in listOf(JsonPrimitive("manual"),JsonObject(ios+mapOf("quantidade" to JsonPrimitive(0))),JsonObject(ios+mapOf("unidade" to JsonPrimitive("meses"))))) {
            assertTrue(runCatching { ImportadorDeSnapshot.regraDoLote(ruim) }.isFailure)
        }
    }

    @Test fun medidaDoContratoViraSiglaDaEtiqueta() {
        for ((api,sigla) in mapOf("UNIDADE" to "un.","GRAMA" to "g","QUILO" to "kg","MILILITRO" to "ml","LITRO" to "L")) assertEquals(sigla,unidadeDoLoteParaExibicao(api))
    }
}

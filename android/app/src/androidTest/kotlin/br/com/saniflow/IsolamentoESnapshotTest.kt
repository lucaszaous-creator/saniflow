package br.com.saniflow

import android.content.Context
import androidx.room.Room
import androidx.room.testing.MigrationTestHelper
import androidx.sqlite.db.framework.FrameworkSQLiteOpenHelperFactory
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import br.com.saniflow.core.modelo.Perfil
import br.com.saniflow.dados.local.BancoLocal
import br.com.saniflow.dados.local.paraDominio
import br.com.saniflow.dados.local.paraEntidade
import br.com.saniflow.dados.local.ImportadorDeSnapshot
import br.com.saniflow.dados.local.AlteracaoPendenteEntidade
import br.com.saniflow.dados.local.VersaoDeRegistroEntidade
import br.com.saniflow.dados.rede.ApiSaniflow
import java.time.Instant
import java.util.UUID
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assert.assertFalse
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class IsolamentoESnapshotTest {
    @get:Rule val migracao = MigrationTestHelper(InstrumentationRegistry.getInstrumentation(), BancoLocal::class.java.canonicalName!!, FrameworkSQLiteOpenHelperFactory())

    @Test fun migracaoDoBanco11PreservaFilaOffline() {
        val nome = "teste-migracao-${UUID.randomUUID()}"
        migracao.createDatabase(nome, 11).apply {
            execSQL("INSERT INTO alteracao_pendente (id,entidade,registroId,tipo,corpo,criadaEm,autorId,autorNome,tentativas) VALUES ('fila','PRODUTO','produto','ATUALIZACAO','{}',1000,'pessoa','A',3)")
            close()
        }
        val banco = migracao.runMigrationsAndValidate(nome, 14, true, BancoLocal.MIGRACAO_11_12, BancoLocal.MIGRACAO_12_13, BancoLocal.MIGRACAO_13_14)
        banco.query("SELECT id, tentativas FROM alteracao_pendente").use { cursor ->
            assertTrue(cursor.moveToFirst()); assertEquals("fila", cursor.getString(0)); assertEquals(3, cursor.getInt(1))
        }
        banco.query("SELECT count(*) FROM versao_de_registro").use { cursor -> assertTrue(cursor.moveToFirst()); assertEquals(0, cursor.getInt(0)) }
        banco.close()
        ApplicationProvider.getApplicationContext<Context>().deleteDatabase(nome)
    }

    @Test fun migracao13PreservaFaixaLegadaSemInventarOrigem() {
        val nome = "teste-faixa-${UUID.randomUUID()}"
        migracao.createDatabase(nome, 13).apply {
            execSQL("INSERT INTO faixa_de_sequencial (chave,unidadeId,data,inicio,fim,proximo) VALUES ('u:2026-10-03','u',20729,1,99,7)")
            close()
        }
        val banco = migracao.runMigrationsAndValidate(nome, 14, true, BancoLocal.MIGRACAO_13_14)
        banco.query("SELECT proximo,reservaId,requestId,deviceId FROM faixa_de_sequencial").use {
            assertTrue(it.moveToFirst()); assertEquals(7, it.getInt(0)); assertTrue(it.isNull(1)); assertTrue(it.isNull(2)); assertTrue(it.isNull(3))
        }
        banco.close(); ApplicationProvider.getApplicationContext<Context>().deleteDatabase(nome)
    }

    @Test fun migracao14ParaModelosDeVisitaPreservaVisitaERespostas() {
        val nome = "teste-modelos-${UUID.randomUUID()}"
        migracao.createDatabase(nome, 14).apply {
            execSQL("INSERT INTO roteiro (id,nome,segmento,versao,itensJson,atualizadoEm) VALUES ('roteiro-rdc216','RDC',NULL,1,'[]',1000)")
            execSQL("INSERT INTO visita (id,unidadeId,nomeDaUnidade,roteiroId,nomeDoRoteiro,donoId,iniciadaEm,encerradaEm,situacao,scoreAnterior,pendente) VALUES ('v','u','U','roteiro-rdc216','RDC','p',1000,NULL,'EM_ANDAMENTO',NULL,1)")
            execSQL("INSERT INTO resposta_de_visita (visitaId,itemId,resposta,comentario,anexos,respondidoEm,pendente) VALUES ('v','rdc216-01','CONFORME',NULL,'[]',1000,1)")
            close()
        }
        val banco = migracao.runMigrationsAndValidate(nome, 15, true, BancoLocal.MIGRACAO_14_15)
        banco.query("SELECT situacao, doSistema, pendente, versaoNoServidor FROM roteiro").use {
            assertTrue(it.moveToFirst()); assertEquals("publicado", it.getString(0)); assertEquals(1, it.getInt(1))
            assertEquals(0, it.getInt(2)); assertTrue(it.isNull(3))
        }
        banco.query("SELECT roteiroVersao, itensExtrasJson FROM visita").use {
            assertTrue(it.moveToFirst()); assertEquals(1, it.getInt(0)); assertEquals("[]", it.getString(1))
        }
        banco.query("SELECT valor FROM resposta_de_visita").use { assertTrue(it.moveToFirst()); assertTrue(it.isNull(0)) }
        banco.close(); ApplicationProvider.getApplicationContext<Context>().deleteDatabase(nome)
    }

    @Test fun snapshotImportaModelosEPreservaModeloPendente() = runBlocking {
        val banco = memoria()
        try {
            val semChave = ApiSaniflow.RespostaDeSnapshot("2026-10-03T12:00:00Z",
                unidades = listOf(ApiSaniflow.UnidadeDoSnapshot("unit-a", "A", "RESTAURANTE")))
            aplicar(banco, semChave)
            // Servidor antigo, sem a chave `roteiros`: a RDC 216 do núcleo continua disponível.
            assertNotNull(banco.cadastroDao().roteiro("roteiro-rdc216"))

            val modelo = br.com.saniflow.dados.Semente.modeloDeAbertura()
            val corpo = br.com.saniflow.dados.local.RoteiroJson.corpo(modelo)
            val rdc = br.com.saniflow.dados.local.RoteiroJson.corpo(br.com.saniflow.core.checklist.RoteiroRdc216.roteiro())
            aplicar(banco, semChave.copy(roteiros = listOf(
                ApiSaniflow.RoteiroDoSnapshot("roteiro-rdc216", 1, "2026-10-03T12:00:00Z", rdc),
                ApiSaniflow.RoteiroDoSnapshot(modelo.id.valor, 5, "2026-10-03T12:00:00Z", corpo)
            )))
            assertEquals(5L, banco.cadastroDao().roteiro(modelo.id.valor)!!.versaoNoServidor)
            assertEquals(5L, banco.sincronizacaoDao().versaoConfirmada("ROTEIRO", modelo.id.valor))

            // Rascunho local na fila sobrevive a um snapshot que não o traz.
            val rascunho = modelo.copy(id = br.com.saniflow.core.modelo.Id("rascunho-local"), nome = "Rascunho local",
                situacao = br.com.saniflow.core.modelo.SituacaoDoRoteiro.RASCUNHO)
            banco.cadastroDao().salvarRoteiros(listOf(rascunho.paraEntidade(Instant.now(), pendente = true)))
            banco.sincronizacaoDao().enfileirar(AlteracaoPendenteEntidade("fila-modelo", "ROTEIRO", "rascunho-local", "CRIACAO", "{}", Instant.now(), "pessoa-a", "A", versaoBase = 0))
            aplicar(banco, semChave.copy(roteiros = listOf(ApiSaniflow.RoteiroDoSnapshot("roteiro-rdc216", 1, "2026-10-03T12:00:00Z", rdc))))
            assertNotNull(banco.cadastroDao().roteiro("rascunho-local"))
            // O modelo confirmado que o servidor deixou de mandar sai do aparelho.
            assertNull(banco.cadastroDao().roteiro(modelo.id.valor))
        } finally { banco.close() }
    }

    @Test fun snapshotPreservaPendenciaEAVersaoOriginal() = runBlocking {
        val banco = memoria()
        try {
            aplicar(banco, snapshot("Original", 7))
            assertEquals(7L, banco.sincronizacaoDao().versaoConfirmada("PRODUTO", "produto-a"))
            banco.sincronizacaoDao().enfileirar(AlteracaoPendenteEntidade("fila", "PRODUTO", "produto-a", "ATUALIZACAO", "{}", Instant.now(), "pessoa-a", "A", versaoBase = 7))
            aplicar(banco, snapshot("Mudou no servidor", 8))
            assertEquals("Original", banco.cadastroDao().produto("produto-a")!!.nome)
            assertEquals(7L, banco.sincronizacaoDao().versaoConfirmada("PRODUTO", "produto-a"))
            assertEquals(7L, banco.sincronizacaoDao().pendentes().single().versaoBase)
        } finally { banco.close() }
    }

    @Test fun snapshotMalformadoDesfazRemocoesEmTransacao() = runBlocking {
        val banco = memoria()
        try {
            aplicar(banco, snapshot("Original", 1))
            val ruim = snapshot("Remoto", 2).copy(registros = mapOf("medicao" to listOf(
                ApiSaniflow.RegistroDoSnapshot("m", "unit-a", 1, buildJsonObject { put("leitura", 7) }, "2026-10-03T12:00:00Z")
            )))
            assertTrue(runCatching { aplicar(banco, ruim) }.isFailure)
            assertEquals("Original", banco.cadastroDao().produto("produto-a")!!.nome)
            assertEquals(1L, banco.sincronizacaoDao().versaoConfirmada("PRODUTO", "produto-a"))
        } finally { banco.close() }
    }

    @Test fun contasDiferentesNaoCompartilhamFilaOuMetadados() = runBlocking {
        val contexto = ApplicationProvider.getApplicationContext<Context>()
        val bancoA = BancoLocal.obter(contexto, UUID.randomUUID().toString())
        val bancoB = BancoLocal.obter(contexto, UUID.randomUUID().toString())
        try {
            bancoA.sincronizacaoDao().salvarVersao(VersaoDeRegistroEntidade("PRODUTO", "produto-a", 9))
            bancoA.sincronizacaoDao().enfileirar(AlteracaoPendenteEntidade("fila", "PRODUTO", "produto-a", "ATUALIZACAO", "{}", Instant.now(), "pessoa-a", "A", versaoBase = 9))
            assertNull(bancoB.sincronizacaoDao().versaoConfirmada("PRODUTO", "produto-a"))
            assertTrue(bancoB.sincronizacaoDao().pendentes().isEmpty())
            assertEquals(1, bancoA.sincronizacaoDao().pendentes().size)
        } finally { bancoA.close(); bancoB.close() }
    }

    @Test fun anexoAprovadoPreservaRevisaoERecusaTrocaDeHash() = runBlocking {
        val banco = memoria()
        try {
            val foto = ApiSaniflow.RegistroDoSnapshot("foto-a", "unit-a", 1, buildJsonObject {
                put("tipo", "image/jpeg"); put("visitaId", "visita-a"); put("sha256", "a".repeat(64))
                put("arquivoCaminho", "org/unit/foto.jpg"); put("capturadoEmMillis", 1000)
            }, "2026-10-03T12:00:00Z")
            aplicar(banco, snapshot("Original", 1).copy(registros = mapOf("anexo" to listOf(foto))))
            val salvo = banco.anexoDao().buscarUm("foto-a")!!
            assertTrue(salvo.enviado); assertEquals("unit-a", salvo.unidadeId); assertEquals("visita-a", salvo.visitaId)
            assertEquals("a".repeat(64), salvo.sha256)
            val adulterado = foto.copy(corpo = buildJsonObject {
                put("tipo", "image/jpeg"); put("visitaId", "visita-a"); put("sha256", "b".repeat(64)); put("arquivoCaminho", "other.jpg")
            })
            assertTrue(runCatching { aplicar(banco, snapshot("Original", 1).copy(registros = mapOf("anexo" to listOf(adulterado)))) }.isFailure)
            assertEquals("a".repeat(64), banco.anexoDao().buscarUm("foto-a")!!.sha256)
        } finally { banco.close() }
    }

    @Test fun snapshotNaoAceitaRegistroForaDasUnidadesAutorizadas() = runBlocking {
        val banco = memoria()
        try {
            aplicar(banco, snapshot("Original", 1))
            val inicial = snapshot("Invasão", 2)
            val estranho = inicial.copy(registros = mapOf("produto" to inicial.registros.getValue("produto").map { it.copy(unidadeId = "unit-b") }))
            assertTrue(runCatching { aplicar(banco, estranho) }.isFailure)
            assertEquals("Original", banco.cadastroDao().produto("produto-a")!!.nome)
            assertEquals(1L, banco.sincronizacaoDao().versaoConfirmada("PRODUTO", "produto-a"))
        } finally { banco.close() }
    }

    private fun memoria() = Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext<Context>(), BancoLocal::class.java).build()
    @Test fun loteIosImportaInstantesNoFusoDeOrigemEBaixaPreservaIdentidade() = runBlocking {
        val banco = memoria()
        try {
            fun corpo(invalida: Boolean = false, baixa: Boolean = false) = buildJsonObject {
                put("produtoId", "produto-a"); put("nomeDoProduto", "Produto local"); put("codigo", "L-0210-01")
                put("manipuladoEmIso", if(invalida) "data-invalida" else "2026-10-03T00:30:00Z")
                put("venceEmIso", "2026-10-04T03:59:00Z"); put("conservacao", "RESFRIADO"); put("quantidade", 1)
                put("unidadeDeMedida", "UNIDADE"); put("autorId", "pessoa-a"); put("autorNome", "A"); put("criadoEmMillis", 1000)
                if(baixa) { put("baixaMotivo", "CONSUMO"); put("baixaQuantidade", 1); put("baixaEmMillis", 2000) }
            }
            fun carteira(versao: Long, invalida: Boolean = false, baixa: Boolean = false) = snapshot("P", 1).copy(
                unidades = listOf(ApiSaniflow.UnidadeDoSnapshot("unit-a", "A", "RESTAURANTE", timeZone = "Asia/Tokyo")),
                registros = mapOf("lote" to listOf(ApiSaniflow.RegistroDoSnapshot("lote-ios", "unit-a", versao, corpo(invalida, baixa), "2030-01-01T00:00:00Z", "America/Manaus"))))
            aplicar(banco, carteira(1))
            val lote = banco.loteDao().buscar("lote-ios")!!
            assertEquals(java.time.LocalDateTime.of(2026,10,2,20,30), lote.manipuladoEm)
            assertEquals(java.time.LocalDateTime.of(2026,10,3,23,59), lote.venceEm)
            assertEquals("America/Manaus", lote.timeZone)
            val etiqueta = br.com.saniflow.core.etiqueta.EtiquetaDeManipulado.de(lote.paraDominio(), "A")
            assertTrue(etiqueta.linhaDeManipulacao().contains("02/10/2026"))
            aplicar(banco, carteira(2, baixa = true))
            val baixado = banco.loteDao().buscar("lote-ios")!!
            assertEquals(lote.id, baixado.id); assertEquals(lote.codigo, baixado.codigo)
            assertEquals(lote.manipuladoEm, baixado.manipuladoEm); assertEquals(lote.venceEm, baixado.venceEm)
            assertEquals("CONSUMO", baixado.baixaMotivo)
            assertTrue(runCatching { aplicar(banco, carteira(3, invalida = true)) }.isFailure)
            assertEquals(2L, banco.sincronizacaoDao().versaoConfirmada("LOTE", "lote-ios"))
            assertEquals(lote.manipuladoEm, banco.loteDao().buscar("lote-ios")!!.manipuladoEm)
        } finally { banco.close() }
    }
    private suspend fun aplicar(banco: BancoLocal, snapshot: ApiSaniflow.RespostaDeSnapshot) = ImportadorDeSnapshot.aplicar(banco, snapshot, "pessoa-a", "A", "teste@example.invalid", Perfil.NUTRICIONISTA, null)
    @Test fun fixturesCrossPlatformPreservamDatasRegraEMedidas() = runBlocking {
        val contexto = InstrumentationRegistry.getInstrumentation().context
        for (nome in listOf("android-lot.snapshot.json", "ios-lot.snapshot.json", "portal-lot-manual.snapshot.json")) {
            val banco = memoria()
            try {
                val texto = contexto.assets.open(nome).bufferedReader().use { it.readText() }
                val carteira = br.com.saniflow.dados.local.JsonDoAplicativo.decodeFromString<ApiSaniflow.RespostaDeSnapshot>(texto)
                aplicar(banco, carteira)
                val lote = banco.loteDao().buscar("00000000-0000-0000-0000-000000000802")!!
                assertEquals("un.", lote.unidadeDeMedida)
                when(nome) {
                    "portal-lot-manual.snapshot.json" -> {
                        assertNull(lote.paraDominio().validade.regraAplicada); assertFalse(lote.regraSugerida)
                        assertEquals(java.time.LocalDateTime.of(2026,10,3,0,0),lote.manipuladoEm)
                        assertEquals(java.time.LocalDateTime.of(2026,10,6,0,0),lote.venceEm)
                    }
                    "android-lot.snapshot.json" -> {
                        assertEquals(1,lote.paraDominio().validade.regraAplicada!!.quantidade)
                        assertEquals(java.time.LocalDateTime.of(2026,10,3,0,30),lote.manipuladoEm)
                    }
                    else -> {
                        assertEquals(1,lote.paraDominio().validade.regraAplicada!!.quantidade)
                        assertEquals(java.time.LocalDateTime.of(2026,10,2,20,30),lote.manipuladoEm)
                    }
                }
                val linha = carteira.registros.getValue("lote").single()
                if(nome=="portal-lot-manual.snapshot.json") {
                    val igual = linha.copy(versao=2,corpo=kotlinx.serialization.json.JsonObject(linha.corpo+mapOf("venceEmIso" to linha.corpo.getValue("manipuladoEmIso"))))
                    aplicar(banco,carteira.copy(registros=mapOf("lote" to listOf(igual))))
                    val mesmoDia = banco.loteDao().buscar(lote.id)!!
                    assertEquals(mesmoDia.manipuladoEm,mesmoDia.venceEm)
                    assertNull(mesmoDia.paraDominio().validade.regraAplicada)
                    val etiqueta = br.com.saniflow.core.etiqueta.EtiquetaDeManipulado.de(mesmoDia.paraDominio(),"A")
                    assertTrue(etiqueta.linhaDeManipulacao().contains("03/10/2026")); assertTrue(etiqueta.linhaDeValidade().contains("03/10/2026"))
                    val anterior = igual.copy(versao=3,corpo=kotlinx.serialization.json.JsonObject(igual.corpo+mapOf("venceEmIso" to kotlinx.serialization.json.JsonPrimitive("2026-10-02"))))
                    assertTrue(runCatching { aplicar(banco,carteira.copy(registros=mapOf("lote" to listOf(anterior)))) }.isFailure)
                    assertEquals(mesmoDia.venceEm,banco.loteDao().buscar(lote.id)!!.venceEm)
                }
                val invalida = carteira.copy(registros=mapOf("lote" to listOf(linha.copy(versao=2,corpo=kotlinx.serialization.json.JsonObject(linha.corpo+mapOf("regra" to kotlinx.serialization.json.JsonPrimitive("manual")))))))
                assertTrue(runCatching { aplicar(banco,invalida) }.isFailure)
                assertEquals(if(nome=="portal-lot-manual.snapshot.json")2L else 1L,banco.sincronizacaoDao().versaoConfirmada("LOTE",lote.id))
                assertEquals(lote.manipuladoEm,banco.loteDao().buscar(lote.id)!!.manipuladoEm)
            } finally { banco.close() }
        }
    }
    @Test fun fixtureRealMinimalExigeRegistroConfirmadoENaoInventaAutoria() = runBlocking {
        val banco = memoria()
        try {
            val dados = InstrumentationRegistry.getInstrumentation().context.assets.open("lot-minimal-615.snapshot.json").bufferedReader().use { it.readText() }
            val original = br.com.saniflow.dados.local.JsonDoAplicativo.decodeFromString<ApiSaniflow.RespostaDeSnapshot>(dados)
            val linha = original.registros.getValue("lote").single()
            // Captura real615 não tinha outer registradoEmMillis: rejeita sem usar updatedAt.
            assertTrue(runCatching { aplicar(banco,original) }.isFailure)
            assertNull(banco.loteDao().buscar(linha.id))
            val confirmada = linha.copy(registradoEmMillis=1791028800000)
            fun carteira(row: ApiSaniflow.RegistroDoSnapshot) = original.copy(registros=original.registros+mapOf("lote" to listOf(row)))
            aplicar(banco,carteira(confirmada))
            val lote = banco.loteDao().buscar(linha.id)!!
            assertEquals("sem-atribuicao",lote.autorId);assertEquals("Atribuição indisponível",lote.autorNome)
            assertEquals(Instant.ofEpochMilli(1791028800000),lote.criadoEm)
            assertEquals(lote.manipuladoEm,lote.venceEm);assertNull(lote.paraDominio().validade.regraAplicada)
            val etiqueta = br.com.saniflow.core.etiqueta.EtiquetaDeManipulado.de(lote.paraDominio(),"A")
            assertTrue(etiqueta.linhaDeValidade().contains("03/10/2026"));assertTrue(etiqueta.linhaDeValidade().contains("00:00"))
            assertNull(linha.corpo["autorId"]);assertNull(linha.corpo["criadoEmMillis"])
            assertTrue(banco.sincronizacaoDao().pendentes().isEmpty())
            val declarado = confirmada.copy(versao=2,corpo=kotlinx.serialization.json.JsonObject(linha.corpo+mapOf("criadoEmMillis" to kotlinx.serialization.json.JsonPrimitive(1000))))
            aplicar(banco,carteira(declarado))
            assertEquals(Instant.ofEpochMilli(1000),banco.loteDao().buscar(linha.id)!!.criadoEm)
            val invalida = declarado.copy(versao=3,corpo=kotlinx.serialization.json.JsonObject(linha.corpo+mapOf("criadoEmMillis" to kotlinx.serialization.json.JsonPrimitive("inválido"))))
            assertTrue(runCatching { aplicar(banco,carteira(invalida)) }.isFailure)
            assertEquals(Instant.ofEpochMilli(1000),banco.loteDao().buscar(linha.id)!!.criadoEm)
        } finally { banco.close() }
    }
    private fun snapshot(nome: String, versao: Long) = ApiSaniflow.RespostaDeSnapshot(
        "2026-10-03T12:00:00Z", unidades = listOf(ApiSaniflow.UnidadeDoSnapshot("unit-a", "A", "RESTAURANTE")),
        registros = mapOf("produto" to listOf(ApiSaniflow.RegistroDoSnapshot("produto-a", "unit-a", versao,
            buildJsonObject { put("nome", nome); put("ativo", true); put("regras", buildJsonObject {}) }, "2026-10-03T12:00:00Z")))
    )
}

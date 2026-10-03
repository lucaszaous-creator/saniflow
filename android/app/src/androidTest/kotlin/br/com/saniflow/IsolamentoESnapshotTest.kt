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
import br.com.saniflow.dados.local.ImportadorDeSnapshot
import br.com.saniflow.dados.local.AlteracaoPendenteEntidade
import br.com.saniflow.dados.local.VersaoDeRegistroEntidade
import br.com.saniflow.dados.rede.ApiSaniflow
import java.time.Instant
import java.util.UUID
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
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
        val banco = migracao.runMigrationsAndValidate(nome, 13, true, BancoLocal.MIGRACAO_11_12, BancoLocal.MIGRACAO_12_13)
        banco.query("SELECT id, tentativas FROM alteracao_pendente").use { cursor ->
            assertTrue(cursor.moveToFirst()); assertEquals("fila", cursor.getString(0)); assertEquals(3, cursor.getInt(1))
        }
        banco.query("SELECT count(*) FROM versao_de_registro").use { cursor -> assertTrue(cursor.moveToFirst()); assertEquals(0, cursor.getInt(0)) }
        banco.close()
        ApplicationProvider.getApplicationContext<Context>().deleteDatabase(nome)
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
    private suspend fun aplicar(banco: BancoLocal, snapshot: ApiSaniflow.RespostaDeSnapshot) = ImportadorDeSnapshot.aplicar(banco, snapshot, "pessoa-a", "A", "teste@example.invalid", Perfil.NUTRICIONISTA, null)
    private fun snapshot(nome: String, versao: Long) = ApiSaniflow.RespostaDeSnapshot(
        "2026-10-03T12:00:00Z", unidades = listOf(ApiSaniflow.UnidadeDoSnapshot("unit-a", "A", "RESTAURANTE")),
        registros = mapOf("produto" to listOf(ApiSaniflow.RegistroDoSnapshot("produto-a", "unit-a", versao,
            buildJsonObject { put("nome", nome); put("ativo", true); put("regras", buildJsonObject {}) }, "2026-10-03T12:00:00Z")))
    )
}

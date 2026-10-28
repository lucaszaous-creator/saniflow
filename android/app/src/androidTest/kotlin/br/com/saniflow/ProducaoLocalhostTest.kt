package br.com.saniflow

import br.com.bopra.BuildConfig
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import br.com.saniflow.core.acesso.PedidoDeEntrada
import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.dados.repositorio.RepositorioDeAcesso
import br.com.saniflow.sync.paraDominio
import br.com.saniflow.telas.autoria
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.time.LocalDateTime
import java.time.ZoneId

/** Login e escrita HTTP reais contra API local; Auth/RPC da fixture são simulados. */
@RunWith(AndroidJUnit4::class)
class ProducaoLocalhostTest {
    @Test fun loginSnapshotLoteSincronizacaoESnapshotLocal() = runBlocking {
        val base = InstrumentationRegistry.getArguments().getString("localApi")
        assumeTrue("Execute com localApi apontando para a fixture local.", !base.isNullOrBlank())
        assertEquals(BuildConfig.API_BASE, base)
        val app = ApplicationProvider.getApplicationContext<SaniflowApp>()
        try {
            val resultado = app.repositorioDeAcesso.entrar(PedidoDeEntrada("teste@example.invalid", "LocalTeste123!"))
            assertEquals(RepositorioDeAcesso.Resultado.Entrou, resultado)
            val unidade = Id("00000000-0000-0000-0000-000000000011")
            app.sessao.escolherUnidade(unidade, "Unidade local")
            val produtos = app.repositorioDeCadastro.produtos(unidade).first()
            assertTrue("Login precisa importar produtos reais da API local.", produtos.isNotEmpty())
            val produto = produtos.first()
            val (lote, _) = app.repositorioDeLotes.etiquetar(
                unidadeId = unidade, produtoId = produto.id, nomeDoProduto = produto.nome,
                conservacao = if (Conservacao.RESFRIADO in produto.conservacoesDisponiveis) Conservacao.RESFRIADO else produto.conservacoesDisponiveis.first(),
                manipuladoEm = LocalDateTime.now(ZoneId.of("America/Sao_Paulo")), quantidade = 2.5, unidadeDeMedida = "kg",
                localId = null, nomeDoLocal = null, autoria = app.estadoDaSessao().autoria(), nomeDaUnidade = "Unidade local"
            )
            assertNotNull(app.repositorioDeLotes.buscar(lote.id))
            val credencial = requireNotNull(app.repositorioDeAcesso.credencial())
            val envio = app.banco.sincronizacaoDao().pendentes().filter { it.registroId == lote.id.valor && it.entidade == "LOTE" }.map { it.paraDominio() }
            assertEquals(1, envio.size)
            val confirmacao = app.api.enviar(envio, credencial).getOrThrow()
            assertTrue("Lote foi recusado: ${confirmacao.recusados}", confirmacao.recusados.isEmpty())
            assertEquals(envio.map { it.id.valor }, confirmacao.aceitos)
            val remoto = app.api.baixarSnapshot(credencial).getOrThrow().registros.getValue("lote").first { it.id == lote.id.valor }
            assertEquals("2.5", remoto.corpo.getValue("quantidade").jsonPrimitive.content)
            assertEquals("QUILO", remoto.corpo.getValue("unidadeDeMedida").jsonPrimitive.content)
            assertTrue(app.banco.impressaoDao().trabalhosAbertos().first().isEmpty())
        } finally { app.repositorioDeAcesso.sair() }
    }
}

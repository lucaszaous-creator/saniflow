package br.com.saniflow

import androidx.activity.compose.setContent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.assertIsDisplayed
import androidx.test.core.app.ApplicationProvider
import androidx.test.filters.SdkSuppress
import br.com.saniflow.core.acesso.PedidoDeEntrada
import br.com.saniflow.dados.CofreDeCredencial
import br.com.saniflow.dados.rede.ApiSaniflow
import br.com.saniflow.dados.repositorio.RepositorioDeAcesso
import br.com.saniflow.design.TemaSaniflow
import br.com.saniflow.navegacao.NavegacaoSaniflow
import br.com.saniflow.telas.TelaEscolhaDeUnidade
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.flow.first
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import java.net.ServerSocket
import java.net.InetSocketAddress
import java.util.UUID
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

@SdkSuppress(maxSdkVersion = 36)
class CarteiraAposFalhaTest {
    // Antes da regra da tela: a Activity abre já com as permissões concedidas.
    @get:Rule(order = 0) val permissoes = org.junit.rules.TestRule { base, _ ->
        object : org.junit.runners.model.Statement() {
            override fun evaluate() { concederPermissoesDoApp(); base.evaluate() }
        }
    }
    @get:Rule(order = 1) val tela = createAndroidComposeRule<MainActivity>()
    // Por dentro da tela: registra a causa antes de o fechamento da Activity encobri-la.
    @get:Rule(order = 2) val primeiraFalha = PrimeiraFalha()

    @Test fun repetirCarteiraSemRepetirLoginPreservaOffline() {
        val app = ApplicationProvider.getApplicationContext<SaniflowApp>()
        val cofre = CofreDeCredencial(app)
        val anterior = runBlocking { app.sessao.estado.first() }
        val credencialAnterior = cofre.ler()
        val usuario = UUID.randomUUID().toString()
        val unidade = UUID.randomUUID().toString()
        val logins = AtomicInteger()
        val leituras = AtomicInteger()
        val servidor = ServerSocket().apply { bind(InetSocketAddress("127.0.0.1", 0)) }
        val worker = thread(isDaemon = true) {
            while (!servidor.isClosed) {
                val socket = try { servidor.accept() } catch (_: Exception) { break }
                socket.use {
                    val entrada = it.getInputStream().bufferedReader()
                    val linha = entrada.readLine().orEmpty()
                    var tamanho = 0
                    while (true) {
                        val cabecalho = entrada.readLine().orEmpty()
                        if (cabecalho.isEmpty()) break
                        if (cabecalho.startsWith("Content-Length:", true)) tamanho = cabecalho.substringAfter(':').trim().toInt()
                    }
                    if (tamanho > 0) entrada.read(CharArray(tamanho))
                    var status = 200
                    val corpo = if (linha.contains("/v1/acesso/entrar")) {
                        logins.incrementAndGet()
                        """{"token":"fixture-session","expiraEmMillis":${System.currentTimeMillis()+3600000},"profissionalId":"$usuario","nome":"Responsável local","perfil":"RESPONSAVEL_TECNICA","registroProfissional":null,"renovacao":null}"""
                    } else {
                        if (leituras.incrementAndGet() == 2) {
                            """{"geradoEm":"2026-10-03T12:00:00Z","unidades":[{"id":"$unidade","nome":"Unidade recuperada","segmento":"RESTAURANTE","timeZone":"America/Sao_Paulo"}],"profissionais":[],"registros":{}}"""
                        } else { status = 503; """{"erro":"temporariamente indisponível"}""" }
                    }
                    val bytes = corpo.toByteArray(Charsets.UTF_8)
                    it.getOutputStream().apply {
                        write("HTTP/1.1 $status Fixture\r\nContent-Type: application/json\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n".toByteArray())
                        write(bytes); flush()
                    }
                }
            }
        }
        val api = ApiSaniflow("http://127.0.0.1:${servidor.localPort}")
        val repositorio = RepositorioDeAcesso(api, cofre, app.sessao, { app.banco })
        try {
            runBlocking {
                assertEquals(RepositorioDeAcesso.Resultado.Entrou,
                    repositorio.entrar(PedidoDeEntrada("teste@example.invalid", "LocalTeste123!")))
                assertTrue(app.banco.cadastroDao().unidadesAgora().isEmpty())
                assertTrue(app.sessao.estado.first().falhaDeSincronizacao != null)
            }
            // Este teste confere a navegação, não a apresentação do primeiro Início: sem
            // isto, o diálogo de boas-vindas abre por cima e o resultado vira corrida.
            app.getSharedPreferences("apresentacao", android.content.Context.MODE_PRIVATE)
                .edit().putBoolean("vista-$usuario", true).commit()
            tela.activity.runOnUiThread {
                tela.activity.setContent {
                    TemaSaniflow {
                        var entrou by remember { mutableStateOf(false) }
                        if (entrou) NavegacaoSaniflow()
                        else TelaEscolhaDeUnidade(aoEscolher = { entrou = true },
                            aoAtualizarCarteira = repositorio::atualizarCarteira)
                    }
                }
            }
            tela.naTela { tela.onNodeWithText("Tentar novamente") }.performClick()
            tela.waitUntil(10_000) { tela.onAllNodesWithText("Unidade recuperada").fetchSemanticsNodes().isNotEmpty() }
            tela.onNodeWithText("Unidade recuperada").performClick()
            // O Início de qualquer perfil abre com o avatar que leva à conta.
            // A escolha grava a unidade e o Início lê o painel do Room: os dois são
            // assíncronos, então espera o avatar em vez de conferir no mesmo quadro.
            tela.waitUntil(10_000) { tela.onAllNodesWithContentDescription("Minha conta").fetchSemanticsNodes().isNotEmpty() }
            tela.naTela { tela.onNodeWithContentDescription("Minha conta") }
            assertEquals(1, logins.get())
            assertEquals(2, leituras.get())
            runBlocking {
                assertTrue(repositorio.atualizarCarteira().isFailure)
                assertEquals(listOf(unidade), app.banco.cadastroDao().unidadesAgora().map { it.id })
            }
            assertEquals(1, logins.get())
        } finally {
            servidor.close(); worker.join(1000); api.fechar()
            runBlocking {
                app.sessao.sair()
                if (anterior.profissionalId != null && credencialAnterior != null) {
                    cofre.guardar(credencialAnterior)
                    app.sessao.entrar(anterior.profissionalId, anterior.nome, anterior.registroProfissional, anterior.perfil)
                    anterior.unidadeAtual?.let { app.sessao.escolherUnidade(it, anterior.nomeDaUnidadeAtual) }
                } else cofre.limpar()
            }
        }
    }
}

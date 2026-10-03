package br.com.saniflow

import br.com.saniflow.core.acesso.Credencial
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.sync.AlteracaoPendente
import br.com.saniflow.core.sync.Entidade
import br.com.saniflow.core.sync.TipoDeAlteracao
import br.com.saniflow.dados.rede.ApiSaniflow
import java.net.ServerSocket
import java.net.SocketException
import kotlin.concurrent.thread
import java.net.InetSocketAddress
import java.time.Instant
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Rede HTTP real em loopback; não chama Supabase nem a API pública. */
class SincronizacaoLocalhostTest {
    private val credencial = Credencial("token-ficticio-local", Instant.now().plusSeconds(3600), "pessoa-a")
    private fun alteracao(id: String, autor: String = "pessoa-a") = AlteracaoPendente(
        Id(id), Entidade.PRODUTO, Id("produto-a"), TipoDeAlteracao.ATUALIZACAO,
        "{}", Instant.now(), Autoria(Id(autor), "A", em = Instant.now()), versaoBase = 7
    )

    @Test fun aceitaSomenteIdsEnviadosEPreservaMotivoDoConflito() = runBlocking {
        servidor("""{"aceitos":["aceita","id-de-outra-fila","aceita"],"recusados":[{"id":"conflito","motivo":"VERSAO_CONFLITANTE","versaoNoServidor":8}]}""") { api, pedidos ->
            val resultado = api.enviar(listOf(alteracao("aceita"), alteracao("conflito")), credencial).getOrThrow()
            assertEquals(listOf("aceita"), resultado.aceitos)
            assertEquals("VERSAO_CONFLITANTE", resultado.recusados.single().motivo)
            assertEquals(8L, resultado.recusados.single().versaoNoServidor)
            assertEquals(1, pedidos.size)
            assertTrue(pedidos.single().contains("\"versaoBase\":7"))
        }
    }

    @Test fun filaDeOutraContaNaoFazPedidoHttp() = runBlocking {
        servidor("""{"aceitos":[],"recusados":[]}""") { api, pedidos ->
            assertTrue(api.enviar(listOf(alteracao("a", autor = "outra-pessoa")), credencial).isFailure)
            assertTrue(pedidos.isEmpty())
        }
    }

    @Test fun credencialVencidaNaoFazPedidoHttp() = runBlocking {
        servidor("""{"aceitos":[],"recusados":[]}""") { api, pedidos ->
            val vencida = credencial.copy(expiraEm = Instant.now().minusSeconds(10))
            assertTrue(api.enviar(listOf(alteracao("a")), vencida).isFailure)
            assertTrue(pedidos.isEmpty())
        }
    }

    @Test fun respostaQueAceitaERecusaMesmoIdNaoRemoveFila() = runBlocking {
        servidor("""{"aceitos":["a"],"recusados":[{"id":"a","motivo":"SEM_PERMISSAO"}]}""") { api, _ ->
            assertTrue(api.enviar(listOf(alteracao("a")), credencial).isFailure)
        }
    }

    private suspend fun servidor(resposta: String, teste: suspend (ApiSaniflow, MutableList<String>) -> Unit) {
        val pedidos = java.util.Collections.synchronizedList(mutableListOf<String>())
        val servidor = ServerSocket().apply { bind(InetSocketAddress("127.0.0.1", 0)) }
        val erroServidor = java.util.concurrent.atomic.AtomicReference<Throwable?>()
        val trabalho = thread(isDaemon = true, name = "saniflow-localhost-test") {
            try {
                while (!servidor.isClosed) servidor.accept().use { socket ->
                    socket.soTimeout = 5_000
                    val leitor = socket.getInputStream().bufferedReader()
                    val primeiraLinha = leitor.readLine()
                    val headers = mutableMapOf<String, String>()
                    while (true) {
                        val linha = leitor.readLine() ?: break
                        if (linha.isEmpty()) break
                        val partes = linha.split(":", limit = 2)
                        if (partes.size == 2) headers[partes[0].lowercase()] = partes[1].trim()
                    }
                    assertEquals("POST /v1/sincronizacao/alteracoes HTTP/1.1", primeiraLinha)
                    assertEquals("Bearer ${credencial.token}", headers["authorization"])
                    val corpo = CharArray(headers["content-length"]!!.toInt())
                    var lidos = 0
                    while (lidos < corpo.size) {
                        val quantidade = leitor.read(corpo, lidos, corpo.size - lidos)
                        require(quantidade > 0)
                        lidos += quantidade
                    }
                    pedidos.add(String(corpo))
                    val bytes = resposta.toByteArray()
                    val prefixo = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n".toByteArray()
                    socket.getOutputStream().apply { write(prefixo); write(bytes); flush() }
                }
            } catch (erro: SocketException) { if (!servidor.isClosed) erroServidor.set(erro) }
              catch (erro: Throwable) { erroServidor.set(erro) }
        }
        val api = ApiSaniflow("http://127.0.0.1:${servidor.localPort}")
        try { teste(api, pedidos) } finally { api.fechar(); servidor.close(); trabalho.join(5_000) }
        erroServidor.get()?.let { throw it }
    }
}
